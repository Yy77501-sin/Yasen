const { t } = require("../locales");
const { PUBLIC_BASE_URL, getRuntimePublicBaseUrl, TELEGRAM_WEBAPP_URL, API_DOCS_URL, SUPPORT_URL } = require("../config");
const { buildMenuButton } = require("../services/customEmojiService");
const { formatRubInCurrency } = require("../utils/formatters");

function getVaultXWebAppUrl(lang = "ar") {
  const version = String(process.env.WEBAPP_VERSION || "2026-12-26-1");
  const safeLang = lang === "en" ? "en" : "ar";
  const explicit = String(TELEGRAM_WEBAPP_URL || "").trim();
  if (explicit && /^https:\/\//i.test(explicit)) {
    try {
      const u = new URL(explicit);
      u.searchParams.set("lang", safeLang);
      u.searchParams.set("v", version);
      return u.toString();
    } catch (_) {
      const hasQuery = explicit.includes("?");
      return `${explicit}${hasQuery ? "&" : "?"}lang=${safeLang}&v=${encodeURIComponent(version)}`;
    }
  }
  const base = String(
    (typeof getRuntimePublicBaseUrl === "function" ? getRuntimePublicBaseUrl() : "") || PUBLIC_BASE_URL || ""
  ).trim();
  if (!base || !/^https:\/\//i.test(base)) return "";
  return `${base.replace(/\/+$/, "")}/webapp/app?lang=${safeLang}&v=${encodeURIComponent(version)}`;
}

function getApiDocsWebAppUrl(lang = "ar") {
  const version = String(process.env.WEBAPP_VERSION || "2026-12-30-1");
  const safeLang = lang === "en" ? "en" : "ar";
  const explicit = String(API_DOCS_URL || "").trim();
  if (explicit && /^https:\/\//i.test(explicit)) {
    try {
      const u = new URL(explicit);
      u.searchParams.set("lang", safeLang);
      u.searchParams.set("v", version);
      return u.toString();
    } catch (_) {
      const hasQuery = explicit.includes("?");
      return `${explicit}${hasQuery ? "&" : "?"}lang=${safeLang}&v=${encodeURIComponent(version)}`;
    }
  }
  const base = String(
    (typeof getRuntimePublicBaseUrl === "function" ? getRuntimePublicBaseUrl() : "") || PUBLIC_BASE_URL || ""
  ).trim();
  if (!base || !/^https:\/\//i.test(base)) return "";
  return `${base.replace(/\/+$/, "")}/webapp/api-docs?lang=${safeLang}&v=${encodeURIComponent(version)}`;
}

function getDigitalServicesWebAppUrl(lang = "ar") {
  const version = String(process.env.WEBAPP_VERSION || "2026-12-30-3");
  const safeLang = lang === "en" ? "en" : "ar";
  const base = String(
    (typeof getRuntimePublicBaseUrl === "function" ? getRuntimePublicBaseUrl() : "") || PUBLIC_BASE_URL || ""
  ).trim();
  if (!base || !/^https:\/\//i.test(base)) return "";
  return `${base.replace(/\/+$/, "")}/webapp/services?lang=${safeLang}&v=${encodeURIComponent(version)}`;
}

function getServiceMiniAppUrl(sectionKey, lang = "ar") {
  const safeKey = ["boost", "stars", "premium", "software", "apps", "games", "cards"].includes(sectionKey)
    ? sectionKey
    : "";
  if (!safeKey) return "";
  const version = String(process.env.WEBAPP_VERSION || "2027-01-01-1");
  const safeLang = lang === "en" ? "en" : "ar";
  const base = String(
    (typeof getRuntimePublicBaseUrl === "function" ? getRuntimePublicBaseUrl() : "") || PUBLIC_BASE_URL || ""
  ).trim();
  if (!base || !/^https:\/\//i.test(base)) return "";
  return `${base.replace(/\/+$/, "")}/webapp/${safeKey}?lang=${safeLang}&v=${encodeURIComponent(version)}`;
}

function getAdminControlWebAppUrl(lang = "ar") {
  const version = String(process.env.WEBAPP_VERSION || "2026-12-30-3");
  const safeLang = lang === "en" ? "en" : "ar";
  const base = String(
    (typeof getRuntimePublicBaseUrl === "function" ? getRuntimePublicBaseUrl() : "") || PUBLIC_BASE_URL || ""
  ).trim();
  if (!base || !/^https:\/\//i.test(base)) return "";
  return `${base.replace(/\/+$/, "")}/webapp/admin?lang=${safeLang}&v=${encodeURIComponent(version)}`;
}

function getMainMenuKeyboard(lang = "ar", options = {}) {
  const isAr = lang === "ar";
  const L = {
    digital_hub: isAr ? "🟢 الرشق والخدمات الرقمية" : "🟢 Boost & Digital Services",
    whatsapp_ready: isAr ? "جاهز WhatsApp" : "Ready WhatsApp",
    telegram_ready: isAr ? "جاهز Telegram" : "Ready Telegram",
    recharge: isAr ? "شحن الرصيد" : "Add Funds",
    account: isAr ? "حسابي" : "My Account",
    support: isAr ? "الدعم والمساعدة" : "Support & Help",
    api_key: "API",
    more: isAr ? "المزيد ..." : "More ...",
    policy: isAr ? "سياسة الاستخدام" : "Usage Policy",
    admin: isAr ? "لوحة الإدارة (للمالك فقط)" : "Owner Admin Panel",
    webapp: isAr ? "التطبيق المصغر (TopSIM App)" : "TopSIM Mini App",
  };

  const rows = [
    [
      buildMenuButton(L.whatsapp_ready, "btn_whatsapp", { callback_data: "service:whatsapp_ready", style: "success" }),
      buildMenuButton(L.telegram_ready, "btn_telegram", { callback_data: "service:telegram_ready", style: "success" }),
    ],
    [
      buildMenuButton(L.digital_hub, "btn_smm", { callback_data: "menu:digital_hub", style: "success" }),
    ],
    [
      buildMenuButton(L.recharge, "btn_topup", { callback_data: "service:balance_topup", style: "primary" }),
      buildMenuButton(L.account, "btn_account", { callback_data: "menu:account", style: "primary" }),
    ],
    [
      buildMenuButton(L.support, "btn_support", { url: SUPPORT_URL }),
      buildMenuButton(L.api_key, "btn_api_key", { callback_data: "menu:api_key" }),
    ],
    [
      buildMenuButton(L.more, "btn_more", { callback_data: "menu:more" }),
      buildMenuButton(L.policy, "btn_policy", { callback_data: "menu:policy" }),
    ],
  ];

  if (options && options.isAdmin === true) {
    rows.push([
      buildMenuButton(L.admin, "btn_admin", { callback_data: "admin:panel", style: "primary" }),
    ]);
  }

  const webAppUrl = getVaultXWebAppUrl(lang);
  if (webAppUrl) {
    rows.push([
      buildMenuButton(L.webapp, "btn_webapp", { web_app: { url: webAppUrl }, style: "primary" }),
    ]);
  } else {
    rows.push([
      buildMenuButton(L.webapp, "btn_webapp", { callback_data: "menu:open_webapp", style: "primary" }),
    ]);
  }

  return { inline_keyboard: rows };
}

function getPersistentHomeReplyKeyboard(lang = "ar") {
  return {
    keyboard: [[{ text: lang === "ar" ? "الرئيسية 🏠" : "Home 🏠" }]],
    resize_keyboard: true,
    is_persistent: true,
  };
}

function getDigitalHubKeyboard(lang = "ar", options = {}) {
  const isAr = lang === "ar";
  const hasOther = Boolean(options && options.hasOtherTgxServices);
  const miniAppUrl = getDigitalServicesWebAppUrl(lang);
  const miniAppBtn = miniAppUrl
    ? {
        text: isAr ? "🌐 تطبيق الخدمات الشامل (Mini App)" : "🌐 All-in-One Services Mini App",
        web_app: { url: miniAppUrl },
        style: "primary",
      }
    : {
        text: isAr ? "🌐 تطبيق الخدمات الشامل (Mini App)" : "🌐 All-in-One Services Mini App",
        callback_data: "digital_hub:webapp_fallback",
        style: "primary",
      };

  const makeSvcBtn = (text, sectionKey, fallbackCb, style = "primary") => {
    const url = getServiceMiniAppUrl(sectionKey, lang);
    if (url) {
      return { text, web_app: { url }, style };
    }
    return { text, callback_data: fallbackCb, style };
  };

  const rows = [
    [miniAppBtn],
    [makeSvcBtn(isAr ? "🚀 رشق الحسابات" : "🚀 Account Boost", "boost", "service:social_boost", "success")],
    [makeSvcBtn(isAr ? "⭐ شراء نجوم تيليجرام" : "⭐ Buy Telegram Stars", "stars", "service:tg_stars", "primary")],
    [makeSvcBtn(isAr ? "💎 اشتراكات بريميوم" : "💎 Telegram Premium", "premium", "pro:tgprem", "primary")],
    [makeSvcBtn(isAr ? "💻 اشتراكات البرامج" : "💻 Software Subscriptions", "software", "service:pro_accounts", "primary")],
    [makeSvcBtn(isAr ? "📱 شحن التطبيقات" : "📱 App Top-up", "apps", "service:app_topup", "primary")],
    [makeSvcBtn(isAr ? "🎮 شحن الألعاب" : "🎮 Game Top-up", "games", "service:game_topup", "primary")],
    [makeSvcBtn(isAr ? "💳 شراء البطائق" : "💳 Buy Gift Cards", "cards", "service:virtual_visa", "primary")],
  ];

  if (hasOther) {
    rows.push([
      {
        text: isAr ? "➕ أخرى" : "➕ Other",
        callback_data: "tgx:other",
        style: "primary",
      },
    ]);
  }

  rows.push([
    {
      text: isAr ? "🔙 عودة" : "🔙 Back",
      callback_data: "menu:main",
      style: "primary",
    },
  ]);

  return { inline_keyboard: rows };
}

function getApiKeyMenuKeyboard(lang = "ar", hasKeyOrOptions = false) {
  const isAr = lang === "ar";
  const opts = typeof hasKeyOrOptions === "object" && hasKeyOrOptions !== null
    ? hasKeyOrOptions
    : { hasKey: Boolean(hasKeyOrOptions), paused: false };
  const hasKey = Boolean(opts.hasKey);
  const paused = Boolean(opts.paused);
  const docsUrl = getApiDocsWebAppUrl(lang);

  const docsButton = docsUrl
    ? { text: isAr ? "📄 مستندات API" : "📄 API Docs", web_app: { url: docsUrl }, style: "primary" }
    : { text: isAr ? "📄 مستندات API" : "📄 API Docs", callback_data: "api_key:docs_fallback", style: "primary" };

  if (!hasKey) {
    return {
      inline_keyboard: [
        [
          {
            text: isAr ? "✨ إنشاء مفتاح API" : "✨ Generate API Key",
            callback_data: "api_key:generate",
            style: "success",
          },
        ],
        [docsButton],
        [{ text: isAr ? "🔙 رجوع" : "🔙 Back", callback_data: "menu:main" }],
      ],
    };
  }

  return {
    inline_keyboard: [
      [docsButton],
      [
        { text: isAr ? "🔄 تغيير المفتاح" : "🔄 Change Key", callback_data: "api_key:regen_confirm" },
      ],
      [
        { text: isAr ? "📊 الحد اليومي" : "📊 Daily Limit", callback_data: "api_key:daily_limit" },
        { text: isAr ? "🛡 تقييد IP" : "🛡 IP Restriction", callback_data: "api_key:ip_lock" },
      ],
      [
        paused
          ? { text: isAr ? "▶️ استئناف" : "▶️ Resume", callback_data: "api_key:toggle_pause", style: "success" }
          : { text: isAr ? "⏸ إيقاف مؤقت" : "⏸ Pause", callback_data: "api_key:toggle_pause", style: "danger" },
      ],
      [{ text: isAr ? "🔙 رجوع" : "🔙 Back", callback_data: "menu:main" }],
    ],
  };
}

function getApiKeyRegenConfirmKeyboard(lang = "ar") {
  const isAr = lang === "ar";
  return {
    inline_keyboard: [
      [
        { text: isAr ? "✅ نعم، تغيير المفتاح الآن" : "✅ Yes, Change Key Now", callback_data: "api_key:regenerate", style: "danger" },
      ],
      [
        { text: isAr ? "🔙 إلغاء والرجوع" : "🔙 Cancel & Back", callback_data: "menu:api_key" },
      ],
    ],
  };
}

function getPolicyMenuKeyboard(lang = "ar") {
  const isAr = lang === "ar";
  return {
    inline_keyboard: [
      [{ text: isAr ? "🛡 الدعم الفني والمساعدة" : "🛡 Support & Help", url: SUPPORT_URL, style: "primary" }],
      [{ text: isAr ? "📢 قناة التعليمات والشروحات" : "📢 Guides & Instructions", url: "https://t.me/TOPSIMN", style: "primary" }],
      [{ text: isAr ? "🎛 المزيد من الخيارات" : "🎛 More Options", callback_data: "menu:more", style: "primary" }],
      [{ text: t(lang, "common_back"), callback_data: "menu:main" }],
    ],
  };
}

function getMoreMenuKeyboard(lang = "ar") {
  const isAr = lang === "ar";
  return {
    inline_keyboard: [
      [{ text: isAr ? "🎁 الإحالة والربح" : "🎁 Referral & Rewards", callback_data: "menu:referral", style: "primary" }],
      [{ text: isAr ? "⚙️ الإعدادات العامة" : "⚙️ General Settings", callback_data: "menu:settings", style: "primary" }],
      [{ text: isAr ? "🌐 تغيير اللغة (AR / EN)" : "🌐 Language (AR / EN)", callback_data: "menu:change_language", style: "primary" }],
      [{ text: isAr ? "📢 القنوات الرسمية" : "📢 Official Channels", callback_data: "menu:channels", style: "primary" }],
      [{ text: isAr ? "📊 إحصائيات البوت" : "📊 Bot Statistics", callback_data: "menu:public_stats" }],
      [{ text: isAr ? "📜 سياسة الاستخدام" : "📜 Usage Policy", callback_data: "menu:policy" }],
      [{ text: isAr ? "🛡 الدعم الفني المباشر" : "🛡 Direct Support", url: SUPPORT_URL, style: "primary" }],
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
        { text: lang === "ar" ? "💸 تحويل الرصيد" : "💸 Transfer Balance", callback_data: "action:transfer_balance", style: "primary" },
      ],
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
      [{ text: lang === "ar" ? "🔙 العودة لحسابي" : "🔙 Back to My Account", callback_data: "menu:account" }],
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
  const isAr = lang === "ar";
  return {
    inline_keyboard: [
      [
        {
          text: isAr ? "💵 العملة المعتمدة: دولار أمريكي ($ USD)" : "💵 Currency: US Dollar ($ USD)",
          callback_data: "menu:currency",
        },
      ],
      [{ text: t(lang, "settings_btn_change_language"), callback_data: "menu:change_language" }],
      [{ text: t(lang, "settings_btn_channels"), callback_data: "menu:channels" }],
      [{ text: t(lang, "settings_btn_stats"), callback_data: "menu:public_stats" }],
      [{ text: t(lang, "common_back"), callback_data: "menu:main" }],
    ],
  };
}

function getCurrencyMenuKeyboard(lang = "ar") {
  const isAr = lang === "ar";
  return {
    inline_keyboard: [
      [
        { text: isAr ? "✅ 🇺🇸 دولار أمريكي ($ USD)" : "✅ 🇺🇸 US Dollar ($ USD)", callback_data: "currency:set:USD" },
      ],
      [
        { text: isAr ? "🔙 رجوع للإعدادات" : "🔙 Back to Settings", callback_data: "menu:settings" },
      ],
    ],
  };
}

function getChannelsKeyboard(lang = "ar") {
  return {
    inline_keyboard: [
      [{ text: t(lang, "channel_official"), url: "https://t.me/TopSIMcom" }],
      [{ text: t(lang, "channel_activations"), url: "https://t.me/TopSiMMM" }],
      [{ text: t(lang, "channel_instructions"), url: "https://t.me/TOPSIMN" }],
      [{ text: t(lang, "common_back"), callback_data: "menu:settings" }],
    ],
  };
}

function getAdminPanelKeyboard(lang = "ar", options = {}) {
  const isAr = lang === "ar";
  const isMaintenance = Boolean(options.maintenanceMode);
  const adminMiniAppUrl = getAdminControlWebAppUrl(lang);
  return {
    inline_keyboard: [
      ...(adminMiniAppUrl
        ? [[{ text: isAr ? "🎛 لوحة التحكم الكاملة (Mini App)" : "🎛 Admin Control Center", web_app: { url: adminMiniAppUrl }, style: "primary" }]]
        : []),
      [
        {
          text: isMaintenance
            ? (isAr ? "🟢 تشغيل البوت (إنهاء الصيانة)" : "🟢 Start Bot (Resume)")
            : (isAr ? "🔴 إيقاف البوت (وضع الصيانة)" : "🔴 Stop Bot (Maintenance)"),
          callback_data: "admin:toggle_maintenance",
          style: isMaintenance ? "success" : "danger",
        },
      ],
      [
        { text: isAr ? "📒 النظام المحاسبي الكلي" : "📒 Full Accounting", callback_data: "admin:acc_hub:all", style: "success" },
        { text: isAr ? "📊 إحصائيات الأقسام" : "📊 Dept Stats", callback_data: "admin:stats_hub:tg:all", style: "primary" },
      ],
      [
        { text: isAr ? "💰 المركز المالي والأرصدة" : "💰 Financial Center", callback_data: "admin:finance_center" },
        { text: isAr ? "🩺 المشكلات والتشخيص" : "🩺 Diagnostics", callback_data: "admin:diagnostics", style: "danger" },
      ],
      [
        { text: isAr ? "🟢 إدارة جاهز WhatsApp" : "🟢 Manage WhatsApp", callback_data: "admin:hub:wa" },
        { text: isAr ? "✈️ إدارة جاهز Telegram" : "✈️ Manage Telegram", callback_data: "admin:hub:tg" },
      ],
      [
        { text: isAr ? "🚀 إدارة خدمة الرشق" : "🚀 Manage SMM", callback_data: "admin:hub:smm" },
        { text: isAr ? "📋 سجل المبيعات والطلبات" : "📋 Orders Log", callback_data: "admin:orders_log:all" },
      ],
      [
        { text: isAr ? "👥 العملاء والأرصدة" : "👥 Users & Balances", callback_data: "admin:users_hub" },
        { text: isAr ? "💳 شحن رصيدي (المالك)" : "💳 Topup Owner", callback_data: "admin:add_my_balance" },
      ],
      [
        { text: isAr ? "💳 ادارة طرق الدفع" : "💳 Manage Payment Methods", callback_data: "admin:payment_methods", style: "primary" },
        { text: isAr ? "✨ الرموز المتحركة والأيقونات" : "✨ Animated Icons", callback_data: "admin:custom_emojis", style: "primary" },
      ],
      [
        { text: isAr ? "💾 رفع ودفع نسخة احتياطية للبوت" : "💾 Backup Upload & Push", callback_data: "admin:backup_manager", style: "success" },
      ],
      [
        { text: isAr ? "🔙 العودة للقائمة الرئيسية" : "🔙 Main Menu", callback_data: "menu:main" },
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
          : `${t(lang, `btn_${serviceKey}`)} | ${formatRubInCurrency(service.price, "USD")}`,
      callback_data: mode === "toggle" ? `admin:toggle_service:${serviceKey}` : `admin:edit_price:${serviceKey}`,
    },
  ]);

  rows.push([{ text: t(lang, "common_back"), callback_data: "admin:panel" }]);
  return { inline_keyboard: rows };
}

module.exports = {
  getVaultXWebAppUrl,
  getApiDocsWebAppUrl,
  getDigitalServicesWebAppUrl,
  getAdminControlWebAppUrl,
  getMainMenuKeyboard,
  getPersistentHomeReplyKeyboard,
  getDigitalHubKeyboard,
  getApiKeyMenuKeyboard,
  getApiKeyRegenConfirmKeyboard,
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
  getCurrencyMenuKeyboard,
  getChannelsKeyboard,
  getAdminPanelKeyboard,
  getServicesManagementKeyboard,
};
