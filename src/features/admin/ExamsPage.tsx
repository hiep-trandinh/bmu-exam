import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileText,
  Lock,
  Pencil,
  Plus,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import { apiRequest, ApiClientError } from "../../api/client";
import type {
  ExamDetailDto,
  ExamSummaryDto,
  OptionKey,
  QuestionDto,
  QuestionImportPreviewResult,
} from "../../shared/types";
import { MAX_QUESTIONS_PER_EXAM } from "../../shared/excel-validators";
import { downloadQuestionImportTemplate, fileToBase64 } from "../../utils/excel-templates";

export function ExamsPage() {
  const [exams, setExams] = useState<ExamSummaryDto[]>([]);
  const [selectedExamId, setSelectedExamId] = useState<string | null>(null);
  const [examDetail, setExamDetail] = useState<ExamDetailDto | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create exam modal
  const [showCreateExam, setShowCreateExam] = useState(false);
  const [examTitle, setExamTitle] = useState("");
  const [examDesc, setExamDesc] = useState("");
  const [examMaxScore, setExamMaxScore] = useState("10");

  // Manual question modal
  const [showQuestionModal, setShowQuestionModal] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState<QuestionDto | null>(null);
  const [qContent, setQContent] = useState("");
  const [optA, setOptA] = useState("");
  const [optB, setOptB] = useState("");
  const [optC, setOptC] = useState("");
  const [optD, setOptD] = useState("");
  const [correctOpt, setCorrectOpt] = useState<OptionKey>("A");
  const [qExplanation, setQExplanation] = useState("");

  // Import Excel modal
  const [showImportModal, setShowImportModal] = useState(false);
  const [previewData, setPreviewData] = useState<QuestionImportPreviewResult | null>(null);
  const [replaceExisting, setReplaceExisting] = useState(true);
  const [importing, setImporting] = useState(false);

  // Tùy chọn xem / ẩn câu hỏi và đáp án
  const [showQuestions, setShowQuestions] = useState(true);
  const [showAnswers, setShowAnswers] = useState(true);
  const [showImportQuestions, setShowImportQuestions] = useState(true);
  const [showImportAnswers, setShowImportAnswers] = useState(true);

  const loadExams = useCallback(async () => {
    setLoadingList(true);
    try {
      const data = await apiRequest<{ exams: ExamSummaryDto[] }>("/api/admin/exams");
      setExams(data.exams);
      setSelectedExamId((prev) => prev ?? data.exams[0]?.id ?? null);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không tải được danh sách đề thi.");
    } finally {
      setLoadingList(false);
    }
  }, []);

  const loadExamDetail = useCallback(async (id: string) => {
    setLoadingDetail(true);
    try {
      const data = await apiRequest<{ exam: ExamDetailDto }>(`/api/admin/exams/${id}`);
      setExamDetail(data.exam);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không tải được chi tiết đề thi.");
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    void loadExams();
  }, [loadExams]);

  useEffect(() => {
    if (selectedExamId) {
      void loadExamDetail(selectedExamId);
    } else {
      setExamDetail(null);
    }
  }, [selectedExamId, loadExamDetail]);

  async function handleCreateExam(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiRequest<{ exam: ExamSummaryDto }>("/api/admin/exams", {
        method: "POST",
        body: JSON.stringify({
          title: examTitle.trim(),
          description: examDesc.trim() || null,
          maxScore: Number(examMaxScore) || 10,
        }),
      });
      setShowCreateExam(false);
      setExamTitle("");
      setExamDesc("");
      setNotice(`Đã tạo đề thi "${res.exam.title}".`);
      await loadExams();
      setSelectedExamId(res.exam.id);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không tạo được đề thi.");
    }
  }

  function openAddQuestion() {
    setEditingQuestion(null);
    setQContent("");
    setOptA("");
    setOptB("");
    setOptC("");
    setOptD("");
    setCorrectOpt("A");
    setQExplanation("");
    setShowQuestionModal(true);
  }

  function openEditQuestion(q: QuestionDto) {
    setEditingQuestion(q);
    setQContent(q.content);
    const byKey = new Map(q.options.map((o) => [o.optionKey, o]));
    setOptA(byKey.get("A")?.content ?? "");
    setOptB(byKey.get("B")?.content ?? "");
    setOptC(byKey.get("C")?.content ?? "");
    setOptD(byKey.get("D")?.content ?? "");
    const correct = q.options.find((o) => o.isCorrect)?.optionKey ?? "A";
    setCorrectOpt(correct);
    setQExplanation(q.explanation ?? "");
    setShowQuestionModal(true);
  }

  async function handleSaveQuestion(e: FormEvent) {
    e.preventDefault();
    if (!selectedExamId) return;
    setError(null);
    const payload = {
      content: qContent.trim(),
      optionA: optA.trim(),
      optionB: optB.trim(),
      optionC: optC.trim(),
      optionD: optD.trim(),
      correctOption: correctOpt,
      explanation: qExplanation.trim() || null,
    };

    try {
      if (editingQuestion) {
        await apiRequest(`/api/admin/exams/${selectedExamId}/questions/${editingQuestion.id}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        setNotice(`Đã cập nhật câu hỏi #${editingQuestion.orderIndex}.`);
      } else {
        await apiRequest(`/api/admin/exams/${selectedExamId}/questions`, {
          method: "POST",
          body: JSON.stringify(payload),
        });
        setNotice("Đã thêm câu hỏi mới.");
      }
      setShowQuestionModal(false);
      await Promise.all([loadExams(), loadExamDetail(selectedExamId)]);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không thể lưu câu hỏi.");
    }
  }

  async function handleDeleteQuestion(qId: string) {
    if (!selectedExamId) return;
    if (!window.confirm("Bạn có chắc chắn muốn xóa câu hỏi này?")) return;
    setError(null);
    try {
      await apiRequest(`/api/admin/exams/${selectedExamId}/questions/${qId}`, {
        method: "DELETE",
      });
      setNotice("Đã xóa câu hỏi.");
      await Promise.all([loadExams(), loadExamDetail(selectedExamId)]);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không thể xóa câu hỏi.");
    }
  }

  async function handleSelectExcel(file: File | undefined) {
    if (!file || !selectedExamId) return;
    setError(null);
    setImporting(true);
    try {
      const base64 = await fileToBase64(file);
      const preview = await apiRequest<QuestionImportPreviewResult>(
        `/api/admin/exams/${selectedExamId}/import-preview`,
        {
          method: "POST",
          body: JSON.stringify({ fileBase64: base64 }),
        }
      );
      setPreviewData(preview);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Lỗi đọc file Excel câu hỏi.");
    } finally {
      setImporting(false);
    }
  }

  async function handleCommitImport() {
    if (!selectedExamId || !previewData || previewData.validRows.length === 0) return;
    setImporting(true);
    setError(null);
    try {
      const res = await apiRequest<{ importedCount: number }>(
        `/api/admin/exams/${selectedExamId}/import-commit`,
        {
          method: "POST",
          body: JSON.stringify({
            rows: previewData.validRows,
            replaceExisting,
          }),
        }
      );
      setNotice(`Đã import thành công ${res.importedCount} câu hỏi.`);
      setShowImportModal(false);
      setPreviewData(null);
      await Promise.all([loadExams(), loadExamDetail(selectedExamId)]);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Import câu hỏi thất bại.");
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Đề thi & Ngân hàng Câu hỏi</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Tối đa {MAX_QUESTIONS_PER_EXAM} câu hỏi mỗi đề. Khi kế hoạch đang thi, đề sẽ tự động khóa chỉnh sửa.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => void downloadQuestionImportTemplate()}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 text-sm font-medium cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Mẫu Excel 50 câu
          </button>
          <button
            onClick={() => setShowCreateExam(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Tạo đề thi mới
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Danh sách đề thi */}
        <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 shadow-sm p-4 space-y-3 self-start">
          <h2 className="text-sm font-bold text-slate-700 uppercase tracking-wide">
            Danh sách bộ đề ({exams.length})
          </h2>
          {loadingList ? (
            <p className="text-sm text-slate-500 py-4">Đang tải...</p>
          ) : exams.length === 0 ? (
            <p className="text-sm text-slate-500 py-4">Chưa có đề thi nào.</p>
          ) : (
            <div className="space-y-2">
              {exams.map((ex) => {
                const active = ex.id === selectedExamId;
                return (
                  <button
                    key={ex.id}
                    onClick={() => setSelectedExamId(ex.id)}
                    className={`w-full text-left p-3.5 rounded-xl border transition cursor-pointer ${
                      active
                        ? "border-teal-600 bg-teal-50/70"
                        : "border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-semibold text-sm text-slate-900">{ex.title}</div>
                      {ex.isLockedByActivePlan && (
                        <Lock className="w-4 h-4 text-amber-600 shrink-0" />
                      )}
                    </div>
                    <div className="text-xs text-slate-500 mt-1 flex items-center justify-between">
                      <span>
                        {ex.questionCount}/{MAX_QUESTIONS_PER_EXAM} câu
                      </span>
                      <span>Thang {ex.maxScore} điểm</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Chi tiết câu hỏi của đề đang chọn */}
        <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          {!selectedExamId || !examDetail ? (
            <div className="py-16 text-center text-slate-500">
              <FileText className="w-10 h-10 mx-auto text-slate-300 mb-2" />
              Chọn một đề thi bên trái hoặc tạo đề thi mới để quản lý câu hỏi.
            </div>
          ) : loadingDetail ? (
            <div className="py-12 text-center text-slate-500">Đang tải chi tiết đề thi...</div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-slate-200">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">{examDetail.title}</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Hiện có {examDetail.questionCount}/{MAX_QUESTIONS_PER_EXAM} câu • Phiên bản v{examDetail.version}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowQuestions((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 text-xs font-semibold cursor-pointer"
                  >
                    {showQuestions ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        Ẩn câu hỏi
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        Xem câu hỏi
                      </>
                    )}
                  </button>
                  {showQuestions && (
                    <button
                      type="button"
                      onClick={() => setShowAnswers((prev) => !prev)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 text-xs font-semibold cursor-pointer"
                    >
                      {showAnswers ? (
                        <>
                          <EyeOff className="w-3.5 h-3.5" />
                          Ẩn đáp án
                        </>
                      ) : (
                        <>
                          <Eye className="w-3.5 h-3.5" />
                          Xem đáp án
                        </>
                      )}
                    </button>
                  )}

                  {!examDetail.isLockedByActivePlan ? (
                    <>
                      <button
                        onClick={() => {
                          setPreviewData(null);
                          setShowImportModal(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-teal-600 bg-teal-50 text-teal-800 hover:bg-teal-100 text-xs font-semibold cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        Import câu hỏi Excel
                      </button>
                      <button
                        onClick={openAddQuestion}
                        disabled={examDetail.questionCount >= MAX_QUESTIONS_PER_EXAM}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Thêm câu hỏi
                      </button>
                    </>
                  ) : (
                    <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs font-medium">
                      <Lock className="w-3.5 h-3.5" />
                      Đề đang được tổ chức thi (Đã khóa sửa)
                    </div>
                  )}
                </div>
              </div>

              {examDetail.questions.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500">
                  Đề thi chưa có câu hỏi. Hãy bấm "Import câu hỏi Excel" hoặc "Thêm câu hỏi".
                </div>
              ) : !showQuestions ? (
                <div className="py-10 text-center rounded-xl border border-dashed border-slate-300 bg-slate-50/70 space-y-2">
                  <p className="text-sm text-slate-600">
                    Đang ẩn danh sách <strong>{examDetail.questions.length}</strong> câu hỏi và đáp
                    án.
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowQuestions(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 text-xs font-semibold cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Xem câu hỏi
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  {examDetail.questions.map((q) => (
                    <div
                      key={q.id}
                      className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="text-sm font-semibold text-slate-900">
                          <span className="inline-block px-2 py-0.5 mr-2 rounded bg-teal-700 text-white text-xs">
                            Câu {q.orderIndex}
                          </span>
                          {q.content}
                        </div>
                        {!examDetail.isLockedByActivePlan && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              onClick={() => openEditQuestion(q)}
                              className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-teal-700 cursor-pointer"
                              title="Sửa câu hỏi"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => void handleDeleteQuestion(q.id)}
                              className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-red-600 cursor-pointer"
                              title="Xóa câu hỏi"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      {showAnswers ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {q.options.map((opt) => (
                            <div
                              key={opt.id}
                              className={`px-3 py-2 rounded-lg text-xs border ${
                                opt.isCorrect
                                  ? "bg-emerald-50 border-emerald-300 text-emerald-900 font-semibold"
                                  : "bg-white border-slate-200 text-slate-700"
                              }`}
                            >
                              <span className="font-bold mr-1.5">{opt.optionKey}.</span>
                              {opt.content}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="text-xs italic text-slate-400">
                          Đã ẩn phương án &amp; đáp án đúng.
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Modal Tạo đề thi */}
      {showCreateExam && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl">
            <h2 className="text-lg font-bold text-slate-900 mb-4">Tạo bộ đề thi mới</h2>
            <form onSubmit={handleCreateExam} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Tên đề thi *</label>
                <input
                  type="text"
                  required
                  value={examTitle}
                  onChange={(e) => setExamTitle(e.target.value)}
                  placeholder="Đề thi Kiểm soát nhiễm khuẩn cơ bản - Đợt 1"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Mô tả</label>
                <textarea
                  rows={2}
                  value={examDesc}
                  onChange={(e) => setExamDesc(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Thang điểm tối đa</label>
                <input
                  type="number"
                  step="0.5"
                  min="1"
                  max="100"
                  value={examMaxScore}
                  onChange={(e) => setExamMaxScore(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateExam(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium cursor-pointer"
                >
                  Tạo đề thi
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Thêm / Sửa câu hỏi thủ công */}
      {showQuestionModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-xl max-h-[90vh] overflow-y-auto">
            <h2 className="text-lg font-bold text-slate-900 mb-4">
              {editingQuestion ? `Sửa câu hỏi #${editingQuestion.orderIndex}` : "Thêm câu hỏi trắc nghiệm"}
            </h2>
            <form onSubmit={handleSaveQuestion} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Nội dung câu hỏi *</label>
                <textarea
                  rows={3}
                  required
                  value={qContent}
                  onChange={(e) => setQContent(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Phương án A *</label>
                  <input
                    type="text"
                    required
                    value={optA}
                    onChange={(e) => setOptA(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Phương án B *</label>
                  <input
                    type="text"
                    required
                    value={optB}
                    onChange={(e) => setOptB(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Phương án C *</label>
                  <input
                    type="text"
                    required
                    value={optC}
                    onChange={(e) => setOptC(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Phương án D *</label>
                  <input
                    type="text"
                    required
                    value={optD}
                    onChange={(e) => setOptD(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Đáp án đúng *</label>
                  <select
                    value={correctOpt}
                    onChange={(e) => setCorrectOpt(e.target.value as OptionKey)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  >
                    <option value="A">Đáp án A</option>
                    <option value="B">Đáp án B</option>
                    <option value="C">Đáp án C</option>
                    <option value="D">Đáp án D</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Giải thích (tùy chọn)</label>
                  <input
                    type="text"
                    value={qExplanation}
                    onChange={(e) => setQExplanation(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowQuestionModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium cursor-pointer"
                >
                  Lưu câu hỏi
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Import câu hỏi Excel có Preview */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[90vh] flex flex-col shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Import Câu hỏi từ Excel (tối đa 50 câu)</h2>
                <p className="text-xs text-slate-500">
                  Cột chuẩn: STT, Nội dung câu hỏi, A, B, C, D, Đáp án đúng
                </p>
              </div>
              <button
                onClick={() => setShowImportModal(false)}
                className="text-slate-400 hover:text-slate-600 text-sm font-medium cursor-pointer"
              >
                Đóng
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 flex-1">
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  onChange={(e) => void handleSelectExcel(e.target.files?.[0])}
                  className="text-sm text-slate-600 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-semibold file:bg-teal-50 file:text-teal-700 hover:file:bg-teal-100 cursor-pointer"
                />
                {importing && <span className="text-sm text-teal-700">Đang kiểm tra file câu hỏi...</span>}
              </div>

              <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={replaceExisting}
                  onChange={(e) => setReplaceExisting(e.target.checked)}
                />
                Thay thế toàn bộ câu hỏi hiện tại của đề thi bằng danh sách mới
              </label>

              {previewData && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                      <div className="flex items-center gap-1.5 text-emerald-700 text-xs font-semibold">
                        <CheckCircle2 className="w-4 h-4" /> Câu hỏi hợp lệ
                      </div>
                      <div className="text-2xl font-bold text-emerald-900 mt-1">
                        {previewData.validRows.length}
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

                  {previewData.errorRows.length > 0 && (
                    <div className="border border-red-200 rounded-xl overflow-hidden">
                      <div className="bg-red-50 px-4 py-2 text-xs font-bold text-red-800">
                        Chi tiết lỗi
                      </div>
                      <div className="max-h-40 overflow-y-auto divide-y divide-red-100 text-xs">
                        {previewData.errorRows.map((err, i) => (
                          <div key={i} className="px-4 py-2 flex justify-between gap-4">
                            <span>
                              Dòng {err.rowNumber} (STT {err.orderIndexRaw || "?"}): {err.contentPreview}
                            </span>
                            <span className="text-red-700 font-semibold">{err.reason}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {previewData.validRows.length > 0 && (
                    <div className="border border-slate-200 rounded-xl overflow-hidden">
                      <div className="bg-slate-50 px-4 py-2 text-xs font-bold text-slate-700 flex flex-wrap items-center justify-between gap-2">
                        <span>Xem trước bộ câu hỏi ({previewData.validRows.length} câu)</span>
                        <div className="flex items-center gap-2 font-semibold">
                          <button
                            type="button"
                            onClick={() => setShowImportQuestions((prev) => !prev)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            {showImportQuestions ? (
                              <>
                                <EyeOff className="w-3 h-3" /> Ẩn câu hỏi
                              </>
                            ) : (
                              <>
                                <Eye className="w-3 h-3" /> Xem câu hỏi
                              </>
                            )}
                          </button>
                          {showImportQuestions && (
                            <button
                              type="button"
                              onClick={() => setShowImportAnswers((prev) => !prev)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 cursor-pointer"
                            >
                              {showImportAnswers ? (
                                <>
                                  <EyeOff className="w-3 h-3" /> Ẩn đáp án
                                </>
                              ) : (
                                <>
                                  <Eye className="w-3 h-3" /> Xem đáp án
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                      {showImportQuestions ? (
                        <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 text-xs">
                          {previewData.validRows.map((q) => (
                            <div key={q.orderIndex} className="p-3 space-y-1">
                              <div className="font-semibold text-slate-900">
                                Câu {q.orderIndex}: {q.content}
                              </div>
                              {showImportAnswers ? (
                                <div className="text-slate-600">
                                  A: {q.optionA} | B: {q.optionB} | C: {q.optionC} | D: {q.optionD} —{" "}
                                  <span className="font-bold text-emerald-700">
                                    Đúng: {q.correctOption}
                                  </span>
                                </div>
                              ) : (
                                <div className="text-slate-400 italic">Đã ẩn đáp án.</div>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="p-4 text-center text-xs text-slate-500">
                          Đã ẩn xem trước danh sách {previewData.validRows.length} câu hỏi và đáp án.
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-200 flex justify-end gap-2">
              <button
                onClick={() => setShowImportModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium cursor-pointer"
              >
                Đóng
              </button>
              <button
                disabled={!previewData || previewData.validRows.length === 0 || importing}
                onClick={() => void handleCommitImport()}
                className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-medium cursor-pointer"
              >
                Xác nhận Import ({previewData?.validRows.length ?? 0} câu)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
