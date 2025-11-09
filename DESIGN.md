# QueueCTL - Architecture & Design Document

## Design Philosophy

QueueCTL is built on three core principles:

1. **Simplicity** – Easy to understand and use  
2. **Reliability** – Data persistence and graceful failure handling  
3. **Performance** – Efficient concurrent processing  

---

## System Architecture

### High-Level Architecture

```
┌──────────────────────────────────────────────────────────┐
│                        CLI Interface                      │
│     (Commander.js - User Commands & Output Formatting)    │
└────────────┬─────────────────────────────────────────────┘
             │
     ┌───────┴────────┬─────────────┬─────────────┐
     │                 │             │             │
     ▼                 ▼             ▼             ▼
┌───────────┐   ┌───────────┐   ┌──────────┐   ┌──────────┐
│  Enqueue   │   │   List     │   │  Config   │   │   DLQ     │
│ Operations │   │ Operations │   │   Mgmt    │   │   Mgmt    │
└─────┬─────┘   └─────┬──────┘   └────┬─────┘   └────┬─────┘
      │               │               │               │
      └───────────────┴───────────────┴───────────────┘
                          │
                          ▼
             ┌──────────────────────────────┐
             │         Database Layer        │
             │       (SQLite with WAL Mode)  │
             │       - Jobs Table            │
             │       - Config Table          │
             │       - Workers Table         │
             └──────────┬───────────────────┘
                        │
              ┌─────────┴──────────┐
              │                    │
              ▼                    ▼
       ┌────────────┐       ┌────────────┐
       │  Worker 1   │  ... │  Worker N   │
       │  (Process)  │      │  (Process)  │
       └────────────┘      └────────────┘
                │                │
                └──────────┬────┘
                           │
                           ▼
                ┌────────────────────┐
                │    Job Execution    │
                │     (Child Exec)    │
                └────────────────────┘
```

---

## Data Model

### Database Schema

```sql
-- Jobs Table
CREATE TABLE jobs (
  id TEXT PRIMARY KEY,                 -- Unique job identifier
  command TEXT NOT NULL,               -- Shell command to execute
  state TEXT NOT NULL,                 -- pending|processing|completed|failed|dead
  attempts INTEGER DEFAULT 0,          -- Current attempt count
  max_retries INTEGER DEFAULT 3,       -- Maximum retry attempts
  created_at TEXT NOT NULL,            -- ISO 8601 timestamp
  updated_at TEXT NOT NULL,            -- ISO 8601 timestamp
  locked_by TEXT,                      -- Worker ID holding lock
  locked_at TEXT,                      -- Lock acquisition time
  next_retry_at TEXT,                  -- Scheduled retry time
  error TEXT,                          -- Last error message
  output TEXT                          -- Command output
);

-- Indexes for performance
CREATE INDEX idx_state ON jobs(state);
CREATE INDEX idx_next_retry ON jobs(next_retry_at);
CREATE INDEX idx_locked ON jobs(locked_by);

-- Configuration Table
CREATE TABLE config (
  key TEXT PRIMARY KEY,                -- Config key
  value TEXT NOT NULL                  -- Config value (stored as string)
);

-- Workers Table
CREATE TABLE workers (
  id TEXT PRIMARY KEY,                 -- Worker ID (worker-{pid})
  started_at TEXT NOT NULL,            -- Worker start time
  last_heartbeat TEXT NOT NULL,        -- Last heartbeat timestamp
  status TEXT NOT NULL                 -- active|stopped
);
```

---

## Job State Machine

```
enqueue()
   │
   ▼
┌─────────┐
│ pending │◄────────────┐
└────┬────┘             │
     │                  │
     │                  │ retry()
 getNextJob()           │
     │                  │
     ▼                  │
┌────────────┐          │
│ processing │          │
└─────┬──────┘          │
      │                 │
      │           ┌─────┴─────┐
      │           │           │
      ▼           ▼           │
┌──────────┐  ┌────────┐      │
│ completed│  │ failed │──────┘
└──────────┘  └───┬────┘
                  │
         (max retries exceeded)
                  │
                  ▼
             ┌────────┐
             │  dead  │
             └────────┘
```

---

## Core Workflows

### 1. Job Enqueue Flow

1. User runs enqueue command  
2. Parse JSON payload  
3. Validate required fields (`id`, `command`)  
4. Add defaults (timestamps, max_retries if missing)  
5. Insert into database  
6. Return success or error  

---

### 2. Worker Processing Flow

1. Worker starts  
2. Registers in workers table  
3. Starts heartbeat timer (30 seconds interval)  
4. Main loop:  
   - Fetch next job (pending or failed with eligible retry time)  
   - Atomically lock job with worker ID  
   - Execute job via `child_process.exec`  
   - If success → mark completed  
   - If failure →  
     - Increment attempts  
     - If attempts < max_retries → calculate backoff and schedule retry  
     - Else → Move to DLQ (state = dead)  
   - Release lock and continue  

---

### 3. Retry Mechanism

1. Check if `attempts < max_retries`  
2. If yes:  
   - Calculate delay: `backoff_base ^ attempts`  
     (Example: 2^1 = 2s, 2^2 = 4s, 2^3 = 8s)  
   - Set `next_retry_at = now + delay`  
   - Update state to `failed`  
   - Worker will retry later  
3. If no:  
   - Move job to DLQ (`state = dead`)  

---
