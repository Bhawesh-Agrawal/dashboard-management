import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isUnauthorizedError } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getActiveActor } from "@/features/partner/lib/actor";

const ReactionSchema = z.object({
  targetType: z.enum(["task", "routine_completion", "focus_session"]),
  targetId: z.string().min(1).max(128),
  emoji: z.string().trim().min(1).max(12).default("👏"),
  message: z.string().trim().max(140).nullable().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const actor = await getActiveActor();
    const raw = await request.json();
    const parsed = ReactionSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid reaction payload", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    if (!actor.partnerConnected || !actor.otherProfile) {
      return NextResponse.json({ error: "No partner connected" }, { status: 400 });
    }

    const { targetType, targetId, emoji, message } = parsed.data;

    const reaction = await prisma.partnerReaction.create({
      data: {
        ownerUserId: actor.userId,
        fromProfileId: actor.activeProfile.id,
        toProfileId: actor.otherProfile.id,
        targetType,
        targetId,
        emoji,
        message: message ?? null,
      },
    });

    return NextResponse.json({
      reaction: {
        id: reaction.id,
        fromProfileId: reaction.fromProfileId,
        toProfileId: reaction.toProfileId,
        targetType: reaction.targetType,
        targetId: reaction.targetId,
        emoji: reaction.emoji,
        message: reaction.message,
        createdAt: reaction.createdAt.toISOString(),
      },
    });
  } catch (error) {
    if (isUnauthorizedError(error)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    console.error("[Partner Reactions POST] Failed:", error);
    return NextResponse.json({ error: "Failed to send reaction" }, { status: 500 });
  }
}
