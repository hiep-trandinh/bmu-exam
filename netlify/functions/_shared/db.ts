import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import * as schema from "../../../db/schema";

let cachedPool: Pool | null = null;

export function getDb() {
  const localDb = (globalThis as Record<string, unknown>).__KSNK_LOCAL_DB__;
  if (process.env.APP_ENV === "development" && localDb) {
    return localDb as ReturnType<typeof drizzle<typeof schema>>;
  }

  const databaseUrl = process.env.DATABASE_URL || process.env.NETLIFY_DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("Thiếu biến môi trường DATABASE_URL.");
  }
  if (!cachedPool) {
    cachedPool = new Pool({ connectionString: databaseUrl, max: 5 });
  }
  return drizzle(cachedPool, { schema });
}

export type DbClient = ReturnType<typeof getDb>;
