import { afterEach, describe, expect, it, vi } from "vitest";
import { scanTronUsdtPayments, TRON_USDT_CONTRACT } from "../apps/api/src/crypto-usdt";

const ADDRESS = "TReceiverAddress";
const NOW = new Date("2026-12-01T00:00:00.000Z");
const TRANSFER_TIME = NOW.getTime() - 60_000;

type Checkout = { id: string; tenant_id: string; workspace_id: string; expected_amount_minor: number; created_at: string; status?: string; payment_status?: string };
type Event = { tx_hash: string; status: string; checkout_request_id: string | null };

class FakeD1 {
  checkouts: Checkout[];
  events: Event[] = [];
  lastTimestamp: number | null = null;
  batches = 0;
  failReview = false;
  constructor(checkouts: Checkout[] = [{ id: "checkout-1", tenant_id: "tenant-1", workspace_id: "workspace-1", expected_amount_minor: 1250000, created_at: new Date(TRANSFER_TIME - 1000).toISOString() }]) {
    this.checkouts = checkouts.map((checkout) => ({ status: "pending", payment_status: "pending", ...checkout }));
  }
  prepare(query: string) {
    let values: unknown[] = [];
    const statement = {
      bind: (...next: unknown[]) => { values = next; return statement; },
      first: async <T>() => {
        if (query.includes("SELECT last_timestamp")) return (this.lastTimestamp === null ? undefined : { last_timestamp: this.lastTimestamp }) as T | undefined;
        if (query.includes("SELECT status, checkout_request_id")) return this.events.find((event) => event.tx_hash === values[0]) as T | undefined;
        if (query.includes("JOIN saas_subscription_plans")) {
          const checkout = this.checkouts.find((item) => item.id === values[0]);
          return checkout ? { id: checkout.id, tenant_id: checkout.tenant_id, workspace_id: checkout.workspace_id, plan_id: "plan-pro", billing_period: "monthly", amount_minor: checkout.expected_amount_minor, currency: "USD", status: checkout.status, code: "pro", name: "Pro" } as T : undefined;
        }
        return undefined;
      },
      all: async <T>() => {
        if (!query.includes("FROM saas_checkout_requests")) return { results: [] as T[] };
        const amount = Number(values[0]);
        const createdAt = String(values[1]);
        return { results: this.checkouts.filter((checkout) => checkout.status === "pending" && checkout.payment_status === "pending" && checkout.expected_amount_minor === amount && checkout.created_at <= createdAt).slice(0, 2) as T[] };
      },
      run: async () => {
        if (query.startsWith("INSERT OR IGNORE INTO saas_crypto_payment_events")) {
          const txHash = String(values[0]);
          if (!this.events.some((event) => event.tx_hash === txHash)) this.events.push({ tx_hash: txHash, checkout_request_id: values[1] as string | null, status: String(values[10]) });
        } else if (query.startsWith("INSERT INTO saas_crypto_scan_state")) {
          this.lastTimestamp = Number(values[1]);
        }
        return { meta: { changes: 1 } };
      },
      _query: query,
      _values: () => values,
    };
    return statement;
  }
  async batch(statements: Array<{ _query: string; _values: () => unknown[] }>) {
    this.batches += 1;
    if (this.failReview && statements[0]?._query.startsWith("UPDATE saas_checkout_requests SET status = 'paid'")) throw new Error("SIMULATED_REVIEW_FAILURE");
    for (const statement of statements) {
      const query = statement._query;
      const values = statement._values();
      if (query.startsWith("UPDATE saas_checkout_requests SET status = 'paid'")) {
        const checkout = this.checkouts.find((item) => item.id === values.at(-1));
        if (checkout) checkout.status = "paid";
      } else if (query.startsWith("UPDATE saas_checkout_requests SET payment_status = 'paid'")) {
        const checkout = this.checkouts.find((item) => item.id === values.at(-1));
        if (checkout) checkout.payment_status = "paid";
      } else if (query.startsWith("UPDATE saas_crypto_payment_events SET status = 'paid'")) {
        const event = this.events.find((item) => item.tx_hash === values.at(-1));
        if (event) event.status = "paid";
      }
    }
    return statements.map(() => ({ meta: { changes: 1 } }));
  }
}

function transfer(overrides: Record<string, unknown> = {}) {
  return { hash: "tx-1", block: 100, block_timestamp: TRANSFER_TIME, from: "TSender", to: ADDRESS, id: TRON_USDT_CONTRACT, amount: "1250000", confirmed: 1, ...overrides };
}

function mockTronApi(transfers: unknown[], detail: Record<string, unknown> = { confirmed: true, confirmations: 20 }) {
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
    const url = String(input);
    if (url.includes("transaction-info")) return new Response(JSON.stringify(detail), { status: 200 });
    return new Response(JSON.stringify({ data: transfers }), { status: 200 });
  }));
}

