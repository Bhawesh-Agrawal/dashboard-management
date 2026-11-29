/**
 * Shared ETag + 304 Not Modified response helper (C7).
 */
import crypto from "node:crypto";
import { NextResponse } from "next/server";

export function computeWeakEtag(payload: unknown): string {
  const json = JSON.stringify(payload);
  const hash = crypto.createHash("sha256").update(json).digest("base64url").slice(0, 20);
  return `W/"${hash}"`;
}

export function jsonWithEtag(request: Request, payload: unknown): NextResponse {
  const etag = computeWeakEtag(payload);
  const ifNoneMatch = request.headers.get("if-none-match");
  if (ifNoneMatch && ifNoneMatch === etag) {
    return new NextResponse(null, {
      status: 304,
      headers: { ETag: etag },
    });
  }
  return NextResponse.json(payload, {
    status: 200,
    headers: { ETag: etag },
  });
}
