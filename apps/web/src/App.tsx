import "./features/overview/styles.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight, CircleDollarSign, Megaphone, Radio, RefreshCw, ShieldCheck, Users } from "lucide-react";
import type { HealthPayload } from "@tg-ad-manager/contracts";
import { ApiError, authenticate, getChannels, getCustomers, getHealth, getReadiness, getMedia, getExpirationFailures, getOrders, getPackages, getPendingPayments, getPublishTasks, getSchedules, getWorkspaces, selectWorkspace, getPlatformAdminEntryAccess } from "./lib/api";
import type { AuthData, Channel, Customer, MediaAsset, Package, Order, Payment, PublishTask, Schedule, WorkspaceOption, HealthReadiness } from "./lib/api";
import { formatMoney } from "./lib/money";
import PlatformAdmin from "./features/platform-admin/PlatformAdmin";
import SubscriptionPage from "./features/workspace/SubscriptionPage";
import Members from "./features/workspace/Members";
import Audit from "./features/workspace/Audit";
import AlertSettings from "./features/workspace/AlertSettings";
import BulkActionBar from "./shared/ui/BulkActionBar";
import StatusBadge from "./shared/ui/StatusChip";
import Orders from "./features/orders/Orders";
import PublishOperations from "./features/publishing/PublishOperations";
import Finance from "./features/finance/Finance";
import PlatformAdminLayout from "./app/layouts/PlatformAdminLayout";
import WorkspaceLayout from "./app/layouts/WorkspaceLayout";
import { navigationItemForPage, type WorkspacePage } from "./app/navigation";
import { canViewWorkspacePage } from "./app/navigation/permissions";
import { buildWorkspaceHref, readWorkspaceFocus, resolveAppRoute, useAppRouter } from "./app/router";
import Channels from "./features/channels/Channels";
import Customers from "./features/customers/Customers";
import Packages from "./features/packages/Packages";
import MediaCenter from "./features/media/MediaCenter";
import Schedules from "./features/schedules/Schedules";
import Empty from "./shared/feedback/EmptyState";
import ResourceLoadFeedback from "./shared/feedback/ResourceLoadFeedback";
import PanelTitle from "./shared/ui/PanelTitle";
import TableField from "./shared/ui/TableField";
import LiquidOverview from "./features/overview/LiquidOverview";

type Page = WorkspacePage;
type WorkspaceFocus = "finance-pending" | "media-pending" | "orders-list" | "schedules-calendar" | "publishes-tasks" | "publishes-expiration" | `order:${string}` | `schedule-row:${string}` | `schedule-create:${string}` | `publish-task:${string}`;

type SetupLoadStatus = "loading" | "loaded" | "error";
type ProbeLoadStatus = "loading" | "loaded" | "error";
type SetupLoadState = { channels: SetupLoadStatus; customers: SetupLoadStatus; packages: SetupLoadStatus; orders: SetupLoadStatus; schedules: SetupLoadStatus; tasks: SetupLoadStatus; media: SetupLoadStatus; expirationFailures: SetupLoadStatus; pendingPayments: SetupLoadStatus };
const initialSetupLoadState: SetupLoadState = { channels: "loading", customers: "loading", packages: "loading", orders: "loading", schedules: "loading", tasks: "loading", media: "loading", expirationFailures: "loading", pendingPayments: "loading" };
type DataRefreshResult = { ordersRefreshed: boolean; ordersError?: string; tasksRefreshed: boolean; tasksError?: string; superseded?: boolean };
type SetupLoadErrors = Partial<Record<keyof SetupLoadState, string>>;
type DataState = { channels: Channel[]; customers: Customer[]; packages: Package[]; orders: Order[]; schedules: Schedule[]; tasks: PublishTask[]; media: MediaAsset[]; expirationFailures: number; pendingPayments: Payment[]; pendingPaymentsError: string | null; setupLoadState: SetupLoadState; setupLoadErrors: SetupLoadErrors };
const emptyData: DataState = { channels: [], customers: [], packages: [], orders: [], schedules: [], tasks: [], media: [], expirationFailures: 0, pendingPayments: [], pendingPaymentsError: null, setupLoadState: initialSetupLoadState, setupLoadErrors: {} };
const money = (minor: number, currency = "CNY", scale = 2, network?: string | null) => formatMoney(minor, currency, scale, network);
function currencyTotals(orders: Order[]): string[] { const totals = new Map<string, { amount: number; currency: string; scale: number; network?: string | null }>(); for (const order of orders) { const key = `${order.currency}:${order.currency_scale}:${order.network ?? ""}`; const current = totals.get(key) ?? { amount: 0, currency: order.currency, scale: order.currency_scale, network: order.network }; current.amount += Number(order.receivable_minor || 0); totals.set(key, current); } return [...totals.values()].map((item) => money(item.amount, item.currency, item.scale, item.network)); }
const statusText: Record<string, string> = { active: "正常", new: "新客户", normal: "正常", inactive: "已停用", unbound: "已解绑", permission_error: "权限异常", draft: "草稿", pending_payment: "待付款", paid: "已付款", pending_review: "待审核", approved: "已通过", scheduled: "已排期", publishing: "发布中", published: "已发布", completed: "已完成", cancelled: "已取消", failed: "失败", queued: "排队中", processing: "处理中", success: "成功" };
const orderStatusOptions = ["draft", "pending_payment", "paid", "scheduled", "publishing", "published", "completed", "failed", "cancelled"] as const;
const paymentMethodText: Record<string, string> = { wechat: "微信", alipay: "支付宝", crypto: "数字货币", bank_transfer: "银行转账（历史记录）", cash: "现金（历史记录）", other: "其他（历史记录）" };
const readinessBlockerText: Record<string, string> = { database: "数据库连接", database_schema: "生产数据库 schema contract", telegram: "Telegram Bot Token", session_secret: "登录会话密钥", web_app_origin: "Mini App 允许来源", telegram_webhook_secret: "Telegram Webhook Secret", telegram_bot_identity: "Telegram Bot 身份 ID", r2: "付款凭证存储（R2 读写删除权限）" };

