import { describe, it, expect, vi, beforeEach } from "vitest";
import { computeCoursesGradesBatch } from "../queries";
import { prisma } from "@/lib/prisma";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    assessment: {
      findMany: vi.fn(),
    },
    attendanceRecord: {
      findMany: vi.fn(),
    },
    gradingConfig: {
      findMany: vi.fn(),
    },
    attendanceMarksConfig: {
      findMany: vi.fn(),
    },
    semester: {
      findMany: vi.fn(),
    },
  },
}));

describe("computeCoursesGradesBatch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns empty map with 0 DB queries when given no courses", async () => {
    const res = await computeCoursesGradesBatch([]);
    expect(res.size).toBe(0);
    expect(prisma.assessment.findMany).not.toHaveBeenCalled();
    expect(prisma.attendanceRecord.findMany).not.toHaveBeenCalled();
    expect(prisma.gradingConfig.findMany).not.toHaveBeenCalled();
    expect(prisma.attendanceMarksConfig.findMany).not.toHaveBeenCalled();
    expect(prisma.semester.findMany).not.toHaveBeenCalled();
  });

  it("computes grades for multiple courses in 5 batched queries total", async () => {
    (prisma.assessment.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        id: "a1",
        courseId: "c1",
        componentType: "end_sem",
        maxMarks: 100,
        obtainedMarks: 92,
      },
      {
        id: "a2",
        courseId: "c2",
        componentType: "end_sem",
        maxMarks: 100,
        obtainedMarks: 76,
      },
    ]);
    (prisma.attendanceRecord.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
      { courseId: "c1", status: "present" },
      { courseId: "c2", status: "present" },
    ]);
    (prisma.gradingConfig.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
      { courseId: "c1", semesterId: null, minPercent: 90, gradePoint: 10 },
      { courseId: null, semesterId: "sem1", minPercent: 70, gradePoint: 8 },
    ]);
    (prisma.attendanceMarksConfig.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    (prisma.semester.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: "sem1", gradingScale: "10_point" },
    ]);

    const res = await computeCoursesGradesBatch([
      { id: "c1", credits: 4, semesterId: "sem1" },
      { id: "c2", credits: 3, semesterId: "sem1" },
    ]);

    expect(prisma.assessment.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.attendanceRecord.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.gradingConfig.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.attendanceMarksConfig.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.semester.findMany).toHaveBeenCalledTimes(1);

    expect(res.get("c1")).toEqual({ credits: 4, gradePoint: 10 });
    expect(res.get("c2")).toEqual({ credits: 3, gradePoint: 8 });
  });

  it("skips assessment and attendance queries when prefetched arrays are passed", async () => {
    (prisma.gradingConfig.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
      { courseId: null, semesterId: "sem1", minPercent: 80, gradePoint: 9 },
    ]);
    (prisma.attendanceMarksConfig.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    (prisma.semester.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: "sem1", gradingScale: "10_point" },
    ]);

    const res = await computeCoursesGradesBatch(
      [{ id: "c1", credits: 4, semesterId: "sem1" }],
      {
        assessments: [
          {
            id: "a1",
            courseId: "c1",
            componentType: "mid_sem",
            maxMarks: 50,
            obtainedMarks: 42,
            weightage: null,
            date: null,
            title: null,
            createdAt: new Date(),
            updatedAt: new Date(),
          } as never,
        ],
        attendanceRecords: [],
      }
    );

    expect(prisma.assessment.findMany).not.toHaveBeenCalled();
    expect(prisma.attendanceRecord.findMany).not.toHaveBeenCalled();
    expect(res.get("c1")?.credits).toBe(4);
  });
});
