import type { D1Like } from "@tg-ad-manager/telegram";

export type ProductionAuditInput = {
  tenantId: string;
  workspaceId: string;
  actorUserId?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  source?: string;
  result?: "success" | "failure" | "denied";
  createdAt: string;
};

/** Builds an audit INSERT that is guarded by the business post-condition. */
export function productionAuditStatement(db: D1Like, input: ProductionAuditInput, condition: string, ...conditionValues: unknown[]) {
  return db.prepare(`INSERT INTO audit_logs (id, tenant_id, workspace_id, actor_user_id, actor_type, action, object_type, object_id, before_summary, after_summary, source, result, created_at)
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${condition}`)
    .bind(
      crypto.randomUUID(), input.tenantId, input.workspaceId, input.actorUserId ?? null,
      input.actorUserId ? "user" : "system", input.action, input.entityType, input.entityId,
      input.before ? JSON.stringify(input.before) : null, input.after ? JSON.stringify(input.after) : null,
      input.source ?? "production", input.result ?? "success", input.createdAt, ...conditionValues,
    );
}
