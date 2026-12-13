import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Activity, Bell, CalendarDays, ChevronRight, CircleDollarSign, ClipboardList, FileImage, LayoutDashboard, Menu, Megaphone, PackageOpen, Radio, RefreshCw, Send, ShieldCheck, Users, X } from "lucide-react";
import type { HealthPayload } from "@tg-ad-manager/contracts";
import { ApiError, authenticate, bindChannel, recheckChannel, unbindChannel, cancelPublishTask, createCustomer, updateCustomer, setCustomerStatus, createOrder, createPackage, updatePackage, setPackageEnabled, createPayment, createSchedule, getChannels, getCustomers, getHealth, getReadiness, getMedia, getOperationsSummary, getExpirationFailures, getTelegramAlertConfiguration, configureTelegramAlerts, downloadPaymentProof, getOrders, getPackages, getPendingPayments, getPendingRefunds, uploadPaymentProof, getPublishTasks, getReconciliation, getOrderTimeline, getSchedules, retryPublishTask, replaceMediaAsset, reviewMediaAsset, retryExpirationFailure, acknowledgeExpirationFailure, reviewPayment, reviewRefund, disburseRefund, submitOrder, createRefund, transitionOrder, getWorkspaceMembers, updateWorkspaceMember, getAuditLogs, getWorkspaces, selectWorkspace, getPlatformAdminEntryAccess, fetchMediaPreview } from "./lib/api";
import type { AuthData, Channel, Customer, MediaAsset, OperationsSummary, ExpirationFailure, Package, Order, Payment, PublishTask, Schedule, Refund, ReconciliationRow, TimelineEvent, WorkspaceMember, WorkspaceOption, AuditLog, HealthReadiness } from "./lib/api";
import { formatScheduleDate, formatScheduleDateTime, getDefaultScheduleTimeZone, getScheduleTimeZoneOptions, scheduleLocalDateTimeToIso } from "./lib/schedule-time";
import { ASSETS, assetScale, formatMoney, parseAtomicAmount } from "./lib/money";
import PlatformAdmin from "./PlatformAdmin";
import SubscriptionPage from "./SubscriptionPage";
import { ConfirmDialog, useConfirmDialog } from "./ConfirmDialog";
import BulkActionBar from "./BulkActionBar";
import StatusBadge from "./StatusBadge";
import Orders from "./Orders";
import PublishOperations from "./PublishOperations";
import Finance from "./Finance";

type Page = "overview" | "channels" | "customers" | "packages" | "orders" | "finance" | "settings" | "schedules" | "media" | "publishes" | "members" | "audit" | "subscription";
type WorkspaceFocus = "finance-pending" | "media-pending" | "orders-list" | "schedules-calendar" | "publishes-tasks" | "publishes-expiration" | `order:${string}` | `schedule-row:${string}` | `schedule-create:${string}` | `publish-task:${string}`;
type NavItem = { id: Page; label: string; icon: typeof LayoutDashboard };
type NavGroup = { label: string; items: NavItem[] };
const navGroups: NavGroup[] = [
  { label: "工作台", items: [{ id: "overview", label: "概览", icon: LayoutDashboard }, { id: "channels", label: "频道", icon: Radio }, { id: "customers", label: "客户", icon: Users }] },
  { label: "广告资源", items: [
    { id: "packages", label: "广告套餐", icon: PackageOpen }, { id: "media", label: "素材中心", icon: FileImage },
  ] },
  { label: "订单处理", items: [
    { id: "orders", label: "广告订单", icon: Megaphone }, { id: "finance", label: "财务审核", icon: CircleDollarSign }, { id: "schedules", label: "排期日历", icon: CalendarDays }, { id: "publishes", label: "发布任务", icon: Send },
  ] },
  { label: "团队管理", items: [{ id: "members", label: "成员管理", icon: Users }, { id: "subscription", label: "订阅权益", icon: CircleDollarSign }] },
  { label: "系统设置", items: [{ id: "settings", label: "告警配置", icon: Bell }, { id: "audit", label: "操作审计", icon: ClipboardList }] },
];
const nav = navGroups.flatMap((group) => group.items);

type SetupLoadStatus = "loading" | "loaded" | "error";
type ProbeLoadStatus = "loading" | "loaded" | "error";
type SetupLoadState = { channels: SetupLoadStatus; customers: SetupLoadStatus; packages: SetupLoadStatus; orders: SetupLoadStatus; schedules: SetupLoadStatus; tasks: SetupLoadStatus; media: SetupLoadStatus; expirationFailures: SetupLoadStatus; pendingPayments: SetupLoadStatus };
const initialSetupLoadState: SetupLoadState = { channels: "loading", customers: "loading", packages: "loading", orders: "loading", schedules: "loading", tasks: "loading", media: "loading", expirationFailures: "loading", pendingPayments: "loading" };
type DataRefreshResult = { ordersRefreshed: boolean; ordersError?: string; tasksRefreshed: boolean; tasksError?: string; superseded?: boolean };
type SetupLoadErrors = Partial<Record<keyof SetupLoadState, string>>;
type DataState = { channels: Channel[]; customers: Customer[]; packages: Package[]; orders: Order[]; schedules: Schedule[]; tasks: PublishTask[]; media: MediaAsset[]; expirationFailures: number; pendingPayments: Payment[]; pendingPaymentsError: string | null; setupLoadState: SetupLoadState; setupLoadErrors: SetupLoadErrors };
const emptyData: DataState = { channels: [], customers: [], packages: [], orders: [], schedules: [], tasks: [], media: [], expirationFailures: 0, pendingPayments: [], pendingPaymentsError: null, setupLoadState: initialSetupLoadState, setupLoadErrors: {} };
const money = (minor: number, currency = "CNY", scale = 2, network?: string | null) => formatMoney(minor, currency, scale, network);
const isRetiredPackage = (item: Package) => item.currency === "TON" || (item.currency === "USDT" && item.network === "TON");
function minorToInput(minor: number, scale: number): string { const atomic = BigInt(Math.trunc(minor)); const divisor = 10n ** BigInt(scale); const whole = atomic / divisor; const fraction = scale ? (atomic % divisor).toString().padStart(scale, "0").replace(/0+$/, "") : ""; return fraction ? `${whole}.${fraction}` : whole.toString(); }
function currencyTotals(orders: Order[]): string[] { const totals = new Map<string, { amount: number; currency: string; scale: number; network?: string | null }>(); for (const order of orders) { const key = `${order.currency}:${order.currency_scale}:${order.network ?? ""}`; const current = totals.get(key) ?? { amount: 0, currency: order.currency, scale: order.currency_scale, network: order.network }; current.amount += Number(order.receivable_minor || 0); totals.set(key, current); } return [...totals.values()].map((item) => money(item.amount, item.currency, item.scale, item.network)); }
const statusText: Record<string, string> = { active: "正常", new: "新客户", normal: "正常", inactive: "已停用", unbound: "已解绑", permission_error: "权限异常", draft: "草稿", pending_payment: "待付款", paid: "已付款", pending_review: "待审核", approved: "已通过", scheduled: "已排期", publishing: "发布中", published: "已发布", completed: "已完成", cancelled: "已取消", failed: "已失败", rejected: "已拒绝", partially_refunded: "部分退款", retrying: "重试中", uncertain: "结果不确定", dead_letter: "死信", queued: "排队中", processing: "处理中", success: "已成功" };
const orderStatusOptions = ["draft", "pending_payment", "paid", "scheduled", "publishing", "published", "completed", "failed", "cancelled"] as const;
const paymentMethodText: Record<string, string> = { wechat: "微信", alipay: "支付宝", crypto: "数字货币", bank_transfer: "银行转账（历史记录）", cash: "现金（历史记录）", other: "其他（历史记录）" };
const readinessBlockerText: Record<string, string> = { database: "数据库连接", database_schema: "生产数据库 schema contract", telegram: "Telegram Bot Token", session_secret: "登录会话密钥", web_app_origin: "Mini App 允许来源", telegram_webhook_secret: "Telegram Webhook Secret", telegram_bot_identity: "Telegram Bot 身份 ID", r2: "付款凭证存储（R2 读写删除权限）" };
type TelegramWebAppUser = { id?: number; photo_url?: string };
type TelegramWebAppWindow = Window & { Telegram?: { WebApp?: { initDataUnsafe?: { user?: TelegramWebAppUser } } } };
function telegramProfilePhotoUrl(telegramUserId: string): string | undefined {
  const user = (window as TelegramWebAppWindow).Telegram?.WebApp?.initDataUnsafe?.user;
  if (!user?.photo_url || (user.id != null && String(user.id) !== telegramUserId)) return undefined;
  return user.photo_url;
}
function ProfileChip({ user }: { user: AuthData["user"] }) {
  const photoUrl = telegramProfilePhotoUrl(user.telegramUserId);
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => setImageFailed(false), [photoUrl]);
  return <div className="profile-chip" aria-label={`当前用户：${user.displayName}`}>{photoUrl && !imageFailed ? <img src={photoUrl} alt="" onError={() => setImageFailed(true)} /> : user.displayName.slice(0, 1)}</div>;
}

function App() {
  const route = window.location.pathname.replace(/\/+$/g, "") || "/";
  return route === "/platform-admin" ? <PlatformAdmin /> : <WorkspaceApp />;
}

function readWorkspaceRoute(pathname: string): { page: Page; known: boolean } {
  const route = pathname.replace(/^\/+|\/+$/g, "");
  if (!route) return { page: "overview", known: true };
  const match = nav.find((item) => item.id === route);
  return match ? { page: match.id, known: true } : { page: "overview", known: false };
}

