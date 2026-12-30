const axios = require("axios");
const { getSmsProvider } = require("../constants/smsProviders");
const { getAxiosNetworkOptions } = require("../utils/network");
const { logBotError } = require("./errorLogger");

const smmProxyUrl = String(process.env.SMM_PROXY_URL || process.env.HTTPS_PROXY || process.env.HTTP_PROXY || "").trim();
const smmNetworkOptions = getAxiosNetworkOptions(smmProxyUrl);

/**
 * Check SMS Provider (Grizzly / HeroSMS / Server 1 / Server 2) Connection and Balance
 */
async function checkSmsProviderBalance(providerKey, appStore) {
  let provider = null;
  const keyStr = String(providerKey || "");
  if (keyStr.startsWith("wa_") || keyStr.startsWith("tg_")) {
    provider = getSmsProvider(keyStr);
  }
  if (!provider && appStore && typeof appStore.getSmsProvider === "function") {
    provider = appStore.getSmsProvider(keyStr);
  }
  if (!provider) {
    provider = getSmsProvider(keyStr);
  }

  const name = provider?.name || (keyStr === "server1" ? "HeroSMS" : "Grizzly");
  const baseUrl = provider?.baseUrl || "";
  const apiKey = provider?.apiKey || "";
  const providerCurrency = String(provider?.currency || "USD").toUpperCase();

  if (!baseUrl || !apiKey) {
    return {
      success: false,
      key: providerKey,
      name,
      balance: "0.00",
      currency: "RUB",
      formatted: "غير مضبوط (مفتاح أو رابط مفقود)",
      statusText: "⚠️ غير مهيأ",
      raw: null,
      error: "missing_credentials",
    };
  }

  // Check if provider is 5SIM or 5sim.net
  const is5sim = baseUrl.toLowerCase().includes("5sim") || String(name).toLowerCase().includes("5sim") || providerKey === "server4";
  if (is5sim) {
    try {
      const profileUrl = baseUrl.includes("/v1/")
        ? (baseUrl.endsWith("/profile") ? baseUrl : `${baseUrl.replace(/\/+$/, "")}/user/profile`)
        : "https://5sim.net/v1/user/profile";

      const fiveSimRes = await axios.get(profileUrl, {
        headers: {
          Authorization: `Bearer ${apiKey.trim()}`,
          Accept: "application/json",
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
        },
        timeout: 12000,
      });

      if (fiveSimRes?.data && (fiveSimRes.data.balance !== undefined || fiveSimRes.data.email !== undefined)) {
        const balanceVal = String(fiveSimRes.data.balance ?? "0");
        const email = fiveSimRes.data.email ? ` (${fiveSimRes.data.email})` : "";
        return {
          success: true,
          key: providerKey,
          name: name || "5SIM",
          balance: balanceVal,
          currency: "RUB",
          formatted: `${balanceVal} ₽${email}`,
          statusText: "متصل بنجاح ✅",
          raw: fiveSimRes.data,
        };
      }
    } catch (fiveErr) {
      if (fiveErr?.response?.status === 401 || fiveErr?.response?.status === 403) {
        return {
          success: false,
          key: providerKey,
          name,
          balance: "0.00",
          currency: "RUB",
          formatted: "مفتاح API غير صالح (401 Unauthorized) ❌",
          statusText: "مفتاح خاطئ ❌",
          raw: null,
          error: "unauthorized",
        };
      }
      // If 5sim direct failed, proceed to try standard handler_api
    }
  }

  const tgstorexService = require("./tgstorexService");
  if (tgstorexService.isTgstorexProvider(provider)) {
    const info = await tgstorexService.checkBalance(provider);
    if (!info.ok) {
      return {
        success: false,
        key: providerKey,
        name,
        balance: "0.00",
        currency: providerCurrency,
        formatted: info.message || "تعذر الاتصال بمزود الخدمات",
        statusText: info.code === "UNAUTHORIZED" ? "مفتاح خاطئ ❌" : "تعذر الاتصال ❌",
        raw: null,
        error: info.message || info.code || "tgstorex_error",
      };
    }
    const bal = String(Number(info.balance || 0).toFixed(2));
    const curr = String(info.currency || "USD").toUpperCase();
    const sym = curr === "USD" ? "$" : (curr === "RUB" ? "₽" : curr);
    return {
      success: true,
      key: providerKey,
      name,
      balance: bal,
      currency: curr,
      formatted: `${bal} ${sym}`,
      statusText: "متصل بنجاح ✅",
      raw: info,
    };
  }

  const stormService = require("./stormService");
  if (stormService.isStormProvider(provider)) {
    const info = await stormService.getNumbersInfo(provider);
    if (!info.ok) {
      return {
        success: false,
        key: providerKey,
        name,
        balance: "0.00",
        currency: providerCurrency,
        formatted: info.formattedError || info.message || "تعذر الاتصال بستورم",
        statusText: info.status === 429 ? "انتظر قليلاً (429) ⏳" : "تعذر الاتصال ❌",
        raw: info.raw || null,
        error: info.formattedError || info.message || info.code || "storm_error",
      };
    }

    const d = info.data || {};
    const bal = d.balance_usd !== undefined ? String(d.balance_usd) : String(d.balance ?? "0");
    const curr = String(d.currency || "USD").toUpperCase();
    const isWa = keyStr.startsWith("wa_");
    const isTg = keyStr.startsWith("tg_");
    const enabledServices = d.services || {};
    if (isWa && enabledServices && enabledServices.whatsapp === undefined && Object.keys(enabledServices).length > 0) {
      return {
        success: false,
        key: providerKey,
        name,
        balance: bal,
        currency: curr,
        formatted: `متصل (${bal} ${curr}) لكن خدمة WhatsApp غير مفعّلة على مفتاحك`,
        statusText: "واتساب غير مفعّل ⚠️",
        raw: d,
        error: "whatsapp_not_enabled_on_key",
      };
    }
    if (isTg && enabledServices && enabledServices.telegram === undefined && Object.keys(enabledServices).length > 0) {
      return {
        success: false,
        key: providerKey,
        name,
        balance: bal,
        currency: curr,
        formatted: `متصل (${bal} ${curr}) لكن خدمة Telegram غير مفعّلة على مفتاحك`,
        statusText: "تيليجرام غير مفعّل ⚠️",
        raw: d,
        error: "telegram_not_enabled_on_key",
      };
    }

    const sym = curr === "USD" ? "$" : (curr === "RUB" ? "₽" : curr);
    return {
      success: true,
      key: providerKey,
      name,
      balance: bal,
      currency: curr,
      formatted: `${bal} ${sym}`,
      statusText: "متصل بنجاح ✅",
      raw: d,
    };
  }

  const crypto = require("crypto");
  const {
    buildSmsEndpointCandidates,
    extractHttpErrorDetail,
    redactSecret,
  } = require("./grizzlyService");

  const trimmedKey = apiKey.trim();
  const keyHash = crypto.createHash("sha256").update(trimmedKey).digest("hex").slice(0, 12);
  const dedupeKey = `${baseUrl.trim().toLowerCase()}::${keyHash}::${providerCurrency}`;

  if (!checkSmsProviderBalance._cache) checkSmsProviderBalance._cache = new Map();
  if (!checkSmsProviderBalance._inflight) checkSmsProviderBalance._inflight = new Map();

  const cached = checkSmsProviderBalance._cache.get(dedupeKey);
  if (cached && Date.now() - cached.at < 15000) {
    return { ...cached.result, key: providerKey, name };
  }

  let sharedPromise = checkSmsProviderBalance._inflight.get(dedupeKey);
  if (!sharedPromise) {
    sharedPromise = (async () => {
      const candidates = buildSmsEndpointCandidates(baseUrl);
      const parseBalancePayload = (rawData) => {
        const asText = typeof rawData === "string" ? rawData.trim() : "";
        if (asText.startsWith("ACCESS_BALANCE:")) {
          const balanceVal = asText.split(":")[1]?.trim() || "0";
          const sym = providerCurrency === "USD" ? "$" : "₽";
          return {
            success: true,
            key: providerKey,
            name,
            balance: balanceVal,
            currency: providerCurrency,
            formatted: `${balanceVal} ${sym}`,
            statusText: "متصل بنجاح ✅",
            raw: asText,
          };
        }
        if (asText === "BAD_KEY" || asText === "NO_KEY" || asText === "ERROR_KEY") {
          return {
            success: false,
            key: providerKey,
            name,
            balance: "0.00",
            currency: providerCurrency,
            formatted: `مفتاح API غير صالح (${asText}) ❌`,
            statusText: "مفتاح خاطئ ❌",
            raw: asText,
            error: asText.toLowerCase(),
            fatal: true,
          };
        }
        try {
          const json = typeof rawData === "object" && rawData !== null ? rawData : JSON.parse(asText);
          if (json && !json.error && (json.balance !== undefined || json.rub !== undefined || json.value !== undefined)) {
            const balanceVal = String(json.balance ?? json.rub ?? json.value ?? "0");
            const curr = String(json.currency || providerCurrency).toUpperCase();
            const sym = curr === "USD" ? "$" : (curr === "RUB" ? "₽" : curr);
            return {
              success: true,
              key: providerKey,
              name,
              balance: balanceVal,
              currency: curr,
              formatted: `${balanceVal} ${sym}`,
              statusText: "متصل بنجاح ✅",
              raw: json,
            };
          }
          if (json && json.error) {
            return { errorMsg: redactSecret(String(json.error), trimmedKey), raw: json };
          }
        } catch (_) {}
        return null;
      };

      let lastErrorDetail = "no_endpoint";
      let lastRaw = null;
      let sawUnknownAction = false;
      let sawRateLimit = false;

      // Primary attempt first (only 1 request!), fallback strictly on 404 or missing-key message
      const primaryUrl = candidates[0] || baseUrl.trim();
      const probeList = [{ url: primaryUrl, method: "GET", authParam: "api_key" }];

      for (let i = 0; i < probeList.length; i++) {
        const { url, method, authParam } = probeList[i];
        try {
          const response = method === "POST"
            ? await axios.post(url, new URLSearchParams({ [authParam]: trimmedKey, action: "getBalance" }).toString(), {
              headers: {
                "Content-Type": "application/x-www-form-urlencoded",
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) TopSIM/1.0",
              },
              timeout: 12000,
            })
            : await axios.get(url, {
              params: { [authParam]: trimmedKey, action: "getBalance" },
              headers: {
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) TopSIM/1.0",
              },
              timeout: 12000,
            });

          const parsed = parseBalancePayload(response?.data);
          if (parsed && parsed.key) {
            return parsed;
          }
          if (parsed?.errorMsg) {
            lastErrorDetail = parsed.errorMsg;
            lastRaw = parsed.raw;
            if (/unknown_action|invalid action|not supported/i.test(lastErrorDetail)) {
              sawUnknownAction = true;
              break;
            }
          }
        } catch (err) {
          const status = err?.response?.status;
          lastErrorDetail = extractHttpErrorDetail(err, trimmedKey);
          lastRaw = err?.response?.data || null;
          if (i === 0) {
            logBotError("checkSmsProviderBalance", new Error(lastErrorDetail), { providerKey, baseUrl: url });
          }

          if (status === 429) {
            sawRateLimit = true;
            break;
          }
          if (status >= 500) {
            break;
          }
          if (/unknown_action|action not supported|invalid action/i.test(lastErrorDetail)) {
            sawUnknownAction = true;
            break;
          }
          // Only try `key=` once if server explicitly hints at missing/invalid `key`
          if (authParam === "api_key" && /missing.?key|key.*required/i.test(lastErrorDetail)) {
            probeList.push({ url, method: "GET", authParam: "key" });
          } else if (status === 404 && candidates[1] && !probeList.some((p) => p.url === candidates[1])) {
            // Only probe /stubs/handler_api.php on explicit 404
            probeList.push({ url: candidates[1], method: "GET", authParam: "api_key" });
          }
        }
      }

      if (sawRateLimit) {
        return {
          success: false,
          key: providerKey,
          name,
          balance: "0.00",
          currency: providerCurrency,
          formatted: "ضغط طلبات مؤقت (HTTP 429) — انتظر دقيقة وأعد المحاولة",
          statusText: "انتظر قليلاً (429) ⏳",
          raw: lastRaw,
          error: lastErrorDetail,
        };
      }

      // Single fast check: is this URL actually an SMM v2 endpoint (like STORM)?
      if (sawUnknownAction || /HTTP 400/i.test(lastErrorDetail)) {
        try {
          const smmRes = await axios.post(
            baseUrl.trim(),
            new URLSearchParams({ key: trimmedKey, action: "balance" }).toString(),
            {
              headers: {
                "Content-Type": "application/x-www-form-urlencoded",
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) TopSIM/1.0",
              },
              timeout: 8000,
            }
          );
          const smmData = smmRes?.data;
          if (smmData && (smmData.balance !== undefined || smmData.funds !== undefined)) {
            const bal = String(smmData.balance !== undefined ? smmData.balance : smmData.funds);
            const curr = String(smmData.currency || "USD");
            return {
              success: false,
              key: providerKey,
              name,
              balance: "0.00",
              currency: curr,
              formatted: `هذا الرابط خاص بـ SMM فقط (رصيدك ${bal} ${curr}) ولا يدعم أوامر أرقام SMS-Activate`,
              statusText: "بروتوكول مختلف ⚠️",
              raw: smmData,
              error: `SMM_ONLY_OR_CUSTOM_API (رصيدك ${bal} ${curr}) — ${lastErrorDetail}`,
            };
          }
        } catch (_) {}
      }

      return {
        success: false,
        key: providerKey,
        name,
        balance: "0.00",
        currency: providerCurrency,
        formatted: `فشل الاتصال: ${lastErrorDetail}`,
        statusText: "تعذر الاتصال ❌",
        raw: lastRaw,
        error: lastErrorDetail,
      };
    })();

    checkSmsProviderBalance._inflight.set(dedupeKey, sharedPromise);
    sharedPromise.finally(() => {
      checkSmsProviderBalance._inflight.delete(dedupeKey);
    });
  }

  const finalResult = await sharedPromise;
  checkSmsProviderBalance._cache.set(dedupeKey, { at: Date.now(), result: finalResult });
  return { ...finalResult, key: providerKey, name };
}

