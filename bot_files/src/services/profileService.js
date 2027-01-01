const {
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
} = require("../keyboards/mainMenuKeyboard");
const { getUserApiStats, revealUserApiKey } = require("./apiKeyService");
const { isAdminUser, PUBLIC_BASE_URL, getRuntimePublicBaseUrl } = require("../config");
const { getRecentErrors } = require("./errorLogger");
const {
  escapeHtml,
  formatUsd,
  formatRubInCurrency,
  getCurrencyMeta,
  formatUserBalance,
  getDisplayName,
  RUB_PER_USD,
} = require("../utils/formatters");
const { safeTelegramCall, isIgnorableTelegramError } = require("./telegramSafe");
const { getUserLang, t } = require("../locales");
const { getVipTier } = require("../utils/vip");
const { logBotError } = require("./errorLogger");
const {
  getRuntimeCustomEmojisConfig,
  renderCardEmoji,
  stripCustomEmojisFromHtml,
  stripCustomEmojiIconsFromMarkup,
  isCustomEmojiTelegramError,
  markCustomEmojisUnsupportedForRuntime,
} = require("./customEmojiService");

const FRAME = "━━━━━━━━━━━━━━━━━━━";

function vaultCard(title, lines, footer) {
  return [
    "💠  𝐓 𝐨 𝐩 𝐒 𝐈 𝐌  💠",
    FRAME,
    title,
    ...lines,
    FRAME,
    footer,
  ].join("\n");
}

async function sendOrEditMessage(bot, chatId, text, replyMarkup, messageId, scope, extraOptions = {}) {
  const hasLinkPreview = Boolean(extraOptions && extraOptions.linkPreviewOptions);
  const basePayload = {
    parse_mode: "HTML",
    reply_markup: replyMarkup,
    disable_web_page_preview: !hasLinkPreview,
  };
  if (hasLinkPreview) {
    basePayload.link_preview_options = extraOptions.linkPreviewOptions;
  }

  const tryCall = async (useFallback = false, dropPreview = false) => {
    const finalText = useFallback ? stripCustomEmojisFromHtml(text) : text;
    const finalMarkup = useFallback ? stripCustomEmojiIconsFromMarkup(replyMarkup) : replyMarkup;
    const finalPayload = {
      ...basePayload,
      reply_markup: finalMarkup,
    };
    if (dropPreview) {
      delete finalPayload.link_preview_options;
      finalPayload.disable_web_page_preview = true;
    }

    if (messageId) {
      try {
        const editRes = await bot.editMessageText(finalText, {
          chat_id: chatId,
          message_id: messageId,
          ...finalPayload,
        });
        if (editRes) return editRes;
      } catch (err) {
        if (!useFallback && isCustomEmojiTelegramError(err)) {
          throw err;
        }
        const low = String(err?.message || err).toLowerCase();
        if (!dropPreview && hasLinkPreview && (low.includes("link_preview") || low.includes("webpage_preview"))) {
          return await tryCall(useFallback, true);
        }
        if (isIgnorableTelegramError(err)) {
          if (low.includes("message is not modified")) {
            return null;
          }
        } else {
          logBotError(`${scope || "editMessageText"}`, err);
        }
      }
    }

    try {
      return await bot.sendMessage(chatId, finalText, finalPayload);
    } catch (err) {
      if (!useFallback && isCustomEmojiTelegramError(err)) {
        throw err;
      }
      const low = String(err?.message || err).toLowerCase();
      if (!dropPreview && hasLinkPreview && (low.includes("link_preview") || low.includes("webpage_preview"))) {
        return await tryCall(useFallback, true);
      }
      if (!isIgnorableTelegramError(err)) {
        logBotError(`${scope || "sendMessage"}`, err);
      }
      return null;
    }
  };

  try {
    return await tryCall(false, false);
  } catch (err) {
    if (isCustomEmojiTelegramError(err)) {
      markCustomEmojisUnsupportedForRuntime();
      return await tryCall(true, false);
    }
    return null;
  }
}

function buildMainMenuText(user) {
  const lang = getUserLang(user);
  const name = escapeHtml(getDisplayName(user, lang));
  const formattedBal = formatUserBalance(user);
  const cfg = getRuntimeCustomEmojisConfig();
  const brandLabel = escapeHtml(cfg?.botBrandLabel || "TᴏᴘSɪᴍ | API");
  const eHome = renderCardEmoji("card_home", "🏠", cfg);
  const eGreet = renderCardEmoji("card_greet", "💙", cfg);
  const eId = renderCardEmoji("card_id", "👤", cfg);
  const eBal = renderCardEmoji("card_balance", "💰", cfg);
  const eBrandL = renderCardEmoji("card_brand_left", "🧡", cfg);
  const eBrandR = renderCardEmoji("card_brand_right", "🧡", cfg);
  const RLM = "\u200F";

  if (lang === "en") {
    return [
      `• <b>Main Menu</b> ${eHome}`,
      `Welcome ${eGreet} <b>${name}</b> ${eGreet}`,
      "",
      `${eId} : <code>${user.userId}</code> •`,
      `${eBal} : <u>${formattedBal}</u> •`,
      "",
      `${eBrandL} <b>${brandLabel}</b> ${eBrandR}`,
    ].join("\n");
  }

  return [
    `${RLM}• <b>القائمة الرئيسية</b> ${eHome}`,
    `${RLM}أهلاً بك ${eGreet} <b>${name}</b> ${eGreet}`,
    "",
    `${RLM}${eId} : <code>${user.userId}</code> •`,
    `${RLM}${eBal} : <u>${formattedBal}</u> •`,
    "",
    `${eBrandL} <b>${brandLabel}</b> ${eBrandR}`,
  ].join("\n");
}

