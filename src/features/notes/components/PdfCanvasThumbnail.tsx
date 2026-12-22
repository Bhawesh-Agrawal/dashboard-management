"use client";

import { useEffect, useRef, useState } from "react";

interface PdfCanvasThumbnailProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  pdfDocument: any;
  pageNumber: number;
  width?: number;
}

/**
 * Renders a single PDF page thumbnail onto a canvas from an existing PDFDocumentProxy
 * (lazy-rendered via IntersectionObserver so large PDFs don't render all pages at once).
 */
export function PdfCanvasThumbnail({
  pdfDocument,
  pageNumber,
  width = 150,
}: PdfCanvasThumbnailProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isVisible, setIsVisible] = useState(
    () => typeof IntersectionObserver === "undefined"
  );
  const [rendered, setRendered] = useState(false);

  useEffect(() => {
    if (isVisible) return;
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setIsVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "200px" }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [isVisible]);

  useEffect(() => {
    if (!isVisible || !pdfDocument) return;

    let cancelled = false;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let renderTask: any = null;

    async function render() {
      try {
        const page = await pdfDocument.getPage(pageNumber);
        if (cancelled) return;

        const canvas = canvasRef.current;
        if (!canvas) return;

        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        const unscaled = page.getViewport({ scale: 1 });
        const scale = width / unscaled.width;
        const viewport = page.getViewport({ scale });
        const dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;

        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;

        renderTask = page.render({
          canvasContext: ctx,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
        });

        await renderTask.promise;
        if (!cancelled) setRendered(true);
      } catch (err) {
        if (
          !cancelled &&
          err instanceof Error &&
          err.name !== "RenderingCancelledException"
        ) {
          console.warn(`Failed to render PDF thumbnail page ${pageNumber}:`, err);
        }
      }
    }

    render();

    return () => {
      cancelled = true;
      if (renderTask && typeof renderTask.cancel === "function") {
        renderTask.cancel();
      }
    };
  }, [isVisible, pdfDocument, pageNumber, width]);

  return (
    <div ref={containerRef} className="relative w-full flex justify-center bg-muted/40 min-h-[190px]">
      {!rendered && (
        <div className="absolute inset-0 bg-muted animate-pulse rounded-sm" />
      )}
      <canvas ref={canvasRef} className="block max-w-full h-auto" />
    </div>
  );
}
