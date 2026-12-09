import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  ShieldPlus,
  Trash2,
  Unlock,
  Users,
} from "lucide-react";
import { apiRequest, ApiClientError } from "../../api/client";
import {
  PLAN_STATUS_LABELS,
  type AdminAccountDto,
  type AdminUserDto,
  type ExamPlanStatus,
} from "../../shared/types";

interface AccountsPageProps {
  currentUser: AdminUserDto;
}

interface ActivePlanOption {
  id: string;
  planCode: string;
  name: string;
  status: ExamPlanStatus;
}

export function AccountsPage({ currentUser }: AccountsPageProps) {
  const [accounts, setAccounts] = useState<AdminAccountDto[]>([]);
  const [totalStudentsCount, setTotalStudentsCount] = useState(0);
  const [activePlans, setActivePlans] = useState<ActivePlanOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [passwordResultBanner, setPasswordResultBanner] = useState<{
    title: string;
    plainPassword: string;
    detail: string;
  } | null>(null);

  // Modal tạo tài khoản Admin mới
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [newFullName, setNewFullName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newRole, setNewRole] = useState<"admin" | "proctor">("admin");
  const [newPassword, setNewPassword] = useState("");
  const [creating, setCreating] = useState(false);

  // Form cấp lại MK toàn bộ Admin
  const [bulkAdminPwd, setBulkAdminPwd] = useState("");
  const [resettingAdmins, setResettingAdmins] = useState(false);

  // Form cấp lại MK toàn bộ Sinh viên
  const [selectedPlanScope, setSelectedPlanScope] = useState<string>("ALL");
  const [bulkStudentPwd, setBulkStudentPwd] = useState("");
  const [resettingStudents, setResettingStudents] = useState(false);

  // Modal đổi MK riêng 1 Admin
  const [singlePwdTarget, setSinglePwdTarget] = useState<AdminAccountDto | null>(null);
  const [singlePwdValue, setSinglePwdValue] = useState("");

  // Modal xác nhận xóa tài khoản Admin
  const [deleteTarget, setDeleteTarget] = useState<AdminAccountDto | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<{
        accounts: AdminAccountDto[];
        totalStudentsCount: number;
        activePlans: ActivePlanOption[];
      }>("/api/admin/accounts");
      setAccounts(data.accounts);
      setTotalStudentsCount(data.totalStudentsCount);
      setActivePlans(data.activePlans);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không tải được danh sách tài khoản.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  async function handleCreateAdmin(e: FormEvent) {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const res = await apiRequest<{ account: AdminAccountDto }>("/api/admin/accounts", {
        method: "POST",
        body: JSON.stringify({
          username: newUsername.trim(),
          fullName: newFullName.trim(),
          email: newEmail.trim() || null,
          role: newRole,
          password: newPassword,
        }),
      });
      setShowCreateModal(false);
      setNotice(
        `Đã cấp tài khoản mới "${res.account.username}" (${res.account.role}). Tài khoản này có thể đăng nhập và sử dụng đồng thời ngay.`
      );
      setPasswordResultBanner({
        title: `Tài khoản quản trị mới: ${res.account.username}`,
        plainPassword: newPassword,
        detail: `Vai trò: ${res.account.role === "admin" ? "Admin" : "Giám thị"}`,
      });
      setNewUsername("");
      setNewFullName("");
      setNewEmail("");
      setNewPassword("");
      await loadAccounts();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không tạo được tài khoản Admin.");
    } finally {
      setCreating(false);
    }
  }

  async function handleToggleActive(acc: AdminAccountDto) {
    setError(null);
    try {
      await apiRequest(`/api/admin/accounts/${acc.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !acc.isActive }),
      });
      setNotice(
        acc.isActive
          ? `Đã khóa tài khoản "${acc.username}".`
          : `Đã mở khóa tài khoản "${acc.username}".`
      );
      await loadAccounts();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không đổi được trạng thái tài khoản.");
    }
  }

  async function handleSingleResetPassword(e: FormEvent) {
    e.preventDefault();
    if (!singlePwdTarget) return;
    setError(null);
    try {
      await apiRequest(`/api/admin/accounts/${singlePwdTarget.id}`, {
        method: "PATCH",
        body: JSON.stringify({ password: singlePwdValue }),
      });
      setPasswordResultBanner({
        title: `Đã đổi mật khẩu riêng cho "${singlePwdTarget.username}"`,
        plainPassword: singlePwdValue,
        detail: "Áp dụng ngay cho lần đăng nhập tiếp theo.",
      });
      setSinglePwdTarget(null);
      setSinglePwdValue("");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không đổi được mật khẩu.");
    }
  }

  async function handleConfirmDeleteAdmin() {
    if (!deleteTarget) return;
    setDeleting(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/admin/accounts/${deleteTarget.id}`, { method: "DELETE" });
      setNotice(`Đã xóa tài khoản quản trị "${deleteTarget.username}".`);
      setDeleteTarget(null);
      await loadAccounts();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không thể xóa tài khoản quản trị.");
    } finally {
      setDeleting(false);
    }
  }

  async function handleResetAllAdmins(e: FormEvent) {
    e.preventDefault();
    const ok = window.confirm(
      `Xác nhận cấp lại mật khẩu mới cho TOÀN BỘ ${accounts.length} tài khoản Admin & Giám thị?`
    );
    if (!ok) return;
    setResettingAdmins(true);
    setError(null);
    try {
      const res = await apiRequest<{ updatedCount: number; plainPassword: string }>(
        "/api/admin/accounts/reset-all-admins",
        {
          method: "POST",
          body: JSON.stringify({ newPassword: bulkAdminPwd.trim() }),
        }
      );
      setPasswordResultBanner({
        title: `Đã cấp lại mật khẩu mới cho toàn bộ ${res.updatedCount} tài khoản Admin / Giám thị`,
        plainPassword: res.plainPassword,
        detail: "Hãy lưu lại và bàn giao an toàn cho các cán bộ quản trị.",
      });
      setBulkAdminPwd("");
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Không cấp lại được mật khẩu Admin."
      );
    } finally {
      setResettingAdmins(false);
    }
  }

  async function handleResetAllStudents(e: FormEvent) {
    e.preventDefault();
    const scopeLabel =
      selectedPlanScope === "ALL"
        ? `TOÀN BỘ ${totalStudentsCount} tài khoản sinh viên & tất cả kế hoạch chưa lưu trữ`
        : "tất cả sinh viên thuộc kế hoạch thi đã chọn";
    const ok = window.confirm(`Xác nhận cấp lại mật khẩu mới cho ${scopeLabel}?`);
    if (!ok) return;

    setResettingStudents(true);
    setError(null);
    try {
      const res = await apiRequest<{
        updatedPlansCount: number;
        updatedStudentsCount: number;
        plainPassword: string;
      }>("/api/admin/accounts/reset-all-students", {
        method: "POST",
        body: JSON.stringify({
          planId: selectedPlanScope === "ALL" ? null : selectedPlanScope,
          newPassword: bulkStudentPwd.trim(),
        }),
      });
      setPasswordResultBanner({
        title: "Đã cấp lại mật khẩu mới cho toàn bộ tài khoản Sinh viên",
        plainPassword: res.plainPassword,
        detail: `Đã đồng bộ ${res.updatedPlansCount} kế hoạch thi và ${res.updatedStudentsCount} sinh viên (đã xóa các mật khẩu ghi đè cũ).`,
      });
      setBulkStudentPwd("");
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Không cấp lại được mật khẩu sinh viên."
      );
    } finally {
      setResettingStudents(false);
    }
  }

  const nowMs = Date.now();

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Tài khoản Admin & Cấp lại Mật khẩu
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Cấp thêm nhiều tài khoản Admin sử dụng đồng thời, theo dõi tài khoản mới và cấp lại mật khẩu toàn bộ Admin / Sinh viên.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => void loadAccounts()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 text-sm font-medium cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            Làm mới
          </button>
          <button
            onClick={() => setShowCreateModal(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold cursor-pointer"
          >
            <ShieldPlus className="w-4 h-4" />
            Cấp tài khoản Admin mới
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
      {passwordResultBanner && (
        <div className="rounded-xl bg-amber-50 border border-amber-300 px-4 py-3.5 text-sm text-amber-950 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="font-bold">{passwordResultBanner.title}</div>
            <div className="flex flex-wrap items-center gap-2">
              <span>Mật khẩu mới:</span>
              <span className="font-mono font-bold text-base bg-white px-2.5 py-0.5 rounded border border-amber-300 select-all">
                {passwordResultBanner.plainPassword}
              </span>
              <span className="text-xs text-amber-800">({passwordResultBanner.detail})</span>
            </div>
          </div>
          <button
            onClick={() => setPasswordResultBanner(null)}
            className="text-xs font-semibold underline cursor-pointer"
          >
            Ẩn
          </button>
        </div>
      )}

      {/* Khối cấp lại mật khẩu toàn bộ Admin và toàn bộ Sinh viên */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form
          onSubmit={handleResetAllAdmins}
          className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 space-y-3"
        >
          <div className="flex items-center gap-2 text-slate-900 font-bold text-base">
            <KeyRound className="w-5 h-5 text-teal-700" />
            Cấp lại mật khẩu toàn bộ tài khoản Admin
          </div>
          <p className="text-xs text-slate-500">
            Áp dụng đồng loạt cho tất cả <strong>{accounts.length}</strong> tài khoản Admin / Giám thị hiện có. Để trống để hệ thống tự sinh mật khẩu ngẫu nhiên (10 ký tự).
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              minLength={8}
              value={bulkAdminPwd}
              onChange={(e) => setBulkAdminPwd(e.target.value)}
              placeholder="Nhập MK mới (>= 8 ký tự) hoặc để trống tự sinh"
              className="flex-1 px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
            />
            <button
              type="submit"
              disabled={resettingAdmins || accounts.length === 0}
              className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-sm font-semibold whitespace-nowrap cursor-pointer"
            >
              {resettingAdmins ? "Đang cấp lại..." : "Cấp lại toàn bộ Admin"}
            </button>
          </div>
        </form>

        <form
          onSubmit={handleResetAllStudents}
          className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 space-y-3"
        >
          <div className="flex items-center gap-2 text-slate-900 font-bold text-base">
            <Users className="w-5 h-5 text-teal-700" />
            Cấp lại mật khẩu toàn bộ tài khoản Sinh viên
          </div>
          <p className="text-xs text-slate-500">
            Đồng bộ lại mật khẩu mới cho toàn bộ <strong>{totalStudentsCount}</strong> sinh viên & kế hoạch thi (xóa mọi mật khẩu ghi đè cũ). Để trống để tự sinh 6 ký tự.
          </p>
          <select
            value={selectedPlanScope}
            onChange={(e) => setSelectedPlanScope(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
          >
            <option value="ALL">
              Tất cả kế hoạch thi (chưa lưu trữ) & toàn bộ {totalStudentsCount} sinh viên
            </option>
            {activePlans.map((p) => (
              <option key={p.id} value={p.id}>
                Chỉ kế hoạch: {p.planCode} — {p.name} ({PLAN_STATUS_LABELS[p.status]})
              </option>
            ))}
          </select>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              minLength={4}
              value={bulkStudentPwd}
              onChange={(e) => setBulkStudentPwd(e.target.value)}
              placeholder="Nhập MK mới (>= 4 ký tự) hoặc để trống tự sinh"
              className="flex-1 px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
            />
            <button
              type="submit"
              disabled={resettingStudents}
              className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold whitespace-nowrap cursor-pointer"
            >
              {resettingStudents ? "Đang cấp lại..." : "Cấp lại toàn bộ SV"}
            </button>
          </div>
        </form>
      </div>

      {/* Bảng danh sách tài khoản Admin & Tài khoản mới tạo */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">
            Danh sách Tài khoản Admin & Giám thị ({accounts.length})
          </h2>
          <span className="text-xs text-slate-500">
            Hỗ trợ nhiều tài khoản đăng nhập & thao tác đồng thời
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Tên đăng nhập</th>
                <th className="px-4 py-3">Họ và tên</th>
                <th className="px-4 py-3">Vai trò</th>
                <th className="px-4 py-3">Ngày tạo</th>
                <th className="px-4 py-3">Trạng thái</th>
                <th className="px-4 py-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    Đang tải danh sách tài khoản...
                  </td>
                </tr>
              ) : (
                accounts.map((acc) => {
                  const isMe = acc.id === currentUser.id;
                  const isNewlyCreated =
                    nowMs - new Date(acc.createdAt).getTime() <= 24 * 60 * 60 * 1000;
                  return (
                    <tr key={acc.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono font-semibold text-slate-900">
                        {acc.username}
                        {isMe && (
                          <span className="ml-2 px-1.5 py-0.5 rounded bg-teal-100 text-teal-800 text-[10px] font-sans font-bold">
                            Đang dùng
                          </span>
                        )}
                        {isNewlyCreated && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-[10px] font-sans font-bold">
                            Mới tạo
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{acc.fullName}</div>
                        {acc.email && <div className="text-xs text-slate-500">{acc.email}</div>}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <span
                          className={`px-2 py-0.5 rounded-full font-semibold ${
                            acc.role === "admin"
                              ? "bg-purple-100 text-purple-800"
                              : "bg-sky-100 text-sky-800"
                          }`}
                        >
                          {acc.role === "admin" ? "Admin" : "Giám thị"}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 font-mono">
                        {new Date(acc.createdAt).toLocaleString("vi-VN")}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                            acc.isActive
                              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                              : "bg-red-50 text-red-700 border border-red-200"
                          }`}
                        >
                          {acc.isActive ? "Hoạt động" : "Đã khóa"}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                        <button
                          onClick={() => {
                            setSinglePwdTarget(acc);
                            setSinglePwdValue("");
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 text-xs font-medium cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          Đổi MK
                        </button>
                        {!isMe && (
                          <>
                            <button
                              onClick={() => void handleToggleActive(acc)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 text-xs font-medium cursor-pointer"
                            >
                              {acc.isActive ? (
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
                              onClick={() => setDeleteTarget(acc)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-red-200 text-red-700 hover:bg-red-50 text-xs font-medium cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Xóa
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Cấp thêm tài khoản Admin mới */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl">
            <h2 className="text-lg font-bold text-slate-900 mb-1">
              Cấp tài khoản Quản trị mới
            </h2>
            <p className="text-xs text-slate-500 mb-4">
              Tài khoản mới có thể đăng nhập đồng thời trên nhiều máy cùng lúc với tài khoản hiện tại.
            </p>
            <form onSubmit={handleCreateAdmin} className="space-y-3.5">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Tên đăng nhập (username) *
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  placeholder="Ví dụ: admin_giamsat02"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Họ và tên *
                </label>
                <input
                  type="text"
                  required
                  value={newFullName}
                  onChange={(e) => setNewFullName(e.target.value)}
                  placeholder="Nguyễn Văn B"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Vai trò</label>
                  <select
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as "admin" | "proctor")}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  >
                    <option value="admin">Admin (Toàn quyền)</option>
                    <option value="proctor">Giám thị (Giám sát & Sự cố)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="cb@bmu.edu.vn"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Mật khẩu (&ge; 8 ký tự) *
                </label>
                <input
                  type="text"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Tối thiểu 8 ký tự"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  {creating ? "Đang tạo..." : "Tạo tài khoản"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Đổi MK riêng cho 1 Admin */}
      {singlePwdTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl">
            <h2 className="text-lg font-bold text-slate-900 mb-1">
              Đổi mật khẩu tài khoản "{singlePwdTarget.username}"
            </h2>
            <form onSubmit={handleSingleResetPassword} className="space-y-4 mt-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Mật khẩu mới (&ge; 8 ký tự) *
                </label>
                <input
                  type="text"
                  required
                  minLength={8}
                  value={singlePwdValue}
                  onChange={(e) => setSinglePwdValue(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSinglePwdTarget(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-teal-700 text-white text-sm font-semibold cursor-pointer"
                >
                  Lưu mật khẩu
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Xác nhận xóa tài khoản Admin/Giám thị */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl">
            <h2 className="text-lg font-bold text-red-700 mb-2">
              Xác nhận xóa tài khoản quản trị
            </h2>
            <div className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-sm text-slate-700 mb-3 space-y-1">
              <div>
                <span className="text-slate-500">Username:</span>{" "}
                <strong className="font-mono text-slate-900">{deleteTarget.username}</strong>
              </div>
              <div>
                <span className="text-slate-500">Họ và tên:</span>{" "}
                <strong className="text-slate-900">{deleteTarget.fullName}</strong>
              </div>
              <div>
                <span className="text-slate-500">Vai trò:</span>{" "}
                {deleteTarget.role === "admin" ? "Admin" : "Giám thị"}
              </div>
            </div>
            <p className="text-xs text-slate-600 mb-5 leading-relaxed">
              Tài khoản này sẽ bị xóa mềm và vô hiệu hóa đăng nhập ngay lập tức. Nhật ký thao tác,
              đề thi và kế hoạch thi đã tạo trước đó vẫn được lưu giữ nguyên vẹn.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDeleteAdmin()}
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
