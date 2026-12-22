import { addDaysToDateStr } from "@/lib/timezone";

export interface HeatmapCell {
  dateStr: string;
  value: number;
  level: 0 | 1 | 2 | 3 | 4;
  isToday: boolean;
}

export interface HeatmapMonthLabel {
  label: string;
  colIndex: number;
}

export interface HeatmapStats {
  total: number;
  activeDays: number;
  totalDays: number;
  consistencyPercent: number;
  currentStreak: number;
  longestStreak: number;
  avgPerActiveDay: number;
}

export interface HeatmapCalendarGrid {
  weeks: Array<Array<HeatmapCell | null>>;
  monthLabels: HeatmapMonthLabel[];
  weekdayLabels: string[];
  stats: HeatmapStats;
}

const DEFAULT_THRESHOLDS: readonly [number, number, number, number] = [1, 3, 5, 7];

const WEEKDAY_LABELS_MON = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const WEEKDAY_LABELS_SUN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function getHeatmapIntensityLevel(
  value: number,
  thresholds: readonly [number, number, number, number] = DEFAULT_THRESHOLDS
): 0 | 1 | 2 | 3 | 4 {
  if (value <= 0) return 0;
  if (value < thresholds[1]) return 1;
  if (value < thresholds[2]) return 2;
  if (value < thresholds[3]) return 3;
  return 4;
}

/**
 * Parses YYYY-MM-DD in UTC and returns day-of-week index aligned to weekStartsOn.
 */
function getAlignedDayOfWeek(dateStr: string, weekStartsOn: 0 | 1): number {
  const [y, m, d] = dateStr.slice(0, 10).split("-").map(Number);
  const utcDow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun..6=Sat
  return weekStartsOn === 1 ? (utcDow + 6) % 7 : utcDow;
}

function getShortMonthLabel(dateStr: string): string {
  const [y, m, d] = dateStr.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    month: "short",
    timeZone: "UTC",
  });
}

