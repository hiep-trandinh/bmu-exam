import type { Config } from "@netlify/functions";
import { sql } from "drizzle-orm";
import { getDb } from "./_shared/db";
import { jsonOk } from "./_shared/http";

export const config: Config = {
  path: "/api/health",
};

export interface HealthCheckDeps {
  checkDb: () => Promise<{ connected: boolean; latestMigration: string | null }>;
}

export async function runHealthCheck(deps?: HealthCheckDeps): Promise<Response> {
  const env = process.env.APP_ENV || process.env.CONTEXT || "development";
  const hasJwtSecret = Boolean(process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 16);
  const hasDatabaseUrl = Boolean(process.env.DATABASE_URL || process.env.NETLIFY_DATABASE_URL);

  try {
    const dbCheck = deps
      ? await deps.checkDb()
      : await (async () => {
          const db = getDb();
          await db.execute(sql`SELECT 1`);
          const migRes = await db
            .execute(
              sql`SELECT version FROM schema_migrations ORDER BY applied_at DESC LIMIT 1`
            )
            .catch(() => ({ rows: [] as Array<{ version?: string }> }));
          const latest = (migRes.rows[0] as { version?: string } | undefined)?.version ?? null;
          return { connected: true, latestMigration: latest };
        })();

    const healthy = dbCheck.connected && hasJwtSecret;
    return jsonOk(
      {
        status: healthy ? "healthy" : "degraded",
        env,
        hasJwtSecret,
        hasDatabaseUrl,
        dbConnected: dbCheck.connected,
        latestMigration: dbCheck.latestMigration,
      },
      healthy ? 200 : 503
    );
  } catch (err) {
    console.error("Health check failed:", err);
    return new Response(
      JSON.stringify({
        ok: false,
        data: {
          status: "unhealthy",
          env,
          hasJwtSecret,
          hasDatabaseUrl,
          dbConnected: false,
          latestMigration: null,
        },
        serverTime: new Date().toISOString(),
      }),
      {
        status: 503,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      }
    );
  }
}

export default async (req: Request): Promise<Response> => {
  if (req.method !== "GET") {
    return new Response(JSON.stringify({ ok: false, error: { code: "METHOD_NOT_ALLOWED", message: "Chỉ hỗ trợ GET." } }), {
      status: 405,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  }
  return runHealthCheck();
};
