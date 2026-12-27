const {
  getVirtualNumbersKeyboard,
  getVirtualNumbersServerSelectionKeyboard,
  getVirtualNumbersProviderAppsKeyboard,
  getVirtualNumbersCountriesKeyboard,
  getVirtualNumberCountryDetailsKeyboard,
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
const { getGrizzlyVirtualNumberCatalog, paginateVirtualNumberCountries, getServicePrices, extractPrice } = require("./grizzlyService");
const {
  getCachedSmmServiceById,
  getCachedSmmServices,
  getCachedSmmServicesByCategory,
  getSmmPlatformsCatalog,
  getSmmCategoriesForPlatform,
  getPlatformDef,
  getCategoryDef,
  searchSmmServices,
  createSmmOrder,
} = require("./smmCacheService");
const { getPlatform, getCategory, getServiceInfo } = require("../constants/smmServices");
const { ADMIN_ID, isAdminUser } = require("../config");
const { getUserLang, getArray, t } = require("../locales");
const { escapeHtml, formatRuble } = require("../utils/formatters");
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
  const text = [`📈 <b>${t(lang, "virtualNumbers_offers_title").replace("{app}", appName)}</b>`, "", ...cheapest.map((item) => `${item.flag} ${item.countryName} — ${item.finalPrice} RUB — ${t(lang, item.providerKey === "server1" ? "virtualNumbers_server1" : "virtualNumbers_server2")}`)].join("\n");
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
    `${t(lang, "grizzly_label_supplier")} : <code>${country.supplierPrice} RUB</code>`,
    `${t(lang, "grizzly_label_final_price")} : <code>${country.sellPrice} RUB</code>`,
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
  const err = String(rawError || "").toLowerCase();
  if (err.includes("not enough balance") || err.includes("insufficient balance") || err.includes("low balance")) {
    return lang === "ar"
      ? "❌ فشل التنفيذ: رصيد الموقع المزود (سيرفر الرشق) غير كافٍ حالياً."
      : "❌ Order failed: Insufficient provider balance.";
  }
  if (err.includes("incorrect service") || err.includes("service not found") || err.includes("disabled")) {
    return lang === "ar"
      ? "❌ فشل التنفيذ: الخدمة غير متوفرة أو موقفة حالياً لدى سيرفر المزود."
      : "❌ Order failed: Service unavailable at provider.";
  }
  if (err.includes("min") || err.includes("max") || err.includes("quantity")) {
    return lang === "ar"
      ? `❌ فشل التنفيذ: العدد المطلوب لا يتوافق مع حدود المزود (${rawError}).`
      : `❌ Order failed: Quantity requirement mismatch (${rawError}).`;
  }
  if (err.includes("link") || err.includes("url")) {
    return lang === "ar"
      ? "❌ فشل التنفيذ: الرابط غير صالح أو القناة/المنشور خاص (Private)."
      : "❌ Order failed: Invalid link or private post.";
  }
  if (err.includes("missing_env") || err.includes("key")) {
    return lang === "ar"
      ? "❌ فشل التنفيذ: مفتاح API الخاص بمزود الخدمة غير مضبوط."
      : "❌ Order failed: Provider API key issue.";
  }
  return lang === "ar"
    ? `❌ فشل تنفيذ العملية من المزود، حاول مرة أخرى (${rawError || "خطأ اتصال"}).`
    : `❌ Provider failed to place order (${rawError || "Network error"}).`;
}

