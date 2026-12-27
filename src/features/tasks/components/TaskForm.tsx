"use client";

import { useState, useEffect, useRef } from "react";
import { toast } from "sonner";
import { ArrowLeft } from "lucide-react";
import { LinkToPicker, type LinkToOption } from "./link-to-picker";
import { DurationPresetPicker } from "@/components/shared/duration-preset-picker";
import {
  addMinutesToClockTime,
  diffClockMinutes,
  ensureClockEndNotBeforeStart,
  formatDurationLabel,
  matchDurationPreset,
  recomputeClockEndForStartChange,
} from "@/lib/time-range";
import { useIsMobile } from "@/lib/use-is-mobile";
import type { TaskWithCourse } from "@/types";

export type TaskFormMode = "quick" | "full";

export interface TaskFormData {
  title: string;
  notes?: string;
  dueDate?: string;
  scheduledStart?: string | null;
  scheduledEnd?: string | null;
  priority: number;
  courseId?: string;
  projectId?: string;
  estimatedDuration?: number;
}

interface TaskFormProps {
  mode?: TaskFormMode;
  task?: TaskWithCourse;
  projectId?: string;
  courseId?: string;
  courses?: LinkToOption[];
  projects?: LinkToOption[];
  onSubmit: (data: TaskFormData) => Promise<void>;
  onDone?: () => void;
  loading?: boolean;
  submitLabel?: string;
}

