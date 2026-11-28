"use server";

import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";

export interface TicketAiConsentState {
  ticketAiConsentAt: string | null;
  ticketAiEnabled: boolean;
}

export async function getTicketAiConsentAction(): Promise<TicketAiConsentState> {
  const userId = await getCurrentUserId();
  const pref = await prisma.userDashboardPreference.findUnique({
    where: { userId },
    select: {
      ticketAiConsentAt: true,
      ticketAiEnabled: true,
    },
  });
  return {
    ticketAiConsentAt: pref?.ticketAiConsentAt ? pref.ticketAiConsentAt.toISOString() : null,
    ticketAiEnabled: pref?.ticketAiEnabled ?? false,
  };
}

export async function recordTicketAiConsentAction(
  enabled: boolean
): Promise<TicketAiConsentState> {
  const userId = await getCurrentUserId();
  const existing = await prisma.userDashboardPreference.findUnique({
    where: { userId },
    select: { ticketAiConsentAt: true },
  });
  const consentAt = existing?.ticketAiConsentAt ?? new Date();

  const updated = await prisma.userDashboardPreference.upsert({
    where: { userId },
    create: {
      userId,
      ticketAiConsentAt: consentAt,
      ticketAiEnabled: enabled,
    },
    update: {
      ticketAiConsentAt: consentAt,
      ticketAiEnabled: enabled,
    },
    select: {
      ticketAiConsentAt: true,
      ticketAiEnabled: true,
    },
  });

  return {
    ticketAiConsentAt: updated.ticketAiConsentAt ? updated.ticketAiConsentAt.toISOString() : null,
    ticketAiEnabled: updated.ticketAiEnabled,
  };
}

export async function setTicketAiEnabledAction(
  enabled: boolean
): Promise<TicketAiConsentState> {
  return recordTicketAiConsentAction(enabled);
}