async function sendSocialBoostMenu(bot, chatId, user, options = {}) {
  const lang = getUserLang(user);
  const appStore = options.appStore || null;
  const platforms = getSmmPlatformsCatalog(appStore, lang);

  if (!platforms.length) {
    const emptyText = lang === "ar"
      ? [
          "🚀 <b>قسم رشق التطبيقات ومنصات التواصل</b>",
          "━━━━━━━━━━━━━━━━━━━",
          "⚠️ لا توجد خدمات متاحة أو مزامنة حالياً.",
          isAdminUser(user?.userId)
            ? "💡 يمكنك مزامنة الخدمات من <b>SMMTigers</b> الآن أو إضافة خدمات يدوياً من لوحة الإدارة."
            : "⏳ يجري تحديث وتنسيق خدمات الرشق، يرجى المحاولة بعد قليل.",
        ].join("\n")
      : "🚀 <b>Social Boost (SMM)</b>\n\nServices are being updated. Please check back shortly.";

    const keyboard = { inline_keyboard: [] };
    if (isAdminUser(user?.userId)) {
      keyboard.inline_keyboard.push([
        { text: "🔄 مزامنة SMMTigers الآن", callback_data: "admin:smm_sync_now", style: "success" },
        { text: "✍️ إضافة خدمة يدوياً", callback_data: "admin:smm_manual_add" },
      ]);
      keyboard.inline_keyboard.push([
        { text: "⚙️ إدارة الرشق", callback_data: "admin:hub:smm" },
      ]);
    }
    keyboard.inline_keyboard.push([{ text: lang === "ar" ? "🔙 القائمة الرئيسية" : "🔙 Main Menu", callback_data: "menu:main" }]);
    return sendOrEditMessage(bot, chatId, emptyText, keyboard, options.messageId, "sendSocialBoostMenu.empty");
  }

  return sendOrEditMessage(
    bot,
    chatId,
    buildVaultxServiceCard(lang, "social_boost"),
    getSocialBoostPlatformsKeyboard(platforms, lang),
    options.messageId,
    "sendSocialBoostMenu"
  );
}

