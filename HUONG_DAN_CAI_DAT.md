# Hướng Dẫn Cập Nhật WebApp Quỳnh Mèo (V8 — Tóm Tắt AI 3–8 Giây)

## Bước 1: Dọn cài đặt cũ & Cập nhật Google Apps Script (QUAN TRỌNG ĐỂ ĐẠT TỐC ĐỘ 3–8 GIÂY)
1. Mở Apps Script dự án **BHQM** → vào **Cài đặt dự án (biểu tượng bánh răng) → Thuộc tính của tập lệnh**:
   - **Xóa dòng `GEMINI_MODEL` (`gemini-3.8-flash`)** — model này đang bị quá tải HTTP 503 gây treo lâu.
   - **Xóa (hoặc thay bằng key miễn phí mới) dòng `GEMINI_API_KEY_2`** — key này đang báo HTTP 403 chưa mở free tier.
   - Giữ nguyên `GEMINI_API_KEY` (Key 1).
2. Quay lại trình soạn thảo `Code.gs`, dán toàn bộ nội dung file `google-apps-script/Code.gs` bản V5 này vào → bấm **Lưu**.
3. Chọn hàm **`testSetup`** → bấm **Chạy (Run)** để kiểm tra thời gian phản hồi thực tế (chỉ còn khoảng 2–5 giây).
4. Bấm **Triển khai → Quản lý các mục triển khai → Sửa (cây bút) → Phiên bản mới → Triển khai** (giữ nguyên link cũ).

## Bước 2: Đẩy WebApp lên GitHub (Cloudflare Pages)
Giải nén `webapp-quynh-meo-v8.zip` và tải đè các file vào thư mục gốc Repository GitHub của bạn:
- `index.html`, `styles.css`, `app.js`, `logo.png`, `manifest.json`, `sw.js`
- `assets/icon-192.png`, `assets/icon-512.png`
