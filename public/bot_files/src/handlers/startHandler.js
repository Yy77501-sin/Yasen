const { ADMIN_ID, LOG_CHANNEL_ID, isAdminUser } = require("../config");
const { getLanguageKeyboard } = require("../keyboards/languageKeyboard");
const { sendMainMenu, sendPersistentHomeBar } = require("../services/profileService");
const { setUserState, getUserState, clearUserState } = require("../services/stateStore");
const { safeTelegramCall } = require("../services/telegramSafe");
const { logBotError } = require("../services/errorLogger");
const { escapeHtml, getDisplayName, getDisplayUsername } = require("../utils/formatters");
const { getUserLang, t } = require("../locales");
const { ensureUserSubscribed } = require("../services/channelService");
const { generateCaptchaPng } = require("../utils/captchaImage");

function generateCaptchaCode() {
  return String(Math.floor(10000 + Math.random() * 90000));
}

async function notifyAdmin(bot, text) {
  if (!ADMIN_ID) {
    return null;
  }

  return safeTelegramCall("notifyAdmin", () =>
    bot.sendMessage(ADMIN_ID, text, {
      parse_mode: "HTML",
      disable_notification: true,
    })
  );
}

async function sendLanguageMenu(bot, chatId, messageId) {
  try {
    const text = [
      "<b>🌐 مرحباً بك في TopSIM | Welcome to TopSIM</b>",
      "━━━━━━━━━━━━━━━━━━━━",
      t("ar", "start_language_prompt"),
    ].join("\n");
    const payload = {
      parse_mode: "HTML",
      reply_markup: getLanguageKeyboard(),
    };

    if (messageId) {
      const edited = await safeTelegramCall("sendLanguageMenu.edit", () =>
        bot.editMessageText(text, {
          chat_id: chatId,
          message_id: messageId,
          ...payload,
        })
      );
      if (edited) {
        return edited;
      }
    }

    return await safeTelegramCall("sendLanguageMenu.send", () => bot.sendMessage(chatId, text, payload));
  } catch (error) {
    logBotError("sendLanguageMenu", error, { chatId, messageId });
    return null;
  }
}

async function sendCaptchaChallenge(bot, chatId, userId, lang = "ar", options = {}) {
  try {
    const existingState = getUserState(userId);
    const pendingPayload = options.pendingPayload !== undefined
      ? options.pendingPayload
      : (existingState?.name === "AWAITING_CAPTCHA" ? existingState.pendingPayload || null : null);
    const captchaCode = generateCaptchaCode();
    const attempts = options.resetAttempts
      ? 0
      : Number(existingState?.name === "AWAITING_CAPTCHA" ? existingState.attempts || 0 : 0);

    setUserState(userId, "AWAITING_CAPTCHA", {
      captchaCode,
      attempts,
      pendingPayload,
      createdAt: Date.now(),
    });

    const isAr = lang === "ar";
    const caption = [
      `<b>${t(lang, "start_captcha_title")}</b>`,
      "━━━━━━━━━━━━━━━━━━━━",
      t(lang, "start_captcha_prompt"),
      "",
      isAr
        ? "✍️ أرسل الأرقام الـ 5 كرسالة نصية الآن:"
        : "✍️ Send the 5 digits as a text message now:",
    ].join("\n");
    const reply_markup = {
      inline_keyboard: [
        [
          {
            text: isAr ? "🔄 تغيير الصورة" : "🔄 New Image",
            callback_data: "captcha:refresh",
          },
        ],
      ],
    };

    if (typeof bot.sendPhoto === "function") {
      try {
        const pngBuffer = generateCaptchaPng(captchaCode);
        const sent = await safeTelegramCall("sendCaptchaChallenge.photo", () =>
          bot.sendPhoto(
            chatId,
            pngBuffer,
            { caption, parse_mode: "HTML", reply_markup },
            { filename: "topsim-captcha.png", contentType: "image/png" }
          )
        );
        if (sent) {
          return sent;
        }
      } catch (imgErr) {
        logBotError("sendCaptchaChallenge.png", imgErr, { chatId, userId });
      }
    }

    // Fallback to text code only if image sending is unavailable
    return await safeTelegramCall("sendCaptchaChallenge.text", () =>
      bot.sendMessage(
        chatId,
        [`<b>${t(lang, "start_captcha_title")}</b>`, "", `${t(lang, "start_captcha_prompt")} <code>${captchaCode}</code>`].join("\n"),
        { parse_mode: "HTML", reply_markup }
      )
    );
  } catch (error) {
    logBotError("sendCaptchaChallenge", error, { chatId, userId });
    return null;
  }
}

