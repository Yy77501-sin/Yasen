const { logBotError } = require("./errorLogger");
const { getGrizzlyServiceCode, getGrizzlyCountryMeta } = require("../constants/grizzly");
const { getSmsProvider } = require("../constants/smsProviders");
const { getAxiosNetworkOptions } = require("../utils/network");
const { notifyAdminAlert } = require("./adminNotifier");
const fs = require("fs");
const path = require("path");
const axios = require("axios");

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const GRIZZLY_PRICES_PAGE_SIZE = 36;
const priceCache = new Map();
const workingEndpointCache = new Map();
const WORKING_ENDPOINT_TTL_MS = 10 * 60 * 1000;
const VIRTUAL_CACHE_PATH = path.resolve(__dirname, "..", "..", "data", "virtual-number-cache.json");
const REQUEST_TIMEOUT_MS = 15000;
const DEBUG_HERO = String(process.env.DEBUG_HERO || "1") !== "0";
const DEFAULT_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) TopSIM/1.0";

function redactSecret(text, secret = "") {
  let out = String(text || "");
  const s = String(secret || "").trim();
  if (s && s.length >= 4) {
    out = out.split(s).join("***");
  }
  return out.replace(/(api_key|key|token)=([^&\s]+)/gi, "$1=***");
}

function extractHttpErrorDetail(error, secret = "") {
  if (!error) return "unknown_error";
  const status = error.response?.status;
  const rawData = error.response?.data;
  let body = "";
  if (rawData !== undefined && rawData !== null && rawData !== "") {
    if (typeof rawData === "string") {
      body = rawData.trim();
    } else {
      try {
        body = JSON.stringify(rawData);
      } catch (_) {
        body = String(rawData);
      }
    }
  }
  let cleanBody = redactSecret(body, secret).replace(/\s+/g, " ").trim();
  if (cleanBody.startsWith("<")) {
    cleanBody = "(HTML error page)";
  } else if (cleanBody.length > 140) {
    cleanBody = cleanBody.slice(0, 140) + "...";
  }
  const baseMsg = redactSecret(error.message || String(error), secret);
  if (status && cleanBody) {
    return `HTTP ${status}: ${cleanBody}`;
  }
  if (status) {
    return `HTTP ${status}: ${baseMsg}`;
  }
  return cleanBody || baseMsg;
}

function getCacheKey(providerKey, serviceCode) {
  return `prices:${providerKey}:${serviceCode}`;
}

function normalizeProviderBaseUrl(rawUrl) {
  const url = String(rawUrl || "").trim();
  if (!url) return "";
  if (/\.php(\?|$)/i.test(url) || url.includes("/api/") || url.includes("/stubs/")) {
    return url;
  }
  return url.replace(/\/+$/, "") + "/stubs/handler_api.php";
}

function buildSmsEndpointCandidates(rawUrl) {
  const input = String(rawUrl || "").trim();
  if (!input) return [];
  const out = [];
  const add = (u) => {
    const clean = String(u || "").trim();
    if (clean && !out.includes(clean)) out.push(clean);
  };

  add(normalizeProviderBaseUrl(input));
  add(input);

  try {
    const parsed = new URL(input);
    const origin = parsed.origin;
    const lowerPath = parsed.pathname.toLowerCase();
    if (!lowerPath.includes("handler_api.php")) {
      add(`${origin}/stubs/handler_api.php`);
      add(`${origin}/handler_api.php`);
    }
  } catch (_) {}

  return out;
}

