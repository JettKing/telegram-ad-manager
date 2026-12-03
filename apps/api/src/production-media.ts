import type { D1Like } from "@tg-ad-manager/telegram";
import { BusinessValidationError } from "./business.js";
import { parseTelegramMediaUpdate, resolveTelegramMediaScope, transitionMediaGroup, type MediaGroupState, type MediaIngestResult, type ParsedMediaMessage } from "./media.js";

interface AssetRow { id: string; media_type: "photo" | "video" | "animation" | "document"; file_id?: string; file_unique_id?: string; file_name?: string; mime_type?: string; file_size?: number; width?: number; height?: number; duration_seconds?: number; caption?: string; media_group_id?: string; review_status?: string; review_note?: string; reviewed_at?: string; created_at: string }
interface ScopeRow { tenantId: string; workspaceId: string }
interface GroupRow { id: string; tenant_id: string; workspace_id: string; state: MediaGroupState; version: number }
interface CleanupCandidateRow { id: string; review_status: "pending" | "approved" | "rejected"; storage_object_key?: string | null }

export interface MediaCleanupResult {
  scanned: number;
  marked: number;
  skipped: number;
  failed: number;
}

export interface MediaCleanupExecutionResult {
  scanned: number;
  deleted: number;
  skipped: number;
  failed: number;
}

export interface MediaCleanupBucket {
  delete(key: string): Promise<void>;
}

export interface MediaCleanupPreview {
  markEligible: number;
  dueCandidates: number;
  dueWithR2Objects: number;
}

export interface MediaCleanupSummary extends MediaCleanupPreview {
  candidateCount: number;
  recentRuns: Array<{ id: string; startedAt: string; finishedAt?: string; status: string; scanned: number; marked: number; skipped: number; failed: number }>;
}

export interface MediaCleanupCandidate {
  id: string;
  reviewStatus: string;
  cleanupStatus: string;
  createdAt: string;
  cleanupMarkedAt?: string;
  cleanupDeleteAfter?: string;
  cleanupReason?: string;
  cleanupError?: string;
  hasR2Object: boolean;
}

export interface MediaCleanupGovernanceReport {
  orphanCreatives: number;
  orphanCompletedMediaGroups: number;
  r2OrphanScan: { supported: false; reason: string };
}

export async function acquireProductionMediaCleanupLock(db: D1Like, runId: string, now: string, staleAfterMinutes = 15): Promise<boolean> {
  const inserted = await db.prepare("INSERT INTO media_cleanup_lock (id, run_id, acquired_at) VALUES (1, ?, ?) ON CONFLICT(id) DO NOTHING").bind(runId, now).run();
  if ((inserted.meta?.changes ?? 0) === 1) return true;
  const staleBefore = new Date(Date.parse(now) - staleAfterMinutes * 60 * 1000).toISOString();
  const replaced = await db.prepare("UPDATE media_cleanup_lock SET run_id = ?, acquired_at = ? WHERE id = 1 AND acquired_at <= ?").bind(runId, now, staleBefore).run();
  return (replaced.meta?.changes ?? 0) === 1;
}

export async function releaseProductionMediaCleanupLock(db: D1Like, runId: string): Promise<void> {
  await db.prepare("DELETE FROM media_cleanup_lock WHERE id = 1 AND run_id = ?").bind(runId).run();
}

function supportedMedia(media: ParsedMediaMessage): media is ParsedMediaMessage & { fileId: string } {
  return media.mediaType !== "text" && media.mediaType !== "unsupported" && !media.incomplete && typeof media.fileId === "string" && media.fileId.length > 0;
}

export class ProductionMediaRepository {
  constructor(private readonly db: D1Like) {}

  async listAssets(tenantId: string, workspaceId: string): Promise<AssetRow[]> {
    const prepared = this.db.prepare(`SELECT id, media_type, file_id, file_unique_id, file_name, mime_type, file_size, width, height, duration_seconds, caption, media_group_id, review_status, review_note, reviewed_at, created_at FROM creative_media WHERE tenant_id = ? AND workspace_id = ? ORDER BY created_at DESC LIMIT 100`).bind(tenantId, workspaceId);
    return prepared.all ? (await prepared.all<AssetRow>()).results : [];
  }