/**
 * Check SMM Provider (v2 standard panel API — e.g. SMMTigers) Connection and Balance
 */
async function checkSmmProviderBalance(provider) {
  const { normalizeSmmApiUrl } = require("./smmCacheService");
  const name = provider?.name || "SMMTigers";
  const url = normalizeSmmApiUrl(provider?.url || "");
  const key = String(provider?.key || "").trim();

  if (!url || !key) {
    return {
      success: false,
      id: provider?.id,
      name,
      balance: "0.00",
      currency: "USD",
      formatted: "غير مضبوط (مفتاح أو رابط مفقود)",
      statusText: "⚠️ غير مهيأ",
      raw: null,
      error: "missing_credentials",
    };
  }

  const reqHeaders = {
    "Content-Type": "application/x-www-form-urlencoded",
    "User-Agent": "TopSIM-Bot/2.0 (+SMMTigers)",
    Accept: "application/json, text/plain, */*",
  };

  let lastErrorMsg = "network_or_parse_failure";

  // SMM panels standard v2: POST { key, action: 'balance' }
  try {
    const postBody = new URLSearchParams();
    postBody.append("key", key);
    postBody.append("action", "balance");

    const response = await axios.post(url, postBody.toString(), {
      headers: reqHeaders,
      timeout: 15000,
      ...smmNetworkOptions,
    });

    const data = response?.data;

    if (data && (data.balance !== undefined || data.funds !== undefined)) {
      const balanceVal = String(data.balance !== undefined ? data.balance : data.funds);
      const currency = String(data.currency || "USD");
      return {
        success: true,
        id: provider?.id,
        name,
        balance: balanceVal,
        currency,
        formatted: `${balanceVal} ${currency}`,
        statusText: "متصل بنجاح ✅",
        raw: data,
      };
    }

    if (data && data.error) {
      return {
        success: false,
        id: provider?.id,
        name,
        balance: "0.00",
        currency: "USD",
        formatted: `خطأ من الموقع: ${data.error}`,
        statusText: "خطأ بالمفتاح ❌",
        raw: data,
        error: String(data.error),
      };
    }
  } catch (postErr) {
    lastErrorMsg = postErr?.response?.data?.error || postErr?.message || "post_failed";
    // Try GET fallback
    try {
      const getResponse = await axios.get(url, {
        params: { key, action: "balance" },
        headers: { "User-Agent": reqHeaders["User-Agent"], Accept: reqHeaders.Accept },
        timeout: 15000,
        ...smmNetworkOptions,
      });
      const data = getResponse?.data;
      if (data && (data.balance !== undefined || data.funds !== undefined)) {
        const balanceVal = String(data.balance !== undefined ? data.balance : data.funds);
        const currency = String(data.currency || "USD");
        return {
          success: true,
          id: provider?.id,
          name,
          balance: balanceVal,
          currency,
          formatted: `${balanceVal} ${currency}`,
          statusText: "متصل بنجاح ✅",
          raw: data,
        };
      }
      if (data && data.error) {
        return {
          success: false,
          id: provider?.id,
          name,
          balance: "0.00",
          currency: "USD",
          formatted: `خطأ من الموقع: ${data.error}`,
          statusText: "خطأ بالمفتاح ❌",
          raw: data,
          error: String(data.error),
        };
      }
    } catch (getErr) {
      lastErrorMsg = getErr?.response?.data?.error || getErr?.message || lastErrorMsg;
      logBotError("checkSmmProviderBalance", getErr, { name, url });
    }
  }

  return {
    success: false,
    id: provider?.id,
    name,
    balance: "0.00",
    currency: "USD",
    formatted: `تعذر الاتصال بالموقع (${String(lastErrorMsg).slice(0, 60)})`,
    statusText: "فشل الاتصال ❌",
    raw: null,
    error: String(lastErrorMsg),
  };
}

