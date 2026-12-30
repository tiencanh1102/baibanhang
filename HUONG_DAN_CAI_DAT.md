# Hướng Dẫn Cập Nhật WebApp Quỳnh Mèo (V2)

## Cấu trúc thư mục đẩy lên GitHub (Cloudflare Pages)
Đẩy **giữ nguyên cấu trúc** các file/thư mục sau lên thư mục gốc Repository GitHub của bạn:
- `index.html`
- `styles.css`
- `app.js`
- `logo.png` *(Logo mèo Quỳnh đáng yêu mặc định)*
- `functions/api/gas.js` *(Bắt buộc giữ đúng đường dẫn `functions/api/gas.js` để Cloudflare Pages tự nhận biến bí mật `GAS_SCRIPT_URL`)*

> **Lưu ý về Cloudflare Pages Secret:**
> Bạn đã cài sẵn biến Secret `GAS_SCRIPT_URL` trong **Cloudflare Pages → Settings → Variables and secrets**. Khi đẩy thư mục `functions/api/gas.js` lên GitHub, Cloudflare sẽ tự động tạo endpoint `/api/gas` bảo mật giúp mọi thiết bị mới truy cập tự kết nối ngay mà không cần điền link.

## Cập nhật Google Apps Script (V2 — tự dò model AI + hỗ trợ Sz 4XL)
1. Mở Google Sheet → **Tiện ích mở rộng → Apps Script**.
2. Dán nội dung file `google-apps-script/Code.gs` vào và bấm **Lưu**.
3. Bấm **Triển khai → Quản lý các mục triển khai → Sửa (cây bút) → Phiên bản mới → Triển khai** (giữ nguyên URL cũ, không cần sửa `GAS_SCRIPT_URL` trên Cloudflare).
