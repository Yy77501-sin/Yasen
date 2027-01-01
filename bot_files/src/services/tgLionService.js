const axios = require("axios");
const { logBotError } = require("./errorLogger");
const { getAxiosNetworkOptions } = require("../utils/network");

const DEFAULT_BASE_URL = "https://tg-lion.net";
const CACHE_TTL_MS = 30 * 1000;

const tglionProxyUrl = String(process.env.SMS_PROXY_URL || process.env.HTTPS_PROXY || process.env.HTTP_PROXY || "").trim();
const tglionNetworkOptions = getAxiosNetworkOptions(tglionProxyUrl);

const countriesCache = new Map();
const lastErrorByKey = new Map();

const ISO_COUNTRY_META = {
  AF: { ar: "أفغانستان", en: "Afghanistan", dial: "93" },
  AL: { ar: "ألبانيا", en: "Albania", dial: "355" },
  DZ: { ar: "الجزائر", en: "Algeria", dial: "213" },
  AR: { ar: "الأرجنتين", en: "Argentina", dial: "54" },
  AM: { ar: "أرمينيا", en: "Armenia", dial: "374" },
  AU: { ar: "أستراليا", en: "Australia", dial: "61" },
  AT: { ar: "النمسا", en: "Austria", dial: "43" },
  AZ: { ar: "أذربيجان", en: "Azerbaijan", dial: "994" },
  BH: { ar: "البحرين", en: "Bahrain", dial: "973" },
  BD: { ar: "بنغلاديش", en: "Bangladesh", dial: "880" },
  BY: { ar: "بيلاروسيا", en: "Belarus", dial: "375" },
  BE: { ar: "بلجيكا", en: "Belgium", dial: "32" },
  BO: { ar: "بوليفيا", en: "Bolivia", dial: "591" },
  BA: { ar: "البوسنة والهرسك", en: "Bosnia", dial: "387" },
  BR: { ar: "البرازيل", en: "Brazil", dial: "55" },
  BG: { ar: "بلغاريا", en: "Bulgaria", dial: "359" },
  KH: { ar: "كمبوديا", en: "Cambodia", dial: "855" },
  CM: { ar: "الكاميرون", en: "Cameroon", dial: "237" },
  CA: { ar: "كندا", en: "Canada", dial: "1" },
  CL: { ar: "تشيلي", en: "Chile", dial: "56" },
  CN: { ar: "الصين", en: "China", dial: "86" },
  CO: { ar: "كولومبيا", en: "Colombia", dial: "57" },
  HR: { ar: "كرواتيا", en: "Croatia", dial: "385" },
  CY: { ar: "قبرص", en: "Cyprus", dial: "357" },
  CZ: { ar: "التشيك", en: "Czechia", dial: "420" },
  DK: { ar: "الدنمارك", en: "Denmark", dial: "45" },
  DO: { ar: "الدومينيكان", en: "Dominican Republic", dial: "1" },
  EC: { ar: "الإكوادور", en: "Ecuador", dial: "593" },
  EG: { ar: "مصر", en: "Egypt", dial: "20" },
  EE: { ar: "إستونيا", en: "Estonia", dial: "372" },
  ET: { ar: "إثيوبيا", en: "Ethiopia", dial: "251" },
  FI: { ar: "فنلندا", en: "Finland", dial: "358" },
  FR: { ar: "فرنسا", en: "France", dial: "33" },
  GE: { ar: "جورجيا", en: "Georgia", dial: "995" },
  DE: { ar: "ألمانيا", en: "Germany", dial: "49" },
  GH: { ar: "غانا", en: "Ghana", dial: "233" },
  GR: { ar: "اليونان", en: "Greece", dial: "30" },
  GT: { ar: "غواتيمالا", en: "Guatemala", dial: "502" },
  HK: { ar: "هونغ كونغ", en: "Hong Kong", dial: "852" },
  HU: { ar: "المجر", en: "Hungary", dial: "36" },
  IN: { ar: "الهند", en: "India", dial: "91" },
  ID: { ar: "إندونيسيا", en: "Indonesia", dial: "62" },
  IQ: { ar: "العراق", en: "Iraq", dial: "964" },
  IE: { ar: "أيرلندا", en: "Ireland", dial: "353" },
  IT: { ar: "إيطاليا", en: "Italy", dial: "39" },
  JP: { ar: "اليابان", en: "Japan", dial: "81" },
  JO: { ar: "الأردن", en: "Jordan", dial: "962" },
  KZ: { ar: "كازاخستان", en: "Kazakhstan", dial: "7" },
  KE: { ar: "كينيا", en: "Kenya", dial: "254" },
  KW: { ar: "الكويت", en: "Kuwait", dial: "965" },
  KG: { ar: "قيرغيزستان", en: "Kyrgyzstan", dial: "996" },
  LA: { ar: "لاوس", en: "Laos", dial: "856" },
  LV: { ar: "لاتفيا", en: "Latvia", dial: "371" },
  LB: { ar: "لبنان", en: "Lebanon", dial: "961" },
  LY: { ar: "ليبيا", en: "Libya", dial: "218" },
  LT: { ar: "ليتوانيا", en: "Lithuania", dial: "370" },
  MY: { ar: "ماليزيا", en: "Malaysia", dial: "60" },
  MX: { ar: "المكسيك", en: "Mexico", dial: "52" },
  MD: { ar: "مولدوفا", en: "Moldova", dial: "373" },
  MA: { ar: "المغرب", en: "Morocco", dial: "212" },
  MM: { ar: "ميانمار", en: "Myanmar", dial: "95" },
  NP: { ar: "نيبال", en: "Nepal", dial: "977" },
  NL: { ar: "هولندا", en: "Netherlands", dial: "31" },
  NZ: { ar: "نيوزيلندا", en: "New Zealand", dial: "64" },
  NG: { ar: "نيجيريا", en: "Nigeria", dial: "234" },
  NO: { ar: "النرويج", en: "Norway", dial: "47" },
  OM: { ar: "عمان", en: "Oman", dial: "968" },
  PK: { ar: "باكستان", en: "Pakistan", dial: "92" },
  PS: { ar: "فلسطين", en: "Palestine", dial: "970" },
  PA: { ar: "بنما", en: "Panama", dial: "507" },
  PY: { ar: "باراغواي", en: "Paraguay", dial: "595" },
  PE: { ar: "بيرو", en: "Peru", dial: "51" },
  PH: { ar: "الفلبين", en: "Philippines", dial: "63" },
  PL: { ar: "بولندا", en: "Poland", dial: "48" },
  PT: { ar: "البرتغال", en: "Portugal", dial: "351" },
  QA: { ar: "قطر", en: "Qatar", dial: "974" },
  RO: { ar: "رومانيا", en: "Romania", dial: "40" },
  RU: { ar: "روسيا", en: "Russia", dial: "7" },
  SA: { ar: "السعودية", en: "Saudi Arabia", dial: "966" },
  SN: { ar: "السنغال", en: "Senegal", dial: "221" },
  RS: { ar: "صربيا", en: "Serbia", dial: "381" },
  SG: { ar: "سنغافورة", en: "Singapore", dial: "65" },
  SK: { ar: "سلوفاكيا", en: "Slovakia", dial: "421" },
  ZA: { ar: "جنوب أفريقيا", en: "South Africa", dial: "27" },
  KR: { ar: "كوريا الجنوبية", en: "South Korea", dial: "82" },
  ES: { ar: "إسبانيا", en: "Spain", dial: "34" },
  LK: { ar: "سريلانكا", en: "Sri Lanka", dial: "94" },
  SD: { ar: "السودان", en: "Sudan", dial: "249" },
  SE: { ar: "السويد", en: "Sweden", dial: "46" },
  CH: { ar: "سويسرا", en: "Switzerland", dial: "41" },
  SY: { ar: "سوريا", en: "Syria", dial: "963" },
  TW: { ar: "تايوان", en: "Taiwan", dial: "886" },
  TJ: { ar: "طاجيكستان", en: "Tajikistan", dial: "992" },
  TZ: { ar: "تنزانيا", en: "Tanzania", dial: "255" },
  TH: { ar: "تايلاند", en: "Thailand", dial: "66" },
  TN: { ar: "تونس", en: "Tunisia", dial: "216" },
  TR: { ar: "تركيا", en: "Turkey", dial: "90" },
  AE: { ar: "الإمارات", en: "UAE", dial: "971" },
  UG: { ar: "أوغندا", en: "Uganda", dial: "256" },
  UA: { ar: "أوكرانيا", en: "Ukraine", dial: "380" },
  GB: { ar: "بريطانيا", en: "United Kingdom", dial: "44" },
  US: { ar: "أمريكا", en: "United States", dial: "1" },
  UY: { ar: "أوروغواي", en: "Uruguay", dial: "598" },
  UZ: { ar: "أوزبكستان", en: "Uzbekistan", dial: "998" },
  VE: { ar: "فنزويلا", en: "Venezuela", dial: "58" },
  VN: { ar: "فيتنام", en: "Vietnam", dial: "84" },
  YE: { ar: "اليمن", en: "Yemen", dial: "967" },
};

