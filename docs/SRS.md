# TÀI LIỆU ĐẶC TẢ YÊU CẦU PHẦN MỀM (SRS)
**Dự án:** Website Phần mềm Thi trắc nghiệm "Kiểm soát nhiễm khuẩn cơ bản dành cho học viên, sinh viên khối ngành sức khỏe" (`KSNK-THI`)  
**Giai đoạn:** Giai đoạn 1 – Phân tích SRS (Nghiệp vụ, NFR, Sơ đồ luồng, Use Case, Acceptance Criteria)  
**Phiên bản:** 1.1 (Đã chốt toàn bộ quyết định nghiệp vụ)  
**Ngôn ngữ hệ thống:** Tiếng Việt  

---

## 1. Tổng quan & Phạm vi Hệ thống

### 1.1. Mục tiêu dự án
Xây dựng hệ thống thi trắc nghiệm trực tuyến phục vụ tổ chức thi môn **Kiểm soát nhiễm khuẩn cơ bản** cho học viên, sinh viên khối ngành sức khỏe với quy mô mục tiêu **400 thí sinh thi đồng thời** trong thời lượng **45 phút / 50 câu hỏi**. Hệ thống vận hành hoàn toàn trên nền tảng **Netlify** (không cần VPS riêng hoặc Database ngoài), đảm bảo tính ổn định, bảo mật đề thi/đáp án, tự động lưu bài khi mất kết nối, giám sát hành vi thi trên trình duyệt và xuất báo cáo kết quả chuẩn xác.

### 1.2. Kiến trúc & Tech Stack chuẩn (Khóa cứng cho các giai đoạn sau)
Để đảm bảo tính nhất quán trong quá trình phát triển và bảo trì, dự án khóa cố định các công nghệ sau:

| Thành phần | Công nghệ lựa chọn | Vai trò & Ràng buộc |
| :--- | :--- | :--- |
| **Frontend & Hosting** | React + TypeScript + Vite + Tailwind CSS + 1 UI Library thống nhất (shadcn/ui + Lucide Icons) trên **Netlify Hosting** | Giao diện Thí sinh và Giao diện Quản trị tách route/quyền rõ ràng. Ngôn ngữ 100% Tiếng Việt, responsive. |
| **Backend API** | **Netlify Functions** (TypeScript / Node.js) | Xác thực, phát đề (không kèm đáp án), lưu đáp án, đồng bộ offline, chấm điểm, quản trị, xuất báo cáo. |
| **Database chính** | **Netlify Database (PostgreSQL)** | Lưu trữ toàn bộ dữ liệu giao dịch: người dùng, đề thi, câu hỏi, kế hoạch thi, phiên thi, đáp án, vi phạm, audit log. Dùng duy nhất 1 ORM/Query layer có quản lý migration theo phiên bản. |
| **Lưu trữ tệp** | **Netlify Blobs** | Lưu trữ file import/export Excel hoặc snapshot tài liệu phụ trợ (không thay thế PostgreSQL cho dữ liệu nghiệp vụ). |
| **Xử lý Excel** | Thư viện xử lý Excel thống nhất (`exceljs` hoặc `xlsx`) có lớp validation | Giữ nguyên kiểu chuỗi (`string`) cho MSSV, không làm mất số `0` ở đầu. |
| **Quản lý mã nguồn & CI/CD** | **GitHub + Netlify CI/CD** | Tách nhánh/môi trường Preview (Test/Staging) và Production. Không deploy code chưa qua kiểm thử lên Production. |

### 1.3. Nguyên tắc vận hành & Môi trường
1. **Không tự tạo dữ liệu mẫu trên Production:** Tuyệt đối không seed dữ liệu giả lên database Production.
2. **Tách biệt môi trường:** Phân tách rõ `DEV`, `PREVIEW/TEST`, `PRODUCTION` (biến môi trường và database tách biệt).
3. **Bảo mật thông tin:** Không lưu secrets/credentials trong source code.
4. **Kiểm thử thực tế:** Mọi tính năng phải được kiểm thử trên môi trường thật (`*.netlify.app` Preview) trước khi phát hành Production.

---

## 2. Tác nhân & Ma trận Phân quyền (Actors & RBAC)

| Tác nhân | Mô tả | Phạm vi quyền hạn |
| :--- | :--- | :--- |
| **Thí sinh (Student)** | Học viên/sinh viên khối ngành sức khỏe tham gia thi | Đăng nhập bằng MSSV + Mật khẩu kế hoạch thi; làm bài thi được gán (được phép đổi đáp án tùy ý trước khi nộp); lưu/đồng bộ đáp án; nộp bài; xem điểm, số câu đúng và chi tiết bài làm sau khi đã nộp để xác nhận. Không được truy cập trang Admin hay API quản trị. |
| **Giám thị (Proctor)** | Cán bộ coi thi trong phòng/ca thi | Xem Dashboard giám sát realtime của kế hoạch được phân công; theo dõi cảnh báo chuyển tab (mức vàng/đỏ); xử lý sự cố cơ bản có ghi log (cấp lại mật khẩu, reset khóa phiên khi mất máy, gia hạn cá nhân nếu được cấp quyền). |
| **Quản trị viên (Admin)** | Cán bộ phụ trách tổ chức kỳ thi | Toàn quyền: Quản lý sinh viên (Import Excel, thêm/sửa/khóa); Quản lý câu hỏi & đề thi (Import tối đa 50 câu/đề); Quản lý kế hoạch thi (Tạo, nhân bản, mở, tạm dừng, tiếp tục, đóng, lưu trữ); Thêm SV khi đang thi; Xem chi tiết bài làm; Xuất Excel/In; Xem Audit Log; Xóa bài thi thử nghiệm (theo quy định mục 3.9). |

---

## 3. Quy định Nghiệp vụ Cốt lõi (Business Rules)

### 3.1. Vòng đời & Trạng thái Kế hoạch thi (BR-01)
Mỗi kế hoạch thi (`exam_plans`) tuân theo 7 trạng thái nghiêm ngặt:

| Trạng thái | Ý nghĩa | Quyền thao tác cho phép |
| :--- | :--- | :--- |
| `Draft` | Đang soạn thảo, cấu hình đề, phòng thi, danh sách SV | Admin được sửa toàn bộ cấu hình, đề thi, danh sách SV, xóa nháp. |
| `Ready` | Đã kiểm tra đủ điều kiện (có đề hợp lệ, có >= 1 SV, có mật khẩu) | Admin xác nhận sẵn sàng hoặc quay lại `Draft` để sửa. Có thể tạo link/mã QR chờ. |
| `Scheduled` | Đã chốt lịch và sinh mã QR để SV quét truy cập cổng chờ | Admin có thể chuyển sang `In Progress` (mở đúng giờ hoặc mở sớm). |
| `In Progress` | Đang tổ chức thi | Thí sinh trong danh sách được đăng nhập và làm bài. **Khóa chỉnh sửa đề thi, bộ câu hỏi, đáp án và thời lượng chuẩn (45 phút)**. Chỉ cho phép thao tác sự cố có ghi `audit_logs`. |
| `Paused` | Tạm dừng toàn bộ kỳ thi do sự cố hệ thống/phòng thi | Admin/Giám thị kích hoạt. Đồng hồ Server tạm ngưng (`paused_at`), thí sinh thấy màn hình tạm dừng và bị khóa thao tác chọn đáp án. Khi chuyển lại `In Progress`, thời gian tạm dừng được cộng bù vào `expires_at`. |
| `Completed` | Kỳ thi đã kết thúc | Không cho phép làm bài mới. Các bài đang `in_progress` bị hệ thống tự động chốt và chấm điểm. Cho phép xem chi tiết bài làm, thống kê và xuất Excel. |
| `Archived` | Đã lưu trữ sau tổng kết | Chỉ đọc (`Read-only`). Không cho phép sửa, mở lại hay xóa bài thi. |

