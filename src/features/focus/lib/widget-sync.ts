import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getNow } from "@/lib/clock";
import { prisma } from "@/lib/prisma";
import { getTodayInTimezone, parseDateOnly } from "@/lib/timezone";
import { getUserTimezone } from "@/lib/timezone-server";
import {
  computeFocusAnalytics,
  computeTodayFocusSummary,
  normalizeFocusSessionRow,
  type FocusAnalyticsReport,
  type FocusTodaySummary,
} from "./analytics-pure";
import { getFocusSettings } from "./queries";
import type {
  ActiveFocusTimerState,
  FocusModeValue,
  FocusSettingsData,
  FocusTargetTypeValue,
} from "./timer-math";

export interface WidgetFocusTaskItem {
  id: string;
  title: string;
  done: boolean;
  starred: boolean;
  priority: number | null;
  dueDate: string | null;
  estimatedDuration: number | null;
  courseName: string | null;
  courseCode: string | null;
  projectName: string | null;
}

export interface WidgetFocusPayload {
  serverNowMs: number;
  todayStr: string;
  timezone: string;
  settings: FocusSettingsData;
  activeSession: ActiveFocusTimerState | null;
  todaySummary: FocusTodaySummary;
  analytics7d: Pick<
    FocusAnalyticsReport,
    | "totalMinutes"
    | "totalHours"
    | "completedSessions"
    | "cancelledSessions"
    | "completionRate"
    | "avgSessionMinutes"
    | "avgRating"
    | "dailyAvgMinutes"
    | "streakDays"
    | "longestStreak"
    | "byTargetType"
    | "bySubject"
    | "dailySeries"
    | "timeBuckets"
  >;
  analytics30d: Pick<
    FocusAnalyticsReport,
    | "totalMinutes"
    | "totalHours"
    | "completedSessions"
    | "cancelledSessions"
    | "completionRate"
    | "avgSessionMinutes"
    | "avgRating"
    | "dailyAvgMinutes"
    | "streakDays"
    | "longestStreak"
    | "byTargetType"
    | "bySubject"
  >;
  tasks: WidgetFocusTaskItem[];
}

const MutationSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("pause"),
    sessionId: z.string().min(1).optional(),
  }),
  z.object({
    action: z.literal("resume"),
    sessionId: z.string().min(1).optional(),
  }),
  z.object({
    action: z.literal("complete"),
    sessionId: z.string().min(1).optional(),
    focusRating: z.number().int().min(1).max(5).nullable().optional(),
  }),
  z.object({
    action: z.literal("cancel"),
    sessionId: z.string().min(1).optional(),
  }),
  z.object({
    action: z.literal("toggleTask"),
    taskId: z.string().min(1),
  }),
  z.object({
    action: z.literal("start"),
    mode: z.enum(["pomodoro", "stopwatch"]).default("pomodoro"),
    targetType: z
      .enum(["course", "assessment", "task", "dsa", "project", "general"])
      .default("general"),
    title: z.string().trim().min(1).max(160).optional(),
    taskId: z.string().min(1).nullable().optional(),
  }),
]);

export async function resolveWidgetUserId(
  authUserId?: string | null
): Promise<string | null> {
  if (authUserId) return authUserId;
  const settingsRow = await prisma.focusSettings.findFirst({
    orderBy: { createdAt: "asc" },
    select: { userId: true },
  });
  if (settingsRow?.userId) return settingsRow.userId;
  const sessionRow = await prisma.focusSession.findFirst({
    select: { userId: true },
    orderBy: { startedAt: "asc" },
  });
  if (sessionRow?.userId) return sessionRow.userId;
  const taskRow = await prisma.task.findFirst({
    where: { userId: { not: null } },
    orderBy: { createdAt: "asc" },
    select: { userId: true },
  });
  return taskRow?.userId ?? null;
}

function revalidateWidgetFocusPaths() {
  revalidatePath("/focus");
  revalidatePath("/today");
  revalidatePath("/tasks");
  revalidatePath("/brief");
  revalidatePath("/reviews");
}

