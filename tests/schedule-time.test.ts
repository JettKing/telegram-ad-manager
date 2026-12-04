import { describe, expect, it } from "vitest";
import { formatScheduleDateTime, getScheduleTimeZoneOptions, scheduleLocalDateTimeToIso } from "../apps/web/src/lib/schedule-time";

describe("schedule timezone handling", () => {
  it("converts a wall-clock time using the selected timezone, not the device timezone", () => {
    expect(scheduleLocalDateTimeToIso("2026-12-05T09:30", "Asia/Shanghai")).toBe("2026-12-05T01:30:00.000Z");
    expect(scheduleLocalDateTimeToIso("2026-12-05T09:30", "UTC")).toBe("2026-12-05T09:30:00.000Z");
  });

  it("formats saved schedule times in the schedule timezone and names that timezone", () => {
    expect(formatScheduleDateTime("2026-12-05T01:30:00.000Z", "Asia/Shanghai")).toContain("09:30");
    expect(formatScheduleDateTime("2026-12-05T01:30:00.000Z", "Asia/Shanghai")).toContain("Asia/Shanghai");
  });

  it("rejects nonexistent local times during a spring DST jump", () => {
    expect(() => scheduleLocalDateTimeToIso("2026-03-08T02:30", "America/Los_Angeles")).toThrow("不存在");
  });

  it("rejects ambiguous local times during a fall DST rollback", () => {
    expect(() => scheduleLocalDateTimeToIso("2026-11-01T01:30", "America/Los_Angeles")).toThrow("重复出现");
  });

  it("rejects invalid dates and timezones with actionable errors", () => {
    expect(() => scheduleLocalDateTimeToIso("2026-02-30T09:30", "Asia/Shanghai")).toThrow("有效的日期和时间");
    expect(() => scheduleLocalDateTimeToIso("2026-12-05T09:30", "Not/A-Timezone")).toThrow("有效的 IANA 时区");
  });

  it("keeps an unlisted device timezone available in the selector", () => {
    expect(getScheduleTimeZoneOptions("Pacific/Auckland")[0]).toBe("Pacific/Auckland");
    expect(getScheduleTimeZoneOptions("Asia/Shanghai")).toContain("Asia/Shanghai");
  });
});
