import { describe, expect, it } from "vitest";
import type { ExamSnapshot } from "../../../db/schema";
import {
  checkExamShiftWindow,
  computeAttemptExpiresAt,
  computeRemainingSeconds,
  formatCountdown,
  generateAttemptShuffle,
  scoreExamAttempt,
} from "../exam-engine";

function createSampleSnapshot(questionCount = 50): ExamSnapshot {
  return {
    examId: "exam-1",
    title: "Đề kiểm tra KSNK",
    version: 1,
    totalQuestions: questionCount,
    maxScore: 10,
    questions: Array.from({ length: questionCount }, (_, idx) => {
      const qId = `q-${idx + 1}`;
      return {
        id: qId,
        orderIndex: idx + 1,
        content: `Câu hỏi ${idx + 1}`,
        options: [
          { id: `${qId}-A`, optionKey: "A", content: "A", isCorrect: true },
          { id: `${qId}-B`, optionKey: "B", content: "B", isCorrect: false },
          { id: `${qId}-C`, optionKey: "C", content: "C", isCorrect: false },
          { id: `${qId}-D`, optionKey: "D", content: "D", isCorrect: false },
        ],
      };
    }),
  };
}

describe("exam-engine", () => {
  it("shuffles all 50 questions and 4 options without losing or duplicating items", () => {
    const snapshot = createSampleSnapshot(50);
    const { questionOrder, optionOrders } = generateAttemptShuffle(snapshot);

    expect(questionOrder).toHaveLength(50);
    expect(new Set(questionOrder).size).toBe(50);

    for (const q of snapshot.questions) {
      const opts = optionOrders[q.id];
      expect(opts).toHaveLength(4);
      expect(new Set(opts).size).toBe(4);
      for (const origOpt of q.options) {
        expect(opts).toContain(origOpt.id);
      }
    }
  });

  it("scores 50-question attempt accurately on 10-point scale (0.20 per correct answer)", () => {
    const snapshot = createSampleSnapshot(50);
    const answers = new Map<string, string>();

    // 37 câu đúng, 10 câu sai, 3 câu bỏ trống -> 37 * 0.2 = 7.40
    for (let i = 1; i <= 37; i++) {
      answers.set(`q-${i}`, `q-${i}-A`);
    }
    for (let i = 38; i <= 47; i++) {
      answers.set(`q-${i}`, `q-${i}-B`);
    }
    // Cho phép đổi đáp án: đổi câu 38 từ sai (B) sang đúng (A) -> 38 đúng = 7.60
    answers.set("q-38", "q-38-A");

    const result = scoreExamAttempt(snapshot, answers);
    expect(result.correctCount).toBe(38);
    expect(result.wrongCount).toBe(9);
    expect(result.blankCount).toBe(3);
    expect(result.score).toBe(7.6);
  });

  it("computes server-authoritative countdown and formats MM:SS cleanly", () => {
    const serverNow = new Date("2026-11-28T10:00:00.000Z").getTime();
    const expiresAt = "2026-11-28T10:45:00.000Z";
    // Giả sử đồng hồ máy sinh viên chạy chậm hơn Server 30 phút (-1800s)
    const studentLocalNow = serverNow - 30 * 60 * 1000;
    const serverOffsetMs = studentLocalNow - serverNow;

    const remaining = computeRemainingSeconds(expiresAt, serverOffsetMs, studentLocalNow);
    expect(remaining).toBe(45 * 60);
    expect(formatCountdown(remaining)).toBe("45:00");
    expect(formatCountdown(65)).toBe("01:05");
    expect(formatCountdown(-10)).toBe("00:00");
  });

  it("enforces exam shift open/end window and clamps attempt expiration at scheduledEndAt", () => {
    const startAt = new Date("2026-12-09T08:00:00.000Z");
    const endAt = new Date("2026-12-09T09:00:00.000Z");

    expect(
      checkExamShiftWindow(
        { status: "scheduled", scheduledStartAt: startAt, scheduledEndAt: endAt },
        new Date("2026-12-09T07:55:00.000Z")
      ).allowed
    ).toBe(false);

    expect(
      checkExamShiftWindow(
        { status: "scheduled", scheduledStartAt: startAt, scheduledEndAt: endAt },
        new Date("2026-12-09T08:15:00.000Z")
      ).allowed
    ).toBe(true);

    expect(
      checkExamShiftWindow(
        { status: "in_progress", scheduledStartAt: startAt, scheduledEndAt: endAt },
        new Date("2026-12-09T09:05:00.000Z")
      ).allowed
    ).toBe(false);

    // Started at 08:40 with 45 min duration -> clamped to shift end 09:00
    const lateStart = new Date("2026-12-09T08:40:00.000Z");
    expect(computeAttemptExpiresAt(lateStart, 45, endAt).toISOString()).toBe(
      "2026-12-09T09:00:00.000Z"
    );

    // Started at 08:05 with 45 min duration -> finishes at 08:50 before shift end 09:00
    const earlyStart = new Date("2026-12-09T08:05:00.000Z");
    expect(computeAttemptExpiresAt(earlyStart, 45, endAt).toISOString()).toBe(
      "2026-12-09T08:50:00.000Z"
    );
  });
});
