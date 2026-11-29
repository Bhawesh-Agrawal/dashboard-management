import { describe, it, expect } from "vitest";
import { runNavAudit } from "../../../scripts/nav-audit";

describe("Navigation audit (B5)", () => {
  const result = runNavAudit(process.cwd());

  it("all NAV_ITEMS point to existing pages", () => {
    expect(result.configMissingPages).toEqual([]);
  });

  it("no unreachable app pages outside HIDDEN_PAGES", () => {
    expect(result.unreachablePages).toEqual([]);
  });

  it("all detail pages ([id]) have an explicit backHref or back link", () => {
    expect(result.detailPagesWithoutBack).toEqual([]);
  });

  it("no dead internal static links", () => {
    expect(result.deadLinks).toEqual([]);
  });
});
