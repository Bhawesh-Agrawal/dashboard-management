"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Trash2, Pencil, Star } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/shared/empty-state";
import type { FocusSessionRecord } from "../lib/analytics-pure";
import type { FocusTargetPickerOptions } from "../lib/queries";
import {
  formatMinutesHuman,
  type FocusModeValue,
  type FocusTargetTypeValue,
} from "../lib/timer-math";
import {
  deleteFocusSessionAction,
  logManualFocusSessionAction,
  updateFocusSessionAction,
} from "../lib/actions";
import { syncDexieAfterServerAction } from "@/lib/sync/local-mutations";

interface FocusHistoryProps {
  sessions: FocusSessionRecord[];
  targets: FocusTargetPickerOptions;
  todayStr: string;
}

const TARGET_LABELS: Record<FocusTargetTypeValue, string> = {
  course: "Subject",
  assessment: "Assignment",
  task: "Task",
  dsa: "DSA",
  project: "Project",
  general: "General",
};

export function FocusHistory({ sessions, targets, todayStr }: FocusHistoryProps) {
  const router = useRouter();
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [courseFilter, setCourseFilter] = useState<string>("all");
  const [logOpen, setLogOpen] = useState(false);
  const [editItem, setEditItem] = useState<FocusSessionRecord | null>(null);
  const [editStatus, setEditStatus] = useState<"completed" | "cancelled">("completed");
  const [editMinutes, setEditMinutes] = useState<number>(25);
  const [editNotes, setEditNotes] = useState("");
  const [editRating, setEditRating] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Manual log state
  const [mMode, setMMode] = useState<FocusModeValue>("stopwatch");
  const [mTargetType, setMTargetType] = useState<FocusTargetTypeValue>("course");
  const [mCourseId, setMCourseId] = useState<string>(targets.courses[0]?.id ?? "");
  const [mTaskId, setMTaskId] = useState<string>(targets.tasks[0]?.id ?? "");
  const [mAssessmentId, setMAssessmentId] = useState<string>(
    targets.assessments[0]?.id ?? ""
  );
  const [mProjectId, setMProjectId] = useState<string>(targets.projects[0]?.id ?? "");
  const [mDsaTopicId, setMDsaTopicId] = useState<string>(targets.dsaTopics[0]?.id ?? "");
  const [mTitle, setMTitle] = useState<string>("");
  const [mMinutes, setMMinutes] = useState<number>(30);
  const [mDate, setMDate] = useState<string>(todayStr);
  const [mRating, setMRating] = useState<number | null>(4);
  const [mNotes, setMNotes] = useState<string>("");

  const filtered = useMemo(() => {
    return sessions.filter((s) => {
      if (typeFilter !== "all" && s.targetType !== typeFilter) return false;
      if (courseFilter !== "all" && s.courseId !== courseFilter) return false;
      return true;
    });
  }, [sessions, typeFilter, courseFilter]);

  function openEdit(item: FocusSessionRecord) {
    setEditItem(item);
    setEditStatus(item.status === "cancelled" ? "cancelled" : "completed");
    setEditMinutes(Math.max(1, Math.round(item.durationSeconds / 60)));
    setEditNotes(item.notes ?? "");
    setEditRating(item.focusRating);
  }

  function handleSaveEdit() {
    if (!editItem || pending) return;
    startTransition(async () => {
      try {
        const res = await updateFocusSessionAction({
          id: editItem.id,
          notes: editNotes,
          focusRating: editRating,
          status: editStatus,
          durationMinutes: Math.max(1, Math.min(1440, Math.round(Number(editMinutes) || 1))),
        });
        if (res.ok) {
          toast.success("Session updated");
          setEditItem(null);
          syncDexieAfterServerAction();
          router.refresh();
        } else {
          toast.error(res.error || "Failed to update session");
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to update session");
      }
    });
  }

  function handleDelete(id: string) {
    if (pending) return;
    setDeletingId(id);
    startTransition(async () => {
      try {
        const res = await deleteFocusSessionAction(id);
        if (res.ok) {
          toast.success("Session removed");
          syncDexieAfterServerAction();
          router.refresh();
        } else {
          toast.error("Failed to remove session");
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to remove session");
      } finally {
        setDeletingId(null);
      }
    });
  }

  function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (pending) return;
    startTransition(async () => {
      try {
        const res = await logManualFocusSessionAction({
          mode: mMode,
          targetType: mTargetType,
          title: mTitle.trim() || undefined,
          durationMinutes: Math.max(1, Number(mMinutes) || 25),
          date: mDate,
          courseId: mTargetType === "course" ? mCourseId || null : null,
          taskId: mTargetType === "task" ? mTaskId || null : null,
          assessmentId: mTargetType === "assessment" ? mAssessmentId || null : null,
          projectId: mTargetType === "project" ? mProjectId || null : null,
          dsaTopicId: mTargetType === "dsa" ? mDsaTopicId || null : null,
          focusRating: mRating,
          notes: mNotes.trim() || null,
        });

        if (res.ok) {
          toast.success("Focus session logged");
          setLogOpen(false);
          setMTitle("");
          setMNotes("");
          syncDexieAfterServerAction();
          router.refresh();
        } else {
          toast.error(res.error || "Failed to log session");
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to log session");
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter history by type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="min-h-[44px] rounded-lg border border-input bg-background px-3 text-xs"
          >
            <option value="all">All categories</option>
            <option value="course">Subjects</option>
            <option value="assessment">Assignments & Exams</option>
            <option value="task">Tasks</option>
            <option value="dsa">DSA</option>
            <option value="project">Projects</option>
            <option value="general">General</option>
          </select>

          {targets.courses.length > 0 && (
            <select
              aria-label="Filter history by subject"
              value={courseFilter}
              onChange={(e) => setCourseFilter(e.target.value)}
              className="min-h-[44px] rounded-lg border border-input bg-background px-3 text-xs"
            >
              <option value="all">All subjects</option>
              {targets.courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
        </div>

        <Button
          type="button"
          variant="outline"
          onClick={() => setLogOpen(true)}
          className="min-h-[44px] gap-1.5"
        >
          <Plus className="h-4 w-4" />
          Log Past Session
        </Button>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No focus sessions recorded"
          description="Run the timer or log a past study block to build your history."
        />
      ) : (
        <div className="divide-y divide-border rounded-xl border border-border bg-card overflow-hidden">
          {filtered.map((s) => {
            const mins = Math.max(0, Math.round(s.durationSeconds / 60));
            return (
              <div
                key={s.id}
                className="flex items-start sm:items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-foreground truncate">
                      {s.title}
                    </span>
                    <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                      {TARGET_LABELS[s.targetType]}
                    </span>
                    <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground capitalize">
                      {s.mode}
                    </span>
                    {s.status === "cancelled" && (
                      <span className="text-[10px] text-destructive font-medium">
                        Cancelled
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span>{s.localDate}</span>
                    <span>·</span>
                    <span className="font-mono font-medium text-foreground">
                      {formatMinutesHuman(mins)}
                    </span>
                    {s.courseName && s.targetType !== "course" && (
                      <>
                        <span>·</span>
                        <span>{s.courseName}</span>
                      </>
                    )}
                    {s.focusRating && (
                      <>
                        <span>·</span>
                        <span className="inline-flex items-center gap-0.5">
                          <Star className="h-3 w-3 fill-current" />
                          {s.focusRating}/5
                        </span>
                      </>
                    )}
                  </div>
                  {s.notes && (
                    <p className="text-xs text-muted-foreground pt-0.5 line-clamp-2">
                      {s.notes}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEdit(s)}
                    aria-label="Edit session"
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => handleDelete(s.id)}
                    aria-label="Delete session"
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-md text-muted-foreground hover:text-destructive hover:bg-muted disabled:opacity-50 transition-colors"
                  >
                    {deletingId === s.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Manual Log Dialog */}
      <Dialog open={logOpen} onOpenChange={setLogOpen}>
        <DialogContent className="max-w-[calc(100%-2rem)] sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Log Past Focus Session</DialogTitle>
            <DialogDescription>
              Record a study block you completed offline or forgot to time.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleManualSubmit} className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs text-muted-foreground block mb-1">Mode</label>
                <select
                  value={mMode}
                  onChange={(e) => setMMode(e.target.value as FocusModeValue)}
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-2.5 text-sm"
                >
                  <option value="stopwatch">Stopwatch</option>
                  <option value="pomodoro">Pomodoro</option>
                </select>
              </div>
              <div>
                <label className="text-xs text-muted-foreground block mb-1">Category</label>
                <select
                  value={mTargetType}
                  onChange={(e) => setMTargetType(e.target.value as FocusTargetTypeValue)}
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-2.5 text-sm"
                >
                  <option value="course">Subject</option>
                  <option value="assessment">Assignment / Exam</option>
                  <option value="task">Task</option>
                  <option value="dsa">DSA</option>
                  <option value="project">Project</option>
                  <option value="general">General</option>
                </select>
              </div>
            </div>

            {mTargetType === "course" && targets.courses.length > 0 && (
              <div>
                <label className="text-xs text-muted-foreground block mb-1">Subject</label>
                <select
                  value={mCourseId}
                  onChange={(e) => setMCourseId(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-2.5 text-sm"
                >
                  {targets.courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {mTargetType === "task" && targets.tasks.length > 0 && (
              <div>
                <label className="text-xs text-muted-foreground block mb-1">Task</label>
                <select
                  value={mTaskId}
                  onChange={(e) => setMTaskId(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-2.5 text-sm"
                >
                  {targets.tasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {mTargetType === "assessment" && targets.assessments.length > 0 && (
              <div>
                <label className="text-xs text-muted-foreground block mb-1">
                  Assignment / Exam
                </label>
                <select
                  value={mAssessmentId}
                  onChange={(e) => setMAssessmentId(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-2.5 text-sm"
                >
                  {targets.assessments.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.courseName} · {a.componentType.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {mTargetType === "project" && targets.projects.length > 0 && (
              <div>
                <label className="text-xs text-muted-foreground block mb-1">Project</label>
                <select
                  value={mProjectId}
                  onChange={(e) => setMProjectId(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-2.5 text-sm"
                >
                  {targets.projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {mTargetType === "dsa" && targets.dsaTopics.length > 0 && (
              <div>
                <label className="text-xs text-muted-foreground block mb-1">DSA Topic</label>
                <select
                  value={mDsaTopicId}
                  onChange={(e) => setMDsaTopicId(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-2.5 text-sm"
                >
                  <option value="">General DSA</option>
                  {targets.dsaTopics.map((t) => (
                    <option key={t.id} value={t.id}>
                      #{t.order} {t.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="text-xs text-muted-foreground block mb-1">
                Label (optional override)
              </label>
              <input
                type="text"
                value={mTitle}
                onChange={(e) => setMTitle(e.target.value)}
                placeholder="e.g. Graph DP practice"
                className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs text-muted-foreground block mb-1">
                  Duration (min)
                </label>
                <input
                  type="number"
                  min={1}
                  max={720}
                  value={mMinutes}
                  onChange={(e) => setMMinutes(Number(e.target.value))}
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm"
                />
              </div>
              <div>
                <label className="text-xs text-muted-foreground block mb-1">Date</label>
                <input
                  type="date"
                  value={mDate}
                  onChange={(e) => setMDate(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="text-xs text-muted-foreground block mb-1">
                Focus Rating (1–5)
              </label>
              <div className="flex gap-1.5">
                {[1, 2, 3, 4, 5].map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setMRating(mRating === r ? null : r)}
                    className={`flex-1 min-h-[44px] rounded-lg border text-xs font-medium transition-colors ${
                      mRating === r
                        ? "bg-foreground text-background border-foreground"
                        : "border-border text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-xs text-muted-foreground block mb-1">Notes</label>
              <textarea
                rows={2}
                value={mNotes}
                onChange={(e) => setMNotes(e.target.value)}
                placeholder="What did you cover?"
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setLogOpen(false)}
                className="min-h-[44px]"
              >
                Cancel
              </Button>
              <Button type="submit" disabled={pending} className="min-h-[44px] gap-1.5">
                {pending && <Loader2 className="h-4 w-4 animate-spin" />}
                {pending ? "Saving..." : "Save Session"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Session Dialog */}
      <Dialog open={Boolean(editItem)} onOpenChange={(o) => !o && setEditItem(null)}>
        <DialogContent className="max-w-[calc(100%-2rem)] sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit Session</DialogTitle>
            <DialogDescription>{editItem?.title}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs text-muted-foreground block mb-1">
                  Status
                </label>
                <select
                  aria-label="Session status"
                  value={editStatus}
                  onChange={(e) =>
                    setEditStatus(e.target.value as "completed" | "cancelled")
                  }
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-2.5 text-sm"
                >
                  <option value="completed">Completed</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>
              <div>
                <label className="text-xs text-muted-foreground block mb-1">
                  Duration (min)
                </label>
                <input
                  type="number"
                  min={1}
                  max={1440}
                  aria-label="Session duration in minutes"
                  value={editMinutes}
                  onChange={(e) => setEditMinutes(Number(e.target.value))}
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-2.5 text-sm font-mono"
                />
              </div>
            </div>
            <div>
              <label className="text-xs text-muted-foreground block mb-1">
                Focus Rating
              </label>
              <div className="flex gap-1.5">
                {[1, 2, 3, 4, 5].map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setEditRating(editRating === r ? null : r)}
                    className={`flex-1 min-h-[44px] rounded-lg border text-xs font-medium transition-colors ${
                      editRating === r
                        ? "bg-foreground text-background border-foreground"
                        : "border-border text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="text-xs text-muted-foreground block mb-1">Notes</label>
              <textarea
                rows={3}
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditItem(null)}
              className="min-h-[44px]"
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={pending}
              onClick={handleSaveEdit}
              className="min-h-[44px] gap-1.5"
            >
              {pending && <Loader2 className="h-4 w-4 animate-spin" />}
              {pending ? "Saving..." : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
