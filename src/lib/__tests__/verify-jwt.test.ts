import { describe, it, expect, beforeEach } from "vitest";
import {
  verifySupabaseJwtLocally,
  extractSupabaseAccessToken,
  clearJwtVerificationCaches,
  cacheVerifiedToken,
} from "../auth-jwt";

function toBase64Url(input: string | Uint8Array): string {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function signHs256Jwt(
  payload: Record<string, unknown>,
  secret: string
): Promise<string> {
  const headerB64 = toBase64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payloadB64 = toBase64Url(JSON.stringify(payload));
  const data = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, data));
  return `${headerB64}.${payloadB64}.${toBase64Url(sig)}`;
}

describe("verifySupabaseJwtLocally (C1)", () => {
  const secret = "super-secret-jwt-key-for-testing-only-32bytes";
  const nowSec = 1_800_000_000;

  beforeEach(() => {
    clearJwtVerificationCaches();
  });

  it("verifies a valid HS256 JWT without network calls", async () => {
    const token = await signHs256Jwt(
      {
        sub: "user-123",
        aud: "authenticated",
        iss: "https://example.supabase.co/auth/v1",
        exp: nowSec + 3600,
      },
      secret
    );
    const res = await verifySupabaseJwtLocally(token, {
      jwtSecret: secret,
      supabaseUrl: "https://example.supabase.co",
      nowSeconds: nowSec,
    });
    expect(res).toEqual({ userId: "user-123", exp: nowSec + 3600 });
  });

  it("rejects an expired JWT (triggers refresh path)", async () => {
    const token = await signHs256Jwt(
      { sub: "user-123", aud: "authenticated", exp: nowSec - 10 },
      secret
    );
    const res = await verifySupabaseJwtLocally(token, {
      jwtSecret: secret,
      nowSeconds: nowSec,
    });
    expect(res).toBeNull();
  });

  it("rejects wrong audience", async () => {
    const token = await signHs256Jwt(
      { sub: "user-123", aud: "anon", exp: nowSec + 3600 },
      secret
    );
    const res = await verifySupabaseJwtLocally(token, {
      jwtSecret: secret,
      nowSeconds: nowSec,
    });
    expect(res).toBeNull();
  });

  it("rejects tampered signature", async () => {
    const token = await signHs256Jwt(
      { sub: "user-123", aud: "authenticated", exp: nowSec + 3600 },
      secret
    );
    const [h, p, s] = token.split(".");
    const tampered = `${h}.${p}.${s.slice(0, -2)}AA`;
    const res = await verifySupabaseJwtLocally(tampered, {
      jwtSecret: secret,
      nowSeconds: nowSec,
    });
    expect(res).toBeNull();
  });

  it("returns null for missing token", async () => {
    expect(await verifySupabaseJwtLocally(null)).toBeNull();
    expect(await verifySupabaseJwtLocally(undefined)).toBeNull();
    expect(await verifySupabaseJwtLocally("")).toBeNull();
  });

  it("supports 60s verified-token cache fallback when secret is absent", async () => {
    const token = await signHs256Jwt(
      { sub: "user-cached", aud: "authenticated", exp: nowSec + 3600 },
      secret
    );
    // Without secret, returns null
    expect(
      await verifySupabaseJwtLocally(token, { nowSeconds: nowSec })
    ).toBeNull();

    // After fallback verification caches the token:
    await cacheVerifiedToken(token, "user-cached", nowSec + 3600);
    const res = await verifySupabaseJwtLocally(token, { nowSeconds: nowSec });
    expect(res).toEqual({ userId: "user-cached", exp: nowSec + 3600 });
  });

  it("extracts access_token from chunked base64 cookies", () => {
    const payload = JSON.stringify({ access_token: "a.b.c" });
    const full = "base64-" + toBase64Url(payload);
    const mid = Math.floor(full.length / 2);
    const token = extractSupabaseAccessToken([
      { name: "sb-proj-auth-token.0", value: full.slice(0, mid) },
      { name: "sb-proj-auth-token.1", value: full.slice(mid) },
    ]);
    expect(token).toBe("a.b.c");
  });
});
