const {
  ADMIN_ID,
  ACTIVATIONS_CHANNEL_ID,
  OFFICIAL_CHANNEL_ID,
  INSTRUCTIONS_CHANNEL_ID,
  isAdminUser,
} = require("../config");
const { escapeHtml } = require("../utils/formatters");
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
    const priceLabel = payload.priceLabel || `${Number(payload.priceRub || 0)} ₽`;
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

/**
 * Publish a formatted Social Boost (SMM) order notification to ACTIVATIONS_CHANNEL_ID.
 * Strictly displays only public server labels ("سيرفر 1" / "سيرفر 2"), never real provider names.
 */
async function publishSocialBoostOrderSuccess(bot, payload = {}, appContext = null) {
  try {
    const orderId = String(payload.orderId || "").trim();
    if (orderId) {
      if (publishedBoostOrders.has(orderId)) return false;
      publishedBoostOrders.add(orderId);
      if (publishedBoostOrders.size > 5000) {
        const first = publishedBoostOrders.values().next().value;
        publishedBoostOrders.delete(first);
      }
    }

    const serverLabel = escapeHtml(payload.serverLabel || (payload.serverKey === "s1" ? "سيرفر 1" : "سيرفر 2"));
    const platformLabel = escapeHtml(payload.platformLabel || "خدمات التواصل");
    const serviceName = escapeHtml(payload.serviceName || "خدمة رشق");
    const quantity = escapeHtml(String(payload.quantity ?? "—"));
    const amountLabel = escapeHtml(payload.amountLabel || `${Number(payload.amountRub || 0).toFixed(2)} ₽`);
    const estimatedTime = escapeHtml(payload.estimatedTime || "حسب ضغط السيرفر");
    const userId = escapeHtml(String(payload.userId || "0"));
    const cleanUsername = String(payload.username || "").replace(/^@/, "").trim();
    const customerTag = cleanUsername
      ? `<tg-spoiler>${userId}</tg-spoiler> (@${escapeHtml(cleanUsername)})`
      : `<tg-spoiler>${userId}</tg-spoiler>`;
    const createdAt = formatTimestamp(payload.createdAt || new Date());
    const statusText = payload.manual ? "قيد المراجعة والتنفيذ اليدوي ⏳" : "تم استلام الطلب وجارٍ التنفيذ ✅";

    const text = [
      `<b>TopSIM | طلب رشق جديد</b>`,
      `━━━━━━━━━━━━━━━━━━━`,
      `🆔 <b>رقم الطلب:</b> <code>${escapeHtml(orderId || "—")}</code>`,
      `🖥️ <b>السيرفر:</b> ${serverLabel}`,
      `📂 <b>نوع الخدمة:</b> ${platformLabel} — ${serviceName}`,
      `📗 <b>الكمية:</b> <code>${quantity}</code>`,
      `💰 <b>المبلغ:</b> <code>${amountLabel}</code>`,
      `⏱ <b>الوقت المقدر:</b> ${estimatedTime}`,
      `👤 <b>العميل:</b> ${customerTag}`,
      `🕒 <b>الوقت:</b> <code>${createdAt}</code>`,
      `📌 <b>الحالة:</b> ${statusText}`,
      `━━━━━━━━━━━━━━━━━━━`,
    ].join("\n");

    const botUsername = await resolveBotUsername(bot, appContext);
    const reply_markup = botUsername
      ? {
          inline_keyboard: [
            [
              {
                text: "🚀 اطلب خدمة رشق الآن",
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

module.exports = {
  REQUIRED_CHANNELS,
  getTargetActivationsChannel,
  maskPhoneNumber,
  checkAllRequiredChannels,
  checkChannelsBotAdminStatus,
  buildForceJoinPayload,
  ensureUserSubscribed,
  publishActivationSuccess,
  publishSocialBoostOrderSuccess,
};
