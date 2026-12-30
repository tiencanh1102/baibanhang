# Hướng Dẫn Cập Nhật WebApp Quỳnh Mèo (V12)

## Các nâng cấp trong bản V12
1. **Đổi nút bấm gọn đẹp thành `Tóm tắt AI`** (bỏ chữ `(2-3 dòng)` và `Ctrl↵` trên mặt nút; phím tắt `Ctrl + Enter` trên máy tính vẫn hoạt động bình thường).
2. **Sắp xếp lại thứ tự 5 kiểu viết + định mức độ dài riêng từng kiểu & ghi nhớ lựa chọn gần nhất:**
   1. `Siêu ngắn gọn (1-2 dòng)` *(mặc định lần mở đầu — 16–24 từ, 1 câu liền mạch nối bằng dấu phẩy đúng nhịp 3 ví dụ mẫu)*
   2. `Ngắn gọn, súc tích (2-2,5 dòng)` *(24–32 từ, giữ đầy đủ công năng & chi tiết cốt lõi)*
   3. `Tự nhiên, thu hút (2-3 dòng)` *(32–42 từ, mượt mà gợi chốt đơn)*
   4. `Nhấn mạnh chất liệu & phom` *(26–36 từ, tập trung vải, đường may, lên phom)*
   5. `Dễ thương, nữ tính` *(24–34 từ, giọng gần gũi chủ shop tư vấn)*
3. **Tự nhận diện đối tượng sản phẩm để chọn từ khen chuẩn bán hàng (không lặp tên sản phẩm):**
   - Đồ em bé → khen *xinh xắn, đáng yêu, mềm êm cho bé*
   - Đồ nữ / váy → khen *trẻ trung, nữ tính, tôn dáng, dễ phối đồ*
   - Đồ nam → khen *cực men, khỏe khoắn, nam tính, lịch lãm* (không khen "điệu đà")
   - Unisex nam nữ → kết tự nhiên kiểu *nam và nữ mặc đều đẹp*
   - Giày / dép / boot → khen *êm chân, chắc chắn, thoải mái vận động*
   - Trung niên / lớn tuổi → khen *trang trọng, lịch sự, nhã nhặn, mặc cực sang*
   - Phụ kiện / tiện ích → khen *gọn đẹp, tiện lợi, dùng hằng ngày cực thích*
4. **Học trọn 3 ví dụ mẫu Few-Shot + Bảo vệ 3 lớp chính sách Facebook** (chặn từ động vật, tình dục, khỏa thân, bạo lực, hàng giả; bảo vệ nguyên `bo gấu`, `gấu áo`, `gấu quần`, `Quỳnh Mèo`).

## Cách cập nhật (2 bước)
1. **Google Apps Script (`BHQM`):**
   - Mở `Mã.gs`, dán đè toàn bộ nội dung file `google-apps-script/Code.gs` bản V12 → bấm **Lưu (`Ctrl + S`)**.
   - Chọn hàm **`testSetup`** → bấm **Chạy** để kiểm tra tốc độ và kết quả tự nhận diện `Unisex nam nữ` trên ví dụ *Áo phao gile*.
   - Bấm **Triển khai → Quản lý các mục triển khai → Sửa (cây bút) → Phiên bản mới → Triển khai** (giữ nguyên đường dẫn `/exec` cũ).
2. **GitHub → Cloudflare Pages:**
   - Giải nén `webapp-quynh-meo-v12.zip` và tải đè các file (`index.html`, `styles.css`, `app.js`, `sw.js`, `manifest.json`, `logo.png`, thư mục `assets/`) lên thư mục gốc Repository GitHub, chờ ~30 giây rồi tải lại trang (`Ctrl + Shift + R` trên máy tính hoặc đóng/mở lại app trên điện thoại để nạp bản `v12`).
