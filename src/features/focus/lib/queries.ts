import { prisma } from "@/lib/prisma";
import { getNow } from "@/lib/clock";
import { getTodayInTimezone, parseDateOnly } from "@/lib/timezone";
import { getUserTimezone } from "@/lib/timezone-server";
import {
  computeFocusAnalytics,
  computeTodayFocusSummary,
  normalizeFocusSessionRow,
  type FocusAnalyticsReport,
  type FocusSessionRecord,
  type FocusTodaySummary,
} from "./analytics-pure";
import type { WeeklyFocusSessionInput } from "./weekly-hours";
import {
  DEFAULT_FOCUS_SETTINGS,
  type ActiveFocusTimerState,
  type FocusModeValue,
  type FocusSettingsData,
  type FocusTargetTypeValue,
} from "./timer-math";

export interface FocusTargetPickerOptions {
  courses: Array<{ id: string; name: string; code: string | null }>;
  assessments: Array<{
    id: string;
    componentType: string;
    courseId: string;
    courseName: string;
    date: string | null;
  }>;
  tasks: Array<{
    id: string;
    title: string;
    courseId: string | null;
    courseName: string | null;
    projectId: string | null;
    estimatedDuration: number | null;
  }>;
  projects: Array<{ id: string; name: string }>;
  dsaTopics: Array<{ id: string; name: string; order: number }>;
  dsaProblems: Array<{ id: string; title: string; topicId: string; topicName: string }>;
}

export interface FocusPageData {
  todayStr: string;
  timezone: string;
  settings: FocusSettingsData;
  activeSession: ActiveFocusTimerState | null;
  todaySummary: FocusTodaySummary;
  analytics7d: FocusAnalyticsReport;
  analytics30d: FocusAnalyticsReport;
  analytics90d: FocusAnalyticsReport;
  weeklySessions?: WeeklyFocusSessionInput[];
  history: FocusSessionRecord[];
  targets: FocusTargetPickerOptions;
}

export async function getFocusSettings(userId: string): Promise<FocusSettingsData> {
  try {
    const row = await prisma.focusSettings.findUnique({ where: { userId } });
    if (!row) return { ...DEFAULT_FOCUS_SETTINGS };
    return {
      defaultMode: row.defaultMode as FocusModeValue,
      pomodoroWorkMin: row.pomodoroWorkMin,
      shortBreakMin: row.shortBreakMin,
      longBreakMin: row.longBreakMin,
      cyclesBeforeLongBreak: row.cyclesBeforeLongBreak,
      dailyGoalMinutes: row.dailyGoalMinutes,
      autoStartBreaks: row.autoStartBreaks,
      soundEnabled: row.soundEnabled,
    };
  } catch {
    return { ...DEFAULT_FOCUS_SETTINGS };
  }
}

export async function getActiveFocusSession(
  userId: string,
  settings?: FocusSettingsData
): Promise<ActiveFocusTimerState | null> {
  try {
    const row = await prisma.focusSession.findFirst({
      where: {
        userId,
        status: { in: ["active", "paused"] },
      },
      include: {
        course: { select: { name: true } },
      },
      orderBy: { startedAt: "desc" },
    });
    if (!row) return null;

    const cfg = settings ?? (await getFocusSettings(userId));
    return {
      sessionId: row.id,
      clientRequestId: row.clientRequestId ?? row.id,
      mode: row.mode as FocusModeValue,
      targetType: row.targetType as FocusTargetTypeValue,
      title: row.title,
      courseId: row.courseId,
      courseName: row.course?.name ?? null,
      taskId: row.taskId,
      assessmentId: row.assessmentId,
      projectId: row.projectId,
      dsaTopicId: row.dsaTopicId,
      dsaProblemId: row.dsaProblemId,
      status: row.status === "paused" ? "paused" : "active",
      phase: "work",
      phaseStartedAtMs: row.startedAt.getTime(),
      phasePausedAtMs: row.pausedAt ? row.pausedAt.getTime() : null,
      phasePausedTotalMs: row.pausedSeconds * 1000,
      accumulatedWorkSeconds: 0,
      completedCycles: row.completedCycles,
      workMinutes: row.pomodoroWorkMin ?? cfg.pomodoroWorkMin,
      shortBreakMinutes: cfg.shortBreakMin,
      longBreakMinutes: cfg.longBreakMin,
      cyclesBeforeLongBreak: cfg.cyclesBeforeLongBreak,
      startedAtMs: row.startedAt.getTime(),
    };
  } catch {
    return null;
  }
}

export async function getTodayFocusSummary(
  userId: string,
  now: Date = getNow(),
  timezone?: string
): Promise<FocusTodaySummary | null> {
  try {
    const tz = timezone ?? (await getUserTimezone(userId));
    const todayStr = getTodayInTimezone(tz, now);
    const lookbackDate = parseDateOnly(todayStr);
    lookbackDate.setUTCDate(lookbackDate.getUTCDate() - 60);

    const [settings, rows] = await Promise.all([
      getFocusSettings(userId),
      prisma.focusSession.findMany({
        where: {
          userId,
          localDate: { gte: lookbackDate },
          status: { in: ["completed", "cancelled"] },
        },
        include: {
          course: { select: { name: true } },
        },
        orderBy: { startedAt: "desc" },
      }),
    ]);

    const normalized = rows.map(normalizeFocusSessionRow);
    return computeTodayFocusSummary(normalized, todayStr, settings.dailyGoalMinutes);
  } catch {
    return null;
  }
}

