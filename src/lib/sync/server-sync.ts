import type { AttendanceStatus, EventType } from "@prisma/client";
import { UnauthorizedError } from "@/lib/auth";
import { ownerWhere } from "@/lib/owner-scoping";
import { prisma } from "@/lib/prisma";
import { invalidateActivityStreakCache } from "@/features/routines/lib/streaks";
import { getUserTimezone } from "@/lib/timezone-server";
import { getBriefUserConfig } from "@/features/briefs/lib/settings";
import { ensureProfilesForOwner, getPrimaryAppMode } from "@/features/partner/lib/actor";

export type ExtendedSyncTable =
  | "tasks"
  | "courses"
  | "notes"
  | "routines"
  | "events"
  | "routineCompletions"
  | "attendance";

export type SyncWriteAction = "upsert" | "delete";

export async function fetchSyncPayload(
  userId: string,
  sinceDate: Date | null
) {
  const serverCursor = new Date().toISOString();
  const hasValidSince = sinceDate != null && !Number.isNaN(sinceDate.getTime());
  const updatedFilter = hasValidSince ? { updatedAt: { gte: sinceDate } } : {};
  const appMode = await getPrimaryAppMode(userId).catch(() => "full" as const);
  const ownerFilter = appMode === "partner_lite" ? { userId } : ownerWhere(userId);
  const nowMs = Date.now();

  const [
    tasks,
    courses,
    notes,
    routines,
    events,
    routineCompletions,
    attendance,
    classSchedules,
    assessments,
    tombstones,
    semesters,
    gradingConfigs,
    attendanceMarksConfigs,
    academicCalendarEntries,
    projects,
    milestones,
    dsaTopics,
    dsaProblems,
    dsaSettingsRow,
    focusSessions,
    focusSettingsRow,
    dailyBriefs,
    trips,
    tripSegments,
    prefRow,
    domains,
    timezone,
    briefConfig,
    ownerProfiles,
    partnerReactions,
  ] = await Promise.all([
    prisma.task.findMany({
      where: {
        ...ownerFilter,
        ...updatedFilter,
      },
      orderBy: [
        { sortPriority: { sort: "asc", nulls: "last" } },
        { priority: "asc" },
        { dueDate: "asc" },
      ],
      include: {
        course: { select: { id: true, name: true, color: true } },
        project: { select: { id: true, name: true, color: true } },
      },
    }),

    prisma.course.findMany({
      where: {
        semester: ownerFilter,
        ...updatedFilter,
      },
      orderBy: { name: "asc" },
    }),

    prisma.note.findMany({
      where: {
        ...ownerFilter,
        ...updatedFilter,
      },
      orderBy: { createdAt: "desc" },
      omit: { extractedText: true, embedHtml: true },
      include: {
        course: { select: { id: true, name: true, color: true } },
        folder: { select: { id: true, name: true, type: true, color: true } },
      },
    }),

    prisma.routine.findMany({
      where: {
        ...ownerFilter,
        ...updatedFilter,
      },
      orderBy: [{ timeOfDay: "asc" }, { name: "asc" }],
    }),

    prisma.event.findMany({
      where: {
        AND: [
          ownerFilter,
          ...(hasValidSince
            ? [updatedFilter]
            : [
                {
                  OR: [
                    {
                      dateTime: {
                        gte: new Date(nowMs - 180 * 24 * 60 * 60 * 1000),
                        lte: new Date(nowMs + 365 * 24 * 60 * 60 * 1000),
                      },
                    },
                    { recurrenceRule: { not: null } },
                  ],
                },
              ]),
        ],
      },
      orderBy: { dateTime: "asc" },
    }),

    prisma.routineCompletion.findMany({
      where: {
        routine: ownerFilter,
        ...(hasValidSince
          ? { completedAt: { gte: sinceDate } }
          : { date: { gte: new Date(nowMs - 30 * 24 * 60 * 60 * 1000) } }),
      },
      orderBy: { date: "desc" },
    }),

    prisma.attendanceRecord.findMany({
      where: {
        course: { semester: ownerFilter },
        date: { gte: new Date(nowMs - 180 * 24 * 60 * 60 * 1000) },
      },
      orderBy: { date: "desc" },
    }),

    prisma.classSchedule.findMany({
      where: {
        course: { semester: ownerFilter },
      },
      include: {
        course: { select: { id: true, name: true, code: true, color: true } },
      },
    }),

    prisma.assessment.findMany({
      where: {
        course: { semester: ownerFilter },
      },
      include: {
        course: { select: { id: true, name: true, color: true } },
      },
      orderBy: { date: "asc" },
    }),

    hasValidSince
      ? prisma.syncTombstone
          .findMany({
            where: {
              deletedAt: { gte: sinceDate },
              OR: [{ userId }, { userId: null }],
            },
            select: { tableName: true, recordId: true },
          })
          .catch(() => [])
      : Promise.resolve([]),

    prisma.semester.findMany({
      where: {
        ...ownerFilter,
        ...updatedFilter,
      },
      orderBy: { startDate: "desc" },
    }),

    prisma.gradingConfig.findMany({
      where: {
        OR: [{ semester: ownerFilter }, { course: { semester: ownerFilter } }],
      },
      orderBy: { minPercent: "desc" },
    }),

    prisma.attendanceMarksConfig.findMany({
      where: {
        OR: [{ semester: ownerFilter }, { course: { semester: ownerFilter } }],
      },
      orderBy: { minPercent: "desc" },
    }),

    prisma.academicCalendarEntry.findMany({
      where: {
        userId,
        ...(hasValidSince ? { createdAt: { gte: sinceDate } } : {}),
      },
      orderBy: { startDate: "asc" },
    }),

    prisma.project.findMany({
      where: {
        domain: ownerFilter,
        ...updatedFilter,
      },
      include: {
        domain: { select: { name: true, color: true } },
      },
      orderBy: { createdAt: "desc" },
    }),

    prisma.milestone.findMany({
      where: {
        project: { domain: ownerFilter },
        ...(hasValidSince ? { createdAt: { gte: sinceDate } } : {}),
      },
      orderBy: { createdAt: "asc" },
    }),

    prisma.dsaTopic.findMany({
      where: { userId, ...updatedFilter },
      orderBy: { order: "asc" },
    }),

    prisma.dsaProblem.findMany({
      where: { userId, ...updatedFilter },
      include: { topic: { select: { name: true } } },
      orderBy: { orderInTopic: "asc" },
    }),

    prisma.dsaSettings.findUnique({
      where: { userId },
    }),

    prisma.focusSession.findMany({
      where: {
        userId,
        ...(hasValidSince
          ? updatedFilter
          : { localDate: { gte: new Date(nowMs - 120 * 24 * 60 * 60 * 1000) } }),
      },
      include: { course: { select: { name: true } } },
      orderBy: { startedAt: "desc" },
      take: 200,
    }),

    prisma.focusSettings.findUnique({
      where: { userId },
    }),

    prisma.dailyBrief.findMany({
      where: {
        userId,
        ...(hasValidSince ? { generatedAt: { gte: sinceDate } } : {}),
      },
      orderBy: { generatedAt: "desc" },
      take: 6,
    }),

    prisma.trip.findMany({
      where: { userId, ...updatedFilter },
      orderBy: { updatedAt: "desc" },
    }),

    prisma.tripSegment.findMany({
      where: {
        userId,
        ...(hasValidSince ? { createdAt: { gte: sinceDate } } : {}),
      },
      orderBy: { order: "asc" },
    }),

    prisma.userDashboardPreference.findUnique({
      where: { userId },
      select: {
        id: true,
        widgetOrder: true,
        hiddenWidgets: true,
        accentColor: true,
        themeMode: true,
        updatedAt: true,
      },
    }),

    prisma.domain.findMany({
      where: ownerFilter,
      select: { id: true, name: true, color: true, isDefault: true },
      orderBy: { name: "asc" },
    }),

    getUserTimezone(userId),
    getBriefUserConfig(userId),
    ensureProfilesForOwner(userId).catch(() => null),
    prisma.partnerReaction
      .findMany({
        where: {
          ownerUserId: userId,
          ...(hasValidSince ? { createdAt: { gte: sinceDate } } : {}),
        },
        orderBy: { createdAt: "desc" },
        take: 80,
      })
      .catch(() => []),
  ]);

  const deleted: Record<string, string[]> = {};
  for (const t of tombstones) {
    if (!deleted[t.tableName]) deleted[t.tableName] = [];
    deleted[t.tableName].push(t.recordId);
  }

  return {
    tasks: tasks.map((t) => ({
      id: t.id,
      userId: t.userId,
      profileId: t.profileId,
      shareWithPartner: t.shareWithPartner,
      scheduledStart: t.scheduledStart,
      scheduledEnd: t.scheduledEnd,
      title: t.title,
      notes: t.notes,
      dueDate: t.dueDate?.toISOString() ?? null,
      priority: t.priority,
      status: t.status,
      courseId: t.courseId,
      projectId: t.projectId,
      domainId: t.domainId,
      starred: t.starred,
      completedAt: t.completedAt?.toISOString() ?? null,
      estimatedDuration: t.estimatedDuration,
      sortPriority: t.sortPriority,
      createdAt: t.createdAt.toISOString(),
      updatedAt: t.updatedAt.toISOString(),
      courseName: t.course?.name ?? null,
      courseColor: t.course?.color ?? null,
      projectName: t.project?.name ?? null,
      projectColor: t.project?.color ?? null,
    })),

    courses: courses.map((c) => ({
      id: c.id,
      semesterId: c.semesterId,
      name: c.name,
      code: c.code,
      credits: c.credits,
      instructor: c.instructor,
      color: c.color,
      targetGrade: c.targetGrade,
      attendanceMode: c.attendanceMode,
      manualPresent: c.manualPresent,
      manualTotalClasses: c.manualTotalClasses,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    })),

    notes: notes.map((n) => ({
      id: n.id,
      userId: n.userId,
      title: n.title,
      content: n.content,
      sourceType: n.sourceType,
      sourceLink: n.sourceLink,
      tags: n.tags,
      courseId: n.courseId,
      taskId: n.taskId,
      projectId: n.projectId,
      isDocumentLibraryEntry: n.isDocumentLibraryEntry,
      folderId: n.folderId,
      documentType: n.documentType,
      s3Key: n.s3Key,
      s3Url: n.s3Url,
      fileSize: n.fileSize,
      fileName: n.fileName,
      mimeType: n.mimeType,
      pageCount: n.pageCount,
      thumbnailUrl: n.thumbnailUrl,
      originalUrl: n.originalUrl,
      embedHtml: null,
      extractedText: null,
      lastViewedAt: n.lastViewedAt?.toISOString() ?? null,
      viewCount: n.viewCount,
      isPinned: n.isPinned,
      isFavorite: n.isFavorite,
      lastReviewedAt: n.lastReviewedAt?.toISOString() ?? null,
      reviewCount: n.reviewCount,
      createdAt: n.createdAt.toISOString(),
      updatedAt: n.updatedAt.toISOString(),
      courseName: n.course?.name ?? null,
      courseColor: n.course?.color ?? null,
      folderName: n.folder?.name ?? null,
      folderType: n.folder?.type ?? null,
      folderColor: n.folder?.color ?? null,
    })),

    routines: routines.map((r) => ({
      id: r.id,
      userId: r.userId,
      profileId: r.profileId,
      kind: r.kind,
      icon: r.icon,
      color: r.color,
      targetValue: r.targetValue,
      unit: r.unit,
      shareWithPartner: r.shareWithPartner,
      name: r.name,
      timeOfDay: r.timeOfDay,
      specificTime: r.specificTime,
      streakGoal: r.streakGoal,
      activeDays: r.activeDays,
      category: r.category,
      flowTrigger: r.flowTrigger,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    })),

    events: events.map((e) => ({
      id: e.id,
      userId: e.userId,
      title: e.title,
      dateTime: e.dateTime.toISOString(),
      endTime: e.endTime?.toISOString() ?? null,
      location: e.location,
      notes: e.notes,
      eventType: e.eventType,
      recurrenceRule: e.recurrenceRule,
      recurrenceEnd: e.recurrenceEnd?.toISOString() ?? null,
      parentEventId: e.parentEventId,
      createdAt: e.createdAt.toISOString(),
      updatedAt: e.updatedAt.toISOString(),
    })),

    routineCompletions: routineCompletions.map((rc) => ({
      id: rc.id,
      routineId: rc.routineId,
      date: rc.date.toISOString().split("T")[0],
      value: rc.value,
      completedAt: rc.completedAt.toISOString(),
    })),

    attendance: attendance.map((a) => ({
      id: a.id,
      courseId: a.courseId,
      classScheduleId: a.classScheduleId,
      date: a.date.toISOString().split("T")[0],
      status: a.status,
    })),

    classSchedules: classSchedules.map((cs) => ({
      id: cs.id,
      courseId: cs.courseId,
      dayOfWeek: cs.dayOfWeek,
      startTime: cs.startTime,
      endTime: cs.endTime,
      location: cs.location,
      effectiveStartDate: cs.effectiveStartDate?.toISOString() ?? null,
      effectiveEndDate: cs.effectiveEndDate?.toISOString() ?? null,
      courseName: cs.course.name,
      courseCode: cs.course.code,
      courseColor: cs.course.color,
    })),

    assessments: assessments.map((a) => ({
      id: a.id,
      courseId: a.courseId,
      componentType: a.componentType,
      date: a.date?.toISOString() ?? null,
      maxMarks: a.maxMarks,
      obtainedMarks: a.obtainedMarks,
      courseName: a.course.name,
      courseColor: a.course.color,
    })),

    semesters: semesters.map((s) => ({
      id: s.id,
      userId: s.userId,
      name: s.name,
      startDate: s.startDate.toISOString(),
      endDate: s.endDate.toISOString(),
      gradingScale: s.gradingScale,
      isActive: s.isActive,
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
    })),

    gradingConfigs: gradingConfigs.map((g) => ({
      id: g.id,
      courseId: g.courseId,
      semesterId: g.semesterId,
      minPercent: g.minPercent,
      gradePoint: g.gradePoint,
    })),

    attendanceMarksConfigs: attendanceMarksConfigs.map((a) => ({
      id: a.id,
      courseId: a.courseId,
      semesterId: a.semesterId,
      minPercent: a.minPercent,
      marks: a.marks,
    })),

    academicCalendarEntries: academicCalendarEntries.map((e) => ({
      id: e.id,
      userId: e.userId,
      semesterId: e.semesterId,
      kind: e.kind,
      title: e.title,
      startDate: e.startDate.toISOString().split("T")[0],
      endDate: e.endDate.toISOString().split("T")[0],
      cancelsClasses: e.cancelsClasses,
      followsWeekday: e.followsWeekday,
      notes: e.notes,
      createdAt: e.createdAt.toISOString(),
    })),

    projects: projects.map((p) => ({
      id: p.id,
      domainId: p.domainId,
      domainName: p.domain?.name ?? null,
      domainColor: p.domain?.color ?? null,
      name: p.name,
      description: p.description,
      color: p.color,
      status: p.status,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    })),

    milestones: milestones.map((m) => ({
      id: m.id,
      projectId: m.projectId,
      name: m.name,
      weight: m.weight,
      isDone: m.isDone,
      createdAt: m.createdAt.toISOString(),
    })),

    dsaTopics: dsaTopics.map((t) => ({
      id: t.id,
      userId: t.userId,
      name: t.name,
      order: t.order,
      status: t.status,
      createdAt: t.createdAt.toISOString(),
      updatedAt: t.updatedAt.toISOString(),
    })),

    dsaProblems: dsaProblems.map((p) => ({
      id: p.id,
      userId: p.userId,
      topicId: p.topicId,
      topicName: p.topic.name,
      subtopic: p.subtopic,
      title: p.title,
      difficulty: p.difficulty,
      sourceUrl: p.sourceUrl,
      platform: p.platform,
      platformId: p.platformId,
      orderInTopic: p.orderInTopic,
      tags: p.tags,
      archived: p.archived,
      lastClassification: p.lastClassification,
      lastAttemptAt: p.lastAttemptAt?.toISOString() ?? null,
      intervalDays: p.intervalDays,
      consecutiveIndependent: p.consecutiveIndependent,
      nextRevisionDate: p.nextRevisionDate ? p.nextRevisionDate.toISOString().split("T")[0] : null,
      manualNextRevisionDate: p.manualNextRevisionDate
        ? p.manualNextRevisionDate.toISOString().split("T")[0]
        : null,
      updatedAt: p.updatedAt.toISOString(),
    })),

    dsaSettings: dsaSettingsRow
      ? [
          {
            id: dsaSettingsRow.id,
            userId: dsaSettingsRow.userId,
            programmeStartDate: dsaSettingsRow.programmeStartDate.toISOString().split("T")[0],
            programmeLengthDays: dsaSettingsRow.programmeLengthDays,
            phases: dsaSettingsRow.phases,
            currentTopicId: dsaSettingsRow.currentTopicId,
            todayProblemIds: Array.isArray(dsaSettingsRow.todayProblemIds)
              ? (dsaSettingsRow.todayProblemIds as string[])
              : null,
            lastBackupAt: dsaSettingsRow.lastBackupAt?.toISOString() ?? null,
            updatedAt: dsaSettingsRow.updatedAt.toISOString(),
          },
        ]
      : [],

    focusSessions: focusSessions.map((f) => ({
      id: f.id,
      userId: f.userId,
      profileId: f.profileId,
      shareWithPartner: f.shareWithPartner,
      mode: f.mode,
      targetType: f.targetType,
      status: f.status,
      title: f.title,
      notes: f.notes,
      focusRating: f.focusRating,
      courseId: f.courseId,
      courseName: f.course?.name ?? null,
      taskId: f.taskId,
      assessmentId: f.assessmentId,
      projectId: f.projectId,
      dsaTopicId: f.dsaTopicId,
      dsaProblemId: f.dsaProblemId,
      plannedMinutes: f.plannedMinutes,
      pomodoroWorkMin: f.pomodoroWorkMin,
      pomodoroBreakMin: f.pomodoroBreakMin,
      completedCycles: f.completedCycles,
      startedAt: f.startedAt.toISOString(),
      pausedAt: f.pausedAt?.toISOString() ?? null,
      pausedSeconds: f.pausedSeconds,
      endedAt: f.endedAt?.toISOString() ?? null,
      durationSeconds: f.durationSeconds,
      localDate: f.localDate.toISOString().split("T")[0],
      updatedAt: f.updatedAt.toISOString(),
    })),

    focusSettings: focusSettingsRow
      ? [
          {
            id: focusSettingsRow.id,
            userId: focusSettingsRow.userId,
            defaultMode: focusSettingsRow.defaultMode,
            pomodoroWorkMin: focusSettingsRow.pomodoroWorkMin,
            shortBreakMin: focusSettingsRow.shortBreakMin,
            longBreakMin: focusSettingsRow.longBreakMin,
            cyclesBeforeLongBreak: focusSettingsRow.cyclesBeforeLongBreak,
            dailyGoalMinutes: focusSettingsRow.dailyGoalMinutes,
            autoStartBreaks: focusSettingsRow.autoStartBreaks,
            soundEnabled: focusSettingsRow.soundEnabled,
            updatedAt: focusSettingsRow.updatedAt.toISOString(),
          },
        ]
      : [],

    dailyBriefs: dailyBriefs.map((b) => ({
      id: b.id,
      userId: b.userId,
      kind: b.kind,
      forDate: b.forDate.toISOString().split("T")[0],
      generatedAt: b.generatedAt.toISOString(),
      payload: b.payload,
    })),

    trips: trips.map((t) => ({
      id: t.id,
      userId: t.userId,
      kind: t.kind,
      title: t.title,
      bookingRef: t.bookingRef,
      passengers: t.passengers,
      notes: t.notes,
      status: t.status,
      updatedAt: t.updatedAt.toISOString(),
    })),

    tripSegments: tripSegments.map((s) => ({
      id: s.id,
      tripId: s.tripId,
      userId: s.userId,
      order: s.order,
      carrier: s.carrier,
      number: s.number,
      originCode: s.originCode,
      originName: s.originName,
      originCity: s.originCity,
      destCode: s.destCode,
      destName: s.destName,
      destCity: s.destCity,
      departAt: s.departAt.toISOString(),
      arriveAt: s.arriveAt.toISOString(),
      departTz: s.departTz,
      arriveTz: s.arriveTz,
      terminalDep: s.terminalDep,
      gateDep: s.gateDep,
      terminalArr: s.terminalArr,
      seat: s.seat,
      cabin: s.cabin,
      calendarEventId: s.calendarEventId,
    })),

    userPrefs: [
      {
        id: prefRow?.id ?? userId,
        userId,
        timezone,
        widgetOrder: Array.isArray(prefRow?.widgetOrder)
          ? (prefRow.widgetOrder as string[])
          : [],
        hiddenWidgets: prefRow?.hiddenWidgets ?? [],
        accentColor: prefRow?.accentColor ?? null,
        themeMode: prefRow?.themeMode ?? "light",
        briefConfig,
        domains,
        updatedAt: prefRow?.updatedAt?.toISOString() ?? serverCursor,
      },
    ],

    personProfiles: ownerProfiles
      ? [ownerProfiles.primary].map((p) => ({
          id: p.id,
          ownerUserId: p.ownerUserId,
          slot: p.slot,
          appMode: p.appMode,
          displayName: p.displayName,
          username: p.username,
          avatarUrl: p.avatarUrl,
          bio: p.bio,
          accentColor: p.accentColor,
          identityColor: p.identityColor,
          themeMode: p.themeMode,
          timezone: p.timezone,
          dailyTodoGoal: p.dailyTodoGoal,
          dailyHabitGoal: p.dailyHabitGoal,
          dailyFocusGoalMin: p.dailyFocusGoalMin,
          pomodoroWorkMin: p.pomodoroWorkMin,
          shortBreakMin: p.shortBreakMin,
          longBreakMin: p.longBreakMin,
          soundEnabled: p.soundEnabled,
          autoStartBreaks: p.autoStartBreaks,
          shareTodos: p.shareTodos,
          shareRoutines: p.shareRoutines,
          shareHabits: p.shareHabits,
          shareLiveFocus: p.shareLiveFocus,
          updatedAt: p.updatedAt.toISOString(),
        }))
      : [],

    partnerReactions: partnerReactions.map((r) => ({
      id: r.id,
      fromProfileId: r.fromProfileId,
      toProfileId: r.toProfileId,
      targetType: r.targetType,
      targetId: r.targetId,
      emoji: r.emoji,
      message: r.message,
      createdAt: r.createdAt.toISOString(),
    })),

    deleted,
    serverCursor,
    fetchedAt: serverCursor,
  };
}

