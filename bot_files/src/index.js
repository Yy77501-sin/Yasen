require("dotenv").config();

process.on("uncaughtException", (error) => {
  console.error("[CRITICAL] Uncaught Exception caught to prevent crash:", error);
  try {
    const { flushAllPendingWrites } = require("./services/jsonStorage");
    flushAllPendingWrites();
  } catch (_) {}
  try {
    const { logBotError } = require("./services/errorLogger");
    logBotError("process.uncaughtException", error);
  } catch (_) {}
});

process.on("unhandledRejection", (reason, promise) => {
  console.error("[CRITICAL] Unhandled Promise Rejection at:", promise, "reason:", reason);
  try {
    const { logBotError } = require("./services/errorLogger");
    logBotError("process.unhandledRejection", reason);
  } catch (_) {}
});

process.on("SIGHUP", () => {
  console.log("[process] Received SIGHUP (terminal disconnected). Flushing data; bot remains running.");
  try {
    const { flushAllPendingWrites } = require("./services/jsonStorage");
    flushAllPendingWrites();
  } catch (_) {}
});

function handleGracefulShutdown(signal) {
  console.log(`[process] Received ${signal}. Flushing customer data before exit...`);
  try {
    const { flushAllPendingWrites } = require("./services/jsonStorage");
    flushAllPendingWrites();
  } catch (_) {}
  process.exit(0);
}
process.on("SIGINT", () => handleGracefulShutdown("SIGINT"));
process.on("SIGTERM", () => handleGracefulShutdown("SIGTERM"));

const http = require("http");
const TelegramBot = require("node-telegram-bot-api");
const {
  ADMIN_ID,
  isAdminUser,
  BOT_TOKEN,
  ADMIN_CHANNEL_ID,
  PUBLIC_BASE_URL,
  getRuntimePublicBaseUrl,
  TELEGRAM_WEBAPP_URL,
} = require("./config");
const { AppStore } = require("./services/appStore");
const { logBotError } = require("./services/errorLogger");
const { safeTelegramCall } = require("./services/telegramSafe");
const { isNetworkPermissionError } = require("./utils/network");
const {
  requestNumber,
  getSmsStatus,
  cancelNumber,
  getGrizzlyVirtualNumberCatalog,
  getServicePrices,
  getProviderCountries,
} = require("./services/grizzlyService");
const { getSmsProvider, setSmsProviderAppStore } = require("./constants/smsProviders");
const { setTgReadyProviderAppStore } = require("./constants/tgReadyProviders");
const { getGrizzlyServiceCode, getGrizzlyCountryMeta } = require("./constants/grizzly");
const { t, getUserLang } = require("./locales");
const {
  fetchAndCachePrices,
  getCachedCountries,
  grizzlyCountries,
} = require("./services/grizzlyCacheService");
const {
  fetchAndCacheSmmServices,
  getCachedSmmServiceById,
  getSmmServersCatalog,
  getSmmPlatformsCatalog,
  getSmmCategoriesForPlatform,
  getCachedSmmServicesByCategory,
  getEffectiveSmmCatalog,
  getSmmServerLabel,
  normalizeSmmServerKey,
  sanitizePublicSmmText,
  formatEstimatedTime,
  fetchLiveEstimatedTimeForService,
  searchSmmServices,
  createSmmOrder,
  checkSmmOrderStatus,
  requestSmmOrderRefill,
} = require("./services/smmCacheService");
const { authenticateApiRequest, getUserApiStats } = require("./services/apiKeyService");
const { publishSocialBoostOrderSuccess, formatBoostOrderDisplayId } = require("./services/channelService");
const { getGameTopupCatalog, getGamesByCategory, getGameByKey } = require("./services/gameTopupCatalogService");
const { executeGameTopupOrder } = require("./services/gameTopupProviderService");
const {
  handleStart,
  handleLanguageSelection,
  handleCaptchaInput,
  isBlockedByMaintenance,
} = require("./handlers/startHandler");
const { handleAdminCommand } = require("./handlers/adminHandler");
const { handleTextMessage } = require("./handlers/messageHandler");
const { handleCallbackQuery } = require("./handlers/callbackHandler");
const { handleVirtualNumbersCallback } = require("./services/virtualNumbersFlowService");
const { handlePreCheckoutQuery, handleSuccessfulPayment } = require("./handlers/paymentHandler");
const {
  notifyTopupChannel,
  convertAssetAmountToRub,
  verifyCryptomusWebhookSignature,
  usdToRub,
} = require("./services/topupService");
const {
  setupBotCommands,
  handleMenuCommand,
  handleAccountCommand,
  handleAddFundsCommand,
  handleSupportCommand,
  handleSettingsCommand,
  handleAppCommand,
} = require("./services/commandService");
const {
  normalizeMethod,
  submitGatewayTopupRequest,
  handleGatewayWebAppData,
  processSmsWebhook,
  parseResilientWebhookBody,
  isSmsWebhookAuthorized,
  validateTelegramWebAppInitData,
  renderGatewayWebAppPage,
  startBinanceEmailWatcher,
} = require("./services/topupVerificationService");
const {
  getGatewayMethodConfig,
  createStarsUsdInvoiceLink,
  createCryptoInvoiceForUsd,
} = require("./services/topupService");
const { handleVaultXWebAppData } = require("./services/webAppBridgeService");
const crypto = require("crypto");
const { withUserLock } = require("./services/userLock");
const { checkRateLimit } = require("./services/securityGuard");
const { peekRefundable, claimRefund, ownsActivation, providerCancelAccepted, REFUND_DENIED_AR } = require("./services/refundGuard");
const { verifyNumberPrice } = require("./services/priceGuard");
const { getUserUsdBalance, RUB_PER_USD } = require("./utils/formatters");
const {
  renderVaultXWebAppPage,
  getWebAppProfile,
  getWebAppTransactions,
} = require("./services/webAppUiService");
const {
  getReadyProvidersMeta,
  resolvePublicServerKey,
  getReadyCountries,
  setSelectedReadyServer,
  executeReadyBuy,
} = require("./services/telegramReadyService");

if (!BOT_TOKEN) {
  throw new Error("BOT_TOKEN is missing. Add it to your environment before starting the bot.");
}

const telegramProxyUrl = String(process.env.TELEGRAM_PROXY_URL || process.env.HTTPS_PROXY || process.env.HTTP_PROXY || "").trim();
const telegramBaseApiUrl = String(process.env.TELEGRAM_BASE_API_URL || "").trim();
const botOptions = {
  polling: {
    autoStart: true,
    params: {
      timeout: 25,
      allowed_updates: ["message", "callback_query", "pre_checkout_query"],
    },
    interval: 100,
  },
  request: {
    forever: true,
    agentOptions: {
      keepAlive: true,
      keepAliveMsecs: 30000,
      maxSockets: 100,
      maxFreeSockets: 25,
    },
  },
};
if (telegramProxyUrl) {
  botOptions.request.proxy = telegramProxyUrl;
}
if (telegramBaseApiUrl) {
  botOptions.baseApiUrl = telegramBaseApiUrl;
}

const bot = new TelegramBot(BOT_TOKEN, botOptions);
const appStore = new AppStore();
setSmsProviderAppStore(appStore);
setTgReadyProviderAppStore(appStore);
const appContext = {
  botUsername: "TopSIM",
};
let pollingRestartTimer = null;
let pollingRestartDelayMs = 5000;

function resolveVaultXWebAppUrl() {
  const version = String(process.env.WEBAPP_VERSION || "2026-04-29-1");
  const explicit = String(TELEGRAM_WEBAPP_URL || "").trim();
  if (explicit) {
    const hasQuery = explicit.includes("?");
    return `${explicit}${hasQuery ? "&" : "?"}v=${encodeURIComponent(version)}`;
  }
  const base = String((typeof getRuntimePublicBaseUrl === "function" ? getRuntimePublicBaseUrl() : "") || PUBLIC_BASE_URL || "").trim();
  if (!base) return "";
  return `${base.replace(/\/+$/, "")}/webapp/app?lang=ar&v=${encodeURIComponent(version)}`;
}

function isLikelyMojibake(value) {
  const text = String(value || "");
  if (!text) return false;
  return /[ØÙÚÛÜÝÞß]|ط|ظ|ðŸ|�/.test(text);
}

const USD_TO_RUB_RATE = Number(process.env.USD_TO_RUB_RATE || 30);

async function handleCryptoWebhookEvent(event) {
  const invoiceId = Number(event?.invoice_id);
  const status = String(event?.status || "").toLowerCase();
  if (!Number.isFinite(invoiceId) || status !== "paid") {
    return { ok: true, ignored: true };
  }

  const duplicate = appStore.transactions.find((tx) =>
    tx.type === "topup_crypto_paid" && Number(tx.cryptoInvoiceId) === invoiceId
  );
  let dupInArchive = false;
  try {
    dupInArchive = require("./services/accountingService").getAccountingService().isPaymentArchived("crypto", String(invoiceId));
  } catch (_) {}
  if (duplicate || dupInArchive) {
    return { ok: true, duplicate: true };
  }

  const payloadRaw = String(event?.payload || "");
  let payloadData = null;
  try {
    payloadData = JSON.parse(payloadRaw);
  } catch (_) {
    payloadData = null;
  }

  const payloadUserId = Number(payloadData?.user_id);
  const pendingTx = appStore.transactions.find((tx) =>
    tx.type === "topup_crypto_pending" && Number(tx.cryptoInvoiceId) === invoiceId
  );

  const userId = Number.isFinite(payloadUserId)
    ? payloadUserId
    : Number(pendingTx?.userId || 0);

  if (!Number.isFinite(userId) || userId <= 0) {
    throw new Error(`Webhook payload user_id missing for invoice ${invoiceId}`);
  }

  const paidAsset = String(event?.paid_asset || event?.asset || pendingTx?.cryptoAsset || "").toUpperCase();
  const paidAmountRaw = Number(event?.paid_amount || event?.amount || pendingTx?.cryptoAssetAmount || 0);

  if (!paidAsset || !Number.isFinite(paidAmountRaw) || paidAmountRaw <= 0) {
    throw new Error(`Invalid paid asset/amount for invoice ${invoiceId}`);
  }

  let creditedRub = 0;
  try {
    creditedRub = await convertAssetAmountToRub(paidAmountRaw, paidAsset);
  } catch (_) {
    creditedRub = Number(payloadData?.amount_rub || pendingTx?.amount || 0);
  }

  if (!Number.isFinite(creditedRub) || creditedRub <= 0) {
    throw new Error(`Invalid converted RUB amount for invoice ${invoiceId}`);
  }

  appStore.addBalance(userId, creditedRub);
  appStore.addDeposit(userId, creditedRub);
  const updatedUser = appStore.incrementTransactions(userId);

  appStore.addTransaction({
    type: "topup_crypto_paid",
    userId,
    amount: creditedRub,
    method: `Crypto Pay (${paidAsset})`,
    cryptoAsset: paidAsset,
    cryptoPaidAmount: paidAmountRaw,
    cryptoInvoiceId: invoiceId,
    serviceKey: "balance_topup",
    externalPayload: payloadRaw,
  });

  if (pendingTx && pendingTx.id) {
    appStore.updateTransactionById(pendingTx.id, {
      status: "paid",
      paidAt: new Date().toISOString(),
      paidAsset,
      paidAmount: paidAmountRaw,
      paidRub: creditedRub,
    });
  }

  const lang = getUserLang(updatedUser || appStore.findUserById(userId) || { language: "ar" });
  await safeTelegramCall("cryptoWebhook.notifyUser", () =>
    bot.sendMessage(
      userId,
      lang === "ar"
        ? `✅ تم شحن رصيدك بنجاح عبر Crypto Pay\n💰 المبلغ: ${creditedRub} RUB`
        : `✅ Your balance has been topped up via Crypto Pay\n💰 Amount: ${creditedRub} RUB`
    )
  );

  await notifyTopupChannel(bot, userId, creditedRub, lang, `Crypto Pay (${paidAsset})`);
  try {
    const { publishPaymentEvent } = require("./services/channelService");
    await publishPaymentEvent(bot, {
      kind: "auto_topup",
      txId: `cryptopay_${invoiceId}`,
      userId,
      userName: updatedUser?.firstName || updatedUser?.username || "",
      method: `Crypto Pay (${paidAsset})`,
      amountUsd: Number((creditedRub / Math.max(1, RUB_PER_USD)).toFixed(2)),
      amountRub: creditedRub,
      localAmount: paidAmountRaw,
      localCurrency: paidAsset,
      reference: String(invoiceId),
      source: "Crypto Pay Webhook",
    });
  } catch (_) {}

  await safeTelegramCall("cryptoWebhook.notifyAdmin", () =>
    bot.sendMessage(
      ADMIN_CHANNEL_ID,
      [
        "<b>Crypto Top-up Success</b>",
        `User ID: <code>${userId}</code>`,
        `Invoice ID: <code>${invoiceId}</code>`,
        `Paid: ${paidAmountRaw} ${paidAsset}`,
        `Credited: ${creditedRub} RUB`,
      ].join("\n"),
      { parse_mode: "HTML", disable_notification: true }
    )
  );

  return { ok: true };
}

async function handleCryptomusWebhookEvent(rawBody, parsedPayload) {
  const signature = parsedPayload?.__signature || "";
  if (!verifyCryptomusWebhookSignature(rawBody, signature, parsedPayload)) {
    throw new Error("Invalid Cryptomus webhook signature");
  }

  const data = parsedPayload?.payload || parsedPayload?.result || parsedPayload;
  const status = String(data?.status || "").toLowerCase();
  if (status !== "paid" && status !== "paid_over") {
    return { ok: true, ignored: true };
  }

  const orderId = String(data?.order_id || "");
  const invoiceUuid = String(data?.uuid || data?.invoice_uuid || "");

  if (!orderId) {
    throw new Error("Cryptomus order_id is missing");
  }

  const duplicate = appStore.transactions.find((tx) =>
    tx.type === "topup_cryptomus_paid"
      && (String(tx.cryptomusOrderId || "") === orderId
        || (invoiceUuid && String(tx.cryptomusInvoiceId || "") === invoiceUuid))
  );
  let dupInArchive = false;
  try {
    const acc = require("./services/accountingService").getAccountingService();
    dupInArchive = acc.isPaymentArchived("crypto", orderId) || (invoiceUuid && acc.isPaymentArchived("crypto", invoiceUuid));
  } catch (_) {}
  if (duplicate || dupInArchive) {
    return { ok: true, duplicate: true };
  }

  let userId = 0;
  const pendingTx = appStore.transactions.find((tx) =>
    tx.type === "topup_cryptomus_pending" && String(tx.cryptomusOrderId || "") === orderId
  );

  if (pendingTx?.userId) {
    userId = Number(pendingTx.userId);
  } else {
    const pieces = orderId.split("_");
    if (pieces.length >= 2) {
      userId = Number(pieces[1]);
    }
  }

  if (!Number.isFinite(userId) || userId <= 0) {
    throw new Error(`Cannot resolve user from order_id: ${orderId}`);
  }

  const amountUsd = Number(data?.amount || data?.payment_amount_usd || pendingTx?.amountUsd || 0);
  const amountRub = Number.isFinite(amountUsd) && amountUsd > 0
    ? usdToRub(amountUsd)
    : Number(pendingTx?.amount || 0);

  if (!Number.isFinite(amountRub) || amountRub <= 0) {
    throw new Error(`Invalid converted amount from Cryptomus webhook for order ${orderId}`);
  }

  appStore.addBalance(userId, amountRub);
  appStore.addDeposit(userId, amountRub);
  const updatedUser = appStore.incrementTransactions(userId);

  appStore.addTransaction({
    type: "topup_cryptomus_paid",
    userId,
    amount: amountRub,
    amountUsd: amountUsd > 0 ? amountUsd : undefined,
    method: "Cryptomus Hosted Checkout",
    cryptomusOrderId: orderId,
    cryptomusInvoiceId: invoiceUuid || undefined,
    serviceKey: "balance_topup",
    externalPayload: rawBody,
  });

  if (pendingTx?.id) {
    appStore.updateTransactionById(pendingTx.id, {
      status: "paid",
      paidAt: new Date().toISOString(),
      paidUsd: amountUsd > 0 ? amountUsd : undefined,
      paidRub: amountRub,
    });
  }

  const lang = getUserLang(updatedUser || appStore.findUserById(userId) || { language: "ar" });
  await safeTelegramCall("cryptomusWebhook.notifyUser", () =>
    bot.sendMessage(
      userId,
      lang === "ar"
        ? `✅ تم شحن رصيدك بنجاح عبر Cryptomus\n💰 المبلغ: ${amountRub} RUB`
        : `✅ Your balance has been topped up via Cryptomus\n💰 Amount: ${amountRub} RUB`
    )
  );

  await notifyTopupChannel(bot, userId, amountRub, lang, "Cryptomus Hosted Checkout");
  try {
    const { publishPaymentEvent } = require("./services/channelService");
    await publishPaymentEvent(bot, {
      kind: "auto_topup",
      txId: `cryptomus_${orderId}`,
      userId,
      userName: updatedUser?.firstName || updatedUser?.username || "",
      method: "Cryptomus Hosted Checkout",
      amountUsd: amountUsd > 0 ? amountUsd : Number((amountRub / Math.max(1, RUB_PER_USD)).toFixed(2)),
      amountRub,
      reference: invoiceUuid || orderId,
      source: "Cryptomus Webhook",
    });
  } catch (_) {}

  await safeTelegramCall("cryptomusWebhook.notifyAdmin", () =>
    bot.sendMessage(
      ADMIN_CHANNEL_ID,
      [
        "<b>Cryptomus Top-up Success</b>",
        `User ID: <code>${userId}</code>`,
        `Order ID: <code>${orderId}</code>`,
        amountUsd > 0 ? `Amount: ${amountUsd} USD` : null,
        `Credited: ${amountRub} RUB`,
      ].filter(Boolean).join("\n"),
      { parse_mode: "HTML", disable_notification: true }
    )
  );

  return { ok: true };
}

