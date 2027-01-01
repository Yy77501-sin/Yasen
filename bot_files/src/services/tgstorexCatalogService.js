const fs = require("fs");
const path = require("path");
const { DATA_DIR, isAdminUser } = require("../config");
const tgstorex = require("./tgstorexService");
const { getUserLang } = require("../locales");
const { getUserState, setUserState, clearUserState } = require("./stateStore");
const { sendOrEditMessage } = require("./profileService");
const { safeTelegramCall } = require("./telegramSafe");
const { logBotError } = require("./errorLogger");
const { withUserLock } = require("./userLock");
const {
  RUB_PER_USD,
  escapeHtml,
  formatUsdInCurrency,
  getUserUsdBalance,
} = require("../utils/formatters");
const {
  ISO_COUNTRY_META,
  isoToFlag,
  normalizeArabicSearch,
  formatAlignedPriceButton,
} = require("../constants/isoCountries");

const SYNC_CACHE_FILE = path.join(DATA_DIR, "tgstorex-full-sync.json");
const SYNC_TTL_MS = 10 * 60 * 1000;
const SERVICES_PER_PAGE = 12;
const PACKAGES_PER_PAGE = 10;
const SUBS_PER_PAGE = 10;
const SESSIONS_PER_PAGE = 16;
const FRAME = "━━━━━━━━━━━━━━━━━━━";

const CAT_CODE_MAP = {
  g: "games",
  a: "apps",
  c: "cards",
  o: "other",
};
const CAT_TO_SHORT = {
  games: "g",
  apps: "a",
  cards: "c",
  other: "o",
};

const CAT_META = {
  games: { ar: "شحن الألعاب", en: "Game Top-up", icon: "🎮" },
  apps: { ar: "شحن التطبيقات", en: "App Top-up", icon: "📱" },
  cards: { ar: "شراء البطائق", en: "Gift Cards", icon: "💳" },
  subs: { ar: "اشتراكات البرامج", en: "Software Subscriptions", icon: "💻" },
  sess: { ar: "جلسات تيليجرام", en: "Telegram Sessions", icon: "🔐" },
  other: { ar: "أخرى", en: "Other", icon: "➕" },
};

let syncTimer = null;
let syncInFlight = null;
let syncStore = {
  lastSyncAt: null,
  lastSyncMs: 0,
  lastStatus: {},
  games: [],
  apps: [],
  cards: [],
  other: [],
  subscriptions: [],
  telegramPrices: null,
  numbers: [],
  sessions: [],
};

function resolveStoreUser(appStore, userId, fallback = null) {
  if (!appStore) return fallback || { userId, language: "ar" };
  if (typeof appStore.findUserById === "function") {
    return appStore.findUserById(userId) || fallback || { userId, language: "ar" };
  }
  if (typeof appStore.getUser === "function") {
    return appStore.getUser(userId) || fallback || { userId, language: "ar" };
  }
  return fallback || { userId, language: "ar" };
}

function loadSyncCache() {
  try {
    if (!fs.existsSync(SYNC_CACHE_FILE)) return false;
    const raw = JSON.parse(fs.readFileSync(SYNC_CACHE_FILE, "utf8"));
    if (raw && typeof raw === "object") {
      syncStore = {
        lastSyncAt: raw.lastSyncAt || null,
        lastSyncMs: Number(raw.lastSyncMs || 0),
        lastStatus: raw.lastStatus && typeof raw.lastStatus === "object" ? raw.lastStatus : {},
        games: Array.isArray(raw.games) ? raw.games : [],
        apps: Array.isArray(raw.apps) ? raw.apps : [],
        cards: Array.isArray(raw.cards) ? raw.cards : [],
        other: Array.isArray(raw.other) ? raw.other : [],
        subscriptions: Array.isArray(raw.subscriptions) ? raw.subscriptions : [],
        telegramPrices: raw.telegramPrices || null,
        numbers: Array.isArray(raw.numbers) ? raw.numbers : [],
        sessions: Array.isArray(raw.sessions) ? raw.sessions : [],
      };
      return true;
    }
  } catch (_) {}
  return false;
}

function saveSyncCache() {
  try {
    fs.mkdirSync(path.dirname(SYNC_CACHE_FILE), { recursive: true });
    fs.writeFileSync(SYNC_CACHE_FILE, JSON.stringify(syncStore), "utf8");
  } catch (err) {
    logBotError("tgstorexCatalog.saveSyncCache", err);
  }
}

loadSyncCache();

function getMarginPercent(appStore = null) {
  if (appStore && typeof appStore.getServiceSetting === "function") {
    const cfg = appStore.getServiceSetting("tgstorex_store");
    if (cfg && Number.isFinite(Number(cfg.profitMarginPercent)) && Number(cfg.profitMarginPercent) >= 0) {
      return Number(cfg.profitMarginPercent);
    }
  }
  const base = tgstorex.getBaseConfig?.() || {};
  const m = Number(base.marginPercent ?? process.env.TGSTOREX_PROFIT_MARGIN_PERCENT ?? 25);
  return Number.isFinite(m) && m >= 0 ? m : 25;
}

function calcSellUsd(costUsd, appStore = null) {
  const c = Number(costUsd || 0);
  if (!(c > 0)) return 0;
  const margin = getMarginPercent(appStore);
  return Math.ceil(c * (1 + margin / 100) * 100 - 1e-9) / 100;
}

function formatPriceUsd(usd) {
  return formatUsdInCurrency(Number(usd || 0), "USD");
}

function isFresh() {
  return syncStore.lastSyncMs > 0 && Date.now() - syncStore.lastSyncMs < SYNC_TTL_MS;
}

function hasExtraTgstorexServices() {
  return Boolean(
    (Array.isArray(syncStore.sessions) && syncStore.sessions.length > 0) ||
    (Array.isArray(syncStore.other) && syncStore.other.length > 0)
  );
}

function getSyncedSummary() {
  return {
    lastSyncAt: syncStore.lastSyncAt,
    games: syncStore.games.length,
    apps: syncStore.apps.length,
    cards: syncStore.cards.length,
    other: syncStore.other.length,
    subscriptions: syncStore.subscriptions.length,
    numbers: syncStore.numbers.length,
    sessions: syncStore.sessions.length,
    hasOther: hasExtraTgstorexServices(),
    hasStars: Boolean(syncStore.telegramPrices?.stars?.options?.length || syncStore.telegramPrices?.stars?.unitUsd > 0),
    hasPremium: Boolean(
      syncStore.telegramPrices?.premium?.["3"] > 0 ||
      syncStore.telegramPrices?.premium?.["6"] > 0 ||
      syncStore.telegramPrices?.premium?.["12"] > 0
    ),
    lastStatus: { ...syncStore.lastStatus },
    totalServices:
      syncStore.games.length +
      syncStore.apps.length +
      syncStore.cards.length +
      syncStore.other.length +
      syncStore.subscriptions.length +
      syncStore.numbers.length +
      syncStore.sessions.length,
  };
}

function bucketTopupServices(allServices = []) {
  const games = [];
  const apps = [];
  const cards = [];
  const other = [];
  for (const svc of allServices) {
    if (!svc || typeof svc !== "object") continue;
    const cat = String(svc.category || "").trim().toLowerCase();
    const pkgs = Array.isArray(svc.packages) ? svc.packages.filter((p) => p && Number(p.priceUsd) > 0) : [];
    const normalized = {
      id: String(svc.id || ""),
      code: String(svc.code || ""),
      slug: String(svc.slug || ""),
      category: cat || "other",
      name: String(svc.name || svc.code || `Service ${svc.id}`).trim(),
      name_ar: String(svc.name_ar || svc.name || svc.code || `خدمة ${svc.id}`).trim(),
      imageUrl: String(svc.imageUrl || "").trim(),
      packages: pkgs,
    };
    if (pkgs.length === 0) continue;
    if (cat === "app" || cat === "apps" || cat === "application" || cat === "applications") {
      normalized.category = "apps";
      apps.push(normalized);
    } else if (cat === "card" || cat === "cards" || cat === "giftcard" || cat === "giftcards" || cat === "voucher" || cat === "vouchers") {
      normalized.category = "cards";
      cards.push(normalized);
    } else if (cat === "game" || cat === "games" || cat === "gaming") {
      normalized.category = "games";
      games.push(normalized);
    } else {
      normalized.category = "other";
      other.push(normalized);
    }
  }
  return { games, apps, cards, other };
}

/**
 * Pull & sync ALL sections cleanly from TGStoreX API (preserving site structure).
 */
