import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Download,
  Lock,
  Plus,
  Search,
  Unlock,
  Upload,
  Pencil,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Trash2,
} from "lucide-react";
import { apiRequest, ApiClientError } from "../../api/client";
import type { StudentDto, StudentImportPreviewResult } from "../../shared/types";
import { downloadStudentImportTemplate, fileToBase64 } from "../../utils/excel-templates";

export function StudentsPage() {
  const [students, setStudents] = useState<StudentDto[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Add/Edit Modal
  const [editingStudent, setEditingStudent] = useState<StudentDto | null>(null);
  const [showFormModal, setShowFormModal] = useState(false);
  const [formMssv, setFormMssv] = useState("");
  const [formName, setFormName] = useState("");
  const [formClass, setFormClass] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formPassword, setFormPassword] = useState("");
  const [savingForm, setSavingForm] = useState(false);

  // Import Excel Modal
  const [showImportModal, setShowImportModal] = useState(false);
  const [previewData, setPreviewData] = useState<StudentImportPreviewResult | null>(null);
  const [updateExisting, setUpdateExisting] = useState(true);
  const [importing, setImporting] = useState(false);

  // Selection & Delete Modal
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deleteTargets, setDeleteTargets] = useState<StudentDto[] | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadStudents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        search: search.trim(),
        page: String(page),
        limit: "50",
      });
      const data = await apiRequest<{ students: StudentDto[]; total: number }>(
        `/api/admin/students?${params.toString()}`
      );
      setStudents(data.students);
      setTotal(data.total);
      setSelectedIds([]);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không tải được danh sách sinh viên.");
    } finally {
      setLoading(false);
    }
  }, [search, page]);

  useEffect(() => {
    void loadStudents();
  }, [loadStudents]);

  function openCreateModal() {
    setEditingStudent(null);
    setFormMssv("");
    setFormName("");
    setFormClass("");
    setFormEmail("");
    setFormPassword("");
    setShowFormModal(true);
  }

  function openEditModal(stu: StudentDto) {
    setEditingStudent(stu);
    setFormMssv(stu.mssv);
    setFormName(stu.fullName);
    setFormClass(stu.className ?? "");
    setFormEmail(stu.email ?? "");
    setFormPassword("");
    setShowFormModal(true);
  }

  async function handleSaveStudent(e: FormEvent) {
    e.preventDefault();
    const trimmedPassword = formPassword.trim();
    if (trimmedPassword.length > 0 && trimmedPassword.length < 4) {
      setError("Mật khẩu đăng nhập của sinh viên phải có ít nhất 4 ký tự.");
      return;
    }

    setSavingForm(true);
    setError(null);
    try {
      const payload = {
        mssv: formMssv.trim(),
        fullName: formName.trim(),
        className: formClass.trim() || null,
        email: formEmail.trim() || null,
        ...(trimmedPassword ? { password: trimmedPassword } : {}),
      };
      if (editingStudent) {
        await apiRequest(`/api/admin/students/${editingStudent.id}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        setNotice(`Đã cập nhật sinh viên ${payload.mssv}.`);
      } else {
        await apiRequest("/api/admin/students", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        setNotice(`Đã thêm sinh viên ${payload.mssv}.`);
      }
      setShowFormModal(false);
      await loadStudents();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không thể lưu thông tin sinh viên.");
    } finally {
      setSavingForm(false);
    }
  }

  async function handleToggleActive(stu: StudentDto) {
    setError(null);
    try {
      await apiRequest(`/api/admin/students/${stu.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !stu.isActive }),
      });
      setNotice(
        stu.isActive
          ? `Đã khóa tài khoản ${stu.mssv}.`
          : `Đã mở khóa tài khoản ${stu.mssv}.`
      );
      await loadStudents();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không đổi được trạng thái tài khoản.");
    }
  }

  function toggleSelectAllOnPage() {
    if (students.length === 0) return;
    if (selectedIds.length === students.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(students.map((s) => s.id));
    }
  }

  function toggleSelectOne(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  async function handleConfirmDelete() {
    if (!deleteTargets || deleteTargets.length === 0) return;
    setDeleting(true);
    setError(null);
    setNotice(null);
    try {
      if (deleteTargets.length === 1) {
        const target = deleteTargets[0];
        await apiRequest(`/api/admin/students/${target.id}`, { method: "DELETE" });
        setNotice(`Đã xóa tài khoản sinh viên ${target.mssv} (${target.fullName}).`);
      } else {
        const res = await apiRequest<{ deletedCount: number }>("/api/admin/students/bulk-delete", {
          method: "POST",
          body: JSON.stringify({ studentIds: deleteTargets.map((s) => s.id) }),
        });
        setNotice(`Đã xóa ${res.deletedCount} tài khoản sinh viên đã chọn.`);
      }
      setDeleteTargets(null);
      await loadStudents();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không thể xóa tài khoản sinh viên.");
    } finally {
      setDeleting(false);
    }
  }

  async function handleSelectExcel(file: File | undefined) {
    if (!file) return;
    setError(null);
    setImporting(true);
    try {
      const base64 = await fileToBase64(file);
      const preview = await apiRequest<StudentImportPreviewResult>(
        "/api/admin/students/import-preview",
        {
          method: "POST",
          body: JSON.stringify({ fileBase64: base64 }),
        }
      );
      setPreviewData(preview);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Lỗi đọc file Excel sinh viên.");
    } finally {
      setImporting(false);
    }
  }

  async function handleCommitImport() {
    if (!previewData) return;
    const rowsToCommit = updateExisting
      ? [...previewData.validRows, ...previewData.existingInDbRows]
      : previewData.validRows;

    if (rowsToCommit.length === 0) {
      setError("Không có dòng hợp lệ nào để lưu.");
      return;
    }

    setImporting(true);
    setError(null);
    try {
      const res = await apiRequest<{
        insertedCount: number;
        updatedCount: number;
        skippedCount: number;
      }>("/api/admin/students/import-commit", {
        method: "POST",
        body: JSON.stringify({ rows: rowsToCommit, updateExisting }),
      });
      setNotice(
        `Import hoàn tất: Thêm mới ${res.insertedCount}, Cập nhật ${res.updatedCount}, Bỏ qua ${res.skippedCount}.`
      );
      setShowImportModal(false);
      setPreviewData(null);
      await loadStudents();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Import sinh viên thất bại.");
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Quản lý Sinh viên</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Tổng số: <span className="font-semibold text-slate-700">{total}</span> sinh viên (giữ nguyên số 0 ở đầu MSSV)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => void downloadStudentImportTemplate()}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 text-sm font-medium cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Tải file mẫu
          </button>
          <button
            onClick={() => {
              setPreviewData(null);
              setShowImportModal(true);
            }}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-teal-600 bg-teal-50 text-teal-800 hover:bg-teal-100 text-sm font-medium cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            Import Excel
          </button>
          <button
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Thêm sinh viên
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setPage(1);
                setSearch(e.target.value);
              }}
              placeholder="Tìm theo MSSV hoặc họ và tên..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>

          {selectedIds.length > 0 && (
            <button
              type="button"
              onClick={() => setDeleteTargets(students.filter((s) => selectedIds.includes(s.id)))}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Xóa đã chọn ({selectedIds.length})
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 w-10">
                  <input
                    type="checkbox"
                    aria-label="Chọn tất cả sinh viên trên trang"
                    checked={students.length > 0 && selectedIds.length === students.length}
                    onChange={toggleSelectAllOnPage}
                    className="rounded border-slate-300 cursor-pointer"
                  />
                </th>
                <th className="px-4 py-3">MSSV</th>
                <th className="px-4 py-3">Họ và tên</th>
                <th className="px-4 py-3">Lớp</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Trạng thái</th>
                <th className="px-4 py-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    Đang tải danh sách sinh viên...
                  </td>
                </tr>
              ) : students.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    Chưa có sinh viên nào phù hợp. Hãy thêm thủ công hoặc Import từ Excel.
                  </td>
                </tr>
              ) : (
                students.map((stu) => (
                  <tr key={stu.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        aria-label={`Chọn sinh viên ${stu.mssv}`}
                        checked={selectedIds.includes(stu.id)}
                        onChange={() => toggleSelectOne(stu.id)}
                        className="rounded border-slate-300 cursor-pointer"
                      />
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold text-slate-900">{stu.mssv}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">{stu.fullName}</td>
                    <td className="px-4 py-3 text-slate-600">{stu.className || "—"}</td>
                    <td className="px-4 py-3 text-slate-600">{stu.email || "—"}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                            stu.isActive
                              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                              : "bg-red-50 text-red-700 border border-red-200"
                          }`}
                        >
                          {stu.isActive ? "Đang hoạt động" : "Đã khóa"}
                        </span>
                        {stu.hasPassword && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-indigo-50 text-indigo-700 border border-indigo-200">
                            Có MK riêng
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                      <button
                        onClick={() => openEditModal(stu)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 text-xs font-medium cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Sửa
                      </button>
                      <button
                        onClick={() => void handleToggleActive(stu)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 text-xs font-medium cursor-pointer"
                      >
                        {stu.isActive ? (
                          <>
                            <Lock className="w-3.5 h-3.5 text-amber-600" />
                            Khóa
                          </>
                        ) : (
                          <>
                            <Unlock className="w-3.5 h-3.5 text-emerald-600" />
                            Mở khóa
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTargets([stu])}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-red-200 text-red-700 hover:bg-red-50 text-xs font-medium cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Xóa
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {total > 50 && (
          <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-between text-sm text-slate-600">
            <span>Trang {page}</span>
            <div className="space-x-2">
              <button
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="px-3 py-1 rounded border border-slate-300 disabled:opacity-40 cursor-pointer"
              >
                Trước
              </button>
              <button
                disabled={page * 50 >= total}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1 rounded border border-slate-300 disabled:opacity-40 cursor-pointer"
              >
                Sau
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Modal Thêm / Sửa Sinh viên */}
      {showFormModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl">
            <h2 className="text-lg font-bold text-slate-900 mb-4">
              {editingStudent ? "Cập nhật thông tin sinh viên" : "Thêm sinh viên mới"}
            </h2>
            <form onSubmit={handleSaveStudent} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">MSSV *</label>
                <input
                  type="text"
                  required
                  value={formMssv}
                  onChange={(e) => setFormMssv(e.target.value)}
                  placeholder="Ví dụ: 0012345"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Họ và tên *</label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Nguyễn Văn A"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Lớp</label>
                <input
                  type="text"
                  value={formClass}
                  onChange={(e) => setFormClass(e.target.value)}
                  placeholder="YĐK23A"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Email</label>
                <input
                  type="email"
                  value={formEmail}
                  onChange={(e) => setFormEmail(e.target.value)}
                  placeholder="sv@example.edu.vn"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  {editingStudent
                    ? "Mật khẩu đăng nhập mới (để trống nếu giữ nguyên)"
                    : "Mật khẩu đăng nhập (>= 4 ký tự, tùy chọn)"}
                </label>
                <input
                  type="text"
                  minLength={4}
                  maxLength={50}
                  value={formPassword}
                  onChange={(e) => setFormPassword(e.target.value)}
                  placeholder={
                    editingStudent
                      ? "Nhập mật khẩu mới nếu muốn thay đổi"
                      : "Để trống nếu dùng mật khẩu phòng thi"
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Sinh viên có thể đăng nhập vào ca thi bằng mật khẩu này hoặc mật khẩu chung của kế hoạch thi.
                </p>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowFormModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={savingForm}
                  className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium disabled:opacity-50 cursor-pointer"
                >
                  {savingForm ? "Đang lưu..." : "Lưu thông tin"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Import Excel có bước Preview */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[90vh] flex flex-col shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Import danh sách Sinh viên từ Excel</h2>
                <p className="text-xs text-slate-500">
                  Cột chuẩn: MSSV (kiểu chuỗi giữ số 0), Họ và tên, Lớp, Email, Mật khẩu (tùy chọn &gt;= 4 ký tự)
                </p>
              </div>
              <button
                onClick={() => setShowImportModal(false)}
                className="text-slate-400 hover:text-slate-600 text-sm font-medium cursor-pointer"
              >
                Đóng
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5 flex-1">
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  onChange={(e) => void handleSelectExcel(e.target.files?.[0])}
                  className="text-sm text-slate-600 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-semibold file:bg-teal-50 file:text-teal-700 hover:file:bg-teal-100 cursor-pointer"
                />
                {importing && <span className="text-sm text-teal-700">Đang kiểm tra dữ liệu...</span>}
              </div>

              {previewData && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                      <div className="flex items-center gap-1.5 text-emerald-700 text-xs font-semibold">
                        <CheckCircle2 className="w-4 h-4" /> Thêm mới hợp lệ
                      </div>
                      <div className="text-2xl font-bold text-emerald-900 mt-1">
                        {previewData.validRows.length}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                      <div className="flex items-center gap-1.5 text-amber-700 text-xs font-semibold">
                        <AlertTriangle className="w-4 h-4" /> Đã có trong hệ thống
                      </div>
                      <div className="text-2xl font-bold text-amber-900 mt-1">
                        {previewData.existingInDbRows.length}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-orange-50 border border-orange-200">
                      <div className="flex items-center gap-1.5 text-orange-700 text-xs font-semibold">
                        <AlertTriangle className="w-4 h-4" /> Trùng trong file
                      </div>
                      <div className="text-2xl font-bold text-orange-900 mt-1">
                        {previewData.duplicateInFileRows.length}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-red-50 border border-red-200">
                      <div className="flex items-center gap-1.5 text-red-700 text-xs font-semibold">
                        <XCircle className="w-4 h-4" /> Dòng lỗi
                      </div>
                      <div className="text-2xl font-bold text-red-900 mt-1">
                        {previewData.errorRows.length}
                      </div>
                    </div>
                  </div>

                  {previewData.existingInDbRows.length > 0 && (
                    <label className="flex items-center gap-2 text-sm text-slate-700 bg-amber-50/70 border border-amber-200 rounded-lg px-3 py-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={updateExisting}
                        onChange={(e) => setUpdateExisting(e.target.checked)}
                        className="rounded border-slate-300"
                      />
                      Cập nhật Họ tên / Lớp / Email / Mật khẩu (nếu có) cho {previewData.existingInDbRows.length} MSSV đã tồn tại (không ảnh hưởng điểm/bài thi cũ)
                    </label>
                  )}

                  {(previewData.errorRows.length > 0 || previewData.duplicateInFileRows.length > 0) && (
                    <div className="border border-red-200 rounded-xl overflow-hidden">
                      <div className="bg-red-50 px-4 py-2 text-xs font-bold text-red-800">
                        Chi tiết dòng lỗi / trùng MSSV trong file
                      </div>
                      <div className="max-h-44 overflow-y-auto divide-y divide-red-100 text-xs">
                        {[...previewData.errorRows, ...previewData.duplicateInFileRows].map((err, idx) => (
                          <div key={idx} className="px-4 py-2 flex justify-between gap-4">
                            <span className="font-mono text-slate-700">
                              Dòng {err.rowNumber}: {err.mssv || "(trống)"} - {err.fullName || "(trống)"}
                            </span>
                            <span className="text-red-700 font-medium">{err.reason}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {previewData.validRows.length > 0 && (
                    <div className="border border-slate-200 rounded-xl overflow-hidden">
                      <div className="bg-slate-50 px-4 py-2 text-xs font-bold text-slate-700">
                        Xem trước danh sách hợp lệ ({previewData.validRows.length} sinh viên mới)
                      </div>
                      <div className="max-h-52 overflow-y-auto">
                        <table className="w-full text-xs text-left">
                          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                            <tr>
                              <th className="px-3 py-2">Dòng</th>
                              <th className="px-3 py-2">MSSV</th>
                              <th className="px-3 py-2">Họ và tên</th>
                              <th className="px-3 py-2">Lớp</th>
                              <th className="px-3 py-2">Mật khẩu</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {previewData.validRows.slice(0, 50).map((row) => (
                              <tr key={row.rowNumber}>
                                <td className="px-3 py-1.5 text-slate-400">{row.rowNumber}</td>
                                <td className="px-3 py-1.5 font-mono font-semibold">{row.mssv}</td>
                                <td className="px-3 py-1.5">{row.fullName}</td>
                                <td className="px-3 py-1.5 text-slate-500">{row.className || "—"}</td>
                                <td className="px-3 py-1.5 font-mono text-slate-700">
                                  {row.password ? (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                                      {row.password}
                                    </span>
                                  ) : (
                                    <span className="text-slate-400 font-sans">Theo phòng thi</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-200 flex justify-end gap-2">
              <button
                onClick={() => setShowImportModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 cursor-pointer"
              >
                Đóng
              </button>
              <button
                disabled={!previewData || importing}
                onClick={() => void handleCommitImport()}
                className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-medium cursor-pointer"
              >
                Xác nhận Import vào hệ thống
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Xác nhận xóa tài khoản sinh viên */}
      {deleteTargets && deleteTargets.length > 0 && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl">
            <h2 className="text-lg font-bold text-red-700 mb-2">
              {deleteTargets.length === 1
                ? "Xác nhận xóa tài khoản sinh viên"
                : `Xác nhận xóa ${deleteTargets.length} tài khoản sinh viên`}
            </h2>
            {deleteTargets.length === 1 ? (
              <div className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-sm text-slate-700 mb-3 space-y-1">
                <div>
                  <span className="text-slate-500">MSSV:</span>{" "}
                  <strong className="font-mono text-slate-900">{deleteTargets[0].mssv}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Họ và tên:</span>{" "}
                  <strong className="text-slate-900">{deleteTargets[0].fullName}</strong>
                </div>
                {deleteTargets[0].className && (
                  <div>
                    <span className="text-slate-500">Lớp:</span> {deleteTargets[0].className}
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-700 mb-3">
                Danh sách MSSV:{" "}
                <strong className="font-mono">
                  {deleteTargets
                    .slice(0, 5)
                    .map((s) => s.mssv)
                    .join(", ")}
                  {deleteTargets.length > 5 ? `, ... (+${deleteTargets.length - 5})` : ""}
                </strong>
              </div>
            )}
            <p className="text-xs text-slate-600 mb-5 leading-relaxed">
              Tài khoản bị xóa sẽ không thể đăng nhập dự thi và bị gỡ khỏi các kế hoạch thi chưa
              bắt đầu. Hệ thống chặn xóa nếu sinh viên đang trong ca thi diễn ra hoặc tạm dừng.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTargets(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                {deleting ? "Đang xóa..." : "Xác nhận xóa"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
