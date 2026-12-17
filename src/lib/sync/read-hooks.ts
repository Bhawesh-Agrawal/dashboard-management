"use client";

import { useMemo } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import {
  db,
  type SyncAcademicCalendarEntry,
  type SyncAssessment,
  type SyncAttendanceMarksConfig,
  type SyncAttendanceRecord,
  type SyncClassSchedule,
  type SyncCourse,
  type SyncDailyBrief,
  type SyncDsaProblem,
  type SyncDsaSettings,
  type SyncDsaTopic,
  type SyncFocusSession,
  type SyncFocusSettings,
  type SyncGoogleCalendarEvent,
  type SyncGradingConfig,
  type SyncMilestone,
  type SyncProject,
  type SyncSemester,
  type SyncTrip,
  type SyncTripSegment,
  type SyncUserPrefs,
} from "./db";
import { getPersonalOwnershipScope, isOwnedByCurrentUser } from "./hooks";
import { DEFAULT_ATTENDANCE_MARKS_CONFIG } from "@/lib/constants";
import { getTodayInTimezone } from "@/lib/timezone";
import {
  computeCourseGradeSummary,
  defaultGradingConfigForScale,
  lookupAttendanceMarks,
  resolveCourseAttendancePercent,
} from "@/features/assessments/lib/grade-math";
import {
  computeFocusAnalytics,
  computeTodayFocusSummary,
  type FocusSessionRecord,
} from "@/features/focus/lib/analytics-pure";
import {
  DEFAULT_FOCUS_SETTINGS,
  type ActiveFocusTimerState,
  type FocusModeValue,
  type FocusSessionStatusValue,
  type FocusTargetTypeValue,
} from "@/features/focus/lib/timer-math";
import type { FocusPageData } from "@/features/focus/lib/queries";
import {
  parseStoredBriefPayload,
  type BriefCardId,
} from "@/features/briefs/lib/payload-v2";
import type { StoredBriefItem } from "@/features/briefs/components/brief-view";
import { buildRevisionQueue } from "@/features/dsa/lib/revision";
import { dsaToday } from "@/features/dsa/lib/time";
import { computeDsaDashboard, type DsaDashboardData } from "@/features/dsa/lib/dashboard-pure";
import type { DsaDueSummary } from "@/features/dsa/lib/summary";
import type {
  DsaClassificationValue,
  DsaDifficultyValue,
  DsaPhase,
  DsaTopicStatusValue,
} from "@/features/dsa/lib/schemas";

export function useUserPrefsLocal(): SyncUserPrefs | undefined {
  return useLiveQuery(async () => {
    if (!("userPrefs" in db)) return undefined;
    const rows = await db.userPrefs.toArray();
    return rows[0];
  }, []);
}

export function useSemestersLocal(): SyncSemester[] {
  return (
    useLiveQuery(async () => {
      if (!("semesters" in db)) return [];
      const rows = await db.semesters.toArray();
      return rows.sort((a, b) => b.startDate.localeCompare(a.startDate));
    }, []) ?? []
  );
}

export function useAcademicCalendarEntriesLocal(
  semesterId?: string
): SyncAcademicCalendarEntry[] {
  return (
    useLiveQuery(async () => {
      if (!("academicCalendarEntries" in db)) return [];
      if (semesterId) {
        return db.academicCalendarEntries
          .where("semesterId")
          .equals(semesterId)
          .sortBy("startDate");
      }
      return db.academicCalendarEntries.orderBy("startDate").toArray();
    }, [semesterId]) ?? []
  );
}

export function useGoogleCalendarEventsLocal(): SyncGoogleCalendarEvent[] {
  return (
    useLiveQuery(async () => {
      if (!("googleCalendarEvents" in db)) return [];
      return db.googleCalendarEvents.orderBy("dateTime").toArray();
    }, []) ?? []
  );
}

