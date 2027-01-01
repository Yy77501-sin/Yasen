const crypto = require("crypto");
const axios = require("axios");
const config = require("../config");
const { getAxiosNetworkOptions } = require("../utils/network");

const STABLECOIN_SYMBOLS = new Set(["USD", "USDT", "USDC", "FDUSD", "BUSD", "TUSD", "DAI", "USDP"]);

const CRYPTO_DEPOSIT_NETWORKS = [
  { id: "USDT_TRX", coin: "USDT", network: "TRX", label: "USDT (TRC20)", shortLabel: "TRC20", badgeAr: "الأكثر شيوعاً", badgeEn: "Popular" },
  { id: "USDT_BSC", coin: "USDT", network: "BSC", label: "USDT (BEP20)", shortLabel: "BEP20", badgeAr: "رسوم شبه معدومة", badgeEn: "Low Fee" },
  { id: "TON_TON", coin: "TON", network: "TON", label: "TON (TON)", shortLabel: "TON", badgeAr: "سريع جداً", badgeEn: "Fast" },
  { id: "TRX_TRX", coin: "TRX", network: "TRX", label: "TRX (TRC20)", shortLabel: "TRX", badgeAr: "رسوم قليلة", badgeEn: "Low Fee" },
  { id: "BTC_BTC", coin: "BTC", network: "BTC", label: "BTC (Bitcoin)", shortLabel: "BTC", badgeAr: "بيتكوين", badgeEn: "Bitcoin" },
  { id: "ETH_ETH", coin: "ETH", network: "ETH", label: "ETH (ERC20)", shortLabel: "ERC20", badgeAr: "إيثيريوم", badgeEn: "Ethereum" },
];

let serverTimeOffsetMs = 0;
let lastDiagnostics = {
  ok: null,
  checkedAt: null,
  errorCode: "",
  message: "",
};

const depositAddressCache = new Map();
const ADDRESS_CACHE_TTL_MS = 20 * 60 * 1000;

let tickerCache = {
  fetchedAt: 0,
  prices: {},
};
const TICKER_CACHE_TTL_MS = 60 * 1000;

function getBinanceCredentials() {
  const apiKey = String(
    process.env.BINANCE_API_KEY ||
    process.env.BINANCE_KEY ||
    process.env.BINANCE_PAY_API_KEY ||
    config.BINANCE_API_KEY ||
    ""
  ).trim();
  const apiSecret = String(
    process.env.BINANCE_API_SECRET ||
    process.env.BINANCE_SECRET_KEY ||
    process.env.BINANCE_SECRET ||
    process.env.BINANCE_PAY_SECRET ||
    config.BINANCE_API_SECRET ||
    ""
  ).trim();
  const baseUrl = String(
    process.env.BINANCE_API_URL ||
    config.BINANCE_API_URL ||
    "https://api.binance.com"
  ).trim().replace(/\/+$/, "");
  const proxyUrl = String(
    process.env.BINANCE_PROXY_URL ||
    config.BINANCE_PROXY_URL ||
    ""
  ).trim();
  return { apiKey, apiSecret, baseUrl, proxyUrl };
}

function isBinanceApiConfigured() {
  const { apiKey, apiSecret } = getBinanceCredentials();
  return Boolean(apiKey && apiSecret);
}

function getLastBinanceDiagnostics() {
  return { ...lastDiagnostics };
}