  async reviewAsset(scope: ScopeRow, assetId: string, reviewerId: string, status: "approved" | "rejected", note: string, now: string): Promise<boolean> {
    const asset = await this.db.prepare("SELECT id FROM creative_media WHERE id = ? AND tenant_id = ? AND workspace_id = ? LIMIT 1").bind(assetId, scope.tenantId, scope.workspaceId).first<{ id: string }>();
    if (!asset) throw new BusinessValidationError("MEDIA_ASSET_NOT_FOUND", "素材不存在或不属于当前工作空间");
    if (status === "rejected" && !note.trim()) throw new BusinessValidationError("MEDIA_REVIEW_NOTE_REQUIRED", "驳回素材必须填写原因");
    const result = await this.db.prepare("UPDATE creative_media SET review_status = ?, review_note = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ? AND tenant_id = ? AND workspace_id = ?").bind(status, note.trim() || null, reviewerId, now, now, assetId, scope.tenantId, scope.workspaceId).run();
    return (result.meta?.changes ?? 0) > 0;
  }

  async replaceAsset(scope: ScopeRow, assetId: string, replacementAssetId: string, now: string): Promise<boolean> {
    if (assetId === replacementAssetId) throw new BusinessValidationError("MEDIA_REPLACEMENT_SAME_ASSET", "替换素材不能与原素材相同");
    const target = await this.db.prepare("SELECT id, creative_id FROM creative_media WHERE id = ? AND tenant_id = ? AND workspace_id = ? LIMIT 1").bind(assetId, scope.tenantId, scope.workspaceId).first<{ id: string; creative_id?: string }>();
    const source = await this.db.prepare("SELECT media_type, file_id, file_unique_id, file_name, mime_type, file_size, width, height, duration_seconds, caption, media_group_id FROM creative_media WHERE id = ? AND tenant_id = ? AND workspace_id = ? LIMIT 1").bind(replacementAssetId, scope.tenantId, scope.workspaceId).first<Record<string, unknown>>();
    if (!target || !source) throw new BusinessValidationError("MEDIA_REPLACEMENT_NOT_FOUND", "原素材或替换素材不存在");
    const locked = target.creative_id ? await this.db.prepare("SELECT id FROM ad_orders WHERE creative_id = ? AND status NOT IN ('draft', 'pending_payment') LIMIT 1").bind(target.creative_id).first<{ id: string }>() : null;
    if (locked) throw new BusinessValidationError("MEDIA_REPLACEMENT_LOCKED", "订单进入付款或投放流程后不能直接替换素材");
    const result = await this.db.prepare("UPDATE creative_media SET media_type = ?, file_id = ?, file_unique_id = ?, file_name = ?, mime_type = ?, file_size = ?, width = ?, height = ?, duration_seconds = ?, caption = ?, media_group_id = ?, review_status = 'pending', review_note = NULL, reviewed_by = NULL, reviewed_at = NULL, updated_at = ? WHERE id = ? AND tenant_id = ? AND workspace_id = ?").bind(source.media_type, source.file_id ?? null, source.file_unique_id ?? null, source.file_name ?? null, source.mime_type ?? null, source.file_size ?? null, source.width ?? null, source.height ?? null, source.duration_seconds ?? null, source.caption ?? null, source.media_group_id ?? null, now, assetId, scope.tenantId, scope.workspaceId).run();
    return (result.meta?.changes ?? 0) > 0;
  }

