import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { ViteDevServer } from "vite";
import type { PGlite } from "@electric-sql/pglite";
import {
  applyMigrationsOnPglite,
  getPgliteDir,
  loadLocalEnvFiles,
  openLocalPglite,
  saveLocalPglite,
} from "./lib/admin-tools.ts";

const ROUTE_TABLE: Array<{ prefix: string; file: string }> = [
  { prefix: "/api/health", file: "netlify/functions/health.ts" },
  { prefix: "/api/auth/admin-login", file: "netlify/functions/auth-admin-login.ts" },
  { prefix: "/api/auth/plan-info", file: "netlify/functions/auth-plan-info.ts" },
  { prefix: "/api/auth/student-login", file: "netlify/functions/auth-student-login.ts" },
  { prefix: "/api/auth/student-me", file: "netlify/functions/auth-student-me.ts" },
  { prefix: "/api/auth/logout", file: "netlify/functions/auth-logout.ts" },
  { prefix: "/api/auth/me", file: "netlify/functions/auth-me.ts" },
  { prefix: "/api/student/attempt", file: "netlify/functions/student-exam.ts" },
  { prefix: "/api/admin/students", file: "netlify/functions/admin-students.ts" },
  { prefix: "/api/admin/accounts", file: "netlify/functions/admin-accounts.ts" },
  { prefix: "/api/admin/exams", file: "netlify/functions/admin-exams.ts" },
  { prefix: "/api/admin/plans", file: "netlify/functions/admin-plans.ts" },
  { prefix: "/api/admin/monitor", file: "netlify/functions/admin-monitor.ts" },
  { prefix: "/api/admin/results", file: "netlify/functions/admin-results.ts" },
  { prefix: "/api/admin/test-cleanup", file: "netlify/functions/admin-test-cleanup.ts" },
];

let localPgInitPromise: Promise<void> | null = null;
let localPgClient: PGlite | null = null;
let localPgDir: string | null = null;

async function ensureLocalPgliteReady() {
  const dbUrl = process.env.DATABASE_URL || "";
  const pgliteDir = getPgliteDir(dbUrl);
  if (!pgliteDir) return;
  if ((globalThis as Record<string, unknown>).__KSNK_LOCAL_DB__) return;

  if (!localPgInitPromise) {
    localPgInitPromise = (async () => {
      const [{ drizzle }, schema] = await Promise.all([
        import("drizzle-orm/pglite"),
        import("../db/schema.ts"),
      ]);
      const client = await openLocalPglite(pgliteDir);
      const appliedNow = await applyMigrationsOnPglite(client);
      if (appliedNow.length > 0) {
        await saveLocalPglite(client, pgliteDir);
      }
      localPgClient = client;
      localPgDir = pgliteDir;
      (globalThis as Record<string, unknown>).__KSNK_LOCAL_DB__ = drizzle(client, { schema });
    })();
  }
  await localPgInitPromise;
}

async function readNodeRequestBody(req: IncomingMessage): Promise<Uint8Array | undefined> {
  if (req.method === "GET" || req.method === "HEAD") return undefined;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return chunks.length > 0 ? new Uint8Array(Buffer.concat(chunks)) : undefined;
}

export function attachLocalApiMiddleware(server: ViteDevServer) {
  server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
    const rawUrl = req.url ?? "/";
    if (!rawUrl.startsWith("/api/")) {
      next();
      return;
    }

    loadLocalEnvFiles();
    await ensureLocalPgliteReady();

    const pathname = rawUrl.split("?")[0];
    const matched = ROUTE_TABLE.find(
      (route) => pathname === route.prefix || pathname.startsWith(`${route.prefix}/`)
    );

    if (!matched) {
      res.statusCode = 404;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(
        JSON.stringify({
          ok: false,
          error: { code: "NOT_FOUND", message: "API endpoint không tồn tại." },
        })
      );
      return;
    }

    try {
      const mod = (await server.ssrLoadModule(
        path.resolve(process.cwd(), matched.file)
      )) as { default: (request: Request) => Promise<Response> };

      const host = req.headers.host || "127.0.0.1:5173";
      const fullUrl = `http://${host}${rawUrl}`;
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (typeof v === "string") headers.set(k, v);
        else if (Array.isArray(v)) headers.set(k, v.join(", "));
      }

      const bodyBytes = await readNodeRequestBody(req);
      const webReq = new Request(fullUrl, {
        method: req.method,
        headers,
        body: bodyBytes ? Buffer.from(bodyBytes) : undefined,
      });

      const webRes = await mod.default(webReq);
      if (
        localPgClient &&
        localPgDir &&
        req.method &&
        ["POST", "PUT", "PATCH", "DELETE"].includes(req.method) &&
        webRes.ok
      ) {
        await saveLocalPglite(localPgClient, localPgDir).catch(() => undefined);
      }

      res.statusCode = webRes.status;

      const setCookies =
        typeof webRes.headers.getSetCookie === "function" ? webRes.headers.getSetCookie() : [];
      webRes.headers.forEach((value, key) => {
        if (key.toLowerCase() !== "set-cookie") {
          res.setHeader(key, value);
        }
      });
      if (setCookies.length > 0) {
        res.setHeader("Set-Cookie", setCookies);
      }

      const buf = Buffer.from(await webRes.arrayBuffer());
      res.end(buf);
    } catch (err) {
      console.error("Local API error:", err);
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(
        JSON.stringify({
          ok: false,
          error: {
            code: "INTERNAL_ERROR",
            message: err instanceof Error ? err.message : "Lỗi xử lý API local.",
          },
        })
      );
    }
  });
}
