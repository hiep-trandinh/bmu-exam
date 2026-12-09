# ĐẶC TẢ API CONTRACT (NETLIFY FUNCTIONS)
**Dự án:** `KSNK-THI`  
**Base URL:** `/api` *(ánh xạ qua `netlify.toml` tới `/.netlify/functions/*`)*  
**Format:** JSON (`Content-Type: application/json`), UTF-8, Timestamp theo chuẩn ISO-8601 UTC.  

---

## 1. Quy ước Chung & Mã lỗi Chuẩn

### 1.1. Format Response Thành công & Lỗi
```json
// Thành công
{ "ok": true, "data": { ... }, "serverTime": "2026-11-28T04:25:00.000Z" }

// Lỗi
{ "ok": false, "error": { "code": "ERROR_CODE", "message": "Thông báo Tiếng Việt cho UI", "details": {} } }
```

### 1.2. Bảng Mã lỗi Chuẩn
| HTTP | `error.code` | Ý nghĩa |
| :--- | :--- | :--- |
| `400` | `VALIDATION_ERROR` | Dữ liệu đầu vào không hợp lệ / thiếu trường |
| `401` | `UNAUTHORIZED` | Chưa đăng nhập hoặc JWT hết hạn |
| `403` | `FORBIDDEN` | Không đủ quyền RBAC hoặc bị chặn theo quy tắc nghiệp vụ (VD: xóa kỳ thi chính thức) |
| `404` | `NOT_FOUND` | Không tìm thấy bản ghi |
| `409` | `SESSION_REPLACED` | Phiên thi đã bị thay thế do đăng nhập ở thiết bị/trình duyệt khác |
| `409` | `CONFLICT` | Trùng MSSV, trùng trạng thái hoặc kế hoạch chưa/đã đóng |
| `422` | `EXAM_EXPIRED` / `PLAN_PAUSED` | Hết giờ làm bài hoặc kỳ thi đang tạm dừng |
| `429` | `RATE_LIMITED` | Gửi quá nhiều request trong thời gian ngắn (login brute-force) |

---

## 2. Nhóm API Hệ thống & Xác thực (`/api/health`, `/api/auth/*`)

### `GET /api/health`
- **Auth:** Public (chỉ kiểm tra sẵn sàng vận hành, không lộ secrets/dữ liệu nhạy cảm).
- **Response (`200` / `503`):** `{ "status": "healthy" | "degraded" | "unhealthy", "env": "production", "dbConnected": true, "latestMigration": "0001_init.sql" }`

### `GET /api/auth/plan-info?plan=<planCode>`
- **Auth:** Public (không lộ câu hỏi/đáp án hay danh sách thí sinh).
- **Mục đích:** Hiển thị thông tin phòng thi, khung giờ mở/kết thúc ca thi và trạng thái sẵn sàng khi sinh viên quét mã QR (`/thi?plan=...`).

### `POST /api/auth/student-login`
- **Auth:** Public (Rate-limited theo IP + MSSV).
- **Request:** `{ "planCode": "KSNK-202611-01", "mssv": "0012345", "password": "..." }` *(nếu bỏ trống `planCode` và SV chỉ thuộc đúng 1 kế hoạch `in_progress`, Server tự nhận diện).*
- **Response (`200`):** Set cookie `ksnk_student_token` (HttpOnly). Trả về:
  ```json
  {
    "student": { "id": "...", "mssv": "0012345", "fullName": "Nguyễn Văn A", "className": "23A" },
    "plan": { "id": "...", "planCode": "KSNK-202611-01", "name": "Ca thi 1", "roomName": "P.201", "durationMinutes": 45, "status": "in_progress" },
    "attemptState": "not_started" // hoặc "in_progress" | "completed"
  }
  ```

### `POST /api/auth/admin-login`
- **Auth:** Public (Rate-limited).
- **Request:** `{ "username": "admin01", "password": "..." }`
- **Response (`200`):** Set cookie `ksnk_admin_token` (HttpOnly). Trả về `{ "user": { "id", "username", "fullName", "role" } }`.

### `POST /api/auth/logout` & `GET /api/auth/me`
- `logout`: `{ "scope": "student" | "admin" }` -> Xóa cookie tương ứng.
- `me`: Kiểm tra phiên hiện tại còn hiệu lực và trả thông tin user.

---

## 3. Nhóm API Thí sinh (`/api/student/*`)
> **Bắt buộc:** Cookie `ksnk_student_token` (`role = student`). Mọi endpoint thao tác trên `attempt` đều kiểm tra `active_session_token === jwt.sid` (sai trả `409 SESSION_REPLACED`).

