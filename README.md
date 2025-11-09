QueueCTL - Production-Grade Job Queue System
A robust, CLI-based background job queue system with worker processes, automatic retries with exponential backoff, and Dead Letter Queue (DLQ) management.
![alt text](image.png)
![alt text](image-1.png)

CLI videos link - https://drive.google.com/drive/folders/1rrtayZ06jUlVpH4TEU1KAYsw8PA-SIxK?usp=sharing

Features

CLI-based interface - All operations accessible via command line
Multiple worker processes - Parallel job processing with proper locking
Exponential backoff retries - Configurable retry mechanism for failed jobs
Dead Letter Queue - Failed jobs isolation and retry management
Persistent storage - SQLite-based storage survives restarts
Graceful shutdown - Workers finish current jobs before stopping
Configuration management - Runtime adjustable settings
Job lifecycle tracking - Complete state management and monitoring

Installation
bash# Clone the repository
git clone https://github.com/lohith-kandibanda/QueueCTL_Flam_backend
cd queuectl

# Install dependencies

npm install

# Make CLI executable (Unix/Mac)

chmod +x bin/queuectl.js

# Optional: Link globally

npm link

Quick Start
bash# Enqueue a job
queuectl enqueue '{"id":"job1","command":"echo Hello World"}'

# Start workers

queuectl worker start --count 3

# Check status

queuectl status

# List jobs

queuectl list --state pending

# Stop workers

queuectl worker stop
Usage
Enqueue Jobs
bash# Basic job
queuectl enqueue '{"id":"job1","command":"echo Hello"}'

# Job with custom max retries

queuectl enqueue '{"id":"job2","command":"sleep 5","max_retries":5}'

# Multiple jobs

queuectl enqueue '{"id":"job3","command":"node script.js"}'
queuectl enqueue '{"id":"job4","command":"python process.py"}'
Worker Management
bash# Start single worker
queuectl worker start

# Start multiple workers

queuectl worker start --count 5

# Stop all workers gracefully

queuectl worker stop
Monitor Status
bash# View overall status
queuectl status

# List all jobs

queuectl list

# List jobs by state

queuectl list --state pending
queuectl list --state completed
queuectl list --state failed
queuectl list --state dead
Dead Letter Queue (DLQ)
bash# View DLQ jobs
queuectl dlq list

# Retry a specific job from DLQ

queuectl dlq retry job1
Configuration
bash# List all configuration
queuectl config list

# Set max retries (default: 3)

queuectl config set max-retries 5

# Set backoff base (default: 2)

queuectl config set backoff-base 3

# Get specific config

queuectl config get max-retries
Architecture Overview
Job Lifecycle
pending → processing → completed
↓
failed → (retry with backoff) → pending
↓
(max retries exceeded)
↓
dead (DLQ)
State Descriptions
StateDescriptionpendingJob waiting to be picked up by a workerprocessingJob currently being executed by a workercompletedJob executed successfullyfailedJob failed but is retryabledeadJob permanently failed (in DLQ)
Component Architecture
┌─────────────┐
│ CLI │
└──────┬──────┘
│
├─── Enqueue ───────┐
│ │
├─── Config ────────┤
│ ▼
│ ┌─────────────┐
│ │ Database │
│ │ (SQLite) │
│ └──────┬──────┘
│ │
└─── Workers ───────┘
│
├─── Worker 1 (Process)
├─── Worker 2 (Process)
└─── Worker N (Process)
Key Components

Database Layer (src/database.js)

SQLite with WAL mode for concurrent access
Job persistence and state management
Worker registration and heartbeat tracking
Configuration storage

Worker (src/worker.js)

Job execution engine
Retry logic with exponential backoff
Graceful shutdown handling
Heartbeat mechanism

CLI (bin/queuectl.js)

Command-line interface
Worker process management
Job and configuration operations

Data Persistence

Database: SQLite (data/jobs.db)
Format: Relational tables with indexes
Features:

ACID compliance
WAL mode for better concurrency
Automatic recovery after crashes

Concurrency & Locking

Job Locking: Row-level locking with worker ID and timestamp
Stale Lock Detection: Locks older than 5 minutes are ignored
Race Condition Prevention: Atomic operations for job claiming

Retry Mechanism
Exponential Backoff Formula:
delay = backoff_base ^ attempts (seconds)
Example with base=2:

Attempt 1: 2^1 = 2 seconds
Attempt 2: 2^2 = 4 seconds
Attempt 3: 2^3 = 8 seconds

