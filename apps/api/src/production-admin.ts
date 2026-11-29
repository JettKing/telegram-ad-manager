import type { D1Like } from "@tg-ad-manager/telegram";
import { BusinessValidationError } from "./business.js";
import type { Role } from "./identity.js";

const roles = new Set<Role>(["owner", "admin", "manager", "editor", "finance", "viewer"]);
const statuses = new Set(["active", "suspended"]);
async function all<T>(db: D1Like, query: string, ...values: unknown[]): Promise<T[]> { const prepared = db.prepare(query).bind(...values); return prepared.all ? (await prepared.all<T>()).results : []; }
type Scope = { tenantId: string; workspaceId: string };
export type WorkspaceMember = { userId: string; telegramUserId: string; username?: string; displayName: string; role: Role; status: string; joinedAt: string; lastSeenAt?: string };
export type WorkspaceMemberInvitation = { id: string; tenantId: string; workspaceId: string; telegramUserId: string; role: Role; status: string; invitedByUserId: string; expiresAt: string; createdAt: string };
export type AuditLog = { id: string; actorUserId?: string; actorDisplayName?: string; action: string; entityType: string; entityId: string; beforeSummary?: string; afterSummary?: string; source: string; result: string; createdAt: string };

export async function writeProductionAudit(db: D1Like, input: { tenantId: string; workspaceId: string; actorUserId?: string; action: string; entityType: string; entityId: string; before?: Record<string, unknown>; after?: Record<string, unknown>; source?: string; result?: string; createdAt: string }): Promise<void> {
  await db.prepare("INSERT INTO audit_logs (id, tenant_id, workspace_id, actor_user_id, actor_type, action, object_type, object_id, before_summary, after_summary, source, result, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), input.tenantId, input.workspaceId, input.actorUserId ?? null, input.actorUserId ? "user" : "system", input.action, input.entityType, input.entityId, input.before ? JSON.stringify(input.before) : null, input.after ? JSON.stringify(input.after) : null, input.source ?? "admin", input.result ?? "success", input.createdAt).run();
}

export class ProductionAdminRepository {
  constructor(private readonly db: D1Like) {}

  async listMembers(scope: Scope): Promise<WorkspaceMember[]> {
    return all<WorkspaceMember>(this.db, `SELECT u.id AS userId, u.telegram_user_id AS telegramUserId, u.telegram_username AS username, u.display_name AS displayName, wm.role, wm.status, wm.created_at AS joinedAt, (SELECT MAX(last_seen_at) FROM user_sessions us WHERE us.user_id = u.id AND us.tenant_id = wm.tenant_id) AS lastSeenAt FROM workspace_members wm JOIN users u ON u.id = wm.user_id WHERE wm.tenant_id = ? AND wm.workspace_id = ? ORDER BY wm.created_at ASC`, scope.tenantId, scope.workspaceId);
  }

  async createMemberInvitation(scope: Scope, actorUserId: string, actorRole: Role, telegramUserId: string, role: Role, maxMembers: number | null, now: string): Promise<{ invitationId: string; status: "pending"; expiresAt: string }> {
    if (!/^\d{1,20}$/.test(telegramUserId)) throw new BusinessValidationError("INVALID_TELEGRAM_USER_ID", "Telegram 用户 ID 格式不正确");
    if (!roles.has(role) || role === "owner") throw new BusinessValidationError("INVALID_MEMBER_ROLE", "邀请成员不能被授予 owner 角色");
    if (role === "admin" && actorRole !== "owner" && actorRole !== "admin") throw new BusinessValidationError("MEMBER_ROLE_GRANT_FORBIDDEN", "当前角色不能邀请管理员");
    if (actorRole !== "owner" && role === "admin") throw new BusinessValidationError("MEMBER_ROLE_GRANT_FORBIDDEN", "只有 workspace owner 可以邀请管理员");
    if (maxMembers !== null && (!Number.isSafeInteger(maxMembers) || maxMembers < 0)) throw new BusinessValidationError("INVALID_RESOURCE_LIMIT", "成员权益上限无效");
    const alreadyMember = await this.db.prepare(`SELECT wm.status FROM workspace_members wm JOIN users u ON u.id = wm.user_id
      WHERE wm.tenant_id = ? AND wm.workspace_id = ? AND u.telegram_user_id = ? LIMIT 1`).bind(scope.tenantId, scope.workspaceId, telegramUserId).first<{ status: string }>();
    if (alreadyMember) throw new BusinessValidationError("MEMBER_ALREADY_EXISTS", "此 Telegram 用户已是该工作空间成员");
    const invitationId = crypto.randomUUID();
    const expiresAt = new Date(Date.parse(now) + 7 * 24 * 60 * 60 * 1000).toISOString();
    if (!this.db.batch) throw new Error("D1_BATCH_NOT_SUPPORTED");
    const results = await this.db.batch([
      this.db.prepare("UPDATE workspace_member_invitations SET status = 'expired', updated_at = ? WHERE tenant_id = ? AND workspace_id = ? AND invited_telegram_user_id = ? AND status = 'pending' AND expires_at <= ?")
        .bind(now, scope.tenantId, scope.workspaceId, telegramUserId, now),
      this.db.prepare(`INSERT INTO workspace_member_invitations (id, tenant_id, workspace_id, invited_telegram_user_id, role, status, invited_by_user_id, expires_at, created_at, updated_at)
        SELECT ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ? WHERE (? IS NULL OR
          (SELECT COUNT(*) FROM workspace_members WHERE tenant_id = ? AND workspace_id = ? AND status = 'active') +
          (SELECT COUNT(*) FROM workspace_member_invitations WHERE tenant_id = ? AND workspace_id = ? AND status = 'pending' AND expires_at > ?) < ?)
          AND NOT EXISTS (SELECT 1 FROM workspace_members wm JOIN users u ON u.id = wm.user_id WHERE wm.tenant_id = ? AND wm.workspace_id = ? AND u.telegram_user_id = ? AND wm.status = 'active')`)
        .bind(invitationId, scope.tenantId, scope.workspaceId, telegramUserId, role, actorUserId, expiresAt, now, now, maxMembers, scope.tenantId, scope.workspaceId, scope.tenantId, scope.workspaceId, now, maxMembers, scope.tenantId, scope.workspaceId, telegramUserId),
      this.db.prepare(`INSERT INTO audit_logs (id, tenant_id, workspace_id, actor_user_id, actor_type, action, object_type, object_id, before_summary, after_summary, source, result, created_at)
        SELECT ?, ?, ?, ?, 'user', 'member.invitation_created', 'workspace_member_invitation', ?, NULL, ?, 'admin', 'success', ?
        WHERE EXISTS (SELECT 1 FROM workspace_member_invitations WHERE id = ? AND status = 'pending')`)
        .bind(crypto.randomUUID(), scope.tenantId, scope.workspaceId, actorUserId, invitationId, JSON.stringify({ telegramUserId, role, expiresAt }), now, invitationId),
    ]);
    if ((results[1]?.meta?.changes ?? 0) !== 1) {
      const counts = await this.db.prepare(`SELECT
        (SELECT COUNT(*) FROM workspace_members WHERE tenant_id = ? AND workspace_id = ? AND status = 'active') +
        (SELECT COUNT(*) FROM workspace_member_invitations WHERE tenant_id = ? AND workspace_id = ? AND status = 'pending' AND expires_at > ?) AS reserved`).bind(scope.tenantId, scope.workspaceId, scope.tenantId, scope.workspaceId, now).first<{ reserved: number }>();
      if (maxMembers !== null && (counts?.reserved ?? 0) >= maxMembers) throw new BusinessValidationError("ENTITLEMENT_LIMIT_REACHED", "已达到 max_members 的订阅额度");
      throw new BusinessValidationError("MEMBER_INVITATION_ALREADY_PENDING", "此 Telegram 用户已有待处理邀请");
    }
    return { invitationId, status: "pending", expiresAt };
  }

  async listMemberInvitations(scope: Scope, now: string): Promise<WorkspaceMemberInvitation[]> {
    return all<WorkspaceMemberInvitation>(this.db, `SELECT id, tenant_id AS tenantId, workspace_id AS workspaceId, invited_telegram_user_id AS telegramUserId, role, status, invited_by_user_id AS invitedByUserId, expires_at AS expiresAt, created_at AS createdAt
      FROM workspace_member_invitations WHERE tenant_id = ? AND workspace_id = ? AND status = 'pending' AND expires_at > ? ORDER BY created_at DESC`, scope.tenantId, scope.workspaceId, now);
  }

  async invitationTarget(invitationId: string, telegramUserId: string): Promise<Scope | null> {
    return this.db.prepare("SELECT tenant_id AS tenantId, workspace_id AS workspaceId FROM workspace_member_invitations WHERE id = ? AND invited_telegram_user_id = ? AND status = 'pending'").bind(invitationId, telegramUserId).first<Scope>();
  }

  async acceptMemberInvitation(invitationId: string, telegramUserId: string, userId: string, maxMembers: number | null, now: string): Promise<{ accepted: true; workspaceId: string; tenantId: string }> {
    const invitation = await this.db.prepare(`SELECT id, tenant_id, workspace_id, invited_telegram_user_id, role, status, expires_at
      FROM workspace_member_invitations WHERE id = ? AND invited_telegram_user_id = ? LIMIT 1`).bind(invitationId, telegramUserId).first<{ id: string; tenant_id: string; workspace_id: string; invited_telegram_user_id: string; role: Role; status: string; expires_at: string }>();
    if (!invitation) throw new BusinessValidationError("MEMBER_INVITATION_NOT_FOUND", "成员邀请不存在或不属于当前 Telegram 用户");
    if (invitation.status !== "pending") throw new BusinessValidationError("MEMBER_INVITATION_NOT_PENDING", "成员邀请已处理");
    if (invitation.expires_at <= now) {
      await this.db.prepare("UPDATE workspace_member_invitations SET status = 'expired', updated_at = ? WHERE id = ? AND status = 'pending'").bind(now, invitationId).run();
      throw new BusinessValidationError("MEMBER_INVITATION_EXPIRED", "成员邀请已过期");
    }
    if (!this.db.batch) throw new Error("D1_BATCH_NOT_SUPPORTED");
    const canJoin = `(? IS NULL OR (SELECT COUNT(*) FROM workspace_members WHERE tenant_id = ? AND workspace_id = ? AND status = 'active') < ?)`;
    const invitationStillValid = "EXISTS (SELECT 1 FROM workspace_member_invitations WHERE id = ? AND status = 'pending' AND expires_at > ?)";
    const results = await this.db.batch([
      this.db.prepare(`INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at, updated_at)
        SELECT ?, ?, ?, 'active', ?, ? WHERE ${invitationStillValid} AND ${canJoin}
        ON CONFLICT (tenant_id, user_id) DO UPDATE SET status = 'active', updated_at = excluded.updated_at`)
        .bind(invitation.tenant_id, userId, invitation.role, now, now, invitationId, now, maxMembers, invitation.tenant_id, invitation.workspace_id, maxMembers),
      this.db.prepare(`UPDATE workspace_members SET role = ?, status = 'active', updated_at = ? WHERE tenant_id = ? AND workspace_id = ? AND user_id = ? AND status <> 'active'
        AND ${invitationStillValid} AND ${canJoin}`)
        .bind(invitation.role, now, invitation.tenant_id, invitation.workspace_id, userId, invitationId, now, maxMembers, invitation.tenant_id, invitation.workspace_id, maxMembers),
      this.db.prepare(`INSERT INTO workspace_members (workspace_id, tenant_id, user_id, role, status, created_at, updated_at)
        SELECT ?, ?, ?, ?, 'active', ?, ? WHERE ${invitationStillValid} AND ${canJoin}
          AND NOT EXISTS (SELECT 1 FROM workspace_members WHERE tenant_id = ? AND workspace_id = ? AND user_id = ?)`)
        .bind(invitation.workspace_id, invitation.tenant_id, userId, invitation.role, now, now, invitationId, now, maxMembers, invitation.tenant_id, invitation.workspace_id, maxMembers, invitation.tenant_id, invitation.workspace_id, userId),
      this.db.prepare(`UPDATE workspace_member_invitations SET status = 'accepted', accepted_by_user_id = ?, updated_at = ? WHERE id = ? AND status = 'pending' AND expires_at > ?
        AND EXISTS (SELECT 1 FROM tenant_members WHERE tenant_id = ? AND user_id = ? AND status = 'active')
        AND EXISTS (SELECT 1 FROM workspace_members WHERE tenant_id = ? AND workspace_id = ? AND user_id = ? AND status = 'active')`)
        .bind(userId, now, invitationId, now, invitation.tenant_id, userId, invitation.tenant_id, invitation.workspace_id, userId),
      this.db.prepare(`INSERT INTO audit_logs (id, tenant_id, workspace_id, actor_user_id, actor_type, action, object_type, object_id, before_summary, after_summary, source, result, created_at)
        SELECT ?, ?, ?, ?, 'user', 'member.invitation_accepted', 'workspace_member_invitation', ?, ?, ?, 'workspace_invite', 'success', ?
        WHERE EXISTS (SELECT 1 FROM workspace_member_invitations WHERE id = ? AND status = 'accepted' AND accepted_by_user_id = ?)`)
        .bind(crypto.randomUUID(), invitation.tenant_id, invitation.workspace_id, userId, invitationId, JSON.stringify({ status: "pending" }), JSON.stringify({ status: "accepted", role: invitation.role, userId }), now, invitationId, userId),
    ]);
    if ((results[3]?.meta?.changes ?? 0) !== 1) {
      if ((results[0]?.meta?.changes ?? 0) === 0 && maxMembers !== null) throw new BusinessValidationError("ENTITLEMENT_LIMIT_REACHED", "已达到 max_members 的订阅额度");
      throw new BusinessValidationError("MEMBER_INVITATION_ACCEPT_CONFLICT", "成员邀请无法完成，请刷新后重试");
    }
    return { accepted: true, workspaceId: invitation.workspace_id, tenantId: invitation.tenant_id };
  }

  async updateMember(scope: Scope, actorUserId: string, actorRole: Role, userId: string, role: Role | undefined, status: "active" | "suspended" | undefined, now: string, maxMembers?: number | null): Promise<{ updated: boolean; before: { role: Role; status: string }; after: { role: Role; status: string } }> {
    if (userId === actorUserId && status === "suspended") throw new BusinessValidationError("SELF_SUSPENSION_FORBIDDEN", "不能暂停当前登录成员");
    if (role !== undefined && !roles.has(role)) throw new BusinessValidationError("INVALID_MEMBER_ROLE", "成员角色不合法");
    if (status !== undefined && !statuses.has(status)) throw new BusinessValidationError("INVALID_MEMBER_STATUS", "成员状态不合法");
    const current = await this.db.prepare("SELECT role, status FROM workspace_members WHERE tenant_id = ? AND workspace_id = ? AND user_id = ? LIMIT 1").bind(scope.tenantId, scope.workspaceId, userId).first<{ role: Role; status: string }>();
    if (!current) throw new BusinessValidationError("MEMBER_NOT_FOUND", "成员不存在或不属于当前工作空间");
    if (status === "active" && current.status !== "active" && maxMembers !== undefined && maxMembers !== null) {
      const usage = await this.db.prepare("SELECT COUNT(*) AS used FROM workspace_members WHERE tenant_id = ? AND workspace_id = ? AND status = 'active'").bind(scope.tenantId, scope.workspaceId).first<{ used: number }>();
      if ((usage?.used ?? 0) >= maxMembers) throw new BusinessValidationError("ENTITLEMENT_LIMIT_REACHED", "已达到 max_members 的订阅额度");
    }
    if (current.role === "owner" && role !== undefined && role !== "owner") throw new BusinessValidationError("OWNER_ROLE_PROTECTED", "不能直接降级工作空间 owner");
    if (role === "owner" && current.role !== "owner" && actorRole !== "owner") throw new BusinessValidationError("OWNER_GRANT_FORBIDDEN", "只有当前工作空间 owner 可以授予 owner 角色");

    if (current.role === "owner" && current.status === "active" && status === "suspended") {
      const anotherActiveOwner = await this.db.prepare("SELECT user_id FROM workspace_members WHERE tenant_id = ? AND workspace_id = ? AND role = 'owner' AND status = 'active' AND user_id <> ? LIMIT 1").bind(scope.tenantId, scope.workspaceId, userId).first<{ user_id: string }>();
      if (!anotherActiveOwner) throw new BusinessValidationError("LAST_ACTIVE_OWNER_REQUIRED", "不能暂停工作空间最后一位有效 owner");
    }

    const updateMember = this.db.prepare(`UPDATE workspace_members SET role = COALESCE(?, role), status = COALESCE(?, status), updated_at = ?
      WHERE tenant_id = ? AND workspace_id = ? AND user_id = ?
        AND (COALESCE(?, status) <> 'suspended' OR role <> 'owner' OR EXISTS (
          SELECT 1 FROM workspace_members other WHERE other.tenant_id = workspace_members.tenant_id AND other.workspace_id = workspace_members.workspace_id
            AND other.role = 'owner' AND other.status = 'active' AND other.user_id <> workspace_members.user_id))
        AND (COALESCE(?, '') <> 'owner' OR role = 'owner' OR EXISTS (
          SELECT 1 FROM workspace_members actor WHERE actor.tenant_id = workspace_members.tenant_id AND actor.workspace_id = workspace_members.workspace_id
            AND actor.user_id = ? AND actor.role = 'owner' AND actor.status = 'active'))
        AND (COALESCE(?, status) <> 'active' OR status = 'active' OR ? IS NULL OR
          (SELECT COUNT(*) FROM workspace_members active_member WHERE active_member.tenant_id = workspace_members.tenant_id AND active_member.workspace_id = workspace_members.workspace_id AND active_member.status = 'active') < ?)`)
      .bind(role ?? null, status ?? null, now, scope.tenantId, scope.workspaceId, userId, status ?? null, role ?? null, actorUserId, status ?? null, maxMembers ?? null, maxMembers ?? null);
    let result: { meta?: { changes?: number } };
    if (status === "suspended") {
      if (!this.db.batch) throw new Error("D1_BATCH_NOT_SUPPORTED");
      const revokeSessions = this.db.prepare(`UPDATE user_sessions SET revoked_at = ?, last_seen_at = ?
        WHERE tenant_id = ? AND user_id = ? AND revoked_at IS NULL
          AND EXISTS (SELECT 1 FROM workspace_members wm WHERE wm.tenant_id = ? AND wm.workspace_id = ? AND wm.user_id = ? AND wm.status = 'suspended')`)
        .bind(now, now, scope.tenantId, userId, scope.tenantId, scope.workspaceId, userId);
      const results = await this.db.batch([updateMember, revokeSessions]);
      result = results[0] ?? { meta: { changes: 0 } };
    } else {
      result = await updateMember.run();
    }
    if ((result.meta?.changes ?? 0) === 0) {
      if (status === "active" && current.status !== "active" && maxMembers !== undefined && maxMembers !== null) throw new BusinessValidationError("ENTITLEMENT_LIMIT_REACHED", "已达到 max_members 的订阅额度");
      if (role === "owner" && current.role !== "owner") {
        const actorOwner = await this.db.prepare("SELECT user_id FROM workspace_members WHERE tenant_id = ? AND workspace_id = ? AND user_id = ? AND role = 'owner' AND status = 'active' LIMIT 1").bind(scope.tenantId, scope.workspaceId, actorUserId).first<{ user_id: string }>();
        if (!actorOwner) throw new BusinessValidationError("OWNER_GRANT_FORBIDDEN", "只有当前工作空间有效 owner 可以授予 owner 角色");
      }
      throw new BusinessValidationError("LAST_ACTIVE_OWNER_REQUIRED", "不能暂停工作空间最后一位有效 owner");
    }
    const after = { role: role ?? current.role, status: status ?? current.status };
    return { updated: true, before: current, after };
  }

  async removeMember(scope: Scope, userId: string, now: string): Promise<{ removed: boolean; before: { role: Role; status: string } }> {
    const current = await this.db.prepare("SELECT role, status FROM workspace_members WHERE tenant_id = ? AND workspace_id = ? AND user_id = ? LIMIT 1").bind(scope.tenantId, scope.workspaceId, userId).first<{ role: Role; status: string }>();
    if (!current) throw new BusinessValidationError("MEMBER_NOT_FOUND", "成员不存在或不属于当前工作空间");
    if (current.role === "owner") throw new BusinessValidationError("OWNER_MEMBER_PROTECTED", "不能移除工作空间 owner");
    if (!this.db.batch) throw new Error("D1_BATCH_NOT_SUPPORTED");
    const results = await this.db.batch([
      this.db.prepare("UPDATE workspace_members SET status = 'suspended', updated_at = ? WHERE tenant_id = ? AND workspace_id = ? AND user_id = ? AND status <> 'suspended' AND role <> 'owner'").bind(now, scope.tenantId, scope.workspaceId, userId),
      this.db.prepare(`UPDATE user_sessions SET revoked_at = ?, last_seen_at = ?
        WHERE tenant_id = ? AND user_id = ? AND revoked_at IS NULL
          AND EXISTS (SELECT 1 FROM workspace_members wm WHERE wm.tenant_id = ? AND wm.workspace_id = ? AND wm.user_id = ? AND wm.status = 'suspended')`)
        .bind(now, now, scope.tenantId, userId, scope.tenantId, scope.workspaceId, userId),
    ]);
    const result = results[0] ?? { meta: { changes: 0 } };
    if ((result.meta?.changes ?? 0) > 0) return { removed: true, before: current };
    const latest = await this.db.prepare("SELECT role, status FROM workspace_members WHERE tenant_id = ? AND workspace_id = ? AND user_id = ? LIMIT 1").bind(scope.tenantId, scope.workspaceId, userId).first<{ role: Role; status: string }>();
    if (!latest) throw new BusinessValidationError("MEMBER_NOT_FOUND", "成员不存在或不属于当前工作空间");
    if (latest.role === "owner") throw new BusinessValidationError("OWNER_MEMBER_PROTECTED", "成员已成为工作空间 owner，不能移除");
    return { removed: false, before: latest };
  }

  async listAudit(scope: Scope, limit = 100): Promise<AuditLog[]> {
    const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 200);
    return all<AuditLog>(this.db, `SELECT al.id, al.actor_user_id AS actorUserId, u.display_name AS actorDisplayName, al.action, al.object_type AS entityType, al.object_id AS entityId, al.before_summary AS beforeSummary, al.after_summary AS afterSummary, al.source, al.result, al.created_at AS createdAt FROM audit_logs al LEFT JOIN users u ON u.id = al.actor_user_id WHERE al.tenant_id = ? AND al.workspace_id = ? ORDER BY al.created_at DESC LIMIT ${safeLimit}`, scope.tenantId, scope.workspaceId);
  }
}
