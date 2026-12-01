import { useEffect, useState } from "react";
import { Check, Clock3, CreditCard, RefreshCw, ShieldAlert, Sparkles, Upload, XCircle } from "lucide-react";
import {
  ApiError,
  cancelSubscriptionAtPeriodEnd,
  cancelSubscriptionCheckout,
  getSubscriptionCheckoutRequests,
  getSubscriptionHistory,
  getSubscriptionOverview,
  requestSubscriptionCheckout,
  uploadSubscriptionCheckoutProof,
} from "./lib/api";
import type { AuthData, SubscriptionBillingPeriod, SubscriptionCheckoutRequest, SubscriptionEvent, SubscriptionOverview, SubscriptionPlan } from "./lib/api";

type Props = { auth: AuthData };
const entitlementNames: Record<string, string> = {
  max_channels: "可绑定频道",
  monthly_orders: "每月广告订单",
  max_members: "工作空间成员",
  data_retention_days: "数据保留",
  advanced_analytics: "高级分析",
  auto_scheduling: "自动排期",
  multi_workspace_management: "多工作空间管理",
};
const statusNames: Record<string, string> = {
  trialing: "试用中", active: "有效", past_due: "待处理", frozen: "已冻结", expired: "已到期", cancelled: "已取消",
};
const eventNames: Record<string, string> = {
  "subscription.created": "订阅已创建",
  checkout_approved: "付款申请已通过",
  "subscription.checkout_rejected": "付款申请已拒绝",
  "subscription.checkout_cancelled": "付款申请已取消",
  "subscription.cancel_scheduled": "已安排期末取消",
  "subscription.expired": "订阅已到期",
};

function formatPrice(amountMinor: number, currency: string): string {
  try {
    return new Intl.NumberFormat("zh-CN", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amountMinor / 100);
  } catch {
    return `${(amountMinor / 100).toFixed(2)} ${currency}`;
  }
}
function dateText(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("zh-CN", { dateStyle: "medium", timeStyle: "short" });
}
function periodName(period: SubscriptionBillingPeriod): string {
  return period === "yearly" ? "按年" : period === "lifetime" ? "一次性" : "按月";
}
function describeEvent(event: SubscriptionEvent): string {
  const value = event.after_json ?? event.before_json;
  if (!value) return "订阅状态记录";
  try {
    const parsed = JSON.parse(value) as Record<string, unknown>;
    const pairs = Object.entries(parsed).slice(0, 3).map(([key, item]) => `${key}: ${String(item)}`);
    return pairs.join(" · ") || "订阅状态记录";
  } catch {
    return value.slice(0, 180);
  }
}
function planPrice(plan: SubscriptionPlan, period: SubscriptionBillingPeriod) {
  return plan.prices.find((price) => price.billing_period === period);
}

function paymentStatusName(status?: string): string {
  return status === "confirmed" ? "链上已确认" : status === "detecting" ? "链上检测中" : status === "mismatch" ? "金额或交易不匹配" : status === "expired" ? "付款已过期" : status === "pending" ? "等待付款" : status === "not_configured" ? "未配置" : status ?? "待付款";
}