  private async upsertAsset(scope: ScopeRow, botIdentityId: string, media: ParsedMediaMessage, now: string): Promise<string> {
    if (!supportedMedia(media)) throw new BusinessValidationError("MEDIA_UNSUPPORTED", "生产媒体入库目前只接受带 file_id 的 Telegram 媒体消息");
    const existing = await this.db.prepare("SELECT id, tenant_id, workspace_id FROM creative_media WHERE bot_identity_id = ? AND source_chat_id = ? AND telegram_message_id = ? LIMIT 1").bind(botIdentityId, media.sourceChatId, media.messageId).first<{ id: string; tenant_id: string; workspace_id: string }>();
    if (existing && (existing.tenant_id !== scope.tenantId || existing.workspace_id !== scope.workspaceId)) throw new BusinessValidationError("MEDIA_ASSET_SCOPE_CONFLICT", "Telegram 媒体已归属于其他工作空间");
    const candidateId = existing?.id ?? crypto.randomUUID();
    await this.db.prepare(`INSERT OR IGNORE INTO ad_creatives (id, tenant_id, workspace_id, name, title, content_text, content_format, media_type, status, version, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, '', 'plain', ?, 'draft', 1, ?, ?)`).bind(candidateId, scope.tenantId, scope.workspaceId, `Telegram media ${media.messageId}`, media.caption ?? null, media.mediaType, now, now).run();
    if (existing) {
      await this.db.prepare(`UPDATE creative_media SET file_id = ?, file_unique_id = ?, file_name = ?, mime_type = ?, file_size = ?, width = ?, height = ?, duration_seconds = ?, media_group_id = ?, caption = ?, updated_at = ?
        WHERE id = ? AND tenant_id = ? AND workspace_id = ?`).bind(media.fileId, media.fileUniqueId ?? null, media.fileName ?? null, media.mimeType ?? null, media.fileSize ?? null, media.width ?? null, media.height ?? null, media.durationSeconds ?? null, media.mediaGroupId ?? null, media.caption ?? null, now, candidateId, scope.tenantId, scope.workspaceId).run();
    } else {
      await this.db.prepare(`INSERT INTO creative_media (id, tenant_id, workspace_id, creative_id, bot_identity_id, media_type, file_id, file_unique_id, file_name, mime_type, file_size, width, height, duration_seconds, media_group_id, caption, sort_order, telegram_message_id, source_chat_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`).bind(candidateId, scope.tenantId, scope.workspaceId, candidateId, botIdentityId, media.mediaType, media.fileId, media.fileUniqueId ?? null, media.fileName ?? null, media.mimeType ?? null, media.fileSize ?? null, media.width ?? null, media.height ?? null, media.durationSeconds ?? null, media.mediaGroupId ?? null, media.caption ?? null, media.messageId, media.sourceChatId, now, now).run();
    }
    const stored = await this.db.prepare("SELECT id FROM creative_media WHERE bot_identity_id = ? AND source_chat_id = ? AND telegram_message_id = ? AND tenant_id = ? AND workspace_id = ? LIMIT 1").bind(botIdentityId, media.sourceChatId, media.messageId, scope.tenantId, scope.workspaceId).first<{ id: string }>();
    if (!stored) throw new Error("MEDIA_ASSET_UPSERT_FAILED");
    return stored.id;
  }

  private async upsertGroup(scope: ScopeRow, botIdentityId: string, groupId: string, assetId: string, messageId: number, receivedAt: string, now: string): Promise<{ groupId: string; state: MediaGroupState }> {
    let group = await this.db.prepare("SELECT id, tenant_id, workspace_id, state, version FROM media_groups WHERE bot_identity_id = ? AND telegram_media_group_id = ? LIMIT 1").bind(botIdentityId, groupId).first<GroupRow>();
    if (group && (group.tenant_id !== scope.tenantId || group.workspace_id !== scope.workspaceId)) throw new BusinessValidationError("MEDIA_GROUP_SCOPE_CONFLICT", "Telegram 相册已归属于其他工作空间");
    if (!group) {
      group = { id: crypto.randomUUID(), tenant_id: scope.tenantId, workspace_id: scope.workspaceId, state: "collecting", version: 1 };
      await this.db.prepare(`INSERT INTO media_groups (id, tenant_id, workspace_id, bot_identity_id, telegram_media_group_id, state, version, last_received_at, created_at) VALUES (?, ?, ?, ?, ?, 'collecting', 1, ?, ?)`).bind(group.id, scope.tenantId, scope.workspaceId, botIdentityId, groupId, receivedAt, now).run();
      await this.db.prepare("INSERT OR IGNORE INTO media_group_items (media_group_id, media_asset_id, message_id, received_at) VALUES (?, ?, ?, ?)").bind(group.id, assetId, messageId, receivedAt).run();
    } else {
      const inserted = await this.db.prepare("INSERT OR IGNORE INTO media_group_items (media_group_id, media_asset_id, message_id, received_at) VALUES (?, ?, ?, ?)").bind(group.id, assetId, messageId, receivedAt).run();
      if ((inserted.meta?.changes ?? 0) === 0) return { groupId: group.id, state: group.state };
      const transition = transitionMediaGroup(group.state, "item_received");
      const version = group.version + (transition.incrementVersion ? 1 : 0);
      await this.db.prepare("UPDATE media_groups SET state = ?, version = ?, last_received_at = ? WHERE id = ?").bind(transition.state, version, receivedAt, group.id).run();
      group = { ...group, state: transition.state, version };
    }
    return { groupId: group.id, state: group.state };
  }