function canViewPage(page: Page, role: string): boolean {
  if (page === "finance") return ["owner", "admin", "finance"].includes(role);
  if (["settings", "members", "audit"].includes(page)) return ["owner", "admin"].includes(role);
  return true;
}

function WorkspaceApp() {
  const [initialRoute] = useState(() => readWorkspaceRoute(window.location.pathname));
  const [page, setPage] = useState<Page>(initialRoute.page);
  const [unknownRoute, setUnknownRoute] = useState(!initialRoute.known);
  const [mobileOpen, setMobileOpen] = useState(false);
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
  const [workspaceFocus, setWorkspaceFocus] = useState<WorkspaceFocus | null>(null);
  const mobileMenuButtonRef = useRef<HTMLButtonElement>(null);
  const mobileCloseButtonRef = useRef<HTMLButtonElement>(null);
  const navigationRef = useRef<HTMLElement>(null);
  const pageHeadingRef = useRef<HTMLHeadingElement>(null);
  const mobileCloseReasonRef = useRef<"restore-focus" | "navigate">("restore-focus");
  const pendingNavigationFocusRef = useRef(false);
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
    document.documentElement.classList.toggle("mobile-drawer-open", mobileOpen);
    document.body.classList.toggle("mobile-drawer-open", mobileOpen);
    return () => {
      document.documentElement.classList.remove("mobile-drawer-open");
      document.body.classList.remove("mobile-drawer-open");
    };
  }, [mobileOpen]);
  useEffect(() => {
    const syncRoute = () => {
      const next = readWorkspaceRoute(window.location.pathname);
      setPage(next.page); setUnknownRoute(!next.known); setWorkspaceFocus(null); setMobileOpen(false);
    };
    window.addEventListener("popstate", syncRoute);
    return () => window.removeEventListener("popstate", syncRoute);
  }, []);
  useEffect(() => {
    if (!mobileOpen) return;
    const frame = window.requestAnimationFrame(() => mobileCloseButtonRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); setMobileOpen(false); return; }
      if (event.key !== "Tab" || !navigationRef.current) return;
      const focusable = Array.from(navigationRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], select:not([disabled]), input:not([disabled])')).filter((element) => element.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0]; const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !navigationRef.current.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !navigationRef.current.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame); document.removeEventListener("keydown", onKeyDown);
      if (mobileCloseReasonRef.current === "restore-focus") mobileMenuButtonRef.current?.focus();
      mobileCloseReasonRef.current = "restore-focus";
    };
  }, [mobileOpen]);

  useEffect(() => {
    if (!mobileOpen && pendingNavigationFocusRef.current) {
      pendingNavigationFocusRef.current = false;
      pageHeadingRef.current?.focus();
    }
  }, [mobileOpen, page, unknownRoute]);

  const routeTitle = nav.find((item) => item.id === page)?.label ?? "概览";
  useEffect(() => { document.title = `${unknownRoute ? "页面未找到" : routeTitle} · TG Ad Manager`; }, [unknownRoute, routeTitle]);
  const refreshOverview = async () => { await Promise.all([loadData(), loadHealthReadiness()]); };
  if (loading) return <div className="center-state" role="status" aria-live="polite"><div className="loader" /><strong>正在连接 TG Ad Manager</strong><span>验证 Telegram 身份并加载工作空间…</span></div>;
  if (!auth) return <div className="center-state auth-state"><h1>TG Ad Manager</h1><p>{error || "请点击 Telegram 输入框旁的 Open 按钮打开此 Mini App。"}</p><button className="primary-button" onClick={() => window.location.reload()}>重新连接</button></div>;

  const current = nav.find((item) => item.id === page) ?? nav[0];
  const choose = (id: Page, focus?: WorkspaceFocus) => {
    const nextPath = id === "overview" ? "/" : `/${id}`;
    const changed = page !== id || unknownRoute;
    if (mobileOpen) { mobileCloseReasonRef.current = "navigate"; pendingNavigationFocusRef.current = true; }
    setPage(id); setUnknownRoute(false); setWorkspaceFocus(focus ?? null); setMobileOpen(false);
    if (window.location.pathname !== nextPath) {
      if (changed) window.history.pushState({}, "", nextPath);
      else window.history.replaceState({}, "", nextPath);
    }
  };
  const changeWorkspace = async (workspaceId: string) => {
    if (!auth || workspaceId === auth.workspace.id || switchingWorkspace) return;
    setSwitchingWorkspace(true); setError(""); setWorkspaceSwitchError("");
    try { const updated = await selectWorkspace(workspaceId); dataRequestSequence.current += 1; setAuth(updated); setPage("overview"); setUnknownRoute(false); setWorkspaceFocus(null); setMobileOpen(false); setWorkspaceSwitchError(""); setData(emptyData); window.history.replaceState({}, "", "/"); }
    catch (reason) { const detail = reason instanceof Error ? reason.message : "请求失败"; setWorkspaceSwitchError(`工作空间切换失败，当前仍为“${auth.workspace.name}”。${detail}`); }
    finally { setSwitchingWorkspace(false); }
  };
  return <div className="app-shell">
    <main className="main-content">
      <header className="topbar">
        <div className="topbar-leading">
          <button ref={mobileMenuButtonRef} type="button" className="glass-menu-trigger" aria-label="打开工作空间菜单" aria-expanded={mobileOpen} aria-controls="workspace-navigation" onClick={() => setMobileOpen(true)}><Menu size={19} /></button>
          <div className="topbar-brand" aria-label="TG Ad Manager"><span className="brand-name">TG Ad Manager</span></div>
          <div className="breadcrumb"><span>运营工作台</span><ChevronRight size={15} /><strong>{unknownRoute ? "页面未找到" : current.label}</strong></div>
        </div>
        <div className="topbar-actions"><div className="connection-pill" aria-label={readinessLoadState === "loading" ? "基础依赖检查中" : readinessLoadState === "error" ? "基础依赖检查不可用" : readiness?.ready ? "基础依赖可用" : "基础依赖异常"} title={readinessLoadState === "loading" ? "基础依赖检查中" : readinessLoadState === "error" ? "基础依赖检查不可用" : readiness?.ready ? "基础依赖可用" : "基础依赖异常"}><span className={`status-dot ${readinessLoadState === "loaded" && readiness?.ready ? "online" : ""}`} aria-hidden="true" /><span className="connection-label">{readinessLoadState === "loading" ? "基础依赖检查中" : readinessLoadState === "error" ? "基础依赖不可用" : readiness?.ready ? "基础依赖可用" : "基础依赖异常"}</span></div><ProfileChip user={auth.user} /></div>
      </header>
      {mobileOpen && <button type="button" className="glass-nav-backdrop" onClick={() => setMobileOpen(false)} aria-label="关闭工作空间菜单" />}
      <section id="workspace-navigation" ref={navigationRef} className={`glass-navigation ${mobileOpen ? "is-open" : ""}`} role="dialog" aria-modal="true" aria-labelledby="workspace-navigation-title" aria-hidden={!mobileOpen}>
        <div className="glass-navigation-heading"><div><div className="panel-kicker">WORKSPACE MENU</div><h2 id="workspace-navigation-title">快速切换</h2></div><button ref={mobileCloseButtonRef} type="button" className="icon-button glass-close" aria-label="关闭工作空间菜单" onClick={() => setMobileOpen(false)}><X size={18} /></button></div>
        <div className="workspace-switcher"><div className="workspace-avatar">{auth.workspace.name.slice(0, 1)}</div><div className="workspace-copy"><strong>{auth.workspace.name}</strong><span>{auth.role === "owner" ? "工作空间所有者" : auth.role}</span></div>{workspaces.length > 1 && <select aria-label="切换工作空间" className="workspace-select" value={auth.workspace.id} disabled={switchingWorkspace} onChange={(event) => void changeWorkspace(event.target.value)}>{workspaces.map((workspace) => <option key={workspace.workspaceId} value={workspace.workspaceId}>{workspace.workspaceName}</option>)}</select>}</div>
        {workspaceSwitchError && <div className="error-banner workspace-switch-error" role="alert" aria-live="assertive">{workspaceSwitchError}</div>}
        <nav className="main-nav" aria-label="工作空间页面">{navGroups.map((group) => { const visibleItems = group.items.filter((item) => canViewPage(item.id, auth.role)); return visibleItems.length ? <div className="nav-group" key={group.label}><div className="nav-group-label">{group.label}</div>{visibleItems.map(({ id, label, icon: Icon }) => <button type="button" key={id} className={`nav-item nav-item-${id} ${page === id && !unknownRoute ? "active" : ""}`} aria-current={page === id && !unknownRoute ? "page" : undefined} onClick={() => choose(id)}><Icon size={17} /><span>{label}</span>{page === id && !unknownRoute && <span className="active-pip" />}</button>)}</div> : null; })}</nav>
        {canAccessPlatformAdmin && <button type="button" className="nav-item platform-admin-nav" onClick={() => { window.location.assign("/platform-admin"); }}><ShieldCheck size={17} /><span>平台管理</span></button>}
      </section>
      <div className="content-wrap"><section className="page-heading"><div><div className="eyebrow">{auth.workspace.name}</div><h1 ref={pageHeadingRef} tabIndex={-1}>{unknownRoute ? "页面未找到" : current.label}</h1><p className={page === "subscription" ? "subscription-page-subtitle" : undefined}>{unknownRoute ? "此地址不属于当前工作空间。使用下方导航返回可访问页面。" : pageSubtitle(page)}</p></div>{page === "overview" && <button type="button" className="secondary-button toolbar-action-button" aria-label="刷新概览数据" aria-busy={refreshing} onClick={() => void refreshOverview()} disabled={refreshing}><RefreshCw size={15} className={refreshing ? "spin" : ""} />刷新数据</button>}</section>{error && <div className="error-banner" role="alert">{error}</div>}{loadDiagnostics.length > 0 && <details className="diagnostics-panel"><summary>接口诊断（{loadDiagnostics.length}）</summary>{loadDiagnostics.map((item) => <div key={item}>{item}</div>)}</details>}{unknownRoute ? <section className="panel route-state"><h2>没有找到这个工作空间页面</h2><p>可能是链接已更改，或该页面不属于当前工作空间。</p><button type="button" className="primary-button" onClick={() => choose("overview")}>返回概览</button></section> : !canViewPage(page, auth.role) ? <section className="panel route-state" role="alert"><h2>当前角色无法访问此页面</h2><p>此入口受工作空间角色限制。服务端仍是权限与业务操作的最终授权方。</p><button type="button" className="secondary-button" onClick={() => choose("overview")}>返回概览</button></section> : page === "overview" ? <Overview data={data} health={health} healthLoadState={healthLoadState} healthLoadError={healthLoadError} readiness={readiness} readinessLoadState={readinessLoadState} readinessLoadError={readinessLoadError} onNavigate={choose} onRefresh={refreshOverview} /> : <PageContent key={`${auth.workspace.id}:${page}`} page={page} data={data} auth={auth} onRefresh={async () => { await loadData(); }} onActionRefresh={loadData} focus={workspaceFocus} onNavigate={choose} />}</div>
    </main>
  </div>;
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
    <section className="metric-grid"><Metric label="活跃频道" value={metricsAvailable("channels") ? String(data.channels.filter((c) => c.status === "active").length) : "—"} hint={metricsAvailable("channels") ? `${data.channels.length} 个已绑定` : "频道数据尚不可用"} icon={Radio} onClick={() => onNavigate("channels")} /><Metric label="客户总数" value={metricsAvailable("customers") ? String(data.customers.length) : "—"} hint={metricsAvailable("customers") ? "真实 CRM 数据" : "客户数据尚不可用"} icon={Users} onClick={() => onNavigate("customers")} /><Metric label="待处理订单" value={ordersLoaded ? String(pending) : "—"} hint={ordersLoaded ? `${data.orders.length} 笔订单` : "订单数据尚不可用"} icon={Megaphone} /><Metric label="订单总额" value={revenue} hint="按币种/资产分别合计" icon={CircleDollarSign} /></section>
    <section className="panel todo-panel"><PanelTitle title="今日待办" kicker="OPERATIONS QUEUE" /><div className="todo-grid"><TodoItem label="待审核付款" value={ordersLoaded && metricsAvailable("pendingPayments") ? pendingReviews : "—"} hint="付款和订单审核" tone={!ordersLoaded || !metricsAvailable("pendingPayments") ? "attention" : pendingReviews ? "attention" : "good"} onClick={() => onNavigate("finance", "finance-pending")} /><TodoItem label="待审核素材" value={metricsAvailable("media") ? pendingMedia : "—"} hint="素材中心" tone={!metricsAvailable("media") ? "attention" : pendingMedia ? "attention" : "good"} onClick={() => onNavigate("media", "media-pending")} /><TodoItem label="待排期订单" value={ordersLoaded ? scheduled : "—"} hint="进入排期日历" tone={!ordersLoaded ? "attention" : scheduled ? "attention" : "good"} onClick={() => onNavigate("schedules", "schedules-calendar")} /><TodoItem label="发布异常" value={metricsAvailable("tasks") ? publishIssues : "—"} hint="失败 / 不确定任务" tone={!metricsAvailable("tasks") ? "attention" : publishIssues ? "danger" : "good"} onClick={() => onNavigate("publishes", "publishes-tasks")} /><TodoItem label="到期删除失败" value={metricsAvailable("expirationFailures") ? data.expirationFailures : "—"} hint="发布任务运维" tone={!metricsAvailable("expirationFailures") ? "attention" : data.expirationFailures ? "danger" : "good"} onClick={() => onNavigate("publishes", "publishes-expiration")} /></div></section>
    <section className="dashboard-grid"><article className="panel"><PanelTitle title="订单履约" kicker="REAL-TIME" /><div className="progress-list"><Progress label="已发布" value={data.orders.filter((o) => o.status === "published").length} total={Math.max(data.orders.length, 1)} tone="green" /><Progress label="待付款 / 审核" value={data.orders.filter((o) => ["pending_payment", "pending_review"].includes(o.status)).length} total={Math.max(data.orders.length, 1)} tone="orange" /><Progress label="排期中" value={data.orders.filter((o) => ["approved", "scheduled", "publishing"].includes(o.status)).length} total={Math.max(data.orders.length, 1)} tone="blue" /></div><button className="link-button" onClick={() => onNavigate("orders", "orders-list")}>查看全部订单 <ChevronRight size={15} /></button></article><article className="panel"><PanelTitle title="系统状态" kicker="PRODUCTION" /><div className="runtime-list"><Runtime label="API readiness" value={readinessLoadState === "loading" ? "检查中" : readinessLoadState === "error" ? "暂不可用" : readiness?.ready ? "已就绪" : "已阻塞"} good={readinessLoadState === "loaded" && Boolean(readiness?.ready)} /><Runtime label="Telegram Bot Token" value={healthLoadState === "loading" ? "检查中" : healthLoadState === "error" ? "暂不可用" : health?.dependencies.telegram === "configured" ? "已配置" : health?.dependencies.telegram === "not_configured" ? "未配置" : "暂不可用"} good={healthLoadState === "loaded" && health?.dependencies.telegram === "configured"} /><Runtime label="数据库探测" value={readinessLoadState === "loading" ? "检查中" : readinessLoadState === "error" ? "暂不可用" : readiness?.blocking.includes("database") ? "不可用" : "可连接"} good={readinessLoadState === "loaded" && Boolean(readiness && !readiness.blocking.includes("database"))} /><Runtime label="自动发布队列" value={`${data.tasks.length} 个任务`} /></div>{readinessLoadState === "error" && <div className="error-banner" role="alert">readiness 检查不可用：{readinessLoadError || "暂时无法取得依赖检查结果；不要据此判断已验收。"}</div>}{healthLoadState === "error" && <div className="error-banner" role="alert">健康检查不可用：{healthLoadError || "暂时无法确认 Telegram Token 状态。"}</div>}</article></section>
    <section className="panel table-panel"><PanelTitle title="最近订单" kicker="WORKSPACE ACTIVITY" />{data.orders.length ? <OrderTable orders={data.orders.slice(0, 5)} /> : data.setupLoadState.orders === "loading" ? <div className="form-message" role="status">正在加载最近订单…</div> : data.setupLoadState.orders === "error" ? <div className="error-banner" role="alert">最近订单加载失败：{data.setupLoadErrors.orders || "请重试。"} <button type="button" className="secondary-button small" onClick={() => void onRefresh()}>重试</button></div> : <Empty title="还没有订单" text="进入订单页，点击“创建订单”后，系统会检查所需条件并告诉你缺少什么。" action="进入订单" onClick={() => onNavigate("orders")} />}</section>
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
function PanelTitle({ title, kicker, action, className }: { title: string; kicker: string; action?: ReactNode; className?: string }) { return <div className={`panel-heading ${className ?? ""}`}><div><div className="panel-kicker">{kicker}</div><h2>{title}</h2></div>{action}</div>; }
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

