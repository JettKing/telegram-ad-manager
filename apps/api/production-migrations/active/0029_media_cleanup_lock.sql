-- Production contract follow-up: serialize scheduled media cleanup runs.
-- A single row is used as a D1-backed lease; stale leases are recoverable by the Worker.

CREATE TABLE IF NOT EXISTS media_cleanup_lock (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  run_id TEXT NOT NULL,
  acquired_at TEXT NOT NULL
);
