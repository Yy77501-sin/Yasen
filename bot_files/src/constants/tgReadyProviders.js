// Clean Telegram Ready provider registry — all legacy providers removed.
// Reads strictly from unified STORM_* or explicit TG_READY_PROVIDER_* Render env vars, or AppStore.
function buildDefaultTgReadyProviders() {
  const out = {};
  const stormUrl = String(process.env.STORM_SMS_API_URL || process.env.STORM_API_URL || "").trim();
  const stormKey = String(process.env.STORM_API_KEY || "").trim();
  const stormCurr = String(process.env.STORM_CURRENCY || "USD").trim().toUpperCase();
  if (stormUrl || stormKey) {
    out.tg_storm = {
      key: "tg_storm",
      name: String(process.env.STORM_NAME || "STORM Bot (@vwlbot)").trim(),
      baseUrl: stormUrl,
      apiKey: stormKey,
      currency: stormCurr,
      enabled: Boolean(stormUrl && stormKey),
    };
  }
  const tgstorexKey = String(process.env.TGSTOREX_API_KEY || "").trim();
  const tgstorexUrl = String(process.env.TGSTOREX_API_V1_URL || "https://tgstorex.com/api/v1").trim();
  const tgstorexCurr = String(process.env.TGSTOREX_CURRENCY || "USD").trim().toUpperCase();
  if (tgstorexKey) {
    out.tg_tgstorex = {
      key: "tg_tgstorex",
      type: "tgstorex",
      name: String(process.env.TGSTOREX_NAME || "Server 2").trim(),
      baseUrl: tgstorexUrl,
      apiUrl: String(process.env.TGSTOREX_API_URL || "https://tgstorex.com/api").trim(),
      apiKey: tgstorexKey,
      currency: tgstorexCurr,
      enabled: true,
    };
  }
  return out;
}

const DEFAULT_TG_READY_PROVIDERS = buildDefaultTgReadyProviders();

let appStoreInstance = null;

function setTgReadyProviderAppStore(store) {
  appStoreInstance = store;
}

function getTgReadyProvider(providerKey = "") {
  const key = String(providerKey || "").trim();
  if (!key) return null;
  if (appStoreInstance && typeof appStoreInstance.getTgReadyProvider === "function") {
    const storeProvider = appStoreInstance.getTgReadyProvider(key);
    if (storeProvider) {
      return {
        ...storeProvider,
        baseUrl: storeProvider.baseUrl || "",
        apiKey: storeProvider.apiKey || "",
        currency: String(storeProvider.currency || "USD").trim().toUpperCase(),
        enabled: storeProvider.enabled !== false,
      };
    }
  }
  return DEFAULT_TG_READY_PROVIDERS[key] || null;
}

function getAllTgReadyProviders() {
  if (appStoreInstance && typeof appStoreInstance.getTgReadyProviders === "function") {
    return appStoreInstance.getTgReadyProviders();
  }
  return buildDefaultTgReadyProviders();
}

module.exports = {
  DEFAULT_TG_READY_PROVIDERS,
  getTgReadyProvider,
  getAllTgReadyProviders,
  setTgReadyProviderAppStore,
};
