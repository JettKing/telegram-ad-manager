import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { D1Like } from "@tg-ad-manager/telegram";
import { app } from "../apps/api/src/app.js";
import { issueProductionPlatformSession } from "../apps/api/src/production-identity.js";
import { issuePlatformAdminSession } from "../apps/api/src/platform-admin-auth.js";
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
    try { const result = statements.map((statement) => statement.run()); this.database.exec("COMMIT"); return result; }
    catch (error) { this.database.exec("ROLLBACK"); throw error; }
  }
}

const SECRET = "member-invitation-integration-secret";
const OWNER: ProvisionedIdentity = { userId: "owner-1", telegramUserId: "111", displayName: "Owner", tenantId: "tenant-1", tenantName: "Tenant", workspaceId: "workspace-1", workspaceName: "Workspace", role: "owner" };
const INVITEE: ProvisionedIdentity = { userId: "invitee-1", telegramUserId: "222", displayName: "Invitee", tenantId: "tenant-personal", tenantName: "Personal", workspaceId: "workspace-personal", workspaceName: "Personal", role: "owner" };
const now = new Date().toISOString();
const activePeriodEnd = new Date(Date.parse(now) + 3650 * 24 * 60 * 60 * 1000).toISOString();
const summaryFrom = new Date(Date.parse(now) - 24 * 60 * 60 * 1000).toISOString();
const summaryTo = new Date(Date.parse(now) + 5 * 60 * 1000).toISOString();