function getCandidateBaseUrls(primary) {
  const list = [
    primary,
    "https://api.binance.com",
    "https://api1.binance.com",
    "https://api2.binance.com",
    "https://api3.binance.com",
    "https://api4.binance.com",
  ];
  const seen = new Set();
  const out = [];
  for (const url of list) {
    const clean = String(url || "").trim().replace(/\/+$/, "");
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

function buildAxiosConfig(proxyUrl, headers = {}, timeout = 15000) {
  const netOpts = getAxiosNetworkOptions(proxyUrl);
  return {
    ...netOpts,
    timeout,
    headers,
    validateStatus: () => true,
  };
}

function signQuery(paramsObj, apiSecret, timestampOverride = null) {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(paramsObj || {})) {
    if (v !== undefined && v !== null && String(v) !== "") {
      search.set(k, String(v));
    }
  }
  if (!search.has("recvWindow")) {
    search.set("recvWindow", "15000");
  }
  const ts = timestampOverride || (Date.now() + serverTimeOffsetMs);
  search.set("timestamp", String(Math.round(ts)));
  const qs = search.toString();
  const signature = crypto
    .createHmac("sha256", String(apiSecret))
    .update(qs)
    .digest("hex");
  return `${qs}&signature=${signature}`;
}

async function syncServerTimeOffset() {
  const { baseUrl, proxyUrl } = getBinanceCredentials();
  const hosts = [...getCandidateBaseUrls(baseUrl), "https://data-api.binance.vision"];
  for (const host of hosts) {
    try {
      const resp = await axios.get(`${host}/api/v3/time`, buildAxiosConfig(proxyUrl, {}, 8000));
      const serverTime = Number(resp?.data?.serverTime || 0);
      if (resp?.status === 200 && Number.isFinite(serverTime) && serverTime > 0) {
        serverTimeOffsetMs = serverTime - Date.now();
        return serverTimeOffsetMs;
      }
    } catch (_) {}
  }
  return serverTimeOffsetMs;
}

function classifyBinanceHttpError(status, data, fallbackMsg = "") {
  const binanceCode = Number(data?.code || 0);
  const binanceMsg = String(data?.msg || data?.message || fallbackMsg || "").trim();
  if (status === 451) {
    return {
      ok: false,
      httpStatus: 451,
      binanceCode,
      errorCode: "geo_blocked_451",
      message: "خادم الاستضافة محظور جغرافياً من الوصول لـ Binance API (HTTP 451). أضف BINANCE_PROXY_URL من دولة مدعومة أو غيّر منطقة السيرفر إلى Frankfurt أو Singapore.",
      publicMessage: "بوابة الإيداع التلقائي المباشر لباينانس متوقفة مؤقتاً من الخادم. يرجى اختيار وسيلة شحن أخرى أو التواصل مع الدعم.",
      rawMessage: binanceMsg,
    };
  }
  if (binanceCode === -1021) {
    return {
      ok: false,
      httpStatus: status,
      binanceCode,
      errorCode: "timestamp_drift",
      message: "فارق توقيت مع خادم باينانس (-1021).",
      rawMessage: binanceMsg,
    };
  }
  if (status === 401 || binanceCode === -2015 || binanceCode === -2014 || binanceCode === -1022) {
    return {
      ok: false,
      httpStatus: status,
      binanceCode,
      errorCode: "invalid_api_key",
      message: `مفتاح باينانس غير صالح أو لا يملك صلاحية القراءة (Enable Reading) أو مقيد بـ IP (${binanceCode || status}).`,
      rawMessage: binanceMsg,
    };
  }
  if (status === 429 || status === 418) {
    return {
      ok: false,
      httpStatus: status,
      binanceCode,
      errorCode: "rate_limited",
      message: "تم تجاوز حد الطلبات المؤقت لدى Binance API.",
      rawMessage: binanceMsg,
    };
  }
  return {
    ok: false,
    httpStatus: status || 0,
    binanceCode,
    errorCode: "binance_api_error",
    message: binanceMsg || `HTTP ${status || "network_error"}`,
    rawMessage: binanceMsg,
  };
}

async function signedGet(apiPath, params = {}, options = {}) {
  const { apiKey, apiSecret, baseUrl, proxyUrl } = getBinanceCredentials();
  if (!apiKey || !apiSecret) {
    return {
      ok: false,
      errorCode: "not_configured",
      message: "مفاتيح BINANCE_API_KEY و BINANCE_API_SECRET غير مضافة بعد.",
    };
  }

  const hosts = getCandidateBaseUrls(baseUrl);
  const maxAttempts = options.retriedTimestamp ? 1 : 2;
  let lastErr = null;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    for (const host of hosts) {
      const signedQs = signQuery(params, apiSecret);
      const url = `${host}${apiPath}?${signedQs}`;
      try {
        const resp = await axios.get(
          url,
          buildAxiosConfig(proxyUrl, { "X-MBX-APIKEY": apiKey }, Number(options.timeout || 15000))
        );
        if (resp.status >= 200 && resp.status < 300) {
          lastDiagnostics = {
            ok: true,
            checkedAt: new Date().toISOString(),
            errorCode: "",
            message: "متصل بنجاح",
          };
          return { ok: true, data: resp.data, host };
        }
        const classified = classifyBinanceHttpError(resp.status, resp.data);
        if (classified.errorCode === "timestamp_drift" && attempt === 0) {
          await syncServerTimeOffset();
          break; // Retry outer loop once with synced timestamp
        }
        // Fail fast on deterministic auth or geo-block errors
        if (classified.errorCode === "geo_blocked_451" || classified.errorCode === "invalid_api_key" || classified.errorCode === "rate_limited") {
          lastDiagnostics = {
            ok: false,
            checkedAt: new Date().toISOString(),
            errorCode: classified.errorCode,
            message: classified.message,
          };
          return classified;
        }
        lastErr = classified;
        if (resp.status >= 400 && resp.status < 500) {
          break;
        }
      } catch (err) {
        lastErr = {
          ok: false,
          httpStatus: 0,
          errorCode: "network_error",
          message: String(err?.message || "Network error"),
        };
      }
    }
  }

  const failure = lastErr || {
    ok: false,
    errorCode: "binance_unreachable",
    message: "تعذر الوصول إلى خوادم Binance API.",
  };
  lastDiagnostics = {
    ok: false,
    checkedAt: new Date().toISOString(),
    errorCode: failure.errorCode,
    message: failure.message,
  };
  return failure;
}

