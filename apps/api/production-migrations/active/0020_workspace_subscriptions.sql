-- Workspace-scoped SaaS subscription foundation; intentionally independent of the external pre-0009 baseline.
-- Keep this schema separate from advertiser-to-channel ad revenue and legacy tenant_subscriptions.

CREATE TABLE IF NOT EXISTS saas_subscription_plans (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS saas_subscription_prices (
  plan_id TEXT NOT NULL REFERENCES saas_subscription_plans(id) ON DELETE RESTRICT,
  billing_period TEXT NOT NULL CHECK (billing_period IN ('monthly', 'yearly', 'lifetime')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
  currency TEXT NOT NULL DEFAULT 'CNY' CHECK (length(currency) = 3),
  PRIMARY KEY (plan_id, billing_period)
);

CREATE TABLE IF NOT EXISTS saas_plan_entitlements (
  plan_id TEXT NOT NULL REFERENCES saas_subscription_plans(id) ON DELETE RESTRICT,
  entitlement_key TEXT NOT NULL,
  limit_value INTEGER CHECK (limit_value IS NULL OR limit_value >= 0),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  PRIMARY KEY (plan_id, entitlement_key)
);

CREATE TABLE IF NOT EXISTS workspace_subscriptions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  plan_id TEXT NOT NULL REFERENCES saas_subscription_plans(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('trialing', 'active', 'past_due', 'frozen', 'expired', 'cancelled')),
  current_period_start TEXT NOT NULL,
  current_period_end TEXT NOT NULL,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0 CHECK (cancel_at_period_end IN (0, 1)),
  read_only_after_expiry INTEGER NOT NULL DEFAULT 1 CHECK (read_only_after_expiry IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (length(tenant_id) > 0 AND length(workspace_id) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_workspace_current_saas_subscription
  ON workspace_subscriptions(tenant_id, workspace_id)
  WHERE status IN ('trialing', 'active', 'past_due', 'frozen');
CREATE INDEX IF NOT EXISTS idx_workspace_subscription_expiry
  ON workspace_subscriptions(status, current_period_end);

CREATE TABLE IF NOT EXISTS saas_checkout_requests (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  plan_id TEXT NOT NULL REFERENCES saas_subscription_plans(id) ON DELETE RESTRICT,
  billing_period TEXT NOT NULL CHECK (billing_period IN ('monthly', 'yearly', 'lifetime')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
  currency TEXT NOT NULL DEFAULT 'CNY' CHECK (length(currency) = 3),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'rejected', 'cancelled')),
  idempotency_key TEXT NOT NULL,
  payment_reference TEXT,
  proof_object_key TEXT,
  requested_by TEXT,
  reviewed_by TEXT,
  reviewed_at TEXT,
  review_note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, workspace_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_saas_checkout_workspace_status
  ON saas_checkout_requests(tenant_id, workspace_id, status, created_at);

CREATE TABLE IF NOT EXISTS saas_subscription_events (
  id TEXT PRIMARY KEY,
  subscription_id TEXT NOT NULL REFERENCES workspace_subscriptions(id) ON DELETE RESTRICT,
  checkout_request_id TEXT UNIQUE REFERENCES saas_checkout_requests(id) ON DELETE RESTRICT,
  tenant_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  before_json TEXT,
  after_json TEXT,
  actor_user_id TEXT,
  actor_admin_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_saas_subscription_events_workspace
  ON saas_subscription_events(tenant_id, workspace_id, created_at);

CREATE TABLE IF NOT EXISTS workspace_subscription_usage (
  tenant_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  period_key TEXT NOT NULL,
  entitlement_key TEXT NOT NULL,
  used_value INTEGER NOT NULL DEFAULT 0 CHECK (used_value >= 0),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, workspace_id, period_key, entitlement_key)
);

CREATE TABLE IF NOT EXISTS workspace_subscription_usage_events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  event_key TEXT NOT NULL,
  period_key TEXT NOT NULL,
  entitlement_key TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  created_at TEXT NOT NULL,
  UNIQUE (tenant_id, workspace_id, event_key)
);
CREATE INDEX IF NOT EXISTS idx_workspace_saas_usage_period
  ON workspace_subscription_usage_events(tenant_id, workspace_id, period_key, entitlement_key);

CREATE TABLE IF NOT EXISTS saas_platform_audit_events (
  id TEXT PRIMARY KEY,
  actor_admin_id TEXT,
  actor_user_id TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  tenant_id TEXT,
  workspace_id TEXT,
  before_json TEXT,
  after_json TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_saas_platform_audit_scope
  ON saas_platform_audit_events(tenant_id, workspace_id, created_at);

INSERT OR IGNORE INTO saas_subscription_plans (id, code, name, description, is_active, version, created_at, updated_at)
VALUES
  ('saas-free-v1', 'free', 'FREE', '基础功能，适用于个人工作空间', 1, 1, '2026-11-30T00:00:00.000Z', '2026-11-30T00:00:00.000Z'),
  ('saas-pro-v1', 'pro', 'PRO', '面向专业运营团队', 1, 1, '2026-11-30T00:00:00.000Z', '2026-11-30T00:00:00.000Z'),
  ('saas-business-v1', 'business', 'BUSINESS', '面向多频道、多成员团队', 1, 1, '2026-11-30T00:00:00.000Z', '2026-11-30T00:00:00.000Z');

INSERT OR IGNORE INTO saas_subscription_prices (plan_id, billing_period, amount_minor, currency)
VALUES
  ('saas-free-v1', 'monthly', 0, 'CNY'),
  ('saas-pro-v1', 'monthly', 7900, 'CNY'),
  ('saas-pro-v1', 'yearly', 79000, 'CNY'),
  ('saas-business-v1', 'monthly', 19900, 'CNY'),
  ('saas-business-v1', 'yearly', 199000, 'CNY');

INSERT OR IGNORE INTO saas_plan_entitlements (plan_id, entitlement_key, limit_value, enabled)
VALUES
  ('saas-free-v1', 'max_channels', 1, 1),
  ('saas-free-v1', 'monthly_orders', 5, 1),
  ('saas-free-v1', 'max_members', 1, 1),
  ('saas-free-v1', 'data_retention_days', 30, 1),
  ('saas-free-v1', 'advanced_analytics', NULL, 0),
  ('saas-free-v1', 'auto_scheduling', NULL, 0),
  ('saas-pro-v1', 'max_channels', 10, 1),
  ('saas-pro-v1', 'monthly_orders', 200, 1),
  ('saas-pro-v1', 'max_members', 3, 1),
  ('saas-pro-v1', 'data_retention_days', 180, 1),
  ('saas-pro-v1', 'advanced_analytics', NULL, 1),
  ('saas-pro-v1', 'auto_scheduling', NULL, 1),
  ('saas-business-v1', 'max_channels', 30, 1),
  ('saas-business-v1', 'monthly_orders', 1000, 1),
  ('saas-business-v1', 'max_members', 10, 1),
  ('saas-business-v1', 'data_retention_days', 365, 1),
  ('saas-business-v1', 'advanced_analytics', NULL, 1),
  ('saas-business-v1', 'auto_scheduling', NULL, 1),
  ('saas-business-v1', 'multi_workspace_management', NULL, 1);
