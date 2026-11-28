import crypto from "node:crypto";
import type { Config } from "@netlify/functions";
import bcrypt from "bcryptjs";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { examAttempts, examPlans, examPlanStudents, users } from "../../db/schema";
import {
  buildAuthCookie,
  signStudentToken,
  STUDENT_COOKIE_NAME,
} from "./_shared/auth";
import { getDb } from "./_shared/db";
import { HttpError, jsonError, jsonOk, parseJsonBody } from "./_shared/http";

export const config: Config = {
  path: "/api/auth/student-login",
};

const studentLoginSchema = z.object({
  planCode: z.string().trim().optional(),
  mssv: z.string().trim().min(1, "Vui lòng nhập mã số sinh viên (MSSV)."),
  password: z.string().min(1, "Vui lòng nhập mật khẩu thi."),
});

export default async (req: Request): Promise<Response> => {
  if (req.method !== "POST") {
    return jsonError(new HttpError(405, "METHOD_NOT_ALLOWED", "Phương thức không được hỗ trợ."));
  }

  try {
    const body = await parseJsonBody<unknown>(req);
    const parsed = studentLoginSchema.safeParse(body);
    if (!parsed.success) {
      throw new HttpError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.");
    }

    const db = getDb();
    const [student] = await db
      .select()
      .from(users)
      .where(and(eq(users.mssv, parsed.data.mssv), eq(users.role, "student"), isNull(users.deletedAt)))
      .limit(1);

    if (!student) {
      throw new HttpError(401, "UNAUTHORIZED", "MSSV hoặc mật khẩu thi không đúng.");
    }
    if (!student.isActive) {
      throw new HttpError(403, "FORBIDDEN", "Tài khoản sinh viên đang bị khóa. Vui lòng liên hệ giám thị.");
    }

    let planRow: typeof examPlans.$inferSelect | undefined;
    let planStudentRow: typeof examPlanStudents.$inferSelect | undefined;

    const requestedPlanCode = parsed.data.planCode?.trim();
    if (requestedPlanCode) {
      const [foundPlan] = await db
        .select()
        .from(examPlans)
        .where(and(eq(examPlans.planCode, requestedPlanCode), isNull(examPlans.deletedAt)))
        .limit(1);
      if (!foundPlan) {
        throw new HttpError(404, "NOT_FOUND", `Không tìm thấy kế hoạch thi "${requestedPlanCode}".`);
      }

      const [foundMember] = await db
        .select()
        .from(examPlanStudents)
        .where(
          and(
            eq(examPlanStudents.examPlanId, foundPlan.id),
            eq(examPlanStudents.studentId, student.id)
          )
        )
        .limit(1);
      if (!foundMember) {
        throw new HttpError(403, "FORBIDDEN", "MSSV của bạn không thuộc danh sách kế hoạch thi này.");
      }
      planRow = foundPlan;
      planStudentRow = foundMember;
    } else {
      const openPlans = await db
        .select({
          plan: examPlans,
          member: examPlanStudents,
        })
        .from(examPlanStudents)
        .innerJoin(examPlans, eq(examPlans.id, examPlanStudents.examPlanId))
        .where(
          and(
            eq(examPlanStudents.studentId, student.id),
            inArray(examPlans.status, ["in_progress", "paused"]),
            isNull(examPlans.deletedAt)
          )
        );

      if (openPlans.length === 0) {
        throw new HttpError(
          403,
          "FORBIDDEN",
          "Hiện không có kế hoạch thi nào đang mở cho MSSV của bạn. Vui lòng quét mã QR phòng thi hoặc nhập mã kế hoạch."
        );
      }
      if (openPlans.length > 1) {
        throw new HttpError(
          400,
          "VALIDATION_ERROR",
          "Bạn đang thuộc nhiều kế hoạch thi đang mở. Vui lòng nhập Mã kế hoạch thi hoặc quét mã QR phòng thi."
        );
      }
      planRow = openPlans[0].plan;
      planStudentRow = openPlans[0].member;
    }

    const [existingAttempt] = await db
      .select()
      .from(examAttempts)
      .where(
        and(
          eq(examAttempts.examPlanId, planRow.id),
          eq(examAttempts.studentId, student.id),
          isNull(examAttempts.deletedAt)
        )
      )
      .limit(1);

    const canEnterCompleted = planRow.status === "completed" && Boolean(existingAttempt);
    if (planRow.status !== "in_progress" && planRow.status !== "paused" && !canEnterCompleted) {
      throw new HttpError(403, "FORBIDDEN", "Kế hoạch thi chưa được mở hoặc đã đóng.");
    }

    const passwordHashToCheck = planStudentRow.overridePasswordHash ?? planRow.planPasswordHash;
    const validPassword = await bcrypt.compare(parsed.data.password, passwordHashToCheck);
    if (!validPassword) {
      throw new HttpError(401, "UNAUTHORIZED", "MSSV hoặc mật khẩu thi không đúng.");
    }

    const sessionToken = crypto.randomUUID();
    if (existingAttempt && existingAttempt.status === "in_progress") {
      await db
        .update(examAttempts)
        .set({ activeSessionToken: sessionToken, lastSyncAt: new Date() })
        .where(eq(examAttempts.id, existingAttempt.id));
    }

    const token = await signStudentToken({
      sub: student.id,
      role: "student",
      mssv: student.mssv ?? parsed.data.mssv,
      fullName: student.fullName,
      className: student.className,
      planId: planRow.id,
      sid: sessionToken,
    });

    const attemptState = !existingAttempt
      ? "not_started"
      : existingAttempt.status === "in_progress"
        ? "in_progress"
        : "completed";

    const cookie = buildAuthCookie(STUDENT_COOKIE_NAME, token, 60 * 60 * 6);
    return jsonOk(
      {
        student: {
          id: student.id,
          mssv: student.mssv ?? "",
          fullName: student.fullName,
          className: student.className,
        },
        plan: {
          id: planRow.id,
          planCode: planRow.planCode,
          name: planRow.name,
          roomName: planRow.roomName,
          durationMinutes: planRow.durationMinutes,
          totalQuestions: planRow.examSnapshot?.totalQuestions ?? 50,
          status: planRow.status,
        },
        attemptState,
      },
      200,
      { "Set-Cookie": cookie }
    );
  } catch (err) {
    return jsonError(err);
  }
};
