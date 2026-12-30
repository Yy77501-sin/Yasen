const crypto = require("crypto");

const KEY_PREFIX = "ts_live_";

/**
 * Derive a 32-byte encryption key strictly from server-side environment secrets.
 * Prefers dedicated API_KEY_SECRET; falls back to BOT_TOKEN hash so existing
 * deployments continue working without extra required env vars.
 * Never logs or exposes this secret.
 */
function getEncryptionKey() {
  const secret = String(process.env.API_KEY_SECRET || process.env.BOT_TOKEN || "").trim();
  if (!secret) {
    // Ephemeral fallback solely for isolated tests when env is unset
    if (!global.__TOPSIM_TEMP_API_ENC_KEY) {
      global.__TOPSIM_TEMP_API_ENC_KEY = crypto.randomBytes(32);
    }
    return global.__TOPSIM_TEMP_API_ENC_KEY;
  }
  return crypto.createHash("sha256").update(`topsim-api-enc-v1:${secret}`).digest();
}

function hashApiKey(rawKey) {
  const key = String(rawKey || "").trim();
  if (!key) return "";
  return crypto.createHash("sha256").update(`topsim-api-hash-v1:${key}`).digest("hex");
}

function safeHexEqual(hexA, hexB) {
  const a = String(hexA || "").trim();
  const b = String(hexB || "").trim();
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
  } catch (_) {
    return false;
  }
}

function encryptApiKey(rawKey) {
  const plain = String(rawKey || "").trim();
  if (!plain) return "";
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64")}.${tag.toString("base64")}.${encrypted.toString("base64")}`;
}

function decryptApiKey(encPayload) {
  const raw = String(encPayload || "").trim();
  if (!raw) return "";
  const parts = raw.split(".");
  if (parts.length !== 3) return "";
  try {
    const [ivB64, tagB64, dataB64] = parts;
    const iv = Buffer.from(ivB64, "base64");
    const tag = Buffer.from(tagB64, "base64");
    const data = Buffer.from(dataB64, "base64");
    const decipher = crypto.createDecipheriv("aes-256-gcm", getEncryptionKey(), iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return decrypted.toString("utf8");
  } catch (_) {
    return "";
  }
}

function generateNewApiKey() {
  return `${KEY_PREFIX}${crypto.randomBytes(24).toString("hex")}`;
}

function buildKeyRecord(rawKey) {
  const clean = String(rawKey || "").trim();
  return {
    apiKey: "", // Never persist plaintext API key in JSON storage
    apiKeyHash: hashApiKey(clean),
    apiKeyEnc: encryptApiKey(clean),
    apiKeyPrefix: clean.slice(0, 12),
    apiKeyLast4: clean.slice(-4),
    apiKeyCreatedAt: new Date().toISOString(),
  };
}

function revealUserApiKey(user) {
  if (!user) return "";
  if (user.apiKeyEnc) {
    const dec = decryptApiKey(user.apiKeyEnc);
    if (dec) return dec;
  }
  // Legacy fallback only if an old user record still had plaintext before migration
  if (typeof user.apiKey === "string" && user.apiKey.trim()) {
    return user.apiKey.trim();
  }
  return "";
}

function getMaskedKeyHint(user) {
  if (!user) return "";
  const prefix = String(user.apiKeyPrefix || "").trim();
  const last4 = String(user.apiKeyLast4 || "").trim();
  if (prefix && last4) return `${prefix}••••${last4}`;
  if (user.apiKeyHash) return `${KEY_PREFIX}••••`;
  return "";
}

function getTodayDateKey(dateLike = null) {
  const d = dateLike ? new Date(dateLike) : new Date();
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  const tz = String(process.env.BOT_TIMEZONE || "Asia/Aden").trim() || "Asia/Aden";
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(valid);
    const map = {};
    for (const p of parts) map[p.type] = p.value;
    return `${map.year}-${map.month}-${map.day}`;
  } catch (_) {
    return valid.toISOString().slice(0, 10);
  }
}

function normalizeIp(rawIp) {
  let ip = String(rawIp || "").trim();
  if (!ip) return "";
  if (ip.includes(",")) ip = ip.split(",")[0].trim();
  if (ip.startsWith("::ffff:")) ip = ip.slice(7);
  if (ip === "::1") ip = "127.0.0.1";
  return ip;
}

