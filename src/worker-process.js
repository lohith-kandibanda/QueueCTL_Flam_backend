const Worker = require('./worker');

const dbPath = process.argv[2] || './data/jobs.db';
const workerId = `worker-${process.pid}`;

const worker = new Worker(workerId, dbPath);

// Handle graceful shutdown
process.on('SIGTERM', async () => {
  console.log(`\n[Worker ${workerId}] Received SIGTERM, shutting down gracefully...`);
  await worker.stop();
  process.exit(0);
});

process.on('SIGINT', async () => {
  console.log(`\n[Worker ${workerId}] Received SIGINT, shutting down gracefully...`);
  await worker.stop();
  process.exit(0);
});

// Handle uncaught errors
process.on('uncaughtException', (error) => {
  console.error(`[Worker ${workerId}] Uncaught exception:`, error);
  worker.cleanup();
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error(`[Worker ${workerId}] Unhandled rejection at:`, promise, 'reason:', reason);
});

// Start the worker
worker.start().catch((error) => {
  console.error(`[Worker ${workerId}] Failed to start:`, error);
  process.exit(1);
});