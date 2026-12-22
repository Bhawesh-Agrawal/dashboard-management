import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  PDFJS_WORKER_SRC,
  PDFJS_HIGHLIGHTER_WORKER_SRC,
  getPdfWorkerSrc,
  preparePdfjsWorkerVersion,
} from "../constants";

describe("PDF.js worker version alignment & isolation", () => {
  const g = globalThis as typeof globalThis & {
    __pdfjsWorkerVersion?: string;
    pdfjsWorker?: unknown;
  };

  afterEach(() => {
    delete g.__pdfjsWorkerVersion;
    delete g.pdfjsWorker;
  });

  it("matches worker script to the active PDF.js API version", () => {
    expect(getPdfWorkerSrc("5.4.296")).toBe(PDFJS_WORKER_SRC);
    expect(getPdfWorkerSrc("4.10.38")).toBe(PDFJS_HIGHLIGHTER_WORKER_SRC);
    expect(getPdfWorkerSrc(undefined)).toBe(PDFJS_WORKER_SRC);
  });

  it("clears stale globalThis.pdfjsWorker when switching PDF.js versions", () => {
    preparePdfjsWorkerVersion("5.4.296");
    g.pdfjsWorker = { WorkerMessageHandler: "v5-handler" };

    // Same version keeps the handler
    preparePdfjsWorkerVersion("5.4.296");
    expect(g.pdfjsWorker).toEqual({ WorkerMessageHandler: "v5-handler" });

    // Switching to 4.10.38 clears v5 handler so 4.10.38 cannot mismatch against 5.4.296
    preparePdfjsWorkerVersion("4.10.38");
    expect(g.pdfjsWorker).toBeUndefined();
    expect(g.__pdfjsWorkerVersion).toBe("4.10.38");
  });

  it("ships matching local worker bundles in public/pdfjs", () => {
    const reactPdfWorker = fs.readFileSync(
      path.resolve(process.cwd(), "public/pdfjs/pdf.worker.min.mjs"),
      "utf8"
    );
    const highlighterWorker = fs.readFileSync(
      path.resolve(process.cwd(), "public/pdfjs/highlighter.worker.min.mjs"),
      "utf8"
    );

    expect(reactPdfWorker).toContain('"5.4.296"');
    expect(highlighterWorker).toContain('"4.10.38"');
  });

  it("keeps PdfViewerModal free of static react-pdf imports so desktop only loads 4.10.38", () => {
    const modalSource = fs.readFileSync(
      path.resolve(process.cwd(), "src/features/notes/components/PdfViewerModal.tsx"),
      "utf8"
    );

    expect(modalSource).not.toMatch(/from\s+["']react-pdf["']/);
  });
});