### `POST /api/student/attempt/start`
- **Mục đích:** Bắt đầu phiên thi (tạo `exam_attempts` mới kèm xáo trộn 50 câu + 4 đáp án) HOẶC khôi phục phiên `in_progress` hiện có (khi mất mạng/refresh/đổi thiết bị).
- **Lưu ý bảo mật:** Payload **tuyệt đối không** chứa `is_correct`.
- **Response (`200`):**
  ```json
  {
    "attempt": {
      "id": "...",
      "status": "in_progress",
      "startedAt": "2026-11-28T04:00:00.000Z",
      "expiresAt": "2026-11-28T04:45:00.000Z",
      "violationCount": 0,
      "maxClientSeq": 12
    },
    "planStatus": "in_progress",
    "questions": [
      {
        "questionId": "...",
        "displayOrder": 1,
        "content": "Nội dung câu hỏi...",
        "options": [
          { "optionId": "...", "label": "A", "content": "..." },
          { "optionId": "...", "label": "B", "content": "..." },
          { "optionId": "...", "label": "C", "content": "..." },
          { "optionId": "...", "label": "D", "content": "..." }
        ]
      }
    ],
    "savedAnswers": { "<questionId>": "<selectedOptionId>" }
  }
  ```

### `POST /api/student/attempt/answers`
- **Mục đích:** Lưu ngay 1 đáp án khi thí sinh chọn hoặc đổi đáp án (cho phép đổi tùy ý trước khi nộp).
- **Request:** `{ "questionId": "...", "selectedOptionId": "...", "clientSeq": 13, "clientUpdatedAt": "2026-11-28T04:10:05.120Z" }`
- **Logic:** Kiểm tra `plan.status === 'in_progress'` (nếu `paused` trả `422 PLAN_PAUSED`), kiểm tra `NOW() <= expires_at + 5s` (nếu quá hạn tự động finalize và trả `422 EXAM_EXPIRED`), thực hiện atomic upsert với điều kiện `EXCLUDED.client_seq > attempt_answers.client_seq`.
- **Response (`200`):** `{ "questionId": "...", "selectedOptionId": "...", "clientSeq": 13, "savedAt": "..." }`

### `POST /api/student/attempt/answers/sync`
- **Mục đích:** Đồng bộ hàng loạt các câu `Chưa đồng bộ` từ Local Storage sau khi có mạng trở lại.
- **Request:** `{ "answers": [ { "questionId", "selectedOptionId", "clientSeq", "clientUpdatedAt" } ] }`
- **Response (`200`):** `{ "syncedCount": 5, "skippedStaleCount": 0, "serverAnswers": { ... } }`

### `POST /api/student/attempt/violations`
- **Mục đích:** Ghi nhận ngay sự kiện chuyển tab (`document.visibilityState === 'hidden'`), mở 2 tab (`duplicate_tab`), hoặc thao tác copy (`copy_attempt`) không qua ngưỡng chờ thời gian.
- **Request:** `{ "eventType": "tab_switch", "occurredAt": "..." }`
- **Response (`200`):** `{ "violationCount": 2, "alertLevel": "red" }` (`violationCount === 1 -> "yellow"`, `>= 2 -> "red"`).

### `POST /api/student/attempt/submit`
- **Mục đích:** Nộp bài chủ động hoặc tự động khi đồng hồ về `00:00`. Chấm điểm Backend 1 lần duy nhất (idempotent).
- **Request:** `{ "pendingAnswers": [ ... ] }` *(tùy chọn: đẩy nốt các câu local chưa ACK trước khi chấm nếu còn hợp lệ).*
- **Response (`200`):** Trả kết quả tổng hợp + chi tiết để SV xác nhận (như `GET /result`).

### `GET /api/student/attempt/result`
- **Mục đích:** Xem kết quả xác nhận **chỉ khi `attempt.status !== 'in_progress'`** (nếu đang thi trả `403`).
- **Response (`200`):**
  ```json
  {
    "student": { "mssv": "0012345", "fullName": "Nguyễn Văn A" },
    "summary": {
      "status": "submitted",
      "score": 8.40,
      "maxScore": 10.00,
      "correctCount": 42,
      "wrongCount": 6,
      "blankCount": 2,
      "totalQuestions": 50,
      "submittedAt": "2026-11-28T04:40:12.000Z"
    },
    "details": [
      {
        "displayOrder": 1,
        "content": "...",
        "selectedOptionId": "...",
        "correctOptionId": "...",
        "isCorrect": true,
        "options": [ { "optionId": "...", "label": "A", "content": "...", "isCorrect": true } ]
      }
    ]
  }
  ```

