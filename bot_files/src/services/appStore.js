const crypto = require("crypto");
const {
  ADMIN_ID,
  USERS_DB_PATH,
  CONFIG_DB_PATH,
  TRANSACTIONS_DB_PATH,
  STORE_DB_PATH,
} = require("../config");
const { loadData, saveData, flushAllPendingWrites } = require("./jsonStorage");
const {
  normalizeCustomEmojisConfig,
  setRuntimeCustomEmojisConfig,
  buildDefaultCustomEmojisConfig,
} = require("./customEmojiService");
const {
  hashApiKey,
  safeHexEqual,
  generateNewApiKey,
  buildKeyRecord,
  revealUserApiKey,
  getTodayDateKey,
} = require("./apiKeyService");

function safeGetAccounting() {
  try {
    return require("./accountingService").getAccountingService();
  } catch (_) {
    return null;
  }
}

function normalizeSmmApiUrl(rawUrl) {
  const raw = String(rawUrl || "").trim();
  if (!raw) return "";
  const withProto = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const u = new URL(withProto);
    const cleanPath = u.pathname.replace(/\/+$/, "");
    if (!cleanPath || cleanPath === "/") {
      u.pathname = "/api/v2";
    } else {
      u.pathname = cleanPath;
    }
    return u.toString().replace(/\/+$/, "");
  } catch (_) {
    return withProto.replace(/\/+$/, "");
  }
}