const renderPort = Number(process.env.PORT || 3000);
if (Number.isFinite(renderPort) && renderPort > 0) {
  const readJsonBody = (req) => new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 2 * 1024 * 1024) {
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });

  let lastWebhookWarnAt = 0;
  const countriesCache = new Map();
  const notifyWebhookOwner = (text) => {
    if (!ADMIN_ID) return;
    const now = Date.now();
    if (now - lastWebhookWarnAt < 30 * 1000) return;
    lastWebhookWarnAt = now;
    safeTelegramCall("http.webhook.ownerAlert", () =>
      bot.sendMessage(ADMIN_ID, text, { parse_mode: "HTML", disable_notification: true })
    ).catch(() => {});
  };

  // هوية مستخدم التطبيق المصغر تؤخذ فقط من توقيع تيليجرام (initData)
  const sendJson = (res, status, body) => {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify(body));
  };
  const requireWebAppUser = (req, res, payload) => {
    const initData = payload?.initData || req.headers?.["x-telegram-init-data"] || "";
    const check = validateTelegramWebAppInitData(initData, BOT_TOKEN);
    if (!check.ok) {
      sendJson(res, 401, { ok: false, error: "unauthorized", message: "يرجى فتح التطبيق من داخل تيليجرام." });
      return 0;
    }
    return Number(check.user.id);
  };
  // المبالغ: موجبة وبمنزلتين عشريتين كحد أقصى
  const parseMoney = (value) => {
    const n = Number(value);
    return Number.isFinite(n) && n >= 0.01 && Math.abs(n * 100 - Math.round(n * 100)) < 1e-6 ? n : 0;
  };
  // يخصم قيمة بالدولار من محفظة الدولار أولاً ثم الباقي من محفظة الروبل
  const spendUsd = (userId, amountUsd) => {
    const user = appStore.findUserById(userId);
    if (!user || getUserUsdBalance(user) < amountUsd) return false;
    const fromUsd = Math.min(Number(user.usdBalance || 0), amountUsd);
    const fromRub = Number(((amountUsd - fromUsd) * RUB_PER_USD).toFixed(2));
    if (fromRub > Number(user.balance || 0) + 0.01) return false;
    if (fromUsd > 0) appStore.deductUsdBalance(userId, fromUsd);
    if (fromRub > 0) appStore.deductBalance(userId, fromRub);
    return true;
  };

  http.createServer(async (req, res) => {
    try {
      const fwdProto = String(req.headers?.["x-forwarded-proto"] || "").split(",")[0].trim().toLowerCase();
      const rawHost = String(req.headers?.["x-forwarded-host"] || req.headers?.host || "").split(",")[0].trim();
      if (rawHost && !rawHost.startsWith("localhost") && !rawHost.startsWith("127.0.0.1")) {
        if (/^[a-z0-9-]+\.onrender\.com$/i.test(rawHost)) {
          global.__TOPSIM_PUBLIC_BASE_URL = `https://${rawHost}`;
        }
      }

      const requestUrl = new URL(req.url || "/", "http://localhost");
      req.query = Object.fromEntries(requestUrl.searchParams.entries());

      const isReadMethod = req.method === "GET" || req.method === "HEAD";
      if (isReadMethod && (requestUrl.pathname === "/" || requestUrl.pathname === "/ping")) {
        res.writeHead(200, {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
        });
        res.end(req.method === "HEAD" ? undefined : "I am alive");
        return;
      }

      if (isReadMethod && requestUrl.pathname === "/health") {
        const payload = JSON.stringify({
          ok: true,
          status: "alive",
          uptimeSec: Math.floor(process.uptime()),
          polling: typeof bot.isPolling === "function" ? bot.isPolling() : true,
          timestamp: new Date().toISOString(),
        });
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        });
        res.end(req.method === "HEAD" ? undefined : payload);
        return;
      }

      if (req.method === "GET" && requestUrl.pathname === "/webapp/recharge") {
        renderGatewayWebAppPage(req, res, appStore);
        return;
      }
      if (req.method === "GET" && requestUrl.pathname === "/webapp/app") {
        renderVaultXWebAppPage(req, res, appStore);
        return;
      }
      if (req.method === "POST" && requestUrl.pathname === "/webapp/gateway-topup") {
        try {
          const payload = await readJsonBody(req);
          const initCheck = validateTelegramWebAppInitData(payload?.initData, BOT_TOKEN);
          if (!initCheck.ok) {
            res.writeHead(401, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({
              ok: false,
              error: initCheck.reason || "unauthorized",
              message: "يرجى فتح نموذج الدفع من داخل تيليجرام.",
            }));
            return;
          }

          const verifiedUserId = Number(initCheck.user.id);
          if (isBlockedByMaintenance(verifiedUserId, appStore)) {
            res.writeHead(503, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, error: "maintenance", message: appStore.getMaintenanceMessage() }));
            return;
          }
          const verifiedUser = appStore.getOrCreateUser(initCheck.user);
          if (verifiedUser?.isBanned) {
            res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, error: "banned", message: "⛔ تم حظر حسابك من استخدام البوت." }));
            return;
          }
          const method = normalizeMethod(payload?.method);
          const isJeeb = method === "jeeb" || method === "kuraimi_pos";
          const txId = String(payload?.sender_phone || payload?.phone || payload?.tx_id || payload?.txId || "").trim();
          const rawAmt = String(payload?.amount_local || payload?.amount || 0)
            .replace(/\u066b/g, ".")
            .replace(/\u066c/g, "")
            .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
            .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
            .replace(/,/g, ".");
          const amountLocal = Number(rawAmt);

          if (!method || !txId || !Number.isFinite(amountLocal) || amountLocal <= 0) {
            res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({
              ok: false,
              matched: false,
              error: "invalid_input",
              message: isJeeb
                ? "أدخل المبلغ ورقم حسابك أو الرقم البديل بشكل صحيح."
                : "أدخل المبلغ ورقم العملية بشكل صحيح.",
            }));
            return;
          }

          const cfg = getGatewayMethodConfig(method, appStore);
          const minLocal = Number(cfg?.min_local || 0);
          if (isJeeb && minLocal > 0 && amountLocal < minLocal) {
            res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({
              ok: false,
              matched: false,
              error: "below_minimum",
              message: `الحد الأدنى للشحن هو ${minLocal} ر.ي`,
            }));
            return;
          }

          const result = await withUserLock(verifiedUserId, () =>
            submitGatewayTopupRequest(bot, appStore, {
              userId: verifiedUserId,
              method,
              txId,
              amountLocal,
              source: "webapp_api",
            })
          );

          if (!result.ok || !result.matched) {
            const errorMessages = {
              invalid_input: isJeeb
                ? "رقم الحساب أو الرقم البديل غير صالح (4 خانات فأكثر)."
                : "رقم العملية غير صالح (أدخل 4 خانات فأكثر).",
              already_paid: "⚠️ رقم العملية هذا تم استخدامه وشحنه مسبقاً.",
              rate_limited: "⏳ تم تجاوز الحد المسموح لمحاولات التحقق، حاول بعد 20 دقيقة.",
              amount_mismatch: `⚠️ المبلغ المدخل لا يطابق الإشعار المسجل (${result.receivedAmount || ""} ${result.currency || ""}).`,
              invalid_rate: "تعذر احتساب قيمة التحويل.",
              no_matching_payment: "لا توجد عملية مطابقة للشحن الخاص بك.",
            };
            res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({
              ok: false,
              matched: false,
              pendingSaved: Boolean(result.pendingSaved),
              error: result.error || "no_matching_payment",
              message: result.message || errorMessages[result.error] || "لا توجد عملية مطابقة للشحن الخاص بك.",
            }));
            return;
          }

          const currLabel = String(result.currency || "YER").toUpperCase() === "YER"
            ? "ريال"
            : String(result.currency || "USD").toUpperCase() === "USD"
              ? "دولار"
              : String(result.currency || "");

          res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({
            ok: true,
            instant: true,
            matched: true,
            txId: result.txId || txId,
            amountLocal: result.amountLocal || amountLocal,
            currency: result.currency || (isJeeb ? "YER" : "USD"),
            usdAdded: result.usdAdded || 0,
            newBalanceUsd: result.newBalanceUsd || null,
            message: result.message || `تم تلقي إشعار الدفع ✅ تم شحن حسابك بـ ${result.amountLocal || amountLocal} ${currLabel} تساوي $${Number(result.usdAdded || 0).toFixed(2)} دولار.`,
          }));
        } catch (error) {
          logBotError("http.webapp.gateway_topup", error);
          res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({
            ok: false,
            error: "server_error",
            message: "حدث خطأ غير متوقع أثناء معالجة الدفع.",
          }));
        }
        return;
      }
      if (req.method === "POST" && requestUrl.pathname === "/webapp/stars-invoice") {
        try {
          const payload = await readJsonBody(req);
          const initCheck = validateTelegramWebAppInitData(payload?.initData, BOT_TOKEN);
          if (!initCheck.ok) {
            res.writeHead(401, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, error: "unauthorized", message: "يرجى فتح التطبيق من داخل تيليجرام." }));
            return;
          }
          const verifiedUserId = Number(initCheck.user.id);
          if (isBlockedByMaintenance(verifiedUserId, appStore)) {
            res.writeHead(503, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, error: "maintenance", message: appStore.getMaintenanceMessage() }));
            return;
          }
          const verifiedUser = appStore.getOrCreateUser(initCheck.user);
          if (verifiedUser?.isBanned) {
            res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, error: "banned", message: "⛔ تم حظر حسابك." }));
            return;
          }
          const rawAmt = String(payload?.amount_usd || payload?.amount || 0)
            .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
            .replace(/,/g, ".");
          const amountUsd = Number(rawAmt);
          if (!Number.isFinite(amountUsd) || amountUsd < 0.5 || amountUsd > 500) {
            res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, error: "invalid_amount", message: "أدخل مبلغاً بين $0.50 و $500.00." }));
            return;
          }
          const lang = payload?.lang === "en" ? "en" : "ar";
          const inv = await withUserLock(verifiedUserId, () =>
            createStarsUsdInvoiceLink(bot, verifiedUserId, amountUsd, lang)
          );
          res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: true, ...inv }));
        } catch (error) {
          logBotError("http.webapp.stars_invoice", error);
          res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: "stars_error", message: "تعذر إنشاء فاتورة نجوم تيليجرام حالياً." }));
        }
        return;
      }

      if (req.method === "POST" && requestUrl.pathname === "/webapp/crypto-invoice") {
        try {
          const payload = await readJsonBody(req);
          const initCheck = validateTelegramWebAppInitData(payload?.initData, BOT_TOKEN);
          if (!initCheck.ok) {
            res.writeHead(401, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, error: "unauthorized", message: "يرجى فتح التطبيق من داخل تيليجرام." }));
            return;
          }
          const verifiedUserId = Number(initCheck.user.id);
          if (isBlockedByMaintenance(verifiedUserId, appStore)) {
            res.writeHead(503, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, error: "maintenance", message: appStore.getMaintenanceMessage() }));
            return;
          }
          const verifiedUser = appStore.getOrCreateUser(initCheck.user);
          if (verifiedUser?.isBanned) {
            res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, error: "banned", message: "⛔ تم حظر حسابك." }));
            return;
          }
          const rawAmt = String(payload?.amount_usd || payload?.amount || 0)
            .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
            .replace(/,/g, ".");
          const amountUsd = Number(rawAmt);
          const asset = String(payload?.asset || "USDT").toUpperCase();
          const result = await withUserLock(verifiedUserId, () =>
            createCryptoInvoiceForUsd(appStore, verifiedUserId, amountUsd, asset)
          );
          res.writeHead(result.ok ? 200 : 400, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify(result));
        } catch (error) {
          logBotError("http.webapp.crypto_invoice", error);
          res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: "crypto_error", message: "تعذر إنشاء فاتورة العملات الرقمية حالياً." }));
        }
        return;
      }

      // --- Strictly Owner-Only Full Accounting & Analytics Dashboard ---
      if (req.method === "GET" && requestUrl.pathname === "/admin/accounting") {
        try {
          const fsMod = require("fs");
          const pathMod = require("path");
          const htmlPath = pathMod.join(__dirname, "webapp", "admin-accounting.html");
          const html = fsMod.readFileSync(htmlPath, "utf8");
          res.writeHead(200, {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
          });
          res.end(html);
        } catch (err) {
          logBotError("http.admin.accounting_html", err);
          res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Accounting dashboard unavailable.");
        }
        return;
      }

      if (
        req.method === "POST" &&
        (requestUrl.pathname === "/admin/api/accounting" ||
          requestUrl.pathname === "/admin/api/accounting/entry" ||
          requestUrl.pathname === "/admin/api/accounting/export")
      ) {
        try {
          const { getAccountingService } = require("./services/accountingService");
          const payload = await readJsonBody(req);
          const initCheck = validateTelegramWebAppInitData(payload?.initData, BOT_TOKEN);
          if (!initCheck.ok || !isAdminUser(initCheck.user?.id)) {
            res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, error: "forbidden", message: "هذه اللوحة مخصصة للمالك فقط." }));
            return;
          }
          const ownerId = Number(initCheck.user.id);
          const acc = getAccountingService();

          if (requestUrl.pathname === "/admin/api/accounting") {
            const range = ["today", "7d", "30d", "all"].includes(payload?.range) ? payload.range : "all";
            acc.syncFromAppStore(appStore);

            if (payload?.refreshLive) {
              const { checkSmsProviderBalance, checkSmmProviderBalance } = require("./services/providerManagementService");
              const tgList = Object.values(appStore.getTgReadyProviders?.() || {});
              const waList = Object.values(appStore.getWaReadyProviders?.() || {});
              const smmList = appStore.getSmmProviders?.() || [];
              await Promise.all([
                ...tgList.map(async (p) => {
                  const r = await checkSmsProviderBalance(p.key, appStore);
                  if (r && r.success) acc.updateSupplierLiveBalance(p.key, { balanceRaw: r.balance, currency: r.currency || "USD" });
                }),
                ...waList.map(async (p) => {
                  const r = await checkSmsProviderBalance(p.key, appStore);
                  if (r && r.success) acc.updateSupplierLiveBalance(p.key, { balanceRaw: r.balance, currency: r.currency || "USD" });
                }),
                ...smmList.map(async (p) => {
                  const r = await checkSmmProviderBalance(p);
                  if (r && r.success) acc.updateSupplierLiveBalance(String(p.id || p.name), { balanceRaw: r.balance, currency: r.currency || "USD" });
                }),
              ]);
            }

            const rubRate = Math.max(1, Number(process.env.RUB_PER_USD || 85));
            const customers = [...(appStore.getUsers ? appStore.getUsers() : [])]
              .map((u) => ({
                userId: u.userId,
                firstName: u.firstName || "",
                username: u.username || "",
                totalUsd: Number((Number(u.usdBalance || 0) + Number(u.balance || 0) / rubRate).toFixed(2)),
                totalDeposits: Number(u.totalDeposits || 0),
                transactionsCount: Number(u.transactionsCount || 0),
              }))
              .sort((a, b) => b.totalUsd - a.totalUsd || b.transactionsCount - a.transactionsCount)
              .slice(0, 60);

            res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({
              ok: true,
              report: acc.getFullAccountingReport(appStore, range),
              depts: {
                tg: acc.getDepartmentStats(appStore, "tg", range),
                wa: acc.getDepartmentStats(appStore, "wa", range),
                smm: acc.getDepartmentStats(appStore, "smm", range),
              },
              archive: acc.getArchivedPayments({
                method: payload?.archiveMethod || "all",
                query: payload?.archiveQuery || "",
                limit: 50,
              }),
              customers,
            }));
            return;
          }

          if (requestUrl.pathname === "/admin/api/accounting/entry") {
            const result = acc.addManualEntry({
              kind: String(payload?.kind || ""),
              accountKey: String(payload?.accountKey || "cash_other"),
              toAccountKey: payload?.toAccountKey ? String(payload.toAccountKey) : null,
              supplierKey: payload?.supplierKey ? String(payload.supplierKey) : null,
              department: String(payload?.department || "other"),
              amountUsd: Number(payload?.amountUsd),
              note: String(payload?.note || ""),
              createdBy: ownerId,
            });
            res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify(result));
            return;
          }

          if (requestUrl.pathname === "/admin/api/accounting/export") {
            const format = String(payload?.format || "json").toLowerCase();
            const stamp = new Date().toISOString().slice(0, 10);
            if (format === "csv") {
              const buf = Buffer.from(acc.buildAccountingCsv(appStore), "utf8");
              await bot.sendDocument(
                ownerId,
                buf,
                { caption: "📄 <b>تقرير الدفتر المحاسبي (Excel CSV)</b>", parse_mode: "HTML" },
                { filename: `topsim-accounting-${stamp}.csv`, contentType: "text/csv; charset=utf-8" }
              );
            } else {
              const bundle = acc.buildFullBackupBundle(appStore);
              const buf = Buffer.from(JSON.stringify(bundle, null, 2), "utf8");
              await bot.sendDocument(
                ownerId,
                buf,
                {
                  caption: `💾 <b>نسخة احتياطية كاملة — TopSIM</b>\nالعملاء: ${bundle.users.length} | المدفوعات المؤرشفة: ${bundle.paymentsArchive.length} | القيود: ${bundle.accountingLedger.journal.length}`,
                  parse_mode: "HTML",
                },
                { filename: `topsim-full-backup-${stamp}.json`, contentType: "application/json" }
              );
            }
            res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: true }));
            return;
          }
        } catch (err) {
          logBotError("http.admin.accounting_api", err);
          res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: "accounting_error", message: err.message || "تعذر تنفيذ العملية." }));
        }
        return;
      }

      if (req.method === "GET" && requestUrl.pathname === "/webapp/profile") {
        const userId = requireWebAppUser(req, res);
        if (!userId) return;
        const profile = getWebAppProfile(appStore, userId);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, profile }));
        return;
      }
      if (req.method === "GET" && requestUrl.pathname === "/webapp/transactions") {
        const userId = requireWebAppUser(req, res);
        if (!userId) return;
        const limit = Math.min(50, Math.max(1, Number(req.query?.limit || 10) || 10));
        const transactions = getWebAppTransactions(appStore, userId, limit);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, transactions }));
        return;
      }
      if (req.method === "GET" && requestUrl.pathname === "/webapp/referral-stats") {
        const userId = requireWebAppUser(req, res);
        if (!userId) return;
        const totalInvites = appStore.users.filter((u) => Number(u.invitedBy || 0) === userId).length;
        const activeUsers = appStore.users.filter((u) => Number(u.invitedBy || 0) === userId && Number(u.transactionsCount || 0) > 0).length;
        const totalEarnings = Number(appStore.transactions
          .filter((tx) => tx.type === "referral_reward" && Number(tx.userId || 0) === userId)
          .reduce((sum, tx) => sum + Number(tx.amount || 0), 0)
          .toFixed(2));
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, stats: { totalInvites, activeUsers, totalEarnings } }));
        return;
      }
      if (req.method === "POST" && requestUrl.pathname === "/webapp/transfer") {
        try {
          const payload = await readJsonBody(req);
          const userId = requireWebAppUser(req, res, payload);
          if (!userId) return;
          if (isBlockedByMaintenance(userId, appStore)) {
            res.writeHead(503, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, error: "maintenance", message: appStore.getMaintenanceMessage() }));
            return;
          }
          await withUserLock(userId, async () => {
          const targetId = Number(payload?.target_id || 0);
          const currency = String(payload?.currency || "RUB").toUpperCase();
          const amount = parseMoney(payload?.amount);
          const sender = appStore.findUserById(userId);
          const receiver = appStore.findUserById(targetId);
          if (!sender || !receiver || !amount || targetId === userId || !["USD", "RUB"].includes(currency)) {
            res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, error: "invalid_transfer_data" }));
            return;
          }
          if (sender.isBanned) {
            res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, error: "banned", message: "⛔ تم حظر حسابك من استخدام البوت." }));
            return;
          }

          if (currency === "USD") {
            if (!spendUsd(sender.userId, amount)) {
              res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
              res.end(JSON.stringify({ ok: false, error: "insufficient_balance" }));
              return;
            }
            appStore.addUsdBalance(receiver.userId, amount);
          } else {
            if (Number(sender.balance || 0) < amount) {
              res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
              res.end(JSON.stringify({ ok: false, error: "insufficient_balance" }));
              return;
            }
            appStore.deductBalance(sender.userId, amount);
            appStore.addBalance(receiver.userId, amount);
          }

          appStore.addTransaction({
            type: "transfer_out",
            userId: sender.userId,
            targetUserId: receiver.userId,
            amount,
            currency,
            status: "completed",
          });
          appStore.addTransaction({
            type: "transfer_in",
            userId: receiver.userId,
            sourceUserId: sender.userId,
            amount,
            currency,
            status: "completed",
          });

          await safeTelegramCall("webapp.transfer.notify.receiver", () =>
            bot.sendMessage(
              receiver.userId,
              currency === "USD"
                ? `💸 You received ${amount} USD from user ${sender.userId}`
                : `💸 You received ${amount} RUB from user ${sender.userId}`
            )
          );

          try {
            const { publishPaymentEvent } = require("./services/channelService");
            const { RUB_PER_USD } = require("./utils/formatters");
            const senderAfter = appStore.findUserById(sender.userId);
            const receiverAfter = appStore.findUserById(receiver.userId);
            await publishPaymentEvent(bot, {
              kind: "balance_transfer",
              txId: `tr_wa_${sender.userId}_${receiver.userId}_${Date.now()}`,
              senderId: sender.userId,
              senderName: sender.firstName || sender.username || "",
              receiverId: receiver.userId,
              receiverName: receiver.firstName || receiver.username || "",
              amount,
              amountUsd: currency === "USD" ? amount : Number((amount / Math.max(1, RUB_PER_USD)).toFixed(2)),
              amountRub: currency === "RUB" ? amount : Number((amount * Math.max(1, RUB_PER_USD)).toFixed(2)),
              currency,
              senderBalanceAfter: currency === "USD"
                ? `$${Number(senderAfter?.usdBalance || 0).toFixed(2)}`
                : `${Number(senderAfter?.balance || 0).toFixed(2)} ₽`,
              receiverBalanceAfter: currency === "USD"
                ? `$${Number(receiverAfter?.usdBalance || 0).toFixed(2)}`
                : `${Number(receiverAfter?.balance || 0).toFixed(2)} ₽`,
              source: "التطبيق المصغر",
            });
          } catch (_) {}

          res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: true }));
          });
        } catch (error) {
          logBotError("http.webapp.transfer", error);
          res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: "transfer_failed" }));
        }
        return;
      }
      if (req.method === "POST" && requestUrl.pathname === "/webapp/convert") {
        try {
          const payload = await readJsonBody(req);
          const userId = requireWebAppUser(req, res, payload);
          if (!userId) return;
          if (isBlockedByMaintenance(userId, appStore)) {
            sendJson(res, 503, { ok: false, error: "maintenance", message: appStore.getMaintenanceMessage() });
            return;
          }
          await withUserLock(userId, async () => {
            const from = String(payload?.from || "RUB").toUpperCase();
            const to = String(payload?.to || "USD").toUpperCase();
            const amount = parseMoney(payload?.amount);
            const user = appStore.findUserById(userId);
            if (!user || !amount || from === to) return sendJson(res, 400, { ok: false, error: "invalid_convert_data" });
            if (user.isBanned) return sendJson(res, 403, { ok: false, error: "banned", message: "⛔ تم حظر حسابك من استخدام البوت." });

            let convertedAmount = 0;
            if (from === "RUB" && to === "USD") {
              convertedAmount = Number((Math.floor((amount / RUB_PER_USD) * 100) / 100).toFixed(2));
              if (Number(user.balance || 0) < amount || convertedAmount <= 0) return sendJson(res, 400, { ok: false, error: "insufficient_balance" });
              appStore.deductBalance(userId, amount);
              appStore.addUsdBalance(userId, convertedAmount);
            } else if (from === "USD" && to === "RUB") {
              // تحويل محفظة الدولار الفعلية فقط؛ رصيد الروبل لا يُحتسب مرتين
              if (Number(user.usdBalance || 0) < amount) return sendJson(res, 400, { ok: false, error: "insufficient_balance" });
              convertedAmount = Number((amount * RUB_PER_USD).toFixed(2));
              appStore.deductUsdBalance(userId, amount);
              appStore.addBalance(userId, convertedAmount);
            } else {
              return sendJson(res, 400, { ok: false, error: "unsupported_convert_pair" });
            }
            appStore.addTransaction({ type: "wallet_convert", userId, from, to, amount, convertedAmount, status: "completed" });
            return sendJson(res, 200, { ok: true });
          });
        } catch (error) {
          logBotError("http.webapp.convert", error);
          res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: "convert_failed" }));
        }
        return;
      }
      if (req.method === "GET" && requestUrl.pathname === "/webapp/virtual-numbers/apps") {
        const apps = [
          "WhatsApp",
          "Telegram",
          "Instagram",
          "Facebook",
          "Twitter",
          "TikTok",
          "Google",
          "Snapchat",
          "Viber",
          "Discord",
        ];
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, apps }));
        return;
      }
      if (req.method === "GET" && requestUrl.pathname === "/webapp/ready/servers") {
        try {
          const service = String(req.query?.service || "tg").toLowerCase() === "wa" ? "wa" : "tg";
          const servers = getReadyProvidersMeta(service, appStore).map((s) => ({
            id: s.publicId,
            name: s.name,
          }));
          res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: true, service, servers }));
        } catch (error) {
          logBotError("http.webapp.ready.servers", error);
          res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: "servers_failed" }));
        }
        return;
      }
      if (req.method === "GET" && requestUrl.pathname === "/webapp/ready/countries") {
        try {
          const service = String(req.query?.service || "tg").toLowerCase() === "wa" ? "wa" : "tg";
          const rawServer = String(req.query?.server || "all").trim();
          const resolvedServer = resolvePublicServerKey(service, appStore, rawServer);
          const forceRefresh = String(req.query?.refresh || "") === "1";
          const result = await getReadyCountries(service, appStore, {
            providerKey: resolvedServer && resolvedServer !== "all" ? resolvedServer : undefined,
            forceRefresh,
            withMeta: true,
          });
          res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({
            ok: true,
            service,
            server: rawServer || "all",
            hasLiveData: Boolean(result.hasLiveData),
            countries: (result.countries || []).map((c) => ({
              id: String(c.id),
              code: c.code || "",
              dialCode: c.dialCode || "",
              name_ar: c.name_ar || "",
              name_en: c.name_en || c.name_ar || "",
              flag: c.flag || "🌍",
              priceUsd: Number(c.priceUsd || 0),
              priceRub: Number(c.priceRub || 0),
              stock: Number(c.stock || 0),
            })),
          }));
        } catch (error) {
          logBotError("http.webapp.ready.countries", error);
          res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: "ready_countries_failed" }));
        }
        return;
      }
      if (req.method === "POST" && requestUrl.pathname === "/webapp/ready/buy") {
        try {
          const payload = await readJsonBody(req);
          const initCheck = validateTelegramWebAppInitData(payload?.initData, BOT_TOKEN);
          if (!initCheck.ok) {
            res.writeHead(401, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({
              ok: false,
              error: "unauthorized",
              message: "يرجى فتح التطبيق المصغر من داخل تيليجرام.",
            }));
            return;
          }
          const verifiedUserId = Number(initCheck.user.id);
          if (isBlockedByMaintenance(verifiedUserId, appStore)) {
            res.writeHead(503, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, error: "maintenance", message: appStore.getMaintenanceMessage() }));
            return;
          }
          await withUserLock(verifiedUserId, async () => {
            const verifiedUser = appStore.getOrCreateUser(initCheck.user);
            if (verifiedUser?.isBanned) {
              res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
              res.end(JSON.stringify({ ok: false, error: "banned", message: "⛔ تم حظر حسابك من استخدام البوت." }));
              return;
            }
            const service = String(payload?.service || "tg").toLowerCase() === "wa" ? "wa" : "tg";
            const rawServer = String(payload?.server || "all").trim() || "all";
            const resolvedServer = resolvePublicServerKey(service, appStore, rawServer);
            const countryId = String(payload?.country_id || "").trim();
            if (!countryId) {
              res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
              res.end(JSON.stringify({ ok: false, error: "invalid_country", message: "يرجى اختيار الدولة." }));
              return;
            }
            setSelectedReadyServer(verifiedUser.userId, service, resolvedServer);
            const ok = await executeReadyBuy(bot, verifiedUser.userId, verifiedUser, countryId, 0, appStore, service, appContext);
            res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({
              ok: Boolean(ok),
              message: ok
                ? "✅ تم إرسال تفاصيل الرقم إلى محادثة البوت ويصلك الكود تلقائياً!"
                : "تعذر إتمام الطلب، راجع رسالة البوت لمزيد من التفاصيل.",
            }));
          });
        } catch (error) {
          logBotError("http.webapp.ready.buy", error);
          res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: "ready_buy_failed", message: "حدث خطأ أثناء تنفيذ الطلب." }));
        }
        return;
      }
      if (req.method === "GET" && requestUrl.pathname === "/webapp/virtual-numbers/countries") {
        try {
          const appName = String(req.query?.app || "WhatsApp");
          const serviceCode = getGrizzlyServiceCode(appName);
          const hit = countriesCache.get(serviceCode);
          if (hit && Date.now() - hit.at < 20000) {
            sendJson(res, 200, { ok: true, app: appName, countries: hit.countries });
            return;
          }
          const [p1Raw, p2Raw, p1Countries, p2Countries] = await Promise.all([
            getServicePrices(serviceCode, "server1"),
            getServicePrices(serviceCode, "server2"),
            getProviderCountries("server1"),
            getProviderCountries("server2"),
          ]);
          const map = new Map();
          const pushFrom = (raw, providerKey, countriesMap) => {
            Object.entries(raw || {}).forEach(([countryId, entry]) => {
              const pack = entry?.[serviceCode] && typeof entry[serviceCode] === "object" ? entry[serviceCode] : entry;
              const supplierPrice = Number(pack?.cost ?? pack?.price);
              const availableCount = Number(pack?.count ?? pack?.qty ?? pack?.stock ?? 0);
              if (!Number.isFinite(supplierPrice) || supplierPrice <= 0) return;
              if (!Number.isFinite(availableCount) || availableCount <= 0) return;
              const sellPrice = Math.ceil(parseFloat(supplierPrice) * 25 * 1.2);
              const countryMeta = getGrizzlyCountryMeta(countryId);
              const providerCountryName = String((countriesMap || {})[String(countryId)] || "").trim();
              const safeProviderCountryName = ""; // keep names consistent with main bot mapping
              const safeMetaEn = isLikelyMojibake(countryMeta?.name_en) ? "" : String(countryMeta?.name_en || "").trim();
              const safeMetaAr = isLikelyMojibake(countryMeta?.name_ar) ? "" : String(countryMeta?.name_ar || "").trim();
              const countryName = safeProviderCountryName || safeMetaEn || safeMetaAr || `Country ${countryId}`;
              const previous = map.get(String(countryId)) || {
                id: String(countryId),
                name: countryName,
                name_en: safeMetaEn || countryName,
                name_ar: safeMetaAr || countryName,
                flag: countryMeta?.flag || "🌍",
                options: [],
                availableCount: 0,
              };
              previous.options.push({ providerKey, sellPrice, availableCount });
              previous.availableCount += Math.max(0, Math.floor(availableCount));
              map.set(String(countryId), previous);
            });
          };
          pushFrom(p1Raw, "server1", p1Countries);
          pushFrom(p2Raw, "server2", p2Countries);
          const countries = [...map.values()].map((c) => ({
            ...c,
            options: c.options.sort((a, b) => Number(a.sellPrice) - Number(b.sellPrice)),
            minSellPrice: c.options.length ? Number(c.options[0].sellPrice) : 0,
          })).sort((a, b) => Number(a.minSellPrice) - Number(b.minSellPrice));
          res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
          if (countries.length && countriesCache.size < 200) countriesCache.set(serviceCode, { at: Date.now(), countries });
          res.end(JSON.stringify({ ok: true, app: appName, countries }));
        } catch (error) {
          logBotError("http.webapp.vn.countries", error);
          res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: "failed_to_load_countries" }));
        }
        return;
      }
      if (req.method === "GET" && requestUrl.pathname === "/webapp/virtual-numbers/status") {
        try {
          const activationId = String(req.query?.activation_id || "");
          const providerKey = String(req.query?.provider_key || "server2");
          const userId = requireWebAppUser(req, res);
          if (!userId) return;
          if (!ownsActivation(appStore, activationId, userId)) {
            sendJson(res, 403, { ok: false, error: "forbidden" });
            return;
          }
          const statusRaw = await getSmsStatus(activationId, providerKey);
          const statusText = String(statusRaw || "").trim();
          let status = "pending";
          let code = "";
          if (statusText.startsWith("STATUS_OK")) {
            status = "received";
            code = String(statusText.split(":")[1] || "");
          } else if (statusText.startsWith("STATUS_CANCEL")) {
            status = "cancelled";
          } else if (!statusText || statusText.startsWith("ERROR")) {
            status = "error";
          }
          res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: true, status, code, raw: statusText }));
        } catch (error) {
          logBotError("http.webapp.vn.status", error);
          res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: "status_failed" }));
        }
        return;
      }
      if (req.method === "POST" && requestUrl.pathname === "/webapp/virtual-numbers/buy") {
        try {
          const payload = await readJsonBody(req);
          const userId = requireWebAppUser(req, res, payload);
          if (!userId) return;
          await withUserLock(userId, async () => {
          if (isBlockedByMaintenance(userId, appStore)) {
            res.writeHead(503, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, error: "maintenance", message: appStore.getMaintenanceMessage() }));
            return;
          }
          const appName = String(payload?.app || "WhatsApp");
          const countryId = String(payload?.country_id || "");
          const selectedProvider = String(payload?.provider_key || "").trim();
          const selectedPrice = Number(payload?.price_rub || 0);

          const user = appStore.findUserById(userId);
          if (!user) {
            res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, error: "user_not_found" }));
            return;
          }
          if (user.isBanned) {
            res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, error: "banned", message: "⛔ تم حظر حسابك من استخدام البوت." }));
            return;
          }

          const serviceCode = getGrizzlyServiceCode(appName);
          const [cat1, cat2] = await Promise.all([
            getGrizzlyVirtualNumberCatalog(appName, { providerKey: "server1" }),
            getGrizzlyVirtualNumberCatalog(appName, { providerKey: "server2" }),
          ]);
          let options = []
            .concat(cat1.countries || [], cat2.countries || [])
            .filter((x) => String(x.id) === countryId);
          if (selectedProvider) {
            options = options.filter((x) => String(x.providerKey) === selectedProvider);
          }
          if (Number.isFinite(selectedPrice) && selectedPrice > 0) {
            options = options.filter((x) => Number(x.sellPrice) === selectedPrice);
          }
          options = options.sort((a, b) => Number(a.sellPrice) - Number(b.sellPrice));

          if (!options.length) {
            res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, error: "country_not_available" }));
            return;
          }

          const chosen = options[0];
          const price = Number(chosen.sellPrice || 0);
          if (!Number.isFinite(price) || price <= 0 || Number(user.balance || 0) < price) {
            res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, error: "insufficient_balance", need: price, balance: Number(user.balance || 0) }));
            return;
          }

          let acquired = null;
          for (const option of options) {
            if (!(Number(option.sellPrice) > 0) || Number(option.sellPrice) > Number(user.balance || 0)) continue;
            const response = await requestNumber(serviceCode, countryId, option.providerKey || "server2");
            const text = String(response || "").trim();
            if (text && text.includes("ACCESS_NUMBER")) {
              const [, activationId, number] = text.split(":");
              acquired = {
                activationId: String(activationId || ""),
                number: String(number || ""),
                providerKey: option.providerKey || "server2",
                price: Number(option.sellPrice || 0),
                countryName: option.name_ar || option.name_en || chosen.name_ar || "",
                flag: option.flag || chosen.flag || "🌍",
              };
              break;
            }
          }

          if (!acquired) {
            res.writeHead(502, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, error: "provider_no_number" }));
            return;
          }

          appStore.deductBalance(user.userId, acquired.price);
          appStore.incrementTransactions(user.userId);
          const vnProfitRub = Math.max(0, Number((acquired.price - acquired.price / 1.2).toFixed(2)));
          const vnSupplierCostUsd = Number(((acquired.price - vnProfitRub) / Math.max(1, RUB_PER_USD)).toFixed(4));
          appStore.addProfit(vnProfitRub);
          appStore.addTransaction({
            type: "virtual_number_purchase",
            userId: user.userId,
            serviceKey: "virtual_numbers",
            appName,
            countryId,
            providerKey: acquired.providerKey,
            activationId: acquired.activationId,
            number: acquired.number,
            amount: acquired.price,
            profitRub: vnProfitRub,
            supplierCostUsd: vnSupplierCostUsd,
            status: "pending",
          });

          res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({
            ok: true,
            order: {
              app: appName,
              country_id: countryId,
              country_name: acquired.countryName,
              flag: acquired.flag,
              provider_key: acquired.providerKey,
              activation_id: acquired.activationId,
              number: acquired.number,
              price_rub: acquired.price,
            },
          }));
          });
        } catch (error) {
          logBotError("http.webapp.vn.buy", error);
          res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: "buy_failed" }));
        }
        return;
      }

      if (req.method === "GET" && requestUrl.pathname === "/webapp/social-boost/servers") {
        const lang = String(req.query?.lang || "ar").toLowerCase() === "en" ? "en" : "ar";
        const servers = getSmmServersCatalog(appStore, lang);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, servers }));
        return;
      }

      if (req.method === "GET" && requestUrl.pathname === "/webapp/social-boost/platforms") {
        const lang = String(req.query?.lang || "ar").toLowerCase() === "en" ? "en" : "ar";
        const serverKey = normalizeSmmServerKey(req.query?.server) || null;
        const platforms = getSmmPlatformsCatalog(appStore, lang, serverKey).map((p) => ({
          key: p.key,
          name: p.name,
          icon: p.icon,
          count: p.count,
        }));
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, platforms }));
        return;
      }

      if (req.method === "GET" && requestUrl.pathname === "/webapp/social-boost/categories") {
        const lang = String(req.query?.lang || "ar").toLowerCase() === "en" ? "en" : "ar";
        const serverKey = normalizeSmmServerKey(req.query?.server) || null;
        const platformKey = String(req.query?.platform || "").toLowerCase();
        const cats = getSmmCategoriesForPlatform(appStore, platformKey, lang, serverKey);
        const totalCount = cats.reduce((sum, c) => sum + Number(c.count || 0), 0);
        const categories = cats.length > 1
          ? [
              {
                key: "all",
                icon: "📋",
                name: lang === "ar" ? `الكل (${totalCount})` : `All (${totalCount})`,
                count: totalCount,
              },
              ...cats.map((c) => ({
                key: c.key,
                icon: c.icon,
                name: `${c.icon ? c.icon + " " : ""}${c.name} (${c.count})`,
                count: c.count,
              })),
            ]
          : cats.map((c) => ({
              key: c.key,
              icon: c.icon,
              name: `${c.icon ? c.icon + " " : ""}${c.name} (${c.count})`,
              count: c.count,
            }));
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, categories }));
        return;
      }

      if (req.method === "GET" && requestUrl.pathname === "/webapp/social-boost/services") {
        const lang = String(req.query?.lang || "ar").toLowerCase() === "en" ? "en" : "ar";
        const serverKey = normalizeSmmServerKey(req.query?.server) || null;
        const platformKey = String(req.query?.platform || "").toLowerCase();
        const categoryKey = String(req.query?.category || "").toLowerCase();
        const query = String(req.query?.q || "").trim();

        let list = [];
        if (query) {
          list = searchSmmServices(query, appStore, 60, serverKey);
        } else if (categoryKey === "all") {
          list = getEffectiveSmmCatalog(appStore, { includeDisabled: false })
            .filter((s) => s.platformKey === platformKey && (!serverKey || s.serverKey === serverKey))
            .sort((a, b) => Number(a.pricePer1000Rub || 0) - Number(b.pricePer1000Rub || 0));
        } else {
          list = getCachedSmmServicesByCategory(platformKey, categoryKey, appStore, serverKey);
        }

        const services = list
          .map((cached) => {
            const unit = Number(cached?.pricePerUnitRub || 0);
            const per1k = Number(cached?.pricePer1000Rub || 0);
            const srvKey = cached.serverKey || "s2";
            return {
              id: String(cached.serviceId),
              serverKey: srvKey,
              serverLabel: getSmmServerLabel(srvKey, lang),
              name: sanitizePublicSmmText(
                lang === "ar" ? (cached.publicNameAr || cached.nameAr || cached.name) : (cached.publicNameEn || cached.nameEn || cached.name),
                lang === "ar" ? "خدمة رشق" : "Boost Service"
              ),
              pricePerUnitRub: Number.isFinite(unit) ? Number(unit.toFixed(6)) : 0,
              pricePer1000Rub: Number.isFinite(per1k) ? Number(per1k.toFixed(2)) : 0,
              sellUsdPer1000: Number(cached.sellUsdPer1000 || 0),
              min: Number(cached.min || 1),
              max: Number(cached.max || 100000),
              estimatedTime: lang === "en"
                ? (cached.estimatedTimeEn || formatEstimatedTime(cached.averageTime || cached.estimatedTime, "en"))
                : (cached.estimatedTimeAr || formatEstimatedTime(cached.averageTime || cached.estimatedTime, "ar")),
              refill: Boolean(cached.refill),
              isManual: Boolean(cached.isManual),
            };
          })
          .filter((x) => x.pricePerUnitRub > 0)
          .slice(0, 100);

        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, services }));
        return;
      }

      if (req.method === "POST" && requestUrl.pathname === "/webapp/social-boost/order") {
        try {
          const payload = await readJsonBody(req);
          const userId = requireWebAppUser(req, res, payload);
          if (!userId) return;
          await withUserLock(userId, async () => {
            if (isBlockedByMaintenance(userId, appStore)) {
              res.writeHead(503, { "Content-Type": "application/json; charset=utf-8" });
              res.end(JSON.stringify({ ok: false, error: "maintenance", message: appStore.getMaintenanceMessage() }));
              return;
            }
            const serviceId = String(payload?.service_id || "").trim();
            const link = String(payload?.link || "").trim();
            const quantity = Math.floor(Number(payload?.quantity || 0));
            const requestedSrv = normalizeSmmServerKey(payload?.server_key) || null;
            const user = appStore.findUserById(userId);
            const cached = getCachedSmmServiceById(serviceId, appStore);
            if (!user || !cached || !link || !Number.isFinite(quantity) || quantity <= 0) {
              res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
              res.end(JSON.stringify({ ok: false, error: "invalid_payload" }));
              return;
            }
            if (user.isBanned) {
              res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
              res.end(JSON.stringify({ ok: false, error: "banned", message: "⛔ تم حظر حسابك من استخدام البوت." }));
              return;
            }
            const min = Number(cached.min || 1);
            const max = Number(cached.max || 100000);
            if (quantity < min || quantity > max) {
              res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
              res.end(JSON.stringify({ ok: false, error: "invalid_quantity", min, max }));
              return;
            }
            const per1kRub = Number(cached.pricePer1000Rub || (Number(cached.pricePerUnitRub || 0) * 1000));
            const total = Math.max(0.01, Number(((per1kRub / 1000) * quantity).toFixed(2)));
            if (Number(user.balance || 0) < total) {
              res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
              res.end(JSON.stringify({ ok: false, error: "insufficient_balance", need: total, balance: Number(user.balance || 0) }));
              return;
            }
            const serverKey = requestedSrv || cached.serverKey || "s2";
            const order = await createSmmOrder({ serviceId, link, quantity, appStore, serverKey });
            if (!order?.success) {
              res.writeHead(502, { "Content-Type": "application/json; charset=utf-8" });
              res.end(JSON.stringify({ ok: false, error: "order_unavailable", message: "تعذر تنفيذ الطلب حالياً، يرجى المحاولة لاحقاً أو اختيار السيرفر الآخر." }));
              return;
            }
            appStore.deductBalance(userId, total);
            appStore.incrementTransactions(userId);
            const smmCfg = appStore.getServiceSetting ? appStore.getServiceSetting("social_boost") : null;
            const smmMargin = Math.max(0, Number(smmCfg?.profitMarginPercent ?? 30));
            const rubRateSmm = Math.max(1, Number(smmCfg?.exchangeRateRubPerUsd || process.env.SMM_RUB_PER_USD || process.env.RUB_PER_USD || 85));
            const costUsdPer1k = Number(cached.costUsdPer1000 || 0);
            const supplierCostUsd = costUsdPer1k > 0
              ? Number(((costUsdPer1k / 1000) * quantity).toFixed(4))
              : Number((total / (1 + smmMargin / 100) / rubRateSmm).toFixed(4));
            const profitRub = costUsdPer1k > 0
              ? Math.max(0, Number((total - supplierCostUsd * rubRateSmm).toFixed(2)))
              : (smmMargin > 0 ? Math.max(0, Number((total - total / (1 + smmMargin / 100)).toFixed(2))) : 0);

            const finalServerKey = order.serverKey || serverKey;
            const finalServerLabelAr = getSmmServerLabel(finalServerKey, "ar");
            const safeServiceName = sanitizePublicSmmText(cached.publicNameAr || cached.nameAr || cached.name, "خدمة رشق");
            const liveEtaAr = await fetchLiveEstimatedTimeForService(
              { ...cached, serverKey: finalServerKey },
              appStore,
              "ar"
            );
            const estimatedTime = liveEtaAr.text;
            const amountUsd = Math.max(0.01, Number((total / rubRateSmm).toFixed(2)));
            const nowDate = new Date();

            appStore.addProfit(profitRub);
            const tx = appStore.addTransaction({
              type: "social_boost_order",
              userId,
              serviceKey: "social_boost",
              serverKey: finalServerKey,
              serverLabel: finalServerLabelAr,
              providerKey: order.providerId || (order.manual ? "manual" : "smm"),
              providerName: order.providerName || cached.providerName || "",
              platformKey: cached.platformKey || "",
              categoryKey: cached.categoryKey || "",
              serviceId: String(cached.serviceId),
              serviceName: safeServiceName,
              link,
              quantity,
              amount: total,
              amountUsd,
              profitRub,
              supplierCostUsd,
              estimatedTime,
              estimatedTimeFromProvider: liveEtaAr.fromProvider,
              providerOrderId: String(order.orderId || ""),
              status: order.manual ? "pending" : "completed",
            });

            const internalOrderId = String(tx?.id || order.orderId || "");
            const displayOrderId = formatBoostOrderDisplayId(internalOrderId);
            const updatedUser = appStore.findUserById(userId);

            publishSocialBoostOrderSuccess(bot, {
              orderId: internalOrderId,
              serverKey: finalServerKey,
              serverLabel: finalServerLabelAr,
              platformLabel: cached.platformLabelAr || "خدمات التواصل",
              categoryKey: cached.categoryKey || "",
              categoryLabel: cached.categoryLabelAr || "",
              serviceName: safeServiceName,
              quantity,
              amountRub: total,
              amountUsd,
              amountLabel: `${total.toFixed(2)} ₽`,
              estimatedTime,
              estimatedTimeFromProvider: liveEtaAr.fromProvider,
              userId,
              link,
              createdAt: tx?.createdAt || nowDate,
              manual: Boolean(order.manual),
            }).catch(() => {});

            if (order.manual && ADMIN_ID) {
              safeTelegramCall(
                () =>
                  bot.sendMessage(
                    ADMIN_ID,
                    [
                      "🛠️ <b>طلب رشق يدوي جديد (WebApp)</b>",
                      `👤 العميل: <code>${userId}</code>`,
                      `🖥️ السيرفر: <b>${finalServerLabelAr}</b>`,
                      `📦 الخدمة: <b>${safeServiceName}</b>`,
                      `🔢 الكمية: <b>${quantity}</b>`,
                      `🔗 الرابط: <code>${link}</code>`,
                      `💰 المدفوع: <b>${total} RUB</b>`,
                      `🆔 العملية: <code>${internalOrderId}</code>`,
                    ].join("\n"),
                    {
                      parse_mode: "HTML",
                      reply_markup: {
                        inline_keyboard: [
                          [
                            { text: "✅ تأكيد الإتمام", callback_data: `admin:smm_ord_done:${tx.id}` },
                            { text: "❌ رفض واسترداد", callback_data: `admin:smm_ord_refund:${tx.id}` },
                          ],
                        ],
                      },
                    }
                  ),
                "webapp.smm.manualNotifyAdmin"
              );
            }

            res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
            res.end(
              JSON.stringify({
                ok: true,
                order_id: displayOrderId,
                internal_order_id: internalOrderId,
                display_order_id: displayOrderId,
                tx_id: String(tx.id || ""),
                server_key: finalServerKey,
                server_label: finalServerLabelAr,
                estimated_time: estimatedTime,
                remaining_balance: Number(updatedUser?.balance ?? 0),
                manual: Boolean(order.manual),
                charged_rub: total,
                amount_usd: amountUsd,
              })
            );
          });
        } catch (error) {
          logBotError("http.webapp.smm.order", error);
          res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: "order_failed" }));
        }
        return;
      }

      if (req.method === "GET" && requestUrl.pathname === "/webapp/game-topup/categories") {
        const lang = String(req.query?.lang || "ar").toLowerCase() === "en" ? "en" : "ar";
        const catalog = await getGameTopupCatalog();
        const categories = (catalog.categories || []).map((c) => ({ key: c.key, emoji: c.emoji, name: lang === "ar" ? c.name_ar : c.name_en }));
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, categories }));
        return;
      }

      if (req.method === "GET" && requestUrl.pathname === "/webapp/game-topup/games") {
        const lang = String(req.query?.lang || "ar").toLowerCase() === "en" ? "en" : "ar";
        const categoryKey = String(req.query?.category || "");
        const catalog = await getGameTopupCatalog();
        const games = getGamesByCategory(catalog, categoryKey).map((g) => ({ key: g.key, emoji: g.emoji, name: lang === "ar" ? g.name_ar : g.name_en }));
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, games }));
        return;
      }

      if (req.method === "GET" && requestUrl.pathname === "/webapp/game-topup/packages") {
        const lang = String(req.query?.lang || "ar").toLowerCase() === "en" ? "en" : "ar";
        const gameKey = String(req.query?.game || "");
        const catalog = await getGameTopupCatalog();
        const game = getGameByKey(catalog, gameKey);
        if (!game) {
          res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: "game_not_found" }));
          return;
        }
        const packages = (game.packages || []).map((p, i) => ({
          index: i,
          label: lang === "ar" ? p.units_ar : p.units_en,
          priceRub: Number((Number(p.priceRub || 0) * USD_TO_RUB_RATE).toFixed(2)),
        }));
        const custom = game.custom ? {
          min: Number(game.custom.min || 0),
          max: Number(game.custom.max || 0),
          unitLabel: lang === "ar" ? game.custom.unitLabelAr : game.custom.unitLabelEn,
          unitPriceRub: Number((Number(game.custom.unitPriceRub || 0) * USD_TO_RUB_RATE).toFixed(4)),
        } : null;
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, game: { key: game.key, name: lang === "ar" ? game.name_ar : game.name_en, emoji: game.emoji }, packages, custom }));
        return;
      }

      if (req.method === "POST" && requestUrl.pathname === "/webapp/game-topup/order") {
        try {
          const payload = await readJsonBody(req);
          const userId = requireWebAppUser(req, res, payload);
          if (!userId) return;
          await withUserLock(userId, async () => {
          if (isBlockedByMaintenance(userId, appStore)) {
            res.writeHead(503, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, error: "maintenance", message: appStore.getMaintenanceMessage() }));
            return;
          }
          const gameKey = String(payload?.game_key || "");
          const playerId = String(payload?.player_id || "").trim();
          const user = appStore.findUserById(userId);
          const catalog = await getGameTopupCatalog();
          const game = getGameByKey(catalog, gameKey);
          if (!user || !game || !playerId) {
            res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, error: "invalid_payload" }));
            return;
          }
          if (user.isBanned) {
            res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, error: "banned", message: "⛔ تم حظر حسابك من استخدام البوت." }));
            return;
          }

          let totalRub = 0;
          let packageItem = null;
          let quantity = null;
          let packageLabel = "";
          if (payload?.package_index !== undefined && payload?.package_index !== null && String(payload.package_index) !== "") {
            packageItem = game.packages[Number(payload.package_index)];
            if (!packageItem) {
              res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
              res.end(JSON.stringify({ ok: false, error: "invalid_package" }));
              return;
            }
            totalRub = Number((Number(packageItem.priceRub || 0) * USD_TO_RUB_RATE).toFixed(2));
            packageLabel = packageItem.units_ar || packageItem.units_en || "Package";
          } else {
            const customQuantity = Number(payload?.custom_quantity || 0);
            if (!game.custom || !Number.isFinite(customQuantity) || customQuantity <= 0) {
              res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
              res.end(JSON.stringify({ ok: false, error: "invalid_custom_quantity" }));
              return;
            }
            const min = Number(game.custom.min || 0);
            const max = Number(game.custom.max || 0);
            if (customQuantity < min || customQuantity > max) {
              res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
              res.end(JSON.stringify({ ok: false, error: "custom_quantity_out_of_range", min, max }));
              return;
            }
            quantity = customQuantity;
            totalRub = Number((Number(game.custom.unitPriceRub || 0) * customQuantity * USD_TO_RUB_RATE).toFixed(2));
            packageLabel = `${customQuantity} ${game.custom.unitLabelAr || game.custom.unitLabelEn || "Units"}`;
          }

          if (Number(user.balance || 0) < totalRub) {
            res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, error: "insufficient_balance", need: totalRub, balance: Number(user.balance || 0) }));
            return;
          }

          const order = await executeGameTopupOrder({ game, playerId, packageItem, quantity });
          if (!order?.success) {
            res.writeHead(502, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, error: "provider_failed" }));
            return;
          }

          appStore.deductBalance(userId, totalRub);
          appStore.incrementTransactions(userId);
          const gameCfg = appStore.getServiceSetting ? appStore.getServiceSetting("game_topup") : null;
          const gameMargin = Math.max(0, Number(gameCfg?.profitMarginPercent ?? 20));
          const gameProfitRub = gameMargin > 0
            ? Math.max(0, Number((totalRub - totalRub / (1 + gameMargin / 100)).toFixed(2)))
            : 0;
          const rubRateGame = Math.max(1, Number(process.env.RUB_PER_USD || 85));
          const gameSupplierUsd = Number(((totalRub - gameProfitRub) / rubRateGame).toFixed(4));
          appStore.addProfit(gameProfitRub);
          appStore.addTransaction({
            type: "game_topup_order",
            serviceKey: "game_topup",
            userId,
            amount: totalRub,
            profitRub: gameProfitRub,
            supplierCostUsd: gameSupplierUsd,
            gameKey: game.key,
            gameNameAr: game.name_ar,
            gameNameEn: game.name_en,
            playerId,
            packageLabel,
            quantity: quantity || null,
            providerOrderId: String(order.orderId || ""),
            provider: order.provider,
            providerStatus: order.status,
          });
          res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: true, order_id: String(order.orderId || ""), charged_rub: totalRub, package_label: packageLabel }));
          });
        } catch (error) {
          logBotError("http.webapp.game.order", error);
          res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: "order_failed" }));
        }
        return;
      }

      if (req.method === "POST" && requestUrl.pathname === "/crypto-webhook") {
        let body = "";
        req.setEncoding("utf8");
        req.on("data", (chunk) => {
          body += chunk;
          if (body.length > 2 * 1024 * 1024) {
            req.destroy();
          }
        });

        req.on("end", async () => {
          try {
            // توقيع Crypto Pay: HMAC-SHA256 للجسم الخام بمفتاح SHA256(token). بدون توقيع صحيح لا شحن.
            const token = String(process.env.CRYPTO_PAY_TOKEN || process.env.CRYPTO_BOT_TOKEN || "").trim();
            const given = Buffer.from(String(req.headers?.["crypto-pay-api-signature"] || ""), "hex");
            const expected = crypto.createHmac("sha256", crypto.createHash("sha256").update(token).digest()).update(body).digest();
            if (!token || given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
              sendJson(res, 401, { ok: false, error: "invalid_signature" });
              return;
            }
            const parsed = body ? JSON.parse(body) : {};
            const event = parsed?.payload || parsed;
            const result = await withUserLock(`invoice:${event?.invoice_id}`, () => handleCryptoWebhookEvent(event));
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: true, ...result }));
          } catch (error) {
            logBotError("http.crypto_webhook", error, { body });
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: false, error: "invalid webhook payload" }));
          }
        });
        return;
      }

      if (req.method === "POST" && requestUrl.pathname === "/cryptomus-webhook") {
        let body = "";
        req.on("data", (chunk) => {
          body += chunk;
          if (body.length > 2 * 1024 * 1024) {
            req.destroy();
          }
        });

        req.on("end", async () => {
          try {
            const parsed = body ? JSON.parse(body) : {};
            const signature = req.headers?.sign || req.headers?.Sign || req.headers?.SIGN || "";
            const payloadWithSignature = { ...parsed, __signature: String(signature || "") };
            const lockOrderKey = String(
              parsed?.payload?.order_id || parsed?.result?.order_id || parsed?.order_id || parsed?.uuid || "anon"
            );
            const result = await withUserLock(`cryptomus:${lockOrderKey}`, () =>
              handleCryptomusWebhookEvent(body || "{}", payloadWithSignature)
            );
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: true, ...result }));
          } catch (error) {
            logBotError("http.cryptomus_webhook", error, { body });
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: false, error: "invalid cryptomus webhook payload" }));
          }
        });
        return;
      }

      // --- Digital Services Telegram Mini App (/webapp/services) ---
      if (req.method === "GET" && requestUrl.pathname === "/webapp/services") {
        try {
          const fsMod = require("fs");
          const pathMod = require("path");
          const appPath = pathMod.join(__dirname, "webapp", "digital-services.html");
          const html = fsMod.readFileSync(appPath, "utf8");
          res.writeHead(200, {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
          });
          res.end(html);
        } catch (err) {
          logBotError("http.webapp.services", err);
          res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Digital services app unavailable.");
        }
        return;
      }

      if (req.method === "GET" && requestUrl.pathname === "/webapp/services/catalog") {
        try {
          const {
            getCurrencyMeta,
            getUserDisplayCurrency,
            formatUserBalance,
          } = require("./utils/formatters");
          const { getStarsPricing, STAR_PRESETS } = require("./services/tgStarsFlowService");
          const { getTgPremiumPricing } = require("./services/proAccountsFlowService");
          const tgstorexMod = require("./services/tgstorexService");

          const initData = String(req.headers?.["x-telegram-init-data"] || "").trim();
          let user = null;
          if (initData) {
            const check = validateTelegramWebAppInitData(initData, BOT_TOKEN);
            if (check.ok && check.user?.id) {
              user = appStore.findUserById(Number(check.user.id)) || null;
            }
          }

          const displayCode = getUserDisplayCurrency(user);
          const currencyMeta = getCurrencyMeta(displayCode);
          const balanceDisplay = user ? formatUserBalance(user) : "$0.00";

          if (tgstorexMod.isTgstorexConfigured()) {
            await tgstorexMod.getTelegramPrices().catch(() => {});
          }

          const starsPricing = getStarsPricing(appStore);
          const premPricing = getTgPremiumPricing(appStore);

          const starsItems = STAR_PRESETS.map((qty) => {
            const rub = starsPricing.calcPackRub(qty);
            const usd = Number((rub / starsPricing.rubPerUsd).toFixed(2));
            return {
              kind: "stars",
              title: `${qty.toLocaleString("en-US")} نجمة تيليجرام`,
              subtitle: "تسليم تلقائي عبر اليوزرنيم",
              emoji: "⭐",
              quantity: qty,
              unitUsd: Number(((starsPricing.unitCostUsd * (1 + starsPricing.marginPercent / 100))).toFixed(5)),
              priceUsd: usd,
              badge: "تلقائي",
              badgeTone: "green",
            };
          });

          const premiumItems = [3, 6, 12].map((months) => {
            const rub = premPricing.getPriceRub(months);
            const usd = Number((rub / premPricing.rubPerUsd).toFixed(2));
            return {
              kind: "premium",
              title: `تيليجرام بريميوم — ${months} أشهر`,
              subtitle: "تفعيل مباشر عبر اليوزرنيم بدون كلمة مرور",
              emoji: "💎",
              months,
              priceUsd: usd,
              badge: "رسمي",
              badgeTone: "green",
            };
          });

          const gtCatalog = await getGameTopupCatalog();
          const mapGameCard = (g) => {
            const pkgs = Array.isArray(g.packages)
              ? g.packages.map((p) => ({
                  label: p.units_ar || p.units_en,
                  priceUsd: Number(p.priceRub || 0),
                }))
              : [];
            const minUsd = pkgs.length ? Math.min(...pkgs.map((p) => p.priceUsd).filter((n) => n > 0)) : 0;
            return {
              kind: "game_topup",
              gameKey: g.key,
              title: g.name_ar || g.name_en,
              titleEn: g.name_en || "",
              subtitle: `${pkgs.length} باقات متاحة`,
              emoji: g.emoji || "🎮",
              priceUsd: Number.isFinite(minUsd) ? minUsd : 0,
              packages: pkgs,
              badge: "شحن فوري",
              badgeTone: "green",
            };
          };

          const appsItems = (gtCatalog.games || [])
            .filter((g) => g.categoryKey === "social_live")
            .map(mapGameCard);
          const gamesItems = (gtCatalog.games || [])
            .filter((g) => g.categoryKey !== "social_live")
            .map(mapGameCard);

          let tgReadyItems = [];
          let tgReadyStatus = "";
          try {
            const readyMeta = await getReadyCountries("tg", appStore, { withMeta: true });
            if (readyMeta && Array.isArray(readyMeta.countries) && readyMeta.countries.length > 0) {
              tgReadyItems = readyMeta.countries.slice(0, 60).map((c) => ({
                kind: "tg_ready",
                countryId: String(c.id),
                title: c.name_ar || c.name_en || `دولة ${c.id}`,
                titleEn: c.name_en || "",
                subtitle: `المتوفر: ${c.stock} رقم`,
                flag: c.flag || "🌍",
                available: Number(c.stock || 0),
                priceUsd: Number(c.priceUsd || 0),
                badge: "جاهز",
                badgeTone: "green",
              }));
            } else {
              tgReadyStatus = readyMeta?.configuredProvidersCount === 0
                ? "لم يتم ربط مفتاح خدمة الأرقام الجاهزة بعد في إعدادات الخادم."
                : (tgstorexMod.getLastTgstorexError() || "لا توجد أرقام متوفرة لحظياً، حاول التحديث لاحقاً.");
            }
          } catch (_) {
            tgReadyStatus = "تعذر جلب الأرقام المتاحة حالياً.";
          }

          const cardsItems = [
            { kind: "bot_redirect", title: "بطاقات فيزا وماستركارد افتراضية", subtitle: "إصدار فوري للدفع عبر الإنترنت", emoji: "💳", priceUsd: 0, badge: "عبر البوت", description: "افتح قسم شراء البطاقات داخل البوت لاختيار الفئة وتأكيد الإصدار." },
            { kind: "bot_redirect", title: "بطاقات المنصات والهدايا", subtitle: "Apple • Google Play • PlayStation • Steam", emoji: "🎁", priceUsd: 0, badge: "عبر البوت", description: "افتح قسم شحن الألعاب ← بطاقات المنصات داخل البوت لاختيار الفئة المطلوبة." },
          ];
          const softwareItems = [
            { kind: "bot_redirect", title: "أدوات الذكاء الاصطناعي (AI)", subtitle: "اشتراكات رسمية ومضمونة", emoji: "🤖", priceUsd: 0, badge: "عبر البوت", description: "افتح قسم اشتراكات البرامج داخل البوت لاختيار التطبيق والخطة والمدة." },
            { kind: "bot_redirect", title: "برامج التصميم والإنتاجية", subtitle: "حسابات مفعّلة بضمان كامل", emoji: "💻", priceUsd: 0, badge: "عبر البوت", description: "افتح قسم اشتراكات البرامج داخل البوت لاختيار الخطة المناسبة." },
            { kind: "bot_redirect", title: "منصات الترفيه والبث", subtitle: "تفعيل رسمي وسريع", emoji: "🎬", priceUsd: 0, badge: "عبر البوت", description: "افتح قسم اشتراكات البرامج داخل البوت لعرض جميع الباقات." },
          ];
          const socialBoostItems = [
            { kind: "bot_redirect", title: "رشق تيليجرام", subtitle: "أعضاء • مشاهدات • تفاعلات • تصويت", emoji: "✈️", priceUsd: 0, badge: "سيرفر 1 / 2", description: "افتح قسم رشق الحسابات والتطبيقات داخل البوت لاختيار السيرفر والخدمة بدقة." },
            { kind: "bot_redirect", title: "رشق إنستجرام وتيك توك", subtitle: "متابعين • لايكات • مشاهدات • تعليقات", emoji: "📸", priceUsd: 0, badge: "سيرفر 1 / 2", description: "افتح قسم رشق الحسابات داخل البوت لعرض أحدث الخدمات والأسعار." },
            { kind: "bot_redirect", title: "رشق يوتيوب وفيسبوك وإكس", subtitle: "خدمات متكاملة بأسعار الجملة", emoji: "🚀", priceUsd: 0, badge: "سيرفر 1 / 2", description: "افتح قسم رشق الحسابات داخل البوت لإتمام الطلب مع التتبع التلقائي." },
          ];

          sendJson(res, 200, {
            ok: true,
            currency: {
              code: currencyMeta.code,
              symbol: currencyMeta.symbol,
              prefix: currencyMeta.prefix,
              decimals: currencyMeta.decimals,
              perUsd: currencyMeta.perUsd,
            },
            balanceDisplay,
            tgReadyStatus,
            catalog: {
              tg_ready: tgReadyItems,
              stars: starsItems,
              premium: premiumItems,
              apps: appsItems,
              games: gamesItems,
              cards: cardsItems,
              software: softwareItems,
              social_boost: socialBoostItems,
            },
          });
        } catch (err) {
          logBotError("http.webapp.services.catalog", err);
          sendJson(res, 500, { ok: false, message: "تعذر تحميل قائمة الخدمات حالياً." });
        }
        return;
      }

      if (req.method === "POST" && requestUrl.pathname === "/webapp/services/order") {
        let payload = {};
        try {
          payload = await readJsonBody(req);
        } catch (_) {
          sendJson(res, 400, { ok: false, message: "بيانات الطلب غير صالحة." });
          return;
        }
        const verifiedUserId = requireWebAppUser(req, res, payload);
        if (!verifiedUserId) return;

        const kind = String(payload.kind || "").trim();
        const idemKey = String(payload.idempotencyKey || "").trim().slice(0, 80);
        if (!kind || !idemKey) {
          sendJson(res, 400, { ok: false, message: "معلومات الطلب غير مكتملة." });
          return;
        }

        const { formatUserBalance } = require("./utils/formatters");
        const { getStarsPricing, normalizeTelegramUsername } = require("./services/tgStarsFlowService");
        const { getTgPremiumPricing } = require("./services/proAccountsFlowService");
        const { executeGameTopupOrder } = require("./services/gameTopupProviderService");
        const { publishDigitalOrderSuccess, formatBoostOrderDisplayId } = require("./services/channelService");
        const tgstorexMod = require("./services/tgstorexService");

        await withUserLock(verifiedUserId, async () => {
          if (appStore.hasIdempotencyKey && appStore.hasIdempotencyKey(idemKey)) {
            sendJson(res, 409, { ok: false, message: "تم إرسال هذا الطلب مسبقاً." });
            return;
          }

          const user = appStore.findUserById(verifiedUserId);
          if (!user) {
            sendJson(res, 404, { ok: false, message: "لم يتم العثور على حسابك داخل البوت." });
            return;
          }

          if (kind === "stars") {
            const username = normalizeTelegramUsername(payload.username);
            const qty = Math.floor(Number(payload.quantity || 0));
            if (!username || !Number.isFinite(qty) || qty < 50 || qty > 100000) {
              sendJson(res, 400, { ok: false, message: "يرجى إدخال يوزرنيم صحيح وكمية بين 50 و 100,000 نجمة." });
              return;
            }
            if (!tgstorexMod.isTgstorexConfigured()) {
              sendJson(res, 503, { ok: false, message: "خدمة النجوم غير متاحة مؤقتاً. لم يتم خصم أي مبلغ." });
              return;
            }
            const pricing = getStarsPricing(appStore);
            const totalRub = pricing.calcPackRub(qty);
            if (Number(user.balance || 0) < totalRub) {
              sendJson(res, 400, { ok: false, message: "رصيدك غير كافٍ لإتمام هذه العملية." });
              return;
            }
            appStore.deductBalance(verifiedUserId, totalRub);
            if (appStore.recordIdempotencyKey) appStore.recordIdempotencyKey(idemKey, { userId: verifiedUserId, type: "wa_stars" });
            const orderRes = await tgstorexMod.buyStarsOrder({ username, quantity: qty, idempotencyKey: idemKey });
            if (!orderRes.ok) {
              appStore.addBalance(verifiedUserId, totalRub);
              sendJson(res, 502, { ok: false, message: tgstorexMod.sanitizeTgstorexPublicError(orderRes.message) + " تم استرجاع رصيدك تلقائياً." });
              return;
            }
            const amountUsd = Number((totalRub / pricing.rubPerUsd).toFixed(2));
            appStore.incrementTransactions(verifiedUserId);
            const tx = appStore.addTransaction({
              type: "tg_stars_order",
              serviceKey: "tg_stars",
              userId: verifiedUserId,
              target: `@${username}`,
              quantity: qty,
              amount: totalRub,
              amountUsd,
              providerOrderId: String(orderRes.orderId || ""),
              idempotencyKey: idemKey,
              status: orderRes.status || "completed",
            });
            publishDigitalOrderSuccess(bot, {
              orderId: tx?.id || orderRes.orderId,
              title: "طلب نجوم تيليجرام ناجح",
              sectionLabel: "نجوم تيليجرام (Mini App)",
              serviceName: `إرسال ${qty.toLocaleString("en-US")} نجمة`,
              quantityLabel: `${qty.toLocaleString("en-US")} ⭐`,
              amountRub: totalRub,
              amountUsd,
              userId: verifiedUserId,
              target: `@${username}`,
              statusText: "تم التنفيذ بنجاح وجارٍ التسليم",
              createdAt: tx?.createdAt || new Date(),
            }).catch(() => {});
            const after = appStore.findUserById(verifiedUserId);
            sendJson(res, 200, {
              ok: true,
              orderId: formatBoostOrderDisplayId(tx?.id || orderRes.orderId),
              balanceDisplay: formatUserBalance(after),
              message: `✅ تم تنفيذ طلب ${qty} نجمة إلى @${username} بنجاح.`,
            });
            return;
          }

          if (kind === "premium") {
            const username = normalizeTelegramUsername(payload.username);
            const months = Number(payload.months || 0);
            if (!username || ![3, 6, 12].includes(months)) {
              sendJson(res, 400, { ok: false, message: "يرجى إدخال يوزرنيم ومدة صالحة (3 أو 6 أو 12 شهر)." });
              return;
            }
            if (!tgstorexMod.isTgstorexConfigured()) {
              sendJson(res, 503, { ok: false, message: "خدمة بريميوم غير متاحة مؤقتاً. لم يتم خصم أي مبلغ." });
              return;
            }
            const pricing = getTgPremiumPricing(appStore);
            const totalRub = pricing.getPriceRub(months);
            if (Number(user.balance || 0) < totalRub) {
              sendJson(res, 400, { ok: false, message: "رصيدك غير كافٍ لإتمام هذه العملية." });
              return;
            }
            appStore.deductBalance(verifiedUserId, totalRub);
            if (appStore.recordIdempotencyKey) appStore.recordIdempotencyKey(idemKey, { userId: verifiedUserId, type: "wa_premium" });
            const orderRes = await tgstorexMod.buyPremiumOrder({ username, months, idempotencyKey: idemKey });
            if (!orderRes.ok) {
              appStore.addBalance(verifiedUserId, totalRub);
              sendJson(res, 502, { ok: false, message: tgstorexMod.sanitizeTgstorexPublicError(orderRes.message) + " تم استرجاع رصيدك تلقائياً." });
              return;
            }
            const amountUsd = Number((totalRub / pricing.rubPerUsd).toFixed(2));
            appStore.incrementTransactions(verifiedUserId);
            const tx = appStore.addTransaction({
              type: "tg_premium_order",
              serviceKey: "pro_accounts",
              userId: verifiedUserId,
              target: `@${username}`,
              months,
              amount: totalRub,
              amountUsd,
              providerOrderId: String(orderRes.orderId || ""),
              idempotencyKey: idemKey,
              status: orderRes.status || "completed",
            });
            publishDigitalOrderSuccess(bot, {
              orderId: tx?.id || orderRes.orderId,
              title: "تفعيل تيليجرام بريميوم ناجح",
              sectionLabel: "اشتراكات بريميوم (Mini App)",
              serviceName: `تيليجرام بريميوم ${months} أشهر`,
              quantityLabel: `${months} أشهر`,
              amountRub: totalRub,
              amountUsd,
              userId: verifiedUserId,
              target: `@${username}`,
              statusText: "تم التفعيل بنجاح",
              createdAt: tx?.createdAt || new Date(),
            }).catch(() => {});
            const after = appStore.findUserById(verifiedUserId);
            sendJson(res, 200, {
              ok: true,
              orderId: formatBoostOrderDisplayId(tx?.id || orderRes.orderId),
              balanceDisplay: formatUserBalance(after),
              message: `✅ تم تفعيل تيليجرام بريميوم (${months} أشهر) للحساب @${username}.`,
            });
            return;
          }

          if (kind === "game_topup") {
            const gameKey = String(payload.gameKey || "").trim();
            const pkgIndex = Math.floor(Number(payload.packageIndex || 0));
            const playerId = String(payload.playerId || "").trim().slice(0, 64);
            const catalog = await getGameTopupCatalog();
            const game = getGameByKey(catalog, gameKey);
            const pkg = game && Array.isArray(game.packages) ? game.packages[pkgIndex] : null;
            if (!game || !pkg || !playerId) {
              sendJson(res, 400, { ok: false, message: "بيانات اللعبة أو الباقة أو المعرف غير صالحة." });
              return;
            }
            const priceUsd = Number(pkg.priceRub || 0);
            const rubRate = Math.max(1, Number(appStore.getServiceSetting?.("game_topup")?.exchangeRateRubPerUsd || RUB_PER_USD || 85));
            const totalRub = Number((priceUsd * rubRate).toFixed(2));
            if (!(totalRub > 0) || Number(user.balance || 0) < totalRub) {
              sendJson(res, 400, { ok: false, message: "رصيدك غير كافٍ لإتمام عملية الشحن." });
              return;
            }
            appStore.deductBalance(verifiedUserId, totalRub);
            if (appStore.recordIdempotencyKey) appStore.recordIdempotencyKey(idemKey, { userId: verifiedUserId, type: "wa_game_topup" });
            const orderRes = await executeGameTopupOrder({
              game,
              playerId,
              packageItem: pkg,
              quantity: 1,
              idempotencyKey: idemKey,
            });
            if (!orderRes.success) {
              appStore.addBalance(verifiedUserId, totalRub);
              sendJson(res, 502, { ok: false, message: "تعذر تنفيذ الشحن حالياً، تم إعادة المبلغ إلى رصيدك تلقائياً." });
              return;
            }
            appStore.incrementTransactions(verifiedUserId);
            const tx = appStore.addTransaction({
              type: "game_topup_order",
              serviceKey: "game_topup",
              userId: verifiedUserId,
              amount: totalRub,
              amountUsd: priceUsd,
              gameKey: game.key,
              playerId,
              packageLabel: pkg.units_ar || pkg.units_en,
              providerOrderId: String(orderRes.orderId || ""),
              idempotencyKey: idemKey,
              status: "completed",
            });
            publishDigitalOrderSuccess(bot, {
              orderId: tx?.id || orderRes.orderId,
              title: "طلب شحن ألعاب وتطبيقات ناجح",
              sectionLabel: "شحن الألعاب والتطبيقات (Mini App)",
              serviceName: game.name_ar || game.name_en || game.key,
              quantityLabel: pkg.units_ar || pkg.units_en,
              amountRub: totalRub,
              amountUsd: priceUsd,
              userId: verifiedUserId,
              target: playerId,
              statusText: "تم التنفيذ بنجاح",
              createdAt: tx?.createdAt || new Date(),
            }).catch(() => {});
            const after = appStore.findUserById(verifiedUserId);
            sendJson(res, 200, {
              ok: true,
              orderId: formatBoostOrderDisplayId(tx?.id || orderRes.orderId),
              balanceDisplay: formatUserBalance(after),
              message: `✅ تم تنفيذ شحن ${game.name_ar || game.name_en} (${pkg.units_ar || pkg.units_en}) بنجاح.`,
            });
            return;
          }

          if (kind === "tg_ready") {
            const countryId = String(payload.countryId || "").trim();
            if (!countryId) {
              sendJson(res, 400, { ok: false, message: "يرجى اختيار دولة صالحة." });
              return;
            }
            const readyList = await getReadyCountries("tg", appStore, { forceRefresh: false });
            const chosen = Array.isArray(readyList) ? readyList.find((c) => String(c.id) === countryId) : null;
            if (!chosen) {
              sendJson(res, 404, { ok: false, message: "الرقم غير متوفر حالياً، يرجى التحديث والمحاولة مجدداً." });
              return;
            }
            if (Number(user.balance || 0) < Number(chosen.priceRub || 0)) {
              sendJson(res, 400, { ok: false, message: "رصيدك غير كافٍ لشراء هذا الرقم." });
              return;
            }
            const ok = await executeReadyBuy(bot, user.userId, user, countryId, 0, appStore, "tg", appContext);
            const after = appStore.findUserById(verifiedUserId);
            sendJson(res, ok ? 200 : 400, {
              ok: Boolean(ok),
              balanceDisplay: formatUserBalance(after),
              message: ok ? "✅ تم حجز الرقم وإرساله إليك داخل البوت!" : "تم إرسال تفاصيل الحالة إلى محادثة البوت.",
            });
            return;
          }

          sendJson(res, 400, { ok: false, message: "نوع الخدمة غير مدعوم في الطلب المباشر." });
        });
        return;
      }

      // --- Safe Static Image Assets for Mini Apps (/webapp/assets/*) ---
      if (req.method === "GET" && requestUrl.pathname.startsWith("/webapp/assets/")) {
        try {
          const fsMod = require("fs");
          const pathMod = require("path");
          const rawName = decodeURIComponent(requestUrl.pathname.slice("/webapp/assets/".length));
          if (!/^[a-z0-9_.-]+\.(jpg|jpeg|png|webp|svg)$/i.test(rawName)) {
            res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
            res.end("Invalid asset name");
            return;
          }
          const assetsRoot = pathMod.resolve(__dirname, "webapp", "assets");
          const filePath = pathMod.resolve(assetsRoot, rawName);
          if (!filePath.startsWith(assetsRoot + pathMod.sep) || !fsMod.existsSync(filePath)) {
            res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
            res.end("Not found");
            return;
          }
          const ext = pathMod.extname(filePath).toLowerCase();
          const mimeMap = {
            ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg",
            ".png": "image/png",
            ".webp": "image/webp",
            ".svg": "image/svg+xml",
          };
          const buf = fsMod.readFileSync(filePath);
          res.writeHead(200, {
            "Content-Type": mimeMap[ext] || "application/octet-stream",
            "Cache-Control": "public, max-age=86400",
            "X-Content-Type-Options": "nosniff",
          });
          res.end(buf);
        } catch (err) {
          logBotError("http.webapp.assets", err);
          res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Asset error");
        }
        return;
      }

      // --- Owner Admin Control Center Mini App (/webapp/admin) ---
      if (req.method === "GET" && requestUrl.pathname === "/webapp/admin") {
        try {
          const fsMod = require("fs");
          const pathMod = require("path");
          const adminHtmlPath = pathMod.join(__dirname, "webapp", "admin-control.html");
          const html = fsMod.readFileSync(adminHtmlPath, "utf8");
          res.writeHead(200, {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            "X-Frame-Options": "SAMEORIGIN",
          });
          res.end(html);
        } catch (err) {
          logBotError("http.webapp.admin", err);
          res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Admin control app unavailable.");
        }
        return;
      }

      if (req.method === "GET" && requestUrl.pathname === "/webapp/admin/api/overview") {
        const verifiedUserId = requireWebAppUser(req, res, {});
        if (!verifiedUserId) return;
        const { isAdminUser, PAYMENTS_CHANNEL_ID, BACKUP_CHANNEL_ID, ACTIVATIONS_CHANNEL_ID } = require("./config");
        if (!isAdminUser(verifiedUserId)) {
          sendJson(res, 403, { ok: false, error: "forbidden", message: "هذه اللوحة مخصصة لمالك البوت فقط." });
          return;
        }
        try {
          const { getUserUsdBalance, RUB_PER_USD } = require("./utils/formatters");
          const { getBackupStatus } = require("./services/backupService");
          const tgstorexMod = require("./services/tgstorexService");
          const users = appStore.getUsers ? appStore.getUsers() : (appStore.users || []);
          const fin = typeof appStore.getCustomerFinancialSummary === "function"
            ? appStore.getCustomerFinancialSummary()
            : { totalLiabilityUsd: 0 };
          const serviceLabels = [
            ["telegram_ready", "جاهز Telegram"],
            ["whatsapp_ready", "جاهز WhatsApp"],
            ["social_boost", "رشق الحسابات SMM"],
            ["tg_stars", "نجوم تيليجرام"],
            ["game_topup", "شحن الألعاب والتطبيقات"],
            ["pro_accounts", "اشتراكات البرامج"],
            ["cloud_services", "الخدمات السحابية"],
            ["temporary_emails", "الإيميلات المؤقتة"],
          ];
          const services = serviceLabels.map(([key, label]) => {
            const cfg = typeof appStore.getServiceSetting === "function" ? appStore.getServiceSetting(key) : { enabled: true, profitMarginPercent: 30 };
            return {
              key,
              label,
              enabled: cfg.enabled !== false,
              profitMarginPercent: Number(cfg.profitMarginPercent ?? 30),
            };
          });
          const recentUsers = [...users]
            .sort((a, b) => (Date.parse(b.lastSeenAt || b.createdAt || 0) || 0) - (Date.parse(a.lastSeenAt || a.createdAt || 0) || 0))
            .slice(0, 10)
            .map((u) => ({
              userId: u.userId,
              name: u.firstName || u.username || String(u.userId),
              isBanned: Boolean(u.isBanned),
              balanceUsd: Number(getUserUsdBalance(u) || 0),
            }));
          sendJson(res, 200, {
            ok: true,
            maintenanceMode: Boolean(appStore.isMaintenanceMode && appStore.isMaintenanceMode()),
            stats: {
              usersCount: users.length,
              transactionsCount: Array.isArray(appStore.transactions) ? appStore.transactions.length : 0,
              totalLiabilityUsd: Number(fin.totalLiabilityUsd || 0),
              rubPerUsd: RUB_PER_USD,
            },
            channels: {
              paymentsConfigured: Boolean(PAYMENTS_CHANNEL_ID),
              backupConfigured: Boolean(BACKUP_CHANNEL_ID),
              activationsConfigured: Boolean(ACTIVATIONS_CHANNEL_ID),
            },
            backup: getBackupStatus(),
            tgstorex: tgstorexMod.getLastDiagnostic ? tgstorexMod.getLastDiagnostic() : { configured: tgstorexMod.isTgstorexConfigured() },
            services,
            recentUsers,
          });
        } catch (err) {
          logBotError("http.webapp.admin.overview", err);
          sendJson(res, 500, { ok: false, message: "تعذر تحميل بيانات لوحة المالك." });
        }
        return;
      }

      if (req.method === "POST" && requestUrl.pathname === "/webapp/admin/api/action") {
        let payload = {};
        try {
          payload = await readJsonBody(req);
        } catch (_) {
          sendJson(res, 400, { ok: false, message: "بيانات غير صالحة." });
          return;
        }
        const verifiedUserId = requireWebAppUser(req, res, payload);
        if (!verifiedUserId) return;
        const { isAdminUser } = require("./config");
        if (!isAdminUser(verifiedUserId)) {
          sendJson(res, 403, { ok: false, error: "forbidden", message: "هذه العملية مخصصة لمالك البوت فقط." });
          return;
        }

        await withUserLock(`admin:${verifiedUserId}`, async () => {
          try {
            const action = String(payload.action || "").trim();
            if (action === "toggle_maintenance") {
              const current = Boolean(appStore.isMaintenanceMode && appStore.isMaintenanceMode());
              if (typeof appStore.setMaintenanceMode === "function") {
                appStore.setMaintenanceMode(!current);
              } else {
                appStore.config = appStore.config || {};
                appStore.config.maintenanceMode = !current;
                if (typeof appStore.flushAll === "function") appStore.flushAll();
              }
              sendJson(res, 200, {
                ok: true,
                maintenanceMode: !current,
                message: !current ? "تم تفعيل وضع الصيانة بنجاح." : "تم إنهاء الصيانة وتشغيل البوت.",
              });
              return;
            }
            if (action === "toggle_service") {
              const serviceKey = String(payload.serviceKey || "").trim();
              if (!serviceKey || !/^[a-z0-9_]+$/i.test(serviceKey)) {
                sendJson(res, 400, { ok: false, message: "اسم القسم غير صالح." });
                return;
              }
              const cfg = appStore.getServiceSetting(serviceKey);
              const nextEnabled = cfg.enabled === false;
              if (typeof appStore.updateServiceSetting === "function") {
                appStore.updateServiceSetting(serviceKey, { enabled: nextEnabled });
              }
              sendJson(res, 200, {
                ok: true,
                enabled: nextEnabled,
                message: nextEnabled ? "تم تفعيل القسم للعملاء." : "تم إيقاف القسم مؤقتاً.",
              });
              return;
            }
            if (action === "backup_now") {
              const { sendAutomatedBackup } = require("./services/backupService");
              const resBkp = await sendAutomatedBackup(bot, appStore, { reason: "manual", silent: false });
              sendJson(res, resBkp.ok ? 200 : 500, {
                ok: Boolean(resBkp.ok),
                message: resBkp.ok ? "✅ تم إرسال النسخة الاحتياطية إلى تيليجرام بنجاح." : (resBkp.error || "فشل إرسال النسخة."),
              });
              return;
            }
            if (action === "diagnose_tgstorex") {
              const tgstorexMod = require("./services/tgstorexService");
              const diag = await tgstorexMod.diagnoseTgstorex();
              sendJson(res, 200, {
                ok: true,
                diag,
                message: diag.configured
                  ? `تم الفحص: ${diag.countriesCount || 0} رقم، ${diag.servicesCount || 0} خدمة.`
                  : "مفتاح TGSTOREX_API_KEY غير مضبوط بعد.",
              });
              return;
            }
            if (action === "adjust_balance") {
              const targetId = Number(payload.userId || 0);
              const amountUsd = Number(payload.amountUsd || 0);
              const direction = payload.direction === "deduct" ? "deduct" : "add";
              const note = String(payload.note || "").trim().slice(0, 120);
              const target = appStore.findUserById(targetId);
              if (!target || !Number.isFinite(amountUsd) || amountUsd <= 0 || amountUsd > 100000) {
                sendJson(res, 400, { ok: false, message: "تحقق من آيدي المستخدم والمبلغ." });
                return;
              }
              const { RUB_PER_USD } = require("./utils/formatters");
              const amountRub = Number((amountUsd * Math.max(1, RUB_PER_USD)).toFixed(2));
              if (direction === "deduct") {
                if (Number(target.balance || 0) < amountRub) {
                  sendJson(res, 400, { ok: false, message: "رصيد العميل الحالي أقل من مبلغ الخصم." });
                  return;
                }
                appStore.deductBalance(targetId, amountRub);
              } else {
                appStore.addBalance(targetId, amountRub);
                appStore.addDeposit(targetId, amountRub);
              }
              const tx = appStore.addTransaction({
                type: direction === "add" ? "admin_add_balance" : "admin_deduct_balance",
                userId: targetId,
                amount: amountRub,
                amountUsd,
                note,
                adminId: verifiedUserId,
                status: "completed",
              });
              if (typeof appStore.flushAll === "function") appStore.flushAll();
              try {
                const { publishPaymentEvent } = require("./services/channelService");
                await publishPaymentEvent(bot, {
                  kind: "admin_adjust",
                  txId: tx?.id || `adm_${targetId}_${Date.now()}`,
                  direction,
                  userId: targetId,
                  userName: target.firstName || target.username || "",
                  amountUsd,
                  amountRub,
                  note,
                  adminId: verifiedUserId,
                });
              } catch (_) {}
              sendJson(res, 200, {
                ok: true,
                message: direction === "add" ? `تمت إضافة $${amountUsd.toFixed(2)} إلى الحساب ${targetId}.` : `تم خصم $${amountUsd.toFixed(2)} من الحساب ${targetId}.`,
              });
              return;
            }
            if (action === "toggle_ban") {
              const targetId = Number(payload.userId || 0);
              const target = appStore.findUserById(targetId);
              if (!target || isAdminUser(targetId)) {
                sendJson(res, 400, { ok: false, message: "لا يمكن تنفيذ الإجراء على هذا الحساب." });
                return;
              }
              const nextBanned = !Boolean(target.isBanned);
              if (typeof appStore.setUserBanned === "function") {
                appStore.setUserBanned(targetId, nextBanned, "من لوحة تحكم المالك");
              } else {
                target.isBanned = nextBanned;
                if (typeof appStore.flushAll === "function") appStore.flushAll();
              }
              sendJson(res, 200, {
                ok: true,
                isBanned: nextBanned,
                message: nextBanned ? `تم حظر المستخدم ${targetId}.` : `تم فك الحظر عن ${targetId}.`,
              });
              return;
            }
            if (action === "broadcast") {
              const text = String(payload.text || "").trim().slice(0, 3500);
              if (!text) {
                sendJson(res, 400, { ok: false, message: "نص الإذاعة فارغ." });
                return;
              }
              const users = appStore.getUsers ? appStore.getUsers() : (appStore.users || []);
              let sent = 0;
              for (const u of users) {
                if (!u || !u.userId || u.isBanned) continue;
                try {
                  await bot.sendMessage(u.userId, text);
                  sent += 1;
                } catch (_) {}
              }
              sendJson(res, 200, { ok: true, sent, message: `تم إرسال الإذاعة إلى ${sent} مستخدم.` });
              return;
            }
            sendJson(res, 400, { ok: false, message: "إجراء غير معروف." });
          } catch (err) {
            logBotError("http.webapp.admin.action", err);
            sendJson(res, 500, { ok: false, message: "حدث خطأ أثناء تنفيذ الإجراء." });
          }
        });
        return;
      }

      // --- Public API Documentation Telegram Mini App ---
      if (req.method === "GET" && requestUrl.pathname === "/webapp/api-docs") {
        try {
          const fsMod = require("fs");
          const pathMod = require("path");
          const docsPath = pathMod.join(__dirname, "webapp", "api-docs.html");
          const html = fsMod.readFileSync(docsPath, "utf8");
          res.writeHead(200, {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
          });
          res.end(html);
        } catch (err) {
          logBotError("http.webapp.api_docs", err);
          res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("API documentation unavailable.");
        }
        return;
      }

      // --- Public Customer REST API (/api/v1/*) ---
      if (requestUrl.pathname.startsWith("/api/v1/")) {
        const sendApiJson = (statusCode, obj) => {
          res.writeHead(statusCode, {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
          });
          res.end(JSON.stringify(obj));
        };

        try {
          const queryObj = Object.fromEntries(requestUrl.searchParams.entries());
          let bodyPayload = {};
          if (req.method === "POST") {
            try {
              bodyPayload = await readJsonBody(req);
            } catch (_) {
              sendApiJson(400, { ok: false, error: "invalid_json", message: "Request body must be valid JSON." });
              return;
            }
          }

          const auth = authenticateApiRequest(req, appStore, { body: bodyPayload, query: queryObj });
          if (!auth.ok) {
            sendApiJson(auth.status || 401, { ok: false, error: auth.error, message: auth.message });
            return;
          }

          const apiUser = appStore.findUserById(auth.user.userId) || auth.user;
          if (!checkRateLimit(`api:${apiUser.userId}`, 20, 10000)) {
            sendApiJson(429, { ok: false, error: "rate_limited", message: "Too many requests. Please slow down." });
            return;
          }

          const smmCfg = appStore.getServiceSetting ? appStore.getServiceSetting("social_boost") : null;
          const rubRateApi = Math.max(1, Number(smmCfg?.exchangeRateRubPerUsd || process.env.SMM_RUB_PER_USD || process.env.RUB_PER_USD || 85));
          const stats = getUserApiStats(apiUser, appStore);
          const discountFactor = 1 - stats.discountPercent / 100;

          const findOwnApiOrder = (rawOrderId) => {
            const needle = String(rawOrderId || "").trim();
            if (!needle) return null;
            const cleanNeedle = needle.replace(/^#/, "").toUpperCase();
            const list = Array.isArray(appStore.transactions) ? appStore.transactions : [];
            return list.find((tx) => {
              if (!tx || Number(tx.userId) !== Number(apiUser.userId)) return false;
              if (tx.type !== "social_boost_order") return false;
              const rawId = String(tx.id || "").trim();
              const dispId = formatBoostOrderDisplayId(rawId);
              return (
                rawId === needle ||
                rawId.toUpperCase() === cleanNeedle ||
                dispId.toUpperCase() === needle.toUpperCase() ||
                dispId.replace(/^#/, "").toUpperCase() === cleanNeedle
              );
            }) || null;
          };

          // 1) GET/POST /api/v1/balance
          if ((req.method === "GET" || req.method === "POST") && requestUrl.pathname === "/api/v1/balance") {
            sendApiJson(200, {
              ok: true,
              balance_rub: Number(stats.balance.toFixed(2)),
              balance_usd: Number((stats.balance / rubRateApi).toFixed(2)),
              discount_percent: stats.discountPercent,
              daily_limit_rub: stats.dailyLimitRub,
              today_spent_rub: stats.todaySpent,
              today_orders: stats.todayOrders,
              total_orders: stats.totalOrders,
              paused: stats.paused,
              ip_restricted: stats.allowedIps.length > 0,
            });
            return;
          }

          // 2) GET/POST /api/v1/services
          if ((req.method === "GET" || req.method === "POST") && requestUrl.pathname === "/api/v1/services") {
            const srvInput = String(queryObj.server || bodyPayload.server || bodyPayload.server_key || "").trim().toLowerCase();
            const serverFilter = srvInput ? normalizeSmmServerKey(srvInput) : null;
            const platformFilter = String(queryObj.platform || bodyPayload.platform || "").trim().toLowerCase();
            const categoryFilter = String(queryObj.category || bodyPayload.category || "").trim().toLowerCase();
            const searchQuery = String(queryObj.q || bodyPayload.q || "").trim().toLowerCase();

            const rawCatalog = Array.isArray(getEffectiveSmmCatalog(appStore)) ? getEffectiveSmmCatalog(appStore) : [];
            const filtered = rawCatalog
              .filter((svc) => {
                if (!svc) return false;
                const sKey = normalizeSmmServerKey(svc.serverKey) || "s2";
                if (serverFilter && sKey !== serverFilter) return false;
                if (platformFilter && String(svc.platformKey || "").toLowerCase() !== platformFilter) return false;
                if (categoryFilter && String(svc.categoryKey || "").toLowerCase() !== categoryFilter) return false;
                if (searchQuery) {
                  const hay = `${svc.serviceId || ""} ${svc.publicNameAr || svc.nameAr || svc.name || ""} ${svc.platformLabelAr || ""} ${svc.categoryLabelAr || ""}`.toLowerCase();
                  if (!hay.includes(searchQuery)) return false;
                }
                return true;
              })
              .slice(0, 500)
              .map((svc) => {
                const sKey = normalizeSmmServerKey(svc.serverKey) || "s2";
                const basePer1k = Number(svc.pricePer1000Rub || (Number(svc.pricePerUnitRub || 0) * 1000));
                const pricePer1k = Math.max(0.01, Number((basePer1k * discountFactor).toFixed(2)));
                const etaObj = formatEstimatedTime(svc.estimatedTime || svc.averageTime || "", "ar");
                return {
                  service_id: String(svc.serviceId),
                  server_key: sKey,
                  server_label: getSmmServerLabel(sKey, "ar"),
                  platform: String(svc.platformKey || ""),
                  platform_label: sanitizePublicSmmText(svc.platformLabelAr || "خدمات التواصل", "خدمات التواصل"),
                  category: String(svc.categoryKey || ""),
                  category_label: sanitizePublicSmmText(svc.categoryLabelAr || "", ""),
                  name: sanitizePublicSmmText(svc.publicNameAr || svc.nameAr || svc.name, "خدمة رشق"),
                  price_per_1000_rub: pricePer1k,
                  price_per_1000_usd: Number((pricePer1k / rubRateApi).toFixed(4)),
                  min: Number(svc.min || 1),
                  max: Number(svc.max || 100000),
                  refill: Boolean(svc.refill),
                  estimated_time: etaObj.text,
                };
              });

            sendApiJson(200, { ok: true, count: filtered.length, discount_percent: stats.discountPercent, services: filtered });
            return;
          }

          // 3) POST /api/v1/order
          if (req.method === "POST" && requestUrl.pathname === "/api/v1/order") {
            await withUserLock(apiUser.userId, async () => {
              if (isBlockedByMaintenance(apiUser.userId, appStore)) {
                sendApiJson(503, { ok: false, error: "maintenance", message: "Service is temporarily under maintenance." });
                return;
              }
              const freshUser = appStore.findUserById(apiUser.userId);
              if (!freshUser || freshUser.isBanned) {
                sendApiJson(403, { ok: false, error: "account_banned", message: "This account has been suspended." });
                return;
              }
              if (freshUser.apiPaused) {
                sendApiJson(403, { ok: false, error: "api_paused", message: "Your API key is currently paused." });
                return;
              }

              const serviceId = String(bodyPayload.service_id || bodyPayload.service || "").trim();
              const link = String(bodyPayload.link || "").trim();
              const quantity = Math.floor(Number(bodyPayload.quantity || 0));
              const requestedSrv = normalizeSmmServerKey(bodyPayload.server_key || bodyPayload.server) || null;
              const cached = getCachedSmmServiceById(serviceId, appStore);

              if (!cached || !link || link.length > 500 || !Number.isFinite(quantity) || quantity <= 0) {
                sendApiJson(400, { ok: false, error: "invalid_payload", message: "Valid service_id, link, and quantity are required." });
                return;
              }

              const min = Number(cached.min || 1);
              const max = Number(cached.max || 100000);
              if (quantity < min || quantity > max) {
                sendApiJson(400, { ok: false, error: "invalid_quantity", min, max, message: `Quantity must be between ${min} and ${max}.` });
                return;
              }

              const freshStats = getUserApiStats(freshUser, appStore);
              const freshDiscount = 1 - freshStats.discountPercent / 100;
              const basePer1kRub = Number(cached.pricePer1000Rub || (Number(cached.pricePerUnitRub || 0) * 1000));
              const discountedPer1kRub = Math.max(0.01, basePer1kRub * freshDiscount);
              const total = Math.max(0.01, Number(((discountedPer1kRub / 1000) * quantity).toFixed(2)));

              if (freshStats.dailyLimitRub > 0 && freshStats.todaySpent + total > freshStats.dailyLimitRub) {
                sendApiJson(403, {
                  ok: false,
                  error: "daily_limit_exceeded",
                  daily_limit_rub: freshStats.dailyLimitRub,
                  today_spent_rub: freshStats.todaySpent,
                  order_cost_rub: total,
                  message: "This order exceeds your daily API spending limit.",
                });
                return;
              }

              if (Number(freshUser.balance || 0) < total) {
                sendApiJson(400, {
                  ok: false,
                  error: "insufficient_balance",
                  need_rub: total,
                  balance_rub: Number(freshUser.balance || 0),
                  message: "Insufficient balance to place this order.",
                });
                return;
              }

              const serverKey = requestedSrv || normalizeSmmServerKey(cached.serverKey) || "s2";
              const order = await createSmmOrder({ serviceId, link, quantity, appStore, serverKey });
              if (!order?.success) {
                sendApiJson(502, {
                  ok: false,
                  error: "order_unavailable",
                  message: "Order could not be processed right now. Please try again later.",
                });
                return;
              }

              appStore.deductBalance(freshUser.userId, total);
              appStore.incrementTransactions(freshUser.userId);
              if (typeof appStore.recordUserApiOrder === "function") {
                appStore.recordUserApiOrder(freshUser.userId, total);
              }

              const smmMargin = Math.max(0, Number(smmCfg?.profitMarginPercent ?? 30));
              const costUsdPer1k = Number(cached.costUsdPer1000 || 0);
              const supplierCostUsd = costUsdPer1k > 0
                ? Number(((costUsdPer1k / 1000) * quantity).toFixed(4))
                : Number((total / (1 + smmMargin / 100) / rubRateApi).toFixed(4));
              const profitRub = costUsdPer1k > 0
                ? Math.max(0, Number((total - supplierCostUsd * rubRateApi).toFixed(2)))
                : (smmMargin > 0 ? Math.max(0, Number((total - total / (1 + smmMargin / 100)).toFixed(2))) : 0);

              const finalServerKey = normalizeSmmServerKey(order.serverKey || serverKey) || "s2";
              const finalServerLabelAr = getSmmServerLabel(finalServerKey, "ar");
              const safeServiceName = sanitizePublicSmmText(cached.publicNameAr || cached.nameAr || cached.name, "خدمة رشق");
              const liveEtaAr = await fetchLiveEstimatedTimeForService(
                { ...cached, serverKey: finalServerKey },
                appStore,
                "ar"
              );
              const estimatedTime = liveEtaAr.text;
              const amountUsd = Math.max(0.01, Number((total / rubRateApi).toFixed(2)));
              const nowDate = new Date();

              appStore.addProfit(profitRub);
              const tx = appStore.addTransaction({
                type: "social_boost_order",
                source: "api",
                userId: freshUser.userId,
                serviceKey: "social_boost",
                serverKey: finalServerKey,
                serverLabel: finalServerLabelAr,
                providerKey: order.providerId || (order.manual ? "manual" : "smm"),
                providerName: order.providerName || cached.providerName || "",
                platformKey: cached.platformKey || "",
                categoryKey: cached.categoryKey || "",
                serviceId: String(cached.serviceId),
                serviceName: safeServiceName,
                link,
                quantity,
                amount: total,
                amountUsd,
                profitRub,
                supplierCostUsd,
                estimatedTime,
                estimatedTimeFromProvider: liveEtaAr.fromProvider,
                providerOrderId: String(order.orderId || ""),
                status: order.manual ? "pending" : "completed",
              });

              const internalOrderId = String(tx?.id || order.orderId || "");
              const displayOrderId = formatBoostOrderDisplayId(internalOrderId);
              const afterUser = appStore.findUserById(freshUser.userId);

              publishSocialBoostOrderSuccess(bot, {
                orderId: internalOrderId,
                serverKey: finalServerKey,
                serverLabel: finalServerLabelAr,
                platformLabel: cached.platformLabelAr || "خدمات التواصل",
                categoryKey: cached.categoryKey || "",
                categoryLabel: cached.categoryLabelAr || "",
                serviceName: safeServiceName,
                quantity,
                amountRub: total,
                amountUsd,
                amountLabel: `${total.toFixed(2)} ₽`,
                estimatedTime,
                estimatedTimeFromProvider: liveEtaAr.fromProvider,
                userId: freshUser.userId,
                link,
                createdAt: tx?.createdAt || nowDate,
                manual: Boolean(order.manual),
              }).catch(() => {});

              sendApiJson(200, {
                ok: true,
                order_id: displayOrderId,
                server_key: finalServerKey,
                server_label: finalServerLabelAr,
                service_id: String(cached.serviceId),
                service_name: safeServiceName,
                link,
                quantity,
                charged_rub: total,
                charged_usd: amountUsd,
                remaining_balance_rub: Number(Number(afterUser?.balance || 0).toFixed(2)),
                estimated_time: estimatedTime,
                status: order.manual ? "pending" : "completed",
              });
            });
            return;
          }

          // 4) GET/POST /api/v1/status
          if ((req.method === "GET" || req.method === "POST") && requestUrl.pathname === "/api/v1/status") {
            const rawOrderId = String(queryObj.order_id || queryObj.order || bodyPayload.order_id || bodyPayload.order || "").trim();
            const tx = findOwnApiOrder(rawOrderId);
            if (!tx) {
              sendApiJson(404, { ok: false, error: "order_not_found", message: "Order not found for this account." });
              return;
            }
            let liveStatus = tx.status || "pending";
            let startCount = null;
            let remains = null;
            if (tx.providerOrderId && !String(tx.providerOrderId).startsWith("MAN-")) {
              const check = await checkSmmOrderStatus(tx.providerOrderId, { providerId: tx.providerKey || null, appStore });
              if (check?.ok) {
                liveStatus = sanitizePublicSmmText(check.status, liveStatus);
                startCount = check.startCount;
                remains = check.remains;
              }
            }
            sendApiJson(200, {
              ok: true,
              order_id: formatBoostOrderDisplayId(tx.id),
              server_key: normalizeSmmServerKey(tx.serverKey) || "s2",
              server_label: getSmmServerLabel(tx.serverKey || "s2", "ar"),
              service_name: sanitizePublicSmmText(tx.serviceName, "خدمة رشق"),
              quantity: Number(tx.quantity || 0),
              charged_rub: Number(tx.amount || 0),
              status: liveStatus,
              start_count: startCount,
              remains,
              created_at: tx.createdAt || null,
            });
            return;
          }

          // 5) POST /api/v1/refill
          if (req.method === "POST" && requestUrl.pathname === "/api/v1/refill") {
            const rawOrderId = String(bodyPayload.order_id || bodyPayload.order || "").trim();
            const tx = findOwnApiOrder(rawOrderId);
            if (!tx) {
              sendApiJson(404, { ok: false, error: "order_not_found", message: "Order not found for this account." });
              return;
            }
            if (!tx.providerOrderId || String(tx.providerOrderId).startsWith("MAN-")) {
              sendApiJson(400, { ok: false, error: "refill_unavailable", message: "Refill is not available for this order." });
              return;
            }
            const refill = await requestSmmOrderRefill(tx.providerOrderId, { providerId: tx.providerKey || null, appStore });
            if (!refill?.ok) {
              sendApiJson(400, { ok: false, error: "refill_unavailable", message: "Refill could not be requested for this order." });
              return;
            }
            sendApiJson(200, {
              ok: true,
              order_id: formatBoostOrderDisplayId(tx.id),
              refill_id: String(refill.refillId || "requested"),
              status: "refill_requested",
            });
            return;
          }

          // 6) GET/POST /api/v1/orders
          if ((req.method === "GET" || req.method === "POST") && requestUrl.pathname === "/api/v1/orders") {
            const limitRaw = Math.floor(Number(queryObj.limit || bodyPayload.limit || 20));
            const limit = Math.max(1, Math.min(50, Number.isFinite(limitRaw) ? limitRaw : 20));
            const list = (Array.isArray(appStore.transactions) ? appStore.transactions : [])
              .filter((tx) => tx && Number(tx.userId) === Number(apiUser.userId) && tx.type === "social_boost_order")
              .slice(-limit)
              .reverse()
              .map((tx) => ({
                order_id: formatBoostOrderDisplayId(tx.id),
                source: tx.source === "api" ? "api" : "bot",
                server_key: normalizeSmmServerKey(tx.serverKey) || "s2",
                server_label: getSmmServerLabel(tx.serverKey || "s2", "ar"),
                service_name: sanitizePublicSmmText(tx.serviceName, "خدمة رشق"),
                quantity: Number(tx.quantity || 0),
                charged_rub: Number(tx.amount || 0),
                estimated_time: tx.estimatedTime || "غير محدد حالياً",
                status: String(tx.status || "pending"),
                created_at: tx.createdAt || null,
              }));
            sendApiJson(200, { ok: true, count: list.length, orders: list });
            return;
          }

          sendApiJson(404, { ok: false, error: "endpoint_not_found", message: "Unknown API endpoint." });
        } catch (error) {
          logBotError("http.api_v1", error, { path: requestUrl.pathname });
          sendApiJson(500, { ok: false, error: "internal_error", message: "Internal server error." });
        }
        return;
      }

      if (
        (req.method === "POST" || req.method === "GET") &&
        (requestUrl.pathname === "/webhook/sms" ||
          requestUrl.pathname === "/webhook/jeeb" ||
          requestUrl.pathname === "/webhook/kuraimi")
      ) {
        const esc = (v) => String(v || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
        const handleSmsPayload = async (parsed, rawBodyForLog = "") => {
          const headerMethod = String(req.headers?.["x-webhook-method"] || req.query?.method || "").trim();
          if (headerMethod && !parsed.method) {
            parsed.method = headerMethod;
          }
          if (requestUrl.pathname === "/webhook/jeeb" && !parsed.method) {
            parsed.method = "jeeb";
          } else if (requestUrl.pathname === "/webhook/kuraimi" && !parsed.method) {
            parsed.method = "kuraimi_pos";
          }
          const rawPreview = String(parsed.text || parsed.notification || parsed.sms || parsed.message || rawBodyForLog || "").slice(0, 180);
          const effectiveConfiguredToken = String(
            process.env.SMS_WEBHOOK_TOKEN ||
              (typeof appStore.getEffectiveSmsWebhookToken === "function" ? appStore.getEffectiveSmsWebhookToken() : "") ||
              ""
          ).trim();

          if (!isSmsWebhookAuthorized(req, parsed, appStore)) {
            const hasTokenConfigured = Boolean(effectiveConfiguredToken);
            const errCode = hasTokenConfigured ? "unauthorized" : "sms_webhook_token_not_configured";
            const status = hasTokenConfigured ? 401 : 503;
            if (typeof appStore.recordWebhookAttempt === "function") {
              appStore.recordWebhookAttempt({ path: requestUrl.pathname, status, outcome: errCode, preview: rawPreview });
            }
            notifyWebhookOwner(
              hasTokenConfigured
                ? [
                    "⚠️ <b>محاولة اتصال فاشلة من تطبيق قارئ الإشعارات (401 رمز أمان خاطئ)</b>",
                    "تأكد أن Header <code>X-Webhook-Token</code> أو معامل الرابط <code>?token=...</code> يطابق رمز الأمان في لوحة جيب.",
                  ].join("\n")
                : [
                    "🔴 <b>وصل إشعار من قارئ الرسائل لكن مفتاح الأمان غير مضبوط!</b>",
                    "افتح <b>إدارة جيب</b> واضغط <b>«🔑 توليد رمز الأمان»</b> أو أضف <code>SMS_WEBHOOK_TOKEN</code> في Render.",
                  ].join("\n")
            );
            res.writeHead(status, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: false, error: errCode }));
            return;
          }

          const result = await processSmsWebhook(bot, appStore, parsed);
          if (typeof appStore.recordWebhookAttempt === "function") {
            appStore.recordWebhookAttempt({
              path: requestUrl.pathname,
              status: 200,
              outcome: result.matched ? "matched_paid" : (result.storedUnclaimed ? "stored_unclaimed" : (result.reason || "ok")),
              detail: `amt=${result.amountLocal || 0} phone=${result.senderPhone || result.txId || ""}`,
              preview: rawPreview,
            });
          }

          if (result.storedUnclaimed && !result.matched && ADMIN_ID) {
            const methodAr = result.method === "kuraimi_pos" ? "نقطة مشتريات كريمي" : result.method === "binance" ? "باينانس باي" : "محفظة جيب";
            safeTelegramCall("http.webhook.unclaimedNotice", () =>
              bot.sendMessage(
                ADMIN_ID,
                [
                  `📥 <b>وصل إشعار ${esc(methodAr)} (جاهز للتحقق الفوري)</b>`,
                  `💵 <b>المبلغ المستخرج:</b> <code>${esc(result.amountLocal)} ${esc(result.currency || "YER")}</code>`,
                  `📱 <b>رقم المرسل / المرجع:</b> ${result.senderPhone || result.txId ? `<code>${esc(result.senderPhone || result.txId)}</code>` : "⚠️ <i>لم يُعثر على رقم المرسل في نص الإشعار!</i>"}`,
                  "",
                  result.senderPhone || result.txId
                    ? "✅ فور ضغط العميل «تحقق من الدفع» في التطبيق المصغر سيتم شحن حسابه فوراً."
                    : "⚠️ تأكد أن تطبيق القارئ يرسل كامل نص الإشعار بما فيه رقم المرسل أو الرقم البديل.",
                ].join("\n"),
                { parse_mode: "HTML", disable_notification: true }
              )
            ).catch(() => {});
          } else if (result.ignored && !result.duplicate) {
            notifyWebhookOwner(
              [
                "⚠️ <b>وصل إشعار للبوت لكن لم يُقرأ كدفع معتمد:</b>",
                `• <b>السبب:</b> <code>${esc(result.reason || "ignored")}</code>`,
                `• <b>النص الوارد:</b> <code>${esc(rawPreview || "(فارغ)")}</code>`,
              ].join("\n")
            );
          }

          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true, ...result }));
        };

        if (req.method === "GET") {
          const q = req.query || {};
          const hasSmsPayload = Boolean(q.text || q.sms || q.notification || q.message || q.body || q.amount);
          if (!hasSmsPayload) {
            const hasTokenConfigured = Boolean(
              String(
                process.env.SMS_WEBHOOK_TOKEN ||
                  (typeof appStore.getEffectiveSmsWebhookToken === "function" ? appStore.getEffectiveSmsWebhookToken() : "") ||
                  ""
              ).trim()
            );
            res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({
              ok: true,
              endpoint: requestUrl.pathname,
              methodHint: "Send HTTP POST (JSON / form-urlencoded / plain text) with X-Webhook-Token header or ?token=...",
              tokenConfigured: hasTokenConfigured,
            }));
            return;
          }
          try {
            await handleSmsPayload({ ...q }, JSON.stringify(q));
          } catch (error) {
            logBotError("http.sms_webhook_get", error, { path: requestUrl.pathname });
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: false, error: "invalid sms query payload" }));
          }
          return;
        }

        let body = "";
        let aborted = false;
        req.on("data", (chunk) => {
          body += chunk;
          if (body.length > 512 * 1024) {
            aborted = true;
            req.destroy();
          }
        });

        req.on("end", async () => {
          if (aborted) return;
          try {
            const trimmed = String(body || "").trim();
            const ct = String(req.headers?.["content-type"] || "").toLowerCase();
            const parsed = parseResilientWebhookBody(trimmed, ct);
            await handleSmsPayload(parsed, trimmed);
          } catch (error) {
            logBotError("http.sms_webhook", error, { path: requestUrl.pathname });
            if (typeof appStore.recordWebhookAttempt === "function") {
              appStore.recordWebhookAttempt({
                path: requestUrl.pathname,
                status: 400,
                outcome: "parse_error",
                detail: String(error?.message || ""),
                preview: String(body || "").slice(0, 180),
              });
            }
            notifyWebhookOwner(`⚠️ <b>خطأ في استقبال Webhook من قارئ الإشعارات:</b>\n<code>${esc(error?.message || "invalid payload")}</code>`);
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: false, error: "invalid sms payload" }));
          }
        });
        return;
      }

      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("OK");
    } catch (error) {
      logBotError("http.server", error);
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false }));
    }
  }).listen(renderPort, "0.0.0.0", () => {
    console.log(`[web] health endpoint listening on :${renderPort}`);
    // Self-ping keep-alive loop to keep container active 24/7
    setInterval(() => {
      http.get(`http://127.0.0.1:${renderPort}/`, () => {}).on("error", () => {});
    }, 2 * 60 * 1000);
  });
}

