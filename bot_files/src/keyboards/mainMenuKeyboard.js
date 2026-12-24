const { t } = require("../locales");
const { PUBLIC_BASE_URL, TELEGRAM_WEBAPP_URL } = require("../config");

function getVaultXWebAppUrl() {
  const version = String(process.env.WEBAPP_VERSION || "2026-04-28-2");
  const explicit = String(TELEGRAM_WEBAPP_URL || "").trim();
  if (explicit) {
    const hasQuery = explicit.includes("?");
    return `${explicit}${hasQuery ? "&" : "?"}v=${encodeURIComponent(version)}`;
  }
  const base = String(PUBLIC_BASE_URL || "").trim();
  if (!base) return "";
  return `${base.replace(/\/+$/, "")}/webapp/app?lang=ar&v=${encodeURIComponent(version)}`;
}


function getMainMenuKeyboard(lang = "ar") {
  const isAr = lang === "ar";
  const L = {
    whatsapp_ready: isAr ? "🟢 جاهز WhatsApp" : "🟢 Ready WhatsApp",
    telegram_ready: isAr ? "✈️ جاهز Telegram" : "✈️ Ready Telegram",
    recharge: isAr ? "💰 شحن الرصيد" : "💰 Add Funds",
    transfer: isAr ? "🔁 تحويل الرصيد" : "🔁 Transfer Balance",
    account: isAr ? "👤 حسابي" : "👤 My Account",
    social_boost: isAr ? "🚀 خدمة الرشق" : "🚀 Social Boost",
    support: isAr ? "🛡 الدعم والمساعدة" : "🛡 Support & Help",
    api_key: "🔑 API KEY",
    more: isAr ? "🎛 المزيد ..." : "🎛 More ...",
    policy: isAr ? "📋 سياسة الاستخدام" : "📋 Usage Policy",
  };

  return {
    inline_keyboard: [
      [
        { text: L.whatsapp_ready, callback_data: "service:whatsapp_ready" },
        { text: L.telegram_ready, callback_data: "service:telegram_ready" },
      ],
      [
        { text: L.recharge, callback_data: "service:balance_topup", style: "success" },
        { text: L.transfer, callback_data: "action:transfer_balance" },
      ],
      [
        { text: L.account, callback_data: "menu:account" },
        { text: L.social_boost, callback_data: "service:social_boost" },
      ],
      [
        { text: L.support, url: "https://t.me/Engineeer000" },
        { text: L.api_key, callback_data: "menu:api_key" },
      ],
      [
        { text: L.more, callback_data: "menu:more" },
        { text: L.policy, callback_data: "menu:policy" },
      ],
    ],
  };
}

function getPersistentHomeReplyKeyboard(lang = "ar") {
  return {
    keyboard: [[{ text: lang === "ar" ? "الرئيسية 🏠" : "Home 🏠" }]],
    resize_keyboard: true,
    is_persistent: true,
  };
}

function getApiKeyMenuKeyboard(lang = "ar", hasKey = false) {
  const isAr = lang === "ar";
  return {
    inline_keyboard: [
      [
        {
          text: hasKey
            ? (isAr ? "🔄 تجديد المفتاح (API KEY)" : "🔄 Regenerate API KEY")
            : (isAr ? "✨ إنشاء مفتاح (API KEY)" : "✨ Generate API KEY"),
          callback_data: hasKey ? "api_key:regenerate" : "api_key:generate",
        },
      ],
      [{ text: t(lang, "common_back"), callback_data: "menu:main" }],
    ],
  };
}

function getPolicyMenuKeyboard(lang = "ar") {
  return {
    inline_keyboard: [
      [{ text: lang === "ar" ? "🛡 الدعم والمساعدة" : "🛡 Support & Help", url: "https://t.me/Engineeer000" }],
      [{ text: t(lang, "common_back"), callback_data: "menu:main" }],
    ],
  };
}