async function recordTombstone(
  userId: string,
  tableName: string,
  recordId: string
): Promise<void> {
  try {
    await prisma.syncTombstone.create({
      data: { userId, tableName, recordId },
    });
  } catch {
    // Graceful fallback before sync_tombstones migration is pushed
  }
}

export async function handleSyncUpsert(
  table: ExtendedSyncTable,
  data: Record<string, unknown>,
  userId: string
): Promise<{ updatedAt: string }> {
  const now = new Date();

  switch (table) {
    case "tasks": {
      const {
        id,
        courseName: _courseName,
        courseColor: _courseColor,
        projectName: _projectName,
        projectColor: _projectColor,
        dirty: _dirty,
        _deleted: _deletedAt,
        ...taskData
      } = data;

      let domainId = (taskData.domainId as string | null) ?? null;
      if (taskData.projectId) {
        const project = await prisma.project.findFirst({
          where: { id: taskData.projectId as string, domain: ownerWhere(userId) },
          select: { domainId: true },
        });
        domainId = project?.domainId ?? null;
      }

      const completedAtUpdate =
        taskData.status === "done"
          ? { completedAt: now }
          : taskData.status === "open"
            ? { completedAt: null }
            : {};

      const ownerProfiles = await ensureProfilesForOwner(userId);
      const activeProfileId = ownerProfiles.primary.id;

      const taskUpdateData = {
        ...(typeof taskData.title === "string" && taskData.title.length > 0
          ? { title: taskData.title }
          : {}),
        notes: taskData.notes as string | null | undefined,
        dueDate:
          taskData.dueDate === null
            ? null
            : taskData.dueDate
              ? new Date(taskData.dueDate as string)
              : undefined,
        scheduledStart: taskData.scheduledStart as string | null | undefined,
        scheduledEnd: taskData.scheduledEnd as string | null | undefined,
        priority: taskData.priority as number | undefined,
        status: taskData.status as "open" | "done" | undefined,
        courseId: (taskData.courseId as string) ?? undefined,
        projectId: (taskData.projectId as string) ?? undefined,
        domainId,
        starred: taskData.starred as boolean | undefined,
        estimatedDuration: taskData.estimatedDuration as number | undefined,
        sortPriority: taskData.sortPriority as number | undefined,
        ...(taskData.shareWithPartner !== undefined
          ? {
              shareWithPartner: taskData.shareWithPartner as boolean,
              profileId: (taskData.profileId as string | undefined) ?? activeProfileId,
            }
          : {}),
        ...completedAtUpdate,
      };

      if (typeof taskData.title !== "string" || taskData.title.length === 0) {
        const existing = await prisma.task.findFirst({
          where: { id: id as string, ...ownerWhere(userId) },
          select: { id: true },
        });
        if (!existing) {
          return { updatedAt: now.toISOString() };
        }
        const updated = await prisma.task.update({
          where: { id: id as string },
          data: taskUpdateData,
        });
        return { updatedAt: updated.updatedAt.toISOString() };
      }

      const task = await prisma.task.upsert({
        where: { id: id as string },
        create: {
          id: id as string,
          userId,
          profileId: (taskData.profileId as string | undefined) ?? activeProfileId,
          shareWithPartner:
            (taskData.shareWithPartner as boolean | undefined) ??
            ownerProfiles.primary.shareTodos,
          scheduledStart: (taskData.scheduledStart as string | null | undefined) ?? null,
          scheduledEnd: (taskData.scheduledEnd as string | null | undefined) ?? null,
          title: taskData.title,
          notes: taskData.notes as string | undefined,
          dueDate: taskData.dueDate ? new Date(taskData.dueDate as string) : null,
          priority: (taskData.priority as number) ?? 2,
          status: (taskData.status as "open" | "done") ?? "open",
          courseId: (taskData.courseId as string) || null,
          projectId: (taskData.projectId as string) || null,
          domainId,
          starred: (taskData.starred as boolean) ?? false,
          estimatedDuration: taskData.estimatedDuration as number | undefined,
          sortPriority: taskData.sortPriority as number | undefined,
          ...completedAtUpdate,
        },
        update: taskUpdateData,
      });

      return { updatedAt: task.updatedAt.toISOString() };
    }

    case "courses": {
      const { id, dirty: _dirtyC, _deleted: _deletedC, ...courseData } = data;
      const existingCourse = await prisma.course.findUnique({
        where: { id: id as string },
        select: { id: true, semester: { select: { userId: true } } },
      });
      if (existingCourse) {
        if (existingCourse.semester.userId && existingCourse.semester.userId !== userId) {
          throw new UnauthorizedError("Course not found or unauthorized");
        }
      } else {
        const ownedSemester = await prisma.semester.findFirst({
          where: { id: courseData.semesterId as string, ...ownerWhere(userId) },
          select: { id: true },
        });
        if (!ownedSemester) {
          throw new UnauthorizedError("Semester not found or unauthorized");
        }
      }

      const course = await prisma.course.upsert({
        where: { id: id as string },
        create: {
          id: id as string,
          semesterId: courseData.semesterId as string,
          name: courseData.name as string,
          code: courseData.code as string | undefined,
          credits: courseData.credits as number,
          instructor: courseData.instructor as string | undefined,
          color: courseData.color as string | undefined,
          targetGrade: courseData.targetGrade as string | undefined,
          attendanceMode: (courseData.attendanceMode as "auto" | "manual") ?? "auto",
          manualPresent: courseData.manualPresent as number | undefined,
          manualTotalClasses: courseData.manualTotalClasses as number | undefined,
        },
        update: {
          name: courseData.name as string | undefined,
          code: courseData.code as string | undefined,
          credits: courseData.credits as number | undefined,
          instructor: courseData.instructor as string | undefined,
          color: courseData.color as string | undefined,
          targetGrade: courseData.targetGrade as string | undefined,
          attendanceMode: courseData.attendanceMode as "auto" | "manual" | undefined,
          manualPresent: courseData.manualPresent as number | undefined,
          manualTotalClasses: courseData.manualTotalClasses as number | undefined,
        },
      });

      const hasAttendanceRow = await prisma.assessment.findFirst({
        where: { courseId: course.id, componentType: "attendance" },
        select: { id: true },
      });
      if (!hasAttendanceRow) {
        await prisma.assessment.create({
          data: {
            courseId: course.id,
            componentType: "attendance",
            maxMarks: 5,
            obtainedMarks: null,
          },
        });
      }

      return { updatedAt: course.updatedAt.toISOString() };
    }

    case "notes": {
      const {
        id,
        courseName: _cn,
        courseColor: _cc,
        folderName: _fn,
        folderType: _ft,
        folderColor: _fc,
        dirty: _dirtyN,
        _deleted: _deletedN,
        ...noteData
      } = data;
      const note = await prisma.note.upsert({
        where: { id: id as string },
        create: {
          id: id as string,
          userId,
          title: noteData.title as string | undefined,
          content: noteData.content as string,
          sourceType: (noteData.sourceType as "typed" | "ocr_photo" | "voice") ?? "typed",
          sourceLink: noteData.sourceLink as string | undefined,
          tags: (noteData.tags as string[]) ?? [],
          courseId: (noteData.courseId as string) || null,
          taskId: (noteData.taskId as string) || null,
          projectId: (noteData.projectId as string) || null,
          isDocumentLibraryEntry: (noteData.isDocumentLibraryEntry as boolean) ?? false,
          folderId: (noteData.folderId as string) || null,
          documentType: noteData.documentType as never,
          s3Key: noteData.s3Key as string | undefined,
          s3Url: noteData.s3Url as string | undefined,
          fileSize: noteData.fileSize as number | undefined,
          fileName: noteData.fileName as string | undefined,
          mimeType: noteData.mimeType as string | undefined,
          pageCount: noteData.pageCount as number | undefined,
          thumbnailUrl: noteData.thumbnailUrl as string | undefined,
          originalUrl: noteData.originalUrl as string | undefined,
          embedHtml: noteData.embedHtml as string | undefined,
          extractedText: noteData.extractedText as string | undefined,
          isPinned: (noteData.isPinned as boolean) ?? false,
          isFavorite: (noteData.isFavorite as boolean) ?? false,
        },
        update: {
          title: noteData.title as string | undefined,
          content: noteData.content as string | undefined,
          sourceType: noteData.sourceType as never,
          sourceLink: noteData.sourceLink as string | undefined,
          tags: noteData.tags as string[] | undefined,
          courseId: (noteData.courseId as string) ?? undefined,
          taskId: (noteData.taskId as string) ?? undefined,
          projectId: (noteData.projectId as string) ?? undefined,
          isDocumentLibraryEntry: noteData.isDocumentLibraryEntry as boolean | undefined,
          folderId: (noteData.folderId as string) ?? undefined,
          documentType: noteData.documentType as never,
          s3Key: noteData.s3Key as string | undefined,
          s3Url: noteData.s3Url as string | undefined,
          fileSize: noteData.fileSize as number | undefined,
          fileName: noteData.fileName as string | undefined,
          mimeType: noteData.mimeType as string | undefined,
          pageCount: noteData.pageCount as number | undefined,
          thumbnailUrl: noteData.thumbnailUrl as string | undefined,
          originalUrl: noteData.originalUrl as string | undefined,
          embedHtml: noteData.embedHtml as string | undefined,
          extractedText: noteData.extractedText as string | undefined,
          isPinned: noteData.isPinned as boolean | undefined,
          isFavorite: noteData.isFavorite as boolean | undefined,
        },
      });

      return { updatedAt: note.updatedAt.toISOString() };
    }

    case "routines": {
      const { id, dirty: _dirtyR, _deleted: _deletedR, ...routineData } = data;
      const ownerProfiles = await ensureProfilesForOwner(userId);
      const activeProfileId = ownerProfiles.primary.id;

      const routine = await prisma.routine.upsert({
        where: { id: id as string },
        create: {
          id: id as string,
          userId,
          profileId: (routineData.profileId as string | undefined) ?? activeProfileId,
          kind: (routineData.kind as "daily_task" | "habit" | undefined) ?? "daily_task",
          icon: (routineData.icon as string | null | undefined) ?? null,
          color: (routineData.color as string | null | undefined) ?? null,
          targetValue: (routineData.targetValue as number | null | undefined) ?? null,
          unit: (routineData.unit as string | null | undefined) ?? null,
          shareWithPartner: (routineData.shareWithPartner as boolean | undefined) ?? true,
          name: routineData.name as string,
          timeOfDay: (routineData.timeOfDay as never) ?? "morning",
          specificTime: routineData.specificTime as string | undefined,
          streakGoal: routineData.streakGoal as number | undefined,
          activeDays: (routineData.activeDays as never[]) ?? [],
          energyImpact: "neutral",
          category: routineData.category as string | undefined,
          flowTrigger: routineData.flowTrigger as string | undefined,
        },
        update: {
          ...(typeof routineData.name === "string" && routineData.name.length > 0
            ? { name: routineData.name }
            : {}),
          kind: routineData.kind as "daily_task" | "habit" | undefined,
          icon: routineData.icon as string | null | undefined,
          color: routineData.color as string | null | undefined,
          targetValue: routineData.targetValue as number | null | undefined,
          unit: routineData.unit as string | null | undefined,
          shareWithPartner: routineData.shareWithPartner as boolean | undefined,
          timeOfDay: routineData.timeOfDay as never,
          specificTime: routineData.specificTime as string | undefined,
          streakGoal: routineData.streakGoal as number | undefined,
          activeDays: routineData.activeDays as never,
          category: routineData.category as string | undefined,
          flowTrigger: routineData.flowTrigger as string | undefined,
        },
      });

      return { updatedAt: routine.updatedAt.toISOString() };
    }

    case "events": {
      const { id, dirty: _dirtyE, _deleted: _deletedE, ...eventData } = data;
      const existing = await prisma.event.findUnique({
        where: { id: id as string },
        select: { id: true, userId: true },
      });
      if (existing && existing.userId && existing.userId !== userId) {
        throw new UnauthorizedError();
      }

      const endTimeVal = eventData.endTime ? new Date(eventData.endTime as string) : null;
      const recurrenceEndVal = eventData.recurrenceEnd
        ? new Date(eventData.recurrenceEnd as string)
        : null;

      const event = await prisma.event.upsert({
        where: { id: id as string },
        create: {
          id: id as string,
          userId,
          title: eventData.title as string,
          dateTime: new Date(eventData.dateTime as string),
          endTime: endTimeVal,
          location: (eventData.location as string | null) ?? null,
          notes: (eventData.notes as string | null) ?? null,
          eventType:
            (eventData.eventType as "general" | "birthday" | "class" | "assessment") ??
            "general",
          recurrenceRule: (eventData.recurrenceRule as string | null) ?? null,
          recurrenceEnd: recurrenceEndVal,
          parentEventId: (eventData.parentEventId as string | null) ?? null,
        },
        update: {
          title: eventData.title as string,
          dateTime: new Date(eventData.dateTime as string),
          endTime: endTimeVal,
          location: (eventData.location as string | null) ?? null,
          notes: (eventData.notes as string | null) ?? null,
          eventType: (eventData.eventType as EventType | undefined) ?? undefined,
          recurrenceRule: (eventData.recurrenceRule as string | null) ?? null,
          recurrenceEnd: recurrenceEndVal,
        },
      });

      return { updatedAt: event.updatedAt.toISOString() };
    }

    case "routineCompletions": {
      const routineId = data.routineId as string;
      const dateStr = String(data.date).split("T")[0];
      const dateObj = new Date(`${dateStr}T00:00:00.000Z`);
      const owned = await prisma.routine.findFirst({
        where: { id: routineId, ...ownerWhere(userId) },
        select: { id: true },
      });
      if (!owned) throw new UnauthorizedError();

      const completedAt = data.completedAt
        ? new Date(data.completedAt as string)
        : now;
      const value = typeof data.value === "number" ? data.value : 1;
      await prisma.routineCompletion.upsert({
        where: { routineId_date: { routineId, date: dateObj } },
        create: { routineId, date: dateObj, value, completedAt },
        update: { value, completedAt },
      });
      return { updatedAt: completedAt.toISOString() };
    }

    case "attendance": {
      const courseId = data.courseId as string;
      const classScheduleId = (data.classScheduleId as string | null) ?? null;
      const dateStr = String(data.date).split("T")[0];
      const dateObj = new Date(`${dateStr}T00:00:00.000Z`);
      const statusRaw = String(data.status ?? "present");
      const status: AttendanceStatus =
        statusRaw === "unmarked" ? "not_marked" : (statusRaw as AttendanceStatus);

      const course = await prisma.course.findFirst({
        where: { id: courseId, semester: ownerWhere(userId) },
        select: { id: true },
      });
      if (!course) throw new UnauthorizedError();

      if (classScheduleId) {
        await prisma.attendanceRecord.upsert({
          where: { classScheduleId_date: { classScheduleId, date: dateObj } },
          create: { courseId, classScheduleId, date: dateObj, status },
          update: { status, courseId },
        });
      } else {
        const existing = await prisma.attendanceRecord.findFirst({
          where: { courseId, classScheduleId: null, date: dateObj },
          select: { id: true },
        });
        if (existing) {
          await prisma.attendanceRecord.update({
            where: { id: existing.id },
            data: { status },
          });
        } else {
          await prisma.attendanceRecord.create({
            data: { courseId, date: dateObj, status },
          });
        }
      }
      return { updatedAt: now.toISOString() };
    }

    default:
      throw new Error(`Unknown table: ${table}`);
  }
}

