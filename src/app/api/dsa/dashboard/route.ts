import { NextResponse } from "next/server";
import { getCurrentUserId, isUnauthorizedError } from "@/lib/auth";
import { getDsaDashboardData } from "@/features/dsa/lib/dashboard";
import { getDsaWeeklyTopicTrend } from "@/features/dsa/lib/analytics";
import { withRequestTiming } from "@/lib/instrumentation/request-context";

export async function GET() {
  return withRequestTiming(async () => {
    try {
      const userId = await getCurrentUserId();
      const [data, weeklyTrend] = await Promise.all([
        getDsaDashboardData(userId),
        getDsaWeeklyTopicTrend(userId),
      ]);
      return NextResponse.json({ data, weeklyTrend });
    } catch (error) {
      if (isUnauthorizedError(error)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
      console.error("[API DSA Dashboard] Failed:", error);
      return NextResponse.json(
        { error: "Failed to load DSA dashboard" },
        { status: 500 }
      );
    }
  });
}
