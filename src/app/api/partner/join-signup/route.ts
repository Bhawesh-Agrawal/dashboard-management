import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient as createServerSupabase } from "@/features/auth/lib/supabase-server";
import { prisma } from "@/lib/prisma";
import { getPublicOriginFromHeaders } from "@/lib/public-origin";

const JoinSignupSchema = z.object({
  code: z.string().trim().min(4).max(32),
  email: z.string().trim().email(),
  password: z.string().min(6).max(128),
  displayName: z.string().trim().min(1).max(48),
  appMode: z.enum(["partner_lite", "full"]).default("partner_lite"),
  connectImmediately: z.boolean().default(true),
});

/**
 * Allows an invited partner to create their own Supabase account even if public
 * ALLOW_SIGNUP is closed, gated strictly by a valid pending Partnership invite code.
 */
export async function POST(request: NextRequest) {
  try {
    const raw = await request.json();
    const parsed = JoinSignupSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Please provide a valid name, email, and 6+ char password." },
        { status: 400 }
      );
    }

    const { code, email, password, displayName, appMode, connectImmediately } =
      parsed.data;
    const normalizedCode = code.toUpperCase();

    const invite = await prisma.partnership.findUnique({
      where: { inviteCode: normalizedCode },
    });

    if (!invite || invite.status !== "pending") {
      return NextResponse.json(
        { error: "Invite code is invalid or already used." },
        { status: 404 }
      );
    }

    const origin = getPublicOriginFromHeaders(
      request.headers,
      request.nextUrl.origin
    );
    const nextPath = connectImmediately
      ? appMode === "partner_lite"
        ? "/p"
        : "/partner"
      : appMode === "partner_lite"
        ? "/p"
        : "/today";

    const supabase = await createServerSupabase();
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(nextPath)}`,
        data: {
          preferred_app_mode: appMode,
          display_name: displayName,
        },
      },
    });

    if (error || !data.user?.id) {
      return NextResponse.json(
        { error: error?.message || "Could not create account." },
        { status: 400 }
      );
    }

    const newUserId = data.user.id;

    // Create their personal profile (never forced into partner mode unless they choose to connect)
    await prisma.personProfile.upsert({
      where: { ownerUserId_slot: { ownerUserId: newUserId, slot: "primary" } },
      create: {
        ownerUserId: newUserId,
        slot: "primary",
        appMode,
        displayName,
        timezone: "Asia/Kolkata",
        identityColor: appMode === "partner_lite" ? "#F06A4E" : "#2563EB",
        accentColor: appMode === "partner_lite" ? "#F06A4E" : "#18181B",
      },
      update: {
        appMode,
        displayName,
      },
    });

    if (connectImmediately && invite.requesterUserId !== newUserId) {
      await prisma.partnership.update({
        where: { id: invite.id },
        data: {
          partnerUserId: newUserId,
          status: "active",
          acceptedAt: new Date(),
        },
      });
    }

    return NextResponse.json({
      ok: true,
      needsEmailConfirmation: !data.session,
      redirectTo: appMode === "partner_lite" ? "/p" : "/today",
    });
  } catch (error) {
    console.error("[Partner Join Signup] Failed:", error);
    return NextResponse.json(
      { error: "Failed to complete invite signup." },
      { status: 500 }
    );
  }
}