export function useCalendarSchedulesLocal(): {
  schedules: Array<SyncClassSchedule & { semesterId: string | null }>;
  semesters: SyncSemester[];
} {
  return (
    useLiveQuery(async () => {
      if (!("classSchedules" in db) || !("semesters" in db)) {
        return { schedules: [], semesters: [] };
      }
      const [schedules, courses, semesters] = await Promise.all([
        db.classSchedules.where("_deleted").equals(0).toArray(),
        db.courses.where("_deleted").equals(0).toArray(),
        db.semesters.toArray(),
      ]);
      const courseMap = new Map(courses.map((c) => [c.id, c]));
      return {
        schedules: schedules.map((s) => {
          const course = courseMap.get(s.courseId);
          return {
            ...s,
            courseName: course?.name ?? s.courseName,
            courseCode: course?.code ?? s.courseCode,
            courseColor: course?.color ?? s.courseColor,
            semesterId: course?.semesterId ?? null,
          };
        }),
        semesters,
      };
    }, []) ?? { schedules: [], semesters: [] }
  );
}

function resolveCourseGradePointLocal(
  course: SyncCourse,
  semesterScale: string,
  assessments: SyncAssessment[],
  attendanceRecords: SyncAttendanceRecord[],
  gradingConfigs: SyncGradingConfig[],
  attConfigs: SyncAttendanceMarksConfig[]
): { credits: number; gradePoint: number | null; attendancePercent: number; attendanceMarks: number } {
  const courseGrading = gradingConfigs
    .filter((g) => g.courseId === course.id)
    .sort((a, b) => b.minPercent - a.minPercent);
  const semGrading = gradingConfigs
    .filter((g) => g.courseId === null && g.semesterId === course.semesterId)
    .sort((a, b) => b.minPercent - a.minPercent);
  const gradingTiers =
    courseGrading.length > 0
      ? courseGrading
      : semGrading.length > 0
        ? semGrading
        : defaultGradingConfigForScale(semesterScale);

  const courseAtt = attConfigs
    .filter((a) => a.courseId === course.id)
    .sort((a, b) => b.minPercent - a.minPercent);
  const semAtt = attConfigs
    .filter((a) => a.courseId === null && a.semesterId === course.semesterId)
    .sort((a, b) => b.minPercent - a.minPercent);
  const attTiers =
    courseAtt.length > 0
      ? courseAtt
      : semAtt.length > 0
        ? semAtt
        : DEFAULT_ATTENDANCE_MARKS_CONFIG.map((t) => ({
            minPercent: t.minPercent,
            marks: t.marks,
          }));

  const attendancePercent = resolveCourseAttendancePercent(course, attendanceRecords);
  const attendanceMarks = lookupAttendanceMarks(attendancePercent, attTiers);
  const normalizedAssessments = assessments.some((a) => a.componentType === "attendance")
    ? assessments
    : [
        ...assessments,
        { componentType: "attendance", maxMarks: 5, obtainedMarks: null },
      ];

  const summary = computeCourseGradeSummary(
    normalizedAssessments,
    attendanceMarks,
    gradingTiers
  );
  const hasGradedManual = assessments.some(
    (a) => a.componentType !== "attendance" && a.obtainedMarks !== null
  );
  return {
    credits: course.credits,
    gradePoint: hasGradedManual ? summary.gradePoint : null,
    attendancePercent,
    attendanceMarks,
  };
}