function buildVerifyUrl(serviceCode, number) {
  const normalizedNumber = String(number || "").replace(/[^\d+]/g, "");
  if (serviceCode === "tg") {
    return `https://t.me/+${normalizedNumber.replace(/^\+/, "")}`;
  }
  return `https://wa.me/${normalizedNumber.replace(/^\+/, "")}`;
}

function formatActivationDateTime(value) {
  const date = new Date(value);
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const yyyy = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  return `${dd}-${mm}-${yyyy} | ${hh}:${min}`;
}

function getExpiryDateTime(value, minutes = 20) {
  const date = new Date(value);
  date.setMinutes(date.getMinutes() + minutes);
  return formatActivationDateTime(date);
}

function buildAppDisplayName(lang, serviceCode) {
  const appMap = {
    wa: lang === "ar" ? "واتساب" : "WhatsApp",
    tg: lang === "ar" ? "تيليجرام" : "Telegram",
  };
  return appMap[serviceCode] || serviceCode;
}

function buildProviderDisplayName(providerKey) {
  return getSmsProvider(providerKey).name || providerKey;
}

function buildOrderReceipt(lang, { activationId, number, countryLabel, appDisplayName, providerName, finalPriceRub, createdAt, codeLabel }) {
  const lines = [
    `â‍– ${t(lang, "virtualNumbers_receipt_activation")} : ${activationId} ًں›ژ`,
    `â‍– ${t(lang, "virtualNumbers_receipt_country")} : ${countryLabel} â€¢`,
    `â‍– ${t(lang, "virtualNumbers_receipt_number")} : <code>+${number}</code> âکژï¸ڈâ€¢`,
    `â‍– ${t(lang, "virtualNumbers_receipt_code")} : ${codeLabel}`,
    `â‍– ${t(lang, "virtualNumbers_receipt_status")} : ${t(lang, "virtualNumbers_receipt_code_pending")} ًں”ژ â€¢`,
    `â‍– ${t(lang, "virtualNumbers_receipt_app")} : ${appDisplayName}`,
    `â‍– ${t(lang, "virtualNumbers_receipt_provider")} : ${providerName} ًں§­ â€¢`,
    `â‍– ${t(lang, "virtualNumbers_receipt_price")} : â‚½ ${finalPriceRub} ًںڈ· â€¢`,
    "",
    `â‍– ${t(lang, "virtualNumbers_receipt_created")} : ${formatActivationDateTime(createdAt)}   ًں“­â€¢`,
    `â‍– ${t(lang, "virtualNumbers_receipt_expires")} : ${getExpiryDateTime(createdAt)}  ًں“«â€¢`,
  ];
  return lines.join("\n");
}

