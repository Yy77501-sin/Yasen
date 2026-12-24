const axios = require("axios");
const crypto = require("crypto");
const { getAxiosNetworkOptions } = require("../utils/network");
const { logBotError } = require("./errorLogger");

const REQUEST_TIMEOUT_MS = 15000;
const COUNTRIES_CACHE_TTL_MS = 30 * 1000;
const INFO_CACHE_TTL_MS = 15 * 1000;
const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) TopSIM/1.0";

const countriesCache = new Map();
const infoCache = new Map();
const inflightInfo = new Map();
const rateLimitUntil = new Map();
const lastStormErrors = new Map();

function redactKey(text, apiKey = "") {
  let out = String(text || "");
  const k = String(apiKey || "").trim();
  if (k && k.length >= 4) {
    out = out.split(k).join("***");
  }
  return out.replace(/(api_key|key|token)=([^&\s]+)/gi, "$1=***");
}

function getLastStormError(providerKey = "") {
  return lastStormErrors.get(String(providerKey || "")) || "";
}

function normalizeStormUrl(rawUrl) {
  let u = String(rawUrl || "").trim();
  if (!u) return "";
  if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
  // Ensure trailing slash for /api/v2/ so POST doesn't 301-redirect into GET
  if (/\/api\/v2$/i.test(u)) return `${u}/`;
  return u;
}

function isStormProvider(provider) {
  if (!provider || typeof provider !== "object") return false;
  const key = String(provider.key || provider.id || "").toLowerCase();
  const url = String(provider.baseUrl || provider.url || "").toLowerCase();
  const name = String(provider.name || "").toLowerCase();
  return (
    key.includes("storm") ||
    url.includes("plluspro.com") ||
    name.includes("storm") ||
    name.includes("ستورم") ||
    name.includes("vwlbot")
  );
}

function getKeyHash(apiKey) {
  return crypto.createHash("sha256").update(String(apiKey || "").trim()).digest("hex").slice(0, 12);
}

function extractStormError(err, apiKey = "") {
  const status = err?.response?.status;
  const data = err?.response?.data;
  if (data && typeof data === "object") {
    const code = data.error || "";
    const msg = data.message || "";
    const retryAfter = err?.response?.headers?.["retry-after"] || data.retry_after || "";
    return {
      status,
      code: String(code || "").trim(),
      message: redactKey(msg || code || err.message, apiKey),
      retryAfter: Number(retryAfter) || 0,
      raw: data,
    };
  }
  let text = typeof data === "string" ? data.trim() : "";
  if (text.startsWith("<")) text = "(HTML error page)";
  return {
    status,
    code: status ? `HTTP_${status}` : "NETWORK_ERROR",
    message: redactKey(text || err?.message || "Unknown error", apiKey).slice(0, 160),
    retryAfter: Number(err?.response?.headers?.["retry-after"]) || 0,
    raw: data || null,
  };
}

async function stormPost(provider, params, options = {}) {
  const url = normalizeStormUrl(provider?.baseUrl || provider?.url);
  const apiKey = String(provider?.apiKey || provider?.key || "").trim();
  const providerKey = String(provider?.key || provider?.id || "storm");

  if (!url || !apiKey) {
    return { ok: false, status: 0, code: "MISSING_CREDENTIALS", message: "Missing STORM URL or API key" };
  }

  const originKey = `${url.toLowerCase()}::${getKeyHash(apiKey)}`;
  const cool = rateLimitUntil.get(originKey) || 0;
  if (cool > Date.now() && !options.ignoreCooldown) {
    const secs = Math.max(1, Math.ceil((cool - Date.now()) / 1000));
    const msg = `HTTP 429: يرجى الانتظار ${secs} ثانية (حد الطلبات 60/دقيقة)`;
    lastStormErrors.set(providerKey, msg);
    return { ok: false, status: 429, code: "RATE_LIMITED", message: msg, retryAfter: secs };
  }

  const proxyUrl = String(process.env.SMS_PROXY_URL || process.env.SMM_PROXY_URL || process.env.HTTPS_PROXY || process.env.HTTP_PROXY || "").trim();
  const body = new URLSearchParams();
  body.append(options.authParam || "api_key", apiKey);
  for (const [k, v] of Object.entries(params || {})) {
    if (v !== undefined && v !== null && v !== "") {
      body.append(k, String(v));
    }
  }

  try {
    const res = await axios.post(url, body.toString(), {
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
        "User-Agent": USER_AGENT,
      },
      timeout: options.timeoutMs || REQUEST_TIMEOUT_MS,
      ...getAxiosNetworkOptions(proxyUrl),
    });

    const data = res?.data;
    if (data && data.success === false) {
      const code = String(data.error || "API_ERROR").trim();
      const message = redactKey(data.message || code, apiKey);
      lastStormErrors.set(providerKey, `${code}: ${message}`);
      return { ok: false, status: res.status, code, message, raw: data };
    }
    if (data && data.error && !data.success) {
      const code = String(data.error || "API_ERROR").trim();
      const message = redactKey(data.message || code, apiKey);
      lastStormErrors.set(providerKey, `${code}: ${message}`);
      return { ok: false, status: res.status, code, message, raw: data };
    }

    lastStormErrors.delete(providerKey);
    return { ok: true, status: res.status, data };
  } catch (err) {
    const info = extractStormError(err, apiKey);
    if (info.status === 429 || info.code === "RATE_LIMITED") {
      const waitSec = Math.max(10, Math.min(120, info.retryAfter || 30));
      rateLimitUntil.set(originKey, Date.now() + waitSec * 1000);
    }
    const errText = `${info.status ? `HTTP ${info.status}: ` : ""}${info.code}${info.message && info.message !== info.code ? ` - ${info.message}` : ""}`;
    lastStormErrors.set(providerKey, errText);
    logBotError(`stormService.${params?.action || "post"}`, new Error(errText), { providerKey, status: info.status, code: info.code });
    return { ok: false, ...info, formattedError: errText };
  }
}

