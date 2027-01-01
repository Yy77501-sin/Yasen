const { checkSmsProviderBalance, checkSmmProviderBalance } = require("./providerManagementService");
const { getRecentErrors } = require("./errorLogger");
const { checkChannelsBotAdminStatus } = require("./channelService");
const { escapeHtml, formatRuble, formatUsd, getUserUsdBalance, RUB_PER_USD } = require("../utils/formatters");
const { isAdminUser, getRuntimePublicBaseUrl } = require("../config");
const fs = require("fs");
const path = require("path");

const LINE = "━━━━━━━━━━━━━━━━━━━";

const HUB_META = {
  wa: {
    key: "wa",
    serviceKey: "whatsapp_ready",
    title: "🟢 إدارة جاهز WhatsApp (مستقلة كلياً)",
    shortName: "جاهز WhatsApp",
    manageProvidersCb: "admin:wa_ready_providers",
    addProviderCb: "admin:wa_ready_add",
    ordersFilter: "wa",
    icon: "🟢",
  },
  tg: {
    key: "tg",
    serviceKey: "telegram_ready",
    title: "✈️ إدارة جاهز Telegram (مستقلة كلياً)",
    shortName: "جاهز Telegram",
    manageProvidersCb: "admin:tg_ready_providers",
    addProviderCb: "admin:tg_ready_add",
    ordersFilter: "tg",
    icon: "✈️",
  },
  smm: {
    key: "smm",
    serviceKey: "social_boost",
    title: "🚀 إدارة خدمة الرشق SMM (مستقلة كلياً)",
    shortName: "خدمة الرشق",
    manageProvidersCb: "admin:smm_providers",
    addProviderCb: "admin:smm_add",
    ordersFilter: "smm",
    icon: "🚀",
  },
};

function getHubMeta(hubKey) {
  return HUB_META[hubKey] || HUB_META.tg;
}

function maskKey(key) {
  const s = String(key || "").trim();
  if (!s) return "غير مدخل ⚠️";
  if (s.length <= 6) return "••••";
  return "••••" + s.slice(-4);
}

function getSmmCacheCount() {
  try {
    const { getCacheStats } = require("./smmCacheService");
    return Number(getCacheStats().totalCached || 0);
  } catch (_) {
    return 0;
  }
}

function getSmmProviderList(appStore) {
  const { normalizeSmmApiUrl } = require("./smmCacheService");
  let list = appStore && typeof appStore.getSmmProviders === "function"
    ? [...appStore.getSmmProviders()]
    : [];

  const envUrl = normalizeSmmApiUrl(process.env.SMM_API_URL || "");
  const envKey = String(process.env.SMM_API_KEY || "").trim();
  const envName = String(process.env.SMM_PROVIDER_NAME || "SMMTigers").trim();
  if (envUrl && envKey && !list.some((p) => normalizeSmmApiUrl(p.url) === envUrl)) {
    list.unshift({
      id: "smm_env_default",
      name: `${envName} (Render)`,
      url: envUrl,
      key: envKey,
      enabled: true,
    });
  }
  return list;
}

function getProvidersForHub(hubKey, appStore) {
  if (hubKey === "wa") {
    return Object.values(appStore?.getWaReadyProviders?.() || {});
  }
  if (hubKey === "tg") {
    return Object.values(appStore?.getTgReadyProviders?.() || {});
  }
  if (hubKey === "smm") {
    return getSmmProviderList(appStore);
  }
  return [];
}

/**
 * Completely separate management Hub for each of the 3 services
 */
function buildServiceHub(hubKey, appStore) {
  const meta = getHubMeta(hubKey);
  const cfg = appStore.getServiceSetting(meta.serviceKey);
  const providers = getProvidersForHub(meta.key, appStore);
  const enabledProviders = providers.filter((p) => p.enabled !== false);
  const configuredProviders = enabledProviders.filter((p) => {
    const k = meta.key === "smm" ? p.key : p.apiKey;
    return Boolean(k && String(k).trim());
  });
  const orders = appStore.getServiceOrdersSummary(meta.ordersFilter, 5);

  const manualList = meta.key === "smm" && appStore?.getManualSmmServices
    ? appStore.getManualSmmServices({ includeDisabled: true })
    : [];

  const lines = [
    `<b>${meta.title}</b>`,
    LINE,
    `• <b>حالة القسم:</b> ${cfg.enabled !== false ? "✅ مفعّل للعملاء" : "⏸️ متوقف (صيانة)"}`,
    `• <b>نسبة هامش الربح:</b> <code>${cfg.profitMarginPercent ?? 30}%</code>`,
    `• <b>سعر الصرف للقسم:</b> <code>${cfg.exchangeRateRubPerUsd || RUB_PER_USD} ₽</code> لكل <code>$1</code>`,
    ...(meta.key === "smm"
      ? [
          `• <b>الخدمات المزامنة بالكاش:</b> <code>${getSmmCacheCount()}</code> خدمة`,
          `• <b>الخدمات اليدوية المضافة:</b> <code>${manualList.length}</code> خدمة`,
        ]
      : []),
    `• <b>المواقع المربوطة:</b> <code>${providers.length}</code> (المفعّلة بمفتاح: <code>${configuredProviders.length}</code>)`,
    LINE,
    `📊 <b>إحصائيات مبيعات هذا القسم فقط:</b>`,
    `├ إجمالي الطلبات: <code>${orders.total}</code>`,
    `├ مكتملة: <code>${orders.completed}</code> | قيد الانتظار: <code>${orders.pending}</code>`,
    `├ ملغاة/مستردة: <code>${orders.cancelled}</code> | فاشلة: <code>${orders.failed}</code>`,
    `└ حجم المبيعات: <code>${formatRuble(orders.volumeRub)} ₽</code>`,
    LINE,
    `<i>اختر الإجراء الخاص بهذا القسم فقط:</i>`,
  ];

  const rows = [
    [
      {
        text: cfg.enabled !== false ? "⏸️ إيقاف القسم مؤقتاً" : "▶️ تشغيل القسم للعملاء",
        callback_data: `admin:svc_toggle:${meta.key}`,
        style: cfg.enabled !== false ? "danger" : "success",
      },
      {
        text: `📈 تعديل الربح (${cfg.profitMarginPercent ?? 30}%)`,
        callback_data: `admin:svc_margin:${meta.key}`,
      },
    ],
    [
      {
        text: `🔑 إدارة مواقع الـ API (${providers.length})`,
        callback_data: meta.manageProvidersCb,
      },
      {
        text: "➕ إضافة موقع API جديد",
        callback_data: meta.addProviderCb,
      },
    ],
    [
      {
        text: "💰 فحص أرصدة مواقع هذا القسم",
        callback_data: `admin:svc_check:${meta.key}`,
      },
      {
        text: "📋 طلبات ومبيعات هذا القسم",
        callback_data: `admin:orders_log:${meta.ordersFilter}`,
      },
    ],
  ];

  if (meta.key === "smm") {
    rows.push([
      { text: `💱 سعر الصرف (${cfg.exchangeRateRubPerUsd || RUB_PER_USD}₽)`, callback_data: "admin:svc_rate:smm" },
      { text: `✍️ الخدمات اليدوية (${manualList.length})`, callback_data: "admin:smm_manual_list" },
    ]);
    rows.push([
      { text: "➕ إضافة خدمة رشق يدوياً", callback_data: "admin:smm_manual_add" },
      { text: "📘 رابط ومفتاح Render", callback_data: "admin:smm_render_guide" },
    ]);
    rows.push([
      { text: "🔄 مزامنة وسحب جميع خدمات SMMTigers الآن", callback_data: "admin:smm_sync_now", style: "success" },
    ]);
  }

  rows.push([
    { text: "🔙 العودة للوحة المالك", callback_data: "admin:panel" },
  ]);

  return { text: lines.join("\n"), keyboard: { inline_keyboard: rows } };
}

/**
 * Ready WhatsApp Providers Menu (100% Isolated from Telegram)
 */
function buildWaReadyProvidersMenu(lang = "ar", appStore) {
  const providers = appStore?.getWaReadyProviders?.() || {};
  const list = Object.values(providers);

  const lines = [
    "🟢 <b>إدارة مواقع API أرقام واتساب الجاهزة</b>",
    LINE,
    "هذه المواقع مخصصة <b>حصرياً لقسم جاهز WhatsApp</b> ومنفصلة تماماً عن تيليجرام والرشق.",
    "",
    `📊 <b>عدد المواقع:</b> <code>${list.length}</code>`,
  ];

  if (list.length) {
    lines.push("");
    list.forEach((p, idx) => {
      const icon = p.enabled !== false ? (p.apiKey && String(p.apiKey).trim() ? "🟢" : "🟡") : "🔴";
      lines.push(`${idx + 1}. ${icon} <b>${escapeHtml(p.name || p.key)}</b> — <code>${maskKey(p.apiKey)}</code>`);
    });
  } else {
    lines.push("\n⚠️ لا توجد مواقع مضافة حالياً. اضغط «إضافة موقع واتساب جديد» لربط API.");
  }

  lines.push(LINE);

  const rows = list.map((p) => [
    { text: `⚙️ ${p.name || p.key}`, callback_data: `admin:wa_ready_manage:${p.key}` },
    { text: "🔍 فحص الرصيد", callback_data: `admin:wa_ready_test:${p.key}` },
  ]);

  rows.push([
    { text: "➕ إضافة موقع واتساب جديد", callback_data: "admin:wa_ready_add" },
    { text: "💰 فحص الكل", callback_data: "admin:svc_check:wa" },
  ]);
  rows.push([
    { text: "🔙 رجوع لإدارة جاهز WhatsApp", callback_data: "admin:hub:wa" },
  ]);

  return { text: lines.join("\n"), keyboard: { inline_keyboard: rows } };
}

function buildSingleWaReadyProviderMenu(lang = "ar", provider) {
  const lines = [
    `⚙️ <b>موقع واتساب جاهز: ${escapeHtml(provider.name || provider.key)}</b>`,
    LINE,
    `• <b>المعرف:</b> <code>${escapeHtml(provider.key)}</code>`,
    `• <b>الحالة:</b> ${provider.enabled !== false ? "✅ مفعّل" : "❌ معطّل"}`,
    `• <b>الرابط (Base URL):</b>\n<code>${escapeHtml(provider.baseUrl || "غير محدد")}</code>`,
    `• <b>مفتاح API:</b> <code>${maskKey(provider.apiKey)}</code>`,
    LINE,
  ];

  const keyboard = {
    inline_keyboard: [
      [
        { text: "🔍 فحص الاتصال والرصيد الآن", callback_data: `admin:wa_ready_test:${provider.key}` },
      ],
      [
        {
          text: provider.enabled !== false ? "🔴 تعطيل الموقع" : "🟢 تفعيل الموقع",
          callback_data: `admin:wa_ready_toggle:${provider.key}`,
        },
      ],
      [
        { text: "🔑 تعديل API Key", callback_data: `admin:edit_wa_ready_key:${provider.key}` },
        { text: "🌐 تعديل الرابط", callback_data: `admin:edit_wa_ready_url:${provider.key}` },
      ],
      [
        { text: "✏️ تعديل الاسم", callback_data: `admin:edit_wa_ready_name:${provider.key}` },
        { text: "🗑️ حذف الموقع", callback_data: `admin:delete_wa_ready:${provider.key}` },
      ],
      [
        { text: "🔙 رجوع لمواقع واتساب", callback_data: "admin:wa_ready_providers" },
      ],
    ],
  };

  return { text: lines.join("\n"), keyboard };
}

/**
 * Check ONLY one service's providers and format report
 */
async function buildSingleServiceCheckReport(hubKey, appStore) {
  const meta = getHubMeta(hubKey);
  const providers = getProvidersForHub(meta.key, appStore);

  if (!providers.length) {
    return {
      text: [
        `${meta.icon} <b>فحص أرصدة ${meta.shortName}</b>`,
        LINE,
        "⚠️ لا توجد مواقع API مضافة في هذا القسم حتى الآن.",
      ].join("\n"),
      keyboard: {
        inline_keyboard: [
          [{ text: "➕ إضافة موقع API جديد", callback_data: meta.addProviderCb }],
          [{ text: `🔙 رجوع لإدارة ${meta.shortName}`, callback_data: `admin:hub:${meta.key}` }],
        ],
      },
    };
  }

  const results = await Promise.all(
    providers.map(async (p) => {
      if (meta.key === "smm") {
        const res = await checkSmmProviderBalance(p);
        return { ...res, enabled: p.enabled !== false };
      }
      const res = await checkSmsProviderBalance(p.key, appStore);
      return { ...res, enabled: p.enabled !== false };
    })
  );

  let totalRub = 0;
  let totalUsd = 0;
  let okCount = 0;

  const lines = [
    `${meta.icon} <b>تقرير أرصدة مواقع ${meta.shortName}</b>`,
    LINE,
  ];

  results.forEach((r, idx) => {
    const icon = r.enabled === false ? "⚪" : (r.success ? "🟢" : "🔴");
    lines.push(`${idx + 1}. ${icon} <b>${escapeHtml(r.name)}</b> ${r.enabled === false ? "(معطّل)" : ""}`);
    lines.push(`   • الحالة: ${r.statusText}`);
    lines.push(`   • الرصيد: <b>${escapeHtml(r.formatted)}</b>`);
    if (r.success) {
      okCount += 1;
      const val = Number(String(r.balance || 0).replace(/[^0-9.\-]/g, "")) || 0;
      if (String(r.currency || "").toUpperCase().includes("USD")) totalUsd += val;
      else totalRub += val;
    }
  });

  lines.push(LINE);
  lines.push(`✅ <b>المواقع المتصلة بنجاح:</b> <code>${okCount}/${results.length}</code>`);
  if (totalRub > 0) lines.push(`💵 <b>إجمالي رصيدك (RUB):</b> <code>${totalRub.toFixed(2)} ₽</code>`);
  if (totalUsd > 0) lines.push(`💵 <b>إجمالي رصيدك (USD):</b> <code>$${totalUsd.toFixed(2)}</code>`);

  return {
    text: lines.join("\n"),
    keyboard: {
      inline_keyboard: [
        [{ text: "🔄 إعادة الفحص الآن", callback_data: `admin:svc_check:${meta.key}` }],
        [{ text: "🔑 إدارة مواقع الـ API", callback_data: meta.manageProvidersCb }],
        [{ text: `🔙 رجوع لإدارة ${meta.shortName}`, callback_data: `admin:hub:${meta.key}` }],
      ],
    },
  };
}

