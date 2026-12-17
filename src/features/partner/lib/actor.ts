import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";

export type ProfileSlotValue = "primary" | "partner";

export interface PersonProfileRecord {
  id: string;
  ownerUserId: string;
  slot: ProfileSlotValue;
  appMode: "full" | "partner_lite";
  displayName: string;
  username: string | null;
  avatarUrl: string | null;
  avatarKey: string | null;
  bio: string | null;
  accentColor: string | null;
  identityColor: string | null;
  themeMode: string;
  timezone: string;
  dailyTodoGoal: number;
  dailyHabitGoal: number;
  dailyFocusGoalMin: number;
  pomodoroWorkMin: number;
  shortBreakMin: number;
  longBreakMin: number;
  soundEnabled: boolean;
  autoStartBreaks: boolean;
  shareTodos: boolean;
  shareRoutines: boolean;
  shareHabits: boolean;
  shareLiveFocus: boolean;
  updatedAt: Date;
}

export interface PartnershipSummary {
  id: string;
  status: "pending" | "active" | "ended";
  inviteCode: string;
  requesterUserId: string;
  partnerUserId: string | null;
  createdAt: Date;
  acceptedAt: Date | null;
}

export interface ActiveActor {
  userId: string;
  slot: ProfileSlotValue;
  activeProfile: PersonProfileRecord;
  otherProfile: PersonProfileRecord | null;
  primaryProfile: PersonProfileRecord;
  partnerProfile: PersonProfileRecord | null;
  partnerUserId: string | null;
  partnerConnected: boolean;
  activePartnership: PartnershipSummary | null;
  pendingInvite: PartnershipSummary | null;
}

const PROFILE_SELECT = {
  id: true,
  ownerUserId: true,
  slot: true,
  appMode: true,
  displayName: true,
  username: true,
  avatarUrl: true,
  avatarKey: true,
  bio: true,
  accentColor: true,
  identityColor: true,
  themeMode: true,
  timezone: true,
  dailyTodoGoal: true,
  dailyHabitGoal: true,
  dailyFocusGoalMin: true,
  pomodoroWorkMin: true,
  shortBreakMin: true,
  longBreakMin: true,
  soundEnabled: true,
  autoStartBreaks: true,
  shareTodos: true,
  shareRoutines: true,
  shareHabits: true,
  shareLiveFocus: true,
  updatedAt: true,
} as const;

async function safeUpsertPrimaryProfile(
  args: Parameters<typeof prisma.personProfile.upsert>[0]
): Promise<PersonProfileRecord> {
  try {
    return (await prisma.personProfile.upsert(args)) as PersonProfileRecord;
  } catch (err) {
    const row = await prisma.personProfile.findUnique({
      where: args.where,
      select: PROFILE_SELECT,
    });
    if (row) return row as PersonProfileRecord;
    throw err;
  }
}

/**
 * Ensures the user's primary PersonProfile exists (1 profile per Supabase user).
 */