async function syncAllTgstorexServices({ force = false } = {}) {
  if (!force && isFresh() && getSyncedSummary().totalServices > 0) {
    return { ok: true, fromCache: true, summary: getSyncedSummary() };
  }
  if (!tgstorex.isTgstorexConfigured()) {
    return {
      ok: false,
      code: "MISSING_CONFIG",
      message: "مفتاح متجر الخدمات غير مضبوط حالياً.",
      summary: getSyncedSummary(),
    };
  }
  if (syncInFlight) return syncInFlight;

  syncInFlight = (async () => {
    try {
      const [topupsRes, subsRes, tgPricesRes, numbersRes, sessionsRes] = await Promise.allSettled([
        tgstorex.fetchTopupServices({ forceRefresh: true }),
        tgstorex.fetchSubscriptions({ forceRefresh: true }),
        tgstorex.getTelegramPrices({ forceRefresh: true }),
        tgstorex.getReadyCountries("tg", null, { forceRefresh: true, orderType: "number" }),
        tgstorex.getReadyCountries("tg", null, { forceRefresh: true, orderType: "sessions" }),
      ]);

      const status = {};
      let updatedAny = false;

      if (topupsRes.status === "fulfilled" && topupsRes.value?.ok && Array.isArray(topupsRes.value.services)) {
        const buckets = bucketTopupServices(topupsRes.value.services);
        syncStore.games = buckets.games;
        syncStore.apps = buckets.apps;
        syncStore.cards = buckets.cards;
        syncStore.other = buckets.other;
        status.topups = `ok:${topupsRes.value.services.length}`;
        updatedAny = true;
      } else {
        status.topups = topupsRes.status === "fulfilled" ? (topupsRes.value?.code || "empty") : "error";
      }

      if (subsRes.status === "fulfilled" && subsRes.value?.ok && Array.isArray(subsRes.value.items)) {
        // Show in-stock first, then lowest price
        const sortedSubs = [...subsRes.value.items]
          .filter((s) => s && s.slug && Number(s.priceUsd) > 0)
          .sort((a, b) => {
            const aIn = Number(a.stock) > 0 ? 1 : 0;
            const bIn = Number(b.stock) > 0 ? 1 : 0;
            if (aIn !== bIn) return bIn - aIn;
            return Number(a.priceUsd) - Number(b.priceUsd);
          });
        syncStore.subscriptions = sortedSubs;
        status.subscriptions = `ok:${sortedSubs.length}`;
        updatedAny = true;
      } else {
        status.subscriptions = subsRes.status === "fulfilled" ? (subsRes.value?.code || "empty") : "error";
      }

      if (tgPricesRes.status === "fulfilled" && tgPricesRes.value?.ok) {
        syncStore.telegramPrices = {
          stars: tgPricesRes.value.stars,
          premium: tgPricesRes.value.premium,
          currency: tgPricesRes.value.currency || "USD",
        };
        status.telegramPrices = "ok";
        updatedAny = true;
      } else {
        status.telegramPrices = tgPricesRes.status === "fulfilled" ? (tgPricesRes.value?.code || "empty") : "error";
      }

      if (numbersRes.status === "fulfilled" && numbersRes.value?.ok && Array.isArray(numbersRes.value.countries)) {
        syncStore.numbers = [...numbersRes.value.countries].sort((a, b) => Number(a.priceUsd) - Number(b.priceUsd));
        status.numbers = `ok:${syncStore.numbers.length}`;
        updatedAny = true;
      } else {
        status.numbers = numbersRes.status === "fulfilled" ? (numbersRes.value?.code || "empty") : "error";
      }

      if (sessionsRes.status === "fulfilled" && sessionsRes.value?.ok && Array.isArray(sessionsRes.value.countries)) {
        syncStore.sessions = [...sessionsRes.value.countries].sort((a, b) => Number(a.priceUsd) - Number(b.priceUsd));
        status.sessions = `ok:${syncStore.sessions.length}`;
        updatedAny = true;
      } else {
        status.sessions = sessionsRes.status === "fulfilled" ? (sessionsRes.value?.code || "empty") : "error";
      }

      syncStore.lastStatus = status;
      if (updatedAny) {
        syncStore.lastSyncMs = Date.now();
        syncStore.lastSyncAt = new Date().toISOString();
        saveSyncCache();
      }

      return { ok: updatedAny, summary: getSyncedSummary() };
    } catch (err) {
      logBotError("tgstorexCatalog.syncAllTgstorexServices", err);
      return { ok: false, code: "SYNC_ERROR", summary: getSyncedSummary() };
    } finally {
      syncInFlight = null;
    }
  })();

  return syncInFlight;
}

function startTgstorexAutoSync() {
  if (syncTimer) return;
  if (!tgstorex.isTgstorexConfigured()) return;
  // Delay initial sync slightly so bot boot remains instant
  setTimeout(() => {
    syncAllTgstorexServices({ force: false }).catch(() => {});
  }, 4000);
  syncTimer = setInterval(() => {
    if (tgstorex.isTgstorexConfigured()) {
      syncAllTgstorexServices({ force: true }).catch(() => {});
    }
  }, SYNC_TTL_MS);
  if (typeof syncTimer.unref === "function") syncTimer.unref();
}

function buildSlidingPageRows(prefix, page, totalPages, isEn) {
  if (totalPages <= 1) return [];
  const rows = [];
  const MAX_PER_ROW = 8;
  for (let start = 0; start < totalPages; start += MAX_PER_ROW) {
    const numRow = [];
    const end = Math.min(totalPages, start + MAX_PER_ROW);
    for (let p = start; p < end; p++) {
      numRow.push({
        text: p === page ? `[${p + 1}]` : `${p + 1}`,
        callback_data: `${prefix}:${p}`,
      });
    }
    rows.push(numRow);
  }
  return rows;
}

function formatSyncTimeLabel(isEn) {
  if (!syncStore.lastSyncAt) {
    return isEn ? "Not synced yet" : "لم تتم المزامنة بعد";
  }
  try {
    const d = new Date(syncStore.lastSyncAt);
    return d.toISOString().replace("T", " ").slice(0, 16) + " UTC";
  } catch (_) {
    return "";
  }
}

function getTopupService(catKey, svcId) {
  const list = Array.isArray(syncStore[catKey]) ? syncStore[catKey] : [];
  return list.find((s) => String(s.id) === String(svcId)) || null;
}

function getServiceLabel(svc, isEn) {
  if (!svc) return "";
  return isEn ? (svc.name || svc.name_ar) : (svc.name_ar || svc.name);
}

function getPackageLabel(pkg, isEn) {
  if (!pkg) return "";
  return isEn ? (pkg.name || pkg.name_ar) : (pkg.name_ar || pkg.name);
}

async function sendTgstorexHubMenu(bot, chatId, user, { messageId = null, appStore = null, forceSync = false } = {}) {
  const lang = getUserLang(user);
  const isEn = lang === "en";
  const admin = isAdminUser(user?.userId || chatId);

  if (forceSync || (!isFresh() && getSyncedSummary().totalServices === 0)) {
    await syncAllTgstorexServices({ force: forceSync }).catch(() => {});
  }

  const sum = getSyncedSummary();
  const balText = formatPriceUsd(getUserUsdBalance(user));

  const rows = [
    [
      { text: `${CAT_META.games.icon} ${isEn ? CAT_META.games.en : CAT_META.games.ar} (${sum.games})`, callback_data: "tgx:cat:games:0" },
      { text: `${CAT_META.apps.icon} ${isEn ? CAT_META.apps.en : CAT_META.apps.ar} (${sum.apps})`, callback_data: "tgx:cat:apps:0" },
    ],
    [
      { text: `${CAT_META.cards.icon} ${isEn ? CAT_META.cards.en : CAT_META.cards.ar} (${sum.cards})`, callback_data: "tgx:cat:cards:0" },
      { text: `${CAT_META.subs.icon} ${isEn ? CAT_META.subs.en : CAT_META.subs.ar} (${sum.subscriptions})`, callback_data: "tgx:cat:subs:0" },
    ],
    [
      { text: isEn ? "⭐ Telegram Stars" : "⭐ نجوم تيليجرام", callback_data: "service:tg_stars" },
      { text: isEn ? "💎 Telegram Premium" : "💎 اشتراك بريميوم", callback_data: "pro:tgprem" },
    ],
    [
      { text: isEn ? `✈️ Ready Numbers (${sum.numbers})` : `✈️ أرقام جاهزة (${sum.numbers})`, callback_data: "service:telegram_ready" },
      { text: `${CAT_META.sess.icon} ${isEn ? "Sessions" : "جلسات"} (${sum.sessions})`, callback_data: "tgx:cat:sess:0" },
    ],
    [
      { text: isEn ? "🔍 Search Store" : "🔍 بحث في الكتالوج", callback_data: "tgx:search", style: "primary" },
    ],
  ];

  if (admin) {
    rows.push([
      { text: isEn ? "🔄 Sync All Services Now" : "🔄 مزامنة جميع الخدمات الآن", callback_data: "tgx:sync", style: "success" },
    ]);
  }

  rows.push([
    { text: isEn ? "🔙 Back to Digital Hub" : "🔙 رجوع إلى الرشق والخدمات", callback_data: "menu:digital_hub" },
  ]);

  const lines = isEn
    ? [
        "🛍️ <b>Synced Digital Store Catalog</b>",
        FRAME,
        "Organized live directly from our catalog sections:",
        `• 🎮 Games: <b>${sum.games}</b> | 📱 Apps: <b>${sum.apps}</b>`,
        `• 🎁 Gift Cards: <b>${sum.cards}</b> | 💻 Subscriptions: <b>${sum.subscriptions}</b>`,
        `• ✈️ Numbers: <b>${sum.numbers}</b> | 🔐 Sessions: <b>${sum.sessions}</b>`,
        FRAME,
        `💰 Balance: <b>${balText}</b>`,
        `🕒 Last Sync: <code>${formatSyncTimeLabel(true)}</code>`,
      ]
    : [
        "🛍️ <b>كتالوج الخدمات الرقمية المتزامن</b>",
        FRAME,
        "جميع الأقسام مسحوبة ومرتبة تلقائياً كما هي في المتجر:",
        `• 🎮 الألعاب: <b>${sum.games}</b> | 📱 التطبيقات: <b>${sum.apps}</b>`,
        `• 🎁 البطاقات الرقمية: <b>${sum.cards}</b> | 💻 الاشتراكات: <b>${sum.subscriptions}</b>`,
        `• ✈️ أرقام جاهزة: <b>${sum.numbers}</b> | 🔐 جلسات: <b>${sum.sessions}</b>`,
        FRAME,
        `💰 رصيدك: <b>${balText}</b>`,
        `🕒 آخر مزامنة: <code>${formatSyncTimeLabel(false)}</code>`,
      ];

  if (sum.totalServices === 0 && !tgstorex.isTgstorexConfigured()) {
    lines.push(
      "",
      isEn
        ? "⚠️ Store sync is awaiting API configuration."
        : "⚠️ الكتالوج بانتظار ضبط مفتاح الربط في إعدادات الاستضافة."
    );
  }

  return sendOrEditMessage(bot, chatId, lines.join("\n"), { inline_keyboard: rows }, messageId, "tgx.hub");
}