function Members() {
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [message, setMessage] = useState("");
  const [operationError, setOperationError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const { confirm, dialog } = useConfirmDialog();
  const [busy, setBusy] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setLoadError("");
    try { setMembers((await getWorkspaceMembers()).members); }
    catch (error) { setLoadError(error instanceof Error ? error.message : "成员列表读取失败"); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);

  const update = async (member: WorkspaceMember, input: { role?: string; status?: string }) => {
    setBusy(member.userId); setMessage(""); setOperationError(""); setLoadError("");
    try {
      await updateWorkspaceMember(member.userId, input);
      setMessage("成员资料已更新");
      await load();
    } catch (error) { setOperationError(error instanceof Error ? error.message : "成员更新失败"); }
    finally { setBusy(null); }
  };
  const changeMemberStatus = async (member: WorkspaceMember) => {
    const nextStatus = member.status === "active" ? "suspended" : "active";
    if (nextStatus === "suspended" && !(await confirm({ title: "确认暂停成员", description: `暂停成员“${member.displayName}”后将无法继续使用当前工作空间。`, confirmLabel: "确认暂停" }))) return;
    await update(member, { status: nextStatus });
  };

  return <>
    <section className="panel table-panel" aria-busy={loading || busy !== null}>
      <PanelTitle title="工作空间成员" kicker={`${members.length} MEMBERS`} action={<button type="button" className="secondary-button small" onClick={() => void load()} disabled={loading || busy !== null} aria-busy={loading}><RefreshCw size={14} className={loading ? "spin" : ""} />刷新</button>} />
      <p className="form-message">当前版本通过 Telegram 用户 ID 建立成员关系；owner 不能被降级或暂停。暂停成员后将无法继续使用当前工作空间。</p>
      {message && <div className="form-message" role="status" aria-live="polite">{message}</div>}
      {operationError && <div className="error-banner" role="alert">成员更新失败：{operationError}。请检查网络连接后重试。</div>}
      {loadError && <div className="error-banner" role="alert">成员列表读取失败：{loadError} <button type="button" className="secondary-button small" onClick={() => void load()} disabled={loading}>重试</button></div>}
      {loading && !members.length ? <div className="form-message" role="status">正在加载成员…</div> : members.length ? <div className="record-list">{members.map((member) => <div className="record-row" key={member.userId}>
        <div><strong>{member.displayName}</strong><span>{member.username ? `@${member.username.replace(/^@/, "")}` : `Telegram ID：${member.telegramUserId}`}</span><small>加入：{new Date(member.joinedAt).toLocaleString("zh-CN")} · 最近登录：{member.lastSeenAt ? new Date(member.lastSeenAt).toLocaleString("zh-CN") : "暂无记录"}</small></div>
        <div className="button-row"><label className="form-field"><span>成员角色</span><select aria-label={`成员 ${member.displayName} 的角色`} value={member.role} disabled={busy !== null || member.role === "owner"} onChange={(e) => void update(member, { role: e.target.value })}><option value="owner">owner</option><option value="admin">admin</option><option value="manager">manager</option><option value="editor">editor</option><option value="finance">finance</option><option value="viewer">viewer</option></select></label><button type="button" className="secondary-button small" disabled={busy !== null || member.role === "owner"} onClick={() => void changeMemberStatus(member)} aria-label={`${member.status === "active" ? "暂停" : "恢复"}成员：${member.displayName}`}>{member.status === "active" ? "暂停" : "恢复"}</button></div>
      </div>)}</div> : !loadError && <Empty title="暂无成员" text="当前工作空间还没有可管理的成员。" />}
    </section>{dialog}
  </>;
}

function Audit() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const load = async () => {
    setLoading(true); setError("");
    try { setLogs((await getAuditLogs()).logs); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "审计日志读取失败"); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);
  return <section className="panel table-panel" aria-busy={loading}>
    <PanelTitle title="操作审计" kicker={`${logs.length} LOGS`} action={<button type="button" className="secondary-button small" onClick={() => void load()} disabled={loading} aria-busy={loading}><RefreshCw size={14} className={loading ? "spin" : ""} />刷新</button>} />
    <p className="form-message">审计记录按当前租户隔离，展示操作者、动作、对象、结果及操作前后摘要；敏感凭证不会写入日志。</p>
    {error && <div className="error-banner" role="alert">审计日志读取失败：{error} <button type="button" className="secondary-button small" onClick={() => void load()} disabled={loading}>重试</button></div>}
    {loading && !logs.length ? <div className="form-message" role="status">正在加载审计日志…</div> : logs.length ? <div className="record-list">{logs.map((log) => <div className="record-row" key={log.id}><div><strong>{log.actorDisplayName || log.actorUserId || "系统"} · {log.action}</strong><span>{log.entityType} / {log.entityId} · {log.result}</span><div className="audit-field"><span className="audit-field-label">操作时间</span><span className="audit-field-value">{new Date(log.createdAt).toLocaleString("zh-CN")}</span></div><div className="audit-field"><span className="audit-field-label">来源</span><span className="audit-field-value">{log.source}</span></div>{(log.beforeSummary || log.afterSummary) && <div className="audit-field"><span className="audit-field-label">变更摘要</span><span className="audit-field-value">前：{log.beforeSummary || "—"} · 后：{log.afterSummary || "—"}</span></div>}</div></div>)}</div> : !error && <Empty title="暂无审计记录" text="后续成员和关键业务操作会在这里按时间倒序显示。" />}
  </section>;
}

