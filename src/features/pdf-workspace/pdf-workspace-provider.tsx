"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { NoteAnnotation } from "@prisma/client";
import {
  MAX_LIVE_BUILTIN_TABS,
  PDF_WORKSPACE_STORAGE_KEY,
  isValidPdfTab,
  parsePdfCraftBridgeUrl,
  resolveNextActiveTabAfterClose,
  touchLru,
  type OpenPdfTabInput,
  type PdfTab,
  type PdfWorkspaceEngine,
  type PersistedPdfWorkspaceState,
} from "./types";

const DESKTOP_QUERY = "(min-width: 1024px)";

function subscribeDesktopQuery(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const mql = window.matchMedia(DESKTOP_QUERY);
  mql.addEventListener("change", callback);
  return () => mql.removeEventListener("change", callback);
}

function getDesktopSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia(DESKTOP_QUERY).matches;
}

function getDesktopServerSnapshot(): boolean {
  return false;
}

export interface PdfWorkspaceContextValue {
  tabs: PdfTab[];
  liveBuiltinTabIds: string[];
  activeTabId: string | null;
  activeTab: PdfTab | null;
  isDesktopWorkspace: boolean;
  dirtyTabIds: Set<string>;
  savingTabIds: Set<string>;
  pdfCraftAvailable: boolean | null;
  engine: PdfWorkspaceEngine;
  enginePreference: PdfWorkspaceEngine;
  openPdfTab: (input: OpenPdfTabInput) => boolean;
  activateTab: (tabId: string) => void;
  activateApp: () => void;
  closePdfTab: (tabId: string, options?: { force?: boolean }) => void;
  setTabDirty: (tabId: string, dirty: boolean) => void;
  setTabSaving: (tabId: string, saving: boolean) => void;
  setEnginePreference: (engine: PdfWorkspaceEngine) => void;
  getCachedAnnotations: (tabId: string) => NoteAnnotation[] | undefined;
  setCachedAnnotations: (tabId: string, annotations: NoteAnnotation[]) => void;
}

const PdfWorkspaceContext = createContext<PdfWorkspaceContextValue | null>(null);

