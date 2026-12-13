import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { AlertTriangle, Check, Clock3, Crown, MailPlus, PauseCircle, PlayCircle, RefreshCw, Search, ShieldCheck, UserPlus, Users, X } from "lucide-react";
import { useConfirmDialog } from "./ConfirmDialog";
import {
  acceptMemberInvitation,
  cancelMemberInvitation,
  createMemberInvitation,
  fetchMemberAvatar,
  getIncomingInvitations,
  getMemberInvitations,
  getSubscriptionOverview,
  getWorkspaceMembers,
  selectWorkspace,
  updateWorkspaceMember,
} from "./lib/api";
import type { IncomingWorkspaceInvitation, WorkspaceMember, WorkspaceMemberInvitation } from "./lib/api";

type Role = "owner" | "admin" | "manager" | "editor" | "finance" | "viewer";
type StatusFilter = "all" | "active" | "suspended";
type MemberTab = "members" | "invitations";

const ROLE_ORDER: Role[] = ["owner", "admin", "manager", "editor", "finance", "viewer"];
const INVITABLE_ROLES: Role[] = ["admin", "manager", "editor", "finance", "viewer"];

const ROLE_META: Record<Role, { label: string; description: string; permissions: string[] }> = {
  owner: { label: "工作空间所有者", description: "拥有全部权限，包括成员、财务和工作空间设置。", permissions: ["全部功能"] },
  admin: { label: "管理员", description: "拥有全部业务权限，可管理成员、频道、财务和设置。", permissions: ["全部功能"] },
  manager: { label: "运营人员", description: "管理频道、客户、订单、素材和发布，不能审核财务或管理成员。", permissions: ["频道管理", "客户与订单", "素材与发布"] },
  editor: { label: "内容编辑", description: "维护客户、订单、素材和发布内容，不能管理频道或财务。", permissions: ["订单与内容", "素材", "发布"] },
  finance: { label: "财务人员", description: "查看业务数据，审核付款、退款和财务流水。", permissions: ["付款审核", "退款与对账", "只读业务"] },
  viewer: { label: "只读成员", description: "只能查看业务数据，不能创建或修改任何内容。", permissions: ["只读"] },
};

const STATUS_LABEL: Record<string, string> = { active: "正常", suspended: "暂停" };

function roleMeta(role: string) {
  return ROLE_META[role as Role] ?? { label: role, description: "", permissions: [] };
}

