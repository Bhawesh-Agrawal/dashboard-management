"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Pause, Play, Timer } from "lucide-react";
import { toast } from "sonner";
import {
  advancePomodoroPhase,
  computeTimerSnapshot,
  DEFAULT_FOCUS_SETTINGS,
  formatDurationClock,
  pauseTimerState,
  resumeTimerState,
  type ActiveFocusTimerState,
  type FocusModeValue,
  type FocusSettingsData,
  type FocusTargetTypeValue,
} from "../lib/timer-math";
import { syncDexieAfterServerAction } from "@/lib/sync/local-mutations";

async function postFocusApi<T>(payload: Record<string, unknown>): Promise<T> {
  const res = await fetch("/api/focus/session", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const json = (await res.json().catch(() => null)) as T | null;
  if (!json) {
    throw new Error(`Focus request failed (${res.status})`);
  }
  return json;
}

async function fetchActiveFocusApi(): Promise<{
  ok: boolean;
  activeSession: ActiveFocusTimerState | null;
}> {
  const res = await fetch("/api/focus/active", {
    method: "GET",
    credentials: "include",
    cache: "no-store",
  });
  if (!res.ok) {
    return { ok: false, activeSession: null };
  }
  return (await res.json()) as {
    ok: boolean;
    activeSession: ActiveFocusTimerState | null;
  };
}

const STORAGE_KEY = "codexdash_active_focus_v1";
const CLOSED_IDS_STORAGE_KEY = "codexdash_closed_focus_ids_v1";
const CLOSED_ID_TTL_MS = 15 * 60 * 1000;

function readRecentlyClosedIds(): Map<string, number> {
  const map = new Map<string, number>();
  if (typeof window === "undefined") return map;
  try {
    const raw = window.localStorage.getItem(CLOSED_IDS_STORAGE_KEY);
    if (!raw) return map;
    const parsed = JSON.parse(raw) as Record<string, number>;
    const now = Date.now();
    for (const [id, closedAt] of Object.entries(parsed)) {
      if (typeof closedAt === "number" && now - closedAt < CLOSED_ID_TTL_MS) {
        map.set(id, closedAt);
      }
    }
  } catch {
    // Ignore storage errors
  }
  return map;
}

function recordClosedSessionId(id: string) {
  if (typeof window === "undefined") return;
  try {
    const map = readRecentlyClosedIds();
    map.set(id, Date.now());
    const obj: Record<string, number> = {};
    for (const [k, v] of map.entries()) obj[k] = v;
    window.localStorage.setItem(CLOSED_IDS_STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // Ignore storage errors
  }
}

export interface StartFocusInput {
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
  settings?: FocusSettingsData;
  replaceActive?: boolean;
  replaceMode?: "complete" | "cancel";
}

interface FocusTimerContextValue {
  activeTimer: ActiveFocusTimerState | null;
  snapshot: ReturnType<typeof computeTimerSnapshot> | null;
  hydrateFromServer: (serverActive: ActiveFocusTimerState | null) => void;
  startTimer: (input: StartFocusInput) => Promise<void>;
  pauseTimer: () => Promise<void>;
  resumeTimer: () => Promise<void>;
  advancePhase: (autoStart?: boolean) => void;
  completeTimer: (opts?: { focusRating?: number | null; notes?: string | null }) => Promise<{
    ok: boolean;
    durationMinutes: number;
  }>;
  discardTimer: () => Promise<void>;
}

const FocusTimerContext = createContext<FocusTimerContextValue | null>(null);

function playCompletionChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99]; // C5 -> E5 -> G5
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.14 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.38);
    });
  } catch {
    // Ignore audio context errors in restricted browsers
  }
}

