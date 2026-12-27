"use client";

import { useState, useOptimistic, useTransition } from "react";
import { useToggleTaskDone, useToggleTaskStarred, useDeleteTask } from "@/lib/sync/hooks";
import type { TaskWithCourse } from "@/types";
import { Star, Pencil, Check } from "lucide-react";
import { EditTaskDialog } from "./edit-task-dialog";
import { TaskLinkBadge } from "./task-link-badge";
import type { LinkToOption } from "./link-to-picker";
import { SwipeToReveal } from "@/components/shared/swipe-to-reveal";
import { formatDurationShort } from "@/lib/time-range";
import { StartFocusTrigger } from "@/features/focus/components/start-focus-trigger";

export function TaskList({
  tasks,
  courses,
  projects,
}: {
  tasks: TaskWithCourse[];
  courses?: LinkToOption[];
  projects?: LinkToOption[];
}) {
  const openTasks = tasks.filter((t) => t.status === "open");
  const doneTasks = tasks.filter((t) => t.status === "done");

  return (
    <div className="space-y-6">
      {openTasks.length > 0 && (
        <div>
          <p className="section-label mb-2">Open · {openTasks.length}</p>
          <div className="space-y-0.5">
            {openTasks.map((task) => (
              <TaskRow key={task.id} task={task} courses={courses} projects={projects} />
            ))}
          </div>
        </div>
      )}

      {doneTasks.length > 0 && (
        <div>
          <p className="section-label mb-2">Done · {doneTasks.length}</p>
          <div className="space-y-0.5">
            {doneTasks.map((task) => (
              <TaskRow key={task.id} task={task} courses={courses} projects={projects} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function TaskRow({
  task,
  courses,
  projects,
}: {
  task: TaskWithCourse;
  courses?: LinkToOption[];
  projects?: LinkToOption[];
}) {
  const [editOpen, setEditOpen] = useState(false);
  const [, startTransition] = useTransition();
  const toggleDone = useToggleTaskDone();
  const toggleStarred = useToggleTaskStarred();
  const deleteTaskHook = useDeleteTask();

  // Optimistic local state — UI reflects changes immediately
  const [optimisticTask, updateOptimistic] = useOptimistic(
    task,
    (current, update: Partial<TaskWithCourse>) => ({ ...current, ...update })
  );

  const isOverdue =
    optimisticTask.status === "open" &&
    optimisticTask.dueDate &&
    new Date(optimisticTask.dueDate) < new Date();

  const dueDateDisplay = optimisticTask.dueDate
    ? (() => {
        const d = new Date(optimisticTask.dueDate!);
        const hasTime = d.getHours() !== 0 || d.getMinutes() !== 0;
        return hasTime
          ? d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) +
              " " +
              d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
          : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
      })()
    : null;

  function handleToggleDone() {
    startTransition(() => {
      updateOptimistic({ status: optimisticTask.status === "done" ? "open" : "done" });
      toggleDone(task.id);
    });
  }

  function handleToggleStar() {
    startTransition(() => {
      updateOptimistic({ starred: !optimisticTask.starred });
      toggleStarred(task.id);
    });
  }

  function handleDelete() {
    if (confirm("Delete this task?")) {
      deleteTaskHook(task.id);
    }
  }

  return (
    <>
      <SwipeToReveal
        onEdit={() => setEditOpen(true)}
        onDelete={handleDelete}
      >
        <div className="list-row items-start sm:items-center">
          <button
            onClick={handleToggleDone}
            className={`shrink-0 h-9 w-9 sm:h-11 sm:w-11 rounded border transition-colors flex items-center justify-center touch-manipulation ${
              optimisticTask.status === "done"
                ? "bg-primary border-primary text-primary-foreground"
                : "border-border"
            }`}
          >
            {optimisticTask.status === "done" && <Check className="h-4 w-4" />}
          </button>

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <span
                className={`text-sm ${
                  optimisticTask.status === "done"
                    ? "line-through text-muted-foreground"
                    : ""
                }`}
              >
                {optimisticTask.title}
              </span>
              {isOverdue && (
                <span className="overdue-badge">Overdue</span>
              )}
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center gap-0.5 sm:gap-2 mt-0.5">
              <TaskLinkBadge task={task} />
              <div className="flex items-center gap-2">
                {dueDateDisplay && (
                  <span className="text-xs text-muted-foreground">
                    Due {dueDateDisplay}
                  </span>
                )}
                {optimisticTask.priority === 1 && (
                  <span className="text-xs text-destructive font-medium">High</span>
                )}
                {optimisticTask.scheduledStart && (
                  <span className="text-[0.625rem] text-muted-foreground tabular-nums">
                    {optimisticTask.scheduledStart}
                    {optimisticTask.scheduledEnd ? `–${optimisticTask.scheduledEnd}` : ""}
                  </span>
                )}
                {optimisticTask.estimatedDuration && (
                  <span className="text-[0.625rem] text-muted-foreground">
                    {formatDurationShort(optimisticTask.estimatedDuration)}
                  </span>
                )}
              </div>
            </div>
          </div>

          {optimisticTask.status === "open" && (
            <StartFocusTrigger
              targetType="task"
              targetId={task.id}
              label={task.title}
              courseId={task.courseId ?? undefined}
              title="Start focus session on this task"
            />
          )}

          <button
            onClick={() => setEditOpen(true)}
            className="p-2 min-w-[36px] min-h-[36px] sm:p-2.5 sm:min-w-[44px] sm:min-h-[44px] flex items-center justify-center shrink-0 touch-manipulation text-muted-foreground hover:text-foreground"
            title="Edit Task"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>

          <button
            onClick={handleToggleStar}
            className="p-2 min-w-[36px] min-h-[36px] sm:p-2.5 sm:min-w-[44px] sm:min-h-[44px] flex items-center justify-center shrink-0 touch-manipulation"
          >
            <Star
              className={`h-3.5 w-3.5 ${
                optimisticTask.starred
                  ? "fill-amber-400 text-amber-400"
                  : "text-muted-foreground"
              }`}
            />
          </button>
        </div>
      </SwipeToReveal>

      <EditTaskDialog
        task={task}
        courses={courses}
        projects={projects}
        open={editOpen}
        onOpenChange={setEditOpen}
      />
    </>
  );
}
