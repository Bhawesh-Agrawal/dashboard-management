import { Suspense } from "react";
import TodayPageClient from "@/features/dashboard/components/today-page-client";
import { getCurrentUserId } from "@/lib/auth";
import { getNow } from "@/lib/clock";
import { getDsaDueSummary } from "@/features/dsa/lib/summary";
import { WeatherTodaySection } from "@/features/dashboard/components/weather-today-section";
import { formatDateOnly, getTodayInTimezone } from "@/lib/timezone";
import { getUserPrefs } from "@/lib/user-prefs";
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
  let briefSummary: BriefTodaySummary | null = null;
  let todayAcademicLines: string[] = [];
  let nextTrip: NextTripSummary | null = null;
  let weatherProps: {
    latitude: number | null;
    longitude: number | null;
    locationName: string | null;
    dateOnly: string;
    includeAqi: boolean;
  } | null = null;

  try {
    const userId = await getCurrentUserId();
    const now = getNow();
    // Load prefs in 1 batched query (cached 60s + per-request)
    const prefs = await getUserPrefs(userId);
    const tz = prefs.timezone;
    const todayStr = getTodayInTimezone(tz, now);
    const tomorrowStr = addDaysToDateStr(todayStr, 1);

    // Single parallel DB stage — no external HTTP calls on the critical path
    const [dsa, academicEntries, semesters, upcomingTrip, latestBrief] =
      await Promise.all([
        getDsaDueSummary(userId, now),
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

    weatherProps = {
      latitude: prefs.weatherLocation.latitude,
      longitude: prefs.weatherLocation.longitude,
      locationName: prefs.weatherLocation.name,
      dateOnly: todayStr,
      includeAqi: prefs.briefSettings.includeAqi ?? true,
    };
  } catch {
    dsaSummary = null;
    weatherProps = null;
  }

  const weatherSlot = weatherProps ? (
    <Suspense
      fallback={
        <div className="h-24 rounded-xl border border-border bg-card animate-pulse" />
      }
    >
      <WeatherTodaySection
        latitude={weatherProps.latitude}
        longitude={weatherProps.longitude}
        locationName={weatherProps.locationName}
        dateOnly={weatherProps.dateOnly}
        includeAqi={weatherProps.includeAqi}
      />
    </Suspense>
  ) : null;

  return (
    <div>
      <TodayPageClient
        dsaSummary={dsaSummary}
        weatherSlot={weatherSlot}
        briefSummary={briefSummary}
        todayAcademicLines={todayAcademicLines}
        nextTrip={nextTrip}
      />
    </div>
  );
}
