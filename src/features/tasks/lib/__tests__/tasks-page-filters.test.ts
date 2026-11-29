import { describe, it, expect } from "vitest";
import { filterActiveCourses } from "../course-filter";

describe("filterActiveCourses (C6)", () => {
  it("excludes courses whose semesterId is in endedSemesterIds", () => {
    const courses = [
      { id: "c1", name: "Active Course", semesterId: "sem-active" },
      { id: "c2", name: "Ended Course", semesterId: "sem-ended" },
      { id: "c3", name: "No Semester", semesterId: null },
    ];
    const result = filterActiveCourses(courses, ["sem-ended"]);
    expect(result.map((c) => c.id)).toEqual(["c1", "c3"]);
  });

  it("returns all courses when no semesters have ended", () => {
    const courses = [
      { id: "c1", name: "Course 1", semesterId: "sem-1" },
    ];
    expect(filterActiveCourses(courses, [])).toHaveLength(1);
  });
});
