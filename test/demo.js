const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const isWindows = process.platform === 'win32';

// Clean up
const dataDir = path.resolve(__dirname, '../data');
if (fs.existsSync(dataDir)) {
  fs.rmSync(dataDir, { recursive: true, force: true });
}

// Cross-platform shell exec
function sh(command, showOutput = true) {
  console.log(`\n$ ${command}`);
  try {
    const output = execSync(command, {
      encoding: 'utf8',
      stdio: 'pipe',
      shell: isWindows ? 'cmd.exe' : '/bin/bash',
    });
    if (showOutput) console.log(output);
    return output;
  } catch (error) {
    const output = error.stdout || error.stderr || error.message;
    if (showOutput) console.error(output);
    return output || '';
  }
}

// Safely quote JSON for enqueue
function jsonArg(obj) {
  const json = JSON.stringify(obj);
  return isWindows
    ? `"${json.replace(/"/g, '\\"')}"` // escape quotes for cmd.exe
    : `'${json.replace(/'/g, `'\\''`)}'`; // POSIX escaping
}

// Portable sleep command for job execution
function sleepCmd(seconds) {
  return isWindows
    ? `powershell -NoProfile -Command "Start-Sleep -Seconds ${seconds}"`
    : `sleep ${seconds}`;
}

const BIN = `node ${path.resolve(__dirname, '../bin/queuectl.js')}`;

// Helper wrappers
const enqueue = (job) => sh(`${BIN} enqueue ${jsonArg(job)}`);
const status = () => sh(`${BIN} status`);
const list = (state) => sh(`${BIN} list --state ${state}`);
const workerStart = (count = 1) => sh(`${BIN} worker start --count ${count}`);
const workerStop = () => sh(`${BIN} worker stop`);
const dlqList = () => sh(`${BIN} dlq list`);
const dlqRetry = (id) => sh(`${BIN} dlq retry ${id}`);
const configList = () => sh(`${BIN} config list`);
const configSet = (k, v) => sh(`${BIN} config set ${k} ${v}`);
const configGet = (k) => sh(`${BIN} config get ${k}`);

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runDemo() {
  console.clear();
  console.log('╔════════════════════════════════════════════════════════════╗');
  console.log('║                 QueueCTL - Job Queue Demo                  ║');
  console.log('╚════════════════════════════════════════════════════════════╝\n');

  console.log(' DEMO 1: Enqueue Multiple Jobs');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  enqueue({ id: 'job1', command: 'echo Job 1 completed' });
  enqueue({ id: 'job2', command: sleepCmd(2) + ' && echo Job 2 done' });
  enqueue({ id: 'job3', command: 'echo Job 3 finished' });

  await wait(1000);

  console.log('\n DEMO 2: Check Queue Status');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  status();

  console.log('\n DEMO 3: List Pending Jobs');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  list('pending');

  console.log('\n DEMO 4: Start 2 Workers to Process Jobs');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  workerStart(2);

  console.log('\n Waiting for jobs to process...');
  await wait(5000);

  console.log('\n DEMO 5: Check Updated Status');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  status();

  console.log('\n DEMO 6: List Completed Jobs');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  list('completed');

  console.log('\n DEMO 7: Test Failed Job with Retries');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  enqueue({ id: 'failing-job', command: 'exit 1', max_retries: 2 });

  console.log('\n Waiting for failing job to retry and move to DLQ...');
  await wait(9000);

  console.log('\n DEMO 8: Check Dead Letter Queue');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  dlqList();

  console.log('\n DEMO 9: Retry Job from DLQ');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  dlqRetry('failing-job');
  list('pending');

  console.log('\n DEMO 10: Configuration Management');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  configList();
  configSet('max-retries', 5);
  configGet('max-retries');

  console.log('\n DEMO 11: Stop Workers Gracefully');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  workerStop();

  await wait(800);

  console.log('\n DEMO 12: Final Status');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  status();

  console.log('\n╔════════════════════════════════════════════════════════════╗');
  console.log('║                ✅ Demo Completed Successfully!             ║');
  console.log('╚════════════════════════════════════════════════════════════╝\n');
}

runDemo().catch((error) => {
  console.error('Demo error:', error);
  workerStop();
  process.exit(1);
});
