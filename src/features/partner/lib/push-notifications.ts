import { prisma } from "@/lib/prisma";
import { getNow } from "@/lib/clock";
import { DEFAULT_TIMEZONE, getTodayInTimezone } from "@/lib/timezone";
import {
  buildDedupKey,
  dispatchNotifications,
} from "@/features/notifications/lib/engine";

/**
 * Sends a Web Push notification to the user's active partner whenever a focus session starts
 * (from either normal `/focus` or `/p/focus`). Fails silently on transient errors.
 */
export async function notifyPartnerFocusStarted(input: {
  starterUserId: string;
  sessionId: string;
  sessionTitle: string;
  mode: "pomodoro" | "stopwatch";
  shareWithPartner?: boolean;
}): Promise<void> {
  if (input.shareWithPartner === false) return;
  if (typeof prisma.partnership?.findFirst !== "function") return;

  const partnership = await prisma.partnership
    .findFirst({
      where: {
        status: "active",
        OR: [
          { requesterUserId: input.starterUserId },
          { partnerUserId: input.starterUserId },
        ],
      },
      select: {
        requesterUserId: true,
        partnerUserId: true,
      },
    })
    .catch(() => null);

  if (!partnership) return;

  const recipientUserId =
    partnership.requesterUserId === input.starterUserId
      ? partnership.partnerUserId
      : partnership.requesterUserId;
  if (!recipientUserId || recipientUserId === input.starterUserId) return;

  const [starterProfile, recipientProfile] = await Promise.all([
    prisma.personProfile
      .findUnique({
        where: {
          ownerUserId_slot: { ownerUserId: input.starterUserId, slot: "primary" },
        },
        select: { displayName: true, shareLiveFocus: true },
      })
      .catch(() => null),
    prisma.personProfile
      .findUnique({
        where: {
          ownerUserId_slot: { ownerUserId: recipientUserId, slot: "primary" },
        },
        select: { appMode: true, timezone: true },
      })
      .catch(() => null),
  ]);

  if (starterProfile?.shareLiveFocus === false) return;

  const now = getNow();
  const recipientTz = recipientProfile?.timezone || DEFAULT_TIMEZONE;
  const occurrenceDate = getTodayInTimezone(recipientTz, now);
  const starterName = starterProfile?.displayName?.trim() || "Your partner";
  const modeLabel = input.mode === "pomodoro" ? "Pomodoro" : "Focus Timer";
  const body = input.sessionTitle?.trim()
    ? `${modeLabel}: ${input.sessionTitle.trim()}`
    : `${starterName} just started a live focus session`;

  await dispatchNotifications(
    [
      {
        userId: recipientUserId,
        type: "partner_live_focus",
        entityId: input.sessionId,
        occurrenceDate,
        scheduledFor: now,
        dedupKey: buildDedupKey("partner_live_focus", input.sessionId, occurrenceDate),
        title: `${starterName} started focusing`,
        body,
        url: recipientProfile?.appMode === "partner_lite" ? "/p/focus" : "/partner",
        urgency: "high",
        ttlSeconds: 900,
        requireInteraction: false,
      },
    ],
    { now }
  ).catch((err) => {
    console.warn("[notifyPartnerFocusStarted] Dispatch warning:", err);
  });
}