/**
 * Call action=numbers_info (coalesced + 15s cached so WA & TG checks make only 1 request!)
 */
async function getNumbersInfo(provider, options = {}) {
  const url = normalizeStormUrl(provider?.baseUrl || provider?.url);
  const apiKey = String(provider?.apiKey || provider?.key || "").trim();
  if (!url || !apiKey) {
    return { ok: false, code: "MISSING_CREDENTIALS", message: "مفتاح أو رابط ستورم مفقود" };
  }

  const cacheKey = `${url.toLowerCase()}::${getKeyHash(apiKey)}`;
  const cached = infoCache.get(cacheKey);
  if (!options.forceRefresh && cached && Date.now() - cached.at < INFO_CACHE_TTL_MS) {
    return cached.res;
  }

  let p = inflightInfo.get(cacheKey);
  if (!p) {
    p = stormPost(provider, { action: "numbers_info" });
    inflightInfo.set(cacheKey, p);
    p.finally(() => inflightInfo.delete(cacheKey));
  }

  const res = await p;
  infoCache.set(cacheKey, { at: Date.now(), res });
  return res;
}

/**
 * Fetch live countries list for WhatsApp (wa_countries) or Telegram (tg_countries)
 */
async function getCountries(serviceCode, provider, options = {}) {
  const action = serviceCode === "wa" ? "wa_countries" : "tg_countries";
  const url = normalizeStormUrl(provider?.baseUrl || provider?.url);
  const apiKey = String(provider?.apiKey || provider?.key || "").trim();
  const cacheKey = `${action}::${url.toLowerCase()}::${getKeyHash(apiKey)}`;

  const cached = countriesCache.get(cacheKey);
  if (!options.forceRefresh && cached && Date.now() - cached.at < COUNTRIES_CACHE_TTL_MS) {
    return cached.data;
  }

  const res = await stormPost(provider, { action });
  if (!res.ok || !Array.isArray(res.data?.countries)) {
    return { ok: false, code: res.code, message: res.message || res.formattedError || "تعذر جلب الدول من ستورم", countries: [] };
  }

  const normalized = {
    ok: true,
    service: res.data.service || (serviceCode === "wa" ? "whatsapp" : "telegram"),
    currency: String(res.data.currency || "USD").toUpperCase(),
    codeWaitMinutes: Number(res.data.code_wait_minutes || 25),
    countries: res.data.countries
      .map((c) => {
        const id = String(c.country_id ?? c.id ?? "").trim();
        const priceUsd = Number(c.price_usd ?? 0);
        const available = Math.floor(Number(c.available ?? 0));
        if (!id || !(priceUsd > 0) || !(available > 0)) return null;
        return {
          id,
          name: String(c.name || `دولة ${id}`).trim(),
          flag: String(c.flag || "🌍").trim(),
          iso: String(c.iso || "").trim().toUpperCase(),
          dialCode: String(c.dial_code || "").replace(/[^0-9]/g, ""),
          priceUsd,
          available,
        };
      })
      .filter(Boolean),
  };

  countriesCache.set(cacheKey, { at: Date.now(), data: normalized });
  return normalized;
}

