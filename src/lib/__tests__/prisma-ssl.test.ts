import { describe, it, expect } from "vitest";
import { buildPgSslConfig } from "../prisma";

describe("buildPgSslConfig (C11)", () => {
  it("verifies TLS strictly when SUPABASE_DB_CA_CERT is provided", () => {
    const ssl = buildPgSslConfig("postgresql://u:p@db.supabase.co:5432/postgres", {
      SUPABASE_DB_CA_CERT: "-----BEGIN CERTIFICATE-----\\nABC\\n-----END CERTIFICATE-----",
    });
    expect(ssl).toEqual({
      ca: "-----BEGIN CERTIFICATE-----\nABC\n-----END CERTIFICATE-----",
      rejectUnauthorized: true,
    });
  });

  it("defaults to rejectUnauthorized: true for remote hosts without CA override", () => {
    const ssl = buildPgSslConfig("postgresql://u:p@db.supabase.co:5432/postgres", {});
    expect(ssl).toEqual({ rejectUnauthorized: true });
  });

  it("returns undefined for localhost without CA cert", () => {
    const ssl = buildPgSslConfig("postgresql://u:p@localhost:5432/postgres", {});
    expect(ssl).toBeUndefined();
  });
});
