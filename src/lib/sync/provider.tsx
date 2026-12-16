"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  useRef,
  useCallback,
  useSyncExternalStore,
} from "react";
import { usePathname } from "next/navigation";
import { syncManager } from "./sync-manager";
import { subscribeToRealtime } from "./realtime";
import { SYNC_STORAGE_KEYS, clearAllDexieTables } from "./db";
import { createClient as createSupabaseClient } from "@/features/auth/lib/supabase-browser";

const INITIAL_SEED_DONE_KEY = SYNC_STORAGE_KEYS.INITIAL_SEED_DONE;
const SEED_SCHEMA_VERSION_KEY = SYNC_STORAGE_KEYS.SEED_SCHEMA_VERSION;
const CURRENT_SEED_SCHEMA_VERSION = "v6";
const FOREGROUND_PULL_THROTTLE_MS = 30_000;

interface SyncContextValue {
  isSeeding: boolean;
  isReady: boolean;
  isOnline: boolean;
  isSyncing: boolean;
  dirtyCount: number;
  lastSuccessAt: string | null;
  lastError: string | null;
  pushDirtyRows: () => Promise<void>;
  pullAll: () => Promise<void>;
  syncNow: () => Promise<void>;
}

const SyncContext = createContext<SyncContextValue>({
  isSeeding: false,
  isReady: true,
  isOnline: true,
  isSyncing: false,
  dirtyCount: 0,
  lastSuccessAt: null,
  lastError: null,
  pushDirtyRows: async () => {},
  pullAll: async () => {},
  syncNow: async () => {},
});

export function useSync() {
  return useContext(SyncContext);
}

