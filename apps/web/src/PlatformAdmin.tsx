import { useEffect, useState } from "react";
import { Activity, ArrowLeft, RefreshCw, Search, ShieldCheck, UserCheck, UserX, Users, Layers3, Building2, History, CreditCard, CheckCircle2, Eye, XCircle, CalendarPlus, Pause, Play, Ban, LayoutDashboard, ReceiptText, UsersRound, FileClock, ChevronRight, Menu, X } from "lucide-react";
import { ApiError, authenticatePlatformAdmin, getPlatformAdminAudit, getPlatformAdminOverview, getPlatformAdminUsers, getPlatformAdminWorkspaces, getPlatformAdminCheckoutRequests, getPlatformAdminSubscriptions, managePlatformAdminSubscription, openPlatformAdminCheckoutProof, reviewPlatformAdminCheckout, logoutPlatformAdmin, setPlatformAdminUserStatus } from "./lib/api";
import type { PlatformAdminAuth, PlatformAdminOverview, PlatformAuditEvent, PlatformUser, PlatformWorkspace, PlatformCheckoutRequest, PlatformSaasSubscription, PlatformSubscriptionAction } from "./lib/api";

export default function PlatformAdmin() {
  const [auth, setAuth] = useState<PlatformAdminAuth | null>(null);
  const [overview, setOverview] = useState<PlatformAdminOverview | null>(null);
  const [users, setUsers] = useState<PlatformUser[]>([]);
  const [workspaces, setWorkspaces] = useState<PlatformWorkspace[]>([]);
  const [events, setEvents] = useState<PlatformAuditEvent[]>([]);
  const [checkoutRequests, setCheckoutRequests] = useState<PlatformCheckoutRequest[]>([]);
  const [checkoutFilter, setCheckoutFilter] = useState<"pending" | "all">("pending");
  const [checkoutNotes, setCheckoutNotes] = useState<Record<string, string>>({});
  const [subscriptions, setSubscriptions] = useState<PlatformSaasSubscription[]>([]);
  const [subscriptionFilter, setSubscriptionFilter] = useState<"current" | "all">("current");
  const [activeSection, setActiveSection] = useState<"overview" | "reviews" | "subscriptions" | "directory" | "audit">("overview");
  const [subscriptionNotes, setSubscriptionNotes] = useState<Record<string, string>>({});
  const [subscriptionPlans, setSubscriptionPlans] = useState<Record<string, string>>({});
  const [userQuery, setUserQuery] = useState("");
  const [workspaceQuery, setWorkspaceQuery] = useState("");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyUser, setBusyUser] = useState<string | null>(null);
  const [busyCheckout, setBusyCheckout] = useState<string | null>(null);
  const [busySubscription, setBusySubscription] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function loadData(userSearch = userQuery, workspaceSearch = workspaceQuery, checkoutStatus = checkoutFilter, subscriptionsStatus = subscriptionFilter) {
    setError("");
    const [summary, userList, workspaceList, audit, checkoutQueue, subscriptionQueue] = await Promise.all([
      getPlatformAdminOverview(), getPlatformAdminUsers(userSearch), getPlatformAdminWorkspaces(workspaceSearch), getPlatformAdminAudit(100), getPlatformAdminCheckoutRequests(checkoutStatus, 100), getPlatformAdminSubscriptions(subscriptionsStatus, 200),
    ]);
    setOverview(summary);
    setUsers(userList.users);
    setWorkspaces(workspaceList.workspaces);
    setEvents(audit.events);
    setCheckoutRequests(checkoutQueue.requests);
    setSubscriptions(subscriptionQueue.subscriptions);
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

  useEffect(() => {
    document.documentElement.classList.toggle("mobile-drawer-open", mobileOpen);
    document.body.classList.toggle("mobile-drawer-open", mobileOpen);
    return () => {
      document.documentElement.classList.remove("mobile-drawer-open");
      document.body.classList.remove("mobile-drawer-open");
    };
  }, [mobileOpen]);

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

  async function reviewCheckout(request: PlatformCheckoutRequest, decision: "approved" | "rejected") {
    const note = (checkoutNotes[request.requestId] ?? "").trim();
    if (!note) { setError("请填写审核备注；通过时记录系统外核账依据，驳回时说明原因。"); return; }
    const amount = formatMinor(request.amountMinor, request.currency);
    const prompt = decision === "approved"
      ? `请确认已通过银行/转账等系统外方式核实收到 ${amount}。批准后会将申请标记为已付款、激活订阅并登记 SaaS 收入流水。继续？`
      : `确认驳回 ${request.workspaceName ?? request.workspaceId} 的 ${request.planCode.toUpperCase()} 订阅申请？`;
    if (!window.confirm(prompt)) return;
    setBusyCheckout(request.requestId); setError(""); setNotice("");
    try {
      await reviewPlatformAdminCheckout(request.requestId, decision, note);
      await loadData();
      setCheckoutNotes((current) => ({ ...current, [request.requestId]: "" }));
      setNotice(decision === "approved" ? "申请已批准，订阅已激活并记入 SaaS 账本。" : "申请已驳回，审核备注已记录。");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "订阅申请审核失败"); }
    finally { setBusyCheckout(null); }
  }

  async function previewCheckoutProof(request: PlatformCheckoutRequest) {
    setError("");
    try { await openPlatformAdminCheckoutProof(request.requestId); }
    catch (reason) { setError(reason instanceof ApiError ? `[${reason.code}] ${reason.message}` : reason instanceof Error ? reason.message : "付款凭证预览失败"); }
  }

  async function manageSubscription(subscription: PlatformSaasSubscription, action: PlatformSubscriptionAction) {
    const note = (subscriptionNotes[subscription.subscriptionId] ?? "").trim();
    if (!note) { setError("请填写订阅人工操作原因；该原因将进入订阅事件和平台审计。"); return; }
    const actionLabel = action.action === "extend" ? `延长 ${action.days} 天` : action.action === "change_plan" ? `调整为 ${action.planCode.toUpperCase()} 计划` : action.action === "pause" ? "暂停订阅并冻结权益" : action.action === "resume" ? "恢复订阅" : "立即取消订阅";
    const prompt = action.action === "cancel"
      ? `确认立即取消 ${subscription.workspaceName ?? subscription.workspaceId} 的 ${subscription.planCode.toUpperCase()} 订阅？这不是退款，已收费用不会自动退回。`
      : `确认${actionLabel}：${subscription.workspaceName ?? subscription.workspaceId}（${subscription.planCode.toUpperCase()}）？`;
    if (!window.confirm(prompt)) return;
    setBusySubscription(subscription.subscriptionId); setError(""); setNotice("");
    try {
      await managePlatformAdminSubscription(subscription.subscriptionId, action, note);
      await loadData(userQuery, workspaceQuery, checkoutFilter, subscriptionFilter);
      setSubscriptionNotes((current) => ({ ...current, [subscription.subscriptionId]: "" }));
      setNotice(`订阅人工操作已完成：${actionLabel}；已写入订阅事件与平台审计。`);
    } catch (reason) { setError(reason instanceof ApiError ? `[${reason.code}] ${reason.message}` : reason instanceof Error ? reason.message : "订阅人工操作失败"); }
    finally { setBusySubscription(null); }
  }

  if (loading) return <div className="platform-admin-state"><div className="loader" /><strong>正在验证平台管理员身份…</strong><span>使用独立管理员会话验证，不继承工作空间角色。</span></div>;
  return <div className="app-shell platform-admin-shell">
    <aside className={`sidebar ${mobileOpen ? "sidebar-open" : ""}`}>
      <div className="brand-block"><div className="brand-mark">TG</div><div><div className="brand-name">TG Ad Manager</div><div className="brand-caption">平台运营控制台</div></div><button className="icon-button mobile-close" onClick={() => setMobileOpen(false)} aria-label="关闭导航"><X size={18} /></button></div>
      <div className="workspace-switcher"><div className="workspace-avatar"><ShieldCheck size={16} /></div><div className="workspace-copy"><strong>平台管理</strong><span>受限管理员空间</span></div></div>
      <nav className="main-nav" aria-label="平台管理导航">
        <PlatformNavItem active={activeSection === "overview"} icon={LayoutDashboard} label="概览" onClick={() => { setActiveSection("overview"); setMobileOpen(false); }} />
        <PlatformNavItem active={activeSection === "reviews"} icon={ReceiptText} label="付款审核" count={checkoutRequests.length} onClick={() => { setActiveSection("reviews"); setMobileOpen(false); }} />
        <PlatformNavItem active={activeSection === "subscriptions"} icon={CalendarPlus} label="订阅管理" count={subscriptions.length} onClick={() => { setActiveSection("subscriptions"); setMobileOpen(false); }} />
        <PlatformNavItem active={activeSection === "directory"} icon={UsersRound} label="用户与空间" onClick={() => { setActiveSection("directory"); setMobileOpen(false); }} />
        <PlatformNavItem active={activeSection === "audit"} icon={FileClock} label="操作审计" onClick={() => { setActiveSection("audit"); setMobileOpen(false); }} />
      </nav>
      <div className="sidebar-footer"><a className="nav-item muted" href="/"><ArrowLeft size={17} /><span>返回运营工作台</span></a><div className="operator-card"><div className="operator-avatar">{(auth?.admin.displayName ?? "管").slice(0, 1)}</div><div><strong>{auth?.admin.displayName ?? "平台管理员"}</strong><span>已认证 · restricted</span></div></div><button className="nav-item muted" onClick={() => { void logoutPlatformAdmin().finally(() => window.location.reload()); }}><ShieldCheck size={17} /><span>退出管理员</span></button></div>
    </aside>
    {mobileOpen && <button className="mobile-backdrop" onClick={() => setMobileOpen(false)} aria-label="关闭导航" />}
    <main className="main-content">
      <header className="topbar"><button className="icon-button mobile-menu" onClick={() => setMobileOpen(true)} aria-label="打开导航"><Menu size={20} /></button><div className="breadcrumb"><span>平台控制台</span><ChevronRight size={15} /><strong>{platformSectionLabel(activeSection)}</strong></div><div className="topbar-actions"><div className="connection-pill"><span className="status-dot online" />管理员会话</div><div className="profile-chip">{(auth?.admin.displayName ?? "管").slice(0, 1)}</div></div></header>
      <div className="content-wrap">
      <section className="page-heading platform-admin-intro"><div><div className="eyebrow">PLATFORM ADMIN</div><h1>{platformSectionLabel(activeSection)}</h1><p>{platformSectionDescription(activeSection)}</p></div><button className="secondary-button toolbar-action-button" onClick={() => void refresh()}><RefreshCw size={15} />刷新数据</button></section>
      <nav className="platform-mobile-tabs" aria-label="平台管理模块"><MobileTab active={activeSection === "overview"} icon={LayoutDashboard} label="概览" onClick={() => setActiveSection("overview")} /><MobileTab active={activeSection === "reviews"} icon={ReceiptText} label="审核" count={checkoutRequests.length} onClick={() => setActiveSection("reviews")} /><MobileTab active={activeSection === "subscriptions"} icon={CalendarPlus} label="订阅" count={subscriptions.length} onClick={() => setActiveSection("subscriptions")} /><MobileTab active={activeSection === "directory"} icon={UsersRound} label="目录" onClick={() => setActiveSection("directory")} /><MobileTab active={activeSection === "audit"} icon={FileClock} label="审计" onClick={() => setActiveSection("audit")} /></nav>
      <details className="platform-limit-details"><summary>查看人工核账边界</summary><div className="platform-limit-note" role="note">付款凭证只能辅助核验，不能证明资金已到账；批准前必须通过系统外方式核实。暂停、恢复、延长、改计划及取消会记录订阅事件和平台审计。</div></details>
      {error && <div className="error-banner" role="alert">{error}</div>}
      {notice && <div className="platform-notice" role="status">{notice}</div>}
      {overview && <section className={`platform-metrics platform-mobile-section ${activeSection === "overview" ? "is-mobile-active" : ""}`} data-mobile-section="overview">
        <Metric icon={Users} label="注册用户" value={overview.totalUsers} hint={`${overview.activeUsers} 个可用账户`} />
        <Metric icon={Building2} label="租户" value={overview.totalTenants} hint="全部 tenant" />
        <Metric icon={Layers3} label="工作空间" value={overview.totalWorkspaces} hint={`${overview.activeWorkspaces} 个活跃`} />
        <Metric icon={Activity} label="有效订阅" value={overview.activeSubscriptionsByPlan.reduce((sum, item) => sum + item.count, 0)} hint={overview.activeSubscriptionsByPlan.map((item) => `${item.planCode.toUpperCase()} ${item.count}`).join(" · ") || "暂无有效订阅"} />
      </section>}
      <section className={`panel platform-panel platform-checkout-panel platform-mobile-section ${activeSection === "reviews" ? "is-mobile-active" : ""}`} data-mobile-section="reviews">
        <PanelHeading icon={CreditCard} title="订阅付款申请审核" detail={`${checkoutRequests.length} 条结果`} />
        <div className="platform-checkout-toolbar"><label>申请状态<select aria-label="筛选订阅申请状态" value={checkoutFilter} onChange={(event) => { const status = event.target.value as "pending" | "all"; setCheckoutFilter(status); void loadData(userQuery, workspaceQuery, status).catch((reason) => setError(reason instanceof Error ? reason.message : "申请队列加载失败")); }}><option value="pending">待审核</option><option value="all">全部申请</option></select></label><span>仅通过系统外核账后批准</span></div>
        {checkoutRequests.length ? <div className="platform-checkout-list">{checkoutRequests.map((request) => <article className="platform-checkout-item" key={request.requestId}>
          <div className="platform-checkout-head"><div className="platform-row-copy"><strong>{request.planName} · {formatMinor(request.amountMinor, request.currency)}</strong><span>{request.workspaceName ?? request.workspaceId} · {request.tenantName ?? request.tenantId}</span><small>{request.billingPeriod === "yearly" ? "年付" : request.billingPeriod === "lifetime" ? "终身" : "月付"} · 申请人：{request.requesterDisplayName ?? "未知用户"}{request.requesterTelegramUserId ? `（Telegram ID ${request.requesterTelegramUserId}）` : ""} · {formatDate(request.createdAt)}</small><small>付款参考：{request.paymentReference ?? "未提交"} · 凭证记录：{request.hasProof ? "已提交（仅平台管理员可预览）" : "无"}</small>{request.reviewNote && <small>审核备注：{request.reviewNote}</small>}</div><span className={`platform-status ${request.status === "pending" ? "pending" : request.status}`}>{checkoutStatusLabel(request.status)}</span></div>
          {request.hasProof === 1 && <div className="platform-review-actions"><button className="secondary-button small" onClick={() => void previewCheckoutProof(request)}><Eye size={14} />查看付款凭证</button></div>}
          {request.status === "pending" && <><textarea className="platform-checkout-note" aria-label={`审核备注 ${request.requestId}`} value={checkoutNotes[request.requestId] ?? ""} onChange={(event) => setCheckoutNotes((current) => ({ ...current, [request.requestId]: event.target.value }))} maxLength={500} placeholder="必填：记录系统外到账核验依据，或驳回原因（最多 500 字）" /><div className="platform-review-actions"><button className="secondary-button small platform-reject-button" disabled={busyCheckout !== null} onClick={() => void reviewCheckout(request, "rejected")}><XCircle size={14} />驳回</button><button className="secondary-button small platform-approve-button" disabled={busyCheckout !== null} onClick={() => void reviewCheckout(request, "approved")}><CheckCircle2 size={14} />核实到账并开通</button></div></>}
        </article>)}</div> : <Empty text={checkoutFilter === "pending" ? "当前没有待审核的订阅申请。" : "没有订阅申请记录。"} />}
      </section>
      <section className={`panel platform-panel platform-checkout-panel platform-mobile-section ${activeSection === "subscriptions" ? "is-mobile-active" : ""}`} data-mobile-section="subscriptions">
        <PanelHeading icon={CalendarPlus} title="订阅生命周期管理" detail={`${subscriptions.length} 条结果`} />
        <div className="platform-checkout-toolbar"><label>订阅范围<select aria-label="筛选订阅范围" value={subscriptionFilter} onChange={(event) => { const status = event.target.value as "current" | "all"; setSubscriptionFilter(status); void loadData(userQuery, workspaceQuery, checkoutFilter, status).catch((reason) => setError(reason instanceof Error ? reason.message : "订阅列表加载失败")); }}><option value="current">当前订阅</option><option value="all">全部订阅</option></select></label><span>每项操作均需填写原因并写入审计</span></div>
          {subscriptions.length ? <div className="platform-checkout-list">{subscriptions.map((subscription) => {
          const status = subscription.status.toLowerCase();
          const canPause = ["active", "trialing", "past_due"].includes(status);
          const canResume = ["paused", "frozen", "past_due"].includes(status) || (status === "active" && subscription.cancelAtPeriodEnd === 1);
          const busy = busySubscription !== null;
          return <article className="platform-checkout-item" key={subscription.subscriptionId}>
            <div className="platform-checkout-head"><div className="platform-row-copy"><strong>{subscription.planName} · {subscription.planCode.toUpperCase()}</strong><span>{subscription.workspaceName ?? subscription.workspaceId} · {subscription.tenantName ?? subscription.tenantId}</span><small>状态：{status} · 周期结束：{formatDate(subscription.currentPeriodEnd)}{subscription.cancelAtPeriodEnd ? " · 期末取消" : ""}</small></div><span className={`platform-status ${status}`}>{status}</span></div>
            <details className="platform-subscription-actions"><summary><span>管理订阅</span><small>填写原因后执行操作</small></summary><div className="platform-subscription-action-body"><textarea className="platform-checkout-note" aria-label={`订阅操作原因 ${subscription.subscriptionId}`} value={subscriptionNotes[subscription.subscriptionId] ?? ""} onChange={(event) => setSubscriptionNotes((current) => ({ ...current, [subscription.subscriptionId]: event.target.value }))} maxLength={500} placeholder="必填：人工操作原因（最多 500 字）" />
            <div className="platform-review-actions">
              <button className="secondary-button small" disabled={busy} onClick={() => void manageSubscription(subscription, { action: "extend", days: 30 })}><CalendarPlus size={14} />延长 30 天</button>
              <label>改为<select aria-label={`订阅计划 ${subscription.subscriptionId}`} value={subscriptionPlans[subscription.subscriptionId] ?? "pro"} onChange={(event) => setSubscriptionPlans((current) => ({ ...current, [subscription.subscriptionId]: event.target.value }))}><option value="free">FREE</option><option value="pro">PRO</option><option value="business">BUSINESS</option></select></label>
              <button className="secondary-button small" disabled={busy} onClick={() => void manageSubscription(subscription, { action: "change_plan", planCode: subscriptionPlans[subscription.subscriptionId] ?? "pro" })}>应用计划</button>
              {canPause && <button className="secondary-button small" disabled={busy} onClick={() => void manageSubscription(subscription, { action: "pause" })}><Pause size={14} />暂停</button>}
              {canResume && <button className="secondary-button small" disabled={busy} onClick={() => void manageSubscription(subscription, { action: "resume" })}><Play size={14} />恢复</button>}
              {status !== "cancelled" && status !== "canceled" && <button className="secondary-button small platform-reject-button" disabled={busy} onClick={() => void manageSubscription(subscription, { action: "cancel" })}><Ban size={14} />立即取消</button>}
            </div></div></details>
          </article>;
        })}</div> : <Empty text={subscriptionFilter === "current" ? "当前没有可管理的订阅。" : "没有订阅记录。"} />}
      </section>
      <section className={`platform-admin-grid platform-mobile-section ${activeSection === "directory" ? "is-mobile-active" : ""}`} data-mobile-section="directory">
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
      <section className={`panel platform-panel platform-audit-panel platform-mobile-section ${activeSection === "audit" ? "is-mobile-active" : ""}`} data-mobile-section="audit">
        <PanelHeading icon={History} title="平台操作审计" detail={`最近 ${events.length} 条`} />
        {events.length ? <div className="platform-list">{events.map((event) => <div className="platform-row" key={event.id}><div className="platform-row-copy"><strong>{event.action}</strong><span>{event.entityType} · {event.entityId}{event.tenantId ? ` · tenant ${event.tenantId}` : ""}</span><small>操作者 Telegram ID：{event.actorAdminId ?? event.actorUserId ?? "系统"} · {formatDate(event.createdAt)}</small></div><div className="platform-row-copy"><small>变更前：{event.before ?? "—"}</small><small>变更后：{event.after ?? "—"}</small></div></div>)}</div> : <Empty text="平台审计事件会显示在这里。" />}
      </section>
      <footer className="platform-admin-footer">后台使用受限 API；页面数据与按钮状态不构成授权依据，所有读写操作均由服务端校验并留痕。</footer>
      </div>
    </main>
  </div>;
}

