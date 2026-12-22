import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUserId, UnauthorizedError } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { jsonWithEtag } from "@/lib/http-etag";
import {
  computeSGPA,
  computeCGPA,
  computeAttendancePercent,
} from "@/features/assessments/lib/calculations";
import { computeCoursesGradesBatch } from "@/features/assessments/lib/queries";
import {
  fetchGoogleCalendarEvents,
  isGoogleCalendarConnected,
} from "@/features/calendar/lib/google-calendar";
import { getCurrentSemester } from "@/features/semesters/lib/current";
import {
  getAcademicEntriesForRange,
  getCalendarEntriesForSemester,
} from "@/features/semesters/lib/calendar-queries";
import { semesterStatus } from "@/features/semesters/lib/status";
import { generateOccurrences } from "@/features/attendance/lib/occurrences";
import { formatDateOnly, getTodayInTimezone } from "@/lib/timezone";
import { addDaysToDateStr } from "@/features/dsa/lib/time";
import { computeActivityStreak } from "@/features/routines/lib/streaks";
import { withRequestTiming } from "@/lib/instrumentation/request-context";
import { getDsaDueSummary } from "@/features/dsa/lib/summary";
import { getTodayFocusSummary } from "@/features/focus/lib/queries";
import { getUserPrefs } from "@/lib/user-prefs";
import { getNextUpcomingTrip } from "@/features/tickets/lib/queries";
import { syncDetectedTravelFromGoogleEvents } from "@/features/tickets/lib/gcal-travel-sync";
import { buildTodayAcademicLines } from "@/features/dashboard/lib/today-academic";
import { fetchRichWeather } from "@/features/briefs/lib/weather";
import { getNow } from "@/lib/clock";
import type { BriefKindV2 } from "@/features/briefs/lib/payload-v2";

/**
 * Returns server-only dashboard data that isn't in the sync scope.
 * Tasks, routines, events, and routine completions come from Dexie.
 * This route provides: classes, attendance, grades, projects, reviews, etc.
 */
