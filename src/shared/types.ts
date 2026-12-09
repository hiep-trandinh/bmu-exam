export type UserRole = "admin" | "proctor" | "student";
export type ExamStatus = "draft" | "active" | "archived";
export type ExamPlanStatus =
  | "draft"
  | "ready"
  | "scheduled"
  | "in_progress"
  | "paused"
  | "completed"
  | "archived";

export type AttemptStatus =
  | "in_progress"
  | "submitted"
  | "auto_expired"
  | "forced_by_admin";

export type ViolationEventType = "tab_switch" | "duplicate_tab" | "copy_attempt";
export type ViolationAlertLevel = "none" | "yellow" | "red";
export type AnswerSyncStatus = "saved" | "syncing" | "unsynced" | "error";

export type OptionKey = "A" | "B" | "C" | "D";

export interface ApiSuccess<T> {
  ok: true;
  data: T;
  serverTime: string;
}

export interface ApiError {
  ok: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export type ApiResponse<T> = ApiSuccess<T> | ApiError;

export interface AdminUserDto {
  id: string;
  username: string | null;
  fullName: string;
  role: "admin" | "proctor";
}

export interface AdminAccountDto {
  id: string;
  username: string;
  fullName: string;
  email: string | null;
  role: "admin" | "proctor";
  isActive: boolean;
  createdAt: string;
}

export interface StudentDto {
  id: string;
  mssv: string;
  fullName: string;
  className: string | null;
  email: string | null;
  isActive: boolean;
  hasPassword?: boolean;
  createdAt: string;
}

export interface StudentImportRow {
  rowNumber: number;
  mssv: string;
  fullName: string;
  className: string | null;
  email: string | null;
  password?: string | null;
}

export interface StudentImportErrorRow {
  rowNumber: number;
  mssv: string;
  fullName: string;
  reason: string;
}

export interface StudentImportPreviewResult {
  validRows: StudentImportRow[];
  existingInDbRows: StudentImportRow[];
  duplicateInFileRows: StudentImportErrorRow[];
  errorRows: StudentImportErrorRow[];
}

export interface QuestionOptionDto {
  id: string;
  optionKey: OptionKey;
  content: string;
  isCorrect: boolean;
}

export interface QuestionDto {
  id: string;
  orderIndex: number;
  content: string;
  explanation: string | null;
  options: QuestionOptionDto[];
}

export interface ExamSummaryDto {
  id: string;
  title: string;
  description: string | null;
  totalQuestions: number;
  questionCount: number;
  maxScore: string;
  version: number;
  status: ExamStatus;
  createdAt: string;
  isLockedByActivePlan: boolean;
}

export interface ExamDetailDto extends ExamSummaryDto {
  questions: QuestionDto[];
}

export interface QuestionImportRow {
  rowNumber: number;
  orderIndex: number;
  content: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctOption: OptionKey;
  explanation: string | null;
}

export interface QuestionImportErrorRow {
  rowNumber: number;
  orderIndexRaw: string;
  contentPreview: string;
  reason: string;
}

export interface QuestionImportPreviewResult {
  validRows: QuestionImportRow[];
  errorRows: QuestionImportErrorRow[];
}

export interface ExamPlanDto {
  id: string;
  planCode: string;
  name: string;
  isTest: boolean;
  examId: string;
  examTitle: string;
  examQuestionCount: number;
  roomName: string;
  durationMinutes: number;
  scheduledStartAt: string | null;
  scheduledEndAt: string | null;
  actualStartAt: string | null;
  pausedAt: string | null;
  pausedTotalSeconds: number;
  completedAt: string | null;
  status: ExamPlanStatus;
  studentCount: number;
  startedCount: number;
  submittedCount: number;
  createdAt: string;
}

// --- Student Exam DTOs (Giai đoạn 4) ---

export interface PublicPlanInfoDto {
  planCode: string;
  name: string;
  roomName: string;
  durationMinutes: number;
  totalQuestions: number;
  status: ExamPlanStatus;
  scheduledStartAt: string | null;
  scheduledEndAt: string | null;
  canLoginNow: boolean;
  statusNotice: string;
}

export interface StudentSessionInfoDto {
  student: {
    id: string;
    mssv: string;
    fullName: string;
    className: string | null;
  };
  plan: {
    id: string;
    planCode: string;
    name: string;
    roomName: string;
    durationMinutes: number;
    totalQuestions: number;
    status: ExamPlanStatus;
    scheduledStartAt?: string | null;
    scheduledEndAt?: string | null;
  };
  attemptState: "not_started" | "in_progress" | "completed";
}

export interface StudentExamOptionDto {
  optionId: string;
  label: OptionKey;
  content: string;
}

export interface StudentExamQuestionDto {
  questionId: string;
  displayOrder: number;
  content: string;
  options: StudentExamOptionDto[];
}

export interface StudentAttemptStartResponseDto {
  alreadySubmitted: boolean;
  attempt: {
    id: string;
    status: AttemptStatus;
    startedAt: string;
    expiresAt: string;
    violationCount: number;
    maxClientSeq: number;
  };
  planStatus: ExamPlanStatus;
  questions: StudentExamQuestionDto[];
  savedAnswers: Record<string, string>;
  result?: AttemptResultDto;
}

export interface SyncAnswerItem {
  questionId: string;
  selectedOptionId: string;
  clientSeq: number;
  clientUpdatedAt: string;
}

export interface AttemptResultOptionDetailDto {
  optionId: string;
  label: OptionKey;
  content: string;
  isCorrect: boolean;
}

export interface AttemptResultQuestionDetailDto {
  questionId: string;
  displayOrder: number;
  content: string;
  selectedOptionId: string | null;
  correctOptionId: string | null;
  isCorrect: boolean;
  isBlank: boolean;
  options: AttemptResultOptionDetailDto[];
}

export interface AttemptResultDto {
  student: {
    mssv: string;
    fullName: string;
    className: string | null;
  };
  plan: {
    planCode: string;
    name: string;
    roomName: string;
  };
  summary: {
    attemptId: string;
    status: AttemptStatus;
    score: number;
    maxScore: number;
    correctCount: number;
    wrongCount: number;
    blankCount: number;
    totalQuestions: number;
    violationCount: number;
    startedAt: string;
    submittedAt: string | null;
  };
  details: AttemptResultQuestionDetailDto[];
}

// --- Admin Monitor, Results & Test Cleanup DTOs (Giai đoạn 5) ---

export interface MonitorStudentRowDto {
  studentId: string;
  mssv: string;
  fullName: string;
  className: string | null;
  addedDuringExam: boolean;
  hasOverridePassword: boolean;
  attemptId: string | null;
  attemptStatus: AttemptStatus | null;
  startedAt: string | null;
  expiresAt: string | null;
  extraMinutes: number;
  submittedAt: string | null;
  answeredCount: number;
  score: number | null;
  correctCount: number | null;
  violationCount: number;
  lastSyncAt: string | null;
  isSyncDelayed: boolean;
}

export interface MonitorDashboardDto {
  plan: {
    id: string;
    planCode: string;
    name: string;
    roomName: string;
    status: ExamPlanStatus;
    durationMinutes: number;
    actualStartAt: string | null;
    totalQuestions: number;
  };
  kpis: {
    totalStudents: number;
    notStarted: number;
    inProgress: number;
    submitted: number;
    syncDelayedCount: number;
    violatedCount: number;
    redAlertCount: number;
    submissionRatePercent: number;
  };
  timeline: Array<{
    label: string;
    startedCumulative: number;
    submittedCumulative: number;
  }>;
  students: MonitorStudentRowDto[];
}

export interface MonitorViolationRowDto {
  id: string;
  attemptId: string;
  studentId: string;
  mssv: string;
  fullName: string;
  className: string | null;
  eventType: ViolationEventType;
  violationNumber: number;
  occurredAt: string;
  proctorNote: string | null;
  proctorAcknowledgedAt: string | null;
  proctorAcknowledgedByName: string | null;
}

export interface AuditLogRowDto {
  id: string;
  actorId: string;
  actorName: string;
  actorUsername: string | null;
  actorRole: UserRole;
  action: string;
  targetType: string;
  targetId: string | null;
  reason: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface AdminResultRowDto {
  attemptId: string | null;
  studentId: string;
  mssv: string;
  fullName: string;
  className: string | null;
  status: AttemptStatus | "not_started";
  correctCount: number;
  wrongCount: number;
  blankCount: number;
  totalQuestions: number;
  score: number;
  violationCount: number;
  submittedAt: string | null;
}

export interface TestCleanupPlanDto {
  id: string;
  planCode: string;
  name: string;
  roomName: string;
  status: ExamPlanStatus;
  attemptCount: number;
  createdAt: string;
}

export const PLAN_STATUS_LABELS: Record<ExamPlanStatus, string> = {
  draft: "Đang cấu hình",
  ready: "Sẵn sàng",
  scheduled: "Đã lên lịch",
  in_progress: "Đang tổ chức thi",
  paused: "Đang tạm dừng",
  completed: "Đã kết thúc",
  archived: "Đã lưu trữ",
};

export const ALLOWED_PLAN_TRANSITIONS: Record<ExamPlanStatus, ExamPlanStatus[]> = {
  draft: ["ready"],
  ready: ["draft", "scheduled", "in_progress"],
  scheduled: ["ready", "in_progress"],
  in_progress: ["paused", "completed"],
  paused: ["in_progress", "completed"],
  completed: ["archived"],
  archived: [],
};
