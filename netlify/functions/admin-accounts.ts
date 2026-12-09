import crypto from "node:crypto";
import type { Config } from "@netlify/functions";
import bcrypt from "bcryptjs";
import { and, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { examPlans, examPlanStudents, users } from "../../db/schema";
import { requireAdmin } from "./_shared/auth";
import { recordAuditLog } from "./_shared/audit";
import { getDb, type DbClient } from "./_shared/db";
import { getSubPath, HttpError, jsonError, jsonOk, parseJsonBody } from "./_shared/http";

export const config: Config = {
  path: ["/api/admin/accounts", "/api/admin/accounts/*"],
};

export const createAdminAccountSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, "Tên đăng nhập tối thiểu 3 ký tự.")
    .max(100, "Tên đăng nhập tối đa 100 ký tự.")
    .refine((v) => !/\s/.test(v), "Tên đăng nhập không được chứa khoảng trắng."),
  fullName: z.string().trim().min(1, "Họ và tên là bắt buộc.").max(200),
  email: z.string().trim().email("Email không hợp lệ.").nullable().optional().or(z.literal("")),
  role: z.enum(["admin", "proctor"]).optional().default("admin"),
  password: z.string().min(8, "Mật khẩu tài khoản quản trị tối thiểu 8 ký tự.").max(100),
});

const updateAdminAccountSchema = z.object({
  fullName: z.string().trim().min(1).max(200).optional(),
  email: z.string().trim().email("Email không hợp lệ.").nullable().optional().or(z.literal("")),
  role: z.enum(["admin", "proctor"]).optional(),
  isActive: z.boolean().optional(),
  password: z.string().min(8, "Mật khẩu mới tối thiểu 8 ký tự.").max(100).optional(),
});

const resetAllAdminsSchema = z.object({
  newPassword: z
    .string()
    .trim()
    .min(8, "Mật khẩu mới cho Admin tối thiểu 8 ký tự.")
    .max(100)
    .optional()
    .or(z.literal("")),
});

const resetAllStudentsSchema = z.object({
  planId: z.string().uuid().nullable().optional(),
  newPassword: z
    .string()
    .trim()
    .min(4, "Mật khẩu mới cho Sinh viên tối thiểu 4 ký tự.")
    .max(50)
    .optional()
    .or(z.literal("")),
});

function generateReadablePassword(length: number): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  const bytes = crypto.randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

