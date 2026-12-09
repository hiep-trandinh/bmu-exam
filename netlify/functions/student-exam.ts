import crypto from "node:crypto";
import type { Config } from "@netlify/functions";
import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import {
  attemptAnswers,
  examAttempts,
  examPlans,
  examViolations,
} from "../../db/schema";
import {
  buildStudentQuestionsPayload,
  checkExamShiftWindow,
  computeAttemptExpiresAt,
  generateAttemptShuffle,
} from "../../src/shared/exam-engine";
import { requireStudent } from "./_shared/auth";
import { getDb, type DbClient } from "./_shared/db";
import { finalizeAttempt } from "./_shared/finalize-attempt";
import { getSubPath, HttpError, jsonError, jsonOk, parseJsonBody } from "./_shared/http";

export const config: Config = {
  path: "/api/student/attempt/*",
};

const GRACE_PERIOD_MS = 5000;

const answerSchema = z.object({
  questionId: z.string().uuid(),
  selectedOptionId: z.string().uuid(),
  clientSeq: z.number().int().positive(),
  clientUpdatedAt: z.string().datetime(),
});

const syncSchema = z.object({
  answers: z.array(answerSchema).max(50),
});

const violationSchema = z.object({
  eventType: z.enum(["tab_switch", "duplicate_tab", "copy_attempt"]),
  occurredAt: z.string().datetime().optional(),
});

const submitSchema = z.object({
  pendingAnswers: z.array(answerSchema).max(50).optional().default([]),
});

async function upsertAnswersBatch(
  db: DbClient,
  attempt: typeof examAttempts.$inferSelect,
  items: Array<z.infer<typeof answerSchema>>
): Promise<{ syncedCount: number; skippedStaleCount: number }> {
  if (items.length === 0) return { syncedCount: 0, skippedStaleCount: 0 };

  const validQuestions = new Set(attempt.questionOrder);
  let syncedCount = 0;
  let skippedStaleCount = 0;
  let maxSeq = attempt.maxClientSeq;
  const now = new Date();

  await db.transaction(async (tx) => {
    for (const item of items) {
      if (!validQuestions.has(item.questionId)) continue;
      const validOptions = attempt.optionOrders[item.questionId] ?? [];
      if (!validOptions.includes(item.selectedOptionId)) continue;

      const updatedRows = await tx
        .insert(attemptAnswers)
        .values({
          attemptId: attempt.id,
          questionId: item.questionId,
          selectedOptionId: item.selectedOptionId,
          clientSeq: item.clientSeq,
          clientUpdatedAt: new Date(item.clientUpdatedAt),
          serverSavedAt: now,
        })
        .onConflictDoUpdate({
          target: [attemptAnswers.attemptId, attemptAnswers.questionId],
          set: {
            selectedOptionId: sql`excluded.selected_option_id`,
            clientSeq: sql`excluded.client_seq`,
            clientUpdatedAt: sql`excluded.client_updated_at`,
            serverSavedAt: now,
          },
          setWhere: sql`excluded.client_seq > ${attemptAnswers.clientSeq}`,
        })
        .returning({ id: attemptAnswers.id });

      if (updatedRows.length > 0) {
        syncedCount++;
      } else {
        skippedStaleCount++;
      }
      if (item.clientSeq > maxSeq) {
        maxSeq = item.clientSeq;
      }
    }

    await tx
      .update(examAttempts)
      .set({
        maxClientSeq: maxSeq,
        lastSyncAt: now,
      })
      .where(eq(examAttempts.id, attempt.id));
  });

  return { syncedCount, skippedStaleCount };
}

