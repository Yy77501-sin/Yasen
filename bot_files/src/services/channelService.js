const {
  ADMIN_ID,
  ACTIVATIONS_CHANNEL_ID,
  OFFICIAL_CHANNEL_ID,
  INSTRUCTIONS_CHANNEL_ID,
  PAYMENTS_CHANNEL_ID,
  isAdminUser,
} = require("../config");
const { escapeHtml, formatRubInCurrency, formatUsd, RUB_PER_USD } = require("../utils/formatters");
const { safeTelegramCall } = require("./telegramSafe");

function resolveChannelUrl(chatId, envUrl, fallbackUrl) {
  const custom = String(envUrl || "").trim();
  if (custom && /^https?:\/\//i.test(custom)) return custom;
  const target = String(chatId || "").trim();
  if (target.startsWith("@")) {
    return `https://t.me/${target.slice(1)}`;
  }
  return fallbackUrl;
}

const REQUIRED_CHANNELS = [
  {
    key: "official",
    titleAr: "📢 القناة الرسمية (TopSIM)",
    titleEn: "📢 Official Channel (TopSIM)",
    url: resolveChannelUrl(OFFICIAL_CHANNEL_ID, process.env.OFFICIAL_CHANNEL_URL, "https://t.me/TopSIMcom"),
    chatId: OFFICIAL_CHANNEL_ID || "@TopSIMcom",
    fallbackChatId: "@TopSIMcom",
  },
  {
    key: "activations",
    titleAr: "⚡️ قناة التفعيلات (TopSIM)",
    titleEn: "⚡️ Activations Channel (TopSIM)",
    url: resolveChannelUrl(ACTIVATIONS_CHANNEL_ID, process.env.ACTIVATIONS_CHANNEL_URL, "https://t.me/TopSiMMM"),
    chatId: ACTIVATIONS_CHANNEL_ID || "@TopSiMMM",
    fallbackChatId: "@TopSiMMM",
  },
  {
    key: "instructions",
    titleAr: "📘 قناة التعليمات (TopSIM)",
    titleEn: "📘 Instructions Channel (TopSIM)",
    url: resolveChannelUrl(INSTRUCTIONS_CHANNEL_ID, process.env.INSTRUCTIONS_CHANNEL_URL, "https://t.me/TOPSIMN"),
    chatId: INSTRUCTIONS_CHANNEL_ID || "@TOPSIMN",
    fallbackChatId: "@TOPSIMN",
  },
];

// Fast in-memory verified subscription cache (5m TTL) to keep button taps instantaneous
const VERIFIED_CACHE_TTL_MS = 5 * 60 * 1000;
const verifiedCache = new Map();
const inFlightChannelChecks = new Map();
const channelWarnCooldown = new Map();
const adminWarnCooldown = new Map();
const publishedActivations = new Set();
const resolvedChatIds = new Map();
let cachedBotIdentity = null;
let cachedBotIdentityAt = 0;

function getChannelCandidates(channel) {
  const cached = resolvedChatIds.get(channel.key);
  const list = [];
  if (cached) list.push(cached);
  if (channel.chatId && !list.some((x) => String(x) === String(channel.chatId))) {
    list.push(channel.chatId);
  }
  if (channel.fallbackChatId && !list.some((x) => String(x) === String(channel.fallbackChatId))) {
    list.push(channel.fallbackChatId);
  }
  return list;
}

function isChatNotFoundError(err) {
  const msg = String(err?.response?.body?.description || err?.message || "").toLowerCase();
  return (
    msg.includes("chat not found") ||
    msg.includes("channel_invalid") ||
    msg.includes("peer_id_invalid") ||
    msg.includes("chat_id_invalid")
  );
}

async function callWithChannelFallback(channel, fn) {
  const candidates = getChannelCandidates(channel);
  let lastErr = null;
  for (let i = 0; i < candidates.length; i++) {
    const target = candidates[i];
    try {
      const result = await fn(target);
      resolvedChatIds.set(channel.key, target);
      return { result, usedChatId: target };
    } catch (err) {
      lastErr = err;
      if (isChatNotFoundError(err) && i < candidates.length - 1) {
        continue;
      }
      throw err;
    }
  }
  throw lastErr || new Error("chat not found");
}

async function getBotIdentity(bot) {
  if (cachedBotIdentity && Date.now() - cachedBotIdentityAt < 60 * 60 * 1000) {
    return cachedBotIdentity;
  }
  try {
    if (bot && typeof bot.getMe === "function") {
      const me = await bot.getMe();
      if (me?.id) {
        cachedBotIdentity = { id: me.id, username: me.username || "" };
        cachedBotIdentityAt = Date.now();
        return cachedBotIdentity;
      }
    }
  } catch (_) {}
  return cachedBotIdentity || { id: null, username: "" };
}

async function isBotActuallyAdmin(bot, chatId) {
  try {
    const identity = await getBotIdentity(bot);
    if (!identity?.id || typeof bot.getChatMember !== "function") return null;
    const member = await bot.getChatMember(chatId, identity.id);
    const status = String(member?.status || "").toLowerCase();
    return {
      isAdmin: status === "administrator" || status === "creator",
      status,
      botUsername: identity.username || "",
    };
  } catch (err) {
    const desc = String(err?.response?.body?.description || err?.message || "");
    const identity = await getBotIdentity(bot);
    return {
      isAdmin: false,
      status: "error",
      error: desc,
      botUsername: identity?.username || "",
    };
  }
}

function maskPhoneNumber(rawPhone) {
  const digits = String(rawPhone || "").replace(/[^0-9]/g, "");
  if (!digits) return "+••••••×××";
  if (digits.length <= 4) return `+${digits.slice(0, 1)}×××`;
  return `+${digits.slice(0, -3)}×××`;
}

function formatTimestamp(dateLike) {
  const d = dateLike ? new Date(dateLike) : new Date();
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  const pad = (n) => String(n).padStart(2, "0");
  return `${valid.getFullYear()}/${pad(valid.getMonth() + 1)}/${pad(valid.getDate())} ${pad(valid.getHours())}:${pad(valid.getMinutes())}`;
}

function warnChannelOnce(key, message) {
  const now = Date.now();
  const prev = channelWarnCooldown.get(key) || 0;
  if (now - prev > 10 * 60 * 1000) {
    channelWarnCooldown.set(key, now);
    console.warn(`[channelService] ${message}`);
  }
}

function notifyOwnerChannelIssue(bot, channel, rawErrorMsg, botUsername = "") {
  if (!ADMIN_ID || !bot || typeof bot.sendMessage !== "function") return;
  const now = Date.now();
  const key = `owner_${channel.key}`;
  const prev = adminWarnCooldown.get(key) || 0;
  if (now - prev < 30 * 60 * 1000) return;
  adminWarnCooldown.set(key, now);

  const botTag = botUsername ? `\n🤖 <b>البوت المفحوص:</b> @${escapeHtml(botUsername)}` : "";

  safeTelegramCall("channelService.ownerWarn", () =>
    bot.sendMessage(
      ADMIN_ID,
      [
        "⚠️ <b>تنبيه الاشتراك الإجباري (قناة غير مفحوصة)</b>",
        "━━━━━━━━━━━━━━━━━━━",
        `📢 <b>القناة:</b> ${escapeHtml(channel.titleAr)} (<code>${escapeHtml(channel.chatId)}</code>)${botTag}`,
        `❌ <b>السبب:</b> <code>${escapeHtml(rawErrorMsg)}</code>`,
        "",
        "💡 تأكد أن <b>هذا البوت نفسه</b> مضاف <b>مشرفاً (Admin)</b> داخل هذه القناة بالتحديد وأن معرف القناة مطابق تماماً.",
      ].join("\n"),
      { parse_mode: "HTML", disable_notification: true }
    )
  ).catch(() => {});
}

async function checkSingleChannel(bot, userId, channel) {
  try {
    const { result: member } = await callWithChannelFallback(channel, (targetChatId) =>
      bot.getChatMember(targetChatId, userId)
    );
    const status = String(member?.status || "").toLowerCase();
    if (status === "creator" || status === "administrator" || status === "member") {
      return { ok: true, channel };
    }
    if (status === "restricted" && member?.is_member === true) {
      return { ok: true, channel };
    }
    return { ok: false, channel, status };
  } catch (err) {
    const msg = String(err?.response?.body?.description || err?.message || "").toLowerCase();
    const activeTarget = resolvedChatIds.get(channel.key) || channel.chatId;
    // Double-check the bot's OWN status (with @username fallback) before sending a false alert!
    if (
      msg.includes("chat not found") ||
      msg.includes("bot is not a member") ||
      msg.includes("member list is inaccessible") ||
      msg.includes("not enough rights") ||
      msg.includes("forbidden")
    ) {
      let selfCheck = await isBotActuallyAdmin(bot, activeTarget);
      if (
        (!selfCheck || selfCheck.status === "error") &&
        channel.fallbackChatId &&
        String(channel.fallbackChatId) !== String(activeTarget)
      ) {
        const fbCheck = await isBotActuallyAdmin(bot, channel.fallbackChatId);
        if (fbCheck && fbCheck.isAdmin === true) {
          resolvedChatIds.set(channel.key, channel.fallbackChatId);
          selfCheck = fbCheck;
        }
      }
      if (selfCheck && selfCheck.isAdmin === true) {
        warnChannelOnce(
          `transient_${channel.key}`,
          `Bot IS admin in ${resolvedChatIds.get(channel.key) || activeTarget} (${selfCheck.status}), ignoring transient user check error: ${msg}`
        );
        return { ok: true, channel, skipped: true };
      }
      const detailedMsg = selfCheck?.error || msg;
      warnChannelOnce(
        channel.key,
        `Cannot verify membership in ${activeTarget} (${detailedMsg}). Make sure @${selfCheck?.botUsername || "bot"} is promoted to Administrator in this channel.`
      );
      notifyOwnerChannelIssue(bot, channel, detailedMsg, selfCheck?.botUsername || "");
      return { ok: true, channel, skipped: true };
    }
    // Fail-open on transient Telegram network glitch to keep UX snappy
    warnChannelOnce(`net_${channel.key}`, `Temporary error checking ${activeTarget}: ${msg}`);
    return { ok: true, channel, skipped: true };
  }
}

async function checkAllRequiredChannels(bot, userId, options = {}) {
  const uid = Number(userId);
  if (!Number.isFinite(uid) || uid <= 0) {
    return { ok: true, missing: [], skipped: [] };
  }
  if (isAdminUser(uid)) {
    return { ok: true, missing: [], skipped: [] };
  }

  if (!options.force) {
    const cachedAt = verifiedCache.get(uid);
    if (cachedAt && Date.now() - cachedAt < VERIFIED_CACHE_TTL_MS) {
      return { ok: true, missing: [], skipped: [], cached: true };
    }
  }

  if (!options.force && inFlightChannelChecks.has(uid)) {
    return inFlightChannelChecks.get(uid);
  }

  const checkPromise = (async () => {
    const results = await Promise.all(
      REQUIRED_CHANNELS.map((ch) => checkSingleChannel(bot, uid, ch))
    );
    const missing = results.filter((r) => !r.ok).map((r) => r.channel);
    const skipped = results.filter((r) => r.skipped).map((r) => r.channel);

    if (missing.length === 0) {
      verifiedCache.set(uid, Date.now());
    } else {
      verifiedCache.delete(uid);
    }

    return { ok: missing.length === 0, missing, skipped };
  })().finally(() => {
    inFlightChannelChecks.delete(uid);
  });

  if (!options.force) {
    inFlightChannelChecks.set(uid, checkPromise);
  }
  return checkPromise;
}

function buildForceJoinPayload(missingChannels, lang = "ar") {
  const isAr = lang === "ar";
  const missingKeys = new Set((missingChannels || []).map((c) => c.key));
  const showAll = REQUIRED_CHANNELS.length > 0;
  const channelsToList = showAll ? REQUIRED_CHANNELS : (missingChannels || []);

  const text = isAr
    ? [
        "\u200F<b>🔒 الاشتراك الإجباري في قنوات TopSIM (3 قنوات)</b>",
        "━━━━━━━━━━━━━━━━━━━━",
        "\u200Fللدخول واستخدام البوت، يرجى الانضمام إلى جميع القنوات التالية:",
        "",
        ...channelsToList.map((ch, i) => {
          const badge = missingKeys.size > 0 && !missingKeys.has(ch.key) ? "✅" : "🔒";
          const handleTag = String(ch.chatId || "").startsWith("@") ? ` (${escapeHtml(ch.chatId)})` : "";
          return `\u200F${i + 1}. ${badge} <b>${escapeHtml(ch.titleAr)}</b>${handleTag}`;
        }),
        "",
        "━━━━━━━━━━━━━━━━━━━━",
        "\u200Fبعد الانضمام للقنوات الثلاث اضغط على زر <b>«✅ تحقق من الاشتراك»</b> بالأسفل للدخول فوراً.",
      ].join("\n")
    : [
        "<b>🔒 Mandatory Subscription — TopSIM (3 Channels)</b>",
        "━━━━━━━━━━━━━━━━━━━━",
        "Please join all 3 required channels below to continue using the bot:",
        "",
        ...channelsToList.map((ch, i) => {
          const badge = missingKeys.size > 0 && !missingKeys.has(ch.key) ? "✅" : "🔒";
          const handleTag = String(ch.chatId || "").startsWith("@") ? ` (${escapeHtml(ch.chatId)})` : "";
          return `${i + 1}. ${badge} <b>${escapeHtml(ch.titleEn)}</b>${handleTag}`;
        }),
        "",
        "━━━━━━━━━━━━━━━━━━━━",
        "Tap <b>«✅ Verify Subscription»</b> below right after joining.",
      ].join("\n");

  const inline_keyboard = [
    ...channelsToList.map((ch) => {
      const prefix = missingKeys.size > 0 && !missingKeys.has(ch.key) ? "✅ " : "";
      return [{ text: `${prefix}${isAr ? ch.titleAr : ch.titleEn}`, url: ch.url }];
    }),
    [
      {
        text: isAr ? "✅ تحقق من الاشتراك" : "✅ Verify Subscription",
        callback_data: "sub:verify",
        style: "success",
      },
    ],
  ];

  return { text, reply_markup: { inline_keyboard } };
}

/**
 * Enforce forced join on entry/actions.
 * Returns true if allowed to continue, false if blocked (prompt already sent).
 */
async function ensureUserSubscribed(bot, chatId, userId, options = {}) {
  const lang = options.lang || "ar";
  const check = await checkAllRequiredChannels(bot, userId, { force: Boolean(options.force) });
  if (check.ok) {
    return true;
  }

  const payload = buildForceJoinPayload(check.missing, lang);
  if (options.messageId) {
    const edited = await safeTelegramCall("ensureUserSubscribed.edit", () =>
      bot.editMessageText(payload.text, {
        chat_id: chatId,
        message_id: options.messageId,
        parse_mode: "HTML",
        disable_web_page_preview: true,
        reply_markup: payload.reply_markup,
      })
    );
    if (edited) return false;
  }

  await safeTelegramCall("ensureUserSubscribed.send", () =>
    bot.sendMessage(chatId, payload.text, {
      parse_mode: "HTML",
      disable_web_page_preview: true,
      reply_markup: payload.reply_markup,
    })
  );
  return false;
}

function getTargetActivationsChannel() {
  return resolvedChatIds.get("activations") || ACTIVATIONS_CHANNEL_ID || "@TopSiMMM";
}

async function resolveBotUsername(bot, appContext) {
  if (appContext?.botUsername && appContext.botUsername !== "TopSIM" && appContext.botUsername !== "VaultX") {
    return appContext.botUsername;
  }
  try {
    const me = await bot.getMe();
    if (me?.username) {
      if (appContext) appContext.botUsername = me.username;
      return me.username;
    }
  } catch (_) {}
  return "";
}

/**
 * Publish the exact TopSIM successful activation card (matching user's screenshot)
 * to the activations channel (@TopSiMMM). Uses Telegram <tg-spoiler> for ID and code.
 */
async function publishActivationSuccess(bot, payload = {}, appContext = null) {
  try {
    const activationId = String(payload.activationId || "").trim();
    if (activationId) {
      if (publishedActivations.has(activationId)) {
        return false;
      }
      publishedActivations.add(activationId);
      if (publishedActivations.size > 5000) {
        const first = publishedActivations.values().next().value;
        publishedActivations.delete(first);
      }
    }

    const serviceCode = String(payload.serviceCode || "wa").toLowerCase();
    const isWa = serviceCode === "wa" || serviceCode === "whatsapp";
    const platformName = payload.platformName || (isWa ? "WhatsApp" : "Telegram");
    const serverLabel = payload.serverLabel || (isWa ? "عروض WhatsApp" : "عروض Telegram");
    const maskedPhone = maskPhoneNumber(payload.phoneNumber);
    const countryName = escapeHtml(payload.countryName || "غير محدد");
    const countryFlag = payload.countryFlag || "🌍";
    const userId = escapeHtml(String(payload.userId || "0"));
    const priceLabel = payload.priceLabel
      || (Number(payload.priceUsd) > 0
        ? `$${formatUsd(payload.priceUsd)}`
        : formatRubInCurrency(payload.priceRub || 0, "USD", RUB_PER_USD));
    const code = escapeHtml(String(payload.code || "—"));
    const messageNumber = payload.messageNumber || 1;
    const activationType = escapeHtml(payload.activationType || "تلقائي");

    const createdAt = formatTimestamp(payload.createdAt || new Date());
    const finishedAt = formatTimestamp(payload.finishedAt || new Date());

    const text = [
      `<b>TopSIM | التفعيلات الناجحة</b>`,
      ``,
      `➖ رقم الطلب: <code>${escapeHtml(maskedPhone)}</code> • 🔔`,
      `➖ الدولة : ${countryName} ${countryFlag} •`,
      `➖ التفعيل : ${activationType} • 👍🏻`,
      `➖ السيرفر : ${escapeHtml(serverLabel)} 🛍 •`,
      `➖ المنصة : ${escapeHtml(platformName)} 🌐 •`,
      `➖ العميل : <tg-spoiler>${userId}</tg-spoiler> 🆔 •`,
      `➖ السعر : <code>${escapeHtml(priceLabel)}</code> • 💙`,
      `➖ انشاء : <code>${createdAt}</code> • 📫`,
      `➖ انتهاء : <code>${finishedAt}</code> • 📭`,
      `➖ الوقت المتبقي : <code>00:00:00</code> انتهى • ⏳`,
      `➖ الحالة : تم التفعيل • ✅`,
      ``,
      `📩 رقم الرسالة : ${messageNumber}️⃣`,
      `➕ الاستلام : <code>${finishedAt}</code> • 📥`,
      `➕ المرسل : ${escapeHtml(platformName)} •`,
      `➕ كود التفعيل : <tg-spoiler>${code}</tg-spoiler> • 🧿`,
      `➖ ➖ ➖ ➖ ➖ ➖ ➖`,
    ].join("\n");

    const botUsername = await resolveBotUsername(bot, appContext);
    const reply_markup = botUsername
      ? {
          inline_keyboard: [
            [
              {
                text: "• ✓ طلب رقم من السيرفر •",
                url: `https://t.me/${botUsername}`,
              },
            ],
          ],
        }
      : undefined;

    const activationsChannel = REQUIRED_CHANNELS.find((c) => c.key === "activations") || {
      key: "activations",
      chatId: getTargetActivationsChannel(),
      fallbackChatId: "@TopSiMMM",
    };
    await safeTelegramCall("publishActivationSuccess", () =>
      callWithChannelFallback(activationsChannel, (targetChatId) =>
        bot.sendMessage(targetChatId, text, {
          parse_mode: "HTML",
          disable_web_page_preview: true,
          ...(reply_markup ? { reply_markup } : {}),
        })
      )
    );
    return true;
  } catch (err) {
    warnChannelOnce("publish_err", `Failed to publish activation card: ${err?.message || err}`);
    return false;
  }
}

async function checkChannelsBotAdminStatus(bot) {
  if (!bot || typeof bot.getMe !== "function" || typeof bot.getChatMember !== "function") {
    return [];
  }
  const identity = await getBotIdentity(bot);
  const botId = identity?.id || null;
  const botTag = identity?.username ? ` [@${identity.username}]` : "";
  if (!botId) {
    return REQUIRED_CHANNELS.map((ch) => ({
      channel: ch,
      ok: false,
      status: "error",
      error: "تعذر جلب بيانات البوت (getMe)",
    }));
  }

  return Promise.all(
    REQUIRED_CHANNELS.map(async (ch) => {
      try {
        const { result: member, usedChatId } = await callWithChannelFallback(ch, (targetChatId) =>
          bot.getChatMember(targetChatId, botId)
        );
        const status = String(member?.status || "").toLowerCase();
        const isAdmin = status === "administrator" || status === "creator";
        return {
          channel: { ...ch, chatId: usedChatId },
          ok: isAdmin,
          status,
          error: isAdmin ? "" : `status=${status || "unknown"}${botTag}`,
        };
      } catch (err) {
        const msg = String(err?.response?.body?.description || err?.message || err);
        return {
          channel: ch,
          ok: false,
          status: "inaccessible",
          error: `${msg}${botTag}`,
        };
      }
    })
  );
}

const publishedBoostOrders = new Set();

const AR_WEEKDAYS = [
  "الأحد",
  "الإثنين",
  "الثلاثاء",
  "الأربعاء",
  "الخميس",
  "الجمعة",
  "السبت",
];

const AR_MONTHS = [
  "يناير",
  "فبراير",
  "مارس",
  "أبريل",
  "مايو",
  "يونيو",
  "يوليو",
  "أغسطس",
  "سبتمبر",
  "أكتوبر",
  "نوفمبر",
  "ديسمبر",
];

function scrubPublicProviderText(rawText, fallback = "") {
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
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s|:\-•\/\\]+|[\s|:\-•\/\\]+$/g, "")
    .trim();
  return text || fallback;
}