function buildSmsReceivedText(lang, { number, code, password = t(lang, "virtualNumbers_sms_received_password") }) {
  return [`âœ… ${t(lang, "virtualNumbers_sms_received_number")} : <code>+${number}</code>`,
    `ًں’¬ ${t(lang, "virtualNumbers_sms_received_code")} : <code>${code}</code>`,
    `ًں”گ ${t(lang, "virtualNumbers_sms_received_password")} : <code>${password}</code>`,
    "",
    t(lang, "virtualNumbers_copy_prompt"),
  ].join("\n");
}

// cache is managed by grizzlyCacheService and SMM cache service
fetchAndCachePrices();
fetchAndCacheSmmServices(false, appStore);
setInterval(fetchAndCachePrices, 24 * 60 * 60 * 1000);
setInterval(() => fetchAndCacheSmmServices(false, appStore), 24 * 60 * 60 * 1000);

bot.onText(/\/start(?:\s+(.+))?/, async (msg) => {
  try {
    await handleStart(bot, msg, appStore);
  } catch (error) {
    logBotError("bot.onText.start", error, { userId: msg.from?.id });
  }
});

bot.onText(/\/menu/, async (msg) => {
  try {
    await handleMenuCommand(bot, msg, appStore);
  } catch (error) {
    logBotError("bot.onText.menu", error, { userId: msg.from?.id });
  }
});

