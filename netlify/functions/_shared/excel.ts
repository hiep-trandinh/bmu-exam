import ExcelJS from "exceljs";
import {
  normalizeCellString,
  validateQuestionImportRows,
  validateStudentImportRows,
  type RawQuestionRow,
  type RawStudentRow,
} from "../../../src/shared/excel-validators";
import { HttpError } from "./http";

function findHeaderIndex(headers: string[], candidates: string[]): number {
  const normalized = headers.map((h) => h.toLowerCase().replace(/\s+/g, " ").trim());
  for (const candidate of candidates) {
    const idx = normalized.findIndex((h) => h === candidate || h.includes(candidate));
    if (idx >= 0) return idx + 1;
  }
  return -1;
}

export async function parseStudentsExcelBase64(base64Content: string) {
  const workbook = new ExcelJS.Workbook();
  const buffer = Buffer.from(base64Content, "base64");
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) {
    throw new HttpError(400, "VALIDATION_ERROR", "File Excel không có trang tính (sheet) nào.");
  }

  const headerRow = sheet.getRow(1);
  const headers: string[] = [];
  headerRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
    headers[colNumber - 1] = normalizeCellString(cell.value);
  });

  const mssvCol = findHeaderIndex(headers, ["mssv", "mã số sinh viên", "ma so sinh vien", "mã sv"]);
  const nameCol = findHeaderIndex(headers, ["họ và tên", "ho va ten", "họ tên", "ho ten"]);
  const classCol = findHeaderIndex(headers, ["lớp", "lop"]);
  const emailCol = findHeaderIndex(headers, ["email"]);
  const passwordCol = findHeaderIndex(headers, ["mật khẩu", "mat khau", "password"]);

  if (mssvCol < 0 || nameCol < 0) {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      "File Excel thiếu cột bắt buộc: 'MSSV' và 'Họ và tên'."
    );
  }

  const rawRows: RawStudentRow[] = [];
  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return;
    rawRows.push({
      rowNumber,
      mssv: row.getCell(mssvCol).value,
      fullName: row.getCell(nameCol).value,
      className: classCol > 0 ? row.getCell(classCol).value : null,
      email: emailCol > 0 ? row.getCell(emailCol).value : null,
      password: passwordCol > 0 ? row.getCell(passwordCol).value : null,
    });
  });

  return validateStudentImportRows(rawRows);
}

export async function parseQuestionsExcelBase64(base64Content: string) {
  const workbook = new ExcelJS.Workbook();
  const buffer = Buffer.from(base64Content, "base64");
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) {
    throw new HttpError(400, "VALIDATION_ERROR", "File Excel không có trang tính (sheet) nào.");
  }

  const headerRow = sheet.getRow(1);
  const headers: string[] = [];
  headerRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
    headers[colNumber - 1] = normalizeCellString(cell.value);
  });

  const sttCol = findHeaderIndex(headers, ["stt"]);
  const contentCol = findHeaderIndex(headers, ["nội dung câu hỏi", "noi dung cau hoi", "nội dung", "câu hỏi"]);
  const colA = findHeaderIndex(headers, ["a", "đáp án a"]);
  const colB = findHeaderIndex(headers, ["b", "đáp án b"]);
  const colC = findHeaderIndex(headers, ["c", "đáp án c"]);
  const colD = findHeaderIndex(headers, ["d", "đáp án d"]);
  const correctCol = findHeaderIndex(headers, ["đáp án đúng", "dap an dung", "đáp án"]);
  const explanationCol = findHeaderIndex(headers, ["giải thích", "giai thich"]);

  if (sttCol < 0 || contentCol < 0 || colA < 0 || colB < 0 || colC < 0 || colD < 0 || correctCol < 0) {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      "File Excel thiếu cột chuẩn: STT, Nội dung câu hỏi, A, B, C, D, Đáp án đúng."
    );
  }

  const rawRows: RawQuestionRow[] = [];
  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return;
    rawRows.push({
      rowNumber,
      orderIndex: row.getCell(sttCol).value,
      content: row.getCell(contentCol).value,
      optionA: row.getCell(colA).value,
      optionB: row.getCell(colB).value,
      optionC: row.getCell(colC).value,
      optionD: row.getCell(colD).value,
      correctOption: row.getCell(correctCol).value,
      explanation: explanationCol > 0 ? row.getCell(explanationCol).value : null,
    });
  });

  return validateQuestionImportRows(rawRows);
}