---

## 4. Nhóm API Quản trị & Giám thị (`/api/admin/*`)
> **Bắt buộc:** Cookie `ksnk_admin_token`. Quyền chi tiết theo Bảng RBAC trong `ARCHITECTURE.md`.

### 4.1. Quản lý Sinh viên (`admin`)
- `GET /api/admin/students?search=&page=1&limit=50` — Tìm theo MSSV / Họ tên.
- `POST /api/admin/students` — Thêm SV thủ công (`mssv`, `fullName`, `className`, `email`, tùy chọn `password >= 4 ký tự`).
- `PATCH /api/admin/students/:id` — Cập nhật thông tin, mật khẩu đăng nhập (`password`), hoặc khóa/mở tài khoản (`isActive`).
- `DELETE /api/admin/students/:id` — Xóa mềm tài khoản sinh viên (chặn `409` nếu SV đang thi hoặc thuộc kế hoạch thi `in_progress`/`paused`).
- `POST /api/admin/students/bulk-delete` — Xóa mềm hàng loạt theo `studentIds` (tối đa 200 SV/lần, áp dụng cùng ràng buộc thi).
- `POST /api/admin/students/import-preview` — Upload `.xlsx`, validate `MSSV` kiểu chuỗi giữ số `0` và cột tùy chọn `Mật khẩu` (`>= 4` ký tự), trả về `{ validRows, duplicateRows, errorRows }`.
- `POST /api/admin/students/import-commit` — Xác nhận ghi danh sách hợp lệ từ bước preview (hỗ trợ lưu/cập nhật mật khẩu riêng từng SV nếu có; không ghi đè bài thi cũ).

### 4.2. Quản lý Đề thi & Câu hỏi (`admin`)
- `GET /api/admin/exams` — Danh sách bộ đề thi.
- `POST /api/admin/exams` — Tạo đề thi rỗng hoặc sửa metadata.
- `POST /api/admin/exams/:id/import-preview` — Upload `.xlsx` tối đa 50 câu (`STT`, `Nội dung`, `A`, `B`, `C`, `D`, `Đáp án đúng`), trả về preview + danh sách dòng lỗi.
- `POST /api/admin/exams/:id/import-commit` — Lưu bộ câu hỏi hợp lệ vào đề thi.
- `GET /api/admin/exams/:id` & `PUT /api/admin/exams/:id/questions/:qId` — Xem/sửa thủ công câu hỏi (chặn nếu đề đang nằm trong kế hoạch `in_progress`).

### 4.3. Quản lý Kế hoạch thi (`admin`)
- `GET /api/admin/plans` — Danh sách kế hoạch thi kèm bộ đếm nhanh.
- `POST /api/admin/plans` — Tạo kế hoạch thi (`name`, `examId`, `roomName`, `durationMinutes: 45`, `scheduledStartAt`, `scheduledEndAt`, `isTest`, `studentIds`, `planPassword`). Yêu cầu `scheduledEndAt > scheduledStartAt` nếu truyền cả 2.
- `PUT /api/admin/plans/:id` — Cập nhật cấu hình kế hoạch ở trạng thái `draft` / `ready` (gồm `scheduledStartAt`, `scheduledEndAt`, danh sách thí sinh).
- `POST /api/admin/plans/:id/add-students-bulk` — Thêm hàng loạt sinh viên vào cùng 1 kế hoạch thi qua `studentIds`, `mssvs` (dán danh sách) hoặc `fileBase64` (Excel `.xlsx`, tự tạo SV mới nếu chưa có).
- `POST /api/admin/plans/:id/clone` — Nhân bản kế hoạch thi (giữ đề/danh sách SV, sinh `planCode` mới, đặt trạng thái `draft`).
- `POST /api/admin/plans/:id/generate-passwords` — Sinh/cập nhật mật khẩu cho toàn bộ tài khoản thi trong kế hoạch.
- `POST /api/admin/plans/:id/transition` — Chuyển trạng thái theo state machine (`draft -> ready -> scheduled -> in_progress <-> paused -> completed -> archived`).
  - Khi chuyển -> `in_progress`: tự động đóng băng `exam_snapshot`.
  - Khi chuyển -> `paused`: lưu `paused_at`.
  - Khi `paused -> in_progress`: cộng bù `paused_total_seconds` và cộng thời gian vào `expires_at` của mọi `exam_attempts` đang `in_progress`.
  - Khi chuyển -> `completed`: tự động chấm điểm chốt toàn bộ `exam_attempts` đang `in_progress` thành `forced_by_admin`.