async function sendOtherMenu(bot, chatId, user, { messageId = null, appStore = null } = {}) {
  const lang = getUserLang(user);
  const isEn = lang === "en";
  if (!isFresh() && tgstorex.isTgstorexConfigured()) {
    await syncAllTgstorexServices({ force: false }).catch(() => {});
  }

  const sessionsCount = Array.isArray(syncStore.sessions) ? syncStore.sessions.length : 0;
  const otherCount = Array.isArray(syncStore.other) ? syncStore.other.length : 0;
  const rows = [];

  if (sessionsCount > 0) {
    rows.push([
      {
        text: isEn ? `🔐 Telegram Sessions (${sessionsCount})` : `🔐 جلسات تيليجرام (${sessionsCount})`,
        callback_data: "tgx:cat:sess:0",
        style: "primary",
      },
    ]);
  }
  if (otherCount > 0) {
    rows.push([
      {
        text: isEn ? `📦 Extra Digital Services (${otherCount})` : `📦 خدمات رقمية إضافية (${otherCount})`,
        callback_data: "tgx:cat:other:0",
        style: "primary",
      },
    ]);
  }

  rows.push([{ text: isEn ? "🔙 Back" : "🔙 رجوع", callback_data: "menu:digital_hub", style: "primary" }]);

  const text = rows.length <= 1
    ? (isEn
        ? `➕ <b>Other Services</b>\n${FRAME}\nNo additional services are available right now.`
        : `➕ <b>خدمات أخرى</b>\n${FRAME}\nلا توجد خدمات إضافية متوفرة حالياً.`)
    : (isEn
        ? `➕ <b>Other Available Services</b>\n${FRAME}\nChoose from the extra synced services below:`
        : `➕ <b>خدمات إضافية متوفرة</b>\n${FRAME}\nاختر الخدمة الإضافية المتاحة حالياً:`);

  return sendOrEditMessage(bot, chatId, text, { inline_keyboard: rows }, messageId, "tgx.other");
}

async function sendTopupCategoryMenu(bot, chatId, user, catKey, page = 0, { messageId = null, appStore = null } = {}) {
  const lang = getUserLang(user);
  const isEn = lang === "en";
  if (!isFresh() && tgstorex.isTgstorexConfigured()) {
    await syncAllTgstorexServices({ force: false }).catch(() => {});
  }
  const safeCatKey = CAT_META[catKey] && ["games", "apps", "cards", "other"].includes(catKey) ? catKey : "games";
  const list = Array.isArray(syncStore[safeCatKey]) ? syncStore[safeCatKey] : [];
  const meta = CAT_META[safeCatKey];
  const catShort = CAT_TO_SHORT[safeCatKey] || "g";
  const backCb = safeCatKey === "other" && hasExtraTgstorexServices() ? "tgx:other" : "menu:digital_hub";

  if (list.length === 0) {
    return sendOrEditMessage(
      bot,
      chatId,
      isEn
        ? `${meta.icon} <b>${meta.en}</b>\n${FRAME}\nNo services available in this section right now.`
        : `${meta.icon} <b>${meta.ar}</b>\n${FRAME}\nلا توجد خدمات متوفرة في هذا القسم حالياً.`,
      {
        inline_keyboard: [
          ...(isAdminUser(user?.userId || chatId)
            ? [[{ text: isEn ? "🔄 Sync Now" : "🔄 مزامنة الآن", callback_data: "tgx:sync", style: "primary" }]]
            : []),
          [{ text: isEn ? "🔙 Back" : "🔙 رجوع", callback_data: backCb, style: "primary" }],
        ],
      },
      messageId,
      `tgx.empty.${safeCatKey}`
    );
  }

  const totalPages = Math.max(1, Math.ceil(list.length / SERVICES_PER_PAGE));
  const safePage = Math.max(0, Math.min(Number(page) || 0, totalPages - 1));
  const slice = list.slice(safePage * SERVICES_PER_PAGE, (safePage + 1) * SERVICES_PER_PAGE);

  const rows = [];
  for (let i = 0; i < slice.length; i += 2) {
    const row = [];
    for (let j = 0; j < 2; j++) {
      const svc = slice[i + j];
      if (!svc) continue;
      const label = getServiceLabel(svc, isEn).slice(0, 26);
      row.push({
        text: `${meta.icon} ${label}`,
        callback_data: `tgx:s:${catShort}:${svc.id}:${safePage}`,
      });
    }
    rows.push(row);
  }

  rows.push(...buildSlidingPageRows(`tgx:cat:${safeCatKey}`, safePage, totalPages, isEn));
  rows.push([{ text: isEn ? "🔙 Back" : "🔙 رجوع", callback_data: backCb, style: "primary" }]);

  const text = isEn
    ? `${meta.icon} <b>${meta.en}</b> (${list.length} services)\n${FRAME}\nPage ${safePage + 1} of ${totalPages} — Select a service:`
    : `${meta.icon} <b>${meta.ar}</b> (${list.length} خدمة)\n${FRAME}\nالصفحة ${safePage + 1} من ${totalPages} — اختر الخدمة المطلوبة:`;

  return sendOrEditMessage(bot, chatId, text, { inline_keyboard: rows }, messageId, `tgx.cat.${safeCatKey}`);
}

async function sendTopupServicePackages(bot, chatId, user, catShort, svcId, retPage = 0, pkgPage = 0, { messageId = null, appStore = null } = {}) {
  const lang = getUserLang(user);
  const isEn = lang === "en";
  const catKey = CAT_CODE_MAP[catShort] || "games";
  const svc = getTopupService(catKey, svcId);
  if (!svc) {
    return sendTopupCategoryMenu(bot, chatId, user, catKey, retPage, { messageId, appStore });
  }

  const pkgs = svc.packages.filter((p) => Number(p.priceUsd) > 0);
  const totalPages = Math.max(1, Math.ceil(pkgs.length / PACKAGES_PER_PAGE));
  const safePkgPage = Math.max(0, Math.min(Number(pkgPage) || 0, totalPages - 1));
  const slice = pkgs.slice(safePkgPage * PACKAGES_PER_PAGE, (safePkgPage + 1) * PACKAGES_PER_PAGE);

  const rows = slice.map((p) => {
    const sellUsd = calcSellUsd(p.priceUsd, appStore);
    const pLabel = getPackageLabel(p, isEn).slice(0, 28);
    const disc = Number(p.discountPercentage || 0) > 0 ? ` -${Math.round(p.discountPercentage)}%` : "";
    return [
      {
        text: formatAlignedPriceButton(`${pLabel}${disc}`, formatPriceUsd(sellUsd), isEn),
        callback_data: `tgx:p:${catShort}:${svc.id}:${p.id}`,
      },
    ];
  });

  if (totalPages > 1) {
    rows.push(...buildSlidingPageRows(`tgx:sp:${catShort}:${svc.id}:${retPage}`, safePkgPage, totalPages, isEn));
  }
  rows.push([{ text: isEn ? "🔙 Back" : "🔙 رجوع", callback_data: `tgx:cat:${catKey}:${retPage}`, style: "primary" }]);

  const title = escapeHtml(getServiceLabel(svc, isEn));
  const text = isEn
    ? `${CAT_META[catKey].icon} <b>${title}</b>\n${FRAME}\nPackages: <b>${pkgs.length}</b> — Choose a package:`
    : `${CAT_META[catKey].icon} <b>${title}</b>\n${FRAME}\nعدد الباقات: <b>${pkgs.length}</b> — اختر الباقة المطلوبة:`;

  return sendOrEditMessage(bot, chatId, text, { inline_keyboard: rows }, messageId, "tgx.packages");
}

function describeRequiredFields(pkg) {
  const raw = Array.isArray(pkg?.requiredFields) ? pkg.requiredFields : [];
  const normalized = raw
    .map((f) => {
      if (typeof f === "string") {
        const key = f.trim();
        return key ? { fieldname: key, label: key, type: "text" } : null;
      }
      if (!f || typeof f !== "object") return null;
      const key = String(f.fieldname || f.name || f.key || "").trim();
      if (!key) return null;
      return {
        fieldname: key,
        label: String(f.label_ar || f.label || f.placeholder || key).trim(),
        type: String(f.type || "text").trim(),
      };
    })
    .filter(Boolean);

  if (normalized.length > 0) return normalized;
  return [{ fieldname: "player_id", label: "Player ID / معرّف الحساب", type: "text" }];
}

