-- Self-hosted USDT/TRC20 subscription collection.
-- Funds go directly to the configured public TRON address; no private key is stored here.
ALTER TABLE saas_checkout_requests ADD COLUMN payment_asset TEXT;
ALTER TABLE saas_checkout_requests ADD COLUMN payment_network TEXT;
ALTER TABLE saas_checkout_requests ADD COLUMN expected_amount_minor INTEGER;
ALTER TABLE saas_checkout_requests ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'not_configured';
ALTER TABLE saas_checkout_requests ADD COLUMN payment_tx_hash TEXT;
ALTER TABLE saas_checkout_requests ADD COLUMN payment_confirmations INTEGER;
ALTER TABLE saas_checkout_requests ADD COLUMN payment_detected_at TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_saas_checkout_pending_crypto_amount
  ON saas_checkout_requests(expected_amount_minor)
  WHERE status = 'pending' AND payment_status = 'pending' AND expected_amount_minor IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_saas_checkout_payment_tx_hash
  ON saas_checkout_requests(payment_tx_hash)
  WHERE payment_tx_hash IS NOT NULL;

CREATE TABLE IF NOT EXISTS saas_crypto_payment_events (
  tx_hash TEXT PRIMARY KEY,
  checkout_request_id TEXT REFERENCES saas_checkout_requests(id) ON DELETE RESTRICT,
  tenant_id TEXT,
  workspace_id TEXT,
  asset TEXT NOT NULL,
  network TEXT NOT NULL,
  token_contract TEXT NOT NULL,
  amount_minor INTEGER NOT NULL,
  from_address TEXT NOT NULL,
  to_address TEXT NOT NULL,
  block_number INTEGER,
  confirmations INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('observed', 'paid', 'underpaid', 'overpaid', 'unmatched', 'ambiguous', 'wrong_asset', 'wrong_network', 'late_payment', 'manual_review')),
  raw_json TEXT NOT NULL,
  observed_at TEXT NOT NULL,
  processed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_saas_crypto_payment_events_status
  ON saas_crypto_payment_events(status, observed_at);
CREATE INDEX IF NOT EXISTS idx_saas_crypto_payment_events_checkout
  ON saas_crypto_payment_events(checkout_request_id, observed_at);

CREATE TABLE IF NOT EXISTS saas_crypto_scan_state (
  scanner TEXT PRIMARY KEY,
  last_timestamp INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

-- The first automatic crypto collection phase prices subscription plans directly in USDT.
-- Financial currency remains the three-letter USD code; USDT/TRC20 is captured by payment_asset/payment_network.
UPDATE saas_subscription_prices SET amount_minor = 1200, currency = 'USD' WHERE plan_id = 'saas-pro-v1' AND billing_period = 'monthly';
UPDATE saas_subscription_prices SET amount_minor = 12000, currency = 'USD' WHERE plan_id = 'saas-pro-v1' AND billing_period = 'yearly';
UPDATE saas_subscription_prices SET amount_minor = 3000, currency = 'USD' WHERE plan_id = 'saas-business-v1' AND billing_period = 'monthly';
UPDATE saas_subscription_prices SET amount_minor = 30000, currency = 'USD' WHERE plan_id = 'saas-business-v1' AND billing_period = 'yearly';