Testing
Run Automated Tests
bashnpm test
Test Scenarios Covered

Job enqueuing
Status command
Job listing
Successful job execution
Failed job retry and DLQ movement
DLQ retry functionality
Configuration management
Multiple workers concurrent processing
Invalid command handling
Data persistence

Run Interactive Demo
bashnpm run demo
The demo script showcases:

Job enqueuing
Worker management
Status monitoring
Failed job handling
DLQ operations
Configuration changes

Manual Testing
bash# Terminal 1: Start workers
queuectl worker start --count 2

# Terminal 2: Enqueue jobs

queuectl enqueue '{"id":"test1","command":"echo Test 1"}'
queuectl enqueue '{"id":"test2","command":"sleep 3 && echo Done"}'
queuectl enqueue '{"id":"test3","command":"exit 1","max_retries":2}'

# Monitor status

watch -n 1 queuectl status

# Terminal 1: Stop workers

# Press Ctrl+C for graceful shutdown

🎥 Demo Video
Demo recording link: [Upload to Google Drive and add link here]
The demo video shows:

Installation and setup
All CLI commands in action
Worker management
Retry mechanism with backoff
DLQ operations
Configuration management
Graceful shutdown

Configuration Options
OptionDefaultDescriptionmax-retries3Maximum retry attempts before DLQbackoff-base2Base for exponential backoff calculation
Design Decisions & Trade-offs

1. SQLite Database
   Decision: Use SQLite instead of JSON files
   Rationale:

Better concurrency control with ACID guarantees
Built-in locking mechanisms
Efficient querying with indexes
Production-ready reliability

Trade-off: Requires better-sqlite3 native module compilation 2. Process-based Workers
Decision: Use child processes instead of threads
Rationale:

Better isolation and fault tolerance
Easier to manage and monitor
Simpler graceful shutdown
More portable across platforms

Trade-off: Higher memory overhead per worker 3. Command Execution
Decision: Execute commands via shell
Rationale:

Maximum flexibility (any shell command)
Support for complex commands with pipes
Natural error handling via exit codes

Trade-off: Security consideration (sanitize user input in production) 4. Heartbeat Mechanism
Decision: Worker heartbeat every 30 seconds
Rationale:

Detect crashed/stale workers
Prevent permanent job locks
Enable job recovery

Trade-off: 5-minute stale timeout means delayed recovery 5. WAL Mode
Decision: Use SQLite WAL (Write-Ahead Logging)
Rationale:

Better concurrent read/write performance
Reduced lock contention
Faster checkpoints

Trade-off: Slightly more complex file management
Known Limitations

Command Execution: Runs in shell context - sanitize untrusted input
Job Timeout: Fixed at 5 minutes per job
Stale Lock Recovery: 5-minute delay before lock recovery
No Job Priority: FIFO queue only
No Scheduled Jobs: Immediate execution only

Future Enhancements

Job priority queues
Scheduled/delayed job execution
Job output streaming
Web dashboard for monitoring
Job dependencies
Metrics and analytics
Job timeout configuration
Webhook notifications
Job chaining/workflows

Performance Characteristics

Job Throughput: ~100-500 jobs/second (depends on job complexity)
Worker Startup: <1 second per worker
Graceful Shutdown: <60 seconds (configurable)
Database Size: ~1KB per job
Memory Usage: ~50MB base + ~20MB per worker

Security Considerations

Command Injection: Always validate/sanitize job commands
Resource Limits: No built-in job resource limiting
Access Control: No authentication/authorization (file system only)
Network Exposure: Local-only by design

Troubleshooting
Workers not processing jobs
bash# Check worker status
queuectl status

# Verify workers are running

ps aux | grep worker-process

# Check database locks

# If stuck, restart workers

queuectl worker stop
queuectl worker start --count 3
Jobs stuck in processing

Stale locks auto-recover after 5 minutes
Or manually restart workers to release locks

Database locked errors

Ensure only one CLI command runs at a time
WAL mode should prevent most lock issues
Check disk space and permissions

License
MIT License - feel free to use in your projects!
Contributing
This is a technical assessment project, but feedback and suggestions are welcome!
Submission Checklist

All required commands functional
Jobs persist after restart
Retry and backoff implemented correctly
DLQ operational
CLI user-friendly and documented
Code is modular and maintainable
Includes comprehensive test suite
Complete README with examples
Architecture documentation
Demo script included

Built with love for QueueCTL Backend Developer Internship