async function handleCaptchaRefresh(bot, query, appStore) {
  try {
    const userId = query.from?.id;
    const chatId = query.message?.chat?.id || userId;
    const user = appStore.getOrCreateUser(query.from);
    const lang = getUserLang(user);

    try {
      await bot.answerCallbackQuery(query.id, {
        text: lang === "ar" ? "🔄 تم تحديث صورة التحقق" : "🔄 Captcha image refreshed",
      });
    } catch (_) {}

    await sendCaptchaChallenge(bot, chatId, userId, lang);
    return true;
  } catch (error) {
    logBotError("handleCaptchaRefresh", error, { userId: query.from?.id });
    return false;
  }
}

async function sendVnBuyPayloadPrompt(bot, chatId, payload, lang) {
  const parts = String(payload || "").split("_");
  if (parts.length < 5) {
    return false;
  }
  const serverKey = parts[2];
  const appKey = parts[3];
  const countryId = parts.slice(4).join("_");
  await safeTelegramCall("handleStart.vnBuyPayload", () =>
    bot.sendMessage(
      chatId,
      lang === "ar"
        ? "⚡ تم فتح الطلب من قناة التفعيلات\nاضغط للمتابعة بنفس السيرفر."
        : "⚡ Request opened from activations channel.\nTap to continue with the same server.",
      {
        reply_markup: {
          inline_keyboard: [
            [{ text: lang === "ar" ? "🧩 متابعة الشراء" : "🧩 Continue Purchase", callback_data: `vnm:country:${serverKey}:${appKey}:${countryId}:0` }],
            [{ text: t(lang, "common_back_main"), callback_data: "menu:main" }],
          ],
        },
      }
    )
  );
  return true;
}

/**
 * Enforce the full 3-step onboarding for non-admin users:
 * 1) Explicit language selection
 * 2) Mandatory subscription to the 3 TopSIM channels
 * 3) Security image captcha
 * Returns true if onboarding is complete and the user may proceed.
 */
async function ensureOnboardingComplete(bot, chatId, user, options = {}) {
  if (!user) {
    return false;
  }
  if (isAdminUser(user.userId)) {
    return true;
  }

  const lang = getUserLang(user);

  if (user.isBanned) {
    await safeTelegramCall("ensureOnboardingComplete.banned", () =>
      bot.sendMessage(
        chatId,
        lang === "ar"
          ? "⛔ <b>تم حظر حسابك من استخدام البوت.</b>\nإذا كنت تعتقد أن هذا عن طريق الخطأ تواصل مع الإدارة."
          : "⛔ <b>Your account has been banned from using this bot.</b>",
        { parse_mode: "HTML" }
      )
    );
    return false;
  }

  if (!user.languageSelected) {
    await sendLanguageMenu(bot, chatId, options.messageId);
    return false;
  }

  const joined = await ensureUserSubscribed(bot, chatId, user.userId, {
    lang,
    messageId: options.messageId,
    force: Boolean(options.forceSubCheck),
  });
  if (!joined) {
    return false;
  }

  if (!user.isVerified) {
    await sendCaptchaChallenge(bot, chatId, user.userId, lang, {
      pendingPayload: options.pendingPayload,
    });
    return false;
  }

  return true;
}