function Metric({ icon: Icon, label, value, hint }: { icon: typeof Users; label: string; value: number; hint: string }) {
  return <article className="platform-metric"><Icon size={18} /><span>{label}</span><strong>{value.toLocaleString()}</strong><small>{hint}</small></article>;
}
function MobileTab({ active, icon: Icon, label, count, onClick }: { active: boolean; icon: typeof Users; label: string; count?: number; onClick: () => void }) {
  return <button className={`platform-mobile-tab ${active ? "active" : ""}`} aria-current={active ? "page" : undefined} onClick={onClick}><Icon size={16} /><span>{label}</span>{typeof count === "number" && <small>{count}</small>}</button>;
}
function PlatformNavItem({ active, icon: Icon, label, count, onClick }: { active: boolean; icon: typeof Users; label: string; count?: number; onClick: () => void }) {
  return <button className={`nav-item ${active ? "active" : ""}`} aria-current={active ? "page" : undefined} onClick={onClick}><Icon size={17} /><span>{label}</span>{typeof count === "number" && <small className="platform-nav-count">{count}</small>}{active && <span className="active-pip" />}</button>;
}
function PanelHeading({ icon: Icon, title, detail }: { icon: typeof Users; title: string; detail: string }) {
  return <div className="platform-panel-heading"><div><Icon size={17} /><h3>{title}</h3></div><span>{detail}</span></div>;
}
function Empty({ text }: { text: string }) { return <div className="platform-empty">{text}</div>; }
function platformSectionLabel(section: "overview" | "reviews" | "subscriptions" | "directory" | "audit") { return ({ overview: "概览", reviews: "付款审核", subscriptions: "订阅管理", directory: "用户与空间", audit: "操作审计" } as const)[section]; }
function platformSectionDescription(section: "overview" | "reviews" | "subscriptions" | "directory" | "audit") { return ({ overview: "查看平台规模、活跃订阅和当前需要处理的后台事项。", reviews: "核验系统外到账凭据，批准或驳回订阅付款申请。", subscriptions: "管理订阅周期、计划、暂停恢复和取消操作。", directory: "查看 SaaS 用户、租户和工作空间的当前状态。", audit: "追踪平台管理员和系统产生的关键变更记录。" } as const)[section]; }
function formatDate(value: string) { const date = new Date(value); return Number.isNaN(date.getTime()) ? value : date.toLocaleString("zh-CN"); }
function formatMinor(amountMinor: number, currency: string) { return `${(amountMinor / 100).toFixed(2)} ${currency}`; }
function checkoutStatusLabel(status: string) { return status === "pending" ? "待人工核账" : status === "paid" ? "已批准 / 已入账" : status === "rejected" ? "已驳回" : status === "cancelled" ? "已取消" : status; }
