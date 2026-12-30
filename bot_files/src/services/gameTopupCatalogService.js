const fs = require("fs");
const path = require("path");
const axios = require("axios");
const { GAME_TOPUP_CATALOG } = require("../constants/gameTopupCatalog");
const { logBotError } = require("./errorLogger");
const tgstorexService = require("./tgstorexService");

const CACHE_FILE_PATH = path.resolve(__dirname, "..", "..", "data", "game-topup-catalog.json");
const REFRESH_INTERVAL_MS = 10 * 60 * 1000;

let catalogState = null;

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function buildDefaultState() {
  return {
    version: GAME_TOPUP_CATALOG.version,
    currency: GAME_TOPUP_CATALOG.currency,
    updatedAt: new Date().toISOString(),
    providerUpdatedAt: null,
    games: cloneJson(GAME_TOPUP_CATALOG.games),
    categories: cloneJson(GAME_TOPUP_CATALOG.categories),
  };
}

function ensureCacheDir() {
  fs.mkdirSync(path.dirname(CACHE_FILE_PATH), { recursive: true });
}

function saveState(state) {
  ensureCacheDir();
  fs.writeFileSync(CACHE_FILE_PATH, JSON.stringify(state, null, 2), "utf8");
}

function loadState() {
  if (catalogState) return catalogState;
  try {
    if (fs.existsSync(CACHE_FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(CACHE_FILE_PATH, "utf8"));
      if (parsed && Array.isArray(parsed.games) && Array.isArray(parsed.categories)) {
        catalogState = parsed;
        return catalogState;
      }
    }
  } catch (error) {
    logBotError("gameTopupCatalog.loadState", error);
  }

  catalogState = buildDefaultState();
  saveState(catalogState);
  return catalogState;
}

function mapTgstorexCategory(svc) {
  const cat = String(svc?.category || "").toLowerCase();
  const hay = `${svc?.slug || ""} ${svc?.name || ""} ${svc?.name_ar || ""}`.toLowerCase();
  if (cat === "apps" || /(bigo|tiktok|likee|yalla|tango|chamet|imo|poppo|mico)/i.test(hay)) return "social_live";
  if (cat === "cards" || /(card|gift|itunes|apple|google|steam|playstation|xbox|razer|netflix|بطاق)/i.test(hay)) return "platform_anime";
  if (/(mobile.?legends|genshin|clash|honkai|lords|wild.?rift|honor)/i.test(hay)) return "moba_rpg";
  if (/(fifa|efootball|roblox|minecraft|brawl|8.?ball|fc.?mobile)/i.test(hay)) return "sports_casual";
  if (/(ludo|domino|jawaker|card|poker|tarneeb)/i.test(hay)) return "board_misc";
  return "shooters";
}

function inferEmoji(svc, categoryKey) {
  const hay = `${svc?.slug || ""} ${svc?.name || ""}`.toLowerCase();
  if (hay.includes("pubg")) return "🔫";
  if (hay.includes("free")) return "🔥";
  if (hay.includes("mobile-legends") || hay.includes("mobile legends")) return "⚔️";
  if (hay.includes("genshin")) return "🪄";
  if (hay.includes("tiktok")) return "🎵";
  if (hay.includes("bigo")) return "🎙️";
  if (hay.includes("roblox")) return "🧱";
  if (hay.includes("yalla")) return "🎲";
  if (categoryKey === "social_live") return "📱";
  if (categoryKey === "platform_anime") return "🎁";
  return "🎮";
}

