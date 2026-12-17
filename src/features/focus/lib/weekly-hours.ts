import { addDaysToDateStr, formatDateOnly } from "@/lib/timezone";

export interface WeeklyFocusSessionInput {
  localDate: string;
  durationSeconds: number;
  status?: string;
}

export interface WeeklyDayBar {
  dateStr: string;
  dayLetter: string;
  seconds: number;
  hoursLabel: string;
  isToday: boolean;
}

export interface WeeklyFocusHoursSummary {
  weekStartStr: string;
  weekEndStr: string;
  rangeLabel: string;
  totalSeconds: number;
  avgDailySeconds: number;
  totalFormatted: string;
  avgDailyFormatted: string;
  yAxisMaxHours: number;
  yAxisMidHours: number;
  days: WeeklyDayBar[];
}

const WEEKDAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"] as const;

export function formatHoursMinutesShort(totalSeconds: number): string {
  const totalMinutes = Math.round(Math.max(0, totalSeconds) / 60);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return `${hours}h ${mins}m`;
}

export function formatBarHourColon(totalSeconds: number): string {
  const totalMinutes = Math.round(Math.max(0, totalSeconds) / 60);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return `${hours}:${String(mins).padStart(2, "0")}`;
}

export function getMondayOfWeek(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay(); // 0 = Sun, 1 = Mon, ...
  const diffToMon = day === 0 ? -6 : 1 - day;
  return addDaysToDateStr(dateStr, diffToMon);
}

export function formatWeekRangeLabel(
  startDateStr: string,
  endDateStr: string
): string {
  const [sy, sm, sd] = startDateStr.split("-").map(Number);
  const [ey, em, ed] = endDateStr.split("-").map(Number);
  const sDate = new Date(Date.UTC(sy, sm - 1, sd));
  const eDate = new Date(Date.UTC(ey, em - 1, ed));

  const sMonth = sDate.toLocaleDateString("en-US", {
    month: "long",
    timeZone: "UTC",
  });
  const eMonth = eDate.toLocaleDateString("en-US", {
    month: "long",
    timeZone: "UTC",
  });

  if (sy === ey && sm === em) {
    return `${sMonth} ${sd}–${ed}`;
  }
  const sShort = sDate.toLocaleDateString("en-US", {
    month: "short",
    timeZone: "UTC",
  });
  const eShort = eDate.toLocaleDateString("en-US", {
    month: "short",
    timeZone: "UTC",
  });
  return `${sShort} ${sd}–${eShort} ${ed}`;
}

function pickYAxisScale(maxDaySeconds: number): { maxHours: number; midHours: number } {
  const maxHours = maxDaySeconds / 3600;
  if (maxHours <= 2) return { maxHours: 2, midHours: 1 };
  if (maxHours <= 4) return { maxHours: 4, midHours: 2 };
  if (maxHours <= 6) return { maxHours: 6, midHours: 3 };
  if (maxHours <= 10) return { maxHours: 10, midHours: 5 };
  if (maxHours <= 12) return { maxHours: 12, midHours: 6 };
  const evenCeil = Math.ceil(maxHours / 2) * 2;
  return { maxHours: evenCeil, midHours: evenCeil / 2 };
}

export function computeWeeklyFocusHours({
  sessions,
  todayStr,
  weekOffset = 0,
}: {
  sessions: WeeklyFocusSessionInput[];
  todayStr: string;
  weekOffset?: number;
}): WeeklyFocusHoursSummary {
  const currentMonday = getMondayOfWeek(todayStr);
  const weekStartStr = addDaysToDateStr(currentMonday, weekOffset * 7);
  const weekEndStr = addDaysToDateStr(weekStartStr, 6);

  const byDate = new Map<string, number>();
  for (const s of sessions) {
    if (s.status && s.status !== "completed") continue;
    if (!s.localDate || s.durationSeconds <= 0) continue;
    const key = formatDateOnly(s.localDate);
    if (key < weekStartStr || key > weekEndStr) continue;
    byDate.set(key, (byDate.get(key) ?? 0) + s.durationSeconds);
  }

  let totalSeconds = 0;
  let maxDaySeconds = 0;
  const days: WeeklyDayBar[] = WEEKDAY_LETTERS.map((dayLetter, idx) => {
    const dateStr = addDaysToDateStr(weekStartStr, idx);
    const seconds = byDate.get(dateStr) ?? 0;
    totalSeconds += seconds;
    if (seconds > maxDaySeconds) maxDaySeconds = seconds;
    return {
      dateStr,
      dayLetter,
      seconds,
      hoursLabel: formatBarHourColon(seconds),
      isToday: dateStr === todayStr,
    };
  });

  const avgDailySeconds = Math.round(totalSeconds / 7);
  const scale = pickYAxisScale(maxDaySeconds);

  return {
    weekStartStr,
    weekEndStr,
    rangeLabel: formatWeekRangeLabel(weekStartStr, weekEndStr),
    totalSeconds,
    avgDailySeconds,
    totalFormatted: formatHoursMinutesShort(totalSeconds),
    avgDailyFormatted: `${formatHoursMinutesShort(avgDailySeconds)} / day`,
    yAxisMaxHours: scale.maxHours,
    yAxisMidHours: scale.midHours,
    days,
  };
}