bot.onText(/\/account/, async (msg) => {
  try {
    await handleAccountCommand(bot, msg, appStore);
  } catch (error) {
    logBotError("bot.onText.account", error, { userId: msg.from?.id });
  }
});

bot.onText(/\/addfunds/, async (msg) => {
  try {
    await handleAddFundsCommand(bot, msg, appStore);
  } catch (error) {
    logBotError("bot.onText.addfunds", error, { userId: msg.from?.id });
  }
});

bot.onText(/\/support/, async (msg) => {
  try {
    await handleSupportCommand(bot, msg, appStore);
  } catch (error) {
    logBotError("bot.onText.support", error, { userId: msg.from?.id });
  }
});

bot.onText(/\/settings/, async (msg) => {
  try {
    await handleSettingsCommand(bot, msg, appStore);
  } catch (error) {
    logBotError("bot.onText.settings", error, { userId: msg.from?.id });
  }
});

bot.on("callback_query", (query) => {
  const uid = Number(query.from?.id || 0);
  if (!isAdminUser(uid) && !checkRateLimit(uid, 25, 10000)) {
    safeTelegramCall("callback_query.flood", () => bot.answerCallbackQuery(query.id)).catch(() => {});
    return;
  }
  withUserLock(uid, () => processCallbackQuery(query)).catch((error) => logBotError("bot.callback.lock", error, { userId: uid }));
});

