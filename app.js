/* ==========================================================================
   TRỢ LÝ VIẾT BÀI BÁN HÀNG — FRONTEND LOGIC & TWO-WAY CLOUD SYNC
   ========================================================================== */

// >>> TÙY CHỌN: Dán link Google Apps Script Web App của bạn vào đây trước khi
// up lên GitHub để mọi thiết bị mới truy cập tự động kết nối & đồng bộ ngay!
const DEFAULT_GAS_URL = "";

const SYNC_INTERVAL_MS = 10000; // Đồng bộ hai chiều 10 giây/lần
const INITIAL_PULL_RETRY_MS = 5000;

const STORAGE_KEYS = {
  GAS_URL: "sb_gas_url_v1",
  SETTINGS: "sb_settings_v1",
  POSTS: "sb_posts_v1",
  DRAFT: "sb_draft_v1",
  INIT_PREFIX: "sb_init_pulled_v1_"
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
  shippingText: "🛵 Cước 15-20k theo thực tế gửi, từ 3sp/set",
  colorNote: "Sp thực tế có thể đậm hoặc nhạt hơn ảnh do góc chụp hoặc do hiệu ứng ánh sáng.",
  orderNote: "🚛Hàng order không hoàn huỷ với bất kỳ lý do gì.",
  deliveryText: "🚚 Hàng về sau 4-5 tuần (hoặc có thể sớm hơn)",
  contactText: "🏫 Ib Quỳnh 🔜 0944721976",
  dividerText: "----------------🌼🌼🌼----------------",
  unicodeBoldDefault: false,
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
  gasUrl: "",
  settings: cloneObj(DEFAULT_SETTINGS),
  posts: [], // Includes active & soft-deleted items (deletedAt > 0) for reliable 2-way sync
  editingId: null,
  syncPhase: "idle", // idle | initial_pull | ready
  isSyncing: false,
  syncTimer: null,
  retryTimer: null,
  lastSyncAt: null,
  aiBusy: false
};

// ==================== DOM HELPERS ====================
const $ = (id) => document.getElementById(id);

function cloneObj(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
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

// ==================== CORE TEXT & RULE UTILITIES ====================

/**
 * Loại bỏ dấu tiếng Việt, chuyển thường, giữ chữ và số để tạo #tênsảnphẩm
 */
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

/**
 * Quy ước chuyển mã số sản phẩm sang chữ (0:k, 1:m, 2:h, 3:ba, 4:bo, 5:n, 6:s, 7:by, 8:t, 9:c)
 */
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

/**
 * Chuyển chữ sang In Đậm Unicode (Mathematical Sans-Serif Bold) giữ chuẩn dấu tiếng Việt
 */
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
      // Giữ nguyên Đ/đ và các dấu thanh kết hợp (\u0300-\u0323...) để hiển thị đẹp trên Facebook/Zalo
      out += ch;
    }
  }
  return out;
}

/**
 * Chuẩn hóa ngày dd/mm và tự suy luận năm hợp lý (VD: đang cuối tháng 12, chốt 1/1 -> năm sau)
 */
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

/**
 * Chuẩn hóa chuỗi ngày do người dùng gõ tay (VD: 1/1 -> 01/01)
 */
function formatCloseDateDisplay(rawDate) {
  const m = String(rawDate || "").trim().match(/^(\d{1,2})\s*[\/\-\.]\s*(\d{1,2})$/);
  if (!m) return String(rawDate || "").trim();
  return `${String(parseInt(m[1], 10)).padStart(2, "0")}/${String(parseInt(m[2], 10)).padStart(2, "0")}`;
}

