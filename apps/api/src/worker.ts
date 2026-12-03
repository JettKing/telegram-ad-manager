import { app, type ApiBindings } from "./app.js";
import { processDuePublishTasks } from "./publishing.js";
import { enqueueDueProductionPublishTasks, processProductionDuePublishTasks, processProductionQueueTask } from "./production-publishing.js";
import { processNotificationOutbox, recordProductionCronSnapshot } from "./production-operations.js";
import { processCustomerNotificationOutbox } from "./production-customer-notifications.js";
import { ProductionSubscriptionRepository } from "./production-subscription.js";
import { isProductionSchemaContract } from "./production-contract.js";
import { scanTronUsdtPayments } from "./crypto-usdt.js";
import { acquireProductionMediaCleanupLock, executeProductionMediaCleanup, markProductionMediaCleanupCandidates, previewProductionMediaCleanup, releaseProductionMediaCleanupLock } from "./production-media.js";

interface ScheduledEvent {
  scheduledTime: number;
  cron: string;
}

interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

interface QueueMessage {
  body: unknown;
  ack(): void;
  retry(options?: { delaySeconds?: number }): void;
}

interface QueueBatch {
  queue: string;
  messages: QueueMessage[];
}

function processScheduledPublishTasks(env: ApiBindings) {
  if (!isProductionSchemaContract(env.D1_SCHEMA_CONTRACT)) return processDuePublishTasks(env);
  const dispatch = env.PUBLISH_QUEUE
    ? enqueueDueProductionPublishTasks(env).then((count) => {
      if (count > 0) console.info("production_publish_queue_dispatched", { count });
    }).catch((error) => {
      console.error("production_publish_queue_dispatch_failed", { message: error instanceof Error ? error.message : "unknown" });
    })
    : Promise.resolve();
  // The periodic D1 scanner remains the recovery path if a queue send/delivery is delayed or unavailable.
  return dispatch.then(() => processProductionDuePublishTasks(env));
}

function processScheduledSubscriptions(env: ApiBindings) {
  if (!env.DB) return Promise.resolve({ renewed: 0, expired: 0 });
  if (isProductionSchemaContract(env.D1_SCHEMA_CONTRACT)) return new ProductionSubscriptionRepository(env.DB).processDueSubscriptions();
  return Promise.resolve({ renewed: 0, expired: 0 });
}

type MediaCleanupMode = "off" | "mark" | "dry-run" | "execute";

function mediaCleanupMode(env: ApiBindings): MediaCleanupMode {
  const configured = env.MEDIA_CLEANUP_MODE?.trim().toLowerCase();
  return configured === "off" || configured === "mark" || configured === "dry-run" || configured === "execute" ? configured : "execute";
}

async function processScheduledMediaCleanup(env: ApiBindings) {
  const mode = mediaCleanupMode(env);
  const empty = { mode, mark: { scanned: 0, marked: 0, skipped: 0, failed: 0 }, execute: { scanned: 0, deleted: 0, skipped: 0, failed: 0 } };
  if (!env.DB || !isProductionSchemaContract(env.D1_SCHEMA_CONTRACT) || mode === "off") return empty;
  if (mode === "dry-run") return { ...empty, preview: await previewProductionMediaCleanup(env.DB) };
  const runId = crypto.randomUUID();
  if (!(await acquireProductionMediaCleanupLock(env.DB, runId, new Date().toISOString()))) return { ...empty, lockSkipped: 1 };
  try {
    const mark = await markProductionMediaCleanupCandidates(env.DB);
    if (mode === "mark") return { ...empty, mark };
    const bucket = env.R2_BUCKET?.delete ? { delete: async (key: string) => { await env.R2_BUCKET!.delete!(key); } } : undefined;
    const execute = await executeProductionMediaCleanup(env.DB, bucket);
    return { ...empty, mark, execute };
  } finally {
    await releaseProductionMediaCleanupLock(env.DB, runId);
  }
}

function parseQueueTask(body: unknown): string | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const record = body as Record<string, unknown>;
  return record.type === "publish_task" && typeof record.taskId === "string" && record.taskId.length > 0 && record.taskId.length <= 128
    ? record.taskId
    : null;
}

export default {
  fetch: app.fetch,
  scheduled(_event: ScheduledEvent, env: ApiBindings, context: WorkerExecutionContext) {
    const startedAt = Date.now();
    context.waitUntil(Promise.all([processScheduledPublishTasks(env), processScheduledSubscriptions(env), processScheduledMediaCleanup(env)]).then(async ([publish, subscriptions, mediaCleanup]) => {
      const cryptoPayments = isProductionSchemaContract(env.D1_SCHEMA_CONTRACT) ? await scanTronUsdtPayments(env) : { scanned: 0, paid: 0, unmatched: 0, failed: 0 };
      const notifications = isProductionSchemaContract(env.D1_SCHEMA_CONTRACT) ? await processNotificationOutbox(env.DB, env.TELEGRAM_BOT_TOKEN) : { sent: 0, failed: 0 }; const customerNotifications = isProductionSchemaContract(env.D1_SCHEMA_CONTRACT) ? await processCustomerNotificationOutbox(env.DB, env.TELEGRAM_BOT_TOKEN) : { sent: 0, failed: 0 };
      const details = { schemaContract: env.D1_SCHEMA_CONTRACT ?? "legacy", publish, subscriptions, mediaCleanup, cryptoPayments, notifications, customerNotifications, durationMs: Date.now() - startedAt };
      console.info("scheduled_cron_completed", details);
      if (isProductionSchemaContract(env.D1_SCHEMA_CONTRACT)) {
        const publishResult = publish as { failed?: number; retried?: number; expirationFailed?: number };
        await recordProductionCronSnapshot(env.DB, publishResult.failed || publishResult.retried || publishResult.expirationFailed || mediaCleanup.mark.failed || mediaCleanup.execute.failed || cryptoPayments.failed || notifications.failed || customerNotifications.failed ? "degraded" : "ok", details);
      }
    }).catch(async (error) => {
      const details = { schemaContract: env.D1_SCHEMA_CONTRACT ?? "legacy", error: error instanceof Error ? error.message : "unknown", durationMs: Date.now() - startedAt };
      console.error("scheduled_cron_failed", details);
      if (isProductionSchemaContract(env.D1_SCHEMA_CONTRACT)) await recordProductionCronSnapshot(env.DB, "down", details);
    }));
  },
  async queue(batch: QueueBatch, env: ApiBindings) {
    await Promise.all(batch.messages.map(async (message) => {
      const taskId = parseQueueTask(message.body);
      if (!taskId) {
        console.error("production_publish_queue_invalid_message", { queue: batch.queue });
        message.ack();
        return;
      }
      if (!isProductionSchemaContract(env.D1_SCHEMA_CONTRACT)) {
        console.error("production_publish_queue_schema_mismatch", { queue: batch.queue });
        message.ack();
        return;
      }
      try {
        const status = await processProductionQueueTask(env, taskId);
        if (status === "unavailable") message.retry({ delaySeconds: 60 });
        else message.ack();
      } catch (error) {
        console.error("production_publish_queue_task_failed", { taskId, message: error instanceof Error ? error.message : "unknown" });
        message.retry({ delaySeconds: 60 });
      }
    }));
  },
};
