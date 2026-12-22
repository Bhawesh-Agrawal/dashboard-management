"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Flame,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Timer,
  Trophy,
  TrendingUp,
  User,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { formatDateOnly, getTodayInTimezone } from "@/lib/timezone";
import { cn } from "@/lib/utils";
import type {
  PartnerFocusSessionItem,
  PartnerProfileSummary,
  PartnerRoutineItem,
  PartnerTaskItem,
} from "../types";
import { PartnerAvatar } from "./partner-avatar";
import { PartnerLiveBanner } from "./partner-live-banner";
import { SketchCharacter, resolveSketchKey } from "./sketch-illustrations";

interface PartnerFocusViewProps {
  activeProfile: PartnerProfileSummary;
  otherProfile: PartnerProfileSummary;
  tasks: PartnerTaskItem[];
  routines?: PartnerRoutineItem[];
  focusSessions: PartnerFocusSessionItem[];
  myActiveSession: PartnerFocusSessionItem | null;
  livePartnerSession: PartnerFocusSessionItem | null;
  preselectedTaskId?: string | null;
  preselectedRoutineId?: string | null;
  onFocusAction: (
    body:
      | {
          action: "start";
          mode: "pomodoro" | "stopwatch";
          taskId?: string | null;
          routineId?: string | null;
          title?: string;
          plannedMinutes?: number | null;
          pomodoroWorkMin?: number | null;
          pomodoroBreakMin?: number | null;
        }
      | { action: "pause" | "resume" | "cancel"; sessionId: string }
      | {
          action: "complete";
          sessionId: string;
          durationSeconds?: number;
          completedCycles?: number;
          focusRating?: number | null;
          markTaskDone?: boolean;
          markRoutineDone?: boolean;
        }
  ) => Promise<PartnerFocusSessionItem>;
  onCheer: (
    targetType: "task" | "routine_completion" | "focus_session",
    targetId: string
  ) => Promise<void>;
}

