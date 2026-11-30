import { describe, expect, it } from "vitest";
import type { D1Like } from "@tg-ad-manager/telegram";
import { renderTelegramDataCommand } from "../apps/api/src/telegram-bot-commands";

interface WorkspaceFixture {
  userId: string;
  displayName: string;
  tenantId: string;
  tenantName: string;
  workspaceId: string;
  workspaceName: string;
  role: string;
}

function fakeDb(workspaces: WorkspaceFixture[], rowsByTable: Record<string, unknown[]> = {}, currentSubscription: unknown = null, failWhen?: string) {
  const calls: Array<{ sql: string; values: unknown[] }> = [];
  const db = {
    prepare(sql: string) {
      return {
        bind(...values: unknown[]) {
          return {
            async all<T>() {
              calls.push({ sql, values });
              if (failWhen && sql.includes(failWhen)) throw new Error("simulated D1 read failure");
              if (sql.includes("FROM users u")) return { results: workspaces as T[] };
              const key = Object.keys(rowsByTable).find((candidate) => sql.includes(candidate));
              return { results: (key ? rowsByTable[key] ?? [] : []) as T[] };
            },
            async first<T>() {
              calls.push({ sql, values });
              if (sql.includes("FROM workspace_subscriptions ws")) return currentSubscription as T | null;
              return null;
            },
          };
        },
      };
    },
  } as unknown as D1Like;
  return { db, calls };
}

const oneWorkspace = (role = "viewer"): WorkspaceFixture[] => [{ userId: "user-secret", displayName: "Alice Example", tenantId: "tenant-secret", tenantName: "Acme", workspaceId: "workspace-secret", workspaceName: "Growth", role }];

