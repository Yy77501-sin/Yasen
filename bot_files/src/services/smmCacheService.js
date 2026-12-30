const axios = require("axios");
const fs = require("fs");
const path = require("path");
const { DATA_DIR } = require("../config");
const { logBotError } = require("./errorLogger");
const { getAxiosNetworkOptions } = require("../utils/network");
const { formatUsdPrice } = require("../utils/formatters");

const CACHE_FILE = path.join(DATA_DIR, "smm_cache.json");
const LEGACY_CACHE_FILE = path.join(__dirname, "..", "..", "smm_cache.json");

const smmProxyUrl = String(process.env.SMM_PROXY_URL || process.env.HTTPS_PROXY || process.env.HTTP_PROXY || "").trim();
const smmNetworkOptions = getAxiosNetworkOptions(smmProxyUrl);

const SMM_REQ_HEADERS = {
  "Content-Type": "application/x-www-form-urlencoded",
  "User-Agent": "TopSIM-Bot/2.0",
  Accept: "application/json, text/plain, */*",
};

const SMM_SERVERS = [
  { key: "s1", icon: "1️⃣", label_ar: "سيرفر 1", label_en: "Server 1" },
  { key: "s2", icon: "2️⃣", label_en: "Server 2", label_ar: "سيرفر 2" },
];

const SMM_SERVER_MAP = Object.fromEntries(SMM_SERVERS.map((s) => [s.key, s]));

const ESTIMATED_TIME_FALLBACK_AR = "غير محدد حالياً";
const ESTIMATED_TIME_FALLBACK_EN = "Not specified currently";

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

function normalizeSmmServerKey(rawServerKey) {
  const k = String(rawServerKey || "").trim().toLowerCase();
  if (k === "s1" || k === "server1" || k === "1") return "s1";
  if (k === "s2" || k === "server2" || k === "2") return "s2";
  return "";
}

