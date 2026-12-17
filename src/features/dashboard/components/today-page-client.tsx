"use client";

import { useState, useEffect, useMemo } from "react";
import { useTasks, useRoutines, useEvents } from "@/lib/sync/hooks";
import {
  useDailyBriefsLocal,
  useDsaDueSummaryLocal,
  useFocusPageLocal,
  useProjectsLocal,
  useSemestersWithGpaLocal,
  useTripsLocal,
  useUserPrefsLocal,
} from "@/lib/sync/read-hooks";
import { db } from "@/lib/sync/db";
import { useLiveQuery } from "dexie-react-hooks";
import { TodayDashboard } from "@/features/dashboard/components/today-dashboard";
import type { DsaDueSummary } from "@/features/dsa/lib/summary";
import type { FocusTodaySummary } from "@/features/focus/lib/analytics-pure";
import type { ReactNode } from "react";
import type { TodayWeatherSummary } from "@/features/dashboard/components/weather-today-card";
import type { BriefTodaySummary } from "@/features/briefs/components/brief-today-card";
import type { NextTripSummary } from "@/features/tickets/lib/queries";
import type { DashboardData } from "@/types";

type ServerDashboardData = DashboardData & {
  widgetOrder: string[];
  hiddenWidgets: string[];
  dsaSummary?: DsaDueSummary | null;
  focusSummary?: FocusTodaySummary | null;
  briefSummary?: BriefTodaySummary | null;
  todayAcademicLines?: string[];
  nextTrip?: NextTripSummary | null;
  weatherSummary?: TodayWeatherSummary | null;
};

// Foreground-scoped cache: fetch /api/sync/dashboard once per foreground session,
// not on every navigation mount back to /today.
let cachedDashboardPayload: ServerDashboardData | null = null;
let cachedDashboardEtag: string | null = null;
let cachedDashboardFetchedAt = 0;
const DASHBOARD_FOREGROUND_TTL_MS = 60_000;

function computeLocalNextTrip(
  trips: ReturnType<typeof useTripsLocal>["trips"],
  segments: ReturnType<typeof useTripsLocal>["segments"],
  nowMs: number
): NextTripSummary | null {
  const horizon = nowMs + 3 * 24 * 60 * 60_000;
  const activeTrips = trips.filter((t) => t.status === "active");
  for (const trip of activeTrips) {
    const segs = segments
      .filter((s) => s.tripId === trip.id)
      .sort((a, b) => a.order - b.order);
    const nextSeg = segs.find(
      (s) =>
        new Date(s.departAt).getTime() >= nowMs - 2 * 60 * 60_000 &&
        new Date(s.departAt).getTime() <= horizon
    );
    if (nextSeg) {
      const departMs = new Date(nextSeg.departAt).getTime();
      return {
        tripId: trip.id,
        title: trip.title,
        kind: trip.kind,
        bookingRef: trip.bookingRef,
        fileId: null,
        fileMime: null,
        isWithin24h: departMs - nowMs <= 24 * 60 * 60_000,
        segment: {
          id: nextSeg.id,
          carrier: nextSeg.carrier,
          number: nextSeg.number,
          originCode: nextSeg.originCode,
          originCity: nextSeg.originCity,
          destCode: nextSeg.destCode,
          destCity: nextSeg.destCity,
          departAtIso: nextSeg.departAt,
          departTz: nextSeg.departTz,
          arriveAtIso: nextSeg.arriveAt,
          arriveTz: nextSeg.arriveTz,
          terminalDep: nextSeg.terminalDep,
          gateDep: nextSeg.gateDep,
          seat: nextSeg.seat,
        },
      };
    }
  }
  return null;
}