function readStoredTimer(): ActiveFocusTimerState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ActiveFocusTimerState;
    if (!parsed || !parsed.startedAtMs || !parsed.mode) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeStoredTimer(state: ActiveFocusTimerState | null) {
  if (typeof window === "undefined") return;
  try {
    if (!state) {
      window.localStorage.removeItem(STORAGE_KEY);
    } else {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function FocusProvider({ children }: { children: React.ReactNode }) {
  const [activeTimer, setActiveTimer] = useState<ActiveFocusTimerState | null>(null);
  const activeTimerRef = useRef<ActiveFocusTimerState | null>(null);
  const syncEpochRef = useRef<number>(0);
  const startInFlightRef = useRef<{
    clientRequestId: string;
    promise: Promise<string | null>;
  } | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const notifiedPhaseRef = useRef<string | null>(null);
  const router = useRouter();

  // Load persisted timer on mount
  useEffect(() => {
    const stored = readStoredTimer();
    if (stored) {
      activeTimerRef.current = stored;
      setActiveTimer(stored);
      setNowMs(Date.now());
    }
  }, []);

  // Tick every 500ms while active
  useEffect(() => {
    if (!activeTimer || activeTimer.status !== "active") return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 500);
    return () => window.clearInterval(id);
  }, [activeTimer]);

  const snapshot = useMemo(() => {
    if (!activeTimer) return null;
    return computeTimerSnapshot(activeTimer, nowMs);
  }, [activeTimer, nowMs]);

  // Trigger chime & toast when Pomodoro interval hits 0
  useEffect(() => {
    if (!activeTimer || !snapshot) return;
    if (activeTimer.mode !== "pomodoro" || activeTimer.status !== "active") return;
    if (!snapshot.isPhaseComplete) return;

    const phaseKey = `${activeTimer.clientRequestId}:${activeTimer.phase}:${activeTimer.completedCycles}`;
    if (notifiedPhaseRef.current === phaseKey) return;
    notifiedPhaseRef.current = phaseKey;

    playCompletionChime();
    if (activeTimer.phase === "work") {
      toast.success(`Focus block complete (${activeTimer.title}) — take a break!`);
    } else {
      toast.info("Break finished — ready for the next focus block.");
    }
  }, [activeTimer, snapshot]);

  const setAndPersist = useCallback(
    (updater: (prev: ActiveFocusTimerState | null) => ActiveFocusTimerState | null) => {
      setActiveTimer((prev) => {
        const next = updater(prev);
        activeTimerRef.current = next;
        writeStoredTimer(next);
        return next;
      });
    },
    []
  );

  const hydrateFromServer = useCallback(
    (serverActive: ActiveFocusTimerState | null) => {
      // Never resurrect a session that was just completed/cancelled locally while Dexie catches up
      if (serverActive?.sessionId && readRecentlyClosedIds().has(serverActive.sessionId)) {
        return;
      }

      const prev = activeTimerRef.current;
      if (!prev) {
        if (serverActive) {
          activeTimerRef.current = serverActive;
          writeStoredTimer(serverActive);
          setActiveTimer(serverActive);
        }
        return;
      }
      // If PhoneBox (or another tab) completed/cancelled or paused/resumed the same server session, reflect it here.
      // Never wipe a running local timer while offline — Dexie may simply be stale or missing the row.
      if (!serverActive && prev.sessionId) {
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          return;
        }
        activeTimerRef.current = null;
        writeStoredTimer(null);
        setActiveTimer(null);
        return;
      }
      if (serverActive && prev.sessionId === serverActive.sessionId) {
        if (
          prev.status !== serverActive.status ||
          prev.phasePausedAtMs !== serverActive.phasePausedAtMs ||
          prev.phasePausedTotalMs !== serverActive.phasePausedTotalMs
        ) {
          const synced: ActiveFocusTimerState = {
            ...prev,
            status: serverActive.status,
            phasePausedAtMs: serverActive.phasePausedAtMs,
            phasePausedTotalMs: serverActive.phasePausedTotalMs,
          };
          activeTimerRef.current = synced;
          writeStoredTimer(synced);
          setActiveTimer(synced);
          setNowMs(Date.now());
        }
      }
    },
    []
  );

  const startTimer = useCallback(
    async (input: StartFocusInput) => {
      const cfg = input.settings ?? DEFAULT_FOCUS_SETTINGS;
      const now = Date.now();
      const clientRequestId =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `focus-${now}-${Math.random().toString(36).slice(2, 8)}`;

      const optimistic: ActiveFocusTimerState = {
        sessionId: null,
        clientRequestId,
        mode: input.mode,
        targetType: input.targetType,
        title: input.title,
        courseId: input.courseId ?? null,
        courseName: input.courseName ?? null,
        taskId: input.taskId ?? null,
        assessmentId: input.assessmentId ?? null,
        projectId: input.projectId ?? null,
        dsaTopicId: input.dsaTopicId ?? null,
        dsaProblemId: input.dsaProblemId ?? null,
        status: "active",
        phase: "work",
        phaseStartedAtMs: now,
        phasePausedAtMs: null,
        phasePausedTotalMs: 0,
        accumulatedWorkSeconds: 0,
        completedCycles: 0,
        workMinutes: cfg.pomodoroWorkMin,
        shortBreakMinutes: cfg.shortBreakMin,
        longBreakMinutes: cfg.longBreakMin,
        cyclesBeforeLongBreak: cfg.cyclesBeforeLongBreak,
        startedAtMs: now,
      };

      setNowMs(now);
      activeTimerRef.current = optimistic;
      setAndPersist(() => optimistic);

      const startPromise = postFocusApi<
        { ok: true; id: string; title: string } | { ok: false; error: string }
      >({
        action: "start",
        mode: input.mode,
        targetType: input.targetType,
        title: input.title,
        courseId: input.courseId ?? null,
        taskId: input.taskId ?? null,
        assessmentId: input.assessmentId ?? null,
        projectId: input.projectId ?? null,
        dsaTopicId: input.dsaTopicId ?? null,
        dsaProblemId: input.dsaProblemId ?? null,
        plannedMinutes: input.mode === "pomodoro" ? cfg.pomodoroWorkMin : null,
        pomodoroWorkMin: input.mode === "pomodoro" ? cfg.pomodoroWorkMin : null,
        pomodoroBreakMin: input.mode === "pomodoro" ? cfg.shortBreakMin : null,
        clientRequestId,
        replaceActive: input.replaceActive ?? true,
        replaceMode: input.replaceMode ?? "cancel",
      })
        .then((res) => {
          if (res.ok) {
            setAndPersist((curr) =>
              curr && curr.clientRequestId === clientRequestId
                ? { ...curr, sessionId: res.id, title: res.title }
                : curr
            );
            syncDexieAfterServerAction();
            return res.id;
          }
          toast.error(res.error);
          return null;
        })
        .catch((err) => {
          toast.error(
            err instanceof Error
              ? err.message
              : "Running locally — could not sync session start"
          );
          return null;
        });

      startInFlightRef.current = { clientRequestId, promise: startPromise };
      await startPromise;
    },
    [setAndPersist]
  );

  const resolveSessionId = useCallback(async (curr: ActiveFocusTimerState): Promise<string | null> => {
    if (curr.sessionId) return curr.sessionId;
    if (startInFlightRef.current?.clientRequestId === curr.clientRequestId) {
      return await startInFlightRef.current.promise;
    }
    return null;
  }, []);

  const pauseTimer = useCallback(async () => {
    const prev = activeTimerRef.current;
    if (!prev || prev.status === "paused") return;

    const now = Date.now();
    const pausedTotalSec = Math.round(prev.phasePausedTotalMs / 1000);
    const cycles = prev.completedCycles;
    const pausedState = pauseTimerState(prev, now);

    setNowMs(now);
    activeTimerRef.current = pausedState;
    setAndPersist(() => pausedState);

    const targetId = await resolveSessionId(prev);
    if (targetId) {
      try {
        await postFocusApi({
          action: "pause",
          id: targetId,
          pausedAtMs: now,
          pausedSeconds: pausedTotalSec,
          completedCycles: cycles,
        });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Paused locally — sync failed");
      }
    }
  }, [resolveSessionId, setAndPersist]);

  const resumeTimer = useCallback(async () => {
    const prev = activeTimerRef.current;
    if (!prev || prev.status === "active") return;

    const now = Date.now();
    const next = resumeTimerState(prev, now);
    const pausedTotalSec = Math.round(next.phasePausedTotalMs / 1000);

    setNowMs(now);
    activeTimerRef.current = next;
    setAndPersist(() => next);

    const targetId = await resolveSessionId(prev);
    if (targetId) {
      try {
        await postFocusApi({
          action: "resume",
          id: targetId,
          pausedSeconds: pausedTotalSec,
        });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Resumed locally — sync failed");
      }
    }
  }, [resolveSessionId, setAndPersist]);

  // Sync active session state with server on focus/visibility regain and light 30s fallback
  useEffect(() => {
    if (!activeTimer?.sessionId) return;
    const syncNow = async () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      const epochAtStart = syncEpochRef.current;
      try {
        const res = await fetchActiveFocusApi();
        if (syncEpochRef.current !== epochAtStart) return;
        if (res.ok) hydrateFromServer(res.activeSession);
      } catch {
        // Offline or transient network error — keep local timer running untouched
      }
    };
    const id = window.setInterval(syncNow, 30_000);
    window.addEventListener("focus", syncNow);
    document.addEventListener("visibilitychange", syncNow);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", syncNow);
      document.removeEventListener("visibilitychange", syncNow);
    };
  }, [activeTimer?.sessionId, hydrateFromServer]);

  const advancePhase = useCallback(
    (autoStart: boolean = false) => {
      const now = Date.now();
      setNowMs(now);
      setAndPersist((prev) => {
        if (!prev) return prev;
        return advancePomodoroPhase(prev, now, autoStart);
      });
    },
    [setAndPersist]
  );

  const completeTimer = useCallback(
    async (opts?: { focusRating?: number | null; notes?: string | null }) => {
      const now = Date.now();
      const current = activeTimerRef.current;
      if (!current) return { ok: false, durationMinutes: 0 };

      const snap = computeTimerSnapshot(current, now);
      const durationSeconds = Math.max(0, snap.totalWorkSeconds);
      const durationMinutes = Math.max(1, Math.round(durationSeconds / 60));

      let sessionId = current.sessionId;
      try {
        if (!sessionId) {
          sessionId = await resolveSessionId(current);
        }
        if (!sessionId) {
          const started = await postFocusApi<
            { ok: true; id: string; title: string } | { ok: false; error: string }
          >({
            action: "start",
            mode: current.mode,
            targetType: current.targetType,
            title: current.title,
            courseId: current.courseId ?? null,
            taskId: current.taskId ?? null,
            assessmentId: current.assessmentId ?? null,
            projectId: current.projectId ?? null,
            dsaTopicId: current.dsaTopicId ?? null,
            dsaProblemId: current.dsaProblemId ?? null,
            clientRequestId: current.clientRequestId,
          });
          if (started.ok) sessionId = started.id;
        }

        if (!sessionId) {
          toast.error("Could not save focus session");
          return { ok: false, durationMinutes };
        }

        const res = await postFocusApi<{ ok: boolean; error?: string }>({
          action: "complete",
          id: sessionId,
          durationSeconds,
          completedCycles:
            current.mode === "pomodoro"
              ? current.phase === "work" && snap.isPhaseComplete
                ? current.completedCycles + 1
                : current.completedCycles
              : 0,
          focusRating: opts?.focusRating ?? null,
          notes: opts?.notes ?? null,
        });

        if (!res.ok) {
          toast.error(res.error || "Failed to save focus session");
          return { ok: false, durationMinutes };
        }

        syncEpochRef.current += 1;
        recordClosedSessionId(sessionId);
        activeTimerRef.current = null;
        setAndPersist(() => null);
        syncDexieAfterServerAction();
        router.refresh();
        return { ok: true, durationMinutes };
      } catch (err) {
        toast.error(
          err instanceof Error
            ? err.message
            : "Connection lost — focus session kept running so you can retry"
        );
        return { ok: false, durationMinutes };
      }
    },
    [resolveSessionId, router, setAndPersist]
  );

  const discardTimer = useCallback(async () => {
    const now = Date.now();
    const current = activeTimerRef.current;
    if (!current) return;
    const snap = computeTimerSnapshot(current, now);
    const sessionId = current.sessionId ?? (await resolveSessionId(current));
    if (sessionId) {
      try {
        await postFocusApi({
          action: "cancel",
          id: sessionId,
          durationSeconds: snap.totalWorkSeconds,
        });
        recordClosedSessionId(sessionId);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not cancel session on server");
        return;
      }
    }
    syncEpochRef.current += 1;
    activeTimerRef.current = null;
    setAndPersist(() => null);
    syncDexieAfterServerAction();
    router.refresh();
  }, [resolveSessionId, router, setAndPersist]);

  const value = useMemo<FocusTimerContextValue>(
    () => ({
      activeTimer,
      snapshot,
      hydrateFromServer,
      startTimer,
      pauseTimer,
      resumeTimer,
      advancePhase,
      completeTimer,
      discardTimer,
    }),
    [
      activeTimer,
      snapshot,
      hydrateFromServer,
      startTimer,
      pauseTimer,
      resumeTimer,
      advancePhase,
      completeTimer,
      discardTimer,
    ]
  );

  return (
    <FocusTimerContext.Provider value={value}>
      {children}
      <GlobalFocusPill />
    </FocusTimerContext.Provider>
  );
}

