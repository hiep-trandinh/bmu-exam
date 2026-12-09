import type { Config } from "@netlify/functions";
import bcrypt from "bcryptjs";
import { and, desc, eq, ilike, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { examAttempts, examPlans, examPlanStudents, users } from "../../db/schema";
import { validateStudentImportRows } from "../../src/shared/excel-validators";
import { requireAdmin } from "./_shared/auth";
import { recordAuditLog } from "./_shared/audit";
import { getDb, type DbClient } from "./_shared/db";
import { parseStudentsExcelBase64 } from "./_shared/excel";
import { getSubPath, HttpError, jsonError, jsonOk, parseJsonBody } from "./_shared/http";

export const config: Config = {
  path: ["/api/admin/students", "/api/admin/students/*"],
};

const studentPasswordSchema = z
  .string()
  .trim()
  .min(4, "Mật khẩu sinh viên tối thiểu 4 ký tự.")
  .max(50, "Mật khẩu sinh viên tối đa 50 ký tự.")
  .optional()
  .or(z.literal(""));

export const createStudentSchema = z.object({
  mssv: z
    .string()
    .trim()
    .min(1, "MSSV là bắt buộc.")
    .max(50, "MSSV tối đa 50 ký tự.")
    .refine((val) => !/\s/.test(val), "MSSV không được chứa khoảng trắng."),
  fullName: z.string().trim().min(1, "Họ và tên là bắt buộc.").max(200),
  className: z.string().trim().max(100).nullable().optional(),
  email: z.string().trim().email("Email không hợp lệ.").nullable().optional().or(z.literal("")),
  password: studentPasswordSchema,
});

export const updateStudentSchema = z.object({
  mssv: z
    .string()
    .trim()
    .min(1)
    .max(50)
    .refine((val) => !/\s/.test(val), "MSSV không được chứa khoảng trắng.")
    .optional(),
  fullName: z.string().trim().min(1).max(200).optional(),
  className: z.string().trim().max(100).nullable().optional(),
  email: z.string().trim().email("Email không hợp lệ.").nullable().optional().or(z.literal("")),
  isActive: z.boolean().optional(),
  password: studentPasswordSchema,
});

function toStudentDto(row: {
  id: string;
  mssv: string | null;
  fullName: string;
  className: string | null;
  email: string | null;
  isActive: boolean;
  passwordHash: string | null;
  createdAt: Date;
}) {
  return {
    id: row.id,
    mssv: row.mssv ?? "",
    fullName: row.fullName,
    className: row.className,
    email: row.email,
    isActive: row.isActive,
    hasPassword: Boolean(row.passwordHash),
    createdAt: row.createdAt.toISOString(),
  };
}

const importCommitSchema = z.object({
  rows: z
    .array(
      z.object({
        rowNumber: z.number().int().positive(),
        mssv: z.string().trim().min(1).max(50),
        fullName: z.string().trim().min(1).max(200),
        className: z.string().trim().max(100).nullable().optional(),
        email: z.string().trim().max(255).nullable().optional(),
        password: studentPasswordSchema.nullable().optional(),
      })
    )
    .min(1, "Danh sách import không được trống."),
  updateExisting: z.boolean().optional().default(true),
});

export const bulkDeleteStudentsSchema = z.object({
  studentIds: z
    .array(z.string().uuid("Mã sinh viên không hợp lệ."))
    .min(1, "Vui lòng chọn ít nhất 1 sinh viên để xóa.")
    .max(200, "Chỉ được xóa tối đa 200 sinh viên mỗi lần."),
});

async function softDeleteStudents(
  db: DbClient,
  adminId: string,
  requestedIds: string[],
  isBulk: boolean
): Promise<{ deletedIds: string[]; deletedMssvs: string[] }> {
  const uniqueIds = [...new Set(requestedIds)];
  const existing = await db
    .select({ id: users.id, mssv: users.mssv, fullName: users.fullName })
    .from(users)
    .where(and(inArray(users.id, uniqueIds), eq(users.role, "student"), isNull(users.deletedAt)));

  if (existing.length === 0) {
    throw new HttpError(404, "NOT_FOUND", "Không tìm thấy sinh viên.");
  }

  const validIds = existing.map((s) => s.id);
  const studentMap = new Map(existing.map((s) => [s.id, s]));

  const [activeAttempts, activePlanAssignments] = await Promise.all([
    db
      .select({ studentId: examAttempts.studentId })
      .from(examAttempts)
      .where(
        and(
          inArray(examAttempts.studentId, validIds),
          eq(examAttempts.status, "in_progress"),
          isNull(examAttempts.deletedAt)
        )
      ),
    db
      .select({ studentId: examPlanStudents.studentId })
      .from(examPlanStudents)
      .innerJoin(examPlans, eq(examPlans.id, examPlanStudents.examPlanId))
      .where(
        and(
          inArray(examPlanStudents.studentId, validIds),
          inArray(examPlans.status, ["in_progress", "paused"]),
          isNull(examPlans.deletedAt)
        )
      ),
  ]);

  const blockedIds = new Set([
    ...activeAttempts.map((a) => a.studentId),
    ...activePlanAssignments.map((p) => p.studentId),
  ]);

  if (blockedIds.size > 0) {
    const blockedLabels = [...blockedIds]
      .map((id) => studentMap.get(id)?.mssv ?? id)
      .slice(0, 5)
      .join(", ");
    throw new HttpError(
      409,
      "CONFLICT",
      `Không thể xóa sinh viên đang tham gia kỳ thi đang diễn ra hoặc tạm dừng (${blockedLabels}).`
    );
  }

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ deletedAt: now, isActive: false, updatedAt: now })
      .where(inArray(users.id, validIds));

    const pendingAssignments = await tx
      .select({ id: examPlanStudents.id })
      .from(examPlanStudents)
      .innerJoin(examPlans, eq(examPlans.id, examPlanStudents.examPlanId))
      .where(
        and(
          inArray(examPlanStudents.studentId, validIds),
          inArray(examPlans.status, ["draft", "ready", "scheduled"])
        )
      );

    if (pendingAssignments.length > 0) {
      await tx
        .delete(examPlanStudents)
        .where(inArray(examPlanStudents.id, pendingAssignments.map((r) => r.id)));
    }

    await recordAuditLog(tx as unknown as DbClient, {
      actorId: adminId,
      action: isBulk ? "STUDENT_BULK_DELETE" : "STUDENT_DELETE",
      targetType: "user",
      targetId: !isBulk && validIds.length === 1 ? validIds[0] : null,
      metadata: {
        deletedCount: existing.length,
        mssvs: existing.map((s) => s.mssv ?? s.id),
      },
    });
  });

  return {
    deletedIds: validIds,
    deletedMssvs: existing.map((s) => s.mssv ?? s.id),
  };
}

