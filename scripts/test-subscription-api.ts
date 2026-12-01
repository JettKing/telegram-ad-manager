import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { D1Like } from "@tg-ad-manager/telegram";
import { app } from "../apps/api/src/app.js";
import { issueProductionPlatformSession } from "../apps/api/src/production-identity.js";
import { ProductionSubscriptionRepository } from "../apps/api/src/production-subscription.js";
import { issuePlatformAdminSession, readPlatformAdminSession } from "../apps/api/src/platform-admin-auth.js";
import type { ProvisionedIdentity } from "../apps/api/src/identity.js";

type SqliteStatement = ReturnType<DatabaseSync["prepare"]>;
class SqliteStatementAdapter {
  private values: unknown[] = [];
  private readonly statement: SqliteStatement;
  constructor(private readonly database: DatabaseSync, sql: string) { this.statement = database.prepare(sql); }
  bind(...values: unknown[]) { this.values = values; return this; }
  first<T>() { return (this.statement.get as (...args: unknown[]) => T | undefined).apply(this.statement, this.values) ?? null; }
  all<T>() { return { results: (this.statement.all as (...args: unknown[]) => T[]).apply(this.statement, this.values) }; }
  run() { return { meta: { changes: Number((this.statement.run as (...args: unknown[]) => { changes: number }).apply(this.statement, this.values).changes) } }; }
}
class SqliteD1Adapter {
  constructor(readonly database: DatabaseSync) {}
  prepare(sql: string) { return new SqliteStatementAdapter(this.database, sql); }
  async batch(statements: SqliteStatementAdapter[]) {
    this.database.exec("BEGIN IMMEDIATE");
    try { const results = statements.map((statement) => statement.run()); this.database.exec("COMMIT"); return results; }
    catch (error) { this.database.exec("ROLLBACK"); throw error; }
  }
}

const SECRET = "subscription-api-integration-secret";
const BOT_TOKEN = "test-platform-admin-bot-token";
const NOW = new Date().toISOString();
const ACTIVE_PERIOD_END = new Date(Date.parse(NOW) + 3650 * 24 * 60 * 60 * 1000).toISOString();
const OWNER: ProvisionedIdentity = { userId: "owner-1", telegramUserId: "111", displayName: "Owner", tenantId: "tenant-1", tenantName: "Tenant", workspaceId: "workspace-1", workspaceName: "Workspace", role: "owner" };
const MEMBER: ProvisionedIdentity = { userId: "member-1", telegramUserId: "222", displayName: "Member", tenantId: "tenant-2", tenantName: "Tenant Two", workspaceId: "workspace-2", workspaceName: "Workspace Two", role: "owner" };

