import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Copy,
  KeyRound,
  Pause,
  Play,
  Plus,
  QrCode,
  Square,
  Archive,
  CheckCircle2,
  Pencil,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { apiRequest, ApiClientError } from "../../api/client";
import {
  PLAN_STATUS_LABELS,
  type ExamPlanDto,
  type ExamPlanStatus,
  type ExamSummaryDto,
  type StudentDto,
} from "../../shared/types";

const STATUS_STYLE: Record<ExamPlanStatus, string> = {
  draft: "bg-slate-100 text-slate-700 border-slate-300",
  ready: "bg-sky-50 text-sky-700 border-sky-200",
  scheduled: "bg-indigo-50 text-indigo-700 border-indigo-200",
  in_progress: "bg-emerald-50 text-emerald-700 border-emerald-300",
  paused: "bg-amber-50 text-amber-800 border-amber-300",
  completed: "bg-purple-50 text-purple-800 border-purple-200",
  archived: "bg-slate-200 text-slate-600 border-slate-300",
};

function generateClientPassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function PlansPage() {
  const [plans, setPlans] = useState<ExamPlanDto[]>([]);
  const [exams, setExams] = useState<ExamSummaryDto[]>([]);
  const [allStudents, setAllStudents] = useState<StudentDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create/Edit Modal
  const [showModal, setShowModal] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [examId, setExamId] = useState("");
  const [roomName, setRoomName] = useState("");
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [isTest, setIsTest] = useState(false);
  const [planPassword, setPlanPassword] = useState("");
  const [selectedStudentIds, setSelectedStudentIds] = useState<Set<string>>(new Set());
  const [studentFilter, setStudentFilter] = useState("");
  const [saving, setSaving] = useState(false);

  // QR Modal
  const [qrPlan, setQrPlan] = useState<ExamPlanDto | null>(null);

  // Generated Password Banner
  const [passwordBanner, setPasswordBanner] = useState<{
    planCode: string;
    plainPassword: string;
  } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [plansRes, examsRes, studentsRes] = await Promise.all([
        apiRequest<{ plans: ExamPlanDto[] }>("/api/admin/plans"),
        apiRequest<{ exams: ExamSummaryDto[] }>("/api/admin/exams"),
        apiRequest<{ students: StudentDto[] }>("/api/admin/students?limit=200"),
      ]);
      setPlans(plansRes.plans);
      setExams(examsRes.exams);
      setAllStudents(studentsRes.students.filter((s) => s.isActive));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không tải được danh sách kế hoạch thi.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  function openCreateModal() {
    setEditingPlanId(null);
    setName("");
    setExamId(exams[0]?.id ?? "");
    setRoomName("Phòng thi 01");
    setDurationMinutes(45);
    setIsTest(false);
    setPlanPassword(generateClientPassword());
    setSelectedStudentIds(new Set(allStudents.map((s) => s.id)));
    setStudentFilter("");
    setShowModal(true);
  }

  async function openEditModal(plan: ExamPlanDto) {
    setError(null);
    try {
      const detail = await apiRequest<{
        plan: { id: string; name: string; examId: string; roomName: string; durationMinutes: number; isTest: boolean };
        students: Array<{ studentId: string }>;
      }>(`/api/admin/plans/${plan.id}`);

      setEditingPlanId(plan.id);
      setName(detail.plan.name);
      setExamId(detail.plan.examId);
      setRoomName(detail.plan.roomName);
      setDurationMinutes(detail.plan.durationMinutes);
      setIsTest(detail.plan.isTest);
      setPlanPassword("");
      setSelectedStudentIds(new Set(detail.students.map((s) => s.studentId)));
      setStudentFilter("");
      setShowModal(true);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không tải được chi tiết kế hoạch.");
    }
  }

  async function handleSavePlan(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const studentIds = [...selectedStudentIds];
      if (editingPlanId) {
        await apiRequest(`/api/admin/plans/${editingPlanId}`, {
          method: "PUT",
          body: JSON.stringify({
            name: name.trim(),
            examId,
            roomName: roomName.trim(),
            durationMinutes: Number(durationMinutes) || 45,
            isTest,
            studentIds,
          }),
        });
        setNotice("Đã cập nhật kế hoạch thi.");
      } else {
        const res = await apiRequest<{ planId: string; planCode: string }>("/api/admin/plans", {
          method: "POST",
          body: JSON.stringify({
            name: name.trim(),
            examId,
            roomName: roomName.trim(),
            durationMinutes: Number(durationMinutes) || 45,
            isTest,
            planPassword: planPassword.trim(),
            studentIds,
          }),
        });
        setPasswordBanner({ planCode: res.planCode, plainPassword: planPassword.trim() });
        setNotice(`Đã tạo kế hoạch thi ${res.planCode}.`);
      }
      setShowModal(false);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không lưu được kế hoạch thi.");
    } finally {
      setSaving(false);
    }
  }

  async function handleTransition(plan: ExamPlanDto, targetStatus: ExamPlanStatus) {
    if (targetStatus === "completed") {
      const ok = window.confirm(
        `Kết thúc kỳ thi "${plan.name}"? Tất cả bài đang làm dở sẽ tự động được chốt và chấm điểm.`
      );
      if (!ok) return;
    }
    if (targetStatus === "archived") {
      const ok = window.confirm(`Lưu trữ "${plan.name}"? Sau khi lưu trữ chỉ được xem, không thể chỉnh sửa.`);
      if (!ok) return;
    }

    setError(null);
    try {
      await apiRequest(`/api/admin/plans/${plan.id}/transition`, {
        method: "POST",
        body: JSON.stringify({ targetStatus }),
      });
      setNotice(`Kế hoạch ${plan.planCode} đã chuyển sang trạng thái "${PLAN_STATUS_LABELS[targetStatus]}".`);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không thể chuyển trạng thái kế hoạch.");
    }
  }

  async function handleClonePlan(plan: ExamPlanDto) {
    setError(null);
    try {
      const res = await apiRequest<{ planCode: string; plainPassword: string }>(
        `/api/admin/plans/${plan.id}/clone`,
        { method: "POST" }
      );
      setPasswordBanner({ planCode: res.planCode, plainPassword: res.plainPassword });
      setNotice(`Đã nhân bản thành kế hoạch mới: ${res.planCode}`);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không thể nhân bản kế hoạch.");
    }
  }

  async function handleRegeneratePassword(plan: ExamPlanDto) {
    setError(null);
    try {
      const res = await apiRequest<{ plainPassword: string }>(
        `/api/admin/plans/${plan.id}/generate-passwords`,
        { method: "POST", body: JSON.stringify({}) }
      );
      setPasswordBanner({ planCode: plan.planCode, plainPassword: res.plainPassword });
      setNotice(`Đã tạo mật khẩu thi mới cho kế hoạch ${plan.planCode}.`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không thể tạo mật khẩu mới.");
    }
  }

  const filteredStudents = allStudents.filter((s) => {
    const q = studentFilter.trim().toLowerCase();
    if (!q) return true;
    return (
      s.mssv.toLowerCase().includes(q) ||
      s.fullName.toLowerCase().includes(q) ||
      (s.className ?? "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Quản lý Kế hoạch thi</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Cấu hình đề thi, danh sách thí sinh, thời gian 45 phút, mật khẩu thi và mã QR phòng thi.
          </p>
        </div>

        <button
          onClick={openCreateModal}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Tạo kế hoạch thi
        </button>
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
      {passwordBanner && (
        <div className="rounded-xl bg-amber-50 border border-amber-300 px-4 py-3 text-sm text-amber-900 flex flex-wrap items-center justify-between gap-3">
          <div>
            Mật khẩu thi của kế hoạch <span className="font-mono font-bold">{passwordBanner.planCode}</span>:{" "}
            <span className="font-mono font-bold text-base bg-white px-2.5 py-0.5 rounded border border-amber-300">
              {passwordBanner.plainPassword}
            </span>{" "}
            <span className="text-xs text-amber-700">(Hãy lưu lại để phát cho thí sinh)</span>
          </div>
          <button
            onClick={() => setPasswordBanner(null)}
            className="text-xs font-semibold underline cursor-pointer"
          >
            Ẩn thông báo
          </button>
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-slate-500">
          Đang tải danh sách kế hoạch thi...
        </div>
      ) : plans.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-slate-500">
          Chưa có kế hoạch thi nào. Hãy bấm "Tạo kế hoạch thi" để bắt đầu.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {plans.map((plan) => (
            <div
              key={plan.id}
              className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4"
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-800">
                    {plan.planCode}
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                      STATUS_STYLE[plan.status]
                    }`}
                  >
                    {PLAN_STATUS_LABELS[plan.status]}
                  </span>
                  {plan.isTest && (
                    <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-orange-100 text-orange-800 border border-orange-200">
                      Thử nghiệm
                    </span>
                  )}
                </div>

                <h3 className="text-lg font-bold text-slate-900">{plan.name}</h3>
                <div className="text-xs text-slate-600 flex flex-wrap gap-x-4 gap-y-1">
                  <span>Đề thi: <strong>{plan.examTitle}</strong> ({plan.examQuestionCount} câu)</span>
                  <span>Phòng: <strong>{plan.roomName}</strong></span>
                  <span>Thời lượng: <strong>{plan.durationMinutes} phút</strong></span>
                  <span>
                    Thí sinh: <strong>{plan.studentCount}</strong> (Đã thi: {plan.startedCount} • Đã nộp: {plan.submittedCount})
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {(plan.status === "draft" || plan.status === "ready") && (
                  <button
                    onClick={() => void openEditModal(plan)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium hover:bg-slate-50 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Sửa
                  </button>
                )}

                {plan.status === "draft" && (
                  <button
                    onClick={() => void handleTransition(plan, "ready")}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Xác nhận sẵn sàng
                  </button>
                )}

                {(plan.status === "ready" || plan.status === "scheduled") && (
                  <button
                    onClick={() => void handleTransition(plan, "in_progress")}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Mở thi ngay
                  </button>
                )}

                {plan.status === "in_progress" && (
                  <button
                    onClick={() => void handleTransition(plan, "paused")}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Pause className="w-3.5 h-3.5" />
                    Tạm dừng
                  </button>
                )}

                {plan.status === "paused" && (
                  <button
                    onClick={() => void handleTransition(plan, "in_progress")}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Tiếp tục thi
                  </button>
                )}

                {(plan.status === "in_progress" || plan.status === "paused") && (
                  <button
                    onClick={() => void handleTransition(plan, "completed")}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Square className="w-3.5 h-3.5" />
                    Kết thúc kỳ thi
                  </button>
                )}

                {plan.status === "completed" && (
                  <button
                    onClick={() => void handleTransition(plan, "archived")}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    Lưu trữ
                  </button>
                )}

                <button
                  onClick={() => setQrPlan(plan)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium hover:bg-slate-50 cursor-pointer"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  Mã QR
                </button>
                <button
                  onClick={() => void handleRegeneratePassword(plan)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium hover:bg-slate-50 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Đổi MK thi
                </button>
                <button
                  onClick={() => void handleClonePlan(plan)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium hover:bg-slate-50 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Nhân bản
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal Tạo / Sửa Kế hoạch thi */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[90vh] flex flex-col shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                {editingPlanId ? "Cập nhật kế hoạch thi" : "Tạo kế hoạch thi mới"}
              </h2>
              <button
                onClick={() => setShowModal(false)}
                className="text-slate-400 hover:text-slate-600 text-sm cursor-pointer"
              >
                Đóng
              </button>
            </div>

            <form onSubmit={handleSavePlan} className="p-6 overflow-y-auto space-y-4 flex-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Tên kế hoạch thi *
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Kỳ thi KSNK cơ bản - Lớp YĐK23 - Ca 1"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Đề thi *</label>
                  <select
                    required
                    value={examId}
                    onChange={(e) => setExamId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  >
                    <option value="">-- Chọn đề thi --</option>
                    {exams.map((ex) => (
                      <option key={ex.id} value={ex.id}>
                        {ex.title} ({ex.questionCount} câu)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Phòng thi *</label>
                  <input
                    type="text"
                    required
                    value={roomName}
                    onChange={(e) => setRoomName(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Thời gian làm bài (phút)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={240}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>

                {!editingPlanId && (
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">
                      Mật khẩu chung cho thí sinh *
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        required
                        minLength={4}
                        value={planPassword}
                        onChange={(e) => setPlanPassword(e.target.value)}
                        className="flex-1 px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setPlanPassword(generateClientPassword())}
                        className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-medium hover:bg-slate-50 cursor-pointer"
                      >
                        Sinh ngẫu nhiên
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <label className="flex items-center gap-2 text-sm text-slate-700 bg-orange-50 border border-orange-200 rounded-lg px-3 py-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isTest}
                  onChange={(e) => setIsTest(e.target.checked)}
                />
                Gắn nhãn là kỳ thi thử nghiệm (Cho phép xóa ở tab Xóa bài thi thử nghiệm)
              </label>

              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-800">
                    Chọn sinh viên dự thi ({selectedStudentIds.size}/{allStudents.length})
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={studentFilter}
                      onChange={(e) => setStudentFilter(e.target.value)}
                      placeholder="Lọc MSSV / tên / lớp..."
                      className="px-2.5 py-1 rounded border border-slate-300 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setSelectedStudentIds(new Set(filteredStudents.map((s) => s.id)))}
                      className="text-xs text-teal-700 font-semibold cursor-pointer"
                    >
                      Chọn hết
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedStudentIds(new Set())}
                      className="text-xs text-slate-500 font-semibold cursor-pointer"
                    >
                      Bỏ chọn
                    </button>
                  </div>
                </div>
                <div className="max-h-52 overflow-y-auto divide-y divide-slate-100">
                  {filteredStudents.map((stu) => {
                    const checked = selectedStudentIds.has(stu.id);
                    return (
                      <label
                        key={stu.id}
                        className="px-4 py-2 flex items-center gap-3 text-xs hover:bg-slate-50 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setSelectedStudentIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(stu.id)) next.delete(stu.id);
                              else next.add(stu.id);
                              return next;
                            });
                          }}
                        />
                        <span className="font-mono font-semibold w-28">{stu.mssv}</span>
                        <span className="font-medium flex-1">{stu.fullName}</span>
                        <span className="text-slate-500">{stu.className || ""}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-medium cursor-pointer"
                >
                  {saving ? "Đang lưu..." : "Lưu kế hoạch"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal QR Code dự thi */}
      {qrPlan && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 text-center space-y-4 shadow-xl">
            <h2 className="text-lg font-bold text-slate-900">Mã QR Dự thi</h2>
            <p className="text-sm text-slate-600">{qrPlan.name}</p>
            <div className="inline-block p-4 bg-white rounded-xl border border-slate-200">
              <QRCodeSVG
                value={`${window.location.origin}/thi?plan=${encodeURIComponent(qrPlan.planCode)}`}
                size={200}
              />
            </div>
            <div className="text-xs font-mono bg-slate-100 px-3 py-2 rounded-lg break-all">
              {`${window.location.origin}/thi?plan=${qrPlan.planCode}`}
            </div>
            <div className="flex justify-center gap-2 pt-2">
              <button
                onClick={() => window.print()}
                className="px-4 py-2 rounded-lg bg-teal-700 text-white text-sm font-medium cursor-pointer"
              >
                In mã QR
              </button>
              <button
                onClick={() => setQrPlan(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