function parseProviderBaseUrls(providerKey) {
  const provider = getSmsProvider(providerKey);
  const envValue = providerKey === "server1"
    ? process.env.HERO_BASE_URLS
    : (providerKey === "server2" ? process.env.GRIZZLY_BASE_URLS : "");
  const rawList = String(envValue || provider?.baseUrl || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const out = [];
  for (const raw of rawList) {
    for (const candidate of buildSmsEndpointCandidates(raw)) {
      if (!out.includes(candidate)) out.push(candidate);
    }
  }
  return out;
}

function buildProviderUrl(baseUrl, providerKey, params, authParam = "api_key") {
  const provider = getSmsProvider(providerKey);
  const apiKey = provider?.apiKey;
  if (!apiKey || !apiKey.trim()) {
    throw new Error(`Missing API key for provider ${provider?.key || providerKey}`);
  }

  const normalized = String(baseUrl || "").trim();
  const query = new URLSearchParams({
    [authParam]: apiKey.trim(),
    ...params,
  });
  return `${normalized}${normalized.includes("?") ? "&" : "?"}${query.toString()}`;
}

function parseProviderResponse(rawText) {
  const trimmed = String(rawText || "").trim();
  if (!trimmed) {
    throw new Error("Empty response from SMS provider API");
  }

  if (/^(BAD_|ERROR|NO_)/i.test(trimmed)) {
    throw new Error(`SMS provider API error: ${trimmed}`);
  }

  const parsed = JSON.parse(trimmed);
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && parsed.error && Object.keys(parsed).length <= 3) {
    throw new Error(`SMS provider API error: ${String(parsed.error)}`);
  }
  return parsed;
}

function readFileCache() {
  try {
    if (!fs.existsSync(VIRTUAL_CACHE_PATH)) {
      return {};
    }

    const raw = fs.readFileSync(VIRTUAL_CACHE_PATH, "utf8");
    return JSON.parse(raw || "{}") || {};
  } catch (error) {
    logBotError("grizzlyService.readFileCache", error);
    return {};
  }
}

function writeFileCache(next) {
  try {
    fs.writeFileSync(VIRTUAL_CACHE_PATH, JSON.stringify(next, null, 2), "utf8");
  } catch (error) {
    logBotError("grizzlyService.writeFileCache", error);
  }
}

function readCachedPrices(providerKey, serviceCode) {
  const cache = readFileCache();
  const cacheKey = `prices:${providerKey}:${serviceCode}`;
  const entry = cache[cacheKey];
  if (!entry || !entry.at || !entry.data) {
    return null;
  }

  if (Date.now() - Number(entry.at) > CACHE_TTL_MS) {
    return null;
  }

  return entry.data;
}

function writeCachedPrices(providerKey, serviceCode, data) {
  const cache = readFileCache();
  cache[`prices:${providerKey}:${serviceCode}`] = {
    at: Date.now(),
    data,
  };
  writeFileCache(cache);
}

function getProviderProxy(providerKey = "server2") {
  if (providerKey === "server1") {
    return String(process.env.HERO_PROXY_URL || process.env.SMS_PROXY_URL || process.env.HTTPS_PROXY || process.env.HTTP_PROXY || "").trim();
  }
  return String(process.env.GRIZZLY_PROXY_URL || process.env.SMS_PROXY_URL || process.env.HTTPS_PROXY || process.env.HTTP_PROXY || "").trim();
}

const lastProviderErrors = new Map();

function getLastProviderError(providerKey) {
  return lastProviderErrors.get(String(providerKey || "")) || "";
}

async function fetchRaw(url, providerKey = "server2", accept = "application/json,text/plain;q=0.9,*/*;q=0.8", options = {}) {
  const method = String(options.method || "GET").toUpperCase();
  const netOpts = getAxiosNetworkOptions(getProviderProxy(providerKey));
  let response;
  if (method === "POST") {
    const body = new URLSearchParams(options.params || {});
    response = await axios.post(url, body.toString(), {
      headers: {
        Accept: accept,
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": DEFAULT_USER_AGENT,
      },
      timeout: REQUEST_TIMEOUT_MS,
      ...netOpts,
    });
  } else {
    response = await axios.get(url, {
      headers: {
        Accept: accept,
        "User-Agent": DEFAULT_USER_AGENT,
      },
      timeout: REQUEST_TIMEOUT_MS,
      ...netOpts,
    });
  }
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`SMS provider API HTTP ${response.status}`);
  }
  if (typeof response.data === "string") {
    return response.data.trim();
  }
  return JSON.stringify(response.data || {}).trim();
}

async function fetchJson(url, providerKey = "server2", options = {}) {
  return parseProviderResponse(await fetchRaw(url, providerKey, "application/json,text/plain;q=0.9,*/*;q=0.8", options));
}

