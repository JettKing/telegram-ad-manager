import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ProductionPaymentRepository } from "../apps/api/src/production-payments.js";
import { ProductionSubscriptionRepository } from "../apps/api/src/production-subscription.js";
import type { D1Like } from "@tg-ad-manager/telegram";

type SqliteStatement = ReturnType<DatabaseSync["prepare"]>;
class Prepared {
  private values: unknown[] = [];
  private readonly statement: SqliteStatement;
  constructor(private readonly database: DatabaseSync, readonly sql: string) { this.statement = database.prepare(sql); }
  bind(...values: unknown[]) { this.values = values; return this; }
  first<T>() { return (this.statement.get as (...args: unknown[]) => T | undefined).apply(this.statement, this.values) ?? null; }
  all<T>() { return { results: (this.statement.all as (...args: unknown[]) => T[]).apply(this.statement, this.values) }; }
  run() { const result = (this.statement.run as (...args: unknown[]) => { changes: number }).apply(this.statement, this.values); return { meta: { changes: Number(result.changes) } }; }
}
class SqliteD1 {
  constructor(readonly database: DatabaseSync) {}
  prepare(sql: string) { return new Prepared(this.database, sql); }
  async batch(statements: Prepared[]) {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const result = statements.map((statement) => statement.run());
      this.database.exec("COMMIT");
      return result;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }
}

function testWorkspaceSubscriptionSchema() {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = ON");
  database.exec(readFileSync(resolve(process.cwd(), "apps/api/production-migrations/active/0020_workspace_subscriptions.sql"), "utf8"));
  const plans = database.prepare("SELECT code FROM saas_subscription_plans ORDER BY code").all() as Array<{ code: string }>;
  assert.deepEqual(plans.map((plan) => plan.code), ["business", "free", "pro"]);
  const prices = database.prepare("SELECT billing_period, amount_minor FROM saas_subscription_prices WHERE plan_id = 'saas-pro-v1' ORDER BY amount_minor").all() as Array<{ billing_period: string; amount_minor: number }>;
  assert.deepEqual(prices.map((row) => ({ ...row })), [{ billing_period: "monthly", amount_minor: 7900 }, { billing_period: "yearly", amount_minor: 79000 }]);
  const orderLimit = database.prepare("SELECT limit_value FROM saas_plan_entitlements WHERE plan_id = 'saas-free-v1' AND entitlement_key = 'monthly_orders'").get() as { limit_value: number };
  assert.equal(orderLimit.limit_value, 5);
  const insertSubscription = database.prepare("INSERT INTO workspace_subscriptions (id, tenant_id, workspace_id, plan_id, status, current_period_start, current_period_end, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?)");
  insertSubscription.run("sub-1", "tenant-1", "workspace-1", "saas-free-v1", "2026-11-01", "2026-12-01", "2026-11-01", "2026-11-01");
  insertSubscription.run("sub-2", "tenant-1", "workspace-2", "saas-free-v1", "2026-11-01", "2026-12-01", "2026-11-01", "2026-11-01");
  assert.throws(() => insertSubscription.run("sub-3", "tenant-1", "workspace-1", "saas-pro-v1", "2026-11-01", "2026-12-01", "2026-11-01", "2026-11-01"));
  database.prepare("UPDATE workspace_subscriptions SET status = 'cancelled' WHERE id = 'sub-1'").run();
  assert.doesNotThrow(() => insertSubscription.run("sub-3", "tenant-1", "workspace-1", "saas-pro-v1", "2026-11-01", "2026-12-01", "2026-11-01", "2026-11-01"));
  const insertCheckout = database.prepare("INSERT INTO saas_checkout_requests (id, tenant_id, workspace_id, plan_id, billing_period, amount_minor, idempotency_key, created_at, updated_at) VALUES (?, ?, ?, 'saas-pro-v1', 'monthly', 7900, ?, ?, ?)");
  insertCheckout.run("checkout-1", "tenant-1", "workspace-1", "request-1", "2026-11-01", "2026-11-01");
  assert.throws(() => insertCheckout.run("checkout-2", "tenant-1", "workspace-1", "request-1", "2026-11-01", "2026-11-01"));
  assert.doesNotThrow(() => insertCheckout.run("checkout-3", "tenant-1", "workspace-2", "request-1", "2026-11-01", "2026-11-01"));
  database.close();
}

