const { clearUserState } = require("../services/stateStore");
const { safeTelegramCall } = require("../services/telegramSafe");
const { logBotError } = require("../services/errorLogger");
const { sendMainMenu } = require("../services/profileService");
const { notifyAdmin } = require("./startHandler");
const { notifyTopupChannel, getStarsPerUsd } = require("../services/topupService");
const { publishPaymentEvent } = require("../services/channelService");
const { RUB_PER_USD } = require("../utils/formatters");
const { getUserLang } = require("../locales");

async function handlePreCheckoutQuery(bot, query) {
  try {
    const isValid = typeof query.invoice_payload === "string" && query.invoice_payload.startsWith("topup_stars_");

    return safeTelegramCall("handlePreCheckoutQuery", () =>
      bot.answerPreCheckoutQuery(query.id, isValid, isValid ? {} : { error_message: "الطلب غير صالح." })
    );
  } catch (error) {
    logBotError("handlePreCheckoutQuery", error, { userId: query.from?.id });
    return null;
  }
}

async function handleSuccessfulPayment(bot, msg, appStore) {
  try {
    if (!msg.successful_payment) {
      return false;
    }

    const payment = msg.successful_payment;
    const payload = String(payment.invoice_payload || "");
    if (!payload.startsWith("topup_stars_")) {
      return false;
    }

    // Strict permanent replay protection using Telegram's unique charge ID (never evicted)
    const chargeId = String(payment.telegram_payment_charge_id || "").trim();
    if (chargeId) {
      const dupInTx = (appStore.transactions || []).some((tx) => tx.type === "topup_stars" && String(tx.chargeId || "") === chargeId);
      let dupInArchive = false;
      try {
        dupInArchive = require("../services/accountingService").getAccountingService().isPaymentArchived("stars", chargeId);
      } catch (_) {}
      if (dupInTx || dupInArchive) {
        return true;
      }
    }

    const starsPaid = Number(payment.total_amount || 0);
    let amountRub = 0;
    let amountUsd = 0;

    if (payload.startsWith("topup_stars_usd_")) {
      const starsPerUsd = getStarsPerUsd(appStore);
      const rawUsd = Number(payload.replace("topup_stars_usd_", "").split("_")[0]);
      if (!Number.isFinite(rawUsd) || rawUsd <= 0) {
        return false;
      }
      // Server-side guard: verify paid stars actually cover the USD amount
      const minExpectedStars = Math.max(1, Math.floor(rawUsd * starsPerUsd) - 1);
      if (starsPaid < minExpectedStars) {
        logBotError("handleSuccessfulPayment.starsMismatch", new Error(`Paid ${starsPaid} < expected ${minExpectedStars}`), { userId: msg.from?.id, payload });
        return false;
      }
      amountUsd = Number(rawUsd.toFixed(2));
      amountRub = Number((amountUsd * Math.max(1, RUB_PER_USD)).toFixed(2));
    } else {
      amountRub = Number(payload.replace("topup_stars_", ""));
      if (!Number.isFinite(amountRub) || amountRub <= 0) {
        return false;
      }
      amountUsd = Number((amountRub / Math.max(1, RUB_PER_USD)).toFixed(2));
    }

    clearUserState(msg.from.id);
    appStore.addBalance(msg.from.id, amountRub);
    appStore.addDeposit(msg.from.id, amountRub);
    const updatedUser = appStore.incrementTransactions(msg.from.id);
    appStore.addTransaction({
      type: "topup_stars",
      userId: msg.from.id,
      amount: amountRub,
      amountUsd,
      starsAmount: starsPaid,
      chargeId,
      method: "Telegram Stars",
      serviceKey: "balance_topup",
      status: "completed",
    });
    if (typeof appStore.flushAll === "function") appStore.flushAll();

    const lang = getUserLang(updatedUser);
    const creditText = lang === "en"
      ? `✅ Your account has been credited with <b>$${amountUsd.toFixed(2)} USD</b> via Telegram Stars.`
      : `✅ تم شحن حسابك بنجاح بمبلغ <b>$${amountUsd.toFixed(2)} USD</b> عبر نجوم تيليجرام.`;

    await safeTelegramCall("handleSuccessfulPayment.successMessage", () =>
      bot.sendMessage(msg.chat.id, creditText, { parse_mode: "HTML" })
    );

    await notifyTopupChannel(bot, msg.from.id, amountRub, lang, "Telegram Stars");
    await publishPaymentEvent(bot, {
      kind: "auto_topup",
      txId: chargeId || `stars_${msg.from.id}_${Date.now()}`,
      userId: msg.from.id,
      userName: updatedUser?.firstName || updatedUser?.username || "",
      method: "Telegram Stars",
      amountUsd,
      amountRub,
      localAmount: starsPaid,
      localCurrency: "XTR ⭐",
      reference: chargeId || "-",
      source: "Telegram Payments API",
    });
    await notifyAdmin(
      bot,
      [
        "<b>⭐ شحن جديد (نجوم تيليجرام)</b>",
        `User ID: <code>${msg.from.id}</code>`,
        `Amount: <b>$${amountUsd.toFixed(2)}</b> (${starsPaid} ⭐)`,
        "Method: Telegram Stars",
      ].join("\n")
    );

    await sendMainMenu(bot, msg.chat.id, updatedUser);
    return true;
  } catch (error) {
    logBotError("handleSuccessfulPayment", error, { userId: msg.from?.id });
    return false;
  }
}

module.exports = {
  handlePreCheckoutQuery,
  handleSuccessfulPayment,
};
