"use client";

import { useRef, useState } from "react";
import { Calendar, CheckCircle2, Clock, Flame, Loader2, Repeat, X } from "lucide-react";
import { toast } from "sonner";
import { DurationPresetPicker } from "@/components/shared/duration-preset-picker";
import {
  DEFAULT_DURATION_MINUTES,
  addMinutesToClockTime,
  diffClockMinutes,
  ensureClockEndNotBeforeStart,
  formatDurationLabel,
  matchDurationPreset,
  recomputeClockEndForStartChange,
} from "@/lib/time-range";
import { addDaysToDateStr, formatDateOnly, getTodayInTimezone } from "@/lib/timezone";
import { cn } from "@/lib/utils";
import type { CreatePartnerRoutineInput, CreatePartnerTaskInput } from "../lib/use-partner-sync";
import type { PartnerRoutineItem, PartnerTaskItem, RoutineKindValue } from "../types";
import { SKETCH_OPTIONS, SketchCharacter } from "./sketch-illustrations";

export type QuickCreateKind = "todo" | "daily_task" | "habit";

interface PartnerQuickCreateSheetProps {
  open: boolean;
  onClose: () => void;
  timezone: string;
  initialKind?: QuickCreateKind;
  initialDate?: string | null;
  initialHour?: string | null;
  editingTask?: PartnerTaskItem | null;
  editingRoutine?: PartnerRoutineItem | null;
  onCreateTask: (input: CreatePartnerTaskInput) => Promise<string>;
  onUpdateTask?: (taskId: string, patch: Partial<CreatePartnerTaskInput>) => Promise<void>;
  onCreateRoutine: (input: CreatePartnerRoutineInput) => Promise<string>;
  onUpdateRoutine?: (
    routineId: string,
    patch: Partial<CreatePartnerRoutineInput>
  ) => Promise<void>;
}

const ALL_DAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"] as const;
const HABIT_COLORS = ["#432E22", "#9C6B4E", "#786559", "#B4835E", "#5A3D2B", "#8C5E3C"];

export function PartnerQuickCreateSheet(props: PartnerQuickCreateSheetProps) {
  if (!props.open) return null;
  const resetKey = props.editingTask
    ? `edit-task:${props.editingTask.id}:${props.editingTask.updatedAt}`
    : props.editingRoutine
      ? `edit-routine:${props.editingRoutine.id}:${props.editingRoutine.updatedAt}`
      : `${props.initialKind ?? "todo"}:${props.initialDate ?? ""}:${props.initialHour ?? ""}`;
  return <PartnerQuickCreateSheetInner key={resetKey} {...props} />;
}

