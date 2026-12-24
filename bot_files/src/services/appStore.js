const crypto = require("crypto");
const {
  ADMIN_ID,
  USERS_DB_PATH,
  CONFIG_DB_PATH,
  TRANSACTIONS_DB_PATH,
  STORE_DB_PATH,
} = require("../config");
const { loadData, saveData } = require("./jsonStorage");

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
      smsProviders: {
        server1: {
          key: "server1",
          name: "السيرفر 1 (HeroSMS)",
          baseUrl: process.env.HERO_BASE_URL || "https://hero-sms.com/stubs/handler_api.php",
          apiKey: process.env.HERO_SMS_API_KEY || process.env.HERO_API_KEY || "",
          enabled: true,
        },
        server2: {
          key: "server2",
          name: "السيرفر 2 (Grizzly)",
          baseUrl: process.env.GRIZZLY_BASE_URL || "https://api.grizzlysms.com/stubs/handler_api.php",
          apiKey: process.env.GRIZZLY_API_KEY || "",
          enabled: true,
        },
        server3: {
          key: "server3",
          name: "السيرفر 3 (SMS-Activate)",
          baseUrl: process.env.SMS3_BASE_URL || "https://api.sms-activate.org/stubs/handler_api.php",
          apiKey: process.env.SMS3_API_KEY || "",
          enabled: false,
        },
        server4: {
          key: "server4",
          name: "السيرفر 4 (5SIM)",
          baseUrl: process.env.SMS4_BASE_URL || "https://api1.5sim.net/stubs/handler_api.php",
          apiKey: process.env.SMS4_API_KEY || "",
          enabled: false,
        },
      },
      smmProviders: [
        ...(process.env.SMM_API_URL
          ? [
              {
                id: "default_smm",
                name: "SMM Main Provider",
                url: process.env.SMM_API_URL,
                key: process.env.SMM_API_KEY || "",
                enabled: true,
              },
            ]
          : []),
      ],
      tgReadyProviders: {
        tg_server1: {
          key: "tg_server1",
          name: process.env.TG_READY_PROVIDER_1_NAME || "تيليجرام 1 (Grizzly)",
          baseUrl: process.env.TG_READY_PROVIDER_1_URL || process.env.TG_READY_API_URL || process.env.GRIZZLY_BASE_URL || "https://api.grizzlysms.com/stubs/handler_api.php",
          apiKey: process.env.TG_READY_PROVIDER_1_KEY || process.env.TG_READY_API_KEY || process.env.GRIZZLY_API_KEY || "",
          currency: String(process.env.TG_READY_PROVIDER_1_CURRENCY || process.env.TG_READY_API_CURRENCY || "USD").trim().toUpperCase(),
          enabled: true,
        },
        tg_server2: {
          key: "tg_server2",
          name: process.env.TG_READY_PROVIDER_2_NAME || "تيليجرام 2 (HeroSMS)",
          baseUrl: process.env.TG_READY_PROVIDER_2_URL || process.env.HERO_BASE_URL || "https://hero-sms.com/stubs/handler_api.php",
          apiKey: process.env.TG_READY_PROVIDER_2_KEY || process.env.HERO_SMS_API_KEY || process.env.HERO_API_KEY || "",
          currency: String(process.env.TG_READY_PROVIDER_2_CURRENCY || "USD").trim().toUpperCase(),
          enabled: true,
        },
        ...(process.env.TG_READY_PROVIDER_3_KEY || process.env.TG_READY_PROVIDER_3_URL
          ? {
              tg_server3: {
                key: "tg_server3",
                name: process.env.TG_READY_PROVIDER_3_NAME || "تيليجرام 3",
                baseUrl: process.env.TG_READY_PROVIDER_3_URL || "",
                apiKey: process.env.TG_READY_PROVIDER_3_KEY || "",
                currency: String(process.env.TG_READY_PROVIDER_3_CURRENCY || "USD").trim().toUpperCase(),
                enabled: Boolean(process.env.TG_READY_PROVIDER_3_KEY),
              },
            }
          : {}),
      },
      waReadyProviders: {
        wa_server1: {
          key: "wa_server1",
          name: process.env.WA_READY_PROVIDER_1_NAME || "واتساب 1 (HeroSMS)",
          baseUrl: process.env.WA_READY_PROVIDER_1_URL || process.env.WA_READY_API_URL || process.env.HERO_BASE_URL || "https://hero-sms.com/stubs/handler_api.php",
          apiKey: process.env.WA_READY_PROVIDER_1_KEY || process.env.WA_READY_API_KEY || process.env.HERO_SMS_API_KEY || process.env.HERO_API_KEY || "",
          currency: String(process.env.WA_READY_PROVIDER_1_CURRENCY || process.env.WA_READY_API_CURRENCY || "USD").trim().toUpperCase(),
          enabled: true,
        },
        wa_server2: {
          key: "wa_server2",
          name: process.env.WA_READY_PROVIDER_2_NAME || "واتساب 2 (Grizzly)",
          baseUrl: process.env.WA_READY_PROVIDER_2_URL || process.env.GRIZZLY_BASE_URL || "https://api.grizzlysms.com/stubs/handler_api.php",
          apiKey: process.env.WA_READY_PROVIDER_2_KEY || process.env.GRIZZLY_API_KEY || "",
          currency: String(process.env.WA_READY_PROVIDER_2_CURRENCY || "USD").trim().toUpperCase(),
          enabled: true,
        },
        ...(process.env.WA_READY_PROVIDER_3_KEY || process.env.WA_READY_PROVIDER_3_URL
          ? {
              wa_server3: {
                key: "wa_server3",
                name: process.env.WA_READY_PROVIDER_3_NAME || "واتساب 3",
                baseUrl: process.env.WA_READY_PROVIDER_3_URL || "",
                apiKey: process.env.WA_READY_PROVIDER_3_KEY || "",
                currency: String(process.env.WA_READY_PROVIDER_3_CURRENCY || "USD").trim().toUpperCase(),
                enabled: Boolean(process.env.WA_READY_PROVIDER_3_KEY),
              },
            }
          : {}),
      },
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
          exchangeRateRubPerUsd: Number(process.env.USD_TO_RUB_RATE || 30),
          maintenanceMessage: "",
        },
      },
    };
  }

  mergeEnvReadyProvider(defaultsMap, loadedMap, key, envVars) {
    const def = defaultsMap[key];
    const saved = loadedMap?.[key] || {};
    if (!def) return saved;
    const hasExplicitEnvKey = Boolean(String(envVars.key || "").trim());
    const hasExplicitEnvUrl = Boolean(String(envVars.url || "").trim());
    const hasExplicitEnvName = Boolean(String(envVars.name || "").trim());
    const hasExplicitEnvCurr = Boolean(String(envVars.currency || "").trim());
    return {
      ...def,
      ...saved,
      key,
      name: hasExplicitEnvName ? String(envVars.name).trim() : (saved.name || def.name),
      baseUrl: hasExplicitEnvUrl ? String(envVars.url).trim() : (saved.baseUrl || def.baseUrl),
      apiKey: hasExplicitEnvKey ? String(envVars.key).trim() : (saved.apiKey || def.apiKey || ""),
      currency: hasExplicitEnvCurr ? String(envVars.currency).trim().toUpperCase() : String(saved.currency || def.currency || "USD").toUpperCase(),
      enabled: saved.enabled !== undefined ? saved.enabled : (hasExplicitEnvKey ? true : def.enabled),
    };
  }

  loadAll() {
    const legacyStore = loadData(STORE_DB_PATH, null);
    this.users = loadData(USERS_DB_PATH, legacyStore?.users || []).map((user) => this.normalizeUser(user));
    const defaults = this.getDefaultConfig();
    const loaded = loadData(
      CONFIG_DB_PATH,
      legacyStore ? { services: legacyStore.services, botStats: legacyStore.botStats } : defaults
    ) || {};

    const mergedTgProviders = {
      ...defaults.tgReadyProviders,
      ...(loaded.tgReadyProviders || {}),
      tg_server1: this.mergeEnvReadyProvider(defaults.tgReadyProviders, loaded.tgReadyProviders, "tg_server1", {
        name: process.env.TG_READY_PROVIDER_1_NAME,
        url: process.env.TG_READY_PROVIDER_1_URL || process.env.TG_READY_API_URL,
        key: process.env.TG_READY_PROVIDER_1_KEY || process.env.TG_READY_API_KEY,
        currency: process.env.TG_READY_PROVIDER_1_CURRENCY || process.env.TG_READY_API_CURRENCY,
      }),
      tg_server2: this.mergeEnvReadyProvider(defaults.tgReadyProviders, loaded.tgReadyProviders, "tg_server2", {
        name: process.env.TG_READY_PROVIDER_2_NAME,
        url: process.env.TG_READY_PROVIDER_2_URL,
        key: process.env.TG_READY_PROVIDER_2_KEY,
        currency: process.env.TG_READY_PROVIDER_2_CURRENCY,
      }),
    };
    if (defaults.tgReadyProviders.tg_server3) {
      mergedTgProviders.tg_server3 = this.mergeEnvReadyProvider(defaults.tgReadyProviders, loaded.tgReadyProviders, "tg_server3", {
        name: process.env.TG_READY_PROVIDER_3_NAME,
        url: process.env.TG_READY_PROVIDER_3_URL,
        key: process.env.TG_READY_PROVIDER_3_KEY,
        currency: process.env.TG_READY_PROVIDER_3_CURRENCY,
      });
    }

    const mergedWaProviders = {
      ...defaults.waReadyProviders,
      ...(loaded.waReadyProviders || {}),
      wa_server1: this.mergeEnvReadyProvider(defaults.waReadyProviders, loaded.waReadyProviders, "wa_server1", {
        name: process.env.WA_READY_PROVIDER_1_NAME,
        url: process.env.WA_READY_PROVIDER_1_URL || process.env.WA_READY_API_URL,
        key: process.env.WA_READY_PROVIDER_1_KEY || process.env.WA_READY_API_KEY,
        currency: process.env.WA_READY_PROVIDER_1_CURRENCY || process.env.WA_READY_API_CURRENCY,
      }),
      wa_server2: this.mergeEnvReadyProvider(defaults.waReadyProviders, loaded.waReadyProviders, "wa_server2", {
        name: process.env.WA_READY_PROVIDER_2_NAME,
        url: process.env.WA_READY_PROVIDER_2_URL,
        key: process.env.WA_READY_PROVIDER_2_KEY,
        currency: process.env.WA_READY_PROVIDER_2_CURRENCY,
      }),
    };
    if (defaults.waReadyProviders.wa_server3) {
      mergedWaProviders.wa_server3 = this.mergeEnvReadyProvider(defaults.waReadyProviders, loaded.waReadyProviders, "wa_server3", {
        name: process.env.WA_READY_PROVIDER_3_NAME,
        url: process.env.WA_READY_PROVIDER_3_URL,
        key: process.env.WA_READY_PROVIDER_3_KEY,
        currency: process.env.WA_READY_PROVIDER_3_CURRENCY,
      });
    }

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
      smsProviders: {
        ...defaults.smsProviders,
        ...(loaded.smsProviders || {}),
      },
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
          ...(loaded.serviceSettings?.social_boost || {}),
        },
      },
      smmProviders: Array.isArray(loaded.smmProviders) && loaded.smmProviders.length > 0
        ? loaded.smmProviders
        : defaults.smmProviders,
    };
    this.transactions = loadData(TRANSACTIONS_DB_PATH, legacyStore?.transactions || []);
    this.persistAll();
  }

  persistAll() {
    saveData(USERS_DB_PATH, this.users);
    saveData(CONFIG_DB_PATH, this.config);
    saveData(TRANSACTIONS_DB_PATH, this.transactions);
  }

  normalizeUser(user) {
    return {
      userId: Number(user.userId),
      username: user.username || "",
      firstName: user.firstName || "",
      balance: Number(user.balance || 0),
      usdBalance: Number(user.usdBalance || 0),
      totalDeposits: Number(user.totalDeposits || 0),
      currency: "RUB",
      displayCurrency: ["USD", "SAR", "YER", "EGP", "RUB"].includes(String(user.displayCurrency || "").toUpperCase())
        ? String(user.displayCurrency).toUpperCase()
        : "USD",
      level: user.level || "Newbie",
      language: user.language || "ar",
      role: user.role || (Number(user.userId) === ADMIN_ID ? "admin" : "user"),
      isActive: user.isActive !== false,
      isVerified: Boolean(user.isVerified),
      transactionsCount: Number(user.transactionsCount || 0),
      invitedBy: user.invitedBy || null,
      referralRewarded: Boolean(user.referralRewarded),
      referralCommissionCount: Number(user.referralCommissionCount || 0),
      notifyPromotions: user.notifyPromotions !== false,
      redeemedGiftCodes: Array.isArray(user.redeemedGiftCodes) ? user.redeemedGiftCodes : [],
      apiKey: typeof user.apiKey === "string" ? user.apiKey : "",
      lastSeenAt: user.lastSeenAt || new Date().toISOString(),
      createdAt: user.createdAt || new Date().toISOString(),
    };
  }

  setUserDisplayCurrency(userId, currencyCode) {
    const allowed = ["USD", "SAR", "YER", "EGP", "RUB"];
    const nextCode = String(currencyCode || "USD").trim().toUpperCase();
    const safeCode = allowed.includes(nextCode) ? nextCode : "USD";
    return this.updateUser(userId, { displayCurrency: safeCode });
  }

  getUsers() {
    return this.users;
  }

  findUserById(userId) {
    return this.users.find((user) => user.userId === Number(userId));
  }

  createUser(telegramUser, invitedBy = null) {
    const user = this.normalizeUser({
      userId: telegramUser.id,
      username: telegramUser.username || "",
      firstName: telegramUser.first_name || "",
      invitedBy,
    });

    this.users.push(user);
    this.persistAll();
    return user;
  }

  getOrCreateUser(telegramUser, options = {}) {
    const invitedBy = options.invitedBy ? Number(options.invitedBy) : null;
    const existing = this.findUserById(telegramUser.id);

    if (existing) {
      return this.updateUser(existing.userId, {
        username: telegramUser.username || existing.username,
        firstName: telegramUser.first_name || existing.firstName,
        invitedBy: existing.invitedBy || invitedBy || null,
        lastSeenAt: new Date().toISOString(),
        isActive: true,
      });
    }

    return this.createUser(telegramUser, invitedBy);
  }

  updateUser(userId, updates) {
    const index = this.users.findIndex((user) => user.userId === Number(userId));
    if (index === -1) {
      return null;
    }

    this.users[index] = this.normalizeUser({
      ...this.users[index],
      ...updates,
    });
    this.persistAll();
    return this.users[index];
  }

  ensureUserApiKey(userId, regenerate = false) {
    const user = this.findUserById(userId);
    if (!user) {
      return null;
    }

    if (user.apiKey && !regenerate) {
      return user.apiKey;
    }

    const newKey = `vx_${crypto.randomBytes(20).toString("hex")}`;
    user.apiKey = newKey;
    user.lastSeenAt = new Date().toISOString();
    this.persistAll();
    return newKey;
  }

  findUserByApiKey(apiKey) {
    const target = String(apiKey || "").trim();
    if (!target) return null;
    return this.users.find((user) => user.apiKey && user.apiKey === target) || null;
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

  incrementTransactions(userId) {
    const user = this.findUserById(userId);
    if (!user) {
      return null;
    }

    user.transactionsCount += 1;
    this.persistAll();
    return user;
  }

  addTransaction(entry) {
    this.transactions.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: new Date().toISOString(),
      ...entry,
    });
    this.persistAll();
    return this.transactions[this.transactions.length - 1];
  }

  getRecentTransactionsForUser(userId, limit = 5) {
    return this.transactions
      .filter((tx) => Number(tx.userId) === Number(userId) || Number(tx.targetUserId) === Number(userId))
      .slice(-limit)
      .reverse();
  }

  getLatestTransactionByActivationId(activationId) {
    return [...this.transactions]
      .reverse()
      .find((tx) => String(tx.activationId || "") === String(activationId || ""));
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

  incrementRequestCount() {
    this.config.botStats.totalRequests += 1;
    this.persistAll();
  }

  addProfit(amount) {
    const normalized = Number(amount || 0);
    const today = new Date().toISOString().slice(0, 10);

    if (this.config.botStats.todayDate !== today) {
      this.config.botStats.todayDate = today;
      this.config.botStats.todayProfits = 0;
    }

    this.config.botStats.totalProfits = Number((this.config.botStats.totalProfits + normalized).toFixed(2));
    this.config.botStats.todayProfits = Number((this.config.botStats.todayProfits + normalized).toFixed(2));
    this.persistAll();
  }

  getPublicStats() {
    return {
      totalUsers: this.users.length,
      totalTransactions: this.transactions.length,
      activeServices: Object.values(this.config.services).filter((service) => service.enabled).length,
    };
  }

  getDetailedStats() {
    const usage = {};

    for (const tx of this.transactions) {
      if (tx.serviceKey) {
        usage[tx.serviceKey] = (usage[tx.serviceKey] || 0) + 1;
      }
    }

    const mostUsedServiceKey = Object.keys(usage).sort((a, b) => usage[b] - usage[a])[0] || null;
    return {
      totalUsers: this.users.length,
      totalRequests: this.config.botStats.totalRequests,
      mostUsedServiceKey,
    };
  }

  getEarningsStats() {
    return {
      totalProfits: this.config.botStats.totalProfits,
      todayProfits: this.config.botStats.todayProfits,
      totalTransactions: this.transactions.length,
    };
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
    const newProvider = {
      id: `smm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: String(name || "SMM Provider").trim(),
      url: String(url || "").trim(),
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
    providers[index] = {
      ...providers[index],
      ...updates,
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
      baseUrl: String(baseUrl || "https://api.grizzlysms.com/stubs/handler_api.php").trim(),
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
      baseUrl: String(baseUrl || "https://hero-sms.com/stubs/handler_api.php").trim(),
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
      if (filter === "all") return true;
      const type = String(tx.type || "").toLowerCase();
      const svc = String(tx.serviceKey || tx.details?.service || "").toLowerCase();
      if (filter === "wa" || filter === "whatsapp_ready") {
        return type.includes("wa_ready") || svc === "whatsapp_ready" || svc === "wa" || tx.serviceCode === "wa";
      }
      if (filter === "tg" || filter === "telegram_ready") {
        return type.includes("tg_ready") || svc === "telegram_ready" || svc === "tg" || tx.serviceCode === "tg";
      }
      if (filter === "smm" || filter === "social_boost") {
        return type.includes("smm") || type.includes("social_boost") || svc === "social_boost";
      }
      return true;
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

  findUserByQuery(query) {
    const q = String(query || "").trim().replace(/^@/, "").toLowerCase();
    if (!q) return null;
    if (/^\d+$/.test(q)) {
      return this.findUserById(Number(q)) || null;
    }
    return this.users.find((u) => String(u.username || "").toLowerCase() === q) || null;
  }
}

module.exports = {
  AppStore,
};