async function fetchUsdtTickerPrices(force = false) {
  const now = Date.now();
  if (!force && tickerCache.fetchedAt > 0 && now - tickerCache.fetchedAt < TICKER_CACHE_TTL_MS && Object.keys(tickerCache.prices).length > 0) {
    return tickerCache.prices;
  }
  const { baseUrl, proxyUrl } = getBinanceCredentials();
  const hosts = [...getCandidateBaseUrls(baseUrl), "https://data-api.binance.vision"];
  for (const host of hosts) {
    try {
      const resp = await axios.get(`${host}/api/v3/ticker/price`, buildAxiosConfig(proxyUrl, {}, 10000));
      if (resp?.status === 200 && Array.isArray(resp.data)) {
        const prices = {};
        for (const item of resp.data) {
          const sym = String(item?.symbol || "").toUpperCase();
          const price = Number(item?.price || 0);
          if (!sym || !Number.isFinite(price) || price <= 0) continue;
          if (sym.endsWith("USDT") && sym.length > 4) {
            const base = sym.slice(0, -4);
            prices[base] = price;
          } else if (sym.endsWith("USDC") && sym.length > 4) {
            const base = sym.slice(0, -4);
            if (!prices[base]) prices[base] = price;
          }
        }
        tickerCache = { fetchedAt: Date.now(), prices };
        return prices;
      }
    } catch (_) {}
  }
  return tickerCache.prices || {};
}

async function convertCoinAmountToUsd(coin, amount, tickerPrices = null) {
  const sym = String(coin || "").trim().toUpperCase();
  const qty = Number(amount || 0);
  if (!sym || !Number.isFinite(qty) || qty <= 0) return 0;
  if (STABLECOIN_SYMBOLS.has(sym)) {
    return Number(qty.toFixed(2));
  }
  const prices = tickerPrices || (await fetchUsdtTickerPrices());
  const rate = Number(prices[sym] || 0);
  if (!Number.isFinite(rate) || rate <= 0) return 0;
  return Number((qty * rate).toFixed(2));
}

async function fetchIncomingPayTransactions(options = {}) {
  const now = Date.now();
  const startTimestamp = Number(options.startTime || (now - 48 * 60 * 60 * 1000));
  const limit = Math.min(100, Math.max(1, Number(options.limit || 50)));
  const res = await signedGet("/sapi/v1/pay/transactions", {
    startTimestamp,
    limit,
  });
  if (!res.ok) return res;

  const list = Array.isArray(res.data?.data) ? res.data.data : (Array.isArray(res.data) ? res.data : []);
  const needPrices = list.some((item) => {
    const amt = Number(item?.amount || 0);
    const curr = String(item?.currency || "").toUpperCase();
    return amt > 0 && curr && !STABLECOIN_SYMBOLS.has(curr);
  });
  const tickerPrices = needPrices ? await fetchUsdtTickerPrices() : {};

  const incoming = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const rawAmt = Number(item.amount || 0);
    // Strict security check: only POSITIVE received amounts (outgoing sends are negative!)
    if (!Number.isFinite(rawAmt) || rawAmt <= 0) continue;

    const statusStr = String(item.status || "").trim().toUpperCase();
    if (statusStr && ["FAIL", "FAILED", "CANCEL", "CANCELLED", "EXPIRED", "REFUNDED", "REJECTED"].includes(statusStr)) {
      continue;
    }

    const coin = String(item.currency || "USDT").trim().toUpperCase();
    const amountUsd = await convertCoinAmountToUsd(coin, rawAmt, tickerPrices);
    if (!Number.isFinite(amountUsd) || amountUsd <= 0) continue;

    const rawTx = String(item.transactionId || "").trim();
    const rawOrderId = String(item.orderId || "").trim();
    const rawPrepayId = String(item.prepayId || "").trim();
    const primaryTxId = rawTx || rawOrderId || rawPrepayId;
    if (!primaryTxId) continue;

    const altSet = new Set();
    for (const cand of [rawTx, rawOrderId, rawPrepayId]) {
      const c = String(cand || "").trim();
      if (c) altSet.add(c);
      const stripped = c.replace(/^internal\s+transfer\s+/i, "").trim();
      if (stripped && stripped !== c) altSet.add(stripped);
    }

    const payerName = String(item.payerInfo?.name || "").trim();
    const payerId = String(item.payerInfo?.binanceId || item.payerInfo?.accountId || "").trim();
    incoming.push({
      txId: primaryTxId,
      altTxIds: [...altSet],
      coin,
      amountCoin: rawAmt,
      amountUsd,
      transactionTime: Number(item.transactionTime || 0) || Date.now(),
      orderType: String(item.orderType || "PAY").trim(),
      payerName,
      payerId,
      raw: item,
    });
  }

  return { ok: true, items: incoming };
}

