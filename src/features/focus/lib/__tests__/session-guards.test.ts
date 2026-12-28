import { beforeEach, describe, expect, it, vi } from "vitest";

const { findFirstMock, updateMock, invalidateStreakMock, revalidatePathMock } =
  vi.hoisted(() => ({
    findFirstMock: vi.fn(),
    updateMock: vi.fn(),
    invalidateStreakMock: vi.fn(),
    revalidatePathMock: vi.fn(),
  }));

vi.mock("@/lib/auth", () => ({
  getCurrentUserId: vi.fn().mockResolvedValue("user-1"),
}));

vi.mock("@/lib/clock", () => ({
  getNow: vi.fn(() => new Date("2026-12-28T15:00:00Z")),
}));

vi.mock("next/cache", () => ({
  revalidatePath: revalidatePathMock,
}));

vi.mock("@/features/routines/lib/streaks", () => ({
  invalidateActivityStreakCache: invalidateStreakMock,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    focusSession: {
      findFirst: findFirstMock,
      update: updateMock,
    },
  },
}));

import {
  cancelFocusSessionAction,
  completeFocusSessionAction,
  updateFocusSessionAction,
} from "../actions";

describe("focus session state guards", () => {
  beforeEach(() => {
    findFirstMock.mockReset();
    updateMock.mockReset();
    invalidateStreakMock.mockReset();
    revalidatePathMock.mockReset();
  });

  it("refuses to overwrite an already-completed session when cancel runs from a stale timer", async () => {
    findFirstMock.mockResolvedValue({ id: "sess-1", status: "completed" });

    const res = await cancelFocusSessionAction({ id: "sess-1", durationSeconds: 4200 });

    expect(res).toEqual({ ok: true });
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("cancels an active session normally", async () => {
    findFirstMock.mockResolvedValue({ id: "sess-2", status: "active" });
    updateMock.mockResolvedValue({});

    const res = await cancelFocusSessionAction({ id: "sess-2", durationSeconds: 600 });

    expect(res).toEqual({ ok: true });
    expect(updateMock).toHaveBeenCalledWith({
      where: { id: "sess-2" },
      data: expect.objectContaining({ status: "cancelled", durationSeconds: 600 }),
    });
  });

  it("treats duplicate completion of an already-completed session as a no-op", async () => {
    findFirstMock.mockResolvedValue({ id: "sess-3", status: "completed" });

    const res = await completeFocusSessionAction({
      id: "sess-3",
      durationSeconds: 3600,
    });

    expect(res).toEqual({ ok: true });
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("restores a cancelled session to completed with updated duration and invalidates streaks", async () => {
    findFirstMock.mockResolvedValue({
      id: "sess-4",
      status: "cancelled",
      durationSeconds: 3800,
    });
    updateMock.mockResolvedValue({});

    const res = await updateFocusSessionAction({
      id: "sess-4",
      notes: "Restored DSA practice",
      focusRating: 4,
      status: "completed",
      durationMinutes: 28,
    });

    expect(res).toEqual({ ok: true });
    expect(updateMock).toHaveBeenCalledWith({
      where: { id: "sess-4" },
      data: {
        notes: "Restored DSA practice",
        focusRating: 4,
        status: "completed",
        durationSeconds: 1680,
      },
    });
    expect(invalidateStreakMock).toHaveBeenCalledWith("user-1");
  });
});
