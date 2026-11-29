-- Independent platform-admin sessions do not depend on tenant membership or workspace roles.
CREATE TABLE IF NOT EXISTS platform_admin_sessions (
  id TEXT PRIMARY KEY,
  telegram_user_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  CHECK (length(telegram_user_id) > 0),
  CHECK (length(display_name) <= 160)
);

CREATE INDEX IF NOT EXISTS idx_platform_admin_sessions_active
  ON platform_admin_sessions(telegram_user_id, expires_at, revoked_at);
