/* ==========================================================================
   QUỲNH MÈO STUDIO — FRONTEND V11 (FEW-SHOT RHYTHM + FACEBOOK POLICY GUARD + 5 STYLES)
   - Dán vào "Nội dung nguồn hàng" -> tự trích xuất tức thì mọi mục + "Mô tả bài bán hàng"
   - Đẩy "Mô tả bài bán hàng" lên ngay dưới nguồn hàng; AI chỉ tóm tắt gọn 2-3 dòng ô này
   - Nút gạt "Tự AI khi dán" cho phép tự động tóm tắt AI ngay sau khi dán
   - Bỏ in đậm Unicode; gộp "Google Tài liệu & Đồng bộ" vào thẻ "Máy chủ" dưới cùng (gạt iOS ẩn mặc định)
   - Gọi trực tiếp Google Apps Script (bỏ Cloudflare proxy), đồng bộ 2 thời điểm + khôi phục AI khi đóng tab
   ========================================================================== */

const DEFAULT_GAS_URL = "https://script.google.com/macros/s/AKfycbyiiApox2Kxzb7dgeqBGfuxow3D1x0HmPia62UR8Z-CY9HbS53s6_k9IvbLjEGvsBAH/exec";
const DEFAULT_GOOGLE_DOC_URL = "https://docs.google.com/document/d/1mhJiGJP8EshBOalNeYhipgVVqfFYAP0-YSSgxiL0MUM/edit?usp=sharing";
const DEFAULT_LOGO_SRC = "logo.png";

const INITIAL_PULL_RETRY_MS = 5000;
const AI_JOB_MAX_AGE_MS = 15 * 60 * 1000;

const STORAGE_KEYS = {
  GAS_URL: "sb_gas_url_v7",
  SETTINGS: "sb_settings_v2",
  POSTS: "sb_posts_v2",
  DRAFT: "sb_draft_v2",
  INIT_PULLED: "sb_init_pulled_v7",
  PENDING_AI: "sb_pending_ai_v8",
  AI_STYLE: "sb_ai_style_v1",
  THEME: "sb_theme_v1"
};

const DEFAULT_CODE_MAP = {
  "0": "k",
  "1": "m",
  "2": "h",
  "3": "ba",
  "4": "bo",
  "5": "n",
  "6": "s",
  "7": "by",
  "8": "t",
  "9": "c"
};

const DEFAULT_SETTINGS = {
  appTitle: "Quỳnh Mèo • Soạn Bài",
  fbAuthorName: "Quynh Duongtu",
  appLogo: "",
  googleDocUrl: DEFAULT_GOOGLE_DOC_URL,
  shippingText: "🛵Cước 15-20k theo thực tế gửi, từ 3sp/set",
  colorNote: "Sp thực tế có thể đậm hoặc nhạt hơn ảnh do góc chụp hoặc do hiệu ứng ánh sáng.",
  orderNote: "🚛Hàng order không hoàn huỷ với bất kỳ lý do gì.",
  deliveryText: "🚚 Hàng về sau 4-5 tuần (hoặc có thể sớm hơn)",
  contactText: "🏫 Ib Quỳnh 🔜 0944721976",
  dividerText: "----------------🌼🌼🌼----------------",
  autoSaveOnCopy: true,
  autoAiOnPaste: false,
  aiStyle: "tu_nhien",
  extraPresets: {
    gomDelivery: "🚚 Hàng về sau 1-2 tuần (hoặc có thể sớm hơn)",
    sanShipping: "🛵Ship đồng giá 20-25k toàn quốc (freeship từ 3sp)",
    sanStatus: "📦 Hàng có sẵn — ship ngay trong ngày",
    saleShipping: "🛵Cước 15-20k theo thực tế gửi",
    saleNote: "🔥 Hàng sale xả kho số lượng có hạn, không giữ đơn quá 24h.",
    saleDelivery: "⚡ Chốt nhanh kẻo hết — giao hàng trong 1-3 ngày"
  },
  codeMap: { ...DEFAULT_CODE_MAP },
  updatedAt: 0
};

const SAMPLE_RAW_INPUT = `Áo cardigan nữ dáng rộng – 81325
Chốt hàng: trước 24h ngày 1/1
XX TRENDY - CHỈ #309ca/1C XX
"Em áo cardigan trắng xinh yêu, dáng rộng nhẹ nhàng, mặc lên cực kỳ nữ tính.
 Chất liệu mềm mại, ấm áp
 Thiết kế tay áo rộng, tạo vẻ ngoài điệu đà
 Dáng áo suông dài, mặc thoải mái"
Size: S-2XL (S: 40-47.5kg) (M: 47.5-55kg) (L: 55-60kg) (XL: 60-65kg) (2XL: 65-70kg)
Có 1 màu duy nhất`;

// ==================== STATE ====================
const state = {
  gasUrl: DEFAULT_GAS_URL,
  settings: cloneObj(DEFAULT_SETTINGS),
  pendingLogo: null,
  posts: [],
  editingId: null,
  uploadLocked: true,
  syncPhase: "pull_only", // pull_only | ready
  hasLocalChanges: false,
  isSyncing: false,
  retryTimer: null,
  aiBusy: false,
  aiAbortController: null,
  aiCancelled: false,
  aiPollTimer: null,
  catModalTimer: null,
  catCountdownInterval: null,
  activePreset: "order_4_5",
  activeBatchFilter: "",
  deferredPwaPrompt: null,
  originalExtractedDesc: ""
};

// ==================== DOM HELPERS ====================
const $ = (id) => document.getElementById(id);

function cloneObj(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function generateId(prefix = "post_") {
  return prefix + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalizeShippingText(text) {
  const s = String(text || "").trim();
  if (!s) return "";
  return s.replace(/^🛵\s+/, "🛵");
}

function getActiveGasUrl() {
  return String(state.gasUrl || DEFAULT_GAS_URL || "").trim();
}

function getActiveGoogleDocUrl() {
  return String((state.settings && state.settings.googleDocUrl) || DEFAULT_GOOGLE_DOC_URL || "").trim();
}

function showToast(message, type = "default") {
  const container = $("toastContainer");
  if (!container) return;
  const el = document.createElement("div");
  el.className = "toast" + (type !== "default" ? " " + type : "");
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transform = "translateY(8px)";
    el.style.transition = "all 0.2s ease";
    setTimeout(() => el.remove(), 220);
  }, 2800);
}

function setAiFeedback(message, type = "info") {
  const box = $("aiFeedback");
  if (!box) return;
  if (!message) {
    box.className = "ai-feedback hidden";
    box.textContent = "";
    return;
  }
  box.className = "ai-feedback " + type;
  box.textContent = message;
}

// ==================== CUTE CAT AI LOADING MODAL (5s AUTO-HIDE + CLOSE X + STOP) ====================

function clearCatModalTimers() {
  if (state.catModalTimer) {
    clearTimeout(state.catModalTimer);
    state.catModalTimer = null;
  }
  if (state.catCountdownInterval) {
    clearInterval(state.catCountdownInterval);
    state.catCountdownInterval = null;
  }
}

function setCatModalOpen(isOpen) {
  const modal = $("aiCatModal");
  if (!modal) return;
  clearCatModalTimers();

  if (!isOpen) {
    modal.classList.add("hidden");
    document.body.style.overflow = "";
    const bar = $("catProgressBar");
    if (bar) bar.classList.remove("running");
    return;
  }

  modal.classList.remove("hidden");
  document.body.style.overflow = "hidden";

  const bar = $("catProgressBar");
  if (bar) {
    bar.classList.remove("running");
    void bar.offsetWidth;
    bar.classList.add("running");
  }

  let remaining = 5;
  const numEl = $("catCountdownNum");
  if (numEl) numEl.textContent = String(remaining);

  state.catCountdownInterval = setInterval(() => {
    remaining = Math.max(0, remaining - 1);
    if (numEl) numEl.textContent = String(remaining);
  }, 1000);

  state.catModalTimer = setTimeout(() => {
    setCatModalOpen(false);
  }, 5000);
}

// ==================== THEME (LIGHT / DARK) ====================

function applyTheme(theme) {
  const mode = theme === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", mode);
  const iconMoon = $("iconMoon");
  const iconSun = $("iconSun");
  if (iconMoon && iconSun) {
    iconMoon.classList.toggle("hidden", mode === "dark");
    iconSun.classList.toggle("hidden", mode === "light");
  }
  try {
    localStorage.setItem(STORAGE_KEYS.THEME, mode);
  } catch (_) {}
}

function initTheme() {
  const saved = localStorage.getItem(STORAGE_KEYS.THEME);
  applyTheme(saved === "dark" ? "dark" : "light");
}

function toggleTheme() {
  const current = document.documentElement.getAttribute("data-theme");
  applyTheme(current === "dark" ? "light" : "dark");
}

// ==================== BRANDING (TITLE & LOGO) ====================

function applyBranding() {
  const title = (state.settings.appTitle || DEFAULT_SETTINGS.appTitle).trim();
  const logoSrc = state.settings.appLogo || DEFAULT_LOGO_SRC;

  const titleEl = $("brandTitleText");
  if (titleEl) titleEl.textContent = title;
  document.title = title;

  const fbName = (state.settings.fbAuthorName || DEFAULT_SETTINGS.fbAuthorName).trim();
  const previewAuthor = $("previewAuthorName");
  if (previewAuthor) previewAuthor.textContent = fbName;

  const applyLogoToImg = (imgEl) => {
    if (!imgEl) return;
    imgEl.src = logoSrc;
    imgEl.onerror = () => {
      if (imgEl.src !== DEFAULT_LOGO_SRC) imgEl.src = DEFAULT_LOGO_SRC;
    };
  };

  applyLogoToImg($("brandLogoImg"));
  applyLogoToImg($("previewAvatarImg"));

  const favicon = $("faviconLink");
  if (favicon) favicon.href = logoSrc;
}

function compressLogoFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Không đọc được file ảnh."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("File tải lên không phải ảnh hợp lệ."));
      img.onload = () => {
        const maxSide = 180;
        let w = img.width;
        let h = img.height;
        if (w > maxSide || h > maxSide) {
          if (w >= h) {
            h = Math.round((h * maxSide) / w);
            w = maxSide;
          } else {
            w = Math.round((w * maxSide) / h);
            h = maxSide;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);

        let dataUrl = canvas.toDataURL("image/webp", 0.85);
        if (!dataUrl.startsWith("data:image/webp") || dataUrl.length > 36000) {
          const pngUrl = canvas.toDataURL("image/png");
          if (pngUrl.length <= 36000) {
            dataUrl = pngUrl;
          } else {
            dataUrl = canvas.toDataURL("image/jpeg", 0.82);
          }
        }

        if (dataUrl.length > 42000) {
          canvas.width = Math.round(w * 0.72);
          canvas.height = Math.round(h * 0.72);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          dataUrl = canvas.toDataURL("image/jpeg", 0.78);
        }

        resolve(dataUrl);
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

// ==================== CORE TEXT & SMART REGEX UTILITIES ====================

function slugifyVietnamese(text) {
  if (!text) return "";
  return String(text)
    .replace(/Đ/g, "D")
    .replace(/đ/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function convertProductCode(code, codeMap = state.settings.codeMap) {
  const raw = String(code || "").trim();
  if (!raw) return "";
  const map = codeMap || DEFAULT_CODE_MAP;
  let result = "";
  for (const ch of raw) {
    if (Object.prototype.hasOwnProperty.call(map, ch)) {
      result += map[ch];
    } else if (/[a-zA-Z]/.test(ch)) {
      result += ch.toLowerCase();
    }
  }
  return result;
}

function normalizeClosingDate(dayNum, monthNum, explicitYear) {
  const d = parseInt(dayNum, 10);
  const m = parseInt(monthNum, 10);
  if (isNaN(d) || isNaN(m) || d < 1 || d > 31 || m < 1 || m > 12) {
    return { closeDate: "", closeYear: String(new Date().getFullYear()) };
  }
  const dd = String(d).padStart(2, "0");
  const mm = String(m).padStart(2, "0");

  let year;
  if (explicitYear) {
    const y = parseInt(explicitYear, 10);
    year = y < 100 ? 2000 + y : y;
  } else {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const candidate = new Date(now.getFullYear(), m - 1, d);
    const diffDays = (todayStart.getTime() - candidate.getTime()) / 86400000;
    // Chỉ cộng sang năm sau khi ngày chốt lùi về quá khứ hơn 30 ngày (VD: tháng 12 chốt 01/01 -> năm sau; chốt 29/12 vẫn giữ năm nay)
    year = diffDays > 30 ? now.getFullYear() + 1 : now.getFullYear();
  }

  return { closeDate: `${dd}/${mm}`, closeYear: String(year) };
}

function formatCloseDateDisplay(rawDate) {
  const m = String(rawDate || "").trim().match(/^(\d{1,2})\s*[\/\-\.]\s*(\d{1,2})$/);
  if (!m) return String(rawDate || "").trim();
  return `${String(parseInt(m[1], 10)).padStart(2, "0")}/${String(parseInt(m[2], 10)).padStart(2, "0")}`;
}

function normalizeSizeKey(rawKey) {
  const k = String(rawKey || "").toUpperCase();
  if (k === "XXXXXL") return "5XL";
  if (k === "XXXXL") return "4XL";
  if (k === "XXXL") return "3XL";
  if (k === "XXL") return "2XL";
  return k;
}

function cleanProductTitle(str) {
  return String(str || "")
    .replace(/^[^\p{L}\p{N}]+/u, "")
    .replace(/[\s\-–—|:(\[]+$/, "")
    .trim();
}

/**
 * Ghép các dòng mô tả sạch sẽ, tránh lỗi dấu câu kiểu "ạ., "
 */
/**
 * Bóc tách tự động toàn bộ thông tin nguồn hàng:
 * - Tên SP & Mã SP (gọt sạch dấu ngoặc/ký tự thừa cuối dòng)
 * - Ngày chốt (tự tính năm thông minh theo ngưỡng 30 ngày)
 * - Giá sản phẩm (từ #)
 * - Bảng Size đầy đủ S -> 5XL (tự nối gọn nếu số cân nặng trong ngoặc bị ngắt xuống dòng)
 * - Màu sắc
 * - Mô tả bài bán hàng: trích xuất CHÍNH XÁC phần nằm bên dưới dòng giá và bên trên dòng Size
 *   (nếu sản phẩm không có Size thì dừng ngay bên trên dòng Màu sắc / Lưu ý cố định)
 */
function parseRawInputRegex(rawText) {
  const text = String(rawText || "").replace(/\r\n/g, "\n").trim();
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);

  const extracted = {
    productName: "",
    productCode: "",
    price: "",
    closeDate: "",
    closeYear: "",
    salesCopy: "",
    sizes: { S: "", M: "", L: "", XL: "", "2XL": "", "3XL": "", "4XL": "", "5XL": "", other: "" },
    colorText: ""
  };

  if (!lines.length) return extracted;

  // 1. Tên sản phẩm & mã số SP
  let titleLineIndex = 0;
  const firstLine = lines[0];
  const nameCodeMatch = firstLine.match(/^(.+?)\s*[-–—|]\s*#?(\d{2,})(?:\s*[^\p{L}\p{N}]+.*)?$/u);
  if (nameCodeMatch) {
    extracted.productName = cleanProductTitle(nameCodeMatch[1]);
    extracted.productCode = nameCodeMatch[2].trim();
  } else {
    let foundCodeLine = false;
    for (let idx = 0; idx < Math.min(lines.length, 3); idx++) {
      const m = lines[idx].match(/^(.+?)\s*[-–—|]\s*#?(\d{3,})(?:\s*[^\p{L}\p{N}]+.*)?$/u);
      if (m && !/chốt|size|sz|chỉ|giá/i.test(m[1])) {
        extracted.productName = cleanProductTitle(m[1]);
        extracted.productCode = m[2].trim();
        titleLineIndex = idx;
        foundCodeLine = true;
        break;
      }
    }
    if (!foundCodeLine) {
      extracted.productName = cleanProductTitle(firstLine);
    }
  }

  // 2. Ngày chốt
  const dateMatch = text.match(/chốt\s*(?:hàng|order|đơn)?[^\n]*?(?:ngày\s*)?(\d{1,2})\s*[\/\-\.]\s*(\d{1,2})(?:\s*[\/\-\.]\s*(\d{2,4}))?/i);
  if (dateMatch) {
    const norm = normalizeClosingDate(dateMatch[1], dateMatch[2], dateMatch[3]);
    extracted.closeDate = norm.closeDate;
    extracted.closeYear = norm.closeYear;
  }

  // 3. Dòng giá sản phẩm (ưu tiên dòng có CHỈ/GIÁ và #, fallback dòng có #số)
  let priceLineIndex = lines.findIndex((l) => /chỉ|giá/i.test(l) && /#/.test(l));
  if (priceLineIndex === -1) {
    priceLineIndex = lines.findIndex((l) => /#\d/.test(l));
  }
  if (priceLineIndex !== -1) {
    const pm = lines[priceLineIndex].match(/(#[^\s,;|]+)/);
    if (pm) extracted.price = pm[1].trim();
  } else {
    const fallbackPrice = text.match(/chỉ\s*[:\-]?\s*([^\s\n]+(?:\s*\/\s*[^\s\n]+)?)/i);
    if (fallbackPrice) extracted.price = fallbackPrice[1].trim();
  }

  // 4. Bảng Size: tự nối gọn dấu xuống dòng nằm trong ngoặc đơn VD "(2XL: 75-\n82.5kg)" -> "(2XL: 75-82.5kg)"
  const collapsedParens = text.replace(/\(([^()]+)\)/g, (full, inner) => {
    const fixed = inner.replace(/\s*\n\s*/g, (match, offset, str) => {
      const prevChar = str[offset - 1] || "";
      return /[-–—]/.test(prevChar) ? "" : " ";
    });
    return "(" + fixed.trim() + ")";
  });

  const parenSizeRegex = /\(\s*(5XL|XXXXXL|4XL|XXXXL|3XL|XXXL|2XL|XXL|XL|S|M|L)\s*[:\-–]\s*([^)]+)\)/gi;
  let sm;
  while ((sm = parenSizeRegex.exec(collapsedParens)) !== null) {
    const key = normalizeSizeKey(sm[1]);
    if (Object.prototype.hasOwnProperty.call(extracted.sizes, key)) {
      extracted.sizes[key] = sm[2].trim();
    }
  }

  const lineSizeRegex = /(?:^|\n)\s*[-•*✅📏📐]?\s*(?:sz|size)?\s*(5XL|XXXXXL|4XL|XXXXL|3XL|XXXL|2XL|XXL|XL|S|M|L)\s*[:\-–]\s*([^\n(]+)/gi;
  while ((sm = lineSizeRegex.exec(collapsedParens)) !== null) {
    const key = normalizeSizeKey(sm[1]);
    if (Object.prototype.hasOwnProperty.call(extracted.sizes, key) && !extracted.sizes[key]) {
      extracted.sizes[key] = sm[2].trim();
    }
  }

  const hasLetterSize = ["S", "M", "L", "XL", "2XL", "3XL", "4XL", "5XL"].some((k) => !!extracted.sizes[k]);
  if (!hasLetterSize) {
    const freeMatch = text.match(/free\s*size[^\n]*/i);
    if (freeMatch) {
      extracted.sizes.other = freeMatch[0].trim();
    } else {
      const numSizeMatch = text.match(/(?:size|sz)\s*[:\-]?\s*(\d{2}\s*[-–]\s*\d{2}[^\n]*)/i);
      if (numSizeMatch) {
        extracted.sizes.other = "Size " + numSizeMatch[1].trim();
      }
    }
  }

  // 5. Màu sắc
  const oneColorMatch = text.match(/có\s+1\s+màu\s+duy\s+nhất/i);
  if (oneColorMatch) {
    extracted.colorText = "Có 1 màu duy nhất";
  } else {
    const multiColorMatch = text.match(/có\s+(\d+)\s+màu([^\n]*)/i);
    if (multiColorMatch) {
      const count = parseInt(multiColorMatch[1], 10);
      const extra = (multiColorMatch[2] || "").trim().replace(/\.$/, "");
      if (count === 1 && /duy\s+nhất/i.test(extra)) {
        extracted.colorText = "Có 1 màu duy nhất";
      } else if (extra && /[:\-]/.test(extra)) {
        extracted.colorText = `Có ${count} màu${extra}`;
      } else {
        extracted.colorText = `Có ${count} màu sắc như ảnh`;
      }
    } else {
      const genericColor = text.match(/(?:^|\n)\s*🌈?\s*(có\s+nhiều\s+màu[^\n]*|có\s+1\s+set[^\n]*|màu\s*(?:sắc)?\s*[:\-]\s*[^\n]+)/i);
      if (genericColor) {
        extracted.colorText = genericColor[1].trim().replace(/\.$/, "");
      }
    }
  }

  // 6. TRÍCH XUẤT MÔ TẢ BÀI BÁN HÀNG:
  // Lấy chính xác các dòng nằm BÊN DƯỚI dòng giá sản phẩm và BÊN TRÊN dòng Size
  // (nếu không có dòng Size thì tự dừng ngay bên trên dòng Màu sắc / Lưu ý cố định)
  let startIdx;
  if (priceLineIndex !== -1) {
    startIdx = priceLineIndex + 1;
  } else {
    startIdx = titleLineIndex + 1;
    while (
      startIdx < lines.length &&
      /^(?:⏰)?\s*chốt\s*(?:hàng|order|đơn)|^(?:🛵)?\s*cước\s*\d/i.test(lines[startIdx])
    ) {
      startIdx++;
    }
  }

  const isStopLine = (line) => {
    const s = String(line || "").trim();
    if (!s) return false;
    // Dòng Size (ưu tiên dừng tại đây)
    if (/^(?:📏|📐|[-•*✅])?\s*(?:size|sz)\s*[:\-–\s]/i.test(s)) return true;
    if (/^\(\s*(?:5XL|4XL|3XL|2XL|XXL|XL|S|M|L)\s*[:\-–]/i.test(s)) return true;
    if (/^free\s*size\b/i.test(s)) return true;
    // Dòng Màu sắc (dừng khi sản phẩm không có Size)
    if (/^(?:🌈)?\s*(?:có\s+(?:\d+|nhiều)\s+màu|có\s+1\s+màu|có\s+1\s+set|màu\s*(?:sắc)?\s*[:\-])/i.test(s)) return true;
    // Dòng lưu ý cố định / liên hệ / hashtag
    if (/^(?:🛵|🚛|🚚|⏰|🏫)?\s*(?:sp\s+thực\s+tế|hàng\s+order|hàng\s+về\s+sau|cước\s*\d|chốt\s*(?:hàng|order|đơn)|ib\s+|#|---)/i.test(s)) return true;
    return false;
  };

  let endIdx = lines.length;
  for (let i = startIdx; i < lines.length; i++) {
    if (isStopLine(lines[i])) {
      endIdx = i;
      break;
    }
  }

  const rawDescLines = lines.slice(startIdx, endIdx).filter(Boolean);
  if (rawDescLines.length) {
    // Giữ nguyên từng dòng mô tả trích xuất, chỉ bỏ dấu ngoặc kép bao ngoài nếu nguồn bọc "..."
    const cleanedLines = rawDescLines.map((line, idx) => {
      let s = line;
      if (idx === 0) s = s.replace(/^["“]+/, "");
      if (idx === rawDescLines.length - 1) s = s.replace(/["”]+$/, "");
      return s.trim();
    }).filter(Boolean);
    extracted.salesCopy = cleanedLines.join("\n");
  } else {
    // Fallback cuối cùng nếu đoạn mô tả được bọc trong ngoặc kép ở vị trí khác
    const quoteMatch = text.match(/["“]([\s\S]*?)["”]/);
    if (quoteMatch) {
      extracted.salesCopy = quoteMatch[1]
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
        .join("\n");
    }
  }

  return extracted;
}

// ==================== FORM READ / WRITE & TEMPLATE RENDER ====================

function readFormData() {
  const closeDateRaw = $("closeDate").value.trim();
  const closeDate = formatCloseDateDisplay(closeDateRaw);
  const closeYear = $("closeYear").value.trim() || String(new Date().getFullYear());

  return {
    preset: state.activePreset || "order_4_5",
    rawInput: $("rawInput").value,
    productName: $("productName").value.trim(),
    productCode: $("productCode").value.trim(),
    price: $("price").value.trim(),
    closeDate,
    closeYear,
    salesCopy: $("salesCopy").value.trim(),
    originalExtractedDesc: state.originalExtractedDesc || "",
    sizes: {
      S: $("sizeS").value.trim(),
      M: $("sizeM").value.trim(),
      L: $("sizeL").value.trim(),
      XL: $("sizeXL").value.trim(),
      "2XL": $("size2XL").value.trim(),
      "3XL": $("size3XL").value.trim(),
      "4XL": $("size4XL").value.trim(),
      "5XL": $("size5XL").value.trim(),
      other: $("sizeOther").value.trim()
    },
    colorText: $("colorText").value.trim().replace(/^🌈\s*/, ""),
    overrideShipping: normalizeShippingText($("overrideShipping").value),
    overrideDelivery: $("overrideDelivery").value.trim(),
    overrideContact: $("overrideContact").value.trim(),
    customHashName: $("customHashName").value.trim(),
    customHashDate: $("customHashDate").value.trim(),
    customHashCode: $("customHashCode").value.trim()
  };
}

function writeFormData(data) {
  if (!data) return;
  setActivePreset(data.preset || "order_4_5", false);
  if (typeof data.rawInput === "string") $("rawInput").value = data.rawInput;
  $("productName").value = data.productName || "";
  $("productCode").value = data.productCode || "";
  $("price").value = data.price || "";
  $("closeDate").value = data.closeDate || "";
  $("closeYear").value = data.closeYear || String(new Date().getFullYear());
  $("salesCopy").value = data.salesCopy || "";
  if (typeof data.originalExtractedDesc === "string") {
    state.originalExtractedDesc = data.originalExtractedDesc;
  }

  const sz = data.sizes || {};
  $("sizeS").value = sz.S || "";
  $("sizeM").value = sz.M || "";
  $("sizeL").value = sz.L || "";
  $("sizeXL").value = sz.XL || "";
  $("size2XL").value = sz["2XL"] || "";
  $("size3XL").value = sz["3XL"] || "";
  $("size4XL").value = sz["4XL"] || "";
  $("size5XL").value = sz["5XL"] || "";
  $("sizeOther").value = sz.other || "";

  $("colorText").value = (data.colorText || "").replace(/^🌈\s*/, "");
  $("overrideShipping").value = normalizeShippingText(data.overrideShipping || "");
  $("overrideDelivery").value = data.overrideDelivery || "";
  $("overrideContact").value = data.overrideContact || "";
  $("customHashName").value = data.customHashName || "";
  $("customHashDate").value = data.customHashDate || "";
  $("customHashCode").value = data.customHashCode || "";

  renderPreview();
}

function computeHashtags(formData, settings = state.settings) {
  let hName = formData.customHashName
    ? formData.customHashName.replace(/^#/, "")
    : slugifyVietnamese(formData.productName);

  let hDate = formData.customHashDate
    ? formData.customHashDate.replace(/^#/, "")
    : "";
  if (!hDate && formData.closeDate) {
    const m = formData.closeDate.match(/^(\d{1,2})[\/\-\.](\d{1,2})$/);
    if (m) {
      const dd = String(parseInt(m[1], 10)).padStart(2, "0");
      const mm = String(parseInt(m[2], 10)).padStart(2, "0");
      const yyyy = formData.closeYear || String(new Date().getFullYear());
      hDate = `${dd}${mm}${yyyy}`;
    }
  }

  let hCode = formData.customHashCode
    ? formData.customHashCode.replace(/^#/, "")
    : convertProductCode(formData.productCode, settings.codeMap);

  return {
    name: hName ? "#" + hName : "",
    date: hDate ? "#" + hDate : "",
    code: hCode ? "#" + hCode : ""
  };
}

function setActivePreset(presetId, shouldRender = true) {
  const valid = ["order_4_5", "gom_nhanh", "co_san", "sale_xa_kho"];
  state.activePreset = valid.includes(presetId) ? presetId : "order_4_5";
  document.querySelectorAll(".preset-pill").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.preset === state.activePreset);
  });
  if (shouldRender) renderPreview();
}

function getPresetConfig(presetId, settings = state.settings) {
  const extra = { ...DEFAULT_SETTINGS.extraPresets, ...(settings.extraPresets || {}) };
  switch (presetId) {
    case "gom_nhanh":
      return {
        shipping: settings.shippingText,
        orderNote: settings.orderNote,
        showCloseDate: true,
        delivery: extra.gomDelivery
      };
    case "co_san":
      return {
        shipping: extra.sanShipping,
        orderNote: "",
        showCloseDate: false,
        delivery: extra.sanStatus
      };
    case "sale_xa_kho":
      return {
        shipping: extra.saleShipping,
        orderNote: extra.saleNote,
        showCloseDate: false,
        delivery: extra.saleDelivery
      };
    default:
      return {
        shipping: settings.shippingText,
        orderNote: settings.orderNote,
        showCloseDate: true,
        delivery: settings.deliveryText
      };
  }
}

function buildFinalPost(formData, settings = state.settings) {
  const lines = [];
  const preset = getPresetConfig(formData.preset || "order_4_5", settings);

  // Luôn dùng chữ in hoa chuẩn (đã bỏ in đậm Unicode lỗi font)
  const upperTitle = (formData.productName || "TÊN SẢN PHẨM").toUpperCase();
  lines.push(upperTitle);
  lines.push(`💰Chỉ: ${formData.price || "..."}`);
  lines.push(normalizeShippingText(formData.overrideShipping || preset.shipping));
  lines.push("");

  if (formData.salesCopy) {
    lines.push(formData.salesCopy);
  }

  const sizeKeys = ["S", "M", "L", "XL", "2XL", "3XL", "4XL", "5XL"];
  for (const key of sizeKeys) {
    const val = formData.sizes && formData.sizes[key];
    if (val) {
      lines.push(`-Sz ${key}: ${val}`);
    }
  }
  if (formData.sizes && formData.sizes.other) {
    lines.push(`-${formData.sizes.other}`);
  }

  if (formData.colorText) {
    const cleanedColor = formData.colorText.replace(/^🌈\s*/, "");
    lines.push(`🌈${cleanedColor}`);
  }

  if (settings.colorNote) lines.push(settings.colorNote);
  if (preset.orderNote) lines.push(preset.orderNote);
  lines.push("");

  if (preset.showCloseDate) {
    lines.push(`⏰ Chốt order đến hết ngày ${formData.closeDate || "..."}`);
  }
  lines.push(formData.overrideDelivery || preset.delivery);
  lines.push(formData.overrideContact || settings.contactText);

  if (settings.dividerText) {
    lines.push(settings.dividerText);
  }

  const tags = computeHashtags(formData, settings);
  if (tags.name) lines.push(tags.name);
  if (preset.showCloseDate && tags.date) lines.push(tags.date);
  if (tags.code) lines.push(tags.code);

  return lines.join("\n");
}

// ==================== FACEBOOK POLICY GUARD (ĐỘNG VẬT / TÌNH DỤC / KHỎA THÂN / CẤM) ====================
// Dùng ranh giới Unicode (^|[^\p{L}\p{N}_])(...)(?=$|[^\p{L}\p{N}_]) để nhận chuẩn 100% từ có dấu tiếng Việt (lông thỏ, da bò, đồ lót...)

const FB_POLICY_RULES = [
  // 1. Động vật & chất liệu từ động vật (bảo vệ nguyên "bo gấu / gấu áo / gấu quần" & "Quỳnh Mèo")
  { pattern: /(^|[^\p{L}\p{N}_])(lông\s*(?:cừu|thỏ|cáo|chồn|ngỗng|vịt|vũ|thú|dê|bò|mèo|chó))(?=$|[^\p{L}\p{N}_])/giu, replacement: "$1bông mềm" },
  { pattern: /(^|[^\p{L}\p{N}_])(lót\s+lông)(?=$|[^\p{L}\p{N}_])/giu, replacement: "$1lót nỉ bông" },
  { pattern: /(^|[^\p{L}\p{N}_])(da\s*(?:bò|cừu|cá\s*sấu|rắn|trăn|dê|bê|heo|lợn|ngựa|thật|động\s*vật))(?=$|[^\p{L}\p{N}_])/giu, replacement: "$1da mềm cao cấp" },
  { pattern: /(^|[^\p{L}\p{N}_])((?:hình|họa\s*tiết|in|thêu|chú|con|tai|mặt)\s+(?:gấu|mèo|thỏ|chó|cún|cáo|hổ|báo|rắn|vịt|ngỗng|heo|lợn|gà|chim|cá\s*sấu|sư\s*tử|voi|khỉ|chuột))(?=$|[^\p{L}\p{N}_])/giu, replacement: "$1họa tiết xinh xắn" },
  { pattern: /(^|[^\p{L}\p{N}_])(gấu\s*bông|da\s*báo|vằn\s*hổ|tơ\s*tằm)(?=$|[^\p{L}\p{N}_])/giu, replacement: "$1họa tiết nổi bật" },

  // 2. Tình dục, khỏa thân, nhạy cảm cơ thể
  { pattern: /(^|[^\p{L}\p{N}_])(khỏa\s*thân|khoả\s*thân|trần\s*trụi|khiêu\s*dâm|kích\s*dục|gợi\s*dục|tình\s*dục|18\+|nude)(?=$|[^\p{L}\p{N}_])/giu, replacement: "$1tinh tế" },
  { pattern: /(^|[^\p{L}\p{N}_])(đồ\s*lót\s*gợi\s*cảm|nội\s*y\s*gợi\s*cảm)(?=$|[^\p{L}\p{N}_])/giu, replacement: "$1đồ mặc nhà thoải mái" },
  { pattern: /(^|[^\p{L}\p{N}_])(sexy|gợi\s*cảm|quyến\s*rũ)(?=$|[^\p{L}\p{N}_])/giu, replacement: "$1cuốn hút" },
  { pattern: /(^|[^\p{L}\p{N}_])(hở\s*hang|lộ\s*hàng|hở\s*bạo)(?=$|[^\p{L}\p{N}_])/giu, replacement: "$1phóng khoáng" },
  { pattern: /(^|[^\p{L}\p{N}_])(khoe\s*ngực|nâng\s*ngực|khe\s*ngực|đẩy\s*ngực|vòng\s*1|khoe\s*mông|nâng\s*mông|vòng\s*3)(?=$|[^\p{L}\p{N}_])/giu, replacement: "$1tôn dáng thanh lịch" },
  { pattern: /(^|[^\p{L}\p{N}_])(xuyên\s*thấu|mỏng\s*tang)(?=$|[^\p{L}\p{N}_])/giu, replacement: "$1mỏng nhẹ thoáng mát" },

  // 3. Bạo lực / vũ khí / hàng nhái
  { pattern: /(^|[^\p{L}\p{N}_])(súng|đạn|dao\s*găm|giết|chém|cháy\s*nổ)(?=$|[^\p{L}\p{N}_])/giu, replacement: "$1cá tính" },
  { pattern: /(^|[^\p{L}\p{N}_])(hàng\s*fake|siêu\s*cấp\s*rep|rep\s*1\s*:\s*1|super\s*fake)(?=$|[^\p{L}\p{N}_])/giu, replacement: "$1hàng đẹp loại 1" }
];

function stripProtectedTermsForScan(text) {
  return String(text || "")
    .replace(/quỳnh\s*mèo/gi, "")
    .replace(/quynh\s*meo/gi, "")
    .replace(/(^|[^\p{L}\p{N}_])(?:bo|viền|xẻ|lai)\s+gấu(?=$|[^\p{L}\p{N}_])/giu, "$1")
    .replace(/(^|[^\p{L}\p{N}_])gấu\s+(?:áo|quần|váy|tay|chân)(?=$|[^\p{L}\p{N}_])/giu, "$1");
}

function detectFacebookPolicyIssues(formData) {
  const targetText = stripProtectedTermsForScan(
    [formData.productName || "", formData.salesCopy || "", formData.colorText || ""].join("\n")
  );
  const found = [];
  const seen = new Set();

  for (const rule of FB_POLICY_RULES) {
    rule.pattern.lastIndex = 0;
    let m;
    while ((m = rule.pattern.exec(targetText)) !== null) {
      const word = (m[2] || "").trim();
      const low = word.toLowerCase();
      if (word && !seen.has(low)) {
        seen.add(low);
        found.push(word);
      }
    }
  }
  return found;
}

function sanitizeTextForFacebook(text) {
  let out = String(text || "");
  if (!out) return out;

  // Bảo vệ tạm thời các cụm may mặc "bo gấu / gấu áo / gấu quần" & thương hiệu "Quỳnh Mèo"
  const placeholders = [];
  out = out.replace(
    /quỳnh\s*mèo|quynh\s*meo|(?:\b(?:bo|viền|xẻ|lai)\s+gấu|gấu\s+(?:áo|quần|váy|tay|chân))/giu,
    (m) => {
      const key = `__FB_SAFE_${placeholders.length}__`;
      placeholders.push(m);
      return key;
    }
  );

  for (const rule of FB_POLICY_RULES) {
    rule.pattern.lastIndex = 0;
    out = out.replace(rule.pattern, rule.replacement);
  }

  for (let i = 0; i < placeholders.length; i++) {
    out = out.replace(`__FB_SAFE_${i}__`, placeholders[i]);
  }
  return out.replace(/\s{2,}/g, " ").trim();
}

function handleCleanFbPolicy() {
  const fields = ["productName", "salesCopy", "colorText"];
  let changed = 0;
  for (const id of fields) {
    const el = $(id);
    if (!el || !el.value) continue;
    const next = sanitizeTextForFacebook(el.value);
    if (next !== el.value) {
      el.value = next;
      changed++;
    }
  }
  renderPreview();
  if (changed > 0) {
    showToast("Đã lọc & thay các từ dễ vi phạm chính sách Facebook thành từ an toàn!", "success");
  } else {
    showToast("Nội dung đã an toàn với chính sách Facebook.", "info");
  }
}

function updateFbPolicyAlertUI(formData) {
  const alertBox = $("fbPolicyAlert");
  const wordsEl = $("fbPolicyWords");
  if (!alertBox || !wordsEl) return;

  const flagged = detectFacebookPolicyIssues(formData);
  if (!flagged.length) {
    alertBox.classList.add("hidden");
    wordsEl.textContent = "";
    return;
  }

  wordsEl.textContent = flagged.join(", ");
  alertBox.classList.remove("hidden");
}

function renderPreview() {
  const formData = readFormData();
  const converted = convertProductCode(formData.productCode);
  $("codeLetterPreview").textContent = converted ? `#${converted}` : "#---";

  const postText = buildFinalPost(formData, state.settings);
  $("postPreview").textContent = postText;

  const lineCount = postText ? postText.split("\n").length : 0;
  $("previewMeta").textContent = `${postText.length} ký tự • ${lineCount} dòng`;

  updateFbPolicyAlertUI(formData);
  saveDraftLocal(formData);
}

// ==================== DRAFT & PENDING AI PERSISTENCE ====================

function saveDraftLocal(formData) {
  try {
    localStorage.setItem(STORAGE_KEYS.DRAFT, JSON.stringify(formData));
  } catch (_) {}
}

function loadDraftLocal() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DRAFT);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}

function savePendingAiJob(jobObj) {
  try {
    if (!jobObj) {
      localStorage.removeItem(STORAGE_KEYS.PENDING_AI);
    } else {
      localStorage.setItem(STORAGE_KEYS.PENDING_AI, JSON.stringify(jobObj));
    }
  } catch (_) {}
}

function loadPendingAiJob() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.PENDING_AI);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj || !obj.jobId) return null;
    if (Date.now() - Number(obj.startedAt || 0) > AI_JOB_MAX_AGE_MS) {
      localStorage.removeItem(STORAGE_KEYS.PENDING_AI);
      return null;
    }
    return obj;
  } catch (_) {
    return null;
  }
}

// ==================== DIRECT GOOGLE APPS SCRIPT API CALLER ====================

async function callBackendApi(payload, signal = null) {
  const url = getActiveGasUrl();
  if (!url) {
    throw new Error("Chưa có link Google Apps Script. Vào Cài đặt → Máy chủ để nhập link.");
  }

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "text/plain;charset=utf-8"
    },
    body: JSON.stringify(payload),
    redirect: "follow",
    signal: signal || undefined
  });

  const text = await response.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch (_) {
    throw new Error(`Máy chủ Google Apps Script không trả về JSON hợp lệ (HTTP ${response.status}).`);
  }

  if (!response.ok || json.ok === false) {
    throw new Error(json.error || `Lỗi máy chủ HTTP ${response.status}`);
  }

  return json;
}

// ==================== AUTO-EXTRACT & FOCUSED AI SUMMARIZE (ONLY #salesCopy) ====================

function extractFromRawAndFill(rawText, showNotice = false) {
  const text = String(rawText || "").trim();
  if (!text) return null;

  const parsed = parseRawInputRegex(text);
  const current = readFormData();

  state.originalExtractedDesc = parsed.salesCopy || "";
  writeFormData({
    ...current,
    rawInput: rawText,
    productName: parsed.productName || "",
    productCode: parsed.productCode || "",
    price: parsed.price || "",
    closeDate: parsed.closeDate || "",
    closeYear: parsed.closeYear || String(new Date().getFullYear()),
    salesCopy: parsed.salesCopy || "",
    originalExtractedDesc: parsed.salesCopy || "",
    sizes: {
      S: (parsed.sizes && parsed.sizes.S) || "",
      M: (parsed.sizes && parsed.sizes.M) || "",
      L: (parsed.sizes && parsed.sizes.L) || "",
      XL: (parsed.sizes && parsed.sizes.XL) || "",
      "2XL": (parsed.sizes && parsed.sizes["2XL"]) || "",
      "3XL": (parsed.sizes && parsed.sizes["3XL"]) || "",
      "4XL": (parsed.sizes && parsed.sizes["4XL"]) || "",
      "5XL": (parsed.sizes && parsed.sizes["5XL"]) || "",
      other: (parsed.sizes && parsed.sizes.other) || ""
    },
    colorText: parsed.colorText || ""
  });

  if (showNotice) {
    setAiFeedback("Đã trích xuất tự động vào biểu mẫu & ô Mô tả bài bán hàng.", "info");
    showToast("Đã trích xuất xong vào biểu mẫu!", "success");
  }
  return parsed;
}

function showMobileJumpHint() {
  const btn = $("btnMobileJumpPreview");
  if (!btn || window.innerWidth > 768) return;
  btn.classList.remove("hidden");
  clearTimeout(btn._hideTimer);
  btn._hideTimer = setTimeout(() => {
    btn.classList.add("hidden");
  }, 9000);
}

function handleQuickParse() {
  const rawText = $("rawInput").value.trim();
  if (!rawText) {
    showToast("Vui lòng dán nội dung nguồn hàng trước.", "warning");
    $("rawInput").focus();
    return;
  }
  extractFromRawAndFill(rawText, true);
  showMobileJumpHint();
}

function handleRestoreOriginalDesc() {
  let orig = (state.originalExtractedDesc || "").trim();
  if (!orig && $("rawInput").value.trim()) {
    const parsed = parseRawInputRegex($("rawInput").value);
    orig = (parsed.salesCopy || "").trim();
    state.originalExtractedDesc = orig;
  }
  if (!orig) {
    showToast("Chưa có đoạn mô tả gốc nào để khôi phục.", "warning");
    return;
  }
  $("salesCopy").value = orig;
  renderPreview();
  setAiFeedback("Đã khôi phục nguyên văn đoạn mô tả gốc trích xuất từ nguồn hàng.", "info");
  showToast("Đã khôi phục mô tả gốc!", "success");
}

const VALID_AI_STYLES = ["sieu_gon", "ngan_gon", "tu_nhien", "de_thuong", "chat_lieu"];

function getAiStyleLineTag(style) {
  if (style === "sieu_gon") return "1-2 dòng";
  if (style === "ngan_gon") return "2 dòng";
  return "2-3 dòng";
}

function getAiStyleLabelShort(style) {
  switch (style) {
    case "sieu_gon": return "siêu ngắn gọn 1-2 dòng";
    case "ngan_gon": return "ngắn gọn 2 dòng";
    case "de_thuong": return "dễ thương 2-3 dòng";
    case "chat_lieu": return "chất liệu & form 2-3 dòng";
    default: return "tự nhiên, thu hút 2-3 dòng";
  }
}

function getSavedAiStyle() {
  try {
    const localStyle = localStorage.getItem(STORAGE_KEYS.AI_STYLE);
    if (localStyle && VALID_AI_STYLES.includes(localStyle)) {
      return localStyle;
    }
  } catch (_) {}
  if (state.settings && VALID_AI_STYLES.includes(state.settings.aiStyle)) {
    return state.settings.aiStyle;
  }
  return "tu_nhien";
}

function saveAiStylePreference(style, markSync = false) {
  const safeStyle = VALID_AI_STYLES.includes(style) ? style : "tu_nhien";
  try {
    localStorage.setItem(STORAGE_KEYS.AI_STYLE, safeStyle);
  } catch (_) {}
  state.settings.aiStyle = safeStyle;
  persistSettingsLocal();
  if ($("aiStyleSelect") && $("aiStyleSelect").value !== safeStyle) {
    $("aiStyleSelect").value = safeStyle;
  }
  updateAiButtonLabel(state.aiBusy);
  if (markSync) {
    state.settings.updatedAt = Date.now();
    state.hasLocalChanges = true;
  }
}

function updateAiButtonLabel(loading = false) {
  const labelEl = $("btnAiSummarizeLabel");
  if (!labelEl) return;
  if (loading) {
    labelEl.textContent = "Đang tóm tắt...";
    return;
  }
  const style = $("aiStyleSelect") ? $("aiStyleSelect").value : getSavedAiStyle();
  labelEl.textContent = `AI tóm tắt (${getAiStyleLineTag(style)})`;
}

/**
 * TỐI ƯU AI: Chỉ gửi duy nhất văn bản trong ô "Mô tả bài bán hàng" (#salesCopy)
 * Không đưa tên SP vào prompt để AI không lặp tên SP; ghi nhớ kiểu viết gần nhất
 */
async function handleAiSummarize(isVariation = false) {
  if (state.aiBusy) return;

  // Nếu #salesCopy đang trống nhưng #rawInput có nội dung -> tự trích xuất trước
  let descText = $("salesCopy").value.trim();
  if (!descText && $("rawInput").value.trim()) {
    extractFromRawAndFill($("rawInput").value, false);
    descText = $("salesCopy").value.trim();
  }

  if (!descText) {
    showToast("Chưa có văn bản trong ô Mô tả bài bán hàng để AI tóm tắt.", "warning");
    $("salesCopy").focus();
    return;
  }

  const style = $("aiStyleSelect").value;
  saveAiStylePreference(style, false);
  const productName = $("productName").value.trim();
  const jobId = generateId("sum_");
  const controller = new AbortController();

  state.aiAbortController = controller;
  state.aiCancelled = false;
  setAiLoading(true);
  setCatModalOpen(true);
  setAiFeedback("");

  savePendingAiJob({
    jobId,
    startedAt: Date.now()
  });

  let succeeded = false;

  try {
    const res = await callBackendApi({
      action: "ai_summarize",
      jobId,
      productName,
      description: descText,
      style,
      variation: !!isVariation
    }, controller.signal);

    if (state.aiCancelled) return;

    savePendingAiJob(null);
    const nextCopy = String(res.salesCopy || (res.data && res.data.salesCopy) || "").trim();
    if (!nextCopy) {
      throw new Error("AI không trả về đoạn mô tả hợp lệ.");
    }

    $("salesCopy").value = nextCopy;
    renderPreview();
    succeeded = true;

    const sec = res.elapsedMs ? ` trong ${(res.elapsedMs / 1000).toFixed(1)}s` : "";
    const wordCnt = nextCopy.split(/\s+/).filter(Boolean).length;
    setAiFeedback(`Đã tóm tắt ${getAiStyleLabelShort(style)}${sec} • ${wordCnt} từ (${res.model || "Gemini"}).`, "success");
    showToast(`Đã tóm tắt xong${sec}!`, "success");
    showMobileJumpHint();
  } catch (err) {
    if (state.aiCancelled || (err && err.name === "AbortError")) {
      savePendingAiJob(null);
      setAiFeedback("Đã dừng soạn bài theo yêu cầu.", "info");
      showToast("Đã dừng soạn bài.");
    } else {
      savePendingAiJob(null);
      setAiFeedback(`Lỗi gọi AI: ${err.message}`, "error");
      showToast("Không gọi được AI: " + err.message, "error");
    }
  } finally {
    state.aiAbortController = null;
    state.aiCancelled = false;
    setCatModalOpen(false);
    setAiLoading(false);
  }

  // THỜI ĐIỂM ĐỒNG BỘ 1: Ngay sau khi AI tóm tắt xong
  if (succeeded && !state.uploadLocked && state.syncPhase === "ready") {
    runTwoWaySync(false, "auto");
  }
}

async function checkPendingAiJobOnStartup(attempt = 0) {
  const job = loadPendingAiJob();
  if (!job || state.aiCancelled) return;

  if (attempt === 0) {
    setAiLoading(true);
    setAiFeedback("Đang nhận lại đoạn mô tả AI đang tóm tắt từ phiên trước...", "info");
  }

  try {
    const res = await callBackendApi({
      action: "ai_job_status",
      jobId: job.jobId
    });

    if (state.aiCancelled) return;

    if (res.status === "done" && res.result) {
      savePendingAiJob(null);
      const copy = String(res.result.salesCopy || (res.result.data && res.result.data.salesCopy) || "").trim();
      if (copy) {
        $("salesCopy").value = copy;
        renderPreview();
      }
      setAiLoading(false);
      setAiFeedback("Đã nhận lại mô tả AI tóm tắt từ phiên trước!", "success");
      showToast("Đã nhận lại mô tả AI!", "success");
      showMobileJumpHint();
      if (!state.uploadLocked && state.syncPhase === "ready") {
        runTwoWaySync(false, "auto");
      }
      return;
    }

    if (res.status === "running" && attempt < 12) {
      state.aiPollTimer = setTimeout(() => checkPendingAiJobOnStartup(attempt + 1), 2000);
      return;
    }

    if (res.status === "error") {
      savePendingAiJob(null);
      setAiLoading(false);
      setAiFeedback(`Phiên AI trước gặp lỗi: ${res.error || "Không xác định"}`, "error");
      return;
    }

    if (attempt < 3 && Date.now() - Number(job.startedAt || 0) < 30000) {
      state.aiPollTimer = setTimeout(() => checkPendingAiJobOnStartup(attempt + 1), 2000);
      return;
    }

    savePendingAiJob(null);
    setAiLoading(false);
    setAiFeedback("");
  } catch (_) {
    if (attempt < 2) {
      state.aiPollTimer = setTimeout(() => checkPendingAiJobOnStartup(attempt + 1), 2500);
    } else {
      savePendingAiJob(null);
      setAiLoading(false);
      setAiFeedback("");
    }
  }
}

function stopAiGeneration() {
  state.aiCancelled = true;
  if (state.aiPollTimer) {
    clearTimeout(state.aiPollTimer);
    state.aiPollTimer = null;
  }
  savePendingAiJob(null);
  if (state.aiAbortController) {
    try {
      state.aiAbortController.abort();
    } catch (_) {}
  }
  setCatModalOpen(false);
  setAiLoading(false);
  setAiFeedback("Đã dừng soạn bài.", "info");
  showToast("Đã dừng soạn bài.");
}

function setAiLoading(loading) {
  state.aiBusy = loading;
  $("btnAiSummarize").disabled = loading;
  $("btnAiRewriteOnly").disabled = loading;
  updateAiButtonLabel(loading);
  const stopBtn = $("btnStopAi");
  if (stopBtn) stopBtn.classList.toggle("hidden", !loading);
}

// ==================== COPY, SAVE, HISTORY ====================

function updateCopyButtonLabel() {
  const autoSave = $("toggleAutoSaveOnCopy") ? $("toggleAutoSaveOnCopy").checked : true;
  const label = $("btnCopyLabel");
  if (label) {
    label.textContent = autoSave ? "Sao chép & Lưu lịch sử" : "Sao chép bài viết";
  }
}

async function handleCopyPost() {
  const text = $("postPreview").textContent;
  if (!text.trim()) {
    showToast("Chưa có nội dung để sao chép.", "warning");
    return;
  }

  let copied = false;
  try {
    await navigator.clipboard.writeText(text);
    copied = true;
  } catch (_) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    copied = true;
  }

  if (copied) {
    const autoSave = $("toggleAutoSaveOnCopy") ? $("toggleAutoSaveOnCopy").checked : false;
    let savedNow = false;
    if (autoSave) {
      const formData = readFormData();
      if (formData.productName || formData.salesCopy) {
        savedNow = handleSaveHistory(true);
      }
    }
    onCopySuccess(savedNow);
  }
}

function onCopySuccess(savedNow = false) {
  const btnLabel = $("btnCopyLabel");
  btnLabel.textContent = savedNow ? "Đã sao chép & Lưu!" : "Đã sao chép!";
  showToast(savedNow ? "Đã sao chép, lưu lịch sử & ghi lên Google Tài liệu!" : "Đã sao chép bài viết hoàn thiện!", "success");
  setTimeout(() => {
    updateCopyButtonLabel();
  }, 1600);
}

function handleSaveHistory(silent = false) {
  const formData = readFormData();
  if (!formData.productName && !formData.salesCopy) {
    if (!silent) showToast("Vui lòng nhập ít nhất Tên sản phẩm hoặc Mô tả trước khi lưu.", "warning");
    return false;
  }

  const now = Date.now();
  const finalPost = buildFinalPost(formData, state.settings);
  const hashtags = computeHashtags(formData, state.settings);
  let savedRecord = null;

  if (state.editingId) {
    const idx = state.posts.findIndex((p) => p.id === state.editingId);
    if (idx !== -1) {
      state.posts[idx] = {
        ...state.posts[idx],
        data: formData,
        finalPost,
        hashtags,
        updatedAt: now,
        deletedAt: 0
      };
      savedRecord = state.posts[idx];
      if (!silent) showToast("Đã cập nhật bài viết & đồng bộ Google Tài liệu!", "success");
    }
  } else {
    savedRecord = {
      id: generateId("post_"),
      createdAt: now,
      updatedAt: now,
      deletedAt: 0,
      data: formData,
      finalPost,
      hashtags
    };
    state.posts.unshift(savedRecord);
    state.editingId = savedRecord.id;
    updateEditingUI();
    if (!silent) showToast("Đã lưu lịch sử & ghi lên Google Tài liệu!", "success");
  }

  state.hasLocalChanges = true;
  persistPostsLocal();
  renderHistory();

  // THỜI ĐIỂM ĐỒNG BỘ 2: Ngay khi bấm Lưu lịch sử / Sao chép & Lưu
  if (!state.uploadLocked && state.syncPhase === "ready") {
    runTwoWaySync(false, "up", savedRecord);
  }
  return true;
}

function handleNewPost() {
  state.editingId = null;
  state.originalExtractedDesc = "";
  updateEditingUI();
  writeFormData({
    rawInput: "",
    productName: "",
    productCode: "",
    price: "",
    closeDate: "",
    closeYear: String(new Date().getFullYear()),
    salesCopy: "",
    sizes: { S: "", M: "", L: "", XL: "", "2XL": "", "3XL": "", "4XL": "", "5XL": "", other: "" },
    colorText: "",
    overrideShipping: "",
    overrideDelivery: "",
    overrideContact: "",
    customHashName: "",
    customHashDate: "",
    customHashCode: ""
  });
  setAiFeedback("");
  $("btnMobileJumpPreview").classList.add("hidden");
  $("rawInput").focus();
  showToast("Đã tạo form bài mới.");
}

function updateEditingUI() {
  const pill = $("editingPill");
  const saveLabel = $("btnSaveLabel");
  if (state.editingId) {
    pill.classList.remove("hidden");
    saveLabel.textContent = "Cập nhật bài lưu";
  } else {
    pill.classList.add("hidden");
    saveLabel.textContent = "Lưu lịch sử";
  }
}

function getActivePosts() {
  return state.posts
    .filter((p) => !p.deletedAt)
    .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
}

function getBatchKeyForPost(item) {
  const d = item.data || {};
  if (d.preset === "co_san") return "__co_san__";
  if (d.preset === "sale_xa_kho") return "__sale__";
  const cd = String(d.closeDate || "").trim();
  return cd || "__khac__";
}

function getBatchLabel(key) {
  if (key === "") return "Tất cả";
  if (key === "__co_san__") return "Hàng có sẵn";
  if (key === "__sale__") return "Sale xả kho";
  if (key === "__khac__") return "Chưa có ngày chốt";
  return `Chốt ${key}`;
}

function getFilteredHistoryPosts() {
  const activePosts = getActivePosts();
  const q = ($("historySearch").value || "").trim().toLowerCase();
  const dateFilter = ($("historyDateFilter").value || "").trim();
  const batchKey = state.activeBatchFilter || "";

  return activePosts.filter((item) => {
    const d = item.data || {};
    if (batchKey && getBatchKeyForPost(item) !== batchKey) return false;
    if (dateFilter && !(d.closeDate || "").includes(dateFilter)) return false;
    if (!q) return true;
    const hay = [
      d.productName,
      d.productCode,
      d.price,
      d.closeDate,
      d.salesCopy,
      item.finalPost
    ]
      .join(" ")
      .toLowerCase();
    return hay.includes(q);
  });
}

function renderBatchChips(activePosts) {
  const bar = $("historyBatchBar");
  if (!bar) return;

  const counts = new Map();
  for (const item of activePosts) {
    const k = getBatchKeyForPost(item);
    counts.set(k, (counts.get(k) || 0) + 1);
  }

  if (state.activeBatchFilter && !counts.has(state.activeBatchFilter)) {
    state.activeBatchFilter = "";
  }

  const keys = Array.from(counts.keys());
  const chips = [
    `<button type="button" class="batch-chip${state.activeBatchFilter === "" ? " active" : ""}" data-batch="">
      <span>Tất cả</span>
      <span class="batch-chip-count">${activePosts.length}</span>
    </button>`
  ];

  for (const key of keys) {
    const isActive = state.activeBatchFilter === key;
    chips.push(`
      <button type="button" class="batch-chip${isActive ? " active" : ""}" data-batch="${escapeHtml(key)}">
        <span>${escapeHtml(getBatchLabel(key))}</span>
        <span class="batch-chip-count">${counts.get(key)}</span>
      </button>
    `);
  }

  bar.innerHTML = chips.join("");
}

function getOldPostsOver30Days() {
  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  return getActivePosts().filter((p) => Number(p.updatedAt || p.createdAt || 0) < cutoff);
}

function renderHistory() {
  const activePosts = getActivePosts();
  $("historyCountBadge").textContent = String(activePosts.length);
  const mobileBadge = $("mobileHistoryCountBadge");
  if (mobileBadge) mobileBadge.textContent = String(activePosts.length);

  renderBatchChips(activePosts);

  const q = ($("historySearch").value || "").trim().toLowerCase();
  const dateFilter = ($("historyDateFilter").value || "").trim();
  const filtered = getFilteredHistoryPosts();

  const oldCount = getOldPostsOver30Days().length;
  const pruneLabel = $("btnPruneOldLabel");
  if (pruneLabel) {
    pruneLabel.textContent = oldCount > 0 ? `Dọn >30 ngày (${oldCount})` : "Dọn bài >30 ngày";
  }

  const todayStr = new Date().toLocaleDateString("vi-VN");
  const todayCount = activePosts.filter((p) => new Date(p.createdAt || p.updatedAt).toLocaleDateString("vi-VN") === todayStr).length;
  $("historyStats").innerHTML = `
    <span class="stat-chip">Tổng bài: <strong>${activePosts.length}</strong></span>
    <span class="stat-chip">Hôm nay: <strong>${todayCount}</strong></span>
    ${(q || dateFilter || state.activeBatchFilter) ? `<span class="stat-chip">Đang lọc: <strong>${filtered.length}</strong></span>` : ""}
  `;

  const listEl = $("historyList");
  if (!filtered.length) {
    listEl.innerHTML = `
      <div class="empty-state">
        <h3>${activePosts.length ? "Không tìm thấy bài viết phù hợp" : "Chưa có bài viết nào được lưu"}</h3>
        <p>${activePosts.length ? "Thử đổi từ khóa tìm kiếm hoặc xóa bộ lọc ngày chốt." : "Soạn bài rồi bấm \"Sao chép & Lưu lịch sử\" để lưu trữ và tự động ghi lên Google Tài liệu."}</p>
      </div>
    `;
    return;
  }

  listEl.innerHTML = filtered
    .map((item) => {
      const d = item.data || {};
      const title = d.productName || "(Chưa đặt tên sản phẩm)";
      const price = d.price || "Chưa có giá";
      const closeDate = d.closeDate ? `Chốt ${d.closeDate}` : "Chưa có ngày chốt";
      const codeTag = item.hashtags && item.hashtags.code ? item.hashtags.code : "";
      const timeStr = new Date(item.updatedAt || item.createdAt).toLocaleString("vi-VN", {
        hour: "2-digit",
        minute: "2-digit",
        day: "2-digit",
        month: "2-digit",
        year: "numeric"
      });

      return `
        <article class="history-item" data-id="${escapeHtml(item.id)}">
          <div class="history-item-top">
            <h3 class="history-item-title">${escapeHtml(title.toUpperCase())}</h3>
            <span class="history-price-badge">${escapeHtml(price)}</span>
          </div>
          <div class="history-meta">
            <span>⏰ ${escapeHtml(closeDate)}</span>
            ${codeTag ? `<span>🏷️ ${escapeHtml(codeTag)}</span>` : ""}
            <span>🕒 ${escapeHtml(timeStr)}</span>
          </div>
          <pre class="history-snippet">${escapeHtml(item.finalPost || "")}</pre>
          <div class="history-actions">
            <button type="button" class="btn-primary" data-action="copy" data-id="${escapeHtml(item.id)}">Sao chép</button>
            <button type="button" class="btn-secondary" data-action="edit" data-id="${escapeHtml(item.id)}">Mở sửa</button>
            <button type="button" class="btn-danger-soft" data-action="delete" data-id="${escapeHtml(item.id)}">Xóa</button>
          </div>
        </article>
      `;
    })
    .join("");
}

function handleHistoryAction(e) {
  const btn = e.target.closest("button[data-action]");
  if (!btn) return;
  const action = btn.dataset.action;
  const id = btn.dataset.id;
  const item = state.posts.find((p) => p.id === id);
  if (!item) return;

  if (action === "copy") {
    const text = item.finalPost || buildFinalPost(item.data, state.settings);
    navigator.clipboard
      .writeText(text)
      .then(() => showToast("Đã sao chép bài viết từ lịch sử!", "success"))
      .catch(() => {
        const ta = document.createElement("textarea");
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
        showToast("Đã sao chép bài viết từ lịch sử!", "success");
      });
  } else if (action === "edit") {
    state.editingId = item.id;
    updateEditingUI();
    writeFormData(item.data);
    switchView("editor");
    showToast("Đã mở bài viết vào biểu mẫu.");
  } else if (action === "delete") {
    if (!confirm(`Xóa bài "${(item.data && item.data.productName) || "này"}" khỏi lịch sử?`)) {
      return;
    }
    item.deletedAt = Date.now();
    item.updatedAt = Date.now();
    if (state.editingId === item.id) {
      state.editingId = null;
      updateEditingUI();
    }
    state.hasLocalChanges = true;
    persistPostsLocal();
    renderHistory();
    showToast("Đã xóa bài viết khỏi lịch sử.");
    if (!state.uploadLocked && state.syncPhase === "ready") {
      runTwoWaySync(false, "up");
    }
  }
}

function csvCell(val) {
  const s = String(val == null ? "" : val).replace(/"/g, '""');
  return `"${s}"`;
}

function handleExportBatchCsv() {
  const list = getFilteredHistoryPosts();
  if (!list.length) {
    showToast("Không có bài viết nào trong danh sách đang lọc để xuất.", "warning");
    return;
  }

  const headers = [
    "STT", "Đợt / Ngày chốt", "Tên sản phẩm", "Mã SP", "Mã chữ",
    "Giá", "Bảng Size", "Màu sắc", "Ngày tạo", "Nội dung bài đăng"
  ];

  const rows = list.map((item, idx) => {
    const d = item.data || {};
    const sz = d.sizes || {};
    const sizeSummary = ["S", "M", "L", "XL", "2XL", "3XL", "4XL", "5XL"]
      .filter((k) => sz[k])
      .map((k) => `${k}: ${sz[k]}`)
      .concat(sz.other ? [sz.other] : [])
      .join(" | ");
    const batchText = getBatchLabel(getBatchKeyForPost(item));
    const createdStr = new Date(item.createdAt || item.updatedAt).toLocaleString("vi-VN");
    const codeTag = (item.hashtags && item.hashtags.code) || "";

    return [
      idx + 1, batchText, d.productName || "", d.productCode || "", codeTag,
      d.price || "", sizeSummary, d.colorText || "", createdStr, item.finalPost || ""
    ]
      .map(csvCell)
      .join(",");
  });

  const csvContent = "\uFEFF" + [headers.map(csvCell).join(",")].concat(rows).join("\r\n");
  const suffix = state.activeBatchFilter
    ? state.activeBatchFilter.replace(/[^a-zA-Z0-9]/g, "-")
    : ($("historyDateFilter").value.trim().replace(/[^0-9]/g, "-") || "tat-ca");

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `danh-sach-chot-${suffix}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  showToast(`Đã xuất ${list.length} bài ra file CSV (mở được bằng Excel)!`, "success");
}

async function handleCopyBatchSummary() {
  const list = getFilteredHistoryPosts();
  if (!list.length) {
    showToast("Không có bài viết nào trong đợt đang chọn.", "warning");
    return;
  }

  const heading = `📋 DANH SÁCH ${getBatchLabel(state.activeBatchFilter).toUpperCase()} (${list.length} sản phẩm)`;
  const lines = [heading];
  list.forEach((item, idx) => {
    const d = item.data || {};
    const codeTag = (item.hashtags && item.hashtags.code) ? ` ${item.hashtags.code}` : "";
    lines.push(`${idx + 1}. ${(d.productName || "Chưa đặt tên").toUpperCase()} — ${d.price || "..."}${codeTag}`);
  });
  const text = lines.join("\n");

  try {
    await navigator.clipboard.writeText(text);
  } catch (_) {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  showToast(`Đã sao chép danh sách tóm tắt ${list.length} bài!`, "success");
}

function handlePruneOldPosts() {
  const oldPosts = getOldPostsOver30Days();
  if (!oldPosts.length) {
    showToast("Không có bài viết nào cũ hơn 30 ngày cần dọn.", "info");
    return;
  }
  if (!confirm(`Xóa ${oldPosts.length} bài viết đã lưu quá 30 ngày để Google Sheet luôn nhẹ?`)) {
    return;
  }
  const now = Date.now();
  const ids = new Set(oldPosts.map((p) => p.id));
  state.posts.forEach((p) => {
    if (ids.has(p.id)) {
      p.deletedAt = now;
      p.updatedAt = now;
    }
  });
  if (state.editingId && ids.has(state.editingId)) {
    state.editingId = null;
    updateEditingUI();
  }
  state.hasLocalChanges = true;
  persistPostsLocal();
  renderHistory();
  showToast(`Đã dọn ${oldPosts.length} bài quá 30 ngày!`, "success");
  if (!state.uploadLocked && state.syncPhase === "ready") {
    runTwoWaySync(false, "up");
  }
}

function handleOpenGoogleDoc() {
  const docUrl = getActiveGoogleDocUrl();
  if (!docUrl) {
    showToast("Chưa có link Google Tài liệu trong mục Máy chủ.", "warning");
    return;
  }
  window.open(docUrl, "_blank", "noopener,noreferrer");
}

// ==================== SETTINGS UI ====================

function renderSettingsForm() {
  $("cfgAppTitle").value = state.settings.appTitle || DEFAULT_SETTINGS.appTitle;
  $("cfgFbAuthor").value = state.settings.fbAuthorName || DEFAULT_SETTINGS.fbAuthorName;
  $("cfgGoogleDocUrl").value = getActiveGoogleDocUrl();
  $("cfgGasUrl").value = getActiveGasUrl();

  const previewLogo = state.pendingLogo !== null
    ? (state.pendingLogo || DEFAULT_LOGO_SRC)
    : (state.settings.appLogo || DEFAULT_LOGO_SRC);
  $("settingsLogoPreview").src = previewLogo;

  $("cfgShipping").value = normalizeShippingText(state.settings.shippingText || "");
  $("cfgColorNote").value = state.settings.colorNote || "";
  $("cfgOrderNote").value = state.settings.orderNote || "";
  $("cfgDelivery").value = state.settings.deliveryText || "";
  $("cfgContact").value = state.settings.contactText || "";
  $("cfgDivider").value = state.settings.dividerText || "";

  const extra = { ...DEFAULT_SETTINGS.extraPresets, ...(state.settings.extraPresets || {}) };
  $("cfgPresetGomDelivery").value = extra.gomDelivery || "";
  $("cfgPresetSanShipping").value = extra.sanShipping || "";
  $("cfgPresetSanStatus").value = extra.sanStatus || "";
  $("cfgPresetSaleShipping").value = extra.saleShipping || "";
  $("cfgPresetSaleNote").value = extra.saleNote || "";
  $("cfgPresetSaleDelivery").value = extra.saleDelivery || "";

  const grid = $("codeMapGrid");
  const map = state.settings.codeMap || DEFAULT_CODE_MAP;
  grid.innerHTML = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"]
    .map(
      (digit) => `
      <div class="codemap-cell">
        <span class="codemap-digit">${digit}</span>
        <input type="text" class="codemap-input" data-digit="${digit}" value="${escapeHtml(map[digit] || "")}" maxlength="6" />
      </div>
    `
    )
    .join("");

  updateSyncDetailUI();
}

function updateSyncDetailUI() {
  const detail = $("syncModeDetail");
  if (!detail) return;
  if (state.uploadLocked || state.syncPhase !== "ready") {
    detail.textContent = "Đang khóa đồng bộ lên • Đang đồng bộ xuống";
  } else {
    detail.textContent = "Sẵn sàng (đồng bộ khi AI xong & khi Lưu)";
  }
}

async function handleLogoFileChange(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  try {
    const compressedDataUrl = await compressLogoFile(file);
    state.pendingLogo = compressedDataUrl;
    $("settingsLogoPreview").src = compressedDataUrl;
    showToast("Đã chọn logo mới! Nhấn \"Lưu cấu hình & Đồng bộ\" để áp dụng.");
  } catch (err) {
    showToast("Không thể xử lý ảnh logo: " + err.message, "error");
  } finally {
    e.target.value = "";
  }
}

function handleResetLogo() {
  state.pendingLogo = "";
  $("settingsLogoPreview").src = DEFAULT_LOGO_SRC;
  showToast("Đã chọn logo mặc định. Nhấn \"Lưu cấu hình & Đồng bộ\" để lưu.");
}

function handleSaveSettings() {
  const newCodeMap = {};
  document.querySelectorAll(".codemap-input").forEach((inp) => {
    newCodeMap[inp.dataset.digit] = inp.value.trim().toLowerCase();
  });

  const nextLogo = state.pendingLogo !== null ? state.pendingLogo : state.settings.appLogo;

  state.settings = {
    ...state.settings,
    appTitle: $("cfgAppTitle").value.trim() || DEFAULT_SETTINGS.appTitle,
    fbAuthorName: $("cfgFbAuthor").value.trim() || DEFAULT_SETTINGS.fbAuthorName,
    googleDocUrl: $("cfgGoogleDocUrl").value.trim() || DEFAULT_GOOGLE_DOC_URL,
    aiStyle: $("aiStyleSelect") ? $("aiStyleSelect").value : (state.settings.aiStyle || "tu_nhien"),
    appLogo: nextLogo || "",
    shippingText: normalizeShippingText($("cfgShipping").value),
    colorNote: $("cfgColorNote").value.trim(),
    orderNote: $("cfgOrderNote").value.trim(),
    deliveryText: $("cfgDelivery").value.trim(),
    contactText: $("cfgContact").value.trim(),
    dividerText: $("cfgDivider").value.trim(),
    extraPresets: {
      gomDelivery: $("cfgPresetGomDelivery").value.trim() || DEFAULT_SETTINGS.extraPresets.gomDelivery,
      sanShipping: normalizeShippingText($("cfgPresetSanShipping").value) || DEFAULT_SETTINGS.extraPresets.sanShipping,
      sanStatus: $("cfgPresetSanStatus").value.trim() || DEFAULT_SETTINGS.extraPresets.sanStatus,
      saleShipping: normalizeShippingText($("cfgPresetSaleShipping").value) || DEFAULT_SETTINGS.extraPresets.saleShipping,
      saleNote: $("cfgPresetSaleNote").value.trim() || DEFAULT_SETTINGS.extraPresets.saleNote,
      saleDelivery: $("cfgPresetSaleDelivery").value.trim() || DEFAULT_SETTINGS.extraPresets.saleDelivery
    },
    codeMap: newCodeMap,
    updatedAt: Date.now()
  };
  state.pendingLogo = null;
  state.hasLocalChanges = true;

  persistSettingsLocal();
  applyBranding();
  renderSettingsForm();
  renderPreview();
  showToast("Đã lưu cấu hình!", "success");

  if (!state.uploadLocked && state.syncPhase === "ready") {
    runTwoWaySync(false, "up");
  }
}

function handleResetSettings() {
  if (!confirm("Khôi phục toàn bộ cấu hình biểu mẫu, tiêu đề, logo và quy ước mã số về mặc định?")) return;
  state.pendingLogo = null;
  state.settings = {
    ...cloneObj(DEFAULT_SETTINGS),
    updatedAt: Date.now()
  };
  state.hasLocalChanges = true;
  saveAiStylePreference("tu_nhien", false);
  persistSettingsLocal();
  applyBranding();
  renderSettingsForm();
  renderPreview();
  showToast("Đã khôi phục mặc định.");
  if (!state.uploadLocked && state.syncPhase === "ready") {
    runTwoWaySync(false, "up");
  }
}

async function handleSaveServerUrl() {
  const newGasUrl = $("cfgGasUrl").value.trim();
  const newDocUrl = $("cfgGoogleDocUrl").value.trim() || DEFAULT_GOOGLE_DOC_URL;

  if (!newGasUrl || !/^https?:\/\//i.test(newGasUrl)) {
    showToast("Vui lòng nhập đường dẫn Google Apps Script hợp lệ (https://...).", "warning");
    return;
  }

  state.gasUrl = newGasUrl;
  state.settings.googleDocUrl = newDocUrl;
  state.settings.updatedAt = Date.now();
  state.hasLocalChanges = true;

  try {
    localStorage.setItem(STORAGE_KEYS.GAS_URL, newGasUrl);
  } catch (_) {}
  persistSettingsLocal();

  await testConnectionAndPull();
}

function handleResetServerUrl() {
  state.gasUrl = DEFAULT_GAS_URL;
  state.settings.googleDocUrl = DEFAULT_GOOGLE_DOC_URL;
  $("cfgGasUrl").value = DEFAULT_GAS_URL;
  $("cfgGoogleDocUrl").value = DEFAULT_GOOGLE_DOC_URL;
  try {
    localStorage.removeItem(STORAGE_KEYS.GAS_URL);
  } catch (_) {}
  persistSettingsLocal();
  showToast("Đã khôi phục link Máy chủ & Google Tài liệu mặc định.");
}

async function testConnectionAndPull() {
  const infoBox = $("connectionInfo");
  infoBox.className = "connection-info ok";
  infoBox.textContent = "Đang kiểm tra kết nối trực tiếp tới Google Apps Script...";

  try {
    const ping = await callBackendApi({
      action: "ping",
      googleDocUrl: getActiveGoogleDocUrl()
    });
    const keyCount = Number(ping.keyCount || (ping.hasGeminiKey ? 1 : 0));
    const aiStatus = keyCount > 0
      ? `Sẵn sàng (${keyCount} khóa Gemini API${keyCount > 1 ? " — tự chuyển khi lỗi/hết lượt" : ""})`
      : "Chưa có GEMINI_API_KEY trong Apps Script";
    const docStatus = ping.docReady
      ? `Đã kết nối (${ping.docTitle || "Google Tài liệu"})`
      : (ping.docError || "Cần chạy testSetup() 1 lần trong Apps Script để cấp quyền Google Docs");

    infoBox.className = "connection-info ok";
    infoBox.innerHTML = `
      <strong>Kết nối thành công!</strong><br/>
      • Bảng tính nền: <strong>${escapeHtml(ping.sheetName || "Google Sheet")}</strong><br/>
      • Google Tài liệu: ${escapeHtml(docStatus)}<br/>
      • Trạng thái AI: ${escapeHtml(aiStatus)}
    `;

    await performPullDownThenUnlock(false);
    showToast("Đã kết nối & đồng bộ thành công!", "success");
  } catch (err) {
    infoBox.className = "connection-info err";
    infoBox.textContent = "Kết nối thất bại: " + err.message;
    showToast("Lỗi kết nối máy chủ: " + err.message, "error");
  }
}

// ==================== LOCAL STORAGE HELPERS ====================

function sanitizeLoadedSettings(raw) {
  const merged = {
    ...cloneObj(DEFAULT_SETTINGS),
    ...(raw || {}),
    extraPresets: { ...DEFAULT_SETTINGS.extraPresets, ...((raw && raw.extraPresets) || {}) },
    codeMap: { ...DEFAULT_CODE_MAP, ...((raw && raw.codeMap) || {}) }
  };
  merged.shippingText = normalizeShippingText(merged.shippingText);
  if (typeof merged.autoSaveOnCopy !== "boolean") merged.autoSaveOnCopy = true;
  if (typeof merged.autoAiOnPaste !== "boolean") merged.autoAiOnPaste = false;
  if (!VALID_AI_STYLES.includes(merged.aiStyle)) merged.aiStyle = "tu_nhien";
  if (!merged.fbAuthorName) merged.fbAuthorName = DEFAULT_SETTINGS.fbAuthorName;
  if (!merged.googleDocUrl) merged.googleDocUrl = DEFAULT_GOOGLE_DOC_URL;
  return merged;
}

function persistPostsLocal() {
  try {
    localStorage.setItem(STORAGE_KEYS.POSTS, JSON.stringify(state.posts));
  } catch (_) {}
}

function persistSettingsLocal() {
  try {
    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(state.settings));
  } catch (_) {}
}

function loadLocalData() {
  try {
    const savedGas = localStorage.getItem(STORAGE_KEYS.GAS_URL);
    state.gasUrl = (savedGas && savedGas.trim()) ? savedGas.trim() : DEFAULT_GAS_URL;
  } catch (_) {
    state.gasUrl = DEFAULT_GAS_URL;
  }

  try {
    const rawSettings = localStorage.getItem(STORAGE_KEYS.SETTINGS);
    if (rawSettings) {
      state.settings = sanitizeLoadedSettings(JSON.parse(rawSettings));
    }
  } catch (_) {}

  try {
    const rawPosts = localStorage.getItem(STORAGE_KEYS.POSTS);
    if (rawPosts) {
      const parsed = JSON.parse(rawPosts);
      if (Array.isArray(parsed)) state.posts = parsed;
    }
  } catch (_) {}
}

// ==================== SMART 2-POINT SYNC ENGINE ====================

function updateSyncBadge(status, text) {
  const pill = $("syncStatusPill");
  const label = $("syncStatusText");
  if (!pill || !label) return;
  pill.className = "sync-pill status-" + status;
  label.textContent = text;
  updateSyncDetailUI();
}

function clearRetryTimer() {
  if (state.retryTimer) {
    clearTimeout(state.retryTimer);
    state.retryTimer = null;
  }
}

function mergePostsLists(localList, remoteList, preferRemoteOnTie = true) {
  const map = new Map();
  for (const item of localList || []) {
    if (item && item.id) map.set(item.id, item);
  }
  for (const remote of remoteList || []) {
    if (!remote || !remote.id) continue;
    const local = map.get(remote.id);
    if (!local) {
      map.set(remote.id, remote);
    } else {
      const rTime = Number(remote.updatedAt || remote.createdAt || 0);
      const lTime = Number(local.updatedAt || local.createdAt || 0);
      if (rTime > lTime || (preferRemoteOnTie && rTime === lTime)) {
        map.set(remote.id, remote);
      }
    }
  }
  return Array.from(map.values());
}

function applyServerSnapshot(res, isInitialPull = false) {
  if (Array.isArray(res.posts)) {
    state.posts = mergePostsLists(state.posts, res.posts, true);
    persistPostsLocal();
    renderHistory();
  }

  if (res.settings && typeof res.settings === "object") {
    const remoteUpdated = Number(res.settings.updatedAt || 0);
    const localUpdated = Number(state.settings.updatedAt || 0);
    if (isInitialPull || remoteUpdated > localUpdated) {
      state.settings = sanitizeLoadedSettings(res.settings);
      // Ưu tiên kiểu viết người dùng đang chọn trên thiết bị này nếu đã lưu cục bộ
      const localStyle = (() => {
        try { return localStorage.getItem(STORAGE_KEYS.AI_STYLE); } catch (_) { return null; }
      })();
      if (localStyle && VALID_AI_STYLES.includes(localStyle)) {
        state.settings.aiStyle = localStyle;
      } else if ($("aiStyleSelect") && VALID_AI_STYLES.includes(state.settings.aiStyle)) {
        $("aiStyleSelect").value = state.settings.aiStyle;
        updateAiButtonLabel(state.aiBusy);
      }
      persistSettingsLocal();
      applyBranding();
      renderSettingsForm();
      renderPreview();
    }
  }
}

async function performPullDownThenUnlock(replaceLocal = false) {
  if (state.isSyncing || state.aiBusy) return;
  clearRetryTimer();

  state.uploadLocked = true;
  state.syncPhase = "pull_only";
  state.isSyncing = true;

  $("btnManualSync").classList.add("spinning");
  updateSyncBadge("syncing", "Đồng bộ xuống");

  try {
    const res = await callBackendApi({ action: "pull" });

    if (replaceLocal && Array.isArray(res.posts)) {
      state.posts = res.posts;
      persistPostsLocal();
      renderHistory();
      if (res.settings && typeof res.settings === "object" && Object.keys(res.settings).length > 0) {
        state.settings = sanitizeLoadedSettings(res.settings);
        persistSettingsLocal();
        applyBranding();
        renderSettingsForm();
        renderPreview();
      }
    } else {
      applyServerSnapshot(res, true);
    }

    localStorage.setItem(STORAGE_KEYS.INIT_PULLED, String(Date.now()));
    state.uploadLocked = false;
    state.syncPhase = "ready";
    state.hasLocalChanges = false;
    updateSyncBadge("synced", "Đã đồng bộ");
  } catch (_) {
    state.uploadLocked = true;
    state.syncPhase = "pull_only";
    updateSyncBadge("error", "Lỗi đồng bộ");
    state.retryTimer = setTimeout(() => performPullDownThenUnlock(replaceLocal), INITIAL_PULL_RETRY_MS);
  } finally {
    state.isSyncing = false;
    $("btnManualSync").classList.remove("spinning");
  }
}

async function runTwoWaySync(isManual = false, directionHint = "auto", docPost = null) {
  if (state.aiBusy) return;
  if (state.isSyncing) return;

  if (state.uploadLocked || state.syncPhase !== "ready") {
    return performPullDownThenUnlock(false);
  }

  const isUploading = directionHint === "up" || state.hasLocalChanges || !!docPost;

  state.isSyncing = true;
  $("btnManualSync").classList.add("spinning");
  if (isUploading) {
    updateSyncBadge("uploading", "Đồng bộ lên");
  } else {
    updateSyncBadge("syncing", "Đồng bộ xuống");
  }

  try {
    const res = await callBackendApi({
      action: "sync",
      posts: state.posts,
      settings: state.settings,
      googleDocUrl: getActiveGoogleDocUrl(),
      docPost: docPost || null
    });

    applyServerSnapshot(res, false);
    state.hasLocalChanges = false;
    updateSyncBadge("synced", "Đã đồng bộ");

    if (res.docSync && res.docSync.error) {
      showToast("Đã lưu Sheet, nhưng chưa ghi được Google Docs: " + res.docSync.error, "warning");
    } else if (isManual) {
      showToast("Đã đồng bộ dữ liệu!", "success");
    }
  } catch (err) {
    updateSyncBadge("error", "Lỗi đồng bộ");
    if (isManual) showToast("Lỗi đồng bộ: " + err.message, "error");
  } finally {
    state.isSyncing = false;
    $("btnManualSync").classList.remove("spinning");
  }
}

function startSyncLifecycle() {
  clearRetryTimer();
  const alreadyInitialized = !!localStorage.getItem(STORAGE_KEYS.INIT_PULLED);
  performPullDownThenUnlock(!alreadyInitialized);
}

// ==================== BACKUP EXPORT / IMPORT ====================

function handleExportJson() {
  const payload = {
    exportedAt: new Date().toISOString(),
    settings: state.settings,
    posts: state.posts
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `sao-luu-quynh-meo-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast("Đã xuất file sao lưu JSON!", "success");
}

function handleImportJson(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result || "{}"));
      if (Array.isArray(parsed.posts)) {
        state.posts = mergePostsLists(state.posts, parsed.posts, true);
        persistPostsLocal();
        renderHistory();
      }
      if (parsed.settings && typeof parsed.settings === "object") {
        state.settings = sanitizeLoadedSettings({ ...parsed.settings, updatedAt: Date.now() });
        persistSettingsLocal();
        applyBranding();
        renderSettingsForm();
        renderPreview();
      }
      state.hasLocalChanges = true;
      showToast("Đã nhập dữ liệu sao lưu!", "success");
      if (!state.uploadLocked && state.syncPhase === "ready") runTwoWaySync(false, "up");
    } catch (_) {
      showToast("File JSON không hợp lệ.", "error");
    } finally {
      e.target.value = "";
    }
  };
  reader.readAsText(file);
}

// ==================== NAVIGATION & MOBILE BOTTOM DOCK ====================

function switchView(viewName) {
  $("navEditor").classList.toggle("active", viewName === "editor");
  $("navHistory").classList.toggle("active", viewName === "history");
  $("navSettings").classList.toggle("active", viewName === "settings");

  const mEditor = $("mobileNavEditor");
  const mHistory = $("mobileNavHistory");
  if (mEditor) mEditor.classList.toggle("active", viewName === "editor");
  if (mHistory) mHistory.classList.toggle("active", viewName === "history");

  $("viewEditor").classList.toggle("active", viewName === "editor");
  $("viewHistory").classList.toggle("active", viewName === "history");
  $("viewSettings").classList.toggle("active", viewName === "settings");

  const bottomDock = $("mobileBottomNav");
  if (bottomDock) bottomDock.classList.remove("dock-hidden");
  if (viewName !== "editor") {
    $("btnMobileJumpPreview").classList.add("hidden");
  }

  if (viewName === "history") renderHistory();
  if (viewName === "settings") {
    state.pendingLogo = null;
    renderSettingsForm();
  }
}

function setupMobileScrollNav() {
  const dock = $("mobileBottomNav");
  if (!dock) return;

  let lastScrollY = window.scrollY || 0;
  let ticking = false;

  const onScroll = () => {
    const currentY = Math.max(0, window.scrollY || window.pageYOffset || 0);
    const delta = currentY - lastScrollY;

    if (window.innerWidth <= 768) {
      if (currentY <= 30) {
        dock.classList.remove("dock-hidden");
      } else if (delta > 6 && currentY > 56) {
        dock.classList.add("dock-hidden");
      } else if (delta < -6) {
        dock.classList.remove("dock-hidden");
      }
    } else {
      dock.classList.remove("dock-hidden");
    }

    lastScrollY = currentY;
    ticking = false;
  };

  window.addEventListener(
    "scroll",
    () => {
      if (!ticking) {
        window.requestAnimationFrame(onScroll);
        ticking = true;
      }
    },
    { passive: true }
  );

  window.addEventListener("resize", () => {
    if (window.innerWidth > 768) {
      dock.classList.remove("dock-hidden");
    }
  });
}

// ==================== DESKTOP KEYBOARD SHORTCUTS ====================

function setupKeyboardShortcuts() {
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("aiCatModal").classList.contains("hidden")) {
      setCatModalOpen(false);
      return;
    }
    const mod = e.ctrlKey || e.metaKey;
    if (!mod) return;

    // Ctrl + Enter trong ô nguồn hàng hoặc ô Mô tả -> AI tóm tắt ngay
    if (e.key === "Enter" && (document.activeElement === $("rawInput") || document.activeElement === $("salesCopy"))) {
      e.preventDefault();
      handleAiSummarize(false);
      return;
    }

    if ((e.key === "s" || e.key === "S") && $("viewEditor").classList.contains("active")) {
      e.preventDefault();
      handleSaveHistory(false);
    }
  });
}

// ==================== EVENT BINDINGS & INIT ====================

function bindEvents() {
  $("navEditor").addEventListener("click", () => switchView("editor"));
  $("navHistory").addEventListener("click", () => switchView("history"));
  $("mobileNavEditor").addEventListener("click", () => switchView("editor"));
  $("mobileNavHistory").addEventListener("click", () => switchView("history"));
  $("navSettings").addEventListener("click", () => switchView("settings"));
  $("btnCloseCatModal").addEventListener("click", () => setCatModalOpen(false));
  $("catModalBackdrop").addEventListener("click", () => setCatModalOpen(false));
  $("btnThemeToggle").addEventListener("click", toggleTheme);

  $("btnManualSync").addEventListener("click", () => {
    if (state.aiBusy) {
      showToast("AI đang tóm tắt, đồng bộ sẽ tự chạy ngay sau khi xong.", "info");
      return;
    }
    runTwoWaySync(true, state.hasLocalChanges ? "up" : "down");
  });

  // TỰ ĐỘNG TRÍCH XUẤT NGAY KHI DÁN vào ô Nội dung nguồn hàng (+ tự gọi AI nếu bật gạt "Tự AI khi dán")
  $("rawInput").addEventListener("paste", () => {
    setTimeout(() => {
      const val = $("rawInput").value;
      if (!val.trim()) return;
      extractFromRawAndFill(val, false);
      if ($("toggleAutoAiOnPaste").checked) {
        handleAiSummarize(false);
      } else {
        setAiFeedback(`Đã trích xuất tự động! Sửa tay hoặc bấm "AI tóm tắt (${getAiStyleLineTag($("aiStyleSelect").value)})".`, "info");
      }
    }, 20);
  });

  $("btnLoadSample").addEventListener("click", () => {
    $("rawInput").value = SAMPLE_RAW_INPUT;
    extractFromRawAndFill(SAMPLE_RAW_INPUT, true);
    if ($("toggleAutoAiOnPaste").checked) {
      handleAiSummarize(false);
    }
  });
  $("btnClearRaw").addEventListener("click", () => {
    $("rawInput").value = "";
    setAiFeedback("");
    $("rawInput").focus();
  });
  $("btnQuickParse").addEventListener("click", handleQuickParse);

  // AI buttons inside Mô tả bài bán hàng
  $("btnRestoreOriginalDesc").addEventListener("click", handleRestoreOriginalDesc);
  $("aiStyleSelect").addEventListener("change", () => {
    saveAiStylePreference($("aiStyleSelect").value, true);
  });
  $("btnAiSummarize").addEventListener("click", () => handleAiSummarize(false));
  $("btnAiRewriteOnly").addEventListener("click", () => handleAiSummarize(true));
  $("btnStopAi").addEventListener("click", stopAiGeneration);
  $("btnStopAiModal").addEventListener("click", stopAiGeneration);

  $("toggleAutoAiOnPaste").addEventListener("change", () => {
    state.settings.autoAiOnPaste = $("toggleAutoAiOnPaste").checked;
    persistSettingsLocal();
    showToast(
      state.settings.autoAiOnPaste
        ? "Đã bật: Tự động gọi AI tóm tắt theo kiểu viết đang chọn ngay khi dán."
        : "Đã tắt: Chỉ trích xuất tự động, gọi AI khi bạn bấm nút."
    );
  });

  $("btnMobileJumpPreview").addEventListener("click", () => {
    $("btnMobileJumpPreview").classList.add("hidden");
    const target = $("previewSection");
    if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  const liveFieldIds = [
    "rawInput",
    "productName",
    "productCode",
    "price",
    "closeDate",
    "closeYear",
    "salesCopy",
    "sizeS",
    "sizeM",
    "sizeL",
    "sizeXL",
    "size2XL",
    "size3XL",
    "size4XL",
    "size5XL",
    "sizeOther",
    "colorText",
    "overrideShipping",
    "overrideDelivery",
    "overrideContact",
    "customHashName",
    "customHashDate",
    "customHashCode"
  ];
  liveFieldIds.forEach((id) => {
    $(id).addEventListener("input", renderPreview);
  });

  $("closeDate").addEventListener("blur", () => {
    const raw = $("closeDate").value.trim();
    const m = raw.match(/^(\d{1,2})\s*[\/\-\.]\s*(\d{1,2})$/);
    if (m) {
      const norm = normalizeClosingDate(m[1], m[2], null);
      $("closeDate").value = norm.closeDate;
      $("closeYear").value = norm.closeYear;
      renderPreview();
    }
  });

  document.querySelectorAll(".quick-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      $("colorText").value = pill.dataset.color || "";
      renderPreview();
    });
  });

  $("btnClearSizes").addEventListener("click", () => {
    ["sizeS", "sizeM", "sizeL", "sizeXL", "size2XL", "size3XL", "size4XL", "size5XL", "sizeOther"].forEach((id) => {
      $(id).value = "";
    });
    renderPreview();
  });

  $("btnCleanFbPolicy").addEventListener("click", handleCleanFbPolicy);
  $("btnCopyPost").addEventListener("click", handleCopyPost);
  $("btnSaveHistory").addEventListener("click", () => handleSaveHistory(false));
  $("btnNewPost").addEventListener("click", handleNewPost);
  $("btnCancelEdit").addEventListener("click", handleNewPost);

  $("historySearch").addEventListener("input", renderHistory);
  $("historyDateFilter").addEventListener("input", renderHistory);
  $("historyList").addEventListener("click", handleHistoryAction);

  $("inputLogoFile").addEventListener("change", handleLogoFileChange);
  $("btnResetLogo").addEventListener("click", handleResetLogo);
  $("btnSaveSettings").addEventListener("click", handleSaveSettings);
  $("btnResetSettings").addEventListener("click", handleResetSettings);
  $("btnExportJson").addEventListener("click", handleExportJson);
  $("inputImportJson").addEventListener("change", handleImportJson);

  // Google Docs open buttons
  $("btnOpenGoogleDocHistory").addEventListener("click", handleOpenGoogleDoc);
  $("btnOpenGoogleDocSettings").addEventListener("click", handleOpenGoogleDoc);

  // Bottom Server & Google Docs Box iOS Toggle (hidden by default)
  $("toggleServerBox").addEventListener("change", () => {
    const show = $("toggleServerBox").checked;
    $("serverConfigBody").classList.toggle("hidden", !show);
    $("serverToggleLabel").textContent = show ? "Đang hiện" : "Đang ẩn";
  });
  $("btnSaveServerUrl").addEventListener("click", handleSaveServerUrl);
  $("btnResetServerUrl").addEventListener("click", handleResetServerUrl);

  // Preset bar
  document.querySelectorAll(".preset-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      setActivePreset(btn.dataset.preset, true);
    });
  });

  // Auto-save on Copy toggle
  $("toggleAutoSaveOnCopy").addEventListener("change", () => {
    state.settings.autoSaveOnCopy = $("toggleAutoSaveOnCopy").checked;
    persistSettingsLocal();
    updateCopyButtonLabel();
  });

  // History batch chips & batch tools
  $("historyBatchBar").addEventListener("click", (e) => {
    const chip = e.target.closest("button[data-batch]");
    if (!chip) return;
    state.activeBatchFilter = chip.dataset.batch || "";
    renderHistory();
  });
  $("btnCopyBatchList").addEventListener("click", handleCopyBatchSummary);
  $("btnExportBatchCsv").addEventListener("click", handleExportBatchCsv);
  $("btnPruneOldPosts").addEventListener("click", handlePruneOldPosts);

  // PWA install
  $("btnInstallPwa").addEventListener("click", async () => {
    if (!state.deferredPwaPrompt) return;
    state.deferredPwaPrompt.prompt();
    const res = await state.deferredPwaPrompt.userChoice;
    state.deferredPwaPrompt = null;
    $("btnInstallPwa").classList.add("hidden");
    if (res && res.outcome === "accepted") {
      showToast("Đang cài ứng dụng Quỳnh Mèo lên màn hình chính!", "success");
    }
  });
}

