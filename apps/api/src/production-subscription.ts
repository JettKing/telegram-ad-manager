import type { D1Like } from "@tg-ad-manager/telegram";
import { BusinessValidationError } from "./errors.js";
import type { BillingPeriod, CheckoutDecision, EntitlementKey } from "./subscription.js";
import { productionAuditStatement } from "./production-audit.js";

type Scope = { tenantId: string; workspaceId: string };
type PlanRow = { id: string; code: string; name: string; description: string; is_active: number; version: number };
type PriceRow = { billing_period: BillingPeriod; amount_minor: number; currency: string };
type EntitlementRow = { entitlement_key: EntitlementKey; limit_value: number | null; enabled: number };
type SubscriptionRow = { id: string; tenant_id: string; workspace_id: string; plan_id: string; code: string; name: string; status: string; current_period_start: string; current_period_end: string; cancel_at_period_end: number; read_only_after_expiry: number };
type CheckoutRow = { id: string; plan_id: string; plan_code: string; billing_period: BillingPeriod; amount_minor: number; currency: string; status: string };

async function all<T>(db: D1Like, query: string, ...values: unknown[]): Promise<T[]> {
  const statement = db.prepare(query).bind(...values);
  if (!statement.all) throw new Error("D1_ALL_QUERY_NOT_SUPPORTED");
  return (await statement.all<T>()).results ?? [];
}
function monthPeriod(now: Date): string { return now.toISOString().slice(0, 7); }
function endOfPeriod(period: BillingPeriod, now: Date): string {
  if (period === "lifetime") return "9999-12-31T23:59:59.999Z";
  const day = now.getUTCDate();
  const end = new Date(now);
  end.setUTCDate(1);
  end.setUTCMonth(end.getUTCMonth() + (period === "yearly" ? 12 : 1));
  const finalDay = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate();
  end.setUTCDate(Math.min(day, finalDay));
  return end.toISOString();
}
function entitlementPeriod(key: EntitlementKey, now: Date): string { return key.startsWith("monthly_") ? monthPeriod(now) : "lifetime"; }
function randomUsdtOrderAmount(baseUsdMinor: number): number {
  const suffix = crypto.getRandomValues(new Uint32Array(1))[0] % 999999 + 1;
  return baseUsdMinor * 10_000 + suffix;
}
function formatUsdtMinor(value: number): string { return `${Math.floor(value / 1_000_000)}.${String(value % 1_000_000).padStart(6, "0")}`; }

export class ProductionSubscriptionRepository {
  constructor(private readonly db: D1Like) {}

  async listPlans(): Promise<Array<PlanRow & { prices: PriceRow[]; entitlements: EntitlementRow[] }>> {
    const plans = await all<PlanRow>(this.db, "SELECT id, code, name, description, is_active, version FROM saas_subscription_plans WHERE is_active = 1 ORDER BY CASE code WHEN 'free' THEN 0 WHEN 'pro' THEN 1 WHEN 'business' THEN 2 ELSE 3 END, code");
    const prices = await all<PriceRow & { plan_id: string }>(this.db, "SELECT plan_id, billing_period, amount_minor, currency FROM saas_subscription_prices ORDER BY amount_minor");
    const entitlements = await all<EntitlementRow & { plan_id: string }>(this.db, "SELECT plan_id, entitlement_key, limit_value, enabled FROM saas_plan_entitlements ORDER BY entitlement_key");
    return plans.map((plan) => ({ ...plan, prices: prices.filter((price) => price.plan_id === plan.id).map(({ plan_id: _planId, ...price }) => price), entitlements: entitlements.filter((item) => item.plan_id === plan.id).map(({ plan_id: _planId, ...item }) => item) }));
  }

  async current(scope: Scope, now = new Date()): Promise<SubscriptionRow | null> {
    return this.db.prepare(`SELECT ws.id, ws.tenant_id, ws.workspace_id, ws.plan_id, sp.code, sp.name, ws.status,
      ws.current_period_start, ws.current_period_end, ws.cancel_at_period_end, ws.read_only_after_expiry
      FROM workspace_subscriptions ws JOIN saas_subscription_plans sp ON sp.id = ws.plan_id
      WHERE ws.tenant_id = ? AND ws.workspace_id = ? AND ws.status IN ('trialing', 'active', 'past_due', 'frozen') AND ws.current_period_end > ?
      ORDER BY ws.current_period_end DESC LIMIT 1`).bind(scope.tenantId, scope.workspaceId, now.toISOString()).first<SubscriptionRow>();
  }

  async ensureFreeSubscription(scope: Scope, now = new Date()): Promise<SubscriptionRow> {
    await this.db.prepare("UPDATE workspace_subscriptions SET status = 'expired', updated_at = ? WHERE tenant_id = ? AND workspace_id = ? AND status IN ('trialing', 'active', 'past_due', 'frozen') AND current_period_end <= ?")
      .bind(now.toISOString(), scope.tenantId, scope.workspaceId, now.toISOString()).run();
    const existing = await this.current(scope, now);
    if (existing) return existing;
    const plan = await this.db.prepare("SELECT id FROM saas_subscription_plans WHERE code = 'free' AND is_active = 1 LIMIT 1").bind().first<{ id: string }>();
    if (!plan) throw new BusinessValidationError("FREE_PLAN_NOT_CONFIGURED", "免费版计划尚未配置");
    const start = now.toISOString(); const end = endOfPeriod("monthly", now);
    await this.db.prepare(`INSERT OR IGNORE INTO workspace_subscriptions (id, tenant_id, workspace_id, plan_id, status, current_period_start, current_period_end, cancel_at_period_end, read_only_after_expiry, created_at, updated_at)
      SELECT ?, ?, ?, ?, 'active', ?, ?, 0, 1, ?, ?
      WHERE NOT EXISTS (SELECT 1 FROM workspace_subscriptions WHERE tenant_id = ? AND workspace_id = ? AND status IN ('trialing', 'active', 'past_due', 'frozen'))`)
      .bind(crypto.randomUUID(), scope.tenantId, scope.workspaceId, plan.id, start, end, start, start, scope.tenantId, scope.workspaceId).run();
    const result = await this.current(scope, now);
    if (!result) throw new BusinessValidationError("SUBSCRIPTION_INITIALIZATION_FAILED", "工作空间免费权益初始化失败");
    return result;
  }

  private assertNotFrozen(subscription: SubscriptionRow): void {
    if (subscription.status === "frozen") {
      throw new BusinessValidationError("SUBSCRIPTION_FROZEN", "当前工作空间订阅已暂停，无法使用订阅权益；请联系平台管理员恢复");
    }
  }

  async overview(scope: Scope, now = new Date()): Promise<{ subscription: SubscriptionRow; plans: Awaited<ReturnType<ProductionSubscriptionRepository["listPlans"]>>; periodKey: string; entitlements: Array<EntitlementRow & { usedValue: number }> }> {
    const subscription = await this.ensureFreeSubscription(scope, now);
    const plans = await this.listPlans();
    const entitlements = await all<EntitlementRow>(this.db, "SELECT entitlement_key, limit_value, enabled FROM saas_plan_entitlements WHERE plan_id = ? ORDER BY entitlement_key", subscription.plan_id);
    const usage = await all<{ entitlement_key: EntitlementKey; used_value: number }>(this.db, "SELECT entitlement_key, used_value FROM workspace_subscription_usage WHERE tenant_id = ? AND workspace_id = ? AND period_key = ?", scope.tenantId, scope.workspaceId, monthPeriod(now));
    const used = new Map(usage.map((item) => [item.entitlement_key, item.used_value]));
    return { subscription, plans, periodKey: monthPeriod(now), entitlements: entitlements.map((item) => ({ ...item, usedValue: used.get(item.entitlement_key) ?? 0 })) };
  }

