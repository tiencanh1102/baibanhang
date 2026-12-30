/* ==========================================================================
   QUỲNH MÈO STUDIO — FRONTEND V3
   - Kết nối bảo mật qua Cloudflare Pages Function (/api/gas -> Secret GAS_SCRIPT_URL)
   - Nhãn đồng bộ gọn không kèm giờ phút giây: Đồng bộ xuống / Đồng bộ lên / Đã đồng bộ
   - Thiết bị mới: Tự khóa đẩy lên -> Đồng bộ xuống xong -> Mở đồng bộ 2 chiều 10s/lần
   - Tự xóa dấu cách thừa sau icon 🛵 (🛵Cước 15-20k...)
   - Popup chờ AI "Quý bà Quỳnh Mèo" kèm dàn mèo SVG hoạt hình dễ thương
   - Hỗ trợ Size S..4XL (trống tự ẩn), phím tắt Ctrl+Enter & Ctrl+S
   ========================================================================== */

const API_ENDPOINT = "/api/gas";
const DEFAULT_LOGO_SRC = "logo.png";

const SYNC_INTERVAL_MS = 10000;
const INITIAL_PULL_RETRY_MS = 5000;

const STORAGE_KEYS = {
  SETTINGS: "sb_settings_v2",
  POSTS: "sb_posts_v2",
  DRAFT: "sb_draft_v2",
  INIT_PULLED: "sb_init_pulled_v2",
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
  shippingText: "🛵Cước 15-20k theo thực tế gửi, từ 3sp/set",
  colorNote: "Sp thực tế có thể đậm hoặc nhạt hơn ảnh do góc chụp hoặc do hiệu ứng ánh sáng.",
  orderNote: "🚛Hàng order không hoàn huỷ với bất kỳ lý do gì.",
  deliveryText: "🚚 Hàng về sau 4-5 tuần (hoặc có thể sớm hơn)",
  contactText: "🏫 Ib Quỳnh 🔜 0944721976",
  dividerText: "----------------🌼🌼🌼----------------",
  unicodeBoldDefault: false,
  autoSaveOnCopy: true,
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
  settings: cloneObj(DEFAULT_SETTINGS),
  pendingLogo: null,
  posts: [],
  editingId: null,
  uploadLocked: true, // Khóa đồng bộ chiều lên cho đến khi tải chiều xuống xong
  syncPhase: "pull_only", // pull_only | two_way
  hasLocalChanges: false, // Đánh dấu có thay đổi cục bộ cần "Đồng bộ lên"
  isSyncing: false,
  syncTimer: null,
  retryTimer: null,
  aiBusy: false,
  aiAbortController: null,
  aiCancelled: false,
  catModalTimer: null,
  catCountdownInterval: null,
  activePreset: "order_4_5", // order_4_5 | gom_nhanh | co_san | sale_xa_kho
  activeBatchFilter: "", // "" = tất cả, hoặc "01/01", "__co_san__", "__khac__"
  deferredPwaPrompt: null
};

// ==================== DOM HELPERS ====================
const $ = (id) => document.getElementById(id);

