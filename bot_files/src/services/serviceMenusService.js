const {
  getVirtualNumbersKeyboard,
  getVirtualNumbersServerSelectionKeyboard,
  getVirtualNumbersProviderAppsKeyboard,
  getVirtualNumbersCountriesKeyboard,
  getVirtualNumberCountryDetailsKeyboard,
  getSocialBoostServersKeyboard,
  getSocialBoostPlatformsKeyboard,
  getSocialBoostCategoriesKeyboard,
  getSocialBoostServicesKeyboard,
  getSocialBoostServiceDetailsKeyboard,
  getProMainKeyboard,
  getProSubcategoryKeyboard,
  getSocialAccountsCategoriesKeyboard,
  getSocialAccountsPlatformsKeyboard,
  getCloudServicesKeyboard,
  getTemporaryEmailsKeyboard,
  getTempEmailActionsKeyboard,
  getVirtualVisaKeyboard,
  getGameTopupKeyboard,
  getOtherServicesKeyboard,
} = require("../keyboards/serviceMenusKeyboard");
const { sendOrEditMessage } = require("./profileService");
const { safeTelegramCall } = require("./telegramSafe");
const { logBotError } = require("./errorLogger");
const {
  publishSocialBoostOrderSuccess,
  formatBoostOrderDisplayId,
  formatQuantityWithUnitAr,
  formatArabicDateTime,
} = require("./channelService");
const { getGrizzlyVirtualNumberCatalog, paginateVirtualNumberCountries, getServicePrices, extractPrice } = require("./grizzlyService");
const {
  getCachedSmmServiceById,
  getCachedSmmServices,
  getCachedSmmServicesByCategory,
  getSmmServersCatalog,
  getSmmPlatformsCatalog,
  getSmmCategoriesForPlatform,
  getSmmServerLabel,
  normalizeSmmServerKey,
  sanitizePublicSmmText,
  formatEstimatedTime,
  resolveServiceEstimatedTime,
  fetchLiveEstimatedTimeForService,
  getPlatformDef,
  getCategoryDef,
  searchSmmServices,
  createSmmOrder,
} = require("./smmCacheService");
const { ADMIN_ID, isAdminUser } = require("../config");
const { getUserLang, getArray, t } = require("../locales");
const { escapeHtml, formatRubInCurrency, formatUsdPrice, formatUserBalance, getUserUsdBalance, RUB_PER_USD } = require("../utils/formatters");
const { getUserState, setUserState, clearUserState } = require("./stateStore");
const { buildVaultxServiceCard } = require("../utils/serviceHeroCards");

function buildCard(frame, title, lines, footer) {
  return [
    "💠  𝐓 𝐨 𝐩 𝐒 𝐈 𝐌  💠",
    frame,
    title,
    ...lines,
    frame,
    footer,
  ].join("\n");
}

async function sendVirtualNumbersMenu(bot, chatId, user, options = {}) {
  const lang = getUserLang(user);
  return sendOrEditMessage(
    bot,
    chatId,
    buildVaultxServiceCard(lang, "virtual_numbers"),
    getVirtualNumbersKeyboard(lang),
    options.messageId,
    "sendVirtualNumbersMenu"
  );
}

async function sendVirtualNumbersServerSelectionMenu(bot, chatId, user, appName, options = {}) {
  const lang = getUserLang(user);
  const text = [`📱 <b>${t(lang, "virtualNumbers_choose_server_title")}</b>`, "", `${t(lang, "virtualNumbers_selected_app_label")} <b>${escapeHtml(appName)}</b>`].join("\n");
  return sendOrEditMessage(bot, chatId, text, getVirtualNumbersServerSelectionKeyboard(appName, lang), options.messageId, "sendVirtualNumbersServerSelectionMenu");
}

async function sendVirtualNumbersOffersMenu(bot, chatId, user, offerKey, options = {}) {
  const lang = getUserLang(user);
  const appName = offerKey === "wa" ? "WhatsApp" : "Telegram";
  const serviceCode = require("../constants/grizzly").getGrizzlyServiceCode(appName);
  if (!serviceCode) {
    return sendOrEditMessage(bot, chatId, t(lang, "virtualNumbers_offer_error"), { inline_keyboard: [[{ text: t(lang, "common_back"), callback_data: "service:virtual_numbers" }]] }, options.messageId, "sendVirtualNumbersOffersMenu.error");
  }

  const providerKeys = ["server1", "server2"];
  const entries = [];

  await Promise.all(providerKeys.map(async (providerKey) => {
    const prices = await getServicePrices(serviceCode, providerKey);
    if (!prices || typeof prices !== "object") return;

    Object.keys(prices).forEach((countryId) => {
      const apiPrice = extractPrice(prices, countryId, serviceCode);
      if (!Number.isFinite(apiPrice) || apiPrice <= 0) return;

      const finalPrice = Math.ceil(parseFloat(apiPrice) * 25 * 1.2);
      const countryData = require("../constants/grizzly").getGrizzlyCountryMeta(countryId);
      entries.push({
        providerKey,
        countryId,
        countryName: lang === "ar" ? countryData.name_ar : t(lang, `grizzly_country_${countryId}`) || countryData.name_ar,
        flag: countryData.flag,
        finalPrice,
      });
    });
  }));

  const cheapest = entries.sort((a, b) => a.finalPrice - b.finalPrice).slice(0, 6);
  const text = [`📈 <b>${t(lang, "virtualNumbers_offers_title").replace("{app}", appName)}</b>`, "", ...cheapest.map((item) => `${item.flag} ${item.countryName} — ${formatRubInCurrency(item.finalPrice, "USD", RUB_PER_USD)} — ${t(lang, item.providerKey === "server1" ? "virtualNumbers_server1" : "virtualNumbers_server2")}`)].join("\n");
  return sendOrEditMessage(bot, chatId, text || t(lang, "virtualNumbers_offer_empty"), { inline_keyboard: [[{ text: t(lang, "common_back"), callback_data: "service:virtual_numbers" }]] }, options.messageId, "sendVirtualNumbersOffersMenu");
}

async function sendVirtualNumbersProviderMenu(bot, chatId, user, providerKey, pageIndex, options = {}) {
  const lang = getUserLang(user);
  const topApps = getArray(lang, "virtualNumbers_topApps");
  const pages = [topApps, ...getArray(lang, "virtualNumbers_otherPages")];
  const safeIndex = Math.max(0, Math.min(pageIndex, pages.length - 1));
  const providerLabel = providerKey === "server1" ? t(lang, "virtualNumbers_server1") : t(lang, "virtualNumbers_server2");
  const text = `${t(lang, "virtualNumbers_inst")}\n\n${providerLabel}\n${safeIndex + 1}/${pages.length}`;
  return sendOrEditMessage(bot, chatId, text, getVirtualNumbersProviderAppsKeyboard(pages[safeIndex] || [], providerKey, safeIndex, pages.length, lang), options.messageId, "sendVirtualNumbersProviderMenu");
}

function buildVirtualNumbersCountriesText(lang, appName, countriesPage) {
  const lines = [
    `📱 <b>${t(lang, "grizzly_available_prices_title")}</b>`,
    "",
    `${t(lang, "grizzly_label_app")} : <b>${escapeHtml(appName)}</b>`,
    `${t(lang, "grizzly_label_page")} : ${countriesPage.pageIndex + 1}/${countriesPage.totalPages}`,
    `${t(lang, "grizzly_label_countries")} : ${countriesPage.totalItems}`,
  ];

  if (countriesPage.items.length) {
    lines.push("", t(lang, "grizzly_label_select_country"));
  }

  return lines.join("\n");
}

function buildVirtualNumberCountryDetailsText(lang, appName, country) {
  const countryLabel = lang === "ar" ? country.name_ar : t(lang, `grizzly_country_${country.id}`) || country.name_ar;
  return [
    `📱 <b>${t(lang, "grizzly_selected_title")}</b>`,
    "",
    `${t(lang, "grizzly_service_label")} : <b>${escapeHtml(appName)}</b>`,
    `${t(lang, "grizzly_label_country")} : ${country.flag} ${escapeHtml(countryLabel)}`,
    `${t(lang, "grizzly_label_stock")} : <b>${country.availableCount}</b>`,
    `${t(lang, "grizzly_label_supplier")} : <code>${formatRubInCurrency(country.supplierPrice, "USD", RUB_PER_USD)}</code>`,
    `${t(lang, "grizzly_label_final_price")} : <code>${formatRubInCurrency(country.sellPrice, "USD", RUB_PER_USD)}</code>`,
    "",
    t(lang, "grizzly_selected_note"),
  ].join("\n");
}

