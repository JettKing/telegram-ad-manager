import { describe, expect, it } from "vitest";
import { evaluateProductionCronLiveness, ProductionOperationsRepository, PRODUCTION_CRON_LIVENESS_STALE_AFTER_SECONDS } from "../apps/api/src/production-operations";

function mockDb(status: string, progressJson?: string) {
  const queries: string[] = [];
  const runs: unknown[][] = [];
  const db = {
    prepare(query: string) {
      queries.push(query);
      const statement = {
        bind(...values: unknown[]) { runs.push(values); return statement; },
        async first<T>() { return query.startsWith("SELECT id, tenant_id") ? { id: "task-1", tenant_id: "tenant-1", attempts: 3, status, telegram_message_ids_json: progressJson } as T : undefined; },
        async run() { return { meta: { changes: 1 } }; },
      };
      return statement;
    },
    async batch(batchStatements: Array<unknown>) { return batchStatements.map(() => ({ meta: { changes: 1 } })); },
  } as never;
  return { db, queries, runs };
}

describe("production operations", () => {
  describe("Cron liveness", () => {
    it("allows GitHub Actions scheduling jitter beyond the 10-minute cadence", () => {
      const now = new Date("2026-12-19T20:45:00.000Z");
      const result = evaluateProductionCronLiveness({ status: "ok", checkedAt: "2026-12-19T20:25:01.000Z" }, now);
      expect(PRODUCTION_CRON_LIVENESS_STALE_AFTER_SECONDS).toBe(25 * 60);
      expect(result).toMatchObject({ healthy: true, stale: false, reason: "healthy", ageSeconds: 1199 });
    });

    it("keeps degraded Cron visible without treating a live heartbeat as stale", () => {
      const result = evaluateProductionCronLiveness({ status: "degraded", checkedAt: "2026-12-19T20:44:00.000Z" }, new Date("2026-12-19T20:45:00.000Z"));
      expect(result).toMatchObject({ healthy: true, degraded: true, stale: false, lastStatus: "degraded", reason: "cron_degraded" });
    });

    it("fails only when the heartbeat is missing, stale, or Cron is down", () => {
      const now = new Date("2026-12-19T20:45:00.000Z");
      expect(evaluateProductionCronLiveness(null, now)).toMatchObject({ healthy: false, stale: true, reason: "snapshot_missing" });
      expect(evaluateProductionCronLiveness({ status: "ok", checkedAt: "2026-12-19T20:19:59.000Z" }, now)).toMatchObject({ healthy: false, stale: true, reason: "snapshot_stale" });
      expect(evaluateProductionCronLiveness({ status: "down", checkedAt: "2026-12-19T20:44:00.000Z" }, now)).toMatchObject({ healthy: false, stale: false, reason: "cron_down" });
    });
  });

  it("only allows retry for terminal or uncertain tasks and resets the task", async () => {
    const { db, queries, runs } = mockDb("dead_letter");
    await new ProductionOperationsRepository(db).retryTask({ tenantId: "tenant-1", workspaceId: "workspace-1" }, "task-1", "user-1", "2026-11-27T00:00:00.000Z");
    expect(queries.join("\n")).toContain("status = 'queued'");
    expect(queries.join("\n")).not.toContain("attempts = 0");
    expect(queries.join("\n")).toContain("AND attempts = ?");
    expect(runs[1].at(-1)).toBe(3);
    await expect(new ProductionOperationsRepository(mockDb("processing").db).retryTask({ tenantId: "tenant-1", workspaceId: "workspace-1" }, "task-1", "user-1", "2026-11-27T00:00:00.000Z")).rejects.toMatchObject({ code: "PUBLISH_TASK_NOT_RETRYABLE" });
  });

  it("requires explicit confirmation before retrying an uncertain Telegram send", async () => {
    const scope = { tenantId: "tenant-1", workspaceId: "workspace-1" };
    await expect(new ProductionOperationsRepository(mockDb("uncertain").db).retryTask(scope, "task-1", "user-1", "2026-11-27T00:00:00.000Z")).rejects.toMatchObject({ code: "PUBLISH_UNCERTAIN_CONFIRMATION_REQUIRED" });
    const checkpoint = JSON.stringify({ version: 1, messages: [{ messageId: 72, contentKey: "asset-1" }] });
    const { db, queries, runs } = mockDb("uncertain", checkpoint);
    await new ProductionOperationsRepository(db).retryTask(scope, "task-1", "user-1", "2026-11-27T00:00:00.000Z", true);
    expect(queries.join("\n")).toContain("AND status = ?");
    expect(runs[1][1]).toBe(checkpoint);
  });

  it("refuses to retry uncertain tasks when the checkpoint is missing, corrupted, or unmappable", async () => {
    const scope = { tenantId: "tenant-1", workspaceId: "workspace-1" };
    for (const checkpoint of [undefined, "{broken", "[72]", JSON.stringify({ version: 2, messages: [] }), JSON.stringify({ version: 1, messages: [{ messageId: 72, contentKey: "asset-1" }, { messageId: 73, contentKey: "asset-1" }] })]) {
      const { db, queries } = mockDb("uncertain", checkpoint);
      await expect(new ProductionOperationsRepository(db).retryTask(scope, "task-1", "user-1", "2026-11-27T00:00:00.000Z", true)).rejects.toMatchObject({ code: "PUBLISH_UNCERTAIN_CHECKPOINT_UNSAFE" });
      expect(queries).toHaveLength(1);
    }
  });

  it("preserves an explicit empty checkpoint when manual confirmation permits recovery", async () => {
    const { db, runs } = mockDb("uncertain", "[]");
    await new ProductionOperationsRepository(db).retryTask({ tenantId: "tenant-1", workspaceId: "workspace-1" }, "task-1", "user-1", "2026-11-27T00:00:00.000Z", true);
    expect(runs[1][1]).toBe("[]");
  });

  it("allows cancellation for queued or failed tasks but not succeeded tasks", async () => {
    const { db, queries } = mockDb("queued");
    await new ProductionOperationsRepository(db).cancelTask({ tenantId: "tenant-1", workspaceId: "workspace-1" }, "task-1", "user-1", "2026-11-27T00:00:00.000Z");
    expect(queries.join("\n")).toContain("status = 'cancelled'");
    await expect(new ProductionOperationsRepository(mockDb("succeeded").db).cancelTask({ tenantId: "tenant-1", workspaceId: "workspace-1" }, "task-1", "user-1", "2026-11-27T00:00:00.000Z")).rejects.toMatchObject({ code: "PUBLISH_TASK_NOT_CANCELLABLE" });
  });

  it("lists only active Telegram notification targets in the current workspace", async () => {
    const queries: string[] = [];
    const bindings: unknown[][] = [];
    const db = {
      prepare(query: string) {
        queries.push(query);
        const statement = {
          bind(...values: unknown[]) { bindings.push(values); return statement; },
          async all<T>() { return { results: [{ destination_ref: "@ops_team", updated_at: "2026-11-27T00:00:00.000Z" } as T] }; },
        };
        return statement;
      },
    } as never;
    const destinations = await new ProductionOperationsRepository(db).listActiveTelegramNotificationDestinations({ tenantId: "tenant-1", workspaceId: "workspace-1" });
    expect(destinations).toEqual([{ destinationRef: "@ops_team", updatedAt: "2026-11-27T00:00:00.000Z" }]);
    expect(queries[0]).toContain("channel_type = 'telegram' AND status = 'active'");
    expect(queries[0]).toContain("tenant_id = ? AND workspace_id = ?");
    expect(bindings).toEqual([["tenant-1", "workspace-1"]]);
  });
});