function getMoreMenuKeyboard(lang = "ar") {
  const isAr = lang === "ar";
  return {
    inline_keyboard: [
      [
        { text: isAr ? "🎁 الإحالة والربح" : "🎁 Referral", callback_data: "menu:referral" },
        { text: isAr ? "⚙️ الإعدادات" : "⚙️ Settings", callback_data: "menu:settings" },
      ],
      [
        { text: isAr ? "🌐 تغيير اللغة" : "🌐 Language", callback_data: "menu:change_language" },
        { text: isAr ? "📢 القنوات الرسمية" : "📢 Channels", callback_data: "menu:channels" },
      ],
      [
        { text: isAr ? "📊 إحصائيات البوت" : "📊 Bot Stats", callback_data: "menu:public_stats" },
      ],
      [{ text: t(lang, "common_back"), callback_data: "menu:main" }],
    ],
  };
}

function getBackToMainMenuKeyboard(lang = "ar") {
  return {
    inline_keyboard: [[{ text: t(lang, "common_back"), callback_data: "menu:main" }]],
  };
}

function getAccountMenuKeyboard(lang = "ar") {
  return {
    inline_keyboard: [
      [
        { text: lang === "ar" ? "🛒 سجل عملياتي وطلباتي" : "🛒 My Orders & History", callback_data: "account:history" },
      ],
      [{ text: lang === "ar" ? "⚙️ إعدادات الإشعارات" : "⚙️ Notification Settings", callback_data: "account:notifications" }],
      [{ text: lang === "ar" ? "🎁 استرداد كود هدية" : "🎁 Redeem Gift Code", callback_data: "account:gift_redeem" }],
      [{ text: t(lang, "common_back"), callback_data: "menu:main" }],
    ],
  };
}

function getReferralMenuKeyboard(lang = "ar") {
  return {
    inline_keyboard: [
      [{ text: lang === "ar" ? "🔗 رابط الإحالة الخاص بي" : "🔗 My Referral Link", callback_data: "referral:link" }],
      [{ text: lang === "ar" ? "📊 إحصائيات فريقي" : "📊 Team Stats", callback_data: "referral:team_stats" }],
      [{ text: lang === "ar" ? "💸 أرباحي من الإحالة" : "💸 Referral Earnings", callback_data: "referral:earnings" }],
      [{ text: t(lang, "common_back"), callback_data: "menu:main" }],
    ],
  };
}

function getTransferMenuKeyboard(lang = "ar") {
  return {
    inline_keyboard: [
      [{ text: lang === "ar" ? "💸 بدء تحويل جديد" : "💸 Start New Transfer", callback_data: "transfer:start" }],
      [{ text: lang === "ar" ? "📜 سجل حوالاتي" : "📜 My Transfer History", callback_data: "transfer:history" }],
      [{ text: t(lang, "common_back"), callback_data: "menu:main" }],
    ],
  };
}

function getTransferConfirmKeyboard(lang = "ar") {
  return {
    inline_keyboard: [
      [{ text: lang === "ar" ? "✅ تأكيد وإرسال الرصيد" : "✅ Confirm & Send Balance", callback_data: "transfer:confirm" }],
      [{ text: lang === "ar" ? "❌ إلغاء العملية" : "❌ Cancel Transfer", callback_data: "transfer:cancel" }],
    ],
  };
}

function getBackToAccountKeyboard(lang = "ar") {
  return {
    inline_keyboard: [[{ text: lang === "ar" ? "🔙 العودة لحسابي" : "🔙 Back to My Account", callback_data: "menu:account" }]],
  };
}

function getBackToReferralKeyboard(lang = "ar") {
  return {
    inline_keyboard: [[{ text: lang === "ar" ? "🔙 العودة لقسم الإحالة" : "🔙 Back to Referral", callback_data: "menu:referral" }]],
  };
}

function getSettingsMenuKeyboard(lang = "ar") {
  return {
    inline_keyboard: [
      [{ text: t(lang, "settings_btn_change_language"), callback_data: "menu:change_language" }],
      [{ text: t(lang, "settings_btn_channels"), callback_data: "menu:channels" }],
      [{ text: t(lang, "settings_btn_stats"), callback_data: "menu:public_stats" }],
      [{ text: t(lang, "common_back"), callback_data: "menu:main" }],
    ],
  };
}

