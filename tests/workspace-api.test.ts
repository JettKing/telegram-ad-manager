import { describe, expect, it } from "vitest";
import type { D1Like } from "@tg-ad-manager/telegram";
import { app } from "../apps/api/src/app";
import { issueProductionPlatformSession } from "../apps/api/src/production-identity";
import type { ProvisionedIdentity, Role } from "../apps/api/src/identity";

const SECRET = "workspace-api-test-secret";
const NOW = new Date("2026-11-30T00:00:00.000Z");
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
function fixture() {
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
                const member = workspaces.find((item) => item.workspaceId === workspaceId && item.tenantId === row.tenantId);
                if (!member) return null;
                return { sessionId: row.id, expiresAt: row.expiresAt, userId: row.userId, telegramUserId: IDENTITY.telegramUserId, tenantId: row.tenantId, workspaceId: member.workspaceId, role: member.role } as T;
              }
              if (query.includes("FROM workspace_members wm") && query.includes("wm.workspace_id = ?")) {
                const member = workspaces.find((item) => item.workspaceId === String(values[1]));
                return member ? { ...member } as T : null;
              }
              return null;
            },
            async all<T>() {
              if (query.includes("FROM workspace_members wm")) return { results: workspaces.map((item) => ({ ...item })) as T[] };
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
  } as unknown as D1Like;
  return { db, sessions, statements };
}

async function loggedIn(f = fixture()) {
  const issued = await issueProductionPlatformSession(f.db, IDENTITY, SECRET, 3600, NOW);
  const env = { DB: f.db, SESSION_SECRET: SECRET, D1_SCHEMA_CONTRACT: "production-0009" };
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
});