async function sendVirtualNumbersCountriesMenu(bot, chatId, user, appName, pageIndex, options = {}) {
  const lang = getUserLang(user);

  try {
    const catalog = await getGrizzlyVirtualNumberCatalog(appName, { baseMarkup: options.baseMarkup });

    if (!catalog.serviceCode) {
      const unsupportedText = lang === "ar"
        ? `📱 <b>Grizzly SMS</b>\n\nالتطبيق <b>${escapeHtml(appName)}</b> غير مدعوم حالياً ضمن خريطة الخدمات الحالية.`
        : `📱 <b>Grizzly SMS</b>\n\nThe app <b>${escapeHtml(appName)}</b> is not currently mapped to a Grizzly service code.`;
      return sendOrEditMessage(bot, chatId, unsupportedText, { inline_keyboard: [[{ text: t(lang, "common_back"), callback_data: "service:virtual_numbers" }]] }, options.messageId, "sendVirtualNumbersCountriesMenu.unsupported");
    }

    if (!catalog.countries.length) {
      const emptyText = lang === "ar"
        ? `📱 <b>${escapeHtml(appName)}</b>\n\nلا توجد أسعار متاحة حالياً من Grizzly لهذا التطبيق.`
        : `📱 <b>${escapeHtml(appName)}</b>\n\nThere are no currently available Grizzly prices for this app.`;
      return sendOrEditMessage(bot, chatId, emptyText, { inline_keyboard: [[{ text: t(lang, "common_back"), callback_data: "service:virtual_numbers" }]] }, options.messageId, "sendVirtualNumbersCountriesMenu.empty");
    }

    const countriesPage = paginateVirtualNumberCountries(catalog.countries, pageIndex);
    return sendOrEditMessage(bot, chatId, buildVirtualNumbersCountriesText(lang, appName, countriesPage), getVirtualNumbersCountriesKeyboard(appName, countriesPage.items, countriesPage.pageIndex, countriesPage.totalPages, lang), options.messageId, "sendVirtualNumbersCountriesMenu");
  } catch (error) {
    logBotError("sendVirtualNumbersCountriesMenu", error, { appName, userId: user?.userId });
    const errorText = lang === "ar"
      ? "تعذر جلب الأسعار من Grizzly حالياً. حاول مرة أخرى بعد قليل."
      : "Failed to load Grizzly prices right now. Please try again shortly.";
    return sendOrEditMessage(bot, chatId, errorText, { inline_keyboard: [[{ text: t(lang, "common_back"), callback_data: "service:virtual_numbers" }]] }, options.messageId, "sendVirtualNumbersCountriesMenu.error");
  }
}

async function sendVirtualNumberCountryDetails(bot, chatId, user, appName, countryId, pageIndex, options = {}) {
  const lang = getUserLang(user);

  try {
    const catalog = await getGrizzlyVirtualNumberCatalog(appName, { baseMarkup: options.baseMarkup });
    const country = catalog.countries.find((item) => item.id === String(countryId));

    if (!country) {
      return sendVirtualNumbersCountriesMenu(bot, chatId, user, appName, pageIndex, options);
    }

    return sendOrEditMessage(bot, chatId, buildVirtualNumberCountryDetailsText(lang, appName, country), getVirtualNumberCountryDetailsKeyboard(appName, country.id, pageIndex, lang), options.messageId, "sendVirtualNumberCountryDetails");
  } catch (error) {
    logBotError("sendVirtualNumberCountryDetails", error, { appName, countryId, userId: user?.userId });
    return sendVirtualNumbersCountriesMenu(bot, chatId, user, appName, pageIndex, options);
  }
}

function getSocialBoostLabel(lang, item) {
  return lang === "ar" ? item.label_ar : item.label_en;
}

function getSocialBoostServiceName(lang, serviceInfo, cached) {
  return lang === "ar" ? cached?.nameAr || serviceInfo.service.name_ar : cached?.nameEn || serviceInfo.service.name_en;
}

function getSocialBoostFallback(lang, key) {
  if (key === "socialBoost_drop_default") return "0%";
  return lang === "ar" ? "غير معروف" : "Unknown";
}

function getSocialBoostMetricValue(lang, value, fallbackKey = "socialBoost_unknown") {
  if (value === null || value === undefined || value === "") return getSocialBoostFallback(lang, fallbackKey);
  return String(value);
}

function getSocialBoostQuality(lang, cached) {
  const mapAr = { high: "عالية", medium: "متوسطة", low: "منخفضة", fast: "سريعة" };
  const mapEn = { high: "High", medium: "Medium", low: "Low", fast: "Fast" };
  const map = lang === "ar" ? mapAr : mapEn;
  return map[cached?.quality] || map.medium;
}

function getSocialBoostRefill(lang, cached) {
  const yes = lang === "ar" ? "متاح" : "Available";
  const no = lang === "ar" ? "غير متاح" : "Unavailable";
  if (cached?.refill === true) return yes;
  if (cached?.refill === false) return no;
  if (cached?.refillStatus === "available") return yes;
  if (cached?.refillStatus === "unavailable") return no;
  return getSocialBoostMetricValue(lang, cached?.refillStatus);
}

function buildSocialBoostPlatformsText(lang) {
  if (lang === "ar") {
    return [
      "🔴 خدمة الرشق لجميع منصات التواصل الاجتماعي",
      "•────────────•",
      "✅ تساعدك في زيادة متابعين وتفاعلات صفحتك",
      "✅ خدمات متابعين، لايكات، مشاهدات",
      "✅ أسعار مناسبة وتفاوت حسب الجودة والسرعة",
      "•────────────•",
      "“ 🧑‍🎤 الرجاء اختيار البرنامج المراد الرشق منه: 🔴 ”",
    ].join("\n");
  }
  return [
    "🔴 Boost service for all social platforms",
    "•────────────•",
    "✅ Grow followers and engagement quickly",
    "✅ Followers, likes and views services",
    "✅ Fair pricing by quality and speed",
    "•────────────•",
    "“ 🧑‍🎤 Choose the app you want to boost: 🔴 ”",
  ].join("\n");
}

function buildSocialBoostCategoriesText(lang, platform) {
  if (lang === "ar") {
    return buildCard(
      "━━━━━━━━━━━━━━━━━━━━",
      "♦️ ❨ نـوع الـخـدمـــة الـمـطـلـوبـــة ❩ ♦️",
      [
        "💡 تختلف الخدمات المتاحة حسب المنصة المختارة.",
        "💡 نوفر زيادة للمتابعين، المشاهدات، والتفاعلات.",
        "💡 اختر نوع التفاعل الذي ترغب بإضافته لحسابك.",
      ],
      "⬇️ يرجى تحديد نوع الخدمة من القائمة أدناه ⬇️"
    );
  }
  return buildCard(
    "━━━━━━━━━━━━━━━━━━━━",
    "♦️ ❨ REQUIRED SERVICE TYPE ❩ ♦️",
    [
      "💡 Available services vary by selected platform.",
      "💡 We provide followers, views, and engagement boosts.",
      "💡 Choose the interaction type you need for your account.",
    ],
    "⬇️ Please select the service type below ⬇️"
  );
}

function buildSocialBoostServicesText(lang, platform, category) {
  if (lang === "ar") {
    return buildCard(
      "━━━━━━━━━━━━━━━━━━━",
      "♦️ ❨ جـــودة الـخـدمـــة والأسـعـــار ❩ ♦️",
      [
        "💡 باقات بضمان تعويض النقص وأخرى بدون ضمان.",
        "💡 الجودة العالية تضمن استقرار وسرعة التنفيذ.",
        "💡 السعر الموضح في الأزرار هو لكل 1 تفاعل.",
      ],
      "⬇️ يرجى اختيار جودة الخدمة المناسبة لميزانيتك ⬇️"
    );
  }
  return buildCard(
    "━━━━━━━━━━━━━━━━━━━",
    "♦️ ❨ SERVICE QUALITY & PRICING ❩ ♦️",
    [
      "💡 Some packages include refill warranty and some do not.",
      "💡 Higher quality improves stability and delivery speed.",
      "💡 Price shown in buttons is for each 1 interaction.",
    ],
    "⬇️ Please select the quality tier for your budget ⬇️"
  );
}

function buildSocialBoostDetailText(lang, payload) {
  if (lang === "ar") {
    return buildCard(
      "━━━━━━━━━━━━━━━━━━━",
      "♦️ ❨ تـفـاصـيـــل الـطـلـــب والـرابـــط ❩ ♦️",
      [
        `📌 الخدمة: ${escapeHtml(payload.serviceName)} | 💎 الجودة: ${escapeHtml(payload.quality)}`,
        `💰 السعر: ${escapeHtml(payload.pricePerOne)} لكل 1 | 🛑 الحد الأدنى: ${escapeHtml(String(payload.min))}`,
        "💡 تأكد أن الحساب (عام) وليس (خاص/Private).",
      ],
      "⬇️ يرجى أرسال رابط حسابك ⬇️"
    );
  }
  return buildCard(
    "━━━━━━━━━━━━━━━━━━━",
    "♦️ ❨ ORDER DETAILS & LINK ❩ ♦️",
    [
      `📌 Service: ${escapeHtml(payload.serviceName)} | 💎 Quality: ${escapeHtml(payload.quality)}`,
      `💰 Price: ${escapeHtml(payload.pricePerOne)} per 1 | 🛑 Min: ${escapeHtml(String(payload.min))}`,
      "💡 Make sure the account is Public (not Private).",
    ],
    "⬇️ Please send your account link ⬇️"
  );
}

