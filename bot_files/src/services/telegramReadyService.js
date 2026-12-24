const { getServicePrices, requestNumber, getSmsStatus, setSmsStatus, getLastProviderError } = require("./grizzlyService");
const { getSmsProvider } = require("../constants/smsProviders");
const { getAllTgReadyProviders } = require("../constants/tgReadyProviders");
const { isAdminUser } = require("../config");
const { logBotError } = require("./errorLogger");
const { safeTelegramCall } = require("./telegramSafe");
const { publishActivationSuccess } = require("./channelService");

// Ruble to USD exchange rate and multi-currency formatting helpers
const {
  RUB_PER_USD,
  escapeHtml,
  getUserDisplayCurrency,
  formatUsdInCurrency,
  formatUserBalance,
} = require("../utils/formatters");

const READY_SERVICES = {
  tg: {
    code: "tg",
    prefix: "tg_ready",
    searchState: "TG_READY_SEARCH",
    titleAr: "أرقام تيليجرام جاهزة مع كود فوري ومضمون",
    itemAr: "رقم تيليجرام",
    appNameAr: "تيليجرام (Telegram) ✈️",
    appShortAr: "تيليجرام",
    bannerAr: "𝐓 𝐨 𝐩 𝐒 𝐈 𝐌  |  𝐓𝐆 𝐑𝐞𝐚𝐝𝐲",
    buyMoreTextAr: "⚡ شراء رقم تيليجرام آخر",
    txType: "tg_ready_purchase",
    headerBadgeAr: "شراء رقم تيليجرام جاهز ومضمون",
  },
  wa: {
    code: "wa",
    prefix: "wa_ready",
    searchState: "WA_READY_SEARCH",
    titleAr: "أرقام واتساب جاهزة مع كود فوري ومضمون",
    itemAr: "رقم واتساب",
    appNameAr: "واتساب (WhatsApp) 🟢",
    appShortAr: "واتساب",
    bannerAr: "𝐓 𝐨 𝐩 𝐒 𝐈 𝐌  |  𝐖𝐀 𝐑𝐞𝐚𝐝𝐲",
    buyMoreTextAr: "⚡ شراء رقم واتساب آخر",
    txType: "wa_ready_purchase",
    headerBadgeAr: "شراء رقم واتساب جاهز ومضمون",
  },
};

function getReadyServiceMeta(serviceCode = "tg") {
  return READY_SERVICES[serviceCode === "wa" ? "wa" : "tg"];
}