async function processCallbackQuery(query) {
  try {
    if (isBlockedByMaintenance(query.from?.id, appStore)) {
      await safeTelegramCall("callback_query.maintenance", () =>
        bot.answerCallbackQuery(query.id, {
          text: appStore.getMaintenanceMessage(),
          show_alert: true,
        })
      );
      return;
    }

    const rawData = String(query.data || "");
    if (rawData.startsWith("setlang_")) {
      await handleLanguageSelection(bot, query, appStore);
      return;
    }

    const user = appStore.getOrCreateUser(query.from);
    query.__cachedUser = user;

    if (
      rawData === "service:virtual_numbers" ||
      rawData.startsWith("vnm:") ||
      rawData.startsWith("service_menu:virtual_numbers:")
    ) {
      const virtualNumbersHandled = await handleVirtualNumbersCallback(bot, query, appStore);
      if (virtualNumbersHandled) {
        return;
      }
    }

    const chatId = query.message?.chat?.id;
    const messageId = query.message?.message_id;
    const lang = getUserLang(user);

    // Part A: display from daily cache for virtual numbers app item
    if (query.data && query.data.startsWith("menu_virtual_numbers_wa")) {
      const parts = query.data.split(":");
      const page = Math.max(0, Number(parts[1] ?? 0));

      const availableCountries = getCachedCountries("wa").filter((country) => Boolean(grizzlyCountries[country.countryId]));
      if (!Array.isArray(availableCountries) || availableCountries.length === 0) {
        await safeTelegramCall("callback_query.virtual_numbers.empty", () =>
          bot.answerCallbackQuery(query.id, { text: t(lang, "virtualNumbers_loading_prices"), show_alert: true })
        );
        return;
      }

      const pageSize = 36;
      const totalPages = Math.max(1, Math.ceil(availableCountries.length / pageSize));
      const currentPage = Math.min(page, totalPages - 1);
      const pageItems = availableCountries.slice(currentPage * pageSize, currentPage * pageSize + pageSize);

      const keyboard = [];
      let currentRow = [];

      pageItems.forEach((country, index) => {
        const finalPriceRub = Number(country.priceRub ?? 0);

        const countryData = grizzlyCountries[country.countryId];
        const countryName = lang === "ar" ? countryData.name_ar : t(lang, `grizzly_country_${country.countryId}`) || countryData.name_ar;
        const buttonText = `â‚½${finalPriceRub} : ${countryData.flag} ${countryName} ًںڑ€`;
        const callbackData = `buy_num_wa_${country.countryId}_${finalPriceRub}`;

        currentRow.push({ text: buttonText, callback_data: callbackData });

        if (currentRow.length === 2 || index === pageItems.length - 1) {
          keyboard.push(currentRow);
          currentRow = [];
        }
      });

      const paginationRow = [];
      if (currentPage > 0) {
        paginationRow.push({ text: t(lang, "common_previous"), callback_data: `menu_virtual_numbers_wa:${currentPage - 1}` });
      }
      if (currentPage < totalPages - 1) {
        paginationRow.push({ text: t(lang, "common_next"), callback_data: `menu_virtual_numbers_wa:${currentPage + 1}` });
      }
      if (paginationRow.length) keyboard.push(paginationRow);

      keyboard.push([{ text: t(lang, "common_back"), callback_data: "service:virtual_numbers" }]);

      await safeTelegramCall("callback_query.virtual_numbers.menu", () =>
        bot.editMessageText(
          `${t(lang, "virtualNumbers_choose_country_title")} (${t(lang, "virtualNumbers_page_counter").replace("{current}", String(currentPage + 1)).replace("{total}", String(totalPages))})`,
          {
            chat_id: chatId,
            message_id: messageId,
            reply_markup: { inline_keyboard: keyboard },
          }
        )
      );

      return;
    }

    // Part B: purchase action
    if (query.data && query.data.startsWith("buy_num_")) {
      const user = appStore.getOrCreateUser(query.from);
      const parts = query.data.split("_");
      const providerKey = parts.length >= 6 ? parts[2] : "server2";
      const serviceCode = parts.length >= 6 ? parts[3] : parts[2];
      const countryId = parts.length >= 6 ? parts[4] : parts[3];
      const priceRaw = parts.length >= 6 ? parts[5] : parts[4];
      const price = Number(priceRaw);

      await safeTelegramCall("callback_query.buy_num.toast", () =>
        bot.answerCallbackQuery(query.id, { text: t(lang, "virtualNumbers_buy_trying"), show_alert: false })
      );

      if (!Number.isFinite(price) || price <= 0) {
        await safeTelegramCall("callback_query.buy_num.invalid", () =>
          bot.sendMessage(chatId, t(lang, "virtualNumbers_invalid_price"))
        );
        return;
      }

      if (!(await verifyNumberPrice(serviceCode, countryId, providerKey, price))) {
        await safeTelegramCall("callback_query.buy_num.stale_price", () =>
          bot.sendMessage(chatId, t(lang, "virtualNumbers_invalid_price"))
        );
        return;
      }

      const currentUser = appStore.findUserById(user.userId);
      if (!currentUser || currentUser.balance < price) {
        await safeTelegramCall("callback_query.buy_num.insufficient", () =>
          bot.sendMessage(chatId, t(lang, "virtualNumbers_insufficient_balance"))
        );
        return;
      }

      const result = await requestNumber(serviceCode, countryId, providerKey);
      if (!result || /^(BAD_|ERROR)/i.test(result)) {
        await safeTelegramCall("callback_query.buy_num.failed", () =>
          bot.sendMessage(chatId, t(lang, "virtualNumbers_failed"))
        );
        return;
      }

      if (result === "NO_NUMBERS" || result === "NO_BALANCE") {
        await safeTelegramCall("callback_query.buy_num.known_failure", () =>
          bot.sendMessage(chatId, t(lang, "virtualNumbers_no_numbers_available"))
        );
        return;
      }

      if (!String(result).includes("ACCESS_NUMBER")) {
        await safeTelegramCall("callback_query.buy_num.unknown", () =>
          bot.sendMessage(chatId, t(lang, "virtualNumbers_api_error"))
        );
        return;
      }

      const [, activationId, number] = String(result).split(":");
      appStore.deductBalance(currentUser.userId, price);
      const countryMeta = grizzlyCountries[countryId] || { name_ar: "دولة أخرى", flag: "🌍" };
      const countryLabel = countryId === "random"
        ? t(lang, "virtualNumbers_country_random")
        : `${lang === "ar" ? countryMeta.name_ar : t(lang, `grizzly_country_${countryId}`) || countryMeta.name_ar} ${countryMeta.flag}`;
      const purchaseTx = appStore.addTransaction({
        type: "virtual_number_purchase",
        userId: currentUser.userId,
        amount: price,
        providerKey,
        serviceCode,
        countryId,
        activationId,
        number,
        countryLabel,
      });

      const serviceName = buildAppDisplayName(lang, serviceCode);
      const verifyUrl = buildVerifyUrl(serviceCode, number);
      const purchaseText = buildOrderReceipt(lang, {
        activationId,
        number,
        countryLabel: purchaseTx.countryLabel || `${countryMeta.name_ar} ${countryMeta.flag}`,
        appDisplayName: serviceName,
        providerName: buildProviderDisplayName(providerKey),
        finalPriceRub: price,
        createdAt: purchaseTx.createdAt,
        codeLabel: t(lang, "virtualNumbers_receipt_code_pending"),
      });

      await safeTelegramCall("callback_query.buy_num.success", () =>
        bot.editMessageText(purchaseText, {
          chat_id: chatId,
          message_id: messageId,
          parse_mode: "HTML",
          reply_markup: {
            inline_keyboard: [
              [{ text: t(lang, "virtualNumbers_change_number"), callback_data: `change_num_${providerKey}_${activationId}_${price}_${serviceCode}_${countryId}` }],
              [{ text: t(lang, "virtualNumbers_request_code"), callback_data: `checksms_${providerKey}_${activationId}` }],
              [{ text: t(lang, "virtualNumbers_verify_number"), url: verifyUrl }],
              [{ text: t(lang, "virtualNumbers_cancel_order"), callback_data: `cancelnum_${providerKey}_${activationId}_${price}` }],
            ],
          },
        })
      );

      return;
    }

    if (query.data && query.data.startsWith("change_num_")) {
      const user = appStore.getOrCreateUser(query.from);
      const [, , providerKey, activationId, , serviceCode, countryId] = query.data.split("_");
      const eligible = peekRefundable(appStore, activationId, user.userId);
      const refund = eligible && providerCancelAccepted(await cancelNumber(activationId, providerKey))
        ? claimRefund(appStore, activationId, user.userId)
        : null;
      if (!refund) {
        await safeTelegramCall("callback_query.change_num.denied", () => bot.sendMessage(chatId, REFUND_DENIED_AR));
        return;
      }
      const price = refund.amount;
      {
        appStore.addBalance(user.userId, price);
        appStore.addTransaction({
          type: "virtual_number_refund",
          userId: user.userId,
          amount: price,
          providerKey,
          activationId,
        });
      }

      const currentUser = appStore.findUserById(user.userId);
      if (!currentUser || currentUser.balance < price) {
        await safeTelegramCall("callback_query.change_num.insufficient", () =>
          bot.sendMessage(chatId, t(lang, "virtualNumbers_change_number_error_balance"))
        );
        return;
      }

      const result = await requestNumber(serviceCode, countryId, providerKey);
      if (!result || /^(NO_|BAD_|ERROR)/i.test(result) || !String(result).includes("ACCESS_NUMBER")) {
        await safeTelegramCall("callback_query.change_num.failed", () =>
          bot.sendMessage(chatId, t(lang, "virtualNumbers_change_number_failed"))
        );
        return;
      }

      const [, newActivationId, number] = String(result).split(":");
      appStore.deductBalance(currentUser.userId, price);
      const countryMeta = grizzlyCountries[countryId] || { name_ar: "دولة أخرى", flag: "🌍" };
      const purchaseTx = appStore.addTransaction({
        type: "virtual_number_purchase",
        userId: currentUser.userId,
        amount: price,
        providerKey,
        serviceCode,
        countryId,
        activationId: newActivationId,
        number,
        countryLabel: `${lang === "ar" ? countryMeta.name_ar : t(lang, `grizzly_country_${countryId}`) || countryMeta.name_ar} ${countryMeta.flag}`,
      });

      const verifyUrl = buildVerifyUrl(serviceCode, number);
      const purchaseText = buildOrderReceipt(lang, {
        activationId: newActivationId,
        number,
        countryLabel: purchaseTx.countryLabel,
        appDisplayName: buildAppDisplayName(lang, serviceCode),
        providerName: buildProviderDisplayName(providerKey),
        finalPriceRub: price,
        createdAt: purchaseTx.createdAt,
        codeLabel: t(lang, "virtualNumbers_receipt_code_pending"),
      });

      await safeTelegramCall("callback_query.change_num.success", () =>
        bot.editMessageText(purchaseText, {
          chat_id: chatId,
          message_id: messageId,
          parse_mode: "HTML",
          reply_markup: {
            inline_keyboard: [
              [{ text: t(lang, "virtualNumbers_change_number"), callback_data: `change_num_${providerKey}_${newActivationId}_${price}_${serviceCode}_${countryId}` }],
              [{ text: t(lang, "virtualNumbers_request_code"), callback_data: `checksms_${providerKey}_${newActivationId}` }],
              [{ text: t(lang, "virtualNumbers_verify_number"), url: verifyUrl }],
              [{ text: t(lang, "virtualNumbers_cancel_order"), callback_data: `cancelnum_${providerKey}_${newActivationId}_${price}` }],
            ],
          },
        })
      );
      return;
    }

    // Part C: checksms and cancelnum handlers
    if (query.data && query.data.startsWith("checksms_")) {
      const parts = query.data.split("_");
      const providerKey = parts.length >= 3 ? parts[1] : "server2";
      const activationId = parts.length >= 3 ? parts[2] : parts[1];
      if (!ownsActivation(appStore, activationId, query.from.id)) return;
      const status = await getSmsStatus(activationId, providerKey);

      if (!status || status.startsWith("STATUS_WAIT_CODE")) {
        await safeTelegramCall("callback_query.checksms.wait", () =>
          bot.answerCallbackQuery(query.id, { text: t(lang, "virtualNumbers_waiting_code"), show_alert: true })
        );
        return;
      }

      if (status.startsWith("STATUS_OK")) {
        const code = status.split(":")[1] || "";
        const purchaseTx = appStore.getLatestTransactionByActivationId(activationId);
        const serviceCode = purchaseTx?.serviceCode || "wa";
        const verifyUrl = buildVerifyUrl(serviceCode, purchaseTx?.number || "");
        const newText = buildSmsReceivedText(lang, {
          number: String(purchaseTx?.number || ""),
          code: String(code),
        });

        await safeTelegramCall("callback_query.checksms.ok", () =>
          bot.editMessageText(newText, {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: "HTML",
            reply_markup: {
              inline_keyboard: [
                [{ text: t(lang, "virtualNumbers_verify_number"), url: verifyUrl }],
              ],
            },
          })
        );
        return;
      }

      await safeTelegramCall("callback_query.checksms.unknown", () =>
        bot.answerCallbackQuery(query.id, { text: t(lang, "virtualNumbers_status_unknown"), show_alert: true })
      );
      return;
    }

    if (query.data && query.data.startsWith("cancelnum_")) {
      const user = appStore.getOrCreateUser(query.from);
      const parts = query.data.split("_");
      const providerKey = parts.length >= 4 ? parts[1] : "server2";
      const activationId = parts.length >= 4 ? parts[2] : parts[1];

      const eligible = peekRefundable(appStore, activationId, user.userId);
      const refund = eligible && providerCancelAccepted(await cancelNumber(activationId, providerKey))
        ? claimRefund(appStore, activationId, user.userId)
        : null;
      if (!refund) {
        await safeTelegramCall("callback_query.cancelnum.denied", () => bot.sendMessage(chatId, REFUND_DENIED_AR));
        return;
      }
      const price = refund.amount;
      {
        appStore.addBalance(user.userId, price);
        appStore.addTransaction({
          type: "virtual_number_refund",
          userId: user.userId,
          amount: price,
          providerKey,
          activationId,
        });
      }

      await safeTelegramCall("callback_query.cancelnum.done", () =>
        bot.editMessageText(t(lang, "virtualNumbers_cancelled_refund").replace("{price}", String(price)), {
          chat_id: chatId,
          message_id: messageId,
        })
      );
      return;
    }

    await handleCallbackQuery(bot, query, appStore, appContext);
  } catch (error) {
    logBotError("bot.on.callback_query", error, { userId: query.from?.id, data: query.data });
    await safeTelegramCall("bot.on.callback_query.alert", () =>
      bot.answerCallbackQuery(query.id, {
        text: "حدث خطأ أثناء تنفيذ الطلب.",
        show_alert: true,
      })
    );
  }
}