export function useSemestersWithGpaLocal() {
  const semesters = useSemestersLocal();
  const data = useLiveQuery(async () => {
    if (!("gradingConfigs" in db)) return null;
    const [courses, assessments, attendance, gradingConfigs, attConfigs] = await Promise.all([
      db.courses.where("_deleted").equals(0).toArray(),
      db.assessments.where("_deleted").equals(0).toArray(),
      db.attendance.where("_deleted").equals(0).toArray(),
      db.gradingConfigs.toArray(),
      db.attendanceMarksConfigs.toArray(),
    ]);
    return { courses, assessments, attendance, gradingConfigs, attConfigs };
  }, []);

  return useMemo(() => {
    if (!data) {
      return { semesters: [], cgpa: null as string | null, isLoaded: false };
    }
    const semMap = new Map(semesters.map((s) => [s.id, s]));
    const allGrades: Array<{ credits: number; gradePoint: number | null }> = [];

    const enrichedSemesters = semesters.map((sem) => {
      const semCourses = data.courses
        .filter((c) => c.semesterId === sem.id)
        .sort((a, b) => a.name.localeCompare(b.name));
      const courseGrades = semCourses.map((c) => {
        const res = resolveCourseGradePointLocal(
          c,
          sem.gradingScale,
          data.assessments.filter((a) => a.courseId === c.id),
          data.attendance.filter((a) => a.courseId === c.id),
          data.gradingConfigs,
          data.attConfigs
        );
        allGrades.push({ credits: res.credits, gradePoint: res.gradePoint });
        return { credits: res.credits, gradePoint: res.gradePoint };
      });
      const graded = courseGrades.filter((g) => g.gradePoint !== null);
      const totCred = graded.reduce((sum, g) => sum + g.credits, 0);
      const sgpa =
        totCred > 0
          ? (
              graded.reduce((sum, g) => sum + g.credits * (g.gradePoint ?? 0), 0) /
              totCred
            ).toFixed(2)
          : null;

      return {
        ...sem,
        courses: semCourses,
        sgpa,
      };
    });

    const allGraded = allGrades.filter((g) => g.gradePoint !== null);
    const cgpaCred = allGraded.reduce((sum, g) => sum + g.credits, 0);
    const cgpa =
      cgpaCred > 0 && semMap.size > 0
        ? (
            allGraded.reduce((sum, g) => sum + g.credits * (g.gradePoint ?? 0), 0) /
            cgpaCred
          ).toFixed(2)
        : null;

    return { semesters: enrichedSemesters, cgpa, isLoaded: true };
  }, [semesters, data]);
}

export function useSemesterDetailLocal(semesterId: string) {
  return useLiveQuery(async () => {
    if (!("semesters" in db)) return undefined;
    const semester = await db.semesters.get(semesterId);
    if (!semester) return null;

    const [courses, assessments, attendance, gradingConfigs, attConfigs, tasks, notes, calendarEntries, scope] =
      await Promise.all([
        db.courses.where("semesterId").equals(semesterId).toArray(),
        db.assessments.where("_deleted").equals(0).toArray(),
        db.attendance.where("_deleted").equals(0).toArray(),
        db.gradingConfigs.toArray(),
        db.attendanceMarksConfigs.toArray(),
        db.tasks.where("_deleted").equals(0).toArray(),
        db.notes.where("_deleted").equals(0).toArray(),
        db.academicCalendarEntries.where("semesterId").equals(semesterId).sortBy("startDate"),
        getPersonalOwnershipScope(),
      ]);

    const activeTasks = tasks.filter((t) => isOwnedByCurrentUser(t, scope));
    const activeCourses = courses
      .filter((c) => c._deleted === 0)
      .sort((a, b) => a.name.localeCompare(b.name));

    const enrichedCourses = activeCourses.map((course) => {
      const courseAssessments = assessments.filter((a) => a.courseId === course.id);
      const courseAtt = attendance.filter((a) => a.courseId === course.id);
      const res = resolveCourseGradePointLocal(
        course,
        semester.gradingScale,
        courseAssessments,
        courseAtt,
        gradingConfigs,
        attConfigs
      );
      return {
        ...course,
        attendancePercent: res.attendancePercent,
        gradePoint: res.gradePoint,
        taskCount: activeTasks.filter((t) => t.courseId === course.id).length,
        noteCount: notes.filter((n) => n.courseId === course.id).length,
      };
    });

    const graded = enrichedCourses.filter((c) => c.gradePoint !== null);
    const totalCred = graded.reduce((s, c) => s + c.credits, 0);
    const sgpa =
      totalCred > 0
        ? (
            graded.reduce((s, c) => s + c.credits * (c.gradePoint ?? 0), 0) / totalCred
          ).toFixed(2)
        : null;

    return {
      semester,
      courses: enrichedCourses,
      sgpa,
      totalCredits: activeCourses.reduce((s, c) => s + c.credits, 0),
      gradingConfigs: gradingConfigs.filter(
        (g) => g.semesterId === semesterId && g.courseId === null
      ),
      attendanceMarksConfigs: attConfigs.filter(
        (a) => a.semesterId === semesterId && a.courseId === null
      ),
      calendarEntries,
    };
  }, [semesterId]);
}

