-- SaaS subscription receipts are recorded separately from advertiser/channel ad revenue.
CREATE TABLE IF NOT EXISTS saas_financial_ledger_entries (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  subscription_id TEXT NOT NULL REFERENCES workspace_subscriptions(id) ON DELETE RESTRICT,
  checkout_request_id TEXT UNIQUE REFERENCES saas_checkout_requests(id) ON DELETE RESTRICT,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('subscription_charge', 'refund', 'adjustment')),
  direction TEXT NOT NULL CHECK (direction IN ('credit', 'debit')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'voided')),
  reason TEXT NOT NULL,
  actor_admin_id TEXT,
  actor_user_id TEXT,
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  CHECK (length(tenant_id) > 0 AND length(workspace_id) > 0)
);
CREATE INDEX IF NOT EXISTS idx_saas_financial_ledger_scope_time
  ON saas_financial_ledger_entries(tenant_id, workspace_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_saas_financial_ledger_type_time
  ON saas_financial_ledger_entries(entry_type, direction, status, occurred_at);
