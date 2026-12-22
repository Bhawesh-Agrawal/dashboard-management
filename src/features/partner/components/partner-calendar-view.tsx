"use client";

import { useMemo, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
  Pencil,
  Plus,
  Sparkles,
  Timer,
  Trash2,
  User,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  addDaysToDateStr,
  formatDateOnly,
  getTimeInTimezone,
  getTodayInTimezone,
} from "@/lib/timezone";
import { cn } from "@/lib/utils";
import { buildCompletionsLookup, isRoutineScheduledOnDate } from "../lib/analytics-pure";
import type {
  PartnerProfileSummary,
  PartnerRoutineCompletionItem,
  PartnerRoutineItem,
  PartnerTaskItem,
} from "../types";
import { PartnerAvatar } from "./partner-avatar";

interface PartnerCalendarViewProps {
  activeProfile: PartnerProfileSummary;
  otherProfile: PartnerProfileSummary;
  tasks: PartnerTaskItem[];
  routines: PartnerRoutineItem[];
  routineCompletions: PartnerRoutineCompletionItem[];
  onToggleTask: (taskId: string) => Promise<void>;
  onDeleteTask: (taskId: string) => Promise<void>;
  onEditTask?: (task: PartnerTaskItem) => void;
  onToggleRoutine: (routineId: string, dateStr?: string, nextValue?: number) => Promise<void>;
  onEditRoutine?: (routine: PartnerRoutineItem) => void;
  onStartFocusTask: (task: PartnerTaskItem) => void;
  onCheer: (targetType: "task" | "routine_completion" | "focus_session", targetId: string) => Promise<void>;
  onOpenCreateAtSlot: (dateStr: string, hourStr?: string) => void;
}

interface CalendarBlock {
  id: string;
  kind: "task" | "routine";
  title: string;
  notes: string | null;
  startHour: number;
  startMin: number;
  endMin: number;
  startLabel: string;
  endLabel: string;
  owner: PartnerProfileSummary;
  isMine: boolean;
  isDone: boolean;
  pastelBg: string;
  accentColor: string;
  rawTask?: PartnerTaskItem;
  rawRoutine?: PartnerRoutineItem;
}

const PASTEL_PALETTE = [
  { bg: "#ECE3D6", accent: "#432E22" }, // Espresso Sand
  { bg: "#E9D9CC", accent: "#9C6B4E" }, // Warm Caramel
  { bg: "#EAE4DC", accent: "#6B574B" }, // Roasted Mocha
  { bg: "#F2ECE3", accent: "#786559" }, // Oat Cream
  { bg: "#E3D6C7", accent: "#5A3D2B" }, // Deep Latte
];

const HOURS = Array.from({ length: 17 }, (_, i) => i + 6); // 6 AM .. 10 PM

function parseClockMinutes(hhmm: string | null | undefined): number | null {
  if (!hhmm) return null;
  const m = hhmm.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}

