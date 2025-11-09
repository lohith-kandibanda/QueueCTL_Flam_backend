#!/usr/bin/env node

const { Command } = require('commander');
const JobDatabase = require('../src/database');
const Worker = require('../src/worker');
const chalk = require('chalk');
const Table = require('cli-table3');
const { fork } = require('child_process');
const path = require('path');
const fs = require('fs');

const program = new Command();
const DB_PATH = process.env.QUEUECTL_DB || './data/jobs.db';
const WORKERS_FILE = './data/workers.json';

program
  .name('queuectl')
  .description('A production-grade CLI-based background job queue system')
  .version('1.0.0');

// Enqueue command
program
  .command('enqueue <job>')
  .description('Add a new job to the queue')
  .action((jobJson) => {
    try {
      const job = JSON.parse(jobJson);
      
      if (!job.id || !job.command) {
        console.error(chalk.red('Error: Job must have id and command fields'));
        process.exit(1);
      }

      const now = new Date().toISOString();
      const db = new JobDatabase(DB_PATH);
      
      db.enqueueJob({
        id: job.id,
        command: job.command,
        state: 'pending',
        attempts: 0,
        max_retries: job.max_retries || db.getConfig('max_retries'),
        created_at: now,
        updated_at: now
      });

      console.log(chalk.green(`✓ Job ${job.id} enqueued successfully`));
      db.close();
    } catch (error) {
      console.error(chalk.red(`Error: ${error.message}`));
      process.exit(1);
    }
  });

// Worker commands
const worker = program.command('worker').description('Manage worker processes');

worker
  .command('start')
  .description('Start worker processes')
  .option('-c, --count <number>', 'Number of workers to start', '1')
  .action((options) => {
    const count = parseInt(options.count);
    
    if (isNaN(count) || count < 1) {
      console.error(chalk.red('Error: Count must be a positive number'));
      process.exit(1);
    }

    const workers = [];
    const dataDir = path.dirname(WORKERS_FILE);
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }

    console.log(chalk.blue(`Starting ${count} worker(s)...`));

    for (let i = 0; i < count; i++) {
      const workerProcess = fork(path.join(__dirname, '../src/worker-process.js'), [DB_PATH]);
      workers.push({
        pid: workerProcess.pid,
        started: new Date().toISOString()
      });
      
      console.log(chalk.green(`✓ Worker ${workerProcess.pid} started`));
    }

    // Save worker PIDs
    const existingWorkers = loadWorkers();
    fs.writeFileSync(WORKERS_FILE, JSON.stringify([...existingWorkers, ...workers], null, 2));
    
    console.log(chalk.green(`\n✓ ${count} worker(s) started successfully`));
    console.log(chalk.gray('Use "queuectl worker stop" to stop all workers'));
  });

worker
  .command('stop')
  .description('Stop all running workers gracefully')
  .action(() => {
    const workers = loadWorkers();
    
    if (workers.length === 0) {
      console.log(chalk.yellow('No workers running'));
      return;
    }

    console.log(chalk.blue(`Stopping ${workers.length} worker(s)...`));

    let stoppedCount = 0;
    workers.forEach(worker => {
      try {
        process.kill(worker.pid, 'SIGTERM');
        console.log(chalk.green(`✓ Worker ${worker.pid} stopped`));
        stoppedCount++;
      } catch (error) {
        console.log(chalk.gray(`Worker ${worker.pid} not found (already stopped)`));
      }
    });

    // Clear workers file
    fs.writeFileSync(WORKERS_FILE, JSON.stringify([], null, 2));
    
    console.log(chalk.green(`\n✓ ${stoppedCount} worker(s) stopped`));
  });

// Status command
program
  .command('status')
  .description('Show summary of all job states and active workers')
  .action(() => {
    const db = new JobDatabase(DB_PATH);
    
    // Job statistics
    const stats = db.getJobStats();
    const statsMap = {};
    stats.forEach(s => {
      statsMap[s.state] = s.count;
    });

    console.log(chalk.bold('\n Job Queue Status\n'));
    
    const jobTable = new Table({
      head: ['State', 'Count'],
      style: { head: ['cyan'] }
    });

    const states = ['pending', 'processing', 'completed', 'failed', 'dead'];
    states.forEach(state => {
      jobTable.push([
        state.toUpperCase(),
        (statsMap[state] || 0).toString()
      ]);
    });

    console.log(jobTable.toString());

    // Active workers
    const workers = db.getActiveWorkers();
    console.log(chalk.bold(`\n Active Workers: ${workers.length}\n`));

    if (workers.length > 0) {
      const workerTable = new Table({
        head: ['Worker ID', 'Started At', 'Last Heartbeat'],
        style: { head: ['cyan'] }
      });

      workers.forEach(w => {
        workerTable.push([
          w.id,
          new Date(w.started_at).toLocaleString(),
          new Date(w.last_heartbeat).toLocaleString()
        ]);
      });

      console.log(workerTable.toString());
    }

    db.close();
  });