**Quy định xử lý tình huống trạng thái:**
- **Mở thi sớm:** Admin có quyền bật nút "Mở thi" khi kế hoạch đang ở `Ready` hoặc `Scheduled` bất cứ lúc nào trước giờ dự kiến; hệ thống ghi `audit_logs` người mở và thời điểm thực tế.
- **Đóng kỳ thi đột xuất:** Khi Admin đóng kỳ thi (`In Progress` -> `Completed`), Backend lập tức khóa toàn bộ phiên thi đang mở, lấy đáp án mới nhất đã lưu trên Server để chấm điểm và chuyển trạng thái phiên thi thành `forced_by_admin`.
- **QR Code dự thi:** Khi kế hoạch ở trạng thái `Ready` / `Scheduled` / `In Progress`, Admin có thể xuất/hiển thị mã QR chứa URL trang đăng nhập kèm `plan_code` để thí sinh quét nhanh trên thiết bị.

### 3.2. Định dạng Đề thi, Xáo trộn & Bảo mật Đáp án (BR-02)
1. **Quy mô đề thi:** Tối đa **50 câu hỏi** trắc nghiệm 1 lựa chọn đúng (4 phương án `A`, `B`, `C`, `D`) cho mỗi đề thi.
2. **Đóng băng phiên bản (Exam Snapshot):** Khi kế hoạch chuyển sang `In Progress`, hệ thống tạo bản chụp (`snapshot`) nội dung đề thi và đáp án. Mọi chỉnh sửa ngân hàng câu hỏi gốc về sau không ảnh hưởng đến kỳ thi đã/đang diễn ra.
3. **Xáo trộn ngẫu nhiên cho từng thí sinh:** Khi thí sinh bắt đầu phiên thi (`exam_attempts`), hệ thống sinh ngẫu nhiên và lưu cố định cho phiên đó:
   - Thứ tự 50 câu hỏi (`question_order`).
   - Thứ tự 4 phương án trả lời trong từng câu (`option_order`).
   - Khi thí sinh refresh hoặc đăng nhập lại, thứ tự câu hỏi và phương án phải giữ **y nguyên** như lúc bắt đầu phiên.
4. **Bảo mật đáp án tuyệt đối:** API trả đề cho trình duyệt thí sinh **chỉ chứa** nội dung câu hỏi và 4 lựa chọn đã xáo trộn; tuyệt đối không gửi `is_correct`, `correct_option`, bảng đáp án hoặc điểm từng câu về Client trước khi nộp bài.

### 3.3. Cơ chế Thời gian thi chuẩn trên Server (BR-03)
1. **Server-Authoritative Timer:** Thời lượng mặc định là **45 phút** (`2700 giây`). Thời điểm bắt đầu (`started_at`) và thời điểm hết hạn (`expires_at = started_at + 45 phút + extra_minutes + paused_duration`) do **Server** tính theo giờ UTC.
2. Đồng hồ đếm ngược trên trình duyệt chỉ là đồng hồ hiển thị tính từ `expires_at - server_now` (có bù độ lệch đồng hồ thiết bị thông qua `server_time` từ API).
3. Refresh trang, đóng mở lại trình duyệt, đổi thiết bị hoặc chỉnh giờ hệ điều hành **không** làm thay đổi thời gian còn lại.
4. Mất Internet **không** làm dừng đồng hồ (trừ trường hợp Admin chuyển toàn kế hoạch sang `Paused`).
5. **Gia hạn cá nhân:** Admin/Giám thị có thể cộng thêm phút cho một thí sinh cụ thể khi gặp sự cố kỹ thuật; bắt buộc nhập lý do và ghi `audit_logs`.
6. **Chốt giờ tự động ở Backend:** Khi hết giờ (`now >= expires_at`), dù trình duyệt của thí sinh đã tắt hoặc mất mạng, Backend từ chối lưu đáp án quá hạn (cho phép độ trễ mạng `grace_period <= 5 giây` nếu timestamp hợp lệ) và tự động chấm điểm chốt bài thi (`auto_expired`).

### 3.4. Quy tắc Tự động lưu bài & Đồng bộ khi mất Internet (BR-04)
1. **Một phiên thi chính thức:** Mỗi cặp `(exam_plan_id, student_id)` chỉ có **duy nhất 01 `exam_attempt`**. Đăng nhập lại sau khi mất mạng/sự cố là **khôi phục phiên cũ**, không tạo bài làm mới.
2. **Cơ chế lưu Local-First + Server ACK:**
   - Khi thí sinh chọn hoặc thay đổi đáp án, hệ thống lưu ngay vào bộ nhớ trình duyệt (`localStorage`/`IndexedDB` gắn khóa `attempt_id + mssv`) kèm số thứ tự thao tác tăng dần `client_seq` và `client_updated_at`, đồng thời gọi API `POST /answers` lên Server.
   - Server kiểm tra phiên hợp lệ, chưa hết giờ, chưa nộp bài -> lưu PostgreSQL -> trả về `ACK` + timestamp.
   - Giao diện luôn hiển thị 1 trong 4 trạng thái rõ ràng: `Đã lưu` | `Đang đồng bộ` | `Chưa đồng bộ` | `Lỗi lưu`.
   - Nếu mất Internet: đáp án mới vẫn giữ trong hàng đợi local (`Chưa đồng bộ`). Khi có mạng trở lại (hoặc thí sinh bấm "Đồng bộ ngay"), hệ thống tự động gửi hàng đợi các câu chưa có `ACK` lên Server.
3. **Quy tắc đổi đáp án & xử lý cập nhật trùng:**
   - **Cho phép đổi đáp án tùy ý:** Trước khi nộp bài (và còn trong thời gian làm bài), thí sinh có quyền thay đổi đáp án của bất kỳ câu hỏi nào (ví dụ từ A sang B); hệ thống cập nhật đáp án mới nhất theo `client_seq` tăng dần.
   - **Chống ghi đè ngược khi đồng bộ trùng:** Khi phát sinh các gói tin retry đến trễ hoặc trùng lặp từ mạng (`client_seq` nhỏ hơn hoặc bằng bản ghi đã được Server xác nhận), Server xử lý idempotent và giữ nguyên đáp án hợp lệ trước đó, không để request trễ ghi đè ngược lựa chọn mới hơn của thí sinh.
