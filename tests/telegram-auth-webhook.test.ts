import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { app, parsePrivateTelegramCommand, parseStartCommand } from "../apps/api/src/app";
import { D1ReplayStore, MemoryWebhookUpdateStore, validateTelegramInitData, validateWebhookSecret } from "@tg-ad-manager/telegram";

function createSignedInitData(botToken: string, authDate: number): string {
  const params = new URLSearchParams({
    auth_date: String(authDate),
    query_id: "AAHdF6IQ",
    user: JSON.stringify({ id: 123456789, first_name: "Test", username: "tester" }),
  });
  const dataCheckString = [...params.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([key, value]) => `${key}=${value}`).join("\n");
  const secretKey = createHmac("sha256", "WebAppData").update(botToken).digest();
  const hash = createHmac("sha256", secretKey).update(dataCheckString).digest("hex");
  params.set("hash", hash);
  return params.toString();
}

describe("Telegram Mini App authentication", () => {
  it("validates the official bot-token HMAC format", async () => {
    const now = 1_700_000_000;
    const result = await validateTelegramInitData(createSignedInitData("123456:ABC", now), "123456:ABC", { nowSeconds: now });
    expect(result.valid).toBe(true);
    expect(result.user?.id).toBe(123456789);
  });

  it("rejects tampering and stale auth_date", async () => {
    const now = 1_700_000_000;
    const signed = createSignedInitData("123456:ABC", now);
    const tampered = signed.replace("tester", "attacker");
    expect((await validateTelegramInitData(tampered, "123456:ABC", { nowSeconds: now })).reason).toBe("invalid_signature");
    expect((await validateTelegramInitData(createSignedInitData("123456:ABC", now - 86_401), "123456:ABC", { nowSeconds: now })).reason).toBe("expired");
  });

  it("fails closed on a replay store hit", async () => {
    const now = 1_700_000_000;
    const signed = createSignedInitData("123456:ABC", now);
    const store = new MemoryWebhookUpdateStore();
    const replayStore = {
      seen: new Set<string>(),
      async has(key: string) { return this.seen.has(key); },
      async put(record: { replayKey: string }) { this.seen.add(record.replayKey); },
    };
    const first = await validateTelegramInitData(signed, "123456:ABC", { nowSeconds: now, replayStore });
    const second = await validateTelegramInitData(signed, "123456:ABC", { nowSeconds: now, replayStore });
    expect(first.valid).toBe(true);
    expect(second.reason).toBe("replay");
    expect(await store.claim({ update_id: 1 })).toEqual({ accepted: true, duplicate: false });
  });

  it("rejects a replayed D1 initData even when it belongs to the same user", async () => {
    const rows = new Map<string, { replay_key: string; telegram_user_id: string; expires_at: number }>();
    const db = {
      prepare(query: string) {
        return {
          bind(...values: unknown[]) {
            return {
              async run() {
                const key = String(values[0]);
                if (rows.has(key)) return { meta: { changes: 0 } };
                rows.set(key, { replay_key: key, telegram_user_id: String(values[1]), expires_at: Number(values[3]) });
                return { meta: { changes: 1 } };
              },
              async first<T>() {
                if (!query.includes("telegram_user_id")) return null;
                const row = rows.get(String(values[0]));
                return row && row.telegram_user_id === String(values[1]) && row.expires_at > Math.floor(Date.now() / 1000) ? row as T : null;
              },
            };
          },
        };
      },
    };
    const store = new D1ReplayStore(db);
    const record = { replayKey: "same-init-data", userId: "123456789", authDate: Math.floor(Date.now() / 1000), expiresAt: Math.floor(Date.now() / 1000) + 300 };
    expect(await store.claim(record)).toBe(true);
    expect(await store.claim(record)).toBe(false);
    expect(await store.claim({ ...record, userId: "987654321" })).toBe(false);
  });
});

