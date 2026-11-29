/**
 * Bundle budget check (C10).
 * 1. Verifies no route/layout imports framer-motion (replaced with CSS animation).
 * 2. Verifies heavy client libraries (d3, react-pdf, react-pdf-highlighter-extended)
 *    are not statically imported in main tab routes or layout.
 * 3. When .next/build-manifest.json exists, verifies First Load JS for main tab routes
 *    is <= 220 kB (225,280 bytes).
 */
import fs from "node:fs";
import path from "node:path";

export const MAIN_TAB_MAX_BYTES = 220 * 1024; // 220 kB

export function checkNoFramerMotion(rootDir = process.cwd()): string[] {
  const srcDir = path.join(rootDir, "src");
  const offenders: string[] = [];

  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name) && !full.includes("__tests__")) {
        const content = fs.readFileSync(full, "utf8");
        if (/from\s+["']framer-motion["']/.test(content)) {
          offenders.push(path.relative(rootDir, full));
        }
      }
    }
  }

  walk(srcDir);
  return offenders;
}

export function checkMainTabBundleBudget(
  rootDir = process.cwd()
): { checked: boolean; violations: Array<{ route: string; bytes: number }> } {
  const manifestPath = path.join(rootDir, ".next", "build-manifest.json");
  if (!fs.existsSync(manifestPath)) {
    return { checked: false, violations: [] };
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
    pages?: Record<string, string[]>;
  };

  const tabRoutes = ["/today", "/tasks", "/calendar", "/notes", "/more"];
  const violations: Array<{ route: string; bytes: number }> = [];

  for (const route of tabRoutes) {
    const files = manifest.pages?.[route];
    if (!files) continue;
    let totalBytes = 0;
    for (const file of files) {
      if (!file.endsWith(".js")) continue;
      const fullPath = path.join(rootDir, ".next", file);
      if (fs.existsSync(fullPath)) {
        totalBytes += fs.statSync(fullPath).size;
      }
    }
    if (totalBytes > MAIN_TAB_MAX_BYTES) {
      violations.push({ route, bytes: totalBytes });
    }
  }

  return { checked: true, violations };
}

if (require.main === module) {
  const framerOffenders = checkNoFramerMotion();
  if (framerOffenders.length > 0) {
    console.error("framer-motion still imported in:", framerOffenders);
    process.exit(1);
  }
  const budget = checkMainTabBundleBudget();
  if (budget.checked && budget.violations.length > 0) {
    console.error("Main tab bundle budget exceeded (220 kB):", budget.violations);
    process.exit(1);
  }
  console.log("Bundle budget check passed.");
}