// Comprehensive Country Catalog - Top 20 ordered exactly as user screenshot
const READY_COUNTRIES = [
  { id: "53", code: "SA", dialCode: "966", name_ar: "السعودية", name_en: "Saudi Arabia", flag: "🇸🇦", baseUsd: 0.90, defaultStock: 1250 },
  { id: "0", code: "RU", dialCode: "7", name_ar: "روسيا", name_en: "Russia", flag: "🇷🇺", baseUsd: 1.80, defaultStock: 4800 },
  { id: "86", code: "IT", dialCode: "39", name_ar: "إيطاليا", name_en: "Italy", flag: "🇮🇹", baseUsd: 1.00, defaultStock: 620 },
  { id: "54", code: "MX", dialCode: "52", name_ar: "المكسيك", name_en: "Mexico", flag: "🇲🇽", baseUsd: 0.60, defaultStock: 940 },
  { id: "2", code: "KZ", dialCode: "7", name_ar: "كازاخستان", name_en: "Kazakhstan", flag: "🇰🇿", baseUsd: 1.00, defaultStock: 1100 },
  { id: "30", code: "YE", dialCode: "967", name_ar: "اليمن", name_en: "Yemen", flag: "🇾🇪", baseUsd: 0.55, defaultStock: 350 },
  { id: "49", code: "LV", dialCode: "371", name_ar: "لاتفيا", name_en: "Latvia", flag: "🇱🇻", baseUsd: 1.40, defaultStock: 410 },
  { id: "117", code: "PT", dialCode: "351", name_ar: "البرتغال", name_en: "Portugal", flag: "🇵🇹", baseUsd: 1.70, defaultStock: 280 },
  { id: "11", code: "KG", dialCode: "996", name_ar: "قيرغيزستان", name_en: "Kyrgyzstan", flag: "🇰🇬", baseUsd: 1.20, defaultStock: 780 },
  { id: "143", code: "TJ", dialCode: "992", name_ar: "طاجيكستان", name_en: "Tajikistan", flag: "🇹🇯", baseUsd: 0.65, defaultStock: 520 },
  { id: "187", code: "US", dialCode: "1", name_ar: "أمريكا", name_en: "United States", flag: "🇺🇸", baseUsd: 0.33, defaultStock: 5300 },
  { id: "21", code: "EG", dialCode: "20", name_ar: "مصر", name_en: "Egypt", flag: "🇪🇬", baseUsd: 0.60, defaultStock: 1950 },
  { id: "47", code: "IQ", dialCode: "964", name_ar: "العراق", name_en: "Iraq", flag: "🇮🇶", baseUsd: 2.20, defaultStock: 640 },
  { id: "62", code: "TR", dialCode: "90", name_ar: "تركيا", name_en: "Turkey", flag: "🇹🇷", baseUsd: 1.00, defaultStock: 890 },
  { id: "70", code: "VE", dialCode: "58", name_ar: "فنزويلا", name_en: "Venezuela", flag: "🇻🇪", baseUsd: 1.20, defaultStock: 430 },
  { id: "33", code: "CO", dialCode: "57", name_ar: "كولومبيا", name_en: "Colombia", flag: "🇨🇴", baseUsd: 0.30, defaultStock: 1450 },
  { id: "78", code: "FR", dialCode: "33", name_ar: "فرنسا", name_en: "France", flag: "🇫🇷", baseUsd: 1.20, defaultStock: 760 },
  { id: "39", code: "AR", dialCode: "54", name_ar: "الأرجنتين", name_en: "Argentina", flag: "🇦🇷", baseUsd: 0.75, defaultStock: 820 },
  { id: "16", code: "GB", dialCode: "44", name_ar: "بريطانيا", name_en: "United Kingdom", flag: "🇬🇧", baseUsd: 0.50, defaultStock: 2100 },
  { id: "14", code: "HK", dialCode: "852", name_ar: "هونغ كونغ", name_en: "Hong Kong", flag: "🇭🇰", baseUsd: 1.20, defaultStock: 390 },

  // Page 2 and beyond
  { id: "174", code: "JO", dialCode: "962", name_ar: "الأردن", name_en: "Jordan", flag: "🇯🇴", baseUsd: 0.85, defaultStock: 320 },
  { id: "95", code: "AE", dialCode: "971", name_ar: "الإمارات", name_en: "UAE", flag: "🇦🇪", baseUsd: 1.50, defaultStock: 410 },
  { id: "146", code: "KW", dialCode: "965", name_ar: "الكويت", name_en: "Kuwait", flag: "🇰🇼", baseUsd: 1.60, defaultStock: 290 },
  { id: "161", code: "OM", dialCode: "968", name_ar: "عمان", name_en: "Oman", flag: "🇴🇲", baseUsd: 1.40, defaultStock: 240 },
  { id: "163", code: "QA", dialCode: "974", name_ar: "قطر", name_en: "Qatar", flag: "🇶🇦", baseUsd: 1.80, defaultStock: 190 },
  { id: "153", code: "LB", dialCode: "961", name_ar: "لبنان", name_en: "Lebanon", flag: "🇱🇧", baseUsd: 1.10, defaultStock: 260 },
  { id: "37", code: "MA", dialCode: "212", name_ar: "المغرب", name_en: "Morocco", flag: "🇲🇦", baseUsd: 0.70, defaultStock: 830 },
  { id: "58", code: "DZ", dialCode: "213", name_ar: "الجزائر", name_en: "Algeria", flag: "🇩🇿", baseUsd: 0.65, defaultStock: 740 },
  { id: "89", code: "TN", dialCode: "216", name_ar: "تونس", name_en: "Tunisia", flag: "🇹🇳", baseUsd: 0.70, defaultStock: 510 },
  { id: "98", code: "SD", dialCode: "249", name_ar: "السودان", name_en: "Sudan", flag: "🇸🇩", baseUsd: 0.80, defaultStock: 220 },
  { id: "43", code: "DE", dialCode: "49", name_ar: "ألمانيا", name_en: "Germany", flag: "🇩🇪", baseUsd: 1.10, defaultStock: 1300 },
  { id: "56", code: "ES", dialCode: "34", name_ar: "إسبانيا", name_en: "Spain", flag: "🇪🇸", baseUsd: 1.00, defaultStock: 950 },
  { id: "48", code: "NL", dialCode: "31", name_ar: "هولندا", name_en: "Netherlands", flag: "🇳🇱", baseUsd: 0.95, defaultStock: 870 },
  { id: "46", code: "SE", dialCode: "46", name_ar: "السويد", name_en: "Sweden", flag: "🇸🇪", baseUsd: 1.25, defaultStock: 480 },
  { id: "15", code: "PL", dialCode: "48", name_ar: "بولندا", name_en: "Poland", flag: "🇵🇱", baseUsd: 0.80, defaultStock: 920 },
  { id: "36", code: "CA", dialCode: "1", name_ar: "كندا", name_en: "Canada", flag: "🇨🇦", baseUsd: 0.45, defaultStock: 1800 },
  { id: "73", code: "BR", dialCode: "55", name_ar: "البرازيل", name_en: "Brazil", flag: "🇧🇷", baseUsd: 0.50, defaultStock: 1400 },
  { id: "22", code: "IN", dialCode: "91", name_ar: "الهند", name_en: "India", flag: "🇮🇳", baseUsd: 0.40, defaultStock: 3600 },
  { id: "66", code: "PK", dialCode: "92", name_ar: "باكستان", name_en: "Pakistan", flag: "🇵🇰", baseUsd: 0.45, defaultStock: 2200 },
  { id: "6", code: "ID", dialCode: "62", name_ar: "إندونيسيا", name_en: "Indonesia", flag: "🇮🇩", baseUsd: 0.35, defaultStock: 2900 },
  { id: "7", code: "MY", dialCode: "60", name_ar: "ماليزيا", name_en: "Malaysia", flag: "🇲🇾", baseUsd: 0.60, defaultStock: 1100 },
  { id: "4", code: "PH", dialCode: "63", name_ar: "الفلبين", name_en: "Philippines", flag: "🇵🇭", baseUsd: 0.40, defaultStock: 1600 },
  { id: "10", code: "VN", dialCode: "84", name_ar: "فيتنام", name_en: "Vietnam", flag: "🇻🇳", baseUsd: 0.55, defaultStock: 1350 },
  { id: "52", code: "TH", dialCode: "66", name_ar: "تايلاند", name_en: "Thailand", flag: "🇹🇭", baseUsd: 0.65, defaultStock: 890 },
  { id: "19", code: "NG", dialCode: "234", name_ar: "نيجيريا", name_en: "Nigeria", flag: "🇳🇬", baseUsd: 0.40, defaultStock: 1950 },
  { id: "8", code: "KE", dialCode: "254", name_ar: "كينيا", name_en: "Kenya", flag: "🇰🇪", baseUsd: 0.50, defaultStock: 870 },
  { id: "31", code: "ZA", dialCode: "27", name_ar: "جنوب أفريقيا", name_en: "South Africa", flag: "🇿🇦", baseUsd: 0.70, defaultStock: 640 },
  { id: "32", code: "RO", dialCode: "40", name_ar: "رومانيا", name_en: "Romania", flag: "🇷🇴", baseUsd: 0.85, defaultStock: 530 },
  { id: "82", code: "BE", dialCode: "32", name_ar: "بلجيكا", name_en: "Belgium", flag: "🇧🇪", baseUsd: 1.30, defaultStock: 380 },
  { id: "50", code: "AT", dialCode: "43", name_ar: "النمسا", name_en: "Austria", flag: "🇦🇹", baseUsd: 1.40, defaultStock: 340 },
  { id: "45", code: "HR", dialCode: "385", name_ar: "كرواتيا", name_en: "Croatia", flag: "🇭🇷", baseUsd: 1.10, defaultStock: 290 },
  { id: "63", code: "CZ", dialCode: "420", name_ar: "التشيك", name_en: "Czechia", flag: "🇨🇿", baseUsd: 1.15, defaultStock: 310 },
  { id: "84", code: "HU", dialCode: "36", name_ar: "المجر", name_en: "Hungary", flag: "🇭🇺", baseUsd: 1.05, defaultStock: 420 },
  { id: "83", code: "BG", dialCode: "359", name_ar: "بلغاريا", name_en: "Bulgaria", flag: "🇧🇬", baseUsd: 0.95, defaultStock: 360 },
  { id: "34", code: "EE", dialCode: "372", name_ar: "إستونيا", name_en: "Estonia", flag: "🇪🇪", baseUsd: 1.35, defaultStock: 270 },
  { id: "44", code: "LT", dialCode: "370", name_ar: "ليتوانيا", name_en: "Lithuania", flag: "🇱🇹", baseUsd: 1.20, defaultStock: 330 },
  { id: "35", code: "AZ", dialCode: "994", name_ar: "أذربيجان", name_en: "Azerbaijan", flag: "🇦🇿", baseUsd: 0.90, defaultStock: 450 },
  { id: "40", code: "UZ", dialCode: "998", name_ar: "أوزبكستان", name_en: "Uzbekistan", flag: "🇺🇿", baseUsd: 0.75, defaultStock: 610 },
  { id: "1", code: "UA", dialCode: "380", name_ar: "أوكرانيا", name_en: "Ukraine", flag: "🇺🇦", baseUsd: 0.85, defaultStock: 1400 },
  { id: "51", code: "BY", dialCode: "375", name_ar: "بيلاروسيا", name_en: "Belarus", flag: "🇧🇾", baseUsd: 0.90, defaultStock: 520 },
];

