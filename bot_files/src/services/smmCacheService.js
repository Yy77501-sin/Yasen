const axios = require("axios");
const fs = require("fs");
const path = require("path");
const { DATA_DIR } = require("../config");
const { logBotError } = require("./errorLogger");
const { getAxiosNetworkOptions } = require("../utils/network");

const CACHE_FILE = path.join(DATA_DIR, "smm_cache.json");
const LEGACY_CACHE_FILE = path.join(__dirname, "..", "..", "smm_cache.json");

const smmProxyUrl = String(process.env.SMM_PROXY_URL || process.env.HTTPS_PROXY || process.env.HTTP_PROXY || "").trim();
const smmNetworkOptions = getAxiosNetworkOptions(smmProxyUrl);

const SMM_REQ_HEADERS = {
  "Content-Type": "application/x-www-form-urlencoded",
  "User-Agent": "TopSIM-Bot/2.0 (+SMMTigers)",
  Accept: "application/json, text/plain, */*",
};

const PLATFORM_DEFS = [
  { key: "telegram", icon: "✈️", label_ar: "تيليجرام", label_en: "Telegram" },
  { key: "instagram", icon: "📸", label_ar: "انستقرام", label_en: "Instagram" },
  { key: "tiktok", icon: "🎵", label_ar: "تيك توك", label_en: "TikTok" },
  { key: "youtube", icon: "📺", label_ar: "يوتيوب", label_en: "YouTube" },
  { key: "facebook", icon: "📘", label_ar: "فيسبوك", label_en: "Facebook" },
  { key: "whatsapp", icon: "💬", label_ar: "واتساب", label_en: "WhatsApp" },
  { key: "twitter", icon: "🐦", label_ar: "تويتر / X", label_en: "Twitter / X" },
  { key: "snapchat", icon: "👻", label_ar: "سناب شات", label_en: "Snapchat" },
  { key: "threads", icon: "🧵", label_ar: "ثريدز", label_en: "Threads" },
  { key: "discord", icon: "🎮", label_ar: "ديسكورد", label_en: "Discord" },
  { key: "twitch", icon: "🟣", label_ar: "تويتش", label_en: "Twitch" },
  { key: "spotify", icon: "🎧", label_ar: "سبوتيفاي", label_en: "Spotify" },
  { key: "kwai", icon: "🎥", label_ar: "كواي", label_en: "Kwai" },
  { key: "likee", icon: "💖", label_ar: "لايكي", label_en: "Likee" },
  { key: "kick", icon: "🟩", label_ar: "كيك", label_en: "Kick" },
  { key: "pinterest", icon: "📌", label_ar: "بنترست", label_en: "Pinterest" },
  { key: "linkedin", icon: "💼", label_ar: "لينكدإن", label_en: "LinkedIn" },
  { key: "reddit", icon: "👽", label_ar: "ريديت", label_en: "Reddit" },
  { key: "traffic", icon: "🌍", label_ar: "زيارات مواقع", label_en: "Website Traffic" },
  { key: "other", icon: "✨", label_ar: "منصات أخرى", label_en: "Other Platforms" },
];

const PLATFORM_MAP = Object.fromEntries(PLATFORM_DEFS.map((p) => [p.key, p]));

const CATEGORY_DEFS = {
  members: { key: "members", icon: "👥", label_ar: "رشق أعضاء ومشتركين", label_en: "Members & Subscribers" },
  followers: { key: "followers", icon: "👤", label_ar: "رشق متابعين", label_en: "Followers" },
  views: { key: "views", icon: "👁️", label_ar: "رشق مشاهدات", label_en: "Views" },
  reels_views: { key: "reels_views", icon: "🎬", label_ar: "مشاهدات ريلز / فيديو", label_en: "Reels & Video Views" },
  story_views: { key: "story_views", icon: "📖", label_ar: "مشاهدات ستوري", label_en: "Story Views" },
  reactions: { key: "reactions", icon: "❤️", label_ar: "تفاعلات ومنشورات", label_en: "Reactions" },
  likes: { key: "likes", icon: "👍", label_ar: "رشق لايكات", label_en: "Likes" },
  comments: { key: "comments", icon: "💬", label_ar: "تعليقات", label_en: "Comments" },
  boosts: { key: "boosts", icon: "⚡", label_ar: "تعزيز قنوات (Boost)", label_en: "Channel Boosts" },
  votes: { key: "votes", icon: "🗳️", label_ar: "تصويتات واستطلاعات", label_en: "Poll & Votes" },
  bot_start: { key: "bot_start", icon: "🤖", label_ar: "تشغيل وإحالات البوت", label_en: "Bot Start & Referrals" },
  premium: { key: "premium", icon: "⭐", label_ar: "نجوم وبريميوم", label_en: "Stars & Premium" },
  shares: { key: "shares", icon: "🔁", label_ar: "مشاركات وإعادة نشر", label_en: "Shares & Reposts" },
  saves: { key: "saves", icon: "🔖", label_ar: "حفظ منشورات", label_en: "Saves" },
  live: { key: "live", icon: "🔴", label_ar: "مشاهدات بث مباشر", label_en: "Live Stream Views" },
  general: { key: "general", icon: "📦", label_ar: "خدمات متنوعة", label_en: "General Services" },
};

const CATEGORY_ORDER = [
  "members",
  "followers",
  "views",
  "reels_views",
  "story_views",
  "reactions",
  "likes",
  "boosts",
  "votes",
  "comments",
  "shares",
  "saves",
  "bot_start",
  "premium",
  "live",
  "general",
];

let memCache = {
  mtimeMs: -1,
  fetchedAt: null,
  services: [],
};

function normalizeSmmApiUrl(rawUrl) {
  const raw = String(rawUrl || "").trim();
  if (!raw) return "";
  const withProto = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const u = new URL(withProto);
    const cleanPath = u.pathname.replace(/\/+$/, "");
    if (!cleanPath || cleanPath === "/") {
      u.pathname = "/api/v2";
    } else {
      u.pathname = cleanPath;
    }
    return u.toString().replace(/\/+$/, "");
  } catch (_) {
    return withProto.replace(/\/+$/, "");
  }
}