async function fetchText(url, providerKey = "server2", options = {}) {
  return await fetchRaw(url, providerKey, "text/plain,*/*;q=0.8", options);
}

function isApiKeyError(error) {
  if (!error) return false;
  const msg = String(error.message || error).toUpperCase();
  const status = error.response?.status;
  return (
    status === 401 ||
    status === 403 ||
    msg.includes("BAD_KEY") ||
    msg.includes("ERROR_KEY") ||
    msg.includes("INVALID_KEY") ||
    msg.includes("MISSING API KEY") ||
    msg.includes("NO_KEY") ||
    msg.includes("WRONG_KEY") ||
    msg.includes("ACCESS_DENIED") ||
    msg.includes("AUTH_KEY")
  );
}

function checkAndAlertApiKeyFailure(providerKey, error, actionContext = "query") {
  const provider = getSmsProvider(providerKey);
  if (!provider || !provider.apiKey || !provider.apiKey.trim() || provider.enabled === false) {
    return;
  }
  const provName = provider?.name || providerKey;
  const errorMsg = String(error?.message || error || "Unknown error");

  if (isApiKeyError(error)) {
    const alertHtml = [
      `🚨 <b>تنبيه هام للأدمن: خطأ في مفتاح المزود!</b>`,
      `━━━━━━━━━━━━━━━━━━━`,
      `🏢 <b>المزود:</b> ${provName} (<code>${providerKey}</code>)`,
      `⚙️ <b>العملية:</b> ${actionContext}`,
      `❌ <b>الخطأ:</b> <code>${errorMsg}</code>`,
      `🔑 <b>المفتاح الحالي:</b> <code>${provider?.apiKey ? provider.apiKey.slice(0, 6) + "..." : "غير محدد"}</code>`,
      `━━━━━━━━━━━━━━━━━━━`,
      `⚠️ يرجى التوجه إلى لوحة الإدارة <b>لوحة التحكم > مزودو الأرقام (SMS)</b> لتحديث المفتاح أو تفعيله لتجنب توقف الخدمة.`,
    ].join("\n");

    notifyAdminAlert(null, alertHtml, {
      alertKey: `sms_key_err_${providerKey}`,
      cooldownMs: 180000, // 3 minutes cooldown per provider
    }).catch(() => {});
  }
}

const rateLimitUntilMap = new Map();

function isFatalProtocolError(detail, status) {
  if (status === 429 || status >= 500) return true;
  return /unknown_action|action not supported|invalid action|bad_action|bad_key|no_key|error_key/i.test(String(detail || ""));
}

