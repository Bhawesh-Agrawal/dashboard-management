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

export const revalidate = 0;

export default async function TodayPage() {
  let dsaSummary = null;
  let weatherSummary: TodayWeatherSummary | null = null;
  let todayAcademicLines: string[] = [];
  let nextTrip: NextTripSummary | null = null;
  try {
    const userId = await getCurrentUserId();
    const now = getNow();
    const tz = await getUserTimezone();
    const todayStr = getTodayInTimezone(tz, now);
    const tomorrowStr = addDaysToDateStr(todayStr, 1);

    const [dsa, weatherLoc, briefSettings, academicEntries, semesters, upcomingTrip] =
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
      ]);
    nextTrip = upcomingTrip;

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
        todayAcademicLines={todayAcademicLines}
        nextTrip={nextTrip}
      />
    </div>
  );
}
