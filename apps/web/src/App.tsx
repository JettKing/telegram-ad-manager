import { useEffect, useMemo, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Bell,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  CircleDollarSign,
  Clock3,
  Command,
  CreditCard,
  FileImage,
  Filter,
  FolderOpen,
  HelpCircle,
  LayoutDashboard,
  LifeBuoy,
  Menu,
  Megaphone,
  MoreHorizontal,
  PackageCheck,
  Plus,
  Radio,
  Search,
  Send,
  Settings2,
  ShieldCheck,
  Sparkles,
  Tag,
  Users,
  WalletCards,
  X,
  Zap,
} from "lucide-react";
import { ApiError, apiConfig, authenticate, getChannels, getCustomers, getHealth, getMedia, getOperationsSummary, getPackages, getPendingPayments, getPendingRefunds, getPublishTasks, getReconciliation, getSchedules, getSubscriptionOverview, getTelegramAlertConfiguration, getWorkspaceMembers, getOrders } from "./lib/api";
import type { AuthData, Channel, Customer, HealthPayload, MediaAsset, OperationsSummary, Order, Package, Payment, PublishTask, ReconciliationRow, Refund, Schedule, SubscriptionOverview, TelegramAlertConfiguration, WorkspaceMember } from "./lib/api";
import { initializeTelegramWebApp, triggerTelegramTap } from "./lib/telegram";
import PlatformAdmin from "./features/platform-admin/PlatformAdmin";

type PageId = "overview" | "orders" | "schedules" | "publishing" | "channels" | "media" | "customers" | "finance" | "subscription" | "settings";

type NavItem = { id: PageId; label: string; icon: LucideIcon; badge?: string };
type NavGroup = { label: string; items: NavItem[] };

const navGroups: NavGroup[] = [
  { label: "工作台", items: [{ id: "overview", label: "概览", icon: LayoutDashboard }] },
  {
    label: "广告运营",
    items: [
      { id: "orders", label: "订单", icon: Megaphone },
      { id: "schedules", label: "发布排期", icon: CalendarDays },
      { id: "publishing", label: "发布队列", icon: Send },
    ],
  },
  {
    label: "资源管理",
    items: [
      { id: "channels", label: "频道", icon: Radio },
      { id: "media", label: "素材库", icon: FolderOpen },
      { id: "customers", label: "客户", icon: Users },
    ],
  },
  {
    label: "财务与设置",
    items: [
      { id: "finance", label: "财务", icon: WalletCards },
      { id: "subscription", label: "订阅方案", icon: CreditCard },
      { id: "settings", label: "工作区设置", icon: Settings2 },
    ],
  },
];

const pageMeta: Record<PageId, { eyebrow: string; title: string; description: string }> = {
  overview: { eyebrow: "工作台 / 2026 年 12 月", title: "运营概览", description: "今天的广告履约进展，一眼掌握。" },
  orders: { eyebrow: "广告运营 / 订单", title: "订单中心", description: "跟踪每一笔广告订单，从确认到发布完成。" },
  schedules: { eyebrow: "广告运营 / 发布排期", title: "发布排期", description: "把即将发布的广告排进一个清晰的执行节奏。" },
  publishing: { eyebrow: "广告运营 / 发布队列", title: "发布队列", description: "监控 Telegram 发布任务与异常重试。" },
  channels: { eyebrow: "资源管理 / 频道", title: "频道管理", description: "管理已绑定频道与可发布权限。" },
  media: { eyebrow: "资源管理 / 素材库", title: "素材库", description: "审核、整理并复用所有广告素材。" },
  customers: { eyebrow: "资源管理 / 客户", title: "客户与合作方", description: "沉淀客户关系，让复购变得更简单。" },
  finance: { eyebrow: "财务与设置 / 财务", title: "财务工作台", description: "收款、核账与退款都在这里保持清晰。" },
  subscription: { eyebrow: "财务与设置 / 订阅方案", title: "订阅方案", description: "当前计划、使用额度和团队权益。" },
  settings: { eyebrow: "财务与设置 / 工作区设置", title: "工作区设置", description: "调整通知、成员和 Telegram 连接。" },
};

type DashboardOrder = { code: string; title: string; client: string; channel: string; amount: string; status: string; tone: string; time: string };
type ApiStatus = "checking" | "connected" | "auth-required" | "error";

