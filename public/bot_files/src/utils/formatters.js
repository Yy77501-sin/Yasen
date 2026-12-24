function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatRuble(amount) {
  return Number(amount || 0).toFixed(2).replace(/\.00$/, "");
}

const RUB_PER_USD = Math.max(1, Number(process.env.RUB_PER_USD || 85));
const SAR_PER_USD = Math.max(0.01, Number(process.env.SAR_PER_USD || 3.75));
const YER_PER_USD = Math.max(1, Number(process.env.YER_PER_USD || 535));
const EGP_PER_USD = Math.max(0.01, Number(process.env.EGP_PER_USD || 50));

const SUPPORTED_CURRENCIES = {
  USD: {
    code: "USD",
    flag: "🇺🇸",
    symbol: "$",
    prefix: true,
    decimals: 2,
    name_ar: "دولار أمريكي (USD)",
    name_en: "US Dollar (USD)",
    perUsd: 1,
  },
  SAR: {
    code: "SAR",
    flag: "🇸🇦",
    symbol: "ر.س",
    prefix: false,
    decimals: 2,
    name_ar: "ريال سعودي (SAR)",
    name_en: "Saudi Riyal (SAR)",
    perUsd: SAR_PER_USD,
  },
  YER: {
    code: "YER",
    flag: "🇾🇪",
    symbol: "ر.ي",
    prefix: false,
    decimals: 0,
    name_ar: "ريال يمني (YER)",
    name_en: "Yemeni Rial (YER)",
    perUsd: YER_PER_USD,
  },
  EGP: {
    code: "EGP",
    flag: "🇪🇬",
    symbol: "ج.م",
    prefix: false,
    decimals: 2,
    name_ar: "جنيه مصري (EGP)",
    name_en: "Egyptian Pound (EGP)",
    perUsd: EGP_PER_USD,
  },
  RUB: {
    code: "RUB",
    flag: "🇷🇺",
    symbol: "₽",
    prefix: false,
    decimals: 0,
    name_ar: "روبل روسي (RUB)",
    name_en: "Russian Ruble (RUB)",
    perUsd: RUB_PER_USD,
  },
};

function normalizeDisplayCurrency(code) {
  const upper = String(code || "USD").trim().toUpperCase();
  return SUPPORTED_CURRENCIES[upper] ? upper : "USD";
}

function getCurrencyMeta(code) {
  return SUPPORTED_CURRENCIES[normalizeDisplayCurrency(code)];
}

function getUserDisplayCurrency(user) {
  return normalizeDisplayCurrency(user?.displayCurrency || "USD");
}

function formatUsd(amount) {
  const num = Number(amount || 0);
  if (!Number.isFinite(num)) return "0.00";
  return num.toFixed(2);
}

function getUserUsdBalance(user) {
  if (!user) return 0;
  const rub = Number(user.balance || 0);
  const directUsd = Number(user.usdBalance || 0);
  return Number((directUsd + rub / RUB_PER_USD).toFixed(2));
}

function convertUsdToCurrency(usdAmount, code = "USD") {
  const num = Number(usdAmount || 0);
  if (!Number.isFinite(num)) return 0;
  const meta = getCurrencyMeta(code);
  const raw = num * meta.perUsd;
  return meta.decimals === 0 ? Math.round(raw) : Number(raw.toFixed(meta.decimals));
}

function formatCurrencyValue(value, code = "USD") {
  const meta = getCurrencyMeta(code);
  const num = Number(value || 0);
  const safe = Number.isFinite(num) ? num : 0;
  const formatted = meta.decimals === 0 ? String(Math.round(safe)) : safe.toFixed(meta.decimals);
  return meta.prefix ? `${meta.symbol}${formatted}` : `${formatted} ${meta.symbol}`;
}

function formatUsdInCurrency(usdAmount, code = "USD") {
  return formatCurrencyValue(convertUsdToCurrency(usdAmount, code), code);
}

function formatRubInCurrency(rubAmount, code = "USD", rubPerUsd = RUB_PER_USD) {
  const safeRate = Math.max(1, Number(rubPerUsd || RUB_PER_USD));
  const c = normalizeDisplayCurrency(code);
  if (c === "RUB") {
    return formatCurrencyValue(Number(rubAmount || 0), "RUB");
  }
  const usd = Number(rubAmount || 0) / safeRate;
  return formatUsdInCurrency(usd, c);
}

function formatUserBalance(user) {
  const code = getUserDisplayCurrency(user);
  if (code === "RUB") {
    const directUsd = Number(user?.usdBalance || 0);
    const totalRub = Number(user?.balance || 0) + directUsd * RUB_PER_USD;
    return formatCurrencyValue(totalRub, "RUB");
  }
  return formatUsdInCurrency(getUserUsdBalance(user), code);
}

function getDisplayName(user) {
  if (user.firstName) {
    return user.firstName;
  }

  if (user.username) {
    return `@${user.username}`;
  }

  return "غير محدد";
}

function getDisplayUsername(user) {
  if (user.username) {
    return `@${user.username}`;
  }

  return "غير محدد";
}

module.exports = {
  RUB_PER_USD,
  SAR_PER_USD,
  YER_PER_USD,
  EGP_PER_USD,
  SUPPORTED_CURRENCIES,
  normalizeDisplayCurrency,
  getCurrencyMeta,
  getUserDisplayCurrency,
  convertUsdToCurrency,
  formatCurrencyValue,
  formatUsdInCurrency,
  formatRubInCurrency,
  formatUserBalance,
  escapeHtml,
  formatRuble,
  formatUsd,
  getUserUsdBalance,
  getDisplayName,
  getDisplayUsername,
};