function explainSmmError(rawError, lang = "ar") {
  const cleaned = sanitizePublicSmmText(rawError, "");
  const err = String(rawError || "").toLowerCase();
  if (err.includes("not enough balance") || err.includes("insufficient balance") || err.includes("low balance")) {
    return lang === "ar"
      ? "❌ تعذر تنفيذ الطلب حالياً على هذا السيرفر، يرجى المحاولة لاحقاً أو تجربة السيرفر الآخر."
      : "❌ Order could not be processed on this server right now. Please try the other server or retry later.";
  }
  if (err.includes("incorrect service") || err.includes("service not found") || err.includes("disabled")) {
    return lang === "ar"
      ? "❌ الخدمة غير متوفرة أو متوقفة حالياً على هذا السيرفر."
      : "❌ This service is currently unavailable on this server.";
  }
  if (err.includes("min") || err.includes("max") || err.includes("quantity")) {
    return lang === "ar"
      ? "❌ العدد المطلوب غير متوافق مع حدود الخدمة الحالية."
      : "❌ The requested quantity does not match this service's limits.";
  }
  if (err.includes("link") || err.includes("url")) {
    return lang === "ar"
      ? "❌ الرابط غير صالح أو الحساب/المنشور خاص (Private)."
      : "❌ Invalid link or private account/post.";
  }
  if (err.includes("missing_env") || err.includes("key")) {
    return lang === "ar"
      ? "❌ هذا السيرفر غير مهيأ حالياً، يرجى اختيار السيرفر الآخر أو المحاولة لاحقاً."
      : "❌ This server is temporarily unavailable. Please try again later.";
  }
  return lang === "ar"
    ? `❌ تعذر تنفيذ الطلب حالياً، يرجى المحاولة مرة أخرى${cleaned && cleaned.length < 40 && !/error|socket|timeout|http/i.test(cleaned) ? ` (${escapeHtml(cleaned)})` : "."}`
    : "❌ Order could not be completed right now. Please try again.";
}

async function sendSocialBoostServersMenu(bot, chatId, user, options = {}) {
  const lang = getUserLang(user);
  const appStore = options.appStore || null;
  const servers = getSmmServersCatalog(appStore, lang);

  const text = lang === "ar"
    ? [
        "💠  𝐓 𝐨 𝐩 𝐒 𝐈 𝐌  💠",
        "━━━━━━━━━━━━━━━━━━",
        "♦️ ❨ دعـــم وتـكـبـيـر الـحـسـابـات ❩ ♦️",
        "💡 اختر السيرفر المناسب لعرض المنصات والخدمات:",
        "1️⃣ <b>سيرفر 1</b> — سريع ومتنوع",
        "2️⃣ <b>سيرفر 2</b> — شامل وبخيارات ضمان متعددة",
        "━━━━━━━━━━━━━━━━━━",
        "⬇️ <b>يرجى اختيار السيرفر من القائمة أدناه:</b>",
      ].join("\n")
    : [
        "💠  𝐓 𝐨 𝐩 𝐒 𝐈 𝐌  💠",
        "━━━━━━━━━━━━━━━━━━",
        "♦️ ❨ SOCIAL ACCOUNT BOOST ❩ ♦️",
        "💡 Choose a server to browse available platforms:",
        "1️⃣ <b>Server 1</b>",
        "2️⃣ <b>Server 2</b>",
        "━━━━━━━━━━━━━━━━━━",
        "⬇️ <b>Please select a server below:</b>",
      ].join("\n");

  return sendOrEditMessage(
    bot,
    chatId,
    text,
    getSocialBoostServersKeyboard(servers, lang),
    options.messageId,
    "sendSocialBoostServersMenu"
  );
}

async function sendSocialBoostMenu(bot, chatId, user, options = {}) {
  const lang = getUserLang(user);
  const appStore = options.appStore || null;
  let requestedServer = normalizeSmmServerKey(options.serverKey);
  const servers = getSmmServersCatalog(appStore, lang);

  if (!requestedServer) {
    if (servers.length <= 1) {
      requestedServer = servers[0]?.key || "s1";
    } else {
      return sendSocialBoostServersMenu(bot, chatId, user, options);
    }
  }

  const serverLabel = getSmmServerLabel(requestedServer, lang);
  const platforms = getSmmPlatformsCatalog(appStore, lang, requestedServer);

  if (!platforms.length) {
    const emptyText = lang === "ar"
      ? [
          `🚀 <b>قسم رشق التطبيقات — ${escapeHtml(serverLabel)}</b>`,
          "━━━━━━━━━━━━━━━━━━━",
          "⚠️ لا توجد خدمات متاحة على هذا السيرفر حالياً.",
          "💡 يرجى المحاولة بعد قليل أو مزامنة الخدمات من لوحة الإدارة.",
        ].join("\n")
      : `🚀 <b>Social Boost — ${escapeHtml(serverLabel)}</b>\n\nNo services are available on this server right now.`;

    const keyboard = { inline_keyboard: [] };
    if (isAdminUser(user?.userId)) {
      keyboard.inline_keyboard.push([
        { text: "🔄 مزامنة الخدمات الآن", callback_data: "admin:smm_sync_now", style: "success" },
        { text: "✍️ إضافة خدمة يدوياً", callback_data: "admin:smm_manual_add" },
      ]);
      keyboard.inline_keyboard.push([
        { text: "⚙️ إدارة الرشق", callback_data: "admin:hub:smm" },
      ]);
    }
    keyboard.inline_keyboard.push([
      {
        text: servers.length > 1
          ? (lang === "ar" ? "🔙 اختيار السيرفر" : "🔙 Select Server")
          : (lang === "ar" ? "🔙 رجوع" : "🔙 Back"),
        callback_data: servers.length > 1 ? "service:social_boost" : "menu:digital_hub",
      },
      { text: lang === "ar" ? "🏠 الرئيسية" : "🏠 Main", callback_data: "menu:main" },
    ]);
    return sendOrEditMessage(bot, chatId, emptyText, keyboard, options.messageId, "sendSocialBoostMenu.empty");
  }

  const cardText = [
    buildVaultxServiceCard(lang, "social_boost"),
    `🖥️ <b>${lang === "ar" ? "السيرفر المحدد:" : "Selected Server:"}</b> ${escapeHtml(serverLabel)}`,
  ].join("\n");

  return sendOrEditMessage(
    bot,
    chatId,
    cardText,
    getSocialBoostPlatformsKeyboard(platforms, lang, requestedServer),
    options.messageId,
    "sendSocialBoostMenu"
  );
}

async function sendSocialBoostCategoriesMenu(bot, chatId, user, platformKey, options = {}) {
  const lang = getUserLang(user);
  const appStore = options.appStore || null;
  const serverKey = normalizeSmmServerKey(options.serverKey) || "s1";
  const serverLabel = getSmmServerLabel(serverKey, lang);
  const platDef = getPlatformDef(platformKey);
  const categories = getSmmCategoriesForPlatform(appStore, platformKey, lang, serverKey);
  const totalInPlat = categories.reduce((sum, c) => sum + Number(c.count || 0), 0);

  if (!categories.length) {
    return sendOrEditMessage(
      bot,
      chatId,
      lang === "ar"
        ? `${platDef.icon} <b>${escapeHtml(platDef.label_ar)}</b> (${escapeHtml(serverLabel)})\n\n⚠️ لا توجد خدمات نشطة لهذه المنصة على هذا السيرفر حالياً.`
        : `${platDef.icon} <b>${escapeHtml(platDef.label_en)}</b> (${escapeHtml(serverLabel)})\n\nNo active services right now.`,
      {
        inline_keyboard: [
          [{ text: lang === "ar" ? "🔙 رجوع للمنصات" : "🔙 Back to Platforms", callback_data: `sb:v:${serverKey}` }],
        ],
      },
      options.messageId,
      "sendSocialBoostCategoriesMenu.empty"
    );
  }

  const withAll = [...categories];
  if (categories.length > 1) {
    withAll.push({
      key: "all",
      icon: "🚀",
      label_ar: "جميع الخدمات",
      label_en: "All Services",
      name: lang === "ar" ? "جميع الخدمات" : "All Services",
      count: totalInPlat,
    });
  }

  const updatedPlatform = {
    key: platDef.key,
    icon: platDef.icon,
    label_ar: platDef.label_ar,
    label_en: platDef.label_en,
    categories: withAll,
  };

  const header = lang === "ar"
    ? [
        `${platDef.icon} <b>تبويبات رشق ${escapeHtml(platDef.label_ar)}</b>`,
        `🖥️ <b>السيرفر:</b> ${escapeHtml(serverLabel)}`,
        "━━━━━━━━━━━━━━━━━━━",
        `📦 إجمالي الخدمات المتوفرة: <code>${totalInPlat}</code> خدمة`,
        "💡 اختر الفئة المطلوبة لعرض الخدمات والأسعار:",
      ].join("\n")
    : `${platDef.icon} <b>${escapeHtml(platDef.label_en)} Categories</b>\n🖥️ <b>Server:</b> ${escapeHtml(serverLabel)}\n━━━━━━━━━━━━━━━━━━━\n📦 Total Services: <code>${totalInPlat}</code>\n💡 Select a category tab:`;

  return sendOrEditMessage(
    bot,
    chatId,
    header,
    getSocialBoostCategoriesKeyboard(updatedPlatform, lang, serverKey),
    options.messageId,
    "sendSocialBoostCategoriesMenu"
  );
}

