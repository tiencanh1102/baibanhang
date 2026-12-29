# Hướng Dẫn Cài Đặt WebApp Tự Viết Bài Bán Hàng AI

Bộ mã nguồn gồm 4 file chính:
- `index.html`, `styles.css`, `app.js`: Giao diện WebApp (đẩy lên GitHub → Cloudflare Pages).
- `google-apps-script/Code.gs`: Máy chủ đồng bộ Google Sheet (2 chiều, 10 giây/lần) + gọi Gemini AI bảo mật.

---

## Bước 1: Cài đặt Google Sheet & Google Apps Script

1. Tạo một file **Google Sheet** mới (đặt tên tùy ý, ví dụ: `Kho Bai Ban Hang AI`).
2. Trên thanh menu Google Sheet, chọn **Tiện ích mở rộng (Extensions) → Apps Script**.
3. Xóa hết code mặc định trong file `Code.gs`, dán toàn bộ nội dung file `google-apps-script/Code.gs` vào và bấm **Lưu (Ctrl+S)**.
4. **Thêm khóa Gemini API (bảo mật, dùng chung mọi thiết bị):**
   - Lấy API Key miễn phí tại Google AI Studio (`https://aistudio.google.com/apikey`).
   - Trong Apps Script, chọn biểu tượng bánh răng **Cài đặt dự án (Project Settings)** ở cột trái → kéo xuống mục **Thuộc tính tập lệnh (Script Properties)** → bấm **Thêm thuộc tính tập lệnh**:
     - Thuộc tính (Property): `GEMINI_API_KEY`
     - Giá trị (Value): *dán khóa API Gemini của bạn*
   - Bấm **Lưu thuộc tính tập lệnh**.
5. Quay lại mục Trình chỉnh sửa (`<>`), chọn hàm `testSetup` trên thanh công cụ và bấm **Chạy (Run)** (cấp quyền cho script khi được hỏi) để tự động tạo 2 sheet `Posts` và `Settings`.
6. **Triển khai thành Web App:**
   - Bấm nút **Triển khai (Deploy) → Tùy chọn triển khai mới (New deployment)**.
   - Chọn loại: **Ứng dụng web (Web app)**.
   - Thực thi dưới dạng (Execute as): **Tôi (Me)**.
   - Người có quyền truy cập (Who has access): **Bất kỳ ai (Anyone)**.
   - Bấm **Triển khai** và sao chép **URL ứng dụng web** (có dạng `https://script.google.com/macros/s/.../exec`).

---

## Bước 2: Gắn sẵn link đồng bộ (Khuyên dùng)

Mở file `app.js`, dòng số 6:
```js
const DEFAULT_GAS_URL = "";
```
Dán URL Web App của bạn vào trong dấu ngoặc kép, ví dụ:
```js
const DEFAULT_GAS_URL = "https://script.google.com/macros/s/AKfycb.../exec";
```
> **Lợi ích:** Khi bạn mở web trên bất kỳ điện thoại hay máy tính mới nào, web sẽ **tự động tải toàn bộ lịch sử & cấu hình từ Google Sheet xuống trước**, sau đó tự bật **đồng bộ hai chiều 10 giây/lần** mà không cần cấu hình lại. (Bạn vẫn có thể đổi URL trực tiếp trong tab **Cài đặt** trên web bất cứ lúc nào.)

---

## Bước 3: Đưa lên GitHub & kết nối Cloudflare Pages

1. Tạo một Repository mới trên GitHub (ví dụ: `viet-bai-ban-hang`).
2. Tải 3 file **`index.html`**, **`styles.css`**, **`app.js`** lên thư mục gốc của Repository đó.
3. Vào **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git**.
4. Chọn Repository vừa tạo:
   - **Framework preset:** `None`
   - **Build command:** *(để trống)*
   - **Build output directory:** `/` *(hoặc để trống)*
5. Bấm **Save and Deploy**. Sau ~30 giây bạn sẽ có link web hoạt động ổn định trên cả máy tính và điện thoại.

---

## Lưu ý sử dụng nhanh

- **Quy ước mã số sản phẩm:** Mặc định đã cấu hình sẵn `0:k, 1:m, 2:h, 3:ba, 4:bo, 5:n, 6:s, 7:by, 8:t, 9:c` và có thể chỉnh sửa trực tiếp trong tab **Cài đặt**.
- **In đậm Unicode:** Bật nút gạt **In đậm Unicode** ngay góc trên bên phải khung xem trước để chuyển tên sản phẩm sang chữ in đậm hiển thị chuẩn khi dán lên Facebook/Zalo.
- **Đồng bộ hai chiều:** Thiết bị mới luôn ưu tiên kéo dữ liệu từ Google Sheet xuống trước khi mở chu kỳ đồng bộ 10 giây/lần. Xóa bài viết sử dụng cơ chế xóa mềm nên các thiết bị khác cũng tự cập nhật xóa theo.
