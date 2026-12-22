"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useLiveQuery } from "dexie-react-hooks";
import {
  SYNC_STORAGE_KEYS,
  clearAllDexieTables,
  db,
  enqueueOutboxMutation,
} from "@/lib/sync/db";
import { syncManager } from "@/lib/sync/sync-manager";
import { getTodayInTimezone } from "@/lib/timezone";
import type {
  PartnerBundle,
  PartnerFocusSessionItem,
  PartnerProfileSummary,
  PartnerReactionItem,
  PartnerRoutineCompletionItem,
  PartnerRoutineItem,
  PartnerTaskItem,
  RoutineKindValue,
} from "../types";
import {
  embedRoutineIdInNotes,
  extractRoutineIdFromNotes,
  stripRoutineMarkerFromNotes,
} from "./routine-focus";

function mapProfileFromBundle(
  p: PartnerProfileSummary,
  ownerUserId: string
) {
  return {
    id: p.id,
    ownerUserId,
    slot: p.slot,
    appMode: p.appMode,
    displayName: p.displayName,
    username: p.username,
    avatarUrl: p.avatarUrl,
    bio: p.bio,
    accentColor: p.accentColor,
    identityColor: p.identityColor,
    themeMode: p.themeMode,
    timezone: p.timezone,
    dailyTodoGoal: p.dailyTodoGoal,
    dailyHabitGoal: p.dailyHabitGoal,
    dailyFocusGoalMin: p.dailyFocusGoalMin,
    pomodoroWorkMin: p.pomodoroWorkMin,
    shortBreakMin: p.shortBreakMin,
    longBreakMin: p.longBreakMin,
    soundEnabled: p.soundEnabled,
    autoStartBreaks: p.autoStartBreaks,
    shareTodos: p.shareTodos,
    shareRoutines: p.shareRoutines,
    shareHabits: p.shareHabits,
    shareLiveFocus: p.shareLiveFocus,
    updatedAt: new Date().toISOString(),
  };
}

export interface CreatePartnerTaskInput {
  title: string;
  notes?: string | null;
  dueDate?: string | null;
  scheduledStart?: string | null;
  scheduledEnd?: string | null;
  priority?: number;
  estimatedDuration?: number | null;
  shareWithPartner?: boolean;
}

export interface CreatePartnerRoutineInput {
  name: string;
  kind: RoutineKindValue;
  timeOfDay: "morning" | "afternoon" | "evening" | "anytime";
  specificTime?: string | null;
  activeDays: string[];
  streakGoal?: number | null;
  icon?: string | null;
  color?: string | null;
  targetValue?: number | null;
  unit?: string | null;
  shareWithPartner?: boolean;
}

const PENDING_FOCUS_ACTIONS_KEY = "codexdash_pending_partner_focus_v1";
const FOCUS_FETCH_TIMEOUT_MS = 12_000;

type PendingFocusAction =
  | { action: "pause" | "resume" | "cancel"; sessionId: string; queuedAt: string }
  | {
      action: "complete";
      sessionId: string;
      durationSeconds?: number;
      completedCycles?: number;
      focusRating?: number | null;
      notes?: string | null;
      markTaskDone?: boolean;
      markRoutineDone?: boolean;
      queuedAt: string;
    };

function readPendingFocusActions(): PendingFocusAction[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(PENDING_FOCUS_ACTIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PendingFocusAction[]) : [];
  } catch {
    return [];
  }
}

function writePendingFocusActions(items: PendingFocusAction[]) {
  if (typeof window === "undefined") return;
  try {
    if (items.length === 0) {
      window.localStorage.removeItem(PENDING_FOCUS_ACTIONS_KEY);
    } else {
      window.localStorage.setItem(PENDING_FOCUS_ACTIONS_KEY, JSON.stringify(items));
    }
  } catch {
    // Ignore storage quota errors
  }
}

function enqueuePendingFocusAction(entry: PendingFocusAction) {
  const current = readPendingFocusActions().filter(
    (item) => !(item.sessionId === entry.sessionId && item.action === entry.action)
  );
  // If completing/cancelling, drop any older pause/resume queued for the same session.
  const filtered =
    entry.action === "complete" || entry.action === "cancel"
      ? current.filter((item) => item.sessionId !== entry.sessionId)
      : current;
  writePendingFocusActions([...filtered, entry]);
}

async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

function isOfflineOrNetworkError(err: unknown): boolean {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  if (err instanceof DOMException && err.name === "AbortError") return true;
  if (err instanceof TypeError) return true;
  return false;
}

/**
 * Local-first Dexie + Outbox + Realtime hook powering both the Partner App (`/p/*`)
 * and the personal Partner Hub (`/partner`).
 */
