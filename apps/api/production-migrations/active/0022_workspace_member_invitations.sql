-- Workspace member invitations are explicit and separately tracked from active memberships.
CREATE TABLE IF NOT EXISTS workspace_member_invitations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  invited_telegram_user_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'manager', 'editor', 'finance', 'viewer')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
  invited_by_user_id TEXT NOT NULL,
  accepted_by_user_id TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (length(tenant_id) > 0 AND length(workspace_id) > 0 AND length(invited_telegram_user_id) > 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_workspace_pending_invite_target
  ON workspace_member_invitations(tenant_id, workspace_id, invited_telegram_user_id)
  WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_workspace_invites_status_expiry
  ON workspace_member_invitations(tenant_id, workspace_id, status, expires_at);