async function sendSocialBoostServicesMenu(bot, chatId, user, platformKey, categoryKey, options = {}) {
  const lang = getUserLang(user);
  const appStore = options.appStore || null;
  const serverKey = normalizeSmmServerKey(options.serverKey) || "s1";
  const serverLabel = getSmmServerLabel(serverKey, lang);
  const platDef = getPlatformDef(platformKey);
  const catDef = categoryKey === "all"
    ? { key: "all", icon: "🚀", label_ar: "جميع الخدمات", label_en: "All Services" }
    : getCategoryDef(categoryKey);

  const availableServices = categoryKey === "all"
    ? getCachedSmmServices(appStore)
        .filter((s) => s.platformKey === platformKey && s.serverKey === serverKey)
        .sort((a, b) => {
          if (Boolean(a.isManual) !== Boolean(b.isManual)) return a.isManual ? -1 : 1;
          return Number(a.pricePer1000Rub || 0) - Number(b.pricePer1000Rub || 0);
        })
    : getCachedSmmServicesByCategory(platformKey, categoryKey, appStore, serverKey);

  if (!availableServices.length) {
    const emptyText = lang === "ar"
      ? "⚠️ لا توجد خدمات مضافة لهذه الفئة حالياً."
      : "No services are configured for this category yet.";
    return sendOrEditMessage(
      bot,
      chatId,
      emptyText,
      {
        inline_keyboard: [
          [{ text: lang === "ar" ? "🔙 رجوع للفئات" : "🔙 Back", callback_data: `sb:p:${serverKey}:${platformKey}` }],
          [{ text: lang === "ar" ? "🏠 الرئيسية" : "🏠 Main", callback_data: "menu:main" }],
        ],
      },
      options.messageId,
      "sendSocialBoostServicesMenu.empty"
    );
  }

  const PAGE_SIZE = 8;
  const currentPage = Math.max(1, Number(options.page || 1));
  const totalPages = Math.ceil(availableServices.length / PAGE_SIZE) || 1;
  const safePage = Math.min(currentPage, totalPages);
  const pageServices = availableServices.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const serviceButtons = pageServices.map((s) => {
    const rawLabel = lang === "ar" ? (s.publicNameAr || s.nameAr || s.name) : (s.publicNameEn || s.nameEn || s.name);
    const shortTitle = sanitizePublicSmmText(rawLabel, lang === "ar" ? "خدمة رشق" : "Boost Service").replace(/\s+/g, " ").trim().slice(0, 36);
    const badge = s.isManual ? "⭐" : "🔹";
    const refillTag = s.refill ? " ♻️" : "";
    const priceTag = `${s.sellUsdFormatted || formatUsdPrice(s.sellUsdPer1000)}/1k`;
    return {
      text: `${badge} ${shortTitle}${refillTag} • ${priceTag}`,
      callback_data: `sb:s:${serverKey}:${s.serviceId}`,
    };
  });

  const header = lang === "ar"
    ? [
        `${platDef.icon} <b>${escapeHtml(platDef.label_ar)} — ${catDef.icon} ${escapeHtml(catDef.label_ar)}</b>`,
        `🖥️ <b>السيرفر:</b> ${escapeHtml(serverLabel)}`,
        "━━━━━━━━━━━━━━━━━━━",
        `📊 عدد الخدمات: <code>${availableServices.length}</code> | صفحة <code>${safePage}/${totalPages}</code>`,
        "💡 السعر الظاهر لكل <b>1,000</b> (♻️ = ضمان تعويض | ⭐ = خدمة خاصة).",
      ].join("\n")
    : `${platDef.icon} <b>${escapeHtml(platDef.label_en)} — ${escapeHtml(catDef.label_en)}</b>\n🖥️ <b>Server:</b> ${escapeHtml(serverLabel)}\n━━━━━━━━━━━━━━━━━━━\n📊 Services: <code>${availableServices.length}</code> | Page <code>${safePage}/${totalPages}</code>\n💡 Price shown per <b>1,000</b> (♻️ = Refill).`;

  const pagination = totalPages > 1 ? { currentPage: safePage, totalPages } : null;

  return sendOrEditMessage(
    bot,
    chatId,
    header,
    getSocialBoostServicesKeyboard(serviceButtons, platformKey, categoryKey, lang, pagination, serverKey),
    options.messageId,
    "sendSocialBoostServicesMenu"
  );
}

async function sendSocialBoostServiceDetails(bot, chatId, user, platformKey, categoryKey, serviceId, options = {}) {
  const lang = getUserLang(user);
  const appStore = options.appStore || null;
  const cached = getCachedSmmServiceById(serviceId, appStore);
  const requestedSrv = normalizeSmmServerKey(options.serverKey);

  if (!cached) {
    const fallbackBack = platformKey && requestedSrv
      ? `sb:p:${requestedSrv}:${platformKey}`
      : requestedSrv
        ? `sb:v:${requestedSrv}`
        : "service:social_boost";
    return sendOrEditMessage(
      bot,
      chatId,
      lang === "ar" ? "⚠️ هذه الخدمة لم تعد متاحة حالياً." : "Service is unavailable right now.",
      { inline_keyboard: [[{ text: lang === "ar" ? "🔙 رجوع" : "🔙 Back", callback_data: fallbackBack }]] },
      options.messageId,
      "sendSocialBoostServiceDetails.error"
    );
  }

  const serverKey = requestedSrv || normalizeSmmServerKey(cached.serverKey) || "s1";
  const serverLabel = getSmmServerLabel(serverKey, lang);
  const resolvedPlatformKey = platformKey || cached.platformKey || "telegram";
  const resolvedCategoryKey = categoryKey || cached.categoryKey || "members";
  const serviceName = sanitizePublicSmmText(
    lang === "ar" ? (cached.publicNameAr || cached.nameAr || cached.name) : (cached.publicNameEn || cached.nameEn || cached.name),
    lang === "ar" ? "خدمة رشق" : "Boost Service"
  );
  const sellUsdPer1000Num = Number(cached.sellUsdPer1000 || 0);
  const pricePer1000Usd = formatUsdPrice(sellUsdPer1000Num);
  const pricePerUnitUsd = formatUsdPrice(sellUsdPer1000Num / 1000);
  const refillText = getSocialBoostRefill(lang, cached);
  const qualityText = getSocialBoostQuality(lang, cached);
  const etaInfo = resolveServiceEstimatedTime(cached, lang);
  const estimatedTime = etaInfo.text;
  const safeDescription = sanitizePublicSmmText(cached.publicDescription || cached.description || "", "");

  setUserState(user.userId, "SMM_AWAIT_LINK", {
    serverKey,
    platformKey: resolvedPlatformKey,
    categoryKey: resolvedCategoryKey,
    serviceId: String(cached.serviceId),
    promptMessageId: options.messageId || null,
  });

  const text = lang === "ar"
    ? [
        `${cached.platformIcon || "🚀"} <b>${escapeHtml(serviceName)}</b>`,
        "━━━━━━━━━━━━━━━━━━━",
        `🖥️ <b>السيرفر:</b> ${escapeHtml(serverLabel)}`,
        `🆔 <b>رقم الخدمة:</b> <code>#${escapeHtml(cached.serviceId)}</code>${cached.isManual ? " (⭐ خدمة مخصصة)" : ""}`,
        `📂 <b>التبويب:</b> ${escapeHtml(cached.platformLabelAr)} ⬅️ ${escapeHtml(cached.categoryLabelAr)}`,
        `💰 <b>السعر لكل 1,000:</b> <code>${pricePer1000Usd} USD</code>`,
        `💵 <b>سعر الوحدة (1):</b> <code>${pricePerUnitUsd}</code>`,
        `📏 <b>الحد الأدنى / الأقصى:</b> <code>${cached.min}</code> - <code>${cached.max}</code>`,
        `⏱ <b>الوقت المقدر لإتمام الخدمة:</b> ${escapeHtml(estimatedTime)}`,
        `♻️ <b>التعويض (Refill):</b> ${escapeHtml(refillText)} | 🛡 <b>الجودة:</b> ${escapeHtml(qualityText)}`,
        ...(safeDescription ? [`📝 <b>ملاحظات:</b> ${escapeHtml(safeDescription.slice(0, 180))}`] : []),
        "━━━━━━━━━━━━━━━━━━━",
        "⬇️ <b>أرسل الآن رابط الحساب أو القناة أو المنشور (تأكد أنه عام Public):</b>",
        "<i>أو أرسل Cancel للإلغاء</i>",
      ].join("\n")
    : [
        `${cached.platformIcon || "🚀"} <b>${escapeHtml(serviceName)}</b>`,
        "━━━━━━━━━━━━━━━━━━━",
        `🖥️ <b>Server:</b> ${escapeHtml(serverLabel)}`,
        `🆔 <b>Service ID:</b> <code>#${escapeHtml(cached.serviceId)}</code>`,
        `💰 <b>Price / 1,000:</b> <code>${pricePer1000Usd} USD</code>`,
        `💵 <b>Unit Price (1):</b> <code>${pricePerUnitUsd}</code>`,
        `📏 <b>Min / Max:</b> <code>${cached.min}</code> - <code>${cached.max}</code>`,
        `⏱ <b>Estimated Time:</b> ${escapeHtml(estimatedTime)}`,
        `♻️ <b>Refill:</b> ${escapeHtml(refillText)} | 🛡 <b>Quality:</b> ${escapeHtml(qualityText)}`,
        ...(safeDescription ? [`📝 <b>Notes:</b> ${escapeHtml(safeDescription.slice(0, 180))}`] : []),
        "━━━━━━━━━━━━━━━━━━━",
        "⬇️ <b>Send your public account / post link now:</b>",
        "<i>Or send Cancel to abort</i>",
      ].join("\n");

  return sendOrEditMessage(
    bot,
    chatId,
    text,
    getSocialBoostServiceDetailsKeyboard([], `sb:c:${serverKey}:${resolvedPlatformKey}:${resolvedCategoryKey}`, lang),
    options.messageId,
    "sendSocialBoostServiceDetails"
  );
}