const ITEMS_PER_PAGE = 20;

function getReadyServiceKey(serviceCode = "tg") {
  return serviceCode === "wa" ? "whatsapp_ready" : "telegram_ready";
}

function getReadyServiceConfig(serviceCode = "tg", appStore = null) {
  const svcKey = getReadyServiceKey(serviceCode);
  if (appStore && typeof appStore.getServiceSetting === "function") {
    return appStore.getServiceSetting(svcKey);
  }
  return {
    enabled: true,
    profitMarginPercent: 30,
    exchangeRateRubPerUsd: RUB_PER_USD,
    maintenanceMessage: "",
  };
}

function getReadyProviderCandidates(serviceCode = "tg", appStore = null) {
  if (serviceCode === "wa") {
    const waProviders = appStore && typeof appStore.getWaReadyProviders === "function"
      ? appStore.getWaReadyProviders()
      : {};
    const enabledWa = Object.keys(waProviders).filter(
      (k) => waProviders[k]?.enabled !== false && waProviders[k]?.apiKey && String(waProviders[k].apiKey).trim()
    );
    return enabledWa;
  }

  const tgProviders = appStore && typeof appStore.getTgReadyProviders === "function"
    ? appStore.getTgReadyProviders()
    : getAllTgReadyProviders();

  const enabledTg = Object.keys(tgProviders).filter(
    (k) => tgProviders[k]?.enabled !== false && tgProviders[k]?.apiKey && String(tgProviders[k].apiKey).trim()
  );

  return enabledTg;
}

/**
 * Pull live country prices and stock across ALL enabled providers for tg or wa.
 * Uses a 60s TTL (or forceRefresh) so quantities and prices stay fresh.
 */
async function getReadyCountries(serviceCode = "tg", appStore = null, options = {}) {
  const meta = getReadyServiceMeta(serviceCode);
  const cfg = getReadyServiceConfig(meta.code, appStore);
  const marginPercent = Math.max(0, Number(cfg.profitMarginPercent ?? 30));
  const marginMultiplier = 1 + marginPercent / 100;
  const rateRub = Math.max(1, Number(cfg.exchangeRateRubPerUsd || RUB_PER_USD));

  const candidates = getReadyProviderCandidates(meta.code, appStore);
  const liveResults = [];

  if (candidates.length > 0) {
    const settled = await Promise.allSettled(
      candidates.map(async (provKey) => {
        const provObj = getSmsProvider(provKey) || {};
        const currency = String(provObj.currency || "USD").trim().toUpperCase();
        const data = await getServicePrices(meta.code, provKey, {
          ttlMs: 60 * 1000,
          forceRefresh: Boolean(options.forceRefresh),
        });
        if (!data || typeof data !== "object" || Object.keys(data).length === 0) {
          return null;
        }
        return { provKey, currency, data };
      })
    );
    for (const r of settled) {
      if (r.status === "fulfilled" && r.value) {
        liveResults.push(r.value);
      }
    }
  }

  const hasLiveData = liveResults.length > 0;
  const countries = [];

  if (hasLiveData) {
    // Collect EVERY real country ID returned across all live providers
    const catalogMap = new Map(READY_COUNTRIES.map((c) => [String(c.id), c]));
    const liveIds = new Set();
    for (const lr of liveResults) {
      for (const cid of Object.keys(lr.data)) {
        liveIds.add(String(cid));
      }
    }

    for (const cid of liveIds) {
      let bestCostUsd = null;
      let bestProviderKey = null;
      let totalStock = 0;

      for (const lr of liveResults) {
        const entry = lr.data[cid];
        const svcData = entry?.[meta.code] || entry;
        if (!svcData || typeof svcData !== "object") continue;

        const rawCost = Number(svcData.cost ?? svcData.price ?? 0);
        const rawCount = Number(svcData.count ?? svcData.qty ?? svcData.stock ?? 0);
        const count = Number.isFinite(rawCount) && rawCount > 0 ? Math.floor(rawCount) : 0;

        if (!(rawCost > 0) || count <= 0) continue;

        const costUsd = lr.currency === "RUB" ? rawCost / rateRub : rawCost;
        totalStock += count;

        if (bestCostUsd === null || costUsd < bestCostUsd) {
          bestCostUsd = costUsd;
          bestProviderKey = lr.provKey;
        }
      }

      // STRICT CAPITAL PROTECTION: skip any country without a REAL supplier price AND REAL stock > 0
      if (bestCostUsd === null || totalStock <= 0) continue;

      // Always round UP (with epsilon guard for JS float precision) so owner never loses even a fraction of a cent
      const usdPrice = Math.ceil(bestCostUsd * marginMultiplier * 100 - 1e-9) / 100;
      const rubPrice = Math.ceil(usdPrice * rateRub);
      const known = catalogMap.get(cid);

      countries.push({
        id: cid,
        code: known?.code || `#${cid}`,
        dialCode: known?.dialCode || "",
        name_ar: known?.name_ar || `دولة ${cid}`,
        name_en: known?.name_en || `Country ${cid}`,
        flag: known?.flag || "🌍",
        supplierUsd: Number(bestCostUsd.toFixed(4)),
        priceUsd: usdPrice,
        priceRub: rubPrice,
        stock: totalStock,
        bestProviderKey,
        isLive: true,
        liveProvidersCount: liveResults.length,
        marginPercent,
      });
    }

    // Sort known popular countries first (in catalog order), then by lowest price
    const orderIndex = new Map(READY_COUNTRIES.map((c, idx) => [String(c.id), idx]));
    countries.sort((a, b) => {
      const ia = orderIndex.has(a.id) ? orderIndex.get(a.id) : 9999;
      const ib = orderIndex.has(b.id) ? orderIndex.get(b.id) : 9999;
      if (ia !== ib) return ia - ib;
      return a.priceUsd - b.priceUsd;
    });
  }

  if (options.withMeta) {
    return {
      countries,
      hasLiveData,
      configuredProvidersCount: candidates.length,
      liveProvidersCount: liveResults.length,
    };
  }

  return countries;
}