function App() {
  const { location } = useAppRouter();
  const route = resolveAppRoute(location.pathname);
  return route.surface === "platform-admin"
    ? <PlatformAdminLayout><PlatformAdmin /></PlatformAdminLayout>
    : <WorkspaceApp />;
}

function WorkspaceApp() {
  const { location, navigate } = useAppRouter();
  const [page, setPage] = useState<Page>(() => {
    const route = resolveAppRoute(location.pathname);
    return route.surface === "workspace" ? route.page : "overview";
  });
  const [unknownRoute, setUnknownRoute] = useState(() => {
    const route = resolveAppRoute(location.pathname);
    return route.surface === "workspace" ? !route.known : false;
  });
  const [auth, setAuth] = useState<AuthData | null>(null);
  const [canAccessPlatformAdmin, setCanAccessPlatformAdmin] = useState(false);
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [readiness, setReadiness] = useState<HealthReadiness | null>(null);
  const [healthLoadState, setHealthLoadState] = useState<ProbeLoadStatus>("loading");
  const [healthLoadError, setHealthLoadError] = useState("");
  const [readinessLoadState, setReadinessLoadState] = useState<ProbeLoadStatus>("loading");
  const [readinessLoadError, setReadinessLoadError] = useState("");
  const [data, setData] = useState<DataState>(emptyData);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [workspaceSwitchError, setWorkspaceSwitchError] = useState("");
  const [loadDiagnostics, setLoadDiagnostics] = useState<string[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [workspaces, setWorkspaces] = useState<WorkspaceOption[]>([]);
  const [switchingWorkspace, setSwitchingWorkspace] = useState(false);
  const [workspaceFocus, setWorkspaceFocus] = useState<WorkspaceFocus | null>(() => readWorkspaceFocus(location.search) as WorkspaceFocus | null);
  const dataRequestSequence = useRef(0);

  const loadData = useCallback(async (): Promise<DataRefreshResult> => {
    const requestId = ++dataRequestSequence.current;
    const canLoadPayments = Boolean(auth && ["owner", "admin", "finance"].includes(auth.role));
    setRefreshing(true); setError(""); setData((previous) => ({ ...previous, pendingPaymentsError: null, setupLoadState: { ...initialSetupLoadState, pendingPayments: canLoadPayments ? "loading" : "loaded" }, setupLoadErrors: {} }));
    const requestLabels = ["频道 /api/v1/channels", "客户 /api/v1/customers", "套餐 /api/v1/packages", "订单 /api/v1/orders", "排期 /api/v1/schedules", "发布任务 /api/v1/publish-tasks", "素材 /api/v1/media-assets", "到期删除失败 /api/v1/expiration-failures"];
    const results = await Promise.allSettled([getChannels(), getCustomers(), getPackages(), getOrders(), getSchedules(), getPublishTasks(), getMedia(), getExpirationFailures()]);
    const [channels, customers, packages, orders, schedules, tasks, media, expirationFailures] = results;
    const diagnostics = results.flatMap((result, index) => result.status === "rejected" ? [`${requestLabels[index]}：${result.reason instanceof ApiError ? `[${result.reason.code}] ${result.reason.message}（HTTP ${result.reason.status}）` : result.reason instanceof Error ? result.reason.message : String(result.reason)}`] : []);
    const loadErrorText = (reason: unknown) => reason instanceof ApiError ? `[${reason.code}] ${reason.message}（HTTP ${reason.status}）` : reason instanceof Error ? reason.message : String(reason);
    const setupLoadErrors: SetupLoadErrors = {};
    if (channels.status === "rejected") setupLoadErrors.channels = loadErrorText(channels.reason);
    if (customers.status === "rejected") setupLoadErrors.customers = loadErrorText(customers.reason);
    if (packages.status === "rejected") setupLoadErrors.packages = loadErrorText(packages.reason);
    if (orders.status === "rejected") setupLoadErrors.orders = loadErrorText(orders.reason);
    if (schedules.status === "rejected") setupLoadErrors.schedules = loadErrorText(schedules.reason);
    if (tasks.status === "rejected") setupLoadErrors.tasks = loadErrorText(tasks.reason);
    if (media.status === "rejected") setupLoadErrors.media = loadErrorText(media.reason);
    if (expirationFailures.status === "rejected") setupLoadErrors.expirationFailures = loadErrorText(expirationFailures.reason);
    let refreshedPayments: Payment[] | undefined;
    let pendingPaymentsError: string | null = null;
    let pendingPaymentsStatus: SetupLoadStatus = "loaded";
    if (canLoadPayments) {
      pendingPaymentsStatus = "loading";
      try { refreshedPayments = (await getPendingPayments()).payments; }
      catch (reason) {
        pendingPaymentsError = loadErrorText(reason);
        pendingPaymentsStatus = "error";
        diagnostics.push(`财务待审核付款 /api/v1/finance/payments/pending：${pendingPaymentsError}`);
      }
    }
    if (canLoadPayments && !pendingPaymentsError) pendingPaymentsStatus = "loaded";
    if (pendingPaymentsError) setupLoadErrors.pendingPayments = pendingPaymentsError;
    if (requestId !== dataRequestSequence.current) return { ordersRefreshed: true, tasksRefreshed: true, superseded: true };
    setLoadDiagnostics(diagnostics);
    const failed = results.find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
    if (failed && !(failed.reason instanceof ApiError && failed.reason.code === "MEDIA_NOT_CONFIGURED")) setError(failed.reason instanceof Error ? failed.reason.message : "部分业务数据加载失败");
    else if (pendingPaymentsError) setError(`财务待审核付款加载失败：${pendingPaymentsError}`);
    setData((previous) => ({
      channels: channels.status === "fulfilled" ? channels.value.channels : previous.channels,
      customers: customers.status === "fulfilled" ? customers.value.customers : previous.customers,
      packages: packages.status === "fulfilled" ? packages.value.packages : previous.packages,
      orders: orders.status === "fulfilled" ? orders.value.orders : previous.orders,
      setupLoadState: {
        channels: channels.status === "fulfilled" ? "loaded" : "error",
        customers: customers.status === "fulfilled" ? "loaded" : "error",
        packages: packages.status === "fulfilled" ? "loaded" : "error",
        orders: orders.status === "fulfilled" ? "loaded" : "error",
        schedules: schedules.status === "fulfilled" ? "loaded" : "error",
        tasks: tasks.status === "fulfilled" ? "loaded" : "error",
        media: media.status === "fulfilled" ? "loaded" : "error",
        expirationFailures: expirationFailures.status === "fulfilled" ? "loaded" : "error",
        pendingPayments: pendingPaymentsStatus,
      },
      setupLoadErrors,
      schedules: schedules.status === "fulfilled" ? schedules.value.schedules : previous.schedules,
      tasks: tasks.status === "fulfilled" ? tasks.value.tasks : previous.tasks,
      media: media.status === "fulfilled" ? media.value.assets : previous.media,
      expirationFailures: expirationFailures.status === "fulfilled" ? expirationFailures.value.failures.length : previous.expirationFailures,
      pendingPayments: refreshedPayments ?? previous.pendingPayments,
      pendingPaymentsError: auth && ["owner", "admin", "finance"].includes(auth.role) ? pendingPaymentsError : null,
    }));
    setRefreshing(false);
    return {
      ordersRefreshed: orders.status === "fulfilled",
      ordersError: orders.status === "rejected" ? loadErrorText(orders.reason) : undefined,
      tasksRefreshed: tasks.status === "fulfilled",
      tasksError: tasks.status === "rejected" ? loadErrorText(tasks.reason) : undefined,
    };
  }, [auth]);

  const loadHealthReadiness = useCallback(async (signal?: AbortSignal) => {
    setHealthLoadState("loading"); setHealthLoadError("");
    setReadinessLoadState("loading"); setReadinessLoadError("");
    const [healthResult, readinessResult] = await Promise.allSettled([getHealth(signal), getReadiness(signal)]);
    if (signal?.aborted) return;
    if (healthResult.status === "fulfilled" && healthResult.value.ok && healthResult.value.data.ok) {
      setHealth(healthResult.value.data); setHealthLoadState("loaded");
    } else {
      setHealth(null); setHealthLoadState("error");
      setHealthLoadError(healthResult.status === "rejected" ? (healthResult.reason instanceof Error ? healthResult.reason.message : String(healthResult.reason)) : healthResult.value.ok ? "健康检查未返回有效状态" : healthResult.value.error.message);
    }
    if (readinessResult.status === "fulfilled") {
      setReadiness(readinessResult.value); setReadinessLoadState("loaded");
    } else {
      setReadiness(null); setReadinessLoadState("error");
      setReadinessLoadError(readinessResult.reason instanceof Error ? readinessResult.reason.message : String(readinessResult.reason));
    }
  }, []);

  useEffect(() => { const controller = new AbortController(); void loadHealthReadiness(controller.signal); authenticate().then(setAuth).catch((e) => setError(e instanceof ApiError ? `[${e.code}] ${e.message}` : e instanceof Error ? e.message : "Telegram 登录失败")).finally(() => setLoading(false)); return () => controller.abort(); }, [loadHealthReadiness]);
  useEffect(() => { if (auth) void loadData(); }, [auth, loadData]);
  useEffect(() => { if (!auth) { setCanAccessPlatformAdmin(false); return; } let active = true; getPlatformAdminEntryAccess().then((result) => { if (active) setCanAccessPlatformAdmin(result.authorized); }).catch(() => { if (active) setCanAccessPlatformAdmin(false); }); return () => { active = false; }; }, [auth?.user.id]);
  useEffect(() => {
    if (!auth) return;
    getWorkspaces().then((result) => setWorkspaces(result.workspaces)).catch(() => setWorkspaces([]));
  }, [auth?.workspace.id]);
  useEffect(() => {
    const next = resolveAppRoute(location.pathname);
    if (next.surface !== "workspace") return;
    setPage(next.page);
    setUnknownRoute(!next.known);
    setWorkspaceFocus(readWorkspaceFocus(location.search) as WorkspaceFocus | null);
  }, [location.pathname, location.search]);

  const routeTitle = navigationItemForPage(page).label;
  useEffect(() => { document.title = `${unknownRoute ? "页面未找到" : routeTitle} · TG Ad Manager`; }, [unknownRoute, routeTitle]);
  const refreshOverview = async () => { await Promise.all([loadData(), loadHealthReadiness()]); };
  if (loading) return <div className="center-state" role="status" aria-live="polite"><div className="loader" /><strong>正在连接 TG Ad Manager</strong><span>验证 Telegram 身份并加载工作空间…</span></div>;
  if (!auth) return <div className="center-state auth-state"><h1>TG Ad Manager</h1><p>{error || "请点击 Telegram 输入框旁的 Open 按钮打开此 Mini App。"}</p><button className="primary-button" onClick={() => window.location.reload()}>重新连接</button></div>;

  const current = navigationItemForPage(page);
  const choose = (id: Page, focus?: WorkspaceFocus) => {
    const nextPath = buildWorkspaceHref(id, focus);
    const changed = page !== id || unknownRoute || workspaceFocus !== (focus ?? null);
    setPage(id); setUnknownRoute(false); setWorkspaceFocus(focus ?? null);
    if (`${location.pathname}${location.search}` !== nextPath) navigate(nextPath, { replace: !changed });
  };
  const changeWorkspace = async (workspaceId: string) => {
    if (!auth || workspaceId === auth.workspace.id || switchingWorkspace) return;
    setSwitchingWorkspace(true); setError(""); setWorkspaceSwitchError("");
    try { const updated = await selectWorkspace(workspaceId); dataRequestSequence.current += 1; setAuth(updated); setPage("overview"); setUnknownRoute(false); setWorkspaceFocus(null); setWorkspaceSwitchError(""); setData(emptyData); navigate("/", { replace: true }); }
    catch (reason) { const detail = reason instanceof Error ? reason.message : "请求失败"; setWorkspaceSwitchError(`工作空间切换失败，当前仍为“${auth.workspace.name}”。${detail}`); }
    finally { setSwitchingWorkspace(false); }
  };
  const connectionLabel = readinessLoadState === "loading" ? "基础依赖检查中" : readinessLoadState === "error" ? "基础依赖不可用" : readiness?.ready ? "基础依赖可用" : "基础依赖异常";
  const connectionReady = readinessLoadState === "loaded" && Boolean(readiness?.ready);
  return <WorkspaceLayout
    auth={auth}
    page={page}
    pageLabel={current.label}
    unknownRoute={unknownRoute}
    connectionLabel={connectionLabel}
    connectionReady={connectionReady}
    canAccessPlatformAdmin={canAccessPlatformAdmin}
    workspaces={workspaces}
    switchingWorkspace={switchingWorkspace}
    workspaceSwitchError={workspaceSwitchError}
    onNavigate={choose}
    onChangeWorkspace={(workspaceId) => void changeWorkspace(workspaceId)}
  >
    <div className="content-wrap"><section className="page-heading"><div><div className="eyebrow">{auth.workspace.name}</div><h1 id="app-page-heading" tabIndex={-1}>{unknownRoute ? "页面未找到" : current.label}</h1><p className={page === "subscription" ? "subscription-page-subtitle" : undefined}>{unknownRoute ? "此地址不属于当前工作空间。使用下方导航返回可访问页面。" : pageSubtitle(page)}</p></div>{page === "overview" && <button type="button" className="secondary-button toolbar-action-button" aria-label="刷新概览数据" aria-busy={refreshing} onClick={() => void refreshOverview()} disabled={refreshing}><RefreshCw size={15} className={refreshing ? "spin" : ""} />刷新数据</button>}</section>{error && <div className="error-banner" role="alert">{error}</div>}{loadDiagnostics.length > 0 && <details className="diagnostics-panel"><summary>接口诊断（{loadDiagnostics.length}）</summary>{loadDiagnostics.map((item) => <div key={item}>{item}</div>)}</details>}{unknownRoute ? <section className="panel route-state"><h2>没有找到这个工作空间页面</h2><p>可能是链接已更改，或该页面不属于当前工作空间。</p><button type="button" className="primary-button" onClick={() => choose("overview")}>返回概览</button></section> : !canViewWorkspacePage(page, auth.role) ? <section className="panel route-state" role="alert"><h2>当前角色无法访问此页面</h2><p>此入口受工作空间角色限制。服务端仍是权限与业务操作的最终授权方。</p><button type="button" className="secondary-button" onClick={() => choose("overview")}>返回概览</button></section> : page === "overview" ? <LiquidOverview orders={data.orders} channels={data.channels} customers={data.customers} tasks={data.tasks} schedules={data.schedules} mediaCount={data.media.filter((asset) => (asset.review_status || "pending") === "pending").length} pendingPayments={data.pendingPayments.length} loadState={{ orders: data.setupLoadState.orders, channels: data.setupLoadState.channels, customers: data.setupLoadState.customers, tasks: data.setupLoadState.tasks, schedules: data.setupLoadState.schedules, media: data.setupLoadState.media }} onNavigate={choose} /> : <PageContent key={`${auth.workspace.id}:${page}`} page={page} data={data} auth={auth} onRefresh={async () => { await loadData(); }} onActionRefresh={loadData} focus={workspaceFocus} onNavigate={choose} />}</div>
  </WorkspaceLayout>;
}

function pageSubtitle(page: Page) { return ({ overview: "查看真实业务指标、待办事项和系统运行状态", channels: "绑定频道并检查发布权限", customers: "管理广告主、联系人和合作记录", packages: "配置可售广告位和发布规则", orders: "跟踪订单状态、金额和履约进度", schedules: "管理发布排期和任务状态", media: "查看 Telegram Webhook 收集的真实素材", finance: "审核付款并推进订单履约", settings: "配置 Telegram 运维告警接收目标", publishes: "监控发布队列、重试和失败任务", members: "管理成员角色、状态和最近登录", audit: "查询关键业务操作及前后状态", subscription: "查看工作空间订阅计划、权益用量、付款申请和变更历史" } as Record<Page, string>)[page]; }
function Overview({ data, health, healthLoadState, healthLoadError, readiness, readinessLoadState, readinessLoadError, onNavigate, onRefresh }: { data: DataState; health: HealthPayload | null; healthLoadState: ProbeLoadStatus; healthLoadError: string; readiness: HealthReadiness | null; readinessLoadState: ProbeLoadStatus; readinessLoadError: string; onNavigate: (page: Page, focus?: WorkspaceFocus) => void; onRefresh: () => Promise<void> }) {
  const ordersLoaded = data.setupLoadState.orders === "loaded";
  const metricsAvailable = (resource: keyof SetupLoadState) => data.setupLoadState[resource] === "loaded";
  const revenue = ordersLoaded ? currencyTotals(data.orders) : ["—"];
  const pending = data.orders.filter((o) => ["draft", "pending_payment", "pending_review", "approved", "scheduled"].includes(o.status)).length;
  const pendingReviews = data.orders.filter((o) => o.status === "pending_review").length + data.pendingPayments.length;
  const pendingMedia = data.media.filter((asset) => (asset.review_status || "pending") === "pending").length;
  const scheduled = data.orders.filter((o) => ["approved", "scheduled"].includes(o.status)).length;
  const publishIssues = data.tasks.filter((task) => ["failed", "uncertain", "dead_letter"].includes(task.status)).length;
  return <>
    <div className="status-banner"><div className="status-icon"><ShieldCheck size={19} /></div><div className="status-message"><strong>{readinessLoadState === "loading" ? "正在检查基础依赖" : readinessLoadState === "error" ? "基础依赖检查不可用" : readiness?.ready ? "基础依赖检查通过" : "基础依赖检查未通过"}</strong><span>{readinessLoadState === "error" ? `readiness 请求失败：${readinessLoadError || "暂时无法读取检查结果。"} 不要据此判断生产链路已验收。` : readinessLoadState === "loading" ? "正在读取 readiness 探测结果；不要据此判断生产链路已验收。" : readiness?.blocking.length ? `阻塞项：${readiness.blocking.map((item) => readinessBlockerText[item] ?? item).join("、")}` : "已探测 D1 可查询，并检查 Telegram Token 与 R2 binding 存在；不代表 Telegram 实际发送、R2 读写或生产恢复演练已验收。"}</span></div><span className="live-chip">{readinessLoadState === "loaded" && readiness?.ready ? "READY" : readinessLoadState === "error" ? "ERROR" : "CHECK"}</span></div>
    <FirstOrderChecklist data={data} onNavigate={onNavigate} />
    <section className="metric-grid"><Metric label="活跃频道" value={metricsAvailable("channels") ? String(data.channels.filter((c) => c.status === "active").length) : "—"} hint={metricsAvailable("channels") ? `${data.channels.length} 个已绑定` : "频道数据尚不可用"} icon={Radio} onClick={() => onNavigate("channels")} /><Metric label="客户总数" value={metricsAvailable("customers") ? String(data.customers.length) : "—"} hint={metricsAvailable("customers") ? "真实 CRM 数据" : "客户数据尚不可用"} icon={Users} onClick={() => onNavigate("customers")} /><Metric label="待处理订单" value={ordersLoaded ? String(pending) : "—"} hint={ordersLoaded ? `${data.orders.length} 笔订单` : "订单数据尚不可用"} icon={Megaphone} /><Metric label="订单总额" value={revenue} hint="按币种/资产分别合计" icon={CircleDollarSign} /></section>
    <section className="panel todo-panel"><PanelTitle title="今日待办" kicker="OPERATIONS QUEUE" /><div className="todo-grid"><TodoItem label="待审核付款" value={ordersLoaded && metricsAvailable("pendingPayments") ? pendingReviews : "—"} hint="付款和订单审核" tone={!ordersLoaded || !metricsAvailable("pendingPayments") ? "attention" : pendingReviews ? "attention" : "good"} onClick={() => onNavigate("finance", "finance-pending")} /><TodoItem label="待审核素材" value={metricsAvailable("media") ? pendingMedia : "—"} hint="素材中心" tone={!metricsAvailable("media") ? "attention" : pendingMedia ? "attention" : "good"} onClick={() => onNavigate("media", "media-pending")} /><TodoItem label="待排期订单" value={ordersLoaded ? scheduled : "—"} hint="进入排期日历" tone={!ordersLoaded ? "attention" : scheduled ? "attention" : "good"} onClick={() => onNavigate("schedules", "schedules-calendar")} /><TodoItem label="发布异常" value={metricsAvailable("tasks") ? publishIssues : "—"} hint="失败 / 不确定任务" tone={!metricsAvailable("tasks") ? "attention" : publishIssues ? "danger" : "good"} onClick={() => onNavigate("publishes", "publishes-tasks")} /><TodoItem label="到期删除失败" value={metricsAvailable("expirationFailures") ? data.expirationFailures : "—"} hint="发布任务运维" tone={!metricsAvailable("expirationFailures") ? "attention" : data.expirationFailures ? "danger" : "good"} onClick={() => onNavigate("publishes", "publishes-expiration")} /></div></section>
    <section className="dashboard-grid"><article className="panel"><PanelTitle title="订单履约" kicker="REAL-TIME" /><div className="progress-list"><Progress label="已发布" value={data.orders.filter((o) => o.status === "published").length} total={Math.max(data.orders.length, 1)} tone="green" /><Progress label="待付款 / 审核" value={data.orders.filter((o) => ["pending_payment", "pending_review"].includes(o.status)).length} total={Math.max(data.orders.length, 1)} tone="orange" /><Progress label="排期中" value={data.orders.filter((o) => ["approved", "scheduled", "publishing"].includes(o.status)).length} total={Math.max(data.orders.length, 1)} tone="blue" /></div><button className="link-button" onClick={() => onNavigate("orders", "orders-list")}>查看全部订单 <ChevronRight size={15} /></button></article><article className="panel"><PanelTitle title="系统状态" kicker="PRODUCTION" /><div className="runtime-list"><Runtime label="API readiness" value={readinessLoadState === "loading" ? "检查中" : readinessLoadState === "error" ? "暂不可用" : readiness?.ready ? "已就绪" : "已阻塞"} good={readinessLoadState === "loaded" && Boolean(readiness?.ready)} /><Runtime label="Telegram Bot Token" value={healthLoadState === "loading" ? "检查中" : healthLoadState === "error" ? "暂不可用" : health?.dependencies.telegram === "configured" ? "已配置" : health?.dependencies.telegram === "not_configured" ? "未配置" : "暂不可用"} good={healthLoadState === "loaded" && health?.dependencies.telegram === "configured"} /><Runtime label="数据库探测" value={readinessLoadState === "loading" ? "检查中" : readinessLoadState === "error" ? "暂不可用" : readiness?.blocking.includes("database") ? "不可用" : "可连接"} good={readinessLoadState === "loaded" && Boolean(readiness && !readiness.blocking.includes("database"))} /><Runtime label="自动发布队列" value={`${data.tasks.length} 个任务`} /></div>{readinessLoadState === "error" && <div className="error-banner" role="alert">readiness 检查不可用：{readinessLoadError || "暂时无法取得依赖检查结果；不要据此判断已验收。"}</div>}{healthLoadState === "error" && <div className="error-banner" role="alert">健康检查不可用：{healthLoadError || "暂时无法确认 Telegram Token 状态。"}</div>}</article></section>
    <section className="panel table-panel"><PanelTitle title="最近订单" kicker="WORKSPACE ACTIVITY" />{data.orders.length ? <OrderTable orders={data.orders.slice(0, 5)} /> : data.setupLoadState.orders === "loading" ? <div className="form-message" role="status">正在加载最近订单…</div> : data.setupLoadState.orders === "error" ? <div className="error-banner" role="alert">最近订单加载失败：{data.setupLoadErrors.orders || "请重试。"} <button type="button" className="secondary-button small" onClick={() => void onRefresh()}>重试</button></div> : <Empty title="还没有订单" text="先绑定频道、创建客户和广告套餐，即可创建第一笔真实订单。" action="去绑定频道" onClick={() => onNavigate("channels")} />}</section>
  </>;
}

function FirstOrderChecklist({ data, onNavigate }: { data: DataState; onNavigate: (page: Page, focus?: WorkspaceFocus) => void }) {
  if (data.setupLoadState.orders === "loaded" && data.orders.length > 0) return null;
  const steps = [
    { resource: "channels" as const, label: "绑定并验证频道", page: "channels" as const, action: "前往频道", ready: data.channels.some((channel) => channel.status === "active" && channel.can_post === 1), readyText: "已有可发布频道；安排排期前还需检查删除权限。", missingText: "绑定频道并完成 Bot 发布权限检查。" },
    { resource: "customers" as const, label: "准备客户", page: "customers" as const, action: "前往客户", ready: data.customers.some((customer) => customer.status === "normal" || customer.status === "active"), readyText: "已有可用于新订单的客户。", missingText: "新增或恢复一位可用于新订单的客户。" },
    { resource: "packages" as const, label: "准备在售套餐", page: "packages" as const, action: "前往套餐", ready: data.packages.some((item) => item.is_enabled === 1), readyText: "已有在售套餐可供新订单选择。", missingText: "创建一个套餐，或恢复已停售套餐。" },
  ];
  const stepState = (step: typeof steps[number]) => {
    const loadState = data.setupLoadState[step.resource];
    if (loadState !== "loaded") return loadState;
    return step.ready ? "ready" : "missing";
  };
  const readyCount = steps.filter((step) => stepState(step) === "ready").length;
  const firstOrderResources = [data.setupLoadState.channels, data.setupLoadState.customers, data.setupLoadState.packages, data.setupLoadState.orders];
  const isChecking = firstOrderResources.some((state) => state === "loading");
  const hasError = firstOrderResources.some((state) => state === "error");
  const nextStep = steps.find((step) => stepState(step) === "missing");
  const statusLabel = { loading: "检查中", loaded: "已读取", error: "检查失败" } as const;
  const stateLabel = { loading: "正在读取当前工作空间数据…", error: "无法读取状态，请点击页面顶部“刷新数据”重试。", missing: "尚未准备", ready: "已就绪" } as const;
  const stateClass = { loading: "is-loading", error: "is-error", missing: "is-missing", ready: "is-ready" } as const;
  const firstOrderState = data.setupLoadState.orders;
  const primaryLabel = isChecking ? "正在检查…" : hasError ? "请先刷新数据重试" : nextStep?.action ?? "前往创建广告订单";
  const progressLabel = isChecking ? "正在检查准备情况" : hasError ? "检查失败，请刷新数据" : `${readyCount} / 3 项已就绪`;
  const primaryTarget: Page = nextStep?.page ?? "orders";

  return <section className="panel first-order-checklist" aria-labelledby="first-order-checklist-title">
    <div className="first-order-header">
      <div className="first-order-copy"><div className="panel-kicker">START HERE</div><h2 id="first-order-checklist-title">准备创建第一笔广告订单</h2><p>先完成 3 项必需准备，再进入订单页。素材是可选项，也可以稍后再审核。</p></div>
      <span className="first-order-progress">{progressLabel}</span>
    </div>
    {firstOrderState !== "loaded" && <p className={`first-order-notice ${firstOrderState === "error" ? "is-error" : "is-loading"}`} role={firstOrderState === "error" ? "alert" : "status"}>{firstOrderState === "error" ? "订单列表加载失败，暂时无法确认是否已有订单；请先刷新数据，避免重复创建。" : "正在确认当前工作空间是否已有订单…"}</p>}
    <ol className="first-order-steps">
      {steps.map((step, index) => {
        const state = stepState(step);
        const detail = state === "ready" ? step.readyText : state === "missing" ? step.missingText : stateLabel[state];
        return <li className={`first-order-step ${stateClass[state]}`} key={step.resource}>
          <span className="first-order-step-number" aria-hidden="true">{state === "ready" ? "✓" : index + 1}</span>
          <div className="first-order-step-content"><div className="first-order-step-heading"><strong>{step.label}</strong><span className={`first-order-step-status ${stateClass[state]}`}>{state === "loading" || state === "error" ? statusLabel[state] : stateLabel[state]}</span></div><p>{detail}</p></div>
          <button type="button" className="first-order-step-link" onClick={() => onNavigate(step.page)}>{step.action}<ChevronRight size={15} /></button>
        </li>;
      })}
    </ol>
    <div className="first-order-footer">
      <span className="first-order-footnote">此清单检查基础资料；订阅额度及最终条件仍会在创建订单时由系统校验。</span>
      <div className="first-order-actions"><button type="button" className="first-order-optional-link" onClick={() => onNavigate("media")}>有广告素材？前往审核（可选）<ChevronRight size={14} /></button><button type="button" className="primary-button" onClick={() => onNavigate(primaryTarget)} disabled={isChecking || hasError}>{primaryLabel}<ChevronRight size={15} /></button></div>
  </div>
</section>;
}
function Metric({ label, value, hint, icon: Icon, onClick }: { label: string; value: string | string[]; hint: string; icon: typeof Radio; onClick?: () => void }) {
  const displayedValue = Array.isArray(value) && value.length > 1
    ? <div className="metric-value-list" role="list" aria-label="订单总额按币种和网络分别汇总">{value.map((item, index) => <div className="metric-value-line" role="listitem" key={`${item}-${index}`}>{item}</div>)}</div>
    : <div className="metric-value">{Array.isArray(value) ? value[0] ?? "—" : value}</div>;
  const content = <><div className="metric-icon"><Icon size={18} /></div><div className="metric-label">{label}</div>{displayedValue}<div className="metric-hint">{hint}</div></>;
  return onClick ? <button className="metric-card" onClick={onClick}>{content}</button> : <div className="metric-card metric-card-static">{content}</div>;
}
function TodoItem({ label, value, hint, tone, onClick }: { label: string; value: number | string; hint: string; tone: "good" | "attention" | "danger"; onClick: () => void }) { return <button className={`todo-item ${tone}`} onClick={onClick}><span className="todo-item-label">{label}</span><strong>{value}</strong><span className="todo-item-hint">{hint}</span><ChevronRight size={15} /></button>; }
function OrderMobileTab({ active, label, count, onClick }: { active: boolean; label: string; count?: number; onClick: () => void }) { return <button type="button" role="tab" aria-selected={active} className={`orders-mobile-tab ${active ? "active" : ""}`} onClick={onClick}><span>{label}</span>{typeof count === "number" && <small>{count}</small>}</button>; }
function Progress({ label, value, total, tone }: { label: string; value: number; total: number; tone: string }) { const percent = Math.min(100, Math.round(value / total * 100)); return <div className="progress-row"><div><span>{label}</span><strong>{value}</strong></div><div className="progress-track"><span className={`progress-fill ${tone}`} style={{ width: `${percent}%` }} /></div></div>; }
function Runtime({ label, value, good }: { label: string; value: string; good?: boolean }) { return <div className="runtime-row"><span>{label}</span><span className={`state-chip ${good ? "good" : ""}`}><span className="mini-dot" />{value}</span></div>; }

function PageContent({ page, data, auth, onRefresh, onActionRefresh, focus, onNavigate }: { page: Page; data: DataState; auth: AuthData; onRefresh: () => Promise<void>; onActionRefresh: () => Promise<DataRefreshResult>; focus: WorkspaceFocus | null; onNavigate: (page: Page, focus?: WorkspaceFocus) => void }) {
  useEffect(() => { if (!focus) return; const timer = window.setTimeout(() => document.getElementById(focus.startsWith("schedule-create:") ? "schedules-create" : focus)?.scrollIntoView({ behavior: "smooth", block: "start" }), 0); return () => window.clearTimeout(timer); }, [focus]);
  if (page === "channels") return <Channels channels={data.channels} loadState={data.setupLoadState.channels} loadError={data.setupLoadErrors.channels ?? ""} onRefresh={onRefresh} />;
  if (page === "customers") return <Customers customers={data.customers} loadState={data.setupLoadState.customers} loadError={data.setupLoadErrors.customers ?? ""} onRefresh={onRefresh} />;
  if (page === "packages") return <Packages packages={data.packages} loadState={data.setupLoadState.packages} loadError={data.setupLoadErrors.packages ?? ""} onRefresh={onRefresh} />;
  if (page === "orders") return <Orders data={data} auth={auth} ordersLoadState={data.setupLoadState.orders} ordersLoadError={data.setupLoadErrors.orders ?? ""} resourceLoadState={{ channels: data.setupLoadState.channels, customers: data.setupLoadState.customers, packages: data.setupLoadState.packages, media: data.setupLoadState.media }} resourceLoadErrors={{ channels: data.setupLoadErrors.channels, customers: data.setupLoadErrors.customers, packages: data.setupLoadErrors.packages, media: data.setupLoadErrors.media }} onRefresh={onRefresh} onActionRefresh={onActionRefresh} focus={focus} onNavigate={onNavigate} />;
  if (page === "finance") return <Finance payments={data.pendingPayments} paymentsLoading={data.setupLoadState.pendingPayments === "loading"} paymentsError={data.pendingPaymentsError} orders={data.orders} auth={auth} onRefresh={onRefresh} />;
  if (page === "settings") return <AlertSettings />;
  if (page === "schedules") return <Schedules schedules={data.schedules} loadState={data.setupLoadState.schedules} loadError={data.setupLoadErrors.schedules ?? ""} data={data} onRefresh={onRefresh} focus={focus} onNavigate={onNavigate} />;
  if (page === "media") return <MediaCenter assets={data.media} loadState={data.setupLoadState.media} loadError={data.setupLoadErrors.media ?? ""} onRefresh={onRefresh} />;
  if (page === "members") return <Members />;
  if (page === "audit") return <Audit />;
  if (page === "subscription") return <SubscriptionPage auth={auth} />;
  return <PublishOperations tasks={data.tasks} tasksLoadState={data.setupLoadState.tasks} tasksLoadError={data.setupLoadErrors.tasks ?? ""} orders={data.orders} schedules={data.schedules} onNavigate={onNavigate} onRefresh={onRefresh} onRefreshData={onActionRefresh} />;
}

function Records({ title, records, empty }: { title: string; records: Record<string, unknown>[]; empty: string }) { return <section className="panel table-panel"><PanelTitle title={title} kicker={`${records.length} RECORDS`} />{records.length ? <div className="record-list">{records.map((record, index) => <div className="record-row" key={String(record.id ?? index)}><div><strong>{String(record.file_name ?? record.order_no ?? record.orderNo ?? "记录")}</strong><span>{String(record.media_type ?? record.status ?? "已入库")}</span></div><StatusBadge status={String(record.status ?? "")} label={statusText[String(record.status)] || String(record.status ?? "已就绪")} /></div>)}</div> : <Empty title="暂无数据" text={empty} />}</section>; }
function OrderTable({ orders }: { orders: Order[] }) { return <div className="data-table overview-order-table" role="table" aria-label="最近订单"><div className="table-head" role="row">{["订单号", "状态", "应收金额", "更新时间"].map((label) => <span role="columnheader" key={label}>{label}</span>)}</div>{orders.map((o) => <div className="table-row" role="row" key={o.id}><TableField label="订单号" className="table-row-title" header><strong>{o.order_no}</strong></TableField><TableField label="状态"><StatusBadge status={o.status} /></TableField><TableField label="应收金额">{money(o.receivable_minor, o.currency, o.currency_scale, o.network)}</TableField><TableField label="更新时间">{new Date(o.updated_at).toLocaleDateString("zh-CN")}</TableField></div>)}</div>; }

export default App;
