const axios = require("axios");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { DATA_DIR } = require("../config");
const { logBotError } = require("./errorLogger");
const {
  ISO_COUNTRY_META,
  isoToFlag: sharedIsoToFlag,
  parseLooseNumber,
  resolveCountryIso,
} = require("../constants/isoCountries");

const CACHE_FILE = path.join(DATA_DIR, "tgstorex-cache.json");
const DEFAULT_TIMEOUT_MS = 20000;
const CATALOG_TTL_MS = 5 * 60 * 1000;

let memCatalog = { ts: 0, items: [] };
let memCountriesByType = {
  number: { ts: 0, list: [] },
  sessions: { ts: 0, list: [] },
};
let memTopupServices = { ts: 0, items: [] };
let memTelegramPrices = { ts: 0, data: null };
let memSubscriptions = { ts: 0, items: [] };
let lastSafeError = "";
let lastDiagnostic = {
  configured: false,
  status: "idle",
  workingBase: "",
  workingEndpoint: "",
  authMode: "",
  httpStatus: 0,
  walletBalance: null,
  countriesCount: 0,
  servicesCount: 0,
  topupServicesCount: 0,
  subscriptionsCount: 0,
  starsReady: false,
  lastError: "",
  attempts: [],
  checkedAt: null,
};

// ISO-2 Arabic country names for tgstorex GET /api/v1/prices?type=number
const ISO_COUNTRY_AR = {
  US: "أمريكا",
  SA: "السعودية",
  YE: "اليمن",
  EG: "مصر",
  IQ: "العراق",
  AE: "الإمارات",
  KW: "الكويت",
  OM: "عمان",
  QA: "قطر",
  BH: "البحرين",
  JO: "الأردن",
  LB: "لبنان",
  SY: "سوريا",
  PS: "فلسطين",
  MA: "المغرب",
  DZ: "الجزائر",
  TN: "تونس",
  LY: "ليبيا",
  SD: "السودان",
  RU: "روسيا",
  DE: "ألمانيا",
  FR: "فرنسا",
  GB: "بريطانيا",
  IT: "إيطاليا",
  ES: "إسبانيا",
  NL: "هولندا",
  SE: "السويد",
  PL: "بولندا",
  PT: "البرتغال",
  LV: "لاتفيا",
  TR: "تركيا",
  UA: "أوكرانيا",
  KZ: "كازاخستان",
  KG: "قيرغيزستان",
  TJ: "طاجيكستان",
  UZ: "أوزبكستان",
  AZ: "أذربيجان",
  BY: "بيلاروسيا",
  IN: "الهند",
  PK: "باكستان",
  ID: "إندونيسيا",
  MY: "ماليزيا",
  PH: "الفلبين",
  VN: "فيتنام",
  TH: "تايلاند",
  BD: "بنغلاديش",
  CN: "الصين",
  JP: "اليابان",
  KR: "كوريا الجنوبية",
  CA: "كندا",
  MX: "المكسيك",
  BR: "البرازيل",
  CO: "كولومبيا",
  AR: "الأرجنتين",
  VE: "فنزويلا",
  CL: "تشيلي",
  PE: "بيرو",
  HK: "هونغ كونغ",
  NG: "نيجيريا",
  KE: "كينيا",
  ZA: "جنوب أفريقيا",
  RO: "رومانيا",
  BE: "بلجيكا",
  AT: "النمسا",
  HR: "كرواتيا",
  CZ: "التشيك",
  HU: "المجر",
  BG: "بلغاريا",
  EE: "إستونيا",
  LT: "ليتوانيا",
  AU: "أستراليا",
  SG: "سنغافورة",
};

function isoToFlag(isoCode) {
  return sharedIsoToFlag(isoCode);
}

function getBaseConfig(provObj = null) {
  // Note: https://tgstorex.com/api is the HTML docs page; the REST API root is https://tgstorex.com/api/v1
  const rawBase = String(
    provObj?.baseUrl || provObj?.v1Url || process.env.TGSTOREX_API_V1_URL || "https://tgstorex.com/api/v1"
  )
    .trim()
    .replace(/\/+$/, "");
  const v1Url = /\/api\/v1$/i.test(rawBase)
    ? rawBase
    : (/\/api$/i.test(rawBase) ? `${rawBase}/v1` : rawBase);
  const apiUrl = String(provObj?.apiUrl || process.env.TGSTOREX_API_URL || "https://tgstorex.com/api")
    .trim()
    .replace(/\/+$/, "");
  const apiKey = String(provObj?.apiKey || process.env.TGSTOREX_API_KEY || "").trim();
  const currency = String(provObj?.currency || process.env.TGSTOREX_CURRENCY || "USD").trim().toUpperCase();
  const authMode = String(provObj?.authMode || process.env.TGSTOREX_AUTH_MODE || "bearer").trim().toLowerCase();
  const marginPercent = Math.max(
    0,
    Number(provObj?.profitMarginPercent ?? process.env.TGSTOREX_PROFIT_MARGIN_PERCENT ?? 25)
  );
  const envPath = (name) => String(process.env[name] || "").trim();
  const paths = {
    balance: envPath("TGSTOREX_BALANCE_PATH") || "/orders",
    services: envPath("TGSTOREX_SERVICES_PATH") || "/topups/services",
    countries: envPath("TGSTOREX_COUNTRIES_PATH") || "/prices",
    telegramPrices: envPath("TGSTOREX_TELEGRAM_PRICES_PATH") || "/telegram/prices",
    subscriptions: envPath("TGSTOREX_SUBSCRIPTIONS_PATH") || "/subscriptions",
    numberPurchase: envPath("TGSTOREX_NUMBER_ORDER_PATH") || "/orders/number/purchase",
    starsPurchase: envPath("TGSTOREX_STARS_ORDER_PATH") || "/orders/telegram/stars/purchase",
    premiumPurchase: envPath("TGSTOREX_PREMIUM_ORDER_PATH") || "/orders/telegram/premium/purchase",
    topupPurchase: envPath("TGSTOREX_TOPUP_ORDER_PATH") || "/orders/topups/purchase",
    subscriptionPurchase: envPath("TGSTOREX_SUBSCRIPTION_ORDER_PATH") || "/orders/subscriptions/purchase",
    orders: envPath("TGSTOREX_ORDER_PATH") || "/orders",
    status: envPath("TGSTOREX_STATUS_PATH") || "/orders",
  };
  return { apiUrl, v1Url, apiKey, currency, authMode, marginPercent, paths };
}

function getLastDiagnostic() {
  return { ...lastDiagnostic };
}

function updateDiagnostic(patch = {}) {
  lastDiagnostic = {
    ...lastDiagnostic,
    ...patch,
    checkedAt: new Date().toISOString(),
  };
}

function isTgstorexConfigured(provObj = null) {
  const cfg = getBaseConfig(provObj);
  return Boolean(cfg.apiKey && cfg.v1Url);
}