/**
 * Check All Configured Providers (SMS & SMM) Concurrently
 */
async function checkAllProviders(appStore) {
  let smsKeys = ["server1", "server2"];
  if (appStore && typeof appStore.getSmsProviders === "function") {
    smsKeys = Object.keys(appStore.getSmsProviders());
    if (!smsKeys.includes("server1")) smsKeys.unshift("server1");
    if (!smsKeys.includes("server2")) smsKeys.splice(1, 0, "server2");
  }
  const smsChecks = smsKeys.map((key) => checkSmsProviderBalance(key, appStore));

  let smmProviders = [];
  if (appStore && typeof appStore.getSmmProviders === "function") {
    smmProviders = appStore.getSmmProviders();
  }

  // Also include default SMM if defined in environment and not already in store
  const { normalizeSmmApiUrl } = require("./smmCacheService");
  const envSmmUrl = normalizeSmmApiUrl(process.env.SMM_API_URL || "");
  const envSmmKey = String(process.env.SMM_API_KEY || "").trim();
  const envSmmName = String(process.env.SMM_PROVIDER_NAME || "SMMTigers").trim();
  if (envSmmUrl && envSmmKey && !smmProviders.some((p) => normalizeSmmApiUrl(p.url) === envSmmUrl)) {
    smmProviders = [
      ...smmProviders,
      { id: "smm_env_default", name: envSmmName, url: envSmmUrl, key: envSmmKey, enabled: true },
    ];
  }

  const smmChecks = smmProviders.map((p) => checkSmmProviderBalance(p));

  const [smsResults, smmResults] = await Promise.all([
    Promise.all(smsChecks),
    Promise.all(smmChecks),
  ]);

  return {
    sms: smsResults,
    smm: smmResults,
    timestamp: new Date().toISOString(),
  };
}

