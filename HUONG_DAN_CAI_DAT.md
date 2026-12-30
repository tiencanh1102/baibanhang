# Hướng Dẫn Cập Nhật WebApp Quỳnh Mèo (V3)

## Các file đẩy lên GitHub (Cloudflare Pages)
Giải nén và tải đè **giữ nguyên cấu trúc** vào thư mục gốc Repository GitHub của bạn:
- `index.html`
- `styles.css`
- `app.js`
- `logo.png`
- `functions/api/gas.js` *(kết nối trực tiếp biến bí mật `GAS_SCRIPT_URL` đã cài sẵn trên Cloudflare Pages)*

## Lưu ý Google Apps Script
Nếu bạn đã cập nhật `google-apps-script/Code.gs` bản V2 (tự dò model AI + hỗ trợ `Sz 4XL`) thì **không cần làm lại Apps Script**. Nếu chưa, hãy copy file `google-apps-script/Code.gs` vào Apps Script rồi chọn **Triển khai → Quản lý các mục triển khai → Sửa → Phiên bản mới → Triển khai**.