async function getReadyTelegramCountries(appStore = null, options = {}) {
  return getReadyCountries("tg", appStore, options);
}

/**
 * Build the Inline Keyboard for Ready Numbers (Telegram or WhatsApp)
 */
function buildReadyKeyboard(countriesList, page = 0, totalPages = 1, serviceCode = "tg", displayCurrency = "USD") {
  const meta = getReadyServiceMeta(serviceCode);
  const keyboard = [];

  for (let i = 0; i < countriesList.length; i += 2) {
    const row = [];
    const c1 = countriesList[i];
    const stockTag1 = c1.isLive ? (c1.stock > 0 ? ` (${c1.stock})` : " (0)") : "";
    const p1 = formatUsdInCurrency(c1.priceUsd, displayCurrency);
    row.push({
      text: `${c1.flag}${c1.code}+${c1.dialCode} ¦ ${p1}${stockTag1}`,
      callback_data: `${meta.prefix}:country:${c1.id}:${page}`,
    });

    if (i + 1 < countriesList.length) {
      const c2 = countriesList[i + 1];
      const stockTag2 = c2.isLive ? (c2.stock > 0 ? ` (${c2.stock})` : " (0)") : "";
      const p2 = formatUsdInCurrency(c2.priceUsd, displayCurrency);
      row.push({
        text: `${c2.flag}${c2.code}+${c2.dialCode} ¦ ${p2}${stockTag2}`,
        callback_data: `${meta.prefix}:country:${c2.id}:${page}`,
      });
    }
    keyboard.push(row);
  }

  const pageRow = [];
  const maxPages = Math.min(totalPages, 7);
  for (let p = 0; p < maxPages; p++) {
    pageRow.push({
      text: p === page ? `[${p + 1}]` : `${p + 1}`,
      callback_data: `${meta.prefix}:page:${p}`,
    });
  }
  if (pageRow.length > 1) {
    keyboard.push(pageRow);
  }

  keyboard.push([
    { text: "🔄 تحديث الأسعار والكميات", callback_data: `${meta.prefix}:refresh:${page}` },
  ]);

  keyboard.push([
    { text: "🔙 رجوع", callback_data: "menu:main" },
    { text: "🔍 بحث", callback_data: `${meta.prefix}:search` },
  ]);

  return { inline_keyboard: keyboard };
}

/**
 * Send the main Ready Numbers catalog for Telegram or WhatsApp
 */
async function sendReadyMenu(bot, chatId, user, page = 0, options = {}, serviceCode = "tg") {
  const meta = getReadyServiceMeta(serviceCode);
  const svcConfig = getReadyServiceConfig(meta.code, options.appStore || null);

  if (svcConfig.enabled === false) {
    const pausedText = [
      `⏸️ <b>قسم ${meta.appNameAr} متوقف مؤقتاً للصيانة</b>`,
      `━━━━━━━━━━━━━━━━━━━━`,
      svcConfig.maintenanceMessage || `نعمل على تحديث هذا القسم وسيعود للعمل قريباً.`,
    ].join("\n");
    const pausedMarkup = {
      inline_keyboard: [[{ text: "🔙 القائمة الرئيسية", callback_data: "menu:main" }]],
    };
    if (options.messageId) {
      try {
        return await bot.editMessageText(pausedText, {
          chat_id: chatId,
          message_id: options.messageId,
          parse_mode: "HTML",
          reply_markup: pausedMarkup,
        });
      } catch (_) {}
    }
    return await bot.sendMessage(chatId, pausedText, { parse_mode: "HTML", reply_markup: pausedMarkup });
  }

  const catalog = await getReadyCountries(meta.code, options.appStore || null, {
    forceRefresh: Boolean(options.forceRefresh),
    withMeta: true,
  });
  const allCountries = catalog.countries;

  if (!catalog.hasLiveData || allCountries.length === 0) {
    const isAdmin = isAdminUser(user?.userId || chatId);
    const adminErrLines = [];
    if (isAdmin && catalog.configuredProvidersCount > 0) {
      const candidates = getReadyProviderCandidates(meta.code, options.appStore || null);
      for (const pk of candidates) {
        const lastErr = getLastProviderError(pk);
        if (lastErr) {
          adminErrLines.push(`• <code>${escapeHtml(pk)}</code>: <code>${escapeHtml(lastErr.slice(0, 140))}</code>`);
        }
      }
    }
    const emptyText = [
      `💠  <b>${meta.bannerAr}</b>  💠`,
      `• ⚡ <b>${meta.titleAr}</b> ⚡ •`,
      `━━━━━━━━━━━━━━━━━━━━`,
      catalog.configuredProvidersCount === 0
        ? `⚠️ <b>لم يتم ربط أي مزود API لقسم ${meta.appShortAr} حالياً.</b>\n\n<i>للحفاظ على دقة الأسعار ومنع أي خسارة، لا يتم عرض أسعار تقديرية أو عشوائية.</i>`
        : `🟡 <b>لا تتوفر أرقام حية حالياً أو تعذر جلب الأسعار من المزود.</b>\n\nاضغط «🔄 تحديث» للمحاولة مرة أخرى أو راجع إعدادات المزود من لوحة الإدارة.`,
      ...(adminErrLines.length ? [`\n🔧 <b>سبب الخطأ (ظاهر للمالك فقط):</b>\n${adminErrLines.join("\n")}`] : []),
      `━━━━━━━━━━━━━━━━━━━━`,
    ].join("\n");
    const emptyMarkup = {
      inline_keyboard: [
        [{ text: "🔄 تحديث الأسعار والكميات", callback_data: `${meta.prefix}:refresh:0` }],
        [{ text: "🔙 القائمة الرئيسية", callback_data: "menu:main" }],
      ],
    };
    if (options.messageId) {
      try {
        return await bot.editMessageText(emptyText, {
          chat_id: chatId,
          message_id: options.messageId,
          parse_mode: "HTML",
          reply_markup: emptyMarkup,
        });
      } catch (_) {}
    }
    return await bot.sendMessage(chatId, emptyText, { parse_mode: "HTML", reply_markup: emptyMarkup });
  }

  const totalPages = Math.ceil(allCountries.length / ITEMS_PER_PAGE);
  const safePage = Math.max(0, Math.min(page, totalPages - 1));
  const slice = allCountries.slice(safePage * ITEMS_PER_PAGE, (safePage + 1) * ITEMS_PER_PAGE);

  const liveLine = `🟢 <b>أسعار وكميات حقيقية 100%</b> من <code>${catalog.liveProvidersCount}</code> موقع (<code>${allCountries.length}</code> دولة متوفرة)`;

  const text = [
    `💠  <b>${meta.bannerAr}</b>  💠`,
    `• ⚡ <b>${meta.titleAr}</b> ⚡ •`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `✦ <b>تسليم فوري:</b> الكود يصل مباشرة عند الطلب`,
    `✦ <b>ضمان كامل:</b> إمكانية الإلغاء واسترجاع الرصيد قبل وصول الكود`,
    `✦ ${liveLine}`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `👇 <b>اختر الدولة التي تريد شراء ${meta.itemAr} لها:</b>`,
  ].join("\n");

  const displayCurrency = getUserDisplayCurrency(user);
  const reply_markup = buildReadyKeyboard(slice, safePage, totalPages, meta.code, displayCurrency);

  if (options.messageId) {
    try {
      return await bot.editMessageText(text, {
        chat_id: chatId,
        message_id: options.messageId,
        parse_mode: "HTML",
        reply_markup,
      });
    } catch (_) {}
  }

  return await bot.sendMessage(chatId, text, {
    parse_mode: "HTML",
    reply_markup,
  });
}

