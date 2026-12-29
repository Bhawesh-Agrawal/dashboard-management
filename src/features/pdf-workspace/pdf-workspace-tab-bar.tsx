"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { ExternalLink, FileText, LayoutGrid, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { getPdfViewUrl } from "@/features/notes/lib/actions";
import { usePdfWorkspace } from "./pdf-workspace-provider";
import { buildPdfCraftDesktopUrl, getAppTabLabel } from "./types";

export function PdfWorkspaceTabBar() {
  const pathname = usePathname();
  const {
    tabs,
    activeTabId,
    isDesktopWorkspace,
    dirtyTabIds,
    savingTabIds,
    pdfCraftAvailable,
    engine,
    activateApp,
    activateTab,
    closePdfTab,
    setEnginePreference,
  } = usePdfWorkspace();
  const [openingDesktop, setOpeningDesktop] = useState(false);

  if (!isDesktopWorkspace || tabs.length === 0) {
    return null;
  }

  const activeTab = activeTabId ? tabs.find((t) => t.id === activeTabId) ?? null : null;

  const handleOpenInDesktopApp = async () => {
    if (!activeTab || openingDesktop) return;
    setOpeningDesktop(true);
    try {
      const res = await getPdfViewUrl(
        activeTab.noteId,
        activeTab.attachmentId,
        activeTab.s3Key
      );
      if (!res.ok) {
        toast.error(res.error || "Could not get PDF URL for desktop app");
        return;
      }
      const deepLink = buildPdfCraftDesktopUrl(
        res.data.url,
        activeTab.fileName || activeTab.title,
        activeTab.id
      );
      const a = document.createElement("a");
      a.href = deepLink;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      toast.info(
        "Opening in PdfCraft Desktop… (run scripts/install-pdfcraft-desktop.sh once on your laptop)"
      );
    } catch {
      toast.error("Failed to launch PdfCraft Desktop");
    } finally {
      setOpeningDesktop(false);
    }
  };

  const appLabel = getAppTabLabel(pathname);
  const isAppActive = activeTabId === null;
  const isPdfCraftMode = engine === "pdfcraft" && pdfCraftAvailable === true;
  const anySaving = isPdfCraftMode
    ? savingTabIds.size > 0
    : activeTabId !== null && savingTabIds.has(activeTabId);
  const anyDirty = dirtyTabIds.size > 0;
  const openTitlesTooltip = tabs.map((t) => t.title).join(", ");

  const handleCloseWorkbench = () => {
    if (
      anyDirty &&
      !window.confirm(
        "You have unsaved changes in the PDF workbench. Close it anyway?"
      )
    ) {
      return;
    }
    for (const tab of tabs) {
      closePdfTab(tab.id, { force: true });
    }
  };

  return (
    <div
      role="tablist"
      aria-label="Open workspace tabs"
      className="hidden lg:flex items-end sticky top-0 z-30 h-10 w-full border-b border-sidebar-border bg-sidebar px-2 gap-1 select-none"
    >
      {/* Pinned App route tab */}
      <button
        type="button"
        role="tab"
        aria-selected={isAppActive}
        onClick={activateApp}
        title="Back to active page (Alt+[ / Alt+])"
        className={cn(
          "group inline-flex items-center gap-2 h-8 px-3 rounded-t-md text-xs font-medium transition-colors shrink-0 border border-b-0",
          isAppActive
            ? "bg-background text-foreground border-sidebar-border -mb-px pb-px"
            : "bg-transparent text-muted-foreground border-transparent hover:text-foreground hover:bg-sidebar-accent/60"
        )}
      >
        <LayoutGrid className="h-3.5 w-3.5 shrink-0 opacity-70" />
        <span>{appLabel}</span>
      </button>

      {/* Subtle separator */}
      <div className="h-4 w-px bg-sidebar-border/80 self-center mx-0.5 shrink-0" />

      {isPdfCraftMode ? (
        /* Single unified workbench tab — PdfCraft renders & switches its own inner PDF tabs with zero control-channel overhead */
        <div className="flex-1 flex items-end gap-1 min-w-0">
          <div
            role="tab"
            aria-selected={!isAppActive}
            tabIndex={0}
            onClick={() => {
              const targetId = activeTabId ?? tabs[tabs.length - 1]?.id;
              if (targetId) activateTab(targetId);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                const targetId = activeTabId ?? tabs[tabs.length - 1]?.id;
                if (targetId) activateTab(targetId);
              }
            }}
            title={`Switch between tabs inside PdfCraft · Open: ${openTitlesTooltip}`}
            className={cn(
              "group inline-flex items-center gap-1.5 h-8 pl-2.5 pr-1.5 rounded-t-md text-xs transition-colors shrink-0 cursor-pointer border border-b-0",
              !isAppActive
                ? "bg-background text-foreground border-sidebar-border font-medium -mb-px pb-px"
                : "bg-transparent text-muted-foreground border-transparent hover:text-foreground hover:bg-sidebar-accent/60"
            )}
          >
            {anySaving ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground" />
            ) : (
              <FileText
                className={cn(
                  "h-3.5 w-3.5 shrink-0",
                  !isAppActive ? "text-red-500" : "text-red-500/70"
                )}
              />
            )}
            <span>PDF Reader</span>
            <span className="px-1.5 py-px rounded-full bg-muted text-[10px] font-medium text-muted-foreground tabular-nums">
              {tabs.length}
            </span>
            {anyDirty && (
              <span
                aria-label="Unsaved changes"
                className="h-1.5 w-1.5 rounded-full bg-amber-500 shrink-0"
              />
            )}
            <button
              type="button"
              aria-label="Close PDF workbench"
              title="Close PDF workbench"
              onClick={(e) => {
                e.stopPropagation();
                handleCloseWorkbench();
              }}
              className={cn(
                "ml-0.5 p-0.5 rounded-sm transition-colors hover:bg-muted text-muted-foreground hover:text-foreground shrink-0",
                !isAppActive
                  ? "opacity-70 hover:opacity-100"
                  : "opacity-0 group-hover:opacity-100 focus:opacity-100"
              )}
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        </div>
      ) : (
        /* Individual scrollable PDF document tabs (React owns each panel in Built-in mode) */
        <div
          className="flex-1 flex items-end gap-1 min-w-0 overflow-x-auto"
          style={{ scrollbarWidth: "none" }}
        >
          {tabs.map((tab) => {
            const isActive = activeTabId === tab.id;
            const isDirty = dirtyTabIds.has(tab.id);
            const isSaving = savingTabIds.has(tab.id);

            return (
              <div
                key={tab.id}
                role="tab"
                aria-selected={isActive}
                tabIndex={0}
                onClick={() => activateTab(tab.id)}
                onAuxClick={(e) => {
                  if (e.button === 1) {
                    e.preventDefault();
                    closePdfTab(tab.id);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    activateTab(tab.id);
                  }
                }}
                title={`${tab.title}${isDirty ? " (unsaved changes)" : ""} · Middle-click to close`}
                className={cn(
                  "group inline-flex items-center gap-1.5 h-8 pl-2.5 pr-1.5 rounded-t-md text-xs transition-colors shrink-0 max-w-[220px] cursor-pointer border border-b-0",
                  isActive
                    ? "bg-background text-foreground border-sidebar-border font-medium -mb-px pb-px"
                    : "bg-transparent text-muted-foreground border-transparent hover:text-foreground hover:bg-sidebar-accent/60"
                )}
              >
                {isSaving ? (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground" />
                ) : (
                  <FileText
                    className={cn(
                      "h-3.5 w-3.5 shrink-0",
                      isActive ? "text-red-500" : "text-red-500/70"
                    )}
                  />
                )}
                <span className="truncate">{tab.title}</span>

                {isDirty && (
                  <span
                    aria-label="Unsaved changes"
                    className="h-1.5 w-1.5 rounded-full bg-amber-500 shrink-0"
                  />
                )}

                <button
                  type="button"
                  aria-label={`Close ${tab.title}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    closePdfTab(tab.id);
                  }}
                  className={cn(
                    "ml-0.5 p-0.5 rounded-sm transition-colors hover:bg-muted text-muted-foreground hover:text-foreground shrink-0",
                    isActive
                      ? "opacity-70 hover:opacity-100"
                      : "opacity-0 group-hover:opacity-100 focus:opacity-100"
                  )}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Right-side compact status / desktop launcher / engine switcher */}
      <div className="flex items-center gap-1.5 self-center shrink-0 pl-2">
        {anySaving && (
          <span className="text-[11px] text-muted-foreground flex items-center gap-1">
            <Loader2 className="h-3 w-3 animate-spin" />
            Saving
          </span>
        )}

        {activeTab && (
          <button
            type="button"
            disabled={openingDesktop}
            onClick={() => void handleOpenInDesktopApp()}
            title="Open locally in native PdfCraft desktop app (offline, instant)"
            className="inline-flex items-center gap-1 h-6 px-2 rounded border border-sidebar-border bg-background/70 hover:bg-background text-[11px] font-medium text-muted-foreground hover:text-foreground disabled:opacity-50 transition-colors"
          >
            {openingDesktop ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <ExternalLink className="h-3 w-3" />
            )}
            <span>Desktop</span>
          </button>
        )}

        {activeTabId !== null && pdfCraftAvailable === true && (
          <button
            type="button"
            onClick={() =>
              setEnginePreference(engine === "pdfcraft" ? "builtin" : "pdfcraft")
            }
            title={
              engine === "pdfcraft"
                ? "Switch to fast offline Built-in viewer (preserves last page & scroll)"
                : "Switch to PdfCraft Web (WASM editor)"
            }
            className="h-6 px-2 rounded border border-sidebar-border bg-background/70 hover:bg-background text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors"
          >
            {engine === "pdfcraft" ? "PdfCraft Web" : "Built-in"}
          </button>
        )}
      </div>
    </div>
  );
}
