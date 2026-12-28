"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUserId } from "@/lib/auth";
import { getNow } from "@/lib/clock";
import { prisma } from "@/lib/prisma";
import { getTodayInTimezone, parseDateOnly } from "@/lib/timezone";
import { getUserTimezone } from "@/lib/timezone-server";
import { invalidateActivityStreakCache } from "@/features/routines/lib/streaks";
import { ensureProfilesForOwner } from "@/features/partner/lib/actor";
import { notifyPartnerFocusStarted } from "@/features/partner/lib/push-notifications";
import { getActiveFocusSession } from "./queries";
import type {
  ActiveFocusTimerState,
  FocusModeValue,
  FocusTargetTypeValue,
} from "./timer-math";

const FocusModeSchema = z.enum(["pomodoro", "stopwatch"]);
const FocusTargetTypeSchema = z.enum([
  "course",
  "assessment",
  "task",
  "dsa",
  "project",
  "general",
]);

const StartFocusSchema = z.object({
  mode: FocusModeSchema,
  targetType: FocusTargetTypeSchema,
  title: z.string().trim().min(1).max(160).optional(),
  courseId: z.string().min(1).nullable().optional(),
  taskId: z.string().min(1).nullable().optional(),
  assessmentId: z.string().min(1).nullable().optional(),
  projectId: z.string().min(1).nullable().optional(),
  dsaTopicId: z.string().min(1).nullable().optional(),
  dsaProblemId: z.string().min(1).nullable().optional(),
  plannedMinutes: z.number().int().min(1).max(240).nullable().optional(),
  pomodoroWorkMin: z.number().int().min(5).max(120).nullable().optional(),
  pomodoroBreakMin: z.number().int().min(1).max(60).nullable().optional(),
  clientRequestId: z.string().min(1).max(100).optional(),
  replaceActive: z.boolean().optional(),
  replaceMode: z.enum(["complete", "cancel"]).optional(),
});

async function resolveTargetDetails(
  userId: string,
  input: {
    targetType: FocusTargetTypeValue;
    title?: string;
    courseId?: string | null;
    taskId?: string | null;
    assessmentId?: string | null;
    projectId?: string | null;
    dsaTopicId?: string | null;
    dsaProblemId?: string | null;
  }
) {
  let resolvedTitle = input.title?.trim() || "";
  let courseId = input.courseId ?? null;
  const taskId = input.taskId ?? null;
  const assessmentId = input.assessmentId ?? null;
  let projectId = input.projectId ?? null;
  let dsaTopicId = input.dsaTopicId ?? null;
  const dsaProblemId = input.dsaProblemId ?? null;

  const [task, assessment, course, project, problem, topic] = await Promise.all([
    taskId
      ? prisma.task.findFirst({
          where: { id: taskId, userId },
          select: { title: true, courseId: true, projectId: true },
        })
      : null,
    assessmentId
      ? prisma.assessment.findFirst({
          where: { id: assessmentId, course: { semester: { userId } } },
          select: {
            componentType: true,
            courseId: true,
            course: { select: { name: true } },
          },
        })
      : null,
    courseId && !resolvedTitle
      ? prisma.course.findFirst({
          where: { id: courseId, semester: { userId } },
          select: { name: true },
        })
      : null,
    projectId && !resolvedTitle
      ? prisma.project.findFirst({
          where: { id: projectId, domain: { userId } },
          select: { name: true },
        })
      : null,
    dsaProblemId
      ? prisma.dsaProblem.findFirst({
          where: { id: dsaProblemId, userId },
          select: { title: true, topicId: true },
        })
      : null,
    dsaTopicId && !resolvedTitle
      ? prisma.dsaTopic.findFirst({
          where: { id: dsaTopicId, userId },
          select: { name: true },
        })
      : null,
  ]);

  if (task) {
    if (!resolvedTitle) resolvedTitle = task.title;
    if (!courseId) courseId = task.courseId;
    if (!projectId) projectId = task.projectId;
  }

  if (assessment) {
    if (!courseId) courseId = assessment.courseId;
    if (!resolvedTitle) {
      const label = String(assessment.componentType).replace(/_/g, " ");
      resolvedTitle = `${assessment.course.name} · ${label}`;
    }
  }

  if (course && !resolvedTitle) {
    resolvedTitle = course.name;
  }

  if (project && !resolvedTitle) {
    resolvedTitle = project.name;
  }

  if (problem) {
    if (!dsaTopicId) dsaTopicId = problem.topicId;
    if (!resolvedTitle) resolvedTitle = problem.title;
  }

  if (topic && !resolvedTitle) {
    resolvedTitle = `DSA · ${topic.name}`;
  } else if (dsaTopicId && !resolvedTitle && !topic) {
    const resolvedTopic = await prisma.dsaTopic.findFirst({
      where: { id: dsaTopicId, userId },
      select: { name: true },
    });
    if (resolvedTopic) resolvedTitle = `DSA · ${resolvedTopic.name}`;
  }

  if (!resolvedTitle) {
    const fallbackByType: Record<FocusTargetTypeValue, string> = {
      course: "Subject Study",
      assessment: "Assignment / Exam Prep",
      task: "Task Focus",
      dsa: "DSA Practice",
      project: "Project Work",
      general: "Deep Work Session",
    };
    resolvedTitle = fallbackByType[input.targetType];
  }

  return {
    title: resolvedTitle,
    courseId,
    taskId,
    assessmentId,
    projectId,
    dsaTopicId,
    dsaProblemId,
  };
}