async function sendReadyTelegramMenu(bot, chatId, user, page = 0, options = {}) {
  return sendReadyMenu(bot, chatId, user, page, options, "tg");
}

async function sendReadyWhatsAppMenu(bot, chatId, user, page = 0, options = {}) {
  return sendReadyMenu(bot, chatId, user, page, options, "wa");
}

/**
 * Send Details for a specific country
 */
async function sendReadyCountryDetails(bot, chatId, user, countryId, page = 0, options = {}, serviceCode = "tg") {
  const meta = getReadyServiceMeta(serviceCode);
  const allCountries = await getReadyCountries(meta.code, options.appStore || null);
  const country = allCountries.find((c) => String(c.id) === String(countryId));

  if (!country) {
    const oosText = [
      `⚠️ <b>نفد المخزون الحي لهذه الدولة حالياً أو لم يعد السعر متوفراً.</b>`,
      `اضغط «🔄 تحديث القائمة» لعرض الدول المتاحة بالأسعار الحقيقية.`,
    ].join("\n");
    const oosMarkup = {
      inline_keyboard: [
        [{ text: "🔄 تحديث القائمة", callback_data: `${meta.prefix}:refresh:${page}` }],
        [{ text: "🔙 القائمة الرئيسية", callback_data: "menu:main" }],
      ],
    };
    if (options.messageId) {
      try {
        return await bot.editMessageText(oosText, {
          chat_id: chatId,
          message_id: options.messageId,
          parse_mode: "HTML",
          reply_markup: oosMarkup,
        });
      } catch (_) {}
    }
    return await bot.sendMessage(chatId, oosText, { parse_mode: "HTML", reply_markup: oosMarkup });
  }

  const userBal = Number(user.balance || 0);
  const displayCurrency = getUserDisplayCurrency(user);
  const displayBal = formatUserBalance(user);
  const displayPrice = formatUsdInCurrency(country.priceUsd, displayCurrency);

  const text = [
    `💠  <b>${meta.bannerAr}</b>  💠`,
    `• ⚡ <b>${meta.headerBadgeAr}</b> ⚡ •`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `🌍 <b>الدولة:</b> ${country.flag} ${country.name_ar} (<code>+${country.dialCode}</code>)`,
    `📱 <b>الخدمة:</b> ${meta.appNameAr}`,
    `💰 <b>السعر:</b> <code>${displayPrice}</code>${displayCurrency !== "USD" ? ` (<code>$${country.priceUsd}</code>)` : ""}`,
    `📦 <b>المخزون المتوفر:</b> ${country.stock} رقم متاح الآن`,
    `🛡️ <b>الضمان:</b> كود فوري وتلقائي 100% ⚡`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `💳 <b>رصيدك الحالي:</b> <code>${displayBal}</code>`,
    userBal < country.priceRub
      ? `\n⚠️ <i>رصيدك غير كافٍ، يرجى شحن حسابك أولاً لإتمام الشراء.</i>`
      : `\n✅ <i>سيتم خصم السعر من رصيدك فور الضغط على تأكيد الشراء.</i>`,
  ].join("\n");

  const keyboard = [
    [
      {
        text: `🛒 تأكيد شراء ${meta.itemAr} (${displayPrice})`,
        callback_data: `${meta.prefix}:buy:${country.id}:${page}`,
      },
    ],
    [{ text: "🔙 عودة لقائمة الدول", callback_data: `${meta.prefix}:page:${page}` }],
  ];

  const reply_markup = { inline_keyboard: keyboard };

  if (options.messageId) {
    try {
      return await bot.editMessageText(text, {
        chat_id: chatId,
        message_id: options.messageId,
        parse_mode: "HTML",
        reply_markup,
      });
    } catch (_) {}
  }

  return await bot.sendMessage(chatId, text, {
    parse_mode: "HTML",
    reply_markup,
  });
}

async function sendCountryDetails(bot, chatId, user, countryId, page = 0, options = {}) {
  return sendReadyCountryDetails(bot, chatId, user, countryId, page, options, "tg");
}

/**
 * Handle Country Search for tg or wa
 */
