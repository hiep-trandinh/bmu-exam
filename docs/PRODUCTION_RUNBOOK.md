# SỔ TAY VẬN HÀNH & TRIỂN KHAI PRODUCTION (GIAI ĐOẠN 8)
**Dự án:** Website Thi trắc nghiệm "Kiểm soát nhiễm khuẩn cơ bản" (`KSNK-THI`)  
**Hạ tầng:** GitHub + Netlify Hosting + Netlify Functions + Netlify Database (PostgreSQL) + Netlify Blobs  

---

## 1. Cấu hình Biến môi trường & Tách biệt Môi trường

Tuyệt đối **không** dùng chung Database giữa Preview/Staging và Production, và **không** tự tạo dữ liệu mẫu trên Production.

| Biến môi trường | Netlify Preview / Staging | Netlify Production | Ghi chú |
| :--- | :--- | :--- | :--- |
| `DATABASE_URL` | Pooled URL của nhánh Preview/Test | Pooled URL của DB Production | Lấy chuỗi **Pooled** từ Netlify Database / Neon để chịu tải 400+ kết nối đồng thời |
| `JWT_SECRET` | Chuỗi ngẫu nhiên >= 32 ký tự (riêng Preview) | Chuỗi ngẫu nhiên >= 32 ký tự (riêng Production) | Không dùng chung secret giữa Preview và Production |
| `APP_ENV` | `preview` | `production` | Bật cờ `Secure` cho Cookie JWT trên Production |

---

## 2. Quy trình CI/CD & Triển khai Lần đầu

