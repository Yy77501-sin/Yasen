const { isAdminUser } = require("../config");
const { sendOrEditMessage } = require("./profileService");
const { safeTelegramCall } = require("./telegramSafe");
const { logBotError } = require("./errorLogger");
const { getUserLang } = require("../locales");
const { setUserState, getUserState, clearUserState } = require("./stateStore");
const { escapeHtml, formatRubInCurrency, formatUserBalance, getUserDisplayCurrency, RUB_PER_USD } = require("../utils/formatters");
const { withUserLock } = require("./userLock");
const tgstorex = require("./tgstorexService");
const { publishDigitalOrderSuccess, formatBoostOrderDisplayId } = require("./channelService");

const FRAME = "━━━━━━━━━━━━━━━━━━━";

// Base supplier cost per star in USD (configurable via TGSTOREX_STAR_COST_USD or appStore)
const DEFAULT_STAR_COST_USD = Math.max(0.005, Number(process.env.TGSTOREX_STAR_COST_USD || 0.015));
const STAR_PRESETS = [50, 100, 250, 500, 1000, 2500, 5000];
const MIN_STARS = 50;
const MAX_STARS = 100000;

function getStarsPricing(appStore = null) {
  const svcCfg = appStore?.getServiceSetting ? appStore.getServiceSetting("tg_stars") : {};
  const enabled = svcCfg?.enabled !== false;
  const marginPercent = Math.max(0, Number(svcCfg?.profitMarginPercent ?? process.env.TGSTOREX_PROFIT_MARGIN_PERCENT ?? 25));
  const rubPerUsd = Math.max(1, Number(svcCfg?.exchangeRateRubPerUsd || RUB_PER_USD || 85));
  const liveUnitUsd = Number(tgstorex.getCachedTelegramPrices?.()?.stars?.unitUsd || 0);
  const unitCostUsd = Math.max(0.005, Number(svcCfg?.unitCostUsd || (liveUnitUsd > 0 ? liveUnitUsd : DEFAULT_STAR_COST_USD)));
  const overrides = svcCfg?.overrides && typeof svcCfg.overrides === "object" ? svcCfg.overrides : {};

  const calcPackRub = (qty) => {
    const customOverride = Number(overrides[String(qty)] || 0);
    if (customOverride > 0) return Number(customOverride.toFixed(2));
    const totalUsd = qty * unitCostUsd * (1 + marginPercent / 100);
    return Math.max(1, Number((totalUsd * rubPerUsd).toFixed(2)));
  };

  return { enabled, marginPercent, rubPerUsd, unitCostUsd, overrides, calcPackRub };
}

