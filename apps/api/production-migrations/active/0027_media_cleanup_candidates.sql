-- Production contract follow-up: safe media cleanup candidates.
-- Phase 1 only marks candidates; it never deletes database rows or storage objects.

ALTER TABLE creative_media ADD COLUMN cleanup_status TEXT NOT NULL DEFAULT 'active'
  CHECK (cleanup_status IN ('active', 'candidate', 'quarantined', 'deleted'));
ALTER TABLE creative_media ADD COLUMN cleanup_marked_at TEXT;
ALTER TABLE creative_media ADD COLUMN cleanup_delete_after TEXT;
ALTER TABLE creative_media ADD COLUMN cleanup_reason TEXT;
ALTER TABLE creative_media ADD COLUMN cleanup_error TEXT;
ALTER TABLE creative_media ADD COLUMN deleted_at TEXT;

CREATE INDEX IF NOT EXISTS idx_creative_media_cleanup
  ON creative_media(cleanup_status, cleanup_delete_after, created_at);

CREATE TABLE IF NOT EXISTS media_cleanup_runs (
  id TEXT PRIMARY KEY,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  status TEXT NOT NULL CHECK (status IN ('running', 'succeeded', 'failed')),
  scanned_count INTEGER NOT NULL DEFAULT 0,
  marked_count INTEGER NOT NULL DEFAULT 0,
  skipped_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  details_json TEXT NOT NULL DEFAULT '{}',
  error_message TEXT
);

CREATE INDEX IF NOT EXISTS idx_media_cleanup_runs_started
  ON media_cleanup_runs(started_at DESC);
