/**
 * 5-minute per-conversation/user snapshot cache for assistant preflight (C12).
 */
import { buildStateSnapshot } from "./runner";

type AssistantStateSnapshot = Awaited<ReturnType<typeof buildStateSnapshot>>;

const SNAPSHOT_TTL_MS = 5 * 60 * 1000;
const snapshotCache = new Map<
  string,
  { data: AssistantStateSnapshot; cachedAt: number }
>();

export function clearSnapshotCache() {
  snapshotCache.clear();
}

export async function getCachedStateSnapshot(
  userId: string,
  conversationId?: string,
  focusNoteId?: string
): Promise<AssistantStateSnapshot> {
  const key = `${userId}:${conversationId ?? "new"}:${focusNoteId ?? ""}`;
  const now = Date.now();
  const cached = snapshotCache.get(key);
  if (cached && now - cached.cachedAt < SNAPSHOT_TTL_MS) {
    return cached.data;
  }

  const data = await buildStateSnapshot(userId, focusNoteId);
  snapshotCache.set(key, { data, cachedAt: now });
  return data;
}
