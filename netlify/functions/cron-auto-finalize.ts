import type { Config } from "@netlify/functions";
import { and, eq, isNull, lte, sql } from "drizzle-orm";
import { examAttempts } from "../../db/schema";
import { getDb } from "./_shared/db";
import { finalizeAttempt } from "./_shared/finalize-attempt";

export const config: Config = {
  schedule: "* * * * *",
};

export default async (): Promise<Response> => {
  const db = getDb();
  const expiredAttempts = await db
    .select({ id: examAttempts.id, expiresAt: examAttempts.expiresAt })
    .from(examAttempts)
    .where(
      and(
        eq(examAttempts.status, "in_progress"),
        isNull(examAttempts.deletedAt),
        lte(examAttempts.expiresAt, sql`NOW() - INTERVAL '5 seconds'`)
      )
    )
    .limit(100);

  let finalizedCount = 0;
  for (const att of expiredAttempts) {
    try {
      await finalizeAttempt(db, att.id, "auto_expired", att.expiresAt);
      finalizedCount++;
    } catch (err) {
      console.error(`Lỗi auto-finalize phiên ${att.id}:`, err);
    }
  }

  return new Response(JSON.stringify({ ok: true, finalizedCount }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};
