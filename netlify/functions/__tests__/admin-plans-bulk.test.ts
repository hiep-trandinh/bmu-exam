import fs from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import bcrypt from "bcryptjs";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as schema from "../../../db/schema";

let pg: PGlite;
let testDb: ReturnType<typeof drizzle<typeof schema>>;
let adminId: string;
let draftPlanId: string;
let completedPlanId: string;
let existingStudent1Id: string;
let existingStudent2Id: string;

vi.mock("../_shared/db", () => ({
  getDb: () => testDb,
}));

vi.mock("../_shared/auth", () => ({
  requireAdmin: async () => ({
    sub: adminId,
    role: "admin",
    fullName: "Admin",
    username: "admin-test",
  }),
}));

import adminPlansHandler from "../admin-plans";

describe("admin-plans bulk add students", () => {
  beforeAll(async () => {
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

    const [admin] = await testDb
      .insert(schema.users)
      .values({
        username: "admin-bulk-test",
        fullName: "Admin Bulk",
        role: "admin",
        passwordHash: await bcrypt.hash("AdminPass123", 4),
        isActive: true,
      })
      .returning();
    adminId = admin.id;

    const [exam] = await testDb
      .insert(schema.exams)
      .values({
        title: "Đề test",
        totalQuestions: 1,
        maxScore: "10.00",
        status: "active",
        createdBy: adminId,
      })
      .returning();

    const [s1, s2] = await testDb
      .insert(schema.users)
      .values([
        { mssv: "0011001", fullName: "Sinh viên 1", className: "Y23A", role: "student", isActive: true },
        { mssv: "Y23B002", fullName: "Sinh viên 2", className: "Y23B", role: "student", isActive: true },
      ])
      .returning();
    existingStudent1Id = s1.id;
    existingStudent2Id = s2.id;

    const planHash = await bcrypt.hash("PLAN12", 4);
    const [draftPlan, completedPlan] = await testDb
      .insert(schema.examPlans)
      .values([
        {
          planCode: "KSNK-BULK-01",
          name: "Kế hoạch gom nhóm",
          examId: exam.id,
          roomName: "P101",
          durationMinutes: 45,
          planPasswordHash: planHash,
          status: "draft",
          createdBy: adminId,
        },
        {
          planCode: "KSNK-BULK-02",
          name: "Kế hoạch đã đóng",
          examId: exam.id,
          roomName: "P102",
          durationMinutes: 45,
          planPasswordHash: planHash,
          status: "completed",
          createdBy: adminId,
        },
      ])
      .returning();

    draftPlanId = draftPlan.id;
    completedPlanId = completedPlan.id;

    // Pre-assign student 1 to verify duplicate-skip behavior
    await testDb.insert(schema.examPlanStudents).values({
      examPlanId: draftPlanId,
      studentId: existingStudent1Id,
    });
  });

  afterAll(async () => {
    await pg?.close();
  });

  it("blocks bulk adding to completed/archived plans with 409 CONFLICT", async () => {
    const req = new Request(`https://example.com/api/admin/plans/${completedPlanId}/add-students-bulk`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ studentIds: [existingStudent1Id] }),
    });

    const res = await adminPlansHandler(req);
    expect(res.status).toBe(409);
  });

  it("bulk-adds students from studentIds, case-insensitive mssvs, and Excel with new accounts", async () => {
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet("SV");
    sheet.addRow(["MSSV", "Họ và tên", "Lớp", "Email", "Mật khẩu"]);
    sheet.addRow(["0011003", "Sinh viên Excel Mới", "Y23C", "excel3@bmu.edu.vn", "MK2026"]);
    const excelBuf = Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer);

    const req = new Request(`https://example.com/api/admin/plans/${draftPlanId}/add-students-bulk`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        studentIds: [existingStudent1Id],
        mssvs: ["y23b002", "UNKNOWN999"],
        fileBase64: excelBuf.toString("base64"),
      }),
    });

    const res = await adminPlansHandler(req);
    const body = (await res.json()) as {
      ok: boolean;
      data: {
        addedCount: number;
        alreadyInPlanCount: number;
        createdStudentsCount: number;
        notFoundMssvs: string[];
      };
    };

    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.data).toEqual({
      addedCount: 2, // existingStudent2 + newly created Excel student
      alreadyInPlanCount: 1, // existingStudent1 was already in plan
      createdStudentsCount: 1,
      notFoundMssvs: ["UNKNOWN999"],
    });
    expect(existingStudent2Id).toBeTruthy();
  });
});
