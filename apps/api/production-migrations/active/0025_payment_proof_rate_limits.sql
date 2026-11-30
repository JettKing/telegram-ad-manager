-- Cross-Worker upload throttling for payment proof uploads.
CREATE TABLE IF NOT EXISTS payment_proof_upload_rate_limits (
  tenant_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  window_started_at TEXT NOT NULL,
  upload_count INTEGER NOT NULL DEFAULT 0 CHECK (upload_count >= 0),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, workspace_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_payment_proof_rate_limits_updated
  ON payment_proof_upload_rate_limits(updated_at);
