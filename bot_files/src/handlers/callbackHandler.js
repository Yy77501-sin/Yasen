const { ADMIN_ID, isAdminUser, CRYPTO_PAY_TOKEN, CRYPTOMUS_MERCHANT_ID, SUPPORT_USERNAME, SUPPORT_URL, getRuntimePublicBaseUrl, PUBLIC_BASE_URL } = require("../config");
const { getAccountingService } = require("../services/accountingService");
const { SERVICE_KEYS } = require("../constants/menu");
const { getArray, t, getUserLang } = require("../locales");
const { escapeHtml, RUB_PER_USD, formatUsdInCurrency, formatRubInCurrency, getUserUsdBalance, formatUsdPrice, getUserDisplayCurrency, formatUserBalance } = require("../utils/formatters");
const { getUserApiStats } = require("../services/apiKeyService");
const { sendPlaceholderReply } = require("../services/menuService");
const {
  ensureUserSubscribed,
  checkAllRequiredChannels,
  buildForceJoinPayload,
  publishActivationSuccess,
} = require("../services/channelService");
const {
  sendLanguageMenu,
  sendCaptchaChallenge,
  handleCaptchaRefresh,
} = require("./startHandler");
const {
  sendMainMenu,
  sendDigitalHubMenu,
  sendApiKeyMenu,
  sendApiKeyRegenConfirm,
  sendPolicyMenu,
  sendMoreMenu,
  sendAccountMenu,
  sendAccountProfile,
  sendTransactionHistory,
  sendVipInfo,
  sendReferralMenu,
  sendReferralStats,
  sendSettingsMenu,
  sendCurrencyMenu,
  sendChannelsMenu,
  sendPublicStats,
  sendTransferHome,
  sendTransferPrompt,
  sendTransferConfirm,
  sendTransferHistory,
  sendNotificationSettings,
  sendGiftCodePrompt,
  sendAdminPanel,
  sendServicePricesMenu,
  sendServiceToggleMenu,
} = require("../services/profileService");
const {
  sendTopupHome,
  sendCountryTopupMenu,
  sendStarsPrompt,
  sendCryptoAssetPrompt,
  sendCryptoAmountPrompt,
  sendCryptomusUsdPrompt,
  sendJeebTopupMenu,
  sendKuraimiPosMenu,
  sendKuraimiBankMenu,
  sendGatewayWebAppLauncher,
  sendPlaceholderTopupMethod,
  createStarsInvoice,
  getGatewayMethodConfig,
} = require("../services/topupService");
const {
  sendVirtualNumbersMenu,
  sendVirtualNumbersServerSelectionMenu,
  sendVirtualNumbersOffersMenu,
  sendSocialBoostMenu,
  sendSocialBoostCategoriesMenu,
  sendSocialBoostServicesMenu,
  sendSocialBoostServiceDetails,
  sendSocialAccountsMenu,
  sendSocialAccountsPlatformsMenu,
  sendServiceSelectionPlaceholder,
  sendCloudServicesMenu,
  sendTemporaryEmailsMenu,
  buildMockTempEmailSession,
  buildTempEmailText,
  sendTempEmailSession,
  getMockTempEmailMessages,
  sendVirtualVisaMenu,
  sendOtherServicesMenu,
  sendCustomServicePrompt,
} = require("../services/serviceMenusService");
const { sendProAccountsHome, handleProAccountsCallback } = require("../services/proAccountsFlowService");
const { handleTgStarsCallback } = require("../services/tgStarsFlowService");
const { sendCloudServicesHome, handleCloudServicesCallback } = require("../services/cloudServicesFlowService");
const { handleDigitalServicesCallback } = require("../services/digitalServicesFlowService");
const {
  sendGameTopupCategoriesMenu,
  sendGameTopupGamesMenu,
  sendGameTopupPackagesMenu,
  startGameTopupIdInput,
  handleGameTopupCallback,
} = require("../services/gameTopupFlowService");
const { sendGrizzlyCountriesMenu, sendGrizzlyCountryDetails } = require("../services/grizzlyMenuService");
const { requestNumber, getSmsStatus, cancelNumber } = require("../services/grizzlyService");
const { getTempEmailActionsKeyboard } = require("../keyboards/serviceMenusKeyboard");
const { setUserState, getUserState, clearUserState, clearAllStates } = require("../services/stateStore");
const { safeTelegramCall } = require("../services/telegramSafe");
const { getRecentErrors, logBotError, clearBotErrors } = require("../services/errorLogger");
const { exportUsersList } = require("./messageHandler");
const {
  handleTemporaryEmailCallback,
  buildAdminUploadRootText,
  buildAdminUploadInputText,
  getTempEmailGroup,
  getTempEmailOptionBySku,
} = require("../services/tempEmailFlowService");
const {
  buildSmsProvidersMenu,
  buildSingleSmsProviderMenu,
  buildSmmProvidersMenu,
  buildSingleSmmProviderMenu,
  buildTgReadyProvidersMenu,
  buildSingleTgReadyProviderMenu,
  checkSmsProviderBalance,
  checkSmmProviderBalance,
  checkAllProviders,
  buildProviderCheckReport,
} = require("../services/providerManagementService");
const {
  fetchAndCacheSmmServices,
  checkSmmOrderStatus,
  requestSmmOrderRefill,
  getPlatformDef,
  normalizeSmmServerKey,
  sanitizePublicSmmText,
  PLATFORM_DEFS,
  CATEGORY_DEFS,
  CATEGORY_ORDER,
} = require("../services/smmCacheService");
const {
  setReadyOrigin,
  setSelectedReadyServer,
  resolvePublicServerKey,
  sendReadyServersMenu,
  sendReadyTelegramMenu,
  sendReadyWhatsAppMenu,
  sendReadyCountryDetails,
  sendCountryDetails,
  executeReadyBuy,
  executeReadyTelegramBuy,
  handleCheckSms,
  handleCancelSms,
  handleStormTgLogout,
  handleTgstorexResendCode,
} = require("../services/telegramReadyService");
const {
  buildServiceHub,
  buildWaReadyProvidersMenu,
  buildSingleWaReadyProviderMenu,
  buildSingleServiceCheckReport,
  buildFinancialCenterReport,
  buildDiagnosticsReport,
  buildOrdersLogMenu,
  buildUsersHubMenu,
  buildUsersGridMenu,
  buildUserManageCard,
  buildUserTransactionsCard,
  buildChannelStatusReport,
  buildJeebAdminHub,
  buildJeebIncomingLogMenu,
  buildKuraimiIncomingLogMenu,
  buildKuraimiMacroDroidGuide,
  buildKuraimiBankIncomingLogMenu,
  buildKuraimiBankMacroDroidGuide,
  buildKuraimiBankManageMenu,
  buildMacroDroidGuideText,
  buildJeebMacroDroidOnlyGuide,
  buildMacroDroidHub,
  buildSmmRenderGuideMenu,
  buildManualSmmListMenu,
  buildSingleManualSmmMenu,
  buildPaymentMethodsHub,
  buildBackupManagerHub,
  buildKuraimiManageMenu,
  buildBinanceManageMenu,
  buildStarsManageMenu,
  buildCryptoManageMenu,
} = require("../services/adminCommandCenterService");
const {
  CUSTOM_EMOJI_SLOTS,
  buildCustomEmojiHub,
  clearRuntimeCustomEmojisBlock,
} = require("../services/customEmojiService");

function resolveGrizzlyAppLabel(lang, serviceCode) {
  const { getGrizzlyServiceCode } = require("../constants/grizzly");
  const topApps = getArray(lang, "virtualNumbers_topApps");
  const otherPages = getArray(lang, "virtualNumbers_otherPages");
  const otherApps = Array.isArray(otherPages) ? otherPages.flat() : [];
  const allApps = [...topApps, ...otherApps];
  return allApps.find((label) => getGrizzlyServiceCode(label) === serviceCode) || serviceCode || "Grizzly";
}

function buildVerifyUrl(serviceCode, number) {
  const normalizedNumber = String(number || "").replace(/[^\d+]/g, "");
  if (serviceCode === "tg") {
    return `https://t.me/+${normalizedNumber.replace(/^\+/, "")}`;
  }
  return `https://wa.me/${normalizedNumber.replace(/^\+/, "")}`;
}

function buildPurchaseReceipt(lang, { number, countryData, countryId, appName, finalPriceRub, statusLine }) {
  const countryLabel = lang === "ar"
    ? countryData.name_ar
    : t(lang, `grizzly_country_${countryId}`) || countryData.name_ar;

  return [
    lang === "ar" ? "لقد تم طلب الرقم بنجاح ✅" : "The number has been ordered successfully ✅",
    "",
    `${t(lang, "virtualNumbers_receipt_number")} : <code>+${number}</code>`,
    `${t(lang, "virtualNumbers_receipt_country")} : ${countryLabel} ${countryData.flag}`,
    `${t(lang, "virtualNumbers_receipt_app")} : ${appName}`,
    `${t(lang, "virtualNumbers_receipt_price")} : ${formatRubInCurrency(finalPriceRub, "USD", RUB_PER_USD, { precise: true })}`,
    "---------------------------",
    `${t(lang, "virtualNumbers_receipt_status")} : ${statusLine}`,
    "---------------------------",
    lang === "ar"
      ? "* لديك 20 دقيقة لإلغاء الرقم قبل الحذف"
      : "* You have 20 minutes to cancel the number before deletion",
  ].join("\n");
}

async function ensureAdmin(bot, query) {
  if (isAdminUser(query.from?.id)) {
    return true;
  }

  await safeTelegramCall("ensureAdmin", () =>
    bot.answerCallbackQuery(query.id, {
      text: "❌ هذه اللوحة مخصصة للمالك فقط",
      show_alert: true,
    })
  );
  return false;
}