async function testProductionSubscriptionLifecycle() {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = ON");
  database.exec(readFileSync(resolve(process.cwd(), "apps/api/production-migrations/active/0020_workspace_subscriptions.sql"), "utf8"));
  const repo = new ProductionSubscriptionRepository(new SqliteD1(database) as unknown as D1Like);
  const now = new Date("2026-11-30T00:00:00.000Z");
  const scope = { tenantId: "tenant-a", workspaceId: "workspace-a" };
  const free = await repo.ensureFreeSubscription(scope, now);
  assert.equal(free.code, "free");
  assert.equal((await repo.ensureFreeSubscription(scope, now)).id, free.id);
  await repo.assertResourceLimit(scope, "max_channels", 0, now);
  await assert.rejects(() => repo.assertResourceLimit(scope, "max_channels", 1, now), { code: "ENTITLEMENT_LIMIT_REACHED" });
  await assert.rejects(() => repo.assertResourceLimit(scope, "max_members", 1, now), { code: "ENTITLEMENT_LIMIT_REACHED" });
  assert.equal((await repo.ensureFreeSubscription({ tenantId: "tenant-a", workspaceId: "workspace-b" }, now)).workspace_id, "workspace-b");
  const monthEnd = await repo.ensureFreeSubscription({ tenantId: "tenant-a", workspaceId: "workspace-month-end" }, new Date("2027-01-31T12:00:00.000Z"));
  assert.equal(monthEnd.current_period_end, "2027-02-28T12:00:00.000Z");
  const input = { planCode: "pro", billingPeriod: "monthly" as const, idempotencyKey: "checkout-workspace-a" };
  const first = await repo.requestCheckout(scope, "user-a", input, now);
  assert.equal((await repo.requestCheckout(scope, "user-a", input, now)).requestId, first.requestId);
  await assert.rejects(() => repo.requestCheckout(scope, "user-a", { ...input, planCode: "business" }, now), { code: "IDEMPOTENCY_KEY_CONFLICT" });
  const approved = await repo.reviewCheckout(undefined, first.requestId, "admin-telegram-1", "approved", "verified", now);
  assert.equal(approved.status, "approved");
  assert.equal((await repo.current(scope, now))?.code, "pro");
  assert.equal((await repo.history(scope)).length, 1);
  const otherScope = { tenantId: "tenant-a", workspaceId: "workspace-b" };
  const rejectedRequest = await repo.requestCheckout(otherScope, "user-a", { planCode: "business", billingPeriod: "monthly", idempotencyKey: "checkout-rejected-1" }, now);
  assert.equal((await repo.reviewCheckout(undefined, rejectedRequest.requestId, "admin-telegram-1", "rejected", "needs clarification", now)).status, "rejected");
  assert.equal((await repo.current(otherScope, now))?.code, "free");
  await repo.cancelAtPeriodEnd(scope, "user-a", now);
  const expiredAt = new Date("2026-12-31T00:00:00.000Z");
  assert.equal((await repo.processDueSubscriptions(expiredAt)).expired, 1);
  assert.equal((await repo.ensureFreeSubscription(scope, expiredAt)).code, "free");
  const limitedScope = { tenantId: "tenant-b", workspaceId: "workspace-limits" };
  for (let index = 0; index < 5; index += 1) await repo.recordEntitlementUsage(limitedScope, "monthly_orders", `order-${index}`, 1, now);
  assert.equal((await repo.recordEntitlementUsage(limitedScope, "monthly_orders", "order-4", 1, now)).used, 5);
  await assert.rejects(() => repo.recordEntitlementUsage(limitedScope, "monthly_orders", "order-over-limit", 1, now), { code: "ENTITLEMENT_LIMIT_REACHED" });
  assert.equal((database.prepare("SELECT used_value FROM workspace_subscription_usage WHERE tenant_id = 'tenant-b' AND workspace_id = 'workspace-limits' AND entitlement_key = 'monthly_orders'").get() as { used_value: number }).used_value, 5);
  database.close();
}

