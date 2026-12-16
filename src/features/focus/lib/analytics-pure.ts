import { DEFAULT_TIMEZONE, formatDateOnly } from "@/lib/timezone";
import type {
  FocusModeValue,
  FocusSessionStatusValue,
  FocusTargetTypeValue,
} from "./timer-math";

export interface FocusSessionRecord {
  id: string;
  mode: FocusModeValue;
  targetType: FocusTargetTypeValue;
  status: FocusSessionStatusValue;
  title: string;
  notes: string | null;
  focusRating: number | null;
  courseId: string | null;
  courseName?: string | null;
  taskId: string | null;
  assessmentId: string | null;
  projectId: string | null;
  dsaTopicId: string | null;
  dsaProblemId: string | null;
  plannedMinutes: number | null;
  completedCycles: number;
  startedAt: Date;
  endedAt: Date | null;
  durationSeconds: number;
  localDate: string; // YYYY-MM-DD
}

export interface FocusTargetBreakdownItem {
  key: string;
  label: string;
  targetType: FocusTargetTypeValue;
  minutes: number;
  sessions: number;
  sharePercent: number;
}

export interface FocusDailyPoint {
  date: string; // YYYY-MM-DD
  label: string;
  minutes: number;
  sessions: number;
}

export interface FocusHeatmapDay {
  date: string;
  minutes: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface FocusTimeBucket {
  id: "morning" | "afternoon" | "evening" | "night";
  label: string;
  hoursLabel: string;
  minutes: number;
  sessions: number;
  avgRating: number | null;
}

export interface FocusTaskEstimateComparison {
  taskId: string;
  title: string;
  estimatedMin: number;
  actualMin: number;
  deltaMin: number;
}

export interface FocusTodaySummary {
  todayMinutes: number;
  todaySessions: number;
  goalMinutes: number;
  goalPercent: number;
  streakDays: number;
  pomodoroCompletionRate: number | null;
  topTargetsToday: Array<{
    label: string;
    targetType: FocusTargetTypeValue;
    minutes: number;
  }>;
}

export interface FocusAnalyticsReport {
  rangeDays: number;
  totalMinutes: number;
  totalHours: number;
  completedSessions: number;
  cancelledSessions: number;
  completionRate: number | null;
  avgSessionMinutes: number;
  avgRating: number | null;
  dailyAvgMinutes: number;
  streakDays: number;
  longestStreak: number;
  byTargetType: FocusTargetBreakdownItem[];
  bySubject: FocusTargetBreakdownItem[];
  dailySeries: FocusDailyPoint[];
  heatmapDays: FocusHeatmapDay[];
  timeBuckets: FocusTimeBucket[];
  hourlyMinutes: number[]; // length 24
  estimatedVsActual: FocusTaskEstimateComparison[];
}

const TARGET_TYPE_LABELS: Record<FocusTargetTypeValue, string> = {
  course: "Subjects",
  assessment: "Assignments & Exams",
  task: "Tasks",
  dsa: "DSA Practice",
  project: "Projects",
  general: "General Study",
};

function addDaysStr(dateOnly: string, deltaDays: number): string {
  const [y, m, d] = dateOnly.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function getLocalHour(date: Date, timezone: string): number {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone || DEFAULT_TIMEZONE,
      hour: "2-digit",
      hour12: false,
    }).formatToParts(date);
    const raw = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
    return raw === 24 ? 0 : raw;
  } catch {
    return date.getHours();
  }
}

export function computeFocusStreaks(
  completedSessions: FocusSessionRecord[],
  todayStr: string
): { currentStreak: number; longestStreak: number } {
  const activeDates = new Set<string>();
  for (const s of completedSessions) {
    if (s.status === "completed" && s.durationSeconds >= 60) {
      activeDates.add(s.localDate);
    }
  }
  if (activeDates.size === 0) {
    return { currentStreak: 0, longestStreak: 0 };
  }

  let currentStreak = 0;
  let cursor = activeDates.has(todayStr) ? todayStr : addDaysStr(todayStr, -1);
  while (activeDates.has(cursor) && currentStreak < 3650) {
    currentStreak += 1;
    cursor = addDaysStr(cursor, -1);
  }

  const sorted = Array.from(activeDates).sort();
  let longestStreak = 0;
  let run = 0;
  let prev: string | null = null;
  for (const d of sorted) {
    if (prev && addDaysStr(prev, 1) === d) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longestStreak) longestStreak = run;
    prev = d;
  }

  return { currentStreak, longestStreak };
}

