import { NextRequest, NextResponse } from "next/server";
import { getCurrentUserId, UnauthorizedError } from "@/lib/auth";
import { invalidateActivityStreakCache } from "@/features/routines/lib/streaks";
import {
  handleSyncDelete,
  handleSyncUpsert,
  type ExtendedSyncTable,
  type SyncWriteAction,
} from "@/lib/sync/server-sync";

interface WriteRequest {
  table: ExtendedSyncTable;
  action: SyncWriteAction;
  data: Record<string, unknown>;
}

export async function POST(request: NextRequest) {
  try {
    const userId = await getCurrentUserId();
    const body: WriteRequest = await request.json();
    const { table, action, data } = body;

    if (!table || !action || !data) {
      return NextResponse.json(
        { error: "Missing required fields: table, action, data" },
        { status: 400 }
      );
    }

    let result: { updatedAt?: string };

    if (action === "delete") {
      await handleSyncDelete(table, data.id as string, userId, data);
      result = { updatedAt: new Date().toISOString() };
    } else {
      result = await handleSyncUpsert(table, data, userId);
    }

    if (table === "tasks" || table === "routines" || table === "routineCompletions") {
      invalidateActivityStreakCache(userId);
    }

    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    console.error("[Sync Write] Failed:", error);
    return NextResponse.json(
      { error: "Write failed" },
      { status: 500 }
    );
  }
}