function mapTaskRow(t: {
  id: string;
  title: string;
  status: string;
  starred: boolean;
  priority: number | null;
  dueDate: Date | null;
  estimatedDuration: number | null;
  course?: { name: string; code: string | null } | null;
  project?: { name: string } | null;
}): WidgetFocusTaskItem {
  return {
    id: t.id,
    title: t.title,
    done: t.status === "done",
    starred: Boolean(t.starred),
    priority: t.priority ?? null,
    dueDate: t.dueDate ? t.dueDate.toISOString().slice(0, 10) : null,
    estimatedDuration: t.estimatedDuration ?? null,
    courseName: t.course?.name ?? null,
    courseCode: t.course?.code ?? null,
    projectName: t.project?.name ?? null,
  };
}

export async function getWidgetFocusPayload(
  userId: string,
  preloaded?: { timezone?: string; settings?: FocusSettingsData }
): Promise<WidgetFocusPayload> {
  const now = getNow();
  // Use a 2-day buffer on UTC dates so we can run all primary DB reads in a
  // single parallel batch without waiting sequentially for user timezone first.
  const lookbackDateBuffered = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 62)
  );
  const doneTodayBuffered = new Date(now.getTime() - 48 * 60 * 60 * 1000);

  const [timezone, settings, activeSessionRow, sessionRows, openTasks, doneTodayTasksRaw] =
    await Promise.all([
      preloaded?.timezone ? Promise.resolve(preloaded.timezone) : getUserTimezone(userId),
      preloaded?.settings ? Promise.resolve(preloaded.settings) : getFocusSettings(userId),
      prisma.focusSession
        .findFirst({
          where: {
            userId,
            status: { in: ["active", "paused"] },
          },
          include: {
            course: { select: { name: true } },
          },
          orderBy: { startedAt: "desc" },
        })
        .catch(() => null),
      prisma.focusSession.findMany({
        where: {
          userId,
          localDate: { gte: lookbackDateBuffered },
          status: { in: ["completed", "cancelled"] },
        },
        include: {
          course: { select: { name: true } },
        },
        orderBy: { startedAt: "desc" },
        take: 300,
      }),
      prisma.task.findMany({
        where: {
          OR: [{ userId }, { userId: null }],
          status: "open",
        },
        orderBy: [{ starred: "desc" }, { priority: "asc" }, { dueDate: "asc" }],
        take: 6,
        select: {
          id: true,
          title: true,
          status: true,
          starred: true,
          priority: true,
          dueDate: true,
          estimatedDuration: true,
          course: { select: { name: true, code: true } },
          project: { select: { name: true } },
        },
      }),
      prisma.task.findMany({
        where: {
          OR: [{ userId }, { userId: null }],
          status: "done",
          completedAt: { gte: doneTodayBuffered },
        },
        orderBy: [{ completedAt: "desc" }],
        take: 6,
        select: {
          id: true,
          title: true,
          status: true,
          starred: true,
          priority: true,
          dueDate: true,
          estimatedDuration: true,
          completedAt: true,
          course: { select: { name: true, code: true } },
          project: { select: { name: true } },
        },
      }),
    ]);

  const todayStr = getTodayInTimezone(timezone, now);
  const todayStart = parseDateOnly(todayStr);
  const doneTodayTasks = doneTodayTasksRaw
    .filter((t) => !t.completedAt || t.completedAt >= todayStart)
    .slice(0, 3);

  const activeSession: ActiveFocusTimerState | null = activeSessionRow
    ? {
        sessionId: activeSessionRow.id,
        clientRequestId: activeSessionRow.clientRequestId ?? activeSessionRow.id,
        mode: activeSessionRow.mode as FocusModeValue,
        targetType: activeSessionRow.targetType as FocusTargetTypeValue,
        title: activeSessionRow.title,
        courseId: activeSessionRow.courseId,
        courseName: activeSessionRow.course?.name ?? null,
        taskId: activeSessionRow.taskId,
        assessmentId: activeSessionRow.assessmentId,
        projectId: activeSessionRow.projectId,
        dsaTopicId: activeSessionRow.dsaTopicId,
        dsaProblemId: activeSessionRow.dsaProblemId,
        status: activeSessionRow.status === "paused" ? "paused" : "active",
        phase: "work",
        phaseStartedAtMs: activeSessionRow.startedAt.getTime(),
        phasePausedAtMs: activeSessionRow.pausedAt
          ? activeSessionRow.pausedAt.getTime()
          : null,
        phasePausedTotalMs: activeSessionRow.pausedSeconds * 1000,
        accumulatedWorkSeconds: 0,
        completedCycles: activeSessionRow.completedCycles,
        workMinutes: activeSessionRow.pomodoroWorkMin ?? settings.pomodoroWorkMin,
        shortBreakMinutes: settings.shortBreakMin,
        longBreakMinutes: settings.longBreakMin,
        cyclesBeforeLongBreak: settings.cyclesBeforeLongBreak,
        startedAtMs: activeSessionRow.startedAt.getTime(),
      }
    : null;

  const normalized = sessionRows.map(normalizeFocusSessionRow);
  const todaySummary = computeTodayFocusSummary(
    normalized,
    todayStr,
    settings.dailyGoalMinutes
  );

  const report7d = computeFocusAnalytics({
    sessions: normalized,
    rangeDays: 7,
    todayStr,
    dailyGoalMinutes: settings.dailyGoalMinutes,
    timezone,
  });

  const report30d = computeFocusAnalytics({
    sessions: normalized,
    rangeDays: 30,
    todayStr,
    dailyGoalMinutes: settings.dailyGoalMinutes,
    timezone,
  });

  // Order tasks cleanly for split view: active linked task first if present, then done today / open tasks
  const combined = new Map<string, WidgetFocusTaskItem>();
  for (const row of doneTodayTasks) {
    combined.set(row.id, mapTaskRow(row));
  }
  for (const row of openTasks) {
    combined.set(row.id, mapTaskRow(row));
  }

  if (activeSession?.taskId && !combined.has(activeSession.taskId)) {
    const linked = await prisma.task.findFirst({
      where: {
        id: activeSession.taskId,
        OR: [{ userId }, { userId: null }],
      },
      select: {
        id: true,
        title: true,
        status: true,
        starred: true,
        priority: true,
        dueDate: true,
        estimatedDuration: true,
        course: { select: { name: true, code: true } },
        project: { select: { name: true } },
      },
    });
    if (linked) combined.set(linked.id, mapTaskRow(linked));
  }

  const orderedTasks = Array.from(combined.values()).sort((a, b) => {
    if (activeSession?.taskId) {
      if (a.id === activeSession.taskId) return -1;
      if (b.id === activeSession.taskId) return 1;
    }
    if (a.done !== b.done) return a.done ? -1 : 1;
    if (a.starred !== b.starred) return a.starred ? -1 : 1;
    return 0;
  });

  return {
    serverNowMs: now.getTime(),
    todayStr,
    timezone,
    settings,
    activeSession,
    todaySummary,
    analytics7d: {
      totalMinutes: report7d.totalMinutes,
      totalHours: report7d.totalHours,
      completedSessions: report7d.completedSessions,
      cancelledSessions: report7d.cancelledSessions,
      completionRate: report7d.completionRate,
      avgSessionMinutes: report7d.avgSessionMinutes,
      avgRating: report7d.avgRating,
      dailyAvgMinutes: report7d.dailyAvgMinutes,
      streakDays: report7d.streakDays,
      longestStreak: report7d.longestStreak,
      byTargetType: report7d.byTargetType,
      bySubject: report7d.bySubject,
      dailySeries: report7d.dailySeries,
      timeBuckets: report7d.timeBuckets,
    },
    analytics30d: {
      totalMinutes: report30d.totalMinutes,
      totalHours: report30d.totalHours,
      completedSessions: report30d.completedSessions,
      cancelledSessions: report30d.cancelledSessions,
      completionRate: report30d.completionRate,
      avgSessionMinutes: report30d.avgSessionMinutes,
      avgRating: report30d.avgRating,
      dailyAvgMinutes: report30d.dailyAvgMinutes,
      streakDays: report30d.streakDays,
      longestStreak: report30d.longestStreak,
      byTargetType: report30d.byTargetType,
      bySubject: report30d.bySubject,
    },
    tasks: orderedTasks.slice(0, 6),
  };
}