function isoToFlag(isoCode) {
  const iso = String(isoCode || "").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(iso)) return "🌍";
  return String.fromCodePoint(...[...iso].map((ch) => 127397 + ch.charCodeAt(0)));
}

function normalizeBaseUrl(rawUrl) {
  let clean = String(rawUrl || DEFAULT_BASE_URL).trim().replace(/\/+$/, "");
  if (!clean) clean = DEFAULT_BASE_URL;
  // www.tg-lion.net serves HTML docs while tg-lion.net is the JSON API endpoint
  clean = clean.replace(/^https?:\/\/www\.tg-lion\.net/i, "https://tg-lion.net");
  return clean;
}

function getBaseConfig(provObj = null) {
  const baseUrl = normalizeBaseUrl(provObj?.baseUrl || process.env.TGLION_API_URL || DEFAULT_BASE_URL);
  const apiKey = String(provObj?.apiKey || process.env.TGLION_API_KEY || "").trim();
  const userId = String(provObj?.userId || provObj?.yourId || process.env.TGLION_USER_ID || process.env.TGLION_YOUR_ID || "").trim();
  const currency = String(provObj?.currency || process.env.TGLION_CURRENCY || "USD").trim().toUpperCase();
  return { baseUrl, apiKey, userId, currency };
}

