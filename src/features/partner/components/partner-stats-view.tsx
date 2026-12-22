"use client";

import { useMemo, useState } from "react";
import {
  BarChart3,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Code2,
  Flame,
  Loader2,
  Sparkles,
  Target,
  Timer,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { addDaysToDateStr, getTodayInTimezone } from "@/lib/timezone";
import { cn } from "@/lib/utils";
import {
  buildCompletionsLookup,
  computePartnerHeatmaps,
  computePersonDailySummary,
  type HeatmapCategoryFilter,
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
import { SketchCharacter, resolveSketchKey } from "./sketch-illustrations";
import { WeeklyFocusHoursCard } from "@/features/focus/components/weekly-focus-hours-card";
import { MonthlyActivityHeatmap } from "@/components/shared/monthly-activity-heatmap";
import {
  formatHeatmapDateLabel,
  formatMonthHeading,
  shiftMonthKey,
} from "@/lib/activity-heatmap";

interface PartnerStatsViewProps {
  activeProfile: PartnerProfileSummary;
  otherProfile: PartnerProfileSummary;
  partnerConnected?: boolean;
  tasks: PartnerTaskItem[];
  routines: PartnerRoutineItem[];
  routineCompletions: PartnerRoutineCompletionItem[];
  focusSessions: PartnerFocusSessionItem[];
  dsaActivity?: PartnerDsaActivityItem[];
  onOpenSettings?: () => void;
  onCheer: (
    targetType: "task" | "routine_completion" | "focus_session",
    targetId: string
  ) => Promise<void>;
}

// Warm dual-tone shades of espresso, caramel & latte for GitHub-style heatmaps
const HEATMAP_STEPS_PRIMARY: readonly [string, string, string, string, string] = [
  "rgba(120,101,89,0.16)",
  "#E5D8C8",
  "#C7A889",
  "#8C5E3C",
  "#432E22",
];
const HEATMAP_STEPS_PARTNER: readonly [string, string, string, string, string] = [
  "rgba(120,101,89,0.16)",
  "#EBD6C9",
  "#D49F7E",
  "#A96444",
  "#6B3721",
];
const HEATMAP_STEPS_DUO: readonly [string, string, string, string, string] = [
  "rgba(120,101,89,0.16)",
  "#E5D8C8",
  "#B58E6D",
  "#6D4B37",
  "#3B261B",
];

function formatBreakdownLine(b: {
  todos: number;
  routines: number;
  habits: number;
  focusMinutes: number;
  dsa?: number;
}): string {
  const dsaCount = b.dsa ?? 0;
  const parts = [
    `${b.todos} To-Dos`,
    `${b.routines + b.habits} Habits`,
    `${b.focusMinutes}m focus`,
  ];
  if (dsaCount > 0) parts.push(`${dsaCount} DSA`);
  return parts.join(" · ");
}

function GoalRing({
  label,
  current,
  target,
  unit,
  color,
}: {
  label: string;
  current: number;
  target: number;
  unit?: string;
  color: string;
}) {
  const pct = target > 0 ? Math.min(100, Math.round((current / target) * 100)) : 0;
  const r = 24;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - pct / 100);

  return (
    <div className="flex flex-col items-center rounded-2xl bg-[#FAF8F4] dark:bg-[#2F251F] p-3 text-center">
      <div className="relative h-14 w-14 flex items-center justify-center">
        <svg className="h-full w-full -rotate-90" viewBox="0 0 60 60">
          <circle
            cx="30"
            cy="30"
            r={r}
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.12"
            strokeWidth="6"
          />
          <circle
            cx="30"
            cy="30"
            r={r}
            fill="none"
            stroke={color}
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={offset}
            className="transition-[stroke-dashoffset] duration-500"
          />
        </svg>
        <span className="absolute text-[11px] font-extrabold tabular-nums">{pct}%</span>
      </div>
      <p className="text-xs font-bold mt-1.5">{label}</p>
      <p className="text-[11px] font-medium text-muted-foreground tabular-nums">
        {current}/{target}
        {unit ? ` ${unit}` : ""}
      </p>
    </div>
  );
}

export function PartnerStatsView({
  activeProfile,
  otherProfile,
  partnerConnected = true,
  tasks,
  routines,
  routineCompletions,
  focusSessions,
  dsaActivity = [],
  onOpenSettings,
  onCheer,
}: PartnerStatsViewProps) {
  const myTodayStr = getTodayInTimezone(activeProfile.timezone);
  const partnerTodayStr = getTodayInTimezone(otherProfile.timezone);
  const currentMonthKey = myTodayStr.slice(0, 7);
  const earliestMonthKey = shiftMonthKey(currentMonthKey, -5);
  const [range, setRange] = useState<"today" | "7d" | "30d">("today");
  const [heatmapMode, setHeatmapMode] = useState<"split" | "duo">("split");
  const [heatmapMonthKey, setHeatmapMonthKey] = useState<string>(currentMonthKey);
  const [heatmapCategory, setHeatmapCategory] = useState<HeatmapCategoryFilter>("all");
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [weeklyFocusScope, setWeeklyFocusScope] = useState<"mine" | "partner" | "both">("mine");
  const [cheered, setCheered] = useState(false);
  const [cheering, setCheering] = useState(false);

  const canGoPrevMonth = heatmapMonthKey > earliestMonthKey;
  const canGoNextMonth = heatmapMonthKey < currentMonthKey;

  const shiftHeatmapMonth = (delta: number) => {
    const nextKey = shiftMonthKey(heatmapMonthKey, delta);
    if (nextKey < earliestMonthKey || nextKey > currentMonthKey) return;
    setHeatmapMonthKey(nextKey);
    setSelectedDay(nextKey === currentMonthKey ? myTodayStr : `${nextKey}-01`);
  };
  const partnerSlot: "primary" | "partner" =
    activeProfile.slot === "primary" ? "partner" : "primary";

  const completionsByRoutine = useMemo(
    () => buildCompletionsLookup(routineCompletions),
    [routineCompletions]
  );

  const myTasks = useMemo(
    () => tasks.filter((t) => t.ownerSlot === activeProfile.slot),
    [tasks, activeProfile.slot]
  );
  const partnerTasks = useMemo(
    () => tasks.filter((t) => t.ownerSlot === partnerSlot),
    [tasks, partnerSlot]
  );
  const myRoutines = useMemo(
    () => routines.filter((r) => r.ownerSlot === activeProfile.slot),
    [routines, activeProfile.slot]
  );
  const partnerRoutines = useMemo(
    () => routines.filter((r) => r.ownerSlot === partnerSlot),
    [routines, partnerSlot]
  );
  const myFocus = useMemo(
    () => focusSessions.filter((f) => f.ownerSlot === activeProfile.slot),
    [focusSessions, activeProfile.slot]
  );
  const partnerFocus = useMemo(
    () => focusSessions.filter((f) => f.ownerSlot === partnerSlot),
    [focusSessions, partnerSlot]
  );

  const myToday = useMemo(
    () =>
      computePersonDailySummary({
        dateStr: myTodayStr,
        timezone: activeProfile.timezone,
        tasks: myTasks,
        routines: myRoutines,
        completionsByRoutine,
        focusSessions: myFocus,
      }),
    [myTodayStr, activeProfile.timezone, myTasks, myRoutines, completionsByRoutine, myFocus]
  );

  const partnerToday = useMemo(
    () =>
      computePersonDailySummary({
        dateStr: partnerTodayStr,
        timezone: otherProfile.timezone,
        tasks: partnerTasks,
        routines: partnerRoutines,
        completionsByRoutine,
        focusSessions: partnerFocus,
      }),
    [partnerTodayStr, otherProfile.timezone, partnerTasks, partnerRoutines, completionsByRoutine, partnerFocus]
  );

  const myDsaActivity = useMemo(
    () => dsaActivity.filter((a) => a.ownerSlot === activeProfile.slot),
    [dsaActivity, activeProfile.slot]
  );
  const partnerDsaActivity = useMemo(
    () => dsaActivity.filter((a) => a.ownerSlot === partnerSlot),
    [dsaActivity, partnerSlot]
  );

  const heatmaps = useMemo(
    () =>
      computePartnerHeatmaps({
        todayStr: myTodayStr,
        partnerTodayStr,
        windowDays: 185,
        myTimezone: activeProfile.timezone,
        partnerTimezone: otherProfile.timezone,
        category: heatmapCategory,
        myTasks,
        partnerTasks,
        myRoutines,
        partnerRoutines,
        completions: routineCompletions,
        myFocusSessions: myFocus,
        partnerFocusSessions: partnerFocus,
        myDsaActivity,
        partnerDsaActivity,
      }),
    [
      myTodayStr,
      partnerTodayStr,
      activeProfile.timezone,
      otherProfile.timezone,
      heatmapCategory,
      myTasks,
      partnerTasks,
      myRoutines,
      partnerRoutines,
      routineCompletions,
      myFocus,
      partnerFocus,
      myDsaActivity,
      partnerDsaActivity,
    ]
  );

  const windowStats = useMemo(() => {
    const daysCount = range === "today" ? 1 : range === "7d" ? 7 : 30;
    const aggregate = (hm: typeof heatmaps.mine, today: string) => {
      let todos = 0;
      let routinesCount = 0;
      let habits = 0;
      let focusMinutes = 0;
      for (let i = 0; i < daysCount; i++) {
        const ds = addDaysToDateStr(today, -i);
        const b = hm.breakdown[ds];
        if (!b) continue;
        todos += b.todos;
        routinesCount += b.routines;
        habits += b.habits;
        focusMinutes += b.focusMinutes;
      }
      return {
        completed: todos + routinesCount + habits,
        todos,
        routines: routinesCount,
        habits,
        focusMinutes,
      };
    };

    return {
      mine: aggregate(heatmaps.mine, myTodayStr),
      partner: aggregate(heatmaps.partner, myTodayStr),
    };
  }, [range, heatmaps, myTodayStr]);

  const weeklyRhythm = useMemo(() => {
    const days = Array.from({ length: 7 }, (_, i) => {
      const ds = addDaysToDateStr(myTodayStr, i - 6);
      const [y, m, d] = ds.split("-").map(Number);
      const label = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
        weekday: "short",
        timeZone: "UTC",
      });
      const myB = heatmaps.mine.breakdown[ds];
      const partB = heatmaps.partner.breakdown[ds];
      const myCount = myB ? myB.todos + myB.routines + myB.habits : 0;
      const partnerCount = partB ? partB.todos + partB.routines + partB.habits : 0;
      return { ds, label, myCount, partnerCount, isToday: ds === myTodayStr };
    });
    const peak = Math.max(1, ...days.map((d) => Math.max(d.myCount, d.partnerCount)));
    return { days, peak };
  }, [heatmaps, myTodayStr]);

  // HabitBox-style visual breakdown per habit (last 28 days grid in shades of brown)
  const habitBoxDays = useMemo(() => {
    return Array.from({ length: 28 }, (_, i) => addDaysToDateStr(myTodayStr, i - 27));
  }, [myTodayStr]);

  const myHabits = useMemo(
    () => myRoutines.filter((r) => r.kind === "habit"),
    [myRoutines]
  );

  const inspectedDay = selectedDay || myTodayStr;
  const myDayBreak = heatmaps.mine.breakdown[inspectedDay] ?? {
    todos: 0,
    routines: 0,
    habits: 0,
    focusMinutes: 0,
    total: 0,
  };
  const partnerDayBreak = heatmaps.partner.breakdown[inspectedDay] ?? {
    todos: 0,
    routines: 0,
    habits: 0,
    focusMinutes: 0,
    total: 0,
  };

  return (
    <div className="space-y-5 min-w-0">
      {/* Range Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold partner-serif">
            Daily Momentum
          </h2>
          <p className="text-xs font-medium text-muted-foreground">
            Consistency, one small habit at a time
          </p>
        </div>
        <div className="flex p-1 rounded-full bg-[#EFEAE1] dark:bg-[#271E19]">
          {[
            { id: "today" as const, label: "Today" },
            { id: "7d" as const, label: "7D" },
            { id: "30d" as const, label: "30D" },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setRange(opt.id)}
              className={cn(
                "rounded-full px-3.5 py-1.5 text-xs font-bold transition-all touch-manipulation",
                range === opt.id
                  ? "bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16] shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* 2x2 Warm Sand & Espresso Summary KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-muted-foreground">Completed</span>
            <span className="h-8 w-8 rounded-xl flex items-center justify-center bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16]">
              <CheckCircle2 className="h-4 w-4" />
            </span>
          </div>
          <p className="text-2xl sm:text-3xl font-bold partner-serif tabular-nums mt-2">
            {windowStats.mine.completed}
          </p>
          <p className="text-[11px] font-medium text-muted-foreground mt-0.5 truncate">
            {windowStats.mine.todos} To-Dos · {windowStats.mine.routines + windowStats.mine.habits} Habits
          </p>
        </div>

        <div className="rounded-3xl bg-[#EBE4D9] dark:bg-[#2C221C] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-muted-foreground">Focus Time</span>
            <span className="h-8 w-8 rounded-xl flex items-center justify-center bg-[#9C6B4E] text-[#FAF8F4]">
              <Timer className="h-4 w-4" />
            </span>
          </div>
          <p className="text-2xl sm:text-3xl font-bold partner-serif tabular-nums mt-2">
            {windowStats.mine.focusMinutes >= 60
              ? `${Math.floor(windowStats.mine.focusMinutes / 60)}h ${windowStats.mine.focusMinutes % 60}m`
              : `${windowStats.mine.focusMinutes}m`}
          </p>
          <p className="text-[11px] font-medium text-muted-foreground mt-0.5 truncate">
            Goal: {activeProfile.dailyFocusGoalMin}m/day
          </p>
        </div>

        <div className="rounded-3xl bg-[#F3EFE8] dark:bg-[#231B16] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-muted-foreground">Daily Streak</span>
            <span className="h-8 w-8 rounded-xl flex items-center justify-center bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16]">
              <Flame className="h-4 w-4" />
            </span>
          </div>
          <p className="text-2xl sm:text-3xl font-bold partner-serif tabular-nums mt-2">
            {heatmaps.mine.currentStreak}d
          </p>
          <p className="text-[11px] font-medium text-muted-foreground mt-0.5 truncate">
            Best: {heatmaps.mine.longestStreak}d
          </p>
        </div>

        <div className="rounded-3xl bg-[#EDE6DC] dark:bg-[#29201A] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-muted-foreground">Left Today</span>
            <span className="h-8 w-8 rounded-xl flex items-center justify-center bg-[#786559] text-[#FAF8F4]">
              <Target className="h-4 w-4" />
            </span>
          </div>
          <p className="text-2xl sm:text-3xl font-bold partner-serif tabular-nums mt-2">
            {myToday.totalLeft}
          </p>
          <p className="text-[11px] font-medium text-muted-foreground mt-0.5 truncate">
            {myToday.todosLeft} To-Dos · {myToday.routinesLeft + myToday.habitsLeft} Habits
          </p>
        </div>
      </div>

      {/* Weekly Focus Hours Balance Widget (Mon-Sun + Total + Daily Avg) */}
      {(() => {
        const effectiveScope = partnerConnected ? weeklyFocusScope : "mine";
        const scopedSessions =
          effectiveScope === "mine"
            ? myFocus
            : effectiveScope === "partner"
              ? partnerFocus
              : focusSessions;
        const barColor =
          effectiveScope === "partner"
            ? "#B26E4D"
            : effectiveScope === "both"
              ? "#6D4B37"
              : "#9C6B4E";
        return (
          <WeeklyFocusHoursCard
            variant="partner"
            title="Weekly Focus Hours"
            sessions={scopedSessions}
            todayStr={effectiveScope === "partner" ? partnerTodayStr : myTodayStr}
            barColor={barColor}
            headerRight={
              partnerConnected ? (
                <div className="flex items-center rounded-full bg-[#FAF8F4] dark:bg-[#1B1410] p-0.5 text-[10px] font-bold">
                  {(
                    [
                      { id: "mine" as const, label: activeProfile.displayName.split(" ")[0] },
                      { id: "partner" as const, label: otherProfile.displayName.split(" ")[0] },
                      { id: "both" as const, label: "Both" },
                    ]
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setWeeklyFocusScope(opt.id)}
                      className={cn(
                        "rounded-full px-2.5 py-1 transition-colors touch-manipulation",
                        effectiveScope === opt.id
                          ? "bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16]"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              ) : undefined
            }
          />
        );
      })()}

      {/* 7-Day Rhythm Capsule Chart Widget (Dual-Tone Espresso vs Caramel) */}
      <section className="rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-4 sm:p-5 space-y-3 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="h-8 w-8 rounded-xl flex items-center justify-center bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16]">
              <BarChart3 className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-base font-bold partner-serif">Weekly Rhythm</h3>
              <p className="text-[11px] text-muted-foreground">
                Daily completions over the last 7 days
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 text-[11px] font-bold">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#432E22] dark:bg-[#E7DDD0]" />
              {activeProfile.displayName}
            </span>
            {partnerConnected && (
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#9C6B4E]" />
                {otherProfile.displayName}
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-7 gap-2 items-end h-28 pt-2">
          {weeklyRhythm.days.map((d) => {
            const myH = d.myCount > 0 ? Math.max(10, Math.round((d.myCount / weeklyRhythm.peak) * 100)) : 0;
            const partH =
              d.partnerCount > 0 ? Math.max(10, Math.round((d.partnerCount / weeklyRhythm.peak) * 100)) : 0;
            return (
              <div key={d.ds} className="flex flex-col items-center gap-1.5 h-full justify-end">
                <div className="flex items-end gap-1 flex-1 w-full justify-center">
                  <div className="w-3 sm:w-4 h-full flex items-end rounded-full bg-[#DFD7CB] dark:bg-[#382C25] p-0.5 overflow-hidden">
                    <div
                      className="w-full rounded-full transition-all duration-500 bg-[#432E22] dark:bg-[#E7DDD0]"
                      style={{ height: `${myH}%` }}
                      title={`${activeProfile.displayName}: ${d.myCount}`}
                    />
                  </div>
                  {partnerConnected && (
                    <div className="w-3 sm:w-4 h-full flex items-end rounded-full bg-[#DFD7CB] dark:bg-[#382C25] p-0.5 overflow-hidden">
                      <div
                        className="w-full rounded-full transition-all duration-500 bg-[#9C6B4E]"
                        style={{ height: `${partH}%` }}
                        title={`${otherProfile.displayName}: ${d.partnerCount}`}
                      />
                    </div>
                  )}
                </div>
                <span
                  className={cn(
                    "text-[10px] font-bold",
                    d.isToday ? "text-foreground" : "text-muted-foreground"
                  )}
                >
                  {d.label}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* HabitBox-Inspired Per-Habit Breakdown Strip (Dual-Tone Brown Grids & Bars) */}
      {myHabits.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-lg font-bold partner-serif px-0.5">Habit Trackers (28 Days)</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {myHabits.map((h) => {
              const compMap = completionsByRoutine.get(h.id) ?? new Map<string, number>();
              const target = Math.max(1, h.targetValue ?? 1);
              const todayVal = compMap.get(myTodayStr) ?? 0;
              const scene = resolveSketchKey(h.name, h.icon);

              return (
                <div
                  key={h.id}
                  className="rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-4 space-y-3 overflow-hidden"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <SketchCharacter scene={scene} className="h-10 w-10 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-bold partner-serif truncate">{h.name}</p>
                        <p className="text-[11px] font-medium text-muted-foreground">
                          {target > 1 ? `${todayVal}/${target} ${h.unit || ""}` : "Daily habit"}
                        </p>
                      </div>
                    </div>
                  </div>

                  {target > 1 ? (
                    <div className="grid grid-cols-14 gap-1 items-end h-12 pt-1">
                      {habitBoxDays.slice(-14).map((ds) => {
                        const val = compMap.get(ds) ?? 0;
                        const pct = val > 0 ? Math.max(12, Math.min(100, Math.round((val / target) * 100))) : 0;
                        return (
                          <div
                            key={ds}
                            className="h-full flex items-end rounded-sm bg-[#DFD7CB] dark:bg-[#382C25] overflow-hidden"
                            title={`${ds}: ${val}/${target}`}
                          >
                            <div
                              className="w-full rounded-sm transition-all"
                              style={{
                                height: `${pct}%`,
                                backgroundColor: val >= target ? "#432E22" : val > 0 ? "#9C6B4E" : "transparent",
                              }}
                            />
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="grid grid-cols-14 gap-1">
                      {habitBoxDays.map((ds) => {
                        const done = (compMap.get(ds) ?? 0) >= 1;
                        return (
                          <span
                            key={ds}
                            title={`${ds}: ${done ? "Done" : "Missed"}`}
                            className="aspect-square w-full rounded-[3px]"
                            style={{
                              backgroundColor: done
                                ? "var(--espresso-deep, #432E22)"
                                : "var(--espresso-latte, #D8CEC0)",
                            }}
                          />
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        {/* Partner Comparison Card */}
        {partnerConnected ? (
          <section className="rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-[#432E22] dark:text-[#E7DDD0]" />
                <h3 className="text-base font-bold partner-serif">
                  You vs {otherProfile.displayName}
                </h3>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FAF8F4] dark:bg-[#3A2C23] px-2.5 py-1 text-[11px] font-bold">
                <Flame className="h-3 w-3 text-[#9C6B4E]" />
                Duo Streak: {heatmaps.duoStreak}d
              </span>
            </div>

            {/* Avatars Header */}
            <div className="grid grid-cols-2 gap-3">
              <div className="flex items-center gap-2.5 rounded-2xl bg-[#FAF8F4] dark:bg-[#2F251F] p-2.5">
                <PartnerAvatar
                  name={activeProfile.displayName}
                  avatarUrl={activeProfile.avatarUrl}
                  color={activeProfile.identityColor}
                  size="sm"
                />
                <div className="min-w-0">
                  <p className="text-xs font-extrabold truncate">{activeProfile.displayName}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {myToday.totalDone} done · {myToday.focusMinutes}m
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2.5 rounded-2xl bg-[#FAF8F4] dark:bg-[#2F251F] p-2.5">
                <PartnerAvatar
                  name={otherProfile.displayName}
                  avatarUrl={otherProfile.avatarUrl}
                  color={otherProfile.identityColor}
                  size="sm"
                />
                <div className="min-w-0">
                  <p className="text-xs font-extrabold truncate">{otherProfile.displayName}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {partnerToday.totalDone} done · {partnerToday.focusMinutes}m
                  </p>
                </div>
              </div>
            </div>

            {/* Comparison Bars */}
            <div className="space-y-3">
              {[
                {
                  label: "To-Dos Today",
                  mine: myToday.todosDone,
                  mineTotal: myToday.todosTotal,
                  partner: partnerToday.todosDone,
                  partnerTotal: partnerToday.todosTotal,
                },
                {
                  label: "Routines & Habits",
                  mine: myToday.routinesDone + myToday.habitsDone,
                  mineTotal: myToday.routinesTotal + myToday.habitsTotal,
                  partner: partnerToday.routinesDone + partnerToday.habitsDone,
                  partnerTotal: partnerToday.routinesTotal + partnerToday.habitsTotal,
                },
                {
                  label: "Focus Minutes",
                  mine: myToday.focusMinutes,
                  mineTotal: Math.max(
                    myToday.focusMinutes,
                    partnerToday.focusMinutes,
                    activeProfile.dailyFocusGoalMin
                  ),
                  partner: partnerToday.focusMinutes,
                  partnerTotal: Math.max(
                    myToday.focusMinutes,
                    partnerToday.focusMinutes,
                    otherProfile.dailyFocusGoalMin
                  ),
                  suffix: "m",
                },
              ].map((row) => {
                const minePct =
                  row.mineTotal > 0 ? Math.min(100, Math.round((row.mine / row.mineTotal) * 100)) : 0;
                const partPct =
                  row.partnerTotal > 0
                    ? Math.min(100, Math.round((row.partner / row.partnerTotal) * 100))
                    : 0;
                return (
                  <div key={row.label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold">{row.label}</span>
                      <span className="text-[11px] font-semibold text-muted-foreground tabular-nums">
                        {row.mine}
                        {row.suffix ?? `/${row.mineTotal}`} vs {row.partner}
                        {row.suffix ?? `/${row.partnerTotal}`}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <div className="h-2.5 rounded-full bg-[#DFD7CB] dark:bg-[#382C25] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-500 bg-[#432E22] dark:bg-[#E7DDD0]"
                          style={{ width: `${minePct}%` }}
                        />
                      </div>
                      <div className="h-2.5 rounded-full bg-[#DFD7CB] dark:bg-[#382C25] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-500 bg-[#9C6B4E]"
                          style={{ width: `${partPct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              disabled={cheered || cheering}
              onClick={async () => {
                if (cheering) return;
                setCheering(true);
                try {
                  await onCheer("task", "daily-comparison");
                  setCheered(true);
                  setTimeout(() => setCheered(false), 3000);
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Could not send cheer");
                } finally {
                  setCheering(false);
                }
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-full bg-[#FAF8F4] dark:bg-[#3A2C23] py-2.5 text-xs font-bold hover:opacity-90 transition-opacity disabled:opacity-60 touch-manipulation"
            >
              {cheering ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#9C6B4E]" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 text-[#9C6B4E]" />
              )}
              <span>
                {cheering
                  ? "Sending..."
                  : cheered
                    ? `Cheer sent to ${otherProfile.displayName}!`
                    : `Cheer ${otherProfile.displayName} on today`}
              </span>
            </button>
          </section>
        ) : (
          <section className="rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-5 flex flex-col justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-[#432E22] dark:text-[#E7DDD0]" />
                <h3 className="text-base font-bold partner-serif">Partner Comparison</h3>
              </div>
              <p className="text-xs text-muted-foreground">
                Connect with a partner using an invite code to compare daily tasks, build Duo Streaks, and share activity heatmaps.
              </p>
            </div>
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="self-start rounded-full px-4 py-2 text-xs font-bold espresso-pill"
              >
                Connect Partner
              </button>
            )}
          </section>
        )}

        {/* Personal Goals Card */}
        <section className="rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold partner-serif">Personal Daily Goals</h3>
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="text-xs font-bold text-[#9C6B4E] hover:underline"
              >
                Edit Goals
              </button>
            )}
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <GoalRing
              label="To-Dos"
              current={myToday.todosDone}
              target={myToday.todosTotal}
              color="#432E22"
            />
            <GoalRing
              label="Habits"
              current={myToday.habitsDone + myToday.routinesDone}
              target={myToday.habitsTotal + myToday.routinesTotal}
              color="#9C6B4E"
            />
            <GoalRing
              label="Focus"
              current={myToday.focusMinutes}
              target={activeProfile.dailyFocusGoalMin}
              unit="m"
              color="#786559"
            />
          </div>
        </section>
      </div>

      {/* Calendar-Month Activity Heatmaps (28–31 days, true 1:1 squares, zero overflow) */}
      <section className="rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold partner-serif">
              {formatMonthHeading(heatmapMonthKey)}
            </h3>
            <p className="text-[11px] font-medium text-muted-foreground">
              {partnerConnected
                ? "Monthly activity · Today is outlined · Tap any day to compare"
                : "Monthly activity · Today is outlined · Tap any day to inspect"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex items-center gap-0.5 rounded-full bg-[#FAF8F4] dark:bg-[#1B1410] p-0.5">
              <button
                type="button"
                disabled={!canGoPrevMonth}
                onClick={() => shiftHeatmapMonth(-1)}
                aria-label="Previous month"
                className="h-7 w-7 rounded-full flex items-center justify-center text-foreground hover:bg-[#EFEAE1] dark:hover:bg-[#2F251F] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setHeatmapMonthKey(currentMonthKey);
                  setSelectedDay(myTodayStr);
                }}
                className="px-2.5 py-1 text-[11px] font-bold text-foreground hover:opacity-80 transition-opacity"
              >
                Today
              </button>
              <button
                type="button"
                disabled={!canGoNextMonth}
                onClick={() => shiftHeatmapMonth(1)}
                aria-label="Next month"
                className="h-7 w-7 rounded-full flex items-center justify-center text-foreground hover:bg-[#EFEAE1] dark:hover:bg-[#2F251F] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {partnerConnected && (
              <div className="flex p-0.5 rounded-full bg-[#FAF8F4] dark:bg-[#1B1410]">
                {[
                  { id: "split" as const, label: "Side-by-Side" },
                  { id: "duo" as const, label: "Combined Duo" },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setHeatmapMode(m.id)}
                    className={cn(
                      "rounded-full px-3 py-1 text-[11px] font-bold transition-all",
                      heatmapMode === m.id
                        ? "bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16] shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Category Filter Chips */}
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: "all" as const, label: "All" },
            { id: "todos" as const, label: "To-Dos" },
            { id: "routines" as const, label: "Routines" },
            { id: "habits" as const, label: "Habits" },
            { id: "focus" as const, label: "Focus" },
            ...(dsaActivity.length > 0 ? [{ id: "dsa" as const, label: "DSA" }] : []),
          ].map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setHeatmapCategory(cat.id)}
              className={cn(
                "rounded-full px-3 py-1 text-[11px] font-bold transition-colors",
                heatmapCategory === cat.id
                  ? "bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16]"
                  : "bg-[#FAF8F4] dark:bg-[#2F251F] text-muted-foreground hover:text-foreground"
              )}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {!partnerConnected || heatmapMode === "split" ? (
          <div
            className={cn(
              "grid grid-cols-1 gap-4",
              partnerConnected && "md:grid-cols-2"
            )}
          >
            <div className="rounded-2xl bg-[#FAF8F4] dark:bg-[#2F251F] p-3.5 space-y-2.5 min-w-0">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold flex items-center gap-1.5">
                  <PartnerAvatar
                    name={activeProfile.displayName}
                    avatarUrl={activeProfile.avatarUrl}
                    color={activeProfile.identityColor}
                    size="xs"
                  />
                  {activeProfile.displayName}
                </span>
                <span className="text-[11px] font-semibold text-muted-foreground tabular-nums">
                  {heatmaps.mine.currentStreak}d streak
                </span>
              </div>
              <MonthlyActivityHeatmap
                monthKey={heatmapMonthKey}
                todayStr={myTodayStr}
                activityMap={heatmaps.mine.activityMap}
                palette={
                  activeProfile.slot === "primary"
                    ? HEATMAP_STEPS_PRIMARY
                    : HEATMAP_STEPS_PARTNER
                }
                thresholds={[1, 2, 4, 6]}
                weekStartsOn={1}
                selectedDay={inspectedDay}
                onSelectDay={(ds) => setSelectedDay(ds)}
                showLegend
                formatAriaLabel={(cell) => {
                  const b = heatmaps.mine.breakdown[cell.dateStr];
                  return `${activeProfile.displayName} — ${formatHeatmapDateLabel(cell.dateStr)}: ${
                    cell.isFuture
                      ? "Upcoming"
                      : cell.value === 0 || !b
                        ? "No activity"
                        : formatBreakdownLine(b)
                  }`;
                }}
              />
            </div>

            {partnerConnected && (
              <div className="rounded-2xl bg-[#FAF8F4] dark:bg-[#2F251F] p-3.5 space-y-2.5 min-w-0">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold flex items-center gap-1.5">
                    <PartnerAvatar
                      name={otherProfile.displayName}
                      avatarUrl={otherProfile.avatarUrl}
                      color={otherProfile.identityColor}
                      size="xs"
                    />
                    {otherProfile.displayName}
                  </span>
                  <span className="text-[11px] font-semibold text-muted-foreground tabular-nums">
                    {heatmaps.partner.currentStreak}d streak
                  </span>
                </div>
                <MonthlyActivityHeatmap
                  monthKey={heatmapMonthKey}
                  todayStr={partnerTodayStr}
                  activityMap={heatmaps.partner.activityMap}
                  palette={
                    partnerSlot === "partner"
                      ? HEATMAP_STEPS_PARTNER
                      : HEATMAP_STEPS_PRIMARY
                  }
                  thresholds={[1, 2, 4, 6]}
                  weekStartsOn={1}
                  selectedDay={inspectedDay}
                  onSelectDay={(ds) => setSelectedDay(ds)}
                  showLegend
                  formatAriaLabel={(cell) => {
                    const b = heatmaps.partner.breakdown[cell.dateStr];
                    return `${otherProfile.displayName} — ${formatHeatmapDateLabel(cell.dateStr)}: ${
                      cell.isFuture
                        ? "Upcoming"
                        : cell.value === 0 || !b
                          ? "No activity"
                          : formatBreakdownLine(b)
                    }`;
                  }}
                />
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-2xl bg-[#FAF8F4] dark:bg-[#2F251F] p-3.5 space-y-2.5 max-w-md mx-auto">
            <MonthlyActivityHeatmap
              monthKey={heatmapMonthKey}
              todayStr={myTodayStr}
              activityMap={heatmaps.duoMap}
              palette={HEATMAP_STEPS_DUO}
              thresholds={[1, 2, 3, 4]}
              weekStartsOn={1}
              isStreakDay={(v) => v >= 2}
              selectedDay={inspectedDay}
              onSelectDay={(ds) => setSelectedDay(ds)}
              showLegend
              formatAriaLabel={(cell) => {
                if (cell.isFuture) return `${formatHeatmapDateLabel(cell.dateStr)}: Upcoming`;
                const m = heatmaps.mine.activityMap[cell.dateStr] ?? 0;
                const p = heatmaps.partner.activityMap[cell.dateStr] ?? 0;
                const status =
                  m > 0 && p > 0
                    ? "Both active"
                    : m > 0
                      ? `${activeProfile.displayName} active`
                      : p > 0
                        ? `${otherProfile.displayName} active`
                        : "No activity";
                return `${formatHeatmapDateLabel(cell.dateStr)}: ${status}`;
              }}
              legendFooter={
                <span>
                  Light: One · Deep: Both · Duo: {heatmaps.duoStreak}d
                </span>
              }
            />
          </div>
        )}

        {/* Tap-to-inspect Day Comparison Box */}
        <div className="rounded-2xl bg-[#FAF8F4] dark:bg-[#2F251F] p-3.5 text-xs space-y-1.5">
          <p className="font-bold partner-serif text-foreground">
            {formatHeatmapDateLabel(inspectedDay)}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-muted-foreground">
            <div>
              <span className="font-bold text-foreground">{activeProfile.displayName}:</span>{" "}
              {formatBreakdownLine(myDayBreak)}
            </div>
            {partnerConnected && (
              <div>
                <span className="font-bold text-foreground">{otherProfile.displayName}:</span>{" "}
                {formatBreakdownLine(partnerDayBreak)}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Synced DSA Practice Comparison */}
      {dsaActivity.length > 0 && (() => {
        const rangeDays = range === "today" ? 0 : range === "7d" ? 6 : 29;
        const myCutoff = addDaysToDateStr(myTodayStr, -rangeDays);
        const partnerCutoff = addDaysToDateStr(partnerTodayStr, -rangeDays);
        const myDsa = dsaActivity.filter(
          (a) => a.ownerSlot === activeProfile.slot && a.attemptDate >= myCutoff
        );
        const partnerDsa = dsaActivity.filter(
          (a) => a.ownerSlot === partnerSlot && a.attemptDate >= partnerCutoff
        );
        const myMins = myDsa.reduce((s, a) => s + a.timeSpentMin, 0);
        const partnerMins = partnerDsa.reduce((s, a) => s + a.timeSpentMin, 0);
        return (
          <section className="rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Code2 className="h-4 w-4 text-[#8C5E3C]" />
                <h2 className="text-base font-bold partner-serif">DSA Practice</h2>
              </div>
              <span className="text-[11px] font-semibold text-muted-foreground">
                Auto-synced from DSA
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-2xl bg-[#FAF8F4] dark:bg-[#2F251F] p-3.5 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <PartnerAvatar
                    name={activeProfile.displayName}
                    avatarUrl={activeProfile.avatarUrl}
                    color={activeProfile.identityColor}
                    size="sm"
                  />
                  <div>
                    <p className="text-xs font-bold">{activeProfile.displayName}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {myMins}m practiced
                    </p>
                  </div>
                </div>
                <span className="text-xl font-extrabold partner-serif tabular-nums">
                  {myDsa.length}
                </span>
              </div>
              {partnerConnected && (
                <div className="rounded-2xl bg-[#FAF8F4] dark:bg-[#2F251F] p-3.5 flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <PartnerAvatar
                      name={otherProfile.displayName}
                      avatarUrl={otherProfile.avatarUrl}
                      color={otherProfile.identityColor}
                      size="sm"
                    />
                    <div>
                      <p className="text-xs font-bold">{otherProfile.displayName}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {partnerMins}m practiced
                      </p>
                    </div>
                  </div>
                  <span className="text-xl font-extrabold partner-serif tabular-nums">
                    {partnerDsa.length}
                  </span>
                </div>
              )}
            </div>
          </section>
        );
      })()}
    </div>
  );
}
