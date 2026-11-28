import type { Config } from "@netlify/functions";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { examPlans, exams, questionOptions, questions } from "../../db/schema";
import { MAX_QUESTIONS_PER_EXAM, validateQuestionImportRows } from "../../src/shared/excel-validators";
import type { OptionKey } from "../../src/shared/types";
import { requireAdmin } from "./_shared/auth";
import { recordAuditLog } from "./_shared/audit";
import { getDb, type DbClient } from "./_shared/db";
import { parseQuestionsExcelBase64 } from "./_shared/excel";
import { getSubPath, HttpError, jsonError, jsonOk, parseJsonBody } from "./_shared/http";

export const config: Config = {
  path: ["/api/admin/exams", "/api/admin/exams/*"],
};

const createExamSchema = z.object({
  title: z.string().trim().min(1, "Tên đề thi là bắt buộc.").max(255),
  description: z.string().trim().max(2000).nullable().optional(),
  totalQuestions: z.number().int().min(1).max(MAX_QUESTIONS_PER_EXAM).optional().default(50),
  maxScore: z.number().positive().max(100).optional().default(10),
});

const questionPayloadSchema = z.object({
  content: z.string().trim().min(1, "Nội dung câu hỏi không được để trống."),
  optionA: z.string().trim().min(1, "Phương án A không được để trống."),
  optionB: z.string().trim().min(1, "Phương án B không được để trống."),
  optionC: z.string().trim().min(1, "Phương án C không được để trống."),
  optionD: z.string().trim().min(1, "Phương án D không được để trống."),
  correctOption: z.enum(["A", "B", "C", "D"]),
  explanation: z.string().trim().nullable().optional(),
});

const importCommitSchema = z.object({
  rows: z
    .array(
      z.object({
        rowNumber: z.number().int().positive(),
        orderIndex: z.number().int().min(1).max(MAX_QUESTIONS_PER_EXAM),
        content: z.string().trim().min(1),
        optionA: z.string().trim().min(1),
        optionB: z.string().trim().min(1),
        optionC: z.string().trim().min(1),
        optionD: z.string().trim().min(1),
        correctOption: z.enum(["A", "B", "C", "D"]),
        explanation: z.string().trim().nullable().optional(),
      })
    )
    .min(1)
    .max(MAX_QUESTIONS_PER_EXAM),
  replaceExisting: z.boolean().optional().default(true),
});

async function isExamLocked(db: DbClient, examId: string): Promise<boolean> {
  const locked = await db
    .select({ id: examPlans.id })
    .from(examPlans)
    .where(
      and(
        eq(examPlans.examId, examId),
        inArray(examPlans.status, ["in_progress", "paused"]),
        isNull(examPlans.deletedAt)
      )
    )
    .limit(1);
  return locked.length > 0;
}

