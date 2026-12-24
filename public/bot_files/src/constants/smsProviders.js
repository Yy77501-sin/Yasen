const SMS_PROVIDERS = {
  server1: {
    key: "server1",
    name: "HeroSMS",
    baseUrl: process.env.HERO_BASE_URL || "https://hero-sms.com/stubs/handler_api.php",
    apiKey: process.env.HERO_SMS_API_KEY || process.env.HERO_API_KEY || "",
    enabled: true,
  },
  server2: {
    key: "server2",
    name: "Grizzly",
    baseUrl: process.env.GRIZZLY_BASE_URL || "https://api.grizzlysms.com/stubs/handler_api.php",
    apiKey: process.env.GRIZZLY_API_KEY || "",
    enabled: true,
  },
  server3: {
    key: "server3",
    name: "SMS-Activate",
    baseUrl: process.env.SMS3_BASE_URL || "https://api.sms-activate.org/stubs/handler_api.php",
    apiKey: process.env.SMS3_API_KEY || "",
    enabled: false,
  },
  server4: {
    key: "server4",
    name: "5SIM",
    baseUrl: process.env.SMS4_BASE_URL || "https://api1.5sim.net/stubs/handler_api.php",
    apiKey: process.env.SMS4_API_KEY || "",
    enabled: false,
  },
};

let appStoreInstance = null;

function setSmsProviderAppStore(store) {
  appStoreInstance = store;
}

function getSmsProvider(providerKey = "server2") {
  const key = String(providerKey || "server2");

  if (appStoreInstance) {
    if (key.startsWith("wa_") && typeof appStoreInstance.getWaReadyProvider === "function") {
      const waProv = appStoreInstance.getWaReadyProvider(key);
      if (waProv) {
        return {
          ...waProv,
          key,
          baseUrl: waProv.baseUrl || "",
          apiKey: waProv.apiKey || "",
          enabled: waProv.enabled !== false,
        };
      }
    }

    if (key.startsWith("tg_") && typeof appStoreInstance.getTgReadyProvider === "function") {
      const tgProv = appStoreInstance.getTgReadyProvider(key);
      if (tgProv) {
        return {
          ...tgProv,
          key,
          baseUrl: tgProv.baseUrl || "",
          apiKey: tgProv.apiKey || "",
          enabled: tgProv.enabled !== false,
        };
      }
    }

    if (typeof appStoreInstance.getSmsProvider === "function") {
      const storeProvider = appStoreInstance.getSmsProvider(key);
      if (storeProvider) {
        const fallback = SMS_PROVIDERS[key] || {};
        return {
          ...fallback,
          ...storeProvider,
          baseUrl: storeProvider.baseUrl || fallback?.baseUrl || "",
          apiKey: storeProvider.apiKey !== undefined ? storeProvider.apiKey : (fallback?.apiKey || ""),
          enabled: storeProvider.enabled !== undefined ? storeProvider.enabled : (fallback?.enabled !== false),
        };
      }
    }

    if (typeof appStoreInstance.getWaReadyProvider === "function") {
      const anyWa = appStoreInstance.getWaReadyProvider(key);
      if (anyWa) return anyWa;
    }
    if (typeof appStoreInstance.getTgReadyProvider === "function") {
      const anyTg = appStoreInstance.getTgReadyProvider(key);
      if (anyTg) return anyTg;
    }
  }

  return SMS_PROVIDERS[key] || SMS_PROVIDERS.server2;
}

module.exports = {
  SMS_PROVIDERS,
  getSmsProvider,
  setSmsProviderAppStore,
};
