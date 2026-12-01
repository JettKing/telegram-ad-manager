import type { D1Like } from "@tg-ad-manager/telegram";
import { ProductionSubscriptionRepository } from "./production-subscription.js";

export const TRON_USDT_CONTRACT = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
const SCANNER_NAME = "tronscan-usdt-trc20";
const MIN_CONFIRMATIONS = 20;

type Transfer = {
  hash?: string; block?: number; block_timestamp?: number; from?: string; to?: string;
  amount?: string; confirmed?: number; revert?: number; contract_ret?: string;
  id?: string; decimals?: number; event_type?: string;
};

async function all<T>(db: D1Like, query: string, ...values: unknown[]): Promise<T[]> {
  const statement = db.prepare(query).bind(...values);
  return statement.all ? (await statement.all<T>()).results ?? [] : [];
}

function asMinor(raw: string | undefined): number | null {
  if (!raw || !/^\d+$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) ? value : null;
}

export interface CryptoScanEnv {
  DB?: D1Like;
  TRON_USDT_RECEIVING_ADDRESS?: string;
  TRONSCAN_API_KEY?: string;
  TRONSCAN_API_BASE_URL?: string;
}

export async function scanTronUsdtPayments(env: CryptoScanEnv, now = new Date()): Promise<{ scanned: number; paid: number; unmatched: number; failed: number }> {
  if (!env.DB || !env.TRON_USDT_RECEIVING_ADDRESS || !env.TRONSCAN_API_KEY) return { scanned: 0, paid: 0, unmatched: 0, failed: 0 };
  if (!env.DB.batch) throw new Error("D1_BATCH_NOT_SUPPORTED");
  const address = env.TRON_USDT_RECEIVING_ADDRESS.trim();
  const base = (env.TRONSCAN_API_BASE_URL ?? "https://apilist.tronscanapi.com").replace(/\/$/, "");
  const state = await env.DB.prepare("SELECT last_timestamp FROM saas_crypto_scan_state WHERE scanner = ? LIMIT 1").bind(SCANNER_NAME).first<{ last_timestamp: number }>();
  const startTimestamp = Math.max(0, (state?.last_timestamp ?? now.getTime() - 10 * 60_000) - 120_000);
  const url = new URL(`${base}/api/transfer/trc20`);
  url.searchParams.set("address", address);
  url.searchParams.set("trc20Id", TRON_USDT_CONTRACT);
  url.searchParams.set("direction", "2");
  url.searchParams.set("start_timestamp", String(startTimestamp));
  url.searchParams.set("end_timestamp", String(now.getTime()));
  url.searchParams.set("limit", "50");
  url.searchParams.set("reverse", "true");
  const response = await fetch(url, { headers: { "TRON-PRO-API-KEY": env.TRONSCAN_API_KEY, accept: "application/json" } });
  if (!response.ok) throw new Error(`TRONSCAN_HTTP_${response.status}`);
  const payload = await response.json() as { data?: Transfer[] };
  const transfers = Array.isArray(payload.data) ? payload.data : [];
  let paid = 0; let unmatched = 0; let failed = 0; let maxTimestamp = startTimestamp;
  for (const transfer of transfers) {
    const txHash = transfer.hash?.trim();
    const amountMinor = asMinor(transfer.amount);
    const timestamp = Number(transfer.block_timestamp ?? 0);
    if (timestamp > maxTimestamp) maxTimestamp = timestamp;
    if (!txHash || amountMinor === null || transfer.to !== address || transfer.id !== TRON_USDT_CONTRACT || transfer.event_type === "Approval" || transfer.revert === 1 || transfer.contract_ret === "REVERT") continue;
    const existingEvent = await env.DB.prepare("SELECT status, checkout_request_id FROM saas_crypto_payment_events WHERE tx_hash = ? LIMIT 1").bind(txHash).first<{ status: string; checkout_request_id: string | null }>();
    if (existingEvent?.status === "paid") continue;
    const db = env.DB;
    const matches = await all<{ id: string; tenant_id: string; workspace_id: string; expected_amount_minor: number; created_at: string }>(db, `SELECT id, tenant_id, workspace_id, expected_amount_minor, created_at FROM saas_checkout_requests
      WHERE status = 'pending' AND payment_status = 'pending' AND payment_asset = 'USDT' AND payment_network = 'TRC20'
        AND expected_amount_minor = ? AND created_at <= ? ORDER BY created_at ASC LIMIT 2`, amountMinor, new Date(timestamp || now.getTime()).toISOString());
    const eventStatus = matches.length === 1 ? "observed" : matches.length === 0 ? "unmatched" : "ambiguous";
    await env.DB.prepare(`INSERT OR IGNORE INTO saas_crypto_payment_events
      (tx_hash, checkout_request_id, tenant_id, workspace_id, asset, network, token_contract, amount_minor, from_address, to_address, block_number, confirmations, status, raw_json, observed_at)
      VALUES (?, ?, ?, ?, 'USDT', 'TRC20', ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
      txHash, matches.length === 1 ? matches[0].id : null, matches.length === 1 ? matches[0].tenant_id : null, matches.length === 1 ? matches[0].workspace_id : null,
      TRON_USDT_CONTRACT, amountMinor, transfer.from ?? "unknown", address, transfer.block ?? null, 0, eventStatus, JSON.stringify(transfer), now.toISOString()).run();
    if (eventStatus !== "observed") { unmatched += 1; continue; }
    try {
      // TRONSCAN's transfer record is confirmed, but we require a conservative confirmation floor.
      const detail = await fetch(`${base}/api/transaction-info?hash=${encodeURIComponent(txHash)}`, { headers: { "TRON-PRO-API-KEY": env.TRONSCAN_API_KEY, accept: "application/json" } });
      const transaction = detail.ok ? await detail.json() as { confirmed?: boolean; confirmations?: number; revert?: boolean; contractRet?: string; contract_ret?: string } : {};
      const confirmations = Number(transaction.confirmations ?? (transfer.confirmed ? MIN_CONFIRMATIONS : 0));
      const confirmed = transaction.confirmed ?? Boolean(transfer.confirmed);
      const contractRet = transaction.contractRet ?? transaction.contract_ret;
      if (!confirmed || transaction.revert || contractRet === "REVERT" || confirmations < MIN_CONFIRMATIONS) continue;
      await new ProductionSubscriptionRepository(env.DB).reviewCheckout(undefined, matches[0].id, "tron_scan", "approved", "USDT/TRC20 confirmed on TRON");
      await env.DB.batch([
        env.DB.prepare("UPDATE saas_checkout_requests SET payment_status = 'paid', payment_tx_hash = ?, payment_confirmations = ?, payment_detected_at = ?, updated_at = ? WHERE id = ? AND status = 'paid'").bind(txHash, confirmations, now.toISOString(), now.toISOString(), matches[0].id),
        env.DB.prepare("UPDATE saas_crypto_payment_events SET status = 'paid', confirmations = ?, processed_at = ? WHERE tx_hash = ? AND status = 'observed'").bind(confirmations, now.toISOString(), txHash),
      ]);
      paid += 1;
    } catch (error) {
      failed += 1;
      console.error("tronscan_usdt_payment_activation_failed", { txHash, requestId: matches[0].id, message: error instanceof Error ? error.message : "unknown" });
    }
  }
  await env.DB.prepare(`INSERT INTO saas_crypto_scan_state(scanner, last_timestamp, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(scanner) DO UPDATE SET last_timestamp = MAX(last_timestamp, excluded.last_timestamp), updated_at = excluded.updated_at`).bind(SCANNER_NAME, maxTimestamp, now.toISOString()).run();
  return { scanned: transfers.length, paid, unmatched, failed };
}