/**
 * Check ALL providers across all 3 services (for Financial Center & Diagnostics)
 */
async function checkAllThreeServicesProviders(appStore) {
  const waList = getProvidersForHub("wa", appStore);
  const tgList = getProvidersForHub("tg", appStore);
  const smmList = getProvidersForHub("smm", appStore);

  const [waRes, tgRes, smmRes] = await Promise.all([
    Promise.all(waList.map(async (p) => ({ ...(await checkSmsProviderBalance(p.key, appStore)), enabled: p.enabled !== false, apiKeySet: Boolean(p.apiKey && p.apiKey.trim()) }))),
    Promise.all(tgList.map(async (p) => ({ ...(await checkSmsProviderBalance(p.key, appStore)), enabled: p.enabled !== false, apiKeySet: Boolean(p.apiKey && p.apiKey.trim()) }))),
    Promise.all(smmList.map(async (p) => ({ ...(await checkSmmProviderBalance(p)), enabled: p.enabled !== false, apiKeySet: Boolean(p.key && p.key.trim()) }))),
  ]);

  return { wa: waRes, tg: tgRes, smm: smmRes };
}

function sumProviderBalancesUsd(items, rubPerUsd = RUB_PER_USD) {
  let rub = 0;
  let usd = 0;
  let ok = 0;
  for (const r of items) {
    if (!r.success) continue;
    ok += 1;
    const val = Number(String(r.balance || 0).replace(/[^0-9.\-]/g, "")) || 0;
    const cur = String(r.currency || "").toUpperCase();
    if (cur.includes("USD") || cur.includes("$")) usd += val;
    else rub += val;
  }
  const approxUsd = usd + (rub / Math.max(1, rubPerUsd));
  return { rub: Number(rub.toFixed(2)), usd: Number(usd.toFixed(2)), approxUsd: Number(approxUsd.toFixed(2)), ok };
}

/**
 * Comprehensive Financial Center: Customer Liabilities vs Provider Balances + Coverage
 */
async function buildFinancialCenterReport(appStore) {
  const fin = appStore.getCustomerFinancialSummary();
  const checked = await checkAllThreeServicesProviders(appStore);

  const waSum = sumProviderBalancesUsd(checked.wa, fin.rubPerUsd);
  const tgSum = sumProviderBalancesUsd(checked.tg, fin.rubPerUsd);
  const smmSum = sumProviderBalancesUsd(checked.smm, fin.rubPerUsd);

  const totalProvidersUsd = Number((waSum.approxUsd + tgSum.approxUsd + smmSum.approxUsd).toFixed(2));
  const netUsd = Number((totalProvidersUsd - fin.totalLiabilityUsd).toFixed(2));

  const formatSection = (label, items, sum) => {
    if (!items.length) return [`${label}: ⚠️ لا توجد مواقع مضافة`];
    const rows = [`${label} (متصل ${sum.ok}/${items.length}):`];
    items.forEach((r) => {
      const icon = r.enabled === false ? "⚪" : (r.success ? "🟢" : "🔴");
      rows.push(`  ${icon} ${escapeHtml(r.name)}: <b>${escapeHtml(r.formatted)}</b>`);
    });
    return rows;
  };

  const lines = [
    "💰 <b>المركز المالي الشامل للمالك</b>",
    LINE,
    "👥 <b>أرصدة العملاء في البوت (التزامات عليك):</b>",
    `├ إجمالي العملاء: <code>${fin.totalUsers}</code> (نشطون: <code>${fin.activeUsersCount}</code> | لديهم رصيد: <code>${fin.usersWithBalanceCount}</code>)`,
    `├ إجمالي محافظ الروبل: <code>${formatRuble(fin.totalRub)} ₽</code>`,
    `├ إجمالي محافظ الدولار المباشر: <code>$${formatUsd(fin.totalUsdDirect)}</code>`,
    `└ <b>المجموع التقريبي للعملاء:</b> <code>$${formatUsd(fin.totalLiabilityUsd)}</code>`,
    "",
    "📈 <b>الإيداعات والأرباح:</b>",
    `├ إجمالي الإيداعات المسجلة: <code>${formatRuble(fin.totalDepositsRub)} ₽</code>`,
    `├ إجمالي الأرباح: <code>${formatRuble(fin.totalProfitsRub)} ₽</code>`,
    `└ أرباح اليوم: <code>${formatRuble(fin.todayProfitsRub)} ₽</code>`,
    LINE,
    "🏦 <b>أرصدتك الحقيقية في المواقع (API):</b>",
    ...formatSection("🟢 جاهز WhatsApp", checked.wa, waSum),
    ...formatSection("✈️ جاهز Telegram", checked.tg, tgSum),
    ...formatSection("🚀 خدمة الرشق SMM", checked.smm, smmSum),
    LINE,
    `🏦 <b>إجمالي أرصدتك بالمواقع (تقريبي):</b> <code>$${formatUsd(totalProvidersUsd)}</code>`,
    `${netUsd >= 0 ? "✅" : "⚠️"} <b>صافي التغطية (المواقع − العملاء):</b> <code>${netUsd >= 0 ? "+" : ""}$${formatUsd(netUsd)}</code>`,
    netUsd < 0
      ? "⚠️ <i>تنبيه: أرصدة المواقع أقل من إجمالي أرصدة العملاء في البوت! يُنصح بشحن المواقع.</i>"
      : "✅ <i>أرصدتك في المواقع تغطي أرصدة العملاء بشكل آمن.</i>",
  ];

  return {
    text: lines.join("\n"),
    keyboard: {
      inline_keyboard: [
        [{ text: "🔄 تحديث الأرصدة الحقيقية الآن", callback_data: "admin:finance_center" }],
        [
          { text: "🟢 مواقع واتساب", callback_data: "admin:hub:wa" },
          { text: "✈️ مواقع تيليجرام", callback_data: "admin:hub:tg" },
        ],
        [
          { text: "🚀 مواقع الرشق", callback_data: "admin:hub:smm" },
          { text: "👥 محافظ العملاء", callback_data: "admin:users_hub" },
        ],
        [{ text: "🔙 العودة للوحة المالك", callback_data: "admin:panel" }],
      ],
    },
  };
}

/**
 * Full Diagnostics & Problem Finder
 */
async function buildDiagnosticsReport(appStore, bot = null) {
  // فشل أو بطء فحص المزودين لا يُسقط التقرير كله
  let providerCheckError = "";
  let timer;
  const checked = await Promise.race([
    checkAllThreeServicesProviders(appStore),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("انتهت مهلة الفحص (25 ثانية)")), 25000); }),
  ]).catch((error) => {
    providerCheckError = String(error?.message || error);
    return { wa: [], tg: [], smm: [] };
  }).finally(() => clearTimeout(timer));
  const errors = getRecentErrors(8) || [];
  const allOrders = appStore.getServiceOrdersSummary("all", 5);
  const issues = [];
  const channelChecks = bot ? await checkChannelsBotAdminStatus(bot) : [];

  if (providerCheckError) {
    issues.push(`🔌 تعذر فحص المزودين: <code>${escapeHtml(providerCheckError.slice(0, 120))}</code>`);
  }

  // اتصال تيليجرام وزمن الاستجابة
  const health = [];
  if (bot) {
    const startedAt = Date.now();
    try {
      await bot.getMe();
      health.push(`Telegram API: <code>${Date.now() - startedAt}ms</code>`);
    } catch (error) {
      issues.push(`📡 تعذر الاتصال بـ Telegram API: <code>${escapeHtml(String(error.message).slice(0, 100))}</code>`);
    }
    if (typeof bot.isPolling === "function" && !bot.isPolling()) issues.push("📡 استقبال الرسائل (Polling) متوقف.");
  }
  health.push(`مدة التشغيل: <code>${Math.floor(process.uptime() / 60)} دقيقة</code>`);
  health.push(`الذاكرة: <code>${Math.round(process.memoryUsage().rss / 1048576)}MB</code>`);

  // سلامة التخزين
  try {
    const fs = require("fs");
    const { DATA_DIR } = require("../config");
    fs.accessSync(DATA_DIR, fs.constants.W_OK);
  } catch (_) {
    issues.push("💾 مجلد البيانات غير قابل للكتابة — الأرصدة قد لا تُحفظ!");
  }

  // سلامة الأرصدة والمحاسبة
  const broken = (appStore.getUsers() || []).filter((u) => !Number.isFinite(Number(u.balance)) || Number(u.balance) < 0 || !Number.isFinite(Number(u.usdBalance || 0)) || Number(u.usdBalance || 0) < 0);
  if (broken.length) issues.push(`🧮 <code>${broken.length}</code> حسابات برصيد سالب أو تالف.`);
  try {
    const acc = require("./accountingService").getAccountingService();
    acc.syncFromAppStore(appStore);
    const rec = acc.getFullAccountingReport(appStore, "all").reconciliation;
    if (!rec.isBalanced) issues.push(`🧮 فرق محاسبي: <code>$${rec.discrepancyUsd}</code> (الأرصدة الفعلية مقابل المتوقعة).`);
  } catch (error) {
    issues.push(`🧮 تعذر تشغيل المطابقة المحاسبية: <code>${escapeHtml(String(error.message).slice(0, 100))}</code>`);
  }

  // إعدادات الدفع
  if (!resolveWebhookBaseUrl()) issues.push("🌐 <code>PUBLIC_BASE_URL</code> غير مضبوط — التطبيق المصغر وإشعارات الدفع لن تعمل بشكل موثوق.");
  if (!String(process.env.CRYPTO_PAY_TOKEN || process.env.CRYPTO_BOT_TOKEN || process.env.CRYPTOMUS_API_KEY || "").trim()) {
    issues.push("💎 بوابة العملات الرقمية غير مفعلة (لا يوجد مفتاح).");
  }

  for (const ch of channelChecks) {
    if (!ch.ok) {
      issues.push(
        `📢 قناة <b>${escapeHtml(ch.channel.chatId)}</b>: البوت ليس <b>مشرفاً (Admin)</b> فيها أو لا يمكن الوصول إليها (${escapeHtml(ch.error || ch.status)}) — الاشتراك الإجباري والنشر سيتخطاها حتى يتم رفعه مشرفاً!`
      );
    }
  }

  const smsTokenOk = Boolean(
    String(
      process.env.SMS_WEBHOOK_TOKEN ||
        (typeof appStore.getEffectiveSmsWebhookToken === "function" ? appStore.getEffectiveSmsWebhookToken() : "") ||
        ""
    ).trim()
  );
  if (!smsTokenOk) {
    issues.push("📲 <b>محفظة جيب / قارئ الإشعارات:</b> رمز الأمان غير مضبوط — افتح <b>«📲 محفظة جيب (MacroDroid)»</b> واضغط <b>«🔑 توليد رمز الأمان»</b> أو أضف <code>SMS_WEBHOOK_TOKEN</code> في Render.");
  }
  const jeebCfg = typeof appStore.getJeebSettings === "function" ? appStore.getJeebSettings() : {};
  if (!jeebCfg.accountId || jeebCfg.accountId === "123456789") {
    issues.push("📲 <b>محفظة جيب:</b> رقم محفظة جيب المستلم غير مضبوط — أضفه من «📲 محفظة جيب (MacroDroid)» أو عبر <code>JEEB_ACCOUNT_ID</code>.");
  }

  const auditGroup = (groupLabel, serviceKey, items, isUsdDefault = false) => {
    const cfg = appStore.getServiceSetting(serviceKey);
    if (cfg.enabled === false) {
      issues.push(`⏸️ قسم <b>${groupLabel}</b> متوقف يدوياً (وضع الصيانة).`);
    }
    const active = items.filter((p) => p.enabled !== false);
    if (!active.length) {
      issues.push(`🔴 قسم <b>${groupLabel}</b> ليس لديه أي موقع API مفعّل!`);
      return;
    }
    let connected = 0;
    for (const p of active) {
      if (!p.apiKeySet) {
        issues.push(`🟡 <b>${groupLabel} / ${escapeHtml(p.name)}</b>: مفتاح API غير مدخل.`);
      } else if (!p.success) {
        issues.push(`🔴 <b>${groupLabel} / ${escapeHtml(p.name)}</b>: ${escapeHtml(p.statusText)} (${escapeHtml(p.error || "check key/url")}).`);
      } else {
        connected += 1;
        const val = Number(String(p.balance || 0).replace(/[^0-9.\-]/g, "")) || 0;
        const isUsd = isUsdDefault || String(p.currency || "").toUpperCase().includes("USD");
        if ((isUsd && val < 1) || (!isUsd && val < 100)) {
          issues.push(`⚠️ <b>${groupLabel} / ${escapeHtml(p.name)}</b>: رصيد منخفض جداً (<b>${escapeHtml(p.formatted)}</b>).`);
        }
      }
    }
    if (connected === 0) {
      issues.push(`🚨 <b>${groupLabel}</b>: لا يوجد أي موقع متصل حالياً — المبيعات قد تتوقف!`);
    }
  };

  auditGroup("جاهز WhatsApp", "whatsapp_ready", checked.wa, false);
  auditGroup("جاهز Telegram", "telegram_ready", checked.tg, false);
  auditGroup("خدمة الرشق SMM", "social_boost", checked.smm, true);

  if (allOrders.pending > 0) {
    issues.push(`⏳ يوجد <code>${allOrders.pending}</code> طلبات قيد الانتظار حالياً.`);
  }
  if (allOrders.failed > 0) {
    issues.push(`❌ يوجد <code>${allOrders.failed}</code> طلبات فاشلة مسجلة في السجل.`);
  }

  const lines = [
    "🩺 <b>تقرير تشخيص المشكلات وحالة البوت</b>",
    LINE,
    issues.length
      ? `⚠️ <b>تم اكتشاف (${issues.length}) ملاحظات/مشكلات:</b>\n${issues.slice(0, 15).map((i) => `• ${i}`).join("\n")}`
      : "✅ <b>ممتاز! جميع الأقسام والمواقع تعمل بدون مشاكل ظاهرة.</b>",
    "",
    `🖥 ${health.join(" | ")}`,
    LINE,
    `🐞 <b>آخر الأخطاء التقنية المسجلة (${errors.length}):</b>`,
  ];

  if (!errors.length) {
    lines.push("✅ لا توجد أخطاء برمجية مسجلة.");
  } else {
    errors.slice(0, 5).forEach((e, idx) => {
      lines.push(`${idx + 1}. <code>${escapeHtml(e.scope || "bot")}</code>: ${escapeHtml(String(e.message || "").slice(0, 120))}`);
    });
  }

  const rows = [
    [{ text: "🔄 إعادة الفحص والتشخيص الآن", callback_data: "admin:diagnostics" }],
    [{ text: "📢 فحص حالة القنوات الإجبارية (3 قنوات)", callback_data: "admin:check_channels" }],
  ];
  if (errors.length) {
    rows.push([{ text: "🗑 مسح سجل الأخطاء التقنية", callback_data: "admin:clear_errors" }]);
  }
  rows.push([
    { text: "🟢 WhatsApp", callback_data: "admin:hub:wa" },
    { text: "✈️ Telegram", callback_data: "admin:hub:tg" },
    { text: "🚀 SMM", callback_data: "admin:hub:smm" },
  ]);
  rows.push([{ text: "🔙 العودة للوحة المالك", callback_data: "admin:panel" }]);

  return { text: lines.join("\n"), keyboard: { inline_keyboard: rows } };
}