function normalizeTelegramUsername(raw) {
  const s = String(raw || "")
    .trim()
    .replace(/^https?:\/\/(www\.)?(t\.me|telegram\.me)\//i, "")
    .replace(/^@+/, "")
    .replace(/[/?#].*$/, "")
    .trim();
  if (!/^[a-zA-Z][a-zA-Z0-9_]{3,31}$/.test(s)) return null;
  return s;
}

async function sendTgStarsMenu(bot, chatId, user, options = {}) {
  const lang = getUserLang(user);
  const appStore = options.appStore || null;
  if (tgstorex.isTgstorexConfigured()) {
    await tgstorex.getTelegramPrices().catch(() => {});
  }
  const pricing = getStarsPricing(appStore);

  if (!pricing.enabled) {
    return sendOrEditMessage(
      bot,
      chatId,
      lang === "en"
        ? "⏸️ <b>Telegram Stars service is temporarily paused.</b>"
        : "⏸️ <b>قسم شراء نجوم تيليجرام متوقف مؤقتاً للصيانة.</b>",
      { inline_keyboard: [[{ text: lang === "en" ? "🔙 Back" : "🔙 رجوع", callback_data: "menu:digital_hub" }]] },
      options.messageId,
      "sendTgStarsMenu.disabled"
    );
  }

  const displayCurrency = getUserDisplayCurrency(user);
  const rows = [];
  for (let i = 0; i < STAR_PRESETS.length; i += 2) {
    const pair = STAR_PRESETS.slice(i, i + 2);
    rows.push(
      pair.map((qty) => ({
        text: `⭐ ${qty.toLocaleString("en-US")} — ${formatRubInCurrency(pricing.calcPackRub(qty), displayCurrency, pricing.rubPerUsd)}`,
        callback_data: `stars:pack:${qty}`,
      }))
    );
  }
  rows.push([{ text: lang === "en" ? "✍️ Custom Amount" : "✍️ كمية مخصصة", callback_data: "stars:custom", style: "primary" }]);
  rows.push([{ text: lang === "en" ? "🔙 Back to Digital Hub" : "🔙 رجوع إلى الرشق والخدمات", callback_data: "menu:digital_hub" }]);

  const text = lang === "en"
    ? [
        "⭐ <b>Buy Telegram Stars</b>",
        FRAME,
        "Fast, direct delivery to any Telegram username.",
        "• Delivery: Automated",
        `• Min: <code>${MIN_STARS}</code> | Max: <code>${MAX_STARS.toLocaleString("en-US")}</code>`,
        FRAME,
        "⬇️ Choose a package below:",
      ].join("\n")
    : [
        "⭐ <b>شراء نجوم تيليجرام (Stars)</b>",
        FRAME,
        "تسليم مباشر وفوري إلى أي حساب تيليجرام عبر المعرف (Username).",
        "• نوع التسليم: تلقائي ومضمون",
        `• الحد الأدنى: <code>${MIN_STARS}</code> | الأقصى: <code>${MAX_STARS.toLocaleString("en-US")}</code>`,
        FRAME,
        "⬇️ اختر الباقة المناسبة:",
      ].join("\n");

  return sendOrEditMessage(bot, chatId, text, { inline_keyboard: rows }, options.messageId, "sendTgStarsMenu");
}

async function promptForUsername(bot, chatId, user, quantity, messageId, appStore) {
  const lang = getUserLang(user);
  const pricing = getStarsPricing(appStore);
  const totalRub = pricing.calcPackRub(quantity);
  const totalDisplay = formatRubInCurrency(totalRub, getUserDisplayCurrency(user), pricing.rubPerUsd);
  setUserState(user.userId, "TG_STARS_WAIT_USERNAME", { quantity, totalRub });

  const text = lang === "en"
    ? [
        `⭐ <b>Selected:</b> <code>${quantity.toLocaleString("en-US")}</code> Stars`,
        `💰 <b>Final Price:</b> <code>${escapeHtml(totalDisplay)}</code>`,
        FRAME,
        "Send the target Telegram <b>@username</b> (or t.me link):",
      ].join("\n")
    : [
        `⭐ <b>الكمية المختارة:</b> <code>${quantity.toLocaleString("en-US")}</code> نجمة`,
        `💰 <b>السعر النهائي:</b> <code>${escapeHtml(totalDisplay)}</code>`,
        FRAME,
        "أرسل الآن <b>يوزرنيم حساب تيليجرام</b> المستلم (مثال: <code>@username</code> أو رابط <code>t.me/username</code>):",
      ].join("\n");

  return sendOrEditMessage(
    bot,
    chatId,
    text,
    {
      inline_keyboard: [
        [{ text: lang === "en" ? "🔙 Back" : "🔙 رجوع", callback_data: "service:tg_stars" }],
      ],
    },
    messageId,
    "tgStars.promptUsername"
  );
}

async function handleTgStarsCallback(bot, query, appStore) {
  try {
    const data = String(query.data || "");
    if (data !== "service:tg_stars" && !data.startsWith("stars:")) {
      return false;
    }

    if (!query.__answered) {
      query.__answered = true;
      safeTelegramCall("stars.cb.answer", () => bot.answerCallbackQuery(query.id)).catch(() => {});
    }

    const user = query.__cachedUser || appStore.getOrCreateUser(query.from);
    const chatId = query.message.chat.id;
    const messageId = query.message.message_id;
    const lang = getUserLang(user);

    if (data === "service:tg_stars") {
      clearUserState(user.userId);
      await sendTgStarsMenu(bot, chatId, user, { messageId, appStore });
      return true;
    }

    if (data === "stars:cancel") {
      clearUserState(user.userId);
      await sendTgStarsMenu(bot, chatId, user, { messageId, appStore });
      return true;
    }

    if (data.startsWith("stars:pack:")) {
      const qty = Math.floor(Number(data.split(":")[2] || 0));
      if (!Number.isFinite(qty) || qty < MIN_STARS || qty > MAX_STARS) {
        await sendTgStarsMenu(bot, chatId, user, { messageId, appStore });
        return true;
      }
      await promptForUsername(bot, chatId, user, qty, messageId, appStore);
      return true;
    }

    if (data === "stars:custom") {
      setUserState(user.userId, "TG_STARS_WAIT_QTY");
      await sendOrEditMessage(
        bot,
        chatId,
        lang === "en"
          ? `✍️ Send the number of Stars (${MIN_STARS} – ${MAX_STARS.toLocaleString("en-US")}):`
          : `✍️ أرسل عدد النجوم المطلوب (من <code>${MIN_STARS}</code> إلى <code>${MAX_STARS.toLocaleString("en-US")}</code>):`,
        {
          inline_keyboard: [[{ text: lang === "en" ? "🔙 Back" : "🔙 رجوع", callback_data: "service:tg_stars" }]],
        },
        messageId,
        "tgStars.customPrompt"
      );
      return true;
    }

    if (data === "stars:confirm") {
      await withUserLock(user.userId, async () => {
        const state = getUserState(user.userId);
        if (!state || state.name !== "TG_STARS_CONFIRM") {
          await sendTgStarsMenu(bot, chatId, user, { messageId, appStore });
          return;
        }
        const { quantity, username, totalRub, idempotencyKey } = state;
        const idemKey = idempotencyKey || tgstorex.makeIdempotencyKey(`stars_${user.userId}`);

        if (appStore.hasIdempotencyKey && appStore.hasIdempotencyKey(idemKey)) {
          await safeTelegramCall("stars.dup", () =>
            bot.editMessageText(
              lang === "en"
                ? "⚠️ This order was already submitted. Please check your transaction history."
                : "⚠️ تم إرسال هذا الطلب مسبقاً، يرجى التحقق من سجل عملياتك.",
              {
                chat_id: chatId,
                message_id: messageId,
                reply_markup: { inline_keyboard: [[{ text: lang === "en" ? "🔙 Back" : "🔙 رجوع", callback_data: "menu:digital_hub" }]] },
              }
            )
          );
          clearUserState(user.userId);
          return;
        }

        const fresh = appStore.findUserById(user.userId);
        const curCode = getUserDisplayCurrency(fresh || user);
        const curPricing = getStarsPricing(appStore);
        const requiredDisplay = formatRubInCurrency(totalRub, curCode, curPricing.rubPerUsd);
        if (!fresh || Number(fresh.balance || 0) < Number(totalRub || 0)) {
          await safeTelegramCall("stars.lowBalance", () =>
            bot.editMessageText(
              lang === "en"
                ? `❌ Insufficient balance. Required: <b>${escapeHtml(requiredDisplay)}</b>`
                : `❌ رصيدك غير كافٍ. المطلوب: <b>${escapeHtml(requiredDisplay)}</b>`,
              {
                chat_id: chatId,
                message_id: messageId,
                parse_mode: "HTML",
                reply_markup: {
                  inline_keyboard: [
                    [{ text: lang === "en" ? "💳 Add Funds" : "💳 شحن الرصيد", callback_data: "service:balance_topup", style: "primary" }],
                    [{ text: lang === "en" ? "🔙 Back" : "🔙 رجوع", callback_data: "menu:digital_hub" }],
                  ],
                },
              }
            )
          );
          clearUserState(user.userId);
          return;
        }

        if (!tgstorex.isTgstorexConfigured()) {
          await safeTelegramCall("stars.unconfigured", () =>
            bot.editMessageText(
              lang === "en"
                ? "⚠️ Telegram Stars service is currently unavailable. No funds were deducted."
                : `⚠️ <b>الخدمة غير متاحة مؤقتاً حالياً.</b>\nلم يتم خصم أي مبلغ من رصيدك.${isAdminUser(user.userId) ? "\n\n🔧 <i>للمالك: أضف TGSTOREX_API_KEY في إعدادات Render لتفعيل الخدمة.</i>" : ""}`,
              {
                chat_id: chatId,
                message_id: messageId,
                parse_mode: "HTML",
                reply_markup: { inline_keyboard: [[{ text: lang === "en" ? "🔙 Back" : "🔙 رجوع", callback_data: "menu:digital_hub" }]] },
              }
            )
          );
          clearUserState(user.userId);
          return;
        }

        // Deduct first inside user lock + mark idempotency key + record intermediate "reserved" ledger entry
        const pricing = getStarsPricing(appStore);
        const amountUsd = Number((totalRub / pricing.rubPerUsd).toFixed(2));
        appStore.deductBalance(user.userId, totalRub);
        if (appStore.recordIdempotencyKey) appStore.recordIdempotencyKey(idemKey, { userId: user.userId, type: "tg_stars" });
        const reservedTx = appStore.addTransaction({
          type: "tg_stars_order",
          serviceKey: "tg_stars",
          userId: user.userId,
          target: `@${username}`,
          quantity,
          amount: totalRub,
          amountUsd,
          idempotencyKey: idemKey,
          status: "reserved",
        });

        await safeTelegramCall("stars.processing", () =>
          bot.editMessageText(
            lang === "en"
              ? `⏳ Sending <b>${quantity}</b> Stars to <code>@${escapeHtml(username)}</code>...`
              : `⏳ <b>جاري إرسال ${quantity.toLocaleString("en-US")} نجمة إلى</b> <code>@${escapeHtml(username)}</code>...`,
            { chat_id: chatId, message_id: messageId, parse_mode: "HTML" }
          )
        );

        const orderRes = await tgstorex.buyStarsOrder({
          username,
          quantity,
          idempotencyKey: idemKey,
        });

        clearUserState(user.userId);

        if (!orderRes.ok) {
          // Automatic full refund on failure + mark reserved tx as refunded
          appStore.addBalance(user.userId, totalRub);
          if (reservedTx?.id && typeof appStore.updateTransactionById === "function") {
            appStore.updateTransactionById(reservedTx.id, {
              status: "refunded",
              refundedAt: new Date().toISOString(),
              refundReason: String(orderRes.message || "provider_failed").slice(0, 200),
            });
          }
          await safeTelegramCall("stars.failedRefunded", () =>
            bot.editMessageText(
              lang === "en"
                ? [
                    "❌ <b>Unable to complete Stars order right now</b>",
                    FRAME,
                    escapeHtml(tgstorex.sanitizeTgstorexPublicError(orderRes.message, "Unable to complete request right now. Please try again later.")),
                    "♻️ <b>Full amount has been automatically refunded to your balance.</b>",
                  ].join("\n")
                : [
                    "❌ <b>تعذر تنفيذ طلب النجوم حالياً</b>",
                    FRAME,
                    escapeHtml(tgstorex.sanitizeTgstorexPublicError(orderRes.message)),
                    "♻️ <b>تم إعادة كامل المبلغ إلى رصيدك تلقائياً.</b>",
                  ].join("\n"),
              {
                chat_id: chatId,
                message_id: messageId,
                parse_mode: "HTML",
                reply_markup: { inline_keyboard: [[{ text: lang === "en" ? "🔙 Back to Digital Hub" : "🔙 رجوع إلى الرشق والخدمات", callback_data: "menu:digital_hub" }]] },
              }
            )
          );
          return;
        }

        const supplierCostUsd = orderRes.costUsd > 0 ? orderRes.costUsd : Number((quantity * pricing.unitCostUsd).toFixed(4));
        const profitRub = Math.max(0, Number((totalRub - supplierCostUsd * pricing.rubPerUsd).toFixed(2)));
        appStore.incrementTransactions(user.userId);
        appStore.addProfit(profitRub);

        const completionFields = {
          profitRub,
          supplierCostUsd,
          providerOrderId: String(orderRes.orderId || ""),
          completedAt: new Date().toISOString(),
          status: orderRes.status || "completed",
        };
        const tx = (reservedTx?.id && typeof appStore.updateTransactionById === "function")
          ? appStore.updateTransactionById(reservedTx.id, completionFields)
          : appStore.addTransaction({
            type: "tg_stars_order",
            serviceKey: "tg_stars",
            userId: user.userId,
            target: `@${username}`,
            quantity,
            amount: totalRub,
            amountUsd,
            idempotencyKey: idemKey,
            ...completionFields,
          });

        const dispId = formatBoostOrderDisplayId(tx?.id || orderRes.orderId);
        const after = appStore.findUserById(user.userId);

        publishDigitalOrderSuccess(bot, {
          orderId: tx?.id || orderRes.orderId,
          title: "طلب نجوم تيليجرام ناجح",
          sectionLabel: "نجوم تيليجرام (Stars)",
          serviceName: `إرسال ${quantity.toLocaleString("en-US")} نجمة`,
          quantityLabel: `${quantity.toLocaleString("en-US")} ⭐`,
          amountRub: totalRub,
          amountUsd,
          userId: user.userId,
          target: `@${username}`,
          statusText: "تم التنفيذ بنجاح وجارٍ التسليم",
          createdAt: tx?.createdAt || new Date(),
        }).catch(() => {});

        await safeTelegramCall("stars.success", () =>
          bot.editMessageText(
            lang === "en"
              ? [
                  "✅ <b>Telegram Stars Order Completed!</b>",
                  FRAME,
                  `🆔 <b>Order ID:</b> <code>${escapeHtml(dispId)}</code>`,
                  `⭐ <b>Quantity:</b> <code>${quantity.toLocaleString("en-US")}</code> Stars`,
                  `👤 <b>Recipient:</b> <code>@${escapeHtml(username)}</code>`,
                  `💰 <b>Amount Deducted:</b> <code>${escapeHtml(formatRubInCurrency(totalRub, "USD", pricing.rubPerUsd))}</code>`,
                  `💳 <b>Remaining Balance:</b> <code>${escapeHtml(formatUserBalance(after || user))}</code>`,
                  FRAME,
                  "Thank you for using TopSIM!",
                ].join("\n")
              : [
                  "✅ <b>تم تنفيذ طلب نجوم تيليجرام بنجاح!</b>",
                  FRAME,
                  `🆔 <b>رقم الطلب:</b> <code>${escapeHtml(dispId)}</code>`,
                  `⭐ <b>الكمية:</b> <code>${quantity.toLocaleString("en-US")}</code> نجمة`,
                  `👤 <b>المستلم:</b> <code>@${escapeHtml(username)}</code>`,
                  `💰 <b>المبلغ المخصوم:</b> <code>${escapeHtml(formatRubInCurrency(totalRub, "USD", pricing.rubPerUsd))}</code>`,
                  `💳 <b>الرصيد المتبقي:</b> <code>${escapeHtml(formatUserBalance(after || user))}</code>`,
                  FRAME,
                  "شكراً لاختيارك TopSIM!",
                ].join("\n"),
            {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: {
                inline_keyboard: [
                  [{ text: lang === "en" ? "⭐ Buy More" : "⭐ شراء المزيد", callback_data: "service:tg_stars" }],
                  [{ text: lang === "en" ? "🔙 Back to Digital Hub" : "🔙 رجوع إلى الرشق والخدمات", callback_data: "menu:digital_hub" }],
                ],
              },
            }
          )
        );
      });
      return true;
    }

    return false;
  } catch (err) {
    logBotError("handleTgStarsCallback", err, { userId: query.from?.id, data: query.data });
    return true;
  }
}

async function handleTgStarsTextInput(bot, msg, appStore) {
  try {
    const userId = msg.from?.id;
    const state = getUserState(userId);
    if (!state || (state.name !== "TG_STARS_WAIT_QTY" && state.name !== "TG_STARS_WAIT_USERNAME")) {
      return false;
    }

    const user = appStore.findUserById(userId) || appStore.getOrCreateUser(msg.from);
    const lang = getUserLang(user);
    const text = String(msg.text || "").trim();

    if (/^(cancel|إلغاء|الغاء|رجوع|back)$/i.test(text)) {
      clearUserState(userId);
      await sendTgStarsMenu(bot, msg.chat.id, user, { appStore });
      return true;
    }

    if (state.name === "TG_STARS_WAIT_QTY") {
      const normalized = text.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[^\d]/g, "");
      const qty = Math.floor(Number(normalized));
      if (!normalized || !Number.isFinite(qty) || qty < MIN_STARS || qty > MAX_STARS) {
        await bot.sendMessage(
          msg.chat.id,
          lang === "en"
            ? `⚠️ Please send a valid number of Stars between <code>${MIN_STARS}</code> and <code>${MAX_STARS.toLocaleString("en-US")}</code>.`
            : `⚠️ يرجى إرسال عدد نجوم صحيح بين <code>${MIN_STARS}</code> و <code>${MAX_STARS.toLocaleString("en-US")}</code>.`,
          {
            parse_mode: "HTML",
            reply_markup: { inline_keyboard: [[{ text: lang === "en" ? "🔙 Back" : "🔙 رجوع", callback_data: "service:tg_stars" }]] },
          }
        );
        return true;
      }
      await promptForUsername(bot, msg.chat.id, user, qty, null, appStore);
      return true;
    }

    if (state.name === "TG_STARS_WAIT_USERNAME") {
      const username = normalizeTelegramUsername(text);
      if (!username) {
        await bot.sendMessage(
          msg.chat.id,
          lang === "en"
            ? "⚠️ Please send a valid Telegram username (example: <code>@username</code> or <code>t.me/username</code>)."
            : "⚠️ يرجى إرسال يوزرنيم تيليجرام صحيح (مثال: <code>@username</code> أو <code>t.me/username</code>).",
          {
            parse_mode: "HTML",
            reply_markup: { inline_keyboard: [[{ text: lang === "en" ? "🔙 Back" : "🔙 رجوع", callback_data: "service:tg_stars" }]] },
          }
        );
        return true;
      }

      const quantity = Number(state.quantity || state.data?.quantity || MIN_STARS);
      const pricing = getStarsPricing(appStore);
      const totalRub = pricing.calcPackRub(quantity);
      const idempotencyKey = tgstorex.makeIdempotencyKey(`stars_${userId}`);
      setUserState(userId, "TG_STARS_CONFIRM", { quantity, username, totalRub, idempotencyKey });

      await bot.sendMessage(
        msg.chat.id,
        lang === "en"
          ? [
              "🧾 <b>Confirm Telegram Stars Order</b>",
              FRAME,
              `⭐ <b>Quantity:</b> <code>${quantity.toLocaleString("en-US")}</code> Stars`,
              `👤 <b>Recipient:</b> <code>@${escapeHtml(username)}</code>`,
              `💰 <b>Final Total:</b> <code>${escapeHtml(formatRubInCurrency(totalRub, "USD", pricing.rubPerUsd))}</code>`,
              FRAME,
              "Please verify the username before confirming.",
            ].join("\n")
          : [
              "🧾 <b>تأكيد طلب نجوم تيليجرام</b>",
              FRAME,
              `⭐ <b>الكمية:</b> <code>${quantity.toLocaleString("en-US")}</code> نجمة`,
              `👤 <b>الحساب المستلم:</b> <code>@${escapeHtml(username)}</code>`,
              `💰 <b>الإجمالي النهائي:</b> <code>${escapeHtml(formatRubInCurrency(totalRub, "USD", pricing.rubPerUsd))}</code>`,
              FRAME,
              "تأكد من صحة اليوزرنيم قبل التأكيد.",
            ].join("\n"),
        {
          parse_mode: "HTML",
          reply_markup: {
            inline_keyboard: [
              [{ text: lang === "en" ? "✅ Confirm & Pay" : "✅ تأكيد ودفع الآن", callback_data: "stars:confirm", style: "success" }],
              [{ text: lang === "en" ? "❌ Cancel" : "❌ إلغاء", callback_data: "stars:cancel", style: "danger" }],
            ],
          },
        }
      );
      return true;
    }

    return false;
  } catch (err) {
    logBotError("handleTgStarsTextInput", err, { userId: msg.from?.id });
    return false;
  }
}

module.exports = {
  STAR_PRESETS,
  MIN_STARS,
  MAX_STARS,
  getStarsPricing,
  normalizeTelegramUsername,
  sendTgStarsMenu,
  handleTgStarsCallback,
  handleTgStarsTextInput,
};
