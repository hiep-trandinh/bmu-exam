import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";
import * as schema from "../../../db/schema";

let pg: PGlite;
let testDb: ReturnType<typeof drizzle<typeof schema>>;

vi.mock("../_shared/db", () => ({
  getDb: () => testDb,
}));

import studentLoginHandler from "../auth-student-login";

describe("auth-student-login case-insensitive MSSV", () => {
  beforeAll(async () => {
    process.env.JWT_SECRET = "test-secret-key-at-least-32-characters-long";
    pg = new PGlite();
    await pg.waitReady;

    const initSql = fs
      .readFileSync(path.resolve(process.cwd(), "db/migrations/0001_init.sql"), "utf8")
      .replace(/CREATE EXTENSION IF NOT EXISTS\s+"?pgcrypto"?\s*;/gi, "");
    const mig2Sql = fs.readFileSync(
      path.resolve(process.cwd(), "db/migrations/0002_exam_plan_schedule_end.sql"),
      "utf8"
    );
    await pg.exec(initSql);
    await pg.exec(mig2Sql);

    testDb = drizzle(pg, { schema });

    const adminHash = await bcrypt.hash("AdminPass123", 4);
    const planHash = await bcrypt.hash("PLAN123", 4);
    const stuHash = await bcrypt.hash("SV2026", 4);

    const [admin] = await testDb
      .insert(schema.users)
      .values({
        username: "admin-test",
        fullName: "Admin",
        role: "admin",
        passwordHash: adminHash,
        isActive: true,
      })
      .returning();

    const [exam] = await testDb
      .insert(schema.exams)
      .values({
        title: "Đề KSNK",
        totalQuestions: 1,
        maxScore: "10.00",
        status: "active",
        createdBy: admin.id,
      })
      .returning();

    const [student] = await testDb
      .insert(schema.users)
      .values({
        mssv: "Y23A001",
        fullName: "Nguyễn Văn A",
        className: "Y23A",
        passwordHash: stuHash,
        role: "student",
        isActive: true,
      })
      .returning();

    const [plan] = await testDb
      .insert(schema.examPlans)
      .values({
        planCode: "KSNK-261209-AA11",
        name: "Ca 1",
        examId: exam.id,
        roomName: "P101",
        durationMinutes: 45,
        planPasswordHash: planHash,
        status: "in_progress",
        createdBy: admin.id,
      })
      .returning();

    await testDb.insert(schema.examPlanStudents).values({
      examPlanId: plan.id,
      studentId: student.id,
    });
  });

  afterAll(async () => {
    await pg?.close();
  });

  it("allows student login regardless of MSSV letter casing (lowercase vs uppercase)", async () => {
    const req = new Request("https://example.com/api/auth/student-login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        planCode: "ksnk-261209-aa11",
        mssv: "y23a001",
        password: "SV2026",
      }),
    });

    const res = await studentLoginHandler(req);
    const body = (await res.json()) as {
      ok: boolean;
      data: { student: { mssv: string; fullName: string } };
    };

    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.data.student.mssv).toBe("Y23A001");
    expect(body.data.student.fullName).toBe("Nguyễn Văn A");
  });
});