function detectSmmProviderName(rawUrl, explicitName = "") {
  const cleanName = String(explicitName || "").trim();
  if (cleanName) return cleanName;
  const low = String(rawUrl || "").toLowerCase();
  if (low.includes("smmtigers")) return "SMMTigers";
  try {
    const host = new URL(/^https?:\/\//i.test(low) ? low : `https://${low}`).hostname.replace(/^www\./, "");
    if (host) return host;
  } catch (_) {}
  return "SMM Provider";
}

class AppStore {
  constructor() {
    this.users = [];
    this.config = this.getDefaultConfig();
    this.transactions = [];
    this.loadAll();
  }

  getDefaultConfig() {
    return {
      services: {
        telegram_ready: { price: 1, enabled: true },
        whatsapp_ready: { price: 1, enabled: true },
        social_boost: { price: 2, enabled: true },
        balance_topup: { price: 0, enabled: true },
        virtual_numbers: { price: 1, enabled: false },
        game_topup: { price: 3, enabled: false },
        social_accounts: { price: 2.5, enabled: false },
        pro_accounts: { price: 4, enabled: false },
        cloud_services: { price: 5, enabled: false },
        virtual_visa: { price: 6, enabled: false },
        temporary_emails: { price: 0.5, enabled: false },
        other_services: { price: 1.5, enabled: false },
      },
      botStats: {
        totalRequests: 0,
        totalProfits: 0,
        todayProfits: 0,
        todayDate: new Date().toISOString().slice(0, 10),
      },
      giftCodes: {},
      temporaryEmailInventory: {},
      receivedGatewayPayments: [],
      maintenanceMode: false,
      maintenanceMessage: "Bot stopped update",
      customEmojis: buildDefaultCustomEmojisConfig(),
      jeebSettings: {
        enabled: true,
        accountId: String(process.env.JEEB_ACCOUNT_ID || "").trim(),
        altAccountId: String(process.env.JEEB_ALT_ACCOUNT_ID || "3093092").trim(),
        accountName: String(process.env.JEEB_ACCOUNT_NAME || "ياسين علي اليمني").trim(),
        yerPerUsd: Math.max(1, Number(process.env.JEEB_YER_PER_USD || process.env.YER_PER_USD || 550)),
        minYer: Math.max(1, Number(process.env.JEEB_MIN_YER || 50)),
      },
      kuraimiSettings: {
        enabled: true,
        accountId: String(process.env.KURAIMI_POS_NUMBER || "2220170").trim(),
        accountName: String(process.env.KURAIMI_POS_NAME || "متجر لونكس").trim(),
        yerPerUsd: Math.max(1, Number(process.env.KURAIMI_YER_PER_USD || process.env.JEEB_YER_PER_USD || process.env.YER_PER_USD || 550)),
        minYer: Math.max(1, Number(process.env.KURAIMI_MIN_YER || process.env.JEEB_MIN_YER || 50)),
      },
      kuraimiBankSettings: {
        enabled: true,
        accountId: String(process.env.KURAIMI_BANK_ACCOUNT || process.env.KURAIMI_ACCOUNT_ID || "3068499525").trim(),
        accountName: String(process.env.KURAIMI_BANK_NAME || process.env.KURAIMI_ACCOUNT_NAME || "ياسين محمد احمد اليمني").trim(),
        region: String(process.env.KURAIMI_BANK_REGION || "north").trim().toLowerCase() === "south" ? "south" : "north",
        yerPerUsd: Math.max(1, Number(process.env.KURAIMI_BANK_YER_PER_USD || process.env.YER_NORTH_PER_USD || 540)),
        southYerPerUsd: Math.max(1, Number(process.env.YER_SOUTH_PER_USD || process.env.KURAIMI_BANK_SOUTH_YER_PER_USD || 1650)),
        minYer: Math.max(1, Number(process.env.KURAIMI_BANK_MIN_YER || 50)),
      },
      binanceSettings: {
        enabled: true,
        accountId: String(process.env.BINANCE_PAY_ID || process.env.BINANCE_ACCOUNT_ID || "979688758").trim(),
        accountName: String(process.env.BINANCE_ACCOUNT_NAME || "Yassin AL yemeni").trim(),
        minUsd: Math.max(0.5, Number(process.env.BINANCE_MIN_USD || 1)),
      },
      starsSettings: {
        enabled: true,
        starsPerUsd: Math.max(10, Math.round(Number(process.env.STARS_PER_USD || 50))),
      },
      cryptoSettings: {
        enabled: true,
      },
      smsProviders: {},
      smmProviders: [
        ...(process.env.SMM_API_KEY
          ? [
              {
                id: "default_smm",
                name: detectSmmProviderName(process.env.SMM_API_URL || "https://smmtigers.com/api/v2", process.env.SMM_PROVIDER_NAME),
                url: normalizeSmmApiUrl(process.env.SMM_API_URL || "https://smmtigers.com/api/v2"),
                key: String(process.env.SMM_API_KEY).trim(),
                enabled: true,
              },
            ]
          : []),
      ],
      manualSmmServices: [],
      smmHiddenServiceIds: [],
      tgReadyProviders: this.buildEnvReadyProviders("tg"),
      waReadyProviders: this.buildEnvReadyProviders("wa"),
      serviceSettings: {
        whatsapp_ready: {
          enabled: true,
          profitMarginPercent: Number(process.env.WA_PROFIT_MARGIN || 30),
          exchangeRateRubPerUsd: Number(process.env.RUB_PER_USD || 85),
          maintenanceMessage: "",
        },
        telegram_ready: {
          enabled: true,
          profitMarginPercent: Number(process.env.TG_PROFIT_MARGIN || 30),
          exchangeRateRubPerUsd: Number(process.env.RUB_PER_USD || 85),
          maintenanceMessage: "",
        },
        social_boost: {
          enabled: true,
          profitMarginPercent: Number(process.env.SMM_PROFIT_MARGIN || 30),
          exchangeRateRubPerUsd: Number(process.env.SMM_RUB_PER_USD || process.env.RUB_PER_USD || 85),
          maintenanceMessage: "",
        },
      },
    };
  }

  buildEnvReadyProviders(kind = "wa") {
    const out = {};
    const prefix = kind === "wa" ? "WA_READY" : "TG_READY";
    const keyPrefix = kind === "wa" ? "wa" : "tg";

    if (kind === "tg") {
      // Server 1: tgstorex.com
      const tgstorexKey = String(process.env.TGSTOREX_API_KEY || "").trim();
      const tgstorexUrl = String(process.env.TGSTOREX_API_V1_URL || "https://tgstorex.com/api/v1").trim();
      const tgstorexApiUrl = String(process.env.TGSTOREX_API_URL || "https://tgstorex.com/api").trim();
      const tgstorexCurr = String(process.env.TGSTOREX_CURRENCY || "USD").trim().toUpperCase();
      if (tgstorexKey) {
        out.tg_tgstorex = {
          key: "tg_tgstorex",
          type: "tgstorex",
          name: String(process.env.TGSTOREX_NAME || "Server 1").trim(),
          baseUrl: tgstorexUrl,
          apiUrl: tgstorexApiUrl,
          apiKey: tgstorexKey,
          currency: tgstorexCurr,
          enabled: true,
        };
      }

      // Server 2: @TGLionAPI_bot (https://tg-lion.net)
      const tglionKey = String(process.env.TGLION_API_KEY || "").trim();
      const tglionUserId = String(process.env.TGLION_USER_ID || process.env.TGLION_YOUR_ID || "").trim();
      const tglionUrl = String(process.env.TGLION_API_URL || "https://tg-lion.net")
        .trim()
        .replace(/^https?:\/\/www\.tg-lion\.net/i, "https://tg-lion.net")
        .replace(/\/+$/, "");
      const tglionCurr = String(process.env.TGLION_CURRENCY || "USD").trim().toUpperCase();
      if (tglionKey || tglionUserId) {
        out.tg_tglion = {
          key: "tg_tglion",
          type: "tglion",
          name: String(process.env.TGLION_NAME || "Server 2").trim(),
          baseUrl: tglionUrl,
          apiKey: tglionKey,
          userId: tglionUserId,
          currency: tglionCurr,
          enabled: Boolean(tglionKey && tglionUserId),
        };
      }
    }

    if (kind === "wa") {
      // Server 1: @WSnumSaleBot (https://wsnumx.com/api)
      const wsKey = String(process.env.WSNUMX_API_KEY || "").trim();
      const wsUrl = String(process.env.WSNUMX_API_URL || "https://wsnumx.com/api").trim().replace(/\/+$/, "");
      const wsCurr = String(process.env.WSNUMX_CURRENCY || "USD").trim().toUpperCase();
      if (wsKey) {
        out.wa_wsnumx = {
          key: "wa_wsnumx",
          type: "wsnumx",
          name: String(process.env.WSNUMX_NAME || "Server 1").trim(),
          baseUrl: wsUrl,
          apiKey: wsKey,
          currency: wsCurr,
          enabled: true,
        };
      }
    }

    // Optional explicit per-service Render providers (1, 2, 3) — only added if URL or KEY is explicitly supplied
    for (const idx of [1, 2, 3]) {
      const name = String(process.env[`${prefix}_PROVIDER_${idx}_NAME`] || "").trim();
      const url = String(
        process.env[`${prefix}_PROVIDER_${idx}_URL`] || (idx === 1 ? (process.env[`${prefix}_API_URL`] || "") : "")
      ).trim();
      const key = String(
        process.env[`${prefix}_PROVIDER_${idx}_KEY`] || (idx === 1 ? (process.env[`${prefix}_API_KEY`] || "") : "")
      ).trim();
      const currency = String(
        process.env[`${prefix}_PROVIDER_${idx}_CURRENCY`] || (idx === 1 ? (process.env[`${prefix}_API_CURRENCY`] || "") : "") || "USD"
      ).trim().toUpperCase();
      if (url || key) {
        const pk = `${keyPrefix}_server${idx}`;
        out[pk] = {
          key: pk,
          name: name || (kind === "wa" ? `واتساب ${idx}` : `تيليجرام ${idx}`),
          baseUrl: url,
          apiKey: key,
          currency,
          enabled: Boolean(url && key),
        };
      }
    }

    return out;
  }

  isLegacyDefaultProvider(entry) {
    if (!entry || typeof entry !== "object") return false;
    const idKey = `${entry.key || ""} ${entry.id || ""}`.toLowerCase();
    const raw = `${entry.name || ""} ${entry.baseUrl || ""} ${entry.url || ""}`.toLowerCase();
    return (
      idKey.includes("storm") ||
      raw.includes("grizzlysms") ||
      raw.includes("grizzly") ||
      raw.includes("hero-sms") ||
      raw.includes("herosms") ||
      raw.includes("sms-activate") ||
      raw.includes("5sim") ||
      raw.includes("spider") ||
      raw.includes("tgline") ||
      raw.includes("storm") ||
      raw.includes("plluspro.com") ||
      raw.includes("vwlbot") ||
      raw.includes("ستورم")
    );
  }

  mergeProviderMaps(envProviders, savedProviders) {
    const out = {};
    // Keep only non-legacy user-added providers from saved config
    if (savedProviders && typeof savedProviders === "object") {
      for (const [k, v] of Object.entries(savedProviders)) {
        if (!v || typeof v !== "object") continue;
        if (this.isLegacyDefaultProvider({ ...v, key: v.key || k })) {
          continue;
        }
        out[k] = { ...v, key: v.key || k };
      }
    }
    // Always overlay explicit Render ENV providers so they survive Render restarts
    for (const [k, envProv] of Object.entries(envProviders || {})) {
      const saved = out[k] || {};
      out[k] = {
        ...saved,
        ...envProv,
        key: k,
        name: envProv.name || saved.name || k,
        baseUrl: envProv.baseUrl || saved.baseUrl || "",
        apiKey: envProv.apiKey || saved.apiKey || "",
        ...(envProv.userId || saved.userId ? { userId: envProv.userId || saved.userId } : {}),
        currency: envProv.currency || saved.currency || "USD",
        enabled: saved.enabled !== undefined ? saved.enabled : envProv.enabled,
      };
    }
    return out;
  }

  loadAll() {
    const legacyStore = loadData(STORE_DB_PATH, null);
    this.users = loadData(USERS_DB_PATH, legacyStore?.users || []).map((user) => this.normalizeUser(user));
    this.rebuildUsersIndex();
    const defaults = this.getDefaultConfig();
    const loaded = loadData(
      CONFIG_DB_PATH,
      legacyStore ? { services: legacyStore.services, botStats: legacyStore.botStats } : defaults
    ) || {};

    const cleanSavedSms = {};
    if (loaded.smsProviders && typeof loaded.smsProviders === "object") {
      for (const [k, v] of Object.entries(loaded.smsProviders)) {
        if (v && !this.isLegacyDefaultProvider(v)) {
          cleanSavedSms[k] = v;
        }
      }
    }

    const mergedTgProviders = this.mergeProviderMaps(defaults.tgReadyProviders, loaded.tgReadyProviders);
    const mergedWaProviders = this.mergeProviderMaps(defaults.waReadyProviders, loaded.waReadyProviders);

    const savedSmm = Array.isArray(loaded.smmProviders)
      ? loaded.smmProviders
          .filter((p) => p && !this.isLegacyDefaultProvider(p))
          .map((p) => ({
            ...p,
            url: normalizeSmmApiUrl(p.url || ""),
            name: detectSmmProviderName(p.url, p.name),
          }))
      : [];
    const mergedSmm = [...savedSmm];
    for (const envSmm of defaults.smmProviders) {
      const idx = mergedSmm.findIndex(
        (p) => p.id === envSmm.id || (envSmm.url && normalizeSmmApiUrl(p.url) === envSmm.url)
      );
      if (idx >= 0) {
        mergedSmm[idx] = { ...mergedSmm[idx], ...envSmm };
      } else {
        mergedSmm.unshift(envSmm);
      }
    }

    const loadedSmmSettings = loaded.serviceSettings?.social_boost || {};
    const savedSmmRate = Number(loadedSmmSettings.exchangeRateRubPerUsd);
    const defaultSmmRate = Number(defaults.serviceSettings.social_boost.exchangeRateRubPerUsd || 85);
    const normalizedSmmRate =
      Number.isFinite(savedSmmRate) && savedSmmRate > 0 && !(savedSmmRate === 30 && !loadedSmmSettings.customExchangeRate)
        ? savedSmmRate
        : defaultSmmRate;

    this.config = {
      ...defaults,
      ...loaded,
      services: {
        ...defaults.services,
        ...(loaded.services || {}),
      },
      botStats: {
        ...defaults.botStats,
        ...(loaded.botStats || {}),
      },
      temporaryEmailInventory: {
        ...(loaded.temporaryEmailInventory || {}),
      },
      receivedGatewayPayments: Array.isArray(loaded.receivedGatewayPayments)
        ? loaded.receivedGatewayPayments.slice(-1000)
        : [],
      maintenanceMode: Boolean(loaded.maintenanceMode),
      maintenanceMessage:
        String(loaded.maintenanceMessage || defaults.maintenanceMessage || "Bot stopped update").trim() ||
        "Bot stopped update",
      customEmojis: normalizeCustomEmojisConfig(loaded.customEmojis),
      webhookAttempts: Array.isArray(loaded.webhookAttempts)
        ? loaded.webhookAttempts.slice(-25)
        : [],
      paymentDefaultsV2Applied: true,
      jeebSettings: !loaded.paymentDefaultsV2Applied
        ? {
            ...defaults.jeebSettings,
            enabled: loaded.jeebSettings?.enabled !== undefined ? Boolean(loaded.jeebSettings.enabled) : true,
            accountId:
              loaded.jeebSettings?.accountId && loaded.jeebSettings.accountId !== "3093092"
                ? String(loaded.jeebSettings.accountId).trim()
                : defaults.jeebSettings.accountId,
            altAccountId: String(loaded.jeebSettings?.altAccountId || defaults.jeebSettings.altAccountId || "3093092").trim(),
            accountName: defaults.jeebSettings.accountName,
            yerPerUsd: defaults.jeebSettings.yerPerUsd,
            minYer: defaults.jeebSettings.minYer,
            ...(loaded.jeebSettings?.webhookToken ? { webhookToken: String(loaded.jeebSettings.webhookToken).trim() } : {}),
          }
        : {
            ...defaults.jeebSettings,
            ...(loaded.jeebSettings || {}),
            enabled: loaded.jeebSettings?.enabled !== undefined ? Boolean(loaded.jeebSettings.enabled) : true,
            accountId: String(loaded.jeebSettings?.accountId ?? defaults.jeebSettings.accountId ?? "").trim(),
            altAccountId: String(loaded.jeebSettings?.altAccountId ?? defaults.jeebSettings.altAccountId ?? "3093092").trim(),
            accountName: String(loaded.jeebSettings?.accountName ?? defaults.jeebSettings.accountName ?? "ياسين علي اليمني").trim(),
            yerPerUsd: Math.max(1, Number(loaded.jeebSettings?.yerPerUsd || defaults.jeebSettings.yerPerUsd || 550)),
            minYer: Math.max(1, Number(loaded.jeebSettings?.minYer || defaults.jeebSettings.minYer || 50)),
          },
      kuraimiSettings: !loaded.paymentDefaultsV2Applied
        ? { ...defaults.kuraimiSettings }
        : {
            ...defaults.kuraimiSettings,
            ...(loaded.kuraimiSettings || {}),
            enabled: loaded.kuraimiSettings?.enabled !== undefined ? Boolean(loaded.kuraimiSettings.enabled) : true,
            accountId: String(loaded.kuraimiSettings?.accountId || defaults.kuraimiSettings.accountId || "2220170").trim(),
            accountName: String(loaded.kuraimiSettings?.accountName || defaults.kuraimiSettings.accountName || "متجر لونكس").trim(),
            yerPerUsd: Math.max(1, Number(loaded.kuraimiSettings?.yerPerUsd || defaults.kuraimiSettings.yerPerUsd || 550)),
            minYer: Math.max(1, Number(loaded.kuraimiSettings?.minYer || defaults.kuraimiSettings.minYer || 50)),
          },
      kuraimiBankNorthV1Applied: true,
      kuraimiBankSettings: !loaded.kuraimiBankNorthV1Applied
        ? {
            ...defaults.kuraimiBankSettings,
            enabled: loaded.kuraimiBankSettings?.enabled !== undefined ? Boolean(loaded.kuraimiBankSettings.enabled) : true,
            accountId: String(loaded.kuraimiBankSettings?.accountId || defaults.kuraimiBankSettings.accountId || "3068499525").trim(),
            accountName: String(loaded.kuraimiBankSettings?.accountName || defaults.kuraimiBankSettings.accountName || "ياسين محمد احمد اليمني").trim(),
            region: defaults.kuraimiBankSettings.region,
            yerPerUsd: defaults.kuraimiBankSettings.yerPerUsd,
            southYerPerUsd: defaults.kuraimiBankSettings.southYerPerUsd,
            minYer: Math.max(1, Number(loaded.kuraimiBankSettings?.minYer || defaults.kuraimiBankSettings.minYer || 50)),
          }
        : {
            ...defaults.kuraimiBankSettings,
            ...(loaded.kuraimiBankSettings || {}),
            enabled: loaded.kuraimiBankSettings?.enabled !== undefined ? Boolean(loaded.kuraimiBankSettings.enabled) : true,
            accountId: String(loaded.kuraimiBankSettings?.accountId || defaults.kuraimiBankSettings.accountId || "3068499525").trim(),
            accountName: String(loaded.kuraimiBankSettings?.accountName || defaults.kuraimiBankSettings.accountName || "ياسين محمد احمد اليمني").trim(),
            region: String(loaded.kuraimiBankSettings?.region || defaults.kuraimiBankSettings.region || "north").trim().toLowerCase() === "south" ? "south" : "north",
            yerPerUsd: Math.max(1, Number(loaded.kuraimiBankSettings?.yerPerUsd || defaults.kuraimiBankSettings.yerPerUsd || 540)),
            southYerPerUsd: Math.max(1, Number(loaded.kuraimiBankSettings?.southYerPerUsd || defaults.kuraimiBankSettings.southYerPerUsd || 1650)),
            minYer: Math.max(1, Number(loaded.kuraimiBankSettings?.minYer || defaults.kuraimiBankSettings.minYer || 50)),
          },
      binanceSettings: !loaded.paymentDefaultsV2Applied
        ? { ...defaults.binanceSettings }
        : {
            ...defaults.binanceSettings,
            ...(loaded.binanceSettings || {}),
            enabled: loaded.binanceSettings?.enabled !== undefined ? Boolean(loaded.binanceSettings.enabled) : true,
            accountId: String(loaded.binanceSettings?.accountId || defaults.binanceSettings.accountId || "979688758").trim(),
            accountName: String(loaded.binanceSettings?.accountName || defaults.binanceSettings.accountName || "Yassin AL yemeni").trim(),
            minUsd: Math.max(0.5, Number(loaded.binanceSettings?.minUsd || defaults.binanceSettings.minUsd || 1)),
          },
      starsSettings: {
        ...defaults.starsSettings,
        ...(loaded.starsSettings || {}),
        enabled: loaded.starsSettings?.enabled !== undefined ? Boolean(loaded.starsSettings.enabled) : true,
        starsPerUsd: Math.max(10, Math.round(Number(loaded.starsSettings?.starsPerUsd || defaults.starsSettings.starsPerUsd || 50))),
      },
      cryptoSettings: {
        ...defaults.cryptoSettings,
        ...(loaded.cryptoSettings || {}),
        enabled: loaded.cryptoSettings?.enabled !== undefined ? Boolean(loaded.cryptoSettings.enabled) : true,
      },
      smsProviders: cleanSavedSms,
      tgReadyProviders: mergedTgProviders,
      waReadyProviders: mergedWaProviders,
      serviceSettings: {
        whatsapp_ready: {
          ...defaults.serviceSettings.whatsapp_ready,
          ...(loaded.serviceSettings?.whatsapp_ready || {}),
        },
        telegram_ready: {
          ...defaults.serviceSettings.telegram_ready,
          ...(loaded.serviceSettings?.telegram_ready || {}),
        },
        social_boost: {
          ...defaults.serviceSettings.social_boost,
          ...loadedSmmSettings,
          exchangeRateRubPerUsd: normalizedSmmRate,
        },
      },
      smmProviders: mergedSmm,
      manualSmmServices: Array.isArray(loaded.manualSmmServices) ? loaded.manualSmmServices : [],
      smmHiddenServiceIds: Array.isArray(loaded.smmHiddenServiceIds) ? loaded.smmHiddenServiceIds.map(String) : [],
    };
    setRuntimeCustomEmojisConfig(this.config.customEmojis);
    this.transactions = loadData(TRANSACTIONS_DB_PATH, legacyStore?.transactions || []);
    this.persistAll();
  }

  rebuildUsersIndex() {
    this.usersById = new Map();
    for (const u of this.users) {
      if (u && Number.isFinite(Number(u.userId))) {
        this.usersById.set(Number(u.userId), u);
      }
    }
  }

  persistUsers(options = {}) {
    saveData(USERS_DB_PATH, this.users, options);
  }

  persistConfig(options = {}) {
    saveData(CONFIG_DB_PATH, this.config, options);
  }

  persistTransactions(options = {}) {
    saveData(TRANSACTIONS_DB_PATH, this.transactions, options);
  }

  persistAll(options = {}) {
    this.persistUsers(options);
    this.persistConfig(options);
    this.persistTransactions(options);
  }

  flushAll() {
    this.persistAll({ immediate: true });
    const acc = safeGetAccounting();
    if (acc) acc.flushAll();
    flushAllPendingWrites();
  }

  mergeUsersFromBackup(backupUsers) {
    if (!Array.isArray(backupUsers)) return { added: 0, updated: 0, total: this.users.length };
    const byId = new Map();
    for (const u of this.users) {
      const id = Number(u?.userId);
      if (Number.isFinite(id) && id > 0) byId.set(id, this.normalizeUser(u));
    }
    let added = 0;
    let updated = 0;
    for (const raw of backupUsers) {
      const id = Number(raw?.userId);
      if (!Number.isFinite(id) || id <= 0) continue;
      const incoming = this.normalizeUser(raw);
      if (!byId.has(id)) {
        byId.set(id, incoming);
        added += 1;
      } else {
        const cur = byId.get(id);
        const merged = this.normalizeUser({
          ...cur,
          ...incoming,
          username: incoming.username || cur.username,
          firstName: incoming.firstName || cur.firstName,
          balance: Math.max(Number(cur.balance || 0), Number(incoming.balance || 0)),
          usdBalance: Math.max(Number(cur.usdBalance || 0), Number(incoming.usdBalance || 0)),
          totalDeposits: Math.max(Number(cur.totalDeposits || 0), Number(incoming.totalDeposits || 0)),
          transactionsCount: Math.max(Number(cur.transactionsCount || 0), Number(incoming.transactionsCount || 0)),
          invitedBy: cur.invitedBy || incoming.invitedBy || null,
          isVerified: cur.isVerified || incoming.isVerified,
          languageSelected: cur.languageSelected || incoming.languageSelected,
          isBanned: cur.isBanned || incoming.isBanned,
          createdAt: cur.createdAt && cur.createdAt < incoming.createdAt ? cur.createdAt : incoming.createdAt,
        });
        byId.set(id, merged);
        updated += 1;
      }
    }
    this.users = Array.from(byId.values());
    this.rebuildUsersIndex();
    this.persistUsers({ immediate: true });
    return { added, updated, total: this.users.length };
  }

  normalizeUser(user) {
    return {
      userId: Number(user.userId),
      username: user.username || "",
      firstName: user.firstName || "",
      balance: Number(user.balance || 0),
      usdBalance: Number(user.usdBalance || 0),
      totalDeposits: Number(user.totalDeposits || 0),
      currency: "USD",
      displayCurrency: "USD",
      level: user.level || "Newbie",
      language: user.language || "ar",
      languageSelected: user.languageSelected !== undefined ? Boolean(user.languageSelected) : Boolean(user.isVerified),
      role: user.role || (Number(user.userId) === ADMIN_ID ? "admin" : "user"),
      isActive: user.isActive !== false,
      isVerified: Boolean(user.isVerified),
      isBanned: Boolean(user.isBanned),
      bannedAt: user.bannedAt || null,
      banReason: typeof user.banReason === "string" ? user.banReason : "",
      adminNote: typeof user.adminNote === "string" ? user.adminNote : "",
      transactionsCount: Number(user.transactionsCount || 0),
      invitedBy: user.invitedBy || null,
      referralRewarded: Boolean(user.referralRewarded),
      referralCommissionCount: Number(user.referralCommissionCount || 0),
      notifyPromotions: user.notifyPromotions !== false,
      redeemedGiftCodes: Array.isArray(user.redeemedGiftCodes) ? user.redeemedGiftCodes : [],
      apiKey: typeof user.apiKey === "string" ? user.apiKey : "",
      apiKeyHash: typeof user.apiKeyHash === "string" ? user.apiKeyHash : "",
      apiKeyEnc: typeof user.apiKeyEnc === "string" ? user.apiKeyEnc : "",
      apiKeyPrefix: typeof user.apiKeyPrefix === "string" ? user.apiKeyPrefix : "",
      apiKeyLast4: typeof user.apiKeyLast4 === "string" ? user.apiKeyLast4 : "",
      apiKeyCreatedAt: user.apiKeyCreatedAt || null,
      apiPaused: Boolean(user.apiPaused),
      apiDailyLimitRub: Math.max(0, Number(user.apiDailyLimitRub || 0)),
      apiAllowedIps: Array.isArray(user.apiAllowedIps) ? user.apiAllowedIps.map((x) => String(x || "").trim()).filter(Boolean) : [],
      apiDiscountPercent: Math.max(0, Math.min(50, Number(user.apiDiscountPercent || 0))),
      apiOrdersCount: Math.max(0, Number(user.apiOrdersCount || 0)),
      apiOrdersTodayCount: Math.max(0, Number(user.apiOrdersTodayCount || 0)),
      apiSpentTodayRub: Math.max(0, Number(user.apiSpentTodayRub || 0)),
      apiUsageDate: typeof user.apiUsageDate === "string" ? user.apiUsageDate : "",
      lastSeenAt: user.lastSeenAt || new Date().toISOString(),
      createdAt: user.createdAt || new Date().toISOString(),
    };
  }

  setUserDisplayCurrency(userId, _currencyCode) {
    return this.updateUser(userId, { displayCurrency: "USD" });
  }

  getUsers() {
    return this.users;
  }

  findUserById(userId) {
    const id = Number(userId);
    if (!Number.isFinite(id)) return undefined;
    if (this.usersById) {
      return this.usersById.get(id);
    }
    return this.users.find((user) => user.userId === id);
  }

  createUser(telegramUser, invitedBy = null) {
    const user = this.normalizeUser({
      userId: telegramUser.id,
      username: telegramUser.username || "",
      firstName: telegramUser.first_name || "",
      invitedBy,
      languageSelected: false,
      isVerified: false,
    });

    this.users.push(user);
    if (this.usersById) this.usersById.set(user.userId, user);
    this.persistUsers();
    return user;
  }

  getOrCreateUser(telegramUser, options = {}) {
    const invitedBy = options.invitedBy ? Number(options.invitedBy) : null;
    const existing = this.findUserById(telegramUser.id);

    if (existing) {
      const nextUsername = telegramUser.username || existing.username;
      const nextFirstName = telegramUser.first_name || existing.firstName;
      const nextInvitedBy = existing.invitedBy || invitedBy || null;
      const lastSeenMs = Date.parse(existing.lastSeenAt || "");
      const isStaleLastSeen = !Number.isFinite(lastSeenMs) || (Date.now() - lastSeenMs > 5 * 60 * 1000);
      const changed =
        nextUsername !== existing.username ||
        nextFirstName !== existing.firstName ||
        nextInvitedBy !== existing.invitedBy ||
        existing.isActive !== true;

      if (!changed && !isStaleLastSeen) {
        return existing;
      }

      if (!changed && isStaleLastSeen) {
        existing.lastSeenAt = new Date().toISOString();
        this.persistUsers({ debounceMs: 5000 });
        return existing;
      }

      return this.updateUser(existing.userId, {
        username: nextUsername,
        firstName: nextFirstName,
        invitedBy: nextInvitedBy,
        lastSeenAt: new Date().toISOString(),
        isActive: true,
      });
    }

    return this.createUser(telegramUser, invitedBy);
  }

  updateUser(userId, updates) {
    const id = Number(userId);
    const existing = this.usersById ? this.usersById.get(id) : null;
    if (existing) {
      const normalized = this.normalizeUser({
        ...existing,
        ...updates,
      });
      Object.assign(existing, normalized);
      this.persistUsers();
      return existing;
    }

    const index = this.users.findIndex((user) => user.userId === id);
    if (index === -1) {
      return null;
    }

    this.users[index] = this.normalizeUser({
      ...this.users[index],
      ...updates,
    });
    if (this.usersById) this.usersById.set(id, this.users[index]);
    this.persistUsers();
    return this.users[index];
  }

  ensureUserApiKey(userId, regenerate = false) {
    const user = this.findUserById(userId);
    if (!user) {
      return null;
    }

    if (!regenerate) {
      // Seamless migration if an older record still holds plaintext apiKey
      if (!user.apiKeyHash && user.apiKey && String(user.apiKey).trim()) {
        const legacyPlain = String(user.apiKey).trim();
        Object.assign(user, buildKeyRecord(legacyPlain));
        user.lastSeenAt = new Date().toISOString();
        this.persistAll();
        return legacyPlain;
      }
      if (user.apiKeyHash) {
        const revealed = revealUserApiKey(user);
        if (revealed) return revealed;
      }
    }

    const newKey = generateNewApiKey();
    Object.assign(user, buildKeyRecord(newKey));
    user.apiPaused = false;
    user.lastSeenAt = new Date().toISOString();
    this.persistAll();
    return newKey;
  }

  getUserPlainApiKey(userId) {
    const user = this.findUserById(userId);
    if (!user) return "";
    if (!user.apiKeyHash && user.apiKey && String(user.apiKey).trim()) {
      const legacyPlain = String(user.apiKey).trim();
      Object.assign(user, buildKeyRecord(legacyPlain));
      this.persistAll();
      return legacyPlain;
    }
    return revealUserApiKey(user);
  }

  setUserApiPaused(userId, paused) {
    return this.updateUser(userId, { apiPaused: Boolean(paused) });
  }

  setUserApiDailyLimit(userId, limitRub) {
    const n = Number(limitRub);
    const safeLimit = Number.isFinite(n) && n > 0 ? Math.min(1000000, Number(n.toFixed(2))) : 0;
    return this.updateUser(userId, { apiDailyLimitRub: safeLimit });
  }

  setUserApiAllowedIps(userId, ips) {
    const list = Array.isArray(ips)
      ? Array.from(new Set(ips.map((x) => String(x || "").trim()).filter(Boolean))).slice(0, 20)
      : [];
    return this.updateUser(userId, { apiAllowedIps: list });
  }

  recordUserApiOrder(userId, amountRub) {
    const user = this.findUserById(userId);
    if (!user) return null;
    const todayKey = getTodayDateKey();
    const sameDay = user.apiUsageDate === todayKey;
    const amount = Math.max(0, Number(amountRub || 0));
    user.apiUsageDate = todayKey;
    user.apiOrdersCount = Number(user.apiOrdersCount || 0) + 1;
    user.apiOrdersTodayCount = (sameDay ? Number(user.apiOrdersTodayCount || 0) : 0) + 1;
    user.apiSpentTodayRub = Number(((sameDay ? Number(user.apiSpentTodayRub || 0) : 0) + amount).toFixed(2));
    user.lastSeenAt = new Date().toISOString();
    this.persistAll();
    return user;
  }

  findUserByApiKey(apiKey) {
    const target = String(apiKey || "").trim();
    if (!target) return null;
    const targetHash = hashApiKey(target);
    return (
      this.users.find((user) => {
        if (user.apiKeyHash) return safeHexEqual(user.apiKeyHash, targetHash);
        if (user.apiKey) return safeHexEqual(hashApiKey(user.apiKey), targetHash);
        return false;
      }) || null
    );
  }

  addBalance(userId, amount) {
    const user = this.findUserById(userId);
    if (!user) {
      return null;
    }

    user.balance = Number((user.balance + Number(amount)).toFixed(2));
    user.lastSeenAt = new Date().toISOString();
    this.persistAll();
    return user;
  }

  addUsdBalance(userId, amount) {
    const user = this.findUserById(userId);
    if (!user) {
      return null;
    }
    user.usdBalance = Number((Number(user.usdBalance || 0) + Number(amount || 0)).toFixed(2));
    user.lastSeenAt = new Date().toISOString();
    this.persistAll();
    return user;
  }

  deductUsdBalance(userId, amount) {
    const user = this.findUserById(userId);
    if (!user) {
      return null;
    }
    user.usdBalance = Number(Math.max(0, Number(user.usdBalance || 0) - Number(amount || 0)).toFixed(2));
    user.lastSeenAt = new Date().toISOString();
    this.persistAll();
    return user;
  }

  addDeposit(userId, amount) {
    const user = this.findUserById(userId);
    if (!user) {
      return null;
    }

    user.totalDeposits = Number((user.totalDeposits + Number(amount)).toFixed(2));
    this.persistAll();
    return user;
  }

  deductBalance(userId, amount) {
    const user = this.findUserById(userId);
    if (!user) {
      return null;
    }

    user.balance = Number(Math.max(0, user.balance - Number(amount)).toFixed(2));
    user.lastSeenAt = new Date().toISOString();
    this.persistAll();
    return user;
  }

  spendUsdEquivalent(userId, amountUsd, rubPerUsd = 85) {
    const user = this.findUserById(userId);
    if (!user) return false;
    const rate = Math.max(1, Number(rubPerUsd || 85));
    const amt = Number(amountUsd || 0);
    if (!Number.isFinite(amt) || amt <= 0) return false;
    const totalUsd = Number(user.usdBalance || 0) + Number(user.balance || 0) / rate;
    if (totalUsd + 0.0001 < amt) return false;
    const fromUsd = Math.min(Number(user.usdBalance || 0), amt);
    const fromRub = Number(((amt - fromUsd) * rate).toFixed(2));
    if (fromUsd > 0) this.deductUsdBalance(userId, fromUsd);
    if (fromRub > 0) this.deductBalance(userId, fromRub);
    return true;
  }

  incrementTransactions(userId) {
    const user = this.findUserById(userId);
    if (!user) {
      return null;
    }

    user.transactionsCount += 1;
    this.persistAll();
    return user;
  }

  decrementTransactions(userId) {
    const user = this.findUserById(userId);
    if (!user) {
      return null;
    }
    user.transactionsCount = Math.max(0, Number(user.transactionsCount || 0) - 1);
    this.persistAll();
    return user;
  }

  addTransaction(entry) {
    const tx = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: new Date().toISOString(),
      ...entry,
    };
    this.transactions.push(tx);
    this.persistAll();
    try {
      const acc = safeGetAccounting();
      if (acc) acc.hookTransaction(tx, this);
    } catch (_) {}
    return tx;
  }

  getRecentTransactionsForUser(userId, limit = 5) {
    return this.transactions
      .filter((tx) => Number(tx.userId) === Number(userId) || Number(tx.targetUserId) === Number(userId))
      .slice(-limit)
      .reverse();
  }

  getLatestTransactionByActivationId(activationId) {
    const id = String(activationId || "");
    for (let i = this.transactions.length - 1; i >= 0; i -= 1) {
      if (String(this.transactions[i].activationId || "") === id) return this.transactions[i];
    }
    return undefined;
  }

  getTransactionById(transactionId) {
    return this.transactions.find((tx) => String(tx.id) === String(transactionId)) || null;
  }

  updateTransactionById(transactionId, updates = {}) {
    const index = this.transactions.findIndex((tx) => String(tx.id) === String(transactionId));
    if (index === -1) {
      return null;
    }

    this.transactions[index] = {
      ...this.transactions[index],
      ...updates,
    };
    this.persistAll();
    try {
      const acc = safeGetAccounting();
      if (acc) acc.hookTransaction(this.transactions[index], this);
    } catch (_) {}
    return this.transactions[index];
  }

  markActivationNotified(activationId) {
    const index = [...this.transactions]
      .map((tx, idx) => ({ tx, idx }))
      .reverse()
      .find((item) => String(item.tx.activationId || "") === String(activationId || ""))?.idx;

    if (index === undefined) {
      return null;
    }

    this.transactions[index] = {
      ...this.transactions[index],
      activationNotified: true,
    };
    this.persistAll();
    return this.transactions[index];
  }

  getJeebSettings() {
    const saved = this.config?.jeebSettings || {};
    const envAcc = String(process.env.JEEB_ACCOUNT_ID || "").trim();
    const savedAcc = saved.accountId !== undefined ? String(saved.accountId || "").trim() : envAcc;
    const DUMMY_ACCS = new Set(["123456789", "777000111", "000000000"]);
    const accountId = (savedAcc && !DUMMY_ACCS.has(savedAcc)) ? savedAcc : "";
    const altRaw = saved.altAccountId !== undefined
      ? String(saved.altAccountId || "").trim()
      : String(process.env.JEEB_ALT_ACCOUNT_ID || "3093092").trim();
    const altAccountId = (altRaw && !DUMMY_ACCS.has(altRaw)) ? altRaw : "";
    return {
      enabled: saved.enabled !== undefined ? Boolean(saved.enabled) : true,
      accountId,
      altAccountId,
      accountName: String(saved.accountName ?? process.env.JEEB_ACCOUNT_NAME ?? "ياسين علي اليمني").trim(),
      yerPerUsd: Math.max(1, Number(saved.yerPerUsd || process.env.JEEB_YER_PER_USD || process.env.YER_PER_USD || 550)),
      minYer: Math.max(1, Number(saved.minYer || process.env.JEEB_MIN_YER || 50)),
      hasRuntimeWebhookToken: Boolean(String(saved.webhookToken || "").trim()),
    };
  }

  getEffectiveSmsWebhookToken() {
    const cleanTok = (v) =>
      String(v || "")
        .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff\u00a0\r\n]/g, "")
        .trim()
        .replace(/^["'`]+|["'`]+$/g, "")
        .trim();
    const envToken = cleanTok(process.env.SMS_WEBHOOK_TOKEN);
    if (envToken) return envToken;
    const savedToken = cleanTok(this.config?.jeebSettings?.webhookToken);
    if (savedToken) return savedToken;
    const botToken = String(process.env.BOT_TOKEN || "").trim();
    if (botToken) {
      const stable = `vx_${crypto.createHmac("sha256", botToken).update("topsim:sms-webhook-token:v1").digest("hex").slice(0, 32)}`;
      return stable;
    }
    return "";
  }

  ensureJeebWebhookToken() {
    const current = this.getEffectiveSmsWebhookToken();
    if (current) return current;
    return this.generateJeebWebhookToken();
  }

  generateJeebWebhookToken() {
    const token = `vx_${crypto.randomBytes(16).toString("hex")}`;
    const existing = this.config?.jeebSettings && typeof this.config.jeebSettings === "object"
      ? { ...this.config.jeebSettings }
      : {};
    this.config.jeebSettings = {
      ...this.getJeebSettings(),
      ...existing,
      webhookToken: token,
    };
    this.persistAll({ immediate: true });
    return token;
  }

  updateJeebSettings(updates = {}) {
    const saved = this.config?.jeebSettings && typeof this.config.jeebSettings === "object"
      ? this.config.jeebSettings
      : {};
    const current = this.getJeebSettings();
    const next = {
      enabled: current.enabled,
      accountId: current.accountId,
      altAccountId: current.altAccountId,
      accountName: current.accountName,
      yerPerUsd: current.yerPerUsd,
      minYer: current.minYer,
      ...(saved.webhookToken ? { webhookToken: String(saved.webhookToken).trim() } : {}),
    };
    if (updates.enabled !== undefined) {
      next.enabled = Boolean(updates.enabled);
    }
    if (updates.accountId !== undefined) {
      next.accountId = String(updates.accountId || "").trim();
    }
    if (updates.altAccountId !== undefined) {
      next.altAccountId = String(updates.altAccountId || "").trim();
    }
    if (updates.accountName !== undefined) {
      next.accountName = String(updates.accountName || "").trim();
    }
    if (updates.yerPerUsd !== undefined) {
      const rate = Number(updates.yerPerUsd);
      if (Number.isFinite(rate) && rate >= 1) next.yerPerUsd = rate;
    }
    if (updates.minYer !== undefined) {
      const min = Number(updates.minYer);
      if (Number.isFinite(min) && min >= 1) next.minYer = Math.round(min);
    }
    if (updates.webhookToken !== undefined) {
      next.webhookToken = String(updates.webhookToken || "").trim();
    }
    this.config.jeebSettings = next;
    this.persistAll({ immediate: true });
    return this.getJeebSettings();
  }

  getKuraimiSettings() {
    const saved = this.config?.kuraimiSettings || {};
    const envAcc = String(process.env.KURAIMI_POS_NUMBER || "2220170").trim();
    const savedAcc = String(saved.accountId || "").trim();
    const DUMMY_ACCS = new Set(["123456789", "777000111", "000000000"]);
    const accountId = (savedAcc && !DUMMY_ACCS.has(savedAcc)) ? savedAcc : (!DUMMY_ACCS.has(envAcc) ? envAcc : "");
    return {
      enabled: saved.enabled !== undefined ? Boolean(saved.enabled) : true,
      accountId,
      accountName: String(saved.accountName ?? process.env.KURAIMI_POS_NAME ?? "متجر لونكس").trim(),
      yerPerUsd: Math.max(1, Number(saved.yerPerUsd || process.env.KURAIMI_YER_PER_USD || process.env.JEEB_YER_PER_USD || 550)),
      minYer: Math.max(1, Number(saved.minYer || process.env.KURAIMI_MIN_YER || process.env.JEEB_MIN_YER || 50)),
    };
  }

  updateKuraimiSettings(updates = {}) {
    const current = this.getKuraimiSettings();
    const next = {
      enabled: current.enabled,
      accountId: current.accountId,
      accountName: current.accountName,
      yerPerUsd: current.yerPerUsd,
      minYer: current.minYer,
    };
    if (updates.enabled !== undefined) next.enabled = Boolean(updates.enabled);
    if (updates.accountId !== undefined) next.accountId = String(updates.accountId || "").trim();
    if (updates.accountName !== undefined) next.accountName = String(updates.accountName || "").trim();
    if (updates.yerPerUsd !== undefined) {
      const rate = Number(updates.yerPerUsd);
      if (Number.isFinite(rate) && rate >= 1) next.yerPerUsd = rate;
    }
    if (updates.minYer !== undefined) {
      const min = Number(updates.minYer);
      if (Number.isFinite(min) && min >= 1) next.minYer = Math.round(min);
    }
    this.config.kuraimiSettings = next;
    this.persistAll({ immediate: true });
    return this.getKuraimiSettings();
  }

  getKuraimiBankSettings() {
    const saved = this.config?.kuraimiBankSettings || {};
    const envAcc = String(process.env.KURAIMI_BANK_ACCOUNT || process.env.KURAIMI_ACCOUNT_ID || "3068499525").trim();
    const savedAcc = String(saved.accountId || "").trim();
    const DUMMY_ACCS = new Set(["123456789", "777000111", "000000000"]);
    const accountId = (savedAcc && !DUMMY_ACCS.has(savedAcc)) ? savedAcc : (!DUMMY_ACCS.has(envAcc) ? envAcc : "");
    const regionRaw = String(saved.region || process.env.KURAIMI_BANK_REGION || "north").trim().toLowerCase();
    return {
      enabled: saved.enabled !== undefined ? Boolean(saved.enabled) : true,
      accountId,
      accountName: String(saved.accountName ?? process.env.KURAIMI_BANK_NAME ?? process.env.KURAIMI_ACCOUNT_NAME ?? "ياسين محمد احمد اليمني").trim(),
      region: regionRaw === "south" ? "south" : "north",
      yerPerUsd: Math.max(1, Number(saved.yerPerUsd || process.env.KURAIMI_BANK_YER_PER_USD || process.env.YER_NORTH_PER_USD || 540)),
      southYerPerUsd: Math.max(1, Number(saved.southYerPerUsd || process.env.YER_SOUTH_PER_USD || process.env.KURAIMI_BANK_SOUTH_YER_PER_USD || 1650)),
      minYer: Math.max(1, Number(saved.minYer || process.env.KURAIMI_BANK_MIN_YER || 50)),
    };
  }

  updateKuraimiBankSettings(updates = {}) {
    const current = this.getKuraimiBankSettings();
    const next = {
      enabled: current.enabled,
      accountId: current.accountId,
      accountName: current.accountName,
      region: current.region,
      yerPerUsd: current.yerPerUsd,
      southYerPerUsd: current.southYerPerUsd,
      minYer: current.minYer,
    };
    if (updates.enabled !== undefined) next.enabled = Boolean(updates.enabled);
    if (updates.accountId !== undefined) next.accountId = String(updates.accountId || "").trim();
    if (updates.accountName !== undefined) next.accountName = String(updates.accountName || "").trim();
    if (updates.region !== undefined) {
      next.region = String(updates.region || "").trim().toLowerCase() === "south" ? "south" : "north";
    }
    if (updates.yerPerUsd !== undefined) {
      const rate = Number(updates.yerPerUsd);
      if (Number.isFinite(rate) && rate >= 1) next.yerPerUsd = rate;
    }
    if (updates.southYerPerUsd !== undefined) {
      const rate = Number(updates.southYerPerUsd);
      if (Number.isFinite(rate) && rate >= 1) next.southYerPerUsd = rate;
    }
    if (updates.minYer !== undefined) {
      const min = Number(updates.minYer);
      if (Number.isFinite(min) && min >= 1) next.minYer = Math.round(min);
    }
    this.config.kuraimiBankSettings = next;
    this.persistAll({ immediate: true });
    return this.getKuraimiBankSettings();
  }

  getBinanceSettings() {
    const saved = this.config?.binanceSettings || {};
    const envAcc = String(process.env.BINANCE_PAY_ID || process.env.BINANCE_ACCOUNT_ID || "979688758").trim();
    const savedAcc = String(saved.accountId || "").trim();
    const DUMMY_ACCS = new Set(["123456789", "777000111", "000000000"]);
    const accountId = (savedAcc && !DUMMY_ACCS.has(savedAcc)) ? savedAcc : (!DUMMY_ACCS.has(envAcc) ? envAcc : "");
    return {
      enabled: saved.enabled !== undefined ? Boolean(saved.enabled) : true,
      accountId,
      accountName: String(saved.accountName ?? process.env.BINANCE_ACCOUNT_NAME ?? "Yassin AL yemeni").trim(),
      minUsd: Math.max(0.5, Number(saved.minUsd || process.env.BINANCE_MIN_USD || 1)),
    };
  }

  updateBinanceSettings(updates = {}) {
    const current = this.getBinanceSettings();
    const next = {
      enabled: current.enabled,
      accountId: current.accountId,
      accountName: current.accountName,
      minUsd: current.minUsd,
    };
    if (updates.enabled !== undefined) next.enabled = Boolean(updates.enabled);
    if (updates.accountId !== undefined) next.accountId = String(updates.accountId || "").trim();
    if (updates.accountName !== undefined) next.accountName = String(updates.accountName || "").trim();
    if (updates.minUsd !== undefined) {
      const min = Number(updates.minUsd);
      if (Number.isFinite(min) && min >= 0.5) next.minUsd = Number(min.toFixed(2));
    }
    this.config.binanceSettings = next;
    this.persistAll({ immediate: true });
    return this.getBinanceSettings();
  }

  getStarsSettings() {
    const saved = this.config?.starsSettings || {};
    return {
      enabled: saved.enabled !== undefined ? Boolean(saved.enabled) : true,
      starsPerUsd: Math.max(10, Math.round(Number(saved.starsPerUsd || process.env.STARS_PER_USD || 50))),
    };
  }

  updateStarsSettings(updates = {}) {
    const current = this.getStarsSettings();
    const next = { ...current };
    if (updates.enabled !== undefined) next.enabled = Boolean(updates.enabled);
    if (updates.starsPerUsd !== undefined) {
      const val = Math.round(Number(updates.starsPerUsd));
      if (Number.isFinite(val) && val >= 10 && val <= 500) {
        next.starsPerUsd = val;
      }
    }
    this.config.starsSettings = next;
    this.persistAll({ immediate: true });
    return this.getStarsSettings();
  }

  getCryptoSettings() {
    const saved = this.config?.cryptoSettings || {};
    return {
      enabled: saved.enabled !== undefined ? Boolean(saved.enabled) : true,
    };
  }

  updateCryptoSettings(updates = {}) {
    const current = this.getCryptoSettings();
    const next = { ...current };
    if (updates.enabled !== undefined) next.enabled = Boolean(updates.enabled);
    this.config.cryptoSettings = next;
    this.persistAll({ immediate: true });
    return this.getCryptoSettings();
  }

  getReceivedGatewayPayments(method = "") {
    const list = Array.isArray(this.config?.receivedGatewayPayments) ? this.config.receivedGatewayPayments : [];
    const targetMethod = String(method || "").trim().toLowerCase();
    if (!targetMethod) return list;
    return list.filter((p) => String(p.method || "").toLowerCase() === targetMethod);
  }

  getPendingGatewayClaims(method = "jeeb") {
    const m = String(method || "").trim().toLowerCase();
    return (this.transactions || []).filter(
      (tx) =>
        tx &&
        tx.type === "topup_gateway_pending" &&
        tx.status === "pending" &&
        (!m || String(tx.gatewayMethod || "").toLowerCase() === m)
    );
  }

  findReceivedGatewayPayment(method, normalizedTxId) {
    const m = String(method || "").trim().toLowerCase();
    const tx = String(normalizedTxId || "").trim().toLowerCase();
    if (!m || !tx) return null;
    const isPhoneAmount = m === "jeeb" || m === "kuraimi_pos" || m === "kuraimi_bank";
    const list = this.getReceivedGatewayPayments(m);
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const rec = list[i];
      if (rec.hasTxId && String(rec.normalizedTxId || "").toLowerCase() === tx) {
        return rec;
      }
      if (!isPhoneAmount && rec.claimedTxId && String(rec.claimedTxId || "").toLowerCase() === tx) {
        return rec;
      }
      if (Array.isArray(rec.altNormalizedTxIds) && rec.altNormalizedTxIds.some((a) => String(a || "").toLowerCase() === tx)) {
        return rec;
      }
    }
    try {
      const acc = safeGetAccounting();
      const archived = acc ? acc.findArchivedPayment(m, tx) : null;
      if (archived) {
        return {
          ...archived,
          normalizedTxId: archived.refId || tx,
          txId: archived.refId || tx,
          claimed: archived.status === "claimed",
          claimedByUserId: archived.userId || null,
        };
      }
    } catch (_) {}
    return null;
  }

  findUnclaimedGatewayPaymentBySenderAndAmount(method, normalizedSenderPhone, amountLocal, options = {}) {
    const m = String(method || "").trim().toLowerCase();
    const targetSender = String(normalizedSenderPhone || "").trim().toLowerCase();
    const targetAmt = Number(amountLocal || 0);
    if (!m || !targetSender || !Number.isFinite(targetAmt) || targetAmt <= 0) return null;

    const targetCurr = options.currency ? String(options.currency).trim().toUpperCase() : "";
    const maxAgeMs = Math.max(60 * 1000, Number(options.maxAgeMs || 120 * 60 * 1000));
    const nowMs = Date.now();
    const list = this.getReceivedGatewayPayments(m);

    for (let i = list.length - 1; i >= 0; i -= 1) {
      const rec = list[i];
      if (!rec || rec.claimed) continue;
      if (targetCurr && String(rec.currency || "").toUpperCase() !== targetCurr) continue;

      const recAmt = Number(rec.amountLocal || 0);
      if (!Number.isFinite(recAmt) || Math.abs(recAmt - targetAmt) > 0.01) continue;

      const receivedMs = Date.parse(rec.receivedAt || "");
      if (Number.isFinite(receivedMs) && nowMs - receivedMs > maxAgeMs) continue;

      const recSender = String(rec.senderPhoneNormalized || rec.senderPhone || "").trim().toLowerCase();
      const recAltTx = rec.hasTxId ? String(rec.normalizedTxId || "").trim().toLowerCase() : "";
      const phoneMatches = Boolean(recSender) && (
        recSender === targetSender ||
        (recSender.length >= 9 && targetSender.length >= 9 && recSender.slice(-9) === targetSender.slice(-9))
      );
      let maskMatches = false;
      if (!phoneMatches && rec.senderMask) {
        const maskParts = String(rec.senderMask).toLowerCase().split("*");
        if (maskParts.length >= 2) {
          const prefix = maskParts[0].replace(/[^a-z0-9]/g, "");
          const suffix = maskParts[maskParts.length - 1].replace(/[^a-z0-9]/g, "");
          if (prefix.length + suffix.length >= 3) {
            maskMatches = (!prefix || targetSender.startsWith(prefix)) && (!suffix || targetSender.endsWith(suffix));
          }
        }
      }
      const txMatches = Boolean(options.includeTxIdMatch && recAltTx && recAltTx === targetSender);
      if (!phoneMatches && !maskMatches && !txMatches) continue;

      return rec;
    }
    return null;
  }

  findUnclaimedGatewayPaymentByAmount(method, amountLocal, options = {}) {
    const m = String(method || "").trim().toLowerCase();
    const targetAmt = Number(amountLocal || 0);
    if (!m || !Number.isFinite(targetAmt) || targetAmt <= 0) return null;

    const targetCurr = options.currency ? String(options.currency).trim().toUpperCase() : "";
    const maxAgeMs = Math.max(60 * 1000, Number(options.maxAgeMs || 30 * 60 * 1000));
    const requireMissingSender = Boolean(options.requireMissingSender);
    const requireMissingSenderName = Boolean(options.requireMissingSenderName);
    const requireMissingTxId = Boolean(options.requireMissingTxId);
    const nowMs = Date.now();
    const list = this.getReceivedGatewayPayments(m);
    const matches = [];

    for (let i = list.length - 1; i >= 0; i -= 1) {
      const rec = list[i];
      if (!rec || rec.claimed) continue;
      if (targetCurr && String(rec.currency || "").toUpperCase() !== targetCurr) continue;
      if (requireMissingSender && (String(rec.senderPhoneNormalized || "").trim() || String(rec.senderMask || "").trim())) continue;
      if (requireMissingSenderName && String(rec.senderName || "").trim()) continue;
      if (requireMissingTxId && rec.hasTxId && String(rec.normalizedTxId || "").trim()) continue;

      const recAmt = Number(rec.amountLocal || 0);
      if (!Number.isFinite(recAmt) || Math.abs(recAmt - targetAmt) > 0.01) continue;

      const receivedMs = Date.parse(rec.receivedAt || "");
      if (Number.isFinite(receivedMs) && nowMs - receivedMs > maxAgeMs) continue;

      matches.push(rec);
    }
    // Anti-theft guard: only return if there is strictly ONE unambiguous matching receipt
    if (options.requireUnique && matches.length !== 1) return null;
    return matches[0] || null;
  }

  findUnclaimedGatewayPaymentBySenderNameAndAmount(method, rawSenderName, amountLocal, options = {}) {
    const normalizeArabicName = (val) =>
      String(val || "")
        .replace(/[\u064B-\u065F\u0670\u0640\u200e\u200f\ufeff]/g, "")
        .replace(/[أإآٱ]/g, "ا")
        .replace(/ة/g, "ه")
        .replace(/ى/g, "ي")
        .replace(/[\/\-_.,:;()]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();

    const m = String(method || "").trim().toLowerCase();
    const targetNorm = normalizeArabicName(rawSenderName);
    const targetTokens = targetNorm.split(" ").filter((t) => t.length >= 2);
    const targetAmt = Number(amountLocal || 0);
    if (!m || !targetNorm || targetTokens.length < 2 || !Number.isFinite(targetAmt) || targetAmt <= 0) return null;

    const targetCurr = options.currency ? String(options.currency).trim().toUpperCase() : "";
    const maxAgeMs = Math.max(60 * 1000, Number(options.maxAgeMs || 120 * 60 * 1000));
    const nowMs = Date.now();
    const list = this.getReceivedGatewayPayments(m);
    const matches = [];

    for (let i = list.length - 1; i >= 0; i -= 1) {
      const rec = list[i];
      if (!rec || rec.claimed) continue;
      if (targetCurr && String(rec.currency || "").toUpperCase() !== targetCurr) continue;

      const recAmt = Number(rec.amountLocal || 0);
      if (!Number.isFinite(recAmt) || Math.abs(recAmt - targetAmt) > 0.01) continue;

      const receivedMs = Date.parse(rec.receivedAt || "");
      if (Number.isFinite(receivedMs) && nowMs - receivedMs > maxAgeMs) continue;

      const recNorm = normalizeArabicName(rec.senderName || "");
      if (!recNorm) continue;
      const recTokens = new Set(recNorm.split(" ").filter((t) => t.length >= 2));
      const exact = recNorm === targetNorm;
      const allTargetInRec = targetTokens.every((t) => recTokens.has(t));
      const allRecInTarget = recTokens.size >= 2 && [...recTokens].every((t) => targetTokens.includes(t));
      if (!exact && !allTargetInRec && !allRecInTarget) continue;

      matches.push(rec);
    }
    return matches[0] || null;
  }

  recordReceivedGatewayPayment(entry = {}) {
    if (!Array.isArray(this.config.receivedGatewayPayments)) {
      this.config.receivedGatewayPayments = [];
    }
    const method = String(entry.method || "").trim().toLowerCase();
    const hasTxId = Boolean(entry.hasTxId && String(entry.normalizedTxId || "").trim());
    const normalizedTxId = String(entry.normalizedTxId || "").trim().toLowerCase();
    const senderPhone = String(entry.senderPhone || "").trim();
    const senderPhoneNormalized = String(entry.senderPhoneNormalized || "").trim().toLowerCase();
    const senderMask = String(entry.senderMask || "").trim().toLowerCase();
    const amountLocal = Number(entry.amountLocal || 0);
    const currency = String(entry.currency || "YER").toUpperCase();
    const rawPreview = String(entry.rawPreview || "").slice(0, 260);
    if (!method || (!normalizedTxId && !senderPhoneNormalized && !senderMask && amountLocal <= 0)) {
      return { record: null, isDuplicate: false };
    }

    const altNormalizedTxIds = Array.isArray(entry.altTxIds)
      ? [...new Set(entry.altTxIds.map((x) => String(x || "").trim().replace(/^[#:\s]+/, "").replace(/\s+/g, "").toLowerCase()).filter((x) => x && x !== normalizedTxId))]
      : [];

    if (hasTxId && normalizedTxId) {
      const existing = this.findReceivedGatewayPayment(method, normalizedTxId)
        || altNormalizedTxIds.map((alt) => this.findReceivedGatewayPayment(method, alt)).find(Boolean)
        || null;
      if (existing) {
        return { record: existing, isDuplicate: true };
      }
    } else {
      // Prevent duplicate alerts (24h for Kuraimi Bank SMS without txId since balance makes each SMS unique; 30s otherwise)
      const nowMs = Date.now();
      const dedupWindowMs = method === "kuraimi_bank" ? 24 * 60 * 60 * 1000 : 30 * 1000;
      const recentList = this.getReceivedGatewayPayments(method);
      const compactPreview = rawPreview.replace(/\s+/g, " ").trim();
      for (let i = recentList.length - 1; i >= 0; i -= 1) {
        const prev = recentList[i];
        const prevMs = Date.parse(prev.receivedAt || "");
        if (!Number.isFinite(prevMs) || nowMs - prevMs > dedupWindowMs) break;
        const prevPreview = String(prev.rawPreview || "").replace(/\s+/g, " ").trim();
        if (
          !prev.hasTxId &&
          Math.abs(Number(prev.amountLocal || 0) - amountLocal) <= 0.01 &&
          String(prev.currency || "").toUpperCase() === currency &&
          String(prev.senderPhoneNormalized || "").toLowerCase() === senderPhoneNormalized &&
          compactPreview &&
          prevPreview === compactPreview
        ) {
          return { record: prev, isDuplicate: true };
        }
      }
    }

    const recordId = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
    const record = {
      id: recordId,
      method,
      hasTxId,
      txId: hasTxId ? String(entry.txId || normalizedTxId) : "",
      normalizedTxId: hasTxId ? normalizedTxId : `amt_${recordId}`,
      ...(altNormalizedTxIds.length ? { altNormalizedTxIds } : {}),
      hasSenderPhone: Boolean(senderPhoneNormalized),
      senderPhone,
      senderPhoneNormalized,
      senderMask,
      senderName: String(entry.senderName || "").trim().slice(0, 80),
      amountLocal,
      currency,
      sender: String(entry.sender || "").slice(0, 120),
      rawPreview,
      source: String(entry.source || "macrodroid"),
      claimed: Boolean(entry.claimed),
      claimedByUserId: entry.claimedByUserId ? Number(entry.claimedByUserId) : null,
      claimedTxId: entry.claimedTxId ? String(entry.claimedTxId).trim().toLowerCase() : null,
      claimedTxRecordId: entry.claimedTxRecordId ? String(entry.claimedTxRecordId) : null,
      receivedAt: new Date().toISOString(),
      claimedAt: entry.claimed ? new Date().toISOString() : null,
    };

    this.config.receivedGatewayPayments.push(record);
    if (this.config.receivedGatewayPayments.length > 1000) {
      this.config.receivedGatewayPayments = this.config.receivedGatewayPayments.slice(-1000);
    }
    // Archive permanently in unlimited payments_archive.json (NEVER evicted!)
    try {
      const acc = safeGetAccounting();
      if (acc) {
        acc.archivePayment({
          id: record.id,
          method: record.method,
          refId: record.hasTxId ? record.txId : record.normalizedTxId,
          ...(altNormalizedTxIds.length ? { altRefIds: altNormalizedTxIds } : {}),
          claimedTxId: record.claimedTxId || "",
          userId: record.claimedByUserId || null,
          senderPhone: record.senderPhone || record.senderPhoneNormalized || "",
          amountLocal: record.amountLocal,
          currency: record.currency,
          amountUsd: currency === "YER"
            ? Number((amountLocal / Math.max(1, Number(this.getJeebSettings().yerPerUsd || 535))).toFixed(2))
            : Number(amountLocal.toFixed(2)),
          status: record.claimed ? "claimed" : "received",
          source: record.source,
          rawPreview: record.rawPreview,
          receivedAt: record.receivedAt,
          claimedAt: record.claimedAt,
        }, { immediate: true });
      }
    } catch (_) {}
    this.persistAll({ immediate: true });
    return { record, isDuplicate: false };
  }

  markReceivedGatewayPaymentClaimed(recordId, userId, txRecordId = null, claimedTxId = null) {
    const list = Array.isArray(this.config?.receivedGatewayPayments) ? this.config.receivedGatewayPayments : [];
    const target = list.find((r) => String(r.id) === String(recordId));
    if (!target) return null;
    target.claimed = true;
    target.claimedByUserId = Number(userId || 0) || null;
    target.claimedTxRecordId = txRecordId ? String(txRecordId) : null;
    if (claimedTxId) {
      target.claimedTxId = String(claimedTxId).trim().toLowerCase();
    }
    target.claimedAt = new Date().toISOString();
    try {
      const acc = safeGetAccounting();
      if (acc) {
        acc.markArchivedPaymentClaimed(
          target.method,
          target.hasTxId ? target.txId : target.normalizedTxId,
          userId,
          { claimedTxId, altRefIds: target.altNormalizedTxIds || [] }
        );
      }
    } catch (_) {}
    this.persistAll();
    return target;
  }

  getReceivedGatewayPaymentById(recordId) {
    if (!recordId) return null;
    const list = Array.isArray(this.config?.receivedGatewayPayments) ? this.config.receivedGatewayPayments : [];
    return list.find((r) => String(r.id) === String(recordId)) || null;
  }

  setReceivedGatewayPaymentChannelMessage(recordId, chatId, messageId) {
    if (!recordId || !chatId || !messageId) return null;
    const target = this.getReceivedGatewayPaymentById(recordId);
    if (!target) return null;
    target.channelChatId = String(chatId);
    target.channelMessageId = Number(messageId);
    this.persistAll();
    return target;
  }

  cancelPendingGatewayRequestsForUser(userId, method = "") {
    const uid = Number(userId || 0);
    const m = String(method || "").trim().toLowerCase();
    if (!uid) return 0;
    let count = 0;
    for (const tx of this.transactions || []) {
      if (
        tx &&
        tx.type === "topup_gateway_pending" &&
        tx.status === "pending" &&
        Number(tx.userId) === uid &&
        (!m || String(tx.gatewayMethod || "").toLowerCase() === m)
      ) {
        tx.status = "cancelled";
        tx.cancelledAt = new Date().toISOString();
        count += 1;
      }
    }
    if (count > 0) {
      this.persistAll();
    }
    return count;
  }

  getServices() {
    return this.config.services;
  }

  updateServicePrice(serviceKey, price) {
    if (!this.config.services[serviceKey]) {
      return null;
    }

    this.config.services[serviceKey].price = Number(price);
    this.persistAll();
    return this.config.services[serviceKey];
  }

  toggleService(serviceKey) {
    if (!this.config.services[serviceKey]) {
      return null;
    }

    this.config.services[serviceKey].enabled = !this.config.services[serviceKey].enabled;
    this.persistAll();
    return this.config.services[serviceKey];
  }

  isRealOperationTransaction(tx) {
    if (!tx || typeof tx !== "object") return false;
    const type = String(tx.type || "").toLowerCase();
    const status = String(tx.status || "completed").toLowerCase();
    if (
      type === "topup_crypto_pending" ||
      type === "topup_cryptomus_pending" ||
      type === "topup_gateway_pending" ||
      type === "referral_reward" ||
      type === "wallet_convert" ||
      type === "transfer_in" ||
      type === "transfer_out" ||
      type === "balance_transfer" ||
      type === "virtual_number_refund" ||
      type === "admin_self_charge"
    ) {
      return false;
    }
    if (status.includes("cancel") || status.includes("refund") || status.includes("fail") || status.includes("err")) {
      return false;
    }
    return true;
  }

  incrementRequestCount() {
    this.config.botStats.totalRequests += 1;
    // Save stats lazily in background (config.json only) — never block button presses
    this.persistConfig({ debounceMs: 5000 });
  }

  addProfit(amount) {
    const normalized = Number(amount || 0);
    if (!Number.isFinite(normalized) || normalized === 0) return;
    const today = new Date().toISOString().slice(0, 10);

    if (this.config.botStats.todayDate !== today) {
      this.config.botStats.todayDate = today;
      this.config.botStats.todayProfits = 0;
    }

    this.config.botStats.totalProfits = Number((this.config.botStats.totalProfits + normalized).toFixed(2));
    this.config.botStats.todayProfits = Number((this.config.botStats.todayProfits + normalized).toFixed(2));
    this.persistAll();
  }

  reverseProfit(amount, createdAt = null) {
    const normalized = Math.max(0, Number(amount || 0));
    if (!Number.isFinite(normalized) || normalized <= 0) return;
    this.config.botStats.totalProfits = Number(Math.max(0, Number(this.config.botStats.totalProfits || 0) - normalized).toFixed(2));
    const today = new Date().toISOString().slice(0, 10);
    const txDay = createdAt ? String(createdAt).slice(0, 10) : today;
    if (this.config.botStats.todayDate === today && txDay === today) {
      this.config.botStats.todayProfits = Number(Math.max(0, Number(this.config.botStats.todayProfits || 0) - normalized).toFixed(2));
    }
    this.persistConfig();
  }

  getPublicStats() {
    const realTxCount = (this.transactions || []).filter((tx) => this.isRealOperationTransaction(tx)).length;
    return {
      totalUsers: this.users.length,
      totalTransactions: realTxCount,
      activeServices: Object.values(this.config.services).filter((service) => service.enabled).length,
    };
  }

  getDetailedStats() {
    const usage = {};
    let realOps = 0;

    for (const tx of this.transactions) {
      if (!this.isRealOperationTransaction(tx)) continue;
      realOps += 1;
      if (tx.serviceKey && tx.serviceKey !== "balance_topup") {
        usage[tx.serviceKey] = (usage[tx.serviceKey] || 0) + 1;
      }
    }

    const mostUsedServiceKey = Object.keys(usage).sort((a, b) => usage[b] - usage[a])[0] || null;
    return {
      totalUsers: this.users.length,
      totalRequests: realOps,
      mostUsedServiceKey,
    };
  }

  getEarningsStats() {
    const realTxCount = (this.transactions || []).filter((tx) => this.isRealOperationTransaction(tx)).length;
    const today = new Date().toISOString().slice(0, 10);
    const todayProfits = this.config.botStats?.todayDate === today
      ? Number(this.config.botStats?.todayProfits || 0)
      : 0;
    return {
      totalProfits: Number(this.config.botStats?.totalProfits || 0),
      todayProfits: Number(todayProfits.toFixed(2)),
      totalTransactions: realTxCount,
    };
  }

  resetAllBusinessData({ preserveProviders = true } = {}) {
    this.users = [];
    this.rebuildUsersIndex();
    this.transactions = [];
    const today = new Date().toISOString().slice(0, 10);
    const baseCfg = this.getDefaultConfig();
    this.config = {
      ...baseCfg,
      services: this.config?.services || baseCfg.services,
      serviceSettings: this.config?.serviceSettings || baseCfg.serviceSettings,
      jeebSettings: this.config?.jeebSettings || baseCfg.jeebSettings,
      kuraimiSettings: this.config?.kuraimiSettings || baseCfg.kuraimiSettings,
      binanceSettings: this.config?.binanceSettings || baseCfg.binanceSettings,
      starsSettings: this.config?.starsSettings || baseCfg.starsSettings,
      smsProviders: preserveProviders ? (this.config?.smsProviders || {}) : {},
      smmProviders: preserveProviders ? (this.config?.smmProviders || baseCfg.smmProviders) : baseCfg.smmProviders,
      manualSmmServices: preserveProviders ? (this.config?.manualSmmServices || []) : [],
      smmHiddenServiceIds: preserveProviders ? (this.config?.smmHiddenServiceIds || []) : [],
      tgReadyProviders: preserveProviders ? (this.config?.tgReadyProviders || baseCfg.tgReadyProviders) : baseCfg.tgReadyProviders,
      waReadyProviders: preserveProviders ? (this.config?.waReadyProviders || baseCfg.waReadyProviders) : baseCfg.waReadyProviders,
      botStats: {
        totalRequests: 0,
        totalProfits: 0,
        todayProfits: 0,
        todayDate: today,
      },
      giftCodes: {},
      temporaryEmailInventory: {},
      receivedGatewayPayments: [],
      webhookAttempts: [],
      maintenanceMode: Boolean(this.config?.maintenanceMode),
      maintenanceMessage:
        String(this.config?.maintenanceMessage || baseCfg.maintenanceMessage || "Bot stopped update").trim() ||
        "Bot stopped update",
      customEmojis: normalizeCustomEmojisConfig(this.config?.customEmojis || baseCfg.customEmojis),
    };
    setRuntimeCustomEmojisConfig(this.config.customEmojis);
    try {
      const acc = safeGetAccounting();
      if (acc && typeof acc.resetAll === "function") {
        acc.resetAll({ preserveSuppliers: preserveProviders });
      }
    } catch (_) {}
    this.flushAll();
    return { ok: true, users: 0, transactions: 0 };
  }

  redeemGiftCode(userId, rawCode) {
    const user = this.findUserById(userId);
    if (!user) {
      return { ok: false, reason: "USER_NOT_FOUND" };
    }

    const code = String(rawCode || "").trim().toUpperCase();
    if (!code) {
      return { ok: false, reason: "INVALID_CODE" };
    }

    const giftCodes = this.config.giftCodes || {};
    const gift = giftCodes[code];
    if (!gift || gift.active === false) {
      return { ok: false, reason: "NOT_FOUND" };
    }

    if (Array.isArray(user.redeemedGiftCodes) && user.redeemedGiftCodes.includes(code)) {
      return { ok: false, reason: "ALREADY_REDEEMED" };
    }

    const maxUses = Number(gift.maxUses || 0);
    const usedBy = Array.isArray(gift.usedBy) ? gift.usedBy : [];
    if (maxUses > 0 && usedBy.length >= maxUses) {
      return { ok: false, reason: "EXHAUSTED" };
    }

    const amount = Number(gift.amount || 0);
    if (!Number.isFinite(amount) || amount <= 0) {
      return { ok: false, reason: "INVALID_AMOUNT" };
    }

    user.balance = Number((user.balance + amount).toFixed(2));
    user.redeemedGiftCodes = [...(user.redeemedGiftCodes || []), code];
    gift.usedBy = [...usedBy, Number(user.userId)];
    this.config.giftCodes = {
      ...giftCodes,
      [code]: gift,
    };

    this.addTransaction({
      type: "gift_code_redeem",
      userId: user.userId,
      amount,
      code,
      status: "completed",
    });
    this.persistAll();
    return { ok: true, amount, code };
  }

  getTemporaryEmailAccounts(sku) {
    const inventory = this.config.temporaryEmailInventory || {};
    const rows = inventory[sku];
    return Array.isArray(rows) ? rows : [];
  }

  addTemporaryEmailAccount(sku, email, password, addedBy = null) {
    const inventory = this.config.temporaryEmailInventory || {};
    const rows = Array.isArray(inventory[sku]) ? inventory[sku] : [];
    const account = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      email: String(email || "").trim(),
      password: String(password || "").trim(),
      addedBy: addedBy ? Number(addedBy) : null,
      createdAt: new Date().toISOString(),
    };
    this.config.temporaryEmailInventory = {
      ...inventory,
      [sku]: [...rows, account],
    };
    this.persistAll();
    return account;
  }

  consumeTemporaryEmailAccount(sku, accountId) {
    const inventory = this.config.temporaryEmailInventory || {};
    const rows = Array.isArray(inventory[sku]) ? inventory[sku] : [];
    const index = rows.findIndex((row) => String(row.id) === String(accountId));
    if (index === -1) return null;

    const [selected] = rows.splice(index, 1);
    this.config.temporaryEmailInventory = {
      ...inventory,
      [sku]: rows,
    };
    this.persistAll();
    return selected;
  }

  // --- SMS Providers (Server 1 & Server 2) ---
  getSmsProviders() {
    return this.config.smsProviders || {};
  }

  getSmsProvider(providerKey = "server2") {
    const providers = this.getSmsProviders();
    return providers[providerKey] || providers.server2 || null;
  }

  updateSmsProvider(providerKey, updates = {}) {
    const providers = this.getSmsProviders();
    if (!providers[providerKey]) {
      providers[providerKey] = { key: providerKey, name: providerKey, baseUrl: "", apiKey: "", enabled: true };
    }
    providers[providerKey] = {
      ...providers[providerKey],
      ...updates,
    };
    this.config.smsProviders = providers;
    this.persistAll();
    return providers[providerKey];
  }

  toggleSmsProvider(providerKey) {
    const providers = this.getSmsProviders();
    if (!providers[providerKey]) return null;
    providers[providerKey].enabled = providers[providerKey].enabled === false ? true : false;
    this.config.smsProviders = providers;
    this.persistAll();
    return providers[providerKey];
  }

  addSmsProvider({ key = null, name, baseUrl, apiKey }) {
    const providers = this.getSmsProviders();
    const providerKey = key || `sms_${Date.now()}`;
    providers[providerKey] = {
      key: providerKey,
      name: String(name || providerKey).trim(),
      baseUrl: String(baseUrl || "").trim(),
      apiKey: String(apiKey || "").trim(),
      enabled: true,
      createdAt: new Date().toISOString(),
    };
    this.config.smsProviders = providers;
    this.persistAll();
    return providers[providerKey];
  }

  deleteSmsProvider(providerKey) {
    const providers = this.getSmsProviders();
    if (providers[providerKey]) {
      delete providers[providerKey];
      this.config.smsProviders = providers;
      this.persistAll();
      return true;
    }
    return false;
  }

  // --- SMM Providers (Dynamic CRUD) ---
  getSmmProviders() {
    return Array.isArray(this.config.smmProviders) ? this.config.smmProviders : [];
  }

  getSmmProviderById(id) {
    return this.getSmmProviders().find((p) => String(p.id) === String(id)) || null;
  }

  addSmmProvider({ name, url, key }) {
    const providers = this.getSmmProviders();
    const cleanUrl = normalizeSmmApiUrl(url);
    const newProvider = {
      id: `smm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: detectSmmProviderName(cleanUrl, name),
      url: cleanUrl,
      key: String(key || "").trim(),
      enabled: true,
      createdAt: new Date().toISOString(),
    };
    this.config.smmProviders = [...providers, newProvider];
    this.persistAll();
    return newProvider;
  }

  updateSmmProvider(id, updates = {}) {
    const providers = this.getSmmProviders();
    const index = providers.findIndex((p) => String(p.id) === String(id));
    if (index === -1) return null;
    const nextUpdates = { ...updates };
    if (nextUpdates.url !== undefined) {
      nextUpdates.url = normalizeSmmApiUrl(nextUpdates.url);
    }
    providers[index] = {
      ...providers[index],
      ...nextUpdates,
      updatedAt: new Date().toISOString(),
    };
    this.config.smmProviders = providers;
    this.persistAll();
    return providers[index];
  }

  deleteSmmProvider(id) {
    const providers = this.getSmmProviders();
    const filtered = providers.filter((p) => String(p.id) !== String(id));
    this.config.smmProviders = filtered;
    this.persistAll();
    return filtered;
  }

  toggleSmmProvider(id) {
    const providers = this.getSmmProviders();
    const target = providers.find((p) => String(p.id) === String(id));
    if (!target) return null;
    target.enabled = !target.enabled;
    this.config.smmProviders = providers;
    this.persistAll();
    return target;
  }

  // --- Manual SMM Services (Owner-Curated & Custom Fulfillment) ---
  getManualSmmServices({ includeDisabled = false } = {}) {
    const list = Array.isArray(this.config.manualSmmServices) ? this.config.manualSmmServices : [];
    return includeDisabled ? list : list.filter((s) => s && s.enabled !== false);
  }

  getManualSmmServiceById(id) {
    const targetId = String(id || "").trim();
    return (this.config.manualSmmServices || []).find(
      (s) => String(s.id) === targetId || String(s.serviceId) === targetId
    ) || null;
  }

  addManualSmmService(data = {}) {
    const list = Array.isArray(this.config.manualSmmServices) ? [...this.config.manualSmmServices] : [];
    const uid = `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 4)}`;
    const serviceId = String(data.serviceId || uid).trim();
    const pricePer1000Usd = Math.max(0.01, Number(data.pricePer1000Usd || 0));
    const entry = {
      id: uid,
      serviceId,
      platformKey: String(data.platformKey || "telegram").trim().toLowerCase(),
      categoryKey: String(data.categoryKey || "members").trim().toLowerCase(),
      nameAr: String(data.nameAr || "خدمة رشق مخصصة").trim(),
      nameEn: String(data.nameEn || data.nameAr || "Custom SMM Service").trim(),
      pricePer1000Usd,
      costUsdPer1000: Number(data.costUsdPer1000 || 0),
      min: Math.max(1, Number(data.min || 10)),
      max: Math.max(10, Number(data.max || 100000)),
      executionMode: data.executionMode === "provider" && data.providerServiceId ? "provider" : "manual",
      providerId: data.providerId ? String(data.providerId) : null,
      providerName: String(data.providerName || (data.executionMode === "provider" ? "SMMTigers" : "تنفيذ يدوي (المالك)")).trim(),
      providerServiceId: data.providerServiceId ? String(data.providerServiceId).trim() : null,
      description: String(data.description || "").trim(),
      refill: Boolean(data.refill),
      enabled: data.enabled !== false,
      createdAt: new Date().toISOString(),
    };
    list.push(entry);
    this.config.manualSmmServices = list;
    this.persistAll({ immediate: true });
    return entry;
  }

  updateManualSmmService(id, updates = {}) {
    const list = Array.isArray(this.config.manualSmmServices) ? [...this.config.manualSmmServices] : [];
    const targetId = String(id || "").trim();
    const idx = list.findIndex((s) => String(s.id) === targetId || String(s.serviceId) === targetId);
    if (idx === -1) return null;
    list[idx] = {
      ...list[idx],
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    this.config.manualSmmServices = list;
    this.persistAll({ immediate: true });
    return list[idx];
  }

  toggleManualSmmService(id) {
    const target = this.getManualSmmServiceById(id);
    if (!target) return null;
    return this.updateManualSmmService(target.id, { enabled: target.enabled === false });
  }

  deleteManualSmmService(id) {
    const list = Array.isArray(this.config.manualSmmServices) ? this.config.manualSmmServices : [];
    const targetId = String(id || "").trim();
    const next = list.filter((s) => String(s.id) !== targetId && String(s.serviceId) !== targetId);
    if (next.length === list.length) return false;
    this.config.manualSmmServices = next;
    this.persistAll({ immediate: true });
    return true;
  }

  getHiddenSmmServiceIds() {
    return Array.isArray(this.config.smmHiddenServiceIds) ? this.config.smmHiddenServiceIds.map(String) : [];
  }

  isSmmServiceHidden(serviceId) {
    return this.getHiddenSmmServiceIds().includes(String(serviceId));
  }

  toggleSmmHiddenService(serviceId) {
    const sid = String(serviceId || "").trim();
    if (!sid) return false;
    const set = new Set(this.getHiddenSmmServiceIds());
    if (set.has(sid)) {
      set.delete(sid);
    } else {
      set.add(sid);
    }
    this.config.smmHiddenServiceIds = Array.from(set);
    this.persistAll();
    return set.has(sid);
  }

  // --- Ready Telegram Providers (Dynamic CRUD) ---
  getTgReadyProviders() {
    return this.config.tgReadyProviders || {};
  }

  getTgReadyProvider(providerKey) {
    return this.getTgReadyProviders()[providerKey] || null;
  }

  updateTgReadyProvider(providerKey, updates = {}) {
    const providers = { ...this.getTgReadyProviders() };
    if (!providers[providerKey]) {
      providers[providerKey] = { key: providerKey, name: providerKey, enabled: true };
    }
    providers[providerKey] = {
      ...providers[providerKey],
      ...updates,
    };
    this.config.tgReadyProviders = providers;
    this.persistAll();
    return providers[providerKey];
  }

  addTgReadyProvider({ name, baseUrl, apiKey }) {
    const providers = { ...this.getTgReadyProviders() };
    const key = `tg_custom_${Date.now()}`;
    const newProvider = {
      key,
      name: String(name || "موقع أرقام جاهزة").trim(),
      baseUrl: String(baseUrl || "").trim(),
      apiKey: String(apiKey || "").trim(),
      enabled: true,
    };
    providers[key] = newProvider;
    this.config.tgReadyProviders = providers;
    this.persistAll();
    return newProvider;
  }

  deleteTgReadyProvider(providerKey) {
    const providers = { ...this.getTgReadyProviders() };
    if (providers[providerKey]) {
      delete providers[providerKey];
      this.config.tgReadyProviders = providers;
      this.persistAll();
      return true;
    }
    return false;
  }

  toggleTgReadyProvider(providerKey) {
    const providers = { ...this.getTgReadyProviders() };
    if (providers[providerKey]) {
      providers[providerKey].enabled = !providers[providerKey].enabled;
      this.config.tgReadyProviders = providers;
      this.persistAll();
      return providers[providerKey];
    }
    return null;
  }

  // --- Ready WhatsApp Providers (100% Isolated CRUD) ---
  getWaReadyProviders() {
    return this.config.waReadyProviders || {};
  }

  getWaReadyProvider(providerKey) {
    return this.getWaReadyProviders()[providerKey] || null;
  }

  updateWaReadyProvider(providerKey, updates = {}) {
    const providers = { ...this.getWaReadyProviders() };
    if (!providers[providerKey]) {
      providers[providerKey] = { key: providerKey, name: providerKey, enabled: true };
    }
    providers[providerKey] = {
      ...providers[providerKey],
      ...updates,
    };
    this.config.waReadyProviders = providers;
    this.persistAll();
    return providers[providerKey];
  }

  addWaReadyProvider({ name, baseUrl, apiKey }) {
    const providers = { ...this.getWaReadyProviders() };
    const key = `wa_custom_${Date.now()}`;
    const newProvider = {
      key,
      name: String(name || "موقع أرقام واتساب").trim(),
      baseUrl: String(baseUrl || "").trim(),
      apiKey: String(apiKey || "").trim(),
      enabled: true,
    };
    providers[key] = newProvider;
    this.config.waReadyProviders = providers;
    this.persistAll();
    return newProvider;
  }

  deleteWaReadyProvider(providerKey) {
    const providers = { ...this.getWaReadyProviders() };
    if (providers[providerKey]) {
      delete providers[providerKey];
      this.config.waReadyProviders = providers;
      this.persistAll();
      return true;
    }
    return false;
  }

  toggleWaReadyProvider(providerKey) {
    const providers = { ...this.getWaReadyProviders() };
    if (providers[providerKey]) {
      providers[providerKey].enabled = !providers[providerKey].enabled;
      this.config.waReadyProviders = providers;
      this.persistAll();
      return providers[providerKey];
    }
    return null;
  }

  // --- Isolated Per-Service Settings ---
  hasIdempotencyKey(key) {
    const k = String(key || "").trim();
    if (!k) return false;
    if (!this._idempotencyKeys) this._idempotencyKeys = new Map();
    if (this._idempotencyKeys.has(k)) return true;
    return Array.isArray(this.transactions) && this.transactions.some((tx) => String(tx?.idempotencyKey || "") === k);
  }

  recordIdempotencyKey(key, meta = {}) {
    const k = String(key || "").trim();
    if (!k) return;
    if (!this._idempotencyKeys) this._idempotencyKeys = new Map();
    this._idempotencyKeys.set(k, { ...meta, createdAt: Date.now() });
    if (this._idempotencyKeys.size > 5000) {
      const firstKey = this._idempotencyKeys.keys().next().value;
      this._idempotencyKeys.delete(firstKey);
    }
  }

  getServiceSetting(serviceKey) {
    const defaults = this.getDefaultConfig().serviceSettings;
    const all = this.config.serviceSettings || {};
    const def = defaults[serviceKey] || { enabled: true, profitMarginPercent: 30, exchangeRateRubPerUsd: 85, maintenanceMessage: "" };
    return {
      ...def,
      ...(all[serviceKey] || {}),
    };
  }

  updateServiceSetting(serviceKey, updates = {}) {
    const current = this.getServiceSetting(serviceKey);
    const next = { ...current, ...updates };
    this.config.serviceSettings = {
      ...(this.config.serviceSettings || {}),
      [serviceKey]: next,
    };
    if (this.config.services && this.config.services[serviceKey] && updates.enabled !== undefined) {
      this.config.services[serviceKey].enabled = Boolean(updates.enabled);
    }
    this.persistAll();
    return next;
  }

  // --- Owner Command Center Financial & Orders Analytics ---
  getCustomerFinancialSummary() {
    const rubRate = Number(process.env.RUB_PER_USD || 85);
    const users = this.users || [];
    let totalRub = 0;
    let totalUsdDirect = 0;
    let totalDepositsRub = 0;
    let activeUsersCount = 0;
    let usersWithBalanceCount = 0;

    for (const u of users) {
      const bal = Number(u.balance || 0);
      const usd = Number(u.usdBalance || 0);
      totalRub += bal;
      totalUsdDirect += usd;
      totalDepositsRub += Number(u.totalDeposits || 0);
      if (bal > 0 || usd > 0) usersWithBalanceCount += 1;
      if (Number(u.transactionsCount || 0) > 0) activeUsersCount += 1;
    }

    const totalLiabilityUsd = totalUsdDirect + totalRub / rubRate;
    const topUsers = [...users]
      .map((u) => ({
        userId: u.userId,
        name: u.firstName || u.username || String(u.userId),
        username: u.username || "",
        rub: Number(u.balance || 0),
        usd: Number(u.usdBalance || 0),
        totalUsd: Number((Number(u.usdBalance || 0) + Number(u.balance || 0) / rubRate).toFixed(2)),
      }))
      .filter((u) => u.totalUsd > 0)
      .sort((a, b) => b.totalUsd - a.totalUsd)
      .slice(0, 5);

    const today = new Date().toISOString().slice(0, 10);
    const todayProfits = this.config.botStats?.todayDate === today
      ? Number(this.config.botStats?.todayProfits || 0)
      : 0;

    return {
      totalUsers: users.length,
      activeUsersCount,
      usersWithBalanceCount,
      totalRub: Number(totalRub.toFixed(2)),
      totalUsdDirect: Number(totalUsdDirect.toFixed(2)),
      totalLiabilityUsd: Number(totalLiabilityUsd.toFixed(2)),
      totalDepositsRub: Number(totalDepositsRub.toFixed(2)),
      totalProfitsRub: Number(this.config.botStats?.totalProfits || 0),
      todayProfitsRub: Number(todayProfits.toFixed(2)),
      rubPerUsd: rubRate,
      topUsers,
    };
  }

  getServiceOrdersSummary(filter = "all", limit = 10) {
    const txs = this.transactions || [];
    const matchFilter = (tx) => {
      const type = String(tx.type || "").toLowerCase();
      const svc = String(tx.serviceKey || tx.details?.service || "").toLowerCase();
      const isOrder =
        type.includes("wa_ready") ||
        type.includes("tg_ready") ||
        type.includes("smm") ||
        type.includes("social_boost") ||
        type.includes("purchase") ||
        type.includes("order") ||
        svc === "whatsapp_ready" ||
        svc === "telegram_ready" ||
        svc === "social_boost";
      if (filter === "all") return isOrder;
      if (filter === "wa" || filter === "whatsapp_ready") {
        return type.includes("wa_ready") || svc === "whatsapp_ready" || svc === "wa" || tx.serviceCode === "wa";
      }
      if (filter === "tg" || filter === "telegram_ready") {
        return type.includes("tg_ready") || svc === "telegram_ready" || svc === "tg" || tx.serviceCode === "tg";
      }
      if (filter === "smm" || filter === "social_boost") {
        return type.includes("smm") || type.includes("social_boost") || svc === "social_boost";
      }
      return isOrder;
    };

    const filtered = txs.filter(matchFilter);
    let completed = 0;
    let pending = 0;
    let cancelled = 0;
    let failed = 0;
    let volumeRub = 0;

    for (const tx of filtered) {
      const st = String(tx.status || "completed").toLowerCase();
      const amt = Number(tx.amount || 0);
      if (st.includes("pend") || st.includes("wait")) pending += 1;
      else if (st.includes("cancel") || st.includes("refund")) cancelled += 1;
      else if (st.includes("fail") || st.includes("err")) failed += 1;
      else {
        completed += 1;
        volumeRub += amt;
      }
    }

    return {
      total: filtered.length,
      completed,
      pending,
      cancelled,
      failed,
      volumeRub: Number(volumeRub.toFixed(2)),
      recent: filtered.slice(-limit).reverse(),
    };
  }

  banUser(userId, reason = "") {
    return this.updateUser(userId, {
      isBanned: true,
      bannedAt: new Date().toISOString(),
      banReason: String(reason || "").trim(),
    });
  }

  unbanUser(userId) {
    return this.updateUser(userId, {
      isBanned: false,
      bannedAt: null,
      banReason: "",
    });
  }

  recordWebhookAttempt(entry = {}) {
    if (!Array.isArray(this.config.webhookAttempts)) {
      this.config.webhookAttempts = [];
    }
    this.config.webhookAttempts.push({
      at: new Date().toISOString(),
      path: String(entry.path || "/webhook/jeeb"),
      status: Number(entry.status || 200),
      outcome: String(entry.outcome || "unknown"),
      detail: String(entry.detail || "").slice(0, 220),
      preview: String(entry.preview || "").slice(0, 220),
    });
    if (this.config.webhookAttempts.length > 25) {
      this.config.webhookAttempts = this.config.webhookAttempts.slice(-25);
    }
    this.persistAll();
  }

  getWebhookAttempts(limit = 10) {
    const list = Array.isArray(this.config?.webhookAttempts) ? this.config.webhookAttempts : [];
    return list.slice(-limit).reverse();
  }

  searchUsers(query) {
    const q = String(query || "").trim().replace(/^@/, "").toLowerCase();
    if (!q) return [];
    return this.users.filter((u) => {
      const idStr = String(u.userId || "");
      const uname = String(u.username || "").toLowerCase();
      const fname = String(u.firstName || "").toLowerCase();
      return idStr === q || idStr.includes(q) || uname.includes(q) || fname.includes(q);
    });
  }

  findUserByQuery(query) {
    const q = String(query || "").trim().replace(/^@/, "").toLowerCase();
    if (!q) return null;
    if (/^\d+$/.test(q)) {
      return this.findUserById(Number(q)) || null;
    }
    return (
      this.users.find((u) => String(u.username || "").toLowerCase() === q) ||
      this.users.find((u) => String(u.username || "").toLowerCase().includes(q) || String(u.firstName || "").toLowerCase().includes(q)) ||
      null
    );
  }

  isMaintenanceMode() {
    return Boolean(this.config?.maintenanceMode);
  }

  getMaintenanceMessage() {
    return String(this.config?.maintenanceMessage || "Bot stopped update").trim() || "Bot stopped update";
  }

  setMaintenanceMode(enabled, message = null) {
    this.config.maintenanceMode = Boolean(enabled);
    if (message !== null && message !== undefined && String(message).trim()) {
      this.config.maintenanceMessage = String(message).trim();
    } else if (!this.config.maintenanceMessage) {
      this.config.maintenanceMessage = "Bot stopped update";
    }
    this.flushAll();
    return {
      maintenanceMode: this.config.maintenanceMode,
      maintenanceMessage: this.getMaintenanceMessage(),
    };
  }

  toggleMaintenanceMode() {
    return this.setMaintenanceMode(!this.isMaintenanceMode());
  }

  getCustomEmojisConfig() {
    const normalized = normalizeCustomEmojisConfig(this.config?.customEmojis);
    return normalized;
  }

  setCustomEmojisConfig(patch = {}) {
    const current = this.getCustomEmojisConfig();
    const merged = normalizeCustomEmojisConfig({
      ...current,
      ...patch,
      slots: {
        ...(current.slots || {}),
        ...(patch.slots && typeof patch.slots === "object" ? patch.slots : {}),
      },
    });
    this.config.customEmojis = merged;
    setRuntimeCustomEmojisConfig(merged);
    this.flushAll();
    return merged;
  }

  updateCustomEmojiSlot(slotKey, emojiId) {
    return this.setCustomEmojisConfig({
      slots: { [slotKey]: emojiId },
    });
  }

  toggleCustomEmojisEnabled() {
    const current = this.getCustomEmojisConfig();
    return this.setCustomEmojisConfig({ enabled: !current.enabled });
  }

  resetCustomEmojis() {
    const fresh = buildDefaultCustomEmojisConfig();
    fresh.slots = Object.fromEntries(Object.keys(fresh.slots).map((k) => [k, ""]));
    this.config.customEmojis = fresh;
    setRuntimeCustomEmojisConfig(fresh);
    this.flushAll();
    return fresh;
  }
}

module.exports = {
  AppStore,
};
