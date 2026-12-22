import { prisma } from "@/lib/prisma";
import { ownerWhere } from "@/lib/owner-scoping";
import { getNow } from "@/lib/clock";
import type { ActiveActor, PersonProfileRecord } from "./actor";
import type {
  PartnerBundle,
  PartnerDsaActivityItem,
  PartnerFocusSessionItem,
  PartnerProfileSummary,
  PartnerReactionItem,
  PartnerRoutineCompletionItem,
  PartnerRoutineItem,
  PartnerTaskItem,
} from "../types";
import {
  extractRoutineIdFromNotes,
  stripRoutineMarkerFromNotes,
} from "./routine-focus";

export function toProfileSummary(p: PersonProfileRecord): PartnerProfileSummary {
  return {
    id: p.id,
    slot: p.slot,
    appMode: p.appMode,
    displayName: p.displayName,
    username: p.username,
    avatarUrl: p.avatarUrl,
    bio: p.bio,
    accentColor: p.accentColor,
    identityColor: p.identityColor,
    themeMode: p.themeMode,
    timezone: p.timezone,
    dailyTodoGoal: p.dailyTodoGoal,
    dailyHabitGoal: p.dailyHabitGoal,
    dailyFocusGoalMin: p.dailyFocusGoalMin,
    pomodoroWorkMin: p.pomodoroWorkMin,
    shortBreakMin: p.shortBreakMin,
    longBreakMin: p.longBreakMin,
    soundEnabled: p.soundEnabled,
    autoStartBreaks: p.autoStartBreaks,
    shareTodos: p.shareTodos,
    shareRoutines: p.shareRoutines,
    shareHabits: p.shareHabits,
    shareLiveFocus: p.shareLiveFocus,
  };
}

function makePlaceholderPartner(tz = "Asia/Kolkata"): PartnerProfileSummary {
  return {
    id: "unconnected-partner",
    slot: "partner",
    appMode: "partner_lite",
    displayName: "Partner",
    username: null,
    avatarUrl: null,
    bio: null,
    accentColor: "#F06A4E",
    identityColor: "#F06A4E",
    themeMode: "light",
    timezone: tz,
    dailyTodoGoal: 5,
    dailyHabitGoal: 3,
    dailyFocusGoalMin: 120,
    pomodoroWorkMin: 25,
    shortBreakMin: 5,
    longBreakMin: 15,
    soundEnabled: true,
    autoStartBreaks: false,
    shareTodos: true,
    shareRoutines: true,
    shareHabits: true,
    shareLiveFocus: true,
  };
}

/**
 * Fetches personal + connected partner data in a single batched Promise.all (zero N+1 queries).
 */
