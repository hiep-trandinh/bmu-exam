import {
  pgTable,
  pgEnum,
  uuid,
  varchar,
  text,
  boolean,
  integer,
  numeric,
  bigint,
  char,
  jsonb,
  timestamp,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const userRoleEnum = pgEnum("user_role", ["admin", "proctor", "student"]);
export const examStatusEnum = pgEnum("exam_status", ["draft", "active", "archived"]);
export const examPlanStatusEnum = pgEnum("exam_plan_status", [
  "draft",
  "ready",
  "scheduled",
  "in_progress",
  "paused",
  "completed",
  "archived",
]);
export const attemptStatusEnum = pgEnum("attempt_status", [
  "in_progress",
  "submitted",
  "auto_expired",
  "forced_by_admin",
]);
export const violationEventTypeEnum = pgEnum("violation_event_type", [
  "tab_switch",
  "duplicate_tab",
  "copy_attempt",
]);

export interface SnapshotOption {
  id: string;
  optionKey: "A" | "B" | "C" | "D";
  content: string;
  isCorrect: boolean;
}

export interface SnapshotQuestion {
  id: string;
  orderIndex: number;
  content: string;
  explanation?: string | null;
  options: SnapshotOption[];
}

export interface ExamSnapshot {
  examId: string;
  title: string;
  version: number;
  totalQuestions: number;
  maxScore: number;
  questions: SnapshotQuestion[];
}

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    mssv: varchar("mssv", { length: 50 }),
    username: varchar("username", { length: 100 }),
    fullName: varchar("full_name", { length: 200 }).notNull(),
    className: varchar("class_name", { length: 100 }),
    email: varchar("email", { length: 255 }),
    role: userRoleEnum("role").notNull().default("student"),
    passwordHash: text("password_hash"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("uq_users_mssv_active")
      .on(table.mssv)
      .where(sql`${table.mssv} IS NOT NULL AND ${table.deletedAt} IS NULL`),
    uniqueIndex("uq_users_username_active")
      .on(table.username)
      .where(sql`${table.username} IS NOT NULL AND ${table.deletedAt} IS NULL`),
    index("idx_users_role_name")
      .on(table.role, table.fullName)
      .where(sql`${table.deletedAt} IS NULL`),
  ]
);

export const exams = pgTable("exams", {
  id: uuid("id").defaultRandom().primaryKey(),
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description"),
  totalQuestions: integer("total_questions").notNull().default(50),
  maxScore: numeric("max_score", { precision: 5, scale: 2 }).notNull().default("10.00"),
  version: integer("version").notNull().default(1),
  status: examStatusEnum("status").notNull().default("draft"),
  createdBy: uuid("created_by")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

export const questions = pgTable(
  "questions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    examId: uuid("exam_id")
      .notNull()
      .references(() => exams.id),
    orderIndex: integer("order_index").notNull(),
    content: text("content").notNull(),
    explanation: text("explanation"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("uq_questions_exam_order_active")
      .on(table.examId, table.orderIndex)
      .where(sql`${table.deletedAt} IS NULL`),
  ]
);

export const questionOptions = pgTable(
  "question_options",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    questionId: uuid("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    optionKey: char("option_key", { length: 1 }).notNull(),
    content: text("content").notNull(),
    isCorrect: boolean("is_correct").notNull().default(false),
  },
  (table) => [uniqueIndex("uq_question_options_key").on(table.questionId, table.optionKey)]
);

export const examPlans = pgTable(
  "exam_plans",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    planCode: varchar("plan_code", { length: 50 }).notNull(),
    name: varchar("name", { length: 255 }).notNull(),
    isTest: boolean("is_test").notNull().default(false),
    examId: uuid("exam_id")
      .notNull()
      .references(() => exams.id),
    examSnapshot: jsonb("exam_snapshot").$type<ExamSnapshot | null>(),
    roomName: varchar("room_name", { length: 100 }).notNull(),
    durationMinutes: integer("duration_minutes").notNull().default(45),
    scheduledStartAt: timestamp("scheduled_start_at", { withTimezone: true }),
    scheduledEndAt: timestamp("scheduled_end_at", { withTimezone: true }),
    actualStartAt: timestamp("actual_start_at", { withTimezone: true }),
    pausedAt: timestamp("paused_at", { withTimezone: true }),
    pausedTotalSeconds: integer("paused_total_seconds").notNull().default(0),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    planPasswordHash: text("plan_password_hash").notNull(),
    status: examPlanStatusEnum("status").notNull().default("draft"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("uq_exam_plans_code_active")
      .on(table.planCode)
      .where(sql`${table.deletedAt} IS NULL`),
    index("idx_exam_plans_status")
      .on(table.status, table.isTest)
      .where(sql`${table.deletedAt} IS NULL`),
  ]
);

export const examPlanStudents = pgTable(
  "exam_plan_students",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    examPlanId: uuid("exam_plan_id")
      .notNull()
      .references(() => examPlans.id),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id),
    overridePasswordHash: text("override_password_hash"),
    addedDuringExam: boolean("added_during_exam").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_plan_student").on(table.examPlanId, table.studentId),
    index("idx_plan_students_student").on(table.studentId),
  ]
);

