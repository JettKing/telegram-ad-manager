export const DEFAULT_SCHEDULE_TIME_ZONE = "Asia/Shanghai";

const supportedCommonTimeZones = [
  DEFAULT_SCHEDULE_TIME_ZONE,
  "UTC",
  "Asia/Tokyo",
  "Asia/Singapore",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Los_Angeles",
] as const;

export function getScheduleTimeZoneOptions(currentTimeZone: string): string[] {
  return supportedCommonTimeZones.includes(currentTimeZone as (typeof supportedCommonTimeZones)[number])
    ? [...supportedCommonTimeZones]
    : [currentTimeZone, ...supportedCommonTimeZones];
}

export function getDefaultScheduleTimeZone(): string {
  try {
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    new Intl.DateTimeFormat("en", { timeZone: detected });
    return detected;
  } catch {
    return DEFAULT_SCHEDULE_TIME_ZONE;
  }
}

function createPartsFormatter(timeZone: string): Intl.DateTimeFormat {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      calendar: "gregory",
      numberingSystem: "latn",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
  } catch {
    throw new Error(`无法使用时区 ${timeZone || "（空）"}，请选择有效的 IANA 时区`);
  }
}

function partsAsUtcMilliseconds(formatter: Intl.DateTimeFormat, instant: number): number | null {
  const parts = formatter.formatToParts(new Date(instant));
  const values = Object.fromEntries(parts.filter((part) => part.type !== "literal").map((part) => [part.type, Number(part.value)]));
  const year = values.year;
  const month = values.month;
  const day = values.day;
  const hour = values.hour;
  const minute = values.minute;
  if (![year, month, day, hour, minute].every(Number.isFinite)) return null;
  return Date.UTC(year, month - 1, day, hour, minute);
}

function matchesLocalMinute(formatter: Intl.DateTimeFormat, instant: number, target: number): boolean {
  return partsAsUtcMilliseconds(formatter, instant) === target;
}

/** Interpret a datetime-local value as wall-clock time in the selected IANA timezone. */
export function scheduleLocalDateTimeToIso(value: string, timeZone: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) throw new Error("请选择有效的日期和时间");

  const [, yearText, monthText, dayText, hourText, minuteText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const target = Date.UTC(year, month - 1, day, hour, minute);
  const check = new Date(target);
  if (year < 1970 || check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day || hour > 23 || minute > 59) {
    throw new Error("请选择有效的日期和时间");
  }

  const formatter = createPartsFormatter(timeZone);
  const offsets = new Set<number>();
  // Sample both sides of nearby timezone transitions so DST offsets are handled explicitly.
  for (let hours = -48; hours <= 48; hours += 6) {
    const sample = target + hours * 60 * 60 * 1000;
    const represented = partsAsUtcMilliseconds(formatter, sample);
    if (represented !== null) offsets.add(represented - sample);
  }

  const candidates = [...offsets]
    .map((offset) => target - offset)
    .filter((instant) => matchesLocalMinute(formatter, instant, target))
    .sort((left, right) => left - right);

  if (candidates.length === 0) {
    throw new Error("该时间在所选时区不存在（可能因夏令时切换），请选择其他时间");
  }
  if (candidates.length > 1) {
    throw new Error("该时间在所选时区重复出现（夏令时切换），请选择一个不重复的时间");
  }
  return new Date(candidates[0]).toISOString();
}

export function formatScheduleDate(value: string, timeZone: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "日期未知";
  try {
    return new Intl.DateTimeFormat("zh-CN", { timeZone, month: "2-digit", day: "2-digit" }).format(date);
  } catch {
    return "日期未知（排期时区无效）";
  }
}

export function formatScheduleDateTime(value: string, timeZone: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "时间未知";
  try {
    const formatted = new Intl.DateTimeFormat("zh-CN", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(date);
    return `${formatted}（${timeZone}）`;
  } catch {
    return `${date.toISOString()}（无效排期时区：${timeZone || "未设置"}）`;
  }
}
