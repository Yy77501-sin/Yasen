const fs = require("fs");
const path = require("path");
const { getStarsPricing, STAR_PRESETS, normalizeTelegramUsername } = require("./tgStarsFlowService");
const { getTgPremiumPricing } = require("./proAccountsFlowService");
const tgstorex = require("./tgstorexService");
const tgxCatalog = require("./tgstorexCatalogService");
const { getSmmServersCatalog, getSmmPlatformsCatalog } = require("./smmCacheService");
const { publishDigitalOrderSuccess, formatBoostOrderDisplayId } = require("./channelService");
const { RUB_PER_USD, getUserUsdBalance, formatUserBalance } = require("../utils/formatters");
const { logBotError } = require("./errorLogger");

const TEMPLATE_PATH = path.resolve(__dirname, "..", "webapp", "service-miniapp.html");
let cachedTemplate = "";
let cachedTemplateMtime = 0;

const APP_META = {
  boost: {
    key: "boost",
    accent: "green",
    icon: "🚀",
    titleAr: "رشق الحسابات",
    titleEn: "Account Boost",
    subAr: "متابعين • مشاهدات • لايكات • أعضاء فوري",
    subEn: "Followers • Views • Likes • Fast delivery",
    asset: "",
  },
  stars: {
    key: "stars",
    accent: "blue",
    icon: "⭐",
    titleAr: "شراء نجوم تيليجرام",
    titleEn: "Buy Telegram Stars",
    subAr: "شحن تلقائي مباشر عبر اليوزرنيم",
    subEn: "Automatic delivery directly via @username",
    asset: "/webapp/assets/svc_stars.jpg",
  },
  premium: {
    key: "premium",
    accent: "blue",
    icon: "💎",
    titleAr: "اشتراكات بريميوم",
    titleEn: "Telegram Premium",
    subAr: "تفعيل رسمي مباشر بدون كلمة مرور",
    subEn: "Official direct activation, no password needed",
    asset: "/webapp/assets/svc_premium.jpg",
  },
  software: {
    key: "software",
    accent: "blue",
    icon: "💻",
    titleAr: "اشتراكات البرامج",
    titleEn: "Software Subscriptions",
    subAr: "تراخيص وحسابات رقمية بضمان",
    subEn: "Digital plans & subscriptions with warranty",
    asset: "/webapp/assets/svc_software.jpg",
  },
  apps: {
    key: "apps",
    accent: "blue",
    icon: "📱",
    titleAr: "شحن التطبيقات",
    titleEn: "App Top-up",
    subAr: "شحن مباشر وسريع لأشهر التطبيقات",
    subEn: "Fast direct top-up for top mobile apps",
    asset: "/webapp/assets/svc_apps.jpg",
  },
  games: {
    key: "games",
    accent: "blue",
    icon: "🎮",
    titleAr: "شحن الألعاب",
    titleEn: "Game Top-up",
    subAr: "شحن شدات وجواهر وباقات الألعاب فوراً",
    subEn: "Instant game diamonds, UC & bundles",
    asset: "/webapp/assets/svc_games.jpg",
  },
  cards: {
    key: "cards",
    accent: "blue",
    icon: "💳",
    titleAr: "شراء البطائق",
    titleEn: "Buy Gift Cards",
    subAr: "بطاقات متاجر وألعاب واشتراكات عالمية",
    subEn: "Global gift cards, stores & digital vouchers",
    asset: "/webapp/assets/svc_cards.jpg",
  },
};

function safeJson(value) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function getTemplateHtml() {
  try {
    const st = fs.statSync(TEMPLATE_PATH);
    if (!cachedTemplate || st.mtimeMs !== cachedTemplateMtime) {
      cachedTemplate = fs.readFileSync(TEMPLATE_PATH, "utf8");
      cachedTemplateMtime = st.mtimeMs;
    }
  } catch (err) {
    logBotError("miniApps.getTemplateHtml", err);
  }
  return cachedTemplate;
}

