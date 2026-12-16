import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isUnauthorizedError } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getActiveActor } from "@/features/partner/lib/actor";

const PartnershipPostSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create_invite") }),
  z.object({
    action: z.literal("accept_invite"),
    code: z.string().trim().min(4).max(32),
  }),
]);

function generateInviteCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(8);
  let out = "";
  for (let i = 0; i < 8; i++) {
    if (i === 4) out += "-";
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

export async function GET() {
  try {
    const actor = await getActiveActor();
    return NextResponse.json({
      partnerConnected: actor.partnerConnected,
      inviteCode: actor.activePartnership?.inviteCode ?? actor.pendingInvite?.inviteCode ?? null,
    });
  } catch (error) {
    if (isUnauthorizedError(error)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    return NextResponse.json({ error: "Failed to load partnership" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await getActiveActor();
    const raw = await request.json();
    const parsed = PartnershipPostSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid partnership payload" }, { status: 400 });
    }

    if (parsed.data.action === "create_invite") {
      if (actor.activePartnership) {
        return NextResponse.json(
          { error: "Already connected with a partner" },
          { status: 409 }
        );
      }

      if (actor.pendingInvite) {
        return NextResponse.json({
          inviteCode: actor.pendingInvite.inviteCode,
          joinPath: `/partner/join?code=${encodeURIComponent(actor.pendingInvite.inviteCode)}`,
        });
      }

      const code = generateInviteCode();
      const created = await prisma.partnership.create({
        data: {
          requesterUserId: actor.userId,
          inviteCode: code,
          status: "pending",
        },
      });

      return NextResponse.json({
        inviteCode: created.inviteCode,
        joinPath: `/partner/join?code=${encodeURIComponent(created.inviteCode)}`,
      });
    }

    // accept_invite
    const normalizedCode = parsed.data.code.toUpperCase();
    const invite = await prisma.partnership.findUnique({
      where: { inviteCode: normalizedCode },
    });

    if (!invite || invite.status !== "pending") {
      return NextResponse.json(
        { error: "Invite code is invalid or already used" },
        { status: 404 }
      );
    }

    if (invite.requesterUserId === actor.userId) {
      return NextResponse.json(
        { error: "You cannot accept your own invite code on the same account" },
        { status: 400 }
      );
    }

    if (actor.activePartnership) {
      return NextResponse.json(
        { error: "You are already connected to a partner. Disconnect first." },
        { status: 409 }
      );
    }

    const updated = await prisma.partnership.update({
      where: { id: invite.id },
      data: {
        partnerUserId: actor.userId,
        status: "active",
        acceptedAt: new Date(),
      },
    });

    return NextResponse.json({
      ok: true,
      partnershipId: updated.id,
    });
  } catch (error) {
    if (isUnauthorizedError(error)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    console.error("[Partnership POST] Failed:", error);
    return NextResponse.json({ error: "Partnership action failed" }, { status: 500 });
  }
}

export async function DELETE() {
  try {
    const actor = await getActiveActor();
    await prisma.partnership.updateMany({
      where: {
        status: { in: ["active", "pending"] },
        OR: [{ requesterUserId: actor.userId }, { partnerUserId: actor.userId }],
      },
      data: { status: "ended" },
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    if (isUnauthorizedError(error)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    console.error("[Partnership DELETE] Failed:", error);
    return NextResponse.json({ error: "Failed to disconnect partner" }, { status: 500 });
  }
}