export function useFocusTimer() {
  const ctx = useContext(FocusTimerContext);
  if (!ctx) {
    throw new Error("useFocusTimer must be used within FocusProvider");
  }
  return ctx;
}

function GlobalFocusPill() {
  const pathname = usePathname();
  const ctx = useContext(FocusTimerContext);

  if (!ctx || !ctx.activeTimer || !ctx.snapshot) return null;
  if (pathname === "/focus" || pathname.startsWith("/focus?")) return null;

  const { activeTimer, snapshot, pauseTimer, resumeTimer } = ctx;
  const displaySec =
    activeTimer.mode === "pomodoro"
      ? snapshot.phaseRemainingSeconds
      : snapshot.totalWorkSeconds;

  return (
    <div
      className="fixed z-40 left-4 lg:left-72 bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] lg:bottom-6 flex items-center gap-2 rounded-full border border-border bg-card/95 backdrop-blur-md px-3 py-1.5 shadow-lg max-w-[calc(100vw-6rem)]"
      role="region"
      aria-label="Active focus timer"
    >
      <Link
        href="/focus"
        className="flex items-center gap-2 min-w-0 min-h-[36px] text-xs"
      >
        <span
          className={`h-2 w-2 rounded-full shrink-0 ${
            activeTimer.status === "active"
              ? "bg-primary animate-pulse"
              : "bg-muted-foreground"
          }`}
        />
        <Timer className="h-3.5 w-3.5 text-primary shrink-0" />
        <span className="truncate font-medium text-foreground max-w-[130px] sm:max-w-[190px]">
          {activeTimer.title}
        </span>
        <span className="font-mono font-semibold tabular-nums text-foreground shrink-0">
          {formatDurationClock(displaySec)}
        </span>
      </Link>
      <button
        type="button"
        onClick={() => {
          if (activeTimer.status === "active") void pauseTimer();
          else void resumeTimer();
        }}
        aria-label={activeTimer.status === "active" ? "Pause timer" : "Resume timer"}
        className="h-8 w-8 rounded-full border border-border bg-background hover:bg-accent flex items-center justify-center shrink-0 touch-manipulation"
      >
        {activeTimer.status === "active" ? (
          <Pause className="h-3.5 w-3.5" />
        ) : (
          <Play className="h-3.5 w-3.5" />
        )}
      </button>
    </div>
  );
}
