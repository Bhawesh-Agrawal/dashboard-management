const MAX_PDF_TEXT_CHARS = 12_000;
const MIN_READABLE_CHARS = 80;

const IMPORTANT_LINE_REGEX =
  /\b(?:[A-Z0-9]{2}[-\s]?\d{1,4}|\d{5}|[A-Z]{3}\s*[-–to>]+\s*[A-Z]{3}|\d{1,2}:\d{2})\b/;

const TERMS_LINE_REGEX =
  /^(?:terms\s*(?:&|and)\s*conditions|conditions\s+of\s+carriage|important\s+notices?|dangerous\s+goods|baggage\s+liability|notice\s+to\s+passengers|general\s+terms)/i;

function normalizeLigaturesAndWhitespace(text: string): string {
  return text
    .replace(/\uFB00/g, "ff")
    .replace(/\uFB01/g, "fi")
    .replace(/\uFB02/g, "fl")
    .replace(/\uFB03/g, "ffi")
    .replace(/\uFB04/g, "ffl")
    .replace(/\u00A0/g, " ")
    .replace(/[ \t]+/g, " ")
    .trim();
}

interface TextItemLike {
  str: string;
  transform: number[];
  width?: number;
}

export function reconstructLinesFromItems(items: TextItemLike[]): string[] {
  const positioned = items
    .filter((item) => typeof item.str === "string" && item.str.trim().length > 0)
    .map((item) => ({
      str: item.str,
      x: item.transform?.[4] ?? 0,
      y: item.transform?.[5] ?? 0,
    }));

  // Group into lines by Y coordinate (PDF origin is bottom-left, so higher Y is higher on page)
  positioned.sort((a, b) => b.y - a.y || a.x - b.x);

  const lines: Array<{ y: number; cells: Array<{ x: number; str: string }> }> = [];
  for (const item of positioned) {
    const existing = lines.find((line) => Math.abs(line.y - item.y) <= 3);
    if (existing) {
      existing.cells.push({ x: item.x, str: item.str });
    } else {
      lines.push({ y: item.y, cells: [{ x: item.x, str: item.str }] });
    }
  }

  return lines
    .map((line) => {
      line.cells.sort((a, b) => a.x - b.x);
      return normalizeLigaturesAndWhitespace(line.cells.map((c) => c.str).join(" "));
    })
    .filter(Boolean);
}

export function cleanExtractedPages(pages: string[][]): string {
  const keptPages: string[] = [];
  let totalChars = 0;

  for (let p = 0; p < pages.length; p++) {
    const lines = pages[p];
    const keptLines: string[] = [];
    let inTermsBlock = false;

    for (const line of lines) {
      if (TERMS_LINE_REGEX.test(line)) {
        inTermsBlock = true;
      }
      if (inTermsBlock && !IMPORTANT_LINE_REGEX.test(line)) {
        continue;
      }
      if (IMPORTANT_LINE_REGEX.test(line)) {
        inTermsBlock = false;
      }
      keptLines.push(line);
    }

    const pageText = keptLines.join("\n");
    if (!pageText) continue;

    const header = pages.length > 1 ? `--- PAGE ${p + 1} ---\n` : "";
    const chunk = `${header}${pageText}`;

    if (totalChars + chunk.length > MAX_PDF_TEXT_CHARS) {
      const remaining = MAX_PDF_TEXT_CHARS - totalChars;
      if (remaining > 100) {
        keptPages.push(chunk.slice(0, remaining));
      }
      break;
    }

    keptPages.push(chunk);
    totalChars += chunk.length + 2;
  }

  return keptPages.join("\n\n").trim();
}

export type PdfExtractResult =
  | { ok: true; text: string; pageCount: number }
  | { ok: false; reason: "no_readable_text" | "invalid_pdf"; message: string };

export async function extractPdfText(bytes: Uint8Array): Promise<PdfExtractResult> {
  try {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const loadingTask = pdfjs.getDocument({
      data: new Uint8Array(bytes),
      useSystemFonts: true,
      isEvalSupported: false,
      disableFontFace: true,
      verbosity: 0,
    });
    const doc = await loadingTask.promise;

    const pages: string[][] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      const lines = reconstructLinesFromItems(content.items as TextItemLike[]);
      pages.push(lines);
    }

    await doc.destroy();

    const cleaned = cleanExtractedPages(pages);
    if (cleaned.replace(/\s+/g, "").length < MIN_READABLE_CHARS) {
      return {
        ok: false,
        reason: "no_readable_text",
        message: "no readable text in this PDF",
      };
    }

    return { ok: true, text: cleaned, pageCount: doc.numPages };
  } catch {
    return {
      ok: false,
      reason: "invalid_pdf",
      message: "Could not read this PDF file",
    };
  }
}
