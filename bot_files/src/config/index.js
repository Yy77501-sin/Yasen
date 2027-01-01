require("dotenv").config();

const path = require("path");

const adminIds = String(process.env.ADMIN_IDS || process.env.ADMIN_ID || "")
  .split(",")
  .map((value) => Number(String(value).trim()))
  .filter(Number.isFinite);
const ADMIN_ID = adminIds[0] || null;
const BOT_TOKEN = process.env.BOT_TOKEN;
const CRYPTO_PAY_TOKEN = process.env.CRYPTO_PAY_TOKEN || process.env.CRYPTO_BOT_TOKEN || "";
const CRYPTOMUS_MERCHANT_ID = process.env.CRYPTOMUS_MERCHANT_ID || "";
const CRYPTOMUS_API_KEY = process.env.CRYPTOMUS_API_KEY || "";
const RUB_PER_USD = Math.max(1, Number(process.env.RUB_PER_USD || 85));
const USD_TO_RUB_RATE = RUB_PER_USD;
function resolveInitialPublicBaseUrl() {
  const candidates = [
    process.env.PUBLIC_BASE_URL,
    process.env.RENDER_EXTERNAL_URL,
    process.env.KEEP_ALIVE_URL,
  ];
  for (const raw of candidates) {
    const clean = String(raw || "").trim().replace(/\/+$/, "");
    if (clean && /^https?:\/\//i.test(clean)) {
      return clean;
    }
  }
  const webAppRaw = String(process.env.TELEGRAM_WEBAPP_URL || "").trim();
  if (webAppRaw && /^https?:\/\//i.test(webAppRaw)) {
    try {
      return new URL(webAppRaw).origin;
    } catch (_) {}
  }
  return "";
}

function getRuntimePublicBaseUrl() {
  const observed = String(global.__TOPSIM_PUBLIC_BASE_URL || "").trim().replace(/\/+$/, "");
  return resolveInitialPublicBaseUrl() || observed;
}

const PUBLIC_BASE_URL = resolveInitialPublicBaseUrl();
const TELEGRAM_WEBAPP_URL = String(process.env.TELEGRAM_WEBAPP_URL || "").trim();
const API_DOCS_URL = String(process.env.API_DOCS_URL || "").trim();
const TGSTOREX_API_URL = String(process.env.TGSTOREX_API_URL || "https://tgstorex.com/api").trim().replace(/\/+$/, "");
const TGSTOREX_API_V1_URL = String(process.env.TGSTOREX_API_V1_URL || "https://tgstorex.com/api/v1").trim().replace(/\/+$/, "");
const TGSTOREX_API_KEY = String(process.env.TGSTOREX_API_KEY || "").trim();
const TGSTOREX_CURRENCY = String(process.env.TGSTOREX_CURRENCY || "USD").trim().toUpperCase();
const TGSTOREX_AUTH_MODE = String(process.env.TGSTOREX_AUTH_MODE || "bearer").trim().toLowerCase();
const TGSTOREX_PROFIT_MARGIN_PERCENT = Math.max(0, Number(process.env.TGSTOREX_PROFIT_MARGIN_PERCENT || 25));
const TGLION_API_URL = String(process.env.TGLION_API_URL || "https://tg-lion.net").trim().replace(/\/+$/, "");
const TGLION_API_KEY = String(process.env.TGLION_API_KEY || "").trim();
const TGLION_USER_ID = String(process.env.TGLION_USER_ID || process.env.TGLION_YOUR_ID || "").trim();
const TGLION_NAME = String(process.env.TGLION_NAME || "Server 2").trim();
const TGLION_CURRENCY = String(process.env.TGLION_CURRENCY || "USD").trim().toUpperCase();
const WSNUMX_API_URL = String(process.env.WSNUMX_API_URL || "https://wsnumx.com/api").trim().replace(/\/+$/, "");
const WSNUMX_API_KEY = String(process.env.WSNUMX_API_KEY || "").trim();
const WSNUMX_NAME = String(process.env.WSNUMX_NAME || "Server 1").trim();
const WSNUMX_CURRENCY = String(process.env.WSNUMX_CURRENCY || "USD").trim().toUpperCase();
const SMS_WEBHOOK_TOKEN = String(process.env.SMS_WEBHOOK_TOKEN || "").trim();
const JEEB_ACCOUNT_ID = String(process.env.JEEB_ACCOUNT_ID || "").trim();
const JEEB_ALT_ACCOUNT_ID = String(process.env.JEEB_ALT_ACCOUNT_ID || "3093092").trim();
const JEEB_ACCOUNT_NAME = String(process.env.JEEB_ACCOUNT_NAME || "ياسين علي اليمني").trim();
const JEEB_YER_PER_USD = Number(process.env.JEEB_YER_PER_USD || process.env.YER_PER_USD || 550);
const JEEB_MIN_YER = Math.max(1, Number(process.env.JEEB_MIN_YER || 50));
const KURAIMI_POS_NUMBER = String(process.env.KURAIMI_POS_NUMBER || "2220170").trim();
const KURAIMI_POS_NAME = String(process.env.KURAIMI_POS_NAME || "متجر لونكس").trim();
const KURAIMI_BANK_ACCOUNT = String(process.env.KURAIMI_BANK_ACCOUNT || process.env.KURAIMI_ACCOUNT_ID || "3068499525").trim();
const KURAIMI_BANK_NAME = String(process.env.KURAIMI_BANK_NAME || process.env.KURAIMI_ACCOUNT_NAME || "ياسين محمد احمد اليمني").trim();
const KURAIMI_BANK_REGION = String(process.env.KURAIMI_BANK_REGION || "north").trim().toLowerCase() === "south" ? "south" : "north";
const KURAIMI_BANK_YER_PER_USD = Math.max(1, Number(process.env.KURAIMI_BANK_YER_PER_USD || process.env.YER_NORTH_PER_USD || 540));
const YER_SOUTH_PER_USD = Math.max(1, Number(process.env.YER_SOUTH_PER_USD || process.env.KURAIMI_BANK_SOUTH_YER_PER_USD || 1650));
const BINANCE_PAY_ID = String(process.env.BINANCE_PAY_ID || process.env.BINANCE_ACCOUNT_ID || "979688758").trim();
const BINANCE_ACCOUNT_NAME = String(process.env.BINANCE_ACCOUNT_NAME || "Yassin AL yemeni").trim();
const BINANCE_API_KEY = String(
  process.env.BINANCE_API_KEY ||
  process.env.BINANCE_KEY ||
  process.env.BINANCE_PAY_API_KEY ||
  ""
).trim();
const BINANCE_API_SECRET = String(
  process.env.BINANCE_API_SECRET ||
  process.env.BINANCE_SECRET_KEY ||
  process.env.BINANCE_SECRET ||
  process.env.BINANCE_PAY_SECRET ||
  ""
).trim();
const BINANCE_API_URL = String(process.env.BINANCE_API_URL || "https://api.binance.com").trim().replace(/\/+$/, "");
const BINANCE_PROXY_URL = String(process.env.BINANCE_PROXY_URL || "").trim();
const GMAIL_IMAP_USER = String(process.env.GMAIL_IMAP_USER || "").trim();
const GMAIL_IMAP_APP_PASSWORD = String(process.env.GMAIL_IMAP_APP_PASSWORD || "").trim();
const BINANCE_EMAIL_FROM = String(process.env.BINANCE_EMAIL_FROM || "do-not-reply@directmail.binance.com").trim().toLowerCase();
function parseChannelId(envVal, defaultVal = null) {
  const str = String(envVal !== undefined && envVal !== null ? envVal : (defaultVal || "")).trim();
  if (!str || str === "-1000000000000" || str === "0" || str === "null" || str === "undefined") {
    return null;
  }
  const num = Number(str);
  return Number.isFinite(num) ? num : null;
}

