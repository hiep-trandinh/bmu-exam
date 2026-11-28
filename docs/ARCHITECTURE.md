# THIẾT KẾ KIẾN TRÚC HỆ THỐNG (ARCHITECTURE & SECURITY)
**Dự án:** Website Phần mềm Thi trắc nghiệm "Kiểm soát nhiễm khuẩn cơ bản" (`KSNK-THI`)  
**Giai đoạn:** Giai đoạn 2 – Architecture (Kiến trúc, Database Schema, API, Authentication, Phân quyền)  
**Tham chiếu SRS:** [SRS.md](file:///c:/Users/Admin/OneDrive/Tài%20liệu/Máy%20tính/KSNK-THI/docs/SRS.md) (v1.1)  

---

## 1. Kiến trúc Tổng thể trên Nền tảng Netlify

Hệ thống vận hành hoàn toàn theo mô hình **Serverless Full-Stack trên Netlify**, không sử dụng VPS riêng hay cơ sở dữ liệu ngoài.

```mermaid
flowchart TB
    subgraph Client["Trình duyệt Người dùng (Desktop / iOS / Android)"]
        SV["Giao diện Thí sinh<br/>(React SPA + LocalStorage Queue + BroadcastChannel)"]
        AD["Giao diện Admin / Giám thị<br/>(React SPA + Dashboard Polling + ExcelJS)"]
    end

    subgraph NetlifyEdge["Netlify Hosting & Edge Routing"]
        CDN["Static Assets CDN (Vite Build)"]
        GW["netlify.toml Redirects (/api/* -> /.netlify/functions/*)"]
    end

    subgraph NetlifyCompute["Netlify Functions (TypeScript / Node.js)"]
        AuthFn["Auth & Session Guard"]
        StudentFn["Exam Delivery, Auto-Save, Sync, Violation, Scoring"]
        AdminFn["Student/Exam/Plan CRUD, Excel Preview/Export, Incident Tools"]
        CronFn["Scheduled Function (Auto-finalize bài quá giờ)"]
    end

    subgraph NetlifyData["Netlify Data Layer"]
        Pool["PgBouncer / Serverless Connection Pool"]
        PG[("Netlify Database<br/>(PostgreSQL)")]
        Blobs[("Netlify Blobs<br/>(File Import/Export phụ trợ)")]
    end

    SV --> CDN
    AD --> CDN
    SV --> GW
    AD --> GW
    GW --> AuthFn
    GW --> StudentFn
    GW --> AdminFn
    AuthFn --> Pool
    StudentFn --> Pool
    AdminFn --> Pool
    CronFn --> Pool
    Pool --> PG
    AdminFn --> Blobs
```

### 1.1. Stack Công nghệ Khóa cứng
| Lớp | Công nghệ | Lý do & Ghi chú triển khai |
| :--- | :--- | :--- |
| **Frontend** | React 18 + TypeScript + Vite + Tailwind CSS + shadcn/ui + Lucide Icons | Giao diện thống nhất, bundle nhẹ, tải nhanh trên mạng di động và Wi-Fi phòng thi. |
| **State & Data Fetching** | TanStack Query (Admin) + Custom Exam Engine Hook (Student) | Tách biệt rõ logic phòng thi (offline-first queue) với màn hình quản trị. |
| **Excel Processing** | `exceljs` | Đọc/ghi `.xlsx` chuẩn, ép kiểu chuỗi cho `MSSV` (giữ nguyên số `0` ở đầu), style bảng xuất kết quả. |
| **QR Code** | `qrcode.react` (hiển thị/in QR cho Admin) | Sinh QR chứa URL `/thi?plan=<plan_code>` ngay khi kế hoạch ở trạng thái `Ready`/`Scheduled`/`In Progress`. |
| **Backend** | Netlify Functions v2 (TypeScript) | Chạy stateless, xử lý nghiệp vụ bảo mật và chấm điểm hoàn toàn phía Server. |
| **ORM & Migration** | Drizzle ORM + `drizzle-kit` (SQL migrations trong `db/migrations/`) | Không dùng native C++ addon, cold-start cực nhanh, kiểm soát transaction và câu SQL upsert chính xác. |
| **Database Driver** | `@neondatabase/serverless` (hoặc `pg` kết hợp Pooled URL) | Tương thích môi trường serverless của Netlify, tránh lỗi cạn kiệt connection khi 400 user đồng thời. |
| **Auth Crypto** | `jose` (JWT HS256) + `bcryptjs` (hash mật khẩu pure JS) | Không phụ thuộc thư viện native OS khi build/deploy Netlify Functions. |

---

## 2. Cấu trúc Thư mục Dự án (Project Structure)

```text
KSNK-THI/
├── docs/
│   ├── SRS.md                  # Đặc tả yêu cầu (Giai đoạn 1)
│   ├── ARCHITECTURE.md         # Kiến trúc, Auth, RBAC, Scaling (Giai đoạn 2)
│   ├── API_CONTRACT.md         # Đặc tả API chi tiết (Giai đoạn 2)
│   └── schema.sql              # DDL PostgreSQL chuẩn (Giai đoạn 2)
├── db/
│   ├── schema.ts               # Drizzle ORM schema
│   └── migrations/             # SQL migrations theo phiên bản (0001_init.sql, ...)
├── netlify/
│   └── functions/
│       ├── _shared/            # DB pool, JWT/Auth middleware, RBAC guard, Audit helper, Response utils
│       ├── auth-student-login.ts
│       ├── auth-admin-login.ts
│       ├── auth-logout.ts
│       ├── auth-me.ts
│       ├── student-exam.ts     # Start, resume, save-answer, sync-batch, violation, submit, result
│       ├── admin-students.ts   # CRUD + Excel preview/commit
│       ├── admin-exams.ts      # CRUD + Excel <= 50 câu preview/commit
│       ├── admin-plans.ts      # CRUD + State transitions + Clone + QR + Passwords
│       ├── admin-monitor.ts    # Dashboard KPIs, Violation feed, Incident tools
│       ├── admin-results.ts    # Results filter, attempt detail, Excel export
│       ├── admin-test-cleanup.ts
│       └── cron-auto-finalize.ts
├── src/                        # React Frontend
│   ├── api/                    # Typed HTTP client
│   ├── components/             # UI components dùng chung (shadcn/ui)
│   ├── features/
│   │   ├── student/            # Login, Waiting room, Exam screen, Offline queue, Result review
│   │   └── admin/              # Layout, Students, Exams, Plans, Live Monitor, Results, Test Cleanup
│   ├── shared/                 # Shared TypeScript types & constants (FE + BE dùng chung)
│   └── App.tsx
├── netlify.toml                # Build config, redirects (/api/* -> /.netlify/functions/*), headers
├── drizzle.config.ts
├── package.json
└── tsconfig.json
```

---

## 3. Thiết kế Authentication, Session & Chống 2 Tab Song song

### 3.1. Cơ chế Xác thực (Tách 2 luồng)
1. **Luồng Thí sinh (`student-login`):**
   - Input: `plan_code` (tự điền nếu quét QR `/thi?plan=KHKNT-01`, hoặc thí sinh nhập/chọn từ danh sách kế hoạch đang mở), `mssv` (chuỗi), `password`.
   - Kiểm tra:
     - Tìm `exam_plans` theo `plan_code` có `status = 'in_progress'` và `deleted_at IS NULL`.
     - Tìm `users` theo `mssv` có `role = 'student'`, `is_active = true`, `deleted_at IS NULL`.
     - Kiểm tra thí sinh thuộc `exam_plan_students` của kế hoạch đó.
     - Xác thực mật khẩu: ưu tiên `exam_plan_students.override_password_hash` nếu đã cấp lại riêng; nếu `NULL` thì kiểm tra `exam_plans.plan_password_hash`.
   - Nếu hợp lệ:
     - Sinh `session_token` mới (`crypto.randomUUID()`).
     - Nếu đã có `exam_attempts` ở trạng thái `in_progress`: cập nhật `active_session_token = new_session_token` (tự động vô hiệu hóa phiên/máy cũ).
     - Nếu chưa có `exam_attempts`: cấp token tạm `role: 'student', stage: 'pre_start'` (chưa đếm giờ cho đến khi bấm **"Bắt đầu làm bài"**).
     - Ký JWT (`HS256`, TTL = 4 giờ) chứa `{ sub: userId, mssv, role: 'student', planId, attemptId, sid: sessionToken }`, gán vào **HttpOnly Cookie** (`ksnk_student_token`, `HttpOnly; Secure; SameSite=Lax; Path=/`).

2. **Luồng Admin / Giám thị (`admin-login`):**
   - Input: `username` (mã cán bộ/email) + `password`.
   - Verify `users.password_hash` bằng `bcryptjs.compare` (`role IN ('admin', 'proctor')`, `is_active = true`).
   - Ký JWT chứa `{ sub: userId, role, fullName }`, gán vào **HttpOnly Cookie** (`ksnk_admin_token`, `HttpOnly; Secure; SameSite=Lax; Path=/`).
   - Tách 2 cookie `ksnk_student_token` và `ksnk_admin_token` để tránh xung đột khi giám thị test giao diện thí sinh hoặc thao tác trên cùng trình duyệt (trên tab khác khi không thi thật).

### 3.2. Bảo vệ Chống 2 Tab / 2 Thiết bị Song song
Hệ thống áp dụng **bảo vệ 2 lớp**:
1. **Lớp trình duyệt (cùng máy / cùng browser profile):**
   - Khi mở màn hình làm bài `/thi/lam-bai`, Client khởi tạo `BroadcastChannel('ksnk_exam_' + attemptId)` + ghi `localStorage` key `ksnk_tab_lock_<attemptId>` gồm `{ tabId, heartbeatAt }`.
   - Nếu phát hiện tab thứ 2 cùng `attemptId` gửi tín hiệu mở -> tab thứ 2 lập tức hiển thị màn hình khóa **"Phát hiện mở nhiều tab thi song song. Vui lòng quay lại tab thi ban đầu."** và không cho thao tác làm bài, đồng thời gửi sự kiện `duplicate_tab` vào `exam_violations`.
2. **Lớp Server (khác trình duyệt / ẩn danh / đổi thiết bị):**
   - Mọi API trong phòng thi (`/answers`, `/sync`, `/violations`, `/submit`) đều thực thi check:
     `attempt.active_session_token === jwt.sid`.
   - Nếu thí sinh đăng nhập từ thiết bị khác -> `active_session_token` bị ghi đè thành `sid` mới -> thiết bị cũ nhận ngay HTTP `409` (`code: 'SESSION_REPLACED'`) và tự khóa màn hình với thông báo rõ ràng.

---

## 4. Ma trận Phân quyền (RBAC Matrix)

Middleware `requireAuth(allowedRoles)` chạy đầu mỗi Netlify Function:

| Nhóm API / Tính năng | `student` | `proctor` | `admin` | Ghi chú ràng buộc |
| :--- | :---: | :---: | :---: | :--- |
| Làm bài, lưu/đồng bộ đáp án, nộp bài, xem kết quả của chính mình | ✅ | ❌ | ❌ | Chỉ truy cập được `attempt` thuộc `sub` (chính mình). |
| Xem Dashboard realtime, DS thí sinh đang thi, Tab cảnh báo vi phạm | ❌ | ✅ | ✅ | Chỉ xem được kế hoạch thi, không xem được đáp án đúng của đề đang thi trước giờ. |
| Xử lý sự cố đang thi (Cấp lại MK cá nhân, mở khóa phiên, gia hạn, ghi chú biên bản) | ❌ | ✅ | ✅ | Bắt buộc nhập lý do (với gia hạn) & ghi `audit_logs`. |
| Thêm SV mới vào hệ thống / thêm SV vào kế hoạch đang thi | ❌ | ✅ *(tuỳ cấu hình)* / ✅ | ✅ | Không làm ảnh hưởng thí sinh khác; ghi `audit_logs`. |
| Quản lý SV (Import Excel, Sửa, Khóa tài khoản) | ❌ | ❌ | ✅ | Validate chuỗi MSSV giữ số `0`. |
| Quản lý Đề thi & Câu hỏi (Import <= 50 câu, Sửa, Xóa) | ❌ | ❌ | ✅ | Khóa sửa đề nếu kế hoạch dùng đề đã/đang `In Progress`. |
| Quản lý Kế hoạch thi (Tạo, Nhân bản, Mở/Tạm dừng/Đóng/Lưu trữ) | ❌ | ❌ | ✅ | Tuân theo state machine `BR-01`. |
| Xem chi tiết bài làm từng SV, Xuất Excel, In | ❌ | ✅ *(chỉ xem)* | ✅ | SV chỉ xem được chi tiết bài làm **của chính mình sau khi nộp**. |
| Xóa bài thi thử nghiệm (`is_test = true`) | ❌ | ❌ | ✅ | Chặn cứng mọi kỳ thi `is_test = false` hoặc `archived`; xác nhận 2 bước + lý do + soft delete + `audit_logs`. |

---

## 5. Kiến trúc Đáp ứng Tải 400+ Thí sinh Đồng thời & Độ tin cậy

### 5.1. Giải quyết 4 điểm nghẽn Serverless + PostgreSQL
1. **Connection Pooling:**
   - Netlify Functions mở nhiều worker song song khi 400 SV login hoặc nộp bài cùng lúc.
   - Sử dụng chuỗi kết nối **Pooled Connection** của Netlify Database / Neon Pooler + `@neondatabase/serverless` để tái sử dụng kết nối DB, tránh lỗi `too many clients`.
2. **Đỉnh tải Đăng nhập & Phát đề (400 requests / 2–3 phút):**
   - Đề thi được đóng băng sẵn vào `exam_plans.exam_snapshot` (1 cột JSONB duy nhất) khi Admin bấm "Mở thi".
   - Khi SV bấm "Bắt đầu làm bài", API chỉ cần **1 truy vấn đọc `exam_plans`** thay vì join nhiều bảng `exams` + `questions` + `question_options`.
3. **Đỉnh tải Auto-save & Đồng bộ Offline (20.000+ writes / 45 phút):**
   - Mỗi lần chọn/đổi đáp án dùng câu lệnh **Single-Statement Atomic Upsert** dựa trên `client_seq`:
     ```sql
     INSERT INTO attempt_answers (attempt_id, question_id, selected_option_id, client_seq, client_updated_at, server_saved_at)
     VALUES ($1, $2, $3, $4, $5, NOW())
     ON CONFLICT (attempt_id, question_id)
     DO UPDATE SET
       selected_option_id = EXCLUDED.selected_option_id,
       client_seq = EXCLUDED.client_seq,
       client_updated_at = EXCLUDED.client_updated_at,
       server_saved_at = NOW()
     WHERE EXCLUDED.client_seq > attempt_answers.client_seq;
     ```
   - Khi rớt mạng có lại, Client gom tối đa 50 câu chưa ACK gửi qua **1 request batch** (`POST /api/student/attempt/answers/sync`) chạy trong 1 transaction duy nhất thay vì bắn 50 HTTP requests rời rạc.
4. **Đỉnh tải Nộp bài & Tự động chốt bài hết giờ (400–500 submits):**
   - Hàm `finalizeAttempt` khóa dòng bằng `SELECT ... FROM exam_attempts WHERE id = $1 FOR UPDATE`. Nếu `status <> 'in_progress'`, trả kết quả cũ ngay (Idempotent).
   - **Cơ chế Auto-Expire 3 lớp (không bỏ sót bài khi SV tắt máy):**
     1. Client tự gọi `/submit` khi đồng hồ về `00:00`.
     2. Netlify Scheduled Function (`cron-auto-finalize`, chạy mỗi 1 phút) quét các `exam_attempts` có `status = 'in_progress' AND expires_at <= NOW() - INTERVAL '5 seconds'` để tự động chấm điểm hàng loạt (batch giới hạn 100 bài/lượt tránh timeout).
     3. Lazy finalization khi Admin đóng kỳ thi (`Completed`), xem Dashboard hoặc khi SV mở lại trang sau khi đã quá giờ.

### 5.2. Tối ưu Dashboard Admin dưới tải
- Admin Dashboard dùng **Polling mỗi 5 giây** (có thể tạm dừng khi tab Admin không active) gọi `/api/admin/plans/:id/dashboard`.
- Truy vấn thống kê tổng hợp bằng SQL `COUNT(*) FILTER (WHERE ...)` trên bảng `exam_attempts` đã đánh index `(exam_plan_id, status)`, chỉ mất `< 15ms`, không load toàn bộ `attempt_answers` trong lúc kỳ thi đang diễn ra.

---

## 6. Kiến trúc CI/CD & Quản lý Môi trường (GitHub + Netlify)

| Môi trường | Nhánh Git | Database | Mục đích |
| :--- | :--- | :--- | :--- |
| **Local Dev** | `feature/*` | Local / Dev Neon Branch | Phát triển & chạy Unit/Integration tests |
| **Preview / Staging** | Pull Request / `staging` | Preview DB riêng (tách biệt Prod) | Kiểm thử thực tế trên `*.netlify.app`, chạy load test 400 user giả lập |
| **Production** | `main` | Production Netlify PostgreSQL | Vận hành thi chính thức. Tuyệt đối không seed dữ liệu mẫu tự động |

**Quy trình Deploy bắt buộc:**
1. Chạy `npm run lint`, `npm run typecheck`, `npm run test`, `npm run build` thành công.
2. Chạy database migration trên nhánh Preview trước -> kiểm thử chức năng + smoke test trên URL Preview.
3. Sau khi đạt nghiệm thu mới merge vào `main` để Netlify deploy Production và chạy migration Production có kiểm soát (backup trước khi migrate).