export function useProjectsLocal(): {
  projects: SyncProject[];
  milestones: SyncMilestone[];
  domains: Array<{ id: string; name: string; color: string | null; isDefault: boolean }>;
  isLoaded: boolean;
} {
  const data = useLiveQuery(async () => {
    if (!("projects" in db)) return null;
    const [projects, milestones, prefs] = await Promise.all([
      db.projects.toArray(),
      db.milestones.toArray(),
      db.userPrefs.toArray(),
    ]);
    return {
      projects: projects.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      milestones,
      domains: prefs[0]?.domains ?? [],
    };
  }, []);

  return useMemo(
    () =>
      data
        ? { ...data, isLoaded: true }
        : { projects: [], milestones: [], domains: [], isLoaded: false },
    [data]
  );
}

export function useTripsLocal(): {
  trips: SyncTrip[];
  segments: SyncTripSegment[];
  isLoaded: boolean;
} {
  const data = useLiveQuery(async () => {
    if (!("trips" in db)) return null;
    const [trips, segments] = await Promise.all([
      db.trips.toArray(),
      db.tripSegments.orderBy("departAt").toArray(),
    ]);
    return { trips, segments };
  }, []);

  return useMemo(
    () =>
      data
        ? { ...data, isLoaded: true }
        : { trips: [], segments: [], isLoaded: false },
    [data]
  );
}

export function useDailyBriefsLocal(): {
  morning: StoredBriefItem | null;
  midday: StoredBriefItem | null;
  evening: StoredBriefItem | null;
  cardOrder: BriefCardId[];
  enabledCards: BriefCardId[];
  middayEnabled: boolean;
  isLoaded: boolean;
} {
  const data = useLiveQuery(async () => {
    if (!("dailyBriefs" in db)) return null;
    const [briefs, prefs] = await Promise.all([
      db.dailyBriefs.toArray(),
      db.userPrefs.toArray(),
    ]);
    return { briefs, prefs: prefs[0] };
  }, []);

  return useMemo(() => {
    const defaultOrder: BriefCardId[] = [
      "nextUp",
      "weather",
      "timeline",
      "deadlines",
      "travel",
      "study",
      "focus",
      "notes",
      "nudges",
      "quickActions",
    ];
    if (!data) {
      return {
        morning: null,
        midday: null,
        evening: null,
        cardOrder: defaultOrder,
        enabledCards: defaultOrder,
        middayEnabled: false,
        isLoaded: false,
      };
    }

    const pickLatest = (kind: string): StoredBriefItem | null => {
      const sorted = data.briefs
        .filter((b: SyncDailyBrief) => b.kind === kind)
        .sort((a, b) => b.generatedAt.localeCompare(a.generatedAt));
      const row = sorted[0];
      if (!row) return null;
      const parsed = parseStoredBriefPayload(row.payload);
      if (!parsed) return null;
      return {
        kind: row.kind as StoredBriefItem["kind"],
        forDate: row.forDate,
        generatedAt: row.generatedAt,
        payload: parsed,
      };
    };

    const briefCfg = (data.prefs?.briefConfig ?? {}) as {
      cardOrder?: BriefCardId[];
      enabledCards?: BriefCardId[];
      middayEnabled?: boolean;
    };

    return {
      morning: pickLatest("morning"),
      midday: pickLatest("midday"),
      evening: pickLatest("evening"),
      cardOrder: briefCfg.cardOrder ?? defaultOrder,
      enabledCards: briefCfg.enabledCards ?? defaultOrder,
      middayEnabled: briefCfg.middayEnabled ?? false,
      isLoaded: true,
    };
  }, [data]);
}

