import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isUnauthorizedError } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getActiveActor } from "@/features/partner/lib/actor";
import { toProfileSummary } from "@/features/partner/lib/queries";

const UpdateProfileSchema = z.object({
  displayName: z.string().trim().min(1).max(48).optional(),
  username: z.string().trim().max(32).nullable().optional(),
  bio: z.string().trim().max(140).nullable().optional(),
  appMode: z.enum(["full", "partner_lite"]).optional(),
  avatarUrl: z.string().max(250_000).nullable().optional(),
  avatarKey: z.string().max(256).nullable().optional(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(),
  identityColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(),
  themeMode: z.enum(["light", "dark", "system"]).optional(),
  timezone: z.string().min(1).max(64).optional(),
  dailyTodoGoal: z.number().int().min(1).max(50).optional(),
  dailyHabitGoal: z.number().int().min(1).max(30).optional(),
  dailyFocusGoalMin: z.number().int().min(10).max(720).optional(),
  pomodoroWorkMin: z.number().int().min(5).max(120).optional(),
  shortBreakMin: z.number().int().min(1).max(45).optional(),
  longBreakMin: z.number().int().min(5).max(60).optional(),
  soundEnabled: z.boolean().optional(),
  autoStartBreaks: z.boolean().optional(),
  shareTodos: z.boolean().optional(),
  shareRoutines: z.boolean().optional(),
  shareHabits: z.boolean().optional(),
  shareLiveFocus: z.boolean().optional(),
});

export async function GET() {
  try {
    const actor = await getActiveActor();
    return NextResponse.json({
      slot: actor.slot,
      partnerConnected: actor.partnerConnected,
      activeProfile: toProfileSummary(actor.activeProfile),
      otherProfile: actor.otherProfile ? toProfileSummary(actor.otherProfile) : null,
    });
  } catch (error) {
    if (isUnauthorizedError(error)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    return NextResponse.json({ error: "Failed to fetch profile" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const actor = await getActiveActor();
    const raw = await request.json();
    const parsed = UpdateProfileSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid profile payload", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const data = parsed.data;
    if (
      data.avatarUrl &&
      !data.avatarUrl.startsWith("https://") &&
      !data.avatarUrl.startsWith("http://") &&
      !data.avatarUrl.startsWith("data:image/") &&
      !data.avatarUrl.startsWith("/")
    ) {
      return NextResponse.json({ error: "Unsupported avatar URL" }, { status: 400 });
    }

    const updated = await prisma.personProfile.update({
      where: { id: actor.activeProfile.id },
      data,
    });

    // Keep legacy timezone/focus prefs aligned for the primary profile
    if (actor.slot === "primary" && data.timezone) {
      await prisma.notificationPreference.updateMany({
        where: { userId: actor.userId },
        data: { timezone: data.timezone },
      });
    }

    return NextResponse.json({
      activeProfile: toProfileSummary(updated),
    });
  } catch (error) {
    if (isUnauthorizedError(error)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    console.error("[Partner Profile PATCH] Failed:", error);
    return NextResponse.json({ error: "Failed to update profile" }, { status: 500 });
  }
}
