import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { apiRequest, apiRequestWithMeta, ApiClientError } from "../../api/client";
import type {
  AttemptResultDto,
  StudentAttemptStartResponseDto,
  StudentSessionInfoDto,
} from "../../shared/types";
import { ExamRoomPage } from "./ExamRoomPage";
import { StudentLoginPage } from "./StudentLoginPage";
import { StudentResultPage } from "./StudentResultPage";
import { WaitingRoomPage } from "./WaitingRoomPage";

export function StudentPortal() {
  const [searchParams] = useSearchParams();
  const initialPlanCode = searchParams.get("plan") ?? "";

  const [checkingAuth, setCheckingAuth] = useState(true);
  const [session, setSession] = useState<StudentSessionInfoDto | null>(null);
  const [startState, setStartState] = useState<{
    data: StudentAttemptStartResponseDto;
    serverTime: string;
  } | null>(null);
  const [result, setResult] = useState<AttemptResultDto | null>(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  const handleStartOrResume = useCallback(async () => {
    setStarting(true);
    setStartError(null);
    try {
      const res = await apiRequestWithMeta<StudentAttemptStartResponseDto>(
        "/api/student/attempt/start",
        { method: "POST" }
      );
      if (res.data.alreadySubmitted && res.data.result) {
        setResult(res.data.result);
        setStartState(null);
      } else {
        setStartState(res);
      }
    } catch (err) {
      setStartError(
        err instanceof ApiClientError ? err.message : "Không thể tải đề thi. Vui lòng thử lại."
      );
    } finally {
      setStarting(false);
    }
  }, []);

  useEffect(() => {
    apiRequest<StudentSessionInfoDto>("/api/auth/student-me")
      .then(async (sess) => {
        if (
          initialPlanCode.trim() &&
          sess.plan.planCode.toLowerCase() !== initialPlanCode.trim().toLowerCase()
        ) {
          await apiRequest("/api/auth/logout", {
            method: "POST",
            body: JSON.stringify({ scope: "student" }),
          }).catch(() => undefined);
          setSession(null);
          return;
        }
        setSession(sess);
        if (sess.attemptState === "completed") {
          const res = await apiRequest<AttemptResultDto>("/api/student/attempt/result");
          setResult(res);
        } else if (sess.attemptState === "in_progress") {
          await handleStartOrResume();
        }
      })
      .catch(() => {
        setSession(null);
      })
      .finally(() => setCheckingAuth(false));
  }, [handleStartOrResume, initialPlanCode]);

  async function handleLoginSuccess(loggedInSession: StudentSessionInfoDto) {
    setSession(loggedInSession);
    setResult(null);
    setStartState(null);
    setStartError(null);

    if (loggedInSession.attemptState === "completed") {
      const res = await apiRequest<AttemptResultDto>("/api/student/attempt/result");
      setResult(res);
    } else if (loggedInSession.attemptState === "in_progress") {
      await handleStartOrResume();
    }
  }

  async function handleLogout() {
    await apiRequest("/api/auth/logout", {
      method: "POST",
      body: JSON.stringify({ scope: "student" }),
    }).catch(() => undefined);
    setSession(null);
    setStartState(null);
    setResult(null);
    setStartError(null);
  }

  if (checkingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">
        Đang kiểm tra thông tin phòng thi...
      </div>
    );
  }

  if (!session) {
    return (
      <StudentLoginPage
        initialPlanCode={initialPlanCode}
        onSuccess={(s) => void handleLoginSuccess(s)}
      />
    );
  }

  if (result) {
    return <StudentResultPage result={result} onLogout={() => void handleLogout()} />;
  }

  if (startState) {
    return (
      <ExamRoomPage
        session={session}
        initialStartData={startState.data}
        initialServerTime={startState.serverTime}
        onSubmitted={(res) => {
          setResult(res);
          setStartState(null);
        }}
      />
    );
  }

  return (
    <WaitingRoomPage
      session={session}
      starting={starting}
      error={startError}
      onStartExam={() => void handleStartOrResume()}
      onLogout={() => void handleLogout()}
    />
  );
}
