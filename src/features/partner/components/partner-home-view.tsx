"use client";

import { useMemo, useState } from "react";
import {
  CalendarClock,
  Check,
  Clock,
  Code2,
  Eye,
  EyeOff,
  Flame,
  Loader2,
  Pencil,
  Plus,
  Sparkles,
  Timer,
  Trash2,
  User,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { addDaysToDateStr, formatDateOnly, getTodayInTimezone } from "@/lib/timezone";
import { cn } from "@/lib/utils";
import {
  buildCompletionsLookup,
  computePersonDailySummary,
  computeRoutineStreakAndWeekDots,
  isRoutineScheduledOnDate,
} from "../lib/analytics-pure";
import type {
  PartnerDsaActivityItem,
  PartnerFocusSessionItem,
  PartnerProfileSummary,
  PartnerRoutineCompletionItem,
  PartnerRoutineItem,
  PartnerTaskItem,
} from "../types";
import { PartnerAvatar } from "./partner-avatar";
import { PartnerLiveBanner } from "./partner-live-banner";
import type { QuickCreateKind } from "./partner-quick-create-sheet";
import { SketchCharacter, resolveSketchKey } from "./sketch-illustrations";

type HomeOwnershipScope = "mine" | "both";
type HomeStatusFilter = "left" | "completed" | "upcoming";

interface PartnerHomeViewProps {
  activeProfile: PartnerProfileSummary;
  otherProfile: PartnerProfileSummary;
  partnerConnected?: boolean;
  tasks: PartnerTaskItem[];
  routines: PartnerRoutineItem[];
  routineCompletions: PartnerRoutineCompletionItem[];
  focusSessions: PartnerFocusSessionItem[];
  dsaActivity?: PartnerDsaActivityItem[];
  livePartnerSession: PartnerFocusSessionItem | null;
  onToggleTask: (taskId: string) => Promise<void>;
  onToggleTaskShare: (taskId: string, nextShare: boolean) => Promise<void>;
  onDeleteTask: (taskId: string) => Promise<void>;
  onEditTask?: (task: PartnerTaskItem) => void;
  onToggleRoutine: (routineId: string, dateStr?: string, nextValue?: number) => Promise<void>;
  onDeleteRoutine: (routineId: string) => Promise<void>;
  onEditRoutine?: (routine: PartnerRoutineItem) => void;
  onStartFocusTask: (task: PartnerTaskItem) => void;
  onStartFocusRoutine?: (routine: PartnerRoutineItem) => void;
  onOpenRoutineDetail?: (routine: PartnerRoutineItem) => void;
  onCheer: (
    targetType: "task" | "routine_completion" | "focus_session",
    targetId: string
  ) => Promise<void>;
  onOpenCreate: (kind: QuickCreateKind) => void;
  onOpenFocusPage?: () => void;
  onOpenSettings?: () => void;
}

const PRIORITY_STYLE: Record<number, { label: string; bg: string; fg: string }> = {
  1: { label: "High", bg: "#E8CFC6", fg: "#6F2F21" },
  2: { label: "Med", bg: "#E7DACB", fg: "#6B492D" },
  3: { label: "Low", bg: "#EAE4DA", fg: "#5C4E44" },
  4: { label: "Low", bg: "#EAE4DA", fg: "#5C4E44" },
};

const TOD_ORDER: Record<string, number> = {
  morning: 0,
  afternoon: 1,
  evening: 2,
  anytime: 3,
};

/**
 * Compact HabitBox-inspired dual-tone brown dot grid (14 days) or bar strip
 * embedded directly inside Habit bento cards.
 */
function HabitMiniMatrix({
  routine,
  compMap,
  anchorDateStr,
}: {
  routine: PartnerRoutineItem;
  compMap: Map<string, number>;
  anchorDateStr: string;
}) {
  const target = Math.max(1, routine.targetValue ?? 1);
  const days = useMemo(() => {
    return Array.from({ length: 14 }, (_, idx) => {
      const ds = addDaysToDateStr(anchorDateStr, idx - 13);
      const val = compMap.get(ds) ?? 0;
      const ratio = Math.min(1, val / target);
      return { ds, val, ratio, isToday: ds === anchorDateStr };
    });
  }, [anchorDateStr, compMap, target]);

  if (target > 1) {
    // Bar chart variant for quantified habits (e.g. glasses, pages)
    return (
      <div className="grid grid-cols-7 gap-1 items-end h-7 pt-1" aria-hidden="true">
        {days.slice(-7).map((d) => {
          const pct = Math.max(18, Math.round(d.ratio * 100));
          return (
            <div
              key={d.ds}
              className="h-full flex items-end rounded-sm bg-[#DFD7CB] dark:bg-[#382C25] overflow-hidden"
            >
              <div
                className="w-full rounded-sm transition-all duration-300"
                style={{
                  height: `${pct}%`,
                  backgroundColor:
                    d.ratio >= 1
                      ? "#432E22"
                      : d.ratio > 0
                        ? "#9C6B4E"
                        : "transparent",
                }}
              />
            </div>
          );
        })}
      </div>
    );
  }

  // 2x7 GitHub-style dot matrix in warm shades of brown
  return (
    <div className="grid grid-cols-7 gap-1 pt-0.5" aria-hidden="true">
      {days.map((d) => (
        <span
          key={d.ds}
          className={cn(
            "h-2.5 w-full rounded-[3px] transition-colors",
            d.isToday && d.ratio === 0 && "ring-1 ring-[#432E22]/35 dark:ring-[#FAF8F4]/35"
          )}
          style={{
            backgroundColor:
              d.ratio >= 1
                ? "var(--espresso-deep, #432E22)"
                : d.ratio > 0
                  ? "var(--espresso-caramel, #9C6B4E)"
                  : "var(--espresso-latte, #D8CEC0)",
          }}
        />
      ))}
    </div>
  );
}

export function PartnerHomeView({
  activeProfile,
  otherProfile,
  partnerConnected = true,
  tasks,
  routines,
  routineCompletions,
  focusSessions,
  dsaActivity = [],
  livePartnerSession,
  onToggleTask,
  onToggleTaskShare,
  onDeleteTask,
  onEditTask,
  onToggleRoutine,
  onDeleteRoutine,
  onEditRoutine,
  onStartFocusTask,
  onStartFocusRoutine,
  onOpenRoutineDetail,
  onCheer,
  onOpenCreate,
  onOpenFocusPage,
  onOpenSettings,
}: PartnerHomeViewProps) {
  const todayStr = getTodayInTimezone(activeProfile.timezone);
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [scope, setScope] = useState<HomeOwnershipScope>(
    partnerConnected ? "both" : "mine"
  );
  const [statusFilter, setStatusFilter] = useState<HomeStatusFilter>("left");
  const [cheeredIds, setCheeredIds] = useState<Set<string>>(() => new Set());
  const [busyKeys, setBusyKeys] = useState<Set<string>>(() => new Set());

  async function runItemAction(
    key: string,
    fn: () => Promise<void>,
    fallbackMsg: string
  ) {
    if (busyKeys.has(key)) return;
    setBusyKeys((prev) => new Set(prev).add(key));
    try {
      await fn();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : fallbackMsg);
    } finally {
      setBusyKeys((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  }

  const effectiveScope: HomeOwnershipScope = partnerConnected ? scope : "mine";
  const completionsByRoutine = useMemo(
    () => buildCompletionsLookup(routineCompletions),
    [routineCompletions]
  );

  // 5-day centered strip around today (matching mockup Su 10 Mo 11 Tu 12 We 13 Th 14)
  const dateStrip = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const ds = addDaysToDateStr(todayStr, i - 2);
      const [y, m, d] = ds.split("-").map(Number);
      const weekday = new Date(Date.UTC(y, m - 1, d))
        .toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" })
        .slice(0, 2);
      return { ds, weekday, dayNum: d, isToday: ds === todayStr };
    });
  }, [todayStr]);

  const matchesScope = (ownerSlot: "primary" | "partner") => {
    if (effectiveScope === "both") return true;
    return ownerSlot === activeProfile.slot;
  };

  const scopedTasks = useMemo(
    () => tasks.filter((t) => matchesScope(t.ownerSlot)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tasks, effectiveScope, activeProfile.slot]
  );

  const leftTodos = useMemo(
    () =>
      scopedTasks.filter((t) => {
        if (t.status !== "open") return false;
        const dueKey = t.dueDate ? formatDateOnly(t.dueDate) : null;
        return !dueKey || dueKey <= selectedDate;
      }),
    [scopedTasks, selectedDate]
  );

  const completedTodos = useMemo(
    () =>
      scopedTasks.filter((t) => {
        if (t.status !== "done") return false;
        const compKey = t.completedAt
          ? getTodayInTimezone(activeProfile.timezone, new Date(t.completedAt))
          : null;
        const dueKey = t.dueDate ? formatDateOnly(t.dueDate) : null;
        return compKey === selectedDate || dueKey === selectedDate;
      }),
    [scopedTasks, activeProfile.timezone, selectedDate]
  );

  const upcomingTodos = useMemo(
    () =>
      scopedTasks
        .filter((t) => {
          if (t.status !== "open" || !t.dueDate) return false;
          return formatDateOnly(t.dueDate) > selectedDate;
        })
        .sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? "")),
    [scopedTasks, selectedDate]
  );

  // Scheduled Daily Routines & Habits for selectedDate
  const scheduledRoutinesAndHabits = useMemo(
    () =>
      routines
        .filter(
          (r) =>
            matchesScope(r.ownerSlot) && isRoutineScheduledOnDate(r, selectedDate)
        )
        .sort((a, b) => {
          if (a.kind !== b.kind) return a.kind === "habit" ? -1 : 1;
          return (TOD_ORDER[a.timeOfDay] ?? 3) - (TOD_ORDER[b.timeOfDay] ?? 3);
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [routines, effectiveScope, selectedDate, activeProfile.slot]
  );

  const unscheduledRoutinesAndHabits = useMemo(
    () =>
      routines
        .filter(
          (r) =>
            matchesScope(r.ownerSlot) && !isRoutineScheduledOnDate(r, selectedDate)
        )
        .sort((a, b) => (TOD_ORDER[a.timeOfDay] ?? 3) - (TOD_ORDER[b.timeOfDay] ?? 3)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [routines, effectiveScope, selectedDate, activeProfile.slot]
  );

  const displayedRoutinesAndHabits = useMemo(() => {
    if (statusFilter === "upcoming") return unscheduledRoutinesAndHabits;
    return scheduledRoutinesAndHabits.filter((r) => {
      const target = Math.max(1, r.targetValue ?? 1);
      const isDone = (completionsByRoutine.get(r.id)?.get(selectedDate) ?? 0) >= target;
      return statusFilter === "completed" ? isDone : !isDone;
    });
  }, [
    statusFilter,
    scheduledRoutinesAndHabits,
    unscheduledRoutinesAndHabits,
    completionsByRoutine,
    selectedDate,
  ]);

  const doneRoutineHabitCount = useMemo(
    () =>
      scheduledRoutinesAndHabits.filter((r) => {
        const target = Math.max(1, r.targetValue ?? 1);
        return (completionsByRoutine.get(r.id)?.get(selectedDate) ?? 0) >= target;
      }).length,
    [scheduledRoutinesAndHabits, completionsByRoutine, selectedDate]
  );

  const summary = useMemo(() => {
    const scopedRoutines = routines.filter((r) => matchesScope(r.ownerSlot));
    const scopedFocus = focusSessions.filter((fs) => matchesScope(fs.ownerSlot));
    return computePersonDailySummary({
      dateStr: selectedDate,
      timezone: activeProfile.timezone,
      tasks: scopedTasks,
      routines: scopedRoutines,
      completionsByRoutine,
      focusSessions: scopedFocus,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    scopedTasks,
    routines,
    focusSessions,
    effectiveScope,
    selectedDate,
    activeProfile.timezone,
    completionsByRoutine,
  ]);

  // Featured "TODAY'S MISSION" card (Image 1 inspired)
  const missionTask = useMemo(() => {
    const myOpen = leftTodos.filter((t) => t.ownerSlot === activeProfile.slot);
    return myOpen[0] ?? leftTodos[0] ?? null;
  }, [leftTodos, activeProfile.slot]);

  const missionRoutine = useMemo(() => {
    if (missionTask) return null;
    const myLeft = scheduledRoutinesAndHabits.find((r) => {
      const target = Math.max(1, r.targetValue ?? 1);
      const done = (completionsByRoutine.get(r.id)?.get(selectedDate) ?? 0) >= target;
      return r.ownerSlot === activeProfile.slot && !done;
    });
    return myLeft ?? scheduledRoutinesAndHabits[0] ?? null;
  }, [
    missionTask,
    scheduledRoutinesAndHabits,
    completionsByRoutine,
    selectedDate,
    activeProfile.slot,
  ]);

  const missionTitle =
    missionTask?.title ??
    missionRoutine?.name ??
    "All caught up for today!";
  const missionSketch = resolveSketchKey(
    missionTitle,
    missionRoutine?.icon ?? null
  );
  const missionStreak = missionRoutine
    ? computeRoutineStreakAndWeekDots(
        missionRoutine,
        completionsByRoutine.get(missionRoutine.id) ?? new Map(),
        selectedDate
      ).currentStreak
    : 0;

  const displayedTodos =
    statusFilter === "left"
      ? leftTodos
      : statusFilter === "completed"
        ? completedTodos
        : upcomingTodos;

  async function handleCheerItem(
    targetType: "task" | "routine_completion" | "focus_session",
    targetId: string
  ) {
    const key = `cheer:${targetId}`;
    if (busyKeys.has(key)) return;
    setBusyKeys((prev) => new Set(prev).add(key));
    try {
      await onCheer(targetType, targetId);
      setCheeredIds((prev) => new Set(prev).add(targetId));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send cheer");
    } finally {
      setBusyKeys((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  }

  return (
    <div className="space-y-5 min-w-0">
      {/* Live Partner Focus Pill */}
      {partnerConnected && (
        <PartnerLiveBanner
          partner={otherProfile}
          liveSession={livePartnerSession}
          onCheer={(sid) => handleCheerItem("focus_session", sid)}
          onOpenFocus={onOpenFocusPage}
        />
      )}

      {!partnerConnected && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] px-4 py-3">
          <p className="text-xs font-medium text-muted-foreground">
            Solo mode active. Connect a partner anytime to share streaks &amp; focus.
          </p>
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold espresso-pill"
            >
              Add Partner
            </button>
          )}
        </div>
      )}

      {/* ─── WEEK DATE STRIP + PARTNER SCOPE SWAP (IMAGE 1 TOP) ───────── */}
      <div className="flex items-center justify-between gap-2">
        <div className="grid grid-cols-7 gap-1 flex-1 min-w-0">
          {dateStrip.map((item) => {
            const active = item.ds === selectedDate;
            return (
              <button
                key={item.ds}
                type="button"
                onClick={() => setSelectedDate(item.ds)}
                className={cn(
                  "flex flex-col items-center justify-center rounded-2xl py-2 transition-all touch-manipulation",
                  active
                    ? "bg-[#FAF8F4] dark:bg-[#3A2C23] shadow-sm scale-[1.03]"
                    : "hover:bg-[#EFEAE1]/70 dark:hover:bg-[#271E19]/60"
                )}
              >
                <span className="text-[10px] font-semibold text-muted-foreground">
                  {item.weekday}
                </span>
                <span
                  className={cn(
                    "text-sm font-bold tabular-nums mt-0.5",
                    active ? "text-foreground" : "text-foreground/75"
                  )}
                >
                  {item.dayNum}
                </span>
              </button>
            );
          })}
        </div>

        {/* 2-Option User / Users Icon Swap */}
        {partnerConnected && (
          <div
            className="flex items-center p-1 rounded-2xl bg-[#EFEAE1] dark:bg-[#271E19] shrink-0"
            role="group"
            aria-label="Filter mine or both"
          >
            <button
              type="button"
              onClick={() => setScope("mine")}
              title="Only my items"
              aria-label="Show only my items"
              aria-pressed={effectiveScope === "mine"}
              className={cn(
                "h-8 w-8 rounded-xl flex items-center justify-center transition-all touch-manipulation",
                effectiveScope === "mine"
                  ? "bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16] shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <User className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setScope("both")}
              title={`Mine and ${otherProfile.displayName}`}
              aria-label="Show both mine and partner items"
              aria-pressed={effectiveScope === "both"}
              className={cn(
                "h-8 w-8 rounded-xl flex items-center justify-center transition-all touch-manipulation",
                effectiveScope === "both"
                  ? "bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16] shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Users className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      {/* ─── TODAY'S MISSION HERO CARD (IMAGE 1 STYLE) ──────────────── */}
      <section className="rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-5 flex items-center justify-between gap-4 overflow-hidden">
        <div className="min-w-0 flex-1 space-y-2.5">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
            {selectedDate === todayStr ? "Today's Mission" : `Focus for ${selectedDate}`}
          </p>
          <h1 className="text-xl sm:text-2xl font-bold partner-serif text-foreground leading-snug break-words">
            {missionTitle}
          </h1>

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {missionTask ? (
              <>
                {missionTask.ownerSlot === activeProfile.slot && (
                  <button
                    type="button"
                    disabled={busyKeys.has(`task-toggle:${missionTask.id}`)}
                    onClick={() =>
                      void runItemAction(
                        `task-toggle:${missionTask.id}`,
                        () => onToggleTask(missionTask.id),
                        "Could not complete task"
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold espresso-pill transition-transform active:scale-95 disabled:opacity-60 touch-manipulation"
                  >
                    {busyKeys.has(`task-toggle:${missionTask.id}`) ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="h-3.5 w-3.5" />
                    )}
                    <span>Complete</span>
                  </button>
                )}
                {missionTask.ownerSlot === activeProfile.slot && (
                  <button
                    type="button"
                    onClick={() => onStartFocusTask(missionTask)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#FAF8F4] dark:bg-[#3A2C23] px-3.5 py-1.5 text-xs font-bold text-foreground transition-transform active:scale-95 touch-manipulation"
                  >
                    <Timer className="h-3.5 w-3.5" />
                    <span>Focus</span>
                  </button>
                )}
              </>
            ) : missionRoutine ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold espresso-pill">
                  <Flame className="h-3.5 w-3.5" />
                  <span>{missionStreak} days</span>
                </span>
                {missionRoutine.ownerSlot === activeProfile.slot && onStartFocusRoutine && (
                  <button
                    type="button"
                    onClick={() => onStartFocusRoutine(missionRoutine)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#FAF8F4] dark:bg-[#3A2C23] px-3.5 py-1.5 text-xs font-bold text-foreground transition-transform active:scale-95 touch-manipulation"
                  >
                    <Timer className="h-3.5 w-3.5" />
                    <span>Focus</span>
                  </button>
                )}
              </div>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold espresso-pill">
                <Check className="h-3.5 w-3.5" />
                <span>{summary.totalDone} completed</span>
              </span>
            )}
            <span className="text-[11px] font-semibold text-muted-foreground">
              {summary.focusMinutes}m focused
            </span>
          </div>
        </div>

        <SketchCharacter
          scene={missionSketch}
          className="h-24 w-24 sm:h-28 sm:w-28 shrink-0"
        />
      </section>

      {/* ─── CLEAN STATUS FILTER PILLS: LEFT / DONE / UPCOMING ─────── */}
      <div
        className="grid grid-cols-3 gap-1.5 p-1 rounded-full bg-[#EFEAE1] dark:bg-[#271E19]"
        role="tablist"
        aria-label="Task status filter"
      >
        {[
          { id: "left" as const, label: `Left (${summary.totalLeft})` },
          { id: "completed" as const, label: `Done (${summary.totalDone})` },
          { id: "upcoming" as const, label: `Upcoming (${upcomingTodos.length})` },
        ].map((tab) => {
          const active = statusFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setStatusFilter(tab.id)}
              className={cn(
                "rounded-full py-2 px-2 text-xs font-bold truncate transition-all touch-manipulation",
                active
                  ? "bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16] shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Responsive 2-col layout on desktop, clean vertical flow on mobile */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* ─── DAILY HABITS & ROUTINES 2x2 BENTO GRID (IMAGE 1 + 3) ───── */}
        <section className="space-y-3 lg:col-span-6 min-w-0">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="text-lg font-bold partner-serif">Daily Habits &amp; Routines</h2>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs font-semibold text-muted-foreground tabular-nums">
                {doneRoutineHabitCount}/{scheduledRoutinesAndHabits.length} done
              </span>
              <button
                type="button"
                onClick={() => onOpenCreate("habit")}
                className="inline-flex items-center gap-1 rounded-full bg-[#EFEAE1] dark:bg-[#271E19] px-3 py-1.5 text-xs font-bold text-foreground hover:opacity-85 active:scale-95 transition-all touch-manipulation"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add</span>
              </button>
            </div>
          </div>

          {displayedRoutinesAndHabits.length === 0 ? (
            <div className="rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-6 text-center">
              <p className="text-sm font-bold text-foreground">
                {statusFilter === "left"
                  ? "All routines & habits done!"
                  : statusFilter === "completed"
                    ? "None completed yet today."
                    : "All routines & habits are active today."}
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                Tap + Add to build a daily habit or routine.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {displayedRoutinesAndHabits.map((item) => {
                const isMine = item.ownerSlot === activeProfile.slot;
                const owner = isMine ? activeProfile : otherProfile;
                const compMap = completionsByRoutine.get(item.id) ?? new Map<string, number>();
                const { currentStreak, completedToday, todayValue } =
                  computeRoutineStreakAndWeekDots(item, compMap, selectedDate);
                const target = Math.max(1, item.targetValue ?? 1);
                const scene = resolveSketchKey(item.name, item.icon);
                const isHabit = item.kind === "habit";

                return (
                  <div
                    key={item.id}
                    className={cn(
                      "rounded-3xl p-3.5 flex flex-col justify-between gap-2.5 transition-all overflow-hidden min-w-0",
                      completedToday
                        ? "bg-[#FAF8F4] dark:bg-[#32261F] shadow-xs"
                        : "bg-[#EFEAE1] dark:bg-[#271E19]"
                    )}
                  >
                    {/* Header: Title + Sketch Character (tap to open individual detail page) */}
                    {onOpenRoutineDetail ? (
                      <button
                        type="button"
                        onClick={() => onOpenRoutineDetail(item)}
                        className="flex items-start justify-between gap-1.5 min-w-0 text-left hover:opacity-85 transition-opacity touch-manipulation"
                      >
                        <div className="min-w-0 flex-1">
                          <p
                            className={cn(
                              "text-sm sm:text-base font-bold partner-serif leading-tight break-words",
                              completedToday && "line-through text-muted-foreground"
                            )}
                          >
                            {item.name}
                          </p>
                          <p className="text-[11px] font-medium text-muted-foreground mt-1 truncate capitalize">
                            {target > 1
                              ? `${todayValue}/${target} ${item.unit || ""}`
                              : item.specificTime
                                ? item.specificTime
                                : item.timeOfDay}
                          </p>
                        </div>
                        <SketchCharacter scene={scene} className="h-12 w-12 shrink-0" />
                      </button>
                    ) : (
                      <div className="flex items-start justify-between gap-1.5 min-w-0">
                        <div className="min-w-0 flex-1">
                          <p
                            className={cn(
                              "text-sm sm:text-base font-bold partner-serif leading-tight break-words",
                              completedToday && "line-through text-muted-foreground"
                            )}
                          >
                            {item.name}
                          </p>
                          <p className="text-[11px] font-medium text-muted-foreground mt-1 truncate capitalize">
                            {target > 1
                              ? `${todayValue}/${target} ${item.unit || ""}`
                              : item.specificTime
                                ? item.specificTime
                                : item.timeOfDay}
                          </p>
                        </div>
                        <SketchCharacter scene={scene} className="h-12 w-12 shrink-0" />
                      </div>
                    )}

                    {/* Mini HabitBox-style dual-tone brown matrix */}
                    {isHabit && (
                      <HabitMiniMatrix
                        routine={item}
                        compMap={compMap}
                        anchorDateStr={selectedDate}
                      />
                    )}

                    {/* Bottom Action Bar */}
                    <div className="flex items-center justify-between gap-1 pt-0.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <PartnerAvatar
                          name={owner.displayName}
                          avatarUrl={owner.avatarUrl}
                          color={owner.identityColor}
                          size="xs"
                        />
                        <span className="text-[11px] font-bold text-muted-foreground truncate">
                          {currentStreak > 0 ? `${currentStreak}d` : isHabit ? "Habit" : "Routine"}
                        </span>
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0">
                        {isMine && onStartFocusRoutine && (
                          <button
                            type="button"
                            onClick={() => onStartFocusRoutine(item)}
                            aria-label={`Start focus timer for "${item.name}"`}
                            title="Start focus timer"
                            className="h-7 w-7 rounded-full flex items-center justify-center text-muted-foreground hover:bg-black/5 dark:hover:bg-white/10 touch-manipulation"
                          >
                            <Timer className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {isMine && onEditRoutine && (
                          <button
                            type="button"
                            onClick={() => onEditRoutine(item)}
                            aria-label={`Edit "${item.name}"`}
                            className="h-7 w-7 rounded-full flex items-center justify-center text-muted-foreground hover:bg-black/5 dark:hover:bg-white/10 touch-manipulation"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                        )}
                        {isMine && (
                          <button
                            type="button"
                            disabled={busyKeys.has(`routine-del:${item.id}`)}
                            onClick={() =>
                              void runItemAction(
                                `routine-del:${item.id}`,
                                () => onDeleteRoutine(item.id),
                                "Could not delete item"
                              )
                            }
                            aria-label={`Delete "${item.name}"`}
                            className="h-7 w-7 rounded-full flex items-center justify-center text-muted-foreground hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-50 touch-manipulation"
                          >
                            {busyKeys.has(`routine-del:${item.id}`) ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Trash2 className="h-3 w-3" />
                            )}
                          </button>
                        )}
                        {statusFilter !== "upcoming" && isMine && (
                          <button
                            type="button"
                            disabled={busyKeys.has(`routine-toggle:${item.id}`)}
                            onClick={() => {
                              const next =
                                target > 1
                                  ? todayValue >= target
                                    ? 0
                                    : todayValue + 1
                                  : completedToday
                                    ? 0
                                    : 1;
                              void runItemAction(
                                `routine-toggle:${item.id}`,
                                () => onToggleRoutine(item.id, selectedDate, next),
                                "Could not update routine"
                              );
                            }}
                            aria-label={
                              completedToday
                                ? `Undo "${item.name}"`
                                : `Complete "${item.name}"`
                            }
                            className={cn(
                              "h-7 px-2.5 rounded-full text-[11px] font-bold flex items-center justify-center transition-transform active:scale-95 disabled:opacity-60 touch-manipulation",
                              completedToday
                                ? "bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16]"
                                : "bg-[#FAF8F4] text-foreground dark:bg-[#3A2C23]"
                            )}
                          >
                            {busyKeys.has(`routine-toggle:${item.id}`) ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : completedToday ? (
                              <Check className="h-3.5 w-3.5" strokeWidth={2.8} />
                            ) : target > 1 ? (
                              "+1"
                            ) : (
                              "Done"
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* ─── TO-DOS SECTION ──────────────────────────────────────── */}
        <section className="space-y-3 lg:col-span-6 min-w-0">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="text-lg font-bold partner-serif">To-Dos</h2>
              <span className="rounded-full bg-[#EFEAE1] dark:bg-[#271E19] px-2.5 py-0.5 text-[11px] font-bold text-muted-foreground">
                {displayedTodos.length}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onOpenCreate("todo")}
              className="inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-bold espresso-pill active:scale-95 transition-all touch-manipulation shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add</span>
            </button>
          </div>

          {displayedTodos.length === 0 ? (
            <div className="rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-6 text-center">
              <p className="text-sm font-bold text-foreground">
                {statusFilter === "left"
                  ? "No To-Dos left!"
                  : statusFilter === "completed"
                    ? "No completed To-Dos yet"
                    : "No upcoming To-Dos scheduled"}
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                Tap + Add to create a To-Do you can track in Focus.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {displayedTodos.map((task) => {
                const isMine = task.ownerSlot === activeProfile.slot;
                const owner = isMine ? activeProfile : otherProfile;
                const pStyle = PRIORITY_STYLE[task.priority] ?? PRIORITY_STYLE[2];
                const cheered = cheeredIds.has(task.id);
                const isDone = task.status === "done";
                const sketch = resolveSketchKey(task.title, null);

                return (
                  <div
                    key={task.id}
                    className={cn(
                      "rounded-3xl p-4 transition-all overflow-hidden",
                      isDone
                        ? "bg-[#FAF8F4] dark:bg-[#231B16] opacity-85"
                        : "bg-[#EFEAE1] dark:bg-[#271E19]"
                    )}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <button
                        type="button"
                        disabled={!isMine || busyKeys.has(`task-toggle:${task.id}`)}
                        onClick={() =>
                          void runItemAction(
                            `task-toggle:${task.id}`,
                            () => onToggleTask(task.id),
                            "Could not update task"
                          )
                        }
                        aria-label={
                          isMine
                            ? isDone
                              ? `Reopen "${task.title}"`
                              : `Mark "${task.title}" done`
                            : `${owner.displayName}'s task`
                        }
                        className={cn(
                          "mt-0.5 h-6 w-6 rounded-full flex items-center justify-center shrink-0 transition-colors disabled:opacity-60 touch-manipulation",
                          isDone
                            ? "bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16]"
                            : isMine
                              ? "border-2 border-[#432E22]/35 hover:border-[#432E22] dark:border-[#FAF8F4]/35 cursor-pointer bg-[#FAF8F4]/70 dark:bg-transparent"
                              : "border-2 border-[#D8CEC0] opacity-50 cursor-default"
                        )}
                      >
                        {busyKeys.has(`task-toggle:${task.id}`) ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          isDone && <Check className="h-3.5 w-3.5" strokeWidth={3} />
                        )}
                      </button>

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <p
                            className={cn(
                              "text-sm sm:text-[15px] font-bold leading-snug break-words min-w-0",
                              isDone ? "line-through text-muted-foreground" : "text-foreground"
                            )}
                          >
                            {task.title}
                          </p>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <SketchCharacter scene={sketch} className="h-8 w-8" />
                            <PartnerAvatar
                              name={owner.displayName}
                              avatarUrl={owner.avatarUrl}
                              color={owner.identityColor}
                              size="xs"
                            />
                          </div>
                        </div>

                        {task.notes && (
                          <p className="text-xs text-muted-foreground line-clamp-2 break-words">
                            {task.notes}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <span
                            className="rounded-full px-2.5 py-0.5 text-[10px] font-extrabold"
                            style={{ backgroundColor: pStyle.bg, color: pStyle.fg }}
                          >
                            {pStyle.label}
                          </span>
                          {task.dueDate && statusFilter === "upcoming" && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#FAF8F4]/75 dark:bg-black/25 px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                              <CalendarClock className="h-2.5 w-2.5" />
                              {formatDateOnly(task.dueDate)}
                            </span>
                          )}
                          {task.scheduledStart && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#FAF8F4]/75 dark:bg-black/25 px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                              <Clock className="h-2.5 w-2.5" />
                              {task.scheduledStart}
                              {task.scheduledEnd ? `–${task.scheduledEnd}` : ""}
                            </span>
                          )}
                          {task.focusedMinutes > 0 && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#FAF8F4]/85 dark:bg-black/25 px-2 py-0.5 text-[10px] font-bold text-foreground">
                              <Timer className="h-2.5 w-2.5" />
                              {task.focusedMinutes}m focused
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {isMine ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-1">
                        {!isDone ? (
                          <button
                            type="button"
                            onClick={() => onStartFocusTask(task)}
                            className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold espresso-pill transition-transform active:scale-95 touch-manipulation"
                          >
                            <Timer className="h-3.5 w-3.5" />
                            <span>Focus on this</span>
                          </button>
                        ) : (
                          <span className="text-[11px] font-bold text-muted-foreground">
                            Completed ✓
                          </span>
                        )}

                        <div className="flex items-center gap-1">
                          {onEditTask && (
                            <button
                              type="button"
                              onClick={() => onEditTask(task)}
                              title={`Edit "${task.title}"`}
                              aria-label={`Edit "${task.title}"`}
                              className="h-8 w-8 rounded-full flex items-center justify-center text-muted-foreground hover:bg-black/5 dark:hover:bg-white/10 hover:text-foreground transition-colors touch-manipulation"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyKeys.has(`task-share:${task.id}`)}
                            onClick={() =>
                              void runItemAction(
                                `task-share:${task.id}`,
                                () => onToggleTaskShare(task.id, !task.shareWithPartner),
                                "Could not update sharing setting"
                              )
                            }
                            title={
                              task.shareWithPartner
                                ? "Visible to partner (tap to make private)"
                                : "Private (tap to share with partner)"
                            }
                            aria-label={
                              task.shareWithPartner
                                ? "Hide task from partner"
                                : "Share task with partner"
                            }
                            className="h-8 w-8 rounded-full flex items-center justify-center text-muted-foreground hover:bg-black/5 dark:hover:bg-white/10 hover:text-foreground transition-colors disabled:opacity-50 touch-manipulation"
                          >
                            {busyKeys.has(`task-share:${task.id}`) ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : task.shareWithPartner ? (
                              <Eye className="h-3.5 w-3.5" />
                            ) : (
                              <EyeOff className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={busyKeys.has(`task-del:${task.id}`)}
                            onClick={() =>
                              void runItemAction(
                                `task-del:${task.id}`,
                                () => onDeleteTask(task.id),
                                "Could not delete task"
                              )
                            }
                            aria-label={`Delete "${task.title}"`}
                            className="h-8 w-8 rounded-full flex items-center justify-center text-muted-foreground hover:bg-black/5 dark:hover:bg-white/10 hover:text-foreground transition-colors disabled:opacity-50 touch-manipulation"
                          >
                            {busyKeys.has(`task-del:${task.id}`) ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                    ) : (
                      isDone && (
                        <div className="flex justify-end mt-2.5 pt-1">
                          <button
                            type="button"
                            disabled={cheered || busyKeys.has(`cheer:${task.id}`)}
                            onClick={() => void handleCheerItem("task", task.id)}
                            className="inline-flex items-center gap-1 rounded-full bg-[#FAF8F4] dark:bg-[#3A2C23] px-3 py-1 text-[11px] font-bold transition-colors disabled:opacity-60 touch-manipulation"
                          >
                            {busyKeys.has(`cheer:${task.id}`) ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Sparkles className="h-3 w-3" />
                            )}
                            <span>{cheered ? "Cheered" : "Cheer"}</span>
                          </button>
                        </div>
                      )
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {(() => {
            const scopedDsaForDay = dsaActivity.filter(
              (a) =>
                a.attemptDate === selectedDate && matchesScope(a.ownerSlot)
            );
            if (scopedDsaForDay.length === 0) return null;
            return (
              <div className="rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-4 space-y-2.5 mt-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Code2 className="h-4 w-4 text-[#8C5E3C]" />
                    <h3 className="text-sm font-bold partner-serif">
                      DSA Practice
                    </h3>
                  </div>
                  <span className="rounded-full bg-[#FAF8F4] dark:bg-[#1B1410] px-2.5 py-0.5 text-[11px] font-bold text-muted-foreground">
                    {scopedDsaForDay.length}{" "}
                    {scopedDsaForDay.length === 1 ? "attempt" : "attempts"}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {scopedDsaForDay.slice(0, 6).map((item) => {
                    const owner =
                      item.ownerSlot === activeProfile.slot
                        ? activeProfile
                        : otherProfile;
                    return (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2.5 rounded-2xl bg-[#FAF8F4] dark:bg-[#2F251F] px-3 py-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <PartnerAvatar
                            name={owner.displayName}
                            avatarUrl={owner.avatarUrl}
                            color={owner.identityColor}
                            size="xs"
                          />
                          <span className="text-xs font-bold truncate">
                            {item.problemTitle}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0 text-[10px] font-bold text-muted-foreground">
                          {item.difficulty && (
                            <span className="rounded-full bg-[#EFEAE1] dark:bg-[#1B1410] px-2 py-0.5 capitalize">
                              {item.difficulty}
                            </span>
                          )}
                          <span className="rounded-full bg-[#EFEAE1] dark:bg-[#1B1410] px-2 py-0.5 tabular-nums">
                            {item.timeSpentMin}m
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}
        </section>
      </div>
    </div>
  );
}
