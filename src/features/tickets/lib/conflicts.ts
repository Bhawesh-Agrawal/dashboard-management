import { prisma } from "@/lib/prisma";
import { generateOccurrences } from "@/features/attendance/lib/occurrences";
import { computeAttendanceMetrics } from "@/features/attendance/lib/calculations";
import { getAcademicEntriesForRange } from "@/features/semesters/lib/calendar-queries";

export interface TripConflict {
  kind: "class" | "exam" | "event" | "attendance";
  title: string;
  detail: string;
  severity: "info" | "warn";
}

export interface ConflictSegmentInput {
  mode: "flight" | "train" | "bus";
  departAtIso: string | null;
  arriveAtIso: string | null;
  originCity?: string | null;
  destinationCity?: string | null;
}

function toDateStrInTz(date: Date, timeZone: string): string {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return fmt.format(date);
}

function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

export async function detectTripConflicts(
  userId: string,
  segments: ConflictSegmentInput[],
  options: {
    userTimezone?: string;
    airportBufferMinutes?: number;
    travelToAirportMinutes?: number;
  } = {}
): Promise<TripConflict[]> {
  const tz = options.userTimezone || "UTC";
  const validWindows = segments
    .filter((s) => s.departAtIso)
    .map((s) => {
      const departMs = new Date(s.departAtIso!).getTime();
      const bufferMin =
        s.mode === "flight"
          ? (options.airportBufferMinutes ?? 120) + (options.travelToAirportMinutes ?? 45)
          : 45 + (options.travelToAirportMinutes ?? 30);
      const startMs = departMs - bufferMin * 60_000;
      const endMs = s.arriveAtIso
        ? new Date(s.arriveAtIso).getTime()
        : departMs + 2 * 60 * 60_000;
      return { startMs, endMs, segment: s };
    })
    .filter((w) => !Number.isNaN(w.startMs) && !Number.isNaN(w.endMs));

  if (validWindows.length === 0) return [];

  const minMs = Math.min(...validWindows.map((w) => w.startMs));
  const maxMs = Math.max(...validWindows.map((w) => w.endMs));
  const rangeStart = new Date(minMs);
  const rangeEnd = new Date(maxMs);
  const startStr = toDateStrInTz(rangeStart, tz);
  const endStr = toDateStrInTz(rangeEnd, tz);

  const conflicts: TripConflict[] = [];

  // Run overlapping events, academic calendar entries, and courses queries in parallel
  const [events, academicEntries, courses] = await Promise.all([
    prisma.event.findMany({
      where: {
        userId,
        NOT: { isTravel: true },
        dateTime: { lte: rangeEnd },
        OR: [{ endTime: { gte: rangeStart } }, { endTime: null }],
      },
      select: { id: true, title: true, dateTime: true, endTime: true },
      take: 25,
    }),
    getAcademicEntriesForRange(userId, startStr, endStr),
    prisma.course.findMany({
      where: {
        semester: {
          userId,
          startDate: { lte: rangeEnd },
          endDate: { gte: rangeStart },
        },
      },
      select: {
        id: true,
        name: true,
        code: true,
        semesterId: true,
        semester: { select: { startDate: true, endDate: true } },
        classSchedules: true,
        attendanceRecords: true,
      },
    }),
  ]);

  for (const ev of events) {
    const evStart = ev.dateTime.getTime();
    const evEnd = ev.endTime ? ev.endTime.getTime() : evStart + 60 * 60_000;
    if (validWindows.some((w) => overlaps(w.startMs, w.endMs, evStart, evEnd))) {
      conflicts.push({
        kind: "event",
        title: `Overlaps event: ${ev.title}`,
        detail: "Scheduled during travel window",
        severity: "warn",
      });
    }
  }

  for (const entry of academicEntries) {
    if (entry.kind === "exam_period") {
      conflicts.push({
        kind: "exam",
        title: `Exam period: ${entry.title}`,
        detail: `${entry.startDate} to ${entry.endDate}`,
        severity: "warn",
      });
    }
  }

  const scheduleIds = courses.flatMap((c) => c.classSchedules.map((s) => s.id));
  const exceptions =
    scheduleIds.length > 0
      ? await prisma.scheduleException.findMany({
          where: { classScheduleId: { in: scheduleIds } },
        })
      : [];

  for (const course of courses) {
    if (!course.classSchedules || course.classSchedules.length === 0) continue;
    const courseExceptions = exceptions.filter((e) =>
      course.classSchedules.some((s) => s.id === e.classScheduleId)
    );
    const occs = generateOccurrences({
      schedules: course.classSchedules,
      exceptions: courseExceptions,
      records: course.attendanceRecords,
      calendarEntries: academicEntries,
      semesterId: course.semesterId,
      semesterStartDate: course.semester?.startDate ?? undefined,
      semesterEndDate: course.semester?.endDate ?? undefined,
      startDate: startStr,
      endDate: endStr,
      timezone: tz,
    });

    const activeOccs = occs.filter((o) => o.status !== "cancelled");
    if (activeOccs.length > 0) {
      conflicts.push({
        kind: "class",
        title: `Misses ${activeOccs.length} class${activeOccs.length === 1 ? "" : "es"}: ${course.code || course.name}`,
        detail: activeOccs.map((o) => `${o.date} ${o.startTime}`).slice(0, 3).join(", "),
        severity: "warn",
      });

      const present = course.attendanceRecords.filter((r) => r.status === "present").length;
      const absent = course.attendanceRecords.filter((r) => r.status === "absent").length;
      const current = computeAttendanceMetrics({
        present,
        absent,
      });
      const projected = computeAttendanceMetrics({
        present,
        absent: absent + activeOccs.length,
      });

      if (projected.status === "below_target" && current.status !== "below_target") {
        conflicts.push({
          kind: "attendance",
          title: `Attendance risk in ${course.code || course.name}`,
          detail: `Missing ${activeOccs.length} class${activeOccs.length === 1 ? "" : "es"} drops attendance from ${current.percent.toFixed(1)}% to ${projected.percent.toFixed(1)}%.`,
          severity: "warn",
        });
      }
    }
  }

  return conflicts;
}
