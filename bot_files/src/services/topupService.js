const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const axios = require("axios");
const {
  CRYPTO_PAY_TOKEN,
  CRYPTOMUS_MERCHANT_ID,
  CRYPTOMUS_API_KEY,
  USD_TO_RUB_RATE,
  PUBLIC_BASE_URL,
  getRuntimePublicBaseUrl,
  JEEB_ACCOUNT_ID,
  JEEB_ALT_ACCOUNT_ID,
  JEEB_ACCOUNT_NAME,
  JEEB_YER_PER_USD,
  JEEB_MIN_YER,
  KURAIMI_POS_NUMBER,
  KURAIMI_POS_NAME,
  KURAIMI_BANK_ACCOUNT,
  KURAIMI_BANK_NAME,
  KURAIMI_BANK_REGION,
  KURAIMI_BANK_YER_PER_USD,
  YER_SOUTH_PER_USD,
  BINANCE_PAY_ID,
  BINANCE_ACCOUNT_NAME,
  SUPPORT_URL,
} = require("../config");
const {
  getTopupHomeKeyboard,
  getSaudiTopupKeyboard,
  getYemenTopupKeyboard,
  getEgyptTopupKeyboard,
  getGlobalTopupKeyboard,
  getStarsPayKeyboard,
} = require("../keyboards/topupKeyboard");
const { sendOrEditMessage } = require("./profileService");
const { safeTelegramCall } = require("./telegramSafe");
const {
  formatRuble,
  escapeHtml,
  RUB_PER_USD,
  YER_PER_USD,
  SAR_PER_USD,
  getUserUsdBalance,
  formatUserBalance,
} = require("../utils/formatters");
const { t } = require("../locales");

const CRYPTO_PAY_BASE_URL = "https://pay.crypt.bot/api";
const CRYPTO_SUPPORTED_ASSETS = ["USDT", "TON", "TRX", "BTC", "ETH"];
const CRYPTO_ASSET_PRECISION = {
  USDT: 2,
  TON: 3,
  TRX: 2,
  BTC: 8,
  ETH: 8,
};

const CRYPTOMUS_API_BASE = "https://api.cryptomus.com";
const BOT_CONFIG_PATH = path.resolve(__dirname, "..", "..", "bot_config.json");

function loadBotTopupConfig() {
  try {
    const raw = fs.readFileSync(BOT_CONFIG_PATH, "utf8");
    const parsed = JSON.parse(raw);
    return parsed?.topup || {};
  } catch (_) {
    return {};
  }
}

function getGatewayMethodConfig(methodKey, appStore = null) {
  const cfg = loadBotTopupConfig();
  const key = String(methodKey || "").toLowerCase();
  const base = cfg[key] || null;
  const isDummy = (v) => !v || v === "123456789" || v === "777000111" || v === "000000000";

  if (key === "kuraimi_pos") {
    const runtime = appStore && typeof appStore.getKuraimiSettings === "function" ? appStore.getKuraimiSettings() : {};
    const jeebRuntime = appStore && typeof appStore.getJeebSettings === "function" ? appStore.getJeebSettings() : {};
    const rawPosNumber = String(runtime.accountId || KURAIMI_POS_NUMBER || base?.account_id || "2220170").trim();
    const posNumber = !isDummy(rawPosNumber) ? rawPosNumber : "";
    const posName = String(runtime.accountName ?? KURAIMI_POS_NAME ?? base?.account_name ?? "متجر لونكس").trim();
    const yerPerUsd = Math.max(1, Number(runtime.yerPerUsd || process.env.KURAIMI_YER_PER_USD || jeebRuntime.yerPerUsd || JEEB_YER_PER_USD || YER_PER_USD || 550));
    const minLocal = Math.max(1, Number(runtime.minYer || process.env.KURAIMI_MIN_YER || jeebRuntime.minYer || JEEB_MIN_YER || 50));
    return {
      enabled: runtime.enabled !== undefined ? Boolean(runtime.enabled) : true,
      title_ar: "نقطة مشتريات كريمي",
      title_en: "Kuraimi POS",
      account_id: posNumber,
      account_name: posName,
      local_currency: "YER",
      yer_per_usd: yerPerUsd,
      min_local: minLocal,
      local_per_rub: Number((yerPerUsd / RUB_PER_USD).toFixed(4)),
      verification_channel: "sms",
    };
  }
  if (key === "kuraimi_bank" || key === "kuraimi") {
    const runtime = appStore && typeof appStore.getKuraimiBankSettings === "function" ? appStore.getKuraimiBankSettings() : {};
    const rawBankAcc = String(runtime.accountId || KURAIMI_BANK_ACCOUNT || base?.account_id || "3068499525").trim();
    const bankAcc = !isDummy(rawBankAcc) ? rawBankAcc : "";
    const bankName = String(runtime.accountName ?? KURAIMI_BANK_NAME ?? base?.account_name ?? "ياسين محمد احمد اليمني").trim();
    const region = String(runtime.region || KURAIMI_BANK_REGION || base?.region || "north").trim().toLowerCase() === "south" ? "south" : "north";
    const yerPerUsd = Math.max(1, Number(runtime.yerPerUsd || KURAIMI_BANK_YER_PER_USD || base?.yer_per_usd || 540));
    const southYerPerUsd = Math.max(1, Number(runtime.southYerPerUsd || YER_SOUTH_PER_USD || base?.south_yer_per_usd || 1650));
    const minLocal = Math.max(1, Number(runtime.minYer || process.env.KURAIMI_BANK_MIN_YER || base?.min_local || 50));
    return {
      enabled: runtime.enabled !== undefined ? Boolean(runtime.enabled) : true,
      title_ar: region === "south" ? "حساب بنك الكريمي (جنوبي)" : "حساب بنك الكريمي (شمالي)",
      title_en: region === "south" ? "Kuraimi Bank (South YER)" : "Kuraimi Bank (North YER)",
      account_id: bankAcc,
      account_name: bankName,
      region,
      local_currency: "YER",
      yer_per_usd: yerPerUsd,
      south_yer_per_usd: southYerPerUsd,
      min_local: minLocal,
      local_per_rub: Number((yerPerUsd / RUB_PER_USD).toFixed(4)),
      verification_channel: "sms",
    };
  }
  if (key === "binance") {
    const runtime = appStore && typeof appStore.getBinanceSettings === "function" ? appStore.getBinanceSettings() : {};
    const envPayId = String(BINANCE_PAY_ID || "").trim();
    const runtimeAcc = String(runtime.accountId || "").trim();
    const fileAcc = String(base?.account_id || "").trim();
    const effectiveAcc = !isDummy(runtimeAcc) ? runtimeAcc : (!isDummy(envPayId) ? envPayId : (!isDummy(fileAcc) ? fileAcc : "979688758"));
    let binanceApiReady = false;
    try {
      binanceApiReady = require("./binanceApiService").isBinanceApiConfigured();
    } catch (_) {}
    return {
      ...(base || {}),
      enabled: runtime.enabled !== undefined ? Boolean(runtime.enabled) : true,
      title_ar: base?.title_ar || "باينانس باي (Binance Pay)",
      title_en: base?.title_en || "Binance Pay (ID)",
      account_id: effectiveAcc,
      account_name: String(runtime.accountName ?? BINANCE_ACCOUNT_NAME ?? base?.account_name ?? "Yassin AL yemeni").trim(),
      local_currency: "USD",
      min_local: Math.max(0.5, Number(runtime.minUsd || process.env.BINANCE_MIN_USD || base?.min_local || 1)),
      rub_per_unit: Number(RUB_PER_USD || base?.rub_per_unit || 85),
      verification_channel: binanceApiReady ? "binance_api" : "email",
    };
  }
  if (key === "crypto_binance" || key === "crypto-binance" || key === "binance_deposit" || key === "binance_spot") {
    const runtime = appStore && typeof appStore.getBinanceSettings === "function" ? appStore.getBinanceSettings() : {};
    return {
      enabled: runtime.enabled !== undefined ? Boolean(runtime.enabled) : true,
      title_ar: "العملات الرقمية (Binance Direct)",
      title_en: "Crypto Deposit (Binance Direct)",
      account_id: "",
      account_name: String(runtime.accountName ?? BINANCE_ACCOUNT_NAME ?? "Yassin AL yemeni").trim(),
      local_currency: "USD",
      min_local: Math.max(0.5, Number(runtime.minUsd || process.env.BINANCE_MIN_USD || 1)),
      rub_per_unit: Number(RUB_PER_USD || 85),
      verification_channel: "binance_api",
    };
  }
  if (key !== "jeeb") {
    return base;
  }

  const runtime = appStore && typeof appStore.getJeebSettings === "function" ? appStore.getJeebSettings() : {};
  const fileAcc = String(base?.account_id || "").trim();
  const rawAcc = runtime.accountId !== undefined
    ? String(runtime.accountId || "").trim()
    : (JEEB_ACCOUNT_ID || fileAcc);
  const effectivePrimaryAcc = !isDummy(rawAcc) ? rawAcc : "";
  const altAccRaw = runtime.altAccountId !== undefined
    ? String(runtime.altAccountId || "").trim()
    : String(JEEB_ALT_ACCOUNT_ID || base?.alt_account_id || "3093092").trim();
  const effectiveAltAcc = !isDummy(altAccRaw) ? altAccRaw : "";
  const effectiveDisplayAcc = effectivePrimaryAcc || effectiveAltAcc;
  const yerPerUsd = Math.max(1, Number(runtime.yerPerUsd || JEEB_YER_PER_USD || base?.yer_per_usd || YER_PER_USD || 550));
  const minLocal = Math.max(1, Number(runtime.minYer || JEEB_MIN_YER || base?.min_local || 50));
  const localPerRub = Number((yerPerUsd / RUB_PER_USD).toFixed(4));

  return {
    ...(base || {}),
    enabled: runtime.enabled !== undefined ? Boolean(runtime.enabled) : true,
    title_ar: base?.title_ar || "محفظة جيب",
    title_en: base?.title_en || "Jaib Wallet",
    account_id: effectiveDisplayAcc,
    primary_account_id: effectivePrimaryAcc,
    alt_account_id: effectiveAltAcc,
    account_name: String(runtime.accountName ?? JEEB_ACCOUNT_NAME ?? base?.account_name ?? "ياسين علي اليمني").trim(),
    local_currency: "YER",
    yer_per_usd: yerPerUsd,
    min_local: minLocal,
    local_per_rub: localPerRub,
    verification_channel: "sms",
  };
}