export function computeTodayFocusSummary(
  sessions: FocusSessionRecord[],
  todayStr: string,
  goalMinutes: number = 120
): FocusTodaySummary {
  const safeGoal = Math.max(15, goalMinutes);
  const completed = sessions.filter((s) => s.status === "completed");
  const todayCompleted = completed.filter((s) => s.localDate === todayStr);
  const todayPomodoros = sessions.filter(
    (s) =>
      s.localDate === todayStr &&
      s.mode === "pomodoro" &&
      (s.status === "completed" || s.status === "cancelled")
  );
  const todayPomodorosDone = todayPomodoros.filter((s) => s.status === "completed");

  const todaySeconds = todayCompleted.reduce((acc, s) => acc + s.durationSeconds, 0);
  const todayMinutes = Math.round(todaySeconds / 60);
  const goalPercent = Math.min(100, Math.round((todayMinutes / safeGoal) * 100));

  const targetMap = new Map<
    string,
    { label: string; targetType: FocusTargetTypeValue; seconds: number }
  >();
  for (const s of todayCompleted) {
    const label = s.courseName || s.title;
    const key = `${s.targetType}:${label}`;
    const prev = targetMap.get(key) ?? {
      label,
      targetType: s.targetType,
      seconds: 0,
    };
    prev.seconds += s.durationSeconds;
    targetMap.set(key, prev);
  }

  const topTargetsToday = Array.from(targetMap.values())
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, 4)
    .map((t) => ({
      label: t.label,
      targetType: t.targetType,
      minutes: Math.round(t.seconds / 60),
    }))
    .filter((t) => t.minutes > 0);

  const { currentStreak } = computeFocusStreaks(completed, todayStr);

  return {
    todayMinutes,
    todaySessions: todayCompleted.length,
    goalMinutes: safeGoal,
    goalPercent,
    streakDays: currentStreak,
    pomodoroCompletionRate:
      todayPomodoros.length > 0
        ? Math.round((todayPomodorosDone.length / todayPomodoros.length) * 100)
        : null,
    topTargetsToday,
  };
}