4. **Khôi phục sau Refresh / Đóng trình duyệt / Đổi máy:**
   - Khi thí sinh đăng nhập lại, Client tải lại trạng thái phiên thi từ Server (thứ tự 50 câu, các đáp án đã `ACK`, thời gian còn lại).
   - Nếu đăng nhập trên cùng thiết bị: đối chiếu thêm hàng đợi local chưa đồng bộ (của đúng `attempt_id`) để đẩy nốt các câu chưa lên Server (nếu còn trong thời gian làm bài).

### 3.5. Quy tắc Chấm điểm (BR-05)
1. **Công thức chuẩn:**
   - Tổng số câu mặc định: `50` | Điểm tối đa: `10,00`.
   - Điểm mỗi câu đúng: `+0,20` điểm (`max_score / total_questions`).
   - Câu trả lời sai: `0` điểm | Câu bỏ trống: `0` điểm.
   - Làm tròn đến **2 chữ số thập phân** (ví dụ: đúng 40/50 -> `8,00`; đúng 37/50 -> `7,40`).
2. **Xử lý ở Backend & Xác nhận kết quả:** Toàn bộ phép chấm điểm chạy 1 lần duy nhất tại Backend trong transaction nộp bài dựa trên `exam_snapshot`. Nộp bài là thao tác **idempotent** (gửi request nộp 2 lần không tạo 2 kết quả hoặc cộng điểm 2 lần). Sau khi bài thi đã chuyển sang trạng thái đã nộp, cả **Thí sinh** và **Admin/Giám thị** đều xem được kết quả tổng hợp (điểm, số câu đúng/sai/bỏ trống) và chi tiết đáp án từng câu để đối soát xác nhận.

### 3.6. Giám sát hành vi thi, Chống mở 2 tab & Giới hạn thực tế trên Web (BR-06)
1. **Nguyên tắc trung thực kỹ thuật:** Vì phần mềm chạy trên trình duyệt Web tiêu chuẩn, hệ thống **không cam kết** chặn tuyệt đối ở cấp hệ điều hành các hành vi: chụp màn hình vật lý/OS, chia đôi màn hình ở mức OS, mở ứng dụng khác ngoài trình duyệt, hay công cụ AI tích hợp cấp OS trên iOS/Android. Thay vào đó, hệ thống áp dụng tối đa các biện pháp giám sát và ngăn chặn khả thi trên trình duyệt.
2. **Chống mở 2 tab / 2 thiết bị song song:**
   - **Cùng trình duyệt/thiết bị:** Dùng `BroadcastChannel` + `localStorage` lock để phát hiện tab thi thứ 2 mở cùng lúc -> lập tức khóa tab phụ (hoặc hiển thị màn hình cảnh báo chặn thao tác) và ghi nhận sự kiện.
   - **Khác thiết bị / trình duyệt ẩn danh:** Backend cấp duy nhất 1 `active_session_token` cho mỗi `exam_attempt`. Mọi request mang token cũ sẽ bị từ chối (`409 SESSION_REPLACED`), buộc phiên trước dừng lại nếu sinh viên đăng nhập ở nơi khác.
3. **Giám sát chuyển tab:**
   - Chỉ áp dụng sự kiện **chuyển tab** (`document.visibilitychange` khi `document.visibilityState === 'hidden'`), **không áp dụng thời gian chờ mặc định** (không trì hoãn/debounce theo giây) và không bắt sự kiện phụ như `window.blur` hay `fullscreenchange`.
   - Ngay khi tab thi chuyển sang trạng thái ẩn (`hidden`), hệ thống ghi nhận ngay **01 lần vi phạm** cho lượt chuyển tab đó (chỉ ghi nhận lần tiếp theo sau khi thí sinh đã quay lại tab `visible`).
   - **Ngưỡng cảnh báo:**
     - **Lần 1:** Hiển thị cảnh báo màu vàng + viền đỏ nhấp nháy quanh màn hình thi của thí sinh; ghi log vi phạm lần 1 lên Dashboard Admin/Giám thị.
     - **Lần 2 trở đi:** Hiển thị cảnh báo đỏ nghiêm trọng trên màn hình thi; dòng thông tin sinh viên trên Dashboard Admin/Giám thị chuyển **trạng thái ĐỎ** nổi bật để giám thị kiểm tra và lập biên bản.
4. **Hạn chế thao tác sao chép (chống copy/AI quick-lookup mức trình duyệt):**
   - Áp dụng CSS `user-select: none`, `-webkit-user-select: none`, `-webkit-touch-callout: none` trên vùng hiển thị câu hỏi/đáp án để hạn chế bôi đen văn bản nhanh trên iPhone/mobile.
   - Chặn sự kiện `copy`, `cut`, `contextmenu` (menu chuột phải / nhấn giữ trên mobile) trong màn hình làm bài và ghi log nếu phát hiện thao tác bất thường.

### 3.7. Xử lý sự cố & Thêm tài khoản khi kỳ thi đang diễn ra (BR-07)
Khi kế hoạch ở trạng thái `In Progress`, Admin có thể xử lý 3 tình huống sự cố cho sinh viên mà **tuyệt đối không làm reset đồng hồ, mất đáp án, đổi đề hoặc đăng xuất các thí sinh đang thi khác**:
1. **SV chưa có tài khoản trong hệ thống:** Tạo mới tài khoản SV + gán thẳng vào kế hoạch đang diễn ra + cấp mật khẩu thi (hoặc dùng mật khẩu kế hoạch).
2. **SV đã có tài khoản nhưng thiếu trong kế hoạch:** Gán trực tiếp `student_id` vào `exam_plan_students` của kế hoạch đang thi.
3. **SV đã thuộc kế hoạch nhưng lỗi đăng nhập/kẹt phiên:** Cấp lại mật khẩu cá nhân (hoặc cho dùng mật khẩu mới) và/hoặc giải phóng khóa phiên thiết bị cũ (`reset_session_lock`) để SV đăng nhập lại tiếp tục bài làm cũ. Mọi thao tác phải ghi `audit_logs`.

### 3.8. Chuẩn hóa Import Excel (BR-08)
1. **Import Danh sách Sinh viên:**
   - Cột chuẩn: `MSSV` (bắt buộc, kiểu chuỗi, giữ nguyên số `0` ở đầu), `Họ và tên` (bắt buộc), `Lớp` (tùy chọn/khuyến nghị), `Email` (tùy chọn).
   - Quy trình bắt buộc: Upload file -> Parse & Validate -> Hiển thị **Bảng Preview** (phân loại rõ: *Hợp lệ / Trùng MSSV / Thiếu dữ liệu hoặc Sai định dạng*) -> Admin chọn xác nhận Import -> Ghi DB & xuất báo cáo kết quả import. Không ghi đè dữ liệu điểm/bài thi cũ khi cập nhật thông tin SV.
2. **Import Câu hỏi (Tối đa 50 câu / file đề):**
   - Cột chuẩn: `STT` (1..50, không trùng), `Nội dung câu hỏi` (không trống), `A`, `B`, `C`, `D` (đủ 4 lựa chọn không trống), `Đáp án đúng` (chỉ nhận `A`/`B`/`C`/`D`, không phân biệt hoa thường).
   - Kiểm tra: câu trùng nội dung trong file, ký tự lỗi, thiếu đáp án, vượt quá 50 câu -> Hiển thị **Bảng Preview** chi tiết từng dòng lỗi để Admin xử lý trước khi lưu.

