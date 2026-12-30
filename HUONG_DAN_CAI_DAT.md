# Hướng Dẫn Cập Nhật WebApp Quỳnh Mèo (V11 — Few-Shot Chuẩn Nhịp + Lọc Chính Sách Facebook)

## Điểm mới trong V11
1. **Kiểu viết thứ 5 — `Siêu ngắn gọn (1-2 dòng)` dùng Few-Shot từ đúng 2 ví dụ mẫu của bạn:**
   - Gắn trực tiếp cặp *Nội dung trích xuất → Viết lại* của cả **Ví dụ 1** (`Chất mềm mịn, dày dặn, giữ ấm tốt, thiết kế cổ tròn, bo gấu và cổ tay, lên phom cực đẹp`) và **Ví dụ 2** (`Chất mềm mại, ấm áp, thiết kế tay áo rộng, dáng áo suông dài, mix đồ nữ tính cực đẹp`) vào prompt gửi Gemini.
   - Ghi nhớ lựa chọn kiểu viết gần nhất cho mọi lần mở web sau.
2. **Bảo vệ 3 lớp chống từ vi phạm chính sách Facebook (Động vật, Tình dục, Khỏa thân, Bạo lực, Hàng giả):**
   - **Lớp 1 (Trong Prompt AI cho cả 5 kiểu viết):** Cấm tuyệt đối nhắc tên động vật/lông da động vật (*lông cừu, lông thỏ, lông vũ, da bò, da cá sấu, hình gấu/mèo/thỏ...*) và từ tình dục/khỏa thân (*sexy, gợi cảm, khỏa thân, khoe ngực, nâng ngực, vòng 1, vòng 3, xuyên thấu, hở hang...*) — tự chuyển khéo sang *chất bông mềm, da mềm cao cấp, họa tiết xinh xắn, cuốn hút, tôn dáng thanh lịch, mỏng nhẹ thoáng mát*.
   - **Lớp 2 (Hậu kiểm tự động trên máy chủ `Code.gs`):** Tự động lọc lại câu AI trả về mà vẫn bảo vệ nguyên các từ may mặc hợp lệ như `bo gấu`, `gấu áo`, `gấu quần`.
   - **Lớp 3 (Cảnh báo trực tiếp ở khung Xem trước trên WebApp):** Nếu tên sản phẩm hoặc nội dung sửa tay còn dính từ nhạy cảm Facebook, thanh cảnh báo tự hiện kèm nút **Lọc an toàn FB** 1 chạm (bỏ qua tên thương hiệu *Quỳnh Mèo* và từ *bo gấu*).

## Cách cập nhật (2 bước)
1. **Google Apps Script (`BHQM`):**
   - Mở `Mã.gs`, dán đè toàn bộ nội dung file `google-apps-script/Code.gs` trong gói V11 → bấm **Lưu (`Ctrl + S`)**.
   - Chọn hàm **`testSetup`** → bấm **Chạy** để kiểm tra tốc độ và kết quả kiểu **Siêu ngắn gọn** (đã test luôn việc tự chuyển `lông cừu` → từ an toàn và giữ nguyên `bo gấu`).
   - Bấm **Triển khai → Quản lý các mục triển khai → Sửa (cây bút) → Phiên bản mới → Triển khai** (giữ nguyên đường dẫn cũ).
2. **GitHub → Cloudflare Pages:**
   - Giải nén `webapp-quynh-meo-v11.zip` và tải đè các file (`index.html`, `styles.css`, `app.js`, `sw.js`, `manifest.json`, `logo.png`, thư mục `assets/`) lên thư mục gốc Repository GitHub, chờ ~30 giây rồi tải lại trang (`Ctrl + Shift + R` hoặc tắt/mở lại app trên điện thoại để nạp bản `v11`).
