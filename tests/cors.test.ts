import { describe, expect, it } from "vitest";
import { app } from "../apps/api/src/app";

describe("API CORS", () => {
  it("allows the schedule creation preflight headers", async () => {
    const origin = "https://telegram-ad-manager.pages.dev";
    const response = await app.request("/api/v1/orders/test-order/schedules", {
      method: "OPTIONS",
      headers: {
        Origin: origin,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,content-type,idempotency-key",
      },
    }, { WEB_APP_ORIGIN: origin });

    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe(origin);
    expect(response.headers.get("access-control-allow-methods")).toContain("POST");
    expect(response.headers.get("access-control-allow-headers")).toMatch(/idempotency-key/i);
  });
});
