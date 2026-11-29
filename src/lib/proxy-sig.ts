/**
 * HMAC-SHA256 signing and verification for trusted proxy -> app x-user-id propagation (C2).
 * Format: "<timestampMs>.<hexSignature>" where signature = HMAC-SHA256(secret, `${userId}:${timestampMs}`).
 */

const SIGNATURE_TTL_MS = 60_000; // 60 seconds

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function computeHmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(message)
  );
  return toHex(new Uint8Array(sig));
}

export async function signProxyUserId(
  userId: string,
  secret: string,
  nowMs = Date.now()
): Promise<string> {
  const sig = await computeHmacHex(secret, `${userId}:${nowMs}`);
  return `${nowMs}.${sig}`;
}

export async function verifyProxyUserSignature(
  userId: string,
  sigHeader: string | null | undefined,
  secret: string | undefined,
  nowMs = Date.now(),
  isProd = process.env.NODE_ENV === "production"
): Promise<boolean> {
  if (!secret) {
    // Fail closed in production; in dev/test without secret, reject forged/missing sig
    if (isProd) return false;
    return false;
  }
  if (!userId || !sigHeader) return false;
  const dotIdx = sigHeader.indexOf(".");
  if (dotIdx <= 0) return false;
  const tsStr = sigHeader.slice(0, dotIdx);
  const providedHex = sigHeader.slice(dotIdx + 1);
  const ts = Number(tsStr);
  if (!Number.isFinite(ts)) return false;
  if (Math.abs(nowMs - ts) > SIGNATURE_TTL_MS) return false;

  const expectedHex = await computeHmacHex(secret, `${userId}:${tsStr}`);
  return timingSafeEqualHex(providedHex, expectedHex);
}
