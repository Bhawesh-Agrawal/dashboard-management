import TodayPageClient from "@/features/dashboard/components/today-page-client";
import { getCurrentUserId } from "@/lib/auth";
import { getNow } from "@/lib/clock";
import { getDsaDueSummary } from "@/features/dsa/lib/summary";
import type { TodayWeatherSummary } from "@/features/dashboard/components/weather-today-card";
import { fetchRichWeather } from "@/features/briefs/lib/weather";
import {
  getBriefScheduleSettingsAction,
  getWeatherLocationAction,
} from "@/features/notifications/lib/actions";
import { formatDateOnly, getTodayInTimezone } from "@/lib/timezone";
import { getUserTimezone } from "@/lib/timezone-server";
import { getAcademicEntriesForRange } from "@/features/semesters/lib/calendar-queries";
import { semesterStatus } from "@/features/semesters/lib/status";
import { prisma } from "@/lib/prisma";
import {
  addDaysToDateStr,
  buildTodayAcademicLines,
} from "@/features/dashboard/lib/today-academic";
import { getNextUpcomingTrip, type NextTripSummary } from "@/features/tickets/lib/queries";
import type { BriefTodaySummary } from "@/features/briefs/components/brief-today-card";
import type { BriefKindV2 } from "@/features/briefs/lib/payload-v2";

export const revalidate = 0;

export default async function TodayPage() {
  let dsaSummary = null;
  let weatherSummary: TodayWeatherSummary | null = null;
  let briefSummary: BriefTodaySummary | null = null;
  let todayAcademicLines: string[] = [];
  let nextTrip: NextTripSummary | null = null;
  try {
    const userId = await getCurrentUserId();
    const now = getNow();
    const tz = await getUserTimezone();
    const todayStr = getTodayInTimezone(tz, now);
    const tomorrowStr = addDaysToDateStr(todayStr, 1);

    const [dsa, weatherLoc, briefSettings, academicEntries, semesters, upcomingTrip, latestBrief] =
      await Promise.all([
        getDsaDueSummary(userId, now),
        getWeatherLocationAction().catch(() => ({
          name: null,
          latitude: null,
          longitude: null,
        })),
        getBriefScheduleSettingsAction().catch(() => ({ includeAqi: true })),
        getAcademicEntriesForRange(userId, todayStr, tomorrowStr),
        prisma.semester.findMany({
          where: { userId },
          select: { id: true, name: true, startDate: true, endDate: true },
          orderBy: { startDate: "asc" },
        }),
        getNextUpcomingTrip(userId, now, 3).catch(() => null),
        prisma.dailyBrief
          .findFirst({
            where: { userId },
            orderBy: { generatedAt: "desc" },
            select: { kind: true, forDate: true, payload: true },
          })
          .catch(() => null),
      ]);
    nextTrip = upcomingTrip;

    if (latestBrief && latestBrief.payload && typeof latestBrief.payload === "object") {
      const p = latestBrief.payload as Record<string, unknown>;
      const kindMap: Record<string, BriefKindV2> = {
        morning: "morning",
        midday: "midday",
        evening: "evening",
      };
      const kind = kindMap[latestBrief.kind] ?? "morning";
      briefSummary = {
        kind,
        forDate: formatDateOnly(latestBrief.forDate),
        headline: typeof p.headline === "string" ? p.headline : undefined,
        nextUpLine: typeof p.nextUpLine === "string" ? p.nextUpLine : null,
        pushSummary:
          typeof p.pushSummary === "string"
            ? p.pushSummary
            : typeof p.headline === "string"
              ? p.headline
              : "Daily brief available",
      };
    }

    const activeSem = semesters.find((s) => semesterStatus(s, todayStr) === "active");
    const upcomingSem = !activeSem
      ? semesters.find((s) => semesterStatus(s, todayStr) === "upcoming")
      : undefined;

    todayAcademicLines = buildTodayAcademicLines({
      entries: academicEntries,
      todayStr,
      tomorrowStr,
      upcomingSemester: upcomingSem
        ? {
            id: upcomingSem.id,
            name: upcomingSem.name,
            startDate: formatDateOnly(upcomingSem.startDate),
          }
        : null,
    });

    dsaSummary = dsa;

    if (weatherLoc.latitude != null && weatherLoc.longitude != null) {
      const rich = await fetchRichWeather({
        latitude: weatherLoc.latitude,
        longitude: weatherLoc.longitude,
        dateOnly: todayStr,
        locationName: weatherLoc.name,
        includeAqi: briefSettings.includeAqi ?? true,
        now,
      }).catch(() => null);

      if (rich) {
        weatherSummary = {
          locationName: rich.locationName ?? weatherLoc.name ?? "Local",
          currentTempC: rich.currentTempC,
          feelsLikeC: rich.feelsLikeC,
          tempMinC: rich.tempMinC,
          tempMaxC: rich.tempMaxC,
          summaryLine: rich.summaryLine,
          adviceLine: rich.adviceLine,
          usAqi: rich.aqi?.usAqi ?? null,
          aqiCategory: rich.aqi?.category ?? null,
        };
      }
    }
  } catch {
    dsaSummary = null;
    weatherSummary = null;
  }

  return (
    <div>
      <TodayPageClient
        dsaSummary={dsaSummary}
        weatherSummary={weatherSummary}
        briefSummary={briefSummary}
        todayAcademicLines={todayAcademicLines}
        nextTrip={nextTrip}
      />
    </div>
  );
}