function isTgstorexProvider(provObj) {
  if (!provObj || typeof provObj !== "object") return false;
  const key = String(provObj.key || "").toLowerCase();
  const type = String(provObj.type || provObj.driver || "").toLowerCase();
  const url = `${provObj.baseUrl || ""} ${provObj.apiUrl || ""}`.toLowerCase();
  return key.includes("tgstorex") || type === "tgstorex" || url.includes("tgstorex.com");
}

function sanitizeTgstorexPublicError(raw, fallback = "تعذر تنفيذ الطلب حالياً، يرجى المحاولة لاحقاً.") {
  const txt = String(raw || "").trim();
  if (!txt) return fallback;
  let scrubbed = txt;
  const activeKey = String(process.env.TGSTOREX_API_KEY || "").trim();
  if (activeKey && activeKey.length >= 4) {
    scrubbed = scrubbed.split(activeKey).join("");
  }
  const cleaned = scrubbed
    .replace(/https?:\/\/[^\s"'<>]+/gi, "")
    .replace(/\b[a-z0-9.-]*tgstorex[a-z0-9.-]*\b/gi, "")
    .replace(/\b(tg\s*store\s*x|tgstorex|smmtigers)\b/gi, "")
    .replace(/(bearer\s+|api[_-]?key[\s:=]+|key[\s:=]+)[a-z0-9._-]+/gi, "")
    .replace(/[a-z0-9_-]{24,}/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (!cleaned || cleaned.length < 3 || /(enotfound|econnrefused|etimedout|socket|axios|status code|html_response)/i.test(cleaned)) {
    return fallback;
  }
  return cleaned.slice(0, 180);
}

function getLastTgstorexError() {
  return lastSafeError;
}

function buildAuthHeaders(cfg, extra = {}, authModeOverride = "") {
  const mode = String(authModeOverride || cfg.authMode || "bearer").toLowerCase();
  const headers = {
    Accept: "application/json",
    "Content-Type": "application/json",
    "User-Agent": "TopSIM-Bot/2.0",
    ...extra,
  };
  if (cfg.apiKey) {
    if (mode === "x-api-key") {
      headers["X-API-Key"] = cfg.apiKey;
    } else if (mode === "both") {
      headers.Authorization = `Bearer ${cfg.apiKey}`;
      headers["X-API-Key"] = cfg.apiKey;
    } else if (mode !== "param") {
      headers.Authorization = `Bearer ${cfg.apiKey}`;
    }
  }
  return headers;
}

function makeIdempotencyKey(prefix = "ts") {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
}

function joinUrl(base, subPath) {
  const b = String(base || "").replace(/\/+$/, "");
  const p = String(subPath || "").startsWith("/") ? subPath : `/${subPath}`;
  return `${b}${p}`;
}

async function tgstorexRequest(
  method,
  subPath,
  { params = null, data = null, provObj = null, idempotencyKey = "", baseOverride = "", authModeOverride = "", timeout = DEFAULT_TIMEOUT_MS } = {}
) {
  const cfg = getBaseConfig(provObj);
  if (!cfg.apiKey) {
    lastSafeError = "مفتاح API غير مضبوط (أضف TGSTOREX_API_KEY في الإعدادات).";
    updateDiagnostic({ configured: false, status: "missing_key", lastError: lastSafeError });
    return { ok: false, code: "MISSING_CONFIG", message: lastSafeError };
  }

  const effectiveAuth = String(authModeOverride || cfg.authMode || "bearer").toLowerCase();
  const base = baseOverride || cfg.v1Url;
  const url = joinUrl(base, subPath);
  const extraHeaders = {};
  if (idempotencyKey) {
    extraHeaders["Idempotency-Key"] = String(idempotencyKey);
  }

  const reqParams = { ...(params || {}) };
  let reqData = data ? { ...data } : undefined;
  if (effectiveAuth === "param") {
    if (method.toUpperCase() === "GET") {
      reqParams.api_key = cfg.apiKey;
    } else {
      reqData = { ...(reqData || {}), api_key: cfg.apiKey };
    }
  }

  try {
    const res = await axios({
      method,
      url,
      headers: buildAuthHeaders(cfg, extraHeaders, effectiveAuth),
      params: Object.keys(reqParams).length ? reqParams : undefined,
      data: reqData,
      timeout,
      validateStatus: () => true,
    });

    const body = res?.data;
    const okStatus = res.status >= 200 && res.status < 300;
    const isHtml = typeof body === "string" && /<!doctype|<html/i.test(body);
    const hasExplicitFail =
      body &&
      typeof body === "object" &&
      (body.ok === false || body.success === false || body.status === "error" || (body.error && !body.order && !body.order_id && !body.id && !body.data));

    if (okStatus && !isHtml && !hasExplicitFail) {
      lastSafeError = "";
      const wb = extractWalletBalance(body);
      updateDiagnostic({
        configured: true,
        status: "ok",
        workingBase: base,
        workingEndpoint: subPath,
        authMode: effectiveAuth,
        httpStatus: res.status,
        ...(wb !== null ? { walletBalance: wb } : {}),
        lastError: "",
      });
      return { ok: true, status: res.status, data: body, base, path: subPath, authMode: effectiveAuth };
    }

    const rawErr = isHtml
      ? `html_response_${res.status}`
      : (body && typeof body === "object" ? (body.message || body.error || body.detail || firstValidationError(body.errors)) : "") || `http_${res.status}`;
    const safeMsg = sanitizeTgstorexPublicError(rawErr, `خطأ من الخادم (HTTP ${res.status})`);
    lastSafeError = safeMsg;

    let code = "PROVIDER_ERROR";
    if (isHtml || res.status === 404) code = "NOT_FOUND";
    else if (res.status === 401 || res.status === 403) code = "UNAUTHORIZED";
    else if (res.status === 422) code = "VALIDATION_ERROR";
    else if (res.status === 429) code = "RATE_LIMITED";
    else if (/balance|funds|credit|insufficient|رصيد/i.test(String(rawErr))) code = "INSUFFICIENT_BALANCE";
    else if (/stock|empty|unavailable|not found|نفد|غير متوفر/i.test(String(rawErr))) code = "OUT_OF_STOCK";
    else if (/price|changed/i.test(String(rawErr))) code = "PRICE_CHANGED";

    logBotError("tgstorex.http", new Error(`HTTP ${res.status} (${code}): ${String(rawErr).slice(0, 120)}`), {
      method,
      path: subPath,
      authMode: effectiveAuth,
    });
    updateDiagnostic({
      configured: true,
      status: code.toLowerCase(),
      workingBase: base,
      workingEndpoint: subPath,
      httpStatus: res.status,
      authMode: effectiveAuth,
      lastError: `HTTP ${res.status} @ ${subPath}: ${String(rawErr).slice(0, 120)}`,
    });
    return { ok: false, status: res.status, code, rawMessage: String(rawErr || ""), message: safeMsg };
  } catch (err) {
    const isTimeout = err?.code === "ECONNABORTED" || /timeout/i.test(String(err?.message || ""));
    logBotError("tgstorex.request", err, { method, path: subPath, authMode: effectiveAuth });
    lastSafeError = isTimeout
      ? "انتهت مهلة الاتصال بالخادم، يرجى المحاولة بعد قليل."
      : "تعذر الاتصال بالخادم حالياً، يرجى المحاولة لاحقاً.";
    updateDiagnostic({
      configured: true,
      status: isTimeout ? "timeout" : "network_error",
      authMode: effectiveAuth,
      lastError: isTimeout ? "timeout" : "network_error",
    });
    return { ok: false, code: isTimeout ? "TIMEOUT" : "NETWORK_ERROR", message: lastSafeError };
  }
}

function firstValidationError(errors) {
  if (!errors || typeof errors !== "object") return "";
  for (const val of Object.values(errors)) {
    if (Array.isArray(val) && val.length) return String(val[0]);
    if (typeof val === "string" && val) return val;
  }
  return "";
}

function extractWalletBalance(body) {
  if (!body || typeof body !== "object") return null;
  const candidates = [
    body.wallet_balance,
    body.meta?.wallet_balance,
    body.data?.wallet_balance,
    body.data?.balance,
    body.balance,
    body.credit,
  ];
  for (const c of candidates) {
    if (c !== undefined && c !== null && c !== "") {
      const n = Number(c);
      if (Number.isFinite(n)) return n;
    }
  }
  return null;
}

function detectServiceCategory(item = {}) {
  const hay = `${item.category || ""} ${item.type || ""} ${item.service_type || ""} ${item.group || ""} ${item.name || ""} ${item.name_ar || ""} ${item.title || ""}`.toLowerCase();
  if (/(star|نجوم|xtr)/i.test(hay)) return "stars";
  if (/(premium|بريميوم|tg.?prem)/i.test(hay)) return "premium";
  if (/(ready|number|رقم|أرقام|telegram.?num|otp|sms|session)/i.test(hay)) return "tg_ready";
  if (/(subscription|اشتراك|software|gemini|chatgpt|canva)/i.test(hay)) return "subscriptions";
  return "game_topup";
}

function loadDiskCache() {
  try {
    if (!fs.existsSync(CACHE_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(CACHE_FILE, "utf8"));
    return Array.isArray(parsed?.items) ? parsed.items : [];
  } catch (_) {
    return [];
  }
}

function saveDiskCache(items) {
  try {
    fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
    fs.writeFileSync(CACHE_FILE, JSON.stringify({ updatedAt: new Date().toISOString(), items }, null, 2), "utf8");
  } catch (_) {}
}

/**
 * Check Wallet Balance via documented v1 endpoints (every authorized endpoint returns wallet_balance)
 */
async function checkBalance(provObj = null) {
  const cfg = getBaseConfig(provObj);
  if (!cfg.apiKey) {
    return { ok: false, success: false, code: "MISSING_CONFIG", message: "مفتاح API غير مضبوط (TGSTOREX_API_KEY)." };
  }

  const probes = [
    { path: cfg.paths.orders, params: { per_page: 1 } },
    { path: cfg.paths.telegramPrices, params: null },
    { path: cfg.paths.services, params: { category: "games" } },
    { path: cfg.paths.subscriptions, params: null },
  ];
  const seen = new Set();
  let lastErr = null;
  const attempts = [];

  for (const probe of probes) {
    const key = `${probe.path}:${JSON.stringify(probe.params || {})}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const res = await tgstorexRequest("GET", probe.path, {
      params: probe.params,
      provObj,
      timeout: 12000,
    });
    attempts.push({ path: `${cfg.v1Url}${probe.path}`, status: res.status || 0, code: res.code || "OK" });

    if (res.ok) {
      const bal = extractWalletBalance(res.data);
      const curr = String(res.data?.data?.currency || res.data?.currency || cfg.currency || "USD").toUpperCase();
      updateDiagnostic({ walletBalance: bal !== null ? bal : 0, attempts: attempts.slice(-10) });
      return {
        ok: true,
        success: true,
        balance: bal !== null ? bal : 0,
        currency: curr,
        endpoint: probe.path,
      };
    }

    lastErr = res;
    if (res.code === "UNAUTHORIZED") {
      // Wrong key fails immediately on all endpoints
      break;
    }
  }

  updateDiagnostic({ attempts: attempts.slice(-10) });
  return {
    ok: false,
    success: false,
    code: lastErr?.code || "PROVIDER_ERROR",
    error: lastErr?.code || "PROVIDER_ERROR",
    message: lastErr?.message || "تعذر الاتصال بالمزود.",
  };
}

/**
 * Fetch available countries & live prices for Ready Telegram Numbers (or Sessions)
 * Official route: GET /api/v1/prices?type=number
 */
async function getReadyCountries(serviceCode = "tg", provObj = null, { forceRefresh = false, orderType = "number" } = {}) {
  if (serviceCode !== "tg") {
    return { ok: false, countries: [], code: "UNSUPPORTED_SERVICE" };
  }
  const cfg = getBaseConfig(provObj);
  if (!cfg.apiKey) {
    lastSafeError = "مفتاح API غير مضبوط (TGSTOREX_API_KEY).";
    updateDiagnostic({ configured: false, status: "missing_key", countriesCount: 0, lastError: lastSafeError });
    return { ok: false, countries: [], code: "MISSING_CONFIG", message: lastSafeError };
  }
  const normalizedType = orderType === "sessions" ? "sessions" : "number";
  const cacheBucket = memCountriesByType[normalizedType];
  if (!forceRefresh && cacheBucket.list.length > 0 && Date.now() - cacheBucket.ts < 60 * 1000) {
    return { ok: true, countries: cacheBucket.list };
  }

  const res = await tgstorexRequest("GET", cfg.paths.countries, {
    params: { type: normalizedType },
    provObj,
    timeout: 14000,
  });

  if (!res.ok) {
    if (normalizedType === "number") updateDiagnostic({ countriesCount: 0 });
    return { ok: false, countries: [], code: res.code || "PROVIDER_ERROR", message: res.message };
  }

  const rawArr = Array.isArray(res.data?.data) ? res.data.data : (Array.isArray(res.data) ? res.data : []);
  const list = rawArr
    .map((c) => {
      if (c?.is_active === false) return null;
      const enName = String(c?.name || c?.country_name || "").trim();
      const rawDial = String(c?.dial_code || c?.phone_code || "").replace(/[^0-9]/g, "");
      const iso = resolveCountryIso({
        code: c?.country_code || c?.code || c?.iso || "",
        codeNum: rawDial,
        name: enName,
      });
      const priceUsd = parseLooseNumber(c?.price_usd ?? c?.price ?? c?.cost ?? 0, 0);
      const rawAvail = c?.quantity ?? c?.available ?? c?.stock ?? c?.count;
      const available = rawAvail !== undefined ? Math.floor(parseLooseNumber(rawAvail, 0)) : 0;
      if (!iso || !(priceUsd > 0) || !(available > 0)) return null;
      const sharedMeta = ISO_COUNTRY_META[iso] || {};
      const finalEn = enName || sharedMeta.en || iso;
      const arName = String(c?.name_ar || sharedMeta.ar || ISO_COUNTRY_AR[iso] || finalEn).trim();
      return {
        id: iso, // purchase API requires ISO 2-letter `country` e.g. "US"
        uuid: String(c?.id || "").trim(),
        iso,
        dialCode: rawDial || sharedMeta.dial || "",
        name: sanitizeTgstorexPublicError(arName, iso),
        nameEn: sanitizeTgstorexPublicError(finalEn, iso),
        flag: String(c?.flag || isoToFlag(iso)).trim(),
        priceUsd,
        available: Number.isFinite(available) ? available : 0,
        orderType: normalizedType,
      };
    })
    .filter(Boolean);

  if (normalizedType === "number") updateDiagnostic({ countriesCount: list.length });
  if (list.length > 0) {
    memCountriesByType[normalizedType] = { ts: Date.now(), list };
    return { ok: true, countries: list };
  }

  lastSafeError = normalizedType === "sessions"
    ? "لا توجد جلسات تيليجرام متوفرة في المخزون حالياً."
    : "تم الاتصال بنجاح ولكن لا توجد أرقام تيليجرام متوفرة في المخزون حالياً.";
  return { ok: false, countries: [], code: "EMPTY_LIST", message: lastSafeError };
}

/**
 * Fetch live Telegram Stars & Premium prices
 * Official route: GET /api/v1/telegram/prices
 */
async function getTelegramPrices({ forceRefresh = false, provObj = null } = {}) {
  const cfg = getBaseConfig(provObj);
  if (!cfg.apiKey) {
    return { ok: false, code: "MISSING_CONFIG", message: "مفتاح API غير مضبوط." };
  }
  if (!forceRefresh && memTelegramPrices.data && Date.now() - memTelegramPrices.ts < CATALOG_TTL_MS) {
    return { ok: true, ...memTelegramPrices.data };
  }
  const res = await tgstorexRequest("GET", cfg.paths.telegramPrices, { provObj, timeout: 12000 });
  if (!res.ok) {
    return { ok: false, code: res.code, message: res.message };
  }
  const d = res.data?.data || res.data || {};
  const stars = d.stars || {};
  const options = Array.isArray(stars.options) ? stars.options : [];
  let unitUsd = 0;
  if (options.length > 0) {
    const firstValid = options.find((o) => Number(o.quantity) > 0 && Number(o.sale_price) > 0);
    if (firstValid) {
      unitUsd = Number((Number(firstValid.sale_price) / Number(firstValid.quantity)).toFixed(6));
    }
  }
  const parsed = {
    stars: {
      minimum: Math.max(1, Number(stars.minimum || 50)),
      maximum: Math.max(50, Number(stars.maximum || 1000000)),
      options: options.map((o) => ({
        quantity: Number(o.quantity || 0),
        salePriceUsd: Number(o.sale_price || 0),
      })),
      unitUsd,
    },
    premium: {
      3: Number(d.premium?.["3"] ?? d.premium?.[3] ?? 0),
      6: Number(d.premium?.["6"] ?? d.premium?.[6] ?? 0),
      12: Number(d.premium?.["12"] ?? d.premium?.[12] ?? 0),
    },
    currency: String(d.currency || cfg.currency || "USD").toUpperCase(),
  };
  memTelegramPrices = { ts: Date.now(), data: parsed };
  updateDiagnostic({ starsReady: Boolean(parsed.stars.options.length || parsed.premium["3"]) });
  return { ok: true, ...parsed };
}

function getCachedTelegramPrices() {
  if (memTelegramPrices.data && Date.now() - memTelegramPrices.ts < CATALOG_TTL_MS * 6) {
    return memTelegramPrices.data;
  }
  return null;
}

/**
 * Fetch Game / App / Cards Top-up Services
 * Official route: GET /api/v1/topups/services (?category=games|apps|cards)
 */
async function fetchTopupServices({ category = "", forceRefresh = false, provObj = null } = {}) {
  const cfg = getBaseConfig(provObj);
  if (!cfg.apiKey) {
    return { ok: false, services: [], code: "MISSING_CONFIG", message: "مفتاح API غير مضبوط." };
  }
  if (!forceRefresh && !category && memTopupServices.items.length > 0 && Date.now() - memTopupServices.ts < CATALOG_TTL_MS) {
    return { ok: true, services: memTopupServices.items };
  }

  const params = category ? { category: String(category).trim() } : null;
  const res = await tgstorexRequest("GET", cfg.paths.services, { params, provObj, timeout: 16000 });
  if (!res.ok) {
    return { ok: false, services: [], code: res.code, message: res.message };
  }

  const rawList = Array.isArray(res.data?.data) ? res.data.data : [];
  const normalized = rawList.map((svc) => {
    const rawImg = String(svc.image_url || svc.image || svc.icon || svc.logo || svc.thumbnail || svc.banner || "").trim();
    let imageUrl = "";
    if (rawImg) {
      if (/^https:\/\//i.test(rawImg)) imageUrl = rawImg;
      else if (/^http:\/\//i.test(rawImg)) imageUrl = rawImg.replace(/^http:\/\//i, "https://");
      else if (/^\/\//.test(rawImg)) imageUrl = `https:${rawImg}`;
      else if (rawImg.startsWith("/")) imageUrl = `https://tgstorex.com${rawImg}`;
    }
    return {
      id: String(svc.id),
      category: String(svc.category || "games").toLowerCase(),
      code: String(svc.code || "").trim(),
      slug: String(svc.slug || "").trim(),
      name: sanitizeTgstorexPublicError(svc.name || svc.code || `Service ${svc.id}`, `Service ${svc.id}`),
      name_ar: sanitizeTgstorexPublicError(svc.name_ar || svc.name || svc.code, `خدمة ${svc.id}`),
      imageUrl,
      packages: Array.isArray(svc.packages)
        ? svc.packages.map((p) => ({
            id: Number(p.id),
            name: sanitizeTgstorexPublicError(p.name || "", `Package ${p.id}`),
            name_ar: sanitizeTgstorexPublicError(p.name_ar || p.name || "", `باقة ${p.id}`),
            priceUsd: Number(p.price || 0),
            originalPriceUsd: Number(p.original_price || p.price || 0),
            discountPercentage: Number(p.discount_percentage || 0),
            currency: String(p.currency || "USD").toUpperCase(),
            qntAllow: Boolean(p.qnt_allow),
            requiredFields: Array.isArray(p.required_fields) ? p.required_fields : [],
            executionTime: String(p.execution_time || "").trim(),
          }))
        : [],
    };
  });

  if (!category) {
    memTopupServices = { ts: Date.now(), items: normalized };
    updateDiagnostic({ topupServicesCount: normalized.length, servicesCount: normalized.length });
  }
  return {
    ok: true,
    services: normalized,
    walletBalance: extractWalletBalance(res.data),
  };
}

/**
 * Fetch Software Digital Subscriptions
 * Official route: GET /api/v1/subscriptions
 */
async function fetchSubscriptions({ forceRefresh = false, provObj = null } = {}) {
  const cfg = getBaseConfig(provObj);
  if (!cfg.apiKey) {
    return { ok: false, items: [], code: "MISSING_CONFIG", message: "مفتاح API غير مضبوط." };
  }
  if (!forceRefresh && memSubscriptions.items.length > 0 && Date.now() - memSubscriptions.ts < CATALOG_TTL_MS) {
    return { ok: true, items: memSubscriptions.items };
  }
  const res = await tgstorexRequest("GET", cfg.paths.subscriptions, { provObj, timeout: 14000 });
  if (!res.ok) {
    return { ok: false, items: [], code: res.code, message: res.message };
  }
  const list = Array.isArray(res.data?.data) ? res.data.data : [];
  const normalized = list.map((s) => ({
    slug: String(s.slug || "").trim(),
    name: sanitizeTgstorexPublicError(s.name || s.slug || "", s.slug),
    type: String(s.type || "").trim(),
    duration: s.duration || null,
    warranty: String(s.warranty || "").trim(),
    region: String(s.region || "Global").trim(),
    stock: Number(s.stock || 0),
    priceUsd: Number(s.price || 0),
    currency: String(s.currency || "USD").toUpperCase(),
  }));
  memSubscriptions = { ts: Date.now(), items: normalized };
  updateDiagnostic({ subscriptionsCount: normalized.length });
  return { ok: true, items: normalized, walletBalance: extractWalletBalance(res.data) };
}

/**
 * Unified Services Catalog (populates cache + backward-compatible shape)
 */
async function fetchServicesCatalog({ forceRefresh = false, category = null, provObj = null } = {}) {
  const cfg = getBaseConfig(provObj);
  if (!forceRefresh && memCatalog.items.length > 0 && Date.now() - memCatalog.ts < CATALOG_TTL_MS) {
    return category ? memCatalog.items.filter((x) => x.category === category) : memCatalog.items;
  }
  if (!cfg.apiKey) {
    const cached = loadDiskCache();
    return category ? cached.filter((x) => x.category === category) : cached;
  }

  const items = [];
  const [topupsRes, tgPricesRes, subsRes] = await Promise.all([
    fetchTopupServices({ forceRefresh, provObj }),
    getTelegramPrices({ forceRefresh, provObj }),
    fetchSubscriptions({ forceRefresh, provObj }),
  ]);

  if (topupsRes.ok) {
    for (const svc of topupsRes.services) {
      for (const pkg of svc.packages) {
        items.push({
          id: String(pkg.id),
          serviceId: svc.id,
          code: svc.code,
          slug: svc.slug,
          name: `${svc.name_ar || svc.name} — ${pkg.name_ar || pkg.name}`,
          category: detectServiceCategory({ category: svc.category, name: svc.name }),
          topupCategory: svc.category,
          priceUsd: pkg.priceUsd,
          currency: pkg.currency,
          min: 1,
          max: pkg.qntAllow ? 1000 : 1,
          stock: null,
          enabled: pkg.priceUsd > 0,
          rawMeta: {
            packageId: pkg.id,
            requiredFields: pkg.requiredFields,
            qntAllow: pkg.qntAllow,
          },
        });
      }
    }
  }

  if (tgPricesRes.ok) {
    if (tgPricesRes.stars) {
      items.push({
        id: "tg_stars",
        name: "نجوم تيليجرام (Telegram Stars)",
        category: "stars",
        priceUsd: tgPricesRes.stars.unitUsd || 0.015,
        currency: tgPricesRes.currency || "USD",
        min: tgPricesRes.stars.minimum,
        max: tgPricesRes.stars.maximum,
        stock: null,
        enabled: true,
        rawMeta: { options: tgPricesRes.stars.options },
      });
    }
    for (const months of [3, 6, 12]) {
      const p = Number(tgPricesRes.premium?.[months] || 0);
      if (p > 0) {
        items.push({
          id: `tg_premium_${months}m`,
          name: `تيليجرام بريميوم ${months} أشهر`,
          category: "premium",
          priceUsd: p,
          currency: tgPricesRes.currency || "USD",
          min: 1,
          max: 1,
          months,
          stock: null,
          enabled: true,
          rawMeta: { duration: months },
        });
      }
    }
  }

  if (subsRes.ok) {
    for (const sub of subsRes.items) {
      items.push({
        id: sub.slug,
        name: sub.name,
        category: "subscriptions",
        priceUsd: sub.priceUsd,
        currency: sub.currency,
        min: 1,
        max: Math.max(1, sub.stock || 1),
        stock: sub.stock,
        enabled: sub.stock > 0 && sub.priceUsd > 0,
        rawMeta: { slug: sub.slug, duration: sub.duration, warranty: sub.warranty, region: sub.region },
      });
    }
  }

  updateDiagnostic({ servicesCount: items.length });
  if (items.length > 0) {
    memCatalog = { ts: Date.now(), items };
    saveDiskCache(items);
    return category ? items.filter((x) => x.category === category) : items;
  }

  const fallback = memCatalog.items.length ? memCatalog.items : loadDiskCache();
  return category ? fallback.filter((x) => x.category === category) : fallback;
}

/**
 * Full Live Diagnostics for Admin Control Center
 */
async function diagnoseTgstorex(provObj = null) {
  const cfg = getBaseConfig(provObj);
  if (!cfg.apiKey) {
    const diag = {
      configured: false,
      status: "missing_key",
      workingBase: cfg.v1Url,
      workingEndpoint: "",
      authMode: cfg.authMode,
      walletBalance: null,
      countriesCount: 0,
      servicesCount: 0,
      topupServicesCount: 0,
      subscriptionsCount: 0,
      starsReady: false,
      lastError: "TGSTOREX_API_KEY is not set in environment or provider config",
      checkedAt: new Date().toISOString(),
    };
    updateDiagnostic(diag);
    return diag;
  }

  const [balRes, countriesRes, tgPricesRes, topupsRes, subsRes] = await Promise.all([
    checkBalance(provObj),
    getReadyCountries("tg", provObj, { forceRefresh: true }),
    getTelegramPrices({ forceRefresh: true, provObj }),
    fetchTopupServices({ forceRefresh: true, provObj }),
    fetchSubscriptions({ forceRefresh: true, provObj }),
  ]);

  const anyOk = Boolean(balRes.ok || countriesRes.ok || tgPricesRes.ok || topupsRes.ok || subsRes.ok);
  const firstErr = !balRes.ok
    ? balRes.message
    : (!countriesRes.ok ? countriesRes.message : "");

  const diag = {
    configured: true,
    status: anyOk ? "ok" : (balRes.code || countriesRes.code || "error").toLowerCase(),
    workingBase: cfg.v1Url,
    workingEndpoint: balRes.endpoint || cfg.paths.countries,
    authMode: cfg.authMode,
    httpStatus: lastDiagnostic.httpStatus || (anyOk ? 200 : 0),
    walletBalance: balRes.ok ? balRes.balance : lastDiagnostic.walletBalance,
    countriesCount: Array.isArray(countriesRes.countries) ? countriesRes.countries.length : 0,
    topupServicesCount: Array.isArray(topupsRes.services) ? topupsRes.services.length : 0,
    subscriptionsCount: Array.isArray(subsRes.items) ? subsRes.items.length : 0,
    servicesCount:
      (Array.isArray(topupsRes.services) ? topupsRes.services.length : 0) +
      (Array.isArray(subsRes.items) ? subsRes.items.length : 0) +
      (tgPricesRes.ok ? 2 : 0),
    starsReady: Boolean(tgPricesRes.ok),
    lastError: anyOk ? "" : (firstErr || lastDiagnostic.lastError || ""),
    checkedAt: new Date().toISOString(),
  };
  updateDiagnostic(diag);
  return diag;
}

function parseProviderStatus(rawStatus) {
  const s = String(rawStatus || "").toLowerCase();
  if (s === "done" || s === "completed" || s === "success") return "completed";
  if (s === "canceled" || s === "cancelled") return "cancelled";
  if (s === "refund" || s === "refunded") return "refunded";
  if (s === "expired") return "expired";
  if (s === "failed") return "failed";
  if (s === "processing") return "processing";
  if (s === "pending" || s === "waiting") return "waiting";
  return s || "processing";
}

function extractOrderResult(resData) {
  const root = resData && typeof resData === "object" ? resData : {};
  const d = root.data && typeof root.data === "object" && !Array.isArray(root.data) ? root.data : root;
  const firstItem = Array.isArray(d.items) && d.items.length ? d.items[0] : (Array.isArray(root.items) ? root.items[0] : null);
  const orderId = String(d.order_id ?? root.order_id ?? d.orderId ?? d.id ?? "").trim();
  const shortId = String(d.short_id ?? root.short_id ?? "").trim();
  const orderItemId = String(firstItem?.id || "").trim();
  const rawStatus = d.order_status ?? root.order_status ?? d.status ?? root.status ?? (orderId ? "processing" : "unknown");
  const status = parseProviderStatus(rawStatus);
  const code = String(firstItem?.code ?? d.code ?? d.otp ?? d.sms_code ?? "").trim();
  const rawPhone = firstItem?.number ?? d.number ?? d.phone ?? d.phone_number ?? "";
  const phoneNumber = String(rawPhone || "").replace(/[^0-9]/g, "");
  const twoFactorPassword = firstItem?.password ?? d.two_fa ?? d.password ?? d.twoFactorPassword ?? null;
  const deliveryData =
    d.subscription?.items ||
    firstItem?.file_url ||
    d.result ||
    root.result ||
    d.delivery ||
    null;
  const costUsd = Number(d.amount ?? root.amount ?? d.cost_usd ?? d.cost ?? d.price ?? 0);
  const walletBalance = extractWalletBalance(root);

  return {
    orderId,
    shortId,
    orderItemId,
    status,
    rawStatus: String(rawStatus || ""),
    code,
    phoneNumber,
    twoFactorPassword,
    deliveryData,
    costUsd: Number.isFinite(costUsd) ? costUsd : 0,
    walletBalance,
  };
}

/**
 * Purchase Ready Telegram Number
 * Official route: POST /api/v1/orders/number/purchase
 * Body: { country: "US", quantity: 1 }
 */
async function buyReadyNumber(serviceCode = "tg", provObj = null, { countryId, countryIso, idempotencyKey, clientRef, orderType = "number" } = {}) {
  if (serviceCode !== "tg") {
    return { ok: false, success: false, code: "UNSUPPORTED_SERVICE", message: "هذه الخدمة متاحة لتيليجرام فقط." };
  }
  const normalizedType = orderType === "sessions" ? "sessions" : "number";
  const cfg = getBaseConfig(provObj);
  let iso = String(countryIso || "").trim().toUpperCase();
  const rawId = String(countryId || "").trim();
  if (!iso && /^[A-Z]{2}$/i.test(rawId)) {
    iso = rawId.toUpperCase();
  }
  const knownList = [
    ...(memCountriesByType[normalizedType]?.list || []),
    ...(memCountriesByType.number?.list || []),
  ];
  if (!iso && knownList.length) {
    const found = knownList.find((c) => String(c.id) === rawId || String(c.uuid) === rawId);
    if (found?.iso) iso = found.iso;
  }
  if (!iso) {
    return { ok: false, success: false, code: "INVALID_COUNTRY", message: "رمز الدولة غير صالح." };
  }

  const idem = String(idempotencyKey || clientRef || makeIdempotencyKey(normalizedType === "sessions" ? "ts_sess" : "ts_num")).trim();
  const payload = normalizedType === "sessions"
    ? { country: iso, quantity: 1, type: "sessions" }
    : { country: iso, quantity: 1 };
  const res = await tgstorexRequest("POST", cfg.paths.numberPurchase, {
    data: payload,
    provObj,
    idempotencyKey: idem,
    timeout: 22000,
  });

  if (!res.ok) {
    return { ok: false, success: false, code: res.code, message: res.message, idempotencyKey: idem };
  }

  const parsed = extractOrderResult(res.data);
  if (!parsed.orderId) {
    return {
      ok: false,
      success: false,
      code: "INVALID_RESPONSE",
      message: "استجابة غير مكتملة من الخادم، لم يتم تأكيد الطلب.",
      idempotencyKey: idem,
    };
  }
  return { ok: true, success: true, ...parsed, idempotencyKey: idem };
}

/**
 * Activate / Fetch Code for a Number Order
 * Official route: POST /api/v1/orders/{orderId}/activate
 */
async function activateNumberOrder(orderId, provObj = null, { orderItemId = "" } = {}) {
  const oid = String(orderId || "").trim();
  if (!oid) return { ok: false, code: "INVALID_ORDER_ID", message: "رقم الطلب غير صالح." };
  const cfg = getBaseConfig(provObj);
  const body = orderItemId ? { order_item_id: String(orderItemId) } : {};
  const res = await tgstorexRequest("POST", `${cfg.paths.orders}/${encodeURIComponent(oid)}/activate`, {
    data: body,
    provObj,
    timeout: 15000,
  });
  if (!res.ok) {
    // 400/422 often means SMS code hasn't arrived yet; treat cleanly
    const raw = String(res.rawMessage || res.message || "");
    if (res.status === 400 || res.status === 422 || /not ready|wait|pending|لم يصل|انتظار/i.test(raw)) {
      return { ok: true, waiting: true, orderId: oid, orderStatus: "waiting", code: "", phoneNumber: "", twoFactorPassword: null };
    }
    return { ok: false, code: res.code, message: res.message };
  }
  const parsed = extractOrderResult(res.data);
  return {
    ok: true,
    waiting: !parsed.code,
    orderId: oid,
    orderStatus: parsed.code ? "completed" : parsed.status,
    code: parsed.code,
    phoneNumber: parsed.phoneNumber,
    twoFactorPassword: parsed.twoFactorPassword,
  };
}

/**
 * Request SMS Code Again
 * Official route: POST /api/v1/orders/{orderId}/resend-code
 */
async function resendNumberCode(orderId, provObj = null, { orderItemId = "" } = {}) {
  const oid = String(orderId || "").trim();
  if (!oid) return { ok: false, code: "INVALID_ORDER_ID", message: "رقم الطلب غير صالح." };
  const cfg = getBaseConfig(provObj);
  const body = orderItemId ? { order_item_id: String(orderItemId) } : {};
  const res = await tgstorexRequest("POST", `${cfg.paths.orders}/${encodeURIComponent(oid)}/resend-code`, {
    data: body,
    provObj,
    timeout: 15000,
  });
  if (!res.ok) return { ok: false, code: res.code, message: res.message };
  const parsed = extractOrderResult(res.data);
  return {
    ok: true,
    orderId: oid,
    orderStatus: parsed.code ? "completed" : "waiting",
    code: parsed.code,
    phoneNumber: parsed.phoneNumber,
    twoFactorPassword: parsed.twoFactorPassword,
  };
}

/**
 * Purchase Telegram Stars
 * Official route: POST /api/v1/orders/telegram/stars/purchase
 * Body: { username, quantity }
 */
async function buyStarsOrder({ username, quantity, idempotencyKey, provObj = null } = {}) {
  const cfg = getBaseConfig(provObj);
  const cleanUser = String(username || "").trim().replace(/^https?:\/\/(www\.)?(t\.me|telegram\.me)\//i, "").replace(/^@+/, "");
  const qty = Math.floor(Number(quantity || 0));
  if (!cleanUser || !(qty > 0)) {
    return { ok: false, success: false, code: "INVALID_INPUT", message: "يرجى إدخال اسم المستخدم والكمية بشكل صحيح." };
  }
  const idem = String(idempotencyKey || makeIdempotencyKey("ts_stars")).trim();
  const res = await tgstorexRequest("POST", cfg.paths.starsPurchase, {
    data: { username: cleanUser, quantity: qty },
    provObj,
    idempotencyKey: idem,
    timeout: 22000,
  });
  if (!res.ok) {
    return { ok: false, success: false, code: res.code, message: res.message, idempotencyKey: idem };
  }
  const parsed = extractOrderResult(res.data);
  if (!parsed.orderId) {
    return { ok: false, success: false, code: "INVALID_RESPONSE", message: "استجابة غير مكتملة من الخادم.", idempotencyKey: idem };
  }
  return { ok: true, success: true, ...parsed, idempotencyKey: idem };
}

/**
 * Purchase Telegram Premium
 * Official route: POST /api/v1/orders/telegram/premium/purchase
 * Body: { username, duration } (3, 6, or 12)
 */
async function buyPremiumOrder({ username, months, duration, idempotencyKey, provObj = null } = {}) {
  const cfg = getBaseConfig(provObj);
  const cleanUser = String(username || "").trim().replace(/^https?:\/\/(www\.)?(t\.me|telegram\.me)\//i, "").replace(/^@+/, "");
  const dur = Math.floor(Number(duration || months || 3));
  if (!cleanUser || ![3, 6, 12].includes(dur)) {
    return { ok: false, success: false, code: "INVALID_INPUT", message: "يرجى إدخال اسم المستخدم ومدة صالحة (3 أو 6 أو 12 شهر)." };
  }
  const idem = String(idempotencyKey || makeIdempotencyKey("ts_prem")).trim();
  const res = await tgstorexRequest("POST", cfg.paths.premiumPurchase, {
    data: { username: cleanUser, duration: dur },
    provObj,
    idempotencyKey: idem,
    timeout: 22000,
  });
  if (!res.ok) {
    return { ok: false, success: false, code: res.code, message: res.message, idempotencyKey: idem };
  }
  const parsed = extractOrderResult(res.data);
  if (!parsed.orderId) {
    return { ok: false, success: false, code: "INVALID_RESPONSE", message: "استجابة غير مكتملة من الخادم.", idempotencyKey: idem };
  }
  return { ok: true, success: true, ...parsed, idempotencyKey: idem };
}

/**
 * Resolve numeric tgstorex top-up package & required parameters when called with symbolic names
 */
async function resolveTopupPackageAndParams({ packageId = 0, serviceId = "", gameKey = "", packageName = "", playerId = "", zoneId = "", parameters = null, provObj = null }) {
  if (Number(packageId) > 0) {
    const reqParams = parameters && typeof parameters === "object"
      ? { ...parameters }
      : {
          player_id: String(playerId || ""),
          ...(zoneId ? { zone_id: String(zoneId) } : {}),
        };
    return { packageId: Number(packageId), parameters: reqParams };
  }

  const res = await fetchTopupServices({ provObj });
  if (!res.ok || !res.services.length) return null;

  const targetKeys = [serviceId, gameKey]
    .map((s) => String(s || "").toLowerCase().replace(/[_-]+/g, " ").trim())
    .filter(Boolean);

  let matchedService = null;
  for (const svc of res.services) {
    const hay = `${svc.id} ${svc.code} ${svc.slug} ${svc.name} ${svc.name_ar}`.toLowerCase().replace(/[_-]+/g, " ");
    if (targetKeys.some((tk) => hay.includes(tk) || (tk.includes("pubg") && hay.includes("pubg")) || (tk.includes("free") && hay.includes("free fire")) || (tk.includes("mobile legends") && hay.includes("mobile legends")))) {
      matchedService = svc;
      break;
    }
  }
  if (!matchedService || !matchedService.packages.length) return null;

  const pkgText = String(packageName || "").toLowerCase().trim();
  const numTokenMatch = pkgText.match(/\d+/);
  const numToken = numTokenMatch ? numTokenMatch[0] : "";

  let matchedPkg =
    matchedService.packages.find((p) => {
      const pName = `${p.name} ${p.name_ar}`.toLowerCase();
      return (pkgText && pName.includes(pkgText)) || (numToken && new RegExp(`(?:^|\\D)${numToken}(?:\\D|$)`).test(pName));
    }) || matchedService.packages[0];

  const reqFields = Array.isArray(matchedPkg.requiredFields) ? matchedPkg.requiredFields : [];
  const builtParams = parameters && typeof parameters === "object" ? { ...parameters } : {};
  if (!Object.keys(builtParams).length) {
    if (reqFields.length > 0) {
      const firstField = reqFields[0]?.fieldname || "player_id";
      builtParams[firstField] = String(playerId || "");
      if (zoneId && reqFields[1]?.fieldname) {
        builtParams[reqFields[1].fieldname] = String(zoneId);
      } else if (zoneId) {
        builtParams.zone_id = String(zoneId);
      }
    } else {
      builtParams.player_id = String(playerId || "");
      if (zoneId) builtParams.zone_id = String(zoneId);
    }
  }

  return { packageId: Number(matchedPkg.id), parameters: builtParams };
}

/**
 * Purchase Game / App / Cards Top-up
 * Official route: POST /api/v1/orders/topups/purchase
 * Body: { package_id, parameters: { player_id }, quantity }
 */
async function buyGameTopupOrder({
  packageId = 0,
  parameters = null,
  serviceId = "",
  gameKey = "",
  playerId = "",
  zoneId = "",
  packageName = "",
  quantity = 1,
  idempotencyKey = "",
  provObj = null,
} = {}) {
  const cfg = getBaseConfig(provObj);
  const resolved = await resolveTopupPackageAndParams({
    packageId,
    serviceId,
    gameKey,
    packageName,
    playerId,
    zoneId,
    parameters,
    provObj,
  });

  if (!resolved || !Number.isFinite(resolved.packageId) || resolved.packageId <= 0) {
    return {
      ok: false,
      success: false,
      code: "PACKAGE_NOT_FOUND",
      message: "لم يتم العثور على باقة مطابقة متوفرة حالياً، يرجى التحديث والمحاولة مجدداً.",
    };
  }

  const idem = String(idempotencyKey || makeIdempotencyKey("ts_topup")).trim();
  const res = await tgstorexRequest("POST", cfg.paths.topupPurchase, {
    data: {
      package_id: resolved.packageId,
      parameters: resolved.parameters,
      quantity: Math.max(1, Math.floor(Number(quantity || 1))),
    },
    provObj,
    idempotencyKey: idem,
    timeout: 22000,
  });

  if (!res.ok) {
    return { ok: false, success: false, code: res.code, message: res.message, idempotencyKey: idem };
  }

  const parsed = extractOrderResult(res.data);
  if (!parsed.orderId) {
    return { ok: false, success: false, code: "INVALID_RESPONSE", message: "استجابة غير مكتملة من الخادم.", idempotencyKey: idem };
  }
  return { ok: true, success: true, ...parsed, idempotencyKey: idem };
}

/**
 * Purchase Digital Software Subscription
 * Official route: POST /api/v1/orders/subscriptions/purchase
 */
async function buySubscriptionOrder({ slug, quantity = 1, idempotencyKey = "", provObj = null } = {}) {
  const cleanSlug = String(slug || "").trim();
  if (!cleanSlug) {
    return { ok: false, success: false, code: "INVALID_INPUT", message: "معرف الاشتراك غير صالح." };
  }
  const cfg = getBaseConfig(provObj);
  const idem = String(idempotencyKey || makeIdempotencyKey("ts_sub")).trim();
  const res = await tgstorexRequest("POST", cfg.paths.subscriptionPurchase, {
    data: { slug: cleanSlug, quantity: Math.max(1, Math.floor(Number(quantity || 1))) },
    provObj,
    idempotencyKey: idem,
    timeout: 22000,
  });
  if (!res.ok) {
    return { ok: false, success: false, code: res.code, message: res.message, idempotencyKey: idem };
  }
  const parsed = extractOrderResult(res.data);
  return { ok: Boolean(parsed.orderId), success: Boolean(parsed.orderId), ...parsed, idempotencyKey: idem };
}

/**
 * Get Order Status (and auto-trigger /activate for waiting number orders when requested)
 * Official routes: GET /api/v1/orders/{orderId} | GET /api/v1/orders/{orderId}/topup-status | POST /api/v1/orders/{orderId}/activate
 */
async function getOrderStatus(orderId, provObj = null, { orderItemId = "", activateIfWaiting = true, orderType = "" } = {}) {
  const oid = String(orderId || "").trim();
  if (!oid) return { ok: false, code: "INVALID_ORDER_ID", message: "رقم الطلب غير صالح." };
  const cfg = getBaseConfig(provObj);

  if (orderType === "topup") {
    const tRes = await tgstorexRequest("GET", `${cfg.paths.orders}/${encodeURIComponent(oid)}/topup-status`, {
      provObj,
      timeout: 15000,
    });
    if (!tRes.ok) return { ok: false, code: tRes.code, message: tRes.message };
    const parsed = extractOrderResult(tRes.data);
    return {
      ok: true,
      orderId: parsed.orderId || oid,
      orderStatus: parsed.status,
      refunded: parsed.status === "refunded",
      deliveryData: parsed.deliveryData,
      costUsd: parsed.costUsd,
    };
  }

  const res = await tgstorexRequest("GET", `${cfg.paths.status}/${encodeURIComponent(oid)}`, {
    provObj,
    timeout: 15000,
  });
  if (!res.ok) {
    // Fallback: try /activate directly if order lookup isn't granted in token scope
    if (activateIfWaiting && (res.code === "UNAUTHORIZED" || res.code === "NOT_FOUND")) {
      return activateNumberOrder(oid, provObj, { orderItemId });
    }
    return { ok: false, code: res.code, message: res.message };
  }

  const parsed = extractOrderResult(res.data);
  if (!parsed.code && activateIfWaiting && ["waiting", "processing"].includes(parsed.status)) {
    const actRes = await activateNumberOrder(oid, provObj, { orderItemId: orderItemId || parsed.orderItemId });
    if (actRes.ok && actRes.code) {
      return {
        ok: true,
        orderId: oid,
        orderItemId: parsed.orderItemId,
        orderStatus: "completed",
        refunded: false,
        code: actRes.code,
        phoneNumber: actRes.phoneNumber || parsed.phoneNumber,
        twoFactorPassword: actRes.twoFactorPassword || parsed.twoFactorPassword,
        deliveryData: parsed.deliveryData,
      };
    }
  }

  return {
    ok: true,
    orderId: parsed.orderId || oid,
    orderItemId: parsed.orderItemId,
    orderStatus: parsed.code ? "completed" : parsed.status,
    refunded: parsed.status === "refunded",
    code: parsed.code,
    phoneNumber: parsed.phoneNumber,
    twoFactorPassword: parsed.twoFactorPassword,
    deliveryData: parsed.deliveryData,
  };
}

module.exports = {
  getBaseConfig,
  isTgstorexConfigured,
  isTgstorexProvider,
  sanitizeTgstorexPublicError,
  getLastTgstorexError,
  getLastDiagnostic,
  diagnoseTgstorex,
  makeIdempotencyKey,
  checkBalance,
  getReadyCountries,
  getTelegramPrices,
  getCachedTelegramPrices,
  fetchTopupServices,
  fetchSubscriptions,
  fetchServicesCatalog,
  buyReadyNumber,
  activateNumberOrder,
  resendNumberCode,
  buyStarsOrder,
  buyPremiumOrder,
  buyGameTopupOrder,
  buySubscriptionOrder,
  getOrderStatus,
};