### Bước 1: Đưa source lên GitHub & Kiểm tra CI
1. Khởi tạo/Push source code lên GitHub (`staging` và `main`).
2. GitHub Actions ([ci.yml](file:///c:/Users/Admin/OneDrive/Tài%20liệu/Máy%20tính/KSNK-THI/.github/workflows/ci.yml)) tự động kiểm tra:
   - `npm run typecheck`
   - `npm run lint`
   - `npm test` (23+ unit & integration tests)
   - `npm run build`

### Bước 2: Kết nối Netlify & Chạy Database Migration
1. Kết nối repository GitHub với Netlify Site (Netlify tự đọc [netlify.toml](file:///c:/Users/Admin/OneDrive/Tài%20liệu/Máy%20tính/KSNK-THI/netlify.toml): `command = "npm run build"`, `publish = "dist"`, `functions = "netlify/functions"`).
2. Cấu hình 3 biến môi trường tại **Site configuration -> Environment variables** (tách Scope: `Deploy Previews` vs `Production`).
3. Chạy Migration tạo bảng PostgreSQL (lần đầu hoặc khi có file migration mới trong `db/migrations/`):
   ```bash
   DATABASE_URL="<POOLED_DATABASE_URL>" npm run db:migrate
   ```
4. Tạo tài khoản Admin đầu tiên (chạy 1 lần duy nhất, không dùng dữ liệu mẫu):
   ```bash
   DATABASE_URL="<POOLED_DATABASE_URL>" \
   BOOTSTRAP_ADMIN_USERNAME="admin_ksnk" \
   BOOTSTRAP_ADMIN_PASSWORD="<MatKhauManh>=8KyTu" \
   BOOTSTRAP_ADMIN_FULLNAME="Quản trị viên KSNK" \
   npm run admin:bootstrap
   ```

### Bước 3: Kiểm thử Preview & Load Test 400 Users
1. Merge code vào nhánh `staging` hoặc mở Pull Request để Netlify tạo URL Preview (`https://deploy-preview-...netlify.app`).
2. Chạy Smoke Test tự động trên Preview:
   ```bash
   BASE_URL="https://<preview-url>.netlify.app" npm run test:smoke
   ```
3. Chạy kiểm thử tải **400 user đồng thời** trên kế hoạch gắn nhãn `is_test = true` của Preview (theo [TESTING_PLAN.md](file:///c:/Users/Admin/OneDrive/Tài%20liệu/Máy%20tính/KSNK-THI/docs/TESTING_PLAN.md)):
   ```bash
   BASE_URL="https://<preview-url>.netlify.app" \
   PLAN_CODE="KSNK-TEST-01" \
   PLAN_PASSWORD="<PASS>" \
   CONCURRENCY=400 \
   npm run test:load
   ```
4. Xác nhận đạt chỉ tiêu (`5xx < 0.5%`, p95 đăng nhập/nộp `< 2s`, p95 lưu đáp án `< 800ms`) trước khi merge vào `main`.

---

## 3. Checklist Smoke Test trên Netlify Preview & Production

Chạy tự động bằng `npm run test:smoke` (hoặc workflow [post-deploy-smoke.yml](file:///c:/Users/Admin/OneDrive/Tài%20liệu/Máy%20tính/KSNK-THI/.github/workflows/post-deploy-smoke.yml)) và kiểm tra thủ công các điểm sau:

- [ ] `GET /api/health` trả về `200 OK`, `status: "healthy"`, `dbConnected: true`, đúng `latestMigration`.
- [ ] `GET /thi` và `GET /admin` tải giao diện React không lỗi console/404.
- [ ] Gọi API Admin khi chưa đăng nhập trả về `401 UNAUTHORIZED`.
- [ ] Đăng nhập Admin thành công, kiểm tra màn hình Quản lý SV, Đề thi, Kế hoạch thi, Dashboard, Nhật ký.
- [ ] Kiểm tra trên Production **không có** dữ liệu mẫu sinh viên/đề thi ảo.
- [ ] (Tùy chọn test vận hành trước kỳ thi): Tạo 1 kế hoạch gắn nhãn **Thử nghiệm (`is_test = true`)**, thi thử 1 lượt bằng điện thoại + máy tính, kiểm tra chấm điểm + xuất Excel, sau đó dọn sạch ở tab **Xóa bài thi Test**.

---

## 4. Quy trình Vận hành Ngày thi & Backup Dữ liệu

### Trước giờ thi (tối thiểu 2 giờ)
1. **Backup Database trước kỳ thi:**
   ```bash
   DATABASE_URL="<PROD_DATABASE_URL>" APP_ENV=production npm run db:backup
   ```
   *(Đồng thời kiểm tra tính năng Point-in-Time Recovery / Branch Snapshot trên Netlify Database).*
2. Import danh sách SV (kiểm tra Preview giữ nguyên số `0` đầu MSSV) và bộ đề 50 câu.
3. Tạo kế hoạch thi (`45 phút`), sinh mật khẩu thi, chuyển sang `Sẵn sàng` và in/hiển thị **Mã QR phòng thi**.

### Trong giờ thi (45 phút)
1. Admin bấm **Mở thi ngay** -> mở tab **Giám sát & Sự cố** (bật tự động làm mới 5s).
2. Theo dõi biểu đồ tiến độ, cảnh báo chậm đồng bộ (`> 2 phút`) và tab **Cảnh báo & Vi phạm** (Lần 1 Vàng, Lần 2 Đỏ để lập biên bản).
3. Nếu thí sinh gặp sự cố:
   - Thiếu tên/sai MSSV: Dùng **Thêm SV xử lý sự cố** (không ảnh hưởng SV khác).
   - Hỏng máy/mất mạng phải đổi máy: Dùng **Mở khóa / MK** để giải phóng phiên cũ, SV đăng nhập lại tiếp tục bài đang làm.
   - Bù giờ sự cố riêng: Dùng **Gia hạn** (+phút, nhập rõ lý do).

### Sau giờ thi
1. Chờ các phiên quá hạn được chốt (hoặc bấm **Kết thúc kỳ thi** để chốt toàn bộ).
2. Kiểm tra tab **Kết quả & Xuất Excel** -> tải file `.xlsx` và in bảng điểm ký xác nhận.
3. **Backup Database ngay sau khi kết thúc kỳ thi:**
   ```bash
   DATABASE_URL="<PROD_DATABASE_URL>" APP_ENV=production npm run db:backup
   ```
4. Chuyển trạng thái kế hoạch sang **Lưu trữ (`Archived`)** để khóa chỉ đọc toàn bộ dữ liệu chính thức.
