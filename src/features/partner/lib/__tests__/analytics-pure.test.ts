import { describe, expect, it } from "vitest";
import {
  buildCompletionsLookup,
  computePartnerHeatmaps,
  computePersonDailySummary,
  computeRoutineDetailStats,
  computeRoutineStreakAndWeekDots,
} from "../analytics-pure";
import {
  embedRoutineIdInNotes,
  extractRoutineIdFromNotes,
  stripRoutineMarkerFromNotes,
} from "../routine-focus";
import type {
  PartnerFocusSessionItem,
  PartnerRoutineCompletionItem,
  PartnerRoutineItem,
  PartnerTaskItem,
} from "../../types";

describe("Partner pure analytics & GitHub heatmap math", () => {
  it("computes routine streak, 7-day dots, and countable habit progress", () => {
    const habit: PartnerRoutineItem = {
      id: "h-1",
      userId: "u-1",
      profileId: "p-partner",
      ownerSlot: "partner",
      name: "Drink water",
      kind: "habit",
      timeOfDay: "anytime",
      specificTime: null,
      streakGoal: 30,
      activeDays: ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"],
      icon: "💧",
      color: "#3B82F6",
      targetValue: 8,
      unit: "glasses",
      shareWithPartner: true,
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-16T00:00:00.000Z",
    };

    const completions: PartnerRoutineCompletionItem[] = [
      { id: "c1", routineId: "h-1", date: "2026-12-14", value: 8, completedAt: "2026-12-14T20:00:00.000Z" },
      { id: "c2", routineId: "h-1", date: "2026-12-15", value: 8, completedAt: "2026-12-15T20:00:00.000Z" },
      { id: "c3", routineId: "h-1", date: "2026-12-16", value: 5, completedAt: "2026-12-16T10:00:00.000Z" },
    ];

    const lookup = buildCompletionsLookup(completions);
    const res = computeRoutineStreakAndWeekDots(
      habit,
      lookup.get("h-1") ?? new Map(),
      "2026-12-16"
    );

    expect(res.completedToday).toBe(false); // 5 < 8
    expect(res.todayValue).toBe(5);
    expect(res.currentStreak).toBe(2); // 14th + 15th
    expect(res.weekDots).toHaveLength(7);
    expect(res.weekDots[5].done).toBe(true); // 15th
    expect(res.weekDots[6].done).toBe(false); // 16th
  });

  it("computes Done vs Left daily summary across To-Dos, Routines, Habits, and Focus", () => {
    const tasks: PartnerTaskItem[] = [
      {
        id: "t-1",
        userId: "u-1",
        profileId: "p-1",
        ownerSlot: "primary",
        title: "Write specs",
        notes: null,
        dueDate: "2026-12-16T12:00:00.000Z",
        scheduledStart: "09:00",
        scheduledEnd: "10:00",
        priority: 1,
        status: "done",
        completedAt: "2026-12-16T09:45:00.000Z",
        estimatedDuration: 45,
        shareWithPartner: true,
        focusedMinutes: 45,
        createdAt: "2026-12-16T08:00:00.000Z",
        updatedAt: "2026-12-16T09:45:00.000Z",
      },
      {
        id: "t-2",
        userId: "u-1",
        profileId: "p-1",
        ownerSlot: "primary",
        title: "Grocery run",
        notes: null,
        dueDate: "2026-12-16T12:00:00.000Z",
        scheduledStart: null,
        scheduledEnd: null,
        priority: 2,
        status: "open",
        completedAt: null,
        estimatedDuration: 30,
        shareWithPartner: true,
        focusedMinutes: 0,
        createdAt: "2026-12-16T08:00:00.000Z",
        updatedAt: "2026-12-16T08:00:00.000Z",
      },
    ];

    const routines: PartnerRoutineItem[] = [
      {
        id: "r-1",
        userId: "u-1",
        profileId: "p-1",
        ownerSlot: "primary",
        name: "Make bed",
        kind: "daily_task",
        timeOfDay: "morning",
        specificTime: "07:30",
        streakGoal: null,
        activeDays: ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"],
        icon: null,
        color: null,
        targetValue: null,
        unit: null,
        shareWithPartner: true,
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
      },
      {
        id: "h-1",
        userId: "u-1",
        profileId: "p-1",
        ownerSlot: "primary",
        name: "Read 20 pages",
        kind: "habit",
        timeOfDay: "evening",
        specificTime: null,
        streakGoal: 14,
        activeDays: ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"],
        icon: "📖",
        color: "#7C6CF0",
        targetValue: 1,
        unit: null,
        shareWithPartner: true,
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
      },
    ];

    const completions: PartnerRoutineCompletionItem[] = [
      { id: "rc-1", routineId: "r-1", date: "2026-12-16", value: 1, completedAt: "2026-12-16T07:35:00.000Z" },
    ];

    const focusSessions: PartnerFocusSessionItem[] = [
      {
        id: "fs-1",
        userId: "u-1",
        profileId: "p-1",
        ownerSlot: "primary",
        mode: "pomodoro",
        targetType: "task",
        status: "completed",
        title: "Write specs",
        notes: null,
        focusRating: 5,
        taskId: "t-1",
        routineId: null,
        plannedMinutes: 25,
        pomodoroWorkMin: 25,
        pomodoroBreakMin: 5,
        completedCycles: 1,
        startedAt: "2026-12-16T09:00:00.000Z",
        pausedAt: null,
        pausedSeconds: 0,
        endedAt: "2026-12-16T09:25:00.000Z",
        durationSeconds: 1500,
        localDate: "2026-12-16",
        shareWithPartner: true,
        updatedAt: "2026-12-16T09:25:00.000Z",
      },
    ];

    const summary = computePersonDailySummary({
      dateStr: "2026-12-16",
      timezone: "UTC",
      tasks,
      routines,
      completionsByRoutine: buildCompletionsLookup(completions),
      focusSessions,
    });

    expect(summary.todosDone).toBe(1);
    expect(summary.todosLeft).toBe(1);
    expect(summary.routinesDone).toBe(1);
    expect(summary.routinesLeft).toBe(0);
    expect(summary.habitsDone).toBe(0);
    expect(summary.habitsLeft).toBe(1);
    expect(summary.focusMinutes).toBe(25);
    expect(summary.totalDone).toBe(2);
    expect(summary.totalLeft).toBe(2);
  });

  it("computes side-by-side heatmaps, combined duo synergy, and duo streak", () => {
    const myTasks: PartnerTaskItem[] = [
      {
        id: "mt-1",
        userId: "u-1",
        profileId: "p-1",
        ownerSlot: "primary",
        title: "Task A",
        notes: null,
        dueDate: null,
        scheduledStart: null,
        scheduledEnd: null,
        priority: 2,
        status: "done",
        completedAt: "2026-12-15T12:00:00.000Z",
        estimatedDuration: null,
        shareWithPartner: true,
        focusedMinutes: 0,
        createdAt: "2026-12-15T10:00:00.000Z",
        updatedAt: "2026-12-15T12:00:00.000Z",
      },
      {
        id: "mt-2",
        userId: "u-1",
        profileId: "p-1",
        ownerSlot: "primary",
        title: "Task B",
        notes: null,
        dueDate: null,
        scheduledStart: null,
        scheduledEnd: null,
        priority: 2,
        status: "done",
        completedAt: "2026-12-16T12:00:00.000Z",
        estimatedDuration: null,
        shareWithPartner: true,
        focusedMinutes: 0,
        createdAt: "2026-12-16T10:00:00.000Z",
        updatedAt: "2026-12-16T12:00:00.000Z",
      },
    ];

    const partnerTasks: PartnerTaskItem[] = [
      {
        id: "pt-1",
        userId: "u-1",
        profileId: "p-2",
        ownerSlot: "partner",
        title: "Task C",
        notes: null,
        dueDate: null,
        scheduledStart: null,
        scheduledEnd: null,
        priority: 2,
        status: "done",
        completedAt: "2026-12-15T15:00:00.000Z",
        estimatedDuration: null,
        shareWithPartner: true,
        focusedMinutes: 0,
        createdAt: "2026-12-15T10:00:00.000Z",
        updatedAt: "2026-12-15T15:00:00.000Z",
      },
      {
        id: "pt-2",
        userId: "u-1",
        profileId: "p-2",
        ownerSlot: "partner",
        title: "Task D",
        notes: null,
        dueDate: null,
        scheduledStart: null,
        scheduledEnd: null,
        priority: 2,
        status: "done",
        completedAt: "2026-12-16T15:00:00.000Z",
        estimatedDuration: null,
        shareWithPartner: true,
        focusedMinutes: 0,
        createdAt: "2026-12-16T10:00:00.000Z",
        updatedAt: "2026-12-16T15:00:00.000Z",
      },
    ];

    const heatmaps = computePartnerHeatmaps({
      todayStr: "2026-12-16",
      windowDays: 14,
      myTimezone: "UTC",
      partnerTimezone: "UTC",
      category: "todos",
      myTasks,
      partnerTasks,
      myRoutines: [],
      partnerRoutines: [],
      completions: [],
      myFocusSessions: [],
      partnerFocusSessions: [],
    });

    expect(heatmaps.mine.currentStreak).toBe(2);
    expect(heatmaps.partner.currentStreak).toBe(2);
    expect(heatmaps.duoStreak).toBe(2);
    expect(heatmaps.daysTogether).toBe(2);
    expect(heatmaps.duoMap["2026-12-16"]).toBeGreaterThanOrEqual(2);
  });

  it("embeds and extracts routine markers cleanly and computes routine detail stats", () => {
    const raw = embedRoutineIdInNotes("Great morning session", "routine-abc-123");
    expect(extractRoutineIdFromNotes(raw)).toBe("routine-abc-123");
    expect(stripRoutineMarkerFromNotes(raw)).toBe("Great morning session");

    const routine = {
      id: "routine-abc-123",
      name: "Morning Meditation",
      activeDays: ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"],
      targetValue: 1,
      ownerSlot: "primary" as const,
    };
    const compMap = new Map<string, number>([
      ["2026-12-16", 1],
      ["2026-12-15", 1],
    ]);
    const sessions: PartnerFocusSessionItem[] = [
      {
        id: "fs-r1",
        userId: "u-1",
        profileId: "p-1",
        ownerSlot: "primary",
        mode: "pomodoro",
        targetType: "general",
        status: "completed",
        title: "Morning Meditation",
        notes: null,
        focusRating: 5,
        taskId: null,
        routineId: "routine-abc-123",
        plannedMinutes: 20,
        pomodoroWorkMin: 20,
        pomodoroBreakMin: 5,
        completedCycles: 1,
        startedAt: "2026-12-16T07:00:00.000Z",
        pausedAt: null,
        pausedSeconds: 0,
        endedAt: "2026-12-16T07:20:00.000Z",
        durationSeconds: 1200,
        localDate: "2026-12-16",
        shareWithPartner: true,
        updatedAt: "2026-12-16T07:20:00.000Z",
      },
    ];

    const detail = computeRoutineDetailStats(routine, compMap, sessions, "2026-12-16");
    expect(detail.currentStreak).toBe(2);
    expect(detail.longestStreak).toBe(2);
    expect(detail.totalCompletions).toBe(2);
    expect(detail.totalFocusMinutes).toBe(20);
    expect(detail.linkedFocusSessions).toHaveLength(1);
    expect(detail.history90Days).toHaveLength(90);
  });

  it("keeps mine and partner heatmaps strictly isolated across all categories", () => {
    const partnerTask: PartnerTaskItem = {
      id: "pt-iso-1",
      userId: "u-partner",
      profileId: "p-partner",
      ownerSlot: "partner",
      title: "Partner solo task",
      notes: null,
      dueDate: null,
      scheduledStart: null,
      scheduledEnd: null,
      priority: 1,
      status: "done",
      completedAt: "2026-12-16T12:00:00.000Z",
      estimatedDuration: null,
      shareWithPartner: true,
      focusedMinutes: 0,
      createdAt: "2026-12-16T10:00:00.000Z",
      updatedAt: "2026-12-16T12:00:00.000Z",
    };

    const partnerRoutine: PartnerRoutineItem = {
      id: "pr-iso-1",
      userId: "u-partner",
      profileId: "p-partner",
      ownerSlot: "partner",
      name: "Partner morning walk",
      kind: "habit",
      timeOfDay: "morning",
      specificTime: null,
      streakGoal: 30,
      activeDays: ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"],
      icon: null,
      color: null,
      targetValue: 1,
      unit: null,
      shareWithPartner: true,
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-16T00:00:00.000Z",
    };

    const partnerFocus: PartnerFocusSessionItem = {
      id: "pfs-iso-1",
      userId: "u-partner",
      profileId: "p-partner",
      ownerSlot: "partner",
      mode: "pomodoro",
      targetType: "general",
      status: "completed",
      title: "Partner focus",
      notes: null,
      focusRating: null,
      taskId: null,
      routineId: null,
      plannedMinutes: 25,
      pomodoroWorkMin: 25,
      pomodoroBreakMin: 5,
      completedCycles: 1,
      startedAt: "2026-12-16T09:00:00.000Z",
      pausedAt: null,
      pausedSeconds: 0,
      endedAt: "2026-12-16T09:25:00.000Z",
      durationSeconds: 1500,
      localDate: "2026-12-16",
      shareWithPartner: true,
      updatedAt: "2026-12-16T09:25:00.000Z",
    };

    const heatmaps = computePartnerHeatmaps({
      todayStr: "2026-12-16",
      windowDays: 7,
      myTimezone: "Asia/Kolkata",
      partnerTimezone: "Asia/Kolkata",
      category: "all",
      myTasks: [],
      partnerTasks: [partnerTask],
      myRoutines: [],
      partnerRoutines: [partnerRoutine],
      completions: [
        {
          id: "comp-iso-1",
          routineId: "pr-iso-1",
          date: "2026-12-16",
          value: 1,
          completedAt: "2026-12-16T08:00:00.000Z",
        },
      ],
      myFocusSessions: [],
      partnerFocusSessions: [partnerFocus],
    });

    expect(Object.keys(heatmaps.mine.activityMap)).toHaveLength(0);
    expect(Object.keys(heatmaps.mine.breakdown)).toHaveLength(0);
    expect(heatmaps.mine.currentStreak).toBe(0);
    expect(heatmaps.mine.longestStreak).toBe(0);
    expect(heatmaps.partner.activityMap["2026-12-16"]).toBe(3);
    expect(heatmaps.partner.breakdown["2026-12-16"]).toEqual({
      todos: 1,
      routines: 0,
      habits: 1,
      focusMinutes: 25,
      total: 3,
    });
    expect(heatmaps.partner.currentStreak).toBe(1);
    expect(heatmaps.duoStreak).toBe(0);
    expect(heatmaps.daysTogether).toBe(0);
  });

  it("ignores sub-minute focus sessions, counts tasks only by completedAt, and includes DSA activity", () => {
    const subMinuteSession: PartnerFocusSessionItem = {
      id: "fs-short",
      userId: "u-partner",
      profileId: "p-partner",
      ownerSlot: "partner",
      mode: "pomodoro",
      targetType: "general",
      status: "completed",
      title: "Accidental tap",
      notes: null,
      focusRating: null,
      taskId: null,
      routineId: null,
      plannedMinutes: 25,
      pomodoroWorkMin: 25,
      pomodoroBreakMin: 5,
      completedCycles: 0,
      startedAt: "2026-12-16T09:00:00.000Z",
      pausedAt: null,
      pausedSeconds: 0,
      endedAt: "2026-12-16T09:00:15.000Z",
      durationSeconds: 15,
      localDate: "2026-12-16",
      shareWithPartner: true,
      updatedAt: "2026-12-16T09:00:15.000Z",
    };

    const taskCompletedEarlier: PartnerTaskItem = {
      id: "t-old-done",
      userId: "u-partner",
      profileId: "p-partner",
      ownerSlot: "partner",
      title: "Due today but done 3 days ago",
      notes: null,
      dueDate: "2026-12-16T00:00:00.000Z",
      scheduledStart: null,
      scheduledEnd: null,
      priority: 2,
      status: "done",
      completedAt: "2026-12-13T10:00:00.000Z",
      estimatedDuration: null,
      shareWithPartner: true,
      focusedMinutes: 0,
      createdAt: "2026-12-12T10:00:00.000Z",
      updatedAt: "2026-12-13T10:00:00.000Z",
    };

    const summary = computePersonDailySummary({
      dateStr: "2026-12-16",
      timezone: "UTC",
      tasks: [taskCompletedEarlier],
      routines: [],
      completionsByRoutine: new Map(),
      focusSessions: [subMinuteSession],
    });
    expect(summary.todosDone).toBe(0);

    const heatmaps = computePartnerHeatmaps({
      todayStr: "2026-12-16",
      windowDays: 7,
      myTimezone: "UTC",
      partnerTimezone: "UTC",
      category: "all",
      myTasks: [],
      partnerTasks: [taskCompletedEarlier],
      myRoutines: [],
      partnerRoutines: [],
      completions: [],
      myFocusSessions: [],
      partnerFocusSessions: [subMinuteSession],
      myDsaActivity: [
        {
          id: "dsa-1",
          userId: "u-1",
          ownerSlot: "primary",
          problemTitle: "Two Sum",
          difficulty: "easy",
          classification: "solved_clean",
          timeSpentMin: 15,
          attemptDate: "2026-12-16",
          attemptedAt: "2026-12-16T10:00:00.000Z",
          isRevision: false,
        },
      ],
    });

    expect(heatmaps.partner.activityMap["2026-12-16"]).toBeUndefined();
    expect(heatmaps.partner.activityMap["2026-12-13"]).toBe(1);
    expect(heatmaps.mine.activityMap["2026-12-16"]).toBe(1);
    expect(heatmaps.mine.breakdown["2026-12-16"]?.dsa).toBe(1);
  });
});