function getPlatformDef(platformKey) {
  return PLATFORM_MAP[String(platformKey || "").toLowerCase()] || PLATFORM_MAP.other;
}

function getCategoryDef(categoryKey) {
  return CATEGORY_DEFS[String(categoryKey || "").toLowerCase()] || CATEGORY_DEFS.general;
}

function getSmmPricingConfig(appStore = null) {
  const cfg = appStore && typeof appStore.getServiceSetting === "function"
    ? appStore.getServiceSetting("social_boost")
    : {};
  const marginPercent = Math.max(0, Number(cfg?.profitMarginPercent ?? process.env.SMM_PROFIT_MARGIN ?? 30));
  const rawRate = Number(cfg?.exchangeRateRubPerUsd || process.env.SMM_RUB_PER_USD || process.env.RUB_PER_USD || 85);
  const rubPerUsd = Number.isFinite(rawRate) && rawRate > 0 ? rawRate : 85;
  return {
    marginPercent,
    marginMultiplier: 1 + marginPercent / 100,
    rubPerUsd,
  };
}

function normalizeApiResponse(data) {
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.data)) return data.data;
  if (data && Array.isArray(data.services)) return data.services;
  if (data && typeof data === "object" && !data.error) {
    const values = Object.values(data);
    if (values.length) {
      if (Array.isArray(values[0])) return values.flat();
      return values
        .map((v, idx) =>
          v && typeof v === "object"
            ? { ...v, service: v.service || v.id || v.sid || Object.keys(data)[idx] }
            : null
        )
        .filter(Boolean);
    }
  }
  return [];
}

function loadCacheMetaAndServices() {
  const targetFile = fs.existsSync(CACHE_FILE)
    ? CACHE_FILE
    : fs.existsSync(LEGACY_CACHE_FILE)
      ? LEGACY_CACHE_FILE
      : null;
  if (!targetFile) {
    return { fetchedAt: null, services: [] };
  }
  try {
    const stat = fs.statSync(targetFile);
    if (memCache.mtimeMs === stat.mtimeMs && Array.isArray(memCache.services)) {
      return { fetchedAt: memCache.fetchedAt, services: memCache.services };
    }
    const raw = fs.readFileSync(targetFile, "utf8");
    const parsed = JSON.parse(raw || "{}");
    const list = Array.isArray(parsed.services) ? parsed.services : [];
    memCache = {
      mtimeMs: stat.mtimeMs,
      fetchedAt: parsed.fetchedAt || parsed.lastUpdated || null,
      services: list,
    };
    return { fetchedAt: memCache.fetchedAt, services: list };
  } catch (_) {
    return { fetchedAt: null, services: [] };
  }
}

function loadCacheFile() {
  return loadCacheMetaAndServices().services;
}