function cloneObj(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function generateId() {
  return "post_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Tự động bỏ dấu cách thừa ngay sau icon xe máy 🛵 để sát liền chữ "Cước..."
 */
function normalizeShippingText(text) {
  const s = String(text || "").trim();
  if (!s) return "";
  return s.replace(/^🛵\s+/, "🛵");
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
  }, 2600);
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

// ==================== CUTE CAT AI LOADING MODAL (5s AUTO-HIDE + CLOSE X) ====================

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

  // Tự động ẩn sau đúng 5 giây (AI vẫn tiếp tục chạy nền nếu cần thêm vài giây)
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

// ==================== CORE TEXT & RULE UTILITIES ====================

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

function toUnicodeBold(text) {
  if (!text) return "";
  const nfd = String(text).normalize("NFD");
  let out = "";
  for (const ch of nfd) {
    const code = ch.charCodeAt(0);
    if (code >= 65 && code <= 90) {
      out += String.fromCodePoint(0x1d5d4 + (code - 65));
    } else if (code >= 97 && code <= 122) {
      out += String.fromCodePoint(0x1d5ee + (code - 97));
    } else if (code >= 48 && code <= 57) {
      out += String.fromCodePoint(0x1d7ec + (code - 48));
    } else {
      out += ch;
    }
  }
  return out;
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
    year = candidate < todayStart ? now.getFullYear() + 1 : now.getFullYear();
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
  if (k === "XXXXL") return "4XL";
  if (k === "XXXL") return "3XL";
  if (k === "XXL") return "2XL";
  return k;
}

function parseRawInputRegex(rawText) {
  const text = String(rawText || "").replace(/\r\n/g, "\n").trim();
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);

  const extracted = {
    productName: "",
    productCode: "",
    price: "",
    closeDate: "",
    closeYear: "",
    rawDescription: "",
    salesCopy: "",
    sizes: { S: "", M: "", L: "", XL: "", "2XL": "", "3XL": "", "4XL": "", other: "" },
    colorText: ""
  };

  if (!lines.length) return extracted;

  const firstLine = lines[0];
  const nameCodeMatch = firstLine.match(/^(.+?)\s*[-–—|]\s*#?(\d{2,})\s*$/);
  if (nameCodeMatch) {
    extracted.productName = nameCodeMatch[1].replace(/^[^\p{L}\p{N}]+/u, "").trim();
    extracted.productCode = nameCodeMatch[2].trim();
  } else {
    let foundCodeLine = false;
    for (const line of lines.slice(0, 3)) {
      const m = line.match(/^(.+?)\s*[-–—]\s*#?(\d{3,})\s*$/);
      if (m && !/chốt|size|sz|chỉ|giá/i.test(m[1])) {
        extracted.productName = m[1].replace(/^[^\p{L}\p{N}]+/u, "").trim();
        extracted.productCode = m[2].trim();
        foundCodeLine = true;
        break;
      }
    }
    if (!foundCodeLine) {
      extracted.productName = firstLine.replace(/^[^\p{L}\p{N}]+/u, "").trim();
    }
  }

  const dateMatch = text.match(/chốt\s*(?:hàng|order|đơn)?[^\n]*?(?:ngày\s*)?(\d{1,2})\s*[\/\-\.]\s*(\d{1,2})(?:\s*[\/\-\.]\s*(\d{2,4}))?/i);
  if (dateMatch) {
    const norm = normalizeClosingDate(dateMatch[1], dateMatch[2], dateMatch[3]);
    extracted.closeDate = norm.closeDate;
    extracted.closeYear = norm.closeYear;
  }

  const priceLine = lines.find((l) => /chỉ|giá/i.test(l) && /#/.test(l)) || lines.find((l) => /#\d/.test(l));
  if (priceLine) {
    const pm = priceLine.match(/(#[^\s,;|]+)/);
    if (pm) extracted.price = pm[1].trim();
  } else {
    const fallbackPrice = text.match(/chỉ\s*[:\-]?\s*([^\s\n]+(?:\s*\/\s*[^\s\n]+)?)/i);
    if (fallbackPrice) extracted.price = fallbackPrice[1].trim();
  }

  const quoteMatch = text.match(/["“]([\s\S]*?)["”]/);
  if (quoteMatch) {
    const rawDesc = quoteMatch[1]
      .split("\n")
      .map((l) => l.trim().replace(/^[-•*+]\s*/, ""))
      .filter(Boolean)
      .join("\n");
    extracted.rawDescription = rawDesc;
    extracted.salesCopy = rawDesc.replace(/\n+/g, ", ");
  }

  const parenSizeRegex = /\(\s*(4XL|XXXXL|3XL|XXXL|2XL|XXL|XL|S|M|L)\s*[:\-–]\s*([^)]+)\)/gi;
  let sm;
  while ((sm = parenSizeRegex.exec(text)) !== null) {
    const key = normalizeSizeKey(sm[1]);
    if (Object.prototype.hasOwnProperty.call(extracted.sizes, key)) {
      extracted.sizes[key] = sm[2].trim();
    }
  }

  const lineSizeRegex = /(?:^|\n)\s*[-•*]?\s*(?:sz|size)?\s*(4XL|XXXXL|3XL|XXXL|2XL|XXL|XL|S|M|L)\s*[:\-–]\s*([^\n(]+)/gi;
  while ((sm = lineSizeRegex.exec(text)) !== null) {
    const key = normalizeSizeKey(sm[1]);
    if (Object.prototype.hasOwnProperty.call(extracted.sizes, key) && !extracted.sizes[key]) {
      extracted.sizes[key] = sm[2].trim();
    }
  }

  const freeMatch = text.match(/free\s*size[^\n]*/i);
  if (freeMatch) {
    extracted.sizes.other = freeMatch[0].trim();
  }

  const oneColorMatch = text.match(/có\s+1\s+màu\s+duy\s+nhất/i);
  if (oneColorMatch) {
    extracted.colorText = "Có 1 màu duy nhất";
  } else {
    const multiColorMatch = text.match(/có\s+(\d+)\s+màu([^\n]*)/i);
    if (multiColorMatch) {
      const count = parseInt(multiColorMatch[1], 10);
      const extra = (multiColorMatch[2] || "").trim();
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
        extracted.colorText = genericColor[1].trim();
      }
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
    sizes: {
      S: $("sizeS").value.trim(),
      M: $("sizeM").value.trim(),
      L: $("sizeL").value.trim(),
      XL: $("sizeXL").value.trim(),
      "2XL": $("size2XL").value.trim(),
      "3XL": $("size3XL").value.trim(),
      "4XL": $("size4XL").value.trim(),
      other: $("sizeOther").value.trim()
    },
    colorText: $("colorText").value.trim().replace(/^🌈\s*/, ""),
    unicodeBold: $("toggleUnicodeBold").checked,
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

  const sz = data.sizes || {};
  $("sizeS").value = sz.S || "";
  $("sizeM").value = sz.M || "";
  $("sizeL").value = sz.L || "";
  $("sizeXL").value = sz.XL || "";
  $("size2XL").value = sz["2XL"] || "";
  $("size3XL").value = sz["3XL"] || "";
  $("size4XL").value = sz["4XL"] || "";
  $("sizeOther").value = sz.other || "";

  $("colorText").value = (data.colorText || "").replace(/^🌈\s*/, "");
  if (typeof data.unicodeBold === "boolean") {
    $("toggleUnicodeBold").checked = data.unicodeBold;
  }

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
      // Mặc định: Order 4-5 tuần — giữ nguyên 100% biểu mẫu hiện nay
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

  const upperTitle = (formData.productName || "TÊN SẢN PHẨM").toUpperCase();
  lines.push(formData.unicodeBold ? toUnicodeBold(upperTitle) : upperTitle);
  lines.push(`💰Chỉ: ${formData.price || "..."}`);
  lines.push(normalizeShippingText(formData.overrideShipping || preset.shipping));
  lines.push("");

  if (formData.salesCopy) {
    lines.push(formData.salesCopy);
  }

  const sizeKeys = ["S", "M", "L", "XL", "2XL", "3XL", "4XL"];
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

function renderPreview() {
  const formData = readFormData();
  const converted = convertProductCode(formData.productCode);
  $("codeLetterPreview").textContent = converted ? `#${converted}` : "#---";

  const postText = buildFinalPost(formData, state.settings);
  $("postPreview").textContent = postText;

  const lineCount = postText ? postText.split("\n").length : 0;
  $("previewMeta").textContent = `${postText.length} ký tự • ${lineCount} dòng`;

  saveDraftLocal(formData);
}

// ==================== DRAFT PERSISTENCE ====================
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

// ==================== BACKEND API CALLER ====================

async function callBackendApi(payload, signal = null) {
  const response = await fetch(API_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json;charset=utf-8"
    },
    body: JSON.stringify(payload),
    signal: signal || undefined
  });

  const text = await response.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch (_) {
    if (response.status === 524) {
      throw new Error("Google Apps Script phản hồi quá lâu (HTTP 524). Bấm lại hoặc kiểm tra GEMINI_API_KEY / thử lại.");
    }
    throw new Error(`Máy chủ không trả về JSON hợp lệ (HTTP ${response.status}).`);
  }

  if (!response.ok || json.ok === false) {
    throw new Error(json.error || `Lỗi máy chủ HTTP ${response.status}`);
  }

  return json;
}

// ==================== AI ACTIONS ====================

function applyParsedToForm(parsed, rawText) {
  const current = readFormData();
  const merged = {
    ...current,
    rawInput: rawText,
    productName: parsed.productName || current.productName,
    productCode: parsed.productCode || current.productCode,
    price: parsed.price || current.price,
    closeDate: parsed.closeDate || current.closeDate,
    closeYear: parsed.closeYear || current.closeYear || String(new Date().getFullYear()),
    salesCopy: parsed.salesCopy || current.salesCopy,
    sizes: {
      S: (parsed.sizes && parsed.sizes.S) || "",
      M: (parsed.sizes && parsed.sizes.M) || "",
      L: (parsed.sizes && parsed.sizes.L) || "",
      XL: (parsed.sizes && parsed.sizes.XL) || "",
      "2XL": (parsed.sizes && parsed.sizes["2XL"]) || "",
      "3XL": (parsed.sizes && parsed.sizes["3XL"]) || "",
      "4XL": (parsed.sizes && parsed.sizes["4XL"]) || "",
      other: (parsed.sizes && parsed.sizes.other) || ""
    },
    colorText: parsed.colorText || current.colorText
  };
  writeFormData(merged);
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
    showToast("Vui lòng dán nội dung gốc trước khi bóc tách.", "warning");
    $("rawInput").focus();
    return;
  }
  const parsed = parseRawInputRegex(rawText);
  applyParsedToForm(parsed, rawText);
  setAiFeedback("Đã bóc tách nhanh thông tin vào biểu mẫu.", "info");
  showToast("Đã bóc tách nhanh!", "success");
  showMobileJumpHint();
}

async function handleAiAnalyze() {
  if (state.aiBusy) return;
  const rawText = $("rawInput").value.trim();
  if (!rawText) {
    showToast("Vui lòng dán nội dung nguồn hàng vào ô trước.", "warning");
    $("rawInput").focus();
    return;
  }

  const regexParsed = parseRawInputRegex(rawText);
  applyParsedToForm(regexParsed, rawText);

  const style = $("aiStyleSelect").value;
  const controller = new AbortController();
  state.aiAbortController = controller;
  state.aiCancelled = false;
  setAiLoading(true);
  setCatModalOpen(true);
  setAiFeedback("");

  try {
    const res = await callBackendApi({
      action: "ai_parse",
      rawText,
      regexDraft: regexParsed,
      style
    }, controller.signal);

    const aiData = res.data || {};
    const combined = {
      productName: regexParsed.productName || aiData.productName || "",
      productCode: regexParsed.productCode || aiData.productCode || "",
      price: regexParsed.price || aiData.price || "",
      closeDate: regexParsed.closeDate || "",
      closeYear: regexParsed.closeYear || "",
      salesCopy: aiData.salesCopy || regexParsed.salesCopy || "",
      sizes: {
        S: regexParsed.sizes.S || (aiData.sizes && aiData.sizes.S) || "",
        M: regexParsed.sizes.M || (aiData.sizes && aiData.sizes.M) || "",
        L: regexParsed.sizes.L || (aiData.sizes && aiData.sizes.L) || "",
        XL: regexParsed.sizes.XL || (aiData.sizes && aiData.sizes.XL) || "",
        "2XL": regexParsed.sizes["2XL"] || (aiData.sizes && aiData.sizes["2XL"]) || "",
        "3XL": regexParsed.sizes["3XL"] || (aiData.sizes && aiData.sizes["3XL"]) || "",
        "4XL": regexParsed.sizes["4XL"] || (aiData.sizes && aiData.sizes["4XL"]) || "",
        other: regexParsed.sizes.other || (aiData.sizes && aiData.sizes.other) || ""
      },
      colorText: regexParsed.colorText || aiData.colorText || ""
    };

    if (!combined.closeDate && aiData.closeDate) {
      const dm = String(aiData.closeDate).match(/(\d{1,2})\s*[\/\-\.]\s*(\d{1,2})(?:\s*[\/\-\.]\s*(\d{2,4}))?/);
      if (dm) {
        const norm = normalizeClosingDate(dm[1], dm[2], dm[3]);
        combined.closeDate = norm.closeDate;
        combined.closeYear = norm.closeYear;
      }
    }

    applyParsedToForm(combined, rawText);
    setAiFeedback("Hoàn tất! Bài bán hàng đã được soạn sẵn bên biểu mẫu.", "success");
    showToast("Đã soạn xong bài bán hàng!", "success");
    showMobileJumpHint();
  } catch (err) {
    if (state.aiCancelled || (err && err.name === "AbortError")) {
      setAiFeedback("Đã dừng soạn bài theo yêu cầu.", "info");
      showToast("Đã dừng soạn bài.");
    } else {
      setAiFeedback(`Lỗi gọi AI: ${err.message}`, "error");
      showToast("Không gọi được AI: " + err.message, "error");
    }
  } finally {
    state.aiAbortController = null;
    state.aiCancelled = false;
    setCatModalOpen(false);
    setAiLoading(false);
  }
}

async function handleAiRewriteOnly() {
  if (state.aiBusy) return;
  const formData = readFormData();
  const sourceDesc = formData.salesCopy || formData.rawInput;
  if (!sourceDesc) {
    showToast("Chưa có mô tả sản phẩm để AI viết lại.", "warning");
    return;
  }

  const style = $("aiStyleSelect").value;
  const controller = new AbortController();
  state.aiAbortController = controller;
  state.aiCancelled = false;
  setAiLoading(true);
  setCatModalOpen(true);

  try {
    const res = await callBackendApi({
      action: "ai_rewrite",
      productName: formData.productName,
      description: sourceDesc,
      rawText: formData.rawInput,
      style
    }, controller.signal);

    if (res.salesCopy) {
      $("salesCopy").value = res.salesCopy.trim();
      renderPreview();
      showToast("Đã viết lại đoạn mô tả kiểu mới!", "success");
      showMobileJumpHint();
    }
  } catch (err) {
    if (state.aiCancelled || (err && err.name === "AbortError")) {
      showToast("Đã dừng soạn bài.");
    } else {
      showToast("Lỗi viết lại AI: " + err.message, "error");
    }
  } finally {
    state.aiAbortController = null;
    state.aiCancelled = false;
    setCatModalOpen(false);
    setAiLoading(false);
  }
}

function stopAiGeneration() {
  state.aiCancelled = true;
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
  $("btnAiAnalyze").disabled = loading;
  $("btnAiRewriteOnly").disabled = loading;
  $("btnAiAnalyzeLabel").textContent = loading ? "Đang soạn bài..." : "Nhận diện & Viết lại AI";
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
  showToast(savedNow ? "Đã sao chép & tự động lưu vào lịch sử!" : "Đã sao chép bài viết hoàn thiện!", "success");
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
      if (!silent) showToast("Đã cập nhật bài viết trong lịch sử!", "success");
    }
  } else {
    const newRecord = {
      id: generateId(),
      createdAt: now,
      updatedAt: now,
      deletedAt: 0,
      data: formData,
      finalPost,
      hashtags
    };
    state.posts.unshift(newRecord);
    state.editingId = newRecord.id;
    updateEditingUI();
    if (!silent) showToast("Đã lưu vào lịch sử!", "success");
  }

  state.hasLocalChanges = true;
  persistPostsLocal();
  renderHistory();

  if (!state.uploadLocked && state.syncPhase === "two_way") {
    runTwoWaySync(false, "up");
  }
  return true;
}

function handleNewPost() {
  state.editingId = null;
  updateEditingUI();
  writeFormData({
    rawInput: "",
    productName: "",
    productCode: "",
    price: "",
    closeDate: "",
    closeYear: String(new Date().getFullYear()),
    salesCopy: "",
    sizes: { S: "", M: "", L: "", XL: "", "2XL": "", "3XL": "", "4XL": "", other: "" },
    colorText: "",
    unicodeBold: !!state.settings.unicodeBoldDefault,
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
    if (batchKey && getBatchKeyForPost(item) !== batchKey) {
      return false;
    }
    if (dateFilter && !(d.closeDate || "").includes(dateFilter)) {
      return false;
    }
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

  // Nếu đợt đang lọc không còn bài nào -> quay về Tất cả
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
        <p>${activePosts.length ? "Thử đổi từ khóa tìm kiếm hoặc xóa bộ lọc ngày chốt." : "Soạn bài rồi bấm \"Lưu lịch sử\" để lưu trữ và đồng bộ lên các thiết bị."}</p>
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
    if (!state.uploadLocked && state.syncPhase === "two_way") {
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
    "STT",
    "Đợt / Ngày chốt",
    "Tên sản phẩm",
    "Mã SP",
    "Mã chữ",
    "Giá",
    "Bảng Size",
    "Màu sắc",
    "Ngày tạo",
    "Nội dung bài đăng"
  ];

  const rows = list.map((item, idx) => {
    const d = item.data || {};
    const sz = d.sizes || {};
    const sizeSummary = ["S", "M", "L", "XL", "2XL", "3XL", "4XL"]
      .filter((k) => sz[k])
      .map((k) => `${k}: ${sz[k]}`)
      .concat(sz.other ? [sz.other] : [])
      .join(" | ");
    const batchText = getBatchLabel(getBatchKeyForPost(item));
    const createdStr = new Date(item.createdAt || item.updatedAt).toLocaleString("vi-VN");
    const codeTag = (item.hashtags && item.hashtags.code) || "";

    return [
      idx + 1,
      batchText,
      d.productName || "",
      d.productCode || "",
      codeTag,
      d.price || "",
      sizeSummary,
      d.colorText || "",
      createdStr,
      item.finalPost || ""
    ]
      .map(csvCell)
      .join(",");
  });

  // UTF-8 BOM để mở trực tiếp bằng Excel không bị lỗi font tiếng Việt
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
  if (!confirm(`Xóa ${oldPosts.length} bài viết đã lưu quá 30 ngày để Google Sheet luôn nhẹ và đồng bộ nhanh hơn?`)) {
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
  if (!state.uploadLocked && state.syncPhase === "two_way") {
    runTwoWaySync(false, "up");
  }
}

// ==================== SETTINGS UI ====================

function renderSettingsForm() {
  $("cfgAppTitle").value = state.settings.appTitle || DEFAULT_SETTINGS.appTitle;
  $("cfgFbAuthor").value = state.settings.fbAuthorName || DEFAULT_SETTINGS.fbAuthorName;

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
  if (state.uploadLocked || state.syncPhase !== "two_way") {
    detail.textContent = "Đang khóa đồng bộ lên • Đang đồng bộ xuống";
  } else {
    detail.textContent = "Đã mở đồng bộ hai chiều (10 giây/lần)";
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

  if (!state.uploadLocked && state.syncPhase === "two_way") {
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
  persistSettingsLocal();
  applyBranding();
  renderSettingsForm();
  renderPreview();
  showToast("Đã khôi phục mặc định.");
  if (!state.uploadLocked && state.syncPhase === "two_way") {
    runTwoWaySync(false, "up");
  }
}

async function handleTestAndPull() {
  const infoBox = $("connectionInfo");
  infoBox.className = "connection-info ok";
  infoBox.textContent = "Đang kiểm tra kết nối máy chủ...";

  try {
    const ping = await callBackendApi({ action: "ping" });
    const keyCount = Number(ping.keyCount || (ping.hasGeminiKey ? 1 : 0));
    const aiStatus = keyCount > 0
      ? `Sẵn sàng (${keyCount} khóa Gemini API${keyCount > 1 ? " — tự chuyển khi hết lượt" : ""})`
      : "Chưa có GEMINI_API_KEY trong Apps Script";

    infoBox.className = "connection-info ok";
    infoBox.innerHTML = `
      <strong>Kết nối thành công!</strong><br/>
      • Bảng tính: <strong>${escapeHtml(ping.sheetName || "Google Sheet")}</strong><br/>
      • Trạng thái AI: ${escapeHtml(aiStatus)}
    `;

    await performPullDownThenUnlock(true);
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
  if (!merged.fbAuthorName) merged.fbAuthorName = DEFAULT_SETTINGS.fbAuthorName;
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

// ==================== STRICT TWO-WAY SYNC ENGINE (CLEAR DIRECTION LABELS) ====================

function updateSyncBadge(status, text) {
  const pill = $("syncStatusPill");
  const label = $("syncStatusText");
  if (!pill || !label) return;
  pill.className = "sync-pill status-" + status;
  label.textContent = text;
  updateSyncDetailUI();
}

function stopSyncTimers() {
  if (state.syncTimer) {
    clearInterval(state.syncTimer);
    state.syncTimer = null;
  }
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
      persistSettingsLocal();
      applyBranding();
      renderSettingsForm();
      renderPreview();
    }
  }
}

/**
 * GIAI ĐOẠN 1 (Thiết bị mới hoặc Tải lại từ máy chủ):
 * Khóa đẩy lên -> Chỉ chạy "Đồng bộ xuống" -> Xong mới mở khóa đồng bộ 2 chiều
 */
async function performPullDownThenUnlock(replaceLocal = false) {
  if (state.isSyncing) return;
  stopSyncTimers();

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
    state.syncPhase = "two_way";
    state.hasLocalChanges = false;
    updateSyncBadge("synced", "Đã đồng bộ");

    startTwoWayInterval();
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

/**
 * GIAI ĐOẠN 2: Đồng bộ hai chiều liên tục 10 giây/lần
 * - Khi có thay đổi ở máy hiện tại (hoặc direction === "up"): hiện "Đồng bộ lên"
 * - Khi đang kiểm tra/nhận dữ liệu từ máy chủ: hiện "Đồng bộ xuống"
 * - Khi hoàn tất: hiện "Đã đồng bộ" (không kèm giờ phút giây)
 */
async function runTwoWaySync(isManual = false, directionHint = "auto") {
  if (state.isSyncing) return;

  if (state.uploadLocked || state.syncPhase !== "two_way") {
    return performPullDownThenUnlock(false);
  }

  if (!isManual && document.hidden) return;

  const isUploading = directionHint === "up" || state.hasLocalChanges;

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
      settings: state.settings
    });

    applyServerSnapshot(res, false);
    state.hasLocalChanges = false;
    updateSyncBadge("synced", "Đã đồng bộ");
    if (isManual) showToast("Đã đồng bộ dữ liệu!", "success");
  } catch (err) {
    updateSyncBadge("error", "Lỗi đồng bộ");
    if (isManual) showToast("Lỗi đồng bộ: " + err.message, "error");
  } finally {
    state.isSyncing = false;
    $("btnManualSync").classList.remove("spinning");
  }
}

function startTwoWayInterval() {
  stopSyncTimers();
  state.syncTimer = setInterval(() => {
    runTwoWaySync(false, "auto");
  }, SYNC_INTERVAL_MS);
}

function startSyncLifecycle() {
  stopSyncTimers();
  const alreadyInitialized = !!localStorage.getItem(STORAGE_KEYS.INIT_PULLED);

  if (!alreadyInitialized) {
    performPullDownThenUnlock(true);
  } else {
    state.uploadLocked = false;
    state.syncPhase = "two_way";
    updateSyncDetailUI();
    runTwoWaySync(false, "down");
    startTwoWayInterval();
  }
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
      if (!state.uploadLocked && state.syncPhase === "two_way") runTwoWaySync(false, "up");
    } catch (_) {
      showToast("File JSON không hợp lệ.", "error");
    } finally {
      e.target.value = "";
    }
  };
  reader.readAsText(file);
}

// ==================== NAVIGATION & MOBILE BOTTOM DOCK AUTO-HIDE ====================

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
        // Vuốt lên (nội dung chạy xuống) -> ẩn thanh 2 tab
        dock.classList.add("dock-hidden");
      } else if (delta < -6) {
        // Vuốt xuống (nội dung chạy lên) -> hiện lại thanh 2 tab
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

    // Ctrl/Cmd + Enter trong ô dán gốc -> Gọi AI soạn ngay
    if (e.key === "Enter" && document.activeElement === $("rawInput")) {
      e.preventDefault();
      handleAiAnalyze();
      return;
    }

    // Ctrl/Cmd + S ở tab Soạn bài -> Lưu lịch sử nhanh
    if ((e.key === "s" || e.key === "S") && $("viewEditor").classList.contains("active")) {
      e.preventDefault();
      handleSaveHistory();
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
    runTwoWaySync(true, state.hasLocalChanges ? "up" : "down");
  });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !state.uploadLocked && state.syncPhase === "two_way") {
      runTwoWaySync(false, "auto");
    }
  });

  $("btnLoadSample").addEventListener("click", () => {
    $("rawInput").value = SAMPLE_RAW_INPUT;
    handleQuickParse();
  });
  $("btnClearRaw").addEventListener("click", () => {
    $("rawInput").value = "";
    setAiFeedback("");
    $("rawInput").focus();
  });
  $("btnQuickParse").addEventListener("click", handleQuickParse);
  $("btnAiAnalyze").addEventListener("click", handleAiAnalyze);
  $("btnAiRewriteOnly").addEventListener("click", handleAiRewriteOnly);
  $("btnStopAi").addEventListener("click", stopAiGeneration);
  $("btnStopAiModal").addEventListener("click", stopAiGeneration);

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

  $("toggleUnicodeBold").addEventListener("change", () => {
    state.settings.unicodeBoldDefault = $("toggleUnicodeBold").checked;
    persistSettingsLocal();
    renderPreview();
  });

  document.querySelectorAll(".quick-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      $("colorText").value = pill.dataset.color || "";
      renderPreview();
    });
  });

  $("btnClearSizes").addEventListener("click", () => {
    ["sizeS", "sizeM", "sizeL", "sizeXL", "size2XL", "size3XL", "size4XL", "sizeOther"].forEach((id) => {
      $(id).value = "";
    });
    renderPreview();
  });

  $("btnCopyPost").addEventListener("click", handleCopyPost);
  $("btnSaveHistory").addEventListener("click", handleSaveHistory);
  $("btnNewPost").addEventListener("click", handleNewPost);
  $("btnCancelEdit").addEventListener("click", handleNewPost);

  $("historySearch").addEventListener("input", renderHistory);
  $("historyDateFilter").addEventListener("input", renderHistory);
  $("historyList").addEventListener("click", handleHistoryAction);

  $("inputLogoFile").addEventListener("change", handleLogoFileChange);
  $("btnResetLogo").addEventListener("click", handleResetLogo);
  $("btnSaveSettings").addEventListener("click", handleSaveSettings);
  $("btnResetSettings").addEventListener("click", handleResetSettings);
  $("btnTestAndPull").addEventListener("click", handleTestAndPull);
  $("btnExportJson").addEventListener("click", handleExportJson);
  $("inputImportJson").addEventListener("change", handleImportJson);

  // V5: Preset bar clicks
  document.querySelectorAll(".preset-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      setActivePreset(btn.dataset.preset, true);
    });
  });

  // V5: Auto-save on Copy toggle
  $("toggleAutoSaveOnCopy").addEventListener("change", () => {
    state.settings.autoSaveOnCopy = $("toggleAutoSaveOnCopy").checked;
    persistSettingsLocal();
    updateCopyButtonLabel();
  });

  // V5: History batch chips & batch tools
  $("historyBatchBar").addEventListener("click", (e) => {
    const chip = e.target.closest("button[data-batch]");
    if (!chip) return;
    state.activeBatchFilter = chip.dataset.batch || "";
    renderHistory();
  });
  $("btnCopyBatchList").addEventListener("click", handleCopyBatchSummary);
  $("btnExportBatchCsv").addEventListener("click", handleExportBatchCsv);
  $("btnPruneOldPosts").addEventListener("click", handlePruneOldPosts);

  // V5: PWA 1-tap install button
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
  updateCopyButtonLabel();
  renderSettingsForm();

  const draft = loadDraftLocal();
  if (draft) {
    writeFormData(draft);
  } else {
    $("closeYear").value = String(new Date().getFullYear());
    $("toggleUnicodeBold").checked = !!state.settings.unicodeBoldDefault;
    renderPreview();
  }

  renderHistory();
  startSyncLifecycle();
}

document.addEventListener("DOMContentLoaded", initApp);
