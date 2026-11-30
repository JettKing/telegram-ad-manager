-- Generated from the production schema inventory; no application data included.
-- This is a rebuild baseline for the external pre-0009 production schema.
PRAGMA foreign_keys = OFF;
CREATE TABLE ad_creatives (
  id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, workspace_id TEXT NOT NULL, name TEXT NOT NULL, title TEXT,
  content_text TEXT NOT NULL DEFAULT '', content_format TEXT NOT NULL DEFAULT 'plain' CHECK (content_format IN ('plain', 'html', 'markdownv2')),
  media_type TEXT NOT NULL DEFAULT 'text' CHECK (media_type IN ('text', 'photo', 'video', 'document', 'animation', 'media_group')),
  parse_mode TEXT CHECK (parse_mode IN ('HTML', 'MarkdownV2') OR parse_mode IS NULL), reply_markup_json TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'ready', 'archived')), version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT, FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT, FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE ad_customers (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  telegram_user_id TEXT,
  telegram_username TEXT,
  contact TEXT,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'telegram', 'portal', 'import')),
  notes TEXT,
  tags_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, workspace_id, telegram_user_id),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT
);
CREATE TABLE ad_order_events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  actor_user_id TEXT,
  from_status TEXT,
  to_status TEXT NOT NULL,
  reason TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (order_id) REFERENCES ad_orders(id) ON DELETE CASCADE,
  FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE "ad_orders" (id TEXT PRIMARY KEY, order_no TEXT NOT NULL UNIQUE, tenant_id TEXT NOT NULL, workspace_id TEXT NOT NULL, channel_id TEXT NOT NULL, customer_name TEXT, package_name TEXT, content_text TEXT NOT NULL, content_format TEXT NOT NULL DEFAULT 'plain' CHECK (content_format IN ('plain', 'html', 'markdownv2')), amount_minor INTEGER NOT NULL DEFAULT 0 CHECK (amount_minor >= 0), currency TEXT NOT NULL DEFAULT 'CNY', status TEXT NOT NULL DEFAULT 'draft', scheduled_at TEXT, published_at TEXT, idempotency_key TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, media_type TEXT NOT NULL DEFAULT 'text' CHECK (media_type IN ('text', 'photo', 'video', 'document', 'animation', 'media_group')), media_file_id TEXT, media_items_json TEXT, reply_markup_json TEXT, parse_mode TEXT CHECK (parse_mode IN ('HTML', 'MarkdownV2') OR parse_mode IS NULL), customer_id TEXT, package_id TEXT, list_price_minor INTEGER NOT NULL DEFAULT 0 CHECK (list_price_minor >= 0), discount_minor INTEGER NOT NULL DEFAULT 0 CHECK (discount_minor >= 0), total_due_minor INTEGER NOT NULL DEFAULT 0 CHECK (total_due_minor >= 0), payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'pending_payment', 'paid', 'partially_paid', 'refunded', 'partially_refunded')), creative_id TEXT REFERENCES ad_creatives(id) ON DELETE SET NULL, FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT, FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT, FOREIGN KEY (channel_id) REFERENCES telegram_channels(id) ON DELETE RESTRICT);