export function TaskForm({
  mode: _mode = "full",
  task,
  projectId,
  courseId,
  courses = [],
  projects = [],
  onSubmit,
  onDone,
  loading = false,
  submitLabel,
}: TaskFormProps) {
  const isEditing = !!task;
  const [selectedCourseId, setSelectedCourseId] = useState<string>(task?.courseId || courseId || "");
  const [selectedProjectId, setSelectedProjectId] = useState<string>(task?.projectId || projectId || "");
  const [scheduledStart, setScheduledStart] = useState<string>(task?.scheduledStart ?? "");
  const [scheduledEnd, setScheduledEnd] = useState<string>(task?.scheduledEnd ?? "");
  const [estimatedDuration, setEstimatedDuration] = useState<number | null>(
    task?.estimatedDuration ?? null
  );
  const [endTimeError, setEndTimeError] = useState<string | null>(null);
  const [clampedHint, setClampedHint] = useState<string | null>(null);
  const [step, setStep] = useState(1);
  const isMobile = useIsMobile();
  const titleRef = useRef<HTMLInputElement>(null);
  const endTimeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isMobile) {
      setTimeout(() => titleRef.current?.focus(), 100);
    }
  }, [isMobile, step]);

  function handleReset() {
    setSelectedCourseId(task?.courseId || courseId || "");
    setSelectedProjectId(task?.projectId || projectId || "");
    setScheduledStart(task?.scheduledStart ?? "");
    setScheduledEnd(task?.scheduledEnd ?? "");
    setEstimatedDuration(task?.estimatedDuration ?? null);
    setEndTimeError(null);
    setClampedHint(null);
    setStep(1);
    onDone?.();
  }

  function handleStartChange(nextStart: string) {
    setEndTimeError(null);
    if (!nextStart) {
      setScheduledStart("");
      setScheduledEnd("");
      setClampedHint(null);
      return;
    }
    const { time: nextEnd, clamped } = recomputeClockEndForStartChange(
      scheduledStart,
      scheduledEnd,
      nextStart,
      estimatedDuration
    );
    setScheduledStart(nextStart);
    setScheduledEnd(nextEnd);
    setClampedHint(clamped ? "End capped at 23:59 for the same day." : null);
  }

  function handleEndChange(nextEnd: string) {
    setScheduledEnd(nextEnd);
    setClampedHint(null);
    if (!nextEnd || !scheduledStart) {
      setEndTimeError(null);
      return;
    }
    const diff = diffClockMinutes(scheduledStart, nextEnd);
    if (diff === null) {
      setEndTimeError(null);
      return;
    }
    if (diff < 0) {
      setEndTimeError("End time cannot be before start time.");
      return;
    }
    setEndTimeError(null);
    setEstimatedDuration(diff > 0 ? diff : null);
  }

  function handleEndBlur() {
    if (!scheduledStart || !scheduledEnd) return;
    const clampedEnd = ensureClockEndNotBeforeStart(scheduledStart, scheduledEnd);
    if (clampedEnd !== scheduledEnd) {
      setScheduledEnd(clampedEnd);
      setEstimatedDuration(null);
      setEndTimeError(null);
    }
  }

  function handleDurationPreset(minutes: number) {
    setEstimatedDuration(minutes);
    setEndTimeError(null);
    if (scheduledStart) {
      const { time, clamped } = addMinutesToClockTime(scheduledStart, minutes);
      setScheduledEnd(time);
      setClampedHint(clamped ? "End capped at 23:59 for the same day." : null);
    } else {
      setClampedHint(null);
    }
  }

  function handleCustomDuration() {
    setEndTimeError(null);
    setClampedHint(null);
    endTimeRef.current?.focus();
  }

  const slotDiffMinutes =
    scheduledStart && scheduledEnd
      ? diffClockMinutes(scheduledStart, scheduledEnd)
      : null;
  const activePreset = matchDurationPreset(estimatedDuration);
  const isCustomDuration =
    (estimatedDuration !== null && activePreset === "custom") ||
    (slotDiffMinutes !== null && slotDiffMinutes === 0);
  const durationSummary =
    estimatedDuration !== null
      ? activePreset !== "custom"
        ? formatDurationLabel(estimatedDuration)
        : `${formatDurationLabel(estimatedDuration)} · Custom`
      : slotDiffMinutes === 0
        ? "0 min (Custom)"
        : null;

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (loading) return;

    if (scheduledStart && scheduledEnd) {
      const diff = diffClockMinutes(scheduledStart, scheduledEnd);
      if (diff !== null && diff < 0) {
        setScheduledEnd(scheduledStart);
        setEndTimeError("End time was adjusted to match start time. Review and save.");
        if (isMobile && step !== 2) setStep(2);
        endTimeRef.current?.focus();
        return;
      }
    }

    const formData = new FormData(e.currentTarget);
    const safeEnd =
      scheduledStart && scheduledEnd
        ? ensureClockEndNotBeforeStart(scheduledStart, scheduledEnd)
        : scheduledEnd || null;

    try {
      await onSubmit({
        title: formData.get("title") as string,
        notes: (formData.get("notes") as string) || undefined,
        dueDate: (formData.get("dueDate") as string) || undefined,
        scheduledStart: scheduledStart || null,
        scheduledEnd: safeEnd,
        priority: parseInt(formData.get("priority") as string) || 2,
        courseId: selectedCourseId || undefined,
        projectId: selectedProjectId || undefined,
        estimatedDuration: estimatedDuration ?? undefined,
      });

      handleReset();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save task");
    }
  }

  const hasLinkTo = courses.length > 0;

  const defaultSubmitLabel = isEditing
    ? loading ? "Saving..." : "Save Changes"
    : loading ? "Creating..." : "Create Task";

  return (
    <>
      {/* Mobile step indicator */}
      {isMobile && (
        <div className="flex items-center justify-between mt-2">
          <span className="section-label">
            Step {step} of 2
          </span>
          {step === 2 && (
            <button
              type="button"
              onClick={() => setStep(1)}
              className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              <ArrowLeft className="h-3 w-3" />
              Back
            </button>
          )}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4 mt-4">
        {/* ── Desktop flat layout ── */}
        {!isMobile && (
          <>
            <div className="space-y-2">
              <label htmlFor={`tf-title${isEditing ? `-${task.id}` : ""}`} className="section-label">Title</label>
              <input
                id={`tf-title${isEditing ? `-${task.id}` : ""}`}
                name="title"
                required
                autoFocus
                defaultValue={task?.title}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                placeholder="What needs to be done?"
              />
            </div>
            <div className="space-y-2">
              <label htmlFor={`tf-notes${isEditing ? `-${task.id}` : ""}`} className="section-label">Notes</label>
              <textarea
                id={`tf-notes${isEditing ? `-${task.id}` : ""}`}
                name="notes"
                rows={2}
                defaultValue={task?.notes || ""}
                className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm resize-none"
                placeholder="Optional details..."
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label htmlFor={`tf-dueDate${isEditing ? `-${task.id}` : ""}`} className="section-label">Due Date & Time</label>
                <input
                  id={`tf-dueDate${isEditing ? `-${task.id}` : ""}`}
                  name="dueDate"
                  type="datetime-local"
                  defaultValue={
                    task?.dueDate
                      ? new Date(task.dueDate).toISOString().slice(0, 16)
                      : ""
                  }
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
              <div className="space-y-2">
                <label htmlFor={`tf-priority${isEditing ? `-${task.id}` : ""}`} className="section-label">Priority</label>
                <select
                  id={`tf-priority${isEditing ? `-${task.id}` : ""}`}
                  name="priority"
                  defaultValue={task?.priority ?? 2}
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                >
                  <option value="1">High</option>
                  <option value="2">Medium</option>
                  <option value="3">Low</option>
                  <option value="4">Lowest</option>
                </select>
              </div>
            </div>
            <div className="space-y-3 rounded-lg border border-border/60 bg-muted/20 p-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor={`tf-startTime${isEditing ? `-${task.id}` : ""}`} className="section-label">Start Time</label>
                  <input
                    id={`tf-startTime${isEditing ? `-${task.id}` : ""}`}
                    type="time"
                    value={scheduledStart}
                    onChange={(e) => handleStartChange(e.target.value)}
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor={`tf-endTime${isEditing ? `-${task.id}` : ""}`} className="section-label">End Time</label>
                  <input
                    id={`tf-endTime${isEditing ? `-${task.id}` : ""}`}
                    ref={endTimeRef}
                    type="time"
                    min={scheduledStart || undefined}
                    value={scheduledEnd}
                    onChange={(e) => handleEndChange(e.target.value)}
                    onBlur={handleEndBlur}
                    disabled={!scheduledStart}
                    aria-invalid={endTimeError ? true : undefined}
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm disabled:opacity-50"
                  />
                </div>
              </div>
              {endTimeError && (
                <p className="text-xs text-destructive" role="alert">
                  {endTimeError}
                </p>
              )}
              {clampedHint && (
                <p className="text-[11px] text-muted-foreground">{clampedHint}</p>
              )}
              <DurationPresetPicker
                label="Duration"
                selectedMinutes={activePreset === "custom" ? null : activePreset}
                isCustomActive={isCustomDuration}
                summaryText={durationSummary}
                onSelectPreset={handleDurationPreset}
                onSelectCustom={scheduledStart ? handleCustomDuration : undefined}
                allowDeselect
                onDeselect={() => {
                  setEstimatedDuration(null);
                  setClampedHint(null);
                }}
              />
            </div>
            {hasLinkTo && (
              <LinkToPicker
                courses={courses}
                projects={projects}
                selectedCourseId={selectedCourseId}
                selectedProjectId={selectedProjectId}
                onCourseChange={setSelectedCourseId}
                onProjectChange={setSelectedProjectId}
              />
            )}
            <button
              type="submit"
              disabled={loading}
              className="inline-flex h-10 w-full items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50"
            >
              {submitLabel || defaultSubmitLabel}
            </button>
          </>
        )}

        {/* ── Mobile step wizard ── */}
        {isMobile && (
          <>
            {/* Step 1: Core fields */}
            <div hidden={step !== 1} className="space-y-4">
              <div className="space-y-2">
                <label htmlFor={`tf-m-title${isEditing ? `-${task.id}` : ""}`} className="section-label">Title</label>
                <input
                  ref={titleRef}
                  id={`tf-m-title${isEditing ? `-${task.id}` : ""}`}
                  name="title"
                  required
                  autoFocus
                  defaultValue={task?.title}
                  className="flex h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  placeholder="What needs to be done?"
                />
              </div>
              <div className="space-y-2">
                <label htmlFor={`tf-m-notes${isEditing ? `-${task.id}` : ""}`} className="section-label">Notes</label>
                <textarea
                  id={`tf-m-notes${isEditing ? `-${task.id}` : ""}`}
                  name="notes"
                  rows={2}
                  defaultValue={task?.notes || ""}
                  className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm resize-none"
                  placeholder="Optional details..."
                />
              </div>
              <div className="space-y-2">
                <label htmlFor={`tf-m-dueDate${isEditing ? `-${task.id}` : ""}`} className="section-label">Due Date & Time</label>
                <input
                  id={`tf-m-dueDate${isEditing ? `-${task.id}` : ""}`}
                  name="dueDate"
                  type="datetime-local"
                  defaultValue={
                    task?.dueDate
                      ? new Date(task.dueDate).toISOString().slice(0, 16)
                      : ""
                  }
                  className="flex h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
              <div className="space-y-2">
                <label htmlFor={`tf-m-priority${isEditing ? `-${task.id}` : ""}`} className="section-label">Priority</label>
                <select
                  id={`tf-m-priority${isEditing ? `-${task.id}` : ""}`}
                  name="priority"
                  defaultValue={task?.priority ?? 2}
                  className="flex h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                >
                  <option value="1">High</option>
                  <option value="2">Medium</option>
                  <option value="3">Low</option>
                  <option value="4">Lowest</option>
                </select>
              </div>
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex h-11 w-full items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
              >
                Next
              </button>
            </div>

            {/* Step 2: Details + Link to */}
            <div hidden={step !== 2} className="space-y-4">
              <div className="space-y-3 rounded-lg border border-border/60 bg-muted/20 p-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label htmlFor={`tf-m-startTime${isEditing ? `-${task.id}` : ""}`} className="section-label">Start Time</label>
                    <input
                      id={`tf-m-startTime${isEditing ? `-${task.id}` : ""}`}
                      type="time"
                      value={scheduledStart}
                      onChange={(e) => handleStartChange(e.target.value)}
                      className="flex h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor={`tf-m-endTime${isEditing ? `-${task.id}` : ""}`} className="section-label">End Time</label>
                    <input
                      id={`tf-m-endTime${isEditing ? `-${task.id}` : ""}`}
                      ref={endTimeRef}
                      type="time"
                      min={scheduledStart || undefined}
                      value={scheduledEnd}
                      onChange={(e) => handleEndChange(e.target.value)}
                      onBlur={handleEndBlur}
                      disabled={!scheduledStart}
                      aria-invalid={endTimeError ? true : undefined}
                      className="flex h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-sm disabled:opacity-50"
                    />
                  </div>
                </div>
                {endTimeError && (
                  <p className="text-xs text-destructive" role="alert">
                    {endTimeError}
                  </p>
                )}
                {clampedHint && (
                  <p className="text-[11px] text-muted-foreground">{clampedHint}</p>
                )}
                <DurationPresetPicker
                  label="Duration"
                  selectedMinutes={activePreset === "custom" ? null : activePreset}
                  isCustomActive={isCustomDuration}
                  summaryText={durationSummary}
                  onSelectPreset={handleDurationPreset}
                  onSelectCustom={scheduledStart ? handleCustomDuration : undefined}
                  allowDeselect
                  onDeselect={() => {
                    setEstimatedDuration(null);
                    setClampedHint(null);
                  }}
                />
              </div>
              {hasLinkTo && (
                <LinkToPicker
                  courses={courses}
                  projects={projects}
                  selectedCourseId={selectedCourseId}
                  selectedProjectId={selectedProjectId}
                  onCourseChange={setSelectedCourseId}
                  onProjectChange={setSelectedProjectId}
                />
              )}
              <button
                type="submit"
                disabled={loading}
                className="inline-flex h-11 w-full items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50"
              >
                {submitLabel || defaultSubmitLabel}
              </button>
            </div>
          </>
        )}
      </form>
    </>
  );
}