  async ingest(botIdentityId: string, update: unknown, now = new Date().toISOString()): Promise<MediaIngestResult> {
    const media = parseTelegramMediaUpdate(update, new Date(now));
    if (!media) return { handled: false, reason: "unsupported_update" };
    if (media.sourceKind !== "private") return { handled: false, reason: "unsupported_update" };
    if (media.mediaType === "text") return { handled: false, reason: "unsupported_update" };
    if (media.mediaType === "unsupported") return { handled: false, reason: "unsupported_media", mediaType: media.mediaType, unsupportedMediaType: media.unsupportedMediaType, telegramMediaGroupId: media.mediaGroupId };
    if (media.incomplete || !media.fileId) return { handled: false, reason: "incomplete_media", mediaType: media.mediaType, telegramMediaGroupId: media.mediaGroupId };
    const resolution = await resolveTelegramMediaScope(this.db, botIdentityId, media.sourceChatId, media.fromTelegramUserId);
    if (resolution.ambiguous) return { handled: false, reason: "scope_ambiguous" };
    const scope = resolution.scope;
    if (!scope) return { handled: false, reason: "scope_not_found" };
    const assetId = await this.upsertAsset(scope, botIdentityId, media, now);
    if (!media.mediaGroupId) return { handled: true, reason: "stored", assetId };
    const group = await this.upsertGroup(scope, botIdentityId, media.mediaGroupId, assetId, media.messageId, media.receivedAt, now);
    return { handled: true, reason: "album_item_stored", assetId, mediaGroupId: group.groupId, groupState: group.state };
  }

  async startSettlement(groupId: string, tenantId: string, workspaceId: string): Promise<boolean> { const result = await this.db.prepare("UPDATE media_groups SET state = 'settling' WHERE id = ? AND tenant_id = ? AND workspace_id = ? AND state = 'collecting'").bind(groupId, tenantId, workspaceId).run(); return (result.meta?.changes ?? 0) > 0; }
  async markPendingConfirmation(groupId: string, tenantId: string, workspaceId: string): Promise<boolean> { const result = await this.db.prepare("UPDATE media_groups SET state = 'pending_confirmation' WHERE id = ? AND tenant_id = ? AND workspace_id = ? AND state = 'settling'").bind(groupId, tenantId, workspaceId).run(); return (result.meta?.changes ?? 0) > 0; }
  async confirmGroup(groupId: string, tenantId: string, workspaceId: string, completedAt: string): Promise<boolean> { const result = await this.db.prepare("UPDATE media_groups SET state = 'completed', completed_at = ? WHERE id = ? AND tenant_id = ? AND workspace_id = ? AND state = 'pending_confirmation'").bind(completedAt, groupId, tenantId, workspaceId).run(); return (result.meta?.changes ?? 0) > 0; }
}

function cleanupCutoff(now: string, days: number): string {
  return new Date(Date.parse(now) - days * 24 * 60 * 60 * 1000).toISOString();
}

function cleanupDeleteAfter(now: string): string {
  return new Date(Date.parse(now) + 7 * 24 * 60 * 60 * 1000).toISOString();
}

/**
 * Phase 1 of media retention: mark only unreferenced, old assets as candidates.
 * This intentionally does not delete D1 rows, Telegram references, or R2 objects.
 */
