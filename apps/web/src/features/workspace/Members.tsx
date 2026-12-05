import "./styles.css";
import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { getWorkspaceMembers, updateWorkspaceMember } from "../../lib/api";
import type { WorkspaceMember } from "../../lib/api";
import { useConfirmDialog } from "../../shared/feedback/ConfirmDialog";
import Empty from "../../shared/feedback/EmptyState";
import PanelTitle from "../../shared/ui/PanelTitle";

function Members() {
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [message, setMessage] = useState("");
  const [operationError, setOperationError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const { confirm, dialog } = useConfirmDialog();
  const [busy, setBusy] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setLoadError("");
    try { setMembers((await getWorkspaceMembers()).members); }
    catch (error) { setLoadError(error instanceof Error ? error.message : "成员列表读取失败"); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);

  const update = async (member: WorkspaceMember, input: { role?: string; status?: string }) => {
    setBusy(member.userId); setMessage(""); setOperationError(""); setLoadError("");
    try {
      await updateWorkspaceMember(member.userId, input);
      setMessage("成员资料已更新");
      await load();
    } catch (error) { setOperationError(error instanceof Error ? error.message : "成员更新失败"); }
    finally { setBusy(null); }
  };
  const changeMemberStatus = async (member: WorkspaceMember) => {
    const nextStatus = member.status === "active" ? "suspended" : "active";
    if (nextStatus === "suspended" && !(await confirm({ title: "确认暂停成员", description: `暂停成员“${member.displayName}”后将无法继续使用当前工作空间。`, confirmLabel: "确认暂停" }))) return;
    await update(member, { status: nextStatus });
  };

  return <>
    <section className="panel table-panel" aria-busy={loading || busy !== null}>
      <PanelTitle title="工作空间成员" kicker={`${members.length} MEMBERS`} action={<button type="button" className="secondary-button small" onClick={() => void load()} disabled={loading || busy !== null} aria-busy={loading}><RefreshCw size={14} className={loading ? "spin" : ""} />刷新</button>} />
      <p className="form-message">当前版本通过 Telegram 用户 ID 建立成员关系；owner 不能被降级或暂停。暂停成员后将无法继续使用当前工作空间。</p>
      {message && <div className="form-message" role="status" aria-live="polite">{message}</div>}
      {operationError && <div className="error-banner" role="alert">成员更新失败：{operationError}。请检查网络连接后重试。</div>}
      {loadError && <div className="error-banner" role="alert">成员列表读取失败：{loadError} <button type="button" className="secondary-button small" onClick={() => void load()} disabled={loading}>重试</button></div>}
      {loading && !members.length ? <div className="form-message" role="status">正在加载成员…</div> : members.length ? <div className="record-list">{members.map((member) => <div className="record-row" key={member.userId}>
        <div><strong>{member.displayName}</strong><span>{member.username ? `@${member.username.replace(/^@/, "")}` : `Telegram ID：${member.telegramUserId}`}</span><small>加入：{new Date(member.joinedAt).toLocaleString("zh-CN")} · 最近登录：{member.lastSeenAt ? new Date(member.lastSeenAt).toLocaleString("zh-CN") : "暂无记录"}</small></div>
        <div className="button-row"><label className="form-field"><span>成员角色</span><select aria-label={`成员 ${member.displayName} 的角色`} value={member.role} disabled={busy !== null || member.role === "owner"} onChange={(e) => void update(member, { role: e.target.value })}><option value="owner">owner</option><option value="admin">admin</option><option value="manager">manager</option><option value="editor">editor</option><option value="finance">finance</option><option value="viewer">viewer</option></select></label><button type="button" className="secondary-button small" disabled={busy !== null || member.role === "owner"} onClick={() => void changeMemberStatus(member)} aria-label={`${member.status === "active" ? "暂停" : "恢复"}成员：${member.displayName}`}>{member.status === "active" ? "暂停" : "恢复"}</button></div>
      </div>)}</div> : !loadError && <Empty title="暂无成员" text="当前工作空间还没有可管理的成员。" />}
    </section>{dialog}
  </>;
}

export default Members;