function buildSectionPayload(appKey, lang, appStore) {
  const safeKey = APP_META[appKey] ? appKey : "games";
  const safeLang = lang === "en" ? "en" : "ar";
  const isEn = safeLang === "en";
  const meta = APP_META[safeKey];

  const base = {
    appKey: safeKey,
    lang: safeLang,
    meta: {
      accent: meta.accent,
      icon: meta.icon,
      title: isEn ? meta.titleEn : meta.titleAr,
      subtitle: isEn ? meta.subEn : meta.subAr,
      asset: meta.asset,
    },
    configured: tgstorex.isTgstorexConfigured(),
    syncedAt: null,
  };

  if (safeKey === "stars") {
    const pricing = getStarsPricing(appStore);
    const unitUsd = Number(((pricing.unitCostUsd || 0.015) * (1 + (pricing.marginPercent || 0) / 100)).toFixed(6));
    const presets = STAR_PRESETS.map((qty) => {
      const rub = pricing.calcPackRub(qty);
      const usd = Math.max(0.01, Number((rub / Math.max(1, pricing.rubPerUsd)).toFixed(2)));
      return { qty, priceUsd: usd };
    });
    return {
      ...base,
      stars: { min: 50, max: 100000, unitUsd, presets },
    };
  }

  if (safeKey === "premium") {
    const pricing = getTgPremiumPricing(appStore);
    const plans = [3, 6, 12].map((months) => {
      const rub = pricing.getPriceRub(months);
      const usd = Math.max(0.01, Number((rub / Math.max(1, pricing.rubPerUsd)).toFixed(2)));
      return {
        months,
        priceUsd: usd,
        perMonthUsd: Number((usd / months).toFixed(2)),
      };
    });
    return { ...base, premium: { plans } };
  }

  if (safeKey === "boost") {
    const servers = getSmmServersCatalog(appStore, safeLang);
    const platforms = getSmmPlatformsCatalog(appStore, safeLang, null).map((p) => ({
      key: p.key,
      name: p.name,
      icon: p.icon || "🚀",
      count: Number(p.count || 0),
    }));
    return {
      ...base,
      configured: true,
      rubPerUsd: RUB_PER_USD,
      boost: { servers, platforms },
    };
  }

  // games, apps, cards, software — served straight from live synced TGStoreX catalog
  const section = tgxCatalog.getMiniAppSectionData(safeKey, { lang: safeLang, appStore });
  return {
    ...base,
    syncedAt: section.syncedAt,
    items: section.items,
  };
}

function renderMiniAppPage(req, res, appKey, appStore) {
  const safeKey = APP_META[appKey] ? appKey : "games";
  const lang = String(req?.query?.lang || "ar").toLowerCase() === "en" ? "en" : "ar";
  const dir = lang === "en" ? "ltr" : "rtl";
  const tpl = getTemplateHtml();
  if (!tpl) {
    res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Mini App template unavailable.");
    return;
  }

  // Trigger background refresh only if cache is stale (never blocks initial render!)
  if (["games", "apps", "cards", "software"].includes(safeKey) && tgstorex.isTgstorexConfigured()) {
    const snap = tgxCatalog.getSyncedSummary();
    if (!snap.lastSyncAt || (Date.now() - new Date(snap.lastSyncAt).getTime() > 10 * 60 * 1000)) {
      tgxCatalog.syncAllTgstorexServices({ force: false }).catch(() => {});
    }
  } else if ((safeKey === "stars" || safeKey === "premium") && tgstorex.isTgstorexConfigured()) {
    tgstorex.getTelegramPrices({ forceRefresh: false }).catch(() => {});
  }

  const bootstrap = buildSectionPayload(safeKey, lang, appStore);
  const titleText = lang === "en" ? `TopSIM — ${APP_META[safeKey].titleEn}` : `TopSIM — ${APP_META[safeKey].titleAr}`;
  const html = tpl
    .replace(/__LANG__/g, lang)
    .replace(/__DIR__/g, dir)
    .replace(/__TITLE__/g, titleText.replace(/</g, "").replace(/>/g, ""))
    .replace("__BOOTSTRAP_JSON__", safeJson(bootstrap));

  res.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(html);
}

