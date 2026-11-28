import type { Config } from "@netlify/functions";
import { and, asc, eq, isNull } from "drizzle-orm";
import ExcelJS from "exceljs";
import {
  attemptAnswers,
  examAttempts,
  examPlans,
  examPlanStudents,
  users,
} from "../../db/schema";
import { requireAdmin } from "./_shared/auth";
import { getDb } from "./_shared/db";
import { buildAttemptResultDto } from "./_shared/finalize-attempt";
import { getSubPath, HttpError, jsonError, jsonOk } from "./_shared/http";
import { finalizeExpiredAttemptsForPlan } from "./admin-monitor";

export const config: Config = {
  path: "/api/admin/results/*",
};

const ATTEMPT_STATUS_VI: Record<string, string> = {
  not_started: "Chưa thi",
  in_progress: "Đang thi",
  submitted: "Đã nộp",
  auto_expired: "Hết giờ (tự nộp)",
  forced_by_admin: "Đóng kỳ thi",
};

export default async (req: Request): Promise<Response> => {
  try {
    await requireAdmin(req, ["admin", "proctor"]);
    const subPath = getSubPath(req, "/api/admin/results");
    const db = getDb();

    // GET /api/admin/results/:planId/export
    const exportMatch = subPath.match(/^\/([0-9a-fA-F-]{36})\/export$/);
    if (req.method === "GET" && exportMatch) {
      const planId = exportMatch[1];
      const [plan] = await db
        .select()
        .from(examPlans)
        .where(and(eq(examPlans.id, planId), isNull(examPlans.deletedAt)))
        .limit(1);
      if (!plan) {
        throw new HttpError(404, "NOT_FOUND", "Không tìm thấy kế hoạch thi.");
      }

      if (plan.status === "in_progress") {
        await finalizeExpiredAttemptsForPlan(db, planId);
      }

      const rows = await db
        .select({
          mssv: users.mssv,
          fullName: users.fullName,
          className: users.className,
          status: examAttempts.status,
          correctCount: examAttempts.correctCount,
          wrongCount: examAttempts.wrongCount,
          blankCount: examAttempts.blankCount,
          score: examAttempts.score,
          violationCount: examAttempts.violationCount,
          submittedAt: examAttempts.submittedAt,
        })
        .from(examPlanStudents)
        .innerJoin(users, eq(users.id, examPlanStudents.studentId))
        .leftJoin(
          examAttempts,
          and(
            eq(examAttempts.examPlanId, examPlanStudents.examPlanId),
            eq(examAttempts.studentId, examPlanStudents.studentId),
            isNull(examAttempts.deletedAt)
          )
        )
        .where(and(eq(examPlanStudents.examPlanId, planId), isNull(users.deletedAt)))
        .orderBy(asc(users.mssv));

      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet("BangDiem_KSNK");

      sheet.addRow([`BẢNG TỔNG HỢP KẾT QUẢ THI: ${plan.name}`]);
      sheet.addRow([`Mã kế hoạch: ${plan.planCode} | Phòng thi: ${plan.roomName}`]);
      sheet.addRow([]);
      const headerRow = sheet.addRow([
        "STT",
        "MSSV",
        "Họ và tên",
        "Lớp",
        "Trạng thái",
        "Số câu đúng",
        "Số câu sai",
        "Bỏ trống",
        "Điểm (thang 10)",
        "Số lần vi phạm",
        "Thời điểm nộp",
      ]);
      headerRow.font = { bold: true };
      sheet.getRow(1).font = { bold: true, size: 13 };

      sheet.columns = [
        { width: 6 },
        { width: 18 },
        { width: 28 },
        { width: 15 },
        { width: 18 },
        { width: 14 },
        { width: 14 },
        { width: 12 },
        { width: 16 },
        { width: 16 },
        { width: 22 },
      ];
      sheet.getColumn(2).numFmt = "@";
      sheet.getColumn(9).numFmt = "0.00";

      rows.forEach((r, index) => {
        const st = r.status ?? "not_started";
        const row = sheet.addRow([
          index + 1,
          String(r.mssv ?? ""),
          r.fullName,
          r.className ?? "",
          ATTEMPT_STATUS_VI[st] ?? st,
          r.correctCount ?? 0,
          r.wrongCount ?? 0,
          r.blankCount ?? 0,
          r.status && r.status !== "in_progress" ? Number(r.score ?? 0) : 0,
          r.violationCount ?? 0,
          r.submittedAt ? r.submittedAt.toLocaleString("vi-VN") : "",
        ]);
        row.getCell(2).numFmt = "@";
      });

      const buffer = await workbook.xlsx.writeBuffer();
      const safeFileName = `KetQua_${plan.planCode.replace(/[^a-zA-Z0-9_-]/g, "_")}.xlsx`;
      return new Response(buffer as ArrayBuffer, {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${safeFileName}"`,
        },
      });
    }

    // GET /api/admin/results/:planId/:attemptId
    const detailMatch = subPath.match(/^\/([0-9a-fA-F-]{36})\/([0-9a-fA-F-]{36})$/);
    if (req.method === "GET" && detailMatch) {
      const [, planId, attemptId] = detailMatch;
      const [plan] = await db
        .select()
        .from(examPlans)
        .where(and(eq(examPlans.id, planId), isNull(examPlans.deletedAt)))
        .limit(1);
      if (!plan || !plan.examSnapshot) {
        throw new HttpError(404, "NOT_FOUND", "Không tìm thấy kế hoạch thi hoặc snapshot đề.");
      }

      const [attempt] = await db
        .select()
        .from(examAttempts)
        .where(
          and(
            eq(examAttempts.id, attemptId),
            eq(examAttempts.examPlanId, planId),
            isNull(examAttempts.deletedAt)
          )
        )
        .limit(1);
      if (!attempt) {
        throw new HttpError(404, "NOT_FOUND", "Không tìm thấy bài thi của sinh viên.");
      }

      const [student] = await db
        .select({ mssv: users.mssv, fullName: users.fullName, className: users.className })
        .from(users)
        .where(eq(users.id, attempt.studentId))
        .limit(1);
      if (!student) {
        throw new HttpError(404, "NOT_FOUND", "Không tìm thấy sinh viên.");
      }

      const answers = await db
        .select()
        .from(attemptAnswers)
        .where(eq(attemptAnswers.attemptId, attempt.id));
      const answersMap = new Map(answers.map((a) => [a.questionId, a.selectedOptionId]));

      return jsonOk(
        buildAttemptResultDto({
          attempt,
          plan,
          student,
          snapshot: plan.examSnapshot,
          answersByQuestionId: answersMap,
        })
      );
    }

    // GET /api/admin/results/:planId
    const listMatch = subPath.match(/^\/([0-9a-fA-F-]{36})$/);
    if (req.method === "GET" && listMatch) {
      const planId = listMatch[1];
      const url = new URL(req.url);
      const search = (url.searchParams.get("search") ?? "").trim().toLowerCase();
      const statusFilter = (url.searchParams.get("status") ?? "").trim();
      const minViolations = Number(url.searchParams.get("minViolations") ?? "0") || 0;

      const [plan] = await db
        .select()
        .from(examPlans)
        .where(and(eq(examPlans.id, planId), isNull(examPlans.deletedAt)))
        .limit(1);
      if (!plan) {
        throw new HttpError(404, "NOT_FOUND", "Không tìm thấy kế hoạch thi.");
      }

      if (plan.status === "in_progress") {
        await finalizeExpiredAttemptsForPlan(db, planId);
      }

      const totalQuestions = plan.examSnapshot?.totalQuestions ?? 50;
      const rows = await db
        .select({
          attemptId: examAttempts.id,
          studentId: users.id,
          mssv: users.mssv,
          fullName: users.fullName,
          className: users.className,
          status: examAttempts.status,
          correctCount: examAttempts.correctCount,
          wrongCount: examAttempts.wrongCount,
          blankCount: examAttempts.blankCount,
          score: examAttempts.score,
          violationCount: examAttempts.violationCount,
          submittedAt: examAttempts.submittedAt,
        })
        .from(examPlanStudents)
        .innerJoin(users, eq(users.id, examPlanStudents.studentId))
        .leftJoin(
          examAttempts,
          and(
            eq(examAttempts.examPlanId, examPlanStudents.examPlanId),
            eq(examAttempts.studentId, examPlanStudents.studentId),
            isNull(examAttempts.deletedAt)
          )
        )
        .where(and(eq(examPlanStudents.examPlanId, planId), isNull(users.deletedAt)))
        .orderBy(asc(users.mssv));

      const filtered = rows
        .map((r) => ({
          attemptId: r.attemptId,
          studentId: r.studentId,
          mssv: r.mssv ?? "",
          fullName: r.fullName,
          className: r.className,
          status: (r.status ?? "not_started") as "not_started" | "in_progress" | "submitted" | "auto_expired" | "forced_by_admin",
          correctCount: r.correctCount ?? 0,
          wrongCount: r.wrongCount ?? 0,
          blankCount: r.blankCount ?? totalQuestions,
          totalQuestions,
          score: Number(r.score ?? 0),
          violationCount: r.violationCount ?? 0,
          submittedAt: r.submittedAt?.toISOString() ?? null,
        }))
        .filter((item) => {
          if (search) {
            const matchMssv = item.mssv.toLowerCase().includes(search);
            const matchName = item.fullName.toLowerCase().includes(search);
            if (!matchMssv && !matchName) return false;
          }
          if (statusFilter && item.status !== statusFilter) return false;
          if (minViolations > 0 && item.violationCount < minViolations) return false;
          return true;
        });

      return jsonOk({
        plan: {
          id: plan.id,
          planCode: plan.planCode,
          name: plan.name,
          roomName: plan.roomName,
          status: plan.status,
          totalQuestions,
        },
        results: filtered,
      });
    }

    throw new HttpError(404, "NOT_FOUND", "Đường dẫn API không tồn tại.");
  } catch (err) {
    return jsonError(err);
  }
};
