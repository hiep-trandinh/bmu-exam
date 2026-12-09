import type {
  OptionKey,
  QuestionImportErrorRow,
  QuestionImportRow,
  StudentImportErrorRow,
  StudentImportRow,
} from "./types";

export const MAX_QUESTIONS_PER_EXAM = 50;

export interface RawStudentRow {
  rowNumber: number;
  mssv: unknown;
  fullName: unknown;
  className?: unknown;
  email?: unknown;
  password?: unknown;
}

export interface RawQuestionRow {
  rowNumber: number;
  orderIndex: unknown;
  content: unknown;
  optionA: unknown;
  optionB: unknown;
  optionC: unknown;
  optionD: unknown;
  correctOption: unknown;
  explanation?: unknown;
}

/**
 * Chuẩn hóa giá trị ô Excel thành chuỗi giữ nguyên số 0 ở đầu (đặc biệt cho MSSV).
 */
export function normalizeCellString(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "object" && "text" in (value as Record<string, unknown>)) {
    return String((value as { text?: unknown }).text ?? "").trim();
  }
  if (typeof value === "object" && "result" in (value as Record<string, unknown>)) {
    return String((value as { result?: unknown }).result ?? "").trim();
  }
  return String(value).trim();
}

export function validateStudentImportRows(rows: RawStudentRow[]): {
  validRows: StudentImportRow[];
  duplicateInFileRows: StudentImportErrorRow[];
  errorRows: StudentImportErrorRow[];
} {
  const validRows: StudentImportRow[] = [];
  const duplicateInFileRows: StudentImportErrorRow[] = [];
  const errorRows: StudentImportErrorRow[] = [];
  const seenMssv = new Set<string>();

  for (const row of rows) {
    const mssv = normalizeCellString(row.mssv);
    const fullName = normalizeCellString(row.fullName);
    const className = normalizeCellString(row.className) || null;
    const email = normalizeCellString(row.email) || null;
    const password = normalizeCellString(row.password) || null;

    if (!mssv && !fullName) {
      continue;
    }
    if (!mssv) {
      errorRows.push({
        rowNumber: row.rowNumber,
        mssv: "",
        fullName,
        reason: "Thiếu mã số sinh viên (MSSV).",
      });
      continue;
    }
    if (mssv.length > 50 || /\s/.test(mssv)) {
      errorRows.push({
        rowNumber: row.rowNumber,
        mssv,
        fullName,
        reason: "MSSV không hợp lệ (không được chứa khoảng trắng và tối đa 50 ký tự).",
      });
      continue;
    }
    if (!fullName) {
      errorRows.push({
        rowNumber: row.rowNumber,
        mssv,
        fullName: "",
        reason: "Thiếu họ và tên sinh viên.",
      });
      continue;
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errorRows.push({
        rowNumber: row.rowNumber,
        mssv,
        fullName,
        reason: "Định dạng email không hợp lệ.",
      });
      continue;
    }
    if (password && (password.length < 4 || password.length > 50)) {
      errorRows.push({
        rowNumber: row.rowNumber,
        mssv,
        fullName,
        reason: "Mật khẩu đăng nhập phải từ 4 đến 50 ký tự (hoặc để trống).",
      });
      continue;
    }

    const normalizedKey = mssv.toLowerCase();
    if (seenMssv.has(normalizedKey)) {
      duplicateInFileRows.push({
        rowNumber: row.rowNumber,
        mssv,
        fullName,
        reason: `Trùng MSSV "${mssv}" trong cùng file Excel.`,
      });
      continue;
    }
    seenMssv.add(normalizedKey);

    validRows.push({
      rowNumber: row.rowNumber,
      mssv,
      fullName,
      className,
      email,
      password,
    });
  }

  return { validRows, duplicateInFileRows, errorRows };
}

export function validateQuestionImportRows(rows: RawQuestionRow[]): {
  validRows: QuestionImportRow[];
  errorRows: QuestionImportErrorRow[];
} {
  const validRows: QuestionImportRow[] = [];
  const errorRows: QuestionImportErrorRow[] = [];
  const seenOrder = new Set<number>();
  const seenContent = new Set<string>();

  for (const row of rows) {
    const orderRaw = normalizeCellString(row.orderIndex);
    const content = normalizeCellString(row.content);
    const optionA = normalizeCellString(row.optionA);
    const optionB = normalizeCellString(row.optionB);
    const optionC = normalizeCellString(row.optionC);
    const optionD = normalizeCellString(row.optionD);
    const correctRaw = normalizeCellString(row.correctOption).toUpperCase();
    const explanation = normalizeCellString(row.explanation) || null;

    if (!orderRaw && !content && !optionA && !optionB && !optionC && !optionD) {
      continue;
    }

    const contentPreview = content.slice(0, 80);
    const orderNum = Number(orderRaw);
    if (!Number.isInteger(orderNum) || orderNum < 1 || orderNum > MAX_QUESTIONS_PER_EXAM) {
      errorRows.push({
        rowNumber: row.rowNumber,
        orderIndexRaw: orderRaw,
        contentPreview,
        reason: `STT phải là số nguyên từ 1 đến ${MAX_QUESTIONS_PER_EXAM}.`,
      });
      continue;
    }
    if (seenOrder.has(orderNum)) {
      errorRows.push({
        rowNumber: row.rowNumber,
        orderIndexRaw: orderRaw,
        contentPreview,
        reason: `Trùng STT ${orderNum} trong file.`,
      });
      continue;
    }
    if (!content) {
      errorRows.push({
        rowNumber: row.rowNumber,
        orderIndexRaw: orderRaw,
        contentPreview,
        reason: "Nội dung câu hỏi không được để trống.",
      });
      continue;
    }
    if (!optionA || !optionB || !optionC || !optionD) {
      errorRows.push({
        rowNumber: row.rowNumber,
        orderIndexRaw: orderRaw,
        contentPreview,
        reason: "Phải có đầy đủ 4 lựa chọn A, B, C, D.",
      });
      continue;
    }
    if (!["A", "B", "C", "D"].includes(correctRaw)) {
      errorRows.push({
        rowNumber: row.rowNumber,
        orderIndexRaw: orderRaw,
        contentPreview,
        reason: "Đáp án đúng phải là một trong các giá trị A, B, C, D.",
      });
      continue;
    }
    const contentKey = content.toLowerCase().replace(/\s+/g, " ");
    if (seenContent.has(contentKey)) {
      errorRows.push({
        rowNumber: row.rowNumber,
        orderIndexRaw: orderRaw,
        contentPreview,
        reason: "Nội dung câu hỏi bị trùng lặp trong file.",
      });
      continue;
    }

    if (validRows.length >= MAX_QUESTIONS_PER_EXAM) {
      errorRows.push({
        rowNumber: row.rowNumber,
        orderIndexRaw: orderRaw,
        contentPreview,
        reason: `Vượt quá giới hạn tối đa ${MAX_QUESTIONS_PER_EXAM} câu hỏi mỗi đề.`,
      });
      continue;
    }

    seenOrder.add(orderNum);
    seenContent.add(contentKey);
    validRows.push({
      rowNumber: row.rowNumber,
      orderIndex: orderNum,
      content,
      optionA,
      optionB,
      optionC,
      optionD,
      correctOption: correctRaw as OptionKey,
      explanation,
    });
  }

  return { validRows, errorRows };
}
