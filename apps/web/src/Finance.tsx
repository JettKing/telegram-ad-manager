import { useEffect, useId, useState } from "react";
import { Activity } from "lucide-react";
import { ConfirmDialog, useConfirmDialog } from "./ConfirmDialog";
import BulkActionBar from "./BulkActionBar";
import { assetScale, formatMoney, parseAtomicAmount } from "./lib/money";
import { disburseRefund, downloadPaymentProof, getPendingRefunds, getReconciliation, reviewPayment, reviewRefund } from "./lib/api";
import type { AuthData, Order, Payment, ReconciliationRow, Refund } from "./lib/api";
import StatusBadge from "./StatusBadge";

const money = (minor: number, currency = "CNY", scale = 2, network?: string | null) => formatMoney(minor, currency, scale, network);
const paymentMethodText: Record<string, string> = { wechat: "微信", alipay: "支付宝", crypto: "数字货币", bank_transfer: "银行转账（历史记录）", cash: "现金（历史记录）", other: "其他（历史记录）" };
function PanelTitle({ title, kicker }: { title: string; kicker: string }) { return <div className="panel-heading"><div><div className="panel-kicker">{kicker}</div><h2>{title}</h2></div></div>; }
function Empty({ title, text }: { title: string; text: string }) { return <div className="empty-state"><div className="empty-icon"><Activity size={20} /></div><h3>{title}</h3><p>{text}</p></div>; }
function LongValue({ value, limit = 18 }: { value: string; limit?: number }) {
  const display = value.length > limit ? `${value.slice(0, limit)}…` : value;
  return <span title={value} aria-label={value} data-full-value={value}>{display}</span>;
}
function PaymentTransactionReference({ value }: { value: string }) {
  const valueId = useId();
  const [expanded, setExpanded] = useState(false);
  const [copyFallback, setCopyFallback] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");
  const isExpanded = expanded || copyFallback;

  const copyValue = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard API unavailable");
      await navigator.clipboard.writeText(value);
      setCopyFallback(false);
      setCopyStatus("已复制完整交易号。");
    } catch {
      setExpanded(true);
      setCopyFallback(true);
      setCopyStatus("无法自动复制。完整交易号已显示，请选中下方文本后复制。");
    }
  };

  const toggleExpanded = () => {
    if (isExpanded) {
      setExpanded(false);
      setCopyFallback(false);
    } else {
      setExpanded(true);
    }
  };

  return <span className="finance-transaction-reference">
    {!isExpanded && <span>{value.length > 18 ? `${value.slice(0, 18)}…` : value}</span>}
    <span className="finance-transaction-value" id={valueId} hidden={!isExpanded}>{value}</span>
    <button type="button" className="secondary-button small" aria-expanded={isExpanded} aria-controls={valueId} onClick={toggleExpanded}>{isExpanded ? "收起完整交易号" : "显示完整交易号"}</button>
    <button type="button" className="secondary-button small" aria-label="复制完整交易号" onClick={() => void copyValue()}>复制交易号</button>
    {copyFallback && <input className="finance-transaction-value" type="text" readOnly value={value} aria-label="可选择并复制的完整交易号" onFocus={(event) => event.currentTarget.select()} />}
    <span role="status" aria-live="polite">{copyStatus}</span>
  </span>;
}
function formatPaymentTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "时间未知" : date.toLocaleString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}
function sortPendingPayments(payments: Payment[]) {
  return [...payments].sort((a, b) => {
    const aTime = Date.parse(a.created_at);
    const bTime = Date.parse(b.created_at);
    if (Number.isFinite(aTime) && Number.isFinite(bTime) && aTime !== bTime) return aTime - bTime;
    if (Number.isFinite(aTime) !== Number.isFinite(bTime)) return Number.isFinite(aTime) ? -1 : 1;
    return a.id.localeCompare(b.id);
  });
}