export async function applyWidgetFocusMutation(
  userId: string,
  rawBody: unknown
): Promise<{ ok: boolean; status: number; payload?: WidgetFocusPayload; error?: string }> {
  const parsed = MutationSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      error: parsed.error.issues[0]?.message || "Invalid request body",
    };
  }

  const input = parsed.data;
  const now = getNow();

  if (input.action === "toggleTask") {
    const task = await prisma.task.findFirst({
      where: {
        id: input.taskId,
        OR: [{ userId }, { userId: null }],
      },
      select: { id: true, status: true },
    });
    if (!task) {
      return { ok: false, status: 404, error: "Task not found" };
    }
    const nextStatus = task.status === "done" ? "open" : "done";
    await prisma.task.update({
      where: { id: task.id },
      data: {
        status: nextStatus,
        completedAt: nextStatus === "done" ? now : null,
      },
    });
    revalidateWidgetFocusPaths();
    return { ok: true, status: 200, payload: await getWidgetFocusPayload(userId) };
  }

  if (input.action === "start") {
    const [settings, timezone, existingActive] = await Promise.all([
      getFocusSettings(userId),
      getUserTimezone(userId),
      prisma.focusSession.findMany({
        where: { userId, status: { in: ["active", "paused"] } },
      }),
    ]);
    const localDate = parseDateOnly(getTodayInTimezone(timezone, now));

    let resolvedTitle = input.title?.trim() || "";
    let courseId: string | null = null;
    let projectId: string | null = null;

    await Promise.all([
      ...existingActive.map((prev) => {
        const endRef = prev.pausedAt ?? now;
        const elapsed = Math.max(
          0,
          Math.floor((endRef.getTime() - prev.startedAt.getTime()) / 1000) -
            prev.pausedSeconds
        );
        return prisma.focusSession.update({
          where: { id: prev.id },
          data: {
            status: elapsed >= 60 ? "completed" : "cancelled",
            endedAt: now,
            durationSeconds: elapsed,
          },
        });
      }),
      input.taskId
        ? prisma.task
            .findFirst({
              where: { id: input.taskId, OR: [{ userId }, { userId: null }] },
              select: { title: true, courseId: true, projectId: true },
            })
            .then((task) => {
              if (task) {
                if (!resolvedTitle) resolvedTitle = task.title;
                courseId = task.courseId;
                projectId = task.projectId;
              }
            })
        : Promise.resolve(),
    ]);
    if (!resolvedTitle) {
      resolvedTitle = input.mode === "pomodoro" ? "Pomodoro Focus" : "Stopwatch Focus";
    }

    await prisma.focusSession.create({
      data: {
        userId,
        mode: input.mode,
        targetType: input.taskId ? "task" : input.targetType,
        status: "active",
        title: resolvedTitle,
        taskId: input.taskId ?? null,
        courseId,
        projectId,
        plannedMinutes: input.mode === "pomodoro" ? settings.pomodoroWorkMin : null,
        pomodoroWorkMin: input.mode === "pomodoro" ? settings.pomodoroWorkMin : null,
        pomodoroBreakMin: input.mode === "pomodoro" ? settings.shortBreakMin : null,
        startedAt: now,
        localDate,
      },
    });
    revalidateWidgetFocusPaths();
    return {
      ok: true,
      status: 200,
      payload: await getWidgetFocusPayload(userId, { timezone, settings }),
    };
  }

  const targetSession = await prisma.focusSession.findFirst({
    where: {
      userId,
      ...(input.sessionId ? { id: input.sessionId } : {}),
      status: { in: ["active", "paused"] },
    },
    orderBy: { startedAt: "desc" },
  });

  if (!targetSession) {
    return { ok: false, status: 404, error: "No active focus session" };
  }

  if (input.action === "pause" && targetSession.status === "active") {
    await prisma.focusSession.update({
      where: { id: targetSession.id },
      data: {
        status: "paused",
        pausedAt: now,
      },
    });
  } else if (input.action === "resume" && targetSession.status === "paused") {
    const addedPause = targetSession.pausedAt
      ? Math.max(0, Math.round((now.getTime() - targetSession.pausedAt.getTime()) / 1000))
      : 0;
    await prisma.focusSession.update({
      where: { id: targetSession.id },
      data: {
        status: "active",
        pausedAt: null,
        pausedSeconds: targetSession.pausedSeconds + addedPause,
      },
    });
  } else if (input.action === "complete" || input.action === "cancel") {
    const endRef = targetSession.pausedAt ?? now;
    const elapsed = Math.max(
      0,
      Math.floor((endRef.getTime() - targetSession.startedAt.getTime()) / 1000) -
        targetSession.pausedSeconds
    );
    await prisma.focusSession.update({
      where: { id: targetSession.id },
      data: {
        status: input.action === "complete" ? "completed" : "cancelled",
        endedAt: now,
        durationSeconds: elapsed,
        ...(input.action === "complete" && input.focusRating !== undefined
          ? { focusRating: input.focusRating }
          : {}),
      },
    });
  }

  revalidateWidgetFocusPaths();
  return { ok: true, status: 200, payload: await getWidgetFocusPayload(userId) };
}