function setupPwa() {
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    });
  }

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    state.deferredPwaPrompt = e;
    const btn = $("btnInstallPwa");
    if (btn) btn.classList.remove("hidden");
  });

  window.addEventListener("appinstalled", () => {
    state.deferredPwaPrompt = null;
    const btn = $("btnInstallPwa");
    if (btn) btn.classList.add("hidden");
    showToast("Đã cài ứng dụng Quỳnh Mèo thành công!", "success");
  });
}

function initApp() {
  initTheme();
  loadLocalData();
  applyBranding();
  bindEvents();
  setupMobileScrollNav();
  setupKeyboardShortcuts();
  setupPwa();

  $("toggleAutoSaveOnCopy").checked = state.settings.autoSaveOnCopy !== false;
  $("toggleAutoAiOnPaste").checked = !!state.settings.autoAiOnPaste;
  const restoredStyle = getSavedAiStyle();
  $("aiStyleSelect").value = restoredStyle;
  state.settings.aiStyle = restoredStyle;
  updateAiButtonLabel(false);
  updateCopyButtonLabel();
  renderSettingsForm();

  const draft = loadDraftLocal();
  if (draft) {
    writeFormData(draft);
  } else {
    $("closeYear").value = String(new Date().getFullYear());
    renderPreview();
  }

  renderHistory();

  const pendingJob = loadPendingAiJob();
  if (pendingJob) {
    checkPendingAiJobOnStartup(0).finally(() => {
      startSyncLifecycle();
    });
  } else {
    startSyncLifecycle();
  }
}

document.addEventListener("DOMContentLoaded", initApp);
