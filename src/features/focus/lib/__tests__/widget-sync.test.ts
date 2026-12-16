import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockPrisma, mockRevalidate } = vi.hoisted(() => ({
  mockPrisma: {
    focusSettings: { findUnique: vi.fn(), findFirst: vi.fn() },
    focusSession: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    task: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
    },
  },
  mockRevalidate: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/lib/clock", () => ({
  getNow: () => new Date("2026-12-06T12:00:00.000Z"),
}));
vi.mock("@/lib/timezone-server", () => ({
  getUserTimezone: vi.fn().mockResolvedValue("UTC"),
}));
vi.mock("next/cache", () => ({ revalidatePath: mockRevalidate }));

import {
  applyWidgetFocusMutation,
  getWidgetFocusPayload,
  resolveWidgetUserId,
} from "../widget-sync";

describe("widget-sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.focusSettings.findUnique.mockResolvedValue(null);
    mockPrisma.focusSession.findFirst.mockResolvedValue(null);
    mockPrisma.focusSession.findMany.mockResolvedValue([]);
    mockPrisma.task.findMany.mockResolvedValue([]);
    mockPrisma.task.findFirst.mockResolvedValue(null);
  });

  it("resolves userId from auth token or falls back to existing focus owner", async () => {
    await expect(resolveWidgetUserId("u-1")).resolves.toBe("u-1");
    mockPrisma.focusSettings.findFirst.mockResolvedValue({ userId: "u-first" });
    await expect(resolveWidgetUserId(null)).resolves.toBe("u-first");
  });

  it("returns active session, analytics, and ordered tasks in payload", async () => {
    mockPrisma.focusSession.findFirst.mockResolvedValue({
      id: "fs-1",
      userId: "u-1",
      clientRequestId: "req-1",
      mode: "pomodoro",
      targetType: "task",
      status: "active",
      title: "Solve DP trees",
      courseId: "c-1",
      course: { name: "Algorithms" },
      taskId: "t-linked",
      assessmentId: null,
      projectId: null,
      dsaTopicId: null,
      dsaProblemId: null,
      pausedAt: null,
      pausedSeconds: 10,
      completedCycles: 1,
      pomodoroWorkMin: 25,
      startedAt: new Date("2026-12-06T11:50:00.000Z"),
    });
    mockPrisma.task.findMany
      .mockResolvedValueOnce([
        {
          id: "t-open",
          title: "Open Task",
          status: "open",
          starred: true,
          priority: "high",
          dueDate: new Date("2026-12-07T00:00:00.000Z"),
          estimatedDuration: 45,
          course: { name: "Algorithms", code: "CS301" },
          project: null,
        },
      ])
      .mockResolvedValueOnce([]);
    mockPrisma.task.findFirst.mockResolvedValue({
      id: "t-linked",
      title: "Linked Task",
      status: "open",
      starred: false,
      priority: "medium",
      dueDate: null,
      estimatedDuration: 30,
      course: null,
      project: null,
    });

    const payload = await getWidgetFocusPayload("u-1");
    expect(payload.serverNowMs).toBe(new Date("2026-12-06T12:00:00.000Z").getTime());
    expect(payload.activeSession?.sessionId).toBe("fs-1");
    expect(payload.tasks[0]?.id).toBe("t-linked");
    expect(payload.tasks[1]?.id).toBe("t-open");
    expect(payload.todaySummary.goalMinutes).toBe(120);
  });

  it("pauses and resumes active session cleanly", async () => {
    mockPrisma.focusSession.findFirst.mockResolvedValue({
      id: "fs-1",
      userId: "u-1",
      status: "active",
      startedAt: new Date("2026-12-06T11:50:00.000Z"),
      pausedAt: null,
      pausedSeconds: 0,
    });

    const res = await applyWidgetFocusMutation("u-1", { action: "pause" });
    expect(res.ok).toBe(true);
    expect(mockPrisma.focusSession.update).toHaveBeenCalledWith({
      where: { id: "fs-1" },
      data: {
        status: "paused",
        pausedAt: new Date("2026-12-06T12:00:00.000Z"),
      },
    });
  });

  it("toggles task status between open and done", async () => {
    mockPrisma.task.findFirst.mockResolvedValue({ id: "t-1", status: "open" });

    const res = await applyWidgetFocusMutation("u-1", {
      action: "toggleTask",
      taskId: "t-1",
    });
    expect(res.ok).toBe(true);
    expect(mockPrisma.task.update).toHaveBeenCalledWith({
      where: { id: "t-1" },
      data: {
        status: "done",
        completedAt: new Date("2026-12-06T12:00:00.000Z"),
      },
    });
  });
});