bot.on("pre_checkout_query", async (query) => {
  try {
    if (isBlockedByMaintenance(query.from?.id, appStore)) {
      await safeTelegramCall("pre_checkout_query.maintenance", () =>
        bot.answerPreCheckoutQuery(query.id, false, {
          error_message: appStore.getMaintenanceMessage(),
        })
      );
      return;
    }
    await handlePreCheckoutQuery(bot, query);
  } catch (error) {
    logBotError("bot.on.pre_checkout_query", error, { userId: query.from?.id });
  }
});

bot.on("message", (msg) => {
  const uid = Number(msg.from?.id || 0);
  // إشعارات الدفع وبيانات التطبيق المصغر لا تُحجب أبداً
  if (!msg.successful_payment && !msg.web_app_data && !isAdminUser(uid) && !checkRateLimit(uid, 25, 10000)) return;
  withUserLock(uid, () => processMessage(msg)).catch((error) => logBotError("bot.message.lock", error, { userId: uid }));
});

async function processMessage(msg) {
  try {
    const paymentHandled = await handleSuccessfulPayment(bot, msg, appStore);
    if (paymentHandled) {
      return;
    }

    if (isBlockedByMaintenance(msg.from?.id, appStore)) {
      const isSlashHandledElsewhere = /^\/(?:start|menu|account|addfunds|support|settings|app)(?:@\w+)?(?:\s|$)/i.test(
        String(msg.text || "").trim()
      );
      if (!isSlashHandledElsewhere) {
        await safeTelegramCall("bot.on.message.maintenance", () =>
          bot.sendMessage(msg.chat.id, appStore.getMaintenanceMessage())
        );
      }
      return;
    }

    if (msg.web_app_data?.data) {
      const webAppHandled = await handleGatewayWebAppData(bot, msg, appStore);
      if (webAppHandled) {
        return;
      }
      const vaultWebAppHandled = await handleVaultXWebAppData(bot, msg, appStore);
      if (vaultWebAppHandled) {
        return;
      }
    }

    const isAdminNonTextPayload =
      isAdminUser(msg.from?.id) &&
      !msg.text &&
      Boolean(msg.document || msg.caption || msg.reply_markup || msg.entities || msg.caption_entities);

    if (!msg.text && !isAdminNonTextPayload) {
      return;
    }

    if (String(msg.text || "").startsWith("/start")) {
      return;
    }

    const captchaHandled = await handleCaptchaInput(bot, msg, appStore);
    if (captchaHandled) {
      return;
    }

    const adminHandled = await handleAdminCommand(bot, msg, appStore);
    if (adminHandled) {
      return;
    }

    await handleTextMessage(bot, msg, appStore);
  } catch (error) {
    logBotError("bot.on.message", error, { userId: msg.from?.id });
    await safeTelegramCall("bot.on.message.reply", () =>
      bot.sendMessage(msg.chat.id, "حدث خطأ أثناء معالجة الطلب.")
    );
  }
}