### 4.4. Giám sát Realtime, Nhật ký & Xử lý Sự cố (`admin`, `proctor`)
- `GET /api/admin/monitor/:planId/dashboard` — KPI (`totalStudents`, `notStarted`, `inProgress`, `submitted`, `syncDelayedCount`, `violatedCount`, `redAlertCount`, `submissionRatePercent`), biểu đồ tiến độ `timeline` theo mốc 5 phút + danh sách trạng thái thí sinh.
- `GET /api/admin/monitor/:planId/violations` — Danh sách sự kiện chuyển tab / 2 tab theo thời gian thực (tô cảnh báo vàng lần 1, đỏ lần >= 2, kèm tên giám thị xác nhận).
- `GET /api/admin/monitor/audit-logs?planId=&action=&search=&limit=100` — Nhật ký thao tác Admin/Giám thị (theo kỳ thi hoặc toàn hệ thống).
- `PATCH /api/admin/monitor/violations/:violationId/acknowledge` — Giám thị ghi chú / xác nhận đã lập biên bản (`proctorNote`).
- `POST /api/admin/monitor/:planId/incidents/add-student` — Xử lý 3 trường hợp thêm SV khi kỳ thi đang diễn ra (tạo mới / gán SV cũ / cấp lại MK) mà không ảnh hưởng thí sinh khác; ghi `audit_logs`.
- `POST /api/admin/monitor/:planId/incidents/reset-session` — Mở khóa phiên / cấp lại mật khẩu cá nhân cho 1 SV bị lỗi máy/mạng; ghi `audit_logs`.
- `POST /api/admin/monitor/:planId/incidents/extend-time` — Gia hạn thêm phút cho 1 SV (`studentId`, `extraMinutes`, `reason`); ghi `audit_logs`.

### 4.5. Kết quả, Chi tiết Bài làm & Xuất Báo cáo (`admin`, `proctor`)
- `GET /api/admin/results/:planId?search=&status=&minViolations=` — Lọc kết quả theo Họ tên, MSSV, trạng thái, số lần vi phạm.
- `GET /api/admin/results/:planId/:attemptId` — Màn hình chi tiết bài làm 50 câu của 1 SV (đáp án SV chọn vs đáp án đúng).
- `GET /api/admin/results/:planId/export` — Xuất file `.xlsx` bảng điểm tổng hợp (giữ nguyên chuỗi MSSV, điểm làm tròn 2 chữ số thập phân).

### 4.6. Quản lý Tài khoản Admin & Cấp lại Mật khẩu Hàng loạt (`admin`)
- `GET /api/admin/accounts` — Danh sách tài khoản Admin/Giám thị (sắp xếp mới nhất lên đầu), số lượng sinh viên và danh sách kế hoạch chưa lưu trữ.
- `POST /api/admin/accounts` — Cấp thêm tài khoản Admin/Giám thị mới sử dụng đồng thời (`username`, `fullName`, `email`, `role`, `password >= 8 ký tự`).
- `PATCH /api/admin/accounts/:id` — Cập nhật thông tin, khóa/mở khóa hoặc đổi mật khẩu riêng 1 tài khoản Admin (chặn tự khóa chính mình).
- `DELETE /api/admin/accounts/:id` — Xóa mềm tài khoản Admin/Giám thị (chặn tự xóa tài khoản đang đăng nhập).
- `POST /api/admin/accounts/reset-all-admins` — Cấp lại mật khẩu mới cho toàn bộ tài khoản Admin/Giám thị.
- `POST /api/admin/accounts/reset-all-students` — Cấp lại mật khẩu mới cho toàn bộ tài khoản Sinh viên & kế hoạch thi (xóa override password cũ).

### 4.7. Xóa Bài thi Thử nghiệm (`admin`)
- `GET /api/admin/test-cleanup/plans` — Chỉ liệt kê các kế hoạch có `is_test = true AND status <> 'archived'`.
- `POST /api/admin/test-cleanup/delete` — Request: `{ "planId": "...", "confirmPlanCode": "...", "reason": "...", "attemptIds": [...] }` (nếu bỏ trống `attemptIds` là xóa các bài thi trong kế hoạch test). Server từ chối `403` nếu `is_test === false`; thực hiện soft delete và ghi `audit_logs`.
