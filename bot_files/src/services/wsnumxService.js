const axios = require("axios");
const { logBotError } = require("./errorLogger");
const { getAxiosNetworkOptions } = require("../utils/network");
const { ISO_COUNTRY_META, isoToFlag } = require("../constants/isoCountries");

const DEFAULT_BASE_URL = "https://wsnumx.com/api";
const CACHE_TTL_MS = 30 * 1000;

const wsnumxProxyUrl = String(process.env.SMS_PROXY_URL || process.env.HTTPS_PROXY || process.env.HTTP_PROXY || "").trim();
const wsnumxNetworkOptions = getAxiosNetworkOptions(wsnumxProxyUrl);

const countriesCache = new Map();
const lastErrorByKey = new Map();

function normalizeBaseUrl(rawUrl) {
  let clean = String(rawUrl || DEFAULT_BASE_URL).trim().replace(/\/+$/, "");
  if (!clean) clean = DEFAULT_BASE_URL;
  if (/^https?:\/\/(?:www\.)?wsnumx\.com$/i.test(clean)) {
    clean = `${clean}/api`;
  }
  return clean;
}

function getBaseConfig(provObj = null) {
  const baseUrl = normalizeBaseUrl(provObj?.baseUrl || process.env.WSNUMX_API_URL || DEFAULT_BASE_URL);
  const apiKey = String(provObj?.apiKey || process.env.WSNUMX_API_KEY || "").trim();
  const currency = String(provObj?.currency || process.env.WSNUMX_CURRENCY || "USD").trim().toUpperCase();
  return { baseUrl, apiKey, currency };
}

function isWsnumxProvider(provObj) {
  if (!provObj || typeof provObj !== "object") return false;
  const key = String(provObj.key || "").toLowerCase();
  const type = String(provObj.type || provObj.driver || "").toLowerCase();
  const url = String(provObj.baseUrl || provObj.url || "").toLowerCase();
  const name = String(provObj.name || "").toLowerCase();
  return (
    key.includes("wsnumx") ||
    type === "wsnumx" ||
    url.includes("wsnumx.com") ||
    name.includes("wsnum")
  );
}

function isWsnumxConfigured(provObj = null) {
  const cfg = getBaseConfig(provObj);
  return Boolean(cfg.apiKey && cfg.baseUrl);
}

function getLastWsnumxError(providerKey = "wa_wsnumx") {
  return lastErrorByKey.get(String(providerKey || "wa_wsnumx")) || "";
}

