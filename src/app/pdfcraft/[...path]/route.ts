import http from "node:http";
import https from "node:https";
import type { NextRequest } from "next/server";
import {
  buildUpstreamAssetUrl,
  pickRequestHeaders,
  pickResponseHeaders,
} from "./proxy-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function streamUpstreamAsset(
  method: "GET" | "HEAD",
  target: URL,
  requestHeaders: Record<string, string>,
  signal: AbortSignal
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const client = target.protocol === "https:" ? https : http;
    const req = client.request(
      target,
      {
        method,
        headers: requestHeaders,
      },
      (res) => {
        const status = res.statusCode ?? 502;
        const headers = pickResponseHeaders(res.headers);

        if (method === "HEAD" || status === 204 || status === 304) {
          res.resume();
          resolve(new Response(null, { status, headers }));
          return;
        }

        // Stream raw upstream bytes untouched (preserving gzip/br/zstd with zero RAM buffering)
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            res.on("data", (chunk: Buffer) => {
              controller.enqueue(new Uint8Array(chunk));
            });
            res.on("end", () => {
              controller.close();
            });
            res.on("error", (err) => {
              controller.error(err);
            });
          },
          cancel() {
            res.destroy();
            req.destroy();
          },
        });

        resolve(new Response(stream, { status, headers }));
      }
    );

    const onAbort = () => {
      req.destroy(new Error("Client aborted request"));
    };
    if (signal.aborted) {
      onAbort();
      reject(new Error("Client aborted request"));
      return;
    }
    signal.addEventListener("abort", onAbort, { once: true });

    req.on("close", () => {
      signal.removeEventListener("abort", onAbort);
    });
    req.on("error", (err) => {
      reject(err);
    });

    req.end();
  });
}

async function handleProxy(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> },
  method: "GET" | "HEAD"
): Promise<Response> {
  const { path } = await context.params;
  const target = buildUpstreamAssetUrl(path, process.env.PDFCRAFT_UPSTREAM_URL);
  if (!target) {
    return new Response("Invalid asset path", { status: 400 });
  }

  try {
    const requestHeaders = pickRequestHeaders(req.headers);
    return await streamUpstreamAsset(method, target, requestHeaders, req.signal);
  } catch (err) {
    console.error("PdfCraft proxy error:", err instanceof Error ? err.message : err);
    return new Response("PdfCraft upstream unavailable", { status: 502 });
  }
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
): Promise<Response> {
  return handleProxy(req, context, "GET");
}

export async function HEAD(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
): Promise<Response> {
  return handleProxy(req, context, "HEAD");
}
