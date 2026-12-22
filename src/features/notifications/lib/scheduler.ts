import { prisma } from "@/lib/prisma";
import { getNow } from "@/lib/clock";
import { DEFAULT_TIMEZONE } from "@/lib/timezone";
import { currentSemesterWhere } from "@/features/semesters/lib/current";
import { generateOccurrences, type OccurrenceCalendarEntry } from "@/features/attendance/lib/occurrences";
import { generateAndPersistBrief } from "@/features/briefs/lib/generate";
import { getDailyBriefByDate } from "@/features/briefs/lib/storage";
import {
  isBriefPayloadV2,
  parseStoredBriefPayload,
} from "@/features/briefs/lib/payload-v2";
import {
  buildDedupKey,
  dispatchNotifications,
  isWithinQuietHours,
  type DispatchResult,
  type NotificationCandidate,
  type PushSender,
} from "./engine";

export type NotificationType =
  | "class_start"
  | "class_end"
  | "task_due"
  | "routine_reminder"
  | "partner_live_focus"
  | "calendar_event"
  | "morning_brief"
  | "midday_brief"
  | "evening_brief"
  | "travel_checkin"
  | "travel_leave";

export type NotificationPriority = "critical" | "normal" | "low";

export const DEFAULT_ENABLED_TYPES: NotificationType[] = [
  "class_start",
  "class_end",
  "task_due",
  "routine_reminder",
  "partner_live_focus",
  "calendar_event",
  "morning_brief",
  "evening_brief",
  "travel_checkin",
  "travel_leave",
];

export const DEFAULT_PRIORITY: Record<NotificationType, NotificationPriority> = {
  class_start: "critical",
  class_end: "critical",
  task_due: "normal",
  routine_reminder: "normal",
  partner_live_focus: "critical",
  calendar_event: "normal",
  morning_brief: "normal",
  midday_brief: "normal",
  evening_brief: "normal",
  travel_checkin: "normal",
  travel_leave: "critical",
};

export const DEFAULT_CLASS_REMINDER_MINUTES = 10;
export const DEFAULT_EVENT_REMINDER_MINUTES = 15;
export const DEFAULT_MORNING_BRIEF_TIME = "07:00";
export const DEFAULT_MIDDAY_BRIEF_TIME = "13:00";
export const DEFAULT_EVENING_BRIEF_TIME = "20:30";
export const BRIEF_GRACE_WINDOW_MINUTES = 180; // 3 hours

export interface LocalTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  dayOfWeek: number; // 0=SUN..6=SAT
  dateOnly: string; // YYYY-MM-DD
  totalMinutes: number;
}

export function getLocalTimeParts(date: Date, timezone: string): LocalTimeParts {
  const tz = timezone || DEFAULT_TIMEZONE;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hour12: false,
  }).formatToParts(date);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "0";
  const year = Number(get("year"));
  const month = Number(get("month"));
  const day = Number(get("day"));
  const hourRaw = Number(get("hour"));
  const hour = hourRaw === 24 ? 0 : hourRaw;
  const minute = Number(get("minute"));

  const weekdayStr = get("weekday").toUpperCase().slice(0, 3);
  const weekdayMap: Record<string, number> = {
    SUN: 0,
    MON: 1,
    TUE: 2,
    WED: 3,
    THU: 4,
    FRI: 5,
    SAT: 6,
  };
  const dayOfWeek = weekdayMap[weekdayStr] ?? date.getUTCDay();
  const dateOnly = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

  return {
    year,
    month,
    day,
    hour,
    minute,
    dayOfWeek,
    dateOnly,
    totalMinutes: hour * 60 + minute,
  };
}

function getDayOfWeekEnum(day: number): "SUN" | "MON" | "TUE" | "WED" | "THU" | "FRI" | "SAT" {
  const map = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"] as const;
  return map[day] ?? "MON";
}

function parseHmToMinutes(hm: string): number | null {
  const [hStr, mStr] = hm.split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

function formatNotificationTime(hour: number, minute: number): string {
  const ampm = hour < 12 ? "AM" : "PM";
  const displayHour = hour === 0 ? 12 : hour > 12 ? hour - 12 : hour;
  return `${displayHour}:${String(minute).padStart(2, "0")} ${ampm}`;
}

function formatHmTo12Hour(hm: string): string {
  const [hStr, mStr] = hm.split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return hm;
  return formatNotificationTime(h, m);
}

export function formatNotificationLocation(location: string | null | undefined): string {
  if (!location) return "";
  const trimmed = location.trim();
  if (!trimmed) return "";

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      return parsed.hostname.replace(/^www\./i, "");
    } catch {
      // Fall through to plain-text cleanup
    }
  }

  const cleaned = trimmed.replace(/\s+/g, " ");
  if (cleaned.length <= 36) return cleaned;
  return `${cleaned.slice(0, 35)}…`;
}

