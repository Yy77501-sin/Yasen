const crypto = require("crypto");
const { ImapFlow } = require("imapflow");
const { logBotError } = require("./errorLogger");
const { safeTelegramCall } = require("./telegramSafe");
const { getUserLang } = require("../locales");
const {
  ADMIN_ID,
  BOT_TOKEN,
  GMAIL_IMAP_USER,
  GMAIL_IMAP_APP_PASSWORD,
  BINANCE_EMAIL_FROM,
  SMS_WEBHOOK_TOKEN,
} = require("../config");
const {
  escapeHtml,
  RUB_PER_USD,
  getUserDisplayCurrency,
  formatUsdInCurrency,
  formatUserBalance,
} = require("../utils/formatters");
const { localToRub, notifyTopupChannel, getGatewayMethodConfig } = require("./topupService");

const USER_GATEWAY_ATTEMPTS = new Map();
const USER_UNMATCHED_VERIFY_ATTEMPTS = new Map();
const MAX_ATTEMPTS_PER_WINDOW = 4;
const ATTEMPT_WINDOW_MS = 20 * 60 * 1000;
const AUTO_MATCH_WINDOW_MS = Math.max(5, Number(process.env.JEEB_MATCH_WINDOW_MINUTES || 120)) * 60 * 1000;

function recordUnmatchedVerifyAttempt(userId) {
  const key = String(userId || "");
  if (!key || key === "0") return 0;
  const now = Date.now();
  const prev = (USER_UNMATCHED_VERIFY_ATTEMPTS.get(key) || []).filter((ts) => now - ts <= ATTEMPT_WINDOW_MS);
  prev.push(now);
  USER_UNMATCHED_VERIFY_ATTEMPTS.set(key, prev);
  return prev.length;
}

function clearUnmatchedVerifyAttempts(userId) {
  USER_UNMATCHED_VERIFY_ATTEMPTS.delete(String(userId || ""));
}

function recordUserGatewayAttempt(userId) {
  const key = String(userId || "");
  const now = Date.now();
  const prev = (USER_GATEWAY_ATTEMPTS.get(key) || []).filter((ts) => now - ts <= ATTEMPT_WINDOW_MS);
  prev.push(now);
  USER_GATEWAY_ATTEMPTS.set(key, prev);
  return prev.length;
}

function isGatewayUserRateLimited(userId) {
  const key = String(userId || "");
  const now = Date.now();
  const recent = (USER_GATEWAY_ATTEMPTS.get(key) || []).filter((ts) => now - ts <= ATTEMPT_WINDOW_MS);
  USER_GATEWAY_ATTEMPTS.set(key, recent);
  return recent.length >= MAX_ATTEMPTS_PER_WINDOW;
}

function validateTelegramWebAppInitData(initDataRaw, botToken = BOT_TOKEN) {
  const raw = String(initDataRaw || "").trim();
  const token = String(botToken || process.env.BOT_TOKEN || "").trim();
  if (!raw || !token) return { ok: false, reason: "missing_init_data" };

  try {
    const params = new URLSearchParams(raw);
    const hash = String(params.get("hash") || "").trim().toLowerCase();
    if (!hash || !/^[a-f0-9]{64}$/.test(hash)) {
      return { ok: false, reason: "missing_hash" };
    }

    const authDate = Number(params.get("auth_date") || 0);
    const nowSec = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(authDate) || authDate <= 0 || authDate > nowSec + 300 || (nowSec - authDate) > 86400) {
      return { ok: false, reason: "expired_init_data" };
    }

    const pairs = [];
    for (const [k, v] of params.entries()) {
      if (k === "hash") continue;
      pairs.push(`${k}=${v}`);
    }
    pairs.sort();
    const dataCheckString = pairs.join("\n");

    const secretKey = crypto.createHmac("sha256", "WebAppData").update(token).digest();
    const expectedHash = crypto.createHmac("sha256", secretKey).update(dataCheckString).digest("hex");

    const a = Buffer.from(hash, "hex");
    const b = Buffer.from(expectedHash, "hex");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { ok: false, reason: "invalid_signature" };
    }

    const userRaw = params.get("user");
    const user = userRaw ? JSON.parse(userRaw) : null;
    if (!user || !Number.isFinite(Number(user.id)) || Number(user.id) <= 0) {
      return { ok: false, reason: "missing_user" };
    }

    return { ok: true, user };
  } catch (_) {
    return { ok: false, reason: "malformed_init_data" };
  }
}

function normalizeMethod(method) {
  const v = String(method || "").trim().toLowerCase();
  if (["binance", "crypto_binance", "crypto-binance", "binance_deposit", "binance_spot", "jeeb", "jaib", "vodafone", "kuraimi_pos", "kuraimi_bank", "kuraimi", "hasib"].includes(v)) {
    if (v === "jaib") return "jeeb";
    if (v === "kuraimi" || v === "hasib") return "kuraimi_pos";
    if (v === "crypto-binance" || v === "binance_deposit" || v === "binance_spot") return "crypto_binance";
    return v;
  }
  return "";
}

function isKuraimiMethod(method) {
  const m = normalizeMethod(method);
  return m === "kuraimi_pos" || m === "kuraimi_bank";
}

function isUsdGatewayMethod(method) {
  const m = normalizeMethod(method);
  return m === "binance" || m === "crypto_binance";
}

function isYerGatewayMethod(method) {
  const m = normalizeMethod(method);
  return m === "jeeb" || m === "kuraimi_pos" || m === "kuraimi_bank";
}

function normalizeArabicDigitsAndText(input) {
  let out = String(input || "")
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "")
    .replace(/\u066b/g, ".")
    .replace(/\u066c/g, ",")
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/ـ+/g, "");
  while (/(\d),(\d{3})(?!\d)/.test(out)) {
    out = out.replace(/(\d),(\d{3})(?!\d)/g, "$1$2");
  }
  return out;
}

function normalizeGluedPaymentText(input) {
  let out = normalizeArabicDigitsAndText(input);
  // Insert space between digits and directly glued currency tokens (e.g. "1000.0YER" -> "1000.0 YER")
  out = out.replace(/(\d)(YER|SAR|USD|USDT|EGP|RUB|RY|ريال|ر\.?\s*ي|ر\.?\s*س)(?![A-Za-z])/gi, "$1 $2");
  // Insert space between currency tokens and directly glued Arabic labels (e.g. "YERمن:" -> "YER من:")
  out = out.replace(/(YER|SAR|USD|USDT|EGP|RUB|RY|ريال|ر\.?\s*ي|ر\.?\s*س|دولار|جنيه)(?=[\u0600-\u06FF])/gi, "$1 ");
  // Insert space before directly glued Arabic labels (e.g. "محمدالمرجع:" -> "محمد المرجع:")
  out = out.replace(/([^\s])(المرجع\s*:?|رقم\s*(?:المرجع|العملية|الحوالة|السند|الايصال|الإيصال|الايداع|الإيداع)|المبلغ\s*:?|بمبلغ|الرصيد\s*:?|رصيدك)/g, "$1 $2");
  out = out.replace(/(\d)(من\s*:)/g, "$1 $2");
  // Insert space between Arabic label and directly glued digits (e.g. "مبلغ1000.0" -> "مبلغ 1000.0")
  out = out.replace(/(مبلغ|بمبلغ|المرجع|مرجع|رصيد|حساب|رقم)(?=\d)/g, "$1 ");
  return out.replace(/\s+/g, " ").trim();
}

