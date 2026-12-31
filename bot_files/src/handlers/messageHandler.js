const fs = require("fs");
const path = require("path");
const { ADMIN_ID, ADMIN_IDS, USERS_EXPORT_PATH, isAdminUser } = require("../config");
const { clearUserState, getUserState, setUserState } = require("../services/stateStore");
const {
  checkSmsProviderBalance,
  checkSmmProviderBalance,
} = require("../services/providerManagementService");
const {
  sendMainMenu,
  sendApiKeyMenu,
  sendTransferHome,
  sendTransferConfirm,
  sendAdminPanel,
  sendServicePricesMenu,
  sendServiceToggleMenu,
} = require("../services/profileService");
const { parseIpAllowlistInput } = require("../services/apiKeyService");
const {
  sendStarsCheckout,
  createCryptoInvoiceForRub,
  sendCryptoInvoiceCheckout,
  createCryptomusPayment,
  sendCryptomusInvoiceCard,
  usdToRub,
} = require("../services/topupService");
const { safeTelegramCall } = require("../services/telegramSafe");
const { logBotError } = require("../services/errorLogger");
const { formatRuble, escapeHtml, getDisplayName, RUB_PER_USD, formatRubInCurrency, getUserUsdBalance, formatUserBalance } = require("../utils/formatters");
const { notifyAdmin, ensureOnboardingComplete, isBlockedByMaintenance } = require("./startHandler");
const { getUserLang } = require("../locales");
const { handleVirtualNumbersTextInput } = require("../services/virtualNumbersFlowService");
const { handleSocialBoostTextInput } = require("../services/serviceMenusService");
const { handleGameTopupTextInput } = require("../services/gameTopupFlowService");
const { handleProAccountsTextInput } = require("../services/proAccountsFlowService");
const { handleTgStarsTextInput } = require("../services/tgStarsFlowService");
const { handleCloudServicesTextInput } = require("../services/cloudServicesFlowService");
const { handleDigitalServicesTextInput } = require("../services/digitalServicesFlowService");
const { handleTemporaryEmailTextInput } = require("../services/tempEmailFlowService");
const { fetchAndCacheSmmServices, normalizeSmmApiUrl, getCachedSmmServiceById } = require("../services/smmCacheService");
const {
  submitGatewayTopupRequest,
  parseGatewaySmsPayload,
  processSmsWebhook,
  getIgnoredReceiverAccounts,
} = require("../services/topupVerificationService");
const { getGatewayMethodConfig } = require("../services/topupService");
const {
  buildJeebAdminHub,
  buildJeebIncomingLogMenu,
  buildKuraimiManageMenu,
  buildKuraimiBankManageMenu,
  buildBinanceManageMenu,
  buildStarsManageMenu,
  buildUserManageCard,
  buildUserSearchResultsMenu,
  buildManualSmmListMenu,
  buildSingleManualSmmMenu,
} = require("../services/adminCommandCenterService");
const {
  CUSTOM_EMOJI_SLOTS,
  isValidCustomEmojiId,
  extractCustomEmojisFromTelegramMessage,
} = require("../services/customEmojiService");

