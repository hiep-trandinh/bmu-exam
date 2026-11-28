import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ShieldAlert, Trash2 } from "lucide-react";
import { apiRequest, ApiClientError } from "../../api/client";
import { PLAN_STATUS_LABELS, type TestCleanupPlanDto } from "../../shared/types";

export function TestCleanupPage() {
  const [plans, setPlans] = useState<TestCleanupPlanDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [targetPlan, setTargetPlan] = useState<TestCleanupPlanDto | null>(null);
  const [confirmCode, setConfirmCode] = useState("");
  const [reason, setReason] = useState("");
  const [deleting, setDeleting] = useState(false);

  const loadTestPlans = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ plans: TestCleanupPlanDto[] }>(
        "/api/admin/test-cleanup/plans"
      );
      setPlans(res.plans);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không tải được danh sách kỳ thi thử nghiệm.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTestPlans();
  }, [loadTestPlans]);

  async function handleConfirmDelete(e: FormEvent) {
    e.preventDefault();
    if (!targetPlan) return;
    setDeleting(true);
    setError(null);
    try {
      const res = await apiRequest<{ deletedAttemptsCount: number }>(
        "/api/admin/test-cleanup/delete",
        {
          method: "POST",
          body: JSON.stringify({
            planId: targetPlan.id,
            confirmPlanCode: confirmCode.trim(),
            reason: reason.trim(),
          }),
        }
      );
      setNotice(
        `Đã xóa mềm ${res.deletedAttemptsCount} bài thi thử nghiệm thuộc kế hoạch ${targetPlan.planCode} (đã lưu audit log).`
      );
      setTargetPlan(null);
      setConfirmCode("");
      setReason("");
      await loadTestPlans();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không thể xóa bài thi thử nghiệm.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Xóa bài thi Thử nghiệm</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Chỉ hiển thị và cho phép xóa các bài thi thuộc kế hoạch được gắn nhãn thử nghiệm (`is_test = true`). Kỳ thi chính thức được bảo vệ tuyệt đối.
        </p>
      </div>

      <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 flex items-start gap-3 text-sm text-amber-900">
        <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
        <div>
          Mọi thao tác xóa bài thi thử nghiệm đều yêu cầu xác nhận mã kế hoạch, nhập lý do và được ghi vết bất biến trong Nhật ký hệ thống (`audit_logs`).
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
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
            <tr>
              <th className="px-4 py-3">Mã kế hoạch</th>
              <th className="px-4 py-3">Tên kế hoạch thử nghiệm</th>
              <th className="px-4 py-3">Phòng thi</th>
              <th className="px-4 py-3">Trạng thái</th>
              <th className="px-4 py-3 text-center">Số bài thi hiện có</th>
              <th className="px-4 py-3 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                  Đang tải...
                </td>
              </tr>
            ) : plans.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                  Không có kế hoạch gắn nhãn thử nghiệm nào.
                </td>
              </tr>
            ) : (
              plans.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono font-semibold text-slate-900">{p.planCode}</td>
                  <td className="px-4 py-3 font-medium">{p.name}</td>
                  <td className="px-4 py-3 text-slate-600">{p.roomName}</td>
                  <td className="px-4 py-3 text-xs">{PLAN_STATUS_LABELS[p.status]}</td>
                  <td className="px-4 py-3 text-center font-bold">{p.attemptCount}</td>
                  <td className="px-4 py-3 text-right">
                    <button
                      disabled={p.attemptCount === 0}
                      onClick={() => {
                        setTargetPlan(p);
                        setConfirmCode("");
                        setReason("");
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Xóa bài thi test
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {targetPlan && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <h2 className="text-lg font-bold text-red-700">Xác nhận xóa bài thi thử nghiệm</h2>
            <p className="text-xs text-slate-600">
              Bạn sắp xóa <strong>{targetPlan.attemptCount}</strong> lượt làm bài thuộc kế hoạch{" "}
              <span className="font-mono font-bold">{targetPlan.planCode}</span>.
            </p>
            <form onSubmit={handleConfirmDelete} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nhập lại chính xác mã kế hoạch (<span className="font-mono">{targetPlan.planCode}</span>) *
                </label>
                <input
                  type="text"
                  required
                  value={confirmCode}
                  onChange={(e) => setConfirmCode(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Lý do xóa (tối thiểu 5 ký tự) *
                </label>
                <input
                  type="text"
                  required
                  minLength={5}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Ví dụ: Dọn dữ liệu chạy thử nghiệm trước kỳ thi chính thức"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setTargetPlan(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={deleting}
                  className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
                >
                  {deleting ? "Đang xóa..." : "Xác nhận xóa"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
