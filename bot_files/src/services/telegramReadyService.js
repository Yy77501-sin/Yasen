const { getServicePrices, requestNumber, getSmsStatus, setSmsStatus, getLastProviderError } = require("./grizzlyService");
const tgstorexService = require("./tgstorexService");
const tgLionService = require("./tgLionService");
const wsnumxService = require("./wsnumxService");
const { getSmsProvider } = require("../constants/smsProviders");
const { getAllTgReadyProviders } = require("../constants/tgReadyProviders");
const { isAdminUser } = require("../config");
const { logBotError } = require("./errorLogger");
const { safeTelegramCall } = require("./telegramSafe");
const { publishActivationSuccess } = require("./channelService");
const {
  ISO_COUNTRY_META,
  isoToFlag,
  arabicSearchMatches,
  formatAlignedPriceButton,
} = require("../constants/isoCountries");

// Ruble to USD exchange rate and multi-currency formatting helpers
const {
  RUB_PER_USD,
  escapeHtml,
  getUserDisplayCurrency,
  formatUsdInCurrency,
  formatRubInCurrency,
  formatUserBalance,
  formatUsd,
  getUserUsdBalance,
} = require("../utils/formatters");
const { getUserLang } = require("../locales");

const READY_SERVICES = {
  tg: {
    code: "tg",
    prefix: "tg_ready",
    searchState: "TG_READY_SEARCH",
    titleAr: "أرقام تيليجرام جاهزة مع كود فوري ومضمون",
    titleEn: "Ready Telegram Numbers with Instant Guaranteed Code",
    itemAr: "رقم تيليجرام",
    itemEn: "Telegram number",
    appNameAr: "تيليجرام (Telegram) ✈️",
    appNameEn: "Telegram ✈️",
    appShortAr: "تيليجرام",
    appShortEn: "Telegram",
    bannerAr: "𝐓 𝐨 𝐩 𝐒 𝐈 𝐌  |  𝐓𝐆 𝐑𝐞𝐚𝐝𝐲",
    bannerEn: "𝐓 𝐨 𝐩 𝐒 𝐈 𝐌  |  𝐓𝐆 𝐑𝐞𝐚𝐝𝐲",
    buyMoreTextAr: "⚡ شراء رقم تيليجرام آخر",
    buyMoreTextEn: "⚡ Buy Another Telegram Number",
    txType: "tg_ready_purchase",
    headerBadgeAr: "شراء رقم تيليجرام جاهز ومضمون",
    headerBadgeEn: "Buy Ready Guaranteed Telegram Number",
  },
  wa: {
    code: "wa",
    prefix: "wa_ready",
    searchState: "WA_READY_SEARCH",
    titleAr: "أرقام واتساب جاهزة مع كود فوري ومضمون",
    titleEn: "Ready WhatsApp Numbers with Instant Guaranteed Code",
    itemAr: "رقم واتساب",
    itemEn: "WhatsApp number",
    appNameAr: "واتساب (WhatsApp) 🟢",
    appNameEn: "WhatsApp 🟢",
    appShortAr: "واتساب",
    appShortEn: "WhatsApp",
    bannerAr: "𝐓 𝐨 𝐩 𝐒 𝐈 𝐌  |  𝐖𝐀 𝐑𝐞𝐚𝐝𝐲",
    bannerEn: "𝐓 𝐨 𝐩 𝐒 𝐈 𝐌  |  𝐖𝐀 𝐑𝐞𝐚𝐝𝐲",
    buyMoreTextAr: "⚡ شراء رقم واتساب آخر",
    buyMoreTextEn: "⚡ Buy Another WhatsApp Number",
    txType: "wa_ready_purchase",
    headerBadgeAr: "شراء رقم واتساب جاهز ومضمون",
    headerBadgeEn: "Buy Ready Guaranteed WhatsApp Number",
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
  { id: "110", code: "SY", dialCode: "963", name_ar: "سوريا", name_en: "Syria", flag: "🇸🇾", baseUsd: 1.80, defaultStock: 180 },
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

// Per-user selected server (in-memory for maximum speed; defaults to "all")
const selectedReadyServers = new Map();
const selectedReadyOrigins = new Map();

function setReadyOrigin(userId, serviceCode = "tg", origin = "menu:main") {
  const key = `${String(serviceCode === "wa" ? "wa" : "tg")}:${String(userId || 0)}`;
  const val = origin === "menu:digital_hub" ? "menu:digital_hub" : "menu:main";
  selectedReadyOrigins.set(key, val);
  return val;
}

function getReadyOrigin(userId, serviceCode = "tg") {
  const key = `${String(serviceCode === "wa" ? "wa" : "tg")}:${String(userId || 0)}`;
  return selectedReadyOrigins.get(key) || "menu:main";
}

function setSelectedReadyServer(userId, serviceCode = "tg", providerKey = "all") {
  const key = `${String(serviceCode === "wa" ? "wa" : "tg")}:${String(userId || 0)}`;
  const val = String(providerKey || "all").trim() || "all";
  selectedReadyServers.set(key, val);
  return val;
}

function getSelectedReadyServer(userId, serviceCode = "tg") {
  const key = `${String(serviceCode === "wa" ? "wa" : "tg")}:${String(userId || 0)}`;
  return selectedReadyServers.get(key) || "all";
}

function getReadyProvidersMeta(serviceCode = "tg", appStore = null) {
  const candidates = getReadyProviderCandidates(serviceCode, appStore);
  return candidates.map((provKey, idx) => {
    let provObj = null;
    if (serviceCode === "wa" && appStore && typeof appStore.getWaReadyProvider === "function") {
      provObj = appStore.getWaReadyProvider(provKey);
    } else if (serviceCode === "tg" && appStore && typeof appStore.getTgReadyProvider === "function") {
      provObj = appStore.getTgReadyProvider(provKey);
    }
    if (!provObj) {
      provObj = getSmsProvider(provKey) || {};
    }
    const num = idx + 1;
    return {
      key: provKey,
      publicId: `s${num}`,
      name: `Server (${num})`,
      currency: String(provObj?.currency || "USD").trim().toUpperCase(),
      waitMinutes: 20,
    };
  });
}

function resolvePublicServerKey(serviceCode = "tg", appStore = null, serverIdOrKey = "all") {
  const raw = String(serverIdOrKey || "all").trim();
  if (!raw || raw === "all") return "all";
  const match = raw.match(/^s(\d+)$/i);
  if (match) {
    const idx = parseInt(match[1], 10) - 1;
    const candidates = getReadyProviderCandidates(serviceCode, appStore);
    if (idx >= 0 && idx < candidates.length) {
      return candidates[idx];
    }
  }
  const candidates = getReadyProviderCandidates(serviceCode, appStore);
  return candidates.includes(raw) ? raw : "all";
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
 * Pull live country prices and stock across ALL enabled providers (or a single selected server) for tg or wa.
 * Uses a 60s TTL (or forceRefresh) so quantities and prices stay fresh.
 */
async function getReadyCountries(serviceCode = "tg", appStore = null, options = {}) {
  const meta = getReadyServiceMeta(serviceCode);
  const cfg = getReadyServiceConfig(meta.code, appStore);
  const marginPercent = Math.max(0, Number(cfg.profitMarginPercent ?? 30));
  const marginMultiplier = 1 + marginPercent / 100;
  const rateRub = Math.max(1, Number(cfg.exchangeRateRubPerUsd || RUB_PER_USD));

  const allCandidates = getReadyProviderCandidates(meta.code, appStore);
  const requestedProv = String(options.providerKey || "").trim();
  const candidates =
    requestedProv && requestedProv !== "all" && allCandidates.includes(requestedProv)
      ? [requestedProv]
      : allCandidates;
  const liveResults = [];

  if (candidates.length > 0) {
    const settled = await Promise.allSettled(
      candidates.map(async (provKey) => {
        let provObj = null;
        if (meta.code === "wa" && appStore && typeof appStore.getWaReadyProvider === "function") {
          provObj = appStore.getWaReadyProvider(provKey);
        } else if (meta.code === "tg" && appStore && typeof appStore.getTgReadyProvider === "function") {
          provObj = appStore.getTgReadyProvider(provKey);
        }
        if (!provObj) {
          provObj = getSmsProvider(provKey) || {};
        }
        if (tgstorexService.isTgstorexProvider(provObj)) {
          const tgRes = await tgstorexService.getReadyCountries(meta.code, provObj, {
            forceRefresh: Boolean(options.forceRefresh),
          });
          if (!tgRes.ok || !Array.isArray(tgRes.countries) || tgRes.countries.length === 0) {
            return null;
          }
          return { provKey, currency: "USD", isDirectCatalog: true, isTgstorex: true, catalogCountries: tgRes.countries };
        }
        if (tgLionService.isTgLionProvider(provObj) && meta.code === "tg") {
          const lionRes = await tgLionService.getCountries(provObj, {
            forceRefresh: Boolean(options.forceRefresh),
          });
          if (!lionRes.ok || !Array.isArray(lionRes.countries) || lionRes.countries.length === 0) {
            return null;
          }
          return { provKey, currency: "USD", isDirectCatalog: true, isTgLion: true, catalogCountries: lionRes.countries };
        }
        if (wsnumxService.isWsnumxProvider(provObj) && meta.code === "wa") {
          const wsRes = await wsnumxService.getCountries(provObj, {
            forceRefresh: Boolean(options.forceRefresh),
          });
          if (!wsRes.ok || !Array.isArray(wsRes.countries) || wsRes.countries.length === 0) {
            return null;
          }
          return { provKey, currency: "USD", isDirectCatalog: true, isWsnumx: true, catalogCountries: wsRes.countries };
        }
        const currency = String(provObj.currency || "USD").trim().toUpperCase();
        const data = await getServicePrices(meta.code, provKey, {
          ttlMs: 60 * 1000,
          forceRefresh: Boolean(options.forceRefresh),
        });
        if (!data || typeof data !== "object" || Object.keys(data).length === 0) {
          return null;
        }
        return { provKey, currency, isDirectCatalog: false, data };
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
    // Handle ISO-based direct ready catalogs (tgstorex / TGLion / WSnumX) and merge across servers cleanly
    const directResults = liveResults.filter((lr) => lr.isDirectCatalog);
    const smsActivateResults = liveResults.filter((lr) => !lr.isDirectCatalog);

    if (directResults.length > 0) {
      const byIso = new Map();
      const readyDialMap = new Map(READY_COUNTRIES.map((c) => [String(c.code || "").toUpperCase(), c]));
      for (const lr of directResults) {
        for (const sc of lr.catalogCountries) {
          const normId = String(sc.id || sc.iso || "").trim().toUpperCase();
          if (!normId) continue;
          const refMeta = ISO_COUNTRY_META[normId] || {};
          const fallbackMeta = readyDialMap.get(normId) || {};
          const existing = byIso.get(normId);
          if (!existing) {
            byIso.set(normId, {
              ...sc,
              id: normId,
              iso: sc.iso || normId,
              dialCode: sc.dialCode || refMeta.dial || fallbackMeta.dialCode || "",
              name: refMeta.ar || sc.name || fallbackMeta.name_ar || normId,
              nameEn: refMeta.en || sc.nameEn || fallbackMeta.name_en || sc.name || normId,
              flag: sc.flag || fallbackMeta.flag || isoToFlag(normId),
              bestCostUsd: sc.priceUsd,
              bestProviderKey: lr.provKey,
              totalStock: sc.available,
              liveCount: 1,
            });
          } else {
            existing.totalStock += sc.available;
            existing.liveCount += 1;
            if (sc.priceUsd < existing.bestCostUsd) {
              existing.bestCostUsd = sc.priceUsd;
              existing.bestProviderKey = lr.provKey;
            }
          }
        }
      }

      for (const sc of byIso.values()) {
        if (!(sc.bestCostUsd > 0) || !(sc.totalStock > 0)) continue;
        const usdPrice = Math.ceil(sc.bestCostUsd * marginMultiplier * 100 - 1e-9) / 100;
        const rubPrice = Math.ceil(usdPrice * rateRub);
        countries.push({
          id: sc.id,
          code: sc.iso || sc.id,
          dialCode: sc.dialCode || "",
          name_ar: sc.name || `دولة ${sc.id}`,
          name_en: sc.nameEn || sc.name || `Country ${sc.id}`,
          flag: sc.flag || "🌍",
          supplierUsd: Number(sc.bestCostUsd.toFixed(4)),
          priceUsd: usdPrice,
          priceRub: rubPrice,
          stock: sc.totalStock,
          bestProviderKey: sc.bestProviderKey,
          preferNameLabel: true,
          isLive: true,
          liveProvidersCount: directResults.length,
          marginPercent,
        });
      }
      // Sort countries by lowest price, then highest stock
      countries.sort((a, b) => {
        if (a.priceUsd !== b.priceUsd) return a.priceUsd - b.priceUsd;
        return b.stock - a.stock;
      });
    }

    if (smsActivateResults.length > 0) {
      // Collect EVERY real country ID returned across all SMS-Activate providers
      const catalogMap = new Map(READY_COUNTRIES.map((c) => [String(c.id), c]));
      const liveIds = new Set();
      for (const lr of smsActivateResults) {
        for (const cid of Object.keys(lr.data)) {
          liveIds.add(String(cid));
        }
      }

      for (const cid of liveIds) {
        let bestCostUsd = null;
        let bestProviderKey = null;
        let totalStock = 0;

        for (const lr of smsActivateResults) {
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
          preferNameLabel: false,
          isLive: true,
          liveProvidersCount: smsActivateResults.length,
          marginPercent,
        });
      }

      if (directResults.length === 0) {
        const orderIndex = new Map(READY_COUNTRIES.map((c, idx) => [String(c.id), idx]));
        countries.sort((a, b) => {
          const ia = orderIndex.has(a.id) ? orderIndex.get(a.id) : 9999;
          const ib = orderIndex.has(b.id) ? orderIndex.get(b.id) : 9999;
          if (ia !== ib) return ia - ib;
          return a.priceUsd - b.priceUsd;
        });
      }
    }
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
function buildReadyKeyboard(countriesList, page = 0, totalPages = 1, serviceCode = "tg", displayCurrency = "USD", backCallback = "menu:main", lang = "ar") {
  const meta = getReadyServiceMeta(serviceCode);
  const isEn = lang === "en";
  const keyboard = [];

  const formatBtnLabel = (c) => {
    const p = formatUsdInCurrency(c.priceUsd, "USD");
    const cName = isEn ? (c.name_en || c.name_ar) : (c.name_ar || c.name_en);
    // Always display Flag + Country Name uniformly with strict BiDi marks
    // so every button keeps name on one side and price on the opposite side.
    return formatAlignedPriceButton(`${c.flag} ${cName}`, p, isEn);
  };

  for (let i = 0; i < countriesList.length; i += 2) {
    const row = [];
    const c1 = countriesList[i];
    row.push({
      text: formatBtnLabel(c1),
      callback_data: `${meta.prefix}:country:${c1.id}:${page}`,
    });

    if (i + 1 < countriesList.length) {
      const c2 = countriesList[i + 1];
      row.push({
        text: formatBtnLabel(c2),
        callback_data: `${meta.prefix}:country:${c2.id}:${page}`,
      });
    }
    keyboard.push(row);
  }

  // Sliding full pagination so ALL countries (including page 8+, e.g. Syria) are reachable
  if (totalPages > 1) {
    const windowSize = 5;
    let startPage = Math.max(0, page - Math.floor(windowSize / 2));
    let endPage = Math.min(totalPages, startPage + windowSize);
    if (endPage - startPage < windowSize) {
      startPage = Math.max(0, endPage - windowSize);
    }

    const pageRow = [];
    for (let p = startPage; p < endPage; p++) {
      pageRow.push({
        text: p === page ? `[${p + 1}]` : `${p + 1}`,
        callback_data: `${meta.prefix}:page:${p}`,
      });
    }
    keyboard.push(pageRow);

    if (totalPages > windowSize || page > 0 || page < totalPages - 1) {
      const navRow = [];
      if (page > 0) {
        navRow.push({
          text: isEn ? "⬅️ Prev" : "⬅️ السابق",
          callback_data: `${meta.prefix}:page:${page - 1}`,
        });
      }
      navRow.push({
        text: `📄 ${page + 1} / ${totalPages}`,
        callback_data: "noop",
      });
      if (page < totalPages - 1) {
        navRow.push({
          text: isEn ? "Next ➡️" : "التالي ➡️",
          callback_data: `${meta.prefix}:page:${page + 1}`,
        });
      }
      keyboard.push(navRow);
    }
  }

  keyboard.push([
    { text: isEn ? "🔄 Refresh Prices & Stock" : "🔄 تحديث الأسعار والكميات", callback_data: `${meta.prefix}:refresh:${page}` },
  ]);

  keyboard.push([
    { text: isEn ? "🖥️ Switch Server" : "🖥️ تغيير السيرفر", callback_data: `${meta.prefix}:servers` },
    { text: isEn ? "🔍 Search" : "🔍 بحث", callback_data: `${meta.prefix}:search` },
  ]);

  keyboard.push([
    {
      text: backCallback === "menu:digital_hub"
        ? (isEn ? "🔙 Back to Digital Hub" : "🔙 رجوع إلى الرشق والخدمات")
        : (isEn ? "🔙 Main Menu" : "🔙 القائمة الرئيسية"),
      callback_data: backCallback,
    },
  ]);

  return { inline_keyboard: keyboard };
}

/**
 * Send the Server Selection Menu FIRST when user taps Ready Telegram (or Ready WhatsApp servers button).
 * Servers are stacked vertically (1 per row).
 */
async function sendReadyServersMenu(bot, chatId, user, options = {}, serviceCode = "tg") {
  const lang = getUserLang(user);
  const isEn = lang === "en";
  const meta = getReadyServiceMeta(serviceCode);
  const svcConfig = getReadyServiceConfig(meta.code, options.appStore || null);
  const appNameLabel = isEn ? meta.appNameEn : meta.appNameAr;

  if (svcConfig.enabled === false) {
    const pausedText = isEn
      ? [
          `⏸️ <b>${appNameLabel} is temporarily paused for maintenance</b>`,
          `━━━━━━━━━━━━━━━━━━━━`,
          svcConfig.maintenanceMessage || "We are updating this section and will be back shortly.",
        ].join("\n")
      : [
          `⏸️ <b>قسم ${appNameLabel} متوقف مؤقتاً للصيانة</b>`,
          `━━━━━━━━━━━━━━━━━━━━`,
          svcConfig.maintenanceMessage || `نعمل على تحديث هذا القسم وسيعود للعمل قريباً.`,
        ].join("\n");
    const pausedMarkup = {
      inline_keyboard: [[{ text: isEn ? "🔙 Main Menu" : "🔙 القائمة الرئيسية", callback_data: "menu:main" }]],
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

  const providers = getReadyProvidersMeta(meta.code, options.appStore || null);
  const RLM = isEn ? "" : "\u200F";
  const displayBal = formatUserBalance(user);
  const isWa = meta.code === "wa";

  const textLines = isEn
    ? (isWa
        ? [
            "<b>Buy Ready WhatsApp Numbers</b>",
            "",
            "• Guaranteed OTP delivery & activation.",
            "• High quality & verified numbers.",
            "• Automatic balance refund if code doesn't arrive.",
            "",
            `Your Balance = <code>${escapeHtml(displayBal)} USD</code>`,
            "",
            "⬇️ Choose a server below:",
          ]
        : [
            "<b>Buy Ready Telegram Accounts</b>",
            "",
            "• Guaranteed OTP delivery & activation.",
            "• High quality accounts [No Spam].",
            "• Instant resend code support.",
            "",
            `Your Balance = <code>${escapeHtml(displayBal)} USD</code>`,
            "",
            "⬇️ Choose a server below:",
          ])
    : (isWa
        ? [
            `${RLM}<b>شراء أرقام واتساب جاهزة.</b>`,
            ``,
            `${RLM}ضمان استلام الكود والتفعيل.`,
            `${RLM}أرقام عالية الجودة ومضمونة.`,
            `${RLM}استرجاع الرصيد تلقائياً عند عدم وصول الكود.`,
            ``,
            `${RLM}إجمالي رصيدك = <code>${escapeHtml(displayBal)} USD</code>`,
          ]
        : [
            `${RLM}<b>شراء حسابات تيليجرام جاهزة.</b>`,
            ``,
            `${RLM}ضمان استلام الكود والتفعيل.`,
            `${RLM}حسابات عالية الجودة [No Spam].`,
            `${RLM}يمكنك الحصول على الرمز مرة أخرى.`,
            ``,
            `${RLM}إجمالي رصيدك = <code>${escapeHtml(displayBal)} USD</code>`,
          ]);

  const rows = [];
  if (providers.length > 0) {
    providers.forEach((p, idx) => {
      rows.push([
        {
          text: isEn ? `🖥️ Server ${idx + 1}` : `🖥️ سيرفر ${idx + 1}`,
          callback_data: `${meta.prefix}:server:${p.publicId}`,
        },
      ]);
    });
  } else {
    textLines.push("", isEn ? "⚠️ No servers available right now." : `${RLM}⚠️ لا توجد سيرفرات متوفرة حالياً.`);
  }
  const backCb = options.returnTo === "menu:digital_hub"
    ? "menu:digital_hub"
    : getReadyOrigin(user?.userId || chatId, meta.code);
  rows.push([
    {
      text: backCb === "menu:digital_hub"
        ? (isEn ? "🔙 Back to Digital Hub" : "🔙 رجوع إلى الرشق والخدمات")
        : (isEn ? "🔙 Back" : "🔙 رجوع"),
      callback_data: backCb,
    },
  ]);

  const reply_markup = { inline_keyboard: rows };
  const text = textLines.join("\n");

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

/**
 * Send the main Ready Numbers catalog for Telegram or WhatsApp
 */
async function sendReadyMenu(bot, chatId, user, page = 0, options = {}, serviceCode = "tg") {
  const lang = getUserLang(user);
  const isEn = lang === "en";
  const meta = getReadyServiceMeta(serviceCode);
  const svcConfig = getReadyServiceConfig(meta.code, options.appStore || null);
  const appNameLabel = isEn ? meta.appNameEn : meta.appNameAr;
  const appShortLabel = isEn ? meta.appShortEn : meta.appShortAr;
  const bannerLabel = isEn ? meta.bannerEn : meta.bannerAr;
  const titleLabel = isEn ? meta.titleEn : meta.titleAr;
  const itemLabel = isEn ? meta.itemEn : meta.itemAr;

  if (svcConfig.enabled === false) {
    const pausedText = isEn
      ? [
          `⏸️ <b>${appNameLabel} is temporarily paused for maintenance</b>`,
          `━━━━━━━━━━━━━━━━━━━━`,
          svcConfig.maintenanceMessage || "We are updating this section and will be back shortly.",
        ].join("\n")
      : [
          `⏸️ <b>قسم ${appNameLabel} متوقف مؤقتاً للصيانة</b>`,
          `━━━━━━━━━━━━━━━━━━━━`,
          svcConfig.maintenanceMessage || `نعمل على تحديث هذا القسم وسيعود للعمل قريباً.`,
        ].join("\n");
    const pausedMarkup = {
      inline_keyboard: [[{ text: isEn ? "🔙 Main Menu" : "🔙 القائمة الرئيسية", callback_data: "menu:main" }]],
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

  const activeServer = String(options.providerKey || getSelectedReadyServer(user?.userId || chatId, meta.code) || "all");
  const catalog = await getReadyCountries(meta.code, options.appStore || null, {
    forceRefresh: Boolean(options.forceRefresh),
    providerKey: activeServer !== "all" ? activeServer : undefined,
    withMeta: true,
  });
  const allCountries = catalog.countries;

  if (!catalog.hasLiveData || allCountries.length === 0) {
    const isAdmin = isAdminUser(user?.userId || chatId);
    const adminErrLines = [];
    const backCb = getReadyOrigin(user?.userId || chatId, meta.code);
    if (isAdmin && catalog.configuredProvidersCount > 0) {
      const candidates = getReadyProviderCandidates(meta.code, options.appStore || null);
      for (const pk of candidates) {
        let provObj = null;
        if (meta.code === "wa" && options.appStore?.getWaReadyProvider) {
          provObj = options.appStore.getWaReadyProvider(pk);
        } else if (meta.code === "tg" && options.appStore?.getTgReadyProvider) {
          provObj = options.appStore.getTgReadyProvider(pk);
        }
        if (!provObj) provObj = getSmsProvider(pk) || {};
        const lastErr = tgstorexService.isTgstorexProvider(provObj)
          ? tgstorexService.getLastTgstorexError()
          : tgLionService.isTgLionProvider(provObj)
            ? tgLionService.getLastTgLionError(pk)
            : wsnumxService.isWsnumxProvider(provObj)
              ? wsnumxService.getLastWsnumxError(pk)
              : getLastProviderError(pk);
        if (lastErr) {
          adminErrLines.push(`• <code>${escapeHtml(pk)}</code>: <code>${escapeHtml(lastErr.slice(0, 140))}</code>`);
        }
      }
    }
    const adminEnvHint = meta.code === "wa"
      ? "<code>WSNUMX_API_KEY</code>"
      : "<code>TGSTOREX_API_KEY</code> أو <code>TGLION_API_KEY</code> و<code>TGLION_USER_ID</code>";
    const emptyText = isEn
      ? [
          `💠  <b>${bannerLabel}</b>  💠`,
          `• ⚡ <b>${titleLabel}</b> ⚡ •`,
          `━━━━━━━━━━━━━━━━━━━━`,
          catalog.configuredProvidersCount === 0
            ? `⚠️ <b>No API provider is configured for ${appShortLabel} right now.</b>`
            : `🟡 <b>No live numbers available right now.</b>\n\nTap «🔄 Refresh» to retry.`,
          ...(adminErrLines.length ? [`\n🔧 <b>Error (Admin only):</b>\n${adminErrLines.join("\n")}`] : []),
          `━━━━━━━━━━━━━━━━━━━━`,
        ].join("\n")
      : [
          `💠  <b>${bannerLabel}</b>  💠`,
          `• ⚡ <b>${titleLabel}</b> ⚡ •`,
          `━━━━━━━━━━━━━━━━━━━━`,
          catalog.configuredProvidersCount === 0
            ? `⚠️ <b>لم يتم ربط أي مزود API لقسم ${appShortLabel} حالياً.</b>\n\n<i>للحفاظ على دقة الأسعار ومنع أي خسارة، لا يتم عرض أسعار تقديرية أو عشوائية.</i>${isAdmin ? `\n\n🔧 <i>للمالك: أضف ${adminEnvHint} في متغيرات البيئة على Render أو أضف المزود من لوحة الإدارة.</i>` : ""}`
            : `🟡 <b>لا تتوفر أرقام حية حالياً أو تعذر جلب الأسعار من المزود.</b>\n\nاضغط «🔄 تحديث» للمحاولة مرة أخرى أو راجع إعدادات المزود من لوحة الإدارة.`,
          ...(adminErrLines.length ? [`\n🔧 <b>سبب الخطأ (ظاهر للمالك فقط):</b>\n${adminErrLines.join("\n")}`] : []),
          `━━━━━━━━━━━━━━━━━━━━`,
        ].join("\n");
    const emptyMarkup = {
      inline_keyboard: [
        [{ text: isEn ? "🔄 Refresh Prices & Stock" : "🔄 تحديث الأسعار والكميات", callback_data: `${meta.prefix}:refresh:0` }],
        [{
          text: backCb === "menu:digital_hub"
            ? (isEn ? "🔙 Back to Digital Hub" : "🔙 رجوع إلى الرشق والخدمات")
            : (isEn ? "🔙 Main Menu" : "🔙 القائمة الرئيسية"),
          callback_data: backCb,
        }],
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

  const text = isEn
    ? [
        `💠  <b>${bannerLabel}</b>  💠`,
        `• ⚡ <b>${titleLabel}</b> ⚡ •`,
        `━━━━━━━━━━━━━━━━━━━━`,
        `✦ <b>Instant Delivery:</b> Code arrives immediately upon request`,
        `✦ <b>Full Protection:</b> Automatic refund if code fails to arrive`,
        `✦ 🟢 <b>100% Live Stock & USD Prices</b> (${allCountries.length} countries available)`,
        `━━━━━━━━━━━━━━━━━━━━`,
        `👇 <b>Choose a country to buy your ${itemLabel}:</b>`,
      ].join("\n")
    : [
        `💠  <b>${bannerLabel}</b>  💠`,
        `• ⚡ <b>${titleLabel}</b> ⚡ •`,
        `━━━━━━━━━━━━━━━━━━━━`,
        `✦ <b>تسليم فوري:</b> الكود يصل مباشرة عند الطلب`,
        `✦ <b>ضمان كامل:</b> إمكانية الإلغاء واسترجاع الرصيد قبل وصول الكود`,
        `✦ 🟢 <b>أسعار وكميات حقيقية 100%</b> من <code>${catalog.liveProvidersCount}</code> موقع (<code>${allCountries.length}</code> دولة متوفرة)`,
        `━━━━━━━━━━━━━━━━━━━━`,
        `👇 <b>اختر الدولة التي تريد شراء ${itemLabel} لها:</b>`,
      ].join("\n");

  const reply_markup = buildReadyKeyboard(slice, safePage, totalPages, meta.code, "USD", getReadyOrigin(user?.userId || chatId, meta.code), lang);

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
  const lang = getUserLang(user);
  const isEn = lang === "en";
  const meta = getReadyServiceMeta(serviceCode);
  const activeServer = String(options.providerKey || getSelectedReadyServer(user?.userId || chatId, meta.code) || "all");
  const allCountries = await getReadyCountries(meta.code, options.appStore || null, {
    providerKey: activeServer !== "all" ? activeServer : undefined,
  });
  const country = allCountries.find((c) => String(c.id) === String(countryId));

  if (!country) {
    const oosText = isEn
      ? "⚠️ <b>Live stock for this country just sold out or price is unavailable.</b>\nTap «🔄 Refresh List» to load available countries."
      : `⚠️ <b>نفد المخزون الحي لهذه الدولة حالياً أو لم يعد السعر متوفراً.</b>\nاضغط «🔄 تحديث القائمة» لعرض الدول المتاحة بالأسعار الحقيقية.`;
    const oosMarkup = {
      inline_keyboard: [
        [{ text: isEn ? "🔄 Refresh List" : "🔄 تحديث القائمة", callback_data: `${meta.prefix}:refresh:${page}` }],
        [{ text: isEn ? "🔙 Main Menu" : "🔙 القائمة الرئيسية", callback_data: "menu:main" }],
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

  const displayBal = formatUserBalance(user);
  const displayPrice = formatUsdInCurrency(country.priceUsd, "USD");
  const countryName = isEn ? (country.name_en || country.name_ar) : (country.name_ar || country.name_en);
  const appNameLabel = isEn ? meta.appNameEn : meta.appNameAr;

  const text = isEn
    ? [
        `<b>${appNameLabel}</b>`,
        `━━━━━━━━━━━━━━━━━━━`,
        `Country: ${country.flag} ${countryName} (<code>+${country.dialCode}</code>)`,
        `Price: <code>${displayPrice} USD</code>`,
        `Available Stock: <code>${country.stock}</code>`,
        `Your Balance: <code>${displayBal} USD</code>`,
      ].join("\n")
    : [
        `<b>${appNameLabel}</b>`,
        `━━━━━━━━━━━━━━━━━━━`,
        `الدولة: ${country.flag} ${countryName} (<code>+${country.dialCode}</code>)`,
        `السعر: <code>${displayPrice} USD</code>`,
        `المتاح: <code>${country.stock}</code>`,
        `رصيدك: <code>${displayBal} USD</code>`,
      ].join("\n");

  const keyboard = [
    [
      {
        text: isEn ? `Buy (${displayPrice})` : `شراء (${displayPrice})`,
        callback_data: `${meta.prefix}:buy:${country.id}:${page}`,
      },
    ],
    [{ text: isEn ? "🔙 Back" : "🔙 رجوع", callback_data: `${meta.prefix}:page:${page}` }],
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
  const lang = getUserLang(user);
  const isEn = lang === "en";
  const meta = getReadyServiceMeta(serviceCode);
  const activeServer = getSelectedReadyServer(user?.userId || chatId, meta.code);
  const allCountries = await getReadyCountries(meta.code, appStore, {
    providerKey: activeServer !== "all" ? activeServer : undefined,
  });
  const qClean = String(queryText || "").trim().replace(/\+/g, "");
  const qDigits = String(queryText || "").replace(/\D+/g, "");

  const filtered = allCountries.filter((c) => {
    const dialClean = String(c.dialCode || "").replace(/\D+/g, "");
    return (
      (qClean && (arabicSearchMatches(c.name_ar, qClean) || arabicSearchMatches(c.name_en, qClean) || arabicSearchMatches(c.code, qClean))) ||
      (qDigits && dialClean.includes(qDigits))
    );
  });

  if (!filtered.length) {
    return await bot.sendMessage(
      chatId,
      isEn
        ? `❌ No country matched: <b>${escapeHtml(queryText)}</b>\nTry a country name (e.g. Saudi Arabia, Egypt) or dial code (e.g. 966, 20).`
        : `❌ لم يتم العثور على أي دولة تطابق: <b>${escapeHtml(queryText)}</b>\nيرجى المحاولة باسم الدولة (مثل: السعودية أو مصر) أو كود الاتصال (مثل: 966 أو 20).`,
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [[{ text: isEn ? "🔙 Back to Numbers" : "🔙 عودة لقائمة الأرقام", callback_data: `${meta.prefix}:page:0` }]],
        },
      }
    );
  }

  const appShort = isEn ? meta.appShortEn : meta.appShortAr;
  const text = isEn
    ? [
        `💠  <b>Search Results (${appShort}):</b> <i>${escapeHtml(queryText)}</i>`,
        `━━━━━━━━━━━━━━━━━━━━`,
        `Choose a country to buy immediately:`,
      ].join("\n")
    : [
        `💠  <b>نتائج البحث (${appShort}) عن:</b> <i>${escapeHtml(queryText)}</i>`,
        `━━━━━━━━━━━━━━━━━━━━`,
        `اختر الدولة للشراء مباشرة:`,
      ].join("\n");

  const reply_markup = buildReadyKeyboard(filtered.slice(0, 20), 0, 1, meta.code, "USD", getReadyOrigin(user?.userId || chatId, meta.code), lang);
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
async function executeReadyBuy(bot, chatId, user, countryId, page, appStore, serviceCode = "tg", appContext = null, queryId = null) {
  const lang = getUserLang(user);
  const isEn = lang === "en";
  const meta = getReadyServiceMeta(serviceCode);
  const svcConfig = getReadyServiceConfig(meta.code, appStore);
  const appNameLabel = isEn ? meta.appNameEn : meta.appNameAr;
  const appShortLabel = isEn ? meta.appShortEn : meta.appShortAr;
  const itemLabel = isEn ? meta.itemEn : meta.itemAr;
  const alertPopup = async (msgText) => {
    if (!queryId || !bot || typeof bot.answerCallbackQuery !== "function") return false;
    try {
      await bot.answerCallbackQuery(queryId, { text: String(msgText).slice(0, 195), show_alert: false });
      return true;
    } catch (_) {
      return false;
    }
  };

  if (svcConfig.enabled === false) {
    if (await alertPopup(isEn ? `${appNameLabel} is temporarily paused for maintenance.` : `قسم ${appNameLabel} متوقف مؤقتاً للصيانة.`)) return false;
    return await bot.sendMessage(
      chatId,
      isEn ? `⏸️ <b>${appNameLabel} is temporarily paused for maintenance.</b>` : `⏸️ <b>قسم ${appNameLabel} متوقف مؤقتاً للصيانة.</b>`,
      {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: isEn ? "🔙 Back" : "🔙 رجوع", callback_data: "menu:main" }]] },
      }
    );
  }

  const providerCandidates = getReadyProviderCandidates(meta.code, appStore);
  if (!providerCandidates.length) {
    if (await alertPopup(isEn ? "Service is currently unavailable." : "الخدمة غير متاحة حالياً.")) return false;
    return await bot.sendMessage(
      chatId,
      isEn ? "⚠️ <b>Service is currently unavailable.</b>" : `⚠️ <b>الخدمة غير متاحة حالياً.</b>`,
      {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: isEn ? "🔙 Back" : "🔙 رجوع", callback_data: "menu:main" }]] },
      }
    );
  }

  const currentUser = appStore && typeof appStore.findUserById === "function"
    ? (appStore.findUserById(user.userId) || user)
    : user;
  const currentBalUsd = getUserUsdBalance(currentUser);
  const displayBal = formatUserBalance(currentUser);

  const activeServer = getSelectedReadyServer(user?.userId || chatId, meta.code);
  const cachedCountries = await getReadyCountries(meta.code, appStore, {
    forceRefresh: false,
    providerKey: activeServer !== "all" ? activeServer : undefined,
  });
  const cachedCountry = cachedCountries.find((c) => String(c.id) === String(countryId));
  if (queryId && cachedCountry && Number(cachedCountry.priceUsd || 0) > 0 && currentBalUsd + 0.0001 < Number(cachedCountry.priceUsd || 0)) {
    const cachedPriceLabel = formatUsdInCurrency(cachedCountry.priceUsd, "USD");
    await alertPopup(isEn
      ? `⛔ Insufficient balance (${displayBal} USD | Need ${cachedPriceLabel} USD)`
      : `⛔ رصيد الشراء غير كافٍ (${displayBal}) — المطلوب ${cachedPriceLabel}`);
    return false;
  }

  const allCountries = await getReadyCountries(meta.code, appStore, {
    forceRefresh: true,
    providerKey: activeServer !== "all" ? activeServer : undefined,
  });
  const country = allCountries.find((c) => String(c.id) === String(countryId));

  if (!country || !country.isLive || !(country.stock > 0) || !(country.supplierUsd > 0) || country.priceUsd < country.supplierUsd) {
    if (await alertPopup(isEn ? "Out of stock or price changed. No balance was deducted." : "نفد المخزون أو تغيّر السعر حالياً. لم يتم خصم أي مبلغ.")) return false;
    return await bot.sendMessage(
      chatId,
      isEn ? "⚠️ <b>Out of stock or price changed. No balance was deducted.</b>" : `⚠️ <b>نفد المخزون أو تغيّر السعر حالياً. لم يتم خصم أي مبلغ.</b>`,
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [{ text: isEn ? "🔄 Refresh List" : "تحديث القائمة", callback_data: `${meta.prefix}:refresh:${page}` }],
            [{ text: isEn ? "🔙 Back" : "رجوع", callback_data: "menu:main" }],
          ],
        },
      }
    );
  }

  const displayPrice = formatUsdInCurrency(country.priceUsd, "USD");
  const countryName = isEn ? (country.name_en || country.name_ar) : (country.name_ar || country.name_en);

  if (currentBalUsd + 0.0001 < Number(country.priceUsd || 0)) {
    if (await alertPopup(isEn
      ? `⛔ Insufficient balance (${displayBal} USD | Need ${displayPrice} USD)`
      : `⛔ رصيد الشراء غير كافٍ (${displayBal}) — المطلوب ${displayPrice}`)) return false;
    return await bot.sendMessage(
      chatId,
      isEn ? `⚠️ <b>Insufficient balance.</b> (${displayPrice} USD)` : `⚠️ <b>رصيدك غير كافٍ.</b> (${displayPrice})`,
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [{ text: isEn ? "💳 Add Funds" : "شحن الرصيد", callback_data: "service:balance_topup", style: "primary" }],
            [{ text: isEn ? "🔙 Back" : "رجوع", callback_data: `${meta.prefix}:page:${page}` }],
          ],
        },
      }
    );
  }

  const waitMsg = await bot.sendMessage(
    chatId,
    isEn
      ? `⏳ <b>Fetching & preparing ${itemLabel} for ${country.flag} ${countryName}...</b>`
      : `⏳ <b>جاري استخراج وتجهيز ${itemLabel} لدولة ${country.flag} ${countryName}...</b>`,
    { parse_mode: "HTML" }
  );

  let chosenProvider = country.bestProviderKey || providerCandidates[0];
  let activationId = "";
  let phoneNumber = "";
  let rawPhone = "";
  let isTgstorexOrder = false;
  let isTgLionOrder = false;
  let isWsnumxOrder = false;
  let tgstorexItemId = "";
  let providerOrderStatus = "";
  let providerError = null;
  let twoFactorPassword = null;
  let orderClientRef = "";

  const orderedProviders = [
    ...(country.bestProviderKey && providerCandidates.includes(country.bestProviderKey) ? [country.bestProviderKey] : []),
    ...providerCandidates.filter((k) => k !== country.bestProviderKey),
  ];

  for (const provKey of orderedProviders) {
    let provObj = null;
    if (meta.code === "wa" && appStore?.getWaReadyProvider) {
      provObj = appStore.getWaReadyProvider(provKey);
    } else if (meta.code === "tg" && appStore?.getTgReadyProvider) {
      provObj = appStore.getTgReadyProvider(provKey);
    }
    if (!provObj) provObj = getSmsProvider(provKey) || {};

    if (tgstorexService.isTgstorexProvider(provObj)) {
      const ref = `topsim_tg_${user.userId}_${Date.now()}`;
      const buyRes = await tgstorexService.buyReadyNumber(meta.code, provObj, {
        countryId: country.id,
        countryIso: country.code,
        maxPriceUsd: country.supplierUsd,
        clientRef: ref,
        idempotencyKey: ref,
      });
      if (buyRes.ok && buyRes.orderId) {
        chosenProvider = provKey;
        activationId = buyRes.orderId;
        phoneNumber = buyRes.phoneNumber;
        rawPhone = buyRes.phoneNumber ? `+${buyRes.phoneNumber}` : "";
        isTgstorexOrder = true;
        tgstorexItemId = buyRes.orderItemId || "";
        providerOrderStatus = buyRes.status;
        twoFactorPassword = buyRes.twoFactorPassword || null;
        orderClientRef = buyRes.idempotencyKey || ref;
        break;
      }
      providerError = buyRes;
      if (["PRICE_CHANGED", "INVALID_COUNTRY"].includes(buyRes.code) && orderedProviders.length === 1) {
        break;
      }
      continue;
    }

    if (tgLionService.isTgLionProvider(provObj) && meta.code === "tg") {
      const buyRes = await tgLionService.buyReadyNumber(provObj, {
        countryIso: country.code,
        countryId: country.id,
        maxPriceUsd: country.supplierUsd,
      });
      if (buyRes.ok && buyRes.orderId) {
        chosenProvider = provKey;
        activationId = buyRes.orderId;
        phoneNumber = buyRes.phoneNumber;
        rawPhone = buyRes.rawPhone || buyRes.orderId;
        isTgLionOrder = true;
        providerOrderStatus = buyRes.status || "waiting";
        twoFactorPassword = buyRes.twoFactorPassword || null;
        break;
      }
      providerError = buyRes;
      if (["PRICE_CHANGED", "INVALID_COUNTRY"].includes(buyRes.code) && orderedProviders.length === 1) {
        break;
      }
      continue;
    }

    if (wsnumxService.isWsnumxProvider(provObj) && meta.code === "wa") {
      const buyRes = await wsnumxService.buyReadyNumber(provObj, {
        countryIso: country.code,
        countryId: country.id,
      });
      if (buyRes.ok && buyRes.orderId) {
        chosenProvider = provKey;
        activationId = buyRes.orderId;
        phoneNumber = buyRes.phoneNumber;
        rawPhone = buyRes.rawPhone || `+${buyRes.phoneNumber}`;
        isWsnumxOrder = true;
        providerOrderStatus = buyRes.status || "waiting";
        break;
      }
      providerError = buyRes;
      if (["INVALID_COUNTRY"].includes(buyRes.code) && orderedProviders.length === 1) {
        break;
      }
      continue;
    }

    try {
      const res = await requestNumber(meta.code, country.id, provKey);
      if (res && res.includes("ACCESS_NUMBER")) {
        const [, actId, rawNum] = res.split(":");
        activationId = String(actId || "").trim();
        phoneNumber = String(rawNum || "").replace(/[^0-9]/g, "");
        rawPhone = phoneNumber ? `+${phoneNumber}` : "";
        chosenProvider = provKey;
        break;
      }
    } catch (_) {}
  }

  if (!activationId) {
    if (waitMsg && waitMsg.message_id) {
      try {
        await bot.deleteMessage(chatId, waitMsg.message_id);
      } catch (_) {}
    }

    let errMessage = isEn
      ? `⚠️ <b>Sorry, stock temporarily ran out for ${itemLabel} in ${country.flag} ${countryName}.</b>`
      : `⚠️ <b>عذراً، نفد المخزون المؤقت لـ ${itemLabel} في دولة ${country.flag} ${countryName}!</b>`;
    if (providerError?.code === "INSUFFICIENT_BALANCE") {
      errMessage = isEn
        ? `⚠️ <b>Sorry, this service is temporarily unavailable.</b>`
        : `⚠️ <b>عذراً، الخدمة غير متاحة مؤقتاً حالياً.</b>\n${isAdminUser(user.userId) ? `\n🔧 <i>للمالك فقط: رصيد حساب المزود غير كافٍ لشراء هذا الرقم.</i>` : "يرجى المحاولة لاحقاً أو التواصل مع الدعم."}`;
    } else if (providerError?.code === "PRICE_CHANGED") {
      errMessage = isEn
        ? `⚠️ <b>Number price just changed!</b>\nPurchase stopped to protect your balance. Tap Refresh.`
        : `⚠️ <b>تغيّر سعر الرقم للتو!</b>\nتم إيقاف الشراء تلقائياً لحمايتك ولم يتم خصم أي مبلغ. اضغط «تحديث القائمة» لعرض السعر الجديد.`;
    } else if (providerError?.code === "ORDERS_PAUSED" || providerError?.code === "SERVICE_UNAVAILABLE") {
      errMessage = isEn
        ? `⏸️ <b>Orders are temporarily paused.</b> Please try again shortly.`
        : `⏸️ <b>استقبال الطلبات متوقف مؤقتاً.</b>\nلم يتم خصم أي مبلغ، يرجى المحاولة بعد قليل.`;
    } else if (providerError?.code === "RATE_LIMITED") {
      errMessage = isEn
        ? `⏳ <b>Server is busy right now.</b> Please try again in a minute.`
        : `⏳ <b>ضغط طلبات مؤقت على الخادم.</b>\nلم يتم خصم أي مبلغ، يرجى المحاولة بعد دقيقة.`;
    } else if (providerError?.code === "SERVICE_DISABLED" || providerError?.code === "UNAUTHORIZED") {
      errMessage = isEn
        ? `⚠️ <b>This service is currently unavailable.</b>`
        : `⚠️ <b>هذه الخدمة غير مفعّلة حالياً.</b>\n${isAdminUser(user.userId) ? `🔧 <i>للمالك فقط: تأكد من مفاتيح API لخدمة ${appShortLabel} في Render.</i>` : ""}`;
    }

    return await bot.sendMessage(
      chatId,
      [
        errMessage,
        `━━━━━━━━━━━━━━━━━━━━`,
        isEn ? "No balance was deducted from your account." : `لم يتم خصم أي مبلغ من رصيدك.`,
      ].join("\n"),
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [{ text: isEn ? "🔄 Refresh & Choose Another Country" : "🔄 تحديث واختيار دولة أخرى", callback_data: `${meta.prefix}:refresh:${page}` }],
            [{ text: isEn ? "🔙 Main Menu" : "🔙 القائمة الرئيسية", callback_data: "menu:main" }],
          ],
        },
      }
    );
  }

  if (typeof appStore.spendUsdEquivalent === "function") {
    appStore.spendUsdEquivalent(user.userId, country.priceUsd, Math.max(1, Number(svcConfig.exchangeRateRubPerUsd || RUB_PER_USD)));
  } else {
    appStore.deductBalance(user.userId, country.priceRub);
  }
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
    status: providerOrderStatus === "review" ? "review" : "pending",
    details: {
      activationId,
      orderItemId: tgstorexItemId || undefined,
      number: phoneNumber,
      rawPhone: rawPhone || (phoneNumber ? `+${phoneNumber}` : undefined),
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
      isTgstorex: isTgstorexOrder,
      isTgLion: isTgLionOrder,
      isWsnumx: isWsnumxOrder,
      clientRef: orderClientRef || undefined,
      twoFactorPassword: twoFactorPassword || undefined,
    },
  });

  if (waitMsg && waitMsg.message_id) {
    try {
      await bot.deleteMessage(chatId, waitMsg.message_id);
    } catch (_) {}
  }

  const dialSuffix = country.dialCode ? ` (<code>+${country.dialCode}</code>)` : "";
  const phoneDisplay = phoneNumber
    ? `<code>+${phoneNumber}</code>`
    : (isEn ? `⏳ Preparing (Order <code>${escapeHtml(activationId)}</code>)` : `⏳ قيد التجهيز (طلب <code>${escapeHtml(activationId)}</code>)`);
  const isReview = providerOrderStatus === "review";
  const bannerLabel = isEn ? meta.bannerEn : meta.bannerAr;

  const successText = isEn
    ? [
        `💠  <b>${bannerLabel}</b>  💠`,
        isReview
          ? "⏳ <b>Order under provider verification</b>"
          : `✅ <b>Your ready ${itemLabel} is generated!</b>`,
        "━━━━━━━━━━━━━━━━━━━━",
        `🧾 <b>Order ID:</b> <code>${escapeHtml(activationId)}</code>`,
        `🌍 <b>Country:</b> ${country.flag} ${countryName}${dialSuffix}`,
        `📞 <b>Number:</b> ${phoneDisplay}`,
        `🔑 <b>Activation Code:</b> ⏳ <b>Waiting for SMS code...</b>`,
        ...(twoFactorPassword ? [`🔐 <b>2FA Password:</b> <code>${escapeHtml(twoFactorPassword)}</code>`] : []),
        `💰 <b>Price:</b> <code>${displayPrice} USD</code>`,
        `⏱️ <b>Validity:</b> 20 minutes`,
        "━━━━━━━━━━━━━━━━━━━━",
        isReview
          ? "💡 <i>Please wait and tap «Check Code Now» to continue.</i>"
          : `💡 <i>Copy the number and enter it inside ${appShortLabel} to request the SMS code. It will appear here automatically!</i>`,
      ].join("\n")
    : [
        `💠  <b>${bannerLabel}</b>  💠`,
        isReview
          ? `⏳ <b>طلبك قيد المراجعة والتجهيز لدى المزود</b>`
          : `✅ <b>تم استخراج ${itemLabel} جاهز بنجاح!</b>`,
        `━━━━━━━━━━━━━━━━━━━━`,
        `🧾 <b>رقم الطلب:</b> <code>${escapeHtml(activationId)}</code>`,
        `🌍 <b>الدولة:</b> ${country.flag} ${countryName}${dialSuffix}`,
        `📞 <b>الرقم:</b> ${phoneDisplay}`,
        `🔑 <b>كود التفعيل:</b> ⏳ <b>في انتظار وصول الكود...</b>`,
        ...(twoFactorPassword ? [`🔐 <b>كلمة مرور التحقق بخطوتين (2FA):</b> <code>${escapeHtml(twoFactorPassword)}</code>`] : []),
        `💰 <b>السعر:</b> <code>${displayPrice} USD</code>`,
        `⏱️ <b>الصلاحية:</b> 20 دقيقة`,
        `━━━━━━━━━━━━━━━━━━━━`,
        isReview
          ? `💡 <i>الطلب قيد التحقق لدى المزود والمبلغ محجوز — لا تعِد الشراء واضغط «جلب الكود الآن» للمتابعة.</i>`
          : `💡 <i>قم بنسخ الرقم وأدخله في تطبيق ${appShortLabel} لطلب كود الـ SMS. الكود سيصلك هنا تلقائياً!</i>`,
      ].join("\n");

  const actionRow = phoneNumber
    ? [
      { text: isEn ? "📋 Copy Number" : "📋 نسخ الرقم", callback_data: `${meta.prefix}:copy:${phoneNumber}` },
      { text: isEn ? "🔄 Check Code Now" : "🔄 جلب الكود الآن", callback_data: `${meta.prefix}:check:${chosenProvider}:${activationId}:${country.priceRub}` },
    ]
    : [{ text: isEn ? "🔄 Refresh Status & Code" : "🔄 تحديث الحالة والكود", callback_data: `${meta.prefix}:check:${chosenProvider}:${activationId}:${country.priceRub}` }];

  const secondaryRow = isTgstorexOrder
    ? [{ text: isEn ? "🔁 Resend Code" : "🔁 إعادة إرسال الكود", callback_data: `tg_ready:resend:${chosenProvider}:${activationId}` }]
    : (isTgLionOrder
      ? []
      : [{ text: isEn ? "❌ Cancel & Refund" : "❌ إلغاء واسترجاع الرصيد", callback_data: `${meta.prefix}:cancel:${chosenProvider}:${activationId}:${country.priceRub}` }]);

  const orderMarkup = {
    inline_keyboard: [
      actionRow,
      ...(secondaryRow.length ? [secondaryRow] : []),
      [{ text: isEn ? "🔙 Main Menu" : "🔙 القائمة الرئيسية", callback_data: "menu:main" }],
    ],
  };

  const sentOrderMsg = await bot.sendMessage(chatId, successText, {
    parse_mode: "HTML",
    reply_markup: orderMarkup,
  });

  startSmsPoller(
    bot,
    chatId,
    user.userId,
    chosenProvider,
    activationId,
    phoneNumber,
    country,
    sentOrderMsg?.message_id,
    appStore,
    meta.code,
    purchaseTx?.id,
    appContext,
    displayPrice,
    {
      isTgstorexOrder,
      isTgLionOrder,
      isWsnumxOrder,
      tgstorexItemId,
      rawPhone,
    }
  );

  return true;
}

