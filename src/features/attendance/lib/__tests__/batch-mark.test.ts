import { describe, it, expect, vi, beforeEach } from "vitest";
import { markTodayAttendanceBatch } from "../actions";
import { prisma } from "@/lib/prisma";
import { UnauthorizedError } from "@/lib/auth";

vi.mock("@/lib/auth", () => ({
  getCurrentUserId: vi.fn(async () => "user-1"),
  UnauthorizedError: class UnauthorizedError extends Error {
    constructor(msg = "Unauthorized") {
      super(msg);
      this.name = "UnauthorizedError";
    }
  },
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    course: {
      findMany: vi.fn(),
    },
    attendanceRecord: {
      upsert: vi.fn(async (arg) => arg),
    },
    $transaction: vi.fn(async (ops) => Promise.all(ops)),
  },
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

describe("markTodayAttendanceBatch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("short-circuits without DB queries when given no items", async () => {
    const res = await markTodayAttendanceBatch([]);
    expect(res).toEqual({ success: true, updatedCount: 0 });
    expect(prisma.course.findMany).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("rejects if any target course is not owned by the current user", async () => {
    (prisma.course.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: "c1" },
    ]);

    await expect(
      markTodayAttendanceBatch([
        { courseId: "c1", classScheduleId: "s1", date: "2026-04-10", status: "present" },
        { courseId: "c2", classScheduleId: "s2", date: "2026-04-10", status: "present" },
      ])
    ).rejects.toThrow(UnauthorizedError);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("batches multiple schedule upserts in a single transaction", async () => {
    (prisma.course.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: "c1" },
      { id: "c2" },
    ]);

    const res = await markTodayAttendanceBatch([
      { courseId: "c1", classScheduleId: "s1", date: "2026-04-10", status: "present" },
      { courseId: "c2", classScheduleId: "s2", date: "2026-04-10", status: "present" },
      { courseId: "c1", classScheduleId: "s3", date: "2026-04-10", status: "unmarked" },
    ]);

    expect(res).toEqual({ success: true, updatedCount: 3 });
    expect(prisma.course.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.attendanceRecord.upsert).toHaveBeenCalledTimes(3);
  });
});