export async function markProductionMediaCleanupCandidates(db: D1Like, now = new Date().toISOString()): Promise<MediaCleanupResult> {
  const runId = crypto.randomUUID();
  const result: MediaCleanupResult = { scanned: 0, marked: 0, skipped: 0, failed: 0 };
  await db.prepare("INSERT INTO media_cleanup_runs (id, started_at, status) VALUES (?, ?, 'running')").bind(runId, now).run();
  try {
    const prepared = db.prepare(`SELECT cm.id, cm.review_status
      FROM creative_media cm
      WHERE cm.cleanup_status = 'active'
        AND (
          (cm.review_status = 'rejected' AND cm.created_at <= ?)
          OR (cm.review_status = 'pending' AND cm.created_at <= ?)
          OR (cm.review_status = 'approved' AND cm.created_at <= ?)
        )
        AND NOT EXISTS (SELECT 1 FROM ad_orders o WHERE o.creative_id = cm.creative_id)
        AND NOT EXISTS (SELECT 1 FROM payment_submissions p WHERE p.proof_file_ref = cm.id)
        AND NOT EXISTS (
          SELECT 1 FROM media_group_items gi
          JOIN media_groups mg ON mg.id = gi.media_group_id
          WHERE gi.media_asset_id = cm.id
            AND mg.state IN ('collecting', 'settling', 'pending_confirmation')
        )
      ORDER BY cm.created_at ASC
      LIMIT 100`).bind(cleanupCutoff(now, 30), cleanupCutoff(now, 90), cleanupCutoff(now, 180));
    const candidates = prepared.all ? (await prepared.all<CleanupCandidateRow>()).results : [];
    result.scanned = candidates.length;
    const deleteAfter = cleanupDeleteAfter(now);
    for (const candidate of candidates) {
      try {
        const updated = await db.prepare(`UPDATE creative_media
          SET cleanup_status = 'candidate', cleanup_marked_at = ?, cleanup_delete_after = ?, cleanup_reason = ?, cleanup_error = NULL, updated_at = ?
          WHERE id = ? AND cleanup_status = 'active' AND review_status = ?
            AND NOT EXISTS (SELECT 1 FROM ad_orders o WHERE o.creative_id = creative_media.creative_id)
            AND NOT EXISTS (SELECT 1 FROM payment_submissions p WHERE p.proof_file_ref = creative_media.id)
            AND NOT EXISTS (
              SELECT 1 FROM media_group_items gi
              JOIN media_groups mg ON mg.id = gi.media_group_id
              WHERE gi.media_asset_id = creative_media.id
                AND mg.state IN ('collecting', 'settling', 'pending_confirmation')
            )`
        ).bind(now, deleteAfter, `retention_${candidate.review_status}`, now, candidate.id, candidate.review_status).run();
        if ((updated.meta?.changes ?? 0) === 1) result.marked += 1;
        else result.skipped += 1;
      } catch (error) {
        result.failed += 1;
        await db.prepare("UPDATE creative_media SET cleanup_error = ?, updated_at = ? WHERE id = ? AND cleanup_status = 'active'").bind(error instanceof Error ? error.message.slice(0, 500) : "cleanup_mark_failed", now, candidate.id).run();
      }
    }
    await db.prepare("UPDATE media_cleanup_runs SET finished_at = ?, status = 'succeeded', scanned_count = ?, marked_count = ?, skipped_count = ?, failed_count = ?, details_json = ? WHERE id = ?").bind(now, result.scanned, result.marked, result.skipped, result.failed, JSON.stringify({ phase: "mark_candidates", batchSize: 100 }), runId).run();
    return result;
  } catch (error) {
    await db.prepare("UPDATE media_cleanup_runs SET finished_at = ?, status = 'failed', scanned_count = ?, marked_count = ?, skipped_count = ?, failed_count = 1, error_message = ? WHERE id = ?").bind(now, result.scanned, result.marked, result.skipped, error instanceof Error ? error.message.slice(0, 500) : "media_cleanup_scan_failed", runId).run();
    throw error;
  }
}

/**
 * Phase 2 of media retention: delete only candidates past the cooling-off period.
 * R2 deletion is allowed only for an explicit storage_object_key; Telegram file_id
 * values are never used as R2 keys. D1 is deleted only after R2 succeeds.
 */