/**
 * Format Full Provider Check & Balance Report for Admin
 */
async function buildProviderCheckReport(lang = "ar", appStore) {
  const results = await checkAllProviders(appStore);

  const lines = [
    "📡 <b>تقرير فحص مزودي الخدمات والأرصدة</b> 📡",
    "────────────────────",
    "",
    "📱 <b>مزودو الأرقام الافتراضية (SMS):</b>",
  ];

  results.sms.forEach((item, idx) => {
    const isLast = idx === results.sms.length - 1;
    const branch = isLast ? "└" : "├";
    lines.push(`${branch} ${item.success ? "🟢" : "🔴"} <b>${item.name}:</b>`);
    lines.push(`   • الحالة: ${item.statusText}`);
    lines.push(`   • الرصيد بالموقع: <b>${item.formatted}</b>`);
  });

  lines.push("");
  lines.push("🚀 <b>مواقع وسيرفرات الرشق (SMM):</b>");

  if (!results.smm.length) {
    lines.push("   ⚠️ لا توجد مواقع رشق مضافة حالياً.");
    lines.push("   (يمكنك إضافة موقع جديد عبر زر: إضافة مزود رشق)");
  } else {
    results.smm.forEach((item, idx) => {
      const isLast = idx === results.smm.length - 1;
      const branch = isLast ? "└" : "├";
      lines.push(`${branch} ${item.success ? "🟢" : "🔴"} <b>${item.name}:</b>`);
      lines.push(`   • الحالة: ${item.statusText}`);
      lines.push(`   • الرصيد بالموقع: <b>${item.formatted}</b>`);
    });
  }

  lines.push("");
  lines.push("────────────────────");
  lines.push("💡 <i>تم فحص الاتصال وقراءة الأرصدة الحقيقية مباشرة من API كل موقع.</i>");

  const keyboard = {
    inline_keyboard: [
      [
        { text: "🔄 إعادة الفحص وتحديث الأرصدة", callback_data: "admin:check_providers" },
      ],
      [
        { text: "📱 مزودو الأرقام (SMS)", callback_data: "admin:providers" },
        { text: "🚀 مزودو الرشق (SMM)", callback_data: "admin:smm_providers" },
      ],
      [
        { text: "🔙 رجوع للوحة التحكم", callback_data: "admin:panel" },
      ],
    ],
  };

  return { text: lines.join("\n"), keyboard };
}