export default function TodayPageClient({
  dsaSummary,
  streakData,
  focusSummary,
  weatherSummary,
  weatherSlot,
  briefSummary,
  todayAcademicLines,
  nextTrip,
}: {
  dsaSummary?: DsaDueSummary | null;
  streakData?: DashboardData["streakData"] | null;
  focusSummary?: FocusTodaySummary | null;
  weatherSummary?: TodayWeatherSummary | null;
  weatherSlot?: ReactNode;
  briefSummary?: BriefTodaySummary | null;
  todayAcademicLines?: string[];
  nextTrip?: NextTripSummary | null;
}) {
  const [serverData, setServerData] = useState<ServerDashboardData | null>(cachedDashboardPayload);
  const [mountNowMs] = useState(() => Date.now());

  // Read synced entities from Dexie
  const allTasks = useTasks();
  const routines = useRoutines();
  const events = useEvents();
  const localSemestersState = useSemestersWithGpaLocal();
  const localProjectsState = useProjectsLocal();
  const localDsaDue = useDsaDueSummaryLocal();
  const localFocusState = useFocusPageLocal();
  const localBriefsState = useDailyBriefsLocal();
  const localTripsState = useTripsLocal();
  const localUserPrefs = useUserPrefsLocal();

  // Compute routines with streaks from Dexie completions
  const routinesWithStreaks = useLiveQuery(async () => {
    if (routines.length === 0) return [];

    const today = new Date();
    const todayDayOfWeek = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"][today.getDay()];

    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const thirtyDaysAgoStr = thirtyDaysAgo.toISOString();

    const routineIds = routines.map((r) => r.id);
    const completions = await db.routineCompletions
      .where("routineId")
      .anyOf(routineIds)
      .toArray();

    const recentCompletions = completions.filter((c) => c.date >= thirtyDaysAgoStr.split("T")[0]);

    const completionsByRoutine = new Map<string, { date: string; completedAt: string }[]>();
    for (const c of recentCompletions) {
      const list = completionsByRoutine.get(c.routineId) ?? [];
      list.push({ date: c.date, completedAt: c.completedAt });
      completionsByRoutine.set(c.routineId, list);
    }

    return routines.map((routine) => {
      const routineCompletions = completionsByRoutine.get(routine.id) ?? [];
      const todayTime = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
      const completedToday = routineCompletions.some(
        (c) => new Date(c.date).getTime() === todayTime
      );

      // Simple streak calculation
      let streak = 0;
      const completedSet = new Set(
        routineCompletions.map((c) => new Date(c.date).toISOString().split("T")[0])
      );
      const checkDate = new Date(today);
      while (streak < 365) {
        const key = checkDate.toISOString().split("T")[0];
        const dayName = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"][checkDate.getDay()];
        if (routine.activeDays.includes(dayName)) {
          if (completedSet.has(key)) {
            streak++;
          } else if (checkDate.toDateString() === today.toDateString()) {
            // Today not completed yet, don't break
          } else {
            break;
          }
        }
        checkDate.setDate(checkDate.getDate() - 1);
      }

      const lastCompleted = routineCompletions.length > 0 ? routineCompletions[0] : null;

      return {
        id: routine.id,
        name: routine.name,
        timeOfDay: routine.timeOfDay,
        specificTime: routine.specificTime,
        streakGoal: routine.streakGoal,
        activeDays: routine.activeDays,
        currentStreak: streak,
        completedToday,
        lastCompletedAt: lastCompleted ? new Date(lastCompleted.completedAt) : null,
        isActiveToday: routine.activeDays.includes(todayDayOfWeek),
      };
    });
  }, [routines]) ?? [];

  // Fetch server-only dashboard data once per foreground session
  useEffect(() => {
    async function fetchServerData() {
      const now = Date.now();
      if (
        cachedDashboardPayload &&
        now - cachedDashboardFetchedAt < DASHBOARD_FOREGROUND_TTL_MS
      ) {
        setServerData(cachedDashboardPayload);
        return;
      }

      try {
        const headers: HeadersInit = {};
        if (cachedDashboardEtag) {
          headers["If-None-Match"] = cachedDashboardEtag;
        }
        const res = await fetch("/api/sync/dashboard", {
          credentials: "include",
          headers,
        });
        if (res.status === 304 && cachedDashboardPayload) {
          cachedDashboardFetchedAt = Date.now();
          setServerData(cachedDashboardPayload);
          return;
        }
        if (res.ok) {
          const data = (await res.json()) as ServerDashboardData;
          cachedDashboardPayload = data;
          cachedDashboardEtag = res.headers.get("etag");
          cachedDashboardFetchedAt = Date.now();
          setServerData(data);
        }
      } catch (error) {
        console.error("Failed to fetch dashboard server data:", error);
      }
    }
    fetchServerData();
  }, []);

  // Build tasks from Dexie
  const today = new Date();
  const topTasks = useMemo(
    () => allTasks.filter((t) => t.starred && t.status === "open").slice(0, 3),
    [allTasks]
  );
  const allOpenTasks = useMemo(
    () =>
      allTasks
        .filter((t) => t.status === "open" && !topTasks.some((tt) => tt.id === t.id))
        .slice(0, 10),
    [allTasks, topTasks]
  );

  // Build upcoming deadlines from Dexie events + tasks
  const upcomingDeadlines = useMemo(() => {
    const deadlines: any[] = [];

    // Tasks with due dates
    for (const task of allTasks) {
      if (task.status === "open" && task.dueDate) {
        deadlines.push({
          id: task.id,
          title: task.title,
          date: new Date(task.dueDate),
          type: "task" as const,
          courseId: task.courseId,
          courseName: task.courseName,
          courseColor: task.courseColor,
        });
      }
    }

    const startOfToday = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate(),
      0,
      0,
      0,
      0
    );

    // Events (exclude events that ended before today)
    const seenEventKeys = new Set<string>();
    for (const event of events) {
      const eventStart = new Date(event.dateTime);
      const eventEnd = new Date(event.endTime || event.dateTime);
      if (Number.isNaN(eventStart.getTime()) || Number.isNaN(eventEnd.getTime())) {
        continue;
      }
      if (eventEnd < startOfToday) {
        continue;
      }
      const itemType = event.eventType === "birthday" ? ("birthday" as const) : ("event" as const);
      seenEventKeys.add(`${itemType}:${event.title.toLowerCase()}:${eventStart.toDateString()}`);
      deadlines.push({
        id: `event-${event.id}`,
        title: event.title,
        date: eventStart,
        type: itemType,
        location: event.location ?? undefined,
      });
    }

    // Add server-only deadlines (birthdays from server)
    if (serverData?.upcomingDeadlines) {
      for (const d of serverData.upcomingDeadlines) {
        const dDate = new Date(d.date);
        if (Number.isNaN(dDate.getTime()) || dDate < startOfToday) {
          continue;
        }
        const key = `${d.type}:${d.title.toLowerCase()}:${dDate.toDateString()}`;
        if (seenEventKeys.has(key)) {
          continue;
        }
        deadlines.push({
          ...d,
          date: dDate,
        });
      }
    }

    deadlines.sort((a, b) => a.date.getTime() - b.date.getTime());
    return deadlines;
  }, [allTasks, events, serverData]);

  // Merge routines from Dexie with server data
  const mergedRoutines = routinesWithStreaks.length > 0 ? routinesWithStreaks : serverData?.routines ?? [];

  // Derive local fallbacks from Phase 4 Dexie read models
  const localActiveProjects = useMemo(() => {
    const msByProj = new Map<string, Array<{ isDone: boolean; weight: number }>>();
    for (const m of localProjectsState.milestones) {
      const list = msByProj.get(m.projectId) ?? [];
      list.push({ isDone: m.isDone, weight: m.weight });
      msByProj.set(m.projectId, list);
    }
    return localProjectsState.projects
      .filter((p) => p.status !== "completed" && p.status !== "archived")
      .slice(0, 5)
      .map((p) => {
        const ms = msByProj.get(p.id) ?? [];
        const totalWeight = ms.reduce((sum, m) => sum + m.weight, 0);
        const doneWeight = ms.filter((m) => m.isDone).reduce((sum, m) => sum + m.weight, 0);
        return {
          id: p.id,
          name: p.name,
          color: p.color,
          progress: totalWeight > 0 ? Math.round((doneWeight / totalWeight) * 100) : 0,
        };
      });
  }, [localProjectsState.projects, localProjectsState.milestones]);

  const localBriefSummary = useMemo<BriefTodaySummary | null>(() => {
    const candidates = [localBriefsState.morning, localBriefsState.midday, localBriefsState.evening]
      .filter((b): b is NonNullable<typeof b> => Boolean(b))
      .sort((a, b) => b.generatedAt.localeCompare(a.generatedAt));
    const latest = candidates[0];
    if (!latest) return null;
    const payloadAny = latest.payload as unknown as {
      headline?: string | { text?: string };
      summary?: string | null;
      nextUpLine?: string | null;
      nextUp?: { title?: string; startsAt?: string } | null;
      pushSummary?: string;
    };
    const headlineText =
      typeof payloadAny.headline === "string"
        ? payloadAny.headline
        : payloadAny.headline && typeof payloadAny.headline.text === "string"
          ? payloadAny.headline.text
          : payloadAny.summary ?? undefined;
    const nextUpLine =
      typeof payloadAny.nextUpLine === "string"
        ? payloadAny.nextUpLine
        : payloadAny.nextUp?.title
          ? `${payloadAny.nextUp.title}${payloadAny.nextUp.startsAt ? ` · ${payloadAny.nextUp.startsAt}` : ""}`
          : null;
    const pushSummary =
      typeof payloadAny.pushSummary === "string"
        ? payloadAny.pushSummary
        : headlineText || "Daily brief available";
    return {
      kind: latest.kind,
      forDate: latest.forDate,
      headline: headlineText,
      nextUpLine,
      pushSummary,
    };
  }, [localBriefsState.morning, localBriefsState.midday, localBriefsState.evening]);

  const localNextTrip = computeLocalNextTrip(
    localTripsState.trips,
    localTripsState.segments,
    mountNowMs
  );

  const localSgpa = useMemo(() => {
    const current =
      localSemestersState.semesters.find((s) => s.isActive && s.sgpa !== null) ??
      localSemestersState.semesters.find((s) => s.sgpa !== null);
    return current?.sgpa ? Number(current.sgpa) : null;
  }, [localSemestersState.semesters]);

  const localCgpa = useMemo(
    () => (localSemestersState.cgpa ? Number(localSemestersState.cgpa) : null),
    [localSemestersState.cgpa]
  );

  // Build full DashboardData
  const dashboardData: DashboardData = {
    hasCurrentSemester: serverData
      ? serverData.hasCurrentSemester ?? false
      : localSemestersState.semesters.some((s) => s.isActive),
    topTasks: topTasks as any,
    allOpenTasks: allOpenTasks as any,
    todayClasses: serverData?.todayClasses ?? [],
    upcomingDeadlines: upcomingDeadlines as any,
    attendanceAlerts: serverData?.attendanceAlerts ?? [],
    routines: mergedRoutines,
    tomorrowRoutines: serverData?.tomorrowRoutines ?? [],
    streakData: streakData ?? serverData?.streakData ?? { activityMap: {}, currentStreak: 0 },
    activeProjects:
      serverData?.activeProjects && serverData.activeProjects.length > 0
        ? serverData.activeProjects
        : localActiveProjects,
    latestReview: serverData?.latestReview ?? null,
    unviewedReviewCount: serverData?.unviewedReviewCount ?? 0,
    sgpa: serverData?.sgpa ?? localSgpa,
    cgpa: serverData?.cgpa ?? localCgpa,
  };

  const formattedDate = today.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });

  return (
    <div>
      <div className="mb-8">
        <h1 className="page-heading">{formattedDate}</h1>
      </div>

      <TodayDashboard
        data={dashboardData}
        widgetOrder={serverData?.widgetOrder ?? localUserPrefs?.widgetOrder ?? []}
        hiddenWidgets={serverData?.hiddenWidgets ?? localUserPrefs?.hiddenWidgets ?? []}
        userId="local"
        dsaSummary={dsaSummary ?? serverData?.dsaSummary ?? localDsaDue}
        focusSummary={focusSummary ?? serverData?.focusSummary ?? localFocusState.data?.todaySummary}
        weeklyFocusSessions={localFocusState.data?.weeklySessions ?? []}
        focusTodayStr={localFocusState.data?.todayStr}
        weatherSummary={weatherSummary ?? serverData?.weatherSummary}
        weatherSlot={weatherSlot}
        briefSummary={briefSummary ?? serverData?.briefSummary ?? localBriefSummary}
        todayAcademicLines={todayAcademicLines ?? serverData?.todayAcademicLines}
        nextTrip={nextTrip ?? serverData?.nextTrip ?? localNextTrip}
      />
    </div>
  );
}