async function requestProviderWithFailover(providerKey, params, mode = "json") {
  const provider = getSmsProvider(providerKey);
  if (!provider || !provider.apiKey || !provider.apiKey.trim() || provider.enabled === false) {
    return mode === "text" ? "" : null;
  }

  const trimmedKey = provider.apiKey.trim();
  const baseUrls = parseProviderBaseUrls(providerKey);
  const primaryOriginKey = String(provider.baseUrl || baseUrls[0] || "").trim().toLowerCase();

  const cooldownUntil = rateLimitUntilMap.get(primaryOriginKey) || 0;
  if (cooldownUntil > Date.now()) {
    const secs = Math.max(1, Math.ceil((cooldownUntil - Date.now()) / 1000));
    const msg = `HTTP 429: Rate limit cooldown (${secs}s remaining)`;
    lastProviderErrors.set(String(providerKey || ""), msg);
    throw new Error(msg);
  }

  const cachedCombo = workingEndpointCache.get(providerKey);
  const startAttempt = cachedCombo && Date.now() - cachedCombo.at < WORKING_ENDPOINT_TTL_MS && baseUrls.includes(cachedCombo.baseUrl)
    ? { baseUrl: cachedCombo.baseUrl, method: cachedCombo.method, authParam: cachedCombo.authParam }
    : { baseUrl: baseUrls[0], method: "GET", authParam: "api_key" };

  const attempts = [startAttempt];
  let lastError = null;
  let lastDetail = "";

  for (let i = 0; i < attempts.length; i++) {
    const { baseUrl, method, authParam } = attempts[i];
    if (!baseUrl) continue;
    try {
      let result;
      if (method === "POST") {
        const postParams = { [authParam]: trimmedKey, ...params };
        result = mode === "text"
          ? await fetchText(baseUrl, providerKey, { method: "POST", params: postParams })
          : await fetchJson(baseUrl, providerKey, { method: "POST", params: postParams });
      } else {
        const url = buildProviderUrl(baseUrl, providerKey, params, authParam);
        result = mode === "text"
          ? await fetchText(url, providerKey)
          : await fetchJson(url, providerKey);
      }

      workingEndpointCache.set(providerKey, { baseUrl, method, authParam, at: Date.now() });
      lastProviderErrors.delete(String(providerKey || ""));
      return result;
    } catch (error) {
      lastError = error;
      const status = error?.response?.status;
      lastDetail = extractHttpErrorDetail(error, trimmedKey);

      if (status === 429) {
        rateLimitUntilMap.set(primaryOriginKey, Date.now() + 60 * 1000);
        break;
      }
      if (isFatalProtocolError(lastDetail, status)) {
        break;
      }
      if (!error?.response) {
        break;
      }
      // Only try `key=` once if server explicitly complains about missing `key`
      if (authParam === "api_key" && /missing.?key|key.*required/i.test(lastDetail)) {
        const next = { baseUrl, method: "GET", authParam: "key" };
        if (!attempts.some((a) => a.baseUrl === next.baseUrl && a.authParam === next.authParam && a.method === next.method)) {
          attempts.push(next);
        }
      } else if (status === 404 && baseUrls[1]) {
        // Only try secondary path (/stubs/handler_api.php) on explicit HTTP 404
        const next = { baseUrl: baseUrls[1], method: "GET", authParam: "api_key" };
        if (!attempts.some((a) => a.baseUrl === next.baseUrl && a.authParam === next.authParam && a.method === next.method)) {
          attempts.push(next);
        }
      }
    }
  }

  if (lastDetail) {
    lastProviderErrors.set(String(providerKey || ""), lastDetail);
  }
  if (provider.apiKey && provider.apiKey.trim()) {
    const wrapped = new Error(lastDetail || lastError?.message || "Provider request failed");
    wrapped.response = lastError?.response;
    logBotError("provider.request.failover", wrapped, { providerKey, action: params.action });
    checkAndAlertApiKeyFailure(providerKey, wrapped, `request_${params.action}`);
    throw wrapped;
  }

  throw lastError || new Error("Provider request failed");
}

function parseCountriesPayload(payload) {
  if (!payload || typeof payload !== "object") return {};
  const out = {};

  const consumeEntry = (idLike, item) => {
    const rawId = item?.id ?? item?.country_id ?? item?.countryId ?? item?.value ?? idLike;
    const id = String(rawId ?? "").trim();
    if (!id) return;
    const label = String(
      item?.name_en
      || item?.name
      || item?.country
      || item?.title
      || item?.text
      || ""
    ).trim();
    if (label) out[id] = label;
  };

  const maybeArray = Array.isArray(payload)
    ? payload
    : (Array.isArray(payload.countries)
      ? payload.countries
      : (Array.isArray(payload.data) ? payload.data : null));

  if (maybeArray) {
    maybeArray.forEach((item, idx) => {
      if (item && typeof item === "object") consumeEntry(idx, item);
    });
    return out;
  }

  Object.entries(payload).forEach(([id, item]) => {
    if (item && typeof item === "object") {
      consumeEntry(id, item);
      return;
    }
    if (typeof item === "string") {
      const label = item.trim();
      if (label) out[String(id)] = label;
    }
  });
  return out;
}

async function getProviderCountries(providerKey = "server2") {
  try {
    const provider = getSmsProvider(providerKey);
    if (!provider || !provider.apiKey || !provider.apiKey.trim() || provider.enabled === false) {
      return {};
    }
    const data = await requestProviderWithFailover(providerKey, { action: "getCountries" }, "json");
    return parseCountriesPayload(data);
  } catch (error) {
    logBotError("getProviderCountries", error, { providerKey });
    return {};
  }
}

