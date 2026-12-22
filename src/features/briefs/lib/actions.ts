"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUserId } from "@/lib/auth";
import { getNow } from "@/lib/clock";
import { formatDateOnly } from "@/lib/timezone";
import { getUserTimezone } from "@/lib/timezone-server";
import { getLocalTimeParts } from "@/features/notifications/lib/scheduler";
import { generateAndPersistBrief } from "./generate";
import { getDailyBriefByDate, getLatestDailyBriefs } from "./storage";
import {
  isBriefPayloadV2,
  parseStoredBriefPayload,
  type AnyBriefPayload,
  type BriefKindV2,
  type BriefPayloadV2,
} from "./payload-v2";

function addDaysDateOnly(dateOnly: string, days: number): string {
  const d = new Date(`${dateOnly}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function resolveTargetDateForKind(
  now: Date,
  timezone: string,
  kind: BriefKindV2
): string {
  const todayStr = getLocalTimeParts(now, timezone).dateOnly;
  return kind === "evening" ? addDaysDateOnly(todayStr, 1) : todayStr;
}

export async function getLatestDailyBriefsAction(): Promise<{
  morning: { kind: BriefKindV2; forDate: string; generatedAt: string; payload: AnyBriefPayload } | null;
  midday: { kind: BriefKindV2; forDate: string; generatedAt: string; payload: AnyBriefPayload } | null;
  evening: { kind: BriefKindV2; forDate: string; generatedAt: string; payload: AnyBriefPayload } | null;
  targetDates: Record<BriefKindV2, string>;
}> {
  const userId = await getCurrentUserId();
  const timezone = await getUserTimezone(userId);
  const now = getNow();
  const todayStr = getLocalTimeParts(now, timezone).dateOnly;
  const tomorrowStr = addDaysDateOnly(todayStr, 1);

  const { morning, midday, evening } = await getLatestDailyBriefs(userId);
  const serialize = (
    row: typeof morning,
    kind: BriefKindV2
  ) => {
    if (!row) return null;
    const payload = parseStoredBriefPayload(row.payload);
    if (!payload) return null;
    return {
      kind,
      forDate: formatDateOnly(row.forDate),
      generatedAt: row.generatedAt.toISOString(),
      payload,
    };
  };

  return {
    morning: serialize(morning, "morning"),
    midday: serialize(midday, "midday"),
    evening: serialize(evening, "evening"),
    targetDates: {
      morning: todayStr,
      midday: todayStr,
      evening: tomorrowStr,
    },
  };
}

/**
 * Idempotently ensure a daily brief exists for the active kind and target date.
 * Returns the existing brief if already generated; only generates once per (kind, forDate).
 */
export async function ensureDailyBriefAction(kind: BriefKindV2): Promise<{
  success: boolean;
  payload?: BriefPayloadV2;
  alreadyExists?: boolean;
  error?: string;
}> {
  try {
    const userId = await getCurrentUserId();
    const timezone = await getUserTimezone(userId);
    const now = getNow();
    const forDate = resolveTargetDateForKind(now, timezone, kind);

    const existing = await getDailyBriefByDate(userId, kind, forDate).catch(
      () => null
    );
    if (existing) {
      const parsed = parseStoredBriefPayload(existing.payload);
      if (parsed && isBriefPayloadV2(parsed)) {
        return { success: true, payload: parsed, alreadyExists: true };
      }
    }

    const payload = await generateAndPersistBrief({
      userId,
      kind,
      now,
      timezone,
      force: false,
    });
    revalidatePath("/brief");
    revalidatePath("/today");
    return { success: true, payload, alreadyExists: false };
  } catch (error) {
    console.error("Failed to ensure daily brief:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to load brief",
    };
  }
}

export async function regenerateBriefAction(
  kind: BriefKindV2
): Promise<{
  success: boolean;
  payload?: BriefPayloadV2;
  error?: string;
  cooldownRemainingSec?: number;
}> {
  return ensureDailyBriefAction(kind);
}