function isValidIpv4(ip) {
  const parts = String(ip || "").split(".");
  if (parts.length !== 4) return false;
  return parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) >= 0 && Number(p) <= 255);
}

function isValidIpv6(ip) {
  const s = String(ip || "").trim();
  if (!s.includes(":") || !/^[0-9a-fA-F:]+$/.test(s)) return false;
  return s.length >= 2 && s.length <= 39;
}

function isValidIpOrCidr(raw) {
  const s = String(raw || "").trim();
  if (!s) return false;
  if (s.includes("/")) {
    const [addr, maskStr] = s.split("/");
    if (!/^\d{1,3}$/.test(maskStr)) return false;
    const mask = Number(maskStr);
    if (isValidIpv4(addr)) return mask >= 0 && mask <= 32;
    if (isValidIpv6(addr)) return mask >= 0 && mask <= 128;
    return false;
  }
  return isValidIpv4(s) || isValidIpv6(s);
}

function parseIpAllowlistInput(rawText) {
  const text = String(rawText || "").trim();
  if (!text) return { ok: true, ips: [] };
  if (/^(off|none|clear|all|0|\*|إلغاء|الغاء|الكل|بدون)$/i.test(text)) {
    return { ok: true, ips: [] };
  }
  const tokens = text
    .split(/[\s,;،]+/)
    .map((x) => normalizeIp(x))
    .filter(Boolean);
  if (!tokens.length) return { ok: true, ips: [] };

  const unique = [];
  const invalid = [];
  for (const tok of tokens) {
    if (!isValidIpOrCidr(tok)) {
      invalid.push(tok);
      continue;
    }
    if (!unique.includes(tok)) unique.push(tok);
  }
  if (invalid.length > 0) {
    return { ok: false, error: "invalid_ip", invalid };
  }
  if (unique.length > 20) {
    return { ok: false, error: "too_many_ips" };
  }
  return { ok: true, ips: unique };
}

function ipv4ToInt(ip) {
  return ip.split(".").reduce((acc, oct) => ((acc << 8) + Number(oct)) >>> 0, 0);
}

function matchesIpRule(clientIp, rule) {
  const c = normalizeIp(clientIp);
  const r = String(rule || "").trim();
  if (!c || !r) return false;
  if (r.includes("/")) {
    const [addr, maskStr] = r.split("/");
    const mask = Number(maskStr);
    if (isValidIpv4(addr) && isValidIpv4(c) && mask >= 0 && mask <= 32) {
      const bitmask = mask === 0 ? 0 : (~0 << (32 - mask)) >>> 0;
      return (ipv4ToInt(c) & bitmask) === (ipv4ToInt(addr) & bitmask);
    }
    return false;
  }
  return c.toLowerCase() === r.toLowerCase();
}

function isIpAllowed(clientIp, allowedIps) {
  const list = Array.isArray(allowedIps) ? allowedIps.filter(Boolean) : [];
  if (!list.length) return true; // No restriction configured
  return list.some((rule) => matchesIpRule(clientIp, rule));
}

function extractClientIp(req) {
  const fwd = req?.headers?.["x-forwarded-for"] || req?.headers?.["cf-connecting-ip"] || req?.headers?.["x-real-ip"] || "";
  if (fwd) return normalizeIp(String(fwd));
  return normalizeIp(req?.socket?.remoteAddress || req?.connection?.remoteAddress || "");
}

function extractApiKeyFromRequest(req, bodyPayload = null, queryObj = null) {
  const auth = String(req?.headers?.authorization || "").trim();
  if (/^bearer\s+/i.test(auth)) {
    return auth.replace(/^bearer\s+/i, "").trim();
  }
  const headerKey = String(req?.headers?.["x-api-key"] || req?.headers?.["api-key"] || "").trim();
  if (headerKey) return headerKey;
  if (bodyPayload && typeof bodyPayload === "object") {
    const bk = String(bodyPayload.api_key || bodyPayload.key || "").trim();
    if (bk) return bk;
  }
  if (queryObj && typeof queryObj === "object") {
    const qk = String(queryObj.api_key || queryObj.key || "").trim();
    if (qk) return qk;
  }
  return "";
}

