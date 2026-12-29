import type { NoteAnnotation } from "@prisma/client";

export type PdfWorkspaceEngine = "pdfcraft" | "builtin";

export interface PdfTab {
  /** Stable tab ID (attachmentId || noteId). */
  id: string;
  noteId: string;
  attachmentId?: string;
  s3Key?: string;
  s3Url: string;
  title: string;
  fileName?: string;
  initialPage?: number;
  openedAt: number;
}

export interface OpenPdfTabInput {
  noteId: string;
  attachmentId?: string;
  s3Key?: string;
  s3Url: string;
  title: string;
  fileName?: string;
  initialPage?: number;
  annotations?: NoteAnnotation[];
}

export interface PersistedPdfWorkspaceState {
  tabs: PdfTab[];
  enginePreference?: PdfWorkspaceEngine;
}

export const PDF_WORKSPACE_STORAGE_KEY = "acc_pdf_workspace_tabs_v1";
export const PDF_VIEW_STATE_STORAGE_KEY = "codexdash_pdf_view_state_v1";
export const MAX_LIVE_BUILTIN_TABS = 4;
export const DEFAULT_PDFCRAFT_PATH = "/pdfcraft/index.html";

export interface PdfViewState {
  page: number;
  scrollTop: number;
  zoom: number;
  viewMode: "single" | "continuous";
  showSidebar: boolean;
  updatedAt: number;
}

const MAX_SAVED_VIEW_STATES = 150;

export function readAllPdfViewStates(): Record<string, PdfViewState> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(PDF_VIEW_STATE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    return parsed as Record<string, PdfViewState>;
  } catch {
    return {};
  }
}

export function readPdfViewState(tabId: string): PdfViewState | null {
  const all = readAllPdfViewStates();
  const state = all[tabId];
  if (!state || typeof state !== "object") return null;
  if (
    typeof state.page !== "number" ||
    typeof state.scrollTop !== "number" ||
    typeof state.zoom !== "number"
  ) {
    return null;
  }
  return {
    page: Math.max(1, Math.round(state.page)),
    scrollTop: Math.max(0, state.scrollTop),
    zoom: Math.max(25, Math.min(300, state.zoom)),
    viewMode: state.viewMode === "single" ? "single" : "continuous",
    showSidebar: typeof state.showSidebar === "boolean" ? state.showSidebar : true,
    updatedAt: typeof state.updatedAt === "number" ? state.updatedAt : Date.now(),
  };
}

export function savePdfViewState(tabId: string, state: PdfViewState): void {
  if (typeof window === "undefined" || !tabId) return;
  try {
    const all = readAllPdfViewStates();
    all[tabId] = {
      ...state,
      page: Math.max(1, Math.round(state.page)),
      scrollTop: Math.max(0, Math.round(state.scrollTop)),
      zoom: Math.max(25, Math.min(300, state.zoom)),
      updatedAt: Date.now(),
    };

    const entries = Object.entries(all);
    if (entries.length > MAX_SAVED_VIEW_STATES) {
      entries.sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0));
      const trimmed: Record<string, PdfViewState> = {};
      for (const [k, v] of entries.slice(0, MAX_SAVED_VIEW_STATES)) {
        trimmed[k] = v;
      }
      window.localStorage.setItem(PDF_VIEW_STATE_STORAGE_KEY, JSON.stringify(trimmed));
      return;
    }

    window.localStorage.setItem(PDF_VIEW_STATE_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore quota / privacy mode errors
  }
}

/**
 * Builds a custom-scheme URL handled by `scripts/install-pdfcraft-desktop.sh`
 * to download/cache and open the PDF in the native PdfCraft desktop app.
 */
export function buildPdfCraftDesktopUrl(
  pdfUrl: string,
  title: string,
  fileId?: string
): string {
  const filename = buildUniquePdfFilename(title, []);
  const params = new URLSearchParams({
    url: pdfUrl,
    name: filename,
  });
  if (fileId) {
    params.set("id", fileId);
  }
  return `pdfcraft-open://open?${params.toString()}`;
}

/**
 * Resolves the configured pdfcraft-web entry URL and its expected postMessage origin.
 */
