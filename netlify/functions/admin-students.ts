import type { Config } from "@netlify/functions";
import { and, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { users } from "../../db/schema";
import { validateStudentImportRows } from "../../src/shared/excel-validators";
import { requireAdmin } from "./_shared/auth";
import { recordAuditLog } from "./_shared/audit";
import { getDb } from "./_shared/db";
import { parseStudentsExcelBase64 } from "./_shared/excel";
import { getSubPath, HttpError, jsonError, jsonOk, parseJsonBody } from "./_shared/http";

export const config: Config = {
  path: ["/api/admin/students", "/api/admin/students/*"],
};

const createStudentSchema = z.object({
  mssv: z
    .string()
    .trim()
    .min(1, "MSSV là bắt buộc.")
    .max(50, "MSSV tối đa 50 ký tự.")
    .refine((val) => !/\s/.test(val), "MSSV không được chứa khoảng trắng."),
  fullName: z.string().trim().min(1, "Họ và tên là bắt buộc.").max(200),
  className: z.string().trim().max(100).nullable().optional(),
  email: z.string().trim().email("Email không hợp lệ.").nullable().optional().or(z.literal("")),
});

const updateStudentSchema = z.object({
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
});

const importCommitSchema = z.object({
  rows: z
    .array(
      z.object({
        rowNumber: z.number().int().positive(),
        mssv: z.string().trim().min(1).max(50),
        fullName: z.string().trim().min(1).max(200),
        className: z.string().trim().max(100).nullable().optional(),
        email: z.string().trim().max(255).nullable().optional(),
      })
    )
    .min(1, "Danh sách import không được trống."),
  updateExisting: z.boolean().optional().default(true),
});

export default async (req: Request): Promise<Response> => {
  try {
    const admin = await requireAdmin(req, ["admin"]);
    const subPath = getSubPath(req, "/api/admin/students");
    const db = getDb();

    if (req.method === "GET" && subPath === "/") {
      const url = new URL(req.url);
      const search = (url.searchParams.get("search") ?? "").trim();
      const page = Math.max(1, Number(url.searchParams.get("page") ?? "1") || 1);
      const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit") ?? "50") || 50));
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
        students: rows.map((r) => ({
          id: r.id,
          mssv: r.mssv ?? "",
          fullName: r.fullName,
          className: r.className,
          email: r.email,
          isActive: r.isActive,
          createdAt: r.createdAt.toISOString(),
        })),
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
        .where(and(eq(users.mssv, parsed.data.mssv), isNull(users.deletedAt)))
        .limit(1);

      if (existing.length > 0) {
        throw new HttpError(409, "CONFLICT", `MSSV "${parsed.data.mssv}" đã tồn tại trong hệ thống.`);
      }

      const [created] = await db
        .insert(users)
        .values({
          mssv: parsed.data.mssv,
          fullName: parsed.data.fullName,
          className: parsed.data.className || null,
          email: parsed.data.email || null,
          role: "student",
          isActive: true,
        })
        .returning();

      await recordAuditLog(db, {
        actorId: admin.sub,
        action: "STUDENT_CREATE",
        targetType: "user",
        targetId: created.id,
        metadata: { mssv: created.mssv, fullName: created.fullName },
      });

      return jsonOk(
        {
          student: {
            id: created.id,
            mssv: created.mssv ?? "",
            fullName: created.fullName,
            className: created.className,
            email: created.email,
            isActive: created.isActive,
            createdAt: created.createdAt.toISOString(),
          },
        },
        201
      );
    }

    if (req.method === "POST" && subPath === "/import-preview") {
      const body = await parseJsonBody<{ fileBase64?: string }>(req);
      if (!body.fileBase64) {
        throw new HttpError(400, "VALIDATION_ERROR", "Thiếu nội dung file Excel.");
      }

      const parsed = await parseStudentsExcelBase64(body.fileBase64);
      const mssvList = parsed.validRows.map((r) => r.mssv);

      const existingRows =
        mssvList.length > 0
          ? await db
              .select({ mssv: users.mssv })
              .from(users)
              .where(and(inArray(users.mssv, mssvList), isNull(users.deletedAt)))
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
        }))
      );

      if (revalidated.errorRows.length > 0 || revalidated.duplicateInFileRows.length > 0) {
        throw new HttpError(400, "VALIDATION_ERROR", "Danh sách xác nhận vẫn còn dòng lỗi hoặc trùng MSSV.");
      }

      const result = await db.transaction(async (tx) => {
        const mssvs = revalidated.validRows.map((r) => r.mssv);
        const existing =
          mssvs.length > 0
            ? await tx
                .select({ id: users.id, mssv: users.mssv })
                .from(users)
                .where(and(inArray(users.mssv, mssvs), isNull(users.deletedAt)))
            : [];
        const existingMap = new Map(existing.map((e) => [(e.mssv ?? "").toLowerCase(), e.id]));

        let insertedCount = 0;
        let updatedCount = 0;
        let skippedCount = 0;

        for (const row of revalidated.validRows) {
          const existingId = existingMap.get(row.mssv.toLowerCase());
          if (existingId) {
            if (parsed.data.updateExisting) {
              await tx
                .update(users)
                .set({
                  fullName: row.fullName,
                  className: row.className,
                  email: row.email,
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

    const idMatch = subPath.match(/^\/([0-9a-fA-F-]{36})$/);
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

      if (parsed.data.mssv && parsed.data.mssv !== existing.mssv) {
        const dup = await db
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.mssv, parsed.data.mssv), isNull(users.deletedAt)))
          .limit(1);
        if (dup.length > 0) {
          throw new HttpError(409, "CONFLICT", `MSSV "${parsed.data.mssv}" đã thuộc về sinh viên khác.`);
        }
      }

      const [updated] = await db
        .update(users)
        .set({
          mssv: parsed.data.mssv ?? existing.mssv,
          fullName: parsed.data.fullName ?? existing.fullName,
          className: parsed.data.className !== undefined ? parsed.data.className : existing.className,
          email: parsed.data.email !== undefined ? parsed.data.email || null : existing.email,
          isActive: parsed.data.isActive !== undefined ? parsed.data.isActive : existing.isActive,
          updatedAt: new Date(),
        })
        .where(eq(users.id, studentId))
        .returning();

      await recordAuditLog(db, {
        actorId: admin.sub,
        action: "STUDENT_UPDATE",
        targetType: "user",
        targetId: studentId,
        metadata: parsed.data,
      });

      return jsonOk({
        student: {
          id: updated.id,
          mssv: updated.mssv ?? "",
          fullName: updated.fullName,
          className: updated.className,
          email: updated.email,
          isActive: updated.isActive,
          createdAt: updated.createdAt.toISOString(),
        },
      });
    }

    throw new HttpError(404, "NOT_FOUND", "Đường dẫn API không tồn tại.");
  } catch (err) {
    return jsonError(err);
  }
};