async function handleMiniAppCatalogRequest(req, res, requestUrl, appStore, sendJson) {
  const appKey = String(requestUrl.searchParams.get("app") || "games").trim().toLowerCase();
  const lang = String(requestUrl.searchParams.get("lang") || "ar").trim().toLowerCase() === "en" ? "en" : "ar";
  const force = requestUrl.searchParams.get("refresh") === "1";

  if (!APP_META[appKey]) {
    sendJson(res, 400, { ok: false, message: "Invalid app key." });
    return;
  }
  try {
    if (force && tgstorex.isTgstorexConfigured()) {
      if (["games", "apps", "cards", "software"].includes(appKey)) {
        await tgxCatalog.syncAllTgstorexServices({ force: true }).catch(() => {});
      } else if (appKey === "stars" || appKey === "premium") {
        await tgstorex.getTelegramPrices({ forceRefresh: true }).catch(() => {});
      }
    }
    const data = buildSectionPayload(appKey, lang, appStore);
    sendJson(res, 200, { ok: true, data });
  } catch (err) {
    logBotError("miniApps.catalog", err, { appKey });
    sendJson(res, 500, { ok: false, message: "Unable to load catalog." });
  }
}

async function handleMiniAppOrder({ res, payload, verifiedUserId, appStore, bot, spendUsd, sendJson }) {
  const kind = String(payload?.kind || "").trim();
  const idemKey = String(payload?.idempotencyKey || "").trim().slice(0, 80);
  const reqLang = String(payload?.lang || "ar").trim().toLowerCase() === "en" ? "en" : "ar";
  const isEn = reqLang === "en";

  if (!kind || !idemKey) {
    sendJson(res, 400, { ok: false, message: isEn ? "Missing order parameters." : "بيانات الطلب غير مكتملة." });
    return;
  }

  const user = appStore.findUserById(verifiedUserId);
  if (!user) {
    sendJson(res, 404, { ok: false, message: isEn ? "User account not found." : "لم يتم العثور على حسابك." });
    return;
  }
  if (user.isBanned) {
    sendJson(res, 403, { ok: false, message: isEn ? "Account suspended." : "تم حظر حسابك من استخدام البوت." });
    return;
  }
  if (appStore.hasIdempotencyKey && appStore.hasIdempotencyKey(idemKey)) {
    sendJson(res, 409, { ok: false, message: isEn ? "Order already submitted." : "تم إرسال هذا الطلب مسبقاً." });
    return;
  }

  if (kind === "stars") {
    const username = normalizeTelegramUsername(payload.username);
    const qty = Math.floor(Number(payload.quantity || 0));
    if (!username || !Number.isFinite(qty) || qty < 50 || qty > 100000) {
      sendJson(res, 400, {
        ok: false,
        message: isEn ? "Enter a valid @username and quantity (50 - 100,000)." : "أدخل يوزرنيم صحيح وكمية بين 50 و 100,000 نجمة.",
      });
      return;
    }
    if (!tgstorex.isTgstorexConfigured()) {
      sendJson(res, 503, { ok: false, message: isEn ? "Stars service unavailable right now." : "خدمة النجوم غير متاحة مؤقتاً. لم يتم خصم أي مبلغ." });
      return;
    }
    const pricing = getStarsPricing(appStore);
    const totalRub = pricing.calcPackRub(qty);
    const amountUsd = Math.max(0.01, Number((totalRub / Math.max(1, pricing.rubPerUsd)).toFixed(2)));
    if (getUserUsdBalance(user) + 0.0001 < amountUsd) {
      sendJson(res, 400, {
        ok: false,
        message: isEn ? `Insufficient balance ($${amountUsd.toFixed(2)} required).` : `رصيدك غير كافٍ (المطلوب: $${amountUsd.toFixed(2)}).`,
      });
      return;
    }
    if (!spendUsd(verifiedUserId, amountUsd)) {
      sendJson(res, 400, { ok: false, message: isEn ? "Could not deduct balance." : "تعذر خصم الرصيد." });
      return;
    }
    appStore.recordIdempotencyKey?.(idemKey, { userId: verifiedUserId, type: "mini_stars" });
    const orderRes = await tgstorex.buyStarsOrder({ username, quantity: qty, idempotencyKey: idemKey });
    if (!orderRes.ok) {
      appStore.addUsdBalance(verifiedUserId, amountUsd);
      sendJson(res, 502, {
        ok: false,
        message: isEn
          ? "Order failed right now. Balance refunded automatically."
          : `${tgstorex.sanitizeTgstorexPublicError(orderRes.message)} تم إعادة $${amountUsd.toFixed(2)} لرصيدك تلقائياً.`,
      });
      return;
    }
    appStore.incrementTransactions?.(verifiedUserId);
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
      statusText: "تم التنفيذ بنجاح",
      createdAt: tx?.createdAt || new Date(),
    }).catch(() => {});
    const after = appStore.findUserById(verifiedUserId);
    sendJson(res, 200, {
      ok: true,
      orderId: formatBoostOrderDisplayId(tx?.id || orderRes.orderId),
      balanceUsd: getUserUsdBalance(after),
      balanceDisplay: formatUserBalance(after),
      message: isEn
        ? `Sent ${qty.toLocaleString("en-US")} Stars to @${username}!`
        : `تم تنفيذ طلب ${qty.toLocaleString("en-US")} نجمة إلى @${username} بنجاح.`,
    });
    return;
  }

  if (kind === "premium") {
    const username = normalizeTelegramUsername(payload.username);
    const months = Number(payload.months || 0);
    if (!username || ![3, 6, 12].includes(months)) {
      sendJson(res, 400, {
        ok: false,
        message: isEn ? "Enter a valid @username and duration (3, 6, or 12 months)." : "أدخل يوزرنيم ومدة صالحة (3 أو 6 أو 12 شهر).",
      });
      return;
    }
    if (!tgstorex.isTgstorexConfigured()) {
      sendJson(res, 503, { ok: false, message: isEn ? "Premium unavailable right now." : "خدمة بريميوم غير متاحة مؤقتاً. لم يتم خصم أي مبلغ." });
      return;
    }
    const pricing = getTgPremiumPricing(appStore);
    const totalRub = pricing.getPriceRub(months);
    const amountUsd = Math.max(0.01, Number((totalRub / Math.max(1, pricing.rubPerUsd)).toFixed(2)));
    if (getUserUsdBalance(user) + 0.0001 < amountUsd) {
      sendJson(res, 400, {
        ok: false,
        message: isEn ? `Insufficient balance ($${amountUsd.toFixed(2)} required).` : `رصيدك غير كافٍ (المطلوب: $${amountUsd.toFixed(2)}).`,
      });
      return;
    }
    if (!spendUsd(verifiedUserId, amountUsd)) {
      sendJson(res, 400, { ok: false, message: isEn ? "Could not deduct balance." : "تعذر خصم الرصيد." });
      return;
    }
    appStore.recordIdempotencyKey?.(idemKey, { userId: verifiedUserId, type: "mini_premium" });
    const orderRes = await tgstorex.buyPremiumOrder({ username, months, idempotencyKey: idemKey });
    if (!orderRes.ok) {
      appStore.addUsdBalance(verifiedUserId, amountUsd);
      sendJson(res, 502, {
        ok: false,
        message: isEn
          ? "Activation failed right now. Balance refunded automatically."
          : `${tgstorex.sanitizeTgstorexPublicError(orderRes.message)} تم إعادة $${amountUsd.toFixed(2)} لرصيدك تلقائياً.`,
      });
      return;
    }
    appStore.incrementTransactions?.(verifiedUserId);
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
      balanceUsd: getUserUsdBalance(after),
      balanceDisplay: formatUserBalance(after),
      message: isEn
        ? `Telegram Premium (${months} months) activated for @${username}!`
        : `تم تفعيل بريميوم (${months} أشهر) لحساب @${username} بنجاح.`,
    });
    return;
  }

  if (kind === "tgx_topup") {
    const packageId = String(payload.packageId || "").trim();
    const match = tgxCatalog.getTopupPackageById(packageId);
    if (!match) {
      sendJson(res, 404, { ok: false, message: isEn ? "Selected package is no longer available." : "الباقة المختارة لم تعد متوفرة حالياً." });
      return;
    }
    const { catKey, svc, pkg } = match;
    const qty = pkg.qntAllow ? Math.floor(Number(payload.quantity || 1)) : 1;
    if (!Number.isFinite(qty) || qty < 1 || qty > 100) {
      sendJson(res, 400, { ok: false, message: isEn ? "Invalid quantity (1 - 100)." : "الكمية غير صالحة (1 - 100)." });
      return;
    }
    const fields = tgxCatalog.describeRequiredFields(pkg);
    const rawParams = payload.parameters && typeof payload.parameters === "object" ? payload.parameters : {};
    const parameters = {};
    for (const f of fields) {
      const val = String(rawParams[f.fieldname] || "").trim().slice(0, 200);
      if (!val) {
        sendJson(res, 400, {
          ok: false,
          message: isEn ? `Please enter: ${f.label}` : `يرجى إدخال: ${f.label}`,
        });
        return;
      }
      parameters[f.fieldname] = val;
    }

    const unitSellUsd = tgxCatalog.calcSellUsd(pkg.priceUsd, appStore);
    const totalUsd = Number((unitSellUsd * qty).toFixed(2));
    if (!(totalUsd > 0)) {
      sendJson(res, 400, { ok: false, message: isEn ? "Invalid package price." : "سعر الباقة غير صالح." });
      return;
    }
    if (getUserUsdBalance(user) + 0.0001 < totalUsd) {
      sendJson(res, 400, {
        ok: false,
        message: isEn ? `Insufficient balance ($${totalUsd.toFixed(2)} required).` : `رصيدك غير كافٍ (المطلوب: $${totalUsd.toFixed(2)}).`,
      });
      return;
    }
    if (!spendUsd(verifiedUserId, totalUsd)) {
      sendJson(res, 400, { ok: false, message: isEn ? "Could not deduct balance." : "تعذر خصم الرصيد." });
      return;
    }
    appStore.recordIdempotencyKey?.(idemKey, { userId: verifiedUserId, type: "mini_tgx_topup" });

    const reservedTx = appStore.addTransaction({
      type: "tgstorex_topup_order",
      serviceKey: `tgstorex_${catKey}`,
      userId: verifiedUserId,
      target: Object.values(parameters).join(" / "),
      quantity: qty,
      amountUsd: totalUsd,
      amount: Number((totalUsd * RUB_PER_USD).toFixed(2)),
      idempotencyKey: idemKey,
      status: "reserved",
    });

    const resOrder = await tgstorex.buyGameTopupOrder({
      packageId: Number(pkg.id),
      parameters,
      quantity: qty,
      idempotencyKey: idemKey,
    });

    if (!resOrder.ok) {
      appStore.addUsdBalance(verifiedUserId, totalUsd);
      if (reservedTx?.id && typeof appStore.updateTransactionById === "function") {
        appStore.updateTransactionById(reservedTx.id, {
          status: "refunded",
          refundedAt: new Date().toISOString(),
          refundReason: String(resOrder.message || "provider_failed").slice(0, 200),
        });
      }
      sendJson(res, 502, {
        ok: false,
        message: isEn
          ? "Order failed. Your balance has been refunded automatically."
          : `${tgstorex.sanitizeTgstorexPublicError(resOrder.message)} تم إعادة $${totalUsd.toFixed(2)} لرصيدك تلقائياً.`,
      });
      return;
    }

    const totalCostUsd = Number((Number(pkg.priceUsd || 0) * qty).toFixed(4));
    const profitUsd = Math.max(0, Number((totalUsd - (resOrder.costUsd > 0 ? resOrder.costUsd : totalCostUsd)).toFixed(4)));
    appStore.incrementTransactions?.(verifiedUserId);
    appStore.addProfit?.(Number((profitUsd * RUB_PER_USD).toFixed(2)));
    if (reservedTx?.id && typeof appStore.updateTransactionById === "function") {
      appStore.updateTransactionById(reservedTx.id, {
        status: "completed",
        providerOrderId: resOrder.orderId,
        costUsd: resOrder.costUsd > 0 ? resOrder.costUsd : totalCostUsd,
      });
    }

    const delivery = resOrder.deliveryData
      ? (typeof resOrder.deliveryData === "string"
          ? resOrder.deliveryData.slice(0, 800)
          : JSON.stringify(resOrder.deliveryData).slice(0, 800))
      : "";
    const after = appStore.findUserById(verifiedUserId);
    sendJson(res, 200, {
      ok: true,
      orderId: String(resOrder.shortId || resOrder.orderId || reservedTx?.id || ""),
      delivery,
      balanceUsd: getUserUsdBalance(after),
      balanceDisplay: formatUserBalance(after),
      message: isEn
        ? `Order submitted for ${svc.name} — ${pkg.name}`
        : `تم تنفيذ الطلب بنجاح: ${svc.name_ar || svc.name} — ${pkg.name_ar || pkg.name}`,
    });
    return;
  }

  if (kind === "tgx_sub") {
    const slug = String(payload.slug || "").trim();
    const sub = tgxCatalog.getSubscriptionBySlug(slug);
    if (!sub) {
      sendJson(res, 404, { ok: false, message: isEn ? "Subscription not found." : "الاشتراك غير متوفر حالياً." });
      return;
    }
    if (Number(sub.stock) <= 0) {
      sendJson(res, 400, { ok: false, message: isEn ? "Out of stock right now." : "هذا الاشتراك نفد من المخزون حالياً." });
      return;
    }
    const totalUsd = tgxCatalog.calcSellUsd(sub.priceUsd, appStore);
    if (!(totalUsd > 0)) {
      sendJson(res, 400, { ok: false, message: isEn ? "Invalid subscription price." : "سعر الاشتراك غير صالح." });
      return;
    }
    if (getUserUsdBalance(user) + 0.0001 < totalUsd) {
      sendJson(res, 400, {
        ok: false,
        message: isEn ? `Insufficient balance ($${totalUsd.toFixed(2)} required).` : `رصيدك غير كافٍ (المطلوب: $${totalUsd.toFixed(2)}).`,
      });
      return;
    }
    if (!spendUsd(verifiedUserId, totalUsd)) {
      sendJson(res, 400, { ok: false, message: isEn ? "Could not deduct balance." : "تعذر خصم الرصيد." });
      return;
    }
    appStore.recordIdempotencyKey?.(idemKey, { userId: verifiedUserId, type: "mini_tgx_sub" });

    const reservedTx = appStore.addTransaction({
      type: "tgstorex_subscription_order",
      serviceKey: "tgstorex_subscriptions",
      userId: verifiedUserId,
      target: sub.slug,
      quantity: 1,
      amountUsd: totalUsd,
      amount: Number((totalUsd * RUB_PER_USD).toFixed(2)),
      idempotencyKey: idemKey,
      status: "reserved",
    });

    const resOrder = await tgstorex.buySubscriptionOrder({
      slug: sub.slug,
      quantity: 1,
      idempotencyKey: idemKey,
    });

    if (!resOrder.ok) {
      appStore.addUsdBalance(verifiedUserId, totalUsd);
      if (reservedTx?.id && typeof appStore.updateTransactionById === "function") {
        appStore.updateTransactionById(reservedTx.id, {
          status: "refunded",
          refundedAt: new Date().toISOString(),
          refundReason: String(resOrder.message || "provider_failed").slice(0, 200),
        });
      }
      sendJson(res, 502, {
        ok: false,
        message: isEn
          ? "Purchase failed. Balance refunded automatically."
          : `${tgstorex.sanitizeTgstorexPublicError(resOrder.message)} تم إعادة $${totalUsd.toFixed(2)} لرصيدك تلقائياً.`,
      });
      return;
    }

    const profitUsd = Math.max(0, Number((totalUsd - (resOrder.costUsd > 0 ? resOrder.costUsd : Number(sub.priceUsd || 0))).toFixed(4)));
    appStore.incrementTransactions?.(verifiedUserId);
    appStore.addProfit?.(Number((profitUsd * RUB_PER_USD).toFixed(2)));
    if (reservedTx?.id && typeof appStore.updateTransactionById === "function") {
      appStore.updateTransactionById(reservedTx.id, {
        status: "completed",
        providerOrderId: resOrder.orderId,
        costUsd: resOrder.costUsd > 0 ? resOrder.costUsd : Number(sub.priceUsd || 0),
      });
    }

    const delivery = resOrder.deliveryData
      ? (typeof resOrder.deliveryData === "string"
          ? resOrder.deliveryData.slice(0, 1000)
          : JSON.stringify(resOrder.deliveryData).slice(0, 1000))
      : "";
    const after = appStore.findUserById(verifiedUserId);
    sendJson(res, 200, {
      ok: true,
      orderId: String(resOrder.shortId || resOrder.orderId || reservedTx?.id || ""),
      delivery,
      balanceUsd: getUserUsdBalance(after),
      balanceDisplay: formatUserBalance(after),
      message: isEn ? `Purchased ${sub.name}!` : `تم شراء الاشتراك بنجاح: ${sub.name}`,
    });
    return;
  }

  sendJson(res, 400, { ok: false, message: isEn ? "Unsupported order type." : "نوع الطلب غير مدعوم." });
}

module.exports = {
  APP_META,
  renderMiniAppPage,
  handleMiniAppCatalogRequest,
  handleMiniAppOrder,
};
