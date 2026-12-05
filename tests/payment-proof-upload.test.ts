import { describe, expect, it } from "vitest";
import type { D1Like } from "@tg-ad-manager/telegram";
import { app } from "../apps/api/src/app";
import { issueProductionPlatformSession } from "../apps/api/src/production-identity";
import type { ProvisionedIdentity } from "../apps/api/src/identity";

const identity: ProvisionedIdentity = {
  userId: "user-1",
  telegramUserId: "123",
  displayName: "Test",
  tenantId: "tenant-1",
  tenantName: "Tenant",
  workspaceId: "workspace-1",
  workspaceName: "Workspace",
  role: "owner",
};

function createDb(activationChanges = 1, quotaChanges = 1) {
  const statements: string[] = [];
  const db = {
    prepare(query: string) {
      statements.push(query);
      return {
        bind() {
          return {
            async first<T>() {
              if (query.includes("SELECT us.id AS sessionId")) return {
                sessionId: "session-1", expiresAt: "2027-01-01T00:00:00.000Z", userId: identity.userId,
                telegramUserId: identity.telegramUserId, tenantId: identity.tenantId, workspaceId: identity.workspaceId, role: identity.role,
              } as T;
              return null;
            },
            async run() {
              if (query.includes("payment_proof_upload_rate_limits")) return { meta: { changes: quotaChanges } };
              if (query.includes("UPDATE payment_proof_uploads SET status = 'ready'")) return { meta: { changes: activationChanges } };
              return { meta: { changes: 1 } };
            },
          };
        },
      };
    },
  } as unknown as D1Like;
  return { db, statements };
}

async function submitUpload(options: { activationChanges?: number; quotaChanges?: number; failPut?: boolean; bytes?: Uint8Array } = {}) {
  const { db, statements } = createDb(options.activationChanges, options.quotaChanges);
  const token = (await issueProductionPlatformSession(db, identity, "session-secret")).token;
  const events: string[] = [];
  const bucket = {
    async put() { events.push("put"); if (options.failPut) throw new Error("simulated R2 put failure"); },
    async get() { return null; },
    async delete() { events.push("delete"); },
  };
  const form = new FormData();
  form.append("file", new Blob([options.bytes ?? new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], { type: "image/png" }), "proof.png");
  const response = await app.request("/api/v1/payments/proofs/upload", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  }, {
    DB: db, D1_SCHEMA_CONTRACT: "production-0026", SESSION_SECRET: "session-secret", R2_BUCKET: bucket,
  } as never);
  return { response, events, statements };
}

describe("payment proof upload compensation", () => {
  it("activates the D1 metadata only after uploading the R2 object", async () => {
    const { response, events, statements } = await submitUpload();
    expect(response.status).toBe(201);
    expect(events).toEqual(["put"]);
    expect(statements.some((query) => query.includes("VALUES (?, ?, ?, ?, ?, ?, ?, 'deleted', ?, ?)"))).toBe(true);
    expect(statements.some((query) => query.includes("UPDATE payment_proof_uploads SET status = 'ready'"))).toBe(true);
  });

  it("deletes the uploaded R2 object if D1 cannot activate its metadata", async () => {
    const { response, events } = await submitUpload({ activationChanges: 0 });
    expect(response.status).toBe(503);
    expect(events).toEqual(["put", "delete"]);
  });

  it("attempts R2 cleanup when the upload itself fails after the tombstone is created", async () => {
    const { response, events } = await submitUpload({ failPut: true });
    expect(response.status).toBe(503);
    expect(events).toEqual(["put", "delete"]);
  });

  it("rejects a file whose bytes do not match its declared MIME type", async () => {
    const { response, events } = await submitUpload({ bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]) });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ ok: false, error: { code: "PAYMENT_PROOF_CONTENT_INVALID" } });
    expect(events).toEqual([]);
  });

  it("returns 429 when the D1-backed upload window is exhausted", async () => {
    const { response, events } = await submitUpload({ quotaChanges: 0 });
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("600");
    expect(await response.json()).toMatchObject({ ok: false, error: { code: "PAYMENT_PROOF_UPLOAD_RATE_LIMITED" } });
    expect(events).toEqual([]);
  });

  it("lists ready payment proof uploads only for the authenticated workspace", async () => {
    const statements: string[] = [];
    let proofBindings: unknown[] = [];
    const proofRows = [{ id: "proof-1", file_name: "receipt.png", mime_type: "image/png", file_size: 128, created_at: "2026-12-04T00:00:00.000Z" }];
    const db = {
      prepare(query: string) {
        statements.push(query);
        return {
          bind(...values: unknown[]) {
            if (query.includes("FROM payment_proof_uploads")) proofBindings = values;
            return {
              async first<T>() {
                if (query.includes("SELECT us.id AS sessionId")) return {
                  sessionId: "session-1", expiresAt: "2027-01-01T00:00:00.000Z", userId: identity.userId,
                  telegramUserId: identity.telegramUserId, tenantId: identity.tenantId, workspaceId: identity.workspaceId, role: identity.role,
                } as T;
                return null;
              },
              async all<T>() { return { results: proofRows as unknown as T[] }; },
              async run() { return { meta: { changes: 1 } }; },
            };
          },
        };
      },
    } as unknown as D1Like;
    const token = (await issueProductionPlatformSession(db, identity, "session-secret")).token;
    const response = await app.request("/api/v1/payments/proofs", {
      headers: { Authorization: `Bearer ${token}` },
    }, {
      DB: db, D1_SCHEMA_CONTRACT: "production-0026", SESSION_SECRET: "session-secret",
    } as never);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, data: { proofs: proofRows } });
    expect(statements.some((query) => query.includes("tenant_id = ? AND workspace_id = ? AND status = 'ready'"))).toBe(true);
    expect(proofBindings).toEqual([identity.tenantId, identity.workspaceId]);
  });
});