async function executeReadyTelegramBuy(bot, chatId, user, countryId, page, appStore, appContext = null, queryId = null) {
  return executeReadyBuy(bot, chatId, user, countryId, page, appStore, "tg", appContext, queryId);
}

/**
 * Helper to finalize & notify when an activation code arrives
 */
async function finalizeCodeReceived(bot, chatId, userId, providerKey, activationId, phoneNumber, country, messageId, appStore, meta, txId, appContext, priceLabel, code, createdAt, twoFactorPassword = null) {
  const userObj = appStore && typeof appStore.findUserById === "function" ? appStore.findUserById(userId) : null;
  const lang = getUserLang(userObj);
  const isEn = lang === "en";

  if (appStore) {
    const updatePayload = {
      status: "completed",
      code,
      ...(phoneNumber ? { number: phoneNumber } : {}),
    };
    if (txId && typeof appStore.updateTransactionById === "function") {
      appStore.updateTransactionById(txId, updatePayload);
    } else if (typeof appStore.getLatestTransactionByActivationId === "function" && typeof appStore.updateTransactionById === "function") {
      const latest = appStore.getLatestTransactionByActivationId(activationId);
      if (latest?.id) {
        appStore.updateTransactionById(latest.id, updatePayload);
      }
    }
  }

  publishActivationSuccess(bot, {
    activationId,
    serviceCode: meta.code,
    platformName: meta.code === "wa" ? "WhatsApp" : "Telegram",
    serverLabel: meta.code === "wa" ? "عروض WhatsApp" : "عروض Telegram",
    phoneNumber,
    countryName: country?.name_ar || "غير محدد",
    countryFlag: country?.flag || "🌍",
    userId,
    priceLabel: priceLabel || formatUsdInCurrency(country?.priceUsd || 0, "USD"),
    code,
    createdAt,
    finishedAt: new Date(),
    activationType: "تلقائي",
  }, appContext).catch(() => {});

  const afterButtons = [
    [{ text: isEn ? meta.buyMoreTextEn : meta.buyMoreTextAr, callback_data: `${meta.prefix}:page:0` }],
    [{ text: isEn ? "🔙 Main Menu" : "🔙 القائمة الرئيسية", callback_data: "menu:main" }],
  ];

  const appShortLabel = isEn ? meta.appShortEn : meta.appShortAr;
  const bannerLabel = isEn ? meta.bannerEn : meta.bannerAr;
  const cName = isEn ? (country?.name_en || country?.name_ar || "") : (country?.name_ar || country?.name_en || "");

  await bot.sendMessage(
    chatId,
    isEn
      ? [
          `🎉 <b>${appShortLabel} Activation Code Received!</b> ⚡`,
          "━━━━━━━━━━━━━━━━━━━━",
          `📞 <b>Number:</b> <code>+${phoneNumber}</code>`,
          `🔑 <b>Code:</b> <code>${escapeHtml(code)}</code>`,
          ...(twoFactorPassword ? [`🔐 <b>2FA Password:</b> <code>${escapeHtml(twoFactorPassword)}</code>`] : []),
          "━━━━━━━━━━━━━━━━━━━━",
          "✅ <i>Account activated successfully! Thank you for choosing TopSIM.</i>",
        ].join("\n")
      : [
          `🎉 <b>وصل كود تفعيل ${appShortLabel} بنجاح!</b> ⚡`,
          `━━━━━━━━━━━━━━━━━━━━`,
          `📞 <b>الرقم:</b> <code>+${phoneNumber}</code>`,
          `🔑 <b>كود التفعيل:</b> <code>${escapeHtml(code)}</code>`,
          ...(twoFactorPassword ? [`🔐 <b>كلمة مرور التحقق بخطوتين (2FA):</b> <code>${escapeHtml(twoFactorPassword)}</code>`] : []),
          `━━━━━━━━━━━━━━━━━━━━`,
          `✅ <i>تم تفعيل الحساب بنجاح! شكراً لاستخدامك خدمات TopSIM.</i>`,
        ].join("\n"),
    {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: afterButtons },
    }
  );

  if (messageId) {
    try {
      await bot.editMessageText(
        isEn
          ? [
              `💠  <b>${bannerLabel}</b>  💠`,
              "✅ <b>Activation code received!</b>",
              "━━━━━━━━━━━━━━━━━━━━",
              `🌍 <b>Country:</b> ${country?.flag || "🌍"} ${cName}`,
              `📞 <b>Number:</b> <code>+${phoneNumber}</code>`,
              `🔑 <b>Code:</b> <code>${escapeHtml(code)}</code> ✅`,
              ...(twoFactorPassword ? [`🔐 <b>2FA Password:</b> <code>${escapeHtml(twoFactorPassword)}</code>`] : []),
              "━━━━━━━━━━━━━━━━━━━━",
              "<i>Account is active and ready.</i>",
            ].join("\n")
          : [
              `💠  <b>${bannerLabel}</b>  💠`,
              `✅ <b>تم استلام كود التفعيل بنجاح!</b>`,
              `━━━━━━━━━━━━━━━━━━━━`,
              `🌍 <b>الدولة:</b> ${country?.flag || "🌍"} ${cName}`,
              `📞 <b>الرقم:</b> <code>+${phoneNumber}</code>`,
              `🔑 <b>الكود:</b> <code>${escapeHtml(code)}</code> ✅`,
              ...(twoFactorPassword ? [`🔐 <b>كلمة مرور 2FA:</b> <code>${escapeHtml(twoFactorPassword)}</code>`] : []),
              `━━━━━━━━━━━━━━━━━━━━`,
              `<i>الحساب مفعل وجاهز للاستخدام.</i>`,
            ].join("\n"),
        {
          chat_id: chatId,
          message_id: messageId,
          parse_mode: "HTML",
          reply_markup: { inline_keyboard: afterButtons },
        }
      );
    } catch (_) {}
  }
}