bot.on("polling_error", (error) => {
  try {
    logBotError("polling_error", error);
    const errText = String(error?.message || error?.code || "").toLowerCase();
    if (errText.includes("409 conflict") || errText.includes("terminated by other getupdates")) {
      console.warn("[polling] 409 Conflict detected. Another instance may be active using the same BOT_TOKEN.");
    }
  } catch (innerError) {
    console.error("Fatal polling logger failure:", innerError.message);
  }
});

// --- 24/7 Self-Healing Heartbeat & Polling Supervisor ---
// Runs every 10 seconds to ensure polling is ALWAYS ACTIVE
setInterval(async () => {
  try {
    if (bot && typeof bot.isPolling === "function") {
      if (!bot.isPolling()) {
        console.log("[heartbeat-supervisor] Polling detected as inactive. Starting polling now...");
        await bot.startPolling({ restart: true }).catch((err) => {
          console.error("[heartbeat-supervisor] Polling start error:", err?.message || err);
        });
      }
    }
  } catch (hbErr) {
    console.error("[heartbeat-supervisor] Error during check:", hbErr.message);
  }
}, 10000);

// Ping Telegram API every 2 minutes to keep network socket active
setInterval(async () => {
  try {
    if (bot) {
      await bot.getMe();
    }
  } catch (pingErr) {
    console.warn("[heartbeat-ping] getMe ping warning:", pingErr?.message || pingErr);
  }
}, 120000);

// Optional self-ping to /health every 10 minutes (backup layer; external monitor like UptimeRobot/cron-job.org is still required on Render Free)
const keepAliveTarget = String(process.env.KEEP_ALIVE_URL || process.env.RENDER_EXTERNAL_URL || PUBLIC_BASE_URL || "").trim().replace(/\/+$/, "");
if (keepAliveTarget && /^https?:\/\//i.test(keepAliveTarget)) {
  const https = require("https");
  const pingUrl = `${keepAliveTarget}/health`;
  const pingClient = pingUrl.startsWith("https://") ? https : http;
  setInterval(() => {
    try {
      const req = pingClient.get(pingUrl, { timeout: 10000 }, (res) => {
        res.resume();
      });
      req.on("error", () => {});
      req.on("timeout", () => req.destroy());
    } catch (_) {}
  }, 10 * 60 * 1000);
  console.log(`[keep-alive] Self-ping enabled -> ${pingUrl} (every 10 min)`);
}

bot.onText(/\/app/, async (msg) => {
  try {
    await handleAppCommand(bot, msg, appStore);
  } catch (error) {
    logBotError("bot.onText.app", error, { userId: msg.from?.id });
  }
});

bot.onText(/^\/restore$/, async (msg) => {
  try {
    const { isAdminUser } = require("./config");
    if (!isAdminUser(msg.from?.id)) return;
    const doc = msg.reply_to_message && msg.reply_to_message.document;
    if (!doc || !doc.file_id) {
      await bot.sendMessage(
        msg.chat.id,
        "ℹ️ لاستعادة نسخة احتياطية بدون رفع يدوي: اضغط <b>رد (Reply)</b> على رسالة ملف النسخة الاحتياطية وأرسل الأمر <code>/restore</code>.",
        { parse_mode: "HTML" }
      );
      return;
    }
    const { sendAutomatedBackup, verifyAndRestoreBackupBuffer } = require("./services/backupService");
    // Pre-restore safety snapshot before overwriting live data
    await sendAutomatedBackup(bot, appStore, { reason: "pre_restore", targetChatId: msg.chat.id, silent: true });
    const fileLink = await bot.getFileLink(doc.file_id);
    const dl = await axios.get(fileLink, { responseType: "arraybuffer", timeout: 30000, maxContentLength: 16 * 1024 * 1024 });
    const result = verifyAndRestoreBackupBuffer(Buffer.from(dl.data), { appStore, bot });
    await bot.sendMessage(
      msg.chat.id,
      [
        "✅ <b>تمت استعادة النسخة الاحتياطية والتحقق من سلامتها بنجاح!</b>",
        `📂 الملفات المستعادة: <code>${result.restoredFiles.join(", ")}</code>`,
        `👥 المستخدمون: <code>${result.usersCount}</code>`,
        `🧾 المعاملات: <code>${result.transactionsCount}</code>`,
      ].join("\n"),
      { parse_mode: "HTML" }
    );
  } catch (err) {
    logBotError("bot.onText.restore", err, { userId: msg.from?.id });
    await bot.sendMessage(msg.chat.id, `❌ فشل الاستعادة: ${String(err?.message || err).slice(0, 180)}`);
  }
});

async function bootstrap() {
  try {
    const botInfo = await bot.getMe();
    appContext.botUsername = botInfo.username;
    await setupBotCommands(bot);
    startBinanceEmailWatcher(bot, appStore);
    try {
      const { startAutomatedBackupScheduler } = require("./services/backupService");
      startAutomatedBackupScheduler(bot, appStore);
    } catch (bkpErr) {
      logBotError("bootstrap.backupScheduler", bkpErr);
    }
    const webAppUrl = resolveVaultXWebAppUrl();
    if (webAppUrl) {
      await safeTelegramCall("bootstrap.setChatMenuButton", () =>
        bot.setChatMenuButton({
          menu_button: {
            type: "web_app",
            text: "TopSIM",
            web_app: { url: webAppUrl },
          },
        })
      );
      if (ADMIN_CHANNEL_ID) {
        await safeTelegramCall("bootstrap.sendProAppLaunch", () =>
          bot.sendMessage(
            ADMIN_CHANNEL_ID,
            "TopSIM menu button configured.",
            {
              disable_web_page_preview: true,
              reply_markup: {
                inline_keyboard: [[{ text: "Open TopSIM", web_app: { url: webAppUrl } }]],
              },
            }
          )
        );
      }
    } else {
      console.log("[webapp] PUBLIC_BASE_URL/TELEGRAM_WEBAPP_URL is missing, menu button was not configured.");
    }
    console.log(`Telegram bot is running as @${botInfo.username}`);
    if (telegramProxyUrl) {
      console.log("[telegram] proxy is enabled");
    }
    if (telegramBaseApiUrl) {
      console.log(`[telegram] custom base API URL: ${telegramBaseApiUrl}`);
    }
  } catch (error) {
    logBotError("bootstrap", error);
    console.log("Telegram bot is running...");
  }
}

bootstrap();

console.log("🤖 TopSIM Bot is running and ready...");