/**
 * Bóc tách thông tin tự động từ nội dung gốc bằng Regex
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
    rawDescription: "",
    salesCopy: "",
    sizes: { S: "", M: "", L: "", XL: "", "2XL": "", "3XL": "", other: "" },
    colorText: ""
  };

  if (!lines.length) return extracted;

  // 1. Tên sản phẩm & mã số sản phẩm (ưu tiên dòng đầu tiên có dạng "Tên SP – 81325")
  const firstLine = lines[0];
  const nameCodeMatch = firstLine.match(/^(.+?)\s*[-–—|]\s*#?(\d{2,})\s*$/);
  if (nameCodeMatch) {
    extracted.productName = nameCodeMatch[1].replace(/^[^\p{L}\p{N}]+/u, "").trim();
    extracted.productCode = nameCodeMatch[2].trim();
  } else {
    // Tìm dòng khác có mã số ở cuối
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

  // 2. Ngày chốt hàng (VD: "Chốt hàng: trước 24h ngày 1/1")
  const dateMatch = text.match(/chốt\s*(?:hàng|order|đơn)?[^\n]*?(?:ngày\s*)?(\d{1,2})\s*[\/\-\.]\s*(\d{1,2})(?:\s*[\/\-\.]\s*(\d{2,4}))?/i);
  if (dateMatch) {
    const norm = normalizeClosingDate(dateMatch[1], dateMatch[2], dateMatch[3]);
    extracted.closeDate = norm.closeDate;
    extracted.closeYear = norm.closeYear;
  }

  // 3. Giá sản phẩm (lấy từ #, ưu tiên dòng chứa CHỈ / GIÁ)
  const priceLine = lines.find((l) => /chỉ|giá/i.test(l) && /#/.test(l)) || lines.find((l) => /#\d/.test(l));
  if (priceLine) {
    const pm = priceLine.match(/(#[^\s,;|]+)/);
    if (pm) {
      extracted.price = pm[1].trim();
    }
  } else {
    const fallbackPrice = text.match(/chỉ\s*[:\-]?\s*([^\s\n]+(?:\s*\/\s*[^\s\n]+)?)/i);
    if (fallbackPrice) {
      extracted.price = fallbackPrice[1].trim();
    }
  }

  // 4. Nội dung bài bán hàng (trong dấu ngoặc kép "..." hoặc “...”)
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

  // 5. Bảng Size: dạng (S: 40-47.5kg) (M: 47.5-55kg) ...
  const parenSizeRegex = /\(\s*(3XL|2XL|XXL|XL|S|M|L)\s*[:\-–]\s*([^)]+)\)/gi;
  let sm;
  while ((sm = parenSizeRegex.exec(text)) !== null) {
    let key = sm[1].toUpperCase();
    if (key === "XXL") key = "2XL";
    if (Object.prototype.hasOwnProperty.call(extracted.sizes, key)) {
      extracted.sizes[key] = sm[2].trim();
    }
  }

  // Bổ sung dạng từng dòng "-Sz S: 40-47.5kg" nếu chưa có
  const lineSizeRegex = /(?:^|\n)\s*[-•*]?\s*(?:sz|size)?\s*(3XL|2XL|XXL|XL|S|M|L)\s*[:\-–]\s*([^\n(]+)/gi;
  while ((sm = lineSizeRegex.exec(text)) !== null) {
    let key = sm[1].toUpperCase();
    if (key === "XXL") key = "2XL";
    if (Object.prototype.hasOwnProperty.call(extracted.sizes, key) && !extracted.sizes[key]) {
      extracted.sizes[key] = sm[2].trim();
    }
  }

  // Kiểm tra Freesize nếu không có size S-3XL
  const freeMatch = text.match(/free\s*size[^\n]*/i);
  if (freeMatch) {
    extracted.sizes.other = freeMatch[0].trim();
  }

  // 6. Màu sắc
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
      const genericColor = text.match(/(?:^|\n)\s*🌈?\s*(có\s+nhiều\s+màu[^\n]*|màu\s*(?:sắc)?\s*[:\-]\s*[^\n]+)/i);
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
      other: $("sizeOther").value.trim()
    },
    colorText: $("colorText").value.trim().replace(/^🌈\s*/, ""),
    unicodeBold: $("toggleUnicodeBold").checked,
    overrideShipping: $("overrideShipping").value.trim(),
    overrideDelivery: $("overrideDelivery").value.trim(),
    overrideContact: $("overrideContact").value.trim(),
    customHashName: $("customHashName").value.trim(),
    customHashDate: $("customHashDate").value.trim(),
    customHashCode: $("customHashCode").value.trim()
  };
}

function writeFormData(data) {
  if (!data) return;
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
  $("sizeOther").value = sz.other || "";

  $("colorText").value = (data.colorText || "").replace(/^🌈\s*/, "");
  if (typeof data.unicodeBold === "boolean") {
    $("toggleUnicodeBold").checked = data.unicodeBold;
  }

  $("overrideShipping").value = data.overrideShipping || "";
  $("overrideDelivery").value = data.overrideDelivery || "";
  $("overrideContact").value = data.overrideContact || "";
  $("customHashName").value = data.customHashName || "";
  $("customHashDate").value = data.customHashDate || "";
  $("customHashCode").value = data.customHashCode || "";

  renderPreview();
}