async function promptNextFieldOrConfirm(bot, chatId, user, draft, { messageId = null, appStore = null } = {}) {
  const lang = getUserLang(user);
  const isEn = lang === "en";
  const fields = draft.fields || [];
  const idx = draft.fieldIndex || 0;

  if (idx < fields.length) {
    const f = fields[idx];
    setUserState(user.userId, "TGX_AWAIT_FIELD", draft);
    const text = isEn
      ? [
          `✍️ <b>${escapeHtml(draft.svcName)}</b>`,
          FRAME,
          `📦 Package: <b>${escapeHtml(draft.pkgName)}</b>`,
          draft.quantity > 1 ? `🔢 Quantity: <b>${draft.quantity}</b>` : null,
          `➡️ Please send: <b>${escapeHtml(f.label)}</b>`,
        ].filter(Boolean).join("\n")
      : [
          `✍️ <b>${escapeHtml(draft.svcName)}</b>`,
          FRAME,
          `📦 الباقة: <b>${escapeHtml(draft.pkgName)}</b>`,
          draft.quantity > 1 ? `🔢 الكمية: <b>${draft.quantity}</b>` : null,
          `➡️ يرجى إرسال: <b>${escapeHtml(f.label)}</b>`,
        ].filter(Boolean).join("\n");
    return sendOrEditMessage(
      bot,
      chatId,
      text,
      { inline_keyboard: [[{ text: isEn ? "❌ Cancel" : "❌ إلغاء", callback_data: "tgx:cancel" }]] },
      messageId,
      "tgx.fieldPrompt"
    );
  }

  // All fields collected -> show confirmation card
  setUserState(user.userId, "TGX_CONFIRM_TOPUP", draft);
  const totalUsd = Number((draft.unitSellUsd * draft.quantity).toFixed(2));
  const paramLines = Object.entries(draft.parameters || {}).map(
    ([k, v]) => `• ${escapeHtml(k)}: <code>${escapeHtml(v)}</code>`
  );
  const balUsd = getUserUsdBalance(user);
  const text = isEn
    ? [
        "🧾 <b>Confirm Order</b>",
        FRAME,
        `🛍️ Service: <b>${escapeHtml(draft.svcName)}</b>`,
        `📦 Package: <b>${escapeHtml(draft.pkgName)}</b>`,
        `🔢 Quantity: <b>${draft.quantity}</b>`,
        ...paramLines,
        FRAME,
        `💵 Total: <b>${formatPriceUsd(totalUsd)}</b>`,
        `💰 Your Balance: <b>${formatPriceUsd(balUsd)}</b>`,
      ].join("\n")
    : [
        "🧾 <b>تأكيد الطلب</b>",
        FRAME,
        `🛍️ الخدمة: <b>${escapeHtml(draft.svcName)}</b>`,
        `📦 الباقة: <b>${escapeHtml(draft.pkgName)}</b>`,
        `🔢 الكمية: <b>${draft.quantity}</b>`,
        ...paramLines,
        FRAME,
        `💵 الإجمالي: <b>${formatPriceUsd(totalUsd)}</b>`,
        `💰 رصيدك: <b>${formatPriceUsd(balUsd)}</b>`,
      ].join("\n");

  return sendOrEditMessage(
    bot,
    chatId,
    text,
    {
      inline_keyboard: [
        [{ text: isEn ? `✅ Confirm (${formatPriceUsd(totalUsd)})` : `✅ تأكيد وشراء (${formatPriceUsd(totalUsd)})`, callback_data: "tgx:bt", style: "success" }],
        [{ text: isEn ? "❌ Cancel" : "❌ إلغاء", callback_data: "tgx:cancel" }],
      ],
    },
    messageId,
    "tgx.confirmTopup"
  );
}

async function sendSubscriptionsMenu(bot, chatId, user, page = 0, { messageId = null, appStore = null } = {}) {
  const lang = getUserLang(user);
  const isEn = lang === "en";
  if (!isFresh() && tgstorex.isTgstorexConfigured()) {
    await syncAllTgstorexServices({ force: false }).catch(() => {});
  }
  const list = syncStore.subscriptions || [];

  if (list.length === 0) {
    return sendOrEditMessage(
      bot,
      chatId,
      isEn
        ? `💻 <b>Digital Subscriptions</b>\n${FRAME}\nNo subscriptions available right now.`
        : `💻 <b>الاشتراكات الرقمية</b>\n${FRAME}\nلا توجد اشتراكات متوفرة حالياً.`,
      {
        inline_keyboard: [
          ...(isAdminUser(user?.userId || chatId)
            ? [[{ text: isEn ? "🔄 Sync Now" : "🔄 مزامنة الآن", callback_data: "tgx:sync" }]]
            : []),
          [{ text: isEn ? "🔙 Back" : "🔙 رجوع", callback_data: "menu:digital_hub" }],
        ],
      },
      messageId,
      "tgx.subs.empty"
    );
  }

  const totalPages = Math.max(1, Math.ceil(list.length / SUBS_PER_PAGE));
  const safePage = Math.max(0, Math.min(Number(page) || 0, totalPages - 1));
  const startIdx = safePage * SUBS_PER_PAGE;
  const slice = list.slice(startIdx, startIdx + SUBS_PER_PAGE);

  const rows = slice.map((sub, i) => {
    const absIdx = startIdx + i;
    const sellUsd = calcSellUsd(sub.priceUsd, appStore);
    const inStock = Number(sub.stock) > 0;
    const badge = inStock ? "🟢" : "🔴";
    return [
      {
        text: formatAlignedPriceButton(`${badge} ${String(sub.name).slice(0, 26)}`, formatPriceUsd(sellUsd), isEn),
        callback_data: `tgx:u:${absIdx}:${safePage}`,
      },
    ];
  });

  rows.push(...buildSlidingPageRows("tgx:cat:subs", safePage, totalPages, isEn));
  rows.push([{ text: isEn ? "🔙 Back" : "🔙 رجوع", callback_data: "menu:digital_hub", style: "primary" }]);

  const text = isEn
    ? `💻 <b>Digital Subscriptions</b> (${list.length})\n${FRAME}\nPage ${safePage + 1} of ${totalPages} — Select a subscription:`
    : `💻 <b>الاشتراكات الرقمية</b> (${list.length})\n${FRAME}\nالصفحة ${safePage + 1} من ${totalPages} — اختر الاشتراك المطلوب:`;

  return sendOrEditMessage(bot, chatId, text, { inline_keyboard: rows }, messageId, "tgx.subs");
}

async function sendSubscriptionDetails(bot, chatId, user, absIdx, retPage = 0, { messageId = null, appStore = null } = {}) {
  const lang = getUserLang(user);
  const isEn = lang === "en";
  const sub = syncStore.subscriptions?.[absIdx];
  if (!sub) return sendSubscriptionsMenu(bot, chatId, user, retPage, { messageId, appStore });

  const sellUsd = calcSellUsd(sub.priceUsd, appStore);
  const inStock = Number(sub.stock) > 0;

  setUserState(user.userId, "TGX_CONFIRM_SUB", {
    slug: sub.slug,
    subTitle: sub.name,
    costUsd: sub.priceUsd,
    sellUsd,
    stock: sub.stock,
    duration: sub.duration,
    warranty: sub.warranty,
    region: sub.region,
    retPage,
  });

  const text = isEn
    ? [
        `💻 <b>${escapeHtml(sub.name)}</b>`,
        FRAME,
        sub.duration ? `⏳ Duration: <b>${escapeHtml(String(sub.duration))}</b>` : null,
        sub.warranty ? `🛡 Warranty: <b>${escapeHtml(sub.warranty)}</b>` : null,
        `🌍 Region: <b>${escapeHtml(sub.region || "Global")}</b>`,
        `📦 Stock: <b>${inStock ? sub.stock : "Out of stock"}</b>`,
        FRAME,
        `💵 Price: <b>${formatPriceUsd(sellUsd)}</b>`,
        `💰 Balance: <b>${formatPriceUsd(getUserUsdBalance(user))}</b>`,
      ].filter(Boolean).join("\n")
    : [
        `💻 <b>${escapeHtml(sub.name)}</b>`,
        FRAME,
        sub.duration ? `⏳ المدة: <b>${escapeHtml(String(sub.duration))}</b>` : null,
        sub.warranty ? `🛡 الضمان: <b>${escapeHtml(sub.warranty)}</b>` : null,
        `🌍 المنطقة: <b>${escapeHtml(sub.region || "عالمي")}</b>`,
        `📦 المخزون: <b>${inStock ? sub.stock : "غير متوفر حالياً"}</b>`,
        FRAME,
        `💵 السعر: <b>${formatPriceUsd(sellUsd)}</b>`,
        `💰 رصيدك: <b>${formatPriceUsd(getUserUsdBalance(user))}</b>`,
      ].filter(Boolean).join("\n");

  const rows = [];
  if (inStock) {
    rows.push([{ text: isEn ? `✅ Buy Now (${formatPriceUsd(sellUsd)})` : `✅ شراء الآن (${formatPriceUsd(sellUsd)})`, callback_data: "tgx:bu", style: "success" }]);
  }
  rows.push([{ text: isEn ? "🔙 Back" : "🔙 رجوع", callback_data: `tgx:cat:subs:${retPage}` }]);

  return sendOrEditMessage(bot, chatId, text, { inline_keyboard: rows }, messageId, "tgx.sub.details");
}

