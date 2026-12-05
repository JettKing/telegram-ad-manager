import { describe, expect, it } from "vitest";
import { enqueueDueProductionPublishTasks, parseProductionScheduleInput, processProductionDuePublishTasks, ProductionPublishRepository } from "../apps/api/src/production-publishing";
import { parseScheduleInput } from "../apps/api/src/publishing";

describe("production schema publish adapter", () => {
  it("requires the production end_at field and normalizes the timezone contract", () => {
    const now = new Date("2026-11-17T00:00:00.000Z");
    expect(parseProductionScheduleInput({ scheduleType: "once", startAt: "2026-11-17T01:00:00Z", endAt: "2026-11-17T02:00:00Z" }, now)).toMatchObject({ startAt: "2026-11-17T01:00:00.000Z", endAt: "2026-11-17T02:00:00.000Z", timezone: "Asia/Shanghai", intervalMinutes: 0 });
    expect(() => parseProductionScheduleInput({ scheduleType: "once", startAt: "2026-11-17T01:00:00Z" }, now)).toThrow("endAt");
  });

  it("accepts valid IANA timezones and rejects invalid or blank timezone values", () => {
    const now = new Date("2026-11-17T00:00:00.000Z");
    const schedule = { scheduleType: "once", startAt: "2026-11-17T01:00:00Z", endAt: "2026-11-17T02:00:00Z" };
    expect(parseProductionScheduleInput({ ...schedule, timezone: "America/New_York" }, now)).toMatchObject({ timezone: "America/New_York" });
    expect(() => parseProductionScheduleInput({ ...schedule, timezone: "Mars/Olympus_Mons" }, now)).toThrow("有效的 IANA 时区");
    expect(() => parseProductionScheduleInput({ ...schedule, timezone: "   " }, now)).toThrow("timezone 必须是非空字符串");
    expect(() => parseProductionScheduleInput({ ...schedule, timezone: 42 }, now)).toThrow("timezone 必须是非空字符串");
  });

  it("accepts legacy field names for a single run but rejects unexpanded recurrence rules", () => {
    const now = new Date("2026-11-17T00:00:00Z");
    expect(parseProductionScheduleInput({ scheduleType: "once", plannedAt: "2026-11-17T01:00:00Z", plannedEndAt: "2026-11-17T02:00:00Z", timezone: "UTC" }, now)).toMatchObject({ startAt: "2026-11-17T01:00:00.000Z", endAt: "2026-11-17T02:00:00.000Z", timezone: "UTC" });
    for (const scheduleType of ["daily", "weekly", "custom"]) {
      expect(() => parseProductionScheduleInput({ scheduleType, startAt: "2026-11-17T01:00:00Z", endAt: "2026-11-17T02:00:00Z" }, now)).toThrow("重复规则尚未实现");
    }
    expect(() => parseProductionScheduleInput({ scheduleType: "once", startAt: "2026-11-17T01:00:00Z", endAt: "2026-11-17T02:00:00Z", intervalMinutes: 1440 }, now)).toThrow("重复规则尚未实现");
    expect(() => parseProductionScheduleInput({ scheduleType: "once", startAt: "2026-11-17T01:00:00Z", endAt: "2026-11-17T02:00:00Z", occurrenceLimit: 3 }, now)).toThrow("重复规则尚未实现");
    expect(() => parseProductionScheduleInput({ scheduleType: "once", startAt: "2026-11-17T01:00:00Z", endAt: "2026-11-17T02:00:00Z", repeatUntil: "2026-11-18T00:00:00Z" }, now)).toThrow("重复规则尚未实现");
    expect(() => parseScheduleInput({ scheduleType: "daily", plannedAt: "2026-11-17T01:00:00Z" }, now)).toThrow("重复规则尚未实现");
    expect(() => parseScheduleInput({ scheduleType: "once", plannedAt: "2026-11-17T01:00:00Z", intervalMinutes: 1440 }, now)).toThrow("重复规则尚未实现");
  });

  it("does not touch D1 when production dependencies are not configured", async () => {
    await expect(processProductionDuePublishTasks({})).resolves.toEqual({ processed: 0, succeeded: 0, retried: 0, failed: 0, expired: 0, expirationFailed: 0 });
  });

  it("dispatches only due production tasks to the configured Cloudflare queue", async () => {
    const sent: Array<{ type: string; taskId: string }> = [];
    const db = { prepare() { return { bind() { return { async all<T>() { return { results: [{ id: "task-1" }, { id: "task-2" }] as T[] }; } }; } }; } } as never;
    await expect(enqueueDueProductionPublishTasks({ DB: db, PUBLISH_QUEUE: { async send(message) { sent.push(message); } } }, "2026-11-17T00:01:00.000Z")).resolves.toBe(2);
    expect(sent).toEqual([{ type: "publish_task", taskId: "task-1" }, { type: "publish_task", taskId: "task-2" }]);
  });

  it("reads production schedule and queue field names without legacy table aliases", async () => {
    const queries: string[] = [];
    const db = { prepare(query: string) { queries.push(query); return { bind() { return { async all<T>() { return { results: [{ id: "row-1" }] as T[] }; } }; } }; } } as never;
    const repository = new ProductionPublishRepository(db);
    await expect(repository.listSchedules("tenant-1", "workspace-1")).resolves.toEqual([{ id: "row-1" }]);
    await expect(repository.listTasks("tenant-1", "workspace-1")).resolves.toEqual([{ id: "row-1" }]);
    expect(queries.join("\n")).toContain("FROM ad_schedules");
    expect(queries.join("\n")).toContain("FROM publish_tasks");
    expect(queries.join("\n")).not.toContain("ad_publish_tasks");
  });

  it("creates schedule, publish task, and order transition in one atomic batch", async () => {
    const batches: unknown[][] = [];
    const statements: string[] = [];
    const db = {
      prepare(sql: string) {
        statements.push(sql);
        return {
          bind(...values: unknown[]) {
            return {
              async first<T>() {
                if (sql.includes("FROM ad_schedules WHERE")) return null as T;
                if (sql.includes("FROM ad_orders")) return { id: "order-1", status: "approved", channel_id: "channel-1" } as T;
                return { id: "channel-1" } as T;
              },
              async run() { return { meta: { changes: 1 }, values }; },
            };
          },
        };
      },
      async batch(batchStatements: unknown[]) { batches.push(batchStatements); return batchStatements.map(() => ({ meta: { changes: 1 } })); },
    } as never;
    const repository = new ProductionPublishRepository(db);
    const result = await repository.createSchedule(
      { tenantId: "tenant-1", workspaceId: "workspace-1" },
      "order-1",
      { scheduleType: "once", startAt: "2026-11-17T01:00:00.000Z", endAt: "2026-11-17T02:00:00.000Z", timezone: "UTC", idempotencyKey: "schedule-request-1" },
      "2026-11-17T00:00:00.000Z",
    );
    expect(result.idempotencyKey).toBe("schedule-request-1");
    expect(batches).toHaveLength(1);
    expect(batches[0]).toHaveLength(4);
    expect(statements.join("\n")).toContain("INSERT INTO ad_schedules");
    expect(statements.join("\n")).toContain("INSERT INTO publish_tasks");
    expect(statements.join("\n")).toContain("UPDATE ad_orders SET status = 'scheduled'");
  });

  it("returns the existing schedule and task on an idempotent retry", async () => {
    let batchCalled = false;
    const db = {
      prepare(sql: string) {
        return {
          bind() {
            return {
              async run() { return { meta: { changes: 1 } }; },
              async first<T>() {
                if (sql.includes("FROM ad_schedules WHERE")) return { id: "schedule-existing", order_id: "order-1" } as T;
                if (sql.includes("FROM publish_tasks WHERE")) return { id: "task-existing" } as T;
                throw new Error(`unexpected query: ${sql}`);
              },
            };
          },
        };
      },
      async batch() { batchCalled = true; return []; },
    } as never;
    const repository = new ProductionPublishRepository(db);
    await expect(repository.createSchedule(
      { tenantId: "tenant-1", workspaceId: "workspace-1" },
      "order-1",
      { scheduleType: "once", startAt: "2026-11-17T01:00:00.000Z", endAt: "2026-11-17T02:00:00.000Z", timezone: "UTC", idempotencyKey: "schedule-request-1" },
      "2026-11-17T00:00:00.000Z",
    )).resolves.toEqual({ scheduleId: "schedule-existing", taskId: "task-existing", idempotencyKey: "schedule-request-1" });
    expect(batchCalled).toBe(false);
  });

  it("rejects an idempotent schedule replay when its publish task is missing", async () => {
    const db = {
      prepare(sql: string) {
        return {
          bind() {
            return {
              async first<T>() {
                if (sql.includes("FROM ad_schedules WHERE")) return { id: "schedule-existing", order_id: "order-1" } as T;
                return null as T;
              },
            };
          },
        };
      },
    } as never;
    const repository = new ProductionPublishRepository(db);
    await expect(repository.createSchedule(
      { tenantId: "tenant-1", workspaceId: "workspace-1" },
      "order-1",
      { scheduleType: "once", startAt: "2026-11-17T01:00:00.000Z", endAt: "2026-11-17T02:00:00.000Z", timezone: "UTC", idempotencyKey: "schedule-request-1" },
      "2026-11-17T00:00:00.000Z",
    )).rejects.toMatchObject({ code: "SCHEDULE_IDEMPOTENCY_INCONSISTENT" });
  });

  it("persists each Telegram message against a stable content key and attempt fence", async () => {
    let query = "";
    let values: unknown[] = [];
    const db = {
      prepare(sql: string) {
        query = sql;
        return { bind(...bound: unknown[]) { values = bound; return { async run() { return { meta: { changes: 1 } }; } }; } };
      },
    } as never;
    const repository = new ProductionPublishRepository(db);
    const task = { id: "task", tenant_id: "tenant", workspace_id: "workspace", order_id: "order", schedule_id: "schedule", channel_id: "channel", status: "processing" as const, attempts: 4, max_attempts: 5, available_at: "2026-11-17T00:00:00Z", idempotency_key: "key", created_at: "2026-11-17T00:00:00Z", updated_at: "2026-11-17T00:00:00Z" };
    await repository.recordPublishedMessage(task, 82, "creative-asset-4", "2026-11-17T00:01:00Z");
    expect(query).toContain("AND attempts = ?");
    expect(values.at(-1)).toBe(4);
    expect(JSON.parse(String(values[0]))).toEqual({ version: 1, messages: [{ messageId: 82, contentKey: "creative-asset-4" }] });
    expect(task.telegram_message_ids_json).toBe(values[0]);
  });

  it("atomically finalizes success and rejects a stale attempt", async () => {
    const statements: string[] = [];
    let firstChanges = 1;
    const db = {
      prepare(sql: string) { statements.push(sql); return { bind() { return { sql }; } }; },
      async batch(batchStatements: Array<{ sql: string }>) { return batchStatements.map((_statement, index) => ({ meta: { changes: index === 0 ? firstChanges : 1 } })); },
    } as never;
    const repository = new ProductionPublishRepository(db);
    const task = { id: "task", tenant_id: "tenant", workspace_id: "workspace", order_id: "order", schedule_id: "schedule", channel_id: "channel", status: "processing" as const, attempts: 4, max_attempts: 5, available_at: "2026-11-17T00:00:00Z", idempotency_key: "key", created_at: "2026-11-17T00:00:00Z", updated_at: "2026-11-17T00:00:00Z", telegram_message_ids_json: JSON.stringify({ version: 1, messages: [{ messageId: 82, contentKey: "creative-asset-4" }] }) };
    await repository.markSucceeded(task, [82], "2026-11-17T00:02:00Z");
    expect(statements[0]).toContain("AND attempts = ?");
    expect(statements[1]).toContain("INSERT INTO publish_task_logs");
    expect(statements[2]).toContain("EXISTS (SELECT 1 FROM publish_tasks");
    firstChanges = 0;
    await expect(repository.markSucceeded(task, [82], "2026-11-17T00:03:00Z")).rejects.toMatchObject({ code: "PUBLISH_TASK_LEASE_LOST" });
  });

  it("claims only the addressed due task with an attempt fence and lists due queue messages", async () => {
    const statements: Array<{ sql: string; values: unknown[] }> = [];
    const row = { id: "task-1", tenant_id: "tenant", workspace_id: "workspace", order_id: "order", schedule_id: "schedule", channel_id: "channel", status: "queued" as const, attempts: 2, max_attempts: 5, available_at: "2026-11-17T00:00:00.000Z", idempotency_key: "key", created_at: "2026-11-16T00:00:00.000Z", updated_at: "2026-11-16T00:00:00.000Z" };
    const db = {
      prepare(sql: string) {
        return { bind(...values: unknown[]) {
          statements.push({ sql, values });
          return {
            async first<T>() { return row as T; },
            async run() { return { meta: { changes: 1 } }; },
            async all<T>() { return { results: [{ id: "task-1" }, { id: "task-2" }] as T[] }; },
          };
        } };
      },
      async batch(batchStatements: Array<unknown>) { return batchStatements.map(() => ({ meta: { changes: 1 } })); },
    } as never;
    const repository = new ProductionPublishRepository(db);
    await expect(repository.claimTaskById("task-1", "2026-11-17T00:01:00.000Z")).resolves.toMatchObject({ id: "task-1", status: "processing", attempts: 3 });
    expect(statements[0]?.sql).toContain("id = ? AND status = 'queued' AND available_at <= ?");
    expect(statements[1]?.sql).toContain("attempts = ? AND available_at <= ?");
    await expect(repository.listDueTaskIds("2026-11-17T00:01:00.000Z", 50)).resolves.toEqual(["task-1", "task-2"]);
    expect(statements[3]?.sql).toContain("status = 'queued' AND available_at <= ?");
  });
});