function ResourceLoadFeedback({ label, loadState, loadError, hasData, onRefresh }: { label: string; loadState: SetupLoadStatus; loadError: string; hasData: boolean; onRefresh: () => Promise<void> }) {
  if (loadState === "loaded" || (loadState === "loading" && hasData)) return null;
  if (loadState === "loading") return <div className="form-message" role="status">正在加载{label}…</div>;
  return <div className="error-banner" role="alert">{label}加载失败：{loadError || "请重试。"} <button type="button" className="secondary-button small" onClick={() => void onRefresh()}>重试</button></div>;
}

function MediaCenter({ assets, loadState, loadError, onRefresh }: { assets: MediaAsset[]; loadState: SetupLoadStatus; loadError: string; onRefresh: () => Promise<void> }) {
  const [tab, setTab] = useState<"pending" | "all">("pending");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<MediaAsset | null>(null);
  const isDrawerOpen = selected !== null;
  const [note, setNote] = useState("");
  const [replacement, setReplacement] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewMime, setPreviewMime] = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const rejectNoteRef = useRef<HTMLTextAreaElement>(null);
  const detailDrawerRef = useRef<HTMLElement>(null);
  const detailReturnFocusRef = useRef<HTMLElement | null>(null);
  const busyRef = useRef<string | null>(busy);
  busyRef.current = busy;
  const closeDetails = useCallback((force = false) => {
    if (busyRef.current && !force) return;
    setSelected(null);
    setNote("");
    setReplacement("");
  }, []);

  useEffect(() => {
    if (!isDrawerOpen) return;
    const originalBodyOverflow = document.body.style.overflow;
    const originalDocumentOverflow = document.documentElement.style.overflow;
    const returnFocusTarget = detailReturnFocusRef.current;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() => {
      const drawer = detailDrawerRef.current;
      const initialFocus = drawer?.querySelector<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
      (initialFocus ?? drawer)?.focus();
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!busyRef.current) closeDetails();
        return;
      }
      if (event.key !== "Tab" || !detailDrawerRef.current) return;
      const focusable = Array.from(detailDrawerRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')).filter((element) => element.offsetParent !== null);
      if (!focusable.length) { event.preventDefault(); detailDrawerRef.current.focus(); return; }
      const first = focusable[0]; const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !detailDrawerRef.current.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !detailDrawerRef.current.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = originalBodyOverflow;
      document.documentElement.style.overflow = originalDocumentOverflow;
      if (returnFocusTarget?.isConnected) returnFocusTarget.focus();
    };
  }, [isDrawerOpen, closeDetails]);

  useEffect(() => {
    if (!selected) { setPreviewUrl(null); setPreviewMime(""); setPreviewError(""); return; }
    let active = true;
    let objectUrl: string | null = null;
    setPreviewUrl(null); setPreviewMime(""); setPreviewError(""); setPreviewLoading(true);
    void fetchMediaPreview(selected.id).then((blob) => {
      objectUrl = URL.createObjectURL(blob);
      if (!active) { URL.revokeObjectURL(objectUrl); return; }
      setPreviewUrl(objectUrl); setPreviewMime(blob.type || selected.mime_type || "");
    }).catch((reason) => {
      if (active) setPreviewError(reason instanceof Error ? reason.message : "素材预览失败");
    }).finally(() => { if (active) setPreviewLoading(false); });
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [selected]);

  const statusLabel = (status: string) => status === "approved" ? "已通过" : status === "rejected" ? "已驳回" : "待审核";
  const typeLabel = (type: string) => type === "photo" ? "图片" : type === "video" ? "视频" : type === "document" ? "文件" : type;
  const pendingAssets = assets.filter((asset) => (asset.review_status || "pending") !== "approved");
  const visible = assets.filter((asset) => {
    const status = asset.review_status || "pending";
    const matchesTab = tab === "all" || status !== "approved";
    const haystack = `${asset.file_name || ""} ${asset.media_type} ${asset.caption || ""}`.toLowerCase();
    return matchesTab && (!query.trim() || haystack.includes(query.trim().toLowerCase()));
  });
  const alternatives = selected ? assets.filter((candidate) => candidate.id !== selected.id && candidate.media_type === selected.media_type) : [];

  const openDetails = (asset: MediaAsset, trigger: HTMLElement) => {
    detailReturnFocusRef.current = trigger;
    setSelected(asset);
    setNote("");
    setReplacement("");
    setError("");
  };
  const act = async (action: "approved" | "rejected" | "replace") => {
    if (!selected) return;
    if (action === "rejected" && !note.trim()) { setError("请先填写驳回原因"); return; }
    if (action === "replace" && !replacement) { setError("请先选择替换素材"); return; }
    setBusy(action); setMessage(""); setError("");
    try {
      if (action === "replace") {
        await replaceMediaAsset(selected.id, replacement);
        setMessage("素材已替换，并重新进入待审核状态");
        closeDetails(true);
        await onRefresh();
      } else {
        await reviewMediaAsset(selected.id, action, note.trim() || undefined);
        setMessage(action === "approved" ? "素材已审核通过" : "素材已驳回");
        closeDetails(true);
        await onRefresh();
      }
    } catch (reason) { setError(reason instanceof Error ? reason.message : "素材操作失败"); }
    finally { setBusy(null); }
  };
  const keepRejectNoteVisible = () => {
    const scrollToNote = () => rejectNoteRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    scrollToNote();
    window.setTimeout(scrollToNote, 280);
    window.setTimeout(scrollToNote, 560);
  };
  const formatMeta = (asset: MediaAsset) => [typeLabel(asset.media_type), asset.file_size ? `${Math.max(1, Math.round(asset.file_size / 1024))} KB` : "大小未知", asset.media_group_id ? "媒体组" : "单个素材"].join(" · ");
  const formatTime = (value: string) => { const date = new Date(value); return Number.isNaN(date.getTime()) ? "时间未知" : date.toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }); };

  return <>
    <section id="media-pending" className="panel table-panel media-inbox">
      <div className="media-inbox-heading">
        <div><div className="panel-kicker">MEDIA INBOX</div><h2>素材中心</h2><p>先处理待审核素材，点击卡片查看详情。</p></div>
        <div className="media-inbox-count"><strong>{pendingAssets.length}</strong><span>待处理</span></div>
      </div>
      <div className="media-inbox-toolbar">
        <div className="media-inbox-tabs" role="group" aria-label="素材筛选">
          <button type="button" aria-pressed={tab === "pending"} className={tab === "pending" ? "active" : ""} onClick={() => setTab("pending")}>待处理 <b>{pendingAssets.length}</b></button>
          <button type="button" aria-pressed={tab === "all"} className={tab === "all" ? "active" : ""} onClick={() => setTab("all")}>全部素材 <b>{assets.length}</b></button>
        </div>
        <label className="media-search"><span>搜索</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索文件名" aria-label="搜索素材文件名" /></label>
      </div>
      {message && <div className="form-message" role="status">{message}</div>}
      {error && !selected && <div className="error-banner" role="alert">{error}</div>}
      <ResourceLoadFeedback label="素材" loadState={loadState} loadError={loadError} hasData={assets.length > 0} onRefresh={onRefresh} />
      {visible.length ? <div className="media-inbox-list">{visible.map((asset) => {
        const status = asset.review_status || "pending";
        return <button type="button" className="media-inbox-card" key={asset.id} onClick={(event) => openDetails(asset, event.currentTarget)}>
          <span className={`media-inbox-icon ${asset.media_type}`} aria-hidden="true"><FileImage size={19} /></span>
          <span className="media-inbox-card-copy"><strong>{asset.file_name || `${typeLabel(asset.media_type)}素材`}</strong><span>{formatMeta(asset)}</span><small>{formatTime(asset.created_at)}</small></span>
          <span className={`media-inbox-status ${status}`}><i />{statusLabel(status)}<ChevronRight size={16} /></span>
        </button>;
      })}</div> : loadState === "loaded" ? <Empty title={tab === "pending" ? "没有待处理素材" : "暂无素材"} text={query ? "换一个文件名试试。" : "Webhook 收集到的图片、视频、文件和媒体组会出现在这里。"} /> : null}
    </section>
    {selected && <div className="media-detail-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeDetails(); }}>
      <aside ref={detailDrawerRef} className="media-detail-drawer" role="dialog" aria-modal="true" aria-labelledby="media-detail-title" tabIndex={-1}>
        <header className="media-detail-header"><div><div className="panel-kicker">MEDIA DETAIL</div><h2 id="media-detail-title">素材详情</h2></div><button type="button" className="icon-button" onClick={() => closeDetails()} aria-label="关闭素材详情"><X size={18} /></button></header>
        <div className="media-detail-body">
          <div className="media-detail-preview">{previewLoading && <span>正在加载预览…</span>}{previewError && <><FileImage size={30} /><span>{previewError}</span></>}{!previewLoading && !previewError && previewUrl && ((selected.media_type === "photo") || previewMime.startsWith("image/")) && <img src={previewUrl} alt={selected.file_name || "素材预览"} />}{!previewLoading && !previewError && previewUrl && ((selected.media_type === "video") || previewMime.startsWith("video/")) && <video src={previewUrl} controls playsInline preload="metadata" />}{!previewLoading && !previewError && previewUrl && selected.media_type !== "photo" && selected.media_type !== "video" && !previewMime.startsWith("image/") && !previewMime.startsWith("video/") && (previewMime === "application/pdf" ? <iframe src={previewUrl} title={selected.file_name || "文件预览"} /> : <><FileImage size={30} /><span>此文件类型暂不支持内嵌预览</span><a className="secondary-button small" href={previewUrl} download={selected.file_name || "素材文件"}>下载素材</a></>)}</div>
          <div className="media-detail-file"><strong>{selected.file_name || `${typeLabel(selected.media_type)}素材`}</strong><span>{formatMeta(selected)}</span><small>上传于 {formatTime(selected.created_at)}</small>{selected.caption && <p>{selected.caption}</p>}</div>
          <div className="media-detail-status"><span>审核状态</span><b className={`status-inline ${selected.review_status || "pending"}`}>{statusLabel(selected.review_status || "pending")}</b>{selected.review_note && <p>上次备注：{selected.review_note}</p>}</div>
          {(selected.review_status || "pending") !== "approved" && <label className="form-field media-reject-field"><span>驳回原因</span><textarea ref={rejectNoteRef} onFocus={keepRejectNoteVisible} value={note} onChange={(event) => setNote(event.target.value)} placeholder="说明需要修改的地方" rows={3} /></label>}
          {alternatives.length > 0 && <div className="media-replace-section"><label className="form-field"><span>替换为其他素材</span><select value={replacement} onChange={(event) => setReplacement(event.target.value)}><option value="">暂不替换</option>{alternatives.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.file_name || `${typeLabel(candidate.media_type)}素材`}</option>)}</select></label><button type="button" className="secondary-button" onClick={() => void act("replace")} disabled={busy !== null || !replacement}>{busy === "replace" ? "替换中…" : "确认替换"}</button></div>}
          {error && <div className="error-banner" role="alert">{error}</div>}
        </div>
        <footer className="media-detail-actions">{(selected.review_status || "pending") !== "approved" && <button type="button" className="primary-button" onClick={() => void act("approved")} disabled={busy !== null}>{busy === "approved" ? "处理中…" : "通过素材"}</button>}{(selected.review_status || "pending") !== "approved" && <button type="button" className="danger-button" onClick={() => void act("rejected")} disabled={busy !== null}>{busy === "rejected" ? "处理中…" : "驳回素材"}</button>}</footer>
      </aside>
    </div>}
  </>;
}

