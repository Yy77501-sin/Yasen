// Clean provider registry — configured via Render ENV variables or the Owner Admin Panel.
const SMS_PROVIDERS = {};

let appStoreInstance = null;

function setSmsProviderAppStore(store) {
  appStoreInstance = store;
}

function getDefaultWaProviderFromEnv(key) {
  if (key === "wa_wsnumx") {
    const apiKey = String(process.env.WSNUMX_API_KEY || "").trim();
    const baseUrl = String(process.env.WSNUMX_API_URL || "https://wsnumx.com/api").trim().replace(/\/+$/, "");
    if (apiKey) {
      return {
        key: "wa_wsnumx",
        type: "wsnumx",
        name: String(process.env.WSNUMX_NAME || "Server 1").trim(),
        baseUrl,
        apiKey,
        currency: String(process.env.WSNUMX_CURRENCY || "USD").trim().toUpperCase(),
        enabled: true,
      };
    }
  }
  return null;
}

function getSmsProvider(providerKey = "") {
  const key = String(providerKey || "").trim();
  if (!key) return null;

  if (appStoreInstance) {
    if (key.startsWith("wa_") && typeof appStoreInstance.getWaReadyProvider === "function") {
      const waProv = appStoreInstance.getWaReadyProvider(key);
      if (waProv) {
        return {
          ...waProv,
          key,
          baseUrl: waProv.baseUrl || "",
          apiKey: waProv.apiKey || "",
          currency: String(waProv.currency || "USD").trim().toUpperCase(),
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
          currency: String(tgProv.currency || "USD").trim().toUpperCase(),
          enabled: tgProv.enabled !== false,
        };
      }
    }

    if (typeof appStoreInstance.getSmsProvider === "function") {
      const storeProvider = appStoreInstance.getSmsProvider(key);
      if (storeProvider) {
        return {
          ...storeProvider,
          key,
          baseUrl: storeProvider.baseUrl || "",
          apiKey: storeProvider.apiKey || "",
          currency: String(storeProvider.currency || "USD").trim().toUpperCase(),
          enabled: storeProvider.enabled !== false,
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

  if (key.startsWith("tg_")) {
    try {
      const { getTgReadyProvider } = require("./tgReadyProviders");
      const envTg = getTgReadyProvider(key);
      if (envTg) return envTg;
    } catch (_) {}
  }

  if (key.startsWith("wa_")) {
    const envWa = getDefaultWaProviderFromEnv(key);
    if (envWa) return envWa;
  }

  return SMS_PROVIDERS[key] || null;
}

module.exports = {
  SMS_PROVIDERS,
  getSmsProvider,
  setSmsProviderAppStore,
};