### 3.9. Quản lý Xóa bài thi thử nghiệm (BR-09)
- Tab **"Xóa bài thi thử nghiệm"** được giữ trên cả môi trường `DEV`/`PREVIEW` và `PRODUCTION` để phục vụ kiểm thử vận hành thực tế.
- **Ràng buộc bắt buộc trên Production:**
  1. **Chỉ xóa được các kỳ thi gắn nhãn thử nghiệm (`is_test = true`):** Hệ thống khóa cứng ở cả giao diện và Backend API đối với mọi kế hoạch thi chính thức (`is_test = false`) hoặc đã `Archived`.
  2. Chỉ tài khoản có quyền `Admin` thực hiện.
  3. Yêu cầu xác nhận 2 bước (nhập lại mã kế hoạch/từ khóa xác nhận) và **bắt buộc nhập Lý do xóa**.
  4. Thực hiện **xóa mềm (`soft delete`)** kèm ghi đầy đủ `audit_logs` để đảm bảo truy vết.

---

## 4. Sơ đồ Luồng Hệ thống

### 4.1. Sơ đồ Trạng thái Kế hoạch thi
```mermaid
stateDiagram-v2
    [*] --> Draft : Admin tạo kế hoạch mới
    Draft --> Ready : Đủ đề thi + SV + mật khẩu
    Ready --> Draft : Admin chỉnh sửa lại
    Ready --> Scheduled : Chốt lịch & sinh QR dự thi
    Ready --> InProgress : Admin mở thi ngay (mở sớm)
    Scheduled --> InProgress : Tới giờ mở / Admin bật mở thi
    InProgress --> Paused : Admin/Giám thị tạm dừng sự cố
    Paused --> InProgress : Tiếp tục thi (cộng bù thời gian)
    InProgress --> Completed : Hết giờ / Admin đóng kỳ thi
    Paused --> Completed : Admin kết thúc kỳ thi
    Completed --> Archived : Tổng kết & lưu trữ (Read-only)
    Archived --> [*]
```

### 4.2. Sơ đồ Luồng Thi, Tự động lưu & Khôi phục mất kết nối (Thí sinh)
```mermaid
sequenceDiagram
    autonumber
    actor SV as Thí sinh (Browser)
    participant Local as Local Storage/Queue
    participant API as Netlify Functions
    participant DB as PostgreSQL

    SV->>API: Đăng nhập (MSSV + Mật khẩu kế hoạch)
    API->>DB: Kiểm tra tài khoản, kế hoạch In Progress, active_session
    alt Lần đầu vào thi
        API->>DB: Tạo 1 exam_attempt + Xáo trộn 50 câu & 4 đáp án
    else Đăng nhập lại (Mất mạng / Đổi máy)
        API->>DB: Khóa session cũ, cập nhật session_token mới, lấy attempt cũ
    end
    API-->>SV: Trả đề thi (không đáp án đúng), thời gian còn lại, đáp án đã ACK

    loop Trong thời gian làm bài (45 phút)
        SV->>Local: Chọn hoặc đổi đáp án câu X -> Lưu local kèm client_seq (status: Đang đồng bộ)
        alt Có Internet
            Local->>API: POST /save-answer (attempt_id, question_id, option, client_seq)
            API->>DB: Kiểm tra expires_at & cập nhật nếu client_seq mới hơn (bỏ qua retry cũ)
            API-->>Local: 200 ACK (status: Đã lưu)
        else Mất Internet
            Local-->>SV: Giữ đáp án trong hàng đợi (status: Chưa đồng bộ)
        end
    end

    Note over SV,API: Khi có Internet trở lại
    Local->>API: Đồng bộ hàng đợi đáp án chưa ACK
    API->>DB: Validate thời gian & lưu hợp lệ
    API-->>Local: Cập nhật status: Đã lưu

    alt SV bấm Nộp bài hoặc Hết 45 phút
        SV->>API: POST /submit (hoặc Backend tự chốt khi hết giờ)
        API->>DB: Chấm điểm theo exam_snapshot, lưu kết quả (Idempotent)
        API-->>SV: Hiển thị Tên SV, MSSV, Điểm, Số câu đúng/50 & Chi tiết xác nhận bài làm
    end
```

### 4.3. Sơ đồ Luồng Quản trị Kỳ thi & Import Excel (Admin)
```mermaid
flowchart TD
    A["Admin đăng nhập"] --> B{"Chọn nghiệp vụ"}
    B -->|"Quản lý SV"| C1["Upload Excel SV"] --> C2["Validate MSSV chuỗi, trùng, thiếu"] --> C3["Preview danh sách SV"] --> C4["Xác nhận lưu DB"]
    B -->|"Quản lý Đề thi"| D1["Upload Excel <= 50 câu"] --> D2["Validate đủ A/B/C/D, đáp án đúng"] --> D3["Preview bộ câu hỏi"] --> D4["Lưu đề thi"]
    B -->|"Kế hoạch thi"| E1["Tạo kế hoạch: Chọn đề, DS SV, Phòng, 45 phút, Mật khẩu"] --> E2["Kiểm tra Ready / Sinh QR"] --> E3["Mở thi (In Progress)"]
    E3 --> F1["Dashboard giám sát Realtime"]
    F1 --> F2["Theo dõi SV đang thi / đã nộp / mất kết nối"]
    F1 --> F3["Tab cảnh báo chuyển tab (Vàng lần 1 / Đỏ lần 2)"]
    F1 --> F4["Xử lý sự cố: Thêm SV / Reset mật khẩu / Gia hạn"]
    E3 --> G1["Đóng kỳ thi (Completed)"] --> G2["Xem chi tiết bài làm & Xuất Excel / In"]
```

### 4.4. Sơ đồ Thực thể Quan hệ Tổng quan (Conceptual ERD)
```mermaid
erDiagram
    users ||--o{ exam_plan_students : "được gán vào"
    users ||--o{ exam_attempts : "thực hiện"
    users ||--o{ audit_logs : "thực hiện thao tác"
    exams ||--|{ questions : "chứa tối đa 50"
    questions ||--|{ question_options : "có 4 lựa chọn"
    exams ||--o{ exam_plans : "được dùng trong"
    exam_plans ||--o{ exam_plan_students : "gồm danh sách"
    exam_plans ||--o{ exam_attempts : "tạo ra"
    exam_attempts ||--o{ attempt_answers : "lưu các câu trả lời"
    exam_attempts ||--o{ exam_violations : "ghi nhận vi phạm"
```

---

## 5. Đặc tả Use Cases

### Nhóm A: Use Cases Thí sinh (User Portal)