async function sendSessionsMenu(bot, chatId, user, page = 0, { messageId = null, appStore = null } = {}) {
  const lang = getUserLang(user);
  const isEn = lang === "en";
  if (!isFresh() && tgstorex.isTgstorexConfigured()) {
    await syncAllTgstorexServices({ force: false }).catch(() => {});
  }
  const list = syncStore.sessions || [];

  if (list.length === 0) {
    return sendOrEditMessage(
      bot,
      chatId,
      isEn
        ? `🔐 <b>Telegram Sessions</b>\n${FRAME}\nNo sessions available in stock right now.`
        : `🔐 <b>جلسات تيليجرام</b>\n${FRAME}\nلا توجد جلسات متوفرة في المخزون حالياً.`,
      { inline_keyboard: [[{ text: isEn ? "🔙 Back" : "🔙 رجوع", callback_data: "menu:digital_hub" }]] },
      messageId,
      "tgx.sess.empty"
    );
  }

  const totalPages = Math.max(1, Math.ceil(list.length / SESSIONS_PER_PAGE));
  const safePage = Math.max(0, Math.min(Number(page) || 0, totalPages - 1));
  const slice = list.slice(safePage * SESSIONS_PER_PAGE, (safePage + 1) * SESSIONS_PER_PAGE);

  const rows = [];
  for (let i = 0; i < slice.length; i += 2) {
    const row = [];
    for (let j = 0; j < 2; j++) {
      const c = slice[i + j];
      if (!c) continue;
      const iso = String(c.iso || c.id || "").toUpperCase();
      const meta = ISO_COUNTRY_META[iso] || {};
      const name = isEn ? (meta.en || c.nameEn || iso) : (meta.ar || c.name || iso);
      const flag = c.flag || isoToFlag(iso);
      const sellUsd = calcSellUsd(c.priceUsd, appStore);
      row.push({
        text: formatAlignedPriceButton(`${flag} ${name}`, formatPriceUsd(sellUsd), isEn),
        callback_data: `tgx:n:${iso}:${safePage}`,
      });
    }
    rows.push(row);
  }

  rows.push(...buildSlidingPageRows("tgx:cat:sess", safePage, totalPages, isEn));
  rows.push([{ text: isEn ? "🔙 Back" : "🔙 رجوع", callback_data: hasExtraTgstorexServices() ? "tgx:other" : "menu:digital_hub", style: "primary" }]);

  const text = isEn
    ? `🔐 <b>Telegram Sessions</b> (${list.length} countries)\n${FRAME}\nPage ${safePage + 1} of ${totalPages} — Select a country:`
    : `🔐 <b>جلسات تيليجرام</b> (${list.length} دولة)\n${FRAME}\nالصفحة ${safePage + 1} من ${totalPages} — اختر الدولة:`;

  return sendOrEditMessage(bot, chatId, text, { inline_keyboard: rows }, messageId, "tgx.sess");
}

