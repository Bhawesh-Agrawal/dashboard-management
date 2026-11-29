/**
 * Local Supabase JWT verification (C1).
 * Avoids a network round-trip to Supabase Auth on every request when the
 * access token is present, unexpired, and cryptographically valid.
 *
 * Supports:
 *  - HS256 via SUPABASE_JWT_SECRET
 *  - RS256 / ES256 via JWKS cached in memory for 10 minutes
 *  - 60s in-process verified-token cache keyed by SHA-256(token)
 */

export interface VerifiedJwtResult {
  userId: string;
  exp: number;
}

interface JwksCacheEntry {
  keys: JsonWebKey[];
  fetchedAt: number;
}

const JWKS_TTL_MS = 10 * 60 * 1000; // 10 minutes
const TOKEN_CACHE_TTL_MS = 60 * 1000; // 60 seconds

let jwksCache: JwksCacheEntry | null = null;
const verifiedTokenCache = new Map<string, { userId: string; cachedAt: number; expMs: number }>();

function base64UrlToUint8Array(b64url: string): Uint8Array {
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/");
  const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
  const binary = atob(b64 + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeBase64UrlJson<T>(b64url: string): T | null {
  try {
    const bytes = base64UrlToUint8Array(b64url);
    const text = new TextDecoder().decode(bytes);
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Extracts Supabase access_token from request cookies (supports single or chunked
 * `@supabase/ssr` cookie values, including `base64-` prefixed JSON).
 */
export function extractSupabaseAccessToken(
  cookies: Array<{ name: string; value: string }>
): string | null {
  const authCookies = cookies.filter(
    (c) => c.name.startsWith("sb-") && c.name.includes("-auth-token")
  );
  if (authCookies.length === 0) return null;

  // Check for single unchunked cookie first
  const single = authCookies.find((c) => !/\.\d+$/.test(c.name));
  let rawValue = single?.value ?? "";

  if (!rawValue) {
    // Reassemble chunked cookies .0, .1, ...
    const chunks = authCookies
      .map((c) => {
        const m = c.name.match(/\.(\d+)$/);
        return m ? { idx: Number(m[1]), value: c.value } : null;
      })
      .filter((x): x is { idx: number; value: string } => x !== null)
      .sort((a, b) => a.idx - b.idx);
    rawValue = chunks.map((c) => c.value).join("");
  }

  if (!rawValue) return null;

  try {
    let decoded = rawValue;
    if (decoded.startsWith("base64-")) {
      const b64 = decoded.slice("base64-".length);
      decoded = new TextDecoder().decode(base64UrlToUint8Array(b64));
    }
    const parsed = JSON.parse(decoded) as { access_token?: string } | [string];
    if (Array.isArray(parsed) && typeof parsed[0] === "string") {
      return parsed[0];
    }
    if (parsed && typeof parsed === "object" && "access_token" in parsed && typeof parsed.access_token === "string") {
      return parsed.access_token;
    }
  } catch {
    // Raw JWT string fallback
    if (rawValue.split(".").length === 3) return rawValue;
  }

  return null;
}

async function getJwks(supabaseUrl: string): Promise<JsonWebKey[]> {
  const now = Date.now();
  if (jwksCache && now - jwksCache.fetchedAt < JWKS_TTL_MS) {
    return jwksCache.keys;
  }

  const res = await fetch(`${supabaseUrl.replace(/\/$/, "")}/auth/v1/.well-known/jwks.json`, {
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`JWKS fetch failed: ${res.status}`);
  }
  const data = (await res.json()) as { keys?: JsonWebKey[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  jwksCache = { keys, fetchedAt: now };
  return keys;
}

export function clearJwtVerificationCaches() {
  jwksCache = null;
  verifiedTokenCache.clear();
}

export async function cacheVerifiedToken(token: string, userId: string, expSeconds?: number) {
  const key = await sha256Hex(token);
  const now = Date.now();
  const expMs = expSeconds ? expSeconds * 1000 : now + TOKEN_CACHE_TTL_MS;
  verifiedTokenCache.set(key, { userId, cachedAt: now, expMs });
}

export interface VerifyJwtOptions {
  jwtSecret?: string;
  supabaseUrl?: string;
  nowSeconds?: number;
  expectedAudience?: string;
}

/**
 * Verifies a Supabase JWT locally without network calls (or via cached JWKS).
 * Returns null if the token is missing, malformed, expired, invalid, or cannot
 * be verified locally (signaling caller to fall back to `supabase.auth.getUser()`).
 */
export async function verifySupabaseJwtLocally(
  token: string | null | undefined,
  options: VerifyJwtOptions = {}
): Promise<VerifiedJwtResult | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;

  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
  const payload = decodeBase64UrlJson<{
    sub?: string;
    exp?: number;
    aud?: string | string[];
    iss?: string;
  }>(payloadB64);

  if (!header || !payload || typeof payload.sub !== "string" || !payload.sub) {
    return null;
  }

  const nowSec = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== "number" || payload.exp <= nowSec) {
    return null;
  }

  const expectedAud = options.expectedAudience ?? "authenticated";
  if (payload.aud !== undefined) {
    const audMatches = Array.isArray(payload.aud)
      ? payload.aud.includes(expectedAud)
      : payload.aud === expectedAud;
    if (!audMatches) return null;
  }

  const supabaseUrl = options.supabaseUrl ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (supabaseUrl && payload.iss) {
    const base = supabaseUrl.replace(/\/$/, "");
    if (!payload.iss.startsWith(base)) {
      return null;
    }
  }

  // Check 60s in-process verified-token cache first
  const tokenHash = await sha256Hex(token);
  const cached = verifiedTokenCache.get(tokenHash);
  if (
    cached &&
    Date.now() - cached.cachedAt < TOKEN_CACHE_TTL_MS &&
    cached.expMs > nowSec * 1000
  ) {
    return { userId: cached.userId, exp: payload.exp };
  }

  const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const signature = base64UrlToUint8Array(sigB64);

  const jwtSecret = options.jwtSecret ?? process.env.SUPABASE_JWT_SECRET;

  if (header.alg === "HS256" && jwtSecret) {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(jwtSecret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      signature.buffer as ArrayBuffer,
      signingInput
    );
    if (!valid) return null;
    verifiedTokenCache.set(tokenHash, {
      userId: payload.sub,
      cachedAt: Date.now(),
      expMs: payload.exp * 1000,
    });
    return { userId: payload.sub, exp: payload.exp };
  }

  if ((header.alg === "RS256" || header.alg === "ES256") && supabaseUrl) {
    try {
      const keys = await getJwks(supabaseUrl);
      const matchingKey =
        (header.kid
          ? keys.find((k) => (k as { kid?: string }).kid === header.kid)
          : undefined) ?? keys[0];
      if (!matchingKey) return null;

      const algParams =
        header.alg === "RS256"
          ? { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }
          : { name: "ECDSA", namedCurve: "P-256" };
      const verifyParams =
        header.alg === "RS256"
          ? { name: "RSASSA-PKCS1-v1_5" }
          : { name: "ECDSA", hash: "SHA-256" };

      const cryptoKey = await crypto.subtle.importKey(
        "jwk",
        matchingKey,
        algParams,
        false,
        ["verify"]
      );
      const valid = await crypto.subtle.verify(
        verifyParams,
        cryptoKey,
        signature.buffer as ArrayBuffer,
        signingInput
      );
      if (!valid) return null;
      verifiedTokenCache.set(tokenHash, {
        userId: payload.sub,
        cachedAt: Date.now(),
        expMs: payload.exp * 1000,
      });
      return { userId: payload.sub, exp: payload.exp };
    } catch {
      return null;
    }
  }

  return null;
}