function computeHashtags(formData, settings = state.settings) {
  // 1. #tênsảnphẩm
  let hName = formData.customHashName
    ? formData.customHashName.replace(/^#/, "")
    : slugifyVietnamese(formData.productName);

  // 2. #ddmmyyyy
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

  // 3. #mãsảnphẩm
  let hCode = formData.customHashCode
    ? formData.customHashCode.replace(/^#/, "")
    : convertProductCode(formData.productCode, settings.codeMap);

  return {
    name: hName ? "#" + hName : "",
    date: hDate ? "#" + hDate : "",
    code: hCode ? "#" + hCode : ""
  };
}

/**
 * Tạo chuỗi bài đăng hoàn thiện khớp đúng biểu mẫu người dùng
 */
function buildFinalPost(formData, settings = state.settings) {
  const lines = [];

  // Dòng 1: Tên sản phẩm in hoa (và in đậm Unicode nếu bật nút gạt)
  const upperTitle = (formData.productName || "TÊN SẢN PHẨM").toUpperCase();
  lines.push(formData.unicodeBold ? toUnicodeBold(upperTitle) : upperTitle);

  // Dòng 2: Giá
  lines.push(`💰Chỉ: ${formData.price || "..."}`);

  // Dòng 3: Cước ship
  lines.push(formData.overrideShipping || settings.shippingText);

  // Dòng trống ngăn cách đoạn mô tả
  lines.push("");

  // Nội dung bán hàng
  if (formData.salesCopy) {
    lines.push(formData.salesCopy);
  }

  // Bảng Size (chỉ hiển thị các size có giá trị)
  const sizeKeys = ["S", "M", "L", "XL", "2XL", "3XL"];
  for (const key of sizeKeys) {
    const val = formData.sizes && formData.sizes[key];
    if (val) {
      lines.push(`-Sz ${key}: ${val}`);
    }
  }
  if (formData.sizes && formData.sizes.other) {
    lines.push(`-${formData.sizes.other}`);
  }

  // Màu sắc
  if (formData.colorText) {
    const cleanedColor = formData.colorText.replace(/^🌈\s*/, "");
    lines.push(`🌈${cleanedColor}`);
  }

  // Lưu ý cố định
  if (settings.colorNote) lines.push(settings.colorNote);
  if (settings.orderNote) lines.push(settings.orderNote);

  // Dòng trống trước phần chốt order & liên hệ
  lines.push("");

  // Chốt order & hàng về & liên hệ
  lines.push(`⏰ Chốt order đến hết ngày ${formData.closeDate || "..."}`);
  lines.push(formData.overrideDelivery || settings.deliveryText);
  lines.push(formData.overrideContact || settings.contactText);

  // Dòng ngăn cách
  if (settings.dividerText) {
    lines.push(settings.dividerText);
  }

  // 3 Hashtag
  const tags = computeHashtags(formData, settings);
  if (tags.name) lines.push(tags.name);
  if (tags.date) lines.push(tags.date);
  if (tags.code) lines.push(tags.code);

  return lines.join("\n");
}

function renderPreview() {
  const formData = readFormData();

  // Cập nhật huy hiệu mã chữ bên cạnh ô Mã số SP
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

// ==================== AI ACTIONS (VIA GOOGLE APPS SCRIPT) ====================

async function callGasEndpoint(payload) {
  const url = state.gasUrl.trim();
  if (!url) {
    throw new Error("Chưa cấu hình URL Google Apps Script. Vào tab Cài đặt để dán link Web App.");
  }

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "text/plain;charset=utf-8"
    },
    body: JSON.stringify(payload),
    redirect: "follow"
  });

  if (!response.ok) {
    throw new Error(`Lỗi máy chủ HTTP ${response.status}`);
  }

  const text = await response.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch (_) {
    throw new Error("Google Apps Script không trả về JSON hợp lệ. Kiểm tra lại quyền triển khai (Anyone / Bất kỳ ai).");
  }

  if (json.ok === false) {
    throw new Error(json.error || "Máy chủ báo lỗi không xác định.");
  }

  return json;
}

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
      other: (parsed.sizes && parsed.sizes.other) || ""
    },
    colorText: parsed.colorText || current.colorText
  };
  writeFormData(merged);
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
  setAiFeedback("Đã bóc tách nhanh thông tin vào biểu mẫu (chưa gọi AI viết lại đoạn mô tả).", "info");
  showToast("Đã bóc tách nhanh vào biểu mẫu!", "success");
}

