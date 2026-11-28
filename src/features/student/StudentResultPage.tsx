import { useState } from "react";
import { Award, CheckCircle2, LogOut, MinusCircle, XCircle } from "lucide-react";
import type { AttemptResultDto } from "../../shared/types";

interface StudentResultPageProps {
  result: AttemptResultDto;
  onLogout: () => void;
}

type ResultFilter = "all" | "correct" | "wrong" | "blank";

const STATUS_LABEL: Record<string, string> = {
  submitted: "Đã nộp bài chủ động",
  auto_expired: "Hết giờ – Hệ thống tự động nộp",
  forced_by_admin: "Kết thúc theo lệnh Giám thị / Quản trị",
};

export function StudentResultPage({ result, onLogout }: StudentResultPageProps) {
  const [filter, setFilter] = useState<ResultFilter>("all");
  const { student, plan, summary, details } = result;

  const filteredDetails = details.filter((d) => {
    if (filter === "correct") return d.isCorrect;
    if (filter === "wrong") return !d.isCorrect && !d.isBlank;
    if (filter === "blank") return d.isBlank;
    return true;
  });

  return (
    <div className="min-h-screen bg-slate-50 py-6 px-4">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Thẻ tổng hợp kết quả */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="bg-teal-800 text-white px-6 py-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs uppercase tracking-wider text-teal-200 font-semibold">
                Kết quả bài thi chính thức
              </div>
              <h1 className="text-xl font-bold mt-0.5">{plan.name}</h1>
              <div className="text-xs text-teal-100 mt-1">
                {STATUS_LABEL[summary.status] ?? summary.status}
              </div>
            </div>
            <button
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-600 text-xs font-semibold cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Thoát phòng thi
            </button>
          </div>

          <div className="p-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-50 rounded-xl p-4 border border-slate-200">
              <div>
                <div className="text-xs text-slate-500">Thí sinh đã nộp bài</div>
                <div className="text-lg font-bold text-slate-900">
                  {student.fullName}
                </div>
                <div className="text-sm text-slate-600 font-mono">
                  MSSV: {student.mssv} {student.className ? `• Lớp: ${student.className}` : ""}
                </div>
              </div>

              <div className="flex items-center gap-3 bg-teal-50 border border-teal-200 rounded-xl px-5 py-3">
                <Award className="w-8 h-8 text-teal-700 shrink-0" />
                <div>
                  <div className="text-xs text-teal-700 font-semibold">Điểm số đạt được</div>
                  <div className="text-3xl font-extrabold text-teal-900">
                    {summary.score.toFixed(2)}
                    <span className="text-sm font-medium text-teal-700"> / {summary.maxScore}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                <div className="text-xs text-emerald-700 font-medium">Số câu trả lời đúng</div>
                <div className="text-2xl font-bold text-emerald-900 mt-1">
                  {summary.correctCount}/{summary.totalQuestions}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-red-50 border border-red-200">
                <div className="text-xs text-red-700 font-medium">Số câu trả lời sai</div>
                <div className="text-2xl font-bold text-red-900 mt-1">{summary.wrongCount}</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-100 border border-slate-200">
                <div className="text-xs text-slate-600 font-medium">Bỏ trống</div>
                <div className="text-2xl font-bold text-slate-800 mt-1">{summary.blankCount}</div>
              </div>
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                <div className="text-xs text-amber-800 font-medium">Chuyển tab / Vi phạm</div>
                <div className="text-2xl font-bold text-amber-900 mt-1">{summary.violationCount}</div>
              </div>
            </div>
          </div>
        </div>

        {/* Chi tiết từng câu để SV và Admin xác nhận đối chiếu */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <h2 className="text-lg font-bold text-slate-900">
              Chi tiết bài làm (Xác nhận từng câu)
            </h2>
            <div className="flex flex-wrap gap-1.5 text-xs">
              {(
                [
                  ["all", `Tất cả (${details.length})`],
                  ["correct", `Đúng (${summary.correctCount})`],
                  ["wrong", `Sai (${summary.wrongCount})`],
                  ["blank", `Bỏ trống (${summary.blankCount})`],
                ] as Array<[ResultFilter, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setFilter(key)}
                  className={`px-3 py-1.5 rounded-lg font-semibold border cursor-pointer ${
                    filter === key
                      ? "bg-teal-700 text-white border-teal-700"
                      : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            {filteredDetails.map((item) => (
              <div
                key={item.questionId}
                className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="text-sm font-semibold text-slate-900">
                    <span className="inline-block px-2 py-0.5 mr-2 rounded bg-slate-800 text-white text-xs">
                      Câu {item.displayOrder}
                    </span>
                    {item.content}
                  </div>
                  {item.isCorrect ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Đúng
                    </span>
                  ) : item.isBlank ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-200 text-slate-700 shrink-0">
                      <MinusCircle className="w-3.5 h-3.5" /> Bỏ trống
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-red-100 text-red-800 shrink-0">
                      <XCircle className="w-3.5 h-3.5" /> Sai
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  {item.options.map((opt) => {
                    const isSelected = opt.optionId === item.selectedOptionId;
                    let cls = "bg-white border-slate-200 text-slate-700";
                    if (opt.isCorrect) {
                      cls = "bg-emerald-50 border-emerald-400 text-emerald-900 font-semibold";
                    } else if (isSelected && !opt.isCorrect) {
                      cls = "bg-red-50 border-red-400 text-red-900 font-semibold";
                    }

                    return (
                      <div key={opt.optionId} className={`px-3 py-2 rounded-lg border ${cls}`}>
                        <span className="font-bold mr-1.5">{opt.label}.</span>
                        {opt.content}
                        {isSelected && (
                          <span className="ml-2 text-[11px] uppercase underline">
                            (Bạn chọn)
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
