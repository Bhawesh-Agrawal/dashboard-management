import { describe, it, expect } from "vitest";
import { checkNoFramerMotion, checkMainTabBundleBudget } from "../../../scripts/bundle-budget";

describe("Bundle budget (C10)", () => {
  it("does not import framer-motion anywhere in src/", () => {
    expect(checkNoFramerMotion(process.cwd())).toEqual([]);
  });

  it("main tab routes stay under 220 kB First Load JS when built", () => {
    const res = checkMainTabBundleBudget(process.cwd());
    expect(res.violations).toEqual([]);
  });
});
