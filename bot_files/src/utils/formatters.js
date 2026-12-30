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
    name_ar: "دولار أمريكي ($ USD)",
    name_en: "US Dollar ($ USD)",
    perUsd: 1,
  },
};

function normalizeDisplayCurrency(_code) {
  return "USD";
}

function getCurrencyMeta(_code) {
  return SUPPORTED_CURRENCIES.USD;
}

function getUserDisplayCurrency(_user) {
  return "USD";
}

function formatUsd(amount) {
  const num = Number(amount || 0);
  if (!Number.isFinite(num)) return "0.00";
  return num.toFixed(2);
}

function formatUsdPrice(usdAmount) {
  const num = Number(usdAmount || 0);
  if (!Number.isFinite(num) || num <= 0) return "$0.00";
  if (num >= 0.05) return `$${num.toFixed(2)}`;
  if (num >= 0.005) return `$${num.toFixed(3).replace(/0+$/, "").replace(/\.$/, ".00")}`;
  return `$${num.toFixed(4).replace(/0+$/, "").replace(/\.$/, ".00")}`;
}

function rubToUsdAmount(rubAmount, rubPerUsd = RUB_PER_USD) {
  const safeRate = Math.max(1, Number(rubPerUsd || RUB_PER_USD));
  const usd = Number(rubAmount || 0) / safeRate;
  return Number.isFinite(usd) ? usd : 0;
}

function getUserUsdBalance(user) {
  if (!user) return 0;
  const rub = Number(user.balance || 0);
  const directUsd = Number(user.usdBalance || 0);
  return Number((directUsd + rub / RUB_PER_USD).toFixed(2));
}

function convertUsdToCurrency(usdAmount, _code = "USD") {
  const num = Number(usdAmount || 0);
  if (!Number.isFinite(num)) return 0;
  return Number(num.toFixed(2));
}

function formatCurrencyValue(value, _code = "USD") {
  const num = Number(value || 0);
  const safe = Number.isFinite(num) ? num : 0;
  return `$${safe.toFixed(2)}`;
}

function formatUsdInCurrency(usdAmount, _code = "USD") {
  return formatCurrencyValue(convertUsdToCurrency(usdAmount, "USD"), "USD");
}

function formatRubInCurrency(rubAmount, _code = "USD", rubPerUsd = RUB_PER_USD, options = {}) {
  const usd = rubToUsdAmount(rubAmount, rubPerUsd);
  if (options && options.precise) {
    return formatUsdPrice(usd);
  }
  return formatUsdInCurrency(usd, "USD");
}

function formatUserBalance(user) {
  return formatUsdInCurrency(getUserUsdBalance(user), "USD");
}

function getDisplayName(user, lang = "ar") {
  if (user?.firstName) {
    return user.firstName;
  }

  if (user?.username) {
    return `@${user.username}`;
  }

  return lang === "en" ? "Not set" : "غير محدد";
}

function getDisplayUsername(user, lang = "ar") {
  if (user?.username) {
    return `@${user.username}`;
  }

  return lang === "en" ? "Not set" : "غير محدد";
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
  formatUsdPrice,
  rubToUsdAmount,
  escapeHtml,
  formatRuble,
  formatUsd,
  getUserUsdBalance,
  getDisplayName,
  getDisplayUsername,
};