function normalizePricesPayload(rawData, serviceCode) {
  if (!rawData || typeof rawData !== "object" || Array.isArray(rawData)) {
    return null;
  }
  if (rawData.error && Object.keys(rawData).length <= 3) {
    return null;
  }
  let root = rawData;
  if (root.data && typeof root.data === "object" && !Array.isArray(root.data)) {
    root = root.data;
  } else if (root.prices && typeof root.prices === "object" && !Array.isArray(root.prices)) {
    root = root.prices;
  }
  if (serviceCode && root[serviceCode] && typeof root[serviceCode] === "object" && !Array.isArray(root[serviceCode])) {
    const inner = root[serviceCode];
    if (inner.cost === undefined && inner.price === undefined && Object.keys(root).length <= 3) {
      root = inner;
    }
  }
  return root;
}

async function getServicePrices(serviceCode, providerKey = "server2", options = {}) {
  try {
    const provider = getSmsProvider(providerKey);
    if (!provider || !provider.apiKey || !provider.apiKey.trim() || provider.enabled === false) {
      return null;
    }

    const cacheKey = getCacheKey(providerKey, serviceCode);
    const effectiveTtl = Number.isFinite(Number(options.ttlMs)) && Number(options.ttlMs) > 0
      ? Number(options.ttlMs)
      : CACHE_TTL_MS;
    const cached = priceCache.get(cacheKey);
    if (!options.forceRefresh && cached && Date.now() - cached.at < effectiveTtl) {
      return cached.data;
    }

    if (!options.forceRefresh) {
      const fileCached = readCachedPrices(providerKey, serviceCode);
      if (fileCached) {
        priceCache.set(cacheKey, { at: Date.now(), data: fileCached });
        if (effectiveTtl >= CACHE_TTL_MS) {
          return fileCached;
        }
      }
    }

    if (providerKey === "server1" && DEBUG_HERO) {
      console.log(`[HeroSMS] Fetching prices for service "${serviceCode}"`);
    }

    const rawData = await requestProviderWithFailover(providerKey, {
      action: "getPrices",
      service: serviceCode,
    }, "json");

    const data = normalizePricesPayload(rawData, serviceCode);
    if (!data || typeof data !== "object") {
      return null;
    }

    if (providerKey === "server1" && DEBUG_HERO) {
      console.log(`[HeroSMS] Prices payload country count: ${Object.keys(data).length}`);
    }

    priceCache.set(cacheKey, { at: Date.now(), data });
    writeCachedPrices(providerKey, serviceCode, data);
    return data;
  } catch (error) {
    if (providerKey === "server1" && DEBUG_HERO) {
      console.error("[HeroSMS] getServicePrices failed:", error.message);
    }
    logBotError("getServicePrices", error, { serviceCode, providerKey });
    return null;
  }
}

async function requestNumber(serviceCode, countryId, providerKey = "server2") {
  try {
    const provider = getSmsProvider(providerKey);
    if (!provider || !provider.apiKey || !provider.apiKey.trim() || provider.enabled === false) {
      return null;
    }
    const responseText = await requestProviderWithFailover(providerKey, {
      action: "getNumber",
      service: serviceCode,
      country: countryId,
    }, "text");
    return String(responseText || "").trim();
  } catch (error) {
    if (providerKey === "server1" && DEBUG_HERO) {
      console.error("[HeroSMS] requestNumber failed:", error.message);
    }
    logBotError("requestNumber", error, { serviceCode, countryId, providerKey });
    return null;
  }
}

async function getSmsStatus(activationId, providerKey = "server2") {
  try {
    const provider = getSmsProvider(providerKey);
    if (!provider || !provider.apiKey || !provider.apiKey.trim() || provider.enabled === false) {
      return null;
    }
    return await requestProviderWithFailover(providerKey, {
      action: "getStatus",
      id: activationId,
    }, "text");
  } catch (error) {
    if (providerKey === "server1" && DEBUG_HERO) {
      console.error("[HeroSMS] getSmsStatus failed:", error.message);
    }
    logBotError("getSmsStatus", error, { activationId, providerKey });
    return null;
  }
}

