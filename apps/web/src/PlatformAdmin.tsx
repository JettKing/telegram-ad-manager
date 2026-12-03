import { useEffect, useRef, useState } from "react";
import { Activity, RefreshCw, Search, ShieldCheck, UserCheck, UserX, Users, Layers3, Building2, History, CreditCard, CheckCircle2, Eye, XCircle, CalendarPlus, Pause, Play, Ban, LayoutDashboard, ReceiptText, UsersRound, FileClock, Database, LockKeyhole, AlertTriangle } from "lucide-react";
import { ApiError, authenticatePlatformAdmin, getPlatformAdminAudit, getPlatformAdminOverview, getPlatformAdminUsers, getPlatformAdminWorkspaces, getPlatformAdminCheckoutRequests, getPlatformAdminSubscriptions, getPlatformAdminMediaCleanupCandidates, getPlatformAdminMediaCleanupGovernance, getPlatformAdminMediaCleanupSummary, managePlatformAdminSubscription, openPlatformAdminCheckoutProof, reviewPlatformAdminCheckout, setPlatformAdminUserStatus } from "./lib/api";
import { useConfirmDialog } from "./ConfirmDialog";
import { getTelegramWebApp } from "./telegram";
import type { MediaCleanupCandidate, MediaCleanupGovernance, MediaCleanupSummary, PlatformAdminAuth, PlatformAdminOverview, PlatformAuditEvent, PlatformUser, PlatformWorkspace, PlatformCheckoutRequest, PlatformSaasSubscription, PlatformSubscriptionAction } from "./lib/api";