function localDateUtcMidnight(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

async function getActiveCalendarEntriesForDate(
  userId: string,
  dateUtc: Date
): Promise<OccurrenceCalendarEntry[]> {
  try {
    const rows = await prisma.academicCalendarEntry.findMany({
      where: {
        userId,
        startDate: { lte: dateUtc },
        endDate: { gte: dateUtc },
      },
    });
    return rows.map((r) => ({
      id: r.id,
      semesterId: r.semesterId,
      kind: r.kind,
      title: r.title,
      startDate: r.startDate,
      endDate: r.endDate,
      cancelsClasses: r.cancelsClasses,
      followsWeekday: r.followsWeekday,
    }));
  } catch {
    return [];
  }
}

/**
 * 1. Class Start Reminder (N minutes before, default 10).
 */
export async function generateClassStartCandidates(
  userId: string,
  now: Date,
  timezone: string,
  options?: { minutesBefore?: number; force?: boolean }
): Promise<NotificationCandidate[]> {
  const local = getLocalTimeParts(now, timezone);
  const todayUtc = localDateUtcMidnight(local.dateOnly);
  const minutesBefore = options?.minutesBefore ?? DEFAULT_CLASS_REMINDER_MINUTES;

  const [schedules, calendarEntries] = await Promise.all([
    prisma.classSchedule.findMany({
      where: {
        course: {
          semester: currentSemesterWhere(userId, local.dateOnly),
        },
        OR: [{ effectiveStartDate: null }, { effectiveStartDate: { lte: todayUtc } }],
        AND: [{ OR: [{ effectiveEndDate: null }, { effectiveEndDate: { gte: todayUtc } }] }],
      },
      include: {
        course: { select: { name: true, color: true } },
        exceptions: { where: { date: todayUtc } },
      },
    }),
    getActiveCalendarEntriesForDate(userId, todayUtc),
  ]);

  if (schedules.length === 0) return [];

  const scheduleById = new Map(schedules.map((s) => [s.id, s]));
  const occurrences = generateOccurrences({
    schedules,
    exceptions: schedules.flatMap((s) =>
      s.exceptions.map((e) => ({ ...e, classScheduleId: e.classScheduleId ?? s.id }))
    ),
    calendarEntries,
    startDate: local.dateOnly,
    endDate: local.dateOnly,
    timezone,
    now,
  });

  const candidates: NotificationCandidate[] = [];

  for (const occ of occurrences) {
    if (occ.status === "cancelled") continue;
    const schedule = scheduleById.get(occ.classScheduleId);
    if (!schedule) continue;

    const targetTotal = parseHmToMinutes(occ.startTime);
    if (targetTotal === null) continue;

    const diffFromStart = targetTotal - local.totalMinutes;
    if (options?.force || (diffFromStart >= 0 && diffFromStart <= minutesBefore)) {
      const loc = formatNotificationLocation(occ.location);
      const locationPart = loc ? ` · ${loc}` : "";
      const scheduledFor = new Date(now.getTime() + Math.max(0, diffFromStart) * 60_000);

      candidates.push({
        userId,
        type: "class_start",
        entityId: schedule.id,
        occurrenceDate: local.dateOnly,
        scheduledFor,
        dedupKey: buildDedupKey("class_start", schedule.id, local.dateOnly),
        title: "Class Starting Soon",
        body: `${schedule.course.name} at ${formatHmTo12Hour(occ.startTime)}${locationPart}`,
        url: `/courses/${schedule.courseId}`,
        actions: [
          { action: "snooze", title: "Snooze" },
          { action: "view", title: "View Course" },
        ],
        requireInteraction: true,
      });
    }
  }

  return candidates;
}

/**
 * 2. Attendance Prompt after a class ends.
 * Once per occurrence; skipped if already marked, cancelled, or semester is not current.
 */
export async function generateClassEndCandidates(
  userId: string,
  now: Date,
  timezone: string,
  options?: { force?: boolean }
): Promise<NotificationCandidate[]> {
  const local = getLocalTimeParts(now, timezone);
  const todayUtc = localDateUtcMidnight(local.dateOnly);

  const [schedules, calendarEntries] = await Promise.all([
    prisma.classSchedule.findMany({
      where: {
        course: {
          semester: currentSemesterWhere(userId, local.dateOnly),
        },
        OR: [{ effectiveStartDate: null }, { effectiveStartDate: { lte: todayUtc } }],
        AND: [{ OR: [{ effectiveEndDate: null }, { effectiveEndDate: { gte: todayUtc } }] }],
      },
      include: {
        course: { select: { id: true, name: true, color: true } },
        exceptions: { where: { date: todayUtc } },
      },
    }),
    getActiveCalendarEntriesForDate(userId, todayUtc),
  ]);

  if (schedules.length === 0) return [];

  const scheduleById = new Map(schedules.map((s) => [s.id, s]));
  const occurrences = generateOccurrences({
    schedules,
    exceptions: schedules.flatMap((s) =>
      s.exceptions.map((e) => ({ ...e, classScheduleId: e.classScheduleId ?? s.id }))
    ),
    calendarEntries,
    startDate: local.dateOnly,
    endDate: local.dateOnly,
    timezone,
    now,
  });

  const candidates: NotificationCandidate[] = [];
  const windowOccurrences = occurrences.filter((occ) => {
    if (occ.status === "cancelled") return false;
    const targetEnd = parseHmToMinutes(occ.endTime);
    if (targetEnd === null) return false;
    const diffFromEnd = local.totalMinutes - targetEnd;
    return options?.force || (diffFromEnd >= 0 && diffFromEnd <= 20);
  });

  if (windowOccurrences.length === 0) return [];

  const matchedCourseIds = Array.from(
    new Set(
      windowOccurrences
        .map((occ) => scheduleById.get(occ.classScheduleId)?.courseId)
        .filter((id): id is string => Boolean(id))
    )
  );
  const batchedRecords =
    matchedCourseIds.length > 0 && typeof prisma.attendanceRecord?.findMany === "function"
      ? await prisma.attendanceRecord.findMany({
          where: {
            courseId: { in: matchedCourseIds },
            date: todayUtc,
          },
          select: { courseId: true, classScheduleId: true, status: true },
        })
      : null;

  for (const occ of windowOccurrences) {
    const schedule = scheduleById.get(occ.classScheduleId);
    if (!schedule) continue;

    const existing = batchedRecords
      ? (batchedRecords.find(
          (r) =>
            r.courseId === schedule.courseId &&
            (r.classScheduleId === schedule.id || r.classScheduleId === null)
        ) ?? null)
      : await prisma.attendanceRecord.findFirst({
          where: {
            courseId: schedule.courseId,
            date: todayUtc,
            OR: [{ classScheduleId: schedule.id }, { classScheduleId: null }],
          },
        });
    if (existing && existing.status !== "not_marked") continue;

    const loc = formatNotificationLocation(occ.location);
    const locationPart = loc ? ` · ${loc}` : "";

    candidates.push({
      userId,
      type: "class_end",
      entityId: schedule.id,
      occurrenceDate: local.dateOnly,
      scheduledFor: now,
      dedupKey: buildDedupKey("class_end", schedule.id, local.dateOnly),
      title: "Class Ended",
      body: `Did you attend ${schedule.course.name}?${locationPart}`,
      url: `/courses/${schedule.courseId}`,
      data: {
        courseId: schedule.course.id,
        classScheduleId: schedule.id,
        date: local.dateOnly,
      },
      actions: [
        { action: "mark_present", title: "Present" },
        { action: "mark_absent", title: "Absent" },
        { action: "snooze", title: "Snooze" },
      ],
      requireInteraction: true,
    });
  }

  return candidates;
}

/**
 * 3. Task Reminder — only for open tasks carrying an explicit time on dueDate
 * (non-midnight in user's local timezone).
 */
export async function generateTaskDueCandidates(
  userId: string,
  now: Date,
  timezone: string,
  options?: { minutesBefore?: number; force?: boolean }
): Promise<NotificationCandidate[]> {
  const local = getLocalTimeParts(now, timezone);
  const minutesBefore = options?.minutesBefore ?? 15;

  const windowStart = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const windowEnd = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  const tasks = await prisma.task.findMany({
    where: {
      userId,
      status: "open",
      dueDate: {
        gte: windowStart,
        lte: windowEnd,
      },
    },
    include: { course: { select: { name: true } } },
  });

  const candidates: NotificationCandidate[] = [];

  for (const task of tasks) {
    if (!task.dueDate) continue;
    const dueLocal = getLocalTimeParts(task.dueDate, timezone);

    // Date-only tasks (stored at local 00:00) have no explicit reminder time
    if (dueLocal.hour === 0 && dueLocal.minute === 0) continue;
    if (dueLocal.dateOnly !== local.dateOnly) continue;

    const diffMinutes = dueLocal.totalMinutes - local.totalMinutes;
    if (options?.force || (diffMinutes >= 0 && diffMinutes <= minutesBefore)) {
      const timeStr = formatNotificationTime(dueLocal.hour, dueLocal.minute);
      const coursePart = task.course ? ` · ${task.course.name}` : "";
      candidates.push({
        userId,
        type: "task_due",
        entityId: task.id,
        occurrenceDate: local.dateOnly,
        scheduledFor: task.dueDate,
        dedupKey: buildDedupKey("task_due", task.id, local.dateOnly),
        title: "Task Reminder",
        body: `${task.title} at ${timeStr}${coursePart}`,
        url: "/tasks",
        actions: [{ action: "view", title: "View Tasks" }],
        requireInteraction: true,
      });
    }
  }

  return candidates;
}

/**
 * 3b. Routine & Habit Reminder — for routines with a scheduled specificTime on today's active day
 * that have not yet been completed today (15-minute window before specificTime).
 */
export async function generateRoutineReminderCandidates(
  userId: string,
  now: Date,
  timezone: string,
  options?: { minutesBefore?: number; force?: boolean }
): Promise<NotificationCandidate[]> {
  if (typeof prisma.routine?.findMany !== "function") return [];

  const local = getLocalTimeParts(now, timezone);
  const minutesBefore = options?.minutesBefore ?? 15;
  const dowCodes = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"] as const;
  const todayCode = dowCodes[local.dayOfWeek];
  const todayDate = new Date(`${local.dateOnly}T00:00:00.000Z`);

  const [routines, profile] = await Promise.all([
    prisma.routine.findMany({
      where: {
        userId,
        specificTime: { not: null },
      },
      select: {
        id: true,
        name: true,
        kind: true,
        specificTime: true,
        activeDays: true,
        targetValue: true,
        completions: {
          where: { date: todayDate },
          select: { value: true },
        },
      },
    }),
    typeof prisma.personProfile?.findUnique === "function"
      ? prisma.personProfile
          .findUnique({
            where: { ownerUserId_slot: { ownerUserId: userId, slot: "primary" } },
            select: { appMode: true },
          })
          .catch(() => null)
      : Promise.resolve(null),
  ]);

  const targetUrl = profile?.appMode === "partner_lite" ? "/p" : "/routines";
  const candidates: NotificationCandidate[] = [];

  for (const routine of routines) {
    if (!routine.specificTime) continue;
    if (
      Array.isArray(routine.activeDays) &&
      routine.activeDays.length > 0 &&
      !routine.activeDays.includes(todayCode)
    ) {
      continue;
    }

    const goal = Math.max(1, routine.targetValue ?? 1);
    const doneVal = routine.completions[0]?.value ?? 0;
    if (doneVal >= goal) continue;

    const match = routine.specificTime.match(/^(\d{1,2}):(\d{2})$/);
    if (!match) continue;
    const hh = Number(match[1]);
    const mm = Number(match[2]);
    if (Number.isNaN(hh) || Number.isNaN(mm) || hh > 23 || mm > 59) continue;

    const scheduledTotalMin = hh * 60 + mm;
    const diffMinutes = scheduledTotalMin - local.totalMinutes;
    if (options?.force || (diffMinutes >= 0 && diffMinutes <= minutesBefore)) {
      const timeStr = formatNotificationTime(hh, mm);
      candidates.push({
        userId,
        type: "routine_reminder",
        entityId: routine.id,
        occurrenceDate: local.dateOnly,
        scheduledFor: now,
        dedupKey: buildDedupKey("routine_reminder", routine.id, local.dateOnly),
        title: routine.kind === "habit" ? "Habit Reminder" : "Daily Routine Reminder",
        body: `${routine.name} at ${timeStr}`,
        url: targetUrl,
        requireInteraction: false,
      });
    }
  }

  return candidates;
}

/**
 * 4. Calendar Event / Meeting Reminder (default 15 minutes before).
 */
export async function generateCalendarEventCandidates(
  userId: string,
  now: Date,
  timezone: string,
  options?: { minutesBefore?: number; force?: boolean }
): Promise<NotificationCandidate[]> {
  const local = getLocalTimeParts(now, timezone);
  const minutesBefore = options?.minutesBefore ?? DEFAULT_EVENT_REMINDER_MINUTES;

  const windowStart = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const windowEnd = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  const events = await prisma.event.findMany({
    where: {
      userId,
      dateTime: {
        gte: windowStart,
        lte: windowEnd,
      },
    },
  });

  const candidates: NotificationCandidate[] = [];

  for (const event of events) {
    const eventLocal = getLocalTimeParts(event.dateTime, timezone);
    if (eventLocal.dateOnly !== local.dateOnly) continue;

    const diffMinutes = eventLocal.totalMinutes - local.totalMinutes;
    if (options?.force || (diffMinutes >= 0 && diffMinutes <= minutesBefore)) {
      const timeStr = formatNotificationTime(eventLocal.hour, eventLocal.minute);
      const loc = formatNotificationLocation(event.location);
      const locationPart = loc ? ` · ${loc}` : "";
      candidates.push({
        userId,
        type: "calendar_event",
        entityId: event.id,
        occurrenceDate: local.dateOnly,
        scheduledFor: event.dateTime,
        dedupKey: buildDedupKey("calendar_event", event.id, local.dateOnly),
        title: event.title,
        body: `Starts at ${timeStr}${locationPart}`,
        url: "/calendar",
        actions: [{ action: "view", title: "View Calendar" }],
        requireInteraction: true,
      });
    }
  }

  return candidates;
}

const PUSH_BODY_MAX_LEN = 180;

function trimPushBody(text: string): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (cleaned.length <= PUSH_BODY_MAX_LEN) return cleaned;
  return `${cleaned.slice(0, PUSH_BODY_MAX_LEN - 1)}…`;
}

