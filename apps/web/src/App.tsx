import "./features/overview/styles.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, authenticate, getChannels, getCustomers, getReadiness, getMedia, getExpirationFailures, getOrders, getPackages, getPendingPayments, getPublishTasks, getSchedules, getWorkspaces, selectWorkspace, getPlatformAdminEntryAccess } from "./lib/api";
import type { AuthData, Channel, Customer, MediaAsset, Package, Order, Payment, PublishTask, Schedule, WorkspaceOption, HealthReadiness } from "./lib/api";
import PlatformAdmin from "./features/platform-admin/PlatformAdmin";
import SubscriptionPage from "./features/workspace/SubscriptionPage";
import Members from "./features/workspace/Members";
import Audit from "./features/workspace/Audit";
import AlertSettings from "./features/workspace/AlertSettings";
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
import ResourceLoadFeedback from "./shared/feedback/ResourceLoadFeedback";
import LiquidOverview from "./features/overview/LiquidOverview";
import LiquidModuleFrame from "./app/layouts/LiquidModuleFrame";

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
  const [readiness, setReadiness] = useState<HealthReadiness | null>(null);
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
    setReadinessLoadState("loading"); setReadinessLoadError("");
    const readinessResult = await Promise.allSettled([getReadiness(signal)]).then(([result]) => result);
    if (signal?.aborted) return;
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
    <div className="liquid-route-body">{error && <div className="error-banner" role="alert">{error}</div>}{loadDiagnostics.length > 0 && <details className="diagnostics-panel"><summary>接口诊断（{loadDiagnostics.length}）</summary>{loadDiagnostics.map((item) => <div key={item}>{item}</div>)}</details>}{unknownRoute ? <section className="panel route-state"><h2>没有找到这个工作空间页面</h2><p>可能是链接已更改，或该页面不属于当前工作空间。</p><button type="button" className="primary-button" onClick={() => choose("overview")}>返回概览</button></section> : !canViewWorkspacePage(page, auth.role) ? <section className="panel route-state" role="alert"><h2>当前角色无法访问此页面</h2><p>此入口受工作空间角色限制。服务端仍是权限与业务操作的最终授权方。</p><button type="button" className="secondary-button" onClick={() => choose("overview")}>返回概览</button></section> : page === "overview" ? <LiquidOverview orders={data.orders} channels={data.channels} customers={data.customers} tasks={data.tasks} schedules={data.schedules} mediaCount={data.media.filter((asset) => (asset.review_status || "pending") === "pending").length} pendingPayments={data.pendingPayments.length} loadState={{ orders: data.setupLoadState.orders, channels: data.setupLoadState.channels, customers: data.setupLoadState.customers, tasks: data.setupLoadState.tasks, schedules: data.setupLoadState.schedules, media: data.setupLoadState.media }} onNavigate={choose} /> : <LiquidModuleFrame page={page} auth={auth} data={data} onNavigate={choose} onRefresh={async () => { await loadData(); }}><PageContent key={`${auth.workspace.id}:${page}`} page={page} data={data} auth={auth} onRefresh={async () => { await loadData(); }} onActionRefresh={loadData} focus={workspaceFocus} onNavigate={choose} /></LiquidModuleFrame>}</div>
  </WorkspaceLayout>;
}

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

export default App;
