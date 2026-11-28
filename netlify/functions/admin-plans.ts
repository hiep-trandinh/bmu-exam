import crypto from "node:crypto";
import type { Config } from "@netlify/functions";
import bcrypt from "bcryptjs";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import {
  attemptAnswers,
  examAttempts,
  examPlans,
  examPlanStudents,
  exams,
  questionOptions,
  questions,
  users,
  type ExamSnapshot,
} from "../../db/schema";
import { ALLOWED_PLAN_TRANSITIONS, type ExamPlanStatus, type OptionKey } from "../../src/shared/types";
import { requireAdmin } from "./_shared/auth";
import { recordAuditLog } from "./_shared/audit";
import { getDb, type DbClient } from "./_shared/db";
import { getSubPath, HttpError, jsonError, jsonOk, parseJsonBody } from "./_shared/http";

export const config: Config = {
  path: ["/api/admin/plans", "/api/admin/plans/*"],
};

const createPlanSchema = z.object({
  name: z.string().trim().min(1, "Tên kế hoạch thi là bắt buộc.").max(255),
  examId: z.string().uuid("Đề thi không hợp lệ."),
  roomName: z.string().trim().min(1, "Phòng thi là bắt buộc.").max(100),
  durationMinutes: z.number().int().min(1).max(240).optional().default(45),
  scheduledStartAt: z.string().datetime().nullable().optional(),
  isTest: z.boolean().optional().default(false),
  planPassword: z.string().trim().min(4, "Mật khẩu kế hoạch thi tối thiểu 4 ký tự.").max(50),
  studentIds: z.array(z.string().uuid()).optional().default([]),
});

const updatePlanSchema = z.object({
  name: z.string().trim().min(1).max(255).optional(),
  examId: z.string().uuid().optional(),
  roomName: z.string().trim().min(1).max(100).optional(),
  durationMinutes: z.number().int().min(1).max(240).optional(),
  scheduledStartAt: z.string().datetime().nullable().optional(),
  isTest: z.boolean().optional(),
  studentIds: z.array(z.string().uuid()).optional(),
});

const transitionSchema = z.object({
  targetStatus: z.enum(["draft", "ready", "scheduled", "in_progress", "paused", "completed", "archived"]),
});

function generatePlanCode(): string {
  const now = new Date();
  const yymmdd = `${String(now.getFullYear()).slice(-2)}${String(now.getMonth() + 1).padStart(2, "0")}${String(
    now.getDate()
  ).padStart(2, "0")}`;
  const rand = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `KSNK-${yymmdd}-${rand}`;
}

function generateRandomPassword(length = 6): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let result = "";
  const bytes = crypto.randomBytes(length);
  for (let i = 0; i < length; i++) {
    result += chars[bytes[i] % chars.length];
  }
  return result;
}

async function buildExamSnapshot(db: DbClient, examId: string): Promise<ExamSnapshot> {
  const [examRow] = await db
    .select()
    .from(exams)
    .where(and(eq(exams.id, examId), isNull(exams.deletedAt)))
    .limit(1);
  if (!examRow) {
    throw new HttpError(404, "NOT_FOUND", "Không tìm thấy đề thi gắn với kế hoạch.");
  }

  const questionRows = await db
    .select()
    .from(questions)
    .where(and(eq(questions.examId, examId), isNull(questions.deletedAt)))
    .orderBy(asc(questions.orderIndex));

  if (questionRows.length === 0) {
    throw new HttpError(400, "VALIDATION_ERROR", "Đề thi chưa có câu hỏi nào, không thể mở thi.");
  }

  const qIds = questionRows.map((q) => q.id);
  const optionRows = await db
    .select()
    .from(questionOptions)
    .where(inArray(questionOptions.questionId, qIds))
    .orderBy(asc(questionOptions.optionKey));

  const optMap = new Map<string, typeof optionRows>();
  for (const opt of optionRows) {
    const list = optMap.get(opt.questionId) ?? [];
    list.push(opt);
    optMap.set(opt.questionId, list);
  }

  return {
    examId: examRow.id,
    title: examRow.title,
    version: examRow.version,
    totalQuestions: questionRows.length,
    maxScore: Number(examRow.maxScore),
    questions: questionRows.map((q) => ({
      id: q.id,
      orderIndex: q.orderIndex,
      content: q.content,
      explanation: q.explanation,
      options: (optMap.get(q.id) ?? []).map((o) => ({
        id: o.id,
        optionKey: o.optionKey as OptionKey,
        content: o.content,
        isCorrect: o.isCorrect,
      })),
    })),
  };
}

