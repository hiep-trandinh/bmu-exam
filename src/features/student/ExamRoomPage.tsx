import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudOff,
  PauseCircle,
  RefreshCw,
  Send,
  WifiOff,
} from "lucide-react";
import { apiRequestWithMeta, ApiClientError } from "../../api/client";
import { computeRemainingSeconds, formatCountdown, mergeRecoveredAnswers } from "../../shared/exam-engine";
import type {
  AnswerSyncStatus,
  AttemptResultDto,
  AttemptStatus,
  ExamPlanStatus,
  StudentAttemptStartResponseDto,
  StudentSessionInfoDto,
  SyncAnswerItem,
  ViolationAlertLevel,
} from "../../shared/types";

interface ExamRoomPageProps {
  session: StudentSessionInfoDto;
  initialStartData: StudentAttemptStartResponseDto;
  initialServerTime: string;
  onSubmitted: (result: AttemptResultDto) => void;
}

interface StoredQueueState {
  maxSeq: number;
  pending: Record<string, SyncAnswerItem>;
}

function getStorageKey(attemptId: string, mssv: string): string {
  return `ksnk_exam_queue_${attemptId}_${mssv}`;
}

function readStoredQueue(key: string): StoredQueueState {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return { maxSeq: 0, pending: {} };
    const parsed = JSON.parse(raw) as Partial<StoredQueueState>;
    return {
      maxSeq: typeof parsed.maxSeq === "number" ? parsed.maxSeq : 0,
      pending: parsed.pending ?? {},
    };
  } catch {
    return { maxSeq: 0, pending: {} };
  }
}

function writeStoredQueue(key: string, state: StoredQueueState) {
  try {
    localStorage.setItem(key, JSON.stringify(state));
  } catch {
    // Bỏ qua nếu localStorage bị đầy
  }
}