describe("Telegram Webhook", () => {
  it("parses private Bot commands and ignores group or non-command messages", () => {
    expect(parseStartCommand({ message: { chat: { id: 6092237879, type: "private" }, text: "/start invite_abc" } })).toEqual({ chatId: "6092237879", payload: "invite_abc" });
    expect(parseStartCommand({ message: { chat: { id: 6092237879, type: "private" }, text: "/start@TGAdOpsBot" } })).toEqual({ chatId: "6092237879" });
    expect(parsePrivateTelegramCommand({ message: { chat: { id: 6092237879, type: "private" }, text: "/app@TGAdOpsBot" } })).toEqual({ chatId: "6092237879", command: "app" });
    expect(parsePrivateTelegramCommand({ message: { chat: { id: "6092237879", type: "private" }, text: "/help quick" } })).toEqual({ chatId: "6092237879", command: "help", args: "quick" });
    expect(parsePrivateTelegramCommand({ message: { from: { id: 456 }, chat: { id: 6092237879, type: "private" }, text: "/channels 2" } })).toEqual({ chatId: "6092237879", command: "channels", args: "2", telegramUserId: "456" });
    expect(parsePrivateTelegramCommand({ message: { from: { id: 456, is_bot: true }, chat: { id: 6092237879, type: "private" }, text: "/channels" } })).toBeNull();
    expect(parsePrivateTelegramCommand({ message: { chat: { id: -100123, type: "supergroup" }, text: "/app" } })).toBeNull();
    expect(parsePrivateTelegramCommand({ message: { chat: { id: 6092237879, type: "private" }, text: "hello /help" } })).toBeNull();
    expect(parseStartCommand({ message: { chat: { id: -100123, type: "supergroup" }, text: "/start" } })).toBeNull();
    expect(parseStartCommand({ message: { chat: { id: 6092237879, type: "private" }, text: "hello /start" } })).toBeNull();
  });

  it("binds native fetch and retries /start when the Telegram welcome send fails", async () => {
    const originalFetch = globalThis.fetch;
    let attempts = 0;
    const fetchStub = function (this: unknown): Promise<Response> {
      expect(this).toBe(globalThis);
      attempts += 1;
      const response = attempts === 1
        ? { ok: false, error_code: 429, description: "Too Many Requests" }
        : { ok: true, result: { message_id: 701 } };
      return Promise.resolve(new Response(JSON.stringify(response), { status: attempts === 1 ? 429 : 200 }));
    } as typeof fetch;
    globalThis.fetch = fetchStub;
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const payload = JSON.stringify({ update_id: 9800001, message: { text: "/start", chat: { id: 123456789, type: "private" } } });
    const env = { TELEGRAM_WEBHOOK_SECRET: "expected", TELEGRAM_BOT_TOKEN: "test-token", WEB_APP_ORIGIN: "https://telegram-ad-manager.pages.dev" } as never;
    const request = () => app.request("/webhooks/telegram", { method: "POST", headers: { "content-type": "application/json", "X-Telegram-Bot-Api-Secret-Token": "expected" }, body: payload }, env);

    try {
      const failedAttempt = await request();
      const retriedAttempt = await request();
      const duplicateAfterSuccess = await request();

      expect(failedAttempt.status).toBe(503);
      expect((await failedAttempt.json()).error.code).toBe("TELEGRAM_START_REPLY_FAILED");
      expect(retriedAttempt.status).toBe(200);
      expect((await retriedAttempt.json()).data.welcomeSent).toBe(true);
      expect(duplicateAfterSuccess.status).toBe(200);
      expect((await duplicateAfterSuccess.json()).data.duplicate).toBe(true);
      expect(attempts).toBe(2);
    } finally {
      globalThis.fetch = originalFetch;
      errorSpy.mockRestore();
    }
  });

  it("replies to /app and /help once per accepted private update", async () => {
    const originalFetch = globalThis.fetch;
    const sent: Array<Record<string, unknown>> = [];
    globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return new Response(JSON.stringify({ ok: true, result: { message_id: sent.length } }), { status: 200 });
    }) as typeof fetch;
    const env = { TELEGRAM_WEBHOOK_SECRET: "expected", TELEGRAM_BOT_TOKEN: "test-token", WEB_APP_ORIGIN: "https://mini.example.test" } as never;
    const request = (updateId: number, text: string) => app.request("/webhooks/telegram", { method: "POST", headers: { "content-type": "application/json", "X-Telegram-Bot-Api-Secret-Token": "expected" }, body: JSON.stringify({ update_id: updateId, message: { text, chat: { id: 321, type: "private" } } }) }, env);

    try {
      const appResponse = await request(9800002, "/app");
      const helpResponse = await request(9800003, "/help@TGAdOpsBot");
      const duplicateApp = await request(9800002, "/app");
      expect(appResponse.status).toBe(200);
      expect((await appResponse.json()).data.commandReplySent).toBe(true);
      expect(helpResponse.status).toBe(200);
      expect((await helpResponse.json()).data.commandReplySent).toBe(true);
      expect((await duplicateApp.json()).data.duplicate).toBe(true);
      expect(sent).toHaveLength(2);
      expect(sent[0]).toMatchObject({ chat_id: "321", reply_markup: { inline_keyboard: [[{ text: "进入广告管理", web_app: { url: "https://mini.example.test" } }]] } });
      expect(sent[1].text).toContain("/help");
      expect(sent[1]).not.toHaveProperty("reply_markup");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("offers the platform-admin Mini App only to allowlisted Telegram users", async () => {
    const originalFetch = globalThis.fetch;
    const sent: Array<Record<string, unknown>> = [];
    globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return new Response(JSON.stringify({ ok: true, result: { message_id: sent.length } }), { status: 200 });
    }) as typeof fetch;
    const env = { TELEGRAM_WEBHOOK_SECRET: "expected", TELEGRAM_BOT_TOKEN: "test-token", WEB_APP_ORIGIN: "https://mini.example.test", PLATFORM_ADMIN_TELEGRAM_IDS: "321,654" } as never;
    const request = (updateId: number, telegramUserId: number) => app.request("/webhooks/telegram", { method: "POST", headers: { "content-type": "application/json", "X-Telegram-Bot-Api-Secret-Token": "expected" }, body: JSON.stringify({ update_id: updateId, message: { from: { id: telegramUserId }, text: "/admin", chat: { id: telegramUserId, type: "private" } } }) }, env);
    try {
      expect((await request(9800101, 321)).status).toBe(200);
      expect((await request(9800102, 999)).status).toBe(200);
      expect(sent).toHaveLength(2);
      expect(sent[0]).toMatchObject({ chat_id: "321", reply_markup: { inline_keyboard: [[{ text: "进入平台管理", web_app: { url: "https://mini.example.test/platform-admin" } }]] } });
      expect(sent[1].text).toContain("未获平台管理员授权");
      expect(sent[1]).not.toHaveProperty("reply_markup");
      expect(JSON.stringify(sent[1])).not.toContain("/platform-admin");
    } finally { globalThis.fetch = originalFetch; }
  });

  it("retries a transient production Bot data query and scopes the reply to the sender's selected workspace", async () => {
    const originalFetch = globalThis.fetch;
    const sent: Array<Record<string, unknown>> = [];
    globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return new Response(JSON.stringify({ ok: true, result: { message_id: sent.length } }), { status: 200 });
    }) as typeof fetch;

    const updates = new Map<number, { status: string; received_at: string }>();
    const queryValues: Array<{ query: string; values: unknown[] }> = [];
    let failMembershipRead = true;
    const db = {
      prepare(query: string) {
        return {
          bind(...values: unknown[]) {
            queryValues.push({ query, values });
            return {
              async run() {
                if (query.includes("INSERT OR IGNORE INTO telegram_updates")) {
                  const updateId = Number(values[2]);
                  if (updates.has(updateId)) return { meta: { changes: 0 } };
                  updates.set(updateId, { status: "received", received_at: String(values[4]) });
                  return { meta: { changes: 1 } };
                }
                if (query.includes("UPDATE telegram_updates SET processing_status = 'processed'")) {
                  const update = updates.get(Number(values[0]));
                  if (update) update.status = "processed";
                }
                if (query.includes("DELETE FROM telegram_updates")) updates.delete(Number(values[0]));
                return { meta: { changes: 1 } };
              },
              async first<T>() {
                if (query.includes("FROM telegram_updates")) return (updates.get(Number(values[0])) ?? null) as T | null;
                return null;
              },
              async all<T>() {
                if (query.includes("FROM users u")) {
                  if (failMembershipRead) { failMembershipRead = false; throw new Error("simulated D1 unavailable"); }
                  return { results: [
                    { userId: "user-1", displayName: "Alice", tenantId: "tenant-1", tenantName: "Acme", workspaceId: "workspace-1", workspaceName: "Default", role: "viewer" },
                    { userId: "user-1", displayName: "Alice", tenantId: "tenant-2", tenantName: "Second", workspaceId: "workspace-2", workspaceName: "Growth", role: "viewer" },
                  ] as T[] };
                }
                if (query.includes("FROM telegram_channels c LEFT JOIN")) return { results: [{ id: "internal-channel", tenant_id: "tenant-2", workspace_id: "workspace-2", telegram_chat_id: "-100secret", title: "Growth News", username: "growth_news", status: "active", can_post: 1, can_pin: 0, can_delete: 0, last_verified_at: "2026-11-30T00:00:00.000Z" }] as T[] };
                return { results: [] as T[] };
              },
            };
          },
        };
      },
    } as never;
    const env = { DB: db, D1_SCHEMA_CONTRACT: "production-0009", TELEGRAM_BOT_IDENTITY_ID: "bot-1", TELEGRAM_WEBHOOK_SECRET: "expected", TELEGRAM_BOT_TOKEN: "test-token" } as never;
    const payload = JSON.stringify({ update_id: 9800005, message: { from: { id: 456 }, text: "/channels 2", chat: { id: 456, type: "private" } } });
    const request = () => app.request("/webhooks/telegram", { method: "POST", headers: { "content-type": "application/json", "X-Telegram-Bot-Api-Secret-Token": "expected" }, body: payload }, env);

    try {
      const transientFailure = await request();
      expect(transientFailure.status).toBe(503);
      expect((await transientFailure.json()).error.code).toBe("BOT_DATA_QUERY_UNAVAILABLE");
      expect(sent).toHaveLength(0);

      const retry = await request();
      expect(retry.status).toBe(200);
      expect((await retry.json()).data.commandReplySent).toBe(true);
      expect(sent[0].chat_id).toBe("456");
      expect(sent[0].text).toContain("Growth News (@growth_news) — 正常");
      expect(sent[0].text).not.toContain("-100secret");
      const membershipQuery = queryValues.find((entry) => entry.query.includes("FROM users u"));
      expect(membershipQuery?.values).toEqual(["456"]);
      const channelQuery = queryValues.find((entry) => entry.query.includes("FROM telegram_channels c LEFT JOIN"));
      expect(channelQuery?.values).toEqual(["tenant-2", "workspace-2"]);
      expect(updates.get(9800005)?.status).toBe("processed");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("releases /app update when WEB_APP_ORIGIN is missing so Telegram can retry", async () => {
    const originalFetch = globalThis.fetch;
    let sends = 0;
    globalThis.fetch = (async () => {
      sends += 1;
      return new Response(JSON.stringify({ ok: true, result: { message_id: sends } }), { status: 200 });
    }) as typeof fetch;
    const payload = JSON.stringify({ update_id: 9800004, message: { text: "/app", chat: { id: 123456789, type: "private" } } });
    const request = (origin?: string) => app.request("/webhooks/telegram", { method: "POST", headers: { "content-type": "application/json", "X-Telegram-Bot-Api-Secret-Token": "expected" }, body: payload }, { TELEGRAM_WEBHOOK_SECRET: "expected", TELEGRAM_BOT_TOKEN: "test-token", WEB_APP_ORIGIN: origin } as never);

    try {
      const missingConfig = await request();
      const retried = await request("https://mini.example.test");
      expect(missingConfig.status).toBe(503);
      expect((await missingConfig.json()).error.code).toBe("WEB_APP_ORIGIN_NOT_CONFIGURED");
      expect(retried.status).toBe(200);
      expect((await retried.json()).data.commandReplySent).toBe(true);
      expect(sends).toBe(1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("uses constant-time secret matching semantics", () => {
    expect(validateWebhookSecret("s3cr3t_token", "s3cr3t_token")).toBe(true);
    expect(validateWebhookSecret("s3cr3t_token", "wrong")).toBe(false);
  });

  it("rejects unauthorized requests and deduplicates accepted update_ids", async () => {
    const payload = JSON.stringify({ update_id: 88001, message: { text: "/start" } });
    const unauthorized = await app.request("/webhooks/telegram", { method: "POST", headers: { "content-type": "application/json", "X-Telegram-Bot-Api-Secret-Token": "wrong" }, body: payload }, { TELEGRAM_WEBHOOK_SECRET: "expected" });
    expect(unauthorized.status).toBe(401);

    const first = await app.request("/webhooks/telegram", { method: "POST", headers: { "content-type": "application/json", "X-Telegram-Bot-Api-Secret-Token": "expected" }, body: payload }, { TELEGRAM_WEBHOOK_SECRET: "expected" });
    const second = await app.request("/webhooks/telegram", { method: "POST", headers: { "content-type": "application/json", "X-Telegram-Bot-Api-Secret-Token": "expected" }, body: payload }, { TELEGRAM_WEBHOOK_SECRET: "expected" });
    expect(first.status).toBe(200);
    expect((await first.json()).data.duplicate).toBe(false);
    expect((await second.json()).data.duplicate).toBe(true);
  });

  it("retries a failed media ingestion and suppresses duplicates after completion", async () => {
    const updates = new Map<number, { status: string; received_at: string }>();
    const queries: string[] = [];
    let failFirstAssetInsert = true;
    let successfulAssetInserts = 0;
    const db = {
      prepare(query: string) {
        queries.push(query);
        return {
          bind(...values: unknown[]) {
            return {
              async run() {
                if (query.includes("INSERT OR IGNORE INTO telegram_updates")) {
                  const updateId = Number(values[0]);
                  if (updates.has(updateId)) return { meta: { changes: 0 } };
                  updates.set(updateId, { status: "received", received_at: String(values[3]) });
                }
                if (query.includes("DELETE FROM telegram_updates")) {
                  const updateId = Number(values[0]);
                  const current = updates.get(updateId);
                  if (current?.status === "received") { updates.delete(updateId); return { meta: { changes: 1 } }; }
                  return { meta: { changes: 0 } };
                }
                if (query.includes("UPDATE telegram_updates SET status = 'processed'")) {
                  const updateId = Number(values[1]);
                  const current = updates.get(updateId);
                  if (current) current.status = "processed";
                }
                if (query.includes("INSERT INTO media_assets")) {
                  if (failFirstAssetInsert) { failFirstAssetInsert = false; throw new Error("simulated temporary D1 failure"); }
                  successfulAssetInserts += 1;
                }
                return { meta: { changes: 1 } };
              },
              async first<T>() {
                if (query.includes("FROM telegram_updates")) return (updates.get(Number(values[0])) ?? null) as T;
                if (query.includes("FROM users u JOIN")) return { tenantId: "tenant", workspaceId: "workspace" } as T;
                if (query.includes("FROM media_assets") && query.includes("tenant_id, workspace_id")) return null;
                if (query.includes("SELECT id FROM media_assets")) return { id: "asset" } as T;
                if (query.includes("FROM media_groups")) return null;
                return null;
              },
            };
          },
        };
      },
    } as never;
    const payload = JSON.stringify({ update_id: 99001, message: { message_id: 700, date: 1794873600, chat: { id: 123, type: "private" }, from: { id: 456 }, photo: [{ file_id: "photo-1" }] } });
    const env = { DB: db, TELEGRAM_WEBHOOK_SECRET: "expected", TELEGRAM_BOT_IDENTITY_ID: "bot-1" } as never;
    const request = () => app.request("/webhooks/telegram", { method: "POST", headers: { "content-type": "application/json", "X-Telegram-Bot-Api-Secret-Token": "expected" }, body: payload }, env);
    const failedAttempt = await request();
    const retriedAttempt = await request();
    const duplicateAfterCompletion = await request();
    expect(failedAttempt.status).toBe(503);
    expect(retriedAttempt.status).toBe(200);
    expect((await retriedAttempt.json()).data).toMatchObject({ accepted: true, duplicate: false, media: { handled: true, reason: "stored" } });
    expect(duplicateAfterCompletion.status).toBe(200);
    expect((await duplicateAfterCompletion.json()).data).toMatchObject({ duplicate: true, media: { handled: false, reason: "duplicate_update" } });
    expect(queries.filter((query) => query.includes("FROM users u JOIN"))).toHaveLength(2);
    expect(successfulAssetInserts).toBe(1);
  });

  it("allows the configured Mini App origin to read the readiness probe", async () => {
    const db = { prepare: () => ({ bind: () => ({ first: async () => ({ ready: 1 }) }) }) } as never;
    const origin = "https://telegram-ad-manager.pages.dev";
    const env = { DB: db, D1_SCHEMA_CONTRACT: "production-0009", TELEGRAM_BOT_TOKEN: "test-token", TELEGRAM_WEBHOOK_SECRET: "webhook-secret", TELEGRAM_BOT_IDENTITY_ID: "bot-1", SESSION_SECRET: "session-secret", R2_BUCKET: { put: async () => undefined, get: async () => null, delete: async () => undefined }, WEB_APP_ORIGIN: origin };
    const response = await app.request("/health/ready", { headers: { Origin: origin } }, env as never);
    expect(response.status).toBe(200);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(origin);

    const untrusted = await app.request("/health/ready", { headers: { Origin: "https://untrusted.example" } }, env as never);
    expect(untrusted.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("marks readiness blocked when the required R2 proof bucket is missing", async () => {
    const db = { prepare: () => ({ bind: () => ({ first: async () => ({ ready: 1 }) }) }) } as never;
    const baseEnv = { DB: db, D1_SCHEMA_CONTRACT: "production-0009", TELEGRAM_BOT_TOKEN: "test-token", TELEGRAM_WEBHOOK_SECRET: "webhook-secret", TELEGRAM_BOT_IDENTITY_ID: "bot-1", SESSION_SECRET: "session-secret", WEB_APP_ORIGIN: "https://telegram-ad-manager.pages.dev" };
    const blocked = await app.request("/health/ready", {}, baseEnv as never);
    expect(blocked.status).toBe(503);
    expect((await blocked.json()).blocking).toContain("r2");

    const ready = await app.request("/health/ready", {}, { ...baseEnv, R2_BUCKET: { put: async () => undefined, get: async () => null, delete: async () => undefined } } as never);
    expect(ready.status).toBe(200);
    expect((await ready.json()).ready).toBe(true);
  });

  it("reports missing session, origin, webhook, bot identity and production schema readiness dependencies", async () => {
    const db = { prepare: () => ({ bind: () => ({ first: async () => ({ ready: 1 }) }) }) } as never;
    const response = await app.request("/health/ready", {}, { DB: db, TELEGRAM_BOT_TOKEN: "test-token", R2_BUCKET: { put: async () => undefined, get: async () => null, delete: async () => undefined } } as never);
    expect(response.status).toBe(503);
    expect((await response.json()).blocking).toEqual(expect.arrayContaining(["session_secret", "web_app_origin", "telegram_webhook_secret", "telegram_bot_identity", "database_schema"]));
  });

  it("fails closed instead of using in-memory deduplication in production when webhook persistence is missing", async () => {
    const response = await app.request("/webhooks/telegram", { method: "POST", headers: { "content-type": "application/json", "X-Telegram-Bot-Api-Secret-Token": "expected" }, body: JSON.stringify({ update_id: 99002 }) }, { ENVIRONMENT: "production", TELEGRAM_WEBHOOK_SECRET: "expected" } as never);
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("WEBHOOK_PERSISTENCE_NOT_CONFIGURED");
  });
});