#### UC-01: Đăng nhập vào phòng thi & Khôi phục phiên
- **Tác nhân:** Thí sinh.
- **Tiền điều kiện:** Kế hoạch thi đang ở trạng thái `In Progress`; thí sinh có tài khoản thuộc kế hoạch thi.
- **Luồng chính:**
  1. Thí sinh mở trang thi (hoặc quét mã QR của kế hoạch thi) -> nhập `MSSV` và `Mật khẩu kế hoạch thi`.
  2. Hệ thống gửi thông tin lên Backend xác thực, kiểm tra trạng thái kế hoạch (`In Progress`) và quyền dự thi của MSSV.
  3. Nếu hợp lệ và chưa có bài thi: hiển thị màn hình thông tin thí sinh, quy chế thi (50 câu / 45 phút) và nút **"Bắt đầu làm bài"**.
  4. Thí sinh bấm "Bắt đầu làm bài" -> Server tạo `exam_attempt`, sinh bộ đề xáo trộn và bắt đầu tính giờ `45 phút` -> chuyển vào màn hình làm bài.
- **Luồng thay thế / Ngoại lệ:**
  - *Sai MSSV/Mật khẩu hoặc chưa đến giờ mở thi:* Hiển thị thông báo Tiếng Việt rõ ràng (không tiết lộ thông tin nhạy cảm).
  - *Thí sinh đã có `exam_attempt` ở trạng thái `in_progress` (do rớt mạng/refresh/đổi thiết bị):* Server khóa `session_token` cũ, cấp token mới, khôi phục đúng thứ tự 50 câu, các đáp án đã `ACK` và thời gian còn lại theo đồng hồ Server.
  - *Thí sinh đã nộp bài (`submitted`/`auto_expired`):* Không cho thi lại, chuyển sang màn hình xem kết quả đã nộp.

#### UC-02: Làm bài thi trắc nghiệm & Điều hướng 50 câu hỏi
- **Tác nhân:** Thí sinh.
- **Tiền điều kiện:** Đang trong `exam_attempt` hợp lệ, kế hoạch ở trạng thái `In Progress`.
- **Luồng chính:**
  1. Màn hình hiển thị: Header (Tên SV, MSSV, đồng hồ đếm ngược từ 45:00, trạng thái lưu bài), Bảng điều hướng **50 ô số (1–50)**, Vùng hiển thị **từng câu hỏi 1** kèm 4 lựa chọn A/B/C/D, nút **"Câu trước"** và **"Câu tiếp"**.
  2. Thí sinh chọn ô số bất kỳ hoặc bấm "Câu tiếp"/"Câu trước" để di chuyển giữa các câu.
  3. Khi thí sinh chọn 1 đáp án, ô số tương ứng lập tức **đổi màu** (nhận biết đã trả lời) và kích hoạt luồng Auto-save (UC-03).
- **Luồng ngoại lệ:**
  - Nếu kế hoạch chuyển sang `Paused`: Màn hình phủ lớp thông báo "Kỳ thi đang tạm dừng bởi Giám thị", đồng hồ tạm dừng, khóa thao tác chọn đáp án.

#### UC-03: Tự động lưu & Đồng bộ đáp án khi mất Internet
- **Tác nhân:** Hệ thống Client & Backend.
- **Luồng chính:**
  1. Thí sinh chọn đáp án -> lưu ngay vào Local Storage -> hiển thị trạng thái `Đang đồng bộ`.
  2. Gọi API lưu đáp án -> Server xác thực thời gian & lưu DB -> trả `200 OK` -> UI chuyển sang `Đã lưu`.
- **Luồng ngoại lệ:**
  - *Mất kết nối Internet hoặc API timeout:* UI hiển thị cảnh báo nhẹ trạng thái `Chưa đồng bộ` (nhưng vẫn cho làm tiếp các câu khác và giữ đáp án trong local).
  - *Kết nối phục hồi:* Client tự động đẩy hàng đợi các câu chưa đồng bộ lên Server theo thứ tự. Server áp dụng quy tắc kiểm tra thời hạn và ghi nhận đáp án hợp lệ.

#### UC-04: Phát hiện & Cảnh báo chuyển tab / mở 2 tab song song
- **Tác nhân:** Hệ thống Client, Thí sinh, Giám thị.
- **Luồng chính:**
  1. Khi phát hiện sự kiện chuyển tab (`document.visibilitychange` chuyển sang `hidden`, ghi nhận ngay lập tức không chờ ngưỡng thời gian) hoặc mở tab thi thứ 2 song song:
  2. Client hiển thị **tab cảnh báo** và **viền đỏ xung quanh màn hình**; đồng thời gửi API ghi nhận sự kiện vào `exam_violations`.
  3. Lần 1: Cảnh báo nhắc nhở (màu vàng/viền đỏ). Lần 2 trở đi: Cảnh báo đỏ nghiêm trọng và đánh dấu đỏ trên Dashboard Admin.
  4. Nếu là tab thứ 2 mở song song trên cùng thiết bị/trình duyệt -> khóa tab mới mở, chỉ giữ 1 màn hình thi duy nhất.

#### UC-05: Nộp bài chủ động & Tự động nộp bài khi hết giờ
- **Tác nhân:** Thí sinh / Hệ thống.
- **Luồng chính:**
  1. *Chủ động nộp:* Thí sinh bấm **"Nộp bài"** -> Hệ thống hiển thị hộp thoại xác nhận (báo rõ số câu đã làm / chưa làm, nhắc đồng bộ nếu còn câu `Chưa đồng bộ`) -> Xác nhận nộp.
  2. *Hết giờ (00:00):* Đồng hồ về 0 -> Client tự động đồng bộ nốt local queue và gọi API nộp bài. Nếu Client mất mạng, Backend vẫn tự chốt bài tại `expires_at`.
  3. Backend chấm điểm (thang 10, `0,2 điểm/câu đúng`) và lưu kết quả.
  4. Màn hình kết quả hiển thị cho thí sinh xác nhận: **Họ tên thí sinh, MSSV, Điểm số (làm tròn 2 chữ số), Số câu trả lời đúng / Tổng số câu (ví dụ: 42/50)**, thời điểm nộp bài và **chi tiết từng câu** (phương án đã chọn, đáp án đúng, Đúng/Sai/Bỏ trống).

---

### Nhóm B: Use Cases Quản trị viên & Giám thị (Admin Portal)

#### UC-06: Quản lý & Import danh sách Sinh viên từ Excel
- **Tác nhân:** Admin.
- **Luồng chính:**
  1. Admin tải file mẫu Excel hoặc chọn file Excel danh sách SV (`MSSV`, `Họ và tên`, `Lớp`, `Email`).
  2. Hệ thống đọc file, giữ nguyên `MSSV` dạng chuỗi, kiểm tra trùng lặp và thiếu dữ liệu -> hiển thị màn hình **Preview** phân loại Hợp lệ / Trùng / Lỗi.
  3. Admin xác nhận Import -> Hệ thống lưu DB và cho phép tải báo cáo các dòng lỗi (nếu có).
  4. Admin có thể thêm/sửa thủ công, tìm kiếm theo MSSV/tên, khóa/mở khóa tài khoản, cấp lại mật khẩu.

