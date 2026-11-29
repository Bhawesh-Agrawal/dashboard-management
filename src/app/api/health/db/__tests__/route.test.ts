import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock prisma and auth
vi.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRaw: vi.fn().mockResolvedValue([{ "?column?": 1 }]),
  },
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUserId: vi.fn().mockResolvedValue("user-1"),
  UnauthorizedError: class extends Error { name = "UnauthorizedError"; },
}));

import { GET } from "../route";
import { getCurrentUserId } from "@/lib/auth";

describe("GET /api/health/db", () => {
  it("returns rtt array, region and dbHost for authenticated user", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json() as { rtt: number[]; region: string; dbHost: string };
    expect(Array.isArray(body.rtt)).toBe(true);
    expect(body.rtt).toHaveLength(3);
    expect(typeof body.region).toBe("string");
    expect(typeof body.dbHost).toBe("string");
  });

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getCurrentUserId).mockRejectedValueOnce(new Error("Unauthorized"));
    const res = await GET();
    expect(res.status).toBe(401);
  });

  it("never exposes DATABASE_URL credentials in dbHost", async () => {
    process.env.DATABASE_URL = "postgresql://user:password@db.host.supabase.co:5432/postgres";
    const res = await GET();
    const body = await res.json() as { dbHost: string };
    expect(body.dbHost).not.toContain("user:password");
    expect(body.dbHost).not.toContain("password");
    expect(body.dbHost).toBe("db.host.supabase.co");
    delete process.env.DATABASE_URL;
  });
});
