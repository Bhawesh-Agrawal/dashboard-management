export const PDFJS_WORKER_SRC = "/pdfjs/pdf.worker.min.mjs";
export const PDFJS_HIGHLIGHTER_WORKER_SRC = "/pdfjs/highlighter.worker.min.mjs";
export const PDFJS_CMAP_URL = "/pdfjs/cmaps/";
export const PDFJS_STANDARD_FONTS_URL = "/pdfjs/standard_fonts/";

const PDFJS_VERSION_KEY = "__pdfjsWorkerVersion";

/**
 * Selects the local worker bundle whose version matches the active PDF.js API.
 */
export function getPdfWorkerSrc(version?: string): string {
  if (version?.startsWith("4.10.38")) {
    return PDFJS_HIGHLIGHTER_WORKER_SRC;
  }
  return PDFJS_WORKER_SRC;
}

/**
 * Guards against cross-version `globalThis.pdfjsWorker` pollution when both
 * pdfjs-dist@4.10.38 (highlighter) and pdfjs-dist@5.4.296 (react-pdf) exist in
 * the same browser session and one falls back to a main-thread fake worker.
 */
export function preparePdfjsWorkerVersion(expectedVersion: string): void {
  if (typeof globalThis === "undefined") return;
  const g = globalThis as typeof globalThis & {
    [PDFJS_VERSION_KEY]?: string;
    pdfjsWorker?: unknown;
  };
  const previousVersion = g[PDFJS_VERSION_KEY];
  if (previousVersion && previousVersion !== expectedVersion && "pdfjsWorker" in g) {
    delete g.pdfjsWorker;
  }
  g[PDFJS_VERSION_KEY] = expectedVersion;
}