function addDaysDateOnly(dateOnly: string, days: number): string {
  const d = new Date(`${dateOnly}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function generateBriefCandidateForKind(
  userId: string,
  now: Date,
  timezone: string,
  kind: "morning" | "midday" | "evening",
  options?: {
    targetTime?: string;
    quietHoursStart?: string | null;
    quietHoursEnd?: string | null;
    force?: boolean;
  }
): Promise<NotificationCandidate[]> {
  const local = getLocalTimeParts(now, timezone);
  const defaultTime =
    kind === "morning"
      ? DEFAULT_MORNING_BRIEF_TIME
      : kind === "midday"
      ? DEFAULT_MIDDAY_BRIEF_TIME
      : DEFAULT_EVENING_BRIEF_TIME;
  const configuredTime = options?.targetTime ?? defaultTime;
  const configuredMinutes = parseHmToMinutes(configuredTime);
  if (configuredMinutes === null) return [];

  const quietStart = options?.quietHoursStart ?? "22:00";
  const quietEnd = options?.quietHoursEnd ?? "06:30";
  const configuredInQuiet = isWithinQuietHours(
    Math.floor(configuredMinutes / 60),
    configuredMinutes % 60,
    quietStart,
    quietEnd
  );
  const effectiveTime = configuredInQuiet ? quietEnd : configuredTime;
  const targetMinutes = parseHmToMinutes(effectiveTime);
  if (targetMinutes === null) return [];

  const diff = local.totalMinutes - targetMinutes;
  if (!options?.force && (diff < 0 || diff >= BRIEF_GRACE_WINDOW_MINUTES)) {
    return [];
  }

  const type: NotificationType =
    kind === "morning"
      ? "morning_brief"
      : kind === "midday"
      ? "midday_brief"
      : "evening_brief";
  const dedupKey = buildDedupKey(type, "daily", local.dateOnly);

  if (!options?.force && typeof prisma.sentNotification?.findFirst === "function") {
    const alreadySent = await prisma.sentNotification
      .findFirst({
        where: {
          userId,
          OR: [{ dedupKey: { in: [dedupKey] } }, { tag: { in: [dedupKey] } }],
        },
        select: { id: true },
      })
      .catch(() => null);
    if (alreadySent) {
      return [];
    }
  }

  const defaultTitle =
    kind === "morning"
      ? "Morning Brief"
      : kind === "midday"
      ? "Midday Brief"
      : "Evening Brief";
  const defaultBody =
    kind === "morning"
      ? "Your morning brief is ready."
      : kind === "midday"
      ? "Your midday brief is ready."
      : "Your evening brief for tomorrow is ready.";

  let title = defaultTitle;
  let body = defaultBody;
  const forDate =
    kind === "evening" ? addDaysDateOnly(local.dateOnly, 1) : local.dateOnly;

  try {
    let payload = null;
    if (!options?.force && typeof prisma.dailyBrief?.findUnique === "function") {
      const existing = await getDailyBriefByDate(userId, kind, forDate).catch(
        () => null
      );
      if (existing) {
        const parsed = parseStoredBriefPayload(existing.payload);
        if (parsed && isBriefPayloadV2(parsed)) {
          payload = parsed;
        }
      }
    }

    if (!payload) {
      payload = await generateAndPersistBrief({
        userId,
        kind,
        now,
        timezone,
        force: options?.force,
      });
    }

    if (payload.headline?.text) {
      title = payload.headline.text.slice(0, 90);
    }
    body = trimPushBody(payload.summary || payload.pushSummary || defaultBody);
  } catch {
    // Fallback when brief dependencies are not mocked
  }

  return [
    {
      userId,
      type,
      entityId: "daily",
      occurrenceDate: local.dateOnly,
      scheduledFor: now,
      dedupKey,
      title,
      body,
      url: "/brief",
      actions: [{ action: "view", title: "Open Brief" }],
      requireInteraction: false,
    },
  ];
}

/**
 * 5. Morning Brief.
 */
export async function generateMorningBriefCandidates(
  userId: string,
  now: Date,
  timezone: string,
  options?: {
    targetTime?: string;
    quietHoursStart?: string | null;
    quietHoursEnd?: string | null;
    force?: boolean;
  }
): Promise<NotificationCandidate[]> {
  return generateBriefCandidateForKind(userId, now, timezone, "morning", options);
}

/**
 * 6. Midday Brief (optional, off by default).
 */
export async function generateMiddayBriefCandidates(
  userId: string,
  now: Date,
  timezone: string,
  options?: {
    targetTime?: string;
    quietHoursStart?: string | null;
    quietHoursEnd?: string | null;
    force?: boolean;
  }
): Promise<NotificationCandidate[]> {
  return generateBriefCandidateForKind(userId, now, timezone, "midday", options);
}

/**
 * 7. Evening Brief.
 */
export async function generateEveningBriefCandidates(
  userId: string,
  now: Date,
  timezone: string,
  options?: {
    targetTime?: string;
    quietHoursStart?: string | null;
    quietHoursEnd?: string | null;
    force?: boolean;
  }
): Promise<NotificationCandidate[]> {
  return generateBriefCandidateForKind(userId, now, timezone, "evening", options);
}

async function cleanupOldSentNotifications(): Promise<void> {
  try {
    const cutoff = getNow();
    cutoff.setDate(cutoff.getDate() - 7);
    await prisma.sentNotification.deleteMany({
      where: { sentAt: { lt: cutoff } },
    });
  } catch {
    // Non-critical
  }
}

export async function runNotificationScheduler(
  force: boolean = false,
  options?: {
    only?: NotificationType;
    userId?: string;
    sendPush?: PushSender;
  }
): Promise<DispatchResult> {
  const subscriptions = await prisma.pushSubscription.findMany({
    where: options?.userId ? { userId: options.userId } : undefined,
    distinct: ["userId"],
    select: { userId: true },
  });

  const activeUserIds = subscriptions.map((sub) => sub.userId);
  if (activeUserIds.length === 0) {
    return {
      sent: 0,
      deliveredPushes: 0,
      skippedDedup: 0,
      skippedDisabled: 0,
      skippedQuietHours: 0,
      skippedNoSubscription: 0,
      removedSubscriptions: 0,
      failed: 0,
    };
  }

  const now = getNow();
  const candidates: NotificationCandidate[] = [];
  const only = options?.only;

  for (const userId of activeUserIds) {
    let timezone = DEFAULT_TIMEZONE;
    let morningTime = DEFAULT_MORNING_BRIEF_TIME;
    let middayTime = DEFAULT_MIDDAY_BRIEF_TIME;
    let middayEnabled = false;
    let eveningTime = DEFAULT_EVENING_BRIEF_TIME;
    let classMinutes = DEFAULT_CLASS_REMINDER_MINUTES;
    let eventMinutes = DEFAULT_EVENT_REMINDER_MINUTES;
    let quietHoursStart = "22:00";
    let quietHoursEnd = "06:30";

    try {
      const [prefs, personProfile] = await Promise.all([
        prisma.notificationPreference.findMany({
          where: { userId },
        }),
        typeof prisma.personProfile?.findUnique === "function"
          ? prisma.personProfile
              .findUnique({
                where: { ownerUserId_slot: { ownerUserId: userId, slot: "primary" } },
                select: { timezone: true },
              })
              .catch(() => null)
          : Promise.resolve(null),
      ]);
      const tzRow = prefs.find((p) => p.timezone);
      if (tzRow?.timezone) timezone = tzRow.timezone;
      else if (personProfile?.timezone) timezone = personProfile.timezone;

      const morningPref = prefs.find((p) => p.type === "morning_brief");
      if (morningPref?.dailySummaryTime) morningTime = morningPref.dailySummaryTime;

      const middayPref = prefs.find((p) => p.type === "midday_brief");
      if (middayPref?.dailySummaryTime) middayTime = middayPref.dailySummaryTime;
      if (middayPref) middayEnabled = middayPref.enabled;

      const eveningPref = prefs.find((p) => p.type === "evening_brief");
      if (eveningPref?.dailySummaryTime) eveningTime = eveningPref.dailySummaryTime;

      const classPref = prefs.find((p) => p.type === "class_start");
      if (classPref?.reminderMinutes != null) classMinutes = classPref.reminderMinutes;

      const eventPref = prefs.find((p) => p.type === "calendar_event");
      if (eventPref?.reminderMinutes != null) eventMinutes = eventPref.reminderMinutes;

      const quietPref = prefs.find((p) => p.quietHoursStart && p.quietHoursEnd);
      if (quietPref?.quietHoursStart) quietHoursStart = quietPref.quietHoursStart;
      if (quietPref?.quietHoursEnd) quietHoursEnd = quietPref.quietHoursEnd;
    } catch {
      // Fallback to defaults
    }

    if (!only || only === "class_start") {
      candidates.push(
        ...(await generateClassStartCandidates(userId, now, timezone, {
          minutesBefore: classMinutes,
          force,
        }))
      );
    }
    if (!only || only === "class_end") {
      candidates.push(...(await generateClassEndCandidates(userId, now, timezone, { force })));
    }
    if (!only || only === "task_due") {
      candidates.push(...(await generateTaskDueCandidates(userId, now, timezone, { force })));
    }
    if (!only || only === "routine_reminder") {
      candidates.push(
        ...(await generateRoutineReminderCandidates(userId, now, timezone, { force }))
      );
    }
    if (!only || only === "calendar_event") {
      candidates.push(
        ...(await generateCalendarEventCandidates(userId, now, timezone, {
          minutesBefore: eventMinutes,
          force,
        }))
      );
    }
    if (!only || only === "morning_brief") {
      candidates.push(
        ...(await generateMorningBriefCandidates(userId, now, timezone, {
          targetTime: morningTime,
          quietHoursStart,
          quietHoursEnd,
          force,
        }))
      );
    }
    if ((only === "midday_brief" || (!only && middayEnabled))) {
      candidates.push(
        ...(await generateMiddayBriefCandidates(userId, now, timezone, {
          targetTime: middayTime,
          quietHoursStart,
          quietHoursEnd,
          force,
        }))
      );
    }
    if (!only || only === "evening_brief") {
      candidates.push(
        ...(await generateEveningBriefCandidates(userId, now, timezone, {
          targetTime: eveningTime,
          quietHoursStart,
          quietHoursEnd,
          force,
        }))
      );
    }

    if (!only || only === "travel_checkin" || only === "travel_leave") {
      let travelNotifications = true;
      let ignoreQuietHoursForTravel = true;
      let checkinHours = 24;
      let airportBufferMinutes = 120;
      let travelToAirportMinutes = 45;
      try {
        const travelPref = await prisma.userDashboardPreference.findUnique({
          where: { userId },
          select: {
            travelNotifications: true,
            ignoreQuietHoursForTravel: true,
            checkinReminderHours: true,
            airportBufferMinutes: true,
            travelToAirportMinutes: true,
          },
        });
        if (travelPref) {
          travelNotifications = travelPref.travelNotifications;
          ignoreQuietHoursForTravel = travelPref.ignoreQuietHoursForTravel;
          checkinHours = travelPref.checkinReminderHours;
          airportBufferMinutes = travelPref.airportBufferMinutes;
          travelToAirportMinutes = travelPref.travelToAirportMinutes;
        }
      } catch {
        // Fallback to defaults
      }
      const travelCands = await generateTravelReminderCandidates(userId, now, timezone, {
        checkinHours,
        airportBufferMinutes,
        travelToAirportMinutes,
        travelNotifications,
        ignoreQuietHoursForTravel,
        force,
      });
      candidates.push(
        ...(only ? travelCands.filter((c) => c.type === only) : travelCands)
      );
    }
  }

  const result = await dispatchNotifications(candidates, {
    now,
    sendPush: options?.sendPush,
  });
  await cleanupOldSentNotifications();
  return result;
}

/**
 * 6. Travel check-in & leave-for-airport/station reminders.
 * Never includes bookingRef in notification title or body.
 */
export async function generateTravelReminderCandidates(
  userId: string,
  now: Date,
  timezone: string,
  options?: {
    checkinHours?: number;
    airportBufferMinutes?: number;
    travelToAirportMinutes?: number;
    travelNotifications?: boolean;
    ignoreQuietHoursForTravel?: boolean;
    force?: boolean;
  }
): Promise<NotificationCandidate[]> {
  if (options?.travelNotifications === false) return [];

  const checkinHours = options?.checkinHours ?? 24;
  const airportBufferMin = options?.airportBufferMinutes ?? 120;
  const travelToAirportMin = options?.travelToAirportMinutes ?? 45;
  const ignoreQuiet = options?.ignoreQuietHoursForTravel ?? true;
  const horizon = new Date(now.getTime() + (checkinHours + 2) * 3_600_000);

  let segments: Array<{
    id: string;
    tripId: string;
    carrier: string;
    number: string;
    originCode: string;
    originCity: string;
    destCode: string;
    destCity: string;
    departAt: Date;
    terminalDep: string | null;
    trip: { id: string; kind: string; title: string };
  }> = [];

  try {
    segments = await prisma.tripSegment.findMany({
      where: {
        userId,
        trip: { status: "active" },
        departAt: { gte: now, lte: horizon },
      },
      include: {
        trip: { select: { id: true, kind: true, title: true } },
      },
    });
  } catch {
    return [];
  }

  const candidates: NotificationCandidate[] = [];
  const windowMs = 15 * 60_000;

  for (const seg of segments) {
    const departDate = getLocalTimeParts(seg.departAt, timezone).dateOnly;
    const route = `${seg.originCode || seg.originCity || "Origin"} → ${seg.destCode || seg.destCity || "Destination"}`;
    const label = seg.number ? `${seg.number} (${route})` : route;
    const url = `/trips/${seg.tripId}/ticket`;

    // Check-in reminder
    const checkinAtMs = seg.departAt.getTime() - checkinHours * 3_600_000;
    if (
      options?.force ||
      (now.getTime() >= checkinAtMs && now.getTime() < checkinAtMs + windowMs)
    ) {
      candidates.push({
        userId,
        type: "travel_checkin",
        entityId: seg.id,
        occurrenceDate: departDate,
        scheduledFor: new Date(checkinAtMs),
        dedupKey: buildDedupKey("travel_checkin", seg.id, departDate),
        title: `Check-in open: ${label}`,
        body: `Your trip departs in ~${checkinHours}h. Tap to view your ticket.`,
        url,
        actions: [{ action: "view", title: "Open Ticket" }],
        data: { ignoreQuietHours: ignoreQuiet },
        requireInteraction: false,
      });
    }

    // Leave for airport / station reminder
    const isFlight = seg.trip.kind === "flight";
    const bufferMin = isFlight
      ? airportBufferMin + travelToAirportMin
      : 45 + Math.min(travelToAirportMin, 30);
    const leaveAtMs = seg.departAt.getTime() - bufferMin * 60_000;

    if (
      options?.force ||
      (now.getTime() >= leaveAtMs && now.getTime() < leaveAtMs + windowMs)
    ) {
      const terminalNote = seg.terminalDep ? ` · Terminal ${seg.terminalDep}` : "";
      candidates.push({
        userId,
        type: "travel_leave",
        entityId: seg.id,
        occurrenceDate: departDate,
        scheduledFor: new Date(leaveAtMs),
        dedupKey: buildDedupKey("travel_leave", seg.id, departDate),
        title: isFlight ? `Time to leave for airport: ${label}` : `Time to leave: ${label}`,
        body: `Departs in ${Math.round(bufferMin / 60 * 10) / 10}h${terminalNote}. Tap for your ticket.`,
        url,
        actions: [{ action: "view", title: "Open Ticket" }],
        data: { ignoreQuietHours: ignoreQuiet },
        requireInteraction: true,
      });
    }
  }

  return candidates;
}
