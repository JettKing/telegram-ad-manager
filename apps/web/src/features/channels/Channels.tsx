import "./styles.css";
import { useState } from "react";
import { ChevronRight } from "lucide-react";
import type { Channel } from "../../lib/api";
import { bindChannel, recheckChannel, unbindChannel } from "../../lib/api";
import { useConfirmDialog } from "../../shared/feedback/ConfirmDialog";
import Empty from "../../shared/feedback/EmptyState";
import ResourceLoadFeedback from "../../shared/feedback/ResourceLoadFeedback";
import PanelTitle from "../../shared/ui/PanelTitle";
import StatusBadge from "../../shared/ui/StatusChip";
import TableField from "../../shared/ui/TableField";

type SetupLoadStatus = "loading" | "loaded" | "error";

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

function ChannelTable({ channels, busy, onRecheck, onUnbind, onRebind }: { channels: Channel[]; busy: string | null; onRecheck: (channel: Channel) => void; onUnbind: (channel: Channel) => void; onRebind: (channel: Channel) => void }) {
  return <div className="data-table channel-table" role="table" aria-label="已绑定频道"><div className="table-head" role="row">{["频道", "状态", "发布", "权限", "操作"].map((label) => <span role="columnheader" key={label}>{label}</span>)}</div>{channels.map((channel) => <div className="table-row" role="row" key={channel.id}><TableField label="频道" className="table-row-title"><strong>{channel.title || channel.username || channel.telegram_chat_id}</strong></TableField><TableField label="状态"><StatusBadge status={channel.status} /></TableField><TableField label="发布">{channel.can_post ? "可发布" : "无权限"}</TableField><TableField label="权限">{[channel.can_post && "发布", channel.can_pin && "置顶", channel.can_delete && "删除"].filter(Boolean).join(" · ") || "待检查"}</TableField><TableField label="操作" className="table-actions"><div className="button-row">{channel.status === "unbound" ? <button className="secondary-button small" onClick={() => onRebind(channel)} disabled={busy !== null}>重新绑定</button> : <><button className="secondary-button small" onClick={() => onRecheck(channel)} disabled={busy !== null}>{busy === `recheck:${channel.id}` ? "检查中…" : "重新检查"}</button><button className="secondary-button small" onClick={() => onUnbind(channel)} disabled={busy !== null || channel.status === "unbound"}>{busy === `unbind:${channel.id}` ? "解绑中…" : "解绑"}</button></>}</div></TableField></div>)}</div>;
}

export default Channels;