export async function GET(request: NextRequest) {
  return withRequestTiming(async () => {
    try {
    const userId = await getCurrentUserId();
    const today = getNow();
    const dayOfWeekMap: Record<string, string> = {
      0: "SUN", 1: "MON", 2: "TUE", 3: "WED", 4: "THU", 5: "FRI", 6: "SAT",
    };
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowDayOfWeek = dayOfWeekMap[tomorrow.getDay()];

    const windowEnd = new Date(today);
    windowEnd.setDate(windowEnd.getDate() + 7);

    const prefs = await getUserPrefs(userId);
    const tz = prefs.timezone;
    const todayStr = getTodayInTimezone(tz, today);
    const tomorrowStr = addDaysToDateStr(todayStr, 1);

    const [
      activeSemester,
      birthdayEvents,
      tomorrowRoutines,
      streakData,
      activeProjectsRaw,
      latestReview,
      unviewedReviewCount,
      dashboardPref,
      dsaSummary,
      focusSummary,
      academicEntriesToday,
      upcomingTrip,
      latestBrief,
      weatherRich,
    ] = await Promise.all([
      getCurrentSemester(userId),
      prisma.event.findMany({
        where: {
          dateTime: { gte: today, lte: windowEnd },
          eventType: "birthday",
        },
        orderBy: { dateTime: "asc" },
      }),
      prisma.routine.findMany({
        where: {
          userId,
          activeDays: { has: tomorrowDayOfWeek as "MON" | "TUE" | "WED" | "THU" | "FRI" | "SAT" | "SUN" },
        },
        select: { id: true, name: true, specificTime: true },
      }),
      // Activity streak — unified across routines, tasks, DSA, and focus sessions
      computeActivityStreak(365, userId).catch(() => ({
        activityMap: {},
        activityBreakdown: {},
        currentStreak: 0,
      })),
      prisma.project.findMany({
        where: { status: { notIn: ["completed", "archived"] } },
        include: { milestones: { select: { isDone: true, weight: true } } },
        take: 5,
        orderBy: { updatedAt: "desc" },
      }),
      prisma.review.findFirst({
        where: { userId, status: { not: "archived" }, type: { not: "daily" } },
        orderBy: { periodEnd: "desc" },
      }),
      prisma.review.count({
        where: { userId, status: "generated" },
      }),
      prisma.userDashboardPreference.findUnique({
        where: { userId },
      }),
      getDsaDueSummary(userId, today, tz).catch(() => null),
      getTodayFocusSummary(userId, today, tz).catch(() => null),
      getAcademicEntriesForRange(userId, todayStr, tomorrowStr).catch(() => []),
      getNextUpcomingTrip(userId, today, 3).catch(() => null),
      prisma.dailyBrief
        .findFirst({
          where: { userId },
          orderBy: { generatedAt: "desc" },
          select: { kind: true, forDate: true, payload: true },
        })
        .catch(() => null),
      prefs.weatherLocation.latitude != null && prefs.weatherLocation.longitude != null
        ? fetchRichWeather({
            latitude: prefs.weatherLocation.latitude,
            longitude: prefs.weatherLocation.longitude,
            dateOnly: todayStr,
            locationName: prefs.weatherLocation.name,
            includeAqi: prefs.briefSettings.includeAqi,
            now: today,
          }).catch(() => null)
        : Promise.resolve(null),
    ]);

    const todayStart = new Date(today);
    todayStart.setHours(0, 0, 0, 0);

    const [allSemesterSchedules, calendarEntries, attendanceData, allSemesters, googleConnected] =
      await Promise.all([
        activeSemester
          ? prisma.classSchedule.findMany({
              where: {
                course: { semesterId: activeSemester.id },
              },
              orderBy: { startTime: "asc" },
              include: {
                course: { select: { id: true, name: true, color: true, code: true } },
                exceptions: { where: { date: todayStart } },
                attendanceRecords: { where: { date: todayStart } },
              },
            })
          : Promise.resolve([]),
        activeSemester
          ? getCalendarEntriesForSemester(userId, activeSemester.id)
          : Promise.resolve([]),
        activeSemester
          ? prisma.course.findMany({
              where: { semesterId: activeSemester.id },
              include: { attendanceRecords: { select: { status: true } } },
            })
          : Promise.resolve([]),
        prisma.semester.findMany({ where: { userId }, orderBy: { startDate: "asc" } }),
        isGoogleCalendarConnected(userId),
      ]);

    const todayDateStr = formatDateOnly(todayStart);
    const scheduleById = new Map(allSemesterSchedules.map((s) => [s.id, s]));
    const todayOccurrences = activeSemester
      ? generateOccurrences({
          schedules: allSemesterSchedules,
          exceptions: allSemesterSchedules.flatMap((s) => s.exceptions),
          calendarEntries,
          semesterId: activeSemester.id,
          semesterStartDate: activeSemester.startDate,
          semesterEndDate: activeSemester.endDate,
          startDate: todayDateStr,
          endDate: todayDateStr,
        })
      : [];
    const todayClasses = todayOccurrences
      .filter((occ) => occ.status !== "cancelled")
      .map((occ) => {
        const sched = scheduleById.get(occ.classScheduleId)!;
        return {
          ...sched,
          startTime: occ.startTime,
          endTime: occ.endTime,
          location: occ.location ?? null,
        };
      });

    // Google Calendar events
    const googleEvents = googleConnected
      ? await fetchGoogleCalendarEvents(today, windowEnd, userId)
      : [];

    let resolvedUpcomingTrip = upcomingTrip;
    if (googleEvents.length > 0) {
      const createdTrips = await syncDetectedTravelFromGoogleEvents(
        userId,
        googleEvents,
        tz
      ).catch(() => []);
      if (createdTrips.length > 0) {
        resolvedUpcomingTrip = await getNextUpcomingTrip(userId, today, 3).catch(
          () => upcomingTrip
        );
      }
    }

    // Build birthday list
    const upcomingBirthdays: {
      id: string;
      title: string;
      date: Date;
      type: "birthday";
      linkTo: string;
    }[] = [];
    const seenBirthdayNames = new Set<string>();

    for (const event of googleEvents) {
      if (event.isBirthday) {
        const lowerTitle = event.title.toLowerCase();
        upcomingBirthdays.push({
          id: `google-${event.id}`,
          title: event.title,
          date: event.start,
          type: "birthday",
          linkTo: "/calendar",
        });
        seenBirthdayNames.add(lowerTitle);
      }
    }

    for (const event of birthdayEvents) {
      const lowerTitle = event.title.toLowerCase();
      if (!seenBirthdayNames.has(lowerTitle)) {
        upcomingBirthdays.push({
          id: event.id,
          title: event.title,
          date: event.dateTime,
          type: "birthday",
          linkTo: "/calendar",
        });
        seenBirthdayNames.add(lowerTitle);
      }
    }

    // Attendance alerts
    const attendanceAlerts: {
      courseId: string;
      courseName: string;
      courseColor: string | null;
      attendancePercent: number;
    }[] = [];

    for (const course of attendanceData) {
      const present = course.attendanceRecords.filter((r) => r.status === "present").length;
      const absent = course.attendanceRecords.filter((r) => r.status === "absent").length;
      const percent = computeAttendancePercent(present, absent);
      if (percent < 75 && (present + absent) > 0) {
        attendanceAlerts.push({
          courseId: course.id,
          courseName: course.name,
          courseColor: course.color,
          attendancePercent: percent,
        });
      }
    }

    // Grades (batched prefetch: eliminates N+1 query loop across semesters and courses)
    let sgpa: number | null = null;
    let cgpa: number | null = null;

    if (allSemesters.length > 0) {
      try {
        const semesterIds = allSemesters.map((s) => s.id);
        const allCourses = await prisma.course.findMany({
          where: { semesterId: { in: semesterIds } },
        });

        const gradesByCourseId = await computeCoursesGradesBatch(allCourses);
        const semData = allSemesters.map((sem) => {
          const semCourses = allCourses.filter((c) => c.semesterId === sem.id);
          const totalCredits = semCourses.reduce((sum, c) => sum + c.credits, 0);
          const grades = semCourses.map(
            (course) => gradesByCourseId.get(course.id) ?? { credits: course.credits, gradePoint: null }
          );
          return { sgpa: computeSGPA(grades), totalCredits };
        });

        const completedSems = semData.filter((s) => s.sgpa !== null && s.totalCredits > 0);
        cgpa = computeCGPA(completedSems);

        if (activeSemester) {
          const activeIdx = allSemesters.findIndex((s) => s.id === activeSemester.id);
          sgpa = activeIdx !== -1 && semData[activeIdx] ? semData[activeIdx].sgpa : null;
        }
        if (sgpa === null && completedSems.length > 0) {
          sgpa = completedSems[completedSems.length - 1].sgpa;
        }
      } catch (err) {
        console.error("[Sync Dashboard] Failed to compute grades:", err);
      }
    }

    // Active projects with progress
    const activeProjects = activeProjectsRaw.map((p) => {
      const totalWeight = p.milestones.reduce((sum, m) => sum + m.weight, 0);
      const doneWeight = p.milestones.filter((m) => m.isDone).reduce((sum, m) => sum + m.weight, 0);
      return {
        id: p.id,
        name: p.name,
        color: p.color,
        progress: totalWeight > 0 ? Math.round((doneWeight / totalWeight) * 100) : 0,
      };
    });

    let briefSummary: {
      kind: BriefKindV2;
      forDate: string;
      headline?: string;
      nextUpLine: string | null;
      pushSummary: string;
    } | null = null;
    if (latestBrief && latestBrief.payload && typeof latestBrief.payload === "object") {
      const p = latestBrief.payload as Record<string, unknown>;
      const kindMap: Record<string, BriefKindV2> = {
        morning: "morning",
        midday: "midday",
        evening: "evening",
      };
      const kind = kindMap[latestBrief.kind] ?? "morning";
      const headlineObj =
        p.headline && typeof p.headline === "object"
          ? (p.headline as { text?: unknown })
          : null;
      const headlineText =
        typeof p.headline === "string"
          ? p.headline
          : typeof headlineObj?.text === "string"
            ? headlineObj.text
            : undefined;
      const nextUpObj =
        p.nextUp && typeof p.nextUp === "object"
          ? (p.nextUp as { title?: unknown; startsAt?: unknown })
          : null;
      const nextUpLine =
        typeof p.nextUpLine === "string"
          ? p.nextUpLine
          : typeof nextUpObj?.title === "string"
            ? `${nextUpObj.title}${typeof nextUpObj.startsAt === "string" ? ` · ${nextUpObj.startsAt}` : ""}`
            : null;
      briefSummary = {
        kind,
        forDate: formatDateOnly(latestBrief.forDate),
        headline: headlineText,
        nextUpLine,
        pushSummary:
          typeof p.pushSummary === "string"
            ? p.pushSummary
            : headlineText ?? "Daily brief available",
      };
    }

    const activeSemForToday = allSemesters.find((s) => semesterStatus(s, todayStr) === "active");
    const upcomingSemForToday = !activeSemForToday
      ? allSemesters.find((s) => semesterStatus(s, todayStr) === "upcoming")
      : undefined;

    const todayAcademicLines = buildTodayAcademicLines({
      entries: academicEntriesToday,
      todayStr,
      tomorrowStr,
      upcomingSemester: upcomingSemForToday
        ? {
            id: upcomingSemForToday.id,
            name: upcomingSemForToday.name,
            startDate: formatDateOnly(upcomingSemForToday.startDate),
          }
        : null,
    });

    const weatherSummary = weatherRich
      ? {
          locationName: weatherRich.locationName ?? prefs.weatherLocation.name ?? "Local",
          currentTempC: weatherRich.currentTempC,
          feelsLikeC: weatherRich.feelsLikeC,
          tempMinC: weatherRich.tempMinC,
          tempMaxC: weatherRich.tempMaxC,
          summaryLine: weatherRich.summaryLine,
          adviceLine: weatherRich.adviceLine,
          usAqi: weatherRich.aqi?.usAqi ?? null,
          aqiCategory: weatherRich.aqi?.category ?? null,
        }
      : null;

    return jsonWithEtag(request, {
      hasCurrentSemester: Boolean(activeSemester),
      todayClasses,
      attendanceAlerts,
      upcomingDeadlines: upcomingBirthdays,
      tomorrowRoutines,
      streakData,
      activeProjects,
      latestReview: latestReview
        ? {
            id: latestReview.id,
            type: latestReview.type,
            periodStart: latestReview.periodStart,
            periodEnd: latestReview.periodEnd,
            status: latestReview.status,
            summary: latestReview.summary,
          }
        : null,
      unviewedReviewCount,
      sgpa,
      cgpa,
      dsaSummary,
      focusSummary,
      briefSummary,
      todayAcademicLines,
      nextTrip: resolvedUpcomingTrip,
      weatherSummary,
      widgetOrder: (dashboardPref?.widgetOrder as string[]) || [],
      hiddenWidgets: dashboardPref?.hiddenWidgets || [],
    });
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    console.error("[Sync Dashboard] Failed:", error);
    return NextResponse.json(
      { error: "Failed to fetch dashboard data" },
      { status: 500 }
    );
    }
  });
}