/**
 * Build Single SMS Provider Details & Control Menu
 */
function buildSingleSmsProviderMenu(lang = "ar", provider) {
  const isDefault = provider.key === "server1" || provider.key === "server2";
  const maskedKey = provider.apiKey ? "••••" + provider.apiKey.slice(-6) : "غير مدخل ⚠️";

  const lines = [
    `⚙️ <b>إعدادات مزود الأرقام: ${provider.name || provider.key}</b>`,
    "────────────────────",
    `• <b>المعرف:</b> <code>${provider.key}</code>`,
    `• <b>الحالة:</b> ${provider.enabled !== false ? "✅ مفعّل" : "❌ معطّل"}`,
    `• <b>الرابط (Base URL):</b>\n<code>${provider.baseUrl || "غير مضبوط"}</code>`,
    `• <b>مفتاح API:</b> <code>${maskedKey}</code>`,
    "────────────────────",
    "اضغط على الإجراء المطلوب:",
  ];

  const keyboard = {
    inline_keyboard: [
      [
        { text: "🔍 فحص رصيد هذا السيرفر الآن", callback_data: `admin:test_sms:${provider.key}` },
      ],
      [
        { text: `${provider.enabled !== false ? "🔴 تعطيل السيرفر" : "🟢 تفعيل السيرفر"}`, callback_data: `admin:toggle_sms:${provider.key}` },
      ],
      [
        { text: "🔑 تعديل مفتاح API", callback_data: `admin:edit_sms_key:${provider.key}` },
        { text: "🌐 تعديل رابط API", callback_data: `admin:edit_sms_url:${provider.key}` },
      ],
      [
        { text: "✏️ تعديل اسم السيرفر", callback_data: `admin:edit_sms_name:${provider.key}` },
        ...(isDefault ? [] : [{ text: "🗑️ حذف المزود", callback_data: `admin:delete_sms:${provider.key}` }]),
      ],
      [
        { text: "🔙 رجوع لقائمة مزودي الأرقام", callback_data: "admin:providers" },
      ],
    ],
  };

  return { text: lines.join("\n"), keyboard };
}

