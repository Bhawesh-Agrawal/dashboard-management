import { describe, it, expect } from "vitest";
import { computeWeakEtag, jsonWithEtag } from "../http-etag";

describe("http-etag (C7)", () => {
  it("returns 200 with ETag on initial request and 304 on matching If-None-Match", async () => {
    const payload = { tasks: [{ id: "t1" }], count: 1 };
    const etag = computeWeakEtag(payload);

    const req1 = new Request("http://localhost:3000/api/sync/seed");
    const res1 = jsonWithEtag(req1, payload);
    expect(res1.status).toBe(200);
    expect(res1.headers.get("etag")).toBe(etag);

    const req2 = new Request("http://localhost:3000/api/sync/seed", {
      headers: { "if-none-match": etag },
    });
    const res2 = jsonWithEtag(req2, payload);
    expect(res2.status).toBe(304);
  });
});
