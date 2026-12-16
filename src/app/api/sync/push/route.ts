import { NextRequest, NextResponse } from "next/server";
import { getCurrentUserId, UnauthorizedError } from "@/lib/auth";
import { withRequestTiming } from "@/lib/instrumentation/request-context";
import { invalidateActivityStreakCache } from "@/features/routines/lib/streaks";
import {
  handleSyncDelete,
  handleSyncUpsert,
  type ExtendedSyncTable,
  type SyncWriteAction,
} from "@/lib/sync/server-sync";

interface PushMutationItem {
  clientMutationId: string;
  table: ExtendedSyncTable;
  op: SyncWriteAction;
  recordId: string;
  payload?: Record<string, unknown>;
}

export async function POST(request: NextRequest) {
  return withRequestTiming(async () => {
    try {
      const userId = await getCurrentUserId();
      const body = (await request.json()) as { mutations?: PushMutationItem[] };
      const mutations = Array.isArray(body?.mutations) ? body.mutations.slice(0, 100) : [];

      if (mutations.length === 0) {
        return NextResponse.json({ results: [] });
      }

      let shouldInvalidateStreak = false;
      const results: Array<{
        clientMutationId: string;
        ok: boolean;
        recordId: string;
        updatedAt?: string;
        error?: string;
      }> = [];

      for (const mut of mutations) {
        try {
          if (mut.op === "delete") {
            await handleSyncDelete(mut.table, mut.recordId, userId, mut.payload);
            results.push({
              clientMutationId: mut.clientMutationId,
              ok: true,
              recordId: mut.recordId,
              updatedAt: new Date().toISOString(),
            });
          } else {
            const data = { id: mut.recordId, ...(mut.payload ?? {}) };
            const res = await handleSyncUpsert(mut.table, data, userId);
            results.push({
              clientMutationId: mut.clientMutationId,
              ok: true,
              recordId: mut.recordId,
              updatedAt: res.updatedAt,
            });
          }

          if (
            mut.table === "tasks" ||
            mut.table === "routines" ||
            mut.table === "routineCompletions"
          ) {
            shouldInvalidateStreak = true;
          }
        } catch (err) {
          if (err instanceof UnauthorizedError) {
            throw err;
          }
          results.push({
            clientMutationId: mut.clientMutationId,
            ok: false,
            recordId: mut.recordId,
            error: err instanceof Error ? err.message : "Mutation failed",
          });
        }
      }

      if (shouldInvalidateStreak) {
        invalidateActivityStreakCache(userId);
      }

      return NextResponse.json({ results });
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
      console.error("[Sync Push] Failed:", error);
      return NextResponse.json(
        { error: "Batch push failed" },
        { status: 500 }
      );
    }
  });
}
