import type { D1Like } from "@tg-ad-manager/telegram";
import { hasPermission, isRole, type Permission, type Role } from "./identity.js";
import { ProductionBusinessRepository } from "./production-business.js";
import { ProductionChannelRepository } from "./production-channels.js";
import { ProductionMediaRepository } from "./production-media.js";
import { ProductionSubscriptionRepository } from "./production-subscription.js";

export type TelegramDataCommand = "channels" | "orders" | "media" | "plan" | "account";

interface BotWorkspaceRow {
  userId: string;
  displayName: string;
  tenantId: string;
  tenantName: string;
  workspaceId: string;
  workspaceName: string;
  role: Role;
}

type ScopedWorkspace = BotWorkspaceRow;

const permissionForCommand: Partial<Record<TelegramDataCommand, Permission>> = {
  channels: "channel:read",
  orders: "order:read",
  media: "media:read",
  plan: "workspace:read",
};

function clean(value: unknown, maximum = 100): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim().slice(0, maximum);
}

function dateLabel(value: unknown): string {
  if (typeof value !== "string" || !value) return "时间未记录";
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return "时间未记录";
  return new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Shanghai" }).format(timestamp);
}

function roleLabel(role: Role): string {
  return ({ owner: "所有者", admin: "管理员", manager: "经理", editor: "编辑", finance: "财务", viewer: "只读成员" })[role];
}

function statusLabel(value: unknown, labels: Record<string, string>): string {
  return typeof value === "string" ? labels[value] ?? "其他状态" : "状态未知";
}

function currencyLabel(amountMinor: unknown, currency: unknown, scale: unknown): string {
  if (!Number.isSafeInteger(amountMinor) || typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency) || !Number.isInteger(scale) || Number(scale) < 0 || Number(scale) > 4) return "金额暂不可显示";
  try {
    const digits = Number(scale);
    return new Intl.NumberFormat("zh-CN", { style: "currency", currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Number(amountMinor) / (10 ** digits));
  } catch { return "金额暂不可显示"; }
}

function planPriceLabel(amountMinor: number, currency: string): string {
  try {
    const formatter = new Intl.NumberFormat("zh-CN", { style: "currency", currency });
    const digits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
    return formatter.format(amountMinor / (10 ** digits));
  } catch { return "价格暂不可显示"; }
}

async function listBotWorkspaces(db: D1Like, telegramUserId: string): Promise<BotWorkspaceRow[]> {
  const statement = db.prepare(`SELECT u.id AS userId, u.display_name AS displayName,
      t.id AS tenantId, t.name AS tenantName, w.id AS workspaceId, w.name AS workspaceName, wm.role AS role
    FROM users u
    JOIN tenant_members tm ON tm.user_id = u.id AND tm.status = 'active'
    JOIN tenants t ON t.id = tm.tenant_id AND t.status = 'active'
    JOIN workspace_members wm ON wm.user_id = u.id AND wm.tenant_id = t.id AND wm.status = 'active'
    JOIN workspaces w ON w.id = wm.workspace_id AND w.tenant_id = t.id AND w.status = 'active'
    WHERE u.telegram_user_id = ? AND u.is_active = 1
    ORDER BY t.created_at, t.id, w.created_at, w.id`).bind(telegramUserId);
  if (!statement.all) throw new Error("BOT_WORKSPACE_QUERY_UNAVAILABLE");
  const rows = (await statement.all<BotWorkspaceRow>()).results ?? [];
  return rows.filter((row) => typeof row.userId === "string" && typeof row.tenantId === "string" && typeof row.workspaceId === "string" && isRole(row.role));
}

function multiWorkspaceHint(command: TelegramDataCommand): string {
  return `你有多个可用工作空间。请先发送 /account 查看编号，再发送 /${command} <编号>（例如 /${command} 2）。`;
}

