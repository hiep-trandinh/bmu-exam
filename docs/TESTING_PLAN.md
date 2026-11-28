# KẾ HOẠCH & KẾT QUẢ KIỂM THỬ TOÀN DIỆN (GIAI ĐOẠN 7)
**Dự án:** `KSNK-THI`  
**Tham chiếu:** [SRS.md](file:///c:/Users/Admin/OneDrive/Tài%20liệu/Máy%20tính/KSNK-THI/docs/SRS.md) (v1.1) | [API_CONTRACT.md](file:///c:/Users/Admin/OneDrive/Tài%20liệu/Máy%20tính/KSNK-THI/docs/API_CONTRACT.md)  

---

## 1. Phạm vi 5 Trụ cột Kiểm thử

| Trụ cột | Phương pháp thực hiện | Tập lệnh / File kiểm thử |
| :--- | :--- | :--- |
| **1. Nghiệp vụ (Functional)** | Unit + Handler integration tests + UAT checklist | `excel-validators.test.ts`, `excel-roundtrip.test.ts`, `plan-transitions.test.ts`, `exam-engine.test.ts` |
| **2. Bảo mật (Security)** | JWT tampering, RBAC, Zero Answer Leakage, Session Lock, Official Exam Delete Guard | `security-auth.test.ts`, `handler-integration.test.ts` |
| **3. Chịu tải 400 Users (Load)** | k6 + Node.js Concurrent Load Test trên Netlify Preview | `tests/load/k6-400-users.js`, `tests/load/node-load-test.ts` |
| **4. Phục hồi & Mất mạng (Recovery)** | Local queue merge, `client_seq` idempotency, auto-submit offline retry, reset session | `exam-recovery.test.ts`, `handler-integration.test.ts` |
| **5. Tương thích thiết bị (Cross-device)** | Kiểm tra responsive 360px–1440px trên Desktop Chrome/Edge, iOS Safari, Android Chrome | Mục 4 bên dưới |

---

## 2. Ma trận Test Tự động (Vitest + CI)

Chạy tự động qua `npm test` và GitHub Actions ([ci.yml](file:///c:/Users/Admin/OneDrive/Tài%20liệu/Máy%20tính/KSNK-THI/.github/workflows/ci.yml)):

- `excel-validators.test.ts` & `excel-roundtrip.test.ts`:
  - Giữ nguyên số `0` ở đầu MSSV (`0001234`) khi đọc file `.xlsx` thật qua `ExcelJS`.
  - Bắt lỗi thiếu cột, sai email, trùng MSSV trong file; giới hạn đúng tối đa 50 câu hỏi/đề.
- `exam-engine.test.ts`:
  - Xáo trộn đủ 50 câu và 4 đáp án không trùng/mất câu.
  - Chấm điểm chính xác thang 10 (`0,20` điểm/câu đúng), đổi đáp án trước khi nộp.
  - Đồng hồ chuẩn Server không bị lệch khi giờ máy sinh viên chạy sai 30 phút.
- `security-auth.test.ts` & `handler-integration.test.ts`:
  - Chặn `student` token truy cập API Admin và ngược lại; từ chối JWT bị sửa chữ ký.
  - Đảm bảo Cookie dùng `HttpOnly; SameSite=Lax; Secure` (trên Production).
  - Zero Answer Leakage: Payload phát đề `buildStudentQuestionsPayload` không chứa `isCorrect`/`explanation`; `GET /result` trả `403 FORBIDDEN` khi bài đang `in_progress`.
  - Khóa 2 thiết bị song song (`409 SESSION_REPLACED`), khóa lưu bài khi tạm dừng (`422 PLAN_PAUSED`).
  - Bảo vệ kỳ thi chính thức (`isTest = false`) không thể xóa ở tab Test Cleanup (`403 FORBIDDEN`).
- `exam-recovery.test.ts` & `monitor-stats.test.ts`:
  - Hợp nhất `savedAnswers` từ Server với `pending` local queue khi khôi phục phiên.
  - Tính tỷ lệ nộp bài và biểu đồ tiến độ theo mốc 5 phút.

---

## 3. Quy trình Kiểm thử Tải 400 Users trên Netlify Preview

1. Tạo một **Kế hoạch thi gắn nhãn Thử nghiệm (`is_test = true`)** trên Netlify Preview (tách biệt Database Production).
2. Import 400 tài khoản test (`TEST0001`..`TEST0400`) và bộ đề 50 câu.
3. Chạy k6 hoặc Node Load Test:
   ```bash
   BASE_URL=https://<preview-url>.netlify.app \
   PLAN_CODE=<MA_KE_HOACH_TEST> \
   PLAN_PASSWORD=<MAT_KHAU_TEST> \
   CONCURRENCY=400 \
   npm run test:load
   ```
4. **Tiêu chí Đạt (NFR-01 -> NFR-06):**
   - Tỷ lệ lỗi `5xx < 0.5%`.
   - Độ trễ p95: Đăng nhập & Nộp bài `< 2000ms`, Lưu đáp án `< 800ms`.
   - Không có 2 bản ghi `exam_attempts` trùng lặp cho cùng 1 MSSV.
   - Sau test tải, dùng tab **Xóa bài thi Test** dọn sạch dữ liệu thử nghiệm và kiểm tra `audit_logs`.

---

## 4. Checklist Kiểm thử Tương thích Thiết bị & Smoke Test Thực tế

| Thiết bị / Trình duyệt | Hạng mục kiểm tra bắt buộc | Tiêu chí đạt |
| :--- | :--- | :--- |
| **iPhone (iOS Safari 16+)** | Quét QR -> Đăng nhập -> Lưới 50 ô (5 cột/hàng) -> Chọn A/B/C/D -> Chuyển tab sang Safari/App khác -> Quay lại | Nút bấm đủ lớn (>= 40px), không vỡ ngang; cảnh báo chuyển tab hiện tức thì; hạn chế bôi đen/copy text câu hỏi. |
| **Android (Chrome Mobile)** | Bật/tắt Chế độ máy bay giữa giờ làm bài -> Chọn 5 câu khi offline -> Bật mạng lại -> Kiểm tra nút `Đã lưu` | 5 câu tự động đồng bộ không mất câu nào; F5 giữ nguyên thứ tự đề và đáp án. |
| **Desktop (Chrome / Edge 1280px+)** | Mở đồng thời 2 tab `/thi` trên cùng trình duyệt -> Kiểm tra tab 2 bị khóa | Tab 2 hiện overlay chặn ngay lập tức và ghi nhận `duplicate_tab`. |
| **Desktop Admin & Giám thị** | Import Excel SV (`0012345`), Import 50 câu, Mở thi, Giám sát 5s auto-refresh, Ghi chú vi phạm Đỏ, Gia hạn cá nhân, Xuất Excel, In | File Excel xuất ra mở bằng Microsoft Excel giữ nguyên `0012345`, điểm `0.00`, bản in A4 rõ nét. |