async function handleAiAnalyze() {
  if (state.aiBusy) return;
  const rawText = $("rawInput").value.trim();
  if (!rawText) {
    showToast("Vui lòng dán nội dung nguồn hàng vào ô trước.", "warning");
    $("rawInput").focus();
    return;
  }

  // Bước 1: Bóc tách tức thì bằng Regex để điền các trường chuẩn xác
  const regexParsed = parseRawInputRegex(rawText);
  applyParsedToForm(regexParsed, rawText);

  if (!state.gasUrl) {
    setAiFeedback("Đã bóc tách bằng quy tắc. Để AI viết lại bài, hãy dán URL Google Apps Script trong tab Cài đặt.", "error");
    showToast("Chưa kết nối Google Apps Script cho AI.", "warning");
    return;
  }

  const style = $("aiStyleSelect").value;
  setAiLoading(true, "AI đang phân tích & viết lại...");
  setAiFeedback("Đang gửi nội dung tới Gemini AI qua Google Apps Script...", "info");

  try {
    const res = await callGasEndpoint({
      action: "ai_parse",
      rawText,
      regexDraft: regexParsed,
      style
    });

    const aiData = res.data || {};
    // Kết hợp thông minh: ưu tiên dữ liệu chắc chắn của Regex, AI bổ sung phần thiếu & viết lại salesCopy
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
        other: regexParsed.sizes.other || (aiData.sizes && aiData.sizes.other) || ""
      },
      colorText: regexParsed.colorText || aiData.colorText || ""
    };

    // Nếu AI tìm được ngày chốt khi Regex không thấy
    if (!combined.closeDate && aiData.closeDate) {
      const dm = String(aiData.closeDate).match(/(\d{1,2})\s*[\/\-\.]\s*(\d{1,2})(?:\s*[\/\-\.]\s*(\d{2,4}))?/);
      if (dm) {
        const norm = normalizeClosingDate(dm[1], dm[2], dm[3]);
        combined.closeDate = norm.closeDate;
        combined.closeYear = norm.closeYear;
      }
    }

    applyParsedToForm(combined, rawText);
    setAiFeedback(`Hoàn tất! Đã nhận diện thông tin & viết lại bài bán hàng bằng ${res.model || "Gemini AI"}.`, "success");
    showToast("AI đã điền biểu mẫu & viết lại bài!", "success");
  } catch (err) {
    setAiFeedback(`Lỗi gọi AI: ${err.message}`, "error");
    showToast("Không gọi được AI: " + err.message, "error");
  } finally {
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

  if (!state.gasUrl) {
    showToast("Hãy cấu hình URL Google Apps Script trong Cài đặt để dùng AI.", "warning");
    return;
  }

  const style = $("aiStyleSelect").value;
  setAiLoading(true, "Đang viết lại...");

  try {
    const res = await callGasEndpoint({
      action: "ai_rewrite",
      productName: formData.productName,
      description: sourceDesc,
      rawText: formData.rawInput,
      style
    });

    if (res.salesCopy) {
      $("salesCopy").value = res.salesCopy.trim();
      renderPreview();
      showToast("Đã viết lại đoạn mô tả kiểu mới!", "success");
    }
  } catch (err) {
    showToast("Lỗi viết lại AI: " + err.message, "error");
  } finally {
    setAiLoading(false);
  }
}

function setAiLoading(loading, labelText) {
  state.aiBusy = loading;
  $("btnAiAnalyze").disabled = loading;
  $("btnAiRewriteOnly").disabled = loading;
  $("btnAiAnalyzeLabel").textContent = loading ? (labelText || "Đang xử lý...") : "Nhận diện & Viết lại AI";
}

// ==================== COPY, SAVE, HISTORY ====================

async function handleCopyPost() {
  const text = $("postPreview").textContent;
  if (!text.trim()) {
    showToast("Chưa có nội dung để sao chép.", "warning");
    return;
  }

  try {
    await navigator.clipboard.writeText(text);
    onCopySuccess();
  } catch (_) {
    // Fallback cho trình duyệt chặn clipboard API
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    onCopySuccess();
  }
}

function onCopySuccess() {
  const btnLabel = $("btnCopyLabel");
  const prev = btnLabel.textContent;
  btnLabel.textContent = "Đã sao chép!";
  showToast("Đã sao chép bài viết hoàn thiện!", "success");
  setTimeout(() => {
    btnLabel.textContent = prev;
  }, 1600);
}