/**
 * Privacy mask for customer Telegram ID in public channel posts.
 * Shows only the leading digits + "***" (e.g., 244012345 -> "2440***").
 * Never shows username or full name.
 */
function maskCustomerId(rawUserId) {
  const digits = String(rawUserId || "").replace(/[^0-9]/g, "");
  if (!digits) return "***";
  if (digits.length >= 7) return `${digits.slice(0, 4)}***`;
  if (digits.length >= 4) return `${digits.slice(0, 3)}***`;
  if (digits.length >= 2) return `${digits.slice(0, 1)}***`;
  return "***";
}

/**
 * Privacy mask for order target link in public channel posts.
 * Example: "https://t.me/channel_example" -> "t.me/channel_ex***".
 */
function maskBoostLink(rawLink) {
  const clean = String(rawLink || "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "");
  if (!clean) return "***";

  if (clean.startsWith("@")) {
    const handle = clean.slice(1);
    const keep = Math.max(2, Math.min(handle.length > 6 ? Math.floor(handle.length * 0.55) : 3, 10));
    return `@${handle.slice(0, keep)}***`;
  }

  const slashIdx = clean.indexOf("/");
  if (slashIdx > 0 && slashIdx < clean.length - 1) {
    const host = clean.slice(0, slashIdx);
    const rest = clean.slice(slashIdx + 1).replace(/\?.*$/, "");
    if (!rest) return `${host}/***`;
    const keep = rest.length <= 4
      ? Math.max(1, rest.length - 2)
      : Math.min(10, Math.min(rest.length - 3, Math.max(4, Math.floor(rest.length * 0.7))));
    return `${host}/${rest.slice(0, keep)}***`;
  }

  const keep = clean.length <= 4 ? 2 : Math.min(8, Math.max(3, Math.floor(clean.length * 0.55)));
  return `${clean.slice(0, keep)}***`;
}

/**
 * Format order ID cleanly as "#TS-<code>-<timestamp>" (matches "#TS-wj4gv0-1798640564233").
 */
function formatBoostOrderDisplayId(rawOrderId) {
  const s = String(rawOrderId || "").trim();
  if (!s) return `#TS-${Date.now()}`;
  if (/^#?TS-/i.test(s)) return s.startsWith("#") ? s : `#${s}`;
  const m = s.match(/^(\d{10,})-([a-z0-9]+)$/i);
  if (m) return `#TS-${m[2]}-${m[1]}`;
  return `#TS-${s}`;
}

function getQuantityUnitAr(categoryKey = "", categoryLabel = "", serviceName = "") {
  const cat = String(categoryKey || "").toLowerCase();
  const hay = `${categoryLabel} ${serviceName}`.toLowerCase();
  if (cat === "members" || /أعضاء|اعضاء|مشتركين|مشترك|members?|subscribers?/.test(hay)) return "عضو";
  if (cat === "followers" || /متابعين|متابع|followers?/.test(hay)) return "متابع";
  if (cat === "views" || cat === "reels_views" || cat === "story_views" || cat === "live" || /مشاهدات|مشاهدة|views?/.test(hay)) return "مشاهدة";
  if (cat === "likes" || /لايكات|لايك|إعجاب|اعجاب|likes?/.test(hay)) return "لايك";
  if (cat === "reactions" || /تفاعلات|تفاعل|reactions?/.test(hay)) return "تفاعل";
  if (cat === "comments" || /تعليقات|تعليق|comments?/.test(hay)) return "تعليق";
  if (cat === "votes" || /تصويت|استطلاع|votes?|polls?/.test(hay)) return "تصويت";
  if (cat === "boosts" || /تعزيز|boosts?/.test(hay)) return "تعزيز";
  if (cat === "shares" || /مشاركات|مشاركة|إعادة نشر|shares?|reposts?/.test(hay)) return "مشاركة";
  if (cat === "saves" || /حفظ|saves?/.test(hay)) return "حفظ";
  if (cat === "bot_start" || /تشغيل|إحالات|احالات|start|referrals?/.test(hay)) return "تشغيل";
  return "وحدة";
}

function formatQuantityWithUnitAr(quantity, categoryKey = "", categoryLabel = "", serviceName = "") {
  const num = Number(quantity);
  const formatted = Number.isFinite(num) ? num.toLocaleString("en-US") : String(quantity ?? "—");
  const unit = getQuantityUnitAr(categoryKey, categoryLabel, serviceName);
  return `${formatted} ${unit}`;
}

function formatArabicDateTime(dateLike) {
  const d = dateLike ? new Date(dateLike) : new Date();
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  const tz = String(process.env.BOT_TIMEZONE || "Asia/Aden").trim() || "Asia/Aden";
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      weekday: "short",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
    }).formatToParts(valid);
    const map = {};
    for (const p of parts) map[p.type] = p.value;
    const wkMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    const wkName = AR_WEEKDAYS[wkMap[map.weekday] ?? valid.getDay()];
    const monthName = AR_MONTHS[Math.max(0, Math.min(11, Number(map.month || 1) - 1))];
    const period = String(map.dayPeriod || "").toUpperCase() === "AM" ? "صباحاً" : "مساءً";
    const hh = String(map.hour || "00").padStart(2, "0");
    const mm = String(map.minute || "00").padStart(2, "0");
    const ss = String(map.second || "00").padStart(2, "0");
    return `${wkName} ${Number(map.day || valid.getDate())} ${monthName} ${map.year || valid.getFullYear()} | ${hh}:${mm}:${ss} ${period}`;
  } catch (_) {
    const pad = (n) => String(n).padStart(2, "0");
    const h24 = valid.getHours();
    const h12 = h24 % 12 || 12;
    const period = h24 < 12 ? "صباحاً" : "مساءً";
    return `${AR_WEEKDAYS[valid.getDay()]} ${valid.getDate()} ${AR_MONTHS[valid.getMonth()]} ${valid.getFullYear()} | ${pad(h12)}:${pad(valid.getMinutes())}:${pad(valid.getSeconds())} ${period}`;
  }
}

