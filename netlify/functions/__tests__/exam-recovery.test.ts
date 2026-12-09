import { describe, expect, it } from "vitest";
import { mergeRecoveredAnswers } from "../../../src/shared/exam-engine";
import { validateTestPlanDeletable } from "../admin-test-cleanup";
import { buildAttemptResultDto } from "../_shared/finalize-attempt";
import type { ExamSnapshot } from "../../../db/schema";

describe("exam-recovery & test-cleanup guards", () => {
  it("merges server-confirmed answers with local unsynced pending items cleanly", () => {
    const serverAnswers = {
      "q-1": "opt-A",
      "q-2": "opt-C",
    };
    const pendingItems = [
      { questionId: "q-2", selectedOptionId: "opt-D" }, // SV mới đổi trên máy trước khi mất mạng
      { questionId: "q-3", selectedOptionId: "opt-B" }, // Câu mới chọn khi mất mạng
    ];

    const merged = mergeRecoveredAnswers(serverAnswers, pendingItems);
    expect(merged).toEqual({
      "q-1": "opt-A",
      "q-2": "opt-D",
      "q-3": "opt-B",
    });
  });

  it("blocks deleting attempts of official or archived exam plans", () => {
    expect(() =>
      validateTestPlanDeletable(
        { isTest: false, status: "completed", planCode: "KSNK-01" },
        "KSNK-01"
      )
    ).toThrow(/kỳ thi chính thức/);

    expect(() =>
      validateTestPlanDeletable(
        { isTest: true, status: "archived", planCode: "KSNK-TEST" },
        "KSNK-TEST"
      )
    ).toThrow(/đã lưu trữ/);

    expect(() =>
      validateTestPlanDeletable(
        { isTest: true, status: "completed", planCode: "KSNK-TEST" },
        "WRONG-CODE"
      )
    ).toThrow(/không khớp/);

    expect(() =>
      validateTestPlanDeletable(
        { isTest: true, status: "completed", planCode: "KSNK-TEST" },
        "KSNK-TEST"
      )
    ).not.toThrow();
  });

  it("builds per-question confirmation details respecting student shuffled order", () => {
    const snapshot: ExamSnapshot = {
      examId: "ex-1",
      title: "KSNK",
      version: 1,
      totalQuestions: 2,
      maxScore: 10,
      questions: [
        {
          id: "q1",
          orderIndex: 1,
          content: "Câu 1",
          options: [
            { id: "q1-a", optionKey: "A", content: "Đáp án đúng 1", isCorrect: true },
            { id: "q1-b", optionKey: "B", content: "Sai 1", isCorrect: false },
            { id: "q1-c", optionKey: "C", content: "Sai 2", isCorrect: false },
            { id: "q1-d", optionKey: "D", content: "Sai 3", isCorrect: false },
          ],
        },
        {
          id: "q2",
          orderIndex: 2,
          content: "Câu 2",
          options: [
            { id: "q2-a", optionKey: "A", content: "Sai 1", isCorrect: false },
            { id: "q2-b", optionKey: "B", content: "Đáp án đúng 2", isCorrect: true },
            { id: "q2-c", optionKey: "C", content: "Sai 2", isCorrect: false },
            { id: "q2-d", optionKey: "D", content: "Sai 3", isCorrect: false },
          ],
        },
      ],
    };

    const now = new Date("2026-11-28T10:00:00Z");
    const result = buildAttemptResultDto({
      attempt: {
        id: "att-1",
        examPlanId: "plan-1",
        studentId: "stu-1",
        activeSessionToken: "sid-1",
        questionOrder: ["q2", "q1"],
        optionOrders: {
          q2: ["q2-b", "q2-a", "q2-c", "q2-d"],
          q1: ["q1-b", "q1-a", "q1-c", "q1-d"],
        },
        startedAt: now,
        expiresAt: now,
        extraMinutes: 0,
        submittedAt: now,
        status: "auto_expired",
        correctCount: 1,
        wrongCount: 0,
        blankCount: 1,
        score: "5.00",
        violationCount: 1,
        maxClientSeq: 1,
        lastSyncAt: now,
        createdAt: now,
        deletedAt: null,
      },
      plan: {
        id: "plan-1",
        planCode: "KSNK-01",
        name: "Ca 1",
        isTest: false,
        examId: "ex-1",
        examSnapshot: snapshot,
        roomName: "P1",
        durationMinutes: 45,
        scheduledStartAt: null,
        scheduledEndAt: null,
        actualStartAt: now,
        pausedAt: null,
        pausedTotalSeconds: 0,
        completedAt: null,
        planPasswordHash: "hash",
        status: "in_progress",
        createdBy: "admin-1",
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      student: { mssv: "0012345", fullName: "Nguyễn Văn A", className: "Y23" },
      snapshot,
      answersByQuestionId: new Map([["q2", "q2-b"]]),
    });

    expect(result.summary.score).toBe(5);
    expect(result.details[0].questionId).toBe("q2");
    expect(result.details[0].options[0].label).toBe("A");
    expect(result.details[0].isCorrect).toBe(true);
    expect(result.details[1].questionId).toBe("q1");
    expect(result.details[1].isBlank).toBe(true);
  });
});
