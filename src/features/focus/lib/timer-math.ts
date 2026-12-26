export type FocusModeValue = "pomodoro" | "stopwatch";
export type FocusTargetTypeValue =
  | "course"
  | "assessment"
  | "task"
  | "dsa"
  | "project"
  | "general";
export type FocusSessionStatusValue = "active" | "paused" | "completed" | "cancelled";
export type PomodoroPhase = "work" | "short_break" | "long_break";

export interface FocusSettingsData {
  defaultMode: FocusModeValue;
  pomodoroWorkMin: number;
  shortBreakMin: number;
  longBreakMin: number;
  cyclesBeforeLongBreak: number;
  dailyGoalMinutes: number;
  autoStartBreaks: boolean;
  soundEnabled: boolean;
}

export const DEFAULT_FOCUS_SETTINGS: FocusSettingsData = {
  defaultMode: "pomodoro",
  pomodoroWorkMin: 25,
  shortBreakMin: 5,
  longBreakMin: 15,
  cyclesBeforeLongBreak: 4,
  dailyGoalMinutes: 120,
  autoStartBreaks: false,
  soundEnabled: true,
};

export interface ActiveFocusTimerState {
  sessionId: string | null;
  clientRequestId: string;
  mode: FocusModeValue;
  targetType: FocusTargetTypeValue;
  title: string;
  courseId?: string | null;
  courseName?: string | null;
  taskId?: string | null;
  assessmentId?: string | null;
  projectId?: string | null;
  dsaTopicId?: string | null;
  dsaProblemId?: string | null;
  status: "active" | "paused";
  phase: PomodoroPhase;
  phaseStartedAtMs: number;
  phasePausedAtMs: number | null;
  phasePausedTotalMs: number;
  accumulatedWorkSeconds: number;
  completedCycles: number;
  workMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
  cyclesBeforeLongBreak: number;
  startedAtMs: number;
}

export interface FocusTargetLaunchParams {
  targetType: FocusTargetTypeValue;
  targetId?: string;
  mode?: FocusModeValue;
  label?: string;
  courseId?: string;
  dsaTopicId?: string;
  dsaProblemId?: string;
  autostart?: boolean;
}

/**
 * Pure timestamp-based elapsed seconds inside the current phase (or stopwatch).
 * Never drifts when browser tabs sleep or throttle timers.
 */
export function computePhaseElapsedSeconds(
  state: Pick<
    ActiveFocusTimerState,
    "status" | "phaseStartedAtMs" | "phasePausedAtMs" | "phasePausedTotalMs"
  >,
  nowMs: number = Date.now()
): number {
  const effectiveNow =
    state.status === "paused" && state.phasePausedAtMs !== null
      ? state.phasePausedAtMs
      : nowMs;
  const rawMs = effectiveNow - state.phaseStartedAtMs - state.phasePausedTotalMs;
  return Math.max(0, Math.floor(rawMs / 1000));
}

export function getPhaseDurationSeconds(
  state: Pick<
    ActiveFocusTimerState,
    "mode" | "phase" | "workMinutes" | "shortBreakMinutes" | "longBreakMinutes"
  >
): number {
  if (state.mode === "stopwatch") return 0;
  if (state.phase === "short_break") return Math.max(1, state.shortBreakMinutes) * 60;
  if (state.phase === "long_break") return Math.max(1, state.longBreakMinutes) * 60;
  return Math.max(1, state.workMinutes) * 60;
}

