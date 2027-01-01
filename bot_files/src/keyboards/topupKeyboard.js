const { t } = require("../locales");
const { PUBLIC_BASE_URL, getRuntimePublicBaseUrl, SUPPORT_USERNAME } = require("../config");

function buildTopupMethodMiniAppUrl(methodKey, lang = "ar", userId = 0) {
  const rawBase = String((typeof getRuntimePublicBaseUrl === "function" ? getRuntimePublicBaseUrl() : "") || PUBLIC_BASE_URL || "").trim().replace(/\/+$/, "");
  if (!rawBase || !/^https:\/\//i.test(rawBase)) return "";
  const url = new URL(`${rawBase}/webapp/app`);
  url.searchParams.set("lang", lang === "en" ? "en" : "ar");
  url.searchParams.set("screen", "payments");
  url.searchParams.set("method", String(methodKey || "jeeb"));
  url.searchParams.set("single", "1");
  if (Number(userId) > 0) {
    url.searchParams.set("user_id", String(Number(userId)));
  }
  url.searchParams.set("v", String(process.env.WEBAPP_VERSION || "2027-01-01-1"));
  return url.toString();
}

function buildManualSupportPrefillUrl(user = null, telegramUser = null, lang = "ar") {
  const isAr = lang !== "en";
  const rawId = telegramUser?.id || user?.userId || 0;
  const uidText = Number(rawId) > 0 ? String(rawId) : "-";
  const firstName = String(telegramUser?.first_name || user?.firstName || "").trim();
  const lastName = String(telegramUser?.last_name || "").trim();
  const fullName = [firstName, lastName].filter(Boolean).join(" ").trim() || (isAr ? "مستخدم" : "User");
  const cleanUsername = String(telegramUser?.username || user?.username || "").replace(/^@+/, "").trim();
  const usernameText = cleanUsername ? `@${cleanUsername}` : (isAr ? "لا يوجد" : "None");

  const prefillMessage = isAr
    ? [
        "اريد شحن حسابي يدويا",
        `👤 الاسم: ${fullName}`,
        `🔖 اليوزر: ${usernameText}`,
        `🆔 ايدي الحساب: ${uidText}`,
      ].join("\n")
    : [
        "I want to manually top up my account",
        `👤 Name: ${fullName}`,
        `🔖 Username: ${usernameText}`,
        `🆔 Account ID: ${uidText}`,
      ].join("\n");

  const supportUser = String(SUPPORT_USERNAME || "Yas_in7").replace(/^@+/, "").trim() || "Yas_in7";
  return `https://t.me/${supportUser}?text=${encodeURIComponent(prefillMessage)}`;
}

function getTopupHomeKeyboard(lang = "ar", appStore = null, options = {}) {
  const isAr = lang !== "en";
  const user = options.user || null;
  const telegramUser = options.telegramUser || null;
  const userId = Number(telegramUser?.id || user?.userId || 0);

  const isEnabled = (key) => {
    if (!appStore) return true;
    if (key === "jeeb" && typeof appStore.getJeebSettings === "function") return appStore.getJeebSettings()?.enabled !== false;
    if (key === "kuraimi_pos" && typeof appStore.getKuraimiSettings === "function") return appStore.getKuraimiSettings()?.enabled !== false;
    if (key === "kuraimi_bank" && typeof appStore.getKuraimiBankSettings === "function") return appStore.getKuraimiBankSettings()?.enabled !== false;
    if (key === "stars" && typeof appStore.getStarsSettings === "function") return appStore.getStarsSettings()?.enabled !== false;
    if (key === "binance" && typeof appStore.getBinanceSettings === "function") return appStore.getBinanceSettings()?.enabled !== false;
    if (key === "crypto" && typeof appStore.getCryptoSettings === "function") return appStore.getCryptoSettings()?.enabled !== false;
    return true;
  };

  const makeMethodButton = (key, label) => {
    const miniAppUrl = buildTopupMethodMiniAppUrl(key, lang, userId);
    if (miniAppUrl) {
      return { text: label, web_app: { url: miniAppUrl }, style: "primary" };
    }
    return { text: label, callback_data: `topup:auto:${key}`, style: "primary" };
  };

  const inline_keyboard = [
    [
      {
        text: isAr ? "طرق دفع اخرى ؟" : "Other Payment Methods ?",
        url: buildManualSupportPrefillUrl(user, telegramUser, lang),
        style: "primary",
      },
    ],
  ];

  // Exact order requested: Jaib -> Kuraimi POS -> Kuraimi Bank -> Stars -> Binance Pay -> Crypto Pay
  const orderedMethods = [
    { key: "jeeb", label: isAr ? "📲 جيب" : "📲 Jaib Wallet" },
    { key: "kuraimi_pos", label: isAr ? "🏪 نقطة حاسب كريمي" : "🏪 Kuraimi POS" },
    { key: "kuraimi_bank", label: isAr ? "🏦 حساب كريمي" : "🏦 Kuraimi Bank" },
    { key: "stars", label: isAr ? "⭐ نجوم" : "⭐ Telegram Stars" },
    { key: "binance", label: "🟡 Binance Pay" },
    { key: "crypto", label: "🪙 Crypto Pay (USDT / TON / TRX ...)" },
  ];

  for (const item of orderedMethods) {
    if (isEnabled(item.key)) {
      inline_keyboard.push([makeMethodButton(item.key, item.label)]);
    }
  }

  inline_keyboard.push([
    {
      text: isAr ? "• رجوع •" : "• Back •",
      callback_data: "menu:main",
      style: "primary",
    },
  ]);

  return { inline_keyboard };
}

function getSaudiTopupKeyboard(lang = "ar") {
  return {
    inline_keyboard: [
      [
        { text: "💳 STC Pay", callback_data: "topup:placeholder:stc_pay" },
        { text: "📱 Mobily Pay", callback_data: "topup:placeholder:mobily_pay" },
      ],
      [
        { text: lang === "ar" ? "🏦 تحويل بنكي" : "🏦 Bank Transfer", callback_data: "topup:placeholder:saudi_bank" },
        { text: lang === "ar" ? "💰 تحويل محلي" : "💰 Local Transfer", callback_data: "topup:placeholder:saudi_local" },
      ],
      [{ text: t(lang, "common_back"), callback_data: "service:balance_topup" }],
    ],
  };
}

function getYemenTopupKeyboard(lang = "ar") {
  return {
    inline_keyboard: [
      [
        { text: lang === "ar" ? "📱 سبأفون" : "📱 Sabafon", callback_data: "topup:placeholder:sabafon" },
        { text: "📲 YOU", callback_data: "topup:placeholder:you" },
      ],
      [
        { text: lang === "ar" ? "💰 كريمي" : "💰 Kuraimi", callback_data: "topup:auto:kuraimi_bank" },
        { text: lang === "ar" ? "📲 جيب" : "📲 Jaib", callback_data: "topup:auto:jeeb" },
      ],
      [{ text: t(lang, "common_back"), callback_data: "service:balance_topup" }],
    ],
  };
}

function getEgyptTopupKeyboard(lang = "ar") {
  return {
    inline_keyboard: [
      [
        { text: "📱 Vodafone Cash", callback_data: "topup:placeholder:egypt_vodafone" },
        { text: "🟠 Orange Cash", callback_data: "topup:placeholder:orange_cash" },
      ],
      [
        { text: "💳 Etisalat Cash", callback_data: "topup:placeholder:etisalat_cash" },
        { text: lang === "ar" ? "🏦 تحويل بنكي" : "🏦 Bank Transfer", callback_data: "topup:placeholder:egypt_bank" },
      ],
      [{ text: t(lang, "common_back"), callback_data: "service:balance_topup" }],
    ],
  };
}

function getGlobalTopupKeyboard(lang = "ar") {
  return {
    inline_keyboard: [
      [
        { text: "💸 Payeer", callback_data: "topup:placeholder:payeer" },
        { text: "💳 Perfect Money", callback_data: "topup:placeholder:perfect_money" },
      ],
      [
        { text: "🪙 Crypto", callback_data: "topup:placeholder:global_crypto" },
        { text: "🌐 WebMoney", callback_data: "topup:placeholder:webmoney" },
      ],
      [{ text: t(lang, "common_back"), callback_data: "service:balance_topup" }],
    ],
  };
}

function getStarsPayKeyboard(amountUsd, lang = "ar") {
  return {
    inline_keyboard: [
      [
        { text: t(lang, "topup_pay_now"), callback_data: `topup:stars:pay:${amountUsd}` },
        { text: t(lang, "common_back"), callback_data: "topup:auto:stars" },
      ],
    ],
  };
}

module.exports = {
  getTopupHomeKeyboard,
  buildTopupMethodMiniAppUrl,
  buildManualSupportPrefillUrl,
  getSaudiTopupKeyboard,
  getYemenTopupKeyboard,
  getEgyptTopupKeyboard,
  getGlobalTopupKeyboard,
  getStarsPayKeyboard,
};