async function sendSocialBoostSearchResults(bot, chatId, user, queryText, options = {}) {
  const lang = getUserLang(user);
  const appStore = options.appStore || null;
  const serverKey = normalizeSmmServerKey(options.serverKey) || null;
  const results = searchSmmServices(queryText, appStore, 12, serverKey);

  if (!results.length) {
    return safeTelegramCall("sendSocialBoostSearchResults.empty", () =>
      bot.sendMessage(
        chatId,
        lang === "ar"
          ? `🔍 لم يتم العثور على خدمات مطابقة لـ <b>${escapeHtml(queryText)}</b>.\nأرسل كلمة أخرى (مثل: <code>تيليجرام أعضاء</code> أو <code>لايكات</code> أو رقم الخدمة):`
          : `🔍 No services matched <b>${escapeHtml(queryText)}</b>. Try another keyword:`,
        {
          parse_mode: "HTML",
          reply_markup: {
            inline_keyboard: [[{ text: lang === "ar" ? "🔙 رجوع" : "🔙 Back", callback_data: serverKey ? `sb:v:${serverKey}` : "service:social_boost" }]],
          },
        }
      )
    );
  }

  clearUserState(user.userId);
  const rows = results.map((s) => {
    const srvKey = normalizeSmmServerKey(s.serverKey) || serverKey || "s1";
    const srvTag = getSmmServerLabel(srvKey, lang);
    const label = sanitizePublicSmmText(lang === "ar" ? (s.publicNameAr || s.nameAr) : (s.publicNameEn || s.nameEn), lang === "ar" ? "خدمة رشق" : "Boost Service");
    return [{
      text: `${s.platformIcon || "🔹"} ${label.slice(0, 28)} (${srvTag}) • ${s.sellUsdFormatted || formatUsdPrice(s.sellUsdPer1000)}/1k`,
      callback_data: `sb:s:${srvKey}:${s.serviceId}`,
    }];
  });
  rows.push([
    { text: lang === "ar" ? "🔍 بحث جديد" : "🔍 New Search", callback_data: serverKey ? `sb:sq:${serverKey}` : "sb:search" },
    { text: lang === "ar" ? "🔙 رجوع" : "🔙 Back", callback_data: serverKey ? `sb:v:${serverKey}` : "service:social_boost" },
  ]);

  return safeTelegramCall("sendSocialBoostSearchResults.list", () =>
    bot.sendMessage(
      chatId,
      lang === "ar"
        ? `🔍 <b>نتائج البحث عن:</b> <code>${escapeHtml(queryText)}</code> (${results.length})`
        : `🔍 <b>Search results for:</b> <code>${escapeHtml(queryText)}</code> (${results.length})`,
      { parse_mode: "HTML", reply_markup: { inline_keyboard: rows } }
    )
  );
}

function isValidBoostLink(value) {
  const text = String(value || "").trim();
  if (!text || text.length < 2) return false;
  return /^https?:\/\/\S+$/i.test(text) || /^@?[\w.-]{3,}$/i.test(text) || /^(t\.me|instagram\.com|tiktok\.com|youtube\.com|facebook\.com|x\.com|twitter\.com)\/\S+$/i.test(text);
}

function buildAwaitQuantityText(lang, payload) {
  if (lang === "ar") {
    return [
      `🖥️ <b>السيرفر:</b> ${escapeHtml(payload.serverLabel || "سيرفر 2")}`,
      `🔗 <b>الرابط:</b> <code>${escapeHtml(payload.link)}</code>`,
      `⏱ <b>الوقت المقدر لإتمام الخدمة:</b> ${escapeHtml(payload.estimatedTime || "غير محدد حالياً")}`,
      "",
      `🪴 يرجى إرسال الكمية المطلوبة (أقل عدد: <code>${payload.min}</code> | أقصى عدد: <code>${payload.max}</code>)`,
      `💰 السعر لكل 1,000: <code>${escapeHtml(payload.pricePer1000)} USD</code>`,
      `💵 سعر الوحدة: <code>${escapeHtml(payload.unitPrice)}</code>`,
    ].join("\n");
  }

  return [
    `🖥️ <b>Server:</b> ${escapeHtml(payload.serverLabel || "Server 2")}`,
    `🔗 <b>Link:</b> <code>${escapeHtml(payload.link)}</code>`,
    `⏱ <b>Estimated Time:</b> ${escapeHtml(payload.estimatedTime || "Not specified currently")}`,
    "",
    `🪴 Send quantity (Min <code>${payload.min}</code> | Max <code>${payload.max}</code>)`,
    `💰 Price / 1,000: <code>${escapeHtml(payload.pricePer1000)} USD</code>`,
    `💵 Unit Price: <code>${escapeHtml(payload.unitPrice)}</code>`,
  ].join("\n");
}

function buildExecutionText(lang, payload) {
  if (lang === "ar") {
    return [
      "📋 <b>ملخص عملية الرشق:</b>",
      "━━━━━━━━━━━━━━━━━━━",
      `🖥️ <b>السيرفر:</b> ${escapeHtml(payload.serverLabel || "سيرفر 2")}`,
      `🕵🏻 <b>الخدمة:</b> ${escapeHtml(payload.serviceName)}`,
      `🔗 <b>الرابط:</b> <code>${escapeHtml(payload.link)}</code>`,
      `📗 <b>الكمية:</b> <code>${payload.quantity}</code>`,
      `⏱ <b>الوقت المقدر:</b> ${escapeHtml(payload.estimatedTime || "غير محدد حالياً")}`,
      `♻️ <b>الضمان:</b> ${escapeHtml(payload.refill)}`,
      `💰 <b>التكلفة:</b> <code>${escapeHtml(payload.total)} USD</code>`,
      `💳 <b>رصيدك قبل:</b> <code>${escapeHtml(payload.currentBalance)}</code>`,
      `🏆 <b>رصيدك بعد:</b> <code>${escapeHtml(payload.afterBalance)}</code>`,
      "",
      payload.statusLine,
    ].join("\n");
  }

  return [
    "📋 <b>Order summary:</b>",
    "━━━━━━━━━━━━━━━━━━━",
    `🖥️ <b>Server:</b> ${escapeHtml(payload.serverLabel || "Server 2")}`,
    `🕵🏻 <b>Service:</b> ${escapeHtml(payload.serviceName)}`,
    `🔗 <b>Link:</b> <code>${escapeHtml(payload.link)}</code>`,
    `📗 <b>Quantity:</b> <code>${payload.quantity}</code>`,
    `⏱ <b>Estimated Time:</b> ${escapeHtml(payload.estimatedTime || "Not specified currently")}`,
    `♻️ <b>Refill:</b> ${escapeHtml(payload.refill)}`,
    `💰 <b>Total:</b> <code>${escapeHtml(payload.total)} USD</code>`,
    `💳 <b>Before:</b> <code>${escapeHtml(payload.currentBalance)}</code>`,
    `🏆 <b>After:</b> <code>${escapeHtml(payload.afterBalance)}</code>`,
    "",
    payload.statusLine,
  ].join("\n");
}

