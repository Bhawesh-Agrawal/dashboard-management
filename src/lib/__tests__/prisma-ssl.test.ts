import { describe, it, expect } from "vitest";
import { buildPgSslConfig } from "../prisma";
import { SUPABASE_ROOT_CA_2021 } from "../supabase-ca";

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

  it("uses the bundled Supabase root CA for Supabase pooler hosts", () => {
    const ssl = buildPgSslConfig(
      "postgresql://u:p@aws-1-ap-southeast-2.pooler.supabase.com:5432/postgres",
      {}
    );
    expect(ssl).toEqual({
      ca: SUPABASE_ROOT_CA_2021,
      rejectUnauthorized: true,
    });
  });

  it("prefers SUPABASE_DB_CA_CERT over the bundled CA", () => {
    const ssl = buildPgSslConfig(
      "postgresql://u:p@aws-1-ap-southeast-2.pooler.supabase.com:5432/postgres",
      { SUPABASE_DB_CA_CERT: "custom-ca" }
    );
    expect(ssl).toEqual({ ca: "custom-ca", rejectUnauthorized: true });
  });

  it("enforces strict TLS for other remote hosts by default", () => {
    const ssl = buildPgSslConfig("postgresql://u:p@db.example.com:5432/postgres", {});
    expect(ssl).toEqual({ rejectUnauthorized: true });
  });

  it("allows self-signed certs only when explicitly opted in", () => {
    const ssl = buildPgSslConfig("postgresql://u:p@db.example.com:5432/postgres", {
      DB_SSL_ALLOW_SELF_SIGNED: "true",
    });
    expect(ssl).toEqual({ rejectUnauthorized: false });
  });

  it("returns undefined for localhost without CA cert", () => {
    const ssl = buildPgSslConfig("postgresql://u:p@localhost:5432/postgres", {});
    expect(ssl).toBeUndefined();
  });
});