export function PdfWorkspaceProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const isDesktopWorkspace = useSyncExternalStore(
    subscribeDesktopQuery,
    getDesktopSnapshot,
    getDesktopServerSnapshot
  );
  const [tabs, setTabs] = useState<PdfTab[]>([]);
  const [liveBuiltinTabIds, setLiveBuiltinTabIds] = useState<string[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [dirtyTabIds, setDirtyTabIds] = useState<Set<string>>(() => new Set());
  const [savingTabIds, setSavingTabIds] = useState<Set<string>>(() => new Set());
  const [pdfCraftAvailable, setPdfCraftAvailable] = useState<boolean | null>(null);
  const [enginePreference, setEnginePreferenceState] =
    useState<PdfWorkspaceEngine>("pdfcraft");

  const hydratedRef = useRef(false);
  const probedRef = useRef(false);
  const annotationsCacheRef = useRef<Map<string, NoteAnnotation[]>>(new Map());

  const effectiveActiveTabId = isDesktopWorkspace ? activeTabId : null;

  // Hydrate persisted open tab metadata once (keeps activeTabId=null on fresh reload)
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    try {
      const raw = window.localStorage.getItem(PDF_WORKSPACE_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<PersistedPdfWorkspaceState>;
      const validTabs = Array.isArray(parsed.tabs)
        ? parsed.tabs.filter(isValidPdfTab)
        : [];
      const nextEngine =
        parsed.enginePreference === "pdfcraft" || parsed.enginePreference === "builtin"
          ? parsed.enginePreference
          : null;
      if (validTabs.length > 0 || nextEngine) {
        queueMicrotask(() => {
          if (validTabs.length > 0) setTabs(validTabs);
          if (nextEngine) setEnginePreferenceState(nextEngine);
        });
      }
    } catch {
      // Ignore malformed localStorage entries
    }
  }, []);

  // Persist tab metadata + engine preference
  useEffect(() => {
    if (!hydratedRef.current) return;
    try {
      const payload: PersistedPdfWorkspaceState = {
        tabs,
        enginePreference,
      };
      window.localStorage.setItem(PDF_WORKSPACE_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore quota / privacy mode errors
    }
  }, [tabs, enginePreference]);

  // Lazily probe pdfcraft-web availability only once a PDF tab exists on desktop
  useEffect(() => {
    if (!isDesktopWorkspace || tabs.length === 0 || probedRef.current) return;
    probedRef.current = true;

    const { probeUrl, expectedOrigin } = parsePdfCraftBridgeUrl(
      process.env.NEXT_PUBLIC_PDFCRAFT_URL,
      window.location.origin
    );

    // For cross-origin deployments (e.g. CDN/R2 subdomain), avoid failing CORS HEAD checks
    // and let the iframe load directly if explicitly configured via env var.
    if (
      process.env.NEXT_PUBLIC_PDFCRAFT_URL &&
      expectedOrigin !== window.location.origin
    ) {
      queueMicrotask(() => setPdfCraftAvailable(true));
      return;
    }

    const controller = new AbortController();
    fetch(probeUrl, { method: "HEAD", signal: controller.signal, cache: "no-store" })
      .then((res) => {
        const contentType = res.headers.get("content-type") || "";
        const looksLikeHtml = contentType.includes("text/html");
        setPdfCraftAvailable(res.ok && (looksLikeHtml || !contentType));
      })
      .catch(() => {
        setPdfCraftAvailable(false);
      });

    return () => controller.abort();
  }, [isDesktopWorkspace, tabs.length]);

  // Protect against accidental browser reload/close when any tab has unsaved edits
  useEffect(() => {
    if (dirtyTabIds.size === 0) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirtyTabIds.size]);

  const engine: PdfWorkspaceEngine = useMemo(() => {
    if (enginePreference === "builtin") return "builtin";
    if (pdfCraftAvailable === true) return "pdfcraft";
    return "builtin";
  }, [enginePreference, pdfCraftAvailable]);

  const openPdfTab = useCallback(
    (input: OpenPdfTabInput): boolean => {
      if (!isDesktopWorkspace) return false;
      const id = input.attachmentId || input.noteId;

      if (input.annotations) {
        annotationsCacheRef.current.set(id, input.annotations);
      }

      setTabs((prev) => {
        const existing = prev.find((t) => t.id === id);
        if (existing) {
          return prev.map((t) =>
            t.id === id
              ? {
                  ...t,
                  title: input.title || t.title,
                  fileName: input.fileName ?? t.fileName,
                  s3Key: input.s3Key ?? t.s3Key,
                  s3Url: input.s3Url || t.s3Url,
                }
              : t
          );
        }
        return [
          ...prev,
          {
            id,
            noteId: input.noteId,
            attachmentId: input.attachmentId,
            s3Key: input.s3Key,
            s3Url: input.s3Url,
            title: input.title || input.fileName || "Untitled PDF",
            fileName: input.fileName,
            initialPage: input.initialPage ?? 1,
            openedAt: Date.now(),
          },
        ];
      });

      setLiveBuiltinTabIds((prev) => touchLru(prev, id, MAX_LIVE_BUILTIN_TABS));
      setActiveTabId(id);
      return true;
    },
    [isDesktopWorkspace]
  );

  const activateTab = useCallback((tabId: string) => {
    setLiveBuiltinTabIds((prev) => touchLru(prev, tabId, MAX_LIVE_BUILTIN_TABS));
    setActiveTabId(tabId);
  }, []);

  const activateApp = useCallback(() => {
    setActiveTabId(null);
  }, []);

  const setTabDirty = useCallback((tabId: string, dirty: boolean) => {
    setDirtyTabIds((prev) => {
      if (dirty && prev.has(tabId)) return prev;
      if (!dirty && !prev.has(tabId)) return prev;
      const next = new Set(prev);
      if (dirty) next.add(tabId);
      else next.delete(tabId);
      return next;
    });
  }, []);

  const setTabSaving = useCallback((tabId: string, saving: boolean) => {
    setSavingTabIds((prev) => {
      if (saving && prev.has(tabId)) return prev;
      if (!saving && !prev.has(tabId)) return prev;
      const next = new Set(prev);
      if (saving) next.add(tabId);
      else next.delete(tabId);
      return next;
    });
  }, []);

  const closePdfTab = useCallback(
    (tabId: string, options?: { force?: boolean }) => {
      if (!options?.force && dirtyTabIds.has(tabId)) {
        const confirmed = window.confirm(
          "This PDF has unsaved changes. Close the tab anyway?"
        );
        if (!confirmed) return;
      }

      annotationsCacheRef.current.delete(tabId);
      setLiveBuiltinTabIds((prev) => prev.filter((id) => id !== tabId));
      setDirtyTabIds((prev) => {
        if (!prev.has(tabId)) return prev;
        const next = new Set(prev);
        next.delete(tabId);
        return next;
      });
      setSavingTabIds((prev) => {
        if (!prev.has(tabId)) return prev;
        const next = new Set(prev);
        next.delete(tabId);
        return next;
      });

      setTabs((prev) => {
        setActiveTabId((currentActive) =>
          resolveNextActiveTabAfterClose(prev, currentActive, tabId)
        );
        return prev.filter((t) => t.id !== tabId);
      });
    },
    [dirtyTabIds]
  );

  // Keyboard shortcuts for switching tabs smoothly (Alt+[ / Alt+] and Alt+Shift+W)
  useEffect(() => {
    if (!isDesktopWorkspace || tabs.length === 0) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || e.metaKey || e.ctrlKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }

      // In PdfCraft mode, Alt+[ / Alt+] toggles cleanly between App and the PDF Reader workbench
      const isPdfCraftMode = engine === "pdfcraft" && pdfCraftAvailable === true;
      if (isPdfCraftMode) {
        if (e.key === "[" || e.key === "]") {
          e.preventDefault();
          if (effectiveActiveTabId) activateApp();
          else activateTab(tabs[tabs.length - 1].id);
        }
        return;
      }

      const order: Array<string | null> = [null, ...tabs.map((t) => t.id)];
      const currentIdx = Math.max(0, order.indexOf(effectiveActiveTabId));

      if (e.key === "]") {
        e.preventDefault();
        const next = order[(currentIdx + 1) % order.length];
        if (next) activateTab(next);
        else activateApp();
      } else if (e.key === "[") {
        e.preventDefault();
        const prev = order[(currentIdx - 1 + order.length) % order.length];
        if (prev) activateTab(prev);
        else activateApp();
      } else if (e.shiftKey && e.key.toLowerCase() === "w" && effectiveActiveTabId) {
        e.preventDefault();
        closePdfTab(effectiveActiveTabId);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    isDesktopWorkspace,
    tabs,
    effectiveActiveTabId,
    engine,
    pdfCraftAvailable,
    activateTab,
    activateApp,
    closePdfTab,
  ]);

  const setEnginePreference = useCallback((next: PdfWorkspaceEngine) => {
    setEnginePreferenceState(next);
  }, []);

  const getCachedAnnotations = useCallback((tabId: string) => {
    return annotationsCacheRef.current.get(tabId);
  }, []);

  const setCachedAnnotations = useCallback(
    (tabId: string, annotations: NoteAnnotation[]) => {
      annotationsCacheRef.current.set(tabId, annotations);
    },
    []
  );

  const activeTab = useMemo(
    () =>
      effectiveActiveTabId
        ? tabs.find((t) => t.id === effectiveActiveTabId) ?? null
        : null,
    [tabs, effectiveActiveTabId]
  );

  const value = useMemo<PdfWorkspaceContextValue>(
    () => ({
      tabs,
      liveBuiltinTabIds,
      activeTabId: effectiveActiveTabId,
      activeTab,
      isDesktopWorkspace,
      dirtyTabIds,
      savingTabIds,
      pdfCraftAvailable,
      engine,
      enginePreference,
      openPdfTab,
      activateTab,
      activateApp,
      closePdfTab,
      setTabDirty,
      setTabSaving,
      setEnginePreference,
      getCachedAnnotations,
      setCachedAnnotations,
    }),
    [
      tabs,
      liveBuiltinTabIds,
      effectiveActiveTabId,
      activeTab,
      isDesktopWorkspace,
      dirtyTabIds,
      savingTabIds,
      pdfCraftAvailable,
      engine,
      enginePreference,
      openPdfTab,
      activateTab,
      activateApp,
      closePdfTab,
      setTabDirty,
      setTabSaving,
      setEnginePreference,
      getCachedAnnotations,
      setCachedAnnotations,
    ]
  );

  return (
    <PdfWorkspaceContext.Provider value={value}>
      {children}
    </PdfWorkspaceContext.Provider>
  );
}

export function usePdfWorkspace(): PdfWorkspaceContextValue {
  const ctx = useContext(PdfWorkspaceContext);
  if (!ctx) {
    throw new Error("usePdfWorkspace must be used within PdfWorkspaceProvider");
  }
  return ctx;
}

export function usePdfWorkspaceOptional(): PdfWorkspaceContextValue | null {
  return useContext(PdfWorkspaceContext);
}