function buildPublicUrl(pathname, params = {}) {
  const base = String(
    (typeof getRuntimePublicBaseUrl === "function" ? getRuntimePublicBaseUrl() : "") || PUBLIC_BASE_URL || ""
  ).replace(/\/+$/, "");
  if (!base) return "";
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && String(v) !== "") {
      query.set(k, String(v));
    }
  }
  const qs = query.toString();
  return `${base}${pathname}${qs ? `?${qs}` : ""}`;
}

function rubToUsd(amountRub) {
  return Number((Number(amountRub || 0) / Math.max(1, Number(RUB_PER_USD || USD_TO_RUB_RATE || 85))).toFixed(2));
}

function usdToRub(amountUsd) {
  return Number((Number(amountUsd || 0) * Math.max(1, Number(RUB_PER_USD || USD_TO_RUB_RATE || 85))).toFixed(2));
}

function localToRub(methodKey, amountLocal, options = {}) {
  const amount = Number(amountLocal || 0);
  const method = String(methodKey || "").toLowerCase();
  const cfg = getGatewayMethodConfig(method, options.appStore || null);
  if (!cfg || !Number.isFinite(amount) || amount <= 0) return 0;

  if (method === "binance" || method === "crypto_binance") {
    const rubPerUsd = Number(cfg.rub_per_unit || RUB_PER_USD || 85);
    return Number((amount * rubPerUsd).toFixed(2));
  }

  if (method === "jeeb" || method === "kuraimi_pos" || method === "kuraimi_bank") {
    const srcCurr = String(options.currency || "YER").trim().toUpperCase();
    const yerPerUsd = Math.max(1, Number(cfg.yer_per_usd || YER_PER_USD || 550));
    let usdAmount = 0;
    if (srcCurr === "USD") {
      usdAmount = amount;
    } else if (srcCurr === "SAR") {
      usdAmount = amount / Math.max(0.01, Number(SAR_PER_USD || 3.75));
    } else {
      usdAmount = amount / yerPerUsd;
    }
    return Number((usdAmount * RUB_PER_USD).toFixed(2));
  }

  const localPerRub = Number(cfg.local_per_rub || 0);
  if (!Number.isFinite(localPerRub) || localPerRub <= 0) return 0;
  return Number((amount / localPerRub).toFixed(2));
}

function buildCryptoAssetKeyboard(lang = "ar") {
  return {
    inline_keyboard: [
      [
        { text: "USDT", callback_data: "topup:crypto:asset:USDT" },
        { text: "TON", callback_data: "topup:crypto:asset:TON" },
        { text: "TRX", callback_data: "topup:crypto:asset:TRX" },
      ],
      [
        { text: "BTC", callback_data: "topup:crypto:asset:BTC" },
        { text: "ETH", callback_data: "topup:crypto:asset:ETH" },
      ],
      [{ text: t(lang, "common_back"), callback_data: "service:balance_topup" }],
    ],
  };
}

function buildCryptoInvoiceKeyboard(payUrl, lang = "ar") {
  return {
    inline_keyboard: [
      [{ text: lang === "ar" ? "💳 فتح رابط الدفع" : "💳 Open Payment Link", url: payUrl }],
      [{ text: lang === "ar" ? "↩️ رجوع" : "↩️ Back", callback_data: "service:balance_topup" }],
    ],
  };
}

function buildCryptomusPayKeyboard(payUrl, lang = "ar") {
  return {
    inline_keyboard: [
      [{ text: lang === "ar" ? "🔗 اضغط هنا للانتقال لصفحة الدفع" : "🔗 Pay Now", url: payUrl }],
      [{ text: lang === "ar" ? "↩️ رجوع" : "↩️ Back", callback_data: "service:balance_topup" }],
    ],
  };
}

function roundNumber(value, digits = 2) {
  const factor = Math.pow(10, digits);
  return Math.ceil(Number(value) * factor) / factor;
}

async function callCryptoPayApi(method, payload = {}) {
  if (!CRYPTO_PAY_TOKEN) {
    throw new Error("CRYPTO_PAY_TOKEN is missing");
  }

  const response = await axios.post(`${CRYPTO_PAY_BASE_URL}/${method}`, payload, {
    headers: {
      "Crypto-Pay-API-Token": CRYPTO_PAY_TOKEN,
      "Content-Type": "application/json",
    },
    timeout: 20000,
  });

  if (!response?.data?.ok) {
    const errName = response?.data?.error?.name || "unknown_error";
    throw new Error(`Crypto Pay API error: ${errName}`);
  }

  return response.data.result;
}

function findDirectRate(rates, source, target) {
  const direct = rates.find((item) => item.source === source && item.target === target);
  if (direct && Number(direct.rate) > 0) return Number(direct.rate);
  return null;
}

function resolveAssetToRubRate(rates, asset) {
  const directAssetRub = findDirectRate(rates, asset, "RUB");
  if (directAssetRub) return directAssetRub;

  const directRubAsset = findDirectRate(rates, "RUB", asset);
  if (directRubAsset) return 1 / directRubAsset;

  const assetUsdt = findDirectRate(rates, asset, "USDT");
  const usdtRub = findDirectRate(rates, "USDT", "RUB");
  if (assetUsdt && usdtRub) return assetUsdt * usdtRub;

  const assetUsd = findDirectRate(rates, asset, "USD");
  const usdRub = findDirectRate(rates, "USD", "RUB");
  if (assetUsd && usdRub) return assetUsd * usdRub;

  return null;
}

async function fetchCryptoExchangeRates() {
  const result = await callCryptoPayApi("getExchangeRates", {});
  if (Array.isArray(result)) return result;
  if (Array.isArray(result?.rates)) return result.rates;
  return [];
}

async function convertRubToAssetAmount(amountRub, asset) {
  const rates = await fetchCryptoExchangeRates();
  const assetToRub = resolveAssetToRubRate(rates, asset);
  if (!assetToRub || !Number.isFinite(assetToRub) || assetToRub <= 0) {
    throw new Error(`Missing exchange rate for ${asset}/RUB`);
  }

  const precision = CRYPTO_ASSET_PRECISION[asset] || 6;
  return roundNumber(Number(amountRub) / assetToRub, precision);
}