export function computeFocusAnalytics(input: {
  sessions: FocusSessionRecord[];
  rangeDays: number;
  todayStr: string;
  dailyGoalMinutes: number;
  timezone?: string;
  taskEstimates?: Array<{ id: string; title: string; estimatedDuration: number | null }>;
}): FocusAnalyticsReport {
  const tz = input.timezone || DEFAULT_TIMEZONE;
  const rangeStart = addDaysStr(input.todayStr, -(input.rangeDays - 1));
  const inRange = input.sessions.filter(
    (s) => s.localDate >= rangeStart && s.localDate <= input.todayStr
  );
  const completed = inRange.filter((s) => s.status === "completed");
  const cancelled = inRange.filter((s) => s.status === "cancelled");

  const totalSeconds = completed.reduce((acc, s) => acc + s.durationSeconds, 0);
  const totalMinutes = Math.round(totalSeconds / 60);
  const totalHours = Math.round((totalMinutes / 60) * 10) / 10;

  const finishedCount = completed.length + cancelled.length;
  const completionRate =
    finishedCount > 0 ? Math.round((completed.length / finishedCount) * 100) : null;
  const avgSessionMinutes =
    completed.length > 0 ? Math.round(totalMinutes / completed.length) : 0;

  const rated = completed.filter(
    (s) => typeof s.focusRating === "number" && s.focusRating >= 1 && s.focusRating <= 5
  );
  const avgRating =
    rated.length > 0
      ? Math.round(
          (rated.reduce((acc, s) => acc + (s.focusRating ?? 0), 0) / rated.length) * 10
        ) / 10
      : null;

  const dailyAvgMinutes = Math.round(totalMinutes / Math.max(1, input.rangeDays));
  const { currentStreak, longestStreak } = computeFocusStreaks(
    input.sessions.filter((s) => s.status === "completed"),
    input.todayStr
  );

  // Breakdown by targetType
  const typeMap = new Map<FocusTargetTypeValue, { seconds: number; sessions: number }>();
  const subjectMap = new Map<
    string,
    { label: string; targetType: FocusTargetTypeValue; seconds: number; sessions: number }
  >();

  const dailySecondsMap = new Map<string, { seconds: number; sessions: number }>();
  const hourlySeconds = new Array<number>(24).fill(0);
  const bucketAcc: Record<
    FocusTimeBucket["id"],
    { seconds: number; sessions: number; ratingSum: number; ratingCount: number }
  > = {
    morning: { seconds: 0, sessions: 0, ratingSum: 0, ratingCount: 0 },
    afternoon: { seconds: 0, sessions: 0, ratingSum: 0, ratingCount: 0 },
    evening: { seconds: 0, sessions: 0, ratingSum: 0, ratingCount: 0 },
    night: { seconds: 0, sessions: 0, ratingSum: 0, ratingCount: 0 },
  };

  for (const s of completed) {
    const prevType = typeMap.get(s.targetType) ?? { seconds: 0, sessions: 0 };
    prevType.seconds += s.durationSeconds;
    prevType.sessions += 1;
    typeMap.set(s.targetType, prevType);

    const subjectKey =
      s.targetType === "dsa"
        ? "dsa"
        : s.courseId
          ? `course:${s.courseId}`
          : `${s.targetType}:${s.title}`;
    const subjectLabel =
      s.targetType === "dsa"
        ? "DSA Practice"
        : s.courseName || s.title || TARGET_TYPE_LABELS[s.targetType];
    const prevSub = subjectMap.get(subjectKey) ?? {
      label: subjectLabel,
      targetType: s.targetType,
      seconds: 0,
      sessions: 0,
    };
    prevSub.seconds += s.durationSeconds;
    prevSub.sessions += 1;
    subjectMap.set(subjectKey, prevSub);

    const prevDay = dailySecondsMap.get(s.localDate) ?? { seconds: 0, sessions: 0 };
    prevDay.seconds += s.durationSeconds;
    prevDay.sessions += 1;
    dailySecondsMap.set(s.localDate, prevDay);

    const hr = getLocalHour(s.startedAt, tz);
    hourlySeconds[hr] += s.durationSeconds;
    const bucketId: FocusTimeBucket["id"] =
      hr >= 5 && hr < 12
        ? "morning"
        : hr >= 12 && hr < 17
          ? "afternoon"
          : hr >= 17 && hr < 21
            ? "evening"
            : "night";
    bucketAcc[bucketId].seconds += s.durationSeconds;
    bucketAcc[bucketId].sessions += 1;
    if (typeof s.focusRating === "number") {
      bucketAcc[bucketId].ratingSum += s.focusRating;
      bucketAcc[bucketId].ratingCount += 1;
    }
  }

  const byTargetType: FocusTargetBreakdownItem[] = Array.from(typeMap.entries())
    .map(([targetType, val]) => {
      const mins = Math.round(val.seconds / 60);
      return {
        key: targetType,
        label: TARGET_TYPE_LABELS[targetType],
        targetType,
        minutes: mins,
        sessions: val.sessions,
        sharePercent: totalMinutes > 0 ? Math.round((mins / totalMinutes) * 100) : 0,
      };
    })
    .sort((a, b) => b.minutes - a.minutes);

  const bySubject: FocusTargetBreakdownItem[] = Array.from(subjectMap.entries())
    .map(([key, val]) => {
      const mins = Math.round(val.seconds / 60);
      return {
        key,
        label: val.label,
        targetType: val.targetType,
        minutes: mins,
        sessions: val.sessions,
        sharePercent: totalMinutes > 0 ? Math.round((mins / totalMinutes) * 100) : 0,
      };
    })
    .sort((a, b) => b.minutes - a.minutes)
    .slice(0, 10);

  const dailySeries: FocusDailyPoint[] = [];
  for (let i = 0; i < input.rangeDays; i++) {
    const date = addDaysStr(rangeStart, i);
    const d = dailySecondsMap.get(date);
    dailySeries.push({
      date,
      label: date.slice(5), // MM-DD
      minutes: d ? Math.round(d.seconds / 60) : 0,
      sessions: d?.sessions ?? 0,
    });
  }

  // 84-day heatmap across all available sessions
  const allDailyMap = new Map<string, number>();
  for (const s of input.sessions) {
    if (s.status !== "completed") continue;
    allDailyMap.set(s.localDate, (allDailyMap.get(s.localDate) ?? 0) + s.durationSeconds);
  }
  const safeGoal = Math.max(30, input.dailyGoalMinutes);
  const heatmapStart = addDaysStr(input.todayStr, -83);
  const heatmapDays: FocusHeatmapDay[] = [];
  for (let i = 0; i < 84; i++) {
    const date = addDaysStr(heatmapStart, i);
    const mins = Math.round((allDailyMap.get(date) ?? 0) / 60);
    const ratio = mins / safeGoal;
    const level: 0 | 1 | 2 | 3 | 4 =
      mins <= 0 ? 0 : ratio < 0.35 ? 1 : ratio < 0.7 ? 2 : ratio < 1 ? 3 : 4;
    heatmapDays.push({ date, minutes: mins, level });
  }

  const timeBuckets: FocusTimeBucket[] = [
    { id: "morning", label: "Morning", hoursLabel: "5 AM – 12 PM" },
    { id: "afternoon", label: "Afternoon", hoursLabel: "12 PM – 5 PM" },
    { id: "evening", label: "Evening", hoursLabel: "5 PM – 9 PM" },
    { id: "night", label: "Night", hoursLabel: "9 PM – 5 AM" },
  ].map((meta) => {
    const acc = bucketAcc[meta.id as FocusTimeBucket["id"]];
    return {
      id: meta.id as FocusTimeBucket["id"],
      label: meta.label,
      hoursLabel: meta.hoursLabel,
      minutes: Math.round(acc.seconds / 60),
      sessions: acc.sessions,
      avgRating:
        acc.ratingCount > 0
          ? Math.round((acc.ratingSum / acc.ratingCount) * 10) / 10
          : null,
    };
  });

  const hourlyMinutes = hourlySeconds.map((sec) => Math.round(sec / 60));

  // Estimated vs actual per task
  const taskActualSeconds = new Map<string, { title: string; seconds: number }>();
  for (const s of input.sessions) {
    if (s.status !== "completed" || !s.taskId) continue;
    const prev = taskActualSeconds.get(s.taskId) ?? { title: s.title, seconds: 0 };
    prev.seconds += s.durationSeconds;
    taskActualSeconds.set(s.taskId, prev);
  }
  const estimatedVsActual: FocusTaskEstimateComparison[] = [];
  for (const t of input.taskEstimates ?? []) {
    if (!t.estimatedDuration || t.estimatedDuration <= 0) continue;
    const logged = taskActualSeconds.get(t.id);
    if (!logged || logged.seconds <= 0) continue;
    const actualMin = Math.round(logged.seconds / 60);
    estimatedVsActual.push({
      taskId: t.id,
      title: t.title,
      estimatedMin: t.estimatedDuration,
      actualMin,
      deltaMin: actualMin - t.estimatedDuration,
    });
  }
  estimatedVsActual.sort((a, b) => Math.abs(b.deltaMin) - Math.abs(a.deltaMin));

  return {
    rangeDays: input.rangeDays,
    totalMinutes,
    totalHours,
    completedSessions: completed.length,
    cancelledSessions: cancelled.length,
    completionRate,
    avgSessionMinutes,
    avgRating,
    dailyAvgMinutes,
    streakDays: currentStreak,
    longestStreak,
    byTargetType,
    bySubject,
    dailySeries,
    heatmapDays,
    timeBuckets,
    hourlyMinutes,
    estimatedVsActual: estimatedVsActual.slice(0, 8),
  };
}