function resolveSmmServerKey(entryOrProvider = null) {
  if (!entryOrProvider) return "s2";
  const explicit = normalizeSmmServerKey(entryOrProvider.serverKey);
  if (explicit) return explicit;

  const haystack = [
    entryOrProvider.providerId,
    entryOrProvider.id,
    entryOrProvider.providerName,
    entryOrProvider.name,
    entryOrProvider.providerUrl,
    entryOrProvider.url,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  if (/(storm|vwlbot|ستورم|storm_smm|s1\b)/i.test(haystack)) {
    return "s1";
  }
  if (/(tiger|smmtigers|تيجر|تايجر|default_smm|smm_env_default|s2\b)/i.test(haystack)) {
    return "s2";
  }
  return "s2";
}

function getSmmServerLabel(serverKey, lang = "ar") {
  const norm = normalizeSmmServerKey(serverKey) || resolveSmmServerKey({ serverKey });
  const def = SMM_SERVER_MAP[norm] || SMM_SERVERS[1];
  return lang === "en" ? def.label_en : def.label_ar;
}

/**
 * Strictly remove any real provider names, URLs, domains, or bot usernames from customer-facing text.
 */
function sanitizePublicSmmText(rawText, fallback = "") {
  let text = String(rawText || "").trim();
  if (!text) return fallback;

  text = text
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/www\.\S+/gi, "")
    .replace(/@[a-z0-9_]{3,}/gi, "")
    .replace(/\b[a-z0-9-]+\.(com|net|org|io|ru|me|shop|store|pro|info|cc|xyz|co|app|site|online|panel|biz)\b/gi, "")
    .replace(/(smm\s*tigers?|tigers?|\bstorm\s*bot\b|\bstorm\b|vwlbot|بوت\s*ستورم|موقع\s*تيجر|ستورم|تيجر|تايجر)/gi, "")
    .replace(/[\[\(]\s*[\]\)]/g, "")
    .replace(/(\|\s*){2,}/g, "| ")
    .replace(/(-\s*){2,}/g, "- ")
    .replace(/^[\s|:\-•\/\\]+|[\s|:\-•\/\\]+$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();

  return text || fallback;
}

function formatArabicDurationUnit(value, singular, dual, plural, genitiveSingular) {
  const n = Math.floor(Number(value) || 0);
  if (n <= 0) return "";
  if (n === 1) return singular;
  if (n === 2) return dual;
  if (n >= 3 && n <= 10) return `${n} ${plural}`;
  return `${n} ${genitiveSingular}`;
}

function isPlaceholderEstimatedTime(raw) {
  const low = String(raw || "").trim().toLowerCase();
  if (!low) return true;
  if (
    /^(n\/?a|none|null|undefined|-+|—+|\?|unknown|not\s*enough\s*data|no\s*data|غير\s*معروف|غير\s*متاح|غير\s*محدد|غير\s*محدد\s*حالياً|حسب\s*ضغط\s*السيرفر|depends\s*on\s*server\s*load)$/i.test(low) ||
    /not\s*enough\s*data/i.test(low) ||
    /حسب\s*ضغط\s*السيرفر/i.test(low) ||
    /depends\s*on\s*server\s*load/i.test(low)
  ) {
    return true;
  }
  return false;
}

function formatEstimatedTime(rawValue, lang = "ar") {
  const fallback = lang === "en" ? ESTIMATED_TIME_FALLBACK_EN : ESTIMATED_TIME_FALLBACK_AR;
  if (rawValue === null || rawValue === undefined) return fallback;
  let text = sanitizePublicSmmText(String(rawValue).trim(), "");
  if (!text || isPlaceholderEstimatedTime(text)) return fallback;

  // Handle pure numeric minutes if a provider returns e.g. "40" or 40
  if (/^\d{1,5}$/.test(text)) {
    const mins = Number(text);
    if (!Number.isFinite(mins) || mins <= 0) return fallback;
    if (lang === "en") return mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m`.replace(" 0m", "") : `${mins} minutes`;
    const d = Math.floor(mins / 1440);
    const h = Math.floor((mins % 1440) / 60);
    const m = mins % 60;
    const parts = [];
    if (d > 0) parts.push(formatArabicDurationUnit(d, "يوم", "يومان", "أيام", "يوم"));
    if (h > 0) parts.push(formatArabicDurationUnit(h, "ساعة", "ساعتان", "ساعات", "ساعة"));
    if (m > 0) parts.push(formatArabicDurationUnit(m, "دقيقة", "دقيقتان", "دقائق", "دقيقة"));
    return parts.length ? parts.join(" و") : fallback;
  }

  // Strip common prefixes
  text = text
    .replace(/\baverage\s*time\s*[:\-]?\s*/gi, "")
    .replace(/\bavg\.?\s*time\s*[:\-]?\s*/gi, "")
    .replace(/\bestimated\s*time\s*[:\-]?\s*/gi, "")
    .replace(/\bapprox(?:imately)?\.?\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!text || isPlaceholderEstimatedTime(text)) return fallback;

  if (lang === "en") {
    return text.slice(0, 64);
  }

  if (/\binstant(?:ly)?\b|فوري|لحظي/i.test(text) && !/\d+/.test(text)) {
    return "فوري";
  }

  // Parse structured compound durations like "1 hour 20 minutes", "0 hours 40 minutes", "2h 15m", "1d 4h"
  const daysMatch = text.match(/(\d+)\s*(?:days?|d\b|يوم|أيام|ايام)/i);
  const hoursMatch = text.match(/(\d+)\s*(?:hours?|hrs?|h\b|ساعات|ساعة|ساعه)/i);
  const minsMatch = text.match(/(\d+)\s*(?:minutes?|mins?|m\b|دقائق|دقيقة|دقيقه)/i);
  const secsMatch = text.match(/(\d+)\s*(?:seconds?|secs?|s\b|ثواني|ثانية|ثانيه)/i);
  const isRange = /(\d+)\s*[-–~]\s*(\d+)\s*(days?|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s|يوم|ساعة|دقيقة|ثانية)/i.test(text);

  if (!isRange && (daysMatch || hoursMatch || minsMatch || secsMatch)) {
    const d = daysMatch ? Number(daysMatch[1]) : 0;
    const h = hoursMatch ? Number(hoursMatch[1]) : 0;
    const m = minsMatch ? Number(minsMatch[1]) : 0;
    const s = secsMatch ? Number(secsMatch[1]) : 0;
    const parts = [];
    if (d > 0) parts.push(formatArabicDurationUnit(d, "يوم", "يومان", "أيام", "يوم"));
    if (h > 0) parts.push(formatArabicDurationUnit(h, "ساعة", "ساعتان", "ساعات", "ساعة"));
    if (m > 0) parts.push(formatArabicDurationUnit(m, "دقيقة", "دقيقتان", "دقائق", "دقيقة"));
    if (s > 0 && parts.length === 0) parts.push(formatArabicDurationUnit(s, "ثانية", "ثانيتان", "ثوانٍ", "ثانية"));
    if (parts.length > 0) {
      return parts.join(" و");
    }
    return fallback;
  }

  // Handle clock format HH:MM(:SS)
  const clockMatch = text.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (clockMatch) {
    const h = Number(clockMatch[1]);
    const m = Number(clockMatch[2]);
    const parts = [];
    if (h > 0) parts.push(formatArabicDurationUnit(h, "ساعة", "ساعتان", "ساعات", "ساعة"));
    if (m > 0) parts.push(formatArabicDurationUnit(m, "دقيقة", "دقيقتان", "دقائق", "دقيقة"));
    return parts.length ? parts.join(" و") : fallback;
  }

  // Translate ranges and residual English terms cleanly
  text = text
    .replace(/\binstant(?:ly)?\b/gi, "فوري")
    .replace(/\bless\s*than\b/gi, "أقل من")
    .replace(/\bup\s*to\b/gi, "حتى")
    .replace(/\band\b/gi, "و")
    .replace(/\b(\d+)\s*(?:days?|d)\b/gi, (_, n) => formatArabicDurationUnit(n, "يوم", "يومان", "أيام", "يوم"))
    .replace(/\b(\d+)\s*(?:hours?|hrs?|h)\b/gi, (_, n) => formatArabicDurationUnit(n, "ساعة", "ساعتان", "ساعات", "ساعة"))
    .replace(/\b(\d+)\s*(?:minutes?|mins?|m)\b/gi, (_, n) => formatArabicDurationUnit(n, "دقيقة", "دقيقتان", "دقائق", "دقيقة"))
    .replace(/\b(\d+)\s*(?:seconds?|secs?|s)\b/gi, (_, n) => formatArabicDurationUnit(n, "ثانية", "ثانيتان", "ثوانٍ", "ثانية"))
    .replace(/\bdays?\b/gi, "أيام")
    .replace(/\bhours?|hrs?\b/gi, "ساعة")
    .replace(/\bminutes?|mins?\b/gi, "دقيقة")
    .replace(/\bseconds?|secs?\b/gi, "ثانية")
    .replace(/\s+/g, " ")
    .trim();

  if (!text || isPlaceholderEstimatedTime(text)) return fallback;
  // Require at least a digit or known Arabic instant keyword so garbage text never displays
  if (!/(\d|فوري|لحظي|أقل من|حتى)/.test(text)) return fallback;
  return text.slice(0, 64);
}

function resolveServiceEstimatedTime(service, lang = "ar") {
  const fallback = lang === "en" ? ESTIMATED_TIME_FALLBACK_EN : ESTIMATED_TIME_FALLBACK_AR;
  if (!service) return { text: fallback, fromProvider: false, raw: "" };

  const candidates = [service.averageTime, service.avg_time, service.estimatedTime];
  for (const cand of candidates) {
    if (!cand || isPlaceholderEstimatedTime(cand)) continue;
    const formatted = formatEstimatedTime(cand, lang);
    if (formatted && formatted !== fallback) {
      return { text: formatted, fromProvider: true, raw: String(cand).trim() };
    }
  }
  return { text: fallback, fromProvider: false, raw: "" };
}

function extractEstimatedTime(apiService = {}) {
  const directCandidates = [
    apiService.average_time,
    apiService.avg_time,
    apiService.averageTime,
    apiService.avgTime,
    apiService.delivery_time,
    apiService.completion_time,
    apiService.eta,
    apiService.time,
  ];
  for (const val of directCandidates) {
    if (val === null || val === undefined) continue;
    const str = sanitizePublicSmmText(String(val).trim(), "");
    if (!str) continue;
    if (/^(n\/?a|none|null|undefined|-+|—+|\?|unknown|not\s*enough\s*data|no\s*data)$/i.test(str)) continue;
    if (/not\s*enough\s*data/i.test(str)) continue;
    return str;
  }

  const combined = [apiService.desc, apiService.description, apiService.name].filter(Boolean).join("\n");
  const fromText = findMetaValue(combined, [
    /average\s*time\s*[:\-]\s*([^\n|•]+)/i,
    /avg\.?\s*time\s*[:\-]\s*([^\n|•]+)/i,
    /estimated\s*time\s*[:\-]\s*([^\n|•]+)/i,
    /completion\s*time\s*[:\-]\s*([^\n|•]+)/i,
    /delivery\s*time\s*[:\-]\s*([^\n|•]+)/i,
    /الوقت\s*المقدر(?:\s*لإتمام\s*الخدمة|\s*للتنفيذ)?\s*[:\-]\s*([^\n|•]+)/i,
    /المدة\s*المقدرة\s*[:\-]\s*([^\n|•]+)/i,
  ]);
  if (fromText) {
    const cleaned = sanitizePublicSmmText(fromText, "");
    if (cleaned && !/not\s*enough\s*data|n\/?a|none|unknown/i.test(cleaned)) {
      return cleaned;
    }
  }

  return "";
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

  text = sanitizePublicSmmText(text, "");

  // Keep emojis, Arabic letters, digits, basic symbols like + % ; clean latin noise
  text = text.replace(/[a-zA-Z]+/g, " ");
  text = text.replace(/[\[\]\(\)\{\}\|\\]+/g, " ");
  text = text.replace(/\s+/g, " ").trim();

  if (!text || text.length < 3 || /^[\d\s\-+%]+$/.test(text)) {
    text = `${categoryLabelAr || "خدمة"} ${platformLabelAr || "رشق"}`.trim();
  }

  return sanitizePublicSmmText(text, `${categoryLabelAr || "خدمة"} ${platformLabelAr || "رشق"}`.trim()).slice(0, 56);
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

  const serverKey = resolveSmmServerKey(entry);
  const serverLabelAr = getSmmServerLabel(serverKey, "ar");
  const serverLabelEn = getSmmServerLabel(serverKey, "en");
  const publicNameAr = sanitizePublicSmmText(entry.nameAr || entry.name, `${category.label_ar} ${platform.label_ar}`.trim());
  const publicNameEn = sanitizePublicSmmText(entry.nameEn || entry.name, `${category.label_en} ${platform.label_en}`.trim());
  const publicDescription = sanitizePublicSmmText(entry.description || "", "");
  const rawEstCandidates = [entry.averageTime, entry.avg_time, entry.estimatedTime];
  let resolvedRawEst = "";
  for (const cand of rawEstCandidates) {
    if (cand && !isPlaceholderEstimatedTime(cand)) {
      resolvedRawEst = String(cand).trim();
      break;
    }
  }
  const estimatedTimeAr = formatEstimatedTime(resolvedRawEst, "ar");
  const estimatedTimeEn = formatEstimatedTime(resolvedRawEst, "en");
  const hasRealEstimatedTime = Boolean(resolvedRawEst && estimatedTimeAr !== ESTIMATED_TIME_FALLBACK_AR);

  return {
    ...entry,
    serverKey,
    serverLabelAr,
    serverLabelEn,
    nameAr: publicNameAr,
    nameEn: publicNameEn,
    publicNameAr,
    publicNameEn,
    publicDescription,
    averageTime: resolvedRawEst,
    estimatedTime: estimatedTimeAr,
    estimatedTimeAr,
    estimatedTimeEn,
    hasRealEstimatedTime,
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
    sellUsdFormatted: formatUsdPrice(sellUsdPer1000),
    unitUsdFormatted: formatUsdPrice(sellUsdPer1000 / 1000),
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
  const description = sanitizePublicSmmText(String(apiService.desc || apiService.description || "").trim(), "");
  const serverKey = resolveSmmServerKey(providerInfo);
  const rawEstimatedTime = extractEstimatedTime(apiService);

  const nameAr = cleanServiceNameAr(rawName, platform.label_ar, category.label_ar);
  const nameEn = sanitizePublicSmmText(rawName, `${platform.label_en} ${category.label_en}`.trim());

  return {
    service: Number(serviceId) || serviceId,
    serviceId,
    name: nameEn,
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
    averageTime: rawEstimatedTime,
    estimatedTime: formatEstimatedTime(rawEstimatedTime, "ar"),
    startTime: meta.startTime ? sanitizePublicSmmText(meta.startTime, ESTIMATED_TIME_FALLBACK_AR) : ESTIMATED_TIME_FALLBACK_AR,
    speed: meta.speed ? sanitizePublicSmmText(meta.speed, "سريع 🚀") : "سريع 🚀",
    dropRate: meta.dropRate ? sanitizePublicSmmText(meta.dropRate, "حسب الفئة 🛡️") : "حسب الفئة 🛡️",
    quality: meta.quality || "high",
    refillStatus: apiService.refill === true ? "available" : (meta.refillText || "unavailable"),
    cancelStatus: apiService.cancel === true ? "available" : "unavailable",
    serverKey,
    providerId: providerInfo?.id ? String(providerInfo.id) : null,
    providerName: providerInfo?.name || (serverKey === "s1" ? "STORM Bot" : "SMMTigers"),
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
      const id = String(sp.id || `smm_${providers.length + 1}`);
      const name = sp.name || (cleanUrl.toLowerCase().includes("smmtigers") ? "SMMTigers" : "SMM Provider");
      providers.push({
        id,
        name,
        url: cleanUrl,
        key: cleanKey,
        serverKey: resolveSmmServerKey({ id, name, url: cleanUrl, serverKey: sp.serverKey }),
        enabled: true,
      });
    }
  }

  // Server 1 env fallback (Storm Bot)
  const stormUrl = normalizeSmmApiUrl(process.env.STORM_SMM_API_URL || process.env.STORM_API_URL || "");
  const stormKey = String(process.env.STORM_API_KEY || "").trim();
  if (stormUrl && stormKey && !seenUrls.has(stormUrl)) {
    seenUrls.add(stormUrl);
    providers.push({
      id: "storm_smm",
      name: String(process.env.STORM_NAME || "STORM Bot").trim(),
      url: stormUrl,
      key: stormKey,
      serverKey: "s1",
      enabled: true,
    });
  }

  // Server 2 env fallback (SMMTigers)
  const envUrl = normalizeSmmApiUrl(process.env.SMM_API_URL || "");
  const envKey = String(process.env.SMM_API_KEY || "").trim();
  if (envUrl && envKey && !seenUrls.has(envUrl)) {
    seenUrls.add(envUrl);
    providers.push({
      id: "default_smm",
      name: String(process.env.SMM_PROVIDER_NAME || (envUrl.toLowerCase().includes("smmtigers") ? "SMMTigers" : "SMM Provider")).trim(),
      url: envUrl,
      key: envKey,
      serverKey: "s2",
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
        description: sanitizePublicSmmText(m.description || "", ""),
        averageTime: m.estimatedTime || "",
        estimatedTime: formatEstimatedTime(m.estimatedTime || "", "ar"),
        startTime: m.executionMode === "provider" ? ESTIMATED_TIME_FALLBACK_AR : "تنفيذ يدوي من الإدارة 👤",
        speed: m.executionMode === "provider" ? "سريع 🚀" : "حسب التنفيذ اليدوي",
        dropRate: m.refill ? "مضمون مع تعويض 🛡️" : "قياسي",
        quality: "high",
        isManual: true,
        executionMode: m.executionMode === "provider" && m.providerServiceId ? "provider" : "manual",
        serverKey: resolveSmmServerKey(m),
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

function getSmmServersCatalog(appStore = null, lang = "ar") {
  const all = getEffectiveSmmCatalog(appStore, { includeDisabled: false });
  const counts = { s1: 0, s2: 0 };
  for (const s of all) {
    const sk = resolveSmmServerKey(s);
    counts[sk] = (counts[sk] || 0) + 1;
  }
  return SMM_SERVERS.map((srv) => ({
    key: srv.key,
    icon: srv.icon,
    label_ar: srv.label_ar,
    label_en: srv.label_en,
    name: lang === "en" ? srv.label_en : srv.label_ar,
    count: counts[srv.key] || 0,
  }));
}

function getSmmPlatformsCatalog(appStore = null, lang = "ar", serverKey = null) {
  const targetSrv = normalizeSmmServerKey(serverKey);
  const all = getEffectiveSmmCatalog(appStore, { includeDisabled: false }).filter(
    (s) => !targetSrv || s.serverKey === targetSrv
  );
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

function getSmmCategoriesForPlatform(appStore = null, platformKey = "telegram", lang = "ar", serverKey = null) {
  const pKey = String(platformKey || "").toLowerCase();
  const targetSrv = normalizeSmmServerKey(serverKey);
  const list = getEffectiveSmmCatalog(appStore, { includeDisabled: false }).filter(
    (s) => s.platformKey === pKey && (!targetSrv || s.serverKey === targetSrv)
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

function getCachedSmmServicesByCategory(platformKey, categoryKey, appStore = null, serverKey = null) {
  const pKey = String(platformKey || "").toLowerCase();
  const cKey = String(categoryKey || "").toLowerCase();
  const targetSrv = normalizeSmmServerKey(serverKey);
  const list = getEffectiveSmmCatalog(appStore, { includeDisabled: false }).filter(
    (s) => s.platformKey === pKey && s.categoryKey === cKey && (!targetSrv || s.serverKey === targetSrv)
  );
  return list.sort((a, b) => {
    if (Boolean(a.isManual) !== Boolean(b.isManual)) return a.isManual ? -1 : 1;
    const priceDiff = Number(a.pricePer1000Rub || 0) - Number(b.pricePer1000Rub || 0);
    if (Math.abs(priceDiff) > 0.0001) return priceDiff;
    return Number(a.serviceId || 0) - Number(b.serviceId || 0);
  });
}

function searchSmmServices(query, appStore = null, limit = 24, serverKey = null) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return [];
  const targetSrv = normalizeSmmServerKey(serverKey);
  const tokens = q.split(/\s+/).filter(Boolean);
  const catalog = getEffectiveSmmCatalog(appStore, { includeDisabled: false }).filter(
    (s) => !targetSrv || s.serverKey === targetSrv
  );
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

const liveEtaCache = new Map();
const LIVE_ETA_CACHE_TTL_MS = 10 * 60 * 1000;

async function fetchLiveEstimatedTimeForService(service, appStore = null, lang = "ar") {
  const cachedRes = resolveServiceEstimatedTime(service, lang);
  if (cachedRes.fromProvider) return cachedRes;

  if (!service || (service.isManual && service.executionMode !== "provider")) {
    return cachedRes;
  }

  const targetServiceId = String(service.providerServiceId || service.serviceId || "").trim();
  if (!targetServiceId) return cachedRes;

  const cacheKey = `${service.serverKey || "s2"}:${targetServiceId}:${lang}`;
  const memo = liveEtaCache.get(cacheKey);
  if (memo && Date.now() - memo.at < LIVE_ETA_CACHE_TTL_MS) {
    return memo.value;
  }

  const providers = resolveCandidateProvidersForOrder(service, appStore, service.serverKey);
  if (!providers.length) return cachedRes;

  try {
    const fresh = await fetchSingleProviderServiceById(providers[0], targetServiceId);
    const resolved = fresh ? resolveServiceEstimatedTime(fresh, lang) : cachedRes;
    liveEtaCache.set(cacheKey, { at: Date.now(), value: resolved });
    return resolved;
  } catch (_) {
    return cachedRes;
  }
}

function getCacheStats() {
  const meta = loadCacheMetaAndServices();
  return {
    totalCached: meta.services.length,
    fetchedAt: meta.fetchedAt,
  };
}

function resolveCandidateProvidersForOrder(serviceMeta, appStore = null, preferredServerKey = null) {
  const candidates = [];
  const seen = new Set();
  const targetSrv = normalizeSmmServerKey(preferredServerKey || serviceMeta?.serverKey);

  const pushUnique = (p) => {
    if (!p || !p.url || !p.key) return;
    const norm = normalizeSmmApiUrl(p.url);
    if (!norm || seen.has(`${norm}|${p.key}`)) return;
    seen.add(`${norm}|${p.key}`);
    candidates.push({ ...p, url: norm, serverKey: resolveSmmServerKey(p) });
  };

  if (serviceMeta?.providerId && appStore && typeof appStore.getSmmProviderById === "function") {
    const byId = appStore.getSmmProviderById(serviceMeta.providerId);
    if (byId && byId.enabled !== false) pushUnique(byId);
  }
  const all = getCollectedSmmProviders(appStore);
  if (serviceMeta?.providerUrl) {
    const normTarget = normalizeSmmApiUrl(serviceMeta.providerUrl);
    const matched = all.find((p) => p.url === normTarget);
    if (matched) pushUnique(matched);
  }
  // Strictly scope fallback candidates to the SAME server (s1=Storm, s2=SMMTigers)
  if (targetSrv) {
    for (const p of all) {
      if (resolveSmmServerKey(p) === targetSrv) pushUnique(p);
    }
  } else {
    for (const p of all) {
      pushUnique(p);
    }
  }
  return candidates;
}

/**
 * Execute SMM Order via Provider API (Server 1 = Storm Bot, Server 2 = SMMTigers)
 * Notice: respects manual services, server scoping, and masks provider names for customer output.
 */
async function createSmmOrder({ serviceId, link, quantity, appStore = null, serverKey = null }) {
  const serviceMeta = getCachedSmmServiceById(serviceId, appStore);
  const resolvedServerKey = normalizeSmmServerKey(serverKey) || resolveSmmServerKey(serviceMeta);
  const serverLabelAr = getSmmServerLabel(resolvedServerKey, "ar");
  const serverLabelEn = getSmmServerLabel(resolvedServerKey, "en");
  const remoteServiceId = String(serviceMeta?.providerServiceId || serviceMeta?.serviceId || serviceId).trim();

  if (serviceMeta?.isManual && serviceMeta.executionMode === "manual") {
    const manualOrderId = `MAN-${Date.now().toString().slice(-6)}`;
    return {
      success: true,
      manual: true,
      orderId: manualOrderId,
      serverKey: resolvedServerKey,
      serverLabelAr,
      serverLabelEn,
      providerId: "manual",
      providerName: serviceMeta.providerName || "تنفيذ يدوي (المالك)",
      raw: { manual: true },
    };
  }

  const candidateProviders = resolveCandidateProvidersForOrder(serviceMeta, appStore, resolvedServerKey);
  if (!candidateProviders.length) {
    return { success: false, error: "missing_env", serverKey: resolvedServerKey, serverLabelAr, serverLabelEn };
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
        const srvKey = resolveSmmServerKey(provider);
        return {
          success: true,
          manual: false,
          orderId: String(data.order || data.id),
          serverKey: srvKey,
          serverLabelAr: getSmmServerLabel(srvKey, "ar"),
          serverLabelEn: getSmmServerLabel(srvKey, "en"),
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
        const srvKey = resolveSmmServerKey(provider);
        return {
          success: true,
          manual: false,
          orderId: String(data.order || data.id),
          serverKey: srvKey,
          serverLabelAr: getSmmServerLabel(srvKey, "ar"),
          serverLabelEn: getSmmServerLabel(srvKey, "en"),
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

  return { success: false, error: sanitizePublicSmmText(lastError, "network_error"), raw: lastRaw, serverKey: resolvedServerKey };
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
  return { ok: false, error: sanitizePublicSmmText(lastError, "network_error") };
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
  return { ok: false, error: sanitizePublicSmmText(lastError, "network_error") };
}

module.exports = {
  CACHE_FILE,
  PLATFORM_DEFS,
  CATEGORY_DEFS,
  CATEGORY_ORDER,
  SMM_SERVERS,
  ESTIMATED_TIME_FALLBACK_AR,
  ESTIMATED_TIME_FALLBACK_EN,
  normalizeSmmApiUrl,
  normalizeSmmServerKey,
  resolveSmmServerKey,
  getSmmServerLabel,
  sanitizePublicSmmText,
  formatEstimatedTime,
  extractEstimatedTime,
  resolveServiceEstimatedTime,
  fetchLiveEstimatedTimeForService,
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
  getSmmServersCatalog,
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