export async function ensureProfilesForOwner(userId: string): Promise<{
  primary: PersonProfileRecord;
}> {
  const existing = await prisma.personProfile.findUnique({
    where: { ownerUserId_slot: { ownerUserId: userId, slot: "primary" } },
    select: PROFILE_SELECT,
  });

  if (existing) {
    return { primary: existing as PersonProfileRecord };
  }

  const [notifs, focusSettings, prefs, authMeta] = await Promise.all([
    prisma.notificationPreference.findFirst({
      where: { userId, timezone: { not: null } },
      select: { timezone: true },
    }),
    prisma.focusSettings.findUnique({
      where: { userId },
      select: {
        pomodoroWorkMin: true,
        shortBreakMin: true,
        longBreakMin: true,
        dailyGoalMinutes: true,
        soundEnabled: true,
        autoStartBreaks: true,
      },
    }),
    prisma.userDashboardPreference.findUnique({
      where: { userId },
      select: { accentColor: true, themeMode: true },
    }),
    (async () => {
      try {
        const { createClient } = await import("@/features/auth/lib/supabase-server");
        const supabase = await createClient();
        const { data } = await supabase.auth.getUser();
        return data.user?.user_metadata ?? null;
      } catch {
        return null;
      }
    })(),
  ]);

  const tz = notifs?.timezone || "Asia/Kolkata";
  const metaAppMode =
    authMeta?.preferred_app_mode === "partner_lite" ? "partner_lite" : "full";
  const metaDisplayName =
    typeof authMeta?.display_name === "string" && authMeta.display_name.trim()
      ? authMeta.display_name.trim()
      : "Me";

  const primary = await safeUpsertPrimaryProfile({
    where: { ownerUserId_slot: { ownerUserId: userId, slot: "primary" } },
    create: {
      ownerUserId: userId,
      slot: "primary",
      appMode: metaAppMode,
      displayName: metaDisplayName,
      identityColor: metaAppMode === "partner_lite" ? "#F06A4E" : "#2563EB",
      accentColor:
        prefs?.accentColor ??
        (metaAppMode === "partner_lite" ? "#F06A4E" : "#18181B"),
      themeMode: prefs?.themeMode ?? "light",
      timezone: tz,
      dailyFocusGoalMin: focusSettings?.dailyGoalMinutes ?? 120,
      pomodoroWorkMin: focusSettings?.pomodoroWorkMin ?? 25,
      shortBreakMin: focusSettings?.shortBreakMin ?? 5,
      longBreakMin: focusSettings?.longBreakMin ?? 15,
      soundEnabled: focusSettings?.soundEnabled ?? true,
      autoStartBreaks: focusSettings?.autoStartBreaks ?? false,
    },
    update: {},
    select: PROFILE_SELECT,
  });

  return { primary };
}

/**
 * Resolves the authenticated user, their PersonProfile, and any active Partnership
 * linking two separate Supabase accounts.
 */
export const getActiveActor = cache(async (): Promise<ActiveActor> => {
  const userId = await getCurrentUserId();
  const [profiles, partnerships] = await Promise.all([
    ensureProfilesForOwner(userId),
    prisma.partnership
      .findMany({
        where: {
          status: { in: ["active", "pending"] },
          OR: [{ requesterUserId: userId }, { partnerUserId: userId }],
        },
        orderBy: { createdAt: "desc" },
        take: 5,
      })
      .catch(() => []),
  ]);

  const activePartnership =
    (partnerships.find((p) => p.status === "active") as PartnershipSummary | undefined) ?? null;
  const pendingInvite =
    (partnerships.find(
      (p) => p.status === "pending" && p.requesterUserId === userId
    ) as PartnershipSummary | undefined) ?? null;

  if (activePartnership) {
    const linkedPartnerUserId =
      activePartnership.requesterUserId === userId
        ? activePartnership.partnerUserId
        : activePartnership.requesterUserId;

    if (linkedPartnerUserId) {
      const partnerOwned = await ensureProfilesForOwner(linkedPartnerUserId);
      return {
        userId,
        slot: "primary",
        activeProfile: profiles.primary,
        otherProfile: partnerOwned.primary,
        primaryProfile: profiles.primary,
        partnerProfile: partnerOwned.primary,
        partnerUserId: linkedPartnerUserId,
        partnerConnected: true,
        activePartnership,
        pendingInvite,
      };
    }
  }

  return {
    userId,
    slot: "primary",
    activeProfile: profiles.primary,
    otherProfile: null,
    primaryProfile: profiles.primary,
    partnerProfile: null,
    partnerUserId: null,
    partnerConnected: false,
    activePartnership: null,
    pendingInvite,
  };
});

/**
 * Lightweight 1-row check used by AppLayout to route `partner_lite` accounts to `/p`.
 */
export const getPrimaryAppMode = cache(
  async (userId: string): Promise<"full" | "partner_lite"> => {
    const row = await prisma.personProfile.findUnique({
      where: { ownerUserId_slot: { ownerUserId: userId, slot: "primary" } },
      select: { appMode: true },
    });
    return row?.appMode === "partner_lite" ? "partner_lite" : "full";
  }
);