export default async (req: Request): Promise<Response> => {
  try {
    const currentAdmin = await requireAdmin(req, ["admin"]);
    const subPath = getSubPath(req, "/api/admin/accounts");
    const db = getDb();

    // GET /api/admin/accounts
    if (req.method === "GET" && subPath === "/") {
      const [accountRows, studentCountRes, activePlans] = await Promise.all([
        db
          .select({
            id: users.id,
            username: users.username,
            fullName: users.fullName,
            email: users.email,
            role: users.role,
            isActive: users.isActive,
            createdAt: users.createdAt,
          })
          .from(users)
          .where(and(inArray(users.role, ["admin", "proctor"]), isNull(users.deletedAt)))
          .orderBy(desc(users.createdAt)),
        db
          .select({ total: sql<number>`count(*)::int` })
          .from(users)
          .where(and(eq(users.role, "student"), isNull(users.deletedAt))),
        db
          .select({
            id: examPlans.id,
            planCode: examPlans.planCode,
            name: examPlans.name,
            status: examPlans.status,
          })
          .from(examPlans)
          .where(and(ne(examPlans.status, "archived"), isNull(examPlans.deletedAt)))
          .orderBy(desc(examPlans.createdAt)),
      ]);

      return jsonOk({
        accounts: accountRows.map((a) => ({
          id: a.id,
          username: a.username ?? "",
          fullName: a.fullName,
          email: a.email,
          role: a.role === "proctor" ? "proctor" : "admin",
          isActive: a.isActive,
          createdAt: a.createdAt.toISOString(),
        })),
        totalStudentsCount: studentCountRes[0]?.total ?? 0,
        activePlans,
      });
    }

    // POST /api/admin/accounts — Cấp thêm tài khoản Admin/Proctor mới
    if (req.method === "POST" && subPath === "/") {
      const body = await parseJsonBody<unknown>(req);
      const parsed = createAdminAccountSchema.safeParse(body);
      if (!parsed.success) {
        throw new HttpError(
          400,
          "VALIDATION_ERROR",
          parsed.error.issues[0]?.message ?? "Dữ liệu tài khoản không hợp lệ."
        );
      }

      const existing = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.username, parsed.data.username), isNull(users.deletedAt)))
        .limit(1);

      if (existing.length > 0) {
        throw new HttpError(
          409,
          "CONFLICT",
          `Tên đăng nhập "${parsed.data.username}" đã tồn tại.`
        );
      }

      const passwordHash = await bcrypt.hash(parsed.data.password, 10);
      const [created] = await db
        .insert(users)
        .values({
          username: parsed.data.username,
          fullName: parsed.data.fullName,
          email: parsed.data.email || null,
          role: parsed.data.role,
          passwordHash,
          isActive: true,
        })
        .returning();

      await recordAuditLog(db, {
        actorId: currentAdmin.sub,
        action: "ADMIN_ACCOUNT_CREATE",
        targetType: "user",
        targetId: created.id,
        metadata: { username: created.username, role: created.role },
      });

      return jsonOk(
        {
          account: {
            id: created.id,
            username: created.username ?? "",
            fullName: created.fullName,
            email: created.email,
            role: created.role === "proctor" ? "proctor" : "admin",
            isActive: created.isActive,
            createdAt: created.createdAt.toISOString(),
          },
        },
        201
      );
    }

    // POST /api/admin/accounts/reset-all-admins
    if (req.method === "POST" && subPath === "/reset-all-admins") {
      const body = await parseJsonBody<unknown>(req).catch(() => ({}));
      const parsed = resetAllAdminsSchema.safeParse(body);
      if (!parsed.success) {
        throw new HttpError(
          400,
          "VALIDATION_ERROR",
          parsed.error.issues[0]?.message ?? "Mật khẩu không hợp lệ."
        );
      }

      const plainPassword =
        parsed.data.newPassword && parsed.data.newPassword.length >= 8
          ? parsed.data.newPassword
          : generateReadablePassword(10);
      const passwordHash = await bcrypt.hash(plainPassword, 10);

      const updatedCount = await db.transaction(async (tx) => {
        const updated = await tx
          .update(users)
          .set({ passwordHash, updatedAt: new Date() })
          .where(and(inArray(users.role, ["admin", "proctor"]), isNull(users.deletedAt)))
          .returning({ id: users.id });

        await recordAuditLog(tx as unknown as DbClient, {
          actorId: currentAdmin.sub,
          action: "ADMIN_BULK_RESET_PASSWORDS",
          targetType: "user",
          metadata: { updatedCount: updated.length },
        });

        return updated.length;
      });

      return jsonOk({ updatedCount, plainPassword });
    }

    // POST /api/admin/accounts/reset-all-students
    if (req.method === "POST" && subPath === "/reset-all-students") {
      const body = await parseJsonBody<unknown>(req).catch(() => ({}));
      const parsed = resetAllStudentsSchema.safeParse(body);
      if (!parsed.success) {
        throw new HttpError(
          400,
          "VALIDATION_ERROR",
          parsed.error.issues[0]?.message ?? "Mật khẩu sinh viên không hợp lệ."
        );
      }

      const plainPassword =
        parsed.data.newPassword && parsed.data.newPassword.length >= 4
          ? parsed.data.newPassword
          : generateReadablePassword(6).toUpperCase();
      const passwordHash = await bcrypt.hash(plainPassword, 10);
      const targetPlanId = parsed.data.planId ?? null;

      const outcome = await db.transaction(async (tx) => {
        let updatedPlansCount = 0;
        let updatedStudentsCount = 0;

        if (targetPlanId) {
          const updatedPlans = await tx
            .update(examPlans)
            .set({ planPasswordHash: passwordHash, updatedAt: new Date() })
            .where(
              and(
                eq(examPlans.id, targetPlanId),
                ne(examPlans.status, "archived"),
                isNull(examPlans.deletedAt)
              )
            )
            .returning({ id: examPlans.id });

          if (updatedPlans.length === 0) {
            throw new HttpError(
              404,
              "NOT_FOUND",
              "Không tìm thấy kế hoạch thi hoặc kế hoạch đã lưu trữ."
            );
          }

          await tx
            .update(examPlanStudents)
            .set({ overridePasswordHash: null })
            .where(eq(examPlanStudents.examPlanId, targetPlanId));

          const memberCount = await tx
            .select({ count: sql<number>`count(*)::int` })
            .from(examPlanStudents)
            .where(eq(examPlanStudents.examPlanId, targetPlanId));

          updatedPlansCount = updatedPlans.length;
          updatedStudentsCount = memberCount[0]?.count ?? 0;
        } else {
          const updatedPlans = await tx
            .update(examPlans)
            .set({ planPasswordHash: passwordHash, updatedAt: new Date() })
            .where(and(ne(examPlans.status, "archived"), isNull(examPlans.deletedAt)))
            .returning({ id: examPlans.id });

          await tx.update(examPlanStudents).set({ overridePasswordHash: null });

          const updatedStudents = await tx
            .update(users)
            .set({ passwordHash, updatedAt: new Date() })
            .where(and(eq(users.role, "student"), isNull(users.deletedAt)))
            .returning({ id: users.id });

          updatedPlansCount = updatedPlans.length;
          updatedStudentsCount = updatedStudents.length;
        }

        await recordAuditLog(tx as unknown as DbClient, {
          actorId: currentAdmin.sub,
          action: "STUDENT_BULK_RESET_PASSWORDS",
          targetType: targetPlanId ? "exam_plan" : "user",
          targetId: targetPlanId,
          metadata: { targetPlanId, updatedPlansCount, updatedStudentsCount },
        });

        return { updatedPlansCount, updatedStudentsCount };
      });

      return jsonOk({ ...outcome, plainPassword });
    }

    // DELETE /api/admin/accounts/:id
    const idMatch = subPath.match(/^\/([0-9a-fA-F-]{36})$/);
    if (req.method === "DELETE" && idMatch) {
      const targetId = idMatch[1];
      if (targetId === currentAdmin.sub) {
        throw new HttpError(
          400,
          "VALIDATION_ERROR",
          "Không thể tự xóa tài khoản quản trị đang đăng nhập."
        );
      }

      const [existing] = await db
        .select({
          id: users.id,
          username: users.username,
          fullName: users.fullName,
          role: users.role,
        })
        .from(users)
        .where(
          and(
            eq(users.id, targetId),
            inArray(users.role, ["admin", "proctor"]),
            isNull(users.deletedAt)
          )
        )
        .limit(1);

      if (!existing) {
        throw new HttpError(404, "NOT_FOUND", "Không tìm thấy tài khoản quản trị.");
      }

      const now = new Date();
      await db
        .update(users)
        .set({ deletedAt: now, isActive: false, updatedAt: now })
        .where(eq(users.id, targetId));

      await recordAuditLog(db, {
        actorId: currentAdmin.sub,
        action: "ADMIN_ACCOUNT_DELETE",
        targetType: "user",
        targetId,
        metadata: {
          username: existing.username,
          fullName: existing.fullName,
          role: existing.role,
        },
      });

      return jsonOk({ deleted: true, accountId: targetId });
    }

    // PATCH /api/admin/accounts/:id
    if (req.method === "PATCH" && idMatch) {
      const targetId = idMatch[1];
      const body = await parseJsonBody<unknown>(req);
      const parsed = updateAdminAccountSchema.safeParse(body);
      if (!parsed.success) {
        throw new HttpError(
          400,
          "VALIDATION_ERROR",
          parsed.error.issues[0]?.message ?? "Dữ liệu cập nhật không hợp lệ."
        );
      }

      if (targetId === currentAdmin.sub && parsed.data.isActive === false) {
        throw new HttpError(
          400,
          "VALIDATION_ERROR",
          "Không thể tự khóa tài khoản quản trị đang đăng nhập."
        );
      }

      const [existing] = await db
        .select()
        .from(users)
        .where(
          and(
            eq(users.id, targetId),
            inArray(users.role, ["admin", "proctor"]),
            isNull(users.deletedAt)
          )
        )
        .limit(1);

      if (!existing) {
        throw new HttpError(404, "NOT_FOUND", "Không tìm thấy tài khoản quản trị.");
      }

      const newHash = parsed.data.password
        ? await bcrypt.hash(parsed.data.password, 10)
        : existing.passwordHash;

      const [updated] = await db
        .update(users)
        .set({
          fullName: parsed.data.fullName ?? existing.fullName,
          email: parsed.data.email !== undefined ? parsed.data.email || null : existing.email,
          role: parsed.data.role ?? existing.role,
          isActive: parsed.data.isActive !== undefined ? parsed.data.isActive : existing.isActive,
          passwordHash: newHash,
          updatedAt: new Date(),
        })
        .where(eq(users.id, targetId))
        .returning();

      await recordAuditLog(db, {
        actorId: currentAdmin.sub,
        action: "ADMIN_ACCOUNT_UPDATE",
        targetType: "user",
        targetId,
        metadata: {
          username: updated.username,
          role: updated.role,
          isActive: updated.isActive,
          passwordChanged: Boolean(parsed.data.password),
        },
      });

      return jsonOk({
        account: {
          id: updated.id,
          username: updated.username ?? "",
          fullName: updated.fullName,
          email: updated.email,
          role: updated.role === "proctor" ? "proctor" : "admin",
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