function revalidateFocusViews() {
  revalidatePath("/focus");
  revalidatePath("/today");
  revalidatePath("/brief");
  revalidatePath("/reviews");
}

export async function getActiveFocusSessionAction(): Promise<{
  ok: boolean;
  activeSession: ActiveFocusTimerState | null;
}> {
  try {
    const userId = await getCurrentUserId();
    const activeSession = await getActiveFocusSession(userId);
    return { ok: true, activeSession };
  } catch {
    return { ok: false, activeSession: null };
  }
}

export async function startFocusSessionAction(
  rawInput: z.infer<typeof StartFocusSchema>
): Promise<{ ok: true; id: string; title: string } | { ok: false; error: string }> {
  try {
    const userId = await getCurrentUserId();
    const input = StartFocusSchema.parse(rawInput);

    if (input.clientRequestId) {
      const existingByReq = await prisma.focusSession.findUnique({
        where: {
          userId_clientRequestId: {
            userId,
            clientRequestId: input.clientRequestId,
          },
        },
        select: { id: true, title: true },
      });
      if (existingByReq) {
        return { ok: true, id: existingByReq.id, title: existingByReq.title };
      }
    }

    const now = getNow();
    const [timezone, existingActive, resolved, ownerProfiles] = await Promise.all([
      getUserTimezone(userId),
      prisma.focusSession.findMany({
        where: { userId, status: { in: ["active", "paused"] } },
      }),
      resolveTargetDetails(userId, input),
      ensureProfilesForOwner(userId).catch(() => null),
    ]);
    const localDate = parseDateOnly(getTodayInTimezone(timezone, now));

    // Close any lingering active/paused sessions in parallel if requested
    if (existingActive.length > 0 && input.replaceActive) {
      let anyCompleted = false;
      await Promise.all(
        existingActive.map((prev) => {
          const endRef = prev.pausedAt ?? now;
          const elapsed = Math.max(
            0,
            Math.floor((endRef.getTime() - prev.startedAt.getTime()) / 1000) -
              prev.pausedSeconds
          );
          const shouldComplete = input.replaceMode === "complete" && elapsed >= 60;
          if (shouldComplete) anyCompleted = true;
          return prisma.focusSession.update({
            where: { id: prev.id },
            data: {
              status: shouldComplete ? "completed" : "cancelled",
              endedAt: now,
              durationSeconds: elapsed,
            },
          });
        })
      );
      if (anyCompleted) {
        invalidateActivityStreakCache(userId);
      }
    }

    const created = await prisma.focusSession.create({
      data: {
        userId,
        profileId: ownerProfiles?.primary.id ?? null,
        shareWithPartner: ownerProfiles?.primary.shareLiveFocus ?? true,
        mode: input.mode,
        targetType: input.targetType,
        status: "active",
        title: resolved.title,
        courseId: resolved.courseId,
        taskId: resolved.taskId,
        assessmentId: resolved.assessmentId,
        projectId: resolved.projectId,
        dsaTopicId: resolved.dsaTopicId,
        dsaProblemId: resolved.dsaProblemId,
        plannedMinutes: input.plannedMinutes ?? null,
        pomodoroWorkMin: input.pomodoroWorkMin ?? null,
        pomodoroBreakMin: input.pomodoroBreakMin ?? null,
        startedAt: now,
        localDate,
        clientRequestId: input.clientRequestId ?? null,
      },
      select: { id: true, title: true },
    });

    await notifyPartnerFocusStarted({
      starterUserId: userId,
      sessionId: created.id,
      sessionTitle: created.title,
      mode: input.mode,
      shareWithPartner: ownerProfiles?.primary.shareLiveFocus ?? true,
    }).catch(() => {});

    revalidateFocusViews();
    return { ok: true, id: created.id, title: created.title };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to start focus session",
    };
  }
}