export async function executeProductionMediaCleanup(db: D1Like, bucket: MediaCleanupBucket | undefined, now = new Date().toISOString()): Promise<MediaCleanupExecutionResult> {
  const runId = crypto.randomUUID();
  const result: MediaCleanupExecutionResult = { scanned: 0, deleted: 0, skipped: 0, failed: 0 };
  await db.prepare("INSERT INTO media_cleanup_runs (id, started_at, status) VALUES (?, ?, 'running')").bind(runId, now).run();
  try {
    const prepared = db.prepare(`SELECT id, review_status, storage_object_key
      FROM creative_media
      WHERE cleanup_status = 'candidate'
        AND cleanup_delete_after IS NOT NULL
        AND cleanup_delete_after <= ?
      ORDER BY cleanup_delete_after ASC, created_at ASC
      LIMIT 50`).bind(now);
    const candidates = prepared.all ? (await prepared.all<CleanupCandidateRow>()).results : [];
    result.scanned = candidates.length;
    for (const candidate of candidates) {
      try {
        if (candidate.storage_object_key && !bucket) throw new Error("MEDIA_CLEANUP_R2_NOT_CONFIGURED");
        if (candidate.storage_object_key) await bucket!.delete(candidate.storage_object_key);
        const deleted = await db.prepare(`DELETE FROM creative_media
          WHERE id = ? AND cleanup_status = 'candidate'
            AND cleanup_delete_after IS NOT NULL AND cleanup_delete_after <= ?
            AND NOT EXISTS (SELECT 1 FROM ad_orders o WHERE o.creative_id = creative_media.creative_id)
            AND NOT EXISTS (SELECT 1 FROM payment_submissions p WHERE p.proof_file_ref = creative_media.id)
            AND NOT EXISTS (
              SELECT 1 FROM media_group_items gi
              JOIN media_groups mg ON mg.id = gi.media_group_id
              WHERE gi.media_asset_id = creative_media.id
                AND mg.state IN ('collecting', 'settling', 'pending_confirmation')
            )`).bind(candidate.id, now).run();
        if ((deleted.meta?.changes ?? 0) === 1) result.deleted += 1;
        else result.skipped += 1;
      } catch (error) {
        result.failed += 1;
        await db.prepare("UPDATE creative_media SET cleanup_error = ?, updated_at = ? WHERE id = ? AND cleanup_status = 'candidate'").bind(error instanceof Error ? error.message.slice(0, 500) : "media_cleanup_delete_failed", now, candidate.id).run();
      }
    }
    await db.prepare("UPDATE media_cleanup_runs SET finished_at = ?, status = 'succeeded', scanned_count = ?, marked_count = ?, skipped_count = ?, failed_count = ?, details_json = ? WHERE id = ?").bind(now, result.scanned, result.deleted, result.skipped, result.failed, JSON.stringify({ phase: "execute_candidates", batchSize: 50, r2DeleteMode: "explicit_storage_object_key_only" }), runId).run();
    return result;
  } catch (error) {
    await db.prepare("UPDATE media_cleanup_runs SET finished_at = ?, status = 'failed', scanned_count = ?, marked_count = ?, skipped_count = ?, failed_count = 1, error_message = ? WHERE id = ?").bind(now, result.scanned, result.deleted, result.skipped, error instanceof Error ? error.message.slice(0, 500) : "media_cleanup_execution_failed", runId).run();
    throw error;
  }
}

export async function previewProductionMediaCleanup(db: D1Like, now = new Date().toISOString()): Promise<MediaCleanupPreview> {
  const [markEligible, dueCandidates, dueWithR2Objects] = await Promise.all([
    db.prepare(`SELECT COUNT(*) AS count FROM creative_media cm
      WHERE cm.cleanup_status = 'active'
        AND ((cm.review_status = 'rejected' AND cm.created_at <= ?)
          OR (cm.review_status = 'pending' AND cm.created_at <= ?)
          OR (cm.review_status = 'approved' AND cm.created_at <= ?))
        AND NOT EXISTS (SELECT 1 FROM ad_orders o WHERE o.creative_id = cm.creative_id)
        AND NOT EXISTS (SELECT 1 FROM payment_submissions p WHERE p.proof_file_ref = cm.id)
        AND NOT EXISTS (SELECT 1 FROM media_group_items gi JOIN media_groups mg ON mg.id = gi.media_group_id WHERE gi.media_asset_id = cm.id AND mg.state IN ('collecting', 'settling', 'pending_confirmation'))`).bind(cleanupCutoff(now, 30), cleanupCutoff(now, 90), cleanupCutoff(now, 180)).first<{ count: number }>(),
    db.prepare("SELECT COUNT(*) AS count FROM creative_media WHERE cleanup_status = 'candidate' AND cleanup_delete_after IS NOT NULL AND cleanup_delete_after <= ?").bind(now).first<{ count: number }>(),
    db.prepare("SELECT COUNT(*) AS count FROM creative_media WHERE cleanup_status = 'candidate' AND cleanup_delete_after IS NOT NULL AND cleanup_delete_after <= ? AND storage_object_key IS NOT NULL").bind(now).first<{ count: number }>(),
  ]);
  return { markEligible: Number(markEligible?.count ?? 0), dueCandidates: Number(dueCandidates?.count ?? 0), dueWithR2Objects: Number(dueWithR2Objects?.count ?? 0) };
}

