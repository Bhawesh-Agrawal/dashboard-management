/**
 * Per-request instrumentation store (AsyncLocalStorage).
 * Tracks timing, DB query counts, and external fetch counts.
 * NEVER stores user IDs, request paths with IDs, or any PII.
 */
import { AsyncLocalStorage } from "node:async_hooks";

export interface RequestContext {
  requestId: string;
  startMs: number;
  /** Time spent resolving auth in proxy/middleware (not measurable here) */
  authMs: number;
  layoutMs: number;
  pageMs: number;
  dbQueryCount: number;
  dbTimeMs: number;
  externalFetchCount: number;
  externalFetchTimeMs: number;
}

export const requestContextStorage = new AsyncLocalStorage<RequestContext>();

export function createRequestContext(): RequestContext {
  return {
    requestId: Math.random().toString(36).slice(2, 10),
    startMs: Date.now(),
    authMs: 0,
    layoutMs: 0,
    pageMs: 0,
    dbQueryCount: 0,
    dbTimeMs: 0,
    externalFetchCount: 0,
    externalFetchTimeMs: 0,
  };
}

export function getRequestContext(): RequestContext | undefined {
  return requestContextStorage.getStore();
}

export function recordDbQuery(durationMs: number) {
  const ctx = requestContextStorage.getStore();
  if (!ctx) return;
  ctx.dbQueryCount += 1;
  ctx.dbTimeMs += durationMs;
}

export function recordExternalFetch(durationMs: number) {
  const ctx = requestContextStorage.getStore();
  if (!ctx) return;
  ctx.externalFetchCount += 1;
  ctx.externalFetchTimeMs += durationMs;
}

/**
 * Emit a structured JSON log line to stdout.
 * Logs counts, durations, and error codes — never content, IDs, or PII.
 */
export function emitRequestLog(ctx: RequestContext, status?: number) {
  const totalMs = Date.now() - ctx.startMs;
  const line = JSON.stringify({
    type: "request",
    requestId: ctx.requestId,
    totalMs,
    authMs: ctx.authMs,
    layoutMs: ctx.layoutMs,
    pageMs: ctx.pageMs,
    dbQueries: ctx.dbQueryCount,
    dbMs: Math.round(ctx.dbTimeMs),
    externalFetches: ctx.externalFetchCount,
    externalMs: Math.round(ctx.externalFetchTimeMs),
    status: status ?? 200,
    ts: new Date().toISOString(),
  });
  process.stdout.write(line + "\n");
}

/**
 * Runs a Route Handler inside a request-scoped timing context, emits a structured
 * stdout timing log, and attaches a `Server-Timing` header to the Response.
 */
export async function withRequestTiming<T extends Response>(
  fn: () => Promise<T>
): Promise<T> {
  const ctx = createRequestContext();
  return requestContextStorage.run(ctx, async () => {
    let status = 500;
    try {
      const response = await fn();
      status = response.status;
      const totalMs = Date.now() - ctx.startMs;
      try {
        response.headers.set(
          "Server-Timing",
          `db;dur=${Math.round(ctx.dbTimeMs)};desc="${ctx.dbQueryCount} queries", total;dur=${totalMs}`
        );
      } catch {
        // Ignore immutable headers if any
      }
      return response;
    } finally {
      emitRequestLog(ctx, status);
    }
  });
}
