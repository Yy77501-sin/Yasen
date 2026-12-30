const axios = require("axios");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { DATA_DIR } = require("../config");
const { logBotError } = require("./errorLogger");

const CACHE_FILE = path.join(DATA_DIR, "tgstorex-cache.json");
const DEFAULT_TIMEOUT_MS = 20000;
const CATALOG_TTL_MS = 5 * 60 * 1000;

let memCatalog = { ts: 0, items: [] };
let memCountries = { ts: 0, list: [] };
let lastSafeError = "";
let lastDiagnostic = {
  configured: false,
  status: "idle",
  workingBase: "",
  workingEndpoint: "",
  authMode: "",
  httpStatus: 0,
  countriesCount: 0,
  servicesCount: 0,
  lastError: "",
  attempts: [],
  checkedAt: null,
};
let workingProbeCache = {
  base: "",
  authMode: "",
  countriesPath: "",
  servicesPath: "",
  balancePath: "",
  ts: 0,
};
const PROBE_CACHE_TTL_MS = 15 * 60 * 1000;

function getBaseConfig(provObj = null) {
  const apiUrl = String(provObj?.apiUrl || process.env.TGSTOREX_API_URL || "https://tgstorex.com/api")
    .trim()
    .replace(/\/+$/, "");
  const v1Url = String(provObj?.baseUrl || provObj?.v1Url || process.env.TGSTOREX_API_V1_URL || "https://tgstorex.com/api/v1")
    .trim()
    .replace(/\/+$/, "");
  const apiKey = String(provObj?.apiKey || process.env.TGSTOREX_API_KEY || "").trim();
  const currency = String(provObj?.currency || process.env.TGSTOREX_CURRENCY || "USD").trim().toUpperCase();
  const authMode = String(provObj?.authMode || process.env.TGSTOREX_AUTH_MODE || "bearer").trim().toLowerCase();
  const marginPercent = Math.max(
    0,
    Number(provObj?.profitMarginPercent ?? process.env.TGSTOREX_PROFIT_MARGIN_PERCENT ?? 25)
  );
  const paths = {
    balance: String(process.env.TGSTOREX_BALANCE_PATH || "/balance").trim(),
    services: String(process.env.TGSTOREX_SERVICES_PATH || "/services").trim(),
    order: String(process.env.TGSTOREX_ORDER_PATH || "/orders").trim(),
    status: String(process.env.TGSTOREX_STATUS_PATH || "/orders").trim(),
    countries: String(process.env.TGSTOREX_COUNTRIES_PATH || "/numbers/countries").trim(),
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

function getCandidateBases(cfg) {
  const list = [];
  if (workingProbeCache.base && Date.now() - workingProbeCache.ts < PROBE_CACHE_TTL_MS) {
    list.push(workingProbeCache.base);
  }
  for (const b of [cfg.v1Url, cfg.apiUrl]) {
    const clean = String(b || "").trim().replace(/\/+$/, "");
    if (clean && !list.includes(clean)) list.push(clean);
  }
  return list;
}

function getCandidateAuthModes(cfg) {
  const list = [];
  if (workingProbeCache.authMode && Date.now() - workingProbeCache.ts < PROBE_CACHE_TTL_MS) {
    list.push(workingProbeCache.authMode);
  }
  for (const m of [cfg.authMode, "bearer", "x-api-key", "param"]) {
    const clean = String(m || "").trim().toLowerCase();
    if (clean && !list.includes(clean)) list.push(clean);
  }
  return list;
}

function isTgstorexConfigured(provObj = null) {
  const cfg = getBaseConfig(provObj);
  return Boolean(cfg.apiKey && (cfg.v1Url || cfg.apiUrl));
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
    .replace(/\b(tg\s*store\s*x|tgstorex|smmtigers|storm|vwlbot)\b/gi, "")
    .replace(/(bearer\s+|api[_-]?key[\s:=]+|key[\s:=]+)[a-z0-9._-]+/gi, "")
    .replace(/[a-z0-9_-]{24,}/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (!cleaned || cleaned.length < 3 || /(enotfound|econnrefused|etimedout|socket|axios|status code)/i.test(cleaned)) {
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

async function tgstorexRequest(method, subPath, { params = null, data = null, provObj = null, idempotencyKey = "", useRootApi = false, baseOverride = "", authModeOverride = "", timeout = DEFAULT_TIMEOUT_MS } = {}) {
  const cfg = getBaseConfig(provObj);
  if (!cfg.apiKey) {
    lastSafeError = "مفتاح API غير مضبوط (أضف TGSTOREX_API_KEY في الإعدادات).";
    updateDiagnostic({ configured: false, status: "missing_key", lastError: lastSafeError });
    return { ok: false, code: "MISSING_CONFIG", message: lastSafeError };
  }

  const effectiveAuth = String(authModeOverride || workingProbeCache.authMode || cfg.authMode || "bearer").toLowerCase();
  const base = baseOverride || (useRootApi ? cfg.apiUrl : (workingProbeCache.base || cfg.v1Url));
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
    const hasExplicitFail = body && typeof body === "object" && (body.ok === false || body.success === false || (body.error && !body.order && !body.order_id && !body.id));

    if (okStatus && !isHtml && !hasExplicitFail) {
      lastSafeError = "";
      updateDiagnostic({
        configured: true,
        status: "ok",
        workingBase: base,
        workingEndpoint: subPath,
        authMode: effectiveAuth,
        httpStatus: res.status,
        lastError: "",
      });
      return { ok: true, status: res.status, data: body, base, path: subPath, authMode: effectiveAuth };
    }

    const rawErr = isHtml
      ? `html_response_${res.status}`
      : (body && typeof body === "object" ? (body.message || body.error || body.detail) : "") || `http_${res.status}`;
    const safeMsg = sanitizeTgstorexPublicError(rawErr, `خطأ من الخادم (HTTP ${res.status})`);
    lastSafeError = safeMsg;

    let code = "PROVIDER_ERROR";
    if (isHtml) code = "NOT_FOUND";
    else if (res.status === 401 || res.status === 403) code = "UNAUTHORIZED";
    else if (res.status === 404) code = "NOT_FOUND";
    else if (res.status === 429) code = "RATE_LIMITED";
    else if (/balance|funds|credit|رصيد/i.test(String(rawErr))) code = "INSUFFICIENT_BALANCE";
    else if (/stock|empty|unavailable|نفد|غير متوفر/i.test(String(rawErr))) code = "OUT_OF_STOCK";
    else if (/price|changed/i.test(String(rawErr))) code = "PRICE_CHANGED";

    logBotError("tgstorex.http", new Error(`HTTP ${res.status} (${code})`), { method, path: subPath, authMode: effectiveAuth });
    updateDiagnostic({
      configured: true,
      status: code.toLowerCase(),
      httpStatus: res.status,
      authMode: effectiveAuth,
      lastError: `HTTP ${res.status} @ ${subPath} (${effectiveAuth})`,
    });
    return { ok: false, status: res.status, code, message: safeMsg };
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

async function probeGetEndpoint(candidatePaths, { params = null, provObj = null, timeout = 12000, cacheKey = "" } = {}) {
  const cfg = getBaseConfig(provObj);
  if (!cfg.apiKey) {
    return { ok: false, code: "MISSING_CONFIG", message: "مفتاح API غير مضبوط." };
  }
  const bases = getCandidateBases(cfg);
  const authModes = getCandidateAuthModes(cfg);
  const uniquePaths = [];
  if (cacheKey && workingProbeCache[cacheKey] && Date.now() - workingProbeCache.ts < PROBE_CACHE_TTL_MS) {
    uniquePaths.push(workingProbeCache[cacheKey]);
  }
  for (const p of candidatePaths) {
    const clean = String(p || "").trim();
    if (clean && !uniquePaths.includes(clean)) uniquePaths.push(clean);
  }

  let lastRes = { ok: false, code: "NOT_FOUND", message: "لم يتم العثور على مسار صالح." };
  let priorityErr = null;
  const attempts = [];
  for (const base of bases) {
    for (const p of uniquePaths) {
      for (const mode of authModes) {
        const res = await tgstorexRequest("GET", p, {
          params,
          provObj,
          baseOverride: base,
          authModeOverride: mode,
          timeout,
        });
        attempts.push({ path: `${base}${p}`, authMode: mode, status: res.status || 0, code: res.code || "OK" });
        if (res.ok) {
          workingProbeCache = {
            ...workingProbeCache,
            base,
            authMode: mode,
            ...(cacheKey ? { [cacheKey]: p } : {}),
            ts: Date.now(),
          };
          updateDiagnostic({ attempts: attempts.slice(-12) });
          return { ...res, attempts };
        }
        lastRes = res;
        // Preserve actionable non-404 responses (401/403/405/422) so a trailing 404 never hides them
        if (!priorityErr && res.code !== "NOT_FOUND") {
          priorityErr = { ...res, failedUrl: `${base}${p}` };
        }
        // If 404 or HTML, no point trying other auth modes on the same missing path
        if (res.code === "NOT_FOUND") break;
        // If timeout/network error, abort remaining probes quickly
        if (res.code === "TIMEOUT" || res.code === "NETWORK_ERROR") {
          updateDiagnostic({ attempts: attempts.slice(-12) });
          return { ...res, attempts };
        }
      }
    }
  }
  const finalErr = priorityErr || lastRes;
  const summary = attempts
    .slice(0, 6)
    .map((a) => `${a.path.replace(/^https?:\/\/[^/]+/, "")} -> ${a.status || a.code}`)
    .join(" | ");
  const friendlyMsg = priorityErr
    ? `${priorityErr.message} (HTTP ${priorityErr.status || priorityErr.code})`
    : `لم تتطابق مسارات المزود التلقائية (404). اضبط TGSTOREX_SERVICES_PATH / TGSTOREX_COUNTRIES_PATH حسب مستندات API.`;
  lastSafeError = friendlyMsg;
  updateDiagnostic({
    attempts: attempts.slice(-12),
    lastError: `${friendlyMsg}${summary ? ` [${summary}]` : ""}`.slice(0, 320),
  });
  return { ...finalErr, message: friendlyMsg, attempts };
}

function detectServiceCategory(item = {}) {
  const hay = `${item.category || ""} ${item.type || ""} ${item.service_type || ""} ${item.group || ""} ${item.name || ""} ${item.title || ""}`.toLowerCase();
  if (/(star|نجوم|xtr)/i.test(hay)) return "stars";
  if (/(premium|بريميوم|tg.?prem)/i.test(hay)) return "premium";
  if (/(ready|number|account|رقم|أرقام|حساب|telegram.?num|otp|sms)/i.test(hay)) return "tg_ready";
  return "game_topup";
}

function normalizeServiceItem(raw, idx = 0) {
  const priceRaw = Number(raw?.price_usd ?? raw?.price ?? raw?.rate ?? raw?.cost ?? 0);
  const id = String(raw?.id ?? raw?.service_id ?? raw?.service ?? raw?.code ?? `svc_${idx}`).trim();
  const name = String(raw?.name ?? raw?.title ?? raw?.label ?? id).trim();
  const category = detectServiceCategory(raw);
  return {
    id,
    name: sanitizeTgstorexPublicError(name, name),
    category,
    priceUsd: Number.isFinite(priceRaw) && priceRaw > 0 ? priceRaw : 0,
    currency: String(raw?.currency || "USD").trim().toUpperCase(),
    min: Math.max(1, Number(raw?.min || raw?.min_quantity || 1)),
    max: Math.max(1, Number(raw?.max || raw?.max_quantity || 100000)),
    stock: raw?.stock !== undefined ? Number(raw.stock) : (raw?.available !== undefined ? Number(raw.available) : null),
    countryCode: String(raw?.country_code || raw?.iso || "").trim().toUpperCase(),
    countryName: String(raw?.country_name || raw?.country || "").trim(),
    dialCode: String(raw?.dial_code || "").replace(/[^0-9]/g, ""),
    flag: String(raw?.flag || "🌍").trim(),
    months: Number(raw?.months || raw?.duration_months || 0) || null,
    enabled: raw?.enabled !== false && raw?.active !== false,
    rawMeta: {
      requiresZone: Boolean(raw?.requires_zone || raw?.requires_server || raw?.zone_id),
    },
  };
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

async function checkBalance(provObj = null) {
  const cfg = getBaseConfig(provObj);
  const res = await probeGetEndpoint(
    [cfg.paths.balance, "/balance", "/account/balance", "/me", "/profile"],
    { provObj, timeout: 12000, cacheKey: "balancePath" }
  );
  if (!res.ok) return { ok: false, success: false, error: res.code, message: res.message };
  const payload = res.data?.data || res.data || {};
  const balance = Number(payload.balance ?? payload.amount ?? payload.credit ?? 0);
  const currency = String(payload.currency || cfg.currency || "USD").toUpperCase();
  return { ok: true, success: true, balance: Number.isFinite(balance) ? balance : 0, currency };
}

function extractRawArray(data, keys = []) {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== "object") return [];
  for (const k of [...keys, "items", "results", "list", "data"]) {
    if (Array.isArray(data[k])) return data[k];
    if (data[k] && typeof data[k] === "object" && Array.isArray(data[k].items)) return data[k].items;
    if (data[k] && typeof data[k] === "object" && Array.isArray(data[k].list)) return data[k].list;
  }
  // Some APIs return an object map keyed by country/service id
  const inner = data.countries || data.services || data.products || data.data;
  if (inner && typeof inner === "object" && !Array.isArray(inner)) {
    const entries = Object.entries(inner)
      .filter(([, v]) => v && typeof v === "object")
      .map(([k, v]) => ({ id: v.id ?? v.country_id ?? v.code ?? k, ...v }));
    if (entries.length > 0) return entries;
  }
  return [];
}

async function fetchServicesCatalog({ forceRefresh = false, category = null, provObj = null } = {}) {
  const cfg = getBaseConfig(provObj);
  if (!forceRefresh && memCatalog.items.length > 0 && Date.now() - memCatalog.ts < CATALOG_TTL_MS) {
    return category ? memCatalog.items.filter((x) => x.category === category) : memCatalog.items;
  }

  if (!cfg.apiKey) {
    const cached = loadDiskCache();
    return category ? cached.filter((x) => x.category === category) : cached;
  }

  const res = await probeGetEndpoint(
    [cfg.paths.services, "/services", "/products", "/catalog"],
    { provObj, timeout: 14000, cacheKey: "servicesPath" }
  );
  if (res.ok) {
    const rawList = extractRawArray(res.data, ["services", "products", "catalog", "accounts"]);
    const normalized = rawList.map((item, idx) => normalizeServiceItem(item, idx)).filter((x) => x.id);
    updateDiagnostic({ servicesCount: normalized.length });
    if (normalized.length > 0) {
      memCatalog = { ts: Date.now(), items: normalized };
      saveDiskCache(normalized);
      return category ? normalized.filter((x) => x.category === category) : normalized;
    }
  }

  const fallback = memCatalog.items.length ? memCatalog.items : loadDiskCache();
  return category ? fallback.filter((x) => x.category === category) : fallback;
}

async function getReadyCountries(serviceCode = "tg", provObj = null, { forceRefresh = false } = {}) {
  if (serviceCode !== "tg") {
    return { ok: false, countries: [], code: "UNSUPPORTED_SERVICE" };
  }
  const cfg = getBaseConfig(provObj);
  if (!cfg.apiKey) {
    lastSafeError = "مفتاح API غير مضبوط (TGSTOREX_API_KEY).";
    updateDiagnostic({ configured: false, status: "missing_key", countriesCount: 0, lastError: lastSafeError });
    return { ok: false, countries: [], code: "MISSING_CONFIG", message: lastSafeError };
  }
  if (!forceRefresh && memCountries.list.length > 0 && Date.now() - memCountries.ts < 60 * 1000) {
    return { ok: true, countries: memCountries.list };
  }

  const res = await probeGetEndpoint(
    [
      cfg.paths.countries,
      "/numbers/countries",
      "/countries",
      "/telegram/countries",
      "/ready/countries",
      "/accounts/countries",
    ],
    { provObj, params: { service: "tg" }, timeout: 12000, cacheKey: "countriesPath" }
  );
  let list = [];
  if (res.ok) {
    const rawArr = extractRawArray(res.data, ["countries", "numbers", "accounts", "services"]);
    list = rawArr
      .map((c) => {
        const priceUsd = Number(c?.price_usd ?? c?.price ?? c?.cost ?? c?.rate ?? 0);
        const rawAvail = c?.available ?? c?.stock ?? c?.count ?? c?.qty ?? c?.quantity;
        const available = rawAvail !== undefined ? Number(rawAvail) : 10;
        const id = String(c?.country_id ?? c?.id ?? c?.code ?? c?.iso ?? "").trim();
        if (!id || !(priceUsd > 0)) return null;
        return {
          id,
          iso: String(c?.iso ?? c?.country_code ?? "").trim().toUpperCase(),
          dialCode: String(c?.dial_code ?? c?.phone_code ?? "").replace(/[^0-9]/g, ""),
          name: sanitizeTgstorexPublicError(c?.name_ar || c?.name || c?.country_name || c?.title || `دولة ${id}`, `دولة ${id}`),
          flag: String(c?.flag || "🌍").trim(),
          priceUsd,
          available: Number.isFinite(available) ? available : 0,
        };
      })
      .filter((c) => c && c.available > 0);
  }

  if (!list.length) {
    const catalog = await fetchServicesCatalog({ forceRefresh, category: "tg_ready", provObj });
    list = catalog
      .filter((s) => s.enabled && s.priceUsd > 0 && (s.stock === null || s.stock > 0))
      .map((s) => ({
        id: s.id,
        iso: s.countryCode,
        dialCode: s.dialCode,
        name: s.countryName || s.name,
        flag: s.flag || "🌍",
        priceUsd: s.priceUsd,
        available: s.stock !== null ? s.stock : 10,
      }));
  }

  updateDiagnostic({ countriesCount: list.length });
  if (list.length > 0) {
    memCountries = { ts: Date.now(), list };
    return { ok: true, countries: list };
  }
  if (!lastSafeError) {
    lastSafeError = "تم الاتصال ولكن لم يرجع الخادم أي أرقام تيليجرام متوفرة.";
  }
  return { ok: false, countries: [], code: res.code || "EMPTY_LIST", message: res.message || lastSafeError };
}

async function diagnoseTgstorex(provObj = null) {
  const cfg = getBaseConfig(provObj);
  if (!cfg.apiKey) {
    const diag = {
      configured: false,
      status: "missing_key",
      workingBase: "",
      workingEndpoint: "",
      authMode: "",
      countriesCount: 0,
      servicesCount: 0,
      lastError: "TGSTOREX_API_KEY is not set in environment or provider config",
      checkedAt: new Date().toISOString(),
    };
    updateDiagnostic(diag);
    return diag;
  }
  const countriesRes = await getReadyCountries("tg", provObj, { forceRefresh: true });
  const catalog = await fetchServicesCatalog({ forceRefresh: true, provObj });
  return {
    configured: true,
    status: countriesRes.ok ? "ok" : (countriesRes.code || "error").toLowerCase(),
    workingBase: lastDiagnostic.workingBase || "",
    workingEndpoint: lastDiagnostic.workingEndpoint || "",
    authMode: lastDiagnostic.authMode || "",
    httpStatus: lastDiagnostic.httpStatus || 0,
    countriesCount: Array.isArray(countriesRes.countries) ? countriesRes.countries.length : 0,
    servicesCount: Array.isArray(catalog) ? catalog.length : 0,
    lastError: countriesRes.ok ? "" : (countriesRes.message || lastDiagnostic.lastError || ""),
    checkedAt: new Date().toISOString(),
  };
}

function extractOrderResult(resData) {
  const d = resData?.data || resData || {};
  const orderId = String(d.order_id ?? d.orderId ?? d.order ?? d.id ?? "").trim();
  const status = String(d.status || (orderId ? "processing" : "unknown")).toLowerCase();
  const code = String(d.code ?? d.otp ?? d.sms_code ?? "").trim();
  const phoneNumber = String(d.phone ?? d.phone_number ?? d.number ?? "").replace(/[^0-9]/g, "");
  const twoFactorPassword = d.two_fa || d.password || d.twoFactorPassword || null;
  const deliveryData = d.delivery || d.credentials || d.token || null;
  const costUsd = Number(d.cost_usd ?? d.cost ?? d.price ?? 0);
  return {
    orderId,
    status,
    code,
    phoneNumber,
    twoFactorPassword,
    deliveryData,
    costUsd: Number.isFinite(costUsd) ? costUsd : 0,
  };
}

async function createUnifiedOrder({ category, serviceId = "", params = {}, provObj = null, idempotencyKey = "" }) {
  const cfg = getBaseConfig(provObj);
  const idem = String(idempotencyKey || makeIdempotencyKey(`ts_${category || "ord"}`)).trim();
  const body = {
    category: String(category || "").trim(),
    ...(serviceId ? { service_id: String(serviceId) } : {}),
    client_order_id: idem,
    ...params,
  };

  const res = await tgstorexRequest("POST", cfg.paths.order, {
    data: body,
    provObj,
    idempotencyKey: idem,
    timeout: 22000,
  });

  if (!res.ok) {
    return {
      ok: false,
      success: false,
      code: res.code,
      message: res.message,
      idempotencyKey: idem,
    };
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

  return {
    ok: true,
    success: true,
    ...parsed,
    idempotencyKey: idem,
  };
}

async function buyReadyNumber(serviceCode = "tg", provObj = null, { countryId, maxPriceUsd, clientRef, idempotencyKey } = {}) {
  return createUnifiedOrder({
    category: "tg_ready",
    serviceId: String(countryId || ""),
    provObj,
    idempotencyKey: idempotencyKey || clientRef || makeIdempotencyKey("ts_tgready"),
    params: {
      service: serviceCode,
      country_id: String(countryId || ""),
      ...(Number(maxPriceUsd) > 0 ? { max_price: Number(maxPriceUsd) } : {}),
    },
  });
}

async function buyStarsOrder({ username, quantity, idempotencyKey, serviceId = "" } = {}) {
  const cleanUser = String(username || "").trim().replace(/^https?:\/\/(www\.)?t\.me\//i, "").replace(/^@+/, "");
  return createUnifiedOrder({
    category: "stars",
    serviceId: String(serviceId || "tg_stars"),
    idempotencyKey: idempotencyKey || makeIdempotencyKey("ts_stars"),
    params: {
      username: cleanUser,
      quantity: Math.floor(Number(quantity || 0)),
    },
  });
}

async function buyPremiumOrder({ username, months, idempotencyKey, serviceId = "" } = {}) {
  const cleanUser = String(username || "").trim().replace(/^https?:\/\/(www\.)?t\.me\//i, "").replace(/^@+/, "");
  return createUnifiedOrder({
    category: "premium",
    serviceId: String(serviceId || `tg_premium_${months}m`),
    idempotencyKey: idempotencyKey || makeIdempotencyKey("ts_prem"),
    params: {
      username: cleanUser,
      months: Math.floor(Number(months || 3)),
    },
  });
}

async function buyGameTopupOrder({ serviceId, gameKey, playerId, zoneId = "", packageName = "", quantity = 1, idempotencyKey = "" } = {}) {
  return createUnifiedOrder({
    category: "game_topup",
    serviceId: String(serviceId || gameKey || ""),
    idempotencyKey: idempotencyKey || makeIdempotencyKey("ts_game"),
    params: {
      game: String(gameKey || ""),
      player_id: String(playerId || ""),
      ...(zoneId ? { zone_id: String(zoneId) } : {}),
      ...(packageName ? { package_name: String(packageName) } : {}),
      quantity: Math.max(1, Math.floor(Number(quantity || 1))),
    },
  });
}

async function getOrderStatus(orderId, provObj = null) {
  const oid = String(orderId || "").trim();
  if (!oid) return { ok: false, code: "INVALID_ORDER_ID", message: "رقم الطلب غير صالح." };
  const cfg = getBaseConfig(provObj);
  const res = await tgstorexRequest("GET", `${cfg.paths.status}/${encodeURIComponent(oid)}`, {
    provObj,
    timeout: 15000,
  });
  if (!res.ok) return { ok: false, code: res.code, message: res.message };
  const parsed = extractOrderResult(res.data);
  return {
    ok: true,
    orderId: parsed.orderId || oid,
    orderStatus: parsed.status,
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
  fetchServicesCatalog,
  getReadyCountries,
  createUnifiedOrder,
  buyReadyNumber,
  buyStarsOrder,
  buyPremiumOrder,
  buyGameTopupOrder,
  getOrderStatus,
};