export function parsePdfCraftBridgeUrl(
  rawUrl?: string,
  currentOrigin?: string
): { iframeSrc: string; expectedOrigin: string; probeUrl: string } {
  const configured = (rawUrl || "").trim() || DEFAULT_PDFCRAFT_PATH;
  const fallbackOrigin =
    currentOrigin || (typeof window !== "undefined" ? window.location.origin : "http://localhost");

  try {
    const resolved = new URL(configured, fallbackOrigin);
    const probeUrl = resolved.toString();
    resolved.searchParams.set("host", "parent");
    return {
      iframeSrc: resolved.toString(),
      expectedOrigin: resolved.origin,
      probeUrl,
    };
  } catch {
    const fallback = new URL(DEFAULT_PDFCRAFT_PATH, fallbackOrigin);
    const probeUrl = fallback.toString();
    fallback.searchParams.set("host", "parent");
    return {
      iframeSrc: fallback.toString(),
      expectedOrigin: fallback.origin,
      probeUrl,
    };
  }
}

/**
 * Produces a safe, unique `.pdf` filename for the shared pdfcraft-web iframe
 * so `pdfcraft:save { name, bytes }` can always be mapped back to the right tab.
 */
export function buildUniquePdfFilename(
  rawTitle: string,
  existingNames: Iterable<string>
): string {
  const used = new Set<string>();
  for (const name of existingNames) {
    used.add(name.toLowerCase());
  }

  const trimmed = rawTitle.trim() || "document";
  const withoutExt = trimmed.replace(/\.pdf$/i, "");
  const sanitized = withoutExt
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120) || "document";

  const candidate = `${sanitized}.pdf`;
  if (!used.has(candidate.toLowerCase())) {
    return candidate;
  }

  let suffix = 2;
  while (used.has(`${sanitized} (${suffix}).pdf`.toLowerCase())) {
    suffix += 1;
  }
  return `${sanitized} (${suffix}).pdf`;
}

/**
 * Normalizes bytes received from `pdfcraft:save` (ArrayBuffer or Uint8Array/view).
 */
export function normalizePdfBytes(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) {
    return new Uint8Array(value);
  }
  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value.slice(0));
  }
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
  }
  return null;
}

/**
 * Maintains an LRU list of mounted built-in PDF tab IDs capped at `maxSize`.
 */
export function touchLru(ids: string[], id: string, maxSize: number): string[] {
  if (maxSize <= 0) return [];
  const next = ids.filter((existing) => existing !== id);
  next.push(id);
  if (next.length > maxSize) {
    return next.slice(next.length - maxSize);
  }
  return next;
}

/**
 * Selects the next active tab when closing a tab (right neighbor, then left, else app view).
 */
export function resolveNextActiveTabAfterClose(
  tabs: PdfTab[],
  activeTabId: string | null,
  closingId: string
): string | null {
  if (activeTabId !== closingId) {
    return activeTabId;
  }
  const index = tabs.findIndex((t) => t.id === closingId);
  if (index === -1) return null;

  const remaining = tabs.filter((t) => t.id !== closingId);
  if (remaining.length === 0) return null;

  const nextTab = remaining[index] ?? remaining[index - 1] ?? null;
  return nextTab ? nextTab.id : null;
}

/**
 * Validates a persisted tab record read from localStorage.
 */
export function isValidPdfTab(value: unknown): value is PdfTab {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === "string" &&
    v.id.length > 0 &&
    typeof v.noteId === "string" &&
    v.noteId.length > 0 &&
    typeof v.s3Url === "string" &&
    typeof v.title === "string" &&
    typeof v.openedAt === "number"
  );
}

/**
 * Derives a short, native-feeling label for the pinned App tab based on pathname.
 */
export function getAppTabLabel(pathname: string | null): string {
  if (!pathname || pathname === "/") return "Dashboard";
  const segment = pathname.split("/").filter(Boolean)[0] || "";
  const labels: Record<string, string> = {
    today: "Today",
    brief: "Brief",
    tasks: "Tasks",
    calendar: "Calendar",
    semesters: "Semesters",
    courses: "Courses",
    notes: "Notes",
    projects: "Projects",
    dsa: "DSA",
    focus: "Focus",
    trips: "Trips",
    routines: "Routines",
    reviews: "Reviews",
    search: "Search",
    ask: "Ask",
    settings: "Settings",
    more: "More",
    partner: "Partner",
  };
  return labels[segment] || "Workspace";
}
