import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import ExcelJS from "exceljs";
import {
  Copy,
  Download,
  KeyRound,
  Pause,
  Play,
  Plus,
  QrCode,
  Square,
  Archive,
  CalendarClock,
  CheckCircle2,
  Pencil,
  Upload,
  UserPlus,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { apiRequest, ApiClientError } from "../../api/client";
import { normalizeCellString } from "../../shared/excel-validators";
import {
  PLAN_STATUS_LABELS,
  type ExamPlanDto,
  type ExamPlanStatus,
  type ExamSummaryDto,
  type StudentDto,
} from "../../shared/types";
import { fileToBase64 } from "../../utils/excel-templates";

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

function toDateTimeLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function fromDateTimeLocalInput(val: string): string | null {
  const trimmed = val.trim();
  if (!trimmed) return null;
  const d = new Date(trimmed);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function formatViDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("vi-VN");
}

function downloadPlanQrPng(planCode: string): void {
  const svgEl = document.getElementById("plan-qr-svg");
  if (!svgEl) return;
  const xml = new XMLSerializer().serializeToString(svgEl);
  const svgBlob = new Blob([xml], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(svgBlob);
  const img = new Image();
  img.onload = () => {
    const padding = 24;
    const canvas = document.createElement("canvas");
    canvas.width = img.width + padding * 2;
    canvas.height = img.height + padding * 2;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, padding, padding);
      const pngUrl = canvas.toDataURL("image/png");
      const a = document.createElement("a");
      a.href = pngUrl;
      a.download = `QR_${planCode}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
    URL.revokeObjectURL(url);
  };
  img.src = url;
}

function parseMssvListInput(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[\r\n,;]+/)) {
    for (const token of part.trim().split(/\s+/)) {
      const cleaned = token.trim();
      if (!cleaned) continue;
      const lower = cleaned.toLowerCase();
      if (!seen.has(lower)) {
        seen.add(lower);
        out.push(cleaned);
      }
    }
  }
  return out;
}

async function extractMssvsFromExcelFile(file: File): Promise<string[]> {
  const workbook = new ExcelJS.Workbook();
  const buffer = await file.arrayBuffer();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) return [];

  let mssvCol = 1;
  let startRow = 1;
  const headerRow = sheet.getRow(1);
  headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
    const val = normalizeCellString(cell.value).toLowerCase();
    if (["mssv", "mã số sinh viên", "ma so sinh vien", "mã sv"].includes(val)) {
      mssvCol = colNumber;
      startRow = 2;
    }
  });
  if (startRow === 1) {
    const firstCell = normalizeCellString(headerRow.getCell(1).value).toLowerCase();
    if (firstCell.includes("mssv") || firstCell.includes("stt") || firstCell.includes("họ")) {
      startRow = 2;
    }
  }

  const seen = new Set<string>();
  const result: string[] = [];
  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber < startRow) return;
    const val = normalizeCellString(row.getCell(mssvCol).value);
    if (!val) return;
    const lower = val.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      result.push(val);
    }
  });
  return result;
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
  const [scheduledStartAt, setScheduledStartAt] = useState("");
  const [scheduledEndAt, setScheduledEndAt] = useState("");
  const [isTest, setIsTest] = useState(false);
  const [planPassword, setPlanPassword] = useState("");
  const [selectedStudentIds, setSelectedStudentIds] = useState<Set<string>>(new Set());
  const [studentFilter, setStudentFilter] = useState("");
  const [selectedClassPick, setSelectedClassPick] = useState("");
  const [showModalBulkPanel, setShowModalBulkPanel] = useState(false);
  const [modalBulkMssvText, setModalBulkMssvText] = useState("");
  const [modalBulkFeedback, setModalBulkFeedback] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Modal Thêm hàng loạt SV vào 1 kế hoạch có sẵn
  const [bulkAddPlan, setBulkAddPlan] = useState<ExamPlanDto | null>(null);
  const [bulkSelectedIds, setBulkSelectedIds] = useState<Set<string>>(new Set());
  const [bulkClassPick, setBulkClassPick] = useState("");
  const [bulkStudentFilter, setBulkStudentFilter] = useState("");
  const [bulkMssvText, setBulkMssvText] = useState("");
  const [bulkExcelFileName, setBulkExcelFileName] = useState<string | null>(null);
  const [bulkExcelBase64, setBulkExcelBase64] = useState<string | null>(null);
  const [bulkSubmitting, setBulkSubmitting] = useState(false);

  // QR Modal
  const [qrPlan, setQrPlan] = useState<ExamPlanDto | null>(null);

  // Generated Password Banner
  const [passwordBanner, setPasswordBanner] = useState<{
    planCode: string;
    plainPassword: string;
  } | null>(null);

  const loadData = useCallback(async (): Promise<ExamPlanDto[]> => {
    setLoading(true);
    try {
      const [plansRes, examsRes, studentsRes] = await Promise.all([
        apiRequest<{ plans: ExamPlanDto[] }>("/api/admin/plans"),
        apiRequest<{ exams: ExamSummaryDto[] }>("/api/admin/exams"),
        apiRequest<{ students: StudentDto[] }>("/api/admin/students?limit=2000"),
      ]);
      setPlans(plansRes.plans);
      setExams(examsRes.exams);
      setAllStudents(studentsRes.students.filter((s) => s.isActive));
      return plansRes.plans;
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không tải được danh sách kế hoạch thi.");
      return [];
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
    setScheduledStartAt("");
    setScheduledEndAt("");
    setIsTest(false);
    setPlanPassword(generateClientPassword());
    setSelectedStudentIds(new Set(allStudents.map((s) => s.id)));
    setStudentFilter("");
    setSelectedClassPick("");
    setShowModalBulkPanel(false);
    setModalBulkMssvText("");
    setModalBulkFeedback(null);
    setShowModal(true);
  }

  async function openEditModal(plan: ExamPlanDto) {
    setError(null);
    try {
      const detail = await apiRequest<{
        plan: {
          id: string;
          name: string;
          examId: string;
          roomName: string;
          durationMinutes: number;
          scheduledStartAt: string | null;
          scheduledEndAt: string | null;
          isTest: boolean;
        };
        students: Array<{ studentId: string }>;
      }>(`/api/admin/plans/${plan.id}`);

      setEditingPlanId(plan.id);
      setName(detail.plan.name);
      setExamId(detail.plan.examId);
      setRoomName(detail.plan.roomName);
      setDurationMinutes(detail.plan.durationMinutes);
      setScheduledStartAt(toDateTimeLocalInput(detail.plan.scheduledStartAt));
      setScheduledEndAt(toDateTimeLocalInput(detail.plan.scheduledEndAt));
      setIsTest(detail.plan.isTest);
      setPlanPassword("");
      setSelectedStudentIds(new Set(detail.students.map((s) => s.studentId)));
      setStudentFilter("");
      setSelectedClassPick("");
      setShowModalBulkPanel(false);
      setModalBulkMssvText("");
      setModalBulkFeedback(null);
      setShowModal(true);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không tải được chi tiết kế hoạch.");
    }
  }

  async function handleSavePlan(e: FormEvent) {
    e.preventDefault();
    const startIso = fromDateTimeLocalInput(scheduledStartAt);
    const endIso = fromDateTimeLocalInput(scheduledEndAt);
    if (startIso && endIso && new Date(endIso) <= new Date(startIso)) {
      setError("Thời gian kết thúc ca thi phải sau thời gian mở ca thi.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const studentIds = [...selectedStudentIds];
      let createdPlanId: string | null = null;
      if (editingPlanId) {
        await apiRequest(`/api/admin/plans/${editingPlanId}`, {
          method: "PUT",
          body: JSON.stringify({
            name: name.trim(),
            examId,
            roomName: roomName.trim(),
            durationMinutes: Number(durationMinutes) || 45,
            scheduledStartAt: startIso,
            scheduledEndAt: endIso,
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
            scheduledStartAt: startIso,
            scheduledEndAt: endIso,
            isTest,
            planPassword: planPassword.trim(),
            studentIds,
          }),
        });
        createdPlanId = res.planId;
        setPasswordBanner({ planCode: res.planCode, plainPassword: planPassword.trim() });
        setNotice(`Đã tạo kế hoạch thi ${res.planCode} và sinh mã QR phòng thi.`);
      }
      setShowModal(false);
      const freshPlans = await loadData();
      if (createdPlanId) {
        const createdPlan = freshPlans.find((p) => p.id === createdPlanId) ?? null;
        if (createdPlan) {
          setQrPlan(createdPlan);
        }
      }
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
      const freshPlans = await loadData();
      setQrPlan((prev) =>
        prev && prev.id === plan.id ? freshPlans.find((p) => p.id === plan.id) ?? prev : prev
      );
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

  const classSummaries = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of allStudents) {
      const cls = (s.className ?? "").trim();
      if (!cls) continue;
      counts.set(cls, (counts.get(cls) ?? 0) + 1);
    }
    return [...counts.entries()]
      .sort(([a], [b]) => a.localeCompare(b, "vi"))
      .map(([className, count]) => ({ className, count }));
  }, [allStudents]);

  function addClassToSet(targetClass: string, setter: (fn: (prev: Set<string>) => Set<string>) => void) {
    const trimmed = targetClass.trim();
    if (!trimmed) return;
    setter((prev) => {
      const next = new Set(prev);
      for (const s of allStudents) {
        if ((s.className ?? "").trim() === trimmed) {
          next.add(s.id);
        }
      }
      return next;
    });
  }

  function applyMssvsToModalSelection(mssvs: string[]) {
    if (mssvs.length === 0) {
      setModalBulkFeedback("Không tìm thấy MSSV nào hợp lệ trong dữ liệu vừa nhập.");
      return;
    }
    const byLower = new Map(allStudents.map((s) => [s.mssv.toLowerCase(), s.id]));
    const matchedIds: string[] = [];
    const missing: string[] = [];
    for (const code of mssvs) {
      const id = byLower.get(code.toLowerCase());
      if (id) matchedIds.push(id);
      else missing.push(code);
    }
    if (matchedIds.length > 0) {
      setSelectedStudentIds((prev) => {
        const next = new Set(prev);
        for (const id of matchedIds) next.add(id);
        return next;
      });
    }
    const missingHint =
      missing.length > 0
        ? ` • Không tìm thấy ${missing.length} MSSV: ${missing.slice(0, 5).join(", ")}${
            missing.length > 5 ? "..." : ""
          }`
        : "";
    setModalBulkFeedback(`Đã chọn thêm ${matchedIds.length}/${mssvs.length} sinh viên.${missingHint}`);
  }

  async function handleModalExcelPick(file: File | undefined) {
    if (!file) return;
    try {
      const mssvs = await extractMssvsFromExcelFile(file);
      applyMssvsToModalSelection(mssvs);
    } catch {
      setModalBulkFeedback("Không đọc được file Excel. Vui lòng kiểm tra định dạng .xlsx.");
    }
  }

  function openBulkAddModal(plan: ExamPlanDto) {
    setError(null);
    setBulkAddPlan(plan);
    setBulkSelectedIds(new Set());
    setBulkClassPick("");
    setBulkStudentFilter("");
    setBulkMssvText("");
    setBulkExcelFileName(null);
    setBulkExcelBase64(null);
  }

  async function handleBulkExcelPick(file: File | undefined) {
    if (!file) return;
    try {
      const base64 = await fileToBase64(file);
      setBulkExcelBase64(base64);
      setBulkExcelFileName(file.name);
    } catch {
      setError("Không đọc được file Excel đã chọn.");
    }
  }

  async function handleSubmitBulkAdd(e: FormEvent) {
    e.preventDefault();
    if (!bulkAddPlan) return;
    const mssvs = parseMssvListInput(bulkMssvText);
    const studentIds = [...bulkSelectedIds];
    if (studentIds.length === 0 && mssvs.length === 0 && !bulkExcelBase64) {
      setError("Vui lòng chọn sinh viên/lớp, dán danh sách MSSV hoặc chọn file Excel.");
      return;
    }

    setBulkSubmitting(true);
    setError(null);
    try {
      const res = await apiRequest<{
        addedCount: number;
        alreadyInPlanCount: number;
        createdStudentsCount: number;
        notFoundMssvs: string[];
      }>(`/api/admin/plans/${bulkAddPlan.id}/add-students-bulk`, {
        method: "POST",
        body: JSON.stringify({
          studentIds,
          mssvs,
          fileBase64: bulkExcelBase64 || undefined,
        }),
      });

      const parts = [`Đã thêm ${res.addedCount} sinh viên vào kế hoạch ${bulkAddPlan.planCode}`];
      if (res.createdStudentsCount > 0) {
        parts.push(`tạo mới ${res.createdStudentsCount} tài khoản SV từ Excel`);
      }
      if (res.alreadyInPlanCount > 0) {
        parts.push(`${res.alreadyInPlanCount} SV đã có sẵn trong kế hoạch`);
      }
      if (res.notFoundMssvs.length > 0) {
        parts.push(
          `không tìm thấy ${res.notFoundMssvs.length} MSSV (${res.notFoundMssvs.slice(0, 5).join(", ")}${
            res.notFoundMssvs.length > 5 ? "..." : ""
          })`
        );
      }

      setNotice(`${parts.join(" • ")}.`);
      setBulkAddPlan(null);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không thể thêm hàng loạt sinh viên.");
    } finally {
      setBulkSubmitting(false);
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

  const filteredBulkStudents = allStudents.filter((s) => {
    const q = bulkStudentFilter.trim().toLowerCase();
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
                    className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${STATUS_STYLE[plan.status]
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
                {(plan.scheduledStartAt || plan.scheduledEndAt) && (
                  <div className="text-xs text-indigo-800 bg-indigo-50/70 border border-indigo-200/80 rounded-lg px-2.5 py-1 inline-flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="inline-flex items-center gap-1 font-semibold">
                      <CalendarClock className="w-3.5 h-3.5" />
                      Ca thi:
                    </span>
                    {plan.scheduledStartAt && (
                      <span>
                        Mở: <strong>{formatViDateTime(plan.scheduledStartAt)}</strong>
                      </span>
                    )}
                    {plan.scheduledEndAt && (
                      <span>
                        Kết thúc: <strong>{formatViDateTime(plan.scheduledEndAt)}</strong>
                      </span>
                    )}
                  </div>
                )}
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

                {plan.status !== "completed" && plan.status !== "archived" && (
                  <button
                    type="button"
                    onClick={() => openBulkAddModal(plan)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-teal-600 bg-teal-50 text-teal-800 hover:bg-teal-100 text-xs font-semibold cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Thêm SV hàng loạt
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

                {plan.status === "ready" && plan.scheduledStartAt && (
                  <button
                    onClick={() => void handleTransition(plan, "scheduled")}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    <CalendarClock className="w-3.5 h-3.5" />
                    Lên lịch ca thi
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
                    placeholder="Kỳ thi KSNK cơ bản - Khóa 1 - Ca 1"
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

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Thời gian mở ca thi (tùy chọn)
                  </label>
                  <input
                    type="datetime-local"
                    value={scheduledStartAt}
                    onChange={(e) => setScheduledStartAt(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Thời gian kết thúc ca thi (tùy chọn)
                  </label>
                  <input
                    type="datetime-local"
                    value={scheduledEndAt}
                    onChange={(e) => setScheduledEndAt(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
              </div>

              {!editingPlanId && (
                <div className="text-xs text-teal-800 bg-teal-50 border border-teal-200 rounded-lg px-3 py-2 flex items-center gap-2">
                  <QrCode className="w-4 h-4 shrink-0" />
                  <span>
                    Mã QR phòng thi và link dự thi sẽ được tạo tự động ngay sau khi bấm{" "}
                    <strong>Lưu kế hoạch</strong>.
                  </span>
                </div>
              )}

              <label className="flex items-center gap-2 text-sm text-slate-700 bg-orange-50 border border-orange-200 rounded-lg px-3 py-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isTest}
                  onChange={(e) => setIsTest(e.target.checked)}
                />
                Gắn nhãn là kỳ thi thử nghiệm (Cho phép xóa ở tab Xóa bài thi thử nghiệm)
              </label>

              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-800">
                      Chọn sinh viên dự thi ({selectedStudentIds.size}/{allStudents.length})
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={studentFilter}
                        onChange={(e) => setStudentFilter(e.target.value)}
                        placeholder="Lọc MSSV / tên / lớp..."
                        className="px-2.5 py-1 rounded border border-slate-300 text-xs bg-white"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedStudentIds((prev) => {
                            const next = new Set(prev);
                            for (const s of filteredStudents) next.add(s.id);
                            return next;
                          })
                        }
                        className="text-xs text-teal-700 font-semibold cursor-pointer"
                      >
                        Chọn tất cả đang lọc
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

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {classSummaries.length > 0 && (
                      <div className="flex items-center gap-1.5">
                        <select
                          value={selectedClassPick}
                          onChange={(e) => setSelectedClassPick(e.target.value)}
                          className="px-2 py-1 rounded border border-slate-300 bg-white text-xs"
                        >
                          <option value="">-- Chọn theo lớp --</option>
                          {classSummaries.map((c) => (
                            <option key={c.className} value={c.className}>
                              {c.className} ({c.count} SV)
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={!selectedClassPick}
                          onClick={() => addClassToSet(selectedClassPick, setSelectedStudentIds)}
                          className="px-2.5 py-1 rounded bg-teal-700 hover:bg-teal-800 disabled:opacity-40 text-white font-semibold cursor-pointer"
                        >
                          + Thêm lớp
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowModalBulkPanel((prev) => !prev)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-indigo-300 bg-indigo-50 text-indigo-800 hover:bg-indigo-100 font-semibold cursor-pointer"
                    >
                      <Upload className="w-3 h-3" />
                      {showModalBulkPanel ? "Ẩn nhập MSSV / Excel" : "Thêm hàng loạt bằng MSSV / Excel"}
                    </button>
                  </div>

                  {showModalBulkPanel && (
                    <div className="rounded-lg border border-indigo-200 bg-white p-3 space-y-2 text-xs">
                      <textarea
                        rows={2}
                        value={modalBulkMssvText}
                        onChange={(e) => setModalBulkMssvText(e.target.value)}
                        placeholder="Dán danh sách MSSV (cách nhau bởi dấu phẩy, khoảng trắng hoặc xuống dòng)..."
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 font-mono text-xs"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
                          <span className="px-2.5 py-1 rounded border border-slate-300 bg-slate-50 hover:bg-slate-100 font-medium">
                            Chọn từ file Excel (.xlsx)
                          </span>
                          <input
                            type="file"
                            accept=".xlsx,.xls"
                            onChange={(e) => void handleModalExcelPick(e.target.files?.[0])}
                            className="hidden"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            applyMssvsToModalSelection(parseMssvListInput(modalBulkMssvText))
                          }
                          className="px-3 py-1 rounded bg-indigo-600 hover:bg-indigo-700 text-white font-semibold cursor-pointer"
                        >
                          Áp dụng chọn MSSV
                        </button>
                      </div>
                      {modalBulkFeedback && (
                        <div className="text-[11px] font-medium text-indigo-800 bg-indigo-50 px-2.5 py-1.5 rounded">
                          {modalBulkFeedback}
                        </div>
                      )}
                    </div>
                  )}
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

      {/* Modal Thêm hàng loạt sinh viên vào kế hoạch thi */}
      {bulkAddPlan && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] flex flex-col shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Thêm hàng loạt sinh viên vào kế hoạch
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {bulkAddPlan.planCode} — {bulkAddPlan.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBulkAddPlan(null)}
                className="text-slate-400 hover:text-slate-600 text-sm cursor-pointer"
              >
                Đóng
              </button>
            </div>

            <form onSubmit={handleSubmitBulkAdd} className="p-6 overflow-y-auto space-y-4 flex-1">
              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-slate-700">
                  1. Dán danh sách MSSV (mỗi dòng 1 MSSV hoặc cách nhau bằng dấu phẩy / khoảng trắng)
                </label>
                <textarea
                  rows={3}
                  value={bulkMssvText}
                  onChange={(e) => setBulkMssvText(e.target.value)}
                  placeholder="Ví dụ: 0012345, 0012346&#10;Y23A001"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-slate-700">
                  2. Hoặc tải lên file Excel (.xlsx) theo mẫu Sinh viên
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    type="file"
                    accept=".xlsx,.xls"
                    onChange={(e) => void handleBulkExcelPick(e.target.files?.[0])}
                    className="text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-teal-50 file:text-teal-700 hover:file:bg-teal-100 cursor-pointer"
                  />
                  {bulkExcelFileName && (
                    <span className="text-xs font-medium text-teal-800">
                      Đã chọn: {bulkExcelFileName}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500">
                  Nếu file Excel có sinh viên chưa tồn tại trên hệ thống, hệ thống sẽ tự tạo tài khoản mới và gán thẳng vào kế hoạch này.
                </p>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="bg-slate-50 px-3.5 py-2 border-b border-slate-200 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800">
                      3. Hoặc chọn từ danh sách / theo Lớp ({bulkSelectedIds.size} đang chọn)
                    </span>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={bulkStudentFilter}
                        onChange={(e) => setBulkStudentFilter(e.target.value)}
                        placeholder="Lọc MSSV / tên / lớp..."
                        className="px-2 py-1 rounded border border-slate-300 bg-white text-xs"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setBulkSelectedIds((prev) => {
                            const next = new Set(prev);
                            for (const s of filteredBulkStudents) next.add(s.id);
                            return next;
                          })
                        }
                        className="text-xs text-teal-700 font-semibold cursor-pointer"
                      >
                        Chọn lọc
                      </button>
                      <button
                        type="button"
                        onClick={() => setBulkSelectedIds(new Set())}
                        className="text-xs text-slate-500 font-semibold cursor-pointer"
                      >
                        Bỏ chọn
                      </button>
                    </div>
                  </div>
                  {classSummaries.length > 0 && (
                    <div className="flex items-center gap-2 text-xs">
                      <select
                        value={bulkClassPick}
                        onChange={(e) => setBulkClassPick(e.target.value)}
                        className="px-2 py-1 rounded border border-slate-300 bg-white text-xs"
                      >
                        <option value="">-- Chọn theo lớp --</option>
                        {classSummaries.map((c) => (
                          <option key={c.className} value={c.className}>
                            {c.className} ({c.count} SV)
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={!bulkClassPick}
                        onClick={() => addClassToSet(bulkClassPick, setBulkSelectedIds)}
                        className="px-2.5 py-1 rounded bg-teal-700 hover:bg-teal-800 disabled:opacity-40 text-white font-semibold cursor-pointer"
                      >
                        + Thêm lớp
                      </button>
                    </div>
                  )}
                </div>

                <div className="max-h-44 overflow-y-auto divide-y divide-slate-100">
                  {filteredBulkStudents.map((stu) => {
                    const checked = bulkSelectedIds.has(stu.id);
                    return (
                      <label
                        key={stu.id}
                        className="px-3.5 py-1.5 flex items-center gap-3 text-xs hover:bg-slate-50 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setBulkSelectedIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(stu.id)) next.delete(stu.id);
                              else next.add(stu.id);
                              return next;
                            })
                          }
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
                  disabled={bulkSubmitting}
                  onClick={() => setBulkAddPlan(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={bulkSubmitting}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  {bulkSubmitting ? "Đang thêm..." : "Thêm hàng loạt vào kế hoạch"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal QR Code dự thi */}
      {qrPlan && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 text-center space-y-4 shadow-xl">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Mã QR Dự thi</h2>
            </div>

            <div className="inline-block p-4 bg-white rounded-xl border border-slate-200">
              <QRCodeSVG
                id="plan-qr-svg"
                value={`${window.location.origin}/thi?plan=${encodeURIComponent(qrPlan.planCode)}`}
                size={210}
              />
            </div>

            {passwordBanner?.planCode === qrPlan.planCode && (
              <div className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                Mật khẩu phòng thi:{" "}
                <strong className="font-mono text-sm select-all">{passwordBanner.plainPassword}</strong>
              </div>
            )}

            <div className="flex flex-wrap justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => downloadPlanQrPng(qrPlan.planCode)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-teal-600 text-teal-700 bg-teal-50 hover:bg-teal-100 text-xs font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Tải ảnh QR
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
              >
                In mã QR
              </button>
              <button
                type="button"
                onClick={() => setQrPlan(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium cursor-pointer"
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
