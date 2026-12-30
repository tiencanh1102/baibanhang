# Hướng Dẫn Cập Nhật WebApp Quỳnh Mèo (V7 — Siêu Tốc + Google Docs)

## Bước 1: Cập nhật Google Apps Script (BẮT BUỘC để tăng tốc AI & bật ghi Google Tài liệu)
1. Mở Google Sheet **QM** → **Tiện ích mở rộng (Extensions) → Apps Script**.
2. Xóa hết code cũ trong `Code.gs`, dán toàn bộ nội dung file `google-apps-script/Code.gs` của bản V7 này vào và bấm **Lưu (`Ctrl + S`)**.
3. **Cấp quyền ghi Google Tài liệu (1 chạm):**
   - Trên thanh công cụ Apps Script, chọn hàm **`testSetup`** rồi bấm **Chạy (Run)**.
   - Khi Google hiện bảng yêu cầu cấp quyền truy cập **Google Tài liệu (Google Docs)** → bấm **Xem lại quyền → Chọn tài khoản → Nâng cao → Đi tới dự án → Cho phép**.
   - Xem Nhật ký thực thi báo đủ 4 dòng OK (Google Sheet, Google Tài liệu, Số khóa API, Gọi AI tốc độ cao) là xong!
4. **Cập nhật bản triển khai (giữ nguyên link cũ):**
   - Bấm **Triển khai (Deploy) → Quản lý các mục triển khai (Manage deployments)**.
   - Bấm biểu tượng **cây bút (Sửa)** → mục Phiên bản chọn **Phiên bản mới (New version)** → bấm **Triển khai**.

## Bước 2: Đẩy WebApp lên GitHub (Cloudflare Pages)
Giải nén `webapp-quynh-meo-v7.zip` và tải đè vào thư mục gốc Repository GitHub của bạn:
- `index.html`, `styles.css`, `app.js`, `logo.png`, `manifest.json`, `sw.js`
- `assets/icon-192.png`, `assets/icon-512.png`
*(Không cần thư mục `functions/api/gas.js` nữa vì web đã gọi thẳng Google Apps Script để tránh lỗi HTTP 524 của Cloudflare — bạn có thể xóa thư mục `functions` cũ trên GitHub cho gọn.)*

## Những điểm mới trong bản V7
- **Gắn sẵn link Máy chủ & Google Tài liệu:** Mọi thiết bị mới truy cập tự động dùng được ngay. Mục **Máy chủ** nằm ở dưới cùng tab **Cài đặt** kèm nút gạt ẩn/hiện kiểu iOS (mặc định ẩn).
- **Tốc độ AI siêu nhanh (~2–4 giây):** Tắt suy nghĩ thừa (`thinkingBudget: 0`), chế độ Fast Mode chỉ gửi phần mô tả khi Regex đã bóc tách đủ trường.
- **Lưu tự động lên Google Tài liệu (bài mới nhất ở trên cùng + gạch ngang ngăn cách):** Khi bấm **Lưu lịch sử** hoặc **Sao chép & Lưu**, bài tự ghi lên đầu Google Docs; bấm nút **Mở Google Docs** ở tab Lịch sử để xem bất cứ lúc nào.
- **Chỉ đồng bộ đúng 2 thời điểm (tạm dừng khi AI chạy):** Lúc mở web tải xuống 1 lần, sau đó chỉ tự đồng bộ khi **AI soạn xong** và khi **Lưu lịch sử**.
- **Đóng tab khi AI đang soạn → mở lại vẫn nhận được bài:** Kết quả AI được lưu đệm 30 phút trên máy chủ và tự điền vào form ngay khi bạn mở lại web.
