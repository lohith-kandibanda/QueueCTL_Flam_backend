QueueCTL - Architecture & Design Document
Design Philosophy
QueueCTL is built on three core principles:

Simplicity: Easy to understand and use
Reliability: Data persistence and graceful failure handling
Performance: Efficient concurrent processing

System Architecture
High-Level Architecture
┌──────────────────────────────────────────────────────────┐
│ CLI Interface │
│ (Commander.js - User Commands & Output Formatting) │
└────────────┬─────────────────────────────────────────────┘
│
├─────────────┬─────────────┬─────────────┐
│ │ │ │
▼ ▼ ▼ ▼
┌───────────┐ ┌───────────┐ ┌──────────┐ ┌──────────┐
│ Enqueue │ │ List │ │ Config │ │ DLQ │
│ Operations│ │ Operations│ │ Mgmt │ │ Mgmt │
└─────┬─────┘ └─────┬─────┘ └────┬─────┘ └────┬─────┘
│ │ │ │
└─────────────┴─────────────┴─────────────┘
│
▼
┌──────────────────────────────┐
│ Database Layer │
│ (SQLite with WAL Mode) │
│ - Jobs Table │
│ - Config Table │
│ - Workers Table │
└──────────┬───────────────────┘
│
┌─────────────┴─────────────┐
│ │
▼ ▼
┌────────────┐ ┌────────────┐
│ Worker 1 │ ... │ Worker N │
│ (Process) │ │ (Process) │
└────────────┘ └────────────┘
│ │
└───────────┬───────────────┘
│
▼
┌────────────────┐
│ Job Execution │
│ (Child Exec) │
└────────────────┘
📊 Data Model
Database Schema
sql-- Jobs Table
CREATE TABLE jobs (
id TEXT PRIMARY KEY, -- Unique job identifier
command TEXT NOT NULL, -- Shell command to execute
state TEXT NOT NULL, -- pending|processing|completed|failed|dead
attempts INTEGER DEFAULT 0, -- Current attempt count
max_retries INTEGER DEFAULT 3, -- Maximum retry attempts
created_at TEXT NOT NULL, -- ISO 8601 timestamp
updated_at TEXT NOT NULL, -- ISO 8601 timestamp
locked_by TEXT, -- Worker ID holding lock
locked_at TEXT, -- Lock acquisition time
next_retry_at TEXT, -- Scheduled retry time
error TEXT, -- Last error message
output TEXT -- Command output
);

-- Indexes for performance
CREATE INDEX idx_state ON jobs(state);
CREATE INDEX idx_next_retry ON jobs(next_retry_at);
CREATE INDEX idx_locked ON jobs(locked_by);

-- Configuration Table
CREATE TABLE config (
key TEXT PRIMARY KEY, -- Config key
value TEXT NOT NULL -- Config value (stored as string)
);

-- Workers Table
CREATE TABLE workers (
id TEXT PRIMARY KEY, -- Worker ID (worker-{pid})
started_at TEXT NOT NULL, -- Worker start time
last_heartbeat TEXT NOT NULL, -- Last heartbeat timestamp
status TEXT NOT NULL -- active|stopped
);
Job State Machine
enqueue()
│
▼
┌─────────┐
│ pending │◄────────────┐
└────┬────┘ │
│ │
getNextJob() retry()
│ │
▼ │
┌────────────┐ │
│ processing │ │
└─────┬──────┘ │
│ │
┌─────┴─────┐ │
│ │ │
▼ ▼ │
┌──────────┐ ┌────────┐ │
│completed │ │ failed │─────┘
└──────────┘ └───┬────┘
│
(max retries exceeded)
│
▼
┌────────┐
│ dead │
└────────┘
🔄 Core Workflows

1. Job Enqueue Flow
   User Command
   │
   ├─► Parse JSON
   │
   ├─► Validate (id, command required)
   │
   ├─► Add defaults (max_retries, timestamps)
   │
   ├─► INSERT into database
   │
   └─► Return success/error
2. Worker Processing Flow
   Worker Start
   │
   ├─► Register in workers table
   │
   ├─► Start heartbeat timer (30s interval)
   │
   └─► Main Loop:
   │
   ├─► Query for next available job
   │ (state=pending OR failed+ready_for_retry)
   │
   ├─► Lock job (atomic UPDATE with worker_id)
   │
   ├─► Execute command via child_process.exec
   │
   ├─► Job Success?
   │ ├─► YES: Mark as completed
   │ └─► NO: Handle failure
   │ │
   │ ├─► Increment attempts
   │ │
   │ ├─► attempts < max_retries?
   │ │ ├─► YES: Calculate backoff
   │ │ │ Set next_retry_at
   │ │ │ Mark as failed
   │ │ │
   │ │ └─► NO: Move to DLQ (state=dead)
   │ │
   └───────┴─► Release lock, continue loop
3. Retry Mechanism
   Failed Job
   │
   ├─► Check: attempts < max_retries?
   │
   ├─► YES:
   │ │
   │ ├─► Calculate delay: backoff_base ^ attempts
   │ │ (e.g., 2^1=2s, 2^2=4s, 2^3=8s)
   │ │
   │ ├─► Set next_retry_at = now + delay
   │ │
   │ ├─► Update state to 'failed'
   │ │
   │ └─► Worker will pick it up when ready
   │
   └─► NO:
   │
   └─► Move to DLQ (state='dead')
