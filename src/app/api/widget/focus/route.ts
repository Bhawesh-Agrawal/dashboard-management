import { NextResponse } from "next/server";
import { requireWidgetAuth } from "@/features/widget/lib/middleware";
import {
  applyWidgetFocusMutation,
  getWidgetFocusPayload,
  resolveWidgetUserId,
} from "@/features/focus/lib/widget-sync";

export async function GET(request: Request) {
  const auth = await requireWidgetAuth(request);
  if (!auth.ok) return auth.response;

  const userId = await resolveWidgetUserId(auth.userId);
  if (!userId) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  const payload = await getWidgetFocusPayload(userId);
  return NextResponse.json(payload);
}

export async function POST(request: Request) {
  const auth = await requireWidgetAuth(request);
  if (!auth.ok) return auth.response;

  const userId = await resolveWidgetUserId(auth.userId);
  if (!userId) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const res = await applyWidgetFocusMutation(userId, body);
  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.status });
  }

  return NextResponse.json(res.payload);
}