/**
 * Background SMS Polling Loop for TG or WA Code (tgstorex, TGLion, WSnumX, SMS-Activate)
 * Guarantees automatic double-refund-safe balance refund when provider confirms refund / timeout!
 */
function startSmsPoller(bot, chatId, userId, providerKey, activationId, phoneNumber, country, messageId, appStore, serviceCode = "tg", txId = null, appContext = null, priceLabel = null, orderMeta = {}) {
  const meta = getReadyServiceMeta(serviceCode);
  const {
    isTgstorexOrder = false,
    isTgLionOrder = false,
    isWsnumxOrder = false,
    tgstorexItemId = "",
    rawPhone = "",
  } = (orderMeta && typeof orderMeta === "object" ? orderMeta : {});
  const createdAt = new Date();
  const timeoutMinutes = isWsnumxOrder ? 30 : 20;
  const deadlineMs = createdAt.getTime() + timeoutMinutes * 60 * 1000;
  const canAutoRefund = !isTgstorexOrder && !isTgLionOrder && !isWsnumxOrder;
  let stopped = false;
  let livePhone = phoneNumber;

  const scheduleNext = (delayMs = 7000) => {
    if (stopped) return;
    setTimeout(pollOnce, delayMs);
  };

  const refundSafely = async (reasonText) => {
    const latestTx = txId && appStore?.getTransactionById
      ? appStore.getTransactionById(txId)
      : (appStore?.getLatestTransactionByActivationId ? appStore.getLatestTransactionByActivationId(activationId) : null);

    if (latestTx && ["cancelled", "refunded", "completed"].includes(String(latestTx.status || "").toLowerCase())) {
      return false;
    }

    const refundAmount = Number(latestTx?.amount || country?.priceRub || 0);
    const refundUsdText = latestTx?.details?.priceUsd
      ? `$${formatUsd(latestTx.details.priceUsd)}`
      : formatRubInCurrency(refundAmount, "USD", RUB_PER_USD);
    const targetTxId = latestTx?.id || txId;
    if (targetTxId && appStore?.updateTransactionById) {
      appStore.updateTransactionById(targetTxId, {
        status: "refunded",
        refundedAt: new Date().toISOString(),
        refundReason: reasonText,
      });
    }
    if (refundAmount > 0 && appStore?.addBalance) {
      appStore.addBalance(userId, refundAmount);
    }
    if (appStore?.reverseProfit && latestTx?.details?.profitRub) {
      appStore.reverseProfit(latestTx.details.profitRub, latestTx.createdAt);
    }
    if (appStore?.decrementTransactions) {
      appStore.decrementTransactions(userId);
    }

    const userObj = appStore?.findUserById ? appStore.findUserById(userId) : null;
    const lang = getUserLang(userObj);
    const isEn = lang === "en";

    await safeTelegramCall("startSmsPoller.autoRefund", () =>
      bot.sendMessage(
        chatId,
        isEn
          ? [
              `⏱️ <b>Verification timeout expired</b>`,
              "━━━━━━━━━━━━━━━━━━━━",
              `🧾 <b>Order ID:</b> <code>${escapeHtml(activationId)}</code>`,
              `💰 <b>Automatically Refunded:</b> <code>${refundUsdText} USD</code>`,
              "━━━━━━━━━━━━━━━━━━━━",
              "<i>You can request a new number anytime.</i>",
            ].join("\n")
          : [
              `⏱️ <b>انتهت مهلة انتظار كود التفعيل</b>`,
              `━━━━━━━━━━━━━━━━━━━━`,
              `🧾 <b>رقم الطلب:</b> <code>${escapeHtml(activationId)}</code>`,
              `💰 <b>تم استرجاع المبلغ تلقائياً:</b> <code>${refundUsdText} USD</code>`,
              `━━━━━━━━━━━━━━━━━━━━`,
              `<i>يمكنك طلب رقم جديد في أي وقت.</i>`,
            ].join("\n"),
        {
          parse_mode: "HTML",
          reply_markup: {
            inline_keyboard: [
              [{ text: isEn ? meta.buyMoreTextEn : meta.buyMoreTextAr, callback_data: `${meta.prefix}:page:0` }],
              [{ text: isEn ? "🔙 Main Menu" : "🔙 القائمة الرئيسية", callback_data: "menu:main" }],
            ],
          },
        }
      )
    );
    return true;
  };

  const isAlreadyFinalized = () => {
    const latestTx = txId && appStore?.getTransactionById
      ? appStore.getTransactionById(txId)
      : (appStore?.getLatestTransactionByActivationId ? appStore.getLatestTransactionByActivationId(activationId) : null);
    return Boolean(latestTx && ["cancelled", "refunded", "completed"].includes(String(latestTx.status || "").toLowerCase()));
  };

  const resolveProvObj = () => {
    let provObj = null;
    if (meta.code === "wa" && appStore?.getWaReadyProvider) {
      provObj = appStore.getWaReadyProvider(providerKey);
    } else if (meta.code === "tg" && appStore?.getTgReadyProvider) {
      provObj = appStore.getTgReadyProvider(providerKey);
    }
    return provObj || getSmsProvider(providerKey) || {};
  };

  const pollOnce = async () => {
    if (stopped) return;
    if (isAlreadyFinalized()) {
      stopped = true;
      return;
    }

    const timeExpired = Date.now() >= deadlineMs;

    try {
      if (isTgstorexOrder) {
        const provObj = resolveProvObj();
        const st = await tgstorexService.getOrderStatus(activationId, provObj, {
          orderItemId: tgstorexItemId,
          activateIfWaiting: true,
        });
        if (st.ok) {
          if (st.phoneNumber && !livePhone) livePhone = st.phoneNumber;
          if (st.code || st.orderStatus === "completed") {
            stopped = true;
            await finalizeCodeReceived(
              bot, chatId, userId, providerKey, activationId, livePhone, country, messageId,
              appStore, meta, txId, appContext, priceLabel, st.code || "", createdAt, st.twoFactorPassword
            );
            return;
          }
          if (["cancelled", "refunded", "expired", "failed"].includes(st.orderStatus)) {
            stopped = true;
            if (st.refunded) {
              await refundSafely(`provider_${st.orderStatus}`);
            } else if (txId && appStore?.updateTransactionById) {
              appStore.updateTransactionById(txId, { status: st.orderStatus });
            }
            return;
          }
        }
        if (timeExpired) {
          stopped = true;
          return;
        }
        scheduleNext(7000);
        return;
      }

      if (isTgLionOrder) {
        const provObj = resolveProvObj();
        const st = await tgLionService.getOrderStatus(activationId, provObj);
        if (st.ok) {
          if (st.phoneNumber && !livePhone) livePhone = st.phoneNumber;
          if (st.code || st.orderStatus === "completed") {
            stopped = true;
            await finalizeCodeReceived(
              bot, chatId, userId, providerKey, activationId, livePhone, country, messageId,
              appStore, meta, txId, appContext, priceLabel, st.code || "", createdAt, st.twoFactorPassword
            );
            return;
          }
          if (["cancelled", "refunded", "expired", "failed"].includes(st.orderStatus)) {
            stopped = true;
            if (st.refunded) {
              await refundSafely(`tglion_${st.orderStatus}`);
            } else if (txId && appStore?.updateTransactionById) {
              appStore.updateTransactionById(txId, { status: st.orderStatus });
            }
            return;
          }
        }
        if (timeExpired) {
          stopped = true;
          return;
        }
        scheduleNext(7000);
        return;
      }

      if (isWsnumxOrder) {
        const provObj = resolveProvObj();
        const st = await wsnumxService.getOrderStatus(activationId, provObj, { rawPhone });
        if (st.ok) {
          if (st.phoneNumber && !livePhone) livePhone = st.phoneNumber;
          if (st.code || st.orderStatus === "completed") {
            stopped = true;
            await finalizeCodeReceived(
              bot, chatId, userId, providerKey, activationId, livePhone, country, messageId,
              appStore, meta, txId, appContext, priceLabel, st.code || "", createdAt, null
            );
            return;
          }
          if (st.refunded || ["cancelled", "refunded", "expired", "failed"].includes(st.orderStatus)) {
            stopped = true;
            if (st.refunded) {
              await refundSafely("provider_refunded_410");
            } else if (txId && appStore?.updateTransactionById) {
              appStore.updateTransactionById(txId, { status: st.orderStatus });
            }
            return;
          }
        }
        if (timeExpired) {
          stopped = true;
          return;
        }
        scheduleNext(8000);
        return;
      }

      // Standard SMS-Activate / Grizzly / HeroSMS polling + auto-refund after 20 minutes
      const statusRes = await getSmsStatus(activationId, providerKey);
      const resText = String(statusRes || "").trim();

      if (resText.startsWith("STATUS_OK:")) {
        stopped = true;
        const code = resText.split(":")[1]?.trim();
        await finalizeCodeReceived(
          bot, chatId, userId, providerKey, activationId, livePhone, country, messageId,
          appStore, meta, txId, appContext, priceLabel, code, createdAt, null
        );
        return;
      }
      if (resText === "STATUS_CANCEL") {
        stopped = true;
        await refundSafely("provider_cancelled");
        return;
      }

      if (timeExpired && canAutoRefund) {
        stopped = true;
        try {
          await setSmsStatus(activationId, 8, providerKey);
        } catch (_) {}
        await refundSafely("timeout_20m");
        return;
      }
    } catch (err) {
      logBotError("startSmsPoller", err, { activationId, serviceCode });
      if (timeExpired) {
        stopped = true;
        return;
      }
    }
    scheduleNext(6000);
  };

  scheduleNext(6000);
}

