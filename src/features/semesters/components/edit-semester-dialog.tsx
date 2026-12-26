"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { updateSemester, deleteSemester } from "@/features/semesters/lib/actions";
import {
  upsertLocalSemester,
  deleteLocalSemester,
  syncDexieAfterServerAction,
} from "@/lib/sync/local-mutations";
import { defaultGradingConfigForScale } from "@/features/assessments/lib/grade-math";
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

type SemesterData = {
  id: string;
  name: string;
  startDate: Date;
  endDate: Date;
  gradingScale: string;
  gradingConfigs?: GradingTierRow[];
  attendanceMarksConfigs?: AttendanceTierRow[];
  customGradingCount?: number;
  customAttendanceCount?: number;
};

type DialogTab = "details" | "grading" | "attendance";

export function EditSemesterDialog({
  semester,
  initialTab = "details",
  triggerLabel,
}: {
  semester: SemesterData;
  initialTab?: DialogTab;
  triggerLabel?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<DialogTab>(initialTab);
  const [loading, setLoading] = useState(false);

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
      const updated = await updateSemester(semester.id, {
        name: formData.get("name") as string,
        startDate: formData.get("startDate") as string,
        endDate: formData.get("endDate") as string,
        gradingScale: formData.get("gradingScale") as "ten_point" | "four_point",
      });
      if (updated?.id) {
        await upsertLocalSemester(updated);
        syncDexieAfterServerAction();
      }
      setOpen(false);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update semester");
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete() {
    if (loading) return;
    if (!confirm("Delete this semester and all its courses?")) return;
    setLoading(true);
    try {
      await deleteSemester(semester.id);
      await deleteLocalSemester(semester.id);
      syncDexieAfterServerAction();
      setOpen(false);
      router.push("/semesters");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete semester");
    } finally {
      setLoading(false);
    }
  }

  const builtInGrading = defaultGradingConfigForScale(semester.gradingScale);
  const initialGrading =
    semester.gradingConfigs && semester.gradingConfigs.length > 0
      ? semester.gradingConfigs
      : builtInGrading;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger
        render={
          triggerLabel ? (
            <button className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm font-medium hover:bg-accent transition-colors min-h-[44px]" />
          ) : (
            <button
              aria-label="Edit semester"
              className="p-2 text-muted-foreground hover:text-foreground transition-colors min-h-[44px] min-w-[44px] inline-flex items-center justify-center"
            />
          )
        }
      >
        {triggerLabel ? (
          <>
            <SlidersHorizontal className="h-3.5 w-3.5" />
            {triggerLabel}
          </>
        ) : (
          <Pencil className="h-3.5 w-3.5" />
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-serif text-xl">
            {semester.name} Settings
          </DialogTitle>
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
            <div className="space-y-2">
              <label htmlFor="edit-name" className="section-label">
                Semester Name
              </label>
              <input
                id="edit-name"
                name="name"
                required
                defaultValue={semester.name}
                placeholder="Fall 2026"
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label htmlFor="edit-startDate" className="section-label">
                  Start Date
                </label>
                <input
                  id="edit-startDate"
                  name="startDate"
                  type="date"
                  required
                  defaultValue={new Date(semester.startDate).toISOString().slice(0, 10)}
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
              <div className="space-y-2">
                <label htmlFor="edit-endDate" className="section-label">
                  End Date
                </label>
                <input
                  id="edit-endDate"
                  name="endDate"
                  type="date"
                  required
                  defaultValue={new Date(semester.endDate).toISOString().slice(0, 10)}
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="space-y-2">
              <label htmlFor="edit-gradingScale" className="section-label">
                Grading Scale
              </label>
              <select
                id="edit-gradingScale"
                name="gradingScale"
                defaultValue={semester.gradingScale}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="ten_point">10-Point Scale</option>
                <option value="four_point">4-Point Scale (GPA)</option>
              </select>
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
              scope="semester"
              targetId={semester.id}
              initialConfig={initialGrading}
              fallbackConfig={builtInGrading}
              customOverrideCourseCount={semester.customGradingCount ?? 0}
            />
          </div>
        )}

        {tab === "attendance" && (
          <div className="mt-2">
            <AttendanceConfigEditorForm
              scope="semester"
              targetId={semester.id}
              initialConfig={semester.attendanceMarksConfigs ?? []}
              customOverrideCourseCount={semester.customAttendanceCount ?? 0}
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