function setup() {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = OFF");
  for (const file of ["0020_workspace_subscriptions.sql", "0021_saas_financial_ledger.sql", "0022_workspace_member_invitations.sql", "0023_saas_ledger_adjustments.sql", "0024_platform_admin_sessions.sql", "0025_payment_proof_rate_limits.sql", "0026_saas_crypto_usdt_tron.sql"]) {
    database.exec(readFileSync(resolve(process.cwd(), `apps/api/production-migrations/active/${file}`), "utf8"));
  }
  database.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, telegram_user_id TEXT UNIQUE NOT NULL, telegram_username TEXT, display_name TEXT NOT NULL, is_active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE tenants (id TEXT PRIMARY KEY, name TEXT NOT NULL, status TEXT NOT NULL);
    CREATE TABLE workspaces (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT NOT NULL, status TEXT NOT NULL);
    CREATE TABLE tenant_members (tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (tenant_id, user_id));
    CREATE TABLE workspace_members (tenant_id TEXT NOT NULL, workspace_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (tenant_id, workspace_id, user_id));
    CREATE TABLE user_sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, tenant_id TEXT NOT NULL, token_hash TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT, created_at TEXT NOT NULL, last_seen_at TEXT NOT NULL);
    CREATE TABLE audit_logs (id TEXT PRIMARY KEY, tenant_id TEXT, workspace_id TEXT, actor_user_id TEXT, actor_type TEXT, action TEXT, object_type TEXT, object_id TEXT, before_summary TEXT, after_summary TEXT, source TEXT, result TEXT, created_at TEXT);
    INSERT INTO users VALUES ('owner-1', '111', NULL, 'Owner', 1), ('invitee-1', '222', NULL, 'Invitee', 1);
    INSERT INTO tenants VALUES ('tenant-1', 'Tenant', 'active'), ('tenant-personal', 'Personal', 'active');
    INSERT INTO workspaces VALUES ('workspace-1', 'tenant-1', 'Workspace', 'active'), ('workspace-personal', 'tenant-personal', 'Personal', 'active');
    INSERT INTO tenant_members VALUES ('tenant-1', 'owner-1', 'owner', 'active', '${now}', '${now}'), ('tenant-personal', 'invitee-1', 'owner', 'active', '${now}', '${now}');
    INSERT INTO workspace_members VALUES ('tenant-1', 'workspace-1', 'owner-1', 'owner', 'active', '${now}', '${now}'), ('tenant-personal', 'workspace-personal', 'invitee-1', 'owner', 'active', '${now}', '${now}');
    INSERT INTO workspace_subscriptions (id, tenant_id, workspace_id, plan_id, status, current_period_start, current_period_end, created_at, updated_at)
      VALUES ('subscription-1', 'tenant-1', 'workspace-1', 'saas-pro-v1', 'active', '${now}', '${activePeriodEnd}', '${now}', '${now}');
    INSERT INTO saas_financial_ledger_entries (id, tenant_id, workspace_id, subscription_id, entry_type, direction, amount_minor, currency, status, reason, occurred_at, created_at)
      VALUES ('charge-1', 'tenant-1', 'workspace-1', 'subscription-1', 'subscription_charge', 'credit', 10000, 'CNY', 'posted', 'fixture_charge', '${now}', '${now}');
  `);
  const db = new SqliteD1Adapter(database);
  return { database, db: db as unknown as D1Like, env: { DB: db as unknown as D1Like, SESSION_SECRET: SECRET, D1_SCHEMA_CONTRACT: "production-0026", PLATFORM_ADMIN_TELEGRAM_IDS: "111" } };
}

async function session(fixture: ReturnType<typeof setup>, identity: ProvisionedIdentity) {
  const issued = await issueProductionPlatformSession(fixture.db, identity, SECRET, 3600, new Date());
  return issued.token;
}
async function responseData(response: Response) { return await response.json() as { ok: boolean; data?: any; error?: { code: string } }; }

async function testMaxMembersAndInviteeAcceptance() {
  const f = setup();
  const ownerToken = await session(f, OWNER);
  const headers = { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" };
  const create = (telegramUserId: string) => app.request("/api/v1/workspace/member-invitations", { method: "POST", headers, body: JSON.stringify({ telegramUserId, role: "viewer" }) }, f.env);
  const first = await create("222");
  const firstBody = await responseData(first);
  assert.equal(first.status, 201);
  const secondBody = await responseData(await create("333"));
  assert.equal(secondBody.ok, true);
  const overLimit = await responseData(await create("444"));
  assert.equal(overLimit.error?.code, "ENTITLEMENT_LIMIT_REACHED");
  const inviteeToken = await session(f, INVITEE);
  const invitationId = firstBody.data?.invitationId as string;
  const incoming = await app.request("/api/v1/member-invitations", { headers: { Authorization: `Bearer ${inviteeToken}` } }, f.env);
  assert.equal(incoming.status, 200);
  const incomingBody = await responseData(incoming);
  assert.equal(incomingBody.data?.invitations.length, 1);
  assert.equal(incomingBody.data?.invitations[0].workspaceName, "Workspace");
  assert.equal(incomingBody.data?.invitations[0].role, "viewer");
  const pending = await app.request("/api/v1/workspace/member-invitations", { headers: { Authorization: `Bearer ${ownerToken}` } }, f.env);
  assert.equal((await responseData(pending)).data?.invitations.length, 2);
  const cancelled = await app.request(`/api/v1/workspace/member-invitations/${secondBody.data?.invitationId as string}/cancel`, { method: "POST", headers }, f.env);
  assert.equal(cancelled.status, 200);
  assert.equal((f.database.prepare("SELECT status FROM workspace_member_invitations WHERE id = ?").get(secondBody.data?.invitationId as string) as { status: string }).status, "revoked");
  const auditCountAfterCancel = (f.database.prepare("SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'member.invitation_revoked'").get() as { count: number }).count;
  const repeatedCancel = await app.request(`/api/v1/workspace/member-invitations/${secondBody.data?.invitationId as string}/cancel`, { method: "POST", headers }, f.env);
  assert.equal(repeatedCancel.status, 400);
  assert.equal((await responseData(repeatedCancel)).error?.code, "MEMBER_INVITATION_NOT_PENDING");
  assert.equal((f.database.prepare("SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'member.invitation_revoked'").get() as { count: number }).count, auditCountAfterCancel);
  const afterCancel = await app.request("/api/v1/workspace/member-invitations", { headers: { Authorization: `Bearer ${ownerToken}` } }, f.env);
  assert.equal((await responseData(afterCancel)).data?.invitations.length, 1);
  const wrongIdentity = await app.request(`/api/v1/workspace/member-invitations/${invitationId}/accept`, { method: "POST", headers: { Authorization: `Bearer ${ownerToken}` } }, f.env);
  assert.equal(wrongIdentity.status, 404);
  const accepted = await app.request(`/api/v1/workspace/member-invitations/${invitationId}/accept`, { method: "POST", headers: { Authorization: `Bearer ${inviteeToken}` } }, f.env);
  assert.equal(accepted.status, 200);
  assert.deepEqual((await responseData(accepted)).data, { accepted: true, workspaceId: "workspace-1", tenantId: "tenant-1" });
  const invitation = f.database.prepare("SELECT status, accepted_by_user_id FROM workspace_member_invitations WHERE id = ?").get(invitationId) as { status: string; accepted_by_user_id: string };
  assert.equal(invitation.status, "accepted");
  assert.equal(invitation.accepted_by_user_id, "invitee-1");
  const member = f.database.prepare("SELECT role, status FROM workspace_members WHERE tenant_id = 'tenant-1' AND workspace_id = 'workspace-1' AND user_id = 'invitee-1'").get() as { role: string; status: string };
  assert.equal(member.role, "viewer");
  assert.equal(member.status, "active");
  assert.equal((f.database.prepare("SELECT COUNT(*) AS count FROM audit_logs WHERE action IN ('member.invitation_created', 'member.invitation_accepted', 'member.invitation_revoked')").get() as { count: number }).count, 4);
  const financeHeaders = { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json", "Idempotency-Key": "api-refund-ledger-001" };
  const refundPayload = JSON.stringify({ tenantId: "tenant-1", workspaceId: "workspace-1", subscriptionId: "subscription-1", entryType: "refund", direction: "debit", amountMinor: 2500, reason: "verified partial refund" });
  const adminSession = await issuePlatformAdminSession(f.db, "111", "Platform Admin", 3600, new Date());
  const adminHeaders = { Authorization: `Bearer ${adminSession.token}`, "Content-Type": "application/json", "Idempotency-Key": "api-refund-ledger-001" };
  const refund = await app.request("/api/v1/admin/saas-finance/entries", { method: "POST", headers: adminHeaders, body: refundPayload }, f.env);
  assert.equal(refund.status, 201);
  assert.equal((await responseData(refund)).data?.duplicate, false);
  const duplicateRefund = await app.request("/api/v1/admin/saas-finance/entries", { method: "POST", headers: adminHeaders, body: refundPayload }, f.env);
  assert.equal(duplicateRefund.status, 200);
  assert.equal((await responseData(duplicateRefund)).data?.duplicate, true);
  const summary = await app.request(`/api/v1/admin/saas-finance/summary?from=${encodeURIComponent(summaryFrom)}&to=${encodeURIComponent(summaryTo)}`, { headers: { Authorization: `Bearer ${adminSession.token}` } }, f.env);
  assert.equal(summary.status, 200);
  assert.deepEqual((await responseData(summary)).data?.currencies, [{ currency: "CNY", grossCharges: 10000, refunds: 2500, adjustmentsCredit: 0, adjustmentsDebit: 0, netRevenue: 7500 }]);
  f.database.close();
}

async function testViewerCannotManageInvitations() {
  const f = setup();
  const viewer = { ...OWNER, userId: "viewer-1", telegramUserId: "121", role: "viewer" as const };
  f.database.exec(`INSERT INTO users VALUES ('viewer-1', '121', NULL, 'Viewer', 1); INSERT INTO tenant_members VALUES ('tenant-1', 'viewer-1', 'viewer', 'active', '${now}', '${now}'); INSERT INTO workspace_members VALUES ('tenant-1', 'workspace-1', 'viewer-1', 'viewer', 'active', '${now}', '${now}');`);
  const token = await session(f, viewer);
  const response = await app.request("/api/v1/workspace/member-invitations", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ telegramUserId: "555", role: "viewer" }) }, f.env);
  assert.equal(response.status, 403);
  assert.equal((await responseData(response)).error?.code, "RBAC_FORBIDDEN");
  const cancelResponse = await app.request("/api/v1/workspace/member-invitations/invitation-any/cancel", { method: "POST", headers: { Authorization: `Bearer ${token}` } }, f.env);
  assert.equal(cancelResponse.status, 403);
  assert.equal((await responseData(cancelResponse)).error?.code, "RBAC_FORBIDDEN");
  const financeResponse = await app.request(`/api/v1/admin/saas-finance/summary?from=${encodeURIComponent(summaryFrom)}&to=${encodeURIComponent(summaryTo)}`, { headers: { Authorization: `Bearer ${token}` } }, f.env);
  assert.equal(financeResponse.status, 401);
  assert.equal((await responseData(financeResponse)).error?.code, "PLATFORM_ADMIN_SESSION_UNAUTHORIZED");
  f.database.close();
}

async function main() {
  await testMaxMembersAndInviteeAcceptance();
  await testViewerCannotManageInvitations();
  console.log("Member invitation API integration passed: max_members reservation, identity-bound acceptance, audit, and RBAC.");
}
main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