#### UC-07: Quản lý Ngân hàng câu hỏi & Import Đề thi từ Excel (tối đa 50 câu)
- **Tác nhân:** Admin.
- **Luồng chính:**
  1. Admin tạo đề thi mới và chọn Import Excel (hoặc nhập/sửa thủ công từng câu).
  2. Hệ thống kiểm tra cấu trúc (`STT`, `Nội dung`, `A`, `B`, `C`, `D`, `Đáp án đúng`), giới hạn tối đa **50 câu**, kiểm tra thiếu đáp án/trùng câu hỏi -> hiển thị **Preview**.
  3. Admin kiểm tra lại từng câu trên giao diện Preview và xác nhận lưu đề thi.

#### UC-08: Tạo, Nhân bản & Quản lý vòng đời Kế hoạch thi
- **Tác nhân:** Admin.
- **Luồng chính:**
  1. Admin tạo kế hoạch thi: nhập tên kế hoạch, phòng thi, thời gian thi (`45 phút`), thời gian mở dự kiến, chọn đề thi, chọn/import danh sách sinh viên, bấm **Sinh mật khẩu thi** cho toàn bộ tài khoản trong kế hoạch.
  2. Hệ thống kiểm tra đủ điều kiện -> chuyển `Draft` -> `Ready` -> `Scheduled`, sinh mã QR / đường dẫn dự thi.
  3. Admin có thể **Nhân bản** một kế hoạch cũ để tổ chức ca thi mới cho danh sách sinh viên đã có tài khoản trước đó.
  4. Admin bật/tắt trạng thái mở thi (`In Progress`), tạm dừng (`Paused`), tiếp tục, hoặc kết thúc (`Completed`).

#### UC-09: Giám sát kỳ thi Realtime & Tab Cảnh báo vi phạm
- **Tác nhân:** Admin, Giám thị.
- **Luồng chính:**
  1. Mở Dashboard của kế hoạch đang `In Progress`: hiển thị các thẻ KPI (Tổng SV trong kế hoạch, Đã đăng nhập, Đang thi, Đã nộp bài, Chưa nộp, Mất kết nối/Chưa đồng bộ, Có vi phạm).
  2. Mở **Tab Cảnh báo vi phạm**: liệt kê các thí sinh chuyển tab theo thời gian thực (MSSV, Họ tên, Lần vi phạm, Loại sự kiện, Thời điểm).
  3. Thí sinh vi phạm **lần 1** hiển thị cảnh báo vàng; từ **lần 2 trở đi** hiển thị nền/chữ **ĐỎ** nổi bật kèm nút đánh dấu "Đã lập biên bản / Ghi chú giám thị".

#### UC-10: Xử lý sự cố khi đang thi (Thêm SV, Cấp lại mật khẩu, Đồng bộ, Gia hạn)
- **Tác nhân:** Admin / Giám thị.
- **Luồng chính:**
  1. **Thêm SV đang thi:** Admin nhập MSSV/Họ tên (hệ thống tự nhận diện 3 trường hợp tại mục 3.7: tạo mới hoàn toàn / gán SV cũ vào kế hoạch / xử lý SV đã có trong kế hoạch) mà không gián đoạn thí sinh khác.
  2. **Cấp lại mật khẩu / Mở khóa phiên:** Admin reset mật khẩu cho SV bị sai/quên hoặc giải phóng khóa phiên nếu SV hỏng máy phải đổi thiết bị.
  3. **Đồng bộ đáp án khi SV rớt mạng:** Xem trạng thái đồng bộ của SV; khi SV đăng nhập lại trên thiết bị mới/cũ, hệ thống khôi phục phiên thi cũ; Admin có thể kiểm tra nhật ký đáp án đã lưu của phiên đó.
  4. **Gia hạn cá nhân:** Nhập số phút gia hạn + lý do -> Server cập nhật `expires_at` cho riêng `exam_attempt` đó và lưu `audit_logs`.

#### UC-11: Tra cứu kết quả, Xem chi tiết bài làm & Xuất Excel / In
- **Tác nhân:** Admin.
- **Luồng chính:**
  1. Sau khi thí sinh nộp bài hoặc kết thúc kỳ thi, Admin lọc danh sách kết quả theo **Họ tên, MSSV, Trạng thái, Khoảng điểm, Số lần vi phạm**.
  2. Bảng tổng hợp hiển thị: `MSSV`, `Họ tên`, `Trạng thái`, `Số câu đúng`, `Sai`, `Bỏ trống`, `Điểm (thang 10)`, `Số lần vi phạm`.
  3. Bấm vào từng thí sinh để mở **Màn hình Chi tiết bài thi**: xem danh sách 50 câu, phương án thí sinh chọn, đáp án đúng của đề và kết quả Đúng/Sai/Bỏ trống.
  4. Bấm **Xuất Excel** (tải file `.xlsx` giữ nguyên định dạng MSSV chuỗi và điểm 2 chữ số thập phân) hoặc **In trực tiếp** (layout chuẩn trang A4 có chữ ký giám thị/đơn vị).

#### UC-12: Xóa bài thi thử nghiệm (Test Data Management)
- **Tác nhân:** Admin.
- **Luồng chính:**
  1. Truy cập tab riêng **"Xóa bài thi thử nghiệm"** (hoạt động trên cả Preview/Test và Production).
  2. Hệ thống lọc và chỉ cho phép thao tác với các kế hoạch thi được gắn nhãn thử nghiệm (`is_test = true`); chặn hoàn toàn các kỳ thi chính thức (`is_test = false`) hoặc đã `Archived`.
  3. Admin chọn bài thi/lượt thi test -> nhập lý do xóa -> xác nhận 2 bước -> Hệ thống thực hiện soft delete và lưu `audit_logs`.

---

## 6. Chuẩn Dữ liệu & Kiến trúc Database đề xuất

### 6.1. Bảng dữ liệu PostgreSQL cốt lõi
1. `users`: `id`, `mssv` (unique, varchar), `full_name`, `class_name`, `email`, `role` (`admin`/`proctor`/`student`), `password_hash`, `is_active`, `created_at`, `deleted_at`.
2. `exams`: `id`, `title`, `description`, `total_questions` (default 50), `max_score` (default 10.00), `version`, `status`, `created_by`, `created_at`, `deleted_at`.
3. `questions`: `id`, `exam_id`, `order_index`, `content`, `explanation`, `created_at`, `deleted_at`.
4. `question_options`: `id`, `question_id`, `option_key` (`A`/`B`/`C`/`D`), `content`, `is_correct`.
5. `exam_plans`: `id`, `plan_code` (unique), `name`, `is_test` (boolean, default `false` — gắn nhãn kỳ thi thử nghiệm), `exam_id`, `exam_snapshot` (jsonb — đóng băng khi `In Progress`), `room_name`, `duration_minutes` (45), `scheduled_start_at`, `actual_start_at`, `paused_at`, `paused_total_seconds`, `plan_password_hash`, `status` (`draft`, `ready`, `scheduled`, `in_progress`, `paused`, `completed`, `archived`), `created_by`, `created_at`, `deleted_at`.
6. `exam_plan_students`: `id`, `exam_plan_id`, `student_id`, `override_password_hash` (nếu cấp lại riêng), `added_during_exam` (boolean), `created_at` — **Unique `(exam_plan_id, student_id)`**.
7. `exam_attempts`: `id`, `exam_plan_id`, `student_id`, `active_session_token`, `question_order` (jsonb), `option_orders` (jsonb), `started_at`, `expires_at`, `extra_minutes`, `submitted_at`, `submission_type` (`manual`, `auto_expired`, `forced_by_admin`), `status` (`in_progress`, `submitted`, `auto_expired`, `forced_by_admin`), `correct_count`, `wrong_count`, `blank_count`, `score` (`NUMERIC(5,2)`), `violation_count`, `last_sync_at`, `deleted_at` — **Unique `(exam_plan_id, student_id)` (khi `deleted_at IS NULL`)**.
8. `attempt_answers`: `id`, `attempt_id`, `question_id`, `selected_option_id`, `client_seq`, `client_updated_at`, `server_saved_at` — **Unique `(attempt_id, question_id)`**.
9. `exam_violations`: `id`, `attempt_id`, `exam_plan_id`, `student_id`, `event_type` (`tab_switch`, `duplicate_tab`, `copy_attempt`), `violation_number`, `occurred_at`, `proctor_note`, `created_at`.
10. `audit_logs`: `id`, `actor_id`, `action`, `target_type`, `target_id`, `reason`, `metadata` (jsonb), `created_at`.

