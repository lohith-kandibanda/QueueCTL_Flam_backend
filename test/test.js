const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const isWindows = process.platform === 'win32';

// Clean up before tests
const dataDir = path.resolve(__dirname, '../data');
if (fs.existsSync(dataDir)) {
  fs.rmSync(dataDir, { recursive: true, force: true });
}

console.log(' Running QueueCTL Test Suite\n');

// ---- helpers ----

function sh(command) {
  try {
    const out = execSync(command, {
      encoding: 'utf8',
      stdio: 'pipe',
      shell: isWindows ? 'cmd.exe' : '/bin/bash',
    });
    return { success: true, output: out };
  } catch (error) {
    return {
      success: false,
      output: (error && (error.stdout || error.stderr || error.message)) || String(error),
    };
  }
}

// Safely quote a JSON object so it survives the shell on all OSes
function jsonArg(obj) {
  const json = JSON.stringify(obj);
  if (isWindows) {
    // Wrap in " ... " and escape inner double-quotes for cmd.exe
    return `"${json.replace(/"/g, '\\"')}"`;
  } else {
    // Wrap in ' ... ' and escape any single quotes safely
    // POSIX-safe pattern: close ', insert '\'' (i.e., ' + \ + '), reopen '
    return `'${json.replace(/'/g, `'\\''`)}'`;
  }
}

// Cross-platform sleep command executed by the worker
function sleepCmd(seconds) {
  return isWindows
    ? `powershell -NoProfile -Command "Start-Sleep -Seconds ${seconds}"`
    : `sleep ${seconds}`;
}

// Thin wrappers around CLI calls (for readability & safety)
const BIN = `node ${path.resolve(__dirname, '../bin/queuectl.js')}`;

function enqueue(job) {
  return sh(`${BIN} enqueue ${jsonArg(job)}`);
}

function status() {
  return sh(`${BIN} status`);
}

function listByState(state) {
  return sh(`${BIN} list --state ${state}`);
}

function workerStart(count = 1) {
  return sh(`${BIN} worker start --count ${count}`);
}

function workerStop() {
  return sh(`${BIN} worker stop`);
}

function dlqList() {
  return sh(`${BIN} dlq list`);
}

function dlqRetry(id) {
  return sh(`${BIN} dlq retry ${id}`);
}

function configSet(key, value) {
  return sh(`${BIN} config set ${key} ${value}`);
}

function configGet(key) {
  return sh(`${BIN} config get ${key}`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---- test suite ----

async function runTests() {
  let passed = 0;
  let failed = 0;

  // Test 1: Enqueue a job
  console.log('Test 1: Enqueue a job');
  const result1 = enqueue({ id: 'test1', command: 'echo Hello World' });
  if (result1.success) {
    console.log(' PASSED: Job enqueued successfully\n');
    passed++;
  } else {
    console.log(' FAILED:', result1.output, '\n');
    failed++;
  }

  // Test 2: Check status
  console.log('Test 2: Check status command');
  const result2 = status();
  if (result2.success && result2.output.toUpperCase().includes('PENDING')) {
    console.log(' PASSED: Status shows pending job\n');
    passed++;
  } else {
    console.log(' FAILED:', result2.output, '\n');
    failed++;
  }

  // Test 3: List pending jobs
  console.log('Test 3: List pending jobs');
  const result3 = listByState('pending');
  if (result3.success && result3.output.includes('test1')) {
    console.log(' PASSED: Job appears in pending list\n');
    passed++;
  } else {
    console.log(' FAILED:', result3.output, '\n');
    failed++;
  }

  // Test 4: Start worker and process job
  console.log('Test 4: Start worker and process successful job');
  workerStart(1);
  await sleep(3000); // Wait for job to process
  const result4 = listByState('completed');
  workerStop();
  if (result4.success && result4.output.includes('test1')) {
    console.log(' PASSED: Job completed successfully\n');
    passed++;
  } else {
    console.log(' FAILED:', result4.output, '\n');
    failed++;
  }

  // Test 5: Failed job with retries
  console.log('Test 5: Failed job moves to DLQ after retries');
  enqueue({ id: 'test2', command: 'exit 1', max_retries: 2 });
  workerStart(1);
  // Allow time for retries/backoff: ~6s + processing; give a cushion
  await sleep(10000);
  workerStop();
  const result5 = dlqList();
  if (result5.success && result5.output.includes('test2')) {
    console.log(' PASSED: Failed job moved to DLQ\n');
    passed++;
  } else {
    console.log(' FAILED:', result5.output, '\n');
    failed++;
  }

  // Test 6: Retry from DLQ
  console.log('Test 6: Retry job from DLQ');
  const result6a = dlqRetry('test2');
  const result6b = listByState('pending');
  if (result6a.success && result6b.output.includes('test2')) {
    console.log(' PASSED: Job moved back to pending queue\n');
    passed++;
  } else {
    console.log(' FAILED\n');
    failed++;
  }

  // Test 7: Config management
  console.log('Test 7: Config management');
  configSet('max-retries', 5);
  const result7 = configGet('max-retries');
  if (result7.success && /\b5\b/.test(result7.output)) {
    console.log(' PASSED: Config updated successfully\n');
    passed++;
  } else {
    console.log(' FAILED:', result7.output, '\n');
    failed++;
  }

  // Test 8: Multiple workers (concurrent processing)
  console.log('Test 8: Multiple workers process jobs concurrently');
  enqueue({ id: 'test3', command: sleepCmd(2) });
  enqueue({ id: 'test4', command: sleepCmd(2) });
  enqueue({ id: 'test5', command: sleepCmd(2) });
  const startTime = Date.now();
  workerStart(3);
  await sleep(4000); // With 3 workers, should complete in ~2–3 seconds
  workerStop();
  const duration = Date.now() - startTime;
  const result8 = listByState('completed');
  if (
    result8.output.includes('test3') &&
    result8.output.includes('test4') &&
    result8.output.includes('test5') &&
    duration < 6000
  ) {
    console.log(' PASSED: Multiple workers processed jobs concurrently\n');
    passed++;
  } else {
    console.log(' FAILED: Jobs not processed correctly or took too long\n');
    failed++;
  }

  // Test 9: Invalid command handling
  console.log('Test 9: Invalid command fails gracefully');
  enqueue({ id: 'test6', command: 'nonexistentcommand12345', max_retries: 1 });
  workerStart(1);
  await sleep(5000);
  workerStop();
  const result9 = dlqList();
  if (result9.output.includes('test6')) {
    console.log('PASSED: Invalid command moved to DLQ\n');
    passed++;
  } else {
    console.log('FAILED\n');
    failed++;
  }

  // Test 10: Persistence check (restart simulation)
  console.log('Test 10: Job data persists across restarts');
  enqueue({ id: 'test7', command: 'echo persistent' });
  const result10 = listByState('pending');
  if (result10.output.includes('test7')) {
    console.log(' PASSED: Job data persisted\n');
    passed++;
  } else {
    console.log(' FAILED\n');
    failed++;
  }

  // Summary
  console.log('═══════════════════════════════════════');
  console.log(`Test Results: ${passed} passed, ${failed} failed`);
  console.log('═══════════════════════════════════════\n');

  if (failed === 0) {
    console.log('All tests passed!');
    process.exit(0);
  } else {
    console.log('Some tests failed');
    process.exit(1);
  }
}

runTests().catch((error) => {
  console.error('Test suite error:', error);
  process.exit(1);
});