function normalizeApiUrl(raw) {
  let url = String(raw || "").trim();
  url = url.replace(/^[<"'`]+|[>"'`]+$/g, "").trim();
  if (!url) return null;
  if (!/^https?:\/\//i.test(url)) {
    url = "https://" + url;
  }
  try {
    const parsed = new URL(url);
    if (!parsed.hostname || !parsed.hostname.includes(".")) {
      return null;
    }
    return url;
  } catch (_) {
    return null;
  }
}

async function safeSendHtmlOrText(bot, chatId, htmlText, plainFallbackText, options = {}) {
  try {
    return await bot.sendMessage(chatId, htmlText, { parse_mode: "HTML", ...options });
  } catch (err) {
    try {
      const fallback = plainFallbackText || String(htmlText || "").replace(/<[^>]*>/g, "");
      const { parse_mode, ...safeOptions } = options;
      return await bot.sendMessage(chatId, fallback, safeOptions);
    } catch (innerErr) {
      logBotError("safeSendHtmlOrText", innerErr, { chatId });
      return null;
    }
  }
}

async function handleApiSettingsTextInput(bot, msg, appStore) {
  try {
    const userId = msg.from?.id;
    const state = getUserState(userId);
    if (!state || (state.name !== "API_AWAIT_DAILY_LIMIT" && state.name !== "API_AWAIT_IP_ALLOWLIST")) {
      return false;
    }

    const chatId = msg.chat.id;
    const user = appStore.findUserById(userId) || appStore.getOrCreateUser(msg.from);
    const lang = getUserLang(user);
    const rawText = String(msg.text || "").trim();

    if (/^(cancel|إلغاء|الغاء|رجوع|back)$/i.test(rawText)) {
      clearUserState(userId);
      await sendApiKeyMenu(bot, chatId, appStore.findUserById(userId) || user, { appStore });
      return true;
    }

    if (state.name === "API_AWAIT_DAILY_LIMIT") {
      const normalized = rawText
        .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
        .replace(/,/g, ".")
        .replace(/[^\d.]/g, "");
      const value = Number(normalized);
      if (!normalized || !Number.isFinite(value) || value < 0 || value > 100000) {
        await safeSendHtmlOrText(
          bot,
          chatId,
          lang === "en"
            ? "⚠️ Please send a valid non-negative USD amount (<code>0</code> = unlimited, max $100,000).\nSend <code>cancel</code> to go back."
            : "⚠️ يرجى إرسال مبلغ صحيح غير سالب بالدولار (<code>0</code> = غير محدود، الحد الأقصى $100,000).\nأرسل <code>إلغاء</code> للعودة.",
          null,
          {
            reply_markup: {
              inline_keyboard: [[{ text: lang === "en" ? "🔙 Back to API" : "🔙 رجوع إلى API", callback_data: "menu:api_key" }]],
            },
          }
        );
        return true;
      }

      const limitUsd = value === 0 ? 0 : Number(value.toFixed(2));
      const limitRub = limitUsd === 0 ? 0 : Number((limitUsd * RUB_PER_USD).toFixed(2));
      appStore.setUserApiDailyLimit(userId, limitRub);
      clearUserState(userId);
      const updated = appStore.findUserById(userId) || user;
      await safeSendHtmlOrText(
        bot,
        chatId,
        lang === "en"
          ? `✅ Daily API limit updated to: <b>${limitUsd > 0 ? `$${limitUsd.toFixed(2)} USD` : "Unlimited"}</b>`
          : `✅ تم تحديث الحد اليومي لمفتاح API إلى: <b>${limitUsd > 0 ? `$${limitUsd.toFixed(2)} USD` : "غير محدود"}</b>`
      );
      await sendApiKeyMenu(bot, chatId, updated, { appStore });
      return true;
    }

    if (state.name === "API_AWAIT_IP_ALLOWLIST") {
      const parsed = parseIpAllowlistInput(rawText);
      if (!parsed.ok) {
        const msgHtml = parsed.error === "too_many_ips"
          ? (lang === "en"
              ? "⚠️ Maximum 20 IP addresses/CIDR rules allowed."
              : "⚠️ الحد الأقصى المسموح به هو 20 عنوان IP.")
          : (lang === "en"
              ? `⚠️ Invalid IP address(es): <code>${escapeHtml((parsed.invalid || []).slice(0, 5).join(", "))}</code>\nExample: <code>1.2.3.4</code> or <code>1.2.3.0/24</code>\nSend <code>all</code> to allow all IPs.`
              : `⚠️ عنوان IP غير صالح: <code>${escapeHtml((parsed.invalid || []).slice(0, 5).join(", "))}</code>\nمثال: <code>1.2.3.4</code> أو <code>1.2.3.0/24</code>\nأرسل <code>الكل</code> للسماح لجميع العناوين.`);
        await safeSendHtmlOrText(bot, chatId, msgHtml, null, {
          reply_markup: {
            inline_keyboard: [
              [{ text: lang === "en" ? "🔓 Allow All IPs" : "🔓 إزالة القيد (السماح للكل)", callback_data: "api_key:ip_clear" }],
              [{ text: lang === "en" ? "🔙 Back to API" : "🔙 رجوع إلى API", callback_data: "menu:api_key" }],
            ],
          },
        });
        return true;
      }

      appStore.setUserApiAllowedIps(userId, parsed.ips);
      clearUserState(userId);
      const updated = appStore.findUserById(userId) || user;
      await safeSendHtmlOrText(
        bot,
        chatId,
        parsed.ips.length > 0
          ? (lang === "en"
              ? `🛡 IP allowlist updated:\n<code>${escapeHtml(parsed.ips.join(", "))}</code>`
              : `🛡 تم تفعيل تقييد IP بنجاح:\n<code>${escapeHtml(parsed.ips.join(", "))}</code>`)
          : (lang === "en"
              ? "🔓 IP restriction removed. All IPs are now allowed."
              : "🔓 تم إزالة تقييد IP، أصبح المفتاح متاحاً من أي عنوان.")
      );
      await sendApiKeyMenu(bot, chatId, updated, { appStore });
      return true;
    }

    return false;
  } catch (error) {
    logBotError("handleApiSettingsTextInput", error, { userId: msg.from?.id });
    return false;
  }
}

async function exportUsersList(bot, chatId, appStore) {
  try {
    fs.mkdirSync(path.dirname(USERS_EXPORT_PATH), { recursive: true });
    const content = appStore
      .getUsers()
      .map((user) => `${user.userId} | ${user.username || "-"} | ${user.firstName || "-"}`)
      .join("\n");
    fs.writeFileSync(USERS_EXPORT_PATH, content, "utf8");

    await safeTelegramCall("exportUsersList", () =>
      bot.sendDocument(chatId, USERS_EXPORT_PATH, {}, {
        filename: "vaultx-users.txt",
        contentType: "text/plain",
      })
    );
  } catch (error) {
    logBotError("exportUsersList", error, { chatId });
  }
}

async function handleReadyTelegramSearchInput(bot, msg, appStore) {
  try {
    const state = getUserState(msg.from.id);
    if (!state || (state.name !== "TG_READY_SEARCH" && state.name !== "WA_READY_SEARCH")) {
      return false;
    }
    const serviceCode = state.name === "WA_READY_SEARCH" ? "wa" : "tg";
    const text = String(msg.text || "").trim();
    if (text.toLowerCase() === "cancel") {
      clearUserState(msg.from.id);
      const user = appStore.findUserById(msg.from.id) || appStore.getOrCreateUser(msg.from);
      const { sendReadyMenu } = require("../services/telegramReadyService");
      await sendReadyMenu(bot, msg.chat.id, user, 0, { appStore }, serviceCode);
      return true;
    }
    clearUserState(msg.from.id);
    const user = appStore.findUserById(msg.from.id) || appStore.getOrCreateUser(msg.from);
    const { handleReadyServiceSearch } = require("../services/telegramReadyService");
    await handleReadyServiceSearch(bot, msg.chat.id, user, text, serviceCode, appStore);
    return true;
  } catch (error) {
    logBotError("handleReadyTelegramSearchInput", error, { userId: msg.from?.id });
    return false;
  }
}

async function handleTransferInput(bot, msg, appStore) {
  try {
    const state = getUserState(msg.from.id);
    if (!state || state.name !== "AWAITING_TRANSFER_PAYLOAD") {
      return false;
    }

    const sender = appStore.findUserById(msg.from.id) || appStore.getOrCreateUser(msg.from);
    const lang = getUserLang(sender);
    const text = String(msg.text || "").trim();

    if (/^(cancel|إلغاء|الغاء)$/i.test(text)) {
      clearUserState(msg.from.id);
      await safeTelegramCall("handleTransferInput.cancel", () =>
        bot.sendMessage(msg.chat.id, lang === "ar" ? "تم إلغاء عملية التحويل." : "Transfer has been canceled.")
      );
      await sendTransferHome(bot, msg.chat.id, sender);
      return true;
    }

    const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
    if (lines.length !== 2) {
      await safeTelegramCall("handleTransferInput.invalidFormat", () =>
        bot.sendMessage(
          msg.chat.id,
          lang === "ar"
            ? "أرسل البيانات بهذا الشكل:\nالسطر الأول: آيدي المستلم\nالسطر الثاني: المبلغ بالدولار ($)"
            : "Send exactly two lines:\nLine 1: Receiver ID\nLine 2: Amount in USD ($)"
        )
      );
      return true;
    }

    const normalizedId = lines[0].replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
    const normalizedAmt = lines[1].replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/,/g, ".");
    const targetUserId = Number(normalizedId);
    const amount = Number(Number(normalizedAmt).toFixed(2));
    const receiver = appStore.findUserById(targetUserId);

    if (!receiver) {
      await safeTelegramCall("handleTransferInput.receiverMissing", () =>
        bot.sendMessage(msg.chat.id, lang === "ar" ? "هذا الآيدي غير مسجل في البوت." : "This user ID is not registered in the bot.")
      );
      return true;
    }

    if (Number(sender.userId) === Number(receiver.userId)) {
      await safeTelegramCall("handleTransferInput.selfTransfer", () =>
        bot.sendMessage(msg.chat.id, lang === "ar" ? "لا يمكنك التحويل إلى نفسك." : "You cannot transfer to yourself.")
      );
      return true;
    }

    if (!Number.isFinite(amount) || amount < 0.5) {
      await safeTelegramCall("handleTransferInput.invalidAmount", () =>
        bot.sendMessage(msg.chat.id, lang === "ar" ? "المبلغ غير صالح. الحد الأدنى $0.50 USD." : "Invalid amount. Minimum is $0.50 USD.")
      );
      return true;
    }

    if (getUserUsdBalance(sender) + 0.0001 < amount) {
      await safeTelegramCall("handleTransferInput.insufficient", () =>
        bot.sendMessage(msg.chat.id, lang === "ar" ? "رصيدك غير كافٍ." : "Insufficient balance.")
      );
      return true;
    }

    setUserState(sender.userId, "AWAITING_TRANSFER_CONFIRM", {
      targetUserId: receiver.userId,
      amount,
      amountUsd: amount,
    });

    await safeTelegramCall("handleTransferInput.confirmPrompt", () =>
      sendTransferConfirm(bot, msg.chat.id, sender, {
        senderName: getDisplayName(sender, lang),
        receiverName: getDisplayName(receiver, lang),
        receiverId: receiver.userId,
        amount,
        amountUsd: amount,
      })
    );

    return true;
  } catch (error) {
    logBotError("handleTransferInput", error, { userId: msg.from?.id });
    return false;
  }
}
async function handleTopupAmountInput(bot, msg, appStore) {
  try {
    const state = getUserState(msg.from.id);
    if (!state || (
      state.name !== "AWAITING_TOPUP_STARS_AMOUNT"
      && state.name !== "AWAITING_TOPUP_CRYPTO_AMOUNT"
      && state.name !== "AWAITING_TOPUP_CRYPTOMUS_USD"
    )) {
      return false;
    }
    const user = appStore.findUserById(msg.from.id) || appStore.getOrCreateUser(msg.from);
    const lang = getUserLang(user);

    const rawNumText = String(msg.text || "")
      .trim()
      .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
      .replace(/,/g, ".");

    if (/^(cancel|إلغاء|الغاء)$/i.test(rawNumText)) {
      clearUserState(msg.from.id);
      await safeTelegramCall("handleTopupAmountInput.cancel", () =>
        bot.sendMessage(msg.chat.id, lang === "ar" ? "تم إلغاء عملية الشحن." : "Top-up flow cancelled.")
      );
      return true;
    }

    if (!/^\d+(\.\d+)?$/.test(rawNumText)) {
      await safeTelegramCall("handleTopupAmountInput.invalidText", () =>
        bot.sendMessage(msg.chat.id, lang === "ar" ? "❌ أدخل رقماً صحيحاً للمبلغ بالدولار ($)." : "❌ Enter a valid numeric USD amount.")
      );
      return true;
    }

    const enteredAmount = Number(rawNumText);
    if (!Number.isFinite(enteredAmount) || enteredAmount <= 0) {
      await safeTelegramCall("handleTopupAmountInput.invalidAmount", () =>
        bot.sendMessage(msg.chat.id, lang === "ar" ? "❌ يجب أن يكون المبلغ أكبر من صفر." : "❌ Amount must be greater than zero.")
      );
      return true;
    }

    if (state.name === "AWAITING_TOPUP_STARS_AMOUNT") {
      if (enteredAmount < 0.5) {
        await safeTelegramCall("handleTopupAmountInput.minStars", () =>
          bot.sendMessage(msg.chat.id, lang === "ar" ? "❌ الحد الأدنى للشحن بالنجوم هو $0.50 USD." : "❌ Minimum Stars top-up is $0.50 USD.")
        );
        return true;
      }
      clearUserState(msg.from.id);
      await sendStarsCheckout(bot, msg.chat.id, enteredAmount, lang, appStore);
      return true;
    }

    if (state.name === "AWAITING_TOPUP_CRYPTOMUS_USD") {
      const amountUsd = Number(enteredAmount.toFixed(2));
      const invoice = await createCryptomusPayment(amountUsd, msg.from.id);
      clearUserState(msg.from.id);

      appStore.addTransaction({
        type: "topup_cryptomus_pending",
        userId: msg.from.id,
        amountUsd,
        amount: usdToRub(amountUsd),
        cryptomusOrderId: invoice.orderId,
        cryptomusInvoiceId: invoice.invoiceId,
        method: "Cryptomus Hosted Checkout",
        serviceKey: "balance_topup",
        status: "pending",
      });

      await sendCryptomusInvoiceCard(bot, msg.chat.id, {
        amountUsd,
        payUrl: invoice.payUrl,
      }, { lang });
      return true;
    }

    const asset = String(state.asset || "").toUpperCase();
    if (!asset) {
      clearUserState(msg.from.id);
      await safeTelegramCall("handleTopupAmountInput.missingAsset", () =>
        bot.sendMessage(msg.chat.id, lang === "ar" ? "❌ لم يتم تحديد العملة." : "❌ Currency is not selected.")
      );
      return true;
    }

    if (enteredAmount < 0.5) {
      await safeTelegramCall("handleTopupAmountInput.minCrypto", () =>
        bot.sendMessage(msg.chat.id, lang === "ar" ? "❌ الحد الأدنى للشحن هو $0.50 USD." : "❌ Minimum top-up is $0.50 USD.")
      );
      return true;
    }

    const amountUsd = Number(enteredAmount.toFixed(2));
    const amountRub = Number((amountUsd * RUB_PER_USD).toFixed(2));
    const invoice = await createCryptoInvoiceForRub(msg.from.id, amountRub, asset);
    clearUserState(msg.from.id);

    appStore.addTransaction({
      type: "topup_crypto_pending",
      userId: msg.from.id,
      amount: amountRub,
      amountUsd,
      cryptoAsset: invoice.asset,
      cryptoAssetAmount: invoice.amountAsset,
      cryptoInvoiceId: invoice.invoiceId,
      method: `Crypto Pay (${invoice.asset})`,
      serviceKey: "balance_topup",
      status: "pending",
      payload: invoice.payload,
    });

    await sendCryptoInvoiceCheckout(bot, msg.chat.id, {
      amountUsd,
      amountRub,
      amountAsset: invoice.amountAsset,
      asset: invoice.asset,
      payUrl: invoice.payUrl,
    }, { lang });

    return true;
  } catch (error) {
    logBotError("handleTopupAmountInput", error, { userId: msg.from?.id });
    const user = appStore.findUserById(msg.from.id) || appStore.getOrCreateUser(msg.from);
    const lang = getUserLang(user);
    const reason = String(error?.message || "");
    await safeTelegramCall("handleTopupAmountInput.replyError", () =>
      bot.sendMessage(
        msg.chat.id,
        lang === "ar"
          ? `تعذر إنشاء الفاتورة حالياً.${reason ? `\nسبب تقني: ${reason}` : ""}`
          : `Unable to create invoice right now.${reason ? `\nTechnical reason: ${reason}` : ""}`
      )
    );
    return false;
  }
}

async function handleCustomServiceRequest(bot, msg, appStore) {
  try {
    const state = getUserState(msg.from.id);
    if (!state || state.name !== "AWAITING_CUSTOM_SERVICE") {
      return false;
    }

    clearUserState(msg.from.id);
    const user = appStore?.findUserById ? appStore.findUserById(msg.from.id) : null;
    const lang = getUserLang(user);

    await notifyAdmin(
      bot,
      [
        "<b>طلب خدمة خاصة</b>",
        `آيدي العميل: <code>${msg.from.id}</code>`,
        `المعرف: ${msg.from.username ? `@${escapeHtml(msg.from.username)}` : "غير محدد"}`,
        "",
        escapeHtml(msg.text),
      ].join("\n")
    );

    await safeTelegramCall("handleCustomServiceRequest.confirm", () =>
      bot.sendMessage(
        msg.chat.id,
        lang === "en"
          ? "✅ Your request has been sent to our team successfully. Please wait while we review it and reach out to you."
          : "✅ تم إرسال طلبك إلى الإدارة بنجاح. يرجى الانتظار لحين مراجعة طلبك والتواصل معك."
      )
    );

    return true;
  } catch (error) {
    logBotError("handleCustomServiceRequest", error, { userId: msg.from?.id });
    return false;
  }
}

async function handleGiftCodeInput(bot, msg, appStore) {
  try {
    const state = getUserState(msg.from.id);
    if (!state || state.name !== "ACCOUNT_AWAIT_GIFT_CODE") {
      return false;
    }

    const user = appStore.findUserById(msg.from.id) || appStore.getOrCreateUser(msg.from);
    const lang = getUserLang(user);
    const code = String(msg.text || "").trim();

    if (!code) {
      await safeTelegramCall("handleGiftCodeInput.empty", () =>
        bot.sendMessage(msg.chat.id, lang === "ar" ? "أرسل كود الهدية بشكل صحيح." : "Please send a valid gift code.")
      );
      return true;
    }

    const result = appStore.redeemGiftCode(user.userId, code);
    if (!result.ok) {
      const reasonMapAr = {
        USER_NOT_FOUND: "المستخدم غير موجود.",
        INVALID_CODE: "الكود غير صالح.",
        NOT_FOUND: "الكود غير موجود أو منتهي.",
        ALREADY_REDEEMED: "تم استخدام هذا الكود سابقاً.",
        EXHAUSTED: "انتهت مرات استخدام هذا الكود.",
        INVALID_AMOUNT: "الكود غير صالح حالياً.",
      };
      const reasonMapEn = {
        USER_NOT_FOUND: "User not found.",
        INVALID_CODE: "Invalid code.",
        NOT_FOUND: "Code not found or expired.",
        ALREADY_REDEEMED: "This code was already redeemed.",
        EXHAUSTED: "Code usage limit reached.",
        INVALID_AMOUNT: "Code is invalid right now.",
      };

      await safeTelegramCall("handleGiftCodeInput.failed", () =>
        bot.sendMessage(
          msg.chat.id,
          lang === "ar" ? reasonMapAr[result.reason] || "تعذر استرداد الكود." : reasonMapEn[result.reason] || "Failed to redeem code."
        )
      );
      return true;
    }

    clearUserState(user.userId);
    const updatedUser = appStore.findUserById(user.userId) || user;

    const addedUsd = formatRubInCurrency(result.amount, "USD", RUB_PER_USD);
    const balUsd = formatUserBalance(updatedUser);

    await safeTelegramCall("handleGiftCodeInput.success", () =>
      bot.sendMessage(
        msg.chat.id,
        lang === "ar"
          ? `✅ تم استرداد الكود ${result.code} وإضافة ${addedUsd} USD إلى رصيدك.\n💰 رصيدك الحالي: ${balUsd} USD`
          : `✅ Code ${result.code} redeemed successfully. ${addedUsd} USD added.\n💰 Current balance: ${balUsd} USD`
      )
    );
    return true;
  } catch (error) {
    logBotError("handleGiftCodeInput", error, { userId: msg.from?.id });
    return false;
  }
}
async function handleAdminState(bot, msg, appStore) {
  try {
    const state = getUserState(msg.from.id);
    const isAdmin = (Array.isArray(ADMIN_IDS) && ADMIN_IDS.includes(Number(msg.from.id))) || msg.from.id === ADMIN_ID;
    if (!state || !isAdmin) {
      return false;
    }
    const adminLang = getUserLang(appStore.findUserById(msg.from.id));

    const textTrim = String(msg.text || "").trim();
    if (textTrim.toLowerCase() === "cancel" || textTrim === "الغاء" || textTrim === "إلغاء") {
      clearUserState(msg.from.id);
      await safeTelegramCall("handleAdminState.cancel", () => bot.sendMessage(msg.chat.id, "❌ تم إلغاء العملية."));
      await sendAdminPanel(bot, msg.chat.id, { lang: adminLang, appStore });
      return true;
    }

    if (state.name === "ADMIN_ACC_ENTRY") {
      const kind = String(state.kind || "expense");
      const normalized = textTrim.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
      const parts = normalized.split(/\s+/);
      const amountUsd = Number(parts[0]);
      if (!Number.isFinite(amountUsd) || amountUsd < 0 || (kind !== "opening" && amountUsd <= 0)) {
        await safeTelegramCall("handleAdminState.accInvalidAmt", () =>
          bot.sendMessage(msg.chat.id, "⚠️ المبلغ غير صالح. مثال: <code>15 jeeb وصف العملية</code>", { parse_mode: "HTML" })
        );
        return true;
      }
      const accountKey = parts[1] || "cash_other";
      let supplierKey = null;
      let note = "";
      if (kind === "supplier_fund") {
        supplierKey = parts[2] && parts[2] !== "auto" ? parts[2] : null;
        note = parts.slice(3).join(" ");
      } else {
        note = parts.slice(2).join(" ");
      }

      try {
        const acc = require("../services/accountingService").getAccountingService();
        acc.syncFromAppStore(appStore);
        acc.addManualEntry({
          kind,
          accountKey,
          supplierKey,
          amountUsd,
          note: note || `قيد يدوي (${kind})`,
          createdBy: msg.from.id,
        });
        clearUserState(msg.from.id);
        const menu = acc.buildAccountingHubMessage(appStore, "all");
        await safeTelegramCall("handleAdminState.accDone", () =>
          bot.sendMessage(msg.chat.id, `✅ تم تسجيل القيد بنجاح (<b>$${amountUsd.toFixed(2)}</b> — <code>${escapeHtml(accountKey)}</code>).`, { parse_mode: "HTML" })
        );
        await safeTelegramCall("handleAdminState.accHub", () =>
          bot.sendMessage(msg.chat.id, menu.text, { parse_mode: "HTML", reply_markup: menu.keyboard })
        );
      } catch (err) {
        await safeTelegramCall("handleAdminState.accErr", () =>
          bot.sendMessage(msg.chat.id, `❌ خطأ: ${escapeHtml(err.message)}`, { parse_mode: "HTML" })
        );
      }
      return true;
    }

    if (state.name === "AWAITING_ADD_BALANCE_ID") {
      const targetUserId = Number(msg.text.trim());
      const target = appStore.findUserById(targetUserId);

      if (!target) {
        await safeTelegramCall("handleAdminState.addBalanceUserMissing", () =>
          bot.sendMessage(msg.chat.id, "❌ المستخدم غير موجود. تأكد من كتابة الآيدي الصحيح أو أرسل Cancel للإلغاء.")
        );
        return true;
      }

      setUserState(msg.from.id, "AWAITING_ADD_BALANCE_AMOUNT", { targetUserId });
      await safeTelegramCall("handleAdminState.askAddAmount", () =>
        bot.sendMessage(msg.chat.id, "💵 أرسل المبلغ بالروبل الذي تريد إضافته الآن:")
      );
      return true;
    }

    if (state.name === "AWAITING_ADD_BALANCE_AMOUNT") {
      const target = appStore.findUserById(state.targetUserId);
      const amount = Number(String(msg.text || "").trim().replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))));
      if (!target || !Number.isFinite(amount) || amount <= 0) {
        await safeTelegramCall("handleAdminState.invalidAddAmount", () =>
          bot.sendMessage(msg.chat.id, "⚠️ مبلغ غير صالح. أرسل رقماً موجباً بالروبل (مثال: 100):")
        );
        return true;
      }

      appStore.addBalance(target.userId, amount);
      appStore.addTransaction({
        type: "admin_add_balance",
        userId: msg.from.id,
        targetUserId: target.userId,
        amount,
      });
      const returnToCard = Boolean(state.returnToCard);
      const retFilter = state.filter || "all";
      const retPage = state.page || 0;
      clearUserState(msg.from.id);
      await safeTelegramCall("handleAdminState.addDone", () =>
        bot.sendMessage(msg.chat.id, `✅ تمت إضافة ${formatRuble(amount)} روبل إلى رصيد العميل <code>${target.userId}</code> بنجاح.`, {
          parse_mode: "HTML",
        })
      );
      const targetLang = getUserLang(target);
      const targetCreditedUsd = formatRubInCurrency(amount, "USD", RUB_PER_USD);
      await safeTelegramCall("handleAdminState.addNotifyUser", () =>
        bot.sendMessage(
          target.userId,
          targetLang === "en"
            ? `💳 Your balance was topped up by <b>${targetCreditedUsd} USD</b> by administration.`
            : `💳 تم شحن رصيدك بـ <b>${targetCreditedUsd} USD</b> من الإدارة.`,
          {
            parse_mode: "HTML",
          }
        )
      );
      if (returnToCard) {
        const card = buildUserManageCard(appStore, target.userId, retFilter, retPage);
        await safeSendHtmlOrText(bot, msg.chat.id, card.text, card.text, { reply_markup: card.keyboard });
      } else {
        await sendAdminPanel(bot, msg.chat.id, { lang: adminLang, appStore });
      }
      return true;
    }

    if (state.name === "ADMIN_AWAITING_MY_BALANCE_AMOUNT") {
      const amount = Number(msg.text.trim());
      if (!Number.isFinite(amount) || amount <= 0) {
        await safeTelegramCall("handleAdminState.invalidMyAmount", () =>
          bot.sendMessage(msg.chat.id, "⚠️ يرجى إدخال مبلغ صحيح بالروبل (مثال: 500 أو 1000).")
        );
        return true;
      }

      appStore.addBalance(ADMIN_ID, amount);
      appStore.addTransaction({
        type: "admin_self_charge",
        userId: ADMIN_ID,
        targetUserId: ADMIN_ID,
        amount,
        createdAt: new Date().toISOString(),
      });

      const adminUser = appStore.findUserById(ADMIN_ID);
      const newBal = adminUser ? formatRuble(adminUser.balance || 0) : formatRuble(amount);

      clearUserState(msg.from.id);
      await safeTelegramCall("handleAdminState.myBalanceDone", () =>
        bot.sendMessage(
          msg.chat.id,
          `✅ <b>تم شحن رصيدك بنجاح!</b>\n\n💰 المبلغ المضاف: <b>${formatRuble(amount)} ₽</b>\n💳 رصيدك الحالي الآن: <b>${newBal} ₽</b>\n\n💡 يمكنك الآن تحويل الرصيد للمشترين من قسم (تحويل الرصيد) أو استخدامه مباشرة.`,
          { parse_mode: "HTML" }
        )
      );
      await sendAdminPanel(bot, msg.chat.id, { lang: adminLang });
      return true;
    }

    if (state.name === "ADMIN_AWAITING_DEDUCT_BALANCE_USER") {
      const targetUserId = Number(msg.text.trim());
      const target = appStore.findUserById(targetUserId);
      if (!target) {
        await safeTelegramCall("handleAdminState.deductUserMissing", () =>
          bot.sendMessage(msg.chat.id, "❌ المستخدم غير موجود. تأكد من الآيدي أو أرسل Cancel للإلغاء.")
        );
        return true;
      }
      setUserState(msg.from.id, "ADMIN_AWAITING_DEDUCT_BALANCE_AMOUNT", { targetUserId });
      await safeTelegramCall("handleAdminState.askDeductAmount", () =>
        bot.sendMessage(msg.chat.id, "➖ أرسل المبلغ بالروبل المطلوب خصمه الآن:")
      );
      return true;
    }

    if (state.name === "ADMIN_AWAITING_DEDUCT_BALANCE_AMOUNT") {
      const target = appStore.findUserById(state.targetUserId);
      const amount = Number(String(msg.text || "").trim().replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))));
      if (!target || !Number.isFinite(amount) || amount <= 0) {
        await safeTelegramCall("handleAdminState.invalidDeductAmount", () =>
          bot.sendMessage(msg.chat.id, "⚠️ مبلغ غير صالح. أرسل رقماً موجباً بالروبل (مثال: 50):")
        );
        return true;
      }

      appStore.deductBalance(target.userId, amount);
      appStore.addTransaction({
        type: "admin_deduct_balance",
        userId: msg.from.id,
        targetUserId: target.userId,
        amount,
      });
      const returnToCard = Boolean(state.returnToCard);
      const retFilter = state.filter || "all";
      const retPage = state.page || 0;
      clearUserState(msg.from.id);
      await safeTelegramCall("handleAdminState.deductDone", () =>
        bot.sendMessage(msg.chat.id, `✅ تم خصم ${formatRuble(amount)} روبل من رصيد العميل <code>${target.userId}</code> بنجاح.`, {
          parse_mode: "HTML",
        })
      );
      const targetLang = getUserLang(target);
      const targetDeductedUsd = formatRubInCurrency(amount, "USD", RUB_PER_USD);
      await safeTelegramCall("handleAdminState.deductNotifyUser", () =>
        bot.sendMessage(
          target.userId,
          targetLang === "en"
            ? `💸 <b>${targetDeductedUsd} USD</b> was deducted from your balance by administration.`
            : `💸 تم خصم <b>${targetDeductedUsd} USD</b> من رصيدك من قبل الإدارة.`,
          {
            parse_mode: "HTML",
          }
        )
      );
      if (returnToCard) {
        const card = buildUserManageCard(appStore, target.userId, retFilter, retPage);
        await safeSendHtmlOrText(bot, msg.chat.id, card.text, card.text, { reply_markup: card.keyboard });
      } else {
        await sendAdminPanel(bot, msg.chat.id, { lang: adminLang, appStore });
      }
      return true;
    }

    if (state.name === "ADMIN_AWAITING_USER_CHAT") {
      const target = appStore.findUserById(state.targetUserId);
      const retFilter = state.filter || "all";
      const retPage = state.page || 0;
      if (!target) {
        clearUserState(msg.from.id);
        await safeTelegramCall("handleAdminState.chatUserMissing", () =>
          bot.sendMessage(msg.chat.id, "❌ العميل غير موجود.")
        );
        return true;
      }
      const chatMessage = String(msg.text || "").trim();
      if (!chatMessage) {
        await safeTelegramCall("handleAdminState.chatEmpty", () =>
          bot.sendMessage(msg.chat.id, "⚠️ أرسل نص الرسالة المطلوب إرسالها للعميل أو اكتب Cancel للإلغاء.")
        );
        return true;
      }
      const targetLang = getUserLang(target);
      const delivered = await safeTelegramCall("handleAdminState.chatDeliver", () =>
        bot.sendMessage(
          target.userId,
          targetLang === "ar"
            ? `💬 <b>رسالة من إدارة TopSIM:</b>\n━━━━━━━━━━━━━━━━━━━\n${escapeHtml(chatMessage)}`
            : `💬 <b>Message from TopSIM Support:</b>\n━━━━━━━━━━━━━━━━━━━\n${escapeHtml(chatMessage)}`,
          {
            parse_mode: "HTML",
            reply_markup: {
              inline_keyboard: [
                [{ text: targetLang === "ar" ? "↩️ الرد على الإدارة" : "↩️ Reply to Support", callback_data: "support:reply_admin" }],
              ],
            },
          }
        )
      );
      clearUserState(msg.from.id);
      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        delivered
          ? `✅ <b>تم إرسال رسالتك إلى العميل</b> ${escapeHtml(target.firstName || target.username || String(target.userId))} (<code>${target.userId}</code>) بنجاح!`
          : `⚠️ تعذر توصيل الرسالة للعميل (<code>${target.userId}</code>) — ربما قام بحظر البوت.`,
        "تم إرسال الرسالة.",
        {
          reply_markup: {
            inline_keyboard: [
              [
                { text: "💬 إرسال رسالة أخرى", callback_data: `admin:u_chat:${target.userId}:${retFilter}:${retPage}`, style: "primary" },
                { text: "👤 العودة لبطاقة العميل", callback_data: `admin:user_card:${target.userId}:${retFilter}:${retPage}` },
              ],
              [{ text: "📋 قائمة العملاء", callback_data: `admin:users_list:${retFilter}:${retPage}` }],
            ],
          },
        }
      );
      return true;
    }

    if (state.name === "ADMIN_AWAITING_BROADCAST") {
      let successCount = 0;
      for (const user of appStore.getUsers()) {
        const result = await safeTelegramCall("handleAdminState.broadcastSend", () => bot.sendMessage(user.userId, msg.text));
        if (result) {
          successCount += 1;
        }
      }

      clearUserState(msg.from.id);
      await safeTelegramCall("handleAdminState.broadcastDone", () =>
        bot.sendMessage(msg.chat.id, `📢 تم إرسال الإذاعة إلى ${successCount} مستخدم.`)
      );
      await sendAdminPanel(bot, msg.chat.id, { lang: adminLang, appStore });
      return true;
    }

    if (state.name === "ADMIN_AWAITING_SERVICE_PRICE") {
      const amount = Number(msg.text.trim());
      if (!Number.isFinite(amount) || amount < 0) {
        await safeTelegramCall("handleAdminState.invalidServicePrice", () =>
          bot.sendMessage(msg.chat.id, "⚠️ السعر غير صالح.")
        );
        return true;
      }

      appStore.updateServicePrice(state.serviceKey, amount);
      clearUserState(msg.from.id);
      await safeTelegramCall("handleAdminState.servicePriceDone", () =>
        bot.sendMessage(msg.chat.id, "✅ تم تحديث السعر بنجاح.")
      );
      await sendServicePricesMenu(bot, msg.chat.id, appStore.getServices());
      return true;
    }

    if (state.name === "ADMIN_AWAITING_UPLOAD_DATA") {
      clearUserState(msg.from.id);
      await safeTelegramCall("handleAdminState.uploadDone", () =>
        bot.sendMessage(msg.chat.id, "✅ تم استلام البيانات بنجاح.")
      );
      await sendAdminPanel(bot, msg.chat.id, { lang: adminLang, appStore });
      return true;
    }

    if (state.name === "ADMIN_TEMP_EMAIL_UPLOAD_INPUT") {
      const lang = adminLang;
      const sku = String(state.sku || "");
      const lines = String(msg.text || "").split("\n").map((line) => line.trim()).filter(Boolean);

      if (lines.length < 2) {
        await safeTelegramCall("handleAdminState.tempEmailUpload.invalidFormat", () =>
          bot.sendMessage(
            msg.chat.id,
            lang === "ar"
              ? "صيغة غير صحيحة. أرسل سطرين:\nالسطر الأول: الإيميل/اسم الحساب\nالسطر الثاني: كلمة المرور/الرمز"
              : "Invalid format. Send two lines:\nLine 1: email/account\nLine 2: password/code"
          )
        );
        return true;
      }

      const email = lines[0];
      const password = lines[1];
      if (!email || !password) {
        await safeTelegramCall("handleAdminState.tempEmailUpload.emptyValues", () =>
          bot.sendMessage(msg.chat.id, lang === "ar" ? "القيم المطلوبة غير مكتملة." : "Required values are missing.")
        );
        return true;
      }

      const saved = appStore.addTemporaryEmailAccount(sku, email, password, msg.from.id);
      clearUserState(msg.from.id);
      await safeTelegramCall("handleAdminState.tempEmailUpload.saved", () =>
        bot.sendMessage(
          msg.chat.id,
          lang === "ar"
            ? `✅ تم حفظ الحساب بنجاح.\n📧 ${saved.email}\n🆔 SKU: ${sku}`
            : `✅ Account saved successfully.\n📧 ${saved.email}\n🆔 SKU: ${sku}`
        )
      );
      await sendAdminPanel(bot, msg.chat.id, { lang: adminLang });
      return true;
    }

    // --- Jaib Wallet & MacroDroid Admin States ---
    if (state.name === "ADMIN_JEEB_SET_ACCOUNT") {
      if (!textTrim) return true;
      appStore.updateJeebSettings({ accountId: textTrim });
      clearUserState(msg.from.id);
      const menu = buildJeebAdminHub(appStore);
      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `✅ تم تحديث حساب محفظة جيب إلى: <code>${escapeHtml(textTrim)}</code>\n\n${menu.text}`,
        "✅ تم تحديث حساب محفظة جيب.",
        { reply_markup: menu.keyboard }
      );
      return true;
    }

    if (state.name === "ADMIN_JEEB_SET_NAME") {
      const nextName = textTrim === "-" ? "" : textTrim;
      appStore.updateJeebSettings({ accountName: nextName });
      clearUserState(msg.from.id);
      const menu = buildJeebAdminHub(appStore);
      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `✅ تم تحديث اسم المستلم.\n\n${menu.text}`,
        "✅ تم تحديث اسم المستلم.",
        { reply_markup: menu.keyboard }
      );
      return true;
    }

    if (state.name === "ADMIN_JEEB_SET_RATE") {
      const rate = Number(textTrim.replace(/,/g, ""));
      if (!Number.isFinite(rate) || rate < 1) {
        await safeSendHtmlOrText(bot, msg.chat.id, "⚠️ أدخل رقماً صحيحاً أكبر من 1 (مثال: <code>535</code>):", "⚠️ أدخل رقماً صحيحاً.");
        return true;
      }
      appStore.updateJeebSettings({ yerPerUsd: rate });
      clearUserState(msg.from.id);
      const menu = buildJeebAdminHub(appStore);
      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `✅ تم تحديث سعر الصرف: <code>$1.00 = ${rate} ر.ي</code>\n\n${menu.text}`,
        "✅ تم تحديث سعر الصرف.",
        { reply_markup: menu.keyboard }
      );
      return true;
    }

    if (state.name === "ADMIN_JEEB_SET_MIN") {
      const normalizedMin = textTrim
        .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
        .replace(/,/g, "");
      const minYer = Number(normalizedMin);
      if (!Number.isFinite(minYer) || minYer < 1) {
        await safeSendHtmlOrText(bot, msg.chat.id, "⚠️ أدخل رقماً صحيحاً أكبر من 1 (مثال: <code>200</code>):", "⚠️ أدخل رقماً صحيحاً.");
        return true;
      }
      appStore.updateJeebSettings({ minYer: Math.round(minYer) });
      clearUserState(msg.from.id);
      const menu = buildJeebAdminHub(appStore);
      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `✅ تم تحديث الحد الأدنى للإيداع إلى: <code>${Math.round(minYer)} ر.ي</code>\n\n${menu.text}`,
        "✅ تم تحديث الحد الأدنى.",
        { reply_markup: menu.keyboard }
      );
      return true;
    }

    // --- Kuraimi Bank (North YER) Admin States ---
    if (state.name === "ADMIN_KURAIMI_BANK_SET_ACCOUNT") {
      if (!textTrim) return true;
      appStore.updateKuraimiBankSettings({ accountId: textTrim });
      clearUserState(msg.from.id);
      const menu = buildKuraimiBankManageMenu(appStore);
      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `✅ تم تحديث رقم حساب بنك الكريمي إلى: <code>${escapeHtml(textTrim)}</code>\n\n${menu.text}`,
        "✅ تم تحديث حساب بنك الكريمي.",
        { reply_markup: menu.keyboard }
      );
      return true;
    }

    if (state.name === "ADMIN_KURAIMI_BANK_SET_NAME") {
      const nextName = textTrim === "-" ? "" : textTrim;
      appStore.updateKuraimiBankSettings({ accountName: nextName });
      clearUserState(msg.from.id);
      const menu = buildKuraimiBankManageMenu(appStore);
      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `✅ تم تحديث اسم صاحب حساب بنك الكريمي.\n\n${menu.text}`,
        "✅ تم تحديث اسم المستلم.",
        { reply_markup: menu.keyboard }
      );
      return true;
    }

    if (state.name === "ADMIN_KURAIMI_BANK_SET_RATE") {
      const rate = Number(textTrim.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/,/g, ""));
      if (!Number.isFinite(rate) || rate < 1) {
        await safeSendHtmlOrText(bot, msg.chat.id, "⚠️ أدخل رقماً صحيحاً أكبر من 1 (مثال: <code>540</code>):", "⚠️ أدخل رقماً صحيحاً.");
        return true;
      }
      appStore.updateKuraimiBankSettings({ yerPerUsd: rate });
      clearUserState(msg.from.id);
      const menu = buildKuraimiBankManageMenu(appStore);
      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `✅ تم تحديث سعر صرف الريال الشمالي لبنك الكريمي: <code>$1.00 = ${rate} ر.ي</code>\n\n${menu.text}`,
        "✅ تم تحديث سعر الصرف.",
        { reply_markup: menu.keyboard }
      );
      return true;
    }

    if (state.name === "ADMIN_KURAIMI_BANK_SET_SOUTH_RATE") {
      const rate = Number(textTrim.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/,/g, ""));
      if (!Number.isFinite(rate) || rate < 1) {
        await safeSendHtmlOrText(bot, msg.chat.id, "⚠️ أدخل رقماً صحيحاً أكبر من 1 (مثال: <code>1650</code>):", "⚠️ أدخل رقماً صحيحاً.");
        return true;
      }
      appStore.updateKuraimiBankSettings({ southYerPerUsd: rate });
      clearUserState(msg.from.id);
      const menu = buildKuraimiBankManageMenu(appStore);
      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `✅ تم تحديث سعر الريال الجنوبي (مرجع): <code>$1.00 = ${rate} ر.ي</code>\n\n${menu.text}`,
        "✅ تم تحديث سعر الجنوبي.",
        { reply_markup: menu.keyboard }
      );
      return true;
    }

    if (state.name === "ADMIN_KURAIMI_BANK_SET_MIN") {
      const minYer = Number(textTrim.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/,/g, ""));
      if (!Number.isFinite(minYer) || minYer < 1) {
        await safeSendHtmlOrText(bot, msg.chat.id, "⚠️ أدخل رقماً صحيحاً أكبر من 1 (مثال: <code>50</code>):", "⚠️ أدخل رقماً صحيحاً.");
        return true;
      }
      appStore.updateKuraimiBankSettings({ minYer: Math.round(minYer) });
      clearUserState(msg.from.id);
      const menu = buildKuraimiBankManageMenu(appStore);
      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `✅ تم تحديث الحد الأدنى لبنك الكريمي إلى: <code>${Math.round(minYer)} ر.ي</code>\n\n${menu.text}`,
        "✅ تم تحديث الحد الأدنى.",
        { reply_markup: menu.keyboard }
      );
      return true;
    }

    if (state.name === "ADMIN_KURAIMI_BANK_IMPORT_SMS") {
      clearUserState(msg.from.id);
      const parsed = parseGatewaySmsPayload({
        method: "kuraimi_bank",
        text: textTrim,
        ignoredAccounts: getIgnoredReceiverAccounts(appStore),
      });
      if (parsed.ignored) {
        await safeSendHtmlOrText(
          bot,
          msg.chat.id,
          `🚫 <b>تم رفض هذه الرسالة (ليست إيداعاً وارداً):</b>\n• السبب: <code>${escapeHtml(parsed.reason)}</code>`,
          "تم رفض الرسالة.",
          { reply_markup: { inline_keyboard: [[{ text: "🔙 العودة لإدارة بنك الكريمي", callback_data: "admin:kuraimi_bank_manage" }]] } }
        );
        return true;
      }
      if (parsed.amountLocal <= 0 || (!parsed.txId && !parsed.senderName)) {
        await safeSendHtmlOrText(
          bot,
          msg.chat.id,
          "⚠️ تعذر استخراج <b>المبلغ واسم المودِع / رقم المرجع</b> من النص المرسل. تأكد من لصق كامل رسالة إيداع بنك الكريمي وحاول مجدداً.",
          "تعذر استخراج البيانات.",
          {
            reply_markup: {
              inline_keyboard: [
                [{ text: "🔄 إعادة المحاولة", callback_data: "admin:kuraimi_bank_import_sms" }],
                [{ text: "🔙 العودة لإدارة بنك الكريمي", callback_data: "admin:kuraimi_bank_manage" }],
              ],
            },
          }
        );
        return true;
      }
      const res = await processSmsWebhook(bot, appStore, {
        method: "kuraimi_bank",
        text: textTrim,
        source: "admin_sms_import",
      });
      const idLine = parsed.txId
        ? `🔢 <b>رقم المرجع:</b> <code>${escapeHtml(parsed.txId)}</code>`
        : `👤 <b>اسم المودِع:</b> ${escapeHtml(parsed.senderName)}`;
      let replyText = "";
      if (res.duplicate) {
        replyText = `⚠️ هذه الرسالة (${escapeHtml(parsed.txId || `${parsed.amountLocal} ${parsed.currency} - ${parsed.senderName}`)}) مسجلة مسبقاً في السجل ولم تُكرر.`;
      } else if (res.matched) {
        replyText = [
          "✅ <b>تم تسجيل إيداع بنك الكريمي (شمالي) وشحن العميل فوراً!</b>",
          "━━━━━━━━━━━━━━━━━━━",
          `👤 <b>العميل المشحون:</b> <code>${res.userId}</code>`,
          `💵 <b>المبلغ:</b> <code>${escapeHtml(res.amountLocal)} ${escapeHtml(res.currency || "YER")}</code> (<b>$${Number(res.usdAdded || 0).toFixed(2)}</b>)`,
          idLine,
        ].join("\n");
      } else {
        replyText = [
          "📥 <b>تم تسجيل إشعار بنك الكريمي (شمالي) بنجاح (جاهز للمطابقة الفورية)</b>",
          "━━━━━━━━━━━━━━━━━━━",
          `💵 <b>المبلغ:</b> <code>${escapeHtml(parsed.amountLocal)} ${escapeHtml(parsed.currency || "YER")}</code>`,
          ...(parsed.senderName ? [`👤 <b>المودِع:</b> ${escapeHtml(parsed.senderName)}`] : []),
          ...(parsed.txId ? [`🔢 <b>رقم المرجع:</b> <code>${escapeHtml(parsed.txId)}</code>`] : []),
          "",
          "✅ فور إدخال العميل نفس المبلغ + اسم المودِع في البوت أو التطبيق المصغر سيتم شحن حسابه فوراً.",
        ].join("\n");
      }
      await safeSendHtmlOrText(bot, msg.chat.id, replyText, "تمت معالجة رسالة بنك الكريمي.", {
        reply_markup: {
          inline_keyboard: [
            [{ text: "📋 سجل إشعارات بنك الكريمي", callback_data: "admin:kuraimi_bank_incoming" }],
            [{ text: "🔙 العودة لإدارة بنك الكريمي", callback_data: "admin:kuraimi_bank_manage" }],
          ],
        },
      });
      return true;
    }

    // --- Kuraimi POS Admin States ---
    if (state.name === "ADMIN_KURAIMI_SET_ACCOUNT") {
      if (!textTrim) return true;
      appStore.updateKuraimiSettings({ accountId: textTrim });
      clearUserState(msg.from.id);
      const menu = buildKuraimiManageMenu(appStore);
      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `✅ تم تحديث رقم نقطة/حساب الكريمي إلى: <code>${escapeHtml(textTrim)}</code>\n\n${menu.text}`,
        "✅ تم تحديث حساب الكريمي.",
        { reply_markup: menu.keyboard }
      );
      return true;
    }

    if (state.name === "ADMIN_KURAIMI_SET_NAME") {
      const nextName = textTrim === "-" ? "" : textTrim;
      appStore.updateKuraimiSettings({ accountName: nextName });
      clearUserState(msg.from.id);
      const menu = buildKuraimiManageMenu(appStore);
      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `✅ تم تحديث اسم المستلم في الكريمي.\n\n${menu.text}`,
        "✅ تم تحديث اسم المستلم.",
        { reply_markup: menu.keyboard }
      );
      return true;
    }

    if (state.name === "ADMIN_KURAIMI_SET_RATE") {
      const rate = Number(textTrim.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/,/g, ""));
      if (!Number.isFinite(rate) || rate < 1) {
        await safeSendHtmlOrText(bot, msg.chat.id, "⚠️ أدخل رقماً صحيحاً أكبر من 1 (مثال: <code>535</code>):", "⚠️ أدخل رقماً صحيحاً.");
        return true;
      }
      appStore.updateKuraimiSettings({ yerPerUsd: rate });
      clearUserState(msg.from.id);
      const menu = buildKuraimiManageMenu(appStore);
      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `✅ تم تحديث سعر صرف الكريمي: <code>$1.00 = ${rate} ر.ي</code>\n\n${menu.text}`,
        "✅ تم تحديث سعر الصرف.",
        { reply_markup: menu.keyboard }
      );
      return true;
    }

    if (state.name === "ADMIN_KURAIMI_SET_MIN") {
      const minYer = Number(textTrim.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/,/g, ""));
      if (!Number.isFinite(minYer) || minYer < 1) {
        await safeSendHtmlOrText(bot, msg.chat.id, "⚠️ أدخل رقماً صحيحاً أكبر من 1 (مثال: <code>200</code>):", "⚠️ أدخل رقماً صحيحاً.");
        return true;
      }
      appStore.updateKuraimiSettings({ minYer: Math.round(minYer) });
      clearUserState(msg.from.id);
      const menu = buildKuraimiManageMenu(appStore);
      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `✅ تم تحديث الحد الأدنى للكريمي إلى: <code>${Math.round(minYer)} ر.ي</code>\n\n${menu.text}`,
        "✅ تم تحديث الحد الأدنى.",
        { reply_markup: menu.keyboard }
      );
      return true;
    }

    // --- Binance Pay Admin States ---
    if (state.name === "ADMIN_BINANCE_SET_ID") {
      if (!textTrim) return true;
      appStore.updateBinanceSettings({ accountId: textTrim });
      clearUserState(msg.from.id);
      const menu = buildBinanceManageMenu(appStore);
      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `✅ تم تحديث معرف Binance Pay ID إلى: <code>${escapeHtml(textTrim)}</code>\n\n${menu.text}`,
        "✅ تم تحديث Binance Pay ID.",
        { reply_markup: menu.keyboard }
      );
      return true;
    }

    if (state.name === "ADMIN_BINANCE_SET_NAME") {
      const nextName = textTrim === "-" ? "" : textTrim;
      appStore.updateBinanceSettings({ accountName: nextName });
      clearUserState(msg.from.id);
      const menu = buildBinanceManageMenu(appStore);
      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `✅ تم تحديث اسم حساب باينانس.\n\n${menu.text}`,
        "✅ تم تحديث الاسم.",
        { reply_markup: menu.keyboard }
      );
      return true;
    }

    if (state.name === "ADMIN_BINANCE_SET_MIN") {
      const minUsd = Number(textTrim.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/,/g, "."));
      if (!Number.isFinite(minUsd) || minUsd < 0.5) {
        await safeSendHtmlOrText(bot, msg.chat.id, "⚠️ أدخل مبلغاً صحيحاً بالدولار (الحد الأدنى 0.5):", "⚠️ أدخل مبلغاً صحيحاً.");
        return true;
      }
      appStore.updateBinanceSettings({ minUsd });
      clearUserState(msg.from.id);
      const menu = buildBinanceManageMenu(appStore);
      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `✅ تم تحديث الحد الأدنى لباينانس إلى: <code>$${minUsd.toFixed(2)}</code>\n\n${menu.text}`,
        "✅ تم تحديث الحد الأدنى.",
        { reply_markup: menu.keyboard }
      );
      return true;
    }

    // --- Telegram Stars Rate Admin State ---
    if (state.name === "ADMIN_STARS_SET_RATE") {
      const starsRate = Math.round(Number(textTrim.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/,/g, "")));
      if (!Number.isFinite(starsRate) || starsRate < 10 || starsRate > 500) {
        await safeSendHtmlOrText(bot, msg.chat.id, "⚠️ أدخل رقماً صحيحاً بين 10 و 500 نجمة لكل دولار (مثال: <code>50</code>):", "⚠️ أدخل رقماً صحيحاً.");
        return true;
      }
      appStore.updateStarsSettings({ starsPerUsd: starsRate });
      clearUserState(msg.from.id);
      const menu = buildStarsManageMenu(appStore);
      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `✅ تم تحديث معدل نجوم تيليجرام إلى: <code>${starsRate} ⭐ = $1.00</code>\n\n${menu.text}`,
        "✅ تم تحديث معدل النجوم.",
        { reply_markup: menu.keyboard }
      );
      return true;
    }

    if (state.name === "ADMIN_KURAIMI_IMPORT_SMS") {
      clearUserState(msg.from.id);
      const parsed = parseGatewaySmsPayload({
        method: "kuraimi_pos",
        text: textTrim,
        ignoredAccounts: getIgnoredReceiverAccounts(appStore),
      });
      if (parsed.ignored) {
        await safeSendHtmlOrText(
          bot,
          msg.chat.id,
          `🚫 <b>تم رفض هذه الرسالة (ليست إيداعاً وارداً):</b>\n• السبب: <code>${escapeHtml(parsed.reason)}</code>`,
          "تم رفض الرسالة.",
          { reply_markup: { inline_keyboard: [[{ text: "🔙 العودة لإدارة الكريمي", callback_data: "admin:kuraimi_manage" }]] } }
        );
        return true;
      }
      if (parsed.amountLocal <= 0 || !parsed.txId) {
        await safeSendHtmlOrText(
          bot,
          msg.chat.id,
          "⚠️ تعذر استخراج <b>المبلغ أو رقم المرجع</b> من النص المرسل. تأكد من لصق كامل رسالة إيداع الكريمي وحاول مجدداً.",
          "تعذر استخراج البيانات.",
          {
            reply_markup: {
              inline_keyboard: [
                [{ text: "🔄 إعادة المحاولة", callback_data: "admin:kuraimi_import_sms" }],
                [{ text: "🔙 العودة لإدارة الكريمي", callback_data: "admin:kuraimi_manage" }],
              ],
            },
          }
        );
        return true;
      }
      const res = await processSmsWebhook(bot, appStore, {
        method: "kuraimi_pos",
        text: textTrim,
        source: "admin_sms_import",
      });
      let replyText = "";
      if (res.duplicate) {
        replyText = `⚠️ رقم المرجع <code>${escapeHtml(parsed.txId)}</code> مسجل مسبقاً في السجل ولم يُكرر.`;
      } else if (res.matched) {
        replyText = [
          "✅ <b>تم تسجيل إيداع الكريمي وشحن العميل فوراً!</b>",
          "━━━━━━━━━━━━━━━━━━━",
          `👤 <b>العميل المشحون:</b> <code>${res.userId}</code>`,
          `💵 <b>المبلغ:</b> <code>${escapeHtml(res.amountLocal)} ${escapeHtml(res.currency || "YER")}</code> (<b>$${Number(res.usdAdded || 0).toFixed(2)}</b>)`,
          `🔢 <b>رقم المرجع:</b> <code>${escapeHtml(parsed.txId)}</code>`,
        ].join("\n");
      } else {
        replyText = [
          "📥 <b>تم تسجيل إشعار الكريمي بنجاح (جاهز للمطابقة الفورية)</b>",
          "━━━━━━━━━━━━━━━━━━━",
          `💵 <b>المبلغ:</b> <code>${escapeHtml(parsed.amountLocal)} ${escapeHtml(parsed.currency || "YER")}</code>`,
          ...(parsed.senderName ? [`👤 <b>المرسل:</b> ${escapeHtml(parsed.senderName)}`] : []),
          `🔢 <b>رقم المرجع:</b> <code>${escapeHtml(parsed.txId)}</code>`,
          "",
          "✅ فور إدخال العميل نفس المبلغ + رقم المرجع في البوت أو التطبيق المصغر سيتم شحن حسابه فوراً.",
        ].join("\n");
      }
      await safeSendHtmlOrText(bot, msg.chat.id, replyText, "تمت معالجة رسالة الكريمي.", {
        reply_markup: {
          inline_keyboard: [
            [{ text: "📋 سجل إشعارات الكريمي", callback_data: "admin:kuraimi_incoming" }],
            [{ text: "🔙 العودة لإدارة الكريمي", callback_data: "admin:kuraimi_manage" }],
          ],
        },
      });
      return true;
    }

    if (state.name === "ADMIN_JEEB_IMPORT_SMS") {
      clearUserState(msg.from.id);
      const parsed = parseGatewaySmsPayload({
        method: "jeeb",
        text: textTrim,
        ignoredAccounts: getIgnoredReceiverAccounts(appStore),
      });
      if (parsed.ignored) {
        await safeSendHtmlOrText(
          bot,
          msg.chat.id,
          `🚫 <b>تم رفض هذه الرسالة (ليست إيداعاً وارداً):</b>\n• السبب: <code>${escapeHtml(parsed.reason)}</code>`,
          "تم رفض الرسالة.",
          { reply_markup: { inline_keyboard: [[{ text: "🔙 العودة لإدارة جيب", callback_data: "admin:jeeb_hub" }]] } }
        );
        return true;
      }
      if (parsed.amountLocal <= 0) {
        await safeSendHtmlOrText(
          bot,
          msg.chat.id,
          "⚠️ تعذر استخراج <b>المبلغ</b> من النص المرسل. تأكد من لصق كامل إشعار جيب مع المبلغ وحاول مجدداً.",
          "تعذر استخراج المبلغ.",
          { reply_markup: { inline_keyboard: [[{ text: "🔄 إعادة المحاولة", callback_data: "admin:jeeb_import_sms" }], [{ text: "🔙 العودة لإدارة جيب", callback_data: "admin:jeeb_hub" }]] } }
        );
        return true;
      }

      const res = await processSmsWebhook(bot, appStore, {
        method: "jeeb",
        text: textTrim,
        source: "admin_sms_import",
      });

      let replyText = "";
      if (res.duplicate) {
        replyText = "⚠️ هذه الرسالة مسجلة مسبقاً في السجل ولم تُكرر.";
      } else if (res.matched) {
        replyText = [
          "✅ <b>تم تسجيل إشعار جيب وشحن العميل فوراً!</b>",
          "━━━━━━━━━━━━━━━━━━━",
          `👤 <b>العميل المشحون:</b> <code>${res.userId}</code>`,
          `💵 <b>المبلغ:</b> <code>${escapeHtml(res.amountLocal)} ${escapeHtml(res.currency || "YER")}</code> (<b>$${Number(res.usdAdded || 0).toFixed(2)}</b>)`,
          `📱 <b>المطابقة عبر:</b> <code>${escapeHtml(parsed.senderPhoneNormalized || parsed.txId || "-")}</code>`,
        ].join("\n");
      } else {
        const sameAmtWaiting = typeof appStore.getPendingGatewayClaims === "function"
          ? appStore.getPendingGatewayClaims("jeeb").filter((c) => Math.abs(Number(c.gatewayAmountLocal || 0) - parsed.amountLocal) <= 0.01)
          : [];
        const hintRows = sameAmtWaiting.length
          ? [
              "",
              `⏳ <b>توجد ${sameAmtWaiting.length} طلبات عملاء منتظرة بنفس المبلغ (${parsed.amountLocal} YER) برقم مختلف:</b>`,
              ...sameAmtWaiting.map((c) => `• عميل <code>${c.userId}</code> أدخل: <code>${escapeHtml(c.gatewaySenderPhone || c.gatewayTxId || "-")}</code>`),
              "💡 تأكد أن العميل أدخل نفس الرقم أو البديل المستخرج أعلاه ثم يضغط «تحقق من الدفع».",
            ]
          : ["", "✅ أصبحت العملية محفوظة وجاهزة — فور ضغط العميل «تحقق من الدفع» وإدخال نفس الرقم والمبلغ سيُشحن حسابه تلقائياً."];

        replyText = [
          "📥 <b>تم تسجيل وحفظ إشعار جيب في الأرشيف بنجاح!</b>",
          "━━━━━━━━━━━━━━━━━━━",
          `💵 <b>المبلغ المستخرج:</b> <code>${parsed.amountLocal} ${escapeHtml(parsed.currency || "YER")}</code>`,
          `📱 <b>رقم المرسل / البديل:</b> ${parsed.hasSenderPhone ? `<code>${escapeHtml(parsed.senderPhoneNormalized)}</code> ✅` : "<i>غير موجود في النص</i>"}`,
          ...(parsed.hasExplicitTxId ? [`🆔 <b>رقم المرجع:</b> <code>${escapeHtml(parsed.txId)}</code>`] : []),
          ...hintRows,
        ].join("\n");
      }

      await safeSendHtmlOrText(bot, msg.chat.id, replyText, "تم تسجيل إشعار جيب.", {
        reply_markup: {
          inline_keyboard: [
            [{ text: "📋 فتح سجل الإشعارات والطلبات", callback_data: "admin:jeeb_incoming" }],
            [{ text: "🔙 العودة لإدارة جيب", callback_data: "admin:jeeb_hub" }],
          ],
        },
      });
      return true;
    }

    if (state.name === "ADMIN_JEEB_TEST_PARSE") {
      clearUserState(msg.from.id);
      const parsed = parseGatewaySmsPayload({
        method: "jeeb",
        text: textTrim,
        ignoredAccounts: getIgnoredReceiverAccounts(appStore),
      });
      const resultText = parsed.ignored
        ? `🚫 <b>تم تجاهل هذه الرسالة تلقائياً (حماية من الحوالات الصادرة أو رموز التحقق):</b>\n• السبب: <code>${escapeHtml(parsed.reason)}</code>`
        : [
            "🧪 <b>نتيجة قراءة إشعار جيب:</b>",
            `• الحالة: ${parsed.ok ? "✅ <b>ناجحة وجاهزة للشحن التلقائي الفوري!</b>" : "⚠️ <b>ناقصة</b> (" + escapeHtml(parsed.reason) + ")"}`,
            `• المبلغ المستخرج: <b><code>${parsed.amountLocal || 0} ${escapeHtml(parsed.currency || "YER")}</code></b>`,
            `• رقم المرسل / الرقم البديل: ${parsed.hasSenderPhone ? `<b><code>${escapeHtml(parsed.senderPhoneNormalized)}</code></b> ✅` : "🔴 <i>لم يتم العثور على رقم الجوال أو البديل بالإشعار</i>"}`,
            ...(parsed.hasExplicitTxId ? [`• رقم المرجع المستخرج: <code>${escapeHtml(parsed.txId)}</code>`] : []),
          ].join("\n");
      await safeSendHtmlOrText(bot, msg.chat.id, resultText, "تم اختبار قراءة الرسالة.", {
        reply_markup: {
          inline_keyboard: [
            [{ text: "📥 حفظ وتسجيل هذه الرسالة الآن", callback_data: "admin:jeeb_import_sms" }],
            [{ text: "🔙 العودة لإدارة جيب", callback_data: "admin:jeeb_hub" }],
          ],
        },
      });
      return true;
    }

    // --- SMS Providers Management States ---
    if (state.name === "ADMIN_AWAITING_SMS_KEY") {
      const apiKey = textTrim;
      const providerKey = state.providerKey || "server1";
      if (!apiKey) {
        await safeSendHtmlOrText(
          bot,
          msg.chat.id,
          "⚠️ الرجاء إرسال مفتاح صالح أو كتابة <code>Cancel</code> للإلغاء:",
          "⚠️ الرجاء إرسال مفتاح صالح أو كتابة Cancel للإلغاء:"
        );
        return true;
      }

      appStore.updateSmsProvider(providerKey, { apiKey });
      clearUserState(msg.from.id);

      const res = await checkSmsProviderBalance(providerKey, appStore);
      const maskedKey = apiKey.length > 8 ? "••••" + apiKey.slice(-6) : apiKey;

      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `✅ <b>تم حفظ وتحديث مفتاح [${escapeHtml(res.name || providerKey)}] بنجاح!</b>\n\n` +
        `• <b>المفتاح المحفوظ:</b> <code>${escapeHtml(maskedKey)}</code>\n` +
        `• <b>فحص الاتصال:</b> ${escapeHtml(res.statusText)}\n` +
        `• <b>الرصيد المتوفر بالموقع:</b> <b>${escapeHtml(res.formatted)}</b>\n\n` +
        `<i>${res.success ? "🟢 الاتصال بالسيرفر يعمل بنجاح تام!" : "⚠️ تم حفظ المفتاح، ولكن لم يرجع السيرفر رصيداً. تأكد من صحة المفتاح والرابط."}</i>`,
        `✅ تم حفظ وتحديث مفتاح [${res.name || providerKey}] بنجاح!\nالمفتاح: ${maskedKey}\nفحص الاتصال: ${res.statusText}\nالرصيد: ${res.formatted}`,
        {
          reply_markup: {
            inline_keyboard: [
              [{ text: "🔄 فحص الرصيد الآن", callback_data: `admin:test_sms:${providerKey}` }],
              [{ text: "📱 مزودو الأرقام (SMS)", callback_data: "admin:providers" }],
              [{ text: "🔙 لوحة الإدارة", callback_data: "admin:panel" }],
            ],
          },
        }
      );
      return true;
    }

    if (state.name === "ADMIN_AWAITING_SMS_URL") {
      const baseUrl = normalizeApiUrl(textTrim);
      const providerKey = state.providerKey || "server1";
      if (!baseUrl) {
        await safeSendHtmlOrText(
          bot,
          msg.chat.id,
          "⚠️ الرجاء إرسال رابط صالح لموقع الأرقام (مثال: <code>https://api.sms-activate.org/stubs/handler_api.php</code>) أو اكتب <code>Cancel</code> للإلغاء:",
          "⚠️ الرجاء إرسال رابط صالح لموقع الأرقام أو اكتب Cancel للإلغاء:"
        );
        return true;
      }

      appStore.updateSmsProvider(providerKey, { baseUrl });
      clearUserState(msg.from.id);

      const res = await checkSmsProviderBalance(providerKey, appStore);
      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `✅ <b>تم تحديث رابط الـ API لـ [${escapeHtml(res.name || providerKey)}] بنجاح!</b>\n\n` +
        `• <b>الرابط الجديد:</b> <code>${escapeHtml(baseUrl)}</code>\n` +
        `• <b>فحص الاتصال:</b> ${escapeHtml(res.statusText)}\n` +
        `• <b>الرصيد بالموقع:</b> <b>${escapeHtml(res.formatted)}</b>`,
        `✅ تم تحديث رابط الـ API لـ [${res.name || providerKey}] بنجاح!\nالرابط الجديد: ${baseUrl}\nفحص الاتصال: ${res.statusText}\nالرصيد: ${res.formatted}`,
        {
          reply_markup: {
            inline_keyboard: [
              [{ text: "🔄 فحص الرصيد", callback_data: `admin:test_sms:${providerKey}` }],
              [{ text: "📱 مزودو الأرقام (SMS)", callback_data: "admin:providers" }],
              [{ text: "🔙 لوحة الإدارة", callback_data: "admin:panel" }],
            ],
          },
        }
      );
      return true;
    }

    if (state.name === "ADMIN_AWAITING_SMS_EDIT_NAME") {
      const name = textTrim;
      const providerKey = state.providerKey || "server1";
      if (!name) {
        await safeSendHtmlOrText(
          bot,
          msg.chat.id,
          "⚠️ الرجاء إرسال اسم صالح أو اكتب <code>Cancel</code> للإلغاء:",
          "⚠️ الرجاء إرسال اسم صالح أو اكتب Cancel للإلغاء:"
        );
        return true;
      }

      appStore.updateSmsProvider(providerKey, { name });
      clearUserState(msg.from.id);

      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `✅ <b>تم تحديث اسم المزود إلى:</b> <b>${escapeHtml(name)}</b>`,
        `✅ تم تحديث اسم المزود إلى: ${name}`,
        {
          reply_markup: {
            inline_keyboard: [
              [{ text: "⚙️ إعدادات المزود", callback_data: `admin:sms_manage:${providerKey}` }],
              [{ text: "📱 مزودو الأرقام (SMS)", callback_data: "admin:providers" }],
            ],
          },
        }
      );
      return true;
    }

    if (state.name === "ADMIN_AWAITING_SMS_ADD_NAME") {
      const name = textTrim;
      if (!name) {
        await safeSendHtmlOrText(
          bot,
          msg.chat.id,
          "⚠️ يرجى إرسال اسم صحيح للمزود الجديد (مثال: السيرفر 3 أو SMS-Activate):",
          "⚠️ يرجى إرسال اسم صحيح للمزود الجديد (مثال: السيرفر 3 أو SMS-Activate):"
        );
        return true;
      }

      setUserState(msg.from.id, "ADMIN_AWAITING_SMS_ADD_URL", { providerName: name, entityName: name });
      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `🌐 <b>اسم المزود:</b> ${escapeHtml(name)}\n\n` +
        `أرسل الآن رابط الـ API (Base URL) الخاص بموقع الأرقام:\n` +
        `<i>مثال: https://api.sms-activate.org/stubs/handler_api.php</i>\n\n` +
        `<i>أو اكتب Cancel للإلغاء:</i>`,
        `🌐 اسم المزود: ${name}\n\nأرسل الآن رابط الـ API (Base URL) الخاص بموقع الأرقام:\nمثال: https://api.sms-activate.org/stubs/handler_api.php\n\nأو اكتب Cancel للإلغاء:`
      );
      return true;
    }

    if (state.name === "ADMIN_AWAITING_SMS_ADD_URL") {
      const url = normalizeApiUrl(textTrim);
      if (!url) {
        await safeSendHtmlOrText(
          bot,
          msg.chat.id,
          "⚠️ <b>الرابط غير صالح!</b>\nيرجى إرسال رابط موقع صحيح يبدأ بـ http:// أو https://\n<i>مثال: https://api.sms-activate.org/stubs/handler_api.php</i>\n\nأو اكتب <code>Cancel</code> للإلغاء:",
          "⚠️ الرابط غير صالح! يرجى إرسال رابط موقع صحيح أو اكتب Cancel للإلغاء:"
        );
        return true;
      }

      const provName = state.providerName || state.entityName || "مزود أرقام";
      setUserState(msg.from.id, "ADMIN_AWAITING_SMS_ADD_KEY", { providerName: provName, entityName: provName, url });
      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `🔑 <b>المزود:</b> ${escapeHtml(provName)}\n` +
        `🌐 <b>الرابط:</b> <code>${escapeHtml(url)}</code>\n\n` +
        `أرسل الآن مفتاح الـ API (API Key) الخاص بهذا الموقع:\n\n` +
        `<i>أو اكتب Cancel للإلغاء:</i>`,
        `🔑 المزود: ${provName}\n🌐 الرابط: ${url}\n\nأرسل الآن مفتاح الـ API (API Key) الخاص بهذا الموقع:\n\nأو اكتب Cancel للإلغاء:`
      );
      return true;
    }

    if (state.name === "ADMIN_AWAITING_SMS_ADD_KEY") {
      const key = textTrim;
      if (!key) {
        await safeSendHtmlOrText(
          bot,
          msg.chat.id,
          "⚠️ يرجى إرسال مفتاح API صحيح أو كتابة <code>Cancel</code> للإلغاء:",
          "⚠️ يرجى إرسال مفتاح API صحيح أو كتابة Cancel للإلغاء:"
        );
        return true;
      }

      const existing = appStore.getSmsProviders();
      let targetKey = "server3";
      if (existing.server3 && existing.server3.apiKey) {
        if (!existing.server4 || !existing.server4.apiKey) {
          targetKey = "server4";
        } else {
          targetKey = `sms_${Date.now()}`;
        }
      }

      const provName = state.providerName || state.entityName || "مزود أرقام";
      const newSms = appStore.updateSmsProvider(targetKey, {
        key: targetKey,
        name: provName,
        baseUrl: state.url,
        apiKey: key,
        enabled: true,
      });

      clearUserState(msg.from.id);

      const res = await checkSmsProviderBalance(targetKey, appStore);
      const masked = key.length > 8 ? "••••" + key.slice(-6) : key;

      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `✅ <b>تمت إضافة مزود الأرقام الافتراضية بنجاح!</b>\n\n` +
        `• <b>المزود:</b> ${escapeHtml(newSms.name)} [${targetKey}]\n` +
        `• <b>الرابط:</b> <code>${escapeHtml(newSms.baseUrl)}</code>\n` +
        `• <b>المفتاح:</b> <code>${escapeHtml(masked)}</code>\n` +
        `• <b>فحص الاتصال:</b> ${escapeHtml(res.statusText)}\n` +
        `• <b>الرصيد بالموقع:</b> <b>${escapeHtml(res.formatted)}</b>\n\n` +
        `<i>${res.success ? "🟢 الاتصال متصل وسيعمل في قسم الأرقام فوراً!" : "⚠️ تم الحفظ، تأكد من صحة الرابط والمفتاح."}</i>`,
        `✅ تمت إضافة مزود الأرقام الافتراضية بنجاح!\nالمزود: ${newSms.name} [${targetKey}]\nالرابط: ${newSms.baseUrl}\nالمفتاح: ${masked}\nفحص الاتصال: ${res.statusText}\nالرصيد: ${res.formatted}`,
        {
          reply_markup: {
            inline_keyboard: [
              [{ text: "🔄 فحص الرصيد", callback_data: `admin:test_sms:${targetKey}` }],
              [{ text: "📱 مزودو الأرقام (SMS)", callback_data: "admin:providers" }],
              [{ text: "🔙 لوحة الإدارة", callback_data: "admin:panel" }],
            ],
          },
        }
      );
      return true;
    }

    // --- SMM Providers (بوت الرشق) Management States ---
    if (state.name === "ADMIN_AWAITING_SMM_NAME") {
      const name = textTrim;
      if (!name) {
        await safeSendHtmlOrText(
          bot,
          msg.chat.id,
          "⚠️ يرجى إرسال اسم صحيح لموقع الرشق (مثال: SMM Peak أو عرب رشق) أو اكتب <code>Cancel</code> للإلغاء:",
          "⚠️ يرجى إرسال اسم صحيح لموقع الرشق أو اكتب Cancel للإلغاء:"
        );
        return true;
      }

      setUserState(msg.from.id, "ADMIN_AWAITING_SMM_URL", { providerName: name, entityName: name });
      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `🌐 <b>اسم موقع الرشق:</b> ${escapeHtml(name)}\n\n` +
        `أرسل الآن رابط الـ API لموقع الرشق:\n` +
        `<i>مثال: https://smmtigers.com/api/v2 (أو https://smmtigers.com وسيتم إكمال /api/v2 تلقائياً)</i>\n\n` +
        `<i>أو اكتب Cancel للإلغاء:</i>`,
        `🌐 اسم موقع الرشق: ${name}\n\nأرسل الآن رابط الـ API لموقع الرشق:\nمثال: https://smmtigers.com/api/v2\n\nأو اكتب Cancel للإلغاء:`
      );
      return true;
    }

    if (state.name === "ADMIN_AWAITING_SMM_URL") {
      const baseNormalized = normalizeApiUrl(textTrim);
      const url = baseNormalized ? normalizeSmmApiUrl(baseNormalized) : null;
      if (!url) {
        await safeSendHtmlOrText(
          bot,
          msg.chat.id,
          "⚠️ <b>الرابط غير صالح!</b>\nيرجى إرسال رابط موقع صحيح (مثال: <code>https://smmtigers.com/api/v2</code>)\nأو كتابة <code>Cancel</code> للإلغاء:",
          "⚠️ الرابط غير صالح! يرجى إرسال رابط موقع صحيح (مثال: https://smmtigers.com/api/v2) أو كتابة Cancel للإلغاء:"
        );
        return true;
      }

      const provName = state.providerName || state.entityName || "SMMTigers";
      setUserState(msg.from.id, "ADMIN_AWAITING_SMM_KEY", { providerName: provName, entityName: provName, url });
      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `🔑 <b>الموقع:</b> ${escapeHtml(provName)}\n` +
        `🌐 <b>الرابط المعتمد:</b> <code>${escapeHtml(url)}</code>\n\n` +
        `أرسل الآن مفتاح الـ API (API Key) الخاص بحسابك في موقع الرشق:\n\n` +
        `<i>أو اكتب Cancel للإلغاء:</i>`,
        `🔑 الموقع: ${provName}\n🌐 الرابط: ${url}\n\nأرسل الآن مفتاح الـ API (API Key):\n\nأو اكتب Cancel للإلغاء:`
      );
      return true;
    }

    if (state.name === "ADMIN_AWAITING_SMM_KEY") {
      const key = textTrim;
      if (!key) {
        await safeSendHtmlOrText(
          bot,
          msg.chat.id,
          "⚠️ يرجى إرسال مفتاح API صحيح أو كتابة <code>Cancel</code> للإلغاء:",
          "⚠️ يرجى إرسال مفتاح API صحيح أو كتابة Cancel للإلغاء:"
        );
        return true;
      }

      const provName = state.providerName || state.entityName || "موقع رشق";
      const newProvider = appStore.addSmmProvider({
        name: provName,
        url: state.url,
        key,
      });

      clearUserState(msg.from.id);

      // Trigger automatic background fetching and caching of all SMM services from the new provider
      fetchAndCacheSmmServices(true, appStore).catch(() => {});

      const res = await checkSmmProviderBalance(newProvider);
      const masked = key.length > 8 ? "••••" + key.slice(-6) : key;

      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `✅ <b>تمت إضافة موقع الرشق بنجاح!</b>\n\n` +
        `• <b>الموقع:</b> ${escapeHtml(newProvider.name)}\n` +
        `• <b>الرابط:</b> <code>${escapeHtml(newProvider.url)}</code>\n` +
        `• <b>المفتاح:</b> <code>${escapeHtml(masked)}</code>\n` +
        `• <b>فحص الاتصال:</b> ${escapeHtml(res.statusText)}\n` +
        `• <b>الرصيد بالموقع:</b> <b>${escapeHtml(res.formatted)}</b>\n\n` +
        `<i>${res.success ? "🟢 الموقع متصل بنجاح!" : "⚠️ تم الحفظ، تأكد من صحة الرابط والمفتاح."}</i>\n\n` +
        `💡 <i>يمكنك الآن الضغط على (مزامنة وسحب الخدمات) لسحب جميع الخدمات المتاحة بالموقع وتضمينها فوراً في البوت.</i>`,
        `✅ تمت إضافة موقع الرشق بنجاح!\nالموقع: ${newProvider.name}\nالرابط: ${newProvider.url}\nالمفتاح: ${masked}\nفحص الاتصال: ${res.statusText}\nالرصيد: ${res.formatted}\n\nيمكنك الآن الضغط على مزامنة وسحب الخدمات من لوحة التحكم.`,
        {
          reply_markup: {
            inline_keyboard: [
              [{ text: "🔄 مزامنة وسحب الخدمات الآن", callback_data: "admin:smm_sync_now" }],
              [{ text: "🔍 فحص الرصيد", callback_data: `admin:smm_balance:${newProvider.id}` }],
              [{ text: "🚀 إدارة مواقع الرشق (SMM)", callback_data: "admin:smm_providers" }],
              [{ text: "🔙 لوحة الإدارة", callback_data: "admin:panel" }],
            ],
          },
        }
      );
      return true;
    }

    if (state.name === "ADMIN_AWAITING_SMM_EDIT_NAME") {
      const name = textTrim;
      if (!name) {
        await safeSendHtmlOrText(
          bot,
          msg.chat.id,
          "⚠️ يرجى إرسال اسم صالح أو كتابة <code>Cancel</code> للإلغاء:",
          "⚠️ يرجى إرسال اسم صالح أو كتابة Cancel للإلغاء:"
        );
        return true;
      }
      appStore.updateSmmProvider(state.providerId, { name });
      clearUserState(msg.from.id);
      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `✅ <b>تم تحديث اسم موقع الرشق إلى:</b> <b>${escapeHtml(name)}</b>`,
        `✅ تم تحديث اسم موقع الرشق إلى: ${name}`,
        {
          reply_markup: {
            inline_keyboard: [
              [{ text: "⚙️ إعدادات المزود", callback_data: `admin:smm_manage:${state.providerId}` }],
              [{ text: "🚀 قائمة مواقع الرشق", callback_data: "admin:smm_providers" }],
            ],
          },
        }
      );
      return true;
    }

    if (state.name === "ADMIN_AWAITING_SMM_EDIT_URL") {
      const baseNormalized = normalizeApiUrl(textTrim);
      const url = baseNormalized ? normalizeSmmApiUrl(baseNormalized) : null;
      if (!url) {
        await safeSendHtmlOrText(
          bot,
          msg.chat.id,
          "⚠️ يرجى إرسال رابط صالح يبدأ بـ http:// أو https:// أو كتابة <code>Cancel</code> للإلغاء:",
          "⚠️ يرجى إرسال رابط صالح أو كتابة Cancel للإلغاء:"
        );
        return true;
      }
      appStore.updateSmmProvider(state.providerId, { url });
      clearUserState(msg.from.id);
      const provider = appStore.getSmmProviderById(state.providerId);
      const res = await checkSmmProviderBalance(provider);
      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `✅ <b>تم تحديث رابط الـ API بنجاح!</b>\n\n` +
        `• <b>الرابط:</b> <code>${escapeHtml(url)}</code>\n` +
        `• <b>فحص الاتصال:</b> ${escapeHtml(res.statusText)}\n` +
        `• <b>الرصيد:</b> <b>${escapeHtml(res.formatted)}</b>`,
        `✅ تم تحديث رابط الـ API بنجاح!\nالرابط: ${url}\nفحص الاتصال: ${res.statusText}\nالرصيد: ${res.formatted}`,
        {
          reply_markup: {
            inline_keyboard: [
              [{ text: "🔍 فحص الرصيد", callback_data: `admin:smm_balance:${state.providerId}` }],
              [{ text: "⚙️ إعدادات المزود", callback_data: `admin:smm_manage:${state.providerId}` }],
              [{ text: "🚀 قائمة مواقع الرشق", callback_data: "admin:smm_providers" }],
            ],
          },
        }
      );
      return true;
    }

    if (state.name === "ADMIN_AWAITING_SMM_EDIT_KEY") {
      const key = textTrim;
      if (!key) {
        await safeSendHtmlOrText(
          bot,
          msg.chat.id,
          "⚠️ يرجى إرسال مفتاح صالح أو كتابة <code>Cancel</code> للإلغاء:",
          "⚠️ يرجى إرسال مفتاح صالح أو كتابة Cancel للإلغاء:"
        );
        return true;
      }
      appStore.updateSmmProvider(state.providerId, { key });
      clearUserState(msg.from.id);
      const provider = appStore.getSmmProviderById(state.providerId);
      const res = await checkSmmProviderBalance(provider);
      const masked = key.length > 8 ? "••••" + key.slice(-6) : key;
      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `✅ <b>تم تحديث مفتاح API لموقع الرشق بنجاح!</b>\n\n` +
        `• <b>المفتاح:</b> <code>${escapeHtml(masked)}</code>\n` +
        `• <b>فحص الاتصال:</b> ${escapeHtml(res.statusText)}\n` +
        `• <b>الرصيد:</b> <b>${escapeHtml(res.formatted)}</b>\n\n` +
        `<i>${res.success ? "🟢 الاتصال متصل بنجاح!" : "⚠️ تحقق من صحة المفتاح والرابط."}</i>`,
        `✅ تم تحديث مفتاح API لموقع الرشق بنجاح!\nالمفتاح: ${masked}\nفحص الاتصال: ${res.statusText}\nالرصيد: ${res.formatted}`,
        {
          reply_markup: {
            inline_keyboard: [
              [{ text: "🔄 مزامنة وسحب الخدمات", callback_data: "admin:smm_sync_now" }],
              [{ text: "🔍 فحص الرصيد", callback_data: `admin:smm_balance:${state.providerId}` }],
              [{ text: "⚙️ إعدادات المزود", callback_data: `admin:smm_manage:${state.providerId}` }],
              [{ text: "🚀 قائمة مواقع الرشق", callback_data: "admin:smm_providers" }],
            ],
          },
        }
      );
      return true;
    }

    // --- TG Ready Providers Management States ---
    if (state.name === "ADMIN_AWAITING_TG_READY_KEY") {
      const apiKey = textTrim;
      const providerKey = state.providerKey || "tg_server1";
      if (!apiKey) {
        await safeSendHtmlOrText(bot, msg.chat.id, "⚠️ يرجى إرسال مفتاح صالح أو كتابة <code>Cancel</code> للإلغاء:", "⚠️ يرجى إرسال مفتاح صالح أو كتابة Cancel للإلغاء:");
        return true;
      }
      appStore.updateTgReadyProvider(providerKey, { apiKey });
      clearUserState(msg.from.id);
      const { buildSingleTgReadyProviderMenu } = require("../services/providerManagementService");
      const updated = appStore.getTgReadyProvider(providerKey);
      const menu = buildSingleTgReadyProviderMenu("ar", updated);
      await safeSendHtmlOrText(bot, msg.chat.id, `✅ <b>تم تحديث المفتاح لموقع الأرقام الجاهزة [${escapeHtml(updated?.name || providerKey)}] بنجاح!</b>\n\n` + menu.text, `✅ تم تحديث المفتاح لموقع الأرقام الجاهزة بنجاح!`, { reply_markup: menu.keyboard });
      return true;
    }

    if (state.name === "ADMIN_AWAITING_TG_READY_URL") {
      const baseUrl = normalizeApiUrl(textTrim);
      const providerKey = state.providerKey || "tg_server1";
      if (!baseUrl) {
        await safeSendHtmlOrText(bot, msg.chat.id, "⚠️ يرجى إرسال رابط صالح لموقع الأرقام الجاهزة أو كتابة <code>Cancel</code> للإلغاء:", "⚠️ يرجى إرسال رابط صالح لموقع الأرقام الجاهزة:");
        return true;
      }
      appStore.updateTgReadyProvider(providerKey, { baseUrl });
      clearUserState(msg.from.id);
      const { buildSingleTgReadyProviderMenu } = require("../services/providerManagementService");
      const updated = appStore.getTgReadyProvider(providerKey);
      const menu = buildSingleTgReadyProviderMenu("ar", updated);
      await safeSendHtmlOrText(bot, msg.chat.id, `✅ <b>تم تحديث رابط الـ API لموقع الأرقام الجاهزة [${escapeHtml(updated?.name || providerKey)}] بنجاح!</b>\n\n` + menu.text, `✅ تم تحديث الرابط بنجاح!`, { reply_markup: menu.keyboard });
      return true;
    }

    if (state.name === "ADMIN_AWAITING_TG_READY_NAME") {
      const name = textTrim;
      const providerKey = state.providerKey || "tg_server1";
      if (!name) {
        await safeSendHtmlOrText(bot, msg.chat.id, "⚠️ يرجى إرسال اسم صالح أو كتابة <code>Cancel</code> للإلغاء:", "⚠️ يرجى إرسال اسم صالح:");
        return true;
      }
      appStore.updateTgReadyProvider(providerKey, { name });
      clearUserState(msg.from.id);
      const { buildSingleTgReadyProviderMenu } = require("../services/providerManagementService");
      const updated = appStore.getTgReadyProvider(providerKey);
      const menu = buildSingleTgReadyProviderMenu("ar", updated);
      await safeSendHtmlOrText(bot, msg.chat.id, `✅ <b>تم تحديث الاسم بنجاح!</b>\n\n` + menu.text, `✅ تم تحديث الاسم بنجاح!`, { reply_markup: menu.keyboard });
      return true;
    }

    if (state.name === "ADMIN_AWAITING_TG_READY_ADD_NAME") {
      const name = textTrim;
      if (!name) {
        await safeSendHtmlOrText(bot, msg.chat.id, "⚠️ يرجى إرسال اسم صحيح لموقع الأرقام الجاهزة الجديد:", "⚠️ يرجى إرسال اسم صحيح لموقع الأرقام الجاهزة الجديد:");
        return true;
      }
      setUserState(msg.from.id, "ADMIN_AWAITING_TG_READY_ADD_URL", { providerName: name });
      await safeSendHtmlOrText(bot, msg.chat.id, `🌐 <b>اسم الموقع:</b> ${escapeHtml(name)}\n\nأرسل الآن رابط الـ API (Base URL) الخاص بموقع الأرقام الجاهزة:\n<i>مثال: https://api.grizzlysms.com/stubs/handler_api.php</i>\n\nأو اكتب Cancel للإلغاء:`, `أرسل رابط الـ API (Base URL):`);
      return true;
    }

    if (state.name === "ADMIN_AWAITING_TG_READY_ADD_URL") {
      const url = normalizeApiUrl(textTrim);
      if (!url) {
        await safeSendHtmlOrText(bot, msg.chat.id, "⚠️ يرجى إرسال رابط صالح لموقع الأرقام الجاهزة:", "⚠️ يرجى إرسال رابط صالح:");
        return true;
      }
      setUserState(msg.from.id, "ADMIN_AWAITING_TG_READY_ADD_KEY", { providerName: state.providerName, url });
      await safeSendHtmlOrText(bot, msg.chat.id, `🔑 <b>اسم الموقع:</b> ${escapeHtml(state.providerName)}\n🌐 <b>الرابط:</b> <code>${escapeHtml(url)}</code>\n\nأرسل الآن مفتاح الـ API (API Key) الخاص بموقع الأرقام الجاهزة:\n\nأو اكتب Cancel للإلغاء:`, `أرسل مفتاح الـ API:`);
      return true;
    }

    if (state.name === "ADMIN_AWAITING_TG_READY_ADD_KEY") {
      const key = textTrim;
      if (!key) {
        await safeSendHtmlOrText(bot, msg.chat.id, "⚠️ يرجى إرسال مفتاح API صحيح:", "⚠️ يرجى إرسال مفتاح API صحيح:");
        return true;
      }
      const added = appStore.addTgReadyProvider({
        name: state.providerName,
        baseUrl: state.url,
        apiKey: key,
      });
      clearUserState(msg.from.id);
      const { buildSingleTgReadyProviderMenu } = require("../services/providerManagementService");
      const menu = buildSingleTgReadyProviderMenu("ar", added);
      await safeSendHtmlOrText(bot, msg.chat.id, `✅ <b>تمت إضافة موقع أرقام تيليجرام الجاهزة بنجاح!</b>\n\n` + menu.text, `✅ تمت إضافة موقع أرقام تيليجرام الجاهزة بنجاح!`, { reply_markup: menu.keyboard });
      return true;
    }

    // --- Isolated Per-Service Profit Margin & Exchange Rate ---
    if (state.name === "ADMIN_AWAITING_SVC_MARGIN") {
      const val = Number(textTrim.replace(/%/g, "").trim());
      if (!Number.isFinite(val) || val < 0 || val > 500) {
        await safeSendHtmlOrText(bot, msg.chat.id, "⚠️ يرجى إرسال نسبة مئوية صحيحة بين 0 و 500 (مثال: <code>25</code> أو <code>40</code>):", "⚠️ يرجى إرسال نسبة صحيحة بين 0 و 500:");
        return true;
      }
      const hubKey = state.hubKey || "tg";
      const serviceKey = state.serviceKey || (hubKey === "wa" ? "whatsapp_ready" : (hubKey === "tg" ? "telegram_ready" : "social_boost"));
      appStore.updateServiceSetting(serviceKey, { profitMarginPercent: Number(val.toFixed(2)) });
      clearUserState(msg.from.id);
      const { buildServiceHub } = require("../services/adminCommandCenterService");
      const hub = buildServiceHub(hubKey, appStore);
      await safeSendHtmlOrText(bot, msg.chat.id, `✅ <b>تم تحديث هامش الربح إلى ${val}% بنجاح!</b>\n\n` + hub.text, `✅ تم تحديث هامش الربح إلى ${val}% بنجاح!`, { reply_markup: hub.keyboard });
      return true;
    }

    if (state.name === "ADMIN_AWAITING_SVC_RATE") {
      const val = Number(textTrim.trim());
      if (!Number.isFinite(val) || val < 1 || val > 1000) {
        await safeSendHtmlOrText(bot, msg.chat.id, "⚠️ يرجى إرسال سعر صرف صحيح للروبل مقابل $1 (مثال: <code>85</code>):", "⚠️ يرجى إرسال رقم صحيح:");
        return true;
      }
      const hubKey = state.hubKey || "smm";
      const serviceKey = state.serviceKey || (hubKey === "wa" ? "whatsapp_ready" : (hubKey === "tg" ? "telegram_ready" : "social_boost"));
      appStore.updateServiceSetting(serviceKey, {
        exchangeRateRubPerUsd: Number(val.toFixed(2)),
        customExchangeRate: true,
      });
      clearUserState(msg.from.id);
      const { buildServiceHub } = require("../services/adminCommandCenterService");
      const hub = buildServiceHub(hubKey, appStore);
      await safeSendHtmlOrText(bot, msg.chat.id, `✅ <b>تم تحديث سعر الصرف إلى ${val} ₽/$1 بنجاح!</b>\n\n` + hub.text, `✅ تم تحديث سعر الصرف!`, { reply_markup: hub.keyboard });
      return true;
    }

    // --- Manual SMM Service Wizard ---
    if (state.name === "ADMIN_SMM_MANUAL_NAME") {
      if (!textTrim) {
        await safeSendHtmlOrText(bot, msg.chat.id, "⚠️ يرجى إرسال اسم واضح للخدمة أو كتابة <code>Cancel</code>:", "⚠️ أرسل اسم الخدمة:");
        return true;
      }
      setUserState(msg.from.id, "ADMIN_SMM_MANUAL_PROVIDER_ID", {
        platformKey: state.platformKey,
        categoryKey: state.categoryKey,
        nameAr: textTrim,
      });
      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `✍️ <b>الخطوة 4/5 — ربط التنفيذ:</b>\n\n` +
        `• أرسل <b>رقم الخدمة (Service ID)</b> في موقع <b>SMMTigers</b> لتُنفذ آلياً من رصيدك هناك (مثال: <code>1245</code>).\n` +
        `• أو أرسل <code>0</code> إذا أردت أن تكون خدمة <b>تنفيذ يدوي منك</b> بدون API.\n\n` +
        `<i>أو اكتب Cancel للإلغاء:</i>`,
        `أرسل رقم الخدمة في SMMTigers أو 0 للتنفيذ اليدوي:`
      );
      return true;
    }

    if (state.name === "ADMIN_SMM_MANUAL_PROVIDER_ID") {
      const cleaned = textTrim.replace(/^#/, "").trim();
      const isManualOnly = cleaned === "0" || cleaned.toLowerCase() === "manual" || cleaned === "-";
      let matchedProviderService = null;
      if (!isManualOnly) {
        matchedProviderService = getCachedSmmServiceById(cleaned, appStore);
      }
      setUserState(msg.from.id, "ADMIN_SMM_MANUAL_PRICE", {
        platformKey: state.platformKey,
        categoryKey: state.categoryKey,
        nameAr: state.nameAr,
        executionMode: isManualOnly ? "manual" : "provider",
        providerServiceId: isManualOnly ? null : cleaned,
        providerId: matchedProviderService?.providerId || null,
        providerName: matchedProviderService?.providerName || (isManualOnly ? "تنفيذ يدوي (المالك)" : "SMMTigers"),
        costUsdPer1000: Number(matchedProviderService?.rateUsdPer1000 || 0),
        defaultMin: Number(matchedProviderService?.min || 10),
        defaultMax: Number(matchedProviderService?.max || 100000),
        refill: Boolean(matchedProviderService?.refill),
      });

      const foundHint = matchedProviderService
        ? `\n💡 تم العثور على الخدمة بالكاش — تكلفتها بالموقع: <code>$${Number(matchedProviderService.rateUsdPer1000 || 0).toFixed(3)} / 1k</code>`
        : "";

      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `💰 <b>الخطوة 5/5 — سعر البيع للعملاء:</b>${foundHint}\n\n` +
        `أرسل الآن <b>سعر البيع بالدولار لكل 1,000</b> (مثال: <code>1.5</code> أو <code>0.80</code>):\n` +
        `<i>أو اكتب Cancel للإلغاء:</i>`,
        `أرسل سعر البيع بالدولار لكل 1,000 (مثال: 1.5):`
      );
      return true;
    }

    if (state.name === "ADMIN_SMM_MANUAL_PRICE") {
      const priceUsd = Number(textTrim.replace(/\$/g, "").trim());
      if (!Number.isFinite(priceUsd) || priceUsd <= 0 || priceUsd > 10000) {
        await safeSendHtmlOrText(bot, msg.chat.id, "⚠️ يرجى إرسال سعر صحيح بالدولار أكبر من 0 (مثال: <code>1.5</code>):", "⚠️ أرسل سعر صحيح بالدولار:");
        return true;
      }
      setUserState(msg.from.id, "ADMIN_SMM_MANUAL_LIMITS", {
        ...state,
        pricePer1000Usd: Number(priceUsd.toFixed(4)),
      });
      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `📏 <b>الخطوة الأخيرة (اختياري):</b>\n\n` +
        `أرسل <b>الحد الأدنى - الحد الأقصى</b> بهذا الشكل: <code>${state.defaultMin || 10}-${state.defaultMax || 100000}</code>\n` +
        `• أو أرسل علامة <code>-</code> لاعتماد الافتراضي فوراً.`,
        `أرسل الحدود مثل 10-50000 أو أرسل - للافتراضي:`
      );
      return true;
    }

    if (state.name === "ADMIN_SMM_MANUAL_LIMITS") {
      let min = Number(state.defaultMin || 10);
      let max = Number(state.defaultMax || 100000);
      if (textTrim !== "-") {
        const m = textTrim.match(/(\d+)\s*[-–:,]\s*(\d+)/);
        if (!m) {
          await safeSendHtmlOrText(bot, msg.chat.id, "⚠️ الصيغة غير صحيحة. أرسل مثل <code>10-50000</code> أو أرسل <code>-</code> للافتراضي:", "⚠️ أرسل مثل 10-50000 أو -:");
          return true;
        }
        min = Math.max(1, Number(m[1]));
        max = Math.max(min, Number(m[2]));
      }

      const added = appStore.addManualSmmService({
        platformKey: state.platformKey,
        categoryKey: state.categoryKey,
        nameAr: state.nameAr,
        pricePer1000Usd: state.pricePer1000Usd,
        costUsdPer1000: state.costUsdPer1000 || 0,
        min,
        max,
        executionMode: state.executionMode,
        providerId: state.providerId || null,
        providerName: state.providerName,
        providerServiceId: state.providerServiceId || null,
        refill: Boolean(state.refill),
      });
      clearUserState(msg.from.id);
      const card = buildSingleManualSmmMenu(appStore, added.id);
      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `✅ <b>تمت إضافة الخدمة اليدوية وتفعيلها بنجاح!</b>\n\n` + card.text,
        `✅ تمت إضافة الخدمة اليدوية بنجاح!`,
        { reply_markup: card.keyboard }
      );
      return true;
    }

    if (state.name === "ADMIN_SMM_MANUAL_EDIT_PRICE") {
      const priceUsd = Number(textTrim.replace(/\$/g, "").trim());
      if (!Number.isFinite(priceUsd) || priceUsd <= 0 || priceUsd > 10000) {
        await safeSendHtmlOrText(bot, msg.chat.id, "⚠️ يرجى إرسال سعر صحيح بالدولار أكبر من 0:", "⚠️ أرسل سعر صحيح بالدولار:");
        return true;
      }
      appStore.updateManualSmmService(state.manualId, { pricePer1000Usd: Number(priceUsd.toFixed(4)) });
      const mid = state.manualId;
      clearUserState(msg.from.id);
      const card = buildSingleManualSmmMenu(appStore, mid);
      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        `✅ <b>تم تحديث سعر الخدمة إلى $${priceUsd.toFixed(2)} لكل 1,000!</b>\n\n` + card.text,
        `✅ تم تحديث سعر الخدمة بنجاح!`,
        { reply_markup: card.keyboard }
      );
      return true;
    }

    // --- Owner User Search ---
    if (state.name === "ADMIN_AWAITING_USER_SEARCH") {
      clearUserState(msg.from.id);
      const qClean = textTrim.trim();
      const exactNumeric = /^\d+$/.test(qClean) ? appStore.findUserById(Number(qClean)) : null;
      if (exactNumeric) {
        const card = buildUserManageCard(appStore, exactNumeric.userId, "all", 0);
        await safeSendHtmlOrText(bot, msg.chat.id, card.text, card.text, { reply_markup: card.keyboard });
        return true;
      }

      const matches = typeof appStore.searchUsers === "function"
        ? appStore.searchUsers(qClean)
        : [appStore.findUserByQuery(qClean)].filter(Boolean);

      if (!matches.length) {
        await safeSendHtmlOrText(bot, msg.chat.id, `❌ لم يتم العثور على أي عميل يطابق: <code>${escapeHtml(qClean)}</code>`, `❌ لم يتم العثور على العميل.`, {
          reply_markup: {
            inline_keyboard: [
              [{ text: "🔍 بحث مرة أخرى", callback_data: "admin:search_user" }],
              [{ text: "🔙 إدارة العملاء", callback_data: "admin:users_hub" }],
            ],
          },
        });
        return true;
      }

      if (matches.length === 1) {
        const card = buildUserManageCard(appStore, matches[0].userId, "all", 0);
        await safeSendHtmlOrText(bot, msg.chat.id, card.text, card.text, { reply_markup: card.keyboard });
        return true;
      }

      const resultsMenu = buildUserSearchResultsMenu(matches, qClean);
      await safeSendHtmlOrText(bot, msg.chat.id, resultsMenu.text, resultsMenu.text, {
        reply_markup: resultsMenu.keyboard,
      });
      return true;
    }

    // --- WA Ready Providers (100% Isolated) Management States ---
    if (state.name === "ADMIN_AWAITING_WA_READY_KEY") {
      const apiKey = textTrim;
      const providerKey = state.providerKey || "wa_server1";
      if (!apiKey) {
        await safeSendHtmlOrText(bot, msg.chat.id, "⚠️ يرجى إرسال مفتاح صالح أو كتابة <code>Cancel</code> للإلغاء:", "⚠️ يرجى إرسال مفتاح صالح:");
        return true;
      }
      appStore.updateWaReadyProvider(providerKey, { apiKey });
      clearUserState(msg.from.id);
      const { buildSingleWaReadyProviderMenu } = require("../services/adminCommandCenterService");
      const updated = appStore.getWaReadyProvider(providerKey);
      const menu = buildSingleWaReadyProviderMenu("ar", updated);
      await safeSendHtmlOrText(bot, msg.chat.id, `✅ <b>تم تحديث مفتاح API لموقع واتساب [${escapeHtml(updated?.name || providerKey)}] بنجاح!</b>\n\n` + menu.text, `✅ تم تحديث مفتاح موقع واتساب!`, { reply_markup: menu.keyboard });
      return true;
    }

    if (state.name === "ADMIN_AWAITING_WA_READY_URL") {
      const baseUrl = normalizeApiUrl(textTrim);
      const providerKey = state.providerKey || "wa_server1";
      if (!baseUrl) {
        await safeSendHtmlOrText(bot, msg.chat.id, "⚠️ يرجى إرسال رابط صالح لموقع واتساب:", "⚠️ يرجى إرسال رابط صالح:");
        return true;
      }
      appStore.updateWaReadyProvider(providerKey, { baseUrl });
      clearUserState(msg.from.id);
      const { buildSingleWaReadyProviderMenu } = require("../services/adminCommandCenterService");
      const updated = appStore.getWaReadyProvider(providerKey);
      const menu = buildSingleWaReadyProviderMenu("ar", updated);
      await safeSendHtmlOrText(bot, msg.chat.id, `✅ <b>تم تحديث رابط موقع واتساب [${escapeHtml(updated?.name || providerKey)}] بنجاح!</b>\n\n` + menu.text, `✅ تم تحديث الرابط!`, { reply_markup: menu.keyboard });
      return true;
    }

    if (state.name === "ADMIN_AWAITING_WA_READY_NAME") {
      const name = textTrim;
      const providerKey = state.providerKey || "wa_server1";
      if (!name) {
        await safeSendHtmlOrText(bot, msg.chat.id, "⚠️ يرجى إرسال اسم صالح:", "⚠️ يرجى إرسال اسم صالح:");
        return true;
      }
      appStore.updateWaReadyProvider(providerKey, { name });
      clearUserState(msg.from.id);
      const { buildSingleWaReadyProviderMenu } = require("../services/adminCommandCenterService");
      const updated = appStore.getWaReadyProvider(providerKey);
      const menu = buildSingleWaReadyProviderMenu("ar", updated);
      await safeSendHtmlOrText(bot, msg.chat.id, `✅ <b>تم تحديث الاسم بنجاح!</b>\n\n` + menu.text, `✅ تم تحديث الاسم بنجاح!`, { reply_markup: menu.keyboard });
      return true;
    }

    if (state.name === "ADMIN_AWAITING_WA_READY_ADD_NAME") {
      const name = textTrim;
      if (!name) {
        await safeSendHtmlOrText(bot, msg.chat.id, "⚠️ يرجى إرسال اسم صحيح لموقع واتساب الجديد:", "⚠️ يرجى إرسال اسم صحيح:");
        return true;
      }
      setUserState(msg.from.id, "ADMIN_AWAITING_WA_READY_ADD_URL", { providerName: name });
      await safeSendHtmlOrText(bot, msg.chat.id, `🌐 <b>اسم الموقع:</b> ${escapeHtml(name)}\n\nأرسل الآن رابط الـ API (Base URL) الخاص بموقع أرقام واتساب:\n<i>مثال: https://hero-sms.com/stubs/handler_api.php</i>\n\nأو اكتب Cancel للإلغاء:`, `أرسل رابط الـ API:`);
      return true;
    }

    if (state.name === "ADMIN_AWAITING_WA_READY_ADD_URL") {
      const url = normalizeApiUrl(textTrim);
      if (!url) {
        await safeSendHtmlOrText(bot, msg.chat.id, "⚠️ يرجى إرسال رابط صالح لموقع واتساب:", "⚠️ يرجى إرسال رابط صالح:");
        return true;
      }
      setUserState(msg.from.id, "ADMIN_AWAITING_WA_READY_ADD_KEY", { providerName: state.providerName, url });
      await safeSendHtmlOrText(bot, msg.chat.id, `🔑 <b>اسم الموقع:</b> ${escapeHtml(state.providerName)}\n🌐 <b>الرابط:</b> <code>${escapeHtml(url)}</code>\n\nأرسل الآن مفتاح الـ API (API Key):\n\nأو اكتب Cancel للإلغاء:`, `أرسل مفتاح الـ API:`);
      return true;
    }

    if (state.name === "ADMIN_AWAITING_WA_READY_ADD_KEY") {
      const key = textTrim;
      if (!key) {
        await safeSendHtmlOrText(bot, msg.chat.id, "⚠️ يرجى إرسال مفتاح API صحيح:", "⚠️ يرجى إرسال مفتاح API صحيح:");
        return true;
      }
      const added = appStore.addWaReadyProvider({
        name: state.providerName,
        baseUrl: state.url,
        apiKey: key,
      });
      clearUserState(msg.from.id);
      const { buildSingleWaReadyProviderMenu } = require("../services/adminCommandCenterService");
      const menu = buildSingleWaReadyProviderMenu("ar", added);
      await safeSendHtmlOrText(bot, msg.chat.id, `✅ <b>تمت إضافة موقع أرقام واتساب الجاهزة بنجاح!</b>\n\n` + menu.text, `✅ تمت إضافة موقع واتساب!`, { reply_markup: menu.keyboard });
      return true;
    }

    // --- Restore Backup File State ---
    if (state.name === "ADMIN_AWAITING_BACKUP_FILE") {
      const axios = require("axios");
      const { verifyAndRestoreBackupBuffer } = require("../services/backupService");
      let restoredRes = null;

      if (msg.document) {
        try {
          const fileLink = await bot.getFileLink(msg.document.file_id);
          const fileRes = await axios.get(fileLink, { responseType: "arraybuffer" });
          const buf = Buffer.from(fileRes.data);
          restoredRes = verifyAndRestoreBackupBuffer(buf, { appStore, bot });
        } catch (dlErr) {
          logBotError("restoreBackup.download", dlErr);
          await safeSendHtmlOrText(bot, msg.chat.id, `❌ فشل استعادة الملف: ${escapeHtml(dlErr.message)}`, "فشل الاستعادة.");
          clearUserState(msg.from.id);
          return true;
        }
      } else if (textTrim) {
        try {
          const buf = Buffer.from(textTrim, "utf8");
          restoredRes = verifyAndRestoreBackupBuffer(buf, { appStore, bot });
        } catch (textErr) {
          logBotError("restoreBackup.text", textErr);
          await safeSendHtmlOrText(bot, msg.chat.id, `❌ فشل استعادة البيانات: ${escapeHtml(textErr.message)}`, "فشل الاستعادة.");
          clearUserState(msg.from.id);
          return true;
        }
      }

      if (!restoredRes || !restoredRes.ok) {
        await safeSendHtmlOrText(bot, msg.chat.id, "⚠️ لم يتم التعرف على ملف النسخة الاحتياطية أو تعذر استعادته.", "⚠️ فشل الاستعادة.");
        return true;
      }

      clearUserState(msg.from.id);
      await safeSendHtmlOrText(
        bot,
        msg.chat.id,
        [
          "✅ <b>تمت استعادة النسخة الاحتياطية بنجاح تام!</b>",
          "━━━━━━━━━━━━━━━━━━━",
          `• <b>الملفات المستعادة:</b> <code>${restoredRes.restoredFiles.join(", ")}</code>`,
          `• <b>العملاء:</b> <code>${restoredRes.usersCount}</code>`,
          `• <b>المعاملات:</b> <code>${restoredRes.transactionsCount}</code>`,
          `• <b>المخطط:</b> <code>${escapeHtml(restoredRes.schema)}</code>`,
          "",
          "🚀 <i>تم تحديث بيانات البوت واستئناف العمل بكامل كفاءته.</i>",
        ].join("\n"),
        "✅ تمت استعادة النسخة الاحتياطية بنجاح!",
        {
          reply_markup: {
            inline_keyboard: [[{ text: "👑 لوحة الإدارة", callback_data: "admin:panel" }]],
          },
        }
      );
      await sendAdminPanel(bot, msg.chat.id, { lang: adminLang, appStore });
      return true;
    }

    if (state.name === "ADMIN_AWAITING_EMOJI_BRAND") {
      if (!textTrim) {
        clearUserState(msg.from.id);
        await safeTelegramCall("emojiBrand.cancel", () =>
          bot.sendMessage(msg.chat.id, "تم إلغاء تعديل اسم البطاقة.", {
            reply_markup: { inline_keyboard: [[{ text: "🔙 الرموز المتحركة", callback_data: "admin:custom_emojis" }]] },
          })
        );
        return true;
      }
      const nextBrand = textTrim.slice(0, 64);
      appStore.setCustomEmojisConfig({ botBrandLabel: nextBrand });
      clearUserState(msg.from.id);
      await safeTelegramCall("emojiBrand.saved", () =>
        bot.sendMessage(
          msg.chat.id,
          `✅ تم تحديث اسم البوت في البطاقة إلى: <b>${escapeHtml(nextBrand)}</b>`,
          {
            parse_mode: "HTML",
            reply_markup: {
              inline_keyboard: [
                [{ text: "👁 معاينة القائمة", callback_data: "admin:emoji_preview", style: "primary" }],
                [{ text: "🔙 إدارة الرموز المتحركة", callback_data: "admin:custom_emojis" }],
              ],
            },
          }
        )
      );
      return true;
    }

    if (state.name === "ADMIN_AWAITING_EMOJI_SLOT") {
      const slotKey = state.slotKey;
      const slotMeta = CUSTOM_EMOJI_SLOTS.find((s) => s.key === slotKey);
      if (!slotMeta) {
        clearUserState(msg.from.id);
        await safeTelegramCall("emojiSlot.cancel", () =>
          bot.sendMessage(msg.chat.id, "تم الإلغاء.", {
            reply_markup: { inline_keyboard: [[{ text: "🔙 الرموز المتحركة", callback_data: "admin:custom_emojis" }]] },
          })
        );
        return true;
      }

      if (textTrim === "-") {
        appStore.updateCustomEmojiSlot(slotKey, "");
        clearUserState(msg.from.id);
        await safeTelegramCall("emojiSlot.cleared", () =>
          bot.sendMessage(msg.chat.id, `✅ تم إرجاع خانة <b>${escapeHtml(slotMeta.labelAr)}</b> للافتراضي.`, {
            parse_mode: "HTML",
            reply_markup: { inline_keyboard: [[{ text: "🔙 الرموز المتحركة", callback_data: "admin:custom_emojis" }]] },
          })
        );
        return true;
      }

      const extracted = extractCustomEmojisFromTelegramMessage(msg);
      const digitMatch = textTrim.match(/\b(\d{15,25})\b/);
      const chosenId = extracted.entityIds[0] || (digitMatch ? digitMatch[1] : "");

      if (!isValidCustomEmojiId(chosenId)) {
        await safeTelegramCall("emojiSlot.invalid", () =>
          bot.sendMessage(
            msg.chat.id,
            "❌ لم يتم العثور على إيموجي متحرك صالح.\nأرسل إيموجي متحرك (من بريميوم) أو رقماً صحيحاً مكوناً من 15-25 خانة، أو اكتب <code>Cancel</code>.",
            { parse_mode: "HTML" }
          )
        );
        return true;
      }

      appStore.updateCustomEmojiSlot(slotKey, chosenId);
      clearUserState(msg.from.id);
      await safeTelegramCall("emojiSlot.saved", () =>
        bot.sendMessage(
          msg.chat.id,
          `✅ تم حفظ الأيقونة المتحركة لخانة <b>${escapeHtml(slotMeta.labelAr)}</b>\n🆔 <code>${chosenId}</code>`,
          {
            parse_mode: "HTML",
            reply_markup: {
              inline_keyboard: [
                [{ text: "👁 معاينة القائمة", callback_data: "admin:emoji_preview", style: "primary" }],
                [{ text: "🔙 إدارة الرموز المتحركة", callback_data: "admin:custom_emojis" }],
              ],
            },
          }
        )
      );
      return true;
    }

    if (state.name === "ADMIN_AWAITING_EMOJI_IMPORT") {
      const extracted = extractCustomEmojisFromTelegramMessage(msg);
      const slotsPatch = {
        ...extracted.cardAssignments,
        ...extracted.buttonAssignments,
      };

      // If forwarded/sent plain custom emojis without recognizable text labels, fill card slots in order
      if (Object.keys(slotsPatch).length === 0 && extracted.entityIds.length > 0) {
        const orderKeys = ["card_home", "card_greet", "card_id", "card_balance", "card_brand_left", "card_brand_right"];
        extracted.entityIds.slice(0, orderKeys.length).forEach((id, idx) => {
          slotsPatch[orderKeys[idx]] = id;
        });
      }

      const totalFound = Object.keys(slotsPatch).length;
      if (totalFound === 0 && extracted.entityIds.length === 0) {
        await safeTelegramCall("emojiImport.noneFound", () =>
          bot.sendMessage(
            msg.chat.id,
            [
              "❌ لم يتم العثور على أي رموز متحركة (<code>custom_emoji_id</code>) داخل هذه الرسالة.",
              "",
              "💡 تأكد أنك قمت بتحويل رسالة تحتوي على إيموجيات متحركة من بوت أو من لوحة بريميوم.",
              "أو اكتب <code>Cancel</code> للإلغاء.",
            ].join("\n"),
            { parse_mode: "HTML" }
          )
        );
        return true;
      }

      appStore.setCustomEmojisConfig({ enabled: true, slots: slotsPatch });
      clearUserState(msg.from.id);

      const summaryLines = Object.entries(slotsPatch).map(([k, id]) => {
        const meta = CUSTOM_EMOJI_SLOTS.find((s) => s.key === k);
        return `• ${meta ? meta.labelAr : k}: <code>${id}</code>`;
      });

      await safeTelegramCall("emojiImport.done", () =>
        bot.sendMessage(
          msg.chat.id,
          [
            `✅ <b>تم استيراد وتركيب ${totalFound} أيقونة متحركة بنجاح!</b>`,
            "━━━━━━━━━━━━━━━━━━━",
            ...summaryLines,
            ...(extracted.unmatchedEntityIds.length > 0
              ? ["", "🧩 <b>رموز إضافية مستخرجة:</b>", ...extracted.unmatchedEntityIds.map((id) => `• <code>${id}</code>`)]
              : []),
          ].join("\n"),
          {
            parse_mode: "HTML",
            reply_markup: {
              inline_keyboard: [
                [{ text: "👁 معاينة القائمة الرئيسية الآن", callback_data: "admin:emoji_preview", style: "primary" }],
                [{ text: "🔙 إدارة الرموز المتحركة", callback_data: "admin:custom_emojis" }],
              ],
            },
          }
        )
      );
      return true;
    }

    return false;
  } catch (error) {
    logBotError("handleAdminState", error, { userId: msg.from?.id });
    return false;
  }
}