function normalizeTxId(value) {
  return normalizeArabicDigitsAndText(value)
    .trim()
    .replace(/^[#:\s]+/, "")
    .replace(/\s+/g, "")
    .toLowerCase();
}

function normalizePhoneOrAlt(value) {
  let cleaned = normalizeArabicDigitsAndText(value)
    .trim()
    .replace(/^[#:\s+()\-]+/, "")
    .replace(/[\s\-()+]/g, "")
    .toLowerCase();

  // Normalize Yemeni phone formats (+967 / 00967 / 967 / 07...) to canonical 9-digit 7XXXXXXXX
  if (/^(?:00)?967(7[01378]\d{7})$/.test(cleaned)) {
    cleaned = cleaned.replace(/^(?:00)?967/, "");
  } else if (/^0(7[01378]\d{7})$/.test(cleaned)) {
    cleaned = cleaned.slice(1);
  }
  return cleaned;
}

function parseNumber(raw) {
  const cleaned = normalizeArabicDigitsAndText(raw).replace(/,/g, ".");
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function sha256Buffer(value) {
  return crypto.createHash("sha256").update(String(value || ""), "utf8").digest();
}

function constantTimeEquals(a, b) {
  const left = String(a || "").trim();
  const right = String(b || "").trim();
  if (!left || !right) return false;
  return crypto.timingSafeEqual(sha256Buffer(left), sha256Buffer(right));
}

function detectCurrencyFromText(rawText, defaultCurrency = "YER") {
  const text = normalizeArabicDigitsAndText(rawText).toLowerCase();
  if (/\b(?:usd|usdt)\b|\$|دولار/.test(text)) return "USD";
  if (/\b(?:sar|sr)\b|ريال\s*سعودي|ر\.?\s*س/.test(text)) return "SAR";
  if (/\b(?:egp|le)\b|جنيه|ج\.?\s*م/.test(text)) return "EGP";
  if (/\b(?:yer|ry)\b|ريال\s*يمني|ر\.?\s*ي|ريال/.test(text)) return "YER";
  return String(defaultCurrency || "YER").toUpperCase();
}

function escapeRegexLiteral(str) {
  return String(str || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getIgnoredReceiverAccounts(appStore = null, extra = []) {
  const out = new Set();
  const pushAcc = (val) => {
    const clean = normalizeArabicDigitsAndText(String(val || "")).trim();
    if (clean && clean.length >= 4 && !/^(?:123456789|777000111|000000000)$/.test(clean)) {
      out.add(clean);
      const norm = normalizePhoneOrAlt(clean);
      if (norm && norm.length >= 4) out.add(norm);
    }
  };
  if (Array.isArray(extra)) extra.forEach(pushAcc);
  if (appStore) {
    if (typeof appStore.getJeebSettings === "function") {
      const jeebCfg = appStore.getJeebSettings();
      pushAcc(jeebCfg?.accountId);
      pushAcc(jeebCfg?.altAccountId);
    }
    if (typeof appStore.getKuraimiSettings === "function") {
      pushAcc(appStore.getKuraimiSettings()?.accountId);
    }
    if (typeof appStore.getKuraimiBankSettings === "function") {
      pushAcc(appStore.getKuraimiBankSettings()?.accountId);
    }
    if (typeof appStore.getBinanceSettings === "function") {
      pushAcc(appStore.getBinanceSettings()?.accountId);
    }
  }
  pushAcc(process.env.JEEB_ACCOUNT_ID);
  pushAcc(process.env.JEEB_ALT_ACCOUNT_ID);
  pushAcc(process.env.KURAIMI_POS_NUMBER || process.env.KURAIMI_ACCOUNT_ID);
  pushAcc(process.env.KURAIMI_BANK_ACCOUNT);
  return [...out];
}

function stripIgnoredAccounts(raw, ignoredAccounts = []) {
  let out = String(raw || "");
  for (const acc of ignoredAccounts || []) {
    const clean = String(acc || "").trim();
    if (!clean || clean.length < 4) continue;
    const re = new RegExp(`(?<![A-Za-z0-9])${escapeRegexLiteral(clean)}(?![A-Za-z0-9])`, "gi");
    out = out.replace(re, " ");
  }
  return out;
}

function isNonIncomingPaymentMessage(rawText) {
  const text = normalizeArabicDigitsAndText(rawText).toLowerCase();
  // Block OTP / login verification messages completely
  if (
    /رمز\s*(?:التحقق|الدخول|التاكيد|التأكيد|الامان|الأمان|otp)|كود\s*(?:التحقق|الدخول)|كلمة\s*المرور\s*المؤقتة|لا\s*تشارك\s*(?:الرمز|الكود)|verification\s*code|one[\s-]*time\s*password|\botp\b/.test(text)
  ) {
    return { skip: true, reason: "otp_message" };
  }

  const hasIncoming =
    /(?:^|\s)(?:أودع|اودع)\s*[\/:\s]|\bاضيف\b|\bأضيف\b|حول\s*لك|حوّل\s*لك|قام\s+\S.*?\s*بتحويل|حوالة\s*مالية|إشعار\s*تحويل|اشعار\s*تحويل|تم\s*الدفع\s*(?:لك|إليك|اليك|لحسابك|إلى\s*حسابك|الى\s*حسابك|لمحفظتك|إلى\s*محفظتك)|تم\s*(?:استلام|إيداع|ايداع|تحصيل|اضافة|إضافة|قيد|توريد|تغذية|شحن)|تم\s*(?:تحويل|ارسال|إرسال).*?(?:إليك|اليك|لحسابك|إلى\s*حسابك|الى\s*حسابك|لحسابكم|إلى\s*محفظتك|الى\s*محفظتك|لمحفظتك|في\s*محفظتك)|تحويل\s*(?:مشترك|وارد|لحسابك|إلى\s*حسابك|الى\s*حسابك|إلى\s*محفظتك|الى\s*محفظتك)|حوالة\s*(?:واردة|مشترك|مستلمة)|إشعار\s*(?:ايداع|إيداع|تغذية|استلام)|اشعار\s*(?:ايداع|تغذية|استلام)|(?:ايداع|إيداع)\s*نقدي|قيد\s*مبلغ|وصل(?:ت|ك|تك)?\s*(?:حوالة|دفعة|مبلغ)|استلام\s*(?:حوالة|مبلغ|دفعة)|استلمت\s*(?:مبلغ|حوالة|دفعة)?|أضيف\s*(?:لحسابك|إلى\s*حسابك|الى\s*حسابك|لحسابكم|لمحفظتك)|اضيف\s*(?:لحسابك|إلى\s*حسابك|الى\s*حسابك|لحسابكم|لمحفظتك)|رصيد\s*مضاف|received|credited|deposit|incoming/.test(text);
  const hasOutgoing =
    /تم\s*(?:خصم|ارسال|إرسال|الدفع\s*ل|سحب|شراء)|حوالة\s*صادرة|سحب\s*نقدي|دفع\s*فاتورة|تسديد\s*فاتورة|مبلغ\s*مخصوم|deducted|debited|sent\s*to|paid\s*to|withdrawn/.test(text);

  if (hasOutgoing && !hasIncoming) {
    return { skip: true, reason: "outgoing_transaction" };
  }

  return { skip: false, reason: "", hasIncoming };
}

function maskCommonNonSenderParts(raw, options = {}) {
  let out = stripIgnoredAccounts(raw, options.ignoredAccounts || []);
  return out
    // Receiver's own account (e.g. "لحسابكم رقم 123456" / "إلى حسابك 77000111" / "إلى محفظتك 3093092")
    .replace(/(?:لحسابكم|لحسابك|إلى\s*حسابك|الى\s*حسابك|في\s*حسابك|إلى\s*الحساب|الى\s*الحساب|حساب\s*المستلم|إلى\s*محفظتك|الى\s*محفظتك|في\s*محفظتك|لمحفظتك)(?:\s*رقم)?\s*[:#\-]?\s*[A-Za-z0-9\-_]{3,20}/gi, " ")
    // Current/remaining/new balance snippets (e.g. "رص:200.05ر.ي", "رصيدك الحالي 1500 ريال", "الرصيد الجديد 2500 ريال")
    .replace(/(?:اصبح\s*رصيدك|أصبح\s*رصيدك|رص(?:\.|يدكم|يدك|يد)?(?:\s*(?:محفظتك|محفظتكم|المحفظة|الحساب|الحالي|المتبقي|الجديد|المتوفر))?|الرصيد(?:\s*(?:الحالي|المتبقي|الجديد|المتوفر|السابق))?|المتبقي|new\s*balance|current\s*balance|available\s*balance|balance)\s*[:#\-]?\s*\d+(?:\.\d{1,2})?\s*(?:ريال(?:\s*يمني|\s*سعودي)?|ر\.?\s*[يس]|yer|ry|usd|sar|egp|جنيه|\$)?/gi, " ")
    // Explicit labeled amounts (even without currency unit!) so "بمبلغ 300" is never mistaken for sender ID
    .replace(/(?:اضيف|أضيف|رصيد\s*مضاف|مبلغ\s*الحوالة|المبلغ\s*المحول|تم\s*(?:استلام|إيداع|ايداع|إضافة|اضافة|قيد|توريد|تغذية|تحويل)(?:\s*(?:مبلغ|المبلغ))?|بمبلغ|مبلغ|المبلغ|استلمت|amount|received|credited)\s*[:#\-]?\s*\d+(?:\.\d{1,2})?\s*(?:ريال(?:\s*يمني|\s*سعودي)?|ر\.?\s*[يس]|yer|ry|usd|sar|egp|جنيه|\$)?/gi, " ")
    // Any remaining number paired directly with a currency unit
    .replace(/\b\d+(?:\.\d{1,2})?\s*(?:ريال(?:\s*يمني|\s*سعودي)?|ر\.?\s*[يس]|yer|ry|usd|sar|egp|جنيه)\b/gi, " ")
    // Dates & timestamps
    .replace(/\b\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2}\b/g, " ")
    .replace(/\b\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}\b/g, " ")
    .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, " ");
}

function normalizeArabicName(value) {
  return normalizeArabicDigitsAndText(value)
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[\/\-_.,:;()]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function isSenderNameInput(value) {
  const raw = String(value || "").trim();
  if (!raw) return false;
  return /[\u0600-\u06FFa-zA-Z]{2,}/.test(raw) && raw.split(/\s+/).filter(Boolean).length >= 2 && !/\d{5,}/.test(raw);
}

function isSenderNameMatch(expectedName, actualName) {
  const exp = normalizeArabicName(expectedName);
  const act = normalizeArabicName(actualName);
  if (!exp || !act) return false;
  const expTokens = exp.split(" ").filter((t) => t.length >= 2);
  const actTokens = act.split(" ").filter((t) => t.length >= 2);
  if (expTokens.length < 2 || actTokens.length < 2) return false;
  if (exp === act) return true;
  const actSet = new Set(actTokens);
  const expSet = new Set(expTokens);
  return expTokens.every((t) => actSet.has(t)) || actTokens.every((t) => expSet.has(t));
}

function extractSenderName(text) {
  const raw = normalizeGluedPaymentText(text);
  // Real Kuraimi Bank deposit SMS: "أودع/ياسين محمد احمد علي اليمني لحسابك مبلغ 33000 رصيدك 33022.6 YER"
  const kuraimiDepositMatch = raw.match(/(?:أودع|اودع)\s*[\/:\-]\s*([^\n\r|]{2,80}?)(?=\s+(?:لحسابك|لحسابكم|في\s*حسابك|إلى\s*حسابك|الى\s*حسابك|مبلغ|بمبلغ|المبلغ))/i);
  if (kuraimiDepositMatch && kuraimiDepositMatch[1]) {
    const cleaned = kuraimiDepositMatch[1].replace(/\s+/g, " ").trim();
    if (cleaned && !/^\d+$/.test(cleaned)) return cleaned;
  }
  const m = raw.match(/(?:من|المرسل|from)\s*:\s*([^\n\r|]{2,60}?)(?=\s*(?:المرجع|مرجع|رقم\s*(?:المرجع|العملية|الحوالة|السند|الايصال|الإيصال)|بتاريخ|التاريخ|رصيدك|الرصيد|\bref\b|\btx\b|$|\|))/i);
  if (!m || !m[1]) return "";
  const cleaned = m[1].replace(/\s+/g, " ").trim();
  if (/^\d+$/.test(cleaned)) return "";
  return cleaned;
}

function extractSenderMask(text, options = {}) {
  const raw = normalizeArabicDigitsAndText(text);
  const masked = maskCommonNonSenderParts(raw, options);
  const m = masked.match(/\b((?:(?:\+|00)?967|0)?(?:7\d[*xX•]{2,6}\d{2,4}|[*xX•]{3,6}\d{3,5}))\b/);
  if (!m || !m[1]) return "";
  let cleaned = m[1].replace(/^(?:\+|00)?967/, "").replace(/^0(?=7)/, "").replace(/[xX•]/g, "*");
  const visibleCount = cleaned.replace(/\*/g, "").length;
  return visibleCount >= 3 ? cleaned : "";
}

function extractSenderPhoneOrAlt(text, options = {}) {
  const raw = normalizeGluedPaymentText(text);
  const masked = maskCommonNonSenderParts(raw, options)
    // Also strip explicit Transaction Reference numbers before scanning sender phone/alt
    .replace(/(?:رقم\s*(?:العملية|المرجع|الحوالة|السند|الايصال|الإيصال|الايداع|الإيداع|المعاملة)|(?:المرجع|مرجع|رقم\s*التوثيق|معرف\s*العملية)|trx?\s*id|tx\s*id|transaction\s*(?:id|no|number|#)?|ref(?:erence)?(?:\s*(?:id|no|number|#))?|receipt(?:\s*(?:id|no|number))?|operation\s*(?:id|no)?)\s*[:#\-=\s]*[A-Za-z0-9\-_]{3,31}/gi, " ");

  const ignoredSet = new Set((options.ignoredAccounts || []).map((v) => String(v || "").toLowerCase()));
  const acceptCandidate = (cand) => {
    const norm = normalizePhoneOrAlt(cand);
    if (!norm || norm.length < 4 || ignoredSet.has(norm)) return "";
    return norm;
  };

  // 1. Explicitly labeled Alternative Number / Sender Phone (highest confidence for Alt Numbers)
  const altMatch = masked.match(
    /(?:الرقم\s*البديل|رقم\s*(?:البديل|الجوال|الهاتف|الموبايل|المرسل)|بديل|جوال\s*المرسل)\s*[:#\-=\s]*([A-Za-z0-9]{4,16})\b/i
  );
  if (altMatch && altMatch[1]) {
    const ok = acceptCandidate(altMatch[1]);
    if (ok) return ok;
  }

  // 2. Standard 9-digit Yemeni mobile anywhere (with optional +967 / 00967 / 0 prefix)
  const yemenMatches = [...masked.matchAll(/(?:(?:\+|00)?967[\s\-]?|0)?(7[01378]\d{7})\b/g)];
  for (const ym of yemenMatches) {
    const ok = acceptCandidate(ym[1]);
    if (ok) return ok;
  }

  // 3. Labeled sender clause ("من الاسم 123456" / "من حساب 123456" / "من الرقم 123456" / "من قبل 123456" / "من محفظة 123456")
  const labeledMatch = masked.match(
    /(?:من\s*(?:الرقم|رقم|حساب|محفظة|قبل)|المرسل|من)\s*[:#\-]?\s*(?:[^\d\n]{0,65}?)\b([A-Za-z0-9]{4,16})\b/i
  );
  if (labeledMatch && labeledMatch[1] && !/^(?:jaib|jeeb|yer|ry|usd|sar|from|account)$/i.test(labeledMatch[1])) {
    const ok = acceptCandidate(labeledMatch[1]);
    if (ok) return ok;
  }

  // 4. Fallback: standalone 4-15 char numeric identifier left after stripping amounts/balances/dates/txIds/ignoredAccounts
  const tailMatches = [...masked.matchAll(/\b([0-9]{4,15})\b/g)];
  for (const tm of tailMatches) {
    const ok = acceptCandidate(tm[1]);
    if (ok) return ok;
  }

  return "";
}

function extractTxId(text, options = {}) {
  const raw = stripIgnoredAccounts(normalizeGluedPaymentText(text), options.ignoredAccounts || []);
  const labeledPatterns = [
    /(?:رقم\s*(?:العملية|المرجع|الحوالة|السند|الايصال|الإيصال|الايداع|الإيداع|المعاملة)|(?:المرجع|مرجع|رقم\s*التوثيق|معرف\s*العملية)|trx?\s*id|tx\s*id|transaction\s*(?:id|no|number|#)?|ref(?:erence)?(?:\s*(?:id|no|number|#))?|receipt(?:\s*(?:id|no|number))?|operation\s*(?:id|no)?)\s*[:#\-=\s]*([A-Za-z0-9][A-Za-z0-9\-_]{3,31})/i,
    /\bref[:#\-]([A-Za-z0-9\-_]{4,31})\b/i,
  ];
  for (const p of labeledPatterns) {
    const m = raw.match(p);
    if (m && m[1]) {
      const candidate = m[1].trim();
      if (!/^(?:yer|usd|sar|egp|rub|ry|jaib|jeeb)$/i.test(candidate)) {
        return { txId: candidate, explicit: true };
      }
    }
  }

  if (options.explicitOnly) {
    return { txId: "", explicit: false };
  }

  // Fallback for English/compact alerts without explicit labels:
  // Strip receiver account, alt number, balances (رص:...), timestamps, dates, currency amounts, and "من ... <phone>" before fallback scan.
  const cleaned = maskCommonNonSenderParts(raw, options)
    .replace(/(?:الرقم\s*البديل|رقم\s*(?:البديل|الجوال|الهاتف|الموبايل|المرسل)|بديل)\s*[:#\-=\s]*[A-Za-z0-9]{3,16}/gi, " ")
    .replace(/من\s*(?:الرقم|رقم|حساب|قبل)?\s*[:#\-]?\s*(?:(?:\+|00)?967[\s\-]?|0)?7[01378]\d{7}\b/g, " ");

  const fallbackMatches = cleaned.match(/\b([A-Za-z]{2,}[0-9]{3,}|[A-Za-z0-9]+-[A-Za-z0-9\-]{2,}|[0-9]{5,18})\b/g) || [];
  for (const cand of fallbackMatches) {
    // Skip standard 9-digit Yemeni mobile numbers (77/78/71/73/70...) unless explicitly labeled above
    if (/^7[01378]\d{7}$/.test(cand)) continue;
    if (/^9677[01378]\d{7}$/.test(cand)) continue;
    return { txId: cand, explicit: false };
  }

  return { txId: "", explicit: false };
}

function extractAmount(text, options = {}) {
  const raw = stripIgnoredAccounts(normalizeGluedPaymentText(text), options.ignoredAccounts || []);
  // Mask out balance snippets, receiver account, sender alt/phone labels, dates, and tx references
  const masked = raw
    .replace(/(?:لحسابكم|لحسابك|إلى\s*حسابك|الى\s*حسابك|في\s*حسابك|إلى\s*محفظتك|الى\s*محفظتك|في\s*محفظتك|لمحفظتك)(?:\s*رقم)?\s*[:#\-]?\s*[A-Za-z0-9\-_]{3,20}/gi, " ")
    .replace(/(?:اصبح\s*رصيدك|أصبح\s*رصيدك|رص(?:\.|يدكم|يدك|يد)?(?:\s*(?:محفظتك|محفظتكم|المحفظة|الحساب|الحالي|المتبقي|الجديد|المتوفر))?|الرصيد(?:\s*(?:الحالي|المتبقي|الجديد|المتوفر|السابق))?|المتبقي|new\s*balance|current\s*balance|available\s*balance|balance)\s*[:#\-]?\s*\d+(?:\.\d{1,2})?\s*(?:ريال(?:\s*يمني|\s*سعودي)?|ر\.?\s*[يس]|yer|ry|usd|sar|egp|جنيه|\$)?/gi, " ")
    .replace(/(?:الرقم\s*البديل|رقم\s*(?:البديل|الجوال|الهاتف|الموبايل|المرسل)|بديل)\s*[:#\-=\s]*[A-Za-z0-9]{3,16}/gi, " ")
    .replace(/\b\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2}\b/g, " ")
    .replace(/\b\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}\b/g, " ")
    .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, " ")
    .replace(/(?:رقم\s*(?:العملية|المرجع|الحوالة|السند|الايصال|الإيصال|الهاتف|المرسل)|المرجع|مرجع|tx\s*id|trx|ref(?:erence)?)\s*[:#\-=\s]*[A-Za-z0-9\-_]+/gi, " ");

  // Priority 1: Explicitly labeled deposit / transfer amount phrase (supports "تم إيداع مبلغ 1000.0 YER")
  const labeledAmountMatch = masked.match(
    /(?:اضيف|أضيف|رصيد\s*مضاف|تحويل\s*مشترك|مبلغ\s*الحوالة|المبلغ\s*المحول|تم\s*(?:استلام|إيداع|ايداع|إضافة|اضافة|قيد|توريد|تغذية|تحويل)(?:\s*(?:مبلغ|المبلغ))?|بمبلغ|مبلغ|المبلغ|استلمت|amount|received|credited)\s*[:#\-]?\s*(\d+(?:\.\d{1,2})?)/i
  );
  if (labeledAmountMatch && labeledAmountMatch[1]) {
    const val = parseNumber(labeledAmountMatch[1]);
    if (val > 0) return val;
  }

  // Priority 2: Number directly paired with a currency unit (handles both "200ر.ي" and "200 ريال")
  const currencyPatterns = [
    /(?:^|[^\d.])(\d+(?:\.\d{1,2})?)\s*(?:ريال(?:\s*يمني|\s*سعودي)?|ر\.?\s*[يس]|yer|ry|egp|جنيه|ج\.?\s*م|usd|usdt|sar|\$)/i,
    /(?:ريال(?:\s*يمني|\s*سعودي)?|ر\.?\s*[يس]|yer|ry|usd|usdt|sar|egp|\$)\s*[:\-]?\s*(\d+(?:\.\d{1,2})?)/i,
  ];
  for (const p of currencyPatterns) {
    const m = masked.match(p);
    if (m && m[1]) {
      const val = parseNumber(m[1]);
      if (val > 0) return val;
    }
  }

  // Priority 3: Safe fallback excluding phone numbers and long reference integers
  const nums = [...masked.matchAll(/(?:^|[^\d.])(\d+(?:\.\d{1,2})?)(?=[^\d.]|$)/g)]
    .map((m) => m[1])
    .filter((str) => !/^7[01378]\d{7}$/.test(str) && str.length <= 7)
    .map(parseNumber)
    .filter((n) => n > 0 && n <= 10000000);

  return nums.length ? nums[0] : 0;
}

function collectMacroDroidTextParts(payload = {}) {
  return [
    payload?.title,
    payload?.not_title,
    payload?.text,
    payload?.not_text,
    payload?.not_body,
    payload?.bigText,
    payload?.big_text,
    payload?.not_big_text,
    payload?.notification,
    payload?.notification_text,
    payload?.notif,
    payload?.not_ticker,
    payload?.ticker,
    payload?.subtext,
    payload?.sms,
    payload?.sms_body,
    payload?.sms_text,
    payload?.sms_message,
    payload?.body,
    payload?.content,
    payload?.msg,
    payload?.message,
  ]
    .filter(Boolean)
    .map((v) => String(v).replace(/\{[a-z0-9_]+\}/gi, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

function detectMethodFromSms(payload) {
  const explicit = normalizeMethod(payload?.method);
  if (explicit) return explicit;

  const hay = normalizeArabicDigitsAndText(
    [
      payload?.sender,
      payload?.sms_number,
      payload?.app,
      payload?.app_name,
      payload?.appName,
      payload?.not_app_name,
      payload?.package,
      payload?.package_name,
      payload?.appPackage,
      payload?.channel,
      ...collectMacroDroidTextParts(payload),
    ]
      .filter(Boolean)
      .join(" ")
  ).toLowerCase();

  const defaultM = normalizeMethod(payload?.defaultMethod);
  const kuraimiBankAccHint = String(payload?.kuraimiBankAccountId || "").trim().toLowerCase();
  if (kuraimiBankAccHint && kuraimiBankAccHint.length >= 4 && hay.includes(kuraimiBankAccHint)) {
    return "kuraimi_bank";
  }
  const kuraimiAccHint = String(payload?.kuraimiAccountId || "").trim().toLowerCase();
  if (kuraimiAccHint && kuraimiAccHint.length >= 4 && hay.includes(kuraimiAccHint)) {
    return "kuraimi_pos";
  }
  const jeebAccHint = String(payload?.jeebAccountId || "").trim().toLowerCase();
  if (jeebAccHint && jeebAccHint.length >= 4 && hay.includes(jeebAccHint)) {
    return "jeeb";
  }

  // Real Kuraimi Bank deposit SMS: "أودع/ياسين محمد احمد علي اليمني لحسابك مبلغ 33000 رصيدك 33022.6 YER"
  if (/(?:^|\s)(?:أودع|اودع)\s*[\/:\-]?\s*[^\n\r]{2,80}?لحسابك\s*(?:مبلغ|بمبلغ)?\s*\d+/i.test(hay)) {
    return "kuraimi_bank";
  }

  if (hay.includes("vodafone") || hay.includes("فودافون")) return "vodafone";
  if (
    hay.includes("كريمي") ||
    hay.includes("kuraimi") ||
    hay.includes("حاسب") ||
    hay.includes("hasib") ||
    hay.includes("نقطة مشتريات") ||
    hay.includes("امتياز") ||
    hay.includes("mfloos") ||
    hay.includes("ام فلوس")
  ) {
    if (defaultM === "kuraimi_bank" || defaultM === "kuraimi_pos") {
      return defaultM;
    }
    if (hay.includes("نقطة مشتريات") || hay.includes("مشتريات") || hay.includes("pos")) {
      return "kuraimi_pos";
    }
    if (hay.includes("حساب") || hay.includes("بنك الكريمي") || hay.includes("kuraimi bank")) {
      return "kuraimi_bank";
    }
    return "kuraimi_bank";
  }
  if (
    hay.includes("جيب") ||
    hay.includes("jeeb") ||
    hay.includes("jaib") ||
    hay.includes("com.jaib") ||
    hay.includes("wallet.jaib") ||
    hay.includes("يلا جيب")
  ) {
    return "jeeb";
  }
  if (
    (hay.includes("binance") || hay.includes("باينانس") || hay.includes("com.binance")) &&
    /(?:pay|payment|received|credited|deposit|usdt|usd|استلام|ايداع|إيداع|باينانس)/.test(hay)
  ) {
    return "binance";
  }

  if (defaultM) return defaultM;

  // Signature fallback for glued Kuraimi deposit alerts sent to unified /webhook/sms without bank name
  const normalizedHay = normalizeGluedPaymentText(hay);
  if (
    /تم\s*(?:إيداع|ايداع)\s*مبلغ\s*\d+(?:\.\d{1,2})?\s*(?:yer|sar|usd|ريال|ر\.?\s*ي).*?(?:المرجع|مرجع)\s*[:#\-]?\s*[a-z0-9]{4,}/i.test(normalizedHay)
  ) {
    return "kuraimi_bank";
  }

  return "";
}

function parseGatewaySmsPayload(payload = {}) {
  const method = detectMethodFromSms(payload);
  const combinedText = collectMacroDroidTextParts(payload).join(" | ");
  const ignoredAccounts = Array.isArray(payload?.ignoredAccounts) ? payload.ignoredAccounts : [];

  const explicitTx = String(
    payload?.tx_id || payload?.txId || payload?.reference || payload?.ref || payload?.transaction_id || ""
  ).trim();
  const explicitAmount = parseNumber(payload?.amount || payload?.amount_local || payload?.value || 0);

  const direction = isNonIncomingPaymentMessage(combinedText);
  if (direction.skip && (!explicitTx || explicitAmount <= 0)) {
    return {
      ok: false,
      ignored: true,
      reason: direction.reason,
      method,
      text: combinedText,
    };
  }

  const isPhoneAmountMethod = isYerGatewayMethod(method);
  const normalizedCombined = normalizeGluedPaymentText(combinedText);
  const txParsed = explicitTx
    ? { txId: explicitTx, explicit: true }
    : extractTxId(normalizedCombined, { explicitOnly: method === "jeeb" || method === "kuraimi_bank", ignoredAccounts });
  const txId = txParsed.txId || "";
  const normalizedTxId = normalizeTxId(txId);
  const hasTxId = Boolean(normalizedTxId);
  const hasExplicitTxId = Boolean(txParsed.explicit && normalizedTxId);

  const explicitPhone = String(payload?.sender_phone || payload?.phone || "").trim();
  const senderPhone = explicitPhone ? normalizePhoneOrAlt(explicitPhone) : extractSenderPhoneOrAlt(normalizedCombined, { ignoredAccounts });
  const senderPhoneNormalized = normalizePhoneOrAlt(senderPhone);
  const hasSenderPhone = Boolean(senderPhoneNormalized);
  const senderMask = !hasSenderPhone ? extractSenderMask(normalizedCombined, { ignoredAccounts }) : "";
  const senderName = String(payload?.sender_name || payload?.senderName || "").trim() || extractSenderName(normalizedCombined);
  const hasSenderName = Boolean(senderName && senderName.length >= 3);

  const amountLocal = explicitAmount > 0 ? explicitAmount : extractAmount(normalizedCombined, { ignoredAccounts });
  const defaultCurr = method === "vodafone" ? "EGP" : method === "binance" ? "USD" : "YER";
  const currency = payload?.currency
    ? String(payload.currency).trim().toUpperCase()
    : detectCurrencyFromText(normalizedCombined, defaultCurr);

  const isMethodReady = isPhoneAmountMethod
    ? (amountLocal > 0 && (hasSenderPhone || Boolean(senderMask) || hasExplicitTxId || hasTxId || (method === "kuraimi_bank" && hasSenderName)))
    : amountLocal > 0;

  return {
    ok: Boolean(method && isMethodReady),
    hasTxId,
    hasExplicitTxId,
    hasSenderPhone,
    hasSenderName,
    ignored: false,
    reason: !method
      ? "unknown_method"
      : amountLocal <= 0
        ? "missing_amount"
        : (isPhoneAmountMethod && !hasSenderPhone && !senderMask && !hasTxId && !(method === "kuraimi_bank" && hasSenderName))
          ? (method === "kuraimi_bank" ? "missing_sender_name" : isKuraimiMethod(method) ? "missing_reference" : "missing_sender_phone")
          : "",
    method,
    txId: txId || "",
    normalizedTxId,
    senderPhone: senderPhone || "",
    senderPhoneNormalized,
    senderMask,
    senderName,
    amountLocal,
    currency,
    sender: String(
      payload?.sender ||
        payload?.sms_number ||
        payload?.title ||
        payload?.not_title ||
        payload?.app_name ||
        payload?.not_app_name ||
        payload?.appName ||
        payload?.app ||
        ""
    ).trim(),
    text: combinedText,
  };
}

function cleanTokenCandidate(raw) {
  let s = String(raw || "")
    .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff\u00a0]/g, "")
    .replace(/[\r\n\t]+/g, "")
    .trim()
    .replace(/^["'`]+|["'`]+$/g, "")
    .trim();
  if (!s) return "";
  if (/^https?:\/\//i.test(s) || /[?&](?:token|webhook_token)=/i.test(s)) {
    try {
      const normalizedUrl = s.replace(/&amp;/gi, "&");
      const u = new URL(/^https?:\/\//i.test(normalizedUrl) ? normalizedUrl : `https://dummy.local/${normalizedUrl.replace(/^\/+/, "")}`);
      const qTok = u.searchParams.get("token") || u.searchParams.get("webhook_token");
      if (qTok) {
        s = String(qTok).trim();
      }
    } catch (_) {}
  }
  s = s
    .replace(/^(?:x-webhook-token|x-sms-token|x-token|authorization|bearer|token|webhook_token|القيمة)\s*[:=]\s*/i, "")
    .replace(/^(?:bearer|token)\s+/i, "")
    .trim()
    .replace(/^["'`]+|["'`]+$/g, "")
    .replace(/\s+/g, "");
  return s;
}

function maskTokenPreview(tok) {
  const s = String(tok || "");
  if (!s) return "(فارغ)";
  if (s.length <= 8) return `${s.slice(0, 2)}*** (طول ${s.length})`;
  return `${s.slice(0, 6)}...${s.slice(-4)} (طول ${s.length})`;
}

function extractRequestTokenEntries(req, payload = {}) {
  const entries = [];
  const pushEntry = (source, rawVal) => {
    const cleaned = cleanTokenCandidate(rawVal);
    if (cleaned) entries.push({ source, token: cleaned });
  };
  const authHeader = String(req?.headers?.authorization || req?.headers?.Authorization || "").trim();
  if (authHeader) {
    pushEntry("Header Authorization", authHeader);
  }
  const headerKeys = [
    ["x-webhook-token", "Header X-Webhook-Token"],
    ["x_webhook_token", "Header X_Webhook_Token"],
    ["x-sms-token", "Header X-SMS-Token"],
    ["x-token", "Header X-Token"],
    ["webhook-token", "Header Webhook-Token"],
    ["token", "Header token"],
    ["x-api-key", "Header X-Api-Key"],
  ];
  for (const [hk, label] of headerKeys) {
    if (req?.headers?.[hk]) pushEntry(label, req.headers[hk]);
  }
  const queryKeys = [
    ["token", "URL ?token="],
    ["webhook_token", "URL ?webhook_token="],
    ["key", "URL ?key="],
    ["secret", "URL ?secret="],
  ];
  for (const [qk, label] of queryKeys) {
    if (req?.query?.[qk]) pushEntry(label, req.query[qk]);
  }
  if (payload?.token) pushEntry("Body token", payload.token);
  if (payload?.webhook_token) pushEntry("Body webhook_token", payload.webhook_token);
  return entries;
}

function extractRequestToken(req, payload = {}) {
  return extractRequestTokenEntries(req, payload).map((e) => e.token);
}

function parseResilientWebhookBody(rawBody, contentType = "") {
  const trimmed = String(rawBody || "").trim();
  if (!trimmed) return {};
  const ct = String(contentType || "").toLowerCase();

  if (ct.includes("application/x-www-form-urlencoded") && !trimmed.startsWith("{")) {
    return Object.fromEntries(new URLSearchParams(trimmed).entries());
  }

  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      return parsed && typeof parsed === "object" ? parsed : { text: trimmed };
    } catch (_) {
      // MacroDroid often inserts unescaped raw newlines/tabs when interpolating {notification} or {sms_body}
      const sanitized = trimmed
        .replace(/\r\n/g, "\\n")
        .replace(/[\r\n]/g, "\\n")
        .replace(/\t/g, "\\t");
      try {
        const reparsed = JSON.parse(sanitized);
        return reparsed && typeof reparsed === "object" ? reparsed : { text: trimmed };
      } catch (_2) {
        // Key-by-key tolerant extraction for malformed JSON with inner unescaped quotes
        const extractField = (field) => {
          const re = new RegExp(`"${field}"\\s*:\\s*"([\\s\\S]*?)"\\s*(?:,|\\})`, "i");
          const m = trimmed.match(re);
          return m ? m[1] : "";
        };
        const obj = {
          method: extractField("method"),
          token: extractField("token"),
          sender: extractField("sender") || extractField("sms_number"),
          app: extractField("app") || extractField("app_name") || extractField("not_app_name") || extractField("package_name"),
          title: extractField("title") || extractField("not_title"),
          not_text: extractField("not_text") || extractField("not_body"),
          big_text: extractField("big_text") || extractField("bigText") || extractField("not_big_text"),
          notification_text: extractField("notification_text"),
          sms_message: extractField("sms_message") || extractField("sms_text"),
          text:
            extractField("text") ||
            extractField("not_text") ||
            extractField("big_text") ||
            extractField("not_big_text") ||
            extractField("notification") ||
            extractField("notification_text") ||
            extractField("sms_message") ||
            extractField("sms") ||
            extractField("sms_body") ||
            extractField("message") ||
            extractField("body") ||
            trimmed,
          notification: extractField("notification") || extractField("not_text"),
          sms: extractField("sms") || extractField("sms_message") || extractField("sms_body"),
          amount: extractField("amount") || extractField("amount_local"),
          sender_phone: extractField("sender_phone") || extractField("phone"),
        };
        return obj;
      }
    }
  }

  if (trimmed.includes("=") && !/\s/.test(trimmed.split("=")[0])) {
    return Object.fromEntries(new URLSearchParams(trimmed).entries());
  }

  return { text: trimmed };
}

function resolveConfiguredWebhookToken(appStore = null) {
  const envTok = cleanTokenCandidate(process.env.SMS_WEBHOOK_TOKEN || SMS_WEBHOOK_TOKEN || "");
  if (envTok) return { token: envTok, source: "Render Env (SMS_WEBHOOK_TOKEN)" };
  const runtimeTok =
    appStore && typeof appStore.getEffectiveSmsWebhookToken === "function"
      ? cleanTokenCandidate(appStore.getEffectiveSmsWebhookToken())
      : "";
  if (runtimeTok) {
    const hasSaved = Boolean(appStore?.config?.jeebSettings?.webhookToken);
    return { token: runtimeTok, source: hasSaved ? "محفوظ بإعدادات البوت" : "ثابت تلقائي (BOT_TOKEN)" };
  }
  return { token: "", source: "غير مضبوط" };
}

function inspectWebhookAuthAttempt(req, payload = {}, appStore = null) {
  const { token: configuredToken, source: configuredSource } = resolveConfiguredWebhookToken(appStore);
  const entries = extractRequestTokenEntries(req, payload);
  const authorized = Boolean(configuredToken) && entries.some((e) => constantTimeEquals(e.token, configuredToken));
  return {
    authorized,
    hasTokenConfigured: Boolean(configuredToken),
    configuredSource,
    configuredMask: maskTokenPreview(configuredToken),
    sentProvided: entries.length > 0,
    receivedCandidates: entries.map((e) => ({
      source: e.source,
      mask: maskTokenPreview(e.token),
    })),
  };
}

function isSmsWebhookAuthorized(req, payload = {}, appStore = null) {
  const { token: configuredToken } = resolveConfiguredWebhookToken(appStore);
  // Fail-closed: never accept unauthenticated payment webhooks if SMS_WEBHOOK_TOKEN is unset
  if (!configuredToken) {
    return false;
  }

  const candidates = extractRequestToken(req, payload);
  return candidates.some((token) => constantTimeEquals(token, configuredToken));
}

function isGatewayTxAlreadyPaid(appStore, method, txId) {
  const normalizedMethod = normalizeMethod(method);
  const normalizedTx = normalizeTxId(txId);
  if (!normalizedMethod || !normalizedTx) return false;

  const txs = appStore?.transactions || [];
  const hasPaidTx = txs.some((tx) => {
    const m = normalizeMethod(tx.gatewayMethod);
    const id = normalizeTxId(tx.gatewayTxId);
    if (m !== normalizedMethod || id !== normalizedTx) return false;
    return tx.type === "topup_gateway_paid" || tx.status === "paid" || tx.status === "completed";
  });
  if (hasPaidTx) return true;

  if (typeof appStore?.findReceivedGatewayPayment === "function") {
    const rec = appStore.findReceivedGatewayPayment(normalizedMethod, normalizedTx);
    if (rec && rec.claimed) return true;
  }
  return false;
}

function findPendingGatewayTransaction(appStore, method, txId) {
  const normalizedMethod = normalizeMethod(method);
  const normalizedTx = normalizeTxId(txId);
  if (!normalizedMethod || !normalizedTx) return null;

  return (
    [...(appStore.transactions || [])]
      .reverse()
      .find(
        (tx) =>
          tx.type === "topup_gateway_pending" &&
          tx.status === "pending" &&
          normalizeMethod(tx.gatewayMethod) === normalizedMethod &&
          normalizeTxId(tx.gatewayTxId) === normalizedTx
      ) || null
  );
}

function findActiveUserPendingGatewayTransaction(appStore, userId, method) {
  const normMethod = normalizeMethod(method);
  const uid = Number(userId || 0);
  if (!normMethod || !uid) return null;
  const nowMs = Date.now();
  return (
    [...(appStore.transactions || [])]
      .reverse()
      .find((tx) => {
        if (
          tx.type !== "topup_gateway_pending" ||
          tx.status !== "pending" ||
          Number(tx.userId) !== uid ||
          normalizeMethod(tx.gatewayMethod) !== normMethod
        ) {
          return false;
        }
        const createdMs = Date.parse(tx.createdAt || "");
        return !Number.isFinite(createdMs) || nowMs - createdMs <= AUTO_MATCH_WINDOW_MS;
      }) || null
  );
}

function findPendingGatewayTransactionBySenderAndAmount(appStore, method, senderPhoneNormalized, amountLocal, currency = "YER", options = {}) {
  const normMethod = normalizeMethod(method);
  const targetSender = normalizePhoneOrAlt(senderPhoneNormalized);
  const senderMask = String(options.senderMask || "").trim().toLowerCase();
  const targetAmt = Number(amountLocal || 0);
  const targetCurr = String(currency || "YER").trim().toUpperCase();
  if (!normMethod || (!targetSender && !senderMask) || !Number.isFinite(targetAmt) || targetAmt <= 0) return null;

  const nowMs = Date.now();
  const candidates = (appStore.transactions || []).filter((tx) => {
    if (
      tx.type !== "topup_gateway_pending" ||
      tx.status !== "pending" ||
      normalizeMethod(tx.gatewayMethod) !== normMethod
    ) {
      return false;
    }
    const txSender = normalizePhoneOrAlt(tx.gatewaySenderPhone || tx.gatewayTxId || "");
    if (!txSender) return false;
    let phoneMatches = Boolean(targetSender) && (
      txSender === targetSender ||
      (txSender.length >= 9 && targetSender.length >= 9 && txSender.slice(-9) === targetSender.slice(-9))
    );
    if (!phoneMatches && senderMask) {
      const maskParts = senderMask.split("*");
      if (maskParts.length >= 2) {
        const prefix = maskParts[0].replace(/[^a-z0-9]/g, "");
        const suffix = maskParts[maskParts.length - 1].replace(/[^a-z0-9]/g, "");
        if (prefix.length + suffix.length >= 3) {
          phoneMatches = (!prefix || txSender.startsWith(prefix)) && (!suffix || txSender.endsWith(suffix));
        }
      }
    }
    if (!phoneMatches) return false;

    const txAmt = Number(tx.gatewayAmountLocal || 0);
    if (!Number.isFinite(txAmt) || Math.abs(txAmt - targetAmt) > 0.01) return false;

    const txCurr = String(tx.gatewayCurrency || "YER").trim().toUpperCase();
    if (targetCurr && txCurr !== targetCurr) return false;

    const createdMs = Date.parse(tx.createdAt || "");
    if (Number.isFinite(createdMs) && nowMs - createdMs > AUTO_MATCH_WINDOW_MS) return false;
    return true;
  });

  return candidates.length ? candidates[0] : null;
}

function findPendingGatewayTransactionBySenderNameAndAmount(appStore, method, senderName, amountLocal, currency = "YER") {
  const normMethod = normalizeMethod(method);
  const targetAmt = Number(amountLocal || 0);
  const targetCurr = String(currency || "YER").trim().toUpperCase();
  if (!normMethod || !senderName || !Number.isFinite(targetAmt) || targetAmt <= 0) return null;

  const nowMs = Date.now();
  const candidates = (appStore.transactions || []).filter((tx) => {
    if (
      tx.type !== "topup_gateway_pending" ||
      tx.status !== "pending" ||
      normalizeMethod(tx.gatewayMethod) !== normMethod
    ) {
      return false;
    }
    const txName = String(tx.gatewaySenderName || tx.gatewayTxId || "").trim();
    if (!txName || !isSenderNameMatch(txName, senderName)) return false;

    const txAmt = Number(tx.gatewayAmountLocal || 0);
    if (!Number.isFinite(txAmt) || Math.abs(txAmt - targetAmt) > 0.01) return false;

    const txCurr = String(tx.gatewayCurrency || "YER").trim().toUpperCase();
    if (targetCurr && txCurr !== targetCurr) return false;

    const createdMs = Date.parse(tx.createdAt || "");
    if (Number.isFinite(createdMs) && nowMs - createdMs > AUTO_MATCH_WINDOW_MS) return false;
    return true;
  });

  return candidates.length ? candidates[0] : null;
}

function findPendingGatewayTransactionByAmount(appStore, method, amountLocal, currency = "YER", options = {}) {
  const normMethod = normalizeMethod(method);
  const targetAmt = Number(amountLocal || 0);
  const targetCurr = String(currency || "YER").trim().toUpperCase();
  const maxAgeMs = Math.max(60 * 1000, Number(options.maxAgeMs || AUTO_MATCH_WINDOW_MS));
  if (!normMethod || !Number.isFinite(targetAmt) || targetAmt <= 0) return null;

  const nowMs = Date.now();
  const candidates = (appStore.transactions || []).filter((tx) => {
    if (
      tx.type !== "topup_gateway_pending" ||
      tx.status !== "pending" ||
      normalizeMethod(tx.gatewayMethod) !== normMethod
    ) {
      return false;
    }
    const txAmt = Number(tx.gatewayAmountLocal || 0);
    if (!Number.isFinite(txAmt) || Math.abs(txAmt - targetAmt) > 0.01) return false;
    const txCurr = String(tx.gatewayCurrency || "YER").trim().toUpperCase();
    if (targetCurr && txCurr !== targetCurr) return false;

    const createdMs = Date.parse(tx.createdAt || "");
    if (Number.isFinite(createdMs) && nowMs - createdMs > maxAgeMs) return false;
    return true;
  });

  if (options.requireUnique && candidates.length !== 1) return null;
  // FIFO oldest active claim matches the incoming payment first
  return candidates.length ? candidates[0] : null;
}

function isAmountWithinTolerance(expectedLocal, actualLocal) {
  const exp = Number(expectedLocal || 0);
  const act = Number(actualLocal || 0);
  if (!Number.isFinite(exp) || exp <= 0) return true;
  if (!Number.isFinite(act) || act <= 0) return false;
  const maxDiff = Math.max(1, exp * 0.02);
  return Math.abs(exp - act) <= maxDiff;
}

function isUsdAmountMatch(expectedUsd, actualUsd) {
  const exp = Number(expectedUsd || 0);
  const act = Number(actualUsd || 0);
  if (!Number.isFinite(exp) || exp <= 0) return true;
  if (!Number.isFinite(act) || act <= 0) return false;
  const maxDiff = Math.max(0.15, exp * 0.03);
  return Math.abs(exp - act) <= maxDiff;
}

function isExactAmountMatch(expectedLocal, actualLocal) {
  const exp = Number(expectedLocal || 0);
  const act = Number(actualLocal || 0);
  if (!Number.isFinite(exp) || exp <= 0 || !Number.isFinite(act) || act <= 0) return false;
  return Math.abs(exp - act) <= 0.01;
}

async function finalizeGatewayTopup(bot, appStore, pendingTx, source = "auto", overrides = {}) {
  if (!pendingTx || pendingTx.status !== "pending") return null;

  const userId = Number(pendingTx.userId || 0);
  const method = normalizeMethod(pendingTx.gatewayMethod);
  if (!Number.isFinite(userId) || userId <= 0 || !method) {
    return null;
  }

  // For unique-txId methods (binance/vodafone/kuraimi), block global txId reuse.
  // For Jaib ('jeeb'), customers identify via Sender Phone/Alt Number, so repeat deposits are allowed
  // while replay is blocked at the individual MacroDroid receipt record ('claimed = true') + pendingTx status.
  if (method !== "jeeb" && isGatewayTxAlreadyPaid(appStore, method, pendingTx.gatewayTxId)) {
    appStore.updateTransactionById(pendingTx.id, {
      status: "duplicate_blocked",
    });
    return null;
  }

  if (overrides.webhookRecordId && typeof appStore.getReceivedGatewayPayments === "function") {
    const recList = appStore.getReceivedGatewayPayments(method);
    const matchedRec = recList.find((r) => String(r.id) === String(overrides.webhookRecordId));
    if (matchedRec && matchedRec.claimed) {
      appStore.updateTransactionById(pendingTx.id, {
        status: "duplicate_blocked",
      });
      return null;
    }
  }

  // Prefer verified webhook/email amount over user-typed amount to eliminate inflation risk
  const verifiedAmountLocal = Number(overrides.amountLocal || 0) > 0
    ? Number(overrides.amountLocal)
    : Number(pendingTx.gatewayAmountLocal || 0);
  const currency = String(overrides.currency || pendingTx.gatewayCurrency || (isYerGatewayMethod(method) ? "YER" : isUsdGatewayMethod(method) ? "USD" : "EGP")).toUpperCase();
  const computedRub = localToRub(method, verifiedAmountLocal, { currency, appStore });
  const amountRub = Number(computedRub || pendingTx.amount || 0);

  if (!Number.isFinite(amountRub) || amountRub <= 0) {
    return null;
  }

  // Mark pending transaction paid synchronously before balance update & async notifications
  appStore.updateTransactionById(pendingTx.id, {
    status: "paid",
    amount: amountRub,
    gatewayAmountLocal: verifiedAmountLocal,
    gatewayCurrency: currency,
    paidAt: new Date().toISOString(),
    verifySource: source,
  });

  if (overrides.webhookRecordId && typeof appStore.markReceivedGatewayPaymentClaimed === "function") {
    appStore.markReceivedGatewayPaymentClaimed(
      overrides.webhookRecordId,
      userId,
      pendingTx.id,
      pendingTx.gatewayTxId
    );
  }

  appStore.addBalance(userId, amountRub);
  appStore.addDeposit(userId, amountRub);
  const updatedUser = appStore.incrementTransactions(userId);

  appStore.addTransaction({
    type: "topup_gateway_paid",
    userId,
    amount: amountRub,
    amountLocal: verifiedAmountLocal,
    gatewayMethod: method,
    gatewayTxId: pendingTx.gatewayTxId,
    gatewayCurrency: currency,
    serviceKey: "balance_topup",
    method: method === "jeeb"
      ? "محفظة جيب (تلقائي)"
      : method === "kuraimi_pos"
        ? "نقطة مشتريات كريمي (تلقائي)"
        : method === "kuraimi_bank"
          ? "حساب بنك الكريمي (شمالي)"
          : method === "crypto_binance"
            ? "العملات الرقمية (Binance Direct)"
            : method === "binance"
              ? "Binance Pay (تلقائي)"
              : `${method.toUpperCase()} Gateway`,
    status: "completed",
    verifySource: source,
  });
  if (typeof appStore.flushAll === "function") {
    appStore.flushAll();
  }

  const targetUser = updatedUser || appStore.findUserById(userId) || { language: "ar" };
  const lang = getUserLang(targetUser);
  const usdAdded = Number((amountRub / Math.max(1, RUB_PER_USD)).toFixed(2));
  const dispCur = getUserDisplayCurrency(targetUser);
  const addedFormatted = formatUsdInCurrency(usdAdded, dispCur);
  const totalFormatted = formatUserBalance(targetUser);
  const methodTitle = method === "jeeb"
    ? (lang === "ar" ? "محفظة جيب (Jaib)" : "Jaib Wallet")
    : method === "kuraimi_pos"
      ? (lang === "ar" ? "نقطة مشتريات كريمي" : "Kuraimi POS")
      : method === "kuraimi_bank"
        ? (lang === "ar" ? "حساب بنك الكريمي (شمالي)" : "Kuraimi Bank (North YER)")
        : method === "crypto_binance"
          ? (lang === "ar" ? "العملات الرقمية (Binance Direct)" : "Crypto Deposit (Binance)")
          : method === "binance"
            ? "Binance Pay"
            : method.toUpperCase();

  const currLabelAr = currency === "YER" ? "ريال" : currency === "SAR" ? "ريال سعودي" : currency === "EGP" ? "جنيه" : currency === "USD" ? "دولار" : currency;
  const refLabelAr = method === "jeeb" ? "رقم الجوال / البديل" : method === "kuraimi_bank" ? "اسم المودِع / المرجع" : isKuraimiMethod(method) ? "رقم المرجع" : "رقم العملية";
  const refLabelEn = method === "jeeb" ? "Sender Phone / Alt" : method === "kuraimi_bank" ? "Depositor / Ref" : isKuraimiMethod(method) ? "Reference Number" : "Transaction ID";

  const isUsdLike = currency === "USD" || currency === "USDT";
  const creditLineAr = isUsdLike
    ? `تم شحن حسابك بمبلغ <b>$${usdAdded.toFixed(2)} دولار</b> (الدفعة المستلمة: ${verifiedAmountLocal} ${escapeHtml(currency)}).`
    : `تم شحن حسابك بـ <b>${verifiedAmountLocal} ${escapeHtml(currLabelAr)}</b> تساوي <b>$${usdAdded.toFixed(2)} دولار</b>.`;

  const userMsgAr = [
    "✅ <b>تم تلقي إشعار الدفع</b>",
    creditLineAr,
    "━━━━━━━━━━━━━━━━━━━",
    `💳 <b>الوسيلة:</b> ${escapeHtml(methodTitle)}`,
    `📱 <b>${refLabelAr}:</b> <code>${escapeHtml(pendingTx.gatewayTxId)}</code>`,
    `🏦 <b>رصيدك الحالي:</b> <b>${escapeHtml(totalFormatted)}</b>`,
  ].join("\n");

  const userMsgEn = [
    "✅ <b>Payment Notification Received</b>",
    `Your account has been credited with <b>${verifiedAmountLocal} ${escapeHtml(currency)}</b> (equals <b>$${usdAdded.toFixed(2)} USD</b>).`,
    "━━━━━━━━━━━━━━━━━━━",
    `💳 <b>Method:</b> ${escapeHtml(methodTitle)}`,
    `📱 <b>${refLabelEn}:</b> <code>${escapeHtml(pendingTx.gatewayTxId)}</code>`,
    `🏦 <b>Current Balance:</b> <b>${escapeHtml(totalFormatted)}</b>`,
  ].join("\n");

  await safeTelegramCall("finalizeGatewayTopup.notifyUser", () =>
    bot.sendMessage(userId, lang === "ar" ? userMsgAr : userMsgEn, { parse_mode: "HTML" })
  );

  clearUnmatchedVerifyAttempts(userId);

  try {
    const { publishPaymentEvent } = require("./channelService");
    const matchedRec = overrides.webhookRecordId && typeof appStore.getReceivedGatewayPaymentById === "function"
      ? appStore.getReceivedGatewayPaymentById(overrides.webhookRecordId)
      : null;
    const uname = targetUser.username ? `@${String(targetUser.username).replace(/^@/, "")}` : "";
    const displayName = uname || targetUser.firstName || "";
    await publishPaymentEvent(bot, {
      kind: "auto_topup",
      txId: pendingTx.id || `${method}_${userId}_${Date.now()}`,
      userId,
      userName: displayName,
      method: methodTitle,
      amountUsd: usdAdded,
      amountRub,
      localAmount: verifiedAmountLocal,
      localCurrency: currency,
      reference: pendingTx.gatewayTxId || "-",
      source,
      editChatId: matchedRec?.channelChatId || "",
      editMessageId: matchedRec?.channelMessageId || 0,
    });
  } catch (_) {}
  const summaryMessage = lang === "ar"
    ? (isUsdLike
      ? `تم تلقي إشعار الدفع ✅ تم شحن حسابك بمبلغ $${usdAdded.toFixed(2)} دولار (الدفعة المستلمة: ${verifiedAmountLocal} ${currency}).`
      : `تم تلقي إشعار الدفع ✅ تم شحن حسابك بـ ${verifiedAmountLocal} ${currLabelAr} تساوي $${usdAdded.toFixed(2)} دولار.`)
    : `Payment verified ✅ Credited ${verifiedAmountLocal} ${currency} ($${usdAdded.toFixed(2)} USD).`;
  return { userId, amountRub, usdAdded, amountLocal: verifiedAmountLocal, currency, method, message: summaryMessage, newBalanceUsd: Number((Number(targetUser.balance || 0) / Math.max(1, RUB_PER_USD)).toFixed(2)) };
}

async function processSmsWebhook(bot, appStore, payload) {
  const ignoredAccounts = getIgnoredReceiverAccounts(appStore, payload?.ignoredAccounts);
  const jeebAccountId = appStore && typeof appStore.getJeebSettings === "function" ? appStore.getJeebSettings()?.accountId : "";
  const kuraimiAccountId = appStore && typeof appStore.getKuraimiSettings === "function" ? appStore.getKuraimiSettings()?.accountId : "";
  const kuraimiBankAccountId = appStore && typeof appStore.getKuraimiBankSettings === "function" ? appStore.getKuraimiBankSettings()?.accountId : "";
  const parsed = parseGatewaySmsPayload({ ...payload, ignoredAccounts, jeebAccountId, kuraimiAccountId, kuraimiBankAccountId });
  if (parsed.ignored || !parsed.method) {
    return {
      ok: true,
      ignored: true,
      reason: parsed.reason || "ignored",
      method: parsed.method || "",
    };
  }

  if (parsed.amountLocal <= 0) {
    return {
      ok: true,
      matched: false,
      ignored: true,
      reason: parsed.reason || "missing_amount",
      method: parsed.method,
      txId: parsed.txId || "",
      amountLocal: parsed.amountLocal || 0,
    };
  }

  if (parsed.hasTxId && parsed.method !== "jeeb" && isGatewayTxAlreadyPaid(appStore, parsed.method, parsed.normalizedTxId)) {
    return { ok: true, duplicate: true, matched: false, txId: parsed.txId };
  }

  const webhookSource = String(payload?.source || "macrodroid").trim() || "macrodroid";
  const keepExplicitTx = parsed.method === "jeeb" ? parsed.hasExplicitTxId : parsed.hasTxId;

  // Persist verified webhook receipt first so even if the user submits later, it auto-credits!
  let webhookRecord = null;
  if (typeof appStore.recordReceivedGatewayPayment === "function") {
    const recRes = appStore.recordReceivedGatewayPayment({
      method: parsed.method,
      hasTxId: keepExplicitTx,
      txId: keepExplicitTx ? parsed.txId : "",
      normalizedTxId: keepExplicitTx ? parsed.normalizedTxId : "",
      senderPhone: parsed.senderPhone,
      senderPhoneNormalized: parsed.senderPhoneNormalized,
      senderMask: parsed.senderMask,
      senderName: parsed.senderName || "",
      amountLocal: parsed.amountLocal,
      currency: parsed.currency,
      sender: parsed.sender,
      rawPreview: parsed.text,
      source: webhookSource,
    });
    webhookRecord = recRes.record;
    if (recRes.isDuplicate || webhookRecord?.claimed) {
      return {
        ok: true,
        duplicate: true,
        matched: false,
        txId: parsed.txId || parsed.senderPhone || webhookRecord?.normalizedTxId,
      };
    }
  }

  let pendingTx = null;
  let matchSource = webhookSource === "admin_sms_import" ? "admin_sms_import" : "macrodroid_sms";

  if (isYerGatewayMethod(parsed.method)) {
    const isKuraimi = isKuraimiMethod(parsed.method);
    // 1. For Kuraimi, prioritize Explicit Reference Number + Exact Amount
    if (isKuraimi && parsed.hasExplicitTxId && parsed.normalizedTxId) {
      pendingTx = findPendingGatewayTransaction(appStore, parsed.method, parsed.normalizedTxId) ||
        findPendingGatewayTransactionBySenderAndAmount(
          appStore,
          parsed.method,
          parsed.normalizedTxId,
          parsed.amountLocal,
          parsed.currency
        );
      if (pendingTx && isExactAmountMatch(pendingTx.gatewayAmountLocal, parsed.amountLocal)) {
        matchSource = webhookSource === "admin_sms_import" ? "admin_sms_ref_amount" : `${parsed.method}_ref_amount_auto`;
      } else {
        pendingTx = null;
      }
    }
    // 2. Exact Sender Phone / Alt Number (or masked sender) + Exact Amount
    if (!pendingTx && ((parsed.hasSenderPhone && parsed.senderPhoneNormalized) || parsed.senderMask)) {
      pendingTx = findPendingGatewayTransactionBySenderAndAmount(
        appStore,
        parsed.method,
        parsed.senderPhoneNormalized,
        parsed.amountLocal,
        parsed.currency,
        { senderMask: parsed.senderMask }
      );
      if (pendingTx) {
        matchSource = webhookSource === "admin_sms_import" ? "admin_sms_phone_amount" : `${parsed.method}_phone_amount_auto`;
      }
    }
    // 2.5 For Kuraimi Bank deposit SMS ("أودع/<name> لحسابك مبلغ <amt>"), match Depositor Name + Exact Amount
    if (!pendingTx && parsed.method === "kuraimi_bank" && parsed.senderName) {
      pendingTx = findPendingGatewayTransactionBySenderNameAndAmount(
        appStore,
        parsed.method,
        parsed.senderName,
        parsed.amountLocal,
        parsed.currency
      );
      if (pendingTx) {
        matchSource = webhookSource === "admin_sms_import" ? "admin_sms_name_amount" : "kuraimi_bank_name_amount_auto";
      }
    }
    // 3. Explicit Transaction Ref + Exact Amount (Jaib fallback or non-explicit Kuraimi ref)
    if (!pendingTx && parsed.hasExplicitTxId && parsed.normalizedTxId) {
      pendingTx = findPendingGatewayTransactionBySenderAndAmount(
        appStore,
        parsed.method,
        parsed.normalizedTxId,
        parsed.amountLocal,
        parsed.currency
      ) || findPendingGatewayTransaction(appStore, parsed.method, parsed.normalizedTxId);
      if (pendingTx && isExactAmountMatch(pendingTx.gatewayAmountLocal, parsed.amountLocal)) {
        matchSource = webhookSource === "admin_sms_import" ? "admin_sms_ref_amount" : `${parsed.method}_ref_amount_auto`;
      } else {
        pendingTx = null;
      }
    }
    // 4. Anti-theft fallback: ONLY if receipt omitted sender phone AND sender name AND ref ID (never override an explicit reference or depositor name!)
    if (!pendingTx && !parsed.hasSenderPhone && !parsed.senderMask && !parsed.hasExplicitTxId && !(parsed.method === "kuraimi_bank" && parsed.senderName)) {
      pendingTx = findPendingGatewayTransactionByAmount(
        appStore,
        parsed.method,
        parsed.amountLocal,
        parsed.currency,
        { maxAgeMs: 30 * 60 * 1000, requireUnique: true }
      );
      if (pendingTx) {
        matchSource = `${parsed.method}_unique_amount_auto`;
      }
    }
    // 5. Disambiguated amount fallback (Jaib only; Kuraimi has unique reference numbers so keep strict!)
    if (!pendingTx && !isKuraimi) {
      const unclaimedSameAmt = typeof appStore.getReceivedGatewayPayments === "function"
        ? appStore.getReceivedGatewayPayments(parsed.method).filter(
            (r) => !r.claimed && isExactAmountMatch(r.amountLocal, parsed.amountLocal) && Date.now() - Date.parse(r.receivedAt || "") <= 15 * 60 * 1000
          )
        : [];
      if (unclaimedSameAmt.length <= 1) {
        pendingTx = findPendingGatewayTransactionByAmount(
          appStore,
          parsed.method,
          parsed.amountLocal,
          parsed.currency,
          { maxAgeMs: 15 * 60 * 1000, requireUnique: true }
        );
        if (pendingTx) {
          matchSource = `${parsed.method}_unique_exact_amt_auto`;
        }
      }
    }
  } else if (parsed.hasTxId) {
    pendingTx = findPendingGatewayTransaction(appStore, parsed.method, parsed.normalizedTxId);
    if (
      pendingTx &&
      Number(pendingTx.gatewayAmountLocal || 0) > 0 &&
      !isAmountWithinTolerance(pendingTx.gatewayAmountLocal, parsed.amountLocal)
    ) {
      appStore.updateTransactionById(pendingTx.id, {
        status: "amount_mismatch",
        webhookAmountLocal: parsed.amountLocal,
        webhookCurrency: parsed.currency,
      });
      const uid = Number(pendingTx.userId || 0);
      if (uid > 0) {
        const mismatchUser = typeof appStore.findUserById === "function" ? appStore.findUserById(uid) : null;
        const mismatchLang = getUserLang(mismatchUser || {});
        await safeTelegramCall("processSmsWebhook.mismatchUser", () =>
          bot.sendMessage(
            uid,
            mismatchLang === "en"
              ? [
                  "⚠️ <b>Auto-confirmation failed: amount mismatch</b>",
                  `• Reference: <code>${escapeHtml(parsed.txId)}</code>`,
                  `• Entered amount: <code>${escapeHtml(pendingTx.gatewayAmountLocal)}</code>`,
                  `• Received amount: <code>${escapeHtml(parsed.amountLocal)} ${escapeHtml(parsed.currency)}</code>`,
                  "Please re-submit with the exact transferred amount.",
                ].join("\n")
              : [
                  "⚠️ <b>تعذر التأكيد التلقائي لاختلاف المبلغ</b>",
                  `• رقم العملية: <code>${escapeHtml(parsed.txId)}</code>`,
                  `• المبلغ الذي أدخلته: <code>${escapeHtml(pendingTx.gatewayAmountLocal)}</code>`,
                  `• المبلغ الوارد فعلياً: <code>${escapeHtml(parsed.amountLocal)} ${escapeHtml(parsed.currency)}</code>`,
                  "يرجى إعادة إدخال المبلغ الصحيح.",
                ].join("\n"),
            { parse_mode: "HTML" }
          )
        );
      }
      return { ok: true, matched: false, reason: "amount_mismatch", txId: parsed.txId };
    }
  }

  if (!pendingTx) {
    return {
      ok: true,
      matched: false,
      storedUnclaimed: Boolean(webhookRecord),
      webhookRecordId: webhookRecord?.id || null,
      hasTxId: keepExplicitTx,
      hasSenderPhone: parsed.hasSenderPhone,
      senderPhone: parsed.senderPhoneNormalized || "",
      senderName: parsed.senderName || "",
      method: parsed.method,
      txId: parsed.txId || "",
      amountLocal: parsed.amountLocal,
      currency: parsed.currency,
    };
  }

  const done = await finalizeGatewayTopup(bot, appStore, pendingTx, matchSource, {
    amountLocal: parsed.amountLocal,
    currency: parsed.currency,
    webhookRecordId: webhookRecord?.id || null,
  });

  return { ok: true, matched: Boolean(done), matchSource, ...(done || {}) };
}

/**
 * Submit a user's gateway top-up claim (either from in-chat Jaib flow or Quick Payment WebApp).
 * For 'jeeb', matches strictly on BOTH (Sender Phone / Alternative Number or explicit Ref + Exact Amount).
 */
async function submitGatewayTopupRequest(bot, appStore, { userId, method, txId, amountLocal = 0, source = "chat" }) {
  const normMethod = normalizeMethod(method);
  const cleanTx = String(txId || "").trim();
  const isKuraimi = isKuraimiMethod(normMethod);
  const isPhoneAmountMethod = isYerGatewayMethod(normMethod);
  const isBankNameInput = normMethod === "kuraimi_bank" && isSenderNameInput(cleanTx);
  const normTx = isPhoneAmountMethod
    ? (isBankNameInput ? normalizeArabicName(cleanTx) : isKuraimi ? normalizeTxId(cleanTx) : normalizePhoneOrAlt(cleanTx))
    : normalizeTxId(cleanTx);
  const parsedAmount = Number(amountLocal || 0);

  if (isGatewayUserRateLimited(userId)) {
    return { ok: false, matched: false, error: "rate_limited", message: "تم تجاوز الحد المسموح لمحاولات التحقق، حاول بعد 20 دقيقة." };
  }

  if (!normMethod || !normTx || normTx.length < 4 || /^(.)\1+$/.test(normTx) || (isPhoneAmountMethod && (!Number.isFinite(parsedAmount) || parsedAmount <= 0))) {
    if (Number(userId) > 0) recordUserGatewayAttempt(userId);
    return { ok: false, matched: false, error: "invalid_input" };
  }

  if (isPhoneAmountMethod && !isBankNameInput) {
    const ownAccounts = new Set(getIgnoredReceiverAccounts(appStore).map((x) => String(x).toLowerCase()));
    if (ownAccounts.has(normTx.toLowerCase())) {
      return {
        ok: false,
        matched: false,
        error: "own_account_entered",
        message: isKuraimi
          ? "⚠️ أدخلت رقم حساب المتجر المستلم! يرجى إدخال رقم المرجع أو اسم المودِع."
          : "⚠️ أدخلت رقم حساب المتجر المستلم! يرجى إدخال رقم جوالك أنت المرسل أو الرقم البديل الخاص بحسابك.",
      };
    }
  }

  if (normMethod !== "jeeb" && !isBankNameInput && isGatewayTxAlreadyPaid(appStore, normMethod, normTx)) {
    return {
      ok: false,
      matched: false,
      error: "already_paid",
      message: isKuraimi ? "رقم المرجع هذا تم استخدامه وشحنه مسبقاً." : "رقم العملية هذا تم استخدامه وشحنه مسبقاً.",
    };
  }

  const defaultCurrency = isPhoneAmountMethod ? "YER" : isUsdGatewayMethod(normMethod) ? "USD" : "EGP";

  // Helper to immediately finalize a matched unclaimed receipt (NO lingering pending queue!)
  const claimAndCredit = async (matchedRecord, verifySource) => {
    const effectiveAmountLocal = Number(matchedRecord.amountLocal);
    const currency = String(matchedRecord.currency || defaultCurrency).toUpperCase();
    const amountRub = localToRub(normMethod, effectiveAmountLocal, { currency, appStore });
    if (!Number.isFinite(amountRub) || amountRub <= 0) {
      return { ok: false, matched: false, error: "invalid_rate" };
    }

    if (typeof appStore.cancelPendingGatewayRequestsForUser === "function") {
      appStore.cancelPendingGatewayRequestsForUser(userId, normMethod);
    }

    const txRecord = appStore.addTransaction({
      type: "topup_gateway_pending",
      userId: Number(userId),
      amount: amountRub,
      gatewayMethod: normMethod,
      gatewayTxId: isPhoneAmountMethod ? normTx : cleanTx,
      gatewaySenderPhone: isPhoneAmountMethod ? normTx : "",
      gatewayAmountLocal: effectiveAmountLocal,
      gatewayCurrency: currency,
      serviceKey: "balance_topup",
      status: "pending",
      source,
    });

    const finalized = await finalizeGatewayTopup(bot, appStore, txRecord, verifySource, {
      amountLocal: effectiveAmountLocal,
      currency,
      webhookRecordId: matchedRecord.id,
    });

    if (!finalized) {
      return { ok: false, matched: false, error: "no_matching_payment", message: "لا توجد عملية مطابقة للشحن الخاص بك." };
    }

    return {
      ok: true,
      instant: true,
      matched: true,
      txId: isPhoneAmountMethod ? normTx : cleanTx,
      senderPhone: isPhoneAmountMethod ? normTx : "",
      ...finalized,
    };
  };

  // --- Phone / Alt Number / Reference + Exact Amount Instant Verification (Jaib & Kuraimi) ---
  if (isPhoneAmountMethod) {
    // 1. For Kuraimi, check Reference Number + Exact Amount first (unless user entered a depositor name)
    if (isKuraimi && !isBankNameInput && typeof appStore.findReceivedGatewayPayment === "function") {
      const refRec = appStore.findReceivedGatewayPayment(normMethod, normalizeTxId(cleanTx));
      if (refRec) {
        if (refRec.claimed) {
          return { ok: false, matched: false, error: "already_paid", message: "رقم المرجع هذا تم استخدامه وشحنه مسبقاً." };
        }
        if (isExactAmountMatch(parsedAmount, refRec.amountLocal)) {
          return claimAndCredit(refRec, `${normMethod}_ref_amount_auto`);
        }
        recordUserGatewayAttempt(userId);
        return {
          ok: false,
          matched: false,
          error: "amount_mismatch",
          expectedAmount: parsedAmount,
          receivedAmount: refRec.amountLocal,
          currency: refRec.currency || "YER",
        };
      }
    }

    // 1.5 For Kuraimi Bank, match Depositor Name + Exact Amount ("أودع/ياسين محمد ... مبلغ 33000")
    if (isBankNameInput && typeof appStore.findUnclaimedGatewayPaymentBySenderNameAndAmount === "function") {
      const nameRec = appStore.findUnclaimedGatewayPaymentBySenderNameAndAmount(normMethod, cleanTx, parsedAmount, {
        currency: "YER",
        maxAgeMs: AUTO_MATCH_WINDOW_MS,
      });
      if (nameRec && !nameRec.claimed && isExactAmountMatch(parsedAmount, nameRec.amountLocal)) {
        return claimAndCredit(nameRec, "kuraimi_bank_name_amount_auto");
      }
    }

    // 2. Exact Sender Phone / Alt Number (or explicit Tx Ref) + Exact Amount
    if (!isBankNameInput && typeof appStore.findUnclaimedGatewayPaymentBySenderAndAmount === "function") {
      const matchedRecord = appStore.findUnclaimedGatewayPaymentBySenderAndAmount(normMethod, normTx, parsedAmount, {
        currency: "YER",
        maxAgeMs: AUTO_MATCH_WINDOW_MS,
        includeTxIdMatch: true,
      });
      if (matchedRecord && !matchedRecord.claimed && isExactAmountMatch(parsedAmount, matchedRecord.amountLocal)) {
        return claimAndCredit(matchedRecord, `${normMethod}_phone_amount_auto`);
      }
    }

    // 3. Also match by reference/txId for Jaib if notification carried a reference code instead of phone
    if (!isKuraimi && typeof appStore.findReceivedGatewayPayment === "function") {
      const refRec = appStore.findReceivedGatewayPayment(normMethod, normalizeTxId(cleanTx));
      if (refRec && !refRec.claimed && isExactAmountMatch(parsedAmount, refRec.amountLocal)) {
        return claimAndCredit(refRec, `${normMethod}_ref_amount_auto`);
      }
    }

    // 4. Anti-theft fallback: if receipt had NO parseable sender phone AND NO ref ID AND strictly ONE receipt matches within 30 min
    if (typeof appStore.findUnclaimedGatewayPaymentByAmount === "function") {
      const matchedAmt = appStore.findUnclaimedGatewayPaymentByAmount(normMethod, parsedAmount, {
        currency: "YER",
        maxAgeMs: 30 * 60 * 1000,
        requireMissingSender: true,
        requireMissingSenderName: true,
        requireMissingTxId: true,
        requireUnique: true,
      });
      if (matchedAmt && !matchedAmt.claimed && isExactAmountMatch(parsedAmount, matchedAmt.amountLocal)) {
        return claimAndCredit(matchedAmt, `${normMethod}_unique_amount_auto`);
      }
    }

    // 5. Disambiguated unique-amount fallback (Jaib only; Kuraimi uses unique reference numbers so never match by amount alone)
    if (!isKuraimi && typeof appStore.findUnclaimedGatewayPaymentByAmount === "function") {
      const otherPendingSameAmt = (appStore.transactions || []).filter(
        (t) =>
          t.type === "topup_gateway_pending" &&
          t.status === "pending" &&
          normalizeMethod(t.gatewayMethod) === normMethod &&
          Number(t.userId) !== Number(userId) &&
          isExactAmountMatch(t.gatewayAmountLocal, parsedAmount) &&
          Date.now() - Date.parse(t.createdAt || "") <= 15 * 60 * 1000
      );
      if (otherPendingSameAmt.length === 0) {
        const uniqueAnySender = appStore.findUnclaimedGatewayPaymentByAmount(normMethod, parsedAmount, {
          currency: "YER",
          maxAgeMs: 15 * 60 * 1000,
          requireMissingSender: false,
          requireMissingTxId: true,
          requireUnique: true,
        });
        if (uniqueAnySender && !uniqueAnySender.claimed && isExactAmountMatch(parsedAmount, uniqueAnySender.amountLocal)) {
          return claimAndCredit(uniqueAnySender, `${normMethod}_unique_exact_amt_auto`);
        }
      }
    }
  } else {
    // --- Unique Transaction ID Instant Verification (Binance Pay, Crypto Binance Direct & Vodafone Cash) ---
    let exactTxRecord = typeof appStore.findReceivedGatewayPayment === "function"
      ? appStore.findReceivedGatewayPayment(normMethod, normTx)
      : null;

    if (!exactTxRecord && isUsdGatewayMethod(normMethod)) {
      await syncBinanceApiPayments(bot, appStore, { reason: "on_demand_verify" });
      exactTxRecord = typeof appStore.findReceivedGatewayPayment === "function"
        ? appStore.findReceivedGatewayPayment(normMethod, normTx)
        : null;
    }

    if (exactTxRecord && exactTxRecord.claimed) {
      return {
        ok: false,
        matched: false,
        error: "already_paid",
        message: "رقم العملية هذا تم استخدامه وشحنه مسبقاً.",
      };
    }

    if (exactTxRecord && !exactTxRecord.claimed && Number(exactTxRecord.amountLocal || 0) > 0) {
      const amountMatches = isUsdGatewayMethod(normMethod)
        ? isUsdAmountMatch(parsedAmount, exactTxRecord.amountLocal)
        : isAmountWithinTolerance(parsedAmount, exactTxRecord.amountLocal);

      if (parsedAmount > 0 && !amountMatches) {
        recordUserGatewayAttempt(userId);
        return {
          ok: false,
          matched: false,
          error: "amount_mismatch",
          expectedAmount: parsedAmount,
          receivedAmount: exactTxRecord.amountLocal,
          currency: exactTxRecord.currency || defaultCurrency,
        };
      }
      const verifySource = normMethod === "crypto_binance"
        ? "binance_spot_api_auto"
        : exactTxRecord.source === "binance_api_pay"
          ? "binance_pay_api_auto"
          : `${normMethod}_instant_auto`;
      return claimAndCredit(exactTxRecord, verifySource);
    }
  }

  // No matching incoming receipt yet -> for Jaib/Kuraimi save 1 guarded awaiting claim (deduplicated!)
  let pendingSaved = false;
  let savedPendingTx = null;
  let reusedExistingPending = false;
  if (isPhoneAmountMethod && typeof appStore.addTransaction === "function") {
    const existingSamePending = [...(appStore.transactions || [])]
      .reverse()
      .find(
        (tx) =>
          tx.type === "topup_gateway_pending" &&
          tx.status === "pending" &&
          Number(tx.userId) === Number(userId) &&
          normalizeMethod(tx.gatewayMethod) === normMethod &&
          normalizePhoneOrAlt(tx.gatewaySenderPhone || tx.gatewayTxId || "") === normTx &&
          isExactAmountMatch(tx.gatewayAmountLocal, parsedAmount) &&
          Date.now() - Date.parse(tx.createdAt || "") <= 5 * 60 * 1000
      );

    if (existingSamePending) {
      savedPendingTx = existingSamePending;
      pendingSaved = true;
      reusedExistingPending = true;
    } else {
      const amountRubEst = localToRub(normMethod, parsedAmount, { currency: "YER", appStore });
      if (Number.isFinite(amountRubEst) && amountRubEst > 0) {
        if (typeof appStore.cancelPendingGatewayRequestsForUser === "function") {
          appStore.cancelPendingGatewayRequestsForUser(userId, normMethod);
        }
        savedPendingTx = appStore.addTransaction({
          type: "topup_gateway_pending",
          userId: Number(userId),
          amount: amountRubEst,
          gatewayMethod: normMethod,
          gatewayTxId: isBankNameInput ? cleanTx : normTx,
          gatewaySenderPhone: isBankNameInput ? "" : normTx,
          gatewaySenderName: isBankNameInput ? cleanTx : "",
          gatewayAmountLocal: parsedAmount,
          gatewayCurrency: "YER",
          serviceKey: "balance_topup",
          status: "pending",
          source,
        });
        pendingSaved = true;
      }
    }

  }

  // Only alert PAYMENTS_CHANNEL_ID if this user failed verification MORE than 3 times (4th attempt+) — never spam bot DM!
  const unmatchedCount = recordUnmatchedVerifyAttempt(userId);
  if (unmatchedCount === 4 && bot) {
    try {
      const { publishRepeatedFailedVerifyAlert } = require("./channelService");
      const claimUser = appStore.findUserById(userId) || {};
      const uname = claimUser.username ? `@${String(claimUser.username).replace(/^@/, "")}` : "";
      const displayName = uname || claimUser.firstName || "";
      const methodAr = normMethod === "kuraimi_pos"
        ? "نقطة مشتريات كريمي"
        : normMethod === "kuraimi_bank"
          ? "حساب بنك الكريمي (شمالي)"
          : normMethod === "crypto_binance"
            ? "العملات الرقمية (Binance Direct)"
            : normMethod === "binance"
              ? "Binance Pay"
              : "محفظة جيب (Jaib)";
      await publishRepeatedFailedVerifyAlert(bot, {
        userId,
        userName: displayName,
        methodAr,
        amountLocal: parsedAmount,
        currency: defaultCurrency,
        reference: isBankNameInput ? cleanTx : (normTx || cleanTx),
        attempts: unmatchedCount,
      });
    } catch (_) {}
  }

  if (!reusedExistingPending) {
    recordUserGatewayAttempt(userId);
  }
  return {
    ok: false,
    instant: false,
    matched: false,
    pendingSaved,
    pendingTxId: savedPendingTx?.id || null,
    reusedPending: reusedExistingPending,
    error: "no_matching_payment",
    message: "لم تتم المطابقة",
  };
}

/**
 * Pure read/claim-only status check used by Mini App 3s polling.
 * NEVER creates new pending transactions, NEVER increments rate limits, and NEVER notifies Admin on misses.
 */
async function checkAndFinalizePendingGatewayTopup(bot, appStore, pendingTx) {
  if (!pendingTx || pendingTx.status !== "pending") {
    return { matched: false };
  }
  const normMethod = normalizeMethod(pendingTx.gatewayMethod);
  const isKuraimiPending = isKuraimiMethod(normMethod);
  const normTx = isKuraimiPending
    ? normalizeTxId(pendingTx.gatewayTxId || pendingTx.gatewaySenderPhone || "")
    : normalizePhoneOrAlt(pendingTx.gatewaySenderPhone || pendingTx.gatewayTxId || "");
  const parsedAmount = Number(pendingTx.gatewayAmountLocal || 0);
  const currency = String(pendingTx.gatewayCurrency || "YER").toUpperCase();
  if (!normMethod || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    return { matched: false };
  }

  let matchedRecord = null;
  let verifySource = `${normMethod}_poll_auto`;

  if (isYerGatewayMethod(normMethod)) {
    const isKuraimi = isKuraimiMethod(normMethod);
    const pendingName = String(pendingTx.gatewaySenderName || "").trim();
    if (normMethod === "kuraimi_bank" && pendingName && typeof appStore.findUnclaimedGatewayPaymentBySenderNameAndAmount === "function") {
      matchedRecord = appStore.findUnclaimedGatewayPaymentBySenderNameAndAmount(normMethod, pendingName, parsedAmount, {
        currency,
        maxAgeMs: AUTO_MATCH_WINDOW_MS,
      });
    }
    if (!matchedRecord && !pendingName && normTx && typeof appStore.findUnclaimedGatewayPaymentBySenderAndAmount === "function") {
      matchedRecord = appStore.findUnclaimedGatewayPaymentBySenderAndAmount(normMethod, normTx, parsedAmount, {
        currency,
        maxAgeMs: AUTO_MATCH_WINDOW_MS,
        includeTxIdMatch: true,
      });
    }
    if (!matchedRecord && !pendingName && normTx && typeof appStore.findReceivedGatewayPayment === "function") {
      const refRec = appStore.findReceivedGatewayPayment(normMethod, normalizeTxId(normTx));
      if (refRec && !refRec.claimed && isExactAmountMatch(parsedAmount, refRec.amountLocal)) {
        matchedRecord = refRec;
      }
    }
    if (!matchedRecord && typeof appStore.findUnclaimedGatewayPaymentByAmount === "function") {
      const missingSenderUnique = appStore.findUnclaimedGatewayPaymentByAmount(normMethod, parsedAmount, {
        currency,
        maxAgeMs: 30 * 60 * 1000,
        requireMissingSender: true,
        requireMissingSenderName: true,
        requireMissingTxId: true,
        requireUnique: true,
      });
      if (missingSenderUnique && !missingSenderUnique.claimed && isExactAmountMatch(parsedAmount, missingSenderUnique.amountLocal)) {
        matchedRecord = missingSenderUnique;
      }
    }
    if (!matchedRecord && !isKuraimi && typeof appStore.findUnclaimedGatewayPaymentByAmount === "function") {
      const otherPendingSameAmt = (appStore.transactions || []).filter(
        (t) =>
          t.type === "topup_gateway_pending" &&
          t.status === "pending" &&
          normalizeMethod(t.gatewayMethod) === normMethod &&
          Number(t.userId) !== Number(pendingTx.userId) &&
          isExactAmountMatch(t.gatewayAmountLocal, parsedAmount) &&
          Date.now() - Date.parse(t.createdAt || "") <= 15 * 60 * 1000
      );
      if (otherPendingSameAmt.length === 0) {
        const uniqueAnySender = appStore.findUnclaimedGatewayPaymentByAmount(normMethod, parsedAmount, {
          currency,
          maxAgeMs: 15 * 60 * 1000,
          requireMissingSender: false,
          requireMissingTxId: true,
          requireUnique: true,
        });
        if (uniqueAnySender && !uniqueAnySender.claimed && isExactAmountMatch(parsedAmount, uniqueAnySender.amountLocal)) {
          matchedRecord = uniqueAnySender;
        }
      }
    }
  } else if (normTx && typeof appStore.findReceivedGatewayPayment === "function") {
    const rec = appStore.findReceivedGatewayPayment(normMethod, normalizeTxId(normTx));
    if (rec && !rec.claimed && isAmountWithinTolerance(parsedAmount, rec.amountLocal)) {
      matchedRecord = rec;
    }
  }

  if (!matchedRecord || matchedRecord.claimed) {
    return { matched: false };
  }

  const finalized = await finalizeGatewayTopup(bot, appStore, pendingTx, verifySource, {
    amountLocal: Number(matchedRecord.amountLocal || parsedAmount),
    currency: String(matchedRecord.currency || currency).toUpperCase(),
    webhookRecordId: matchedRecord.id,
  });

  if (!finalized) {
    return { matched: false };
  }
  return { matched: true, ...finalized };
}

async function handleGatewayWebAppData(bot, msg, appStore) {
  try {
    const raw = String(msg?.web_app_data?.data || "").trim();
    if (!raw) return false;

    let payload = null;
    try {
      payload = JSON.parse(raw);
    } catch (_) {
      return false;
    }

    if (String(payload?.type || "") !== "gateway_topup") {
      return false;
    }

    const method = normalizeMethod(payload.method);
    const txId = String(payload.tx_id || "").trim();
    const amountLocal = parseNumber(payload.amount_local);

    if (!method || !txId || !Number.isFinite(amountLocal) || amountLocal <= 0) {
      await safeTelegramCall("handleGatewayWebAppData.invalid", () =>
        bot.sendMessage(msg.chat.id, "❌ بيانات الدفع غير مكتملة.")
      );
      return true;
    }

    const result = await submitGatewayTopupRequest(bot, appStore, {
      userId: msg.from.id,
      method,
      txId,
      amountLocal,
      source: "webapp",
    });

    if (!result.ok) {
      let errMsg = "❌ لا توجد عملية مطابقة للشحن الخاص بك.";
      if (result.error === "already_paid") {
        errMsg = "⚠️ رقم العملية هذا تم استخدامه وشحنه مسبقاً.";
      } else if (result.error === "rate_limited") {
        errMsg = "🚫 تم تجاوز الحد المسموح لمحاولات التحقق. يرجى الانتظار 20 دقيقة ثم المحاولة مرة أخرى.";
      } else if (result.error === "invalid_input") {
        errMsg = isKuraimiMethod(method)
          ? "❌ يرجى إدخال المبلغ ورقم المرجع (الموجود في رسالة/إيصال التحويل) بشكل صحيح."
          : method === "jeeb"
            ? "❌ يرجى إدخال المبلغ ورقم حسابك أو الرقم البديل بشكل صحيح."
            : "❌ يرجى إدخال رقم عملية صحيح والمبلغ المحول بدقة.";
      } else if (result.error === "amount_mismatch") {
        errMsg = `⚠️ رقم العملية مسجل عندنا بمبلغ مختلف (${result.receivedAmount} ${result.currency}). تأكد من المبلغ.`;
      } else if (result.error === "invalid_rate") {
        errMsg = "❌ تعذر احتساب قيمة الرصيد.";
      } else if (result.error === "no_matching_payment") {
        errMsg = `❌ ${result.message || "لا توجد عملية مطابقة للشحن الخاص بك."}`;
      }
      await safeTelegramCall("handleGatewayWebAppData.err", () => bot.sendMessage(msg.chat.id, errMsg));
      return true;
    }

    return true;
  } catch (error) {
    logBotError("handleGatewayWebAppData", error, { userId: msg.from?.id });
    return false;
  }
}

function parseBinanceEmailText(text) {
  const txId = extractTxId(text);
  const amount = extractAmount(text);
  return {
    txId: txId?.txId || "",
    amountUsd: amount,
  };
}

function renderGatewayWebAppPage(req, res, appStore = null) {
  const lang = String(req?.query?.lang || "ar").toLowerCase() === "en" ? "en" : "ar";
  const method = normalizeMethod(req?.query?.method);
  const userId = Number(req?.query?.user_id || 0);
  const cfg = getGatewayMethodConfig(method, appStore);

  if (!cfg) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Unknown payment method");
    return;
  }

  const title = lang === "ar" ? (cfg.title_ar || cfg.title_en || method) : (cfg.title_en || cfg.title_ar || method);
  const accountId = String(cfg.account_id || "").trim();
  const isDummy = !accountId || accountId === "123456789" || accountId === "777000111" || accountId === "000000000";
  const effectiveAccountId = isDummy ? "" : accountId;
  const currency = String(cfg.local_currency || "").toUpperCase();
  const rubPerUnit = Number(cfg.rub_per_unit || RUB_PER_USD || 85);
  const localPerRub = Number(cfg.local_per_rub || 0);
  const isJeeb = method === "jeeb";
  const isKuraimiBank = method === "kuraimi_bank";
  const isKuraimi = isKuraimiMethod(method);
  const isLocalYer = isYerGatewayMethod(method);

  const toRubScript = method === "binance"
    ? `return amount * ${Number.isFinite(rubPerUnit) && rubPerUnit > 0 ? rubPerUnit : RUB_PER_USD};`
    : `return amount / ${Number.isFinite(localPerRub) && localPerRub > 0 ? localPerRub : 1};`;

  const i18n = {
    ar: {
      heading: "تحقق من الدفع",
      amount: `المبلغ المحوّل (${currency})`,
      txid: isKuraimiBank ? "اسم المودِع الكامل (كما يظهر في الكريمي)" : isKuraimi ? "رقم المرجع (من رسالة/إيصال التحويل)" : isJeeb ? "رقم جوالك المرسل أو الرقم البديل" : "رقم العملية",
      txPlaceholder: isKuraimiBank ? "مثال: ياسين محمد احمد اليمني" : isKuraimi ? "مثال: 69934250" : isJeeb ? "مثال: 771234567 أو الرقم البديل" : "TX123456...",
      copy: "نسخ",
      copied: "تم النسخ",
      account: "رقم الحساب المستلم",
      converted: "الرصيد المتوقع (USD)",
      hint: isKuraimiBank
        ? "انسخ رقم الحساب وحوّل بالريال الشمالي أولاً، ثم أدخل المبلغ واسم المودِع واضغط تحقق من الدفع."
        : isKuraimi
          ? "انسخ رقم الحساب/النقطة وحوّل المبلغ أولاً، ثم أدخل المبلغ ورقم المرجع الظاهر في الإيصال واضغط تحقق من الدفع."
          : isJeeb
            ? "انسخ رقم الحساب وحوّل المبلغ أولاً، ثم أدخل المبلغ ورقم جوالك أو الرقم البديل واضغط تحقق من الدفع."
            : "حوّل المبلغ أولاً ثم اكتب المبلغ ورقم العملية واضغط تحقق من الدفع.",
      submit: "تحقق من الدفع",
      processing: "جارٍ التحقق...",
      invalid: isKuraimiBank ? "تحقق من المبلغ واسم المودِع." : isKuraimi ? "تحقق من المبلغ ورقم المرجع." : isJeeb ? "تحقق من المبلغ ورقم الجوال / البديل." : "تحقق من المبلغ ورقم العملية.",
    },
    en: {
      heading: "Verify Payment",
      amount: `Amount Sent (${currency})`,
      txid: isKuraimiBank ? "Full Depositor Name (as shown in Kuraimi)" : isKuraimi ? "Reference Number (from receipt)" : isJeeb ? "Your Sender Phone / Alternative Number" : "Transaction ID",
      txPlaceholder: isKuraimiBank ? "e.g. Yassin Mohammed Ahmed" : isKuraimi ? "e.g. 69934250" : isJeeb ? "e.g. 771234567 or alt number" : "TX123456...",
      copy: "Copy",
      copied: "Copied",
      account: "Receiver Account",
      converted: "Expected Credit (USD)",
      hint: isKuraimiBank
        ? "Copy the account above, transfer in North YER first, then enter Amount + Depositor Name and tap Verify Payment."
        : isKuraimi
          ? "Copy the account above, send first, then enter Amount + Reference Number from your receipt and tap Verify Payment."
          : isJeeb
            ? "Copy the account above, send first, then enter Amount + your phone or alternative number and tap Verify Payment."
            : "Send first, enter amount and transaction ID, then tap Verify Payment.",
      submit: "Verify Payment",
      processing: "Verifying...",
      invalid: isKuraimiBank ? "Please check amount and depositor name." : isKuraimi ? "Please check amount and reference number." : isJeeb ? "Please check amount and sender phone/alt number." : "Please check amount and transaction ID.",
    },
  }[lang];

  const html = `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"/>
  <title>${escapeHtml(title)} - TopSIM</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700&display=swap" rel="stylesheet">
  <script src="https://telegram.org/js/telegram-web-app.js"></script>
  <style>
    :root { --bg:#05070d; --card:rgba(17,28,45,.62); --line:rgba(140,170,220,.26); --text:#e9f1ff; --muted:#a7b4cf; --primary:#5da8ff; --ok:#6ee7b7; }
    * { box-sizing:border-box; }
    body { margin:0; min-height:100vh; font-family:"Cairo",system-ui,sans-serif; color:var(--text); background:radial-gradient(circle at 15% 0%, #172845 0%, transparent 36%),radial-gradient(circle at 85% 100%, #1b3456 0%, transparent 42%),var(--bg); display:grid; place-items:center; padding:12px; }
    .wrap { width:min(420px,100%); }
    .card { border:1px solid var(--line); background:var(--card); backdrop-filter:blur(10px); border-radius:18px; padding:16px; box-shadow:0 14px 40px rgba(0,0,0,.35); }
    h1 { margin:0 0 10px; font-size:20px; }
    .muted { color:var(--muted); font-size:13px; margin-bottom:12px; }
    .row { display:flex; gap:8px; align-items:center; }
    .row + .row { margin-top:10px; }
    label { font-size:13px; color:var(--muted); display:block; margin:10px 0 6px; }
    input { width:100%; background:rgba(7,14,25,.7); border:1px solid rgba(140,170,220,.34); border-radius:12px; color:var(--text); padding:12px; outline:none; font:inherit; }
    input:focus { border-color:var(--primary); box-shadow:0 0 0 3px rgba(93,168,255,.2); }
    .account { font-weight:700; letter-spacing:.3px; overflow-wrap:anywhere; flex:1; }
    button { border:0; border-radius:12px; padding:11px 14px; font:inherit; font-weight:700; color:#031126; background:linear-gradient(180deg,#7ec0ff,#4b95f0); cursor:pointer; }
    .copy { background:rgba(93,168,255,.18); color:var(--text); border:1px solid rgba(140,170,220,.34); min-width:90px; }
    .ghost { margin-top:12px; width:100%; display:inline-flex; justify-content:center; align-items:center; gap:8px; }
    .spin { width:16px; height:16px; border:2px solid rgba(3,17,38,.25); border-top-color:#031126; border-radius:50%; animation:spin .8s linear infinite; display:none; }
    .ghost.loading .spin { display:inline-block; }
    .meta { margin-top:10px; color:var(--ok); font-weight:700; font-size:14px; }
    @keyframes spin { to { transform:rotate(360deg); } }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <h1>${escapeHtml(title)} · ${escapeHtml(i18n.heading)}</h1>
      <div id="statusBox" style="display:none;margin:0 0 12px;padding:12px 14px;border-radius:12px;font-size:14px;font-weight:700;text-align:center;line-height:1.5;"></div>
      <div class="muted">${escapeHtml(i18n.hint)}</div>

      <label>${escapeHtml(i18n.account)}</label>
      ${effectiveAccountId ? `
      <div class="row">
        <div class="account" id="accountId">${escapeHtml(effectiveAccountId)}</div>
        <button class="copy" id="copyBtn" type="button">${escapeHtml(i18n.copy)}</button>
      </div>
      ${cfg.account_name ? `<div class="muted" style="margin-top:4px;margin-bottom:4px;">${lang === "ar" ? "اسم المستلم:" : "Recipient:"} <b>${escapeHtml(cfg.account_name)}</b></div>` : ""}
      ${method === "kuraimi_bank" ? `
      <div style="margin:8px 0 6px;padding:9px 11px;border-radius:11px;background:rgba(245,158,11,.14);border:1px solid rgba(251,191,36,.42);color:#fde68a;font-size:12.5px;line-height:1.5;">
        ${lang === "ar"
          ? `⚠️ <b>حساب شمالي فقط (عملة قديمة):</b> <code>$1 = ${Number(cfg.yer_per_usd || 540)} ر.ي</code><br/>لا تحوّل من حساب جنوبي (سعر الجنوبي: <code>$1 = ${Number(cfg.south_yer_per_usd || 1650)} ر.ي</code>).`
          : `⚠️ <b>North YER Account Only (Old Currency):</b> <code>$1 = ${Number(cfg.yer_per_usd || 540)} YER</code><br/>Do not transfer from a South YER account (South rate: <code>$1 = ${Number(cfg.south_yer_per_usd || 1650)} YER</code>).`}
      </div>` : ""}
      ` : `
      <div style="margin:6px 0 10px;padding:10px 12px;border-radius:12px;background:rgba(245,158,11,.14);border:1px solid rgba(251,191,36,.4);color:#fde68a;font-size:13px;">
        ${lang === "ar" ? "⚠️ لم يقم مالك البوت بإضافة رقم الحساب المستلم بعد." : "⚠️ Receiver account is not configured yet."}
      </div>
      <div class="account" id="accountId" style="display:none;"></div>
      <button class="copy" id="copyBtn" type="button" style="display:none;">${escapeHtml(i18n.copy)}</button>
      `}

      <label for="amount">${escapeHtml(i18n.amount)}</label>
      <input id="amount" inputmode="decimal" autocomplete="off" placeholder="${isKuraimi ? "1000" : isLocalYer ? "200" : "0.00"}" />

      <label for="txid">${escapeHtml(i18n.txid)}</label>
      <input id="txid" ${isLocalYer && !isKuraimiBank ? 'inputmode="numeric"' : ""} autocomplete="off" placeholder="${escapeHtml(i18n.txPlaceholder)}" />

      <div class="meta" id="rubValue">${escapeHtml(i18n.converted)}: $0.00</div>

      <button class="ghost" id="confirmBtn" type="button">
        <span class="spin" id="spinner"></span>
        <span id="confirmLabel">${escapeHtml(i18n.submit)}</span>
      </button>
    </div>
  </div>

  <script>
    const method = ${JSON.stringify(method)};
    const lang = ${JSON.stringify(lang)};
    const userId = ${JSON.stringify(userId)};
    const rubPerUsd = ${Number(RUB_PER_USD || 85)};
    const tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
    if (tg) { tg.expand(); tg.ready(); }

    const amountInput = document.getElementById("amount");
    const txInput = document.getElementById("txid");
    const rubValue = document.getElementById("rubValue");
    const statusBox = document.getElementById("statusBox");
    const copyBtn = document.getElementById("copyBtn");
    const confirmBtn = document.getElementById("confirmBtn");
    const confirmLabel = document.getElementById("confirmLabel");

    function showStatus(msg, isOk) {
      if (!statusBox) return;
      statusBox.style.display = "block";
      statusBox.style.background = isOk ? "rgba(16,185,129,.16)" : "rgba(244,63,94,.16)";
      statusBox.style.border = isOk ? "1px solid rgba(110,231,183,.45)" : "1px solid rgba(251,113,133,.45)";
      statusBox.style.color = isOk ? "#a7f3d0" : "#fecdd3";
      statusBox.textContent = msg;
    }

    const labels = {
      copied: ${JSON.stringify(i18n.copied)},
      processing: ${JSON.stringify(i18n.processing)},
      invalid: ${JSON.stringify(i18n.invalid)},
      converted: ${JSON.stringify(i18n.converted)},
    };

    function toRub(amount) { ${toRubScript} }
    function parseAmount(v) {
      const cleaned = String(v || "")
        .replace(/\u066b/g, ".")
        .replace(/\u066c/g, "")
        .replace(/[٠-٩]/g, d => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
        .replace(/[۰-۹]/g, d => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
        .replace(/,/g, ".");
      const n = Number(cleaned);
      if (!Number.isFinite(n) || n <= 0) return 0;
      return n;
    }
    function refreshRub() {
      const amount = parseAmount(amountInput.value);
      const rub = amount > 0 ? toRub(amount) : 0;
      const usd = rub > 0 ? (rub / rubPerUsd) : 0;
      rubValue.textContent = labels.converted + ": $" + usd.toFixed(2);
    }

    amountInput.addEventListener("input", refreshRub);
    refreshRub();

    copyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(document.getElementById("accountId").innerText.trim());
        const original = copyBtn.textContent;
        copyBtn.textContent = labels.copied + " ✓";
        setTimeout(() => { copyBtn.textContent = original; }, 1200);
      } catch (_) {}
    });

    confirmBtn.addEventListener("click", async () => {
      const amount = parseAmount(amountInput.value);
      const txid = String(txInput.value || "").trim();
      if (!amount || !txid) {
        showStatus(labels.invalid, false);
        if (tg && tg.showAlert) tg.showAlert(labels.invalid);
        return;
      }
      confirmBtn.classList.add("loading");
      confirmBtn.disabled = true;
      confirmLabel.textContent = labels.processing;
      const payload = {
        type: "gateway_topup",
        initData: tg?.initData || "",
        method,
        amount_local: Number(amount.toFixed(2)),
        amount_rub: Number(toRub(amount).toFixed(2)),
        tx_id: txid,
        sender_phone: txid,
        local_currency: ${JSON.stringify(currency)},
        user_id: userId || null,
      };
      if (tg?.initData) {
        try {
          showStatus(lang === "ar" ? "⏳ جاري مطابقة طلبك..." : "⏳ Matching your payment...", true);
          const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
          const timer = ctrl ? setTimeout(() => ctrl.abort(), 5000) : null;
          const resp = await fetch("/webapp/gateway-topup", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
            ...(ctrl ? { signal: ctrl.signal } : {}),
          }).finally(() => { if (timer) clearTimeout(timer); });
          const data = await resp.json().catch(() => ({}));
          if (data?.ok) {
            const okText = data.message || (lang === "ar" ? "✅ تم استلام الطلب بنجاح" : "✅ Payment submitted");
            showStatus(okText, true);
            if (tg.showAlert) tg.showAlert(okText);
            setTimeout(() => tg.close && tg.close(), 1000);
            return;
          }
          const errText = (data?.error === "no_matching_payment" || !data?.message)
            ? (lang === "ar" ? "لم تتم المطابقة" : "Payment not matched")
            : data.message;
          showStatus(errText, false);
        } catch (_) {
          showStatus(lang === "ar" ? "لم تتم المطابقة" : "Payment not matched", false);
        } finally {
          confirmBtn.classList.remove("loading");
          confirmBtn.disabled = false;
          confirmLabel.textContent = ${JSON.stringify(i18n.submit)};
        }
        return;
      }
      if (tg && tg.sendData) {
        tg.sendData(JSON.stringify(payload));
        setTimeout(() => tg.close && tg.close(), 400);
      } else {
        showStatus(lang === "ar" ? "يرجى فتح هذا النموذج من داخل بوت تيليجرام لإتمام الإيداع." : "Please open this form from inside the Telegram bot.", false);
        confirmBtn.classList.remove("loading");
        confirmBtn.disabled = false;
        confirmLabel.textContent = ${JSON.stringify(i18n.submit)};
      }
    });
  </script>
</body>
</html>`;

  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  res.end(html);
}

// يقبل الرسالة فقط إذا أكد خادم Gmail توقيع DKIM لنطاق باينانس
function isDkimVerified(source, fromAddress) {
  const headers = String(source || "").split(/\r?\n\r?\n/)[0].replace(/\r?\n[ \t]+/g, " ");
  const first = headers.split(/\r?\n/).find((line) => /^authentication-results:/i.test(line)) || "";
  if (!/^authentication-results:\s*mx\.google\.com\s*;/i.test(first)) return false;
  const domain = String(fromAddress.split("@")[1] || "").split(".").slice(-2).join(".");
  if (!domain) return false;
  const safe = domain.replace(/\./g, "\\.");
  return new RegExp(`dkim=pass[^;]*header\\.(?:i=[^\\s;]*@|d=)(?:[a-z0-9-]+\\.)*${safe}(?=[\\s;]|$)`, "i").test(first);
}

let isBinanceEmailPolling = false;

async function pollBinanceEmailsAndMatch(bot, appStore) {
  if (!GMAIL_IMAP_USER || !GMAIL_IMAP_APP_PASSWORD) return;
  if (isBinanceEmailPolling) return;
  isBinanceEmailPolling = true;

  const client = new ImapFlow({
    host: "imap.gmail.com",
    port: 993,
    secure: true,
    connectionTimeout: 15000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
    auth: {
      user: GMAIL_IMAP_USER,
      pass: GMAIL_IMAP_APP_PASSWORD,
    },
    logger: false,
  });

  try {
    await client.connect();
    await client.mailboxOpen("INBOX");

    const unseen = await client.search({ seen: false });
    for (const seq of unseen) {
      const msg = await client.fetchOne(seq, { envelope: true, source: true });
      const fromAddress = String(msg?.envelope?.from?.[0]?.address || "").toLowerCase();
      if (fromAddress !== BINANCE_EMAIL_FROM || !isDkimVerified(msg?.source, fromAddress)) {
        await client.messageFlagsAdd(seq, ["\\Seen"]);
        continue;
      }

      const source = String(msg?.source || "");
      const { txId, amountUsd } = parseBinanceEmailText(source);
      if (txId && amountUsd > 0) {
        const normalizedTxId = normalizeTxId(txId);
        let webhookRecord = null;
        if (typeof appStore.recordReceivedGatewayPayment === "function") {
          const recRes = appStore.recordReceivedGatewayPayment({
            method: "binance",
            hasTxId: true,
            txId,
            normalizedTxId,
            amountLocal: amountUsd,
            currency: "USD",
            sender: fromAddress,
            rawPreview: source.slice(0, 260),
            source: "gmail_imap",
          });
          webhookRecord = recRes.record;
        }
        const pendingTx = findPendingGatewayTransaction(appStore, "binance", txId);
        if (pendingTx && isAmountWithinTolerance(pendingTx.gatewayAmountLocal, amountUsd)) {
          await finalizeGatewayTopup(bot, appStore, pendingTx, "email", {
            amountLocal: amountUsd,
            currency: "USD",
            webhookRecordId: webhookRecord?.id || null,
          });
        }
      }

      await client.messageFlagsAdd(seq, ["\\Seen"]);
    }
  } catch (error) {
    logBotError("pollBinanceEmailsAndMatch", error);
  } finally {
    try { await client.logout(); } catch (_) {}
    isBinanceEmailPolling = false;
  }
}

function startBinanceEmailWatcher(bot, appStore) {
  if (!GMAIL_IMAP_USER || !GMAIL_IMAP_APP_PASSWORD) {
    return;
  }

  setInterval(() => {
    pollBinanceEmailsAndMatch(bot, appStore).catch((error) => {
      logBotError("startBinanceEmailWatcher.interval", error);
    });
  }, 60 * 1000);
}

let isBinanceApiSyncing = false;
let lastBinanceApiSyncAt = 0;

async function syncBinanceApiPayments(bot, appStore, options = {}) {
  let binanceApi = null;
  try {
    binanceApi = require("./binanceApiService");
  } catch (_) {
    return { ok: false, configured: false, reason: "module_unavailable" };
  }
  if (!binanceApi.isBinanceApiConfigured()) {
    return { ok: false, configured: false, reason: "not_configured" };
  }
  if (isBinanceApiSyncing) {
    return { ok: true, skipped: true, reason: "already_syncing" };
  }
  const now = Date.now();
  if (!options.force && now - lastBinanceApiSyncAt < 3000) {
    return { ok: true, skipped: true, reason: "cooldown" };
  }

  isBinanceApiSyncing = true;
  lastBinanceApiSyncAt = now;

  const summary = {
    ok: true,
    configured: true,
    payFetched: 0,
    payAdded: 0,
    payMatched: 0,
    spotFetched: 0,
    spotAdded: 0,
    spotMatched: 0,
    payError: "",
    spotError: "",
  };

  try {
    const startTime = Number(options.startTime || (now - 48 * 60 * 60 * 1000));
    const [payRes, spotRes] = await Promise.all([
      binanceApi.fetchIncomingPayTransactions({ startTime, limit: 50 }),
      binanceApi.fetchCompletedDeposits({ startTime, limit: 100 }),
    ]);

    const { publishIncomingGatewayAlert } = require("./channelService");

    if (payRes.ok && Array.isArray(payRes.items)) {
      summary.payFetched = payRes.items.length;
      for (const item of payRes.items) {
        const normalizedTxId = normalizeTxId(item.txId);
        if (!normalizedTxId || item.amountUsd <= 0) continue;

        const recRes = typeof appStore.recordReceivedGatewayPayment === "function"
          ? appStore.recordReceivedGatewayPayment({
              method: "binance",
              hasTxId: true,
              txId: item.txId,
              normalizedTxId,
              altTxIds: item.altTxIds || [],
              sender: item.payerId || item.orderType || "BinancePay",
              senderName: item.payerName || "",
              amountLocal: item.amountUsd,
              currency: "USD",
              rawPreview: `BinancePay ${item.amountCoin} ${item.coin} ($${item.amountUsd}) ${item.txId}`,
              source: "binance_api_pay",
            })
          : { record: null, isDuplicate: false };

        const webhookRecord = recRes.record;
        if (!recRes.isDuplicate && webhookRecord) {
          summary.payAdded += 1;
        }

        if (webhookRecord && !webhookRecord.claimed) {
          let pendingTx = null;
          const allCandidates = [item.txId, ...(Array.isArray(item.altTxIds) ? item.altTxIds : [])];
          for (const cand of allCandidates) {
            pendingTx = findPendingGatewayTransaction(appStore, "binance", cand);
            if (pendingTx) break;
          }
          if (pendingTx && isUsdAmountMatch(pendingTx.gatewayAmountLocal, item.amountUsd)) {
            const done = await finalizeGatewayTopup(bot, appStore, pendingTx, "binance_pay_api_auto", {
              amountLocal: item.amountUsd,
              currency: "USD",
              webhookRecordId: webhookRecord.id,
            });
            if (done) summary.payMatched += 1;
          } else if (
            !recRes.isDuplicate &&
            !webhookRecord.channelMessageId &&
            bot &&
            Number(item.transactionTime || now) >= now - 2 * 60 * 60 * 1000
          ) {
            const alertMeta = await publishIncomingGatewayAlert(bot, {
              methodAr: "Binance Pay (API)",
              amountLocal: item.amountUsd,
              currency: "USD",
              refValue: item.txId,
              senderName: item.payerName || "",
            });
            if (alertMeta?.messageId && typeof appStore.setReceivedGatewayPaymentChannelMessage === "function") {
              appStore.setReceivedGatewayPaymentChannelMessage(webhookRecord.id, alertMeta.chatId, alertMeta.messageId);
            }
          }
        }
      }
    } else if (!payRes.ok) {
      summary.payError = payRes.message || payRes.errorCode || "pay_api_error";
    }

    if (spotRes.ok && Array.isArray(spotRes.items)) {
      summary.spotFetched = spotRes.items.length;
      for (const item of spotRes.items) {
        const normalizedTxId = normalizeTxId(item.txId);
        if (!normalizedTxId || item.amountUsd <= 0) continue;

        const recRes = typeof appStore.recordReceivedGatewayPayment === "function"
          ? appStore.recordReceivedGatewayPayment({
              method: "crypto_binance",
              hasTxId: true,
              txId: item.txId,
              normalizedTxId,
              altTxIds: item.altTxIds || [],
              sender: `${item.coin}/${item.network}`,
              amountLocal: item.amountUsd,
              currency: "USD",
              rawPreview: `${item.amountCoin} ${item.coin} (${item.network}) = $${item.amountUsd}`,
              source: "binance_api_spot",
            })
          : { record: null, isDuplicate: false };

        const webhookRecord = recRes.record;
        if (!recRes.isDuplicate && webhookRecord) {
          summary.spotAdded += 1;
        }

        if (webhookRecord && !webhookRecord.claimed) {
          let pendingTx = null;
          const allCandidates = [item.txId, ...(Array.isArray(item.altTxIds) ? item.altTxIds : [])];
          for (const cand of allCandidates) {
            pendingTx = findPendingGatewayTransaction(appStore, "crypto_binance", cand);
            if (pendingTx) break;
          }
          if (pendingTx && isUsdAmountMatch(pendingTx.gatewayAmountLocal, item.amountUsd)) {
            const done = await finalizeGatewayTopup(bot, appStore, pendingTx, "binance_spot_api_auto", {
              amountLocal: item.amountUsd,
              currency: "USD",
              webhookRecordId: webhookRecord.id,
            });
            if (done) summary.spotMatched += 1;
          } else if (
            !recRes.isDuplicate &&
            !webhookRecord.channelMessageId &&
            bot &&
            Number(item.insertTime || now) >= now - 2 * 60 * 60 * 1000
          ) {
            const alertMeta = await publishIncomingGatewayAlert(bot, {
              methodAr: `إيداع كريبتو (${item.coin}/${item.network})`,
              amountLocal: item.amountUsd,
              currency: "USD",
              refValue: item.txId,
            });
            if (alertMeta?.messageId && typeof appStore.setReceivedGatewayPaymentChannelMessage === "function") {
              appStore.setReceivedGatewayPaymentChannelMessage(webhookRecord.id, alertMeta.chatId, alertMeta.messageId);
            }
          }
        }
      }
    } else if (!spotRes.ok) {
      summary.spotError = spotRes.message || spotRes.errorCode || "spot_api_error";
    }

    summary.ok = Boolean(payRes.ok || spotRes.ok);
    return summary;
  } catch (error) {
    logBotError("syncBinanceApiPayments", error);
    return {
      ok: false,
      configured: true,
      error: String(error?.message || error),
    };
  } finally {
    isBinanceApiSyncing = false;
  }
}

let binanceApiWatcherTimer = null;

function startBinanceApiWatcher(bot, appStore) {
  let configured = false;
  try {
    configured = require("./binanceApiService").isBinanceApiConfigured();
  } catch (_) {}
  if (!configured) {
    return false;
  }
  if (binanceApiWatcherTimer) {
    return true;
  }
  // Initial sync after startup settle, then every 45 seconds
  setTimeout(() => {
    syncBinanceApiPayments(bot, appStore, { reason: "startup_sync" }).catch((err) => {
      logBotError("startBinanceApiWatcher.startup", err);
    });
  }, 5000);
  binanceApiWatcherTimer = setInterval(() => {
    syncBinanceApiPayments(bot, appStore, { reason: "interval_45s" }).catch((err) => {
      logBotError("startBinanceApiWatcher.interval", err);
    });
  }, 45 * 1000);
  return true;
}

module.exports = {
  normalizeMethod,
  normalizeTxId,
  normalizePhoneOrAlt,
  getIgnoredReceiverAccounts,
  extractSenderPhoneOrAlt,
  parseGatewaySmsPayload,
  submitGatewayTopupRequest,
  checkAndFinalizePendingGatewayTopup,
  finalizeGatewayTopup,
  handleGatewayWebAppData,
  processSmsWebhook,
  parseResilientWebhookBody,
  isSmsWebhookAuthorized,
  inspectWebhookAuthAttempt,
  resolveConfiguredWebhookToken,
  validateTelegramWebAppInitData,
  renderGatewayWebAppPage,
  startBinanceEmailWatcher,
  syncBinanceApiPayments,
  startBinanceApiWatcher,
};
