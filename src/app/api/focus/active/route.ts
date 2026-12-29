import { NextResponse } from "next/server";
import { getCurrentUserId, isUnauthorizedError } from "@/lib/auth";
import { getActiveFocusSession } from "@/features/focus/lib/queries";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const userId = await getCurrentUserId();
    const activeSession = await getActiveFocusSession(userId);
    return NextResponse.json({ ok: true, activeSession });
  } catch (err) {
    if (isUnauthorizedError(err)) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }
    return NextResponse.json(
      { ok: false, error: "Failed to load active focus session" },
      { status: 500 }
    );
  }
}