async function logRegistration(bot, user) {
  try {
    const text = [
      "<b>=== New Verified User (TopSIM) ===</b>",
      "",
      `👤 ${escapeHtml(getDisplayName(user))}`,
      `🆔 <code>${user.userId}</code>`,
      `🔗 ${escapeHtml(getDisplayUsername(user))}`,
    ].join("\n");

    if (LOG_CHANNEL_ID && Number.isFinite(LOG_CHANNEL_ID)) {
      await safeTelegramCall("logRegistration.channel", () =>
        bot.sendMessage(LOG_CHANNEL_ID, text, {
          parse_mode: "HTML",
          disable_notification: true,
        })
      );
    }

    await notifyAdmin(
      bot,
      ["<b>New Registration</b>", `User: ${escapeHtml(getDisplayName(user))}`, `ID: <code>${user.userId}</code>`].join("\n")
    );
  } catch (error) {
    console.warn("[logRegistration] Non-fatal notification error:", error.message);
  }
}

async function applyReferralReward(bot, user, appStore) {
  try {
    if (!user.invitedBy || user.referralRewarded) {
      return user;
    }

    const referrer = appStore.findUserById(user.invitedBy);
    if (!referrer) {
      return user;
    }

    appStore.addBalance(referrer.userId, 0.2);
    appStore.updateUser(user.userId, { referralRewarded: true });
    appStore.addTransaction({
      type: "referral_reward",
      userId: referrer.userId,
      targetUserId: user.userId,
      amount: 0.2,
      note: "New user captcha completed",
    });

    const refLang = getUserLang(referrer);
    await safeTelegramCall("applyReferralReward.notify", () =>
      bot.sendMessage(referrer.userId, [`<b>=== ${t(refLang, "btn_referral")} ===</b>`, "", t(refLang, "referral_reward_notice")].join("\n"), {
        parse_mode: "HTML",
      })
    );

    return appStore.findUserById(user.userId);
  } catch (error) {
    logBotError("applyReferralReward", error, { userId: user.userId });
    return user;
  }
}

function isBlockedByMaintenance(userId, appStore) {
  if (!appStore || typeof appStore.isMaintenanceMode !== "function") {
    return false;
  }
  if (!appStore.isMaintenanceMode()) {
    return false;
  }
  return !isAdminUser(userId);
}

async function handleStart(bot, msg, appStore) {
  try {
    if (isBlockedByMaintenance(msg.from?.id, appStore)) {
      await safeTelegramCall("handleStart.maintenance", () =>
        bot.sendMessage(msg.chat.id, appStore.getMaintenanceMessage())
      );
      return;
    }

    const rawText = String(msg.text || "");
    const payload = rawText.split(/\s+/)[1] || null;
    const invitedBy = payload && /^\d+$/.test(payload) && Number(payload) !== msg.from.id ? payload : null;
    const user = appStore.getOrCreateUser(msg.from, { invitedBy });
    if (!isAdminUser(user.userId) && user?.isBanned) {
      await safeTelegramCall("handleStart.banned", () =>
        bot.sendMessage(
          msg.chat.id,
          getUserLang(user) === "ar"
            ? "⛔ <b>تم حظر حسابك من استخدام البوت.</b>\nإذا كنت تعتقد أن هذا عن طريق الخطأ تواصل مع الإدارة."
            : "⛔ <b>Your account has been banned from using this bot.</b>",
          { parse_mode: "HTML" }
        )
      );
      return;
    }
    const pendingPayload = payload && payload.startsWith("vn_buy_") ? payload : null;

    const ready = await ensureOnboardingComplete(bot, msg.chat.id, user, {
      pendingPayload,
    });
    if (!ready) {
      return;
    }

    const lang = getUserLang(user);
    if (pendingPayload) {
      const handled = await sendVnBuyPayloadPrompt(bot, msg.chat.id, pendingPayload, lang);
      if (handled) {
        return;
      }
    }

    clearUserState(user.userId);
    await sendPersistentHomeBar(bot, msg.chat.id, lang);
    await sendMainMenu(bot, msg.chat.id, user);
  } catch (error) {
    logBotError("handleStart", error, { userId: msg.from?.id });
  }
}