### 6.2. Chỉ mục (Indexes) & Chính sách Bảo toàn dữ liệu
- Index bắt buộc trên: `users(mssv)`, `exam_plans(status, plan_code)`, `exam_plan_students(exam_plan_id, student_id)`, `exam_attempts(exam_plan_id, status)`, `attempt_answers(attempt_id)`, `exam_violations(exam_plan_id, student_id, occurred_at)`.
- **Soft Delete:** Sử dụng cột `deleted_at` cho dữ liệu chính, không xóa vật lý bài thi/kết quả chính thức.
- **Backup & Retention:** Thiết lập chính sách backup PostgreSQL định kỳ trước và ngay sau mỗi kỳ thi lớn; lưu trữ dữ liệu kỳ thi tối thiểu theo quy định đào tạo của đơn vị.

---

## 7. Yêu cầu Phi chức năng (NFR)

### 7.1. Hiệu năng & Chịu tải (Performance & Concurrency)
| Mã NFR | Hạng mục | Chỉ tiêu yêu cầu & Kiểm thử nghiệm thu |
| :--- | :--- | :--- |
| **NFR-01** | Tải đồng thời mục tiêu | Hệ thống chịu tải tối thiểu **400 phiên thi đồng thời** (đăng nhập, nhận đề, auto-save, nộp bài) trên hạ tầng Netlify Functions + PostgreSQL. |
| **NFR-02** | Đỉnh tải Đăng nhập & Phát đề | Mô phỏng **400 thí sinh đăng nhập & bắt đầu thi trong cửa sổ 2–3 phút**: tỷ lệ lỗi `5xx < 0.5%`, thời gian phản hồi p95 `< 2.0 giây`. |
| **NFR-03** | Tải Lưu đáp án (Auto-save) | Không làm mất bất kỳ đáp án nào đã trả mã `200 ACK`. Thời gian phản hồi p95 `< 800ms` dưới tải bình thường. |
| **NFR-04** | Đỉnh tải Nộp bài cuối giờ | Mô phỏng **400–500 thí sinh nộp bài đồng loạt** cuối giờ: không phát sinh lỗi trùng bài nộp, không deadlock DB, 100% bài được chấm chính xác. |
| **NFR-05** | Dashboard Admin dưới tải | Admin mở Dashboard theo dõi và tab cảnh báo khi có 400 SV đang thi không gây suy giảm hiệu năng API của thí sinh (tối ưu query/index & chu kỳ refresh hợp lý). |
| **NFR-06** | Kết nối Database | Sử dụng connection pooling phù hợp với serverless Netlify Functions; không vượt ngưỡng kết nối tối đa của PostgreSQL khi có spike request. |

### 7.2. Độ tin cậy & Khả năng khôi phục (Reliability & Recovery)
- **NFR-07 (Khôi phục mất kết nối):** 100% bài thi trong các kịch bản test mất mạng / đóng trình duyệt / đổi thiết bị phải khôi phục đúng phiên thi cũ, đúng bộ câu đã xáo trộn, đúng đáp án đã lưu và đúng thời gian còn lại.
- **NFR-08 (Tính toàn vẹn điểm số):** 100% trường hợp chấm điểm lại hoặc đối soát thủ công khớp tuyệt đối với kết quả Backend (`0` sai lệch).

### 7.3. Bảo mật (Security)
- **NFR-09 (Bảo mật đề & đáp án):** Zero leakage — Inspect Network/DevTools/LocalStorage ở trình duyệt thí sinh không bao giờ thấy đáp án đúng trước khi nộp bài.
- **NFR-10 (Xác thực & Chống lạm dụng):** Mật khẩu lưu hash an toàn (`bcrypt`/`argon2`); API Admin kiểm tra JWT/Session + Role trên mọi route; áp dụng rate limiting cho endpoint đăng nhập; dùng parameterized queries chống SQL Injection; chống XSS/CSRF.
- **NFR-11 (Truy vết - Auditability):** Mọi thao tác Admin nhạy cảm (mở/đóng/tạm dừng kỳ thi, thêm SV đang thi, reset mật khẩu, gia hạn, xóa bài test) phải lưu bất biến trong `audit_logs`.

### 7.4. Tính khả dụng & Tương thích (Usability & Compatibility)
- **NFR-12 (Ngôn ngữ & UX/UI):** 100% giao diện Tiếng Việt chuẩn xác, tương phản cao, cỡ chữ dễ đọc trên câu hỏi dài, bảng màu y tế/giáo dục hiện đại, thân thiện trên cả Desktop (1280px+) và Mobile (360px+ như iOS Safari, Android Chrome).
- **NFR-13 (Giới hạn chống gian lận trình duyệt):** Tài liệu và giao diện giám thị ghi rõ giới hạn thực tế của web app (không cam kết chặn tuyệt đối ứng dụng ngoài/AI cấp hệ điều hành iOS/Android), tập trung ghi log minh bạch sự kiện chuyển tab (`visibilitychange`) và khóa mở 2 tab song song.
- **NFR-14 (Giám sát vận hành):** Theo dõi được tỷ lệ lỗi, độ trễ API và số lượng request thông qua logs/metrics của Netlify trong quá trình test tải và thi thật.

---

## 8. Tiêu chí Nghiệm thu (Acceptance Criteria - AC)

### AC-01: Quản lý Trạng thái Kế hoạch thi
- **Given** một kế hoạch thi mới ở trạng thái `Draft`, **When** Admin chưa gắn đề thi hoặc chưa có thí sinh, **Then** hệ thống không cho phép chuyển sang `Ready` hoặc `In Progress`.
- **Given** kế hoạch đang ở `In Progress`, **When** Admin thử sửa nội dung câu hỏi, đáp án đúng hoặc thời gian chuẩn 45 phút, **Then** hệ thống chặn thao tác và giữ nguyên `exam_snapshot`.
- **Given** kế hoạch chuyển từ `In Progress` sang `Paused` trong 3 phút rồi tiếp tục, **Then** thời gian hết hạn của các thí sinh đang thi được cộng bù đúng 3 phút và thí sinh không thể chọn đáp án trong lúc tạm dừng.
- **Given** Admin đóng kỳ thi (`Completed`), **When** còn thí sinh chưa bấm nộp, **Then** Backend tự chốt bài các thí sinh đó theo đáp án mới nhất đã lưu và tính điểm ngay.