function buildDigitalHubText(lang = "ar", options = {}) {
  const hasOther = Boolean(options && options.hasOtherTgxServices);
  if (lang === "en") {
    return [
      "🟢 <b>Boost & Digital Services</b>",
      FRAME,
      "Fast, organized access to every active service:",
      "",
      "• 🚀 <b>Account Boost</b> — Instant social growth",
      "• ⭐ <b>Buy Telegram Stars</b>",
      "• 💎 <b>Telegram Premium</b>",
      "• 💻 <b>Software Subscriptions</b>",
      "• 📱 <b>App Top-up</b>",
      "• 🎮 <b>Game Top-up</b>",
      "• 💳 <b>Buy Gift Cards</b>",
      ...(hasOther ? ["• ➕ <b>Other Available Services</b>"] : []),
      "",
      "<i>💵 All prices are unified in US Dollars ($ USD).</i>",
      FRAME,
      "⬇️ Choose a service below:",
    ].join("\n");
  }

  return [
    "🟢 <b>الرشق والخدمات الرقمية</b>",
    FRAME,
    "وصول سريع ومنظم لجميع الخدمات المتوفرة:",
    "",
    "• 🚀 <b>رشق الحسابات</b> — نمو وتفاعل سريع",
    "• ⭐ <b>شراء نجوم تيليجرام</b>",
    "• 💎 <b>اشتراكات بريميوم</b>",
    "• 💻 <b>اشتراكات البرامج</b>",
    "• 📱 <b>شحن التطبيقات</b>",
    "• 🎮 <b>شحن الألعاب</b>",
    "• 💳 <b>شراء البطائق</b>",
    ...(hasOther ? ["• ➕ <b>خدمات إضافية متوفرة</b>"] : []),
    "",
    "<i>💵 جميع الأسعار موحدة بالدولار الأمريكي ($ USD) فقط.</i>",
    FRAME,
    "⬇️ اختر الخدمة المطلوبة من الأزرار أدناه:",
  ].join("\n");
}

function buildApiKeyText(user, appStore = null) {
  const lang = getUserLang(user);
  const name = escapeHtml(getDisplayName(user, lang));
  const plainKey = appStore && typeof appStore.getUserPlainApiKey === "function"
    ? appStore.getUserPlainApiKey(user?.userId)
    : revealUserApiKey(user);
  const stats = getUserApiStats(user, appStore);
  const balanceUsdLabel = formatUserBalance(user || { balance: stats.balance });
  const todaySpentUsdLabel = formatRubInCurrency(stats.todaySpent, "USD", RUB_PER_USD);
  const limitLabel = stats.dailyLimitRub > 0
    ? `${formatRubInCurrency(stats.dailyLimitRub, "USD", RUB_PER_USD)} USD`
    : (lang === "en" ? "Unlimited" : "غير محدود");
  const ipLabel = stats.allowedIps.length > 0
    ? stats.allowedIps.map((ip) => escapeHtml(ip)).join(", ")
    : (lang === "en" ? "All IPs allowed" : "غير مقيّد (الكل مسموح)");
  const statusLabel = !stats.hasKey
    ? (lang === "en" ? "⚪ Not Created" : "⚪ لم يُنشأ بعد")
    : stats.paused
      ? (lang === "en" ? "🔴 Paused" : "🔴 متوقف مؤقتاً")
      : (lang === "en" ? "🟢 Active" : "🟢 يعمل");

  if (lang === "en") {
    return [
      "🔑 <b>TopSIM API Control Panel</b>",
      FRAME,
      `Welcome, <b>${name}</b>!`,
      "",
      plainKey
        ? `🔐 <b>Your API Key (tap to copy):</b>\n<code>${escapeHtml(plainKey)}</code>`
        : "You haven't created an API key yet.",
      ...(plainKey ? ["⚠️ <i>Keep this key strictly private and never share it.</i>"] : []),
      "",
      `⚡ <b>Status:</b> ${statusLabel}`,
      FRAME,
      "📊 <b>Account & Usage Summary</b>",
      `• 💰 <b>Balance:</b> <code>${balanceUsdLabel} USD</code>`,
      `• 🏷 <b>API Discount:</b> <code>${stats.discountPercent}%</code>`,
      `• 📦 <b>Total Orders:</b> <code>${stats.totalOrders}</code>`,
      `• 🗓 <b>Today:</b> <code>${stats.todayOrders}</code> orders | <code>${todaySpentUsdLabel} USD</code>`,
      `• 📈 <b>Daily Limit:</b> <code>${escapeHtml(limitLabel)}</code>`,
      `• 🛡 <b>IP Restriction:</b> <code>${ipLabel}</code>`,
      FRAME,
      "Use the buttons below to manage your API key securely.",
    ].join("\n");
  }

  return [
    "🔑 <b>لوحة إدارة TopSIM API</b>",
    FRAME,
    `أهلاً بك <b>${name}</b> 👋`,
    "",
    plainKey
      ? `🔐 <b>مفتاح API الخاص بك (اضغط للنسخ):</b>\n<code>${escapeHtml(plainKey)}</code>`
      : "لم تقم بإنشاء مفتاح API حتى الآن.",
    ...(plainKey ? ["⚠️ <i>تنبيه أمني: احتفظ بهذا المفتاح سرياً ولا تشاركه مع أي جهة.</i>"] : []),
    "",
    `⚡ <b>حالة المفتاح:</b> ${statusLabel}`,
    FRAME,
    "📊 <b>ملخص الإحصائيات والحدود</b>",
    `• 💰 <b>الرصيد:</b> <code>${balanceUsdLabel} USD</code>`,
    `• 🏷 <b>الخصم:</b> <code>${stats.discountPercent}%</code>`,
    `• 📦 <b>الطلبات:</b> <code>${stats.totalOrders}</code>`,
    `• 🗓 <b>اليوم:</b> <code>${stats.todayOrders}</code> عملية | <code>${todaySpentUsdLabel} USD</code>`,
    `• 📈 <b>الحد اليومي:</b> <code>${escapeHtml(limitLabel)}</code>`,
    `• 🛡 <b>تقييد IP:</b> <code>${ipLabel}</code>`,
    FRAME,
    "⬇️ يمكنك إدارة المفتاح وفتح مستندات الربط الكاملة من الأزرار أدناه.",
  ].join("\n");
}

function buildApiKeyRegenConfirmText(lang = "ar") {
  if (lang === "en") {
    return [
      "⚠️ <b>Confirm API Key Change</b>",
      FRAME,
      "Changing your API key will <b>immediately revoke</b> the current key.",
      "Any external website or bot using the old key will stop working until updated.",
      FRAME,
      "Are you sure you want to continue?",
    ].join("\n");
  }

  return [
    "⚠️ <b>تأكيد تغيير مفتاح API</b>",
    FRAME,
    "سيؤدي تغيير المفتاح إلى <b>إلغاء المفتاح الحالي فوراً</b>.",
    "أي موقع أو بوت مربوط بالمفتاح القديم سيتوقف عن العمل حتى تضع المفتاح الجديد.",
    FRAME,
    "هل أنت متأكد من المتابعة؟",
  ].join("\n");
}