function buildOrderSuccessReceipt(lang, payload) {
  const displayOrderId = formatBoostOrderDisplayId(payload.displayOrderId || payload.internalOrderId);
  const sectionText = payload.sectionText || "";
  if (lang === "ar") {
    const qtyText = payload.quantityFormatted || formatQuantityWithUnitAr(payload.quantity, payload.categoryKey, payload.categoryLabel, payload.serviceName);
    const etaLine = payload.estimatedTimeFromProvider && payload.estimatedTime && payload.estimatedTime !== "غير محدد حالياً"
      ? `${payload.estimatedTime}`
      : (payload.estimatedTime || "غير محدد حالياً");
    const dateLine = payload.dateTimeStr || formatArabicDateTime(payload.createdAt || new Date());
    return [
      payload.manual ? "⏳ <b>تم استلام طلب الرشق بنجاح!</b>" : "✅ <b>تم تنفيذ طلب الرشق بنجاح!</b>",
      "━━━━━━━━━━━━━━━━━━━━",
      `🆔 <b>رقم الطلب:</b> <code>${escapeHtml(displayOrderId)}</code>`,
      `🖥 <b>السيرفر:</b> ${escapeHtml(payload.serverLabel)}`,
      ...(sectionText ? [`📂 <b>القسم:</b> ${escapeHtml(sectionText)}`] : []),
      `👑 <b>الخدمة:</b> ${escapeHtml(payload.serviceName)}`,
      `🔗 <b>الرابط / المعرف:</b> <code>${escapeHtml(payload.link)}</code>`,
      `📦 <b>الكمية:</b> ${escapeHtml(qtyText)}`,
      `💰 <b>السعر المخصوم:</b> <code>${escapeHtml(payload.total)} USD</code>`,
      `💳 <b>الرصيد المتبقي:</b> <code>${escapeHtml(payload.remainingBalance)} USD</code>`,
      `⏱ <b>الوقت المقدر للتنفيذ:</b> ${escapeHtml(etaLine)}`,
      `🗓 <b>التاريخ والوقت:</b> ${escapeHtml(dateLine)}`,
      `✅ <b>الحالة:</b> ${payload.manual ? "تم الاستلام وقيد المراجعة والتنفيذ" : "تم التنفيذ بنجاح وجارٍ المتابعة"}`,
      "━━━━━━━━━━━━━━━━━━━━",
      payload.manual
        ? "⏳ الطلب قيد المراجعة وسيتم التنفيذ في أقرب وقت."
        : "🚀 طلبك الآن قيد المعالجة لدى السيرفر ويمكنك متابعة حالته من الزر أدناه.",
    ].join("\n");
  }

  return [
    payload.manual ? "⏳ <b>Boost Order Received!</b>" : "✅ <b>Boost Order Completed!</b>",
    "━━━━━━━━━━━━━━━━━━━━",
    `🆔 <b>Order ID:</b> <code>${escapeHtml(displayOrderId)}</code>`,
    `🖥 <b>Server:</b> ${escapeHtml(payload.serverLabel)}`,
    ...(sectionText ? [`📂 <b>Section:</b> ${escapeHtml(sectionText)}`] : []),
    `👑 <b>Service:</b> ${escapeHtml(payload.serviceName)}`,
    `🔗 <b>Link / Target:</b> <code>${escapeHtml(payload.link)}</code>`,
    `📦 <b>Quantity:</b> ${escapeHtml(String(payload.quantity))}`,
    `💰 <b>Charged:</b> <code>${escapeHtml(payload.total)} USD</code>`,
    `💳 <b>Remaining Balance:</b> <code>${escapeHtml(payload.remainingBalance)} USD</code>`,
    `⏱ <b>Estimated Time:</b> ${escapeHtml(payload.estimatedTime || "Not specified currently")}`,
    "━━━━━━━━━━━━━━━━━━━━",
    payload.manual
      ? "⏳ Your request is queued for manual processing."
      : "🚀 Your order is now being processed on the server.",
  ].join("\n");
}

async function editOrSendOrderMessage(bot, chatId, targetMessageId, text, replyMarkup, tag) {
  if (targetMessageId) {
    try {
      await bot.editMessageText(text, {
        chat_id: chatId,
        message_id: targetMessageId,
        parse_mode: "HTML",
        disable_web_page_preview: true,
        reply_markup: replyMarkup,
      });
      return true;
    } catch (editErr) {
      const desc = String(editErr?.response?.body?.description || editErr?.message || "").toLowerCase();
      if (desc.includes("message is not modified")) {
        return true;
      }
      logBotError(`${tag}.editFallback`, editErr, { chatId, targetMessageId });
    }
  }
  await safeTelegramCall(tag, () =>
    bot.sendMessage(chatId, text, {
      parse_mode: "HTML",
      disable_web_page_preview: true,
      reply_markup: replyMarkup,
    })
  );
  return false;
}

