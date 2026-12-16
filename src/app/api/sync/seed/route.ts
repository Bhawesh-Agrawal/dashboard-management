import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUserId, isUnauthorizedError } from "@/lib/auth";
import { jsonWithEtag } from "@/lib/http-etag";
import { withRequestTiming } from "@/lib/instrumentation/request-context";
import { fetchSyncPayload } from "@/lib/sync/server-sync";

export async function GET(request: NextRequest) {
  return withRequestTiming(async () => {
    try {
      const userId = await getCurrentUserId();
      const sinceParam = request.nextUrl.searchParams.get("since");
      const sinceDate = sinceParam ? new Date(sinceParam) : null;

      const payload = await fetchSyncPayload(userId, sinceDate);
      return jsonWithEtag(request, payload);
    } catch (error) {
      if (isUnauthorizedError(error)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
      console.error("[Sync Seed] Failed:", error);
      return NextResponse.json(
        {
          error: "Failed to fetch seed data",
          ...(process.env.NODE_ENV !== "production" && error instanceof Error
            ? { detail: error.message }
            : {}),
        },
        { status: 500 }
      );
    }
  });
}