function getPolicyBannerUrl() {
  const version = String(process.env.WEBAPP_VERSION || "2027-01-01-2");
  const base = String(
    (typeof getRuntimePublicBaseUrl === "function" ? getRuntimePublicBaseUrl() : "") || PUBLIC_BASE_URL || ""
  ).trim();
  if (!base || !/^https:\/\//i.test(base)) return "";
  return `${base.replace(/\/+$/, "")}/webapp/assets/policy_banner.jpg?v=${encodeURIComponent(version)}`;
}

function buildPolicyText(lang) {
  if (lang === "en") {
    const sections = [
      [
        "🔹 <b>1. Our Digital Services</b>",
        "• Ready Telegram & WhatsApp numbers, Social Boost, Telegram Stars, Telegram Premium, game & app top-ups, software subscriptions, digital gift cards, Mini Apps, and developer API.",
      ],
      [
        "🔒 <b>2. Privacy & Data Protection</b>",
        "• We store only what is needed to run your account: Telegram ID, username, balance, orders, payment references, and support tickets.\n• Providers receive only minimal order details. We never ask for your password.",
      ],
      [
        "💰 <b>3. Balance & Deposits</b>",
        "• All balances and prices are unified in USD ($).\n• Deposit only through listed methods and exact networks. Do not resend the same TxID/receipt twice or transfer below the minimum.",
      ],
      [
        "↩️ <b>4. Refunds & Returns</b>",
        "• If an automated order fails or no code arrives, the amount refunds instantly to your bot wallet.\n• Refunds to original payment methods depend on order review and provider status.",
      ],
      [
        "📱 <b>5. Ready Numbers (TG & WA)</b>",
        "• Cancel anytime strictly before the OTP code arrives for a full instant refund.\n• Once the code is delivered, the order is final. Enable 2FA and add a recovery email immediately after login.",
      ],
      [
        "🛡 <b>6. Post-Activation Bans</b>",
        "• We are not responsible for bans caused by spam, rapid actions, bad VPNs, or violating platform policies.\n• Use clean devices and follow platform limits to protect your account.",
      ],
      [
        "🎮 <b>7. Game, App & Card Top-Ups</b>",
        "• Verify Player ID, Server/Zone, and package before confirming.\n• Orders sent to wrong IDs or revealed gift card codes cannot be canceled or refunded.",
      ],
      [
        "⭐ <b>8. Stars & Premium Orders</b>",
        "• Double-check the exact @username before paying.\n• Delivered Telegram Stars and Premium activations are automatic and cannot be reversed or moved to another account.",
      ],
      [
        "🚀 <b>9. Social Boost (SMM) Links</b>",
        "• Keep the target profile or post public throughout delivery.\n• Private, deleted, or renamed links—and duplicate orders on the same link—are not eligible for refunds.",
      ],
      [
        "♻️ <b>10. Speed, Drops & Refill</b>",
        "• Delivery speed and drop protection follow the selected server description.\n• Refill applies strictly to guaranteed services within their stated refill period.",
      ],
      [
        "💸 <b>11. Internal Balance Transfers</b>",
        "• User-to-user balance transfers are instant and irreversible once confirmed.\n• Always verify the recipient ID and amount carefully before sending.",
      ],
      [
        "📊 <b>12. Pricing & Live Stock</b>",
        "• Prices are listed in USD ($) and update automatically with provider rates and live stock.\n• The exact price shown at confirmation is the price charged.",
      ],
      [
        "🔌 <b>13. API & Fair Use</b>",
        "• Keep your API key confidential; use IP limits and daily spending caps.\n• Fraud, abuse, or fake multi-accounts result in permanent account suspension.",
      ],
      [
        "⚙️ <b>14. Delays, Updates & Support</b>",
        "• If an order shows pending, wait and check status before reordering.\n• Contact Support with your order ID for fast help. Continued use means acceptance of this policy and its updates.",
      ],
    ];
    return [
      "<b>💠 TopSIM | API — Usage Policy</b>",
      "<b>Privacy, Refunds & Service Terms</b>",
      "<i>Tap any section below to expand and read full details:</i>",
      "",
      ...sections.map(([title, body]) => `${title}\n<blockquote expandable>${body}</blockquote>`),
      "",
      "✅ <b>Using TopSIM means you agree to all terms above.</b>",
    ].join("\n\n");
  }

  const sections = [
    [
      "🔹 <b>1. خدماتنا الرقمية</b>",
      "• أرقام تيليجرام وواتساب جاهزة، رشق الحسابات، نجوم تيليجرام، اشتراكات بريميوم، شحن الألعاب والتطبيقات، اشتراكات البرامج، البطائق الرقمية، التطبيقات المصغرة، وواجهة API.",
    ],
    [
      "🔒 <b>2. الخصوصية وحماية البيانات</b>",
      "• نحفظ فقط ما يلزم لتشغيل حسابك: آيدي تيليجرام، اليوزر، الرصيد، الطلبات، عمليات الدفع ومراسلات الدعم.\n• لا يصل للمزودين إلا أقل بيانات لازمة للتنفيذ، ولا نطلب كلمة مرورك أبداً.",
    ],
    [
      "💰 <b>3. الرصيد والشحن والإيداع</b>",
      "• العملة المعتمدة هي الدولار ($ USD) فقط.\n• اشحن عبر الطرق المتاحة والشبكة الصحيحة بدقة. لا ترسل رقم العملية أو الإيصال مرتين، ولا تحوّل أقل من الحد الأدنى.",
    ],
    [
      "↩️ <b>4. سياسة الاسترداد والإرجاع</b>",
      "• عند فشل أي طلب تلقائياً أو عدم وصول الكود، يُعاد المبلغ المستحق فوراً إلى رصيدك داخل البوت.\n• الإعادة لوسيلة الدفع الأصلية تخضع لمراجعة السجلات وحالة المزود.",
    ],
    [
      "📱 <b>5. الأرقام الجاهزة (تيليجرام وواتساب)</b>",
      "• يمكنك الإلغاء واسترجاع كامل الرصيد فوراً قبل وصول كود التفعيل فقط.\n• بعد وصول الكود يُعد الطلب مكتملاً ونهائياً؛ يُنصح بتفعيل التحقق بخطوتين (2FA) وبريد استرداد فوراً.",
    ],
    [
      "🛡 <b>6. مسؤولية الحظر بعد التفعيل</b>",
      "• البوت غير مسؤول عن حظر الرقم بسبب الرسائل المزعجة أو النشاط المخالف أو VPN غير مناسب أو تغيير الإعدادات دفعة واحدة.\n• حافظ على استخدام طبيعي لحماية حسابك.",
    ],
    [
      "🎮 <b>7. شحن الألعاب والتطبيقات والبطائق</b>",
      "• تأكد من رقم الـ ID والمنطقة (Server) والباقة بدقة قبل التأكيد.\n• الطلبات المرسلة إلى ID خاطئ، أو أكواد البطائق بعد إظهارها، غير قابلة للاسترجاع.",
    ],
    [
      "⭐ <b>8. نجوم تيليجرام وبريميوم</b>",
      "• تحقق من صحة @اليوزرنيم قبل الدفع والتأكد أنه للمستلم المطلوب.\n• بعد الإرسال التلقائي لا يمكن الإلغاء أو الاستبدال أو نقل الاشتراك لحساب آخر.",
    ],
    [
      "🚀 <b>9. خدمات الرشق (SMM) والروابط</b>",
      "• يجب أن يكون الحساب أو المنشور عاماً (Public) طوال مدة التنفيذ.\n• لا تعويض للروابط الخاصة أو المحذوفة أو التي تغيّر يوزرها، أو تكرار طلبين لنفس الرابط.",
    ],
    [
      "♻️ <b>10. السرعة والنقص والضمان (Refill)</b>",
      "• سرعة التنفيذ واحتمال النقص تختلف حسب السيرفر المختار.\n• التعويض يشمل فقط الخدمات المرفقة بضمان صريح وضمن مدة الضمان المحددة في الوصف.",
    ],
    [
      "💸 <b>11. تحويل الرصيد بين المستخدمين</b>",
      "• التحويل الداخلي فوري ونهائي ولا يمكن التراجع عنه بعد التأكيد.\n• تحقق جيداً من آيدي المستلم والمبلغ قبل إرسال أي حوالة.",
    ],
    [
      "📊 <b>12. الأسعار وتوفر المخزون</b>",
      "• جميع الأسعار بالدولار ($ USD) وتتحدث تلقائياً حسب تكلفة المزودين وتوفر الكميات.\n• السعر المعتمد للخصم هو السعر الظاهر لحظة تأكيد الطلب.",
    ],
    [
      "🔌 <b>13. واجهة المطورين (API) والاستخدام العادل</b>",
      "• مفتاح API سري ومسؤوليتك الكاملة؛ فعّل تقييد IP والحد اليومي لحمايته.\n• يمنع التحايل أو تعدد الحسابات الوهمية، وأي مخالفة تؤدي لإيقاف الحساب نهائياً.",
    ],
    [
      "⚙️ <b>14. الأعطال والتحديثات والدعم الفني</b>",
      "• إذا كان الطلب قيد المعالجة انتظر قليلاً وتحقق من حالته قبل إعادة الطلب.\n• للدعم السريع أرسل رقم الطلب ولقطة شاشة. استمرارك في الاستخدام يعني موافقتك على هذه السياسة.",
    ],
  ];
  return [
    "<b>💠 TopSIM | API — سياسة الاستخدام</b>",
    "<b>الخصوصية والاسترداد وشروط الخدمة</b>",
    "<i>اضغط على أي قسم أدناه لفتحه وقراءة التفاصيل كاملة:</i>",
    "",
    ...sections.map(([title, body]) => `${title}\n<blockquote expandable>${body}</blockquote>`),
    "",
    "✅ <b>باستمرارك في استخدام TopSIM فأنت توافق على جميع البنود أعلاه.</b>",
  ].join("\n\n");
}

function buildMoreText(lang) {
  if (lang === "en") {
    return vaultCard(
      "🎛 <b>More Options & Settings</b>",
      [
        "Manage your referral rewards, general settings, language, official channels, and live platform tools.",
        "Every section is organized below by priority for fast access.",
      ],
      "⬇️ Choose a section below ⬇️"
    );
  }

  return vaultCard(
    "🎛 <b>المزيد من الخيارات والإعدادات</b>",
    [
      "تحكّم في برنامج الإحالة والأرباح، الإعدادات العامة، لغة البوت، القنوات الرسمية، والإحصائيات بكل سهولة.",
      "تم ترتيب الأقسام عمودياً حسب الأولوية للوصول السريع.",
    ],
    "⬇️ اختر القسم المطلوب من الأزرار أدناه ⬇️"
  );
}

function buildAccountText(user) {
  const lang = getUserLang(user);
  const username = user.username ? `@${escapeHtml(user.username)}` : (lang === "ar" ? "غير متوفر" : "Not set");
  const curMeta = getCurrencyMeta("USD");
  const displayBal = formatUserBalance(user);

  if (lang === "ar") {
    return vaultCard(
      "♦️ ❨ الـمـلـــف الـشـخـصـــي ❩ ♦️",
      [
        `👤 الاسم: ${escapeHtml(getDisplayName(user, lang))}`,
        `🔖 المعرف: ${username}`,
        `🆔 الآيدي: <code>${user.userId}</code>`,
        `💵 العملة المعتمدة: ${curMeta.flag} <b>${curMeta.name_ar}</b>`,
        `💰 رصيدك الحالي: <code>${displayBal}</code>`,
      ],
      "⬇️ جميع الأسعار والأرصدة موحدة بالدولار ($ USD) ⬇️"
    );
  }

  return vaultCard(
    "♦️ ❨ P E R S O N A L  P R O F I L E ❩ ♦️",
    [
      `👤 Name: ${escapeHtml(getDisplayName(user, lang))}`,
      `🔖 Username: ${username}`,
      `🆔 ID: <code>${user.userId}</code>`,
      `💵 Currency: ${curMeta.flag} <b>${curMeta.name_en}</b>`,
      `💰 Balance: <code>${displayBal}</code>`,
    ],
    "⬇️ All prices and balances are unified in US Dollars ($ USD) ⬇️"
  );
}

function buildHistoryText(lang, transactions) {
  const body = transactions.length
    ? transactions
      .slice(0, 5)
      .map((tx, index) => {
        const status = String(tx.status || (lang === "ar" ? "مكتملة" : "Completed"));
        const service = String(tx.serviceKey || tx.type || "-");
        const amountUsdText = String(tx.currency || "").toUpperCase() === "USD"
          ? `$${formatUsd(Number(tx.amount || 0))}`
          : formatRubInCurrency(Number(tx.amount || 0), "USD", RUB_PER_USD);
        return `${index + 1}️⃣ ${escapeHtml(service)} - ${amountUsdText} - ${escapeHtml(status)}`;
      })
      .join("\n")
    : (lang === "ar" ? "لا توجد عمليات حالياً." : "No operations found yet.");

  if (lang === "ar") {
    return vaultCard(
      "♦️ ❨ سـجـــل عـمـلـيـاتـــي ❩ ♦️",
      [
        "💡 يعرض هذا السجل آخر 5 عمليات قمت بها.",
        "💡 للحصول على تفاصيل أقدم، تواصل مع الدعم.",
        body,
      ],
      "⬇️ يمكنك متابعة حالة طلباتك الحالية من هنا ⬇️"
    );
  }

  return vaultCard(
    "♦️ ❨ M Y  O P E R A T I O N S  L O G ❩ ♦️",
    [
      "💡 This section shows your latest 5 operations.",
      "💡 For older records, contact support.",
      body,
    ],
    "⬇️ You can track your current requests here ⬇️"
  );
}

function buildVipInfoText(user) {
  const lang = getUserLang(user);
  return [
    `<b>${t(lang, "account_vip_title")}</b>`,
    "",
    t(lang, "account_vip_body"),
    "",
    `🏅 ${escapeHtml(getVipTier(user.totalDeposits))}`,
  ].join("\n");
}

function buildReferralText(lang, user, botUsername) {
  const link = `https://t.me/${botUsername}?start=${user.userId}`;
  const bonusLabel = formatRubInCurrency(0.5, "USD", RUB_PER_USD, { precise: true });

  if (lang === "ar") {
    return [
      vaultCard(
        "♦️ ❨ نـظـــام الإحـالـــة والـربـــح ❩ ♦️",
        [
          `💡 اربح (${bonusLabel}) فور دخول أي شخص عبر رابطك.`,
          "💡 ستحصل على (5%) من إجمالي مشترياته مدى الحياة.",
          "💡 ضاعف أرباحك بمشاركة الرابط في المجموعات والقنوات.",
        ],
        "⬇️ يرجى اختيار الإجراء المطلوب من القائمة أدناه ⬇️"
      ),
      "",
      `🔗 رابطك الخاص: <code>${link}</code>`,
      "📋 يمكنك نسخ الرابط ومشاركته مباشرة.",
    ].join("\n");
  }

  return [
    vaultCard(
      "♦️ ❨ R E F E R R A L  &  E A R N I N G S ❩ ♦️",
      [
        `💡 Earn (${bonusLabel}) when someone joins via your link.`,
        "💡 Get 5% from their total purchases for life.",
        "💡 Share your link in groups/channels to grow profits.",
      ],
      "⬇️ Please choose an action from the menu below ⬇️"
    ),
    "",
    `🔗 Your referral link: <code>${link}</code>`,
    "📋 Copy and share it directly.",
  ].join("\n");
}

function buildReferralStatsText(lang, payload) {
  const earningsUsd = formatRubInCurrency(payload.totalEarnings || 0, "USD", RUB_PER_USD);
  if (lang === "ar") {
    return vaultCard(
      "♦️ ❨ إحـصـائـيـــات فـريـقـــك ❩ ♦️",
      [
        `👥 إجمالي الدعوات: ${payload.totalInvites} مستخدم.`,
        `🛍️ المستخدمين النشطين (قاموا بالشراء): ${payload.activeUsers} مستخدم.`,
        `💰 إجمالي الأرباح المكتسبة: ${earningsUsd}.`,
      ],
      "⬇️ استمر في النشر لزيادة أرباحك اليومية ⬇️"
    );
  }

  return vaultCard(
    "♦️ ❨ Y O U R  T E A M  S T A T S ❩ ♦️",
    [
      `👥 Total invites: ${payload.totalInvites} users.`,
      `🛍️ Active users (purchased): ${payload.activeUsers} users.`,
      `💰 Total earnings: ${earningsUsd}.`,
    ],
    "⬇️ Keep sharing to increase your daily earnings ⬇️"
  );
}

function buildSettingsText(lang) {
  const curMeta = getCurrencyMeta("USD");
  const curLine = lang === "ar"
    ? `💵 <b>العملة المعتمدة:</b> ${curMeta.flag} ${curMeta.name_ar}`
    : `💵 <b>Active Currency:</b> ${curMeta.flag} ${curMeta.name_en}`;
  return [`<b>${t(lang, "settings_title")}</b>`, "", curLine, "", t(lang, "settings_body")].join("\n");
}

function buildCurrencyText(lang) {
  const curMeta = getCurrencyMeta("USD");
  if (lang === "en") {
    return vaultCard(
      "💵 Bot Currency",
      [
        `Active Currency: ${curMeta.flag} <b>${curMeta.name_en}</b>`,
        "",
        "All balances, numbers, boost packages, cards, and top-ups use US Dollars ($ USD) only.",
      ],
      "USD pricing stays locked for consistent rates."
    );
  }
  return vaultCard(
    "💵 عملة البوت المعتمدة",
    [
      `العملة الحالية: ${curMeta.flag} <b>${curMeta.name_ar}</b>`,
      "",
      "جميع الأرصدة والأسعار في البوت والخدمات والتطبيق المصغر موحدة بالدولار الأمريكي ($ USD) فقط.",
    ],
    "تم اعتماد الدولار ($) لضمان ثبات ووضوح جميع الأسعار."
  );
}

function buildChannelsText(lang) {
  return [`<b>${t(lang, "channels_title")}</b>`, "", t(lang, "channels_body")].join("\n");
}

function buildPublicStatsText(lang, stats) {
  return [
    `<b>${t(lang, "stats_title")}</b>`,
    "",
    `${t(lang, "stats_users")}: ${stats.totalUsers}`,
    `${t(lang, "stats_transactions")}: ${stats.totalTransactions}`,
    `${t(lang, "stats_services")}: ${stats.activeServices}`,
  ].join("\n");
}

function buildTransferText(lang) {
  if (lang === "ar") {
    return vaultCard(
      "♦️ ❨ تـحـويـــل الـرصـيـــد ❩ ♦️",
      [
        "💡 خدمة تتيح لك إرسال الرصيد لأصدقائك داخل البوت بالدولار ($).",
        "💡 التحويل فوري، والحد الأدنى للتحويل هو ($0.50 USD).",
        "💡 لا يمكن التراجع عن الحوالة بعد تأكيدها.",
      ],
      "⬇️ يرجى اختيار الإجراء المطلوب ⬇️"
    );
  }

  return vaultCard(
    "♦️ ❨ B A L A N C E  T R A N S F E R ❩ ♦️",
    [
      "💡 Send USD ($) balance to friends inside the bot.",
      "💡 Transfer is instant. Minimum amount is $0.50 USD.",
      "💡 This operation cannot be reversed after confirmation.",
    ],
    "⬇️ Please choose the required action ⬇️"
  );
}

function buildTransferPromptText(lang) {
  if (lang === "ar") {
    return vaultCard(
      "♦️ ❨ بـيـانـات الـمـسـتـلـــم ( 1 / 2 ) ❩ ♦️",
      [
        "💡 يرجى التأكد من الآيدي (ID) بشكل دقيق جداً.",
        "💡 أي خطأ في الرقم قد يرسل الرصيد لشخص آخر.",
        "💡 الآيدي يتكون من أرقام فقط (مثال: 123456789).",
        "💡 السطر الأول: آيدي المستخدم",
        "💡 السطر الثاني: المبلغ بالدولار ($)",
      ],
      "⬇️ أرسل الآيدي والمبلغ بالدولار في رسالة واحدة ⬇️"
    );
  }

  return vaultCard(
    "♦️ ❨ R E C E I V E R  D A T A  ( 1 / 2 ) ❩ ♦️",
    [
      "💡 Verify the receiver ID carefully.",
      "💡 Any mistake may send balance to another user.",
      "💡 ID must contain digits only (example: 123456789).",
      "💡 Line 1: User ID",
      "💡 Line 2: Amount in USD ($)",
    ],
    "⬇️ Send receiver ID and USD amount in one message ⬇️"
  );
}

function buildTransferConfirmText(lang, payload) {
  const amountUsd = formatUsd(payload.amountUsd ?? payload.amount ?? 0);
  if (lang === "ar") {
    return vaultCard(
      "♦️ ❨ تـأكـيـــد الـحـوالـــة ❩ ♦️",
      [
        `📤 من حسابك: ${escapeHtml(payload.senderName)}`,
        `📥 إلى حساب: ${escapeHtml(payload.receiverName)} (ID: ${payload.receiverId})`,
        `💵 المبلغ المراد تحويله: $${amountUsd} USD`,
      ],
      "⬇️ يرجى المراجعة والضغط على تأكيد لإرسال الحوالة ⬇️"
    );
  }

  return vaultCard(
    "♦️ ❨ T R A N S F E R  C O N F I R M A T I O N ❩ ♦️",
    [
      `📤 From: ${escapeHtml(payload.senderName)}`,
      `📥 To: ${escapeHtml(payload.receiverName)} (ID: ${payload.receiverId})`,
      `💵 Amount: $${amountUsd} USD`,
    ],
    "⬇️ Please review and confirm to send the transfer ⬇️"
  );
}

function buildTransferHistoryText(lang, transfers) {
  const body = transfers.length
    ? transfers.slice(0, 10).map((tx, index) => {
      const directionAr = tx.type === "transfer_out" ? "إرسال" : "استلام";
      const directionEn = tx.type === "transfer_out" ? "Sent" : "Received";
      const direction = lang === "ar" ? directionAr : directionEn;
      const date = tx.createdAt || "-";
      const amountLabel = String(tx.currency || "").toUpperCase() === "USD"
        ? `$${formatUsd(tx.amount || 0)} USD`
        : `${formatRubInCurrency(tx.amount || 0, "USD", RUB_PER_USD)} USD`;
      return `${index + 1}. ${direction} - ${amountLabel} - ${date}`;
    }).join("\n")
    : (lang === "ar" ? "لا توجد حوالات حتى الآن." : "No transfer records yet.");

  if (lang === "ar") {
    return vaultCard("♦️ ❨ سـجـــل الـحـوالـــات ❩ ♦️", [body], "⬇️ يمكنك بدء تحويل جديد في أي وقت ⬇️");
  }

  return vaultCard("♦️ ❨ T R A N S F E R  H I S T O R Y ❩ ♦️", [body], "⬇️ You can start a new transfer at any time ⬇️");
}

function buildNotificationText(lang, enabled) {
  if (lang === "ar") {
    return vaultCard(
      "♦️ ❨ إعـــدادات الإشـعـــارات ❩ ♦️",
      [
        `🔔 حالة إشعارات العروض: ${enabled ? "مفعلة" : "متوقفة"}`,
        "💡 يمكنك تفعيل أو إيقاف رسائل العروض في أي وقت.",
      ],
      "⬇️ اختر الإجراء المناسب ⬇️"
    );
  }

  return vaultCard(
    "♦️ ❨ N O T I F I C A T I O N  S E T T I N G S ❩ ♦️",
    [
      `🔔 Promotional alerts: ${enabled ? "Enabled" : "Disabled"}`,
      "💡 You can turn promotional messages on/off anytime.",
    ],
    "⬇️ Choose the required action ⬇️"
  );
}

function buildGiftPromptText(lang) {
  if (lang === "ar") {
    return vaultCard(
      "♦️ ❨ اسـتـــرداد كـــود هـديـــة ❩ ♦️",
      [
        "💡 أدخل كود الهدية كما وصلك تماماً.",
        "💡 في حال نجاح الكود سيتم إضافة الرصيد فوراً.",
      ],
      "⬇️ أرسل كود الهدية الآن ⬇️"
    );
  }

  return vaultCard(
    "♦️ ❨ R E D E E M  G I F T  C O D E ❩ ♦️",
    [
      "💡 Enter the gift code exactly as provided.",
      "💡 Successful redemption adds balance instantly.",
    ],
    "⬇️ Send your gift code now ⬇️"
  );
}

function buildAdminPanelText(lang, appStore = null) {
  if (!appStore) {
    return [
      "👑 <b>لوحة إدارة المالك الشاملة</b>",
      FRAME,
      "اختر القسم المطلوب لإدارة البوت بالكامل.",
    ].join("\n");
  }

  const fin = typeof appStore.getCustomerFinancialSummary === "function"
    ? appStore.getCustomerFinancialSummary()
    : { totalUsers: 0, totalRub: 0, totalLiabilityUsd: 0, todayProfitsRub: 0 };

  const waCfg = appStore.getServiceSetting ? appStore.getServiceSetting("whatsapp_ready") : { enabled: true };
  const tgCfg = appStore.getServiceSetting ? appStore.getServiceSetting("telegram_ready") : { enabled: true };
  const smmCfg = appStore.getServiceSetting ? appStore.getServiceSetting("social_boost") : { enabled: true };
  const errCount = (getRecentErrors(20) || []).length;

  const waCount = Object.keys(appStore.getWaReadyProviders ? appStore.getWaReadyProviders() : {}).length;
  const tgCount = Object.keys(appStore.getTgReadyProviders ? appStore.getTgReadyProviders() : {}).length;
  const smmCount = (appStore.getSmmProviders ? appStore.getSmmProviders() : []).length;

  const isMaintenance = typeof appStore.isMaintenanceMode === "function" ? appStore.isMaintenanceMode() : false;
  const maintenanceLabel = typeof appStore.getMaintenanceMessage === "function" ? appStore.getMaintenanceMessage() : "Bot stopped update";

  const todayProfitsUsd = formatRubInCurrency(fin.todayProfitsRub || 0, "USD", RUB_PER_USD);

  return [
    "👑 <b>مركز قيادة المالك (سري للمالك فقط)</b>",
    FRAME,
    `🚦 <b>حالة البوت:</b> ${isMaintenance ? `🔴 <b>متوقف للصيانة</b> (<code>${maintenanceLabel}</code>)` : "🟢 <b>يعمل بشكل طبيعي</b>"}`,
    `👥 <b>العملاء:</b> <code>${fin.totalUsers}</code> | <b>محافظ العملاء:</b> <code>$${formatUsd(fin.totalLiabilityUsd)}</code>`,
    `💹 <b>أرباح اليوم:</b> <code>${todayProfitsUsd}</code> | ⚠️ <b>أخطاء مسجلة:</b> <code>${errCount}</code>`,
    FRAME,
    `${waCfg.enabled !== false ? "🟢" : "🔴"} <b>جاهز WhatsApp:</b> ${waCfg.enabled !== false ? "مفعّل" : "متوقف"} (${waCount} موقع | +${waCfg.profitMarginPercent ?? 30}%)`,
    `${tgCfg.enabled !== false ? "🟢" : "🔴"} <b>جاهز Telegram:</b> ${tgCfg.enabled !== false ? "مفعّل" : "متوقف"} (${tgCount} موقع | +${tgCfg.profitMarginPercent ?? 30}%)`,
    `${smmCfg.enabled !== false ? "🟢" : "🔴"} <b>خدمة الرشق SMM:</b> ${smmCfg.enabled !== false ? "مفعّل" : "متوقف"} (${smmCount} موقع | +${smmCfg.profitMarginPercent ?? 30}%)`,
    FRAME,
    "⬇️ <i>كل خدمة لها إدارة ومواقع API مستقلة كلياً:</i>",
  ].join("\n");
}

module.exports = {
  sendOrEditMessage,
  sendPersistentHomeBar: async (bot, chatId) => {
    try {
      const msg = await safeTelegramCall("sendPersistentHomeBar.remove", () =>
        bot.sendMessage(chatId, "🔄", {
          disable_notification: true,
          reply_markup: { remove_keyboard: true },
        })
      );
      if (msg && msg.message_id) {
        await safeTelegramCall("sendPersistentHomeBar.cleanup", () =>
          bot.deleteMessage(chatId, msg.message_id)
        );
      }
    } catch (_) {}
  },
  sendMainMenu: (bot, chatId, user, options = {}) => {
    const isAdmin = options.isAdmin !== undefined ? Boolean(options.isAdmin) : isAdminUser(user?.userId);
    return sendOrEditMessage(
      bot,
      chatId,
      buildMainMenuText(user),
      getMainMenuKeyboard(getUserLang(user), { isAdmin }),
      options.messageId,
      "sendMainMenu"
    );
  },
  sendDigitalHubMenu: (bot, chatId, user, options = {}) => {
    const lang = getUserLang(user);
    let hasOtherTgxServices = false;
    if (options && typeof options.hasOtherTgxServices === "boolean") {
      hasOtherTgxServices = options.hasOtherTgxServices;
    } else {
      try {
        const { hasExtraTgstorexServices } = require("./tgstorexCatalogService");
        hasOtherTgxServices = Boolean(hasExtraTgstorexServices());
      } catch (_) {
        hasOtherTgxServices = false;
      }
    }
    const hubOpts = { hasOtherTgxServices };
    return sendOrEditMessage(
      bot,
      chatId,
      buildDigitalHubText(lang, hubOpts),
      getDigitalHubKeyboard(lang, hubOpts),
      options.messageId,
      "sendDigitalHubMenu"
    );
  },
  sendApiKeyMenu: (bot, chatId, user, options = {}) => {
    const lang = getUserLang(user);
    const appStore = options.appStore || null;
    const freshUser = appStore && typeof appStore.findUserById === "function" && user?.userId
      ? (appStore.findUserById(user.userId) || user)
      : user;
    const hasKey = Boolean(freshUser?.apiKeyHash || (freshUser?.apiKey && String(freshUser.apiKey).trim()));
    const paused = Boolean(freshUser?.apiPaused);
    return sendOrEditMessage(
      bot,
      chatId,
      buildApiKeyText(freshUser, appStore),
      getApiKeyMenuKeyboard(lang, { hasKey, paused }),
      options.messageId,
      "sendApiKeyMenu"
    );
  },
  sendApiKeyRegenConfirm: (bot, chatId, user, options = {}) => {
    const lang = getUserLang(user);
    return sendOrEditMessage(
      bot,
      chatId,
      buildApiKeyRegenConfirmText(lang),
      getApiKeyRegenConfirmKeyboard(lang),
      options.messageId,
      "sendApiKeyRegenConfirm"
    );
  },
  buildDigitalHubText,
  buildApiKeyText,
  buildPolicyText,
  buildMoreText,
  getPolicyBannerUrl,
  sendPolicyMenu: (bot, chatId, user, options = {}) => {
    const lang = getUserLang(user);
    const bannerUrl = getPolicyBannerUrl();
    const extraOptions = bannerUrl
      ? {
          linkPreviewOptions: {
            is_disabled: false,
            url: bannerUrl,
            prefer_large_media: true,
            show_above_text: true,
          },
        }
      : {};
    return sendOrEditMessage(
      bot,
      chatId,
      buildPolicyText(lang),
      getPolicyMenuKeyboard(lang),
      options.messageId,
      "sendPolicyMenu",
      extraOptions
    );
  },
  sendMoreMenu: (bot, chatId, user, options = {}) => {
    const lang = getUserLang(user);
    return sendOrEditMessage(bot, chatId, buildMoreText(lang), getMoreMenuKeyboard(lang), options.messageId, "sendMoreMenu");
  },
  sendAccountMenu: (bot, chatId, user, options = {}) =>
    sendOrEditMessage(bot, chatId, buildAccountText(user), getAccountMenuKeyboard(getUserLang(user)), options.messageId, "sendAccountMenu"),
  sendAccountProfile: (bot, chatId, user, options = {}) =>
    sendOrEditMessage(bot, chatId, buildAccountText(user), getBackToMainMenuKeyboard(getUserLang(user)), options.messageId, "sendAccountProfile"),
  sendTransactionHistory: (bot, chatId, user, transactions, options = {}) =>
    sendOrEditMessage(bot, chatId, buildHistoryText(getUserLang(user), transactions), getBackToAccountKeyboard(getUserLang(user)), options.messageId, "sendTransactionHistory"),
  sendVipInfo: (bot, chatId, user, options = {}) =>
    sendOrEditMessage(bot, chatId, buildVipInfoText(user), getBackToMainMenuKeyboard(getUserLang(user)), options.messageId, "sendVipInfo"),
  sendReferralMenu: (bot, chatId, user, botUsername, options = {}) =>
    sendOrEditMessage(bot, chatId, buildReferralText(getUserLang(user), user, botUsername), getReferralMenuKeyboard(getUserLang(user)), options.messageId, "sendReferralMenu"),
  sendReferralStats: (bot, chatId, user, stats, options = {}) =>
    sendOrEditMessage(bot, chatId, buildReferralStatsText(getUserLang(user), stats), getBackToReferralKeyboard(getUserLang(user)), options.messageId, "sendReferralStats"),
  sendTransferHome: (bot, chatId, user, options = {}) =>
    sendOrEditMessage(bot, chatId, buildTransferText(getUserLang(user)), getTransferMenuKeyboard(getUserLang(user)), options.messageId, "sendTransferHome"),
  sendTransferPrompt: (bot, chatId, user, options = {}) =>
    sendOrEditMessage(
      bot,
      chatId,
      buildTransferPromptText(getUserLang(user)),
      { inline_keyboard: [[{ text: getUserLang(user) === "ar" ? "🔙 عودة" : "🔙 Back", callback_data: "transfer:cancel" }]] },
      options.messageId,
      "sendTransferPrompt"
    ),
  sendTransferConfirm: (bot, chatId, user, payload, options = {}) =>
    sendOrEditMessage(bot, chatId, buildTransferConfirmText(getUserLang(user), payload), getTransferConfirmKeyboard(getUserLang(user)), options.messageId, "sendTransferConfirm"),
  sendTransferHistory: (bot, chatId, user, transfers, options = {}) =>
    sendOrEditMessage(bot, chatId, buildTransferHistoryText(getUserLang(user), transfers), { inline_keyboard: [[{ text: getUserLang(user) === "ar" ? "🔙 العودة للتحويل" : "🔙 Back to Transfer", callback_data: "action:transfer_balance" }]] }, options.messageId, "sendTransferHistory"),
  sendNotificationSettings: (bot, chatId, user, options = {}) =>
    sendOrEditMessage(
      bot,
      chatId,
      buildNotificationText(getUserLang(user), Boolean(user.notifyPromotions !== false)),
      {
        inline_keyboard: [
          [{ text: getUserLang(user) === "ar" ? "✅ تفعيل الإشعارات" : "✅ Enable Notifications", callback_data: "account:notify:on" }],
          [{ text: getUserLang(user) === "ar" ? "🚫 إيقاف الإشعارات" : "🚫 Disable Notifications", callback_data: "account:notify:off" }],
          [{ text: getUserLang(user) === "ar" ? "🔙 العودة لحسابي" : "🔙 Back to My Account", callback_data: "menu:account" }],
        ],
      },
      options.messageId,
      "sendNotificationSettings"
    ),
  sendGiftCodePrompt: (bot, chatId, user, options = {}) =>
    sendOrEditMessage(bot, chatId, buildGiftPromptText(getUserLang(user)), getBackToAccountKeyboard(getUserLang(user)), options.messageId, "sendGiftCodePrompt"),
  sendSettingsMenu: (bot, chatId, options = {}) => {
    const lang = options.lang || "ar";
    const cur = options.currentCurrency || "USD";
    return sendOrEditMessage(bot, chatId, buildSettingsText(lang, cur), getSettingsMenuKeyboard(lang, cur), options.messageId, "sendSettingsMenu");
  },
  sendCurrencyMenu: (bot, chatId, options = {}) => {
    const lang = options.lang || "ar";
    const cur = options.currentCurrency || "USD";
    return sendOrEditMessage(bot, chatId, buildCurrencyText(lang, cur), getCurrencyMenuKeyboard(lang, cur), options.messageId, "sendCurrencyMenu");
  },
  sendChannelsMenu: (bot, chatId, options = {}) =>
    sendOrEditMessage(bot, chatId, buildChannelsText(options.lang || "ar"), getChannelsKeyboard(options.lang || "ar"), options.messageId, "sendChannelsMenu"),
  sendPublicStats: (bot, chatId, stats, options = {}) =>
    sendOrEditMessage(bot, chatId, buildPublicStatsText(options.lang || "ar", stats), getBackToMainMenuKeyboard(options.lang || "ar"), options.messageId, "sendPublicStats"),
  sendTransferInstructions: (bot, chatId, options = {}) =>
    sendOrEditMessage(bot, chatId, buildTransferText(options.lang || "ar"), getBackToMainMenuKeyboard(options.lang || "ar"), options.messageId, "sendTransferInstructions"),
  sendAdminPanel: (bot, chatId, options = {}) => {
    const isMaintenance = Boolean(
      options.appStore && typeof options.appStore.isMaintenanceMode === "function" && options.appStore.isMaintenanceMode()
    );
    return sendOrEditMessage(
      bot,
      chatId,
      buildAdminPanelText(options.lang || "ar", options.appStore || null),
      getAdminPanelKeyboard(options.lang || "ar", { maintenanceMode: isMaintenance }),
      options.messageId,
      "sendAdminPanel"
    );
  },
  sendServiceToggleMenu: (bot, chatId, services, options = {}) =>
    sendOrEditMessage(bot, chatId, `<b>${t(options.lang || "ar", "admin_btn_manage_services")}</b>`, getServicesManagementKeyboard(services, "toggle", options.lang || "ar"), options.messageId, "sendServiceToggleMenu"),
  sendServicePricesMenu: (bot, chatId, services, options = {}) =>
    sendOrEditMessage(bot, chatId, `<b>${t(options.lang || "ar", "admin_btn_edit_prices")}</b>`, getServicesManagementKeyboard(services, "price", options.lang || "ar"), options.messageId, "sendServicePricesMenu"),
};