function getUserApiStats(user, appStore = null) {
  const todayKey = getTodayDateKey();
  const isToday = user?.apiUsageDate === todayKey;

  let totalOrders = Number(user?.apiOrdersCount || 0);
  let todayOrders = isToday ? Number(user?.apiOrdersTodayCount || 0) : 0;
  let todaySpent = isToday ? Number(user?.apiSpentTodayRub || 0) : 0;

  // Cross-check transactions for accurate totals if historical API orders exist
  if (appStore && Array.isArray(appStore.transactions) && user?.userId) {
    const apiTxs = appStore.transactions.filter(
      (tx) =>
        Number(tx.userId) === Number(user.userId) &&
        tx.source === "api" &&
        tx.status !== "refunded" &&
        tx.status !== "canceled"
    );
    if (apiTxs.length > totalOrders) {
      totalOrders = apiTxs.length;
    }
    const todayTxs = apiTxs.filter((tx) => getTodayDateKey(tx.createdAt) === todayKey);
    const txTodaySpent = Number(todayTxs.reduce((sum, tx) => sum + Number(tx.amount || 0), 0).toFixed(2));
    if (todayTxs.length > todayOrders) todayOrders = todayTxs.length;
    if (txTodaySpent > todaySpent) todaySpent = txTodaySpent;
  }

  return {
    hasKey: Boolean(user?.apiKeyHash || user?.apiKey),
    paused: Boolean(user?.apiPaused),
    balance: Number(user?.balance || 0),
    discountPercent: Math.max(0, Math.min(50, Number(user?.apiDiscountPercent || 0))),
    totalOrders,
    todayOrders,
    todaySpent: Number(todaySpent.toFixed(2)),
    dailyLimitRub: Math.max(0, Number(user?.apiDailyLimitRub || 0)),
    allowedIps: Array.isArray(user?.apiAllowedIps) ? user.apiAllowedIps.filter(Boolean) : [],
    todayKey,
  };
}

function authenticateApiRequest(req, appStore, options = {}) {
  const rawKey = extractApiKeyFromRequest(req, options.body, options.query);
  if (!rawKey) {
    return {
      ok: false,
      status: 401,
      error: "missing_api_key",
      message: "API key is required. Pass Authorization: Bearer <key> or X-API-Key header.",
    };
  }

  const candidateHash = hashApiKey(rawKey);
  let matchedUser = null;
  const users = appStore && typeof appStore.getUsers === "function" ? appStore.getUsers() : [];
  for (const u of users) {
    if (u.apiKeyHash && safeHexEqual(u.apiKeyHash, candidateHash)) {
      matchedUser = u;
      break;
    }
    if (!u.apiKeyHash && u.apiKey && safeHexEqual(hashApiKey(u.apiKey), candidateHash)) {
      matchedUser = u;
      break;
    }
  }

  if (!matchedUser) {
    return {
      ok: false,
      status: 401,
      error: "invalid_api_key",
      message: "Invalid or revoked API key.",
    };
  }

  if (matchedUser.isBanned) {
    return {
      ok: false,
      status: 403,
      error: "account_banned",
      message: "This account has been suspended.",
    };
  }

  if (matchedUser.apiPaused) {
    return {
      ok: false,
      status: 403,
      error: "api_paused",
      message: "Your API key is currently paused. Resume it from the bot API panel.",
    };
  }

  const clientIp = extractClientIp(req);
  if (!isIpAllowed(clientIp, matchedUser.apiAllowedIps)) {
    return {
      ok: false,
      status: 403,
      error: "ip_not_allowed",
      message: "Request IP address is not in your allowlist.",
    };
  }

  return { ok: true, user: matchedUser, clientIp };
}

module.exports = {
  KEY_PREFIX,
  hashApiKey,
  safeHexEqual,
  encryptApiKey,
  decryptApiKey,
  generateNewApiKey,
  buildKeyRecord,
  revealUserApiKey,
  getMaskedKeyHint,
  getTodayDateKey,
  normalizeIp,
  isValidIpOrCidr,
  parseIpAllowlistInput,
  isIpAllowed,
  extractClientIp,
  extractApiKeyFromRequest,
  getUserApiStats,
  authenticateApiRequest,
};