export function usePartnerSync(initialBundle: PartnerBundle) {
  const hydratedRef = useRef(false);
  const [polledLiveSession, setPolledLiveSession] =
    useState<PartnerFocusSessionItem | null>(null);

  // Hydrate Dexie on mount with initial server bundle (preserving dirty rows)
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;

    async function hydrate() {
      try {
        const ownerUserId = initialBundle.currentUserId;
        const storedUserId =
          typeof window !== "undefined"
            ? window.localStorage.getItem(SYNC_STORAGE_KEYS.ACTIVE_USER_ID)
            : null;
        const existingProfiles = await db.personProfiles.toArray().catch(() => []);
        const hasForeignProfiles = existingProfiles.some(
          (p) => Boolean(p.ownerUserId) && p.ownerUserId !== ownerUserId
        );

        if (
          (storedUserId && storedUserId !== ownerUserId) ||
          hasForeignProfiles
        ) {
          await clearAllDexieTables();
        }

        if (typeof window !== "undefined" && ownerUserId) {
          window.localStorage.setItem(
            SYNC_STORAGE_KEYS.ACTIVE_USER_ID,
            ownerUserId
          );
        }

        await db.personProfiles.bulkPut([
          mapProfileFromBundle(initialBundle.activeProfile, ownerUserId),
          mapProfileFromBundle(initialBundle.otherProfile, ownerUserId),
        ]);

        // Merge tasks without clobbering dirty rows
        const existingTasks = await db.tasks
          .bulkGet(initialBundle.tasks.map((t) => t.id))
          .catch(() => []);
        const tasksToPut = initialBundle.tasks
          .map((t, idx) => ({ t, prev: existingTasks[idx] }))
          .filter(({ prev }) => !prev?.dirty)
          .map(({ t, prev }) => ({
            id: t.id,
            userId: t.userId,
            profileId: t.profileId,
            shareWithPartner: t.shareWithPartner,
            scheduledStart: t.scheduledStart,
            scheduledEnd: t.scheduledEnd,
            title: t.title,
            notes: t.notes,
            dueDate: t.dueDate,
            priority: t.priority,
            status: t.status,
            courseId: prev?.courseId ?? null,
            projectId: prev?.projectId ?? null,
            domainId: prev?.domainId ?? null,
            starred: prev?.starred ?? false,
            completedAt: t.completedAt,
            estimatedDuration: t.estimatedDuration,
            sortPriority: prev?.sortPriority ?? null,
            createdAt: t.createdAt,
            updatedAt: t.updatedAt,
            courseName: prev?.courseName ?? null,
            courseColor: prev?.courseColor ?? null,
            projectName: prev?.projectName ?? null,
            projectColor: prev?.projectColor ?? null,
            dirty: 0 as const,
            _deleted: 0 as const,
          }));
        if (tasksToPut.length > 0) {
          await db.tasks.bulkPut(tasksToPut);
        }

        const existingRoutines = await db.routines
          .bulkGet(initialBundle.routines.map((r) => r.id))
          .catch(() => []);
        const routinesToPut = initialBundle.routines
          .filter((_, idx) => !existingRoutines[idx]?.dirty)
          .map((r) => ({
            id: r.id,
            userId: r.userId,
            profileId: r.profileId,
            kind: r.kind,
            icon: r.icon,
            color: r.color,
            targetValue: r.targetValue,
            unit: r.unit,
            shareWithPartner: r.shareWithPartner,
            name: r.name,
            timeOfDay: r.timeOfDay,
            specificTime: r.specificTime,
            streakGoal: r.streakGoal,
            activeDays: r.activeDays,
            category: null,
            flowTrigger: null,
            createdAt: r.createdAt,
            updatedAt: r.updatedAt,
            dirty: 0 as const,
            _deleted: 0 as const,
          }));
        if (routinesToPut.length > 0) {
          await db.routines.bulkPut(routinesToPut);
        }

        if (initialBundle.routineCompletions.length > 0) {
          await db.routineCompletions.bulkPut(initialBundle.routineCompletions);
        }

        // Never overwrite sessions that still have an offline-queued action waiting to sync.
        const pendingIds = new Set(readPendingFocusActions().map((p) => p.sessionId));
        if (initialBundle.focusSessions.length > 0) {
          const existingSessions = await db.focusSessions
            .bulkGet(initialBundle.focusSessions.map((fs) => fs.id))
            .catch(() => []);
          const toPut = initialBundle.focusSessions
            .map((fs, idx) => ({ fs, prev: existingSessions[idx] }))
            .filter(({ fs }) => !pendingIds.has(fs.id));
          if (toPut.length > 0) {
            await db.focusSessions.bulkPut(
              toPut.map(({ fs, prev }) => ({
                id: fs.id,
                userId: fs.userId,
                profileId: fs.profileId,
                shareWithPartner: fs.shareWithPartner,
                mode: fs.mode,
                targetType: fs.targetType,
                status: fs.status,
                title: fs.title,
                notes: embedRoutineIdInNotes(fs.notes, fs.routineId),
                focusRating: fs.focusRating,
                courseId: prev?.courseId ?? null,
                courseName: prev?.courseName ?? null,
                taskId: fs.taskId,
                assessmentId: prev?.assessmentId ?? null,
                projectId: prev?.projectId ?? null,
                dsaTopicId: prev?.dsaTopicId ?? null,
                dsaProblemId: prev?.dsaProblemId ?? null,
                plannedMinutes: fs.plannedMinutes,
                pomodoroWorkMin: fs.pomodoroWorkMin,
                pomodoroBreakMin: fs.pomodoroBreakMin,
                completedCycles: fs.completedCycles,
                startedAt: fs.startedAt,
                pausedAt: fs.pausedAt,
                pausedSeconds: fs.pausedSeconds,
                endedAt: fs.endedAt,
                durationSeconds: fs.durationSeconds,
                localDate: fs.localDate,
                updatedAt: fs.updatedAt,
              }))
            );
          }
        }

        // Reconcile any stale active/paused partner rows in Dexie against initial SSR truth
        const serverActiveIds = new Set(
          initialBundle.focusSessions
            .filter((fs) => fs.status === "active" || fs.status === "paused")
            .map((fs) => fs.id)
        );
        const staleActiveRows = await db.focusSessions
          .filter(
            (fs) =>
              (fs.status === "active" || fs.status === "paused") &&
              fs.userId !== ownerUserId &&
              !serverActiveIds.has(fs.id)
          )
          .toArray();
        if (staleActiveRows.length > 0) {
          const nowIso = new Date().toISOString();
          await Promise.all(
            staleActiveRows.map((row) =>
              db.focusSessions.update(row.id, {
                status: "cancelled",
                endedAt: row.endedAt ?? nowIso,
                updatedAt: nowIso,
              })
            )
          );
        }

        if (initialBundle.reactions.length > 0) {
          await db.partnerReactions.bulkPut(initialBundle.reactions);
        }
      } catch (err) {
        console.error("[usePartnerSync] Dexie hydration warning:", err);
      }
    }

    void hydrate();
  }, [initialBundle]);

  // Live Dexie queries
  const dexieProfiles = useLiveQuery(() => db.personProfiles.toArray(), []);
  const dexieTasks = useLiveQuery(
    () => db.tasks.where("_deleted").equals(0).toArray(),
    []
  );
  const dexieRoutines = useLiveQuery(
    () => db.routines.where("_deleted").equals(0).toArray(),
    []
  );
  const dexieCompletions = useLiveQuery(
    () => db.routineCompletions.toArray(),
    []
  );
  const dexieFocus = useLiveQuery(() => db.focusSessions.toArray(), []);
  const dexieReactions = useLiveQuery(
    () => db.partnerReactions.orderBy("createdAt").reverse().limit(60).toArray(),
    []
  );

  const activeProfile: PartnerProfileSummary = useMemo(() => {
    const found = dexieProfiles?.find(
      (p) =>
        p.id === initialBundle.activeProfile.id &&
        (!p.ownerUserId || p.ownerUserId === initialBundle.currentUserId)
    );
    return found ? { ...initialBundle.activeProfile, ...found } : initialBundle.activeProfile;
  }, [dexieProfiles, initialBundle.activeProfile, initialBundle.currentUserId]);

  const otherProfile: PartnerProfileSummary = useMemo(() => {
    const found = dexieProfiles?.find(
      (p) =>
        p.id === initialBundle.otherProfile.id &&
        (!p.ownerUserId || p.ownerUserId === initialBundle.currentUserId)
    );
    return found ? { ...initialBundle.otherProfile, ...found } : initialBundle.otherProfile;
  }, [dexieProfiles, initialBundle.otherProfile, initialBundle.currentUserId]);

  const primaryProfileId =
    activeProfile.slot === "primary" ? activeProfile.id : otherProfile.id;
  const partnerProfileId =
    activeProfile.slot === "partner" ? activeProfile.id : otherProfile.id;
  const partnerSlot: "primary" | "partner" =
    activeProfile.slot === "primary" ? "partner" : "primary";

  const isTwoAccount = initialBundle.partnerConnected;
  const isPartnerLite = activeProfile.appMode === "partner_lite";

  const allowedUserIds = useMemo(() => {
    const set = new Set<string>([initialBundle.currentUserId]);
    if (initialBundle.partnerUserId) set.add(initialBundle.partnerUserId);
    return set;
  }, [initialBundle.currentUserId, initialBundle.partnerUserId]);

  const resolveOwnerSlot = useCallback(
    (
      profileId: string | null | undefined,
      itemUserId?: string | null
    ): "primary" | "partner" => {
      if (isTwoAccount) {
        if (itemUserId && itemUserId !== initialBundle.currentUserId) {
          return "partner";
        }
        if (itemUserId === initialBundle.currentUserId) {
          return "primary";
        }
        if (profileId === otherProfile.id) return "partner";
        return "primary";
      }
      return profileId === partnerProfileId ? "partner" : "primary";
    },
    [isTwoAccount, initialBundle.currentUserId, otherProfile.id, partnerProfileId]
  );

  const focusSessions: PartnerFocusSessionItem[] = useMemo(() => {
    if (!dexieFocus) return initialBundle.focusSessions;
    return dexieFocus
      .filter((fs) => {
        if (isPartnerLite && !fs.userId) return false;
        if (fs.userId && !allowedUserIds.has(fs.userId)) return false;
        const fsSlot = resolveOwnerSlot(fs.profileId, fs.userId);
        if (fsSlot === activeProfile.slot) return true;
        if (!initialBundle.partnerConnected) return false;
        if (fs.shareWithPartner === false) return false;
        if (fs.status === "active" || fs.status === "paused") {
          return otherProfile.shareLiveFocus;
        }
        return true;
      })
      .map((fs) => ({
        id: fs.id,
        userId: fs.userId,
        profileId: fs.profileId ?? null,
        ownerSlot: resolveOwnerSlot(fs.profileId, fs.userId),
        mode: (fs.mode as "pomodoro" | "stopwatch") ?? "pomodoro",
        targetType: fs.targetType,
        status: (fs.status as PartnerFocusSessionItem["status"]) ?? "completed",
        title: fs.title,
        notes: stripRoutineMarkerFromNotes(fs.notes),
        focusRating: fs.focusRating,
        taskId: fs.taskId,
        routineId: extractRoutineIdFromNotes(fs.notes),
        plannedMinutes: fs.plannedMinutes,
        pomodoroWorkMin: fs.pomodoroWorkMin,
        pomodoroBreakMin: fs.pomodoroBreakMin,
        completedCycles: fs.completedCycles,
        startedAt: fs.startedAt,
        pausedAt: fs.pausedAt,
        pausedSeconds: fs.pausedSeconds,
        endedAt: fs.endedAt,
        durationSeconds: fs.durationSeconds,
        localDate: fs.localDate,
        shareWithPartner: fs.shareWithPartner ?? true,
        updatedAt: fs.updatedAt,
      }))
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }, [
    dexieFocus,
    initialBundle.focusSessions,
    initialBundle.partnerConnected,
    isPartnerLite,
    allowedUserIds,
    resolveOwnerSlot,
    activeProfile.slot,
    otherProfile.shareLiveFocus,
  ]);

  // Pre-compute focused minutes per task in O(F)
  const focusedMinutesByTask = useMemo(() => {
    const map = new Map<string, number>();
    for (const fs of focusSessions) {
      if (fs.status === "completed" && fs.taskId) {
        map.set(
          fs.taskId,
          (map.get(fs.taskId) ?? 0) + Math.round(fs.durationSeconds / 60)
        );
      }
    }
    return map;
  }, [focusSessions]);

  const tasks: PartnerTaskItem[] = useMemo(() => {
    if (!dexieTasks) return initialBundle.tasks;
    return dexieTasks
      .filter((t) => {
        if (isPartnerLite && !t.userId) return false;
        if (t.userId && !allowedUserIds.has(t.userId)) return false;
        const tSlot = resolveOwnerSlot(t.profileId, t.userId);
        if (tSlot === activeProfile.slot) return true;
        return (
          initialBundle.partnerConnected &&
          (Boolean(t.shareWithPartner) || !t.profileId) &&
          otherProfile.shareTodos
        );
      })
      .map((t) => ({
        id: t.id,
        userId: t.userId,
        profileId: t.profileId ?? null,
        ownerSlot: resolveOwnerSlot(t.profileId, t.userId),
        title: t.title,
        notes: t.notes,
        dueDate: t.dueDate,
        scheduledStart: t.scheduledStart ?? null,
        scheduledEnd: t.scheduledEnd ?? null,
        priority: t.priority,
        status: t.status,
        completedAt: t.completedAt,
        estimatedDuration: t.estimatedDuration,
        shareWithPartner: Boolean(t.shareWithPartner),
        focusedMinutes: focusedMinutesByTask.get(t.id) ?? 0,
        createdAt: t.createdAt,
        updatedAt: t.updatedAt,
      }))
      .sort((a, b) => {
        if (a.status !== b.status) return a.status === "open" ? -1 : 1;
        return a.priority - b.priority;
      });
  }, [
    dexieTasks,
    initialBundle.tasks,
    initialBundle.partnerConnected,
    isPartnerLite,
    allowedUserIds,
    resolveOwnerSlot,
    activeProfile.slot,
    otherProfile.shareTodos,
    focusedMinutesByTask,
  ]);

  const routines: PartnerRoutineItem[] = useMemo(() => {
    if (!dexieRoutines) return initialBundle.routines;
    return dexieRoutines
      .filter((r) => {
        if (isPartnerLite && !r.userId) return false;
        if (r.userId && !allowedUserIds.has(r.userId)) return false;
        const rSlot = resolveOwnerSlot(r.profileId, r.userId);
        if (rSlot === activeProfile.slot) return true;
        if (!initialBundle.partnerConnected || r.shareWithPartner === false) return false;
        return r.kind === "habit" ? otherProfile.shareHabits : otherProfile.shareRoutines;
      })
      .map((r) => ({
        id: r.id,
        userId: r.userId,
        profileId: r.profileId ?? null,
        ownerSlot: resolveOwnerSlot(r.profileId, r.userId),
        name: r.name,
        kind: (r.kind as RoutineKindValue) ?? "daily_task",
        timeOfDay: (r.timeOfDay as PartnerRoutineItem["timeOfDay"]) ?? "anytime",
        specificTime: r.specificTime,
        streakGoal: r.streakGoal,
        activeDays: r.activeDays ?? [],
        icon: r.icon ?? null,
        color: r.color ?? null,
        targetValue: r.targetValue ?? null,
        unit: r.unit ?? null,
        shareWithPartner: r.shareWithPartner ?? true,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      }));
  }, [
    dexieRoutines,
    initialBundle.routines,
    initialBundle.partnerConnected,
    isPartnerLite,
    allowedUserIds,
    resolveOwnerSlot,
    activeProfile.slot,
    otherProfile.shareHabits,
    otherProfile.shareRoutines,
  ]);

  const routineCompletions: PartnerRoutineCompletionItem[] = useMemo(() => {
    if (!dexieCompletions) return initialBundle.routineCompletions;
    const allowedRoutineIds = new Set(routines.map((r) => r.id));
    return dexieCompletions
      .filter((c) => allowedRoutineIds.has(c.routineId))
      .map((c) => ({
        id: c.id,
        routineId: c.routineId,
        date: c.date,
        value: c.value ?? 1,
        completedAt: c.completedAt,
      }));
  }, [dexieCompletions, initialBundle.routineCompletions, routines]);

  const reactions: PartnerReactionItem[] = useMemo(() => {
    if (!dexieReactions) return initialBundle.reactions;
    return dexieReactions;
  }, [dexieReactions, initialBundle.reactions]);

  // Poll lightweight live partner status on mount, visibility change, and every 5s
  useEffect(() => {
    if (!initialBundle.partnerConnected) return;
    let active = true;
    const pollLive = async () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      try {
        const res = await fetch("/api/partner/live", {
          credentials: "include",
          cache: "no-store",
        });
        if (!res.ok || !active) return;
        const data = (await res.json()) as {
          partnerLiveSession: {
            id: string;
            userId?: string;
            mode: "pomodoro" | "stopwatch";
            status: "active" | "paused";
            title: string;
            taskId: string | null;
            plannedMinutes: number | null;
            pomodoroWorkMin: number | null;
            completedCycles: number;
            startedAt: string;
            pausedAt: string | null;
            pausedSeconds: number;
            localDate: string;
          } | null;
          lastCompletedSession?: {
            id: string;
            title: string;
            durationSeconds: number;
            endedAt: string | null;
          } | null;
          recentReactions?: PartnerReactionItem[];
        };
        if (!active) return;

        const partnerUid =
          data.partnerLiveSession?.userId ?? initialBundle.partnerUserId ?? "";

        if (data.partnerLiveSession) {
          const liveItem: PartnerFocusSessionItem = {
            ...data.partnerLiveSession,
            userId: partnerUid,
            profileId: otherProfile.id,
            ownerSlot: partnerSlot,
            targetType: data.partnerLiveSession.taskId ? "task" : "general",
            notes: null,
            focusRating: null,
            routineId: null,
            pomodoroBreakMin: null,
            endedAt: null,
            durationSeconds: 0,
            shareWithPartner: true,
            updatedAt:
              data.partnerLiveSession.pausedAt ?? data.partnerLiveSession.startedAt,
          };
          setPolledLiveSession(liveItem);

          await db.focusSessions
            .put({
              id: liveItem.id,
              userId: liveItem.userId,
              profileId: liveItem.profileId,
              shareWithPartner: true,
              mode: liveItem.mode,
              targetType: liveItem.targetType,
              status: liveItem.status,
              title: liveItem.title,
              notes: null,
              focusRating: null,
              courseId: null,
              courseName: null,
              taskId: liveItem.taskId,
              assessmentId: null,
              projectId: null,
              dsaTopicId: null,
              dsaProblemId: null,
              plannedMinutes: liveItem.plannedMinutes,
              pomodoroWorkMin: liveItem.pomodoroWorkMin,
              pomodoroBreakMin: null,
              completedCycles: liveItem.completedCycles,
              startedAt: liveItem.startedAt,
              pausedAt: liveItem.pausedAt,
              pausedSeconds: liveItem.pausedSeconds,
              endedAt: null,
              durationSeconds: 0,
              localDate: liveItem.localDate,
              updatedAt: liveItem.updatedAt,
            })
            .catch(() => {});
        } else {
          setPolledLiveSession(null);
          // Reconcile any stale active/paused partner focus rows in Dexie
          const staleRows = await db.focusSessions
            .filter(
              (fs) =>
                (fs.status === "active" || fs.status === "paused") &&
                (fs.userId === initialBundle.partnerUserId ||
                  (Boolean(fs.userId) && fs.userId !== initialBundle.currentUserId) ||
                  fs.profileId === otherProfile.id)
            )
            .toArray()
            .catch(() => []);
          if (staleRows.length > 0) {
            const nowIso = new Date().toISOString();
            await Promise.all(
              staleRows.map((row) => {
                const isLastCompleted = data.lastCompletedSession?.id === row.id;
                return db.focusSessions
                  .update(row.id, {
                    status: isLastCompleted ? "completed" : "cancelled",
                    durationSeconds: isLastCompleted
                      ? data.lastCompletedSession!.durationSeconds
                      : row.durationSeconds,
                    endedAt:
                      (isLastCompleted ? data.lastCompletedSession!.endedAt : null) ??
                      nowIso,
                    updatedAt: nowIso,
                  })
                  .catch(() => {});
              })
            );
          }
        }

        if (data.recentReactions?.length) {
          await db.partnerReactions.bulkPut(data.recentReactions).catch(() => {});
        }
      } catch {
        // Silent background refresh
      }
    };

    void pollLive();
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        return;
      }
      void pollLive();
    }, 5_000);
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void pollLive();
      }
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibility);
    }
    return () => {
      active = false;
      clearInterval(interval);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibility);
      }
    };
  }, [
    initialBundle.partnerConnected,
    initialBundle.partnerUserId,
    initialBundle.currentUserId,
    otherProfile.id,
    partnerSlot,
  ]);

  const livePartnerSession = useMemo(() => {
    const fromDexie =
      focusSessions.find(
        (fs) =>
          fs.ownerSlot === partnerSlot &&
          (fs.status === "active" || fs.status === "paused")
      ) ?? null;
    return fromDexie ?? polledLiveSession;
  }, [focusSessions, partnerSlot, polledLiveSession]);

  // ─── Offline-First Mutations ─────────────────────────────────

  const createPartnerTask = useCallback(
    async (input: CreatePartnerTaskInput): Promise<string> => {
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const shareWithPartner = input.shareWithPartner ?? true;

      const record = {
        id,
        userId: null,
        profileId: activeProfile.id,
        shareWithPartner,
        scheduledStart: input.scheduledStart ?? null,
        scheduledEnd: input.scheduledEnd ?? null,
        title: input.title.trim(),
        notes: input.notes?.trim() || null,
        dueDate: input.dueDate ?? null,
        priority: input.priority ?? 2,
        status: "open" as const,
        courseId: null,
        projectId: null,
        domainId: null,
        starred: false,
        completedAt: null,
        estimatedDuration: input.estimatedDuration ?? null,
        sortPriority: null,
        createdAt: now,
        updatedAt: now,
        courseName: null,
        courseColor: null,
        projectName: null,
        projectColor: null,
        dirty: 1 as const,
        _deleted: 0 as const,
      };

      await db.tasks.put(record);
      await enqueueOutboxMutation({
        table: "tasks",
        op: "upsert",
        recordId: id,
        payload: {
          title: record.title,
          notes: record.notes,
          dueDate: record.dueDate,
          scheduledStart: record.scheduledStart,
          scheduledEnd: record.scheduledEnd,
          priority: record.priority,
          status: "open",
          estimatedDuration: record.estimatedDuration,
          profileId: activeProfile.id,
          shareWithPartner,
        },
      });
      void syncManager.refreshDirtyCount();
      syncManager.scheduleOutboxFlush();
      return id;
    },
    [activeProfile.id]
  );

  const togglePartnerTask = useCallback(
    async (taskId: string): Promise<void> => {
      const existing = await db.tasks.get(taskId);
      if (!existing) return;
      const isMine =
        activeProfile.slot === "primary"
          ? !existing.profileId || existing.profileId === primaryProfileId
          : existing.profileId === partnerProfileId;
      if (!isMine) return;

      const nextStatus = existing.status === "done" ? "open" : "done";
      const now = new Date().toISOString();
      const completedAt = nextStatus === "done" ? now : null;

      await db.tasks.update(taskId, {
        status: nextStatus,
        completedAt,
        updatedAt: now,
        dirty: 1,
      });
      await enqueueOutboxMutation({
        table: "tasks",
        op: "upsert",
        recordId: taskId,
        payload: { status: nextStatus },
      });
      void syncManager.refreshDirtyCount();
      syncManager.scheduleOutboxFlush();
    },
    [activeProfile.slot, primaryProfileId, partnerProfileId]
  );

  const updatePartnerTask = useCallback(
    async (taskId: string, patch: Partial<CreatePartnerTaskInput>): Promise<void> => {
      const now = new Date().toISOString();
      const existing = await db.tasks.get(taskId);
      const profileIdPatch =
        patch.shareWithPartner !== undefined && !existing?.profileId
          ? { profileId: activeProfile.id }
          : {};
      await db.tasks.update(taskId, {
        ...patch,
        ...profileIdPatch,
        updatedAt: now,
        dirty: 1,
      });
      await enqueueOutboxMutation({
        table: "tasks",
        op: "upsert",
        recordId: taskId,
        payload: { ...patch, ...profileIdPatch } as Record<string, unknown>,
      });
      void syncManager.refreshDirtyCount();
      syncManager.scheduleOutboxFlush();
    },
    [activeProfile.id]
  );

  const deletePartnerTask = useCallback(async (taskId: string): Promise<void> => {
    await db.tasks.update(taskId, {
      _deleted: 1,
      dirty: 1,
      updatedAt: new Date().toISOString(),
    });
    await enqueueOutboxMutation({
      table: "tasks",
      op: "delete",
      recordId: taskId,
      payload: {},
    });
    void syncManager.refreshDirtyCount();
    syncManager.scheduleOutboxFlush();
  }, []);

  const createPartnerRoutine = useCallback(
    async (input: CreatePartnerRoutineInput): Promise<string> => {
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const shareWithPartner = input.shareWithPartner ?? true;

      const record = {
        id,
        userId: null,
        profileId: activeProfile.id,
        kind: input.kind,
        icon: input.icon ?? null,
        color: input.color ?? null,
        targetValue: input.targetValue ?? null,
        unit: input.unit ?? null,
        shareWithPartner,
        name: input.name.trim(),
        timeOfDay: input.timeOfDay,
        specificTime: input.specificTime ?? null,
        streakGoal: input.streakGoal ?? null,
        activeDays: input.activeDays,
        category: null,
        flowTrigger: null,
        createdAt: now,
        updatedAt: now,
        dirty: 1 as const,
        _deleted: 0 as const,
      };

      await db.routines.put(record);
      await enqueueOutboxMutation({
        table: "routines",
        op: "upsert",
        recordId: id,
        payload: {
          name: record.name,
          kind: record.kind,
          timeOfDay: record.timeOfDay,
          specificTime: record.specificTime,
          streakGoal: record.streakGoal,
          activeDays: record.activeDays,
          icon: record.icon,
          color: record.color,
          targetValue: record.targetValue,
          unit: record.unit,
          profileId: activeProfile.id,
          shareWithPartner,
        },
      });
      void syncManager.refreshDirtyCount();
      syncManager.scheduleOutboxFlush();
      return id;
    },
    [activeProfile.id]
  );

  const togglePartnerRoutineCompletion = useCallback(
    async (routineId: string, dateStr?: string, nextValue?: number): Promise<void> => {
      const targetDate = dateStr ?? getTodayInTimezone(activeProfile.timezone);
      const existing = await db.routineCompletions
        .where("[routineId+date]")
        .equals([routineId, targetDate])
        .first()
        .catch(async () => {
          const all = await db.routineCompletions
            .where("routineId")
            .equals(routineId)
            .toArray();
          return all.find((c) => c.date === targetDate);
        });

      const routine = await db.routines.get(routineId);
      const target = Math.max(1, routine?.targetValue ?? 1);

      if (existing && (nextValue === undefined || nextValue <= 0)) {
        await db.routineCompletions.delete(existing.id);
        await enqueueOutboxMutation({
          table: "routineCompletions",
          op: "delete",
          recordId: existing.id,
          payload: { routineId, date: targetDate },
        });
      } else {
        const id = existing?.id ?? crypto.randomUUID();
        const completedAt = new Date().toISOString();
        const val = nextValue ?? (existing ? Math.min(target, (existing.value ?? 1) + 1) : 1);
        await db.routineCompletions.put({
          id,
          routineId,
          date: targetDate,
          value: val,
          completedAt,
        });
        await enqueueOutboxMutation({
          table: "routineCompletions",
          op: "upsert",
          recordId: id,
          payload: { routineId, date: targetDate, value: val, completedAt },
        });
      }

      void syncManager.refreshDirtyCount();
      syncManager.scheduleOutboxFlush();
    },
    [activeProfile.timezone]
  );

  const updatePartnerRoutine = useCallback(
    async (
      routineId: string,
      patch: Partial<CreatePartnerRoutineInput>
    ): Promise<void> => {
      const existing = await db.routines.get(routineId);
      const now = new Date().toISOString();
      const next = {
        name: patch.name !== undefined ? patch.name.trim() : (existing?.name ?? ""),
        kind: patch.kind ?? (existing?.kind as RoutineKindValue | undefined) ?? "daily_task",
        timeOfDay:
          patch.timeOfDay ??
          (existing?.timeOfDay as CreatePartnerRoutineInput["timeOfDay"] | undefined) ??
          "morning",
        specificTime:
          patch.specificTime !== undefined
            ? patch.specificTime
            : (existing?.specificTime ?? null),
        streakGoal:
          patch.streakGoal !== undefined
            ? patch.streakGoal
            : (existing?.streakGoal ?? null),
        activeDays: patch.activeDays ?? existing?.activeDays ?? [],
        icon: patch.icon !== undefined ? patch.icon : (existing?.icon ?? null),
        color: patch.color !== undefined ? patch.color : (existing?.color ?? null),
        targetValue:
          patch.targetValue !== undefined
            ? patch.targetValue
            : (existing?.targetValue ?? null),
        unit: patch.unit !== undefined ? patch.unit : (existing?.unit ?? null),
        shareWithPartner:
          patch.shareWithPartner !== undefined
            ? patch.shareWithPartner
            : (existing?.shareWithPartner ?? true),
      };

      await db.routines.update(routineId, {
        ...next,
        updatedAt: now,
        dirty: 1,
      });
      await enqueueOutboxMutation({
        table: "routines",
        op: "upsert",
        recordId: routineId,
        payload: {
          ...next,
          profileId: existing?.profileId ?? activeProfile.id,
        },
      });
      void syncManager.refreshDirtyCount();
      syncManager.scheduleOutboxFlush();
    },
    [activeProfile.id]
  );

  const deletePartnerRoutine = useCallback(async (routineId: string): Promise<void> => {
    await db.routines.update(routineId, {
      _deleted: 1,
      dirty: 1,
      updatedAt: new Date().toISOString(),
    });
    await enqueueOutboxMutation({
      table: "routines",
      op: "delete",
      recordId: routineId,
      payload: {},
    });
    void syncManager.refreshDirtyCount();
    syncManager.scheduleOutboxFlush();
  }, []);

  const sendReaction = useCallback(
    async (input: {
      targetType: "task" | "routine_completion" | "focus_session";
      targetId: string;
      emoji?: string;
      message?: string;
    }) => {
      const res = await fetch("/api/partner/reactions", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!res.ok) throw new Error("Failed to send cheer");
      const data = (await res.json()) as { reaction: PartnerReactionItem };
      await db.partnerReactions.put(data.reaction).catch(() => {});
      return data.reaction;
    },
    []
  );

  const persistFocusSessionToDexie = useCallback(
    async (fs: PartnerFocusSessionItem) => {
      await db.focusSessions.put({
        id: fs.id,
        userId: fs.userId,
        profileId: fs.profileId,
        shareWithPartner: fs.shareWithPartner,
        mode: fs.mode,
        targetType: fs.targetType,
        status: fs.status,
        title: fs.title,
        notes: embedRoutineIdInNotes(fs.notes, fs.routineId),
        focusRating: fs.focusRating,
        courseId: null,
        courseName: null,
        taskId: fs.taskId,
        assessmentId: null,
        projectId: null,
        dsaTopicId: null,
        dsaProblemId: null,
        plannedMinutes: fs.plannedMinutes,
        pomodoroWorkMin: fs.pomodoroWorkMin,
        pomodoroBreakMin: fs.pomodoroBreakMin,
        completedCycles: fs.completedCycles,
        startedAt: fs.startedAt,
        pausedAt: fs.pausedAt,
        pausedSeconds: fs.pausedSeconds,
        endedAt: fs.endedAt,
        durationSeconds: fs.durationSeconds,
        localDate: fs.localDate,
        updatedAt: fs.updatedAt,
      });
    },
    []
  );

  // Flush any focus actions saved locally while offline (on mount, online regain, and focus)
  useEffect(() => {
    let flushing = false;
    const flushPending = async () => {
      if (flushing) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      const queue = readPendingFocusActions();
      if (queue.length === 0) return;

      flushing = true;
      try {
        const remaining: PendingFocusAction[] = [];
        let syncedCount = 0;

        for (const item of queue) {
          try {
            const { queuedAt: _queuedAt, ...payload } = item;
            void _queuedAt;
            const res = await fetchWithTimeout(
              "/api/partner/focus",
              {
                method: "POST",
                credentials: "include",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
              },
              FOCUS_FETCH_TIMEOUT_MS
            );
            if (res.ok) {
              const data = (await res.json()) as {
                session: PartnerFocusSessionItem;
                routineCompletion?: PartnerRoutineCompletionItem | null;
              };
              await persistFocusSessionToDexie(data.session);
              if (data.routineCompletion) {
                await db.routineCompletions.put(data.routineCompletion).catch(() => {});
              }
              syncedCount += 1;
            } else if (res.status >= 500 || res.status === 429) {
              remaining.push(item);
            }
            // Drop permanent 4xx errors (e.g. session deleted) so queue never gets wedged.
          } catch {
            remaining.push(item);
          }
        }

        writePendingFocusActions(remaining);
        if (syncedCount > 0) {
          toast.success("Synced offline focus session");
        }
      } finally {
        flushing = false;
      }
    };

    void flushPending();
    window.addEventListener("online", flushPending);
    window.addEventListener("focus", flushPending);
    return () => {
      window.removeEventListener("online", flushPending);
      window.removeEventListener("focus", flushPending);
    };
  }, [persistFocusSessionToDexie]);

  const runFocusAction = useCallback(
    async (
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
            notes?: string | null;
            markTaskDone?: boolean;
            markRoutineDone?: boolean;
          }
    ): Promise<PartnerFocusSessionItem> => {
      const applyOfflineFallback = async (
        actionBody: Exclude<typeof body, { action: "start" }>
      ): Promise<PartnerFocusSessionItem> => {
        const nowIso = new Date().toISOString();
        const existing = await db.focusSessions.get(actionBody.sessionId);
        if (!existing) {
          throw new Error("Offline — could not locate session to save locally");
        }

        const nextStatus =
          actionBody.action === "pause"
            ? "paused"
            : actionBody.action === "resume"
              ? "active"
              : actionBody.action === "cancel"
                ? "cancelled"
                : "completed";

        const extraPausedSec =
          actionBody.action === "resume" && existing.pausedAt
            ? Math.max(
                0,
                Math.floor((Date.now() - new Date(existing.pausedAt).getTime()) / 1000)
              )
            : 0;

        const updatedRow = {
          ...existing,
          status: nextStatus,
          pausedAt:
            actionBody.action === "pause"
              ? nowIso
              : actionBody.action === "resume" ||
                  actionBody.action === "complete" ||
                  actionBody.action === "cancel"
                ? null
                : existing.pausedAt,
          pausedSeconds: existing.pausedSeconds + extraPausedSec,
          endedAt:
            actionBody.action === "complete" || actionBody.action === "cancel"
              ? nowIso
              : existing.endedAt,
          durationSeconds:
            actionBody.action === "complete" && typeof actionBody.durationSeconds === "number"
              ? actionBody.durationSeconds
              : existing.durationSeconds,
          completedCycles:
            actionBody.action === "complete" && typeof actionBody.completedCycles === "number"
              ? actionBody.completedCycles
              : existing.completedCycles,
          focusRating:
            actionBody.action === "complete" && actionBody.focusRating !== undefined
              ? actionBody.focusRating
              : existing.focusRating,
          notes:
            actionBody.action === "complete" && actionBody.notes !== undefined
              ? embedRoutineIdInNotes(
                  actionBody.notes,
                  extractRoutineIdFromNotes(existing.notes)
                )
              : existing.notes,
          updatedAt: nowIso,
        };

        await db.focusSessions.put(updatedRow);
        enqueuePendingFocusAction({ ...actionBody, queuedAt: nowIso });

        if (actionBody.action === "complete" && actionBody.markTaskDone && existing.taskId) {
          await db.tasks
            .update(existing.taskId, { status: "done", completedAt: nowIso, updatedAt: nowIso, dirty: 0 })
            .catch(() => {});
        }

        return {
          id: updatedRow.id,
          userId: updatedRow.userId,
          profileId: updatedRow.profileId ?? null,
          ownerSlot: resolveOwnerSlot(updatedRow.profileId, updatedRow.userId),
          mode: (updatedRow.mode as "pomodoro" | "stopwatch") ?? "pomodoro",
          targetType: updatedRow.targetType,
          status: nextStatus,
          title: updatedRow.title,
          notes: stripRoutineMarkerFromNotes(updatedRow.notes),
          focusRating: updatedRow.focusRating,
          taskId: updatedRow.taskId,
          routineId: extractRoutineIdFromNotes(updatedRow.notes),
          plannedMinutes: updatedRow.plannedMinutes,
          pomodoroWorkMin: updatedRow.pomodoroWorkMin,
          pomodoroBreakMin: updatedRow.pomodoroBreakMin,
          completedCycles: updatedRow.completedCycles,
          startedAt: updatedRow.startedAt,
          pausedAt: updatedRow.pausedAt,
          pausedSeconds: updatedRow.pausedSeconds,
          endedAt: updatedRow.endedAt,
          durationSeconds: updatedRow.durationSeconds,
          localDate: updatedRow.localDate,
          shareWithPartner: updatedRow.shareWithPartner ?? true,
          updatedAt: updatedRow.updatedAt,
        };
      };

      if (body.action !== "start" && typeof navigator !== "undefined" && !navigator.onLine) {
        const local = await applyOfflineFallback(body);
        if (body.action === "complete") {
          toast.info("Saved offline — will sync when back online");
        }
        return local;
      }

      try {
        const res = await fetchWithTimeout(
          "/api/partner/focus",
          {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          },
          FOCUS_FETCH_TIMEOUT_MS
        );
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || "Focus action failed");
        }
        const data = (await res.json()) as {
          session: PartnerFocusSessionItem;
          routineCompletion?: PartnerRoutineCompletionItem | null;
        };
        const fs = data.session;

        // Clear any older queued entries for this session once the server confirms.
        if (body.action !== "start") {
          writePendingFocusActions(
            readPendingFocusActions().filter((item) => item.sessionId !== fs.id)
          );
        }

        await persistFocusSessionToDexie(fs);

        if (body.action === "complete" && body.markTaskDone && fs.taskId) {
          const now = new Date().toISOString();
          await db.tasks
            .update(fs.taskId, { status: "done", completedAt: now, updatedAt: now, dirty: 0 })
            .catch(() => {});
        }

        if (data.routineCompletion) {
          await db.routineCompletions
            .put(data.routineCompletion)
            .catch(() => {});
        }

        return fs;
      } catch (err) {
        if (body.action !== "start" && isOfflineOrNetworkError(err)) {
          const local = await applyOfflineFallback(body);
          if (body.action === "complete") {
            toast.info("Connection lost — session saved locally and will sync automatically");
          }
          return local;
        }
        throw err;
      }
    },
    [persistFocusSessionToDexie, resolveOwnerSlot]
  );

  const updateProfileSettings = useCallback(
    async (patch: Partial<PartnerProfileSummary>): Promise<PartnerProfileSummary> => {
      const res = await fetch("/api/partner/profile", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Failed to update settings");
      }
      const data = (await res.json()) as { activeProfile: PartnerProfileSummary };
      const ownerUserId =
        dexieProfiles?.find((p) => p.id === data.activeProfile.id)?.ownerUserId ?? "";
      await db.personProfiles
        .put(mapProfileFromBundle(data.activeProfile, ownerUserId))
        .catch(() => {});
      return data.activeProfile;
    },
    [dexieProfiles]
  );

  const myActiveFocusSession = useMemo(
    () =>
      focusSessions.find(
        (fs) =>
          fs.ownerSlot === activeProfile.slot &&
          (fs.status === "active" || fs.status === "paused")
      ) ?? null,
    [focusSessions, activeProfile.slot]
  );

  return {
    partnerConnected: initialBundle.partnerConnected,
    inviteCode: initialBundle.inviteCode,
    activeProfile,
    otherProfile,
    tasks,
    routines,
    routineCompletions,
    focusSessions,
    reactions,
    dsaActivity: initialBundle.dsaActivity ?? [],
    myActiveFocusSession,
    livePartnerSession,
    createPartnerTask,
    togglePartnerTask,
    updatePartnerTask,
    deletePartnerTask,
    createPartnerRoutine,
    updatePartnerRoutine,
    togglePartnerRoutineCompletion,
    deletePartnerRoutine,
    sendReaction,
    runFocusAction,
    updateProfileSettings,
  };
}
