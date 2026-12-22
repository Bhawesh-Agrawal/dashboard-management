import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getNow } from "@/lib/clock";
import { DEFAULT_TIMEZONE, formatDateOnly } from "@/lib/timezone";
import { currentSemesterWhere } from "@/features/semesters/lib/current";
import {
  getAcademicEntriesForRange,
  getCalendarEntriesForSemester,
} from "@/features/semesters/lib/calendar-queries";
import { generateOccurrences } from "@/features/attendance/lib/occurrences";
import { getDsaDueSummary } from "@/features/dsa/lib/summary";
import { getTodayFocusSummary } from "@/features/focus/lib/queries";
import { getLocalTimeParts } from "@/features/notifications/lib/scheduler";
import {
  fetchGoogleCalendarEvents,
  isGoogleCalendarConnected,
} from "@/features/calendar/lib/google-calendar";
import type {
  BriefAssessmentItem,
  BriefClassItem,
  BriefEventItem,
  BriefTaskItem,
} from "./build";
import {
  isBriefPayloadV2,
  parseStoredBriefPayload,
  type BriefKindV2,
  type BriefPayloadV2,
  type BriefTravelV2Item,
} from "./payload-v2";
import { buildBriefPayloadV2, type BriefGoogleEventInput } from "./sections";
import { narrateBrief, type LlmNarrateFn } from "./narrate";
import { getBriefUserConfig } from "./settings";
import { getDailyBriefByDate, saveDailyBrief } from "./storage";
import {
  fetchDestinationWeather,
  fetchRichWeather,
  type FetchLike,
} from "./weather";
import { selectTravelEventsWithin48Hours } from "./pin-tickets";
import { syncDetectedTravelFromGoogleEvents } from "@/features/tickets/lib/gcal-travel-sync";