export const examAttempts = pgTable(
  "exam_attempts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    examPlanId: uuid("exam_plan_id")
      .notNull()
      .references(() => examPlans.id),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id),
    activeSessionToken: uuid("active_session_token").notNull(),
    questionOrder: jsonb("question_order").$type<string[]>().notNull(),
    optionOrders: jsonb("option_orders").$type<Record<string, string[]>>().notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    extraMinutes: integer("extra_minutes").notNull().default(0),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    status: attemptStatusEnum("status").notNull().default("in_progress"),
    correctCount: integer("correct_count").notNull().default(0),
    wrongCount: integer("wrong_count").notNull().default(0),
    blankCount: integer("blank_count").notNull().default(0),
    score: numeric("score", { precision: 5, scale: 2 }).notNull().default("0.00"),
    violationCount: integer("violation_count").notNull().default(0),
    maxClientSeq: bigint("max_client_seq", { mode: "number" }).notNull().default(0),
    lastSyncAt: timestamp("last_sync_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("uq_attempt_plan_student_active")
      .on(table.examPlanId, table.studentId)
      .where(sql`${table.deletedAt} IS NULL`),
    index("idx_attempts_plan_status")
      .on(table.examPlanId, table.status)
      .where(sql`${table.deletedAt} IS NULL`),
  ]
);

export const attemptAnswers = pgTable(
  "attempt_answers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    attemptId: uuid("attempt_id")
      .notNull()
      .references(() => examAttempts.id),
    questionId: uuid("question_id").notNull(),
    selectedOptionId: uuid("selected_option_id").notNull(),
    clientSeq: bigint("client_seq", { mode: "number" }).notNull(),
    clientUpdatedAt: timestamp("client_updated_at", { withTimezone: true }).notNull(),
    serverSavedAt: timestamp("server_saved_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_attempt_answer_question").on(table.attemptId, table.questionId),
    index("idx_attempt_answers_attempt").on(table.attemptId),
  ]
);

export const examViolations = pgTable(
  "exam_violations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    attemptId: uuid("attempt_id")
      .notNull()
      .references(() => examAttempts.id),
    examPlanId: uuid("exam_plan_id")
      .notNull()
      .references(() => examPlans.id),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id),
    eventType: violationEventTypeEnum("event_type").notNull(),
    violationNumber: integer("violation_number").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    proctorNote: text("proctor_note"),
    proctorAcknowledgedBy: uuid("proctor_acknowledged_by").references(() => users.id),
    proctorAcknowledgedAt: timestamp("proctor_acknowledged_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_violations_plan_time").on(table.examPlanId, table.occurredAt),
    index("idx_violations_attempt").on(table.attemptId, table.violationNumber),
  ]
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actorId: uuid("actor_id")
      .notNull()
      .references(() => users.id),
    action: varchar("action", { length: 100 }).notNull(),
    targetType: varchar("target_type", { length: 50 }).notNull(),
    targetId: uuid("target_id"),
    reason: text("reason"),
    metadata: jsonb("metadata").$type<Record<string, unknown> | null>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_audit_logs_created").on(table.createdAt),
    index("idx_audit_logs_target").on(table.targetType, table.targetId),
  ]
);
