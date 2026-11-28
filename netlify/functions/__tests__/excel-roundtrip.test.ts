import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { parseQuestionsExcelBase64, parseStudentsExcelBase64 } from "../_shared/excel";

describe("excel-roundtrip binary parsing", () => {
  it("parses .xlsx students preserving leading zeros on MSSV and catching duplicates/errors", async () => {
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet("SV");
    sheet.addRow(["MSSV", "Họ và tên", "Lớp", "Email"]);
    const r1 = sheet.addRow(["0001234", "Nguyễn Văn A", "YĐK23A", "a@edu.vn"]);
    r1.getCell(1).numFmt = "@";
    sheet.addRow(["0001234", "Trùng MSSV", "YĐK23A", ""]);
    sheet.addRow(["", "Thiếu MSSV", "YĐK23A", ""]);

    const buf = Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer);
    const preview = await parseStudentsExcelBase64(buf.toString("base64"));

    expect(preview.validRows).toHaveLength(1);
    expect(preview.validRows[0].mssv).toBe("0001234");
    expect(preview.duplicateInFileRows).toHaveLength(1);
    expect(preview.errorRows).toHaveLength(1);
  });

  it("parses .xlsx 50 questions cleanly and flags 51st question", async () => {
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet("Questions");
    sheet.addRow(["STT", "Nội dung câu hỏi", "A", "B", "C", "D", "Đáp án đúng", "Giải thích"]);
    for (let i = 1; i <= 51; i++) {
      sheet.addRow([i, `Câu hỏi KSNK số ${i}`, "Đáp án A", "Đáp án B", "Đáp án C", "Đáp án D", "C", ""]);
    }

    const buf = Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer);
    const preview = await parseQuestionsExcelBase64(buf.toString("base64"));

    expect(preview.validRows).toHaveLength(50);
    expect(preview.validRows[0].correctOption).toBe("C");
    expect(preview.errorRows).toHaveLength(1);
    expect(preview.errorRows[0].rowNumber).toBe(52);
  });
});