function sqliteFixture() {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = ON;");
  database.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, display_name TEXT);
    CREATE TABLE ad_orders (
      id TEXT PRIMARY KEY, order_no TEXT, tenant_id TEXT NOT NULL, workspace_id TEXT NOT NULL, customer_id TEXT,
      total_due_minor INTEGER NOT NULL, currency TEXT NOT NULL DEFAULT 'CNY', payment_status TEXT NOT NULL, status TEXT NOT NULL, updated_at TEXT
    );
    CREATE TABLE ad_packages (id TEXT PRIMARY KEY, currency TEXT NOT NULL DEFAULT 'CNY', price_minor INTEGER NOT NULL);
    CREATE TABLE payment_submissions (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, workspace_id TEXT NOT NULL, order_id TEXT NOT NULL,
      customer_id TEXT, amount_minor INTEGER NOT NULL, currency TEXT NOT NULL, payment_method TEXT NOT NULL,
      transaction_no TEXT, proof_file_ref TEXT, paid_at TEXT, note TEXT, status TEXT NOT NULL,
      idempotency_key TEXT, reviewed_by TEXT, reviewed_at TEXT, review_note TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX idx_test_payment_transaction_unique ON payment_submissions(tenant_id, workspace_id, transaction_no)
      WHERE transaction_no IS NOT NULL AND TRIM(transaction_no) <> '';
    CREATE TABLE ad_order_refunds (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, workspace_id TEXT NOT NULL, order_id TEXT NOT NULL,
      amount_minor INTEGER NOT NULL, reason TEXT NOT NULL, method TEXT, transaction_ref TEXT,
      status TEXT NOT NULL, requested_by TEXT, reviewed_by TEXT, reviewed_at TEXT, review_note TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE financial_ledger_entries (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, workspace_id TEXT NOT NULL, order_id TEXT NOT NULL,
      payment_submission_id TEXT, entry_type TEXT NOT NULL, direction TEXT NOT NULL, amount_minor INTEGER NOT NULL,
      currency TEXT NOT NULL, reason TEXT NOT NULL, actor_user_id TEXT, created_at TEXT NOT NULL
    );
    INSERT INTO users (id, display_name) VALUES ('reviewer-1', 'Reviewer'), ('finance-1', 'Finance');
    INSERT INTO ad_orders (id, tenant_id, workspace_id, customer_id, total_due_minor, payment_status, status, updated_at)
      VALUES ('order-1', 'tenant-1', 'workspace-1', 'customer-1', 10000, 'paid', 'paid', '2026-11-27T00:00:00.000Z');
    INSERT INTO ad_orders (id, tenant_id, workspace_id, customer_id, total_due_minor, payment_status, status, updated_at)
      VALUES ('order-payment', 'tenant-1', 'workspace-1', 'customer-1', 10000, 'unpaid', 'pending_payment', '2026-11-27T00:00:00.000Z');
    INSERT INTO ad_orders (id, tenant_id, workspace_id, customer_id, total_due_minor, currency, payment_status, status, updated_at)
      VALUES ('order-ton', 'tenant-1', 'workspace-1', 'customer-1', 2000000000, 'TON', 'unpaid', 'pending_payment', '2026-11-27T00:00:00.000Z');
    INSERT INTO payment_submissions (id, tenant_id, workspace_id, order_id, customer_id, amount_minor, currency, payment_method, status, idempotency_key, created_at, updated_at)
      VALUES ('payment-1', 'tenant-1', 'workspace-1', 'order-1', 'customer-1', 10000, 'CNY', 'bank_transfer', 'approved', 'payment:payment-1', '2026-11-27T00:00:00.000Z', '2026-11-27T00:00:00.000Z');
    INSERT INTO ad_order_refunds (id, tenant_id, workspace_id, order_id, amount_minor, reason, status, reviewed_by, reviewed_at, created_at, updated_at)
      VALUES ('legacy-refund', 'tenant-1', 'workspace-1', 'order-1', 1000, 'old request', 'approved', 'reviewer-1', '2026-11-26T00:00:00.000Z', '2026-11-26T00:00:00.000Z', '2026-11-26T00:00:00.000Z');
    INSERT INTO financial_ledger_entries (id, tenant_id, workspace_id, order_id, entry_type, direction, amount_minor, currency, reason, actor_user_id, created_at)
      VALUES ('legacy-ledger-random-id-1', 'tenant-1', 'workspace-1', 'order-1', 'refund', 'debit', 1000, 'CNY', 'refund_approved', 'reviewer-1', '2026-11-26T00:00:00.000Z');
    INSERT INTO ad_order_refunds (id, tenant_id, workspace_id, order_id, amount_minor, reason, status, reviewed_by, reviewed_at, created_at, updated_at)
      VALUES ('legacy-unmatched', 'tenant-1', 'workspace-1', 'order-1', 500, 'old unmatched request', 'approved', 'reviewer-1', '2026-11-25T00:00:00.000Z', '2026-11-25T00:00:00.000Z', '2026-11-25T00:00:00.000Z');
  `);
  for (const file of ["0018_refund_disbursement.sql", "0019_multi_currency_finance.sql"]) {
    database.exec(readFileSync(resolve(process.cwd(), `apps/api/production-migrations/active/${file}`), "utf8"));
  }
  database.prepare("UPDATE ad_orders SET network = 'TON', currency_scale = 9 WHERE id = 'order-ton'").run();
  const d1 = new SqliteD1(database);
  return { database, d1, db: d1 as unknown as D1Like };
}

const scope = { tenantId: "tenant-1", workspaceId: "workspace-1" };
const now = "2026-11-27T00:00:00.000Z";

async function main() {
  testWorkspaceSubscriptionSchema();
  await testProductionSubscriptionLifecycle();
  {
    const { database } = sqliteFixture();
    const legacy = database.prepare("SELECT disbursed_by, disbursed_at, disbursement_legacy_inferred FROM ad_order_refunds WHERE id = 'legacy-refund'").get() as Record<string, unknown>;
    assert.deepEqual({ ...legacy }, { disbursed_by: "reviewer-1", disbursed_at: "2026-11-26T00:00:00.000Z", disbursement_legacy_inferred: 1 });
    assert.equal((database.prepare("SELECT COUNT(*) AS count FROM financial_ledger_entries WHERE id = 'legacy-ledger-random-id-1'").get() as { count: number }).count, 1);
    const unmatched = database.prepare("SELECT disbursement_legacy_inferred, disbursed_at FROM ad_order_refunds WHERE id = 'legacy-unmatched'").get() as Record<string, unknown>;
    assert.deepEqual({ ...unmatched }, { disbursement_legacy_inferred: 1, disbursed_at: null });
    const repo = new ProductionPaymentRepository(new SqliteD1(database) as unknown as D1Like);
    await assert.rejects(() => repo.disburseRefund(scope, 'finance-1', 'legacy-unmatched', { method: 'alipay', transactionRef: 'DO-NOT-DUPLICATE', actualAmountMinor: 1 }, now), { code: 'REFUND_LEGACY_RECONCILIATION_REQUIRED' });
    database.exec("INSERT INTO ad_order_refunds (id, tenant_id, workspace_id, order_id, amount_minor, reason, status, idempotency_key, created_at, updated_at) VALUES ('first-key', 'tenant-1', 'workspace-1', 'order-1', 1, 'first', 'pending_review', 'same-key', 'now', 'now')");
    assert.throws(() => database.exec("INSERT INTO ad_order_refunds (id, tenant_id, workspace_id, order_id, amount_minor, reason, status, idempotency_key, created_at, updated_at) VALUES ('duplicate-key', 'tenant-1', 'workspace-1', 'order-1', 1, 'second', 'pending_review', 'same-key', 'now', 'now')"));
    database.close();
  }

  {
    const { database, db } = sqliteFixture();
    const repo = new ProductionPaymentRepository(db);
    const input = { idempotencyKey: "refund-request-1", amountMinor: 5000, reason: "campaign cancelled", method: "alipay" };
    const id = await repo.createRefund(scope, "finance-1", "order-1", input, now);
    assert.equal(await repo.createRefund(scope, "finance-1", "order-1", input, now), id);
    assert.equal((database.prepare("SELECT payment_submission_id FROM ad_order_refunds WHERE id = ?").get(id) as { payment_submission_id: string }).payment_submission_id, "payment-1");
    await assert.rejects(() => repo.createRefund(scope, "finance-1", "order-1", { ...input, amountMinor: 4000 }, now), { code: "IDEMPOTENCY_KEY_CONFLICT" });
    await assert.rejects(() => repo.createRefund(scope, "finance-1", "order-1", { idempotencyKey: "refund-request-2", amountMinor: 6000, reason: "second request" }, now), { code: "REFUND_EXCEEDS_PAID" });
    assert.equal((database.prepare("SELECT COUNT(*) AS count FROM ad_order_refunds WHERE idempotency_key = 'refund-request-1'").get() as { count: number }).count, 1);
    database.close();
  }

  {
    const { database, db } = sqliteFixture();
    const repo = new ProductionPaymentRepository(db);
    const paymentInput = { idempotencyKey: "payment-request-1", amountMinor: 4000, method: "wechat", transactionRef: "TX-LIVE-1" };
    const paymentId = await repo.createPayment(scope, "finance-1", "order-payment", paymentInput, now);
    assert.equal(await repo.createPayment(scope, "finance-1", "order-payment", paymentInput, now), paymentId);
    await assert.rejects(() => repo.createPayment(scope, "finance-1", "order-payment", { ...paymentInput, amountMinor: 3000 }, now), { code: "IDEMPOTENCY_KEY_CONFLICT" });
    const refundId = await repo.createRefund(scope, "finance-1", "order-1", { idempotencyKey: "refund-disburse-1", amountMinor: 5000, reason: "approved refund" }, now);
    database.prepare("UPDATE ad_order_refunds SET status = 'approved' WHERE id = ?").run(refundId);
    await assert.rejects(() => repo.disburseRefund(scope, "finance-1", refundId, { method: "alipay", actualAmountMinor: 5000 }, now), { code: "REFUND_DISBURSEMENT_REF_REQUIRED" });
    await repo.disburseRefund(scope, "finance-1", refundId, { method: "alipay", transactionRef: "RF-LIVE-1", actualAmountMinor: 5000 }, now);
    const disbursed = database.prepare("SELECT disbursed_by, disbursed_at, disbursement_transaction_ref FROM ad_order_refunds WHERE id = ?").get(refundId) as Record<string, unknown>;
    assert.equal(disbursed.disbursed_by, "finance-1");
    assert.equal(disbursed.disbursed_at, now);
    assert.equal(disbursed.disbursement_transaction_ref, "RF-LIVE-1");
    assert.equal((database.prepare("SELECT COUNT(*) AS count FROM financial_ledger_entries WHERE id = ?").get(`refund:${refundId}:disbursed`) as { count: number }).count, 1);
    assert.throws(() => database.prepare("UPDATE ad_order_refunds SET disbursement_transaction_ref = 'RF-LIVE-1' WHERE id = 'legacy-unmatched'").run());
    database.close();
  }

  {
    const { database, db } = sqliteFixture();
    const repo = new ProductionPaymentRepository(db);
    const paymentId = await repo.createPayment(scope, "finance-1", "order-ton", { idempotencyKey: "ton-payment", amountMinor: 1_250_000_000, method: "crypto", transactionRef: "TON-HASH-1" }, now);
    const payment = database.prepare("SELECT currency, amount_scale, network, amount_minor FROM payment_submissions WHERE id = ?").get(paymentId) as Record<string, unknown>;
    assert.deepEqual({ ...payment }, { currency: "TON", amount_scale: 9, network: "TON", amount_minor: 1_250_000_000 });
    await repo.reviewPayment(scope, "reviewer-1", paymentId, { status: "approved" }, now);
    const paymentLedger = database.prepare("SELECT currency, amount_scale, network FROM financial_ledger_entries WHERE payment_submission_id = ?").get(paymentId) as Record<string, unknown>;
    assert.deepEqual({ ...paymentLedger }, { currency: "TON", amount_scale: 9, network: "TON" });
    const refundId = await repo.createRefund(scope, "finance-1", "order-ton", { idempotencyKey: "ton-refund", amountMinor: 500_000_000, reason: "partial refund" }, now);
    await repo.reviewRefund(scope, "reviewer-1", refundId, { status: "approved" }, now);
    await assert.rejects(() => repo.disburseRefund(scope, "finance-1", refundId, { method: "crypto", transactionRef: "TON-REFUND-1", actualAmountMinor: 400_000_000 }, now), { code: "REFUND_ACTUAL_AMOUNT_MISMATCH" });
    await repo.disburseRefund(scope, "finance-1", refundId, { method: "crypto", transactionRef: "TON-REFUND-1", actualAmountMinor: 500_000_000 }, now);
    const refundLedger = database.prepare("SELECT amount_minor, currency, amount_scale, network, payment_submission_id FROM financial_ledger_entries WHERE id = ?").get(`refund:${refundId}:disbursed`) as Record<string, unknown>;
    assert.deepEqual({ ...refundLedger }, { amount_minor: 500_000_000, currency: "TON", amount_scale: 9, network: "TON", payment_submission_id: paymentId });
    const recon = await repo.reconciliation(scope.tenantId, scope.workspaceId);
    assert.equal(recon.find((row) => row.orderId === "order-ton")?.currency, "TON");
    assert.equal(recon.find((row) => row.orderId === "order-ton")?.disbursedRefundMinor, 500_000_000);
    database.close();
  }

  {
    const { database, d1 } = sqliteFixture();
    const before = (database.prepare("SELECT COUNT(*) AS count FROM ad_order_refunds").get() as { count: number }).count;
    await assert.rejects(() => d1.batch([
      d1.prepare("INSERT INTO ad_order_refunds (id, tenant_id, workspace_id, order_id, amount_minor, reason, status, created_at, updated_at) VALUES ('rollback-test', 'tenant-1', 'workspace-1', 'order-1', 1, 'rollback', 'pending_review', 'now', 'now')"),
      d1.prepare("INSERT INTO users (id, display_name) VALUES ('reviewer-1', 'duplicate')"),
    ]));
    const after = (database.prepare("SELECT COUNT(*) AS count FROM ad_order_refunds").get() as { count: number }).count;
    assert.equal(after, before);
    database.close();
  }
  console.log("SQLite integration passed: finance migrations/repository invariants and workspace subscription migration/seeds/scope uniqueness.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
