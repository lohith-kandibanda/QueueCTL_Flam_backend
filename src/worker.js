const { exec } = require('child_process');
const { promisify } = require('util');
const execAsync = promisify(exec);
const JobDatabase = require('./database');

class Worker {
  constructor(workerId, dbPath) {
    this.workerId = workerId;
    this.db = new JobDatabase(dbPath);
    this.isRunning = false;
    this.currentJob = null;
    this.heartbeatInterval = null;
  }

  async start() {
    this.isRunning = true;
    this.db.registerWorker(this.workerId);
    
    console.log(`[Worker ${this.workerId}] Started`);

    // Start heartbeat
    this.heartbeatInterval = setInterval(() => {
      this.db.updateWorkerHeartbeat(this.workerId);
    }, 30000); // Every 30 seconds

    // Main processing loop
    while (this.isRunning) {
      try {
        const job = this.db.getNextJob(this.workerId);
        
        if (job) {
          await this.processJob(job);
        } else {
          // No jobs available, wait before checking again
          await this.sleep(1000);
        }
      } catch (error) {
        console.error(`[Worker ${this.workerId}] Error:`, error.message);
        await this.sleep(1000);
      }
    }

    this.cleanup();
  }

  async processJob(job) {
    this.currentJob = job;
    console.log(`[Worker ${this.workerId}] Processing job ${job.id}: ${job.command}`);

    try {
      const { stdout, stderr } = await execAsync(job.command, {
        timeout: 300000, // 5 minutes max
        shell: true
      });

      // Job succeeded
      this.db.updateJobStatus(job.id, 'completed', {
        output: stdout || stderr
      });
      
      console.log(`[Worker ${this.workerId}] Job ${job.id} completed successfully`);
    } catch (error) {
      await this.handleJobFailure(job, error);
    } finally {
      this.currentJob = null;
    }
  }

  async handleJobFailure(job, error) {
    this.db.incrementAttempts(job.id);
    const updatedJob = this.db.getJobById(job.id);
    const maxRetries = job.max_retries;

    console.log(`[Worker ${this.workerId}] Job ${job.id} failed (attempt ${updatedJob.attempts}/${maxRetries})`);

    if (updatedJob.attempts >= maxRetries) {
      // Move to DLQ
      this.db.updateJobStatus(job.id, 'dead', {
        error: error.message
      });
      console.log(`[Worker ${this.workerId}] Job ${job.id} moved to DLQ`);
    } else {
      // Schedule retry with exponential backoff
      const backoffBase = this.db.getConfig('backoff_base') || 2;
      const delaySeconds = Math.pow(backoffBase, updatedJob.attempts);
      const nextRetryAt = new Date(Date.now() + delaySeconds * 1000).toISOString();
      
      this.db.updateJobStatus(job.id, 'failed', {
        error: error.message
      });
      this.db.setNextRetry(job.id, nextRetryAt);
      
      console.log(`[Worker ${this.workerId}] Job ${job.id} will retry in ${delaySeconds}s at ${nextRetryAt}`);
    }
  }

  async stop() {
    console.log(`[Worker ${this.workerId}] Stopping gracefully...`);
    this.isRunning = false;
    
    // Wait for current job to finish (with timeout)
    const timeout = 60000; // 1 minute
    const start = Date.now();
    
    while (this.currentJob && (Date.now() - start) < timeout) {
      await this.sleep(100);
    }

    if (this.currentJob) {
      console.log(`[Worker ${this.workerId}] Force stopping with job ${this.currentJob.id} in progress`);
    }

    this.cleanup();
  }

  cleanup() {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
    }
    this.db.removeWorker(this.workerId);
    this.db.close();
    console.log(`[Worker ${this.workerId}] Stopped`);
  }

  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

module.exports = Worker;