function PartnerQuickCreateSheetInner({
  onClose,
  timezone,
  initialKind = "todo",
  initialDate,
  initialHour,
  editingTask,
  editingRoutine,
  onCreateTask,
  onUpdateTask,
  onCreateRoutine,
  onUpdateRoutine,
}: PartnerQuickCreateSheetProps) {
  const isEditing = Boolean(editingTask || editingRoutine);
  const resolvedInitialKind: QuickCreateKind = editingTask
    ? "todo"
    : editingRoutine
      ? editingRoutine.kind === "habit"
        ? "habit"
        : "daily_task"
      : initialKind;

  const todayStr = getTodayInTimezone(timezone);
  const tomorrowStr = addDaysToDateStr(todayStr, 1);

  const initialEndHour = (() => {
    if (editingTask?.scheduledEnd) return editingTask.scheduledEnd;
    if (!initialHour) return "";
    return addMinutesToClockTime(initialHour, editingTask?.estimatedDuration ?? DEFAULT_DURATION_MINUTES).time;
  })();

  const [kind, setKind] = useState<QuickCreateKind>(resolvedInitialKind);
  const [title, setTitle] = useState(
    editingTask?.title ?? editingRoutine?.name ?? ""
  );
  const [notes, setNotes] = useState(editingTask?.notes ?? "");
  const [dueDate, setDueDate] = useState<string>(
    editingTask?.dueDate
      ? formatDateOnly(editingTask.dueDate)
      : editingTask
        ? ""
        : (initialDate ?? todayStr)
  );
  const [scheduledStart, setScheduledStart] = useState<string>(
    editingTask?.scheduledStart ?? initialHour ?? ""
  );
  const [scheduledEnd, setScheduledEnd] = useState<string>(initialEndHour);
  const [estimatedDuration, setEstimatedDuration] = useState<number | null>(() => {
    if (editingTask?.estimatedDuration) return editingTask.estimatedDuration;
    if (editingTask?.scheduledStart && editingTask?.scheduledEnd) {
      const diff = diffClockMinutes(editingTask.scheduledStart, editingTask.scheduledEnd);
      if (diff !== null && diff > 0) return diff;
    }
    if (initialHour) return DEFAULT_DURATION_MINUTES;
    return null;
  });
  const [endTimeError, setEndTimeError] = useState<string | null>(null);
  const [clampedHint, setClampedHint] = useState<string | null>(null);
  const endTimeRef = useRef<HTMLInputElement>(null);
  const [priority, setPriority] = useState<number>(editingTask?.priority ?? 2);
  const [shareWithPartner, setShareWithPartner] = useState<boolean>(
    editingTask
      ? editingTask.shareWithPartner
      : editingRoutine
        ? editingRoutine.shareWithPartner
        : true
  );

  // Routine / Habit fields
  const [timeOfDay, setTimeOfDay] = useState<"morning" | "afternoon" | "evening" | "anytime">(
    editingRoutine?.timeOfDay ?? "morning"
  );
  const [specificTime, setSpecificTime] = useState<string>(
    editingRoutine?.specificTime ?? initialHour ?? ""
  );
  const [activeDays, setActiveDays] = useState<string[]>(
    editingRoutine?.activeDays?.length ? [...editingRoutine.activeDays] : [...ALL_DAYS]
  );
  const [habitIcon, setHabitIcon] = useState<string>(
    editingRoutine?.icon ?? "sketch:routine"
  );
  const [habitColor, setHabitColor] = useState<string>(
    editingRoutine?.color ?? "#432E22"
  );
  const [hasCountGoal, setHasCountGoal] = useState<boolean>(
    Boolean(editingRoutine?.targetValue && editingRoutine.targetValue > 1)
  );
  const [targetValue, setTargetValue] = useState<string>(
    String(editingRoutine?.targetValue ?? 8)
  );
  const [unit, setUnit] = useState<string>(editingRoutine?.unit ?? "glasses");
  const [streakGoal, setStreakGoal] = useState<string>(
    editingRoutine?.streakGoal ? String(editingRoutine.streakGoal) : ""
  );
  const [submitting, setSubmitting] = useState(false);

  function toggleDay(day: string) {
    setActiveDays((prev) =>
      prev.includes(day)
        ? prev.length > 1
          ? prev.filter((d) => d !== day)
          : prev
        : [...prev, day]
    );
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

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || submitting) return;

    if (kind === "todo" && scheduledStart && scheduledEnd) {
      const diff = diffClockMinutes(scheduledStart, scheduledEnd);
      if (diff !== null && diff < 0) {
        setScheduledEnd(scheduledStart);
        setEndTimeError("End time was adjusted to match start time. Review and save.");
        endTimeRef.current?.focus();
        return;
      }
    }

    const safeEnd =
      scheduledStart && scheduledEnd
        ? ensureClockEndNotBeforeStart(scheduledStart, scheduledEnd)
        : scheduledEnd || null;

    setSubmitting(true);
    try {
      if (editingTask && onUpdateTask) {
        await onUpdateTask(editingTask.id, {
          title: title.trim(),
          notes: notes.trim() || null,
          dueDate: dueDate ? new Date(`${dueDate}T12:00:00.000Z`).toISOString() : null,
          scheduledStart: scheduledStart || null,
          scheduledEnd: safeEnd,
          estimatedDuration: estimatedDuration ?? null,
          priority,
          shareWithPartner,
        });
      } else if (editingRoutine && onUpdateRoutine) {
        const routineKind: RoutineKindValue = kind === "habit" ? "habit" : "daily_task";
        const parsedTarget =
          kind === "habit" && hasCountGoal ? Math.max(1, parseInt(targetValue, 10) || 1) : null;
        const parsedStreak =
          kind === "habit" && streakGoal ? Math.max(1, parseInt(streakGoal, 10) || 0) : null;

        await onUpdateRoutine(editingRoutine.id, {
          name: title.trim(),
          kind: routineKind,
          timeOfDay,
          specificTime: specificTime || null,
          activeDays,
          streakGoal: parsedStreak,
          icon: habitIcon || null,
          color: kind === "habit" ? habitColor : null,
          targetValue: parsedTarget,
          unit: kind === "habit" && hasCountGoal ? unit.trim() || null : null,
          shareWithPartner,
        });
      } else if (kind === "todo") {
        await onCreateTask({
          title: title.trim(),
          notes: notes.trim() || undefined,
          dueDate: dueDate ? new Date(`${dueDate}T12:00:00.000Z`).toISOString() : null,
          scheduledStart: scheduledStart || null,
          scheduledEnd: safeEnd,
          estimatedDuration: estimatedDuration ?? null,
          priority,
          shareWithPartner,
        });
      } else {
        const routineKind: RoutineKindValue = kind === "habit" ? "habit" : "daily_task";
        const parsedTarget =
          kind === "habit" && hasCountGoal ? Math.max(1, parseInt(targetValue, 10) || 1) : null;
        const parsedStreak =
          kind === "habit" && streakGoal ? Math.max(1, parseInt(streakGoal, 10) || 0) : null;

        await onCreateRoutine({
          name: title.trim(),
          kind: routineKind,
          timeOfDay,
          specificTime: specificTime || null,
          activeDays,
          streakGoal: parsedStreak,
          icon: habitIcon || null,
          color: kind === "habit" ? habitColor : null,
          targetValue: parsedTarget,
          unit: kind === "habit" && hasCountGoal ? unit.trim() || null : null,
          shareWithPartner,
        });
      }

      setTitle("");
      setNotes("");
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save item — please retry");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-sm animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-label={isEditing ? "Edit item" : "Create new item"}
    >
      <div
        className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-[#FAF8F4] dark:bg-[#241C17] shadow-2xl p-5 pb-[max(1.5rem,env(safe-area-inset-bottom,1.5rem))] max-h-[90dvh] overflow-y-auto animate-in slide-in-from-bottom-4 duration-200 partner-theme"
      >
        {/* Header */}
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-bold partner-serif">
            {editingTask
              ? "Edit To-Do"
              : editingRoutine
                ? editingRoutine.kind === "habit"
                  ? "Edit Habit"
                  : "Edit Routine"
                : "New Item"}
          </h2>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close create dialog"
            className="h-9 w-9 rounded-full bg-[#EFEAE1] dark:bg-[#3A2C23] flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50 touch-manipulation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Clear 3-type selector (only shown when creating new item) */}
        {!isEditing && (
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-full bg-[#EFEAE1] dark:bg-[#2F251F] mb-4">
            {[
              { id: "todo" as const, label: "To-Do", icon: CheckCircle2 },
              { id: "daily_task" as const, label: "Routine", icon: Repeat },
              { id: "habit" as const, label: "Habit", icon: Flame },
            ].map((opt) => {
              const active = kind === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setKind(opt.id)}
                  className={cn(
                    "flex items-center justify-center gap-1.5 rounded-full py-2 text-xs font-bold transition-all touch-manipulation",
                    active
                      ? "bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16] shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <opt.icon className="h-3.5 w-3.5" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Title */}
          <div>
            <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1.5">
              {kind === "todo" ? "Task Title" : kind === "daily_task" ? "Routine Name" : "Habit Name"}
            </label>
            <input
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                kind === "todo"
                  ? "e.g. Finish presentation slides"
                  : kind === "daily_task"
                    ? "e.g. Morning tidy up"
                    : "e.g. Drink 8 glasses of water"
              }
              className="w-full rounded-2xl bg-background/70 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-foreground/20"
            />
          </div>

          {kind === "todo" ? (
            <>
              <div>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Description (optional)"
                  className="w-full rounded-2xl bg-background/70 px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-foreground/20"
                />
              </div>

              {/* Date quick chips */}
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1.5">
                  When
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {[
                    { label: "Today", value: todayStr },
                    { label: "Tomorrow", value: tomorrowStr },
                  ].map((chip) => (
                    <button
                      key={chip.label}
                      type="button"
                      onClick={() => setDueDate(chip.value)}
                      className={cn(
                        "rounded-full px-4 py-2 text-xs font-semibold transition-colors touch-manipulation",
                        dueDate === chip.value
                          ? "bg-foreground text-background"
                          : "bg-muted text-foreground hover:bg-muted/80"
                      )}
                    >
                      {chip.label}
                    </button>
                  ))}
                  <label className="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1.5 text-xs font-medium text-foreground cursor-pointer">
                    <Calendar className="h-3.5 w-3.5 text-muted-foreground" />
                    <input
                      type="date"
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                      className="bg-transparent text-xs focus:outline-none"
                    />
                  </label>
                </div>
              </div>

              {/* Optional clock slot for Calendar timeline */}
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1 mb-1">
                      <Clock className="h-3 w-3" /> Start Time (optional)
                    </label>
                    <input
                      type="time"
                      value={scheduledStart}
                      onChange={(e) => handleStartChange(e.target.value)}
                      className="w-full rounded-xl bg-background/70 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-foreground/20"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1 block">
                      End Time
                    </label>
                    <input
                      ref={endTimeRef}
                      type="time"
                      min={scheduledStart || undefined}
                      value={scheduledEnd}
                      onChange={(e) => handleEndChange(e.target.value)}
                      onBlur={handleEndBlur}
                      disabled={!scheduledStart}
                      aria-invalid={endTimeError ? true : undefined}
                      className={cn(
                        "w-full rounded-xl bg-background/70 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-foreground/20 disabled:opacity-50",
                        endTimeError && "ring-2 ring-destructive"
                      )}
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
                  rounded="full"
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

              {/* Priority pills */}
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1.5">
                  Priority
                </label>
                <div className="flex gap-2">
                  {[
                    { val: 1, label: "High", bg: "#E8CFC6", fg: "#6F2F21" },
                    { val: 2, label: "Medium", bg: "#E7DACB", fg: "#6B492D" },
                    { val: 3, label: "Low", bg: "#EAE4DA", fg: "#5C4E44" },
                  ].map((p) => (
                    <button
                      key={p.val}
                      type="button"
                      onClick={() => setPriority(p.val)}
                      className={cn(
                        "flex-1 rounded-full py-2 text-xs font-semibold transition-all touch-manipulation",
                        priority === p.val
                          ? "ring-2 ring-foreground shadow-sm scale-[1.02]"
                          : "opacity-70"
                      )}
                      style={{ backgroundColor: p.bg, color: p.fg }}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <>
              {/* Time of Day */}
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1.5">
                  Time of Day
                </label>
                <div className="grid grid-cols-4 gap-1.5">
                  {(["morning", "afternoon", "evening", "anytime"] as const).map((tod) => (
                    <button
                      key={tod}
                      type="button"
                      onClick={() => setTimeOfDay(tod)}
                      className={cn(
                        "rounded-xl py-2 text-xs font-semibold capitalize transition-colors touch-manipulation",
                        timeOfDay === tod
                          ? "bg-foreground text-background"
                          : "bg-muted text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {tod}
                    </button>
                  ))}
                </div>
              </div>

              {/* Repeat days */}
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1.5">
                  Active Days
                </label>
                <div className="grid grid-cols-7 gap-1">
                  {ALL_DAYS.map((day) => {
                    const active = activeDays.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => toggleDay(day)}
                        className={cn(
                          "rounded-xl py-2 text-[11px] font-bold transition-colors touch-manipulation",
                          active
                            ? "bg-foreground text-background"
                            : "bg-muted text-muted-foreground"
                        )}
                      >
                        {day.slice(0, 1)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
                  Reminder / Timeline Time (optional)
                </label>
                <input
                  type="time"
                  value={specificTime}
                  onChange={(e) => setSpecificTime(e.target.value)}
                  className="w-full rounded-xl bg-background/70 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-foreground/20"
                />
              </div>

              {/* Sketch Character Picker (for both Routines & Habits) */}
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                  Sketch Character
                </p>
                <div className="grid grid-cols-4 gap-2">
                  {SKETCH_OPTIONS.map((opt) => {
                    const selected = habitIcon === opt.storedValue;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setHabitIcon(opt.storedValue)}
                        className={cn(
                          "rounded-2xl p-2 flex flex-col items-center gap-1 transition-all touch-manipulation",
                          selected
                            ? "bg-[#EFEAE1] dark:bg-[#3A2C23] ring-2 ring-[#432E22] dark:ring-[#E7DDD0]"
                            : "bg-[#EFEAE1]/55 dark:bg-[#2F251F]/60 hover:opacity-90"
                        )}
                      >
                        <SketchCharacter scene={opt.key} className="h-10 w-10" />
                        <span className="text-[10px] font-bold">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {kind === "habit" && (
                <>
                  <div>
                    <p className="text-xs font-semibold mb-1.5">Card Shade</p>
                    <div className="flex gap-2">
                      {HABIT_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          aria-label={`Color ${c}`}
                          onClick={() => setHabitColor(c)}
                          className={cn(
                            "h-7 w-7 rounded-full transition-transform",
                            habitColor === c ? "scale-110 ring-2 ring-offset-2 ring-[#432E22]" : ""
                          )}
                          style={{ backgroundColor: c }}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="rounded-2xl bg-background/55 p-3 space-y-2.5">
                    <label className="flex items-center justify-between text-xs font-semibold cursor-pointer">
                      <span>Track a daily count target? (e.g. 8 glasses)</span>
                      <input
                        type="checkbox"
                        checked={hasCountGoal}
                        onChange={(e) => setHasCountGoal(e.target.checked)}
                        className="h-4 w-4 accent-foreground"
                      />
                    </label>
                    {hasCountGoal && (
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="number"
                          min={1}
                          value={targetValue}
                          onChange={(e) => setTargetValue(e.target.value)}
                          placeholder="Target (e.g. 8)"
                          className="rounded-xl bg-background/70 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-foreground/20"
                        />
                        <input
                          type="text"
                          value={unit}
                          onChange={(e) => setUnit(e.target.value)}
                          placeholder="Unit (e.g. pages)"
                          className="rounded-xl bg-background/70 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-foreground/20"
                        />
                      </div>
                    )}
                    <input
                      type="number"
                      min={1}
                      value={streakGoal}
                      onChange={(e) => setStreakGoal(e.target.value)}
                      placeholder="Streak goal in days (optional, e.g. 21)"
                      className="w-full rounded-xl bg-background/70 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-foreground/20"
                    />
                  </div>
                </>
              )}
            </>
          )}

          {/* Clear Visibility Toggle */}
          <div className="flex items-center justify-between rounded-2xl bg-[#EFEAE1] dark:bg-[#2F251F] px-3.5 py-2.5">
            <div>
              <p className="text-xs font-semibold">Visible to Partner</p>
              <p className="text-[11px] text-muted-foreground">
                {shareWithPartner
                  ? "Partner can see this in Both view"
                  : "Private — only shown on your side"}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={shareWithPartner}
              aria-label="Visible to partner"
              onClick={() => setShareWithPartner((v) => !v)}
              className="relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors p-0.5 touch-manipulation"
              style={{ backgroundColor: shareWithPartner ? "#432E22" : "#D8CEC0" }}
            >
              <span
                className={cn(
                  "inline-block h-5 w-5 rounded-full bg-white shadow transition-transform",
                  shareWithPartner ? "translate-x-5" : "translate-x-0"
                )}
              />
            </button>
          </div>

          <button
            type="submit"
            disabled={!title.trim() || submitting}
            className="w-full inline-flex items-center justify-center gap-2 rounded-full espresso-pill py-3.5 text-sm font-bold hover:opacity-95 disabled:opacity-50 transition-all active:scale-[0.99] touch-manipulation"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>
              {submitting
                ? "Saving..."
                : isEditing
                  ? "Save Changes"
                  : kind === "todo"
                    ? "Create To-Do"
                    : kind === "daily_task"
                      ? "Create Routine"
                      : "Create Habit"}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
}
