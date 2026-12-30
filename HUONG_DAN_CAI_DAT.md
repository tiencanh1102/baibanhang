# Hướng Dẫn Cập Nhật WebApp Quỳnh Mèo (V5 — Full Pro PWA)

## 1. Đẩy lên GitHub (Cloudflare Pages)
Giải nén `webapp-quynh-meo-v5.zip` và tải đè **giữ nguyên cấu trúc thư mục** lên thư mục gốc Repository GitHub của bạn:
- `index.html`, `styles.css`, `app.js`, `logo.png`
- `manifest.json`, `sw.js` *(cài thành App toàn màn hình trên iPhone/Android)*
- `assets/icon-192.png`, `assets/icon-512.png` *(icon ứng dụng PWA)*
- `assets/cat-heart.png`, `assets/cat-cute.png`, `assets/cat-lucky.png` *(3 mèo popup chờ AI)*
- `functions/api/gas.js` *(kết nối trực tiếp Secret `GAS_SCRIPT_URL` trên Cloudflare)*

## 2. Cách cài thành App trên màn hình chính điện thoại
- **iPhone (Safari):** Mở link web → bấm nút **Chia sẻ (↑)** ở cạnh dưới → chọn **Thêm vào MH chính (Add to Home Screen)** → **Thêm**.
- **Android (Chrome):** Mở link web → vào tab **Cài đặt** bấm nút **Cài ứng dụng Quỳnh Mèo ngay** (hoặc bấm menu **⋮** → **Cài đặt ứng dụng**).

## 3. Google Apps Script (`google-apps-script/Code.gs`)
Bản `Code.gs` V5 đã bổ sung tự động dọn gọn các bản ghi đã xóa quá 45 ngày và hỗ trợ đa khóa `GEMINI_API_KEY`, `GEMINI_API_KEY_2`, `GEMINI_API_KEY_3`... Bạn copy vào Apps Script → **Lưu** → **Triển khai → Quản lý các mục triển khai → Sửa → Phiên bản mới → Triển khai**.