async function convertAssetAmountToRub(amountAsset, asset) {
  const rates = await fetchCryptoExchangeRates();
  const assetToRub = resolveAssetToRubRate(rates, asset);
  if (!assetToRub || !Number.isFinite(assetToRub) || assetToRub <= 0) {
    throw new Error(`Missing exchange rate for ${asset}/RUB`);
  }

  return roundNumber(Number(amountAsset) * assetToRub, 2);
}

function cryptomusSignFromBodyString(rawBody, apiKey) {
  return crypto
    .createHash("md5")
    .update(Buffer.from(rawBody, "utf8").toString("base64") + String(apiKey || ""))
    .digest("hex");
}

async function createCryptomusPayment(amountUsd, userId) {
  if (!CRYPTOMUS_MERCHANT_ID || !CRYPTOMUS_API_KEY) {
    throw new Error("Cryptomus credentials are missing");
  }

  const normalizedUsd = Number(Number(amountUsd).toFixed(2));
  if (!Number.isFinite(normalizedUsd) || normalizedUsd <= 0) {
    throw new Error("Invalid USD amount");
  }

  const orderId = `vxcm_${Number(userId)}_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
  const bodyObj = {
    amount: String(normalizedUsd),
    currency: "USD",
    order_id: orderId,
  };
  const rawBody = JSON.stringify(bodyObj);
  const sign = cryptomusSignFromBodyString(rawBody, CRYPTOMUS_API_KEY);

  const response = await axios.post(`${CRYPTOMUS_API_BASE}/v1/payment`, bodyObj, {
    headers: {
      merchant: CRYPTOMUS_MERCHANT_ID,
      sign,
      "Content-Type": "application/json",
    },
    timeout: 20000,
  });

  if (!response?.data || response.data.state === 1) {
    throw new Error(`Cryptomus API error: ${response?.data?.message || "unknown_error"}`);
  }

  const result = response.data.result || response.data;
  const payUrl = result?.url || result?.payment_url;
  if (!payUrl) {
    throw new Error("Cryptomus payment URL is missing");
  }

  return {
    orderId,
    amountUsd: normalizedUsd,
    payUrl,
    invoiceId: String(result?.uuid || result?.invoice_uuid || ""),
    rawResult: result,
  };
}

function safeHexOrStringEqual(a, b) {
  const s1 = String(a || "").trim().toLowerCase();
  const s2 = String(b || "").trim().toLowerCase();
  if (!s1 || !s2 || s1.length !== s2.length) return false;
  return crypto.timingSafeEqual(Buffer.from(s1, "utf8"), Buffer.from(s2, "utf8"));
}

function verifyCryptomusWebhookSignature(rawBody, signatureHeader, parsedBody = null) {
  if (!CRYPTOMUS_API_KEY) return false;

  const headerSig = String(signatureHeader || "").trim();
  if (headerSig) {
    const expected = cryptomusSignFromBodyString(rawBody, CRYPTOMUS_API_KEY);
    return safeHexOrStringEqual(expected, headerSig);
  }

  // Fallback per Cryptomus docs: sign sent inside JSON body (`{ ..., sign: "..." }`), signed over body JSON without `sign`
  const bodyObj = parsedBody && typeof parsedBody === "object" ? parsedBody : (() => {
    try { return JSON.parse(rawBody || "{}"); } catch (_) { return null; }
  })();
  const bodySig = String(bodyObj?.sign || "").trim();
  if (!bodySig) return false;

  const { sign: _omitted, __signature: _omittedSig, ...withoutSign } = bodyObj;
  const compactJson = JSON.stringify(withoutSign);
  const expectedCompact = cryptomusSignFromBodyString(compactJson, CRYPTOMUS_API_KEY);
  if (safeHexOrStringEqual(expectedCompact, bodySig)) return true;

  const strippedRaw = String(rawBody || "")
    .replace(/,\s*"sign"\s*:\s*"[^"]*"/, "")
    .replace(/"sign"\s*:\s*"[^"]*"\s*,?/, "");
  if (strippedRaw && strippedRaw !== rawBody) {
    const expectedStripped = cryptomusSignFromBodyString(strippedRaw, CRYPTOMUS_API_KEY);
    if (safeHexOrStringEqual(expectedStripped, bodySig)) return true;
  }

  return false;
}

async function checkCryptoPayInvoices(invoiceIds = []) {
  if (!CRYPTO_PAY_TOKEN) return [];
  const ids = (Array.isArray(invoiceIds) ? invoiceIds : [invoiceIds])
    .map((x) => Number(x))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (!ids.length) return [];
  const res = await callCryptoPayApi("getInvoices", { invoice_ids: ids.join(",") });
  if (Array.isArray(res?.items)) return res.items;
  if (Array.isArray(res)) return res;
  return [];
}

async function checkCryptomusPaymentInfo({ orderId = "", uuid = "" } = {}) {
  if (!CRYPTOMUS_MERCHANT_ID || !CRYPTOMUS_API_KEY) return null;
  const bodyObj = {};
  if (uuid) bodyObj.uuid = String(uuid).trim();
  if (orderId) bodyObj.order_id = String(orderId).trim();
  if (!bodyObj.uuid && !bodyObj.order_id) return null;

  const rawBody = JSON.stringify(bodyObj);
  const sign = cryptomusSignFromBodyString(rawBody, CRYPTOMUS_API_KEY);
  const response = await axios.post(`${CRYPTOMUS_API_BASE}/v1/payment/info`, bodyObj, {
    headers: {
      merchant: CRYPTOMUS_MERCHANT_ID,
      sign,
      "Content-Type": "application/json",
    },
    timeout: 15000,
    validateStatus: () => true,
  });
  if (!response?.data || response.data.state === 1) return null;
  return response.data.result || null;
}

async function sendTopupHome(bot, chatId, options = {}) {
  const lang = options.lang || "ar";
  const balanceRub = Number(options.user?.balance || 0);
  const balanceUsd = options.user ? getUserUsdBalance(options.user) : Number((balanceRub / RUB_PER_USD).toFixed(2));
  const formattedBalance = options.user ? formatUserBalance(options.user) : `${balanceUsd.toFixed(2)}$`;
  const text = lang === "ar"
    ? [
      "💠  𝐓 𝐨 𝐩 𝐒 𝐈 𝐌  💠",
      "━━━━━━━━━━━━━━━━━━━",
      "♦️ ❨ الـمـحـفـظـــة والـرصـيـــد ❩ ♦️",
      `💰 رصيدك الحالي: <b>${escapeHtml(formattedBalance)}</b>`,
      `💵 يعادل بالدولار: <code>$${balanceUsd.toFixed(2)}</code>`,
      "💡 يمكنك شحن حسابك عبر بوابات الدفع الآمنة والتلقائية.",
      "💡 الرصيد لا يمتلك تاريخ صلاحية وسيبقى محفوظاً.",
      "━━━━━━━━━━━━━━━━━━━",
      "⬇️ يرجى اختيار طريقة الدفع لإيداع الرصيد ⬇️",
    ].join("\n")
    : [
      "💠  𝐓 𝐨 𝐩 𝐒 𝐈 𝐌  💠",
      "━━━━━━━━━━━━━━━━━━━",
      "♦️ ❨ W A L L E T   &   B A L A N C E ❩ ♦️",
      `💰 Current Balance: <b>${escapeHtml(formattedBalance)}</b>`,
      `💵 USD Equivalent: <code>$${balanceUsd.toFixed(2)}</code>`,
      "💡 Top up your account via secure automated payment gateways.",
      "💡 Balance does not expire and stays in your wallet.",
      "━━━━━━━━━━━━━━━━━━━",
      "⬇️ Please choose a payment method to deposit ⬇️",
    ].join("\n");

  const kb = getTopupHomeKeyboard(lang, options.appStore || null);
  const webAppUrl = buildPublicUrl("/webapp/app", {
    lang,
    screen: "payment",
    user_id: Number(options.user?.userId || 0) || "",
    v: String(process.env.WEBAPP_VERSION || "2026-12-25-2"),
  });
  if (webAppUrl && /^https:\/\//i.test(webAppUrl)) {
    kb.inline_keyboard.unshift([
      {
        text: lang === "ar" ? "🌐 فتح تطبيق الشحن المصغر (الأسرع)" : "🌐 Open Official Payment Mini App",
        web_app: { url: webAppUrl },
        style: "primary",
      },
    ]);
  }
  return sendOrEditMessage(bot, chatId, text, kb, options.messageId, "sendTopupHome");
}

async function sendCountryTopupMenu(bot, chatId, country, options = {}) {
  const lang = options.lang || "ar";
  const map = {
    saudi: { text: t(lang, "topup_country_saudi"), keyboard: getSaudiTopupKeyboard(lang) },
    yemen: { text: t(lang, "topup_country_yemen"), keyboard: getYemenTopupKeyboard(lang) },
    egypt: { text: t(lang, "topup_country_egypt"), keyboard: getEgyptTopupKeyboard(lang) },
    global: { text: t(lang, "topup_country_global"), keyboard: getGlobalTopupKeyboard(lang) },
  };

  if (!map[country]) {
    return sendTopupHome(bot, chatId, options);
  }

  return sendOrEditMessage(bot, chatId, map[country].text, map[country].keyboard, options.messageId, `sendCountryTopupMenu.${country}`);
}

async function sendStarsPrompt(bot, chatId, options = {}) {
  const lang = options.lang || "ar";
  const text = [t(lang, "topup_stars_title"), "", t(lang, "topup_stars_price"), "", t(lang, "topup_stars_prompt")].join("\n");

  return sendOrEditMessage(
    bot,
    chatId,
    text,
    { inline_keyboard: [[{ text: t(lang, "common_back"), callback_data: "service:balance_topup" }]] },
    options.messageId,
    "sendStarsPrompt"
  );
}

async function sendCryptoAssetPrompt(bot, chatId, options = {}) {
  const lang = options.lang || "ar";
  const text = lang === "ar"
    ? "🪙 اختر عملة الدفع عبر Crypto Pay:\n\nUSDT / TON / TRX / BTC / ETH"
    : "🪙 Choose your Crypto Pay currency:\n\nUSDT / TON / TRX / BTC / ETH";

  return sendOrEditMessage(
    bot,
    chatId,
    text,
    buildCryptoAssetKeyboard(lang),
    options.messageId,
    "sendCryptoAssetPrompt"
  );
}

async function sendCryptoAmountPrompt(bot, chatId, asset, options = {}) {
  const lang = options.lang || "ar";
  const text = lang === "ar"
    ? `💵 تم اختيار ${asset}\n\nأرسل مبلغ الشحن بالدولار الأمريكي (USD $). مثال: 5`
    : `💵 ${asset} selected\n\nSend top-up amount in US Dollars (USD $). Example: 5`;

  return sendOrEditMessage(
    bot,
    chatId,
    text,
    { inline_keyboard: [[{ text: t(lang, "common_back"), callback_data: "topup:auto:crypto" }]] },
    options.messageId,
    "sendCryptoAmountPrompt"
  );
}

async function sendCryptoInvoiceCheckout(bot, chatId, data, options = {}) {
  const lang = options.lang || "ar";
  const usdVal = Number(data.amountUsd ?? (Number(data.amountRub || 0) / Math.max(1, RUB_PER_USD))).toFixed(2);
  const text = lang === "ar"
    ? [
      "✅ تم إنشاء فاتورة Crypto Pay",
      "",
      `💰 المبلغ: $${usdVal} USD`,
      `🪙 العملة: ${data.asset}`,
      `🔢 المطلوب دفعه: ${data.amountAsset} ${data.asset}`,
      "",
      "اضغط زر الدفع لإكمال العملية.",
    ].join("\n")
    : [
      "✅ Crypto Pay invoice created",
      "",
      `💰 Amount: $${usdVal} USD`,
      `🪙 Asset: ${data.asset}`,
      `🔢 To pay: ${data.amountAsset} ${data.asset}`,
      "",
      "Press the payment button to complete checkout.",
    ].join("\n");

  return safeTelegramCall("sendCryptoInvoiceCheckout", () =>
    bot.sendMessage(chatId, text, {
      parse_mode: "HTML",
      reply_markup: buildCryptoInvoiceKeyboard(data.payUrl, lang),
    })
  );
}

async function sendCryptomusUsdPrompt(bot, chatId, options = {}) {
  const lang = options.lang || "ar";
  const text = lang === "ar"
    ? [
      "💠  𝐓 𝐨 𝐩 𝐒 𝐈 𝐌  💠",
      "━━━━━━━━━━━━━━━━━━━",
      "♦️ ❨ تـحـديـــد مـبـلـــغ الإيـــداع ❩ ♦️",
      "💡 الدفع يتم عبر بوابة Cryptomus العالمية والآمنة.",
      "💡 يمكنك الدفع بأي عملة رقمية (USDT, TRX, BTC...).",
      "💡 سيتم تحويل القيمة تلقائياً إلى رصيد في حسابك.",
      "━━━━━━━━━━━━━━━━━━━",
      "⬇️ يرجى إرسال المبلغ بالدولار ($) في رسالة الآن ⬇️",
    ].join("\n")
    : [
      "💠  𝐓 𝐨 𝐩 𝐒 𝐈 𝐌  💠",
      "━━━━━━━━━━━━━━━━━━━",
      "♦️ ❨ D E P O S I T   A M O U N T ❩ ♦️",
      "💡 Payment is processed via secure Cryptomus gateway.",
      "💡 You can pay with any crypto coin and network.",
      "💡 Value will be converted to your wallet balance automatically.",
      "━━━━━━━━━━━━━━━━━━━",
      "⬇️ Please send the amount in USD ($) now ⬇️",
    ].join("\n");

  return sendOrEditMessage(
    bot,
    chatId,
    text,
    { inline_keyboard: [[{ text: t(lang, "common_back"), callback_data: "service:balance_topup" }]] },
    options.messageId,
    "sendCryptomusUsdPrompt"
  );
}

async function sendCryptomusInvoiceCard(bot, chatId, payload, options = {}) {
  const lang = options.lang || "ar";
  const text = lang === "ar"
    ? [
      "💠  𝐓 𝐨 𝐩 𝐒 𝐈 𝐌  💠",
      "━━━━━━━━━━━━━━━━━━━",
      "♦️ ❨ فـاتـــورة الإيـــداع (الـكـريـبـتـو) ❩ ♦️",
      `💰 المبلغ المطلوب: ${payload.amountUsd.toFixed(2)}$`,
      "🔗 بوابة الدفع: Cryptomus (آمن وموثق)",
      "⏳ صلاحية الفاتورة: ساعة واحدة من الآن.",
      "━━━━━━━━━━━━━━━━━━━",
      "⚠️ الرصيد سيصل حسابك تلقائياً فور تأكيد شبكة البلوكتشين.",
      "⬇️ اضغط على الزر أدناه للانتقال لصفحة الدفع ⬇️",
    ].join("\n")
    : [
      "💠  𝐓 𝐨 𝐩 𝐒 𝐈 𝐌  💠",
      "━━━━━━━━━━━━━━━━━━━",
      "♦️ ❨ C R Y P T O   D E P O S I T   I N V O I C E ❩ ♦️",
      `💰 Required amount: ${payload.amountUsd.toFixed(2)}$`,
      "🔗 Gateway: Cryptomus (Secure & Verified)",
      "⏳ Invoice validity: 1 hour.",
      "━━━━━━━━━━━━━━━━━━━",
      "⚠️ Balance will be added automatically after blockchain confirmation.",
      "⬇️ Tap the button below to open the payment page ⬇️",
    ].join("\n");

  return safeTelegramCall("sendCryptomusInvoiceCard", () =>
    bot.sendMessage(chatId, text, {
      parse_mode: "HTML",
      reply_markup: buildCryptomusPayKeyboard(payload.payUrl, lang),
      disable_web_page_preview: true,
    })
  );
}

async function sendJeebTopupMenu(bot, chatId, options = {}) {
  const lang = options.lang || "ar";
  const isAr = lang === "ar";
  const userId = Number(options.userId || 0);
  const cfg = getGatewayMethodConfig("jeeb", options.appStore || null);
  const primaryAccount = String(cfg?.primary_account_id || "").trim();
  const altAccount = String(cfg?.alt_account_id || "").trim();
  const accountId = String(cfg?.account_id || primaryAccount || altAccount || "").trim();
  const accountName = String(cfg?.account_name || "").trim();
  const yerPerUsd = Math.max(1, Number(cfg?.yer_per_usd || YER_PER_USD || 550));
  const minYer = Math.max(1, Number(cfg?.min_local || JEEB_MIN_YER || 50));

  if (cfg?.enabled === false) {
    return sendOrEditMessage(
      bot,
      chatId,
      isAr
        ? "🔴 <b>محفظة جيب متوقفة مؤقتاً للصيانة</b>\n\nيرجى اختيار وسيلة دفع أخرى من القائمة."
        : "🔴 <b>Jaib Wallet is temporarily paused</b>\n\nPlease choose another payment method.",
      { inline_keyboard: [[{ text: t(lang, "common_back"), callback_data: "service:balance_topup" }]] },
      options.messageId,
      "sendJeebTopupMenu.disabled"
    );
  }

  if (!accountId || accountId === "123456789" || accountId === "777000111" || accountId === "000000000") {
    const unconfText = isAr
      ? [
          "📲 <b>محفظة جيب (Jaib) — الدفع التلقائي</b>",
          "━━━━━━━━━━━━━━━━━━━",
          "⚠️ عذراً، لم يقم مالك البوت بإضافة رقم محفظة جيب المستلم بعد.",
          "يرجى التواصل مع الدعم الفني أو اختيار وسيلة دفع أخرى.",
        ].join("\n")
      : [
          "📲 <b>Jaib Wallet — Auto Top-up</b>",
          "━━━━━━━━━━━━━━━━━━━",
          "⚠️ Receiver Jaib wallet number is not configured by the owner yet.",
          "Please contact support or choose another payment method.",
        ].join("\n");
    return sendOrEditMessage(
      bot,
      chatId,
      unconfText,
      { inline_keyboard: [[{ text: t(lang, "common_back"), callback_data: "service:balance_topup" }]] },
      options.messageId,
      "sendJeebTopupMenu.unconfigured"
    );
  }

  const lines = isAr
    ? [
        "📲 <b>شحن الرصيد عبر محفظة جيب (تلقائي 24/7)</b>",
        "━━━━━━━━━━━━━━━━━━━",
        ...(primaryAccount ? [`🏦 <b>رقم الحساب:</b> <code>${escapeHtml(primaryAccount)}</code>`] : []),
        ...(altAccount ? [`🔢 <b>الرقم البديل:</b> <code>${escapeHtml(altAccount)}</code>`] : []),
        ...(!primaryAccount && !altAccount ? [`🏦 <b>حساب محفظة جيب:</b> <code>${escapeHtml(accountId)}</code>`] : []),
        ...(accountName ? [`👤 <b>اسم المستلم:</b> ${escapeHtml(accountName)}`] : []),
        `💱 <b>سعر الصرف:</b> كل <code>$1.00</code> = <code>${yerPerUsd} ر.ي</code>`,
        `📉 <b>الحد الأدنى للإيداع:</b> <code>${minYer} ر.ي</code>`,
        "━━━━━━━━━━━━━━━━━━━",
        "1️⃣ حوّل المبلغ المطلوب من تطبيق <b>جيب (Jaib)</b> إلى الرقم البديل أو الحساب أعلاه (اضغط على الرقم للنسخ).",
        "2️⃣ بعد إتمام التحويل، افتح <b>«التطبيق المصغر»</b> أو اضغط <b>«🔍 تحقق من الدفع داخل البوت»</b> وأدخل <b>المبلغ + رقم جوالك المرسل أو الرقم البديل</b> ليتم شحن رصيدك فوراً وتلقائياً.",
      ]
    : [
        "📲 <b>Top Up via Jaib Wallet (Auto 24/7)</b>",
        "━━━━━━━━━━━━━━━━━━━",
        ...(primaryAccount ? [`🏦 <b>Account Number:</b> <code>${escapeHtml(primaryAccount)}</code>`] : []),
        ...(altAccount ? [`🔢 <b>Alternative Number:</b> <code>${escapeHtml(altAccount)}</code>`] : []),
        ...(!primaryAccount && !altAccount ? [`🏦 <b>Jaib Account:</b> <code>${escapeHtml(accountId)}</code>`] : []),
        ...(accountName ? [`👤 <b>Recipient:</b> ${escapeHtml(accountName)}`] : []),
        `💱 <b>Exchange Rate:</b> <code>$1.00</code> = <code>${yerPerUsd} YER</code>`,
        `📉 <b>Minimum Deposit:</b> <code>${minYer} YER</code>`,
        "━━━━━━━━━━━━━━━━━━━",
        "1️⃣ Transfer the desired amount in <b>Jaib</b> app to the account above (tap to copy).",
        "2️⃣ After sending, open the <b>Mini App</b> or tap <b>🔍 Verify in Bot Chat</b> and enter <b>Amount + your phone or alternative number</b> for instant automatic credit.",
      ];

  const hasPendingJeeb = Boolean(
    options.appStore &&
      Array.isArray(options.appStore.transactions) &&
      options.appStore.transactions.some(
        (tx) =>
          tx.type === "topup_gateway_pending" &&
          tx.status === "pending" &&
          String(tx.gatewayMethod || "").toLowerCase() === "jeeb" &&
          Number(tx.userId) === userId
      )
  );

  const inline_keyboard = [];

  const webAppUrl = buildPublicUrl("/webapp/recharge", {
    method: "jeeb",
    lang,
    user_id: userId,
    v: String(process.env.WEBAPP_VERSION || "2026-04-30-1"),
  });
  if (webAppUrl && /^https:\/\//i.test(webAppUrl)) {
    inline_keyboard.push([
      {
        text: isAr ? "🌐 الدفع والشحن عبر التطبيق المصغر" : "🌐 Pay & Top Up via Mini App",
        web_app: { url: webAppUrl },
        style: "primary",
      },
    ]);
  }

  inline_keyboard.push([
    {
      text: isAr ? "🔍 تحقق من الدفع داخل البوت" : "🔍 Verify Payment in Bot",
      callback_data: "topup:jeeb:submit",
    },
  ]);

  if (hasPendingJeeb) {
    inline_keyboard.push([
      {
        text: isAr ? "🗑 إلغاء طلبي المعلق وإعادة الإرسال" : "🗑 Cancel Pending & Retry",
        callback_data: "topup:jeeb:cancel_pending",
        style: "danger",
      },
    ]);
  }

  inline_keyboard.push([{ text: t(lang, "common_back"), callback_data: "service:balance_topup" }]);

  return sendOrEditMessage(
    bot,
    chatId,
    lines.join("\n"),
    { inline_keyboard },
    options.messageId,
    "sendJeebTopupMenu"
  );
}

async function sendKuraimiBankMenu(bot, chatId, options = {}) {
  const lang = options.lang || "ar";
  const isAr = lang === "ar";
  const userId = Number(options.userId || 0);
  const cfg = getGatewayMethodConfig("kuraimi_bank", options.appStore || null);
  const accNumber = String(cfg?.account_id || "").trim();
  const accName = String(cfg?.account_name || "").trim();
  const region = cfg?.region === "south" ? "south" : "north";
  const yerPerUsd = Math.max(1, Number(cfg?.yer_per_usd || KURAIMI_BANK_YER_PER_USD || 540));
  const southYerPerUsd = Math.max(1, Number(cfg?.south_yer_per_usd || YER_SOUTH_PER_USD || 1650));
  const minYer = Math.max(1, Number(cfg?.min_local || JEEB_MIN_YER || 50));

  if (cfg?.enabled === false) {
    return sendOrEditMessage(
      bot,
      chatId,
      isAr
        ? "🔴 <b>حساب بنك الكريمي متوقف مؤقتاً للصيانة</b>\n\nيرجى اختيار وسيلة دفع أخرى من القائمة."
        : "🔴 <b>Kuraimi Bank is temporarily paused</b>\n\nPlease choose another payment method.",
      { inline_keyboard: [[{ text: t(lang, "common_back"), callback_data: "service:balance_topup" }]] },
      options.messageId,
      "sendKuraimiBankMenu.disabled"
    );
  }

  if (!accNumber) {
    return sendOrEditMessage(
      bot,
      chatId,
      isAr
        ? "⚠️ لم يتم ضبط رقم حساب بنك الكريمي بعد. يرجى اختيار وسيلة أخرى أو التواصل مع الدعم."
        : "⚠️ Kuraimi Bank account is not configured yet.",
      {
        inline_keyboard: [
          [{ text: isAr ? "💬 تواصل مع الدعم" : "💬 Contact Support", url: SUPPORT_URL }],
          [{ text: t(lang, "common_back"), callback_data: "service:balance_topup" }],
        ],
      },
      options.messageId,
      "sendKuraimiBankMenu.unconfigured"
    );
  }

  const lines = isAr
    ? [
        `🏦 <b>الشحن عبر حساب بنك الكريمي (${region === "south" ? "جنوبي" : "شمالي فقط"})</b>`,
        "━━━━━━━━━━━━━━━━━━━",
        `🔢 <b>رقم الحساب:</b> <code>${escapeHtml(accNumber)}</code>`,
        ...(accName ? [`👤 <b>اسم صاحب الحساب:</b> ${escapeHtml(accName)}`] : []),
        `🌍 <b>نوع الحساب:</b> <b>${region === "south" ? "ريال جنوبي (عدن)" : "ريال شمالي (العملة القديمة / صنعاء)"}</b>`,
        `💱 <b>سعر الصرف (${region === "south" ? "جنوبي" : "شمالي"}):</b> كل <code>$1.00</code> = <code>${yerPerUsd} ر.ي</code>`,
        `📌 <b>سعر الريال الجنوبي للمرجع:</b> <code>$1.00 = ${southYerPerUsd} ر.ي</code>`,
        `📉 <b>الحد الأدنى للإيداع:</b> <code>${minYer} ر.ي</code>`,
        "━━━━━━━━━━━━━━━━━━━",
        ...(region === "north"
          ? ["⚠️ <b>تنبيه مهم:</b> هذا الحساب <b>شمالي فقط</b> — لا تحوّل من حساب جنوبي حتى لا يحدث فرق في العملة."]
          : []),
        "1️⃣ حوّل المبلغ المطلوب من تطبيق <b>الكريمي جوال</b> إلى رقم الحساب أعلاه (اضغط عليه للنسخ).",
        "2️⃣ بعد التحويل اضغط <b>«التطبيق المصغر»</b> أو <b>«🔍 تحقق من الدفع»</b> وأدخل <b>المبلغ + اسم المودِع</b> (كما يظهر في الكريمي) للشحن الفوري.",
      ]
    : [
        `🏦 <b>Top Up via Kuraimi Bank (${region === "south" ? "South YER" : "North YER Only"})</b>`,
        "━━━━━━━━━━━━━━━━━━━",
        `🔢 <b>Account Number:</b> <code>${escapeHtml(accNumber)}</code>`,
        ...(accName ? [`👤 <b>Account Name:</b> ${escapeHtml(accName)}`] : []),
        `🌍 <b>Account Type:</b> <b>${region === "south" ? "South YER (Aden)" : "North YER (Old Currency / Sana'a)"}</b>`,
        `💱 <b>Exchange Rate:</b> <code>$1.00</code> = <code>${yerPerUsd} YER</code>`,
        `📌 <b>South YER Reference Rate:</b> <code>$1.00 = ${southYerPerUsd} YER</code>`,
        `📉 <b>Minimum Deposit:</b> <code>${minYer} YER</code>`,
        "━━━━━━━━━━━━━━━━━━━",
        ...(region === "north"
          ? ["⚠️ <b>Important:</b> This is a <b>North YER account only</b>. Do not transfer from a South YER account."]
          : []),
        "1️⃣ Transfer via <b>Kuraimi</b> to the account number above (tap to copy).",
        "2️⃣ Open the <b>Mini App</b> or tap <b>🔍 Verify Payment</b> and enter <b>Amount + Depositor Name</b> (as shown in Kuraimi).",
      ];

  const webAppUrl = buildPublicUrl("/webapp/recharge", {
    method: "kuraimi_bank",
    lang,
    user_id: userId,
    v: String(process.env.WEBAPP_VERSION || "2026-04-30-1"),
  });
  const rows = [];
  if (webAppUrl && /^https:\/\//i.test(webAppUrl)) {
    rows.push([
      {
        text: isAr ? "🌐 تحقق من الدفع عبر التطبيق المصغر" : "🌐 Verify Payment in Mini App",
        web_app: { url: webAppUrl },
        style: "primary",
      },
    ]);
  }
  rows.push([
    {
      text: isAr ? "🔍 تحقق من الدفع داخل البوت" : "🔍 Verify Payment in Bot",
      callback_data: "topup:kuraimi_bank:submit",
    },
  ]);
  rows.push([{ text: t(lang, "common_back"), callback_data: "service:balance_topup" }]);

  return sendOrEditMessage(
    bot,
    chatId,
    lines.join("\n"),
    { inline_keyboard: rows },
    options.messageId,
    "sendKuraimiBankMenu"
  );
}

async function sendKuraimiPosMenu(bot, chatId, options = {}) {
  const lang = options.lang || "ar";
  const isAr = lang === "ar";
  const cfg = getGatewayMethodConfig("kuraimi_pos", options.appStore || null);
  const posNumber = String(cfg?.account_id || "").trim();
  const posName = String(cfg?.account_name || "").trim();
  const yerPerUsd = Math.max(1, Number(cfg?.yer_per_usd || YER_PER_USD || 550));
  const minYer = Math.max(1, Number(cfg?.min_local || JEEB_MIN_YER || 50));

  if (cfg?.enabled === false) {
    return sendOrEditMessage(
      bot,
      chatId,
      isAr
        ? "🔴 <b>نقطة مشتريات كريمي متوقفة مؤقتاً للصيانة</b>\n\nيرجى اختيار وسيلة دفع أخرى من القائمة."
        : "🔴 <b>Kuraimi POS is temporarily paused</b>\n\nPlease choose another payment method.",
      { inline_keyboard: [[{ text: t(lang, "common_back"), callback_data: "service:balance_topup" }]] },
      options.messageId,
      "sendKuraimiPosMenu.disabled"
    );
  }

  if (!posNumber) {
    const text = isAr
      ? [
          "🏪 <b>الشحن عبر نقطة مشتريات كريمي (حاسب)</b>",
          "━━━━━━━━━━━━━━━━━━━",
          "⚠️ لم يتم ضبط رقم نقطة المشتريات في إعدادات البوت بعد.",
          "يمكنك الشحن مؤقتاً بالتواصل المباشر مع الدعم الفني وسيتم تفعيل الشحن عبر النقطة فور إضافة الرقم من لوحة الإدارة.",
        ].join("\n")
      : [
          "🏪 <b>Top Up via Kuraimi POS</b>",
          "━━━━━━━━━━━━━━━━━━━",
          "⚠️ Kuraimi POS number is not configured yet.",
          "Please contact support to complete your deposit.",
        ].join("\n");

    return sendOrEditMessage(
      bot,
      chatId,
      text,
      {
        inline_keyboard: [
          [{ text: isAr ? "💬 تواصل مع الدعم للشحن" : "💬 Contact Support", url: SUPPORT_URL }],
          [{ text: t(lang, "common_back"), callback_data: "service:balance_topup" }],
        ],
      },
      options.messageId,
      "sendKuraimiPosMenu.unconfigured"
    );
  }

  const lines = isAr
    ? [
        "🏪 <b>الشحن عبر نقطة مشتريات كريمي (حاسب)</b>",
        "━━━━━━━━━━━━━━━━━━━",
        `🔢 <b>رقم نقطة المشتريات:</b> <code>${escapeHtml(posNumber)}</code>`,
        ...(posName ? [`🏷 <b>اسم النقطة:</b> ${escapeHtml(posName)}`] : []),
        `💱 <b>سعر الصرف:</b> كل <code>$1.00</code> = <code>${yerPerUsd} ر.ي</code>`,
        `📉 <b>الحد الأدنى:</b> <code>${minYer} ر.ي</code>`,
        "━━━━━━━━━━━━━━━━━━━",
        "1️⃣ ادفع المبلغ المطلوب عبر <b>نقطة مشتريات كريمي</b> للرقم أعلاه (اضغط عليه للنسخ).",
        "2️⃣ بعد السداد افتح <b>«التطبيق المصغر»</b> بالأسفل أو اضغط <b>«🔍 تحقق من الدفع»</b> وأدخل <b>المبلغ + رقم المرجع</b> (الموجود في رسالة/إيصال التحويل) ليتم شحن رصيدك فوراً وتلقائياً.",
      ]
    : [
        "🏪 <b>Top Up via Kuraimi POS</b>",
        "━━━━━━━━━━━━━━━━━━━",
        `🔢 <b>Kuraimi POS Number:</b> <code>${escapeHtml(posNumber)}</code>`,
        ...(posName ? [`🏷 <b>Store Name:</b> ${escapeHtml(posName)}`] : []),
        `💱 <b>Exchange Rate:</b> <code>$1.00</code> = <code>${yerPerUsd} YER</code>`,
        `📉 <b>Minimum Deposit:</b> <code>${minYer} YER</code>`,
        "━━━━━━━━━━━━━━━━━━━",
        "1️⃣ Pay via <b>Kuraimi POS</b> using the number above (tap to copy).",
        "2️⃣ Open the <b>Mini App</b> below and enter <b>Amount + Reference Number</b> from your transfer SMS/receipt for instant verification.",
      ];

  const webAppUrl = buildPublicUrl("/webapp/recharge", {
    method: "kuraimi_pos",
    lang,
    user_id: Number(options.userId || 0),
    v: String(process.env.WEBAPP_VERSION || "2026-04-30-1"),
  });
  const rows = [];
  if (webAppUrl && /^https:\/\//i.test(webAppUrl)) {
    rows.push([
      {
        text: isAr ? "🌐 تحقق من الدفع عبر التطبيق المصغر" : "🌐 Verify Payment in Mini App",
        web_app: { url: webAppUrl },
        style: "primary",
      },
    ]);
  }
  rows.push([
    {
      text: isAr ? "🔍 تحقق من الدفع داخل البوت" : "🔍 Verify Payment",
      callback_data: "topup:kuraimi_pos:submit",
    },
  ]);
  rows.push([{ text: t(lang, "common_back"), callback_data: "service:balance_topup" }]);

  return sendOrEditMessage(
    bot,
    chatId,
    lines.join("\n"),
    { inline_keyboard: rows },
    options.messageId,
    "sendKuraimiPosMenu"
  );
}

async function sendGatewayWebAppLauncher(bot, chatId, methodKey, options = {}) {
  const lang = options.lang || "ar";
  const userId = Number(options.userId || 0);
  const method = String(methodKey || "").toLowerCase();
  if (method === "jeeb") {
    return sendJeebTopupMenu(bot, chatId, options);
  }
  if (method === "kuraimi_bank") {
    return sendKuraimiBankMenu(bot, chatId, options);
  }
  if (method === "kuraimi_pos") {
    return sendKuraimiPosMenu(bot, chatId, options);
  }
  const methodCfg = getGatewayMethodConfig(method, options.appStore || null);
  if (!methodCfg) {
    return sendPlaceholderTopupMethod(bot, chatId, method, options);
  }
  if (methodCfg.enabled === false) {
    return sendOrEditMessage(
      bot,
      chatId,
      lang === "ar"
        ? "🔴 <b>هذه الوسيلة متوقفة مؤقتاً للصيانة</b>\n\nيرجى اختيار وسيلة دفع أخرى من القائمة."
        : "🔴 <b>This payment method is temporarily paused</b>\n\nPlease choose another method.",
      { inline_keyboard: [[{ text: t(lang, "common_back"), callback_data: "service:balance_topup" }]] },
      options.messageId,
      `sendGatewayWebAppLauncher.disabled.${method}`
    );
  }

  const webAppUrl = buildPublicUrl("/webapp/app", {
    method,
    lang,
    user_id: userId,
    screen: "payment",
    v: String(process.env.WEBAPP_VERSION || "2026-04-30-1"),
  });

  const methodLabel = lang === "ar"
    ? (methodCfg.title_ar || methodCfg.title_en || method)
    : (methodCfg.title_en || methodCfg.title_ar || method);
  const accId = String(methodCfg.account_id || "").trim();
  const accName = String(methodCfg.account_name || "").trim();

  const text = lang === "ar"
    ? [
      `💸 <b>${escapeHtml(methodLabel)}</b>`,
      "━━━━━━━━━━━━━━━━━━━",
      ...(accId && accId !== "123456789" ? [`🆔 <b>معرّف باينانس (Pay ID):</b> <code>${escapeHtml(accId)}</code>`] : []),
      ...(accName ? [`👤 <b>الاسم في باينانس:</b> <b>${escapeHtml(accName)}</b>`] : []),
      `📉 <b>الحد الأدنى للإيداع:</b> <code>$${Number(methodCfg.min_local || 1).toFixed(2)}</code>`,
      "━━━━━━━━━━━━━━━━━━━",
      "✨ حوّل المبلغ المطلوب بالـ USDT/USD ثم اضغط الزر أدناه لإدخال المبلغ ورقم العملية.",
    ].join("\n")
    : [
      `💸 <b>${escapeHtml(methodLabel)}</b>`,
      "━━━━━━━━━━━━━━━━━━━",
      ...(accId && accId !== "123456789" ? [`🆔 <b>Binance Pay ID:</b> <code>${escapeHtml(accId)}</code>`] : []),
      ...(accName ? [`👤 <b>Binance Name:</b> <b>${escapeHtml(accName)}</b>`] : []),
      `📉 <b>Minimum Deposit:</b> <code>$${Number(methodCfg.min_local || 1).toFixed(2)}</code>`,
      "━━━━━━━━━━━━━━━━━━━",
      "✨ Transfer the amount in USDT/USD then tap below to enter the amount and Transaction ID.",
    ].join("\n");

  const rows = [];
  if (webAppUrl && /^https:\/\//i.test(webAppUrl)) {
    rows.push([
      {
        text: lang === "ar" ? "🚀 فتح واجهة الدفع" : "🚀 Open Payment Web App",
        web_app: { url: webAppUrl },
      },
    ]);
  }
  rows.push([{ text: t(lang, "common_back"), callback_data: "service:balance_topup" }]);

  return sendOrEditMessage(bot, chatId, text, { inline_keyboard: rows }, options.messageId, `sendGatewayWebAppLauncher.${method}`);
}

async function createCryptoInvoiceForRub(userId, amountRub, asset) {
  const normalizedAsset = String(asset || "").toUpperCase();
  if (!CRYPTO_SUPPORTED_ASSETS.includes(normalizedAsset)) {
    throw new Error(`Unsupported crypto asset: ${asset}`);
  }

  const amountAsset = await convertRubToAssetAmount(amountRub, normalizedAsset);
  if (!Number.isFinite(amountAsset) || amountAsset <= 0) {
    throw new Error("Invalid converted crypto amount");
  }

  const payload = JSON.stringify({
    user_id: Number(userId),
    amount_rub: Number(amountRub),
    asset: normalizedAsset,
  });

  const invoice = await callCryptoPayApi("createInvoice", {
    asset: normalizedAsset,
    amount: String(amountAsset),
    payload,
  });

  const payUrl = invoice.bot_invoice_url || invoice.pay_url || invoice.mini_app_invoice_url || invoice.url || "";
  if (!payUrl) {
    throw new Error("Crypto Pay did not return a payment URL");
  }

  return {
    invoiceId: Number(invoice.invoice_id),
    payUrl,
    amountAsset,
    amountRub: Number(amountRub),
    asset: normalizedAsset,
    payload,
  };
}

async function sendStarsCheckout(bot, chatId, amountUsd, lang = "ar", appStore = null) {
  const usdVal = Math.max(0.5, Number(Number(amountUsd || 0).toFixed(2)));
  const starsAmount = Math.max(1, Math.ceil(usdVal * getStarsPerUsd(appStore)));
  const text = [
    t(lang, "topup_checkout_title"),
    "",
    `${t(lang, "topup_checkout_amount")}: $${usdVal.toFixed(2)} USD`,
    `${t(lang, "topup_checkout_stars")}: ${starsAmount} ⭐`,
    "",
    t(lang, "topup_checkout_hint"),
  ].join("\n");

  return safeTelegramCall("sendStarsCheckout", () =>
    bot.sendMessage(chatId, text, {
      parse_mode: "HTML",
      reply_markup: getStarsPayKeyboard(usdVal.toFixed(2), lang),
    })
  );
}

async function sendPlaceholderTopupMethod(bot, chatId, methodTitle, options = {}) {
  const lang = options.lang || "ar";
  const text = [`💳 ${methodTitle}`, "", t(lang, "topup_method_placeholder")].join("\n");

  return sendOrEditMessage(
    bot,
    chatId,
    text,
    {
      inline_keyboard: [
        [{ text: t(lang, "common_back"), callback_data: "service:balance_topup" }],
        [{ text: t(lang, "common_home"), callback_data: "menu:main" }],
      ],
    },
    options.messageId,
    "sendPlaceholderTopupMethod"
  );
}

function getStarsPerUsd(appStore = null) {
  const runtime = appStore && typeof appStore.getStarsSettings === "function"
    ? Number(appStore.getStarsSettings()?.starsPerUsd || 0)
    : 0;
  return Math.max(10, Math.round(Number(runtime || process.env.STARS_PER_USD || 50)));
}

async function createStarsInvoice(bot, chatId, amountUsd, lang = "ar", appStore = null) {
  const starsPerUsd = getStarsPerUsd(appStore);
  const usdVal = Math.max(0.5, Number(Number(amountUsd || 0).toFixed(2)));
  const starsAmount = Math.max(1, Math.ceil(usdVal * starsPerUsd));
  return safeTelegramCall("createStarsInvoice", () =>
    bot.sendInvoice(
      chatId,
      t(lang, "topup_invoice_title"),
      lang === "ar"
        ? `شحن رصيد بقيمة $${usdVal.toFixed(2)} دولار في حسابك لدى TopSIM`
        : `Add $${usdVal.toFixed(2)} USD to your TopSIM balance`,
      `topup_stars_usd_${usdVal.toFixed(2)}_${chatId}`,
      "",
      "XTR",
      [{ label: `TopSIM $${usdVal.toFixed(2)}`, amount: starsAmount }]
    )
  );
}

async function createStarsUsdInvoiceLink(bot, userId, amountUsd, lang = "ar", appStore = null) {
  const safeUsd = Number(Number(amountUsd || 0).toFixed(2));
  if (!Number.isFinite(safeUsd) || safeUsd < 0.5 || safeUsd > 500) {
    throw new Error("invalid_amount");
  }
  const starsPerUsd = getStarsPerUsd(appStore);
  const starsAmount = Math.max(1, Math.ceil(safeUsd * starsPerUsd));
  const payload = `topup_stars_usd_${safeUsd.toFixed(2)}_${Number(userId)}`;
  const title = lang === "ar" ? "شحن رصيد TopSIM" : "TopSIM Balance Top-up";
  const description = lang === "ar"
    ? `إضافة $${safeUsd.toFixed(2)} دولار فوراً إلى محفظتك عبر نجوم تيليجرام`
    : `Instant $${safeUsd.toFixed(2)} USD credit via Telegram Stars`;
  const prices = [{ label: `$${safeUsd.toFixed(2)} USD`, amount: starsAmount }];

  if (typeof bot.createInvoiceLink === "function") {
    try {
      const invoiceUrl = await bot.createInvoiceLink(title, description, payload, "", "XTR", prices);
      if (invoiceUrl) {
        return { mode: "link", invoiceUrl, starsAmount, amountUsd: safeUsd, starsPerUsd };
      }
    } catch (_err) {
      // Fall back to direct chat invoice when invoice links are unavailable
    }
  }
  await bot.sendInvoice(Number(userId), title, description, payload, "", "XTR", prices);
  return { mode: "chat", invoiceUrl: "", starsAmount, amountUsd: safeUsd, starsPerUsd };
}

async function createCryptoInvoiceForUsd(appStore, userId, amountUsd, asset = "USDT") {
  const safeUsd = Number(Number(amountUsd || 0).toFixed(2));
  if (!Number.isFinite(safeUsd) || safeUsd < 1 || safeUsd > 5000) {
    return { ok: false, error: "invalid_amount", message: "الحد الأدنى للشحن عبر العملات الرقمية هو $1.00." };
  }
  const safeAsset = CRYPTO_SUPPORTED_ASSETS.includes(String(asset || "").toUpperCase())
    ? String(asset).toUpperCase()
    : "USDT";
  const amountRub = Number((safeUsd * Math.max(1, RUB_PER_USD)).toFixed(2));

  if (CRYPTO_PAY_TOKEN) {
    const inv = await createCryptoInvoiceForRub(userId, amountRub, safeAsset);
    if (appStore && typeof appStore.addTransaction === "function") {
      appStore.addTransaction({
        type: "topup_crypto_pending",
        userId: Number(userId),
        amount: amountRub,
        cryptoAsset: safeAsset,
        cryptoAssetAmount: Number(inv.amountAsset || 0),
        cryptoInvoiceId: Number(inv.invoiceId),
        payUrl: inv.payUrl,
        serviceKey: "balance_topup",
        status: "pending",
      });
    }
    return {
      ok: true,
      provider: "cryptopay",
      invoiceId: inv.invoiceId,
      payUrl: inv.payUrl,
      asset: safeAsset,
      amountUsd: safeUsd,
      amountAsset: inv.amountAsset,
    };
  }

  if (CRYPTOMUS_MERCHANT_ID && CRYPTOMUS_API_KEY) {
    const cm = await createCryptomusPayment(safeUsd, userId);
    if (appStore && typeof appStore.addTransaction === "function") {
      appStore.addTransaction({
        type: "topup_cryptomus_pending",
        userId: Number(userId),
        amount: amountRub,
        amountUsd: safeUsd,
        usdAmount: safeUsd,
        cryptomusOrderId: cm.orderId,
        cryptomusInvoiceId: cm.invoiceId || "",
        orderId: cm.orderId,
        payUrl: cm.payUrl,
        serviceKey: "balance_topup",
        status: "pending",
      });
    }
    return {
      ok: true,
      provider: "cryptomus",
      invoiceId: cm.orderId,
      payUrl: cm.payUrl,
      asset: safeAsset,
      amountUsd: safeUsd,
      amountAsset: safeUsd,
    };
  }

  return {
    ok: false,
    error: "crypto_not_configured",
    message: "لم يتم تفعيل بوابة العملات الرقمية بعد. أضف CRYPTO_PAY_TOKEN أو بيانات Cryptomus في Render.",
  };
}

async function notifyTopupChannel(bot, userId, amountRub, lang = "ar", method = "Telegram Stars") {
  const targetChannel = require("./channelService").getTargetPaymentsChannel();
  if (!targetChannel) return false;
  const usdVal = (Number(amountRub || 0) / Math.max(1, RUB_PER_USD)).toFixed(2);
  return safeTelegramCall("notifyTopupChannel", () =>
    bot.sendMessage(
      targetChannel,
      [
        t(lang, "topup_notify_title"),
        "",
        `${t(lang, "topup_notify_user_id")}: <code>${userId}</code>`,
        `${t(lang, "topup_notify_amount")}: $${usdVal} USD`,
        `${t(lang, "topup_notify_method")}: ${method}`,
      ].join("\n"),
      {
        parse_mode: "HTML",
        disable_notification: true,
      }
    )
  );
}

module.exports = {
  CRYPTO_SUPPORTED_ASSETS,
  CRYPTOMUS_API_BASE,
  sendTopupHome,
  sendCountryTopupMenu,
  sendStarsPrompt,
  sendCryptoAssetPrompt,
  sendCryptoAmountPrompt,
  sendCryptomusUsdPrompt,
  sendCryptomusInvoiceCard,
  sendJeebTopupMenu,
  sendKuraimiBankMenu,
  sendKuraimiPosMenu,
  sendGatewayWebAppLauncher,
  sendCryptoInvoiceCheckout,
  sendStarsCheckout,
  sendPlaceholderTopupMethod,
  createStarsInvoice,
  createStarsUsdInvoiceLink,
  getStarsPerUsd,
  createCryptoInvoiceForUsd,
  createCryptoInvoiceForRub,
  createCryptomusPayment,
  verifyCryptomusWebhookSignature,
  checkCryptoPayInvoices,
  checkCryptomusPaymentInfo,
  getGatewayMethodConfig,
  localToRub,
  convertAssetAmountToRub,
  rubToUsd,
  usdToRub,
  notifyTopupChannel,
};