function env(db: FakeD1) {
  return { DB: db as never, TRON_USDT_RECEIVING_ADDRESS: ADDRESS, TRONSCAN_API_KEY: "test-key", TRONSCAN_API_BASE_URL: "https://tron.test" };
}

afterEach(() => vi.unstubAllGlobals());

describe("scanTronUsdtPayments", () => {
  it("activates the uniquely matched checkout after 20 confirmations", async () => {
    const db = new FakeD1();
    mockTronApi([transfer()]);
    await expect(scanTronUsdtPayments(env(db), NOW)).resolves.toMatchObject({ scanned: 1, paid: 1, unmatched: 0, failed: 0 });
    expect(db.checkouts[0].status).toBe("paid");
    expect(db.checkouts[0].payment_status).toBe("paid");
    expect(db.events[0]).toMatchObject({ tx_hash: "tx-1", status: "paid", checkout_request_id: "checkout-1" });
  });

  it("does not activate below the confirmation floor", async () => {
    const db = new FakeD1();
    mockTronApi([transfer({ confirmed: 0 })], { confirmed: true, confirmations: 19 });
    await expect(scanTronUsdtPayments(env(db), NOW)).resolves.toMatchObject({ paid: 0, failed: 0 });
    expect(db.checkouts[0].status).toBe("pending");
    expect(db.events[0].status).toBe("observed");
  });

  it.each([
    ["wrong contract", { id: "wrong-contract" }],
    ["wrong destination", { to: "TOther" }],
    ["approval event", { event_type: "Approval" }],
    ["reverted transfer", { revert: 1 }],
    ["revert contract result", { contract_ret: "REVERT" }],
  ])("ignores %s transfers", async (_name, overrides) => {
    const db = new FakeD1();
    mockTronApi([transfer(overrides)]);
    await expect(scanTronUsdtPayments(env(db), NOW)).resolves.toMatchObject({ scanned: 1, paid: 0, unmatched: 0, failed: 0 });
    expect(db.events).toHaveLength(0);
    expect(db.checkouts[0].status).toBe("pending");
  });

  it("marks missing, incorrect, and ambiguous amounts without activation", async () => {
    const db = new FakeD1([
      { id: "checkout-1", tenant_id: "tenant-1", workspace_id: "workspace-1", expected_amount_minor: 1250000, created_at: new Date(TRANSFER_TIME - 1000).toISOString() },
      { id: "checkout-2", tenant_id: "tenant-2", workspace_id: "workspace-2", expected_amount_minor: 1250000, created_at: new Date(TRANSFER_TIME - 500).toISOString() },
    ]);
    mockTronApi([transfer(), transfer({ hash: "tx-2", amount: "1" }), transfer({ hash: "tx-3", amount: "1250001" })]);
    await expect(scanTronUsdtPayments(env(db), NOW)).resolves.toMatchObject({ scanned: 3, paid: 0, unmatched: 3, failed: 0 });
    expect(db.events).toHaveLength(3);
    expect(db.events.map((event) => event.status)).toEqual(["ambiguous", "unmatched", "unmatched"]);
    expect(db.checkouts.every((checkout) => checkout.status === "pending")).toBe(true);
  });

  it("deduplicates an already paid transaction", async () => {
    const db = new FakeD1();
    db.events.push({ tx_hash: "tx-1", status: "paid", checkout_request_id: "checkout-1" });
    mockTronApi([transfer()]);
    await expect(scanTronUsdtPayments(env(db), NOW)).resolves.toMatchObject({ scanned: 1, paid: 0, unmatched: 0, failed: 0 });
    expect(db.batches).toBe(0);
  });

  it("uses the transfer confirmation fallback when transaction details omit confirmed", async () => {
    const db = new FakeD1();
    mockTronApi([transfer({ confirmed: 1 })], { confirmations: 20 });
    await expect(scanTronUsdtPayments(env(db), NOW)).resolves.toMatchObject({ paid: 1, failed: 0 });
  });

  it("keeps an observed event retryable when activation fails", async () => {
    const db = new FakeD1();
    db.failReview = true;
    mockTronApi([transfer()]);
    await expect(scanTronUsdtPayments(env(db), NOW)).resolves.toMatchObject({ paid: 0, failed: 1 });
    expect(db.events[0]).toMatchObject({ status: "observed", checkout_request_id: "checkout-1" });
    expect(db.checkouts[0]).toMatchObject({ status: "pending", payment_status: "pending" });
  });

  it("moves the scan cursor with a two-minute replay window", async () => {
    const db = new FakeD1();
    db.lastTimestamp = NOW.getTime() - 5 * 60_000;
    mockTronApi([]);
    await scanTronUsdtPayments(env(db), NOW);
    const request = vi.mocked(fetch).mock.calls[0]?.[0];
    expect(String(request)).toContain(`start_timestamp=${NOW.getTime() - 7 * 60_000}`);
    expect(db.lastTimestamp).toBe(NOW.getTime() - 7 * 60_000);
  });
});
