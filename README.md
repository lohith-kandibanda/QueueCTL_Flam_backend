# QueueCTL – Production-Grade Job Queue System

QueueCTL is a CLI-based background job queue system designed for production-style processing with multi-worker execution, persistent storage, retry with exponential backoff, and Dead Letter Queue (DLQ) support.

![QueueCTL Architecture](image.png)  
![QueueCTL Demo](image-1.png)

CLI Demo Videos:  
https://drive.google.com/drive/folders/1rrtayZ06jUlVpH4TEU1KAYsw8PA-SIxK?usp=sharing

---

## Features

- CLI-based interface for managing all operations
- Multiple worker processes for parallel job execution with proper locking
- Automatic retries with exponential backoff for failed jobs
- Dead Letter Queue (DLQ) for permanently failed jobs
- Persistent storage powered by SQLite
- Graceful shutdown ensuring workers finish current jobs before exit
- Runtime configuration support via CLI
- Full job lifecycle tracking and monitoring

---

## Installation

```bash
# Clone the repository
git clone https://github.com/lohith-kandibanda/QueueCTL_Flam_backend
cd queuectl

# Install dependencies
npm install

# Make CLI executable (Unix/Mac)
chmod +x bin/queuectl.js

# Link globally (optional)
npm link
```

---

## Quick Start

```bash
# Enqueue a job
queuectl enqueue '{"id":"job1","command":"echo Hello World"}'

# Start workers
queuectl worker start --count 3

# Check status
queuectl status

# List jobs
queuectl list --state pending

# Stop workers
queuectl worker stop
```

---

## Enqueue Jobs

```bash
# Basic job
queuectl enqueue '{"id":"job1","command":"echo Hello"}'

# Job with custom max retries
queuectl enqueue '{"id":"job2","command":"sleep 5","max_retries":5}'

# Multiple jobs
queuectl enqueue '{"id":"job3","command":"node script.js"}'
queuectl enqueue '{"id":"job4","command":"python process.py"}'
```

---

## Worker Management

```bash
# Start a single worker
queuectl worker start

# Start multiple workers
queuectl worker start --count 5

# Stop all workers gracefully
queuectl worker stop
```

---

## Status and Monitoring

```bash
# View overall status
queuectl status

# List all jobs
queuectl list

# List jobs by state
queuectl list --state pending
queuectl list --state completed
queuectl list --state failed
queuectl list --state dead
```

---

## Dead Letter Queue (DLQ)

```bash
# View DLQ jobs
queuectl dlq list

# Retry a job from DLQ
queuectl dlq retry job1
```

---

## Configuration

```bash
# List configuration
queuectl config list

# Set max retries (default: 3)
queuectl config set max-retries 5

# Set backoff base (default: 2)
queuectl config set backoff-base 3

# Get specific config value
queuectl config get max-retries
```

---

## Architecture Overview

### Job Lifecycle

```
pending → processing → completed
        ↓
       failed → (retry with backoff) → pending
                ↓
     (max retries exceeded)
                ↓
               dead (DLQ)
```

### Job States

| State      | Description                                            |
|------------|--------------------------------------------------------|
| pending    | Job waiting to be picked up by a worker                |
| processing | Job currently being executed by a worker               |
| completed  | Job executed successfully                              |
| failed     | Job failed but is retryable                            |
| dead       | Job permanently failed and moved to DLQ                |

### Component Architecture

```
        +-----------+
        |   CLI     |
        +-----------+
              |
   Enqueue / Config / Monitor
              |
        +-----------+
        | Database  | (SQLite)
        +-----------+
              |
         Worker Pool
     +-----------+-----------+-----------+
     | Worker 1  | Worker 2  | Worker N  |
```

---

## Key Components

### Database Layer (`src/database.js`)
- SQLite storage with WAL mode for concurrency
- Job persistence and state transitions
- Worker registration and heartbeat tracking
- Configuration storage

### Worker (`src/worker.js`)
- Job execution and process handling
- Retry logic with exponential backoff
- Graceful shutdown logic
- Worker heartbeat mechanism

### CLI (`bin/queuectl.js`)
- Command-line interface for all operations
- Worker process management
- Job, DLQ and configuration operations

---

## Retry Mechanism

Formula:

```
delay = backoff_base ^ attempts (in seconds)
```

Example (backoff_base = 2):

| Attempt | Delay |
|---------|--------|
| 1       | 2s     |
| 2       | 4s     |
| 3       | 8s     |

---

## Testing

### Run Tests

```bash
npm test
```

Includes tests for:

- Job enqueueing
- Status and listing
- Success, retry, and DLQ movement
- DLQ retry functionality
- Configuration management
- Multiple workers and concurrency
- Data persistence and crash recovery
- Invalid command handling

### Demo Script

```bash
npm run demo
```

---

## Troubleshooting

| Issue | Resolution |
|--------|----------------|
| Workers not processing jobs | Check with `queuectl status`, restart workers |
| Jobs stuck in processing | Auto recovers after 5 minutes or restart workers |
| Database locked errors | Ensure only one CLI command runs at a time, check disk space |

---

## License

MIT License

---

## Contributing

This project was built as part of a technical backend assignment, but contributions, issues, and suggestions are welcome.

---

## Submission Checklist

- All required commands functional  
- Retry and backoff implemented  
- Jobs persist after restart  
- DLQ operational  
- CLI user-friendly and documented  
- Code modular and maintainable  
- Tests implemented  
- Demo script included  

---

Built for the QueueCTL Backend Developer Internship