async function handleTextMessage(bot, msg, appStore) {
  try {
    if (isBlockedByMaintenance(msg.from?.id, appStore)) {
      await safeTelegramCall("text.maintenanceNotice", () =>
        bot.sendMessage(msg.chat.id, appStore.getMaintenanceMessage())
      );
      return;
    }

    const rawText = String(msg.text || "").trim();
    const user = appStore.getOrCreateUser(msg.from);

    if (!isAdminUser(user.userId) && user?.isBanned) {
      await safeTelegramCall("text.bannedNotice", () =>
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

    if (!isAdminUser(user.userId) && (!user.languageSelected || !user.isVerified)) {
      const ready = await ensureOnboardingComplete(bot, msg.chat.id, user);
      if (!ready) {
        return;
      }
    }

    const userReplyState = getUserState(msg.from.id);
    if (userReplyState && userReplyState.name === "USER_AWAITING_ADMIN_REPLY") {
      const lang = getUserLang(user);
      if (/^(?:cancel|إلغاء|الغاء)$/i.test(rawText)) {
        clearUserState(msg.from.id);
        await safeTelegramCall("support.reply.cancel", () =>
          bot.sendMessage(msg.chat.id, lang === "ar" ? "❌ تم إلغاء إرسال الرسالة." : "❌ Reply cancelled.")
        );
        return;
      }
      clearUserState(msg.from.id);
      if (ADMIN_ID) {
        await safeTelegramCall("support.reply.forward", () =>
          bot.sendMessage(
            ADMIN_ID,
            [
              "📩 <b>رسالة جديدة من العميل</b>",
              `👤 <b>الاسم:</b> ${escapeHtml(getDisplayName(user))}`,
              `🆔 <b>الآيدي:</b> <code>${user.userId}</code> ${user.username ? `(@${escapeHtml(user.username)})` : ""}`,
              "━━━━━━━━━━━━━━━━━━━",
              escapeHtml(rawText),
            ].join("\n"),
            {
              parse_mode: "HTML",
              reply_markup: {
                inline_keyboard: [
                  [
                    { text: "💬 الرد على العميل", callback_data: `admin:u_chat:${user.userId}:all:0`, style: "primary" },
                    { text: "👤 بطاقة العميل", callback_data: `admin:user_card:${user.userId}:all:0` },
                  ],
                ],
              },
            }
          )
        );
      }
      await safeTelegramCall("support.reply.ack", () =>
        bot.sendMessage(
          msg.chat.id,
          lang === "ar" ? "✅ تم إرسال رسالتك إلى الإدارة بنجاح." : "✅ Your message has been sent to support."
        )
      );
      return;
    }

    if (
      rawText === "الرئيسية 🏠" ||
      rawText === "🏠 الرئيسية" ||
      rawText === "الرئيسية" ||
      rawText === "Home 🏠" ||
      rawText === "🏠 Home" ||
      rawText === "Home"
    ) {
      clearUserState(msg.from.id);
      const ready = await ensureOnboardingComplete(bot, msg.chat.id, user);
      if (!ready) {
        return;
      }
      await sendMainMenu(bot, msg.chat.id, user);
      return;
    }

    const adminHandled = await handleAdminState(bot, msg, appStore);
    if (adminHandled) {
      return;
    }

    const virtualNumbersTextHandled = await handleVirtualNumbersTextInput(bot, msg, appStore);
    if (virtualNumbersTextHandled) {
      return;
    }

    const apiSettingsHandled = await handleApiSettingsTextInput(bot, msg, appStore);
    if (apiSettingsHandled) {
      return;
    }

    const socialBoostHandled = await handleSocialBoostTextInput(bot, msg, appStore);
    if (socialBoostHandled) {
      return;
    }

    const gameTopupHandled = await handleGameTopupTextInput(bot, msg, appStore);
    if (gameTopupHandled) {
      return;
    }

    const tgStarsHandled = await handleTgStarsTextInput(bot, msg, appStore);
    if (tgStarsHandled) {
      return;
    }

    const proAccountsHandled = await handleProAccountsTextInput(bot, msg, appStore);
    if (proAccountsHandled) {
      return;
    }

    const cloudServicesHandled = await handleCloudServicesTextInput(bot, msg, appStore);
    if (cloudServicesHandled) {
      return;
    }

    const temporaryEmailsHandled = await handleTemporaryEmailTextInput(bot, msg, appStore);
    if (temporaryEmailsHandled) {
      return;
    }

    const digitalServicesHandled = await handleDigitalServicesTextInput(bot, msg, appStore);
    if (digitalServicesHandled) {
      return;
    }

    const giftCodeHandled = await handleGiftCodeInput(bot, msg, appStore);
    if (giftCodeHandled) {
      return;
    }

    const customServiceHandled = await handleCustomServiceRequest(bot, msg, appStore);
    if (customServiceHandled) {
      return;
    }

    const topupHandled = await handleTopupAmountInput(bot, msg, appStore);
    if (topupHandled) {
      return;
    }

    const transferHandled = await handleTransferInput(bot, msg, appStore);
    if (transferHandled) {
      return;
    }

    const jeebState = getUserState(msg.from.id);
    if (jeebState && jeebState.name === "AWAITING_JEEB_PAYMENT") {
      const lang = getUserLang(user);
      const rawInput = String(msg.text || "")
        .replace(/\u066b/g, ".")
        .replace(/\u066c/g, "")
        .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
        .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
        .trim();

      if (/^(?:cancel|إلغاء|الغاء)$/i.test(rawInput)) {
        clearUserState(msg.from.id);
        await safeTelegramCall("jeeb.cancel", () =>
          bot.sendMessage(msg.chat.id, lang === "ar" ? "تم إلغاء تأكيد الدفع." : "Payment submission cancelled.")
        );
        return;
      }

      // Extract phone/alt + amount smoothly whether user sends "771234567 300", "300 771234567", or "300 ريال من 771234567"
      const tokens = rawInput
        .replace(/(?:ريال(?:\s*يمني)?|ر\.?\s*ي|yer|من|مبلغ|رقم|البديل)/gi, " ")
        .split(/[\s|,\-:]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      let txId = "";
      let amountLocal = 0;

      if (tokens.length === 1) {
        txId = tokens[0];
      } else if (tokens.length >= 2) {
        const cleanTok = (t) => t.replace(/^\+?967/, "");
        const looksLikeYemeniPhone = (t) => /^(?:00?967|967|0)?7[01378]\d{7}$/.test(t.replace(/[^\d]/g, ""));
        if (looksLikeYemeniPhone(tokens[0])) {
          txId = cleanTok(tokens[0]);
          amountLocal = Number(tokens[1]);
        } else if (looksLikeYemeniPhone(tokens[1])) {
          amountLocal = Number(tokens[0]);
          txId = cleanTok(tokens[1]);
        } else {
          // Alternative number + amount: pick longer token as alt/ref if numeric/alnum and shorter as amount
          const t0Num = Number(tokens[0]);
          const t1Num = Number(tokens[1]);
          if (Number.isFinite(t0Num) && t0Num > 0 && tokens[1].length >= 4 && (!Number.isFinite(t1Num) || tokens[0].length <= tokens[1].length)) {
            amountLocal = t0Num;
            txId = tokens[1];
          } else {
            txId = tokens[0];
            amountLocal = Number.isFinite(t1Num) && t1Num > 0 ? t1Num : 0;
          }
        }
      }

      if (!txId || txId.length < 4 || !Number.isFinite(amountLocal) || amountLocal <= 0) {
        await safeTelegramCall("jeeb.invalidTx", () =>
          bot.sendMessage(
            msg.chat.id,
            lang === "ar"
              ? "❌ أرسل <b>رقم حسابك أو الرقم البديل مع المبلغ</b> في رسالة واحدة (مثال: <code>771234567 300</code>)."
              : "❌ Send <b>your account or alternative number and Amount</b> separated by a space.",
            { parse_mode: "HTML" }
          )
        );
        return;
      }

      const cfg = getGatewayMethodConfig("jeeb", appStore);
      const minYer = Number(cfg?.min_local || 200);
      if (amountLocal < minYer) {
        await safeTelegramCall("jeeb.minYer", () =>
          bot.sendMessage(
            msg.chat.id,
            lang === "ar"
              ? `⚠️ الحد الأدنى للإيداع عبر جيب هو <code>${minYer} ر.ي</code>.`
              : `⚠️ Minimum Jaib deposit is <code>${minYer} YER</code>.`,
            { parse_mode: "HTML" }
          )
        );
        return;
      }

      const res = await submitGatewayTopupRequest(bot, appStore, {
        userId: msg.from.id,
        method: "jeeb",
        txId,
        amountLocal,
        source: "chat_jeeb",
      });

      if (!res.ok || !res.matched) {
        let errText = lang === "ar"
          ? `❌ ${escapeHtml(res.message || "لا توجد عملية مطابقة للشحن الخاص بك.")}`
          : "❌ No matching payment found.";
        if (res.error === "invalid_input") {
          errText = lang === "ar"
            ? "❌ تأكد من كتابة رقم حسابك أو الرقم البديل والمبلغ بشكل صحيح."
            : "❌ Invalid account/alt number or amount.";
        } else if (res.error === "rate_limited") {
          clearUserState(msg.from.id);
          errText = lang === "ar"
            ? "⏳ تم تجاوز الحد المسموح لمحاولات التحقق. يرجى المحاولة بعد 20 دقيقة."
            : "⏳ Too many failed attempts. Please try again in 20 minutes.";
        } else if (res.error === "amount_mismatch") {
          errText = lang === "ar"
            ? `⚠️ المبلغ غير مطابق (${res.receivedAmount} ${res.currency}).`
            : `⚠️ Amount mismatch (${res.receivedAmount} ${res.currency}).`;
        }
        await safeTelegramCall("jeeb.err", () => bot.sendMessage(msg.chat.id, errText, { parse_mode: "HTML" }));
        return;
      }

      clearUserState(msg.from.id);
      return;
    }

    const kuraimiState = getUserState(msg.from.id);
    if (
      kuraimiState &&
      (kuraimiState.name === "AWAITING_KURAIMI_POS_PAYMENT" || kuraimiState.name === "AWAITING_KURAIMI_BANK_PAYMENT")
    ) {
      const lang = getUserLang(user);
      const targetMethod = kuraimiState.name === "AWAITING_KURAIMI_BANK_PAYMENT" ? "kuraimi_bank" : "kuraimi_pos";
      const rawInput = String(msg.text || "")
        .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
        .trim();

      if (/^(?:cancel|إلغاء|الغاء)$/i.test(rawInput)) {
        clearUserState(msg.from.id);
        await safeTelegramCall("kuraimi.cancel", () =>
          bot.sendMessage(msg.chat.id, lang === "ar" ? "تم إلغاء تأكيد الدفع." : "Cancelled.")
        );
        return;
      }

      const numericTokens = rawInput.match(/\b\d+(?:\.\d{1,2})?\b/g) || [];
      const isPhoneOrRef = (tok) => {
        if (tok.includes(".")) return false;
        if (/^(?:00?967|967|0)?7[01378]\d{7}$/.test(tok)) return true;
        return tok.length >= 6;
      };
      const isBank = targetMethod === "kuraimi_bank";
      const amountToken =
        numericTokens.find((tok) => !isPhoneOrRef(tok) && Number(tok) > 0 && Number(tok) <= 10000000) ||
        numericTokens.find((tok) => Number(tok) > 0 && Number(tok) <= 10000000) ||
        null;
      const amountLocal = amountToken ? Number(amountToken) : 0;
      const refText = (amountToken ? rawInput.replace(amountToken, "") : rawInput).replace(/\s+/g, " ").trim();
      if (!Number.isFinite(amountLocal) || amountLocal <= 0 || !refText || refText.length < 4) {
        await safeTelegramCall("kuraimi.invalid", () =>
          bot.sendMessage(
            msg.chat.id,
            lang === "ar"
              ? isBank
                ? "❌ أرسل <b>المبلغ بالريال الشمالي + اسم المودِع</b> في رسالة واحدة.\n• مثال: <code>33000 ياسين محمد احمد اليمني</code>"
                : "❌ أرسل <b>المبلغ باليمني + رقم المرجع</b> في رسالة واحدة.\n• مثال: <code>1000 69934250</code>"
              : isBank
                ? "❌ Send <b>Amount (North YER) + Depositor Name</b> in one message.\n• Example: <code>33000 Yassin Mohammed Ahmed</code>"
                : "❌ Send <b>Amount (YER) + Reference Number</b> in one message.\n• Example: <code>1000 69934250</code>",
            { parse_mode: "HTML" }
          )
        );
        return;
      }

      const cfg = getGatewayMethodConfig(targetMethod, appStore);
      const minYer = Number(cfg?.min_local || 50);
      if (amountLocal < minYer) {
        await safeTelegramCall("kuraimi.minYer", () =>
          bot.sendMessage(
            msg.chat.id,
            lang === "ar" ? `⚠️ الحد الأدنى للإيداع هو <code>${minYer} ر.ي</code>.` : `⚠️ Minimum deposit is <code>${minYer} YER</code>.`,
            { parse_mode: "HTML" }
          )
        );
        return;
      }

      const res = await submitGatewayTopupRequest(bot, appStore, {
        userId: msg.from.id,
        method: targetMethod,
        txId: refText,
        amountLocal,
        source: `chat_${targetMethod}`,
      });

      if (!res.ok || !res.matched) {
        let errText = lang === "ar"
          ? `❌ ${escapeHtml(res.message || "لم تتم المطابقة")}`
          : "❌ No matching payment found.";
        if (res.error === "rate_limited") {
          clearUserState(msg.from.id);
          errText = lang === "ar"
            ? "⏳ تم تجاوز الحد المسموح لمحاولات التحقق. يرجى المحاولة بعد 20 دقيقة."
            : "⏳ Too many failed attempts. Please try again in 20 minutes.";
        } else if (res.error === "already_paid") {
          errText = lang === "ar"
            ? "⚠️ رقم المرجع هذا تم استخدامه وشحنه مسبقاً."
            : "⚠️ This reference number has already been claimed.";
        } else if (res.error === "amount_mismatch") {
          errText = lang === "ar"
            ? `⚠️ المبلغ غير مطابق (${escapeHtml(res.receivedAmount)} ${escapeHtml(res.currency || "YER")}). تأكد من المبلغ.`
            : `⚠️ Amount mismatch (${escapeHtml(res.receivedAmount)} ${escapeHtml(res.currency || "YER")}).`;
        } else if (res.error === "invalid_input") {
          errText = lang === "ar"
            ? isBank
              ? "❌ تأكد من كتابة المبلغ واسم المودِع بشكل صحيح (مثال: <code>33000 ياسين محمد احمد اليمني</code>)."
              : "❌ تأكد من كتابة المبلغ ورقم المرجع بشكل صحيح (مثال: <code>1000 69934250</code>)."
            : isBank
              ? "❌ Invalid amount or depositor name (e.g. <code>33000 Yassin Mohammed Ahmed</code>)."
              : "❌ Invalid amount or reference number (e.g. <code>1000 69934250</code>).";
        }
        await safeTelegramCall("kuraimi.noMatch", () => bot.sendMessage(msg.chat.id, errText, { parse_mode: "HTML" }));
        return;
      }

      clearUserState(msg.from.id);
      return;
    }

    const tgReadySearchHandled = await handleReadyTelegramSearchInput(bot, msg, appStore);
    if (tgReadySearchHandled) {
      return;
    }

    return;
  } catch (error) {
    logBotError("handleTextMessage", error, { userId: msg.from?.id });
  }
}

module.exports = {
  handleTextMessage,
  exportUsersList,
};