### AC-02: Bảo mật Đáp án & Xáo trộn Đề
- **Given** 2 thí sinh A và B cùng vào 1 kế hoạch thi, **When** tải đề thi, **Then** thứ tự câu hỏi và thứ tự A/B/C/D khác nhau ngẫu nhiên, nhưng khi thí sinh A refresh trang, thứ tự của A giữ nguyên không đổi.
- **Given** thí sinh đang làm bài, **When** kiểm tra payload API trả về hoặc dữ liệu trình duyệt, **Then** không tồn tại trường đánh dấu đáp án đúng.

### AC-03: Đổi đáp án, Tự động lưu & Khôi phục khi mất mạng
- **Given** thí sinh đang làm bài ở câu 10 đã chọn đáp án A, **When** đổi sang đáp án B trước khi nộp bài, **Then** hệ thống cập nhật đáp án B (kèm `client_seq` mới hơn) và không bị request trễ trước đó ghi đè ngược về A.
- **Given** thí sinh chọn đáp án câu 10 khi đang mất mạng, **When** kiểm tra giao diện, **Then** ô số 10 đổi màu đã làm, hiển thị trạng thái `Chưa đồng bộ` và đáp án được giữ lại dù F5 trình duyệt.
- **Given** mạng kết nối lại, **When** client đồng bộ thành công với Server, **Then** trạng thái chuyển thành `Đã lưu`; nếu thí sinh đăng nhập lại từ thiết bị khác ngay sau đó, câu 10 hiển thị đúng đáp án đã lưu trên Server.

### AC-04: Thời gian thi chuẩn Server, Chấm điểm & Xem kết quả xác nhận
- **Given** thí sinh chỉnh giờ đồng hồ máy tính lùi lại 30 phút, **When** làm bài và nộp trễ quá `expires_at` của Server, **Then** đồng hồ vẫn đếm theo giờ Server và Backend từ chối cập nhật đáp án sau thời điểm `expires_at`.
- **Given** thí sinh làm đúng 37/50 câu, sai 10 câu, bỏ trống 3 câu, **When** nộp bài, **Then** cả màn hình Thí sinh sau nộp và màn hình Admin đều hiển thị điểm `7,40`, `37/50 câu đúng` kèm chi tiết đáp án từng câu để xác nhận.

### AC-05: Giám sát chuyển tab & Chống 2 tab song song
- **Given** thí sinh mở 1 tab thi và chuyển sang tab khác (sự kiện `visibilitychange` sang `hidden`) lần thứ 1, **When** quay lại tab thi, **Then** màn hình hiện viền đỏ + cảnh báo lần 1 ngay lập tức (không trễ theo ngưỡng thời gian) và Dashboard Admin ghi nhận vi phạm lần 1.
- **Given** thí sinh tiếp tục chuyển tab lần thứ 2, **Then** màn hình cảnh báo đỏ mức độ cao và dòng thí sinh trên tab Cảnh báo của Admin chuyển màu **ĐỎ**.
- **Given** thí sinh mở thêm tab thi thứ 2 trên cùng trình duyệt hoặc đăng nhập trên máy thứ 2, **Then** hệ thống khóa phiên trùng lặp, không cho làm bài song song trên 2 màn hình cùng lúc.

### AC-06: Xử lý sự cố, Import/Export Excel & Xóa bài thi thử nghiệm
- **Given** kỳ thi đang `In Progress` với 300 SV đang làm bài, **When** Admin thêm 1 SV mới (hoặc reset mật khẩu 1 SV bị lỗi), **Then** SV mới đăng nhập thi được ngay trong kế hoạch đó và 300 SV đang thi không bị ảnh hưởng thời gian hay mất đáp án.
- **Given** file Excel có MSSV `0012345` và file đề 50 câu có 1 dòng thiếu đáp án D, **When** upload Import, **Then** MSSV giữ nguyên `0012345` ở bảng Preview và file đề báo lỗi chính xác dòng thiếu đáp án trước khi cho phép lưu.
- **Given** kỳ thi đã có kết quả, **When** Admin xuất Excel và lọc theo MSSV/Họ tên, **Then** file Excel xuất ra khớp 100% với số câu đúng, điểm số và số lần vi phạm trên giao diện.
- **Given** môi trường Production có 1 kỳ thi gắn nhãn thử nghiệm (`is_test = true`) và 1 kỳ thi chính thức (`is_test = false`), **When** Admin dùng tab Xóa bài thi thử nghiệm, **Then** chỉ xóa được bài thi của kỳ thi gắn nhãn thử nghiệm (qua xác nhận 2 bước + lý do + audit log) và bị chặn hoàn toàn khi chọn kỳ thi chính thức.

### AC-07: Kiểm thử tải & Triển khai thực tế
- **Given** bản build trên Netlify Preview kết nối PostgreSQL, **When** chạy kịch bản kiểm thử tải mô phỏng 400 người dùng đồng thời (đăng nhập, lưu bài, nộp bài hàng loạt), **Then** hệ thống không phát sinh lỗi diện rộng `5xx`, không trùng bản ghi nộp bài và đáp ứng các chỉ tiêu `NFR-01` đến `NFR-06`.

---

## 9. Các Quyết định Nghiệp vụ đã Chốt (Resolved Decisions)

Các điểm cần làm rõ trước Giai đoạn 2 đã được Chủ đầu tư xác nhận chính thức như sau:

1. **Đổi đáp án khi làm bài (`BR-04`):** Sinh viên được **đổi đáp án tùy ý** trên từng câu hỏi trước khi bấm nộp bài (và còn trong thời gian thi). Cơ chế `client_seq` đảm bảo request đồng bộ trễ/trùng lặp không ghi đè ngược đáp án mới hơn.
2. **Xem kết quả xác nhận sau nộp bài (`BR-05`):** Sau khi bài thi đã hoàn tất nộp bài, **cả Sinh viên và Admin** đều xem được kết quả tổng hợp và chi tiết từng câu để xác nhận đối chiếu (trước khi nộp bài vẫn tuyệt đối bảo mật đáp án).
3. **Giám sát chuyển tab (`BR-06`):** **Không mặc định ngưỡng thời gian chờ** và **chỉ áp dụng sự kiện chuyển tab** (`visibilitychange`), kết hợp khóa 2 tab song song.
4. **Tab Xóa bài thi thử nghiệm trên Production (`BR-09`):** **Giữ tính năng trên Production**, nhưng **chỉ cho phép xóa các kỳ thi gắn nhãn thử nghiệm (`is_test = true`)**, chặn tuyệt đối các kỳ thi chính thức kèm xác nhận 2 bước, nhập lý do và ghi `audit_logs`.
