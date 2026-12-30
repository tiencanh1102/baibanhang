# Hướng Dẫn Cập Nhật WebApp Quỳnh Mèo (V9 — Chuẩn Trích Xuất + Sz 5XL + Model AI Mới)

## Bước 1: Cập nhật Google Apps Script (`google-apps-script/Code.gs`)
1. Mở dự án Apps Script **BHQM** → vào **Cài đặt dự án (bánh răng) → Thuộc tính của tập lệnh**:
   - Đảm bảo **đã xóa `GEMINI_MODEL`** cũ (để code tự ưu tiên `gemini-3.5-flash-lite` → `gemini-3.8-flash`).
   - Giữ lại các `GEMINI_API_KEY` đang hoạt động (xóa key bị lỗi `403` nếu có).
2. Dán toàn bộ nội dung file `google-apps-script/Code.gs` bản V9 vào `Mã.gs` → bấm **Lưu (`Ctrl + S`)**.
3. Chọn hàm **`testSetup`** → bấm **Chạy (Run)** → kiểm tra cả 4 dòng OK (Google Sheet, Google Tài liệu, Số khóa API, Gọi AI `gemini-3.5-flash-lite` nhanh trong vài giây).
4. Bấm **Triển khai → Quản lý các mục triển khai → Sửa (cây bút) → Phiên bản mới → Triển khai** (giữ nguyên URL cũ).

## Bước 2: Đẩy WebApp lên GitHub (Cloudflare Pages)
Giải nén `webapp-quynh-meo-v9.zip` và tải đè vào thư mục gốc Repository GitHub của bạn:
- `index.html`, `styles.css`, `app.js`, `logo.png`, `manifest.json`, `sw.js`
- `assets/icon-192.png`, `assets/icon-512.png`
