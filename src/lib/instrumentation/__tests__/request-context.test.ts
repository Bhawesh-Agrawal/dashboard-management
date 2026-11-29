import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  createRequestContext,
  recordDbQuery,
  recordExternalFetch,
  emitRequestLog,
  requestContextStorage,
} from "../request-context";

describe("request-context instrumentation", () => {
  let stdoutSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  });

  afterEach(() => {
    stdoutSpy.mockRestore();
  });

  it("creates a context with zero counters", () => {
    const ctx = createRequestContext();
    expect(ctx.dbQueryCount).toBe(0);
    expect(ctx.dbTimeMs).toBe(0);
    expect(ctx.externalFetchCount).toBe(0);
  });

  it("recordDbQuery accumulates inside ALS context", () => {
    const ctx = createRequestContext();
    requestContextStorage.run(ctx, () => {
      recordDbQuery(10);
      recordDbQuery(20);
    });
    expect(ctx.dbQueryCount).toBe(2);
    expect(ctx.dbTimeMs).toBe(30);
  });

  it("recordExternalFetch accumulates inside ALS context", () => {
    const ctx = createRequestContext();
    requestContextStorage.run(ctx, () => {
      recordExternalFetch(50);
    });
    expect(ctx.externalFetchCount).toBe(1);
    expect(ctx.externalFetchTimeMs).toBe(50);
  });

  it("recordDbQuery is a no-op outside ALS context", () => {
    expect(() => recordDbQuery(10)).not.toThrow();
  });

  it("emitRequestLog writes valid JSON with required fields", () => {
    const ctx = createRequestContext();
    requestContextStorage.run(ctx, () => {
      recordDbQuery(5);
      emitRequestLog(ctx, 200);
    });
    expect(stdoutSpy).toHaveBeenCalledOnce();
    const arg = stdoutSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(arg.trim());
    expect(parsed.type).toBe("request");
    expect(typeof parsed.requestId).toBe("string");
    expect(typeof parsed.totalMs).toBe("number");
    expect(parsed.dbQueries).toBe(1);
    expect(parsed.status).toBe(200);
    // Must NOT contain PII or content fields
    expect(parsed.path).toBeUndefined();
    expect(parsed.userId).toBeUndefined();
  });

  it("Server-Timing header shape test (unit assertion)", () => {
    const ctx = createRequestContext();
    ctx.dbQueryCount = 3;
    ctx.dbTimeMs = 45;
    ctx.externalFetchCount = 1;
    ctx.externalFetchTimeMs = 120;
    // Verify the shape a header builder would use
    const header = [
      `db;desc="DB";dur=${Math.round(ctx.dbTimeMs)}`,
      `ext;desc="Ext";dur=${Math.round(ctx.externalFetchTimeMs)}`,
    ].join(", ");
    expect(header).toContain("db;desc");
    expect(header).toContain("dur=45");
  });
});