function parseChannelTarget(envVal, defaultVal = null) {
  const str = String(envVal !== undefined && envVal !== null ? envVal : (defaultVal || "")).trim();
  if (!str || str === "-1000000000000" || str === "0" || str === "null" || str === "undefined") {
    return null;
  }
  if (str.startsWith("@")) {
    return `@${str.slice(1).replace(/[/?].*$/, "").trim()}`;
  }
  if (/^(https?:\/\/)?(www\.)?(t\.me|telegram\.me)\//i.test(str)) {
    const handle = str
      .replace(/^(https?:\/\/)?(www\.)?(t\.me|telegram\.me)\//i, "")
      .replace(/[/?].*$/, "")
      .replace(/^@/, "")
      .trim();
    if (!handle || handle.startsWith("+") || handle.toLowerCase() === "joinchat") {
      return null;
    }
    return `@${handle}`;
  }
  if (/^-?\d+$/.test(str)) {
    // Supergroup/channel IDs missing -100 prefix
    if (!str.startsWith("-") && str.length >= 9) {
      return Number(`-100${str}`);
    }
    const num = Number(str);
    return Number.isFinite(num) ? num : str;
  }
  // Bare channel username without '@' (e.g. TopSiMMM)
  if (/^[a-zA-Z][a-zA-Z0-9_]{3,}$/.test(str)) {
    return `@${str}`;
  }
  return str;
}

const LOG_CHANNEL_ID = parseChannelId(process.env.LOG_CHANNEL_ID, null);
const ACTIVATIONS_CHANNEL_ID = parseChannelTarget(process.env.ACTIVATIONS_CHANNEL_ID, "@TopSiMMM");
const OFFICIAL_CHANNEL_ID = parseChannelTarget(process.env.OFFICIAL_CHANNEL_ID, "@TopSIMcom");
const INSTRUCTIONS_CHANNEL_ID = parseChannelTarget(process.env.INSTRUCTIONS_CHANNEL_ID, "@TOPSIMN");
const PRO_ACCOUNTS_CHANNEL_ID = parseChannelId(process.env.PRO_ACCOUNTS_CHANNEL_ID, null);
const ADMIN_CHANNEL_ID = parseChannelTarget(process.env.ADMIN_CHANNEL_ID, PRO_ACCOUNTS_CHANNEL_ID);
const PAYMENTS_CHANNEL_ID = parseChannelTarget(process.env.PAYMENTS_CHANNEL_ID, "@TobSIM");
const BACKUP_CHANNEL_ID = parseChannelTarget(process.env.BACKUP_CHANNEL_ID, null);

function resolveSupportUsername(rawVal, fallback = "Yas_in7") {
  const cleaned = String(rawVal || "")
    .trim()
    .replace(/^https?:\/\/(www\.)?(t\.me|telegram\.me)\//i, "")
    .replace(/^@+/, "")
    .replace(/[/?#].*$/, "")
    .trim();
  return /^[a-zA-Z0-9_]{3,64}$/.test(cleaned) ? cleaned : fallback;
}

const SUPPORT_USERNAME = resolveSupportUsername(
  process.env.SUPPORT_USERNAME || process.env.SUPPORT_URL || process.env.ADMIN_USERNAME,
  "Yas_in7"
);
const SUPPORT_URL = `https://t.me/${SUPPORT_USERNAME}`;

function isAdminUser(userId) {
  const num = Number(userId);
  if (!Number.isFinite(num) || num <= 0) return false;
  return adminIds.includes(num);
}

const DATA_DIR = String(process.env.DATA_DIR || "").trim()
  ? path.resolve(String(process.env.DATA_DIR).trim())
  : path.join(__dirname, "..", "..", "data");

module.exports = {
  ADMIN_ID,
  ADMIN_IDS: adminIds,
  isAdminUser,
  BOT_TOKEN,
  CRYPTO_PAY_TOKEN,
  CRYPTOMUS_MERCHANT_ID,
  CRYPTOMUS_API_KEY,
  USD_TO_RUB_RATE,
  PUBLIC_BASE_URL,
  getRuntimePublicBaseUrl,
  TELEGRAM_WEBAPP_URL,
  API_DOCS_URL,
  TGSTOREX_API_URL,
  TGSTOREX_API_V1_URL,
  TGSTOREX_API_KEY,
  TGSTOREX_CURRENCY,
  TGSTOREX_AUTH_MODE,
  TGSTOREX_PROFIT_MARGIN_PERCENT,
  TGLION_API_URL,
  TGLION_API_KEY,
  TGLION_USER_ID,
  TGLION_NAME,
  TGLION_CURRENCY,
  WSNUMX_API_URL,
  WSNUMX_API_KEY,
  WSNUMX_NAME,
  WSNUMX_CURRENCY,
  SMS_WEBHOOK_TOKEN,
  JEEB_ACCOUNT_ID,
  JEEB_ALT_ACCOUNT_ID,
  JEEB_ACCOUNT_NAME,
  JEEB_YER_PER_USD,
  JEEB_MIN_YER,
  KURAIMI_POS_NUMBER,
  KURAIMI_POS_NAME,
  KURAIMI_BANK_ACCOUNT,
  KURAIMI_BANK_NAME,
  KURAIMI_BANK_REGION,
  KURAIMI_BANK_YER_PER_USD,
  YER_SOUTH_PER_USD,
  BINANCE_PAY_ID,
  BINANCE_ACCOUNT_NAME,
  BINANCE_API_KEY,
  BINANCE_API_SECRET,
  BINANCE_API_URL,
  BINANCE_PROXY_URL,
  GMAIL_IMAP_USER,
  GMAIL_IMAP_APP_PASSWORD,
  BINANCE_EMAIL_FROM,
  LOG_CHANNEL_ID,
  ACTIVATIONS_CHANNEL_ID,
  OFFICIAL_CHANNEL_ID,
  INSTRUCTIONS_CHANNEL_ID,
  PRO_ACCOUNTS_CHANNEL_ID,
  ADMIN_CHANNEL_ID,
  PAYMENTS_CHANNEL_ID,
  BACKUP_CHANNEL_ID,
  SUPPORT_USERNAME,
  SUPPORT_URL,
  DATA_DIR: DATA_DIR,
  USERS_DB_PATH: path.join(DATA_DIR, "users.json"),
  CONFIG_DB_PATH: path.join(DATA_DIR, "config.json"),
  TRANSACTIONS_DB_PATH: path.join(DATA_DIR, "transactions.json"),
  STATES_DB_PATH: path.join(DATA_DIR, "states.json"),
  STORE_DB_PATH: path.join(DATA_DIR, "store.json"),
  BOT_ERRORS_PATH: path.join(DATA_DIR, "bot-errors.json"),
  PAYMENTS_ARCHIVE_PATH: path.join(DATA_DIR, "payments_archive.json"),
  ACCOUNTING_LEDGER_PATH: path.join(DATA_DIR, "accounting_ledger.json"),
  USERS_EXPORT_PATH: path.join(__dirname, "..", "..", "runtime", "users-export.txt"),
};