async function handleReadyServiceSearch(bot, chatId, user, queryText, serviceCode = "tg", appStore = null) {
  const meta = getReadyServiceMeta(serviceCode);
  const allCountries = await getReadyCountries(meta.code, appStore);
  const q = String(queryText || "").trim().toLowerCase().replace("+", "");

  const filtered = allCountries.filter(
    (c) =>
      c.name_ar.toLowerCase().includes(q) ||
      c.name_en.toLowerCase().includes(q) ||
      c.code.toLowerCase().includes(q) ||
      c.dialCode.includes(q)
  );

  if (!filtered.length) {
    return await bot.sendMessage(
      chatId,
      `❌ لم يتم العثور على أي دولة تطابق: <b>${queryText}</b>\nيرجى المحاولة باسم الدولة (مثل: السعودية أو مصر) أو كود الاتصال (مثل: 966 أو 20).`,
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [[{ text: "🔙 عودة لقائمة الأرقام", callback_data: `${meta.prefix}:page:0` }]],
        },
      }
    );
  }

  const text = [
    `💠  <b>نتائج البحث (${meta.appShortAr}) عن:</b> <i>${queryText}</i>`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `اختر الدولة للشراء مباشرة:`,
  ].join("\n");

  const reply_markup = buildReadyKeyboard(filtered.slice(0, 20), 0, 1, meta.code, getUserDisplayCurrency(user));
  return await bot.sendMessage(chatId, text, {
    parse_mode: "HTML",
    reply_markup,
  });
}

async function handleReadySearch(bot, chatId, user, queryText) {
  return handleReadyServiceSearch(bot, chatId, user, queryText, "tg");
}

/**
 * Execute Purchase of a Ready Number (Telegram or WhatsApp)
 */
async function executeReadyBuy(bot, chatId, user, countryId, page, appStore, serviceCode = "tg", appContext = null) {
  const meta = getReadyServiceMeta(serviceCode);
  const svcConfig = getReadyServiceConfig(meta.code, appStore);
  if (svcConfig.enabled === false) {
    return await bot.sendMessage(
      chatId,
      `⏸️ <b>عذراً، قسم ${meta.appNameAr} متوقف مؤقتاً للصيانة.</b>`,
      {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: "🔙 القائمة الرئيسية", callback_data: "menu:main" }]] },
      }
    );
  }

  const providerCandidates = getReadyProviderCandidates(meta.code, appStore);
  if (!providerCandidates.length) {
    return await bot.sendMessage(
      chatId,
      `⚠️ <b>لا توجد مواقع مفعّلة ومربوطة بـ API لقسم ${meta.appNameAr} حالياً.</b>\nيرجى المحاولة لاحقاً أو التواصل مع الدعم.`,
      {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: "🔙 القائمة الرئيسية", callback_data: "menu:main" }]] },
      }
    );
  }

  // STRICT ANTI-LOSS GUARD: always force-refresh the live supplier price & stock right before buying
  const allCountries = await getReadyCountries(meta.code, appStore, { forceRefresh: true });
  const country = allCountries.find((c) => String(c.id) === String(countryId));

  if (!country || !country.isLive || !(country.stock > 0) || !(country.supplierUsd > 0) || country.priceUsd < country.supplierUsd) {
    return await bot.sendMessage(
      chatId,
      [
        `⚠️ <b>تعذر إتمام الشراء لحماية السعر والمخزون!</b>`,
        `━━━━━━━━━━━━━━━━━━━━`,
        `انتهى المخزون الحي لهذه الدولة أو تغيّر سعرها لدى المزود الآن.`,
        `لم يتم خصم أي مبلغ من رصيدك.`,
      ].join("\n"),
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [{ text: "🔄 تحديث القائمة", callback_data: `${meta.prefix}:refresh:${page}` }],
            [{ text: "🔙 القائمة الرئيسية", callback_data: "menu:main" }],
          ],
        },
      }
    );
  }

  const currentUser = appStore && typeof appStore.findUserById === "function"
    ? (appStore.findUserById(user.userId) || user)
    : user;
  const currentBal = Number(currentUser.balance || 0);

  const displayCurrency = getUserDisplayCurrency(currentUser);
  const displayPrice = formatUsdInCurrency(country.priceUsd, displayCurrency);
  const displayBal = formatUserBalance(currentUser);

  if (currentBal < country.priceRub) {
    return await bot.sendMessage(
      chatId,
      [
        `❌ <b>عذراً، رصيدك الحالي غير كافٍ!</b>`,
        `━━━━━━━━━━━━━━━━━━━━`,
        `💰 سعر الرقم: <code>${displayPrice}</code>`,
        `💳 رصيدك الحالي: <code>${displayBal}</code>`,
        `━━━━━━━━━━━━━━━━━━━━`,
        `يرجى شحن رصيدك لتتمكن من إتمام عملية الشراء بنجاح.`,
      ].join("\n"),
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [{ text: "💰 شحن الرصيد الآن", callback_data: "service:balance_topup", style: "success" }],
            [{ text: "🔙 عودة لقائمة الدول", callback_data: `${meta.prefix}:page:${page}` }],
          ],
        },
      }
    );
  }

  const waitMsg = await bot.sendMessage(
    chatId,
    `⏳ <b>جاري استخراج وتجهيز ${meta.itemAr} لدولة ${country.flag} ${country.name_ar}...</b>`,
    { parse_mode: "HTML" }
  );

  let chosenProvider = country.bestProviderKey || providerCandidates[0];
  let responseText = null;

  const orderedProviders = [
    ...(country.bestProviderKey && providerCandidates.includes(country.bestProviderKey) ? [country.bestProviderKey] : []),
    ...providerCandidates.filter((k) => k !== country.bestProviderKey),
  ];

  for (const provKey of orderedProviders) {
    try {
      const res = await requestNumber(meta.code, country.id, provKey);
      if (res && res.includes("ACCESS_NUMBER")) {
        responseText = res;
        chosenProvider = provKey;
        break;
      }
    } catch (_) {}
  }

  if (!responseText || !responseText.startsWith("ACCESS_NUMBER:")) {
    if (waitMsg && waitMsg.message_id) {
      try {
        await bot.deleteMessage(chatId, waitMsg.message_id);
      } catch (_) {}
    }

    return await bot.sendMessage(
      chatId,
      [
        `⚠️ <b>عذراً، نفد المخزون المؤقت لـ ${meta.itemAr} في دولة ${country.flag} ${country.name_ar}!</b>`,
        `━━━━━━━━━━━━━━━━━━━━`,
        `يرجى اختيار دولة أخرى أو المحاولة مجدداً بعد قليل.`,
      ].join("\n"),
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [{ text: "🔄 اختيار دولة أخرى", callback_data: `${meta.prefix}:page:${page}` }],
            [{ text: "🔙 القائمة الرئيسية", callback_data: "menu:main" }],
          ],
        },
      }
    );
  }

  const [, activationId, rawNumber] = responseText.split(":");
  const phoneNumber = String(rawNumber || "").replace(/[^0-9]/g, "");

  appStore.deductBalance(user.userId, country.priceRub);
  appStore.incrementTransactions(user.userId);
  const actualMargin = Math.max(0, Number(svcConfig.profitMarginPercent ?? 30));
  const profitRub = actualMargin > 0
    ? Math.max(1, Math.round(country.priceRub - country.priceRub / (1 + actualMargin / 100)))
    : 0;
  appStore.addProfit(profitRub);

  const purchaseTx = appStore.addTransaction({
    userId: user.userId,
    type: meta.txType,
    serviceKey: meta.code === "wa" ? "whatsapp_ready" : "telegram_ready",
    activationId,
    number: phoneNumber,
    amount: country.priceRub,
    currency: "RUB",
    status: "pending",
    details: {
      activationId,
      number: phoneNumber,
      countryId: country.id,
      countryName: country.name_ar,
      flag: country.flag,
      dialCode: country.dialCode,
      supplierUsd: country.supplierUsd,
      priceUsd: country.priceUsd,
      priceRub: country.priceRub,
      profitRub,
      providerKey: chosenProvider,
      service: meta.code,
    },
  });

  if (waitMsg && waitMsg.message_id) {
    try {
      await bot.deleteMessage(chatId, waitMsg.message_id);
    } catch (_) {}
  }

  const successText = [
    `💠  <b>${meta.bannerAr}</b>  💠`,
    `✅ <b>تم استخراج ${meta.itemAr} جاهز بنجاح!</b>`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `🌍 <b>الدولة:</b> ${country.flag} ${country.name_ar} (<code>+${country.dialCode}</code>)`,
    `📞 <b>الرقم:</b> <code>+${phoneNumber}</code>`,
    `🔑 <b>كود التفعيل:</b> ⏳ <b>في انتظار وصول الكود...</b>`,
    `💰 <b>السعر:</b> <code>${displayPrice}</code>`,
    `⏱️ <b>الصلاحية:</b> 20 دقيقة`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `💡 <i>قم بنسخ الرقم وأدخله في تطبيق ${meta.appShortAr} لطلب كود الـ SMS. الكود سيصلك هنا تلقائياً!</i>`,
  ].join("\n");

  const orderMarkup = {
    inline_keyboard: [
      [
        { text: "📋 نسخ الرقم", callback_data: `${meta.prefix}:copy:${phoneNumber}` },
        { text: "🔄 جلب الكود الآن", callback_data: `${meta.prefix}:check:${chosenProvider}:${activationId}:${country.priceRub}` },
      ],
      [
        { text: "❌ إلغاء واسترجاع الرصيد", callback_data: `${meta.prefix}:cancel:${chosenProvider}:${activationId}:${country.priceRub}` },
      ],
      [{ text: "🔙 القائمة الرئيسية", callback_data: "menu:main" }],
    ],
  };

  const sentOrderMsg = await bot.sendMessage(chatId, successText, {
    parse_mode: "HTML",
    reply_markup: orderMarkup,
  });

  startSmsPoller(bot, chatId, user.userId, chosenProvider, activationId, phoneNumber, country, sentOrderMsg?.message_id, appStore, meta.code, purchaseTx?.id, appContext, displayPrice);

  return true;
}

