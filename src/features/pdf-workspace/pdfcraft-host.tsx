"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { getPdfSaveUrl, getPdfViewUrl } from "@/features/notes/lib/actions";
import {
  PINNED_DOCUMENTS_CACHE,
  getCachedDocumentBlobUrl,
  getOfflineDocCacheKey,
  isDocumentCached,
} from "@/lib/pdf/offline-cache";
import { usePdfWorkspace } from "./pdf-workspace-provider";
import {
  buildUniquePdfFilename,
  normalizePdfBytes,
  parsePdfCraftBridgeUrl,
  type PdfTab,
} from "./types";

interface PendingOpen {
  tabId: string;
  name: string;
  bytes: ArrayBuffer;
}

/**
 * Hosts a SINGLE persistent pdfcraft-web WebAssembly iframe (`?host=parent`).
 * All open PDFs share this one WASM runtime so RAM/CPU stays low even with
 * multiple documents open for hours.
 */
export function PdfCraftHost({ visible }: { visible: boolean }) {
  const {
    tabs,
    activeTabId,
    setTabDirty,
    setTabSaving,
    setEnginePreference,
  } = usePdfWorkspace();

  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const [useCpuFallback, setUseCpuFallback] = useState(false);
  const [loadingTabId, setLoadingTabId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const readyRef = useRef(false);
  const tabsRef = useRef<PdfTab[]>(tabs);
  const activeTabIdRef = useRef<string | null>(activeTabId);
  const openedTabIdsRef = useRef<Set<string>>(new Set());
  const filenameToTabIdRef = useRef<Map<string, string>>(new Map());
  const tabIdToFilenameRef = useRef<Map<string, string>>(new Map());
  const inFlightTabIdsRef = useRef<Set<string>>(new Set());
  const pendingOpensRef = useRef<PendingOpen[]>([]);

  useEffect(() => {
    tabsRef.current = tabs;
  }, [tabs]);

  useEffect(() => {
    activeTabIdRef.current = activeTabId;
  }, [activeTabId]);

  const { iframeSrc, expectedOrigin } = useMemo(() => {
    const parsed = parsePdfCraftBridgeUrl(
      process.env.NEXT_PUBLIC_PDFCRAFT_URL,
      typeof window !== "undefined" ? window.location.origin : "http://localhost"
    );
    if (!useCpuFallback) return parsed;
    const cpuUrl = new URL(parsed.iframeSrc);
    cpuUrl.searchParams.set("cpu", "1");
    return {
      ...parsed,
      iframeSrc: cpuUrl.toString(),
    };
  }, [useCpuFallback]);

  // Never spin forever on "Starting PdfCraft workbench..." if WebGL/WASM stalls
  useEffect(() => {
    if (!visible || ready || error) return;
    const timer = window.setTimeout(() => {
      if (!readyRef.current) {
        setError(
          "PdfCraft is taking too long to start (often WebGL/GPU disabled or slow WASM load). Try CPU mode or switch to the offline Built-in viewer."
        );
      }
    }, 25_000);
    return () => window.clearTimeout(timer);
  }, [visible, ready, error, useCpuFallback]);

  const postOpenToIframe = useCallback(
    (payload: PendingOpen) => {
      const win = iframeRef.current?.contentWindow;
      if (!win) {
        pendingOpensRef.current.push(payload);
        return;
      }
      try {
        win.postMessage(
          { type: "pdfcraft:open", name: payload.name, bytes: payload.bytes },
          expectedOrigin,
          [payload.bytes]
        );
        openedTabIdsRef.current.add(payload.tabId);
      } catch (err) {
        console.error("Failed to post pdfcraft:open:", err);
        setError("Could not send document to PdfCraft viewer.");
      }
    },
    [expectedOrigin]
  );

  const handleSaveBytes = useCallback(
    async (rawName: unknown, rawBytes: unknown) => {
      const bytes = normalizePdfBytes(rawBytes);
      if (!bytes || bytes.byteLength === 0) {
        toast.error("Save failed: empty PDF payload");
        return;
      }

      const nameKey = typeof rawName === "string" ? rawName : "";
      const tabId =
        filenameToTabIdRef.current.get(nameKey) ??
        activeTabIdRef.current ??
        tabsRef.current[0]?.id;

      const tab = tabId ? tabsRef.current.find((t) => t.id === tabId) : undefined;
      if (!tab) {
        toast.error("Save failed: could not match document tab");
        return;
      }

      setTabSaving(tab.id, true);
      try {
        const saveUrlRes = await getPdfSaveUrl(tab.noteId, tab.attachmentId, tab.s3Key);
        if (!saveUrlRes.ok) {
          toast.error(saveUrlRes.error || "Could not get upload URL");
          return;
        }

        const copy = bytes.slice().buffer;
        const putRes = await fetch(saveUrlRes.data.url, {
          method: "PUT",
          headers: { "Content-Type": "application/pdf" },
          body: new Blob([copy], { type: "application/pdf" }),
        });

        if (!putRes.ok) {
          toast.error(`Failed to save PDF (${putRes.status})`);
          return;
        }

        // Keep offline cache in sync if this PDF is pinned offline
        if (typeof window !== "undefined" && "caches" in window && (await isDocumentCached(tab.id))) {
          try {
            const cache = await caches.open(PINNED_DOCUMENTS_CACHE);
            await cache.put(
              getOfflineDocCacheKey(tab.id),
              new Response(new Blob([bytes.slice().buffer], { type: "application/pdf" }), {
                headers: { "Content-Type": "application/pdf" },
              })
            );
          } catch {
            // Non-fatal: remote save already succeeded
          }
        }

        setTabDirty(tab.id, false);
        toast.success(`Saved ${tab.title}`);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to save PDF");
      } finally {
        setTabSaving(tab.id, false);
      }
    },
    [setTabDirty, setTabSaving]
  );

  // Listen for pdfcraft host-bridge messages
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== expectedOrigin) return;
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) return;

      const data = event.data as Record<string, unknown> | null;
      if (!data || typeof data !== "object" || typeof data.type !== "string") return;

      switch (data.type) {
        case "pdfcraft:ready": {
          readyRef.current = true;
          setReady(true);
          setError(null);
          const queue = pendingOpensRef.current.splice(0, pendingOpensRef.current.length);
          for (const item of queue) {
            postOpenToIframe(item);
          }
          break;
        }
        case "pdfcraft:dirty": {
          const targetTabId =
            (typeof data.name === "string"
              ? filenameToTabIdRef.current.get(data.name)
              : undefined) ?? activeTabIdRef.current;
          if (targetTabId) {
            setTabDirty(targetTabId, Boolean(data.dirty));
          }
          break;
        }
        case "pdfcraft:save": {
          void handleSaveBytes(data.name, data.bytes);
          break;
        }
        case "pdfcraft:failed": {
          const message =
            typeof data.error === "string"
              ? data.error
              : "PdfCraft reported an error opening this document.";
          setError(message);
          break;
        }
        default:
          break;
      }
    };

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [expectedOrigin, handleSaveBytes, postOpenToIframe, setTabDirty]);

  // Clean up filename mappings when tabs are closed
  useEffect(() => {
    const validIds = new Set(tabs.map((t) => t.id));
    for (const [id, name] of tabIdToFilenameRef.current.entries()) {
      if (!validIds.has(id)) {
        tabIdToFilenameRef.current.delete(id);
        filenameToTabIdRef.current.delete(name);
        openedTabIdsRef.current.delete(id);
        inFlightTabIdsRef.current.delete(id);
      }
    }
  }, [tabs]);

  const loadAndSendTab = useCallback(
    async (tab: PdfTab) => {
      if (openedTabIdsRef.current.has(tab.id) || inFlightTabIdsRef.current.has(tab.id)) {
        return;
      }
      inFlightTabIdsRef.current.add(tab.id);
      setLoadingTabId(tab.id);
      setError(null);

      try {
        // 1. Check offline pinned cache before requesting a presigned URL
        const blobUrl: string | null = await getCachedDocumentBlobUrl(tab.id);
        let shouldRevoke = Boolean(blobUrl);
        let fetchUrl = blobUrl;

        if (!fetchUrl) {
          const urlRes = await getPdfViewUrl(tab.noteId, tab.attachmentId, tab.s3Key);
          if (!urlRes.ok) {
            setError(urlRes.error || "Files unavailable, storage is offline");
            return;
          }
          fetchUrl = urlRes.data.url;
          shouldRevoke = false;
        }

        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 30_000);
        let res: Response;
        try {
          res = await fetch(fetchUrl, { signal: controller.signal });
        } finally {
          window.clearTimeout(timeoutId);
        }
        if (shouldRevoke && blobUrl) {
          URL.revokeObjectURL(blobUrl);
        }

        if (!res.ok) {
          setError(`Failed to load PDF (status ${res.status})`);
          return;
        }

        const bytes = await res.arrayBuffer();

        // Auto-cache fetched PDF bytes so future opens work instantaneously & offline
        if (
          !shouldRevoke &&
          typeof window !== "undefined" &&
          "caches" in window &&
          bytes.byteLength > 0
        ) {
          void caches
            .open(PINNED_DOCUMENTS_CACHE)
            .then((cache) =>
              cache.put(
                getOfflineDocCacheKey(tab.id),
                new Response(
                  new Blob([bytes.slice(0)], { type: "application/pdf" }),
                  { headers: { "Content-Type": "application/pdf" } }
                )
              )
            )
            .catch(() => {
              // Non-fatal caching failure
            });
        }
        let filename = tabIdToFilenameRef.current.get(tab.id);
        if (!filename) {
          filename = buildUniquePdfFilename(
            tab.fileName || tab.title,
            filenameToTabIdRef.current.keys()
          );
          tabIdToFilenameRef.current.set(tab.id, filename);
          filenameToTabIdRef.current.set(filename, tab.id);
        }

        if (readyRef.current) {
          postOpenToIframe({ tabId: tab.id, name: filename, bytes });
        } else {
          pendingOpensRef.current.push({ tabId: tab.id, name: filename, bytes });
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to fetch PDF");
      } finally {
        inFlightTabIdsRef.current.delete(tab.id);
        setLoadingTabId((prev) => (prev === tab.id ? null : prev));
      }
    },
    [postOpenToIframe]
  );

  // Whenever a tab becomes active (and hasn't been sent to pdfcraft yet), load & send it
  useEffect(() => {
    if (!visible || !activeTabId) return;
    const tab = tabs.find((t) => t.id === activeTabId);
    if (!tab) return;
    queueMicrotask(() => {
      void loadAndSendTab(tab);
    });
  }, [visible, activeTabId, tabs, loadAndSendTab]);

  const handleRetry = useCallback(() => {
    setError(null);
    if (!activeTabId) return;
    openedTabIdsRef.current.delete(activeTabId);
    const tab = tabsRef.current.find((t) => t.id === activeTabId);
    if (tab) {
      void loadAndSendTab(tab);
    }
  }, [activeTabId, loadAndSendTab]);

  return (
    <div className="relative w-full h-[calc(100dvh-2.5rem)] bg-background">
      {/* Subtle loading indicator while WASM initializes or fetches active PDF */}
      {(!ready || loadingTabId !== null) && !error && (
        <div className="absolute inset-x-0 top-0 z-20 flex items-center justify-center pointer-events-none pt-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-border bg-background/95 backdrop-blur-sm px-3 py-1.5 text-xs text-muted-foreground shadow-sm">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>
              {!ready ? "Starting PdfCraft workbench…" : "Opening document…"}
            </span>
          </div>
        </div>
      )}

      {/* Error banner with one-click fallback to built-in viewer */}
      {error && (
        <div className="absolute inset-x-4 top-3 z-30 flex items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-background/95 backdrop-blur-sm px-4 py-2.5 shadow-md">
          <div className="flex items-center gap-2 text-xs text-destructive min-w-0">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="truncate">{error}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleRetry}
              className="inline-flex items-center gap-1 rounded border border-border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted transition-colors"
            >
              <RefreshCw className="h-3 w-3" />
              Retry
            </button>
            {!ready && !useCpuFallback && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setUseCpuFallback(true);
                }}
                className="rounded border border-border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted transition-colors"
              >
                Try CPU mode
              </button>
            )}
            <button
              type="button"
              onClick={() => setEnginePreference("builtin")}
              className="rounded bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              Use built-in viewer
            </button>
          </div>
        </div>
      )}

      <iframe
        ref={iframeRef}
        src={iframeSrc}
        title="PdfCraft Document Workbench"
        className="w-full h-full border-0 bg-background"
        allow="clipboard-read; clipboard-write"
      />
    </div>
  );
}