/**
 * Build SMS Providers Management Menu
 */
function buildSmsProvidersMenu(lang = "ar", appStore) {
  let providersObj = {};
  if (appStore && typeof appStore.getSmsProviders === "function") {
    providersObj = appStore.getSmsProviders();
  }

  // Ensure server1 and server2 exist
  if (!providersObj.server1) {
    providersObj.server1 = getSmsProvider("server1");
  }
  if (!providersObj.server2) {
    providersObj.server2 = getSmsProvider("server2");
  }

  const providers = Object.values(providersObj);

  const lines = [
    "⚙️ <b>إدارة مزودي وسيرفرات الأرقام الافتراضية (SMS)</b>",
    "────────────────────",
    "يمكنك إضافة وإدارة مفاتيح مواقع الأرقام (HeroSMS، Grizzly، وغيرها).",
    "",
    `📊 <b>عدد السيرفرات المتاحة:</b> ${providers.length}`,
    "",
  ];

  providers.forEach((p, idx) => {
    const isConfigured = Boolean(p.apiKey && p.apiKey.trim());
    const statusIcon = p.enabled !== false ? (isConfigured ? "🟢" : "🟡") : "🔴";
    const masked = isConfigured ? "••••" + p.apiKey.slice(-6) : "مفتاح مفقود ⚠️";
    lines.push(`${idx + 1}️⃣ ${statusIcon} <b>${p.name || p.key}:</b>`);
    lines.push(`   • الحالة: ${p.enabled !== false ? "✅ مفعّل" : "❌ معطّل"}`);
    lines.push(`   • المفتاح: <code>${masked}</code>`);
    lines.push(`   • الرابط: <code>${p.baseUrl ? p.baseUrl.slice(0, 32) + "..." : "غير مضبوط"}</code>`);
    lines.push("");
  });

  lines.push("────────────────────");
  lines.push("💡 <i>اضغط لتعديل أي سيرفر، فحص رصيده، أو إضافة مزود جديد:</i>");

  const rows = [];

  // Control buttons for all servers (HeroSMS, Grizzly, 5SIM, etc.)
  providers.forEach((p) => {
    rows.push([
      { text: `⚙️ إعدادات: ${p.name || p.key}`, callback_data: `admin:sms_manage:${p.key}` },
      { text: "🔍 فحص الرصيد", callback_data: `admin:test_sms:${p.key}` },
    ]);
  });

  // Action buttons
  rows.push([
    { text: "➕ إضافة مزود أرقام جديد (سيرفر إضافي)", callback_data: "admin:sms_add" },
  ]);
  rows.push([
    { text: "📡 فحص جميع المزودين والأرصدة", callback_data: "admin:check_providers" },
    { text: "🚀 مزودو الرشق (SMM)", callback_data: "admin:smm_providers" },
  ]);
  rows.push([
    { text: "🔙 رجوع للوحة التحكم", callback_data: "admin:panel" },
  ]);

  return { text: lines.join("\n"), keyboard: { inline_keyboard: rows } };
}

/**
 * Build SMM Providers Management Menu
 */
