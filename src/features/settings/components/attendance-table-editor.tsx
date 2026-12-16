"use client";

import { useMemo, useState } from "react";
import { DEFAULT_ATTENDANCE_MARKS_CONFIG } from "@/lib/constants";
import {
  AttendanceConfigEditorForm,
  type AttendanceTierRow,
} from "@/features/assessments/components/config-table-editor";

type Course = {
  id: string;
  name: string;
  code: string | null;
  attendanceMarksConfigs: AttendanceTierRow[];
  semester?: {
    id: string;
    name: string;
    attendanceMarksConfigs?: AttendanceTierRow[];
  };
};

export function AttendanceTableEditor({ courses }: { courses: Course[] }) {
  const semesters = useMemo(() => {
    const map = new Map<
      string,
      {
        id: string;
        name: string;
        attendanceMarksConfigs: AttendanceTierRow[];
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
          attendanceMarksConfigs: c.semester.attendanceMarksConfigs ?? [],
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
        <h2 className="section-label mb-3">Attendance Marks Table</h2>
        <p className="text-sm text-muted-foreground">
          Add a semester and subject first to configure attendance marks tables.
        </p>
      </div>
    );
  }

  const builtInDefault = DEFAULT_ATTENDANCE_MARKS_CONFIG.map((c) => ({ ...c }));
  const semesterFallbackForCourse =
    selectedCourse?.semester?.attendanceMarksConfigs &&
    selectedCourse.semester.attendanceMarksConfigs.length > 0
      ? selectedCourse.semester.attendanceMarksConfigs
      : builtInDefault;

  const initialConfig = selectedSemester
    ? selectedSemester.attendanceMarksConfigs.length > 0
      ? selectedSemester.attendanceMarksConfigs
      : builtInDefault
    : selectedCourse && selectedCourse.attendanceMarksConfigs.length > 0
      ? selectedCourse.attendanceMarksConfigs
      : semesterFallbackForCourse;

  return (
    <div>
      <h2 className="section-label mb-3">Attendance Marks Table</h2>
      <p className="text-sm text-muted-foreground mb-4">
        Edit attendance-percentage-to-marks (out of 5) per semester or per subject.
      </p>

      <div className="space-y-4 max-w-lg">
        <div className="space-y-2">
          <label htmlFor="settings-attendance-target" className="section-label">
            Select Semester or Subject
          </label>
          <select
            id="settings-attendance-target"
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
                        {course.attendanceMarksConfigs.length > 0 ? " · Custom" : ""}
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

        <AttendanceConfigEditorForm
          scope={isSemester ? "semester" : "course"}
          targetId={targetId}
          initialConfig={initialConfig}
          fallbackConfig={
            isSemester ? builtInDefault : semesterFallbackForCourse
          }
          hasCustomOverride={Boolean(
            selectedCourse && selectedCourse.attendanceMarksConfigs.length > 0
          )}
          customOverrideCourseCount={
            selectedSemester
              ? selectedSemester.courses.filter(
                  (c) => c.attendanceMarksConfigs.length > 0
                ).length
              : 0
          }
        />
      </div>
    </div>
  );
}
