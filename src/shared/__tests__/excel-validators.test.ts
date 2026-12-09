import { describe, expect, it } from "vitest";
import {
  MAX_QUESTIONS_PER_EXAM,
  normalizeCellString,
  validateQuestionImportRows,
  validateStudentImportRows,
} from "../excel-validators";

describe("excel-validators", () => {
  it("preserves leading zeros in MSSV strings", () => {
    expect(normalizeCellString("0012345")).toBe("0012345");
    const res = validateStudentImportRows([
      {
        rowNumber: 2,
        mssv: "0012345",
        fullName: "Nguyễn Văn A",
        className: "YDK23",
        email: "a@edu.vn",
        password: "012345",
      },
      { rowNumber: 3, mssv: "0012345", fullName: "Trùng MSSV", className: "YDK23", email: "" },
      { rowNumber: 4, mssv: "", fullName: "Thiếu MSSV" },
      { rowNumber: 5, mssv: "2300999", fullName: "Sai email", email: "not-an-email" },
      { rowNumber: 6, mssv: "2300998", fullName: "MK quá ngắn", password: "123" },
    ]);

    expect(res.validRows).toHaveLength(1);
    expect(res.validRows[0].mssv).toBe("0012345");
    expect(res.validRows[0].password).toBe("012345");
    expect(res.duplicateInFileRows).toHaveLength(1);
    expect(res.duplicateInFileRows[0].rowNumber).toBe(3);
    expect(res.errorRows).toHaveLength(3);
  });

  it("validates question import up to 50 questions and rejects missing options or invalid keys", () => {
    const valid50 = Array.from({ length: MAX_QUESTIONS_PER_EXAM }, (_, idx) => ({
      rowNumber: idx + 2,
      orderIndex: idx + 1,
      content: `Câu hỏi kiểm soát nhiễm khuẩn số ${idx + 1}`,
      optionA: "Phương án A",
      optionB: "Phương án B",
      optionC: "Phương án C",
      optionD: "Phương án D",
      correctOption: "b",
    }));

    const okResult = validateQuestionImportRows(valid50);
    expect(okResult.validRows).toHaveLength(50);
    expect(okResult.validRows[0].correctOption).toBe("B");
    expect(okResult.errorRows).toHaveLength(0);

    const badResult = validateQuestionImportRows([
      ...valid50,
      {
        rowNumber: 52,
        orderIndex: 51,
        content: "Vượt 50 câu",
        optionA: "A",
        optionB: "B",
        optionC: "C",
        optionD: "D",
        correctOption: "A",
      },
      {
        rowNumber: 53,
        orderIndex: 1,
        content: "Trùng STT",
        optionA: "A",
        optionB: "B",
        optionC: "C",
        optionD: "",
        correctOption: "E",
      },
    ]);

    expect(badResult.validRows).toHaveLength(50);
    expect(badResult.errorRows).toHaveLength(2);
  });
});
