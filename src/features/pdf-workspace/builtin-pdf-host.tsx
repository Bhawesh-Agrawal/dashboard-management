"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import type { PdfSelection } from "react-pdf-highlighter-extended";
import type { NoteAnnotation } from "@prisma/client";
import { AlertCircle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { PdfViewerToolbar } from "@/features/notes/components/PdfViewerToolbar";
import { PdfBottomBar } from "@/features/notes/components/PdfBottomBar";
import { AnnotationToolbar } from "@/features/notes/components/AnnotationToolbar";
import { PdfCanvasThumbnail } from "@/features/notes/components/PdfCanvasThumbnail";
import { getPdfViewUrl } from "@/features/notes/lib/actions";
import {
  createAnnotation,
  deleteAnnotation,
  getAnnotations,
  updateAnnotation,
} from "@/features/notes/lib/actions-annotations";
import {
  downloadMarkdown,
  exportAnnotationsAsMarkdown,
  type AnnotationTool,
} from "@/features/notes/lib/annotation-utils";
import {
  getCachedDocumentBlobUrl,
  isDocumentCached,
  removeDocumentOffline,
  saveDocumentOffline,
} from "@/lib/pdf/offline-cache";
import { usePdfWorkspace } from "./pdf-workspace-provider";
import {
  readPdfViewState,
  savePdfViewState,
  type PdfTab,
  type PdfViewState,
} from "./types";

const DesktopPdfHighlighter = dynamic(
  () =>
    import("@/features/notes/components/DesktopPdfHighlighter").then(
      (m) => m.DesktopPdfHighlighter
    ),
  { ssr: false }
);

function BuiltinPdfTabPanel({
  tab,
  visible,
}: {
  tab: PdfTab;
  visible: boolean;
}) {
  const {
    activateApp,
    getCachedAnnotations,
    setCachedAnnotations,
  } = usePdfWorkspace();

  const containerRef = useRef<HTMLDivElement>(null);
  const blobUrlToRevokeRef = useRef<string | null>(null);
  const restoredScrollRef = useRef(false);
  const scrollSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [initialSaved] = useState<PdfViewState>(() => {
    if (typeof window === "undefined") {
      return {
        page: tab.initialPage ?? 1,
        scrollTop: 0,
        zoom: 100,
        viewMode: "continuous",
        showSidebar: true,
        updatedAt: 0,
      };
    }
    return (
      readPdfViewState(tab.id) ?? {
        page: tab.initialPage ?? 1,
        scrollTop: 0,
        zoom: 100,
        viewMode: "continuous",
        showSidebar: true,
        updatedAt: 0,
      }
    );
  });
  const savedScrollTopRef = useRef(initialSaved.scrollTop);
  const latestStateRef = useRef<{
    page: number;
    zoom: number;
    viewMode: "single" | "continuous";
    showSidebar: boolean;
  }>({
    page: initialSaved.page,
    zoom: initialSaved.zoom,
    viewMode: initialSaved.viewMode,
    showSidebar: initialSaved.showSidebar,
  });

  const [pdfDocument, setPdfDocument] = useState<{ numPages: number } | null>(null);
  const [currentPage, setCurrentPage] = useState(initialSaved.page);
  const [totalPages, setTotalPages] = useState(0);
  const [zoom, setZoom] = useState(initialSaved.zoom);
  const [viewMode, setViewMode] = useState<"single" | "continuous">(
    initialSaved.viewMode
  );
  const [showSidebar, setShowSidebar] = useState(initialSaved.showSidebar);
  const [showSearch, setShowSearch] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [showAnnotationSidebar, setShowAnnotationSidebar] = useState(false);
  const [activeTool, setActiveTool] = useState<AnnotationTool | null>(null);
  const [activeColor, setActiveColor] = useState("#FFD700");
  const [currentSelection, setCurrentSelection] = useState<PdfSelection | null>(null);
  const [containerWidth, setContainerWidth] = useState(0);

  const [viewUrl, setViewUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isOfflineSaved, setIsOfflineSaved] = useState(false);
  const [isOfflineCopy, setIsOfflineCopy] = useState(false);
  const [localAnnotations, setLocalAnnotations] = useState<NoteAnnotation[]>(
    () => getCachedAnnotations(tab.id) ?? []
  );

  // Clean up any object URL created for offline playback when unmounted (LRU eviction / tab close)
  const persistViewState = useCallback(
    (scrollTopOverride?: number) => {
      const scrollTop =
        scrollTopOverride ??
        containerRef.current?.scrollTop ??
        savedScrollTopRef.current ??
        0;
      savePdfViewState(tab.id, {
        page: latestStateRef.current.page,
        scrollTop,
        zoom: latestStateRef.current.zoom,
        viewMode: latestStateRef.current.viewMode,
        showSidebar: latestStateRef.current.showSidebar,
        updatedAt: Date.now(),
      });
    },
    [tab.id]
  );

  useEffect(() => {
    latestStateRef.current = {
      page: currentPage,
      zoom,
      viewMode,
      showSidebar,
    };
    if (restoredScrollRef.current) {
      persistViewState();
    }
  }, [currentPage, zoom, viewMode, showSidebar, persistViewState]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        persistViewState();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      if (scrollSaveTimerRef.current) {
        clearTimeout(scrollSaveTimerRef.current);
      }
      persistViewState();
      if (blobUrlToRevokeRef.current) {
        URL.revokeObjectURL(blobUrlToRevokeRef.current);
        blobUrlToRevokeRef.current = null;
      }
    };
  }, [persistViewState]);

  // Restore last scroll position once the PDF finishes laying out
  useEffect(() => {
    if (!pdfDocument || !visible || restoredScrollRef.current) return;
    const targetScroll = savedScrollTopRef.current ?? 0;
    if (targetScroll <= 0) {
      restoredScrollRef.current = true;
      return;
    }

    let attempts = 0;
    let rafId = 0;
    const tryRestore = () => {
      const el = containerRef.current;
      if (!el) return;
      const maxScroll = el.scrollHeight - el.clientHeight;
      if (maxScroll >= targetScroll || attempts >= 25) {
        el.scrollTop = Math.min(targetScroll, Math.max(0, maxScroll));
        restoredScrollRef.current = true;
        return;
      }
      attempts += 1;
      rafId = window.requestAnimationFrame(tryRestore);
    };
    const timer = window.setTimeout(tryRestore, 120);
    return () => {
      window.clearTimeout(timer);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [pdfDocument, visible]);

  // Load offline status + PDF URL once on mount (auto-caches opened PDFs for true offline reading)
  const loadUrl = useCallback(async () => {
    setError(null);
    setIsLoading(true);

    const cachedUrl = await getCachedDocumentBlobUrl(tab.id);
    if (cachedUrl) {
      if (blobUrlToRevokeRef.current) {
        URL.revokeObjectURL(blobUrlToRevokeRef.current);
      }
      blobUrlToRevokeRef.current = cachedUrl;
      setViewUrl(cachedUrl);
      setIsOfflineCopy(true);
      setIsOfflineSaved(true);
      setIsLoading(false);
      return;
    }

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setError("You're offline and this PDF hasn't been cached on this laptop yet.");
      setIsLoading(false);
      return;
    }

    try {
      const result = await getPdfViewUrl(tab.noteId, tab.attachmentId, tab.s3Key);
      if (result.ok) {
        setViewUrl(result.data.url);
        setIsOfflineCopy(false);
        // Auto-cache in the background so every future open is instant & works offline
        void saveDocumentOffline(tab.id, result.data.url).then((saved) => {
          if (saved.ok) setIsOfflineSaved(true);
        });
      } else {
        setError(result.error || "Files unavailable, storage is offline");
      }
    } catch {
      setError("Files unavailable, storage is offline");
    } finally {
      setIsLoading(false);
    }
  }, [tab.id, tab.noteId, tab.attachmentId, tab.s3Key]);

  useEffect(() => {
    void isDocumentCached(tab.id).then(setIsOfflineSaved);
    queueMicrotask(() => {
      void loadUrl();
    });

    // Load DB annotations if not already provided by opener
    if (!getCachedAnnotations(tab.id) && !tab.attachmentId) {
      getAnnotations(tab.noteId)
        .then((rows) => {
          setLocalAnnotations(rows);
          setCachedAnnotations(tab.id, rows);
        })
        .catch(() => {
          // Non-fatal: PDF still renders without highlights
        });
    }
  }, [tab.id, tab.noteId, tab.attachmentId, loadUrl, getCachedAnnotations, setCachedAnnotations]);

  // Keep container width up to date when visible
  useEffect(() => {
    if (!visible || !containerRef.current) return;
    const el = containerRef.current;
    setContainerWidth(el.clientWidth);
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) {
          setContainerWidth(entry.contentRect.width);
        }
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [visible]);

  const handleDocumentLoadSuccess = useCallback((pdf: { numPages: number }) => {
    setTotalPages(pdf.numPages);
    setPdfDocument(pdf);
    setIsLoading(false);
    setError(null);
  }, []);

  const handlePageChange = useCallback(
    (page: number) => {
      setCurrentPage(Math.max(1, Math.min(page, totalPages || 1)));
    },
    [totalPages]
  );

  const handleZoomIn = useCallback(() => setZoom((z) => Math.min(300, z + 25)), []);
  const handleZoomOut = useCallback(() => setZoom((z) => Math.max(25, z - 25)), []);
  const handleZoomReset = useCallback(() => setZoom(100), []);
  const handleZoomChange = useCallback(
    (nextZoom: number) => setZoom(Math.max(25, Math.min(300, nextZoom))),
    []
  );

  const handleDownload = useCallback(() => {
    if (!viewUrl) return;
    const a = document.createElement("a");
    a.href = viewUrl;
    a.download = tab.fileName || tab.title || "document.pdf";
    a.click();
  }, [viewUrl, tab.fileName, tab.title]);

  const handleToggleOffline = useCallback(async () => {
    if (isOfflineSaved) {
      await removeDocumentOffline(tab.id);
      setIsOfflineSaved(false);
      toast.success("Removed from offline storage");
    } else if (viewUrl) {
      const res = await saveDocumentOffline(tab.id, viewUrl);
      if (res.ok) {
        setIsOfflineSaved(true);
        toast.success("Document kept offline");
      } else {
        toast.error(res.error || "Failed to save offline");
      }
    }
  }, [isOfflineSaved, tab.id, viewUrl]);

  const handleSaveAnnotation = useCallback(
    async (type: "HIGHLIGHT" | "UNDERLINE" | "NOTE", color: string) => {
      if (!currentSelection) return;
      const ghost = currentSelection.makeGhostHighlight();
      const position = ghost.position;
      const text = ghost.content.text;
      const tempId =
        "temp-" +
        (typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : Math.random().toString(36).slice(2));

      const optimistic: NoteAnnotation = {
        id: tempId,
        noteId: tab.noteId,
        fileAttachmentId: tab.attachmentId ?? null,
        userId: "me",
        type,
        pageNumber: position.boundingRect.pageNumber,
        position: position as never,
        text: text || null,
        color,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      setLocalAnnotations((prev) => [...prev, optimistic]);
      setCurrentSelection(null);

      const res = await createAnnotation(tab.noteId, {
        type,
        pageNumber: position.boundingRect.pageNumber,
        position,
        text: text || "",
        color,
      });

      if (!res.ok) {
        toast.error("Failed to save annotation: " + res.error);
        setLocalAnnotations((prev) => prev.filter((a) => a.id !== optimistic.id));
      } else {
        setLocalAnnotations((prev) => {
          const updated = prev.map((a) =>
            a.id === optimistic.id ? { ...a, id: res.data.id } : a
          );
          setCachedAnnotations(tab.id, updated);
          return updated;
        });
      }
    },
    [currentSelection, tab.id, tab.noteId, tab.attachmentId, setCachedAnnotations]
  );

  const handleDeleteAnnotation = useCallback(
    async (id: string) => {
      const previous = localAnnotations;
      setLocalAnnotations((prev) => prev.filter((a) => a.id !== id));
      const res = await deleteAnnotation(id);
      if (!res.ok) {
        toast.error(res.error || "Failed to delete annotation");
        setLocalAnnotations(previous);
      } else {
        setCachedAnnotations(
          tab.id,
          previous.filter((a) => a.id !== id)
        );
      }
    },
    [localAnnotations, tab.id, setCachedAnnotations]
  );

  const handleEditAnnotation = useCallback(
    async (id: string, comment: string) => {
      const previous = localAnnotations;
      setLocalAnnotations((prev) =>
        prev.map((a) => (a.id === id ? { ...a, text: comment } : a))
      );
      const res = await updateAnnotation(id, { text: comment });
      if (!res.ok) {
        toast.error(res.error || "Failed to update annotation");
        setLocalAnnotations(previous);
      } else {
        setCachedAnnotations(
          tab.id,
          previous.map((a) => (a.id === id ? { ...a, text: comment } : a))
        );
      }
    },
    [localAnnotations, tab.id, setCachedAnnotations]
  );

  const handleExportAnnotations = useCallback(() => {
    const md = exportAnnotationsAsMarkdown(localAnnotations, tab.title);
    downloadMarkdown(md, `${tab.title || "document"}-annotations.md`);
  }, [tab.title, localAnnotations]);

  return (
    <div
      className={cn(
        "flex flex-col w-full h-[calc(100dvh-2.5rem)] bg-background",
        !visible && "hidden"
      )}
    >
      <PdfViewerToolbar
        title={tab.title}
        currentPage={currentPage}
        totalPages={totalPages}
        zoom={zoom}
        viewMode={viewMode}
        showSidebar={showSidebar}
        showSearch={showSearch}
        showInfo={showInfo}
        isFullscreen={false}
        onBack={activateApp}
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        onZoomReset={handleZoomReset}
        onZoomChange={handleZoomChange}
        onFitWidth={() => setZoom(100)}
        onFitPage={() => setZoom(100)}
        onViewModeChange={setViewMode}
        onToggleSidebar={() => setShowSidebar((v) => !v)}
        onToggleSearch={() => setShowSearch((v) => !v)}
        onToggleInfo={() => setShowInfo((v) => !v)}
        onToggleFullscreen={() => {}}
        onToggleAnnotationSidebar={() => setShowAnnotationSidebar((v) => !v)}
        showAnnotationSidebar={showAnnotationSidebar}
        onDownload={handleDownload}
        isOfflineSaved={isOfflineSaved}
        isOfflineCopy={isOfflineCopy}
        onToggleOffline={handleToggleOffline}
      />

      <div className="flex flex-1 min-h-0 overflow-hidden relative">
        {showSidebar && (
          <div className="hidden lg:flex w-[180px] shrink-0 border-r border-border bg-background overflow-hidden flex-col">
            <div className="px-3 py-2 border-b border-border">
              <span className="text-xs font-medium text-muted-foreground">
                Pages ({totalPages})
              </span>
            </div>
            <div
              className="flex-1 overflow-y-auto p-2"
              style={{ scrollbarWidth: "thin" }}
            >
              {pdfDocument &&
                Array.from({ length: totalPages }, (_, i) => i + 1).map((num) => (
                  <div
                    key={num}
                    onClick={() => handlePageChange(num)}
                    className={cn(
                      "mb-2 p-1 border-2 rounded cursor-pointer",
                      num === currentPage
                        ? "border-primary"
                        : "border-transparent hover:border-border"
                    )}
                  >
                    <PdfCanvasThumbnail
                      pdfDocument={pdfDocument}
                      pageNumber={num}
                      width={150}
                    />
                    <div className="text-center text-[10px] mt-1 text-muted-foreground">
                      {num}
                    </div>
                  </div>
                ))}
            </div>
          </div>
        )}

        <div
          ref={containerRef}
          onScroll={(e) => {
            if (!restoredScrollRef.current) return;
            const nextScrollTop = e.currentTarget.scrollTop;
            if (scrollSaveTimerRef.current) {
              clearTimeout(scrollSaveTimerRef.current);
            }
            scrollSaveTimerRef.current = setTimeout(() => {
              persistViewState(nextScrollTop);
            }, 250);
          }}
          className="flex-1 relative overflow-auto bg-muted/30"
        >
          {isLoading && (
            <div className="flex items-center justify-center h-full">
              <Loader2 className="h-7 w-7 animate-spin text-muted-foreground" />
            </div>
          )}

          {error && (
            <div className="flex flex-col items-center justify-center h-full p-6 text-center space-y-4">
              <div className="w-12 h-12 rounded-full bg-destructive/10 text-destructive flex items-center justify-center">
                <AlertCircle className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h3 className="font-semibold text-base">
                  Files unavailable, storage is offline
                </h3>
                <p className="text-sm text-muted-foreground max-w-sm">
                  {error}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadUrl()}
                className="px-4 py-2 text-sm font-medium bg-primary text-primary-foreground rounded-md hover:bg-primary/90 transition-colors"
              >
                Retry
              </button>
            </div>
          )}

          {viewUrl && !error && (
            <DesktopPdfHighlighter
              viewUrl={viewUrl}
              containerWidth={containerWidth}
              zoom={zoom}
              totalPages={totalPages}
              highlights={localAnnotations as never}
              currentSelection={currentSelection}
              activeColor={activeColor}
              onLoadSuccess={handleDocumentLoadSuccess}
              onSelection={setCurrentSelection}
              onSaveAnnotation={handleSaveAnnotation}
              onDeleteAnnotation={handleDeleteAnnotation}
              onEditAnnotation={handleEditAnnotation}
            />
          )}
        </div>
      </div>

      <PdfBottomBar
        currentPage={currentPage}
        totalPages={totalPages}
        zoom={zoom}
        onPageChange={handlePageChange}
        onZoomChange={handleZoomChange}
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        isMobile={false}
      />

      <AnnotationToolbar
        activeTool={activeTool}
        activeColor={activeColor}
        onToolChange={setActiveTool}
        onColorChange={setActiveColor}
        onExport={handleExportAnnotations}
        visible={visible}
      />
    </div>
  );
}

/**
 * Keeps up to MAX_LIVE_BUILTIN_TABS built-in PDF viewers mounted simultaneously
 * using CSS `hidden` so switching between tabs and app routes is instantaneous.
 */
export function BuiltinPdfHost({ visible }: { visible: boolean }) {
  const { tabs, liveBuiltinTabIds, activeTabId } = usePdfWorkspace();

  const liveTabs = liveBuiltinTabIds
    .map((id) => tabs.find((t) => t.id === id))
    .filter((t): t is PdfTab => Boolean(t));

  return (
    <div className={cn("w-full", !visible && "hidden")}>
      {liveTabs.map((tab) => (
        <BuiltinPdfTabPanel
          key={tab.id}
          tab={tab}
          visible={visible && activeTabId === tab.id}
        />
      ))}
    </div>
  );
}