export function useDsaDueSummaryLocal(): DsaDueSummary | null {
  const data = useLiveQuery(async () => {
    if (!("dsaProblems" in db)) return null;
    const [settings, problems, prefs] = await Promise.all([
      db.dsaSettings.toArray(),
      db.dsaProblems.toArray(),
      db.userPrefs.toArray(),
    ]);
    return {
      hasSettings: settings.length > 0,
      problems,
      timezone:
        prefs[0]?.timezone ||
        (typeof Intl !== "undefined"
          ? Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata"
          : "Asia/Kolkata"),
    };
  }, []);

  return useMemo(() => {
    if (!data) return null;
    const activeProblems = data.problems.filter((p: SyncDsaProblem) => !p.archived);
    if (!data.hasSettings && activeProblems.length === 0) {
      return { isConfigured: false, dueToday: 0, overdue: 0, topOverdue: [] };
    }
    const todayStr = dsaToday(new Date(), data.timezone);
    const queue = buildRevisionQueue(
      activeProblems.map((p) => ({
        id: p.id,
        topicId: p.topicId,
        topicName: p.topicName,
        subtopic: p.subtopic,
        title: p.title,
        difficulty: (p.difficulty as DsaDifficultyValue | null) ?? null,
        sourceUrl: p.sourceUrl,
        archived: p.archived,
        lastClassification: (p.lastClassification as DsaClassificationValue | null) ?? null,
        intervalDays: p.intervalDays,
        consecutiveIndependent: p.consecutiveIndependent,
        nextRevisionDate: p.nextRevisionDate,
        manualNextRevisionDate: p.manualNextRevisionDate,
        attempts: [],
      })),
      todayStr
    );
    return {
      isConfigured: true,
      dueToday: queue.dueToday.length,
      overdue: queue.overdue.length,
      topOverdue: queue.overdue.slice(0, 3).map((item) => item.title),
    };
  }, [data]);
}