function addDaysDateOnly(dateOnly: string, days: number): string {
  const d = new Date(`${dateOnly}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function getDayOfWeekEnum(
  day: number
): "SUN" | "MON" | "TUE" | "WED" | "THU" | "FRI" | "SAT" {
  const map = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"] as const;
  return map[day] ?? "MON";
}

function formatHm(date: Date, timezone: string): string {
  const parts = getLocalTimeParts(date, timezone);
  return `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
}

async function getClassesForDate(
  userId: string,
  dateOnly: string,
  nowHm?: string,
  timezone = DEFAULT_TIMEZONE
): Promise<{
  hasCurrentSemester: boolean;
  hasSchedule: boolean;
  classes: BriefClassItem[];
  unmarkedCount: number;
  endedUnmarkedClasses: BriefClassItem[];
}> {
  const sem = await prisma.semester.findFirst({
    where: currentSemesterWhere(userId, dateOnly),
    select: { id: true, startDate: true, endDate: true },
  });

  if (!sem) {
    return {
      hasCurrentSemester: false,
      hasSchedule: false,
      classes: [],
      unmarkedCount: 0,
      endedUnmarkedClasses: [],
    };
  }

  const dateUtc = new Date(`${dateOnly}T00:00:00.000Z`);

  const [schedules, calendarEntries] = await Promise.all([
    prisma.classSchedule.findMany({
      where: { course: { semesterId: sem.id } },
      include: {
        course: { select: { id: true, name: true } },
        exceptions: { where: { date: dateUtc } },
      },
    }),
    getCalendarEntriesForSemester(userId, sem.id),
  ]);

  if (schedules.length === 0) {
    return {
      hasCurrentSemester: true,
      hasSchedule: false,
      classes: [],
      unmarkedCount: 0,
      endedUnmarkedClasses: [],
    };
  }

  const courseById = new Map(schedules.map((s) => [s.course.id, s.course]));
  const exceptions = schedules.flatMap((s) =>
    s.exceptions.map((e) => ({ ...e, classScheduleId: e.classScheduleId ?? s.id }))
  );
  const occurrences = generateOccurrences({
    schedules,
    exceptions,
    calendarEntries,
    semesterId: sem.id,
    semesterStartDate: sem.startDate,
    semesterEndDate: sem.endDate,
    startDate: dateOnly,
    endDate: dateOnly,
    timezone,
  });

  const nonCancelled = occurrences.filter((occ) => occ.status !== "cancelled");
  const courseIds = Array.from(new Set(nonCancelled.map((o) => o.courseId)));
  const dateRecords =
    courseIds.length > 0 && typeof prisma.attendanceRecord?.findMany === "function"
      ? await prisma.attendanceRecord.findMany({
          where: {
            courseId: { in: courseIds },
            date: dateUtc,
          },
          select: { courseId: true, classScheduleId: true, status: true },
        })
      : null;

  const classes: BriefClassItem[] = [];
  const endedUnmarkedClasses: BriefClassItem[] = [];
  let unmarkedCount = 0;

  for (const occ of nonCancelled) {
    const course = courseById.get(occ.courseId);
    if (!course) continue;

    const classItem: BriefClassItem = {
      courseId: course.id,
      courseName: course.name,
      startTime: occ.startTime,
      endTime: occ.endTime,
      location: occ.location,
    };
    classes.push(classItem);

    const record = dateRecords
      ? (dateRecords.find(
          (r) =>
            r.courseId === occ.courseId &&
            (r.classScheduleId === occ.classScheduleId || r.classScheduleId === null)
        ) ?? null)
      : await prisma.attendanceRecord.findFirst({
          where: {
            courseId: occ.courseId,
            date: dateUtc,
            OR: [{ classScheduleId: occ.classScheduleId }, { classScheduleId: null }],
          },
          select: { status: true },
        });
    if (!record || record.status === "not_marked") {
      unmarkedCount += 1;
      if (nowHm && occ.endTime <= nowHm) {
        endedUnmarkedClasses.push(classItem);
      }
    }
  }

  return {
    hasCurrentSemester: true,
    hasSchedule: true,
    classes,
    unmarkedCount,
    endedUnmarkedClasses,
  };
}

export async function generateAndPersistBrief(input: {
  userId: string;
  kind: BriefKindV2;
  now?: Date;
  timezone?: string;
  weatherFetcher?: FetchLike;
  llmCall?: LlmNarrateFn;
  includeAqi?: boolean;
  aiHeadline?: boolean;
  force?: boolean;
}): Promise<BriefPayloadV2> {
  const now = input.now ?? getNow();
  const timezone = input.timezone ?? DEFAULT_TIMEZONE;
  const local = getLocalTimeParts(now, timezone);
  const todayStr = local.dateOnly;
  const nowHm = `${String(local.hour).padStart(2, "0")}:${String(local.minute).padStart(2, "0")}`;
  const tomorrowStr = addDaysDateOnly(todayStr, 1);
  const forDate = input.kind === "evening" ? tomorrowStr : todayStr;

  if (!input.force) {
    const existingRow = await getDailyBriefByDate(
      input.userId,
      input.kind,
      forDate
    ).catch(() => null);
    if (existingRow) {
      const existingPayload = parseStoredBriefPayload(existingRow.payload);
      if (existingPayload && isBriefPayloadV2(existingPayload)) {
        return existingPayload;
      }
    }
  }

  const [locPref, briefConfig] = await Promise.all([
    prisma.notificationPreference
      .findFirst({
        where: { userId: input.userId, locationLat: { not: null }, locationLon: { not: null } },
        select: { locationName: true, locationLat: true, locationLon: true },
      })
      .catch(() => null),
    getBriefUserConfig(input.userId),
  ]);
  const includeAqi = input.includeAqi ?? briefConfig.includeAqi;
  const aiHeadline = input.aiHeadline ?? briefConfig.aiHeadline;

  const weatherPromise =
    locPref?.locationLat != null && locPref?.locationLon != null
      ? fetchRichWeather({
          latitude: locPref.locationLat,
          longitude: locPref.locationLon,
          dateOnly: forDate,
          locationName: locPref.locationName,
          includeAqi,
          now,
          fetcher: input.weatherFetcher,
        })
      : Promise.resolve(null);

  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const gcalConnectedPromise = isGoogleCalendarConnected(input.userId).catch(() => false);

  const [
    weather,
    dsaSummary,
    rawTasks,
    rawEvents,
    rawAssessments,
    recentNotesRaw,
    dsaSettings,
    attemptsLast7Days,
    dsaBankCount,
    pushSubCount,
    lastSemester,
    gcalConnected,
    focusSummary,
    todayClassInfo,
    targetClassInfo,
    academicEntriesForBrief,
  ] = await Promise.all([
    weatherPromise,
    getDsaDueSummary(input.userId, now, timezone).catch(() => null),
    prisma.task.findMany({
      where: {
        userId: input.userId,
        status: "open",
        dueDate: { not: null },
      },
      select: {
        id: true,
        title: true,
        dueDate: true,
        course: { select: { name: true } },
      },
      orderBy: [{ dueDate: "asc" }, { priority: "asc" }],
    }),
    prisma.event.findMany({
      where: {
        userId: input.userId,
        dateTime: {
          gte: new Date(now.getTime() - 12 * 60 * 60 * 1000),
          lte: new Date(now.getTime() + 72 * 60 * 60 * 1000),
        },
      },
      include: {
        eventDocuments: {
          include: {
            note: {
              select: { id: true, title: true, fileName: true, s3Url: true },
            },
          },
        },
      },
      orderBy: { dateTime: "asc" },
    }),
    prisma.assessment.findMany({
      where: {
        course: { semester: { userId: input.userId } },
        date: {
          gte: new Date(`${todayStr}T00:00:00.000Z`),
          lte: new Date(`${addDaysDateOnly(todayStr, 7)}T23:59:59.999Z`),
        },
      },
      select: {
        id: true,
        componentType: true,
        date: true,
        course: { select: { name: true } },
      },
      orderBy: { date: "asc" },
    }),
    prisma.note.findMany({
      where: { userId: input.userId, isDocumentLibraryEntry: false, archivedAt: null },
      orderBy: { updatedAt: "desc" },
      take: 3,
      select: {
        id: true,
        kind: true,
        title: true,
        content: true,
        sourceLink: true,
        updatedAt: true,
        course: { select: { name: true } },
      },
    }),
    prisma.dsaSettings
      .findUnique({
        where: { userId: input.userId },
        select: { programmeStartDate: true },
      })
      .catch(() => null),
    prisma.dsaAttempt
      .count({
        where: { userId: input.userId, attemptedAt: { gte: sevenDaysAgo } },
      })
      .catch(() => 0),
    prisma.dsaProblem.count({ where: { userId: input.userId } }).catch(() => 0),
    prisma.pushSubscription.count({ where: { userId: input.userId } }).catch(() => 0),
    prisma.semester
      .findFirst({
        where: { userId: input.userId },
        orderBy: { endDate: "desc" },
        select: { name: true, endDate: true },
      })
      .catch(() => null),
    gcalConnectedPromise,
    input.kind === "evening" || input.kind === "midday"
      ? getTodayFocusSummary(input.userId, now, timezone).catch(() => null)
      : Promise.resolve(null),
    getClassesForDate(input.userId, todayStr, nowHm, timezone),
    input.kind === "evening"
      ? getClassesForDate(input.userId, tomorrowStr, undefined, timezone)
      : Promise.resolve(null),
    getAcademicEntriesForRange(input.userId, forDate, forDate),
  ]);

  let googleEventsForDate: BriefGoogleEventInput[] = [];
  if (gcalConnected) {
    const rangeStart = new Date(`${addDaysDateOnly(forDate, -1)}T00:00:00.000Z`);
    const rangeEnd = new Date(`${addDaysDateOnly(todayStr, 14)}T23:59:59.999Z`);
    const fetchedGcal = await fetchGoogleCalendarEvents(
      rangeStart,
      rangeEnd,
      input.userId
    ).catch(() => []);
    if (fetchedGcal.length > 0) {
      await syncDetectedTravelFromGoogleEvents(
        input.userId,
        fetchedGcal,
        timezone
      ).catch(() => []);
    }
    googleEventsForDate = fetchedGcal
      .filter((e) => getLocalTimeParts(e.start, timezone).dateOnly === forDate)
      .map((e) => ({
        id: e.id,
        title: e.title,
        time: e.isAllDay ? undefined : formatHm(e.start, timezone),
        endTime: e.isAllDay || !e.end ? undefined : formatHm(e.end, timezone),
        date: forDate,
        location: e.location,
        calendarName: e.calendarName,
      }));
  }

  const tasksToday: BriefTaskItem[] = [];
  const overdueTasks: BriefTaskItem[] = [];
  const tasksDueTomorrow: BriefTaskItem[] = [];
  const tasksWithin3Days: BriefTaskItem[] = [];
  const threeDaysStr = addDaysDateOnly(todayStr, 3);

  for (const t of rawTasks) {
    if (!t.dueDate) continue;
    const dueStr = getLocalTimeParts(t.dueDate, timezone).dateOnly;
    const item: BriefTaskItem = {
      id: t.id,
      title: t.title,
      dueDate: dueStr,
      isOverdue: dueStr < todayStr,
      courseName: t.course?.name ?? null,
    };
    if (dueStr < todayStr) overdueTasks.push(item);
    else if (dueStr === todayStr) tasksToday.push(item);
    else if (dueStr === tomorrowStr) {
      tasksDueTomorrow.push(item);
      tasksWithin3Days.push(item);
    } else if (dueStr <= threeDaysStr) {
      tasksWithin3Days.push(item);
    }
  }

  const eventsToday: BriefEventItem[] = [];
  const eventsTomorrow: BriefEventItem[] = [];
  for (const e of rawEvents) {
    const eParts = getLocalTimeParts(e.dateTime, timezone);
    const item: BriefEventItem = {
      id: e.id,
      title: e.title,
      time: formatHm(e.dateTime, timezone),
      date: eParts.dateOnly,
      location: e.location,
    };
    if (eParts.dateOnly === todayStr) eventsToday.push(item);
    else if (eParts.dateOnly === tomorrowStr) eventsTomorrow.push(item);
  }

  const assessmentsWithin7Days: BriefAssessmentItem[] = [];
  for (const a of rawAssessments) {
    if (!a.date) continue;
    assessmentsWithin7Days.push({
      id: a.id,
      title: String(a.componentType).replace(/_/g, " "),
      courseName: a.course.name,
      dueDate: formatDateOnly(a.date),
    });
  }

  const formatTravelLabel = (d: Date) => {
    const p = getLocalTimeParts(d, timezone);
    return `${p.dateOnly} ${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
  };
  const travelBase = selectTravelEventsWithin48Hours(
    rawEvents,
    now,
    formatTravelLabel
  );
  const existingTravelEventIds = new Set(travelBase.map((t) => t.eventId));
  const cutoffMs = now.getTime() + 48 * 60 * 60 * 1000;
  const upcomingSegments =
    typeof prisma.tripSegment?.findMany === "function"
      ? await prisma.tripSegment
          .findMany({
            where: {
              userId: input.userId,
              trip: { status: "active" },
              departAt: { gte: now, lte: new Date(cutoffMs) },
            },
            include: {
              trip: {
                select: {
                  id: true,
                  title: true,
                  files: {
                    where: { status: "attached" },
                    select: { id: true, fileName: true },
                    take: 1,
                  },
                },
              },
            },
            orderBy: { departAt: "asc" },
          })
          .catch(() => [])
      : [];

  for (const seg of upcomingSegments) {
    if (seg.calendarEventId && existingTravelEventIds.has(seg.calendarEventId)) {
      continue;
    }
    travelBase.push({
      eventId: `trip:${seg.trip.id}:${seg.id}`,
      title: seg.trip.title,
      dateTimeLabel: formatTravelLabel(seg.departAt),
      location: seg.destCity || seg.originCity || null,
      documents: seg.trip.files.map((f) => ({
        noteId: f.id,
        title: f.fileName || "Ticket",
        offlineUrl: `/api/tickets/${f.id}/file`,
      })),
    });
  }
  const travelV2: BriefTravelV2Item[] = await Promise.all(
    travelBase.map(async (tr) => {
      const travelDate = tr.dateTimeLabel.slice(0, 10);
      const destinationWeather =
        tr.location && tr.location.trim().length >= 2
          ? await fetchDestinationWeather({
              location: tr.location,
              dateOnly: travelDate,
              now,
              fetcher: input.weatherFetcher,
            })
          : null;
      return {
        ...tr,
        destinationWeather,
        ticketsPinnedCount: tr.documents.length,
      };
    })
  );

  const programmeDay = dsaSettings?.programmeStartDate
    ? Math.max(
        1,
        Math.floor(
          (now.getTime() - dsaSettings.programmeStartDate.getTime()) / (24 * 60 * 60 * 1000)
        ) + 1
      )
    : null;

  const recentNotes = recentNotesRaw.map((n) => {
    const firstLine = n.content?.split(/\r?\n/)[0]?.trim();
    const baseTitle = n.title?.trim() || firstLine || n.sourceLink || "Untitled note";
    const prefix = n.kind === "link" ? "Link: " : n.kind === "meeting" ? "Minutes: " : "";
    return {
      id: n.id,
      title: `${prefix}${baseTitle}`,
      updatedAt: formatDateOnly(n.updatedAt),
      courseName: n.course?.name ?? null,
      href: `/notes/${n.id}`,
    };
  });

  const activeClassInfo = targetClassInfo ?? todayClassInfo;

  let payload = buildBriefPayloadV2({
    kind: input.kind,
    forDate,
    nowHm,
    generatedAt: now.toISOString(),
    hasCurrentSemester: activeClassInfo.hasCurrentSemester,
    unmarkedTodayCount: todayClassInfo.unmarkedCount,
    endedClassesToday: todayClassInfo.endedUnmarkedClasses,
    classes: activeClassInfo.classes,
    events: input.kind === "evening" ? eventsTomorrow : eventsToday,
    googleEvents: googleEventsForDate,
    academicEntries: academicEntriesForBrief,
    tasksToday: input.kind === "evening" ? tasksDueTomorrow : tasksToday,
    overdueTasks,
    tasksWithin3Days,
    assessmentsWithin7Days,
    travel: travelV2,
    dsaSummary,
    programmeDay,
    attemptsLast7Days,
    focus: focusSummary
      ? {
          todayMinutes: focusSummary.todayMinutes,
          todaySessions: focusSummary.todaySessions,
          goalMinutes: focusSummary.goalMinutes,
          goalPercent: focusSummary.goalPercent,
          streakDays: focusSummary.streakDays,
          pomodoroCompletionRate: focusSummary.pomodoroCompletionRate,
          topTargets: focusSummary.topTargetsToday,
        }
      : null,
    recentNotes,
    weather,
    nudgeContext: {
      hasCurrentSemester: todayClassInfo.hasCurrentSemester,
      hasTimetable: todayClassInfo.hasSchedule,
      lastEndedSemester: lastSemester
        ? { name: lastSemester.name, endDate: formatDateOnly(lastSemester.endDate) }
        : null,
      hasPushSubscription: pushSubCount > 0,
      hasCitySet: Boolean(locPref),
      googleCalendarConnected: gcalConnected,
      dsaBankCount,
    },
  });

  const narrated = await narrateBrief(payload, {
    aiHeadline,
    llmCall: input.llmCall,
  });

  payload = {
    ...payload,
    headline: narrated.headline,
    summary: narrated.summary,
    pushSummary: narrated.summary,
  };

  await saveDailyBrief({
    userId: input.userId,
    kind: input.kind,
    forDate,
    payload: payload as unknown as Prisma.InputJsonValue,
    generatedAt: now,
  });

  return payload;
}