function formatDateTime(value?: string | null) {
  if (!value) return "暂无记录";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "暂无记录";
  return date.toLocaleString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function formatShortDate(value?: string | null) {
  if (!value) return "暂无记录";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "暂无记录";
  return date.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function errorText(reason: unknown) {
  return reason instanceof Error ? reason.message : "请求失败，请稍后重试";
}

function avatarText(displayName: string) {
  return displayName.trim().slice(0, 1).toUpperCase() || "?";
}

function RoleGuide() {
  return (
    <div className="members-guide-list">
      {ROLE_ORDER.map((role) => {
        const meta = ROLE_META[role];
        return (
          <div className="members-guide-item" key={role}>
            <span className={`members-role-dot role-${role}`} aria-hidden="true" />
            <div>
              <strong>{meta.label}</strong>
              <p>{meta.description}</p>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function MembersModal({ title, description, onClose, children, footer }: { title: string; description?: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const panelRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const titleId = useId();

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusTimer = window.setTimeout(() => panelRef.current?.focus(), 0);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  return (
    <div
      className="members-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section ref={panelRef} className="members-modal" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <header className="members-modal-header">
          <div>
            <span className="panel-kicker">TEAM &amp; ACCESS</span>
            <h2 id={titleId}>{title}</h2>
            {description && <p>{description}</p>}
          </div>
          <button type="button" className="icon-button members-modal-close" onClick={onClose} aria-label="关闭弹窗">
            <X size={18} />
          </button>
        </header>
        <div className="members-modal-body">{children}</div>
        {footer && <footer className="members-modal-footer">{footer}</footer>}
      </section>
    </div>
  );
}

function RoleOption({ name, role, selected, disabled, note, onSelect }: { name: string; role: Role; selected: boolean; disabled?: boolean; note?: string; onSelect: (role: Role) => void }) {
  const meta = ROLE_META[role];
  return (
    <label className={`role-option${selected ? " is-selected" : ""}${disabled ? " is-disabled" : ""}`}>
      <input type="radio" name={name} value={role} checked={selected} disabled={disabled} onChange={() => onSelect(role)} />
      <span className="role-option-indicator" aria-hidden="true">{selected && <Check size={13} strokeWidth={3} />}</span>
      <span className="role-option-copy">
        <span className="role-option-title">
          <strong>{meta.label}</strong>
          {note && <small>{note}</small>}
        </span>
        <span className="role-option-description">{meta.description}</span>
        <span className="role-option-tags">{meta.permissions.map((permission) => <em key={permission}>{permission}</em>)}</span>
      </span>
    </label>
  );
}

export default function Members({ role, currentUserId, workspaceName }: { role: string; currentUserId: string; workspaceName: string }) {
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [invitations, setInvitations] = useState<WorkspaceMemberInvitation[]>([]);
  const [incoming, setIncoming] = useState<IncomingWorkspaceInvitation[]>([]);
  const [quotaLimit, setQuotaLimit] = useState<number | null>(null);
  const [quotaKnown, setQuotaKnown] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [inviteLoadError, setInviteLoadError] = useState("");
  const [incomingError, setIncomingError] = useState("");
  const [message, setMessage] = useState("");
  const [operationError, setOperationError] = useState("");
  const [tab, setTab] = useState<MemberTab>("members");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [busyInvitationId, setBusyInvitationId] = useState<string | null>(null);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [avatarUrls, setAvatarUrls] = useState<Record<string, string>>({});

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteTelegramId, setInviteTelegramId] = useState("");
  const [inviteRole, setInviteRole] = useState<Role>("viewer");
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteError, setInviteError] = useState("");
  const [inviteSuccess, setInviteSuccess] = useState<{ telegramUserId: string; role: Role; expiresAt: string } | null>(null);

  const [editingMember, setEditingMember] = useState<WorkspaceMember | null>(null);
  const [selectedRole, setSelectedRole] = useState<Role>("viewer");
  const [roleBusy, setRoleBusy] = useState(false);
  const [roleError, setRoleError] = useState("");

  const { confirm, dialog } = useConfirmDialog();

  const load = async () => {
    setLoading(true);
    setLoadError("");
    setInviteLoadError("");
    setIncomingError("");
    const [memberResult, invitationResult, subscriptionResult, incomingResult] = await Promise.allSettled([
      getWorkspaceMembers(),
      getMemberInvitations(),
      getSubscriptionOverview(),
      getIncomingInvitations(),
    ]);
    if (memberResult.status === "fulfilled") setMembers(memberResult.value.members);
    else setLoadError(errorText(memberResult.reason));
    if (invitationResult.status === "fulfilled") setInvitations(invitationResult.value.invitations);
    else setInviteLoadError(errorText(invitationResult.reason));
    if (incomingResult.status === "fulfilled") setIncoming(incomingResult.value.invitations);
    else setIncomingError(errorText(incomingResult.reason));
    if (subscriptionResult.status === "fulfilled") {
      const entitlement = subscriptionResult.value.entitlements.find((item) => item.entitlement_key === "max_members");
      setQuotaLimit(entitlement?.limit_value ?? null);
      setQuotaKnown(true);
    } else {
      setQuotaLimit(null);
      setQuotaKnown(false);
    }
    setLoading(false);
  };

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const objectUrls: string[] = [];
    void Promise.all(members.map(async (member) => {
      try {
        const blob = await fetchMemberAvatar(member.userId);
        if (!blob || cancelled) return;
        const url = URL.createObjectURL(blob);
        objectUrls.push(url);
        setAvatarUrls((current) => ({ ...current, [member.userId]: url }));
      } catch {
        // A missing Telegram profile photo falls back to the member initial.
      }
    }));
    return () => {
      cancelled = true;
      objectUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [members]);

  const activeCount = members.filter((member) => member.status === "active").length;
  const quotaFull = quotaKnown && quotaLimit !== null && activeCount >= quotaLimit;
  const quotaPercent = quotaKnown && quotaLimit ? Math.min(100, Math.round((activeCount / quotaLimit) * 100)) : 0;

  const filteredMembers = useMemo(() => {
    const term = query.trim().toLowerCase();
    return members.filter((member) => {
      if (statusFilter !== "all" && member.status !== statusFilter) return false;
      if (!term) return true;
      return [member.displayName, member.username ?? "", member.telegramUserId].some((value) => value.toLowerCase().includes(term));
    });
  }, [members, query, statusFilter]);

  const openInvite = () => {
    setInviteOpen(true);
    setInviteTelegramId("");
    setInviteRole("viewer");
    setInviteError("");
    setInviteSuccess(null);
    setOperationError("");
    setMessage("");
  };

  const closeInvite = () => {
    if (inviteBusy) return;
    setInviteOpen(false);
    setInviteError("");
    setInviteSuccess(null);
  };

  const submitInvite = async (event: FormEvent) => {
    event.preventDefault();
    const telegramUserId = inviteTelegramId.trim();
    if (!/^\d{1,20}$/.test(telegramUserId)) {
      setInviteError("请输入有效的 Telegram 数字用户 ID。");
      return;
    }
    if (inviteRole === "admin" && role !== "owner") {
      setInviteError("只有工作空间所有者可以邀请管理员。");
      return;
    }
    setInviteBusy(true);
    setInviteError("");
    try {
      const created = await createMemberInvitation(telegramUserId, inviteRole);
      setInviteSuccess({ telegramUserId, role: inviteRole, expiresAt: created.expiresAt });
      setMessage("邀请已创建，等待对方接受。");
      await load();
    } catch (reason) {
      setInviteError(errorText(reason));
    } finally {
      setInviteBusy(false);
    }
  };

  const openRoleDialog = (member: WorkspaceMember) => {
    setEditingMember(member);
    setSelectedRole((member.role as Role) ?? "viewer");
    setRoleError("");
    setOperationError("");
  };

  const closeRoleDialog = () => {
    if (roleBusy) return;
    setEditingMember(null);
    setRoleError("");
  };

  const saveRole = async () => {
    if (!editingMember) return;
    if (selectedRole === editingMember.role) {
      setEditingMember(null);
      return;
    }
    setRoleBusy(true);
    setRoleError("");
    try {
      await updateWorkspaceMember(editingMember.userId, { role: selectedRole });
      setMessage(`已将「${editingMember.displayName}」的角色调整为${ROLE_META[selectedRole].label}。`);
      setEditingMember(null);
      await load();
    } catch (reason) {
      setRoleError(errorText(reason));
    } finally {
      setRoleBusy(false);
    }
  };

  const toggleMemberStatus = async (member: WorkspaceMember) => {
    const nextStatus = member.status === "active" ? "suspended" : "active";
    if (nextStatus === "suspended") {
      const accepted = await confirm({
        title: `暂停「${member.displayName}」的访问`,
        description: "暂停后对方将无法继续使用这个工作空间，但成员关系和历史记录会保留，之后可以恢复。",
        confirmLabel: "暂停访问",
      });
      if (!accepted) return;
    }
    setBusyMemberId(member.userId);
    setOperationError("");
    setMessage("");
    try {
      await updateWorkspaceMember(member.userId, { status: nextStatus });
      setMessage(nextStatus === "suspended" ? `已暂停「${member.displayName}」的访问。` : `已恢复「${member.displayName}」的访问。`);
      await load();
    } catch (reason) {
      setOperationError(errorText(reason));
    } finally {
      setBusyMemberId(null);
    }
  };

  const revokeInvitation = async (invitation: WorkspaceMemberInvitation) => {
    const accepted = await confirm({
      title: "撤销这条邀请",
      description: `撤销后，Telegram ID ${invitation.telegramUserId} 将无法使用这条邀请加入工作空间。`,
      confirmLabel: "撤销邀请",
    });
    if (!accepted) return;
    setBusyInvitationId(invitation.id);
    setOperationError("");
    setMessage("");
    try {
      await cancelMemberInvitation(invitation.id);
      setMessage("邀请已撤销。");
      await load();
    } catch (reason) {
      setOperationError(errorText(reason));
    } finally {
      setBusyInvitationId(null);
    }
  };

  const acceptIncoming = async (invitation: IncomingWorkspaceInvitation) => {
    setAcceptingId(invitation.id);
    setOperationError("");
    try {
      await acceptMemberInvitation(invitation.id);
      await selectWorkspace(invitation.workspaceId);
      window.location.assign("/");
    } catch (reason) {
      setOperationError(errorText(reason));
    } finally {
      setAcceptingId(null);
    }
  };

  return (
    <div className="members-page">
      {incoming.length > 0 && (
        <section className="members-incoming" aria-label="待接受的工作空间邀请">
          <div className="members-incoming-head">
            <span className="members-incoming-icon"><MailPlus size={19} /></span>
            <div>
              <strong>你有 {incoming.length} 个工作空间邀请</strong>
              <p>接受后会自动切换到对应的工作空间。</p>
            </div>
          </div>
          {incomingError && <div className="error-banner" role="alert">{incomingError}</div>}
          <div className="members-incoming-list">
            {incoming.map((invitation) => (
              <div className="members-incoming-item" key={invitation.id}>
                <div>
                  <strong>{invitation.workspaceName}</strong>
                  <span>{roleMeta(invitation.role).label} · 邀请人 {invitation.invitedByName || "管理员"} · {formatShortDate(invitation.expiresAt)} 前有效</span>
                </div>
                <button type="button" className="primary-button small" onClick={() => void acceptIncoming(invitation)} disabled={acceptingId !== null}>
                  {acceptingId === invitation.id ? "加入中…" : "接受邀请"}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="members-hero">
        <div className="members-hero-copy">
          <span className="members-kicker">TEAM OVERVIEW</span>
          <h2>团队概览</h2>
          <p>管理谁可以进入「{workspaceName}」，以及每个人能做什么。</p>
        </div>
        <div className="members-hero-action">
          <button type="button" className="primary-button members-invite-button" onClick={openInvite}>
            <UserPlus size={17} />
            邀请成员
          </button>
        </div>
        <div className="members-stat-grid">
          <div className="members-stat"><span>全部成员</span><strong>{members.length}</strong></div>
          <div className="members-stat"><span>正常访问</span><strong>{activeCount}</strong></div>
          <div className="members-stat"><span>待接受邀请</span><strong>{invitations.length}</strong></div>
          <div className={`members-stat members-stat-quota${quotaFull ? " is-full" : ""}`}>
            <span>成员额度</span>
            <strong>{quotaKnown ? (quotaLimit === null ? "不限" : `${activeCount}/${quotaLimit}`) : "—"}</strong>
            {quotaKnown && quotaLimit !== null && <div className="members-stat-bar" aria-hidden="true"><span style={{ width: `${quotaPercent}%` }} /></div>}
          </div>
        </div>
        {quotaKnown && (
          <div className={`members-quota${quotaFull ? " is-full" : ""}`}>
            <div className="members-quota-head">
              <span>{quotaLimit === null ? "当前套餐不限制成员数量" : "当前套餐成员额度"}</span>
              {quotaLimit !== null && <strong>{activeCount} / {quotaLimit}</strong>}
            </div>
            {quotaLimit !== null && (
              <>
                <div className="members-quota-track" aria-hidden="true"><span style={{ width: `${quotaPercent}%` }} /></div>
                <p>{quotaFull ? "已达到成员上限，暂停或移除成员后才能继续邀请。" : `还可添加 ${quotaLimit - activeCount} 名成员。`}</p>
              </>
            )}
          </div>
        )}
      </section>

      {message && <div className="members-message" role="status" aria-live="polite"><Check size={16} />{message}</div>}
      {operationError && <div className="error-banner" role="alert">{operationError}</div>}

      <div className="members-tabs" role="tablist" aria-label="成员与邀请">
        <button type="button" role="tab" id="members-tab-members" aria-controls="members-panel-members" aria-selected={tab === "members"} className={tab === "members" ? "is-active" : ""} onClick={() => setTab("members")}>
          成员<span>{members.length}</span>
        </button>
        <button type="button" role="tab" id="members-tab-invitations" aria-controls="members-panel-invitations" aria-selected={tab === "invitations"} className={tab === "invitations" ? "is-active" : ""} onClick={() => setTab("invitations")}>
          待处理邀请<span className={invitations.length > 0 ? "is-attention" : ""}>{invitations.length}</span>
        </button>
      </div>

      {tab === "members" ? (
        <div className="members-layout" id="members-panel-members" role="tabpanel" aria-labelledby="members-tab-members">
          <section className="members-main">
            <div className="members-toolbar">
              <label className="members-search">
                <Search size={16} aria-hidden="true" />
                <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索姓名、用户名或 Telegram ID" aria-label="搜索成员" />
              </label>
              <div className="members-filters" role="group" aria-label="按成员状态筛选">
                {([["all", "全部"], ["active", "正常"], ["suspended", "暂停"]] as const).map(([value, label]) => (
                  <button type="button" key={value} aria-pressed={statusFilter === value} className={statusFilter === value ? "is-active" : ""} onClick={() => setStatusFilter(value)}>
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {loadError && members.length === 0 ? (
              <div className="members-empty" role="alert">
                <AlertTriangle size={22} />
                <strong>成员列表加载失败</strong>
                <p>{loadError}</p>
                <button type="button" className="secondary-button" onClick={() => void load()}><RefreshCw size={15} />重试</button>
              </div>
            ) : loading && members.length === 0 ? (
              <div className="members-skeleton-list" aria-label="正在加载成员">
                {[0, 1, 2].map((item) => <div className="members-skeleton" key={item}><span /><div><i /><i /></div></div>)}
              </div>
            ) : filteredMembers.length === 0 ? (
              <div className="members-empty">
                <Users size={22} />
                <strong>{members.length === 0 ? "还没有成员" : "没有匹配的成员"}</strong>
                <p>{members.length === 0 ? "邀请第一位成员加入这个工作空间。" : "试试更换搜索词或状态筛选。"}</p>
                {members.length === 0 && <button type="button" className="primary-button" onClick={openInvite}><UserPlus size={16} />邀请成员</button>}
              </div>
            ) : (
              <div className="members-list">
                {filteredMembers.map((member) => {
                  const meta = roleMeta(member.role);
                  const isSelf = member.userId === currentUserId;
                  const isOwner = member.role === "owner";
                  const protectedMember = isOwner || isSelf;
                  return (
                    <article className={`member-card${member.status === "suspended" ? " is-suspended" : ""}`} key={member.userId}>
                      <div className="member-card-head">
                        <span className="member-avatar" aria-hidden="true">{avatarUrls[member.userId] ? <img src={avatarUrls[member.userId]} alt="" /> : avatarText(member.displayName)}</span>
                        <div className="member-identity">
                          <div className="member-name-line"><strong>{member.displayName}</strong></div>
                          <div className="member-meta-line">
                            {isOwner && <Crown size={14} className="member-crown" aria-label="工作空间所有者徽标" />}
                            {isSelf && <span className="member-you">你</span>}
                            <span className="member-handle">{member.username ? `@${member.username.replace(/^@/, "")}` : `Telegram ID ${member.telegramUserId}`}</span>
                            <span className={`member-status-pill ${member.status === "active" ? "is-active" : "is-suspended"}`}>
                              <span className="member-status-dot" aria-hidden="true" />
                              {STATUS_LABEL[member.status] ?? member.status}
                            </span>
                          </div>
                        </div>
                      </div>
                      <dl className="member-facts">
                        <div><dt>角色</dt><dd><span className={`member-role-pill role-${member.role}`}>{meta.label}</span></dd></div>
                        <div><dt>加入</dt><dd>{formatShortDate(member.joinedAt)}</dd></div>
                        <div><dt>最近登录</dt><dd>{member.lastSeenAt ? formatShortDate(member.lastSeenAt) : "暂无记录"}</dd></div>
                      </dl>
                      <div className="member-card-actions">
                        <button type="button" className="secondary-button small" onClick={() => openRoleDialog(member)} disabled={protectedMember || busyMemberId !== null}>
                          <ShieldCheck size={15} />
                          调整角色
                        </button>
                        <button type="button" className="secondary-button small" onClick={() => void toggleMemberStatus(member)} disabled={protectedMember || busyMemberId !== null}>
                          {member.status === "active" ? <PauseCircle size={15} /> : <PlayCircle size={15} />}
                          {busyMemberId === member.userId ? "处理中…" : member.status === "active" ? "暂停访问" : "恢复访问"}
                        </button>
                      </div>
                      {isOwner && <p className="member-protected-note"><Crown size={13} />所有者受保护，不能在这里暂停或降级。</p>}
                      {!isOwner && isSelf && <p className="member-protected-note"><ShieldCheck size={13} />这是你当前的账号，不能调整自己的角色或暂停自己。</p>}
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          <aside className="members-aside">
            <section className="members-guide">
              <div className="members-guide-head">
                <span className="members-guide-icon"><ShieldCheck size={18} /></span>
                <div><strong>角色说明</strong><span>按最小权限原则分配角色</span></div>
              </div>
              <RoleGuide />
            </section>
          </aside>
        </div>
      ) : (
        <div className="members-layout" id="members-panel-invitations" role="tabpanel" aria-labelledby="members-tab-invitations">
          <section className="members-main">
            <div className="members-section-head">
              <div><h3>等待对方接受</h3><p>邀请有效期为 7 天。对方打开 Mini App 后，会在「团队与权限」看到邀请。</p></div>
              <button type="button" className="secondary-button small" onClick={() => void load()} disabled={loading}><RefreshCw size={14} className={loading ? "spin" : ""} />刷新</button>
            </div>
            {inviteLoadError ? (
              <div className="members-empty" role="alert"><AlertTriangle size={22} /><strong>邀请列表加载失败</strong><p>{inviteLoadError}</p><button type="button" className="secondary-button" onClick={() => void load()}>重试</button></div>
            ) : invitations.length === 0 ? (
              <div className="members-empty">
                <Clock3 size={22} />
                <strong>没有待处理的邀请</strong>
                <p>邀请成员后，这里会显示等待对方接受的邀请。</p>
                <button type="button" className="primary-button" onClick={openInvite}><UserPlus size={16} />邀请成员</button>
              </div>
            ) : (
              <div className="members-invitation-list">
                {invitations.map((invitation) => (
                  <article className="members-invitation-card" key={invitation.id}>
                    <div className="members-invitation-head">
                      <span className="member-avatar is-invitation" aria-hidden="true"><MailPlus size={17} /></span>
                      <div className="member-identity">
                        <div className="member-name-line"><strong>Telegram ID {invitation.telegramUserId}</strong><span className="member-status-pill is-pending">等待接受</span></div>
                        <span className="member-handle">{roleMeta(invitation.role).label} · 邀请人 {invitation.invitedByName || "管理员"}</span>
                      </div>
                    </div>
                    <dl className="member-facts">
                      <div><dt>创建</dt><dd>{formatShortDate(invitation.createdAt)}</dd></div>
                      <div><dt>有效期至</dt><dd>{formatShortDate(invitation.expiresAt)}</dd></div>
                    </dl>
                    <div className="member-card-actions">
                      <button type="button" className="secondary-button small" onClick={() => void revokeInvitation(invitation)} disabled={busyInvitationId !== null}>
                        <X size={15} />
                        {busyInvitationId === invitation.id ? "撤销中…" : "撤销邀请"}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
          <aside className="members-aside">
            <section className="members-guide">
              <div className="members-guide-head">
                <span className="members-guide-icon"><Clock3 size={18} /></span>
                <div><strong>邀请流程</strong><span>对方需要主动接受</span></div>
              </div>
              <ol className="members-steps">
                <li><span>1</span><div><strong>发送邀请</strong><p>输入对方的 Telegram 数字用户 ID，选择角色。</p></div></li>
                <li><span>2</span><div><strong>对方打开 Mini App</strong><p>对方从 Bot 打开工作台，在「团队与权限」看到邀请。</p></div></li>
                <li><span>3</span><div><strong>接受并切换</strong><p>接受后会自动加入并切换到对应工作空间。</p></div></li>
              </ol>
            </section>
          </aside>
        </div>
      )}

      <details className="members-guide-mobile">
        <summary><ShieldCheck size={16} />查看角色权限说明</summary>
        <RoleGuide />
      </details>

      {inviteOpen && (
        <MembersModal title="邀请成员" description={`邀请对方加入「${workspaceName}」。`} onClose={closeInvite}>
          {inviteSuccess ? (
            <div className="members-invite-success">
              <span className="members-success-icon"><Check size={22} /></span>
              <h3>邀请已创建</h3>
              <p>Telegram ID {inviteSuccess.telegramUserId} 将以「{ROLE_META[inviteSuccess.role].label}」身份加入。</p>
              <div className="members-success-meta"><span>有效期至</span><strong>{formatDateTime(inviteSuccess.expiresAt)}</strong></div>
              <p className="members-modal-note">请把这条邀请信息发给对方，并让对方从 @TGAdOpsBot 打开 Mini App，在「团队与权限」中接受。</p>
              <div className="members-modal-actions">
                <button type="button" className="secondary-button" onClick={() => { setInviteSuccess(null); setInviteTelegramId(""); setInviteRole("viewer"); }}>继续邀请</button>
                <button type="button" className="primary-button" onClick={closeInvite}>完成</button>
              </div>
            </div>
          ) : (
            <form className="members-form" onSubmit={submitInvite}>
              <label className="members-field">
                <span>Telegram 用户 ID</span>
                <input value={inviteTelegramId} onChange={(event) => setInviteTelegramId(event.target.value)} inputMode="numeric" autoComplete="off" placeholder="例如 123456789" autoFocus />
              </label>
              <p className="members-field-hint">让对方在 Telegram 中打开 @userinfobot，即可看到自己的数字 ID。</p>
              <fieldset className="members-fieldset">
                <legend>成员角色</legend>
                <div className="role-options">
                  {INVITABLE_ROLES.map((option) => (
                    <RoleOption key={option} name="invite-role" role={option} selected={inviteRole === option} disabled={option === "admin" && role !== "owner"} note={option === "admin" && role !== "owner" ? "仅所有者" : undefined} onSelect={setInviteRole} />
                  ))}
                </div>
              </fieldset>
              {quotaFull && <div className="members-notice is-warning"><AlertTriangle size={15} />当前套餐的成员额度已满，提交后可能无法创建邀请。</div>}
              {inviteError && <div className="error-banner" role="alert">{inviteError}</div>}
              <div className="members-modal-actions">
                <button type="button" className="secondary-button" onClick={closeInvite} disabled={inviteBusy}>取消</button>
                <button type="submit" className="primary-button" disabled={inviteBusy || !inviteTelegramId.trim()}>{inviteBusy ? "发送中…" : "发送邀请"}</button>
              </div>
            </form>
          )}
        </MembersModal>
      )}

      {editingMember && (
        <MembersModal
          title="调整成员角色"
          description={`为「${editingMember.displayName}」选择新的角色。保存后立即生效。`}
          onClose={closeRoleDialog}
          footer={
            <>
              <button type="button" className="secondary-button" onClick={closeRoleDialog} disabled={roleBusy}>取消</button>
              <button type="button" className="primary-button" onClick={() => void saveRole()} disabled={roleBusy || selectedRole === editingMember.role}>{roleBusy ? "保存中…" : "保存角色"}</button>
            </>
          }
        >
          <div className="role-options">
            {INVITABLE_ROLES.map((option) => (
              <RoleOption key={option} name="edit-role" role={option} selected={selectedRole === option} disabled={option === "admin" && role !== "owner"} note={option === "admin" && role !== "owner" ? "仅所有者" : undefined} onSelect={setSelectedRole} />
            ))}
          </div>
          {roleError && <div className="error-banner" role="alert">{roleError}</div>}
        </MembersModal>
      )}

      {dialog}
    </div>
  );
}
