import {
  addDaysToDateStr,
  formatDateOnly,
  getTodayInTimezone,
} from "@/lib/timezone";
import type {
  PartnerDsaActivityItem,
  PartnerFocusSessionItem,
  PartnerRoutineCompletionItem,
  PartnerRoutineItem,
  PartnerTaskItem,
} from "../types";

export interface DailyPersonSummary {
  dateStr: string;
  todosDone: number;
  todosLeft: number;
  todosTotal: number;
  routinesDone: number;
  routinesLeft: number;
  routinesTotal: number;
  habitsDone: number;
  habitsLeft: number;
  habitsTotal: number;
  focusMinutes: number;
  focusSessionsCount: number;
  totalDone: number;
  totalLeft: number;
}

export interface HeatmapDayBreakdown {
  todos: number;
  routines: number;
  habits: number;
  focusMinutes: number;
  dsa?: number;
  total: number;
}

export interface PersonHeatmapData {
  activityMap: Record<string, number>;
  breakdown: Record<string, HeatmapDayBreakdown>;
  currentStreak: number;
  longestStreak: number;
}

export interface PartnerHeatmapsResult {
  mine: PersonHeatmapData;
  partner: PersonHeatmapData;
  duoMap: Record<string, number>;
  duoStreak: number;
  daysTogether: number;
}

export type HeatmapCategoryFilter = "all" | "todos" | "routines" | "habits" | "focus" | "dsa";

const JS_DOW_CODES = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"] as const;

export function getDayCodeForDateStr(dateStr: string): string {
  const [y, m, d] = dateStr.slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return JS_DOW_CODES[dt.getUTCDay()];
}

export function isRoutineScheduledOnDate(
  routine: Pick<PartnerRoutineItem, "activeDays">,
  dateStr: string
): boolean {
  if (!routine.activeDays || routine.activeDays.length === 0) return true;
  const code = getDayCodeForDateStr(dateStr);
  return routine.activeDays.includes(code);
}

/**
 * Computes current streak (consecutive scheduled days completed walking back from todayStr)
 * and last-7-days status dots for a single routine or habit.
 */
export function computeRoutineStreakAndWeekDots(
  routine: Pick<PartnerRoutineItem, "id" | "activeDays" | "targetValue">,
  completionsForRoutine: Map<string, number>,
  todayStr: string
): {
  currentStreak: number;
  completedToday: boolean;
  todayValue: number;
  weekDots: Array<{ dateStr: string; dayLetter: string; done: boolean; scheduled: boolean }>;
} {
  const target = Math.max(1, routine.targetValue ?? 1);
  const todayVal = completionsForRoutine.get(todayStr) ?? 0;
  const completedToday = todayVal >= target;

  let streak = 0;
  let cursor = completedToday ? todayStr : addDaysToDateStr(todayStr, -1);

  for (let i = 0; i < 365; i++) {
    const scheduled = isRoutineScheduledOnDate(routine, cursor);
    if (!scheduled) {
      cursor = addDaysToDateStr(cursor, -1);
      continue;
    }
    const val = completionsForRoutine.get(cursor) ?? 0;
    if (val >= target) {
      streak += 1;
      cursor = addDaysToDateStr(cursor, -1);
    } else {
      break;
    }
  }

  const weekDots: Array<{
    dateStr: string;
    dayLetter: string;
    done: boolean;
    scheduled: boolean;
  }> = [];
  for (let offset = 6; offset >= 0; offset--) {
    const ds = addDaysToDateStr(todayStr, -offset);
    const code = getDayCodeForDateStr(ds);
    const scheduled = isRoutineScheduledOnDate(routine, ds);
    const done = (completionsForRoutine.get(ds) ?? 0) >= target;
    weekDots.push({
      dateStr: ds,
      dayLetter: code[0],
      done,
      scheduled,
    });
  }

  return {
    currentStreak: streak,
    completedToday,
    todayValue: todayVal,
    weekDots,
  };
}

/**
 * Builds a fast O(1) lookup: routineId -> Map<YYYY-MM-DD, value>.
 */
export function buildCompletionsLookup(
  completions: PartnerRoutineCompletionItem[]
): Map<string, Map<string, number>> {
  const map = new Map<string, Map<string, number>>();
  for (const c of completions) {
    let byDate = map.get(c.routineId);
    if (!byDate) {
      byDate = new Map();
      map.set(c.routineId, byDate);
    }
    const dateKey = formatDateOnly(c.date);
    byDate.set(dateKey, Math.max(byDate.get(dateKey) ?? 0, c.value ?? 1));
  }
  return map;
}

