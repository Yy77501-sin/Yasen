const DEFAULT_TG_READY_PROVIDERS = {
  tg_server1: {
    key: "tg_server1",
    name: process.env.TG_READY_PROVIDER_1_NAME || "موقع أرقام تيليجرام 1",
    baseUrl: process.env.TG_READY_PROVIDER_1_URL || process.env.TG_READY_API_URL || process.env.GRIZZLY_BASE_URL || "https://api.grizzlysms.com/stubs/handler_api.php",
    apiKey: process.env.TG_READY_PROVIDER_1_KEY || process.env.TG_READY_API_KEY || process.env.GRIZZLY_API_KEY || "",
    currency: String(process.env.TG_READY_PROVIDER_1_CURRENCY || process.env.TG_READY_API_CURRENCY || "USD").trim().toUpperCase(),
    enabled: true,
  },
  tg_server2: {
    key: "tg_server2",
    name: process.env.TG_READY_PROVIDER_2_NAME || "موقع أرقام تيليجرام 2",
    baseUrl: process.env.TG_READY_PROVIDER_2_URL || process.env.HERO_BASE_URL || "https://hero-sms.com/stubs/handler_api.php",
    apiKey: process.env.TG_READY_PROVIDER_2_KEY || process.env.HERO_SMS_API_KEY || process.env.HERO_API_KEY || "",
    currency: String(process.env.TG_READY_PROVIDER_2_CURRENCY || "USD").trim().toUpperCase(),
    enabled: true,
  },
  tg_server3: {
    key: "tg_server3",
    name: process.env.TG_READY_PROVIDER_3_NAME || "موقع أرقام تيليجرام 3",
    baseUrl: process.env.TG_READY_PROVIDER_3_URL || process.env.SMS3_BASE_URL || "https://api.sms-activate.org/stubs/handler_api.php",
    apiKey: process.env.TG_READY_PROVIDER_3_KEY || process.env.SMS3_API_KEY || "",
    currency: String(process.env.TG_READY_PROVIDER_3_CURRENCY || "USD").trim().toUpperCase(),
    enabled: Boolean(process.env.TG_READY_PROVIDER_3_KEY || process.env.SMS3_API_KEY),
  },
};

let appStoreInstance = null;

function setTgReadyProviderAppStore(store) {
  appStoreInstance = store;
}

function getTgReadyProvider(providerKey = "tg_server1") {
  const fallback = DEFAULT_TG_READY_PROVIDERS[providerKey] || DEFAULT_TG_READY_PROVIDERS.tg_server1;
  if (appStoreInstance && typeof appStoreInstance.getTgReadyProvider === "function") {
    const storeProvider = appStoreInstance.getTgReadyProvider(providerKey);
    if (storeProvider) {
      return {
        ...fallback,
        ...storeProvider,
        baseUrl: storeProvider.baseUrl || fallback?.baseUrl || "",
        apiKey: storeProvider.apiKey !== undefined ? storeProvider.apiKey : (fallback?.apiKey || ""),
        enabled: storeProvider.enabled !== undefined ? storeProvider.enabled : (fallback?.enabled !== false),
      };
    }
  }
  return fallback;
}

function getAllTgReadyProviders() {
  if (appStoreInstance && typeof appStoreInstance.getTgReadyProviders === "function") {
    return appStoreInstance.getTgReadyProviders();
  }
  return DEFAULT_TG_READY_PROVIDERS;
}

module.exports = {
  DEFAULT_TG_READY_PROVIDERS,
  getTgReadyProvider,
  getAllTgReadyProviders,
  setTgReadyProviderAppStore,
};
