import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import { neon, Pool } from "@neondatabase/serverless";
import type { PGlite } from "@electric-sql/pglite";

export function parseEnvFileContent(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let val = line.slice(eqIndex + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    result[key] = val;
  }
  return result;
}

export function loadLocalEnvFiles(cwd: string = process.cwd()): void {
  for (const fileName of [".env.local", ".env"]) {
    const fullPath = path.join(cwd, fileName);
    if (!fs.existsSync(fullPath)) continue;
    const parsed = parseEnvFileContent(fs.readFileSync(fullPath, "utf8"));
    for (const [key, val] of Object.entries(parsed)) {
      if (process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  }
}

export function normalizeAndValidateDatabaseUrl(rawUrl: string): string {
  let cleaned = rawUrl.trim();
  if (cleaned.toLowerCase().startsWith("psql ")) {
    cleaned = cleaned.slice(5).trim();
  }
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }

  if (
    !cleaned ||
    cleaned.includes("DAN_CHUOI_POSTGRESQL") ||
    cleaned.includes("user:password@host/dbname")
  ) {
    throw new Error(
      "DATABASE_URL trong file .env vẫn đang là chuỗi mẫu. Hãy lấy chuỗi kết nối PostgreSQL thật (postgresql://...) hoặc dùng pglite://.local-pgdata cho local."
    );
  }

  if (cleaned.startsWith("pglite://")) {
    const dir = cleaned.slice("pglite://".length).trim() || ".local-pgdata";
    return `pglite://${dir}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    throw new Error(
      "Định dạng DATABASE_URL không hợp lệ. Chuỗi đúng phải có dạng postgresql://user:pass@host/dbname?sslmode=require"
    );
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error("DATABASE_URL phải bắt đầu bằng postgresql:// hoặc postgres://.");
  }

  return cleaned;
}

export function getPgliteDir(databaseUrl: string): string | null {
  if (!databaseUrl.startsWith("pglite://")) return null;
  return path.resolve(process.cwd(), databaseUrl.slice("pglite://".length) || ".local-pgdata");
}

export async function openLocalPglite(dataDir: string): Promise<PGlite> {
  const { PGlite: PGliteClass } = await import("@electric-sql/pglite");
  fs.mkdirSync(dataDir, { recursive: true });
  const snapPath = path.join(dataDir, "snapshot.tar.gz");
  if (fs.existsSync(snapPath)) {
    const bytes = fs.readFileSync(snapPath);
    const pg = new PGliteClass({ loadDataDir: new Blob([bytes]) });
    await pg.waitReady;
    return pg;
  }
  const pg = new PGliteClass();
  await pg.waitReady;
  return pg;
}

export async function saveLocalPglite(pg: PGlite, dataDir: string): Promise<void> {
  fs.mkdirSync(dataDir, { recursive: true });
  const snapPath = path.join(dataDir, "snapshot.tar.gz");
  const blob = await pg.dumpDataDir("gzip");
  fs.writeFileSync(snapPath, Buffer.from(await blob.arrayBuffer()));
}

export async function applyMigrationsOnPglite(pg: PGlite): Promise<string[]> {
  const migrationsDir = path.resolve(process.cwd(), "db", "migrations");
  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`Không tìm thấy thư mục migration: ${migrationsDir}`);
  }

  await pg.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(255) PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const appliedRes = await pg.query<{ version: string }>(
    "SELECT version FROM schema_migrations"
  );
  const applied = new Set(appliedRes.rows.map((row) => row.version));

  const files = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .sort();

  const appliedNow: string[] = [];
  for (const file of files) {
    if (applied.has(file)) {
      console.log(`Bỏ qua migration đã áp dụng: ${file}`);
      continue;
    }

    const rawSql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
    const pgLiteSql = rawSql.replace(/CREATE EXTENSION IF NOT EXISTS\s+"?pgcrypto"?\s*;/gi, "");

    await pg.exec("BEGIN;");
    try {
      await pg.exec(pgLiteSql);
      await pg.query("INSERT INTO schema_migrations (version) VALUES ($1)", [file]);
      await pg.exec("COMMIT;");
      appliedNow.push(file);
      console.log(`Đã áp dụng migration (PGlite local): ${file}`);
    } catch (err) {
      await pg.exec("ROLLBACK;");
      throw err;
    }
  }

  return appliedNow;
}

export async function runMigrations(databaseUrl: string): Promise<string[]> {
  const validUrl = normalizeAndValidateDatabaseUrl(databaseUrl);
  const pgliteDir = getPgliteDir(validUrl);
  if (pgliteDir) {
    const pg = await openLocalPglite(pgliteDir);
    try {
      const applied = await applyMigrationsOnPglite(pg);
      await saveLocalPglite(pg, pgliteDir);
      return applied;
    } finally {
      await pg.close();
    }
  }

  const pool = new Pool({ connectionString: validUrl });
  const appliedNow: string[] = [];

  try {
    const migrationsDir = path.resolve(process.cwd(), "db", "migrations");
    if (!fs.existsSync(migrationsDir)) {
      throw new Error(`Không tìm thấy thư mục migration: ${migrationsDir}`);
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(255) PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const appliedRes = await pool.query<{ version: string }>(
      "SELECT version FROM schema_migrations"
    );
    const applied = new Set(appliedRes.rows.map((row) => row.version));

    const files = fs
      .readdirSync(migrationsDir)
      .filter((file) => file.endsWith(".sql"))
      .sort();

    for (const file of files) {
      if (applied.has(file)) {
        console.log(`Bỏ qua migration đã áp dụng: ${file}`);
        continue;
      }

      const content = fs.readFileSync(path.join(migrationsDir, file), "utf8");
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(content);
        await client.query("INSERT INTO schema_migrations (version) VALUES ($1)", [file]);
        await client.query("COMMIT");
        appliedNow.push(file);
        console.log(`Đã áp dụng migration: ${file}`);
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    }
  } finally {
    await pool.end();
  }

  return appliedNow;
}

export interface EnsureAdminInput {
  databaseUrl: string;
  username: string;
  password: string;
  fullName?: string;
  updatePasswordIfExists?: boolean;
}

export async function ensureAdminAccount(
  input: EnsureAdminInput
): Promise<"created" | "updated" | "already_exists"> {
  const username = input.username.trim();
  const password = input.password;
  const fullName = input.fullName?.trim() || "Quản trị viên Hệ thống";

  const validUrl = normalizeAndValidateDatabaseUrl(input.databaseUrl);
  if (!username) {
    throw new Error("Vui lòng cung cấp tên đăng nhập (username).");
  }
  if (!password || password.length < 8) {
    throw new Error("Mật khẩu Admin phải có tối thiểu 8 ký tự.");
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const pgliteDir = getPgliteDir(validUrl);

  if (pgliteDir) {
    const pg = await openLocalPglite(pgliteDir);
    try {
      const existing = await pg.query<{ id: string }>(
        "SELECT id FROM users WHERE username = $1 AND deleted_at IS NULL LIMIT 1",
        [username]
      );
      let status: "created" | "updated" | "already_exists" = "already_exists";
      if (existing.rows.length > 0) {
        if (input.updatePasswordIfExists) {
          await pg.query(
            "UPDATE users SET password_hash = $1, role = 'admin', is_active = TRUE, updated_at = NOW() WHERE id = $2",
            [passwordHash, existing.rows[0].id]
          );
          status = "updated";
        }
      } else {
        await pg.query(
          "INSERT INTO users (username, full_name, role, password_hash, is_active) VALUES ($1, $2, 'admin', $3, TRUE)",
          [username, fullName, passwordHash]
        );
        status = "created";
      }
      await saveLocalPglite(pg, pgliteDir);
      return status;
    } finally {
      await pg.close();
    }
  }

  const sql = neon(validUrl);
  const existing = (await sql`
    SELECT id FROM users WHERE username = ${username} AND deleted_at IS NULL LIMIT 1
  `) as Array<{ id: string }>;

  if (existing.length > 0) {
    if (input.updatePasswordIfExists) {
      await sql`
        UPDATE users
        SET password_hash = ${passwordHash}, role = 'admin', is_active = TRUE, updated_at = NOW()
        WHERE id = ${existing[0].id}
      `;
      return "updated";
    }
    return "already_exists";
  }

  await sql`
    INSERT INTO users (username, full_name, role, password_hash, is_active)
    VALUES (${username}, ${fullName}, 'admin', ${passwordHash}, TRUE)
  `;
  return "created";
}

export function parseCliArgs(argv: string[]): {
  username?: string;
  password?: string;
  fullname?: string;
  databaseUrl?: string;
  reset: boolean;
} {
  let username: string | undefined;
  let password: string | undefined;
  let fullname: string | undefined;
  let databaseUrl: string | undefined;
  let reset = false;

  for (const arg of argv) {
    if (arg === "--reset") {
      reset = true;
    } else if (arg.startsWith("--username=")) {
      username = arg.slice("--username=".length);
    } else if (arg.startsWith("--password=")) {
      password = arg.slice("--password=".length);
    } else if (arg.startsWith("--fullname=")) {
      fullname = arg.slice("--fullname=".length);
    } else if (arg.startsWith("--database-url=")) {
      databaseUrl = arg.slice("--database-url=".length);
    }
  }

  return { username, password, fullname, databaseUrl, reset };
}
