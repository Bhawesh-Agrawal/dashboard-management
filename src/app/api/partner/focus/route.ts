import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isUnauthorizedError } from "@/lib/auth";
import { getNow } from "@/lib/clock";
import { prisma } from "@/lib/prisma";
import { getTodayInTimezone, parseDateOnly } from "@/lib/timezone";
import { invalidateActivityStreakCache } from "@/features/routines/lib/streaks";
import { getActiveActor } from "@/features/partner/lib/actor";
import { notifyPartnerFocusStarted } from "@/features/partner/lib/push-notifications";
import {
  embedRoutineIdInNotes,
  extractRoutineIdFromNotes,
  stripRoutineMarkerFromNotes,
} from "@/features/partner/lib/routine-focus";

const PartnerFocusActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("start"),
    mode: z.enum(["pomodoro", "stopwatch"]).default("pomodoro"),
    taskId: z.string().min(1).nullable().optional(),
    routineId: z.string().min(1).nullable().optional(),
    title: z.string().trim().min(1).max(160).optional(),
    plannedMinutes: z.number().int().min(1).max(240).nullable().optional(),
    pomodoroWorkMin: z.number().int().min(5).max(120).nullable().optional(),
    pomodoroBreakMin: z.number().int().min(1).max(60).nullable().optional(),
    clientRequestId: z.string().min(1).max(100).optional(),
    shareWithPartner: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("pause"),
    sessionId: z.string().min(1),
  }),
  z.object({
    action: z.literal("resume"),
    sessionId: z.string().min(1),
  }),
  z.object({
    action: z.literal("complete"),
    sessionId: z.string().min(1),
    durationSeconds: z.number().int().min(0).max(86400).optional(),
    completedCycles: z.number().int().min(0).max(50).optional(),
    focusRating: z.number().int().min(1).max(5).nullable().optional(),
    notes: z.string().max(1000).nullable().optional(),
    markTaskDone: z.boolean().optional(),
    markRoutineDone: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("cancel"),
    sessionId: z.string().min(1),
  }),
]);

function serializeFocusSession(
  fs: {
    id: string;
    userId: string;
    profileId: string | null;
    mode: "pomodoro" | "stopwatch";
    targetType: string;
    status: "active" | "paused" | "completed" | "cancelled";
    title: string;
    notes: string | null;
    focusRating: number | null;
    taskId: string | null;
    plannedMinutes: number | null;
    pomodoroWorkMin: number | null;
    pomodoroBreakMin: number | null;
    completedCycles: number;
    startedAt: Date;
    pausedAt: Date | null;
    pausedSeconds: number;
    endedAt: Date | null;
    durationSeconds: number;
    localDate: Date;
    shareWithPartner: boolean;
    updatedAt: Date;
  },
  ownerSlot: "primary" | "partner"
) {
  return {
    id: fs.id,
    userId: fs.userId,
    profileId: fs.profileId,
    ownerSlot,
    mode: fs.mode,
    targetType: fs.targetType,
    status: fs.status,
    title: fs.title,
    notes: stripRoutineMarkerFromNotes(fs.notes),
    focusRating: fs.focusRating,
    taskId: fs.taskId,
    routineId: extractRoutineIdFromNotes(fs.notes),
    plannedMinutes: fs.plannedMinutes,
    pomodoroWorkMin: fs.pomodoroWorkMin,
    pomodoroBreakMin: fs.pomodoroBreakMin,
    completedCycles: fs.completedCycles,
    startedAt: fs.startedAt.toISOString(),
    pausedAt: fs.pausedAt?.toISOString() ?? null,
    pausedSeconds: fs.pausedSeconds,
    endedAt: fs.endedAt?.toISOString() ?? null,
    durationSeconds: fs.durationSeconds,
    localDate: fs.localDate.toISOString().split("T")[0],
    shareWithPartner: fs.shareWithPartner,
    updatedAt: fs.updatedAt.toISOString(),
  };
}