type Section = "overview" | "media" | "reviews" | "subscriptions" | "directory" | "audit";
const SECTIONS: Array<{ id: Section; label: string; icon: typeof Users }> = [
  { id: "overview", label: "概览", icon: LayoutDashboard },
  { id: "media", label: "素材治理", icon: Database },
  { id: "reviews", label: "审核", icon: ReceiptText },
  { id: "subscriptions", label: "订阅", icon: CalendarPlus },
  { id: "directory", label: "用户", icon: UsersRound },
  { id: "audit", label: "审计", icon: FileClock },
];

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
  const [mediaGovernance, setMediaGovernance] = useState<MediaCleanupGovernance | null>(null);
  const [mediaSummary, setMediaSummary] = useState<MediaCleanupSummary | null>(null);
  const [mediaCandidates, setMediaCandidates] = useState<MediaCleanupCandidate[]>([]);
  const [subscriptionFilter, setSubscriptionFilter] = useState<"current" | "all">("current");
  const [activeSection, setActiveSection] = useState<Section>("overview");
  const [subscriptionNotes, setSubscriptionNotes] = useState<Record<string, string>>({});
  const [subscriptionPlans, setSubscriptionPlans] = useState<Record<string, string>>({});
  const [userQuery, setUserQuery] = useState("");
  const [workspaceQuery, setWorkspaceQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [userSearching, setUserSearching] = useState(false);
  const [workspaceSearching, setWorkspaceSearching] = useState(false);
  const [busyUser, setBusyUser] = useState<string | null>(null);
  const [busyCheckout, setBusyCheckout] = useState<string | null>(null);
  const [busySubscription, setBusySubscription] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const userRequestId = useRef(0);
  const workspaceRequestId = useRef(0);
  const { confirm, dialog } = useConfirmDialog();

  async function loadUsers(query = userQuery) {
    const requestId = ++userRequestId.current;
    try {
      const result = await getPlatformAdminUsers(query);
      if (requestId === userRequestId.current) setUsers(result.users);
    } catch (reason) {
      if (requestId === userRequestId.current) throw reason;
    }
  }

  async function loadWorkspaces(query = workspaceQuery) {
    const requestId = ++workspaceRequestId.current;
    try {
      const result = await getPlatformAdminWorkspaces(query);
      if (requestId === workspaceRequestId.current) setWorkspaces(result.workspaces);
    } catch (reason) {
      if (requestId === workspaceRequestId.current) throw reason;
    }
  }

  async function loadData(userSearch = userQuery, workspaceSearch = workspaceQuery, checkoutStatus = checkoutFilter, subscriptionsStatus = subscriptionFilter) {
    setError("");
    const [summary, audit, checkoutQueue, subscriptionQueue, governance, cleanupSummary, cleanupCandidates] = await Promise.all([
      getPlatformAdminOverview(), getPlatformAdminAudit(100), getPlatformAdminCheckoutRequests(checkoutStatus, 100), getPlatformAdminSubscriptions(subscriptionsStatus, 200), getPlatformAdminMediaCleanupGovernance(), getPlatformAdminMediaCleanupSummary(), getPlatformAdminMediaCleanupCandidates(20),
    ]);
    setOverview(summary);
    setEvents(audit.events);
    setCheckoutRequests(checkoutQueue.requests);
    setSubscriptions(subscriptionQueue.subscriptions);
    setMediaGovernance(governance);
    setMediaSummary(cleanupSummary);
    setMediaCandidates(cleanupCandidates.candidates);
    await Promise.all([loadUsers(userSearch), loadWorkspaces(workspaceSearch)]);
  }

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const identity = await authenticatePlatformAdmin();
        if (!active) return;
        setAuth(identity);
      } catch (reason) {
        if (active) setAuthError(reason instanceof ApiError ? reason.message : reason instanceof Error ? reason.message : "平台管理员认证失败");
        if (active) setLoading(false);
        return;
      }
      try {
        await loadData("", "", "pending", "current");
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "平台管理数据加载失败");
      } finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, []);

  async function reconnect() {
    setLoading(true);
    setAuthError("");
    setError("");
    try {
      const identity = await authenticatePlatformAdmin();
      setAuth(identity);
    } catch (reason) {
      setAuthError(reason instanceof ApiError ? reason.message : reason instanceof Error ? reason.message : "平台管理员认证失败");
      setLoading(false);
      return;
    }
    try { await loadData("", "", checkoutFilter, subscriptionFilter); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "平台管理数据加载失败"); }
    finally { setLoading(false); }
  }

  function returnToTelegram() {
    const webApp = getTelegramWebApp();
    if (webApp?.close) webApp.close();
    else window.location.assign("/");
  }

  async function refresh() {
    if (refreshing) return;
    setRefreshing(true);
    setNotice("");
    try { await loadData(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "刷新失败"); }
    finally { setRefreshing(false); }
  }

  async function searchUsers() {
    setError("");
    setUserSearching(true);
    try { await loadUsers(userQuery); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "用户查询失败"); }
    finally { setUserSearching(false); }
  }

  async function searchWorkspaces() {
    setError("");
    setWorkspaceSearching(true);
    try { await loadWorkspaces(workspaceQuery); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "工作空间查询失败"); }
    finally { setWorkspaceSearching(false); }
  }

  async function changeStatus(user: PlatformUser) {
    const status = user.status === "active" ? "suspended" : "active";
    const prompt = status === "suspended"
      ? `停用 ${user.displayName}（Telegram ID ${user.telegramUserId}）将立即撤销该用户的所有活动会话。确认继续？`
      : `恢复 ${user.displayName} 的平台账户访问？用户需要重新登录。`;
    if (!(await confirm({ title: "确认平台管理操作", description: prompt, confirmLabel: "确认执行" }))) return;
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
    if (!(await confirm({ title: "确认平台管理操作", description: prompt, confirmLabel: "确认执行" }))) return;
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
    if (!(await confirm({ title: "确认平台管理操作", description: prompt, confirmLabel: "确认执行" }))) return;
    setBusySubscription(subscription.subscriptionId); setError(""); setNotice("");
    try {
      await managePlatformAdminSubscription(subscription.subscriptionId, action, note);
      await loadData(userQuery, workspaceQuery, checkoutFilter, subscriptionFilter);
      setSubscriptionNotes((current) => ({ ...current, [subscription.subscriptionId]: "" }));
      setNotice(`订阅人工操作已完成：${actionLabel}；已写入订阅事件与平台审计。`);
    } catch (reason) { setError(reason instanceof ApiError ? `[${reason.code}] ${reason.message}` : reason instanceof Error ? reason.message : "订阅人工操作失败"); }
    finally { setBusySubscription(null); }
  }

  if (loading) return <div className="center-state platform-admin-loading" role="status" aria-live="polite" aria-busy="true"><div className="loader" /><strong>正在验证平台管理员身份…</strong><span>使用独立管理员会话验证，不继承工作空间角色。</span></div>;
  if (authError || !auth) {
    const replayedRequest = authError.includes("[TELEGRAM_REPLAY]");
    const authMessage = authError.includes("[TELEGRAM_EXPIRED]") ? "登录已过期，请重新打开 Mini App。" : authError.replace(/^\[[A-Z0-9_]+\]\s*/, "") || "当前登录不可用，请重新打开 Mini App。";
    return <div className="platform-admin-state" role="alert" aria-live="assertive"><ShieldCheck size={22} /><strong>无法打开平台管理</strong><span>{replayedRequest ? "登录请求已失效，请重新打开 Mini App。" : authMessage}</span><div className="platform-admin-state-actions"><button className="secondary-button" disabled={loading} aria-busy={loading} onClick={() => void reconnect()}><RefreshCw size={14} />重新连接</button><button className="primary-button" onClick={returnToTelegram}>返回 Telegram</button></div></div>;
  }

  const pendingCheckoutCount = checkoutRequests.filter((request) => request.status === "pending").length;
  return <div className="platform-admin-shell" aria-busy={refreshing || userSearching || workspaceSearching}>
    <header className="platform-admin-header">
      <a className="secondary-button small platform-header-button platform-back-link" href="/">返回</a>
      <div className="platform-admin-identity"><ShieldCheck size={16} /><span>{auth.admin.displayName}</span></div>
    </header>
    <main className="platform-admin-content">
      <section className="platform-admin-intro"><div><div className="eyebrow">平台管理员</div><h2>运营总览</h2><p>审核付款、管理订阅、处理账户状态，并追踪平台上的关键变更。</p></div><button className="secondary-button toolbar-action-button" disabled={refreshing} aria-busy={refreshing} onClick={() => void refresh()}><RefreshCw size={15} className={refreshing ? "spin" : undefined} />刷新数据</button></section>
      <nav className="platform-mobile-tabs" role="tablist" aria-label="平台管理模块" onKeyDown={(event) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const current = SECTIONS.findIndex((section) => section.id === activeSection);
        const next = event.key === "Home" ? 0 : event.key === "End" ? SECTIONS.length - 1 : (current + (event.key === "ArrowRight" ? 1 : -1) + SECTIONS.length) % SECTIONS.length;
        setActiveSection(SECTIONS[next].id);
        document.getElementById(`platform-tab-${SECTIONS[next].id}`)?.focus();
      }}>
        {SECTIONS.map((section) => <MobileTab key={section.id} id={`platform-tab-${section.id}`} controls={`platform-panel-${section.id}`} active={activeSection === section.id} icon={section.icon} label={section.label} count={section.id === "reviews" ? pendingCheckoutCount : undefined} onClick={() => setActiveSection(section.id)} />)}
      </nav>
      <details className="platform-limit-details"><summary>查看人工核账边界</summary><div className="platform-limit-note" role="note">付款凭证只能辅助核验，不能证明资金已到账；批准前必须通过系统外方式核实。暂停、恢复、延长、改计划及取消会记录订阅事件和平台审计。</div></details>
      {error && <div className="error-banner" role="alert" aria-live="assertive">{error}</div>}
      {notice && <div className="platform-notice" role="status" aria-live="polite" aria-atomic="true">{notice}</div>}
      <section id="platform-panel-overview" aria-labelledby="platform-tab-overview" role="tabpanel" tabIndex={0} className={`platform-metrics platform-mobile-section ${activeSection === "overview" ? "is-mobile-active" : ""}`} data-mobile-section="overview">
        {overview ? <><Metric icon={Users} label="注册用户" value={overview.totalUsers} hint={`${overview.activeUsers} 个可用账户`} /><Metric icon={Building2} label="租户" value={overview.totalTenants} hint="全部 tenant" /><Metric icon={Layers3} label="工作空间" value={overview.totalWorkspaces} hint={`${overview.activeWorkspaces} 个活跃`} /><Metric icon={Activity} label="有效订阅" value={overview.activeSubscriptionsByPlan.reduce((sum, item) => sum + item.count, 0)} hint={overview.activeSubscriptionsByPlan.map((item) => `${item.planCode.toUpperCase()} ${item.count}`).join(" · ") || "暂无有效订阅"} /></> : <Empty text="总览数据暂不可用，请刷新重试。" />}
      </section>
      <section id="platform-panel-media" aria-labelledby="platform-tab-media" role="tabpanel" tabIndex={0} className={`panel platform-panel platform-media-governance platform-mobile-section ${activeSection === "media" ? "is-mobile-active" : ""}`} data-mobile-section="media">
        <PanelHeading icon={Database} title="素材治理" detail="4B 历史数据 · 只读报告" />
        <div className="platform-governance-grid">
          <GovernanceMetric icon={AlertTriangle} label="孤立广告创意" value={mediaGovernance?.orphanCreatives ?? 0} hint="无素材、无订单、无审计引用" />
          <GovernanceMetric icon={Layers3} label="空媒体组" value={mediaGovernance?.orphanCompletedMediaGroups ?? 0} hint="已完成但没有媒体项" />
          <GovernanceMetric icon={LockKeyhole} label="待清理候选" value={mediaSummary?.candidateCount ?? 0} hint={mediaSummary ? `模式：${mediaSummary.mode}` : "数据加载中"} />
        </div>
        <div className="platform-governance-notice" role="note"><LockKeyhole size={15} /><span>当前仅展示和核查，不提供历史记录删除。R2 孤儿对象暂不扫描：生产 bucket 用于付款凭证，且当前 binding 不支持安全枚举。</span></div>
        <div className="platform-media-columns">
          <div><div className="platform-subheading"><strong>清理运行概况</strong><span>最近 {mediaSummary?.recentRuns.length ?? 0} 次</span></div>{mediaSummary?.recentRuns.length ? <div className="platform-list">{mediaSummary.recentRuns.slice(0, 5).map((run) => <div className="platform-row" key={run.id}><div className="platform-row-copy"><strong>{run.status} · 扫描 {run.scanned}</strong><small>标记 {run.marked} · 跳过 {run.skipped} · 失败 {run.failed}</small></div><small>{formatDate(run.startedAt)}</small></div>)}</div> : <Empty text="暂无清理运行记录。" />}</div>
          <div><div className="platform-subheading"><strong>候选素材</strong><span>展示前 20 条</span></div>{mediaCandidates.length ? <div className="platform-list">{mediaCandidates.map((candidate) => <div className="platform-row" key={candidate.id}><div className="platform-row-copy"><strong>{candidate.reviewStatus} · {candidate.id}</strong><small>{candidate.cleanupReason ?? "已进入冷静期队列"}{candidate.cleanupError ? ` · ${candidate.cleanupError}` : ""}</small></div><span className={`platform-status ${candidate.cleanupError ? "rejected" : "pending"}`}>{candidate.hasR2Object ? "含 R2 对象" : "仅 D1"}</span></div>)}</div> : <Empty text="暂无素材清理候选。" />}</div>
        </div>
      </section>
      <section id="platform-panel-reviews" aria-labelledby="platform-tab-reviews" role="tabpanel" tabIndex={0} className={`panel platform-panel platform-checkout-panel platform-mobile-section ${activeSection === "reviews" ? "is-mobile-active" : ""}`} data-mobile-section="reviews" aria-busy={busyCheckout !== null}>
        <PanelHeading icon={CreditCard} title="订阅付款申请审核" detail={`当前结果 ${checkoutRequests.length} 条（最多 100 条，非全量）`} />
        <div className="platform-checkout-toolbar"><label>申请状态<select aria-label="筛选订阅申请状态" value={checkoutFilter} onChange={(event) => { const status = event.target.value as "pending" | "all"; setCheckoutFilter(status); void loadData(userQuery, workspaceQuery, status).catch((reason) => setError(reason instanceof Error ? reason.message : "申请队列加载失败")); }}><option value="pending">待审核</option><option value="all">全部申请</option></select></label><span>仅通过系统外核账后批准</span></div>
        {checkoutRequests.length ? <div className="platform-checkout-list">{checkoutRequests.map((request) => <article className="platform-checkout-item" key={request.requestId} aria-busy={busyCheckout === request.requestId}>
          <div className="platform-checkout-head"><div className="platform-row-copy"><strong>{request.planName} · {formatMinor(request.amountMinor, request.currency)}</strong><span>{request.workspaceName ?? request.workspaceId} · {request.tenantName ?? request.tenantId}</span><small>{request.billingPeriod === "yearly" ? "年付" : request.billingPeriod === "lifetime" ? "终身" : "月付"} · 申请人：{request.requesterDisplayName ?? "未知用户"}{request.requesterTelegramUserId ? `（Telegram ID ${request.requesterTelegramUserId}）` : ""} · {formatDate(request.createdAt)}</small><small>付款参考：{request.paymentReference ?? "未提交"} · 凭证记录：{request.hasProof ? "已提交（仅平台管理员可预览）" : "无"}</small>{request.reviewNote && <small>审核备注：{request.reviewNote}</small>}</div><span className={`platform-status ${request.status === "pending" ? "pending" : request.status}`}>{checkoutStatusLabel(request.status)}</span></div>
          {request.hasProof === 1 && <div className="platform-review-actions"><button className="secondary-button small" onClick={() => void previewCheckoutProof(request)}><Eye size={14} />查看付款凭证</button></div>}
          {request.status === "pending" && <><textarea className="platform-checkout-note" aria-label={`审核备注 ${request.requestId}`} value={checkoutNotes[request.requestId] ?? ""} onChange={(event) => setCheckoutNotes((current) => ({ ...current, [request.requestId]: event.target.value }))} maxLength={500} placeholder="必填：记录系统外到账核验依据，或驳回原因（最多 500 字）" /><div className="platform-review-actions"><button className="secondary-button small platform-reject-button" disabled={busyCheckout !== null} onClick={() => void reviewCheckout(request, "rejected")}><XCircle size={14} />驳回</button><button className="secondary-button small platform-approve-button" disabled={busyCheckout !== null} onClick={() => void reviewCheckout(request, "approved")}><CheckCircle2 size={14} />核实到账并开通</button></div></>}
        </article>)}</div> : <Empty text={checkoutFilter === "pending" ? "当前没有待审核的订阅申请。" : "没有订阅申请记录。"} />}
      </section>
      <section id="platform-panel-subscriptions" aria-labelledby="platform-tab-subscriptions" role="tabpanel" tabIndex={0} className={`panel platform-panel platform-checkout-panel platform-mobile-section ${activeSection === "subscriptions" ? "is-mobile-active" : ""}`} data-mobile-section="subscriptions" aria-busy={busySubscription !== null}>
        <PanelHeading icon={CalendarPlus} title="订阅生命周期管理" detail={`当前结果 ${subscriptions.length} 条（最多 200 条，非全量）`} />
        <div className="platform-checkout-toolbar"><label>订阅范围<select aria-label="筛选订阅范围" value={subscriptionFilter} onChange={(event) => { const status = event.target.value as "current" | "all"; setSubscriptionFilter(status); void loadData(userQuery, workspaceQuery, checkoutFilter, status).catch((reason) => setError(reason instanceof Error ? reason.message : "订阅列表加载失败")); }}><option value="current">当前订阅</option><option value="all">全部订阅</option></select></label><span>每项操作均需填写原因并写入审计</span></div>
        {subscriptions.length ? <div className="platform-checkout-list">{subscriptions.map((subscription) => {
          const status = subscription.status.toLowerCase();
          const canPause = ["active", "trialing", "past_due"].includes(status);
          const canResume = ["paused", "frozen", "past_due"].includes(status) || (status === "active" && subscription.cancelAtPeriodEnd === 1);
          const busy = busySubscription !== null;
          const statusLabel = subscriptionStatusLabel(status);
          return <article className="platform-checkout-item" key={subscription.subscriptionId} aria-busy={busySubscription === subscription.subscriptionId}>
            <div className="platform-checkout-head"><div className="platform-row-copy"><strong>{subscription.planName} · {subscription.planCode.toUpperCase()}</strong><span>{subscription.workspaceName ?? subscription.workspaceId} · {subscription.tenantName ?? subscription.tenantId}</span><small>状态：{statusLabel} · 周期结束：{formatDate(subscription.currentPeriodEnd)}{subscription.cancelAtPeriodEnd ? " · 期末取消" : ""}</small></div><span className={`platform-status ${status}`}>{statusLabel}</span></div>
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
      <section id="platform-panel-directory" aria-labelledby="platform-tab-directory" role="tabpanel" tabIndex={0} className={`platform-admin-grid platform-mobile-section ${activeSection === "directory" ? "is-mobile-active" : ""}`} data-mobile-section="directory">
        <article className="panel platform-panel" aria-busy={userSearching}>
          <PanelHeading icon={Users} title="SaaS 用户" detail={`当前结果 ${users.length} 条（最多 100 条，非全量）`} />
          <div className="platform-search"><input aria-label="搜索用户" value={userQuery} onChange={(event) => setUserQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void searchUsers(); }} placeholder="Telegram ID、用户名或显示名称" /><button className="secondary-button small" disabled={userSearching} aria-busy={userSearching} onClick={() => void searchUsers()}><Search size={14} />搜索</button></div>
          {users.length ? <div className="platform-list">{users.map((user) => <div className="platform-row" key={user.id} aria-busy={busyUser === user.id}><div className="platform-row-copy"><strong>{user.displayName}</strong><span>{user.username ? `@${user.username.replace(/^@/, "")}` : `Telegram ID ${user.telegramUserId}`}</span><small>注册：{formatDate(user.createdAt)} · 最近登录：{user.lastSeenAt ? formatDate(user.lastSeenAt) : "无记录"}</small></div><div className="platform-row-actions"><span className={`platform-status ${user.status}`}>{user.status === "active" ? "正常" : "已停用"}</span><button className="secondary-button small" disabled={busyUser !== null} onClick={() => void changeStatus(user)}>{user.status === "active" ? <><UserX size={14} />停用</> : <><UserCheck size={14} />恢复</>}</button></div></div>)}</div> : <Empty text="没有匹配的用户。" />}
        </article>
        <article className="panel platform-panel" aria-busy={workspaceSearching}>
          <PanelHeading icon={Layers3} title="工作空间" detail={`当前结果 ${workspaces.length} 条（最多 100 条，非全量）`} />
          <div className="platform-search"><input aria-label="搜索工作空间" value={workspaceQuery} onChange={(event) => setWorkspaceQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void searchWorkspaces(); }} placeholder="工作空间或租户名称" /><button className="secondary-button small" disabled={workspaceSearching} aria-busy={workspaceSearching} onClick={() => void searchWorkspaces()}><Search size={14} />搜索</button></div>
          {workspaces.length ? <div className="platform-list">{workspaces.map((workspace) => <div className="platform-row" key={workspace.workspaceId}><div className="platform-row-copy"><strong>{workspace.workspaceName}</strong><span>{workspace.tenantName} · {workspace.tenantId}</span><small>{workspace.memberCount} 位活跃成员 · {workspace.workspaceStatus === "active" ? "工作空间正常" : workspace.workspaceStatus}</small></div><div className="platform-row-actions"><span className="platform-status">{workspace.planCode?.toUpperCase() ?? "无订阅"}</span><small>{workspace.subscriptionStatus ?? "—"}</small></div></div>)}</div> : <Empty text="没有匹配的工作空间。" />}
        </article>
      </section>
      <section id="platform-panel-audit" aria-labelledby="platform-tab-audit" role="tabpanel" tabIndex={0} className={`panel platform-panel platform-audit-panel platform-mobile-section ${activeSection === "audit" ? "is-mobile-active" : ""}`} data-mobile-section="audit">
        <PanelHeading icon={History} title="平台操作审计" detail={`最近 ${events.length} 条（最多 100 条，非全量）`} />
        {events.length ? <div className="platform-list">{events.map((event) => <div className="platform-row" key={event.id}><div className="platform-row-copy"><strong>{event.action}</strong><span>{event.entityType} · {event.entityId}{event.tenantId ? ` · tenant ${event.tenantId}` : ""}</span><small>操作者 Telegram ID：{event.actorAdminId ?? event.actorUserId ?? "系统"} · {formatDate(event.createdAt)}</small></div><div className="platform-row-copy"><small>变更前：{event.before ?? "—"}</small><small>变更后：{event.after ?? "—"}</small></div></div>)}</div> : <Empty text="平台审计事件会显示在这里。" />}
      </section>
    </main>
    {dialog}
  </div>;
}

function MobileTab({ id, controls, active, icon: Icon, label, count, onClick }: { id: string; controls: string; active: boolean; icon: typeof Users; label: string; count?: number; onClick: () => void }) {
  return <button id={id} type="button" role="tab" aria-selected={active} aria-controls={controls} tabIndex={active ? 0 : -1} className={`platform-mobile-tab ${active ? "active" : ""}`} onClick={onClick}><Icon size={16} /><span>{label}</span>{typeof count === "number" && <small aria-label={`${count} 条待审核订阅申请`}>{count}</small>}</button>;
}
function PanelHeading({ icon: Icon, title, detail }: { icon: typeof Users; title: string; detail: string }) {
  return <div className="platform-panel-heading"><div><Icon size={17} /><h3>{title}</h3></div><span>{detail}</span></div>;
}
function Metric({ icon: Icon, label, value, hint }: { icon: typeof Users; label: string; value: number; hint: string }) {
  return <article className="platform-metric"><Icon size={18} /><span>{label}</span><strong>{value.toLocaleString()}</strong><small>{hint}</small></article>;
}
function GovernanceMetric({ icon: Icon, label, value, hint }: { icon: typeof Users; label: string; value: number; hint: string }) {
  return <article className="platform-governance-metric"><Icon size={16} /><span>{label}</span><strong>{value.toLocaleString()}</strong><small>{hint}</small></article>;
}
function Empty({ text }: { text: string }) { return <div className="platform-empty">{text}</div>; }
function formatDate(value: string) { const date = new Date(value); return Number.isNaN(date.getTime()) ? value : date.toLocaleString("zh-CN"); }
function formatMinor(amountMinor: number, currency: string) { return `${(amountMinor / 100).toFixed(2)} ${currency}`; }
function checkoutStatusLabel(status: string) { return status === "pending" ? "待人工核账" : status === "paid" ? "已批准 / 已入账" : status === "rejected" ? "已驳回" : status === "cancelled" ? "已取消" : status; }
function subscriptionStatusLabel(status: string) { return ({ active: "正常", trialing: "试用中", past_due: "逾期", paused: "已暂停", frozen: "已冻结", canceled: "已取消", cancelled: "已取消" } as Record<string, string>)[status] ?? status; }
