import { describe, expect, it } from "vitest";
import {
  buildPdfCraftDesktopUrl,
  buildUniquePdfFilename,
  getAppTabLabel,
  isValidPdfTab,
  normalizePdfBytes,
  parsePdfCraftBridgeUrl,
  resolveNextActiveTabAfterClose,
  touchLru,
  type PdfTab,
} from "../types";

const makeTab = (id: string, title = id): PdfTab => ({
  id,
  noteId: id,
  s3Url: `https://example.com/${id}.pdf`,
  title,
  openedAt: 1000,
});

describe("pdf-workspace utils", () => {
  describe("parsePdfCraftBridgeUrl", () => {
    it("defaults to same-origin /pdfcraft/index.html?host=parent", () => {
      const result = parsePdfCraftBridgeUrl(undefined, "http://localhost:3000");
      expect(result.iframeSrc).toBe("http://localhost:3000/pdfcraft/index.html?host=parent");
      expect(result.expectedOrigin).toBe("http://localhost:3000");
      expect(result.probeUrl).toBe("http://localhost:3000/pdfcraft/index.html");
    });

    it("supports cross-origin CDN URLs and preserves existing query params", () => {
      const result = parsePdfCraftBridgeUrl(
        "https://pdfcraft.example.com/app/index.html?v=1",
        "https://app.example.com"
      );
      expect(result.iframeSrc).toBe("https://pdfcraft.example.com/app/index.html?v=1&host=parent");
      expect(result.expectedOrigin).toBe("https://pdfcraft.example.com");
      expect(result.probeUrl).toBe("https://pdfcraft.example.com/app/index.html?v=1");
    });
  });

  describe("buildUniquePdfFilename", () => {
    it("sanitizes unsafe characters and appends .pdf once", () => {
      expect(buildUniquePdfFilename("OS: Ch 1 / Notes?.pdf", [])).toBe("OS_ Ch 1 _ Notes_.pdf");
      expect(buildUniquePdfFilename("   ", [])).toBe("document.pdf");
    });

    it("disambiguates duplicate filenames case-insensitively", () => {
      const existing = ["Lecture 1.pdf", "lecture 1 (2).pdf"];
      expect(buildUniquePdfFilename("Lecture 1", existing)).toBe("Lecture 1 (3).pdf");
    });
  });

  describe("normalizePdfBytes", () => {
    it("accepts Uint8Array, ArrayBuffer, and typed array views", () => {
      const source = new Uint8Array([37, 80, 68, 70]); // %PDF
      expect(Array.from(normalizePdfBytes(source) ?? [])).toEqual([37, 80, 68, 70]);
      expect(Array.from(normalizePdfBytes(source.buffer) ?? [])).toEqual([37, 80, 68, 70]);

      const larger = new Uint8Array([0, 37, 80, 68, 70, 99]);
      const view = new DataView(larger.buffer, 1, 4);
      expect(Array.from(normalizePdfBytes(view) ?? [])).toEqual([37, 80, 68, 70]);
    });

    it("returns null for non-binary payloads", () => {
      expect(normalizePdfBytes("not bytes")).toBeNull();
      expect(normalizePdfBytes(null)).toBeNull();
      expect(normalizePdfBytes({})).toBeNull();
    });
  });

  describe("touchLru", () => {
    it("moves accessed item to the end and evicts oldest beyond maxSize", () => {
      let lru: string[] = [];
      lru = touchLru(lru, "a", 3);
      lru = touchLru(lru, "b", 3);
      lru = touchLru(lru, "c", 3);
      lru = touchLru(lru, "a", 3);
      expect(lru).toEqual(["b", "c", "a"]);

      lru = touchLru(lru, "d", 3);
      expect(lru).toEqual(["c", "a", "d"]);
    });
  });

  describe("resolveNextActiveTabAfterClose", () => {
    const tabs = [makeTab("a"), makeTab("b"), makeTab("c")];

    it("keeps active tab unchanged when closing a different tab", () => {
      expect(resolveNextActiveTabAfterClose(tabs, "a", "c")).toBe("a");
      expect(resolveNextActiveTabAfterClose(tabs, null, "b")).toBeNull();
    });

    it("selects right neighbor, falls back to left, then null", () => {
      expect(resolveNextActiveTabAfterClose(tabs, "b", "b")).toBe("c");
      expect(resolveNextActiveTabAfterClose(tabs, "c", "c")).toBe("b");
      expect(resolveNextActiveTabAfterClose([makeTab("a")], "a", "a")).toBeNull();
    });
  });

  describe("isValidPdfTab", () => {
    it("accepts valid tab objects and rejects corrupt entries", () => {
      expect(isValidPdfTab(makeTab("doc-1", "Textbook"))).toBe(true);
      expect(isValidPdfTab({ id: "", noteId: "n1", s3Url: "u", title: "t", openedAt: 1 })).toBe(false);
      expect(isValidPdfTab({ id: "1" })).toBe(false);
      expect(isValidPdfTab(null)).toBe(false);
    });
  });

  describe("getAppTabLabel", () => {
    it("returns readable labels for known app routes", () => {
      expect(getAppTabLabel("/")).toBe("Dashboard");
      expect(getAppTabLabel("/notes/abc-123")).toBe("Notes");
      expect(getAppTabLabel("/dsa/problems")).toBe("DSA");
      expect(getAppTabLabel("/unknown-route")).toBe("Workspace");
    });
  });

  describe("buildPdfCraftDesktopUrl", () => {
    it("builds a safe pdfcraft-open:// deep link with filename and id", () => {
      const link = buildPdfCraftDesktopUrl(
        "https://storage.example.com/doc.pdf?sig=1",
        "OS: Ch 1 / Notes",
        "note-42"
      );
      expect(link.startsWith("pdfcraft-open://open?")).toBe(true);
      const parsed = new URL(link);
      expect(parsed.searchParams.get("url")).toBe(
        "https://storage.example.com/doc.pdf?sig=1"
      );
      expect(parsed.searchParams.get("name")).toBe("OS_ Ch 1 _ Notes.pdf");
      expect(parsed.searchParams.get("id")).toBe("note-42");
    });
  });
});
