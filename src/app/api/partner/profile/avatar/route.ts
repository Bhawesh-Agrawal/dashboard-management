import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isUnauthorizedError } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getPublicUrl, getUploadUrl } from "@/lib/s3/client";
import { getActiveActor } from "@/features/partner/lib/actor";
import { toProfileSummary } from "@/features/partner/lib/queries";

const AvatarRequestSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("presign"),
    contentType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  }),
  z.object({
    mode: z.literal("data_url"),
    dataUrl: z
      .string()
      .max(240_000)
      .refine((v) => /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v), {
        message: "Must be a valid compressed JPEG, PNG, or WebP data URL",
      }),
  }),
  z.object({
    mode: z.literal("clear"),
  }),
]);

export async function POST(request: NextRequest) {
  try {
    const actor = await getActiveActor();
    const raw = await request.json();
    const parsed = AvatarRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid avatar request", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const input = parsed.data;

    if (input.mode === "clear") {
      const updated = await prisma.personProfile.update({
        where: { id: actor.activeProfile.id },
        data: { avatarUrl: null, avatarKey: null },
      });
      return NextResponse.json({ activeProfile: toProfileSummary(updated) });
    }

    if (input.mode === "presign") {
      if (!process.env.S3_ENDPOINT || !process.env.S3_ACCESS_KEY_ID || !process.env.S3_SECRET_ACCESS_KEY) {
        return NextResponse.json({ s3Available: false }, { status: 200 });
      }
      const ext = input.contentType === "image/png" ? "png" : input.contentType === "image/webp" ? "webp" : "jpg";
      const key = `${actor.userId}/avatars/${actor.activeProfile.id}-${Date.now()}.${ext}`;
      const uploadUrl = await getUploadUrl(key, input.contentType, 300);
      const publicUrl = getPublicUrl(key);
      return NextResponse.json({
        s3Available: true,
        uploadUrl,
        publicUrl,
        key,
      });
    }

    const updated = await prisma.personProfile.update({
      where: { id: actor.activeProfile.id },
      data: {
        avatarUrl: input.dataUrl,
        avatarKey: null,
      },
    });
    return NextResponse.json({ activeProfile: toProfileSummary(updated) });
  } catch (error) {
    if (isUnauthorizedError(error)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    console.error("[Partner Avatar] Failed:", error);
    return NextResponse.json({ error: "Failed to process avatar" }, { status: 500 });
  }
}
