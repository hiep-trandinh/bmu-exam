import { and, eq, isNull, sql } from "drizzle-orm";
import {
  attemptAnswers,
  examAttempts,
  examPlans,
  users,
  type ExamSnapshot,
} from "../../../db/schema";
import { OPTION_LABELS, scoreExamAttempt } from "../../../src/shared/exam-engine";
import type {
  AttemptResultDto,
  AttemptResultQuestionDetailDto,
  AttemptStatus,
  OptionKey,
} from "../../../src/shared/types";
import type { DbClient } from "./db";
import { HttpError } from "./http";

export function buildAttemptResultDto(params: {
  attempt: typeof examAttempts.$inferSelect;
  plan: typeof examPlans.$inferSelect;
  student: { mssv: string | null; fullName: string; className: string | null };
  snapshot: ExamSnapshot;
  answersByQuestionId: Map<string, string>;
}): AttemptResultDto {
  const { attempt, plan, student, snapshot, answersByQuestionId } = params;
  const questionMap = new Map(snapshot.questions.map((q) => [q.id, q]));

  const details: AttemptResultQuestionDetailDto[] = attempt.questionOrder
    .map((qId, index) => {
      const q = questionMap.get(qId);
      if (!q) return null;

      const optOrder = attempt.optionOrders[qId] ?? q.options.map((o) => o.id);
      const optMap = new Map(q.options.map((o) => [o.id, o]));
      const orderedOptions = optOrder
        .map((optId, optIdx) => {
          const opt = optMap.get(optId);
          if (!opt) return null;
          return {
            optionId: opt.id,
            label: (OPTION_LABELS[optIdx] ?? opt.optionKey) as OptionKey,
            content: opt.content,
            isCorrect: opt.isCorrect,
          };
        })
        .filter((o): o is NonNullable<typeof o> => o !== null);

      const selectedOptionId = answersByQuestionId.get(qId) ?? null;
      const correctOpt = q.options.find((o) => o.isCorrect);
      const correctOptionId = correctOpt?.id ?? null;
      const isBlank = selectedOptionId === null;
      const isCorrect = !isBlank && selectedOptionId === correctOptionId;

      return {
        questionId: q.id,
        displayOrder: index + 1,
        content: q.content,
        selectedOptionId,
        correctOptionId,
        isCorrect,
        isBlank,
        options: orderedOptions,
      };
    })
    .filter((d): d is AttemptResultQuestionDetailDto => d !== null);

  return {
    student: {
      mssv: student.mssv ?? "",
      fullName: student.fullName,
      className: student.className,
    },
    plan: {
      planCode: plan.planCode,
      name: plan.name,
      roomName: plan.roomName,
    },
    summary: {
      attemptId: attempt.id,
      status: attempt.status as AttemptStatus,
      score: Number(attempt.score),
      maxScore: snapshot.maxScore,
      correctCount: attempt.correctCount,
      wrongCount: attempt.wrongCount,
      blankCount: attempt.blankCount,
      totalQuestions: snapshot.questions.length || snapshot.totalQuestions,
      violationCount: attempt.violationCount,
      startedAt: attempt.startedAt.toISOString(),
      submittedAt: attempt.submittedAt?.toISOString() ?? null,
    },
    details,
  };
}

/**
 * Chấm điểm và chốt bài thi 1 lần duy nhất (idempotent) trong transaction với row lock FOR UPDATE.
 */
export async function finalizeAttempt(
  db: DbClient,
  attemptId: string,
  targetStatus: "submitted" | "auto_expired" | "forced_by_admin",
  submittedAt: Date = new Date()
): Promise<AttemptResultDto> {
  return db.transaction(async (tx) => {
    const lockedRes = await tx.execute(
      sql`SELECT * FROM exam_attempts WHERE id = ${attemptId} AND deleted_at IS NULL FOR UPDATE`
    );
    const rawAttempt = lockedRes.rows[0] as { id?: string } | undefined;
    if (!rawAttempt?.id) {
      throw new HttpError(404, "NOT_FOUND", "Không tìm thấy phiên làm bài.");
    }

    const [attempt] = await tx
      .select()
      .from(examAttempts)
      .where(and(eq(examAttempts.id, attemptId), isNull(examAttempts.deletedAt)))
      .limit(1);

    if (!attempt) {
      throw new HttpError(404, "NOT_FOUND", "Không tìm thấy phiên làm bài.");
    }

    const [plan] = await tx
      .select()
      .from(examPlans)
      .where(eq(examPlans.id, attempt.examPlanId))
      .limit(1);
    if (!plan || !plan.examSnapshot) {
      throw new HttpError(404, "NOT_FOUND", "Không tìm thấy dữ liệu đề thi của kế hoạch.");
    }

    const [student] = await tx
      .select({ mssv: users.mssv, fullName: users.fullName, className: users.className })
      .from(users)
      .where(eq(users.id, attempt.studentId))
      .limit(1);
    if (!student) {
      throw new HttpError(404, "NOT_FOUND", "Không tìm thấy thông tin sinh viên.");
    }

    const answers = await tx
      .select()
      .from(attemptAnswers)
      .where(eq(attemptAnswers.attemptId, attempt.id));
    const answersMap = new Map(answers.map((a) => [a.questionId, a.selectedOptionId]));

    let finalizedAttempt = attempt;
    if (attempt.status === "in_progress") {
      const scored = scoreExamAttempt(plan.examSnapshot, answersMap);
      const [updated] = await tx
        .update(examAttempts)
        .set({
          status: targetStatus,
          submittedAt,
          correctCount: scored.correctCount,
          wrongCount: scored.wrongCount,
          blankCount: scored.blankCount,
          score: scored.score.toFixed(2),
        })
        .where(eq(examAttempts.id, attempt.id))
        .returning();
      finalizedAttempt = updated;
    }

    return buildAttemptResultDto({
      attempt: finalizedAttempt,
      plan,
      student,
      snapshot: plan.examSnapshot,
      answersByQuestionId: answersMap,
    });
  });
}
