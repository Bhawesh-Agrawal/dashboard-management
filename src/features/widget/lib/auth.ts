import { prisma } from "@/lib/prisma";
import crypto from "crypto";

const ALGORITHM = "sha256";
const TOKEN_CACHE_TTL_MS = 30_000;
const LAST_USED_THROTTLE_MS = 5 * 60_000;

interface CachedWidgetToken {
  id: string;
  userId: string | null;
  lastUsedAtMs: number;
  cachedAtMs: number;
}

const verifiedTokenCache = new Map<string, CachedWidgetToken>();

function invalidateTokenCache(userId?: string) {
  if (!userId) {
    verifiedTokenCache.clear();
    return;
  }
  for (const [key, entry] of verifiedTokenCache.entries()) {
    if (entry.userId === userId || entry.userId === null) {
      verifiedTokenCache.delete(key);
    }
  }
}

function hashToken(token: string): string {
  return crypto.createHash(ALGORITHM).update(token).digest("hex");
}

export function generateRawToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

export async function generateWidgetToken(userId?: string): Promise<{ token: string }> {
  const rawToken = generateRawToken();
  const tokenHash = hashToken(rawToken);

  await prisma.widgetToken.updateMany({
    where: { revokedAt: null, ...(userId ? { userId } : {}) },
    data: { revokedAt: new Date() },
  });

  await prisma.widgetToken.create({
    data: { tokenHash, userId },
  });

  invalidateTokenCache(userId);
  return { token: rawToken };
}

function touchLastUsedAsync(id: string, cached?: CachedWidgetToken) {
  const nowMs = Date.now();
  if (cached && nowMs - cached.lastUsedAtMs < LAST_USED_THROTTLE_MS) {
    return;
  }
  if (cached) {
    cached.lastUsedAtMs = nowMs;
  }
  void prisma.widgetToken
    .update({
      where: { id },
      data: { lastUsedAt: new Date(nowMs) },
    })
    .catch(() => {});
}

export async function verifyWidgetToken(
  token: string
): Promise<{ ok: boolean; error?: string; userId?: string | null }> {
  const tokenHash = hashToken(token);
  const nowMs = Date.now();
  const cached = verifiedTokenCache.get(tokenHash);
  if (cached && nowMs - cached.cachedAtMs < TOKEN_CACHE_TTL_MS) {
    touchLastUsedAsync(cached.id, cached);
    return { ok: true, userId: cached.userId };
  }

  const record = await prisma.widgetToken.findFirst({
    where: { tokenHash },
    select: {
      id: true,
      userId: true,
      revokedAt: true,
      lastUsedAt: true,
    },
  });

  if (!record) {
    verifiedTokenCache.delete(tokenHash);
    return { ok: false, error: "Invalid token" };
  }

  if (record.revokedAt) {
    verifiedTokenCache.delete(tokenHash);
    return { ok: false, error: "Token has been revoked" };
  }

  const lastUsedAtMs = record.lastUsedAt ? record.lastUsedAt.getTime() : 0;
  const entry: CachedWidgetToken = {
    id: record.id,
    userId: record.userId,
    lastUsedAtMs,
    cachedAtMs: nowMs,
  };
  verifiedTokenCache.set(tokenHash, entry);
  touchLastUsedAsync(record.id, entry);

  return { ok: true, userId: record.userId };
}

export async function getActiveWidgetTokenInfo(userId?: string): Promise<{
  exists: boolean;
  lastUsedAt: Date | null;
}> {
  const record = await prisma.widgetToken.findFirst({
    where: { revokedAt: null, ...(userId ? { userId } : {}) },
    orderBy: { createdAt: "desc" },
    select: { lastUsedAt: true },
  });

  return {
    exists: !!record,
    lastUsedAt: record?.lastUsedAt ?? null,
  };
}

export async function revokeWidgetToken(userId?: string): Promise<{ success: boolean }> {
  const result = await prisma.widgetToken.updateMany({
    where: { revokedAt: null, ...(userId ? { userId } : {}) },
    data: { revokedAt: new Date() },
  });
  invalidateTokenCache(userId);
  return { success: result.count > 0 };
}
