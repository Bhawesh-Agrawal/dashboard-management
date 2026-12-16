import { NextResponse } from "next/server";
import { isUnauthorizedError } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getActiveActor } from "@/features/partner/lib/actor";

export async function GET() {
  try {
    const actor = await getActiveActor();
    if (!actor.partnerConnected || !actor.partnerUserId || !actor.otherProfile) {
      return NextResponse.json({
        partnerConnected: false,
        partnerLiveSession: null,
        lastCompletedSession: null,
        recentReactions: [],
      });
    }

    const [partnerLiveSession, recentReactions, lastCompletedSession] = await Promise.all([
      actor.otherProfile.shareLiveFocus
        ? prisma.focusSession.findFirst({
            where: {
              userId: actor.partnerUserId,
              shareWithPartner: true,
              status: { in: ["active", "paused"] },
            },
            orderBy: { startedAt: "desc" },
            select: {
              id: true,
              userId: true,
              mode: true,
              status: true,
              title: true,
              taskId: true,
              plannedMinutes: true,
              pomodoroWorkMin: true,
              completedCycles: true,
              startedAt: true,
              pausedAt: true,
              pausedSeconds: true,
              localDate: true,
            },
          })
        : Promise.resolve(null),

      prisma.partnerReaction.findMany({
        where: { toProfileId: actor.activeProfile.id },
        orderBy: { createdAt: "desc" },
        take: 10,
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
      }),

      prisma.focusSession.findFirst({
        where: {
          userId: actor.partnerUserId,
          shareWithPartner: true,
          status: "completed",
        },
        orderBy: { endedAt: "desc" },
        select: {
          id: true,
          title: true,
          durationSeconds: true,
          endedAt: true,
        },
      }),
    ]);

    return NextResponse.json({
      partnerConnected: true,
      partnerLiveSession: partnerLiveSession
        ? {
            ...partnerLiveSession,
            startedAt: partnerLiveSession.startedAt.toISOString(),
            pausedAt: partnerLiveSession.pausedAt?.toISOString() ?? null,
            localDate: partnerLiveSession.localDate.toISOString().split("T")[0],
          }
        : null,
      lastCompletedSession: lastCompletedSession
        ? {
            ...lastCompletedSession,
            endedAt: lastCompletedSession.endedAt?.toISOString() ?? null,
          }
        : null,
      recentReactions: recentReactions.map((r) => ({
        ...r,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    if (isUnauthorizedError(error)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    console.error("[Partner Live GET] Failed:", error);
    return NextResponse.json({ error: "Failed to fetch live status" }, { status: 500 });
  }
}
