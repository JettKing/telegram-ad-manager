-- Production contract follow-up: phase 2 cleanup execution support.
-- Only an explicit storage_object_key may be deleted from R2; Telegram file_id is not an R2 key.

ALTER TABLE creative_media ADD COLUMN storage_object_key TEXT;

CREATE INDEX IF NOT EXISTS idx_creative_media_cleanup_execution
  ON creative_media(cleanup_status, cleanup_delete_after, storage_object_key);