export async function getFocusPageData(userId: string): Promise<FocusPageData> {
  const now = getNow();
  const [timezone, settings] = await Promise.all([
    getUserTimezone(userId),
    getFocusSettings(userId),
  ]);
  const todayStr = getTodayInTimezone(timezone, now);
  const lookbackDate = parseDateOnly(todayStr);
  lookbackDate.setUTCDate(lookbackDate.getUTCDate() - 120);

  const [
    activeSession,
    sessionRows,
    courses,
    assessments,
    tasks,
    projects,
    dsaTopics,
    dsaProblems,
  ] = await Promise.all([
    getActiveFocusSession(userId, settings),
    prisma.focusSession
      .findMany({
        where: {
          userId,
          localDate: { gte: lookbackDate },
          status: { in: ["completed", "cancelled"] },
        },
        include: {
          course: { select: { name: true } },
        },
        orderBy: { startedAt: "desc" },
        take: 400,
      })
      .catch(() => []),
    prisma.course
      .findMany({
        where: { semester: { userId } },
        select: { id: true, name: true, code: true },
        orderBy: [{ semester: { startDate: "desc" } }, { name: "asc" }],
      })
      .catch(() => []),
    prisma.assessment
      .findMany({
        where: {
          course: { semester: { userId } },
          componentType: { not: "attendance" },
        },
        include: { course: { select: { id: true, name: true } } },
        orderBy: [{ date: "asc" }, { course: { name: "asc" } }],
      })
      .catch(() => []),
    prisma.task
      .findMany({
        where: { userId },
        select: {
          id: true,
          title: true,
          status: true,
          courseId: true,
          projectId: true,
          estimatedDuration: true,
          course: { select: { name: true } },
        },
        orderBy: [{ status: "asc" }, { priority: "asc" }, { dueDate: "asc" }],
      })
      .catch(() => []),
    prisma.project
      .findMany({
        where: { domain: { userId }, status: "active" },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      })
      .catch(() => []),
    prisma.dsaTopic
      .findMany({
        where: { userId },
        select: { id: true, name: true, order: true },
        orderBy: { order: "asc" },
      })
      .catch(() => []),
    prisma.dsaProblem
      .findMany({
        where: { userId, archived: false },
        select: {
          id: true,
          title: true,
          topicId: true,
          topic: { select: { name: true } },
        },
        orderBy: [{ topic: { order: "asc" } }, { orderInTopic: "asc" }],
        take: 250,
      })
      .catch(() => []),
  ]);

  const normalized = sessionRows.map(normalizeFocusSessionRow);
  const taskEstimates = tasks.map((t) => ({
    id: t.id,
    title: t.title,
    estimatedDuration: t.estimatedDuration,
  }));

  const todaySummary = computeTodayFocusSummary(
    normalized,
    todayStr,
    settings.dailyGoalMinutes
  );
  const analytics7d = computeFocusAnalytics({
    sessions: normalized,
    rangeDays: 7,
    todayStr,
    dailyGoalMinutes: settings.dailyGoalMinutes,
    timezone,
    taskEstimates,
  });
  const analytics30d = computeFocusAnalytics({
    sessions: normalized,
    rangeDays: 30,
    todayStr,
    dailyGoalMinutes: settings.dailyGoalMinutes,
    timezone,
    taskEstimates,
  });
  const analytics90d = computeFocusAnalytics({
    sessions: normalized,
    rangeDays: 90,
    todayStr,
    dailyGoalMinutes: settings.dailyGoalMinutes,
    timezone,
    taskEstimates,
  });

  return {
    todayStr,
    timezone,
    settings,
    activeSession,
    todaySummary,
    analytics7d,
    analytics30d,
    analytics90d,
    weeklySessions: normalized
      .filter((s) => s.status === "completed")
      .map((s) => ({
        localDate: s.localDate,
        durationSeconds: s.durationSeconds,
        status: s.status,
      })),
    history: normalized.slice(0, 100),
    targets: {
      courses,
      assessments: assessments.map((a) => ({
        id: a.id,
        componentType: String(a.componentType),
        courseId: a.course.id,
        courseName: a.course.name,
        date: a.date ? a.date.toISOString().slice(0, 10) : null,
      })),
      tasks: tasks
        .filter((t) => t.status === "open")
        .map((t) => ({
          id: t.id,
          title: t.title,
          courseId: t.courseId,
          courseName: t.course?.name ?? null,
          projectId: t.projectId,
          estimatedDuration: t.estimatedDuration,
        })),
      projects,
      dsaTopics,
      dsaProblems: dsaProblems.map((p) => ({
        id: p.id,
        title: p.title,
        topicId: p.topicId,
        topicName: p.topic.name,
      })),
    },
  };
}