async function handleSocialBoostTextInput(bot, msg, appStore) {
  try {
    const state = getUserState(msg.from.id);
    if (!state || !String(state.name || "").startsWith("SMM_AWAIT_")) {
      return false;
    }

    const user = appStore.getOrCreateUser(msg.from);
    const lang = getUserLang(user);
    const text = String(msg.text || "").trim();

    if (text.toLowerCase() === "cancel") {
      clearUserState(user.userId);
      await safeTelegramCall("handleSocialBoostTextInput.cancel", () =>
        bot.sendMessage(msg.chat.id, lang === "ar" ? "تم إلغاء العملية." : "Operation canceled.")
      );
      await sendSocialBoostServersMenu(bot, msg.chat.id, user, { appStore });
      return true;
    }

    if (state.name === "SMM_AWAIT_SEARCH") {
      await sendSocialBoostSearchResults(bot, msg.chat.id, user, text, {
        appStore,
        serverKey: state.serverKey || null,
      });
      return true;
    }

    if (state.name === "SMM_AWAIT_LINK") {
      if (!isValidBoostLink(text)) {
        await safeTelegramCall("handleSocialBoostTextInput.invalidLink", () =>
          bot.sendMessage(msg.chat.id, lang === "ar" ? "❌ الرابط غير صالح، أرسل رابطًا عامًا صحيحًا." : "❌ Invalid link. Send a valid public link.")
        );
        return true;
      }

      const cached = getCachedSmmServiceById(state.serviceId, appStore);
      const serverKey = normalizeSmmServerKey(state.serverKey) || normalizeSmmServerKey(cached?.serverKey) || "s1";
      const serverLabel = getSmmServerLabel(serverKey, lang);
      const estimatedTime = resolveServiceEstimatedTime(cached, lang).text;
      const min = Number(cached?.min || 10) || 10;
      const max = Number(cached?.max || 100000) || 100000;
      const sellUsdNum = Number(cached?.sellUsdPer1000 || 0);
      const unitPrice = formatUsdPrice(sellUsdNum / 1000);
      const pricePer1000 = formatUsdPrice(sellUsdNum);

      const sentPrompt = await safeTelegramCall("handleSocialBoostTextInput.awaitQty", () =>
        bot.sendMessage(
          msg.chat.id,
          buildAwaitQuantityText(lang, {
            serverLabel,
            link: text,
            min,
            max,
            unitPrice,
            pricePer1000,
            estimatedTime,
          }),
          {
            parse_mode: "HTML",
            reply_markup: {
              inline_keyboard: [
                [{ text: lang === "ar" ? "🔙 رجوع" : "🔙 Back", callback_data: `sb:c:${serverKey}:${state.platformKey}:${state.categoryKey}` }],
              ],
            },
          }
        )
      );

      setUserState(user.userId, "SMM_AWAIT_QUANTITY", {
        serverKey,
        platformKey: state.platformKey,
        categoryKey: state.categoryKey,
        serviceId: state.serviceId,
        link: text,
        promptMessageId: state.promptMessageId || null,
        orderMessageId: sentPrompt?.message_id || state.promptMessageId || null,
      });
      return true;
    }

    if (state.name === "SMM_AWAIT_QUANTITY") {
      if (!/^\d+$/.test(text)) {
        await safeTelegramCall("handleSocialBoostTextInput.invalidQtyType", () =>
          bot.sendMessage(msg.chat.id, lang === "ar" ? "❌ أرسل رقمًا صحيحًا فقط." : "❌ Send a valid integer only.")
        );
        return true;
      }

      const quantity = Number(text);
      const cached = getCachedSmmServiceById(state.serviceId, appStore);
      const targetMsgId = state.orderMessageId || state.promptMessageId || null;

      if (!cached) {
        clearUserState(user.userId);
        await editOrSendOrderMessage(
          bot,
          msg.chat.id,
          targetMsgId,
          lang === "ar" ? "⚠️ الخدمة غير متاحة الآن." : "Service is unavailable now.",
          { inline_keyboard: [[{ text: lang === "ar" ? "🔙 رجوع" : "🔙 Back", callback_data: "service:social_boost" }]] },
          "handleSocialBoostTextInput.missingService"
        );
        return true;
      }

      const serverKey = normalizeSmmServerKey(state.serverKey) || normalizeSmmServerKey(cached.serverKey) || "s1";
      const serverLabel = getSmmServerLabel(serverKey, lang);
      const initialEtaInfo = resolveServiceEstimatedTime(cached, lang);
      const estimatedTime = initialEtaInfo.text;

      const min = Number(cached.min || 1);
      const max = Number(cached.max || 100000);
      if (!Number.isFinite(quantity) || quantity < min || quantity > max) {
        await safeTelegramCall("handleSocialBoostTextInput.outOfRange", () =>
          bot.sendMessage(msg.chat.id, lang === "ar" ? `❌ العدد يجب أن يكون بين ${min} و ${max}.` : `❌ Quantity must be between ${min} and ${max}.`)
        );
        return true;
      }

      const total = Math.max(0.01, Number(((Number(cached.pricePer1000Rub || 0) / 1000) * quantity).toFixed(2)));
      const rubPerUsdPre = Math.max(1, Number(cached.rubPerUsd || RUB_PER_USD));
      const amountUsdPre = Math.max(0.01, Number((total / rubPerUsdPre).toFixed(2)));
      const currentUser = appStore.findUserById(user.userId);
      const currentBalanceUsd = getUserUsdBalance(currentUser);
      const currentBalance = Number((currentBalanceUsd * rubPerUsdPre).toFixed(2));
      const afterBalance = Number((currentBalance - total).toFixed(2));
      const serviceName = sanitizePublicSmmText(
        lang === "ar" ? (cached.publicNameAr || cached.nameAr || cached.name) : (cached.publicNameEn || cached.nameEn || cached.name),
        lang === "ar" ? "خدمة رشق" : "Boost Service"
      );
      const refill = getSocialBoostRefill(lang, cached);

      const totalUsdFormatted = formatUsdPrice(amountUsdPre);
      const balBeforeUsdFormatted = formatUserBalance(currentUser);
      const balAfterUsdFormatted = formatUsdPrice(Math.max(0, currentBalanceUsd - amountUsdPre));

      if (currentBalanceUsd + 0.0001 < amountUsdPre) {
        await editOrSendOrderMessage(
          bot,
          msg.chat.id,
          targetMsgId,
          buildExecutionText(lang, {
            serverLabel,
            serviceName,
            link: state.link,
            quantity,
            estimatedTime,
            refill,
            total: totalUsdFormatted,
            currentBalance: balBeforeUsdFormatted,
            afterBalance: balAfterUsdFormatted,
            statusLine: lang === "ar" ? "❌ للأسف لا يوجد لديك رصيد كافٍ 🥺" : "❌ Insufficient balance",
          }),
          { inline_keyboard: [[{ text: lang === "ar" ? "🔙 إلغاء" : "🔙 Cancel", callback_data: "social_boost:cancel" }]] },
          "handleSocialBoostTextInput.insufficient"
        );
        return true;
      }

      const order = await createSmmOrder({
        serviceId: state.serviceId,
        link: state.link,
        quantity,
        appStore,
        serverKey,
      });

      if (!order.success) {
        const errorReasonText = explainSmmError(order.error, lang);
        await editOrSendOrderMessage(
          bot,
          msg.chat.id,
          targetMsgId,
          buildExecutionText(lang, {
            serverLabel,
            serviceName,
            link: state.link,
            quantity,
            estimatedTime,
            refill,
            total: totalUsdFormatted,
            currentBalance: balBeforeUsdFormatted,
            afterBalance: balBeforeUsdFormatted,
            statusLine: errorReasonText,
          }),
          { inline_keyboard: [[{ text: lang === "ar" ? "🔙 إلغاء" : "🔙 Cancel", callback_data: "social_boost:cancel" }]] },
          "handleSocialBoostTextInput.providerError"
        );
        return true;
      }

      const smmCfg = appStore.getServiceSetting ? appStore.getServiceSetting("social_boost") : null;
      const rubPerUsd = Math.max(1, Number(cached.rubPerUsd || smmCfg?.exchangeRateRubPerUsd || process.env.RUB_PER_USD || 85));
      const amountUsdCharged = Math.max(0.01, Number((total / rubPerUsd).toFixed(2)));
      if (typeof appStore.spendUsdEquivalent === "function") {
        appStore.spendUsdEquivalent(user.userId, amountUsdCharged, rubPerUsd);
      } else {
        appStore.deductBalance(user.userId, total);
      }
      appStore.incrementTransactions(user.userId);
      const supplierCostUsd = Number((((Number(cached.costUsdPer1000 || 0) / 1000) * quantity)).toFixed(4));
      const supplierCostRub = Number((supplierCostUsd * rubPerUsd).toFixed(2));
      const profitRub = cached.isManual && cached.executionMode === "manual" && supplierCostUsd === 0
        ? total
        : Math.max(0, Number((total - supplierCostRub).toFixed(2)));
      if (profitRub > 0) {
        appStore.addProfit(profitRub);
      }

      const finalServerKey = order.serverKey || serverKey;
      const finalServerLabel = getSmmServerLabel(finalServerKey, lang);
      const finalServerLabelAr = getSmmServerLabel(finalServerKey, "ar");

      // Fetch real ETA from provider API if cache did not include one
      const liveEtaAr = await fetchLiveEstimatedTimeForService(
        { ...cached, serverKey: finalServerKey },
        appStore,
        "ar"
      );
      const liveEtaLang = lang === "en"
        ? {
            text: formatEstimatedTime(liveEtaAr.raw || cached.averageTime || "", "en"),
            fromProvider: liveEtaAr.fromProvider,
          }
        : liveEtaAr;
      const amountUsd = Math.max(0.01, Number((total / rubPerUsd).toFixed(2)));
      const nowDate = new Date();
      const platformLabelAr = cached.platformLabelAr || getPlatformDef(state.platformKey).label_ar || "تيليجرام";
      const categoryLabelAr = cached.categoryLabelAr || getCategoryDef(state.categoryKey).label_ar || "";
      const sectionPrefixAr = platformLabelAr.startsWith("خدمات") ? platformLabelAr : `خدمات ${platformLabelAr}`;
      const sectionTextAr = categoryLabelAr ? `${sectionPrefixAr} — ${categoryLabelAr}` : sectionPrefixAr;
      const sectionTextDisplay = lang === "ar"
        ? sectionTextAr
        : `${cached.platformLabelEn || getPlatformDef(state.platformKey).label_en || "Social"} — ${cached.categoryLabelEn || getCategoryDef(state.categoryKey).label_en || "Boost"}`;

      const tx = appStore.addTransaction({
        type: "social_boost_order",
        userId: user.userId,
        serviceKey: "social_boost",
        serverKey: finalServerKey,
        serverLabel: finalServerLabelAr,
        providerKey: String(order.providerId || "smm"),
        providerName: String(order.providerName || cached.providerName || ""),
        platformKey: state.platformKey,
        categoryKey: state.categoryKey,
        serviceId: String(state.serviceId),
        serviceName: String(serviceName),
        link: state.link,
        quantity,
        amount: total,
        amountUsd,
        profitRub,
        supplierCostUsd,
        estimatedTime: liveEtaAr.text,
        estimatedTimeFromProvider: liveEtaAr.fromProvider,
        providerOrderId: String(order.orderId || ""),
        status: order.manual ? "pending" : "completed",
      });

      const internalOrderId = String(tx?.id || order.orderId || `ORD-${Date.now().toString().slice(-6)}`);
      const displayOrderId = formatBoostOrderDisplayId(internalOrderId);
      const updated = appStore.findUserById(user.userId);
      clearUserState(user.userId);

      // Notify owner when manual service order is placed (private admin view may include server label & details)
      if (order.manual && ADMIN_ID && tx?.id) {
        safeTelegramCall("handleSocialBoostTextInput.notifyAdminManual", () =>
          bot.sendMessage(
            ADMIN_ID,
            [
              "🔔 <b>طلب رشق يدوي جديد بانتظار التنفيذ!</b>",
              "━━━━━━━━━━━━━━━━━━━",
              `👤 <b>العميل:</b> <code>${user.userId}</code> (${escapeHtml(user.firstName || user.username || "")})`,
              `🆔 <b>رقم الطلب:</b> <code>${escapeHtml(displayOrderId)}</code>`,
              `🖥️ <b>السيرفر:</b> ${escapeHtml(finalServerLabelAr)}`,
              `🕵🏻 <b>الخدمة:</b> ${escapeHtml(serviceName)}`,
              `🔗 <b>الرابط:</b> <code>${escapeHtml(state.link)}</code>`,
              `📗 <b>الكمية:</b> <code>${quantity}</code> | 💰 <b>المبلغ:</b> <code>$${amountUsd.toFixed(2)} USD</code>`,
            ].join("\n"),
            {
              parse_mode: "HTML",
              reply_markup: {
                inline_keyboard: [
                  [
                    { text: "✅ تم التنفيذ للعميل", callback_data: `admin:smm_ord_done:${tx.id}`, style: "success" },
                    { text: "❌ إلغاء واسترداد المبلغ", callback_data: `admin:smm_ord_refund:${tx.id}`, style: "danger" },
                  ],
                ],
              },
            }
          )
        ).catch(() => {});
      }

      const usdTotalText = `$${amountUsd.toFixed(2)}`;
      const usdRemainingText = formatUserBalance(updated);

      // Publish instant formatted notification to ACTIVATIONS_CHANNEL_ID (strict privacy masking, zero provider leaks)
      publishSocialBoostOrderSuccess(bot, {
        orderId: internalOrderId,
        serverKey: finalServerKey,
        serverLabel: finalServerLabelAr,
        platformLabel: platformLabelAr,
        categoryKey: state.categoryKey || cached.categoryKey || "",
        categoryLabel: categoryLabelAr,
        serviceName,
        quantity,
        amountRub: total,
        amountUsd,
        amountLabel: usdTotalText,
        estimatedTime: liveEtaAr.text,
        estimatedTimeFromProvider: liveEtaAr.fromProvider,
        userId: user.userId,
        link: state.link,
        createdAt: tx?.createdAt || nowDate,
        manual: Boolean(order.manual),
      }).catch(() => {});

      const receiptButtons = [];
      if (!order.manual && tx?.id) {
        const trackRow = [{ text: lang === "ar" ? "🔄 تحديث حالة الطلب" : "🔄 Check Status", callback_data: `sb:st:${tx.id}` }];
        if (cached.refill) {
          trackRow.push({ text: lang === "ar" ? "♻️ طلب تعويض" : "♻️ Refill", callback_data: `sb:rf:${tx.id}` });
        }
        receiptButtons.push(trackRow);
      }
      receiptButtons.push([
        { text: lang === "ar" ? "🛒 طلب جديد" : "🛒 New Order", callback_data: "service:social_boost" },
        { text: lang === "ar" ? "🏠 الرئيسية" : "🏠 Main", callback_data: "menu:main" },
      ]);

      // Edit the SAME order prompt message to show the full completion receipt
      await editOrSendOrderMessage(
        bot,
        msg.chat.id,
        targetMsgId,
        buildOrderSuccessReceipt(lang, {
          manual: Boolean(order.manual),
          internalOrderId,
          displayOrderId,
          serverLabel: finalServerLabel,
          sectionText: sectionTextDisplay,
          categoryKey: state.categoryKey || cached.categoryKey || "",
          categoryLabel: categoryLabelAr,
          serviceName,
          link: state.link,
          quantity,
          total: usdTotalText,
          amountUsd,
          remainingBalance: usdRemainingText,
          estimatedTime: liveEtaLang.text,
          estimatedTimeFromProvider: liveEtaLang.fromProvider,
          createdAt: tx?.createdAt || nowDate,
        }),
        { inline_keyboard: receiptButtons },
        "handleSocialBoostTextInput.success"
      );

      return true;
    }

    return false;
  } catch (error) {
    logBotError("handleSocialBoostTextInput", error, { userId: msg.from?.id });
    return false;
  }
}

