-- Allow idempotent platform-admin adjustments and refunds without mixing ad revenue.
ALTER TABLE saas_financial_ledger_entries ADD COLUMN idempotency_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_saas_financial_ledger_idempotency
  ON saas_financial_ledger_entries(idempotency_key)
  WHERE idempotency_key IS NOT NULL;