export function ExamRoomPage({
  session,
  initialStartData,
  initialServerTime,
  onSubmitted,
}: ExamRoomPageProps) {
  const attemptId = initialStartData.attempt.id;
  const storageKey = getStorageKey(attemptId, session.student.mssv);
  const questions = initialStartData.questions;

  const [currentIndex, setCurrentIndex] = useState(0);
  // Khi khôi phục phiên: lấy dữ liệu chính thức từ Server làm gốc và chỉ ghi đè các câu đang chờ đồng bộ trong pending queue
  const [answers, setAnswers] = useState<Record<string, string>>(() => {
    const stored = readStoredQueue(storageKey);
    return mergeRecoveredAnswers(initialStartData.savedAnswers, Object.values(stored.pending));
  });
  const [pendingMap, setPendingMap] = useState<Record<string, SyncAnswerItem>>(() => {
    return readStoredQueue(storageKey).pending;
  });
  const [syncStatus, setSyncStatus] = useState<AnswerSyncStatus>(() =>
    Object.keys(readStoredQueue(storageKey).pending).length > 0 ? "unsynced" : "saved"
  );
  const [planStatus, setPlanStatus] = useState<ExamPlanStatus>(initialStartData.planStatus);
  const [expiresAt, setExpiresAt] = useState<string>(initialStartData.attempt.expiresAt);
  const [serverOffsetMs, setServerOffsetMs] = useState<number>(
    () => Date.now() - new Date(initialServerTime).getTime()
  );
  const [remainingSec, setRemainingSec] = useState<number>(() =>
    computeRemainingSeconds(
      initialStartData.attempt.expiresAt,
      Date.now() - new Date(initialServerTime).getTime()
    )
  );
  const [expiredWaitingSync, setExpiredWaitingSync] = useState(false);

  // Violation & Locks
  const [violationCount, setViolationCount] = useState(initialStartData.attempt.violationCount);
  const [alertLevel, setAlertLevel] = useState<ViolationAlertLevel>(() => {
    const v = initialStartData.attempt.violationCount;
    return v === 0 ? "none" : v === 1 ? "yellow" : "red";
  });
  const [showTabWarningBanner, setShowTabWarningBanner] = useState(
    initialStartData.attempt.violationCount > 0
  );
  const [duplicateTabLocked, setDuplicateTabLocked] = useState(false);
  const [sessionReplaced, setSessionReplaced] = useState(false);

  // Submit modal
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const seqRef = useRef<number>(
    Math.max(initialStartData.attempt.maxClientSeq, readStoredQueue(storageKey).maxSeq)
  );
  const pendingRef = useRef(pendingMap);
  pendingRef.current = pendingMap;
  const submittingRef = useRef(false);
  const autoSubmitRetryAtRef = useRef(0);
  const wasHiddenRef = useRef(false);
  const tabIdRef = useRef<string>(
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random()}`
  );

  const syncPendingBatch = useCallback(async () => {
    const items = Object.values(pendingRef.current);
    if (items.length === 0 || sessionReplaced || duplicateTabLocked) return;

    setSyncStatus("syncing");
    try {
      const { data, serverTime } = await apiRequestWithMeta<{
        syncedCount: number;
        serverAnswers: Record<string, string>;
      }>("/api/student/attempt/answers/sync", {
        method: "POST",
        body: JSON.stringify({ answers: items }),
      });
      setServerOffsetMs(Date.now() - new Date(serverTime).getTime());

      setPendingMap((prev) => {
        const next = { ...prev };
        for (const sent of items) {
          if (next[sent.questionId]?.clientSeq === sent.clientSeq) {
            delete next[sent.questionId];
          }
        }
        writeStoredQueue(storageKey, {
          maxSeq: seqRef.current,
          pending: next,
        });
        setSyncStatus(Object.keys(next).length > 0 ? "unsynced" : "saved");
        setAnswers(() => mergeRecoveredAnswers(data.serverAnswers, Object.values(next)));
        return next;
      });
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === "SESSION_REPLACED") {
          setSessionReplaced(true);
          return;
        }
        if (err.code === "PLAN_PAUSED") {
          setPlanStatus("paused");
          setSyncStatus("unsynced");
          return;
        }
        if (err.code === "EXAM_EXPIRED") {
          const res = await apiRequestWithMeta<AttemptResultDto>("/api/student/attempt/result").catch(
            () => null
          );
          if (res) {
            localStorage.removeItem(storageKey);
            onSubmitted(res.data);
          }
          return;
        }
      }
      setSyncStatus(navigator.onLine ? "error" : "unsynced");
    }
  }, [duplicateTabLocked, onSubmitted, sessionReplaced, storageKey]);

  const handleSubmit = useCallback(
    async (isAuto: boolean) => {
      if (submittingRef.current || sessionReplaced || duplicateTabLocked) return;
      submittingRef.current = true;
      setSubmitting(true);
      setSubmitError(null);
      if (isAuto) {
        setExpiredWaitingSync(true);
      }

      try {
        const pendingList = Object.values(pendingRef.current);
        const { data } = await apiRequestWithMeta<AttemptResultDto>("/api/student/attempt/submit", {
          method: "POST",
          body: JSON.stringify({ pendingAnswers: pendingList }),
        });
        localStorage.removeItem(storageKey);
        onSubmitted(data);
      } catch (err) {
        if (err instanceof ApiClientError && err.code === "SESSION_REPLACED") {
          setSessionReplaced(true);
          return;
        }
        if (isAuto) {
          // Chờ 3 giây trước khi thử nộp tự động lại nếu mất mạng lúc hết giờ
          autoSubmitRetryAtRef.current = Date.now() + 3000;
        }
        setSubmitError(
          err instanceof ApiClientError
            ? err.message
            : "Mất kết nối khi nộp bài. Hệ thống sẽ tự động nộp lại ngay khi có mạng."
        );
      } finally {
        submittingRef.current = false;
        setSubmitting(false);
      }
    },
    [duplicateTabLocked, onSubmitted, sessionReplaced, storageKey]
  );

  // Đồng bộ các đáp án local chưa ACK khi mới vào lại phòng thi
  useEffect(() => {
    if (Object.keys(pendingRef.current).length > 0) {
      void syncPendingBatch();
    }
  }, [syncPendingBatch]);

  // Lắng nghe sự kiện có Internet trở lại + retry định kỳ mỗi 5 giây + cảnh báo đóng tab khi còn câu chưa đồng bộ
  useEffect(() => {
    const handleOnline = () => {
      if (expiredWaitingSync) {
        autoSubmitRetryAtRef.current = 0;
        void handleSubmit(true);
      } else {
        void syncPendingBatch();
      }
    };
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (Object.keys(pendingRef.current).length > 0) {
        e.preventDefault();
      }
    };
    const handlePageHide = () => {
      const items = Object.values(pendingRef.current);
      if (items.length > 0 && navigator.onLine) {
        void fetch("/api/student/attempt/answers/sync", {
          method: "POST",
          credentials: "include",
          keepalive: true,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ answers: items }),
        }).catch(() => undefined);
      }
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("beforeunload", handleBeforeUnload);
    window.addEventListener("pagehide", handlePageHide);

    const interval = window.setInterval(() => {
      if (Object.keys(pendingRef.current).length > 0 && navigator.onLine) {
        void syncPendingBatch();
      }
    }, 5000);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      window.removeEventListener("pagehide", handlePageHide);
      window.clearInterval(interval);
    };
  }, [expiredWaitingSync, handleSubmit, syncPendingBatch]);

  // Đồng hồ đếm ngược chuẩn Server + tự động nộp bài khi hết giờ
  useEffect(() => {
    if (planStatus === "paused" || sessionReplaced || duplicateTabLocked) return;
    const timer = window.setInterval(() => {
      const rem = computeRemainingSeconds(expiresAt, serverOffsetMs);
      setRemainingSec(rem);
      if (rem <= 0 && !submittingRef.current && Date.now() >= autoSubmitRetryAtRef.current) {
        void handleSubmit(true);
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [duplicateTabLocked, expiresAt, handleSubmit, planStatus, serverOffsetMs, sessionReplaced]);

  // Heartbeat mỗi 15 giây (hoặc 5 giây khi đang tạm dừng) để nhận gia hạn cá nhân / tạm dừng / kết thúc kỳ thi từ Giám thị
  useEffect(() => {
    if (sessionReplaced || duplicateTabLocked) return;
    const intervalMs = planStatus === "paused" ? 5000 : 15000;
    const poller = window.setInterval(async () => {
      if (!navigator.onLine) return;
      try {
        const { data, serverTime } = await apiRequestWithMeta<{
          planStatus: ExamPlanStatus;
          attemptStatus: AttemptStatus;
          expiresAt: string;
          violationCount: number;
          result?: AttemptResultDto;
        }>("/api/student/attempt/heartbeat");
        setServerOffsetMs(Date.now() - new Date(serverTime).getTime());
        setExpiresAt(data.expiresAt);
        setPlanStatus(data.planStatus);
        if (data.result) {
          localStorage.removeItem(storageKey);
          onSubmitted(data.result);
        }
      } catch (err) {
        if (err instanceof ApiClientError && err.code === "SESSION_REPLACED") {
          setSessionReplaced(true);
        }
      }
    }, intervalMs);
    return () => window.clearInterval(poller);
  }, [duplicateTabLocked, onSubmitted, planStatus, sessionReplaced, storageKey]);

  // Chống mở 2 tab song song trên cùng trình duyệt bằng BroadcastChannel
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(`ksnk_exam_${attemptId}`);
    const myTabId = tabIdRef.current;

    channel.postMessage({ type: "TAB_OPENED", tabId: myTabId });
    channel.onmessage = (event: MessageEvent<{ type?: string; tabId?: string }>) => {
      if (!event.data || event.data.tabId === myTabId) return;
      if (event.data.type === "TAB_OPENED") {
        channel.postMessage({ type: "TAB_ALREADY_ACTIVE", tabId: myTabId });
      } else if (event.data.type === "TAB_ALREADY_ACTIVE") {
        setDuplicateTabLocked(true);
        void apiRequestWithMeta("/api/student/attempt/violations", {
          method: "POST",
          body: JSON.stringify({ eventType: "duplicate_tab", occurredAt: new Date().toISOString() }),
        }).catch(() => undefined);
      }
    };

    return () => channel.close();
  }, [attemptId]);

  // Giám sát chuyển tab tức thì (chỉ dùng visibilitychange, không ngưỡng thời gian)
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (planStatus !== "in_progress" || sessionReplaced || duplicateTabLocked || expiredWaitingSync) {
        return;
      }
      if (document.visibilityState === "hidden") {
        if (wasHiddenRef.current) return;
        wasHiddenRef.current = true;
        setShowTabWarningBanner(true);

        void apiRequestWithMeta<{ violationCount: number; alertLevel: ViolationAlertLevel }>(
          "/api/student/attempt/violations",
          {
            method: "POST",
            body: JSON.stringify({
              eventType: "tab_switch",
              occurredAt: new Date().toISOString(),
            }),
          }
        )
          .then(({ data }) => {
            setViolationCount(data.violationCount);
            setAlertLevel(data.alertLevel);
          })
          .catch(() => undefined);
      } else if (document.visibilityState === "visible") {
        wasHiddenRef.current = false;
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, [duplicateTabLocked, expiredWaitingSync, planStatus, sessionReplaced]);

  async function handleSelectOption(questionId: string, optionId: string) {
    if (
      planStatus !== "in_progress" ||
      sessionReplaced ||
      duplicateTabLocked ||
      submitting ||
      expiredWaitingSync
    ) {
      return;
    }

    const nextSeq = seqRef.current + 1;
    seqRef.current = nextSeq;
    const nowIso = new Date().toISOString();

    const item: SyncAnswerItem = {
      questionId,
      selectedOptionId: optionId,
      clientSeq: nextSeq,
      clientUpdatedAt: nowIso,
    };

    const nextAnswers = { ...answers, [questionId]: optionId };
    const nextPending = { ...pendingRef.current, [questionId]: item };

    setAnswers(nextAnswers);
    setPendingMap(nextPending);
    writeStoredQueue(storageKey, {
      maxSeq: nextSeq,
      pending: nextPending,
    });
    setSyncStatus("syncing");

    try {
      const { serverTime } = await apiRequestWithMeta("/api/student/attempt/answers", {
        method: "POST",
        body: JSON.stringify(item),
      });
      setServerOffsetMs(Date.now() - new Date(serverTime).getTime());

      setPendingMap((prev) => {
        const updated = { ...prev };
        if (updated[questionId]?.clientSeq === nextSeq) {
          delete updated[questionId];
        }
        writeStoredQueue(storageKey, {
          maxSeq: seqRef.current,
          pending: updated,
        });
        setSyncStatus(Object.keys(updated).length > 0 ? "unsynced" : "saved");
        return updated;
      });
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === "SESSION_REPLACED") {
          setSessionReplaced(true);
          return;
        }
        if (err.code === "PLAN_PAUSED") {
          setPlanStatus("paused");
          setSyncStatus("unsynced");
          return;
        }
        if (err.code === "EXAM_EXPIRED") {
          void handleSubmit(true);
          return;
        }
      }
      setSyncStatus(navigator.onLine ? "error" : "unsynced");
    }
  }

  const currentQuestion = questions[currentIndex];
  const answeredCount = Object.keys(answers).length;
  const unansweredCount = Math.max(0, questions.length - answeredCount);
  const pendingCount = Object.keys(pendingMap).length;

  return (
    <div
      className={`min-h-screen bg-slate-50 flex flex-col ${
        showTabWarningBanner ? "ring-4 ring-inset ring-red-600" : ""
      }`}
    >
      {/* Thanh Header cố định */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="font-bold text-slate-900 text-sm sm:text-base truncate">
              {session.student.fullName} —{" "}
              <span className="font-mono text-teal-700">{session.student.mssv}</span>
            </div>
            <div className="text-xs text-slate-500 truncate">{session.plan.name}</div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {syncStatus === "saved" && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                <CheckCircle2 className="w-3.5 h-3.5" /> Đã lưu
              </span>
            )}
            {syncStatus === "syncing" && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-sky-50 text-sky-700 border border-sky-200">
                <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Đang đồng bộ
              </span>
            )}
            {(syncStatus === "unsynced" || syncStatus === "error") && (
              <button
                onClick={() => void syncPendingBatch()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-300 hover:bg-amber-100 cursor-pointer"
              >
                {syncStatus === "unsynced" ? (
                  <WifiOff className="w-3.5 h-3.5" />
                ) : (
                  <CloudOff className="w-3.5 h-3.5 text-red-600" />
                )}
                {syncStatus === "unsynced" ? "Chưa đồng bộ" : "Lỗi lưu"} ({pendingCount}) • Đồng bộ ngay
              </button>
            )}

            <div
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl font-mono font-bold text-base border ${
                remainingSec <= 60
                  ? "bg-red-50 text-red-700 border-red-300 animate-pulse"
                  : remainingSec <= 300
                    ? "bg-amber-50 text-amber-800 border-amber-300"
                    : "bg-slate-900 text-white border-slate-900"
              }`}
            >
              <Clock className="w-4 h-4" />
              {formatCountdown(remainingSec)}
            </div>

            <button
              onClick={() => setShowSubmitModal(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold cursor-pointer"
            >
              <Send className="w-4 h-4" />
              Nộp bài
            </button>
          </div>
        </div>

        {showTabWarningBanner && (
          <div
            className={`px-4 py-2.5 text-xs sm:text-sm font-semibold flex items-center justify-between gap-3 ${
              alertLevel === "red"
                ? "bg-red-600 text-white"
                : "bg-amber-400 text-slate-950"
            }`}
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                CẢNH BÁO CHUYỂN TAB (Lần {violationCount}): Vui lòng không rời khỏi màn hình làm bài.{" "}
                {violationCount >= 2 && "Hệ thống đã báo đỏ về Giám thị để lập biên bản!"}
              </span>
            </div>
            <button
              onClick={() => setShowTabWarningBanner(false)}
              className="underline text-xs shrink-0 cursor-pointer"
            >
              Đã hiểu
            </button>
          </div>
        )}
      </header>

      {/* Nội dung chính */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section
          className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 shadow-sm p-5 sm:p-7 space-y-6 select-none"
          style={{ WebkitUserSelect: "none", WebkitTouchCallout: "none" }}
          onCopy={(e) => e.preventDefault()}
          onCut={(e) => e.preventDefault()}
          onContextMenu={(e) => e.preventDefault()}
        >
          {currentQuestion ? (
            <>
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <span className="px-3 py-1 rounded-lg bg-teal-50 text-teal-800 border border-teal-200 text-xs font-bold">
                  Câu {currentQuestion.displayOrder} / {questions.length}
                </span>
                <span className="text-xs text-slate-500">
                  Đã trả lời: <strong>{answeredCount}</strong>/{questions.length}
                </span>
              </div>

              <div className="text-base sm:text-lg font-semibold text-slate-900 leading-relaxed">
                {currentQuestion.content}
              </div>

              <div className="space-y-3">
                {currentQuestion.options.map((opt) => {
                  const selected = answers[currentQuestion.questionId] === opt.optionId;
                  return (
                    <button
                      key={opt.optionId}
                      type="button"
                      onClick={() =>
                        void handleSelectOption(currentQuestion.questionId, opt.optionId)
                      }
                      className={`w-full text-left p-4 rounded-xl border-2 transition flex items-start gap-3.5 cursor-pointer ${
                        selected
                          ? "border-teal-600 bg-teal-50/80 text-teal-950 shadow-sm"
                          : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 text-slate-800"
                      }`}
                    >
                      <span
                        className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 ${
                          selected
                            ? "bg-teal-700 text-white"
                            : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {opt.label}
                      </span>
                      <span className="text-sm sm:text-base leading-relaxed pt-0.5">
                        {opt.content}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={currentIndex === 0}
                  onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                  Câu trước
                </button>
                <button
                  type="button"
                  disabled={currentIndex >= questions.length - 1}
                  onClick={() => setCurrentIndex((i) => Math.min(questions.length - 1, i + 1))}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold disabled:opacity-40 cursor-pointer"
                >
                  Câu tiếp
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </>
          ) : (
            <div className="py-12 text-center text-slate-500">Không có câu hỏi nào.</div>
          )}
        </section>

        <aside className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Danh sách câu hỏi</h2>
            <span className="text-xs text-slate-500">
              {answeredCount}/{questions.length} đã làm
            </span>
          </div>

          <div className="grid grid-cols-5 sm:grid-cols-10 lg:grid-cols-5 gap-2">
            {questions.map((q, idx) => {
              const isAnswered = Boolean(answers[q.questionId]);
              const isCurrent = idx === currentIndex;
              return (
                <button
                  key={q.questionId}
                  type="button"
                  onClick={() => setCurrentIndex(idx)}
                  className={`h-10 rounded-lg text-xs font-bold border transition cursor-pointer ${
                    isAnswered
                      ? "bg-teal-600 text-white border-teal-700 hover:bg-teal-700"
                      : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                  } ${isCurrent ? "ring-2 ring-slate-900 ring-offset-1" : ""}`}
                >
                  {q.displayOrder}
                </button>
              );
            })}
          </div>

          <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-3 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3.5 h-3.5 rounded bg-teal-600 inline-block" /> Đã trả lời
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3.5 h-3.5 rounded border border-slate-300 bg-white inline-block" /> Chưa làm
            </span>
          </div>
        </aside>
      </main>

      {/* Modal xác nhận nộp bài */}
      {showSubmitModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <h3 className="text-lg font-bold text-slate-900">Xác nhận nộp bài thi</h3>
            <div className="text-sm text-slate-600 space-y-2">
              <p>
                Bạn đã hoàn thành <strong>{answeredCount}/{questions.length}</strong> câu hỏi.
              </p>
              {unansweredCount > 0 && (
                <p className="text-amber-700 font-medium">
                  Còn <strong>{unansweredCount}</strong> câu chưa chọn đáp án.
                </p>
              )}
              {pendingCount > 0 && (
                <p className="text-red-700 font-medium">
                  Lưu ý: Có {pendingCount} câu chưa đồng bộ, hệ thống sẽ tự động đẩy lên cùng lúc nộp bài.
                </p>
              )}
              {submitError && (
                <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                  {submitError}
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setShowSubmitModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium cursor-pointer"
              >
                Làm tiếp
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSubmit(false)}
                className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
              >
                {submitting ? "Đang chấm điểm..." : "Xác nhận nộp bài"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Overlay Hết giờ đang chờ nộp bài (nếu mất mạng đúng lúc hết giờ) */}
      {expiredWaitingSync && (
        <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-7 text-center space-y-4 shadow-2xl">
            <Clock className="w-12 h-12 text-teal-700 mx-auto animate-pulse" />
            <h2 className="text-xl font-bold text-slate-900">Đã hết thời gian làm bài</h2>
            <p className="text-sm text-slate-600">
              {submitError ?? "Hệ thống đang hoàn tất đồng bộ và chấm điểm bài thi của bạn..."}
            </p>
            {submitError && (
              <button
                type="button"
                onClick={() => {
                  autoSubmitRetryAtRef.current = 0;
                  void handleSubmit(true);
                }}
                className="px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold cursor-pointer"
              >
                Thử nộp lại ngay
              </button>
            )}
          </div>
        </div>
      )}

      {/* Overlay Tạm dừng kỳ thi */}
      {planStatus === "paused" && !expiredWaitingSync && (
        <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-7 text-center space-y-3 shadow-2xl">
            <PauseCircle className="w-12 h-12 text-amber-500 mx-auto" />
            <h2 className="text-xl font-bold text-slate-900">Kỳ thi đang tạm dừng</h2>
            <p className="text-sm text-slate-600">
              Giám thị đang tạm dừng kỳ thi để xử lý sự cố. Đồng hồ làm bài đã được đóng băng và thời gian sẽ được cộng bù khi tiếp tục.
            </p>
            <div className="text-xs text-slate-400">Đang tự động kiểm tra trạng thái mỗi 5 giây...</div>
          </div>
        </div>
      )}

      {/* Overlay Khóa 2 tab song song / Phiên bị thay thế */}
      {(duplicateTabLocked || sessionReplaced) && (
        <div className="fixed inset-0 z-50 bg-red-950/90 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-7 text-center space-y-4 shadow-2xl">
            <AlertOctagon className="w-12 h-12 text-red-600 mx-auto" />
            <h2 className="text-xl font-bold text-slate-900">
              {duplicateTabLocked
                ? "Phát hiện mở 2 tab thi song song"
                : "Phiên thi đã được đăng nhập ở nơi khác"}
            </h2>
            <p className="text-sm text-slate-600">
              {duplicateTabLocked
                ? "Hệ thống không cho phép mở đồng thời 2 màn hình thi trên cùng thiết bị. Vui lòng đóng tab này và quay lại tab thi ban đầu."
                : "Tài khoản của bạn đã đăng nhập trên thiết bị hoặc trình duyệt khác. Vui lòng kiểm tra lại hoặc liên hệ giám thị."}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