describe("Telegram Bot data commands", () => {
  it("lists only the caller's active workspaces with safe names and no internal IDs", async () => {
    const { db, calls } = fakeDb([
      ...oneWorkspace("owner"),
      { userId: "user-secret", displayName: "Alice Example", tenantId: "tenant-secret-2", tenantName: "Second tenant", workspaceId: "workspace-secret-2", workspaceName: "Support", role: "finance" },
    ]);
    const reply = await renderTelegramDataCommand(db, "account", "123456789");
    expect(reply).toContain("Alice Example");
    expect(reply).toContain("1. Acme / Growth — 所有者");
    expect(reply).toContain("2. Second tenant / Support — 财务");
    expect(reply).not.toContain("user-secret");
    expect(reply).not.toContain("tenant-secret");
    expect(reply).not.toContain("workspace-secret");
    expect(calls[0].sql).toContain("u.telegram_user_id = ? AND u.is_active = 1");
    expect(calls[0].sql).toContain("tm.status = 'active'");
    expect(calls[0].sql).toContain("wm.status = 'active'");
    expect(calls[0].sql).toContain("t.status = 'active'");
    expect(calls[0].sql).toContain("ORDER BY t.created_at, t.id, w.created_at, w.id");
    expect(calls[0].values).toEqual(["123456789"]);
  });

  it("paginates large workspace lists without changing global selection numbers", async () => {
    const workspaces = Array.from({ length: 11 }, (_, index) => ({ userId: "user-secret", displayName: "Alice", tenantId: `tenant-${index + 1}`, tenantName: `Tenant ${index + 1}`, workspaceId: `workspace-${index + 1}`, workspaceName: `Workspace ${index + 1}`, role: "viewer" }));
    const { db } = fakeDb(workspaces);
    const firstPage = await renderTelegramDataCommand(db, "account", "123456789");
    const secondPage = await renderTelegramDataCommand(db, "account", "123456789", "2");
    expect(firstPage).toContain("第 1/2 页");
    expect(firstPage).toContain("/account 2");
    expect(firstPage).not.toContain("11. Tenant 11");
    expect(secondPage).toContain("第 2/2 页");
    expect(secondPage).toContain("11. Tenant 11 / Workspace 11");
  });

  it("requires explicit workspace selection when identity has multiple memberships", async () => {
    const { db, calls } = fakeDb([
      ...oneWorkspace("viewer"),
      { userId: "user-secret", displayName: "Alice Example", tenantId: "tenant-secret-2", tenantName: "Second tenant", workspaceId: "workspace-secret-2", workspaceName: "Support", role: "viewer" },
    ]);
    const reply = await renderTelegramDataCommand(db, "channels", "123456789");
    expect(reply).toContain("多个可用工作空间");
    expect(reply).toContain("/account");
    expect(calls.some((call) => call.sql.includes("FROM telegram_channels"))).toBe(false);
  });

  it("uses the selected membership scope and returns only approved channel display fields", async () => {
    const { db, calls } = fakeDb([
      ...oneWorkspace("viewer"),
      { userId: "user-secret", displayName: "Alice Example", tenantId: "tenant-secret-2", tenantName: "Second tenant", workspaceId: "workspace-secret-2", workspaceName: "Support", role: "viewer" },
    ], {
      "FROM telegram_channels c LEFT JOIN": [{ id: "channel-internal", tenant_id: "tenant-secret-2", workspace_id: "workspace-secret-2", telegram_chat_id: "-100secret", title: "Support Updates", username: "support_news", status: "active", can_post: 1, can_pin: 1, can_delete: 0, last_verified_at: "2026-11-30T00:00:00.000Z" }],
    });
    const reply = await renderTelegramDataCommand(db, "channels", "123456789", "2");
    expect(reply).toContain("Support Updates (@support_news) — 正常");
    expect(reply).not.toContain("channel-internal");
    expect(reply).not.toContain("-100secret");
    const query = calls.find((call) => call.sql.includes("FROM telegram_channels c LEFT JOIN"));
    expect(query?.values).toEqual(["tenant-secret-2", "workspace-secret-2"]);
  });

  it("redacts order financials for roles without finance:read and formats them for finance", async () => {
    const order = { id: "order-internal", order_no: "TG-20261130-ABC12345", customer_id: "customer-secret", channel_id: "channel-secret", package_id: "package-secret", amount_minor: 12345, discount_minor: 0, receivable_minor: 12345, currency: "CNY", currency_scale: 2, payment_status: "paid", status: "paid", content_json: "private content", created_at: "2026-11-30T00:00:00.000Z", updated_at: "2026-11-30T00:00:00.000Z" };
    const viewerDb = fakeDb(oneWorkspace("viewer"), { "FROM ad_orders WHERE tenant_id = ? AND workspace_id = ?": [order] });
    const viewerReply = await renderTelegramDataCommand(viewerDb.db, "orders", "123456789");
    expect(viewerReply).toContain("TG-20261130-ABC12345");
    expect(viewerReply).not.toContain("¥123.45");
    expect(viewerReply).not.toContain("已确认");
    expect(viewerReply).not.toContain("已付款");
    expect(viewerReply).not.toContain("customer-secret");
    expect(viewerReply).not.toContain("private content");
    expect(viewerDb.calls.find((call) => call.sql.includes("FROM ad_orders"))?.values).toEqual(["tenant-secret", "workspace-secret"]);

    const financeDb = fakeDb(oneWorkspace("finance"), { "FROM ad_orders WHERE tenant_id = ? AND workspace_id = ?": [order] });
    const financeReply = await renderTelegramDataCommand(financeDb.db, "orders", "123456789");
    expect(financeReply).toContain("¥123.45");
    expect(financeReply).toContain("已确认");
    expect(financeReply).toContain("已付款");
  });

  it("returns a bounded media summary without Telegram file IDs, captions, or internal linkage", async () => {
    const { db, calls } = fakeDb(oneWorkspace("viewer"), {
      "FROM creative_media WHERE tenant_id = ? AND workspace_id = ?": [{ id: "asset-internal", media_type: "photo", file_id: "telegram-file-secret", file_unique_id: "unique-secret", caption: "private caption", review_status: "pending", created_at: "2026-11-30T00:00:00.000Z" }],
    });
    const reply = await renderTelegramDataCommand(db, "media", "123456789");
    expect(reply).toContain("图片 — 待审核");
    expect(reply).not.toContain("telegram-file-secret");
    expect(reply).not.toContain("unique-secret");
    expect(reply).not.toContain("private caption");
    expect(reply).not.toContain("asset-internal");
    expect(calls.find((call) => call.sql.includes("FROM creative_media"))?.values).toEqual(["tenant-secret", "workspace-secret"]);
  });

  it("shows plan catalogue and current state using read-only production subscription queries", async () => {
    const { db, calls } = fakeDb(oneWorkspace("viewer"), {
      "FROM saas_subscription_plans": [{ id: "plan-internal", code: "pro", name: "PRO", description: "Pro plan", is_active: 1, version: 1 }],
      "FROM saas_subscription_prices": [{ plan_id: "plan-internal", billing_period: "monthly", amount_minor: 9900, currency: "CNY" }],
      "FROM saas_plan_entitlements": [{ plan_id: "plan-internal", entitlement_key: "monthly_orders", limit_value: 500, enabled: 1 }],
    }, { id: "subscription-internal", tenant_id: "tenant-secret", workspace_id: "workspace-secret", plan_id: "plan-internal", code: "pro", name: "PRO", status: "active", current_period_start: "2026-11-01T00:00:00.000Z", current_period_end: "2026-12-01T00:00:00.000Z", cancel_at_period_end: 0, read_only_after_expiry: 1 });
    const reply = await renderTelegramDataCommand(db, "plan", "123456789");
    expect(reply).toContain("当前方案：PRO（有效）");
    expect(reply).toContain("可用方案：");
    expect(reply).toContain("PRO — 月¥99.00");
    expect(reply).toContain("不收款");
    expect(reply).not.toContain("subscription-internal");
    expect(reply).not.toContain("tenant-secret");
    expect(calls.find((call) => call.sql.includes("FROM workspace_subscriptions ws"))?.values).toEqual(["tenant-secret", "workspace-secret", expect.any(String)]);
    expect(calls.some((call) => /^\s*(INSERT|UPDATE|DELETE)/i.test(call.sql))).toBe(false);
  });

  it("requires Mini App account linkage before showing workspace data", async () => {
    const { db } = fakeDb([]);
    const reply = await renderTelegramDataCommand(db, "channels", "123456789");
    expect(reply).toContain("尚未关联可用工作空间");
    expect(reply).toContain("Open");
  });

  it("distinguishes an empty scoped channel list from a D1 query failure", async () => {
    const empty = fakeDb(oneWorkspace("viewer"), { "FROM telegram_channels c LEFT JOIN": [] });
    const emptyReply = await renderTelegramDataCommand(empty.db, "channels", "123456789");
    expect(emptyReply).toContain("尚未绑定频道");

    const failed = fakeDb(oneWorkspace("viewer"), {}, null, "FROM telegram_channels c LEFT JOIN");
    await expect(renderTelegramDataCommand(failed.db, "channels", "123456789")).rejects.toThrow("simulated D1 read failure");
  });
});
