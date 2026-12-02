import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import { neon, Pool } from "@neondatabase/serverless";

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

export async function runMigrations(databaseUrl: string): Promise<string[]> {
  if (!databaseUrl) {
    throw new Error("Thiếu biến môi trường DATABASE_URL.");
  }

  const pool = new Pool({ connectionString: databaseUrl });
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

  if (!input.databaseUrl) {
    throw new Error("Thiếu DATABASE_URL.");
  }
  if (!username) {
    throw new Error("Vui lòng cung cấp tên đăng nhập (username).");
  }
  if (!password || password.length < 8) {
    throw new Error("Mật khẩu Admin phải có tối thiểu 8 ký tự.");
  }

  const sql = neon(input.databaseUrl);
  const existing = (await sql`
    SELECT id FROM users WHERE username = ${username} AND deleted_at IS NULL LIMIT 1
  `) as Array<{ id: string }>;

  const passwordHash = await bcrypt.hash(password, 10);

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
