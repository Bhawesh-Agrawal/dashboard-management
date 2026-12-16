"use client";

import { useMemo, useState } from "react";
import { defaultGradingConfigForScale } from "@/features/assessments/lib/grade-math";
import {
  GradingConfigEditorForm,
  type GradingTierRow,
} from "@/features/assessments/components/config-table-editor";

type Course = {
  id: string;
  name: string;
  code: string | null;
  gradingConfigs: GradingTierRow[];
  semester?: {
    id: string;
    name: string;
    gradingScale?: string;
    gradingConfigs?: GradingTierRow[];
  };
};

export function GradingTableEditor({ courses }: { courses: Course[] }) {
  const semesters = useMemo(() => {
    const map = new Map<
      string,
      {
        id: string;
        name: string;
        gradingScale?: string;
        gradingConfigs: GradingTierRow[];
        courses: Course[];
      }
    >();
    for (const c of courses) {
      if (!c.semester) continue;
      let entry = map.get(c.semester.id);
      if (!entry) {
        entry = {
          id: c.semester.id,
          name: c.semester.name,
          gradingScale: c.semester.gradingScale,
          gradingConfigs: c.semester.gradingConfigs ?? [],
          courses: [],
        };
        map.set(c.semester.id, entry);
      }
      entry.courses.push(c);
    }
    return Array.from(map.values());
  }, [courses]);

  const defaultSelection = semesters[0]
    ? `semester:${semesters[0].id}`
    : courses[0]
      ? `course:${courses[0].id}`
      : "";

  const [selected, setSelected] = useState<string>(defaultSelection);

  const isSemester = selected.startsWith("semester:");
  const targetId = selected.replace(/^(?:semester|course):/, "");

  const selectedSemester = isSemester
    ? semesters.find((s) => s.id === targetId)
    : undefined;
  const selectedCourse = !isSemester
    ? courses.find((c) => c.id === targetId)
    : undefined;

  if (courses.length === 0) {
    return (
      <div>
        <h2 className="section-label mb-3">Grade Point Table</h2>
        <p className="text-sm text-muted-foreground">
          Add a semester and subject first to configure grading tables.
        </p>
      </div>
    );
  }

  const builtInForSelected = defaultGradingConfigForScale(
    selectedSemester?.gradingScale ?? selectedCourse?.semester?.gradingScale
  );
  const semesterFallbackForCourse =
    selectedCourse?.semester?.gradingConfigs &&
    selectedCourse.semester.gradingConfigs.length > 0
      ? selectedCourse.semester.gradingConfigs
      : builtInForSelected;

  const initialConfig = selectedSemester
    ? selectedSemester.gradingConfigs.length > 0
      ? selectedSemester.gradingConfigs
      : builtInForSelected
    : selectedCourse && selectedCourse.gradingConfigs.length > 0
      ? selectedCourse.gradingConfigs
      : semesterFallbackForCourse;

  return (
    <div>
      <h2 className="section-label mb-3">Grade Point Table</h2>
      <p className="text-sm text-muted-foreground mb-4">
        Edit marks-to-grade-point conversion per semester or override for a specific subject.
        You can also edit these directly inside each semester or subject page.
      </p>

      <div className="space-y-4 max-w-lg">
        <div className="space-y-2">
          <label htmlFor="settings-grading-target" className="section-label">
            Select Semester or Subject
          </label>
          <select
            id="settings-grading-target"
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          >
            {semesters.length > 0
              ? semesters.map((sem) => (
                  <optgroup key={sem.id} label={sem.name}>
                    <option value={`semester:${sem.id}`}>
                      {sem.name} — All Subjects (Semester Default)
                    </option>
                    {sem.courses.map((course) => (
                      <option key={course.id} value={`course:${course.id}`}>
                        {course.name}
                        {course.code ? ` (${course.code})` : ""}
                        {course.gradingConfigs.length > 0 ? " · Custom" : ""}
                      </option>
                    ))}
                  </optgroup>
                ))
              : courses.map((course) => (
                  <option key={course.id} value={`course:${course.id}`}>
                    {course.name} {course.code ? `(${course.code})` : ""}
                  </option>
                ))}
          </select>
        </div>

        <GradingConfigEditorForm
          scope={isSemester ? "semester" : "course"}
          targetId={targetId}
          initialConfig={initialConfig}
          fallbackConfig={
            isSemester ? builtInForSelected : semesterFallbackForCourse
          }
          hasCustomOverride={Boolean(
            selectedCourse && selectedCourse.gradingConfigs.length > 0
          )}
          customOverrideCourseCount={
            selectedSemester
              ? selectedSemester.courses.filter((c) => c.gradingConfigs.length > 0)
                  .length
              : 0
          }
        />
      </div>
    </div>
  );
}
