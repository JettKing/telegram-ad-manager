import { describe, expect, it } from "vitest";
import worker from "../apps/api/src/worker";

function message(body: unknown) {
  const calls: Array<{ action: string; options?: unknown }> = [];
  return {
    body,
    ack() { calls.push({ action: "ack" }); },
    retry(options?: unknown) { calls.push({ action: "retry", options }); },
    calls,
  };
}

describe("production publish queue worker", () => {
  it("acks malformed messages instead of retrying poison payloads", async () => {
    const msg = message({ type: "unknown", taskId: "task-1" });
    await worker.queue({ queue: "tg-ad-manager-publish", messages: [msg] }, {});
    expect(msg.calls).toEqual([{ action: "ack" }]);
  });

  it("retries valid messages when the production execution dependencies are unavailable", async () => {
    const msg = message({ type: "publish_task", taskId: "task-1" });
    await worker.queue({ queue: "tg-ad-manager-publish", messages: [msg] }, { D1_SCHEMA_CONTRACT: "production-0025" });
    expect(msg.calls).toEqual([{ action: "retry", options: { delaySeconds: 60 } }]);
  });

  it("acks duplicate or not-yet-due tasks returned as no-ops by the atomic claim", async () => {
    const msg = message({ type: "publish_task", taskId: "task-1" });
    const db = {
      prepare() {
        return { bind() { return { async first() { return null; } }; } };
      },
    } as never;
    await worker.queue({ queue: "tg-ad-manager-publish", messages: [msg] }, { D1_SCHEMA_CONTRACT: "production-0025", DB: db, TELEGRAM_BOT_TOKEN: "test-token" });
    expect(msg.calls).toEqual([{ action: "ack" }]);
  });
});
