import type { ReactNode } from "react";
import { Activity, ArrowUpRight, CalendarDays, CircleDollarSign, FileImage, Filter, Megaphone, PackageOpen, Radio, RefreshCw, Send, Users, WalletCards } from "lucide-react";
import type { AuthData, Channel, Customer, MediaAsset, Order, Package, Payment, PublishTask, Schedule } from "../../lib/api";
import type { WorkspacePage } from "../navigation";

type Props = {
  page: WorkspacePage;
  auth: AuthData;
  data: {
    channels: Channel[];
    customers: Customer[];
    packages: Package[];
    orders: Order[];
    schedules: Schedule[];
    tasks: PublishTask[];
    media: MediaAsset[];
    pendingPayments: Payment[];
  };
  children: ReactNode;
  onNavigate: (page: WorkspacePage, focus?: any) => void;
  onRefresh: () => Promise<void>;
};

type ModuleMeta = { icon: typeof Activity; kicker: string; title: string; description: string };
const moduleMeta: Partial<Record<WorkspacePage, ModuleMeta>> = {
  orders: { icon: Megaphone, kicker: "ADVERTISING / ORDERS", title: "订单中心", description: "真实订单从确认、付款到发布完成的完整履约视图。" },
  schedules: { icon: CalendarDays, kicker: "ADVERTISING / SCHEDULES", title: "发布排期", description: "把已审核订单组织成清晰、可执行的发布节奏。" },
  publishes: { icon: Send, kicker: "ADVERTISING / PUBLISH QUEUE", title: "发布队列", description: "监控真实 Telegram 发布任务、重试和到期处理。" },
  channels: { icon: Radio, kicker: "RESOURCES / CHANNELS", title: "频道管理", description: "管理绑定频道、发布权限和 Telegram 连接状态。" },
  customers: { icon: Users, kicker: "RESOURCES / CUSTOMERS", title: "客户与合作方", description: "管理真实客户资料和广告合作关系。" },
  packages: { icon: PackageOpen, kicker: "RESOURCES / PACKAGES", title: "广告套餐", description: "配置可售广告位、价格和发布规则。" },
  media: { icon: FileImage, kicker: "RESOURCES / MEDIA", title: "素材中心", description: "审核和整理当前工作区的真实广告素材。" },
  finance: { icon: WalletCards, kicker: "FINANCE / WORKSPACE", title: "财务工作台", description: "审核付款并推进真实订单履约。" },
  members: { icon: Users, kicker: "WORKSPACE / MEMBERS", title: "成员管理", description: "管理当前工作区成员、角色和访问状态。" },
  subscription: { icon: CircleDollarSign, kicker: "WORKSPACE / SUBSCRIPTION", title: "订阅权益", description: "查看当前计划、用量和工作区权益。" },
  settings: { icon: Activity, kicker: "WORKSPACE / ALERTS", title: "告警配置", description: "配置 Telegram 运维告警接收目标。" },
  audit: { icon: Activity, kicker: "WORKSPACE / AUDIT", title: "操作审计", description: "查询当前工作区的关键业务操作记录。" },
};

function getMetric(page: WorkspacePage, data: Props["data"]) {
  switch (page) {
    case "orders": return { value: String(data.orders.filter((item) => !["completed", "cancelled"].includes(item.status)).length), label: "活跃订单", detail: `${data.orders.length} 笔真实订单` };
    case "schedules": return { value: String(data.schedules.length), label: "排期记录", detail: "来自真实排期接口" };
    case "publishes": return { value: String(data.tasks.filter((item) => !["success", "cancelled"].includes(item.status)).length), label: "待处理任务", detail: `${data.tasks.length} 个发布任务` };
    case "channels": return { value: String(data.channels.filter((item) => item.status === "active").length), label: "活跃频道", detail: `${data.channels.length} 个已绑定频道` };
    case "customers": return { value: String(data.customers.length), label: "客户总数", detail: "真实 CRM 数据" };
    case "packages": return { value: String(data.packages.filter((item) => item.is_enabled === 1).length), label: "在售套餐", detail: `${data.packages.length} 个套餐记录` };
    case "media": return { value: String(data.media.length), label: "素材总量", detail: "真实素材接口" };
    case "finance": return { value: String(data.pendingPayments.length), label: "待审核付款", detail: "仅显示当前角色可见数据" };
    default: return { value: "—", label: "当前页面", detail: `${data.orders.length + data.channels.length + data.customers.length} 条已读取记录` };
  }
}

export default function LiquidModuleFrame({ page, auth, data, children, onNavigate, onRefresh }: Props) {
  const meta = moduleMeta[page] ?? moduleMeta.orders!;
  const metric = getMetric(page, data);
  const Icon = meta.icon;
  return <section className="liquid-module-layout" aria-label={`${meta.title}工作区`}>
    <article className="liquid-module-summary glass-card">
      <div className={`liquid-module-icon ${page}`}><Icon size={20} /></div>
      <div className="liquid-module-metric"><span className="liquid-kicker">{meta.kicker}</span><strong>{metric.value}</strong><span>{metric.label} · {metric.detail}</span></div>
      <div className="liquid-module-summary-copy"><strong>{auth.workspace.name}</strong><span>{meta.description}</span></div>
      <div className="liquid-module-actions"><button type="button" className="liquid-ghost-button" onClick={() => void onRefresh()}><RefreshCw size={14} />刷新</button>{page === "orders" ? <button type="button" className="liquid-primary-button" onClick={() => onNavigate("orders")}><ArrowUpRight size={14} />新建订单</button> : <button type="button" className="liquid-ghost-button" onClick={() => onNavigate(page)}><Filter size={14} />查看</button>}</div>
    </article>
    <div className="liquid-module-content">{children}</div>
  </section>;
}