/**
 * Computes a single person's Done vs Left summary for a target dateStr.
 */
export function computePersonDailySummary(params: {
  dateStr: string;
  timezone: string;
  tasks: PartnerTaskItem[];
  routines: PartnerRoutineItem[];
  completionsByRoutine: Map<string, Map<string, number>>;
  focusSessions: PartnerFocusSessionItem[];
}): DailyPersonSummary {
  const { dateStr, timezone, tasks, routines, completionsByRoutine, focusSessions } = params;

  let todosDone = 0;
  let todosLeft = 0;

  for (const t of tasks) {
    const dueKey = t.dueDate ? formatDateOnly(t.dueDate) : null;
    const completedKey = t.completedAt
      ? getTodayInTimezone(timezone, new Date(t.completedAt))
      : null;

    if (t.status === "done") {
      if (completedKey === dateStr) {
        todosDone += 1;
      }
    } else {
      // Open tasks due on or before dateStr, or unscheduled open tasks on today
      if (!dueKey || dueKey <= dateStr) {
        todosLeft += 1;
      }
    }
  }

  let routinesDone = 0;
  let routinesLeft = 0;
  let habitsDone = 0;
  let habitsLeft = 0;

  for (const r of routines) {
    if (!isRoutineScheduledOnDate(r, dateStr)) continue;
    const target = Math.max(1, r.targetValue ?? 1);
    const val = completionsByRoutine.get(r.id)?.get(dateStr) ?? 0;
    const isDone = val >= target;
    if (r.kind === "habit") {
      if (isDone) habitsDone += 1;
      else habitsLeft += 1;
    } else {
      if (isDone) routinesDone += 1;
      else routinesLeft += 1;
    }
  }

  let focusSeconds = 0;
  let focusSessionsCount = 0;
  for (const fs of focusSessions) {
    if (fs.status === "completed" && formatDateOnly(fs.localDate) === dateStr) {
      focusSeconds += fs.durationSeconds;
      focusSessionsCount += 1;
    }
  }

  const focusMinutes = Math.round(focusSeconds / 60);
  const totalDone = todosDone + routinesDone + habitsDone;
  const totalLeft = todosLeft + routinesLeft + habitsLeft;

  return {
    dateStr,
    todosDone,
    todosLeft,
    todosTotal: todosDone + todosLeft,
    routinesDone,
    routinesLeft,
    routinesTotal: routinesDone + routinesLeft,
    habitsDone,
    habitsLeft,
    habitsTotal: habitsDone + habitsLeft,
    focusMinutes,
    focusSessionsCount,
    totalDone,
    totalLeft,
  };
}

function computeStreaksFromMap(
  activityMap: Record<string, number>,
  todayStr: string,
  windowDays: number
): { currentStreak: number; longestStreak: number } {
  let currentStreak = 0;
  const hasToday = (activityMap[todayStr] ?? 0) > 0;
  let cursor = hasToday ? todayStr : addDaysToDateStr(todayStr, -1);

  for (let i = 0; i < windowDays; i++) {
    if ((activityMap[cursor] ?? 0) > 0) {
      currentStreak += 1;
      cursor = addDaysToDateStr(cursor, -1);
    } else {
      break;
    }
  }

  let longestStreak = 0;
  let running = 0;
  for (let i = windowDays - 1; i >= 0; i--) {
    const ds = addDaysToDateStr(todayStr, -i);
    if ((activityMap[ds] ?? 0) > 0) {
      running += 1;
      if (running > longestStreak) longestStreak = running;
    } else {
      running = 0;
    }
  }

  return { currentStreak, longestStreak };
}