export async function handleSyncDelete(
  table: ExtendedSyncTable,
  id: string,
  userId: string,
  payload?: Record<string, unknown>
): Promise<void> {
  switch (table) {
    case "tasks":
      await prisma.task.deleteMany({
        where: { id, ...ownerWhere(userId) },
      });
      await recordTombstone(userId, "tasks", id);
      break;
    case "courses":
      await prisma.course.deleteMany({
        where: { id, semester: ownerWhere(userId) },
      });
      await recordTombstone(userId, "courses", id);
      break;
    case "notes": {
      const note = await prisma.note.findFirst({
        where: { id, ...ownerWhere(userId) },
        select: { s3Key: true, noteAttachments: { select: { s3Key: true } } },
      });
      if (!note) break;
      if (note.s3Key) {
        try {
          const { deleteFile } = await import("@/lib/s3/actions");
          await deleteFile(note.s3Key);
        } catch {}
      }
      for (const att of note.noteAttachments ?? []) {
        if (att.s3Key) {
          try {
            const { deleteFile } = await import("@/lib/s3/actions");
            await deleteFile(att.s3Key);
          } catch {}
        }
      }
      await prisma.noteAnnotation.deleteMany({ where: { noteId: id } });
      await prisma.noteAttachment.deleteMany({ where: { noteId: id } });
      await prisma.note.delete({ where: { id } });
      await recordTombstone(userId, "notes", id);
      break;
    }
    case "routines":
      await prisma.routine.deleteMany({
        where: { id, ...ownerWhere(userId) },
      });
      await recordTombstone(userId, "routines", id);
      break;
    case "events":
      await prisma.event.deleteMany({
        where: { id, ...ownerWhere(userId) },
      });
      await recordTombstone(userId, "events", id);
      break;
    case "routineCompletions": {
      const routineId = payload?.routineId as string | undefined;
      const dateStr = payload?.date ? String(payload.date).split("T")[0] : undefined;
      if (routineId && dateStr) {
        await prisma.routineCompletion.deleteMany({
          where: {
            routineId,
            date: new Date(`${dateStr}T00:00:00.000Z`),
            routine: ownerWhere(userId),
          },
        });
      } else {
        await prisma.routineCompletion.deleteMany({
          where: { id, routine: ownerWhere(userId) },
        });
      }
      await recordTombstone(userId, "routineCompletions", id);
      break;
    }
    case "attendance":
      await prisma.attendanceRecord.deleteMany({
        where: { id, course: { semester: ownerWhere(userId) } },
      });
      await recordTombstone(userId, "attendance", id);
      break;
    default:
      throw new Error(`Unknown table: ${table}`);
  }

  if (table === "tasks" || table === "routines") {
    invalidateActivityStreakCache(userId);
  }
}