async function executeReadyTelegramBuy(bot, chatId, user, countryId, page, appStore, appContext = null) {
  return executeReadyBuy(bot, chatId, user, countryId, page, appStore, "tg", appContext);
}

/**
 * Background SMS Polling Loop for TG or WA Code
 */
function startSmsPoller(bot, chatId, userId, providerKey, activationId, phoneNumber, country, messageId, appStore, serviceCode = "tg", txId = null, appContext = null, priceLabel = null) {
  const meta = getReadyServiceMeta(serviceCode);
  const createdAt = new Date();
  let attempts = 0;
  const maxAttempts = 120; // 120 * 5s = 10 minutes

  const timer = setInterval(async () => {
    attempts++;
    if (attempts > maxAttempts) {
      clearInterval(timer);
      return;
    }

    try {
      const statusRes = await getSmsStatus(activationId, providerKey);
      const resText = String(statusRes || "").trim();

      if (resText.startsWith("STATUS_OK:")) {
        clearInterval(timer);
        const code = resText.split(":")[1]?.trim();

        if (appStore) {
          if (txId && typeof appStore.updateTransactionById === "function") {
            appStore.updateTransactionById(txId, { status: "completed", code });
          } else if (typeof appStore.getLatestTransactionByActivationId === "function" && typeof appStore.updateTransactionById === "function") {
            const latest = appStore.getLatestTransactionByActivationId(activationId);
            if (latest?.id) {
              appStore.updateTransactionById(latest.id, { status: "completed", code });
            }
          }
        }

        // Publish exact TopSIM activation success card to @TopSiMMM (deduped by activationId)
        publishActivationSuccess(bot, {
          activationId,
          serviceCode: meta.code,
          platformName: meta.code === "wa" ? "WhatsApp" : "Telegram",
          serverLabel: meta.code === "wa" ? "عروض WhatsApp" : "عروض Telegram",
          phoneNumber,
          countryName: country?.name_ar || "غير محدد",
          countryFlag: country?.flag || "🌍",
          userId,
          priceLabel: priceLabel || `${country?.priceRub || 0} ₽`,
          code,
          createdAt,
          finishedAt: new Date(),
          activationType: "تلقائي",
        }, appContext).catch(() => {});

        await bot.sendMessage(
          chatId,
          [
            `🎉 <b>وصل كود تفعيل ${meta.appShortAr} بنجاح!</b> ⚡`,
            `━━━━━━━━━━━━━━━━━━━━`,
            `📞 <b>الرقم:</b> <code>+${phoneNumber}</code>`,
            `🔑 <b>كود التفعيل:</b> <code>${code}</code>`,
            `━━━━━━━━━━━━━━━━━━━━`,
            `✅ <i>تم تفعيل الحساب بنجاح! شكراً لاستخدامك خدماتنا.</i>`,
          ].join("\n"),
          {
            parse_mode: "HTML",
            reply_markup: {
              inline_keyboard: [
                [{ text: meta.buyMoreTextAr, callback_data: `${meta.prefix}:page:0` }],
                [{ text: "🔙 القائمة الرئيسية", callback_data: "menu:main" }],
              ],
            },
          }
        );

        if (messageId) {
          try {
            await bot.editMessageText(
              [
                `💠  <b>${meta.bannerAr}</b>  💠`,
                `✅ <b>تم استلام كود التفعيل بنجاح!</b>`,
                `━━━━━━━━━━━━━━━━━━━━`,
                `🌍 <b>الدولة:</b> ${country.flag} ${country.name_ar}`,
                `📞 <b>الرقم:</b> <code>+${phoneNumber}</code>`,
                `🔑 <b>الكود:</b> <code>${code}</code> ✅`,
                `━━━━━━━━━━━━━━━━━━━━`,
                `<i>الحساب مفعل وجاهز للاستخدام.</i>`,
              ].join("\n"),
              {
                chat_id: chatId,
                message_id: messageId,
                parse_mode: "HTML",
                reply_markup: {
                  inline_keyboard: [
                    [{ text: meta.buyMoreTextAr, callback_data: `${meta.prefix}:page:0` }],
                    [{ text: "🔙 القائمة الرئيسية", callback_data: "menu:main" }],
                  ],
                },
              }
            );
          } catch (_) {}
        }
      } else if (resText === "STATUS_CANCEL") {
        clearInterval(timer);
      }
    } catch (err) {
      logBotError("startSmsPoller", err, { activationId, serviceCode });
    }
  }, 5000);
}

