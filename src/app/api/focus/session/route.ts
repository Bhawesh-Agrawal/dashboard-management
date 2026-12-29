import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  cancelFocusSessionAction,
  completeFocusSessionAction,
  pauseFocusSessionAction,
  resumeFocusSessionAction,
  startFocusSessionAction,
} from "@/features/focus/lib/actions";

export const dynamic = "force-dynamic";

const FocusSessionMutationSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("start"),
    mode: z.enum(["pomodoro", "stopwatch"]),
    targetType: z.enum(["course", "assessment", "task", "dsa", "project", "general"]),
    title: z.string().trim().min(1).max(160).optional(),
    courseId: z.string().min(1).nullable().optional(),
    taskId: z.string().min(1).nullable().optional(),
    assessmentId: z.string().min(1).nullable().optional(),
    projectId: z.string().min(1).nullable().optional(),
    dsaTopicId: z.string().min(1).nullable().optional(),
    dsaProblemId: z.string().min(1).nullable().optional(),
    plannedMinutes: z.number().int().min(1).max(240).nullable().optional(),
    pomodoroWorkMin: z.number().int().min(5).max(120).nullable().optional(),
    pomodoroBreakMin: z.number().int().min(1).max(60).nullable().optional(),
    clientRequestId: z.string().min(1).max(100).optional(),
    replaceActive: z.boolean().optional(),
    replaceMode: z.enum(["complete", "cancel"]).optional(),
  }),
  z.object({
    action: z.literal("pause"),
    id: z.string().min(1),
    pausedAtMs: z.number().optional(),
    pausedSeconds: z.number().optional(),
    completedCycles: z.number().int().min(0).optional(),
  }),
  z.object({
    action: z.literal("resume"),
    id: z.string().min(1),
    pausedSeconds: z.number(),
  }),
  z.object({
    action: z.literal("complete"),
    id: z.string().min(1),
    durationSeconds: z.number().int().min(0).max(86400),
    completedCycles: z.number().int().min(0).max(100).optional(),
    focusRating: z.number().int().min(1).max(5).nullable().optional(),
    notes: z.string().max(2000).nullable().optional(),
  }),
  z.object({
    action: z.literal("cancel"),
    id: z.string().min(1),
    durationSeconds: z.number().optional(),
  }),
]);

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = FocusSessionMutationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "Invalid focus session payload" },
      { status: 400 }
    );
  }

  const data = parsed.data;
  switch (data.action) {
    case "start": {
      const { action: _action, ...payload } = data;
      const res = await startFocusSessionAction(payload);
      return NextResponse.json(res, { status: res.ok ? 200 : 400 });
    }
    case "pause": {
      const { action: _action, ...payload } = data;
      const res = await pauseFocusSessionAction(payload);
      return NextResponse.json(res, { status: res.ok ? 200 : 400 });
    }
    case "resume": {
      const { action: _action, ...payload } = data;
      const res = await resumeFocusSessionAction(payload);
      return NextResponse.json(res, { status: res.ok ? 200 : 400 });
    }
    case "complete": {
      const { action: _action, ...payload } = data;
      const res = await completeFocusSessionAction(payload);
      return NextResponse.json(res, { status: res.ok ? 200 : 400 });
    }
    case "cancel": {
      const { action: _action, ...payload } = data;
      const res = await cancelFocusSessionAction(payload);
      return NextResponse.json(res, { status: res.ok ? 200 : 400 });
    }
  }
}