async function fetchCompletedDeposits(options = {}) {
  const now = Date.now();
  const startTime = Number(options.startTime || (now - 48 * 60 * 60 * 1000));
  const limit = Math.min(1000, Math.max(1, Number(options.limit || 100)));
  const res = await signedGet("/sapi/v1/capital/deposit/hisrec", {
    status: 1,
    startTime,
    limit,
  });
  if (!res.ok) return res;

  const list = Array.isArray(res.data) ? res.data : (Array.isArray(res.data?.data) ? res.data.data : []);
  const needPrices = list.some((item) => {
    const amt = Number(item?.amount || 0);
    const curr = String(item?.coin || "").toUpperCase();
    return Number(item?.status) === 1 && amt > 0 && curr && !STABLECOIN_SYMBOLS.has(curr);
  });
  const tickerPrices = needPrices ? await fetchUsdtTickerPrices() : {};

  const deposits = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    // Binance deposit status: 0=pending, 6=credited but cannot withdraw, 1=success
    if (Number(item.status) !== 1) continue;
    const rawAmt = Number(item.amount || 0);
    if (!Number.isFinite(rawAmt) || rawAmt <= 0) continue;

    const coin = String(item.coin || "").trim().toUpperCase();
    const amountUsd = await convertCoinAmountToUsd(coin, rawAmt, tickerPrices);
    if (!Number.isFinite(amountUsd) || amountUsd <= 0) continue;

    const rawTxId = String(item.txId || "").trim();
    const rawId = String(item.id || "").trim();
    const strippedTxId = rawTxId.replace(/^internal\s+transfer\s+/i, "").trim();
    const primaryTxId = strippedTxId || rawTxId || rawId;
    if (!primaryTxId) continue;

    const altSet = new Set();
    for (const cand of [rawTxId, strippedTxId, rawId]) {
      const c = String(cand || "").trim();
      if (c) altSet.add(c);
    }

    deposits.push({
      txId: primaryTxId,
      altTxIds: [...altSet],
      coin,
      network: String(item.network || coin).trim().toUpperCase(),
      amountCoin: rawAmt,
      amountUsd,
      address: String(item.address || "").trim(),
      addressTag: String(item.addressTag || "").trim(),
      insertTime: Number(item.insertTime || 0) || Date.now(),
      transferType: Number(item.transferType || 0),
      raw: item,
    });
  }

  return { ok: true, items: deposits };
}