export default function SubscriptionPage({ auth }: Props) {
  const [overview, setOverview] = useState<SubscriptionOverview | null>(null);
  const [events, setEvents] = useState<SubscriptionEvent[]>([]);
  const [checkoutRequests, setCheckoutRequests] = useState<SubscriptionCheckoutRequest[]>([]);
  const [proofFiles, setProofFiles] = useState<Record<string, File>>({});
  const [proofReferences, setProofReferences] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [billingPeriod, setBillingPeriod] = useState<SubscriptionBillingPeriod>("monthly");
  const [error, setError] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [checkoutRequestError, setCheckoutRequestError] = useState("");
  const [message, setMessage] = useState("");
  const canManage = auth.permissions?.includes("settings:write") ?? ["owner", "admin"].includes(auth.role);

  const load = async (quiet = false) => {
    if (!quiet) setLoading(true);
    setRefreshing(true);
    setError("");
    setHistoryError("");
    setCheckoutRequestError("");
    const [overviewResult, historyResult, checkoutRequestsResult] = await Promise.allSettled([getSubscriptionOverview(), getSubscriptionHistory(), getSubscriptionCheckoutRequests()]);
    if (overviewResult.status === "fulfilled") setOverview(overviewResult.value);
    else setError(overviewResult.reason instanceof ApiError ? `[${overviewResult.reason.code}] ${overviewResult.reason.message}（HTTP ${overviewResult.reason.status}）` : overviewResult.reason instanceof Error ? overviewResult.reason.message : "订阅信息加载失败");
    if (historyResult.status === "fulfilled") setEvents(historyResult.value.events);
    else setHistoryError(historyResult.reason instanceof ApiError ? `[${historyResult.reason.code}] ${historyResult.reason.message}（HTTP ${historyResult.reason.status}）` : historyResult.reason instanceof Error ? historyResult.reason.message : "订阅历史加载失败");
    if (checkoutRequestsResult.status === "fulfilled") setCheckoutRequests(checkoutRequestsResult.value.requests);
    else setCheckoutRequestError(checkoutRequestsResult.reason instanceof ApiError ? `[${checkoutRequestsResult.reason.code}] ${checkoutRequestsResult.reason.message}（HTTP ${checkoutRequestsResult.reason.status}）` : checkoutRequestsResult.reason instanceof Error ? checkoutRequestsResult.reason.message : "订阅申请状态读取失败");
    setLoading(false);
    setRefreshing(false);
  };

  useEffect(() => { void load(); }, [auth.workspace.id]);
  const pendingCheckouts = checkoutRequests.filter((request) => request.status === "pending");
  const canSubmitCheckout = canManage && !checkoutRequestError && pendingCheckouts.length === 0 && busy === null;

  const submitCheckout = async (plan: SubscriptionPlan) => {
    const price = planPrice(plan, billingPeriod);
    if (!price) {
      setError(`「${plan.name}」暂无${periodName(billingPeriod)}价格，请选择其他计费周期。`);
      return;
    }
    setBusy(`checkout:${plan.code}`);
    setError("");
    setMessage("");
    try {
      const result = await requestSubscriptionCheckout(plan.code, billingPeriod);
      setMessage(result.paymentAsset ? `付款申请已创建（申请编号 ${result.requestId}）。请按下方显示的精确金额通过 ${result.paymentNetwork} 网络付款。` : `付款申请已提交（申请编号 ${result.requestId}，${formatPrice(result.amountMinor, result.currency)}）。`);
      await load(true);
    } catch (reason) {
      setError(reason instanceof ApiError ? `[${reason.code}] ${reason.message}（HTTP ${reason.status}）` : reason instanceof Error ? reason.message : "付款申请提交失败");
    } finally {
      setBusy(null);
    }
  };

  const uploadProof = async (request: SubscriptionCheckoutRequest) => {
    const file = proofFiles[request.requestId];
    if (!file) { setError("请选择付款凭证文件。"); return; }
    setBusy(`proof:${request.requestId}`); setError(""); setMessage("");
    try {
      await uploadSubscriptionCheckoutProof(request.requestId, file, proofReferences[request.requestId] ?? "");
      setProofFiles((current) => { const updated = { ...current }; delete updated[request.requestId]; return updated; });
      setMessage("订阅付款凭证已安全提交；管理员审核前仍不会自动激活订阅。");
      await load(true);
    } catch (reason) {
      setError(reason instanceof ApiError ? `[${reason.code}] ${reason.message}（HTTP ${reason.status}）` : reason instanceof Error ? reason.message : "订阅付款凭证上传失败");
    } finally { setBusy(null); }
  };

  const cancelCheckout = async (request: SubscriptionCheckoutRequest) => {
    if (!window.confirm("确认取消这笔付款申请？取消后精确付款金额将释放，已上传的付款凭证也会删除。")) return;
    setBusy(`checkout-cancel:${request.requestId}`); setError(""); setMessage("");
    try {
      await cancelSubscriptionCheckout(request.requestId);
      setMessage("付款申请已取消；如需继续订阅，请重新提交申请。");
      await load(true);
    } catch (reason) {
      setError(reason instanceof ApiError ? `[${reason.code}] ${reason.message}（HTTP ${reason.status}）` : reason instanceof Error ? reason.message : "取消付款申请失败");
    } finally { setBusy(null); }
  };

  const scheduleCancellation = async () => {
    if (!overview) return;
    const end = dateText(overview.subscription.current_period_end);
    if (!window.confirm(`取消不会立即终止权益；当前订阅将于 ${end} 期末结束。确认安排取消？`)) return;
    setBusy("cancel");
    setError("");
    setMessage("");
    try {
      const result = await cancelSubscriptionAtPeriodEnd();
      setMessage(`已安排期末取消；当前权益预计持续至 ${dateText(result.currentPeriodEnd)}。`);
      await load(true);
    } catch (reason) {
      setError(reason instanceof ApiError ? `[${reason.code}] ${reason.message}（HTTP ${reason.status}）` : reason instanceof Error ? reason.message : "取消订阅失败");
    } finally {
      setBusy(null);
    }
  };

  if (loading) return <section className="panel subscription-state"><div className="loader" /><strong>正在读取工作空间订阅…</strong></section>;

  return <div className="subscription-page">
    <section className="subscription-notice">
      <div className="subscription-notice-icon"><ShieldAlert size={19} /></div>
      <div><strong>USDT/TRC20 订阅付款已启用</strong><span>每笔申请都有独立的精确金额；链上确认后自动激活，人工凭证仅作为备用处理方式。</span></div>
    </section>
    {error && <div className="error-banner">{error}</div>}
    {message && <div className="form-message subscription-message">{message}</div>}
    {checkoutRequestError && <div className="error-banner">无法确认是否已有待审付款申请；为避免重复提交，当前暂不可创建新申请。刷新并确认订阅服务版本后重试：{checkoutRequestError}</div>}
    {pendingCheckouts.length > 0 && <div className="form-message subscription-pending-note"><Clock3 size={15} />当前有 {pendingCheckouts.length} 个待审核付款申请；审核完成前暂不可再次提交，以避免重复申请。</div>}

    {overview && <>
      <section className="panel subscription-current">
        <div className="subscription-current-main">
          <div className="panel-kicker">CURRENT WORKSPACE PLAN</div>
          <div className="subscription-title-row"><h2>{overview.subscription.name}</h2><span className={`state-chip ${overview.subscription.status === "active" ? "good" : ""}`}><span className="mini-dot" />{statusNames[overview.subscription.status] ?? overview.subscription.status}</span></div>
          <p>{overview.plans.find((plan) => plan.id === overview.subscription.plan_id)?.description ?? "当前工作空间订阅"}</p>
          <div className="subscription-period">计费周期：{dateText(overview.subscription.current_period_start)} — {dateText(overview.subscription.current_period_end)}</div>
          {overview.subscription.cancel_at_period_end === 1 && <div className="subscription-cancelled"><Clock3 size={15} />已安排在本计费周期结束时取消，权益仍可使用至上述结束时间。</div>}
        </div>
        <div className="subscription-current-actions">
          <span>工作空间</span><strong>{auth.workspace.name}</strong>
          <button className="secondary-button" onClick={() => void load(true)} disabled={refreshing}><RefreshCw size={15} className={refreshing ? "spin" : ""} />刷新订阅</button>
          {canManage && overview.subscription.code !== "free" && overview.subscription.cancel_at_period_end !== 1 && <button className="secondary-button" onClick={() => void scheduleCancellation()} disabled={busy !== null}><XCircle size={15} />{busy === "cancel" ? "处理中…" : "期末取消订阅"}</button>}
        </div>
      </section>

      <section className="panel subscription-usage">
        <div className="panel-heading"><div><div className="panel-kicker">ENTITLEMENT USAGE · {overview.periodKey}</div><h2>当前权益与用量</h2></div></div>
        {overview.entitlements.length ? <div className="subscription-usage-list">{overview.entitlements.map((item) => {
          const unlimited = item.limit_value === null;
          const active = item.enabled === 1;
          const ratio = active && !unlimited && item.limit_value ? Math.min(100, Math.round(item.usedValue / item.limit_value * 100)) : 0;
          return <div className="subscription-usage-item" key={item.entitlement_key}>
            <div className="subscription-usage-heading"><strong>{entitlementNames[item.entitlement_key] ?? item.entitlement_key}</strong><span>{!active ? "未包含" : unlimited ? "已启用" : `${item.usedValue} / ${item.limit_value}${item.entitlement_key === "data_retention_days" ? " 天" : ""}`}</span></div>
            {active && !unlimited && <div className="progress-track"><span className={`progress-fill ${ratio >= 90 ? "orange" : "blue"}`} style={{ width: `${ratio}%` }} /></div>}
          </div>;
        })}</div> : <p className="form-message">当前计划未返回权益明细。</p>}
      </section>

      <section className="subscription-plans-section">
        <div className="panel-heading subscription-plans-heading"><div><div className="panel-kicker">PLANS & PRICING</div><h2>选择适合工作空间的计划</h2></div><label className="subscription-period-select">计费周期<select value={billingPeriod} onChange={(event) => setBillingPeriod(event.target.value as SubscriptionBillingPeriod)}><option value="monthly">按月</option><option value="yearly">按年</option><option value="lifetime">一次性</option></select></label></div>
        <div className="subscription-plan-grid">{overview.plans.map((plan) => {
          const price = planPrice(plan, billingPeriod);
          const current = plan.id === overview.subscription.plan_id;
          return <article className={`panel subscription-plan-card ${current ? "subscription-plan-current" : ""}`} key={plan.id}>
            <div className="subscription-plan-top"><div><div className="panel-kicker">{plan.code.toUpperCase()}</div><h3>{plan.name}</h3></div>{current && <span className="subscription-current-badge"><Check size={13} />当前计划</span>}</div>
            <p>{plan.description}</p>
            <div className="subscription-price">{price ? <><strong>{formatPrice(price.amount_minor, price.currency)}</strong><span> / {periodName(billingPeriod)}</span></> : <strong className="subscription-price-unavailable">该周期不可用</strong>}</div>
            <ul className="subscription-plan-features">{plan.entitlements.map((item) => <li key={item.entitlement_key} className={item.enabled ? "" : "feature-disabled"}><Check size={15} /><span>{entitlementNames[item.entitlement_key] ?? item.entitlement_key}</span><strong>{item.enabled ? item.limit_value === null ? "包含" : `${item.limit_value}${item.entitlement_key === "data_retention_days" ? " 天" : ""}` : "不包含"}</strong></li>)}</ul>
            {plan.code === "free" ? <button className="secondary-button subscription-plan-action" disabled>免费计划</button> : current && overview.subscription.cancel_at_period_end !== 1 ? <button className="secondary-button subscription-plan-action" disabled>当前计划</button> : <button className="primary-button subscription-plan-action" disabled={!canSubmitCheckout || !price} onClick={() => void submitCheckout(plan)}><CreditCard size={15} />{busy === `checkout:${plan.code}` ? "提交中…" : "提交付款申请"}</button>}
            {!canManage && plan.code !== "free" && <small className="subscription-permission-hint">当前角色没有订阅变更权限。</small>}
            {canManage && pendingCheckouts.length > 0 && plan.code !== "free" && <small className="subscription-permission-hint">待审核申请已存在，暂不可重复提交。</small>}
          </article>;
        })}</div>
      </section>
    </>}

    <section className="panel table-panel subscription-history">
      <div className="panel-heading"><div><div className="panel-kicker">CHECKOUT APPLICATIONS</div><h2>付款申请</h2></div><span className="state-chip"><CreditCard size={14} />{checkoutRequests.length} 条记录</span></div>
      {checkoutRequests.length ? <div className="record-list">{checkoutRequests.map((request) => <div className="record-row" key={request.requestId}><div><strong>{request.planCode.toUpperCase()} · {formatPrice(request.amountMinor, request.currency)} · {periodName(request.billingPeriod)}</strong><span>申请状态：{request.status === "pending" ? "待处理" : request.status === "paid" ? "已通过" : request.status === "rejected" ? "已拒绝" : request.status === "cancelled" ? "已取消" : request.status}{!request.paymentAsset && request.paymentStatus ? ` · 付款：${paymentStatusName(request.paymentStatus)}` : ""}{request.hasProof ? " · 凭证已上传" : ""}</span>{request.status !== "cancelled" && request.status !== "rejected" && request.paymentAsset === "USDT" && request.paymentNetwork === "TRC20" && request.paymentAddress && request.expectedPaymentAmount && <div className="subscription-crypto-payment"><div className="subscription-crypto-heading"><strong>USDT / TRC20 链上付款</strong><span className="state-chip"><span className="mini-dot" />{paymentStatusName(request.paymentStatus)}</span></div><div className="subscription-payment-amount"><span>精确付款金额</span><strong>{request.expectedPaymentAmount} USDT</strong></div><div className="subscription-payment-address"><span>收款地址</span><code>{request.paymentAddress}</code></div><div className="subscription-payment-actions"><button className="secondary-button small" onClick={() => { void navigator.clipboard?.writeText(request.paymentAddress ?? ""); setMessage("收款地址已复制"); }}>复制地址</button><button className="secondary-button small" onClick={() => { void navigator.clipboard?.writeText(request.expectedPaymentAmount ?? ""); setMessage("精确付款金额已复制"); }}>复制金额</button></div><small>必须使用 TRON/TRC20 网络发送 USDT，并支付上面的精确金额。少付、多付、错误网络或错误资产不会自动激活。</small>{request.paymentTxHash && <small>交易哈希：{request.paymentTxHash} · 确认数：{request.paymentConfirmations ?? 0}</small>}</div>}{request.paymentReference && <small>付款参考号：{request.paymentReference}</small>}<small>申请编号：{request.requestId} · 创建于 {dateText(request.createdAt)}</small>
        {request.status === "pending" && canManage && <div className="proof-upload-control subscription-proof-upload"><label className="subscription-proof-file"><span className="subscription-proof-file-title">付款凭证</span><span className="subscription-proof-file-picker"><span className="subscription-proof-file-button">选取文件</span><span className="subscription-proof-file-name">{proofFiles[request.requestId]?.name ?? "未选择文件"}</span></span><input aria-label={`选择付款凭证 ${request.requestId}`} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(event) => { const file = event.target.files?.[0]; if (file) setProofFiles((current) => ({ ...current, [request.requestId]: file })); }} /></label><input aria-label={`付款参考号 ${request.requestId}`} value={proofReferences[request.requestId] ?? ""} maxLength={200} onChange={(event) => setProofReferences((current) => ({ ...current, [request.requestId]: event.target.value }))} placeholder="转账参考号（选填）" /><div className="subscription-checkout-actions"><button className="secondary-button small" onClick={() => void uploadProof(request)} disabled={busy !== null || !proofFiles[request.requestId]}><Upload size={14} />{busy === `proof:${request.requestId}` ? "上传中…" : request.hasProof ? "替换凭证" : "上传凭证"}</button><button className="secondary-button small danger-button" onClick={() => void cancelCheckout(request)} disabled={busy !== null}><XCircle size={14} />{busy === `checkout-cancel:${request.requestId}` ? "取消中…" : "取消订单"}</button></div></div>}
      </div></div>)}</div> : <div className="subscription-empty">{checkoutRequestError ? `申请列表暂不可用：${checkoutRequestError}` : "暂无付款申请记录。"}</div>}
    </section>

    {historyError && <div className="error-banner">订阅历史加载失败：{historyError}</div>}
    <section className="panel table-panel subscription-history">
      <div className="panel-heading"><div><div className="panel-kicker">WORKSPACE SUBSCRIPTION EVENTS</div><h2>订阅变更历史</h2></div><span className="state-chip"><Sparkles size={14} />{events.length} 条事件</span></div>
      {events.length ? <div className="record-list">{events.map((event) => <div className="record-row" key={event.id}><div><strong>{eventNames[event.event_type] ?? event.event_type}</strong><span>{describeEvent(event)}</span><small>{dateText(event.created_at)}{event.actor_user_id ? ` · 用户 ${event.actor_user_id}` : event.actor_admin_id ? ` · 管理员 ${event.actor_admin_id}` : ""}</small></div></div>)}</div> : <div className="subscription-empty">{overview ? "该工作空间暂时没有订阅事件。" : "订阅信息不可用时，历史记录也可能受到后端 schema 状态影响。"}</div>}
    </section>
  </div>;
}