function resolveWorkspace(command: TelegramDataCommand, args: string | undefined, workspaces: BotWorkspaceRow[]): { workspace?: ScopedWorkspace; message?: string } {
  if (!workspaces.length) return { message: "此 Telegram 账号尚未关联可用工作空间。请点击输入框旁的 Open 菜单按钮打开后台并完成账号关联。" };
  const argument = args?.trim();
  if (!argument && workspaces.length === 1) return { workspace: workspaces[0] };
  if (!argument) return { message: multiWorkspaceHint(command) };
  if (!/^[1-9][0-9]{0,5}$/.test(argument)) return { message: `工作空间编号无效。请发送 /account 查看编号，再使用 /${command} <编号>。` };
  const index = Number(argument) - 1;
  if (index < 0 || index >= workspaces.length) return { message: `未找到该工作空间编号。请发送 /account 查看可用编号。` };
  return { workspace: workspaces[index] };
}

function permissionDenied(command: TelegramDataCommand): string {
  return `当前工作空间角色无权使用 /${command}。如需访问，请联系工作空间管理员。`;
}

async function listAccount(db: D1Like, telegramUserId: string, args?: string): Promise<string> {
  const workspaces = await listBotWorkspaces(db, telegramUserId);
  if (!workspaces.length) return "此 Telegram 账号尚未关联可用工作空间。请点击输入框旁的 Open 菜单按钮打开后台并完成账号关联。";
  const rawPage = args?.trim();
  if (rawPage && !/^[1-9][0-9]{0,5}$/.test(rawPage)) return "页码无效。请发送 /account 或 /account <页码> 查看工作空间。";
  const page = rawPage ? Number(rawPage) : 1;
  const pageCount = Math.ceil(workspaces.length / 10);
  if (page > pageCount) return `未找到第 ${page} 页。请使用 /account 查看可用页码。`;
  const displayName = clean(workspaces[0].displayName, 80) || "Telegram 用户";
  const start = (page - 1) * 10;
  const lines = [`账号：${displayName}`, `可用工作空间（第 ${page}/${pageCount} 页）：`];
  for (const [offset, workspace] of workspaces.slice(start, start + 10).entries()) {
    const tenant = clean(workspace.tenantName, 80);
    const name = clean(workspace.workspaceName, 80) || "未命名工作空间";
    lines.push(`${start + offset + 1}. ${tenant ? `${tenant} / ` : ""}${name} — ${roleLabel(workspace.role)}`);
  }
  if (pageCount > 1) lines.push(`发送 /account ${page < pageCount ? page + 1 : 1} 查看${page < pageCount ? "下一" : "第一页"}页。`);
  if (workspaces.length > 1) lines.push("查询命令可附加工作空间编号，例如：/channels 2、/orders 2、/media 2、/plan 2。编号按列表顺序。 ");
  return lines.join("\n").slice(0, 3500);
}

