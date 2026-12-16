import { describe, it, expect, vi, beforeEach } from "vitest";
import { memCache } from "@/lib/mem-cache";

vi.mock("@/lib/auth", () => ({
  getCurrentUserId: vi.fn(async () => "user-streak-1"),
}));

vi.mock("@/lib/clock", () => ({
  getNow: vi.fn(() => new Date("2026-12-09T12:00:00.000Z")),
}));

vi.mock("@/lib/timezone-server", () => ({
  getUserTimezone: vi.fn(async () => "Asia/Kathmandu"),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    routineCompletion: { findMany: vi.fn() },
    task: { findMany: vi.fn() },
    dsaAttempt: { findMany: vi.fn() },
    dsaSession: { findMany: vi.fn() },
    dsaContest: { findMany: vi.fn() },
    focusSession: { findMany: vi.fn() },
  },
}));

import { prisma } from "@/lib/prisma";
import {
  aggregateActivityStreak,
  computeActivityStreak,
  invalidateActivityStreakCache,
} from "../streaks";

describe("aggregateActivityStreak", () => {
  it("merges routines, tasks, DSA attempts/sessions/contests, and focus sessions into map and breakdown", () => {
    const result = aggregateActivityStreak({
      todayStr: "2026-12-09",
      sinceStr: "2026-12-01",
      timezone: "Asia/Kathmandu",
      routineCompletionDates: [
        new Date("2026-12-09T00:00:00.000Z"),
        new Date("2026-12-08T00:00:00.000Z"),
      ],
      completedTaskTimestamps: [
        // 2026-12-08 19:00 UTC is 2026-12-09 00:45 in Asia/Kathmandu (+05:45)
        new Date("2026-12-08T19:00:00.000Z"),
      ],
      dsaAttemptDates: [
        new Date("2026-12-09T00:00:00.000Z"),
        new Date("2026-12-09T00:00:00.000Z"),
      ],
      dsaSessions: [
        // Auto-created shell alongside attempts on Dec 9 -> must NOT double-count
        {
          date: new Date("2026-12-09T00:00:00.000Z"),
          durationMin: 60,
          observations: "Solved two medium problems",
          attemptsCount: 2,
        },
        // Standalone lecture-only log on Dec 7 -> SHOULD count as 1 DSA activity
        {
          date: new Date("2026-12-07T00:00:00.000Z"),
          durationMin: 45,
          observations: null,
          attemptsCount: 0,
        },
        // Empty shell with no duration/observations on Dec 6 -> ignored
        {
          date: new Date("2026-12-06T00:00:00.000Z"),
          durationMin: null,
          observations: "   ",
          attemptsCount: 0,
        },
      ],
      dsaContestDates: [new Date("2026-12-07T00:00:00.000Z")],
      completedFocusDates: [new Date("2026-12-09T00:00:00.000Z")],
    });

    expect(result.activityMap).toEqual({
      "2026-12-09": 5,
      "2026-12-08": 1,
      "2026-12-07": 2,
    });
    expect(result.activityBreakdown).toEqual({
      "2026-12-09": { routines: 1, tasks: 1, dsa: 2, focus: 1 },
      "2026-12-08": { routines: 1, tasks: 0, dsa: 0, focus: 0 },
      "2026-12-07": { routines: 0, tasks: 0, dsa: 2, focus: 0 },
    });
    expect(result.currentStreak).toBe(3);
  });

  it("keeps streak alive from yesterday when today has no activity yet", () => {
    const result = aggregateActivityStreak({
      todayStr: "2026-12-09",
      sinceStr: "2026-12-01",
      timezone: "Asia/Kathmandu",
      routineCompletionDates: [],
      completedTaskTimestamps: [],
      dsaAttemptDates: [
        new Date("2026-12-08T00:00:00.000Z"),
        new Date("2026-12-07T00:00:00.000Z"),
      ],
      dsaSessions: [],
      dsaContestDates: [],
      completedFocusDates: [],
    });

    expect(result.currentStreak).toBe(2);
  });

  it("ignores dates outside the requested window", () => {
    const result = aggregateActivityStreak({
      todayStr: "2026-12-09",
      sinceStr: "2026-12-08",
      timezone: "Asia/Kathmandu",
      routineCompletionDates: [new Date("2026-12-01T00:00:00.000Z")],
      completedTaskTimestamps: [],
      dsaAttemptDates: [new Date("2026-12-10T00:00:00.000Z")],
      dsaSessions: [],
      dsaContestDates: [],
      completedFocusDates: [],
    });

    expect(result.activityMap).toEqual({});
    expect(result.currentStreak).toBe(0);
  });
});

describe("computeActivityStreak", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    memCache.invalidateAll();
  });

  it("queries all activity tables scoped to the user and supports cache invalidation", async () => {
    vi.mocked(prisma.routineCompletion.findMany).mockResolvedValue([]);
    vi.mocked(prisma.task.findMany).mockResolvedValue([]);
    vi.mocked(prisma.dsaAttempt.findMany).mockResolvedValue([
      { attemptDate: new Date("2026-12-09T00:00:00.000Z") } as never,
    ]);
    vi.mocked(prisma.dsaSession.findMany).mockResolvedValue([]);
    vi.mocked(prisma.dsaContest.findMany).mockResolvedValue([]);
    vi.mocked(prisma.focusSession.findMany).mockResolvedValue([
      { localDate: new Date("2026-12-09T00:00:00.000Z") } as never,
    ]);

    const first = await computeActivityStreak(30, "user-streak-1");
    expect(first.activityMap["2026-12-09"]).toBe(2);
    expect(first.activityBreakdown["2026-12-09"]).toEqual({
      routines: 0,
      tasks: 0,
      dsa: 1,
      focus: 1,
    });
    expect(first.currentStreak).toBe(1);
    expect(prisma.dsaAttempt.findMany).toHaveBeenCalledTimes(1);

    // Cached on second call
    await computeActivityStreak(30, "user-streak-1");
    expect(prisma.dsaAttempt.findMany).toHaveBeenCalledTimes(1);

    // Invalidating user cache triggers fresh query
    invalidateActivityStreakCache("user-streak-1");
    await computeActivityStreak(30, "user-streak-1");
    expect(prisma.dsaAttempt.findMany).toHaveBeenCalledTimes(2);
  });
});