export function useFocusPageLocal(): { data: FocusPageData | null; isLoaded: boolean } {
  const raw = useLiveQuery(async () => {
    if (!("focusSessions" in db)) return null;
    const [sessions, settingsRows, courses, assessments, tasks, projects, dsaTopics, dsaProblems, prefs, scope] =
      await Promise.all([
        db.focusSessions.toArray(),
        db.focusSettings.toArray(),
        db.courses.where("_deleted").equals(0).toArray(),
        db.assessments.where("_deleted").equals(0).toArray(),
        db.tasks.where("_deleted").equals(0).toArray(),
        db.projects.toArray(),
        db.dsaTopics.toArray(),
        db.dsaProblems.toArray(),
        db.userPrefs.toArray(),
        getPersonalOwnershipScope(),
      ]);

    const ownSessions = sessions.filter((s) => isOwnedByCurrentUser(s, scope));
    const ownTasks = tasks.filter((t) => isOwnedByCurrentUser(t, scope));

    return {
      sessions: ownSessions,
      settingsRow: settingsRows[0] ?? null,
      courses,
      assessments,
      tasks: ownTasks,
      projects,
      dsaTopics,
      dsaProblems,
      timezone:
        prefs[0]?.timezone ||
        (typeof Intl !== "undefined"
          ? Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
          : "UTC"),
    };
  }, []);

  return useMemo(() => {
    if (!raw) return { data: null, isLoaded: false };
    const todayStr = getTodayInTimezone(raw.timezone);
    const settings = raw.settingsRow
      ? {
          defaultMode: raw.settingsRow.defaultMode as FocusModeValue,
          pomodoroWorkMin: raw.settingsRow.pomodoroWorkMin,
          shortBreakMin: raw.settingsRow.shortBreakMin,
          longBreakMin: raw.settingsRow.longBreakMin,
          cyclesBeforeLongBreak: raw.settingsRow.cyclesBeforeLongBreak,
          dailyGoalMinutes: raw.settingsRow.dailyGoalMinutes,
          autoStartBreaks: raw.settingsRow.autoStartBreaks,
          soundEnabled: raw.settingsRow.soundEnabled,
        }
      : { ...DEFAULT_FOCUS_SETTINGS };

    const activeRow = raw.sessions
      .filter((s: SyncFocusSession) => s.status === "active" || s.status === "paused")
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];

    const activeSession: ActiveFocusTimerState | null = activeRow
      ? {
          sessionId: activeRow.id,
          clientRequestId: activeRow.id,
          mode: activeRow.mode as FocusModeValue,
          targetType: activeRow.targetType as FocusTargetTypeValue,
          status: activeRow.status as "active" | "paused",
          title: activeRow.title,
          courseId: activeRow.courseId,
          courseName: activeRow.courseName,
          taskId: activeRow.taskId,
          assessmentId: activeRow.assessmentId,
          projectId: activeRow.projectId,
          dsaTopicId: activeRow.dsaTopicId,
          dsaProblemId: activeRow.dsaProblemId,
          phase: "work",
          startedAtMs: new Date(activeRow.startedAt).getTime(),
          phaseStartedAtMs: new Date(activeRow.startedAt).getTime(),
          phasePausedAtMs: activeRow.pausedAt ? new Date(activeRow.pausedAt).getTime() : null,
          phasePausedTotalMs: activeRow.pausedSeconds * 1000,
          accumulatedWorkSeconds: activeRow.durationSeconds,
          completedCycles: activeRow.completedCycles,
          workMinutes: activeRow.pomodoroWorkMin ?? settings.pomodoroWorkMin,
          shortBreakMinutes: activeRow.pomodoroBreakMin ?? settings.shortBreakMin,
          longBreakMinutes: settings.longBreakMin,
          cyclesBeforeLongBreak: settings.cyclesBeforeLongBreak,
        }
      : null;

    const historySessions: FocusSessionRecord[] = raw.sessions
      .filter((s) => s.status === "completed" || s.status === "cancelled")
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .map((s) => ({
        id: s.id,
        mode: s.mode as FocusModeValue,
        targetType: s.targetType as FocusTargetTypeValue,
        status: s.status as FocusSessionStatusValue,
        title: s.title,
        notes: s.notes,
        focusRating: s.focusRating,
        courseId: s.courseId,
        courseName: s.courseName,
        taskId: s.taskId,
        assessmentId: s.assessmentId,
        projectId: s.projectId,
        dsaTopicId: s.dsaTopicId,
        dsaProblemId: s.dsaProblemId,
        plannedMinutes: s.plannedMinutes,
        completedCycles: s.completedCycles,
        startedAt: new Date(s.startedAt),
        endedAt: s.endedAt ? new Date(s.endedAt) : null,
        durationSeconds: s.durationSeconds,
        localDate: s.localDate,
      }));

    const courseById = new Map(raw.courses.map((c) => [c.id, c.name]));

    return {
      isLoaded: true,
      data: {
        todayStr,
        timezone: raw.timezone,
        settings,
        activeSession,
        todaySummary: computeTodayFocusSummary(
          historySessions,
          todayStr,
          settings.dailyGoalMinutes
        ),
        analytics7d: computeFocusAnalytics({
          sessions: historySessions,
          todayStr,
          rangeDays: 7,
          dailyGoalMinutes: settings.dailyGoalMinutes,
          taskEstimates: raw.tasks
            .filter((t) => t.estimatedDuration !== null)
            .map((t) => ({
              id: t.id,
              title: t.title,
              estimatedDuration: t.estimatedDuration,
            })),
        }),
        analytics30d: computeFocusAnalytics({
          sessions: historySessions,
          todayStr,
          rangeDays: 30,
          dailyGoalMinutes: settings.dailyGoalMinutes,
        }),
        analytics90d: computeFocusAnalytics({
          sessions: historySessions,
          todayStr,
          rangeDays: 90,
          dailyGoalMinutes: settings.dailyGoalMinutes,
        }),
        weeklySessions: historySessions
          .filter((s) => s.status === "completed")
          .map((s) => ({
            localDate: s.localDate,
            durationSeconds: s.durationSeconds,
            status: s.status,
          })),
        history: historySessions.slice(0, 60),
        targets: {
          courses: raw.courses
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((c) => ({ id: c.id, name: c.name, code: c.code })),
          assessments: raw.assessments.map((a) => ({
            id: a.id,
            componentType: a.componentType,
            courseId: a.courseId,
            courseName: a.courseName,
            date: a.date,
          })),
          tasks: raw.tasks
            .filter((t) => t.status === "open")
            .map((t) => ({
              id: t.id,
              title: t.title,
              courseId: t.courseId,
              courseName: t.courseId ? (courseById.get(t.courseId) ?? t.courseName) : null,
              projectId: t.projectId,
              estimatedDuration: t.estimatedDuration,
            })),
          projects: raw.projects
            .filter((p) => p.status === "active")
            .map((p) => ({ id: p.id, name: p.name })),
          dsaTopics: raw.dsaTopics
            .sort((a, b) => a.order - b.order)
            .map((t) => ({ id: t.id, name: t.name, order: t.order })),
          dsaProblems: raw.dsaProblems
            .filter((p) => !p.archived)
            .map((p) => ({
              id: p.id,
              title: p.title,
              topicId: p.topicId,
              topicName: p.topicName,
            })),
        },
      },
    };
  }, [raw]);
}

