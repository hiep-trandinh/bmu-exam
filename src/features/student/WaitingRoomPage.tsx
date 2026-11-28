import { AlertTriangle, Clock, FileQuestion, LogOut, Play } from "lucide-react";
import type { StudentSessionInfoDto } from "../../shared/types";

interface WaitingRoomPageProps {
  session: StudentSessionInfoDto;
  starting: boolean;
  error: string | null;
  onStartExam: () => void;
  onLogout: () => void;
}

export function WaitingRoomPage({
  session,
  starting,
  error,
  onStartExam,
  onLogout,
}: WaitingRoomPageProps) {
  const isResuming = session.attemptState === "in_progress";

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-2xl bg-white rounded-2xl shadow-lg border border-slate-200 overflow-hidden">
        <div className="bg-teal-800 text-white px-6 py-5 flex items-center justify-between gap-4">
          <div>
            <div className="text-xs uppercase tracking-wider text-teal-200 font-semibold">
              Xác nhận thông tin dự thi
            </div>
            <h1 className="text-xl font-bold mt-0.5">{session.plan.name}</h1>
          </div>
          <button
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-600 text-xs font-medium cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Đổi tài khoản
          </button>
        </div>

        <div className="p-6 space-y-6">
          {error && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 rounded-xl p-4 border border-slate-200 text-sm">
            <div>
              <div className="text-slate-500 text-xs">Họ và tên thí sinh</div>
              <div className="font-bold text-slate-900 mt-0.5">{session.student.fullName}</div>
            </div>
            <div>
              <div className="text-slate-500 text-xs">Mã số sinh viên (MSSV)</div>
              <div className="font-mono font-bold text-slate-900 mt-0.5">{session.student.mssv}</div>
            </div>
            <div>
              <div className="text-slate-500 text-xs">Lớp / Phòng thi</div>
              <div className="font-semibold text-slate-800 mt-0.5">
                {session.student.className || "—"} • {session.plan.roomName}
              </div>
            </div>
            <div>
              <div className="text-slate-500 text-xs">Mã kế hoạch</div>
              <div className="font-mono font-semibold text-slate-800 mt-0.5">
                {session.plan.planCode}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="flex items-center gap-3 p-4 rounded-xl border border-slate-200">
              <FileQuestion className="w-6 h-6 text-teal-700 shrink-0" />
              <div>
                <div className="text-xs text-slate-500">Số lượng câu hỏi</div>
                <div className="font-bold text-slate-900">{session.plan.totalQuestions} câu trắc nghiệm</div>
              </div>
            </div>
            <div className="flex items-center gap-3 p-4 rounded-xl border border-slate-200">
              <Clock className="w-6 h-6 text-teal-700 shrink-0" />
              <div>
                <div className="text-xs text-slate-500">Thời gian làm bài</div>
                <div className="font-bold text-slate-900">{session.plan.durationMinutes} phút</div>
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 space-y-2 text-sm text-amber-900">
            <div className="font-bold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              Quy định phòng thi trực tuyến
            </div>
            <ul className="list-disc pl-5 space-y-1 text-xs leading-relaxed">
              <li>
                Không chuyển sang tab khác hoặc mở đồng thời 2 tab thi. Hệ thống sẽ ghi nhận cảnh báo ngay khi rời màn hình thi (lần 2 sẽ báo đỏ về giám thị lập biên bản).
              </li>
              <li>
                Đáp án được tự động lưu khi bạn chọn. Có thể thay đổi đáp án bất kỳ lúc nào trước khi nộp bài.
              </li>
              <li>
                Nếu mất Internet, đáp án tạm lưu trên thiết bị và tự động đồng bộ khi có mạng trở lại. Hết giờ hệ thống tự động nộp bài.
              </li>
            </ul>
          </div>

          <button
            onClick={onStartExam}
            disabled={starting}
            className="w-full py-3.5 px-6 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white font-bold text-base flex items-center justify-center gap-2 transition cursor-pointer"
          >
            <Play className="w-5 h-5" />
            {starting
              ? "Đang chuẩn bị đề thi..."
              : isResuming
                ? "Tiếp tục làm bài thi"
                : "Bắt đầu làm bài"}
          </button>
        </div>
      </div>
    </div>
  );
}