export async function getProductionMediaCleanupSummary(db: D1Like, now = new Date().toISOString()): Promise<MediaCleanupSummary> {
  const preview = await previewProductionMediaCleanup(db, now);
  const candidateCount = await db.prepare("SELECT COUNT(*) AS count FROM creative_media WHERE cleanup_status = 'candidate'").bind().first<{ count: number }>();
  const recent = db.prepare("SELECT id, started_at, finished_at, status, scanned_count, marked_count, skipped_count, failed_count FROM media_cleanup_runs ORDER BY started_at DESC LIMIT 30").bind();
  const rows = recent.all ? (await recent.all<{ id: string; started_at: string; finished_at?: string; status: string; scanned_count: number; marked_count: number; skipped_count: number; failed_count: number }>()).results : [];
  return {
    ...preview,
    candidateCount: Number(candidateCount?.count ?? 0),
    recentRuns: rows.map((row) => ({ id: row.id, startedAt: row.started_at, ...(row.finished_at ? { finishedAt: row.finished_at } : {}), status: row.status, scanned: Number(row.scanned_count), marked: Number(row.marked_count), skipped: Number(row.skipped_count), failed: Number(row.failed_count) })),
  };
}

export async function listProductionMediaCleanupCandidates(db: D1Like, options: { limit: number; offset: number; status?: string; reviewStatus?: string; dueOnly?: boolean }, now = new Date().toISOString()): Promise<MediaCleanupCandidate[]> {
  const conditions = ["cleanup_status = 'candidate'"];
  const values: unknown[] = [];
  if (options.status === "candidate") conditions.push("cleanup_status = 'candidate'");
  if (options.reviewStatus && ["pending", "approved", "rejected"].includes(options.reviewStatus)) { conditions.push("review_status = ?"); values.push(options.reviewStatus); }
  if (options.dueOnly) { conditions.push("cleanup_delete_after IS NOT NULL AND cleanup_delete_after <= ?"); values.push(now); }
  values.push(options.limit, options.offset);
  const statement = db.prepare(`SELECT id, review_status, cleanup_status, created_at, cleanup_marked_at, cleanup_delete_after, cleanup_reason, cleanup_error, storage_object_key
    FROM creative_media WHERE ${conditions.join(" AND ")} ORDER BY cleanup_delete_after ASC, created_at ASC LIMIT ? OFFSET ?`).bind(...values);
  const rows = statement.all ? (await statement.all<{ id: string; review_status: string; cleanup_status: string; created_at: string; cleanup_marked_at?: string; cleanup_delete_after?: string; cleanup_reason?: string; cleanup_error?: string; storage_object_key?: string }>()).results : [];
  return rows.map((row) => ({ id: row.id, reviewStatus: row.review_status, cleanupStatus: row.cleanup_status, createdAt: row.created_at, ...(row.cleanup_marked_at ? { cleanupMarkedAt: row.cleanup_marked_at } : {}), ...(row.cleanup_delete_after ? { cleanupDeleteAfter: row.cleanup_delete_after } : {}), ...(row.cleanup_reason ? { cleanupReason: row.cleanup_reason } : {}), ...(row.cleanup_error ? { cleanupError: row.cleanup_error } : {}), hasR2Object: Boolean(row.storage_object_key) }));
}

export async function getProductionMediaCleanupGovernanceReport(db: D1Like): Promise<MediaCleanupGovernanceReport> {
  const [orphanCreatives, orphanGroups] = await Promise.all([
    db.prepare(`SELECT COUNT(*) AS count FROM ad_creatives c
      WHERE c.media_type IN ('photo', 'video', 'document', 'animation', 'media_group')
        AND NOT EXISTS (SELECT 1 FROM creative_media cm WHERE cm.creative_id = c.id)
        AND NOT EXISTS (SELECT 1 FROM ad_orders o WHERE o.creative_id = c.id)
        AND NOT EXISTS (SELECT 1 FROM audit_logs a WHERE a.object_id = c.id AND a.object_type IN ('creative', 'ad_creative'))`).bind().first<{ count: number }>(),
    db.prepare(`SELECT COUNT(*) AS count FROM media_groups mg
      WHERE mg.state = 'completed'
        AND NOT EXISTS (SELECT 1 FROM media_group_items gi WHERE gi.media_group_id = mg.id)`).bind().first<{ count: number }>(),
  ]);
  return {
    orphanCreatives: Number(orphanCreatives?.count ?? 0),
    orphanCompletedMediaGroups: Number(orphanGroups?.count ?? 0),
    r2OrphanScan: { supported: false, reason: "当前 R2 binding 不提供对象枚举能力，且生产桶用于付款凭证；本阶段不扫描或删除 R2 对象" },
  };
}
