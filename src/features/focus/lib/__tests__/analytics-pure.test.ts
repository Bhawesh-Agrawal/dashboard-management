import { describe, expect, it } from "vitest";
import {
  computeFocusAnalytics,
  computeTodayFocusSummary,
  type FocusSessionRecord,
} from "../analytics-pure";

function makeSession(overrides: Partial<FocusSessionRecord> = {}): FocusSessionRecord {
  return {
    id: "f-1",
    mode: "pomodoro",
    targetType: "course",
    status: "completed",
    title: "Algorithms",
    notes: null,
    focusRating: 4,
    courseId: "c-1",
    courseName: "Algorithms",
    taskId: null,
    assessmentId: null,
    projectId: null,
    dsaTopicId: null,
    dsaProblemId: null,
    plannedMinutes: 25,
    completedCycles: 1,
    startedAt: new Date("2026-12-06T03:30:00.000Z"), // 09:15 NPT (morning)
    endedAt: new Date("2026-12-06T04:15:00.000Z"),
    durationSeconds: 45 * 60,
    localDate: "2026-12-06",
    ...overrides,
  };
}

describe("Focus analytics-pure", () => {
  it("computes today summary, streak, and top targets", () => {
    const sessions: FocusSessionRecord[] = [
      makeSession({ id: "s1", localDate: "2026-12-06", durationSeconds: 50 * 60 }),
      makeSession({
        id: "s2",
        localDate: "2026-12-06",
        targetType: "dsa",
        courseId: null,
        courseName: null,
        title: "Two Sum",
        durationSeconds: 30 * 60,
      }),
      makeSession({ id: "s3", localDate: "2026-12-05", durationSeconds: 60 * 60 }),
      makeSession({ id: "s4", localDate: "2026-12-04", durationSeconds: 40 * 60 }),
      makeSession({
        id: "s5",
        localDate: "2026-12-06",
        status: "cancelled",
        durationSeconds: 5 * 60,
      }),
    ];

    const summary = computeTodayFocusSummary(sessions, "2026-12-06", 120);
    expect(summary.todayMinutes).toBe(80);
    expect(summary.todaySessions).toBe(2);
    expect(summary.goalPercent).toBe(67);
    expect(summary.streakDays).toBe(3);
    expect(summary.pomodoroCompletionRate).toBe(67); // 2 completed / 3 finished
    expect(summary.topTargetsToday[0].label).toBe("Algorithms");
    expect(summary.topTargetsToday[0].minutes).toBe(50);
  });

  it("aggregates category breakdown, peak hours, and task estimate vs actual", () => {
    const sessions: FocusSessionRecord[] = [
      makeSession({
        id: "s1",
        targetType: "course",
        durationSeconds: 60 * 60,
        startedAt: new Date("2026-12-06T03:30:00.000Z"), // 09:15 NPT (morning)
        focusRating: 5,
      }),
      makeSession({
        id: "s2",
        targetType: "task",
        taskId: "t-1",
        courseId: "c-1",
        courseName: "Algorithms",
        title: "Implement Dijkstra",
        durationSeconds: 45 * 60,
        startedAt: new Date("2026-12-05T13:00:00.000Z"), // 18:45 NPT (evening)
        focusRating: 3,
      }),
      makeSession({
        id: "s3",
        targetType: "dsa",
        courseId: null,
        courseName: null,
        title: "DSA Practice",
        durationSeconds: 30 * 60,
        startedAt: new Date("2026-12-04T08:00:00.000Z"), // 13:45 NPT (afternoon)
        focusRating: 4,
      }),
    ];

    const report = computeFocusAnalytics({
      sessions,
      rangeDays: 7,
      todayStr: "2026-12-06",
      dailyGoalMinutes: 120,
      timezone: "Asia/Kathmandu",
      taskEstimates: [
        { id: "t-1", title: "Implement Dijkstra", estimatedDuration: 30 },
      ],
    });

    expect(report.totalMinutes).toBe(135);
    expect(report.completedSessions).toBe(3);
    expect(report.avgRating).toBe(4);
    expect(report.byTargetType.map((t) => t.targetType)).toEqual([
      "course",
      "task",
      "dsa",
    ]);
    expect(report.timeBuckets.find((b) => b.id === "morning")?.minutes).toBe(60);
    expect(report.timeBuckets.find((b) => b.id === "evening")?.minutes).toBe(45);
    expect(report.estimatedVsActual).toEqual([
      {
        taskId: "t-1",
        title: "Implement Dijkstra",
        estimatedMin: 30,
        actualMin: 45,
        deltaMin: 15,
      },
    ]);
    expect(report.heatmapDays).toHaveLength(84);
  });
});