function getStaticDepositAddressFallback(coin, network = "") {
  const cleanCoin = String(coin || "").trim().toUpperCase();
  const cleanNetwork = String(network || "").trim().toUpperCase();
  const envKeys = [];
  if (cleanCoin && cleanNetwork) {
    envKeys.push(`BINANCE_DEPOSIT_${cleanCoin}_${cleanNetwork}`);
    envKeys.push(`CRYPTO_DEPOSIT_${cleanCoin}_${cleanNetwork}`);
    if (cleanCoin === "USDT" && cleanNetwork === "TRX") {
      envKeys.push("BINANCE_DEPOSIT_USDT_TRC20", "CRYPTO_DEPOSIT_USDT_TRC20");
    }
    if (cleanCoin === "USDT" && cleanNetwork === "BSC") {
      envKeys.push("BINANCE_DEPOSIT_USDT_BEP20", "CRYPTO_DEPOSIT_USDT_BEP20");
    }
  }
  if (cleanCoin) {
    envKeys.push(`BINANCE_DEPOSIT_${cleanCoin}`, `CRYPTO_DEPOSIT_${cleanCoin}`);
  }
  for (const k of envKeys) {
    const val = String(process.env[k] || "").trim();
    if (val) {
      const [addressPart, tagPart] = val.split("|").map((s) => String(s || "").trim());
      if (addressPart) {
        return {
          ok: true,
          staticFallback: true,
          coin: cleanCoin,
          network: cleanNetwork || cleanCoin,
          address: addressPart,
          tag: tagPart || String(process.env[`${k}_TAG`] || "").trim(),
          url: "",
        };
      }
    }
  }
  return null;
}

async function getDepositAddress(coin, network = "") {
  const cleanCoin = String(coin || "USDT").trim().toUpperCase();
  const cleanNetwork = String(network || "").trim().toUpperCase();
  if (!cleanCoin) {
    return { ok: false, errorCode: "invalid_coin", message: "العملة غير صالحة." };
  }
  const cacheKey = `${cleanCoin}:${cleanNetwork}`;
  const cached = depositAddressCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < ADDRESS_CACHE_TTL_MS && cached.data?.address) {
    return { ok: true, cached: true, ...cached.data };
  }

  const res = await signedGet("/sapi/v1/capital/deposit/address", {
    coin: cleanCoin,
    ...(cleanNetwork ? { network: cleanNetwork } : {}),
  });
  if (!res.ok) {
    const fallback = getStaticDepositAddressFallback(cleanCoin, cleanNetwork);
    if (fallback) return fallback;
    return res;
  }

  const address = String(res.data?.address || "").trim();
  const tag = String(res.data?.tag || "").trim();
  const url = String(res.data?.url || "").trim();
  if (!address) {
    const fallback = getStaticDepositAddressFallback(cleanCoin, cleanNetwork);
    if (fallback) return fallback;
    return { ok: false, errorCode: "missing_address", message: "لم يعُد باينانس بعنوان إيداع لهذه الشبكة." };
  }

  const payload = {
    coin: String(res.data?.coin || cleanCoin).toUpperCase(),
    network: cleanNetwork || cleanCoin,
    address,
    tag,
    url,
  };
  depositAddressCache.set(cacheKey, { fetchedAt: Date.now(), data: payload });
  return { ok: true, ...payload };
}

async function testBinanceConnection() {
  if (!isBinanceApiConfigured()) {
    return {
      ok: false,
      configured: false,
      message: "مفاتيح BINANCE_API_KEY و BINANCE_API_SECRET غير مضافة في Render بعد.",
    };
  }
  await syncServerTimeOffset();
  const [spotRes, payRes] = await Promise.all([
    signedGet("/sapi/v1/capital/deposit/hisrec", { limit: 1 }),
    signedGet("/sapi/v1/pay/transactions", { limit: 1 }),
  ]);

  const spotOk = Boolean(spotRes.ok);
  const payOk = Boolean(payRes.ok);
  const anyGeoBlocked = spotRes.errorCode === "geo_blocked_451" || payRes.errorCode === "geo_blocked_451";
  const anyInvalidKey = spotRes.errorCode === "invalid_api_key" || payRes.errorCode === "invalid_api_key";

  return {
    ok: spotOk || payOk,
    configured: true,
    spotOk,
    payOk,
    geoBlocked: anyGeoBlocked,
    invalidKey: anyInvalidKey,
    serverTimeOffsetMs,
    spotError: spotOk ? "" : (spotRes.message || spotRes.errorCode || "error"),
    payError: payOk ? "" : (payRes.message || payRes.errorCode || "error"),
  };
}

module.exports = {
  CRYPTO_DEPOSIT_NETWORKS,
  STABLECOIN_SYMBOLS,
  getBinanceCredentials,
  isBinanceApiConfigured,
  getLastBinanceDiagnostics,
  syncServerTimeOffset,
  signQuery,
  signedGet,
  fetchUsdtTickerPrices,
  convertCoinAmountToUsd,
  fetchIncomingPayTransactions,
  fetchCompletedDeposits,
  getDepositAddress,
  testBinanceConnection,
};
