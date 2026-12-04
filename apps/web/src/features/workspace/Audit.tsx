import "./styles.css";
import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { getAuditLogs } from "../../lib/api";
import type { AuditLog } from "../../lib/api";
import Empty from "../../shared/feedback/EmptyState";
import PanelTitle from "../../shared/ui/PanelTitle";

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

export default Audit;
