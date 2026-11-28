-- ============================================================================
-- KSNK-THI: PostgreSQL Database Schema (Giai đoạn 2 - Architecture)
-- Phiên bản: 1.0 (Khớp SRS v1.1)
-- Ghi chú: Hỗ trợ Soft Delete (deleted_at), Audit Logs, Exam Snapshot &
--         Idempotent Answer Sync (client_seq) cho 400+ concurrent users.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. ENUM TYPES
-- ----------------------------------------------------------------------------
CREATE TYPE user_role AS ENUM ('admin', 'proctor', 'student');

CREATE TYPE exam_status AS ENUM ('draft', 'active', 'archived');

CREATE TYPE exam_plan_status AS ENUM (
    'draft',
    'ready',
    'scheduled',
    'in_progress',
    'paused',
    'completed',
    'archived'
);

CREATE TYPE attempt_status AS ENUM (
    'in_progress',
    'submitted',
    'auto_expired',
    'forced_by_admin'
);

CREATE TYPE violation_event_type AS ENUM (
    'tab_switch',
    'duplicate_tab',
    'copy_attempt'
);

-- ----------------------------------------------------------------------------
-- 2. USERS (Admin, Giám thị, Sinh viên)
-- ----------------------------------------------------------------------------
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    mssv VARCHAR(50),                             -- Giữ kiểu chuỗi, bảo toàn số 0 ở đầu (NULL cho admin nếu dùng username)
    username VARCHAR(100),                        -- Dùng cho Admin/Giám thị đăng nhập
    full_name VARCHAR(200) NOT NULL,
    class_name VARCHAR(100),
    email VARCHAR(255),
    role user_role NOT NULL DEFAULT 'student',
    password_hash TEXT,                           -- Admin/Proctor bắt buộc có; Student có thể dùng MK kế hoạch thi
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX uq_users_mssv_active
    ON users (mssv)
    WHERE mssv IS NOT NULL AND deleted_at IS NULL;

CREATE UNIQUE INDEX uq_users_username_active
    ON users (username)
    WHERE username IS NOT NULL AND deleted_at IS NULL;

CREATE INDEX idx_users_role_name ON users (role, full_name) WHERE deleted_at IS NULL;

-- ----------------------------------------------------------------------------
-- 3. EXAMS, QUESTIONS & QUESTION_OPTIONS (Ngân hàng đề tối đa 50 câu/đề)
-- ----------------------------------------------------------------------------
CREATE TABLE exams (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title VARCHAR(255) NOT NULL,
    description TEXT,
    total_questions INTEGER NOT NULL DEFAULT 50 CHECK (total_questions BETWEEN 1 AND 50),
    max_score NUMERIC(5, 2) NOT NULL DEFAULT 10.00 CHECK (max_score > 0),
    version INTEGER NOT NULL DEFAULT 1,
    status exam_status NOT NULL DEFAULT 'draft',
    created_by UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ
);

CREATE TABLE questions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    exam_id UUID NOT NULL REFERENCES exams(id),
    order_index INTEGER NOT NULL CHECK (order_index BETWEEN 1 AND 50),
    content TEXT NOT NULL,
    explanation TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX uq_questions_exam_order_active
    ON questions (exam_id, order_index)
    WHERE deleted_at IS NULL;