function applyLiveTgstorexCatalog(baseState, liveServices = [], marginPercent = 25) {
  if (!Array.isArray(liveServices) || liveServices.length === 0) return baseState;
  const marginMult = 1 + Math.max(0, Number(marginPercent || 0)) / 100;
  const baseGames = cloneJson(GAME_TOPUP_CATALOG.games);
  const bySlugOrName = new Map();
  for (const svc of liveServices) {
    if (!svc?.packages?.length) continue;
    const keySlug = String(svc.slug || svc.code || svc.id || "").toLowerCase();
    if (keySlug) bySlugOrName.set(keySlug, svc);
  }

  const matchedServiceIds = new Set();
  const updatedGames = baseGames.map((g) => {
    const cleanKey = g.key.replace(/_/g, " ").toLowerCase();
    const enName = String(g.name_en || "").toLowerCase();
    const match = liveServices.find((svc) => {
      if (!svc?.packages?.length) return false;
      const hay = `${svc.slug || ""} ${svc.name || ""} ${svc.name_ar || ""}`.toLowerCase().replace(/[-_]+/g, " ");
      return hay.includes(cleanKey) || (enName && hay.includes(enName));
    });
    if (!match) return g;
    matchedServiceIds.add(String(match.id));
    const pkgs = match.packages
      .filter((p) => Number(p.priceUsd) > 0)
      .slice(0, 20)
      .map((p) => {
        const finalUsd = Math.ceil(Number(p.priceUsd) * marginMult * 100 - 1e-9) / 100;
        const firstField = Array.isArray(p.requiredFields) && p.requiredFields[0] ? p.requiredFields[0] : null;
        return {
          providerPackageId: Number(p.id),
          units_ar: p.name_ar || p.name,
          units_en: p.name || p.name_ar,
          priceRub: finalUsd,
          supplierUsd: Number(p.priceUsd),
          requiredFields: p.requiredFields || [],
          qntAllow: Boolean(p.qntAllow),
          idLabelAr: firstField?.ar_name || g.idLabelAr,
          idLabelEn: firstField?.en_name || g.idLabelEn,
        };
      });
    if (!pkgs.length) return g;
    return {
      ...g,
      providerServiceId: String(match.id),
      providerSlug: match.slug,
      packages: pkgs,
    };
  });

  // Append any additional live services from tgstorex not in static defaults
  for (const svc of liveServices) {
    if (matchedServiceIds.has(String(svc.id)) || !svc?.packages?.length) continue;
    const pkgs = svc.packages
      .filter((p) => Number(p.priceUsd) > 0)
      .slice(0, 20)
      .map((p) => {
        const finalUsd = Math.ceil(Number(p.priceUsd) * marginMult * 100 - 1e-9) / 100;
        return {
          providerPackageId: Number(p.id),
          units_ar: p.name_ar || p.name,
          units_en: p.name || p.name_ar,
          priceRub: finalUsd,
          supplierUsd: Number(p.priceUsd),
          requiredFields: p.requiredFields || [],
          qntAllow: Boolean(p.qntAllow),
        };
      });
    if (!pkgs.length) continue;
    const catKey = mapTgstorexCategory(svc);
    const firstPkgField = pkgs[0]?.requiredFields?.[0];
    updatedGames.push({
      key: String(svc.slug || `tgx_${svc.id}`).replace(/[^a-z0-9_]+/gi, "_").toLowerCase(),
      categoryKey: catKey,
      emoji: inferEmoji(svc, catKey),
      name_ar: svc.name_ar || svc.name,
      name_en: svc.name || svc.name_ar,
      idLabelAr: firstPkgField?.ar_name || "ID",
      idLabelEn: firstPkgField?.en_name || "Player ID",
      packages: pkgs,
      custom: null,
      providerServiceId: String(svc.id),
      providerSlug: svc.slug,
      isLive: true,
    });
  }

  return {
    ...baseState,
    games: updatedGames,
    providerUpdatedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function normalizeProviderOverrides(data) {
  if (!data || typeof data !== "object") return null;
  if (data.games && typeof data.games === "object") return data.games;
  if (Array.isArray(data.games)) {
    const map = {};
    data.games.forEach((entry) => {
      if (entry && entry.key) {
        map[String(entry.key)] = entry;
      }
    });
    return map;
  }
  return null;
}

function applyGameOverride(baseGame, overrideGame) {
  if (!overrideGame || typeof overrideGame !== "object") return baseGame;
  const updated = { ...baseGame };

  if (Array.isArray(overrideGame.packages) && overrideGame.packages.length) {
    updated.packages = baseGame.packages.map((pkg, index) => {
      const overridePkg = overrideGame.packages[index];
      if (!overridePkg || typeof overridePkg !== "object") return pkg;
      const nextPrice = Number(overridePkg.priceRub);
      return {
        ...pkg,
        ...(overridePkg.units_ar ? { units_ar: String(overridePkg.units_ar) } : {}),
        ...(overridePkg.units_en ? { units_en: String(overridePkg.units_en) } : {}),
        ...(Number.isFinite(nextPrice) && nextPrice > 0 ? { priceRub: Number(nextPrice) } : {}),
      };
    });
  }

  if (overrideGame.custom && typeof overrideGame.custom === "object") {
    const customPrice = Number(overrideGame.custom.unitPriceRub);
    const customMin = Number(overrideGame.custom.min);
    const customMax = Number(overrideGame.custom.max);
    updated.custom = {
      ...baseGame.custom,
      ...(overrideGame.custom.unitLabelAr ? { unitLabelAr: String(overrideGame.custom.unitLabelAr) } : {}),
      ...(overrideGame.custom.unitLabelEn ? { unitLabelEn: String(overrideGame.custom.unitLabelEn) } : {}),
      ...(Number.isFinite(customPrice) && customPrice > 0 ? { unitPriceRub: customPrice } : {}),
      ...(Number.isFinite(customMin) && customMin > 0 ? { min: customMin } : {}),
      ...(Number.isFinite(customMax) && customMax > 0 ? { max: customMax } : {}),
    };
  }

  if (overrideGame.providerServiceId) {
    updated.providerServiceId = String(overrideGame.providerServiceId);
  }

  return updated;
}

async function fetchProviderCatalogOverrides() {
  const apiUrl = String(process.env.GAME_TOPUP_API_URL || "").trim();
  const apiKey = String(process.env.GAME_TOPUP_API_KEY || "").trim();
  if (!apiUrl || !apiKey) return null;

  try {
    const response = await axios.get(apiUrl, {
      timeout: 20000,
      params: {
        key: apiKey,
        action: "game_catalog",
      },
    });
    return normalizeProviderOverrides(response.data);
  } catch (error) {
    logBotError("gameTopupCatalog.fetchProviderCatalogOverrides", error);
    return null;
  }
}

async function maybeRefreshGameTopupCatalog(force = false) {
  const state = loadState();
  const lastProviderUpdate = state.providerUpdatedAt ? new Date(state.providerUpdatedAt).getTime() : 0;
  const cacheFresh = !force && Number.isFinite(lastProviderUpdate) && Date.now() - lastProviderUpdate < REFRESH_INTERVAL_MS;

  if (tgstorexService.isTgstorexConfigured()) {
    if (cacheFresh && state.games.some((g) => g.providerServiceId)) {
      return state;
    }
    try {
      const liveRes = await tgstorexService.fetchTopupServices({ forceRefresh: Boolean(force) });
      if (liveRes.ok && Array.isArray(liveRes.services) && liveRes.services.length > 0) {
        const marginPct = tgstorexService.getBaseConfig().marginPercent;
        const merged = applyLiveTgstorexCatalog(state, liveRes.services, marginPct);
        catalogState = merged;
        saveState(merged);
        return merged;
      }
    } catch (err) {
      logBotError("gameTopupCatalog.tgstorexRefresh", err);
    }
  }

  const apiUrl = String(process.env.GAME_TOPUP_API_URL || "").trim();
  const apiKey = String(process.env.GAME_TOPUP_API_KEY || "").trim();
  if (!apiUrl || !apiKey) return state;

  if (cacheFresh) return state;

  const overrides = await fetchProviderCatalogOverrides();
  if (!overrides) return state;

  const merged = {
    ...state,
    games: state.games.map((game) => applyGameOverride(game, overrides[String(game.key)])),
    providerUpdatedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  catalogState = merged;
  saveState(merged);
  return merged;
}

async function getGameTopupCatalog() {
  await maybeRefreshGameTopupCatalog(false);
  return loadState();
}

function getGameByKey(catalog, gameKey) {
  return catalog.games.find((item) => item.key === String(gameKey)) || null;
}

function getCategoryByKey(catalog, categoryKey) {
  return catalog.categories.find((item) => item.key === String(categoryKey)) || null;
}

function getGamesByCategory(catalog, categoryKey) {
  return catalog.games.filter((item) => item.categoryKey === String(categoryKey));
}

module.exports = {
  getGameTopupCatalog,
  maybeRefreshGameTopupCatalog,
  getGameByKey,
  getCategoryByKey,
  getGamesByCategory,
};
