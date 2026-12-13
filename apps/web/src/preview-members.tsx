import { createRoot } from "react-dom/client";
import Members from "./Members";
import "./styles.css";

const members = [
  { userId: "u-owner", telegramUserId: "10001", username: "zhangsan", displayName: "张三", role: "owner", status: "active", joinedAt: "2026-09-18T02:10:00.000Z", lastSeenAt: "2026-12-13T19:42:00.000Z" },
  { userId: "u-finance", telegramUserId: "10002", username: "lisi", displayName: "李四", role: "finance", status: "active", joinedAt: "2026-10-02T06:20:00.000Z", lastSeenAt: "2026-12-13T11:05:00.000Z" },
  { userId: "u-manager", telegramUserId: "10003", displayName: "王五", role: "manager", status: "active", joinedAt: "2026-10-21T08:30:00.000Z", lastSeenAt: "2026-12-12T15:18:00.000Z" },
  { userId: "u-editor", telegramUserId: "10004", username: "zhaoliu", displayName: "赵六", role: "editor", status: "suspended", joinedAt: "2026-11-05T03:00:00.000Z", lastSeenAt: "2026-12-08T09:26:00.000Z" },
  { userId: "u-viewer", telegramUserId: "10005", username: "chenqi", displayName: "陈七", role: "viewer", status: "active", joinedAt: "2026-11-19T07:45:00.000Z", lastSeenAt: "2026-12-10T13:02:00.000Z" },
];

const invitations = [
  { id: "invite-1", telegramUserId: "88001234", role: "manager", status: "pending", invitedByUserId: "u-owner", invitedByName: "张三", expiresAt: "2026-12-20T04:20:00.000Z", createdAt: "2026-12-13T04:20:00.000Z" },
  { id: "invite-2", telegramUserId: "88005678", role: "viewer", status: "pending", invitedByUserId: "u-owner", invitedByName: "张三", expiresAt: "2026-12-19T08:00:00.000Z", createdAt: "2026-12-12T08:00:00.000Z" },
];

const incoming = [
  { id: "incoming-1", tenantId: "tenant-2", tenantName: "杭州内容工作室", workspaceId: "workspace-2", workspaceName: "杭州内容工作室", role: "manager", invitedByUserId: "u-lin", invitedByName: "林一", expiresAt: "2026-12-21T02:30:00.000Z", createdAt: "2026-12-14T02:30:00.000Z" },
];

function ok(data: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify({ ok: true, data }), { status, headers: { "Content-Type": "application/json" } }));
}

const realFetch = window.fetch.bind(window);
window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  const method = (init?.method ?? "GET").toUpperCase();
  if (url.includes("/api/v1/workspace/members") && !url.includes("member-invitations") && method === "GET") return ok({ members });
  if (url.includes("/api/v1/workspace/members/") && method === "PATCH") return ok({ updated: true });
  if (url.includes("/api/v1/workspace/member-invitations") && url.endsWith("/cancel")) return ok({ cancelled: true, invitationId: "invite-2" });
  if (url.includes("/api/v1/workspace/member-invitations") && method === "GET") return ok({ invitations });
  if (url.includes("/api/v1/workspace/member-invitations") && method === "POST") return ok({ invitationId: "invite-new", status: "pending", expiresAt: "2026-12-21T04:20:00.000Z" }, 201);
  if (url.includes("/api/v1/member-invitations") && method === "GET") return ok({ invitations: incoming });
  if (url.includes("/api/v1/subscription") && method === "GET") {
    return ok({
      subscription: { id: "sub-1", tenant_id: "tenant-1", workspace_id: "workspace-1", plan_id: "plan-pro", code: "pro", name: "专业版", status: "active", current_period_start: "2026-12-01T00:00:00.000Z", current_period_end: "2027-01-01T00:00:00.000Z", cancel_at_period_end: 0, read_only_after_expiry: 0 },
      plans: [],
      periodKey: "2026-12",
      entitlements: [
        { entitlement_key: "max_members", limit_value: 5, enabled: 1, usedValue: 4 },
        { entitlement_key: "max_channels", limit_value: 10, enabled: 1, usedValue: 3 },
      ],
    });
  }
  return realFetch(input, init);
};

createRoot(document.getElementById("root")!).render(
  <div className="app-shell">
    <main className="main-content">
      <header className="topbar">
        <div className="breadcrumb"><span>运营工作台</span><span>›</span><strong>团队与权限</strong></div>
        <div className="topbar-actions"><div className="connection-pill"><span className="status-dot online" /><span className="connection-label">基础依赖可用</span></div><div className="profile-chip">张</div></div>
      </header>
      <div className="content-wrap">
        <section className="page-heading">
          <div><div className="eyebrow">内容增长工作室</div><h1>团队与权限</h1><p>管理工作空间成员、邀请和访问权限</p></div>
        </section>
        <Members role="owner" currentUserId="u-owner" workspaceName="内容增长工作室" />
      </div>
    </main>
  </div>,
);

const view = new URLSearchParams(window.location.search).get("view");
if (view) {
  window.setTimeout(() => {
    if (view === "invite") document.querySelector<HTMLButtonElement>(".members-invite-button")?.click();
    if (view === "invitations") document.getElementById("members-tab-invitations")?.click();
  }, 400);
}