const statusLabels: Record<string, string> = { draft: "草稿", pending_payment: "待付款", paid: "已付款", pending_review: "待审核", approved: "已通过", scheduled: "已排期", publishing: "发布中", published: "已发布", completed: "已完成", cancelled: "已取消", failed: "失败" };
const statusTones: Record<string, string> = { draft: "blue", pending_payment: "amber", paid: "green", pending_review: "blue", approved: "violet", scheduled: "amber", publishing: "blue", published: "green", completed: "green", cancelled: "blue", failed: "amber" };
function formatLiveAmount(order: Order) { return `${order.currency === "CNY" ? "¥" : order.currency} ${(Number(order.receivable_minor || 0) / 10 ** (order.currency_scale || 2)).toLocaleString("zh-CN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`; }
function liveOrderToDashboard(order: Order): DashboardOrder {
  let content: Record<string, unknown> = {};
  try { content = JSON.parse(order.content_json || "{}"); } catch { /* keep safe fallback */ }
  const title = typeof content.title === "string" ? content.title : `广告订单 ${order.order_no}`;
  return { code: order.order_no, title, client: order.customer_id.slice(0, 8), channel: order.channel_id.slice(0, 10), amount: formatLiveAmount(order), status: statusLabels[order.status] ?? order.status, tone: statusTones[order.status] ?? "blue", time: new Date(order.updated_at || order.created_at).toLocaleDateString("zh-CN", { month: "2-digit", day: "2-digit" }) };
}

