import { describe, it, expect, vi, beforeEach } from "vitest";
import { memCache } from "@/lib/mem-cache";

vi.mock("@/lib/auth", () => ({
  getCurrentUserId: vi.fn(async () => "user-grade-1"),
  UnauthorizedError: class UnauthorizedError extends Error {
    constructor(msg = "Unauthorized") {
      super(msg);
      this.name = "UnauthorizedError";
    }
  },
}));

const mockRevalidatePath = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => mockRevalidatePath(...args),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    course: { findFirst: vi.fn() },
    semester: { findFirst: vi.fn(), findUnique: vi.fn() },
    gradingConfig: {
      findMany: vi.fn(),
      deleteMany: vi.fn(),
      createMany: vi.fn(),
    },
    attendanceMarksConfig: {
      findMany: vi.fn(),
      deleteMany: vi.fn(),
      createMany: vi.fn(),
    },
    $transaction: vi.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
  },
}));

import { prisma } from "@/lib/prisma";
import { getGradingConfig } from "../calculations";
import { computeCourseGradeSummary } from "../grade-math";
import {
  resetGradingToDefaults,
  updateGradingConfig,
  updateSemesterGradingConfig,
} from "@/features/settings/lib/actions";

describe("Grading Config resolution & cache invalidation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    memCache.invalidateAll();
  });

  it("falls back to semester default without writing DB rows on read", async () => {
    vi.mocked(prisma.gradingConfig.findMany)
      .mockResolvedValueOnce([]) // course-specific: none
      .mockResolvedValueOnce([
        { minPercent: 40, gradePoint: 7 } as never,
        { minPercent: 0, gradePoint: 0 } as never,
      ]);

    const config = await getGradingConfig("course-1", "sem-1");
    expect(config).toEqual([
      { minPercent: 40, gradePoint: 7 },
      { minPercent: 0, gradePoint: 0 },
    ]);
    expect(prisma.gradingConfig.createMany).not.toHaveBeenCalled();
  });

  it("invalidates cached course grading config immediately on updateGradingConfig", async () => {
    // 1. Prime cache with default 40 -> 5
    vi.mocked(prisma.gradingConfig.findMany)
      .mockResolvedValueOnce([{ minPercent: 40, gradePoint: 5 } as never])
      .mockResolvedValueOnce([
        { minPercent: 40, gradePoint: 7 } as never,
        { minPercent: 0, gradePoint: 0 } as never,
      ]);

    const initial = await getGradingConfig("course-1", "sem-1");
    expect(
      computeCourseGradeSummary(
        [
          { componentType: "mid_sem", maxMarks: 95, obtainedMarks: 45 },
          { componentType: "attendance", maxMarks: 5, obtainedMarks: null },
        ],
        0,
        initial
      ).gradePoint
    ).toBe(5);

    // 2. Update course grading config to 40 -> 7
    vi.mocked(prisma.course.findFirst).mockResolvedValue({
      id: "course-1",
      semesterId: "sem-1",
    } as never);
    vi.mocked(prisma.gradingConfig.deleteMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.gradingConfig.createMany).mockResolvedValue({ count: 2 } as never);

    await updateGradingConfig("course-1", [
      { minPercent: 40, gradePoint: 7 },
      { minPercent: 0, gradePoint: 0 },
    ]);

    // 3. Immediate re-read must hit DB (not stale 10-min cache) and yield 7 for 45%
    const updated = await getGradingConfig("course-1", "sem-1");
    expect(
      computeCourseGradeSummary(
        [
          { componentType: "mid_sem", maxMarks: 95, obtainedMarks: 45 },
          { componentType: "attendance", maxMarks: 5, obtainedMarks: null },
        ],
        0,
        updated
      ).gradePoint
    ).toBe(7);

    expect(mockRevalidatePath).toHaveBeenCalledWith("/courses/course-1");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/semesters/sem-1");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/semesters");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/today");
  });

  it("updates semester grading table, clears course overrides, and invalidates all semester course caches", async () => {
    // Prime cache for two courses in the semester
    vi.mocked(prisma.gradingConfig.findMany)
      .mockResolvedValueOnce([{ minPercent: 40, gradePoint: 5 } as never])
      .mockResolvedValueOnce([{ minPercent: 40, gradePoint: 5 } as never]);

    await getGradingConfig("c-1", "sem-1");
    await getGradingConfig("c-2", "sem-1");

    vi.mocked(prisma.semester.findFirst).mockResolvedValue({
      id: "sem-1",
      courses: [{ id: "c-1" }, { id: "c-2" }],
    } as never);
    vi.mocked(prisma.gradingConfig.deleteMany).mockResolvedValue({ count: 2 } as never);
    vi.mocked(prisma.gradingConfig.createMany).mockResolvedValue({ count: 1 } as never);

    await updateSemesterGradingConfig(
      "sem-1",
      [{ minPercent: 40, gradePoint: 7 }],
      { clearCourseOverrides: true }
    );

    expect(prisma.gradingConfig.deleteMany).toHaveBeenCalledWith({
      where: { semesterId: "sem-1", courseId: null },
    });
    expect(prisma.gradingConfig.deleteMany).toHaveBeenCalledWith({
      where: { courseId: { in: ["c-1", "c-2"] } },
    });

    // After invalidation, reading c-1 must query DB again (not cached)
    vi.mocked(prisma.gradingConfig.findMany)
      .mockResolvedValueOnce([]) // course override cleared
      .mockResolvedValueOnce([{ minPercent: 40, gradePoint: 7 } as never]); // semester default

    const refreshed = await getGradingConfig("c-1", "sem-1");
    expect(refreshed).toEqual([{ minPercent: 40, gradePoint: 7 }]);
  });

  it("resetGradingToDefaults removes course override so it inherits semester default", async () => {
    vi.mocked(prisma.course.findFirst).mockResolvedValue({
      id: "course-1",
      semesterId: "sem-1",
    } as never);
    vi.mocked(prisma.gradingConfig.deleteMany).mockResolvedValue({ count: 1 } as never);

    await resetGradingToDefaults("course-1");

    expect(prisma.gradingConfig.deleteMany).toHaveBeenCalledWith({
      where: { courseId: "course-1" },
    });
    expect(prisma.gradingConfig.createMany).not.toHaveBeenCalled();
  });
});
