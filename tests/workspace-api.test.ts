import { describe, expect, it } from "vitest";
import type { D1Like } from "@tg-ad-manager/telegram";
import { app } from "../apps/api/src/app";
import { issueProductionPlatformSession } from "../apps/api/src/production-identity";
import type { ProvisionedIdentity, Role } from "../apps/api/src/identity";

const SECRET = "workspace-api-test-secret";
const NOW = new Date();
const IDENTITY: ProvisionedIdentity = {
  userId: "user-1", telegramUserId: "123", displayName: "Test User",
  tenantId: "tenant-1", tenantName: "Tenant One", workspaceId: "workspace-1",
  workspaceName: "Workspace One", role: "owner",
};
const workspaces = [
  { tenantId: "tenant-1", tenantName: "Tenant One", workspaceId: "workspace-1", workspaceName: "Workspace One", role: "owner" as Role },
  { tenantId: "tenant-2", tenantName: "Tenant Two", workspaceId: "workspace-2", workspaceName: "Workspace Two", role: "finance" as Role },
];

type StoredSession = { id: string; userId: string; tenantId: string; expiresAt: string; revokedAt: string | null };
function fixture(members = workspaces) {
  const sessions = new Map<string, StoredSession>();
  const statements: string[] = [];
  const db = {
    prepare(query: string) {
      statements.push(query);
      return {
        bind(...values: unknown[]) {
          return {
            async first<T>() {
              if (query.includes("SELECT us.id AS sessionId")) {
                const row = sessions.get(String(values[0]));
                if (!row || row.revokedAt || row.expiresAt <= String(values[2])) return null;
                const workspaceId = String(values[3]);
                const member = members.find((item) => item.workspaceId === workspaceId && item.tenantId === row.tenantId);
                if (!member) return null;
                return { sessionId: row.id, expiresAt: row.expiresAt, userId: row.userId, telegramUserId: IDENTITY.telegramUserId, tenantId: row.tenantId, workspaceId: member.workspaceId, role: member.role } as T;
              }
              if (query.includes("FROM workspace_members wm") && query.includes("wm.workspace_id = ?")) {
                const member = members.find((item) => item.workspaceId === String(values[1]));
                return member ? { ...member } as T : null;
              }
              if (query.includes("FROM saas_checkout_requests r")) return { id: "checkout-1", tenant_id: "tenant-1", workspace_id: "workspace-1", plan_id: "saas-pro-v1", billing_period: "monthly", amount_minor: 7900, currency: "CNY", status: "pending", code: "pro", name: "PRO" } as T;
              if (query.includes("FROM workspace_subscriptions") && query.includes("ORDER BY current_period_end")) return null;
              return null;
            },
            async all<T>() {
              if (query.includes("FROM workspace_members wm")) return { results: members.map((item) => ({ ...item })) as T[] };
              return { results: [] as T[] };
            },
            async run() {
              if (query.startsWith("INSERT INTO user_sessions")) {
                sessions.set(String(values[0]), { id: String(values[0]), userId: String(values[1]), tenantId: String(values[2]), expiresAt: String(values[4]), revokedAt: null });
              } else if (query.startsWith("UPDATE user_sessions SET revoked_at")) {
                const old = sessions.get(String(values[2]));
                if (old) old.revokedAt = String(values[0]);
              } else if (query.startsWith("UPDATE user_sessions SET last_seen_at")) {
                // Session touch is intentionally a no-op in the fixture.
              }
              return { meta: { changes: 1 } };
            },
          };
        },
      };
    },
    async batch(statements: unknown[]) { return statements.map((_, index) => ({ meta: { changes: [0, 2, 3].includes(index) ? 1 : 0 } })); },
  } as unknown as D1Like;
  return { db, sessions, statements };
}

async function loggedIn(f = fixture(), identity = IDENTITY, extraEnv: Record<string, string> = {}) {
  const issued = await issueProductionPlatformSession(f.db, identity, SECRET, 3600, NOW);
  const env = { DB: f.db, SESSION_SECRET: SECRET, D1_SCHEMA_CONTRACT: "production-0026", ...extraEnv };
  return { ...f, env, token: issued.token, sessionId: issued.sessionId };
}

async function json(response: Response) { return response.json() as Promise<{ ok: boolean; data?: any; error?: { code: string } }>; }