function App() {
  const [page, setPage] = useState<PageId>("overview");
  const [platformAdminOpen, setPlatformAdminOpen] = useState(() => new URLSearchParams(window.location.search).get("platform-admin") === "1");
  const [range, setRange] = useState("本月");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [apiStatus, setApiStatus] = useState<ApiStatus>("checking");
  const [apiMessage, setApiMessage] = useState("正在检查真实 API…");
  const [auth, setAuth] = useState<AuthData | null>(null);
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [liveOrders, setLiveOrders] = useState<Order[]>([]);
  const [liveChannels, setLiveChannels] = useState<Channel[]>([]);
  const [liveCustomers, setLiveCustomers] = useState<Customer[]>([]);
  const [liveSchedules, setLiveSchedules] = useState<Schedule[]>([]);
  const [livePublishTasks, setLivePublishTasks] = useState<PublishTask[]>([]);
  const [liveMedia, setLiveMedia] = useState<MediaAsset[]>([]);
  const [livePayments, setLivePayments] = useState<Payment[]>([]);
  const [liveRefunds, setLiveRefunds] = useState<Refund[]>([]);
  const [liveReconciliation, setLiveReconciliation] = useState<ReconciliationRow[]>([]);
  const [liveSubscription, setLiveSubscription] = useState<SubscriptionOverview | null>(null);
  const [liveOperations, setLiveOperations] = useState<OperationsSummary | null>(null);
  const [livePackages, setLivePackages] = useState<Package[]>([]);
  const [liveMembers, setLiveMembers] = useState<WorkspaceMember[]>([]);
  const [liveAlerts, setLiveAlerts] = useState<TelegramAlertConfiguration | null>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (platformAdminOpen) return;
    initializeTelegramWebApp();
    const controller = new AbortController();
    void (async () => {
      try {
        const healthResponse = await getHealth(controller.signal);
        if (!healthResponse.ok) throw new ApiError(healthResponse.error.code, healthResponse.error.message, 503);
        setHealth(healthResponse.data);
        try {
          const session = await authenticate();
          if (controller.signal.aborted) return;
          setAuth(session);
          const results = await Promise.allSettled([getOrders(), getChannels(), getCustomers(), getSchedules(), getPublishTasks(), getMedia(), getPendingPayments(), getPendingRefunds(), getReconciliation(), getSubscriptionOverview(), getOperationsSummary(), getPackages(), getWorkspaceMembers(), getTelegramAlertConfiguration()]);
          if (controller.signal.aborted) return;
          const value = <T,>(index: number): T | null => results[index].status === "fulfilled" ? results[index].value as T : null;
          setLiveOrders(value<{ orders: Order[] }>(0)?.orders ?? []);
          setLiveChannels(value<{ channels: Channel[] }>(1)?.channels ?? []);
          setLiveCustomers(value<{ customers: Customer[] }>(2)?.customers ?? []);
          setLiveSchedules(value<{ schedules: Schedule[] }>(3)?.schedules ?? []);
          setLivePublishTasks(value<{ tasks: PublishTask[] }>(4)?.tasks ?? []);
          setLiveMedia(value<{ assets: MediaAsset[] }>(5)?.assets ?? []);
          setLivePayments(value<{ payments: Payment[] }>(6)?.payments ?? []);
          setLiveRefunds(value<{ refunds: Refund[] }>(7)?.refunds ?? []);
          setLiveReconciliation(value<{ orders: ReconciliationRow[] }>(8)?.orders ?? []);
          setLiveSubscription(value<SubscriptionOverview>(9));
          setLiveOperations(value<OperationsSummary>(10));
          setLivePackages(value<{ packages: Package[] }>(11)?.packages ?? []);
          setLiveMembers(value<{ members: WorkspaceMember[] }>(12)?.members ?? []);
          setLiveAlerts(value<TelegramAlertConfiguration>(13));
          setApiStatus("connected");
          setApiMessage(`已连接 · ${session.workspace.name}`);
        } catch (error) {
          if (error instanceof ApiError && error.code === "INIT_DATA_REQUIRED") {
            setApiStatus("auth-required");
            setApiMessage("API 在线 · 请在 Telegram Mini App 中登录");
          } else {
            setApiStatus("error");
            setApiMessage(error instanceof Error ? error.message : "业务数据加载失败");
          }
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setApiStatus("error");
          setApiMessage(error instanceof Error ? error.message : "无法连接真实 API");
        }
      }
    })();
    return () => controller.abort();
  }, [platformAdminOpen]);

  const meta = pageMeta[page];
  const activeNav = useMemo(() => navGroups.flatMap((group) => group.items).find((item) => item.id === page), [page]);

  const navigate = (next: PageId) => {
    triggerTelegramTap();
    setPage(next);
    setMobileOpen(false);
    window.history.replaceState({}, "", next === "overview" ? "/" : `/${next === "settings" ? "workspace/settings" : next}`);
  };

  const showNotice = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(null), 2600);
  };

  const openPlatformAdmin = () => {
    triggerTelegramTap();
    window.history.pushState({}, "", "/?platform-admin=1");
    setPlatformAdminOpen(true);
  };

  const handleMainTouchStart = (event: React.TouchEvent<HTMLElement>) => {
    const touch = event.touches[0];
    if (touch) touchStart.current = { x: touch.clientX, y: touch.clientY };
  };
  const handleMainTouchEnd = (event: React.TouchEvent<HTMLElement>) => {
    const start = touchStart.current;
    const touch = event.changedTouches[0];
    touchStart.current = null;
    if (!start || !touch || window.innerWidth > 720 || mobileOpen) return;
    const horizontal = touch.clientX - start.x;
    const vertical = Math.abs(touch.clientY - start.y);
    if (start.x < 28 && horizontal > 72 && vertical < 80) setMobileOpen(true);
  };

  if (platformAdminOpen) return <PlatformAdmin />;

  return (
    <div className="app-shell">
      <div className="ambient ambient-one" />
      <div className="ambient ambient-two" />
      <aside className={`sidebar ${mobileOpen ? "sidebar-open" : ""}`}>
        <div className="brand-row">
          <div className="brand-mark"><span>tg</span></div>
          <div className="brand-copy"><strong>TG Ad Manager</strong><span>OPERATIONS OS</span></div>
          <button className="mobile-close icon-button" aria-label="关闭菜单" onClick={() => setMobileOpen(false)}><X size={18} /></button>
        </div>

        <button className="workspace-switcher" onClick={() => showNotice("工作区切换器已准备就绪") }>
          <div className="workspace-avatar">N</div>
          <div className="workspace-name"><strong>{auth?.workspace.name ?? "Northstar Media"}</strong><span>{auth ? `${auth.role.toUpperCase()} WORKSPACE` : "BUSINESS WORKSPACE"}</span></div>
          <ChevronDown size={15} />
        </button>

        <nav className="sidebar-nav" aria-label="主导航">
          {navGroups.map((group) => (
            <div className="nav-group" key={group.label}>
              <span className="nav-group-label">{group.label}</span>
              {group.items.map((item) => {
                const Icon = item.icon;
                return <button className={`nav-item ${page === item.id ? "active" : ""}`} key={item.id} onClick={() => navigate(item.id)}>
                  <Icon size={17} strokeWidth={page === item.id ? 2.25 : 1.8} />
                  <span>{item.label}</span>
                  {item.badge && <em>{item.badge}</em>}
                </button>;
              })}
            </div>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="upgrade-card">
            <div className="upgrade-icon"><Sparkles size={15} /></div>
            <strong>解锁更多增长能力</strong>
            <span>升级 Business，释放多频道自动化。</span>
            <button onClick={() => navigate("subscription")}>查看方案 <ArrowUpRight size={13} /></button>
          </div>
          <div className="sidebar-links"><button onClick={() => showNotice("帮助中心即将上线")}><HelpCircle size={15} />帮助中心</button><button onClick={() => navigate("settings")}><Settings2 size={15} />设置</button><button onClick={openPlatformAdmin}><ShieldCheck size={15} />平台管理</button></div>
          <div className="profile-row"><div className="profile-avatar">{auth?.user.displayName.slice(0, 2).toUpperCase() ?? "YL"}</div><div><strong>{auth?.user.displayName ?? "Yuki Lin"}</strong><span>{auth?.role ?? "管理员"}</span></div><MoreHorizontal size={17} /></div>
        </div>
      </aside>

      {mobileOpen && <button className="sidebar-scrim" aria-label="关闭导航" onClick={() => setMobileOpen(false)} />}

      <main className="main-area" onTouchStart={handleMainTouchStart} onTouchEnd={handleMainTouchEnd}>
        <header className="topbar">
          <button className="mobile-menu icon-button" aria-label="打开菜单" onClick={() => setMobileOpen(true)}><Menu size={20} /></button>
          <div className="breadcrumb"><span>{auth?.workspace.name ?? "Northstar Media"}</span><ChevronRight size={14} /><strong>{activeNav?.label ?? "概览"}</strong></div>
          <div className="topbar-actions">
            <div className={`api-status-chip ${apiStatus}`} title={`${apiConfig.baseUrl} · ${apiMessage}`}><i />{apiStatus === "checking" ? "API 检查中" : apiStatus === "connected" ? "真实数据" : apiStatus === "auth-required" ? "待 Telegram 登录" : "API 异常"}</div>
            <button className="command-search" onClick={() => showNotice("搜索已聚焦，试试输入订单号") }><Search size={15} /><span>搜索订单、客户或频道…</span><kbd><Command size={11} /> K</kbd></button>
            <button className="top-icon icon-button" aria-label="通知" onClick={() => showNotice("暂无真实运营提醒数据")}><Bell size={18} /></button>
            <div className="top-avatar">YL</div>
          </div>
        </header>

        <div className="content-wrap">
          <section className="page-header">
            <div><span className="eyebrow">{meta.eyebrow}</span><h1>{meta.title}</h1><p>{meta.description}</p></div>
            <div className="page-actions"><button className="ghost-button" onClick={() => showNotice("筛选条件已打开")}><Filter size={15} />筛选</button><button className="primary-button" onClick={() => setModalOpen(true)}><Plus size={16} />新建订单</button></div>
          </section>

          {page === "overview" ? <Overview range={range} setRange={setRange} navigate={navigate} showNotice={showNotice} apiStatus={apiStatus} apiMessage={apiMessage} health={health} liveOrders={liveOrders} liveChannels={liveChannels} liveCustomers={liveCustomers} liveSchedules={liveSchedules} livePublishTasks={livePublishTasks} liveOperations={liveOperations} /> : <ModuleView page={page} setModalOpen={setModalOpen} showNotice={showNotice} liveOrders={liveOrders} liveChannels={liveChannels} liveCustomers={liveCustomers} liveSchedules={liveSchedules} livePublishTasks={livePublishTasks} liveMedia={liveMedia} livePayments={livePayments} liveRefunds={liveRefunds} liveReconciliation={liveReconciliation} liveSubscription={liveSubscription} livePackages={livePackages} liveMembers={liveMembers} liveAlerts={liveAlerts} />}
        </div>
      </main>

      {!modalOpen && <nav className="mobile-dock" aria-label="移动端快捷导航"><button className={page === "overview" ? "active" : ""} onClick={() => navigate("overview")}><LayoutDashboard size={17} /><span>概览</span></button><button className={page === "orders" ? "active" : ""} onClick={() => navigate("orders")}><Megaphone size={17} /><span>订单</span></button><button className={page === "schedules" ? "active" : ""} onClick={() => navigate("schedules")}><CalendarDays size={17} /><span>排期</span></button><button className={page === "channels" ? "active" : ""} onClick={() => navigate("channels")}><Radio size={17} /><span>频道</span></button><button onClick={() => setMobileOpen(true)}><Menu size={17} /><span>菜单</span></button></nav>}

      {modalOpen && <NewOrderModal onClose={() => setModalOpen(false)} onCreate={() => { setModalOpen(false); showNotice("请先接入真实工作区后再创建订单"); }} />}
      {notice && <div className="toast"><div className="toast-check"><Check size={14} /></div>{notice}</div>}
    </div>
  );
}

function Overview({ range, setRange, navigate, showNotice, apiStatus, apiMessage, health, liveOrders, liveChannels, liveCustomers, liveSchedules, livePublishTasks, liveOperations }: { range: string; setRange: (value: string) => void; navigate: (page: PageId) => void; showNotice: (message: string) => void; apiStatus: ApiStatus; apiMessage: string; health: HealthPayload | null; liveOrders: Order[]; liveChannels: Channel[]; liveCustomers: Customer[]; liveSchedules: Schedule[]; livePublishTasks: PublishTask[]; liveOperations: OperationsSummary | null }) {
  const dashboardOrders = liveOrders.map(liveOrderToDashboard);
  const revenue = liveOrders.reduce((total, order) => total + Number(order.receivable_minor || 0) / 10 ** (order.currency_scale || 2), 0);
  const revenueLabel = liveOrders.length ? `¥ ${revenue.toLocaleString("zh-CN", { maximumFractionDigits: 0 })}` : "—";
  const activeChannels = liveChannels.filter((channel) => channel.status === "active").length;
  const activeOrders = liveOrders.filter((order) => !["completed", "cancelled"].includes(order.status)).length;
  return <>
    <div className={`integration-banner ${apiStatus}`}><span className="integration-pulse" /><div><strong>{apiStatus === "connected" ? "已接入真实工作区数据" : apiStatus === "auth-required" ? "真实 API 已连通，等待 Telegram 登录" : apiStatus === "checking" ? "正在检查真实 API" : "真实 API 暂不可用"}</strong><span>{apiMessage}{health ? ` · ${health.service} ${health.version}` : ` · ${apiConfig.baseUrl}`}</span></div><button onClick={() => showNotice(apiStatus === "connected" ? "数据已来自生产 API" : "请从 Telegram Mini App 打开此页面")}>{apiStatus === "connected" ? "已同步" : "查看联调说明"}</button></div>
    <section className="kpi-grid">
      <KpiCard label="总收入" value={revenueLabel} change={liveOrders.length ? "实时" : "—"} detail={liveOrders.length ? "来自真实订单" : "暂无真实订单数据"} icon={CircleDollarSign} tone="violet" trend="up" />
      <KpiCard label="活跃订单" value={liveOrders.length ? String(activeOrders) : "—"} change={liveOrders.length ? "实时" : "—"} detail={liveOrders.length ? "工作区订单" : "暂无真实订单数据"} icon={Megaphone} tone="blue" trend="up" />
      <KpiCard label="待发布任务" value={livePublishTasks.length ? String(livePublishTasks.filter((task) => !["completed", "cancelled", "published"].includes(task.status)).length) : "—"} change={livePublishTasks.length ? "实时" : "—"} detail={livePublishTasks.length ? "来自真实发布队列" : "暂无真实发布任务数据"} icon={Send} tone="amber" trend="down" />
      <KpiCard label="客户总数" value={liveCustomers.length ? String(liveCustomers.length) : "—"} change={liveCustomers.length ? "实时" : "—"} detail={liveCustomers.length ? "工作区客户" : "暂无真实客户数据"} icon={Users} tone="green" trend="up" />
    </section>

    <section className="main-grid">
      <article className="glass-card revenue-card">
        <div className="card-heading"><div><span className="card-kicker">REVENUE OVERVIEW</span><h2>收入趋势</h2></div><div className="range-tabs">{["本周", "本月", "本季"].map((item) => <button key={item} className={range === item ? "selected" : ""} onClick={() => setRange(item)}>{item}</button>)}</div></div>
        <div className="chart-summary"><strong>{revenueLabel}</strong><span>{liveOrders.length ? "LIVE" : "暂无数据"} <em>{liveOrders.length ? "来自真实订单" : "需要登录后加载"}</em></span></div>
        <div className="chart-empty-state">登录 Telegram Mini App 后，这里只显示真实订单收入趋势。</div>
      </article>

      <article className="glass-card channel-card">
        <div className="card-heading"><div><span className="card-kicker">CHANNEL HEALTH</span><h2>频道表现</h2></div><button className="circle-link" onClick={() => navigate("channels")} aria-label="查看全部频道"><ArrowUpRight size={15} /></button></div>
        <div className="channel-total"><strong>{activeChannels || "—"}</strong><span>{liveChannels.length ? "个活跃频道" : "暂无真实频道数据"}</span><em>{liveChannels.length ? "实时" : "—"}</em></div>
        <div className="channel-list">{liveChannels.length ? liveChannels.slice(0, 3).map((channel, index) => <ChannelRow key={channel.id} name={channel.title} handle={channel.username ? `@${channel.username.replace(/^@/, "")}` : channel.telegram_chat_id} value={channel.can_post ? "可发布" : "需检查"} percent={channel.can_post ? 100 : 48} color={( ["violet", "blue", "cyan"] as const)[index % 3]} />) : <EmptyData text="登录后加载真实频道数据。" />}</div>
        <button className="text-link" onClick={() => navigate("channels")}>查看频道分析 <ChevronRight size={14} /></button>
      </article>
    </section>

    <section className="lower-grid">
      <article className="glass-card orders-card">
        <div className="card-heading"><div><span className="card-kicker">RECENT ORDERS</span><h2>最近订单</h2></div><button className="text-link" onClick={() => navigate("orders")}>查看全部 <ChevronRight size={14} /></button></div>
        <div className="orders-table"><div className="table-head"><span>订单信息</span><span>客户</span><span>排期</span><span>金额</span><span>状态</span><span /></div>{dashboardOrders.length ? dashboardOrders.slice(0, 5).map((order) => <div className="table-row" key={order.code}><div className="order-title"><div className="order-symbol"><Tag size={14} /></div><div><strong>{order.title}</strong><span>{order.code} · {order.channel}</span></div></div><span className="client-name">{order.client}</span><span className="schedule-time"><Clock3 size={13} />{order.time}</span><strong className="order-amount">{order.amount}</strong><StatusBadge label={order.status} tone={order.tone} /><button className="row-menu" onClick={() => showNotice(`${order.code} 更多操作已打开`)} aria-label="更多操作"><MoreHorizontal size={17} /></button></div>) : <EmptyData text="暂无真实订单数据。登录 Telegram Mini App 后加载。" />}</div>
      </article>

      <article className="glass-card queue-card">
        <div className="card-heading"><div><span className="card-kicker">UP NEXT</span><h2>发布队列</h2></div><button className="circle-link" onClick={() => navigate("publishing")} aria-label="查看发布队列"><ArrowUpRight size={15} /></button></div>
        <div className="queue-date"><CalendarDays size={15} /><strong>{liveSchedules.length ? "真实排期" : "暂无真实排期"}</strong><span>{liveSchedules.length ? `${liveSchedules.length} 个任务` : "—"}</span></div>
        <div className="queue-list">{livePublishTasks.length ? livePublishTasks.slice(0, 3).map((task) => <QueueItem key={task.id} time={new Date(task.availableAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })} title={task.orderNo ?? `订单 ${task.orderId.slice(0, 8)}`} channel={task.channelId} tone={task.status === "failed" ? "amber" : "blue"} state={task.status} />) : <EmptyData text="暂无真实发布任务数据。" />}</div>
        <button className="queue-add" onClick={() => navigate("schedules")}><Plus size={14} />查看排期</button>
      </article>
    </section>

    <section className="bottom-grid">
      <article className="glass-card checklist-card"><div className="card-heading"><div><span className="card-kicker">OPERATIONS HEALTH</span><h2>运营待办</h2></div><span className="completion">{liveOperations ? `${liveOperations.openAlerts} 个提醒` : "—"}</span></div><div className="checklist">{liveOperations ? <><CheckItem done={liveOperations.staleProcessing === 0} text={`处理中任务 ${liveOperations.staleProcessing} 个`} tone="blue" /><CheckItem done={liveOperations.openAlerts === 0} text={`开放提醒 ${liveOperations.openAlerts} 个`} tone="amber" /><CheckItem done={Boolean(liveOperations.latestCron?.status === "ok" || liveOperations.latestCron?.status === "success")} text={`最近任务：${liveOperations.latestCron?.status ?? "暂无"}`} /></> : <EmptyData text="暂无运营汇总数据。" />}</div></article>
      <article className="glass-card insight-card"><div className="insight-orb"><Zap size={18} /></div><div><span className="card-kicker">SMART INSIGHT</span><h2>暂无运营洞察</h2><p>登录并加载真实工作区数据后，这里才会显示基于实际业务数据的建议。</p></div></article>
    </section>
  </>;
}

function KpiCard({ label, value, change, detail, icon: Icon, tone, trend }: { label: string; value: string; change: string; detail: string; icon: LucideIcon; tone: string; trend: "up" | "down" }) {
  return <article className="kpi-card"><div className={`kpi-icon ${tone}`}><Icon size={18} /></div><div className="kpi-label">{label}<span className={`trend ${trend}`}><ArrowUpRight size={12} />{change}</span></div><strong className="kpi-value">{value}</strong><span className="kpi-detail">{detail}</span></article>;
}

function ChannelRow({ name, handle, value, percent, color }: { name: string; handle: string; value: string; percent: number; color: string }) {
  return <div className="channel-row"><div className="channel-info"><div className={`channel-dot ${color}`}><Radio size={13} /></div><div><strong>{name}</strong><span>{handle}</span></div><b>{value}</b></div><div className="progress-track"><span className={color} style={{ width: `${percent}%` }} /></div></div>;
}

function StatusBadge({ label, tone }: { label: string; tone: string }) { return <span className={`status-badge ${tone}`}><i />{label}</span>; }
function QueueItem({ time, title, channel, tone, state }: { time: string; title: string; channel: string; tone: string; state: string }) { return <div className="queue-item"><span className="queue-time">{time}</span><div className={`queue-line ${tone}`} /><div className="queue-detail"><strong>{title}</strong><span>{channel}</span></div><StatusBadge label={state} tone={tone} /></div>; }
function CheckItem({ done, text, tone = "green" }: { done?: boolean; text: string; tone?: string }) { return <div className={`check-item ${done ? "done" : ""}`}><span className={`check-box ${tone}`}>{done && <Check size={12} />}</span><span>{text}</span>{!done && <MoreHorizontal size={16} />}</div>; }

function EmptyData({ text }: { text: string }) { return <div className="empty-data">{text}</div>; }

function ModuleView({ page, setModalOpen, showNotice, liveOrders, liveChannels, liveCustomers, liveSchedules, livePublishTasks, liveMedia, livePayments, liveRefunds, liveReconciliation, liveSubscription, livePackages, liveMembers, liveAlerts }: { page: PageId; setModalOpen: (open: boolean) => void; showNotice: (message: string) => void; liveOrders: Order[]; liveChannels: Channel[]; liveCustomers: Customer[]; liveSchedules: Schedule[]; livePublishTasks: PublishTask[]; liveMedia: MediaAsset[]; livePayments: Payment[]; liveRefunds: Refund[]; liveReconciliation: ReconciliationRow[]; liveSubscription: SubscriptionOverview | null; livePackages: Package[]; liveMembers: WorkspaceMember[]; liveAlerts: TelegramAlertConfiguration | null }) {
  if (page === "overview") return null;
  const orderRows = liveOrders.map(liveOrderToDashboard).map((order) => ({ title: order.title, sub: `${order.code} · ${order.client}`, value: order.amount, status: order.status, tone: order.tone }));
  const channelRows = liveChannels.map((channel) => ({ title: channel.title, sub: channel.username ? `@${channel.username.replace(/^@/, "")}` : channel.telegram_chat_id, value: channel.can_post ? "可发布" : "需检查", status: channel.status, tone: channel.can_post ? "green" : "amber" }));
  const customerRows = liveCustomers.map((customer) => ({ title: customer.name, sub: customer.updated_at ? `最近更新 ${new Date(customer.updated_at).toLocaleDateString("zh-CN")}` : "", value: "—", status: customer.status, tone: customer.status === "active" ? "green" : "blue" }));
  const scheduleRows = liveSchedules.map((schedule) => ({ title: schedule.orderNo ?? `订单 ${schedule.orderId.slice(0, 8)}`, sub: `${schedule.scheduleType} · ${new Date(schedule.startAt).toLocaleString("zh-CN")}`, value: schedule.timezone, status: schedule.status, tone: "blue" }));
  const publishingRows = livePublishTasks.map((task) => ({ title: task.orderNo ?? `订单 ${task.orderId.slice(0, 8)}`, sub: `${task.channelId} · ${new Date(task.availableAt).toLocaleString("zh-CN")}`, value: `${task.attempts}/${task.maxAttempts}`, status: task.status, tone: task.status === "failed" ? "amber" : "green" }));
  const mediaRows = liveMedia.map((asset) => ({ title: asset.file_name ?? asset.id, sub: `${asset.media_type} · ${asset.file_size ? `${Math.round(asset.file_size / 1024)} KB` : "大小未知"}`, value: asset.review_status ?? "未审核", status: asset.review_status ?? "待审核", tone: asset.review_status === "approved" ? "green" : "amber" }));
  const financeRows = [...livePayments.map((payment) => ({ title: payment.order_no ?? `订单 ${payment.order_id.slice(0, 8)}`, sub: `收款 · ${payment.method}`, value: `${payment.currency ?? ""} ${(payment.amount_minor / 10 ** (payment.amount_scale ?? 2)).toLocaleString("zh-CN")}`, status: payment.status, tone: payment.status === "approved" ? "green" : "amber" })), ...liveRefunds.map((refund) => ({ title: refund.order_no ?? `订单 ${refund.order_id.slice(0, 8)}`, sub: `退款 · ${refund.reason}`, value: `-${refund.currency ?? ""} ${(refund.amount_minor / 10 ** (refund.amount_scale ?? 2)).toLocaleString("zh-CN")}`, status: refund.status, tone: "blue" })), ...liveReconciliation.map((row) => ({ title: row.orderNo, sub: `核账 · ${row.paymentStatus}`, value: `${row.currency} ${(row.dueMinor / 10 ** row.amountScale).toLocaleString("zh-CN")}`, status: row.status, tone: "violet" }))];
  const subscriptionRows = liveSubscription ? [{ title: liveSubscription.subscription.name, sub: `${liveSubscription.subscription.status} · ${liveSubscription.periodKey}`, value: `${liveSubscription.entitlements.length} 项权益`, status: liveSubscription.subscription.status, tone: "green" }, ...liveSubscription.entitlements.map((item) => ({ title: item.entitlement_key, sub: `已使用 ${item.usedValue}`, value: item.limit_value === null ? "不限" : String(item.limit_value), status: item.enabled ? "启用" : "停用", tone: item.enabled ? "blue" : "amber" }))] : livePackages.map((item) => ({ title: item.name, sub: item.description ?? item.ad_type, value: `${item.currency} ${(item.price_minor / 10 ** item.currency_scale).toLocaleString("zh-CN")}`, status: item.is_enabled ? "启用" : "停用", tone: item.is_enabled ? "green" : "amber" }));
  const settingsRows = [...liveMembers.map((member) => ({ title: member.displayName, sub: `${member.role} · ${member.username ? `@${member.username}` : member.telegramUserId}`, value: member.status, status: member.status, tone: member.status === "active" ? "green" : "amber" })), ...(liveAlerts ? [{ title: "Telegram 通知", sub: liveAlerts.destinations.map((item) => item.maskedDestination).join("、") || "暂无通知目标", value: liveAlerts.configured ? "已配置" : "未配置", status: liveAlerts.configured ? "正常" : "待配置", tone: liveAlerts.configured ? "green" : "amber" }] : [])];
  const moduleMeta: Record<Exclude<PageId, "overview">, { icon: LucideIcon; label: string; rows: typeof orderRows }> = {
    orders: { icon: Megaphone, label: "真实订单", rows: orderRows },
    schedules: { icon: CalendarDays, label: "真实排期", rows: scheduleRows },
    publishing: { icon: Send, label: "真实发布任务", rows: publishingRows },
    channels: { icon: Radio, label: "真实频道", rows: channelRows },
    media: { icon: FileImage, label: "真实素材", rows: mediaRows },
    customers: { icon: Users, label: "真实客户", rows: customerRows },
    finance: { icon: WalletCards, label: "真实财务数据", rows: financeRows },
    subscription: { icon: CreditCard, label: "真实订阅数据", rows: subscriptionRows },
    settings: { icon: Settings2, label: "真实设置数据", rows: settingsRows },
  };
  const copy = moduleMeta[page];
  const Icon = copy.icon;
  return <section className="module-layout"><div className="module-summary glass-card"><div className={`module-icon ${page}`}><Icon size={20} /></div><div><span className="card-kicker">{page.toUpperCase()} / OVERVIEW</span><strong>{copy.rows.length || "—"}</strong><span>{copy.label}</span></div><div className="module-summary-action"><button className="ghost-button" onClick={() => showNotice("筛选条件已打开")}><Filter size={15} />筛选</button><button className="primary-button" onClick={() => setModalOpen(true)}><Plus size={16} />新建</button></div></div><div className="module-list glass-card"><div className="module-list-head"><div><span className="card-kicker">WORKSPACE DATA</span><h2>最近记录</h2></div><button className="ghost-button" onClick={() => showNotice("请先登录 Telegram Mini App") }><Activity size={15} />刷新数据</button></div>{copy.rows.length ? <div className="module-rows">{copy.rows.map((row) => <div className="module-row" key={row.title}><div className="module-row-icon"><Icon size={16} /></div><div className="module-row-copy"><strong>{row.title}</strong><span>{row.sub}</span></div><b>{row.value}</b><StatusBadge label={row.status} tone={row.tone} /><button className="row-menu" onClick={() => showNotice(`${row.title} 更多操作已打开`)}><MoreHorizontal size={17} /></button></div>)}</div> : <EmptyData text={`暂无${copy.label}。请从 Telegram Mini App 登录后加载真实数据。`} />}</div></section>;
}

function NewOrderModal({ onClose, onCreate }: { onClose: () => void; onCreate: () => void }) {
  const [step, setStep] = useState(1);
  const modalTouchStart = useRef<number | null>(null);
  const [dragY, setDragY] = useState(0);
  const onModalTouchStart = (event: React.TouchEvent<HTMLElement>) => { modalTouchStart.current = event.touches[0]?.clientY ?? null; };
  const onModalTouchMove = (event: React.TouchEvent<HTMLElement>) => { if (modalTouchStart.current === null) return; const delta = (event.touches[0]?.clientY ?? 0) - modalTouchStart.current; if (delta > 0) setDragY(Math.min(delta, 150)); };
  const onModalTouchEnd = () => { if (dragY > 86) onClose(); else setDragY(0); modalTouchStart.current = null; };
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="order-modal" style={{ transform: `translateY(${dragY}px)` }} onTouchStart={onModalTouchStart} onTouchMove={onModalTouchMove} onTouchEnd={onModalTouchEnd} role="dialog" aria-modal="true" aria-labelledby="new-order-title"><div className="modal-grabber" aria-hidden="true" /><div className="modal-head"><div><span className="card-kicker">CREATE ORDER / {step} OF 2</span><h2 id="new-order-title">新建广告订单</h2><p>先记录合作信息，稍后可以继续补充素材与排期。</p></div><button className="icon-button" onClick={onClose} aria-label="关闭"><X size={19} /></button></div><div className="modal-progress"><span className={step >= 1 ? "done" : ""} /><span className={step >= 2 ? "done" : ""} /></div>{step === 1 ? <div className="form-stack"><label>客户名称<input placeholder="搜索或选择客户" autoFocus /></label><label>广告标题<input placeholder="输入广告标题" /></label><div className="form-two"><label>投放频道<select defaultValue=""><option value="" disabled>选择频道</option></select></label><label>订单金额<div className="money-input"><span>¥</span><input placeholder="0.00" /></div></label></div><label>备注 <textarea placeholder="补充此次合作的特殊要求（选填）" /></label></div> : <div className="confirm-step"><div className="confirm-icon"><PackageCheck size={28} /></div><strong>订单信息已准备好</strong><p>创建后将生成订单草稿，你可以从订单中心继续添加素材、设置排期并发送给客户确认。</p><div className="confirm-preview"><span>广告标题</span><strong>请先填写真实订单信息</strong><span>投放频道</span><strong>登录后从真实频道列表选择</strong></div></div>}<div className="modal-actions"><button className="ghost-button" onClick={step === 1 ? onClose : () => setStep(1)}>{step === 1 ? "取消" : "上一步"}</button><button className="primary-button" onClick={step === 1 ? () => setStep(2) : onCreate}>{step === 1 ? "继续" : "创建订单草稿"}<ChevronRight size={15} /></button></div></section></div>;
}

export default App;