function Channels({ channels, loadState, loadError, onRefresh }: { channels: Channel[]; loadState: SetupLoadStatus; loadError: string; onRefresh: () => Promise<void> }) {
  const [chatId, setChatId] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const { confirm, dialog } = useConfirmDialog();
  const bind = async (value: string) => {
    setBusy("bind"); setMessage(""); setError("");
    try { await bindChannel(value); setChatId(""); setMessage("频道绑定成功，权限检查已完成"); await onRefresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "频道绑定失败"); }
    finally { setBusy(null); }
  };
  const recheck = async (channel: Channel) => {
    setBusy(`recheck:${channel.id}`); setMessage(""); setError("");
    try { await recheckChannel(channel.id); setMessage(`已重新检查「${channel.title || channel.username || channel.telegram_chat_id}」权限`); await onRefresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "权限检查失败"); }
    finally { setBusy(null); }
  };
  const unbind = async (channel: Channel) => {
    if (!(await confirm({ title: "确认解绑频道", description: "解绑会阻止新订单选择此频道；已经创建的发布排期和到期删除任务仍会继续执行。尚未排期的订单需要重新绑定后才能排期。", confirmLabel: "确认解绑" }))) return;
    setBusy(`unbind:${channel.id}`); setMessage(""); setError("");
    try { await unbindChannel(channel.id); setMessage("频道已软解绑；历史订单和已创建任务保留"); await onRefresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "频道解绑失败"); }
    finally { setBusy(null); }
  };
  const rebind = async (channel: Channel) => {
    if (!(await confirm({ title: "确认重新绑定频道", description: "将重新检查 Bot 管理员权限并恢复此频道供新订单选择。", confirmLabel: "继续绑定" }))) return;
    await bind(channel.telegram_chat_id);
  };
  return <><section className="action-panel panel"><div><div className="panel-kicker">CHANNEL ACCESS</div><h2>绑定 Telegram 频道</h2><p>先将 @TGAdOpsBot 添加为频道管理员，并授予发布、编辑和删除消息权限，再输入频道用户名或 Chat ID。</p></div><form className="inline-form" onSubmit={(event) => { event.preventDefault(); if (busy === null && chatId.trim()) void bind(chatId.trim()); }}><label className="form-field"><span>频道用户名或 Chat ID *</span><input value={chatId} onChange={(e) => setChatId(e.target.value)} placeholder="例如 @your_channel 或 -100…" autoCapitalize="none" autoCorrect="off" /></label><button type="submit" className="primary-button" disabled={busy !== null || !chatId.trim()}>{busy === "bind" ? "检查中…" : "绑定并检查"}</button></form>{message && <div className="form-message" role="status">{message}</div>}{error && <div className="error-banner" role="alert">{error}</div>}</section><section className="panel table-panel"><PanelTitle title="已绑定频道" kicker={`${channels.length} CHANNELS`} /><ResourceLoadFeedback label="频道" loadState={loadState} loadError={loadError} hasData={channels.length > 0} onRefresh={onRefresh} />{channels.length ? <ChannelTable channels={channels} busy={busy} onRecheck={(channel) => void recheck(channel)} onUnbind={(channel) => void unbind(channel)} onRebind={(channel) => void rebind(channel)} /> : loadState === "loaded" ? <Empty title="暂无已绑定频道" text="绑定第一个频道后，广告套餐和订单才能选择真实投放渠道。" /> : null}</section>{dialog}</>;
}
function Customers({ customers, loadState, loadError, onRefresh }: { customers: Customer[]; loadState: SetupLoadStatus; loadError: string; onRefresh: () => Promise<void> }) {
  const [editing, setEditing] = useState<Customer | null>(null);
  const [name, setName] = useState(""); const [contact, setContact] = useState(""); const [telegramUserId, setTelegramUserId] = useState(""); const [telegramUsername, setTelegramUsername] = useState(""); const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false); const [message, setMessage] = useState(""); const [error, setError] = useState("");
  const { confirm, dialog } = useConfirmDialog();
  const customerFormRef = useRef<HTMLFormElement>(null);
  const customerNameInputRef = useRef<HTMLInputElement>(null);
  const [editFocusRequest, setEditFocusRequest] = useState(0);
  const reset = () => { setEditing(null); setName(""); setContact(""); setTelegramUserId(""); setTelegramUsername(""); setNotes(""); setMessage(""); setError(""); };
  const beginEdit = (customer: Customer) => { setEditing(customer); setName(customer.name); setContact(customer.contact ?? ""); setTelegramUserId(customer.telegram_user_id ?? ""); setTelegramUsername(customer.telegram_username ?? ""); setNotes(customer.notes ?? ""); setError(""); setMessage(""); setEditFocusRequest((request) => request + 1); };
  useEffect(() => {
    if (!editFocusRequest) return;
    const frame = window.requestAnimationFrame(() => {
      customerFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      customerNameInputRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [editFocusRequest]);
  const submit = async () => {
    if (!name.trim()) { setError("请填写客户名称"); return; }
    setBusy(true); setError(""); setMessage("");
    const input = { name: name.trim(), contact: contact.trim() || undefined, telegramUserId: telegramUserId.trim() || undefined, telegramUsername: telegramUsername.trim() || undefined, source: editing?.source ?? "manual", notes: notes.trim() || undefined, status: editing?.status ?? "normal" };
    try {
      const successMessage = editing ? "客户资料已更新；历史订单快照不变" : "客户已创建";
      if (editing) await updateCustomer(editing.id, input);
      else await createCustomer({ ...input, status: undefined });
      reset(); setMessage(successMessage); await onRefresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : editing ? "客户更新失败" : "客户新增失败"); }
    finally { setBusy(false); }
  };
  const toggleStatus = async (customer: Customer) => {
    const status = customer.status === "inactive" ? "normal" : "inactive";
    if (status === "inactive" && !(await confirm({ title: "确认停用客户", description: "停用后该客户不能创建新订单；历史订单、付款和退款记录会保留。", confirmLabel: "确认停用" }))) return;
    setBusy(true); setError(""); setMessage("");
    try { await setCustomerStatus(customer.id, status); setMessage(status === "inactive" ? "客户已停用；历史记录保留" : "客户已恢复，可用于新订单"); await onRefresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "客户状态更新失败"); }
    finally { setBusy(false); }
  };
  return <><section className="action-panel panel customer-form-panel"><form ref={customerFormRef} className="customer-form-panel" onSubmit={(event) => { event.preventDefault(); if (!busy) void submit(); }}><div className="customer-form-heading"><div><div className="panel-kicker">CRM</div><h2>{editing ? `编辑客户：${editing.name}` : "新增客户"}</h2><p>填写 Telegram 用户 ID 或用户名后，系统才能向客户发送订单状态通知；停用仅阻止新订单，历史记录保留。</p></div><div className="button-row customer-form-actions"><button type="submit" className="primary-button" disabled={busy}>{busy ? "保存中…" : editing ? "保存修改" : "保存客户"}</button>{editing && <button type="button" className="secondary-button" onClick={reset} disabled={busy}>取消编辑</button>}</div></div><div className="form-grid customer-form-grid"><label className="form-field"><span>客户名称 *</span><input ref={customerNameInputRef} value={name} onChange={(e) => setName(e.target.value)} autoComplete="organization" /></label><label className="form-field"><span>联系方式</span><input value={contact} onChange={(e) => setContact(e.target.value)} autoComplete="tel" /></label><label className="form-field"><span>Telegram 用户 ID</span><input value={telegramUserId} onChange={(e) => setTelegramUserId(e.target.value)} inputMode="numeric" /></label><label className="form-field"><span>Telegram 用户名</span><input value={telegramUsername} onChange={(e) => setTelegramUsername(e.target.value)} autoCapitalize="none" autoCorrect="off" /></label><label className="form-field"><span>客户备注</span><input value={notes} onChange={(e) => setNotes(e.target.value)} /></label></div>{message && <div className="form-message" role="status">{message}</div>}{error && <div className="error-banner" role="alert">{error}</div>}</form></section><section className="panel table-panel"><PanelTitle title="客户列表" kicker={`${customers.length} CUSTOMERS`} /><ResourceLoadFeedback label="客户" loadState={loadState} loadError={loadError} hasData={customers.length > 0} onRefresh={onRefresh} />{customers.length ? <CustomerTable customers={customers} busy={busy} onEdit={beginEdit} onToggleStatus={(customer) => void toggleStatus(customer)} /> : loadState === "loaded" ? <Empty title="暂无客户" text="先新增一个客户，再创建订单。" /> : null}</section>{dialog}</>;
}
function Packages({ packages, loadState, loadError, onRefresh }: { packages: Package[]; loadState: SetupLoadStatus; loadError: string; onRefresh: () => Promise<void> }) {
  const [editing, setEditing] = useState<Package | null>(null);
  const [name, setName] = useState(""); const [adType, setAdType] = useState("text"); const [price, setPrice] = useState(""); const [currency, setCurrency] = useState("CNY"); const [network, setNetwork] = useState("TRON"); const [publishCount, setPublishCount] = useState("1");
  const [message, setMessage] = useState(""); const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  const { confirm, dialog } = useConfirmDialog();
  const scale = assetScale(currency, editing?.currency === currency ? editing.currency_scale : undefined); const networks = ASSETS.find((asset) => asset.code === currency)?.networks ?? [];
  const legacyUsdtNetwork = editing?.currency === "USDT" && editing.network === "TON" && currency === "USDT";
  const retiredSelection = currency === "TON" || Boolean(legacyUsdtNetwork && network === "TON");
  const showNetworkSelect = networks.length > 1 || legacyUsdtNetwork;
  const reset = () => { setEditing(null); setName(""); setAdType("text"); setPrice(""); setCurrency("CNY"); setNetwork("TRON"); setPublishCount("1"); };
  const beginEdit = (item: Package) => { setEditing(item); setName(item.name); setAdType(item.ad_type); setCurrency(item.currency); setNetwork(item.network || "TRON"); setPrice(minorToInput(item.price_minor, item.currency_scale)); setPublishCount(String(item.publish_count || 1)); setMessage(""); setError(""); };
  const submit = async () => {
    setBusy(true); setMessage(""); setError("");
    try {
      const input = { name: name.trim(), adType, description: editing?.description, priceMinor: parseAtomicAmount(price, scale), currency, network: networks.length ? network : undefined, publishCount: Number(publishCount), displayDurationSeconds: editing?.display_duration_seconds ?? undefined, pinDurationSeconds: editing?.pin_duration_seconds ?? undefined, publishIntervalSeconds: editing?.publish_interval_seconds ?? undefined, autoUnpin: editing?.auto_unpin === 1, attemptAutoDelete: editing?.attempt_auto_delete === 1, deleteFailurePolicy: editing?.delete_failure_policy ?? "manual", discountPriceMinor: editing?.discount_price_minor ?? undefined, isPublic: editing ? Boolean(editing.is_public) : true };
      if (editing) { await updatePackage(editing.id, input); setMessage("套餐资料已更新；已创建订单的价格快照不变"); }
      else { await createPackage(input); setMessage("套餐已创建"); }
      reset(); await onRefresh();
    } catch (e) { setError(e instanceof Error ? e.message : editing ? "更新套餐失败" : "创建套餐失败"); }
    finally { setBusy(false); }
  };
  const toggleEnabled = async (item: Package) => {
    const enabled = item.is_enabled !== 1;
    if (enabled && isRetiredPackage(item)) return;
    if (!enabled && !(await confirm({ title: "确认停售套餐", description: "停售后不能用于新订单；已创建订单的价格与排期不受影响。", confirmLabel: "确认停售" }))) return;
    setBusy(true); setError(""); setMessage("");
    try { await setPackageEnabled(item.id, enabled); setMessage(enabled ? "套餐已恢复在售" : "套餐已停售；历史订单不受影响"); await onRefresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "套餐状态更新失败"); }
    finally { setBusy(false); }
  };
  return <>
    <section className="action-panel panel">
      <div><div className="panel-kicker">PACKAGE CATALOG</div><h2>{editing ? `编辑套餐：${editing.name}` : "创建广告套餐"}</h2><p>改价只影响新订单；已创建订单沿用当时的价格、币种和网络快照。停售仅阻止新订单。</p></div>
      <div className="form-grid">
        <label className="form-field"><span>套餐名称 *</span><input value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="form-field"><span>广告类型 *</span><input value={adType} onChange={(e) => setAdType(e.target.value)} /></label>
        <label className="form-field"><span>币种 / 资产 *</span><select value={currency} onChange={(e) => { setCurrency(e.target.value); setPrice(""); const next = ASSETS.find((asset) => asset.code === e.target.value); setNetwork(next?.networks[0] ?? "TRON"); }}>{editing?.currency === "TON" && <option value="TON" disabled>TON（历史套餐）</option>}{ASSETS.map((asset) => <option key={asset.code} value={asset.code}>{asset.label}</option>)}</select></label>
        {showNetworkSelect ? <label className="form-field"><span>区块链网络 *</span><select value={network} onChange={(e) => setNetwork(e.target.value)}>{legacyUsdtNetwork && <option value="TON" disabled>TON（历史网络）</option>}{networks.map((value) => <option key={value} value={value}>{value}</option>)}</select></label> : networks.length === 1 ? <div className="form-field"><span>区块链网络</span><div className="form-message">{networks[0]}</div></div> : null}
        <label className="form-field"><span>套餐价格（{currency}，最多 {scale} 位小数）*</span><input type="text" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></label>
        <label className="form-field"><span>发布次数 *</span><input type="number" min="1" step="1" value={publishCount} onChange={(e) => setPublishCount(e.target.value)} /></label>
        <div className="button-row"><button type="button" className="primary-button" onClick={() => void submit()} disabled={busy || retiredSelection || !name.trim() || !price.trim()}>{busy ? "保存中…" : editing ? "保存修改" : "创建套餐"}</button>{editing && <button type="button" className="secondary-button" onClick={reset} disabled={busy}>取消编辑</button>}</div>
      </div>
      {editing?.currency === "TON" && currency === "TON" && <div className="form-message" role="status">旧 TON 币种套餐仅保留历史记录，不能再用于新订单。可改选 CNY、USD 或 USDT 并重新填写价格后保存。</div>}
      {legacyUsdtNetwork && network === "TON" && <div className="form-message" role="status">旧 USDT-TON 套餐仅保留历史记录，不能用于新订单。选择 TRON 并确认价格后，可将其迁移为 USDT-TRON 套餐。</div>}
      {message && <div className="form-message" role="status">{message}</div>}{error && <div className="error-banner" role="alert">{error}</div>}
    </section>
    <section className="panel table-panel"><PanelTitle title="广告套餐" kicker={`${packages.length} PACKAGES`} /><ResourceLoadFeedback label="套餐" loadState={loadState} loadError={loadError} hasData={packages.length > 0} onRefresh={onRefresh} />{packages.length ? <div className="package-grid">{packages.map((item) => <article className="package-card" key={item.id}><div className="package-top"><span className="package-type">{item.ad_type}</span><span className={`state-chip ${isRetiredPackage(item) ? "" : item.is_enabled ? "good" : ""}`}>{isRetiredPackage(item) ? item.currency === "TON" ? "币种已停用" : "TON 网络已停用" : item.is_enabled ? "在售" : "已停售"}</span></div><h3>{item.name}</h3><p>{item.description || "未填写套餐说明"}</p><strong>{money(item.price_minor, item.currency, item.currency_scale, item.network)}</strong><small>{item.publish_count} 次发布 · {item.is_public ? "公开" : "私有"}</small><div className="button-row package-actions"><button type="button" className="secondary-button small" onClick={() => beginEdit(item)} disabled={busy}>编辑</button><button type="button" className="secondary-button small" onClick={() => void toggleEnabled(item)} disabled={busy || (isRetiredPackage(item) && item.is_enabled !== 1)}>{isRetiredPackage(item) ? item.is_enabled ? "停用旧套餐" : "旧选项已停用" : item.is_enabled ? "停售" : "恢复在售"}</button></div></article>)}</div> : loadState === "loaded" ? <Empty title="暂无广告套餐" text="创建第一个可售套餐后即可创建订单。" /> : null}</section>{dialog}
  </>;
}