export function normalizeFocusSessionRow(row: {
  id: string;
  mode: string;
  targetType: string;
  status: string;
  title: string;
  notes: string | null;
  focusRating: number | null;
  courseId: string | null;
  course?: { name: string } | null;
  taskId: string | null;
  assessmentId: string | null;
  projectId: string | null;
  dsaTopicId: string | null;
  dsaProblemId: string | null;
  plannedMinutes: number | null;
  completedCycles: number;
  startedAt: Date;
  endedAt: Date | null;
  durationSeconds: number;
  localDate: Date;
}): FocusSessionRecord {
  return {
    id: row.id,
    mode: row.mode as FocusModeValue,
    targetType: row.targetType as FocusTargetTypeValue,
    status: row.status as FocusSessionStatusValue,
    title: row.title,
    notes: row.notes,
    focusRating: row.focusRating,
    courseId: row.courseId,
    courseName: row.course?.name ?? null,
    taskId: row.taskId,
    assessmentId: row.assessmentId,
    projectId: row.projectId,
    dsaTopicId: row.dsaTopicId,
    dsaProblemId: row.dsaProblemId,
    plannedMinutes: row.plannedMinutes,
    completedCycles: row.completedCycles,
    startedAt: row.startedAt,
    endedAt: row.endedAt,
    durationSeconds: row.durationSeconds,
    localDate: formatDateOnly(row.localDate),
  };
}