/**
 * Filterable Sales & Orders Log across all 3 services
 */
function buildOrdersLogMenu(appStore, filter = "all") {
  const safeFilter = ["all", "wa", "tg", "smm"].includes(filter) ? filter : "all";
  const labelMap = {
    all: "الكل",
    wa: "جاهز WhatsApp",
    tg: "جاهز Telegram",
    smm: "خدمة الرشق SMM",
  };
  const summary = appStore.getServiceOrdersSummary(safeFilter, 10);

  const lines = [
    `📋 <b>سجل المبيعات والطلبات — ${labelMap[safeFilter]}</b>`,
    LINE,
    `• الإجمالي: <code>${summary.total}</code> | مكتمل: <code>${summary.completed}</code> | انتظار: <code>${summary.pending}</code>`,
    `• ملغي/مسترد: <code>${summary.cancelled}</code> | فاشل: <code>${summary.failed}</code>`,
    `• حجم المبيعات: <code>${formatRuble(summary.volumeRub)} ₽</code>`,
    LINE,
  ];

  if (!summary.recent.length) {
    lines.push("لا توجد عمليات مطابقة في هذا القسم حتى الآن.");
  } else {
    summary.recent.forEach((tx, idx) => {
      const amt = formatRuble(tx.amount || 0);
      const st = String(tx.status || "completed");
      const target = tx.number || tx.details?.number || tx.details?.link || tx.serviceKey || tx.type || "-";
      lines.push(`${idx + 1}. <code>${tx.userId}</code> | ${amt} ₽ | <i>${escapeHtml(st)}</i> | ${escapeHtml(String(target).slice(0, 28))}`);
    });
  }

  return {
    text: lines.join("\n"),
    keyboard: {
      inline_keyboard: [
        [
          { text: safeFilter === "all" ? "• الكل •" : "الكل", callback_data: "admin:orders_log:all" },
          { text: safeFilter === "wa" ? "• واتساب •" : "واتساب", callback_data: "admin:orders_log:wa" },
          { text: safeFilter === "tg" ? "• تيليجرام •" : "تيليجرام", callback_data: "admin:orders_log:tg" },
          { text: safeFilter === "smm" ? "• رشق •" : "رشق", callback_data: "admin:orders_log:smm" },
        ],
        [{ text: "🔙 العودة للوحة المالك", callback_data: "admin:panel" }],
      ],
    },
  };
}

/**
 * Users & Customer Wallets Hub
 */
function buildUsersHubMenu(appStore) {
  const fin = appStore.getCustomerFinancialSummary();
  const bannedCount = (appStore.getUsers() || []).filter((u) => u.isBanned).length;

  const lines = [
    "👥 <b>إدارة العملاء والمحافظ المالية</b>",
    LINE,
    `• <b>إجمالي العملاء:</b> <code>${fin.totalUsers}</code> | 🚫 <b>المحظورون:</b> <code>${bannedCount}</code>`,
    `• <b>عملاء نشطون (اشتروا):</b> <code>${fin.activeUsersCount}</code> | 💰 <b>لديهم رصيد:</b> <code>${fin.usersWithBalanceCount}</code>`,
    `• <b>إجمالي محافظهم:</b> <code>${formatRuble(fin.totalRub)} ₽</code> (≈ <code>$${formatUsd(fin.totalLiabilityUsd)}</code>)`,
    LINE,
  ];

  if (fin.topUsers.length) {
    lines.push("🏆 <b>أعلى 5 محافظ عملاء:</b>");
    fin.topUsers.forEach((u, idx) => {
      lines.push(`${idx + 1}. ${escapeHtml(u.name)} (<code>${u.userId}</code>) — <b>$${formatUsd(u.totalUsd)}</b>`);
    });
    lines.push(LINE);
  }

  lines.push("💡 اضغط <b>«📋 قائمة العملاء (مربعات)»</b> لتصفح الحسابات والضغط على أي اسم لإدارته.");

  return {
    text: lines.join("\n"),
    keyboard: {
      inline_keyboard: [
        [
          { text: "📋 قائمة العملاء (مربعات)", callback_data: "admin:users_list:all:0", style: "primary" },
        ],
        [
          { text: "💰 أصحاب الرصيد", callback_data: "admin:users_list:funded:0" },
          { text: `🚫 المحظورون (${bannedCount})`, callback_data: "admin:users_list:banned:0" },
        ],
        [
          { text: "🔍 بحث بالاسم أو المعرف أو الآيدي", callback_data: "admin:search_user" },
        ],
        [
          { text: "➕ إضافة رصيد سريع", callback_data: "admin:add_balance", style: "success" },
          { text: "➖ خصم رصيد سريع", callback_data: "admin:deduct_balance", style: "danger" },
        ],
        [
          { text: "📢 إذاعة للعملاء", callback_data: "admin:broadcast" },
          { text: "📄 تصدير القائمة", callback_data: "admin:export_users" },
        ],
        [
          { text: "🔙 العودة للوحة المالك", callback_data: "admin:panel" },
        ],
      ],
    },
  };
}

function formatShortCustomerBoxLabel(user) {
  const usd = Number(getUserUsdBalance(user) || 0);
  const statusIcon = user.isBanned ? "🚫" : (usd > 0 ? "🟢" : "👤");
  const rawName = String(user.firstName || user.username || user.userId || "").replace(/\s+/g, " ").trim();
  const clipped = rawName.length > 13 ? `${rawName.slice(0, 12)}…` : (rawName || String(user.userId));
  return `${statusIcon} ${clipped} ($${usd.toFixed(2)})`;
}

function buildUsersGridMenu(appStore, filter = "all", page = 0) {
  const safeFilter = ["all", "funded", "banned"].includes(filter) ? filter : "all";
  const allUsers = [...(appStore.getUsers() || [])];

  let list = allUsers;
  if (safeFilter === "funded") {
    list = allUsers.filter((u) => Number(getUserUsdBalance(u) || 0) > 0);
  } else if (safeFilter === "banned") {
    list = allUsers.filter((u) => Boolean(u.isBanned));
  }

  // Sort: banned/funded priority inside respective filters, else higher balance & latest active first
  list.sort((a, b) => {
    const aUsd = Number(getUserUsdBalance(a) || 0);
    const bUsd = Number(getUserUsdBalance(b) || 0);
    if (safeFilter === "funded" && bUsd !== aUsd) return bUsd - aUsd;
    const aTime = Date.parse(a.lastSeenAt || a.createdAt || 0) || 0;
    const bTime = Date.parse(b.lastSeenAt || b.createdAt || 0) || 0;
    return bTime - aTime;
  });

  const pageSize = 10;
  const totalPages = Math.max(1, Math.ceil(list.length / pageSize));
  const safePage = Math.max(0, Math.min(Number(page) || 0, totalPages - 1));
  const slice = list.slice(safePage * pageSize, safePage * pageSize + pageSize);

  const filterTitleMap = {
    all: "جميع العملاء",
    funded: "العملاء أصحاب الرصيد",
    banned: "العملاء المحظورون",
  };

  const lines = [
    `👥 <b>قائمة العملاء — ${filterTitleMap[safeFilter]}</b>`,
    LINE,
    `• <b>العدد في هذا التصنيف:</b> <code>${list.length}</code> | <b>الصفحة:</b> <code>${safePage + 1}/${totalPages}</code>`,
    "• <i>اضغط على مربع أي عميل لإدارة رصيده أو حظره أو محادثته:</i>",
  ];

  if (!slice.length) {
    lines.push("", "ℹ️ لا يوجد عملاء في هذا التصنيف حالياً.");
  }

  const rows = [];
  for (let i = 0; i < slice.length; i += 2) {
    const pair = [];
    const u1 = slice[i];
    pair.push({
      text: formatShortCustomerBoxLabel(u1),
      callback_data: `admin:user_card:${u1.userId}:${safeFilter}:${safePage}`,
    });
    if (slice[i + 1]) {
      const u2 = slice[i + 1];
      pair.push({
        text: formatShortCustomerBoxLabel(u2),
        callback_data: `admin:user_card:${u2.userId}:${safeFilter}:${safePage}`,
      });
    }
    rows.push(pair);
  }

  rows.push([
    { text: safeFilter === "all" ? "• الكل •" : "الكل", callback_data: "admin:users_list:all:0" },
    { text: safeFilter === "funded" ? "• برصيد •" : "برصيد", callback_data: "admin:users_list:funded:0" },
    { text: safeFilter === "banned" ? "• محظورون •" : "محظورون", callback_data: "admin:users_list:banned:0" },
  ]);

  if (totalPages > 1) {
    const nav = [];
    if (safePage > 0) {
      nav.push({ text: "◀️ السابق", callback_data: `admin:users_list:${safeFilter}:${safePage - 1}` });
    }
    nav.push({ text: `📄 ${safePage + 1}/${totalPages}`, callback_data: "noop" });
    if (safePage < totalPages - 1) {
      nav.push({ text: "التالي ▶️", callback_data: `admin:users_list:${safeFilter}:${safePage + 1}` });
    }
    rows.push(nav);
  }

  rows.push([
    { text: "🔍 بحث عن عميل", callback_data: "admin:search_user" },
    { text: "🔙 إدارة العملاء", callback_data: "admin:users_hub" },
  ]);

  return { text: lines.join("\n"), keyboard: { inline_keyboard: rows } };
}

function buildUserSearchResultsMenu(matches = [], queryText = "") {
  const limited = matches.slice(0, 14);
  const lines = [
    `🔍 <b>نتائج البحث عن:</b> <code>${escapeHtml(queryText)}</code>`,
    LINE,
    `• تم العثور على <code>${matches.length}</code> عميل${matches.length > 14 ? " (عرض أول 14)" : ""}.`,
    "• <i>اضغط على العميل المطلوب لفتح بطاقته وإدارته:</i>",
  ];

  const rows = [];
  for (let i = 0; i < limited.length; i += 2) {
    const pair = [
      {
        text: formatShortCustomerBoxLabel(limited[i]),
        callback_data: `admin:user_card:${limited[i].userId}:all:0`,
      },
    ];
    if (limited[i + 1]) {
      pair.push({
        text: formatShortCustomerBoxLabel(limited[i + 1]),
        callback_data: `admin:user_card:${limited[i + 1].userId}:all:0`,
      });
    }
    rows.push(pair);
  }

  rows.push([
    { text: "🔍 بحث جديد", callback_data: "admin:search_user" },
    { text: "📋 قائمة العملاء", callback_data: "admin:users_list:all:0" },
  ]);
  rows.push([{ text: "🔙 إدارة العملاء", callback_data: "admin:users_hub" }]);

  return { text: lines.join("\n"), keyboard: { inline_keyboard: rows } };
}