/**
 * Publish a formatted Social Boost (SMM) order notification to ACTIVATIONS_CHANNEL_ID.
 * Strictly follows TopSIM channel privacy rules:
 * - Only "سيرفر 1" or "سيرفر 2" (zero provider names/links/domains).
 * - Masked customer ID (e.g. 2440***) with NO username or full name.
 * - Masked target link (e.g. t.me/channel_ex***).
 */
async function publishSocialBoostOrderSuccess(bot, payload = {}, appContext = null) {
  try {
    const rawOrderId = String(payload.orderId || "").trim();
    if (rawOrderId) {
      if (publishedBoostOrders.has(rawOrderId)) return false;
      publishedBoostOrders.add(rawOrderId);
      if (publishedBoostOrders.size > 5000) {
        const first = publishedBoostOrders.values().next().value;
        publishedBoostOrders.delete(first);
      }
    }

    const displayOrderId = formatBoostOrderDisplayId(rawOrderId);
    const serverLabel = payload.serverKey === "s1" || String(payload.serverLabel || "").includes("1")
      ? "سيرفر 1"
      : "سيرفر 2";
    const cleanPlatform = scrubPublicProviderText(payload.platformLabel || "خدمات التواصل", "خدمات التواصل");
    const cleanCategory = scrubPublicProviderText(payload.categoryLabel || "", "");
    const sectionPrefix = cleanPlatform.startsWith("خدمات") ? cleanPlatform : `خدمات ${cleanPlatform}`;
    const sectionText = cleanCategory ? `${sectionPrefix} — ${cleanCategory}` : sectionPrefix;
    const serviceName = scrubPublicProviderText(payload.serviceName || "خدمة رشق", "خدمة رشق");
    const qtyText = formatQuantityWithUnitAr(payload.quantity, payload.categoryKey, cleanCategory, serviceName);

    const rawEta = scrubPublicProviderText(payload.estimatedTime || "", "");
    const isUnknownEta = !rawEta || /^(غير\s*محدد(\s*حالياً)?|حسب\s*ضغط\s*السيرفر|n\/?a|unknown|none)$/i.test(rawEta);
    const estimatedTimeLine = !isUnknownEta
      ? (payload.estimatedTimeFromProvider ? `${rawEta} (من المزود)` : rawEta)
      : "غير محدد حالياً";

    const amountRubNum = Number(payload.amountRub ?? 0);
    const usdNum = Number(payload.amountUsd);
    const costText = Number.isFinite(usdNum) && usdNum > 0
      ? `$${usdNum.toFixed(2)}`
      : formatRubInCurrency(amountRubNum, "USD", RUB_PER_USD, { precise: true });

    const maskedCustomer = maskCustomerId(payload.userId);
    const maskedLink = maskBoostLink(payload.link);
    const dateTimeStr = formatArabicDateTime(payload.createdAt || new Date());
    const statusText = payload.manual
      ? "تم الاستلام وقيد المراجعة والتنفيذ"
      : "تم التنفيذ بنجاح وجارٍ المتابعة";

    const text = [
      `⚡ <b>تفعيلات TopSIM | طلب رشق ناجح</b> ⚡`,
      `━━━━━━━━━━━━━━━━━━━━`,
      `🆔 <b>رقم الطلب:</b> <code>${escapeHtml(displayOrderId)}</code>`,
      `🖥 <b>السيرفر:</b> ${escapeHtml(serverLabel)}`,
      `📂 <b>القسم:</b> ${escapeHtml(sectionText)}`,
      `👑 <b>الخدمة:</b> ${escapeHtml(serviceName)}`,
      `📦 <b>الكمية:</b> ${escapeHtml(qtyText)}`,
      `⏱ <b>الوقت المقدر:</b> ${escapeHtml(estimatedTimeLine)}`,
      `💰 <b>التكلفة:</b> ${escapeHtml(costText)}`,
      `👤 <b>العميل:</b> <code>${escapeHtml(maskedCustomer)}</code>`,
      `🔗 <b>الرابط:</b> <code>${escapeHtml(maskedLink)}</code>`,
      `🗓 <b>التاريخ والوقت:</b> ${escapeHtml(dateTimeStr)}`,
      `✅ <b>الحالة:</b> ${escapeHtml(statusText)}`,
      `━━━━━━━━━━━━━━━━━━━━`,
      `🚀 <i>اطلب خدمة رشق الآن عبر البوت</i>`,
    ].join("\n");

    const botUsername = await resolveBotUsername(bot, appContext);
    const reply_markup = botUsername
      ? {
          inline_keyboard: [
            [
              {
                text: "🚀 اطلب خدمة رشق الآن عبر البوت",
                url: `https://t.me/${botUsername}`,
              },
            ],
          ],
        }
      : undefined;

    const activationsChannel = REQUIRED_CHANNELS.find((c) => c.key === "activations") || {
      key: "activations",
      chatId: getTargetActivationsChannel(),
      fallbackChatId: "@TopSiMMM",
    };

    await safeTelegramCall("publishSocialBoostOrderSuccess", () =>
      callWithChannelFallback(activationsChannel, (targetChatId) =>
        bot.sendMessage(targetChatId, text, {
          parse_mode: "HTML",
          disable_web_page_preview: true,
          ...(reply_markup ? { reply_markup } : {}),
        })
      )
    );
    return true;
  } catch (err) {
    warnChannelOnce("publish_smm_err", `Failed to publish SMM order card: ${err?.message || err}`);
    return false;
  }
}