function AlertSettings() {
  const [chatId, setChatId] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [loadState, setLoadState] = useState<"loading" | "loaded" | "error">("loading");
  const [configuration, setConfiguration] = useState<Awaited<ReturnType<typeof getTelegramAlertConfiguration>> | null>(null);
  const loadConfiguration = useCallback(async () => {
    setLoadState("loading");
    setLoadError("");
    try {
      setConfiguration(await getTelegramAlertConfiguration());
      setLoadState("loaded");
      return true;
    } catch (reason) {
      setLoadError(reason instanceof Error ? reason.message : "告警配置读取失败");
      setLoadState("error");
      return false;
    }
  }, []);
  useEffect(() => { void loadConfiguration(); }, [loadConfiguration]);
  const save = async () => {
    const value = chatId.trim();
    if (!value) { setError("请输入 Telegram 群组、频道用户名或数字 Chat ID"); return; }
    setBusy(true); setMessage(""); setError("");
    try {
      const result = await configureTelegramAlerts(value);
      if (!result.configured) throw new Error("服务端未确认告警目标已保存");
      setChatId("");
      setMessage("告警接收目标已保存。页面不会显示完整 Chat ID 或 Bot Token。");
      if (!(await loadConfiguration())) setMessage("告警接收目标已保存，但无法重新读取当前配置状态；请稍后重试查看。");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "告警配置失败，请确认当前账号是 owner/admin");
    } finally { setBusy(false); }
  };
  const savedState = loadState === "loading" ? "读取中…" : loadState === "error" ? "状态未知" : configuration?.configured ? `已配置 · ${configuration.destinations.length} 个活动目标` : "尚未配置";
  return <>
    <section className="action-panel panel">
      <div><div className="panel-kicker">TELEGRAM OPERATIONS ALERTS</div><h2>配置 Telegram 告警</h2><p>输入一个接收运维告警的群组或频道 Chat ID。私有群通常是 -100 开头的数字；公开频道可填写 @username。保存会添加或重新启用此目标，不会自动移除其他已保存目标。</p></div>
      <form className="form-grid alert-settings-form" onSubmit={(event) => { event.preventDefault(); if (!busy && loadState !== "loading" && chatId.trim()) void save(); }}>
        <label className="form-field"><span>告警接收目标 *</span><input value={chatId} onChange={(event) => setChatId(event.target.value)} placeholder="例如 -1001234567890 或 @my_alerts" autoCapitalize="none" autoCorrect="off" /></label>
        <button type="submit" className="primary-button" disabled={busy || loadState === "loading" || !chatId.trim()}>{busy ? "保存中…" : loadState === "loading" ? "正在读取配置…" : "保存告警目标"}</button>
      </form>
      {message && <div className="form-message" role="status" aria-live="polite">{message}</div>}
      {error && <div className="error-banner" role="alert">{error}</div>}
    </section>
    <section className="panel table-panel">
      <PanelTitle title="配置状态" kicker="SERVER-SAVED SETTINGS" />
      {loadState === "loading" && <div className="form-message" role="status" aria-live="polite">正在读取当前工作空间的告警配置…</div>}
      {loadState === "error" && <div className="error-banner" role="alert">无法读取当前工作空间的告警配置：{loadError} <button type="button" className="secondary-button small" onClick={() => void loadConfiguration()}>重试</button></div>}
      <div className="runtime-list">
        <Runtime label="服务端保存状态" value={savedState} good={loadState === "loaded" && Boolean(configuration?.configured)} />
        {loadState === "loaded" && configuration?.destinations.map((destination, index) => <Runtime key={`${destination.maskedDestination}-${destination.updatedAt}-${index}`} label={`已保存目标 ${index + 1}（脱敏）`} value={`${destination.maskedDestination} · 更新于 ${new Date(destination.updatedAt).toLocaleString("zh-CN")}`} good />)}
        {loadState === "loaded" && !configuration?.configured && <Runtime label="已保存目标" value="暂无" />}
        <Runtime label="本地草稿" value={chatId.trim() ? "待保存" : "无待保存草稿"} good={!chatId.trim()} />
        <Runtime label="Bot 身份" value="@TGAdOpsBot" good />
        <Runtime label="Bot 权限" value="需允许发送消息" />
        <Runtime label="Token 安全" value="不会暴露到前端" good />
      </div>
      <p className="form-message">此处仅列出当前工作空间独立保存的目标；接收目标仅显示脱敏值。平台级默认渠道（若存在）不在此列示。请先把 Bot 加入目标群/频道并授予发送消息权限。</p>
    </section>
  </>;
}
function Schedules({ schedules, loadState, loadError, data, onRefresh, focus, onNavigate }: { schedules: Schedule[]; loadState: SetupLoadStatus; loadError: string; data: DataState; onRefresh: () => Promise<void>; focus: WorkspaceFocus | null; onNavigate: (page: Page, focus?: WorkspaceFocus) => void }) {
  const [orderId, setOrderId] = useState(""); const [startAt, setStartAt] = useState(""); const [endAt, setEndAt] = useState(""); const [idempotencyKey, setIdempotencyKey] = useState(() => `schedule-request:${crypto.randomUUID()}`); const [message, setMessage] = useState(""); const [error, setError] = useState(""); const [busy, setBusy] = useState(false); const [createdCount, setCreatedCount] = useState(0);
  const [deviceTimeZone] = useState(getDefaultScheduleTimeZone);
  const [timeZone, setTimeZone] = useState(deviceTimeZone);
  const requestedScheduleOrderId = focus?.startsWith("schedule-create:") ? focus.slice("schedule-create:".length) : "";
  useEffect(() => { if (requestedScheduleOrderId && data.orders.some((order) => order.id === requestedScheduleOrderId && order.status === "approved")) setOrderId(requestedScheduleOrderId); }, [requestedScheduleOrderId, data.orders]);
  const submit = async () => {
    if (!orderId) { setError("请选择订单并填写有效的开始和结束时间"); return; }
    let startIso: string;
    let endIso: string;
    try {
      startIso = scheduleLocalDateTimeToIso(startAt, timeZone);
      endIso = scheduleLocalDateTimeToIso(endAt, timeZone);
    } catch (e) {
      setError(e instanceof Error ? e.message : "请选择有效的日期和时间");
      return;
    }
    if (Date.parse(endIso) <= Date.parse(startIso)) { setError("结束时间必须晚于开始时间"); return; }
    setBusy(true); setMessage(""); setError("");
    try {
      await createSchedule(orderId, { scheduleType: "once", startAt: startIso, endAt: endIso, timezone: timeZone, idempotencyKey });
      setCreatedCount((count) => count + 1); setMessage("排期已创建，发布任务已进入队列；可继续选择下一笔订单"); setOrderId(""); setStartAt(""); setEndAt(""); setIdempotencyKey(`schedule-request:${crypto.randomUUID()}`); await onRefresh();
    } catch (e) { setError(e instanceof Error ? e.message : "创建排期失败"); }
    finally { setBusy(false); }
  };
  const approvedOrders = data.orders.filter((o) => o.status === "approved");
  const timeZoneOptions = getScheduleTimeZoneOptions(deviceTimeZone);
  const timeZoneLabels: Record<string, string> = { "Asia/Shanghai": "Asia/Shanghai（中国标准时间）", UTC: "UTC（协调世界时）", "Asia/Tokyo": "Asia/Tokyo（日本标准时间）", "Asia/Singapore": "Asia/Singapore（新加坡时间）", "Europe/London": "Europe/London（伦敦时间）", "Europe/Berlin": "Europe/Berlin（中欧时间）", "America/New_York": "America/New_York（纽约时间）", "America/Los_Angeles": "America/Los_Angeles（洛杉矶时间）" };
  return <>
    <section id="schedules-create" className="action-panel panel">
      <div><div className="panel-kicker">PUBLISH SCHEDULING</div><h2>创建发布排期</h2><p>只有已审核通过的订单可以进入生产排期；创建后会生成发布任务。</p>{createdCount > 0 && <small className="form-message" role="status">本轮已连续创建 {createdCount} 笔排期</small>}</div>
      <div className="form-grid">
        <label className="form-field"><span>已通过订单 *</span><select value={orderId} onChange={(e) => setOrderId(e.target.value)}><option value="">选择已通过订单</option>{approvedOrders.map((o) => <option key={o.id} value={o.id}>{o.order_no} · {money(o.receivable_minor, o.currency, o.currency_scale, o.network)}</option>)}</select></label>
        <label className="form-field"><span>排期时区 *</span><select value={timeZone} onChange={(e) => setTimeZone(e.target.value)}>{timeZoneOptions.map((zone) => <option key={zone} value={zone}>{timeZoneLabels[zone] ?? `${zone}（设备当前时区）`}</option>)}</select></label>
        <label className="form-field"><span>开始时间（{timeZone}）*</span><input type="datetime-local" value={startAt} onChange={(e) => setStartAt(e.target.value)} /></label>
        <label className="form-field"><span>结束时间（{timeZone}）*</span><input type="datetime-local" value={endAt} min={startAt || undefined} onChange={(e) => setEndAt(e.target.value)} /></label>
        <button type="button" className="primary-button" onClick={() => void submit()} disabled={busy || !orderId || !startAt || !endAt}>{busy ? "创建中…" : "创建排期"}</button>
      </div>
      <p className="form-message">时间默认采用此设备的时区；可切换为其他时区。所选时区将用于解释输入时间，并用于显示已保存排期。</p>
      {message && <div className="form-message" role="status">{message}</div>}{error && <div className="error-banner" role="alert">{error}</div>}
    </section>
    <section id="schedules-calendar" className="panel table-panel">
      <PanelTitle title="排期日历" kicker={`${schedules.length} SCHEDULES`} />
      <ResourceLoadFeedback label="排期" loadState={loadState} loadError={loadError} hasData={schedules.length > 0} onRefresh={onRefresh} />
      {schedules.length ? <div className="schedule-list">{schedules.map((s) => { const task = data.tasks.find((item) => item.scheduleId === s.id); return <div className="schedule-row" id={`schedule-row:${s.id}`} key={s.id}><div className="date-box">{formatScheduleDate(s.startAt, s.timezone)}</div><div className="schedule-row-detail"><strong>订单 {s.orderNo || "订单编号缺失"}</strong><span>{formatScheduleDateTime(s.startAt, s.timezone)}</span><span className="schedule-row-status">排期 <StatusBadge status={s.status} />{task && <> · 发布任务 <StatusBadge status={task.status} label={task.status === "succeeded" ? "已发布" : undefined} /></>}</span></div></div>; })}</div> : loadState === "loaded" ? <Empty title="暂无排期" text="订单审核通过后，可以创建发布排期。" /> : null}
    </section>
  </>;
}
function Records({ title, records, empty }: { title: string; records: Record<string, unknown>[]; empty: string }) { return <section className="panel table-panel"><PanelTitle title={title} kicker={`${records.length} RECORDS`} />{records.length ? <div className="record-list">{records.map((record, index) => <div className="record-row" key={String(record.id ?? index)}><div><strong>{String(record.file_name ?? record.order_no ?? record.orderNo ?? "记录")}</strong><span>{String(record.media_type ?? record.status ?? "已入库")}</span></div><StatusBadge status={String(record.status ?? "")} label={statusText[String(record.status)] || String(record.status ?? "已就绪")} /></div>)}</div> : <Empty title="暂无数据" text={empty} />}</section>; }
function TableField({ label, children, className = "", header = false }: { label: string; children: ReactNode; className?: string; header?: boolean }) { return <div role={header || className.includes("table-row-title") ? "rowheader" : "cell"} className={`table-field${className ? ` ${className}` : ""}`} data-label={label}><span className="table-field-label">{label}</span>{children}</div>; }
function OrderTable({ orders }: { orders: Order[] }) { return <div className="data-table overview-order-table" role="table" aria-label="最近订单"><div className="table-head" role="row">{["订单号", "状态", "应收金额", "更新时间"].map((label) => <span role="columnheader" key={label}>{label}</span>)}</div>{orders.map((o) => <div className="table-row" role="row" key={o.id}><TableField label="订单号" className="table-row-title" header><strong>{o.order_no}</strong></TableField><TableField label="状态"><StatusBadge status={o.status} /></TableField><TableField label="应收金额">{money(o.receivable_minor, o.currency, o.currency_scale, o.network)}</TableField><TableField label="更新时间">{new Date(o.updated_at).toLocaleDateString("zh-CN")}</TableField></div>)}</div>; }
function ChannelTable({ channels, busy, onRecheck, onUnbind, onRebind }: { channels: Channel[]; busy: string | null; onRecheck: (channel: Channel) => void; onUnbind: (channel: Channel) => void; onRebind: (channel: Channel) => void }) {
  return <div className="data-table channel-table" role="table" aria-label="已绑定频道"><div className="table-head" role="row">{["频道", "状态", "发布", "权限", "操作"].map((label) => <span role="columnheader" key={label}>{label}</span>)}</div>{channels.map((channel) => <div className="table-row" role="row" key={channel.id}><TableField label="频道" className="table-row-title"><strong>{channel.title || channel.username || channel.telegram_chat_id}</strong></TableField><TableField label="状态"><StatusBadge status={channel.status} /></TableField><TableField label="发布">{channel.can_post ? "可发布" : "无权限"}</TableField><TableField label="权限">{[channel.can_post && "发布", channel.can_pin && "置顶", channel.can_delete && "删除"].filter(Boolean).join(" · ") || "待检查"}</TableField><TableField label="操作" className="table-actions"><div className="button-row">{channel.status === "unbound" ? <button className="secondary-button small" onClick={() => onRebind(channel)} disabled={busy !== null}>重新绑定</button> : <><button className="secondary-button small" onClick={() => onRecheck(channel)} disabled={busy !== null}>{busy === `recheck:${channel.id}` ? "检查中…" : "重新检查"}</button><button className="secondary-button small" onClick={() => onUnbind(channel)} disabled={busy !== null || channel.status === "unbound"}>{busy === `unbind:${channel.id}` ? "解绑中…" : "解绑"}</button></>}</div></TableField></div>)}</div>;
}
function CustomerTable({ customers, busy, onEdit, onToggleStatus }: { customers: Customer[]; busy: boolean; onEdit: (customer: Customer) => void; onToggleStatus: (customer: Customer) => void }) {
  return <>
    <div className="customer-card-list" role="list" aria-label="客户简要信息">
      {customers.map((customer) => <details className="customer-card" role="listitem" key={customer.id}>
        <summary className="customer-card-summary">
          <span className="customer-card-summary-main"><strong>{customer.name}</strong></span>
          <span className="customer-card-summary-spend"><span>累计消费 </span>{money(customer.total_spend_minor)}</span>
          <span className="customer-card-summary-status"><StatusBadge status={customer.status} /></span>
          <ChevronRight className="customer-card-chevron" size={15} aria-hidden="true" />
        </summary>
        <div className="customer-card-details">
          <div className="customer-card-facts">
            <div className="customer-card-fact"><span>Telegram 用户名</span><strong>{customer.telegram_username ? `@${customer.telegram_username.replace(/^@/, "")}` : "未填写"}</strong></div>
            <div className="customer-card-fact"><span>Telegram 用户 ID</span><strong>{customer.telegram_user_id || "未填写"}</strong></div>
            <div className="customer-card-fact customer-card-fact-contact"><span>联系方式</span><strong>{customer.contact || "未填写"}</strong></div>
          </div>
          <div className="button-row customer-card-actions">
            <button className="secondary-button small" onClick={() => onEdit(customer)} disabled={busy}>编辑</button>
            <button className="secondary-button small" onClick={() => onToggleStatus(customer)} disabled={busy}>{customer.status === "inactive" ? "恢复" : "停用"}</button>
          </div>
        </div>
      </details>)}
    </div>
    <div className="data-table customer-table customer-table-desktop" role="table" aria-label="客户列表"><div className="table-head" role="row">{["客户", "Telegram 身份", "联系方式", "状态", "累计消费", "操作"].map((label) => <span role="columnheader" key={label}>{label}</span>)}</div>{customers.map((customer) => <div className="table-row customer-row" role="row" key={customer.id}><TableField label="客户" className="table-row-title customer-card-name"><strong>{customer.name}</strong></TableField><TableField label="Telegram 身份" className="customer-card-telegram"><div className="customer-telegram-identity"><span><small>用户名</small><strong>{customer.telegram_username ? `@${customer.telegram_username.replace(/^@/, "")}` : "未填写"}</strong></span><span><small>用户 ID</small><strong>{customer.telegram_user_id || "未填写"}</strong></span></div></TableField><TableField label="联系方式" className="customer-card-contact">{customer.contact || "—"}</TableField><TableField label="状态" className="customer-card-status"><StatusBadge status={customer.status} /></TableField><TableField label="累计消费" className="customer-card-spend">{money(customer.total_spend_minor)}</TableField><TableField label="操作" className="table-actions customer-card-actions"><div className="button-row"><button className="secondary-button small" onClick={() => onEdit(customer)} disabled={busy}>编辑</button><button className="secondary-button small" onClick={() => onToggleStatus(customer)} disabled={busy}>{customer.status === "inactive" ? "恢复" : "停用"}</button></div></TableField></div>)}</div>
  </>;
}
function Empty({ title, text, action, onClick }: { title: string; text: string; action?: string; onClick?: () => void }) { return <div className="empty-state"><div className="empty-icon"><Activity size={20} /></div><h3>{title}</h3><p>{text}</p>{action && <button className="secondary-button" onClick={onClick}>{action}<ChevronRight size={15} /></button>}</div>; }

export default App;