function buildSmmProvidersMenu(lang = "ar", appStore) {
  const { normalizeSmmApiUrl, getEffectiveSmmCatalog } = require("./smmCacheService");
  let providers = [];
  if (appStore && typeof appStore.getSmmProviders === "function") {
    providers = appStore.getSmmProviders();
  }

  // Include default env provider if exists
  const envUrl = normalizeSmmApiUrl(process.env.SMM_API_URL || "");
  const envKey = String(process.env.SMM_API_KEY || "").trim();
  const envName = String(process.env.SMM_PROVIDER_NAME || "SMMTigers").trim();
  if (envUrl && envKey && !providers.some((p) => normalizeSmmApiUrl(p.url) === envUrl)) {
    providers = [
      { id: "smm_env_default", name: `${envName} (Render)`, url: envUrl, key: envKey, enabled: true },
      ...providers,
    ];
  }

  const catalog = getEffectiveSmmCatalog(appStore, { includeDisabled: false });
  const manualCount = appStore && typeof appStore.getManualSmmServices === "function"
    ? appStore.getManualSmmServices({ includeDisabled: true }).length
    : 0;

  const lines = [
    "🚀 <b>إدارة مواقع وسيرفرات الرشق (SMM / SMMTigers)</b>",
    "────────────────────",
    "يمكنك ربط موقع الرشق العالمي <b>SMMTigers</b> أو أي لوحة SMM v2 عبر متغيرات Render أو مباشرة من هنا، كما يمكنك إضافة خدمات رشق يدوياً.",
    "",
    `🌐 <b>المزودون المضافون:</b> <code>${providers.length}</code>`,
    `📦 <b>الخدمات المنسقة بالتبويب:</b> <code>${catalog.length}</code> خدمة`,
    `✍️ <b>الخدمات اليدوية:</b> <code>${manualCount}</code> خدمة`,
  ];

  if (providers.length > 0) {
    lines.push("");
    lines.push("<b>قائمة المزودين:</b>");
    providers.forEach((p, idx) => {
      lines.push(`${idx + 1}. <b>${p.name}</b> [${p.enabled !== false ? "✅ مفعّل" : "❌ معطّل"}]`);
    });
  } else {
    lines.push("", "⚠️ <i>لم يتم إضافة أي موقع رشق بعد. أضف الرابط والمفتاح في Render أو اضغط «إضافة موقع رشق جديد».</i>");
  }

  lines.push("────────────────────");

  const rows = [];

  // Provider selection buttons
  providers.forEach((p) => {
    rows.push([
      {
        text: `⚙️ ${p.name}`,
        callback_data: `admin:smm_manage:${p.id}`,
      },
      {
        text: "🔍 فحص الرصيد",
        callback_data: `admin:smm_balance:${p.id}`,
      },
    ]);
  });

  // Action buttons
  rows.push([
    { text: "➕ إضافة موقع رشق جديد", callback_data: "admin:smm_add" },
    { text: "🔄 مزامنة وسحب الخدمات الآن", callback_data: "admin:smm_sync_now", style: "success" },
  ]);

  rows.push([
    { text: "✍️ الخدمات اليدوية", callback_data: "admin:smm_manual_list" },
    { text: "📘 رابط ومفتاح Render", callback_data: "admin:smm_render_guide" },
  ]);

  rows.push([
    { text: "💰 فحص أرصدة الرشق", callback_data: "admin:svc_check:smm" },
    { text: "🔙 رجوع لإدارة الرشق", callback_data: "admin:hub:smm" },
  ]);

  return { text: lines.join("\n"), keyboard: { inline_keyboard: rows } };
}

/**
 * Build Single SMM Provider Details & Control Menu
 */
function buildSingleSmmProviderMenu(lang = "ar", provider) {
  const lines = [
    `⚙️ <b>إعدادات المزود: ${provider.name}</b>`,
    "────────────────────",
    `• <b>الحالة:</b> ${provider.enabled !== false ? "✅ مفعّل" : "❌ معطّل"}`,
    `• <b>الرابط:</b> <code>${provider.url || "غير محدد"}</code>`,
    `• <b>المفتاح:</b> <code>${provider.key ? "••••" + provider.key.slice(-6) : "غير محدد"}</code>`,
    "────────────────────",
  ];

  const keyboard = {
    inline_keyboard: [
      [
        { text: "🔍 فحص رصيد هذا الموقع الآن", callback_data: `admin:smm_balance:${provider.id}` },
      ],
      [
        { text: `${provider.enabled !== false ? "🔴 تعطيل المزود" : "🟢 تفعيل المزود"}`, callback_data: `admin:smm_toggle:${provider.id}` },
      ],
      [
        { text: "✏️ تعديل الاسم", callback_data: `admin:smm_edit_name:${provider.id}` },
        { text: "🌐 تعديل الرابط", callback_data: `admin:smm_edit_url:${provider.id}` },
      ],
      [
        { text: "🔑 تعديل المفتاح", callback_data: `admin:smm_edit_key:${provider.id}` },
        { text: "🗑️ حذف المزود", callback_data: `admin:smm_delete_confirm:${provider.id}` },
      ],
      [
        { text: "🔙 رجوع لقائمة مزودي الرشق", callback_data: "admin:smm_providers" },
      ],
    ],
  };

  return { text: lines.join("\n"), keyboard };
}

