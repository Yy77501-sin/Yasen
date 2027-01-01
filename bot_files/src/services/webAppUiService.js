const fs = require("fs");
const path = require("path");
const { getGatewayMethodConfig, getStarsPerUsd, CRYPTO_SUPPORTED_ASSETS } = require("./topupService");
const { isBinanceApiConfigured, CRYPTO_DEPOSIT_NETWORKS } = require("./binanceApiService");
const { RUB_PER_USD, getUserUsdBalance } = require("../utils/formatters");
const { SUPPORT_URL, CRYPTO_PAY_TOKEN, CRYPTOMUS_MERCHANT_ID, CRYPTOMUS_API_KEY } = require("../config");

const TEMPLATE_PATH = path.resolve(__dirname, "..", "webapp", "vaultx-app.html");

function safeJson(value) {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

function getLevelFromTransactions(count) {
  const n = Number(count || 0);
  if (n >= 100) return "Legend";
  if (n >= 50) return "Elite";
  if (n >= 20) return "Pro";
  if (n >= 8) return "Active";
  return "Newbie";
}

function buildWebAppUserSnapshot(user) {
  const normalized = user || {};
  const txCount = Number(normalized.transactionsCount || 0);
  const balanceRub = Number(normalized.balance || 0);
  const usdBalance = Number(normalized.usdBalance || 0);
  return {
    id: Number(normalized.userId || 0),
    firstName: normalized.firstName || "User",
    username: normalized.username || "",
    balanceRub,
    balanceUsd: Number.isFinite(usdBalance) && usdBalance > 0 ? usdBalance : getUserUsdBalance(normalized),
    level: getLevelFromTransactions(txCount),
    xp: Math.min(100, txCount * 5),
  };
}

function getWebAppProfile(appStore, userId) {
  const user = appStore.findUserById(Number(userId));
  if (!user) {
    return buildWebAppUserSnapshot({
      userId: Number(userId) || 0,
      firstName: "Guest",
      username: "",
      balance: 0,
      transactionsCount: 0,
    });
  }
  return buildWebAppUserSnapshot(user);
}

function getWebAppTransactions(appStore, userId, limit = 10) {
  const list = appStore.getRecentTransactionsForUser(Number(userId), Number(limit || 10));
  return list.map((tx) => ({
    id: String(tx.id || ""),
    type: String(tx.type || tx.serviceKey || "transaction"),
    serviceKey: String(tx.serviceKey || ""),
    amount: Number(tx.amount || 0),
    status: String(tx.status || "completed"),
    createdAt: String(tx.createdAt || ""),
  }));
}

function renderVaultXWebAppPage(req, res, appStore) {
  const lang = String(req?.query?.lang || "ar").toLowerCase() === "en" ? "en" : "ar";
  const initialScreen = String(req?.query?.screen || "dashboard").toLowerCase();
  const initialMethod = String(req?.query?.method || "").toLowerCase();
  const singleMethod = ["1", "true", "yes"].includes(String(req?.query?.single || "").trim().toLowerCase());
  const userId = Number(req?.query?.user_id || 0);
  const user = null; // لا تُضمَّن بيانات أي مستخدم في الصفحة؛ تُجلب بعد التحقق من initData

  const binanceApiEnabled = isBinanceApiConfigured();
  const isDummy = (v) => !v || v === "123456789" || v === "777000111" || v === "000000000";
  const paymentMethods = ["jeeb", "kuraimi_pos", "kuraimi_bank", "binance"].map((key) => {
    const cfg = getGatewayMethodConfig(key, appStore) || {};
    const acc = String(cfg.account_id || "").trim();
    const cleanAcc = isDummy(acc) ? "" : acc;
    return {
      key,
      configured: Boolean(cleanAcc),
      binanceApi: key === "binance" ? binanceApiEnabled : false,
      title_ar: cfg.title_ar || (key === "jeeb" ? "محفظة جيب" : key === "kuraimi_pos" ? "نقطة مشتريات كريمي" : key === "kuraimi_bank" ? "حساب بنك الكريمي (شمالي)" : "باينانس باي (ID)"),
      title_en: cfg.title_en || (key === "jeeb" ? "Jaib Wallet" : key === "kuraimi_pos" ? "Kuraimi POS" : key === "kuraimi_bank" ? "Kuraimi Bank (North YER)" : "Binance Pay (ID)"),
      account_id: cleanAcc,
      account_name: String(cfg.account_name || "").trim(),
      region: key === "kuraimi_bank" ? (cfg.region === "south" ? "south" : "north") : "",
      local_currency: cfg.local_currency || (key === "binance" ? "USD" : "YER"),
      yer_per_usd: Number(cfg.yer_per_usd || (key === "kuraimi_bank" ? 540 : 550)),
      south_yer_per_usd: Number(cfg.south_yer_per_usd || 1650),
      min_local: Number(cfg.min_local || (key === "binance" ? 1 : 50)),
      rub_per_unit: Number(cfg.rub_per_unit || RUB_PER_USD),
      local_per_rub: Number(cfg.local_per_rub || 0),
    };
  });

  const cryptoProvider = CRYPTO_PAY_TOKEN
    ? "cryptopay"
    : (CRYPTOMUS_MERCHANT_ID && CRYPTOMUS_API_KEY)
      ? "cryptomus"
      : "";

  const bootstrap = {
    lang,
    rubPerUsd: RUB_PER_USD,
    initialScreen,
    initialMethod: initialMethod || "jeeb",
    singleMethod,
    user: buildWebAppUserSnapshot(user || {
      userId,
      firstName: "Guest",
      username: "",
      balance: 0,
      transactionsCount: 0,
    }),
    supportUrl: SUPPORT_URL,
    methods: paymentMethods,
    stars: {
      enabled: true,
      starsPerUsd: getStarsPerUsd(appStore),
      minUsd: 0.5,
      presetsUsd: [1, 2, 5, 10, 25],
    },
    crypto: {
      enabled: Boolean(cryptoProvider || binanceApiEnabled),
      provider: cryptoProvider,
      binanceDirect: binanceApiEnabled,
      networks: CRYPTO_DEPOSIT_NETWORKS,
      assets: CRYPTO_SUPPORTED_ASSETS || ["USDT", "TON", "TRX", "BTC", "ETH"],
      minUsd: 1,
    },
  };

  let template = "";
  try {
    template = fs.readFileSync(TEMPLATE_PATH, "utf8");
  } catch (_) {
    res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("WebApp template not found");
    return;
  }

  const html = template
    .replace(/__LANG__/g, lang)
    .replace(/__DIR__/g, lang === "ar" ? "rtl" : "ltr")
    // دالة بدل نص: حتى لا تُفسَّر رموز مثل $& أو $` داخل اسم المستخدم كجزء من القالب
    .replace("__BOOTSTRAP_JSON__", () => safeJson(bootstrap));

  res.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
    Pragma: "no-cache",
    Expires: "0",
  });
  res.end(html);
}

module.exports = {
  renderVaultXWebAppPage,
  getWebAppProfile,
  getWebAppTransactions,
};
