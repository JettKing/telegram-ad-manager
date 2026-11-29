import { useEffect, useState } from "react";
import { Activity, ArrowLeft, RefreshCw, Search, ShieldCheck, UserCheck, UserX, Users, Layers3, Building2, History } from "lucide-react";
import { ApiError, authenticatePlatformAdmin, getPlatformAdminAudit, getPlatformAdminOverview, getPlatformAdminUsers, getPlatformAdminWorkspaces, logoutPlatformAdmin, setPlatformAdminUserStatus } from "./lib/api";
import type { PlatformAdminAuth, PlatformAdminOverview, PlatformAuditEvent, PlatformUser, PlatformWorkspace } from "./lib/api";

export default function PlatformAdmin() {
  const [auth, setAuth] = useState<PlatformAdminAuth | null>(null);
  const [overview, setOverview] = useState<PlatformAdminOverview | null>(null);
  const [users, setUsers] = useState<PlatformUser[]>([]);
  const [workspaces, setWorkspaces] = useState<PlatformWorkspace[]>([]);
  const [events, setEvents] = useState<PlatformAuditEvent[]>([]);
  const [userQuery, setUserQuery] = useState("");
  const [workspaceQuery, setWorkspaceQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyUser, setBusyUser] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function loadData(userSearch = userQuery, workspaceSearch = workspaceQuery) {
    setError("");
    const [summary, userList, workspaceList, audit] = await Promise.all([
      getPlatformAdminOverview(), getPlatformAdminUsers(userSearch), getPlatformAdminWorkspaces(workspaceSearch), getPlatformAdminAudit(100),
    ]);
    setOverview(summary);
    setUsers(userList.users);
    setWorkspaces(workspaceList.workspaces);
    setEvents(audit.events);
  }

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const identity = await authenticatePlatformAdmin();
        if (!active) return;
        setAuth(identity);
        await loadData("", "");
      } catch (reason) {
        if (active) setError(reason instanceof ApiError ? `[${reason.code}] ${reason.message}` : reason instanceof Error ? reason.message : "平台管理数据加载失败");
      } finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, []);

  async function refresh() {
    setNotice("");
    try { await loadData(); setNotice("数据已刷新"); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "刷新失败"); }
  }

  async function search() {
    setError("");
    try { await loadData(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "查询失败"); }
  }

  async function changeStatus(user: PlatformUser) {
    const status = user.status === "active" ? "suspended" : "active";
    const prompt = status === "suspended"
      ? `停用 ${user.displayName}（Telegram ID ${user.telegramUserId}）将立即撤销该用户的所有活动会话。确认继续？`
      : `恢复 ${user.displayName} 的平台账户访问？用户需要重新登录。`;
    if (!window.confirm(prompt)) return;
    setBusyUser(user.id); setError(""); setNotice("");
    try {
      await setPlatformAdminUserStatus(user.id, status);
      await loadData();
      setNotice(status === "suspended" ? "用户已停用，现有会话已撤销。" : "用户已恢复；需重新登录建立新会话。");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "用户状态修改失败"); }
    finally { setBusyUser(null); }
  }

  if (loading) return <div className="platform-admin-state"><div className="loader" /><strong>正在验证平台管理员身份…</strong><span>使用独立管理员会话验证，不继承工作空间角色。</span></div>;
  return <div className="platform-admin-shell">
    <header className="platform-admin-header">
      <a className="platform-back-link" href="/"><ArrowLeft size={16} />返回 TG Ad Manager</a>
      <div className="platform-brand"><div className="brand-mark">TG</div><div><div className="platform-kicker">LIMITED CONTROL PLANE · V1</div><h1>平台管理（基础版）</h1></div></div>
      <div className="platform-admin-identity"><ShieldCheck size={16} /><span>{auth?.admin.displayName ?? "未认证"}</span><button className="secondary-button small" onClick={() => { void logoutPlatformAdmin().finally(() => window.location.reload()); }}>退出</button></div>
    </header>
    <main className="platform-admin-content">
      <section className="platform-admin-intro"><div><div className="platform-kicker">PLATFORM ADMIN · LIMITED SCOPE</div><h2>平台管理基础视图</h2><p>当前仅提供全局基础指标、用户/工作空间搜索、平台审计和用户停用/恢复；不包含完整订阅/付款审核、系统错误/API 日志或系统运维控制。服务端仅依据 Telegram initData 与独立管理员白名单签发短期会话；本认证不创建或依赖任何工作空间成员身份。</p></div><button className="secondary-button" onClick={() => void refresh()}><RefreshCw size={15} />刷新数据</button></section>
      <div className="platform-limit-note" role="note"><strong>尚未完整交付：</strong>平台管理员 API/UI 已做本地 SQLite/Hono 验证，但 Worker API 尚未发布；线上平台管理接口当前不可用。迁移基线和兼容 staging 验证完成前不会部署相关 SaaS migration。</div>
      {error && <div className="error-banner" role="alert">{error}</div>}
      {notice && <div className="platform-notice" role="status">{notice}</div>}
      {overview && <section className="platform-metrics">
        <Metric icon={Users} label="注册用户" value={overview.totalUsers} hint={`${overview.activeUsers} 个可用账户`} />
        <Metric icon={Building2} label="租户" value={overview.totalTenants} hint="全部 tenant" />
        <Metric icon={Layers3} label="工作空间" value={overview.totalWorkspaces} hint={`${overview.activeWorkspaces} 个活跃`} />
        <Metric icon={Activity} label="有效订阅" value={overview.activeSubscriptionsByPlan.reduce((sum, item) => sum + item.count, 0)} hint={overview.activeSubscriptionsByPlan.map((item) => `${item.planCode.toUpperCase()} ${item.count}`).join(" · ") || "暂无有效订阅"} />
      </section>}
      <section className="platform-admin-grid">
        <article className="panel platform-panel">
          <PanelHeading icon={Users} title="SaaS 用户" detail={`${users.length} 条结果`} />
          <div className="platform-search"><input aria-label="搜索用户" value={userQuery} onChange={(event) => setUserQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void search(); }} placeholder="Telegram ID、用户名或显示名称" /><button className="secondary-button small" onClick={() => void search()}><Search size={14} />搜索</button></div>
          {users.length ? <div className="platform-list">{users.map((user) => <div className="platform-row" key={user.id}><div className="platform-row-copy"><strong>{user.displayName}</strong><span>{user.username ? `@${user.username.replace(/^@/, "")}` : `Telegram ID ${user.telegramUserId}`}</span><small>注册：{formatDate(user.createdAt)} · 最近登录：{user.lastSeenAt ? formatDate(user.lastSeenAt) : "无记录"}</small></div><div className="platform-row-actions"><span className={`platform-status ${user.status}`}>{user.status === "active" ? "正常" : "已停用"}</span><button className="secondary-button small" disabled={busyUser !== null} onClick={() => void changeStatus(user)}>{user.status === "active" ? <><UserX size={14} />停用</> : <><UserCheck size={14} />恢复</>}</button></div></div>)}</div> : <Empty text="没有匹配的用户。" />}
        </article>
        <article className="panel platform-panel">
          <PanelHeading icon={Layers3} title="工作空间" detail={`${workspaces.length} 条结果`} />
          <div className="platform-search"><input aria-label="搜索工作空间" value={workspaceQuery} onChange={(event) => setWorkspaceQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void search(); }} placeholder="工作空间或租户名称" /><button className="secondary-button small" onClick={() => void search()}><Search size={14} />搜索</button></div>
          {workspaces.length ? <div className="platform-list">{workspaces.map((workspace) => <div className="platform-row" key={workspace.workspaceId}><div className="platform-row-copy"><strong>{workspace.workspaceName}</strong><span>{workspace.tenantName} · {workspace.tenantId}</span><small>{workspace.memberCount} 位活跃成员 · {workspace.workspaceStatus === "active" ? "工作空间正常" : workspace.workspaceStatus}</small></div><div className="platform-row-actions"><span className="platform-status">{workspace.planCode?.toUpperCase() ?? "无订阅"}</span><small>{workspace.subscriptionStatus ?? "—"}</small></div></div>)}</div> : <Empty text="没有匹配的工作空间。" />}
        </article>
      </section>
      <section className="panel platform-panel platform-audit-panel">
        <PanelHeading icon={History} title="平台操作审计" detail={`最近 ${events.length} 条`} />
        {events.length ? <div className="platform-list">{events.map((event) => <div className="platform-row" key={event.id}><div className="platform-row-copy"><strong>{event.action}</strong><span>{event.entityType} · {event.entityId}{event.tenantId ? ` · tenant ${event.tenantId}` : ""}</span><small>操作者 Telegram ID：{event.actorAdminId ?? event.actorUserId ?? "系统"} · {formatDate(event.createdAt)}</small></div><div className="platform-row-copy"><small>变更前：{event.before ?? "—"}</small><small>变更后：{event.after ?? "—"}</small></div></div>)}</div> : <Empty text="平台审计事件会显示在这里。" />}
      </section>
      <footer className="platform-admin-footer">后台使用受限 API；页面数据与按钮状态不构成授权依据，所有读写操作均由服务端校验并留痕。</footer>
    </main>
  </div>;
}

function Metric({ icon: Icon, label, value, hint }: { icon: typeof Users; label: string; value: number; hint: string }) {
  return <article className="platform-metric"><Icon size={18} /><span>{label}</span><strong>{value.toLocaleString()}</strong><small>{hint}</small></article>;
}
function PanelHeading({ icon: Icon, title, detail }: { icon: typeof Users; title: string; detail: string }) {
  return <div className="platform-panel-heading"><div><Icon size={17} /><h3>{title}</h3></div><span>{detail}</span></div>;
}
function Empty({ text }: { text: string }) { return <div className="platform-empty">{text}</div>; }
function formatDate(value: string) { const date = new Date(value); return Number.isNaN(date.getTime()) ? value : date.toLocaleString("zh-CN"); }
