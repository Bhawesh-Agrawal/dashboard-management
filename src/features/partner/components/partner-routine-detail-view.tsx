"use client";

import { useMemo, useState } from "react";
import {
  ArrowLeft,
  CalendarDays,
  Check,
  Clock,
  Eye,
  EyeOff,
  Flame,
  Pencil,
  Sparkles,
  Timer,
  Trash2,
  TrendingUp,
  Trophy,
} from "lucide-react";
import { getTodayInTimezone } from "@/lib/timezone";
import { cn } from "@/lib/utils";
import {
  buildCompletionsLookup,
  computeRoutineDetailStats,
} from "../lib/analytics-pure";
import type {
  PartnerFocusSessionItem,
  PartnerProfileSummary,
  PartnerRoutineCompletionItem,
  PartnerRoutineItem,
} from "../types";
import { PartnerAvatar } from "./partner-avatar";
import { SketchCharacter, resolveSketchKey } from "./sketch-illustrations";

interface PartnerRoutineDetailViewProps {
  routine: PartnerRoutineItem;
  activeProfile: PartnerProfileSummary;
  otherProfile: PartnerProfileSummary;
  routineCompletions: PartnerRoutineCompletionItem[];
  focusSessions: PartnerFocusSessionItem[];
  onBack: () => void;
  onToggleCompletion: (
    routineId: string,
    dateStr?: string,
    nextValue?: number
  ) => Promise<void>;
  onStartFocus: (routine: PartnerRoutineItem) => void;
  onEdit?: (routine: PartnerRoutineItem) => void;
  onToggleShare?: (routineId: string, nextShare: boolean) => Promise<void>;
  onDelete?: (routineId: string) => Promise<void>;
  onCheer?: (
    targetType: "task" | "routine_completion" | "focus_session",
    targetId: string
  ) => Promise<void>;
}

const HEATMAP_BROWN = [
  "rgba(120,101,89,0.16)",
  "#E5D8C8",
  "#C7A889",
  "#8C5E3C",
  "#432E22",
];

function pickDayColor(value: number, target: number): string {
  if (value <= 0) return HEATMAP_BROWN[0];
  if (value >= target) return HEATMAP_BROWN[4];
  const ratio = value / target;
  if (ratio >= 0.66) return HEATMAP_BROWN[3];
  if (ratio >= 0.33) return HEATMAP_BROWN[2];
  return HEATMAP_BROWN[1];
}