async function sendProAccountsMenu(bot, chatId, user, options = {}) {
  const lang = getUserLang(user);
  const title = lang === "ar" ? "💎 حسابات Pro" : "💎 Pro Accounts";
  return sendOrEditMessage(bot, chatId, title, getProMainKeyboard(getArray(lang, "proAccounts_mainCategories"), lang), options.messageId, "sendProAccountsMenu");
}

async function sendProSubcategoryMenu(bot, chatId, user, subcategoryKey, options = {}) {
  const lang = getUserLang(user);
  const map = { ai: "proAccounts_ai", subscriptions: "proAccounts_subscriptions", verification: "proAccounts_verification" };
  const items = getArray(lang, map[subcategoryKey]);
  if (!items.length) return sendProAccountsMenu(bot, chatId, user, options);
  const title = lang === "ar" ? "💎 اختر القسم الفرعي" : "💎 Select Subcategory";
  return sendOrEditMessage(bot, chatId, title, getProSubcategoryKeyboard(items, subcategoryKey, lang), options.messageId, "sendProSubcategoryMenu");
}

async function sendSocialAccountsMenu(bot, chatId, user, options = {}) {
  const lang = getUserLang(user);
  return sendOrEditMessage(
    bot,
    chatId,
    buildVaultxServiceCard(lang, "social_accounts"),
    getSocialAccountsCategoriesKeyboard(getArray(lang, "socialAccounts_categories"), lang),
    options.messageId,
    "sendSocialAccountsMenu"
  );
}

async function sendSocialAccountsPlatformsMenu(bot, chatId, user, categoryKey, options = {}) {
  const lang = getUserLang(user);
  const title = lang === "ar" ? "👥 اختر المنصة" : "👥 Select Platform";
  return sendOrEditMessage(bot, chatId, title, getSocialAccountsPlatformsKeyboard(getArray(lang, "socialAccounts_platforms"), categoryKey, lang), options.messageId, "sendSocialAccountsPlatformsMenu");
}

async function sendServiceSelectionPlaceholder(bot, chatId, user, title, options = {}) {
  const lang = getUserLang(user);
  const text = [`<b>=== ${title} ===</b>`, "", t(lang, "common_placeholder_saved")].join("\n");
  const replyMarkup = { inline_keyboard: [[{ text: t(lang, "common_back"), callback_data: options.backCallback || "menu:digital_hub" }]] };

  if (options.messageId) {
    return safeTelegramCall("sendServiceSelectionPlaceholder.edit", () => bot.editMessageText(text, { chat_id: chatId, message_id: options.messageId, parse_mode: "HTML", reply_markup: replyMarkup }));
  }

  return safeTelegramCall("sendServiceSelectionPlaceholder.send", () => bot.sendMessage(chatId, text, { parse_mode: "HTML", reply_markup: replyMarkup }));
}

async function sendCloudServicesMenu(bot, chatId, user, options = {}) {
  const lang = getUserLang(user);
  return sendOrEditMessage(
    bot,
    chatId,
    buildVaultxServiceCard(lang, "cloud_services"),
    getCloudServicesKeyboard(getArray(lang, "cloudServices_items"), lang),
    options.messageId,
    "sendCloudServicesMenu"
  );
}

async function sendTemporaryEmailsMenu(bot, chatId, user, options = {}) {
  const lang = getUserLang(user);
  return sendOrEditMessage(
    bot,
    chatId,
    buildVaultxServiceCard(lang, "temporary_emails"),
    getTemporaryEmailsKeyboard(getArray(lang, "temporaryEmails_items"), lang),
    options.messageId,
    "sendTemporaryEmailsMenu"
  );
}

function buildMockTempEmailSession() {
  const token = Math.random().toString(36).slice(2, 8);
  const domains = ["1secmail.com", "vaultxmail.net", "tempmail.dev"];
  return { email: `test${token}@${domains[Math.floor(Math.random() * domains.length)]}`, refreshCount: 0, lastCode: null };
}

function buildTempEmailText(user, session, messages = []) {
  const lang = getUserLang(user);
  const lines = [`<b>${t(lang, "temporaryEmails_title")}</b>`, "", `${t(lang, "temporaryEmails_yourMail")} <code>${session.email}</code>`];
  if (messages.length) {
    lines.push("", `<b>${t(lang, "temporaryEmails_latest")}</b>`);
    for (const message of messages) {
      lines.push(`• From: ${message.from}`);
      lines.push(`• Subject: ${message.subject}`);
      lines.push(`• Code: <code>${message.code}</code>`);
      lines.push("");
    }
  }
  return lines.join("\n").trim();
}

async function sendTempEmailSession(bot, chatId, user, session, options = {}) {
  return sendOrEditMessage(bot, chatId, buildTempEmailText(user, session), getTempEmailActionsKeyboard(getUserLang(user)), options.messageId, "sendTempEmailSession");
}

function getMockTempEmailMessages(session) {
  session.refreshCount += 1;
  if (session.refreshCount % 2 !== 0) return [];
  const code = String(100000 + Math.floor(Math.random() * 900000));
  session.lastCode = code;
  return [{ from: "noreply@service.com", subject: "Verification Code", code }];
}

async function sendVirtualVisaMenu(bot, chatId, user, options = {}) {
  const lang = getUserLang(user);
  return sendOrEditMessage(
    bot,
    chatId,
    buildVaultxServiceCard(lang, "virtual_visa"),
    getVirtualVisaKeyboard(getArray(lang, "virtualVisa_items"), lang),
    options.messageId,
    "sendVirtualVisaMenu"
  );
}

async function sendGameTopupMenu(bot, chatId, user, pageIndex, options = {}) {
  const lang = getUserLang(user);
  const items = getArray(lang, "games_list");
  const totalPages = Math.ceil(items.length / 10);
  const safeIndex = Math.max(0, Math.min(pageIndex, totalPages - 1));
  const pageItems = items.slice(safeIndex * 10, safeIndex * 10 + 10);
  const text = `${lang === "ar" ? "🎮 شحن الألعاب" : "🎮 Game Top-up"}\n\n${safeIndex + 1}/${totalPages}`;
  return sendOrEditMessage(bot, chatId, text, getGameTopupKeyboard(pageItems, safeIndex, totalPages, lang), options.messageId, "sendGameTopupMenu");
}

async function sendOtherServicesMenu(bot, chatId, user, options = {}) {
  const lang = getUserLang(user);
  const title = lang === "ar" ? "🧩 خدمات أخرى" : "🧩 Other Services";
  return sendOrEditMessage(bot, chatId, title, getOtherServicesKeyboard(getArray(lang, "otherServices_items"), lang), options.messageId, "sendOtherServicesMenu");
}

async function sendCustomServicePrompt(bot, chatId, user) {
  return safeTelegramCall("sendCustomServicePrompt", () => bot.sendMessage(chatId, t(getUserLang(user), "otherServices_prompt")));
}

module.exports = {
  sendVirtualNumbersMenu,
  sendVirtualNumbersProviderMenu,
  sendVirtualNumbersServerSelectionMenu,
  sendVirtualNumbersOffersMenu,
  sendVirtualNumbersCountriesMenu,
  sendVirtualNumberCountryDetails,
  sendSocialBoostServersMenu,
  sendSocialBoostMenu,
  sendSocialBoostCategoriesMenu,
  sendSocialBoostServicesMenu,
  sendSocialBoostServiceDetails,
  sendSocialBoostSearchResults,
  sendProAccountsMenu,
  sendProSubcategoryMenu,
  sendSocialAccountsMenu,
  sendSocialAccountsPlatformsMenu,
  sendServiceSelectionPlaceholder,
  sendCloudServicesMenu,
  sendTemporaryEmailsMenu,
  buildMockTempEmailSession,
  buildTempEmailText,
  sendTempEmailSession,
  getMockTempEmailMessages,
  sendVirtualVisaMenu,
  sendGameTopupMenu,
  sendOtherServicesMenu,
  sendCustomServicePrompt,
  handleSocialBoostTextInput,
};
