import "./styles.css";
import { useEffect, useState } from "react";
import type { Channel, MediaAsset, Order, PublishTask, Schedule } from "../../lib/api";
import { createSchedule } from "../../lib/api";
import { formatMoney } from "../../lib/money";
import { formatScheduleDate, formatScheduleDateTime, getDefaultScheduleTimeZone, getScheduleTimeZoneOptions, scheduleLocalDateTimeToIso } from "../../lib/schedule-time";
import Empty from "../../shared/feedback/EmptyState";
import ResourceLoadFeedback from "../../shared/feedback/ResourceLoadFeedback";
import PanelTitle from "../../shared/ui/PanelTitle";
import StatusBadge from "../../shared/ui/StatusChip";

type SetupLoadStatus = "loading" | "loaded" | "error";
type ScheduleData = { orders: Order[]; tasks: PublishTask[]; channels: Channel[]; media: MediaAsset[] };
type ScheduleNavigatePage = "orders" | "publishes";
type ScheduleNavigateFocus = `order:${string}` | `publish-task:${string}`;
const money = (minor: number, currency = "CNY", scale = 2, network?: string | null) => formatMoney(minor, currency, scale, network);

export default function Schedules({ schedules, loadState, loadError, data, onRefresh, focus, onNavigate }: { schedules: Schedule[]; loadState: SetupLoadStatus; loadError: string; data: ScheduleData; onRefresh: () => Promise<void>; focus: string | null; onNavigate: (page: ScheduleNavigatePage, focus?: ScheduleNavigateFocus) => void }) {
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
  const selectedOrder = data.orders.find((order) => order.id === orderId);
  const selectedChannel = selectedOrder ? data.channels.find((channel) => channel.id === selectedOrder.channel_id) : undefined;
  let selectedContent: { text?: string; assetIds?: string[] } = {};
  if (selectedOrder) { try { selectedContent = JSON.parse(selectedOrder.content_json || "{}") as { text?: string; assetIds?: string[] }; } catch { selectedContent = {}; } }
  const selectedMedia = (selectedContent.assetIds ?? []).map((assetId) => data.media.find((asset) => asset.id === assetId)).filter((asset): asset is MediaAsset => Boolean(asset));
  const allReferencedMediaLoaded = selectedMedia.length === (selectedContent.assetIds ?? []).length;
  const publishReady = Boolean(selectedOrder && selectedChannel?.status === "active" && Number(selectedChannel.can_post) === 1 && allReferencedMediaLoaded && selectedMedia.every((asset) => asset.review_status === "approved"));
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
        {selectedOrder && <div className={`schedule-preview ${publishReady ? "ready" : "warning"}`} role="status"><div className="schedule-preview-heading"><strong>发布前检查</strong><span>{publishReady ? "已满足排期前置条件" : "请先处理以下问题"}</span></div><div className="schedule-preview-grid"><span>频道</span><b>{selectedChannel?.title || selectedChannel?.username || selectedOrder.channel_id}</b><span>发布权限</span><b>{selectedChannel?.status === "active" && Number(selectedChannel.can_post) === 1 ? "可发布" : "不可发布或未复核"}</b><span>广告正文</span><b>{selectedContent.text?.trim() || "（无正文）"}</b><span>审核素材</span><b>{!allReferencedMediaLoaded ? "订单引用的素材尚未全部加载，请刷新后重试" : selectedMedia.length ? selectedMedia.map((asset) => asset.file_name || asset.media_type).join("、") : "无；将按纯文字广告发布"}</b></div></div>}
        <button type="button" className="primary-button" onClick={() => void submit()} disabled={busy || !orderId || !startAt || !endAt || !publishReady}>{busy ? "创建中…" : "创建排期"}</button>
      </div>
      <p className="form-message">时间默认采用此设备的时区；可切换为其他时区。所选时区将用于解释输入时间，并用于显示已保存排期。</p>
      {message && <div className="form-message" role="status">{message}</div>}{error && <div className="error-banner" role="alert">{error}</div>}
    </section>
    <section id="schedules-calendar" className="panel table-panel">
      <PanelTitle title="排期日历" kicker={`${schedules.length} SCHEDULES`} />
      <ResourceLoadFeedback label="排期" loadState={loadState} loadError={loadError} hasData={schedules.length > 0} onRefresh={onRefresh} />
      {schedules.length ? <div className="schedule-list">{schedules.map((s) => { const task = data.tasks.find((item) => item.scheduleId === s.id); return <div className="schedule-row" id={`schedule-row:${s.id}`} key={s.id}><div className="date-box">{formatScheduleDate(s.startAt, s.timezone)}</div><div className="schedule-row-detail"><strong>订单 {s.orderNo || "订单编号缺失"}</strong><span>{formatScheduleDateTime(s.startAt, s.timezone)}</span><span className="schedule-row-status">排期 <StatusBadge status={s.status} />{task && <> · 发布任务 <StatusBadge status={task.status} label={task.status === "succeeded" ? "已发布" : undefined} /></>}</span><div className="schedule-row-links"><button type="button" className="link-button" onClick={() => onNavigate("orders", `order:${s.orderId}`)}>查看订单</button>{task && <button type="button" className="link-button" onClick={() => onNavigate("publishes", `publish-task:${task.id}`)}>查看发布任务</button>}</div></div></div>; })}</div> : loadState === "loaded" ? <Empty title="暂无排期" text="订单审核通过后，可以创建发布排期。" /> : null}
    </section>
  </>;
}
