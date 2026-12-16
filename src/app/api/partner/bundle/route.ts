import { NextRequest, NextResponse } from "next/server";
import { isUnauthorizedError } from "@/lib/auth";
import { jsonWithEtag } from "@/lib/http-etag";
import { withRequestTiming } from "@/lib/instrumentation/request-context";
import { getActiveActor } from "@/features/partner/lib/actor";
import { getPartnerBundle } from "@/features/partner/lib/queries";

export async function GET(request: NextRequest) {
  return withRequestTiming(async () => {
    try {
      const actor = await getActiveActor();
      const bundle = await getPartnerBundle(actor);
      return jsonWithEtag(request, bundle);
    } catch (error) {
      if (isUnauthorizedError(error)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
      console.error("[Partner Bundle] Failed:", error);
      return NextResponse.json(
        { error: "Failed to load partner workspace" },
        { status: 500 }
      );
    }
  });
}