async function handleLanguageSelection(bot, query, appStore) {
  try {
    const selectedLanguage = query.data === "setlang_en" ? "en" : "ar";
    const userId = query.from?.id;
    const chatId = query.message?.chat?.id || userId;
    const messageId = query.message?.message_id;

    try {
      await bot.answerCallbackQuery(query.id, {
        text: selectedLanguage === "ar" ? "تم اختيار اللغة العربية 🇸🇦" : "English language selected 🇬🇧",
      });
    } catch (_) {}

    const user = appStore.getOrCreateUser(query.from);
    const updatedUser = appStore.updateUser(user.userId, {
      language: selectedLanguage,
      languageSelected: true,
    });

    if (!updatedUser) {
      return;
    }

    if (!isAdminUser(updatedUser.userId)) {
      const joined = await ensureUserSubscribed(bot, chatId, updatedUser.userId, {
        lang: selectedLanguage,
        messageId,
      });
      if (!joined) {
        return;
      }

      if (!updatedUser.isVerified) {
        await sendCaptchaChallenge(bot, chatId, updatedUser.userId, selectedLanguage, {
          resetAttempts: true,
        });
        return;
      }
    }

    clearUserState(user.userId);
    await sendPersistentHomeBar(bot, chatId, selectedLanguage);
    await sendMainMenu(bot, chatId, updatedUser, { messageId });
  } catch (error) {
    logBotError("handleLanguageSelection", error, { userId: query.from?.id });
  }
}

async function handleCaptchaInput(bot, msg, appStore) {
  try {
    const userId = msg.from?.id;
    const state = getUserState(userId);
    const user = appStore.findUserById(userId);

    if (!state || state.name !== "AWAITING_CAPTCHA" || !user) {
      return false;
    }

    const lang = getUserLang(user);
    const submitted = String(msg.text || "").trim().replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));

    if (!submitted || submitted !== String(state.captchaCode || "")) {
      const nextAttempts = Number(state.attempts || 0) + 1;
      setUserState(userId, "AWAITING_CAPTCHA", {
        ...state,
        attempts: nextAttempts,
      });
      await safeTelegramCall("handleCaptchaInput.invalid", () =>
        bot.sendMessage(msg.chat.id, t(lang, "start_captcha_invalid"))
      );
      await sendCaptchaChallenge(bot, msg.chat.id, userId, lang, {
        pendingPayload: state.pendingPayload || null,
      });
      return true;
    }

    const pendingPayload = state.pendingPayload || null;
    let updatedUser = appStore.updateUser(userId, { isVerified: true, languageSelected: true });
    clearUserState(userId);

    await safeTelegramCall("handleCaptchaInput.success", () =>
      bot.sendMessage(msg.chat.id, t(lang, "start_captcha_success"), { parse_mode: "HTML" })
    );

    if (!user.isVerified) {
      await logRegistration(bot, updatedUser);
      updatedUser = await applyReferralReward(bot, updatedUser, appStore);
    }

    if (pendingPayload) {
      const handled = await sendVnBuyPayloadPrompt(bot, msg.chat.id, pendingPayload, lang);
      if (handled) {
        return true;
      }
    }

    await sendPersistentHomeBar(bot, msg.chat.id, lang);
    await sendMainMenu(bot, msg.chat.id, updatedUser);
    return true;
  } catch (error) {
    logBotError("handleCaptchaInput", error, { userId: msg.from?.id });
    return false;
  }
}

module.exports = {
  handleStart,
  handleLanguageSelection,
  handleCaptchaInput,
  handleCaptchaRefresh,
  sendLanguageMenu,
  sendCaptchaChallenge,
  ensureOnboardingComplete,
  notifyAdmin,
  isBlockedByMaintenance,
};