export async function renderTelegramDataCommand(db: D1Like, command: TelegramDataCommand, telegramUserId: string, args?: string): Promise<string> {
  if (!/^\d{1,20}$/.test(telegramUserId)) return "无法确认 Telegram 账号。请在与 Bot 的私聊中重新发送命令。";
  if (command === "account") return listAccount(db, telegramUserId, args);

  const workspaces = await listBotWorkspaces(db, telegramUserId);
  const selected = resolveWorkspace(command, args, workspaces);
  if (!selected.workspace) return selected.message ?? "工作空间不可用。";
  const workspace = selected.workspace;
  const permission = permissionForCommand[command];
  if (permission && !hasPermission(workspace.role, permission)) return permissionDenied(command);
  const scope = { tenantId: workspace.tenantId, workspaceId: workspace.workspaceId };

  if (command === "channels") {
    const rows = await new ProductionChannelRepository(db).listScoped(scope.tenantId, scope.workspaceId);
    if (!rows.length) return `工作空间「${clean(workspace.workspaceName, 80)}」尚未绑定频道。`;
    const labels: Record<string, string> = { active: "正常", pending_verification: "待验证", permission_error: "权限异常", unbound: "已解绑" };
    const lines = [`频道（${clean(workspace.workspaceName, 80)}，共 ${rows.length} 个）：`];
    for (const row of rows.slice(0, 8)) lines.push(`• ${clean(row.title, 80) || "未命名频道"}${row.username ? ` (@${clean(row.username, 50).replace(/^@/, "")})` : ""} — ${statusLabel(row.status, labels)}`);
    if (rows.length > 8) lines.push(`另有 ${rows.length - 8} 个频道未显示。`);
    return lines.join("\n").slice(0, 3500);
  }

  if (command === "orders") {
    const rows = await new ProductionBusinessRepository(db).listOrders(scope.tenantId, scope.workspaceId);
    if (!rows.length) return `工作空间「${clean(workspace.workspaceName, 80)}」暂无订单。`;
    const canSeeFinancials = hasPermission(workspace.role, "finance:read");
    const lines = [`最近订单（${clean(workspace.workspaceName, 80)}，最多显示 5 条）：`];
    const orderStatuses: Record<string, string> = { draft: "草稿", pending_payment: "待付款", paid: "已付款", pending_review: "待审核", approved: "已确认", scheduled: "已排期", publishing: "发布中", published: "已发布", completed: "已完成", rejected: "已拒绝", cancelled: "已取消", refunded: "已退款", partially_refunded: "部分退款" };
    const paymentStatuses: Record<string, string> = { unpaid: "未付款", pending: "待确认", paid: "已确认", partially_paid: "部分付款", refunded: "已退款", partially_refunded: "部分退款" };
    for (const row of rows.slice(0, 5)) {
      const orderNo = clean(row.order_no, 48) || "订单";
      const financialOrderStatus = !canSeeFinancials && ["paid", "refunded", "partially_refunded"].includes(row.status);
      const orderStatus = financialOrderStatus ? "订单状态已更新" : statusLabel(row.status, orderStatuses);
      let line = `• ${orderNo} — ${orderStatus} — ${dateLabel(row.created_at)}`;
      if (canSeeFinancials) line += `\n  应收 ${currencyLabel(row.receivable_minor, row.currency, row.currency_scale)}；付款 ${statusLabel(row.payment_status, paymentStatuses)}`;
      lines.push(line);
    }
    if (rows.length > 5) lines.push("列表仅显示最新 5 条；请在 Mini App 查看完整订单。 ");
    return lines.join("\n").slice(0, 3500);
  }

  if (command === "media") {
    const rows = await new ProductionMediaRepository(db).listAssets(scope.tenantId, scope.workspaceId);
    if (!rows.length) return `工作空间「${clean(workspace.workspaceName, 80)}」暂无素材。`;
    const mediaTypes: Record<string, string> = { photo: "图片", video: "视频", animation: "动画", document: "文件" };
    const reviewStatuses: Record<string, string> = { pending: "待审核", approved: "已通过", rejected: "已拒绝" };
    const lines = [`最近素材（${clean(workspace.workspaceName, 80)}，最多显示 5 条）：`];
    for (const row of rows.slice(0, 5)) lines.push(`• ${statusLabel(row.media_type, mediaTypes)} — ${statusLabel(row.review_status, reviewStatuses)} — ${dateLabel(row.created_at)}`);
    if (rows.length > 5) lines.push("列表仅显示最新 5 条；请在 Mini App 查看完整素材。 ");
    return lines.join("\n").slice(0, 3500);
  }

  if (command === "plan") {
    const repository = new ProductionSubscriptionRepository(db);
    const current = await repository.current(scope);
    const plans = await repository.listPlans();
    const lines = [current
      ? `当前方案：${clean(current.name, 80)}（${statusLabel(current.status, { trialing: "试用中", active: "有效", past_due: "逾期", frozen: "冻结" })}），周期结束：${dateLabel(current.current_period_end)}${current.cancel_at_period_end ? "，已设定到期取消" : ""}`
      : "当前没有有效订阅；免费权益及订阅管理请在 Mini App 查看。"];
    if (plans.length) {
      lines.push("可用方案：");
      for (const plan of plans.slice(0, 5)) {
        const prices = plan.prices.slice(0, 2).map((price) => `${price.billing_period === "yearly" ? "年" : price.billing_period === "monthly" ? "月" : "一次性"}${planPriceLabel(price.amount_minor, price.currency)}`).join(" / ");
        lines.push(`• ${clean(plan.name, 60)}${prices ? ` — ${prices}` : ""}`);
      }
    }
    lines.push("Bot 仅显示订阅信息，不收款；checkout 申请仍需系统外核账。 ");
    return lines.join("\n").slice(0, 3500);
  }

  return "暂不支持此查询命令，请发送 /help。";
}