function getChannelsKeyboard(lang = "ar") {
  return {
    inline_keyboard: [
      [{ text: t(lang, "channel_official"), url: "https://t.me/vaultx0001" }],
      [{ text: t(lang, "channel_activations"), url: "https://t.me/vaultx0003" }],
      [{ text: t(lang, "channel_instructions"), url: "https://t.me/vaultx0002" }],
      [{ text: t(lang, "common_back"), callback_data: "menu:settings" }],
    ],
  };
}

function getAdminPanelKeyboard(lang = "ar") {
  return {
    inline_keyboard: [
      [
        { text: lang === "ar" ? "💳 شحن رصيدي (المدير)" : "💳 Topup My Balance", callback_data: "admin:add_my_balance" },
        { text: t(lang, "admin_btn_add_balance"), callback_data: "admin:add_balance" },
      ],
      [
        { text: lang === "ar" ? "📡 فحص المزودين والأرصدة" : "📡 Check Providers & Balances", callback_data: "admin:check_providers" },
      ],
      [
        { text: lang === "ar" ? "📱 مزودو الأرقام (SMS)" : "📱 SMS Providers", callback_data: "admin:providers" },
        { text: lang === "ar" ? "🚀 مزودو الرشق (SMM)" : "🚀 SMM Providers", callback_data: "admin:smm_providers" },
      ],
      [
        { text: lang === "ar" ? "⚡ إدارة مزودين أرقام جاهزة" : "⚡ Ready TG Providers", callback_data: "admin:tg_ready_providers" },
      ],
      [
        { text: t(lang, "admin_btn_view_users"), callback_data: "admin:view_users" },
        { text: t(lang, "admin_btn_export_users"), callback_data: "admin:export_users" },
      ],
      [
        { text: t(lang, "admin_btn_deduct_balance"), callback_data: "admin:deduct_balance" },
        { text: t(lang, "admin_btn_earnings"), callback_data: "admin:earnings" },
      ],
      [
        { text: t(lang, "admin_btn_broadcast"), callback_data: "admin:broadcast" },
        { text: t(lang, "admin_btn_detailed_stats"), callback_data: "admin:detailed_stats" },
      ],
      [
        { text: t(lang, "admin_btn_edit_prices"), callback_data: "admin:edit_prices" },
        { text: t(lang, "admin_btn_manage_services"), callback_data: "admin:manage_services" },
      ],
      [
        { text: t(lang, "admin_btn_upload_data"), callback_data: "admin:upload_data" },
        { text: t(lang, "admin_btn_bot_errors"), callback_data: "admin:bot_errors" },
      ],
      [
        { text: lang === "ar" ? "🔙 العودة للقائمة الرئيسية" : "🔙 Main Menu", callback_data: "menu:main" },
      ],
    ],
  };
}

function getServicesManagementKeyboard(services, mode = "toggle", lang = "ar") {
  const rows = Object.entries(services).map(([serviceKey, service]) => [
    {
      text:
        mode === "toggle"
          ? `${service.enabled ? "✅" : "❌"} ${t(lang, `btn_${serviceKey}`)}`
          : `${t(lang, `btn_${serviceKey}`)} | ${service.price} RUB`,
      callback_data: mode === "toggle" ? `admin:toggle_service:${serviceKey}` : `admin:edit_price:${serviceKey}`,
    },
  ]);

  rows.push([{ text: t(lang, "common_back"), callback_data: "admin:panel" }]);
  return { inline_keyboard: rows };
}

module.exports = {
  getMainMenuKeyboard,
  getPersistentHomeReplyKeyboard,
  getApiKeyMenuKeyboard,
  getPolicyMenuKeyboard,
  getMoreMenuKeyboard,
  getBackToMainMenuKeyboard,
  getAccountMenuKeyboard,
  getBackToAccountKeyboard,
  getReferralMenuKeyboard,
  getBackToReferralKeyboard,
  getTransferMenuKeyboard,
  getTransferConfirmKeyboard,
  getSettingsMenuKeyboard,
  getChannelsKeyboard,
  getAdminPanelKeyboard,
  getServicesManagementKeyboard,
};