/**
 * Handle Manual SMS Check (supports both STORM and SMS-Activate)
 */
async function handleCheckSms(bot, chatId, query, providerKey, activationId, priceRub, appStore, serviceCode = "tg", appContext = null) {
  const meta = getReadyServiceMeta(serviceCode);
  const userObj = appStore && typeof appStore.findUserById === "function" ? appStore.findUserById(query.from?.id) : null;
  const lang = getUserLang(userObj);
  const isEn = lang === "en";
  const appShortLabel = isEn ? meta.appShortEn : meta.appShortAr;

  try {
    let provObj = null;
    if (meta.code === "wa" && appStore?.getWaReadyProvider) {
      provObj = appStore.getWaReadyProvider(providerKey);
    } else if (meta.code === "tg" && appStore?.getTgReadyProvider) {
      provObj = appStore.getTgReadyProvider(providerKey);
    }
    if (!provObj) provObj = getSmsProvider(providerKey) || {};

    const tx = appStore && typeof appStore.getLatestTransactionByActivationId === "function"
      ? appStore.getLatestTransactionByActivationId(activationId)
      : null;

    const isTgx = tgstorexService.isTgstorexProvider(provObj) || Boolean(tx?.details?.isTgstorex);
    const isTgLion = tgLionService.isTgLionProvider(provObj) || Boolean(tx?.details?.isTgLion);
    const isWsnumx = wsnumxService.isWsnumxProvider(provObj) || Boolean(tx?.details?.isWsnumx);

    if (isTgx || isTgLion || isWsnumx) {
      const st = isTgx
        ? await tgstorexService.getOrderStatus(activationId, provObj, {
            orderItemId: tx?.details?.orderItemId || "",
            activateIfWaiting: true,
          })
        : isTgLion
          ? await tgLionService.getOrderStatus(activationId, provObj)
          : await wsnumxService.getOrderStatus(activationId, provObj, {
              rawPhone: tx?.details?.rawPhone || "",
            });

      if (!st.ok) {
        await safeTelegramCall("handleCheckSms.err", () =>
          bot.answerCallbackQuery(query.id, {
            text: st.message
              ? `⏳ ${st.message.slice(0, 120)}`
              : (isEn ? "Checking automatically, please wait..." : "تعذر التحقق حالياً، جاري المحاولة تلقائياً."),
            show_alert: false,
          })
        );
        return true;
      }

      if (st.refunded && isWsnumx) {
        const guard = require("./refundGuard");
        const uidNum = tx?.userId || query.from?.id;
        const claimed = guard.claimRefund(appStore, activationId, uidNum);
        if (claimed) {
          const refundUsdText = tx?.details?.priceUsd
            ? `$${formatUsd(tx.details.priceUsd)}`
            : formatRubInCurrency(claimed.amount, "USD", RUB_PER_USD);
          appStore.updateTransactionById(claimed.tx.id, { status: "refunded", refundedAt: new Date().toISOString(), refundReason: "provider_refunded_410" });
          if (claimed.amount > 0 && appStore.addBalance) appStore.addBalance(uidNum, claimed.amount);
          if (appStore.reverseProfit && tx?.details?.profitRub) appStore.reverseProfit(tx.details.profitRub, tx.createdAt);
          if (appStore.decrementTransactions) appStore.decrementTransactions(uidNum);
          await safeTelegramCall("handleCheckSms.wsRefunded", () =>
            bot.answerCallbackQuery(query.id, {
              text: isEn ? `✅ Provider expired/refunded order: $${refundUsdText} credited.` : `✅ انتهت صلاحية الرقم وتم استرجاع ${refundUsdText} لرصيدك.`,
              show_alert: true,
            })
          );
          return true;
        }
      }

      if (st.code || st.orderStatus === "completed") {
        if (tx?.id && typeof appStore.updateTransactionById === "function") {
          appStore.updateTransactionById(tx.id, { status: "completed", code: st.code || "", number: st.phoneNumber || tx.number });
        }
        publishActivationSuccess(bot, {
          activationId,
          serviceCode: meta.code,
          platformName: meta.code === "wa" ? "WhatsApp" : "Telegram",
          serverLabel: meta.code === "wa" ? "عروض WhatsApp" : "عروض Telegram",
          phoneNumber: st.phoneNumber || tx?.number || tx?.details?.number || "",
          countryName: tx?.details?.countryName || "غير محدد",
          countryFlag: tx?.details?.flag || "🌍",
          userId: tx?.userId || query.from?.id || 0,
          priceUsd: tx?.details?.priceUsd,
          priceRub: tx?.amount || priceRub || 0,
          code: st.code || "",
          createdAt: tx?.createdAt || new Date(),
          finishedAt: new Date(),
          activationType: "تلقائي",
        }, appContext).catch(() => {});

        await safeTelegramCall("handleCheckSms.ok", () =>
          bot.answerCallbackQuery(query.id, {
            text: isEn ? `🎉 Code arrived: ${st.code || "Completed"}` : `🎉 وصل الكود: ${st.code || "مكتمل"}`,
            show_alert: true,
          })
        );
        await bot.sendMessage(
          chatId,
          [
            isEn
              ? `🔔 <b>Activation Code (${appShortLabel}):</b> <code>${escapeHtml(st.code || "")}</code>`
              : `🔔 <b>كود التفعيل (${appShortLabel}):</b> <code>${escapeHtml(st.code || "")}</code>`,
            ...(st.phoneNumber ? [`📞 <b>${isEn ? "Number" : "الرقم"}:</b> <code>+${st.phoneNumber}</code>`] : []),
            ...(st.twoFactorPassword ? [`🔐 <b>${isEn ? "2FA Password" : "كلمة مرور التحقق بخطوتين (2FA)"}:</b> <code>${escapeHtml(st.twoFactorPassword)}</code>`] : []),
          ].join("\n"),
          { parse_mode: "HTML" }
        );
        return true;
      }

      if (["waiting", "pending", "settling", "review"].includes(st.orderStatus)) {
        const statusMsg = isEn
          ? (st.orderStatus === "review"
              ? "Under provider verification"
              : (st.orderStatus === "settling" ? "Finalizing" : "Code has not arrived yet"))
          : (st.orderStatus === "review"
              ? "قيد التحقق لدى المزود (لا تعِد الشراء)"
              : (st.orderStatus === "settling" ? "جارٍ التحقق النهائي" : "لم يصل الكود بعد"));
        await safeTelegramCall("handleCheckSms.wait", () =>
          bot.answerCallbackQuery(query.id, {
            text: `⏳ ${statusMsg}`,
            show_alert: true,
          })
        );
        return true;
      }

      await safeTelegramCall("handleCheckSms.other", () =>
        bot.answerCallbackQuery(query.id, { text: isEn ? `Status: ${st.orderStatus}` : `الحالة: ${st.orderStatus}`, show_alert: false })
      );
      return true;
    }

    const statusRes = await getSmsStatus(activationId, providerKey);
    const resText = String(statusRes || "").trim();

    if (resText.startsWith("STATUS_OK:")) {
      const code = resText.split(":")[1]?.trim();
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
        priceUsd: tx?.details?.priceUsd,
        priceRub: tx?.amount || priceRub || 0,
        code,
        createdAt: tx?.createdAt || new Date(),
        finishedAt: new Date(),
        activationType: "تلقائي",
      }, appContext).catch(() => {});
      await safeTelegramCall("handleCheckSms.ok", () =>
        bot.answerCallbackQuery(query.id, {
          text: isEn ? `🎉 Code received: ${code}` : `🎉 وصل الكود: ${code}`,
          show_alert: true,
        })
      );
      await bot.sendMessage(
        chatId,
        isEn
          ? `🔔 <b>Activation Code (${appShortLabel}):</b> <code>${escapeHtml(code)}</code>`
          : `🔔 <b>كود التفعيل (${appShortLabel}):</b> <code>${escapeHtml(code)}</code>`,
        { parse_mode: "HTML" }
      );
      return true;
    }

    if (resText === "STATUS_WAIT_CODE") {
      await safeTelegramCall("handleCheckSms.wait", () =>
        bot.answerCallbackQuery(query.id, {
          text: isEn
            ? `⏳ Code hasn't arrived yet. Request it in ${appShortLabel} and wait a few seconds.`
            : `⏳ لم يصل الكود بعد، يرجى طلب الكود من داخل ${appShortLabel} والانتظار ثوانٍ.`,
          show_alert: true,
        })
      );
      return true;
    }

    await safeTelegramCall("handleCheckSms.other", () =>
      bot.answerCallbackQuery(query.id, {
        text: isEn ? `Status: ${resText}` : `الحالة: ${resText}`,
        show_alert: false,
      })
    );
    return true;
  } catch (err) {
    await safeTelegramCall("handleCheckSms.err", () =>
      bot.answerCallbackQuery(query.id, {
        text: isEn ? "Checking automatically, please retry shortly." : "تعذر التحقق حالياً، جاري المحاولة تلقائياً.",
        show_alert: false,
      })
    );
    return true;
  }
}

