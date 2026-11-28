import fs from "node:fs";
import path from "node:path";
import { Pool } from "@neondatabase/serverless";

const TABLES = [
  "users",
  "exams",
  "questions",
  "question_options",
  "exam_plans",
  "exam_plan_students",
  "exam_attempts",
  "attempt_answers",
  "exam_violations",
  "audit_logs",
] as const;

/**
 * Backup toàn bộ dữ liệu các bảng PostgreSQL ra file JSON có timestamp trong thư mục backups/.
 * Nên chạy trước và ngay sau mỗi kỳ thi chính thức (kết hợp với PITR/pg_dump của PostgreSQL).
 */
async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("Thiếu biến môi trường DATABASE_URL.");
  }

  const pool = new Pool({ connectionString: databaseUrl });
  try {
    const data: Record<string, unknown[]> = {};
    const counts: Record<string, number> = {};

    for (const table of TABLES) {
      const res = await pool.query(`SELECT * FROM ${table}`);
      data[table] = res.rows;
      counts[table] = res.rows.length;
    }

    const backupsDir = path.resolve(process.cwd(), "backups");
    fs.mkdirSync(backupsDir, { recursive: true });

    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const outFile = path.join(backupsDir, `ksnk-backup-${stamp}.json`);
    fs.writeFileSync(
      outFile,
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          env: process.env.APP_ENV || "unknown",
          counts,
          tables: data,
        },
        null,
        2
      ),
      "utf8"
    );

    console.log(`Đã backup dữ liệu thành công: ${outFile}`);
    console.log("Số lượng bản ghi:", counts);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Lỗi backup database:", err);
  process.exit(1);
});
