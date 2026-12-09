import ExcelJS from "exceljs";

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const commaIndex = result.indexOf(",");
      resolve(commaIndex >= 0 ? result.slice(commaIndex + 1) : result);
    };
    reader.onerror = () => reject(new Error("Không thể đọc file đã chọn."));
    reader.readAsDataURL(file);
  });
}

function triggerDownload(buffer: ArrayBuffer, fileName: string) {
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function downloadStudentImportTemplate() {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("DanhSachSinhVien");
  sheet.columns = [
    { header: "MSSV", key: "mssv", width: 20 },
    { header: "Họ và tên", key: "fullName", width: 32 },
    { header: "Lớp", key: "className", width: 18 },
    { header: "Email", key: "email", width: 28 },
    { header: "Mật khẩu", key: "password", width: 22 },
  ];

  // Định dạng cột MSSV và Mật khẩu là Text (@) để giữ nguyên số 0 ở đầu
  sheet.getColumn(1).numFmt = "@";
  sheet.getColumn(5).numFmt = "@";
  sheet.getRow(1).font = { bold: true };

  const buffer = await workbook.xlsx.writeBuffer();
  triggerDownload(buffer as ArrayBuffer, "Mau_Import_SinhVien_KSNK.xlsx");
}

export async function downloadQuestionImportTemplate() {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("DeThi_KSNK");
  sheet.columns = [
    { header: "STT", key: "stt", width: 8 },
    { header: "Nội dung câu hỏi", key: "content", width: 55 },
    { header: "A", key: "a", width: 28 },
    { header: "B", key: "b", width: 28 },
    { header: "C", key: "c", width: 28 },
    { header: "D", key: "d", width: 28 },
    { header: "Đáp án đúng", key: "correct", width: 15 },
    { header: "Giải thích", key: "explanation", width: 35 },
  ];
  sheet.getRow(1).font = { bold: true };

  const buffer = await workbook.xlsx.writeBuffer();
  triggerDownload(buffer as ArrayBuffer, "Mau_Import_CauHoi_50Cau_KSNK.xlsx");
}
