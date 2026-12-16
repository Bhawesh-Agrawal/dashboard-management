export const DEFAULT_TIMEZONE = "Asia/Kathmandu";

export type DayOfWeekCode = "MON" | "TUE" | "WED" | "THU" | "FRI" | "SAT" | "SUN";

const DOW_CODE_MAP: Record<string, DayOfWeekCode> = {
  Mon: "MON",
  Tue: "TUE",
  Wed: "WED",
  Thu: "THU",
  Fri: "FRI",
  Sat: "SAT",
  Sun: "SUN",
};

/**
 * Converts a Date or ISO string into a strict date-only "YYYY-MM-DD" string.
 */
export function formatDateOnly(input: Date | string): string {
  if (typeof input === "string") {
    const match = input.match(/^(\d{4}-\d{2}-\d{2})/);
    if (match) return match[1];
  }
  const d = typeof input === "string" ? new Date(input) : input;
  return d.toISOString().slice(0, 10);
}

/**
 * Adds a signed integer number of calendar days to a "YYYY-MM-DD" string.
 */
export function addDaysToDateStr(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days, 0, 0, 0, 0));
  return dt.toISOString().slice(0, 10);
}

/**
 * Formats a browser-local Date into "YYYY-MM-DD" using local calendar fields.
 */
export function formatLocalDateKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * Parses a date-only string ("YYYY-MM-DD") into a Date at UTC midnight.
 * Guarantees zero local browser/server timezone skew when storing in Postgres @db.Date.
 */
export function parseDateOnly(dateStr: string): Date {
  const [year, month, day] = dateStr.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
}

/**
 * Gets the current date string ("YYYY-MM-DD") in the specified timezone.
 */
export function getTodayInTimezone(timezone: string = DEFAULT_TIMEZONE, now?: Date): string {
  const date = now ?? new Date();
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/**
 * Gets the current day of the week in the specified timezone.
 */
export function getDayOfWeekInTimezone(
  timezone: string = DEFAULT_TIMEZONE,
  now?: Date
): DayOfWeekCode {
  const date = now ?? new Date();
  const shortDay = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    weekday: "short",
  }).format(date);
  return DOW_CODE_MAP[shortDay] ?? "MON";
}

/**
 * Returns the current time components in the specified timezone.
 */
export function getTimeInTimezone(
  timezone: string = DEFAULT_TIMEZONE,
  now?: Date
): { hour: number; minute: number; timeStr: string; minutesSinceMidnight: number } {
  const date = now ?? new Date();
  const timeStr = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);

  const [hour, minute] = timeStr.split(":").map(Number);
  return {
    hour,
    minute,
    timeStr,
    minutesSinceMidnight: hour * 60 + minute,
  };
}

function getTzParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? "0");
  const rawHour = get("hour");
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: rawHour === 24 ? 0 : rawHour,
    minute: get("minute"),
    second: get("second"),
  };
}

/**
 * Checks whether a string is a valid IANA time zone identifier.
 */
export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

/**
 * Converts a local wall-clock timestamp ("YYYY-MM-DDTHH:mm") in `timeZone`
 * to a UTC Date instant, handling half-hour/45-minute offsets and DST transitions.
 */
export function localWallTimeToInstant(
  localIso: string,
  timeZone: string = DEFAULT_TIMEZONE
): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(localIso.trim());
  if (!match) {
    throw new Error(`Invalid local wall time: ${localIso}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6] ?? "0");

  const targetUtcMs = Date.UTC(year, month - 1, day, hour, minute, second);
  let guessMs = targetUtcMs;
  for (let i = 0; i < 3; i++) {
    const p = getTzParts(new Date(guessMs), timeZone);
    const actualAsUtcMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const diffMs = targetUtcMs - actualAsUtcMs;
    if (diffMs === 0) break;
    guessMs += diffMs;
  }

  return new Date(guessMs);
}

/**
 * Formats a Date or ISO timestamp into a "YYYY-MM-DDTHH:mm" wall-clock string
 * in `timeZone` (suitable for `<input type="datetime-local">`).
 */
export function instantToLocalWallTime(
  input: Date | string,
  timeZone: string = DEFAULT_TIMEZONE
): string {
  const date = typeof input === "string" ? new Date(input) : input;
  const p = getTzParts(date, timeZone);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

export type ClassTimingStatus = "upcoming" | "in_progress" | "ended";

/**
 * Computes whether a class occurrence on a specific date is upcoming, in progress, or ended
 * evaluated in the user's timezone.
 */
export function getClassTimingStatus({
  date,
  startTime,
  endTime,
  timezone = DEFAULT_TIMEZONE,
  now,
}: {
  date: string;
  startTime: string;
  endTime: string;
  timezone?: string;
  now?: Date;
}): ClassTimingStatus {
  const today = getTodayInTimezone(timezone, now);

  if (date < today) {
    return "ended";
  }
  if (date > today) {
    return "upcoming";
  }

  // Same day: compare times
  const { minutesSinceMidnight: currentMinutes } = getTimeInTimezone(timezone, now);
  const [startH, startM] = startTime.split(":").map(Number);
  const [endH, endM] = endTime.split(":").map(Number);

  const startMinutes = startH * 60 + startM;
  let endMinutes = endH * 60 + endM;

  // Handle late evening classes crossing midnight (e.g., 23:30 to 00:30)
  if (endMinutes < startMinutes) {
    endMinutes += 24 * 60;
  }

  if (currentMinutes < startMinutes) {
    return "upcoming";
  }
  if (currentMinutes <= endMinutes) {
    return "in_progress";
  }
  return "ended";
}
