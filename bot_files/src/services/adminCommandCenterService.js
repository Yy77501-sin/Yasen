const { checkSmsProviderBalance, checkSmmProviderBalance } = require("./providerManagementService");
const { getRecentErrors } = require("./errorLogger");
const { checkChannelsBotAdminStatus } = require("./channelService");
const { escapeHtml, formatRuble, formatUsd, RUB_PER_USD } = require("../utils/formatters");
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
    const cachePath = path.join(__dirname, "..", "..", "smm_cache.json");
    if (!fs.existsSync(cachePath)) return 0;
    const raw = JSON.parse(fs.readFileSync(cachePath, "utf8") || "{}");
    return Array.isArray(raw.services) ? raw.services.length : 0;
  } catch (_) {
    return 0;
  }
}

function getSmmProviderList(appStore) {
  let list = appStore && typeof appStore.getSmmProviders === "function"
    ? [...appStore.getSmmProviders()]
    : [];

  const envUrl = String(process.env.SMM_API_URL || "").trim();
  const envKey = String(process.env.SMM_API_KEY || "").trim();
  if (envUrl && envKey && !list.some((p) => p.url === envUrl)) {
    list.unshift({
      id: "smm_env_default",
      name: "مزود الرشق الرئيسي (.env)",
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

  const lines = [
    `<b>${meta.title}</b>`,
    LINE,
    `• <b>حالة القسم:</b> ${cfg.enabled !== false ? "✅ مفعّل للعملاء" : "⏸️ متوقف (صيانة)"}`,
    `• <b>نسبة هامش الربح:</b> <code>${cfg.profitMarginPercent ?? 30}%</code>`,
    ...(meta.key !== "smm"
      ? [`• <b>سعر الصرف للقسم:</b> <code>${cfg.exchangeRateRubPerUsd || RUB_PER_USD} ₽</code> لكل <code>$1</code>`]
      : [`• <b>الخدمات المزامنة بالكاش:</b> <code>${getSmmCacheCount()}</code> خدمة`]),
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
      { text: "🔄 مزامنة وسحب جميع خدمات الرشق الآن", callback_data: "admin:smm_sync_now" },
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
  const checked = await checkAllThreeServicesProviders(appStore);
  const errors = getRecentErrors(8) || [];
  const allOrders = appStore.getServiceOrdersSummary("all", 5);
  const issues = [];
  const channelChecks = bot ? await checkChannelsBotAdminStatus(bot) : [];

  for (const ch of channelChecks) {
    if (!ch.ok) {
      issues.push(
        `📢 قناة <b>${escapeHtml(ch.channel.chatId)}</b>: البوت ليس <b>مشرفاً (Admin)</b> فيها أو لا يمكن الوصول إليها (${escapeHtml(ch.error || ch.status)}) — الاشتراك الإجباري والنشر سيتخطاها حتى يتم رفعه مشرفاً!`
      );
    }
  }

  const smsTokenOk = Boolean(String(process.env.SMS_WEBHOOK_TOKEN || "").trim());
  if (!smsTokenOk) {
    issues.push("📲 <b>محفظة جيب / MacroDroid:</b> مفتاح <code>SMS_WEBHOOK_TOKEN</code> غير مضبوط — الدفع التلقائي عبر MacroDroid متوقف حتى يتم إضافته في متغيرات Render!");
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
      ? `⚠️ <b>تم اكتشاف (${issues.length}) ملاحظات/مشكلات:</b>\n${issues.map((i) => `• ${i}`).join("\n")}`
      : "✅ <b>ممتاز! جميع الأقسام والمواقع تعمل بدون مشاكل ظاهرة.</b>",
    "",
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

  const lines = [
    "👥 <b>إدارة العملاء والمحافظ المالية</b>",
    LINE,
    `• <b>إجمالي العملاء:</b> <code>${fin.totalUsers}</code>`,
    `• <b>عملاء نشطون (اشتروا):</b> <code>${fin.activeUsersCount}</code>`,
    `• <b>عملاء لديهم رصيد:</b> <code>${fin.usersWithBalanceCount}</code>`,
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

  return {
    text: lines.join("\n"),
    keyboard: {
      inline_keyboard: [
        [
          { text: "➕ إضافة رصيد لعميل", callback_data: "admin:add_balance" },
          { text: "➖ خصم رصيد من عميل", callback_data: "admin:deduct_balance" },
        ],
        [
          { text: "🔍 بحث عن عميل بالآيدي أو المعرف", callback_data: "admin:search_user" },
        ],
        [
          { text: "👤 عرض آخر العملاء", callback_data: "admin:view_users" },
          { text: "📄 تصدير قائمة العملاء", callback_data: "admin:export_users" },
        ],
        [
          { text: "🔙 العودة للوحة المالك", callback_data: "admin:panel" },
        ],
      ],
    },
  };
}

function resolveWebhookBaseUrl() {
  return String(
    process.env.PUBLIC_BASE_URL ||
      process.env.RENDER_EXTERNAL_URL ||
      process.env.KEEP_ALIVE_URL ||
      ""
  )
    .trim()
    .replace(/\/+$/, "");
}

function buildJeebAdminHub(appStore) {
  const settings = appStore.getJeebSettings();
  const baseUrl = resolveWebhookBaseUrl();
  const webhookUrl = baseUrl ? `${baseUrl}/webhook/jeeb` : "https://your-bot.onrender.com/webhook/jeeb";
  const tokenSet = Boolean(String(process.env.SMS_WEBHOOK_TOKEN || "").trim());

  const incoming = typeof appStore.getReceivedGatewayPayments === "function"
    ? appStore.getReceivedGatewayPayments("jeeb")
    : [];
  const unclaimedCount = incoming.filter((r) => !r.claimed).length;
  const claimedCount = incoming.filter((r) => r.claimed).length;
  const pendingClaims = (appStore.transactions || []).filter(
    (t) => t.type === "topup_gateway_pending" && t.status === "pending" && t.gatewayMethod === "jeeb"
  ).length;

  const accOk = Boolean(settings.accountId && settings.accountId !== "123456789");
  const lines = [
    "📲 <b>إدارة الدفع التلقائي — محفظة جيب (MacroDroid)</b>",
    LINE,
    `• <b>حساب جيب المستلم:</b> ${accOk ? `<code>${escapeHtml(settings.accountId)}</code> ✅` : "🔴 <i>غير مضبوط!</i>"}`,
    `• <b>اسم المستلم:</b> ${settings.accountName ? escapeHtml(settings.accountName) : "<i>غير محدد (اختياري)</i>"}`,
    `• <b>سعر الصرف:</b> كل <code>$1.00</code> = <code>${settings.yerPerUsd} ر.ي</code>`,
    `• <b>الحد الأدنى:</b> <code>${settings.minYer} ر.ي</code>`,
    LINE,
    `• <b>رمز أمان MacroDroid:</b> ${tokenSet ? "🟢 مضبوط (<code>SMS_WEBHOOK_TOKEN</code>)" : "🔴 غير مضبوط في Render!"}`,
    `• <b>رابط الاستقبال (Webhook):</b>\n<code>${escapeHtml(webhookUrl)}</code>`,
    LINE,
    `📥 <b>إشعارات جيب المستلمة:</b> <code>${incoming.length}</code> (بانتظار المطالبة: <code>${unclaimedCount}</code> | منفّذة: <code>${claimedCount}</code>)`,
    `⏳ <b>طلبات عملاء معلقة:</b> <code>${pendingClaims}</code>`,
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
          { text: "💱 تعديل سعر الدولار (ر.ي)", callback_data: "admin:jeeb_set_rate" },
          { text: "📥 سجل إشعارات MacroDroid", callback_data: "admin:jeeb_incoming" },
        ],
        [
          { text: "📋 دليل ربط MacroDroid", callback_data: "admin:jeeb_guide" },
          { text: "🧪 اختبار قراءة رسالة جيب", callback_data: "admin:jeeb_test_parse" },
        ],
        [{ text: "🔙 العودة للوحة المالك", callback_data: "admin:panel" }],
      ],
    },
  };
}

function buildJeebIncomingLogMenu(appStore) {
  const list = typeof appStore.getReceivedGatewayPayments === "function"
    ? [...appStore.getReceivedGatewayPayments("jeeb")].slice(-8).reverse()
    : [];

  const lines = [
    "📥 <b>آخر إشعارات محفظة جيب (من MacroDroid)</b>",
    LINE,
  ];

  if (!list.length) {
    lines.push("لم يصل أي إشعار تحويل من MacroDroid حتى الآن.");
  } else {
    list.forEach((rec, idx) => {
      const phoneLabel = rec.senderPhoneNormalized || rec.senderPhone || rec.claimedTxId || "";
      const refLabel = phoneLabel
        ? `رقم المرسل: <code>${escapeHtml(phoneLabel)}</code>`
        : rec.hasTxId && rec.txId
          ? `مرجع: <code>${escapeHtml(rec.txId)}</code>`
          : "<i>بدون رقم مرسل بالإشعار</i>";
      const st = rec.claimed
        ? `✅ شُحنت تلقائياً للعميل <code>${rec.claimedByUserId || ""}</code>`
        : "🟡 بانتظار تأكيد العميل (سيُشحن تلقائياً فور إدخال رقم جواله والمبلغ)";
      lines.push(
        `${idx + 1}. <b>${escapeHtml(rec.amountLocal)} ${escapeHtml(rec.currency)}</b> (${refLabel})\n    ${st}`
      );
    });
  }

  return {
    text: lines.join("\n"),
    keyboard: {
      inline_keyboard: [
        [{ text: "🔄 تحديث السجل", callback_data: "admin:jeeb_incoming" }],
        [{ text: "🔙 العودة لإدارة جيب", callback_data: "admin:jeeb_hub" }],
      ],
    },
  };
}

function buildMacroDroidGuideText() {
  const baseUrl = resolveWebhookBaseUrl();
  const url = baseUrl ? `${baseUrl}/webhook/jeeb` : "https://your-bot.onrender.com/webhook/jeeb";
  const text = [
    "📋 <b>دليل ربط تطبيق MacroDroid بمحفظة جيب (100% تلقائي)</b>",
    LINE,
    "1️⃣ <b>في Render (متغيرات البيئة Environment):</b>",
    "• أضف <code>SMS_WEBHOOK_TOKEN</code> وضع فيه كلمة سر قوية من اختيارك.",
    "• أضف <code>JEEB_ACCOUNT_ID</code> وضع فيه رقم/كود محفظتك في جيب.",
    "",
    "2️⃣ <b>في تطبيق MacroDroid (إنشاء ماكرو جديد):</b>",
    "• <b>المشغّل (Trigger):</b> اختر <b>واحداً فقط</b> حتى لا يتكرر الإشعار:",
    "   - <i>Notification Received</i> (تطبيق <b>جيب / Jaib</b>)",
    "   - أو <i>SMS Received</i> (لرسائل جيب النصية).",
    "<i>(ملاحظة: البوت يستخرج المبلغ + رقم جوال المرسل تلقائياً من رسالة جيب ويطابقهما مع إدخال العميل في النموذج ✅)</i>",
    "",
    "• <b>الإجراء (Action ← HTTP Request):</b>",
    `   - <b>Method:</b> <code>POST</code>`,
    `   - <b>URL:</b> <code>${escapeHtml(url)}</code>`,
    "   - <b>Content-Type:</b> <code>application/json</code>",
    "   - <b>Headers:</b> <code>X-Webhook-Token</code> = قيمة <code>SMS_WEBHOOK_TOKEN</code>",
    "   - <b>Body (JSON):</b>",
    "<code>{\n  \"method\": \"jeeb\",\n  \"sender\": \"{sms_number}\",\n  \"title\": \"{not_title}\",\n  \"text\": \"{notification} {sms_body}\"\n}</code>",
    "",
    "3️⃣ بعد الحفظ، اضغط زر <b>«🧪 اختبار قراءة رسالة جيب»</b> وألصق نسخة من إشعار جيب للتأكد من استخراج المبلغ ورقم المرسل بدقة.",
  ].join("\n");

  return {
    text,
    keyboard: {
      inline_keyboard: [[{ text: "🔙 العودة لإدارة جيب", callback_data: "admin:jeeb_hub" }]],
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
  buildJeebAdminHub,
  buildJeebIncomingLogMenu,
  buildMacroDroidGuideText,
};