function buildUserManageCard(appStore, targetUserId, filter = "all", page = 0) {
  const target = appStore.findUserById(targetUserId);
  const safeFilter = ["all", "funded", "banned"].includes(filter) ? filter : "all";
  const safePage = Math.max(0, Number(page) || 0);

  if (!target) {
    return {
      text: "❌ لم يتم العثور على هذا العميل.",
      keyboard: {
        inline_keyboard: [[{ text: "🔙 العودة لقائمة العملاء", callback_data: `admin:users_list:${safeFilter}:${safePage}` }]],
      },
    };
  }

  const usdBal = Number(getUserUsdBalance(target) || 0);
  const txs = appStore.getRecentTransactionsForUser(target.userId, 3);
  const statusBadge = target.isBanned
    ? `🚫 <b>محظور</b>${target.banReason ? ` (${escapeHtml(target.banReason)})` : ""}`
    : "✅ <b>نشط</b>";
  const verifyBadge = target.isVerified ? "✔️ موثّق (كابتشا)" : "⏳ غير موثّق";

  const lines = [
    `👤 <b>بطاقة إدارة العميل</b>`,
    LINE,
    `• <b>الاسم:</b> ${escapeHtml(target.firstName || "بدون اسم")}`,
    `• <b>المعرف:</b> ${target.username ? `@${escapeHtml(target.username)}` : "<i>غير متوفر</i>"}`,
    `• <b>الآيدي:</b> <code>${target.userId}</code>`,
    `• <b>الحالة:</b> ${statusBadge} | ${verifyBadge}`,
    LINE,
    `💵 <b>الرصيد بالدولار:</b> <code>$${formatUsd(usdBal)}</code>`,
    `💰 <b>الرصيد بالروبل:</b> <code>${formatRuble(target.balance)} ₽</code>`,
    `📥 <b>إجمالي الإيداعات:</b> <code>${formatRuble(target.totalDeposits)} ₽</code>`,
    `🧾 <b>عدد العمليات:</b> <code>${target.transactionsCount || 0}</code>`,
    `🗓 <b>تاريخ الانضمام:</b> <code>${escapeHtml(String(target.createdAt || "").slice(0, 10) || "-")}</code>`,
    LINE,
  ];

  if (txs.length) {
    lines.push("📑 <b>آخر 3 عمليات:</b>");
    txs.forEach((tx, idx) => {
      lines.push(`${idx + 1}. <code>${escapeHtml(tx.type || "-")}</code> — ${formatRuble(tx.amount || 0)} ₽ (<i>${escapeHtml(tx.status || "ok")}</i>)`);
    });
  } else {
    lines.push("📑 لا توجد معاملات مسجلة لهذا العميل بعد.");
  }

  const uid = target.userId;
  const rows = [
    [
      { text: "➕ إضافة رصيد", callback_data: `admin:u_add:${uid}:${safeFilter}:${safePage}`, style: "success" },
      { text: "➖ خصم رصيد", callback_data: `admin:u_deduct:${uid}:${safeFilter}:${safePage}`, style: "danger" },
    ],
    [
      { text: "💬 دردشة مع المستخدم", callback_data: `admin:u_chat:${uid}:${safeFilter}:${safePage}`, style: "primary" },
      { text: "📜 سجل المعاملات", callback_data: `admin:u_txs:${uid}:${safeFilter}:${safePage}` },
    ],
  ];

  if (!isAdminUser(uid)) {
    rows.push([
      target.isBanned
        ? { text: "✅ فك الحظر عن العميل", callback_data: `admin:u_unban:${uid}:${safeFilter}:${safePage}`, style: "success" }
        : { text: "🚫 حظر المستخدم", callback_data: `admin:u_ban:${uid}:${safeFilter}:${safePage}`, style: "danger" },
    ]);
  }

  rows.push([
    target.isVerified
      ? { text: "🔄 إعادة طلب الكابتشا", callback_data: `admin:u_reset:${uid}:${safeFilter}:${safePage}` }
      : { text: "✔️ تفعيل الحساب بدون كابتشا", callback_data: `admin:u_verify:${uid}:${safeFilter}:${safePage}` },
  ]);

  rows.push([
    { text: "🔙 العودة لقائمة العملاء", callback_data: `admin:users_list:${safeFilter}:${safePage}` },
    { text: "👥 إدارة العملاء", callback_data: "admin:users_hub" },
  ]);

  return { text: lines.join("\n"), keyboard: { inline_keyboard: rows } };
}

function buildUserTransactionsCard(appStore, targetUserId, filter = "all", page = 0) {
  const target = appStore.findUserById(targetUserId);
  const safeFilter = ["all", "funded", "banned"].includes(filter) ? filter : "all";
  const safePage = Math.max(0, Number(page) || 0);
  const txs = appStore.getRecentTransactionsForUser(targetUserId, 12);

  const lines = [
    `📜 <b>سجل معاملات العميل:</b> ${escapeHtml(target?.firstName || target?.username || String(targetUserId))}`,
    `🆔 الآيدي: <code>${targetUserId}</code>`,
    LINE,
  ];

  if (!txs.length) {
    lines.push("لا توجد معاملات مسجلة لهذا العميل حتى الآن.");
  } else {
    txs.forEach((tx, idx) => {
      const date = String(tx.createdAt || "").replace("T", " ").slice(0, 16);
      const localPart = tx.amountLocal ? ` (${tx.amountLocal} YER)` : "";
      lines.push(
        `${idx + 1}. <b>${escapeHtml(tx.type || "-")}</b> | <code>${formatRuble(tx.amount || 0)} ₽</code>${escapeHtml(localPart)}\n    الحالة: <i>${escapeHtml(tx.status || "completed")}</i> • <code>${escapeHtml(date)}</code>`
      );
    });
  }

  return {
    text: lines.join("\n"),
    keyboard: {
      inline_keyboard: [
        [{ text: "🔙 العودة لبطاقة العميل", callback_data: `admin:user_card:${targetUserId}:${safeFilter}:${safePage}` }],
        [{ text: "📋 قائمة العملاء", callback_data: `admin:users_list:${safeFilter}:${safePage}` }],
      ],
    },
  };
}

async function buildChannelStatusReport(bot) {
  const checks = await checkChannelsBotAdminStatus(bot);
  const lines = [
    "📢 <b>حالة قنوات الاشتراك الإجباري (3 قنوات)</b>",
    LINE,
  ];

  checks.forEach((ch, idx) => {
    const icon = ch.ok ? "✅" : "🔴";
    const title = ch.channel.titleAr || ch.channel.label || ch.channel.chatId;
    const statusDesc = ch.ok
      ? `البوت مشرف (${escapeHtml(ch.status)}) — الاشتراك الإجباري مفعل`
      : `البوت غير مشرف أو متعذر (${escapeHtml(ch.error || ch.status)}) — يجب رفع البوت مشرفاً!`;
    lines.push(`${idx + 1}. ${icon} <b>${escapeHtml(title)}</b> (<code>${escapeHtml(ch.channel.chatId)}</code>)\n   ${statusDesc}`);
  });

  lines.push(
    LINE,
    "💡 <b>هام:</b> يجب إضافة البوت كـ <b>مشرف (Admin)</b> في القنوات الثلاث جميعها لكي يتحقق من اشتراك العملاء فيها بنجاح."
  );

  return {
    text: lines.join("\n"),
    keyboard: {
      inline_keyboard: [
        ...checks.map((c) => [{ text: `🔗 فتح ${c.channel.chatId}`, url: c.channel.url }]),
        [{ text: "🔄 إعادة فحص القنوات", callback_data: "admin:check_channels" }],
        [{ text: "🔙 العودة للتشخيص", callback_data: "admin:diagnostics" }],
      ],
    },
  };
}

function resolveWebhookBaseUrl() {
  const runtimeUrl = typeof getRuntimePublicBaseUrl === "function" ? getRuntimePublicBaseUrl() : "";
  return String(
    runtimeUrl ||
      process.env.PUBLIC_BASE_URL ||
      process.env.RENDER_EXTERNAL_URL ||
      process.env.KEEP_ALIVE_URL ||
      ""
  )
    .trim()
    .replace(/\/+$/, "");
}

function getEffectiveTokenSafe(appStore) {
  const envTok = String(process.env.SMS_WEBHOOK_TOKEN || "")
    .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff\u00a0\r\n]/g, "")
    .trim();
  if (envTok) return envTok;
  if (appStore && typeof appStore.ensureJeebWebhookToken === "function") {
    return String(appStore.ensureJeebWebhookToken() || "").trim();
  }
  return appStore && typeof appStore.getEffectiveSmsWebhookToken === "function"
    ? String(appStore.getEffectiveSmsWebhookToken() || "").trim()
    : "";
}

function buildJeebAdminHub(appStore) {
  const settings = appStore.getJeebSettings();
  const baseUrl = resolveWebhookBaseUrl();
  const effectiveToken = getEffectiveTokenSafe(appStore);
  const jeebBaseUrl = baseUrl ? `${baseUrl}/webhook/jeeb` : "https://your-bot.onrender.com/webhook/jeeb";
  const webhookUrl = effectiveToken ? `${jeebBaseUrl}?token=${encodeURIComponent(effectiveToken)}` : jeebBaseUrl;
  const envTokenSet = Boolean(String(process.env.SMS_WEBHOOK_TOKEN || "").trim());
  const tokenSet = Boolean(effectiveToken);

  const incoming = typeof appStore.getReceivedGatewayPayments === "function"
    ? appStore.getReceivedGatewayPayments("jeeb")
    : [];
  const unclaimedCount = incoming.filter((r) => !r.claimed).length;
  const claimedCount = incoming.filter((r) => r.claimed).length;
  const pendingClaims = typeof appStore.getPendingGatewayClaims === "function"
    ? appStore.getPendingGatewayClaims("jeeb").length
    : (appStore.transactions || []).filter(
        (t) => t.type === "topup_gateway_pending" && t.status === "pending" && t.gatewayMethod === "jeeb"
      ).length;
  const lastAttempts = typeof appStore.getWebhookAttempts === "function" ? appStore.getWebhookAttempts(1) : [];
  const lastAttempt = lastAttempts[0] || null;

  const accOk = Boolean(settings.accountId && settings.accountId !== "123456789" && settings.accountId !== "777000111");
  const lines = [
    "📲 <b>إدارة الدفع التلقائي — محفظة جيب (Jaib)</b>",
    LINE,
    `• <b>حساب جيب المستلم:</b> ${accOk ? `<code>${escapeHtml(settings.accountId)}</code> ✅` : "🔴 <i>غير مضبوط!</i>"}`,
    `• <b>اسم المستلم:</b> ${settings.accountName ? escapeHtml(settings.accountName) : "<i>غير محدد (اختياري)</i>"}`,
    `• <b>سعر الصرف:</b> كل <code>$1.00</code> = <code>${settings.yerPerUsd} ر.ي</code>`,
    `• <b>الحد الأدنى:</b> <code>${settings.minYer} ر.ي</code>`,
    LINE,
    `• <b>رمز أمان القارئ:</b> ${
      tokenSet
        ? `🟢 مضبوط (${envTokenSet ? "Render Env" : "تلقائي"}) <code>${escapeHtml(maskKey(effectiveToken))}</code>`
        : "🔴 غير مضبوط!"
    }`,
    `• <b>رابط الاستقبال الجاهز لـ MacroDroid (مع الرمز):</b>\n<code>${escapeHtml(webhookUrl)}</code>`,
    ...(lastAttempt
      ? [
          `• <b>آخر اتصال من قارئ الإشعارات:</b> HTTP <code>${lastAttempt.status}</code> (${escapeHtml(lastAttempt.outcome)})`,
        ]
      : ["• <b>آخر اتصال من قارئ الإشعارات:</b> <i>لم يصل أي طلب حتى الآن</i>"]),
    LINE,
    `📥 <b>إشعارات جيب المسجلة:</b> <code>${incoming.length}</code> (جاهزة للمطابقة: <code>${unclaimedCount}</code> | مشحونة: <code>${claimedCount}</code>)`,
    `⏳ <b>طلبات عملاء بانتظار الإشعار:</b> <code>${pendingClaims}</code>`,
  ];

  return {
    text: lines.join("\n"),
    keyboard: {
      inline_keyboard: [
        [
          { text: "✏️ رقم محفظة جيب", callback_data: "admin:jeeb_set_account" },
          { text: "👤 اسم المستلم", callback_data: "admin:jeeb_set_name" },
        ],
        [
          { text: "💱 سعر الدولار (ر.ي)", callback_data: "admin:jeeb_set_rate" },
          { text: "📉 الحد الأدنى (ر.ي)", callback_data: "admin:jeeb_set_min" },
        ],
        [
          { text: "📥 استيراد/تسجيل رسالة جيب يدوياً", callback_data: "admin:jeeb_import_sms", style: "success" },
        ],
        [
          { text: "📋 سجل الإشعارات والطلبات", callback_data: "admin:jeeb_incoming" },
          { text: "🧪 اختبار قراءة رسالة", callback_data: "admin:jeeb_test_parse" },
        ],
        [
          { text: "🔑 عرض الرمز الحالي", callback_data: "admin:jeeb_show_token" },
          { text: "📲 رابط وقيم جيب (Jaib)", callback_data: "admin:jeeb_guide_jaib", style: "primary" },
        ],
        [{ text: "🔙 العودة لإدارة طرق الدفع", callback_data: "admin:payment_methods" }],
      ],
    },
  };
}