export function computeTimerSnapshot(
  state: ActiveFocusTimerState,
  nowMs: number = Date.now()
): {
  phaseElapsedSeconds: number;
  phaseDurationSeconds: number;
  phaseRemainingSeconds: number;
  totalWorkSeconds: number;
  isPhaseComplete: boolean;
  progressRatio: number;
} {
  const phaseElapsedSeconds = computePhaseElapsedSeconds(state, nowMs);
  const phaseDurationSeconds = getPhaseDurationSeconds(state);

  if (state.mode === "stopwatch") {
    const totalWorkSeconds = state.accumulatedWorkSeconds + phaseElapsedSeconds;
    return {
      phaseElapsedSeconds,
      phaseDurationSeconds: 0,
      phaseRemainingSeconds: 0,
      totalWorkSeconds,
      isPhaseComplete: false,
      progressRatio: Math.min(1, (totalWorkSeconds % 3600) / 3600),
    };
  }

  const phaseRemainingSeconds = phaseDurationSeconds - phaseElapsedSeconds;
  const currentWorkContribution = state.phase === "work" ? phaseElapsedSeconds : 0;
  const totalWorkSeconds = state.accumulatedWorkSeconds + currentWorkContribution;

  return {
    phaseElapsedSeconds,
    phaseDurationSeconds,
    phaseRemainingSeconds,
    totalWorkSeconds,
    isPhaseComplete: phaseRemainingSeconds <= 0 && phaseDurationSeconds > 0,
    progressRatio:
      phaseDurationSeconds > 0
        ? Math.min(1, phaseElapsedSeconds / phaseDurationSeconds)
        : 0,
  };
}

/**
 * Transitions a Pomodoro timer from work -> break or break -> work using pure timestamps.
 */
export function advancePomodoroPhase(
  state: ActiveFocusTimerState,
  nowMs: number = Date.now(),
  autoStart: boolean = false
): ActiveFocusTimerState {
  if (state.mode !== "pomodoro") return state;

  const snap = computeTimerSnapshot(state, nowMs);

  if (state.phase === "work") {
    const nextCycles = state.completedCycles + 1;
    const isLongBreak =
      state.cyclesBeforeLongBreak > 0 &&
      nextCycles % state.cyclesBeforeLongBreak === 0;
    const nextPhase: PomodoroPhase = isLongBreak ? "long_break" : "short_break";

    return {
      ...state,
      phase: nextPhase,
      accumulatedWorkSeconds: snap.totalWorkSeconds,
      completedCycles: nextCycles,
      phaseStartedAtMs: nowMs,
      phasePausedAtMs: autoStart ? null : nowMs,
      phasePausedTotalMs: 0,
      status: autoStart ? "active" : "paused",
    };
  }

  return {
    ...state,
    phase: "work",
    phaseStartedAtMs: nowMs,
    phasePausedAtMs: autoStart ? null : nowMs,
    phasePausedTotalMs: 0,
    status: autoStart ? "active" : "paused",
  };
}

export function pauseTimerState(
  state: ActiveFocusTimerState,
  nowMs: number = Date.now()
): ActiveFocusTimerState {
  if (state.status === "paused") return state;
  return {
    ...state,
    status: "paused",
    phasePausedAtMs: nowMs,
  };
}

export function resumeTimerState(
  state: ActiveFocusTimerState,
  nowMs: number = Date.now()
): ActiveFocusTimerState {
  if (state.status === "active") return state;
  const pausedDuration =
    state.phasePausedAtMs !== null ? Math.max(0, nowMs - state.phasePausedAtMs) : 0;
  return {
    ...state,
    status: "active",
    phasePausedAtMs: null,
    phasePausedTotalMs: state.phasePausedTotalMs + pausedDuration,
  };
}

export function formatDurationClock(totalSeconds: number): string {
  const rounded = Math.trunc(totalSeconds);
  const negative = rounded < 0;
  const abs = Math.abs(rounded);
  const hours = Math.floor(abs / 3600);
  const mins = Math.floor((abs % 3600) / 60);
  const secs = abs % 60;
  const base =
    hours > 0
      ? `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
      : `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  return negative ? `-${base}` : base;
}

export function formatMinutesHuman(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  if (safe < 60) return `${safe}m`;
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function buildFocusLaunchUrl(params: FocusTargetLaunchParams): string {
  const sp = new URLSearchParams();
  sp.set("targetType", params.targetType);
  if (params.targetId) sp.set("targetId", params.targetId);
  if (params.mode) sp.set("mode", params.mode);
  if (params.label) sp.set("label", params.label);
  if (params.courseId) sp.set("courseId", params.courseId);
  if (params.dsaTopicId) sp.set("dsaTopicId", params.dsaTopicId);
  if (params.dsaProblemId) sp.set("dsaProblemId", params.dsaProblemId);
  if (params.autostart !== false) sp.set("start", "1");
  return `/focus?${sp.toString()}`;
}