CREATE TABLE question_options (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    question_id UUID NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    option_key CHAR(1) NOT NULL CHECK (option_key IN ('A', 'B', 'C', 'D')),
    content TEXT NOT NULL,
    is_correct BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE UNIQUE INDEX uq_question_options_key
    ON question_options (question_id, option_key);

-- ----------------------------------------------------------------------------
-- 4. EXAM PLANS & PLAN STUDENTS (Kế hoạch thi & Danh sách SV dự thi)
-- ----------------------------------------------------------------------------
CREATE TABLE exam_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    plan_code VARCHAR(50) NOT NULL,               -- Mã kế hoạch tự sinh (VD: KSNK-202611-01), dùng cho QR
    name VARCHAR(255) NOT NULL,
    is_test BOOLEAN NOT NULL DEFAULT FALSE,       -- TRUE = kỳ thi gắn nhãn thử nghiệm (được phép xóa ở tab Test Cleanup)
    exam_id UUID NOT NULL REFERENCES exams(id),
    exam_snapshot JSONB,                          -- Đóng băng bộ câu hỏi + đáp án đúng khi chuyển sang in_progress
    room_name VARCHAR(100) NOT NULL,
    duration_minutes INTEGER NOT NULL DEFAULT 45 CHECK (duration_minutes BETWEEN 1 AND 240),
    scheduled_start_at TIMESTAMPTZ,
    actual_start_at TIMESTAMPTZ,
    paused_at TIMESTAMPTZ,
    paused_total_seconds INTEGER NOT NULL DEFAULT 0,
    completed_at TIMESTAMPTZ,
    plan_password_hash TEXT NOT NULL,             -- Mật khẩu chung cho toàn bộ tài khoản thi của kế hoạch
    status exam_plan_status NOT NULL DEFAULT 'draft',
    created_by UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX uq_exam_plans_code_active
    ON exam_plans (plan_code)
    WHERE deleted_at IS NULL;

CREATE INDEX idx_exam_plans_status ON exam_plans (status, is_test) WHERE deleted_at IS NULL;

CREATE TABLE exam_plan_students (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    exam_plan_id UUID NOT NULL REFERENCES exam_plans(id),
    student_id UUID NOT NULL REFERENCES users(id),
    override_password_hash TEXT,                  -- Dùng khi Admin cấp lại mật khẩu riêng cho 1 SV gặp sự cố
    added_during_exam BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX uq_plan_student
    ON exam_plan_students (exam_plan_id, student_id);

CREATE INDEX idx_plan_students_student ON exam_plan_students (student_id);

-- ----------------------------------------------------------------------------
-- 5. EXAM ATTEMPTS & ATTEMPT ANSWERS (Phiên thi & Đáp án)
-- ----------------------------------------------------------------------------
CREATE TABLE exam_attempts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    exam_plan_id UUID NOT NULL REFERENCES exam_plans(id),
    student_id UUID NOT NULL REFERENCES users(id),
    active_session_token UUID NOT NULL,           -- Khóa phiên duy nhất, chống mở 2 thiết bị/trình duyệt song song
    question_order JSONB NOT NULL,                -- Mảng UUID câu hỏi đã xáo trộn cố định cho phiên
    option_orders JSONB NOT NULL,                 -- Map { questionId: [optionId1, optionId2, optionId3, optionId4] }
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,              -- Authoritative deadline trên Server
    extra_minutes INTEGER NOT NULL DEFAULT 0 CHECK (extra_minutes >= 0),
    submitted_at TIMESTAMPTZ,
    status attempt_status NOT NULL DEFAULT 'in_progress',
    correct_count INTEGER NOT NULL DEFAULT 0,
    wrong_count INTEGER NOT NULL DEFAULT 0,
    blank_count INTEGER NOT NULL DEFAULT 0,
    score NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
    violation_count INTEGER NOT NULL DEFAULT 0,
    max_client_seq BIGINT NOT NULL DEFAULT 0,     -- Phục vụ đồng bộ lại khi đổi thiết bị/refresh
    last_sync_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ
);

-- Đảm bảo 1 SV chỉ có tối đa 1 phiên thi hợp lệ trong 1 kế hoạch (trừ khi đã soft delete bài test)
CREATE UNIQUE INDEX uq_attempt_plan_student_active
    ON exam_attempts (exam_plan_id, student_id)
    WHERE deleted_at IS NULL;

CREATE INDEX idx_attempts_plan_status ON exam_attempts (exam_plan_id, status) WHERE deleted_at IS NULL;
CREATE INDEX idx_attempts_expire_scan ON exam_attempts (status, expires_at) WHERE status = 'in_progress' AND deleted_at IS NULL;

CREATE TABLE attempt_answers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    attempt_id UUID NOT NULL REFERENCES exam_attempts(id),
    question_id UUID NOT NULL,
    selected_option_id UUID NOT NULL,
    client_seq BIGINT NOT NULL,                   -- Chống ghi đè ngược khi gói tin retry đến trễ
    client_updated_at TIMESTAMPTZ NOT NULL,
    server_saved_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX uq_attempt_answer_question
    ON attempt_answers (attempt_id, question_id);

CREATE INDEX idx_attempt_answers_attempt ON attempt_answers (attempt_id);

-- ----------------------------------------------------------------------------
-- 6. EXAM VIOLATIONS & AUDIT LOGS (Giám sát chuyển tab & Nhật ký hệ thống)
-- ----------------------------------------------------------------------------
CREATE TABLE exam_violations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    attempt_id UUID NOT NULL REFERENCES exam_attempts(id),
    exam_plan_id UUID NOT NULL REFERENCES exam_plans(id),
    student_id UUID NOT NULL REFERENCES users(id),
    event_type violation_event_type NOT NULL,
    violation_number INTEGER NOT NULL,            -- 1 = cảnh báo vàng; >= 2 = cảnh báo đỏ lập biên bản
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    proctor_note TEXT,
    proctor_acknowledged_by UUID REFERENCES users(id),
    proctor_acknowledged_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_violations_plan_time ON exam_violations (exam_plan_id, occurred_at DESC);
CREATE INDEX idx_violations_attempt ON exam_violations (attempt_id, violation_number);

CREATE TABLE audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id UUID NOT NULL REFERENCES users(id),
    action VARCHAR(100) NOT NULL,                 -- VD: PLAN_OPEN, PLAN_PAUSE, ADD_STUDENT_DURING_EXAM, EXTEND_TIME, TEST_DELETE
    target_type VARCHAR(50) NOT NULL,             -- exam_plan, exam_attempt, user, exam
    target_id UUID,
    reason TEXT,
    metadata JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_logs_created ON audit_logs (created_at DESC);
CREATE INDEX idx_audit_logs_target ON audit_logs (target_type, target_id);