export async function getPartnerBundle(actor: ActiveActor): Promise<PartnerBundle> {
  const {
    userId,
    activeProfile,
    otherProfile,
    partnerUserId,
    partnerConnected,
    activePartnership,
    pendingInvite,
  } = actor;

  const now = getNow();
  const since180d = new Date(now.getTime() - 180 * 24 * 60 * 60 * 1000);
  // Partner-lite accounts never own legacy unowned (userId: null) records.
  // Using strict userId scoping prevents the primary user's legacy data from
  // leaking into a partner's heatmap, streaks, or daily totals.
  const ownerFilter =
    activeProfile.appMode === "partner_lite"
      ? { userId }
      : ownerWhere(userId);
  const hasPartner = partnerConnected && Boolean(partnerUserId) && Boolean(otherProfile);

  const taskWhere = hasPartner
    ? {
        OR: [
          ownerFilter,
          ...(otherProfile!.shareTodos
            ? [
                {
                  userId: partnerUserId!,
                  ...(otherProfile!.appMode === "full"
                    ? { OR: [{ shareWithPartner: true }, { profileId: null }] }
                    : { shareWithPartner: true }),
                },
              ]
            : []),
        ],
      }
    : ownerFilter;

  const routineWhere = hasPartner
    ? {
        OR: [
          ownerFilter,
          { userId: partnerUserId!, shareWithPartner: true },
        ],
      }
    : ownerFilter;

  const focusUserIds = hasPartner ? [userId, partnerUserId!] : [userId];

  const [
    rawTasks,
    rawRoutines,
    rawCompletions,
    rawFocusSessions,
    focusTotalsByTask,
    rawReactions,
    rawDsaAttempts,
  ] = await Promise.all([
    prisma.task.findMany({
      where: taskWhere,
      select: {
        id: true,
        userId: true,
        profileId: true,
        title: true,
        notes: true,
        dueDate: true,
        scheduledStart: true,
        scheduledEnd: true,
        priority: true,
        status: true,
        completedAt: true,
        estimatedDuration: true,
        shareWithPartner: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: [{ status: "asc" }, { priority: "asc" }, { dueDate: "asc" }],
      take: 400,
    }),

    prisma.routine.findMany({
      where: routineWhere,
      select: {
        id: true,
        userId: true,
        profileId: true,
        name: true,
        kind: true,
        timeOfDay: true,
        specificTime: true,
        streakGoal: true,
        activeDays: true,
        icon: true,
        color: true,
        targetValue: true,
        unit: true,
        shareWithPartner: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: [{ kind: "asc" }, { timeOfDay: "asc" }, { name: "asc" }],
    }),

    prisma.routineCompletion.findMany({
      where: {
        routine: routineWhere,
        date: { gte: since180d },
      },
      select: {
        id: true,
        routineId: true,
        date: true,
        value: true,
        completedAt: true,
      },
      orderBy: { date: "desc" },
    }),

    prisma.focusSession.findMany({
      where: {
        userId: { in: focusUserIds },
        OR: [
          { localDate: { gte: since180d } },
          { status: { in: ["active", "paused"] } },
        ],
      },
      select: {
        id: true,
        userId: true,
        profileId: true,
        mode: true,
        targetType: true,
        status: true,
        title: true,
        notes: true,
        focusRating: true,
        taskId: true,
        plannedMinutes: true,
        pomodoroWorkMin: true,
        pomodoroBreakMin: true,
        completedCycles: true,
        startedAt: true,
        pausedAt: true,
        pausedSeconds: true,
        endedAt: true,
        durationSeconds: true,
        localDate: true,
        shareWithPartner: true,
        updatedAt: true,
      },
      orderBy: { startedAt: "desc" },
      take: 500,
    }),

    prisma.focusSession.groupBy({
      by: ["taskId"],
      where: {
        status: "completed",
        taskId: { not: null },
        OR: [
          { userId },
          ...(hasPartner ? [{ userId: partnerUserId!, shareWithPartner: true }] : []),
        ],
      },
      _sum: {
        durationSeconds: true,
      },
    }),

    prisma.partnerReaction.findMany({
      where: {
        OR: [
          { ownerUserId: userId },
          ...(partnerUserId ? [{ ownerUserId: partnerUserId }] : []),
          { fromProfileId: activeProfile.id },
          { toProfileId: activeProfile.id },
        ],
      },
      select: {
        id: true,
        fromProfileId: true,
        toProfileId: true,
        targetType: true,
        targetId: true,
        emoji: true,
        message: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: 60,
    }),

    typeof prisma.dsaAttempt?.findMany === "function"
      ? prisma.dsaAttempt.findMany({
          where: {
            userId: { in: focusUserIds },
            attemptDate: { gte: since180d },
          },
          select: {
            id: true,
            userId: true,
            attemptDate: true,
            attemptedAt: true,
            classification: true,
            timeSpentMin: true,
            isRevision: true,
            problem: {
              select: {
                title: true,
                difficulty: true,
              },
            },
          },
          orderBy: { attemptedAt: "desc" },
          take: 200,
        })
      : Promise.resolve([]),
  ]);

  const focusedMinutesByTaskId = new Map<string, number>();
  for (const row of focusTotalsByTask) {
    if (row.taskId) {
      focusedMinutesByTaskId.set(
        row.taskId,
        Math.round((row._sum.durationSeconds ?? 0) / 60)
      );
    }
  }

  const resolveOwnerSlot = (itemUserId: string | null): "primary" | "partner" => {
    if (hasPartner && itemUserId === partnerUserId) return "partner";
    return "primary";
  };

  const tasks: PartnerTaskItem[] = rawTasks
    .filter((t) => {
      const tSlot = resolveOwnerSlot(t.userId);
      if (tSlot === "primary") return true;
      return (
        hasPartner &&
        (t.shareWithPartner || t.profileId === null) &&
        otherProfile!.shareTodos
      );
    })
    .map((t) => ({
      id: t.id,
      userId: t.userId,
      profileId: t.profileId,
      ownerSlot: resolveOwnerSlot(t.userId),
      title: t.title,
      notes: t.notes,
      dueDate: t.dueDate?.toISOString() ?? null,
      scheduledStart: t.scheduledStart ?? null,
      scheduledEnd: t.scheduledEnd ?? null,
      priority: t.priority,
      status: t.status,
      completedAt: t.completedAt?.toISOString() ?? null,
      estimatedDuration: t.estimatedDuration ?? null,
      shareWithPartner: t.shareWithPartner,
      focusedMinutes: focusedMinutesByTaskId.get(t.id) ?? 0,
      createdAt: t.createdAt.toISOString(),
      updatedAt: t.updatedAt.toISOString(),
    }));

  const visibleRoutines = rawRoutines.filter((r) => {
    const rSlot = resolveOwnerSlot(r.userId);
    if (rSlot === "primary") return true;
    if (!hasPartner || !r.shareWithPartner) return false;
    return r.kind === "habit" ? otherProfile!.shareHabits : otherProfile!.shareRoutines;
  });

  const visibleRoutineIds = new Set(visibleRoutines.map((r) => r.id));

  const routines: PartnerRoutineItem[] = visibleRoutines.map((r) => ({
    id: r.id,
    userId: r.userId,
    profileId: r.profileId,
    ownerSlot: resolveOwnerSlot(r.userId),
    name: r.name,
    kind: r.kind,
    timeOfDay: r.timeOfDay,
    specificTime: r.specificTime,
    streakGoal: r.streakGoal,
    activeDays: r.activeDays,
    icon: r.icon ?? null,
    color: r.color ?? null,
    targetValue: r.targetValue ?? null,
    unit: r.unit ?? null,
    shareWithPartner: r.shareWithPartner,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }));

  const routineCompletions: PartnerRoutineCompletionItem[] = rawCompletions
    .filter((c) => visibleRoutineIds.has(c.routineId))
    .map((c) => ({
      id: c.id,
      routineId: c.routineId,
      date: c.date.toISOString().split("T")[0],
      value: c.value,
      completedAt: c.completedAt.toISOString(),
    }));

  const focusSessions: PartnerFocusSessionItem[] = rawFocusSessions
    .filter((fs) => {
      const fSlot = resolveOwnerSlot(fs.userId);
      if (fSlot === "primary") return true;
      if (!hasPartner || !fs.shareWithPartner) return false;
      if (fs.status === "active" || fs.status === "paused") {
        return otherProfile!.shareLiveFocus;
      }
      return true;
    })
    .map((fs) => ({
      id: fs.id,
      userId: fs.userId,
      profileId: fs.profileId,
      ownerSlot: resolveOwnerSlot(fs.userId),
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
    }));

  const reactions: PartnerReactionItem[] = rawReactions.map((r) => ({
    id: r.id,
    fromProfileId: r.fromProfileId,
    toProfileId: r.toProfileId,
    targetType: r.targetType,
    targetId: r.targetId,
    emoji: r.emoji,
    message: r.message,
    createdAt: r.createdAt.toISOString(),
  }));

  const partnerSharesDsa =
    hasPartner &&
    (otherProfile!.shareTodos ||
      otherProfile!.shareHabits ||
      otherProfile!.shareRoutines);

  const dsaActivity: PartnerDsaActivityItem[] = rawDsaAttempts
    .filter((a) => {
      const slot = resolveOwnerSlot(a.userId);
      if (slot === "primary") return true;
      return partnerSharesDsa;
    })
    .map((a) => ({
      id: a.id,
      userId: a.userId,
      ownerSlot: resolveOwnerSlot(a.userId),
      problemTitle: a.problem.title,
      difficulty: a.problem.difficulty,
      classification: a.classification,
      timeSpentMin: a.timeSpentMin,
      attemptDate: a.attemptDate.toISOString().split("T")[0],
      attemptedAt: a.attemptedAt.toISOString(),
      isRevision: a.isRevision,
    }));

  return {
    slot: "primary",
    currentUserId: userId,
    partnerUserId: hasPartner ? partnerUserId : null,
    partnerConnected: hasPartner,
    inviteCode: activePartnership?.inviteCode ?? pendingInvite?.inviteCode ?? null,
    activeProfile: toProfileSummary(activeProfile),
    otherProfile: otherProfile
      ? toProfileSummary(otherProfile)
      : makePlaceholderPartner(activeProfile.timezone),
    tasks,
    routines,
    routineCompletions,
    focusSessions,
    reactions,
    dsaActivity,
    serverTime: now.toISOString(),
  };
}
