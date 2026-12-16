import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";
import { validateDatabaseTarget } from "../../scripts/guard";
import { timingExtension } from "./instrumentation/prisma-extension";
import { SUPABASE_ROOT_CA_2021 } from "./supabase-ca";

function isSupabaseHost(connectionString: string): boolean {
  try {
    const hostname = new URL(connectionString).hostname;
    return (
      hostname === "supabase.com" ||
      hostname.endsWith(".supabase.com") ||
      hostname.endsWith(".supabase.co")
    );
  } catch {
    return false;
  }
}

/**
 * Builds pg SSL options:
 * - Localhost connections disable SSL unless a CA is explicitly configured.
 * - When SUPABASE_DB_CA_CERT is provided, verifies the server certificate against it.
 * - Supabase hosts otherwise verify against the bundled Supabase root CA.
 * - Other remote hosts require TLS verification unless DB_SSL_ALLOW_SELF_SIGNED=true.
 */
export function buildPgSslConfig(
  connectionString: string,
  env: Record<string, string | undefined> = process.env
): pg.PoolConfig["ssl"] {
  const isLocal =
    connectionString.includes("localhost") ||
    connectionString.includes("127.0.0.1");

  const configuredCa = env.SUPABASE_DB_CA_CERT;
  const rawCa =
    configuredCa && configuredCa.trim().length > 0
      ? configuredCa
      : isSupabaseHost(connectionString)
        ? SUPABASE_ROOT_CA_2021
        : "";

  if (isLocal && rawCa.length === 0) {
    return undefined;
  }

  if (rawCa.length > 0) {
    return {
      ca: rawCa.replace(/\\n/g, "\n"),
      rejectUnauthorized: true,
    };
  }

  if (env.DB_SSL_ALLOW_SELF_SIGNED === "true") {
    return { rejectUnauthorized: false };
  }

  return { rejectUnauthorized: true };
}

const globalForPrisma = globalThis as unknown as {
  prisma: ReturnType<typeof createPrismaClient> | undefined;
  pgPool: pg.Pool | undefined;
};

function createPrismaClient() {
  // Validate database host guardrails on startup
  validateDatabaseTarget({ isAppStartup: true });

  const connectionString = process.env.DATABASE_URL ?? "";

  // Use pg.Pool instead of a bare connectionString to avoid
  // non-detachable ArrayBuffer issues on Node.js 26+.
  // The Pool manages TCP socket buffer lifecycles properly.
  const pool =
    globalForPrisma.pgPool ??
    new pg.Pool({
      connectionString,
      max: 6,
      connectionTimeoutMillis: 20_000,
      idleTimeoutMillis: 30_000,
      statement_timeout: 20_000,
      ssl: buildPgSslConfig(connectionString),
    });

  globalForPrisma.pgPool = pool;

  const adapter = new PrismaPg(pool);
  const client = new PrismaClient({ adapter });
  return client.$extends(timingExtension);
}

// Prevent multiple Prisma Client instances in dev (hot-reload leak),
// while invalidating stale cached instances if `prisma generate` added new models.
const cachedPrisma = globalForPrisma.prisma;
const hasCurrentModels =
  cachedPrisma != null &&
  "dsaSettings" in cachedPrisma &&
  "personProfile" in cachedPrisma &&
  "partnerReaction" in cachedPrisma &&
  "partnership" in cachedPrisma;

export const prisma: ReturnType<typeof createPrismaClient> = hasCurrentModels
  ? cachedPrisma
  : createPrismaClient();

globalForPrisma.prisma = prisma;