export function useDsaDashboardLocal(): {
  data: DsaDashboardData | null;
  isLoaded: boolean;
} {
  const raw = useLiveQuery(async () => {
    if (!("dsaTopics" in db)) return null;
    const [topics, problems, settingsRows, prefs] = await Promise.all([
      db.dsaTopics.toArray(),
      db.dsaProblems.toArray(),
      db.dsaSettings.toArray(),
      db.userPrefs.toArray(),
    ]);
    return {
      topics: topics.sort((a: SyncDsaTopic, b: SyncDsaTopic) => a.order - b.order),
      problems,
      settings: settingsRows[0] ?? null,
      timezone:
        prefs[0]?.timezone ||
        (typeof Intl !== "undefined"
          ? Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata"
          : "Asia/Kolkata"),
    };
  }, []);

  return useMemo(() => {
    if (!raw) return { data: null, isLoaded: false };
    const now = new Date();
    const todayStr = dsaToday(now, raw.timezone);
    const settings: SyncDsaSettings | null = raw.settings;

    return {
      isLoaded: true,
      data: computeDsaDashboard({
        now,
        todayStr,
        settings: settings
          ? {
              programmeStartDate: settings.programmeStartDate,
              programmeLengthDays: settings.programmeLengthDays,
              phases: Array.isArray(settings.phases)
                ? (settings.phases as DsaPhase[])
                : [],
              currentTopicId: settings.currentTopicId,
              todayProblemIds: settings.todayProblemIds,
              lastBackupAt: settings.lastBackupAt ? new Date(settings.lastBackupAt) : null,
            }
          : null,
        topics: raw.topics.map((t) => ({
          id: t.id,
          name: t.name,
          order: t.order,
          status: t.status as DsaTopicStatusValue,
        })),
        problems: raw.problems.map((p) => ({
          id: p.id,
          topicId: p.topicId,
          topicName: p.topicName,
          subtopic: p.subtopic,
          title: p.title,
          difficulty: (p.difficulty as DsaDifficultyValue | null) ?? null,
          sourceUrl: p.sourceUrl,
          orderInTopic: p.orderInTopic,
          archived: p.archived,
          lastClassification:
            (p.lastClassification as DsaClassificationValue | null) ?? null,
          nextRevisionDate: p.nextRevisionDate,
          manualNextRevisionDate: p.manualNextRevisionDate,
          attempts: [],
        })),
        sessions: [],
        recentAttempts: [],
      }),
    };
  }, [raw]);
}