export function formatHeatmapDateLabel(dateStr: string): string {
  const [y, m, d] = dateStr.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Pure calendar-week heatmap builder inspired by mokkiebear/heatmap-tracker:
 * - True calendar-week columns padded with leading/trailing null cells so every row is a fixed weekday
 * - Collision-free month header labels anchored to the column where each month begins
 * - Exact window statistics (total, active days, consistency %, current/longest streak, avg/active day)
 */
export function buildHeatmapCalendar(params: {
  todayStr: string;
  windowDays: number;
  activityMap: Record<string, number>;
  weekStartsOn?: 0 | 1;
  thresholds?: readonly [number, number, number, number];
  /**
   * Optional custom predicate for streak qualification (e.g., Duo Streak requires >= 2).
   * Defaults to `(value) => value > 0`.
   */
  isStreakDay?: (value: number) => boolean;
}): HeatmapCalendarGrid {
  const {
    todayStr,
    windowDays,
    activityMap,
    weekStartsOn = 1,
    thresholds = DEFAULT_THRESHOLDS,
    isStreakDay = (v: number) => v > 0,
  } = params;

  const safeDays = Math.max(1, Math.floor(windowDays));
  const startStr = addDaysToDateStr(todayStr, -(safeDays - 1));
  const leadingPad = getAlignedDayOfWeek(startStr, weekStartsOn);

  const weeks: Array<Array<HeatmapCell | null>> = [];
  let currentWeek: Array<HeatmapCell | null> = Array.from(
    { length: leadingPad },
    () => null
  );

  let total = 0;
  let activeDays = 0;
  let longestStreak = 0;
  let runningStreak = 0;

  for (let i = 0; i < safeDays; i++) {
    const dateStr = addDaysToDateStr(startStr, i);
    const rawValue = activityMap[dateStr] ?? 0;
    const value = Number.isFinite(rawValue) && rawValue > 0 ? rawValue : 0;

    if (value > 0) {
      total += value;
      activeDays += 1;
    }

    if (isStreakDay(value)) {
      runningStreak += 1;
      if (runningStreak > longestStreak) longestStreak = runningStreak;
    } else {
      runningStreak = 0;
    }

    currentWeek.push({
      dateStr,
      value,
      level: getHeatmapIntensityLevel(value, thresholds),
      isToday: dateStr === todayStr,
    });

    if (currentWeek.length === 7) {
      weeks.push(currentWeek);
      currentWeek = [];
    }
  }

  if (currentWeek.length > 0) {
    while (currentWeek.length < 7) currentWeek.push(null);
    weeks.push(currentWeek);
  }

  // Current streak: keep alive from yesterday if today has no qualifying activity yet
  let currentStreak = 0;
  let cursor = isStreakDay(activityMap[todayStr] ?? 0)
    ? todayStr
    : addDaysToDateStr(todayStr, -1);
  for (let i = 0; i < safeDays; i++) {
    if (cursor < startStr) break;
    if (isStreakDay(activityMap[cursor] ?? 0)) {
      currentStreak += 1;
      cursor = addDaysToDateStr(cursor, -1);
    } else {
      break;
    }
  }

  // Month labels aligned to the column containing the 1st of each month (or col 0 for start month)
  const monthLabels: HeatmapMonthLabel[] = [];
  let lastMonthKey = "";
  let lastLabelCol = -3;

  weeks.forEach((week, colIndex) => {
    const firstValid = week.find((c): c is HeatmapCell => c !== null);
    if (!firstValid) return;

    const monthStartCell = week.find((c) => c !== null && c.dateStr.endsWith("-01"));
    const targetCell = colIndex === 0 ? firstValid : monthStartCell;
    if (!targetCell) return;

    const monthKey = targetCell.dateStr.slice(0, 7);
    if (monthKey === lastMonthKey) return;
    if (colIndex - lastLabelCol < 2 && colIndex !== 0) return;

    monthLabels.push({
      label: getShortMonthLabel(targetCell.dateStr),
      colIndex,
    });
    lastMonthKey = monthKey;
    lastLabelCol = colIndex;
  });

  const consistencyPercent = Math.round((activeDays / safeDays) * 100);
  const avgPerActiveDay = activeDays > 0 ? Math.round((total / activeDays) * 10) / 10 : 0;

  return {
    weeks,
    monthLabels,
    weekdayLabels: weekStartsOn === 1 ? WEEKDAY_LABELS_MON : WEEKDAY_LABELS_SUN,
    stats: {
      total,
      activeDays,
      totalDays: safeDays,
      consistencyPercent,
      currentStreak,
      longestStreak,
      avgPerActiveDay,
    },
  };
}

export interface MonthHeatmapCell extends HeatmapCell {
  dayOfMonth: number;
  isFuture: boolean;
}

export interface MonthHeatmapGrid {
  monthKey: string; // YYYY-MM
  monthLabel: string; // e.g. "December 2026"
  daysInMonth: number;
  weekdayLabels: string[];
  /** Flat row-major list of 7-column calendar cells (leading/trailing nulls pad weeks) */
  cells: Array<MonthHeatmapCell | null>;
  stats: HeatmapStats;
}

/** Shifts a YYYY-MM key by deltaMonths (positive or negative). */
export function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const [y, m] = monthKey.slice(0, 7).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function formatMonthHeading(monthKey: string): string {
  const [y, m] = monthKey.slice(0, 7).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Builds an exact calendar-month heatmap grid (28–31 days, 7 columns Mon–Sun or Sun–Sat).
 * Guarantees true 1:1 square cells with zero horizontal overflow on mobile and half-width cards,
 * and clearly flags `isToday` regardless of which week/day today falls on.
 */
export function buildMonthHeatmapCalendar(params: {
  monthKey: string; // YYYY-MM
  todayStr: string; // YYYY-MM-DD
  activityMap: Record<string, number>;
  weekStartsOn?: 0 | 1;
  thresholds?: readonly [number, number, number, number];
  isStreakDay?: (value: number) => boolean;
}): MonthHeatmapGrid {
  const {
    monthKey,
    todayStr,
    activityMap,
    weekStartsOn = 1,
    thresholds = DEFAULT_THRESHOLDS,
    isStreakDay = (v: number) => v > 0,
  } = params;

  const [y, m] = monthKey.slice(0, 7).split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const firstDateStr = `${y}-${String(m).padStart(2, "0")}-01`;
  const leadingPad = getAlignedDayOfWeek(firstDateStr, weekStartsOn);

  const cells: Array<MonthHeatmapCell | null> = Array.from(
    { length: leadingPad },
    () => null
  );

  let total = 0;
  let activeDays = 0;
  let elapsedDays = 0;
  let longestStreak = 0;
  let runningStreak = 0;
  let currentStreak = 0;

  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const isFuture = dateStr > todayStr;
    const rawValue = isFuture ? 0 : (activityMap[dateStr] ?? 0);
    const value = Number.isFinite(rawValue) && rawValue > 0 ? rawValue : 0;

    if (!isFuture) {
      elapsedDays += 1;
      if (value > 0) {
        total += value;
        activeDays += 1;
      }
      if (isStreakDay(value)) {
        runningStreak += 1;
        if (runningStreak > longestStreak) longestStreak = runningStreak;
      } else {
        runningStreak = 0;
      }
    }

    cells.push({
      dateStr,
      dayOfMonth: day,
      value,
      level: isFuture ? 0 : getHeatmapIntensityLevel(value, thresholds),
      isToday: dateStr === todayStr,
      isFuture,
    });
  }

  while (cells.length % 7 !== 0) {
    cells.push(null);
  }

  // Current streak within the month (or up to today if viewing current month)
  const monthPrefix = monthKey.slice(0, 7);
  const endCursorStr =
    todayStr.slice(0, 7) === monthPrefix
      ? todayStr
      : `${y}-${String(m).padStart(2, "0")}-${String(daysInMonth).padStart(2, "0")}`;
  if (endCursorStr <= todayStr) {
    let cursor = isStreakDay(activityMap[endCursorStr] ?? 0)
      ? endCursorStr
      : addDaysToDateStr(endCursorStr, -1);
    while (cursor >= firstDateStr) {
      if (isStreakDay(activityMap[cursor] ?? 0)) {
        currentStreak += 1;
        cursor = addDaysToDateStr(cursor, -1);
      } else {
        break;
      }
    }
  }

  const denom = Math.max(1, elapsedDays);
  const consistencyPercent = elapsedDays > 0 ? Math.round((activeDays / denom) * 100) : 0;
  const avgPerActiveDay = activeDays > 0 ? Math.round((total / activeDays) * 10) / 10 : 0;

  return {
    monthKey: monthPrefix,
    monthLabel: formatMonthHeading(monthPrefix),
    daysInMonth,
    weekdayLabels: weekStartsOn === 1 ? WEEKDAY_LABELS_MON : WEEKDAY_LABELS_SUN,
    cells,
    stats: {
      total,
      activeDays,
      totalDays: elapsedDays > 0 ? elapsedDays : daysInMonth,
      consistencyPercent,
      currentStreak,
      longestStreak,
      avgPerActiveDay,
    },
  };
}