async function sendSocialBoostCategoriesMenu(bot, chatId, user, platformKey, options = {}) {
  const lang = getUserLang(user);
  const appStore = options.appStore || null;
  const platDef = getPlatformDef(platformKey);
  const categories = getSmmCategoriesForPlatform(appStore, platformKey, lang);
  const totalInPlat = categories.reduce((sum, c) => sum + Number(c.count || 0), 0);

  if (!categories.length) {
    return sendOrEditMessage(
      bot,
      chatId,
      lang === "ar"
        ? `${platDef.icon} <b>${escapeHtml(platDef.label_ar)}</b>\n\n⚠️ لا توجد خدمات نشطة لهذه المنصة حالياً.`
        : `${platDef.icon} <b>${escapeHtml(platDef.label_en)}</b>\n\nNo active services right now.`,
      {
        inline_keyboard: [
          [{ text: lang === "ar" ? "🔙 رجوع للمنصات" : "🔙 Back to Platforms", callback_data: "service:social_boost" }],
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
        "━━━━━━━━━━━━━━━━━━━",
        `📦 إجمالي الخدمات المتوفرة: <code>${totalInPlat}</code> خدمة`,
        "💡 اختر الفئة المطلوبة لعرض السيرفرات والأسعار:",
      ].join("\n")
    : `${platDef.icon} <b>${escapeHtml(platDef.label_en)} Categories</b>\n━━━━━━━━━━━━━━━━━━━\n📦 Total Services: <code>${totalInPlat}</code>\n💡 Select a category tab:`;

  return sendOrEditMessage(
    bot,
    chatId,
    header,
    getSocialBoostCategoriesKeyboard(updatedPlatform, lang),
    options.messageId,
    "sendSocialBoostCategoriesMenu"
  );
}

async function sendSocialBoostServicesMenu(bot, chatId, user, platformKey, categoryKey, options = {}) {
  const lang = getUserLang(user);
  const appStore = options.appStore || null;
  const platDef = getPlatformDef(platformKey);
  const catDef = categoryKey === "all"
    ? { key: "all", icon: "🚀", label_ar: "جميع الخدمات", label_en: "All Services" }
    : getCategoryDef(categoryKey);

  const availableServices = categoryKey === "all"
    ? getCachedSmmServices(appStore)
        .filter((s) => s.platformKey === platformKey)
        .sort((a, b) => {
          if (Boolean(a.isManual) !== Boolean(b.isManual)) return a.isManual ? -1 : 1;
          return Number(a.pricePer1000Rub || 0) - Number(b.pricePer1000Rub || 0);
        })
    : getCachedSmmServicesByCategory(platformKey, categoryKey, appStore);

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
          [{ text: lang === "ar" ? "🔙 رجوع للفئات" : "🔙 Back", callback_data: `sb:p:${platformKey}` }],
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
    const rawLabel = lang === "ar" ? (s.nameAr || s.name) : (s.nameEn || s.name);
    const shortTitle = String(rawLabel || "خدمة رشق").replace(/\s+/g, " ").trim().slice(0, 36);
    const badge = s.isManual ? "⭐" : "🔹";
    const refillTag = s.refill ? " ♻️" : "";
    const priceTag = `${s.pricePer1000RubFormatted}₽/1k`;
    return {
      text: `${badge} ${shortTitle}${refillTag} • ${priceTag}`,
      callback_data: `sb:s:${s.serviceId}`,
    };
  });

  const header = lang === "ar"
    ? [
        `${platDef.icon} <b>${escapeHtml(platDef.label_ar)} — ${catDef.icon} ${escapeHtml(catDef.label_ar)}</b>`,
        "━━━━━━━━━━━━━━━━━━━",
        `📊 عدد السيرفرات: <code>${availableServices.length}</code> | صفحة <code>${safePage}/${totalPages}</code>`,
        "💡 السعر الظاهر لكل <b>1,000</b> (♻️ = ضمان تعويض | ⭐ = خدمة خاصة).",
      ].join("\n")
    : `${platDef.icon} <b>${escapeHtml(platDef.label_en)} — ${escapeHtml(catDef.label_en)}</b>\n━━━━━━━━━━━━━━━━━━━\n📊 Services: <code>${availableServices.length}</code> | Page <code>${safePage}/${totalPages}</code>\n💡 Price shown per <b>1,000</b> (♻️ = Refill).`;

  const pagination = totalPages > 1 ? { currentPage: safePage, totalPages } : null;

  return sendOrEditMessage(
    bot,
    chatId,
    header,
    getSocialBoostServicesKeyboard(serviceButtons, platformKey, categoryKey, lang, pagination),
    options.messageId,
    "sendSocialBoostServicesMenu"
  );
}

async function sendSocialBoostServiceDetails(bot, chatId, user, platformKey, categoryKey, serviceId, options = {}) {
  const lang = getUserLang(user);
  const appStore = options.appStore || null;
  const cached = getCachedSmmServiceById(serviceId, appStore);

  if (!cached) {
    const fallbackBack = platformKey ? `sb:p:${platformKey}` : "service:social_boost";
    return sendOrEditMessage(
      bot,
      chatId,
      lang === "ar" ? "⚠️ هذه الخدمة لم تعد متاحة حالياً." : "Service is unavailable right now.",
      { inline_keyboard: [[{ text: lang === "ar" ? "🔙 رجوع" : "🔙 Back", callback_data: fallbackBack }]] },
      options.messageId,
      "sendSocialBoostServiceDetails.error"
    );
  }

  const resolvedPlatformKey = platformKey || cached.platformKey || "telegram";
  const resolvedCategoryKey = categoryKey || cached.categoryKey || "members";
  const serviceName = lang === "ar" ? (cached.nameAr || cached.name) : (cached.nameEn || cached.name);
  const pricePer1000Rub = Number(cached.pricePer1000Rub || 0).toFixed(2);
  const sellUsdPer1000 = Number(cached.sellUsdPer1000 || 0).toFixed(2);
  const pricePerUnit = Number(cached.pricePerUnitRub || 0).toFixed(5);
  const refillText = getSocialBoostRefill(lang, cached);
  const qualityText = getSocialBoostQuality(lang, cached);

  setUserState(user.userId, "SMM_AWAIT_LINK", {
    platformKey: resolvedPlatformKey,
    categoryKey: resolvedCategoryKey,
    serviceId: String(cached.serviceId),
  });

  const text = lang === "ar"
    ? [
        `${cached.platformIcon || "🚀"} <b>${escapeHtml(serviceName)}</b>`,
        "━━━━━━━━━━━━━━━━━━━",
        `🆔 <b>رقم الخدمة:</b> <code>#${escapeHtml(cached.serviceId)}</code>${cached.isManual ? " (⭐ خدمة مخصصة)" : ""}`,
        `📂 <b>التبويب:</b> ${escapeHtml(cached.platformLabelAr)} ⬅️ ${escapeHtml(cached.categoryLabelAr)}`,
        `💰 <b>السعر لكل 1,000:</b> <code>${pricePer1000Rub} ₽</code> (≈ <code>$${sellUsdPer1000}</code>)`,
        `💵 <b>سعر الوحدة (1):</b> <code>${pricePerUnit} ₽</code>`,
        `📏 <b>الحد الأدنى / الأقصى:</b> <code>${cached.min}</code> - <code>${cached.max}</code>`,
        `♻️ <b>التعويض (Refill):</b> ${escapeHtml(refillText)} | 🛡 <b>الجودة:</b> ${escapeHtml(qualityText)}`,
        ...(cached.description ? [`📝 <b>ملاحظات:</b> ${escapeHtml(cached.description.slice(0, 180))}`] : []),
        "━━━━━━━━━━━━━━━━━━━",
        "⬇️ <b>أرسل الآن رابط الحساب أو القناة أو المنشور (تأكد أنه عام Public):</b>",
        "<i>أو أرسل Cancel للإلغاء</i>",
      ].join("\n")
    : [
        `${cached.platformIcon || "🚀"} <b>${escapeHtml(serviceName)}</b>`,
        "━━━━━━━━━━━━━━━━━━━",
        `🆔 <b>Service ID:</b> <code>#${escapeHtml(cached.serviceId)}</code>`,
        `💰 <b>Price / 1,000:</b> <code>${pricePer1000Rub} ₽</code> (≈ <code>$${sellUsdPer1000}</code>)`,
        `📏 <b>Min / Max:</b> <code>${cached.min}</code> - <code>${cached.max}</code>`,
        `♻️ <b>Refill:</b> ${escapeHtml(refillText)}`,
        "━━━━━━━━━━━━━━━━━━━",
        "⬇️ <b>Send your public account / post link now:</b>",
      ].join("\n");

  return sendOrEditMessage(
    bot,
    chatId,
    text,
    getSocialBoostServiceDetailsKeyboard([], `sb:c:${resolvedPlatformKey}:${resolvedCategoryKey}`, lang),
    options.messageId,
    "sendSocialBoostServiceDetails"
  );
}

async function sendSocialBoostSearchResults(bot, chatId, user, queryText, options = {}) {
  const lang = getUserLang(user);
  const appStore = options.appStore || null;
  const results = searchSmmServices(queryText, appStore, 12);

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
            inline_keyboard: [[{ text: lang === "ar" ? "🔙 رجوع للمنصات" : "🔙 Back", callback_data: "service:social_boost" }]],
          },
        }
      )
    );
  }

  clearUserState(user.userId);
  const rows = results.map((s) => ([{
    text: `${s.platformIcon || "🔹"} ${(lang === "ar" ? s.nameAr : s.nameEn).slice(0, 34)} • ${s.pricePer1000RubFormatted}₽/1k`,
    callback_data: `sb:s:${s.serviceId}`,
  }]));
  rows.push([
    { text: lang === "ar" ? "🔍 بحث جديد" : "🔍 New Search", callback_data: "sb:search" },
    { text: lang === "ar" ? "🔙 المنصات" : "🔙 Platforms", callback_data: "service:social_boost" },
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
      `🔗 <b>الرابط:</b> <code>${escapeHtml(payload.link)}</code>`,
      "",
      `🪴 يرجى إرسال الكمية المطلوبة (أقل عدد: <code>${payload.min}</code> | أقصى عدد: <code>${payload.max}</code>)`,
      `💰 السعر لكل 1,000: <code>${payload.pricePer1000} ₽</code>`,
      `💵 سعر الوحدة: <code>${payload.unitPrice} ₽</code>`,
    ].join("\n");
  }

  return [
    `🔗 <b>Link:</b> <code>${escapeHtml(payload.link)}</code>`,
    "",
    `🪴 Send quantity (Min <code>${payload.min}</code> | Max <code>${payload.max}</code>)`,
    `💰 Price / 1,000: <code>${payload.pricePer1000} ₽</code>`,
  ].join("\n");
}