/**
 * Build Ready Telegram Numbers Providers Management Menu
 */
function buildTgReadyProvidersMenu(lang = "ar", appStore) {
  let providers = {};
  if (appStore && typeof appStore.getTgReadyProviders === "function") {
    providers = appStore.getTgReadyProviders();
  } else {
    const { DEFAULT_TG_READY_PROVIDERS } = require("../constants/tgReadyProviders");
    providers = DEFAULT_TG_READY_PROVIDERS;
  }

  const list = Object.values(providers);
  const lines = [
    "⚡ <b>إدارة مزودين مواقع أرقام تيليجرام جاهزة</b>",
    "────────────────────",
    "هذه المواقع مخصصة حنياً لزر <b>أرقام تيليجرام جاهزة</b> فقط، لتكون منفصلة كلياً عن مزودي الأرقام الوهمية العادية!",
    "",
    `📊 <b>عدد المواقع المتاحة:</b> ${list.length}`,
  ];

  if (list.length > 0) {
    lines.push("");
    lines.push("<b>المواقع المضافة:</b>");
    list.forEach((p, idx) => {
      lines.push(`${idx + 1}. <b>${p.name}</b> [${p.enabled !== false ? "✅ مفعّل" : "❌ معطّل"}]`);
    });
  }

  lines.push("────────────────────");

  const rows = [];

  list.forEach((p) => {
    rows.push([
      {
        text: `⚙️ ${p.name}`,
        callback_data: `admin:tg_ready_manage:${p.key}`,
      },
      {
        text: "🔍 فحص الرصيد",
        callback_data: `admin:tg_ready_test:${p.key}`,
      },
    ]);
  });

  rows.push([
    { text: "➕ إضافة موقع تيليجرام جديد", callback_data: "admin:tg_ready_add" },
    { text: "💰 فحص الكل", callback_data: "admin:svc_check:tg" },
  ]);
  rows.push([
    { text: "🔙 رجوع لإدارة جاهز Telegram", callback_data: "admin:hub:tg" },
  ]);

  return { text: lines.join("\n"), keyboard: { inline_keyboard: rows } };
}

/**
 * Build Single TG Ready Provider Control Menu
 */
function buildSingleTgReadyProviderMenu(lang = "ar", provider) {
  const lines = [
    `⚙️ <b>إعدادات موقع أرقام تيليجرام جاهزة: ${provider.name}</b>`,
    "────────────────────",
    `• <b>الحالة:</b> ${provider.enabled !== false ? "✅ مفعّل" : "❌ معطّل"}`,
    `• <b>الرابط (Base URL):</b> <code>${provider.baseUrl || "غير محدد"}</code>`,
    `• <b>المفتاح (API Key):</b> <code>${provider.apiKey ? "••••" + provider.apiKey.slice(-4) : "غير محدد"}</code>`,
    "────────────────────",
  ];

  const keyboard = {
    inline_keyboard: [
      [
        { text: "🔍 فحص الاتصال والرصيد الآن", callback_data: `admin:tg_ready_test:${provider.key}` },
      ],
      [
        { text: `${provider.enabled !== false ? "🔴 تعطيل الموقع" : "🟢 تفعيل الموقع"}`, callback_data: `admin:tg_ready_toggle:${provider.key}` },
      ],
      [
        { text: "🔑 تعديل المفتاح", callback_data: `admin:edit_tg_ready_key:${provider.key}` },
        { text: "🌐 تعديل الرابط", callback_data: `admin:edit_tg_ready_url:${provider.key}` },
      ],
      [
        { text: "✏️ تعديل الاسم", callback_data: `admin:edit_tg_ready_name:${provider.key}` },
        { text: "🗑️ حذف الموقع", callback_data: `admin:delete_tg_ready:${provider.key}` },
      ],
      [
        { text: "🔙 رجوع لمواقع تيليجرام", callback_data: "admin:tg_ready_providers" },
      ],
    ],
  };

  return { text: lines.join("\n"), keyboard };
}

module.exports = {
  checkSmsProviderBalance,
  checkSmmProviderBalance,
  checkAllProviders,
  buildProviderCheckReport,
  buildSmsProvidersMenu,
  buildSingleSmsProviderMenu,
  buildSmmProvidersMenu,
  buildSingleSmmProviderMenu,
  buildTgReadyProvidersMenu,
  buildSingleTgReadyProviderMenu,
};
