"use client";

import { pdfjs } from "react-pdf";
import {
  PDFJS_WORKER_SRC,
  PDFJS_HIGHLIGHTER_WORKER_SRC,
  PDFJS_CMAP_URL,
  PDFJS_STANDARD_FONTS_URL,
  getPdfWorkerSrc,
  preparePdfjsWorkerVersion,
} from "./constants";

let configured = false;

export {
  PDFJS_WORKER_SRC,
  PDFJS_HIGHLIGHTER_WORKER_SRC,
  PDFJS_CMAP_URL,
  PDFJS_STANDARD_FONTS_URL,
  getPdfWorkerSrc,
};

export function configurePdfWorker() {
  if (typeof window === "undefined") return;

  preparePdfjsWorkerVersion(pdfjs.version);

  const workerSrc = getPdfWorkerSrc(pdfjs.version);
  if (!configured || pdfjs.GlobalWorkerOptions.workerSrc !== workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
    configured = true;
  }
}

export function getPdfDocumentProxy(url: string, httpHeaders?: Record<string, string>) {
  configurePdfWorker();

  const loadingTask = pdfjs.getDocument({
    url,
    httpHeaders,
    cMapUrl: PDFJS_CMAP_URL,
    cMapPacked: true,
    standardFontDataUrl: PDFJS_STANDARD_FONTS_URL,
    enableXfa: false,
  });

  return loadingTask.promise;
}

export { pdfjs };