export default function Finance({ payments, paymentsLoading, paymentsError, orders, auth, onRefresh }: { payments: Payment[]; paymentsLoading: boolean; paymentsError: string | null; orders: Order[]; auth: AuthData; onRefresh: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [selectedPaymentIds, setSelectedPaymentIds] = useState<string[]>([]);
  const { confirm, dialog } = useConfirmDialog();
  const [message, setMessage] = useState("");
  const [financeLoadError, setFinanceLoadError] = useState<string | null>(null);
  const [financeLoading, setFinanceLoading] = useState(true);
  const [refunds, setRefunds] = useState<Refund[]>([]);
  const [reconciliation, setReconciliation] = useState<ReconciliationRow[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [refundReviewNotes, setRefundReviewNotes] = useState<Record<string, string>>({});
  const [disbursementTransactionRefs, setDisbursementTransactionRefs] = useState<Record<string, string>>({});
  const [actualRefundAmounts, setActualRefundAmounts] = useState<Record<string, string>>({});
  const [disbursementMethods, setDisbursementMethods] = useState<Record<string, string>>({});
  const [proofBusy, setProofBusy] = useState<string | null>(null);
  const [confirmRefund, setConfirmRefund] = useState<{ refund: Refund; method: string; transactionRef: string; actualAmountMinor: number } | null>(null);
  const pendingPayments = sortPendingPayments(payments);

  const togglePayment = (id: string) => setSelectedPaymentIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  const loadFinance = async () => {
    setFinanceLoading(true);
    try {
      const [r, c] = await Promise.all([getPendingRefunds(), getReconciliation()]);
      setRefunds(r.refunds);
      setReconciliation(c.orders);
      setFinanceLoadError(null);
    } catch (e) {
      const text = e instanceof Error ? e.message : "财务数据读取失败";
      setRefunds([]);
      setReconciliation([]);
      setFinanceLoadError(text);
    } finally {
      setFinanceLoading(false);
    }
  };
  const refreshAfterAction = async () => {
    const results = await Promise.allSettled([onRefresh(), loadFinance()]);
    if (results.some((result) => result.status === "rejected")) {
      setMessage((current) => `${current}${current ? "；" : ""}操作已完成，但部分列表刷新失败，请手动刷新核对`);
    }
  };

  const bulkReview = async (status: "approved" | "rejected") => {
    const selected = payments.filter((payment) => selectedPaymentIds.includes(payment.id));
    if (!selected.length) return;
    if (status === "rejected" && selected.some((payment) => !notes[payment.id]?.trim())) {
      setMessage("批量驳回前，请为每笔付款填写驳回原因");
      return;
    }
    if (!(await confirm({
      title: status === "approved" ? "确认批量批准付款" : "确认批量驳回付款",
      description: `将连续处理 ${selected.length} 笔付款记录；${status === "approved" ? "批准后订单会继续进入履约流程。" : "驳回后客户需要重新提交付款。"}`,
      confirmLabel: status === "approved" ? "确认批量批准" : "确认批量驳回",
    }))) return;

    setBusy(true);
    setMessage("");
    try {
      const results = await Promise.allSettled(selected.map((payment) => reviewPayment(payment.id, { status, note: notes[payment.id]?.trim() || undefined })));
      const failedIds = selected.filter((_, index) => results[index].status === "rejected").map((payment) => payment.id);
      const succeededCount = selected.length - failedIds.length;
      setSelectedPaymentIds(failedIds);
      if (failedIds.length) {
        setMessage(`批量${status === "approved" ? "批准" : "驳回" }已完成：成功 ${succeededCount} 笔，失败 ${failedIds.length} 笔。仅保留失败项以便安全重试。`);
      } else {
        setMessage(`批量${status === "approved" ? "批准" : "驳回" }成功：${succeededCount} 笔；已清除选择。`);
      }
      await refreshAfterAction();
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => { void loadFinance(); }, [payments.length, orders.length]);

  const review = async (payment: Payment, status: "approved" | "rejected") => {
    const note = notes[payment.id]?.trim();
    if (status === "rejected" && !note) { setMessage("驳回付款必须填写原因"); return; }
    const summary = [
      `订单：${payment.order_no || "订单编号缺失"}`,
      `付款金额：${money(payment.amount_minor, payment.currency, payment.amount_scale, payment.network)}`,
      `付款方式：${paymentMethodText[payment.method] ?? payment.method}`,
      payment.transaction_ref ? `交易号：${payment.transaction_ref}` : "交易号：未提供",
      status === "rejected" ? `驳回原因：${note}` : "批准后订单将继续进入履约流程。",
    ].join("\n");
    if (!(await confirm({ title: status === "approved" ? "确认批准此笔付款" : "确认驳回此笔付款", description: summary, confirmLabel: status === "approved" ? "确认批准付款" : "确认驳回付款" }))) return;
    setBusy(true);
    setMessage("");
    try {
      await reviewPayment(payment.id, { status, note: note || undefined });
      setMessage(status === "approved" ? "付款已批准" : "付款已驳回");
      await refreshAfterAction();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "付款审核失败");
    } finally { setBusy(false); }
  };

  const reviewRefundAction = async (refund: Refund, status: "approved" | "rejected") => {
    const note = status === "rejected" ? refundReviewNotes[refund.id]?.trim() : undefined;
    if (status === "rejected" && !note) { setMessage("驳回退款必须填写原因"); return; }
    const summary = [
      `订单：${refund.order_no || "订单编号缺失"}`,
      `申请退款金额：${money(refund.amount_minor, refund.currency, refund.amount_scale, refund.network)}`,
      `退款原因：${refund.reason}`,
      status === "rejected" ? `驳回原因：${note}` : "批准仅代表退款申请审核通过；实际转账仍须在系统外完成并另行登记出款。",
    ].join("\n");
    if (!(await confirm({ title: status === "approved" ? "确认批准此笔退款申请" : "确认驳回此笔退款申请", description: summary, confirmLabel: status === "approved" ? "确认批准申请" : "确认驳回申请" }))) return;
    setBusy(true);
    setMessage("");
    try {
      await reviewRefund(refund.id, { status, note });
      setRefundReviewNotes((current) => {
        const next = { ...current };
        delete next[refund.id];
        return next;
      });
      setMessage(status === "approved" ? "退款申请已批准；实际退款后还需登记出款" : "退款已驳回");
      await refreshAfterAction();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "退款审核失败");
    } finally { setBusy(false); }
  };

  const disburseRefundAction = async (refund: Refund) => {
    const method = disbursementMethods[refund.id];
    if (!method) { setMessage("请明确选择实际退款出款方式"); return; }
    const transactionRef = disbursementTransactionRefs[refund.id]?.trim();
    if (!transactionRef) { setMessage("请填写实际出款流水号或链上交易哈希"); return; }
    let actualAmountMinor: number;
    try {
      actualAmountMinor = parseAtomicAmount(actualRefundAmounts[refund.id] ?? "", assetScale(refund.currency, refund.amount_scale));
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "请输入有效的实际退回数量");
      return;
    }
    setConfirmRefund({ refund, method, transactionRef, actualAmountMinor });
  };

  const confirmDisbursement = async () => {
    if (!confirmRefund) return;
    const { refund, method, transactionRef, actualAmountMinor } = confirmRefund;
    setConfirmRefund(null);
    setBusy(true);
    setMessage("");
    try {
      await disburseRefund(refund.id, { method, transactionRef, actualAmountMinor });
      setDisbursementTransactionRefs((current) => {
        const next = { ...current };
        delete next[refund.id];
        return next;
      });
      setMessage("实际退款已登记并记账");
      await refreshAfterAction();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "退款出款登记失败");
    } finally { setBusy(false); }
  };

  const openProof = async (proofId: string) => {
    setProofBusy(proofId);
    setMessage("");
    try { await downloadPaymentProof(proofId); }
    catch (e) { setMessage(e instanceof Error ? e.message : "凭证下载失败"); }
    finally { setProofBusy(null); }
  };

  if (!(auth.role === "owner" || auth.role === "admin" || auth.role === "finance")) {
    return <Empty title="无财务权限" text="只有 owner、admin 或 finance 角色可以查看财务数据。" />;
  }

  return <div className="finance-page">
    <section id="finance-pending" className="panel table-panel">
      <PanelTitle title="待审核付款" kicker={`${payments.length} PENDING`} />
      {message && <div className="form-message" role="status" aria-live="polite">{message}</div>}
      {paymentsError && !paymentsLoading && payments.length > 0 && <div className="error-banner" role="alert">待审核付款刷新失败，当前仍显示上次成功读取的数据：{paymentsError}</div>}
      {payments.length ? <>
        <BulkActionBar label="全选当前付款" selectedCount={selectedPaymentIds.filter((id) => pendingPayments.some((payment) => payment.id === id)).length} totalCount={pendingPayments.length} onSelectAll={(selected) => setSelectedPaymentIds(selected ? pendingPayments.map((payment) => payment.id) : [])} actions={[{ label: "批量批准", disabled: busy || !selectedPaymentIds.some((id) => pendingPayments.some((payment) => payment.id === id)), onClick: () => void bulkReview("approved") }, { label: "批量驳回", disabled: busy || !selectedPaymentIds.some((id) => pendingPayments.some((payment) => payment.id === id)), onClick: () => void bulkReview("rejected") }]} />
        <div className="finance-review-list finance-payment-list">
          {pendingPayments.map((payment) => <article className="finance-review-card" key={payment.id}>
            <header className="finance-review-card-header">
              <label className="bulk-select"><input type="checkbox" checked={selectedPaymentIds.includes(payment.id)} onChange={() => togglePayment(payment.id)} aria-label={`选择付款 ${payment.id}`} /></label>
              <div className="finance-review-title"><strong><LongValue value={payment.order_no || "订单编号缺失"} limit={80} /></strong><small>提交于 {formatPaymentTime(payment.created_at)}</small></div>
              <StatusBadge status={payment.status} />
            </header>
            <div className="finance-review-facts">
              <div className="finance-review-fact"><span>金额</span><strong>{money(payment.amount_minor, payment.currency, payment.amount_scale, payment.network)}</strong></div>
              <div className="finance-review-fact"><span>方式 / 交易号</span><div>{paymentMethodText[payment.method] ?? payment.method}{payment.transaction_ref && <> · <PaymentTransactionReference value={payment.transaction_ref} /></>}</div></div>
              <div className="finance-review-fact"><span>凭证</span>{payment.proof_asset_id ? <button type="button" className="secondary-button small finance-proof-button" onClick={() => void openProof(payment.proof_asset_id!)} disabled={proofBusy !== null}>{proofBusy === payment.proof_asset_id ? "打开中…" : "查看凭证"}</button> : <strong>未提供</strong>}</div>
            </div>
            <div className="finance-review-actions">
              <label className="finance-field"><span>驳回原因</span><input className="review-note" type="text" value={notes[payment.id] ?? ""} onChange={(e) => setNotes({ ...notes, [payment.id]: e.target.value })} placeholder="驳回原因" aria-label={`付款 ${payment.id} 驳回原因`} /></label>
              <button className="secondary-button small" onClick={() => void review(payment, "approved")} disabled={busy}>批准</button>
              <button className="secondary-button small" onClick={() => void review(payment, "rejected")} disabled={busy}>驳回</button>
            </div>
          </article>)}
        </div>
      </> : paymentsLoading ? <div className="form-message" role="status">正在加载待审核付款…</div> : paymentsError ? <div className="error-banner" role="alert">待审核付款无法加载：{paymentsError} <button type="button" className="secondary-button small" onClick={() => void onRefresh()}>重试</button></div> : <Empty title="暂无待审核付款" text="客户提交付款后，记录会出现在这里。" />}
    </section>

    <section className="panel table-panel">
      <PanelTitle title="退款待审核" kicker={`${refunds.length} REFUNDS`} />
      {financeLoading ? <div className="form-message" role="status">正在加载退款与对账数据…</div> : financeLoadError ? <div className="error-banner" role="alert">待审核退款无法加载：{financeLoadError}</div> : refunds.length ? <div className="finance-review-list finance-refund-list">
        {refunds.map((refund) => <article className="finance-review-card" key={refund.id}>
          <header className="finance-review-card-header">
            <div className="finance-review-title"><strong><LongValue value={refund.order_no || "订单编号缺失"} limit={80} /></strong><small>申请于 {new Date(refund.created_at).toLocaleString("zh-CN")}</small></div>
            <StatusBadge status={refund.status} />
          </header>
          <div className="finance-review-facts">
            <div className="finance-review-fact"><span>金额</span><strong>{money(refund.amount_minor, refund.currency, refund.amount_scale, refund.network)}</strong></div>
            <div className="finance-review-fact finance-review-fact-wide"><span>原因</span><div>{refund.reason}<small>{money(refund.amount_minor, refund.currency, refund.amount_scale, refund.network)} · 原收款 {refund.payment_submission_id ? <LongValue value={refund.payment_submission_id.slice(0, 8)} /> : "历史退款未关联"} · {refund.disbursement_legacy_inferred ? "迁移前历史退款 · 待银行流水人工核对" : refund.status === "approved" ? "已批准 · 待实际转账" : "待审核"}</small></div></div>
          </div>
          <div className="finance-review-actions">
            {refund.status === "pending_review" ? <>
              <label className="finance-field"><span>驳回原因</span><input className="review-note" type="text" value={refundReviewNotes[refund.id] ?? ""} onChange={(e) => setRefundReviewNotes((current) => ({ ...current, [refund.id]: e.target.value }))} placeholder="驳回原因" aria-label={`退款 ${refund.id} 驳回原因`} /></label>
              <button className="secondary-button small" onClick={() => void reviewRefundAction(refund, "approved")} disabled={busy}>批准申请</button>
              <button className="secondary-button small" onClick={() => void reviewRefundAction(refund, "rejected")} disabled={busy}>驳回申请</button>
            </> : refund.disbursement_legacy_inferred ? <small className="form-message">历史批准记录无法证明真实转账，须先人工核对银行流水；系统已禁止重复登记。</small> : <>
              <label className="finance-field"><span>实际退款出款方式</span><select aria-label="实际退款出款方式" value={disbursementMethods[refund.id] ?? ""} onChange={(e) => setDisbursementMethods({ ...disbursementMethods, [refund.id]: e.target.value })}><option value="">选择出款方式 *</option><option value="wechat">微信</option><option value="alipay">支付宝</option><option value="crypto">数字货币</option></select></label>
              <label className="finance-field"><span>实际退回数量（{refund.currency}{refund.network ? ` · ${refund.network}` : ""}）</span><input className="review-note" type="text" inputMode="decimal" value={actualRefundAmounts[refund.id] ?? ""} onChange={(e) => setActualRefundAmounts({ ...actualRefundAmounts, [refund.id]: e.target.value })} placeholder="实际退回数量 *" aria-label={`退款 ${refund.id} 实际退回数量，${refund.currency}${refund.network ? `，${refund.network}` : ""}`} /></label>
              <label className="finance-field"><span>实际交易流水号或链上交易哈希</span><input className="review-note" type="text" value={disbursementTransactionRefs[refund.id] ?? ""} onChange={(e) => setDisbursementTransactionRefs((current) => ({ ...current, [refund.id]: e.target.value }))} placeholder="实际交易流水号或链上交易哈希（必填）" aria-label={`退款 ${refund.id} 实际交易流水号或链上交易哈希`} /></label>
              <button className="primary-button small" onClick={() => void disburseRefundAction(refund)} disabled={busy || !disbursementMethods[refund.id] || !actualRefundAmounts[refund.id]?.trim() || !disbursementTransactionRefs[refund.id]?.trim()}>我已实际退款，登记出款</button>
            </>}
          </div>
        </article>)}
      </div> : <Empty title="暂无待审核退款" text="订单提交退款申请后会出现在这里。" />}
    </section>

    <section className="panel table-panel">
      <PanelTitle title="财务对账" kicker={`${reconciliation.length} ORDERS`} />
      {financeLoading ? <div className="form-message" role="status">正在加载对账数据…</div> : financeLoadError ? <div className="error-banner" role="alert">财务对账无法加载：{financeLoadError}</div> : reconciliation.length ? <div className="reconciliation-table">
        {reconciliation.map((row) => <article className="reconciliation-row" key={row.orderId}>
          <div className="reconciliation-order">
            <span className="reconciliation-label">订单</span>
            <strong>{row.orderNo}</strong>
          </div>
          <div className="reconciliation-metrics">
            <div className="reconciliation-field"><span>应收</span><strong>{money(row.dueMinor, row.currency, row.amountScale, row.network)}</strong></div>
            <div className="reconciliation-field"><span>已收</span><strong>{money(row.approvedPaymentMinor, row.currency, row.amountScale, row.network)}</strong></div>
            <div className="reconciliation-field"><span>实际已退</span><strong>{money(row.disbursedRefundMinor, row.currency, row.amountScale, row.network)}</strong></div>
            <div className="reconciliation-field"><span>历史待核对</span><strong>{money(row.legacyRefundMinor, row.currency, row.amountScale, row.network)}</strong></div>
            <div className="reconciliation-field reconciliation-status"><span>状态</span><StatusBadge status={row.paymentStatus} tone={row.approvedPaymentMinor - row.disbursedRefundMinor === row.dueMinor ? "success" : undefined} /></div>
          </div>
        </article>)}
      </div> : <Empty title="暂无待对账订单" text="当前没有需要核对的订单。订单产生付款或退款记录后会显示在这里。" />}
    </section>

    <ConfirmDialog open={Boolean(confirmRefund)} title="确认登记实际退款" description={confirmRefund ? `订单：${confirmRefund.refund.order_no || "订单编号缺失"}；申请批准金额：${money(confirmRefund.refund.amount_minor, confirmRefund.refund.currency, confirmRefund.refund.amount_scale, confirmRefund.refund.network)}；实际出款金额：${money(confirmRefund.actualAmountMinor, confirmRefund.refund.currency, confirmRefund.refund.amount_scale, confirmRefund.refund.network)}；金额差（实际出款 − 批准金额）：${money(confirmRefund.actualAmountMinor - confirmRefund.refund.amount_minor, confirmRefund.refund.currency, confirmRefund.refund.amount_scale, confirmRefund.refund.network)}；出款方式：${paymentMethodText[confirmRefund.method] ?? confirmRefund.method}；交易号：${confirmRefund.transactionRef}。必须先完成系统外退款，否则请取消。` : ""} confirmLabel="已完成退款并登记" onCancel={() => setConfirmRefund(null)} onConfirm={() => void confirmDisbursement()} />
    {dialog}
  </div>;
}