function buildJeebIncomingLogMenu(appStore) {
  const list = typeof appStore.getReceivedGatewayPayments === "function"
    ? [...appStore.getReceivedGatewayPayments("jeeb")].slice(-6).reverse()
    : [];
  const waitingClaims = typeof appStore.getPendingGatewayClaims === "function"
    ? appStore.getPendingGatewayClaims("jeeb").slice(-5).reverse()
    : [];
  const attempts = typeof appStore.getWebhookAttempts === "function"
    ? appStore.getWebhookAttempts(6)
    : [];

  const lines = [
    "📥 <b>سجل إشعارات محفظة جيب والطلبات المعلقة</b>",
    LINE,
  ];

  if (!list.length) {
    lines.push("• لا توجد إشعارات تحويل مسجلة لجيب حتى الآن.");
  } else {
    lines.push("<b>1️⃣ آخر الإشعارات المستلمة:</b>");
    list.forEach((rec, idx) => {
      const phoneLabel = rec.senderPhoneNormalized || rec.senderPhone || rec.claimedTxId || "";
      const refLabel = phoneLabel
        ? `المرسل: <code>${escapeHtml(phoneLabel)}</code>`
        : rec.hasTxId && rec.txId
          ? `مرجع: <code>${escapeHtml(rec.txId)}</code>`
          : "<i>بدون رقم مرسل بالإشعار</i>";
      const srcTag = rec.source === "admin_sms_import" ? "استيراد يدوي" : "ويب هوك";
      const st = rec.claimed
        ? `✅ شُحنت للعميل <code>${rec.claimedByUserId || ""}</code>`
        : "🟡 جاهزة للمطابقة الفورية";
      lines.push(
        `${idx + 1}. <b>${escapeHtml(rec.amountLocal)} ${escapeHtml(rec.currency)}</b> (${refLabel} • ${srcTag})\n    ${st}`
      );
    });
  }

  lines.push("", "<b>2️⃣ طلبات عملاء بانتظار وصول الإشعار:</b>");
  if (!waitingClaims.length) {
    lines.push("<i>لا توجد طلبات معلقة حالياً.</i>");
  } else {
    waitingClaims.forEach((c, idx) => {
      const phoneOrAlt = c.gatewaySenderPhone || c.gatewayTxId || "-";
      const tTime = String(c.createdAt || "").replace("T", " ").slice(11, 19);
      lines.push(
        `${idx + 1}. عميل <code>${c.userId}</code> | <b>${escapeHtml(c.gatewayAmountLocal)} YER</b> | رقم: <code>${escapeHtml(phoneOrAlt)}</code> (${escapeHtml(tTime)})`
      );
    });
  }

  lines.push("", LINE, "📡 <b>آخر محاولات اتصال القارئ بالسيرفر:</b>");
  if (!attempts.length) {
    lines.push("<i>لا توجد أي طلبات HTTP واصلة إلى /webhook/jeeb أو /webhook/sms حتى الآن.</i>");
  } else {
    attempts.forEach((a, idx) => {
      const atTime = String(a.at || "").replace("T", " ").slice(11, 19);
      const icon = a.status === 200 ? "🟢" : "🔴";
      const prevTxt = a.preview ? `\n    <code>${escapeHtml(String(a.preview).slice(0, 95))}</code>` : "";
      lines.push(`${idx + 1}. ${icon} HTTP <code>${a.status}</code> • <code>${escapeHtml(a.outcome)}</code>${a.detail ? ` (${escapeHtml(a.detail)})` : ""} • <code>${escapeHtml(atTime)}</code>${prevTxt}`);
    });
  }

  return {
    text: lines.join("\n"),
    keyboard: {
      inline_keyboard: [
        [{ text: "📥 استيراد/تسجيل رسالة جيب الآن", callback_data: "admin:jeeb_import_sms", style: "success" }],
        [{ text: "🔄 تحديث السجل", callback_data: "admin:jeeb_incoming" }],
        [{ text: "🔙 العودة لإدارة جيب", callback_data: "admin:jeeb_hub" }],
      ],
    },
  };
}

function buildMacroDroidGuideText(appStore = null) {
  const baseUrl = resolveWebhookBaseUrl();
  const smsUrl = baseUrl ? `${baseUrl}/webhook/sms` : "https://your-bot.onrender.com/webhook/sms";
  const jeebUrl = baseUrl ? `${baseUrl}/webhook/jeeb` : "https://your-bot.onrender.com/webhook/jeeb";
  const kuraimiUrl = baseUrl ? `${baseUrl}/webhook/kuraimi` : "https://your-bot.onrender.com/webhook/kuraimi";
  const token = getEffectiveTokenSafe(appStore);
  const encodedTok = token ? encodeURIComponent(token) : "YOUR_TOKEN";
  const directSmsUrl = `${smsUrl}?token=${encodedTok}`;
  const directJeebUrl = `${jeebUrl}?token=${encodedTok}`;
  const directKuraimiUrl = `${kuraimiUrl}?token=${encodedTok}`;

  const text = [
    "📘 <b>دليل ربط تطبيق MacroDroid بالبوت (الدفع التلقائي)</b>",
    LINE,
    "1️⃣ <b>الروابط الجاهزة (انسخ الرابط المناسب وضعه في Action: HTTP Request):</b>",
    `• <b>الرابط الشامل (لكل البنوك والمحافظ تلقائياً — مستحسن):</b>\n<code>${escapeHtml(directSmsUrl)}</code>`,
    `• <b>رابط محفظة جيب فقط:</b>\n<code>${escapeHtml(directJeebUrl)}</code>`,
    `• <b>رابط نقطة/بنك الكريمي فقط:</b>\n<code>${escapeHtml(directKuraimiUrl)}</code>`,
    "",
    "2️⃣ <b>إعدادات HTTP Request داخل MacroDroid:</b>",
    "• <b>Method:</b> <code>POST</code>",
    "• <b>Content Type:</b> <code>application/json</code>",
    `• <b>Header (اختياري إذا استخدمت الرابط الشامل ?token=):</b>\n  <code>X-Webhook-Token</code> = <code>${escapeHtml(token || "YOUR_TOKEN")}</code>`,
    "• <b>Request Body (JSON):</b>",
    "<code>{\n  \"sender\": \"{sms_number}\",\n  \"app\": \"{not_app_name}\",\n  \"title\": \"{not_title}\",\n  \"not_text\": \"{not_text}\",\n  \"big_text\": \"{not_big_text}\",\n  \"text\": \"{sms_message} {notification} {not_text} {not_big_text}\"\n}</code>",
    "",
    "3️⃣ <b>المشغّلات (Triggers) داخل MacroDroid:</b>",
    "• <b>المشغّل 1:</b> <code>Notification Received</code> ← اختر تطبيقات الدفع (جيب Jaib / الكريمي / باينانس).",
    "• <b>المشغّل 2:</b> <code>SMS Received</code> ← اختر <b>Any Number / الكل</b> لرسائل البنوك والمحافظ.",
    "",
    "💡 <b>تحقق من النجاح:</b> بعد الحفظ في MacroDroid تأكد أن الماكرو <b>مفعّل (ON)</b> وأن إذن <b>الوصول للإشعارات</b> و<b>الرسائل</b> ممنوح للتطبيق.",
  ].join("\n");

  return {
    text,
    keyboard: {
      inline_keyboard: [
        [{ text: "🤖 مركز اتصال MacroDroid والاختبار", callback_data: "admin:macrodroid_hub", style: "primary" }],
        [{ text: "🔙 العودة لإدارة طرق الدفع", callback_data: "admin:payment_methods" }],
      ],
    },
  };
}

function buildJeebMacroDroidOnlyGuide(appStore = null) {
  const baseUrl = resolveWebhookBaseUrl();
  const jeebUrl = baseUrl ? `${baseUrl}/webhook/jeeb` : "https://your-bot.onrender.com/webhook/jeeb";
  const token = getEffectiveTokenSafe(appStore);
  const directJeebUrl = token ? `${jeebUrl}?token=${encodeURIComponent(token)}` : `${jeebUrl}?token=YOUR_TOKEN`;

  const text = [
    "📲 <b>إعدادات وقيم الربط لمحفظة جيب (Jaib) فقط في MacroDroid</b>",
    LINE,
    "1️⃣ <b>الرابط الجاهز (ضعه في خانة URL كما هو تماماً):</b>",
    `<code>${escapeHtml(directJeebUrl)}</code>`,
    "",
    "2️⃣ <b>بيانات الطلب (HTTP Request Action):</b>",
    "• <b>Method:</b> <code>POST</code>",
    "• <b>Content Type:</b> <code>application/json</code>",
    `• <b>Header (اتركه فارغاً إذا استخدمت الرابط أعلاه كما هو — لا تضع رمزاً قديماً في Header):</b>\n  <code>X-Webhook-Token</code> = <code>${escapeHtml(token || "YOUR_TOKEN")}</code>`,
    "",
    "3️⃣ <b>محتوى الرسالة (Request Body):</b>",
    "<code>{\n  \"method\": \"jeeb\",\n  \"app\": \"Jaib\",\n  \"sender\": \"{sms_number}\",\n  \"title\": \"{not_title}\",\n  \"not_text\": \"{not_text}\",\n  \"big_text\": \"{not_big_text}\",\n  \"text\": \"{sms_message} {notification} {not_text} {not_big_text}\"\n}</code>",
    "",
    "4️⃣ <b>المشغّلات (Triggers) داخل MacroDroid:</b>",
    "• <code>Notification Received</code> ← اختر تطبيق <b>Jaib</b>",
    "• <code>SMS Received</code> ← اختر <b>Any Number / الكل</b> (لتصلك رسائل جيب حتى لو وصلت من رقم قصير)",
    "",
    "💡 <i>تنبيه مهم: رمز الأمان ثابت الآن ولا يتغير إلا إذا ضغطت زر «🔄 تغيير الرمز». فقط انسخ الرابط أعلاه وألصقه في خانة URL.</i>",
  ].join("\n");

  return {
    text,
    keyboard: {
      inline_keyboard: [
        [{ text: "🔑 عرض الرمز الحالي", callback_data: "admin:jeeb_show_token" }],
        [{ text: "🔙 العودة لإدارة جيب", callback_data: "admin:jeeb_hub" }],
      ],
    },
  };
}

function buildMacroDroidHub(appStore) {
  const baseUrl = resolveWebhookBaseUrl();
  const smsUrl = baseUrl ? `${baseUrl}/webhook/sms` : "https://your-bot.onrender.com/webhook/sms";
  const token = getEffectiveTokenSafe(appStore);
  const envTokenSet = Boolean(String(process.env.SMS_WEBHOOK_TOKEN || "").trim());
  const directSmsUrl = token ? `${smsUrl}?token=${encodeURIComponent(token)}` : `${smsUrl}?token=YOUR_TOKEN`;
  const attempts = typeof appStore?.getWebhookAttempts === "function" ? appStore.getWebhookAttempts(5) : [];
  const jeebCount = typeof appStore?.getReceivedGatewayPayments === "function" ? appStore.getReceivedGatewayPayments("jeeb").length : 0;
  const kuraimiCount = typeof appStore?.getReceivedGatewayPayments === "function" ? appStore.getReceivedGatewayPayments("kuraimi_pos").length : 0;
  const binanceCount = typeof appStore?.getReceivedGatewayPayments === "function" ? appStore.getReceivedGatewayPayments("binance").length : 0;

  const lines = [
    "🤖 <b>مركز ربط MacroDroid والدفع التلقائي</b>",
    LINE,
    `• <b>حالة الرابط:</b> ${baseUrl ? `🟢 جاهز (<code>${escapeHtml(baseUrl)}</code>)` : "🟡 أضف <code>PUBLIC_BASE_URL</code> أو افتح التطبيق المصغر مرة ليُكتشف تلقائياً"}`,
    `• <b>رمز الأمان:</b> ${token ? `🟢 مفعّل (${envTokenSet ? "Render Env" : "محفوظ بالبوت"}) <code>${escapeHtml(maskKey(token))}</code>` : "🔴 غير مضبوط"}`,
    `• <b>الرابط الجاهز للنسخ في MacroDroid:</b>\n<code>${escapeHtml(directSmsUrl)}</code>`,
    LINE,
    `📊 <b>إشعارات الدفع المستلمة:</b> جيب: <code>${jeebCount}</code> | كريمي: <code>${kuraimiCount}</code> | باينانس: <code>${binanceCount}</code>`,
    "",
    "📡 <b>آخر اتصالات MacroDroid الواصلة للبوت:</b>",
  ];

  if (!attempts.length) {
    lines.push("<i>لم تصل أي طلبات HTTP من MacroDroid حتى الآن. اضغط «Test» داخل MacroDroid أو استخدم زر المحاكاة أدناه.</i>");
  } else {
    attempts.forEach((a, idx) => {
      const icon = a.status === 200 ? "🟢" : "🔴";
      const tStr = String(a.at || "").replace("T", " ").slice(11, 19);
      const prevTxt = a.preview ? `\n    <code>${escapeHtml(String(a.preview).slice(0, 95))}</code>` : "";
      lines.push(
        `${idx + 1}. ${icon} <code>${escapeHtml(a.path || "/webhook/sms")}</code> • HTTP <code>${a.status}</code> (${escapeHtml(a.outcome)})${a.detail ? ` — ${escapeHtml(a.detail)}` : ""} • <code>${escapeHtml(tStr)}</code>${prevTxt}`
      );
    });
  }

  return {
    text: lines.join("\n"),
    keyboard: {
      inline_keyboard: [
        [{ text: "📘 عرض شرح الإعداد و Body JSON", callback_data: "admin:jeeb_guide", style: "primary" }],
        [
          { text: "🧪 اختبار المعالج الآن", callback_data: "admin:macrodroid_test", style: "success" },
          { text: "🔑 عرض الرمز الحالي", callback_data: "admin:jeeb_show_token" },
        ],
        [
          { text: "📋 سجل إشعارات جيب", callback_data: "admin:jeeb_incoming" },
          { text: "📋 سجل إشعارات كريمي", callback_data: "admin:kuraimi_incoming" },
        ],
        [{ text: "🔄 تحديث الحالة", callback_data: "admin:macrodroid_hub" }],
        [{ text: "🔙 العودة لإدارة طرق الدفع", callback_data: "admin:payment_methods" }],
      ],
    },
  };
}