export function SyncProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isAuthRoute =
    pathname === "/login" ||
    pathname === "/signup" ||
    pathname.startsWith("/auth") ||
    pathname.startsWith("/partner/join") ||
    pathname === "/offline";

  const [isSeeding, setIsSeeding] = useState(false);
  const [isReady, setIsReady] = useState(true);
  const [isOnline, setIsOnline] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const snapshot = useSyncExternalStore(
    (cb) => syncManager.subscribe(cb),
    () => syncManager.getSnapshot(),
    () => syncManager.getSnapshot()
  );
  const unsubscribeRef = useRef<(() => void) | null>(null);
  const pushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPullAtRef = useRef(0);
  const hasInitializedRef = useRef(false);

  // ─── Initialize sync once authenticated (never on /login before auth) ─

  useEffect(() => {
    if (isAuthRoute) {
      hasInitializedRef.current = false;
      unsubscribeRef.current?.();
      unsubscribeRef.current = null;
      return;
    }
    if (hasInitializedRef.current) return;
    hasInitializedRef.current = true;
    let cancelled = false;

    async function init() {
      try {
        const supabase = createSupabaseClient();
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!session?.user?.id) {
          hasInitializedRef.current = false;
          return;
        }
        const currentUserId = session.user.id;

        // Request persistent IndexedDB storage so the browser won't evict offline state
        if (typeof navigator !== "undefined" && navigator.storage?.persist) {
          void navigator.storage.persist().catch(() => {});
        }
        setIsReady(true);

        const previousUserId =
          typeof window !== "undefined"
            ? window.localStorage.getItem(SYNC_STORAGE_KEYS.ACTIVE_USER_ID)
            : null;
        const userSwitched = previousUserId !== currentUserId;
        if (userSwitched) {
          await clearAllDexieTables();
          if (typeof window !== "undefined") {
            window.localStorage.removeItem(INITIAL_SEED_DONE_KEY);
            window.localStorage.setItem(
              SYNC_STORAGE_KEYS.ACTIVE_USER_ID,
              currentUserId
            );
          }
        }

        const alreadySeeded =
          !userSwitched &&
          typeof window !== "undefined" &&
          window.localStorage.getItem(INITIAL_SEED_DONE_KEY) === "1";
        const seededVersion =
          typeof window !== "undefined"
            ? window.localStorage.getItem(SEED_SCHEMA_VERSION_KEY)
            : null;
        const needsSchemaBackfill = seededVersion !== CURRENT_SEED_SCHEMA_VERSION;

        const { db } = await import("./db");
        const taskCount = await db.tasks.count();

        let seededNow = false;
        if ((!alreadySeeded && taskCount === 0) || needsSchemaBackfill || userSwitched) {
          // Fresh device, account switch, or schema upgrade: hydrate all read-model tables cleanly
          setIsSeeding(true);
          try {
            await syncManager.seedAll();
            seededNow = true;
            lastPullAtRef.current = Date.now();
            if (typeof window !== "undefined") {
              window.localStorage.setItem(INITIAL_SEED_DONE_KEY, "1");
              window.localStorage.setItem(SEED_SCHEMA_VERSION_KEY, CURRENT_SEED_SCHEMA_VERSION);
            }
          } catch (error) {
            console.error("[SyncProvider] Seed failed:", error);
          } finally {
            if (!cancelled) setIsSeeding(false);
          }
        } else if (taskCount > 0 && !alreadySeeded && typeof window !== "undefined") {
          window.localStorage.setItem(INITIAL_SEED_DONE_KEY, "1");
        }

        // Subscribe to Supabase Realtime (isolated so WebSocket errors never block sync)
        try {
          unsubscribeRef.current = subscribeToRealtime();
        } catch (err) {
          console.error("[SyncProvider] Realtime subscription failed:", err);
        }

        // Push dirty rows and refresh clean rows asynchronously
        if (navigator.onLine) {
          if (!seededNow && (alreadySeeded || taskCount > 0)) {
            lastPullAtRef.current = Date.now();
            void syncManager.pullAll().catch(() => {});
          } else {
            void syncManager.pushDirtyRows();
          }
        }
      } catch (error) {
        console.error("[SyncProvider] Init failed:", error);
      }
    }

    void init();
  }, [isAuthRoute]);

  useEffect(() => {
    return () => {
      unsubscribeRef.current?.();
      syncManager.destroy();
    };
  }, []);

  // ─── Online/offline detection ──────────────────────────────

  useEffect(() => {
    function handleOnline() {
      setIsOnline(true);
      if (!isAuthRoute) {
        lastPullAtRef.current = Date.now();
        void syncManager.pushDirtyRows().then(() => syncManager.pullAll()).catch(() => {});
      }
    }

    function handleOffline() {
      setIsOnline(false);
    }

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    setIsOnline(navigator.onLine);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [isAuthRoute]);

  // ─── App foreground detection (retry on visibility change) ─

  useEffect(() => {
    if (isAuthRoute) return;

    function handleVisibilityChange() {
      if (document.visibilityState === "visible" && navigator.onLine) {
        if (pushTimerRef.current) clearTimeout(pushTimerRef.current);
        pushTimerRef.current = setTimeout(() => {
          const now = Date.now();
          if (now - lastPullAtRef.current >= FOREGROUND_PULL_THROTTLE_MS) {
            lastPullAtRef.current = now;
            void syncManager.pullAll().catch(() => {});
          } else {
            void syncManager.pushDirtyRows();
          }
        }, 1000);
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (pushTimerRef.current) clearTimeout(pushTimerRef.current);
    };
  }, [isAuthRoute]);

  const pushDirtyRows = useCallback(async () => {
    await syncManager.pushDirtyRows();
  }, []);

  const pullAll = useCallback(async () => {
    setIsSyncing(true);
    try {
      await syncManager.pullAll();
    } finally {
      setIsSyncing(false);
    }
  }, []);

  const syncNow = useCallback(async () => {
    setIsSyncing(true);
    try {
      await syncManager.pushDirtyRows();
      await syncManager.pullAll();
    } finally {
      setIsSyncing(false);
    }
  }, []);

  return (
    <SyncContext.Provider
      value={{
        isSeeding,
        isReady,
        isOnline,
        isSyncing: isSyncing || snapshot.isSyncing,
        dirtyCount: snapshot.dirtyCount,
        lastSuccessAt: snapshot.lastSuccessAt,
        lastError: snapshot.lastError,
        pushDirtyRows,
        pullAll,
        syncNow,
      }}
    >
      {children}
    </SyncContext.Provider>
  );
}
