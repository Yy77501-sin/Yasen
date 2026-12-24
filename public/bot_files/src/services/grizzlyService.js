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
const VIRTUAL_CACHE_PATH = path.resolve(__dirname, "..", "..", "data", "virtual-number-cache.json");
const REQUEST_TIMEOUT_MS = 15000;
const DEBUG_HERO = String(process.env.DEBUG_HERO || "1") !== "0";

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

function parseProviderBaseUrls(providerKey) {
  const provider = getSmsProvider(providerKey);
  const envValue = providerKey === "server1"
    ? process.env.HERO_BASE_URLS
    : (providerKey === "server2" ? process.env.GRIZZLY_BASE_URLS : "");
  const urls = String(envValue || provider?.baseUrl || "")
    .split(",")
    .map((value) => normalizeProviderBaseUrl(value))
    .filter(Boolean);
  return urls.length ? urls : [normalizeProviderBaseUrl(provider?.baseUrl)];
}

function buildProviderUrl(baseUrl, providerKey, params) {
  const provider = getSmsProvider(providerKey);
  const apiKey = provider?.apiKey;
  if (!apiKey || !apiKey.trim()) {
    throw new Error(`Missing API key for provider ${provider?.key || providerKey}`);
  }

  const normalized = normalizeProviderBaseUrl(baseUrl);
  const query = new URLSearchParams({
    api_key: apiKey.trim(),
    ...params,
  });
  return `${normalized}?${query.toString()}`;
}

function parseProviderResponse(rawText) {
  const trimmed = String(rawText || "").trim();
  if (!trimmed) {
    throw new Error("Empty response from SMS provider API");
  }

  if (/^(BAD_|ERROR|NO_)/i.test(trimmed)) {
    throw new Error(`SMS provider API error: ${trimmed}`);
  }

  return JSON.parse(trimmed);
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

async function fetchRaw(url, providerKey = "server2", accept = "application/json,text/plain;q=0.9,*/*;q=0.8") {
  const response = await axios.get(url, {
    headers: { Accept: accept },
    timeout: REQUEST_TIMEOUT_MS,
    ...getAxiosNetworkOptions(getProviderProxy(providerKey)),
  });
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`SMS provider API HTTP ${response.status}`);
  }
  if (typeof response.data === "string") {
    return response.data.trim();
  }
  return JSON.stringify(response.data || {}).trim();
}

async function fetchJson(url, providerKey = "server2") {
  return parseProviderResponse(await fetchRaw(url, providerKey));
}

async function fetchText(url, providerKey = "server2") {
  return await fetchRaw(url, providerKey, "text/plain,*/*;q=0.8");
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

async function requestProviderWithFailover(providerKey, params, mode = "json") {
  const provider = getSmsProvider(providerKey);
  if (!provider || !provider.apiKey || !provider.apiKey.trim() || provider.enabled === false) {
    return mode === "text" ? "" : null;
  }

  const baseUrls = parseProviderBaseUrls(providerKey);
  let lastError = null;

  for (const baseUrl of baseUrls) {
    try {
      const url = buildProviderUrl(baseUrl, providerKey, params);
      if (mode === "text") {
        return await fetchText(url, providerKey);
      }
      return await fetchJson(url, providerKey);
    } catch (error) {
      lastError = error;
      if (provider.apiKey && provider.apiKey.trim()) {
        logBotError("provider.request.failover", error, { providerKey, baseUrl, action: params.action });
        checkAndAlertApiKeyFailure(providerKey, error, `request_${params.action}`);
      }
    }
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

    const data = await requestProviderWithFailover(providerKey, {
      action: "getPrices",
      service: serviceCode,
    }, "json");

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