function buildKuraimiIncomingLogMenu(appStore) {
  const list = typeof appStore.getReceivedGatewayPayments === "function"
    ? [...appStore.getReceivedGatewayPayments("kuraimi_pos")].slice(-6).reverse()
    : [];
  const waitingClaims = typeof appStore.getPendingGatewayClaims === "function"
    ? appStore.getPendingGatewayClaims("kuraimi_pos").slice(-5).reverse()
    : [];
  const allAttempts = typeof appStore.getWebhookAttempts === "function"
    ? appStore.getWebhookAttempts(10)
    : [];
  const kuraimiAttempts = allAttempts.filter((a) => String(a.path || "").toLowerCase().includes("kuraimi"));
  const attempts = (kuraimiAttempts.length ? kuraimiAttempts : allAttempts).slice(0, 6);

  const lines = [
    "📥 <b>سجل إشعارات نقطة مشتريات الكريمي</b>",
    LINE,
  ];

  if (!list.length) {
    lines.push("• لا توجد إشعارات كريمي مسجلة حتى الآن.");
  } else {
    lines.push("<b>1️⃣ آخر الإشعارات المستلمة:</b>");
    list.forEach((rec, idx) => {
      const refLabel = rec.txId || rec.senderPhoneNormalized || "-";
      const senderTxt = rec.senderName ? ` | من: ${escapeHtml(rec.senderName)}` : "";
      const st = rec.claimed ? `✅ شُحنت للعميل <code>${rec.claimedByUserId || ""}</code>` : "🟡 جاهزة للمطابقة";
      lines.push(`${idx + 1}. <b>${escapeHtml(rec.amountLocal)} ${escapeHtml(rec.currency)}</b> (مرجع: <code>${escapeHtml(refLabel)}</code>${senderTxt})\n    ${st}`);
    });
  }

  lines.push("", "<b>2️⃣ طلبات عملاء منتظرة:</b>");
  if (!waitingClaims.length) {
    lines.push("<i>لا توجد طلبات معلقة حالياً.</i>");
  } else {
    waitingClaims.forEach((c, idx) => {
      lines.push(`${idx + 1}. عميل <code>${c.userId}</code> | <b>${escapeHtml(c.gatewayAmountLocal)} YER</b> | مرجع: <code>${escapeHtml(c.gatewayTxId || c.gatewaySenderPhone || "-")}</code>`);
    });
  }

  lines.push("", LINE, "📡 <b>آخر محاولات اتصال القارئ بالسيرفر:</b>");
  if (!attempts.length) {
    lines.push("<i>لا توجد أي طلبات HTTP واصلة إلى /webhook/kuraimi حتى الآن.</i>");
  } else {
    attempts.forEach((a, idx) => {
      const atTime = String(a.at || "").replace("T", " ").slice(11, 19);
      const icon = a.status === 200 ? "🟢" : "🔴";
      const prevTxt = a.preview ? `\n    <code>${escapeHtml(String(a.preview).slice(0, 95))}</code>` : "";
      lines.push(
        `${idx + 1}. ${icon} <code>${escapeHtml(a.path || "/webhook/kuraimi")}</code> • HTTP <code>${a.status}</code> • <code>${escapeHtml(a.outcome)}</code>${a.detail ? ` (${escapeHtml(a.detail)})` : ""} • <code>${escapeHtml(atTime)}</code>${prevTxt}`
      );
    });
  }

  return {
    text: lines.join("\n"),
    keyboard: {
      inline_keyboard: [
        [{ text: "📥 استيراد/تسجيل رسالة كريمي الآن", callback_data: "admin:kuraimi_import_sms", style: "success" }],
        [{ text: "🔄 تحديث السجل", callback_data: "admin:kuraimi_incoming" }],
        [{ text: "🔙 العودة لإدارة الكريمي", callback_data: "admin:kuraimi_manage" }],
      ],
    },
  };
}

function buildKuraimiMacroDroidGuide(appStore = null) {
  const baseUrl = resolveWebhookBaseUrl();
  const kuraimiUrl = baseUrl ? `${baseUrl}/webhook/kuraimi` : "https://your-bot.onrender.com/webhook/kuraimi";
  const token = getEffectiveTokenSafe(appStore);
  const directKuraimiUrl = token ? `${kuraimiUrl}?token=${encodeURIComponent(token)}` : `${kuraimiUrl}?token=YOUR_TOKEN`;

  const text = [
    "📲 <b>إعدادات ماكرو جديد لنقطة مشتريات الكريمي (MacroDroid)</b>",
    LINE,
    "1️⃣ <b>المشغّل (Trigger):</b>",
    "• اختر <code>SMS Received</code> ← <b>Any Number / الكل</b>",
    "• في خانة <b>Text Content</b> اختر <b>Contains</b> واكتب: <code>تم إيداع مبلغ</code>",
    "  <i>(أو أضف أيضاً Notification Received لتطبيق الكريمي إذا كانت تصلك إشعارات التطبيق)</i>",
    "",
    "2️⃣ <b>الإجراء (Action → HTTP Request):</b>",
    "• <b>Method:</b> <code>POST</code>",
    "• <b>URL (انسخه كما هو بالكامل):</b>",
    `<code>${escapeHtml(directKuraimiUrl)}</code>`,
    "• <b>Content Type:</b> <code>application/json</code>",
    "• <b>Headers:</b> اتركه فارغاً (الرمز موجود داخل الرابط أعلاه)",
    "",
    "3️⃣ <b>محتوى الطلب (Request Body - JSON):</b>",
    "<code>{\n  \"method\": \"kuraimi_pos\",\n  \"sender\": \"{sms_number}\",\n  \"title\": \"{not_title}\",\n  \"not_text\": \"{not_text}\",\n  \"big_text\": \"{not_big_text}\",\n  \"text\": \"{sms_message} {notification} {not_text} {not_big_text}\"\n}</code>",
    "",
    "💡 <i>النظام يدعم تلقائياً نص رسائل الكريمي مثل:</i>",
    "<code>تم إيداع مبلغ 1000.0 YERمن: ياسين محمدالمرجع: 69934250</code>",
    "<i>ويحمي كل رقم مرجع من إعادة الاستخدام أو الشحن المزدوج.</i>",
  ].join("\n");

  return {
    text,
    keyboard: {
      inline_keyboard: [
        [{ text: "🔑 عرض الرمز الحالي", callback_data: "admin:jeeb_show_token" }],
        [{ text: "📋 سجل إشعارات الكريمي", callback_data: "admin:kuraimi_incoming" }],
        [{ text: "🔙 العودة لإدارة الكريمي", callback_data: "admin:kuraimi_manage" }],
      ],
    },
  };
}

function buildSmmRenderGuideMenu() {
  const text = [
    "📘 <b>دليل ربط موقع SMMTigers على استضافة Render</b>",
    LINE,
    "1️⃣ سجّل دخولك إلى لوحة تحكم <b>Render.com</b> وافتح مشروع البوت.",
    "2️⃣ من القائمة الجانبية ادخل إلى <b>Environment</b> (متغيرات البيئة).",
    "3️⃣ أضف المتغيرات التالية بدقة:",
    "",
    "• <b>SMM_PROVIDER_NAME</b>",
    "<code>SMMTigers</code>",
    "",
    "• <b>SMM_API_URL</b>",
    "<code>https://smmtigers.com/api/v2</code>",
    "",
    "• <b>SMM_API_KEY</b>",
    "<code>ضع هنا مفتاح API الخاص بحسابك في SMMTigers (من صفحة Account أو API بالموقع)</code>",
    "",
    "• <b>SMM_PROFIT_MARGIN</b> (اختياري — نسبة ربحك فوق سعر الموقع)",
    "<code>30</code>",
    "",
    "4️⃣ اضغط <b>Save Changes</b> في Render (سيتم إعادة تشغيل البوت تلقائياً وجلب كل الخدمات وتنسيقها بالتبويب!).",
    LINE,
    "💡 <b>ملاحظة:</b> يمكنك أيضاً إضافة الموقع أو أي موقع إضافي مباشرة من البوت دون تعديل Render عبر زر <b>«➕ إضافة موقع API جديد»</b>، كما يمكنك التحكم في <b>الخدمات اليدوية</b> ودمجها مع نفس التبويب.",
  ].join("\n");

  return {
    text,
    keyboard: {
      inline_keyboard: [
        [
          { text: "🔄 مزامنة الخدمات الآن", callback_data: "admin:smm_sync_now", style: "success" },
          { text: "✍️ الخدمات اليدوية", callback_data: "admin:smm_manual_list" },
        ],
        [
          { text: "🚀 إدارة مزودي الرشق", callback_data: "admin:smm_providers" },
          { text: "🔙 لإدارة الرشق", callback_data: "admin:hub:smm" },
        ],
      ],
    },
  };
}

function buildManualSmmListMenu(appStore) {
  const { getPlatformDef, getCategoryDef } = require("./smmCacheService");
  const list = appStore?.getManualSmmServices
    ? appStore.getManualSmmServices({ includeDisabled: true })
    : [];

  const lines = [
    "✍️ <b>إدارة خدمات الرشق اليدوية والمخصصة</b>",
    LINE,
    "تتيح لك هذه القائمة إضافة خدمات يدوياً (بربطها برقم خدمة في SMMTigers أو بتنفيذ يدوي مباشر منك) لتظهر في مقدمة تبويبات العملاء.",
    "",
    `📊 <b>إجمالي الخدمات اليدوية:</b> <code>${list.length}</code>`,
  ];

  const rows = [];
  if (list.length) {
    lines.push("");
    list.slice(0, 20).forEach((s, idx) => {
      const plat = getPlatformDef(s.platformKey);
      const cat = getCategoryDef(s.categoryKey);
      const stIcon = s.enabled !== false ? "🟢" : "🔴";
      const modeTag = s.executionMode === "provider" ? `API #${s.providerServiceId}` : "يدوي";
      lines.push(
        `${idx + 1}. ${stIcon} <b>${escapeHtml(s.nameAr)}</b> (${plat.icon} ${escapeHtml(plat.label_ar)} / ${escapeHtml(cat.label_ar)})\n    💰 <code>$${Number(s.pricePer1000Usd || 0).toFixed(2)} / 1k</code> | [${modeTag}]`
      );
      rows.push([
        {
          text: `${stIcon} ${s.nameAr.slice(0, 24)} ($${Number(s.pricePer1000Usd || 0).toFixed(2)})`,
          callback_data: `admin:smm_manual_m:${s.id}`,
        },
      ]);
    });
  } else {
    lines.push("", "<i>لا توجد خدمات يدوية مضافة حتى الآن. اضغط على الزر أدناه لإضافة أول خدمة.</i>");
  }

  rows.push([
    { text: "➕ إضافة خدمة رشق يدوياً", callback_data: "admin:smm_manual_add", style: "success" },
  ]);
  rows.push([
    { text: "🚀 مزودي الرشق", callback_data: "admin:smm_providers" },
    { text: "🔙 لإدارة الرشق", callback_data: "admin:hub:smm" },
  ]);

  return { text: lines.join("\n"), keyboard: { inline_keyboard: rows } };
}