function handleSaveHistory() {
  const formData = readFormData();
  if (!formData.productName && !formData.salesCopy) {
    showToast("Vui lòng nhập ít nhất Tên sản phẩm hoặc Nội dung bán hàng trước khi lưu.", "warning");
    return;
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
      showToast("Đã cập nhật bài viết trong lịch sử!", "success");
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
    showToast("Đã lưu vào lịch sử!", "success");
  }

  persistPostsLocal();
  renderHistory();

  // Đẩy đồng bộ sớm nếu đã sẵn sàng đồng bộ 2 chiều
  if (state.syncPhase === "ready") {
    runTwoWaySync(false);
  }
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
    sizes: { S: "", M: "", L: "", XL: "", "2XL": "", "3XL": "", other: "" },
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
  $("rawInput").focus();
  showToast("Đã tạo form bài mới.");
}

function updateEditingUI() {
  const pill = $("editingPill");
  const saveLabel = $("btnSaveLabel");
  if (state.editingId) {
    pill.classList.remove("hidden");
    saveLabel.textContent = "Cập nhật bài đã lưu";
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

function renderHistory() {
  const activePosts = getActivePosts();
  $("historyCountBadge").textContent = String(activePosts.length);

  const q = ($("historySearch").value || "").trim().toLowerCase();
  const dateFilter = ($("historyDateFilter").value || "").trim();

  const filtered = activePosts.filter((item) => {
    const d = item.data || {};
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

  // Thống kê nhanh
  const todayStr = new Date().toLocaleDateString("vi-VN");
  const todayCount = activePosts.filter((p) => new Date(p.createdAt || p.updatedAt).toLocaleDateString("vi-VN") === todayStr).length;
  $("historyStats").innerHTML = `
    <span class="stat-chip">Tổng bài đã lưu: <strong>${activePosts.length}</strong></span>
    <span class="stat-chip">Tạo hôm nay: <strong>${todayCount}</strong></span>
    ${q || dateFilter ? `<span class="stat-chip">Kết quả lọc: <strong>${filtered.length}</strong></span>` : ""}
  `;

  const listEl = $("historyList");
  if (!filtered.length) {
    listEl.innerHTML = `
      <div class="empty-state">
        <h3>${activePosts.length ? "Không tìm thấy bài viết phù hợp" : "Chưa có bài viết nào được lưu"}</h3>
        <p>${activePosts.length ? "Thử đổi từ khóa tìm kiếm hoặc xóa bộ lọc ngày chốt." : "Soạn bài ở tab Soạn bài rồi nhấn \"Lưu lịch sử\" để lưu trữ và đồng bộ lên Google Sheet."}</p>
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
    showToast("Đã mở bài viết vào biểu mẫu để chỉnh sửa.");
  } else if (action === "delete") {
    if (!confirm(`Xóa bài "${(item.data && item.data.productName) || "này"}" khỏi lịch sử?`)) {
      return;
    }
    // Xóa mềm (tombstone) để đồng bộ xóa sang các thiết bị khác
    item.deletedAt = Date.now();
    item.updatedAt = Date.now();
    if (state.editingId === item.id) {
      state.editingId = null;
      updateEditingUI();
    }
    persistPostsLocal();
    renderHistory();
    showToast("Đã xóa bài viết khỏi lịch sử.");
    if (state.syncPhase === "ready") {
      runTwoWaySync(false);
    }
  }
}

// ==================== SETTINGS UI ====================

function renderSettingsForm() {
  $("settingGasUrl").value = state.gasUrl || "";
  $("cfgShipping").value = state.settings.shippingText || "";
  $("cfgColorNote").value = state.settings.colorNote || "";
  $("cfgOrderNote").value = state.settings.orderNote || "";
  $("cfgDelivery").value = state.settings.deliveryText || "";
  $("cfgContact").value = state.settings.contactText || "";
  $("cfgDivider").value = state.settings.dividerText || "";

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
}

function handleSaveSettings() {
  const newCodeMap = {};
  document.querySelectorAll(".codemap-input").forEach((inp) => {
    newCodeMap[inp.dataset.digit] = inp.value.trim().toLowerCase();
  });

  state.settings = {
    ...state.settings,
    shippingText: $("cfgShipping").value.trim(),
    colorNote: $("cfgColorNote").value.trim(),
    orderNote: $("cfgOrderNote").value.trim(),
    deliveryText: $("cfgDelivery").value.trim(),
    contactText: $("cfgContact").value.trim(),
    dividerText: $("cfgDivider").value.trim(),
    codeMap: newCodeMap,
    updatedAt: Date.now()
  };

  persistSettingsLocal();
  renderPreview();
  showToast("Đã lưu cấu hình biểu mẫu mặc định!", "success");

  if (state.syncPhase === "ready") {
    runTwoWaySync(false);
  }
}

function handleResetSettings() {
  if (!confirm("Khôi phục toàn bộ cấu hình biểu mẫu và quy ước mã số về mặc định ban đầu?")) return;
  state.settings = {
    ...cloneObj(DEFAULT_SETTINGS),
    updatedAt: Date.now()
  };
  persistSettingsLocal();
  renderSettingsForm();
  renderPreview();
  showToast("Đã khôi phục cấu hình mặc định.");
  if (state.syncPhase === "ready") {
    runTwoWaySync(false);
  }
}

async function handleTestAndConnect() {
  const url = $("settingGasUrl").value.trim();
  const infoBox = $("connectionInfo");

  if (!url) {
    state.gasUrl = "";
    localStorage.removeItem(STORAGE_KEYS.GAS_URL);
    stopSyncTimers();
    state.syncPhase = "idle";
    updateSyncBadge("idle", "Chưa kết nối");
    infoBox.className = "connection-info err";
    infoBox.textContent = "Đã ngắt kết nối Google Apps Script.";
    return;
  }

  infoBox.className = "connection-info ok";
  infoBox.textContent = "Đang kiểm tra kết nối tới Google Apps Script...";

  const prevUrl = state.gasUrl;
  state.gasUrl = url;

  try {
    const ping = await callGasEndpoint({ action: "ping" });
    localStorage.setItem(STORAGE_KEYS.GAS_URL, url);

    const aiStatus = ping.hasGeminiKey
      ? "Đã cấu hình GEMINI_API_KEY (sẵn sàng dùng AI)"
      : "CHƯA có GEMINI_API_KEY trong Script Properties (cần thêm để dùng AI)";

    infoBox.className = "connection-info ok";
    infoBox.innerHTML = `
      <strong>Kết nối thành công!</strong><br/>
      • Bảng tính: <strong>${escapeHtml(ping.sheetName || "Google Sheet")}</strong><br/>
      • Trạng thái AI: ${escapeHtml(aiStatus)}<br/>
      • Đang tiến hành tải dữ liệu từ máy chủ xuống trước, sau đó tự động bật đồng bộ 2 chiều 10 giây/lần.
    `;

    // Nếu đổi URL mới hoặc chưa khởi tạo -> luôn kéo từ server xuống trước!
    if (prevUrl !== url) {
      localStorage.removeItem(getInitKey(url));
    }
    startSyncLifecycle(true);
  } catch (err) {
    state.gasUrl = prevUrl;
    infoBox.className = "connection-info err";
    infoBox.textContent = "Kết nối thất bại: " + err.message;
    showToast("Không thể kết nối Google Apps Script.", "error");
  }
}

// ==================== LOCAL STORAGE HELPERS ====================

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
  const savedUrl = localStorage.getItem(STORAGE_KEYS.GAS_URL);
  state.gasUrl = (savedUrl || DEFAULT_GAS_URL || "").trim();

  try {
    const rawSettings = localStorage.getItem(STORAGE_KEYS.SETTINGS);
    if (rawSettings) {
      const parsed = JSON.parse(rawSettings);
      state.settings = {
        ...cloneObj(DEFAULT_SETTINGS),
        ...parsed,
        codeMap: { ...DEFAULT_CODE_MAP, ...(parsed.codeMap || {}) }
      };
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

// ==================== TWO-WAY CLOUD SYNC ENGINE ====================

function getInitKey(url) {
  return STORAGE_KEYS.INIT_PREFIX + hashString(url || "");
}

function updateSyncBadge(status, text) {
  const pill = $("syncStatusPill");
  const label = $("syncStatusText");
  if (!pill || !label) return;
  pill.className = "sync-pill status-" + status;
  label.textContent = text;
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

/**
 * Hợp nhất danh sách bài viết theo Last-Write-Wins (so sánh updatedAt)
 */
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

/**
 * Áp dụng dữ liệu trả về từ máy chủ
 */
function applyServerSnapshot(res, isInitialPull = false) {
  if (Array.isArray(res.posts)) {
    state.posts = isInitialPull
      ? mergePostsLists(state.posts, res.posts, true)
      : mergePostsLists(state.posts, res.posts, true);
    persistPostsLocal();
    renderHistory();
  }

  if (res.settings && typeof res.settings === "object") {
    const remoteUpdated = Number(res.settings.updatedAt || 0);
    const localUpdated = Number(state.settings.updatedAt || 0);
    if (isInitialPull || remoteUpdated > localUpdated) {
      state.settings = {
        ...cloneObj(DEFAULT_SETTINGS),
        ...res.settings,
        codeMap: { ...DEFAULT_CODE_MAP, ...(res.settings.codeMap || {}) }
      };
      persistSettingsLocal();
      renderSettingsForm();
      renderPreview();
    }
  }
}

/**
 * Bước 1 (Bắt buộc cho thiết bị mới): Đồng bộ từ máy chủ xuống trước
 */
async function performInitialPull(force = false) {
  if (!state.gasUrl || state.isSyncing) return;
  state.isSyncing = true;
  state.syncPhase = "initial_pull";
  $("btnManualSync").classList.add("spinning");
  updateSyncBadge("syncing", "Đang tải từ máy chủ...");

  try {
    const res = await callGasEndpoint({ action: "pull" });

    // Với thiết bị mới (hoặc force pull): dữ liệu máy chủ là nguồn chuẩn ban đầu
    if (force && Array.isArray(res.posts)) {
      state.posts = res.posts;
      persistPostsLocal();
      renderHistory();
      if (res.settings && Object.keys(res.settings).length > 0) {
        state.settings = {
          ...cloneObj(DEFAULT_SETTINGS),
          ...res.settings,
          codeMap: { ...DEFAULT_CODE_MAP, ...(res.settings.codeMap || {}) }
        };
        persistSettingsLocal();
        renderSettingsForm();
        renderPreview();
      }
    } else {
      applyServerSnapshot(res, true);
    }

    localStorage.setItem(getInitKey(state.gasUrl), String(Date.now()));
    state.syncPhase = "ready";
    state.lastSyncAt = new Date();
    const hhmmss = state.lastSyncAt.toLocaleTimeString("vi-VN", { hour12: false });
    updateSyncBadge("synced", `Đã đồng bộ • ${hhmmss}`);

    // Chỉ mở vòng lặp đồng bộ hai chiều 10 giây/lần SAU KHI đã tải xong từ máy chủ
    startTwoWayInterval();
  } catch (err) {
    updateSyncBadge("error", "Chờ tải máy chủ...");
    // Tự thử lại sau 5 giây, tuyệt đối không bật đẩy 2 chiều khi chưa tải xong
    state.retryTimer = setTimeout(() => performInitialPull(force), INITIAL_PULL_RETRY_MS);
  } finally {
    state.isSyncing = false;
    $("btnManualSync").classList.remove("spinning");
  }
}

/**
 * Bước 2: Đồng bộ hai chiều liên tục 10 giây/lần
 */
async function runTwoWaySync(isManual = false) {
  if (!state.gasUrl || state.isSyncing) return;
  if (state.syncPhase !== "ready") {
    return performInitialPull(false);
  }
  // Tiết kiệm lượt chạy GAS khi tab trình duyệt đang ẩn (trừ khi người dùng bấm thủ công)
  if (!isManual && document.hidden) return;

  state.isSyncing = true;
  $("btnManualSync").classList.add("spinning");
  if (isManual) {
    updateSyncBadge("syncing", "Đang đồng bộ...");
  }

  try {
    const res = await callGasEndpoint({
      action: "sync",
      posts: state.posts,
      settings: state.settings
    });

    applyServerSnapshot(res, false);
    state.lastSyncAt = new Date();
    const hhmmss = state.lastSyncAt.toLocaleTimeString("vi-VN", { hour12: false });
    updateSyncBadge("synced", `Đã đồng bộ • ${hhmmss}`);
    if (isManual) showToast("Đã đồng bộ hai chiều thành công!", "success");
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
    runTwoWaySync(false);
  }, SYNC_INTERVAL_MS);
}

function startSyncLifecycle(forceInitialPull = false) {
  stopSyncTimers();
  if (!state.gasUrl) {
    state.syncPhase = "idle";
    updateSyncBadge("idle", "Chưa kết nối GAS");
    return;
  }

  const alreadyInitialized = !!localStorage.getItem(getInitKey(state.gasUrl));
  if (forceInitialPull || !alreadyInitialized) {
    // Thiết bị mới: tải từ máy chủ xuống trước, sau đó mới mở đồng bộ 2 chiều
    performInitialPull(forceInitialPull);
  } else {
    state.syncPhase = "ready";
    runTwoWaySync(false);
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
  a.download = `sao-luu-bai-ban-hang-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast("Đã tải file sao lưu JSON!", "success");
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
        state.settings = {
          ...cloneObj(DEFAULT_SETTINGS),
          ...parsed.settings,
          codeMap: { ...DEFAULT_CODE_MAP, ...(parsed.settings.codeMap || {}) },
          updatedAt: Date.now()
        };
        persistSettingsLocal();
        renderSettingsForm();
        renderPreview();
      }
      showToast("Đã nhập dữ liệu sao lưu thành công!", "success");
      if (state.syncPhase === "ready") runTwoWaySync(false);
    } catch (_) {
      showToast("File JSON không hợp lệ.", "error");
    } finally {
      e.target.value = "";
    }
  };
  reader.readAsText(file);
}

// ==================== VIEW NAVIGATION ====================

function switchView(viewName) {
  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === viewName);
  });
  $("viewEditor").classList.toggle("active", viewName === "editor");
  $("viewHistory").classList.toggle("active", viewName === "history");
  $("viewSettings").classList.toggle("active", viewName === "settings");

  if (viewName === "history") renderHistory();
  if (viewName === "settings") renderSettingsForm();
}