function formatTimer(totalSec: number): string {
  const rounded = Math.trunc(totalSec);
  const negative = rounded < 0;
  const abs = Math.abs(rounded);
  const h = Math.floor(abs / 3600);
  const m = Math.floor((abs % 3600) / 60);
  const s = abs % 60;
  const base =
    h > 0
      ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
      : `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return negative ? `-${base}` : base;
}

// 29 evenly-balanced vertical waveform tick heights matching Image 2's calm audio/focus wave
const WAVE_HEIGHTS = [
  14, 22, 16, 28, 18, 34, 24, 18, 30, 42, 26, 18, 36, 28, 44,
  28, 36, 18, 26, 42, 30, 18, 24, 34, 18, 28, 16, 22, 14,
];

export function PartnerFocusView({
  activeProfile,
  otherProfile,
  tasks,
  routines = [],
  focusSessions,
  myActiveSession,
  livePartnerSession,
  preselectedTaskId,
  preselectedRoutineId,
  onFocusAction,
  onCheer,
}: PartnerFocusViewProps) {
  const todayStr = getTodayInTimezone(activeProfile.timezone);
  const myOpenTodos = useMemo(
    () =>
      tasks.filter(
        (t) => t.ownerSlot === activeProfile.slot && t.status === "open"
      ),
    [tasks, activeProfile.slot]
  );
  const myHabits = useMemo(
    () =>
      routines.filter(
        (r) => r.ownerSlot === activeProfile.slot && r.kind === "habit"
      ),
    [routines, activeProfile.slot]
  );
  const myDailyRoutines = useMemo(
    () =>
      routines.filter(
        (r) => r.ownerSlot === activeProfile.slot && r.kind === "daily_task"
      ),
    [routines, activeProfile.slot]
  );

  const [mode, setMode] = useState<"pomodoro" | "stopwatch">("pomodoro");
  const [phaseType, setPhaseType] = useState<"work" | "short_break" | "long_break">("work");
  const [manualTarget, setManualTarget] = useState<string | null>(null);
  const defaultTarget = preselectedTaskId
    ? `task:${preselectedTaskId}`
    : preselectedRoutineId
      ? `routine:${preselectedRoutineId}`
      : "";
  const selectedTarget = manualTarget !== null ? manualTarget : defaultTarget;
  const [customTitle, setCustomTitle] = useState<string>("");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [logFilter, setLogFilter] = useState<"mine" | "both">("both");
  const [cheeredLogIds, setCheeredLogIds] = useState<Set<string>>(() => new Set());
  const [cheeringLogId, setCheeringLogId] = useState<string | null>(null);
  const [completionPrompt, setCompletionPrompt] = useState<{
    sessionId: string;
    taskId: string | null;
    routineId: string | null;
    durationSec: number;
  } | null>(null);
  const [rating, setRating] = useState<number>(5);
  const [markTaskDone, setMarkTaskDone] = useState<boolean>(false);
  const [markRoutineDone, setMarkRoutineDone] = useState<boolean>(false);

  useEffect(() => {
    if (!myActiveSession || myActiveSession.status !== "active") return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [myActiveSession]);

  const plannedMin =
    phaseType === "work"
      ? activeProfile.pomodoroWorkMin
      : phaseType === "short_break"
        ? activeProfile.shortBreakMin
        : activeProfile.longBreakMin;

  const activeElapsedSec = useMemo(() => {
    if (!myActiveSession) return 0;
    const startMs = new Date(myActiveSession.startedAt).getTime();
    const effectiveNow =
      myActiveSession.status === "paused" && myActiveSession.pausedAt
        ? new Date(myActiveSession.pausedAt).getTime()
        : nowMs;
    return Math.max(
      0,
      Math.floor((effectiveNow - startMs) / 1000) - (myActiveSession.pausedSeconds || 0)
    );
  }, [myActiveSession, nowMs]);

  const totalTargetSec = myActiveSession
    ? (myActiveSession.plannedMinutes ?? activeProfile.pomodoroWorkMin) * 60
    : plannedMin * 60;

  const displaySeconds = myActiveSession
    ? myActiveSession.mode === "pomodoro"
      ? totalTargetSec - activeElapsedSec
      : activeElapsedSec
    : mode === "pomodoro"
      ? plannedMin * 60
      : 0;
  const isOvertime =
    Boolean(myActiveSession) &&
    myActiveSession?.mode === "pomodoro" &&
    displaySeconds < 0;

  const progressRatio = myActiveSession
    ? myActiveSession.mode === "pomodoro" && totalTargetSec > 0
      ? Math.min(1, activeElapsedSec / totalTargetSec)
      : (activeElapsedSec % 3600) / 3600
    : 0;

  const selectedTask = selectedTarget.startsWith("task:")
    ? myOpenTodos.find((t) => t.id === selectedTarget.slice(5)) ?? null
    : null;
  const selectedRoutine = selectedTarget.startsWith("routine:")
    ? routines.find((r) => r.id === selectedTarget.slice(8)) ?? null
    : null;

  // Compute quick focus stats for the 3 Image-2 sand cards
  const focusSummaryStats = useMemo(() => {
    const myDone = focusSessions.filter(
      (fs) => fs.ownerSlot === activeProfile.slot && fs.status === "completed"
    );
    const todayMins = myDone
      .filter((fs) => formatDateOnly(fs.localDate) === todayStr)
      .reduce((sum, fs) => sum + Math.round(fs.durationSeconds / 60), 0);
    const sessionsCount = myDone.length;
    const goalPct = Math.min(
      100,
      Math.round((todayMins / Math.max(1, activeProfile.dailyFocusGoalMin)) * 100)
    );
    return { todayMins, sessionsCount, goalPct };
  }, [focusSessions, activeProfile.slot, activeProfile.dailyFocusGoalMin, todayStr]);

  const activeRoutineForSession = myActiveSession?.routineId
    ? routines.find((r) => r.id === myActiveSession.routineId) ?? null
    : selectedRoutine;
  const activeHeading = myActiveSession
    ? myActiveSession.title
    : selectedTask?.title || selectedRoutine?.name || customTitle.trim() || "Deep Focus";
  const heroScene = resolveSketchKey(
    activeHeading,
    activeRoutineForSession?.icon ??
      (phaseType === "work" ? "sketch:focus" : "sketch:meditation")
  );

  // Curved semi-circle SVG arc geometry (Image 2 style)
  const arcRadius = 115;
  const arcCircumference = Math.PI * arcRadius;
  const arcOffset = arcCircumference * (1 - progressRatio);

  async function handleStart() {
    if (busy) return;
    setBusy(true);
    try {
      const title =
        selectedTask?.title ||
        selectedRoutine?.name ||
        customTitle.trim() ||
        (phaseType === "work" ? "Focus Session" : "Break Time");
      await onFocusAction({
        action: "start",
        mode,
        taskId: selectedTask?.id ?? null,
        routineId: selectedRoutine?.id ?? null,
        title,
        plannedMinutes: mode === "pomodoro" ? plannedMin : null,
        pomodoroWorkMin: activeProfile.pomodoroWorkMin,
        pomodoroBreakMin: activeProfile.shortBreakMin,
      });
      setNowMs(Date.now());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not start focus session");
    } finally {
      setBusy(false);
    }
  }

  async function runControl(action: "pause" | "resume" | "cancel", sessionId: string) {
    if (busy) return;
    setBusy(true);
    try {
      await onFocusAction({ action, sessionId });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Action failed — please retry");
    } finally {
      setBusy(false);
    }
  }

  async function handleFinishClick() {
    if (!myActiveSession || busy) return;
    setCompletionPrompt({
      sessionId: myActiveSession.id,
      taskId: myActiveSession.taskId,
      routineId: myActiveSession.routineId,
      durationSec: activeElapsedSec,
    });
    setMarkTaskDone(Boolean(myActiveSession.taskId));
    setMarkRoutineDone(Boolean(myActiveSession.routineId));
  }

  async function confirmComplete() {
    if (!completionPrompt || busy) return;
    setBusy(true);
    try {
      await onFocusAction({
        action: "complete",
        sessionId: completionPrompt.sessionId,
        durationSeconds: Math.max(10, completionPrompt.durationSec),
        completedCycles: 1,
        focusRating: rating,
        markTaskDone: Boolean(completionPrompt.taskId && markTaskDone),
        markRoutineDone: Boolean(completionPrompt.routineId && markRoutineDone),
      });
      setCompletionPrompt(null);
      if (typeof navigator === "undefined" || navigator.onLine) {
        const mins = Math.max(1, Math.round(completionPrompt.durationSec / 60));
        toast.success(`Saved ${mins}m focus session`);
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to save session — please retry"
      );
    } finally {
      setBusy(false);
    }
  }

  const todayLogs = useMemo(() => {
    return focusSessions.filter((fs) => {
      if (fs.status !== "completed" || formatDateOnly(fs.localDate) !== todayStr) {
        return false;
      }
      if (logFilter === "both") return true;
      return fs.ownerSlot === activeProfile.slot;
    });
  }, [focusSessions, todayStr, logFilter, activeProfile.slot]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start min-w-0">
      {/* ─── MAIN POMODORO / FOCUS CARD (IMAGE 2 RIGHT SCREEN STYLE) ─── */}
      <section className="lg:col-span-7 rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-5 sm:p-6 space-y-5 min-w-0 overflow-hidden">
        {/* Top Mode & Duration Switch */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex p-1 rounded-full bg-[#FAF8F4] dark:bg-[#1B1410] shrink-0">
            {(["pomodoro", "stopwatch"] as const).map((m) => (
              <button
                key={m}
                type="button"
                disabled={Boolean(myActiveSession)}
                onClick={() => setMode(m)}
                className={cn(
                  "rounded-full px-3.5 py-1.5 text-xs font-bold capitalize transition-all touch-manipulation",
                  (myActiveSession ? myActiveSession.mode === m : mode === m)
                    ? "bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16] shadow-xs"
                    : "text-muted-foreground"
                )}
              >
                {m}
              </button>
            ))}
          </div>

          {!myActiveSession && mode === "pomodoro" && (
            <div className="flex flex-wrap gap-1 shrink-0">
              {[
                { id: "work" as const, label: `${activeProfile.pomodoroWorkMin}m` },
                { id: "short_break" as const, label: `${activeProfile.shortBreakMin}m` },
                { id: "long_break" as const, label: `${activeProfile.longBreakMin}m` },
              ].map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPhaseType(p.id)}
                  className={cn(
                    "rounded-full px-3 py-1 text-[11px] font-bold transition-colors touch-manipulation",
                    phaseType === p.id
                      ? "bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16]"
                      : "bg-[#FAF8F4] dark:bg-[#3A2C23] text-muted-foreground"
                  )}
                >
                  {p.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Centered Editorial Title + Large Sketch Character (Image 2) */}
        <div className="flex flex-col items-center text-center space-y-2 pt-1">
          <h2 className="text-xl sm:text-2xl font-bold partner-serif text-foreground truncate max-w-full">
            {activeHeading}
          </h2>
          <SketchCharacter scene={heroScene} className="h-32 w-32 sm:h-36 sm:w-36" />
        </div>

        {/* 3 Mini Sand Stat Tiles (Streak / Sessions / Daily Goal %) */}
        <div className="grid grid-cols-3 gap-2.5">
          <div className="rounded-2xl bg-[#FAF8F4] dark:bg-[#2F251F] p-2.5 text-center">
            <Flame className="h-3.5 w-3.5 mx-auto text-[#786559]" />
            <p className="text-base font-extrabold tabular-nums mt-1">
              {focusSummaryStats.todayMins}m
            </p>
            <p className="text-[10px] font-medium text-muted-foreground">Today</p>
          </div>
          <div className="rounded-2xl bg-[#FAF8F4] dark:bg-[#2F251F] p-2.5 text-center">
            <Trophy className="h-3.5 w-3.5 mx-auto text-[#786559]" />
            <p className="text-base font-extrabold tabular-nums mt-1">
              {focusSummaryStats.sessionsCount}
            </p>
            <p className="text-[10px] font-medium text-muted-foreground">Sessions</p>
          </div>
          <div className="rounded-2xl bg-[#FAF8F4] dark:bg-[#2F251F] p-2.5 text-center">
            <TrendingUp className="h-3.5 w-3.5 mx-auto text-[#786559]" />
            <p className="text-base font-extrabold tabular-nums mt-1">
              {focusSummaryStats.goalPct}%
            </p>
            <p className="text-[10px] font-medium text-muted-foreground">Goal Rate</p>
          </div>
        </div>

        {/* Focus Item Selector: To-Dos, Habits, or Daily Routines */}
        {!myActiveSession && (
          <div className="space-y-2">
            <select
              value={selectedTarget}
              onChange={(e) => setManualTarget(e.target.value)}
              aria-label="Link a To-Do, Routine, or Habit"
              className="w-full rounded-2xl bg-[#FAF8F4] dark:bg-[#1B1410] px-3.5 py-2.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#432E22]/30"
            >
              <option value="">Free Focus (no linked item)</option>
              {myOpenTodos.length > 0 && (
                <optgroup label="To-Dos">
                  {myOpenTodos.map((t) => (
                    <option key={t.id} value={`task:${t.id}`}>
                      {t.title}
                      {t.focusedMinutes > 0 ? ` (${t.focusedMinutes}m logged)` : ""}
                    </option>
                  ))}
                </optgroup>
              )}
              {myHabits.length > 0 && (
                <optgroup label="Habits">
                  {myHabits.map((h) => (
                    <option key={h.id} value={`routine:${h.id}`}>
                      {h.name}
                    </option>
                  ))}
                </optgroup>
              )}
              {myDailyRoutines.length > 0 && (
                <optgroup label="Daily Routines">
                  {myDailyRoutines.map((r) => (
                    <option key={r.id} value={`routine:${r.id}`}>
                      {r.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
            {!selectedTarget && (
              <input
                type="text"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder="What are you working on?"
                className="w-full rounded-2xl bg-[#FAF8F4] dark:bg-[#1B1410] px-3.5 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#432E22]/30"
              />
            )}
          </div>
        )}

        {/* Curved Espresso Progress Arc + Timer Pill + Waveform Ticks (Image 2) */}
        <div className="rounded-3xl bg-[#FAF8F4] dark:bg-[#231B16] px-4 py-5 flex flex-col items-center space-y-3">
          <div className="relative w-full max-w-[260px] flex flex-col items-center">
            <svg viewBox="0 0 260 120" className="w-full overflow-visible">
              <path
                d="M 15 110 A 115 115 0 0 1 245 110"
                fill="none"
                stroke="var(--espresso-latte, #D8CEC0)"
                strokeWidth="7"
                strokeLinecap="round"
              />
              <path
                d="M 15 110 A 115 115 0 0 1 245 110"
                fill="none"
                stroke="var(--espresso-deep, #432E22)"
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={arcCircumference}
                strokeDashoffset={arcOffset}
                className="transition-[stroke-dashoffset] duration-700 ease-linear"
              />
            </svg>

            <div className="-mt-12 flex flex-col items-center">
              <span
                className={cn(
                  "rounded-full px-4 py-1 text-2xl sm:text-3xl font-extrabold font-mono tabular-nums tracking-tight",
                  isOvertime
                    ? "bg-[#B26E4D] text-[#FAF8F4]"
                    : "bg-[#EFEAE1] dark:bg-[#3A2C23] text-foreground"
                )}
              >
                {formatTimer(displaySeconds)}
              </span>
              <span className="text-[11px] font-semibold text-muted-foreground mt-1 capitalize">
                {myActiveSession
                  ? myActiveSession.status === "paused"
                    ? "Paused"
                    : isOvertime
                      ? "Overtime"
                      : "In Focus"
                  : phaseType.replace("_", " ")}
              </span>
            </div>
          </div>

          {/* Calm Espresso Waveform Progress Bar */}
          <div className="flex items-center justify-center gap-1 h-11 w-full max-w-[260px]" aria-hidden="true">
            {WAVE_HEIGHTS.map((h, idx) => {
              const barProgress = idx / WAVE_HEIGHTS.length;
              const filled = barProgress <= progressRatio;
              return (
                <span
                  key={idx}
                  className="w-1 rounded-full transition-colors duration-300"
                  style={{
                    height: `${h}px`,
                    backgroundColor: filled
                      ? "var(--espresso-deep, #432E22)"
                      : "var(--espresso-latte, #D8CEC0)",
                  }}
                />
              );
            })}
          </div>

          {/* Controls */}
          {!myActiveSession ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleStart()}
              className="w-full max-w-[240px] inline-flex items-center justify-center gap-2 rounded-full py-3.5 text-sm font-bold espresso-pill transition-transform active:scale-[0.98] disabled:opacity-70 touch-manipulation"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Play className="h-4 w-4 fill-current" />
              )}
              <span>{busy ? "Starting..." : "Start Focus"}</span>
            </button>
          ) : (
            <div className="flex items-center justify-center gap-3 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={() => void runControl("cancel", myActiveSession.id)}
                aria-label="Cancel session"
                title="Cancel session"
                className="h-11 w-11 rounded-full bg-[#EFEAE1] dark:bg-[#3A2C23] flex items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-60 transition-colors touch-manipulation"
              >
                <Square className="h-4 w-4" />
              </button>

              {myActiveSession.status === "active" ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runControl("pause", myActiveSession.id)}
                  aria-label="Pause timer"
                  title="Pause timer"
                  className="h-14 w-14 rounded-full espresso-pill flex items-center justify-center disabled:opacity-70 transition-transform active:scale-95 touch-manipulation"
                >
                  {busy ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : (
                    <Pause className="h-5 w-5" />
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runControl("resume", myActiveSession.id)}
                  aria-label="Resume timer"
                  title="Resume timer"
                  className="h-14 w-14 rounded-full espresso-pill flex items-center justify-center disabled:opacity-70 transition-transform active:scale-95 touch-manipulation"
                >
                  {busy ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : (
                    <RotateCcw className="h-5 w-5" />
                  )}
                </button>
              )}

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleFinishClick()}
                aria-label="Finish and save session"
                title="Finish & save"
                className="h-11 px-4 rounded-full bg-[#9C6B4E] text-white inline-flex items-center gap-1.5 text-xs font-bold disabled:opacity-70 transition-transform active:scale-95 touch-manipulation"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                <span>{busy ? "Saving..." : "Done"}</span>
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Right Column on Desktop: Live Partner + Today's Focus Sessions */}
      <div className="lg:col-span-5 space-y-4 min-w-0">
        {livePartnerSession ? (
          <PartnerLiveBanner
            partner={otherProfile}
            liveSession={livePartnerSession}
            onCheer={(sid) => onCheer("focus_session", sid)}
          />
        ) : (
          <div className="flex items-center gap-3 rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] px-4 py-3.5">
            <PartnerAvatar
              name={otherProfile.displayName}
              avatarUrl={otherProfile.avatarUrl}
              color={otherProfile.identityColor}
              size="sm"
            />
            <p className="text-xs text-muted-foreground">
              <span className="font-bold text-foreground">{otherProfile.displayName}</span>{" "}
              isn&apos;t in a live focus session right now.
            </p>
          </div>
        )}

        {/* Today's Focus Sessions */}
        <section className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-lg font-bold partner-serif">Today&apos;s Focus Log</h3>
            <div
              className="flex items-center p-1 rounded-2xl bg-[#EFEAE1] dark:bg-[#271E19] shrink-0"
              role="group"
              aria-label="Filter focus log mine or both"
            >
              <button
                type="button"
                onClick={() => setLogFilter("mine")}
                title="Only my focus sessions"
                aria-label="Show only my focus sessions"
                aria-pressed={logFilter === "mine"}
                className={cn(
                  "h-7 w-7 rounded-xl flex items-center justify-center transition-all touch-manipulation",
                  logFilter === "mine"
                    ? "bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16] shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <User className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setLogFilter("both")}
                title={`Mine and ${otherProfile.displayName}`}
                aria-label="Show both mine and partner focus sessions"
                aria-pressed={logFilter === "both"}
                className={cn(
                  "h-7 w-7 rounded-xl flex items-center justify-center transition-all touch-manipulation",
                  logFilter === "both"
                    ? "bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16] shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Users className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {todayLogs.length === 0 ? (
            <div className="rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-5 text-center text-xs font-medium text-muted-foreground">
              No completed sessions logged today yet.
            </div>
          ) : (
            <div className="space-y-2">
              {todayLogs.map((fs) => {
                const isMine = fs.ownerSlot === activeProfile.slot;
                const owner = isMine ? activeProfile : otherProfile;
                const mins = Math.max(1, Math.round(fs.durationSeconds / 60));
                return (
                  <div
                    key={fs.id}
                    className="flex items-center justify-between gap-3 rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] px-4 py-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <PartnerAvatar
                        name={owner.displayName}
                        avatarUrl={owner.avatarUrl}
                        color={owner.identityColor}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-bold truncate">{fs.title}</p>
                        <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                          <Timer className="h-3 w-3" />
                          <span>
                            {mins}m · {fs.mode}
                            {fs.focusRating ? ` · ${fs.focusRating}/5 ★` : ""}
                          </span>
                        </p>
                      </div>
                    </div>
                    {!isMine && (
                      <button
                        type="button"
                        disabled={cheeredLogIds.has(fs.id) || cheeringLogId === fs.id}
                        onClick={async () => {
                          if (cheeringLogId === fs.id) return;
                          setCheeringLogId(fs.id);
                          try {
                            await onCheer("focus_session", fs.id);
                            setCheeredLogIds((prev) => new Set(prev).add(fs.id));
                          } catch (err) {
                            toast.error(
                              err instanceof Error ? err.message : "Could not send cheer"
                            );
                          } finally {
                            setCheeringLogId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-full bg-[#FAF8F4] dark:bg-[#3A2C23] px-3 py-1 text-[11px] font-bold hover:opacity-90 disabled:opacity-60"
                      >
                        {cheeringLogId === fs.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Sparkles className="h-3 w-3" />
                        )}
                        <span>{cheeredLogIds.has(fs.id) ? "Cheered" : "Cheer"}</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Completion Dialog */}
      {completionPrompt && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Complete focus session"
        >
          <div className="w-full max-w-sm rounded-3xl bg-[#FAF8F4] dark:bg-[#271E19] p-5 space-y-4 shadow-2xl partner-theme">
            <h3 className="text-lg font-bold partner-serif">Nice work! Save session?</h3>
            <div>
              <p className="text-xs font-semibold text-muted-foreground mb-2">
                How focused did you feel?
              </p>
              <div className="flex gap-2">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setRating(n)}
                    className={cn(
                      "flex-1 rounded-xl py-2 text-xs font-bold transition-colors",
                      rating === n
                        ? "bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16]"
                        : "bg-[#EFEAE1] dark:bg-[#3A2C23]"
                    )}
                  >
                    {n}★
                  </button>
                ))}
              </div>
            </div>

            {completionPrompt.taskId && (
              <label className="flex items-center justify-between rounded-2xl bg-[#EFEAE1] dark:bg-[#3A2C23] px-3.5 py-2.5 text-xs font-semibold cursor-pointer">
                <span>Also mark this To-Do as Done?</span>
                <input
                  type="checkbox"
                  checked={markTaskDone}
                  onChange={(e) => setMarkTaskDone(e.target.checked)}
                  className="h-4 w-4 accent-[#432E22]"
                />
              </label>
            )}

            {completionPrompt.routineId && (
              <label className="flex items-center justify-between rounded-2xl bg-[#EFEAE1] dark:bg-[#3A2C23] px-3.5 py-2.5 text-xs font-semibold cursor-pointer">
                <span>Also mark this Habit / Routine done today?</span>
                <input
                  type="checkbox"
                  checked={markRoutineDone}
                  onChange={(e) => setMarkRoutineDone(e.target.checked)}
                  className="h-4 w-4 accent-[#432E22]"
                />
              </label>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setCompletionPrompt(null)}
                className="flex-1 rounded-full bg-[#EFEAE1] dark:bg-[#3A2C23] py-2.5 text-xs font-bold disabled:opacity-50"
              >
                Keep Running
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void confirmComplete()}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-full py-2.5 text-xs font-bold espresso-pill disabled:opacity-75"
              >
                {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{busy ? "Saving..." : "Save Session"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
