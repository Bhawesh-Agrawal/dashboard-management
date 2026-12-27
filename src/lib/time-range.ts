export interface DurationPreset {
  minutes: number;
  shortLabel: string;
  label: string;
}

export const DURATION_PRESETS: readonly DurationPreset[] = [
  { minutes: 15, shortLabel: "15m", label: "15 min" },
  { minutes: 30, shortLabel: "30m", label: "30 min" },
  { minutes: 45, shortLabel: "45m", label: "45 min" },
  { minutes: 60, shortLabel: "1h", label: "1 hr" },
  { minutes: 90, shortLabel: "1h 30m", label: "1 hr 30 min" },
  { minutes: 120, shortLabel: "2h", label: "2 hr" },
  { minutes: 180, shortLabel: "3h", label: "3 hr" },
  { minutes: 240, shortLabel: "4h", label: "4 hr" },
] as const;

export const DEFAULT_DURATION_MINUTES = 60;

const WALL_TIME_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/;
const CLOCK_TIME_RE = /^(\d{1,2}):(\d{2})/;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * Formats minutes as a compact badge string (e.g., 15 -> "15m", 90 -> "1h 30m", 120 -> "2h").
 */
export function formatDurationShort(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  if (safe < 60) return `${safe}m`;
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/**
 * Formats minutes as a readable label (e.g., 15 -> "15 min", 90 -> "1 hr 30 min", 120 -> "2 hr").
 */
export function formatDurationLabel(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  if (safe < 60) return `${safe} min`;
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return m === 0 ? `${h} hr` : `${h} hr ${m} min`;
}

/**
 * Returns the matching preset value in minutes, or "custom" if it does not match a preset.
 */
export function matchDurationPreset(minutes: number | null | undefined): number | "custom" {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) {
    return "custom";
  }
  const found = DURATION_PRESETS.find((p) => p.minutes === minutes);
  return found ? found.minutes : "custom";
}

// ─── Wall-time helpers (`YYYY-MM-DDTHH:mm` for datetime-local) ───

function parseWallTimeToUtcMs(wallTime: string): number | null {
  const match = WALL_TIME_RE.exec(wallTime.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) {
    return null;
  }
  const ms = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  const check = new Date(ms);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return ms;
}

function formatUtcMsToWallTime(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

export function isValidWallTime(wallTime: string): boolean {
  return parseWallTimeToUtcMs(wallTime) !== null;
}

/**
 * Adds signed minutes to a `YYYY-MM-DDTHH:mm` wall-clock string using pure UTC arithmetic
 * so browser/server timezones and DST shifts never distort the duration.
 */
export function addMinutesToWallTime(wallTime: string, minutes: number): string {
  const startMs = parseWallTimeToUtcMs(wallTime);
  if (startMs === null) return wallTime;
  return formatUtcMsToWallTime(startMs + minutes * 60_000);
}

/**
 * Returns `(end - start)` in whole minutes for two `YYYY-MM-DDTHH:mm` strings, or null if invalid.
 */
export function diffWallTimeMinutes(startWall: string, endWall: string): number | null {
  const startMs = parseWallTimeToUtcMs(startWall);
  const endMs = parseWallTimeToUtcMs(endWall);
  if (startMs === null || endMs === null) return null;
  return Math.round((endMs - startMs) / 60_000);
}

/**
 * Ensures `endWall` is never earlier than `startWall`.
 * When both are valid and `endWall < startWall`, returns `startWall`.
 */
export function ensureWallEndNotBeforeStart(startWall: string, endWall: string): string {
  const diff = diffWallTimeMinutes(startWall, endWall);
  if (diff !== null && diff < 0) return startWall;
  return endWall;
}

/**
 * Recomputes the end wall-time when the start wall-time changes (Google Calendar behavior):
 * - Preserves `activeDurationMinutes` if provided (> 0).
 * - Otherwise preserves the previous `end - start` duration if valid (>= 0).
 * - Otherwise defaults to `start + DEFAULT_DURATION_MINUTES` when previous end was missing or before start.
 */
export function recomputeWallEndForStartChange(
  prevStart: string,
  prevEnd: string,
  nextStart: string,
  activeDurationMinutes?: number | null
): string {
  if (!isValidWallTime(nextStart)) return prevEnd;

  if (
    activeDurationMinutes !== null &&
    activeDurationMinutes !== undefined &&
    activeDurationMinutes > 0
  ) {
    return addMinutesToWallTime(nextStart, activeDurationMinutes);
  }

  const prevDiff = diffWallTimeMinutes(prevStart, prevEnd);
  if (prevDiff !== null && prevDiff >= 0) {
    return addMinutesToWallTime(nextStart, prevDiff);
  }

  return addMinutesToWallTime(nextStart, DEFAULT_DURATION_MINUTES);
}

// ─── Clock-time helpers (`HH:mm` for `<input type="time">`) ───

export function parseClockMinutes(hm: string | null | undefined): number | null {
  if (!hm) return null;
  const match = CLOCK_TIME_RE.exec(hm.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

export function formatClockMinutes(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  return `${pad2(Math.floor(clamped / 60))}:${pad2(clamped % 60)}`;
}

/**
 * Adds minutes to an `HH:mm` time string, clamped within the same day (`00:00`–`23:59`).
 */
export function addMinutesToClockTime(
  hm: string,
  minutes: number
): { time: string; clamped: boolean } {
  const start = parseClockMinutes(hm);
  if (start === null) return { time: hm, clamped: false };
  const raw = start + Math.round(minutes);
  const clamped = raw > 23 * 60 + 59 || raw < 0;
  return { time: formatClockMinutes(raw), clamped };
}

/**
 * Returns `(end - start)` in minutes for two `HH:mm` strings, or null if invalid.
 */
export function diffClockMinutes(startHm: string, endHm: string): number | null {
  const start = parseClockMinutes(startHm);
  const end = parseClockMinutes(endHm);
  if (start === null || end === null) return null;
  return end - start;
}

/**
 * Ensures `endHm` is never earlier than `startHm`.
 */
export function ensureClockEndNotBeforeStart(startHm: string, endHm: string): string {
  const diff = diffClockMinutes(startHm, endHm);
  if (diff !== null && diff < 0) return startHm;
  return endHm;
}

/**
 * Recomputes an `HH:mm` end time when the start time changes:
 * - If `nextStart` is empty, clears the end time.
 * - Preserves `activeDurationMinutes` if > 0.
 * - Otherwise preserves previous `end - start` if >= 0.
 * - Otherwise defaults to `nextStart + DEFAULT_DURATION_MINUTES` (clamped to `23:59`).
 */
export function recomputeClockEndForStartChange(
  prevStart: string,
  prevEnd: string,
  nextStart: string,
  activeDurationMinutes?: number | null
): { time: string; clamped: boolean } {
  if (!nextStart) return { time: "", clamped: false };
  if (parseClockMinutes(nextStart) === null) return { time: prevEnd, clamped: false };

  if (
    activeDurationMinutes !== null &&
    activeDurationMinutes !== undefined &&
    activeDurationMinutes > 0
  ) {
    return addMinutesToClockTime(nextStart, activeDurationMinutes);
  }

  const prevDiff = diffClockMinutes(prevStart, prevEnd);
  if (prevDiff !== null && prevDiff >= 0) {
    return addMinutesToClockTime(nextStart, prevDiff);
  }

  return addMinutesToClockTime(nextStart, DEFAULT_DURATION_MINUTES);
}
