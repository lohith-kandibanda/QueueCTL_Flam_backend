const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

class JobDatabase {
  constructor(dbPath = './data/jobs.db') {
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('synchronous = NORMAL');
    this.initTables();
  }

  initTables() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY,
        command TEXT NOT NULL,
        state TEXT NOT NULL DEFAULT 'pending',
        attempts INTEGER DEFAULT 0,
        max_retries INTEGER DEFAULT 3,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        locked_by TEXT,
        locked_at TEXT,
        next_retry_at TEXT,
        error TEXT,
        output TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_state ON jobs(state);
      CREATE INDEX IF NOT EXISTS idx_next_retry ON jobs(next_retry_at);
      CREATE INDEX IF NOT EXISTS idx_locked ON jobs(locked_by);

      CREATE TABLE IF NOT EXISTS config (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS workers (
        id TEXT PRIMARY KEY,
        started_at TEXT NOT NULL,
        last_heartbeat TEXT NOT NULL,
        status TEXT NOT NULL
      );
    `);

    // Initialize default config
    const stmt = this.db.prepare('INSERT OR IGNORE INTO config (key, value) VALUES (?, ?)');
    stmt.run('max_retries', '3');
    stmt.run('backoff_base', '2');
  }

  enqueueJob(job) {
    const stmt = this.db.prepare(`
      INSERT INTO jobs (id, command, state, attempts, max_retries, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    
    stmt.run(
      job.id,
      job.command,
      job.state || 'pending',
      job.attempts || 0,
      job.max_retries || this.getConfig('max_retries'),
      job.created_at,
      job.updated_at
    );
  }

  getNextJob(workerId) {
    const now = new Date().toISOString();
    
    // Find jobs that are pending or failed and ready for retry
    const job = this.db.prepare(`
      SELECT * FROM jobs 
      WHERE (state = 'pending' OR (state = 'failed' AND (next_retry_at IS NULL OR next_retry_at <= ?)))
        AND (locked_by IS NULL OR locked_at < datetime('now', '-5 minutes'))
      ORDER BY 
        CASE WHEN state = 'pending' THEN 0 ELSE 1 END,
        created_at ASC
      LIMIT 1
    `).get(now);

    if (job) {
      // Lock the job
      this.db.prepare(`
        UPDATE jobs 
        SET locked_by = ?, locked_at = ?, state = 'processing', updated_at = ?
        WHERE id = ?
      `).run(workerId, now, now, job.id);
      
      return this.getJobById(job.id);
    }

    return null;
  }

  updateJobStatus(jobId, state, data = {}) {
    const now = new Date().toISOString();
    const updates = {
      state,
      updated_at: now,
      locked_by: null,
      locked_at: null,
      ...data
    };

    const setClause = Object.keys(updates)
      .map(key => `${key} = @${key}`)
      .join(', ');

    this.db.prepare(`UPDATE jobs SET ${setClause} WHERE id = @id`).run({
      id: jobId,
      ...updates
    });
  }

  incrementAttempts(jobId) {
    this.db.prepare(`
      UPDATE jobs 
      SET attempts = attempts + 1, updated_at = ?
      WHERE id = ?
    `).run(new Date().toISOString(), jobId);
  }

  setNextRetry(jobId, nextRetryAt) {
    this.db.prepare(`
      UPDATE jobs 
      SET next_retry_at = ?, updated_at = ?
      WHERE id = ?
    `).run(nextRetryAt, new Date().toISOString(), jobId);
  }

  getJobById(id) {
    return this.db.prepare('SELECT * FROM jobs WHERE id = ?').get(id);
  }

  listJobs(state = null) {
    if (state) {
      return this.db.prepare('SELECT * FROM jobs WHERE state = ? ORDER BY created_at DESC').all(state);
    }
    return this.db.prepare('SELECT * FROM jobs ORDER BY created_at DESC').all();
  }

  getJobStats() {
    return this.db.prepare(`
      SELECT 
        state,
        COUNT(*) as count
      FROM jobs
      GROUP BY state
    `).all();
  }

  getConfig(key) {
    const row = this.db.prepare('SELECT value FROM config WHERE key = ?').get(key);
    return row ? parseInt(row.value) : null;
  }

  setConfig(key, value) {
    this.db.prepare(`
      INSERT INTO config (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(key, value.toString());
  }

  registerWorker(workerId) {
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT OR REPLACE INTO workers (id, started_at, last_heartbeat, status)
      VALUES (?, ?, ?, 'active')
    `).run(workerId, now, now);
  }

  updateWorkerHeartbeat(workerId) {
    this.db.prepare(`
      UPDATE workers SET last_heartbeat = ? WHERE id = ?
    `).run(new Date().toISOString(), workerId);
  }

  removeWorker(workerId) {
    this.db.prepare('DELETE FROM workers WHERE id = ?').run(workerId);
  }

  getActiveWorkers() {
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    return this.db.prepare(`
      SELECT * FROM workers 
      WHERE last_heartbeat > ? 
      ORDER BY started_at DESC
    `).all(fiveMinutesAgo);
  }

  close() {
    this.db.close();
  }
}

module.exports = JobDatabase;