function buildSingleManualSmmMenu(appStore, manualId) {
  const { getPlatformDef, getCategoryDef, getSmmPricingConfig } = require("./smmCacheService");
  const s = appStore?.getManualSmmServiceById ? appStore.getManualSmmServiceById(manualId) : null;
  if (!s) {
    return buildManualSmmListMenu(appStore);
  }
  const plat = getPlatformDef(s.platformKey);
  const cat = getCategoryDef(s.categoryKey);
  const pricing = getSmmPricingConfig(appStore);
  const priceRub1k = (Number(s.pricePer1000Usd || 0) * pricing.rubPerUsd).toFixed(2);

  const lines = [
    `✍️ <b>تفاصيل الخدمة اليدوية</b>`,
    LINE,
    `• <b>الاسم:</b> ${escapeHtml(s.nameAr)}`,
    `• <b>الحالة:</b> ${s.enabled !== false ? "✅ مفعّلة" : "❌ معطّلة"}`,
    `• <b>المنصة والتبويب:</b> ${plat.icon} ${escapeHtml(plat.label_ar)} ⬅️ ${cat.icon} ${escapeHtml(cat.label_ar)}`,
    `• <b>نوع التنفيذ:</b> ${s.executionMode === "provider" ? `آلي عبر ${escapeHtml(s.providerName || "SMMTigers")} (#${escapeHtml(s.providerServiceId)})` : "تنفيذ يدوي بواسطة المالك 👤"}`,
    `• <b>سعر البيع (لكل 1,000):</b> <code>$${Number(s.pricePer1000Usd || 0).toFixed(2)}</code> (<code>${priceRub1k} ₽</code>)`,
    `• <b>الحد الأدنى / الأقصى:</b> <code>${s.min}</code> - <code>${s.max}</code>`,
    LINE,
  ];

  return {
    text: lines.join("\n"),
    keyboard: {
      inline_keyboard: [
        [
          {
            text: s.enabled !== false ? "🔴 تعطيل الخدمة" : "🟢 تفعيل الخدمة",
            callback_data: `admin:smm_manual_tog:${s.id}`,
          },
          {
            text: "💰 تعديل السعر ($/1k)",
            callback_data: `admin:smm_manual_price:${s.id}`,
          },
        ],
        [
          { text: "🗑️ حذف الخدمة نهائياً", callback_data: `admin:smm_manual_del:${s.id}`, style: "danger" },
        ],
        [
          { text: "🔙 رجوع للخدمات اليدوية", callback_data: "admin:smm_manual_list" },
        ],
      ],
    },
  };
}

function buildPaymentMethodsHub(appStore) {
  const settings = appStore.getJeebSettings();
  const accOk = Boolean(settings.accountId && settings.accountId !== "123456789");
  const kuraimiBankCfg = typeof appStore.getKuraimiBankSettings === "function"
    ? appStore.getKuraimiBankSettings()
    : { enabled: true, accountId: process.env.KURAIMI_BANK_ACCOUNT || "3068499525", region: "north", yerPerUsd: 540, southYerPerUsd: 1650 };
  const kuraimiCfg = typeof appStore.getKuraimiSettings === "function"
    ? appStore.getKuraimiSettings()
    : { accountId: process.env.KURAIMI_POS_NUMBER || "" };
  const binanceCfg = typeof appStore.getBinanceSettings === "function"
    ? appStore.getBinanceSettings()
    : { accountId: process.env.BINANCE_PAY_ID || "" };
  const starsCfg = typeof appStore.getStarsSettings === "function"
    ? appStore.getStarsSettings()
    : { starsPerUsd: 50 };
  const cryptoConfigured = Boolean(process.env.CRYPTOMUS_MERCHANT_ID || process.env.CRYPTO_PAY_TOKEN);
  const macroToken = Boolean(getEffectiveTokenSafe(appStore));
  const bankState = kuraimiBankCfg.enabled === false ? "🔴 معطّل" : "✅";
  const bankRegionLabel = kuraimiBankCfg.region === "south" ? "جنوبي" : "شمالي";

  const lines = [
    "💳 <b>إدارة طرق الدفع (TopSIM)</b>",
    LINE,
    `• <b>محفظة جيب:</b> ${accOk ? `<code>${escapeHtml(settings.accountId)}</code> ✅` : "🔴 <i>غير مضبوط</i>"}`,
    `• <b>حساب بنك الكريمي (${bankRegionLabel}):</b> ${kuraimiBankCfg.accountId ? `<code>${escapeHtml(kuraimiBankCfg.accountId)}</code> ${bankState} (<code>$1=${kuraimiBankCfg.yerPerUsd}</code>)` : "🔴 <i>غير مضبوط (اضغط للتعيين)</i>"}`,
    `• <b>نقطة مشتريات الكريمي:</b> ${kuraimiCfg.accountId ? `<code>${escapeHtml(kuraimiCfg.accountId)}</code> ✅` : "🔴 <i>غير مضبوط (اضغط للتعيين)</i>"}`,
    `• <b>آيدي باينانس (Binance ID):</b> ${binanceCfg.accountId ? `<code>${escapeHtml(binanceCfg.accountId)}</code> ✅` : "🔴 <i>غير مضبوط (اضغط للتعيين)</i>"}`,
    `• <b>نجوم تيليجرام:</b> 🟢 مفعلة (<code>${starsCfg.starsPerUsd} ⭐ = $1</code>)`,
    `• <b>العملات الرقمية المشفرة:</b> ${cryptoConfigured ? "🟢 مفعلة (Cryptomus / CryptoBot)" : "🟡 تتطلب مفاتيح API"}`,
    `• <b>ربط MacroDroid:</b> ${macroToken ? "🟢 جاهز لاستقبال الإشعارات" : "🟡 يحتاج توليد رمز الأمان"}`,
    LINE,
    "<i>اختر طريقة الدفع التي تريد إدارتها وتعديلها:</i>",
  ];

  return {
    text: lines.join("\n"),
    keyboard: {
      inline_keyboard: [
        [{ text: "🤖 ربط واختبار MacroDroid (الدفع التلقائي)", callback_data: "admin:macrodroid_hub", style: "success" }],
        [{ text: "📲 إدارة دفع جيب (Jaib)", callback_data: "admin:jeeb_hub", style: "primary" }],
        [{ text: `🏦 إدارة حساب بنك الكريمي (${bankRegionLabel})`, callback_data: "admin:kuraimi_bank_manage", style: "primary" }],
        [{ text: "💳 إدارة نقطة مشتريات الكريمي", callback_data: "admin:kuraimi_manage" }],
        [{ text: "🪙 إدارة ايدي باينانس (Binance ID)", callback_data: "admin:binance_manage" }],
        [{ text: "⭐ إدارة نجوم تيليجرام", callback_data: "admin:stars_manage" }],
        [{ text: "💎 الشحن عبر العملات الرقمية", callback_data: "admin:crypto_manage" }],
        [{ text: "🔙 العودة للوحة المالك", callback_data: "admin:panel" }],
      ],
    },
  };
}

function buildKuraimiBankIncomingLogMenu(appStore) {
  const list = typeof appStore.getReceivedGatewayPayments === "function"
    ? [...appStore.getReceivedGatewayPayments("kuraimi_bank")].slice(-6).reverse()
    : [];
  const waitingClaims = typeof appStore.getPendingGatewayClaims === "function"
    ? appStore.getPendingGatewayClaims("kuraimi_bank").slice(-5).reverse()
    : [];
  const allAttempts = typeof appStore.getWebhookAttempts === "function"
    ? appStore.getWebhookAttempts(10)
    : [];
  const bankAttempts = allAttempts.filter((a) => String(a.path || "").toLowerCase().includes("kuraimi-bank"));
  const attempts = (bankAttempts.length ? bankAttempts : allAttempts.filter((a) => String(a.path || "").toLowerCase().includes("kuraimi"))).slice(0, 6);

  const lines = [
    "📥 <b>سجل إشعارات حساب بنك الكريمي (شمالي)</b>",
    LINE,
  ];

  if (!list.length) {
    lines.push("• لا توجد إشعارات إيداع لحساب بنك الكريمي مسجلة حتى الآن.");
  } else {
    lines.push("<b>1️⃣ آخر الإشعارات المستلمة:</b>");
    list.forEach((rec, idx) => {
      const refLabel = rec.txId || rec.senderPhoneNormalized || "";
      const senderTxt = rec.senderName ? `المودِع: <b>${escapeHtml(rec.senderName)}</b>` : "";
      const metaParts = [senderTxt, refLabel ? `مرجع: <code>${escapeHtml(refLabel)}</code>` : ""].filter(Boolean).join(" | ");
      const st = rec.claimed ? `✅ شُحنت للعميل <code>${rec.claimedByUserId || ""}</code>` : "🟡 جاهزة للمطابقة";
      lines.push(`${idx + 1}. <b>${escapeHtml(rec.amountLocal)} ${escapeHtml(rec.currency)}</b>${metaParts ? ` (${metaParts})` : ""}\n    ${st}`);
    });
  }

  lines.push("", "<b>2️⃣ طلبات عملاء منتظرة:</b>");
  if (!waitingClaims.length) {
    lines.push("<i>لا توجد طلبات معلقة حالياً.</i>");
  } else {
    waitingClaims.forEach((c, idx) => {
      const lbl = c.gatewaySenderName || c.gatewayTxId || c.gatewaySenderPhone || "-";
      lines.push(`${idx + 1}. عميل <code>${c.userId}</code> | <b>${escapeHtml(c.gatewayAmountLocal)} YER</b> | المودِع/المرجع: <code>${escapeHtml(lbl)}</code>`);
    });
  }

  lines.push("", LINE, "📡 <b>آخر محاولات اتصال القارئ بالسيرفر:</b>");
  if (!attempts.length) {
    lines.push("<i>لا توجد أي طلبات HTTP واصلة إلى /webhook/kuraimi-bank حتى الآن.</i>");
  } else {
    attempts.forEach((a, idx) => {
      const atTime = String(a.at || "").replace("T", " ").slice(11, 19);
      const icon = a.status === 200 ? "🟢" : "🔴";
      const prevTxt = a.preview ? `\n    <code>${escapeHtml(String(a.preview).slice(0, 95))}</code>` : "";
      lines.push(
        `${idx + 1}. ${icon} <code>${escapeHtml(a.path || "/webhook/kuraimi-bank")}</code> • HTTP <code>${a.status}</code> • <code>${escapeHtml(a.outcome)}</code>${a.detail ? ` (${escapeHtml(a.detail)})` : ""} • <code>${escapeHtml(atTime)}</code>${prevTxt}`
      );
    });
  }

  return {
    text: lines.join("\n"),
    keyboard: {
      inline_keyboard: [
        [{ text: "📥 استيراد/تسجيل رسالة بنك الكريمي الآن", callback_data: "admin:kuraimi_bank_import_sms", style: "success" }],
        [{ text: "🔄 تحديث السجل", callback_data: "admin:kuraimi_bank_incoming" }],
        [{ text: "🔙 العودة لإدارة حساب بنك الكريمي", callback_data: "admin:kuraimi_bank_manage" }],
      ],
    },
  };
}

function buildKuraimiBankMacroDroidGuide(appStore = null) {
  const baseUrl = resolveWebhookBaseUrl();
  const bankUrl = baseUrl ? `${baseUrl}/webhook/kuraimi-bank` : "https://your-bot.onrender.com/webhook/kuraimi-bank";
  const token = getEffectiveTokenSafe(appStore);
  const directBankUrl = token ? `${bankUrl}?token=${encodeURIComponent(token)}` : `${bankUrl}?token=YOUR_TOKEN`;

  const text = [
    "🏦 <b>إعدادات ماكرو حساب بنك الكريمي (شمالي) في MacroDroid</b>",
    LINE,
    "1️⃣ <b>المشغّل (Trigger):</b>",
    "• اختر <code>SMS Received</code> ← <b>Any Number / الكل</b>",
    "• في خانة <b>Text Content</b> اختر <b>Contains</b> واكتب: <code>أودع/</code>",
    "  <i>(أو اكتب <code>لحسابك مبلغ</code> — ويمكنك أيضاً إضافة Notification Received لتطبيق الكريمي جوال)</i>",
    "",
    "2️⃣ <b>الإجراء (Action → HTTP Request):</b>",
    "• <b>Method:</b> <code>POST</code>",
    "• <b>URL (انسخه كما هو بالكامل):</b>",
    `<code>${escapeHtml(directBankUrl)}</code>`,
    "• <b>Content Type:</b> <code>application/json</code>",
    "• <b>Headers:</b> اتركه فارغاً (الرمز موجود داخل الرابط أعلاه)",
    "",
    "3️⃣ <b>محتوى الطلب (Request Body - JSON):</b>",
    "<code>{\n  \"method\": \"kuraimi_bank\",\n  \"sender\": \"{sms_number}\",\n  \"title\": \"{not_title}\",\n  \"not_text\": \"{not_text}\",\n  \"big_text\": \"{not_big_text}\",\n  \"text\": \"{sms_message} {notification} {not_text} {not_big_text}\"\n}</code>",
    "",
    "💡 <i>النظام مبرمج على صيغة رسائل حسابك الفعلية:</i>",
    "<code>أودع/ياسين محمد احمد علي اليمني لحسابك مبلغ 33000 رصيدك 33022.6 YER</code>",
    "<i>ويطابق المبلغ + اسم المودِع تلقائياً بسعر الشمالي (<code>$1 = 540 ر.ي</code>) ويمنع التكرار.</i>",
  ].join("\n");

  return {
    text,
    keyboard: {
      inline_keyboard: [
        [{ text: "🔑 عرض الرمز الحالي", callback_data: "admin:jeeb_show_token" }],
        [{ text: "📋 سجل إشعارات بنك الكريمي", callback_data: "admin:kuraimi_bank_incoming" }],
        [{ text: "🔙 العودة لإدارة حساب بنك الكريمي", callback_data: "admin:kuraimi_bank_manage" }],
      ],
    },
  };
}

function buildKuraimiBankManageMenu(appStore) {
  const cfg = typeof appStore?.getKuraimiBankSettings === "function"
    ? appStore.getKuraimiBankSettings()
    : { enabled: true, accountId: "3068499525", accountName: "ياسين محمد احمد اليمني", region: "north", yerPerUsd: 540, southYerPerUsd: 1650, minYer: 50 };
  const baseUrl = resolveWebhookBaseUrl();
  const token = getEffectiveTokenSafe(appStore);
  const webhookBase = baseUrl ? `${baseUrl}/webhook/kuraimi-bank` : "https://your-bot.onrender.com/webhook/kuraimi-bank";
  const webhookUrl = token ? `${webhookBase}?token=${encodeURIComponent(token)}` : `${webhookBase}?token=YOUR_TOKEN`;
  const incomingCount = typeof appStore?.getReceivedGatewayPayments === "function"
    ? appStore.getReceivedGatewayPayments("kuraimi_bank").length
    : 0;
  const isNorth = cfg.region !== "south";
  const lines = [
    `🏦 <b>إدارة حساب بنك الكريمي (${isNorth ? "شمالي فقط" : "جنوبي"})</b>`,
    LINE,
    `• <b>الحالة:</b> ${cfg.enabled !== false ? "🟢 مفعّل للعملاء" : "🔴 معطّل مؤقتاً"}`,
    `• <b>رقم الحساب:</b> ${cfg.accountId ? `<code>${escapeHtml(cfg.accountId)}</code> ✅` : "🔴 <i>غير مضبوط!</i>"}`,
    `• <b>اسم المستلم:</b> ${cfg.accountName ? escapeHtml(cfg.accountName) : "<i>غير محدد (اختياري)</i>"}`,
    `• <b>نوع العملة:</b> <b>${isNorth ? "ريال شمالي (العملة القديمة / صنعاء)" : "ريال جنوبي (عدن)"}</b>`,
    `• <b>سعر الصرف النشط (${isNorth ? "شمالي" : "جنوبي"}):</b> <code>$1.00 = ${cfg.yerPerUsd} ر.ي</code>`,
    `• <b>سعر الريال الجنوبي (مرجع وتنبيه):</b> <code>$1.00 = ${cfg.southYerPerUsd || 1650} ر.ي</code>`,
    `• <b>الحد الأدنى:</b> <code>${cfg.minYer} ر.ي</code>`,
    `• <b>إشعارات بنك الكريمي المستلمة:</b> <code>${incomingCount}</code>`,
    `• <b>رابط MacroDroid الجاهز:</b>\n<code>${escapeHtml(webhookUrl)}</code>`,
    LINE,
  ];
  return {
    text: lines.join("\n"),
    keyboard: {
      inline_keyboard: [
        [
          { text: "📲 إعداد ماكرو بنك الكريمي (جاهز للنسخ)", callback_data: "admin:kuraimi_bank_guide", style: "primary" },
        ],
        [
          { text: cfg.enabled !== false ? "🔴 تعطيل مؤقت" : "🟢 تفعيل للعملاء", callback_data: "admin:kuraimi_bank_toggle" },
          { text: "📥 استيراد رسالة يدوياً", callback_data: "admin:kuraimi_bank_import_sms" },
        ],
        [
          { text: "✏️ تعديل رقم الحساب", callback_data: "admin:kuraimi_bank_set_account" },
          { text: "👤 اسم المستلم", callback_data: "admin:kuraimi_bank_set_name" },
        ],
        [
          { text: "💱 سعر الشمالي (ر.ي/$)", callback_data: "admin:kuraimi_bank_set_rate" },
          { text: "📌 سعر الجنوبي (مرجع)", callback_data: "admin:kuraimi_bank_set_south_rate" },
        ],
        [
          { text: "📉 الحد الأدنى (ر.ي)", callback_data: "admin:kuraimi_bank_set_min" },
          { text: "📋 سجل الإشعارات", callback_data: "admin:kuraimi_bank_incoming" },
        ],
        [{ text: "🔙 العودة لإدارة طرق الدفع", callback_data: "admin:payment_methods" }],
      ],
    },
  };
}

function buildKuraimiManageMenu(appStore) {
  const cfg = typeof appStore?.getKuraimiSettings === "function"
    ? appStore.getKuraimiSettings()
    : { accountId: "", accountName: "", yerPerUsd: 550, minYer: 50 };
  const baseUrl = resolveWebhookBaseUrl();
  const token = getEffectiveTokenSafe(appStore);
  const webhookBase = baseUrl ? `${baseUrl}/webhook/kuraimi` : "https://your-bot.onrender.com/webhook/kuraimi";
  const webhookUrl = token ? `${webhookBase}?token=${encodeURIComponent(token)}` : `${webhookBase}?token=YOUR_TOKEN`;
  const incomingCount = typeof appStore?.getReceivedGatewayPayments === "function"
    ? appStore.getReceivedGatewayPayments("kuraimi_pos").length
    : 0;
  const lines = [
    "💳 <b>إدارة نقطة مشتريات الكريمي (حاسب)</b>",
    LINE,
    `• <b>رقم النقطة / الحساب:</b> ${cfg.accountId ? `<code>${escapeHtml(cfg.accountId)}</code> ✅` : "🔴 <i>غير مضبوط!</i>"}`,
    `• <b>اسم المستلم:</b> ${cfg.accountName ? escapeHtml(cfg.accountName) : "<i>غير محدد (اختياري)</i>"}`,
    `• <b>سعر الصرف:</b> <code>$1.00 = ${cfg.yerPerUsd} ر.ي</code>`,
    `• <b>الحد الأدنى:</b> <code>${cfg.minYer} ر.ي</code>`,
    `• <b>إشعارات الكريمي المستلمة:</b> <code>${incomingCount}</code>`,
    `• <b>رابط MacroDroid الجاهز الخاص بالكريمي:</b>\n<code>${escapeHtml(webhookUrl)}</code>`,
    LINE,
  ];
  return {
    text: lines.join("\n"),
    keyboard: {
      inline_keyboard: [
        [
          { text: "📲 إعداد ماكرو الكريمي (جاهز للنسخ)", callback_data: "admin:kuraimi_guide", style: "primary" },
        ],
        [
          { text: "✏️ تعديل رقم نقطة الكريمي", callback_data: "admin:kuraimi_set_account" },
          { text: "👤 اسم المستلم", callback_data: "admin:kuraimi_set_name" },
        ],
        [
          { text: "💱 سعر الصرف (ر.ي)", callback_data: "admin:kuraimi_set_rate" },
          { text: "📉 الحد الأدنى (ر.ي)", callback_data: "admin:kuraimi_set_min" },
        ],
        [
          { text: "📋 سجل إشعارات الكريمي", callback_data: "admin:kuraimi_incoming" },
          { text: "🤖 ربط MacroDroid", callback_data: "admin:macrodroid_hub" },
        ],
        [{ text: "🔙 العودة لإدارة طرق الدفع", callback_data: "admin:payment_methods" }],
      ],
    },
  };
}

function buildBinanceManageMenu(appStore) {
  const cfg = typeof appStore?.getBinanceSettings === "function"
    ? appStore.getBinanceSettings()
    : { accountId: "", accountName: "", minUsd: 1 };
  let binanceApiReady = false;
  let diag = {};
  try {
    const binanceApi = require("./binanceApiService");
    binanceApiReady = binanceApi.isBinanceApiConfigured();
    diag = binanceApi.getLastBinanceDiagnostics();
  } catch (_) {}
  const emailActive = Boolean(process.env.GMAIL_IMAP_USER && process.env.GMAIL_IMAP_APP_PASSWORD);
  const paySyncCount = typeof appStore?.getReceivedGatewayPayments === "function"
    ? appStore.getReceivedGatewayPayments("binance").length
    : 0;
  const spotSyncCount = typeof appStore?.getReceivedGatewayPayments === "function"
    ? appStore.getReceivedGatewayPayments("crypto_binance").length
    : 0;
  const diagStatus = diag?.ok === true
    ? "✅ آخر اتصال ناجح"
    : diag?.ok === false
      ? `⚠️ ${diag.message || diag.errorCode}`
      : "جاهز (سيُختبر عند المزامنة أو الضغط على اختبار)";
  const lines = [
    "🪙 <b>إدارة باينانس والعملات الرقمية (Binance API)</b>",
    LINE,
    `• <b>معرف باينانس (Pay ID):</b> ${cfg.accountId ? `<code>${escapeHtml(cfg.accountId)}</code> ✅` : "🔴 <i>غير مضبوط!</i>"}`,
    `• <b>الاسم / الملاحظة:</b> ${cfg.accountName ? escapeHtml(cfg.accountName) : "<i>غير محدد (اختياري)</i>"}`,
    `• <b>الحد الأدنى للشحن:</b> <code>$${Number(cfg.minUsd || 1).toFixed(2)}</code>`,
    `• <b>مفاتيح Binance API:</b> ${binanceApiReady ? "🟢 مضافة ومفعلة تلقائياً (Pay + Crypto)" : "⚪ غير مضافة (BINANCE_API_KEY / BINANCE_API_SECRET)"}`,
    `• <b>التحقق عبر الإيميل (اختياري):</b> ${emailActive ? "🟢 مفعل" : "⚪ غير مفعل"}`,
    `• <b>الإيداعات المستوردة:</b> Pay: <code>${paySyncCount}</code> | Crypto: <code>${spotSyncCount}</code>`,
    ...(binanceApiReady ? [`• <b>حالة الاتصال:</b> ${escapeHtml(diagStatus)}`] : []),
    LINE,
  ];
  return {
    text: lines.join("\n"),
    keyboard: {
      inline_keyboard: [
        [
          { text: "🧪 اختبار ربط Binance API الآن", callback_data: "admin:binance_test_api", style: "primary" },
          { text: "🔄 مزامنة الإيداعات الآن", callback_data: "admin:binance_sync_now", style: "success" },
        ],
        [
          { text: "✏️ تعديل Binance Pay ID", callback_data: "admin:binance_set_id" },
          { text: "👤 تعديل الاسم", callback_data: "admin:binance_set_name" },
        ],
        [
          { text: "📉 تعديل الحد الأدنى ($)", callback_data: "admin:binance_set_min" },
          { text: "🤖 ربط MacroDroid", callback_data: "admin:macrodroid_hub" },
        ],
        [{ text: "🔙 العودة لإدارة طرق الدفع", callback_data: "admin:payment_methods" }],
      ],
    },
  };
}

function buildStarsManageMenu(appStore) {
  const cfg = typeof appStore?.getStarsSettings === "function"
    ? appStore.getStarsSettings()
    : { starsPerUsd: 50 };
  const lines = [
    "⭐ <b>إدارة نجوم تيليجرام (Telegram Stars)</b>",
    LINE,
    "الدفع الرسمي المباشر عبر نجوم تيليجرام داخل البوت والتطبيق المصغر.",
    `• <b>الحالة:</b> 🟢 مفعلة تلقائياً`,
    `• <b>معدل التحويل الحالي:</b> <code>${cfg.starsPerUsd} نجمة ⭐ = $1.00</code>`,
    LINE,
  ];
  return {
    text: lines.join("\n"),
    keyboard: {
      inline_keyboard: [
        [{ text: "⭐ تعديل عدد النجوم لكل 1 دولار", callback_data: "admin:stars_set_rate" }],
        [{ text: "🔙 العودة لإدارة طرق الدفع", callback_data: "admin:payment_methods" }],
      ],
    },
  };
}

function buildCryptoManageMenu(appStore) {
  const hasCryptoBot = Boolean(process.env.CRYPTO_PAY_TOKEN || process.env.CRYPTO_BOT_TOKEN);
  const hasCryptomus = Boolean(process.env.CRYPTOMUS_MERCHANT_ID && process.env.CRYPTOMUS_API_KEY);
  let hasBinanceApi = false;
  try {
    hasBinanceApi = require("./binanceApiService").isBinanceApiConfigured();
  } catch (_) {}
  const baseUrl = resolveWebhookBaseUrl();
  const lines = [
    "💎 <b>إدارة الشحن عبر العملات الرقمية المشفرة</b>",
    LINE,
    `• <b>إيداع باينانس المباشر (Binance API):</b> ${hasBinanceApi ? "🟢 مفعل تلقائياً (USDT/TON/TRX/BTC/ETH)" : "⚪ غير مفعل (أضف BINANCE_API_KEY و BINANCE_API_SECRET)"}`,
    `• <b>بوابة Crypto Pay (@CryptoBot):</b> ${hasCryptoBot ? "🟢 مفعلة وتعمل (Webhook + فحص تلقائي)" : "⚪ غير مفعلة"}`,
    `• <b>بوابة Cryptomus:</b> ${hasCryptomus ? "🟢 مفعلة وتعمل (Webhook + فحص تلقائي)" : "⚪ غير مفعلة"}`,
    "",
    "📡 <b>روابط Webhook لبوابات الكريبتو:</b>",
    `• CryptoBot: <code>${escapeHtml(baseUrl ? `${baseUrl}/crypto-webhook` : "https://your-bot.onrender.com/crypto-webhook")}</code>`,
    `• Cryptomus: <code>${escapeHtml(baseUrl ? `${baseUrl}/cryptomus-webhook` : "https://your-bot.onrender.com/cryptomus-webhook")}</code>`,
    LINE,
    "تتيح للعملاء الدفع بالعملات الرقمية (USDT, TON, TRX, BTC, ETH) وشحن الرصيد تلقائياً بالدولار.",
  ];
  return {
    text: lines.join("\n"),
    keyboard: {
      inline_keyboard: [
        [
          { text: "🧪 اختبار Binance API", callback_data: "admin:binance_test_api", style: "primary" },
          { text: "🔄 مزامنة باينانس", callback_data: "admin:binance_sync_now", style: "success" },
        ],
        [{ text: "🔄 تحديث الحالة", callback_data: "admin:crypto_manage" }],
        [{ text: "🔙 العودة لإدارة طرق الدفع", callback_data: "admin:payment_methods" }],
      ],
    },
  };
}

function buildBackupManagerHub(appStore) {
  const usersCount = (appStore.getUsers ? appStore.getUsers() : []).length;
  const txCount = Array.isArray(appStore.transactions) ? appStore.transactions.length : 0;
  const lines = [
    "💾 <b>نظام النسخ الاحتياطي (رفع ودفح النسخ)</b>",
    LINE,
    `• <b>العملاء المسجلون:</b> <code>${usersCount}</code>`,
    `• <b>المعاملات المحفوظة:</b> <code>${txCount}</code>`,
    LINE,
    "💡 يمكنك تنزيل نسخة احتياطية بصيغة JSON لحفظ بيانات البوت، أو رفع ملف نسخة احتياطية سابقة لاستعادة كافة البيانات فوراً.",
  ];

  return {
    text: lines.join("\n"),
    keyboard: {
      inline_keyboard: [
        [{ text: "📥 تنزيل نسخة احتياطية كاملة (JSON)", callback_data: "admin:acc_export_json", style: "success" }],
        [{ text: "📤 رفع واستعادة نسخة احتياطية (Restore)", callback_data: "admin:restore_data", style: "primary" }],
        [{ text: "🗂 حفظ السيرفر تلقائياً", callback_data: "admin:upload_data" }],
        [{ text: "🔙 العودة للوحة المالك", callback_data: "admin:panel" }],
      ],
    },
  };
}

module.exports = {
  getHubMeta,
  maskKey,
  buildServiceHub,
  buildWaReadyProvidersMenu,
  buildSingleWaReadyProviderMenu,
  buildSingleServiceCheckReport,
  buildFinancialCenterReport,
  buildDiagnosticsReport,
  buildOrdersLogMenu,
  buildUsersHubMenu,
  buildUsersGridMenu,
  buildUserSearchResultsMenu,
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
};
