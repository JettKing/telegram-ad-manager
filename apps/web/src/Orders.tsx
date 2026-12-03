import React, { useEffect, useRef, useState } from "react";
import { Activity } from "lucide-react";
import { createOrder, submitOrder, createPayment, uploadPaymentProof, getPaymentProofUploads, createRefund, transitionOrder, getOrderTimeline } from "./lib/api";
import type { AuthData, Channel, Customer, MediaAsset, Package, Order, PaymentProofUpload, TimelineEvent } from "./lib/api";
import { ASSETS, assetScale, formatMoney, parseAtomicAmount } from "./lib/money";
import { useConfirmDialog } from "./ConfirmDialog";
import StatusBadge, { statusLabel } from "./StatusBadge";

type OrderMobileSection = "create" | "submit" | "payment" | "orders" | "refund" | "approval";
type OrdersData = { channels: Channel[]; customers: Customer[]; packages: Package[]; orders: Order[]; media: MediaAsset[] };
const money = (minor: number, currency = "CNY", scale = 2, network?: string | null) => formatMoney(minor, currency, scale, network);
const orderStatusOptions = ["draft", "pending_payment", "paid", "approved", "scheduled", "publishing", "published", "completed", "partially_refunded", "failed", "cancelled"] as const;
function OrderMobileTab({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) { return <button type="button" aria-pressed={active} className={`orders-mobile-tab ${active ? "active" : ""}`} onClick={onClick}><span>{label}</span></button>; }
function PanelTitle({ title, kicker, action }: { title: string; kicker: string; action?: React.ReactNode }) { return <div className="panel-heading"><div><div className="panel-kicker">{kicker}</div><h2>{title}</h2></div>{action}</div>; }
function orderContentSummary(order: Order): string {
  const detail = orderContentDetail(order);
  return detail.length > 72 ? `${detail.slice(0, 72)}…` : detail;
}
function orderContentDetail(order: Order): string {
  try {
    const content = JSON.parse(order.content_json) as { text?: unknown; assetIds?: unknown };
    const text = typeof content.text === "string" ? content.text.trim().replace(/\s+/g, " ") : "";
    const assetCount = Array.isArray(content.assetIds) ? content.assetIds.length : 0;
    if (text && assetCount) return `${text} · 含 ${assetCount} 个素材`;
    if (text) return text;
    if (assetCount) return `含 ${assetCount} 个素材`;
  } catch {
    // Keep older or malformed records readable without breaking the order list.
  }
  return "无正文与素材";
}
function OrderTable({ orders, onSelect }: { orders: Order[]; onSelect: (order: Order) => void }) { return <div className="orders-list" aria-label="广告订单列表">{orders.map((o) => <button type="button" className="order-list-item" key={o.id} onClick={() => onSelect(o)}><span className="order-list-main"><strong>{o.order_no}</strong><span>{orderContentSummary(o)}</span></span><span className="order-list-meta"><StatusBadge status={o.status} /><small>{money(o.receivable_minor, o.currency, o.currency_scale, o.network)}</small><time dateTime={o.updated_at}>{new Date(o.updated_at).toLocaleDateString("zh-CN")}</time></span><span className="order-list-chevron" aria-hidden="true">›</span></button>)}</div>; }
function Empty({ title, text }: { title: string; text: string }) { return <div className="empty-state"><div className="empty-icon"><Activity size={20} /></div><h3>{title}</h3><p>{text}</p></div>; }
function minorToInput(minor: number, scale: number): string {
  const amount = BigInt(Math.trunc(minor));
  const divisor = 10n ** BigInt(scale);
  const whole = amount / divisor;
  const fraction = scale ? (amount % divisor).toString().padStart(scale, "0").replace(/0+$/, "") : "";
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

export default function Orders({ data, auth, onRefresh }: { data: OrdersData; auth: AuthData; onRefresh: () => Promise<void> }) {
  const [mobileSection, setMobileSection] = useState<OrderMobileSection>("create");
  const [selectedAssetIds, setSelectedAssetIds] = useState<string[]>([]);
  const [customerId, setCustomerId] = useState("");
  const [channelId, setChannelId] = useState("");
  const [packageId, setPackageId] = useState("");
  const [content, setContent] = useState("");
  const [submitOrderId, setSubmitOrderId] = useState("");
  const [paymentOrderId, setPaymentOrderId] = useState("");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("wechat");
  const [transactionRef, setTransactionRef] = useState("");
  const [proofAssetId, setProofAssetId] = useState("");
  const [proofFileName, setProofFileName] = useState("");
  const [uploadedProofs, setUploadedProofs] = useState<PaymentProofUpload[]>([]);
  const [proofUploadBusy, setProofUploadBusy] = useState(false);
  const [proofUploadMessage, setProofUploadMessage] = useState("");
  const [proofListError, setProofListError] = useState("");
  const [timelineOrderId, setTimelineOrderId] = useState("");
  const [timeline, setTimeline] = useState<TimelineEvent[]>([]);
  const [timelineBusy, setTimelineBusy] = useState(false);
  const [timelineError, setTimelineError] = useState("");
  const timelineRequestSeq = useRef(0);
  const [selectedOrderId, setSelectedOrderId] = useState("");
  const [orderQuery, setOrderQuery] = useState("");
  const [orderStatusFilter, setOrderStatusFilter] = useState("all");
  const [refundOrderId, setRefundOrderId] = useState("");
  const [refundAmount, setRefundAmount] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [approvalOrderId, setApprovalOrderId] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const { confirm, dialog } = useConfirmDialog();
  const paymentIdempotencyKey = useRef(localStorage.getItem("tg_ad_manager_payment_idempotency_key") ?? "");
  const refundIdempotencyKey = useRef(localStorage.getItem("tg_ad_manager_refund_idempotency_key") ?? "");
  useEffect(() => {
    setUploadedProofs([]);
    setProofListError("");
    if (!["owner", "admin", "manager", "editor"].includes(auth.role)) return;
    let active = true;
    getPaymentProofUploads()
      .then(({ proofs }) => { if (active) setUploadedProofs((current) => [...proofs, ...current.filter((proof) => !proofs.some((loaded) => loaded.id === proof.id))]); })
      .catch((error) => { if (active) setProofListError(error instanceof Error ? error.message : "已上传凭证列表加载失败"); });
    return () => { active = false; };
  }, [auth.role, auth.workspace.id]);
  const run = async <T,>(work: () => Promise<T>, success: string | ((result: T) => string)) => {
    setBusy(true);
    setMessage("");
    try {
      const result = await work();
      setMessage(typeof success === "function" ? success(result) : success);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "操作失败");
      setBusy(false);
      return;
    }
    try {
      await onRefresh();
    } catch (e) {
      const detail = e instanceof Error ? e.message : "未知错误";
      setMessage((current) => `${current}；数据刷新失败（${detail}），操作已成功，请稍后手动刷新。`);
    } finally {
      setBusy(false);
    }
  };
  const advanceTo = (section: OrderMobileSection) => {
    setMobileSection(section);
    window.setTimeout(() => document.querySelector(`.order-flow-${section}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
  };
  const create = async () => run(async () => {
    const result = await createOrder({ customerId, channelId, packageId, content: { text: content, assetIds: selectedAssetIds, entities: [] } });
    setSubmitOrderId(result.orderId);
    setCustomerId(""); setChannelId(""); setPackageId(""); setContent(""); setSelectedAssetIds([]);
    advanceTo("submit");
    return result;
  }, (result) => `订单 ${result.orderNo} 已创建，下一步：提交订单`);
  const submitOrderForPayment = () => {
    const order = data.orders.find((item) => item.id === submitOrderId);
    return run(async () => {
      await submitOrder(submitOrderId);
      if (order) {
        setPaymentOrderId(order.id);
        setPaymentAmount(minorToInput(order.receivable_minor, assetScale(order.currency, order.currency_scale)));
      }
      setSubmitOrderId("");
      advanceTo("payment");
    }, "订单已提交，下一步：提交付款");
  };
  const selectedPaymentOrder = data.orders.find((order) => order.id === paymentOrderId); const paymentScale = selectedPaymentOrder ? assetScale(selectedPaymentOrder.currency, selectedPaymentOrder.currency_scale) : 2;
  const submitPayment = async () => {
    if (proofUploadBusy) return;
    if (!(await confirm({ title: "确认提交付款", description: "请确认订单、金额、付款方式和凭证无误。提交后将由 Finance 审核。", confirmLabel: "确认提交" }))) return;
    await run(async () => {
      const idempotencyKey = paymentIdempotencyKey.current || crypto.randomUUID(); paymentIdempotencyKey.current = idempotencyKey; localStorage.setItem("tg_ad_manager_payment_idempotency_key", idempotencyKey);
      await createPayment(paymentOrderId, { idempotencyKey, amountMinor: parseAtomicAmount(paymentAmount, paymentScale), method: paymentMethod, transactionRef: transactionRef.trim() || undefined, proofAssetId: proofAssetId || undefined });
      paymentIdempotencyKey.current = ""; localStorage.removeItem("tg_ad_manager_payment_idempotency_key");
      if (financeRole) { setApprovalOrderId(paymentOrderId); advanceTo("approval"); } else advanceTo("orders");
      setPaymentOrderId(""); setPaymentAmount(""); setTransactionRef(""); setProofAssetId(""); setProofFileName(""); setProofUploadMessage("");
    }, financeRole ? "付款已提交，下一步：Finance 审核" : "付款已提交，订单进入审核流程");
  };
  const submitRefund = async () => {
    if (!(await confirm({ title: "确认提交退款申请", description: "请确认退款订单、金额与原因。申请提交后将由 Finance 审核。", confirmLabel: "确认申请" }))) return;
    await run(async () => {
      const idempotencyKey = refundIdempotencyKey.current || crypto.randomUUID(); refundIdempotencyKey.current = idempotencyKey; localStorage.setItem("tg_ad_manager_refund_idempotency_key", idempotencyKey);
      await createRefund(refundOrderId, { idempotencyKey, amountMinor: parseAtomicAmount(refundAmount, assetScale(data.orders.find((order) => order.id === refundOrderId)?.currency, data.orders.find((order) => order.id === refundOrderId)?.currency_scale)), reason: refundReason.trim() });
      refundIdempotencyKey.current = ""; localStorage.removeItem("tg_ad_manager_refund_idempotency_key"); setRefundAmount(""); setRefundReason("");
    }, "退款申请已提交，等待 Finance 审核");
  };
  const resetPaymentRequestKey = async () => { if (!paymentIdempotencyKey.current || !(await confirm({ title: "确认清除付款重试键", description: "只有先核对付款记录/订单状态、确认上次请求未成功或已妥善处理后，才可清除重试键。若结果仍不确定，请取消，避免重复付款记录。", confirmLabel: "确认清除" }))) return; paymentIdempotencyKey.current = ""; localStorage.removeItem("tg_ad_manager_payment_idempotency_key"); setMessage("付款重试键已清除；请确认表单内容后重新提交。"); };
  const resetRefundRequestKey = async () => { if (!refundIdempotencyKey.current || !(await confirm({ title: "确认清除退款重试键", description: "只有先核对退款记录/订单状态、确认上次请求未成功或已妥善处理后，才可清除重试键。若结果仍不确定，请取消，避免重复退款申请。", confirmLabel: "确认清除" }))) return; refundIdempotencyKey.current = ""; localStorage.removeItem("tg_ad_manager_refund_idempotency_key"); setMessage("退款重试键已清除；请确认表单内容后重新提交。"); };
  const keepOrderContentVisible = (event: React.FocusEvent<HTMLTextAreaElement>) => {
    const field = event.currentTarget;
    const scrollToField = () => field.scrollIntoView({ behavior: "smooth", block: "center" });
    scrollToField();
    window.setTimeout(scrollToField, 280);
    window.setTimeout(scrollToField, 560);
  };
  const approveOrder = async () => { if (!(await confirm({ title: "确认审核通过", description: "确认该订单的付款记录已核实，并将订单状态推进为已通过？", confirmLabel: "确认审核" }))) return; await run(() => transitionOrder(approvalOrderId, "approved", "finance_approved"), "订单已审核通过"); };
  const financeRole = ["owner", "admin", "finance"].includes(auth.role);
  const visibleOrders = data.orders.filter((order) => { const query = orderQuery.trim().toLowerCase(); return (orderStatusFilter === "all" || order.status === orderStatusFilter) && (!query || order.order_no.toLowerCase().includes(query)); });
  const timelineOrder = data.orders.find((order) => order.id === timelineOrderId);
  const selectedOrder = data.orders.find((order) => order.id === selectedOrderId);
  const timelineIsFilteredOut = Boolean(timelineOrderId && timelineOrder && !visibleOrders.some((order) => order.id === timelineOrderId));
  const chooseTimeline = async (id: string) => {
    setTimelineOrderId(id);
    const requestSeq = ++timelineRequestSeq.current;
    setTimelineError(""); setTimeline([]);
    if (!id) { setTimelineBusy(false); return; }
    setTimelineBusy(true);
    try {
      const result = await getOrderTimeline(id);
      if (requestSeq === timelineRequestSeq.current) setTimeline(result.events);
    } catch (error) {
      if (requestSeq === timelineRequestSeq.current) setTimelineError(error instanceof Error ? error.message : "时间线加载失败");
    } finally {
      if (requestSeq === timelineRequestSeq.current) setTimelineBusy(false);
    }
  };
  const timelineOptions = visibleOrders.slice();
  if (timelineOrder && !timelineOptions.some((order) => order.id === timelineOrder.id)) timelineOptions.unshift(timelineOrder);
  const availableStatuses = [...orderStatusOptions.filter((status) => data.orders.some((order) => order.status === status)), ...Array.from(new Set(data.orders.map((order) => order.status))).filter((status) => !orderStatusOptions.includes(status as typeof orderStatusOptions[number]))];
  return <>
    <div className="orders-mobile-tabs" aria-label="订单工作流分区"><OrderMobileTab active={mobileSection === "create"} label="新建" onClick={() => setMobileSection("create")} /><OrderMobileTab active={mobileSection === "submit"} label="提交" onClick={() => advanceTo("submit")} /><OrderMobileTab active={mobileSection === "payment"} label="付款" onClick={() => advanceTo("payment")} />{financeRole && <OrderMobileTab active={mobileSection === "approval"} label="审核" onClick={() => advanceTo("approval")} />}<OrderMobileTab active={mobileSection === "orders"} label="订单" onClick={() => advanceTo("orders")} /><OrderMobileTab active={mobileSection === "refund"} label="退款" onClick={() => advanceTo("refund")} /></div>
    <section className={`action-panel panel order-flow-panel order-flow-create ${mobileSection === "create" ? "mobile-order-active" : ""}`}><div><div className="panel-kicker">ORDER INTAKE</div><h2>创建广告订单</h2><p>选择客户、频道和套餐，填写广告正文或选择已审核素材。</p></div><div className="form-grid">
      <label className="form-field"><span>客户 *</span><select value={customerId} onChange={(e) => setCustomerId(e.target.value)}><option value="">选择客户</option>{data.customers.filter((c) => c.status !== "inactive").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label className="form-field"><span>频道 *</span><select value={channelId} onChange={(e) => setChannelId(e.target.value)}><option value="">选择频道</option>{data.channels.filter((c) => c.status === "active").map((c) => <option key={c.id} value={c.id}>{c.title || c.username || c.telegram_chat_id}</option>)}</select></label>
      <label className="form-field"><span>套餐 *</span><select value={packageId} onChange={(e) => setPackageId(e.target.value)}><option value="">选择套餐</option>{data.packages.filter((p) => p.is_enabled).map((p) => <option key={p.id} value={p.id}>{p.name} · {money(p.price_minor, p.currency, p.currency_scale, p.network)}</option>)}</select></label>
      <label className="form-field"><span>广告正文（最多 4096 字）</span><textarea onFocus={keepOrderContentVisible} value={content} maxLength={4096} onChange={(e) => setContent(e.target.value)} placeholder="输入广告正文，可留空并仅使用已审核素材" rows={3} aria-describedby="order-content-count" /><small id="order-content-count" className="field-counter" aria-live="polite">{content.length} / 4096 字</small></label>
      <div className="order-media-picker"><div className="picker-heading"><strong>选择已审核素材 / 媒体组</strong><span>{selectedAssetIds.length ? `已选 ${selectedAssetIds.length} 个` : "可不选，创建纯文字广告"}</span></div><div className="media-picker-list">{data.media.filter((asset) => asset.review_status === "approved").map((asset) => <label className={`media-picker-item ${selectedAssetIds.includes(asset.id) ? "selected" : ""}`} key={asset.id}><input type="checkbox" checked={selectedAssetIds.includes(asset.id)} onChange={(e) => setSelectedAssetIds(e.target.checked ? [...selectedAssetIds, asset.id] : selectedAssetIds.filter((id) => id !== asset.id))} /><span><strong>{asset.file_name || `${asset.media_type} · ${asset.id.slice(0, 8)}`}</strong><small>{asset.media_type}{asset.media_group_id ? ` · 媒体组 ${asset.media_group_id}` : ""}{asset.file_size ? ` · ${Math.round(asset.file_size / 1024)} KB` : ""}</small></span></label>)}{!data.media.some((asset) => asset.review_status === "approved") && <small className="form-message">暂无已审核素材，请先到素材中心完成审核。</small>}</div>{selectedAssetIds.length > 0 && <div className="order-preview-card"><div className="panel-kicker">PUBLISH PREVIEW</div><strong>发布前组合预览</strong><p>{content.trim() || "（无正文）"}</p><div className="preview-asset-strip">{selectedAssetIds.map((id, index) => { const asset = data.media.find((item) => item.id === id); return asset ? <span key={id}>{index + 1}. {asset.file_name || asset.media_type}</span> : null; })}</div><small>发布时将按当前顺序发送，共 {selectedAssetIds.length} 个素材。</small></div>}</div>
      <button className="primary-button" onClick={() => void create()} disabled={busy || !customerId || !channelId || !packageId}>创建订单</button></div>{message && <div className="form-message" role="status">{message}</div>}</section>
    <section className={`action-panel panel order-flow-panel order-flow-submit ${mobileSection === "submit" ? "mobile-order-active" : ""}`}><div><div className="panel-kicker">ORDER SUBMISSION</div><h2>提交订单</h2><p>订单创建后先提交审核，提交成功后才可以录入付款。</p></div><div className="inline-form"><label className="form-field"><span>草稿订单 *</span><select value={submitOrderId} onChange={(e) => setSubmitOrderId(e.target.value)}><option value="">选择草稿订单</option>{data.orders.filter((o) => o.status === "draft").map((o) => <option key={o.id} value={o.id}>{o.order_no} · {money(o.receivable_minor, o.currency, o.currency_scale, o.network)}</option>)}</select></label><button className="primary-button" onClick={() => void submitOrderForPayment()} disabled={busy || !submitOrderId}>提交订单</button></div></section>
    <section className={`action-panel panel order-flow-panel order-flow-payment ${mobileSection === "payment" ? "mobile-order-active" : ""}`}><div><div className="panel-kicker">PAYMENT SUBMISSION</div><h2>提交付款</h2><p>选择待付款订单，填写实际收款金额和交易信息。付款提交后由 Finance 审核。</p></div><div className="form-grid">
      <label className="form-field"><span>待付款订单 *</span><select value={paymentOrderId} onChange={(e) => { const id = e.target.value; setPaymentOrderId(id); const order = data.orders.find((item) => item.id === id); setPaymentAmount(order ? minorToInput(order.receivable_minor, assetScale(order.currency, order.currency_scale)) : ""); }}><option value="">选择待付款订单</option>{data.orders.filter((o) => o.status === "pending_payment").map((o) => <option key={o.id} value={o.id}>{o.order_no} · {money(o.receivable_minor, o.currency, o.currency_scale, o.network)}</option>)}</select></label>
      <label className="form-field"><span>付款金额 *</span><input type="text" inputMode="decimal" value={paymentAmount} onChange={(e) => setPaymentAmount(e.target.value)} placeholder={selectedPaymentOrder ? `${selectedPaymentOrder.currency}${selectedPaymentOrder.network ? ` · ${selectedPaymentOrder.network}` : ""}` : "请选择订单"} /></label>
      <label className="form-field"><span>付款方式</span><select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}><option value="wechat">微信</option><option value="alipay">支付宝</option><option value="crypto">数字货币</option></select></label>
      <label className="form-field"><span>{paymentMethod === "crypto" ? "链上交易哈希（可选）" : "交易流水号（可选）"}</span><input type="text" inputMode="text" value={transactionRef} onChange={(e) => setTransactionRef(e.target.value)} /></label>
      <div className="proof-upload-control form-field"><span>付款凭证（可选）</span><div><input className="proof-file-input" aria-label="上传付款凭证" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" disabled={proofUploadBusy} onChange={async (e) => { const file = e.target.files?.[0]; if (!file) return; setProofUploadBusy(true); setProofUploadMessage(""); try { const result = await uploadPaymentProof(file); setProofAssetId(result.proofAssetId); setProofFileName(result.fileName); setUploadedProofs((current) => [{ id: result.proofAssetId, file_name: result.fileName, mime_type: result.mimeType, file_size: result.fileSize, created_at: new Date().toISOString() }, ...current.filter((proof) => proof.id !== result.proofAssetId)]); setProofUploadMessage(`已上传：${result.fileName}`); } catch (error) { setProofUploadMessage(error instanceof Error ? error.message : "凭证上传失败"); } finally { setProofUploadBusy(false); e.target.value = ""; } }} /><label className="form-field"><span>或选择已有凭证</span><select value={proofAssetId && !proofFileName ? proofAssetId : ""} onChange={(e) => { setProofAssetId(e.target.value); setProofFileName(""); }}><option value="">选择已有凭证</option>{uploadedProofs.map((proof) => <option key={proof.id} value={proof.id}>{(String(proof.file_name ?? "").trim() || "未命名凭证").slice(0, 40)}</option>)}</select></label>{proofUploadMessage && <span className="form-message" role="status">{proofUploadMessage}</span>}{proofListError && <span className="form-message" role="alert">{proofListError}</span>}</div></div>
      <button className="primary-button" onClick={() => void submitPayment()} disabled={busy || proofUploadBusy || !paymentOrderId || !paymentAmount}>提交付款</button>{paymentIdempotencyKey.current && <button className="secondary-button small" onClick={resetPaymentRequestKey} disabled={busy}>核对后重置付款重试键</button>}</div></section>
    <section className={`panel table-panel order-flow-panel order-flow-orders ${mobileSection === "orders" ? "mobile-order-active" : ""}`}><PanelTitle title="广告订单" kicker={`${data.orders.length} ORDERS`} />{data.orders.length ? <><div className="inline-form order-tools"><label className="form-field"><span>搜索订单号</span><input type="search" inputMode="search" value={orderQuery} onChange={(e) => setOrderQuery(e.target.value)} placeholder="输入订单号" /></label><label className="form-field"><span>按状态筛选</span><select value={orderStatusFilter} onChange={(e) => setOrderStatusFilter(e.target.value)}><option value="all">全部状态</option>{availableStatuses.map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}</select></label></div><div className="order-filter-summary">显示 {visibleOrders.length} / {data.orders.length} 笔订单</div>{visibleOrders.length ? <OrderTable orders={visibleOrders} onSelect={(order) => { setSelectedOrderId(order.id); void chooseTimeline(order.id); }} /> : <Empty title="没有符合条件的订单" text="请调整搜索词或状态筛选条件。" />}</> : <Empty title="暂无订单" text="完成客户、频道和套餐配置后，即可创建第一笔订单。" />}</section>
    <section className={`action-panel panel order-flow-panel order-flow-refund ${mobileSection === "refund" ? "mobile-order-active" : ""}`}><div><div className="panel-kicker">REFUND REQUEST</div><h2>申请退款</h2><p>仅能申请不超过已审核付款未退款余额的金额，提交后由 Finance 审核。</p></div><div className="form-grid"><label className="form-field"><span>已付款订单 *</span><select value={refundOrderId} onChange={(e) => setRefundOrderId(e.target.value)}><option value="">选择已付款订单</option>{data.orders.filter((o) => ["paid", "completed", "partially_refunded"].includes(o.status)).map((o) => <option key={o.id} value={o.id}>{o.order_no} · {o.currency}{o.network ? ` · ${o.network}` : ""}</option>)}</select></label><label className="form-field"><span>退款金额 *</span><input type="text" inputMode="decimal" value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)} placeholder={`${data.orders.find((order) => order.id === refundOrderId)?.currency ?? "所选订单币种"}${data.orders.find((order) => order.id === refundOrderId)?.network ? ` · ${data.orders.find((order) => order.id === refundOrderId)?.network}` : ""}`} /></label><label className="form-field"><span>退款原因 *</span><input type="text" inputMode="text" value={refundReason} onChange={(e) => setRefundReason(e.target.value)} /></label><button className="primary-button" disabled={busy || !refundOrderId || !refundAmount || !refundReason.trim()} onClick={() => void submitRefund()}>提交退款申请</button>{refundIdempotencyKey.current && <button className="secondary-button small" onClick={resetRefundRequestKey} disabled={busy}>核对后重置退款重试键</button>}</div></section>
    {financeRole && <section className={`action-panel panel order-flow-panel order-flow-approval ${mobileSection === "approval" ? "mobile-order-active" : ""}`}><div><div className="panel-kicker">ORDER APPROVAL</div><h2>审核已付款订单</h2><p>付款全额批准后，Finance 可以将订单推进为已通过，之后才能创建排期。</p></div><div className="inline-form"><label className="form-field"><span>已付款订单 *</span><select value={approvalOrderId} onChange={(e) => setApprovalOrderId(e.target.value)}><option value="">选择已付款订单</option>{data.orders.filter((o) => o.status === "paid").map((o) => <option key={o.id} value={o.id}>{o.order_no} · {money(o.receivable_minor, o.currency, o.currency_scale, o.network)}</option>)}</select></label><button className="primary-button" onClick={() => void approveOrder()} disabled={busy || !approvalOrderId}>审核通过</button></div></section>}
    {selectedOrder && <div className="order-detail-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedOrderId(""); }}><aside className="order-detail-drawer" role="dialog" aria-modal="true" aria-labelledby="order-detail-title"><header className="order-detail-header"><div><div className="panel-kicker">ORDER DETAIL</div><h2 id="order-detail-title">{selectedOrder.order_no}</h2></div><button type="button" className="icon-button" aria-label="关闭订单详情" onClick={() => setSelectedOrderId("")}>×</button></header><div className="order-detail-status"><span>订单状态</span><StatusBadge status={selectedOrder.status} /></div><section className="order-detail-section"><h3>广告内容</h3><p>{orderContentDetail(selectedOrder)}</p></section><dl className="order-detail-facts"><div><dt>应收金额</dt><dd>{money(selectedOrder.receivable_minor, selectedOrder.currency, selectedOrder.currency_scale, selectedOrder.network)}</dd></div><div><dt>更新时间</dt><dd>{new Date(selectedOrder.updated_at).toLocaleString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })}</dd></div></dl><section className="order-detail-timeline"><div className="order-detail-section-heading"><h3>订单时间线</h3><button type="button" className="link-button" onClick={() => void chooseTimeline(selectedOrder.id)}>刷新</button></div>{timelineBusy ? <p className="form-message" role="status">正在加载时间线…</p> : timelineError ? <p className="form-message" role="alert">{timelineError}</p> : timeline.length ? timeline.map((event, index) => <div className="timeline-row" key={`${event.objectId ?? event.type}-${index}`}><span className="timeline-dot" /><div><strong>{event.type === "payment" ? "付款" : event.type === "refund" ? "退款" : event.type === "ledger" ? "财务记账" : event.type}</strong><span>{new Date(event.createdAt).toLocaleString("zh-CN")}{event.amountMinor != null ? ` · ${money(event.amountMinor, event.currency, event.amountScale, event.network)}` : ""}{event.status ? ` · ${statusLabel(event.status)}` : ""}{event.reason ? ` · ${event.reason}` : ""}{event.disbursedAt ? ` · 实际出款：${new Date(event.disbursedAt).toLocaleString("zh-CN")} · ${event.disbursedBy || "操作者未知"}${event.disbursementMethod ? ` · ${event.disbursementMethod}` : ""}${event.disbursementTransactionRef ? ` · 流水号 ${event.disbursementTransactionRef}` : ""}` : ""}{event.disbursementLegacyInferred ? " · 历史推定出款，须人工对账" : ""}</span></div></div>) : <p className="form-message">该订单暂无时间线记录。</p>}</section></aside></div>}
    {dialog}
  </>;
}
