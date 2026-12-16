import { describe, expect, it } from "vitest";
import { getPublicOriginFromHeaders } from "../public-origin";

describe("getPublicOriginFromHeaders", () => {
  it("uses x-forwarded-host and x-forwarded-proto behind Cloud Run", () => {
    const hdrs = new Headers({
      host: "0.0.0.0:8080",
      "x-forwarded-host": "dashboard-management-2g4ikz4qyq-el.a.run.app",
      "x-forwarded-proto": "https",
    });

    expect(getPublicOriginFromHeaders(hdrs)).toBe(
      "https://dashboard-management-2g4ikz4qyq-el.a.run.app"
    );
  });

  it("ignores 0.0.0.0 host when origin header is present", () => {
    const hdrs = new Headers({
      host: "0.0.0.0:8080",
      origin: "https://dashboard-management-2g4ikz4qyq-el.a.run.app/",
    });

    expect(getPublicOriginFromHeaders(hdrs)).toBe(
      "https://dashboard-management-2g4ikz4qyq-el.a.run.app"
    );
  });

  it("uses http for localhost without x-forwarded-proto", () => {
    const hdrs = new Headers({
      host: "localhost:3000",
    });

    expect(getPublicOriginFromHeaders(hdrs)).toBe("http://localhost:3000");
  });
});