describe("production workspace API", () => {
  it("lists active workspace memberships across tenants and identifies the current workspace", async () => {
    const state = await loggedIn();
    const response = await app.request("/api/v1/workspaces", { headers: { Authorization: `Bearer ${state.token}` } }, state.env);
    const body = await json(response);
    expect(response.status).toBe(200);
    expect(body.data).toMatchObject({ currentWorkspaceId: "workspace-1", workspaces });
  });

  it("switches across tenants, uses the selected workspace role, and revokes the previous session", async () => {
    const state = await loggedIn();
    const response = await app.request("/api/v1/workspaces/select", {
      method: "POST", headers: { Authorization: `Bearer ${state.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ workspaceId: "workspace-2" }),
    }, state.env);
    const body = await json(response);
    expect(response.status).toBe(200);
    expect(body.data).toMatchObject({ tenant: { id: "tenant-2" }, workspace: { id: "workspace-2" }, role: "finance" });
    expect(state.sessions.get(state.sessionId)?.revokedAt).toBeTruthy();
    const nextToken = body.data?.session.token as string;
    const current = await app.request("/api/v1/auth/me", { headers: { Authorization: `Bearer ${nextToken}` } }, state.env);
    expect((await json(current)).data).toMatchObject({ tenantId: "tenant-2", workspaceId: "workspace-2", role: "finance" });
    const old = await app.request("/api/v1/auth/me", { headers: { Authorization: `Bearer ${state.token}` } }, state.env);
    expect(old.status).toBe(401);
  });

  it("rejects switching to a workspace without membership and preserves the current session", async () => {
    const state = await loggedIn();
    const response = await app.request("/api/v1/workspaces/select", {
      method: "POST", headers: { Authorization: `Bearer ${state.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ workspaceId: "workspace-forbidden" }),
    }, state.env);
    const body = await json(response);
    expect(response.status).toBe(403);
    expect(body.error?.code).toBe("WORKSPACE_FORBIDDEN");
    expect(state.sessions.get(state.sessionId)?.revokedAt).toBeNull();
  });

  it("requires an authenticated workspace-read session", async () => {
    const state = await loggedIn();
    const response = await app.request("/api/v1/workspaces", {}, state.env);
    expect(response.status).toBe(401);
  });

  it("reveals the platform-admin menu entry only when the authenticated Telegram ID is allowlisted", async () => {
    const allowed = await loggedIn(fixture(), IDENTITY, { PLATFORM_ADMIN_TELEGRAM_IDS: "456,123" });
    const denied = await loggedIn(fixture(), IDENTITY, { PLATFORM_ADMIN_TELEGRAM_IDS: "999" });
    const allowedResponse = await app.request("/api/v1/admin/platform/entry", { headers: { Authorization: `Bearer ${allowed.token}` } }, allowed.env);
    const deniedResponse = await app.request("/api/v1/admin/platform/entry", { headers: { Authorization: `Bearer ${denied.token}` } }, denied.env);
    expect(allowedResponse.status).toBe(200);
    expect((await json(allowedResponse)).data).toEqual({ authorized: true });
    expect(deniedResponse.status).toBe(200);
    expect((await json(deniedResponse)).data).toEqual({ authorized: false });
    expect((await app.request("/api/v1/admin/platform/entry", {}, allowed.env)).status).toBe(401);
  });

  it("does not inherit platform-admin access from workspace roles or a workspace session", async () => {
    const viewer = { ...IDENTITY, role: "viewer" as Role };
    const membership = [{ ...workspaces[0], role: "viewer" as Role }];
    const state = await loggedIn(fixture(membership), viewer, { PLATFORM_ADMIN_TELEGRAM_IDS: "123" });
    const response = await app.request("/api/v1/admin/subscriptions/checkout-1/review", {
      method: "POST", headers: { Authorization: `Bearer ${state.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ decision: "approved", note: "verified" }),
    }, state.env);
    expect(response.status).toBe(401);
    expect((await json(response)).error?.code).toBe("PLATFORM_ADMIN_SESSION_UNAUTHORIZED");
  });

  it("rejects a workspace owner who is not in the separate platform allowlist and has no admin token", async () => {
    const state = await loggedIn(fixture(), IDENTITY, { PLATFORM_ADMIN_TELEGRAM_IDS: "999" });
    const response = await app.request("/api/v1/admin/subscriptions/checkout-1/review", {
      method: "POST", headers: { Authorization: `Bearer ${state.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ decision: "approved" }),
    }, state.env);
    expect(response.status).toBe(401);
    expect((await json(response)).error?.code).toBe("PLATFORM_ADMIN_SESSION_UNAUTHORIZED");
  });
});