function buildExecutionText(lang, payload) {
  if (lang === "ar") {
    return [
      "📋 <b>ملخص عملية الرشق:</b>",
      "━━━━━━━━━━━━━━━━━━━",
      `🕵🏻 <b>الخدمة:</b> ${escapeHtml(payload.serviceName)}`,
      `🔗 <b>الرابط:</b> <code>${escapeHtml(payload.link)}</code>`,
      `📗 <b>الكمية:</b> <code>${payload.quantity}</code>`,
      `♻️ <b>الضمان:</b> ${escapeHtml(payload.refill)}`,
      `💰 <b>التكلفة:</b> <code>${payload.total} ₽</code>`,
      `💳 <b>رصيدك قبل:</b> <code>${payload.currentBalance} ₽</code>`,
      `🏆 <b>رصيدك بعد:</b> <code>${payload.afterBalance} ₽</code>`,
      "",
      payload.statusLine,
    ].join("\n");
  }

  return [
    "📋 <b>Order summary:</b>",
    "━━━━━━━━━━━━━━━━━━━",
    `🕵🏻 <b>Service:</b> ${escapeHtml(payload.serviceName)}`,
    `🔗 <b>Link:</b> <code>${escapeHtml(payload.link)}</code>`,
    `📗 <b>Quantity:</b> <code>${payload.quantity}</code>`,
    `♻️ <b>Refill:</b> ${escapeHtml(payload.refill)}`,
    `💰 <b>Total:</b> <code>${payload.total} ₽</code>`,
    `💳 <b>Before:</b> <code>${payload.currentBalance} ₽</code>`,
    `🏆 <b>After:</b> <code>${payload.afterBalance} ₽</code>`,
    "",
    payload.statusLine,
  ].join("\n");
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
      await sendSocialBoostMenu(bot, msg.chat.id, user, { appStore });
      return true;
    }

    if (state.name === "SMM_AWAIT_SEARCH") {
      await sendSocialBoostSearchResults(bot, msg.chat.id, user, text, { appStore });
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
      const min = Number(cached?.min || 10) || 10;
      const max = Number(cached?.max || 100000) || 100000;
      const unitPriceNum = Number(cached?.pricePerUnitRub || 0);
      const unitPrice = Number.isFinite(unitPriceNum) && unitPriceNum > 0 ? unitPriceNum.toFixed(5) : "0.00000";
      const pricePer1000 = Number(cached?.pricePer1000Rub || 0).toFixed(2);

      setUserState(user.userId, "SMM_AWAIT_QUANTITY", {
        platformKey: state.platformKey,
        categoryKey: state.categoryKey,
        serviceId: state.serviceId,
        link: text,
      });

      await safeTelegramCall("handleSocialBoostTextInput.awaitQty", () =>
        bot.sendMessage(msg.chat.id, buildAwaitQuantityText(lang, { link: text, min, max, unitPrice, pricePer1000 }), {
          parse_mode: "HTML",
          reply_markup: {
            inline_keyboard: [
              [{ text: lang === "ar" ? "🔙 رجوع" : "🔙 Back", callback_data: `sb:c:${state.platformKey}:${state.categoryKey}` }],
            ],
          },
        })
      );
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
      if (!cached) {
        clearUserState(user.userId);
        await safeTelegramCall("handleSocialBoostTextInput.missingService", () =>
          bot.sendMessage(msg.chat.id, lang === "ar" ? "الخدمة غير متاحة الآن." : "Service is unavailable now.")
        );
        return true;
      }

      const min = Number(cached.min || 1);
      const max = Number(cached.max || 100000);
      if (!Number.isFinite(quantity) || quantity < min || quantity > max) {
        await safeTelegramCall("handleSocialBoostTextInput.outOfRange", () =>
          bot.sendMessage(msg.chat.id, lang === "ar" ? `❌ العدد يجب أن يكون بين ${min} و ${max}.` : `❌ Quantity must be between ${min} and ${max}.`)
        );
        return true;
      }

      const total = Math.max(0.01, Number(((Number(cached.pricePer1000Rub || 0) / 1000) * quantity).toFixed(2)));
      const currentUser = appStore.findUserById(user.userId);
      const currentBalance = Number(currentUser?.balance || 0);
      const afterBalance = Number((currentBalance - total).toFixed(2));
      const serviceName = lang === "ar" ? (cached.nameAr || cached.name) : (cached.nameEn || cached.name);
      const refill = getSocialBoostRefill(lang, cached);

      if (currentBalance < total) {
        await safeTelegramCall("handleSocialBoostTextInput.insufficient", () =>
          bot.sendMessage(
            msg.chat.id,
            buildExecutionText(lang, {
              serviceName,
              link: state.link,
              quantity,
              refill,
              total: formatRuble(total),
              currentBalance: formatRuble(currentBalance),
              afterBalance: formatRuble(afterBalance),
              statusLine: lang === "ar" ? "❌ للأسف لا يوجد لديك رصيد كافٍ 🥺" : "❌ Insufficient balance",
            }),
            {
              parse_mode: "HTML",
              reply_markup: {
                inline_keyboard: [[{ text: lang === "ar" ? "🔙 إلغاء" : "🔙 Cancel", callback_data: "social_boost:cancel" }]],
              },
            }
          )
        );
        return true;
      }

      const order = await createSmmOrder({
        serviceId: state.serviceId,
        link: state.link,
        quantity,
        appStore,
      });

      if (!order.success) {
        const errorReasonText = explainSmmError(order.error, lang);
        await safeTelegramCall("handleSocialBoostTextInput.providerError", () =>
          bot.sendMessage(
            msg.chat.id,
            buildExecutionText(lang, {
              serviceName,
              link: state.link,
              quantity,
              refill,
              total: formatRuble(total),
              currentBalance: formatRuble(currentBalance),
              afterBalance: formatRuble(currentBalance),
              statusLine: errorReasonText,
            }),
            {
              parse_mode: "HTML",
              reply_markup: {
                inline_keyboard: [[{ text: lang === "ar" ? "🔙 إلغاء" : "🔙 Cancel", callback_data: "social_boost:cancel" }]],
              },
            }
          )
        );
        return true;
      }

      appStore.deductBalance(user.userId, total);
      appStore.incrementTransactions(user.userId);
      const smmCfg = appStore.getServiceSetting ? appStore.getServiceSetting("social_boost") : null;
      const rubPerUsd = Math.max(1, Number(cached.rubPerUsd || smmCfg?.exchangeRateRubPerUsd || process.env.RUB_PER_USD || 85));
      const supplierCostUsd = Number((((Number(cached.costUsdPer1000 || 0) / 1000) * quantity)).toFixed(4));
      const supplierCostRub = Number((supplierCostUsd * rubPerUsd).toFixed(2));
      const profitRub = cached.isManual && cached.executionMode === "manual" && supplierCostUsd === 0
        ? total
        : Math.max(0, Number((total - supplierCostRub).toFixed(2)));
      if (profitRub > 0) {
        appStore.addProfit(profitRub);
      }

      const tx = appStore.addTransaction({
        type: "social_boost_order",
        userId: user.userId,
        serviceKey: "social_boost",
        providerKey: String(order.providerId || "smm"),
        providerName: String(order.providerName || cached.providerName || "SMMTigers"),
        platformKey: state.platformKey,
        categoryKey: state.categoryKey,
        serviceId: String(state.serviceId),
        serviceName: String(serviceName),
        link: state.link,
        quantity,
        amount: total,
        profitRub,
        supplierCostUsd,
        providerOrderId: String(order.orderId || ""),
        status: order.manual ? "pending" : "completed",
      });

      const updated = appStore.findUserById(user.userId);
      clearUserState(user.userId);

      // Notify owner when manual service order is placed
      if (order.manual && ADMIN_ID && tx?.id) {
        safeTelegramCall("handleSocialBoostTextInput.notifyAdminManual", () =>
          bot.sendMessage(
            ADMIN_ID,
            [
              "🔔 <b>طلب رشق يدوي جديد بانتظار التنفيذ!</b>",
              "━━━━━━━━━━━━━━━━━━━",
              `👤 <b>العميل:</b> <code>${user.userId}</code> (${escapeHtml(user.firstName || user.username || "")})`,
              `🆔 <b>رقم الطلب:</b> <code>${escapeHtml(order.orderId)}</code>`,
              `🕵🏻 <b>الخدمة:</b> ${escapeHtml(serviceName)}`,
              `🔗 <b>الرابط:</b> <code>${escapeHtml(state.link)}</code>`,
              `📗 <b>الكمية:</b> <code>${quantity}</code> | 💰 <b>المبلغ:</b> <code>${formatRuble(total)} ₽</code>`,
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

      const receiptButtons = [];
      if (!order.manual && tx?.id) {
        const trackRow = [{ text: lang === "ar" ? "🔄 تحديث حالة الطلب" : "🔄 Check Status", callback_data: `sb:st:${tx.id}` }];
        if (cached.refill) {
          trackRow.push({ text: lang === "ar" ? "♻️ طلب تعويض" : "♻️ Refill", callback_data: `sb:rf:${tx.id}` });
        }
        receiptButtons.push(trackRow);
      }
      receiptButtons.push([{ text: lang === "ar" ? "🏠 الصفحة الرئيسية" : "🏠 Main Page", callback_data: "menu:main" }]);

      await safeTelegramCall("handleSocialBoostTextInput.success", () =>
        bot.sendMessage(
          msg.chat.id,
          buildExecutionText(lang, {
            serviceName,
            link: state.link,
            quantity,
            refill,
            total: formatRuble(total),
            currentBalance: formatRuble(currentBalance),
            afterBalance: formatRuble(updated?.balance || 0),
            statusLine: order.manual
              ? (lang === "ar"
                  ? `⏳ تم استلام الطلب وسيُنفذ يدوياً قريباً | رقم الطلب: <code>${escapeHtml(order.orderId)}</code>`
                  : `⏳ Manual order received | ID: <code>${escapeHtml(order.orderId)}</code>`)
              : (lang === "ar"
                  ? `✅ تم إرسال الطلب بنجاح | رقم الطلب: <code>${escapeHtml(order.orderId)}</code>`
                  : `✅ Order placed successfully | ID: <code>${escapeHtml(order.orderId)}</code>`),
          }),
          {
            parse_mode: "HTML",
            reply_markup: { inline_keyboard: receiptButtons },
          }
        )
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
  const replyMarkup = { inline_keyboard: [[{ text: t(lang, "common_back"), callback_data: options.backCallback || "menu:main" }]] };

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