function formatDeliveryData(deliveryData) {
  if (!deliveryData) return "";
  if (typeof deliveryData === "string") return escapeHtml(deliveryData.slice(0, 1200));
  if (Array.isArray(deliveryData)) {
    return deliveryData
      .slice(0, 10)
      .map((item) => {
        if (typeof item === "string") return `<code>${escapeHtml(item)}</code>`;
        if (item && typeof item === "object") {
          const vals = Object.entries(item)
            .filter(([, v]) => v !== null && v !== undefined && v !== "")
            .map(([k, v]) => `${escapeHtml(k)}: <code>${escapeHtml(String(v))}</code>`)
            .join(" | ");
          return vals;
        }
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  if (typeof deliveryData === "object") {
    return Object.entries(deliveryData)
      .filter(([, v]) => v !== null && v !== undefined && v !== "")
      .map(([k, v]) => `${escapeHtml(k)}: <code>${escapeHtml(String(v))}</code>`)
      .join("\n")
      .slice(0, 1200);
  }
  return "";
}

async function executeTopupOrder(bot, chatId, user, messageId, appStore) {
  const lang = getUserLang(user);
  const isEn = lang === "en";
  const st = getUserState(user.userId);
  if (!st || st.name !== "TGX_CONFIRM_TOPUP") {
    return sendTgstorexHubMenu(bot, chatId, user, { messageId, appStore });
  }
  const draft = st;
  const totalUsd = Number((Number(draft.unitSellUsd || 0) * Math.max(1, Number(draft.quantity || 1))).toFixed(2));
  const totalCostUsd = Number((Number(draft.unitCostUsd || 0) * Math.max(1, Number(draft.quantity || 1))).toFixed(4));
  const idemKey = tgstorex.makeIdempotencyKey("tgx_top");

  await withUserLock(user.userId, async () => {
    const freshUser = resolveStoreUser(appStore, user.userId, user);
    if (getUserUsdBalance(freshUser) + 0.0001 < totalUsd) {
      clearUserState(user.userId);
      return sendOrEditMessage(
        bot,
        chatId,
        isEn
          ? `❌ <b>Insufficient balance</b>\nRequired: <b>${formatPriceUsd(totalUsd)}</b>\nAvailable: <b>${formatPriceUsd(getUserUsdBalance(freshUser))}</b>`
          : `❌ <b>رصيدك غير كافٍ</b>\nالمطلوب: <b>${formatPriceUsd(totalUsd)}</b>\nالمتاح: <b>${formatPriceUsd(getUserUsdBalance(freshUser))}</b>`,
        { inline_keyboard: [[{ text: isEn ? "💳 Add Funds" : "💳 شحن الرصيد", callback_data: "service:balance_topup" }]] },
        messageId,
        "tgx.topup.insufficient"
      );
    }

    if (!appStore.spendUsdEquivalent(user.userId, totalUsd, RUB_PER_USD)) {
      clearUserState(user.userId);
      return sendOrEditMessage(
        bot,
        chatId,
        isEn ? "❌ Could not deduct balance." : "❌ تعذر خصم الرصيد حالياً.",
        { inline_keyboard: [[{ text: isEn ? "🔙 Back" : "🔙 رجوع", callback_data: "menu:digital_hub" }]] },
        messageId,
        "tgx.topup.deductFail"
      );
    }

    const reservedTx = appStore.addTransaction({
      type: "tgstorex_topup_order",
      serviceKey: `tgstorex_${draft.catKey}`,
      userId: user.userId,
      target: Object.values(draft.parameters || {}).join(" / "),
      quantity: draft.quantity,
      amountUsd: totalUsd,
      amount: Number((totalUsd * RUB_PER_USD).toFixed(2)),
      idempotencyKey: idemKey,
      status: "reserved",
    });

    clearUserState(user.userId);

    const res = await tgstorex.buyGameTopupOrder({
      packageId: Number(draft.pkgId),
      parameters: draft.parameters,
      quantity: draft.quantity,
      idempotencyKey: idemKey,
    });

    if (!res.ok) {
      appStore.addUsdBalance(user.userId, totalUsd);
      if (reservedTx?.id && typeof appStore.updateTransactionById === "function") {
        appStore.updateTransactionById(reservedTx.id, {
          status: "refunded",
          refundedAt: new Date().toISOString(),
          refundReason: String(res.message || "provider_failed").slice(0, 200),
        });
      }
      const safeErr = escapeHtml(tgstorex.sanitizeTgstorexPublicError(res.message));
      return sendOrEditMessage(
        bot,
        chatId,
        isEn
          ? `❌ <b>Order failed</b>\n${FRAME}\n${safeErr}\n♻️ <b>${formatPriceUsd(totalUsd)} refunded automatically.</b>`
          : `❌ <b>تعذر تنفيذ الطلب حالياً</b>\n${FRAME}\n${safeErr}\n♻️ <b>تم إعادة ${formatPriceUsd(totalUsd)} إلى رصيدك تلقائياً.</b>`,
        { inline_keyboard: [[{ text: isEn ? "🔙 Back" : "🔙 رجوع", callback_data: "menu:digital_hub" }]] },
        messageId,
        "tgx.topup.failed"
      );
    }

    const profitUsd = Math.max(0, Number((totalUsd - (res.costUsd > 0 ? res.costUsd : totalCostUsd)).toFixed(4)));
    appStore.incrementTransactions?.(user.userId);
    appStore.addProfit?.(Number((profitUsd * RUB_PER_USD).toFixed(2)));
    if (reservedTx?.id && typeof appStore.updateTransactionById === "function") {
      appStore.updateTransactionById(reservedTx.id, {
        status: "completed",
        providerOrderId: res.orderId,
        costUsd: res.costUsd > 0 ? res.costUsd : totalCostUsd,
      });
    }

    const delivery = formatDeliveryData(res.deliveryData);
    const receipt = isEn
      ? [
          "✅ <b>Order Submitted Successfully!</b>",
          FRAME,
          `🆔 Order ID: <code>${escapeHtml(res.shortId || res.orderId)}</code>`,
          `🛍️ Service: <b>${escapeHtml(draft.svcName)}</b>`,
          `📦 Package: <b>${escapeHtml(draft.pkgName)}</b>`,
          `💵 Paid: <b>${formatPriceUsd(totalUsd)}</b>`,
          delivery ? `${FRAME}\n${delivery}` : null,
        ].filter(Boolean).join("\n")
      : [
          "✅ <b>تم تنفيذ الطلب بنجاح!</b>",
          FRAME,
          `🆔 رقم الطلب: <code>${escapeHtml(res.shortId || res.orderId)}</code>`,
          `🛍️ الخدمة: <b>${escapeHtml(draft.svcName)}</b>`,
          `📦 الباقة: <b>${escapeHtml(draft.pkgName)}</b>`,
          `💵 المدفوع: <b>${formatPriceUsd(totalUsd)}</b>`,
          delivery ? `${FRAME}\n${delivery}` : null,
        ].filter(Boolean).join("\n");

    return sendOrEditMessage(
      bot,
      chatId,
      receipt,
      { inline_keyboard: [[{ text: isEn ? "🔙 Back" : "🔙 رجوع", callback_data: "menu:digital_hub" }]] },
      messageId,
      "tgx.topup.ok"
    );
  });
}

async function executeSubscriptionOrder(bot, chatId, user, messageId, appStore) {
  const lang = getUserLang(user);
  const isEn = lang === "en";
  const st = getUserState(user.userId);
  if (!st || st.name !== "TGX_CONFIRM_SUB") {
    return sendSubscriptionsMenu(bot, chatId, user, 0, { messageId, appStore });
  }
  const sub = st;
  const subTitle = sub.subTitle || sub.entityName || sub.slug || "";
  const totalUsd = Number(sub.sellUsd || 0);
  const idemKey = tgstorex.makeIdempotencyKey("tgx_sub");

  await withUserLock(user.userId, async () => {
    const freshUser = resolveStoreUser(appStore, user.userId, user);
    if (getUserUsdBalance(freshUser) + 0.0001 < totalUsd) {
      clearUserState(user.userId);
      return sendOrEditMessage(
        bot,
        chatId,
        isEn
          ? `❌ <b>Insufficient balance</b>\nRequired: <b>${formatPriceUsd(totalUsd)}</b>`
          : `❌ <b>رصيدك غير كافٍ</b>\nالمطلوب: <b>${formatPriceUsd(totalUsd)}</b>`,
        { inline_keyboard: [[{ text: isEn ? "💳 Add Funds" : "💳 شحن الرصيد", callback_data: "service:balance_topup" }]] },
        messageId,
        "tgx.sub.insufficient"
      );
    }

    if (!appStore.spendUsdEquivalent(user.userId, totalUsd, RUB_PER_USD)) {
      clearUserState(user.userId);
      return sendOrEditMessage(
        bot,
        chatId,
        isEn ? "❌ Could not deduct balance." : "❌ تعذر خصم الرصيد حالياً.",
        { inline_keyboard: [[{ text: isEn ? "🔙 Back" : "🔙 رجوع", callback_data: "menu:digital_hub" }]] },
        messageId,
        "tgx.sub.deductFail"
      );
    }

    const reservedTx = appStore.addTransaction({
      type: "tgstorex_subscription_order",
      serviceKey: "tgstorex_subscriptions",
      userId: user.userId,
      target: sub.slug,
      quantity: 1,
      amountUsd: totalUsd,
      amount: Number((totalUsd * RUB_PER_USD).toFixed(2)),
      idempotencyKey: idemKey,
      status: "reserved",
    });

    clearUserState(user.userId);

    const res = await tgstorex.buySubscriptionOrder({
      slug: sub.slug,
      quantity: 1,
      idempotencyKey: idemKey,
    });

    if (!res.ok) {
      appStore.addUsdBalance(user.userId, totalUsd);
      if (reservedTx?.id && typeof appStore.updateTransactionById === "function") {
        appStore.updateTransactionById(reservedTx.id, {
          status: "refunded",
          refundedAt: new Date().toISOString(),
          refundReason: String(res.message || "provider_failed").slice(0, 200),
        });
      }
      const safeErr = escapeHtml(tgstorex.sanitizeTgstorexPublicError(res.message));
      return sendOrEditMessage(
        bot,
        chatId,
        isEn
          ? `❌ <b>Subscription purchase failed</b>\n${FRAME}\n${safeErr}\n♻️ <b>${formatPriceUsd(totalUsd)} refunded automatically.</b>`
          : `❌ <b>تعذر شراء الاشتراك حالياً</b>\n${FRAME}\n${safeErr}\n♻️ <b>تم إعادة ${formatPriceUsd(totalUsd)} إلى رصيدك تلقائياً.</b>`,
        { inline_keyboard: [[{ text: isEn ? "🔙 Back to Subscriptions" : "🔙 رجوع للاشتراكات", callback_data: "tgx:cat:subs:0" }]] },
        messageId,
        "tgx.sub.failed"
      );
    }

    const profitUsd = Math.max(0, Number((totalUsd - (res.costUsd > 0 ? res.costUsd : Number(sub.costUsd || 0))).toFixed(4)));
    appStore.incrementTransactions?.(user.userId);
    appStore.addProfit?.(Number((profitUsd * RUB_PER_USD).toFixed(2)));
    if (reservedTx?.id && typeof appStore.updateTransactionById === "function") {
      appStore.updateTransactionById(reservedTx.id, {
        status: "completed",
        providerOrderId: res.orderId,
        costUsd: res.costUsd > 0 ? res.costUsd : Number(sub.costUsd || 0),
      });
    }

    const delivery = formatDeliveryData(res.deliveryData);
    const receipt = isEn
      ? [
          "✅ <b>Subscription Purchased!</b>",
          FRAME,
          `🆔 Order ID: <code>${escapeHtml(res.shortId || res.orderId)}</code>`,
          `💻 Plan: <b>${escapeHtml(subTitle)}</b>`,
          `💵 Paid: <b>${formatPriceUsd(totalUsd)}</b>`,
          delivery ? `${FRAME}\n🔑 <b>Delivery:</b>\n${delivery}` : null,
        ].filter(Boolean).join("\n")
      : [
          "✅ <b>تم شراء الاشتراك بنجاح!</b>",
          FRAME,
          `🆔 رقم الطلب: <code>${escapeHtml(res.shortId || res.orderId)}</code>`,
          `💻 الاشتراك: <b>${escapeHtml(subTitle)}</b>`,
          `💵 المدفوع: <b>${formatPriceUsd(totalUsd)}</b>`,
          delivery ? `${FRAME}\n🔑 <b>بيانات التسليم:</b>\n${delivery}` : null,
        ].filter(Boolean).join("\n");

    return sendOrEditMessage(
      bot,
      chatId,
      receipt,
      { inline_keyboard: [[{ text: isEn ? "🔙 Back" : "🔙 رجوع", callback_data: "menu:digital_hub" }]] },
      messageId,
      "tgx.sub.ok"
    );
  });
}

async function executeSessionOrder(bot, chatId, user, iso, retPage, messageId, appStore) {
  const lang = getUserLang(user);
  const isEn = lang === "en";
  const country = (syncStore.sessions || []).find((c) => String(c.iso || c.id).toUpperCase() === String(iso).toUpperCase());
  if (!country) {
    return sendSessionsMenu(bot, chatId, user, retPage, { messageId, appStore });
  }
  const sellUsd = calcSellUsd(country.priceUsd, appStore);
  const idemKey = tgstorex.makeIdempotencyKey("tgx_sess");

  await withUserLock(user.userId, async () => {
    const freshUser = resolveStoreUser(appStore, user.userId, user);
    if (getUserUsdBalance(freshUser) + 0.0001 < sellUsd) {
      return sendOrEditMessage(
        bot,
        chatId,
        isEn
          ? `❌ <b>Insufficient balance</b>\nRequired: <b>${formatPriceUsd(sellUsd)}</b>`
          : `❌ <b>رصيدك غير كافٍ</b>\nالمطلوب: <b>${formatPriceUsd(sellUsd)}</b>`,
        { inline_keyboard: [[{ text: isEn ? "💳 Add Funds" : "💳 شحن الرصيد", callback_data: "service:balance_topup" }]] },
        messageId,
        "tgx.sess.insufficient"
      );
    }

    if (!appStore.spendUsdEquivalent(user.userId, sellUsd, RUB_PER_USD)) {
      return sendOrEditMessage(
        bot,
        chatId,
        isEn ? "❌ Could not deduct balance." : "❌ تعذر خصم الرصيد حالياً.",
        { inline_keyboard: [[{ text: isEn ? "🔙 Back" : "🔙 رجوع", callback_data: "tgx:cat:sess:0" }]] },
        messageId,
        "tgx.sess.deductFail"
      );
    }

    const reservedTx = appStore.addTransaction({
      type: "tgstorex_session_order",
      serviceKey: "tgstorex_sessions",
      userId: user.userId,
      target: iso,
      quantity: 1,
      amountUsd: sellUsd,
      amount: Number((sellUsd * RUB_PER_USD).toFixed(2)),
      idempotencyKey: idemKey,
      status: "reserved",
    });

    const res = await tgstorex.buyReadyNumber("tg", null, {
      countryIso: iso,
      orderType: "sessions",
      idempotencyKey: idemKey,
    });

    if (!res.ok) {
      appStore.addUsdBalance(user.userId, sellUsd);
      if (reservedTx?.id && typeof appStore.updateTransactionById === "function") {
        appStore.updateTransactionById(reservedTx.id, {
          status: "refunded",
          refundedAt: new Date().toISOString(),
          refundReason: String(res.message || "provider_failed").slice(0, 200),
        });
      }
      const safeErr = escapeHtml(tgstorex.sanitizeTgstorexPublicError(res.message));
      return sendOrEditMessage(
        bot,
        chatId,
        isEn
          ? `❌ <b>Session purchase failed</b>\n${FRAME}\n${safeErr}\n♻️ <b>${formatPriceUsd(sellUsd)} refunded automatically.</b>`
          : `❌ <b>تعذر شراء الجلسة حالياً</b>\n${FRAME}\n${safeErr}\n♻️ <b>تم إعادة ${formatPriceUsd(sellUsd)} إلى رصيدك تلقائياً.</b>`,
        { inline_keyboard: [[{ text: isEn ? "🔙 Back" : "🔙 رجوع", callback_data: "tgx:cat:sess:0" }]] },
        messageId,
        "tgx.sess.failed"
      );
    }

    appStore.incrementTransactions?.(user.userId);
    const profitUsd = Math.max(0, Number((sellUsd - (res.costUsd > 0 ? res.costUsd : Number(country.priceUsd || 0))).toFixed(4)));
    appStore.addProfit?.(Number((profitUsd * RUB_PER_USD).toFixed(2)));
    if (reservedTx?.id && typeof appStore.updateTransactionById === "function") {
      appStore.updateTransactionById(reservedTx.id, {
        status: "completed",
        providerOrderId: res.orderId,
      });
    }

    const delivery = formatDeliveryData(res.deliveryData);
    return sendOrEditMessage(
      bot,
      chatId,
      isEn
        ? [
            "✅ <b>Session Purchased!</b>",
            FRAME,
            `🆔 Order ID: <code>${escapeHtml(res.shortId || res.orderId)}</code>`,
            res.phoneNumber ? `📱 Number: <code>+${escapeHtml(res.phoneNumber)}</code>` : null,
            delivery ? `${FRAME}\n${delivery}` : null,
          ].filter(Boolean).join("\n")
        : [
            "✅ <b>تم شراء الجلسة بنجاح!</b>",
            FRAME,
            `🆔 رقم الطلب: <code>${escapeHtml(res.shortId || res.orderId)}</code>`,
            res.phoneNumber ? `📱 الرقم: <code>+${escapeHtml(res.phoneNumber)}</code>` : null,
            delivery ? `${FRAME}\n${delivery}` : null,
          ].filter(Boolean).join("\n"),
      { inline_keyboard: [[{ text: isEn ? "🔙 Back" : "🔙 رجوع", callback_data: "menu:digital_hub" }]] },
      messageId,
      "tgx.sess.ok"
    );
  });
}

async function handleTgstorexCatalogCallback(bot, query, appStore) {
  const data = String(query?.data || "");
  if (!data.startsWith("tgx:")) return false;

  const userId = query.from?.id;
  const chatId = query.message?.chat?.id || userId;
  const messageId = query.message?.message_id;
  const user = query.__cachedUser || resolveStoreUser(appStore, userId, { userId, language: "ar" });
  const lang = getUserLang(user);
  const isEn = lang === "en";

  const ack = (text = "", showAlert = false) => {
    if (!query.__answered) {
      query.__answered = true;
      safeTelegramCall("tgx.ack", () => bot.answerCallbackQuery(query.id, text ? { text, show_alert: showAlert } : {})).catch(() => {});
    }
  };

  const parts = data.split(":");
  const action = parts[1];

  if (action === "hub") {
    ack();
    clearUserState(userId);
    const { sendDigitalHubMenu } = require("./profileService");
    await sendDigitalHubMenu(bot, chatId, user, { messageId });
    return true;
  }

  if (action === "other") {
    ack();
    clearUserState(userId);
    await sendOtherMenu(bot, chatId, user, { messageId, appStore });
    return true;
  }

  if (action === "cancel") {
    ack(isEn ? "Cancelled" : "تم الإلغاء");
    clearUserState(userId);
    const { sendDigitalHubMenu } = require("./profileService");
    await sendDigitalHubMenu(bot, chatId, user, { messageId });
    return true;
  }

  if (action === "sync") {
    if (!isAdminUser(userId)) {
      ack(isEn ? "Admin only" : "للمدير فقط", true);
      return true;
    }
    ack(isEn ? "🔄 Syncing all sections..." : "🔄 جاري مزامنة جميع الأقسام...");
    await syncAllTgstorexServices({ force: true });
    const { sendDigitalHubMenu } = require("./profileService");
    await sendDigitalHubMenu(bot, chatId, user, { messageId });
    return true;
  }

  if (action === "search") {
    ack();
    setUserState(userId, "TGX_SEARCH");
    await sendOrEditMessage(
      bot,
      chatId,
      isEn
        ? `🔍 <b>Search Store Catalog</b>\n${FRAME}\nSend the name of a game, app, card, or subscription:`
        : `🔍 <b>بحث في الخدمات</b>\n${FRAME}\nأرسل اسم اللعبة أو التطبيق أو البطاقة أو الاشتراك:`,
      { inline_keyboard: [[{ text: isEn ? "🔙 Back" : "🔙 رجوع", callback_data: "menu:digital_hub", style: "primary" }]] },
      messageId,
      "tgx.searchPrompt"
    );
    return true;
  }

  if (action === "cat") {
    ack();
    const catKey = parts[2] || "games";
    const page = parseInt(parts[3], 10) || 0;
    if (catKey === "subs") {
      await sendSubscriptionsMenu(bot, chatId, user, page, { messageId, appStore });
    } else if (catKey === "sess") {
      await sendSessionsMenu(bot, chatId, user, page, { messageId, appStore });
    } else {
      await sendTopupCategoryMenu(bot, chatId, user, catKey, page, { messageId, appStore });
    }
    return true;
  }

  if (action === "s") {
    ack();
    const catShort = parts[2] || "g";
    const svcId = parts[3] || "";
    const retPage = parseInt(parts[4], 10) || 0;
    await sendTopupServicePackages(bot, chatId, user, catShort, svcId, retPage, 0, { messageId, appStore });
    return true;
  }

  if (action === "sp") {
    ack();
    const catShort = parts[2] || "g";
    const svcId = parts[3] || "";
    const retPage = parseInt(parts[4], 10) || 0;
    const pkgPage = parseInt(parts[5], 10) || 0;
    await sendTopupServicePackages(bot, chatId, user, catShort, svcId, retPage, pkgPage, { messageId, appStore });
    return true;
  }

  if (action === "p") {
    ack();
    const catShort = parts[2] || "g";
    const svcId = parts[3] || "";
    const pkgId = parts[4] || "";
    const catKey = CAT_CODE_MAP[catShort] || "games";
    const svc = getTopupService(catKey, svcId);
    const pkg = svc?.packages?.find((p) => String(p.id) === String(pkgId));
    if (!svc || !pkg) {
      await sendTopupCategoryMenu(bot, chatId, user, catKey, 0, { messageId, appStore });
      return true;
    }
    const unitSellUsd = calcSellUsd(pkg.priceUsd, appStore);
    const draft = {
      catKey,
      catShort,
      svcId: svc.id,
      svcName: getServiceLabel(svc, isEn),
      pkgId: pkg.id,
      pkgName: getPackageLabel(pkg, isEn),
      unitCostUsd: Number(pkg.priceUsd),
      unitSellUsd,
      quantity: 1,
      qntAllow: Boolean(pkg.qntAllow),
      fields: describeRequiredFields(pkg),
      fieldIndex: 0,
      parameters: {},
    };
    if (draft.qntAllow) {
      setUserState(userId, "TGX_AWAIT_QTY", draft);
      await sendOrEditMessage(
        bot,
        chatId,
        isEn
          ? `🔢 <b>${escapeHtml(draft.svcName)}</b>\n${FRAME}\n📦 ${escapeHtml(draft.pkgName)}\n💵 Unit price: <b>${formatPriceUsd(unitSellUsd)}</b>\n\nSend the desired quantity (1 - 100):`
          : `🔢 <b>${escapeHtml(draft.svcName)}</b>\n${FRAME}\n📦 ${escapeHtml(draft.pkgName)}\n💵 سعر الوحدة: <b>${formatPriceUsd(unitSellUsd)}</b>\n\nأرسل الكمية المطلوبة (1 - 100):`,
        { inline_keyboard: [[{ text: isEn ? "❌ Cancel" : "❌ إلغاء", callback_data: "tgx:cancel" }]] },
        messageId,
        "tgx.qtyPrompt"
      );
      return true;
    }
    await promptNextFieldOrConfirm(bot, chatId, user, draft, { messageId, appStore });
    return true;
  }

  if (action === "bt") {
    ack(isEn ? "Processing order..." : "جاري تنفيذ الطلب...");
    await executeTopupOrder(bot, chatId, user, messageId, appStore);
    return true;
  }

  if (action === "u") {
    ack();
    const idx = parseInt(parts[2], 10) || 0;
    const retPage = parseInt(parts[3], 10) || 0;
    await sendSubscriptionDetails(bot, chatId, user, idx, retPage, { messageId, appStore });
    return true;
  }

  if (action === "bu") {
    ack(isEn ? "Purchasing subscription..." : "جاري شراء الاشتراك...");
    await executeSubscriptionOrder(bot, chatId, user, messageId, appStore);
    return true;
  }

  if (action === "n") {
    ack();
    const iso = String(parts[2] || "").toUpperCase();
    const retPage = parseInt(parts[3], 10) || 0;
    const country = (syncStore.sessions || []).find((c) => String(c.iso || c.id).toUpperCase() === iso);
    if (!country) {
      await sendSessionsMenu(bot, chatId, user, retPage, { messageId, appStore });
      return true;
    }
    const meta = ISO_COUNTRY_META[iso] || {};
    const name = isEn ? (meta.en || country.nameEn || iso) : (meta.ar || country.name || iso);
    const flag = country.flag || isoToFlag(iso);
    const sellUsd = calcSellUsd(country.priceUsd, appStore);
    await sendOrEditMessage(
      bot,
      chatId,
      isEn
        ? `🔐 <b>Telegram Session — ${flag} ${escapeHtml(name)}</b>\n${FRAME}\n📦 Available: <b>${country.available}</b>\n💵 Price: <b>${formatPriceUsd(sellUsd)}</b>\n💰 Balance: <b>${formatPriceUsd(getUserUsdBalance(user))}</b>`
        : `🔐 <b>جلسة تيليجرام — ${flag} ${escapeHtml(name)}</b>\n${FRAME}\n📦 المتوفر: <b>${country.available}</b>\n💵 السعر: <b>${formatPriceUsd(sellUsd)}</b>\n💰 رصيدك: <b>${formatPriceUsd(getUserUsdBalance(user))}</b>`,
      {
        inline_keyboard: [
          [{ text: isEn ? `✅ Buy (${formatPriceUsd(sellUsd)})` : `✅ شراء (${formatPriceUsd(sellUsd)})`, callback_data: `tgx:bn:${iso}:${retPage}`, style: "success" }],
          [{ text: isEn ? "🔙 Back" : "🔙 رجوع", callback_data: `tgx:cat:sess:${retPage}` }],
        ],
      },
      messageId,
      "tgx.sess.details"
    );
    return true;
  }

  if (action === "bn") {
    ack(isEn ? "Purchasing session..." : "جاري شراء الجلسة...");
    const iso = String(parts[2] || "").toUpperCase();
    const retPage = parseInt(parts[3], 10) || 0;
    await executeSessionOrder(bot, chatId, user, iso, retPage, messageId, appStore);
    return true;
  }

  ack();
  return true;
}

async function handleTgstorexCatalogTextInput(bot, msg, appStore) {
  const userId = msg?.from?.id;
  if (!userId) return false;
  const st = getUserState(userId);
  if (!st || !["TGX_SEARCH", "TGX_AWAIT_QTY", "TGX_AWAIT_FIELD"].includes(st.name)) {
    return false;
  }

  const chatId = msg.chat.id;
  const rawText = String(msg.text || "").trim();
  const user = resolveStoreUser(appStore, userId, { userId, language: "ar" });
  const lang = getUserLang(user);
  const isEn = lang === "en";

  if (!rawText || rawText.startsWith("/")) {
    clearUserState(userId);
    return false;
  }

  if (st.name === "TGX_SEARCH") {
    clearUserState(userId);
    const q = normalizeArabicSearch(rawText);
    const matches = [];
    for (const catKey of ["games", "apps", "cards", "other"]) {
      const catShort = CAT_TO_SHORT[catKey];
      for (const svc of syncStore[catKey] || []) {
        const ar = normalizeArabicSearch(svc.name_ar);
        const en = normalizeArabicSearch(svc.name);
        if (ar.includes(q) || en.includes(q)) {
          matches.push({
            text: `${CAT_META[catKey].icon} ${getServiceLabel(svc, isEn).slice(0, 30)}`,
            callback_data: `tgx:s:${catShort}:${svc.id}:0`,
          });
        }
      }
    }
    (syncStore.subscriptions || []).forEach((sub, idx) => {
      if (normalizeArabicSearch(sub.name).includes(q) || normalizeArabicSearch(sub.slug).includes(q)) {
        matches.push({
          text: `${CAT_META.subs.icon} ${String(sub.name).slice(0, 30)}`,
          callback_data: `tgx:u:${idx}:0`,
        });
      }
    });

    if (matches.length === 0) {
      await bot.sendMessage(
        chatId,
        isEn
          ? `❌ No services matched: <b>${escapeHtml(rawText)}</b>`
          : `❌ لا توجد خدمات مطابقة لـ: <b>${escapeHtml(rawText)}</b>`,
        {
          parse_mode: "HTML",
          reply_markup: { inline_keyboard: [[{ text: isEn ? "🔙 Back" : "🔙 رجوع", callback_data: "menu:digital_hub" }]] },
        }
      );
      return true;
    }

    const rows = matches.slice(0, 14).map((btn) => [btn]);
    rows.push([{ text: isEn ? "🔙 Back" : "🔙 رجوع", callback_data: "menu:digital_hub" }]);
    await bot.sendMessage(
      chatId,
      isEn
        ? `🔍 <b>Search results for:</b> <i>${escapeHtml(rawText)}</i> (${matches.length})`
        : `🔍 <b>نتائج البحث عن:</b> <i>${escapeHtml(rawText)}</i> (${matches.length})`,
      { parse_mode: "HTML", reply_markup: { inline_keyboard: rows } }
    );
    return true;
  }

  if (st.name === "TGX_AWAIT_QTY") {
    const qty = parseInt(rawText.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)), 10);
    if (!Number.isFinite(qty) || qty < 1 || qty > 100) {
      await bot.sendMessage(
        chatId,
        isEn ? "⚠️ Please enter a valid quantity between 1 and 100." : "⚠️ يرجى إدخال كمية صحيحة بين 1 و 100."
      );
      return true;
    }
    const draft = { ...st, quantity: qty };
    await promptNextFieldOrConfirm(bot, chatId, user, draft, { appStore });
    return true;
  }

  if (st.name === "TGX_AWAIT_FIELD") {
    const draft = { ...st };
    const fields = draft.fields || [];
    const idx = draft.fieldIndex || 0;
    const field = fields[idx];
    if (field) {
      draft.parameters = { ...(draft.parameters || {}), [field.fieldname]: rawText.slice(0, 200) };
      draft.fieldIndex = idx + 1;
    }
    await promptNextFieldOrConfirm(bot, chatId, user, draft, { appStore });
    return true;
  }

  return false;
}

function normalizeCatalogImageUrl(rawImg) {
  const s = String(rawImg || "").trim();
  if (!s) return "";
  if (/^https:\/\//i.test(s)) return s;
  if (/^http:\/\//i.test(s)) return s.replace(/^http:\/\//i, "https://");
  if (s.startsWith("/")) return `https://tgstorex.com${s}`;
  if (/^\/\//.test(s)) return `https:${s}`;
  return "";
}

function getAllowedCatalogImageSet() {
  const set = new Set();
  for (const key of ["games", "apps", "cards", "other"]) {
    const list = Array.isArray(syncStore[key]) ? syncStore[key] : [];
    for (const svc of list) {
      const u = normalizeCatalogImageUrl(svc?.imageUrl);
      if (u) set.add(u);
    }
  }
  return set;
}

function getTopupPackageById(packageId) {
  const pid = String(packageId || "").trim();
  if (!pid) return null;
  for (const catKey of ["games", "apps", "cards", "other"]) {
    const list = Array.isArray(syncStore[catKey]) ? syncStore[catKey] : [];
    for (const svc of list) {
      const pkgs = Array.isArray(svc?.packages) ? svc.packages : [];
      const found = pkgs.find((p) => String(p.id) === pid);
      if (found) {
        return { catKey, svc, pkg: found };
      }
    }
  }
  return null;
}

function getSubscriptionBySlug(slug) {
  const target = String(slug || "").trim();
  if (!target) return null;
  return (syncStore.subscriptions || []).find((s) => String(s.slug) === target) || null;
}

function getMiniAppSectionData(sectionKey, { lang = "ar", appStore = null } = {}) {
  const isEn = lang === "en";
  if (sectionKey === "software") {
    const items = (Array.isArray(syncStore.subscriptions) ? syncStore.subscriptions : [])
      .filter((s) => s && s.slug && Number(s.priceUsd) > 0)
      .map((s) => ({
        slug: String(s.slug),
        title: String(s.name || s.slug),
        duration: s.duration ? String(s.duration) : "",
        warranty: String(s.warranty || ""),
        region: String(s.region || (isEn ? "Global" : "عالمي")),
        stock: Number(s.stock || 0),
        priceUsd: calcSellUsd(s.priceUsd, appStore),
      }));
    return { items, syncedAt: syncStore.lastSyncAt || null };
  }

  const catKey = ["games", "apps", "cards", "other"].includes(sectionKey) ? sectionKey : "games";
  const list = Array.isArray(syncStore[catKey]) ? syncStore[catKey] : [];
  const items = list.map((svc) => {
    const imgUrl = normalizeCatalogImageUrl(svc.imageUrl);
    const pkgs = (Array.isArray(svc.packages) ? svc.packages : [])
      .filter((p) => p && Number(p.priceUsd) > 0)
      .map((p) => ({
        id: String(p.id),
        name: isEn ? (p.name || p.name_ar) : (p.name_ar || p.name),
        priceUsd: calcSellUsd(p.priceUsd, appStore),
        discount: Number(p.discountPercentage || 0) > 0 ? Math.round(Number(p.discountPercentage)) : 0,
        qntAllow: Boolean(p.qntAllow),
        fields: describeRequiredFields(p),
      }));
    const minPrice = pkgs.length ? Math.min(...pkgs.map((p) => p.priceUsd).filter((n) => n > 0)) : 0;
    return {
      id: String(svc.id),
      code: String(svc.code || svc.slug || ""),
      catKey,
      name: isEn ? (svc.name || svc.name_ar) : (svc.name_ar || svc.name),
      nameEn: String(svc.name || ""),
      img: imgUrl ? `/webapp/img-proxy?u=${encodeURIComponent(imgUrl)}` : "",
      minPriceUsd: Number.isFinite(minPrice) ? Number(minPrice.toFixed(2)) : 0,
      packages: pkgs,
    };
  }).filter((x) => x.packages.length > 0);

  return { items, syncedAt: syncStore.lastSyncAt || null };
}

module.exports = {
  syncAllTgstorexServices,
  startTgstorexAutoSync,
  hasExtraTgstorexServices,
  getSyncedSummary,
  getAllowedCatalogImageSet,
  getTopupPackageById,
  getSubscriptionBySlug,
  getMiniAppSectionData,
  calcSellUsd,
  describeRequiredFields,
  sendTgstorexHubMenu,
  sendOtherMenu,
  sendTopupCategoryMenu,
  sendSubscriptionsMenu,
  sendSessionsMenu,
  handleTgstorexCatalogCallback,
  handleTgstorexCatalogTextInput,
};