/**
 * Publish a unified TopSIM order notification to ACTIVATIONS_CHANNEL_ID for
 * Telegram Stars, Telegram Premium, and Game/App Top-up orders.
 * Strictly masks customer ID and target, and never leaks real provider names/URLs.
 */
async function publishDigitalOrderSuccess(bot, payload = {}, appContext = null) {
  try {
    const rawOrderId = String(payload.orderId || "").trim();
    if (rawOrderId) {
      if (publishedBoostOrders.has(`dig:${rawOrderId}`)) return false;
      publishedBoostOrders.add(`dig:${rawOrderId}`);
    }

    const displayOrderId = formatBoostOrderDisplayId(rawOrderId);
    const title = scrubPublicProviderText(payload.title || "طلب رقمي ناجح", "طلب رقمي ناجح");
    const sectionLabel = scrubPublicProviderText(payload.sectionLabel || "الخدمات الرقمية", "الخدمات الرقمية");
    const serviceName = scrubPublicProviderText(payload.serviceName || "خدمة رقمية", "خدمة رقمية");
    const qtyLabel = scrubPublicProviderText(payload.quantityLabel || "1", "1");

    const amountRubNum = Number(payload.amountRub ?? 0);
    const usdNum = Number(payload.amountUsd);
    const costText = Number.isFinite(usdNum) && usdNum > 0
      ? `$${usdNum.toFixed(2)}`
      : formatRubInCurrency(amountRubNum, "USD", RUB_PER_USD, { precise: true });

    const maskedCustomer = maskCustomerId(payload.userId);
    const rawTarget = String(payload.target || "").trim();
    let maskedTarget = "—";
    if (rawTarget) {
      if (rawTarget.startsWith("@")) {
        const clean = rawTarget.slice(1);
        maskedTarget = `@${clean.slice(0, Math.min(3, clean.length))}***`;
      } else if (/^\d+$/.test(rawTarget)) {
        maskedTarget = `${rawTarget.slice(0, Math.min(4, rawTarget.length))}***`;
      } else {
        maskedTarget = maskBoostLink(rawTarget);
      }
    }

    const dateTimeStr = formatArabicDateTime(payload.createdAt || new Date());
    const statusText = scrubPublicProviderText(payload.statusText || "تم التنفيذ بنجاح", "تم التنفيذ بنجاح");

    const text = [
      `⚡ <b>تفعيلات TopSIM | ${escapeHtml(title)}</b> ⚡`,
      `━━━━━━━━━━━━━━━━━━━━`,
      `🆔 <b>رقم الطلب:</b> <code>${escapeHtml(displayOrderId)}</code>`,
      `📂 <b>القسم:</b> ${escapeHtml(sectionLabel)}`,
      `👑 <b>الخدمة:</b> ${escapeHtml(serviceName)}`,
      `📦 <b>الكمية/الباقة:</b> ${escapeHtml(qtyLabel)}`,
      `💰 <b>التكلفة:</b> ${escapeHtml(costText)}`,
      `👤 <b>العميل:</b> <code>${escapeHtml(maskedCustomer)}</code>`,
      `🎯 <b>المستهدف:</b> <code>${escapeHtml(maskedTarget)}</code>`,
      `🗓 <b>التاريخ والوقت:</b> ${escapeHtml(dateTimeStr)}`,
      `✅ <b>الحالة:</b> ${escapeHtml(statusText)}`,
      `━━━━━━━━━━━━━━━━━━━━`,
      `🚀 <i>اطلب الآن عبر البوت</i>`,
    ].join("\n");

    const botUsername = await resolveBotUsername(bot, appContext);
    const reply_markup = botUsername
      ? {
          inline_keyboard: [
            [{ text: "🚀 اطلب الآن عبر البوت", url: `https://t.me/${botUsername}` }],
          ],
        }
      : undefined;

    const activationsChannel = REQUIRED_CHANNELS.find((c) => c.key === "activations") || {
      key: "activations",
      chatId: getTargetActivationsChannel(),
      fallbackChatId: "@TopSiMMM",
    };

    await safeTelegramCall("publishDigitalOrderSuccess", () =>
      callWithChannelFallback(activationsChannel, (targetChatId) =>
        bot.sendMessage(targetChatId, text, {
          parse_mode: "HTML",
          disable_web_page_preview: true,
          ...(reply_markup ? { reply_markup } : {}),
        })
      )
    );
    return true;
  } catch (err) {
    warnChannelOnce("publish_digital_err", `Failed to publish digital order card: ${err?.message || err}`);
    return false;
  }
}

