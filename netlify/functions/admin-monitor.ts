import crypto from "node:crypto";
import type { Config } from "@netlify/functions";
import bcrypt from "bcryptjs";
import { and, asc, desc, eq, ilike, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import {
  attemptAnswers,
  auditLogs,
  examAttempts,
  examPlans,
  examPlanStudents,
  examViolations,
  users,
} from "../../db/schema";
import { buildExamTimelineBuckets, computeSubmissionRate } from "../../src/shared/monitor-stats";
import { requireAdmin } from "./_shared/auth";
import { recordAuditLog } from "./_shared/audit";
import { getDb, type DbClient } from "./_shared/db";
import { finalizeAttempt } from "./_shared/finalize-attempt";
import { getSubPath, HttpError, jsonError, jsonOk, parseJsonBody } from "./_shared/http";

export const config: Config = {
  path: "/api/admin/monitor/*",
};

const addStudentDuringExamSchema = z.object({
  mssv: z
    .string()
    .trim()
    .min(1, "MSSV là bắt buộc.")
    .max(50)
    .refine((v) => !/\s/.test(v), "MSSV không được chứa khoảng trắng."),
  fullName: z.string().trim().max(200).optional(),
  className: z.string().trim().max(100).nullable().optional(),
  email: z.string().trim().email("Email không hợp lệ.").nullable().optional().or(z.literal("")),
  overridePassword: z.string().trim().min(4).max(50).optional(),
});

const resetSessionSchema = z.object({
  studentId: z.string().uuid(),
  newPassword: z.string().trim().min(4).max(50).optional(),
});

const extendTimeSchema = z.object({
  studentId: z.string().uuid(),
  extraMinutes: z.number().int().min(1, "Tối thiểu 1 phút.").max(60, "Tối đa 60 phút."),
  reason: z.string().trim().min(3, "Vui lòng nhập lý do gia hạn."),
});

const acknowledgeViolationSchema = z.object({
  proctorNote: z.string().trim().max(500),
});

export async function finalizeExpiredAttemptsForPlan(db: DbClient, planId: string) {
  const expired = await db
    .select({ id: examAttempts.id, expiresAt: examAttempts.expiresAt })
    .from(examAttempts)
    .where(
      and(
        eq(examAttempts.examPlanId, planId),
        eq(examAttempts.status, "in_progress"),
        isNull(examAttempts.deletedAt),
        lte(examAttempts.expiresAt, sql`NOW() - INTERVAL '5 seconds'`)
      )
    )
    .limit(100);

  for (const row of expired) {
    await finalizeAttempt(db, row.id, "auto_expired", row.expiresAt).catch(() => undefined);
  }
}

export default async (req: Request): Promise<Response> => {
  try {
    const admin = await requireAdmin(req, ["admin", "proctor"]);
    const subPath = getSubPath(req, "/api/admin/monitor");
    const db = getDb();

    // GET /api/admin/monitor/audit-logs?planId=&action=&search=&limit=100
    if (req.method === "GET" && subPath === "/audit-logs") {
      const url = new URL(req.url);
      const planId = (url.searchParams.get("planId") ?? "").trim();
      const actionFilter = (url.searchParams.get("action") ?? "").trim();
      const search = (url.searchParams.get("search") ?? "").trim();
      const limit = Math.min(200, Math.max(10, Number(url.searchParams.get("limit") ?? "100") || 100));

      const conditions = [];
      if (planId) {
        const planAttempts = await db
          .select({ id: examAttempts.id })
          .from(examAttempts)
          .where(eq(examAttempts.examPlanId, planId));
        const attemptIds = planAttempts.map((a) => a.id);
        if (attemptIds.length > 0) {
          conditions.push(or(eq(auditLogs.targetId, planId), inArray(auditLogs.targetId, attemptIds)));
        } else {
          conditions.push(eq(auditLogs.targetId, planId));
        }
      }
      if (actionFilter) {
        conditions.push(eq(auditLogs.action, actionFilter));
      }
      if (search) {
        conditions.push(
          or(
            ilike(users.fullName, `%${search}%`),
            ilike(users.username, `%${search}%`),
            ilike(auditLogs.action, `%${search}%`),
            ilike(auditLogs.reason, `%${search}%`)
          )
        );
      }

      const rows = await db
        .select({
          id: auditLogs.id,
          actorId: auditLogs.actorId,
          actorName: users.fullName,
          actorUsername: users.username,
          actorRole: users.role,
          action: auditLogs.action,
          targetType: auditLogs.targetType,
          targetId: auditLogs.targetId,
          reason: auditLogs.reason,
          metadata: auditLogs.metadata,
          createdAt: auditLogs.createdAt,
        })
        .from(auditLogs)
        .innerJoin(users, eq(users.id, auditLogs.actorId))
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(auditLogs.createdAt))
        .limit(limit);

      return jsonOk({
        logs: rows.map((r) => ({
          ...r,
          createdAt: r.createdAt.toISOString(),
        })),
      });
    }

    // PATCH /api/admin/monitor/violations/:violationId/acknowledge
    const ackMatch = subPath.match(/^\/violations\/([0-9a-fA-F-]{36})\/acknowledge$/);
    if (req.method === "PATCH" && ackMatch) {
      const violationId = ackMatch[1];
      const body = await parseJsonBody<unknown>(req);
      const parsed = acknowledgeViolationSchema.safeParse(body);
      if (!parsed.success) {
        throw new HttpError(400, "VALIDATION_ERROR", "Ghi chú giám thị không hợp lệ.");
      }

      const [updated] = await db
        .update(examViolations)
        .set({
          proctorNote: parsed.data.proctorNote,
          proctorAcknowledgedBy: admin.sub,
          proctorAcknowledgedAt: new Date(),
        })
        .where(eq(examViolations.id, violationId))
        .returning();

      if (!updated) {
        throw new HttpError(404, "NOT_FOUND", "Không tìm thấy bản ghi vi phạm.");
      }

      await recordAuditLog(db, {
        actorId: admin.sub,
        action: "VIOLATION_ACKNOWLEDGE",
        targetType: "exam_violation",
        targetId: violationId,
        reason: parsed.data.proctorNote,
      });

      return jsonOk({ updated: true });
    }

    // GET /api/admin/monitor/:planId/dashboard
    const dashboardMatch = subPath.match(/^\/([0-9a-fA-F-]{36})\/dashboard$/);
    if (req.method === "GET" && dashboardMatch) {
      const planId = dashboardMatch[1];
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

      const studentRows = await db
        .select({
          studentId: users.id,
          mssv: users.mssv,
          fullName: users.fullName,
          className: users.className,
          addedDuringExam: examPlanStudents.addedDuringExam,
          hasOverridePassword: sql<boolean>`${examPlanStudents.overridePasswordHash} IS NOT NULL`,
          attemptId: examAttempts.id,
          attemptStatus: examAttempts.status,
          startedAt: examAttempts.startedAt,
          expiresAt: examAttempts.expiresAt,
          extraMinutes: examAttempts.extraMinutes,
          submittedAt: examAttempts.submittedAt,
          score: examAttempts.score,
          correctCount: examAttempts.correctCount,
          violationCount: examAttempts.violationCount,
          lastSyncAt: examAttempts.lastSyncAt,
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

      const answerCounts = await db
        .select({
          attemptId: attemptAnswers.attemptId,
          count: sql<number>`count(*)::int`,
        })
        .from(attemptAnswers)
        .innerJoin(examAttempts, eq(examAttempts.id, attemptAnswers.attemptId))
        .where(and(eq(examAttempts.examPlanId, planId), isNull(examAttempts.deletedAt)))
        .groupBy(attemptAnswers.attemptId);

      const ansMap = new Map(answerCounts.map((a) => [a.attemptId, a.count]));
      const syncThresholdMs = Date.now() - 2 * 60 * 1000;

      let notStarted = 0;
      let inProgress = 0;
      let submitted = 0;
      let syncDelayedCount = 0;
      let violatedCount = 0;
      let redAlertCount = 0;

      const students = studentRows.map((r) => {
        const vCount = r.violationCount ?? 0;
        const isInProgress = r.attemptStatus === "in_progress";
        const isSyncDelayed =
          isInProgress &&
          r.lastSyncAt !== null &&
          r.lastSyncAt.getTime() < syncThresholdMs;

        if (!r.attemptId) notStarted++;
        else if (isInProgress) inProgress++;
        else submitted++;

        if (isSyncDelayed) syncDelayedCount++;
        if (vCount > 0) violatedCount++;
        if (vCount >= 2) redAlertCount++;

        return {
          studentId: r.studentId,
          mssv: r.mssv ?? "",
          fullName: r.fullName,
          className: r.className,
          addedDuringExam: r.addedDuringExam,
          hasOverridePassword: r.hasOverridePassword,
          attemptId: r.attemptId,
          attemptStatus: r.attemptStatus,
          startedAt: r.startedAt?.toISOString() ?? null,
          expiresAt: r.expiresAt?.toISOString() ?? null,
          extraMinutes: r.extraMinutes ?? 0,
          submittedAt: r.submittedAt?.toISOString() ?? null,
          answeredCount: r.attemptId ? ansMap.get(r.attemptId) ?? 0 : 0,
          score: r.attemptStatus && r.attemptStatus !== "in_progress" ? Number(r.score) : null,
          correctCount:
            r.attemptStatus && r.attemptStatus !== "in_progress" ? r.correctCount : null,
          violationCount: vCount,
          lastSyncAt: r.lastSyncAt?.toISOString() ?? null,
          isSyncDelayed,
        };
      });

      const timeline = buildExamTimelineBuckets(
        students,
        plan.actualStartAt?.toISOString() ?? null,
        plan.durationMinutes
      );

      return jsonOk({
        plan: {
          id: plan.id,
          planCode: plan.planCode,
          name: plan.name,
          roomName: plan.roomName,
          status: plan.status,
          durationMinutes: plan.durationMinutes,
          actualStartAt: plan.actualStartAt?.toISOString() ?? null,
          totalQuestions: plan.examSnapshot?.totalQuestions ?? 50,
        },
        kpis: {
          totalStudents: students.length,
          notStarted,
          inProgress,
          submitted,
          syncDelayedCount,
          violatedCount,
          redAlertCount,
          submissionRatePercent: computeSubmissionRate(submitted, students.length),
        },
        timeline,
        students,
      });
    }

    // GET /api/admin/monitor/:planId/violations
    const violationsMatch = subPath.match(/^\/([0-9a-fA-F-]{36})\/violations$/);
    if (req.method === "GET" && violationsMatch) {
      const planId = violationsMatch[1];
      const rows = await db
        .select({
          id: examViolations.id,
          attemptId: examViolations.attemptId,
          studentId: examViolations.studentId,
          mssv: users.mssv,
          fullName: users.fullName,
          className: users.className,
          eventType: examViolations.eventType,
          violationNumber: examViolations.violationNumber,
          occurredAt: examViolations.occurredAt,
          proctorNote: examViolations.proctorNote,
          proctorAcknowledgedBy: examViolations.proctorAcknowledgedBy,
          proctorAcknowledgedAt: examViolations.proctorAcknowledgedAt,
        })
        .from(examViolations)
        .innerJoin(users, eq(users.id, examViolations.studentId))
        .where(eq(examViolations.examPlanId, planId))
        .orderBy(desc(examViolations.occurredAt))
        .limit(300);

      const ackUserIds = [
        ...new Set(
          rows
            .map((r) => r.proctorAcknowledgedBy)
            .filter((id): id is string => Boolean(id))
        ),
      ];
      const ackUsers =
        ackUserIds.length > 0
          ? await db
              .select({ id: users.id, fullName: users.fullName })
              .from(users)
              .where(inArray(users.id, ackUserIds))
          : [];
      const ackNameMap = new Map(ackUsers.map((u) => [u.id, u.fullName]));

      return jsonOk({
        violations: rows.map((r) => ({
          id: r.id,
          attemptId: r.attemptId,
          studentId: r.studentId,
          mssv: r.mssv ?? "",
          fullName: r.fullName,
          className: r.className,
          eventType: r.eventType,
          violationNumber: r.violationNumber,
          occurredAt: r.occurredAt.toISOString(),
          proctorNote: r.proctorNote,
          proctorAcknowledgedAt: r.proctorAcknowledgedAt?.toISOString() ?? null,
          proctorAcknowledgedByName: r.proctorAcknowledgedBy
            ? ackNameMap.get(r.proctorAcknowledgedBy) ?? null
            : null,
        })),
      });
    }

    // POST /api/admin/monitor/:planId/incidents/add-student
    const addStuMatch = subPath.match(/^\/([0-9a-fA-F-]{36})\/incidents\/add-student$/);
    if (req.method === "POST" && addStuMatch) {
      const planId = addStuMatch[1];
      const body = await parseJsonBody<unknown>(req);
      const parsed = addStudentDuringExamSchema.safeParse(body);
      if (!parsed.success) {
        throw new HttpError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.");
      }

      const [plan] = await db
        .select()
        .from(examPlans)
        .where(and(eq(examPlans.id, planId), isNull(examPlans.deletedAt)))
        .limit(1);
      if (!plan) {
        throw new HttpError(404, "NOT_FOUND", "Không tìm thấy kế hoạch thi.");
      }

      const overrideHash = parsed.data.overridePassword
        ? await bcrypt.hash(parsed.data.overridePassword, 10)
        : null;

      const outcome = await db.transaction(async (tx) => {
        let [student] = await tx
          .select()
          .from(users)
          .where(and(sql`lower(${users.mssv}) = lower(${parsed.data.mssv})`, isNull(users.deletedAt)))
          .limit(1);

        let caseHandled: "created_and_added" | "added_existing" | "updated_existing_in_plan";

        if (!student) {
          if (!parsed.data.fullName || parsed.data.fullName.trim().length === 0) {
            throw new HttpError(
              400,
              "VALIDATION_ERROR",
              `MSSV "${parsed.data.mssv}" chưa có trong hệ thống. Vui lòng nhập Họ và tên để tạo tài khoản mới.`
            );
          }
          const [created] = await tx
            .insert(users)
            .values({
              mssv: parsed.data.mssv,
              fullName: parsed.data.fullName.trim(),
              className: parsed.data.className || null,
              email: parsed.data.email || null,
              role: "student",
              isActive: true,
            })
            .returning();
          student = created;
          caseHandled = "created_and_added";

          await tx.insert(examPlanStudents).values({
            examPlanId: planId,
            studentId: student.id,
            overridePasswordHash: overrideHash,
            addedDuringExam: plan.status === "in_progress" || plan.status === "paused",
          });
        } else {
          if (!student.isActive) {
            await tx.update(users).set({ isActive: true, updatedAt: new Date() }).where(eq(users.id, student.id));
          }

          const [membership] = await tx
            .select()
            .from(examPlanStudents)
            .where(
              and(eq(examPlanStudents.examPlanId, planId), eq(examPlanStudents.studentId, student.id))
            )
            .limit(1);

          if (!membership) {
            caseHandled = "added_existing";
            await tx.insert(examPlanStudents).values({
              examPlanId: planId,
              studentId: student.id,
              overridePasswordHash: overrideHash,
              addedDuringExam: plan.status === "in_progress" || plan.status === "paused",
            });
          } else {
            caseHandled = "updated_existing_in_plan";
            if (overrideHash) {
              await tx
                .update(examPlanStudents)
                .set({ overridePasswordHash: overrideHash })
                .where(eq(examPlanStudents.id, membership.id));
            }
            await tx
              .update(examAttempts)
              .set({ activeSessionToken: crypto.randomUUID() })
              .where(
                and(
                  eq(examAttempts.examPlanId, planId),
                  eq(examAttempts.studentId, student.id),
                  eq(examAttempts.status, "in_progress"),
                  isNull(examAttempts.deletedAt)
                )
              );
          }
        }

        await recordAuditLog(tx as unknown as DbClient, {
          actorId: admin.sub,
          action: "INCIDENT_ADD_STUDENT",
          targetType: "exam_plan",
          targetId: planId,
          metadata: { studentId: student.id, mssv: student.mssv, caseHandled },
        });

        return {
          caseHandled,
          student: { id: student.id, mssv: student.mssv, fullName: student.fullName },
        };
      });

      return jsonOk(outcome);
    }

    // POST /api/admin/monitor/:planId/incidents/reset-session
    const resetMatch = subPath.match(/^\/([0-9a-fA-F-]{36})\/incidents\/reset-session$/);
    if (req.method === "POST" && resetMatch) {
      const planId = resetMatch[1];
      const body = await parseJsonBody<unknown>(req);
      const parsed = resetSessionSchema.safeParse(body);
      if (!parsed.success) {
        throw new HttpError(400, "VALIDATION_ERROR", "Thông tin mở khóa phiên không hợp lệ.");
      }

      const [membership] = await db
        .select()
        .from(examPlanStudents)
        .where(
          and(
            eq(examPlanStudents.examPlanId, planId),
            eq(examPlanStudents.studentId, parsed.data.studentId)
          )
        )
        .limit(1);
      if (!membership) {
        throw new HttpError(404, "NOT_FOUND", "Sinh viên không thuộc kế hoạch thi này.");
      }

      const newHash = parsed.data.newPassword
        ? await bcrypt.hash(parsed.data.newPassword, 10)
        : undefined;

      await db.transaction(async (tx) => {
        await tx
          .update(users)
          .set({ isActive: true, updatedAt: new Date() })
          .where(eq(users.id, parsed.data.studentId));

        if (newHash) {
          await tx
            .update(examPlanStudents)
            .set({ overridePasswordHash: newHash })
            .where(eq(examPlanStudents.id, membership.id));
        }

        await tx
          .update(examAttempts)
          .set({ activeSessionToken: crypto.randomUUID() })
          .where(
            and(
              eq(examAttempts.examPlanId, planId),
              eq(examAttempts.studentId, parsed.data.studentId),
              eq(examAttempts.status, "in_progress"),
              isNull(examAttempts.deletedAt)
            )
          );

        await recordAuditLog(tx as unknown as DbClient, {
          actorId: admin.sub,
          action: "INCIDENT_RESET_SESSION",
          targetType: "exam_plan",
          targetId: planId,
          metadata: { studentId: parsed.data.studentId, passwordChanged: Boolean(newHash) },
        });
      });

      return jsonOk({ reset: true });
    }

    // POST /api/admin/monitor/:planId/incidents/extend-time
    const extendMatch = subPath.match(/^\/([0-9a-fA-F-]{36})\/incidents\/extend-time$/);
    if (req.method === "POST" && extendMatch) {
      const planId = extendMatch[1];
      const body = await parseJsonBody<unknown>(req);
      const parsed = extendTimeSchema.safeParse(body);
      if (!parsed.success) {
        throw new HttpError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Dữ liệu gia hạn không hợp lệ.");
      }

      const [attempt] = await db
        .select()
        .from(examAttempts)
        .where(
          and(
            eq(examAttempts.examPlanId, planId),
            eq(examAttempts.studentId, parsed.data.studentId),
            eq(examAttempts.status, "in_progress"),
            isNull(examAttempts.deletedAt)
          )
        )
        .limit(1);

      if (!attempt) {
        throw new HttpError(404, "NOT_FOUND", "Sinh viên chưa bắt đầu hoặc đã nộp bài, không thể gia hạn.");
      }

      const newExpiresAt = new Date(attempt.expiresAt.getTime() + parsed.data.extraMinutes * 60 * 1000);
      await db.transaction(async (tx) => {
        await tx
          .update(examAttempts)
          .set({
            expiresAt: newExpiresAt,
            extraMinutes: attempt.extraMinutes + parsed.data.extraMinutes,
          })
          .where(eq(examAttempts.id, attempt.id));

        await recordAuditLog(tx as unknown as DbClient, {
          actorId: admin.sub,
          action: "INCIDENT_EXTEND_TIME",
          targetType: "exam_attempt",
          targetId: attempt.id,
          reason: parsed.data.reason,
          metadata: { studentId: parsed.data.studentId, extraMinutes: parsed.data.extraMinutes },
        });
      });

      return jsonOk({ expiresAt: newExpiresAt.toISOString(), extraMinutes: attempt.extraMinutes + parsed.data.extraMinutes });
    }

    throw new HttpError(404, "NOT_FOUND", "Đường dẫn API không tồn tại.");
  } catch (err) {
    return jsonError(err);
  }
};