// ==================== EVENT BINDINGS & INIT ====================

function bindEvents() {
  // Navigation
  $("navEditor").addEventListener("click", () => switchView("editor"));
  $("navHistory").addEventListener("click", () => switchView("history"));
  $("navSettings").addEventListener("click", () => switchView("settings"));

  // Sync manual button
  $("btnManualSync").addEventListener("click", () => {
    if (!state.gasUrl) {
      switchView("settings");
      showToast("Hãy dán URL Google Apps Script trước khi đồng bộ.", "warning");
      return;
    }
    runTwoWaySync(true);
  });

  // Sync ngay khi người dùng quay lại tab trình duyệt
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && state.syncPhase === "ready") {
      runTwoWaySync(false);
    }
  });

  // Raw input actions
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

  // Live form updates -> preview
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

  // Auto-pad & infer year when user finishes typing closeDate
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

  // Quick color pills
  document.querySelectorAll(".quick-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      $("colorText").value = pill.dataset.color || "";
      renderPreview();
    });
  });

  // Clear sizes button
  $("btnClearSizes").addEventListener("click", () => {
    ["sizeS", "sizeM", "sizeL", "sizeXL", "size2XL", "size3XL", "sizeOther"].forEach((id) => {
      $(id).value = "";
    });
    renderPreview();
  });

  // Preview actions
  $("btnCopyPost").addEventListener("click", handleCopyPost);
  $("btnSaveHistory").addEventListener("click", handleSaveHistory);
  $("btnNewPost").addEventListener("click", handleNewPost);
  $("btnCancelEdit").addEventListener("click", handleNewPost);

  // History actions
  $("historySearch").addEventListener("input", renderHistory);
  $("historyDateFilter").addEventListener("input", renderHistory);
  $("historyList").addEventListener("click", handleHistoryAction);

  // Settings actions
  $("btnSaveSettings").addEventListener("click", handleSaveSettings);
  $("btnResetSettings").addEventListener("click", handleResetSettings);
  $("btnTestAndConnect").addEventListener("click", handleTestAndConnect);
  $("btnForcePull").addEventListener("click", () => {
    if (!state.gasUrl) {
      showToast("Chưa có URL Google Apps Script.", "warning");
      return;
    }
    if (confirm("Tải lại toàn bộ bài viết và cài đặt từ Google Sheet về máy này?")) {
      performInitialPull(true);
    }
  });
  $("btnExportJson").addEventListener("click", handleExportJson);
  $("inputImportJson").addEventListener("change", handleImportJson);
}

function initApp() {
  loadLocalData();
  bindEvents();
  renderSettingsForm();

  // Khôi phục bản nháp đang viết dở
  const draft = loadDraftLocal();
  if (draft) {
    writeFormData(draft);
  } else {
    $("closeYear").value = String(new Date().getFullYear());
    $("toggleUnicodeBold").checked = !!state.settings.unicodeBoldDefault;
    renderPreview();
  }

  renderHistory();
  startSyncLifecycle(false);
}

document.addEventListener("DOMContentLoaded", initApp);
