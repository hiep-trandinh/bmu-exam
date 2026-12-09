import type { ExamSnapshot } from "../../db/schema";
import type { OptionKey, StudentExamQuestionDto } from "./types";

export const OPTION_LABELS: OptionKey[] = ["A", "B", "C", "D"];

/**
 * Tạo payload đề thi gửi cho thí sinh khi đang thi.
 * Tuyệt đối loại bỏ trường `isCorrect` để chống lộ đáp án qua DevTools/Network.
 */
export function buildStudentQuestionsPayload(
  snapshot: ExamSnapshot,
  questionOrder: string[],
  optionOrders: Record<string, string[]>
): StudentExamQuestionDto[] {
  const questionMap = new Map(snapshot.questions.map((q) => [q.id, q]));

  return questionOrder
    .map((qId, idx) => {
      const q = questionMap.get(qId);
      if (!q) return null;
      const optIds = optionOrders[qId] ?? q.options.map((o) => o.id);
      const optMap = new Map(q.options.map((o) => [o.id, o]));
      const options = optIds
        .map((optId, optIdx) => {
          const opt = optMap.get(optId);
          if (!opt) return null;
          return {
            optionId: opt.id,
            label: (OPTION_LABELS[optIdx] ?? opt.optionKey) as OptionKey,
            content: opt.content,
          };
        })
        .filter((o): o is NonNullable<typeof o> => o !== null);

      return {
        questionId: q.id,
        displayOrder: idx + 1,
        content: q.content,
        options,
      };
    })
    .filter((q): q is StudentExamQuestionDto => q !== null);
}

/**
 * Xáo trộn mảng theo thuật toán Fisher-Yates (không làm biến đổi mảng gốc).
 */
export function shuffleArray<T>(items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function generateAttemptShuffle(snapshot: ExamSnapshot): {
  questionOrder: string[];
  optionOrders: Record<string, string[]>;
} {
  const shuffledQuestions = shuffleArray(snapshot.questions);
  const questionOrder = shuffledQuestions.map((q) => q.id);
  const optionOrders: Record<string, string[]> = {};

  for (const q of shuffledQuestions) {
    optionOrders[q.id] = shuffleArray(q.options.map((o) => o.id));
  }

  return { questionOrder, optionOrders };
}

export interface ScoreCalculationResult {
  correctCount: number;
  wrongCount: number;
  blankCount: number;
  score: number;
}

/**
 * Chấm điểm bài thi dựa trên snapshot đóng băng của đề thi:
 * - Mặc định 50 câu, thang 10 -> 0.20 điểm/câu đúng, sai 0, bỏ trống 0, làm tròn 2 chữ số thập phân.
 */
export function scoreExamAttempt(
  snapshot: ExamSnapshot,
  answersByQuestionId: Map<string, string>
): ScoreCalculationResult {
  const totalQuestions = snapshot.questions.length || snapshot.totalQuestions || 50;
  let correctCount = 0;
  let wrongCount = 0;
  let blankCount = 0;

  for (const q of snapshot.questions) {
    const selectedOptionId = answersByQuestionId.get(q.id);
    if (!selectedOptionId) {
      blankCount++;
      continue;
    }
    const matchedOpt = q.options.find((o) => o.id === selectedOptionId);
    if (matchedOpt?.isCorrect) {
      correctCount++;
    } else {
      wrongCount++;
    }
  }

  const rawScore = (correctCount / totalQuestions) * snapshot.maxScore;
  const score = Math.round(rawScore * 100) / 100;

  return {
    correctCount,
    wrongCount,
    blankCount,
    score,
  };
}

/**
 * Tính số giây còn lại dựa trên mốc expiresAt từ Server và độ lệch đồng hồ thiết bị.
 */
export function computeRemainingSeconds(
  expiresAtIso: string,
  serverOffsetMs: number,
  nowMs: number = Date.now()
): number {
  const expiresMs = new Date(expiresAtIso).getTime();
  const alignedNowMs = nowMs - serverOffsetMs;
  return Math.max(0, Math.floor((expiresMs - alignedNowMs) / 1000));
}

export function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(clamped / 60);
  const seconds = clamped % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/**
 * Hợp nhất đáp án đã xác nhận từ Server với hàng đợi local chưa đồng bộ (pending).
 * Đảm bảo chỉ các câu chưa đồng bộ mới ghi đè lên trạng thái Server khi khôi phục phiên.
 */
export function mergeRecoveredAnswers(
  serverAnswers: Record<string, string>,
  pendingItems: Array<{ questionId: string; selectedOptionId: string }>
): Record<string, string> {
  const merged: Record<string, string> = { ...serverAnswers };
  for (const item of pendingItems) {
    merged[item.questionId] = item.selectedOptionId;
  }
  return merged;
}

/**
 * Kiểm tra ca thi có đang nằm trong khung thời gian mở / kết thúc hợp lệ hay không.
 */
export function checkExamShiftWindow(
  plan: {
    status: string;
    scheduledStartAt?: Date | null;
    scheduledEndAt?: Date | null;
  },
  now: Date = new Date()
): { allowed: boolean; message?: string } {
  const startAt = plan.scheduledStartAt ?? null;
  const endAt = plan.scheduledEndAt ?? null;

  if (startAt && now < startAt) {
    return {
      allowed: false,
      message: `Ca thi chưa đến giờ mở (Mở lúc ${startAt.toLocaleString("vi-VN")}). Vui lòng quay lại đúng giờ quy định.`,
    };
  }

  if (endAt && now > endAt) {
    return {
      allowed: false,
      message: `Ca thi đã quá thời gian kết thúc (${endAt.toLocaleString("vi-VN")}).`,
    };
  }

  return { allowed: true };
}

/**
 * Tính thời điểm hết giờ của lượt làm bài: giới hạn bởi thời lượng bài thi và giờ kết thúc ca thi (nếu có).
 */
export function computeAttemptExpiresAt(
  startedAt: Date,
  durationMinutes: number,
  scheduledEndAt?: Date | null
): Date {
  const durationEndMs = startedAt.getTime() + durationMinutes * 60 * 1000;
  if (scheduledEndAt && scheduledEndAt.getTime() > startedAt.getTime()) {
    return new Date(Math.min(durationEndMs, scheduledEndAt.getTime()));
  }
  return new Date(durationEndMs);
}
