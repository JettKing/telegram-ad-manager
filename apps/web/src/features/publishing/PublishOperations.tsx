import "./styles.css";
import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Activity, RefreshCw } from "lucide-react";
import { acknowledgeExpirationFailure, cancelPublishTask, getExpirationFailures, getOperationsSummary, retryExpirationFailure, retryPublishTask } from "../../lib/api";
import type { ExpirationFailure, OperationsSummary, Order, PublishTask, Schedule } from "../../lib/api";
import { useConfirmDialog } from "../../shared/feedback/ConfirmDialog";
import BulkActionBar from "../../shared/ui/BulkActionBar";
import StatusBadge from "../../shared/ui/StatusChip";

function PanelTitle({ title, kicker, action }: { title: string; kicker: string; action?: ReactNode }) { return <div className="panel-heading"><div><div className="panel-kicker">{kicker}</div><h2>{title}</h2></div>{action}</div>; }
function Runtime({ label, value, good }: { label: string; value: string; good?: boolean }) { return <div className="runtime-row"><span>{label}</span><StatusBadge label={value} tone={good ? "success" : "neutral"} /></div>; }
function Empty({ title, text }: { title: string; text: string }) { return <div className="empty-state"><div className="empty-icon"><Activity size={20} /></div><h3>{title}</h3><p>{text}</p></div>; }
const retryableStatuses = ["failed", "uncertain", "dead_letter", "cancelled"];
type LoadStatus = "loading" | "loaded" | "error";
const taskDate = (value?: string | null) => value && !Number.isNaN(new Date(value).getTime()) ? new Date(value).toLocaleString("zh-CN") : "—";
const errorText = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;

