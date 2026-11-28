import { prisma } from "@/lib/prisma";

export const MAX_TICKET_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
export const UPLOAD_RATE_WINDOW_MS = 10 * 60 * 1000;
export const UPLOAD_RATE_MAX = 20;

export type AllowedTicketMime =
  | "application/pdf"
  | "image/png"
  | "image/jpeg"
  | "image/webp";

export function detectMagicMime(bytes: Uint8Array): AllowedTicketMime | null {
  if (bytes.length < 12) {
    // PDF header is 5 bytes, JPEG is 3 bytes
    if (
      bytes.length >= 5 &&
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46 &&
      bytes[4] === 0x2d
    ) {
      return "application/pdf";
    }
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return "image/jpeg";
    }
    return null;
  }

  // %PDF-
  if (
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return "application/pdf";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }

  // WEBP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }

  return null;
}

export async function storePendingTripFile(input: {
  userId: string;
  fileName: string;
  bytes: Uint8Array;
}): Promise<
  | { ok: true; fileId: string; mime: AllowedTicketMime; size: number }
  | { ok: false; status: number; error: string }
> {
  if (input.bytes.byteLength === 0) {
    return { ok: false, status: 400, error: "File is empty" };
  }
  if (input.bytes.byteLength > MAX_TICKET_FILE_BYTES) {
    return { ok: false, status: 413, error: "File exceeds 10 MB limit" };
  }

  const mime = detectMagicMime(input.bytes);
  if (!mime) {
    return {
      ok: false,
      status: 400,
      error: "Unsupported file type. Upload a PDF, PNG, JPG, or WEBP file.",
    };
  }

  const windowStart = new Date(Date.now() - UPLOAD_RATE_WINDOW_MS);
  const recentCount = await prisma.tripFile.count({
    where: { userId: input.userId, createdAt: { gte: windowStart } },
  });
  if (recentCount >= UPLOAD_RATE_MAX) {
    return { ok: false, status: 429, error: "Too many uploads. Please wait a few minutes." };
  }

  const safeName =
    input.fileName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "ticket.pdf";

  const created = await prisma.tripFile.create({
    data: {
      userId: input.userId,
      fileName: safeName,
      mime,
      size: input.bytes.byteLength,
      bytes: Buffer.from(input.bytes),
      status: "pending",
    },
    select: { id: true, mime: true, size: true },
  });

  console.info(
    JSON.stringify({
      event: "ticket.upload",
      mime: created.mime,
      size: created.size,
    })
  );

  return {
    ok: true,
    fileId: created.id,
    mime: created.mime as AllowedTicketMime,
    size: created.size,
  };
}