/**
 * Handle Cancel and Refund (STRICT anti-loss: verifies ownership & only refunds after provider confirms!)
 */
async function handleCancelSms(bot, chatId, query, providerKey, activationId, priceRub, appStore, serviceCode = "tg") {
  const meta = getReadyServiceMeta(serviceCode);
  const userObj = appStore && typeof appStore.findUserById === "function" ? appStore.findUserById(query.from?.id) : null;
  const lang = getUserLang(userObj);
  const isEn = lang === "en";

  try {
    const existingTx = appStore && typeof appStore.getLatestTransactionByActivationId === "function"
      ? appStore.getLatestTransactionByActivationId(activationId)
      : null;

    if (existingTx && Number(existingTx.userId) !== Number(query.from?.id)) {
      await safeTelegramCall("handleCancelSms.unauth", () =>
        bot.answerCallbackQuery(query.id, { text: isEn ? "⛔ This order does not belong to you." : "⛔ هذا الطلب لا يخص حسابك.", show_alert: true })
      );
      return true;
    }

    if (existingTx && ["cancelled", "refunded", "completed"].includes(String(existingTx.status || "").toLowerCase())) {
      await safeTelegramCall("handleCancelSms.already", () =>
        bot.answerCallbackQuery(query.id, {
          text: existingTx.status === "completed"
            ? (isEn ? "✅ Code already received for this number, cancellation not allowed." : "✅ تم استلام كود هذا الرقم بالفعل، لا يمكن إلغاؤه.")
            : (isEn ? "ℹ️ Order already canceled and refunded." : "ℹ️ تم إلغاء هذا الطلب واسترجاع رصيده مسبقاً."),
          show_alert: true,
        })
      );
      return true;
    }

    const guard = require("./refundGuard");
    if (!guard.peekRefundable(appStore, activationId, query.from?.id)) {
      await safeTelegramCall("handleCancelSms.denied", () =>
        bot.answerCallbackQuery(query.id, {
          text: isEn ? "⛔ Cannot cancel or refund this order right now." : guard.REFUND_DENIED_AR.slice(0, 190),
          show_alert: true,
        })
      );
      return true;
    }

    let provObj = null;
    if (meta.code === "wa" && appStore?.getWaReadyProvider) {
      provObj = appStore.getWaReadyProvider(providerKey);
    } else if (meta.code === "tg" && appStore?.getTgReadyProvider) {
      provObj = appStore.getTgReadyProvider(providerKey);
    }
    if (!provObj) provObj = getSmsProvider(providerKey) || {};

    const isTgx = tgstorexService.isTgstorexProvider(provObj) || Boolean(existingTx?.details?.isTgstorex);
    const isTgLion = tgLionService.isTgLionProvider(provObj) || Boolean(existingTx?.details?.isTgLion);
    const isWsnumx = wsnumxService.isWsnumxProvider(provObj) || Boolean(existingTx?.details?.isWsnumx);

    if (isTgx) {
      const st = await tgstorexService.getOrderStatus(activationId, provObj, {
        orderItemId: existingTx?.details?.orderItemId || "",
        activateIfWaiting: false,
      });
      if (!st.ok || !st.refunded) {
        await safeTelegramCall("handleCancelSms.tgxNoCancel", () =>
          bot.answerCallbackQuery(query.id, {
            text: isEn
              ? "ℹ️ Ready Telegram numbers do not support cancellation after issuance. Use Check Code or Resend Code."
              : "ℹ️ أرقام تيليجرام الجاهزة لا تدعم الإلغاء بعد استخراجها. استخدم زر «جلب الكود» أو «إعادة إرسال الكود».",
            show_alert: true,
          })
        );
        return true;
      }
    } else if (isTgLion) {
      await safeTelegramCall("handleCancelSms.tgLionNoCancel", () =>
        bot.answerCallbackQuery(query.id, {
          text: isEn
            ? "ℹ️ Ready Telegram numbers do not support manual cancellation after issuance. Use Check Code."
            : "ℹ️ أرقام تيليجرام الجاهزة لا تدعم الإلغاء اليدوي بعد استخراجها، استخدم زر «جلب الكود الآن».",
          show_alert: true,
        })
      );
      return true;
    } else if (isWsnumx) {
      const st = await wsnumxService.getOrderStatus(activationId, provObj, {
        rawPhone: existingTx?.details?.rawPhone || "",
      });
      if (st.ok && (st.code || st.orderStatus === "completed")) {
        if (existingTx?.id && appStore?.updateTransactionById) {
          appStore.updateTransactionById(existingTx.id, { status: "completed", code: st.code || "" });
        }
        await safeTelegramCall("handleCancelSms.lateCode", () =>
          bot.answerCallbackQuery(query.id, {
            text: isEn ? `🎉 Code just arrived: ${st.code}` : `🎉 وصل الكود في اللحظة الأخيرة: ${st.code}`,
            show_alert: true,
          })
        );
        await bot.sendMessage(
          chatId,
          isEn
            ? `🔔 <b>Code arrived (order completed):</b> <code>${escapeHtml(st.code || "")}</code>`
            : `🔔 <b>وصل كود التفعيل ولم يُلغَ الطلب:</b> <code>${escapeHtml(st.code || "")}</code>`,
          { parse_mode: "HTML" }
        );
        return true;
      }
      if (!st.ok || !st.refunded) {
        await safeTelegramCall("handleCancelSms.wsAutoRefundWait", () =>
          bot.answerCallbackQuery(query.id, {
            text: isEn
              ? "⏳ Balance will be refunded automatically once the verification timer ends."
              : "⏳ يتم استرجاع الرصيد تلقائياً عند انتهاء مهلة الانتظار إذا لم يصل الكود.",
            show_alert: true,
          })
        );
        return true;
      }
    } else {
      const cancelResponse = await setSmsStatus(activationId, 8, providerKey);
      if (!guard.providerCancelAccepted(cancelResponse)) {
        await safeTelegramCall("handleCancelSms.providerRefused", () =>
          bot.answerCallbackQuery(query.id, {
            text: isEn ? "⛔ Cancellation refused by server." : guard.REFUND_DENIED_AR.slice(0, 190),
            show_alert: true,
          })
        );
        return true;
      }
    }

    const claimed = guard.claimRefund(appStore, activationId, query.from?.id);
    if (!claimed) return true;
    const refundAmount = claimed.amount;
    const refundUsdText = existingTx?.details?.priceUsd
      ? `$${formatUsd(existingTx.details.priceUsd)}`
      : formatRubInCurrency(refundAmount, "USD", RUB_PER_USD);
    appStore.updateTransactionById(claimed.tx.id, { status: "cancelled" });

    if (appStore && typeof appStore.addBalance === "function" && refundAmount > 0) {
      appStore.addBalance(query.from.id, refundAmount);
    }
    if (appStore?.reverseProfit && existingTx?.details?.profitRub) {
      appStore.reverseProfit(existingTx.details.profitRub, existingTx.createdAt);
    }
    if (appStore?.decrementTransactions) {
      appStore.decrementTransactions(query.from.id);
    }

    await safeTelegramCall("handleCancelSms.done", () =>
      bot.answerCallbackQuery(query.id, {
        text: isEn
          ? `✅ Canceled and ${refundUsdText} USD refunded to your balance!`
          : `✅ تم إلغاء الرقم واسترجاع ${refundUsdText} USD لرصيدك بنجاح!`,
        show_alert: true,
      })
    );

    await bot.sendMessage(
      chatId,
      isEn
        ? `✅ <b>Order canceled and ${refundUsdText} USD refunded to your balance.</b>`
        : `✅ <b>تم إلغاء الطلب واسترجاع المبلغ (${refundUsdText} USD) إلى رصيدك بنجاح.</b>`,
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [{ text: isEn ? meta.buyMoreTextEn : meta.buyMoreTextAr, callback_data: `${meta.prefix}:page:0` }],
            [{ text: isEn ? "🔙 Main Menu" : "🔙 القائمة الرئيسية", callback_data: "menu:main" }],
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

async function handleTgstorexResendCode(bot, chatId, query, providerKey, activationId, appStore) {
  const userObj = appStore && typeof appStore.findUserById === "function" ? appStore.findUserById(query.from?.id) : null;
  const isEn = getUserLang(userObj) === "en";
  try {
    const existingTx = appStore?.getLatestTransactionByActivationId?.(activationId) || null;
    if (existingTx && Number(existingTx.userId) !== Number(query.from?.id)) {
      await safeTelegramCall("tgxResend.unauth", () =>
        bot.answerCallbackQuery(query.id, { text: isEn ? "⛔ This order does not belong to you." : "⛔ هذا الطلب لا يخص حسابك.", show_alert: true })
      );
      return true;
    }
    const provObj = getSmsProvider(providerKey) || {};
    const res = await tgstorexService.resendNumberCode(activationId, provObj, {
      orderItemId: existingTx?.details?.orderItemId || "",
    });
    if (!res.ok) {
      await safeTelegramCall("tgxResend.err", () =>
        bot.answerCallbackQuery(query.id, {
          text: `⚠️ ${(res.message || (isEn ? "Failed to resend code right now." : "تعذر إعادة إرسال الكود حالياً.")).slice(0, 140)}`,
          show_alert: true,
        })
      );
      return true;
    }
    if (res.code) {
      await safeTelegramCall("tgxResend.okCode", () =>
        bot.answerCallbackQuery(query.id, { text: isEn ? `🎉 Code received: ${res.code}` : `🎉 وصل الكود: ${res.code}`, show_alert: true })
      );
      await bot.sendMessage(
        chatId,
        [
          isEn
            ? `🔔 <b>New Activation Code (Telegram):</b> <code>${escapeHtml(res.code)}</code>`
            : `🔔 <b>كود التفعيل الجديد (تيليجرام):</b> <code>${escapeHtml(res.code)}</code>`,
          ...(res.twoFactorPassword ? [`🔐 <b>${isEn ? "2FA Password" : "كلمة مرور 2FA"}:</b> <code>${escapeHtml(res.twoFactorPassword)}</code>`] : []),
        ].join("\n"),
        { parse_mode: "HTML" }
      );
    } else {
      await safeTelegramCall("tgxResend.okWait", () =>
        bot.answerCallbackQuery(query.id, {
          text: isEn ? "✅ Resend requested, code will arrive in seconds." : "✅ تم طلب إعادة إرسال الكود، سيصلك خلال ثوانٍ.",
          show_alert: true,
        })
      );
    }
    return true;
  } catch (err) {
    logBotError("handleTgstorexResendCode", err, { activationId });
    return false;
  }
}

module.exports = {
  READY_SERVICES,
  setReadyOrigin,
  getReadyOrigin,
  setSelectedReadyServer,
  getSelectedReadyServer,
  getReadyProvidersMeta,
  resolvePublicServerKey,
  getReadyCountries,
  getReadyTelegramCountries,
  sendReadyServersMenu,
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
  handleTgstorexResendCode,
  startSmsPoller,
};
