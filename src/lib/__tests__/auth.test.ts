import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { getCurrentUserId, UnauthorizedError } from "@/lib/auth";
import { createClient } from "@/features/auth/lib/supabase-server";
import { signProxyUserId, verifyProxyUserSignature } from "@/lib/proxy-sig";
import { proxy } from "@/proxy";

const mockHeadersGet = vi.fn();
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => ({
    get: mockHeadersGet,
  })),
}));

vi.mock("@/features/auth/lib/supabase-server", () => ({
  createClient: vi.fn(),
}));

describe("Auth Helper (getCurrentUserId) & Proxy HMAC (C2)", () => {
  const originalSecret = process.env.PROXY_SIGNING_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    mockHeadersGet.mockReturnValue(null);
    process.env.PROXY_SIGNING_SECRET = "test-proxy-signing-secret-32chars!";
  });

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.PROXY_SIGNING_SECRET;
    } else {
      process.env.PROXY_SIGNING_SECRET = originalSecret;
    }
  });

  it("fast-paths directly from HMAC-verified x-user-id + x-proxy-sig without calling Supabase", async () => {
    const sig = await signProxyUserId(
      "fast-path-user-999",
      process.env.PROXY_SIGNING_SECRET!
    );
    mockHeadersGet.mockImplementation((name: string) => {
      if (name === "x-user-id") return "fast-path-user-999";
      if (name === "x-proxy-sig") return sig;
      return null;
    });

    const userId = await getCurrentUserId();
    expect(userId).toBe("fast-path-user-999");
    expect(createClient).not.toHaveBeenCalled();
  });

  it("rejects forged x-user-id without valid x-proxy-sig and falls back to Supabase", async () => {
    mockHeadersGet.mockImplementation((name: string) => {
      if (name === "x-user-id") return "forged-admin";
      if (name === "x-proxy-sig") return `${Date.now()}.deadbeef`;
      return null;
    });
    (createClient as any).mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: null },
          error: new Error("No session"),
        }),
      },
    });

    await expect(getCurrentUserId()).rejects.toThrow(UnauthorizedError);
    expect(createClient).toHaveBeenCalled();
  });

  it("rejects expired x-proxy-sig", async () => {
    const expiredTs = Date.now() - 120_000;
    const expiredSig = await signProxyUserId(
      "user-1",
      process.env.PROXY_SIGNING_SECRET!,
      expiredTs
    );
    const valid = await verifyProxyUserSignature(
      "user-1",
      expiredSig,
      process.env.PROXY_SIGNING_SECRET!
    );
    expect(valid).toBe(false);
  });

  it("fails closed when PROXY_SIGNING_SECRET is missing in production", async () => {
    const sig = await signProxyUserId("user-1", "some-secret");
    const valid = await verifyProxyUserSignature(
      "user-1",
      sig,
      undefined,
      Date.now(),
      true
    );
    expect(valid).toBe(false);
  });

  it("strips forged x-user-id and x-proxy-sig on incoming requests in proxy()", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "anon-key";
    const req = new NextRequest("http://localhost:3000/api/tasks", {
      headers: {
        "x-user-id": "spoofed-user",
        "x-proxy-sig": "123.spoofed",
      },
    });
    // Without session cookies, proxy should reject with 401 (never trusting spoofed header)
    const res = await proxy(req);
    expect(res.status).toBe(401);
  });

  it("throws UnauthorizedError when no active session exists", async () => {
    (createClient as any).mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: null },
          error: new Error("No session"),
        }),
      },
    });

    await expect(getCurrentUserId()).rejects.toThrow(UnauthorizedError);
  });

  it("throws UnauthorizedError when user object has no id", async () => {
    (createClient as any).mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: {} },
          error: null,
        }),
      },
    });

    await expect(getCurrentUserId()).rejects.toThrow(UnauthorizedError);
  });

  it("returns user ID when authenticated session exists", async () => {
    (createClient as any).mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "user-abc-123" } },
          error: null,
        }),
      },
    });

    const userId = await getCurrentUserId();
    expect(userId).toBe("user-abc-123");
  });

  it("does not leak session across distinct requests", async () => {
    (createClient as any).mockResolvedValueOnce({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "user-A" } },
          error: null,
        }),
      },
    });
    const userA = await getCurrentUserId();
    expect(userA).toBe("user-A");

    (createClient as any).mockResolvedValueOnce({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "user-B" } },
          error: null,
        }),
      },
    });
    const userB = await getCurrentUserId();
    expect(userB).toBe("user-B");
    expect(userB).not.toBe(userA);
  });
});