export default async (req: Request): Promise<Response> => {
  try {
    const student = await requireStudent(req);
    const subPath = getSubPath(req, "/api/student/attempt");
    const db = getDb();

    const [plan] = await db
      .select()
      .from(examPlans)
      .where(and(eq(examPlans.id, student.planId), isNull(examPlans.deletedAt)))
      .limit(1);

    if (!plan || !plan.examSnapshot) {
      throw new HttpError(404, "NOT_FOUND", "Không tìm thấy đề thi của kế hoạch.");
    }

    // 1. POST /api/student/attempt/start
    if (req.method === "POST" && subPath === "/start") {
      const now = new Date();
      let [attempt] = await db
        .select()
        .from(examAttempts)
        .where(
          and(
            eq(examAttempts.examPlanId, plan.id),
            eq(examAttempts.studentId, student.sub),
            isNull(examAttempts.deletedAt)
          )
        )
        .limit(1);

      if (!attempt) {
        if (plan.status === "paused") {
          throw new HttpError(422, "PLAN_PAUSED", "Kỳ thi đang tạm dừng bởi Giám thị. Vui lòng chờ tiếp tục.");
        }
        if (plan.status !== "in_progress" && plan.status !== "scheduled") {
          throw new HttpError(403, "FORBIDDEN", "Kỳ thi chưa mở hoặc đã kết thúc.");
        }
        const windowCheck = checkExamShiftWindow(plan, now);
        if (!windowCheck.allowed) {
          throw new HttpError(403, "FORBIDDEN", windowCheck.message ?? "Ngoài khung giờ thi quy định.");
        }
        if (plan.status === "scheduled") {
          await db
            .update(examPlans)
            .set({ status: "in_progress", actualStartAt: plan.actualStartAt ?? now, updatedAt: now })
            .where(eq(examPlans.id, plan.id));
        }

        const shuffle = generateAttemptShuffle(plan.examSnapshot);
        const expiresAt = computeAttemptExpiresAt(now, plan.durationMinutes, plan.scheduledEndAt);

        await db
          .insert(examAttempts)
          .values({
            examPlanId: plan.id,
            studentId: student.sub,
            activeSessionToken: student.sid,
            questionOrder: shuffle.questionOrder,
            optionOrders: shuffle.optionOrders,
            startedAt: now,
            expiresAt,
            status: "in_progress",
          })
          .onConflictDoNothing();

        const [created] = await db
          .select()
          .from(examAttempts)
          .where(
            and(
              eq(examAttempts.examPlanId, plan.id),
              eq(examAttempts.studentId, student.sub),
              isNull(examAttempts.deletedAt)
            )
          )
          .limit(1);
        attempt = created;
      }

      if (!attempt) {
        throw new HttpError(500, "INTERNAL_ERROR", "Không thể khởi tạo phiên thi.");
      }

      if (attempt.status !== "in_progress") {
        const result = await finalizeAttempt(db, attempt.id, "submitted", attempt.submittedAt ?? now);
        return jsonOk({
          alreadySubmitted: true,
          attempt: {
            id: attempt.id,
            status: attempt.status,
            startedAt: attempt.startedAt.toISOString(),
            expiresAt: attempt.expiresAt.toISOString(),
            violationCount: attempt.violationCount,
            maxClientSeq: attempt.maxClientSeq,
          },
          planStatus: plan.status,
          questions: [],
          savedAnswers: {},
          result,
        });
      }

      if (attempt.activeSessionToken !== student.sid) {
        throw new HttpError(
          409,
          "SESSION_REPLACED",
          "Tài khoản của bạn đã đăng nhập trên thiết bị hoặc trình duyệt khác."
        );
      }

      if (plan.status === "completed") {
        const result = await finalizeAttempt(db, attempt.id, "forced_by_admin", now);
        return jsonOk({
          alreadySubmitted: true,
          attempt: {
            id: attempt.id,
            status: "forced_by_admin",
            startedAt: attempt.startedAt.toISOString(),
            expiresAt: attempt.expiresAt.toISOString(),
            violationCount: attempt.violationCount,
            maxClientSeq: attempt.maxClientSeq,
          },
          planStatus: plan.status,
          questions: [],
          savedAnswers: {},
          result,
        });
      }

      if (plan.status === "in_progress" && now.getTime() > attempt.expiresAt.getTime() + GRACE_PERIOD_MS) {
        const result = await finalizeAttempt(db, attempt.id, "auto_expired", attempt.expiresAt);
        return jsonOk({
          alreadySubmitted: true,
          attempt: {
            id: attempt.id,
            status: "auto_expired",
            startedAt: attempt.startedAt.toISOString(),
            expiresAt: attempt.expiresAt.toISOString(),
            violationCount: attempt.violationCount,
            maxClientSeq: attempt.maxClientSeq,
          },
          planStatus: plan.status,
          questions: [],
          savedAnswers: {},
          result,
        });
      }

      const savedRows = await db
        .select({
          questionId: attemptAnswers.questionId,
          selectedOptionId: attemptAnswers.selectedOptionId,
        })
        .from(attemptAnswers)
        .where(eq(attemptAnswers.attemptId, attempt.id));

      const savedAnswers: Record<string, string> = {};
      for (const row of savedRows) {
        savedAnswers[row.questionId] = row.selectedOptionId;
      }

      return jsonOk({
        alreadySubmitted: false,
        attempt: {
          id: attempt.id,
          status: attempt.status,
          startedAt: attempt.startedAt.toISOString(),
          expiresAt: attempt.expiresAt.toISOString(),
          violationCount: attempt.violationCount,
          maxClientSeq: attempt.maxClientSeq,
        },
        planStatus: plan.status,
        questions: buildStudentQuestionsPayload(
          plan.examSnapshot,
          attempt.questionOrder,
          attempt.optionOrders
        ),
        savedAnswers,
      });
    }

    // Các endpoint bên dưới yêu cầu attempt đã tồn tại
    const [attempt] = await db
      .select()
      .from(examAttempts)
      .where(
        and(
          eq(examAttempts.examPlanId, plan.id),
          eq(examAttempts.studentId, student.sub),
          isNull(examAttempts.deletedAt)
        )
      )
      .limit(1);

    if (!attempt) {
      throw new HttpError(404, "NOT_FOUND", "Chưa bắt đầu phiên làm bài.");
    }

    if (req.method === "GET" && subPath === "/result") {
      const now = new Date();
      if (attempt.status === "in_progress") {
        if (now.getTime() > attempt.expiresAt.getTime() + GRACE_PERIOD_MS) {
          const result = await finalizeAttempt(db, attempt.id, "auto_expired", attempt.expiresAt);
          return jsonOk(result);
        }
        throw new HttpError(403, "FORBIDDEN", "Chỉ được xem chi tiết đáp án sau khi đã nộp bài.");
      }
      const result = await finalizeAttempt(db, attempt.id, "submitted", attempt.submittedAt ?? now);
      return jsonOk(result);
    }

    if (attempt.activeSessionToken !== student.sid) {
      throw new HttpError(
        409,
        "SESSION_REPLACED",
        "Phiên làm bài này đã bị thay thế do đăng nhập ở thiết bị hoặc trình duyệt khác."
      );
    }

    // 1b. GET /api/student/attempt/heartbeat
    if (req.method === "GET" && subPath === "/heartbeat") {
      const now = new Date();
      if (attempt.status !== "in_progress") {
        const result = await finalizeAttempt(db, attempt.id, "submitted", attempt.submittedAt ?? now);
        return jsonOk({
          planStatus: plan.status,
          attemptStatus: attempt.status,
          expiresAt: attempt.expiresAt.toISOString(),
          violationCount: attempt.violationCount,
          result,
        });
      }
      if (plan.status === "completed") {
        const result = await finalizeAttempt(db, attempt.id, "forced_by_admin", now);
        return jsonOk({
          planStatus: plan.status,
          attemptStatus: "forced_by_admin",
          expiresAt: attempt.expiresAt.toISOString(),
          violationCount: attempt.violationCount,
          result,
        });
      }
      if (plan.status === "in_progress" && now.getTime() > attempt.expiresAt.getTime() + GRACE_PERIOD_MS) {
        const result = await finalizeAttempt(db, attempt.id, "auto_expired", attempt.expiresAt);
        return jsonOk({
          planStatus: plan.status,
          attemptStatus: "auto_expired",
          expiresAt: attempt.expiresAt.toISOString(),
          violationCount: attempt.violationCount,
          result,
        });
      }
      return jsonOk({
        planStatus: plan.status,
        attemptStatus: attempt.status,
        expiresAt: attempt.expiresAt.toISOString(),
        violationCount: attempt.violationCount,
      });
    }

    // 2. POST /api/student/attempt/answers
    if (req.method === "POST" && subPath === "/answers") {
      if (attempt.status !== "in_progress") {
        throw new HttpError(422, "EXAM_EXPIRED", "Bài thi đã được nộp.");
      }
      if (plan.status === "paused") {
        throw new HttpError(422, "PLAN_PAUSED", "Kỳ thi đang tạm dừng bởi Giám thị.");
      }
      if (plan.status !== "in_progress") {
        throw new HttpError(422, "EXAM_EXPIRED", "Kỳ thi đã kết thúc.");
      }

      const now = new Date();
      if (now.getTime() > attempt.expiresAt.getTime() + GRACE_PERIOD_MS) {
        await finalizeAttempt(db, attempt.id, "auto_expired", attempt.expiresAt);
        throw new HttpError(422, "EXAM_EXPIRED", "Đã hết thời gian làm bài.");
      }

      const body = await parseJsonBody<unknown>(req);
      const parsed = answerSchema.safeParse(body);
      if (!parsed.success) {
        throw new HttpError(400, "VALIDATION_ERROR", "Dữ liệu đáp án không hợp lệ.");
      }

      await upsertAnswersBatch(db, attempt, [parsed.data]);
      return jsonOk({
        questionId: parsed.data.questionId,
        selectedOptionId: parsed.data.selectedOptionId,
        clientSeq: parsed.data.clientSeq,
        savedAt: now.toISOString(),
      });
    }

    // 3. POST /api/student/attempt/answers/sync
    if (req.method === "POST" && subPath === "/answers/sync") {
      if (attempt.status !== "in_progress") {
        throw new HttpError(422, "EXAM_EXPIRED", "Bài thi đã được nộp.");
      }
      if (plan.status === "paused") {
        throw new HttpError(422, "PLAN_PAUSED", "Kỳ thi đang tạm dừng bởi Giám thị.");
      }
      if (plan.status !== "in_progress") {
        throw new HttpError(422, "EXAM_EXPIRED", "Kỳ thi đã kết thúc.");
      }

      const now = new Date();
      if (now.getTime() > attempt.expiresAt.getTime() + GRACE_PERIOD_MS) {
        await finalizeAttempt(db, attempt.id, "auto_expired", attempt.expiresAt);
        throw new HttpError(422, "EXAM_EXPIRED", "Đã hết thời gian làm bài.");
      }

      const body = await parseJsonBody<unknown>(req);
      const parsed = syncSchema.safeParse(body);
      if (!parsed.success) {
        throw new HttpError(400, "VALIDATION_ERROR", "Danh sách đồng bộ không hợp lệ.");
      }

      const syncRes = await upsertAnswersBatch(db, attempt, parsed.data.answers);
      const savedRows = await db
        .select({
          questionId: attemptAnswers.questionId,
          selectedOptionId: attemptAnswers.selectedOptionId,
        })
        .from(attemptAnswers)
        .where(eq(attemptAnswers.attemptId, attempt.id));

      const serverAnswers: Record<string, string> = {};
      for (const row of savedRows) {
        serverAnswers[row.questionId] = row.selectedOptionId;
      }

      return jsonOk({
        ...syncRes,
        serverAnswers,
      });
    }

    // 4. POST /api/student/attempt/violations
    if (req.method === "POST" && subPath === "/violations") {
      if (attempt.status !== "in_progress" || plan.status !== "in_progress") {
        return jsonOk({ violationCount: attempt.violationCount, alertLevel: "none" });
      }

      const body = await parseJsonBody<unknown>(req);
      const parsed = violationSchema.safeParse(body);
      if (!parsed.success) {
        throw new HttpError(400, "VALIDATION_ERROR", "Dữ liệu sự kiện vi phạm không hợp lệ.");
      }

      const occurredAt = parsed.data.occurredAt ? new Date(parsed.data.occurredAt) : new Date();
      const violationCount = await db.transaction(async (tx) => {
        const [updated] = await tx
          .update(examAttempts)
          .set({
            violationCount: sql`${examAttempts.violationCount} + 1`,
          })
          .where(and(eq(examAttempts.id, attempt.id), eq(examAttempts.status, "in_progress")))
          .returning({ violationCount: examAttempts.violationCount });

        const countNow = updated?.violationCount ?? attempt.violationCount;
        if (updated) {
          await tx.insert(examViolations).values({
            id: crypto.randomUUID(),
            attemptId: attempt.id,
            examPlanId: plan.id,
            studentId: student.sub,
            eventType: parsed.data.eventType,
            violationNumber: countNow,
            occurredAt,
          });
        }
        return countNow;
      });

      const alertLevel = violationCount === 0 ? "none" : violationCount === 1 ? "yellow" : "red";
      return jsonOk({ violationCount, alertLevel });
    }

    // 5. POST /api/student/attempt/submit
    if (req.method === "POST" && subPath === "/submit") {
      const body = await parseJsonBody<unknown>(req).catch(() => ({ pendingAnswers: [] }));
      const parsed = submitSchema.safeParse(body);
      const now = new Date();

      if (
        parsed.success &&
        parsed.data.pendingAnswers.length > 0 &&
        attempt.status === "in_progress" &&
        plan.status === "in_progress" &&
        now.getTime() <= attempt.expiresAt.getTime() + GRACE_PERIOD_MS
      ) {
        await upsertAnswersBatch(db, attempt, parsed.data.pendingAnswers);
      }

      const finalStatus =
        now.getTime() > attempt.expiresAt.getTime() + GRACE_PERIOD_MS ? "auto_expired" : "submitted";
      const result = await finalizeAttempt(db, attempt.id, finalStatus, now);
      return jsonOk(result);
    }

    throw new HttpError(404, "NOT_FOUND", "Đường dẫn API không tồn tại.");
  } catch (err) {
    return jsonError(err);
  }
};
