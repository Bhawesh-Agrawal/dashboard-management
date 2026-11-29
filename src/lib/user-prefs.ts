/**
 * Unified per-request + short-TTL user preferences loader (C4).
 * Replaces 4 separate preference queries with a single batched read,
 * deduplicated per request via React cache() and cached for 60s cross-request
 * (invalidated immediately on settings save).
 */
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import { DEFAULT_TIMEZONE } from "@/lib/timezone";
import {
  getDefaultBriefUserConfig,
  parseBriefUserConfig,
} from "@/features/briefs/lib/settings";
import type { BriefCardId } from "@/features/briefs/lib/payload-v2";

export interface UserPrefsSnapshot {
  timezone: string;
  weatherLocation: {
    name: string | null;
    latitude: number | null;
    longitude: number | null;
  };
  briefSettings: {
    morningEnabled: boolean;
    morningTime: string;
    middayEnabled: boolean;
    middayTime: string;
    eveningEnabled: boolean;
    eveningTime: string;
    classReminderMinutes: number;
    eventReminderMinutes: number;
    quietHoursStart: string;
    quietHoursEnd: string;
    aiHeadline: boolean;
    includeAqi: boolean;
    cardOrder: BriefCardId[];
    enabledCards: BriefCardId[];
  };
  dashboardLayout: {
    widgetOrder: string[];
    hiddenWidgets: string[];
    accentColor: string | null;
    themeMode: string;
  };
}

const PREFS_TTL_MS = 60_000;
const prefsCache = new Map<string, { data: UserPrefsSnapshot; cachedAt: number }>();

export function invalidateUserPrefs(userId?: string) {
  if (userId) {
    prefsCache.delete(userId);
  } else {
    prefsCache.clear();
  }
}

export function buildDefaultUserPrefs(): UserPrefsSnapshot {
  const briefDefaults = getDefaultBriefUserConfig();
  return {
    timezone: DEFAULT_TIMEZONE,
    weatherLocation: { name: null, latitude: null, longitude: null },
    briefSettings: {
      morningEnabled: true,
      morningTime: "07:00",
      middayEnabled: briefDefaults.middayEnabled,
      middayTime: briefDefaults.middayTime,
      eveningEnabled: true,
      eveningTime: "20:30",
      classReminderMinutes: 10,
      eventReminderMinutes: 15,
      quietHoursStart: "22:00",
      quietHoursEnd: "06:30",
      aiHeadline: briefDefaults.aiHeadline,
      includeAqi: briefDefaults.includeAqi,
      cardOrder: briefDefaults.cardOrder,
      enabledCards: briefDefaults.enabledCards,
    },
    dashboardLayout: {
      widgetOrder: [],
      hiddenWidgets: [],
      accentColor: null,
      themeMode: "light",
    },
  };
}

const loadUserPrefsFromDb = async (userId: string): Promise<UserPrefsSnapshot> => {
  const now = Date.now();
  const cached = prefsCache.get(userId);
  if (cached && now - cached.cachedAt < PREFS_TTL_MS) {
    return cached.data;
  }

  const defaults = buildDefaultUserPrefs();

  const [dashboardPref, notifPrefs] = await Promise.all([
    prisma.userDashboardPreference.findUnique({ where: { userId } }),
    prisma.notificationPreference.findMany({ where: { userId } }),
  ]);

  const tzPref = notifPrefs.find((p) => p.timezone != null);
  const locPref = notifPrefs.find((p) => p.locationLat != null && p.locationLon != null);
  const morning = notifPrefs.find((p) => p.type === "morning_brief");
  const midday = notifPrefs.find((p) => p.type === "midday_brief");
  const evening = notifPrefs.find((p) => p.type === "evening_brief");
  const classPref = notifPrefs.find((p) => p.type === "class_start");
  const eventPref = notifPrefs.find((p) => p.type === "calendar_event");
  const quietPref = notifPrefs.find((p) => p.quietHoursStart && p.quietHoursEnd);
  const parsedBrief = parseBriefUserConfig(morning?.briefConfig, midday ?? null);

  const snapshot: UserPrefsSnapshot = {
    timezone: tzPref?.timezone || defaults.timezone,
    weatherLocation: {
      name: locPref?.locationName ?? null,
      latitude: locPref?.locationLat ?? null,
      longitude: locPref?.locationLon ?? null,
    },
    briefSettings: {
      morningEnabled: morning ? morning.enabled : defaults.briefSettings.morningEnabled,
      morningTime: morning?.dailySummaryTime ?? defaults.briefSettings.morningTime,
      middayEnabled: parsedBrief.middayEnabled,
      middayTime: parsedBrief.middayTime,
      eveningEnabled: evening ? evening.enabled : defaults.briefSettings.eveningEnabled,
      eveningTime: evening?.dailySummaryTime ?? defaults.briefSettings.eveningTime,
      classReminderMinutes: classPref?.reminderMinutes ?? defaults.briefSettings.classReminderMinutes,
      eventReminderMinutes: eventPref?.reminderMinutes ?? defaults.briefSettings.eventReminderMinutes,
      quietHoursStart: quietPref?.quietHoursStart ?? defaults.briefSettings.quietHoursStart,
      quietHoursEnd: quietPref?.quietHoursEnd ?? defaults.briefSettings.quietHoursEnd,
      aiHeadline: parsedBrief.aiHeadline,
      includeAqi: parsedBrief.includeAqi,
      cardOrder: parsedBrief.cardOrder,
      enabledCards: parsedBrief.enabledCards,
    },
    dashboardLayout: dashboardPref
      ? {
          widgetOrder: (dashboardPref.widgetOrder as string[]) || [],
          hiddenWidgets: dashboardPref.hiddenWidgets,
          accentColor: dashboardPref.accentColor,
          themeMode: dashboardPref.themeMode,
        }
      : defaults.dashboardLayout,
  };

  prefsCache.set(userId, { data: snapshot, cachedAt: now });
  return snapshot;
};

/**
 * Loads all user preferences in a single batched query, cached per-request via React cache().
 */
export const getUserPrefs = cache(async (explicitUserId?: string): Promise<UserPrefsSnapshot> => {
  try {
    const userId = explicitUserId || (await getCurrentUserId());
    if (!userId) return buildDefaultUserPrefs();
    return await loadUserPrefsFromDb(userId);
  } catch {
    return buildDefaultUserPrefs();
  }
});