function getTargetPaymentsChannel() {
  return PAYMENTS_CHANNEL_ID || "@TobSIM";
}

const publishedPaymentEvents = new Set();

/**
 * Publish real-time financial audit notifications to PAYMENTS_CHANNEL_ID
 * (falling back to ADMIN_ID if PAYMENTS_CHANNEL_ID is not yet set):
 * - kind: "auto_topup" | "manual_topup" | "balance_transfer" | "admin_adjust"
 */
async function publishPaymentEvent(bot, event = {}) {
  try {
    const targetChatId = getTargetPaymentsChannel();
    if (!bot || !targetChatId) return false;

    const kind = String(event.kind || "auto_topup").toLowerCase();
    const eventKey = event.txId ? `${kind}:${String(event.txId)}` : "";
    if (eventKey) {
      if (publishedPaymentEvents.has(eventKey)) return false;
      publishedPaymentEvents.add(eventKey);
      if (publishedPaymentEvents.size > 2000) {
        const first = publishedPaymentEvents.values().next().value;
        if (first) publishedPaymentEvents.delete(first);
      }
    }

    const fmtNum = (val, decimals = 2) => {
      const n = Number(val);
      return Number.isFinite(n) ? n.toFixed(decimals) : "0.00";
    };
    const nowStr = formatArabicDateTime(event.createdAt || new Date());
    const txId = String(event.txId || "—").trim();
    const lines = [];

    if (kind === "balance_transfer") {
      const amountUsdNum = Number(event.amountUsd ?? (Number(event.amountRub || 0) / RUB_PER_USD));
      const amountLine = `$${fmtNum(amountUsdNum)} USD`;
      lines.push(
        "💸 <b>سجل المدفوعات | تحويل رصيد بين مستخدمين</b>",
        "━━━━━━━━━━━━━━━━━━━━",
        `🆔 <b>رقم العملية:</b> <code>${escapeHtml(txId)}</code>`,
        `📤 <b>المرسل:</b> <code>${escapeHtml(event.senderId || "-")}</code>${event.senderName ? ` (${escapeHtml(event.senderName)})` : ""}`,
        `📥 <b>المستلم:</b> <code>${escapeHtml(event.receiverId || "-")}</code>${event.receiverName ? ` (${escapeHtml(event.receiverName)})` : ""}`,
        `💰 <b>المبلغ المحوّل:</b> <b>${escapeHtml(amountLine)}</b>`,
        ...(event.senderBalanceAfter !== undefined ? [`🏦 <b>رصيد المرسل بعد:</b> <code>${escapeHtml(String(event.senderBalanceAfter))}</code>`] : []),
        ...(event.receiverBalanceAfter !== undefined ? [`🏦 <b>رصيد المستلم بعد:</b> <code>${escapeHtml(String(event.receiverBalanceAfter))}</code>`] : []),
        `📡 <b>المصدر:</b> ${escapeHtml(event.source || "داخل البوت")}`,
        `🗓 <b>التاريخ والوقت:</b> ${escapeHtml(nowStr)}`,
        "━━━━━━━━━━━━━━━━━━━━"
      );
    } else if (kind === "manual_topup") {
      const statusMap = {
        pending: "⏳ بانتظار المراجعة",
        approved: "✅ تمت الموافقة والإيداع",
        rejected: "❌ مرفوض",
      };
      const st = statusMap[String(event.status || "pending").toLowerCase()] || escapeHtml(event.status || "قيد المتابعة");
      lines.push(
        "🧾 <b>سجل المدفوعات | شحن يدوي</b>",
        "━━━━━━━━━━━━━━━━━━━━",
        `🆔 <b>رقم العملية:</b> <code>${escapeHtml(txId)}</code>`,
        `👤 <b>العميل:</b> <code>${escapeHtml(event.userId || "-")}</code>${event.userName ? ` (${escapeHtml(event.userName)})` : ""}`,
        `💳 <b>الوسيلة:</b> ${escapeHtml(event.method || "يدوي")}`,
        `💰 <b>المبلغ:</b> <b>$${fmtNum(event.amountUsd)} USD</b>`,
        ...(event.localAmount ? [`🏦 <b>القيمة المحلية:</b> <code>${escapeHtml(String(event.localAmount))} ${escapeHtml(event.localCurrency || "")}</code>`] : []),
        ...(event.reference ? [`🔖 <b>المرجع:</b> <code>${escapeHtml(String(event.reference))}</code>`] : []),
        `📌 <b>الحالة:</b> ${st}`,
        ...(event.adminId ? [`👮 <b>بواسطة المشرف:</b> <code>${escapeHtml(event.adminId)}</code>`] : []),
        `🗓 <b>التاريخ والوقت:</b> ${escapeHtml(nowStr)}`,
        "━━━━━━━━━━━━━━━━━━━━"
      );
    } else if (kind === "admin_adjust") {
      const isAdd = String(event.direction || "add") === "add";
      lines.push(
        isAdd ? "➕ <b>سجل المدفوعات | إضافة رصيد إدارية</b>" : "➖ <b>سجل المدفوعات | خصم رصيد إداري</b>",
        "━━━━━━━━━━━━━━━━━━━━",
        `🆔 <b>رقم العملية:</b> <code>${escapeHtml(txId)}</code>`,
        `👤 <b>العميل:</b> <code>${escapeHtml(event.userId || "-")}</code>${event.userName ? ` (${escapeHtml(event.userName)})` : ""}`,
        `💰 <b>المبلغ:</b> <b>${isAdd ? "+" : "-"}$${fmtNum(event.amountUsd)} USD</b>`,
        ...(event.note ? [`📝 <b>السبب:</b> ${escapeHtml(event.note)}`] : []),
        ...(event.adminId ? [`👮 <b>المشرف:</b> <code>${escapeHtml(event.adminId)}</code>`] : []),
        `🗓 <b>التاريخ والوقت:</b> ${escapeHtml(nowStr)}`,
        "━━━━━━━━━━━━━━━━━━━━"
      );
    } else {
      // auto_topup (Telegram Stars, Crypto Pay, Cryptomus, Jaib/MacroDroid, Kuraimi, Binance)
      lines.push(
        "⚡ <b>سجل المدفوعات | شحن تلقائي ناجح</b>",
        "━━━━━━━━━━━━━━━━━━━━",
        `🆔 <b>رقم العملية:</b> <code>${escapeHtml(txId)}</code>`,
        `👤 <b>العميل:</b> <code>${escapeHtml(event.userId || "-")}</code>${event.userName ? ` (${escapeHtml(event.userName)})` : ""}`,
        `💳 <b>البوابة:</b> ${escapeHtml(event.method || "دفع تلقائي")}`,
        `💰 <b>المبلغ المضاف:</b> <b>$${fmtNum(event.amountUsd)} USD</b>`,
        ...(event.localAmount ? [`🏦 <b>المستلم فعلياً:</b> <code>${escapeHtml(String(event.localAmount))} ${escapeHtml(event.localCurrency || "")}</code>`] : []),
        ...(event.reference ? [`🔖 <b>المرجع / المعرّف:</b> <code>${escapeHtml(String(event.reference))}</code>`] : []),
        ...(event.source ? [`📡 <b>مصدر التحقق:</b> ${escapeHtml(String(event.source))}`] : []),
        `✅ <b>الحالة:</b> تم التحقق وإضافة الرصيد تلقائياً`,
        `🗓 <b>التاريخ والوقت:</b> ${escapeHtml(nowStr)}`,
        "━━━━━━━━━━━━━━━━━━━━"
      );
    }

    const text = lines.join("\n");
    const editChatId = event.editChatId ? String(event.editChatId).trim() : "";
    const editMessageId = Number(event.editMessageId || 0);

    const sentResult = await safeTelegramCall("publishPaymentEvent", async () => {
      if (editChatId && editMessageId > 0) {
        try {
          const edited = await bot.editMessageText(text, {
            chat_id: editChatId,
            message_id: editMessageId,
            parse_mode: "HTML",
            disable_web_page_preview: true,
          });
          return edited && typeof edited === "object"
            ? edited
            : { chat: { id: editChatId }, message_id: editMessageId };
        } catch (editErr) {
          const msg = String(editErr?.message || editErr || "").toLowerCase();
          if (msg.includes("message is not modified")) {
            return { chat: { id: editChatId }, message_id: editMessageId };
          }
          // Fall back to sending a new message only if the original was deleted or cannot be edited
        }
      }
      try {
        return await bot.sendMessage(targetChatId, text, {
          parse_mode: "HTML",
          disable_web_page_preview: true,
          disable_notification: Boolean(event.silent),
        });
      } catch (err) {
        if (isChatNotFoundError(err) && String(targetChatId) !== "@TobSIM") {
          return bot.sendMessage("@TobSIM", text, {
            parse_mode: "HTML",
            disable_web_page_preview: true,
            disable_notification: Boolean(event.silent),
          });
        }
        throw err;
      }
    });

    const resolvedChatId = sentResult?.chat?.id || editChatId || targetChatId;
    const resolvedMessageId = Number(sentResult?.message_id || editMessageId || 0);
    return {
      ok: true,
      chatId: resolvedChatId,
      messageId: resolvedMessageId,
    };
  } catch (err) {
    warnChannelOnce("publish_payment_err", `Failed to publish payment event: ${err?.message || err}`);
    return false;
  }
}