export default function PublishOperations({ tasks, tasksLoadState, tasksLoadError, orders, schedules, onNavigate, onRefresh, onRefreshData }: { tasks: PublishTask[]; tasksLoadState: LoadStatus; tasksLoadError: string; orders: Order[]; schedules: Schedule[]; onNavigate: (page: "orders" | "schedules", focus?: `order:${string}` | `schedule-row:${string}`) => void; onRefresh: () => Promise<void>; onRefreshData: () => Promise<{ tasksRefreshed: boolean; tasksError?: string; superseded?: boolean }> }) {
  const [summary, setSummary] = useState<OperationsSummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryError, setSummaryError] = useState("");
  const [failures, setFailures] = useState<ExpirationFailure[]>([]);
  const [failuresLoading, setFailuresLoading] = useState(true);
  const [failuresError, setFailuresError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [message, setMessage] = useState("");
  const [messageKind, setMessageKind] = useState<"status" | "alert">("status");
  const { confirm, dialog } = useConfirmDialog();
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setSummaryLoading(true);
    setFailuresLoading(true);
    setSummaryError("");
    setFailuresError("");
    const [summaryResult, failuresResult] = await Promise.allSettled([getOperationsSummary(), getExpirationFailures()]);
    if (summaryResult.status === "fulfilled") setSummary(summaryResult.value);
    else setSummaryError(errorText(summaryResult.reason, "运维摘要读取失败"));
    if (failuresResult.status === "fulfilled") setFailures(failuresResult.value.failures);
    else setFailuresError(errorText(failuresResult.reason, "到期删除失败记录读取失败"));
    setSummaryLoading(false);
    setFailuresLoading(false);
    return {
      summaryRefreshed: summaryResult.status === "fulfilled",
      summaryError: summaryResult.status === "rejected" ? errorText(summaryResult.reason, "运维摘要读取失败") : undefined,
      failuresRefreshed: failuresResult.status === "fulfilled",
      failuresError: failuresResult.status === "rejected" ? errorText(failuresResult.reason, "到期删除失败记录读取失败") : undefined,
    };
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const eligibleIds = new Set(tasks.filter((task) => retryableStatuses.includes(task.status)).map((task) => task.id));
    setSelectedTaskIds((current) => current.filter((id) => eligibleIds.has(id)));
  }, [tasks]);

  const refreshAfterAction = async (successMessage: string) => {
    setMessage(successMessage);
    setMessageKind("status");
    try { await onRefresh(); }
    catch (error) {
      setMessage(`${successMessage}；但任务列表刷新失败：${errorText(error, "请稍后刷新")}`);
      setMessageKind("alert");
    }
    await load();
  };

  const refreshAll = async () => {
    if (refreshingAll || busy !== null) return;
    setRefreshingAll(true);
    setMessage("正在刷新发布任务、运维摘要和到期删除失败记录…");
    setMessageKind("status");
    try {
      const [dataResult, operationsResult] = await Promise.all([onRefreshData(), load()]);
      const refreshErrors: string[] = [];
      if (dataResult.superseded) refreshErrors.push("本次刷新被更新的请求覆盖，请稍后重试");
      else {
        if (!dataResult.tasksRefreshed) refreshErrors.push(`发布任务：${dataResult.tasksError || "读取失败"}`);
      }
      if (!operationsResult.summaryRefreshed) refreshErrors.push(`运维摘要：${operationsResult.summaryError || "读取失败"}`);
      if (!operationsResult.failuresRefreshed) refreshErrors.push(`补偿记录：${operationsResult.failuresError || "读取失败"}`);
      if (refreshErrors.length) {
        setMessage(`刷新未全部完成：${refreshErrors.join("；")}`);
        setMessageKind("alert");
      } else {
        setMessage("发布任务队列、运维摘要和到期删除失败记录已刷新。");
        setMessageKind("status");
      }
    } catch (error) {
      setMessage(`刷新失败：${errorText(error, "请稍后重试。")}`);
      setMessageKind("alert");
    } finally {
      setRefreshingAll(false);
    }
  };

  const act = async (taskId: string, action: "retry" | "cancel") => {
    const task = tasks.find((item) => item.id === taskId);
    if (!task) return;
    if (action === "retry" && task.status === "uncertain" && !(await confirm({
      title: "确认重试不确定发布任务",
      description: `任务 ${task.id}（订单 ${task.orderNo || "订单编号缺失"}，频道 ${task.channelId || "—"}，排期 ${task.scheduleId || "—"}）的 Telegram 发送结果不确定，频道中可能已经存在该广告。请先人工核对频道；仍要重试并承担重复发布风险吗？`,
      confirmLabel: "确认重试",
    }))) return;
    if (action === "cancel" && !(await confirm({
      title: "确认取消发布任务",
      description: `即将取消任务 ${task.id}（订单 ${task.orderNo || "订单编号缺失"}，频道 ${task.channelId || "—"}，排期 ${task.scheduleId || "—"}）。当前状态：${task.status}；已尝试 ${task.attempts ?? 0} 次。取消后任务将不再按当前队列继续发布。`,
      confirmLabel: "确认取消任务",
    }))) return;
    setBusy(`${action}:${taskId}`);
    setMessage(action === "retry" ? `正在提交任务 ${taskId} 重试…` : `正在取消发布任务 ${taskId}…`);
    setMessageKind("status");
    try {
      if (action === "retry") await retryPublishTask(taskId, task.status === "uncertain");
      else await cancelPublishTask(taskId);
      await refreshAfterAction(action === "retry" ? `已提交任务 ${taskId} 重试。` : `已取消发布任务 ${taskId}。`);
    } catch (error) {
      setMessage(errorText(error, action === "retry" ? "任务重试失败" : "任务取消失败"));
      setMessageKind("alert");
    } finally { setBusy(null); }
  };

  const bulkRetry = async () => {
    const selected = tasks.filter((task) => selectedTaskIds.includes(task.id) && retryableStatuses.includes(task.status));
    if (!selected.length) return;
    const uncertainCount = selected.filter((task) => task.status === "uncertain").length;
    if (!(await confirm({
      title: "确认批量重试发布任务",
      description: `将在当前列表中重试 ${selected.length} 个已选任务，其中 ${uncertainCount} 个发送结果不确定。对于不确定任务，Telegram 频道中可能已经存在广告；请先逐项核对频道后再继续，以避免重复发布。`,
      confirmLabel: `重试 ${selected.length} 个任务`,
    }))) return;
    setBusy("bulk-retry");
    setMessage(`正在逐项提交 ${selected.length} 个发布任务重试…`);
    setMessageKind("status");
    try {
      const results = await Promise.allSettled(selected.map((task) => retryPublishTask(task.id, task.status === "uncertain")));
      const failedIds = results.flatMap((result, index) => result.status === "rejected" ? [selected[index].id] : []);
      setSelectedTaskIds(failedIds);
      const succeededCount = selected.length - failedIds.length;
      const summaryMessage = failedIds.length
        ? `批量重试完成：${succeededCount} 项已提交，${failedIds.length} 项失败并仍保留选中，可再次重试。失败任务：${failedIds.join("、")}。`
        : `已提交 ${succeededCount} 个发布任务重试。`;
      setMessage(summaryMessage);
      setMessageKind(failedIds.length ? "alert" : "status");
      if (failedIds.length) {
        const reasons = results.flatMap((result, index) => result.status === "rejected" ? [`${selected[index].id}：${errorText(result.reason, "重试失败")}`] : []);
        setMessage(`${summaryMessage} ${reasons.join("；")}`);
      }
      try { await onRefresh(); }
      catch (error) {
        setMessage((current) => `${current} 列表刷新失败：${errorText(error, "请稍后刷新")}`);
        setMessageKind("alert");
      }
      await load();
    } catch (error) {
      setMessage(errorText(error, "批量重试失败"));
      setMessageKind("alert");
    } finally { setBusy(null); }
  };

  const expirationAct = async (failure: ExpirationFailure, action: "retry" | "ack") => {
    const note = (notes[failure.id] ?? "").trim();
    if (action === "ack") {
      if (note.length < 8) {
        setMessage("人工确认备注至少需要 8 个字符，请说明核对结论或处理依据。");
        setMessageKind("alert");
        return;
      }
      if (!(await confirm({
        title: "确认人工处理到期删除失败",
        description: `将人工确认订单 ${failure.orderNo || "订单编号缺失"} 的到期删除失败记录（频道 ${failure.channelId || "—"}，任务 ${failure.taskId || "—"}，状态 ${failure.status}，已尝试 ${failure.attempts} 次）。请确认已核对删除结果并填写处理依据：${note}`,
        confirmLabel: "确认人工处理",
      }))) return;
    }
    setBusy(`${action}:${failure.id}`);
    setMessage(action === "retry" ? `正在提交到期删除失败记录 ${failure.id} 重试…` : `正在人工确认到期删除失败记录 ${failure.id}…`);
    setMessageKind("status");
    try {
      if (action === "retry") await retryExpirationFailure(failure.id);
      else await acknowledgeExpirationFailure(failure.id, note);
      setMessage(action === "retry" ? `已提交到期删除失败记录 ${failure.id} 重试。` : `已人工确认到期删除失败记录 ${failure.id}。`);
      setMessageKind("status");
      await load();
    } catch (error) {
      setMessage(errorText(error, "到期删除失败操作失败"));
      setMessageKind("alert");
    } finally { setBusy(null); }
  };

  const retryableTasks = tasks.filter((task) => retryableStatuses.includes(task.status));
  const selectedCount = selectedTaskIds.filter((id) => retryableTasks.some((task) => task.id === id)).length;
  const abnormalCount = summary ? (summary.taskCounts.failed ?? 0) + (summary.taskCounts.dead_letter ?? 0) : 0;

  return <>
    <section id="publishes-tasks" className="panel table-panel">
      <PanelTitle title="发布任务运维" kicker="PRODUCTION QUEUE" action={<button type="button" className="secondary-button" aria-label="刷新发布任务、运维摘要与补偿记录" aria-busy={refreshingAll} disabled={refreshingAll || summaryLoading || failuresLoading || busy !== null} onClick={() => void refreshAll()}><RefreshCw size={15} className={refreshingAll ? "spin" : ""} />{refreshingAll ? "刷新中…" : "刷新数据"}</button>} />
      {summaryLoading && !summary && <p className="form-message" role="status">正在读取运维摘要…</p>}
      {summaryError && <div className="error-banner" role="alert">运维摘要读取失败：{summaryError} <button type="button" className="secondary-button small" disabled={summaryLoading} onClick={() => void load()}>{summaryLoading ? "读取中…" : "重试读取"}</button></div>}
      {summary && <div className="runtime-list"><Runtime label="异常任务" value={`${abnormalCount} 个`} good={!abnormalCount} /><Runtime label="不确定任务" value={`${summary.taskCounts.uncertain ?? 0} 个`} good={!(summary.taskCounts.uncertain ?? 0)} /><Runtime label="卡住任务" value={`${summary.staleProcessing ?? 0} 个`} good={!summary.staleProcessing} /><Runtime label="未关闭告警" value={`${summary.openAlerts ?? 0} 个`} good={!summary.openAlerts} /></div>}
      {summary?.latestCron && <p className="form-message">最近 Cron：{summary.latestCron.status === "ok" ? "正常" : summary.latestCron.status === "degraded" ? "有异常任务" : "执行失败"} · {taskDate(summary.latestCron.checkedAt)}</p>}
      {message && <div className={messageKind === "alert" ? "error-banner" : "form-message"} role={messageKind}>{message}</div>}
    </section>

    <section id="publishes-expiration" className="panel table-panel">
      <PanelTitle title="到期删除失败补偿" kicker={failuresLoading && failures.length === 0 ? "读取中…" : failuresError && failures.length === 0 ? "读取失败" : `${failures.length} EXPIRATION FAILURES`} />
      {failuresLoading && failures.length === 0 && <p className="form-message" role="status">正在读取到期删除失败记录…</p>}
      {failuresError && <div className="error-banner" role="alert">到期删除失败记录读取失败：{failuresError} <button type="button" className="secondary-button small" disabled={failuresLoading} onClick={() => void load()}>{failuresLoading ? "读取中…" : "重试读取"}</button></div>}
      {failures.length ? <div className="record-list">{failures.map((failure) => {
        const note = (notes[failure.id] ?? "").trim();
        return <div className="record-row expiration-row" key={failure.id}><div><strong>订单 {failure.orderNo || "订单编号缺失"}</strong><span>{failure.lastError || "到期删除失败"}</span><span>状态：<StatusBadge status={failure.status} /> · 尝试 {failure.attempts} 次 · 下次重试：{taskDate(failure.nextAttemptAt)}</span><small>频道 {failure.channelId || "—"} · 任务 {failure.taskId || "—"} · 首次失败：{taskDate(failure.firstFailedAt)}</small></div><div className="button-row"><input className="review-note" value={notes[failure.id] ?? ""} maxLength={500} onChange={(event) => setNotes({ ...notes, [failure.id]: event.target.value })} placeholder="人工确认备注（至少 8 字，说明核对结论）" aria-label={`订单 ${failure.orderNo || "订单编号缺失"} 的人工确认备注`} /><button className="secondary-button" disabled={busy !== null || !["pending", "retrying"].includes(failure.status)} onClick={() => void expirationAct(failure, "retry")}>{busy === `retry:${failure.id}` ? "重试中…" : "立即重试"}</button><button className="secondary-button" disabled={busy !== null || !["pending", "retrying"].includes(failure.status) || note.length < 8} onClick={() => void expirationAct(failure, "ack")}>{busy === `ack:${failure.id}` ? "确认中…" : "人工确认"}</button></div></div>;
      })}</div> : !failuresLoading && !failuresError && <Empty title="暂无到期删除失败" text="Cron 到期删除失败时，记录会自动出现在这里。" />}
    </section>

    <section className="panel table-panel">
      <PanelTitle title="任务列表" kicker={`${tasks.length} TASKS`} />
      {tasksLoadState === "loading" && !tasks.length && <div className="form-message" role="status">正在加载发布任务…</div>}
      {tasksLoadState === "error" && <div className="error-banner" role="alert">发布任务列表加载失败：{tasksLoadError || "请重试。"} <button type="button" className="secondary-button small" onClick={() => void onRefresh()}>重试</button></div>}
      {tasks.length ? <><BulkActionBar label="全选当前列表中的可重试任务" selectedCount={selectedCount} totalCount={retryableTasks.length} onSelectAll={(selected) => setSelectedTaskIds(selected ? retryableTasks.map((task) => task.id) : [])} actions={[{ label: "批量重试", disabled: busy !== null || selectedCount === 0, onClick: () => void bulkRetry() }]} /><p className="form-message">全选范围：当前列表中状态为失败、不确定、死信或已取消的任务；排队中等不可重试任务不纳入。</p><div className="record-list">{tasks.map((task) => {
        const retryable = retryableStatuses.includes(task.status);
        const actionable = [...retryableStatuses, "queued"].includes(task.status);
        const lastError = task.lastErrorMessage || task.lastErrorCode || "—";
        const order = orders.find((item) => item.id === task.orderId);
        const schedule = schedules.find((item) => item.id === task.scheduleId);
        return <div className="record-row" id={`publish-task:${task.id}`} key={task.id}><label className="bulk-select"><input type="checkbox" disabled={!retryable} checked={selectedTaskIds.includes(task.id)} onChange={() => setSelectedTaskIds((current) => current.includes(task.id) ? current.filter((id) => id !== task.id) : [...current, task.id])} aria-label={`选择可重试任务 ${task.id}`} /></label><div><strong>订单 {task.orderNo || "订单编号缺失"}</strong><span>发布任务 <StatusBadge status={task.status} label={task.status === "succeeded" ? "已发布" : undefined} /> · 尝试 {task.attempts ?? 0}/{task.maxAttempts ?? "—"}</span><span>订单进度 {order ? <StatusBadge status={order.status} /> : "—"} · 排期 {schedule ? <StatusBadge status={schedule.status} /> : task.scheduleId || "—"}</span><small>任务 {task.id}</small><small>可用时间：{taskDate(task.availableAt)} · 最近错误：{lastError}</small></div><div className="button-row"><button type="button" className="secondary-button" onClick={() => onNavigate("orders", `order:${task.orderId}`)}>查看订单</button>{schedule && <button type="button" className="secondary-button" onClick={() => onNavigate("schedules", `schedule-row:${schedule.id}`)}>查看排期</button>}{actionable && retryable && <button className="secondary-button" disabled={busy !== null} onClick={() => void act(task.id, "retry")}>{busy === `retry:${task.id}` ? "处理中…" : "重试"}</button>}{actionable && <button className="secondary-button" disabled={busy !== null} onClick={() => void act(task.id, "cancel")}>{busy === `cancel:${task.id}` ? "处理中…" : "取消"}</button>}</div></div>;
      })}</div></> : tasksLoadState === "loaded" ? <Empty title="暂无发布任务" text="订单排期后，发布任务会出现在这里。" /> : null}
    </section>{dialog}
  </>;
}