export default async (req: Request): Promise<Response> => {
  try {
    const admin = await requireAdmin(req, ["admin"]);
    const subPath = getSubPath(req, "/api/admin/exams");
    const db = getDb();

    if (req.method === "GET" && subPath === "/") {
      const examRows = await db
        .select()
        .from(exams)
        .where(isNull(exams.deletedAt))
        .orderBy(desc(exams.createdAt));

      const questionCounts = await db
        .select({
          examId: questions.examId,
          count: sql<number>`count(*)::int`,
        })
        .from(questions)
        .where(isNull(questions.deletedAt))
        .groupBy(questions.examId);

      const activePlans = await db
        .select({ examId: examPlans.examId })
        .from(examPlans)
        .where(
          and(inArray(examPlans.status, ["in_progress", "paused"]), isNull(examPlans.deletedAt))
        );

      const countMap = new Map(questionCounts.map((c) => [c.examId, c.count]));
      const lockedSet = new Set(activePlans.map((p) => p.examId));

      return jsonOk({
        exams: examRows.map((e) => ({
          id: e.id,
          title: e.title,
          description: e.description,
          totalQuestions: e.totalQuestions,
          questionCount: countMap.get(e.id) ?? 0,
          maxScore: e.maxScore,
          version: e.version,
          status: e.status,
          createdAt: e.createdAt.toISOString(),
          isLockedByActivePlan: lockedSet.has(e.id),
        })),
      });
    }

    if (req.method === "POST" && subPath === "/") {
      const body = await parseJsonBody<unknown>(req);
      const parsed = createExamSchema.safeParse(body);
      if (!parsed.success) {
        throw new HttpError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.");
      }

      const [created] = await db
        .insert(exams)
        .values({
          title: parsed.data.title,
          description: parsed.data.description || null,
          totalQuestions: parsed.data.totalQuestions,
          maxScore: parsed.data.maxScore.toFixed(2),
          status: "draft",
          createdBy: admin.sub,
        })
        .returning();

      await recordAuditLog(db, {
        actorId: admin.sub,
        action: "EXAM_CREATE",
        targetType: "exam",
        targetId: created.id,
        metadata: { title: created.title },
      });

      return jsonOk(
        {
          exam: {
            id: created.id,
            title: created.title,
            description: created.description,
            totalQuestions: created.totalQuestions,
            questionCount: 0,
            maxScore: created.maxScore,
            version: created.version,
            status: created.status,
            createdAt: created.createdAt.toISOString(),
            isLockedByActivePlan: false,
          },
        },
        201
      );
    }

    const detailMatch = subPath.match(/^\/([0-9a-fA-F-]{36})$/);
    if (req.method === "GET" && detailMatch) {
      const examId = detailMatch[1];
      const [examRow] = await db
        .select()
        .from(exams)
        .where(and(eq(exams.id, examId), isNull(exams.deletedAt)))
        .limit(1);
      if (!examRow) {
        throw new HttpError(404, "NOT_FOUND", "Không tìm thấy đề thi.");
      }

      const questionRows = await db
        .select()
        .from(questions)
        .where(and(eq(questions.examId, examId), isNull(questions.deletedAt)))
        .orderBy(asc(questions.orderIndex));

      const qIds = questionRows.map((q) => q.id);
      const optionRows =
        qIds.length > 0
          ? await db
              .select()
              .from(questionOptions)
              .where(inArray(questionOptions.questionId, qIds))
              .orderBy(asc(questionOptions.optionKey))
          : [];

      const optMap = new Map<string, typeof optionRows>();
      for (const opt of optionRows) {
        const list = optMap.get(opt.questionId) ?? [];
        list.push(opt);
        optMap.set(opt.questionId, list);
      }

      const locked = await isExamLocked(db, examId);

      return jsonOk({
        exam: {
          id: examRow.id,
          title: examRow.title,
          description: examRow.description,
          totalQuestions: examRow.totalQuestions,
          questionCount: questionRows.length,
          maxScore: examRow.maxScore,
          version: examRow.version,
          status: examRow.status,
          createdAt: examRow.createdAt.toISOString(),
          isLockedByActivePlan: locked,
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
        },
      });
    }

    const importPreviewMatch = subPath.match(/^\/([0-9a-fA-F-]{36})\/import-preview$/);
    if (req.method === "POST" && importPreviewMatch) {
      const body = await parseJsonBody<{ fileBase64?: string }>(req);
      if (!body.fileBase64) {
        throw new HttpError(400, "VALIDATION_ERROR", "Thiếu nội dung file Excel câu hỏi.");
      }
      const preview = await parseQuestionsExcelBase64(body.fileBase64);
      return jsonOk(preview);
    }

    const importCommitMatch = subPath.match(/^\/([0-9a-fA-F-]{36})\/import-commit$/);
    if (req.method === "POST" && importCommitMatch) {
      const examId = importCommitMatch[1];
      const [examRow] = await db
        .select()
        .from(exams)
        .where(and(eq(exams.id, examId), isNull(exams.deletedAt)))
        .limit(1);
      if (!examRow) {
        throw new HttpError(404, "NOT_FOUND", "Không tìm thấy đề thi.");
      }
      if (await isExamLocked(db, examId)) {
        throw new HttpError(409, "CONFLICT", "Đề thi đang được sử dụng trong kế hoạch đang thi, không thể chỉnh sửa.");
      }

      const body = await parseJsonBody<unknown>(req);
      const parsed = importCommitSchema.safeParse(body);
      if (!parsed.success) {
        throw new HttpError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Dữ liệu câu hỏi không hợp lệ.");
      }

      const revalidated = validateQuestionImportRows(
        parsed.data.rows.map((r) => ({
          rowNumber: r.rowNumber,
          orderIndex: r.orderIndex,
          content: r.content,
          optionA: r.optionA,
          optionB: r.optionB,
          optionC: r.optionC,
          optionD: r.optionD,
          correctOption: r.correctOption,
          explanation: r.explanation ?? null,
        }))
      );
      if (revalidated.errorRows.length > 0) {
        throw new HttpError(400, "VALIDATION_ERROR", "Danh sách câu hỏi vẫn còn dòng lỗi.");
      }

      const importedCount = await db.transaction(async (tx) => {
        if (parsed.data.replaceExisting) {
          await tx
            .update(questions)
            .set({ deletedAt: new Date(), updatedAt: new Date() })
            .where(and(eq(questions.examId, examId), isNull(questions.deletedAt)));
        }

        const existingCountResult = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(questions)
          .where(and(eq(questions.examId, examId), isNull(questions.deletedAt)));
        const existingCount = existingCountResult[0]?.count ?? 0;

        if (existingCount + revalidated.validRows.length > MAX_QUESTIONS_PER_EXAM) {
          throw new HttpError(
            400,
            "VALIDATION_ERROR",
            `Tổng số câu hỏi trong đề không được vượt quá ${MAX_QUESTIONS_PER_EXAM} câu.`
          );
        }

        let nextOrder = existingCount + 1;
        for (const row of revalidated.validRows) {
          const orderIdx = parsed.data.replaceExisting ? row.orderIndex : nextOrder++;
          const [insertedQ] = await tx
            .insert(questions)
            .values({
              examId,
              orderIndex: orderIdx,
              content: row.content,
              explanation: row.explanation,
            })
            .returning();

          await tx.insert(questionOptions).values([
            {
              questionId: insertedQ.id,
              optionKey: "A",
              content: row.optionA,
              isCorrect: row.correctOption === "A",
            },
            {
              questionId: insertedQ.id,
              optionKey: "B",
              content: row.optionB,
              isCorrect: row.correctOption === "B",
            },
            {
              questionId: insertedQ.id,
              optionKey: "C",
              content: row.optionC,
              isCorrect: row.correctOption === "C",
            },
            {
              questionId: insertedQ.id,
              optionKey: "D",
              content: row.optionD,
              isCorrect: row.correctOption === "D",
            },
          ]);
        }

        const totalNow = parsed.data.replaceExisting
          ? revalidated.validRows.length
          : existingCount + revalidated.validRows.length;

        await tx
          .update(exams)
          .set({
            totalQuestions: totalNow,
            status: totalNow > 0 ? "active" : "draft",
            version: examRow.version + 1,
            updatedAt: new Date(),
          })
          .where(eq(exams.id, examId));

        await recordAuditLog(tx as unknown as DbClient, {
          actorId: admin.sub,
          action: "EXAM_IMPORT_QUESTIONS",
          targetType: "exam",
          targetId: examId,
          metadata: { importedCount: revalidated.validRows.length, replaceExisting: parsed.data.replaceExisting },
        });

        return revalidated.validRows.length;
      });

      return jsonOk({ importedCount });
    }

    const addQuestionMatch = subPath.match(/^\/([0-9a-fA-F-]{36})\/questions$/);
    if (req.method === "POST" && addQuestionMatch) {
      const examId = addQuestionMatch[1];
      const [examRow] = await db
        .select()
        .from(exams)
        .where(and(eq(exams.id, examId), isNull(exams.deletedAt)))
        .limit(1);
      if (!examRow) {
        throw new HttpError(404, "NOT_FOUND", "Không tìm thấy đề thi.");
      }
      if (await isExamLocked(db, examId)) {
        throw new HttpError(409, "CONFLICT", "Đề thi đang được sử dụng trong kế hoạch đang thi, không thể thêm câu hỏi.");
      }

      const body = await parseJsonBody<unknown>(req);
      const parsed = questionPayloadSchema.safeParse(body);
      if (!parsed.success) {
        throw new HttpError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Dữ liệu câu hỏi không hợp lệ.");
      }

      const createdQuestion = await db.transaction(async (tx) => {
        const existingQs = await tx
          .select({ orderIndex: questions.orderIndex })
          .from(questions)
          .where(and(eq(questions.examId, examId), isNull(questions.deletedAt)))
          .orderBy(asc(questions.orderIndex));

        if (existingQs.length >= MAX_QUESTIONS_PER_EXAM) {
          throw new HttpError(400, "VALIDATION_ERROR", `Mỗi đề thi chỉ được tối đa ${MAX_QUESTIONS_PER_EXAM} câu hỏi.`);
        }

        const usedOrders = new Set(existingQs.map((q) => q.orderIndex));
        let nextOrder = 1;
        while (usedOrders.has(nextOrder) && nextOrder <= MAX_QUESTIONS_PER_EXAM) {
          nextOrder++;
        }

        const [q] = await tx
          .insert(questions)
          .values({
            examId,
            orderIndex: nextOrder,
            content: parsed.data.content,
            explanation: parsed.data.explanation || null,
          })
          .returning();

        const opts = await tx
          .insert(questionOptions)
          .values([
            { questionId: q.id, optionKey: "A", content: parsed.data.optionA, isCorrect: parsed.data.correctOption === "A" },
            { questionId: q.id, optionKey: "B", content: parsed.data.optionB, isCorrect: parsed.data.correctOption === "B" },
            { questionId: q.id, optionKey: "C", content: parsed.data.optionC, isCorrect: parsed.data.correctOption === "C" },
            { questionId: q.id, optionKey: "D", content: parsed.data.optionD, isCorrect: parsed.data.correctOption === "D" },
          ])
          .returning();

        await tx
          .update(exams)
          .set({
            totalQuestions: existingQs.length + 1,
            status: "active",
            version: examRow.version + 1,
            updatedAt: new Date(),
          })
          .where(eq(exams.id, examId));

        return { ...q, options: opts };
      });

      return jsonOk({ question: createdQuestion }, 201);
    }

    const editQuestionMatch = subPath.match(/^\/([0-9a-fA-F-]{36})\/questions\/([0-9a-fA-F-]{36})$/);
    if (editQuestionMatch && (req.method === "PUT" || req.method === "DELETE")) {
      const [, examId, questionId] = editQuestionMatch;
      if (await isExamLocked(db, examId)) {
        throw new HttpError(409, "CONFLICT", "Đề thi đang được sử dụng trong kế hoạch đang thi, không thể chỉnh sửa.");
      }

      const [existingQ] = await db
        .select()
        .from(questions)
        .where(and(eq(questions.id, questionId), eq(questions.examId, examId), isNull(questions.deletedAt)))
        .limit(1);
      if (!existingQ) {
        throw new HttpError(404, "NOT_FOUND", "Không tìm thấy câu hỏi.");
      }

      if (req.method === "DELETE") {
        await db.transaction(async (tx) => {
          await tx
            .update(questions)
            .set({ deletedAt: new Date(), updatedAt: new Date() })
            .where(eq(questions.id, questionId));

          const remaining = await tx
            .select({ count: sql<number>`count(*)::int` })
            .from(questions)
            .where(and(eq(questions.examId, examId), isNull(questions.deletedAt)));
          const count = remaining[0]?.count ?? 0;

          await tx
            .update(exams)
            .set({
              totalQuestions: Math.max(1, count),
              status: count > 0 ? "active" : "draft",
              updatedAt: new Date(),
            })
            .where(eq(exams.id, examId));
        });

        return jsonOk({ deleted: true });
      }

      const body = await parseJsonBody<unknown>(req);
      const parsed = questionPayloadSchema.safeParse(body);
      if (!parsed.success) {
        throw new HttpError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.");
      }

      await db.transaction(async (tx) => {
        await tx
          .update(questions)
          .set({
            content: parsed.data.content,
            explanation: parsed.data.explanation || null,
            updatedAt: new Date(),
          })
          .where(eq(questions.id, questionId));

        const keyContent: Array<[OptionKey, string]> = [
          ["A", parsed.data.optionA],
          ["B", parsed.data.optionB],
          ["C", parsed.data.optionC],
          ["D", parsed.data.optionD],
        ];
        for (const [key, content] of keyContent) {
          await tx
            .update(questionOptions)
            .set({
              content,
              isCorrect: parsed.data.correctOption === key,
            })
            .where(and(eq(questionOptions.questionId, questionId), eq(questionOptions.optionKey, key)));
        }
      });

      return jsonOk({ updated: true });
    }

    throw new HttpError(404, "NOT_FOUND", "Đường dẫn API không tồn tại.");
  } catch (err) {
    return jsonError(err);
  }
};
