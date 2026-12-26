import { describe, expect, it } from "vitest";
import {
  advancePomodoroPhase,
  buildFocusLaunchUrl,
  computeTimerSnapshot,
  formatDurationClock,
  formatMinutesHuman,
  pauseTimerState,
  resumeTimerState,
  type ActiveFocusTimerState,
} from "../timer-math";

function makeBaseState(overrides: Partial<ActiveFocusTimerState> = {}): ActiveFocusTimerState {
  return {
    sessionId: "sess-1",
    clientRequestId: "req-1",
    mode: "pomodoro",
    targetType: "task",
    title: "Solve Graph DP",
    status: "active",
    phase: "work",
    phaseStartedAtMs: 1_000_000,
    phasePausedAtMs: null,
    phasePausedTotalMs: 0,
    accumulatedWorkSeconds: 0,
    completedCycles: 0,
    workMinutes: 25,
    shortBreakMinutes: 5,
    longBreakMinutes: 15,
    cyclesBeforeLongBreak: 4,
    startedAtMs: 1_000_000,
    ...overrides,
  };
}

describe("Focus timer-math", () => {
  it("computes Pomodoro countdown and pause/resume accurately across wall-clock gaps", () => {
    const start = makeBaseState();

    // 10 minutes elapsed
    const snap10m = computeTimerSnapshot(start, 1_000_000 + 10 * 60_000);
    expect(snap10m.phaseElapsedSeconds).toBe(600);
    expect(snap10m.phaseRemainingSeconds).toBe(900);
    expect(snap10m.totalWorkSeconds).toBe(600);
    expect(snap10m.isPhaseComplete).toBe(false);

    // Pause at 10m, stay paused for 5m, then resume
    const paused = pauseTimerState(start, 1_000_000 + 10 * 60_000);
    const snapWhilePaused = computeTimerSnapshot(paused, 1_000_000 + 15 * 60_000);
    expect(snapWhilePaused.phaseElapsedSeconds).toBe(600);

    const resumed = resumeTimerState(paused, 1_000_000 + 15 * 60_000);
    expect(resumed.phasePausedTotalMs).toBe(5 * 60_000);

    // 15 more active minutes (= 25m active total at t+30m)
    const snapDone = computeTimerSnapshot(resumed, 1_000_000 + 30 * 60_000);
    expect(snapDone.phaseElapsedSeconds).toBe(1500);
    expect(snapDone.phaseRemainingSeconds).toBe(0);
    expect(snapDone.isPhaseComplete).toBe(true);
    expect(snapDone.totalWorkSeconds).toBe(1500);
  });

  it("transitions Pomodoro through short breaks and long break after cyclesBeforeLongBreak", () => {
    let state = makeBaseState({ cyclesBeforeLongBreak: 2 });

    // Complete cycle 1 -> short_break
    state = advancePomodoroPhase(state, 1_000_000 + 25 * 60_000, true);
    expect(state.phase).toBe("short_break");
    expect(state.completedCycles).toBe(1);
    expect(state.accumulatedWorkSeconds).toBe(25 * 60);

    // Finish short break -> work
    state = advancePomodoroPhase(state, 1_000_000 + 30 * 60_000, true);
    expect(state.phase).toBe("work");

    // Complete cycle 2 -> long_break (since cyclesBeforeLongBreak = 2)
    state = advancePomodoroPhase(state, 1_000_000 + 55 * 60_000, false);
    expect(state.phase).toBe("long_break");
    expect(state.completedCycles).toBe(2);
    expect(state.status).toBe("paused");
    expect(state.accumulatedWorkSeconds).toBe(50 * 60);
  });

  it("counts Pomodoro overtime negatively and preserves full elapsed work seconds", () => {
    const start = makeBaseState();
    const overtimeMs = 1_000_000 + 2776 * 1000; // 46m 16s
    const snap = computeTimerSnapshot(start, overtimeMs);

    expect(snap.phaseElapsedSeconds).toBe(2776);
    expect(snap.phaseRemainingSeconds).toBe(-1276); // -21m 16s
    expect(snap.totalWorkSeconds).toBe(2776);
    expect(snap.isPhaseComplete).toBe(true);
    expect(snap.progressRatio).toBe(1);
    expect(formatDurationClock(snap.phaseRemainingSeconds)).toBe("-21:16");
    expect(formatDurationClock(-3605)).toBe("-1:00:05");
  });

  it("computes Stopwatch count-up accurately", () => {
    const sw = makeBaseState({ mode: "stopwatch" });
    const snap = computeTimerSnapshot(sw, 1_000_000 + 75 * 60_000);
    expect(snap.totalWorkSeconds).toBe(75 * 60);
    expect(snap.isPhaseComplete).toBe(false);
    expect(formatDurationClock(snap.totalWorkSeconds)).toBe("1:15:00");
    expect(formatMinutesHuman(75)).toBe("1h 15m");
  });

  it("builds cross-page launch URLs cleanly", () => {
    const url = buildFocusLaunchUrl({
      targetType: "task",
      targetId: "t-123",
      label: "Finish OS Lab",
      courseId: "c-1",
    });
    expect(url).toContain("/focus?");
    expect(url).toContain("targetType=task");
    expect(url).toContain("targetId=t-123");
    expect(url).toContain("courseId=c-1");
    expect(url).toContain("start=1");
  });
});
