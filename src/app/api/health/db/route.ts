import { NextResponse } from "next/server";
import { getCurrentUserId } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const revalidate = 0;

/**
 * GET /api/health/db
 * Authenticated. Runs SELECT 1 three times and returns round-trip times in ms.
 * Returns server region and DB host (host only, never credentials).
 * Purpose: prove the Cloud Run → database round-trip latency.
 */
export async function GET() {
  try {
    await getCurrentUserId();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Parse DB host only — never expose credentials or full connection string
  let dbHost = "unknown";
  try {
    const url = process.env.DATABASE_URL ?? "";
    const match = url.match(/@([^/:?]+)/);
    if (match?.[1]) dbHost = match[1];
  } catch {
    // Ignore parse errors
  }

  const region = process.env.REGION ?? "unknown";
  const rtt: number[] = [];

  for (let i = 0; i < 3; i++) {
    const t0 = Date.now();
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch {
      rtt.push(-1);
      continue;
    }
    rtt.push(Date.now() - t0);
  }

  return NextResponse.json({ rtt, region, dbHost }, { status: 200 });
}