async function handleAdminCallbacks(bot, query, appStore) {
  try {
    if (!(await ensureAdmin(bot, query))) {
      return true;
    }

    const chatId = query.message?.chat?.id || query.from?.id;
    const messageId = query.message?.message_id;
    const services = appStore.getServices();

    switch (query.data) {
      case "admin:panel":
        clearUserState(query.from.id);
        await sendAdminPanel(bot, chatId, { messageId, lang: getUserLang(appStore.findUserById(query.from.id)), appStore });
        return true;

      case "admin:toggle_maintenance": {
        const result = appStore.toggleMaintenanceMode();
        const alertText = result.maintenanceMode
          ? `🔴 تم إيقاف البوت والتطبيق المصغر للصيانة.\nالرسالة: Bot stopped update`
          : "🟢 تم تشغيل البوت وعاد للعمل للجميع.";
        await safeTelegramCall("admin.toggleMaintenance.answer", () =>
          bot.answerCallbackQuery(query.id, { text: alertText, show_alert: true })
        );
        await sendAdminPanel(bot, chatId, {
          messageId,
          lang: getUserLang(appStore.findUserById(query.from.id)),
          appStore,
        });
        return true;
      }

      case "admin:payment_methods": {
        clearUserState(query.from.id);
        const menu = buildPaymentMethodsHub(appStore);
        await safeTelegramCall("admin.paymentMethods", () =>
          bot.editMessageText(menu.text, {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: "HTML",
            reply_markup: menu.keyboard,
          })
        );
        return true;
      }

      case "admin:kuraimi_bank_manage": {
        clearUserState(query.from.id);
        const menu = buildKuraimiBankManageMenu(appStore);
        await safeTelegramCall("admin.kuraimiBankManage", () =>
          bot.editMessageText(menu.text, {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: "HTML",
            disable_web_page_preview: true,
            reply_markup: menu.keyboard,
          })
        );
        return true;
      }

      case "admin:kuraimi_bank_incoming": {
        clearUserState(query.from.id);
        const menu = buildKuraimiBankIncomingLogMenu(appStore);
        await safeTelegramCall("admin.kuraimiBankIncoming", () =>
          bot.editMessageText(menu.text, {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: "HTML",
            reply_markup: menu.keyboard,
          })
        );
        return true;
      }

      case "admin:kuraimi_bank_guide": {
        clearUserState(query.from.id);
        const menu = buildKuraimiBankMacroDroidGuide(appStore);
        await safeTelegramCall("admin.kuraimiBankGuide", () =>
          bot.editMessageText(menu.text, {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: "HTML",
            disable_web_page_preview: true,
            reply_markup: menu.keyboard,
          })
        );
        return true;
      }

      case "admin:kuraimi_bank_toggle": {
        const cur = typeof appStore.getKuraimiBankSettings === "function" ? appStore.getKuraimiBankSettings() : { enabled: true };
        if (typeof appStore.updateKuraimiBankSettings === "function") {
          appStore.updateKuraimiBankSettings({ enabled: !(cur.enabled !== false) });
        }
        const menu = buildKuraimiBankManageMenu(appStore);
        await safeTelegramCall("admin.kuraimiBankToggle", () =>
          bot.editMessageText(menu.text, {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: "HTML",
            disable_web_page_preview: true,
            reply_markup: menu.keyboard,
          })
        );
        return true;
      }

      case "admin:kuraimi_bank_import_sms":
        setUserState(query.from.id, "ADMIN_KURAIMI_BANK_IMPORT_SMS");
        await safeTelegramCall("admin.kuraimiBankImportSms", () =>
          bot.sendMessage(
            chatId,
            [
              "📥 <b>استيراد وتسجيل رسالة إيداع حساب بنك الكريمي (شمالي)</b>",
              "━━━━━━━━━━━━━━━━━━━",
              "أرسل أو ألصق الآن نص رسالة الإيداع كما وصلتك من بنك الكريمي، مثال:",
              "<code>أودع/ياسين محمد احمد علي اليمني لحسابك مبلغ 33000 رصيدك 33022.6 YER</code>",
              "",
              "أو اكتب <code>Cancel</code> للإلغاء:",
            ].join("\n"),
            {
              parse_mode: "HTML",
              reply_markup: {
                inline_keyboard: [[{ text: "❌ إلغاء", callback_data: "admin:kuraimi_bank_manage" }]],
              },
            }
          )
        );
        return true;

      case "admin:kuraimi_bank_set_account":
        setUserState(query.from.id, "ADMIN_KURAIMI_BANK_SET_ACCOUNT");
        await safeTelegramCall("admin.kuraimiBankSetAccount", () =>
          bot.sendMessage(
            chatId,
            "✏️ <b>تحديث رقم حساب بنك الكريمي (شمالي)</b>\n\nأرسل الآن رقم الحساب المستلم:\nأو اكتب <code>Cancel</code> للإلغاء:",
            { parse_mode: "HTML" }
          )
        );
        return true;

      case "admin:kuraimi_bank_set_name":
        setUserState(query.from.id, "ADMIN_KURAIMI_BANK_SET_NAME");
        await safeTelegramCall("admin.kuraimiBankSetName", () =>
          bot.sendMessage(
            chatId,
            "👤 <b>تحديث اسم صاحب حساب بنك الكريمي</b>\n\nأرسل الاسم الذي يظهر للعملاء (أو <code>-</code> لمسحه، أو <code>Cancel</code> للإلغاء):",
            { parse_mode: "HTML" }
          )
        );
        return true;

      case "admin:kuraimi_bank_set_rate":
        setUserState(query.from.id, "ADMIN_KURAIMI_BANK_SET_RATE");
        await safeTelegramCall("admin.kuraimiBankSetRate", () =>
          bot.sendMessage(
            chatId,
            "💱 <b>تعديل سعر صرف الريال الشمالي (حساب بنك الكريمي)</b>\n\nأرسل كم ريال شمالي يساوي <code>$1.00</code> (مثال: <code>540</code>):\nأو اكتب <code>Cancel</code> للإلغاء:",
            { parse_mode: "HTML" }
          )
        );
        return true;

      case "admin:kuraimi_bank_set_south_rate":
        setUserState(query.from.id, "ADMIN_KURAIMI_BANK_SET_SOUTH_RATE");
        await safeTelegramCall("admin.kuraimiBankSetSouthRate", () =>
          bot.sendMessage(
            chatId,
            "📌 <b>تعديل سعر صرف الريال الجنوبي (مرجع وتنبيه للعملاء)</b>\n\nأرسل كم ريال جنوبي يساوي <code>$1.00</code> (مثال: <code>1650</code>):\nأو اكتب <code>Cancel</code> للإلغاء:",
            { parse_mode: "HTML" }
          )
        );
        return true;

      case "admin:kuraimi_bank_set_min":
        setUserState(query.from.id, "ADMIN_KURAIMI_BANK_SET_MIN");
        await safeTelegramCall("admin.kuraimiBankSetMin", () =>
          bot.sendMessage(
            chatId,
            "📉 <b>تعديل الحد الأدنى للإيداع عبر حساب بنك الكريمي</b>\n\nأرسل أقل مبلغ مسموح بالريال الشمالي (مثال: <code>50</code>):\nأو اكتب <code>Cancel</code> للإلغاء:",
            { parse_mode: "HTML" }
          )
        );
        return true;

      case "admin:kuraimi_manage": {
        clearUserState(query.from.id);
        const menu = buildKuraimiManageMenu(appStore);
        await safeTelegramCall("admin.kuraimiManage", () =>
          bot.editMessageText(menu.text, {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: "HTML",
            disable_web_page_preview: true,
            reply_markup: menu.keyboard,
          })
        );
        return true;
      }

      case "admin:kuraimi_incoming": {
        clearUserState(query.from.id);
        const menu = buildKuraimiIncomingLogMenu(appStore);
        await safeTelegramCall("admin.kuraimiIncoming", () =>
          bot.editMessageText(menu.text, {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: "HTML",
            reply_markup: menu.keyboard,
          })
        );
        return true;
      }

      case "admin:kuraimi_guide": {
        clearUserState(query.from.id);
        const menu = buildKuraimiMacroDroidGuide(appStore);
        await safeTelegramCall("admin.kuraimiGuide", () =>
          bot.editMessageText(menu.text, {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: "HTML",
            disable_web_page_preview: true,
            reply_markup: menu.keyboard,
          })
        );
        return true;
      }

      case "admin:kuraimi_import_sms":
        setUserState(query.from.id, "ADMIN_KURAIMI_IMPORT_SMS");
        await safeTelegramCall("admin.kuraimiImportSms", () =>
          bot.sendMessage(
            chatId,
            [
              "📥 <b>استيراد وتسجيل رسالة إيداع كريمي يدوياً</b>",
              "━━━━━━━━━━━━━━━━━━━",
              "أرسل أو ألصق الآن نص رسالة الإيداع كما وصلتك من الكريمي (مثال: <code>تم إيداع مبلغ 1000.0 YERمن: ياسين محمدالمرجع: 69934250</code>).",
              "",
              "✅ سيقوم البوت تلقائياً بـ:",
              "1) قراءة المبلغ واسم المرسل ورقم المرجع وتسجيلها في السجل.",
              "2) مطابقة وشحن العميل فوراً إذا كان قد أرسل طلب تحقق مسبقاً، أو تجهيزها له فور ضغطه «تحقق من الدفع».",
              "",
              "أو اكتب <code>Cancel</code> للإلغاء:",
            ].join("\n"),
            {
              parse_mode: "HTML",
              reply_markup: {
                inline_keyboard: [[{ text: "❌ إلغاء", callback_data: "admin:kuraimi_manage" }]],
              },
            }
          )
        );
        return true;

      case "admin:kuraimi_set_account":
        setUserState(query.from.id, "ADMIN_KURAIMI_SET_ACCOUNT");
        await safeTelegramCall("admin.kuraimiSetAccount", () =>
          bot.sendMessage(
            chatId,
            "✏️ <b>تحديث رقم نقطة مشتريات / حساب الكريمي (حاسب)</b>\n\nأرسل الآن رقم نقطة المشتريات أو رقم حساب الكريمي المستلم للدفعات:\nأو اكتب <code>Cancel</code> للإلغاء:",
            { parse_mode: "HTML" }
          )
        );
        return true;

      case "admin:kuraimi_set_name":
        setUserState(query.from.id, "ADMIN_KURAIMI_SET_NAME");
        await safeTelegramCall("admin.kuraimiSetName", () =>
          bot.sendMessage(
            chatId,
            "👤 <b>تحديث اسم المستلم في الكريمي</b>\n\nأرسل الاسم الذي يظهر للعملاء (أو <code>-</code> لمسحه، أو <code>Cancel</code> للإلغاء):",
            { parse_mode: "HTML" }
          )
        );
        return true;

      case "admin:kuraimi_set_rate":
        setUserState(query.from.id, "ADMIN_KURAIMI_SET_RATE");
        await safeTelegramCall("admin.kuraimiSetRate", () =>
          bot.sendMessage(
            chatId,
            "💱 <b>تعديل سعر صرف الدولار لنقطة الكريمي</b>\n\nأرسل كم ريال يمني يساوي <code>$1.00</code> (مثال: <code>535</code>):\nأو اكتب <code>Cancel</code> للإلغاء:",
            { parse_mode: "HTML" }
          )
        );
        return true;

      case "admin:kuraimi_set_min":
        setUserState(query.from.id, "ADMIN_KURAIMI_SET_MIN");
        await safeTelegramCall("admin.kuraimiSetMin", () =>
          bot.sendMessage(
            chatId,
            "📉 <b>تعديل الحد الأدنى للإيداع عبر الكريمي</b>\n\nأرسل أقل مبلغ مسموح بالريال اليمني (مثال: <code>200</code>):\nأو اكتب <code>Cancel</code> للإلغاء:",
            { parse_mode: "HTML" }
          )
        );
        return true;

      case "admin:binance_manage": {
        clearUserState(query.from.id);
        const menu = buildBinanceManageMenu(appStore);
        await safeTelegramCall("admin.binanceManage", () =>
          bot.editMessageText(menu.text, {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: "HTML",
            reply_markup: menu.keyboard,
          })
        );
        return true;
      }

      case "admin:binance_set_id":
        setUserState(query.from.id, "ADMIN_BINANCE_SET_ID");
        await safeTelegramCall("admin.binanceSetId", () =>
          bot.sendMessage(
            chatId,
            "🪙 <b>تحديث معرف باينانس (Binance Pay ID)</b>\n\nأرسل الآن رقم Pay ID الخاص بحسابك في باينانس:\nأو اكتب <code>Cancel</code> للإلغاء:",
            { parse_mode: "HTML" }
          )
        );
        return true;

      case "admin:binance_set_name":
        setUserState(query.from.id, "ADMIN_BINANCE_SET_NAME");
        await safeTelegramCall("admin.binanceSetName", () =>
          bot.sendMessage(
            chatId,
            "👤 <b>تحديث اسم/ملاحظة حساب باينانس</b>\n\nأرسل الاسم الظاهر للعملاء (أو <code>-</code> لمسحه، أو <code>Cancel</code> للإلغاء):",
            { parse_mode: "HTML" }
          )
        );
        return true;

      case "admin:binance_set_min":
        setUserState(query.from.id, "ADMIN_BINANCE_SET_MIN");
        await safeTelegramCall("admin.binanceSetMin", () =>
          bot.sendMessage(
            chatId,
            "📉 <b>تعديل الحد الأدنى للإيداع عبر باينانس ($)</b>\n\nأرسل الحد الأدنى بالدولار (مثال: <code>1</code> أو <code>5</code>):\nأو اكتب <code>Cancel</code> للإلغاء:",
            { parse_mode: "HTML" }
          )
        );
        return true;

      case "admin:binance_test_api": {
        const { testBinanceConnection } = require("../services/binanceApiService");
        const res = await testBinanceConnection();
        const report = !res.configured
          ? "❌ <b>مفاتيح Binance API غير مضبوطة!</b>\nأضف <code>BINANCE_API_KEY</code> و <code>BINANCE_API_SECRET</code> في متغيرات البيئة على Render."
          : [
              "🧪 <b>نتيجة اختبار ربط Binance API</b>",
              "━━━━━━━━━━━━━━━━━━━",
              `• <b>إيداعات Spot (العملات الرقمية):</b> ${res.spotOk ? "🟢 متصل بنجاح" : `🔴 ${escapeHtml(res.spotError || "فشل")}`}`,
              `• <b>سجل Binance Pay:</b> ${res.payOk ? "🟢 متصل بنجاح" : `⚠️ ${escapeHtml(res.payError || "فشل")}`}`,
              `• <b>تزامن التوقيت:</b> <code>${Number(res.serverTimeOffsetMs || 0)}ms</code>`,
              ...(res.geoBlocked
                ? ["", "⚠️ <b>ملاحظة الحظر الجغرافي (HTTP 451):</b> بعض خوادم Render الأمريكية محظورة لدى باينانس. إذا استمر 451، أضف <code>BINANCE_PROXY_URL</code> أو انقل الخدمة إلى منطقة EU/Singapore في Render."]
                : []),
            ].join("\n");
        await safeTelegramCall("admin.binanceTestApi", () =>
          bot.sendMessage(chatId, report, { parse_mode: "HTML" })
        );
        return true;
      }

      case "admin:binance_sync_now": {
        const { syncBinanceApiPayments } = require("../services/topupVerificationService");
        const res = await syncBinanceApiPayments(bot, appStore, { reason: "admin_manual", force: true });
        const report = !res.configured
          ? "❌ <b>مفاتيح Binance API غير مضافة بعد في Render.</b>"
          : [
              "🔄 <b>نتيجة مزامنة إيداعات باينانس</b>",
              "━━━━━━━━━━━━━━━━━━━",
              `• <b>Binance Pay المستورد:</b> <code>${Number(res.payFetched || 0)}</code> (جديد: <code>${Number(res.payAdded || 0)}</code> | مطابَق: <code>${Number(res.payMatched || 0)}</code>)`,
              `• <b>إيداعات الكريبتو Spot:</b> <code>${Number(res.spotFetched || 0)}</code> (جديد: <code>${Number(res.spotAdded || 0)}</code> | مطابَق: <code>${Number(res.spotMatched || 0)}</code>)`,
              ...(res.payError ? [`• <b>تنبيه Pay:</b> ${escapeHtml(res.payError)}`] : []),
              ...(res.spotError ? [`• <b>تنبيه Spot:</b> ${escapeHtml(res.spotError)}`] : []),
            ].join("\n");
        await safeTelegramCall("admin.binanceSyncNow", () =>
          bot.sendMessage(chatId, report, { parse_mode: "HTML" })
        );
        return true;
      }

      case "admin:stars_manage": {
        clearUserState(query.from.id);
        const menu = buildStarsManageMenu(appStore);
        await safeTelegramCall("admin.starsManage", () =>
          bot.editMessageText(menu.text, {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: "HTML",
            reply_markup: menu.keyboard,
          })
        );
        return true;
      }

      case "admin:stars_set_rate":
        setUserState(query.from.id, "ADMIN_STARS_SET_RATE");
        await safeTelegramCall("admin.starsSetRate", () =>
          bot.sendMessage(
            chatId,
            "⭐ <b>تعديل سعر نجوم تيليجرام</b>\n\nأرسل عدد النجوم المطلوبة مقابل <code>$1.00</code> (مثال: <code>50</code> أو <code>60</code>):\nأو اكتب <code>Cancel</code> للإلغاء:",
            { parse_mode: "HTML" }
          )
        );
        return true;

      case "admin:crypto_manage": {
        clearUserState(query.from.id);
        const menu = buildCryptoManageMenu(appStore);
        await safeTelegramCall("admin.cryptoManage", () =>
          bot.editMessageText(menu.text, {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: "HTML",
            disable_web_page_preview: true,
            reply_markup: menu.keyboard,
          })
        );
        return true;
      }

      case "admin:macrodroid_hub": {
        clearUserState(query.from.id);
        const menu = buildMacroDroidHub(appStore);
        await safeTelegramCall("admin.macrodroidHub", () =>
          bot.editMessageText(menu.text, {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: "HTML",
            disable_web_page_preview: true,
            reply_markup: menu.keyboard,
          })
        );
        return true;
      }

      case "admin:macrodroid_test": {
        const { parseGatewaySmsPayload } = require("../services/topupVerificationService");
        const sampleJaib = parseGatewaySmsPayload({
          app: "Jaib",
          text: "تم استلام مبلغ 1000 ريال من الرقم 771234567 رصيدك الحالي 5000 ريال",
        });
        const sampleKuraimi = parseGatewaySmsPayload({
          defaultMethod: "kuraimi_pos",
          text: "تم إيداع مبلغ 1000.0 YERمن: ياسين محمدالمرجع: 69934250",
        });
        if (typeof appStore.recordWebhookAttempt === "function") {
          appStore.recordWebhookAttempt({
            path: "/webhook/kuraimi",
            status: 200,
            outcome: "self_test_ok",
            detail: `jeeb=${sampleJaib.amountLocal} kuraimi=${sampleKuraimi.amountLocal} ref=${sampleKuraimi.txId}`,
            preview: "Admin MacroDroid diagnostic self-test",
          });
        }
        await safeTelegramCall("admin.macrodroidTest.toast", () =>
          bot.answerCallbackQuery(query.id, {
            text: sampleJaib.ok && sampleKuraimi.ok
              ? "✅ محرك MacroDroid يعمل بنجاح!"
              : "⚠️ فحص محرك MacroDroid مكتمل",
            show_alert: false,
          })
        );
        const menu = buildMacroDroidHub(appStore);
        await safeTelegramCall("admin.macrodroidTest.edit", () =>
          bot.editMessageText(
            `${menu.text}\n\n🧪 <b>نتيجة الاختبار الداخلي:</b>\n• جيب: ${sampleJaib.ok ? `✅ (${sampleJaib.amountLocal} YER / ${sampleJaib.senderPhoneNormalized})` : "❌"}\n• كريمي: ${sampleKuraimi.ok ? `✅ (${sampleKuraimi.amountLocal} YER / مرجع: ${sampleKuraimi.txId}${sampleKuraimi.senderName ? ` / ${escapeHtml(sampleKuraimi.senderName)}` : ""})` : "❌"}`,
            {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              disable_web_page_preview: true,
              reply_markup: menu.keyboard,
            }
          )
        );
        return true;
      }

      case "admin:backup_manager": {
        clearUserState(query.from.id);
        const menu = buildBackupManagerHub(appStore);
        await safeTelegramCall("admin.backupManager", () =>
          bot.editMessageText(menu.text, {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: "HTML",
            reply_markup: menu.keyboard,
          })
        );
        return true;
      }

      case "admin:custom_emojis": {
        clearUserState(query.from.id);
        const hub = buildCustomEmojiHub(appStore);
        await safeTelegramCall("admin.customEmojis", () =>
          bot.editMessageText(hub.text, {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: "HTML",
            reply_markup: hub.keyboard,
          })
        );
        return true;
      }

      case "admin:emoji_toggle": {
        const next = appStore.toggleCustomEmojisEnabled();
        await safeTelegramCall("admin.emojiToggle.toast", () =>
          bot.answerCallbackQuery(query.id, {
            text: next.enabled ? "🟢 تم تفعيل الرموز المتحركة." : "🔴 تم إيقاف الرموز المتحركة والرجوع للافتراضي.",
            show_alert: true,
          })
        );
        const hub = buildCustomEmojiHub(appStore);
        await safeTelegramCall("admin.emojiToggle.edit", () =>
          bot.editMessageText(hub.text, {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: "HTML",
            reply_markup: hub.keyboard,
          })
        );
        return true;
      }

      case "admin:emoji_reset": {
        appStore.resetCustomEmojis();
        await safeTelegramCall("admin.emojiReset.toast", () =>
          bot.answerCallbackQuery(query.id, {
            text: "🗑 تم تصفير جميع الرموز المتحركة وإعادتها للافتراضي.",
            show_alert: true,
          })
        );
        const hub = buildCustomEmojiHub(appStore);
        await safeTelegramCall("admin.emojiReset.edit", () =>
          bot.editMessageText(hub.text, {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: "HTML",
            reply_markup: hub.keyboard,
          })
        );
        return true;
      }

      case "admin:emoji_preview": {
        clearRuntimeCustomEmojisBlock();
        const ownerUser = appStore.getOrCreateUser(query.from);
        await safeTelegramCall("admin.emojiPreview.toast", () =>
          bot.answerCallbackQuery(query.id, { text: "👁 جاري عرض معاينة القائمة الرئيسية...", show_alert: false })
        );
        await sendMainMenu(bot, chatId, ownerUser);
        return true;
      }

      case "admin:emoji_import": {
        setUserState(query.from.id, "ADMIN_AWAITING_EMOJI_IMPORT");
        await safeTelegramCall("admin.emojiImport.prompt", () =>
          bot.sendMessage(
            chatId,
            [
              "📥 <b>الاستيراد التلقائي للرموز المتحركة</b>",
              "━━━━━━━━━━━━━━━━━━━",
              "قم بتحويل (Forward) أي رسالة تحتوي على إيموجيات متحركة من بريميوم أو من بوت آخر هنا الآن — وسيقوم البوت باستخراجها وتركيبها تلقائياً على الأزرار والبطاقة!",
              "",
              "أو أرسل إيموجيات متحركة مباشرة هنا (حد أقصى 6 رموز للبطاقة بالترتيب)، أو اكتب <code>Cancel</code> للإلغاء.",
            ].join("\n"),
            { parse_mode: "HTML" }
          )
        );
        return true;
      }

      case "admin:emoji_brand": {
        setUserState(query.from.id, "ADMIN_AWAITING_EMOJI_BRAND");
        await safeTelegramCall("admin.emojiBrand.prompt", () =>
          bot.sendMessage(
            chatId,
            "✏️ <b>تعديل اسم البوت في البطاقة الرئيسية</b>\n\nأرسل الآن الاسم الجديد (مثال: <code>TᴏᴘSɪᴍ | API</code>) أو اكتب <code>Cancel</code> للإلغاء:",
            { parse_mode: "HTML" }
          )
        );
        return true;
      }

      case "admin:finance_center": {
        const waitMsg = await safeTelegramCall("admin.finance.wait", () =>
          bot.sendMessage(chatId, "⏳ جاري حساب أرصدة العملاء وفحص جميع أرصدتك في المواقع (WhatsApp + Telegram + SMM)...")
        );
        try {
          const report = await buildFinancialCenterReport(appStore);
          if (waitMsg?.message_id) {
            await safeTelegramCall("admin.finance.edit", () =>
              bot.editMessageText(report.text, {
                chat_id: chatId,
                message_id: waitMsg.message_id,
                parse_mode: "HTML",
                reply_markup: report.keyboard,
              })
            );
          } else {
            await safeTelegramCall("admin.finance.send", () =>
              bot.sendMessage(chatId, report.text, { parse_mode: "HTML", reply_markup: report.keyboard })
            );
          }
        } catch (err) {
          logBotError("admin:finance_center", err);
          await safeTelegramCall("admin.finance.err", () =>
            bot.sendMessage(chatId, `❌ تعذر إعداد التقرير المالي: ${escapeHtml(err.message)}`, { parse_mode: "HTML" })
          );
        }
        return true;
      }

      case "admin:acc_wallets": {
        const acc = getAccountingService();
        const menu = acc.buildWalletsAndSuppliersMessage(appStore);
        await safeTelegramCall("admin.accWallets", () =>
          bot.editMessageText(menu.text, {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: "HTML",
            reply_markup: menu.keyboard,
          })
        );
        return true;
      }

      case "admin:acc_refresh_live": {
        const waitMsg = await safeTelegramCall("admin.accRefresh.wait", () =>
          bot.sendMessage(chatId, "⏳ جاري جلب الأرصدة الحقيقية من جميع المواقع المزودة وحفظها بالنظام المحاسبي...")
        );
        try {
          const acc = getAccountingService();
          acc.syncFromAppStore(appStore);
          const tgList = Object.values(appStore.getTgReadyProviders?.() || {});
          const waList = Object.values(appStore.getWaReadyProviders?.() || {});
          const smmList = appStore.getSmmProviders?.() || [];
          await Promise.all([
            ...tgList.map(async (p) => {
              const r = await checkSmsProviderBalance(p.key, appStore);
              if (r && r.success) acc.updateSupplierLiveBalance(p.key, { balanceRaw: r.balance, currency: r.currency || "USD" });
            }),
            ...waList.map(async (p) => {
              const r = await checkSmsProviderBalance(p.key, appStore);
              if (r && r.success) acc.updateSupplierLiveBalance(p.key, { balanceRaw: r.balance, currency: r.currency || "USD" });
            }),
            ...smmList.map(async (p) => {
              const r = await checkSmmProviderBalance(p);
              if (r && r.success) acc.updateSupplierLiveBalance(String(p.id || p.name), { balanceRaw: r.balance, currency: r.currency || "USD" });
            }),
          ]);
          const menu = acc.buildWalletsAndSuppliersMessage(appStore);
          if (waitMsg?.message_id) {
            await safeTelegramCall("admin.accRefresh.edit", () =>
              bot.editMessageText(menu.text, {
                chat_id: chatId,
                message_id: waitMsg.message_id,
                parse_mode: "HTML",
                reply_markup: menu.keyboard,
              })
            );
          } else {
            await safeTelegramCall("admin.accRefresh.send", () =>
              bot.sendMessage(chatId, menu.text, { parse_mode: "HTML", reply_markup: menu.keyboard })
            );
          }
        } catch (err) {
          logBotError("admin:acc_refresh_live", err);
          await safeTelegramCall("admin.accRefresh.err", () =>
            bot.sendMessage(chatId, `❌ تعذر تحديث الأرصدة: ${escapeHtml(err.message)}`, { parse_mode: "HTML" })
          );
        }
        return true;
      }

      case "admin:acc_new_entry": {
        const text = [
          "➕ <b>تسجيل قيد محاسبي جديد</b>",
          "━━━━━━━━━━━━━━━━━━━",
          "اختر نوع القيد الذي تريد إضافته إلى الدفتر المحاسبي:",
        ].join("\n");
        const keyboard = {
          inline_keyboard: [
            [
              { text: "📈 دخل إضافي", callback_data: "admin:acc_entry:income", style: "success" },
              { text: "📤 مصروف / سحب", callback_data: "admin:acc_entry:expense", style: "danger" },
            ],
            [
              { text: "🔌 إيداع لمورد API", callback_data: "admin:acc_entry:supplier_fund" },
              { text: "💼 ضبط رصيد افتتاحي", callback_data: "admin:acc_entry:opening" },
            ],
            [{ text: "🔙 العودة للنظام المحاسبي", callback_data: "admin:acc_hub:all" }],
          ],
        };
        await safeTelegramCall("admin.accNewEntry", () =>
          bot.editMessageText(text, { chat_id: chatId, message_id: messageId, parse_mode: "HTML", reply_markup: keyboard })
        );
        return true;
      }

      case "admin:acc_export_json": {
        await safeTelegramCall("admin.accExportJson.wait", () =>
          bot.sendMessage(chatId, "💾 جاري تجهيز النسخة الاحتياطية الكاملة (العملاء + المعاملات + أرشيف الدفعات + الموردين + الدفتر المحاسبي)...")
        );
        try {
          const acc = getAccountingService();
          const bundle = acc.buildFullBackupBundle(appStore);
          const buf = Buffer.from(JSON.stringify(bundle, null, 2), "utf8");
          const stamp = new Date().toISOString().slice(0, 10);
          await safeTelegramCall("admin.accExportJson.doc", () =>
            bot.sendDocument(
              chatId,
              buf,
              {
                caption: `💾 <b>نسخة احتياطية كاملة — TopSIM</b>\n• العملاء: <code>${bundle.users.length}</code>\n• المعاملات: <code>${bundle.transactions.length}</code>\n• أرشيف المدفوعات: <code>${bundle.paymentsArchive.length}</code>\n• القيود المحاسبية: <code>${bundle.accountingLedger.journal.length}</code>`,
                parse_mode: "HTML",
              },
              { filename: `topsim-full-backup-${stamp}.json`, contentType: "application/json" }
            )
          );
        } catch (err) {
          logBotError("admin:acc_export_json", err);
          await safeTelegramCall("admin.accExportJson.err", () =>
            bot.sendMessage(chatId, `❌ تعذر إنشاء النسخة الاحتياطية: ${escapeHtml(err.message)}`, { parse_mode: "HTML" })
          );
        }
        return true;
      }

      case "admin:acc_export_csv": {
        try {
          const acc = getAccountingService();
          const csv = acc.buildAccountingCsv(appStore);
          const buf = Buffer.from(csv, "utf8");
          const stamp = new Date().toISOString().slice(0, 10);
          await safeTelegramCall("admin.accExportCsv.doc", () =>
            bot.sendDocument(
              chatId,
              buf,
              { caption: "📄 <b>تقرير الدفتر المحاسبي (Excel CSV)</b>\nيدعم اللغة العربية مباشرة.", parse_mode: "HTML" },
              { filename: `topsim-accounting-${stamp}.csv`, contentType: "text/csv; charset=utf-8" }
            )
          );
        } catch (err) {
          logBotError("admin:acc_export_csv", err);
          await safeTelegramCall("admin.accExportCsv.err", () =>
            bot.sendMessage(chatId, `❌ تعذر تصدير CSV: ${escapeHtml(err.message)}`, { parse_mode: "HTML" })
          );
        }
        return true;
      }

      case "admin:reset_confirm": {
        const usersCount = (appStore.getUsers ? appStore.getUsers() : []).length;
        const txCount = Array.isArray(appStore.transactions) ? appStore.transactions.length : 0;
        const text = [
          "🚨 <b>تأكيد التصفير الشامل (البدء من الصفر)</b>",
          "━━━━━━━━━━━━━━━━━━━",
          "سيتم <b>حذف وإزالة</b> البيانات التالية نهائياً من ملفات السيرفر:",
          `• جميع العملاء المسجلين (${usersCount} عميل)`,
          `• جميع العمليات والطلبات والشحن (${txCount} عملية)`,
          "• أرشيف المدفوعات والدفتر المحاسبي وكافة العدادات (تصبح 0)",
          "",
          "✅ <i>سيتم الإبقاء فقط على إعدادات المواقع المزودة والخدمات وأسعار الصرف.</i>",
          "💡 يُنصح بتنزيل نسخة احتياطية أولاً إن رغبت.",
        ].join("\n");
        const keyboard = {
          inline_keyboard: [
            [{ text: "⚠️ نعم، احذف جميع العملاء وصفّر كل العمليات الآن", callback_data: "admin:reset_execute", style: "danger" }],
            [{ text: "💾 تحميل نسخة احتياطية أولاً", callback_data: "admin:acc_export_json" }],
            [{ text: "🔙 إلغاء والعودة", callback_data: "admin:panel" }],
          ],
        };
        await safeTelegramCall("admin.resetConfirm", () =>
          bot.editMessageText(text, {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: "HTML",
            reply_markup: keyboard,
          })
        );
        return true;
      }

      case "admin:reset_execute": {
        appStore.resetAllBusinessData({ preserveProviders: true });
        if (typeof clearAllStates === "function") clearAllStates();
        if (typeof clearBotErrors === "function") clearBotErrors();
        await safeTelegramCall("admin.resetDoneToast", () =>
          bot.answerCallbackQuery(query.id, {
            text: "✅ تم تصفير البوت وحذف جميع العملاء والعمليات بنجاح!",
            show_alert: true,
          })
        );
        const text = [
          "✅ <b>تم التصفير الشامل للبوت بنجاح!</b>",
          "━━━━━━━━━━━━━━━━━━━",
          "• 👥 العملاء: <code>0</code>",
          "• 📦 العمليات والطلبات: <code>0</code>",
          "• 📒 القيود وأرشيف المدفوعات: <code>0</code>",
          "• 💰 الأرباح والعدادات: <code>0.00</code>",
          "",
          "🚀 <i>أصبح البوت الآن نظيفاً وجاهزاً للانطلاق من الصفر.</i>",
        ].join("\n");
        await safeTelegramCall("admin.resetDone", () =>
          bot.editMessageText(text, {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: "HTML",
            reply_markup: { inline_keyboard: [[{ text: "👑 لوحة الإدارة", callback_data: "admin:panel" }]] },
          })
        );
        return true;
      }

      case "admin:diagnostics": {
        const waitMsg = await safeTelegramCall("admin.diag.wait", () =>
          bot.sendMessage(chatId, "🩺 جاري فحص وتشخيص جميع الأقسام والمواقع والأخطاء...")
        );
        try {
          const report = await buildDiagnosticsReport(appStore, bot);
          if (waitMsg?.message_id) {
            await safeTelegramCall("admin.diag.edit", () =>
              bot.editMessageText(report.text, {
                chat_id: chatId,
                message_id: waitMsg.message_id,
                parse_mode: "HTML",
                reply_markup: report.keyboard,
              })
            );
          } else {
            await safeTelegramCall("admin.diag.send", () =>
              bot.sendMessage(chatId, report.text, { parse_mode: "HTML", reply_markup: report.keyboard })
            );
          }
        } catch (err) {
          logBotError("admin:diagnostics", err);
          await safeTelegramCall("admin.diag.err", () =>
            bot.sendMessage(chatId, `❌ تعذر إتمام التشخيص: ${escapeHtml(err.message)}`, { parse_mode: "HTML" })
          );
        }
        return true;
      }

      case "admin:check_channels": {
        const report = await buildChannelStatusReport(bot);
        await safeTelegramCall("admin.checkChannels", () =>
          bot.editMessageText(report.text, {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: "HTML",
            disable_web_page_preview: true,
            reply_markup: report.keyboard,
          })
        );
        return true;
      }

      case "admin:users_hub": {
        const menu = buildUsersHubMenu(appStore);
        await safeTelegramCall("admin.usersHub", () =>
          bot.editMessageText(menu.text, {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: "HTML",
            reply_markup: menu.keyboard,
          })
        );
        return true;
      }

      case "admin:jeeb_hub": {
        const menu = buildJeebAdminHub(appStore);
        await safeTelegramCall("admin.jeebHub", () =>
          bot.editMessageText(menu.text, {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: "HTML",
            disable_web_page_preview: true,
            reply_markup: menu.keyboard,
          })
        );
        return true;
      }

      case "admin:jeeb_incoming": {
        const menu = buildJeebIncomingLogMenu(appStore);
        await safeTelegramCall("admin.jeebIncoming", () =>
          bot.editMessageText(menu.text, {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: "HTML",
            reply_markup: menu.keyboard,
          })
        );
        return true;
      }

      case "admin:jeeb_guide": {
        const menu = buildMacroDroidGuideText(appStore);
        await safeTelegramCall("admin.jeebGuide", () =>
          bot.editMessageText(menu.text, {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: "HTML",
            disable_web_page_preview: true,
            reply_markup: menu.keyboard,
          })
        );
        return true;
      }

      case "admin:jeeb_guide_jaib": {
        const menu = buildJeebMacroDroidOnlyGuide(appStore);
        await safeTelegramCall("admin.jeebGuideJaib", () =>
          bot.editMessageText(menu.text, {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: "HTML",
            disable_web_page_preview: true,
            reply_markup: menu.keyboard,
          })
        );
        return true;
      }

      case "admin:jeeb_set_account":
        setUserState(query.from.id, "ADMIN_JEEB_SET_ACCOUNT");
        await safeTelegramCall("admin.jeebSetAccount", () =>
          bot.sendMessage(
            chatId,
            "✏️ <b>تحديث رقم محفظة جيب (Jaib)</b>\n\nأرسل الآن رقم الهاتف أو كود نقطة/محفظة جيب المستلمة للدفعات:\nأو اكتب <code>Cancel</code> للإلغاء:",
            { parse_mode: "HTML" }
          )
        );
        return true;

      case "admin:jeeb_set_name":
        setUserState(query.from.id, "ADMIN_JEEB_SET_NAME");
        await safeTelegramCall("admin.jeebSetName", () =>
          bot.sendMessage(
            chatId,
            "👤 <b>تحديث اسم المستلم في جيب</b>\n\nأرسل الاسم الذي يظهر للعملاء عند التحويل (أو <code>-</code> لمسحه، أو <code>Cancel</code> للإلغاء):",
            { parse_mode: "HTML" }
          )
        );
        return true;

      case "admin:jeeb_set_rate":
        setUserState(query.from.id, "ADMIN_JEEB_SET_RATE");
        await safeTelegramCall("admin.jeebSetRate", () =>
          bot.sendMessage(
            chatId,
            "💱 <b>تعديل سعر صرف الدولار مقابل الريال اليمني لمحفظة جيب</b>\n\nأرسل كم ريال يمني يساوي <code>$1.00</code> (مثال: <code>535</code>):\nأو اكتب <code>Cancel</code> للإلغاء:",
            { parse_mode: "HTML" }
          )
        );
        return true;

      case "admin:jeeb_set_min":
        setUserState(query.from.id, "ADMIN_JEEB_SET_MIN");
        await safeTelegramCall("admin.jeebSetMin", () =>
          bot.sendMessage(
            chatId,
            "📉 <b>تعديل الحد الأدنى للإيداع عبر جيب</b>\n\nأرسل أقل مبلغ مسموح بالريال اليمني (مثال: <code>200</code> أو <code>300</code>):\nأو اكتب <code>Cancel</code> للإلغاء:",
            { parse_mode: "HTML" }
          )
        );
        return true;

      case "admin:jeeb_show_token":
      case "admin:jeeb_gen_token": {
        const envToken = String(process.env.SMS_WEBHOOK_TOKEN || "")
          .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff\u00a0\r\n]/g, "")
          .trim();
        let activeToken = envToken;
        let sourceLabel = "Render Environment (<code>SMS_WEBHOOK_TOKEN</code>)";
        if (!envToken) {
          activeToken =
            typeof appStore.ensureJeebWebhookToken === "function"
              ? appStore.ensureJeebWebhookToken()
              : typeof appStore.getEffectiveSmsWebhookToken === "function"
                ? appStore.getEffectiveSmsWebhookToken()
                : "";
          sourceLabel = "ثابت ومحفوظ بالبوت ✅ (لا يتغير عند العرض)";
        }
        await safeTelegramCall("admin.jeebShowToken", () =>
          bot.sendMessage(
            chatId,
            [
              "🔑 <b>رمز أمان ربط جيب وقارئ الإشعارات (الحالي)</b>",
              "━━━━━━━━━━━━━━━━━━━",
              `• <b>المصدر:</b> ${sourceLabel}`,
              `• <b>الرمز (Token):</b>\n<code>${escapeHtml(activeToken)}</code>`,
              "",
              envToken
                ? "💡 ملاحظة: متغير <code>SMS_WEBHOOK_TOKEN</code> مضبوط في Render ويُستخدم تلقائياً. يمكنك نسخ الرمز أعلاه أو استخدام الرابط الجاهز في دليل الربط."
                : "✅ هذا الرمز <b>ثابت الآن</b> ولن يتغير عند إعادة العرض. انسخه كما هو أو افتح «رابط وقيم جيب (Jaib)».",
            ].join("\n"),
            {
              parse_mode: "HTML",
              disable_web_page_preview: true,
              reply_markup: {
                inline_keyboard: [
                  [{ text: "📲 رابط وقيم جيب (Jaib) الجاهز", callback_data: "admin:jeeb_guide_jaib" }],
                  ...(!envToken
                    ? [[{ text: "♻️ توليد رمز جديد (يلغي الرمز السابق)", callback_data: "admin:jeeb_regen_token" }]]
                    : []),
                  [{ text: "🔙 العودة لإدارة جيب", callback_data: "admin:jeeb_hub" }],
                ],
              },
            }
          )
        );
        return true;
      }

      case "admin:jeeb_regen_token": {
        const envToken = String(process.env.SMS_WEBHOOK_TOKEN || "")
          .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff\u00a0\r\n]/g, "")
          .trim();
        let activeToken = envToken;
        let sourceLabel = "Render Environment (<code>SMS_WEBHOOK_TOKEN</code>)";
        if (!envToken && typeof appStore.generateJeebWebhookToken === "function") {
          activeToken = appStore.generateJeebWebhookToken();
          sourceLabel = "رمز جديد مولّد ومحفوظ بالبوت ✅";
        }
        await safeTelegramCall("admin.jeebRegenToken", () =>
          bot.sendMessage(
            chatId,
            [
              "♻️ <b>تم توليد رمز أمان جديد لقارئ الإشعارات</b>",
              "━━━━━━━━━━━━━━━━━━━",
              `• <b>المصدر:</b> ${sourceLabel}`,
              `• <b>الرمز الجديد:</b>\n<code>${escapeHtml(activeToken)}</code>`,
              "",
              envToken
                ? "💡 ملاحظة: متغير <code>SMS_WEBHOOK_TOKEN</code> مضبوط في Render لذا يظل هو المعتمد."
                : "⚠️ حدّث الرابط في MacroDroid بهذا الرمز الجديد الآن.",
            ].join("\n"),
            {
              parse_mode: "HTML",
              disable_web_page_preview: true,
              reply_markup: {
                inline_keyboard: [
                  [{ text: "📲 رابط وقيم جيب (Jaib) الجاهز", callback_data: "admin:jeeb_guide_jaib" }],
                  [{ text: "🔙 العودة لإدارة جيب", callback_data: "admin:jeeb_hub" }],
                ],
              },
            }
          )
        );
        return true;
      }

      case "admin:jeeb_import_sms":
        setUserState(query.from.id, "ADMIN_JEEB_IMPORT_SMS");
        await safeTelegramCall("admin.jeebImportSms", () =>
          bot.sendMessage(
            chatId,
            [
              "📥 <b>استيراد وتسجيل رسالة/إشعار جيب يدوياً</b>",
              "━━━━━━━━━━━━━━━━━━━",
              "أرسل أو ألصق الآن نص رسالة أو إشعار التحويل الوارد من تطبيق <b>جيب</b> كما وصل إلى جوالك (مثال: <code>تم إضافة 300 ريال لحسابك من 77xxxxxxx...</code>).",
              "",
              "✅ سيقوم البوت تلقائياً بـ:",
              "1) قراءة المبلغ ورقم المرسل/الرقم البديل وتسجيل العملية في الأرشيف.",
              "2) مطابقة وشحن العميل فوراً إذا كان قد أرسل طلب تحقق مسبقاً، أو تجهيزها له فور ضغطه «تحقق من الدفع».",
              "",
              "أو اكتب <code>Cancel</code> للإلغاء:",
            ].join("\n"),
            {
              parse_mode: "HTML",
              reply_markup: {
                inline_keyboard: [[{ text: "❌ إلغاء", callback_data: "admin:jeeb_hub" }]],
              },
            }
          )
        );
        return true;

      case "admin:jeeb_test_parse":
        setUserState(query.from.id, "ADMIN_JEEB_TEST_PARSE");
        await safeTelegramCall("admin.jeebTestParse", () =>
          bot.sendMessage(
            chatId,
            "🧪 <b>اختبار قراءة إشعار جيب</b>\n\nانسخ وألصق نص رسالة/إشعار جيب الوارد كما وصلك على الجوال الآن لأتحقق لك فوراً من استخراج رقم المرسل/المرجع والمبلغ (بدون حفظ أو إضافة رصيد):\nأو اكتب <code>Cancel</code> للإلغاء:",
            { parse_mode: "HTML" }
          )
        );
        return true;

      case "admin:search_user":
        setUserState(query.from.id, "ADMIN_AWAITING_USER_SEARCH");
        await safeTelegramCall("admin.searchUserPrompt", () =>
          bot.sendMessage(
            chatId,
            "🔍 <b>بحث عن عميل</b>\n\nأرسل الآن آيدي العميل (ID) أو معرفه (@username):\nأو اكتب <code>Cancel</code> للإلغاء:",
            { parse_mode: "HTML" }
          )
        );
        return true;

      case "admin:view_users": {
        const menu = buildUsersGridMenu(appStore, "all", 0);
        await safeTelegramCall("handleAdminCallbacks.viewUsers", () =>
          bot.editMessageText(menu.text, {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: "HTML",
            reply_markup: menu.keyboard,
          })
        );
        return true;
      }

      case "admin:add_my_balance":
        setUserState(query.from.id, "ADMIN_AWAITING_MY_BALANCE_AMOUNT");
        await safeTelegramCall("handleAdminCallbacks.addMyBalance", () =>
          bot.sendMessage(
            chatId,
            "💳 <b>شحن رصيد المدير الشخصي</b>\n\nأرسل الآن المبلغ بالروبل الذي تريد إضافته إلى حسابك الشخصي في البوت:\n(مثال: <code>500</code> أو <code>1000</code> أو <code>5000</code>)\n\n<i>للإلغاء أرسل Cancel</i>",
            { parse_mode: "HTML" }
          )
        );
        return true;

      case "admin:check_providers": {
        const waitMsg = await safeTelegramCall("handleAdminCallbacks.checkProvidersWait", () =>
          bot.sendMessage(chatId, "⏳ جاري فحص الاتصال وقراءة الأرصدة الحقيقية من جميع المزودين...")
        );
        try {
          const report = await buildProviderCheckReport("ar", appStore);
          if (waitMsg && waitMsg.message_id) {
            await safeTelegramCall("handleAdminCallbacks.checkProvidersResult", () =>
              bot.editMessageText(report.text, {
                chat_id: chatId,
                message_id: waitMsg.message_id,
                parse_mode: "HTML",
                reply_markup: report.keyboard,
              })
            );
          } else {
            await safeTelegramCall("handleAdminCallbacks.checkProvidersResultSend", () =>
              bot.sendMessage(chatId, report.text, {
                parse_mode: "HTML",
                reply_markup: report.keyboard,
              })
            );
          }
        } catch (err) {
          logBotError("admin:check_providers", err);
          if (waitMsg && waitMsg.message_id) {
            await safeTelegramCall("handleAdminCallbacks.checkProvidersError", () =>
              bot.editMessageText(`❌ تعذر فحص المزودين: ${err.message}`, {
                chat_id: chatId,
                message_id: waitMsg.message_id,
              })
            );
          }
        }
        return true;
      }

      case "admin:export_users":
        await exportUsersList(bot, chatId, appStore);
        return true;

      case "admin:add_balance":
        setUserState(query.from.id, "AWAITING_ADD_BALANCE_ID");
        await safeTelegramCall("handleAdminCallbacks.addBalance", () =>
          bot.sendMessage(chatId, "➕ أرسل آيدي العميل (User ID) الآن. للإلغاء: Cancel")
        );
        return true;

      case "admin:deduct_balance":
        setUserState(query.from.id, "ADMIN_AWAITING_DEDUCT_BALANCE_USER");
        await safeTelegramCall("handleAdminCallbacks.deductBalance", () =>
          bot.sendMessage(chatId, "➖ أرسل آيدي العميل (User ID) الآن. للإلغاء: Cancel")
        );
        return true;

      case "admin:broadcast":
        setUserState(query.from.id, "ADMIN_AWAITING_BROADCAST");
        await safeTelegramCall("handleAdminCallbacks.broadcast", () =>
          bot.sendMessage(chatId, "📢 أرسل نص البرودكاست (الإذاعة) الآن. للإلغاء: Cancel")
        );
        return true;

      case "admin:earnings": {
        const stats = appStore.getEarningsStats();
        await safeTelegramCall("handleAdminCallbacks.earnings", () =>
          bot.editMessageText(
            [
              "<b>=== الأرباح ===</b>",
              "",
              `إجمالي الأرباح: ${stats.totalProfits} RUB`,
              `أرباح اليوم: ${stats.todayProfits} RUB`,
              `إجمالي عدد العمليات: ${stats.totalTransactions}`,
            ].join("\n"),
            {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: { inline_keyboard: [[{ text: "رجوع", callback_data: "admin:panel" }]] },
            }
          )
        );
        return true;
      }

      case "admin:edit_prices":
        await sendServicePricesMenu(bot, chatId, services, { messageId });
        return true;

      case "admin:manage_services":
        await sendServiceToggleMenu(bot, chatId, services, { messageId });
        return true;

      case "admin:upload_data": {
        clearUserState(ADMIN_ID);
        await safeTelegramCall("handleAdminCallbacks.uploadToast", () =>
          bot.answerCallbackQuery(query.id, { text: "⏳ جاري تجهيز النسخة الاحتياطية الشاملة...", show_alert: false })
        );

        const fs = require("fs");
        const path = require("path");
        const backupPath = path.join(__dirname, "../../runtime/vaultx_full_backup.json");
        const backupPayload = {
          version: "2.0",
          exportedAt: new Date().toISOString(),
          botName: "TopSIM",
          usersCount: (appStore.users || []).length,
          users: appStore.users || [],
          config: appStore.config || {},
          transactions: appStore.transactions || [],
        };

        try {
          const { sendAutomatedBackup } = require("../services/backupService");
          const backupRes = await sendAutomatedBackup(bot, appStore, {
            reason: "manual",
            targetChatId: chatId,
            silent: false,
          });
          if (!backupRes.ok) {
            throw new Error(backupRes.error || "backup_failed");
          }
        } catch (exportErr) {
          logBotError("admin:upload_data", exportErr);
          await bot.sendMessage(chatId, `❌ تعذر تصدير النسخة الاحتياطية: ${exportErr.message}`, {
            reply_markup: {
              inline_keyboard: [[{ text: "🔙 رجوع للوحة التحكم", callback_data: "admin:panel" }]],
            },
          });
        }
        return true;
      }

      case "admin:restore_data":
        setUserState(query.from.id, "ADMIN_AWAITING_BACKUP_FILE");
        await safeTelegramCall("handleAdminCallbacks.restorePrompt", () =>
          bot.sendMessage(
            chatId,
            `📥 <b>استعادة النسخة الاحتياطية الشاملة</b>\n\nأرسل ملف النسخة الاحتياطية (ملف <code>.json</code> الذي قمت بتنزيله سابقاً) الآن لاستعادة كافة أرقام، رصيد، ومستخدمي ومزودي البوت بالكامل!\n\nأو اكتب <b>Cancel</b> للإلغاء:`,
            { parse_mode: "HTML" }
          )
        );
        return true;

      case "admin:bot_errors": {
        const recent = getRecentErrors(5);
        const text = recent.length
          ? recent.map((item, index) => `${index + 1}. ${item.scope} | ${item.message}`).join("\n")
          : "لا توجد أخطاء مسجلة.";
        const keyboard = [];
        if (recent.length) {
          keyboard.push([{ text: "🗑 مسح سجل الأخطاء", callback_data: "admin:clear_errors" }]);
        }
        keyboard.push([{ text: "رجوع", callback_data: "admin:panel" }]);

        await safeTelegramCall("handleAdminCallbacks.botErrors", () =>
          bot.editMessageText(`<b>=== آخر الأخطاء ===</b>\n\n${text}`, {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: "HTML",
            reply_markup: { inline_keyboard: keyboard },
          })
        );
        return true;
      }

      case "admin:clear_errors": {
        clearBotErrors();
        await safeTelegramCall("handleAdminCallbacks.clearErrors", () =>
          bot.editMessageText(`✅ <b>تم مسح سجل الأخطاء بالكامل بنجاح.</b>\n\nسجل الأخطاء نظيف الآن.`, {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: "HTML",
            reply_markup: { inline_keyboard: [[{ text: "رجوع للوحة الإدارة", callback_data: "admin:panel" }]] },
          })
        );
        return true;
      }

      case "admin:detailed_stats": {
        const stats = appStore.getDetailedStats();
        const serviceName = stats.mostUsedServiceKey
          ? services[stats.mostUsedServiceKey]?.name || stats.mostUsedServiceKey
          : "لا يوجد";
        await safeTelegramCall("handleAdminCallbacks.detailedStats", () =>
          bot.editMessageText(
            [
              "<b>=== Detailed Stats ===</b>",
              "",
              `Total users: ${stats.totalUsers}`,
              `Total requests: ${stats.totalRequests}`,
              `Most used service: ${serviceName}`,
            ].join("\n"),
            {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: { inline_keyboard: [[{ text: "رجوع", callback_data: "admin:panel" }]] },
            }
          )
        );
        return true;
      }

      default:
        if (query.data === "adte:root") {
          const lang = getUserLang(appStore.findUserById(query.from.id));
          await safeTelegramCall("handleAdminCallbacks.adteRoot", () =>
            bot.editMessageText(
              lang === "ar"
                ? "اختر نوع خدمة الإيميلات المؤقتة لإدارة المخزون:"
                : "Choose temporary email service type to manage stock:",
              {
                chat_id: chatId,
                message_id: messageId,
                reply_markup: {
                  inline_keyboard: [
                    [{ text: lang === "ar" ? "📭 إيميل مجاني" : "📭 Free Email", callback_data: "adte:group:free" }],
                    [{ text: lang === "ar" ? "💼 إيميل أعمال" : "💼 Business Email", callback_data: "adte:group:business" }],
                    [{ text: lang === "ar" ? "🆔 إيميل دائم" : "🆔 Permanent Email", callback_data: "adte:group:permanent" }],
                    [{ text: lang === "ar" ? "➕ إيميل بلس" : "➕ Plus Email", callback_data: "adte:group:plus" }],
                    [{ text: lang === "ar" ? "🔙 رجوع" : "🔙 Back", callback_data: "admin:upload_data" }],
                  ],
                },
              }
            )
          );
          return true;
        }

        if (query.data.startsWith("admin:gw_approve:")) {
          const txRecordId = query.data.slice("admin:gw_approve:".length).trim();
          const pendingTx = (appStore.transactions || []).find((t) => String(t.id) === txRecordId);
          if (!pendingTx || pendingTx.status !== "pending") {
            await safeTelegramCall("admin.gwApprove.notPending", () =>
              bot.answerCallbackQuery(query.id, {
                text: pendingTx?.status === "paid" ? "✅ هذا الطلب تم شحنه مسبقاً." : "⚠️ الطلب غير معلق أو ملغى.",
                show_alert: false,
              })
            );
            return true;
          }
          const { finalizeGatewayTopup } = require("../services/topupVerificationService");
          const done = await finalizeGatewayTopup(bot, appStore, pendingTx, "admin_manual_approve", {
            amountLocal: pendingTx.gatewayAmountLocal,
            currency: pendingTx.gatewayCurrency || "YER",
          });
          await safeTelegramCall("admin.gwApprove.toast", () =>
            bot.answerCallbackQuery(query.id, {
              text: done ? "✅ تم اعتماد الطلب وشحن العميل فوراً!" : "⚠️ تعذر اعتماد الطلب.",
              show_alert: false,
            })
          );
          if (done) {
            await safeTelegramCall("admin.gwApprove.edit", () =>
              bot.editMessageText(
                `✅ <b>تم اعتماد وشحن الطلب يدوياً</b>\n👤 العميل: <code>${pendingTx.userId}</code>\n💵 المبلغ: <code>${done.amountLocal} ${done.currency}</code> (<b>$${Number(done.usdAdded || 0).toFixed(2)}</b>)`,
                { chat_id: chatId, message_id: messageId, parse_mode: "HTML" }
              )
            );
          }
          return true;
        }

        if (query.data.startsWith("admin:gw_reject:")) {
          const txRecordId = query.data.slice("admin:gw_reject:".length).trim();
          const pendingTx = (appStore.transactions || []).find((t) => String(t.id) === txRecordId);
          if (!pendingTx || pendingTx.status !== "pending") {
            await safeTelegramCall("admin.gwReject.notPending", () =>
              bot.answerCallbackQuery(query.id, { text: "⚠️ الطلب غير معلق.", show_alert: false })
            );
            return true;
          }
          appStore.updateTransactionById(pendingTx.id, { status: "rejected", rejectedAt: new Date().toISOString() });
          await safeTelegramCall("admin.gwReject.toast", () =>
            bot.answerCallbackQuery(query.id, { text: "❌ تم رفض الطلب وإلغاؤه.", show_alert: false })
          );
          await safeTelegramCall("admin.gwReject.edit", () =>
            bot.editMessageText(
              `❌ <b>تم رفض طلب الشحن وإلغاؤه</b>\n👤 العميل: <code>${pendingTx.userId}</code>\n💵 المبلغ: <code>${escapeHtml(pendingTx.gatewayAmountLocal)} ${escapeHtml(pendingTx.gatewayCurrency || "YER")}</code>`,
              { chat_id: chatId, message_id: messageId, parse_mode: "HTML" }
            )
          );
          return true;
        }

        if (query.data === "adte:group:free") {
          await safeTelegramCall("handleAdminCallbacks.adteFreeInfo", () =>
            bot.answerCallbackQuery(query.id, {
              text: getUserLang(appStore.findUserById(query.from.id)) === "ar"
                ? "إيميل مجاني لا يحتاج رفع بيانات."
                : "Free email does not require stock upload.",
              show_alert: true,
            })
          );
          return true;
        }

        if (query.data.startsWith("adte:group:")) {
          const groupKey = query.data.split(":")[2];
          const group = getTempEmailGroup(groupKey);
          if (!group) return true;
          const lang = getUserLang(appStore.findUserById(query.from.id));
          const rows = group.options.map((option) => ([{
            text: `${lang === "ar" ? option.arName : option.enName} - ${option.price}$`,
            callback_data: `adte:sku:${option.sku}`,
          }]));
          rows.push([{ text: lang === "ar" ? "🔙 رجوع" : "🔙 Back", callback_data: "adte:root" }]);

          await safeTelegramCall("handleAdminCallbacks.adteGroupOptions", () =>
            bot.editMessageText(
              lang === "ar"
                ? "اختر الخيار الذي تريد رفع حسابات له:"
                : "Choose the option you want to upload accounts for:",
              {
                chat_id: chatId,
                message_id: messageId,
                reply_markup: { inline_keyboard: rows },
              }
            )
          );
          return true;
        }

        if (query.data.startsWith("adte:sku:")) {
          const sku = query.data.split(":")[2];
          const option = getTempEmailOptionBySku(sku);
          if (!option) return true;

          const lang = getUserLang(appStore.findUserById(query.from.id));
          if (option.custom) {
            await safeTelegramCall("handleAdminCallbacks.adteCustomInfo", () =>
              bot.answerCallbackQuery(query.id, {
                text: lang === "ar"
                  ? "الإيميل المخصص لا يحتاج مخزون مرفوع."
                  : "Custom email does not require uploaded stock.",
                show_alert: true,
              })
            );
            return true;
          }

          setUserState(ADMIN_ID, "ADMIN_TEMP_EMAIL_UPLOAD_INPUT", { sku });
          await safeTelegramCall("handleAdminCallbacks.adteSkuPrompt", () =>
            bot.sendMessage(chatId, buildAdminUploadInputText(lang, option), {
              parse_mode: "HTML",
              disable_web_page_preview: true,
              reply_markup: {
                inline_keyboard: [[{ text: lang === "ar" ? "❌ إلغاء" : "❌ Cancel", callback_data: "admin:panel" }]],
              },
            })
          );
          return true;
        }

        if (query.data.startsWith("admin:edit_price:")) {
          const serviceKey = query.data.split(":")[2];
          setUserState(ADMIN_ID, "ADMIN_AWAITING_SERVICE_PRICE", { serviceKey });
          await safeTelegramCall("handleAdminCallbacks.editPricePrompt", () =>
            bot.sendMessage(chatId, `أرسل السعر الجديد للخدمة: ${services[serviceKey]?.name || serviceKey}`)
          );
          return true;
        }

        if (query.data.startsWith("admin:toggle_service:")) {
          const serviceKey = query.data.split(":")[2];
          appStore.toggleService(serviceKey);
          await sendServiceToggleMenu(bot, chatId, appStore.getServices(), { messageId });
          return true;
        }

        // --- SMS Providers & Keys Management ---
        if (query.data === "admin:providers") {
          const menu = buildSmsProvidersMenu("ar", appStore);
          await safeTelegramCall("handleAdminCallbacks.providers", () =>
            bot.editMessageText(menu.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: menu.keyboard,
            })
          );
          return true;
        }

        if (query.data.startsWith("admin:test_sms:")) {
          const pKey = query.data.split(":")[2];
          await safeTelegramCall("handleAdminCallbacks.testSmsToast", () =>
            bot.answerCallbackQuery(query.id, { text: "⏳ جاري فحص الرصيد من السيرفر...", show_alert: false })
          );
          const res = await checkSmsProviderBalance(pKey, appStore);
          await safeTelegramCall("handleAdminCallbacks.testSmsAlert", () =>
            bot.sendMessage(
              chatId,
              `📱 <b>فحص رصيد سيرفر الأرقام (${res.name}):</b>\n\n• الحالة: ${res.statusText}\n• الرصيد الحالي: <b>${res.formatted}</b>\n\n<i>${res.success ? "✅ الاتصال يعمل بشكل ممتاز" : "⚠️ تحقق من صحة المفتاح أو الرابط"}</i>`,
              { parse_mode: "HTML" }
            )
          );
          return true;
        }

        if (query.data.startsWith("admin:toggle_sms:")) {
          const pKey = query.data.split(":")[2];
          const current = appStore.getSmsProvider(pKey);
          if (current) {
            appStore.updateSmsProvider(pKey, { enabled: !current.enabled });
          }
          const menu = buildSmsProvidersMenu("ar", appStore);
          await safeTelegramCall("handleAdminCallbacks.toggleSms", () =>
            bot.editMessageText(menu.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: menu.keyboard,
            })
          );
          return true;
        }

        if (query.data === "admin:sms_add") {
          setUserState(query.from.id, "ADMIN_AWAITING_SMS_ADD_NAME");
          await safeTelegramCall("handleAdminCallbacks.smsAddPrompt", () =>
            bot.sendMessage(
              chatId,
              "📱 <b>إضافة مزود أرقام افتراضية جديد (سيرفر جديد):</b>\n\n" +
              "أرسل اسم المزود أو السيرفر الجديد (مثال: السيرفر 3 أو SMS-Activate أو 5SIM):\n\n" +
              "أو اكتب Cancel للإلغاء:",
              { parse_mode: "HTML" }
            )
          );
          return true;
        }

        if (query.data.startsWith("admin:sms_manage:")) {
          const pKey = query.data.split(":")[2];
          const provider = appStore.getSmsProvider(pKey) || { key: pKey, name: pKey, baseUrl: "", apiKey: "", enabled: true };
          const menu = buildSingleSmsProviderMenu("ar", provider);
          await safeTelegramCall("handleAdminCallbacks.smsManageView", () =>
            bot.editMessageText(menu.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: menu.keyboard,
            })
          );
          return true;
        }

        if (query.data.startsWith("admin:edit_sms_name:")) {
          const pKey = query.data.split(":")[2];
          setUserState(query.from.id, "ADMIN_AWAITING_SMS_EDIT_NAME", { providerKey: pKey });
          await safeTelegramCall("handleAdminCallbacks.editSmsNamePrompt", () =>
            bot.sendMessage(chatId, `أرسل الاسم الجديد لـ [${pKey}]:\nأو اكتب Cancel للإلغاء:`)
          );
          return true;
        }

        if (query.data.startsWith("admin:delete_sms:")) {
          const pKey = query.data.split(":")[2];
          if (pKey === "server1" || pKey === "server2") {
            await safeTelegramCall("handleAdminCallbacks.cannotDeleteDefaultSms", () =>
              bot.answerCallbackQuery(query.id, { text: "لا يمكن حذف السيرفرين الأساسيين 1 و 2، يمكنك تعطيلهما بدلاً من ذلك.", show_alert: true })
            );
            return true;
          }
          appStore.deleteSmsProvider(pKey);
          await safeTelegramCall("handleAdminCallbacks.smsDeletedToast", () =>
            bot.answerCallbackQuery(query.id, { text: "🗑️ تم حذف مزود الأرقام بنجاح.", show_alert: true })
          );
          const menu = buildSmsProvidersMenu("ar", appStore);
          await safeTelegramCall("handleAdminCallbacks.smsProvidersAfterDelete", () =>
            bot.editMessageText(menu.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: menu.keyboard,
            })
          );
          return true;
        }

        if (query.data.startsWith("admin:edit_sms_key:")) {
          const pKey = query.data.split(":")[2];
          setUserState(query.from.id, "ADMIN_AWAITING_SMS_KEY", { providerKey: pKey });
          await safeTelegramCall("handleAdminCallbacks.editSmsKeyPrompt", () =>
            bot.sendMessage(chatId, `أرسل المفتاح (API Key) الجديد لـ [${pKey}].\nأو اكتب Cancel للإلغاء:`)
          );
          return true;
        }

        if (query.data.startsWith("admin:edit_sms_url:")) {
          const pKey = query.data.split(":")[2];
          setUserState(query.from.id, "ADMIN_AWAITING_SMS_URL", { providerKey: pKey });
          await safeTelegramCall("handleAdminCallbacks.editSmsUrlPrompt", () =>
            bot.sendMessage(chatId, `أرسل الرابط (Base URL) الجديد لـ [${pKey}].\nأو اكتب Cancel للإلغاء:`)
          );
          return true;
        }

        if (query.data.startsWith("admin:smm_balance:")) {
          const providerId = query.data.split(":")[2];
          let provider = appStore.getSmmProviderById(providerId);
          if (!provider && providerId === "smm_env_default") {
            provider = {
              id: "smm_env_default",
              name: process.env.SMM_PROVIDER_NAME || "SMMTigers",
              url: process.env.SMM_API_URL,
              key: process.env.SMM_API_KEY,
            };
          }
          if (!provider) {
            await safeTelegramCall("handleAdminCallbacks.smmNotFound", () =>
              bot.answerCallbackQuery(query.id, { text: "المزود غير موجود.", show_alert: true })
            );
            return true;
          }
          await safeTelegramCall("handleAdminCallbacks.smmBalToast", () =>
            bot.answerCallbackQuery(query.id, { text: "⏳ جاري فحص الرصيد من موقع الرشق...", show_alert: false })
          );
          const res = await checkSmmProviderBalance(provider);
          await safeTelegramCall("handleAdminCallbacks.smmBalAlert", () =>
            bot.sendMessage(
              chatId,
              `🚀 <b>فحص رصيد موقع الرشق (${escapeHtml(provider.name)}):</b>\n\n• الحالة: ${escapeHtml(res.statusText)}\n• الرصيد المتوفر بالموقع: <b>${escapeHtml(res.formatted)}</b>\n\n<i>${res.success ? "✅ الموقع متصل ويعمل بنجاح" : "⚠️ تحقق من صحة المفتاح ورابط الـ API"}</i>`,
              { parse_mode: "HTML" }
            )
          );
          return true;
        }

        // --- SMM Providers & Sites Management ---
        if (query.data === "admin:smm_providers") {
          const menu = buildSmmProvidersMenu("ar", appStore);
          await safeTelegramCall("handleAdminCallbacks.smmProviders", () =>
            bot.editMessageText(menu.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: menu.keyboard,
            })
          );
          return true;
        }

        if (query.data === "admin:smm_render_guide") {
          const guide = buildSmmRenderGuideMenu();
          await safeTelegramCall("handleAdminCallbacks.smmRenderGuide", () =>
            bot.editMessageText(guide.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: guide.keyboard,
            })
          );
          return true;
        }

        if (query.data === "admin:smm_sync_now") {
          await safeTelegramCall("handleAdminCallbacks.smmSyncToast", () =>
            bot.answerCallbackQuery(query.id, { text: "⏳ جاري سحب وترتيب خدمات SMMTigers...", show_alert: false })
          );
          try {
            const syncRes = await fetchAndCacheSmmServices(true, appStore);
            if (syncRes?.ok && syncRes.syncedCount > 0) {
              const breakdown = Object.entries(syncRes.platformCounts || {})
                .sort((a, b) => b[1] - a[1])
                .slice(0, 8)
                .map(([pKey, cnt]) => {
                  const p = getPlatformDef(pKey);
                  return `${p.icon} ${p.label_ar}: <code>${cnt}</code>`;
                })
                .join("\n");
              await safeTelegramCall("handleAdminCallbacks.smmSyncSuccess", () =>
                bot.sendMessage(
                  chatId,
                  [
                    "✅ <b>تمت مزامنة وتنسيق خدمات الرشق بنجاح!</b>",
                    "━━━━━━━━━━━━━━━━━━━",
                    `📦 <b>إجمالي الخدمات المسحوبة:</b> <code>${syncRes.syncedCount}</code> خدمة`,
                    ...(breakdown ? ["", "<b>توزيع المنصات:</b>", breakdown] : []),
                  ].join("\n"),
                  { parse_mode: "HTML" }
                )
              );
            } else {
              const errMsg = syncRes?.reason === "no_providers"
                ? "لم يتم ضبط أي موقع رشق (أضف SMM_API_URL و SMM_API_KEY في Render أو أضف المزود من البوت)."
                : (syncRes?.errors || []).map((e) => `${e.provider}: ${e.error}`).join(" | ") || "تعذر جلب الخدمات";
              await safeTelegramCall("handleAdminCallbacks.smmSyncWarn", () =>
                bot.sendMessage(chatId, `⚠️ <b>لم تكتمل المزامنة:</b>\n<code>${escapeHtml(errMsg)}</code>`, { parse_mode: "HTML" })
              );
            }
          } catch (err) {
            await safeTelegramCall("handleAdminCallbacks.smmSyncError", () =>
              bot.sendMessage(chatId, `❌ حدث خطأ أثناء مزامنة الرشق: ${escapeHtml(err.message)}`, { parse_mode: "HTML" })
            );
          }
          const menu = buildSmmProvidersMenu("ar", appStore);
          await safeTelegramCall("handleAdminCallbacks.smmProvidersAfterSync", () =>
            bot.editMessageText(menu.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: menu.keyboard,
            })
          );
          return true;
        }

        // --- Manual SMM Services CRUD & Order Fulfillment ---
        if (query.data === "admin:smm_manual_list") {
          const menu = buildManualSmmListMenu(appStore);
          await safeTelegramCall("handleAdminCallbacks.smmManualList", () =>
            bot.editMessageText(menu.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: menu.keyboard,
            })
          );
          return true;
        }

        if (query.data === "admin:smm_manual_add") {
          clearUserState(query.from.id);
          const plats = PLATFORM_DEFS.slice(0, 12);
          const rows = [];
          for (let i = 0; i < plats.length; i += 2) {
            rows.push(
              plats.slice(i, i + 2).map((p) => ({
                text: `${p.icon} ${p.label_ar}`,
                callback_data: `admin:smm_mp:${p.key}`,
              }))
            );
          }
          rows.push([{ text: "🔙 رجوع للخدمات اليدوية", callback_data: "admin:smm_manual_list" }]);
          await safeTelegramCall("handleAdminCallbacks.smmManualPickPlat", () =>
            bot.editMessageText(
              "➕ <b>إضافة خدمة رشق يدوياً — الخطوة 1/5</b>\n\nاختر <b>المنصة / التطبيق</b> الذي ستظهر تحته الخدمة:",
              { chat_id: chatId, message_id: messageId, parse_mode: "HTML", reply_markup: { inline_keyboard: rows } }
            )
          );
          return true;
        }

        if (query.data.startsWith("admin:smm_mp:")) {
          const platKey = query.data.split(":")[2];
          const pDef = getPlatformDef(platKey);
          const cats = CATEGORY_ORDER.slice(0, 12).map((k) => CATEGORY_DEFS[k]).filter(Boolean);
          const rows = [];
          for (let i = 0; i < cats.length; i += 2) {
            rows.push(
              cats.slice(i, i + 2).map((c) => ({
                text: `${c.icon} ${c.label_ar}`,
                callback_data: `admin:smm_mc:${platKey}:${c.key}`,
              }))
            );
          }
          rows.push([{ text: "🔙 رجوع للمنصات", callback_data: "admin:smm_manual_add" }]);
          await safeTelegramCall("handleAdminCallbacks.smmManualPickCat", () =>
            bot.editMessageText(
              `➕ <b>إضافة خدمة رشق يدوياً — الخطوة 2/5</b>\n\nالمنصة: ${pDef.icon} <b>${escapeHtml(pDef.label_ar)}</b>\nاختر الآن <b>تبويب الفئة</b>:`,
              { chat_id: chatId, message_id: messageId, parse_mode: "HTML", reply_markup: { inline_keyboard: rows } }
            )
          );
          return true;
        }

        if (query.data.startsWith("admin:smm_mc:")) {
          const [, , platKey, catKey] = query.data.split(":");
          const pDef = getPlatformDef(platKey);
          const cDef = CATEGORY_DEFS[catKey] || CATEGORY_DEFS.general;
          setUserState(query.from.id, "ADMIN_SMM_MANUAL_NAME", { platformKey: platKey, categoryKey: catKey });
          await safeTelegramCall("handleAdminCallbacks.smmManualAskName", () =>
            bot.sendMessage(
              chatId,
              `➕ <b>إضافة خدمة رشق يدوياً — الخطوة 3/5</b>\n\nالتبويب: ${pDef.icon} <b>${escapeHtml(pDef.label_ar)}</b> ⬅️ ${cDef.icon} <b>${escapeHtml(cDef.label_ar)}</b>\n\nأرسل الآن <b>الاسم العربي للخدمة</b> الذي سيظهر للعملاء (مثال: <code>أعضاء تيليجرام حقيقيون ضمان 30 يوم</code>):\nأو اكتب <code>Cancel</code> للإلغاء:`,
              { parse_mode: "HTML" }
            )
          );
          return true;
        }

        if (query.data.startsWith("admin:smm_manual_m:")) {
          const manualId = query.data.split(":")[2];
          const menu = buildSingleManualSmmMenu(appStore, manualId);
          await safeTelegramCall("handleAdminCallbacks.smmManualManage", () =>
            bot.editMessageText(menu.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: menu.keyboard,
            })
          );
          return true;
        }

        if (query.data.startsWith("admin:smm_manual_tog:")) {
          const manualId = query.data.split(":")[2];
          appStore.toggleManualSmmService(manualId);
          const menu = buildSingleManualSmmMenu(appStore, manualId);
          await safeTelegramCall("handleAdminCallbacks.smmManualToggle", () =>
            bot.editMessageText(menu.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: menu.keyboard,
            })
          );
          return true;
        }

        if (query.data.startsWith("admin:smm_manual_price:")) {
          const manualId = query.data.split(":")[2];
          const item = appStore.getManualSmmServiceById(manualId);
          if (!item) {
            await safeTelegramCall("handleAdminCallbacks.smmManualMissing", () =>
              bot.answerCallbackQuery(query.id, { text: "الخدمة غير موجودة.", show_alert: true })
            );
            return true;
          }
          setUserState(query.from.id, "ADMIN_SMM_MANUAL_EDIT_PRICE", { manualId: item.id });
          await safeTelegramCall("handleAdminCallbacks.smmManualAskNewPrice", () =>
            bot.sendMessage(
              chatId,
              `💰 <b>تعديل سعر الخدمة:</b> ${escapeHtml(item.nameAr)}\nالسعر الحالي: <code>$${Number(item.pricePer1000Usd || 0).toFixed(2)}</code> لكل 1,000\n\nأرسل الآن السعر الجديد بالدولار لكل 1,000 (مثال: <code>1.25</code>):\nأو اكتب <code>Cancel</code> للإلغاء:`,
              { parse_mode: "HTML" }
            )
          );
          return true;
        }

        if (query.data.startsWith("admin:smm_manual_del:")) {
          const manualId = query.data.split(":")[2];
          appStore.deleteManualSmmService(manualId);
          await safeTelegramCall("handleAdminCallbacks.smmManualDelToast", () =>
            bot.answerCallbackQuery(query.id, { text: "🗑️ تم حذف الخدمة اليدوية.", show_alert: true })
          );
          const menu = buildManualSmmListMenu(appStore);
          await safeTelegramCall("handleAdminCallbacks.smmManualAfterDel", () =>
            bot.editMessageText(menu.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: menu.keyboard,
            })
          );
          return true;
        }

        if (query.data.startsWith("admin:smm_ord_done:")) {
          const txId = query.data.split(":")[2];
          const tx = appStore.getTransactionById(txId);
          if (!tx || tx.type !== "social_boost_order") {
            await bot.answerCallbackQuery(query.id, { text: "الطلب غير موجود.", show_alert: true });
            return true;
          }
          if (tx.status === "completed") {
            await bot.answerCallbackQuery(query.id, { text: "✅ الطلب مكتمل مسبقاً.", show_alert: true });
            return true;
          }
          if (tx.status === "refunded" || tx.status === "cancelled") {
            await bot.answerCallbackQuery(query.id, { text: "⚠️ الطلب ملغي ومسترد مسبقاً.", show_alert: true });
            return true;
          }
          appStore.updateTransactionById(tx.id, {
            status: "completed",
            completedAt: new Date().toISOString(),
            completedByAdminId: query.from.id,
          });
          await bot.answerCallbackQuery(query.id, { text: "✅ تم اعتماد تنفيذ الطلب!", show_alert: true });
          await safeTelegramCall("admin.smmOrdDone.edit", () =>
            bot.editMessageReplyMarkup({ inline_keyboard: [[{ text: "✅ تم التنفيذ للعميل", callback_data: "noop" }]] }, { chat_id: chatId, message_id: messageId })
          );
          safeTelegramCall("admin.smmOrdDone.notify", () =>
            bot.sendMessage(
              tx.userId,
              `✅ <b>تم إكمال طلب الرشق الخاص بك بنجاح!</b>\n🆔 رقم الطلب: <code>${escapeHtml(tx.providerOrderId || tx.id)}</code>\n🕵🏻 الخدمة: ${escapeHtml(tx.serviceName || tx.serviceId)}\n🔗 الرابط: <code>${escapeHtml(tx.link || "")}</code>`,
              { parse_mode: "HTML" }
            )
          ).catch(() => {});
          return true;
        }

        if (query.data.startsWith("admin:smm_ord_refund:")) {
          const txId = query.data.split(":")[2];
          const tx = appStore.getTransactionById(txId);
          if (!tx || tx.type !== "social_boost_order") {
            await bot.answerCallbackQuery(query.id, { text: "الطلب غير موجود.", show_alert: true });
            return true;
          }
          if (tx.status === "refunded" || tx.status === "cancelled") {
            await bot.answerCallbackQuery(query.id, { text: "⚠️ تم استرداد هذا الطلب مسبقاً.", show_alert: true });
            return true;
          }
          if (tx.status !== "pending") {
            await bot.answerCallbackQuery(query.id, { text: "⚠️ لا يمكن إلغاء طلب غير معلق.", show_alert: true });
            return true;
          }
          // Mark refunded BEFORE crediting user balance (atomic idempotency guard)
          appStore.updateTransactionById(tx.id, {
            status: "refunded",
            refundedAt: new Date().toISOString(),
            refundedByAdminId: query.from.id,
          });
          if (Number(tx.profitRub || 0) > 0) {
            appStore.reverseProfit(tx.profitRub, tx.createdAt);
          }
          appStore.addBalance(tx.userId, Number(tx.amount || 0));
          appStore.decrementTransactions(tx.userId);
          await bot.answerCallbackQuery(query.id, { text: "💸 تم إلغاء الطلب وإرجاع المبلغ للعميل!", show_alert: true });
          await safeTelegramCall("admin.smmOrdRefund.edit", () =>
            bot.editMessageReplyMarkup({ inline_keyboard: [[{ text: "❌ ملغي ومسترد للعميل", callback_data: "noop" }]] }, { chat_id: chatId, message_id: messageId })
          );
          const refundTarget = appStore.findUserById(tx.userId);
          const refundTargetLang = getUserLang(refundTarget || {});
          const refundUsdLabel = formatRubInCurrency(Number(tx.amount || 0), "USD", RUB_PER_USD, { precise: true });
          safeTelegramCall("admin.smmOrdRefund.notify", () =>
            bot.sendMessage(
              tx.userId,
              refundTargetLang === "en"
                ? `❌ <b>Boost order canceled and refunded!</b>\n🆔 Order ID: <code>${escapeHtml(tx.providerOrderId || tx.id)}</code>\n💸 Refunded Amount: <code>${escapeHtml(refundUsdLabel)} USD</code>`
                : `❌ <b>تم إلغاء طلب الرشق وإرجاع رصيدك!</b>\n🆔 رقم الطلب: <code>${escapeHtml(tx.providerOrderId || tx.id)}</code>\n💸 المبلغ المسترجع: <code>${escapeHtml(refundUsdLabel)} USD</code>`,
              { parse_mode: "HTML" }
            )
          ).catch(() => {});
          return true;
        }

        if (query.data === "admin:smm_add") {
          setUserState(query.from.id, "ADMIN_AWAITING_SMM_NAME");
          await safeTelegramCall("handleAdminCallbacks.smmAddPrompt", () =>
            bot.sendMessage(chatId, "أرسل اسم موقع الرشق الجديد (مثال: SMMTigers):\nأو اكتب Cancel للإلغاء:")
          );
          return true;
        }

        if (query.data.startsWith("admin:smm_manage:")) {
          const providerId = query.data.split(":")[2];
          const provider = appStore.getSmmProviderById(providerId);
          if (!provider) {
            await safeTelegramCall("handleAdminCallbacks.smmNotFound", () =>
              bot.answerCallbackQuery(query.id, { text: "المزود غير موجود.", show_alert: true })
            );
            return true;
          }
          const menu = buildSingleSmmProviderMenu("ar", provider);
          await safeTelegramCall("handleAdminCallbacks.smmManageView", () =>
            bot.editMessageText(menu.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: menu.keyboard,
            })
          );
          return true;
        }

        if (query.data.startsWith("admin:smm_toggle:")) {
          const providerId = query.data.split(":")[2];
          appStore.toggleSmmProvider(providerId);
          const provider = appStore.getSmmProviderById(providerId);
          if (provider) {
            const menu = buildSingleSmmProviderMenu("ar", provider);
            await safeTelegramCall("handleAdminCallbacks.smmToggle", () =>
              bot.editMessageText(menu.text, {
                chat_id: chatId,
                message_id: messageId,
                parse_mode: "HTML",
                reply_markup: menu.keyboard,
              })
            );
          }
          return true;
        }

        if (query.data.startsWith("admin:smm_delete_confirm:")) {
          const providerId = query.data.split(":")[2];
          appStore.deleteSmmProvider(providerId);
          await safeTelegramCall("handleAdminCallbacks.smmDeletedToast", () =>
            bot.answerCallbackQuery(query.id, { text: "🗑️ تم حذف المزود بنجاح.", show_alert: true })
          );
          const menu = buildSmmProvidersMenu("ar", appStore);
          await safeTelegramCall("handleAdminCallbacks.smmProvidersAfterDelete", () =>
            bot.editMessageText(menu.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: menu.keyboard,
            })
          );
          return true;
        }

        // --- Ready Telegram Numbers Providers Handlers ---
        if (query.data === "admin:tg_ready_providers") {
          const menu = buildTgReadyProvidersMenu("ar", appStore);
          await safeTelegramCall("handleAdminCallbacks.tgReadyProviders", () =>
            bot.editMessageText(menu.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: menu.keyboard,
            })
          );
          return true;
        }

        if (query.data.startsWith("admin:tg_ready_manage:")) {
          const providerKey = query.data.split(":")[2];
          const provider = appStore.getTgReadyProvider(providerKey);
          if (!provider) {
            await safeTelegramCall("handleAdminCallbacks.tgReadyNotFound", () =>
              bot.answerCallbackQuery(query.id, { text: "الموقع غير موجود.", show_alert: true })
            );
            return true;
          }
          const menu = buildSingleTgReadyProviderMenu("ar", provider);
          await safeTelegramCall("handleAdminCallbacks.tgReadyManageView", () =>
            bot.editMessageText(menu.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: menu.keyboard,
            })
          );
          return true;
        }

        if (query.data.startsWith("admin:tg_ready_toggle:")) {
          const providerKey = query.data.split(":")[2];
          appStore.toggleTgReadyProvider(providerKey);
          const provider = appStore.getTgReadyProvider(providerKey);
          if (provider) {
            const menu = buildSingleTgReadyProviderMenu("ar", provider);
            await safeTelegramCall("handleAdminCallbacks.tgReadyToggle", () =>
              bot.editMessageText(menu.text, {
                chat_id: chatId,
                message_id: messageId,
                parse_mode: "HTML",
                reply_markup: menu.keyboard,
              })
            );
          } else {
            const menu = buildTgReadyProvidersMenu("ar", appStore);
            await safeTelegramCall("handleAdminCallbacks.tgReadyToggleBack", () =>
              bot.editMessageText(menu.text, {
                chat_id: chatId,
                message_id: messageId,
                parse_mode: "HTML",
                reply_markup: menu.keyboard,
              })
            );
          }
          return true;
        }

        if (query.data === "admin:tg_ready_add") {
          setUserState(query.from.id, "ADMIN_AWAITING_TG_READY_ADD_NAME");
          await safeTelegramCall("handleAdminCallbacks.tgReadyAddPrompt", () =>
            bot.sendMessage(chatId, "أرسل اسم موقع أرقام تيليجرام الجاهزة الجديد:\nأو اكتب Cancel للإلغاء:")
          );
          return true;
        }

        if (query.data.startsWith("admin:edit_tg_ready_key:")) {
          const providerKey = query.data.split(":")[2];
          setUserState(query.from.id, "ADMIN_AWAITING_TG_READY_KEY", { providerKey });
          await safeTelegramCall("handleAdminCallbacks.editTgReadyKeyPrompt", () =>
            bot.sendMessage(chatId, `أرسل المفتاح (API Key) الجديد لموقع أرقام تيليجرام الجاهزة [${providerKey}]:\nأو اكتب Cancel للإلغاء:`)
          );
          return true;
        }

        if (query.data.startsWith("admin:edit_tg_ready_url:")) {
          const providerKey = query.data.split(":")[2];
          setUserState(query.from.id, "ADMIN_AWAITING_TG_READY_URL", { providerKey });
          await safeTelegramCall("handleAdminCallbacks.editTgReadyUrlPrompt", () =>
            bot.sendMessage(chatId, `أرسل الرابط (Base URL) الجديد لموقع أرقام تيليجرام الجاهزة [${providerKey}]:\nأو اكتب Cancel للإلغاء:`)
          );
          return true;
        }

        if (query.data.startsWith("admin:edit_tg_ready_name:")) {
          const providerKey = query.data.split(":")[2];
          setUserState(query.from.id, "ADMIN_AWAITING_TG_READY_NAME", { providerKey });
          await safeTelegramCall("handleAdminCallbacks.editTgReadyNamePrompt", () =>
            bot.sendMessage(chatId, `أرسل الاسم الجديد لموقع أرقام تيليجرام الجاهزة [${providerKey}]:\nأو اكتب Cancel للإلغاء:`)
          );
          return true;
        }

        if (query.data.startsWith("admin:delete_tg_ready:")) {
          const providerKey = query.data.split(":")[2];
          appStore.deleteTgReadyProvider(providerKey);
          await safeTelegramCall("handleAdminCallbacks.tgReadyDeletedToast", () =>
            bot.answerCallbackQuery(query.id, { text: "🗑️ تم حذف موقع الأرقام الجاهزة بنجاح.", show_alert: true })
          );
          const menu = buildTgReadyProvidersMenu("ar", appStore);
          await safeTelegramCall("handleAdminCallbacks.tgReadyProvidersAfterDelete", () =>
            bot.editMessageText(menu.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: menu.keyboard,
            })
          );
          return true;
        }

        if (query.data.startsWith("admin:smm_edit_name:")) {
          const providerId = query.data.split(":")[2];
          setUserState(query.from.id, "ADMIN_AWAITING_SMM_EDIT_NAME", { providerId });
          await safeTelegramCall("handleAdminCallbacks.smmEditNamePrompt", () =>
            bot.sendMessage(chatId, "أرسل الاسم الجديد للمزود:\nأو اكتب Cancel للإلغاء:")
          );
          return true;
        }

        if (query.data.startsWith("admin:smm_edit_url:")) {
          const providerId = query.data.split(":")[2];
          setUserState(query.from.id, "ADMIN_AWAITING_SMM_EDIT_URL", { providerId });
          await safeTelegramCall("handleAdminCallbacks.smmEditUrlPrompt", () =>
            bot.sendMessage(chatId, "أرسل رابط الـ API الجديد للمزود:\nأو اكتب Cancel للإلغاء:")
          );
          return true;
        }

        if (query.data.startsWith("admin:smm_edit_key:")) {
          const providerId = query.data.split(":")[2];
          setUserState(query.from.id, "ADMIN_AWAITING_SMM_EDIT_KEY", { providerId });
          await safeTelegramCall("handleAdminCallbacks.smmEditKeyPrompt", () =>
            bot.sendMessage(chatId, "أرسل مفتاح الـ API الجديد للمزود:\nأو اكتب Cancel للإلغاء:")
          );
          return true;
        }

        if (query.data.startsWith("admin:hub:")) {
          const hubKey = query.data.split(":")[2];
          const hub = buildServiceHub(hubKey, appStore);
          await safeTelegramCall("admin.hub", () =>
            bot.editMessageText(hub.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: hub.keyboard,
            })
          );
          return true;
        }

        if (query.data.startsWith("admin:svc_toggle:")) {
          const hubKey = query.data.split(":")[2];
          const svcKey = hubKey === "wa" ? "whatsapp_ready" : (hubKey === "tg" ? "telegram_ready" : "social_boost");
          const current = appStore.getServiceSetting(svcKey);
          appStore.updateServiceSetting(svcKey, { enabled: current.enabled === false });
          const hub = buildServiceHub(hubKey, appStore);
          await safeTelegramCall("admin.svcToggle", () =>
            bot.editMessageText(hub.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: hub.keyboard,
            })
          );
          return true;
        }

        if (query.data.startsWith("admin:svc_margin:")) {
          const hubKey = query.data.split(":")[2];
          const svcKey = hubKey === "wa" ? "whatsapp_ready" : (hubKey === "tg" ? "telegram_ready" : "social_boost");
          const current = appStore.getServiceSetting(svcKey);
          setUserState(query.from.id, "ADMIN_AWAITING_SVC_MARGIN", { hubKey, serviceKey: svcKey });
          await safeTelegramCall("admin.svcMarginPrompt", () =>
            bot.sendMessage(
              chatId,
              `📈 <b>تعديل نسبة هامش الربح (${hubKey.toUpperCase()})</b>\n\nالنسبة الحالية: <code>${current.profitMarginPercent ?? 30}%</code>\nأرسل الآن النسبة الجديدة بالأرقام فقط (مثال: <code>25</code> أو <code>40</code>):\nأو اكتب <code>Cancel</code> للإلغاء:`,
              { parse_mode: "HTML" }
            )
          );
          return true;
        }

        if (query.data.startsWith("admin:svc_rate:")) {
          const hubKey = query.data.split(":")[2];
          const svcKey = hubKey === "wa" ? "whatsapp_ready" : (hubKey === "tg" ? "telegram_ready" : "social_boost");
          const current = appStore.getServiceSetting(svcKey);
          setUserState(query.from.id, "ADMIN_AWAITING_SVC_RATE", { hubKey, serviceKey: svcKey });
          await safeTelegramCall("admin.svcRatePrompt", () =>
            bot.sendMessage(
              chatId,
              `💱 <b>تعديل سعر صرف الروبل لكل $1 (${hubKey.toUpperCase()})</b>\n\nالسعر الحالي: <code>${current.exchangeRateRubPerUsd || 85} ₽</code> = <code>$1</code>\nأرسل الآن سعر الصرف الجديد (مثال: <code>85</code> أو <code>90</code>):\nأو اكتب <code>Cancel</code> للإلغاء:`,
              { parse_mode: "HTML" }
            )
          );
          return true;
        }

        if (query.data.startsWith("admin:svc_check:")) {
          const hubKey = query.data.split(":")[2];
          const waitMsg = await safeTelegramCall("admin.svcCheck.wait", () =>
            bot.sendMessage(chatId, `⏳ جاري فحص أرصدة مواقع قسم (${hubKey.toUpperCase()}) فقط...`)
          );
          const report = await buildSingleServiceCheckReport(hubKey, appStore);
          if (waitMsg?.message_id) {
            await safeTelegramCall("admin.svcCheck.edit", () =>
              bot.editMessageText(report.text, {
                chat_id: chatId,
                message_id: waitMsg.message_id,
                parse_mode: "HTML",
                reply_markup: report.keyboard,
              })
            );
          } else {
            await safeTelegramCall("admin.svcCheck.send", () =>
              bot.sendMessage(chatId, report.text, { parse_mode: "HTML", reply_markup: report.keyboard })
            );
          }
          return true;
        }

        if (query.data.startsWith("admin:orders_log:")) {
          const filter = query.data.split(":")[2] || "all";
          const menu = buildOrdersLogMenu(appStore, filter);
          await safeTelegramCall("admin.ordersLog", () =>
            bot.editMessageText(menu.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: menu.keyboard,
            })
          );
          return true;
        }

        if (query.data.startsWith("admin:acc_hub:")) {
          const range = query.data.split(":")[2] || "all";
          const acc = getAccountingService();
          const base = String(getRuntimePublicBaseUrl() || PUBLIC_BASE_URL || "").replace(/\/+$/, "");
          const webUrl = base ? `${base}/admin/accounting` : "";
          const menu = acc.buildAccountingHubMessage(appStore, range, webUrl);
          await safeTelegramCall("admin.accHub", () =>
            bot.editMessageText(menu.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: menu.keyboard,
            })
          );
          return true;
        }

        if (query.data.startsWith("admin:stats_hub:")) {
          const parts = query.data.split(":");
          const dept = parts[2] || "tg";
          const range = parts[3] || "all";
          const acc = getAccountingService();
          const menu = acc.buildDepartmentStatsMessage(appStore, dept, range);
          await safeTelegramCall("admin.statsHub", () =>
            bot.editMessageText(menu.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: menu.keyboard,
            })
          );
          return true;
        }

        if (query.data.startsWith("admin:acc_archive:")) {
          const parts = query.data.split(":");
          const method = parts[2] || "all";
          const page = Math.max(0, Number(parts[3] || 0));
          const acc = getAccountingService();
          const menu = acc.buildPaymentsArchiveMessage(appStore, method, page);
          await safeTelegramCall("admin.accArchive", () =>
            bot.editMessageText(menu.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: menu.keyboard,
            })
          );
          return true;
        }

        if (query.data.startsWith("admin:acc_entry:")) {
          const kind = query.data.split(":")[2] || "expense";
          const hints = {
            income: "📈 <b>تسجيل دخل إضافي</b>\nأرسل سطراً بالشكل التالي:\n<code>المبلغ المحفظة الوصف</code>\nمثال:\n<code>25 binance ربح بيع خارجي</code>\n\nالمحافظ المتاحة: <code>jeeb</code>, <code>kuraimi_pos</code>, <code>binance</code>, <code>stars</code>, <code>crypto</code>, <code>cash_other</code>",
            expense: "📤 <b>تسجيل مصروف أو سحب</b>\nأرسل سطراً بالشكل التالي:\n<code>المبلغ المحفظة الوصف</code>\nمثال:\n<code>10 jeeb اشتراك استضافة Render</code>\n\nالمحافظ المتاحة: <code>jeeb</code>, <code>kuraimi_pos</code>, <code>binance</code>, <code>stars</code>, <code>crypto</code>, <code>cash_other</code>",
            supplier_fund: "🔌 <b>تسجيل إيداع لمورد API</b>\nأرسل سطراً بالشكل التالي:\n<code>المبلغ المحفظة معرّف_المورد الوصف</code>\nمثال:\n<code>50 binance tg_storm شحن ستورم</code>\n(أو اكتب <code>auto</code> كمعرف مورد)",
            opening: "💼 <b>ضبط رصيد افتتاحي لمحفظة</b>\nأرسل سطراً بالشكل التالي:\n<code>المبلغ المحفظة</code>\nمثال:\n<code>120 binance</code>",
          };
          setUserState(query.from.id, "ADMIN_ACC_ENTRY", { kind });
          await safeTelegramCall("admin.accEntryPrompt", () =>
            bot.sendMessage(
              chatId,
              `${hints[kind] || hints.expense}\n\nأو أرسل <b>إلغاء</b> للتراجع.`,
              {
                parse_mode: "HTML",
                reply_markup: { inline_keyboard: [[{ text: "❌ إلغاء", callback_data: "admin:acc_hub:all" }]] },
              }
            )
          );
          return true;
        }

        if (query.data.startsWith("admin:tg_ready_test:")) {
          const providerKey = query.data.split(":")[2];
          await safeTelegramCall("admin.tgTestToast", () =>
            bot.answerCallbackQuery(query.id, { text: "⏳ جاري فحص الرصيد...", show_alert: false })
          );
          const res = await checkSmsProviderBalance(providerKey, appStore);
          await safeTelegramCall("admin.tgTestSend", () =>
            bot.sendMessage(
              chatId,
              `✈️ <b>فحص موقع تيليجرام (${escapeHtml(res.name)}):</b>\n\n• الحالة: ${res.statusText}\n• الرصيد الحالي: <b>${escapeHtml(res.formatted)}</b>`,
              { parse_mode: "HTML" }
            )
          );
          return true;
        }

        // --- Ready WhatsApp Numbers Providers (100% Isolated) ---
        if (query.data === "admin:wa_ready_providers") {
          const menu = buildWaReadyProvidersMenu("ar", appStore);
          await safeTelegramCall("admin.waReadyProviders", () =>
            bot.editMessageText(menu.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: menu.keyboard,
            })
          );
          return true;
        }

        if (query.data.startsWith("admin:wa_ready_manage:")) {
          const providerKey = query.data.split(":")[2];
          const provider = appStore.getWaReadyProvider(providerKey);
          if (!provider) {
            await safeTelegramCall("admin.waReadyNotFound", () =>
              bot.answerCallbackQuery(query.id, { text: "الموقع غير موجود.", show_alert: true })
            );
            return true;
          }
          const menu = buildSingleWaReadyProviderMenu("ar", provider);
          await safeTelegramCall("admin.waReadyManage", () =>
            bot.editMessageText(menu.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: menu.keyboard,
            })
          );
          return true;
        }

        if (query.data.startsWith("admin:wa_ready_test:")) {
          const providerKey = query.data.split(":")[2];
          await safeTelegramCall("admin.waTestToast", () =>
            bot.answerCallbackQuery(query.id, { text: "⏳ جاري فحص الرصيد...", show_alert: false })
          );
          const res = await checkSmsProviderBalance(providerKey, appStore);
          await safeTelegramCall("admin.waTestSend", () =>
            bot.sendMessage(
              chatId,
              `🟢 <b>فحص موقع واتساب (${escapeHtml(res.name)}):</b>\n\n• الحالة: ${res.statusText}\n• الرصيد الحالي: <b>${escapeHtml(res.formatted)}</b>`,
              { parse_mode: "HTML" }
            )
          );
          return true;
        }

        if (query.data.startsWith("admin:wa_ready_toggle:")) {
          const providerKey = query.data.split(":")[2];
          appStore.toggleWaReadyProvider(providerKey);
          const provider = appStore.getWaReadyProvider(providerKey);
          const menu = provider
            ? buildSingleWaReadyProviderMenu("ar", provider)
            : buildWaReadyProvidersMenu("ar", appStore);
          await safeTelegramCall("admin.waReadyToggle", () =>
            bot.editMessageText(menu.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: menu.keyboard,
            })
          );
          return true;
        }

        if (query.data === "admin:wa_ready_add") {
          setUserState(query.from.id, "ADMIN_AWAITING_WA_READY_ADD_NAME");
          await safeTelegramCall("admin.waReadyAddPrompt", () =>
            bot.sendMessage(chatId, "🟢 <b>إضافة موقع API أرقام واتساب جاهزة جديد:</b>\n\nأرسل اسم الموقع (مثال: واتساب HeroSMS):\nأو اكتب <code>Cancel</code> للإلغاء:", { parse_mode: "HTML" })
          );
          return true;
        }

        if (query.data.startsWith("admin:edit_wa_ready_key:")) {
          const providerKey = query.data.split(":")[2];
          setUserState(query.from.id, "ADMIN_AWAITING_WA_READY_KEY", { providerKey });
          await safeTelegramCall("admin.editWaReadyKey", () =>
            bot.sendMessage(chatId, `أرسل المفتاح (API Key) الجديد لموقع واتساب [${providerKey}]:\nأو اكتب Cancel للإلغاء:`)
          );
          return true;
        }

        if (query.data.startsWith("admin:edit_wa_ready_url:")) {
          const providerKey = query.data.split(":")[2];
          setUserState(query.from.id, "ADMIN_AWAITING_WA_READY_URL", { providerKey });
          await safeTelegramCall("admin.editWaReadyUrl", () =>
            bot.sendMessage(chatId, `أرسل الرابط (Base URL) الجديد لموقع واتساب [${providerKey}]:\nأو اكتب Cancel للإلغاء:`)
          );
          return true;
        }

        if (query.data.startsWith("admin:edit_wa_ready_name:")) {
          const providerKey = query.data.split(":")[2];
          setUserState(query.from.id, "ADMIN_AWAITING_WA_READY_NAME", { providerKey });
          await safeTelegramCall("admin.editWaReadyName", () =>
            bot.sendMessage(chatId, `أرسل الاسم الجديد لموقع واتساب [${providerKey}]:\nأو اكتب Cancel للإلغاء:`)
          );
          return true;
        }

        if (query.data.startsWith("admin:delete_wa_ready:")) {
          const providerKey = query.data.split(":")[2];
          appStore.deleteWaReadyProvider(providerKey);
          await safeTelegramCall("admin.waReadyDeleteToast", () =>
            bot.answerCallbackQuery(query.id, { text: "🗑️ تم حذف موقع واتساب بنجاح.", show_alert: true })
          );
          const menu = buildWaReadyProvidersMenu("ar", appStore);
          await safeTelegramCall("admin.waReadyAfterDelete", () =>
            bot.editMessageText(menu.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: menu.keyboard,
            })
          );
          return true;
        }

        if (query.data.startsWith("admin:kuraimi_approve:") || query.data.startsWith("admin:kuraimi_reject:")) {
          const isApprove = query.data.startsWith("admin:kuraimi_approve:");
          const txRecordId = query.data.split(":")[2];
          const txRecord = (appStore.transactions || []).find((t) => String(t.id) === String(txRecordId));
          if (!txRecord || txRecord.type !== "topup_kuraimi_pending" || txRecord.status !== "pending") {
            await safeTelegramCall("admin.kuraimi.already", () =>
              bot.answerCallbackQuery(query.id, { text: "⚠️ تم معالجة هذا الطلب مسبقاً.", show_alert: true })
            );
            return true;
          }

          if (!isApprove) {
            appStore.updateTransactionById(txRecord.id, { status: "rejected", reviewedAt: new Date().toISOString() });
            await safeTelegramCall("admin.kuraimi.rejectEdit", () =>
              bot.editMessageText(
                `❌ <b>تم رفض طلب نقطة مشتريات كريمي</b>\n👤 العميل: <code>${txRecord.userId}</code>\n💵 المبلغ: <code>${txRecord.amountLocal} YER</code>`,
                { chat_id: chatId, message_id: messageId, parse_mode: "HTML" }
              )
            );
            await safeTelegramCall("admin.kuraimi.rejectNotify", () =>
              bot.sendMessage(
                txRecord.userId,
                "❌ لم يتم تأكيد طلب السداد عبر نقطة مشتريات كريمي. يرجى التواصل مع الدعم الفني.",
                { parse_mode: "HTML" }
              )
            );
            return true;
          }

          // Mark paid synchronously before crediting balance
          appStore.updateTransactionById(txRecord.id, { status: "paid", reviewedAt: new Date().toISOString() });
          appStore.addBalance(txRecord.userId, txRecord.amount);
          appStore.addDeposit(txRecord.userId, txRecord.amount);
          const updatedTarget = appStore.incrementTransactions(txRecord.userId);
          appStore.addTransaction({
            type: "topup_kuraimi_paid",
            userId: txRecord.userId,
            amount: txRecord.amount,
            amountLocal: txRecord.amountLocal,
            method: "نقطة مشتريات كريمي",
            serviceKey: "balance_topup",
            status: "completed",
          });
          const targetObj = updatedTarget || appStore.findUserById(txRecord.userId) || { language: "ar" };
          const usdAdded = Number((Number(txRecord.amount || 0) / Math.max(1, RUB_PER_USD)).toFixed(2));
          const addedFormatted = formatUsdInCurrency(usdAdded, getUserDisplayCurrency(targetObj));
          const totalFormatted = formatUserBalance(targetObj);

          await safeTelegramCall("admin.kuraimi.approveEdit", () =>
            bot.editMessageText(
              `✅ <b>تم اعتماد طلب نقطة مشتريات كريمي وشحن العميل</b>\n👤 العميل: <code>${txRecord.userId}</code>\n💵 المبلغ: <code>${txRecord.amountLocal} YER</code> ($${usdAdded.toFixed(2)})`,
              { chat_id: chatId, message_id: messageId, parse_mode: "HTML" }
            )
          );
          await safeTelegramCall("admin.kuraimi.approveNotify", () =>
            bot.sendMessage(
              txRecord.userId,
              [
                "✅ <b>تم تأكيد السداد عبر نقطة مشتريات كريمي وإضافة الرصيد!</b>",
                `💰 <b>المضاف لرصيدك:</b> <b>${escapeHtml(addedFormatted)}</b> (<code>$${usdAdded.toFixed(2)}</code>)`,
                `🏦 <b>رصيدك الحالي:</b> <b>${escapeHtml(totalFormatted)}</b>`,
              ].join("\n"),
              { parse_mode: "HTML" }
            )
          );
          return true;
        }

        if (query.data.startsWith("admin:users_list:")) {
          const parts = query.data.split(":");
          const filter = parts[2] || "all";
          const page = Number(parts[3] || 0);
          const menu = buildUsersGridMenu(appStore, filter, page);
          await safeTelegramCall("admin.usersList", () =>
            bot.editMessageText(menu.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: menu.keyboard,
            })
          );
          return true;
        }

        if (query.data.startsWith("admin:user_card:")) {
          const parts = query.data.split(":");
          const targetId = Number(parts[2]);
          const filter = parts[3] || "all";
          const page = Number(parts[4] || 0);
          clearUserState(query.from.id);
          const card = buildUserManageCard(appStore, targetId, filter, page);
          await safeTelegramCall("admin.userCard", () =>
            bot.editMessageText(card.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: card.keyboard,
            })
          );
          return true;
        }

        if (query.data.startsWith("admin:u_txs:")) {
          const parts = query.data.split(":");
          const targetId = Number(parts[2]);
          const filter = parts[3] || "all";
          const page = Number(parts[4] || 0);
          const txsCard = buildUserTransactionsCard(appStore, targetId, filter, page);
          await safeTelegramCall("admin.userTxs", () =>
            bot.editMessageText(txsCard.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: txsCard.keyboard,
            })
          );
          return true;
        }

        if (query.data.startsWith("admin:u_add:")) {
          const parts = query.data.split(":");
          const targetId = Number(parts[2]);
          const filter = parts[3] || "all";
          const page = Number(parts[4] || 0);
          const target = appStore.findUserById(targetId);
          if (!target) {
            await safeTelegramCall("admin.uAdd.missing", () =>
              bot.answerCallbackQuery(query.id, { text: "❌ العميل غير موجود.", show_alert: true })
            );
            return true;
          }
          setUserState(query.from.id, "AWAITING_ADD_BALANCE_AMOUNT", {
            targetUserId: targetId,
            returnToCard: true,
            filter,
            page,
          });
          await safeTelegramCall("admin.uAdd.prompt", () =>
            bot.sendMessage(
              chatId,
              `➕ <b>إضافة رصيد للعميل:</b> ${escapeHtml(target.firstName || target.username || String(targetId))} (<code>${targetId}</code>)\n\nأرسل الآن المبلغ بالروبل (مثال: <code>100</code>):\nأو اكتب <code>Cancel</code> للإلغاء.`,
              { parse_mode: "HTML" }
            )
          );
          return true;
        }

        if (query.data.startsWith("admin:u_deduct:")) {
          const parts = query.data.split(":");
          const targetId = Number(parts[2]);
          const filter = parts[3] || "all";
          const page = Number(parts[4] || 0);
          const target = appStore.findUserById(targetId);
          if (!target) {
            await safeTelegramCall("admin.uDeduct.missing", () =>
              bot.answerCallbackQuery(query.id, { text: "❌ العميل غير موجود.", show_alert: true })
            );
            return true;
          }
          setUserState(query.from.id, "ADMIN_AWAITING_DEDUCT_BALANCE_AMOUNT", {
            targetUserId: targetId,
            returnToCard: true,
            filter,
            page,
          });
          await safeTelegramCall("admin.uDeduct.prompt", () =>
            bot.sendMessage(
              chatId,
              `➖ <b>خصم رصيد من العميل:</b> ${escapeHtml(target.firstName || target.username || String(targetId))} (<code>${targetId}</code>)\nرصيده الحالي: <code>${target.balance || 0} ₽</code>\n\nأرسل الآن المبلغ بالروبل للخصم:\nأو اكتب <code>Cancel</code> للإلغاء.`,
              { parse_mode: "HTML" }
            )
          );
          return true;
        }

        if (query.data.startsWith("admin:u_chat:")) {
          const parts = query.data.split(":");
          const targetId = Number(parts[2]);
          const filter = parts[3] || "all";
          const page = Number(parts[4] || 0);
          const target = appStore.findUserById(targetId);
          if (!target) {
            await safeTelegramCall("admin.uChat.missing", () =>
              bot.answerCallbackQuery(query.id, { text: "❌ العميل غير موجود.", show_alert: true })
            );
            return true;
          }
          setUserState(query.from.id, "ADMIN_AWAITING_USER_CHAT", {
            targetUserId: targetId,
            filter,
            page,
          });
          await safeTelegramCall("admin.uChat.prompt", () =>
            bot.sendMessage(
              chatId,
              `💬 <b>بدء دردشة مع العميل:</b> ${escapeHtml(target.firstName || target.username || String(targetId))} (<code>${targetId}</code>)\n\nاكتب رسالتك الآن وسيتم إرسالها مباشرة للعميل مع زر للرد عليك.\nأو اكتب <code>Cancel</code> للإلغاء.`,
              {
                parse_mode: "HTML",
                reply_markup: {
                  inline_keyboard: [[{ text: "🔙 رجوع لبطاقة العميل", callback_data: `admin:user_card:${targetId}:${filter}:${page}` }]],
                },
              }
            )
          );
          return true;
        }

        if (query.data.startsWith("admin:u_ban:")) {
          const parts = query.data.split(":");
          const targetId = Number(parts[2]);
          const filter = parts[3] || "all";
          const page = Number(parts[4] || 0);
          if (isAdminUser(targetId)) {
            await safeTelegramCall("admin.uBan.adminProtect", () =>
              bot.answerCallbackQuery(query.id, { text: "❌ لا يمكن حظر حساب المالك/المدير.", show_alert: true })
            );
            return true;
          }
          appStore.banUser(targetId, "حظر إداري من لوحة العملاء");
          clearUserState(targetId);
          await safeTelegramCall("admin.uBan.toast", () =>
            bot.answerCallbackQuery(query.id, { text: "🚫 تم حظر المستخدم بنجاح.", show_alert: true })
          );
          await safeTelegramCall("admin.uBan.notify", () =>
            bot.sendMessage(targetId, "⛔ <b>تم حظر حسابك من استخدام البوت من قبل الإدارة.</b>", { parse_mode: "HTML" })
          );
          const card = buildUserManageCard(appStore, targetId, filter, page);
          await safeTelegramCall("admin.uBan.card", () =>
            bot.editMessageText(card.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: card.keyboard,
            })
          );
          return true;
        }

        if (query.data.startsWith("admin:u_unban:")) {
          const parts = query.data.split(":");
          const targetId = Number(parts[2]);
          const filter = parts[3] || "all";
          const page = Number(parts[4] || 0);
          appStore.unbanUser(targetId);
          await safeTelegramCall("admin.uUnban.toast", () =>
            bot.answerCallbackQuery(query.id, { text: "✅ تم فك الحظر عن العميل بنجاح.", show_alert: true })
          );
          await safeTelegramCall("admin.uUnban.notify", () =>
            bot.sendMessage(targetId, "✅ <b>تم فك الحظر عن حسابك!</b> يمكنك الآن استخدام البوت بشكل طبيعي.", { parse_mode: "HTML" })
          );
          const card = buildUserManageCard(appStore, targetId, filter, page);
          await safeTelegramCall("admin.uUnban.card", () =>
            bot.editMessageText(card.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: card.keyboard,
            })
          );
          return true;
        }

        if (query.data.startsWith("admin:u_verify:")) {
          const parts = query.data.split(":");
          const targetId = Number(parts[2]);
          const filter = parts[3] || "all";
          const page = Number(parts[4] || 0);
          appStore.updateUser(targetId, { isVerified: true, languageSelected: true });
          await safeTelegramCall("admin.uVerify.toast", () =>
            bot.answerCallbackQuery(query.id, { text: "✔️ تم تفعيل حساب العميل وتوثيقه.", show_alert: false })
          );
          const card = buildUserManageCard(appStore, targetId, filter, page);
          await safeTelegramCall("admin.uVerify.card", () =>
            bot.editMessageText(card.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: card.keyboard,
            })
          );
          return true;
        }

        if (query.data.startsWith("admin:u_reset:")) {
          const parts = query.data.split(":");
          const targetId = Number(parts[2]);
          const filter = parts[3] || "all";
          const page = Number(parts[4] || 0);
          appStore.updateUser(targetId, { isVerified: false });
          clearUserState(targetId);
          await safeTelegramCall("admin.uReset.toast", () =>
            bot.answerCallbackQuery(query.id, { text: "🔄 سيُطلب من العميل حل الكابتشا من جديد.", show_alert: false })
          );
          const card = buildUserManageCard(appStore, targetId, filter, page);
          await safeTelegramCall("admin.uReset.card", () =>
            bot.editMessageText(card.text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "HTML",
              reply_markup: card.keyboard,
            })
          );
          return true;
        }

        if (query.data.startsWith("admin:emoji_slot:")) {
          const slotKey = query.data.split(":")[2];
          const slotMeta = CUSTOM_EMOJI_SLOTS.find((s) => s.key === slotKey);
          if (!slotMeta) {
            await safeTelegramCall("admin.emojiSlot.missing", () =>
              bot.answerCallbackQuery(query.id, { text: "❌ خانة غير معروفة.", show_alert: true })
            );
            return true;
          }
          setUserState(query.from.id, "ADMIN_AWAITING_EMOJI_SLOT", { slotKey });
          await safeTelegramCall("admin.emojiSlot.prompt", () =>
            bot.sendMessage(
              chatId,
              [
                `✨ <b>تخصيص أيقونة:</b> ${escapeHtml(slotMeta.labelAr)}`,
                "━━━━━━━━━━━━━━━━━━━",
                "• أرسل الآن <b>إيموجي متحرك</b> (من لوحة بريميوم) أو أرسل رقمه التعريفي (<code>custom_emoji_id</code>).",
                "• أو أرسل علامة الناقص <code>-</code> لإرجاع الخانة للافتراضي.",
                "• أو اكتب <code>Cancel</code> للإلغاء.",
              ].join("\n"),
              { parse_mode: "HTML" }
            )
          );
          return true;
        }

        return false;
    }
  } catch (error) {
    logBotError("handleAdminCallbacks", error, { userId: query.from?.id, data: query.data });
    return true;
  }
}