export async function pauseFocusSessionAction(input: {
  id: string;
  pausedAtMs?: number;
  pausedSeconds?: number;
  completedCycles?: number;
}): Promise<{ ok: boolean }> {
  try {
    const userId = await getCurrentUserId();
    const existing = await prisma.focusSession.findFirst({
      where: { id: input.id, userId },
      select: { id: true },
    });
    if (!existing) return { ok: false };

    await prisma.focusSession.update({
      where: { id: existing.id },
      data: {
        status: "paused",
        pausedAt: input.pausedAtMs ? new Date(input.pausedAtMs) : getNow(),
        ...(input.pausedSeconds !== undefined
          ? { pausedSeconds: Math.max(0, Math.round(input.pausedSeconds)) }
          : {}),
        ...(input.completedCycles !== undefined
          ? { completedCycles: Math.max(0, input.completedCycles) }
          : {}),
      },
    });
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

export async function resumeFocusSessionAction(input: {
  id: string;
  pausedSeconds: number;
}): Promise<{ ok: boolean }> {
  try {
    const userId = await getCurrentUserId();
    const existing = await prisma.focusSession.findFirst({
      where: { id: input.id, userId },
      select: { id: true },
    });
    if (!existing) return { ok: false };

    await prisma.focusSession.update({
      where: { id: existing.id },
      data: {
        status: "active",
        pausedAt: null,
        pausedSeconds: Math.max(0, Math.round(input.pausedSeconds)),
      },
    });
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

const CompleteFocusSchema = z.object({
  id: z.string().min(1),
  durationSeconds: z.number().int().min(0).max(86400),
  completedCycles: z.number().int().min(0).max(100).optional(),
  focusRating: z.number().int().min(1).max(5).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
});

export async function completeFocusSessionAction(
  rawInput: z.infer<typeof CompleteFocusSchema>
): Promise<{ ok: boolean; error?: string }> {
  try {
    const userId = await getCurrentUserId();
    const input = CompleteFocusSchema.parse(rawInput);

    const existing = await prisma.focusSession.findFirst({
      where: { id: input.id, userId },
      select: { id: true, status: true },
    });
    if (!existing) return { ok: false, error: "Session not found" };
    if (existing.status === "completed") {
      return { ok: true };
    }
    if (existing.status === "cancelled") {
      return { ok: false, error: "Session was already cancelled" };
    }

    await prisma.focusSession.update({
      where: { id: existing.id },
      data: {
        status: "completed",
        endedAt: getNow(),
        pausedAt: null,
        durationSeconds: input.durationSeconds,
        completedCycles: input.completedCycles ?? 0,
        focusRating: input.focusRating ?? null,
        notes: input.notes?.trim() || null,
      },
    });

    invalidateActivityStreakCache(userId);
    revalidateFocusViews();
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to save session",
    };
  }
}

export async function cancelFocusSessionAction(input: {
  id: string;
  durationSeconds?: number;
}): Promise<{ ok: boolean }> {
  try {
    const userId = await getCurrentUserId();
    const existing = await prisma.focusSession.findFirst({
      where: { id: input.id, userId },
      select: { id: true, status: true },
    });
    if (!existing) return { ok: false };

    // Never overwrite an already-completed or already-cancelled session (e.g. from a stale timer)
    if (existing.status !== "active" && existing.status !== "paused") {
      return { ok: true };
    }

    await prisma.focusSession.update({
      where: { id: existing.id },
      data: {
        status: "cancelled",
        endedAt: getNow(),
        pausedAt: null,
        durationSeconds: Math.max(0, Math.round(input.durationSeconds ?? 0)),
      },
    });

    revalidateFocusViews();
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

const ManualLogSchema = z.object({
  mode: FocusModeSchema,
  targetType: FocusTargetTypeSchema,
  title: z.string().trim().min(1).max(160).optional(),
  durationMinutes: z.number().int().min(1).max(720),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  courseId: z.string().min(1).nullable().optional(),
  taskId: z.string().min(1).nullable().optional(),
  assessmentId: z.string().min(1).nullable().optional(),
  projectId: z.string().min(1).nullable().optional(),
  dsaTopicId: z.string().min(1).nullable().optional(),
  dsaProblemId: z.string().min(1).nullable().optional(),
  focusRating: z.number().int().min(1).max(5).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
});

export async function logManualFocusSessionAction(
  rawInput: z.infer<typeof ManualLogSchema>
): Promise<{ ok: boolean; error?: string }> {
  try {
    const userId = await getCurrentUserId();
    const input = ManualLogSchema.parse(rawInput);
    const [resolved, ownerProfiles] = await Promise.all([
      resolveTargetDetails(userId, input),
      ensureProfilesForOwner(userId).catch(() => null),
    ]);
    const endedAt = getNow();
    const durationSeconds = input.durationMinutes * 60;
    const startedAt = new Date(endedAt.getTime() - durationSeconds * 1000);

    await prisma.focusSession.create({
      data: {
        userId,
        profileId: ownerProfiles?.primary.id ?? null,
        shareWithPartner: ownerProfiles?.primary.shareLiveFocus ?? true,
        mode: input.mode,
        targetType: input.targetType,
        status: "completed",
        title: resolved.title,
        notes: input.notes?.trim() || null,
        focusRating: input.focusRating ?? null,
        courseId: resolved.courseId,
        taskId: resolved.taskId,
        assessmentId: resolved.assessmentId,
        projectId: resolved.projectId,
        dsaTopicId: resolved.dsaTopicId,
        dsaProblemId: resolved.dsaProblemId,
        plannedMinutes: input.mode === "pomodoro" ? input.durationMinutes : null,
        completedCycles: input.mode === "pomodoro" ? Math.max(1, Math.round(input.durationMinutes / 25)) : 0,
        startedAt,
        endedAt,
        durationSeconds,
        localDate: parseDateOnly(input.date),
      },
    });

    invalidateActivityStreakCache(userId);
    revalidateFocusViews();
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to log session",
    };
  }
}

const UpdateFocusSessionSchema = z.object({
  id: z.string().min(1),
  notes: z.string().max(2000).nullable(),
  focusRating: z.number().int().min(1).max(5).nullable(),
  status: z.enum(["completed", "cancelled"]).optional(),
  durationMinutes: z.number().int().min(1).max(1440).optional(),
});

export async function updateFocusSessionAction(
  rawInput: z.infer<typeof UpdateFocusSessionSchema>
): Promise<{ ok: boolean; error?: string }> {
  try {
    const userId = await getCurrentUserId();
    const input = UpdateFocusSessionSchema.parse(rawInput);
    const existing = await prisma.focusSession.findFirst({
      where: { id: input.id, userId },
      select: { id: true, status: true, durationSeconds: true },
    });
    if (!existing) return { ok: false, error: "Session not found" };

    const data: {
      notes: string | null;
      focusRating: number | null;
      status?: "completed" | "cancelled";
      durationSeconds?: number;
    } = {
      notes: input.notes?.trim() || null,
      focusRating: input.focusRating,
    };

    const statusChanged =
      input.status !== undefined && input.status !== existing.status;
    if (input.status !== undefined) {
      data.status = input.status;
    }

    const durationChanged = input.durationMinutes !== undefined;
    if (input.durationMinutes !== undefined) {
      data.durationSeconds = input.durationMinutes * 60;
    }

    await prisma.focusSession.update({
      where: { id: existing.id },
      data,
    });

    if (statusChanged || durationChanged) {
      invalidateActivityStreakCache(userId);
    }
    revalidateFocusViews();
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to update session",
    };
  }
}

export async function deleteFocusSessionAction(id: string): Promise<{ ok: boolean }> {
  try {
    const userId = await getCurrentUserId();
    await prisma.focusSession.deleteMany({
      where: { id, userId },
    });
    invalidateActivityStreakCache(userId);
    revalidateFocusViews();
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

const FocusSettingsSchema = z.object({
  defaultMode: FocusModeSchema,
  pomodoroWorkMin: z.number().int().min(5).max(120),
  shortBreakMin: z.number().int().min(1).max(45),
  longBreakMin: z.number().int().min(5).max(90),
  cyclesBeforeLongBreak: z.number().int().min(1).max(8),
  dailyGoalMinutes: z.number().int().min(15).max(720),
  autoStartBreaks: z.boolean(),
  soundEnabled: z.boolean(),
});

export async function updateFocusSettingsAction(
  rawInput: z.infer<typeof FocusSettingsSchema>
): Promise<{ ok: boolean; error?: string }> {
  try {
    const userId = await getCurrentUserId();
    const input = FocusSettingsSchema.parse(rawInput);

    await prisma.focusSettings.upsert({
      where: { userId },
      create: {
        userId,
        defaultMode: input.defaultMode as FocusModeValue,
        pomodoroWorkMin: input.pomodoroWorkMin,
        shortBreakMin: input.shortBreakMin,
        longBreakMin: input.longBreakMin,
        cyclesBeforeLongBreak: input.cyclesBeforeLongBreak,
        dailyGoalMinutes: input.dailyGoalMinutes,
        autoStartBreaks: input.autoStartBreaks,
        soundEnabled: input.soundEnabled,
      },
      update: {
        defaultMode: input.defaultMode as FocusModeValue,
        pomodoroWorkMin: input.pomodoroWorkMin,
        shortBreakMin: input.shortBreakMin,
        longBreakMin: input.longBreakMin,
        cyclesBeforeLongBreak: input.cyclesBeforeLongBreak,
        dailyGoalMinutes: input.dailyGoalMinutes,
        autoStartBreaks: input.autoStartBreaks,
        soundEnabled: input.soundEnabled,
      },
    });

    revalidateFocusViews();
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to update settings",
    };
  }
}
