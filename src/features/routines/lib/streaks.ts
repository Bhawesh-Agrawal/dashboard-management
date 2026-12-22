import { prisma } from "@/lib/prisma";
import { memCache, TTL } from "@/lib/mem-cache";
import { getCurrentUserId } from "@/lib/auth";
import { getNow } from "@/lib/clock";
import { ownerWhere } from "@/lib/owner-scoping";
import { getUserTimezone } from "@/lib/timezone-server";
import {
  addDaysToDateStr,
  formatDateOnly,
  getTodayInTimezone,
  parseDateOnly,
} from "@/lib/timezone";

/**
 * Shared streak computation — single source of truth for all streak-related features.
 *
 * Computes the overall activity streak (consecutive days with any activity:
 * routine completions, completed tasks, DSA attempts/sessions/contests, and
 * completed focus sessions) walking backward from today.
 */

export type ActivityCategory = "routines" | "tasks" | "dsa" | "focus";

export type ActivityBreakdown = Record<ActivityCategory, number>;

export type ActivityStreakResult = {
  /** Map of ISO date string (YYYY-MM-DD) → total activity count for the last N days */
  activityMap: Record<string, number>;
  /** Per-category breakdown by ISO date string (YYYY-MM-DD) */
  activityBreakdown: Record<string, ActivityBreakdown>;
  /** Number of consecutive days with activity ending today (or yesterday if today has none yet) */
  currentStreak: number;
};

export interface AggregateActivityInput {
  todayStr: string;
  sinceStr: string;
  timezone: string;
  routineCompletionDates: Date[];
  completedTaskTimestamps: Date[];
  dsaAttemptDates: Date[];
  dsaSessions: Array<{
    date: Date;
    durationMin: number | null;
    observations: string | null;
    attemptsCount: number;
  }>;
  dsaContestDates: Date[];
  completedFocusDates: Date[];
}

/**
 * Pure aggregation of activity counts, per-category breakdown, and streak
 * from pre-fetched records.
 */
export function aggregateActivityStreak(
  input: AggregateActivityInput
): ActivityStreakResult {
  const activityMap: Record<string, number> = {};
  const activityBreakdown: Record<string, ActivityBreakdown> = {};

  const record = (dateKey: string, category: ActivityCategory) => {
    if (dateKey < input.sinceStr || dateKey > input.todayStr) return;
    if (!activityBreakdown[dateKey]) {
      activityBreakdown[dateKey] = {
        routines: 0,
        tasks: 0,
        dsa: 0,
        focus: 0,
      };
    }
    activityBreakdown[dateKey][category] += 1;
    activityMap[dateKey] = (activityMap[dateKey] || 0) + 1;
  };

  for (const date of input.routineCompletionDates) {
    record(formatDateOnly(date), "routines");
  }

  for (const completedAt of input.completedTaskTimestamps) {
    record(getTodayInTimezone(input.timezone, completedAt), "tasks");
  }

  for (const attemptDate of input.dsaAttemptDates) {
    record(formatDateOnly(attemptDate), "dsa");
  }

  // Only count standalone DSA daily logs (0 linked attempts) that have logged study
  // duration or observations, so auto-created session shells never double-count attempts.
  for (const session of input.dsaSessions) {
    const hasStandaloneLog =
      session.attemptsCount === 0 &&
      (session.durationMin !== null ||
        Boolean(session.observations && session.observations.trim().length > 0));
    if (hasStandaloneLog) {
      record(formatDateOnly(session.date), "dsa");
    }
  }

  for (const contestDate of input.dsaContestDates) {
    record(formatDateOnly(contestDate), "dsa");
  }

  for (const focusDate of input.completedFocusDates) {
    record(formatDateOnly(focusDate), "focus");
  }

  let currentStreak = 0;
  let checkStr = input.todayStr;
  if (!(activityMap[checkStr] > 0)) {
    checkStr = addDaysToDateStr(checkStr, -1);
  }
  while (currentStreak <= 365) {
    if (activityMap[checkStr] && activityMap[checkStr] > 0) {
      currentStreak++;
      checkStr = addDaysToDateStr(checkStr, -1);
    } else {
      break;
    }
  }

  return { activityMap, activityBreakdown, currentStreak };
}

/**
 * Invalidate cached activity streak entries (all users or a specific user).
 */
export function invalidateActivityStreakCache(userId?: string): void {
  if (userId) {
    memCache.invalidatePrefix(`activityStreak:${userId}:`);
  } else {
    memCache.invalidatePrefix("activityStreak:");
  }
}

/**
 * Compute the activity streak for the last `days` days.
 * Merges RoutineCompletion + Task.completedAt + DSA (attempts, standalone sessions,
 * contests) + completed FocusSessions into a single activity map and breakdown.
 * Cached for 60 seconds and invalidated on relevant mutations.
 */
export async function computeActivityStreak(
  days: number = 180,
  explicitUserId?: string
): Promise<ActivityStreakResult> {
  const userId = explicitUserId ?? (await getCurrentUserId());
  const now = getNow();
  const timezone = await getUserTimezone(userId);
  const todayStr = getTodayInTimezone(timezone, now);

  return memCache.get(
    `activityStreak:${userId}:${days}:${todayStr}`,
    TTL.DASHBOARD,
    async () => {
      const sinceStr = addDaysToDateStr(todayStr, -days);
      const sinceDateOnly = parseDateOnly(sinceStr);
      // Buffer timestamp query by 1 day to account for UTC-offset day boundaries
      const sinceTimestamp = new Date(sinceDateOnly.getTime() - 24 * 60 * 60 * 1000);

      const [
        routineCompletions,
        completedTasks,
        dsaAttempts,
        dsaSessions,
        dsaContests,
        focusSessions,
      ] = await Promise.all([
        prisma.routineCompletion.findMany({
          where: {
            date: { gte: sinceDateOnly },
            routine: ownerWhere(userId),
          },
          select: { date: true },
        }),
        prisma.task.findMany({
          where: {
            completedAt: { gte: sinceTimestamp },
            status: "done",
            ...ownerWhere(userId),
          },
          select: { completedAt: true },
        }),
        prisma.dsaAttempt.findMany({
          where: {
            userId,
            attemptDate: { gte: sinceDateOnly },
          },
          select: { attemptDate: true },
        }),
        prisma.dsaSession.findMany({
          where: {
            userId,
            date: { gte: sinceDateOnly },
          },
          select: {
            date: true,
            durationMin: true,
            observations: true,
            _count: { select: { attempts: true } },
          },
        }),
        prisma.dsaContest.findMany({
          where: {
            userId,
            date: { gte: sinceDateOnly },
          },
          select: { date: true },
        }),
        prisma.focusSession.findMany({
          where: {
            userId,
            status: "completed",
            durationSeconds: { gte: 60 },
            localDate: { gte: sinceDateOnly },
          },
          select: { localDate: true },
        }),
      ]);

      return aggregateActivityStreak({
        todayStr,
        sinceStr,
        timezone,
        routineCompletionDates: routineCompletions.map((rc) => rc.date),
        completedTaskTimestamps: completedTasks
          .map((t) => t.completedAt)
          .filter((d): d is Date => d !== null),
        dsaAttemptDates: dsaAttempts.map((a) => a.attemptDate),
        dsaSessions: dsaSessions.map((s) => ({
          date: s.date,
          durationMin: s.durationMin,
          observations: s.observations,
          attemptsCount: s._count.attempts,
        })),
        dsaContestDates: dsaContests.map((c) => c.date),
        completedFocusDates: focusSessions.map((f) => f.localDate),
      });
    }
  );
}