export async function POST(request: NextRequest) {
  try {
    const actor = await getActiveActor();
    const raw = await request.json();
    const parsed = PartnerFocusActionSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid focus payload", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const payload = parsed.data;
    const now = getNow();
    const profileFilter =
      actor.slot === "primary"
        ? { OR: [{ profileId: actor.activeProfile.id }, { profileId: null }] }
        : { profileId: actor.activeProfile.id };

    if (payload.action === "start") {
      // Auto-complete any existing active/paused session for THIS profile only
      await prisma.focusSession.updateMany({
        where: {
          userId: actor.userId,
          ...profileFilter,
          status: { in: ["active", "paused"] },
        },
        data: {
          status: "cancelled",
          endedAt: now,
        },
      });

      let resolvedTitle = payload.title?.trim() || "Focus Session";
      let resolvedTaskId: string | null = null;
      let resolvedRoutineId: string | null = null;

      if (payload.taskId) {
        const task = await prisma.task.findFirst({
          where: { id: payload.taskId, userId: actor.userId },
          select: { id: true, title: true },
        });
        if (task) {
          resolvedTaskId = task.id;
          if (!payload.title?.trim()) resolvedTitle = task.title;
        }
      } else if (payload.routineId) {
        const routine = await prisma.routine.findFirst({
          where: { id: payload.routineId, userId: actor.userId },
          select: { id: true, name: true },
        });
        if (routine) {
          resolvedRoutineId = routine.id;
          if (!payload.title?.trim()) resolvedTitle = routine.name;
        }
      }

      const workMin = payload.pomodoroWorkMin ?? actor.activeProfile.pomodoroWorkMin;
      const breakMin = payload.pomodoroBreakMin ?? actor.activeProfile.shortBreakMin;
      const localDateStr = getTodayInTimezone(actor.activeProfile.timezone, now);

      const session = await prisma.focusSession.create({
        data: {
          userId: actor.userId,
          profileId: actor.activeProfile.id,
          shareWithPartner: payload.shareWithPartner ?? actor.activeProfile.shareLiveFocus,
          mode: payload.mode,
          targetType: resolvedTaskId ? "task" : "general",
          status: "active",
          title: resolvedTitle,
          notes: embedRoutineIdInNotes(null, resolvedRoutineId),
          taskId: resolvedTaskId,
          plannedMinutes: payload.plannedMinutes ?? (payload.mode === "pomodoro" ? workMin : null),
          pomodoroWorkMin: payload.mode === "pomodoro" ? workMin : null,
          pomodoroBreakMin: payload.mode === "pomodoro" ? breakMin : null,
          startedAt: now,
          localDate: parseDateOnly(localDateStr),
          clientRequestId: payload.clientRequestId ?? null,
        },
      });

      await notifyPartnerFocusStarted({
        starterUserId: actor.userId,
        sessionId: session.id,
        sessionTitle: session.title,
        mode: session.mode,
        shareWithPartner: session.shareWithPartner,
      }).catch(() => {});

      return NextResponse.json({
        session: serializeFocusSession(session, actor.slot),
      });
    }

    const existing = await prisma.focusSession.findFirst({
      where: {
        id: payload.sessionId,
        userId: actor.userId,
        ...profileFilter,
      },
    });
    if (!existing) {
      return NextResponse.json({ error: "Focus session not found" }, { status: 404 });
    }

    if (payload.action === "pause") {
      if (existing.status !== "active") {
        return NextResponse.json({ session: serializeFocusSession(existing, actor.slot) });
      }
      const updated = await prisma.focusSession.update({
        where: { id: existing.id },
        data: { status: "paused", pausedAt: now },
      });
      return NextResponse.json({ session: serializeFocusSession(updated, actor.slot) });
    }

    if (payload.action === "resume") {
      if (existing.status !== "paused") {
        return NextResponse.json({ session: serializeFocusSession(existing, actor.slot) });
      }
      const extraPausedSec = existing.pausedAt
        ? Math.max(0, Math.floor((now.getTime() - existing.pausedAt.getTime()) / 1000))
        : 0;
      const updated = await prisma.focusSession.update({
        where: { id: existing.id },
        data: {
          status: "active",
          pausedAt: null,
          pausedSeconds: existing.pausedSeconds + extraPausedSec,
        },
      });
      return NextResponse.json({ session: serializeFocusSession(updated, actor.slot) });
    }

    if (payload.action === "cancel") {
      if (existing.status === "completed") {
        return NextResponse.json({ session: serializeFocusSession(existing, actor.slot) });
      }
      const updated = await prisma.focusSession.update({
        where: { id: existing.id },
        data: { status: "cancelled", endedAt: now },
      });
      return NextResponse.json({ session: serializeFocusSession(updated, actor.slot) });
    }

    // action === "complete"
    const extraPausedSec = existing.pausedAt
      ? Math.max(0, Math.floor((now.getTime() - existing.pausedAt.getTime()) / 1000))
      : 0;
    const totalPaused = existing.pausedSeconds + extraPausedSec;
    const computedDuration = Math.max(
      0,
      Math.floor((now.getTime() - existing.startedAt.getTime()) / 1000) - totalPaused
    );
    const finalDuration =
      typeof payload.durationSeconds === "number"
        ? payload.durationSeconds
        : computedDuration;

    const linkedRoutineId = extractRoutineIdFromNotes(existing.notes);
    const updatedNotes =
      payload.notes !== undefined
        ? embedRoutineIdInNotes(payload.notes, linkedRoutineId)
        : existing.notes;

    const updated = await prisma.focusSession.update({
      where: { id: existing.id },
      data: {
        status: "completed",
        endedAt: now,
        pausedAt: null,
        pausedSeconds: totalPaused,
        durationSeconds: finalDuration,
        completedCycles: payload.completedCycles ?? existing.completedCycles,
        focusRating: payload.focusRating ?? existing.focusRating,
        notes: updatedNotes,
      },
    });

    if (payload.markTaskDone && existing.taskId) {
      await prisma.task.updateMany({
        where: { id: existing.taskId, userId: actor.userId },
        data: { status: "done", completedAt: now },
      });
    }

    let createdCompletion: {
      id: string;
      routineId: string;
      date: string;
      value: number;
      completedAt: string;
    } | null = null;

    if (payload.markRoutineDone && linkedRoutineId && existing.status !== "completed") {
      const routine = await prisma.routine.findFirst({
        where: { id: linkedRoutineId, userId: actor.userId },
        select: { id: true, targetValue: true },
      });
      if (routine) {
        const target = Math.max(1, routine.targetValue ?? 1);
        const existingComp = await prisma.routineCompletion.findUnique({
          where: {
            routineId_date: {
              routineId: routine.id,
              date: existing.localDate,
            },
          },
        });
        const nextVal = existingComp
          ? Math.min(target, existingComp.value + 1)
          : 1;
        const savedComp = await prisma.routineCompletion.upsert({
          where: {
            routineId_date: {
              routineId: routine.id,
              date: existing.localDate,
            },
          },
          create: {
            routineId: routine.id,
            date: existing.localDate,
            value: nextVal,
            completedAt: now,
          },
          update: {
            value: nextVal,
            completedAt: now,
          },
        });
        createdCompletion = {
          id: savedComp.id,
          routineId: savedComp.routineId,
          date: savedComp.date.toISOString().split("T")[0],
          value: savedComp.value,
          completedAt: savedComp.completedAt.toISOString(),
        };
      }
    }

    invalidateActivityStreakCache(actor.userId);

    return NextResponse.json({
      session: serializeFocusSession(updated, actor.slot),
      routineCompletion: createdCompletion,
    });
  } catch (error) {
    if (isUnauthorizedError(error)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    console.error("[Partner Focus POST] Failed:", error);
    return NextResponse.json({ error: "Failed to update focus session" }, { status: 500 });
  }
}