/**
 * Buy a WhatsApp (wa_buy) or Telegram (tg_buy) ready number with idempotent client_ref & strict max_price!
 */
async function buyNumber(serviceCode, provider, { countryId, maxPriceUsd, clientRef }) {
  const action = serviceCode === "wa" ? "wa_buy" : "tg_buy";
  const safeRef = String(clientRef || `topsim_${serviceCode}_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`)
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 64);

  const params = {
    action,
    country_id: String(countryId),
    client_ref: safeRef,
  };
  if (Number.isFinite(Number(maxPriceUsd)) && Number(maxPriceUsd) > 0) {
    params.max_price = Number(Number(maxPriceUsd).toFixed(4));
  }

  const res = await stormPost(provider, params, { timeoutMs: 25000 });
  if (!res.ok) {
    return {
      ok: false,
      code: res.code,
      status: res.status,
      message: res.message || res.formattedError,
      raw: res.raw,
    };
  }

  const d = res.data || {};
  return {
    ok: true,
    orderId: String(d.order_id ?? d.order_number ?? ""),
    orderNumber: d.order_number || null,
    phoneNumber: String(d.phone_number || "").replace(/[^0-9]/g, ""),
    priceUsd: Number(d.price_usd || 0),
    status: String(d.status || (serviceCode === "wa" ? "pending" : "waiting")).toLowerCase(),
    code: d.code || null,
    twoFactorPassword: d.two_factor_password || null,
    canCancel: Boolean(d.can_cancel),
    secondsLeft: Number(d.seconds_left || 0),
    expiresAt: d.expires_at || null,
    balanceUsd: d.balance_usd !== undefined ? Number(d.balance_usd) : null,
    duplicate: Boolean(d.duplicate),
    clientRef: safeRef,
    raw: d,
  };
}

/**
 * Poll status/code for WhatsApp (wa_status) or Telegram (tg_code)
 */
async function checkOrderStatus(serviceCode, provider, orderId) {
  const action = serviceCode === "wa" ? "wa_status" : "tg_code";
  const res = await stormPost(provider, {
    action,
    order_id: String(orderId),
  });
  if (!res.ok) {
    return { ok: false, code: res.code, status: res.status, message: res.message, retryAfter: res.retryAfter || 0 };
  }
  const d = res.data || {};
  return {
    ok: true,
    orderId: String(d.order_id ?? orderId),
    orderNumber: d.order_number || null,
    phoneNumber: String(d.phone_number || "").replace(/[^0-9]/g, ""),
    orderStatus: String(d.status || "").toLowerCase(),
    code: d.code ? String(d.code).trim() : null,
    twoFactorPassword: d.two_factor_password ? String(d.two_factor_password) : null,
    refunded: Boolean(d.refunded),
    canCancel: Boolean(d.can_cancel),
    secondsLeft: d.seconds_left !== undefined && d.seconds_left !== null ? Number(d.seconds_left) : null,
    retryAfter: Number(d.retry_after || 0),
    raw: d,
  };
}

/**
 * Cancel WhatsApp order (wa_cancel — allowed only after timeout; server guarantees refund safety)
 */
async function cancelWaOrder(provider, orderId) {
  const res = await stormPost(provider, {
    action: "wa_cancel",
    order_id: String(orderId),
  });
  if (!res.ok) {
    return {
      ok: false,
      code: res.code,
      status: res.status,
      message: res.message,
      secondsLeft: Number(res.raw?.seconds_left || 0),
      raw: res.raw,
    };
  }
  const d = res.data || {};
  return {
    ok: true,
    orderStatus: String(d.status || "").toLowerCase(),
    code: d.code ? String(d.code).trim() : null,
    refunded: Boolean(d.refunded),
    balanceUsd: d.balance_usd !== undefined ? Number(d.balance_usd) : null,
    raw: d,
  };
}

/**
 * Logout Telegram session (tg_logout)
 */
async function logoutTgOrder(provider, orderId) {
  const res = await stormPost(provider, {
    action: "tg_logout",
    order_id: String(orderId),
  });
  if (!res.ok) {
    return { ok: false, code: res.code, message: res.message };
  }
  return { ok: true, orderStatus: String(res.data?.status || "logged_out").toLowerCase(), raw: res.data };
}

module.exports = {
  normalizeStormUrl,
  isStormProvider,
  getLastStormError,
  getNumbersInfo,
  getCountries,
  buyNumber,
  checkOrderStatus,
  cancelWaOrder,
  logoutTgOrder,
};