  async requestCheckout(scope: Scope, userId: string, input: { planCode: string; billingPeriod: BillingPeriod; idempotencyKey: string; paymentAddress?: string }, now = new Date()): Promise<{ requestId: string; status: string; amountMinor: number; currency: string; paymentAsset?: "USDT"; paymentNetwork?: "TRC20"; paymentAddress?: string; expectedPaymentAmount?: string }> {
    const plan = await this.db.prepare(`SELECT p.id, p.code, price.amount_minor, price.currency FROM saas_subscription_plans p
      JOIN saas_subscription_prices price ON price.plan_id = p.id AND price.billing_period = ?
      WHERE p.code = ? AND p.is_active = 1 LIMIT 1`).bind(input.billingPeriod, input.planCode).first<{ id: string; code: string; amount_minor: number; currency: string }>();
    if (!plan) throw new BusinessValidationError("PLAN_NOT_FOUND", "订阅计划不存在或不支持所选计费周期");
    if (plan.code === "free") throw new BusinessValidationError("FREE_PLAN_NO_CHECKOUT", "免费计划不需要提交付款申请");
    const existing = await this.db.prepare("SELECT id, plan_id, billing_period, amount_minor, currency, status FROM saas_checkout_requests WHERE tenant_id = ? AND workspace_id = ? AND idempotency_key = ? LIMIT 1").bind(scope.tenantId, scope.workspaceId, input.idempotencyKey).first<CheckoutRow>();
    if (existing) {
      if (existing.plan_id !== plan.id || existing.billing_period !== input.billingPeriod || existing.amount_minor !== plan.amount_minor || existing.currency !== plan.currency) throw new BusinessValidationError("IDEMPOTENCY_KEY_CONFLICT", "该幂等键已用于不同订阅请求");
      const crypto = await this.db.prepare("SELECT payment_asset, payment_network, expected_amount_minor, payment_status FROM saas_checkout_requests WHERE id = ? LIMIT 1").bind(existing.id).first<{ payment_asset: "USDT" | null; payment_network: "TRC20" | null; expected_amount_minor: number | null; payment_status: string }>();
      return { requestId: existing.id, status: existing.status, amountMinor: existing.amount_minor, currency: existing.currency, ...(crypto?.payment_asset && crypto.expected_amount_minor ? { paymentAsset: crypto.payment_asset, paymentNetwork: crypto.payment_network ?? "TRC20", paymentAddress: input.paymentAddress, expectedPaymentAmount: formatUsdtMinor(crypto.expected_amount_minor) } : {}) };
    }
    if (!this.db.batch) throw new Error("ATOMIC_CHECKOUT_CREATE_BATCH_UNAVAILABLE");
    const paymentAddress = input.paymentAddress?.trim() || null;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const requestId = crypto.randomUUID(); const timestamp = now.toISOString();
      const expectedAmount = paymentAddress ? randomUsdtOrderAmount(plan.amount_minor) : null;
      try {
        await this.db.batch([this.db.prepare(`INSERT INTO saas_checkout_requests (id, tenant_id, workspace_id, plan_id, billing_period, amount_minor, currency, status, idempotency_key, requested_by, payment_asset, payment_network, expected_amount_minor, payment_status, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?)`).bind(requestId, scope.tenantId, scope.workspaceId, plan.id, input.billingPeriod, plan.amount_minor, plan.currency, input.idempotencyKey, userId, paymentAddress ? "USDT" : null, paymentAddress ? "TRC20" : null, expectedAmount, paymentAddress ? "pending" : "not_configured", timestamp, timestamp), productionAuditStatement(this.db, { tenantId: scope.tenantId, workspaceId: scope.workspaceId, actorUserId: userId, action: 'subscription.checkout_created', entityType: 'saas_checkout_request', entityId: requestId, after: { status: 'pending', planCode: plan.code, billingPeriod: input.billingPeriod, amountMinor: plan.amount_minor, paymentAsset: paymentAddress ? "USDT" : null, paymentNetwork: paymentAddress ? "TRC20" : null, expectedPaymentAmount: expectedAmount ? formatUsdtMinor(expectedAmount) : null }, createdAt: timestamp }, "EXISTS (SELECT 1 FROM saas_checkout_requests WHERE id = ? AND tenant_id = ? AND workspace_id = ? AND status = 'pending')", requestId, scope.tenantId, scope.workspaceId)]);
        return { requestId, status: "pending", amountMinor: plan.amount_minor, currency: plan.currency, ...(expectedAmount ? { paymentAsset: "USDT", paymentNetwork: "TRC20", paymentAddress: paymentAddress!, expectedPaymentAmount: formatUsdtMinor(expectedAmount) } : {}) };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const isUniqueAmountConflict = /UNIQUE constraint failed:.*saas_checkout_requests\.expected_amount_minor|idx_saas_checkout_pending_crypto_amount/.test(message);
        if (!isUniqueAmountConflict || attempt === 7) throw error;
      }
    }
    throw new Error("CHECKOUT_AMOUNT_ALLOCATION_FAILED");
  }

  async cancelAtPeriodEnd(scope: Scope, userId: string, now = new Date()): Promise<{ cancelled: boolean; currentPeriodEnd: string }> {
    const current = await this.current(scope, now);
    if (!current) throw new BusinessValidationError("SUBSCRIPTION_NOT_FOUND", "当前工作空间没有有效订阅");
    if (current.code === "free") throw new BusinessValidationError("FREE_SUBSCRIPTION_CANNOT_CANCEL", "免费计划无需取消");
    if (current.cancel_at_period_end) return { cancelled: true, currentPeriodEnd: current.current_period_end };
    if (!this.db.batch) throw new Error("ATOMIC_SUBSCRIPTION_CANCEL_BATCH_UNAVAILABLE");
    const timestamp = now.toISOString();
    const results = await this.db.batch([
      this.db.prepare("UPDATE workspace_subscriptions SET cancel_at_period_end = 1, updated_at = ? WHERE id = ? AND tenant_id = ? AND workspace_id = ? AND cancel_at_period_end = 0 AND status IN ('trialing', 'active', 'past_due')").bind(timestamp, current.id, scope.tenantId, scope.workspaceId),
      this.db.prepare(`INSERT INTO saas_platform_audit_events (id, actor_admin_id, actor_user_id, action, entity_type, entity_id, tenant_id, workspace_id, before_json, after_json, created_at)
        SELECT ?, NULL, ?, 'subscription.cancel_scheduled', 'workspace_subscription', ?, ?, ?, ?, ?, ?
        WHERE EXISTS (SELECT 1 FROM workspace_subscriptions WHERE id = ? AND tenant_id = ? AND workspace_id = ? AND cancel_at_period_end = 1 AND updated_at = ?)
          AND NOT EXISTS (SELECT 1 FROM saas_platform_audit_events WHERE action = 'subscription.cancel_scheduled' AND entity_type = 'workspace_subscription' AND entity_id = ? AND actor_user_id = ? AND created_at = ?)`)
        .bind(crypto.randomUUID(), userId, current.id, scope.tenantId, scope.workspaceId, JSON.stringify({ cancelAtPeriodEnd: false }), JSON.stringify({ cancelAtPeriodEnd: true }), timestamp, current.id, scope.tenantId, scope.workspaceId, timestamp, current.id, userId, timestamp),
      productionAuditStatement(this.db, { tenantId: scope.tenantId, workspaceId: scope.workspaceId, actorUserId: userId, action: 'subscription.cancel_scheduled', entityType: 'workspace_subscription', entityId: current.id, before: { cancelAtPeriodEnd: false }, after: { cancelAtPeriodEnd: true, currentPeriodEnd: current.current_period_end }, createdAt: timestamp }, "EXISTS (SELECT 1 FROM workspace_subscriptions WHERE id = ? AND cancel_at_period_end = 1 AND updated_at = ?)", current.id, timestamp),
    ]);
    if ((results[0]?.meta?.changes ?? 0) !== 1 || (results[1]?.meta?.changes ?? 0) !== 1) throw new BusinessValidationError("SUBSCRIPTION_UPDATE_CONFLICT", "订阅状态已变化，请刷新后重试");
    return { cancelled: true, currentPeriodEnd: current.current_period_end };
  }

  async checkoutRequests(scope: Scope, limit = 20, paymentAddress?: string): Promise<Array<{ requestId: string; planCode: string; billingPeriod: BillingPeriod; amountMinor: number; currency: string; status: string; paymentReference: string | null; hasProof: number; paymentAsset: "USDT" | null; paymentNetwork: "TRC20" | null; expectedPaymentAmount: string | null; paymentStatus: string; paymentAddress: string | null; paymentTxHash: string | null; paymentConfirmations: number | null; createdAt: string; updatedAt: string }>> {
    const boundedLimit = Math.max(1, Math.min(100, Math.floor(limit)));
    const rows = await all<{ requestId: string; planCode: string; billingPeriod: BillingPeriod; amountMinor: number; currency: string; status: string; paymentReference: string | null; hasProof: number; paymentAsset: "USDT" | null; paymentNetwork: "TRC20" | null; expectedAmountMinor: number | null; paymentStatus: string; paymentTxHash: string | null; paymentConfirmations: number | null; createdAt: string; updatedAt: string }>(this.db, `SELECT request.id AS requestId, plan.code AS planCode, request.billing_period AS billingPeriod,
        request.amount_minor AS amountMinor, request.currency, request.status, request.payment_reference AS paymentReference,
        CASE WHEN request.proof_object_key IS NULL THEN 0 ELSE 1 END AS hasProof,
        request.payment_asset AS paymentAsset, request.payment_network AS paymentNetwork,
        request.expected_amount_minor AS expectedAmountMinor, request.payment_status AS paymentStatus,
        request.payment_tx_hash AS paymentTxHash, request.payment_confirmations AS paymentConfirmations,
        request.created_at AS createdAt, request.updated_at AS updatedAt
      FROM saas_checkout_requests request JOIN saas_subscription_plans plan ON plan.id = request.plan_id
      WHERE request.tenant_id = ? AND request.workspace_id = ? ORDER BY request.created_at DESC LIMIT ${boundedLimit}`, scope.tenantId, scope.workspaceId);
    return rows.map(({ expectedAmountMinor, ...row }) => ({ ...row, expectedPaymentAmount: expectedAmountMinor === null ? null : formatUsdtMinor(expectedAmountMinor), paymentAddress: row.paymentAsset ? paymentAddress?.trim() || null : null }));
  }

  async attachCheckoutProof(scope: Scope, userId: string, requestId: string, objectKey: string, paymentReference: string | null, now = new Date()): Promise<string | null> {
    const existing = await this.db.prepare("SELECT status, proof_object_key FROM saas_checkout_requests WHERE id = ? AND tenant_id = ? AND workspace_id = ? LIMIT 1")
      .bind(requestId, scope.tenantId, scope.workspaceId).first<{ status: string; proof_object_key: string | null }>();
    if (!existing) throw new BusinessValidationError("CHECKOUT_REQUEST_NOT_FOUND", "订阅申请不存在或不属于当前工作空间");
    if (existing.status !== "pending") throw new BusinessValidationError("CHECKOUT_ALREADY_REVIEWED", "已处理的订阅申请不能修改付款凭证");
    if (!this.db.batch) throw new Error("ATOMIC_CHECKOUT_PROOF_BATCH_UNAVAILABLE");
    const timestamp = now.toISOString();
    const results = await this.db.batch([
      this.db.prepare(`UPDATE saas_checkout_requests SET proof_object_key = ?, payment_reference = COALESCE(?, payment_reference), updated_at = ?
      WHERE id = ? AND tenant_id = ? AND workspace_id = ? AND status = 'pending' AND proof_object_key IS ?`)
        .bind(objectKey, paymentReference, timestamp, requestId, scope.tenantId, scope.workspaceId, existing.proof_object_key),
      this.db.prepare(`INSERT INTO saas_platform_audit_events (id, actor_admin_id, actor_user_id, action, entity_type, entity_id, tenant_id, workspace_id, before_json, after_json, created_at)
        SELECT ?, NULL, ?, 'subscription.checkout_proof_uploaded', 'saas_checkout_request', ?, ?, ?, ?, ?, ?
        WHERE EXISTS (SELECT 1 FROM saas_checkout_requests WHERE id = ? AND tenant_id = ? AND workspace_id = ? AND status = 'pending' AND proof_object_key = ?)`)
        .bind(crypto.randomUUID(), userId, requestId, scope.tenantId, scope.workspaceId, JSON.stringify({ hasProof: existing.proof_object_key !== null }), JSON.stringify({ hasProof: true }), timestamp, requestId, scope.tenantId, scope.workspaceId, objectKey),
      productionAuditStatement(this.db, { tenantId: scope.tenantId, workspaceId: scope.workspaceId, actorUserId: userId, action: 'subscription.checkout_proof_uploaded', entityType: 'saas_checkout_request', entityId: requestId, before: { hasProof: existing.proof_object_key !== null }, after: { hasProof: true }, createdAt: timestamp }, "EXISTS (SELECT 1 FROM saas_checkout_requests WHERE id = ? AND tenant_id = ? AND workspace_id = ? AND proof_object_key = ?)", requestId, scope.tenantId, scope.workspaceId, objectKey),
    ]);
    if ((results[0]?.meta?.changes ?? 0) !== 1) throw new BusinessValidationError("CHECKOUT_PROOF_CONFLICT", "订阅申请状态已变化，请刷新后重试");
    if ((results[1]?.meta?.changes ?? 0) !== 1) throw new Error("CHECKOUT_PROOF_AUDIT_WRITE_FAILED");
    return existing.proof_object_key;
  }

  async cancelCheckout(scope: Scope, userId: string, requestId: string, now = new Date()): Promise<{ cancelled: boolean; proofObjectKey: string | null }> {
    const existing = await this.db.prepare(`SELECT id, status, payment_status, proof_object_key
      FROM saas_checkout_requests WHERE id = ? AND tenant_id = ? AND workspace_id = ? LIMIT 1`)
      .bind(requestId, scope.tenantId, scope.workspaceId)
      .first<{ id: string; status: string; payment_status: string; proof_object_key: string | null }>();
    if (!existing) throw new BusinessValidationError("CHECKOUT_REQUEST_NOT_FOUND", "订阅申请不存在或不属于当前工作空间");
    if (existing.status !== "pending") throw new BusinessValidationError("CHECKOUT_ALREADY_REVIEWED", "该订阅申请已处理，不能取消");
    if (existing.payment_status === "paid" || existing.payment_status === "confirmed") throw new BusinessValidationError("CHECKOUT_PAYMENT_ALREADY_CONFIRMED", "该订阅申请已有确认付款，不能取消");
    if (!this.db.batch) throw new Error("ATOMIC_CHECKOUT_CANCEL_BATCH_UNAVAILABLE");
    const timestamp = now.toISOString();
    const results = await this.db.batch([
      this.db.prepare(`UPDATE saas_checkout_requests SET status = 'cancelled', updated_at = ?
        WHERE id = ? AND tenant_id = ? AND workspace_id = ? AND status = 'pending' AND payment_status NOT IN ('paid', 'confirmed')`)
        .bind(timestamp, requestId, scope.tenantId, scope.workspaceId),
      productionAuditStatement(this.db, { tenantId: scope.tenantId, workspaceId: scope.workspaceId, actorUserId: userId, action: 'subscription.checkout_cancelled', entityType: 'saas_checkout_request', entityId: requestId, before: { status: 'pending' }, after: { status: 'cancelled' }, createdAt: timestamp }, "EXISTS (SELECT 1 FROM saas_checkout_requests WHERE id = ? AND tenant_id = ? AND workspace_id = ? AND status = 'cancelled' AND updated_at = ?)", requestId, scope.tenantId, scope.workspaceId, timestamp),
    ]);
    if ((results[0]?.meta?.changes ?? 0) !== 1 || (results[1]?.meta?.changes ?? 0) !== 1) throw new BusinessValidationError("CHECKOUT_CANCEL_CONFLICT", "订阅申请状态已变化，请刷新后重试");
    return { cancelled: true, proofObjectKey: existing.proof_object_key };
  }

  async platformCheckoutRequests(status: "pending" | "all" = "pending", limit = 50): Promise<Array<{ requestId: string; tenantId: string; tenantName: string | null; workspaceId: string; workspaceName: string | null; planCode: string; planName: string; billingPeriod: BillingPeriod; amountMinor: number; currency: string; status: string; requesterTelegramUserId: string | null; requesterDisplayName: string | null; paymentReference: string | null; hasProof: number; createdAt: string; reviewedAt: string | null; reviewNote: string | null }>> {
    const boundedLimit = Math.max(1, Math.min(100, Math.floor(limit)));
    const statusFilter = status === "pending" ? "WHERE request.status = 'pending'" : "";
    return all(this.db, `SELECT request.id AS requestId, request.tenant_id AS tenantId, tenant.name AS tenantName,
        request.workspace_id AS workspaceId, workspace.name AS workspaceName, plan.code AS planCode, plan.name AS planName,
        request.billing_period AS billingPeriod, request.amount_minor AS amountMinor, request.currency, request.status,
        user.telegram_user_id AS requesterTelegramUserId, user.display_name AS requesterDisplayName,
        request.payment_reference AS paymentReference, CASE WHEN request.proof_object_key IS NULL THEN 0 ELSE 1 END AS hasProof,
        request.created_at AS createdAt, request.reviewed_at AS reviewedAt, request.review_note AS reviewNote
      FROM saas_checkout_requests request
      JOIN saas_subscription_plans plan ON plan.id = request.plan_id
      LEFT JOIN tenants tenant ON tenant.id = request.tenant_id
      LEFT JOIN workspaces workspace ON workspace.id = request.workspace_id AND workspace.tenant_id = request.tenant_id
      LEFT JOIN users user ON user.id = request.requested_by
      ${statusFilter} ORDER BY request.created_at DESC LIMIT ${boundedLimit}`);
  }

  async platformSubscriptions(status: "current" | "all" = "current", limit = 100): Promise<Array<{ subscriptionId: string; tenantId: string; tenantName: string | null; workspaceId: string; workspaceName: string | null; planCode: string; planName: string; status: string; currentPeriodStart: string; currentPeriodEnd: string; cancelAtPeriodEnd: number; updatedAt: string }>> {
    const boundedLimit = Math.max(1, Math.min(200, Math.floor(limit)));
    const filter = status === "current" ? "WHERE ws.status IN ('trialing', 'active', 'past_due', 'frozen')" : "";
    return all(this.db, `SELECT ws.id AS subscriptionId, ws.tenant_id AS tenantId, tenant.name AS tenantName,
        ws.workspace_id AS workspaceId, workspace.name AS workspaceName, plan.code AS planCode, plan.name AS planName,
        ws.status, ws.current_period_start AS currentPeriodStart, ws.current_period_end AS currentPeriodEnd,
        ws.cancel_at_period_end AS cancelAtPeriodEnd, ws.updated_at AS updatedAt
      FROM workspace_subscriptions ws JOIN saas_subscription_plans plan ON plan.id = ws.plan_id
      LEFT JOIN tenants tenant ON tenant.id = ws.tenant_id
      LEFT JOIN workspaces workspace ON workspace.id = ws.workspace_id AND workspace.tenant_id = ws.tenant_id
      ${filter} ORDER BY ws.updated_at DESC, ws.id LIMIT ${boundedLimit}`);
  }

  async managePlatformSubscription(
    subscriptionId: string,
    input: { action: "extend"; days: number } | { action: "change_plan"; planCode: string } | { action: "pause" | "resume" | "cancel" },
    note: string,
    adminTelegramId: string,
    now = new Date(),
  ): Promise<{ subscriptionId: string; action: string; status: string; planCode: string; currentPeriodEnd: string; duplicate: false }> {
    const reason = note.trim();
    if (!reason || reason.length > 500) throw new BusinessValidationError("INVALID_SUBSCRIPTION_ADMIN_NOTE", "请填写不超过 500 字的人工操作原因");
    const current = await this.db.prepare(`SELECT ws.id, ws.tenant_id, ws.workspace_id, ws.plan_id, plan.code AS plan_code,
        ws.status, ws.current_period_start, ws.current_period_end, ws.cancel_at_period_end, ws.updated_at
      FROM workspace_subscriptions ws JOIN saas_subscription_plans plan ON plan.id = ws.plan_id WHERE ws.id = ? LIMIT 1`)
      .bind(subscriptionId).first<{ id: string; tenant_id: string; workspace_id: string; plan_id: string; plan_code: string; status: string; current_period_start: string; current_period_end: string; cancel_at_period_end: number; updated_at: string }>();
    if (!current) throw new BusinessValidationError("SUBSCRIPTION_NOT_FOUND", "订阅记录不存在");

    let nextPlanId = current.plan_id;
    let nextStatus = current.status;
    let nextEnd = current.current_period_end;
    let nextCancel = current.cancel_at_period_end;
    let planCode = current.plan_code;
    const timestamp = now.toISOString();
    const liveStatuses = ["trialing", "active", "past_due", "frozen"];

    if (input.action === "extend") {
      if (!Number.isSafeInteger(input.days) || input.days < 1 || input.days > 3650) throw new BusinessValidationError("INVALID_SUBSCRIPTION_EXTENSION", "延长天数必须为 1 至 3650 的整数");
      if (!liveStatuses.includes(current.status)) throw new BusinessValidationError("SUBSCRIPTION_NOT_CURRENT", "只能延长当前有效或冻结中的订阅");
      const currentEnd = Date.parse(current.current_period_end);
      if (!Number.isFinite(currentEnd)) throw new BusinessValidationError("SUBSCRIPTION_PERIOD_INVALID", "订阅周期结束时间无效");
      nextEnd = new Date(Math.max(currentEnd, now.getTime()) + input.days * 86_400_000).toISOString();
      nextCancel = 0;
    } else if (input.action === "change_plan") {
      if (!liveStatuses.includes(current.status)) throw new BusinessValidationError("SUBSCRIPTION_NOT_CURRENT", "只能调整当前有效或冻结中的订阅");
      const plan = await this.db.prepare("SELECT id, code FROM saas_subscription_plans WHERE code = ? AND is_active = 1 LIMIT 1").bind(input.planCode.trim().toLowerCase()).first<{ id: string; code: string }>();
      if (!plan) throw new BusinessValidationError("PLAN_NOT_FOUND", "目标订阅计划不存在或未启用");
      if (plan.id === current.plan_id) throw new BusinessValidationError("SUBSCRIPTION_PLAN_UNCHANGED", "目标计划与当前计划相同，无需修改");
      nextPlanId = plan.id;
      planCode = plan.code;
      nextCancel = 0;
    } else if (input.action === "pause") {
      if (!["trialing", "active", "past_due"].includes(current.status)) throw new BusinessValidationError("SUBSCRIPTION_CANNOT_PAUSE", "当前订阅状态不能暂停");
      nextStatus = "frozen";
      nextCancel = 0;
    } else if (input.action === "resume") {
      if (current.status === "frozen" || current.status === "past_due") {
        if (Date.parse(current.current_period_end) <= now.getTime()) throw new BusinessValidationError("SUBSCRIPTION_PERIOD_EXPIRED", "订阅已到期，不能直接恢复；请先通过正式审核开通或续费");
        nextStatus = "active";
        nextCancel = 0;
      } else if (current.status === "active" && current.cancel_at_period_end === 1) nextCancel = 0;
      else throw new BusinessValidationError("SUBSCRIPTION_CANNOT_RESUME", "当前订阅无需恢复");
    } else if (input.action === "cancel") {
      if (!liveStatuses.includes(current.status)) throw new BusinessValidationError("SUBSCRIPTION_CANNOT_CANCEL", "当前订阅状态不能取消");
      if (current.plan_code === "free") throw new BusinessValidationError("FREE_SUBSCRIPTION_CANNOT_CANCEL", "免费订阅不能取消；如需冻结工作空间，请使用暂停操作");
      nextStatus = "cancelled";
      nextCancel = 0;
    }

    const before = { planCode: current.plan_code, status: current.status, currentPeriodStart: current.current_period_start, currentPeriodEnd: current.current_period_end, cancelAtPeriodEnd: current.cancel_at_period_end };
    const after = { action: input.action, planCode, status: nextStatus, currentPeriodStart: current.current_period_start, currentPeriodEnd: nextEnd, cancelAtPeriodEnd: nextCancel, note: reason };
    const eventType = `admin_${input.action}`;
    const auditAction = `subscription.admin_${input.action}`;
    const eventId = crypto.randomUUID();
    const auditId = crypto.randomUUID();
    if (!this.db.batch) throw new Error("ATOMIC_SUBSCRIPTION_ADMIN_BATCH_UNAVAILABLE");
    const results = await this.db.batch([
      this.db.prepare(`UPDATE workspace_subscriptions SET plan_id = ?, status = ?, current_period_end = ?, cancel_at_period_end = ?, updated_at = ?
        WHERE id = ? AND plan_id = ? AND status = ? AND current_period_start = ? AND current_period_end = ? AND cancel_at_period_end = ? AND updated_at = ?`)
        .bind(nextPlanId, nextStatus, nextEnd, nextCancel, timestamp, current.id, current.plan_id, current.status, current.current_period_start, current.current_period_end, current.cancel_at_period_end, current.updated_at),
      this.db.prepare(`INSERT INTO saas_subscription_events (id, subscription_id, tenant_id, workspace_id, event_type, before_json, after_json, actor_admin_id, created_at)
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM workspace_subscriptions WHERE id = ? AND updated_at = ? AND plan_id = ? AND status = ? AND current_period_end = ? AND cancel_at_period_end = ?)`)
        .bind(eventId, current.id, current.tenant_id, current.workspace_id, eventType, JSON.stringify(before), JSON.stringify(after), adminTelegramId, timestamp, current.id, timestamp, nextPlanId, nextStatus, nextEnd, nextCancel),
      this.db.prepare(`INSERT INTO saas_platform_audit_events (id, actor_admin_id, actor_user_id, action, entity_type, entity_id, tenant_id, workspace_id, before_json, after_json, created_at)
        SELECT ?, ?, NULL, ?, 'workspace_subscription', ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM saas_subscription_events WHERE id = ?) `)
        .bind(auditId, adminTelegramId, auditAction, current.id, current.tenant_id, current.workspace_id, JSON.stringify(before), JSON.stringify(after), timestamp, eventId),
    ]);
    if ((results[0]?.meta?.changes ?? 0) !== 1) throw new BusinessValidationError("SUBSCRIPTION_UPDATE_CONFLICT", "订阅状态已变化，请刷新后重试");
    if ((results[1]?.meta?.changes ?? 0) !== 1 || (results[2]?.meta?.changes ?? 0) !== 1) throw new Error("SUBSCRIPTION_ADMIN_AUDIT_WRITE_FAILED");
    return { subscriptionId: current.id, action: input.action, status: nextStatus, planCode, currentPeriodEnd: nextEnd, duplicate: false };
  }

  async history(scope: Scope, limit = 50): Promise<Array<{ id: string; event_type: string; before_json: string | null; after_json: string | null; actor_user_id: string | null; actor_admin_id: string | null; created_at: string }>> {
    const boundedLimit = Math.max(1, Math.min(100, Math.floor(limit)));
    const [events, cancellations] = await Promise.all([
      all<{ id: string; event_type: string; before_json: string | null; after_json: string | null; actor_user_id: string | null; actor_admin_id: string | null; created_at: string }>(this.db, `SELECT id, event_type, before_json, after_json, actor_user_id, actor_admin_id, created_at
        FROM saas_subscription_events WHERE tenant_id = ? AND workspace_id = ? ORDER BY created_at DESC LIMIT ${boundedLimit}`, scope.tenantId, scope.workspaceId),
      all<{ id: string; event_type: string; before_json: string | null; after_json: string | null; actor_user_id: string | null; actor_admin_id: string | null; created_at: string }>(this.db, `SELECT id, action AS event_type, before_json, after_json, actor_user_id, actor_admin_id, created_at
        FROM saas_platform_audit_events WHERE tenant_id = ? AND workspace_id = ? AND action IN ('subscription.cancel_scheduled', 'subscription.checkout_rejected') ORDER BY created_at DESC LIMIT ${boundedLimit}`, scope.tenantId, scope.workspaceId),
    ]);
    return [...events, ...cancellations].sort((left, right) => right.created_at.localeCompare(left.created_at)).slice(0, boundedLimit);
  }

  async postFinancialEntry(input: { tenantId: string; workspaceId: string; subscriptionId: string; entryType: "refund" | "adjustment"; direction: "credit" | "debit"; amountMinor: number; reason: string; idempotencyKey: string; adminTelegramId: string }, now = new Date()): Promise<{ entryId: string; status: "posted"; duplicate: boolean }> {
    const reason = input.reason.trim();
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) throw new BusinessValidationError("INVALID_SAAS_LEDGER_AMOUNT", "金额必须是正整数最小货币单位");
    if (!reason || reason.length > 500) throw new BusinessValidationError("INVALID_SAAS_LEDGER_REASON", "请填写不超过 500 字的调整原因");
    if (!/^[A-Za-z0-9:_-]{8,128}$/.test(input.idempotencyKey)) throw new BusinessValidationError("INVALID_IDEMPOTENCY_KEY", "幂等键长度须为 8 至 128 个安全字符");
    if (input.entryType === "refund" && input.direction !== "debit") throw new BusinessValidationError("INVALID_SAAS_REFUND_DIRECTION", "退款必须记为 debit");

    const duplicate = await this.db.prepare("SELECT id, tenant_id, workspace_id, subscription_id, entry_type, direction, amount_minor, reason FROM saas_financial_ledger_entries WHERE idempotency_key = ? LIMIT 1").bind(input.idempotencyKey).first<{ id: string; tenant_id: string; workspace_id: string; subscription_id: string; entry_type: string; direction: string; amount_minor: number; reason: string }>();
    if (duplicate) {
      if (duplicate.tenant_id !== input.tenantId || duplicate.workspace_id !== input.workspaceId || duplicate.subscription_id !== input.subscriptionId || duplicate.entry_type !== input.entryType || duplicate.direction !== input.direction || duplicate.amount_minor !== input.amountMinor || duplicate.reason !== reason) throw new BusinessValidationError("IDEMPOTENCY_KEY_CONFLICT", "该幂等键已用于不同的 SaaS 财务分录");
      return { entryId: duplicate.id, status: "posted", duplicate: true };
    }

    const source = await this.db.prepare(`SELECT s.id, charge.currency FROM workspace_subscriptions s
      JOIN saas_financial_ledger_entries charge ON charge.subscription_id = s.id AND charge.tenant_id = s.tenant_id AND charge.workspace_id = s.workspace_id
      WHERE s.id = ? AND s.tenant_id = ? AND s.workspace_id = ? AND charge.entry_type = 'subscription_charge' AND charge.direction = 'credit' AND charge.status = 'posted'
      ORDER BY charge.occurred_at DESC LIMIT 1`).bind(input.subscriptionId, input.tenantId, input.workspaceId).first<{ id: string; currency: string }>();
    if (!source) throw new BusinessValidationError("SAAS_SUBSCRIPTION_CHARGE_NOT_FOUND", "找不到该订阅的已入账收费记录");
    if (!this.db.batch) throw new Error("ATOMIC_SAAS_LEDGER_BATCH_UNAVAILABLE");

    const entryId = crypto.randomUUID(); const timestamp = now.toISOString();
    const refundableBalance = `(SELECT COALESCE(SUM(CASE WHEN entry_type = 'subscription_charge' AND direction = 'credit' THEN amount_minor WHEN entry_type = 'refund' AND direction = 'debit' THEN -amount_minor ELSE 0 END), 0) FROM saas_financial_ledger_entries WHERE subscription_id = ? AND tenant_id = ? AND workspace_id = ? AND status = 'posted')`;
    const inserted = await this.db.batch([
      this.db.prepare(`INSERT INTO saas_financial_ledger_entries (id, tenant_id, workspace_id, subscription_id, checkout_request_id, entry_type, direction, amount_minor, currency, status, reason, actor_admin_id, occurred_at, created_at, idempotency_key)
        SELECT ?, ?, ?, ?, NULL, ?, ?, ?, ?, 'posted', ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM workspace_subscriptions WHERE id = ? AND tenant_id = ? AND workspace_id = ?)
          AND (? <> 'refund' OR ? <= ${refundableBalance})
          AND NOT EXISTS (SELECT 1 FROM saas_financial_ledger_entries WHERE idempotency_key = ?)`)
        .bind(entryId, input.tenantId, input.workspaceId, input.subscriptionId, input.entryType, input.direction, input.amountMinor, source.currency, reason, input.adminTelegramId, timestamp, timestamp, input.idempotencyKey, input.subscriptionId, input.tenantId, input.workspaceId, input.entryType, input.amountMinor, input.subscriptionId, input.tenantId, input.workspaceId, input.idempotencyKey),
      this.db.prepare(`INSERT INTO saas_platform_audit_events (id, actor_admin_id, actor_user_id, action, entity_type, entity_id, tenant_id, workspace_id, before_json, after_json, created_at)
        SELECT ?, ?, NULL, ?, 'saas_financial_ledger_entry', ?, ?, ?, NULL, ?, ? WHERE EXISTS (SELECT 1 FROM saas_financial_ledger_entries WHERE id = ? AND idempotency_key = ?)`)
        .bind(crypto.randomUUID(), input.adminTelegramId, `saas_ledger.${input.entryType}_posted`, entryId, input.tenantId, input.workspaceId, JSON.stringify({ subscriptionId: input.subscriptionId, direction: input.direction, amountMinor: input.amountMinor, currency: source.currency, reason }), timestamp, entryId, input.idempotencyKey),
    ]);
    if ((inserted[0]?.meta?.changes ?? 0) !== 1) {
      if (input.entryType === "refund") throw new BusinessValidationError("SAAS_REFUND_EXCEEDS_CHARGES", "退款金额超过该订阅的剩余已收款余额");
      throw new BusinessValidationError("SAAS_LEDGER_WRITE_CONFLICT", "财务分录未能写入，请刷新后重试");
    }
    if ((inserted[1]?.meta?.changes ?? 0) !== 1) throw new Error("SAAS_LEDGER_AUDIT_WRITE_FAILED");
    return { entryId, status: "posted", duplicate: false };
  }

  async saasRevenueSummary(from: string, to: string): Promise<{ currencies: Array<{ currency: string; grossCharges: number; refunds: number; adjustmentsCredit: number; adjustmentsDebit: number; netRevenue: number }>; daily: Array<{ day: string; currency: string; netRevenue: number }> }> {
    const start = Date.parse(from); const end = Date.parse(to);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end || end - start > 366 * 24 * 60 * 60 * 1000) throw new BusinessValidationError("INVALID_SAAS_REVENUE_RANGE", "统计日期范围无效或超过 366 天");
    const currencies = await all<{ currency: string; grossCharges: number; refunds: number; adjustmentsCredit: number; adjustmentsDebit: number; netRevenue: number }>(this.db, `SELECT currency,
      COALESCE(SUM(CASE WHEN entry_type = 'subscription_charge' AND direction = 'credit' THEN amount_minor ELSE 0 END), 0) AS grossCharges,
      COALESCE(SUM(CASE WHEN entry_type = 'refund' AND direction = 'debit' THEN amount_minor ELSE 0 END), 0) AS refunds,
      COALESCE(SUM(CASE WHEN entry_type = 'adjustment' AND direction = 'credit' THEN amount_minor ELSE 0 END), 0) AS adjustmentsCredit,
      COALESCE(SUM(CASE WHEN entry_type = 'adjustment' AND direction = 'debit' THEN amount_minor ELSE 0 END), 0) AS adjustmentsDebit,
      COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount_minor ELSE -amount_minor END), 0) AS netRevenue
      FROM saas_financial_ledger_entries WHERE status = 'posted' AND occurred_at >= ? AND occurred_at < ? GROUP BY currency ORDER BY currency`, from, to);
    const daily = await all<{ day: string; currency: string; netRevenue: number }>(this.db, `SELECT substr(occurred_at, 1, 10) AS day, currency,
      COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount_minor ELSE -amount_minor END), 0) AS netRevenue
      FROM saas_financial_ledger_entries WHERE status = 'posted' AND occurred_at >= ? AND occurred_at < ? GROUP BY day, currency ORDER BY day, currency`, from, to);
    return { currencies, daily };
  }

  async reviewCheckout(scope: Scope | undefined, requestId: string, adminTelegramId: string, decision: CheckoutDecision, note?: string, now = new Date()): Promise<{ requestId: string; status: CheckoutDecision; subscriptionId?: string }> {
    const statement = scope
      ? this.db.prepare(`SELECT r.id, r.tenant_id, r.workspace_id, r.plan_id, r.billing_period, r.amount_minor, r.currency, r.status, p.code, p.name FROM saas_checkout_requests r JOIN saas_subscription_plans p ON p.id = r.plan_id WHERE r.id = ? AND r.tenant_id = ? AND r.workspace_id = ? LIMIT 1`).bind(requestId, scope.tenantId, scope.workspaceId)
      : this.db.prepare(`SELECT r.id, r.tenant_id, r.workspace_id, r.plan_id, r.billing_period, r.amount_minor, r.currency, r.status, p.code, p.name FROM saas_checkout_requests r JOIN saas_subscription_plans p ON p.id = r.plan_id WHERE r.id = ? LIMIT 1`).bind(requestId);
    const request = await statement.first<{ id: string; tenant_id: string; workspace_id: string; plan_id: string; billing_period: BillingPeriod; amount_minor: number; currency: string; status: string; code: string; name: string }>();
    if (!request) throw new BusinessValidationError("CHECKOUT_REQUEST_NOT_FOUND", "订阅申请不存在");
    if (request.status !== "pending") throw new BusinessValidationError("CHECKOUT_ALREADY_REVIEWED", "订阅申请已处理");
    const timestamp = now.toISOString();
    if (!this.db.batch) throw new Error("ATOMIC_CHECKOUT_REVIEW_BATCH_UNAVAILABLE");
    if (decision === "rejected") {
      const results = await this.db.batch([
        this.db.prepare("UPDATE saas_checkout_requests SET status = 'rejected', reviewed_by = ?, reviewed_at = ?, review_note = ?, updated_at = ? WHERE id = ? AND status = 'pending'").bind(adminTelegramId, timestamp, note ?? null, timestamp, requestId),
        this.db.prepare(`INSERT INTO saas_platform_audit_events (id, actor_admin_id, actor_user_id, action, entity_type, entity_id, tenant_id, workspace_id, before_json, after_json, created_at)
          SELECT ?, ?, NULL, 'subscription.checkout_rejected', 'saas_checkout_request', ?, ?, ?, ?, ?, ?
          WHERE EXISTS (SELECT 1 FROM saas_checkout_requests WHERE id = ? AND status = 'rejected' AND reviewed_by = ? AND reviewed_at = ?)
          AND NOT EXISTS (SELECT 1 FROM saas_platform_audit_events WHERE entity_type = 'saas_checkout_request' AND entity_id = ? AND action = 'subscription.checkout_rejected')`)
          .bind(crypto.randomUUID(), adminTelegramId, requestId, request.tenant_id, request.workspace_id, JSON.stringify({ status: "pending" }), JSON.stringify({ status: "rejected", note: note ?? null }), timestamp, requestId, adminTelegramId, timestamp, requestId),
        productionAuditStatement(this.db, { tenantId: request.tenant_id, workspaceId: request.workspace_id, actorUserId: null, action: 'subscription.checkout_rejected', entityType: 'saas_checkout_request', entityId: requestId, before: { status: 'pending' }, after: { status: 'rejected', note: note ?? null }, source: 'platform_admin', createdAt: timestamp }, "EXISTS (SELECT 1 FROM saas_checkout_requests WHERE id = ? AND status = 'rejected' AND reviewed_at = ?)", requestId, timestamp),
      ]);
      if ((results[0]?.meta?.changes ?? 0) !== 1) throw new BusinessValidationError("CHECKOUT_ALREADY_REVIEWED", "订阅申请已由其他管理员处理");
      return { requestId, status: "rejected" };
    }

    const current = await this.db.prepare("SELECT id, plan_id, status, current_period_end FROM workspace_subscriptions WHERE tenant_id = ? AND workspace_id = ? AND status IN ('trialing', 'active', 'past_due', 'frozen') ORDER BY current_period_end DESC LIMIT 1").bind(request.tenant_id, request.workspace_id).first<{ id: string; plan_id: string; status: string; current_period_end: string }>();
    const subscriptionId = crypto.randomUUID();
    const eventId = crypto.randomUUID();
    const eventExists = "EXISTS (SELECT 1 FROM saas_subscription_events WHERE checkout_request_id = ?)";
    const results = await this.db.batch([
      this.db.prepare("UPDATE saas_checkout_requests SET status = 'paid', reviewed_by = ?, reviewed_at = ?, review_note = ?, updated_at = ? WHERE id = ? AND status = 'pending'").bind(adminTelegramId, timestamp, note ?? null, timestamp, requestId),
      this.db.prepare(`UPDATE workspace_subscriptions SET status = 'cancelled', updated_at = ? WHERE tenant_id = ? AND workspace_id = ? AND status IN ('trialing', 'active', 'past_due', 'frozen') AND EXISTS (SELECT 1 FROM saas_checkout_requests WHERE id = ? AND status = 'paid' AND reviewed_by = ? AND reviewed_at = ?) AND NOT ${eventExists}`)
        .bind(timestamp, request.tenant_id, request.workspace_id, requestId, adminTelegramId, timestamp, requestId),
      this.db.prepare(`INSERT INTO workspace_subscriptions (id, tenant_id, workspace_id, plan_id, status, current_period_start, current_period_end, cancel_at_period_end, read_only_after_expiry, created_at, updated_at)
        SELECT ?, ?, ?, ?, 'active', ?, ?, 0, 1, ?, ? WHERE EXISTS (SELECT 1 FROM saas_checkout_requests WHERE id = ? AND status = 'paid' AND reviewed_by = ? AND reviewed_at = ?) AND NOT ${eventExists}`)
        .bind(subscriptionId, request.tenant_id, request.workspace_id, request.plan_id, timestamp, endOfPeriod(request.billing_period, now), timestamp, timestamp, requestId, adminTelegramId, timestamp, requestId),
      this.db.prepare(`INSERT INTO saas_subscription_events (id, subscription_id, checkout_request_id, tenant_id, workspace_id, event_type, before_json, after_json, actor_admin_id, created_at)
        SELECT ?, ?, ?, ?, ?, 'checkout_approved', ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM workspace_subscriptions WHERE id = ?) AND NOT ${eventExists}`)
        .bind(eventId, subscriptionId, requestId, request.tenant_id, request.workspace_id, current ? JSON.stringify(current) : null, JSON.stringify({ planCode: request.code, billingPeriod: request.billing_period, amountMinor: request.amount_minor, currency: request.currency }), adminTelegramId, timestamp, subscriptionId, requestId),
      this.db.prepare(`INSERT INTO saas_platform_audit_events (id, actor_admin_id, actor_user_id, action, entity_type, entity_id, tenant_id, workspace_id, before_json, after_json, created_at)
        SELECT ?, ?, NULL, 'subscription.checkout_approved', 'saas_checkout_request', ?, ?, ?, ?, ?, ? WHERE ${eventExists}`)
        .bind(crypto.randomUUID(), adminTelegramId, requestId, request.tenant_id, request.workspace_id, JSON.stringify({ status: "pending" }), JSON.stringify({ status: "approved", note: note ?? null, subscriptionId }), timestamp, requestId),
      this.db.prepare(`INSERT INTO saas_financial_ledger_entries (id, tenant_id, workspace_id, subscription_id, checkout_request_id, entry_type, direction, amount_minor, currency, status, reason, actor_admin_id, occurred_at, created_at)
        SELECT ?, ?, ?, ?, ?, 'subscription_charge', 'credit', ?, ?, 'posted', 'manual_checkout_approved', ?, ?, ?
        WHERE EXISTS (SELECT 1 FROM saas_checkout_requests WHERE id = ? AND status = 'paid' AND reviewed_by = ? AND reviewed_at = ?)
          AND EXISTS (SELECT 1 FROM workspace_subscriptions WHERE id = ?)
          AND NOT EXISTS (SELECT 1 FROM saas_financial_ledger_entries WHERE checkout_request_id = ?)`)
        .bind(crypto.randomUUID(), request.tenant_id, request.workspace_id, subscriptionId, requestId, request.amount_minor, request.currency, adminTelegramId, timestamp, timestamp, requestId, adminTelegramId, timestamp, subscriptionId, requestId),
      productionAuditStatement(this.db, { tenantId: request.tenant_id, workspaceId: request.workspace_id, actorUserId: null, action: 'subscription.checkout_approved', entityType: 'saas_checkout_request', entityId: requestId, before: { status: 'pending' }, after: { status: 'approved', subscriptionId, planCode: request.code }, source: 'platform_admin', createdAt: timestamp }, "EXISTS (SELECT 1 FROM saas_checkout_requests WHERE id = ? AND status = 'paid' AND reviewed_at = ?) AND EXISTS (SELECT 1 FROM workspace_subscriptions WHERE id = ?)", requestId, timestamp, subscriptionId),
    ]);
    if ((results[0]?.meta?.changes ?? 0) !== 1 || (results[3]?.meta?.changes ?? 0) !== 1) throw new BusinessValidationError("CHECKOUT_ALREADY_REVIEWED", "订阅申请已由其他管理员处理");
    return { requestId, status: "approved", subscriptionId };
  }

  async processDueSubscriptions(now = new Date()): Promise<{ renewed: number; expired: number }> {
    const due = await all<{ id: string; tenant_id: string; workspace_id: string; plan_id: string; code: string; current_period_end: string; cancel_at_period_end: number }>(this.db, `SELECT ws.id, ws.tenant_id, ws.workspace_id, ws.plan_id, p.code, ws.current_period_end, ws.cancel_at_period_end
      FROM workspace_subscriptions ws JOIN saas_subscription_plans p ON p.id = ws.plan_id
      WHERE ws.status IN ('trialing', 'active', 'past_due') AND ws.current_period_end <= ? ORDER BY ws.current_period_end LIMIT 200`, now.toISOString());
    const result = { renewed: 0, expired: 0 };
    for (const row of due) {
      if (row.code === "free" && row.cancel_at_period_end === 0) {
        const nextEnd = endOfPeriod("monthly", now);
        if (!this.db.batch) throw new Error("ATOMIC_SUBSCRIPTION_RENEWAL_BATCH_UNAVAILABLE");
        const renewed = await this.db.batch([
          this.db.prepare("UPDATE workspace_subscriptions SET current_period_start = ?, current_period_end = ?, updated_at = ? WHERE id = ? AND status IN ('trialing', 'active', 'past_due') AND current_period_end <= ?").bind(now.toISOString(), nextEnd, now.toISOString(), row.id, now.toISOString()),
          this.db.prepare(`INSERT INTO saas_subscription_events (id, subscription_id, tenant_id, workspace_id, event_type, before_json, after_json, created_at)
            SELECT ?, ?, ?, ?, 'free_renewed', ?, ?, ? WHERE EXISTS (SELECT 1 FROM workspace_subscriptions WHERE id = ? AND current_period_start = ? AND current_period_end = ? AND updated_at = ?)
              AND NOT EXISTS (SELECT 1 FROM saas_subscription_events WHERE subscription_id = ? AND event_type = 'free_renewed' AND created_at = ?)`)
            .bind(crypto.randomUUID(), row.id, row.tenant_id, row.workspace_id, JSON.stringify(row), JSON.stringify({ currentPeriodEnd: nextEnd }), now.toISOString(), row.id, now.toISOString(), nextEnd, now.toISOString(), row.id, now.toISOString()),
        ]);
        if ((renewed[0]?.meta?.changes ?? 0) === 1 && (renewed[1]?.meta?.changes ?? 0) === 1) result.renewed += 1;
      } else {
        const status = row.cancel_at_period_end ? "cancelled" : "expired";
        if (!this.db.batch) throw new Error("ATOMIC_SUBSCRIPTION_EXPIRY_BATCH_UNAVAILABLE");
        const nextFreeEnd = endOfPeriod("monthly", now);
        const expired = await this.db.batch([
          this.db.prepare("UPDATE workspace_subscriptions SET status = ?, updated_at = ? WHERE id = ? AND status IN ('trialing', 'active', 'past_due') AND current_period_end <= ?").bind(status, now.toISOString(), row.id, now.toISOString()),
          this.db.prepare(`INSERT INTO saas_subscription_events (id, subscription_id, tenant_id, workspace_id, event_type, before_json, after_json, created_at)
            SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM workspace_subscriptions WHERE id = ? AND status = ? AND updated_at = ?)
              AND NOT EXISTS (SELECT 1 FROM saas_subscription_events WHERE subscription_id = ? AND event_type = ? AND created_at = ?)`)
            .bind(crypto.randomUUID(), row.id, row.tenant_id, row.workspace_id, status, JSON.stringify(row), JSON.stringify({ status }), now.toISOString(), row.id, status, now.toISOString(), row.id, status, now.toISOString()),
          this.db.prepare(`INSERT OR IGNORE INTO workspace_subscriptions (id, tenant_id, workspace_id, plan_id, status, current_period_start, current_period_end, cancel_at_period_end, read_only_after_expiry, created_at, updated_at)
            SELECT ?, ?, ?, p.id, 'active', ?, ?, 0, 1, ?, ? FROM saas_subscription_plans p
            WHERE p.code = 'free' AND p.is_active = 1
              AND EXISTS (SELECT 1 FROM workspace_subscriptions WHERE id = ? AND status = ? AND updated_at = ?)
              AND NOT EXISTS (SELECT 1 FROM workspace_subscriptions WHERE tenant_id = ? AND workspace_id = ? AND status IN ('trialing', 'active', 'past_due', 'frozen'))`)
            .bind(crypto.randomUUID(), row.tenant_id, row.workspace_id, now.toISOString(), nextFreeEnd, now.toISOString(), now.toISOString(), row.id, status, now.toISOString(), row.tenant_id, row.workspace_id),
          productionAuditStatement(this.db, { tenantId: row.tenant_id, workspaceId: row.workspace_id, action: row.cancel_at_period_end ? 'subscription.cancelled' : 'subscription.expired', entityType: 'workspace_subscription', entityId: row.id, before: { status: row.code, currentPeriodEnd: row.current_period_end }, after: { status }, createdAt: now.toISOString() }, "EXISTS (SELECT 1 FROM workspace_subscriptions WHERE id = ? AND status = ? AND updated_at = ?)", row.id, status, now.toISOString()),
        ]);
        if ((expired[0]?.meta?.changes ?? 0) === 1 && (expired[1]?.meta?.changes ?? 0) === 1) result.expired += 1;
      }
    }
    return result;
  }

  async assertEntitlementAvailable(scope: Scope, key: EntitlementKey, amount = 1, now = new Date()): Promise<{ allowed: true; limit: number | null; used: number }> {
    if (!Number.isSafeInteger(amount) || amount <= 0) throw new BusinessValidationError("INVALID_ENTITLEMENT_USAGE", "权益用量参数必须是正整数");
    const subscription = await this.ensureFreeSubscription(scope, now);
    this.assertNotFrozen(subscription);
    const entitlement = await this.db.prepare("SELECT limit_value, enabled FROM saas_plan_entitlements WHERE plan_id = ? AND entitlement_key = ? LIMIT 1").bind(subscription.plan_id, key).first<{ limit_value: number | null; enabled: number }>();
    if (!entitlement?.enabled) throw new BusinessValidationError("ENTITLEMENT_DISABLED", "当前订阅未启用该功能");
    const period = entitlementPeriod(key, now);
    const row = await this.db.prepare("SELECT used_value FROM workspace_subscription_usage WHERE tenant_id = ? AND workspace_id = ? AND period_key = ? AND entitlement_key = ?").bind(scope.tenantId, scope.workspaceId, period, key).first<{ used_value: number }>();
    const used = row?.used_value ?? 0;
    if (entitlement.limit_value !== null && used + amount > entitlement.limit_value) throw new BusinessValidationError("ENTITLEMENT_LIMIT_REACHED", `已达到 ${key} 的订阅额度`);
    return { allowed: true, limit: entitlement.limit_value, used };
  }

  async recordEntitlementUsage(scope: Scope, key: EntitlementKey, eventKey: string, amount = 1, now = new Date()): Promise<{ allowed: true; limit: number | null; used: number }> {
    if (!eventKey.trim()) throw new BusinessValidationError("INVALID_ENTITLEMENT_EVENT", "权益用量事件标识不能为空");
    if (!Number.isSafeInteger(amount) || amount <= 0) throw new BusinessValidationError("INVALID_ENTITLEMENT_USAGE", "权益用量必须是正整数");
    const subscription = await this.ensureFreeSubscription(scope, now);
    this.assertNotFrozen(subscription);
    const entitlement = await this.db.prepare("SELECT limit_value, enabled FROM saas_plan_entitlements WHERE plan_id = ? AND entitlement_key = ? LIMIT 1").bind(subscription.plan_id, key).first<{ limit_value: number | null; enabled: number }>();
    if (!entitlement?.enabled) throw new BusinessValidationError("ENTITLEMENT_DISABLED", "当前订阅未启用该功能");
    if (entitlement.limit_value === null) return { allowed: true, limit: null, used: 0 };
    const period = entitlementPeriod(key, now); const eventId = crypto.randomUUID(); const timestamp = now.toISOString();
    const inserted = await this.db.prepare("INSERT OR IGNORE INTO workspace_subscription_usage_events (id, tenant_id, workspace_id, event_key, period_key, entitlement_key, amount, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(eventId, scope.tenantId, scope.workspaceId, eventKey, period, key, amount, timestamp).run();
    if ((inserted.meta?.changes ?? 0) === 0) {
      const existing = await this.db.prepare("SELECT used_value FROM workspace_subscription_usage WHERE tenant_id = ? AND workspace_id = ? AND period_key = ? AND entitlement_key = ?").bind(scope.tenantId, scope.workspaceId, period, key).first<{ used_value: number }>();
      return { allowed: true, limit: entitlement.limit_value, used: existing?.used_value ?? 0 };
    }
    await this.db.prepare("INSERT OR IGNORE INTO workspace_subscription_usage (tenant_id, workspace_id, period_key, entitlement_key, used_value, updated_at) VALUES (?, ?, ?, ?, 0, ?)").bind(scope.tenantId, scope.workspaceId, period, key, timestamp).run();
    const updated = await this.db.prepare("UPDATE workspace_subscription_usage SET used_value = used_value + ?, updated_at = ? WHERE tenant_id = ? AND workspace_id = ? AND period_key = ? AND entitlement_key = ? AND used_value + ? <= ?").bind(amount, timestamp, scope.tenantId, scope.workspaceId, period, key, amount, entitlement.limit_value).run();
    if ((updated.meta?.changes ?? 0) !== 1) {
      await this.db.prepare("DELETE FROM workspace_subscription_usage_events WHERE tenant_id = ? AND workspace_id = ? AND event_key = ?").bind(scope.tenantId, scope.workspaceId, eventKey).run();
      throw new BusinessValidationError("ENTITLEMENT_LIMIT_REACHED", `已达到 ${key} 的订阅额度`);
    }
    const used = await this.db.prepare("SELECT used_value FROM workspace_subscription_usage WHERE tenant_id = ? AND workspace_id = ? AND period_key = ? AND entitlement_key = ?").bind(scope.tenantId, scope.workspaceId, period, key).first<{ used_value: number }>();
    return { allowed: true, limit: entitlement.limit_value, used: used?.used_value ?? amount };
  }

  async assertResourceLimit(scope: Scope, key: EntitlementKey, currentCount: number, now = new Date()): Promise<void> {
    if (!Number.isSafeInteger(currentCount) || currentCount < 0) throw new BusinessValidationError("INVALID_RESOURCE_USAGE", "资源用量参数不合法");
    const subscription = await this.ensureFreeSubscription(scope, now);
    this.assertNotFrozen(subscription);
    const entitlement = await this.db.prepare("SELECT limit_value, enabled FROM saas_plan_entitlements WHERE plan_id = ? AND entitlement_key = ? LIMIT 1").bind(subscription.plan_id, key).first<{ limit_value: number | null; enabled: number }>();
    if (!entitlement?.enabled) throw new BusinessValidationError("ENTITLEMENT_DISABLED", "当前订阅未启用该功能");
    if (entitlement.limit_value !== null && currentCount >= entitlement.limit_value) throw new BusinessValidationError("ENTITLEMENT_LIMIT_REACHED", `已达到 ${key} 的订阅额度`);
  }

  async resourceLimit(scope: Scope, key: EntitlementKey, now = new Date()): Promise<number | null> {
    const subscription = await this.ensureFreeSubscription(scope, now);
    this.assertNotFrozen(subscription);
    const entitlement = await this.db.prepare("SELECT limit_value, enabled FROM saas_plan_entitlements WHERE plan_id = ? AND entitlement_key = ? LIMIT 1").bind(subscription.plan_id, key).first<{ limit_value: number | null; enabled: number }>();
    if (!entitlement?.enabled) throw new BusinessValidationError("ENTITLEMENT_DISABLED", "当前订阅未启用该功能");
    return entitlement.limit_value;
  }
}