CREATE TABLE ad_packages (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  name TEXT NOT NULL,
  package_type TEXT NOT NULL CHECK (package_type IN ('text', 'photo', 'video', 'media_group', 'pinned', 'timed', 'multi_channel', 'custom')),
  description TEXT,
  price_minor INTEGER NOT NULL CHECK (price_minor >= 0),
  currency TEXT NOT NULL DEFAULT 'CNY',
  display_duration_seconds INTEGER,
  pin_duration_seconds INTEGER,
  config_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'archived')),
  is_public INTEGER NOT NULL DEFAULT 1 CHECK (is_public IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT
);
CREATE TABLE ad_schedules (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  schedule_type TEXT NOT NULL DEFAULT 'once' CHECK (schedule_type IN ('once', 'daily', 'weekly', 'custom')),
  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'paused', 'cancelled', 'completed')),
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL, repeat_until TEXT, interval_minutes INTEGER NOT NULL DEFAULT 0, occurrence_limit INTEGER, delay_seconds INTEGER NOT NULL DEFAULT 0, target_channels_json TEXT,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
  FOREIGN KEY (order_id) REFERENCES ad_orders(id) ON DELETE RESTRICT,
  FOREIGN KEY (channel_id) REFERENCES telegram_channels(id) ON DELETE RESTRICT
);
CREATE TABLE ad_templates (
  id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, workspace_id TEXT NOT NULL, name TEXT NOT NULL, description TEXT, snapshot_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')), created_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT, FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT, FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT,
  actor_user_id TEXT,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('user', 'admin', 'system', 'telegram')),
  action TEXT NOT NULL,
  object_type TEXT NOT NULL,
  object_id TEXT,
  before_summary TEXT,
  after_summary TEXT,
  source TEXT,
  result TEXT NOT NULL CHECK (result IN ('success', 'failure', 'denied')),
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE SET NULL,
  FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE channel_binding_attempts (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  actor_user_id TEXT NOT NULL,
  bot_identity_id TEXT,
  requested_chat_id TEXT NOT NULL,
  resolved_chat_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('started', 'verified', 'permission_error', 'not_found', 'failed')),
  requester_is_admin INTEGER NOT NULL DEFAULT 0 CHECK (requester_is_admin IN (0, 1)),
  bot_is_admin INTEGER NOT NULL DEFAULT 0 CHECK (bot_is_admin IN (0, 1)),
  can_post_messages INTEGER NOT NULL DEFAULT 0 CHECK (can_post_messages IN (0, 1)),
  can_pin_messages INTEGER NOT NULL DEFAULT 0 CHECK (can_pin_messages IN (0, 1)),
  can_delete_messages INTEGER NOT NULL DEFAULT 0 CHECK (can_delete_messages IN (0, 1)),
  error_code TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL,
  completed_at TEXT,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
  FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  FOREIGN KEY (bot_identity_id) REFERENCES telegram_bot_identities(id) ON DELETE SET NULL
);
CREATE TABLE creative_buttons (
  id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, workspace_id TEXT NOT NULL, creative_id TEXT NOT NULL, label TEXT NOT NULL, url TEXT NOT NULL,
  row_index INTEGER NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0, enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT, FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT, FOREIGN KEY (creative_id) REFERENCES ad_creatives(id) ON DELETE CASCADE
);
CREATE TABLE creative_media (
  id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, workspace_id TEXT NOT NULL, creative_id TEXT NOT NULL, bot_identity_id TEXT,
  media_type TEXT NOT NULL CHECK (media_type IN ('photo', 'video', 'document', 'animation')), file_id TEXT NOT NULL, file_unique_id TEXT,
  file_name TEXT, mime_type TEXT, file_size INTEGER, width INTEGER, height INTEGER, duration_seconds INTEGER, thumbnail_file_id TEXT,
  media_group_id TEXT, caption TEXT, sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT, FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
  FOREIGN KEY (creative_id) REFERENCES ad_creatives(id) ON DELETE CASCADE, FOREIGN KEY (bot_identity_id) REFERENCES telegram_bot_identities(id) ON DELETE SET NULL
);
CREATE TABLE customer_portal_tokens (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  last_used_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
  FOREIGN KEY (customer_id) REFERENCES ad_customers(id) ON DELETE RESTRICT
);
CREATE TABLE financial_ledger_entries (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  order_id TEXT,
  payment_submission_id TEXT,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('charge', 'payment', 'refund', 'reversal', 'adjustment')),
  direction TEXT NOT NULL CHECK (direction IN ('debit', 'credit')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL,
  original_entry_id TEXT,
  reason TEXT NOT NULL,
  actor_user_id TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
  FOREIGN KEY (order_id) REFERENCES ad_orders(id) ON DELETE RESTRICT,
  FOREIGN KEY (payment_submission_id) REFERENCES payment_submissions(id) ON DELETE RESTRICT,
  FOREIGN KEY (original_entry_id) REFERENCES financial_ledger_entries(id) ON DELETE RESTRICT,
  FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE ops_alert_events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT,
  workspace_id TEXT,
  fingerprint TEXT NOT NULL,
  component TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'critical')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acknowledged', 'resolved', 'muted')),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  occurrence_count INTEGER NOT NULL DEFAULT 1,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  acknowledged_by TEXT,
  acknowledged_at TEXT,
  resolved_by TEXT,
  resolved_at TEXT,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE SET NULL,
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE SET NULL,
  FOREIGN KEY (acknowledged_by) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (resolved_by) REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE ops_health_snapshots (
  id TEXT PRIMARY KEY,
  tenant_id TEXT,
  workspace_id TEXT,
  component TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ok', 'degraded', 'down', 'not_configured')),
  latency_ms INTEGER,
  details_json TEXT NOT NULL DEFAULT '{}',
  checked_at TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'monitor' CHECK (source IN ('monitor', 'request', 'worker', 'cron')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE SET NULL,
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE SET NULL
);
CREATE TABLE ops_notification_channels (
  id TEXT PRIMARY KEY,
  tenant_id TEXT,
  workspace_id TEXT,
  channel_type TEXT NOT NULL CHECK (channel_type IN ('telegram', 'email', 'webhook')),
  destination_ref TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'not_configured' CHECK (status IN ('active', 'disabled', 'not_configured')),
  secret_ref TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, workspace_id, channel_type, destination_ref),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE SET NULL,
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE SET NULL
);
CREATE TABLE ops_notification_outbox (
  id TEXT PRIMARY KEY,
  alert_id TEXT NOT NULL,
  channel_id TEXT,
  event_type TEXT NOT NULL CHECK (event_type IN ('triggered', 'recovered', 'test')),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'sent', 'failed', 'cancelled')),
  attempts INTEGER NOT NULL DEFAULT 0,
  available_at TEXT NOT NULL,
  sent_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (alert_id) REFERENCES ops_alert_events(id) ON DELETE CASCADE,
  FOREIGN KEY (channel_id) REFERENCES ops_notification_channels(id) ON DELETE SET NULL
);
CREATE TABLE payment_submissions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
  currency TEXT NOT NULL,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('bank_transfer', 'alipay', 'wechat', 'cash', 'crypto', 'other')),
  transaction_no TEXT,
  proof_file_ref TEXT,
  paid_at TEXT,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'approved', 'rejected')),
  reviewed_by TEXT,
  reviewed_at TEXT,
  review_note TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
  FOREIGN KEY (order_id) REFERENCES ad_orders(id) ON DELETE RESTRICT,
  FOREIGN KEY (customer_id) REFERENCES ad_customers(id) ON DELETE RESTRICT,
  FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE permissions (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE publish_task_logs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  attempt INTEGER NOT NULL,
  status TEXT NOT NULL,
  message TEXT,
  duration_ms INTEGER,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (task_id) REFERENCES publish_tasks(id) ON DELETE CASCADE
);
CREATE TABLE publish_tasks (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  schedule_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'succeeded', 'failed', 'uncertain', 'cancelled', 'dead_letter')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  available_at TEXT NOT NULL,
  locked_at TEXT,
  completed_at TEXT,
  telegram_message_ids_json TEXT,
  last_error_code TEXT,
  last_error_message TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL, queue_dispatched_at TEXT,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
  FOREIGN KEY (order_id) REFERENCES ad_orders(id) ON DELETE RESTRICT,
  FOREIGN KEY (schedule_id) REFERENCES ad_schedules(id) ON DELETE RESTRICT,
  FOREIGN KEY (channel_id) REFERENCES telegram_channels(id) ON DELETE RESTRICT
);
CREATE TABLE role_permissions (
  role_id TEXT NOT NULL,
  permission_id TEXT NOT NULL,
  PRIMARY KEY (role_id, permission_id),
  FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
  FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE
);
CREATE TABLE roles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  scope TEXT NOT NULL CHECK (scope IN ('platform', 'tenant', 'workspace')),
  description TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL
);
CREATE TABLE system_job_logs (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  tenant_id TEXT,
  attempt INTEGER NOT NULL,
  status TEXT NOT NULL,
  message TEXT,
  duration_ms INTEGER,
  created_at TEXT NOT NULL,
  FOREIGN KEY (job_id) REFERENCES system_jobs(id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE SET NULL
);
CREATE TABLE system_jobs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT,
  job_type TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'succeeded', 'failed', 'uncertain', 'cancelled', 'dead_letter')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  available_at TEXT NOT NULL,
  locked_at TEXT,
  completed_at TEXT,
  last_error_code TEXT,
  last_error_message TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE SET NULL
);
CREATE TABLE system_settings (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL CHECK (scope IN ('platform', 'tenant')),
  tenant_id TEXT,
  setting_key TEXT NOT NULL,
  value_json TEXT NOT NULL,
  is_sensitive INTEGER NOT NULL DEFAULT 0 CHECK (is_sensitive IN (0, 1)),
  updated_at TEXT NOT NULL,
  UNIQUE (scope, tenant_id, setting_key),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
);
CREATE TABLE telegram_bot_identities (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  username TEXT,
  status TEXT NOT NULL DEFAULT 'not_configured' CHECK (status IN ('active', 'disabled', 'not_configured')),
  token_secret_name TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
, telegram_user_id TEXT);
CREATE TABLE telegram_channel_permissions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  can_post_messages INTEGER NOT NULL DEFAULT 0 CHECK (can_post_messages IN (0, 1)),
  can_pin_messages INTEGER NOT NULL DEFAULT 0 CHECK (can_pin_messages IN (0, 1)),
  can_delete_messages INTEGER NOT NULL DEFAULT 0 CHECK (can_delete_messages IN (0, 1)),
  checked_at TEXT NOT NULL,
  error_code TEXT,
  error_message TEXT,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (channel_id) REFERENCES telegram_channels(id) ON DELETE RESTRICT
);
CREATE TABLE telegram_channels (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  bot_identity_id TEXT NOT NULL,
  telegram_chat_id TEXT NOT NULL,
  username TEXT,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_verification' CHECK (status IN ('pending_verification', 'active', 'permission_error', 'unbound', 'archived')),
  last_verified_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (bot_identity_id, telegram_chat_id),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
  FOREIGN KEY (bot_identity_id) REFERENCES telegram_bot_identities(id) ON DELETE RESTRICT
);
CREATE TABLE telegram_updates (
  id TEXT PRIMARY KEY,
  bot_identity_id TEXT NOT NULL,
  update_id INTEGER NOT NULL,
  payload_json TEXT NOT NULL,
  processing_status TEXT NOT NULL DEFAULT 'received' CHECK (processing_status IN ('received', 'processing', 'processed', 'failed')),
  error_message TEXT,
  received_at TEXT NOT NULL,
  processed_at TEXT,
  UNIQUE (bot_identity_id, update_id),
  FOREIGN KEY (bot_identity_id) REFERENCES telegram_bot_identities(id) ON DELETE RESTRICT
);
CREATE TABLE telegram_webhook_logs (
  id TEXT PRIMARY KEY,
  bot_identity_id TEXT,
  update_id INTEGER,
  request_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('accepted', 'rejected', 'failed')),
  response_code INTEGER NOT NULL,
  error_code TEXT,
  duration_ms INTEGER,
  created_at TEXT NOT NULL,
  FOREIGN KEY (bot_identity_id) REFERENCES telegram_bot_identities(id) ON DELETE SET NULL
);
CREATE TABLE template_usage (
  id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, workspace_id TEXT NOT NULL, template_id TEXT NOT NULL, creative_id TEXT, actor_user_id TEXT, created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT, FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT, FOREIGN KEY (template_id) REFERENCES ad_templates(id) ON DELETE RESTRICT, FOREIGN KEY (creative_id) REFERENCES ad_creatives(id) ON DELETE SET NULL, FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE tenant_members (
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'manager', 'editor', 'finance', 'viewer')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'invited', 'suspended')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, user_id),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE TABLE tenants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'frozen', 'deleted')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE user_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  tenant_id TEXT,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT
);
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  telegram_user_id TEXT NOT NULL UNIQUE,
  telegram_username TEXT,
  display_name TEXT NOT NULL,
  language_code TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE workspace_members (
  workspace_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'manager', 'editor', 'finance', 'viewer')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'invited', 'suspended')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, user_id),
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE TABLE workspaces (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, slug),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT
);
INSERT INTO schema_migrations(version, applied_at) VALUES ('0001','baseline'),('0002','baseline'),('0003','baseline'),('0004','baseline'),('0005','baseline'),('0006','baseline'),('0007','baseline'),('0008','baseline');
CREATE INDEX idx_ad_orders_channel_schedule ON ad_orders(channel_id, scheduled_at, status);
CREATE INDEX idx_ad_orders_tenant_status ON ad_orders(tenant_id, workspace_id, status, created_at);
CREATE INDEX idx_ad_schedules_channel_window ON ad_schedules(channel_id, start_at, end_at, status);
CREATE INDEX idx_audit_tenant_created ON audit_logs(tenant_id, created_at);
CREATE INDEX idx_binding_attempts_status ON channel_binding_attempts(status, created_at);
CREATE INDEX idx_binding_attempts_tenant_created ON channel_binding_attempts(tenant_id, created_at);
CREATE UNIQUE INDEX idx_bot_identities_telegram_user ON telegram_bot_identities(telegram_user_id);
CREATE INDEX idx_channels_tenant_workspace ON telegram_channels(tenant_id, workspace_id, status);
CREATE INDEX idx_creative_buttons_scope_creative ON creative_buttons(tenant_id, workspace_id, creative_id, row_index, sort_order);
CREATE INDEX idx_creative_media_scope_creative ON creative_media(tenant_id, workspace_id, creative_id, sort_order);
CREATE INDEX idx_creatives_scope_updated ON ad_creatives(tenant_id, workspace_id, updated_at);
CREATE INDEX idx_customers_tenant_name ON ad_customers(tenant_id, workspace_id, status, display_name);
CREATE INDEX idx_job_logs_job_created ON system_job_logs(job_id, created_at);
CREATE INDEX idx_jobs_status_available ON system_jobs(status, available_at);
CREATE INDEX idx_jobs_tenant_type ON system_jobs(tenant_id, job_type, status);
CREATE INDEX idx_ledger_order ON financial_ledger_entries(order_id, created_at);
CREATE INDEX idx_ledger_tenant_created ON financial_ledger_entries(tenant_id, workspace_id, created_at);
CREATE UNIQUE INDEX idx_ops_alert_active_fingerprint ON ops_alert_events(fingerprint) WHERE status IN ('open', 'acknowledged', 'muted');
CREATE INDEX idx_ops_alert_status_seen ON ops_alert_events(status, last_seen_at DESC);
CREATE INDEX idx_ops_alert_tenant_status ON ops_alert_events(tenant_id, workspace_id, status, last_seen_at DESC);
CREATE INDEX idx_ops_health_component_checked ON ops_health_snapshots(component, checked_at DESC);
CREATE INDEX idx_ops_health_tenant_checked ON ops_health_snapshots(tenant_id, workspace_id, checked_at DESC);
CREATE INDEX idx_ops_outbox_ready ON ops_notification_outbox(status, available_at, created_at);
CREATE INDEX idx_order_events_order_created ON ad_order_events(order_id, created_at);
CREATE INDEX idx_orders_customer_payment ON ad_orders(tenant_id, workspace_id, customer_id, payment_status, created_at);
CREATE INDEX idx_packages_public ON ad_packages(tenant_id, workspace_id, status, is_public);
CREATE UNIQUE INDEX idx_payment_submissions_transaction_unique ON payment_submissions(tenant_id, workspace_id, transaction_no) WHERE transaction_no IS NOT NULL AND TRIM(transaction_no) <> '';
CREATE INDEX idx_payments_order_status ON payment_submissions(tenant_id, workspace_id, order_id, status, created_at);
CREATE INDEX idx_portal_tokens_lookup ON customer_portal_tokens(token_hash, revoked_at, expires_at);
CREATE INDEX idx_publish_tasks_dispatch_ready ON publish_tasks(status, available_at, queue_dispatched_at, created_at);
CREATE INDEX idx_publish_tasks_ready ON publish_tasks(status, available_at, created_at);
CREATE INDEX idx_publish_tasks_tenant_status ON publish_tasks(tenant_id, workspace_id, status, created_at);
CREATE INDEX idx_schedules_repeat_window ON ad_schedules(tenant_id, workspace_id, repeat_until, status);
CREATE INDEX idx_template_usage_template ON template_usage(tenant_id, workspace_id, template_id, created_at);
CREATE INDEX idx_templates_scope_updated ON ad_templates(tenant_id, workspace_id, updated_at);
CREATE INDEX idx_tenant_members_user ON tenant_members(user_id);
CREATE INDEX idx_updates_status ON telegram_updates(processing_status, received_at);
CREATE INDEX idx_webhook_logs_created ON telegram_webhook_logs(created_at);
CREATE INDEX idx_workspace_members_tenant_user ON workspace_members(tenant_id, user_id);
CREATE INDEX idx_workspaces_tenant_status ON workspaces(tenant_id, status);
PRAGMA foreign_keys = ON;
