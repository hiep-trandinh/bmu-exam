import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Clock,
  KeyRound,
  RefreshCw,
  UserPlus,
  WifiOff,
  FileWarning,
  ScrollText,
  BarChart2,
  UserCog,
} from "lucide-react";
import { apiRequest, ApiClientError } from "../../api/client";
import { getAuditActionLabel } from "../../shared/audit-labels";
import {
  PLAN_STATUS_LABELS,
  type AdminUserDto,
  type AuditLogRowDto,
  type ExamPlanDto,
  type MonitorDashboardDto,
  type MonitorStudentRowDto,
  type MonitorViolationRowDto,
} from "../../shared/types";
import { AccountsPage } from "./AccountsPage";

type StudentFilter =
  | "all"
  | "in_progress"
  | "submitted"
  | "not_started"
  | "sync_delayed"
  | "violated"
  | "red_alert";

type ViolationFilter = "all" | "red" | "yellow" | "unacknowledged";

export function MonitorPage({ currentUser }: { currentUser?: AdminUserDto }) {
  const [plans, setPlans] = useState<ExamPlanDto[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string>("");
  const [dashboard, setDashboard] = useState<MonitorDashboardDto | null>(null);
  const [violations, setViolations] = useState<MonitorViolationRowDto[]>([]);
  const [planLogs, setPlanLogs] = useState<AuditLogRowDto[]>([]);
  const [subTab, setSubTab] = useState<"students" | "violations" | "logs" | "accounts">("students");
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [search, setSearch] = useState("");
  const [studentFilter, setStudentFilter] = useState<StudentFilter>("all");
  const [violationFilter, setViolationFilter] = useState<ViolationFilter>("all");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Modal Thêm SV đang thi
  const [showAddStudent, setShowAddStudent] = useState(false);
  const [addMssv, setAddMssv] = useState("");
  const [addName, setAddName] = useState("");
  const [addClass, setAddClass] = useState("");
  const [addPassword, setAddPassword] = useState("");

  // Modal Reset Session / Cấp lại MK
  const [resetTarget, setResetTarget] = useState<MonitorStudentRowDto | null>(null);
  const [resetNewPwd, setResetNewPwd] = useState("");

  // Modal Gia hạn cá nhân
  const [extendTarget, setExtendTarget] = useState<MonitorStudentRowDto | null>(null);
  const [extraMinutes, setExtraMinutes] = useState(5);
  const [extendReason, setExtendReason] = useState("");

  // Modal Ghi chú biên bản vi phạm
  const [ackTarget, setAckTarget] = useState<MonitorViolationRowDto | null>(null);
  const [proctorNote, setProctorNote] = useState("");

  const loadPlans = useCallback(async () => {
    try {
      const res = await apiRequest<{ plans: ExamPlanDto[] }>("/api/admin/plans");
      setPlans(res.plans);
      setSelectedPlanId((prev) => {
        if (prev) return prev;
        const active = res.plans.find((p) => p.status === "in_progress" || p.status === "paused");
        return active?.id ?? res.plans[0]?.id ?? "";
      });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không tải được danh sách kế hoạch.");
    }
  }, []);

  const loadMonitorData = useCallback(async () => {
    if (!selectedPlanId) return;
    try {
      const [dashRes, vioRes, logRes] = await Promise.all([
        apiRequest<MonitorDashboardDto>(`/api/admin/monitor/${selectedPlanId}/dashboard`),
        apiRequest<{ violations: MonitorViolationRowDto[] }>(
          `/api/admin/monitor/${selectedPlanId}/violations`
        ),
        apiRequest<{ logs: AuditLogRowDto[] }>(
          `/api/admin/monitor/audit-logs?planId=${selectedPlanId}&limit=50`
        ),
      ]);
      setDashboard(dashRes);
      setViolations(vioRes.violations);
      setPlanLogs(logRes.logs);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không tải được dữ liệu giám sát.");
    }
  }, [selectedPlanId]);

  useEffect(() => {
    void loadPlans();
  }, [loadPlans]);

  useEffect(() => {
    void loadMonitorData();
  }, [loadMonitorData]);

  useEffect(() => {
    if (!autoRefresh || !selectedPlanId) return;
    const timer = window.setInterval(() => {
      void loadMonitorData();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, loadMonitorData, selectedPlanId]);

  async function handleAddStudent(e: FormEvent) {
    e.preventDefault();
    if (!selectedPlanId) return;
    setError(null);
    try {
      const res = await apiRequest<{
        caseHandled: string;
        student: { mssv: string; fullName: string };
      }>(`/api/admin/monitor/${selectedPlanId}/incidents/add-student`, {
        method: "POST",
        body: JSON.stringify({
          mssv: addMssv.trim(),
          fullName: addName.trim() || undefined,
          className: addClass.trim() || null,
          overridePassword: addPassword.trim() || undefined,
        }),
      });
      setNotice(
        `Đã xử lý thêm SV ${res.student.mssv} (${res.student.fullName}) vào kế hoạch đang thi mà không ảnh hưởng thí sinh khác.`
      );
      setShowAddStudent(false);
      setAddMssv("");
      setAddName("");
      setAddClass("");
      setAddPassword("");
      await loadMonitorData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không thể thêm sinh viên.");
    }
  }

  async function handleResetSession(e: FormEvent) {
    e.preventDefault();
    if (!selectedPlanId || !resetTarget) return;
    setError(null);
    try {
      await apiRequest(`/api/admin/monitor/${selectedPlanId}/incidents/reset-session`, {
        method: "POST",
        body: JSON.stringify({
          studentId: resetTarget.studentId,
          newPassword: resetNewPwd.trim() || undefined,
        }),
      });
      setNotice(`Đã mở khóa phiên và cập nhật truy cập cho SV ${resetTarget.mssv}.`);
      setResetTarget(null);
      setResetNewPwd("");
      await loadMonitorData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không thể mở khóa phiên.");
    }
  }

  async function handleExtendTime(e: FormEvent) {
    e.preventDefault();
    if (!selectedPlanId || !extendTarget) return;
    setError(null);
    try {
      await apiRequest(`/api/admin/monitor/${selectedPlanId}/incidents/extend-time`, {
        method: "POST",
        body: JSON.stringify({
          studentId: extendTarget.studentId,
          extraMinutes: Number(extraMinutes),
          reason: extendReason.trim(),
        }),
      });
      setNotice(`Đã gia hạn thêm ${extraMinutes} phút cho SV ${extendTarget.mssv}.`);
      setExtendTarget(null);
      setExtendReason("");
      await loadMonitorData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không thể gia hạn thời gian.");
    }
  }

  async function handleAckViolation(e: FormEvent) {
    e.preventDefault();
    if (!ackTarget) return;
    setError(null);
    try {
      await apiRequest(`/api/admin/monitor/violations/${ackTarget.id}/acknowledge`, {
        method: "PATCH",
        body: JSON.stringify({ proctorNote: proctorNote.trim() }),
      });
      setNotice(`Đã lưu ghi chú giám thị cho SV ${ackTarget.mssv}.`);
      setAckTarget(null);
      setProctorNote("");
      await loadMonitorData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không lưu được ghi chú.");
    }
  }

  const filteredStudents = (dashboard?.students ?? []).filter((s) => {
    const q = search.trim().toLowerCase();
    if (q && !s.mssv.toLowerCase().includes(q) && !s.fullName.toLowerCase().includes(q)) {
      return false;
    }
    if (studentFilter === "in_progress") return s.attemptStatus === "in_progress";
    if (studentFilter === "submitted") return Boolean(s.attemptStatus && s.attemptStatus !== "in_progress");
    if (studentFilter === "not_started") return !s.attemptId;
    if (studentFilter === "sync_delayed") return s.isSyncDelayed;
    if (studentFilter === "violated") return s.violationCount > 0;
    if (studentFilter === "red_alert") return s.violationCount >= 2;
    return true;
  });

  const filteredViolations = violations.filter((v) => {
    if (violationFilter === "red") return v.violationNumber >= 2;
    if (violationFilter === "yellow") return v.violationNumber === 1;
    if (violationFilter === "unacknowledged") return !v.proctorAcknowledgedAt;
    return true;
  });

  const maxTimelineCount = Math.max(1, dashboard?.kpis.totalStudents ?? 1);

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Dashboard Giám sát & Tiến độ Thi</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Theo dõi tiến độ làm bài, cảnh báo chuyển tab (Vàng lần 1 / Đỏ lần 2), mất mạng và nhật ký thao tác.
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

          <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 px-3 py-2 rounded-lg cursor-pointer">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
            />
            Tự động (5s)
          </label>

          <button
            onClick={() => void loadMonitorData()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Làm mới
          </button>

          {selectedPlanId && (
            <button
              onClick={() => setShowAddStudent(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              Thêm SV xử lý sự cố
            </button>
          )}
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

      {!dashboard && currentUser?.role === "admin" && (
        <div className="flex flex-wrap gap-2 border-b border-slate-200">
          <button
            onClick={() => setSubTab(subTab === "accounts" ? "students" : "accounts")}
            className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition inline-flex items-center gap-2 cursor-pointer ${
              subTab === "accounts"
                ? "border-indigo-700 text-indigo-800"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            <UserCog className="w-4 h-4" />
            Tài khoản Admin &amp; Cấp MK
          </button>
        </div>
      )}

      {dashboard && (
        <>
          {/* KPI Cards (bấm để lọc nhanh) */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <button
              type="button"
              onClick={() => {
                setSubTab("students");
                setStudentFilter("all");
              }}
              className="text-left bg-white p-4 rounded-xl border border-slate-200 shadow-xs hover:border-slate-400 cursor-pointer"
            >
              <div className="text-xs text-slate-500">Tổng thí sinh</div>
              <div className="text-2xl font-bold text-slate-900 mt-1">{dashboard.kpis.totalStudents}</div>
            </button>

            <button
              type="button"
              onClick={() => {
                setSubTab("students");
                setStudentFilter("in_progress");
              }}
              className="text-left bg-white p-4 rounded-xl border border-sky-200 shadow-xs hover:border-sky-400 cursor-pointer"
            >
              <div className="text-xs text-sky-700 font-medium">Đang làm bài</div>
              <div className="text-2xl font-bold text-sky-900 mt-1">{dashboard.kpis.inProgress}</div>
            </button>

            <button
              type="button"
              onClick={() => {
                setSubTab("students");
                setStudentFilter("submitted");
              }}
              className="text-left bg-white p-4 rounded-xl border border-emerald-200 shadow-xs hover:border-emerald-400 cursor-pointer"
            >
              <div className="text-xs text-emerald-700 font-medium">
                Đã nộp ({dashboard.kpis.submissionRatePercent}%)
              </div>
              <div className="text-2xl font-bold text-emerald-900 mt-1">{dashboard.kpis.submitted}</div>
            </button>

            <button
              type="button"
              onClick={() => {
                setSubTab("students");
                setStudentFilter("not_started");
              }}
              className="text-left bg-white p-4 rounded-xl border border-slate-200 shadow-xs hover:border-slate-400 cursor-pointer"
            >
              <div className="text-xs text-slate-500">Chưa bắt đầu</div>
              <div className="text-2xl font-bold text-slate-700 mt-1">{dashboard.kpis.notStarted}</div>
            </button>

            <button
              type="button"
              onClick={() => {
                setSubTab("students");
                setStudentFilter("sync_delayed");
              }}
              className="text-left bg-white p-4 rounded-xl border border-amber-200 shadow-xs hover:border-amber-400 cursor-pointer"
            >
              <div className="text-xs text-amber-800 font-medium flex items-center gap-1">
                <WifiOff className="w-3.5 h-3.5" /> Chậm đồng bộ
              </div>
              <div className="text-2xl font-bold text-amber-900 mt-1">{dashboard.kpis.syncDelayedCount}</div>
            </button>

            <button
              type="button"
              onClick={() => {
                setSubTab("students");
                setStudentFilter("red_alert");
              }}
              className="text-left bg-white p-4 rounded-xl border border-red-200 shadow-xs hover:border-red-400 cursor-pointer"
            >
              <div className="text-xs text-red-700 font-medium flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" /> Cảnh báo Đỏ (&ge;2)
              </div>
              <div className="text-2xl font-bold text-red-700 mt-1">
                {dashboard.kpis.redAlertCount}{" "}
                <span className="text-xs font-normal text-slate-500">
                  ({dashboard.kpis.violatedCount} vi phạm)
                </span>
              </div>
            </button>
          </div>

          {/* Tiến độ tổng thể & Biểu đồ theo thời gian */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">Tỷ lệ hoàn thành kỳ thi</h2>
                <span className="text-sm font-bold text-teal-700">
                  {dashboard.kpis.submissionRatePercent}% đã nộp
                </span>
              </div>
              <div className="w-full h-4 rounded-full bg-slate-100 overflow-hidden flex">
                {dashboard.kpis.totalStudents > 0 && (
                  <>
                    <div
                      style={{
                        width: `${(dashboard.kpis.submitted / dashboard.kpis.totalStudents) * 100}%`,
                      }}
                      className="bg-emerald-600 h-full transition-all"
                      title={`Đã nộp: ${dashboard.kpis.submitted}`}
                    />
                    <div
                      style={{
                        width: `${(dashboard.kpis.inProgress / dashboard.kpis.totalStudents) * 100}%`,
                      }}
                      className="bg-sky-500 h-full transition-all"
                      title={`Đang thi: ${dashboard.kpis.inProgress}`}
                    />
                  </>
                )}
              </div>
              <div className="flex flex-wrap gap-4 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded bg-emerald-600 inline-block" /> Đã nộp ({dashboard.kpis.submitted})
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded bg-sky-500 inline-block" /> Đang thi ({dashboard.kpis.inProgress})
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded bg-slate-200 inline-block" /> Chưa thi ({dashboard.kpis.notStarted})
                </span>
              </div>
            </div>

            <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <BarChart2 className="w-4 h-4 text-teal-700" />
                  Biểu đồ vào thi & nộp bài theo thời gian (mốc 5 phút)
                </h2>
                <div className="flex items-center gap-3 text-[11px] text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded bg-sky-400 inline-block" /> Đã vào thi
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded bg-emerald-600 inline-block" /> Đã nộp
                  </span>
                </div>
              </div>

              {dashboard.timeline.length === 0 ? (
                <div className="h-24 flex items-center justify-center text-xs text-slate-400">
                  Chưa có dữ liệu thời gian thi.
                </div>
              ) : (
                <div className="h-28 flex items-end gap-2 pt-2">
                  {dashboard.timeline.map((bucket) => {
                    const startPct = Math.round((bucket.startedCumulative / maxTimelineCount) * 100);
                    const subPct = Math.round((bucket.submittedCumulative / maxTimelineCount) * 100);
                    return (
                      <div key={bucket.label} className="flex-1 flex flex-col items-center gap-1 min-w-0">
                        <div className="w-full h-20 flex items-end justify-center gap-0.5">
                          <div
                            style={{ height: `${Math.max(4, startPct)}%` }}
                            className="w-2.5 sm:w-3.5 bg-sky-400 rounded-t"
                            title={`${bucket.label}: ${bucket.startedCumulative} vào thi`}
                          />
                          <div
                            style={{ height: `${Math.max(4, subPct)}%` }}
                            className="w-2.5 sm:w-3.5 bg-emerald-600 rounded-t"
                            title={`${bucket.label}: ${bucket.submittedCumulative} đã nộp`}
                          />
                        </div>
                        <span className="text-[10px] text-slate-500 font-mono">{bucket.label}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Sub-tabs */}
          <div className="flex flex-wrap gap-2 border-b border-slate-200">
            <button
              onClick={() => setSubTab("students")}
              className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition cursor-pointer ${
                subTab === "students"
                  ? "border-teal-700 text-teal-800"
                  : "border-transparent text-slate-500 hover:text-slate-800"
              }`}
            >
              Tiến độ Thí sinh ({dashboard.students.length})
            </button>
            <button
              onClick={() => setSubTab("violations")}
              className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition inline-flex items-center gap-2 cursor-pointer ${
                subTab === "violations"
                  ? "border-red-600 text-red-700"
                  : "border-transparent text-slate-500 hover:text-slate-800"
              }`}
            >
              <FileWarning className="w-4 h-4" />
              Cảnh báo & Vi phạm ({violations.length})
            </button>
            <button
              onClick={() => setSubTab("logs")}
              className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition inline-flex items-center gap-2 cursor-pointer ${
                subTab === "logs"
                  ? "border-slate-800 text-slate-900"
                  : "border-transparent text-slate-500 hover:text-slate-800"
              }`}
            >
              <ScrollText className="w-4 h-4" />
              Nhật ký thao tác kỳ thi ({planLogs.length})
            </button>
            {currentUser?.role === "admin" && (
              <button
                onClick={() => setSubTab("accounts")}
                className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition inline-flex items-center gap-2 cursor-pointer ${
                  subTab === "accounts"
                    ? "border-indigo-700 text-indigo-800"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <UserCog className="w-4 h-4" />
                Tài khoản Admin &amp; Cấp MK
              </button>
            )}
          </div>

          {subTab === "students" && (
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Lọc nhanh theo MSSV hoặc Họ tên..."
                  className="w-full max-w-sm px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />

                <div className="flex flex-wrap gap-1.5 text-xs">
                  {(
                    [
                      ["all", "Tất cả"],
                      ["in_progress", "Đang thi"],
                      ["submitted", "Đã nộp"],
                      ["not_started", "Chưa thi"],
                      ["sync_delayed", "Chậm đồng bộ"],
                      ["violated", "Có vi phạm"],
                      ["red_alert", "Đỏ (>=2)"],
                    ] as Array<[StudentFilter, string]>
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setStudentFilter(key)}
                      className={`px-2.5 py-1.5 rounded-lg border font-medium cursor-pointer ${
                        studentFilter === key
                          ? "bg-teal-700 text-white border-teal-700"
                          : "bg-white text-slate-600 border-slate-300 hover:bg-slate-50"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3">MSSV</th>
                      <th className="px-4 py-3">Họ và tên</th>
                      <th className="px-4 py-3">Trạng thái</th>
                      <th className="px-4 py-3">Tiến độ làm bài</th>
                      <th className="px-4 py-3">Đồng bộ cuối</th>
                      <th className="px-4 py-3">Chuyển tab</th>
                      <th className="px-4 py-3 text-right">Xử lý sự cố</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredStudents.map((stu) => {
                      const isRed = stu.violationCount >= 2;
                      const isYellow = stu.violationCount === 1;
                      const pct = Math.min(
                        100,
                        Math.round((stu.answeredCount / Math.max(1, dashboard.plan.totalQuestions)) * 100)
                      );
                      return (
                        <tr
                          key={stu.studentId}
                          className={isRed ? "bg-red-50/80" : isYellow ? "bg-amber-50/50" : "hover:bg-slate-50"}
                        >
                          <td className="px-4 py-3 font-mono font-semibold text-slate-900">
                            {stu.mssv}
                            {stu.addedDuringExam && (
                              <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-sky-100 text-sky-800">
                                Bổ sung
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-900">{stu.fullName}</td>
                          <td className="px-4 py-3 text-xs">
                            {!stu.attemptId ? (
                              <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                                Chưa đăng nhập thi
                              </span>
                            ) : stu.attemptStatus === "in_progress" ? (
                              <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 font-semibold">
                                Đang thi {stu.extraMinutes > 0 ? `(+${stu.extraMinutes}p)` : ""}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-semibold">
                                Đã nộp ({stu.score?.toFixed(2)} đ)
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-xs min-w-[140px]">
                            <div className="flex items-center justify-between font-semibold mb-1">
                              <span>
                                {stu.answeredCount}/{dashboard.plan.totalQuestions} câu
                              </span>
                              <span className="text-slate-400">{pct}%</span>
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden">
                              <div
                                style={{ width: `${pct}%` }}
                                className="h-full bg-teal-600 rounded-full"
                              />
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs">
                            {stu.lastSyncAt ? (
                              <span className={stu.isSyncDelayed ? "text-amber-700 font-semibold" : "text-slate-600"}>
                                {new Date(stu.lastSyncAt).toLocaleTimeString("vi-VN")}
                                {stu.isSyncDelayed && " (Chậm >2p)"}
                              </span>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="px-4 py-3">
                            {stu.violationCount === 0 ? (
                              <span className="text-xs text-slate-400">0</span>
                            ) : isRed ? (
                              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-red-600 text-white">
                                Lần {stu.violationCount} (ĐỎ - Lập biên bản)
                              </span>
                            ) : (
                              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-300 text-amber-950">
                                Lần 1 (Vàng)
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right space-x-1.5">
                            <button
                              onClick={() => {
                                setResetTarget(stu);
                                setResetNewPwd("");
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 bg-white text-xs font-medium hover:bg-slate-50 cursor-pointer"
                            >
                              <KeyRound className="w-3 h-3" />
                              Mở khóa / MK
                            </button>
                            {stu.attemptStatus === "in_progress" && (
                              <button
                                onClick={() => {
                                  setExtendTarget(stu);
                                  setExtraMinutes(5);
                                  setExtendReason("");
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-teal-600 text-teal-800 bg-teal-50 text-xs font-medium hover:bg-teal-100 cursor-pointer"
                              >
                                <Clock className="w-3 h-3" />
                                Gia hạn
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {subTab === "violations" && (
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="p-4 border-b border-slate-200 flex flex-wrap gap-1.5 text-xs">
                {(
                  [
                    ["all", `Tất cả (${violations.length})`],
                    ["red", "Mức Đỏ (>= 2)"],
                    ["yellow", "Mức Vàng (Lần 1)"],
                    ["unacknowledged", "Chưa lập biên bản"],
                  ] as Array<[ViolationFilter, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setViolationFilter(key)}
                    className={`px-3 py-1.5 rounded-lg border font-medium cursor-pointer ${
                      violationFilter === key
                        ? "bg-red-600 text-white border-red-600"
                        : "bg-white text-slate-600 border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {filteredViolations.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  Không có bản ghi cảnh báo nào phù hợp.
                </div>
              ) : (
                <div className="divide-y divide-slate-200">
                  {filteredViolations.map((v) => {
                    const isRed = v.violationNumber >= 2;
                    return (
                      <div
                        key={v.id}
                        className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                          isRed
                            ? "bg-red-50 border-l-4 border-l-red-600"
                            : "bg-amber-50/60 border-l-4 border-l-amber-400"
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`px-2 py-0.5 rounded text-xs font-bold ${
                                isRed ? "bg-red-600 text-white" : "bg-amber-300 text-amber-950"
                              }`}
                            >
                              {isRed ? `VI PHẠM LẦN ${v.violationNumber} (ĐỎ)` : "CẢNH BÁO LẦN 1"}
                            </span>
                            <span className="font-mono font-bold text-slate-900">{v.mssv}</span>
                            <span className="font-semibold text-slate-800">{v.fullName}</span>
                            <span className="text-xs text-slate-500">
                              • Lúc {new Date(v.occurredAt).toLocaleTimeString("vi-VN")} ({v.eventType})
                            </span>
                          </div>
                          {v.proctorNote && (
                            <div className="text-xs text-slate-700 bg-white/80 px-2.5 py-1 rounded border border-slate-200 inline-block">
                              Ghi chú ({v.proctorAcknowledgedByName ?? "Giám thị"}):{" "}
                              <strong>{v.proctorNote}</strong>
                            </div>
                          )}
                        </div>

                        <button
                          onClick={() => {
                            setAckTarget(v);
                            setProctorNote(v.proctorNote ?? "");
                          }}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold hover:bg-slate-50 shrink-0 cursor-pointer"
                        >
                          {v.proctorNote ? "Sửa ghi chú" : "Lập biên bản / Ghi chú"}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {subTab === "logs" && (
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
              {planLogs.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  Chưa có nhật ký thao tác nào cho kế hoạch này.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                      <tr>
                        <th className="px-4 py-3">Thời điểm</th>
                        <th className="px-4 py-3">Người thực hiện</th>
                        <th className="px-4 py-3">Hành động</th>
                        <th className="px-4 py-3">Lý do / Chi tiết</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {planLogs.map((log) => (
                        <tr key={log.id} className="hover:bg-slate-50">
                          <td className="px-4 py-3 font-mono text-slate-600 whitespace-nowrap">
                            {new Date(log.createdAt).toLocaleString("vi-VN")}
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-900">
                            {log.actorName} <span className="text-slate-400">({log.actorRole})</span>
                          </td>
                          <td className="px-4 py-3 font-semibold text-teal-800">
                            {getAuditActionLabel(log.action)}
                          </td>
                          <td className="px-4 py-3 text-slate-600">
                            {log.reason || (log.metadata ? JSON.stringify(log.metadata) : "—")}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {subTab === "accounts" && currentUser?.role === "admin" && (
        <AccountsPage currentUser={currentUser} />
      )}

      {/* Modal Thêm SV khi đang thi */}
      {showAddStudent && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl">
            <h2 className="text-lg font-bold text-slate-900 mb-1">Thêm SV khi kỳ thi đang diễn ra</h2>
            <p className="text-xs text-slate-500 mb-4">
              Không ảnh hưởng thời gian hay bài làm của các sinh viên khác.
            </p>
            <form onSubmit={handleAddStudent} className="space-y-3">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">MSSV *</label>
                <input
                  type="text"
                  required
                  value={addMssv}
                  onChange={(e) => setAddMssv(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Họ và tên (Bắt buộc nếu SV chưa có trong hệ thống)
                </label>
                <input
                  type="text"
                  value={addName}
                  onChange={(e) => setAddName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Lớp</label>
                <input
                  type="text"
                  value={addClass}
                  onChange={(e) => setAddClass(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Mật khẩu riêng (Để trống nếu dùng mật khẩu chung của kế hoạch)
                </label>
                <input
                  type="text"
                  value={addPassword}
                  onChange={(e) => setAddPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddStudent(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-teal-700 text-white text-sm font-semibold cursor-pointer"
                >
                  Thêm vào phòng thi
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Mở khóa phiên / Đổi mật khẩu cá nhân */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl">
            <h2 className="text-lg font-bold text-slate-900 mb-1">
              Mở khóa phiên & Cấp lại mật khẩu
            </h2>
            <p className="text-xs text-slate-500 mb-4">
              SV: <strong>{resetTarget.fullName}</strong> ({resetTarget.mssv}). Hỗ trợ sinh viên rớt mạng đăng nhập lại trên thiết bị khác và tiếp tục bài thi cũ.
            </p>
            <form onSubmit={handleResetSession} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Mật khẩu mới riêng (tùy chọn, &ge; 4 ký tự)
                </label>
                <input
                  type="text"
                  minLength={4}
                  value={resetNewPwd}
                  onChange={(e) => setResetNewPwd(e.target.value)}
                  placeholder="Để trống nếu chỉ mở khóa phiên thiết bị"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-teal-700 text-white text-sm font-semibold cursor-pointer"
                >
                  Xác nhận mở khóa
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Gia hạn cá nhân */}
      {extendTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl">
            <h2 className="text-lg font-bold text-slate-900 mb-1">Gia hạn thời gian thi cá nhân</h2>
            <p className="text-xs text-slate-500 mb-4">
              SV: <strong>{extendTarget.fullName}</strong> ({extendTarget.mssv})
            </p>
            <form onSubmit={handleExtendTime} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Số phút cộng thêm</label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  required
                  value={extraMinutes}
                  onChange={(e) => setExtraMinutes(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Lý do gia hạn *</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={extendReason}
                  onChange={(e) => setExtendReason(e.target.value)}
                  placeholder="Ví dụ: Sự cố mất kết nối Wi-Fi phòng thi 5 phút"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setExtendTarget(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-teal-700 text-white text-sm font-semibold cursor-pointer"
                >
                  Cộng thời gian
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Lập biên bản / Ghi chú vi phạm */}
      {ackTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl">
            <h2 className="text-lg font-bold text-slate-900 mb-1">Ghi chú Giám thị / Lập biên bản</h2>
            <p className="text-xs text-slate-500 mb-4">
              SV: {ackTarget.fullName} ({ackTarget.mssv}) — Vi phạm lần {ackTarget.violationNumber}
            </p>
            <form onSubmit={handleAckViolation} className="space-y-4">
              <textarea
                rows={3}
                required
                value={proctorNote}
                onChange={(e) => setProctorNote(e.target.value)}
                placeholder="Nhập nội dung nhắc nhở hoặc biên bản vi phạm..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAckTarget(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-semibold cursor-pointer"
                >
                  Lưu ghi chú
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