function shouldDeferCallbackAnswer(data) {
  return (
    data.startsWith("admin:") ||
    data.startsWith("adte:") ||
    data.startsWith("tg_ready:buy:") ||
    data.startsWith("tg_ready:copy:") ||
    data.startsWith("wa_ready:buy:") ||
    data.startsWith("buy_num_") ||
    data.startsWith("vnm:buy:") ||
    data.startsWith("sb:st:") ||
    data.startsWith("sb:rf:") ||
    data.startsWith("captcha:") ||
    data.startsWith("cancel_num_") ||
    data === "sub:verify" ||
    data.startsWith("api:copy") ||
    data.startsWith("jeeb:copy") ||
    data.startsWith("topup:copy")
  );
}

async function handleCallbackQuery(bot, query, appStore, appContext) {
  try {
    const data = String(query.data || "");

    // Instantly remove Telegram loading spinner for navigation buttons without swallowing native alert popups
    if (!query.__answered && !shouldDeferCallbackAnswer(data)) {
      query.__answered = true;
      safeTelegramCall("handleCallbackQuery.earlyAnswer", () => bot.answerCallbackQuery(query.id)).catch(() => {});
    }

    if (data.startsWith("admin:") || data.startsWith("adte:")) {
      return await handleAdminCallbacks(bot, query, appStore);
    }

    if (data.startsWith("setlang_")) {
      return false;
    }

    if (data === "captcha:refresh") {
      return await handleCaptchaRefresh(bot, query, appStore);
    }

    const gateUser = query.__cachedUser || appStore.getOrCreateUser(query.from);

    if (data === "sub:verify") {
      const chatIdV = query.message?.chat?.id || query.from?.id;
      const msgIdV = query.message?.message_id;
      const subLang = getUserLang(gateUser);
      const check = await checkAllRequiredChannels(bot, query.from.id, { force: true });
      if (!check.ok) {
        if (!query.__answered) {
          query.__answered = true;
          safeTelegramCall("sub.verify.missingToast", () =>
            bot.answerCallbackQuery(query.id, {
              text: subLang === "ar" ? "⚠️ لم تنضم إلى جميع القنوات بعد." : "⚠️ Please join all channels first.",
              show_alert: true,
            })
          ).catch(() => {});
        }
        const payload = buildForceJoinPayload(check.missing, subLang);
        const stillText = subLang === "ar"
          ? `${payload.text}\n\n⚠️ <i>لم يتم العثور على اشتراكك في القنوات أعلاه بعد. يرجى الانضمام ثم الضغط على التحقق مرة أخرى.</i>`
          : `${payload.text}\n\n⚠️ <i>You haven't joined all channels above yet. Please join and tap Verify again.</i>`;
        await safeTelegramCall("sub.verify.missing", () =>
          bot.editMessageText(stillText, {
            chat_id: chatIdV,
            message_id: msgIdV,
            parse_mode: "HTML",
            disable_web_page_preview: true,
            reply_markup: payload.reply_markup,
          })
        );
        return true;
      }

      if (!query.__answered) {
        query.__answered = true;
        safeTelegramCall("sub.verify.okToast", () => bot.answerCallbackQuery(query.id)).catch(() => {});
      }

      if (!isAdminUser(gateUser.userId)) {
        if (!gateUser.languageSelected) {
          await sendLanguageMenu(bot, chatIdV, msgIdV);
          return true;
        }
        if (!gateUser.isVerified) {
          await sendCaptchaChallenge(bot, chatIdV, gateUser.userId, subLang, {
            resetAttempts: true,
          });
          return true;
        }
      }

      await sendMainMenu(bot, chatIdV, gateUser, { messageId: msgIdV });
      return true;
    }

    // Fast onboarding + forced-join + ban gate (admins bypass)
    const gateChatId = query.message?.chat?.id || query.from?.id;
    if (!isAdminUser(query.from?.id) && gateUser?.isBanned) {
      await safeTelegramCall("callback.bannedNotice", () =>
        bot.sendMessage(
          gateChatId,
          getUserLang(gateUser) === "ar"
            ? "⛔ <b>تم حظر حسابك من استخدام البوت.</b>\nإذا كنت تعتقد أن هذا عن طريق الخطأ تواصل مع الإدارة."
            : "⛔ <b>Your account has been banned from using this bot.</b>",
          { parse_mode: "HTML" }
        )
      );
      return true;
    }
    if (!isAdminUser(query.from?.id)) {
      if (!gateUser.languageSelected) {
        await sendLanguageMenu(bot, gateChatId);
        return true;
      }
      const gateOk = await ensureUserSubscribed(bot, gateChatId, query.from?.id, {
        lang: getUserLang(gateUser),
      });
      if (!gateOk) {
        return true;
      }
      if (!gateUser.isVerified) {
        await sendCaptchaChallenge(bot, gateChatId, gateUser.userId, getUserLang(gateUser));
        return true;
      }
    }

    if (data === "service:tg_stars" || data.startsWith("stars:")) {
      const starsHandled = await handleTgStarsCallback(bot, query, appStore);
      if (starsHandled) {
        return true;
      }
    }

    if (data.startsWith("pro:") || data.startsWith("service_menu:pro_accounts:")) {
      const proHandled = await handleProAccountsCallback(bot, query, appStore);
      if (proHandled) {
        return true;
      }
    }

    if (data.startsWith("cloud:") || data === "service:cloud_services" || data.startsWith("service_menu:cloud_services:item:")) {
      const cloudHandled = await handleCloudServicesCallback(bot, query, appStore);
      if (cloudHandled) {
        return true;
      }
    }

    if (data.startsWith("ds:") || data === "service:other_services" || data.startsWith("service_menu:other_services:")) {
      const digitalHandled = await handleDigitalServicesCallback(bot, query, appStore);
      if (digitalHandled) {
        return true;
      }
    }

    if (data === "gt:confirm" || data === "gt:cancel") {
      const gameTopupHandled = await handleGameTopupCallback(bot, query, appStore);
      if (gameTopupHandled) {
        return true;
      }
    }

    if (data.startsWith("te:") || data.startsWith("service_menu:temporary_emails:item:")) {
      const tempEmailsHandled = await handleTemporaryEmailCallback(bot, query, appStore);
      if (tempEmailsHandled) {
        return true;
      }
    }

    if (data === "noop") {
      if (!query.__answered) {
        query.__answered = true;
        safeTelegramCall("callback.noop", () => bot.answerCallbackQuery(query.id)).catch(() => {});
      }
      return true;
    }

    // For non-deferred buttons, early ACK was already fired non-blocking at entry (zero extra wait!)
    if (!query.__answered && !shouldDeferCallbackAnswer(data)) {
      query.__answered = true;
      safeTelegramCall("callback.fastAck", () => bot.answerCallbackQuery(query.id)).catch(() => {});
    }

    const user = gateUser;
    const chatId = query.message?.chat?.id || query.from?.id;
    const messageId = query.message?.message_id;
    const socialCategoryLabels = getArray(getUserLang(user), "socialAccounts_categories").reduce((acc, item) => {
      if (item && item.key) {
        acc[item.key] = item.label;
      }
      return acc;
    }, {});
    const socialBoostKeyMap = {
      instagram: "instagram",
      "إنستجرام": "instagram",
      tiktok: "tiktok",
      "تيك توك": "tiktok",
      youtube: "youtube",
      "يوتيوب": "youtube",
      telegram: "telegram",
      "تيليجرام": "telegram",
      facebook: "facebook",
      "فيسبوك": "facebook",
      kwai: "kwai",
      "كواي": "kwai",
      threads: "threads",
      "ثريدز": "threads",
      whatsapp: "whatsapp",
      "واتساب": "whatsapp",
      likee: "likee",
      "لايكي": "likee",
      twitter: "twitter",
      "تويتر/x": "twitter",
      "تويتر": "twitter",
      snapchat: "snapchat",
      "سناب شات": "snapchat",
      twitch: "twitch",
      "تويتش": "twitch",
      linkedin: "linkedin",
      "لينكدإن": "linkedin",
    };

    switch (query.data) {
      case "menu:main":
        clearUserState(user.userId);
        await sendMainMenu(bot, chatId, user, { messageId });
        return true;

      case "menu:digital_hub":
        clearUserState(user.userId);
        await sendDigitalHubMenu(bot, chatId, user, { messageId });
        return true;

      case "menu:api_key":
        clearUserState(user.userId);
        await sendApiKeyMenu(bot, chatId, user, { messageId, appStore });
        return true;

      case "digital_hub:webapp_fallback": {
        const lang = getUserLang(user);
        await safeTelegramCall("digital_hub.webapp_fallback", () =>
          bot.answerCallbackQuery(query.id, {
            text: lang === "ar"
              ? "تطبيق الخدمات المصغر يحتاج رابط HTTPS (PUBLIC_BASE_URL) في إعدادات Render."
              : "Services Mini App requires an HTTPS PUBLIC_BASE_URL in Render settings.",
            show_alert: true,
          })
        );
        return true;
      }

      case "menu:open_webapp": {
        const lang = getUserLang(user);
        await safeTelegramCall("menu.openWebApp.fallback", () =>
          bot.answerCallbackQuery(query.id, {
            text: lang === "ar"
              ? "التطبيق المصغر يحتاج رابط HTTPS (PUBLIC_BASE_URL) في إعدادات الاستضافة."
              : "Mini App requires an HTTPS PUBLIC_BASE_URL in server settings.",
            show_alert: true,
          })
        );
        return true;
      }

      case "api_key:docs_fallback": {
        const lang = getUserLang(user);
        await safeTelegramCall("api_key.docs_fallback", () =>
          bot.answerCallbackQuery(query.id, {
            text: lang === "ar"
              ? "مستندات API المصغرة تحتاج رابط HTTPS (PUBLIC_BASE_URL أو API_DOCS_URL) في إعدادات Render."
              : "API Docs Mini App requires an HTTPS PUBLIC_BASE_URL or API_DOCS_URL on Render.",
            show_alert: true,
          })
        );
        return true;
      }

      case "api_key:generate": {
        appStore.ensureUserApiKey(user.userId, false);
        const refreshed = appStore.findUserById(user.userId) || user;
        await safeTelegramCall("api_key.generate", () =>
          bot.answerCallbackQuery(query.id, {
            text: getUserLang(refreshed) === "ar" ? "✅ تم إنشاء مفتاح API بنجاح" : "✅ API KEY generated",
            show_alert: false,
          })
        );
        await sendApiKeyMenu(bot, chatId, refreshed, { messageId, appStore });
        return true;
      }

      case "api_key:regen_confirm": {
        clearUserState(user.userId);
        await sendApiKeyRegenConfirm(bot, chatId, user, { messageId });
        return true;
      }

      case "api_key:regenerate": {
        appStore.ensureUserApiKey(user.userId, true);
        const refreshed = appStore.findUserById(user.userId) || user;
        await safeTelegramCall("api_key.regenerate", () =>
          bot.answerCallbackQuery(query.id, {
            text: getUserLang(refreshed) === "ar" ? "🔄 تم تغيير مفتاح API وإلغاء القديم" : "🔄 API KEY regenerated",
            show_alert: true,
          })
        );
        await sendApiKeyMenu(bot, chatId, refreshed, { messageId, appStore });
        return true;
      }

      case "api_key:toggle_pause": {
        const fresh = appStore.findUserById(user.userId) || user;
        const nextPaused = !Boolean(fresh.apiPaused);
        if (typeof appStore.setUserApiPaused === "function") {
          appStore.setUserApiPaused(user.userId, nextPaused);
        }
        const refreshed = appStore.findUserById(user.userId) || fresh;
        const lang = getUserLang(refreshed);
        await safeTelegramCall("api_key.toggle_pause", () =>
          bot.answerCallbackQuery(query.id, {
            text: nextPaused
              ? (lang === "en" ? "⏸ API key paused" : "⏸ تم إيقاف مفتاح API مؤقتاً")
              : (lang === "en" ? "▶️ API key resumed" : "▶️ تم استئناف عمل مفتاح API"),
            show_alert: false,
          })
        );
        await sendApiKeyMenu(bot, chatId, refreshed, { messageId, appStore });
        return true;
      }

      case "api_key:daily_limit": {
        const fresh = appStore.findUserById(user.userId) || user;
        const stats = getUserApiStats(fresh, appStore);
        const lang = getUserLang(fresh);
        setUserState(user.userId, "API_AWAIT_DAILY_LIMIT");
        const curLimitUsd = stats.dailyLimitRub > 0
          ? `$${(stats.dailyLimitRub / RUB_PER_USD).toFixed(2)} USD`
          : (lang === "en" ? "Unlimited" : "غير محدود");
        const todayUsd = (stats.todaySpent / RUB_PER_USD).toFixed(2);
        await safeTelegramCall("api_key.daily_limit", () =>
          bot.sendMessage(
            chatId,
            lang === "en"
              ? `📊 <b>Set Daily API Spending Limit</b>\n\nCurrent limit: <code>${curLimitUsd}</code>\nToday spent: <code>$${todayUsd} USD</code>\n\nSend the maximum daily amount in USD (send <code>0</code> for unlimited, or <code>cancel</code> to go back):`
              : `📊 <b>ضبط الحد اليومي لمفتاح API</b>\n\nالحد الحالي: <code>${curLimitUsd}</code>\nالمنصرف اليوم: <code>$${todayUsd} USD</code>\n\nأرسل أقصى مبلغ مسموح بصرفه يومياً بالدولار USD (أرسل <code>0</code> لجعله غير محدود، أو <code>إلغاء</code> للعودة):`,
            {
              parse_mode: "HTML",
              reply_markup: {
                inline_keyboard: [[{ text: lang === "en" ? "🔙 Back to API" : "🔙 رجوع إلى API", callback_data: "menu:api_key" }]],
              },
            }
          )
        );
        return true;
      }

      case "api_key:ip_lock": {
        const fresh = appStore.findUserById(user.userId) || user;
        const stats = getUserApiStats(fresh, appStore);
        const lang = getUserLang(fresh);
        setUserState(user.userId, "API_AWAIT_IP_ALLOWLIST");
        const curIps = stats.allowedIps.length > 0
          ? stats.allowedIps.map((ip) => escapeHtml(ip)).join(", ")
          : (lang === "en" ? "All IPs allowed" : "الكل مسموح (غير مقيّد)");
        await safeTelegramCall("api_key.ip_lock", () =>
          bot.sendMessage(
            chatId,
            lang === "en"
              ? `🛡 <b>IP Restriction for API Key</b>\n\nCurrent allowlist: <code>${curIps}</code>\n\nSend one or more IPv4/IPv6/CIDR addresses separated by spaces or commas.\nExamples: <code>1.2.3.4</code> or <code>1.2.3.4, 5.6.7.0/24</code>\nSend <code>all</code> to remove restrictions:`
              : `🛡 <b>تقييد IP لمفتاح API</b>\n\nالعناوين الحالية: <code>${curIps}</code>\n\nأرسل عنوان IP أو أكثر (أو CIDR) مفصولة بمسافة أو فاصلة.\nمثال: <code>1.2.3.4</code> أو <code>1.2.3.4, 5.6.7.0/24</code>\nأرسل <code>الكل</code> لإلغاء القيد:`,
            {
              parse_mode: "HTML",
              reply_markup: {
                inline_keyboard: [
                  [{ text: lang === "en" ? "🔓 Allow All IPs" : "🔓 إزالة القيد (السماح للكل)", callback_data: "api_key:ip_clear" }],
                  [{ text: lang === "en" ? "🔙 Back to API" : "🔙 رجوع إلى API", callback_data: "menu:api_key" }],
                ],
              },
            }
          )
        );
        return true;
      }

      case "api_key:ip_clear": {
        clearUserState(user.userId);
        if (typeof appStore.setUserApiAllowedIps === "function") {
          appStore.setUserApiAllowedIps(user.userId, []);
        }
        const refreshed = appStore.findUserById(user.userId) || user;
        const lang = getUserLang(refreshed);
        await safeTelegramCall("api_key.ip_clear", () =>
          bot.answerCallbackQuery(query.id, {
            text: lang === "en" ? "🔓 IP restriction cleared" : "🔓 تم إزالة تقييد IP",
            show_alert: false,
          })
        );
        await sendApiKeyMenu(bot, chatId, refreshed, { messageId, appStore });
        return true;
      }

      case "menu:policy":
        clearUserState(user.userId);
        await sendPolicyMenu(bot, chatId, user, { messageId });
        return true;

      case "menu:support": {
        clearUserState(user.userId);
        const lang = getUserLang(user);
        await bot.sendMessage(
          chatId,
          lang === "ar"
            ? `🛡 <b>الدعم والمساعدة</b>\n\nللتواصل المباشر مع الإدارة والدعم الفني:\n@${SUPPORT_USERNAME}`
            : `🛡 <b>Support & Help</b>\n\nContact our support team directly:\n@${SUPPORT_USERNAME}`,
          {
            parse_mode: "HTML",
            reply_markup: {
              inline_keyboard: [
                [{ text: lang === "ar" ? "💬 مراسلة الدعم" : "💬 Message Support", url: SUPPORT_URL }],
                [{ text: t(lang, "common_back"), callback_data: "menu:main" }],
              ],
            },
          }
        ).catch(() => {});
        return true;
      }

      case "menu:more":
        clearUserState(user.userId);
        await sendMoreMenu(bot, chatId, user, { messageId });
        return true;

      case "menu:account":
        await sendAccountMenu(bot, chatId, user, { messageId });
        return true;

      case "account:vip_info":
        await sendVipInfo(bot, chatId, user, { messageId });
        return true;

      case "account:profile":
        await sendAccountProfile(bot, chatId, user, { messageId });
        return true;

      case "account:history":
        await sendTransactionHistory(bot, chatId, user, appStore.getRecentTransactionsForUser(user.userId, 5), { messageId });
        return true;

      case "account:notifications":
        await sendNotificationSettings(bot, chatId, user, { messageId });
        return true;

      case "account:notify:on":
        appStore.updateUser(user.userId, { notifyPromotions: true });
        await sendNotificationSettings(bot, chatId, appStore.findUserById(user.userId) || user, { messageId });
        return true;

      case "account:notify:off":
        appStore.updateUser(user.userId, { notifyPromotions: false });
        await sendNotificationSettings(bot, chatId, appStore.findUserById(user.userId) || user, { messageId });
        return true;

      case "account:gift_redeem":
        setUserState(user.userId, "ACCOUNT_AWAIT_GIFT_CODE");
        await sendGiftCodePrompt(bot, chatId, user, { messageId });
        return true;

      case "menu:referral":
        await sendReferralMenu(bot, chatId, user, appContext.botUsername, { messageId });
        return true;

      case "referral:link":
        await sendReferralMenu(bot, chatId, user, appContext.botUsername, { messageId });
        return true;

      case "referral:team_stats": {
        const referrals = (appStore.getUsers() || []).filter((entry) => Number(entry.invitedBy) === Number(user.userId));
        const activeUsers = referrals.filter((entry) => Number(entry.transactionsCount || 0) > 0).length;
        const txs = appStore.transactions || [];
        const totalEarnings = txs
          .filter((tx) => Number(tx.userId) === Number(user.userId) && (tx.type === "referral_reward" || tx.type === "referral_commission"))
          .reduce((sum, tx) => sum + Number(tx.amount || 0), 0);

        await sendReferralStats(bot, chatId, user, {
          totalInvites: referrals.length,
          activeUsers,
          totalEarnings: Number(totalEarnings.toFixed(2)),
        }, { messageId });
        return true;
      }

      case "referral:earnings": {
        const txs = appStore.transactions || [];
        const totalEarnings = txs
          .filter((tx) => Number(tx.userId) === Number(user.userId) && (tx.type === "referral_reward" || tx.type === "referral_commission"))
          .reduce((sum, tx) => sum + Number(tx.amount || 0), 0);
        await sendReferralStats(bot, chatId, user, {
          totalInvites: (appStore.getUsers() || []).filter((entry) => Number(entry.invitedBy) === Number(user.userId)).length,
          activeUsers: (appStore.getUsers() || []).filter((entry) => Number(entry.invitedBy) === Number(user.userId) && Number(entry.transactionsCount || 0) > 0).length,
          totalEarnings: Number(totalEarnings.toFixed(2)),
        }, { messageId });
        return true;
      }

      case "menu:settings": {
        const cur = user?.displayCurrency || "USD";
        await sendSettingsMenu(bot, chatId, { messageId, lang: getUserLang(user), currentCurrency: cur });
        return true;
      }

      case "menu:currency": {
        const cur = user?.displayCurrency || "USD";
        await sendCurrencyMenu(bot, chatId, { messageId, lang: getUserLang(user), currentCurrency: cur });
        return true;
      }

      case "menu:channels":
        await sendChannelsMenu(bot, chatId, { messageId, lang: getUserLang(user) });
        return true;

      case "menu:public_stats":
        await sendPublicStats(bot, chatId, appStore.getPublicStats(), { messageId, lang: getUserLang(user) });
        return true;

      case "menu:change_language":
        await sendLanguageMenu(bot, chatId, messageId);
        return true;

      case "currency:set:USD":
      case "currency:set:SAR":
      case "currency:set:YER":
      case "currency:set:EGP":
      case "currency:set:RUB": {
        const updated = appStore.setUserDisplayCurrency(user.userId, "USD") || { ...user, displayCurrency: "USD" };
        const lang = getUserLang(updated);
        await safeTelegramCall("currency.set.alert", () =>
          bot.answerCallbackQuery(query.id, {
            text: lang === "ar"
              ? "✅ عملة البوت الموحدة هي الدولار الأمريكي (🇺🇸 $ USD)"
              : "✅ Bot currency is locked to US Dollar (🇺🇸 $ USD)",
            show_alert: false,
          })
        );
        await sendCurrencyMenu(bot, chatId, { messageId, lang, currentCurrency: "USD" });
        return true;
      }

      case "action:transfer_balance":
        clearUserState(user.userId);
        await sendTransferHome(bot, chatId, user, { messageId });
        return true;

      case "transfer:start":
        setUserState(user.userId, "AWAITING_TRANSFER_PAYLOAD");
        await sendTransferPrompt(bot, chatId, user, { messageId });
        return true;

      case "transfer:history": {
        const transfers = (appStore.transactions || [])
          .filter((tx) => (tx.type === "transfer_out" || tx.type === "transfer_in")
            && (Number(tx.userId) === Number(user.userId) || Number(tx.targetUserId) === Number(user.userId)))
          .slice(-10)
          .reverse();
        await sendTransferHistory(bot, chatId, user, transfers, { messageId });
        return true;
      }

      case "transfer:cancel":
        clearUserState(user.userId);
        await sendTransferHome(bot, chatId, user, { messageId });
        return true;

      case "transfer:confirm": {
        const transferState = getUserState(user.userId);
        if (!transferState || transferState.name !== "AWAITING_TRANSFER_CONFIRM") {
          await safeTelegramCall("transfer.confirm.missing", () =>
            bot.answerCallbackQuery(query.id, {
              text: getUserLang(user) === "ar" ? "انتهت الجلسة، ابدأ تحويلًا جديدًا." : "Session expired. Start a new transfer.",
              show_alert: true,
            })
          );
          return true;
        }

        const sender = appStore.findUserById(user.userId);
        const receiver = appStore.findUserById(transferState.targetUserId);
        const amountUsd = Number(transferState.amountUsd ?? transferState.amount ?? 0);

        if (!sender || !receiver || !Number.isFinite(amountUsd) || amountUsd < 0.5) {
          clearUserState(user.userId);
          await sendTransferHome(bot, chatId, user, { messageId });
          return true;
        }

        if (getUserUsdBalance(sender) + 0.0001 < amountUsd || !appStore.spendUsdEquivalent(sender.userId, amountUsd, RUB_PER_USD)) {
          await safeTelegramCall("transfer.confirm.insufficient", () =>
            bot.answerCallbackQuery(query.id, {
              text: getUserLang(user) === "ar" ? "⛔ رصيدك غير كافٍ" : "⛔ Insufficient balance",
              show_alert: false,
            })
          );
          return true;
        }

        const amountRub = Number((amountUsd * RUB_PER_USD).toFixed(2));
        appStore.addUsdBalance(receiver.userId, amountUsd);
        appStore.incrementTransactions(sender.userId);
        appStore.incrementTransactions(receiver.userId);
        appStore.addTransaction({
          type: "transfer_out",
          userId: sender.userId,
          targetUserId: receiver.userId,
          amount: amountUsd,
          amountUsd,
          amountRub,
          currency: "USD",
          status: "completed",
        });
        appStore.addTransaction({
          type: "transfer_in",
          userId: receiver.userId,
          targetUserId: sender.userId,
          amount: amountUsd,
          amountUsd,
          amountRub,
          currency: "USD",
          status: "completed",
        });

        clearUserState(user.userId);
        const amountUsdText = `$${amountUsd.toFixed(2)} USD`;

        await safeTelegramCall("transfer.confirm.sender", () =>
          bot.editMessageText(
            getUserLang(user) === "ar"
              ? `✅ تم تحويل ${amountUsdText} بنجاح إلى المستخدم <code>${receiver.userId}</code>.`
              : `✅ ${amountUsdText} transferred successfully to <code>${receiver.userId}</code>.`,
            { chat_id: chatId, message_id: messageId, parse_mode: "HTML" }
          )
        );

        await safeTelegramCall("transfer.confirm.receiver", () =>
          bot.sendMessage(
            receiver.userId,
            getUserLang(receiver) === "ar"
              ? `📥 تم استلام ${amountUsdText} من ${escapeHtml(sender.firstName || sender.username || "User")}.`
              : `📥 You received ${amountUsdText} from ${escapeHtml(sender.firstName || sender.username || "User")}.`,
            { parse_mode: "HTML" }
          )
        );
        try {
          const { publishPaymentEvent } = require("../services/channelService");
          const senderAfter = appStore.findUserById(sender.userId);
          const receiverAfter = appStore.findUserById(receiver.userId);
          await publishPaymentEvent(bot, {
            kind: "balance_transfer",
            txId: `tr_${sender.userId}_${receiver.userId}_${Date.now()}`,
            senderId: sender.userId,
            senderName: sender.firstName || sender.username || "",
            receiverId: receiver.userId,
            receiverName: receiver.firstName || receiver.username || "",
            amountRub,
            amountUsd: Number(amountUsd.toFixed(2)),
            currency: "USD",
            senderBalanceAfter: formatUserBalance(senderAfter),
            receiverBalanceAfter: formatUserBalance(receiverAfter),
            source: getUserLang(user) === "ar" ? "محادثة البوت" : "Bot Chat",
          });
        } catch (_) {}
        return true;
      }

      default:
        if (query.data.startsWith("buynum_") || query.data.startsWith("buy_num_")) {
          const lang = getUserLang(user);
          const parts = query.data.split("_");
          const isNewFormat = query.data.startsWith("buy_num_");
          const providerKey = isNewFormat && parts.length >= 6 ? parts[2] : "server2";
          const serviceCode = isNewFormat ? (parts.length >= 6 ? parts[3] : parts[2]) : parts[1];
          const countryId = isNewFormat ? (parts.length >= 6 ? parts[4] : parts[3]) : parts[2];
          const priceRaw = isNewFormat ? (parts.length >= 6 ? parts[5] : parts[4]) : parts[3];
          const price = Number(priceRaw);
          const countryMeta = require("../constants/grizzly").getGrizzlyCountryMeta(countryId);
          const appName = resolveGrizzlyAppLabel(lang, serviceCode);

          if (!Number.isFinite(price) || price <= 0) {
            await safeTelegramCall("handleCallbackQuery.buyNum.invalidPrice", () =>
              bot.answerCallbackQuery(query.id, {
                text: t(lang, "grizzly_no_numbers"),
                show_alert: true,
              })
            );
            return true;
          }

          if (!(await require("../services/priceGuard").verifyNumberPrice(serviceCode, countryId, providerKey, price))) {
            await safeTelegramCall("handleCallbackQuery.buyNum.stalePrice", () =>
              bot.sendMessage(chatId, t(lang, "grizzly_no_numbers"))
            );
            return true;
          }

          const currentUser = appStore.findUserById(user.userId);
          if (!currentUser || currentUser.balance < price) {
            await safeTelegramCall("handleCallbackQuery.buyNum.insufficient", () =>
              bot.sendMessage(chatId, t(lang, "grizzly_buy_insufficient"))
            );
            return true;
          }

          const response = await requestNumber(serviceCode, countryId, providerKey);
          if (!response || /^(BAD_|ERROR)/i.test(response)) {
            await safeTelegramCall("handleCallbackQuery.buyNum.noNumbers", () =>
              bot.sendMessage(chatId, t(lang, "grizzly_no_numbers"))
            );
            return true;
          }

          if (response.includes("ACCESS_NUMBER")) {
            const [, activationId, number] = String(response).split(":");
            appStore.deductBalance(currentUser.userId, price);
            appStore.addTransaction({
              type: "virtual_number_purchase",
              userId: currentUser.userId,
              amount: price,
              providerKey,
              serviceCode,
              countryId,
              activationId,
              number,
            });

            const verifyUrl = buildVerifyUrl(serviceCode, number);
            const message = buildPurchaseReceipt(lang, {
              number: String(number || ""),
              countryData: countryMeta,
              countryId,
              appName,
              finalPriceRub: price,
              statusLine: lang === "ar" ? "بانتظار وصول الكود ⏳" : "Waiting for the code ⏳",
            });

            const replyMarkup = {
              inline_keyboard: [
                [{ text: t(lang, "virtualNumbers_refresh_messages"), callback_data: `checksms_${providerKey}_${activationId}` }],
                [{ text: t(lang, "virtualNumbers_cancel_order"), callback_data: `cancelnum_${providerKey}_${activationId}_${price}` }],
                [{ text: t(lang, "virtualNumbers_verify_number"), url: verifyUrl }],
              ],
            };

            await safeTelegramCall("handleCallbackQuery.buyNum.success", () =>
              bot.editMessageText(message, {
                chat_id: chatId,
                message_id: messageId,
                parse_mode: "HTML",
                reply_markup: replyMarkup,
              })
            );
            return true;
          } else if (response === "NO_NUMBERS" || response === "NO_BALANCE") {
            await safeTelegramCall("handleCallbackQuery.buyNum.knownFailure", () =>
              bot.sendMessage(chatId, t(lang, "grizzly_no_numbers"))
            );
            return true;
          } else {
            await safeTelegramCall("handleCallbackQuery.buyNum.unknown", () =>
              bot.sendMessage(chatId, t(lang, "grizzly_no_numbers"))
            );
            return true;
          }
        }

        if (query.data.startsWith("checksms_")) {
          const lang = getUserLang(user);
          const parts = query.data.split("_");
          const providerKey = parts.length >= 3 ? parts[1] : "server2";
          const activationId = parts.length >= 3 ? parts[2] : parts[1];
          if (!require("../services/refundGuard").ownsActivation(appStore, activationId, query.from.id)) return true;
          const status = await getSmsStatus(activationId, providerKey);

          if (!status || status.startsWith("STATUS_WAIT_CODE")) {
            await safeTelegramCall("handleCallbackQuery.checkSms.wait", () =>
              bot.answerCallbackQuery(query.id, {
                text: t(lang, "grizzly_status_wait"),
                show_alert: true,
              })
            );
            return true;
          }

          if (status.startsWith("STATUS_OK")) {
            const code = status.split(":")[1] || "";
            const purchaseTx = appStore.getLatestTransactionByActivationId(activationId);
            const serviceCode = purchaseTx?.serviceCode || "wa";
            const countryData = require("../constants/grizzly").getGrizzlyCountryMeta(purchaseTx?.countryId);
            const appName = resolveGrizzlyAppLabel(lang, serviceCode);
            const verifyUrl = buildVerifyUrl(serviceCode, purchaseTx?.number || "");
            publishActivationSuccess(bot, {
              activationId,
              serviceCode,
              platformName: serviceCode === "tg" ? "Telegram" : "WhatsApp",
              serverLabel: serviceCode === "tg" ? "عروض Telegram" : "عروض WhatsApp",
              phoneNumber: purchaseTx?.number || "",
              countryName: countryData?.name_ar || "غير محدد",
              countryFlag: countryData?.flag || "🌍",
              userId: purchaseTx?.userId || user.userId,
              priceLabel: formatRubInCurrency(purchaseTx?.amount || 0, "USD", RUB_PER_USD, { precise: true }),
              code: String(code),
              createdAt: purchaseTx?.createdAt || new Date(),
              finishedAt: new Date(),
              activationType: "تلقائي",
            }, appContext).catch(() => {});
            const text = buildPurchaseReceipt(lang, {
              number: String(purchaseTx?.number || ""),
              countryData,
              countryId: purchaseTx?.countryId,
              appName,
              finalPriceRub: Number(purchaseTx?.amount || 0),
              statusLine: lang === "ar"
                ? `الكود هو <code>${String(code)}</code> ✅`
                : `The code is <code>${String(code)}</code> ✅`,
            });
            await safeTelegramCall("handleCallbackQuery.checkSms.ok", () =>
              bot.editMessageText(text, {
                chat_id: chatId,
                message_id: messageId,
                parse_mode: "HTML",
                reply_markup: {
                  inline_keyboard: [
                    [{ text: t(lang, "virtualNumbers_verify_number"), url: verifyUrl }],
                  ],
                },
              })
            );
            return true;
          }

          await safeTelegramCall("handleCallbackQuery.checkSms.unknown", () =>
            bot.answerCallbackQuery(query.id, {
              text: t(lang, "grizzly_status_wait"),
              show_alert: true,
            })
          );
          return true;
        }

        if (query.data.startsWith("cancelnum_")) {
          const lang = getUserLang(user);
          const parts = query.data.split("_");
          const providerKey = parts.length >= 4 ? parts[1] : "server2";
          const activationId = parts.length >= 4 ? parts[2] : parts[1];
          const guard = require("../services/refundGuard");
          const eligible = guard.peekRefundable(appStore, activationId, user.userId);
          const refund = eligible && guard.providerCancelAccepted(await cancelNumber(activationId, providerKey))
            ? guard.claimRefund(appStore, activationId, user.userId)
            : null;
          if (!refund) {
            await safeTelegramCall("handleCallbackQuery.cancelnum.denied", () => bot.sendMessage(chatId, guard.REFUND_DENIED_AR));
            return true;
          }
          const price = refund.amount;

          {
            appStore.addBalance(user.userId, price);
            appStore.addTransaction({
              type: "virtual_number_refund",
              userId: user.userId,
              amount: price,
              providerKey,
              activationId,
            });
          }

          const text = t(lang, "grizzly_cancel_refund").replace("{price}", String(price || 0));
          await safeTelegramCall("handleCallbackQuery.cancelNum.done", () =>
            bot.editMessageText(text, {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: "Markdown",
            })
          );
          return true;
        }

        if (query.data === "service:balance_topup") {
          clearUserState(user.userId);
          await sendTopupHome(bot, chatId, { messageId, lang: getUserLang(user), user });
          return true;
        }

        if (query.data === "service:virtual_numbers") {
          await sendVirtualNumbersMenu(bot, chatId, user, { messageId });
          return true;
        }

        if (query.data === "service:social_boost") {
          clearUserState(user.userId);
          const lang = getUserLang(user);
          const smmCfg = appStore.getServiceSetting ? appStore.getServiceSetting("social_boost") : { enabled: true };
          if (smmCfg.enabled === false) {
            await safeTelegramCall("service.socialBoost.paused", () =>
              bot.editMessageText(
                lang === "en"
                  ? `⏸️ <b>Social Boost (SMM) is temporarily paused for maintenance</b>\n━━━━━━━━━━━━━━━━━━━\n${smmCfg.maintenanceMessage || "We are updating this section and it will be back shortly."}`
                  : `⏸️ <b>قسم خدمة الرشق (SMM) متوقف مؤقتاً للصيانة</b>\n━━━━━━━━━━━━━━━━━━━\n${smmCfg.maintenanceMessage || "نعمل على تحديث هذا القسم وسيعود للعمل قريباً."}`,
                {
                  chat_id: chatId,
                  message_id: messageId,
                  parse_mode: "HTML",
                  reply_markup: { inline_keyboard: [[{ text: lang === "en" ? "🔙 Back to Services" : "🔙 رجوع إلى الرشق والخدمات", callback_data: "menu:digital_hub" }]] },
                }
              )
            );
            return true;
          }
          await sendSocialBoostMenu(bot, chatId, user, { messageId, appStore });
          return true;
        }

        if (query.data === "social_boost:cancel") {
          clearUserState(user.userId);
          await sendSocialBoostMenu(bot, chatId, user, { messageId, appStore });
          return true;
        }

        if (query.data === "sb:search" || query.data.startsWith("sb:sq:")) {
          const lang = getUserLang(user);
          const serverKey = query.data.startsWith("sb:sq:")
            ? normalizeSmmServerKey(query.data.split(":")[2]) || null
            : null;
          setUserState(user.userId, "SMM_AWAIT_SEARCH", serverKey ? { serverKey } : {});
          const backCb = serverKey ? `sb:v:${serverKey}` : "service:social_boost";
          await safeTelegramCall("sb.searchPrompt", () =>
            bot.sendMessage(
              chatId,
              lang === "en"
                ? "🔍 <b>Search Social Boost Services</b>\n\nSend a search keyword (e.g. <code>Telegram Members</code>, <code>Views</code>, <code>Instagram</code>, or Service ID):\nOr send <code>Cancel</code> to go back:"
                : "🔍 <b>البحث في خدمات الرشق</b>\n\nأرسل كلمة البحث (مثال: <code>تيليجرام أعضاء</code> أو <code>تفاعلات</code> أو <code>انستقرام</code> أو رقم الخدمة):\nأو أرسل <code>Cancel</code> للإلغاء:",
              {
                parse_mode: "HTML",
                reply_markup: {
                  inline_keyboard: [[{ text: lang === "en" ? "🔙 Cancel" : "🔙 إلغاء", callback_data: backCb }]],
                },
              }
            )
          );
          return true;
        }

        if (query.data.startsWith("sb:v:")) {
          clearUserState(user.userId);
          const serverKey = normalizeSmmServerKey(query.data.split(":")[2]) || "s2";
          await sendSocialBoostMenu(bot, chatId, user, { messageId, appStore, serverKey });
          return true;
        }

        if (query.data.startsWith("sb:p:")) {
          clearUserState(user.userId);
          const parts = query.data.split(":");
          const maybeSrv = normalizeSmmServerKey(parts[2]);
          const serverKey = maybeSrv || "s2";
          const platformKey = maybeSrv ? parts[3] : parts[2];
          await sendSocialBoostCategoriesMenu(bot, chatId, user, platformKey, { messageId, appStore, serverKey });
          return true;
        }

        if (query.data.startsWith("sb:c:")) {
          clearUserState(user.userId);
          const parts = query.data.split(":");
          const maybeSrv = normalizeSmmServerKey(parts[2]);
          const serverKey = maybeSrv || "s2";
          const platformKey = maybeSrv ? parts[3] : parts[2];
          const categoryKey = maybeSrv ? parts[4] : parts[3];
          await sendSocialBoostServicesMenu(bot, chatId, user, platformKey, categoryKey, { messageId, appStore, serverKey, page: 1 });
          return true;
        }

        if (query.data.startsWith("sb:sp:")) {
          clearUserState(user.userId);
          const parts = query.data.split(":");
          const maybeSrv = normalizeSmmServerKey(parts[2]);
          const serverKey = maybeSrv || "s2";
          const platformKey = maybeSrv ? parts[3] : parts[2];
          const categoryKey = maybeSrv ? parts[4] : parts[3];
          const pageStr = maybeSrv ? parts[5] : parts[4];
          const page = parseInt(pageStr, 10) || 1;
          await sendSocialBoostServicesMenu(bot, chatId, user, platformKey, categoryKey, { messageId, appStore, serverKey, page });
          return true;
        }

        if (query.data.startsWith("sb:s:")) {
          const parts = query.data.split(":");
          const maybeSrv = normalizeSmmServerKey(parts[2]);
          const serverKey = maybeSrv || null;
          const serviceId = maybeSrv ? parts.slice(3).join(":") : parts.slice(2).join(":");
          await sendSocialBoostServiceDetails(bot, chatId, user, null, null, serviceId, { messageId, appStore, serverKey });
          return true;
        }

        if (query.data.startsWith("sb:st:")) {
          const lang = getUserLang(user);
          const txId = query.data.split(":")[2];
          const tx = appStore.getTransactionById(txId);
          if (!tx || Number(tx.userId) !== Number(user.userId)) {
            await bot.answerCallbackQuery(query.id, { text: lang === "en" ? "Order not found." : "الطلب غير موجود.", show_alert: true });
            return true;
          }
          const st = await checkSmmOrderStatus(tx.providerOrderId, { providerId: tx.providerKey, appStore });
          if (st.ok) {
            await bot.answerCallbackQuery(query.id, {
              text: lang === "en"
                ? `📊 Status: ${sanitizePublicSmmText(st.status, "In progress")}\n📍 Start count: ${st.startCount ?? "-"}\n⏳ Remains: ${st.remains ?? "-"}`
                : `📊 الحالة: ${sanitizePublicSmmText(st.status, "قيد التنفيذ")}\n📍 البداية: ${st.startCount ?? "-"}\n⏳ المتبقي: ${st.remains ?? "-"}`,
              show_alert: true,
            });
          } else {
            await bot.answerCallbackQuery(query.id, {
              text: lang === "en" ? "⚠️ Could not refresh status right now. Try again later." : "⚠️ تعذر تحديث الحالة الآن، يرجى المحاولة لاحقاً.",
              show_alert: true,
            });
          }
          return true;
        }

        if (query.data.startsWith("sb:rf:")) {
          const lang = getUserLang(user);
          const txId = query.data.split(":")[2];
          const tx = appStore.getTransactionById(txId);
          if (!tx || Number(tx.userId) !== Number(user.userId)) {
            await bot.answerCallbackQuery(query.id, { text: lang === "en" ? "Order not found." : "الطلب غير موجود.", show_alert: true });
            return true;
          }
          const rf = await requestSmmOrderRefill(tx.providerOrderId, { providerId: tx.providerKey, appStore });
          await bot.answerCallbackQuery(query.id, {
            text: rf.ok
              ? (lang === "en" ? "✅ Refill request submitted successfully!" : "✅ تم إرسال طلب التعويض (Refill) بنجاح!")
              : (lang === "en" ? "⚠️ Refill is currently unavailable for this order." : "⚠️ التعويض غير متاح حالياً لهذا الطلب."),
            show_alert: true,
          });
          return true;
        }

        if (query.data === "service:pro_accounts") {
          await sendProAccountsHome(bot, chatId, user, { messageId });
          return true;
        }

        // Ready Telegram Numbers Flow (shows Server Selection FIRST)
        if (query.data === "tg_ready:hub") {
          clearUserState(user.userId);
          setReadyOrigin(user.userId, "tg", "menu:digital_hub");
          await sendReadyServersMenu(bot, chatId, user, { messageId, appStore, returnTo: "menu:digital_hub" }, "tg");
          return true;
        }

        if (query.data === "service:telegram_ready" || query.data === "service:social_accounts" || query.data === "tg_ready:servers") {
          clearUserState(user.userId);
          if (query.data !== "tg_ready:servers") {
            setReadyOrigin(user.userId, "tg", "menu:main");
          }
          await sendReadyServersMenu(bot, chatId, user, { messageId, appStore }, "tg");
          return true;
        }

        if (query.data.startsWith("tg_ready:server:")) {
          const rawServer = query.data.split(":")[2] || "all";
          const providerKey = resolvePublicServerKey("tg", appStore, rawServer);
          setSelectedReadyServer(user.userId, "tg", providerKey);
          await sendReadyTelegramMenu(bot, chatId, user, 0, { messageId, appStore, providerKey });
          return true;
        }

        if (query.data.startsWith("tg_ready:page:")) {
          const page = parseInt(query.data.split(":")[2], 10) || 0;
          await sendReadyTelegramMenu(bot, chatId, user, page, { messageId, appStore });
          return true;
        }

        if (query.data.startsWith("tg_ready:refresh:")) {
          const lang = getUserLang(user);
          const page = parseInt(query.data.split(":")[2], 10) || 0;
          await safeTelegramCall("tg_ready.refresh", () =>
            bot.answerCallbackQuery(query.id, {
              text: lang === "en" ? "🔄 Fetching latest prices & stock..." : "🔄 جاري سحب أحدث الأسعار والكميات...",
            })
          );
          await sendReadyTelegramMenu(bot, chatId, user, page, { messageId, appStore, forceRefresh: true });
          return true;
        }

        if (query.data.startsWith("tg_ready:country:")) {
          const [, , countryId, pageStr] = query.data.split(":");
          const page = parseInt(pageStr, 10) || 0;
          await sendCountryDetails(bot, chatId, user, countryId, page, { messageId, appStore });
          return true;
        }

        if (query.data.startsWith("tg_ready:buy:")) {
          const [, , countryId, pageStr] = query.data.split(":");
          const page = parseInt(pageStr, 10) || 0;
          await executeReadyTelegramBuy(bot, chatId, user, countryId, page, appStore, appContext, query.id);
          return true;
        }

        if (query.data === "tg_ready:search") {
          const lang = getUserLang(user);
          setUserState(user.userId, "TG_READY_SEARCH");
          await bot.sendMessage(
            chatId,
            lang === "en"
              ? "🔍 <b>Search Telegram Number by Country:</b>\n\nSend the country name (e.g. <code>Saudi</code>, <code>Yemen</code>, <code>Egypt</code>) or dial code (e.g. <code>966</code>, <code>967</code>, <code>1</code>):"
              : "🔍 <b>بحث عن رقم تيليجرام لدولة معينة:</b>\n\nأرسل الآن اسم الدولة (مثال: <code>السعودية</code> أو <code>اليمن</code> أو <code>مصر</code>) أو كود الدولة (مثال: <code>966</code> أو <code>967</code> أو <code>1</code>):",
            {
              parse_mode: "HTML",
              reply_markup: {
                inline_keyboard: [[{ text: lang === "en" ? "🔙 Cancel & Back" : "🔙 إلغاء والعودة", callback_data: "tg_ready:page:0" }]],
              },
            }
          );
          return true;
        }

        if (query.data.startsWith("tg_ready:check:")) {
          const [, , providerKey, activationId, priceRub] = query.data.split(":");
          await handleCheckSms(bot, chatId, query, providerKey, activationId, priceRub, appStore, "tg", appContext);
          return true;
        }

        if (query.data.startsWith("tg_ready:cancel:")) {
          const [, , providerKey, activationId, priceRub] = query.data.split(":");
          await handleCancelSms(bot, chatId, query, providerKey, activationId, priceRub, appStore, "tg");
          return true;
        }

        if (query.data.startsWith("tg_ready:logout:")) {
          const [, , providerKey, activationId] = query.data.split(":");
          await handleStormTgLogout(bot, chatId, query, providerKey, activationId, appStore);
          return true;
        }

        if (query.data.startsWith("tg_ready:resend:")) {
          const [, , providerKey, activationId] = query.data.split(":");
          await handleTgstorexResendCode(bot, chatId, query, providerKey, activationId, appStore);
          return true;
        }

        if (query.data.startsWith("tg_ready:copy:")) {
          const lang = getUserLang(user);
          const number = query.data.split(":")[2];
          await safeTelegramCall("tg_ready.copy", () =>
            bot.answerCallbackQuery(query.id, {
              text: lang === "en" ? `Number copied: +${number}` : `تم نسخ الرقم: +${number}`,
              show_alert: false,
            })
          );
          return true;
        }

        // Ready WhatsApp Numbers Flow (shows white-label Server Selection FIRST)
        if (query.data === "service:whatsapp_ready" || query.data === "wa_ready:servers") {
          clearUserState(user.userId);
          await sendReadyServersMenu(bot, chatId, user, { messageId, appStore }, "wa");
          return true;
        }

        if (query.data.startsWith("wa_ready:server:")) {
          const rawServer = query.data.split(":")[2] || "all";
          const providerKey = resolvePublicServerKey("wa", appStore, rawServer);
          setSelectedReadyServer(user.userId, "wa", providerKey);
          await sendReadyWhatsAppMenu(bot, chatId, user, 0, { messageId, appStore, providerKey });
          return true;
        }

        if (query.data.startsWith("wa_ready:page:")) {
          const page = parseInt(query.data.split(":")[2], 10) || 0;
          await sendReadyWhatsAppMenu(bot, chatId, user, page, { messageId, appStore });
          return true;
        }

        if (query.data.startsWith("wa_ready:refresh:")) {
          const lang = getUserLang(user);
          const page = parseInt(query.data.split(":")[2], 10) || 0;
          await safeTelegramCall("wa_ready.refresh", () =>
            bot.answerCallbackQuery(query.id, {
              text: lang === "en" ? "🔄 Fetching latest prices & stock..." : "🔄 جاري سحب أحدث الأسعار والكميات...",
            })
          );
          await sendReadyWhatsAppMenu(bot, chatId, user, page, { messageId, appStore, forceRefresh: true });
          return true;
        }

        if (query.data.startsWith("wa_ready:country:")) {
          const [, , countryId, pageStr] = query.data.split(":");
          const page = parseInt(pageStr, 10) || 0;
          await sendReadyCountryDetails(bot, chatId, user, countryId, page, { messageId, appStore }, "wa");
          return true;
        }

        if (query.data.startsWith("wa_ready:buy:")) {
          const [, , countryId, pageStr] = query.data.split(":");
          const page = parseInt(pageStr, 10) || 0;
          await executeReadyBuy(bot, chatId, user, countryId, page, appStore, "wa", appContext, query.id);
          return true;
        }

        if (query.data === "wa_ready:search") {
          const lang = getUserLang(user);
          setUserState(user.userId, "WA_READY_SEARCH");
          await bot.sendMessage(
            chatId,
            lang === "en"
              ? "🔍 <b>Search WhatsApp Number by Country:</b>\n\nSend the country name (e.g. <code>Saudi</code>, <code>Yemen</code>, <code>Egypt</code>) or dial code (e.g. <code>966</code>, <code>967</code>, <code>1</code>):"
              : "🔍 <b>بحث عن رقم واتساب لدولة معينة:</b>\n\nأرسل الآن اسم الدولة (مثال: <code>السعودية</code> أو <code>اليمن</code> أو <code>مصر</code>) أو كود الدولة (مثال: <code>966</code> أو <code>967</code> أو <code>1</code>):",
            {
              parse_mode: "HTML",
              reply_markup: {
                inline_keyboard: [[{ text: lang === "en" ? "🔙 Cancel & Back" : "🔙 إلغاء والعودة", callback_data: "wa_ready:page:0" }]],
              },
            }
          );
          return true;
        }

        if (query.data.startsWith("wa_ready:check:")) {
          const [, , providerKey, activationId, priceRub] = query.data.split(":");
          await handleCheckSms(bot, chatId, query, providerKey, activationId, priceRub, appStore, "wa", appContext);
          return true;
        }

        if (query.data.startsWith("wa_ready:cancel:")) {
          const [, , providerKey, activationId, priceRub] = query.data.split(":");
          await handleCancelSms(bot, chatId, query, providerKey, activationId, priceRub, appStore, "wa");
          return true;
        }

        if (query.data.startsWith("wa_ready:copy:")) {
          const lang = getUserLang(user);
          const number = query.data.split(":")[2];
          await safeTelegramCall("wa_ready.copy", () =>
            bot.answerCallbackQuery(query.id, {
              text: lang === "en" ? `Number copied: +${number}` : `تم نسخ الرقم: +${number}`,
              show_alert: false,
            })
          );
          return true;
        }

        if (query.data === "service:cloud_services") {
          await sendCloudServicesHome(bot, chatId, user, { messageId });
          return true;
        }

        if (query.data === "service:temporary_emails") {
          await sendTemporaryEmailsMenu(bot, chatId, user, { messageId });
          return true;
        }

        if (query.data === "service:virtual_visa") {
          await sendVirtualVisaMenu(bot, chatId, user, { messageId });
          return true;
        }

        if (query.data === "service:app_topup") {
          clearUserState(user.userId);
          await sendGameTopupGamesMenu(bot, chatId, user, "social_live", { messageId });
          return true;
        }

        if (query.data === "service:game_topup") {
          clearUserState(user.userId);
          await sendGameTopupCategoriesMenu(bot, chatId, user, { messageId });
          return true;
        }

        if (query.data === "service:other_services") {
          await sendOtherServicesMenu(bot, chatId, user, { messageId });
          return true;
        }

        if (query.data.startsWith("service_menu:social_boost:platform:")) {
          clearUserState(user.userId);
          const platformKey = query.data.split(":")[3];
          await sendSocialBoostCategoriesMenu(bot, chatId, user, platformKey, { messageId, appStore });
          return true;
        }

        if (query.data.startsWith("service_menu:social_boost:services_page:")) {
          clearUserState(user.userId);
          const [, , , platformKey, categoryKey, pageStr] = query.data.split(":");
          const page = parseInt(pageStr, 10) || 1;
          await sendSocialBoostServicesMenu(bot, chatId, user, platformKey, categoryKey, { messageId, appStore, page });
          return true;
        }

        if (query.data.startsWith("service_menu:social_boost:category:")) {
          clearUserState(user.userId);
          const [, , , platformKey, categoryKey] = query.data.split(":");
          await sendSocialBoostServicesMenu(bot, chatId, user, platformKey, categoryKey, { messageId, appStore });
          return true;
        }

        if (query.data.startsWith("service_menu:social_boost:service:")) {
          const [, , , platformKey, categoryKey, serviceId] = query.data.split(":");
          await sendSocialBoostServiceDetails(bot, chatId, user, platformKey, categoryKey, serviceId, { messageId, appStore });
          return true;
        }

        if (query.data.startsWith("service_menu:social_boost:app:")) {
          const appName = decodeURIComponent(query.data.split(":").slice(3).join(":"));
          const normalized = appName.toLowerCase();
          const appKey = socialBoostKeyMap[normalized] || socialBoostKeyMap[normalized.replace(/[^a-z0-9]/g, "")];
          if (!appKey) {
            await sendSocialBoostMenu(bot, chatId, user, { messageId, appStore });
            return true;
          }

          await sendSocialBoostCategoriesMenu(bot, chatId, user, appKey, { messageId, appStore });
          return true;
        }

        if (query.data.startsWith("social_boost_service:")) {
          await sendSocialBoostMenu(bot, chatId, user, { messageId, appStore });
          return true;
        }
        if (query.data.startsWith("service_menu:social_accounts:category:")) {
          const categoryKey = query.data.split(":")[3];
          await sendSocialAccountsPlatformsMenu(bot, chatId, user, categoryKey, { messageId });
          return true;
        }

        if (query.data.startsWith("service_menu:social_accounts:platform:")) {
          const [, , , categoryKey, ...platformParts] = query.data.split(":");
          const platformName = decodeURIComponent(platformParts.join(":"));
          const categoryTitle = socialCategoryLabels[categoryKey] || categoryKey;
          await sendServiceSelectionPlaceholder(bot, chatId, user, `${categoryTitle} | ${platformName}`, {
            messageId,
            backCallback: `service_menu:social_accounts:category:${categoryKey}`,
          });
          return true;
        }

        if (query.data.startsWith("service_menu:cloud_services:item:")) {
          const itemName = getArray(getUserLang(user), "cloudServices_items")[Number(query.data.split(":")[3])];
          if (!itemName) {
            await sendCloudServicesMenu(bot, chatId, user, { messageId });
            return true;
          }
          await sendServiceSelectionPlaceholder(bot, chatId, user, `Cloud Services | ${itemName}`, {
            messageId,
            backCallback: "service:cloud_services",
          });
          return true;
        }

        if (query.data.startsWith("service_menu:temporary_emails:item:")) {
          const itemIndex = Number(query.data.split(":")[3]);
          const itemName = getArray(getUserLang(user), "temporaryEmails_items")[itemIndex];
          if (!itemName) {
            await sendTemporaryEmailsMenu(bot, chatId, user, { messageId });
            return true;
          }

          if (itemIndex === 0) {
            const session = buildMockTempEmailSession();
            setUserState(user.userId, "TEMP_EMAIL_SESSION", { ...session });
            await sendTempEmailSession(bot, chatId, user, session, { messageId });
            return true;
          }

          await sendServiceSelectionPlaceholder(bot, chatId, user, `Temporary Emails | ${itemName}`, {
            messageId,
            backCallback: "service:temporary_emails",
          });
          return true;
        }

        if (query.data === "service_menu:temporary_emails:refresh") {
          const tempState = getUserState(user.userId);
          if (!tempState || tempState.name !== "TEMP_EMAIL_SESSION") {
            const session = buildMockTempEmailSession();
            setUserState(user.userId, "TEMP_EMAIL_SESSION", { ...session });
            await sendTempEmailSession(bot, chatId, user, session, { messageId });
            return true;
          }

          const messages = getMockTempEmailMessages(tempState);
          setUserState(user.userId, "TEMP_EMAIL_SESSION", { ...tempState });

          if (!messages.length) {
            await safeTelegramCall("handleCallbackQuery.tempEmailEmpty", () =>
              bot.answerCallbackQuery(query.id, {
                text: t(getUserLang(user), "temporaryEmails_noNew"),
                show_alert: true,
              })
            );
            return true;
          }

          await safeTelegramCall("handleCallbackQuery.tempEmailRefresh", () =>
              bot.editMessageText(buildTempEmailText(user, tempState, messages), {
                chat_id: chatId,
                message_id: messageId,
                parse_mode: "HTML",
                reply_markup: getTempEmailActionsKeyboard(getUserLang(user)),
              })
            );
          return true;
        }

        if (query.data === "service_menu:temporary_emails:switch") {
          const session = buildMockTempEmailSession();
          setUserState(user.userId, "TEMP_EMAIL_SESSION", { ...session });
          await sendTempEmailSession(bot, chatId, user, session, { messageId });
          return true;
        }

        if (query.data.startsWith("service_menu:virtual_visa:item:")) {
          const itemName = getArray(getUserLang(user), "virtualVisa_items")[Number(query.data.split(":")[3])];
          if (!itemName) {
            await sendVirtualVisaMenu(bot, chatId, user, { messageId });
            return true;
          }
          await sendServiceSelectionPlaceholder(bot, chatId, user, `Virtual Visa | ${itemName}`, {
            messageId,
            backCallback: "service:virtual_visa",
          });
          return true;
        }

        if (query.data.startsWith("gt:cat:")) {
          const parts = query.data.split(":");
          const categoryKey = String(parts[2] || "");
          await sendGameTopupGamesMenu(bot, chatId, user, categoryKey, { messageId });
          return true;
        }

        if (query.data.startsWith("gt:g:")) {
          const parts = query.data.split(":");
          const gameKey = String(parts[2] || "");
          const categoryKey = String(parts[3] || "");
          await sendGameTopupPackagesMenu(bot, chatId, user, gameKey, categoryKey, { messageId });
          return true;
        }

        if (query.data.startsWith("gt:p:")) {
          const parts = query.data.split(":");
          const gameKey = String(parts[2] || "");
          const packageIndex = Number(parts[3] || 0);
          const categoryKey = String(parts[4] || "");
          await startGameTopupIdInput(bot, chatId, user, {
            gameKey,
            packageIndex,
            categoryKey,
            isCustom: false,
          }, { messageId });
          return true;
        }

        if (query.data.startsWith("gt:c:")) {
          const parts = query.data.split(":");
          const gameKey = String(parts[2] || "");
          const categoryKey = String(parts[3] || "");
          await startGameTopupIdInput(bot, chatId, user, {
            gameKey,
            categoryKey,
            isCustom: true,
          }, { messageId });
          return true;
        }

        if (query.data === "service_menu:other_services:custom_request") {
          setUserState(user.userId, "AWAITING_CUSTOM_SERVICE");
          await sendCustomServicePrompt(bot, chatId, user);
          return true;
        }

        if (query.data.startsWith("service_menu:other_services:item:")) {
          const itemName = getArray(getUserLang(user), "otherServices_items")[Number(query.data.split(":")[3])];
          if (!itemName) {
            await sendOtherServicesMenu(bot, chatId, user, { messageId });
            return true;
          }
          await sendServiceSelectionPlaceholder(bot, chatId, user, `Other Services | ${itemName}`, {
            messageId,
            backCallback: "service:other_services",
          });
          return true;
        }

        if (query.data.startsWith("topup:country:")) {
          const country = query.data.split(":")[2];
          await sendCountryTopupMenu(bot, chatId, country, { messageId, lang: getUserLang(user), user });
          return true;
        }

        if (query.data === "topup:auto:stars") {
          setUserState(user.userId, "AWAITING_TOPUP_STARS_AMOUNT");
          await sendStarsPrompt(bot, chatId, { messageId, lang: getUserLang(user) });
          return true;
        }

        if (query.data === "topup:auto:crypto") {
          clearUserState(user.userId);
          const lang = getUserLang(user);
          const { isBinanceApiConfigured } = require("../services/binanceApiService");
          if (CRYPTO_PAY_TOKEN) {
            await sendCryptoAssetPrompt(bot, chatId, { messageId, lang });
            return true;
          }
          if (CRYPTOMUS_MERCHANT_ID) {
            setUserState(user.userId, "AWAITING_TOPUP_CRYPTOMUS_USD");
            await sendCryptomusUsdPrompt(bot, chatId, { messageId, lang });
            return true;
          }
          if (isBinanceApiConfigured()) {
            const base = String((typeof getRuntimePublicBaseUrl === "function" ? getRuntimePublicBaseUrl() : "") || PUBLIC_BASE_URL || "").trim().replace(/\/+$/, "");
            const webAppUrl = base ? `${base}/webapp/app?lang=${lang}&screen=payment&method=crypto&user_id=${user.userId}` : "";
            const cryptoMsg = lang === "ar"
              ? [
                  "🪙 <b>الشحن عبر العملات الرقمية (تلقائي via Binance API)</b>",
                  "━━━━━━━━━━━━━━━━━━━",
                  "✅ يدعم الإيداع المباشر عبر شبكات:",
                  "• <b>USDT</b> (TRC20 / BEP20)",
                  "• <b>TON / TRX / BTC / ETH</b>",
                  "",
                  "📱 افتح التطبيق المصغر بالأسفل لعرض عنوان محفظتك المباشر والتحقق التلقائي الفوري برقم العملية (TxID / Hash).",
                ].join("\n")
              : [
                  "🪙 <b>Pay with Crypto (Auto via Binance API)</b>",
                  "━━━━━━━━━━━━━━━━━━━",
                  "✅ Supports direct deposits on:",
                  "• <b>USDT</b> (TRC20 / BEP20)",
                  "• <b>TON / TRX / BTC / ETH</b>",
                  "",
                  "📱 Open the Mini App below to get your deposit address and verify instantly with your TxID / Hash.",
                ].join("\n");
            const kb = { inline_keyboard: [] };
            if (webAppUrl && /^https:\/\//i.test(webAppUrl)) {
              kb.inline_keyboard.push([{
                text: lang === "ar" ? "🌐 فتح واجهة العملات الرقمية (تلقائي)" : "🌐 Open Crypto Deposit Mini App",
                web_app: { url: webAppUrl },
                style: "primary",
              }]);
            }
            kb.inline_keyboard.push([{ text: t(lang, "common_back"), callback_data: "service:balance_topup" }]);
            await safeTelegramCall("topup.crypto.binanceDirect", () =>
              bot.editMessageText(cryptoMsg, {
                chat_id: chatId,
                message_id: messageId,
                parse_mode: "HTML",
                reply_markup: kb,
              })
            );
            return true;
          }
          await sendCryptoAssetPrompt(bot, chatId, { messageId, lang });
          return true;
        }

        if (query.data === "topup:auto:cryptomus") {
          setUserState(user.userId, "AWAITING_TOPUP_CRYPTOMUS_USD");
          await sendCryptomusUsdPrompt(bot, chatId, { messageId, lang: getUserLang(user) });
          return true;
        }

        if (query.data === "topup:auto:jeeb") {
          clearUserState(user.userId);
          await sendJeebTopupMenu(bot, chatId, {
            messageId,
            lang: getUserLang(user),
            userId: user.userId,
            appStore,
          });
          return true;
        }

        if (query.data === "topup:auto:kuraimi_pos") {
          clearUserState(user.userId);
          await sendKuraimiPosMenu(bot, chatId, {
            messageId,
            lang: getUserLang(user),
            userId: user.userId,
            appStore,
          });
          return true;
        }

        if (query.data === "topup:auto:kuraimi_bank") {
          clearUserState(user.userId);
          await sendKuraimiBankMenu(bot, chatId, {
            messageId,
            lang: getUserLang(user),
            userId: user.userId,
            appStore,
          });
          return true;
        }

        if (query.data === "topup:kuraimi_pos:submit" || query.data === "topup:kuraimi_bank:submit") {
          const lang = getUserLang(user);
          const isBank = query.data === "topup:kuraimi_bank:submit";
          const targetMethod = isBank ? "kuraimi_bank" : "kuraimi_pos";
          const cfg = getGatewayMethodConfig(targetMethod, appStore);
          const posNumber = String(cfg?.account_id || "").trim();
          if (!posNumber || cfg?.enabled === false) {
            await safeTelegramCall("topup.kuraimi.unconfigured", () =>
              bot.answerCallbackQuery(query.id, {
                text: lang === "ar"
                  ? (isBank ? "حساب بنك الكريمي غير متاح حالياً." : "نقطة مشتريات كريمي غير متاحة حالياً.")
                  : (isBank ? "Kuraimi Bank is not available right now." : "Kuraimi POS is not available right now."),
                show_alert: true,
              })
            );
            return true;
          }
          setUserState(user.userId, isBank ? "AWAITING_KURAIMI_BANK_PAYMENT" : "AWAITING_KURAIMI_POS_PAYMENT");
          await safeTelegramCall("topup.kuraimi.prompt", () =>
            bot.sendMessage(
              chatId,
              lang === "ar"
                ? isBank
                  ? [
                      "🏦 <b>تأكيد السداد عبر حساب بنك الكريمي (شمالي)</b>",
                      "━━━━━━━━━━━━━━━━━━━",
                      "أرسل الآن <b>المبلغ بالريال الشمالي + اسم المودِع</b> (كما يظهر في الكريمي) في رسالة واحدة:",
                      "• مثال: <code>33000 ياسين محمد احمد اليمني</code>",
                      "",
                      "💡 أرسل <code>Cancel</code> للإلغاء.",
                    ].join("\n")
                  : [
                      "🏪 <b>تأكيد السداد عبر نقطة مشتريات كريمي</b>",
                      "━━━━━━━━━━━━━━━━━━━",
                      "أرسل الآن <b>المبلغ بالريال اليمني + رقم المرجع</b> (الموجود في رسالة/إيصال التحويل) في رسالة واحدة:",
                      "• مثال: <code>1000 69934250</code>",
                      "",
                      "💡 أرسل <code>Cancel</code> للإلغاء.",
                    ].join("\n")
                : isBank
                  ? [
                      "🏦 <b>Confirm Kuraimi Bank Payment (North YER)</b>",
                      "━━━━━━━━━━━━━━━━━━━",
                      "Send the <b>Amount (North YER) + Depositor Name</b> in one message:",
                      "• Example: <code>33000 Yassin Mohammed Ahmed</code>",
                      "",
                      "💡 Send <code>Cancel</code> to cancel.",
                    ].join("\n")
                  : [
                      "🏪 <b>Confirm Kuraimi POS Payment</b>",
                      "━━━━━━━━━━━━━━━━━━━",
                      "Send the <b>Amount (YER) + Reference Number</b> (from your transfer SMS/receipt) in one message:",
                      "• Example: <code>1000 69934250</code>",
                      "",
                      "💡 Send <code>Cancel</code> to cancel.",
                    ].join("\n"),
              {
                parse_mode: "HTML",
                reply_markup: {
                  inline_keyboard: [[{ text: lang === "ar" ? "↩️ رجوع" : "↩️ Back", callback_data: `topup:auto:${targetMethod}` }]],
                },
              }
            )
          );
          return true;
        }

        if (query.data === "topup:jeeb:submit") {
          const lang = getUserLang(user);
          const cfg = getGatewayMethodConfig("jeeb", appStore);
          const acc = String(cfg?.account_id || "").trim();
          if (!acc || acc === "123456789" || acc === "777000111" || acc === "000000000") {
            await safeTelegramCall("topup.jeeb.unconfigured", () =>
              bot.answerCallbackQuery(query.id, {
                text: lang === "ar" ? "محفظة جيب غير مفعّلة حالياً من الإدارة." : "Jaib wallet is not configured yet.",
                show_alert: true,
              })
            );
            return true;
          }
          setUserState(user.userId, "AWAITING_JEEB_PAYMENT");
          await safeTelegramCall("topup.jeeb.prompt", () =>
            bot.sendMessage(
              chatId,
              lang === "ar"
                ? [
                    "📲 <b>تأكيد الدفع عبر محفظة جيب</b>",
                    "━━━━━━━━━━━━━━━━━━━",
                    "أرسل الآن <b>رقم جوالك المرسل (أو الرقم البديل) + المبلغ بالريال اليمني</b> في رسالة واحدة:",
                    "• مثال رقم جوال: <code>771234567 300</code>",
                    "• مثال رقم بديل: <code>123456 300</code>",
                    "",
                    "💡 اكتب <code>Cancel</code> للإلغاء.",
                  ].join("\n")
                : [
                    "📲 <b>Confirm Jaib Wallet Payment</b>",
                    "━━━━━━━━━━━━━━━━━━━",
                    "Send your <b>Sender Phone (or Alternative Number) + Amount (YER)</b> in one message:",
                    "• Example: <code>771234567 300</code>",
                    "",
                    "💡 Send <code>Cancel</code> to cancel.",
                  ].join("\n"),
              {
                parse_mode: "HTML",
                reply_markup: {
                  inline_keyboard: [[{ text: lang === "ar" ? "↩️ رجوع لمحفظة جيب" : "↩️ Back to Jaib", callback_data: "topup:auto:jeeb" }]],
                },
              }
            )
          );
          return true;
        }

        if (query.data === "topup:jeeb:cancel_pending") {
          const lang = getUserLang(user);
          const cancelled = typeof appStore.cancelPendingGatewayRequestsForUser === "function"
            ? appStore.cancelPendingGatewayRequestsForUser(user.userId, "jeeb")
            : 0;
          await safeTelegramCall("topup.jeeb.cancelPending", () =>
            bot.answerCallbackQuery(query.id, {
              text: lang === "ar"
                ? (cancelled > 0 ? "🗑 تم إلغاء الطلب المعلق بنجاح." : "لا يوجد طلب معلق لإلغائه.")
                : (cancelled > 0 ? "🗑 Pending request cancelled." : "No pending request found."),
              show_alert: true,
            })
          );
          await sendJeebTopupMenu(bot, chatId, {
            messageId,
            lang,
            userId: user.userId,
            appStore,
          });
          return true;
        }

        if (query.data === "support:reply_admin") {
          const lang = getUserLang(user);
          setUserState(user.userId, "USER_AWAITING_ADMIN_REPLY");
          await safeTelegramCall("support.replyAdmin.prompt", () =>
            bot.sendMessage(
              chatId,
              lang === "ar"
                ? "💬 <b>إرسال رد إلى الإدارة</b>\n\nاكتب رسالتك الآن وسيتم إيصالها للمالك مباشرة:\n(أو اكتب <code>Cancel</code> للإلغاء)"
                : "💬 <b>Reply to Administration</b>\n\nWrite your message now and it will be sent directly to support:\n(Or send <code>Cancel</code> to cancel)",
              { parse_mode: "HTML" }
            )
          );
          return true;
        }

        if (query.data === "topup:auto:binance") {
          await sendGatewayWebAppLauncher(bot, chatId, "binance", {
            messageId,
            lang: getUserLang(user),
            userId: user.userId,
            appStore,
          });
          return true;
        }

        if (query.data.startsWith("topup:crypto:asset:")) {
          const lang = getUserLang(user);
          const asset = String(query.data.split(":")[3] || "").toUpperCase();
          if (!asset) {
            await safeTelegramCall("handleCallbackQuery.invalidCryptoAsset", () =>
              bot.answerCallbackQuery(query.id, {
                text: lang === "en" ? "Invalid currency." : "عملة غير صالحة.",
                show_alert: true,
              })
            );
            return true;
          }

          setUserState(user.userId, "AWAITING_TOPUP_CRYPTO_AMOUNT", { asset });
          await sendCryptoAmountPrompt(bot, chatId, asset, { messageId, lang });
          return true;
        }

        if (query.data.startsWith("topup:stars:pay:")) {
          const lang = getUserLang(user);
          const amountUsd = Number(query.data.split(":")[3]);
          if (!Number.isFinite(amountUsd) || amountUsd < 0.5) {
            await safeTelegramCall("handleCallbackQuery.invalidStarsAmount", () =>
              bot.answerCallbackQuery(query.id, {
                text: lang === "en" ? "Invalid top-up amount (minimum $0.50 USD)." : "قيمة الشحن غير صالحة (الحد الأدنى $0.50 USD).",
                show_alert: true,
              })
            );
            return true;
          }

          await createStarsInvoice(bot, chatId, amountUsd, lang, appStore);
          return true;
        }

        if (query.data.startsWith("topup:auto:") || query.data.startsWith("topup:placeholder:")) {
          const lang = getUserLang(user);
          const methodMapAr = {
            "topup:auto:binance": "Binance Pay",
            "topup:auto:vodafone": "Vodafone Cash",
            "topup:auto:jeeb": "محفظة جيب",
            "topup:placeholder:stc_pay": "STC Pay",
            "topup:placeholder:mobily_pay": "Mobily Pay",
            "topup:placeholder:saudi_bank": "تحويل بنكي",
            "topup:placeholder:saudi_local": "تحويل محلي",
            "topup:placeholder:sabafon": "سبأفون",
            "topup:placeholder:you": "YOU",
            "topup:placeholder:kurimi": "كريمي",
            "topup:placeholder:yemen_local": "تحويل محلي",
            "topup:placeholder:egypt_vodafone": "Vodafone Cash",
            "topup:placeholder:orange_cash": "Orange Cash",
            "topup:placeholder:etisalat_cash": "Etisalat Cash",
            "topup:placeholder:egypt_bank": "تحويل بنكي",
            "topup:placeholder:payeer": "Payeer",
            "topup:placeholder:perfect_money": "Perfect Money",
            "topup:placeholder:global_crypto": "Crypto",
            "topup:placeholder:webmoney": "WebMoney",
          };
          const methodMapEn = {
            "topup:auto:binance": "Binance Pay",
            "topup:auto:vodafone": "Vodafone Cash",
            "topup:auto:jeeb": "Jaib Wallet",
            "topup:placeholder:stc_pay": "STC Pay",
            "topup:placeholder:mobily_pay": "Mobily Pay",
            "topup:placeholder:saudi_bank": "Bank Transfer",
            "topup:placeholder:saudi_local": "Local Transfer",
            "topup:placeholder:sabafon": "SabaFon",
            "topup:placeholder:you": "YOU",
            "topup:placeholder:kurimi": "Kuraimi Bank",
            "topup:placeholder:yemen_local": "Local Transfer",
            "topup:placeholder:egypt_vodafone": "Vodafone Cash",
            "topup:placeholder:orange_cash": "Orange Cash",
            "topup:placeholder:etisalat_cash": "Etisalat Cash",
            "topup:placeholder:egypt_bank": "Bank Transfer",
            "topup:placeholder:payeer": "Payeer",
            "topup:placeholder:perfect_money": "Perfect Money",
            "topup:placeholder:global_crypto": "Crypto",
            "topup:placeholder:webmoney": "WebMoney",
          };
          const map = lang === "en" ? methodMapEn : methodMapAr;
          await sendPlaceholderTopupMethod(bot, chatId, map[query.data] || (lang === "en" ? "Payment Method" : "طريقة دفع"), { messageId, lang });
          return true;
        }

        if (query.data.startsWith("service:")) {
          const serviceKey = query.data.split(":")[1];
          const services = appStore.getServices();

          if (!SERVICE_KEYS.includes(serviceKey) || !services[serviceKey]) {
            await sendPlaceholderReply(bot, chatId, getUserLang(user) === "ar" ? "قسم غير معروف" : "Unknown section", messageId);
            return true;
          }

          const isEnabled = services[serviceKey].enabled !== false;
          if (!isEnabled) {
            await safeTelegramCall("handleCallbackQuery.serviceDisabled", () =>
              bot.editMessageText(
                `<b>${getUserLang(user) === "ar" ? "الخدمة تحت الصيانة" : "Service under maintenance"}</b>`,
                {
                  chat_id: chatId,
                  message_id: messageId,
                  parse_mode: "HTML",
                  reply_markup: { inline_keyboard: [[{ text: t(getUserLang(user), "common_back"), callback_data: "menu:main" }]] },
                }
              )
            );
            return true;
          }

          await sendPlaceholderReply(bot, chatId, services[serviceKey].name, messageId);
          return true;
        }

        return false;
    }
  } catch (error) {
    logBotError("handleCallbackQuery", error, { userId: query.from?.id, data: query.data });
    return false;
  }
}

module.exports = {
  handleCallbackQuery,
};






