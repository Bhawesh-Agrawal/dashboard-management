import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";

const mockGetUser = vi.fn();

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(() => ({
    auth: {
      getUser: mockGetUser,
      getSession: vi.fn(),
    },
  })),
}));

describe("Proxy Partner invite & auth routing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("allows unauthenticated access to /partner/join and /api/partner/join-signup", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: null },
      error: null,
    });

    const joinPageReq = new NextRequest("http://localhost:3000/partner/join?code=ABCD-1234");
    const joinPageRes = await proxy(joinPageReq);
    expect(joinPageRes.status).toBe(200);

    const joinApiReq = new NextRequest("http://localhost:3000/api/partner/join-signup", {
      method: "POST",
    });
    const joinApiRes = await proxy(joinApiReq);
    expect(joinApiRes.status).toBe(200);
  });

  it("keeps authenticated users on /today from /login without forcing /p", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-1" } },
      error: null,
    });

    const req = new NextRequest("http://localhost:3000/login");
    const res = await proxy(req);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/today");
  });
});
