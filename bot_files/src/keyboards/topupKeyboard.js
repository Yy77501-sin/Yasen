const { t } = require("../locales");

function getTopupHomeKeyboard(lang = "ar", appStore = null) {
  const isAr = lang === "ar";
  const isEnabled = (key) => {
    if (!appStore) return true;
    if (key === "jeeb" && typeof appStore.getJeebSettings === "function") return appStore.getJeebSettings()?.enabled !== false;
    if (key === "kuraimi_bank" && typeof appStore.getKuraimiBankSettings === "function") return appStore.getKuraimiBankSettings()?.enabled !== false;
    if (key === "kuraimi_pos" && typeof appStore.getKuraimiSettings === "function") return appStore.getKuraimiSettings()?.enabled !== false;
    if (key === "binance" && typeof appStore.getBinanceSettings === "function") return appStore.getBinanceSettings()?.enabled !== false;
    if (key === "stars" && typeof appStore.getStarsSettings === "function") return appStore.getStarsSettings()?.enabled !== false;
    if (key === "crypto" && typeof appStore.getCryptoSettings === "function") return appStore.getCryptoSettings()?.enabled !== false;
    return true;
  };

  const inline_keyboard = [];
  if (isEnabled("jeeb")) {
    inline_keyboard.push([{ text: isAr ? "📲 محفظة جيب (تلقائي)" : "📲 Jaib Wallet (Auto)", callback_data: "topup:auto:jeeb" }]);
  }
  if (isEnabled("kuraimi_bank")) {
    inline_keyboard.push([{ text: isAr ? "🏦 حساب بنك الكريمي (شمالي)" : "🏦 Kuraimi Bank (North YER)", callback_data: "topup:auto:kuraimi_bank" }]);
  }
  if (isEnabled("kuraimi_pos")) {
    inline_keyboard.push([{ text: isAr ? "🏪 نقطة مشتريات كريمي" : "🏪 Kuraimi POS", callback_data: "topup:auto:kuraimi_pos" }]);
  }
  if (isEnabled("binance")) {
    inline_keyboard.push([{ text: isAr ? "💸 Binance Pay (ID)" : "💸 Binance Pay (ID)", callback_data: "topup:auto:binance" }]);
  }
  if (isEnabled("stars")) {
    inline_keyboard.push([{ text: isAr ? "⭐ نجوم تيليجرام" : "⭐ Telegram Stars", callback_data: "topup:auto:stars" }]);
  }
  if (isEnabled("crypto")) {
    inline_keyboard.push([{ text: isAr ? "🪙 الشحن عبر العملات الرقمية" : "🪙 Pay with Crypto", callback_data: "topup:auto:crypto" }]);
  }
  inline_keyboard.push([{ text: isAr ? "🔙 رجوع" : "🔙 Back", callback_data: "menu:main" }]);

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
  getSaudiTopupKeyboard,
  getYemenTopupKeyboard,
  getEgyptTopupKeyboard,
  getGlobalTopupKeyboard,
  getStarsPayKeyboard,
};
