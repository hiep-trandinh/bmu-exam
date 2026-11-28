import { useCallback, useEffect, useState } from "react";
import { Download, Eye, Printer, Search, CheckCircle2, XCircle, MinusCircle } from "lucide-react";
import { apiRequest, ApiClientError } from "../../api/client";
import {
  PLAN_STATUS_LABELS,
  type AdminResultRowDto,
  type AttemptResultDto,
  type ExamPlanDto,
} from "../../shared/types";

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  not_started: { label: "Chưa thi", cls: "bg-slate-100 text-slate-600" },
  in_progress: { label: "Đang thi", cls: "bg-sky-100 text-sky-800" },
  submitted: { label: "Đã nộp", cls: "bg-emerald-100 text-emerald-800" },
  auto_expired: { label: "Hết giờ (tự nộp)", cls: "bg-teal-100 text-teal-800" },
  forced_by_admin: { label: "Đóng kỳ thi", cls: "bg-purple-100 text-purple-800" },
};

export function ResultsPage() {
  const [plans, setPlans] = useState<ExamPlanDto[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string>("");
  const [results, setResults] = useState<AdminResultRowDto[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [minViolations, setMinViolations] = useState("0");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [detailModal, setDetailModal] = useState<AttemptResultDto | null>(null);

  useEffect(() => {
    apiRequest<{ plans: ExamPlanDto[] }>("/api/admin/plans")
      .then((res) => {
        setPlans(res.plans);
        if (res.plans[0]) setSelectedPlanId(res.plans[0].id);
      })
      .catch((err) =>
        setError(err instanceof ApiClientError ? err.message : "Không tải được danh sách kế hoạch.")
      );
  }, []);

  const loadResults = useCallback(async () => {
    if (!selectedPlanId) return;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (statusFilter) params.set("status", statusFilter);
      if (minViolations !== "0") params.set("minViolations", minViolations);
      const res = await apiRequest<{ results: AdminResultRowDto[] }>(
        `/api/admin/results/${selectedPlanId}?${params.toString()}`
      );
      setResults(res.results);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không tải được bảng kết quả.");
    } finally {
      setLoading(false);
    }
  }, [minViolations, search, selectedPlanId, statusFilter]);

  useEffect(() => {
    void loadResults();
  }, [loadResults]);

  async function handleViewAttemptDetail(attemptId: string) {
    if (!selectedPlanId) return;
    setError(null);
    try {
      const detail = await apiRequest<AttemptResultDto>(
        `/api/admin/results/${selectedPlanId}/${attemptId}`
      );
      setDetailModal(detail);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không tải được chi tiết bài thi.");
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 print:hidden">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Kết quả & Chi tiết Bài thi</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Lọc điểm theo họ tên/MSSV, kiểm tra từng câu đúng/sai của thí sinh và xuất báo cáo Excel/In.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedPlanId}
            onChange={(e) => setSelectedPlanId(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-medium max-w-xs"
          >
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.planCode} — {p.name} ({PLAN_STATUS_LABELS[p.status]})
              </option>
            ))}
          </select>

          {selectedPlanId && (
            <>
              <a
                href={`/api/admin/results/${selectedPlanId}/export`}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-teal-600 bg-teal-50 text-teal-800 hover:bg-teal-100 text-sm font-semibold"
              >
                <Download className="w-4 h-4" />
                Xuất Excel
              </a>
              <button
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                In bảng điểm
              </button>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center gap-3 print:hidden">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Lọc theo Họ tên hoặc MSSV..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
          >
            <option value="">Tất cả trạng thái</option>
            <option value="submitted">Đã nộp chủ động</option>
            <option value="auto_expired">Hết giờ tự nộp</option>
            <option value="forced_by_admin">Đóng kỳ thi</option>
            <option value="in_progress">Đang thi</option>
            <option value="not_started">Chưa thi</option>
          </select>

          <select
            value={minViolations}
            onChange={(e) => setMinViolations(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
          >
            <option value="0">Tất cả mức vi phạm</option>
            <option value="1">Có chuyển tab (&ge; 1 lần)</option>
            <option value="2">Cảnh báo đỏ (&ge; 2 lần)</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">MSSV</th>
                <th className="px-4 py-3">Họ và tên</th>
                <th className="px-4 py-3">Lớp</th>
                <th className="px-4 py-3">Trạng thái</th>
                <th className="px-4 py-3 text-center">Đúng</th>
                <th className="px-4 py-3 text-center">Sai</th>
                <th className="px-4 py-3 text-center">Trống</th>
                <th className="px-4 py-3 text-center">Điểm</th>
                <th className="px-4 py-3 text-center">Vi phạm</th>
                <th className="px-4 py-3 text-right print:hidden">Bài làm</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-slate-500">
                    Đang tải kết quả...
                  </td>
                </tr>
              ) : results.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-slate-500">
                    Không có dữ liệu kết quả phù hợp bộ lọc.
                  </td>
                </tr>
              ) : (
                results.map((r) => {
                  const badge = STATUS_BADGE[r.status] ?? {
                    label: r.status,
                    cls: "bg-slate-100 text-slate-600",
                  };
                  return (
                    <tr key={r.studentId} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono font-semibold">{r.mssv}</td>
                      <td className="px-4 py-3 font-medium text-slate-900">{r.fullName}</td>
                      <td className="px-4 py-3 text-slate-600">{r.className || "—"}</td>
                      <td className="px-4 py-3">
                        <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center font-semibold text-emerald-700">
                        {r.correctCount}
                      </td>
                      <td className="px-4 py-3 text-center text-red-600">{r.wrongCount}</td>
                      <td className="px-4 py-3 text-center text-slate-500">{r.blankCount}</td>
                      <td className="px-4 py-3 text-center font-bold text-slate-900">
                        {r.status !== "not_started" && r.status !== "in_progress"
                          ? r.score.toFixed(2)
                          : "—"}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span
                          className={`font-bold ${
                            r.violationCount >= 2
                              ? "text-red-600"
                              : r.violationCount === 1
                                ? "text-amber-600"
                                : "text-slate-400"
                          }`}
                        >
                          {r.violationCount}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right print:hidden">
                        {r.attemptId ? (
                          <button
                            onClick={() => void handleViewAttemptDetail(r.attemptId!)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-medium hover:bg-slate-100 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Xem bài làm
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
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

      {/* Modal Chi tiết bài làm 50 câu của SV */}
      {detailModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[90vh] flex flex-col shadow-2xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Chi tiết bài thi: {detailModal.student.fullName} ({detailModal.student.mssv})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Điểm: <strong>{detailModal.summary.score.toFixed(2)}/{detailModal.summary.maxScore}</strong> •{" "}
                  Đúng: <strong>{detailModal.summary.correctCount}/{detailModal.summary.totalQuestions}</strong> •{" "}
                  Vi phạm chuyển tab: <strong>{detailModal.summary.violationCount}</strong>
                </p>
              </div>
              <button
                onClick={() => setDetailModal(null)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold cursor-pointer"
              >
                Đóng
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 flex-1">
              {detailModal.details.map((d) => (
                <div key={d.questionId} className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-sm font-semibold text-slate-900">
                      <span className="inline-block px-2 py-0.5 mr-2 rounded bg-slate-800 text-white text-xs">
                        Câu {d.displayOrder}
                      </span>
                      {d.content}
                    </div>
                    {d.isCorrect ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 shrink-0">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Đúng
                      </span>
                    ) : d.isBlank ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-200 text-slate-700 shrink-0">
                        <MinusCircle className="w-3.5 h-3.5" /> Bỏ trống
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-red-100 text-red-800 shrink-0">
                        <XCircle className="w-3.5 h-3.5" /> Sai
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    {d.options.map((opt) => {
                      const isChosen = opt.optionId === d.selectedOptionId;
                      let cls = "bg-white border-slate-200 text-slate-700";
                      if (opt.isCorrect) cls = "bg-emerald-50 border-emerald-400 text-emerald-900 font-semibold";
                      else if (isChosen && !opt.isCorrect) cls = "bg-red-50 border-red-400 text-red-900 font-semibold";
                      return (
                        <div key={opt.optionId} className={`px-3 py-2 rounded-lg border ${cls}`}>
                          <span className="font-bold mr-1.5">{opt.label}.</span>
                          {opt.content}
                          {isChosen && <span className="ml-2 underline text-[11px]">(SV chọn)</span>}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
