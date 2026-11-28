import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import { getUserTimezone } from "@/lib/timezone-server";
import { extractPdfText } from "@/features/tickets/lib/pdf-text";
import { redactTicketText } from "@/features/tickets/lib/redact";
import { extractTicketFromText } from "@/features/tickets/lib/extract";
import { detectTripConflicts } from "@/features/tickets/lib/conflicts";
import { AIError } from "@/lib/ai/openrouter";

const ParseBodySchema = z.object({
  fileId: z.string().min(1),
});

export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  try {
    const userId = await getCurrentUserId();
    const json = await req.json().catch(() => null);
    const parsedBody = ParseBodySchema.safeParse(json);
    if (!parsedBody.success) {
      return NextResponse.json({ error: "invalid_request" }, { status: 400 });
    }

    const pref = await prisma.userDashboardPreference.findUnique({
      where: { userId },
      select: {
        ticketAiEnabled: true,
        ticketAiConsentAt: true,
        airportBufferMinutes: true,
        travelToAirportMinutes: true,
      },
    });

    if (!pref?.ticketAiEnabled || !pref?.ticketAiConsentAt) {
      return NextResponse.json({ error: "ai_consent_required" }, { status: 403 });
    }

    const file = await prisma.tripFile.findFirst({
      where: { id: parsedBody.data.fileId, userId },
      select: {
        id: true,
        mime: true,
        size: true,
        bytes: true,
        fileName: true,
      },
    });

    if (!file) {
      return NextResponse.json({ error: "file_not_found" }, { status: 404 });
    }

    if (file.mime !== "application/pdf") {
      return NextResponse.json({
        mode: "manual",
        reason: "image_attachment",
        fileId: file.id,
        fileName: file.fileName,
      });
    }

    const pdfResult = await extractPdfText(new Uint8Array(file.bytes));
    if (!pdfResult.ok) {
      return NextResponse.json({
        mode: "manual",
        reason: pdfResult.reason,
        fileId: file.id,
        fileName: file.fileName,
      });
    }

    const { redactedText, counts } = redactTicketText(pdfResult.text);
    const redactionCount =
      counts.emails + counts.urls + counts.cards + counts.phones + counts.longNumbers;
    const userTimezone = await getUserTimezone();
    const extraction = await extractTicketFromText(redactedText, { userTimezone });

    const conflicts = await detectTripConflicts(userId, extraction.segments, {
      userTimezone,
      airportBufferMinutes: pref.airportBufferMinutes,
      travelToAirportMinutes: pref.travelToAirportMinutes,
    });

    console.info("[tickets/parse] completed", {
      pages: pdfResult.pageCount,
      redactions: redactionCount,
      segments: extraction.segments.length,
      confidence: extraction.confidence,
      promptTokens: extraction.usage.promptTokens,
      completionTokens: extraction.usage.completionTokens,
      durationMs: Date.now() - startedAt,
    });

    return NextResponse.json({
      mode: "parsed",
      fileId: file.id,
      fileName: file.fileName,
      extraction,
      conflicts,
    });
  } catch (error) {
    if (error instanceof AIError) {
      console.warn("[tickets/parse] ai_error", {
        code: error.code,
        durationMs: Date.now() - startedAt,
      });
      return NextResponse.json(
        { error: "ai_unavailable", code: error.code },
        { status: error.code === "rate_limited" ? 429 : 502 }
      );
    }
    console.error("[tickets/parse] failed", {
      durationMs: Date.now() - startedAt,
    });
    return NextResponse.json({ error: "parse_failed" }, { status: 500 });
  }
}