function sanitizePublicError(raw, apiKey = "", fallback = "تعذر الاتصال بمزود واتساب حالياً.") {
  let txt = String(raw || "").trim();
  if (!txt) return fallback;
  if (apiKey && apiKey.length >= 3) {
    txt = txt.split(apiKey).join("");
  }
  const cleaned = txt
    .replace(/https?:\/\/[^\s"'<>]+/gi, "")
    .replace(/wsnumx\.com|@?WSnumSaleBot/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (!cleaned || /<!doctype|<html|enotfound|econnrefused|etimedout/i.test(cleaned)) {
    return fallback;
  }
  return cleaned.slice(0, 160);
}

async function wsnumxRequest(method, endpoint, provObj = null, { params = null, data = null, timeoutMs = 15000 } = {}) {
  const cfg = getBaseConfig(provObj);
  const provKey = String(provObj?.key || "wa_wsnumx");

  if (!cfg.apiKey) {
    const msg = "مفتاح WSNUMX_API_KEY غير مضبوط.";
    lastErrorByKey.set(provKey, msg);
    return { ok: false, code: "MISSING_CONFIG", status: 0, message: msg };
  }

  const sub = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
  const url = `${cfg.baseUrl}${sub}`;

  try {
    const res = await axios({
      method,
      url,
      headers: {
        "X-API-Key": cfg.apiKey,
        Accept: "application/json",
        ...(data ? { "Content-Type": "application/json" } : {}),
        "User-Agent": "TopSIM-Bot/2.0",
      },
      params: params || undefined,
      data: data || undefined,
      timeout: timeoutMs,
      validateStatus: () => true,
      ...wsnumxNetworkOptions,
    });

    const body = res?.data;
    const isHtml = typeof body === "string" && /<!doctype|<html/i.test(body);
    if (isHtml || !body || typeof body !== "object") {
      const msg = sanitizePublicError(`HTTP ${res?.status || 0}`, cfg.apiKey);
      lastErrorByKey.set(provKey, msg);
      return { ok: false, code: "INVALID_RESPONSE", status: res?.status || 0, message: msg };
    }

    lastErrorByKey.delete(provKey);
    return { ok: true, status: res.status, data: body, cfg };
  } catch (err) {
    const isTimeout = err?.code === "ECONNABORTED" || /timeout/i.test(String(err?.message || ""));
    const msg = isTimeout ? "انتهت مهلة الاتصال بمزود واتساب." : "تعذر الاتصال بمزود واتساب حالياً.";
    lastErrorByKey.set(provKey, msg);
    logBotError(`wsnumxService.${sub}`, err, { providerKey: provKey });
    return { ok: false, code: isTimeout ? "TIMEOUT" : "NETWORK_ERROR", status: 0, message: msg };
  }
}

async function getBalance(provObj = null) {
  const res = await wsnumxRequest("GET", "/balance", provObj, { timeoutMs: 12000 });
  if (!res.ok) return res;
  if (res.status === 401 || res.status === 403) {
    return { ok: false, code: "UNAUTHORIZED", status: res.status, message: "مفتاح API غير صالح." };
  }
  if (res.status >= 400 || res.data?.ok === false) {
    const rawMsg = res.data?.error?.message || res.data?.message || `HTTP ${res.status}`;
    return { ok: false, code: "PROVIDER_ERROR", status: res.status, message: sanitizePublicError(rawMsg) };
  }
  const balance = Number(res.data?.balance ?? 0);
  return {
    ok: true,
    balance: Number.isFinite(balance) ? balance : 0,
    currency: "USD",
    userId: res.data?.user_id || null,
    raw: res.data,
  };
}

async function getCountries(provObj = null, { forceRefresh = false } = {}) {
  const provKey = String(provObj?.key || "wa_wsnumx");
  const cached = countriesCache.get(provKey);
  if (!forceRefresh && cached && Date.now() - cached.ts < CACHE_TTL_MS && cached.countries.length > 0) {
    return { ok: true, countries: cached.countries, fromCache: true };
  }

  const allEntries = [];
  let page = 1;
  let totalPages = 1;

  while (page <= totalPages && page <= 10) {
    const res = await wsnumxRequest("GET", "/countries", provObj, {
      params: { page, limit: 500 },
      timeoutMs: 15000,
    });
    if (!res.ok) {
      if (cached && cached.countries.length > 0) {
        return { ok: true, countries: cached.countries, fromCache: true, stale: true };
      }
      return { ok: false, countries: [], code: res.code, message: res.message };
    }
    if (res.status === 401 || res.status === 403) {
      return { ok: false, countries: [], code: "UNAUTHORIZED", message: "مفتاح API غير صالح." };
    }
    if (res.status >= 400 || res.data?.ok === false) {
      const rawMsg = res.data?.error?.message || res.data?.message || `HTTP ${res.status}`;
      return { ok: false, countries: [], code: "PROVIDER_ERROR", message: sanitizePublicError(rawMsg) };
    }

    const batch = Array.isArray(res.data?.countries) ? res.data.countries : [];
    allEntries.push(...batch);
    totalPages = Math.max(1, Math.min(10, Number(res.data?.total_pages || 1)));
    page += 1;
  }

  const list = allEntries
    .map((entry) => {
      if (!entry || typeof entry !== "object") return null;
      const iso = String(entry.country || entry.code || "").trim().toUpperCase();
      if (!/^[A-Z]{2}$/.test(iso)) return null;
      const count = Math.floor(Number(entry.count ?? entry.available ?? entry.qty ?? 0));
      const priceUsd = Number(entry.price ?? 0);
      if (!(count > 0) || !(priceUsd > 0)) return null;

      const meta = ISO_COUNTRY_META[iso] || {};
      return {
        id: iso,
        iso,
        dialCode: meta.dial || "",
        name: meta.ar || iso,
        nameEn: meta.en || iso,
        flag: isoToFlag(iso),
        priceUsd,
        available: count,
      };
    })
    .filter(Boolean);

  if (list.length > 0) {
    countriesCache.set(provKey, { ts: Date.now(), countries: list });
    return { ok: true, countries: list };
  }

  return { ok: false, countries: [], code: "EMPTY_LIST", message: "لا توجد أرقام واتساب متوفرة حالياً." };
}

async function buyReadyNumber(provObj = null, { countryIso, countryId } = {}) {
  const iso = String(countryIso || (/^[A-Za-z]{2}$/.test(String(countryId || "")) ? countryId : "")).trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(iso)) {
    return { ok: false, success: false, code: "INVALID_COUNTRY", message: "رمز الدولة غير صالح." };
  }

  const res = await wsnumxRequest("POST", "/buy", provObj, {
    data: { country: iso },
    timeoutMs: 22000,
  });
  if (!res.ok) {
    return { ok: false, success: false, code: res.code, message: res.message };
  }

  const d = res.data || {};
  if (res.status >= 400 || d.ok === false) {
    const rawMsg = d.error?.message || d.message || `HTTP ${res.status}`;
    let code = "PROVIDER_ERROR";
    if (res.status === 401 || res.status === 403) code = "UNAUTHORIZED";
    else if (res.status === 402 || /insufficient|balance/i.test(rawMsg)) code = "INSUFFICIENT_BALANCE";
    else if (res.status === 409 || /stock|available/i.test(rawMsg)) code = "OUT_OF_STOCK";
    else if (res.status === 400 || res.status === 404 || res.status === 422) code = "INVALID_COUNTRY";
    else if (res.status === 429) code = "RATE_LIMITED";
    return {
      ok: false,
      success: false,
      code,
      status: res.status,
      message: sanitizePublicError(rawMsg),
    };
  }

  const rawPhone = String(d.phone || "").trim();
  const phoneDigits = rawPhone.replace(/[^0-9]/g, "");
  const orderId = String(d.order_id || (phoneDigits ? `+${phoneDigits}` : "")).trim();
  if (!orderId || !phoneDigits) {
    return { ok: false, success: false, code: "INVALID_RESPONSE", message: "استجابة غير مكتملة من الخادم." };
  }

  return {
    ok: true,
    success: true,
    orderId,
    phoneNumber: phoneDigits,
    rawPhone: rawPhone.startsWith("+") ? rawPhone : `+${phoneDigits}`,
    status: "waiting",
    costUsd: Number(d.price || 0) || 0,
    walletBalance: d.balance !== undefined ? Number(d.balance) : null,
    twoFactorPassword: null,
  };
}

async function getOrderStatus(phoneOrOrder, provObj = null, { rawPhone = "" } = {}) {
  const candidate = String(rawPhone || phoneOrOrder || "").trim();
  const digits = candidate.replace(/[^0-9]/g, "");
  if (!digits) {
    return { ok: false, code: "INVALID_PHONE", message: "رقم الهاتف غير صالح لفحص الكود." };
  }
  const phoneE164 = candidate.startsWith("+") ? candidate : `+${digits}`;

  const res = await wsnumxRequest("GET", "/code", provObj, {
    params: { phone: phoneE164 },
    timeoutMs: 15000,
  });
  if (!res.ok) {
    return { ok: false, code: res.code, message: res.message };
  }

  const d = res.data || {};
  const errStatus = Number(d?.error?.status_code || res.status || 0);

  if (res.status === 410 || errStatus === 410 || String(d.status || "").toLowerCase() === "refunded") {
    return {
      ok: true,
      waiting: false,
      orderStatus: "refunded",
      refunded: true,
      code: "",
      phoneNumber: digits,
      twoFactorPassword: null,
    };
  }

  if (res.status === 202 || String(d.status || "").toLowerCase() === "pending" || (res.status === 200 && d.ok && !d.code)) {
    return {
      ok: true,
      waiting: true,
      orderStatus: "waiting",
      refunded: false,
      code: "",
      phoneNumber: digits,
      twoFactorPassword: null,
    };
  }

  if (res.status >= 200 && res.status < 300 && d.ok && d.code) {
    return {
      ok: true,
      waiting: false,
      orderStatus: "completed",
      refunded: false,
      code: String(d.code).trim(),
      orderId: String(d.order_id || ""),
      phoneNumber: String(d.phone || phoneE164).replace(/[^0-9]/g, "") || digits,
      twoFactorPassword: null,
    };
  }

  const rawMsg = d.error?.message || d.message || `HTTP ${res.status}`;
  return {
    ok: false,
    code: res.status === 401 || res.status === 403 ? "UNAUTHORIZED" : "PROVIDER_ERROR",
    message: sanitizePublicError(rawMsg),
  };
}

module.exports = {
  DEFAULT_BASE_URL,
  isWsnumxProvider,
  isWsnumxConfigured,
  getLastWsnumxError,
  getBalance,
  getCountries,
  buyReadyNumber,
  getOrderStatus,
};