export default async (req: Request): Promise<Response> => {
  try {
    const admin = await requireAdmin(req, ["admin"]);
    const subPath = getSubPath(req, "/api/admin/plans");
    const db = getDb();

    if (req.method === "GET" && subPath === "/") {
      const planRows = await db
        .select()
        .from(examPlans)
        .where(isNull(examPlans.deletedAt))
        .orderBy(desc(examPlans.createdAt));

      const examIds = [...new Set(planRows.map((p) => p.examId))];
      const examRows =
        examIds.length > 0
          ? await db
              .select({ id: exams.id, title: exams.title, totalQuestions: exams.totalQuestions })
              .from(exams)
              .where(inArray(exams.id, examIds))
          : [];
      const examMap = new Map(examRows.map((e) => [e.id, e]));

      const studentCounts = await db
        .select({
          planId: examPlanStudents.examPlanId,
          count: sql<number>`count(*)::int`,
        })
        .from(examPlanStudents)
        .groupBy(examPlanStudents.examPlanId);
      const studentCountMap = new Map(studentCounts.map((s) => [s.planId, s.count]));

      const attemptStats = await db
        .select({
          planId: examAttempts.examPlanId,
          startedCount: sql<number>`count(*)::int`,
          submittedCount: sql<number>`count(*) filter (where ${examAttempts.status} <> 'in_progress')::int`,
        })
        .from(examAttempts)
        .where(isNull(examAttempts.deletedAt))
        .groupBy(examAttempts.examPlanId);
      const attemptStatMap = new Map(attemptStats.map((a) => [a.planId, a]));

      return jsonOk({
        plans: planRows.map((p) => {
          const ex = examMap.get(p.examId);
          const stat = attemptStatMap.get(p.id);
          return {
            id: p.id,
            planCode: p.planCode,
            name: p.name,
            isTest: p.isTest,
            examId: p.examId,
            examTitle: ex?.title ?? "",
            examQuestionCount: p.examSnapshot?.totalQuestions ?? ex?.totalQuestions ?? 0,
            roomName: p.roomName,
            durationMinutes: p.durationMinutes,
            scheduledStartAt: p.scheduledStartAt?.toISOString() ?? null,
            actualStartAt: p.actualStartAt?.toISOString() ?? null,
            pausedAt: p.pausedAt?.toISOString() ?? null,
            pausedTotalSeconds: p.pausedTotalSeconds,
            completedAt: p.completedAt?.toISOString() ?? null,
            status: p.status,
            studentCount: studentCountMap.get(p.id) ?? 0,
            startedCount: stat?.startedCount ?? 0,
            submittedCount: stat?.submittedCount ?? 0,
            createdAt: p.createdAt.toISOString(),
          };
        }),
      });
    }

    if (req.method === "POST" && subPath === "/") {
      const body = await parseJsonBody<unknown>(req);
      const parsed = createPlanSchema.safeParse(body);
      if (!parsed.success) {
        throw new HttpError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Dữ liệu kế hoạch không hợp lệ.");
      }

      const [examRow] = await db
        .select({ id: exams.id })
        .from(exams)
        .where(and(eq(exams.id, parsed.data.examId), isNull(exams.deletedAt)))
        .limit(1);
      if (!examRow) {
        throw new HttpError(404, "NOT_FOUND", "Đề thi được chọn không tồn tại.");
      }

      const passwordHash = await bcrypt.hash(parsed.data.planPassword, 10);
      const planCode = generatePlanCode();
      const uniqueStudentIds = [...new Set(parsed.data.studentIds)];

      const created = await db.transaction(async (tx) => {
        const [plan] = await tx
          .insert(examPlans)
          .values({
            planCode,
            name: parsed.data.name,
            examId: parsed.data.examId,
            roomName: parsed.data.roomName,
            durationMinutes: parsed.data.durationMinutes,
            scheduledStartAt: parsed.data.scheduledStartAt ? new Date(parsed.data.scheduledStartAt) : null,
            isTest: parsed.data.isTest,
            planPasswordHash: passwordHash,
            status: "draft",
            createdBy: admin.sub,
          })
          .returning();

        if (uniqueStudentIds.length > 0) {
          await tx.insert(examPlanStudents).values(
            uniqueStudentIds.map((studentId) => ({
              examPlanId: plan.id,
              studentId,
              addedDuringExam: false,
            }))
          );
        }

        await recordAuditLog(tx as unknown as DbClient, {
          actorId: admin.sub,
          action: "PLAN_CREATE",
          targetType: "exam_plan",
          targetId: plan.id,
          metadata: { planCode: plan.planCode, name: plan.name, studentCount: uniqueStudentIds.length },
        });

        return plan;
      });

      return jsonOk({ planId: created.id, planCode: created.planCode }, 201);
    }

    const detailMatch = subPath.match(/^\/([0-9a-fA-F-]{36})$/);
    if (detailMatch && req.method === "GET") {
      const planId = detailMatch[1];
      const [plan] = await db
        .select()
        .from(examPlans)
        .where(and(eq(examPlans.id, planId), isNull(examPlans.deletedAt)))
        .limit(1);
      if (!plan) {
        throw new HttpError(404, "NOT_FOUND", "Không tìm thấy kế hoạch thi.");
      }

      const assigned = await db
        .select({
          studentId: users.id,
          mssv: users.mssv,
          fullName: users.fullName,
          className: users.className,
          addedDuringExam: examPlanStudents.addedDuringExam,
          hasOverridePassword: sql<boolean>`${examPlanStudents.overridePasswordHash} IS NOT NULL`,
        })
        .from(examPlanStudents)
        .innerJoin(users, eq(users.id, examPlanStudents.studentId))
        .where(eq(examPlanStudents.examPlanId, planId))
        .orderBy(asc(users.mssv));

      return jsonOk({
        plan: {
          id: plan.id,
          planCode: plan.planCode,
          name: plan.name,
          isTest: plan.isTest,
          examId: plan.examId,
          roomName: plan.roomName,
          durationMinutes: plan.durationMinutes,
          scheduledStartAt: plan.scheduledStartAt?.toISOString() ?? null,
          status: plan.status,
        },
        students: assigned,
      });
    }

    if (detailMatch && req.method === "PUT") {
      const planId = detailMatch[1];
      const [plan] = await db
        .select()
        .from(examPlans)
        .where(and(eq(examPlans.id, planId), isNull(examPlans.deletedAt)))
        .limit(1);
      if (!plan) {
        throw new HttpError(404, "NOT_FOUND", "Không tìm thấy kế hoạch thi.");
      }
      if (plan.status !== "draft" && plan.status !== "ready") {
        throw new HttpError(409, "CONFLICT", "Chỉ được chỉnh sửa cấu hình khi kế hoạch ở trạng thái Đang cấu hình hoặc Sẵn sàng.");
      }

      const body = await parseJsonBody<unknown>(req);
      const parsed = updatePlanSchema.safeParse(body);
      if (!parsed.success) {
        throw new HttpError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Dữ liệu cập nhật không hợp lệ.");
      }

      await db.transaction(async (tx) => {
        await tx
          .update(examPlans)
          .set({
            name: parsed.data.name ?? plan.name,
            examId: parsed.data.examId ?? plan.examId,
            roomName: parsed.data.roomName ?? plan.roomName,
            durationMinutes: parsed.data.durationMinutes ?? plan.durationMinutes,
            scheduledStartAt:
              parsed.data.scheduledStartAt !== undefined
                ? parsed.data.scheduledStartAt
                  ? new Date(parsed.data.scheduledStartAt)
                  : null
                : plan.scheduledStartAt,
            isTest: parsed.data.isTest !== undefined ? parsed.data.isTest : plan.isTest,
            updatedAt: new Date(),
          })
          .where(eq(examPlans.id, planId));

        if (parsed.data.studentIds) {
          const uniqueIds = [...new Set(parsed.data.studentIds)];
          await tx.delete(examPlanStudents).where(eq(examPlanStudents.examPlanId, planId));
          if (uniqueIds.length > 0) {
            await tx.insert(examPlanStudents).values(
              uniqueIds.map((studentId) => ({
                examPlanId: planId,
                studentId,
                addedDuringExam: false,
              }))
            );
          }
        }

        await recordAuditLog(tx as unknown as DbClient, {
          actorId: admin.sub,
          action: "PLAN_UPDATE",
          targetType: "exam_plan",
          targetId: planId,
        });
      });

      return jsonOk({ updated: true });
    }

    const genPwdMatch = subPath.match(/^\/([0-9a-fA-F-]{36})\/generate-passwords$/);
    if (genPwdMatch && req.method === "POST") {
      const planId = genPwdMatch[1];
      const [plan] = await db
        .select()
        .from(examPlans)
        .where(and(eq(examPlans.id, planId), isNull(examPlans.deletedAt)))
        .limit(1);
      if (!plan) {
        throw new HttpError(404, "NOT_FOUND", "Không tìm thấy kế hoạch thi.");
      }

      const body = await parseJsonBody<{ customPassword?: string }>(req).catch(() => ({
        customPassword: undefined,
      }));
      const plainPassword =
        body.customPassword && body.customPassword.trim().length >= 4
          ? body.customPassword.trim()
          : generateRandomPassword(6);
      const hash = await bcrypt.hash(plainPassword, 10);

      await db
        .update(examPlans)
        .set({ planPasswordHash: hash, updatedAt: new Date() })
        .where(eq(examPlans.id, planId));

      await recordAuditLog(db, {
        actorId: admin.sub,
        action: "PLAN_PASSWORD_UPDATE",
        targetType: "exam_plan",
        targetId: planId,
      });

      return jsonOk({ plainPassword });
    }

    const cloneMatch = subPath.match(/^\/([0-9a-fA-F-]{36})\/clone$/);
    if (cloneMatch && req.method === "POST") {
      const sourcePlanId = cloneMatch[1];
      const [source] = await db
        .select()
        .from(examPlans)
        .where(and(eq(examPlans.id, sourcePlanId), isNull(examPlans.deletedAt)))
        .limit(1);
      if (!source) {
        throw new HttpError(404, "NOT_FOUND", "Không tìm thấy kế hoạch gốc.");
      }

      const sourceStudents = await db
        .select({ studentId: examPlanStudents.studentId })
        .from(examPlanStudents)
        .where(eq(examPlanStudents.examPlanId, sourcePlanId));

      const newPassword = generateRandomPassword(6);
      const newPasswordHash = await bcrypt.hash(newPassword, 10);
      const newPlanCode = generatePlanCode();

      const cloned = await db.transaction(async (tx) => {
        const [newPlan] = await tx
          .insert(examPlans)
          .values({
            planCode: newPlanCode,
            name: `${source.name} (Bản sao)`,
            isTest: source.isTest,
            examId: source.examId,
            roomName: source.roomName,
            durationMinutes: source.durationMinutes,
            planPasswordHash: newPasswordHash,
            status: "draft",
            createdBy: admin.sub,
          })
          .returning();

        if (sourceStudents.length > 0) {
          await tx.insert(examPlanStudents).values(
            sourceStudents.map((s) => ({
              examPlanId: newPlan.id,
              studentId: s.studentId,
              addedDuringExam: false,
            }))
          );
        }

        await recordAuditLog(tx as unknown as DbClient, {
          actorId: admin.sub,
          action: "PLAN_CLONE",
          targetType: "exam_plan",
          targetId: newPlan.id,
          metadata: { sourcePlanId, studentCount: sourceStudents.length },
        });

        return newPlan;
      });

      return jsonOk({ planId: cloned.id, planCode: cloned.planCode, plainPassword: newPassword }, 201);
    }

    const transitionMatch = subPath.match(/^\/([0-9a-fA-F-]{36})\/transition$/);
    if (transitionMatch && req.method === "POST") {
      const planId = transitionMatch[1];
      const body = await parseJsonBody<unknown>(req);
      const parsed = transitionSchema.safeParse(body);
      if (!parsed.success) {
        throw new HttpError(400, "VALIDATION_ERROR", "Trạng thái đích không hợp lệ.");
      }

      const targetStatus = parsed.data.targetStatus as ExamPlanStatus;
      const [plan] = await db
        .select()
        .from(examPlans)
        .where(and(eq(examPlans.id, planId), isNull(examPlans.deletedAt)))
        .limit(1);
      if (!plan) {
        throw new HttpError(404, "NOT_FOUND", "Không tìm thấy kế hoạch thi.");
      }

      const allowed = ALLOWED_PLAN_TRANSITIONS[plan.status as ExamPlanStatus] ?? [];
      if (!allowed.includes(targetStatus)) {
        throw new HttpError(
          409,
          "CONFLICT",
          `Không thể chuyển trạng thái từ "${plan.status}" sang "${targetStatus}".`
        );
      }

      const now = new Date();
      let snapshotToSave = plan.examSnapshot;

      if (targetStatus === "ready" || (targetStatus === "in_progress" && !plan.examSnapshot)) {
        const stuCount = await db
          .select({ count: sql<number>`count(*)::int` })
          .from(examPlanStudents)
          .where(eq(examPlanStudents.examPlanId, planId));
        if ((stuCount[0]?.count ?? 0) === 0) {
          throw new HttpError(400, "VALIDATION_ERROR", "Kế hoạch thi chưa có sinh viên nào.");
        }
        snapshotToSave = await buildExamSnapshot(db, plan.examId);
      }

      await db.transaction(async (tx) => {
        if (targetStatus === "in_progress" && plan.status === "paused" && plan.pausedAt) {
          const pausedSeconds = Math.max(0, Math.floor((now.getTime() - plan.pausedAt.getTime()) / 1000));
          await tx
            .update(examPlans)
            .set({
              status: "in_progress",
              pausedAt: null,
              pausedTotalSeconds: plan.pausedTotalSeconds + pausedSeconds,
              updatedAt: now,
            })
            .where(eq(examPlans.id, planId));

          if (pausedSeconds > 0) {
            await tx
              .update(examAttempts)
              .set({
                expiresAt: sql`${examAttempts.expiresAt} + (${pausedSeconds} * INTERVAL '1 second')`,
              })
              .where(
                and(
                  eq(examAttempts.examPlanId, planId),
                  eq(examAttempts.status, "in_progress"),
                  isNull(examAttempts.deletedAt)
                )
              );
          }
        } else if (targetStatus === "in_progress") {
          await tx
            .update(examPlans)
            .set({
              status: "in_progress",
              examSnapshot: snapshotToSave,
              actualStartAt: plan.actualStartAt ?? now,
              updatedAt: now,
            })
            .where(eq(examPlans.id, planId));
        } else if (targetStatus === "paused") {
          await tx
            .update(examPlans)
            .set({
              status: "paused",
              pausedAt: now,
              updatedAt: now,
            })
            .where(eq(examPlans.id, planId));
        } else if (targetStatus === "completed") {
          const snapshot = plan.examSnapshot ?? snapshotToSave;
          if (snapshot) {
            const correctOptionByQuestion = new Map<string, string>();
            for (const q of snapshot.questions) {
              const correctOpt = q.options.find((o) => o.isCorrect);
              if (correctOpt) correctOptionByQuestion.set(q.id, correctOpt.id);
            }

            const openAttempts = await tx
              .select({ id: examAttempts.id })
              .from(examAttempts)
              .where(
                and(
                  eq(examAttempts.examPlanId, planId),
                  eq(examAttempts.status, "in_progress"),
                  isNull(examAttempts.deletedAt)
                )
              );

            for (const att of openAttempts) {
              const answers = await tx
                .select()
                .from(attemptAnswers)
                .where(eq(attemptAnswers.attemptId, att.id));

              let correctCount = 0;
              let wrongCount = 0;
              for (const ans of answers) {
                const correctId = correctOptionByQuestion.get(ans.questionId);
                if (correctId && ans.selectedOptionId === correctId) {
                  correctCount++;
                } else {
                  wrongCount++;
                }
              }
              const blankCount = Math.max(0, snapshot.totalQuestions - correctCount - wrongCount);
              const score = ((correctCount / snapshot.totalQuestions) * snapshot.maxScore).toFixed(2);

              await tx
                .update(examAttempts)
                .set({
                  status: "forced_by_admin",
                  submittedAt: now,
                  correctCount,
                  wrongCount,
                  blankCount,
                  score,
                })
                .where(eq(examAttempts.id, att.id));
            }
          }

          await tx
            .update(examPlans)
            .set({
              status: "completed",
              completedAt: now,
              pausedAt: null,
              updatedAt: now,
            })
            .where(eq(examPlans.id, planId));
        } else {
          await tx
            .update(examPlans)
            .set({
              status: targetStatus,
              updatedAt: now,
            })
            .where(eq(examPlans.id, planId));
        }

        await recordAuditLog(tx as unknown as DbClient, {
          actorId: admin.sub,
          action: "PLAN_TRANSITION",
          targetType: "exam_plan",
          targetId: planId,
          metadata: { from: plan.status, to: targetStatus },
        });
      });

      return jsonOk({ status: targetStatus });
    }

    throw new HttpError(404, "NOT_FOUND", "Đường dẫn API không tồn tại.");
  } catch (err) {
    return jsonError(err);
  }
};