function isTgLionProvider(provObj) {
  if (!provObj || typeof provObj !== "object") return false;
  const key = String(provObj.key || "").toLowerCase();
  const type = String(provObj.type || provObj.driver || "").toLowerCase();
  const url = String(provObj.baseUrl || provObj.url || "").toLowerCase();
  const name = String(provObj.name || "").toLowerCase();
  return (
    key.includes("tglion") ||
    type === "tglion" ||
    url.includes("tg-lion.net") ||
    name.includes("tglion") ||
    name.includes("tg-lion")
  );
}

function isTgLionConfigured(provObj = null) {
  const cfg = getBaseConfig(provObj);
  return Boolean(cfg.apiKey && cfg.userId && cfg.baseUrl);
}

function getLastTgLionError(providerKey = "tg_tglion") {
  return lastErrorByKey.get(String(providerKey || "tg_tglion")) || "";
}

function sanitizePublicError(raw, secrets = [], fallback = "تعذر الاتصال بمزود تيليجرام حالياً.") {
  let txt = String(raw || "").trim();
  if (!txt) return fallback;
  for (const s of secrets) {
    if (s && s.length >= 3) txt = txt.split(String(s)).join("");
  }
  const cleaned = txt
    .replace(/https?:\/\/[^\s"'<>]+/gi, "")
    .replace(/tg-lion\.net|@?TGLionAPI_bot/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (!cleaned || /<!doctype|<html|enotfound|econnrefused|etimedout/i.test(cleaned)) {
    return fallback;
  }
  return cleaned.slice(0, 160);
}

async function tgLionGet(provObj, action, extraParams = {}, { timeoutMs = 15000 } = {}) {
  const cfg = getBaseConfig(provObj);
  const provKey = String(provObj?.key || "tg_tglion");

  if (!cfg.apiKey || !cfg.userId) {
    const msg = !cfg.apiKey
      ? "مفتاح TGLION_API_KEY غير مضبوط."
      : "معرّف التاجر TGLION_USER_ID غير مضبوط.";
    lastErrorByKey.set(provKey, msg);
    return { ok: false, code: "MISSING_CONFIG", message: msg };
  }

  try {
    const params = {
      action,
      apiKey: cfg.apiKey,
      YourID: cfg.userId,
      ...extraParams,
    };
    const res = await axios.get(cfg.baseUrl, {
      params,
      headers: {
        Accept: "application/json, text/plain, */*",
        "User-Agent": "TopSIM-Bot/2.0",
      },
      timeout: timeoutMs,
      validateStatus: () => true,
      ...tglionNetworkOptions,
    });

    const data = res?.data;
    const isHtml = typeof data === "string" && /<!doctype|<html/i.test(data);
    if (isHtml || !data || typeof data !== "object") {
      const safe = sanitizePublicError(`HTTP ${res?.status || 0}`, [cfg.apiKey, cfg.userId]);
      lastErrorByKey.set(provKey, safe);
      return { ok: false, code: "INVALID_RESPONSE", status: res?.status || 0, message: safe };
    }

    const st = String(data.status || "").toLowerCase();
    const hasErr = st === "error" || st === "fail" || st === "failed" || data.ok === false || Boolean(data.error);
    if (res.status >= 400 || hasErr) {
      const rawErr = String(data.message || data.error || data.msg || `HTTP ${res.status}`);
      const safe = sanitizePublicError(rawErr, [cfg.apiKey, cfg.userId]);
      let code = "PROVIDER_ERROR";
      if (res.status === 401 || res.status === 403 || /invalid.*key|unauthoriz|apikey|yourid|permission|blocked/i.test(rawErr)) {
        code = "UNAUTHORIZED";
      } else if (/balance|funds|credit|insufficient|رصيد/i.test(rawErr)) {
        code = "INSUFFICIENT_BALANCE";
      } else if (/maxprice|price/i.test(rawErr)) {
        code = "PRICE_CHANGED";
      } else if (/no numbers|out of stock|unavailable|empty|not available|qty/i.test(rawErr)) {
        code = "OUT_OF_STOCK";
      } else if (/country/i.test(rawErr)) {
        code = "INVALID_COUNTRY";
      } else if (res.status === 429 || /rate|too many|limit/i.test(rawErr)) {
        code = "RATE_LIMITED";
      }
      lastErrorByKey.set(provKey, safe);
      return { ok: false, code, status: res.status, rawMessage: rawErr, message: safe, data };
    }

    lastErrorByKey.delete(provKey);
    return { ok: true, status: res.status, data };
  } catch (err) {
    const isTimeout = err?.code === "ECONNABORTED" || /timeout/i.test(String(err?.message || ""));
    const msg = isTimeout ? "انتهت مهلة الاتصال بمزود تيليجرام." : "تعذر الاتصال بمزود تيليجرام حالياً.";
    lastErrorByKey.set(provKey, msg);
    logBotError(`tgLionService.${action}`, err, { providerKey: provKey });
    return { ok: false, code: isTimeout ? "TIMEOUT" : "NETWORK_ERROR", message: msg };
  }
}

async function getBalance(provObj = null) {
  const res = await tgLionGet(provObj, "get_balance", {}, { timeoutMs: 12000 });
  if (!res.ok) return res;
  const rawBal = String(res.data?.balance ?? "0");
  const match = rawBal.match(/[-+]?\d*\.?\d+/);
  const balance = match ? Number(match[0]) : 0;
  return {
    ok: true,
    balance: Number.isFinite(balance) ? balance : 0,
    currency: "USD",
    raw: res.data,
  };
}

function stripTrailingFlagEmoji(rawName) {
  return String(rawName || "")
    .replace(/[\u{1F1E6}-\u{1F1FF}]{2}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

async function getCountries(provObj = null, { forceRefresh = false } = {}) {
  const provKey = String(provObj?.key || "tg_tglion");
  const cached = countriesCache.get(provKey);
  if (!forceRefresh && cached && Date.now() - cached.ts < CACHE_TTL_MS && cached.countries.length > 0) {
    return { ok: true, countries: cached.countries, fromCache: true };
  }

  const res = await tgLionGet(provObj, "available_countries", {}, { timeoutMs: 16000 });
  if (!res.ok) {
    if (cached && cached.countries.length > 0) {
      return { ok: true, countries: cached.countries, fromCache: true, stale: true };
    }
    return { ok: false, countries: [], code: res.code, message: res.message };
  }

  const rawCountries = res.data?.countries;
  const items = Array.isArray(rawCountries)
    ? rawCountries
    : (rawCountries && typeof rawCountries === "object" ? Object.values(rawCountries) : []);

  const list = items
    .map((entry) => {
      if (!entry || typeof entry !== "object") return null;
      const iso = String(entry.code || "").trim().toUpperCase();
      if (!/^[A-Z]{2}$/.test(iso)) return null;
      const qty = Math.floor(Number(entry.qty ?? entry.count ?? entry.available ?? 0));
      const priceUsd = Number(entry.price ?? 0);
      if (!(qty > 0) || !(priceUsd > 0)) return null;

      const meta = ISO_COUNTRY_META[iso] || {};
      const cleanEn = stripTrailingFlagEmoji(entry.name || "") || meta.en || iso;
      const arName = meta.ar || cleanEn;
      return {
        id: iso,
        iso,
        codeNum: entry.code_Num !== undefined ? String(entry.code_Num) : "",
        dialCode: meta.dial || "",
        name: arName,
        nameEn: meta.en || cleanEn,
        flag: isoToFlag(iso),
        priceUsd,
        available: qty,
      };
    })
    .filter(Boolean);

  if (list.length > 0) {
    countriesCache.set(provKey, { ts: Date.now(), countries: list });
    return { ok: true, countries: list };
  }

  return { ok: false, countries: [], code: "EMPTY_LIST", message: "لا توجد أرقام متوفرة حالياً." };
}

async function buyReadyNumber(provObj = null, { countryIso, countryId, maxPriceUsd } = {}) {
  const iso = String(countryIso || (/^[A-Za-z]{2}$/.test(String(countryId || "")) ? countryId : "")).trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(iso)) {
    return { ok: false, success: false, code: "INVALID_COUNTRY", message: "رمز الدولة غير صالح." };
  }

  const params = { country_code: iso.toLowerCase() };
  if (Number(maxPriceUsd) > 0) {
    params.maxPrice = Number(maxPriceUsd).toFixed(4);
  }

  const res = await tgLionGet(provObj, "getNumber", params, { timeoutMs: 22000 });
  if (!res.ok) {
    return { ok: false, success: false, code: res.code, message: res.message };
  }

  const d = res.data || {};
  const rawNumber = String(d.Number || d.number || d.phone || "").trim();
  const phoneDigits = rawNumber.replace(/[^0-9]/g, "");
  if (!phoneDigits) {
    return { ok: false, success: false, code: "INVALID_RESPONSE", message: "لم يُرجع المزود رقم هاتف صالح." };
  }

  const normalizedNumber = rawNumber.startsWith("+") ? rawNumber : `+${phoneDigits}`;
  return {
    ok: true,
    success: true,
    orderId: normalizedNumber,
    phoneNumber: phoneDigits,
    rawPhone: normalizedNumber,
    status: "waiting",
    costUsd: Number(d.price || 0) || 0,
    walletBalance: d.new_balance !== undefined ? Number(d.new_balance) : null,
    twoFactorPassword: null,
  };
}

async function getOrderStatus(numberOrId, provObj = null) {
  const raw = String(numberOrId || "").trim();
  const digits = raw.replace(/[^0-9]/g, "");
  if (!digits) {
    return { ok: false, code: "INVALID_ORDER_ID", message: "رقم الطلب غير صالح." };
  }
  const numberParam = raw.startsWith("+") ? raw : `+${digits}`;

  const res = await tgLionGet(provObj, "getCode", { number: numberParam }, { timeoutMs: 15000 });
  if (!res.ok) {
    const rawMsg = String(res.rawMessage || res.message || "");
    if (/wait|pending|not.*yet|no.*code|try again|لم يصل|انتظر/i.test(rawMsg)) {
      return {
        ok: true,
        waiting: true,
        orderId: numberParam,
        orderStatus: "waiting",
        code: "",
        phoneNumber: digits,
        twoFactorPassword: null,
        refunded: false,
      };
    }
    if (/refund/i.test(rawMsg)) {
      return {
        ok: true,
        waiting: false,
        orderId: numberParam,
        orderStatus: "refunded",
        refunded: true,
        code: "",
        phoneNumber: digits,
        twoFactorPassword: null,
      };
    }
    if (/expire|cancel|finish|not found/i.test(rawMsg)) {
      return {
        ok: true,
        waiting: false,
        orderId: numberParam,
        orderStatus: "expired",
        refunded: false,
        code: "",
        phoneNumber: digits,
        twoFactorPassword: null,
      };
    }
    return { ok: false, code: res.code, message: res.message };
  }

  const d = res.data || {};
  const code = String(d.code || "").trim();
  const pass = String(d.pass || d.password || d.two_fa || "").trim() || null;
  const phoneDigits = String(d.Number || d.number || numberParam).replace(/[^0-9]/g, "") || digits;

  if (!code) {
    return {
      ok: true,
      waiting: true,
      orderId: numberParam,
      orderStatus: "waiting",
      code: "",
      phoneNumber: phoneDigits,
      twoFactorPassword: pass,
      refunded: false,
    };
  }

  return {
    ok: true,
    waiting: false,
    orderId: numberParam,
    orderStatus: "completed",
    code,
    phoneNumber: phoneDigits,
    twoFactorPassword: pass,
    refunded: false,
  };
}

module.exports = {
  DEFAULT_BASE_URL,
  ISO_COUNTRY_META,
  isoToFlag,
  isTgLionProvider,
  isTgLionConfigured,
  getLastTgLionError,
  getBalance,
  getCountries,
  buyReadyNumber,
  getOrderStatus,
};