export function PartnerRoutineDetailView({
  routine,
  activeProfile,
  otherProfile,
  routineCompletions,
  focusSessions,
  onBack,
  onToggleCompletion,
  onStartFocus,
  onEdit,
  onToggleShare,
  onDelete,
  onCheer,
}: PartnerRoutineDetailViewProps) {
  const todayStr = getTodayInTimezone(activeProfile.timezone);
  const isMine = routine.ownerSlot === activeProfile.slot;
  const owner = isMine ? activeProfile : otherProfile;
  const target = Math.max(1, routine.targetValue ?? 1);

  const [selectedDay, setSelectedDay] = useState<string>(todayStr);
  const [historyRange, setHistoryRange] = useState<"90d" | "14d">("90d");
  const [cheered, setCheered] = useState(false);

  const completionsMap = useMemo(() => {
    const lookup = buildCompletionsLookup(routineCompletions);
    return lookup.get(routine.id) ?? new Map<string, number>();
  }, [routineCompletions, routine.id]);

  const stats = useMemo(
    () => computeRoutineDetailStats(routine, completionsMap, focusSessions, todayStr),
    [routine, completionsMap, focusSessions, todayStr]
  );

  const todayVal = completionsMap.get(todayStr) ?? 0;
  const completedToday = todayVal >= target;
  const scene = resolveSketchKey(routine.name, routine.icon);

  const history90Days = stats.history90Days;

  const selectedDayInfo = useMemo(
    () =>
      history90Days.find((d) => d.dateStr === selectedDay) ?? {
        dateStr: selectedDay,
        value: completionsMap.get(selectedDay) ?? 0,
        target,
        done: (completionsMap.get(selectedDay) ?? 0) >= target,
        scheduled: true,
      },
    [history90Days, selectedDay, completionsMap, target]
  );

  const heatmapWeeks = useMemo(() => {
    const weeks: Array<typeof history90Days> = [];
    let current: typeof history90Days = [];
    for (const day of history90Days) {
      const [y, m, d] = day.dateStr.split("-").map(Number);
      const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
      if (dow === 0 && current.length > 0) {
        weeks.push(current);
        current = [];
      }
      current.push(day);
    }
    if (current.length > 0) weeks.push(current);
    return weeks;
  }, [history90Days]);

  const recent14 = useMemo(
    () => [...history90Days.slice(-14)].reverse(),
    [history90Days]
  );

  return (
    <div className="space-y-5 min-w-0">
      {/* Top Navigation & Actions Bar (Image 2 style) */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="inline-flex items-center gap-2 rounded-full bg-[#EFEAE1] dark:bg-[#271E19] px-3.5 py-2 text-xs font-bold text-foreground hover:opacity-90 transition-opacity touch-manipulation"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back</span>
        </button>

        <div className="flex items-center gap-1.5">
          {isMine && onToggleShare && (
            <button
              type="button"
              onClick={() => void onToggleShare(routine.id, !routine.shareWithPartner)}
              aria-label={
                routine.shareWithPartner ? "Hide from partner" : "Share with partner"
              }
              title={
                routine.shareWithPartner
                  ? "Visible to partner"
                  : "Private (tap to share)"
              }
              className="h-9 w-9 rounded-full bg-[#EFEAE1] dark:bg-[#271E19] flex items-center justify-center text-muted-foreground hover:text-foreground touch-manipulation"
            >
              {routine.shareWithPartner ? (
                <Eye className="h-4 w-4" />
              ) : (
                <EyeOff className="h-4 w-4" />
              )}
            </button>
          )}
          {isMine && onEdit && (
            <button
              type="button"
              onClick={() => onEdit(routine)}
              aria-label={`Edit "${routine.name}"`}
              title="Edit"
              className="h-9 w-9 rounded-full bg-[#EFEAE1] dark:bg-[#271E19] flex items-center justify-center text-muted-foreground hover:text-foreground touch-manipulation"
            >
              <Pencil className="h-4 w-4" />
            </button>
          )}
          {isMine && onDelete && (
            <button
              type="button"
              onClick={async () => {
                await onDelete(routine.id);
                onBack();
              }}
              aria-label={`Delete "${routine.name}"`}
              title="Delete"
              className="h-9 w-9 rounded-full bg-[#EFEAE1] dark:bg-[#271E19] flex items-center justify-center text-muted-foreground hover:text-foreground touch-manipulation"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Hero Detail Card (Image 2 centered sketch + primary timer/done CTA) */}
      <section className="rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-5 sm:p-6 flex flex-col items-center text-center space-y-4">
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-[#FAF8F4] dark:bg-[#3A2C23] px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            {routine.kind === "habit" ? "Habit" : "Daily Routine"}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FAF8F4] dark:bg-[#3A2C23] px-2.5 py-1 text-[11px] font-bold">
            <PartnerAvatar
              name={owner.displayName}
              avatarUrl={owner.avatarUrl}
              color={owner.identityColor}
              size="xs"
            />
            <span>{owner.displayName}</span>
          </span>
        </div>

        <h1 className="text-2xl sm:text-3xl font-bold partner-serif text-foreground">
          {routine.name}
        </h1>

        <SketchCharacter scene={scene} className="h-32 w-32 sm:h-36 sm:w-36" />

        <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-medium text-muted-foreground">
          <span className="inline-flex items-center gap-1 capitalize">
            <Clock className="h-3.5 w-3.5" />
            {routine.specificTime || routine.timeOfDay}
          </span>
          <span>·</span>
          <span>
            {routine.activeDays.length === 7
              ? "Every day"
              : routine.activeDays.join(", ")}
          </span>
          {target > 1 && (
            <>
              <span>·</span>
              <span className="font-bold text-foreground">
                Today: {todayVal}/{target} {routine.unit || ""}
              </span>
            </>
          )}
        </div>

        {/* Primary Action Buttons */}
        <div className="flex flex-wrap items-center justify-center gap-2.5 w-full pt-1">
          {isMine ? (
            <>
              <button
                type="button"
                onClick={() => onStartFocus(routine)}
                className="inline-flex items-center justify-center gap-2 rounded-full px-5 py-3 text-xs font-bold bg-[#432E22] text-[#FAF8F4] dark:bg-[#36251B] dark:text-[#F4EDE4] shadow-md transition-transform active:scale-95 touch-manipulation"
              >
                <Timer className="h-4 w-4" />
                <span>Start Focus Session</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (target > 1) {
                    const next = todayVal >= target ? 0 : todayVal + 1;
                    void onToggleCompletion(routine.id, todayStr, next);
                  } else {
                    void onToggleCompletion(
                      routine.id,
                      todayStr,
                      completedToday ? 0 : 1
                    );
                  }
                }}
                className={cn(
                  "inline-flex items-center justify-center gap-1.5 rounded-full px-5 py-3 text-xs font-bold transition-transform active:scale-95 touch-manipulation",
                  completedToday
                    ? "bg-[#9C6B4E] text-white"
                    : "bg-[#FAF8F4] text-foreground dark:bg-[#3A2C23]"
                )}
              >
                <Check className="h-4 w-4" />
                <span>
                  {completedToday
                    ? "Completed Today ✓"
                    : target > 1
                      ? `Log +1 (${todayVal}/${target})`
                      : "Mark Done Today"}
                </span>
              </button>
            </>
          ) : (
            onCheer && (
              <button
                type="button"
                disabled={cheered}
                onClick={async () => {
                  setCheered(true);
                  await onCheer("routine_completion", routine.id).catch(() => {});
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-full px-5 py-3 text-xs font-bold bg-[#432E22] text-[#FAF8F4] touch-manipulation"
              >
                <Sparkles className="h-4 w-4" />
                <span>{cheered ? `Cheered ${owner.displayName}!` : `Cheer ${owner.displayName}`}</span>
              </button>
            )
          )}
        </div>
      </section>

      {/* 4-Up Stat Cards (Image 2 & Image 3 Left Screen) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-4">
          <div className="flex items-center gap-1.5 text-xs font-bold text-muted-foreground">
            <Flame className="h-4 w-4 text-[#9C6B4E]" />
            <span>Current Streak</span>
          </div>
          <p className="text-2xl font-bold partner-serif tabular-nums mt-2">
            {stats.currentStreak}d
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            {routine.streakGoal ? `Goal: ${routine.streakGoal}d` : "Keep it going"}
          </p>
        </div>

        <div className="rounded-3xl bg-[#EBE4D9] dark:bg-[#2C221C] p-4">
          <div className="flex items-center gap-1.5 text-xs font-bold text-muted-foreground">
            <Trophy className="h-4 w-4 text-[#432E22] dark:text-[#E7DDD0]" />
            <span>Best Streak</span>
          </div>
          <p className="text-2xl font-bold partner-serif tabular-nums mt-2">
            {stats.longestStreak}d
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">90-day peak</p>
        </div>

        <div className="rounded-3xl bg-[#F3EFE8] dark:bg-[#231B16] p-4">
          <div className="flex items-center gap-1.5 text-xs font-bold text-muted-foreground">
            <TrendingUp className="h-4 w-4 text-[#9C6B4E]" />
            <span>Completions</span>
          </div>
          <p className="text-2xl font-bold partner-serif tabular-nums mt-2">
            {stats.totalCompletions}
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            {stats.completionRate30d}% rate (30d)
          </p>
        </div>

        <div className="rounded-3xl bg-[#EDE6DC] dark:bg-[#29201A] p-4">
          <div className="flex items-center gap-1.5 text-xs font-bold text-muted-foreground">
            <Timer className="h-4 w-4 text-[#432E22] dark:text-[#E7DDD0]" />
            <span>Focus Logged</span>
          </div>
          <p className="text-2xl font-bold partner-serif tabular-nums mt-2">
            {stats.totalFocusMinutes}m
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            {stats.linkedFocusSessions.length}{" "}
            {stats.linkedFocusSessions.length === 1 ? "session" : "sessions"}
          </p>
        </div>
      </div>

      {/* Completion History Section (Heatmap + Interactive Log) */}
      <section className="rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-4 sm:p-5 space-y-4 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold partner-serif">Completion History</h2>
            <p className="text-[11px] font-medium text-muted-foreground">
              {stats.missedDays30d} missed in last 30 days · Tap a square or row to adjust
            </p>
          </div>
          <div className="flex p-1 rounded-full bg-[#FAF8F4] dark:bg-[#1B1410]">
            {[
              { id: "90d" as const, label: "90D Grid" },
              { id: "14d" as const, label: "Recent List" },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setHistoryRange(opt.id)}
                className={cn(
                  "rounded-full px-3 py-1 text-[11px] font-bold transition-all",
                  historyRange === opt.id
                    ? "bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16]"
                    : "text-muted-foreground"
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {historyRange === "90d" ? (
          <div className="space-y-3">
            <div className="rounded-2xl bg-[#FAF8F4] dark:bg-[#2F251F] p-3.5 w-full overflow-x-auto">
              <div
                className="grid gap-1 w-full min-w-[280px]"
                style={{
                  gridTemplateColumns: `repeat(${heatmapWeeks.length}, minmax(14px, 1fr))`,
                }}
              >
                {heatmapWeeks.map((week, wi) => (
                  <div key={wi} className="flex flex-col gap-1">
                    {week.map((day) => {
                      const isSel = selectedDay === day.dateStr;
                      return (
                        <button
                          key={day.dateStr}
                          type="button"
                          data-compact="true"
                          onClick={() => setSelectedDay(day.dateStr)}
                          aria-label={`${day.dateStr}: ${day.value}/${day.target}`}
                          title={`${day.dateStr}: ${day.value}/${day.target}`}
                          className={cn(
                            "aspect-square w-full min-h-0 min-w-0 p-0 rounded-[4px] touch-manipulation",
                            isSel && "ring-2 ring-inset ring-[#432E22] dark:ring-[#FAF8F4]"
                          )}
                          style={{ backgroundColor: pickDayColor(day.value, day.target) }}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>

            {/* Selected Day Inspector + Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#FAF8F4] dark:bg-[#2F251F] px-4 py-3">
              <div className="flex items-center gap-2 text-xs">
                <CalendarDays className="h-4 w-4 text-muted-foreground" />
                <span className="font-bold">{selectedDayInfo.dateStr}</span>
                <span className="text-muted-foreground">
                  {selectedDayInfo.done
                    ? target > 1
                      ? `Completed (${selectedDayInfo.value}/${target})`
                      : "Completed ✓"
                    : selectedDayInfo.value > 0
                      ? `In progress (${selectedDayInfo.value}/${target})`
                      : selectedDayInfo.scheduled
                        ? "Not completed"
                        : "Rest day"}
                </span>
              </div>
              {isMine && (
                <button
                  type="button"
                  onClick={() => {
                    if (target > 1) {
                      const next =
                        selectedDayInfo.value >= target ? 0 : selectedDayInfo.value + 1;
                      void onToggleCompletion(routine.id, selectedDayInfo.dateStr, next);
                    } else {
                      void onToggleCompletion(
                        routine.id,
                        selectedDayInfo.dateStr,
                        selectedDayInfo.done ? 0 : 1
                      );
                    }
                  }}
                  className="rounded-full px-3.5 py-1.5 text-xs font-bold bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16] touch-manipulation"
                >
                  {selectedDayInfo.done
                    ? "Undo Day"
                    : target > 1
                      ? "+1 This Day"
                      : "Mark Done"}
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            {recent14.map((day) => (
              <div
                key={day.dateStr}
                className="flex items-center justify-between gap-3 rounded-2xl bg-[#FAF8F4] dark:bg-[#2F251F] px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold">
                    {day.dateStr === todayStr ? `Today (${day.dateStr})` : day.dateStr}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {day.done
                      ? target > 1
                        ? `${day.value}/${target} ${routine.unit || ""} completed`
                        : "Completed"
                      : day.scheduled
                        ? "Missed / Pending"
                        : "Unscheduled day"}
                  </p>
                </div>

                {isMine ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (target > 1) {
                        const next = day.value >= target ? 0 : day.value + 1;
                        void onToggleCompletion(routine.id, day.dateStr, next);
                      } else {
                        void onToggleCompletion(routine.id, day.dateStr, day.done ? 0 : 1);
                      }
                    }}
                    className={cn(
                      "rounded-full px-3 py-1 text-[11px] font-bold touch-manipulation",
                      day.done
                        ? "bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16]"
                        : "bg-[#EFEAE1] dark:bg-[#3A2C23] text-foreground"
                    )}
                  >
                    {day.done ? "Done ✓" : target > 1 ? "+1" : "Check"}
                  </button>
                ) : (
                  <span className="text-[11px] font-bold text-muted-foreground">
                    {day.done ? "Done ✓" : "—"}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Linked Focus Sessions History */}
      <section className="rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold partner-serif">Focus Sessions</h2>
            <p className="text-[11px] text-muted-foreground">
              Pomodoro &amp; stopwatch history for {routine.name}
            </p>
          </div>
          {isMine && (
            <button
              type="button"
              onClick={() => onStartFocus(routine)}
              className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16] touch-manipulation"
            >
              <Timer className="h-3.5 w-3.5" />
              <span>Start Timer</span>
            </button>
          )}
        </div>

        {stats.linkedFocusSessions.length === 0 ? (
          <div className="rounded-2xl bg-[#FAF8F4] dark:bg-[#2F251F] p-5 text-center space-y-2">
            <p className="text-xs font-bold text-foreground">
              No focus sessions recorded for this yet
            </p>
            <p className="text-[11px] text-muted-foreground">
              Tap Start Timer to track time spent on {routine.name}.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {stats.linkedFocusSessions.map((fs) => {
              const mins = Math.max(1, Math.round(fs.durationSeconds / 60));
              return (
                <div
                  key={fs.id}
                  className="flex items-center justify-between gap-3 rounded-2xl bg-[#FAF8F4] dark:bg-[#2F251F] px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold truncate">{fs.localDate}</p>
                    <p className="text-[11px] text-muted-foreground capitalize">
                      {mins}m · {fs.mode}
                      {fs.focusRating ? ` · ${fs.focusRating}/5 ★` : ""}
                    </p>
                  </div>
                  <span className="rounded-full bg-[#EFEAE1] dark:bg-[#3A2C23] px-2.5 py-1 text-[11px] font-bold tabular-nums">
                    {mins}m
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