function formatHourLabel(hour: number): string {
  const suffix = hour >= 12 ? "PM" : "AM";
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${String(h12).padStart(2, "0")}:00 ${suffix}`;
}

function formatTime12(hhmm: string): string {
  const mins = parseClockMinutes(hhmm);
  if (mins === null) return hhmm;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

function getWeekDays(anchorDateStr: string): string[] {
  const [y, m, d] = anchorDateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay(); // 0=Sun..6=Sat
  const mondayOffset = dow === 0 ? -6 : 1 - dow;
  const monday = addDaysToDateStr(anchorDateStr, mondayOffset);
  return Array.from({ length: 7 }, (_, i) => addDaysToDateStr(monday, i));
}

export function PartnerCalendarView({
  activeProfile,
  otherProfile,
  tasks,
  routines,
  routineCompletions,
  onToggleTask,
  onDeleteTask,
  onEditTask,
  onToggleRoutine,
  onEditRoutine,
  onStartFocusTask,
  onCheer,
  onOpenCreateAtSlot,
}: PartnerCalendarViewProps) {
  const todayStr = getTodayInTimezone(activeProfile.timezone);
  const currentTime = getTimeInTimezone(activeProfile.timezone);

  const [selectedDate, setSelectedDate] = useState(todayStr);
  const [weekAnchor, setWeekAnchor] = useState(todayStr);
  const [viewMode, setViewMode] = useState<"timeline" | "month">("timeline");
  const [filter, setFilter] = useState<"mine" | "both">("both");
  const [selectedBlock, setSelectedBlock] = useState<CalendarBlock | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  async function runBlockAction(key: string, fn: () => Promise<void>, fallbackMsg: string) {
    if (busyAction) return;
    setBusyAction(key);
    try {
      await fn();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : fallbackMsg);
    } finally {
      setBusyAction(null);
    }
  }

  const completionsByRoutine = useMemo(
    () => buildCompletionsLookup(routineCompletions),
    [routineCompletions]
  );

  const weekDays = useMemo(() => getWeekDays(weekAnchor), [weekAnchor]);

  const matchesOwnership = (slot: "primary" | "partner") => {
    if (filter === "both") return true;
    return slot === activeProfile.slot;
  };

  // Date dots across the visible week
  const eventCountByDate = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of tasks) {
      if (!matchesOwnership(t.ownerSlot) || !t.dueDate) continue;
      const key = formatDateOnly(t.dueDate);
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, filter, activeProfile.slot, otherProfile.slot]);

  // Blocks for selectedDate
  const { timedBlocks, allDayTasks } = useMemo(() => {
    const blocks: CalendarBlock[] = [];
    const unscheduled: PartnerTaskItem[] = [];
    let colorIdx = 0;

    for (const t of tasks) {
      if (!matchesOwnership(t.ownerSlot)) continue;
      const dueKey = t.dueDate ? formatDateOnly(t.dueDate) : null;
      if (dueKey !== selectedDate) continue;

      const startM = parseClockMinutes(t.scheduledStart);
      if (startM === null) {
        unscheduled.push(t);
        continue;
      }

      const endM = parseClockMinutes(t.scheduledEnd) ?? startM + (t.estimatedDuration ?? 45);
      const pal = PASTEL_PALETTE[colorIdx % PASTEL_PALETTE.length];
      colorIdx += 1;
      const isMine = t.ownerSlot === activeProfile.slot;
      blocks.push({
        id: `t-${t.id}`,
        kind: "task",
        title: t.title,
        notes: t.notes,
        startHour: Math.floor(startM / 60),
        startMin: startM,
        endMin: Math.max(startM + 30, endM),
        startLabel: formatTime12(t.scheduledStart!),
        endLabel: t.scheduledEnd
          ? formatTime12(t.scheduledEnd)
          : formatTime12(`${String(Math.floor(endM / 60)).padStart(2, "0")}:${String(endM % 60).padStart(2, "0")}`),
        owner: isMine ? activeProfile : otherProfile,
        isMine,
        isDone: t.status === "done",
        pastelBg: pal.bg,
        accentColor: pal.accent,
        rawTask: t,
      });
    }

    for (const r of routines) {
      if (!matchesOwnership(r.ownerSlot)) continue;
      if (!isRoutineScheduledOnDate(r, selectedDate)) continue;
      const startM = parseClockMinutes(r.specificTime);
      if (startM === null) continue;
      const pal = PASTEL_PALETTE[colorIdx % PASTEL_PALETTE.length];
      colorIdx += 1;
      const isMine = r.ownerSlot === activeProfile.slot;
      const target = Math.max(1, r.targetValue ?? 1);
      const isDone = (completionsByRoutine.get(r.id)?.get(selectedDate) ?? 0) >= target;
      blocks.push({
        id: `r-${r.id}`,
        kind: "routine",
        title: r.name,
        notes: r.kind === "habit" ? "Daily Habit" : "Daily Routine",
        startHour: Math.floor(startM / 60),
        startMin: startM,
        endMin: startM + 30,
        startLabel: formatTime12(r.specificTime!),
        endLabel: "",
        owner: isMine ? activeProfile : otherProfile,
        isMine,
        isDone,
        pastelBg: pal.bg,
        accentColor: pal.accent,
        rawRoutine: r,
      });
    }

    blocks.sort((a, b) => a.startMin - b.startMin);
    return { timedBlocks: blocks, allDayTasks: unscheduled };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, routines, completionsByRoutine, selectedDate, filter, activeProfile, otherProfile]);

  const monthGridDays = useMemo(() => {
    const [y, m] = selectedDate.split("-").map(Number);
    const first = new Date(Date.UTC(y, m - 1, 1));
    const startOffset = first.getUTCDay() === 0 ? -6 : 1 - first.getUTCDay();
    const gridStart = addDaysToDateStr(formatDateOnly(first), startOffset);
    return Array.from({ length: 35 }, (_, i) => addDaysToDateStr(gridStart, i));
  }, [selectedDate]);

  const headerMonthLabel = useMemo(() => {
    const [y, m, d] = selectedDate.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
  }, [selectedDate]);

  return (
    <div className="space-y-4 min-w-0">
      {/* Header & Controls */}
      <div className="rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-4 sm:p-5 space-y-3 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xl font-bold partner-serif">{headerMonthLabel}</h2>
            <p className="text-xs font-medium text-muted-foreground">
              {selectedDate === todayStr ? "Today" : selectedDate}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <div
              className="flex items-center p-1 rounded-2xl bg-[#FAF8F4] dark:bg-[#1B1410] shrink-0"
              role="group"
              aria-label="Filter mine or both"
            >
              <button
                type="button"
                onClick={() => setFilter("mine")}
                title="Only my items"
                aria-label="Show only my items"
                aria-pressed={filter === "mine"}
                className={cn(
                  "h-7 w-7 rounded-xl flex items-center justify-center transition-all touch-manipulation",
                  filter === "mine"
                    ? "bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16] shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <User className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setFilter("both")}
                title={`Mine and ${otherProfile.displayName}`}
                aria-label="Show both mine and partner items"
                aria-pressed={filter === "both"}
                className={cn(
                  "h-7 w-7 rounded-xl flex items-center justify-center transition-all touch-manipulation",
                  filter === "both"
                    ? "bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16] shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Users className="h-3.5 w-3.5" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedDate(todayStr);
                setWeekAnchor(todayStr);
              }}
              className="rounded-full bg-[#FAF8F4] dark:bg-[#3A2C23] px-3 py-1.5 text-xs font-bold hover:opacity-90 transition-opacity touch-manipulation"
            >
              Today
            </button>
            <div className="flex p-0.5 rounded-full bg-[#FAF8F4] dark:bg-[#1B1410]">
              {(["timeline", "month"] as const).map((vm) => (
                <button
                  key={vm}
                  type="button"
                  onClick={() => setViewMode(vm)}
                  className={cn(
                    "rounded-full px-3 py-1 text-xs font-bold capitalize transition-all touch-manipulation",
                    viewMode === vm
                      ? "bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16] shadow-xs"
                      : "text-muted-foreground"
                  )}
                >
                  {vm}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Week Strip (Mockup #1 & #4) */}
        {viewMode === "timeline" && (
          <div className="flex items-center gap-1 pt-1">
            <button
              type="button"
              aria-label="Previous week"
              onClick={() => setWeekAnchor((w) => addDaysToDateStr(w, -7))}
              className="h-9 w-7 rounded-full flex items-center justify-center text-muted-foreground hover:bg-muted shrink-0 touch-manipulation"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <div className="grid grid-cols-7 gap-1 flex-1">
              {weekDays.map((ds) => {
                const [y, m, d] = ds.split("-").map(Number);
                const dt = new Date(Date.UTC(y, m - 1, d));
                const dayShort = dt.toLocaleDateString("en-US", {
                  weekday: "short",
                  timeZone: "UTC",
                });
                const isSelected = ds === selectedDate;
                const isToday = ds === todayStr;
                const hasItems = (eventCountByDate.get(ds) ?? 0) > 0;

                return (
                  <button
                    key={ds}
                    type="button"
                    onClick={() => setSelectedDate(ds)}
                    className={cn(
                      "flex flex-col items-center justify-center rounded-2xl py-2 transition-all duration-200 touch-manipulation active:scale-95",
                      isSelected
                        ? "bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16] shadow-xs scale-[1.03]"
                        : isToday
                          ? "bg-[#FAF8F4] dark:bg-[#3A2C23] font-semibold"
                          : "hover:bg-[#FAF8F4]/60 dark:hover:bg-[#3A2C23]/60"
                    )}
                  >
                    <span
                      className={cn(
                        "text-[10px] font-medium",
                        isSelected ? "opacity-80" : "text-muted-foreground"
                      )}
                    >
                      {dayShort}
                    </span>
                    <span className="text-sm font-bold tabular-nums mt-0.5">{d}</span>
                    <span
                      className="h-1.5 w-1.5 rounded-full mt-0.5"
                      style={{
                        backgroundColor: hasItems
                          ? isSelected
                            ? "currentColor"
                            : "#9C6B4E"
                          : "transparent",
                      }}
                    />
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              aria-label="Next week"
              onClick={() => setWeekAnchor((w) => addDaysToDateStr(w, 7))}
              className="h-9 w-7 rounded-full flex items-center justify-center text-muted-foreground hover:bg-muted shrink-0 touch-manipulation"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      {/* Month Grid View */}
      {viewMode === "month" ? (
        <div className="rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-4">
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-muted-foreground mb-2">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
              <span key={d}>{d}</span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {monthGridDays.map((ds) => {
              const dayNum = parseInt(ds.slice(8, 10), 10);
              const inMonth = ds.slice(0, 7) === selectedDate.slice(0, 7);
              const isSelected = ds === selectedDate;
              const count = eventCountByDate.get(ds) ?? 0;

              return (
                <button
                  key={ds}
                  type="button"
                  onClick={() => {
                    setSelectedDate(ds);
                    setWeekAnchor(ds);
                    setViewMode("timeline");
                  }}
                  className={cn(
                    "flex flex-col items-center justify-center rounded-2xl py-2.5 text-xs transition-all touch-manipulation",
                    !inMonth && "opacity-35",
                    isSelected
                      ? "bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16] font-bold shadow-xs"
                      : ds === todayStr
                        ? "bg-[#FAF8F4] dark:bg-[#3A2C23] font-bold"
                        : "hover:bg-[#FAF8F4]/70"
                  )}
                >
                  <span>{dayNum}</span>
                  <span
                    className="mt-1 h-1.5 w-1.5 rounded-full"
                    style={{
                      backgroundColor:
                        count > 0 ? (isSelected ? "currentColor" : "#9C6B4E") : "transparent",
                    }}
                  />
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <>
          {/* Unscheduled / All-day To-Dos for Selected Date */}
          {allDayTasks.length > 0 && (
            <div className="rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-3.5 space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Due this day (no fixed hour)
              </p>
              <div className="flex flex-wrap gap-1.5">
                {allDayTasks.map((t) => {
                  const isMine = t.ownerSlot === activeProfile.slot;
                  const owner = isMine ? activeProfile : otherProfile;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      disabled={!isMine || busyAction === `task:${t.id}`}
                      onClick={() =>
                        isMine &&
                        void runBlockAction(
                          `task:${t.id}`,
                          () => onToggleTask(t.id),
                          "Could not update task"
                        )
                      }
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full bg-[#FAF8F4] dark:bg-[#3A2C23] px-3 py-1.5 text-xs font-bold transition-all disabled:opacity-60 touch-manipulation",
                        t.status === "done" && "opacity-60 line-through"
                      )}
                    >
                      {busyAction === `task:${t.id}` ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <PartnerAvatar
                          name={owner.displayName}
                          avatarUrl={owner.avatarUrl}
                          color={owner.identityColor}
                          size="xs"
                        />
                      )}
                      <span>{t.title}</span>
                      {t.status === "done" && <Check className="h-3 w-3 text-foreground" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Vertical Hourly Timeline (Mockup #1 & #4) */}
          <div className="rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-3.5 sm:p-4 space-y-1 overflow-hidden">
            {HOURS.map((hour) => {
              const hourBlocks = timedBlocks.filter((b) => b.startHour === hour);
              const showLiveLine =
                selectedDate === todayStr && currentTime.hour === hour;
              const hourStr = `${String(hour).padStart(2, "0")}:00`;

              return (
                <div key={hour} className="relative">
                  {showLiveLine && (
                    <div className="flex items-center gap-2 py-1 z-10 relative">
                      <span className="rounded-full bg-foreground text-background px-2 py-0.5 text-[10px] font-bold tabular-nums shrink-0">
                        {formatTime12(currentTime.timeStr)}
                      </span>
                      <div className="h-[2px] flex-1 rounded-full bg-foreground/70" />
                    </div>
                  )}

                  <div className="flex items-stretch gap-2 min-h-[54px] py-1">
                    <span className="w-14 sm:w-16 shrink-0 text-[10px] sm:text-[11px] font-medium text-muted-foreground tabular-nums pt-1">
                      {formatHourLabel(hour)}
                    </span>

                    <div className="flex-1 min-w-0 pt-1.5 space-y-2">
                      {hourBlocks.length === 0 ? (
                        <button
                          type="button"
                          onClick={() => onOpenCreateAtSlot(selectedDate, hourStr)}
                          className="w-full h-9 rounded-xl hover:bg-background/35 flex items-center justify-end pr-2 text-transparent hover:text-muted-foreground transition-colors touch-manipulation"
                          aria-label={`Add item at ${formatHourLabel(hour)}`}
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      ) : (
                        hourBlocks.map((block) => (
                          <button
                            key={block.id}
                            type="button"
                            onClick={() => setSelectedBlock(block)}
                            className={cn(
                              "w-full text-left rounded-2xl p-3 transition-all duration-150 active:scale-[0.98] shadow-xs touch-manipulation",
                              block.isDone && "opacity-65"
                            )}
                            style={{
                              backgroundColor: block.pastelBg,
                            }}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-start gap-2.5 min-w-0">
                                <span
                                  className="mt-1 h-7 w-1 rounded-full shrink-0"
                                  style={{ backgroundColor: block.accentColor }}
                                />
                                <div className="min-w-0">
                                  <p
                                    className={cn(
                                      "text-sm font-bold text-zinc-900 truncate",
                                      block.isDone && "line-through"
                                    )}
                                  >
                                    {block.title}
                                  </p>
                                  <p className="text-[11px] font-medium text-zinc-700 flex items-center gap-1 mt-0.5">
                                    <Clock className="h-3 w-3" />
                                    <span>
                                      {block.startLabel}
                                      {block.endLabel ? ` – ${block.endLabel}` : ""}
                                    </span>
                                  </p>
                                </div>
                              </div>
                              <PartnerAvatar
                                name={block.owner.displayName}
                                avatarUrl={block.owner.avatarUrl}
                                color={block.owner.identityColor}
                                size="xs"
                              />
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Detail Slide-Up Sheet (Mockup #4 right screen) */}
      {selectedBlock && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Scheduled item details"
        >
          <div className="w-full max-w-md rounded-t-3xl sm:rounded-3xl glass-surface p-5 pb-[max(1.5rem,env(safe-area-inset-bottom,1.5rem))] space-y-4 animate-in slide-in-from-bottom-4 duration-200 partner-theme">
            <div className="flex items-center justify-between">
              <span className="rounded-full bg-foreground text-background px-3 py-1 text-xs font-bold tabular-nums">
                {selectedBlock.startLabel}
                {selectedBlock.endLabel ? ` – ${selectedBlock.endLabel}` : ""}
              </span>
              <button
                type="button"
                aria-label="Close detail sheet"
                onClick={() => setSelectedBlock(null)}
                className="h-9 w-9 rounded-full bg-muted flex items-center justify-center text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <h3 className="text-xl font-bold tracking-tight">{selectedBlock.title}</h3>
              {selectedBlock.notes && (
                <p className="text-sm text-muted-foreground mt-1">{selectedBlock.notes}</p>
              )}
            </div>

            <div className="flex items-center gap-2.5 rounded-2xl bg-muted/60 px-3.5 py-2.5">
              <PartnerAvatar
                name={selectedBlock.owner.displayName}
                avatarUrl={selectedBlock.owner.avatarUrl}
                color={selectedBlock.owner.identityColor}
                size="sm"
              />
              <div>
                <p className="text-xs font-semibold">{selectedBlock.owner.displayName}</p>
                <p className="text-[11px] text-muted-foreground">
                  {selectedBlock.isDone ? "Completed" : "Scheduled"}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {selectedBlock.isMine && selectedBlock.rawTask && (
                <>
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() =>
                      void runBlockAction(
                        "modal-toggle-task",
                        async () => {
                          await onToggleTask(selectedBlock.rawTask!.id);
                          setSelectedBlock(null);
                        },
                        "Could not update task"
                      )
                    }
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-full bg-foreground text-background py-3 text-xs font-semibold disabled:opacity-60 touch-manipulation"
                  >
                    {busyAction === "modal-toggle-task" && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    <span>
                      {busyAction === "modal-toggle-task"
                        ? "Saving..."
                        : selectedBlock.isDone
                          ? "Reopen Task"
                          : "Mark Done ✓"}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => {
                      const t = selectedBlock.rawTask!;
                      setSelectedBlock(null);
                      onStartFocusTask(t);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full px-4 py-3 text-xs font-bold espresso-pill disabled:opacity-60 touch-manipulation"
                  >
                    <Timer className="h-3.5 w-3.5" />
                    <span>Focus</span>
                  </button>
                  {onEditTask && (
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      aria-label="Edit task"
                      onClick={() => {
                        const t = selectedBlock.rawTask!;
                        setSelectedBlock(null);
                        onEditTask(t);
                      }}
                      className="h-10 w-10 rounded-full bg-background/70 flex items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-50 touch-manipulation"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    aria-label="Delete task"
                    onClick={() =>
                      void runBlockAction(
                        "modal-delete-task",
                        async () => {
                          await onDeleteTask(selectedBlock.rawTask!.id);
                          setSelectedBlock(null);
                        },
                        "Could not delete task"
                      )
                    }
                    className="h-10 w-10 rounded-full bg-background/70 flex items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-50 touch-manipulation"
                  >
                    {busyAction === "modal-delete-task" ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Trash2 className="h-4 w-4" />
                    )}
                  </button>
                </>
              )}

              {selectedBlock.isMine && selectedBlock.rawRoutine && (
                <div className="flex items-center gap-2 w-full">
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() =>
                      void runBlockAction(
                        "modal-toggle-routine",
                        async () => {
                          await onToggleRoutine(
                            selectedBlock.rawRoutine!.id,
                            selectedDate,
                            selectedBlock.isDone ? 0 : 1
                          );
                          setSelectedBlock(null);
                        },
                        "Could not update routine"
                      )
                    }
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-full bg-foreground text-background py-3 text-xs font-semibold disabled:opacity-60 touch-manipulation"
                  >
                    {busyAction === "modal-toggle-routine" && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    <span>
                      {busyAction === "modal-toggle-routine"
                        ? "Saving..."
                        : selectedBlock.isDone
                          ? "Undo Completion"
                          : "Mark Completed ✓"}
                    </span>
                  </button>
                  {onEditRoutine && (
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      aria-label="Edit routine"
                      onClick={() => {
                        const r = selectedBlock.rawRoutine!;
                        setSelectedBlock(null);
                        onEditRoutine(r);
                      }}
                      className="h-10 w-10 rounded-full bg-background/70 flex items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-50 touch-manipulation"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                  )}
                </div>
              )}

              {!selectedBlock.isMine && selectedBlock.rawTask && (
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() =>
                    void runBlockAction(
                      "modal-cheer",
                      async () => {
                        await onCheer("task", selectedBlock.rawTask!.id);
                        setSelectedBlock(null);
                      },
                      "Could not send cheer"
                    )
                  }
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-full py-3 text-xs font-semibold text-white disabled:opacity-60 touch-manipulation"
                  style={{ backgroundColor: "#F06A4E" }}
                >
                  {busyAction === "modal-cheer" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {busyAction === "modal-cheer"
                      ? "Sending..."
                      : `Send Cheer to ${selectedBlock.owner.displayName}`}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