async function setSmsStatus(activationId, status = 8, providerKey = "server2") {
  try {
    const provider = getSmsProvider(providerKey);
    if (!provider || !provider.apiKey || !provider.apiKey.trim() || provider.enabled === false) {
      return "ACCESS_CANCEL";
    }
    return await requestProviderWithFailover(providerKey, {
      action: "setStatus",
      status: String(status),
      id: activationId,
    }, "text");
  } catch (error) {
    logBotError("setSmsStatus", error, { activationId, status, providerKey });
    return null;
  }
}

async function cancelNumber(activationId, providerKey = "server2") {
  return setSmsStatus(activationId, 8, providerKey);
}

function extractPriceEntry(countryEntry, serviceCode) {
  if (!countryEntry || typeof countryEntry !== "object") {
    return null;
  }

  if (countryEntry[serviceCode] && typeof countryEntry[serviceCode] === "object") {
    return countryEntry[serviceCode];
  }

  return countryEntry;
}

function toNumber(value) {
  const normalized = Number(value);
  return Number.isFinite(normalized) ? normalized : null;
}

function extractPrice(prices, countryId, serviceCode) {
  const countryBlock = prices?.[String(countryId)];
  const priceEntry = extractPriceEntry(countryBlock, serviceCode);
  return toNumber(priceEntry?.cost ?? priceEntry?.price);
}

function calculateVirtualNumberPrice(apiPrice) {
  return Math.ceil(parseFloat(apiPrice) * 25 * 1.20);
}

async function getGrizzlyVirtualNumberCatalog(appName, options = {}) {
  const serviceCode = getGrizzlyServiceCode(appName);
  if (!serviceCode) {
    return { appName, serviceCode: null, countries: [] };
  }

  const prices = await getServicePrices(serviceCode, options.providerKey || "server2");
  if (!prices || typeof prices !== "object") {
    return { appName, serviceCode, countries: [] };
  }

  const countries = Object.entries(prices)
    .map(([countryId, countryEntry]) => {
      const priceEntry = extractPriceEntry(countryEntry, serviceCode);
      const supplierPrice = toNumber(priceEntry?.cost ?? priceEntry?.price);
      const availableCount = toNumber(priceEntry?.count ?? priceEntry?.qty ?? priceEntry?.stock);

      if (supplierPrice === null || availableCount === null || availableCount <= 0) {
        return null;
      }

      return {
        id: String(countryId),
        serviceCode,
        providerKey: options.providerKey || "server2",
        supplierPrice: Number(supplierPrice.toFixed(2)),
        sellPrice: calculateVirtualNumberPrice(supplierPrice),
        availableCount: Math.floor(availableCount),
        ...getGrizzlyCountryMeta(countryId),
      };
    })
    .filter(Boolean)
    .sort((left, right) => {
      if (left.sellPrice !== right.sellPrice) {
        return left.sellPrice - right.sellPrice;
      }

      return right.availableCount - left.availableCount;
    });

  return { appName, serviceCode, countries };
}

function paginateVirtualNumberCountries(countries, pageIndex, pageSize = GRIZZLY_PRICES_PAGE_SIZE) {
  const totalPages = Math.max(1, Math.ceil(countries.length / pageSize));
  const safePageIndex = Math.max(0, Math.min(Number(pageIndex) || 0, totalPages - 1));
  const start = safePageIndex * pageSize;

  return {
    items: countries.slice(start, start + pageSize),
    totalPages,
    pageIndex: safePageIndex,
    totalItems: countries.length,
  };
}

module.exports = {
  GRIZZLY_PRICES_PAGE_SIZE,
  normalizeProviderBaseUrl,
  buildSmsEndpointCandidates,
  normalizePricesPayload,
  redactSecret,
  extractHttpErrorDetail,
  getLastProviderError,
  getServicePrices,
  requestNumber,
  getSmsStatus,
  setSmsStatus,
  cancelNumber,
  extractPrice,
  calculateVirtualNumberPrice,
  getGrizzlyVirtualNumberCatalog,
  paginateVirtualNumberCountries,
  getProviderCountries,
};