/**
 * Send ONE incoming deposit SMS notification directly to PAYMENTS_CHANNEL_ID (@TobSIM).
 * When the customer verifies the payment, publishPaymentEvent edits this exact message in place.
 */
async function publishIncomingGatewayAlert(bot, info = {}) {
  try {
    const targetChatId = getTargetPaymentsChannel();
    if (!bot || !targetChatId) return null;

    const methodAr = String(info.methodAr || "محفظة جيب").trim();
    const amountLocal = info.amountLocal ?? "0";
    const currency = String(info.currency || "YER").trim();
    const isKuraimi = Boolean(info.isKuraimi);
    const isKuraimiBank = Boolean(info.isKuraimiBank);
    const senderName = String(info.senderName || "").trim();
    const refValue = String(info.refValue || "").trim();

    const refLabel = isKuraimiBank
      ? "👤 اسم المودِع"
      : isKuraimi
        ? "🔖 رقم المرجع / العملية"
        : "📱 رقم المرسل / المرجع";
    const refDisplay = isKuraimiBank
      ? (senderName || refValue || "غير مذكور")
      : (refValue || senderName || "غير مذكور");

    const lines = [
      `📥 <b>وصل إشعار ${escapeHtml(methodAr)} (جاهز للتحقق الفوري)</b>`,
      `💵 <b>المبلغ المستخرج:</b> <code>${escapeHtml(String(amountLocal))} ${escapeHtml(currency)}</code>`,
      `${refLabel}: <code>${escapeHtml(refDisplay)}</code>`,
      ...(isKuraimiBank && senderName && refValue && senderName !== refValue
        ? [`🔖 <b>رقم المرجع:</b> <code>${escapeHtml(refValue)}</code>`]
        : []),
      "✅ فور ضغط العميل «تحقق من الدفع» في التطبيق المصغر سيتم شحن حسابه فوراً.",
    ];

    const text = lines.join("\n");
    const sent = await safeTelegramCall("publishIncomingGatewayAlert", async () => {
      try {
        return await bot.sendMessage(targetChatId, text, {
          parse_mode: "HTML",
          disable_web_page_preview: true,
        });
      } catch (err) {
        if (isChatNotFoundError(err) && String(targetChatId) !== "@TobSIM") {
          return bot.sendMessage("@TobSIM", text, {
            parse_mode: "HTML",
            disable_web_page_preview: true,
          });
        }
        throw err;
      }
    });

    if (!sent) return null;
    return {
      chatId: sent.chat?.id || targetChatId,
      messageId: Number(sent.message_id || 0),
    };
  } catch (err) {
    warnChannelOnce("publish_incoming_gateway_err", `Failed to publish incoming gateway alert: ${err?.message || err}`);
    return null;
  }
}