function writeCacheFile(services, meta = {}) {
  try {
    const dir = path.dirname(CACHE_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const nowIso = new Date().toISOString();
    const payload = {
      fetchedAt: nowIso,
      lastUpdated: nowIso,
      totalCount: services.length,
      ...meta,
      services,
    };
    const tmpPath = `${CACHE_FILE}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), "utf8");
    fs.renameSync(tmpPath, CACHE_FILE);
    const stat = fs.statSync(CACHE_FILE);
    memCache = {
      mtimeMs: stat.mtimeMs,
      fetchedAt: nowIso,
      services,
    };
  } catch (writeErr) {
    logBotError("smmCache.writeFile", writeErr);
  }
}

function findMetaValue(text, patterns) {
  const source = String(text || "");
  for (const pattern of patterns) {
    const match = source.match(pattern);
    if (match && match[1]) return match[1].trim();
  }
  return null;
}

function inferQuality(text) {
  const source = String(text || "").toLowerCase();
  if (/(real|high quality|hq|premium|guaranteed|non[- ]?drop|30\s*d|60\s*d|365|lifetime|عالية|حقيقي|ثابت)/i.test(source)) {
    return "high";
  }
  if (/(lq|low quality|bot|cheap|cheapest|رخيص|بوت)/i.test(source)) return "low";
  if (/(fast|instant|quick|0\s*-\s*1|سريع|فوري)/i.test(source)) return "fast";
  return "medium";
}

function parseServiceMeta(service) {
  const combined = [service.name, service.desc, service.description, service.category].filter(Boolean).join("\n");
  return {
    startTime: findMetaValue(combined, [/\[\s*Start\s*Time\s*:\s*([^\]]+)\]/i, /start(?:\s*time)?\s*[:\-]\s*([^\n|]+)/i]),
    speed: findMetaValue(combined, [/\[\s*Speed\s*:\s*([^\]]+)\]/i, /speed\s*[:\-]\s*([^\n|]+)/i]),
    dropRate: findMetaValue(combined, [/\[\s*Drop(?:\s*Rate)?\s*:\s*([^\]]+)\]/i, /drop(?:\s*rate)?\s*[:\-]\s*([^\n|]+)/i]),
    refillText: findMetaValue(combined, [/\[\s*Refill\s*:\s*([^\]]+)\]/i, /refill(?:\s*status)?\s*[:\-]\s*([^\n|]+)/i]),
    quality: inferQuality(combined),
  };
}

/**
 * Detect social platform accurately from SMMTigers service name + category
 */
function detectPlatform(name = "", category = "") {
  const text = `${category} ${name}`.toLowerCase();
  if (/telegram|تليجرام|تيليجرام|\btg\b/i.test(text)) return PLATFORM_MAP.telegram;
  if (/instagram|انستقرام|انستغرام|\big\b|igtv|reels(?!.*(facebook|fb|youtube|tiktok))/i.test(text)) return PLATFORM_MAP.instagram;
  if (/tiktok|تيك توك|تيكتوك|\btik\s*tok\b/i.test(text)) return PLATFORM_MAP.tiktok;
  if (/youtube|يوتيوب|\byt\b|yt\s*shorts/i.test(text)) return PLATFORM_MAP.youtube;
  if (/facebook|فيسبوك|فيس\s*بوك|\bfb\b/i.test(text)) return PLATFORM_MAP.facebook;
  if (/whatsapp|واتساب|واتس/i.test(text)) return PLATFORM_MAP.whatsapp;
  if (/twitter|\bx\s*\/\s*twitter\b|\btweet|\bretweet|\bx\s+followers|\bx\s+likes|\bx\s+views|تويتر/i.test(text)) return PLATFORM_MAP.twitter;
  if (/snapchat|سناب\s*شات|سناب/i.test(text)) return PLATFORM_MAP.snapchat;
  if (/threads|ثريدز/i.test(text)) return PLATFORM_MAP.threads;
  if (/discord|ديسكورد/i.test(text)) return PLATFORM_MAP.discord;
  if (/twitch|تويتش/i.test(text)) return PLATFORM_MAP.twitch;
  if (/spotify|سبوتيفاي/i.test(text)) return PLATFORM_MAP.spotify;
  if (/kwai|كواي/i.test(text)) return PLATFORM_MAP.kwai;
  if (/likee|لايكي/i.test(text)) return PLATFORM_MAP.likee;
  if (/\bkick\b|كيك\s*ستريم/i.test(text)) return PLATFORM_MAP.kick;
  if (/pinterest|بنترست/i.test(text)) return PLATFORM_MAP.pinterest;
  if (/linkedin|لينكد/i.test(text)) return PLATFORM_MAP.linkedin;
  if (/reddit|ريديت/i.test(text)) return PLATFORM_MAP.reddit;
  if (/website\s*traffic|web\s*traffic|seo|زيارات\s*مواقع/i.test(text)) return PLATFORM_MAP.traffic;
  return PLATFORM_MAP.other;
}

/**
 * Detect organized tab/category accurately (specific tabs checked before generic!)
 */
function detectCategory(name = "", category = "", platformKey = "") {
  const cat = String(category || "").toLowerCase();
  const nm = String(name || "").toLowerCase();
  const text = `${cat} ${nm}`;

  if (/story\s*views?|stories|ستوري|القصص/i.test(text)) return CATEGORY_DEFS.story_views;
  if (/\blive\b|\bstream\b|بث\s*مباشر|لايف/i.test(text)) return CATEGORY_DEFS.live;
  if (/boost|تطوير\s*قناة|تعزيز\s*قناة/i.test(text)) return CATEGORY_DEFS.boosts;
  if (/bot\s*start|start\s*bot|referral|تشغيل\s*بوت|تشغيل\s*البوت|إحالة/i.test(text)) return CATEGORY_DEFS.bot_start;
  if (platformKey === "telegram" && /\bpremium\b|\bstars\b|بريميوم|نجوم\s*تيليجرام/i.test(text)) return CATEGORY_DEFS.premium;
  if (/poll|vote|تصويت|استطلاع|استفتاء/i.test(text)) return CATEGORY_DEFS.votes;
  if (/reaction|react|تفاعل|رياكشن|emoji|ايموجي/i.test(text)) return CATEGORY_DEFS.reactions;
  if (/comment|reply|تعليق|تعليقات|كومنت/i.test(text)) return CATEGORY_DEFS.comments;
  if (/save|bookmark|حفظ/i.test(text)) return CATEGORY_DEFS.saves;
  if (/share|repost|retweet|forward|مشارك|شير|إعادة\s*نشر/i.test(text)) return CATEGORY_DEFS.shares;

  if (/reels?\s*views?|shorts\s*views?|igtv|video\s*views?|ريلز|شورتس/i.test(text)) {
    return platformKey === "telegram" ? CATEGORY_DEFS.views : CATEGORY_DEFS.reels_views;
  }

  if (/\bmember|subscriber|\bjoin\b|أعضاء|اعضاء|مشترك|channel\s*\/?\s*group|قناة|مجموعة/i.test(text)) {
    return CATEGORY_DEFS.members;
  }
  if (/follower|follow\b|متابع|فولو/i.test(text)) {
    return CATEGORY_DEFS.followers;
  }
  if (/like|heart|إعجاب|اعجاب|لايك/i.test(text)) {
    return CATEGORY_DEFS.likes;
  }
  if (/view|watch|impression|reach|مشاهد|سين|وصول/i.test(text)) {
    return CATEGORY_DEFS.views;
  }

  if (platformKey === "telegram") return CATEGORY_DEFS.members;
  if (["instagram", "tiktok", "twitter", "threads", "snapchat"].includes(platformKey)) {
    return CATEGORY_DEFS.followers;
  }
  if (platformKey === "youtube") return CATEGORY_DEFS.views;
  return CATEGORY_DEFS.general;
}

/**
 * Clean & translate SMMTigers / SMM service titles into crisp Arabic labels
 */
function cleanServiceNameAr(rawName = "", platformLabelAr = "", categoryLabelAr = "") {
  let text = String(rawName || "").trim();
  if (!text) return `${categoryLabelAr || "خدمة"} ${platformLabelAr || "رشق"}`.trim();

  const dictionary = [
    { en: /\btelegram\b/gi, ar: "تيليجرام" },
    { en: /\binstagram\b/gi, ar: "انستقرام" },
    { en: /\btiktok\b/gi, ar: "تيك توك" },
    { en: /\byoutube\b/gi, ar: "يوتيوب" },
    { en: /\bfacebook\b/gi, ar: "فيسبوك" },
    { en: /\btwitter\b/gi, ar: "تويتر" },
    { en: /\bsnapchat\b/gi, ar: "سناب شات" },
    { en: /\bthreads\b/gi, ar: "ثريدز" },
    { en: /\bwhatsapp\b/gi, ar: "واتساب" },
    { en: /\bdiscord\b/gi, ar: "ديسكورد" },
    { en: /\bspotify\b/gi, ar: "سبوتيفاي" },
    { en: /\btwitch\b/gi, ar: "تويتش" },
    { en: /\bchannel\s*boosts?\b/gi, ar: "تعزيز قناة" },
    { en: /\bboosts?\b/gi, ar: "تعزيز" },
    { en: /\bbot\s*start\b/gi, ar: "تشغيل بوت" },
    { en: /\bstory\s*views?\b/gi, ar: "مشاهدات ستوري" },
    { en: /\breels?\s*views?\b/gi, ar: "مشاهدات ريلز" },
    { en: /\bvideo\s*views?\b/gi, ar: "مشاهدات فيديو" },
    { en: /\bpost\s*views?\b/gi, ar: "مشاهدات منشورات" },
    { en: /\blast\s*(\d+)\s*posts?\b/gi, ar: "آخر $1 منشور" },
    { en: /\bfuture\s*posts?\b/gi, ar: "منشورات قادمة" },
    { en: /\bmembers?\b/gi, ar: "أعضاء" },
    { en: /\bsubscribers?\b/gi, ar: "مشتركين" },
    { en: /\bfollowers?\b/gi, ar: "متابعين" },
    { en: /\bviews?\b/gi, ar: "مشاهدات" },
    { en: /\bpositive\s*reactions?\b/gi, ar: "تفاعلات إيجابية" },
    { en: /\bnegative\s*reactions?\b/gi, ar: "تفاعلات سلبية" },
    { en: /\bmix(?:ed)?\s*reactions?\b/gi, ar: "تفاعلات متنوعة" },
    { en: /\breactions?\b/gi, ar: "تفاعلات" },
    { en: /\blikes?\b/gi, ar: "لايكات" },
    { en: /\bcomments?\b/gi, ar: "تعليقات" },
    { en: /\bshares?\b|\breposts?\b/gi, ar: "مشاركات" },
    { en: /\bpoll\s*votes?\b|\bvotes?\b/gi, ar: "تصويتات" },
    { en: /\bsaves?\b/gi, ar: "حفظ" },
    { en: /\blive\s*stream\b|\blive\b/gi, ar: "بث مباشر" },
    { en: /\bnon[- ]?drop\b|\bno[- ]?drop\b|\b0%\s*drop\b/gi, ar: "ثابت" },
    { en: /\breal\b/gi, ar: "حقيقي" },
    { en: /\bactive\b/gi, ar: "نشط" },
    { en: /\bhigh\s*quality\b|\bhq\b/gi, ar: "جودة عالية" },
    { en: /\bpremium\b/gi, ar: "مميز" },
    { en: /\bguaranteed\b/gi, ar: "مضمون" },
    { en: /\bno\s*refill\b/gi, ar: "بدون تعويض" },
    { en: /\brefill\b/gi, ar: "مع تعويض" },
    { en: /\binstant\b/gi, ar: "فوري" },
    { en: /\bfast\b|\bsuper\s*fast\b/gi, ar: "سريع" },
    { en: /\bcheap(?:est)?\b/gi, ar: "اقتصادي" },
    { en: /\bcustom\b/gi, ar: "مخصص" },
    { en: /\brandom\b/gi, ar: "عشوائي" },
    { en: /\bfemale\b/gi, ar: "إناث" },
    { en: /\bmale\b/gi, ar: "ذكور" },
    { en: /\barab(?:ic)?\b/gi, ar: "عربي" },
    { en: /\busa\b|\bunited\s*states\b/gi, ar: "أمريكي" },
    { en: /\bglobal\b|\bworldwide\b|\bmix\b/gi, ar: "عالمي" },
    { en: /\bchannel\b/gi, ar: "قناة" },
    { en: /\bgroup\b/gi, ar: "مجموعة" },
    { en: /\b(\d+)\s*d(?:ays?)?\b/gi, ar: "$1 يوم" },
    { en: /\bauto\b/gi, ar: "تلقائي" },
    { en: /\bbots?\b/gi, ar: "آلي" },
  ];

  for (const item of dictionary) {
    text = text.replace(item.en, item.ar);
  }

  // Keep emojis, Arabic letters, digits, basic symbols like + % ; clean latin noise
  text = text.replace(/[a-zA-Z]+/g, " ");
  text = text.replace(/[\[\]\(\)\{\}\|\\]+/g, " ");
  text = text.replace(/\s+/g, " ").trim();

  if (!text || text.length < 3 || /^[\d\s\-+%]+$/.test(text)) {
    text = `${categoryLabelAr || "خدمة"} ${platformLabelAr || "رشق"}`.trim();
  }

  return text.slice(0, 56);
}

function hydrateServicePricing(entry, appStore = null) {
  if (!entry) return null;
  const pricing = getSmmPricingConfig(appStore);
  const platform = getPlatformDef(entry.platformKey);
  const category = getCategoryDef(entry.categoryKey);

  let sellUsdPer1000 = 0;
  let costUsdPer1000 = 0;

  if (entry.isManual) {
    sellUsdPer1000 = Math.max(0.0001, Number(entry.pricePer1000Usd || 0));
    costUsdPer1000 = Number(entry.costUsdPer1000 || 0);
  } else {
    costUsdPer1000 = Math.max(0, Number(entry.rateUsdPer1000 ?? entry.rate ?? 0));
    sellUsdPer1000 = costUsdPer1000 > 0 ? costUsdPer1000 * pricing.marginMultiplier : 0;
  }

  const pricePer1000Rub = sellUsdPer1000 > 0
    ? Number((sellUsdPer1000 * pricing.rubPerUsd).toFixed(4))
    : null;
  const pricePerUnitRub = pricePer1000Rub !== null
    ? Number((pricePer1000Rub / 1000).toFixed(6))
    : null;

  return {
    ...entry,
    platformKey: platform.key,
    platformIcon: platform.icon,
    platformLabelAr: entry.platformLabelAr || platform.label_ar,
    platformLabelEn: entry.platformLabelEn || platform.label_en,
    categoryKey: category.key,
    categoryIcon: category.icon,
    categoryLabelAr: entry.categoryLabelAr || category.label_ar,
    categoryLabelEn: entry.categoryLabelEn || category.label_en,
    costUsdPer1000: Number(costUsdPer1000.toFixed(4)),
    sellUsdPer1000: Number(sellUsdPer1000.toFixed(4)),
    rubPerUsd: pricing.rubPerUsd,
    marginPercent: pricing.marginPercent,
    pricePer1000Rub,
    pricePer1000RubFormatted: pricePer1000Rub !== null ? pricePer1000Rub.toFixed(2) : "0.00",
    pricePerUnitRub,
    pricePerUnitRubFormatted: pricePerUnitRub !== null ? pricePerUnitRub.toFixed(6) : "0.000000",
  };
}

function buildEntry(apiService, providerInfo = null) {
  const serviceId = String(apiService.service || apiService.id || apiService.sid || "").trim();
  if (!serviceId) return null;

  const rawName = String(apiService.name || "").trim();
  const rawCat = String(apiService.category || "").trim();
  const platform = detectPlatform(rawName, rawCat);
  const category = detectCategory(rawName, rawCat, platform.key);

  const rateUsdPer1000 = Number(apiService.rate ?? 0);
  if (!Number.isFinite(rateUsdPer1000) || rateUsdPer1000 <= 0) return null;

  const meta = parseServiceMeta(apiService);
  const description = String(apiService.desc || apiService.description || "").trim();

  const nameAr = cleanServiceNameAr(rawName, platform.label_ar, category.label_ar);
  const nameEn = rawName || "SMM Service";

  return {
    service: Number(serviceId) || serviceId,
    serviceId,
    name: rawName,
    nameAr,
    nameEn,
    type: apiService.type || "Default",
    rate: String(apiService.rate ?? rateUsdPer1000),
    rateUsdPer1000,
    min: Math.max(1, Number(apiService.min ?? 10)),
    max: Math.max(10, Number(apiService.max ?? 100000)),
    dripfeed: Boolean(apiService.dripfeed),
    refill: Boolean(apiService.refill),
    cancel: Boolean(apiService.cancel),
    category: rawCat,
    categoryKey: category.key,
    categoryLabelAr: category.label_ar,
    categoryLabelEn: category.label_en,
    platformKey: platform.key,
    platformLabelAr: platform.label_ar,
    platformLabelEn: platform.label_en,
    description,
    startTime: meta.startTime || "فوري ⚡",
    speed: meta.speed || "سريع 🚀",
    dropRate: meta.dropRate || "حسب الفئة 🛡️",
    quality: meta.quality || "high",
    refillStatus: apiService.refill === true ? "available" : (meta.refillText || "unavailable"),
    cancelStatus: apiService.cancel === true ? "available" : "unavailable",
    providerId: providerInfo?.id ? String(providerInfo.id) : null,
    providerName: providerInfo?.name || "SMMTigers",
    providerUrl: normalizeSmmApiUrl(providerInfo?.url || ""),
    isManual: false,
    executionMode: "provider",
  };
}

function getCollectedSmmProviders(appStore = null) {
  const providers = [];
  const seenUrls = new Set();

  if (appStore && typeof appStore.getSmmProviders === "function") {
    for (const sp of appStore.getSmmProviders()) {
      if (!sp || sp.enabled === false) continue;
      const cleanUrl = normalizeSmmApiUrl(sp.url || "");
      const cleanKey = String(sp.key || "").trim();
      if (!cleanUrl || !cleanKey) continue;
      seenUrls.add(cleanUrl);
      providers.push({
        id: String(sp.id || `smm_${providers.length + 1}`),
        name: sp.name || (cleanUrl.toLowerCase().includes("smmtigers") ? "SMMTigers" : "SMM Provider"),
        url: cleanUrl,
        key: cleanKey,
        enabled: true,
      });
    }
  }

  const envUrl = normalizeSmmApiUrl(process.env.SMM_API_URL || "");
  const envKey = String(process.env.SMM_API_KEY || "").trim();
  if (envUrl && envKey && !seenUrls.has(envUrl)) {
    seenUrls.add(envUrl);
    providers.push({
      id: "smm_env_default",
      name: String(process.env.SMM_PROVIDER_NAME || (envUrl.toLowerCase().includes("smmtigers") ? "SMMTigers" : "SMM Provider")).trim(),
      url: envUrl,
      key: envKey,
      enabled: true,
    });
  }

  return providers;
}

async function fetchProviderServicesRaw(provider) {
  const url = normalizeSmmApiUrl(provider?.url || "");
  const key = String(provider?.key || "").trim();
  if (!url || !key) {
    return { ok: false, services: [], error: "missing_credentials" };
  }

  let lastErr = "network_error";

  // Standard SMM Panel v2 (e.g. smmtigers.com/api/v2): POST application/x-www-form-urlencoded first
  try {
    const postBody = new URLSearchParams();
    postBody.append("key", key);
    postBody.append("action", "services");
    const postRes = await axios.post(url, postBody.toString(), {
      headers: SMM_REQ_HEADERS,
      timeout: 30000,
      ...smmNetworkOptions,
    });
    if (postRes?.data?.error) {
      lastErr = String(postRes.data.error);
    } else {
      const parsed = normalizeApiResponse(postRes?.data);
      if (parsed.length > 0) {
        return { ok: true, services: parsed };
      }
    }
  } catch (postErr) {
    lastErr = postErr?.response?.data?.error || postErr?.message || lastErr;
  }

  // Fallback GET
  try {
    const getRes = await axios.get(url, {
      params: { key, action: "services" },
      headers: { "User-Agent": SMM_REQ_HEADERS["User-Agent"], Accept: SMM_REQ_HEADERS.Accept },
      timeout: 30000,
      ...smmNetworkOptions,
    });
    if (getRes?.data?.error) {
      lastErr = String(getRes.data.error);
    } else {
      const parsed = normalizeApiResponse(getRes?.data);
      if (parsed.length > 0) {
        return { ok: true, services: parsed };
      }
    }
  } catch (getErr) {
    lastErr = getErr?.response?.data?.error || getErr?.message || lastErr;
    logBotError("smmCache.fetchProviderServicesRaw", getErr, { provider: provider?.name, url });
  }

  return { ok: false, services: [], error: String(lastErr) };
}

/**
 * Fetch and cache ALL services from active SMM providers (SMMTigers etc.)
 * Rebuilds a clean categorized cache when sync succeeds so dead legacy items are replaced.
 */
async function fetchAndCacheSmmServices(force = false, appStore = null) {
  const previousServices = loadCacheFile();
  const providersToFetch = getCollectedSmmProviders(appStore);

  if (!providersToFetch.length) {
    return {
      ok: false,
      reason: "no_providers",
      syncedCount: 0,
      totalCount: previousServices.length,
      platformCounts: {},
      errors: [],
      services: previousServices,
    };
  }

  const mergedMap = new Map();
  const errors = [];
  let anyProviderSucceeded = false;

  for (const provider of providersToFetch) {
    const res = await fetchProviderServicesRaw(provider);
    if (!res.ok || !Array.isArray(res.services) || res.services.length === 0) {
      errors.push({ provider: provider.name, error: res.error || "empty_services" });
      continue;
    }

    anyProviderSucceeded = true;
    for (const apiService of res.services) {
      const entry = buildEntry(apiService, provider);
      if (!entry) continue;
      // If multi-provider collision occurs on identical serviceId, keep first (or namespace only if needed)
      const mapKey = mergedMap.has(entry.serviceId)
        ? `${provider.id}:${entry.serviceId}`
        : entry.serviceId;
      if (mapKey !== entry.serviceId) {
        entry.serviceId = mapKey;
      }
      mergedMap.set(entry.serviceId, entry);
    }
  }

  if (!anyProviderSucceeded) {
    return {
      ok: false,
      reason: "sync_failed",
      syncedCount: 0,
      totalCount: previousServices.length,
      platformCounts: {},
      errors,
      services: previousServices,
    };
  }

  const freshList = Array.from(mergedMap.values());
  const platformCounts = {};
  for (const s of freshList) {
    platformCounts[s.platformKey] = (platformCounts[s.platformKey] || 0) + 1;
  }

  writeCacheFile(freshList, {
    providers: providersToFetch.map((p) => p.name),
    platformCounts,
  });

  return {
    ok: true,
    syncedCount: freshList.length,
    totalCount: freshList.length,
    platformCounts,
    providers: providersToFetch.map((p) => p.name),
    errors,
    services: freshList,
  };
}

function getEffectiveSmmCatalog(appStore = null, { includeDisabled = false } = {}) {
  const hiddenSet = new Set(
    appStore && typeof appStore.getHiddenSmmServiceIds === "function"
      ? appStore.getHiddenSmmServiceIds()
      : []
  );

  // Build map of disabled provider URLs/IDs so disabled providers' cached services hide cleanly
  const disabledProviderIds = new Set();
  const disabledProviderUrls = new Set();
  if (appStore && typeof appStore.getSmmProviders === "function") {
    for (const p of appStore.getSmmProviders()) {
      if (p && p.enabled === false) {
        if (p.id) disabledProviderIds.add(String(p.id));
        if (p.url) disabledProviderUrls.add(normalizeSmmApiUrl(p.url));
      }
    }
  }

  const results = [];
  const seenIds = new Set();

  // 1. Owner manual / curated services FIRST
  const manuals = appStore && typeof appStore.getManualSmmServices === "function"
    ? appStore.getManualSmmServices({ includeDisabled })
    : [];
  for (const m of manuals) {
    if (!m) continue;
    const plat = getPlatformDef(m.platformKey);
    const cat = getCategoryDef(m.categoryKey);
    const hydrated = hydrateServicePricing(
      {
        service: m.serviceId || m.id,
        serviceId: String(m.serviceId || m.id),
        manualId: m.id,
        name: m.nameAr,
        nameAr: m.nameAr,
        nameEn: m.nameEn || m.nameAr,
        platformKey: plat.key,
        platformLabelAr: plat.label_ar,
        platformLabelEn: plat.label_en,
        categoryKey: cat.key,
        categoryLabelAr: cat.label_ar,
        categoryLabelEn: cat.label_en,
        pricePer1000Usd: Number(m.pricePer1000Usd || 0),
        costUsdPer1000: Number(m.costUsdPer1000 || 0),
        min: Number(m.min || 10),
        max: Number(m.max || 100000),
        refill: Boolean(m.refill),
        refillStatus: m.refill ? "available" : "unavailable",
        cancelStatus: "unavailable",
        description: m.description || "",
        startTime: m.executionMode === "provider" ? "تلقائي ⚡" : "تنفيذ يدوي من الإدارة 👤",
        speed: m.executionMode === "provider" ? "سريع 🚀" : "حسب التنفيذ اليدوي",
        dropRate: m.refill ? "مضمون مع تعويض 🛡️" : "قياسي",
        quality: "high",
        isManual: true,
        executionMode: m.executionMode === "provider" && m.providerServiceId ? "provider" : "manual",
        providerId: m.providerId || null,
        providerName: m.providerName || (m.executionMode === "provider" ? "SMMTigers" : "تنفيذ يدوي (المالك)"),
        providerServiceId: m.providerServiceId || null,
        enabled: m.enabled !== false,
      },
      appStore
    );
    if (hydrated && hydrated.pricePer1000Rub > 0) {
      seenIds.add(String(hydrated.serviceId));
      results.push(hydrated);
    }
  }

  // 2. Live synced services from cache
  const cached = loadCacheFile();
  for (const s of cached) {
    if (!s || !s.serviceId) continue;
    if (!includeDisabled) {
      if (hiddenSet.has(String(s.serviceId))) continue;
      if (s.providerId && disabledProviderIds.has(String(s.providerId))) continue;
      if (s.providerUrl && disabledProviderUrls.has(normalizeSmmApiUrl(s.providerUrl))) continue;
    }
    if (seenIds.has(String(s.serviceId))) continue;
    const hydrated = hydrateServicePricing(s, appStore);
    if (hydrated && hydrated.pricePer1000Rub > 0) {
      results.push(hydrated);
    }
  }

  return results;
}

function getCachedSmmServices(appStore = null) {
  return getEffectiveSmmCatalog(appStore, { includeDisabled: false });
}

function getCachedSmmServiceById(serviceId, appStore = null) {
  const id = String(serviceId || "").trim();
  if (!id) return null;
  return getEffectiveSmmCatalog(appStore, { includeDisabled: true }).find(
    (item) => String(item.serviceId) === id || String(item.manualId || "") === id
  ) || null;
}

function getSmmPlatformsCatalog(appStore = null, lang = "ar") {
  const all = getEffectiveSmmCatalog(appStore, { includeDisabled: false });
  const counts = new Map();
  for (const s of all) {
    counts.set(s.platformKey, (counts.get(s.platformKey) || 0) + 1);
  }
  return PLATFORM_DEFS
    .filter((p) => (counts.get(p.key) || 0) > 0)
    .map((p) => ({
      key: p.key,
      icon: p.icon,
      label_ar: p.label_ar,
      label_en: p.label_en,
      name: lang === "ar" ? p.label_ar : p.label_en,
      count: counts.get(p.key) || 0,
    }));
}

function getSmmCategoriesForPlatform(appStore = null, platformKey = "telegram", lang = "ar") {
  const pKey = String(platformKey || "").toLowerCase();
  const list = getEffectiveSmmCatalog(appStore, { includeDisabled: false }).filter(
    (s) => s.platformKey === pKey
  );
  const counts = new Map();
  for (const s of list) {
    counts.set(s.categoryKey, (counts.get(s.categoryKey) || 0) + 1);
  }
  return CATEGORY_ORDER
    .filter((cKey) => (counts.get(cKey) || 0) > 0)
    .map((cKey) => {
      const def = getCategoryDef(cKey);
      return {
        key: def.key,
        icon: def.icon,
        label_ar: def.label_ar,
        label_en: def.label_en,
        name: lang === "ar" ? def.label_ar : def.label_en,
        count: counts.get(cKey) || 0,
      };
    });
}

function getCachedSmmServicesByCategory(platformKey, categoryKey, appStore = null) {
  const pKey = String(platformKey || "").toLowerCase();
  const cKey = String(categoryKey || "").toLowerCase();
  const list = getEffectiveSmmCatalog(appStore, { includeDisabled: false }).filter(
    (s) => s.platformKey === pKey && s.categoryKey === cKey
  );
  return list.sort((a, b) => {
    if (Boolean(a.isManual) !== Boolean(b.isManual)) return a.isManual ? -1 : 1;
    const priceDiff = Number(a.pricePer1000Rub || 0) - Number(b.pricePer1000Rub || 0);
    if (Math.abs(priceDiff) > 0.0001) return priceDiff;
    return Number(a.serviceId || 0) - Number(b.serviceId || 0);
  });
}

function searchSmmServices(query, appStore = null, limit = 24) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return [];
  const tokens = q.split(/\s+/).filter(Boolean);
  const catalog = getEffectiveSmmCatalog(appStore, { includeDisabled: false });
  const matches = catalog.filter((s) => {
    const hay = [
      s.serviceId,
      s.nameAr,
      s.nameEn,
      s.name,
      s.platformLabelAr,
      s.platformLabelEn,
      s.categoryLabelAr,
      s.categoryLabelEn,
      s.category,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return tokens.every((tk) => hay.includes(tk));
  });
  return matches.slice(0, limit);
}

async function fetchSingleProviderServiceById(provider, serviceId) {
  const targetId = String(serviceId || "").trim();
  if (!targetId || !provider) return null;
  const res = await fetchProviderServicesRaw(provider);
  if (!res.ok) return null;
  const found = res.services.find(
    (s) => String(s.service || s.id || s.sid || "").trim() === targetId
  );
  return found ? buildEntry(found, provider) : null;
}

function getCacheStats() {
  const meta = loadCacheMetaAndServices();
  return {
    totalCached: meta.services.length,
    fetchedAt: meta.fetchedAt,
  };
}

function resolveCandidateProvidersForOrder(serviceMeta, appStore = null) {
  const candidates = [];
  const seen = new Set();

  const pushUnique = (p) => {
    if (!p || !p.url || !p.key) return;
    const norm = normalizeSmmApiUrl(p.url);
    if (!norm || seen.has(`${norm}|${p.key}`)) return;
    seen.add(`${norm}|${p.key}`);
    candidates.push({ ...p, url: norm });
  };

  if (serviceMeta?.providerId && appStore && typeof appStore.getSmmProviderById === "function") {
    const byId = appStore.getSmmProviderById(serviceMeta.providerId);
    if (byId && byId.enabled !== false) pushUnique(byId);
  }
  if (serviceMeta?.providerUrl) {
    const all = getCollectedSmmProviders(appStore);
    const normTarget = normalizeSmmApiUrl(serviceMeta.providerUrl);
    const matched = all.find((p) => p.url === normTarget);
    if (matched) pushUnique(matched);
  }
  for (const p of getCollectedSmmProviders(appStore)) {
    pushUnique(p);
  }
  return candidates;
}

/**
 * Execute SMM Order via Provider API (SMMTigers / SMM v2)
 * Notice: respects manual services & manual-linked providerServiceId!
 */
async function createSmmOrder({ serviceId, link, quantity, appStore = null }) {
  const serviceMeta = getCachedSmmServiceById(serviceId, appStore);
  const remoteServiceId = String(serviceMeta?.providerServiceId || serviceMeta?.serviceId || serviceId).trim();

  if (serviceMeta?.isManual && serviceMeta.executionMode === "manual") {
    const manualOrderId = `MAN-${Date.now().toString().slice(-6)}`;
    return {
      success: true,
      manual: true,
      orderId: manualOrderId,
      providerId: "manual",
      providerName: serviceMeta.providerName || "تنفيذ يدوي (المالك)",
      raw: { manual: true },
    };
  }

  const candidateProviders = resolveCandidateProvidersForOrder(serviceMeta, appStore);
  if (!candidateProviders.length) {
    return { success: false, error: "missing_env" };
  }

  let lastError = "network_error";
  let lastRaw = null;

  for (const provider of candidateProviders) {
    const payload = {
      key: provider.key,
      action: "add",
      service: remoteServiceId,
      link: String(link || "").trim(),
      quantity: Number(quantity),
    };

    try {
      const postBody = new URLSearchParams();
      Object.entries(payload).forEach(([k, v]) => postBody.append(k, String(v)));
      const postResponse = await axios.post(provider.url, postBody.toString(), {
        headers: SMM_REQ_HEADERS,
        timeout: 25000,
        ...smmNetworkOptions,
      });
      const data = postResponse?.data;
      if (data && (data.order || data.id)) {
        return {
          success: true,
          manual: false,
          orderId: String(data.order || data.id),
          providerId: provider.id,
          providerName: provider.name,
          raw: data,
        };
      }
      if (data && data.error) {
        lastError = String(data.error);
        lastRaw = data;
        continue;
      }
    } catch (error) {
      logBotError("createSmmOrder.post", error, { serviceId: remoteServiceId, quantity, targetUrl: provider.url });
      if (error.response?.data?.error) {
        lastError = String(error.response.data.error);
      } else if (error.message) {
        lastError = error.message;
      }
    }

    // Fallback GET
    try {
      const getResponse = await axios.get(provider.url, {
        params: payload,
        headers: { "User-Agent": SMM_REQ_HEADERS["User-Agent"], Accept: SMM_REQ_HEADERS.Accept },
        timeout: 25000,
        ...smmNetworkOptions,
      });
      const data = getResponse?.data;
      if (data && (data.order || data.id)) {
        return {
          success: true,
          manual: false,
          orderId: String(data.order || data.id),
          providerId: provider.id,
          providerName: provider.name,
          raw: data,
        };
      }
      if (data && data.error) {
        lastError = String(data.error);
        lastRaw = data;
      }
    } catch (error) {
      logBotError("createSmmOrder.get", error, { serviceId: remoteServiceId, quantity, targetUrl: provider.url });
      if (error.response?.data?.error) {
        lastError = String(error.response.data.error);
      }
    }
  }

  return { success: false, error: lastError, raw: lastRaw };
}

async function checkSmmOrderStatus(orderId, { providerId = null, appStore = null } = {}) {
  const oid = String(orderId || "").trim();
  if (!oid || oid.startsWith("MAN-")) {
    return { ok: false, error: "manual_order" };
  }
  const providers = getCollectedSmmProviders(appStore);
  if (providerId) {
    providers.sort((a, b) => (a.id === providerId ? -1 : b.id === providerId ? 1 : 0));
  }
  if (!providers.length) return { ok: false, error: "missing_env" };

  let lastError = "network_error";
  for (const provider of providers) {
    try {
      const postBody = new URLSearchParams();
      postBody.append("key", provider.key);
      postBody.append("action", "status");
      postBody.append("order", oid);
      const res = await axios.post(provider.url, postBody.toString(), {
        headers: SMM_REQ_HEADERS,
        timeout: 15000,
        ...smmNetworkOptions,
      });
      const data = res?.data;
      if (data && data.status) {
        return {
          ok: true,
          status: String(data.status),
          charge: data.charge !== undefined ? String(data.charge) : null,
          startCount: data.start_count !== undefined ? String(data.start_count) : null,
          remains: data.remains !== undefined ? String(data.remains) : null,
          currency: data.currency || "USD",
          providerName: provider.name,
        };
      }
      if (data?.error) lastError = String(data.error);
    } catch (err) {
      lastError = err?.response?.data?.error || err?.message || lastError;
    }
  }
  return { ok: false, error: lastError };
}

async function requestSmmOrderRefill(orderId, { providerId = null, appStore = null } = {}) {
  const oid = String(orderId || "").trim();
  if (!oid || oid.startsWith("MAN-")) {
    return { ok: false, error: "manual_order" };
  }
  const providers = getCollectedSmmProviders(appStore);
  if (providerId) {
    providers.sort((a, b) => (a.id === providerId ? -1 : b.id === providerId ? 1 : 0));
  }
  if (!providers.length) return { ok: false, error: "missing_env" };

  let lastError = "network_error";
  for (const provider of providers) {
    try {
      const postBody = new URLSearchParams();
      postBody.append("key", provider.key);
      postBody.append("action", "refill");
      postBody.append("order", oid);
      const res = await axios.post(provider.url, postBody.toString(), {
        headers: SMM_REQ_HEADERS,
        timeout: 15000,
        ...smmNetworkOptions,
      });
      const data = res?.data;
      if (data && (data.refill || data.status === "ok" || data.ok)) {
        return { ok: true, refillId: String(data.refill || "requested"), providerName: provider.name };
      }
      if (data?.error) lastError = String(data.error);
    } catch (err) {
      lastError = err?.response?.data?.error || err?.message || lastError;
    }
  }
  return { ok: false, error: lastError };
}

module.exports = {
  CACHE_FILE,
  PLATFORM_DEFS,
  CATEGORY_DEFS,
  CATEGORY_ORDER,
  normalizeSmmApiUrl,
  getPlatformDef,
  getCategoryDef,
  getSmmPricingConfig,
  detectPlatform,
  detectCategory,
  cleanServiceNameAr,
  fetchAndCacheSmmServices,
  fetchSingleProviderServiceById,
  getEffectiveSmmCatalog,
  getCachedSmmServices,
  getCachedSmmServiceById,
  getSmmPlatformsCatalog,
  getSmmCategoriesForPlatform,
  getCachedSmmServicesByCategory,
  searchSmmServices,
  getCacheStats,
  getCollectedSmmProviders,
  createSmmOrder,
  checkSmmOrderStatus,
  requestSmmOrderRefill,
};