function aggregateSinglePersonHeatmap(params: {
  todayStr: string;
  windowDays: number;
  timezone: string;
  category: HeatmapCategoryFilter;
  tasks: PartnerTaskItem[];
  routines: PartnerRoutineItem[];
  completions: PartnerRoutineCompletionItem[];
  focusSessions: PartnerFocusSessionItem[];
  dsaActivity?: PartnerDsaActivityItem[];
}): PersonHeatmapData {
  const {
    todayStr,
    windowDays,
    timezone,
    category,
    tasks,
    routines,
    completions,
    focusSessions,
    dsaActivity = [],
  } = params;
  const sinceStr = addDaysToDateStr(todayStr, -(windowDays - 1));

  const routineKindById = new Map<string, "daily_task" | "habit">();
  for (const r of routines) {
    routineKindById.set(r.id, r.kind);
  }

  const breakdown: Record<string, HeatmapDayBreakdown> = {};
  const ensure = (dateKey: string): HeatmapDayBreakdown | null => {
    if (dateKey < sinceStr || dateKey > todayStr) return null;
    if (!breakdown[dateKey]) {
      breakdown[dateKey] = { todos: 0, routines: 0, habits: 0, focusMinutes: 0, total: 0 };
    }
    return breakdown[dateKey];
  };

  for (const t of tasks) {
    if (t.status !== "done" || !t.completedAt) continue;
    const key = getTodayInTimezone(timezone, new Date(t.completedAt));
    const bucket = ensure(key);
    if (bucket) bucket.todos += 1;
  }

  for (const c of completions) {
    const kind = routineKindById.get(c.routineId);
    if (!kind) continue;
    const key = formatDateOnly(c.date);
    const bucket = ensure(key);
    if (!bucket) continue;
    if (kind === "habit") bucket.habits += 1;
    else bucket.routines += 1;
  }

  for (const fs of focusSessions) {
    if (fs.status !== "completed" || fs.durationSeconds < 60) continue;
    const key = formatDateOnly(fs.localDate);
    const bucket = ensure(key);
    if (bucket) {
      bucket.focusMinutes += Math.round(fs.durationSeconds / 60);
    }
  }

  for (const attempt of dsaActivity) {
    const key = formatDateOnly(attempt.attemptDate);
    const bucket = ensure(key);
    if (bucket) {
      bucket.dsa = (bucket.dsa ?? 0) + 1;
    }
  }

  const activityMap: Record<string, number> = {};
  for (const [key, b] of Object.entries(breakdown)) {
    const focusUnits =
      b.focusMinutes > 0
        ? Math.floor(b.focusMinutes / 25) + (b.focusMinutes < 25 ? 1 : 0)
        : 0;
    const dsaCount = b.dsa ?? 0;
    let score = 0;
    if (category === "all") {
      score = b.todos + b.routines + b.habits + focusUnits + dsaCount;
    } else if (category === "todos") {
      score = b.todos;
    } else if (category === "routines") {
      score = b.routines;
    } else if (category === "habits") {
      score = b.habits;
    } else if (category === "focus") {
      score = focusUnits;
    } else if (category === "dsa") {
      score = dsaCount;
    }
    b.total = score;
    if (score > 0) {
      activityMap[key] = score;
    }
  }

  const { currentStreak, longestStreak } = computeStreaksFromMap(
    activityMap,
    todayStr,
    windowDays
  );

  return { activityMap, breakdown, currentStreak, longestStreak };
}

/**
 * Computes side-by-side + Duo Synergy GitHub-style heatmaps in pure O(N) without DB hits.
 */
export function computePartnerHeatmaps(params: {
  todayStr: string;
  partnerTodayStr?: string;
  windowDays?: number;
  myTimezone: string;
  partnerTimezone: string;
  category?: HeatmapCategoryFilter;
  myTasks: PartnerTaskItem[];
  partnerTasks: PartnerTaskItem[];
  myRoutines: PartnerRoutineItem[];
  partnerRoutines: PartnerRoutineItem[];
  completions: PartnerRoutineCompletionItem[];
  myFocusSessions: PartnerFocusSessionItem[];
  partnerFocusSessions: PartnerFocusSessionItem[];
  myDsaActivity?: PartnerDsaActivityItem[];
  partnerDsaActivity?: PartnerDsaActivityItem[];
}): PartnerHeatmapsResult {
  const windowDays = params.windowDays ?? 90;
  const category = params.category ?? "all";

  const mine = aggregateSinglePersonHeatmap({
    todayStr: params.todayStr,
    windowDays,
    timezone: params.myTimezone,
    category,
    tasks: params.myTasks,
    routines: params.myRoutines,
    completions: params.completions,
    focusSessions: params.myFocusSessions,
    dsaActivity: params.myDsaActivity,
  });

  const partner = aggregateSinglePersonHeatmap({
    todayStr: params.partnerTodayStr ?? params.todayStr,
    windowDays,
    timezone: params.partnerTimezone,
    category,
    tasks: params.partnerTasks,
    routines: params.partnerRoutines,
    completions: params.completions,
    focusSessions: params.partnerFocusSessions,
    dsaActivity: params.partnerDsaActivity,
  });

  const duoMap: Record<string, number> = {};
  let daysTogether = 0;

  for (let i = 0; i < windowDays; i++) {
    const ds = addDaysToDateStr(params.todayStr, -i);
    const m = mine.activityMap[ds] ?? 0;
    const p = partner.activityMap[ds] ?? 0;
    if (m === 0 && p === 0) continue;
    if (m > 0 && p > 0) {
      daysTogether += 1;
      const combined = m + p;
      duoMap[ds] = combined >= 10 ? 4 : combined >= 6 ? 3 : 2;
    } else {
      duoMap[ds] = 1;
    }
  }

  // Duo streak = consecutive days where BOTH partners had score >= 1 (duoMap >= 2)
  let duoStreak = 0;
  const bothToday = (duoMap[params.todayStr] ?? 0) >= 2;
  let cursor = bothToday ? params.todayStr : addDaysToDateStr(params.todayStr, -1);
  for (let i = 0; i < windowDays; i++) {
    if ((duoMap[cursor] ?? 0) >= 2) {
      duoStreak += 1;
      cursor = addDaysToDateStr(cursor, -1);
    } else {
      break;
    }
  }

  return {
    mine,
    partner,
    duoMap,
    duoStreak,
    daysTogether,
  };
}

