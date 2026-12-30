const axios = require("axios");
const { logBotError } = require("./errorLogger");
const tgstorexService = require("./tgstorexService");

function isProviderConfigured() {
  return Boolean(
    tgstorexService.isTgstorexConfigured() ||
      (String(process.env.GAME_TOPUP_API_URL || "").trim() && String(process.env.GAME_TOPUP_API_KEY || "").trim())
  );
}

async function executeGameTopupOrder({ game, playerId, zoneId = "", packageItem = null, quantity = null, parameters = null, idempotencyKey = "" }) {
  // Primary unified provider: tgstorex.com (when TGSTOREX_API_KEY is configured on Render)
  if (tgstorexService.isTgstorexConfigured()) {
    const pkgName = packageItem ? String(packageItem.units_en || packageItem.units_ar || "") : "";
    const qty = packageItem ? 1 : Math.max(1, Number(quantity || 1));
    const res = await tgstorexService.buyGameTopupOrder({
      packageId: Number(packageItem?.providerPackageId || 0),
      parameters: parameters || packageItem?.parameters || null,
      serviceId: String(game?.providerServiceId || game?.key || ""),
      gameKey: String(game?.key || ""),
      playerId: String(playerId || ""),
      zoneId: String(zoneId || ""),
      packageName: pkgName,
      quantity: qty,
      idempotencyKey: idempotencyKey || tgstorexService.makeIdempotencyKey("ts_gt"),
    });
    if (res.ok && res.orderId) {
      return {
        success: true,
        orderId: String(res.orderId),
        provider: "remote",
        status: res.status || "processing",
        costUsd: Number(res.costUsd || 0),
        idempotencyKey: res.idempotencyKey,
      };
    }
    return {
      success: false,
      error: tgstorexService.sanitizeTgstorexPublicError(res.message, "provider_error"),
      code: res.code || "PROVIDER_ERROR",
      idempotencyKey: res.idempotencyKey,
    };
  }

  // Fallback legacy GAME_TOPUP_API_URL if explicitly configured
  const apiUrl = String(process.env.GAME_TOPUP_API_URL || "").trim();
  const apiKey = String(process.env.GAME_TOPUP_API_KEY || "").trim();

  if (!apiUrl || !apiKey) {
    return {
      success: false,
      error: "الخدمة غير متاحة مؤقتاً حالياً، لم يتم خصم أي مبلغ.",
      code: "MISSING_CONFIG",
    };
  }

  const payload = {
    key: apiKey,
    action: "add",
    service: String(game.providerServiceId || game.key),
    player_id: String(playerId || ""),
    ...(zoneId ? { zone_id: String(zoneId) } : {}),
    ...(idempotencyKey ? { client_order_id: String(idempotencyKey) } : {}),
  };

  if (packageItem) {
    payload.package_name = String(packageItem.units_en || packageItem.units_ar || "");
    payload.quantity = 1;
  } else {
    payload.quantity = Number(quantity || 0);
  }

  try {
    const postBody = new URLSearchParams();
    Object.entries(payload).forEach(([key, value]) => postBody.append(key, String(value)));

    const response = await axios.post(apiUrl, postBody.toString(), {
      timeout: 20000,
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        ...(idempotencyKey ? { "Idempotency-Key": String(idempotencyKey) } : {}),
      },
    });
    const data = response?.data;
    if (data && (data.order || data.id)) {
      return {
        success: true,
        orderId: String(data.order || data.id),
        provider: "remote",
        status: "created",
      };
    }
    if (data && data.error) {
      return {
        success: false,
        error: tgstorexService.sanitizeTgstorexPublicError(data.error, "تعذر تنفيذ الطلب حالياً."),
      };
    }
  } catch (error) {
    logBotError("gameTopupProvider.execute.post", error, { gameKey: game?.key });
  }

  return {
    success: false,
    error: "تعذر الاتصال بالخادم حالياً، يرجى المحاولة لاحقاً.",
    code: "NETWORK_ERROR",
  };
}

module.exports = {
  isProviderConfigured,
  executeGameTopupOrder,
};
