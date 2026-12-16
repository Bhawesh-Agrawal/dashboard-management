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

const INITIAL_SEED_DONE_KEY = "acc_initial_seed_done_v1";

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
    pathname.startsWith("/auth");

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
  const hasInitializedRef = useRef(false);

  // ─── Initialize sync once authenticated (never on /login before auth) ─

  useEffect(() => {
    if (isAuthRoute || hasInitializedRef.current) return;
    hasInitializedRef.current = true;
    let cancelled = false;

    async function init() {
      try {
        // Request persistent IndexedDB storage so the browser won't evict offline state
        if (typeof navigator !== "undefined" && navigator.storage?.persist) {
          void navigator.storage.persist().catch(() => {});
        }
        setIsReady(true);
        const alreadySeeded =
          typeof window !== "undefined" &&
          window.localStorage.getItem(INITIAL_SEED_DONE_KEY) === "1";

        const taskCount = await import("./db").then((m) => m.db.tasks.count());

        if (!alreadySeeded && taskCount === 0) {
          // Fresh device — seed asynchronously without blocking UI render
          setIsSeeding(true);
          try {
            await syncManager.seedAll();
            if (typeof window !== "undefined") {
              window.localStorage.setItem(INITIAL_SEED_DONE_KEY, "1");
            }
          } catch (error) {
            console.error("[SyncProvider] Seed failed:", error);
          } finally {
            if (!cancelled) setIsSeeding(false);
          }
        } else if (taskCount > 0 && !alreadySeeded && typeof window !== "undefined") {
          window.localStorage.setItem(INITIAL_SEED_DONE_KEY, "1");
        }

        // Subscribe to Supabase Realtime
        unsubscribeRef.current = subscribeToRealtime();

        // Push dirty rows and refresh clean rows asynchronously
        if (navigator.onLine) {
          if (alreadySeeded || taskCount > 0) {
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
        void syncManager.pushDirtyRows();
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
          void syncManager.pushDirtyRows();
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