// List command
program
  .command('list')
  .description('List jobs by state')
  .option('-s, --state <state>', 'Filter by state (pending, processing, completed, failed, dead)')
  .action((options) => {
    const db = new JobDatabase(DB_PATH);
    const jobs = db.listJobs(options.state);

    if (jobs.length === 0) {
      console.log(chalk.yellow(`No jobs found${options.state ? ` with state: ${options.state}` : ''}`));
      db.close();
      return;
    }

    const table = new Table({
      head: ['ID', 'Command', 'State', 'Attempts', 'Created', 'Updated'],
      style: { head: ['cyan'] },
      colWidths: [20, 30, 12, 10, 20, 20]
    });

    jobs.forEach(job => {
      table.push([
        job.id,
        job.command.length > 27 ? job.command.substring(0, 27) + '...' : job.command,
        job.state,
        `${job.attempts}/${job.max_retries}`,
        new Date(job.created_at).toLocaleString(),
        new Date(job.updated_at).toLocaleString()
      ]);
    });

    console.log(`\n${table.toString()}\n`);
    console.log(chalk.gray(`Total: ${jobs.length} job(s)`));
    
    db.close();
  });

// DLQ commands
const dlq = program.command('dlq').description('Manage Dead Letter Queue');

dlq
  .command('list')
  .description('List all jobs in DLQ')
  .action(() => {
    const db = new JobDatabase(DB_PATH);
    const jobs = db.listJobs('dead');

    if (jobs.length === 0) {
      console.log(chalk.yellow('DLQ is empty'));
      db.close();
      return;
    }

    const table = new Table({
      head: ['ID', 'Command', 'Attempts', 'Error', 'Created'],
      style: { head: ['cyan'] },
      colWidths: [20, 30, 10, 35, 20]
    });

    jobs.forEach(job => {
      table.push([
        job.id,
        job.command.length > 27 ? job.command.substring(0, 27) + '...' : job.command,
        job.attempts,
        job.error ? (job.error.length > 32 ? job.error.substring(0, 32) + '...' : job.error) : 'N/A',
        new Date(job.created_at).toLocaleString()
      ]);
    });

    console.log(`\n${table.toString()}\n`);
    console.log(chalk.gray(`Total: ${jobs.length} job(s) in DLQ`));
    
    db.close();
  });

dlq
  .command('retry <jobId>')
  .description('Retry a job from DLQ')
  .action((jobId) => {
    const db = new JobDatabase(DB_PATH);
    const job = db.getJobById(jobId);

    if (!job) {
      console.error(chalk.red(`Error: Job ${jobId} not found`));
      db.close();
      process.exit(1);
    }

    if (job.state !== 'dead') {
      console.error(chalk.red(`Error: Job ${jobId} is not in DLQ (current state: ${job.state})`));
      db.close();
      process.exit(1);
    }

    db.updateJobStatus(jobId, 'pending', {
      attempts: 0,
      error: null,
      next_retry_at: null
    });

    console.log(chalk.green(`✓ Job ${jobId} moved back to pending queue`));
    db.close();
  });

// Config commands
const config = program.command('config').description('Manage configuration');

config
  .command('set <key> <value>')
  .description('Set a configuration value (max-retries, backoff-base)')
  .action((key, value) => {
    const validKeys = ['max-retries', 'backoff-base'];
    const normalizedKey = key.replace('-', '_');

    if (!validKeys.includes(key)) {
      console.error(chalk.red(`Error: Invalid config key. Valid keys: ${validKeys.join(', ')}`));
      process.exit(1);
    }

    const numValue = parseInt(value);
    if (isNaN(numValue) || numValue < 1) {
      console.error(chalk.red('Error: Value must be a positive number'));
      process.exit(1);
    }

    const db = new JobDatabase(DB_PATH);
    db.setConfig(normalizedKey, numValue);
    
    console.log(chalk.green(`✓ Config updated: ${key} = ${numValue}`));
    db.close();
  });

config
  .command('get <key>')
  .description('Get a configuration value')
  .action((key) => {
    const normalizedKey = key.replace('-', '_');
    const db = new JobDatabase(DB_PATH);
    const value = db.getConfig(normalizedKey);

    if (value === null) {
      console.log(chalk.yellow(`Config key '${key}' not found`));
    } else {
      console.log(`${key}: ${value}`);
    }

    db.close();
  });

config
  .command('list')
  .description('List all configuration values')
  .action(() => {
    const db = new JobDatabase(DB_PATH);
    const maxRetries = db.getConfig('max_retries');
    const backoffBase = db.getConfig('backoff_base');

    const table = new Table({
      head: ['Key', 'Value'],
      style: { head: ['cyan'] }
    });

    table.push(['max-retries', maxRetries]);
    table.push(['backoff-base', backoffBase]);

    console.log(`\n${table.toString()}\n`);
    db.close();
  });

// Helper function to load workers
function loadWorkers() {
  if (!fs.existsSync(WORKERS_FILE)) {
    return [];
  }
  try {
    return JSON.parse(fs.readFileSync(WORKERS_FILE, 'utf8'));
  } catch {
    return [];
  }
}

program.parse(process.argv);