/**
 * Navigation audit script (B5).
 * Derives all pages from src/app, collects internal links and config entries,
 * and checks for:
 *  1. Config entries pointing to missing pages
 *  2. Unreachable pages (not in NAV_ITEMS, HIDDEN_PAGES, or linked internally)
 *  3. Detail pages ([id]) missing an explicit backHref or back link
 *  4. Dead static internal links
 */
import fs from "node:fs";
import path from "node:path";
import { NAV_ITEMS, HIDDEN_PAGES } from "../src/config/navigation";

export interface NavAuditResult {
  pages: string[];
  configMissingPages: string[];
  unreachablePages: string[];
  detailPagesWithoutBack: string[];
  deadLinks: Array<{ file: string; href: string }>;
}

function walkFiles(dir: string, predicate: (file: string) => boolean): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, predicate));
    } else if (entry.isFile() && predicate(full)) {
      results.push(full);
    }
  }
  return results;
}

export function routeFromPageFile(appDir: string, filePath: string): string {
  const rel = path.relative(appDir, path.dirname(filePath));
  if (!rel || rel === ".") return "/";
  const segments = rel
    .split(path.sep)
    .filter((seg) => !(seg.startsWith("(") && seg.endsWith(")")));
  return "/" + segments.join("/");
}

function routeMatchesPattern(pattern: string, concretePath: string): boolean {
  const clean = concretePath.split("?")[0].split("#")[0].replace(/\/+$/, "") || "/";
  if (pattern === clean) return true;
  const pParts = pattern.split("/").filter(Boolean);
  const cParts = clean.split("/").filter(Boolean);
  if (pParts.length !== cParts.length) return false;
  return pParts.every((p, idx) => (p.startsWith("[") && p.endsWith("]")) || p === cParts[idx]);
}

export function runNavAudit(rootDir = process.cwd()): NavAuditResult {
  const appDir = path.join(rootDir, "src", "app");
  const srcDir = path.join(rootDir, "src");

  const pageFiles = walkFiles(appDir, (f) => path.basename(f) === "page.tsx");
  const pages = pageFiles.map((f) => routeFromPageFile(appDir, f));

  // 1. Config entries pointing to missing pages
  const configMissingPages = NAV_ITEMS.filter(
    (item) => !pages.some((p) => routeMatchesPattern(p, item.href))
  ).map((item) => item.href);

  // 2. Collect all internal links across src/
  const sourceFiles = walkFiles(srcDir, (f) => /\.(ts|tsx)$/.test(f) && !f.includes("__tests__"));
  const staticLinkRegex = /(?:href|router\.push|router\.replace|redirect)\s*(?:=|:|\()\s*["'](\/[a-zA-Z0-9/_-]+)(?:\?[^"']*)?["']/g;
  const templateLinkRegex = /(?:href|router\.push|router\.replace|redirect)\s*(?:=|:|\(|\{|=?\s*\{)\s*`(\/[^`]+)`/g;

  const foundLinks: Array<{ file: string; href: string }> = [];

  for (const file of sourceFiles) {
    const content = fs.readFileSync(file, "utf8");
    let m: RegExpExecArray | null;
    staticLinkRegex.lastIndex = 0;
    while ((m = staticLinkRegex.exec(content)) !== null) {
      foundLinks.push({ file: path.relative(rootDir, file), href: m[1] });
    }
    templateLinkRegex.lastIndex = 0;
    while ((m = templateLinkRegex.exec(content)) !== null) {
      const normalized = m[1].split("?")[0].replace(/\$\{[^}]+\}/g, "[param]");
      foundLinks.push({ file: path.relative(rootDir, file), href: normalized });
    }
  }

  // Known non-page paths (API, static assets, redirects)
  const ignoredPrefixes = ["/api/", "/icons/", "/sw.js", "/manifest", "/offline", "/_next", "/notifications/digest"];

  const deadLinks = foundLinks.filter(({ href }) => {
    if (ignoredPrefixes.some((p) => href === p || href.startsWith(p))) return false;
    if (href.includes("[param]")) {
      return !pages.some((p) => routeMatchesPattern(p, href));
    }
    return !pages.some((p) => routeMatchesPattern(p, href));
  });

  // 3. Unreachable app pages (under (app))
  const appPageFiles = pageFiles.filter((f) => f.includes(`${path.sep}(app)${path.sep}`));
  const appPages = appPageFiles.map((f) => routeFromPageFile(appDir, f));
  const hiddenSet = new Set(HIDDEN_PAGES.map((h) => h.href));
  const navSet = new Set(NAV_ITEMS.map((n) => n.href));

  const unreachablePages = appPages.filter((route) => {
    if (navSet.has(route) || hiddenSet.has(route)) return false;
    // Check if linked anywhere in src
    return !foundLinks.some((l) => routeMatchesPattern(route, l.href));
  });

  // 4. Detail pages ([id]) without backHref or explicit back link
  const detailPageFiles = appPageFiles.filter((f) => f.includes("[id]"));
  const detailPagesWithoutBack: string[] = [];
  for (const file of detailPageFiles) {
    const content = fs.readFileSync(file, "utf8");
    const route = routeFromPageFile(appDir, file);
    const hasBackHref = content.includes("backHref");
    const hasFullscreenBack = route === "/trips/[id]/ticket" && content.includes("FullscreenTicketViewer");
    if (!hasBackHref && !hasFullscreenBack) {
      detailPagesWithoutBack.push(route);
    }
  }

  return {
    pages,
    configMissingPages,
    unreachablePages,
    detailPagesWithoutBack,
    deadLinks,
  };
}

if (require.main === module) {
  const result = runNavAudit();
  const hasErrors =
    result.configMissingPages.length > 0 ||
    result.unreachablePages.length > 0 ||
    result.detailPagesWithoutBack.length > 0 ||
    result.deadLinks.length > 0;

  console.log(`Pages discovered: ${result.pages.length}`);
  if (result.configMissingPages.length > 0) {
    console.error("Config missing pages:", result.configMissingPages);
  }
  if (result.unreachablePages.length > 0) {
    console.error("Unreachable pages:", result.unreachablePages);
  }
  if (result.detailPagesWithoutBack.length > 0) {
    console.error("Detail pages without backHref:", result.detailPagesWithoutBack);
  }
  if (result.deadLinks.length > 0) {
    console.error("Dead links:", result.deadLinks);
  }
  if (hasErrors) {
    process.exit(1);
  }
  console.log("Navigation audit passed.");
}
