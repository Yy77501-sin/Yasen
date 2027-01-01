// Clean Telegram Ready provider registry (tgstorex + @TGLionAPI_bot).
function buildDefaultTgReadyProviders() {
  const out = {};

  const tgstorexKey = String(process.env.TGSTOREX_API_KEY || "").trim();
  const tgstorexUrl = String(process.env.TGSTOREX_API_V1_URL || "https://tgstorex.com/api/v1").trim();
  const tgstorexCurr = String(process.env.TGSTOREX_CURRENCY || "USD").trim().toUpperCase();
  if (tgstorexKey) {
    out.tg_tgstorex = {
      key: "tg_tgstorex",
      type: "tgstorex",
      name: String(process.env.TGSTOREX_NAME || "Server 1").trim(),
      baseUrl: tgstorexUrl,
      apiUrl: String(process.env.TGSTOREX_API_URL || "https://tgstorex.com/api").trim(),
      apiKey: tgstorexKey,
      currency: tgstorexCurr,
      enabled: true,
    };
  }

  const tglionKey = String(process.env.TGLION_API_KEY || "").trim();
  const tglionUserId = String(process.env.TGLION_USER_ID || process.env.TGLION_YOUR_ID || "").trim();
  const tglionUrl = String(process.env.TGLION_API_URL || "https://tg-lion.net").trim().replace(/^https?:\/\/www\.tg-lion\.net/i, "https://tg-lion.net").replace(/\/+$/, "");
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
  buildDefaultTgReadyProviders,
  getTgReadyProvider,
  getAllTgReadyProviders,
  setTgReadyProviderAppStore,
};
