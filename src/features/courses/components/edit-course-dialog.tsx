"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useUpdateCourse, useDeleteCourse } from "@/lib/sync/hooks";
import { COURSE_COLORS } from "@/lib/constants";
import {
  AttendanceConfigEditorForm,
  GradingConfigEditorForm,
  type AttendanceTierRow,
  type GradingTierRow,
} from "@/features/assessments/components/config-table-editor";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Pencil, SlidersHorizontal, Trash2 } from "lucide-react";

export type EditableCourseData = {
  id: string;
  name: string;
  code: string | null;
  credits: number;
  instructor: string | null;
  color: string | null;
  targetGrade: string | null;
  semesterId: string;
  gradingConfig?: GradingTierRow[];
  semesterGradingConfig?: GradingTierRow[];
  hasCustomGrading?: boolean;
  attendanceMarksConfig?: AttendanceTierRow[];
  semesterAttendanceMarksConfig?: AttendanceTierRow[];
  hasCustomAttendance?: boolean;
};

type DialogTab = "details" | "grading" | "attendance";

export function EditCourseDialog({
  course,
  initialTab = "details",
  triggerLabel,
}: {
  course: EditableCourseData;
  initialTab?: DialogTab;
  triggerLabel?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<DialogTab>(initialTab);
  const [loading, setLoading] = useState(false);
  const updateCourseOffline = useUpdateCourse();
  const deleteCourseOffline = useDeleteCourse();

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen);
    if (nextOpen) {
      setTab(initialTab);
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    const formData = new FormData(e.currentTarget);

    try {
      await updateCourseOffline(course.id, {
        name: formData.get("name") as string,
        code: (formData.get("code") as string) || null,
        credits: parseInt(formData.get("credits") as string) || 3,
        instructor: (formData.get("instructor") as string) || null,
        color: (formData.get("color") as string) || null,
        targetGrade: (formData.get("targetGrade") as string) || null,
      });
      setOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update course");
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete() {
    if (loading) return;
    if (!confirm("Delete this course and all its data?")) return;
    setLoading(true);
    try {
      await deleteCourseOffline(course.id);
      setOpen(false);
      router.push(`/semesters/${course.semesterId}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete course");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger
        render={
          triggerLabel ? (
            <button
              type="button"
              className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
            />
          ) : (
            <button
              type="button"
              aria-label="Edit course"
              className="p-2 text-muted-foreground hover:text-foreground transition-colors min-h-[44px] min-w-[44px] inline-flex items-center justify-center"
            />
          )
        }
      >
        {triggerLabel ? (
          <>
            <SlidersHorizontal className="h-3 w-3" />
            {triggerLabel}
          </>
        ) : (
          <Pencil className="h-3.5 w-3.5" />
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-serif text-xl">{course.name}</DialogTitle>
        </DialogHeader>

        <div className="flex gap-1 border-b border-border pb-2 mt-2">
          {(
            [
              { id: "details", label: "Details" },
              { id: "grading", label: "Grading Table" },
              { id: "attendance", label: "Attendance Marks" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                tab === item.id
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {tab === "details" && (
          <form onSubmit={handleSubmit} className="space-y-4 mt-2">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label htmlFor="edit-name" className="section-label">
                  Course Name
                </label>
                <input
                  id="edit-name"
                  name="name"
                  required
                  defaultValue={course.name}
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
              <div className="space-y-2">
                <label htmlFor="edit-code" className="section-label">
                  Code
                </label>
                <input
                  id="edit-code"
                  name="code"
                  defaultValue={course.code || ""}
                  placeholder="CS301"
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label htmlFor="edit-credits" className="section-label">
                  Credits
                </label>
                <input
                  id="edit-credits"
                  name="credits"
                  type="number"
                  min="1"
                  max="10"
                  required
                  defaultValue={course.credits}
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
              <div className="space-y-2">
                <label htmlFor="edit-instructor" className="section-label">
                  Instructor
                </label>
                <input
                  id="edit-instructor"
                  name="instructor"
                  defaultValue={course.instructor || ""}
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="space-y-2">
              <label className="section-label">Color</label>
              <div className="flex gap-2">
                {COURSE_COLORS.map((c) => (
                  <label key={c.value} className="cursor-pointer">
                    <input
                      type="radio"
                      name="color"
                      value={c.value}
                      defaultChecked={course.color === c.value}
                      className="sr-only"
                    />
                    <span
                      className="block h-6 w-6 rounded-full border-2 transition-all"
                      style={{
                        backgroundColor: c.value,
                        borderColor:
                          course.color === c.value
                            ? "var(--foreground)"
                            : "transparent",
                      }}
                    />
                  </label>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={handleDelete}
                disabled={loading}
                className="inline-flex items-center gap-1 text-sm text-destructive hover:text-destructive/80 transition-colors disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
              <button
                type="submit"
                disabled={loading}
                className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50"
              >
                {loading ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </form>
        )}

        {tab === "grading" && (
          <div className="mt-2">
            <GradingConfigEditorForm
              scope="course"
              targetId={course.id}
              initialConfig={course.gradingConfig ?? course.semesterGradingConfig ?? []}
              fallbackConfig={course.semesterGradingConfig}
              hasCustomOverride={course.hasCustomGrading}
            />
          </div>
        )}

        {tab === "attendance" && (
          <div className="mt-2">
            <AttendanceConfigEditorForm
              scope="course"
              targetId={course.id}
              initialConfig={
                course.attendanceMarksConfig ?? course.semesterAttendanceMarksConfig ?? []
              }
              fallbackConfig={course.semesterAttendanceMarksConfig}
              hasCustomOverride={course.hasCustomAttendance}
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