/**
 * Handle Manual SMS Check
 */
async function handleCheckSms(bot, chatId, query, providerKey, activationId, priceRub, appStore, serviceCode = "tg", appContext = null) {
  const meta = getReadyServiceMeta(serviceCode);
  try {
    const statusRes = await getSmsStatus(activationId, providerKey);
    const resText = String(statusRes || "").trim();

    if (resText.startsWith("STATUS_OK:")) {
      const code = resText.split(":")[1]?.trim();
      const tx = appStore && typeof appStore.getLatestTransactionByActivationId === "function"
        ? appStore.getLatestTransactionByActivationId(activationId)
        : null;
      if (tx?.id && typeof appStore.updateTransactionById === "function") {
        appStore.updateTransactionById(tx.id, { status: "completed", code });
      }
      publishActivationSuccess(bot, {
        activationId,
        serviceCode: meta.code,
        platformName: meta.code === "wa" ? "WhatsApp" : "Telegram",
        serverLabel: meta.code === "wa" ? "عروض WhatsApp" : "عروض Telegram",
        phoneNumber: tx?.number || tx?.details?.number || "",
        countryName: tx?.details?.countryName || "غير محدد",
        countryFlag: tx?.details?.flag || "🌍",
        userId: tx?.userId || query.from?.id || 0,
        priceLabel: `${Number(tx?.amount || priceRub || 0)} ₽`,
        code,
        createdAt: tx?.createdAt || new Date(),
        finishedAt: new Date(),
        activationType: "تلقائي",
      }, appContext).catch(() => {});
      await safeTelegramCall("handleCheckSms.ok", () =>
        bot.answerCallbackQuery(query.id, {
          text: `🎉 وصل الكود: ${code}`,
          show_alert: true,
        })
      );
      await bot.sendMessage(
        chatId,
        `🔔 <b>كود التفعيل (${meta.appShortAr}):</b> <code>${code}</code>`,
        { parse_mode: "HTML" }
      );
      return true;
    }

    if (resText === "STATUS_WAIT_CODE") {
      await safeTelegramCall("handleCheckSms.wait", () =>
        bot.answerCallbackQuery(query.id, {
          text: `⏳ لم يصل الكود بعد، يرجى طلب الكود من داخل ${meta.appShortAr} والانتظار ثوانٍ.`,
          show_alert: true,
        })
      );
      return true;
    }

    await safeTelegramCall("handleCheckSms.other", () =>
      bot.answerCallbackQuery(query.id, {
        text: `الحالة: ${resText}`,
        show_alert: false,
      })
    );
    return true;
  } catch (err) {
    await safeTelegramCall("handleCheckSms.err", () =>
      bot.answerCallbackQuery(query.id, {
        text: "تعذر التحقق حالياً، جاري المحاولة تلقائياً.",
        show_alert: false,
      })
    );
    return true;
  }
}

/**
 * Handle Cancel and Refund
 */
async function handleCancelSms(bot, chatId, query, providerKey, activationId, priceRub, appStore, serviceCode = "tg") {
  const meta = getReadyServiceMeta(serviceCode);
  try {
    const existingTx = appStore && typeof appStore.getLatestTransactionByActivationId === "function"
      ? appStore.getLatestTransactionByActivationId(activationId)
      : null;

    if (existingTx && ["cancelled", "refunded", "completed"].includes(String(existingTx.status || "").toLowerCase())) {
      await safeTelegramCall("handleCancelSms.already", () =>
        bot.answerCallbackQuery(query.id, {
          text: existingTx.status === "completed"
            ? "✅ تم استلام كود هذا الرقم بالفعل، لا يمكن إلغاؤه."
            : "ℹ️ تم إلغاء هذا الطلب واسترجاع رصيده مسبقاً.",
          show_alert: true,
        })
      );
      return true;
    }

    const refundAmount = Number(existingTx?.amount || priceRub) || 0;
    try {
      await setSmsStatus(activationId, 8, providerKey); // 8 = cancel at provider
    } catch (_) {}

    if (existingTx?.id && appStore && typeof appStore.updateTransactionById === "function") {
      appStore.updateTransactionById(existingTx.id, { status: "cancelled" });
    }

    if (appStore && typeof appStore.addBalance === "function" && refundAmount > 0) {
      appStore.addBalance(query.from.id, refundAmount);
    }

    await safeTelegramCall("handleCancelSms.done", () =>
      bot.answerCallbackQuery(query.id, {
        text: `✅ تم إلغاء الرقم واسترجاع ${refundAmount} ₽ لرصيدك بنجاح!`,
        show_alert: true,
      })
    );

    await bot.sendMessage(
      chatId,
      `✅ <b>تم إلغاء الطلب واسترجاع المبلغ (${refundAmount} ₽) إلى رصيدك بنجاح.</b>`,
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [{ text: meta.buyMoreTextAr, callback_data: `${meta.prefix}:page:0` }],
            [{ text: "🔙 القائمة الرئيسية", callback_data: "menu:main" }],
          ],
        },
      }
    );
    return true;
  } catch (err) {
    logBotError("handleCancelSms", err, { activationId, serviceCode });
    return false;
  }
}

module.exports = {
  READY_SERVICES,
  getReadyCountries,
  getReadyTelegramCountries,
  sendReadyMenu,
  sendReadyTelegramMenu,
  sendReadyWhatsAppMenu,
  sendReadyCountryDetails,
  sendCountryDetails,
  executeReadyBuy,
  executeReadyTelegramBuy,
  handleReadyServiceSearch,
  handleReadySearch,
  handleCheckSms,
  handleCancelSms,
};