export default async (req: Request): Promise<Response> => {
  try {
    const admin = await requireAdmin(req, ["admin"]);
    const subPath = getSubPath(req, "/api/admin/students");
    const db = getDb();

    if (req.method === "GET" && subPath === "/") {
      const url = new URL(req.url);
      const search = (url.searchParams.get("search") ?? "").trim();
      const page = Math.max(1, Number(url.searchParams.get("page") ?? "1") || 1);
      const limit = Math.min(2000, Math.max(1, Number(url.searchParams.get("limit") ?? "50") || 50));
      const offset = (page - 1) * limit;

      const baseCond = and(eq(users.role, "student"), isNull(users.deletedAt));
      const searchCond = search
        ? and(
            baseCond,
            or(ilike(users.mssv, `%${search}%`), ilike(users.fullName, `%${search}%`))
          )
        : baseCond;

      const [rows, countResult] = await Promise.all([
        db
          .select({
            id: users.id,
            mssv: users.mssv,
            fullName: users.fullName,
            className: users.className,
            email: users.email,
            isActive: users.isActive,
            passwordHash: users.passwordHash,
            createdAt: users.createdAt,
          })
          .from(users)
          .where(searchCond)
          .orderBy(desc(users.createdAt))
          .limit(limit)
          .offset(offset),
        db
          .select({ total: sql<number>`count(*)::int` })
          .from(users)
          .where(searchCond),
      ]);

      return jsonOk({
        students: rows.map(toStudentDto),
        total: countResult[0]?.total ?? 0,
        page,
        limit,
      });
    }

    if (req.method === "POST" && subPath === "/") {
      const body = await parseJsonBody<unknown>(req);
      const parsed = createStudentSchema.safeParse(body);
      if (!parsed.success) {
        throw new HttpError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.");
      }

      const existing = await db
        .select({ id: users.id })
        .from(users)
        .where(and(sql`lower(${users.mssv}) = lower(${parsed.data.mssv})`, isNull(users.deletedAt)))
        .limit(1);

      if (existing.length > 0) {
        throw new HttpError(409, "CONFLICT", `MSSV "${parsed.data.mssv}" đã tồn tại trong hệ thống.`);
      }

      const passwordHash =
        parsed.data.password && parsed.data.password.length >= 4
          ? await bcrypt.hash(parsed.data.password, 10)
          : null;

      const [created] = await db
        .insert(users)
        .values({
          mssv: parsed.data.mssv,
          fullName: parsed.data.fullName,
          className: parsed.data.className || null,
          email: parsed.data.email || null,
          passwordHash,
          role: "student",
          isActive: true,
        })
        .returning();

      await recordAuditLog(db, {
        actorId: admin.sub,
        action: "STUDENT_CREATE",
        targetType: "user",
        targetId: created.id,
        metadata: {
          mssv: created.mssv,
          fullName: created.fullName,
          hasPassword: Boolean(passwordHash),
        },
      });

      return jsonOk({ student: toStudentDto(created) }, 201);
    }

    if (req.method === "POST" && subPath === "/import-preview") {
      const body = await parseJsonBody<{ fileBase64?: string }>(req);
      if (!body.fileBase64) {
        throw new HttpError(400, "VALIDATION_ERROR", "Thiếu nội dung file Excel.");
      }

      const parsed = await parseStudentsExcelBase64(body.fileBase64);
      const mssvList = parsed.validRows.map((r) => r.mssv);

      const mssvLowerList = mssvList.map((m) => m.toLowerCase());
      const existingRows =
        mssvLowerList.length > 0
          ? await db
              .select({ mssv: users.mssv })
              .from(users)
              .where(and(inArray(sql`lower(${users.mssv})`, mssvLowerList), isNull(users.deletedAt)))
          : [];
      const existingSet = new Set(existingRows.map((r) => (r.mssv ?? "").toLowerCase()));

      const newValidRows = parsed.validRows.filter((r) => !existingSet.has(r.mssv.toLowerCase()));
      const existingInDbRows = parsed.validRows.filter((r) => existingSet.has(r.mssv.toLowerCase()));

      return jsonOk({
        validRows: newValidRows,
        existingInDbRows,
        duplicateInFileRows: parsed.duplicateInFileRows,
        errorRows: parsed.errorRows,
      });
    }

    if (req.method === "POST" && subPath === "/import-commit") {
      const body = await parseJsonBody<unknown>(req);
      const parsed = importCommitSchema.safeParse(body);
      if (!parsed.success) {
        throw new HttpError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.");
      }

      const revalidated = validateStudentImportRows(
        parsed.data.rows.map((r) => ({
          rowNumber: r.rowNumber,
          mssv: r.mssv,
          fullName: r.fullName,
          className: r.className ?? null,
          email: r.email ?? null,
          password: r.password ?? null,
        }))
      );

      if (revalidated.errorRows.length > 0 || revalidated.duplicateInFileRows.length > 0) {
        throw new HttpError(400, "VALIDATION_ERROR", "Danh sách xác nhận vẫn còn dòng lỗi hoặc trùng MSSV.");
      }

      const passwordHashCache = new Map<string, string>();
      for (const row of revalidated.validRows) {
        if (row.password && !passwordHashCache.has(row.password)) {
          passwordHashCache.set(row.password, await bcrypt.hash(row.password, 10));
        }
      }

      const result = await db.transaction(async (tx) => {
        const mssvLowers = revalidated.validRows.map((r) => r.mssv.toLowerCase());
        const existing =
          mssvLowers.length > 0
            ? await tx
                .select({ id: users.id, mssv: users.mssv })
                .from(users)
                .where(and(inArray(sql`lower(${users.mssv})`, mssvLowers), isNull(users.deletedAt)))
            : [];
        const existingMap = new Map(existing.map((e) => [(e.mssv ?? "").toLowerCase(), e.id]));

        let insertedCount = 0;
        let updatedCount = 0;
        let skippedCount = 0;

        for (const row of revalidated.validRows) {
          const existingId = existingMap.get(row.mssv.toLowerCase());
          const rowPasswordHash = row.password ? passwordHashCache.get(row.password) : undefined;
          if (existingId) {
            if (parsed.data.updateExisting) {
              await tx
                .update(users)
                .set({
                  fullName: row.fullName,
                  className: row.className,
                  email: row.email,
                  ...(rowPasswordHash ? { passwordHash: rowPasswordHash } : {}),
                  updatedAt: new Date(),
                })
                .where(eq(users.id, existingId));
              updatedCount++;
            } else {
              skippedCount++;
            }
          } else {
            await tx.insert(users).values({
              mssv: row.mssv,
              fullName: row.fullName,
              className: row.className,
              email: row.email,
              passwordHash: rowPasswordHash ?? null,
              role: "student",
              isActive: true,
            });
            insertedCount++;
          }
        }

        await recordAuditLog(tx as unknown as typeof db, {
          actorId: admin.sub,
          action: "STUDENT_IMPORT",
          targetType: "user",
          metadata: { insertedCount, updatedCount, skippedCount },
        });

        return { insertedCount, updatedCount, skippedCount };
      });

      return jsonOk(result);
    }

    if (req.method === "POST" && subPath === "/bulk-delete") {
      const body = await parseJsonBody<unknown>(req);
      const parsed = bulkDeleteStudentsSchema.safeParse(body);
      if (!parsed.success) {
        throw new HttpError(
          400,
          "VALIDATION_ERROR",
          parsed.error.issues[0]?.message ?? "Danh sách sinh viên không hợp lệ."
        );
      }

      const result = await softDeleteStudents(db, admin.sub, parsed.data.studentIds, true);
      return jsonOk({
        deletedCount: result.deletedIds.length,
        deletedIds: result.deletedIds,
      });
    }

    const idMatch = subPath.match(/^\/([0-9a-fA-F-]{36})$/);
    if (req.method === "DELETE" && idMatch) {
      const studentId = idMatch[1];
      await softDeleteStudents(db, admin.sub, [studentId], false);
      return jsonOk({ deleted: true, studentId });
    }

    if (req.method === "PATCH" && idMatch) {
      const studentId = idMatch[1];
      const body = await parseJsonBody<unknown>(req);
      const parsed = updateStudentSchema.safeParse(body);
      if (!parsed.success) {
        throw new HttpError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.");
      }

      const [existing] = await db
        .select()
        .from(users)
        .where(and(eq(users.id, studentId), eq(users.role, "student"), isNull(users.deletedAt)))
        .limit(1);
      if (!existing) {
        throw new HttpError(404, "NOT_FOUND", "Không tìm thấy sinh viên.");
      }

      if (parsed.data.mssv && parsed.data.mssv.toLowerCase() !== (existing.mssv ?? "").toLowerCase()) {
        const dup = await db
          .select({ id: users.id })
          .from(users)
          .where(
            and(
              sql`lower(${users.mssv}) = lower(${parsed.data.mssv})`,
              ne(users.id, studentId),
              isNull(users.deletedAt)
            )
          )
          .limit(1);
        if (dup.length > 0) {
          throw new HttpError(409, "CONFLICT", `MSSV "${parsed.data.mssv}" đã thuộc về sinh viên khác.`);
        }
      }

      const passwordHash =
        parsed.data.password && parsed.data.password.length >= 4
          ? await bcrypt.hash(parsed.data.password, 10)
          : existing.passwordHash;

      const [updated] = await db
        .update(users)
        .set({
          mssv: parsed.data.mssv ?? existing.mssv,
          fullName: parsed.data.fullName ?? existing.fullName,
          className: parsed.data.className !== undefined ? parsed.data.className : existing.className,
          email: parsed.data.email !== undefined ? parsed.data.email || null : existing.email,
          isActive: parsed.data.isActive !== undefined ? parsed.data.isActive : existing.isActive,
          passwordHash,
          updatedAt: new Date(),
        })
        .where(eq(users.id, studentId))
        .returning();

      await recordAuditLog(db, {
        actorId: admin.sub,
        action: "STUDENT_UPDATE",
        targetType: "user",
        targetId: studentId,
        metadata: {
          mssv: updated.mssv,
          fullName: updated.fullName,
          isActive: updated.isActive,
          passwordChanged: Boolean(parsed.data.password),
        },
      });

      return jsonOk({ student: toStudentDto(updated) });
    }

    throw new HttpError(404, "NOT_FOUND", "Đường dẫn API không tồn tại.");
  } catch (err) {
    return jsonError(err);
  }
};