export function useCourseDetailLocal(courseId: string) {
  return useLiveQuery(async () => {
    if (!("semesters" in db)) return undefined;
    const course = await db.courses.get(courseId);
    if (!course || course._deleted === 1) return null;

    const [
      semester,
      schedules,
      attendanceRecords,
      assessments,
      tasks,
      notes,
      gradingConfigs,
      attConfigs,
      academicEntries,
      scope,
    ] = await Promise.all([
      db.semesters.get(course.semesterId),
      db.classSchedules.where("courseId").equals(courseId).toArray(),
      db.attendance.where("courseId").equals(courseId).toArray(),
      db.assessments.where("courseId").equals(courseId).toArray(),
      db.tasks.where("courseId").equals(courseId).toArray(),
      db.notes.where("courseId").equals(courseId).toArray(),
      db.gradingConfigs.toArray(),
      db.attendanceMarksConfigs.toArray(),
      db.academicCalendarEntries.where("semesterId").equals(course.semesterId).toArray(),
      getPersonalOwnershipScope(),
    ]);

    if (!semester) return null;

    const activeSchedules = schedules.filter((s: SyncClassSchedule) => s._deleted === 0);
    const activeAttendance = attendanceRecords.filter(
      (r: SyncAttendanceRecord) => r._deleted === 0
    );
    const activeAssessments = assessments.filter((a: SyncAssessment) => a._deleted === 0);
    const activeTasks = tasks.filter((t) => t._deleted === 0 && isOwnedByCurrentUser(t, scope));
    const activeNotes = notes.filter((n) => n._deleted === 0);

    const courseGrading = gradingConfigs
      .filter((g) => g.courseId === courseId)
      .sort((a, b) => b.minPercent - a.minPercent);
    const semGrading = gradingConfigs
      .filter((g) => g.courseId === null && g.semesterId === semester.id)
      .sort((a, b) => b.minPercent - a.minPercent);
    const semesterGradingConfig =
      semGrading.length > 0
        ? semGrading.map((g) => ({ minPercent: g.minPercent, gradePoint: g.gradePoint }))
        : defaultGradingConfigForScale(semester.gradingScale);
    const gradingConfig =
      courseGrading.length > 0
        ? courseGrading.map((g) => ({ minPercent: g.minPercent, gradePoint: g.gradePoint }))
        : semesterGradingConfig;

    const courseAtt = attConfigs
      .filter((a) => a.courseId === courseId)
      .sort((a, b) => b.minPercent - a.minPercent);
    const semAtt = attConfigs
      .filter((a) => a.courseId === null && a.semesterId === semester.id)
      .sort((a, b) => b.minPercent - a.minPercent);
    const semesterAttendanceMarksConfig =
      semAtt.length > 0
        ? semAtt.map((a) => ({ minPercent: a.minPercent, marks: a.marks }))
        : DEFAULT_ATTENDANCE_MARKS_CONFIG.map((a) => ({
            minPercent: a.minPercent,
            marks: a.marks,
          }));
    const attConfig =
      courseAtt.length > 0
        ? courseAtt.map((a) => ({ minPercent: a.minPercent, marks: a.marks }))
        : semesterAttendanceMarksConfig;

    const attendancePercent = resolveCourseAttendancePercent(course, activeAttendance);
    const attendanceMarks = lookupAttendanceMarks(attendancePercent, attConfig);

    return {
      course,
      semester,
      schedules: activeSchedules,
      attendanceRecords: activeAttendance,
      assessments: activeAssessments,
      tasks: activeTasks,
      notes: activeNotes,
      academicEntries,
      attendancePercent,
      attendanceMarks,
      gradingConfig,
      semesterGradingConfig,
      hasCustomGrading: courseGrading.length > 0,
      attConfig,
      semesterAttendanceMarksConfig,
      hasCustomAttendance: courseAtt.length > 0,
    };
  }, [courseId]);
}