function setup() {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = OFF");
  for (const file of ["0020_workspace_subscriptions.sql", "0021_saas_financial_ledger.sql", "0022_workspace_member_invitations.sql", "0023_saas_ledger_adjustments.sql", "0024_platform_admin_sessions.sql", "0025_payment_proof_rate_limits.sql", "0026_saas_crypto_usdt_tron.sql"]) {
    database.exec(readFileSync(resolve(process.cwd(), `apps/api/production-migrations/active/${file}`), "utf8"));
  }
  database.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, telegram_user_id TEXT UNIQUE NOT NULL, telegram_username TEXT, display_name TEXT NOT NULL, is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE tenants (id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE workspaces (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT NOT NULL, slug TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE tenant_members (tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (tenant_id, user_id));
    CREATE TABLE workspace_members (tenant_id TEXT NOT NULL, workspace_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (tenant_id, workspace_id, user_id));
    CREATE TABLE user_sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, tenant_id TEXT NOT NULL, token_hash TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT, created_at TEXT NOT NULL, last_seen_at TEXT NOT NULL);
    CREATE TABLE telegram_init_data_replays (replay_key TEXT PRIMARY KEY, telegram_user_id TEXT NOT NULL, auth_date INTEGER NOT NULL, expires_at INTEGER NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE audit_logs (id TEXT PRIMARY KEY, tenant_id TEXT, workspace_id TEXT, actor_user_id TEXT, actor_type TEXT NOT NULL, action TEXT NOT NULL, object_type TEXT NOT NULL, object_id TEXT, before_summary TEXT, after_summary TEXT, source TEXT, result TEXT NOT NULL, created_at TEXT NOT NULL);
    INSERT INTO users VALUES ('owner-1', '111', NULL, 'Owner', 1, '${NOW}', '${NOW}'), ('member-1', '222', NULL, 'Member', 1, '${NOW}', '${NOW}');
    INSERT INTO tenants VALUES ('tenant-1', 'Tenant', 'tenant-one', 'active', '${NOW}', '${NOW}'), ('tenant-2', 'Tenant Two', 'tenant-two', 'active', '${NOW}', '${NOW}');
    INSERT INTO workspaces VALUES ('workspace-1', 'tenant-1', 'Workspace', 'workspace-one', 'active', '${NOW}', '${NOW}'), ('workspace-2', 'tenant-2', 'Workspace Two', 'workspace-two', 'active', '${NOW}', '${NOW}');
    INSERT INTO tenant_members VALUES ('tenant-1', 'owner-1', 'owner', 'active', '${NOW}', '${NOW}'), ('tenant-2', 'member-1', 'owner', 'active', '${NOW}', '${NOW}');
    INSERT INTO workspace_members VALUES ('tenant-1', 'workspace-1', 'owner-1', 'owner', 'active', '${NOW}', '${NOW}'), ('tenant-2', 'workspace-2', 'member-1', 'owner', 'active', '${NOW}', '${NOW}');
    INSERT INTO workspace_subscriptions (id, tenant_id, workspace_id, plan_id, status, current_period_start, current_period_end, created_at, updated_at)
      VALUES ('subscription-1', 'tenant-1', 'workspace-1', 'saas-pro-v1', 'active', '${NOW}', '${ACTIVE_PERIOD_END}', '${NOW}', '${NOW}'),
             ('subscription-2', 'tenant-2', 'workspace-2', 'saas-free-v1', 'active', '${NOW}', '${ACTIVE_PERIOD_END}', '${NOW}', '${NOW}');
    INSERT INTO saas_financial_ledger_entries (id, tenant_id, workspace_id, subscription_id, entry_type, direction, amount_minor, currency, status, reason, occurred_at, created_at)
      VALUES ('charge-1', 'tenant-1', 'workspace-1', 'subscription-1', 'subscription_charge', 'credit', 1200, 'USD', 'posted', 'fixture_charge', '${NOW}', '${NOW}');
  `);
  const d1 = new SqliteD1Adapter(database);
  const proofObjects = new Map<string, { body: ArrayBuffer; contentType: string }>();
  const r2 = {
    async put(key: string, value: ReadableStream | ArrayBuffer | ArrayBufferView | Blob | string, options?: { httpMetadata?: { contentType?: string } }) {
      proofObjects.set(key, { body: await new Response(value as BodyInit).arrayBuffer(), contentType: options?.httpMetadata?.contentType ?? "application/octet-stream" });
    },
    async get(key: string) {
      const object = proofObjects.get(key);
      return object ? { body: new Blob([object.body]).stream(), httpMetadata: { contentType: object.contentType } } : null;
    },
    async delete(key: string) { proofObjects.delete(key); },
  };
  return {
    database,
    proofObjects,
    db: d1 as unknown as D1Like,
    env: { DB: d1 as unknown as D1Like, SESSION_SECRET: SECRET, TELEGRAM_BOT_TOKEN: BOT_TOKEN, D1_SCHEMA_CONTRACT: "production-0026", PLATFORM_ADMIN_TELEGRAM_IDS: "111", R2_BUCKET: r2 },
  };
}
async function token(fixture: ReturnType<typeof setup>, identity: ProvisionedIdentity) {
  return (await issueProductionPlatformSession(fixture.db, identity, SECRET, 3600)).token;
}
async function responseData(response: Response) {
  return await response.json() as { ok: boolean; data?: any; error?: { code: string } };
}

function makeTelegramInitData(id: number, firstName: string, authDate = Math.floor(Date.now() / 1_000)) {
  const params = new URLSearchParams({
    auth_date: String(authDate),
    query_id: `AAEAA_${id}_${crypto.randomUUID()}`,
    user: JSON.stringify({ id, first_name: firstName }),
  });
  const dataCheckString = [...params.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([key, value]) => `${key}=${value}`).join("\n");
  const secretKey = createHmac("sha256", "WebAppData").update(BOT_TOKEN).digest();
  params.set("hash", createHmac("sha256", secretKey).update(dataCheckString).digest("hex"));
  return params.toString();
}

async function loginPlatformAdmin(fixture: ReturnType<typeof setup>, telegramUserId = 111, firstName = "Platform Admin", env = fixture.env) {
  const response = await app.request("/api/v1/admin/auth/telegram", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ initData: makeTelegramInitData(telegramUserId, firstName) }) }, env);
  return { response, body: await responseData(response) };
}

async function testProductionSubscriptionRoutes() {
  const f = setup();
  const ownerToken = await token(f, OWNER);
  const memberToken = await token(f, MEMBER);
  const { body: adminLogin } = await loginPlatformAdmin(f);
  assert.equal(adminLogin.ok, true);
  const adminHeaders = { Authorization: `Bearer ${adminLogin.data.session.token}`, "Content-Type": "application/json" };
  const ownerHeaders = { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" };
  const memberHeaders = { Authorization: `Bearer ${memberToken}`, "Content-Type": "application/json" };

  const unauthenticated = await app.request("/api/v1/subscription/plans", {}, f.env);
  assert.equal(unauthenticated.status, 401);
  const unauthenticatedCheckouts = await app.request("/api/v1/subscription/checkouts", {}, f.env);
  assert.equal(unauthenticatedCheckouts.status, 401);

  const plansResponse = await app.request("/api/v1/subscription/plans", { headers: ownerHeaders }, f.env);
  assert.equal(plansResponse.status, 200);
  const plans = (await responseData(plansResponse)).data?.plans as Array<{ code: string; prices: unknown[]; entitlements: unknown[] }>;
  assert.deepEqual(plans.map((plan) => plan.code), ["free", "pro", "business"]);
  assert.ok(plans.every((plan) => plan.prices.length > 0 && plan.entitlements.length > 0));

  const overviewResponse = await app.request("/api/v1/subscription", { headers: ownerHeaders }, f.env);
  assert.equal(overviewResponse.status, 200);
  const overview = (await responseData(overviewResponse)).data;
  assert.equal(overview.subscription.workspace_id, OWNER.workspaceId);
  assert.equal(overview.subscription.code, "pro");
  assert.equal(overview.entitlements.find((item: { entitlement_key: string }) => item.entitlement_key === "max_channels")?.limit_value, 10);

  const checkoutBody = JSON.stringify({ planCode: "business", billingPeriod: "monthly", idempotencyKey: "api-checkout-business-01" });
  const checkout = await app.request("/api/v1/subscription/checkout", { method: "POST", headers: ownerHeaders, body: checkoutBody }, f.env);
  assert.equal(checkout.status, 202);
  const checkoutData = (await responseData(checkout)).data;
  assert.equal(checkoutData.status, "pending");
  assert.equal(checkoutData.amountMinor, 3000);
  const ownCheckoutRequests = await app.request("/api/v1/subscription/checkouts", { headers: ownerHeaders }, f.env);
  assert.equal(ownCheckoutRequests.status, 200);
  const ownRequests = (await responseData(ownCheckoutRequests)).data?.requests as Array<{ requestId: string; status: string; hasProof: number; paymentReference: string | null }>;
  assert.equal(ownRequests.length, 1);
  assert.equal(ownRequests[0]?.requestId, checkoutData.requestId);
  assert.equal(ownRequests[0]?.status, "pending");
  assert.equal(ownRequests[0]?.hasProof, 0);
  const duplicate = await app.request("/api/v1/subscription/checkout", { method: "POST", headers: ownerHeaders, body: checkoutBody }, f.env);
  assert.equal(duplicate.status, 202);
  assert.equal((await responseData(duplicate)).data?.requestId, checkoutData.requestId);
  const invalidCheckout = await app.request("/api/v1/subscription/checkout", { method: "POST", headers: ownerHeaders, body: JSON.stringify({ planCode: "business", billingPeriod: "weekly", idempotencyKey: "bad" }) }, f.env);
  assert.equal(invalidCheckout.status, 400);
  assert.equal((await responseData(invalidCheckout)).error?.code, "INVALID_BILLING_PERIOD");

  const memberCheckout = await app.request("/api/v1/subscription/checkout", { method: "POST", headers: memberHeaders, body: JSON.stringify({ planCode: "pro", billingPeriod: "monthly", idempotencyKey: "api-checkout-pro-0001" }) }, f.env);
  assert.equal(memberCheckout.status, 202);
  const memberCheckoutId = (await responseData(memberCheckout)).data?.requestId as string;
  const proofForm = new FormData();
  proofForm.append("file", new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), "private receipt"], { type: "image/png" }), "receipt.png");
  proofForm.append("paymentReference", "BANK-TX-2026-001");
  const proofUpload = await app.request(`/api/v1/subscription/checkouts/${checkoutData.requestId}/proof`, { method: "POST", headers: { Authorization: `Bearer ${ownerToken}` }, body: proofForm }, f.env);
  assert.equal(proofUpload.status, 201);
  assert.equal((await responseData(proofUpload)).data?.hasProof, true);
  const beforeCrossScope = f.proofObjects.size;
  const crossScopeProof = new FormData();
  crossScopeProof.append("file", new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), "other tenant"], { type: "image/png" }), "other.png");
  const crossScopeUpload = await app.request(`/api/v1/subscription/checkouts/${checkoutData.requestId}/proof`, { method: "POST", headers: { Authorization: `Bearer ${memberToken}` }, body: crossScopeProof }, f.env);
  assert.equal(crossScopeUpload.status, 404);
  assert.equal(f.proofObjects.size, beforeCrossScope);
  const adminQueue = await app.request("/api/v1/admin/subscriptions/checkouts?status=pending&limit=10", { headers: adminHeaders }, f.env);
  assert.equal(adminQueue.status, 200);
  const pendingRequests = (await responseData(adminQueue)).data?.requests as Array<{ requestId: string; tenantId: string; workspaceId: string; planCode: string; requesterTelegramUserId: string; paymentReference: string | null; hasProof: number }>;
  assert.equal(pendingRequests.length, 2);
  const memberRequest = pendingRequests.find((request) => request.requestId === memberCheckoutId);
  assert.deepEqual({ tenantId: memberRequest?.tenantId, workspaceId: memberRequest?.workspaceId, planCode: memberRequest?.planCode, requesterTelegramUserId: memberRequest?.requesterTelegramUserId, hasProof: memberRequest?.hasProof }, { tenantId: MEMBER.tenantId, workspaceId: MEMBER.workspaceId, planCode: "pro", requesterTelegramUserId: MEMBER.telegramUserId, hasProof: 0 });
  const proofedRequest = pendingRequests.find((request) => request.requestId === checkoutData.requestId) as typeof pendingRequests[number] & { paymentReference: string | null };
  assert.equal(proofedRequest.hasProof, 1);
  assert.equal(proofedRequest.paymentReference, "BANK-TX-2026-001");
  const ownerPreview = await app.request(`/api/v1/admin/subscriptions/checkouts/${checkoutData.requestId}/proof`, { headers: ownerHeaders }, f.env);
  assert.equal(ownerPreview.status, 401);
  const adminPreview = await app.request(`/api/v1/admin/subscriptions/checkouts/${checkoutData.requestId}/proof`, { headers: adminHeaders }, f.env);
  assert.equal(adminPreview.status, 200);
  assert.equal(adminPreview.headers.get("cache-control"), "private, no-store");
  assert.equal(adminPreview.headers.get("content-type"), "image/png");
  assert.ok((await adminPreview.text()).includes("private receipt"));
  const invalidQueueStatus = await app.request("/api/v1/admin/subscriptions/checkouts?status=paid", { headers: adminHeaders }, f.env);
  assert.equal(invalidQueueStatus.status, 400);
  assert.equal((await responseData(invalidQueueStatus)).error?.code, "INVALID_CHECKOUT_QUEUE_STATUS");
  const ownerRequestsAfterMemberCheckout = (await responseData(await app.request("/api/v1/subscription/checkouts", { headers: ownerHeaders }, f.env))).data?.requests as Array<{ requestId: string }>;
  assert.ok(!ownerRequestsAfterMemberCheckout.some((request) => request.requestId === memberCheckoutId));
  const nonAdminReview = await app.request(`/api/v1/admin/subscriptions/${memberCheckoutId}/review`, { method: "POST", headers: memberHeaders, body: JSON.stringify({ decision: "rejected", note: "not admin" }) }, f.env);
  assert.equal(nonAdminReview.status, 401);
  assert.equal((await responseData(nonAdminReview)).error?.code, "PLATFORM_ADMIN_SESSION_UNAUTHORIZED");
  const nonAdminLogin = await loginPlatformAdmin(f, 222, "Non-admin", { ...f.env, PLATFORM_ADMIN_TELEGRAM_IDS: "111" });
  assert.equal(nonAdminLogin.response.status, 403);
  assert.equal(nonAdminLogin.body.error?.code, "PLATFORM_ADMIN_REQUIRED");

  const review = await app.request(`/api/v1/admin/subscriptions/${checkoutData.requestId}/review`, { method: "POST", headers: adminHeaders, body: JSON.stringify({ decision: "approved", note: "payment verified" }) }, f.env);
  assert.equal(review.status, 200);
  const reviewData = (await responseData(review)).data;
  assert.equal(reviewData.status, "approved");
  assert.ok(reviewData.subscriptionId);
  const secondReview = await app.request(`/api/v1/admin/subscriptions/${checkoutData.requestId}/review`, { method: "POST", headers: adminHeaders, body: JSON.stringify({ decision: "approved" }) }, f.env);
  assert.equal(secondReview.status, 409);
  const existingProofCount = f.proofObjects.size;
  const lateProof = new FormData();
  lateProof.append("file", new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), "late upload"], { type: "image/png" }), "late.png");
  const lateProofUpload = await app.request(`/api/v1/subscription/checkouts/${checkoutData.requestId}/proof`, { method: "POST", headers: { Authorization: `Bearer ${ownerToken}` }, body: lateProof }, f.env);
  assert.equal(lateProofUpload.status, 409);
  assert.equal(f.proofObjects.size, existingProofCount);

  const afterApproval = await app.request("/api/v1/subscription", { headers: ownerHeaders }, f.env);
  assert.equal((await responseData(afterApproval)).data?.subscription.code, "business");
  const cancel = await app.request("/api/v1/subscription/cancel", { method: "POST", headers: ownerHeaders }, f.env);
  assert.equal(cancel.status, 200);
  assert.equal((await responseData(cancel)).data?.cancelled, true);
  const duplicateCancel = await app.request("/api/v1/subscription/cancel", { method: "POST", headers: ownerHeaders }, f.env);
  assert.equal(duplicateCancel.status, 200);

  const history = await app.request("/api/v1/subscription/history?limit=2", { headers: ownerHeaders }, f.env);
  assert.equal(history.status, 200);
  const events = (await responseData(history)).data?.events as Array<{ event_type: string }>;
  assert.equal(events.length, 2);
  assert.ok(events.some((event) => event.event_type === "checkout_approved"));
  assert.ok(events.some((event) => event.event_type === "subscription.cancel_scheduled"));
  assert.equal((f.database.prepare("SELECT COUNT(*) AS count FROM saas_subscription_events WHERE tenant_id = ? AND workspace_id = ?").get(OWNER.tenantId, OWNER.workspaceId) as { count: number }).count, 1);
  assert.equal((f.database.prepare("SELECT COUNT(*) AS count FROM saas_subscription_events WHERE tenant_id = ? AND workspace_id = ?").get(MEMBER.tenantId, MEMBER.workspaceId) as { count: number }).count, 0);

  const rejectedReview = await app.request(`/api/v1/admin/subscriptions/${memberCheckoutId}/review`, { method: "POST", headers: adminHeaders, body: JSON.stringify({ decision: "rejected", note: "proof missing" }) }, f.env);
  assert.equal(rejectedReview.status, 200);
  assert.equal((await responseData(rejectedReview)).data?.status, "rejected");
  const noPendingAfterReview = await app.request("/api/v1/admin/subscriptions/checkouts?status=pending", { headers: adminHeaders }, f.env);
  assert.equal((await responseData(noPendingAfterReview)).data?.requests.length, 0);
  const allReviewed = await app.request("/api/v1/admin/subscriptions/checkouts?status=all", { headers: adminHeaders }, f.env);
  const allReviewedRequests = (await responseData(allReviewed)).data?.requests as Array<{ requestId: string; status: string; reviewNote: string | null }>;
  assert.deepEqual(allReviewedRequests.map((request) => request.status).sort(), ["paid", "rejected"]);
  assert.equal(allReviewedRequests.find((request) => request.requestId === memberCheckoutId)?.reviewNote, "proof missing");
  const historyAfterRejection = await app.request("/api/v1/subscription/history?limit=10", { headers: memberHeaders }, f.env);
  const historyEventsAfterRejection = (await responseData(historyAfterRejection)).data?.events as Array<{ event_type: string }>;
  assert.ok(historyEventsAfterRejection.some((event) => event.event_type === "subscription.checkout_rejected"));
  const badReview = await app.request(`/api/v1/admin/subscriptions/${memberCheckoutId}/review`, { method: "POST", headers: adminHeaders, body: JSON.stringify({ decision: "maybe" }) }, f.env);
  assert.equal(badReview.status, 400);

  const auditCount = (f.database.prepare("SELECT COUNT(*) AS count FROM saas_platform_audit_events").get() as { count: number }).count;
  assert.equal(auditCount, 4);
  assert.equal((f.database.prepare("SELECT COUNT(*) AS count FROM saas_platform_audit_events WHERE action = 'subscription.checkout_proof_uploaded' AND actor_user_id = ?").get(OWNER.userId) as { count: number }).count, 1);
  f.database.close();
}


async function testCheckoutProofAuditFailureCompensation() {
  const f = setup();
  const ownerToken = await token(f, OWNER);
  const ownerHeaders = { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" };
  const checkout = await app.request("/api/v1/subscription/checkout", { method: "POST", headers: ownerHeaders, body: JSON.stringify({ planCode: "business", billingPeriod: "monthly", idempotencyKey: "proof-audit-failure-01" }) }, f.env);
  const requestId = (await responseData(checkout)).data?.requestId as string;
  f.database.exec(`CREATE TRIGGER fail_saas_proof_audit BEFORE INSERT ON saas_platform_audit_events
    WHEN NEW.action = 'subscription.checkout_proof_uploaded' BEGIN SELECT RAISE(ABORT, 'simulated audit failure'); END;`);
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), "must be compensated"], { type: "image/png" }), "receipt.png");
  const response = await app.request(`/api/v1/subscription/checkouts/${requestId}/proof`, { method: "POST", headers: { Authorization: `Bearer ${ownerToken}` }, body: form }, f.env);
  assert.equal(response.status, 503);
  assert.equal(f.proofObjects.size, 0);
  const row = f.database.prepare("SELECT proof_object_key FROM saas_checkout_requests WHERE id = ?").get(requestId) as { proof_object_key: string | null };
  assert.equal(row.proof_object_key, null);
  f.database.close();
}


async function testIndependentPlatformAdminAuthentication() {
  const f = setup();
  const env = { ...f.env, PLATFORM_ADMIN_TELEGRAM_IDS: "111,333" };
  const beforeUsers = (f.database.prepare("SELECT COUNT(*) AS count FROM users").get() as { count: number }).count;
  const alteredInitData = new URLSearchParams(makeTelegramInitData(333, "Standalone Admin"));
  alteredInitData.set("query_id", "tampered-query-id");
  const invalidSignature = await app.request("/api/v1/admin/auth/telegram", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ initData: alteredInitData.toString() }) }, env);
  assert.equal(invalidSignature.status, 401);
  assert.equal((await responseData(invalidSignature)).error?.code, "TELEGRAM_INVALID_SIGNATURE");
  const expiredInitData = makeTelegramInitData(333, "Standalone Admin", Math.floor(Date.now() / 1_000) - 3_601);
  const expiredLogin = await app.request("/api/v1/admin/auth/telegram", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ initData: expiredInitData }) }, env);
  assert.equal(expiredLogin.status, 401);
  assert.equal((await responseData(expiredLogin)).error?.code, "TELEGRAM_EXPIRED");
  const login = await loginPlatformAdmin(f, 333, "Standalone Admin", env);
  assert.equal(login.response.status, 200);
  assert.equal(login.body.data.admin.telegramUserId, "333");
  assert.equal(login.body.data.admin.displayName, "Standalone Admin");
  const tokenValue = login.body.data.session.token as string;
  const storedSession = f.database.prepare("SELECT token_hash FROM platform_admin_sessions WHERE telegram_user_id = '333' AND revoked_at IS NULL").get() as { token_hash: string };
  assert.equal(storedSession.token_hash.length, 64);
  assert.notEqual(storedSession.token_hash, tokenValue);
  const shortSession = await issuePlatformAdminSession(f.db, "333", "Short session", 1);
  assert.equal(await readPlatformAdminSession(f.db, shortSession.token, env.PLATFORM_ADMIN_TELEGRAM_IDS, new Date(Date.now() + 2_000)), null);
  const replayInitData = makeTelegramInitData(333, "Standalone Admin");
  const replayRequest = () => app.request("/api/v1/admin/auth/telegram", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ initData: replayInitData }) }, env);
  assert.equal((await replayRequest()).status, 200);
  const replay = await replayRequest();
  assert.equal(replay.status, 401);
  assert.equal((await responseData(replay)).error?.code, "TELEGRAM_REPLAY");
  const headers = { Authorization: `Bearer ${tokenValue}` };
  assert.equal((await app.request("/api/v1/admin/auth/me", { headers }, env)).status, 200);
  assert.equal((await app.request("/api/v1/admin/platform/overview", { headers }, env)).status, 200);
  assert.equal((f.database.prepare("SELECT COUNT(*) AS count FROM users").get() as { count: number }).count, beforeUsers);
  const workspaceOnly = await token(f, OWNER);
  assert.equal((await app.request("/api/v1/admin/platform/overview", { headers: { Authorization: `Bearer ${workspaceOnly}` } }, env)).status, 401);
  const loggedOut = await app.request("/api/v1/admin/auth/logout", { method: "POST", headers }, env);
  assert.equal(loggedOut.status, 200);
  assert.equal((await app.request("/api/v1/admin/auth/me", { headers }, env)).status, 401);
  assert.equal((f.database.prepare("SELECT revoked_at FROM platform_admin_sessions WHERE telegram_user_id = '333'").get() as { revoked_at: string | null }).revoked_at !== null, true);
  const removedFromAllowlist = await app.request("/api/v1/admin/auth/me", { headers }, { ...env, PLATFORM_ADMIN_TELEGRAM_IDS: "111" });
  assert.equal(removedFromAllowlist.status, 401);
  const noWorkspaceSecret = await loginPlatformAdmin(f, 333, "Standalone Admin", { ...env, SESSION_SECRET: undefined });
  assert.equal(noWorkspaceSecret.response.status, 200);
  f.database.close();
}

async function testPlatformAdminApi() {
  const f = setup();
  const ownerToken = await token(f, OWNER);
  const memberToken = await token(f, MEMBER);
  const { body: adminLogin } = await loginPlatformAdmin(f);
  assert.equal(adminLogin.ok, true);
  const headers = { Authorization: `Bearer ${adminLogin.data.session.token}`, "Content-Type": "application/json" };
  const memberHeaders = { Authorization: `Bearer ${memberToken}`, "Content-Type": "application/json" };

  const protectedEndpoints: Array<{ path: string; method: "GET" | "PATCH"; body?: string }> = [
    { path: "/api/v1/admin/platform/overview", method: "GET" },
    { path: "/api/v1/admin/subscriptions/checkouts", method: "GET" },
    { path: "/api/v1/admin/platform/users", method: "GET" },
    { path: "/api/v1/admin/platform/workspaces", method: "GET" },
    { path: "/api/v1/admin/platform/audit", method: "GET" },
    { path: `/api/v1/admin/platform/users/${MEMBER.userId}/status`, method: "PATCH", body: JSON.stringify({ status: "suspended" }) },
  ];
  for (const endpoint of protectedEndpoints) {
    const unauthenticated = await app.request(endpoint.path, { method: endpoint.method, headers: { "Content-Type": "application/json" }, ...(endpoint.body ? { body: endpoint.body } : {}) }, f.env);
    assert.equal(unauthenticated.status, 401, `unauthenticated ${endpoint.method} ${endpoint.path}`);
    const denied = await app.request(endpoint.path, { method: endpoint.method, headers: memberHeaders, ...(endpoint.body ? { body: endpoint.body } : {}) }, f.env);
    assert.equal(denied.status, 401, `workspace-only session ${endpoint.method} ${endpoint.path}`);
    assert.equal((await responseData(denied)).error?.code, "PLATFORM_ADMIN_SESSION_UNAUTHORIZED");
  }
  const noAllowlist = await app.request("/api/v1/admin/platform/overview", { headers }, { ...f.env, PLATFORM_ADMIN_TELEGRAM_IDS: "" });
  assert.equal(noAllowlist.status, 503);
  assert.equal((await responseData(noAllowlist)).error?.code, "PLATFORM_ADMIN_NOT_CONFIGURED");
  const noSchemaContract = await app.request("/api/v1/admin/platform/overview", { headers }, { ...f.env, D1_SCHEMA_CONTRACT: undefined });
  assert.equal(noSchemaContract.status, 503);
  assert.equal((await responseData(noSchemaContract)).error?.code, "PLATFORM_ADMIN_SESSION_NOT_CONFIGURED");

  const overviewResponse = await app.request("/api/v1/admin/platform/overview", { headers }, f.env);
  assert.equal(overviewResponse.status, 200);
  const overview = (await responseData(overviewResponse)).data;
  assert.deepEqual({ totalUsers: overview.totalUsers, activeUsers: overview.activeUsers, totalTenants: overview.totalTenants, totalWorkspaces: overview.totalWorkspaces, activeWorkspaces: overview.activeWorkspaces }, { totalUsers: 2, activeUsers: 2, totalTenants: 2, totalWorkspaces: 2, activeWorkspaces: 2 });
  assert.deepEqual(overview.activeSubscriptionsByPlan.map((row: { planCode: string }) => row.planCode), ["free", "pro"]);

  const usersResponse = await app.request("/api/v1/admin/platform/users?q=Owner&limit=10", { headers }, f.env);
  assert.equal(usersResponse.status, 200);
  const users = (await responseData(usersResponse)).data?.users as Array<{ id: string; displayName: string; status: string }>;
  assert.deepEqual(users.map((user) => ({ id: user.id, displayName: user.displayName, status: user.status })), [{ id: OWNER.userId, displayName: "Owner", status: "active" }]);

  const workspacesResponse = await app.request("/api/v1/admin/platform/workspaces?q=Workspace%20Two", { headers }, f.env);
  assert.equal(workspacesResponse.status, 200);
  const workspaces = (await responseData(workspacesResponse)).data?.workspaces as Array<{ workspaceId: string; tenantId: string; planCode: string | null; memberCount: number }>;
  assert.equal(workspaces.length, 1);
  assert.deepEqual({ workspaceId: workspaces[0]?.workspaceId, tenantId: workspaces[0]?.tenantId, planCode: workspaces[0]?.planCode, memberCount: workspaces[0]?.memberCount }, { workspaceId: MEMBER.workspaceId, tenantId: MEMBER.tenantId, planCode: "free", memberCount: 1 });

  const selfSuspend = await app.request(`/api/v1/admin/platform/users/${OWNER.userId}/status`, { method: "PATCH", headers, body: JSON.stringify({ status: "suspended" }) }, f.env);
  assert.equal(selfSuspend.status, 400);
  assert.equal((await responseData(selfSuspend)).error?.code, "PLATFORM_ADMIN_SELF_SUSPEND_FORBIDDEN");
  const invalidStatus = await app.request(`/api/v1/admin/platform/users/${MEMBER.userId}/status`, { method: "PATCH", headers, body: JSON.stringify({ status: "disabled" }) }, f.env);
  assert.equal(invalidStatus.status, 400);
  assert.equal((await responseData(invalidStatus)).error?.code, "INVALID_PLATFORM_USER_STATUS");

  const suspend = await app.request(`/api/v1/admin/platform/users/${MEMBER.userId}/status`, { method: "PATCH", headers, body: JSON.stringify({ status: "suspended" }) }, f.env);
  assert.equal(suspend.status, 200);
  assert.deepEqual((await responseData(suspend)).data, { updated: true, before: "active", after: "suspended" });
  const revokedAt = (f.database.prepare("SELECT revoked_at FROM user_sessions WHERE user_id = ?").get(MEMBER.userId) as { revoked_at: string }).revoked_at;
  assert.ok(revokedAt);
  const inactiveSession = await app.request("/api/v1/auth/me", { headers: memberHeaders }, f.env);
  assert.equal(inactiveSession.status, 401);
  const duplicateSuspend = await app.request(`/api/v1/admin/platform/users/${MEMBER.userId}/status`, { method: "PATCH", headers, body: JSON.stringify({ status: "suspended" }) }, f.env);
  assert.equal((await responseData(duplicateSuspend)).data?.updated, false);

  const restore = await app.request(`/api/v1/admin/platform/users/${MEMBER.userId}/status`, { method: "PATCH", headers, body: JSON.stringify({ status: "active" }) }, f.env);
  assert.equal(restore.status, 200);
  assert.deepEqual((await responseData(restore)).data, { updated: true, before: "suspended", after: "active" });
  const freshMemberToken = await token(f, MEMBER);
  const restoredSession = await app.request("/api/v1/auth/me", { headers: { Authorization: `Bearer ${freshMemberToken}` } }, f.env);
  assert.equal(restoredSession.status, 200);

  const auditResponse = await app.request("/api/v1/admin/platform/audit?limit=20", { headers }, f.env);
  assert.equal(auditResponse.status, 200);
  const audit = (await responseData(auditResponse)).data?.events as Array<{ action: string; entityType: string; entityId: string }>;
  assert.deepEqual(audit.map((event) => event.action).sort(), ["platform_user.restored", "platform_user.suspended"]);
  assert.ok(audit.every((event) => event.entityType === "platform_user" && event.entityId === MEMBER.userId));
  f.database.close();
}

async function testPlatformSubscriptionLifecycle() {
  const f = setup();
  const subscriptionRepository = new ProductionSubscriptionRepository(f.db);
  const scope = { tenantId: OWNER.tenantId, workspaceId: OWNER.workspaceId };
  const entitlementKey = "max_members" as const;
  const { body: login } = await loginPlatformAdmin(f);
  assert.equal(login.ok, true);
  const headers = { Authorization: `Bearer ${login.data.session.token}`, "Content-Type": "application/json" };
  const actionPath = "/api/v1/admin/subscriptions/subscription-1/lifecycle";
  const postAction = (body: Record<string, unknown>, env = f.env) => app.request(actionPath, { method: "POST", headers, body: JSON.stringify(body) }, env);

  assert.equal((await app.request("/api/v1/admin/subscriptions", {}, f.env)).status, 401);
  const workspaceSession = await token(f, OWNER);
  const workspaceDenied = await app.request(actionPath, { method: "POST", headers: { Authorization: `Bearer ${workspaceSession}`, "Content-Type": "application/json" }, body: JSON.stringify({ action: "pause", note: "workspace session" }) }, f.env);
  assert.equal(workspaceDenied.status, 401);
  const unauthenticatedAction = await app.request(actionPath, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "pause", note: "no session" }) }, f.env);
  assert.equal(unauthenticatedAction.status, 401);
  const invalidList = await app.request("/api/v1/admin/subscriptions?status=bad", { headers }, f.env);
  assert.equal(invalidList.status, 400);
  assert.equal((await responseData(invalidList)).error?.code, "INVALID_SUBSCRIPTION_QUEUE_STATUS");
  const list = await app.request("/api/v1/admin/subscriptions?status=current&limit=200", { headers }, f.env);
  assert.equal(list.status, 200);
  const subscriptions = (await responseData(list)).data?.subscriptions as Array<{ subscriptionId: string; planCode: string }>;
  assert.ok(subscriptions.some((subscription) => subscription.subscriptionId === "subscription-1" && subscription.planCode === "pro"));
  assert.ok((await subscriptionRepository.resourceLimit(scope, entitlementKey, new Date(NOW))) !== null);
  await subscriptionRepository.assertEntitlementAvailable(scope, entitlementKey, 1, new Date(NOW));
  await subscriptionRepository.assertResourceLimit(scope, entitlementKey, 0, new Date(NOW));

  const missingNote = await postAction({ action: "pause", note: "  " });
  assert.equal(missingNote.status, 400);
  const invalidDays = await postAction({ action: "extend", days: 0, note: "invalid" });
  assert.equal(invalidDays.status, 400);
  assert.equal((await responseData(invalidDays)).error?.code, "INVALID_SUBSCRIPTION_EXTENSION");
  const samePlan = await postAction({ action: "change_plan", planCode: "pro", note: "same plan" });
  assert.equal(samePlan.status, 400);
  assert.equal((await responseData(samePlan)).error?.code, "SUBSCRIPTION_PLAN_UNCHANGED");
  const badPlan = await postAction({ action: "change_plan", planCode: "unknown", note: "bad plan" });
  assert.equal((await responseData(badPlan)).error?.code, "PLAN_NOT_FOUND");

  const oldEnd = ACTIVE_PERIOD_END;
  const expectedExtendedEnd = new Date(Date.parse(ACTIVE_PERIOD_END) + 30 * 24 * 60 * 60 * 1000).toISOString();
  const extended = await postAction({ action: "extend", days: 30, note: "goodwill extension" });
  assert.equal(extended.status, 200);
  const extendedData = (await responseData(extended)).data;
  assert.equal(extendedData?.currentPeriodEnd, expectedExtendedEnd);
  assert.notEqual(extendedData?.currentPeriodEnd, oldEnd);
  const changedPlan = await postAction({ action: "change_plan", planCode: "business", note: "approved upgrade" });
  assert.equal(changedPlan.status, 200);
  assert.equal((await responseData(changedPlan)).data?.planCode, "business");
  const pause = await postAction({ action: "pause", note: "billing review" });
  assert.equal(pause.status, 200);
  assert.equal((await responseData(pause)).data?.status, "frozen");
  const pausedOrder = await app.request("/api/v1/orders", { method: "POST", headers: { Authorization: `Bearer ${await token(f, OWNER)}`, "Content-Type": "application/json" }, body: JSON.stringify({ customerId: "customer-1", channelId: "channel-1", packageId: "package-1", content: { text: "must be blocked while frozen" } }) }, f.env);
  assert.equal((await responseData(pausedOrder)).error?.code, "SUBSCRIPTION_FROZEN");
  await assert.rejects(() => subscriptionRepository.assertEntitlementAvailable(scope, entitlementKey, 1, new Date(NOW)), { code: "SUBSCRIPTION_FROZEN" });
  await assert.rejects(() => subscriptionRepository.recordEntitlementUsage(scope, entitlementKey, "frozen-lifecycle-usage", 1, new Date(NOW)), { code: "SUBSCRIPTION_FROZEN" });
  await assert.rejects(() => subscriptionRepository.assertResourceLimit(scope, entitlementKey, 0, new Date(NOW)), { code: "SUBSCRIPTION_FROZEN" });
  await assert.rejects(() => subscriptionRepository.resourceLimit(scope, entitlementKey, new Date(NOW)), { code: "SUBSCRIPTION_FROZEN" });
  assert.equal((f.database.prepare("SELECT COUNT(*) AS count FROM workspace_subscription_usage_events WHERE event_key = 'frozen-lifecycle-usage'").get() as { count: number }).count, 0);
  const resume = await postAction({ action: "resume", note: "review resolved" });
  assert.equal(resume.status, 200);
  assert.equal((await responseData(resume)).data?.status, "active");
  await subscriptionRepository.assertEntitlementAvailable(scope, entitlementKey, 1, new Date(NOW));
  await subscriptionRepository.assertResourceLimit(scope, entitlementKey, 0, new Date(NOW));
  assert.ok((await subscriptionRepository.resourceLimit(scope, entitlementKey, new Date(NOW))) !== null);
  await subscriptionRepository.recordEntitlementUsage(scope, entitlementKey, "resumed-lifecycle-usage", 1, new Date(NOW));
  assert.equal((f.database.prepare("SELECT COUNT(*) AS count FROM workspace_subscription_usage_events WHERE event_key = 'resumed-lifecycle-usage'").get() as { count: number }).count, 1);

  f.database.prepare("UPDATE workspace_subscriptions SET cancel_at_period_end = 1 WHERE id = 'subscription-1'").run();
  const resumeScheduledCancellation = await postAction({ action: "resume", note: "retain account" });
  assert.equal(resumeScheduledCancellation.status, 200);
  assert.equal((f.database.prepare("SELECT cancel_at_period_end FROM workspace_subscriptions WHERE id = 'subscription-1'").get() as { cancel_at_period_end: number }).cancel_at_period_end, 0);
  const cancel = await postAction({ action: "cancel", note: "customer account closure" });
  assert.equal(cancel.status, 200);
  assert.equal((await responseData(cancel)).data?.status, "cancelled");
  const duplicateCancel = await postAction({ action: "cancel", note: "again" });
  assert.equal(duplicateCancel.status, 400);
  assert.equal((await responseData(duplicateCancel)).error?.code, "SUBSCRIPTION_CANNOT_CANCEL");
  const all = await app.request("/api/v1/admin/subscriptions?status=all", { headers }, f.env);
  const allRows = (await responseData(all)).data?.subscriptions as Array<{ subscriptionId: string; status: string }>;
  assert.equal(allRows.find((row) => row.subscriptionId === "subscription-1")?.status, "cancelled");
  const freeCancel = await app.request("/api/v1/admin/subscriptions/subscription-2/lifecycle", { method: "POST", headers, body: JSON.stringify({ action: "cancel", note: "free cancellation should be rejected" }) }, f.env);
  assert.equal(freeCancel.status, 400);
  assert.equal((await responseData(freeCancel)).error?.code, "FREE_SUBSCRIPTION_CANNOT_CANCEL");
  assert.equal((f.database.prepare("SELECT COUNT(*) AS count FROM saas_subscription_events WHERE subscription_id = 'subscription-1'").get() as { count: number }).count, 6);
  assert.equal((f.database.prepare("SELECT COUNT(*) AS count FROM saas_platform_audit_events WHERE entity_id = 'subscription-1'").get() as { count: number }).count, 6);
  f.database.close();
}

async function testSubscriptionLifecycleRollbackAndConcurrency() {
  for (const failingTable of ["saas_subscription_events", "saas_platform_audit_events"]) {
    const f = setup();
    const { body: login } = await loginPlatformAdmin(f);
    const headers = { Authorization: `Bearer ${login.data.session.token}`, "Content-Type": "application/json" };
    f.database.exec(`CREATE TRIGGER fail_lifecycle_write BEFORE INSERT ON ${failingTable} BEGIN SELECT RAISE(ABORT, 'simulated ${failingTable} failure'); END;`);
    const response = await app.request("/api/v1/admin/subscriptions/subscription-1/lifecycle", { method: "POST", headers, body: JSON.stringify({ action: "pause", note: "must roll back" }) }, f.env);
    assert.equal(response.status, 503);
    assert.equal((f.database.prepare("SELECT status FROM workspace_subscriptions WHERE id = 'subscription-1'").get() as { status: string }).status, "active");
    assert.equal((f.database.prepare("SELECT COUNT(*) AS count FROM saas_subscription_events WHERE subscription_id = 'subscription-1'").get() as { count: number }).count, 0);
    assert.equal((f.database.prepare("SELECT COUNT(*) AS count FROM saas_platform_audit_events WHERE entity_id = 'subscription-1'").get() as { count: number }).count, 0);
    f.database.close();
  }

  const f = setup();
  const { body: login } = await loginPlatformAdmin(f);
  const headers = { Authorization: `Bearer ${login.data.session.token}`, "Content-Type": "application/json" };
  const racingDb = {
    prepare: (sql: string) => f.db.prepare(sql),
    async batch(statements: Parameters<NonNullable<D1Like["batch"]>>[0]) {
      f.database.prepare("UPDATE workspace_subscriptions SET status = 'frozen', updated_at = ? WHERE id = 'subscription-1'").run("2026-11-30T00:00:01.000Z");
      return f.db.batch!(statements);
    },
  } as unknown as D1Like;
  const conflict = await app.request("/api/v1/admin/subscriptions/subscription-1/lifecycle", { method: "POST", headers, body: JSON.stringify({ action: "cancel", note: "stale update" }) }, { ...f.env, DB: racingDb });
  assert.equal(conflict.status, 409);
  assert.equal((await responseData(conflict)).error?.code, "SUBSCRIPTION_UPDATE_CONFLICT");
  assert.equal((f.database.prepare("SELECT status FROM workspace_subscriptions WHERE id = 'subscription-1'").get() as { status: string }).status, "frozen");
  assert.equal((f.database.prepare("SELECT COUNT(*) AS count FROM saas_subscription_events WHERE subscription_id = 'subscription-1'").get() as { count: number }).count, 0);
  f.database.close();
}

async function main() {
  await testProductionSubscriptionRoutes();
  await testCheckoutProofAuditFailureCompensation();
  await testPlatformAdminApi();
  await testPlatformSubscriptionLifecycle();
  await testSubscriptionLifecycleRollbackAndConcurrency();
  console.log("Subscription/API integration passed: checkout/proof flows, platform-admin authentication and audit, lifecycle actions, concurrent conflict detection, and atomic event/audit rollback.");
}
main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