/**
 * Alert PAYMENTS_CHANNEL_ID (@TobSIM) only when a customer fails verification more than 3 times.
 */
async function publishRepeatedFailedVerifyAlert(bot, info = {}) {
  try {
    const targetChatId = getTargetPaymentsChannel();
    if (!bot || !targetChatId) return false;

    const nowStr = formatArabicDateTime(new Date());
    const userId = String(info.userId || "-").trim();
    const userName = String(info.userName || "").trim();
    const methodAr = String(info.methodAr || "بوابة دفع").trim();
    const amountLocal = info.amountLocal ?? "0";
    const currency = String(info.currency || "YER").trim();
    const reference = String(info.reference || "—").trim();
    const attempts = Number(info.attempts || 4);

    const lines = [
      "⚠️ <b>تنبيه | محاولات تحقق غير مطابقة متكررة</b>",
      "━━━━━━━━━━━━━━━━━━━━",
      `👤 <b>العميل:</b> <code>${escapeHtml(userId)}</code>${userName ? ` (${escapeHtml(userName)})` : ""}`,
      `💳 <b>الوسيلة:</b> ${escapeHtml(methodAr)}`,
      `💵 <b>المبلغ المُدخَل:</b> <code>${escapeHtml(String(amountLocal))} ${escapeHtml(currency)}</code>`,
      `🔖 <b>المرجع / الرقم / الاسم:</b> <code>${escapeHtml(reference)}</code>`,
      `🔁 <b>عدد المحاولات الفاشلة:</b> <code>${escapeHtml(String(attempts))}</code>`,
      `🗓 <b>التاريخ والوقت:</b> ${escapeHtml(nowStr)}`,
      "━━━━━━━━━━━━━━━━━━━━",
      "📌 يُرجى مراجعة الطلب والتأكد من وصول الحوالة أو تواصل العميل.",
    ];

    const text = lines.join("\n");
    await safeTelegramCall("publishRepeatedFailedVerifyAlert", async () => {
      try {
        return await bot.sendMessage(targetChatId, text, {
          parse_mode: "HTML",
          disable_web_page_preview: true,
        });
      } catch (err) {
        if (isChatNotFoundError(err) && String(targetChatId) !== "@TobSIM") {
          return bot.sendMessage("@TobSIM", text, {
            parse_mode: "HTML",
            disable_web_page_preview: true,
          });
        }
        throw err;
      }
    });
    return true;
  } catch (err) {
    warnChannelOnce("publish_failed_verify_err", `Failed to publish repeated failed verify alert: ${err?.message || err}`);
    return false;
  }
}

module.exports = {
  REQUIRED_CHANNELS,
  getTargetActivationsChannel,
  getTargetPaymentsChannel,
  maskPhoneNumber,
  maskCustomerId,
  maskBoostLink,
  formatBoostOrderDisplayId,
  getQuantityUnitAr,
  formatQuantityWithUnitAr,
  formatArabicDateTime,
  scrubPublicProviderText,
  checkAllRequiredChannels,
  checkChannelsBotAdminStatus,
  buildForceJoinPayload,
  ensureUserSubscribed,
  publishActivationSuccess,
  publishSocialBoostOrderSuccess,
  publishDigitalOrderSuccess,
  publishPaymentEvent,
  publishIncomingGatewayAlert,
  publishRepeatedFailedVerifyAlert,
};
