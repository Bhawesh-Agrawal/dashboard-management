"use client";

import { useState } from "react";
import { toast } from "sonner";
import { useCreateTask } from "@/lib/sync/hooks";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Plus } from "lucide-react";
import { TaskForm, type TaskFormData } from "./TaskForm";
import type { LinkToOption } from "./link-to-picker";

export function CreateTaskDialog({
  projectId,
  courses,
  projects,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
}: {
  projectId?: string;
  courses?: LinkToOption[];
  projects?: LinkToOption[];
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = controlledOnOpenChange || setInternalOpen;
  const [loading, setLoading] = useState(false);
  const createTaskOffline = useCreateTask();

  async function handleSubmit(data: TaskFormData) {
    if (loading) return;
    setLoading(true);
    try {
      await createTaskOffline({
        title: data.title,
        notes: data.notes,
        dueDate: data.dueDate ? new Date(data.dueDate).toISOString() : undefined,
        scheduledStart: data.scheduledStart ?? null,
        scheduledEnd: data.scheduledEnd ?? null,
        priority: data.priority,
        courseId: data.courseId || undefined,
        projectId: data.projectId || undefined,
        estimatedDuration: data.estimatedDuration,
      });
      setOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create task");
    } finally {
      setLoading(false);
    }
  }

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger render={<button className="inline-flex items-center gap-2 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors" />}>
          <Plus className="h-4 w-4" />
          New Task
      </DialogTrigger>
      <DialogContent className="max-w-[calc(100%-2rem)] sm:max-w-md max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-serif text-xl">New Task</DialogTitle>
        </DialogHeader>
        <TaskForm
          mode="full"
          projectId={projectId}
          courses={courses}
          projects={projects}
          onSubmit={handleSubmit}
          loading={loading}
        />
      </DialogContent>
    </Dialog>
  );
}
