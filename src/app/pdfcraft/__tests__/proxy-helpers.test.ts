import { describe, expect, it } from "vitest";
import {
  buildUpstreamAssetUrl,
  pickRequestHeaders,
  pickResponseHeaders,
} from "../[...path]/proxy-helpers";

describe("pdfcraft same-origin proxy helpers", () => {
  describe("buildUpstreamAssetUrl", () => {
    it("resolves valid relative asset paths under the default upstream origin", () => {
      const url = buildUpstreamAssetUrl(["index.html"]);
      expect(url?.toString()).toBe("https://pdfcraft.bhaweshagrawal.com.np/index.html");

      const nested = buildUpstreamAssetUrl(["models", "text-detection.onnx"]);
      expect(nested?.toString()).toBe(
        "https://pdfcraft.bhaweshagrawal.com.np/models/text-detection.onnx"
      );
    });

    it("supports upstream URLs with a base path", () => {
      const url = buildUpstreamAssetUrl(
        ["assets", "app.wasm"],
        "https://cdn.example.com/pdfcraft/"
      );
      expect(url?.toString()).toBe("https://cdn.example.com/pdfcraft/assets/app.wasm");
    });

    it("rejects traversal, backslashes, encoded slashes, and empty paths", () => {
      expect(buildUpstreamAssetUrl([])).toBeNull();
      expect(buildUpstreamAssetUrl(["..", "secret"])).toBeNull();
      expect(buildUpstreamAssetUrl(["models", "..", "index.html"])).toBeNull();
      expect(buildUpstreamAssetUrl(["%2e%2e", "index.html"])).toBeNull();
      expect(buildUpstreamAssetUrl(["a%2fb"])).toBeNull();
      expect(buildUpstreamAssetUrl(["a\\b"])).toBeNull();
    });
  });

  describe("pickRequestHeaders", () => {
    it("forwards only safe caching and encoding headers", () => {
      const incoming = new Headers({
        "accept-encoding": "br, gzip, zstd",
        "if-none-match": '"abc123"',
        cookie: "session=secret",
        authorization: "Bearer topsecret",
      });
      const picked = pickRequestHeaders(incoming);
      expect(picked).toEqual({
        "accept-encoding": "br, gzip, zstd",
        "if-none-match": '"abc123"',
      });
    });
  });

  describe("pickResponseHeaders", () => {
    it("preserves encoding/mime/cache headers and strips content-length and x-frame-options", () => {
      const headers = pickResponseHeaders({
        "content-type": "application/wasm",
        "content-encoding": "gzip",
        "cache-control": "public, max-age=31536000, immutable",
        "content-length": "37068170",
        "x-frame-options": "DENY",
        etag: 'W/"abc"',
      });
      expect(headers.get("content-type")).toBe("application/wasm");
      expect(headers.get("content-encoding")).toBe("gzip");
      expect(headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
      expect(headers.get("content-length")).toBeNull();
      expect(headers.get("x-frame-options")).toBeNull();
      expect(headers.get("cross-origin-opener-policy")).toBe("same-origin");
      expect(headers.get("etag")).toBe('W/"abc"');
    });
  });
});