export interface RoutineHistoryDay {
  dateStr: string;
  value: number;
  target: number;
  done: boolean;
  scheduled: boolean;
}

export interface RoutineDetailStats {
  currentStreak: number;
  longestStreak: number;
  totalCompletions: number;
  completionRate30d: number;
  missedDays30d: number;
  totalFocusMinutes: number;
  linkedFocusSessions: PartnerFocusSessionItem[];
  history90Days: RoutineHistoryDay[];
}

/**
 * Computes full detail stats, 90-day history, and linked focus sessions for a single Routine or Habit.
 */
export function computeRoutineDetailStats(
  routine: Pick<PartnerRoutineItem, "id" | "name" | "activeDays" | "targetValue" | "ownerSlot">,
  completionsForRoutine: Map<string, number>,
  focusSessions: PartnerFocusSessionItem[],
  todayStr: string
): RoutineDetailStats {
  const target = Math.max(1, routine.targetValue ?? 1);
  const { currentStreak } = computeRoutineStreakAndWeekDots(
    routine,
    completionsForRoutine,
    todayStr
  );

  // Build 90-day history oldest -> newest
  const history90Days: RoutineHistoryDay[] = [];
  for (let i = 89; i >= 0; i--) {
    const dateStr = addDaysToDateStr(todayStr, -i);
    const value = completionsForRoutine.get(dateStr) ?? 0;
    const scheduled = isRoutineScheduledOnDate(routine, dateStr);
    history90Days.push({
      dateStr,
      value,
      target,
      done: value >= target,
      scheduled,
    });
  }

  // Longest streak across all completion dates + 90-day window
  let longestStreak = currentStreak;
  let running = 0;
  for (const day of history90Days) {
    if (!day.scheduled) continue;
    if (day.done) {
      running += 1;
      if (running > longestStreak) longestStreak = running;
    } else {
      running = 0;
    }
  }

  let totalCompletions = 0;
  for (const val of completionsForRoutine.values()) {
    if (val >= target) totalCompletions += 1;
  }

  const last30 = history90Days.slice(-30);
  const scheduled30 = last30.filter((d) => d.scheduled);
  const completed30 = scheduled30.filter((d) => d.done).length;
  const missedDays30d = Math.max(0, scheduled30.length - completed30);
  const completionRate30d =
    scheduled30.length > 0 ? Math.round((completed30 / scheduled30.length) * 100) : 0;

  const lowerName = routine.name.trim().toLowerCase();
  const linkedFocusSessions = focusSessions.filter((fs) => {
    if (fs.status !== "completed") return false;
    if (fs.ownerSlot !== routine.ownerSlot) return false;
    if (fs.routineId === routine.id) return true;
    return !fs.taskId && !fs.routineId && fs.title.trim().toLowerCase() === lowerName;
  });

  const totalFocusMinutes = linkedFocusSessions.reduce(
    (sum, fs) => sum + Math.round(fs.durationSeconds / 60),
    0
  );

  return {
    currentStreak,
    longestStreak,
    totalCompletions,
    completionRate30d,
    missedDays30d,
    totalFocusMinutes,
    linkedFocusSessions,
    history90Days,
  };
}
