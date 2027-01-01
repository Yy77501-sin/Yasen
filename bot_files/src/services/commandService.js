const { getBotCommands, getUserLang, t } = require("../locales");
const { sendMainMenu, sendAccountMenu, sendSettingsMenu } = require("./profileService");
const { sendTopupHome } = require("./topupService");
const { safeTelegramCall } = require("./telegramSafe");
const { PUBLIC_BASE_URL, TELEGRAM_WEBAPP_URL, SUPPORT_URL } = require("../config");
const { ensureOnboardingComplete, isBlockedByMaintenance } = require("../handlers/startHandler");

async function guardMaintenance(bot, msg, appStore) {
  if (isBlockedByMaintenance(msg.from?.id, appStore)) {
    await safeTelegramCall("command.maintenance", () =>
      bot.sendMessage(msg.chat.id, appStore.getMaintenanceMessage())
    );
    return true;
  }
  return false;
}

function resolveWebAppUrl(lang = "ar") {
  const version = String(process.env.WEBAPP_VERSION || "2026-04-28-2");
  const explicit = String(TELEGRAM_WEBAPP_URL || "").trim();
  if (explicit) {
    const hasQuery = explicit.includes("?");
    return `${explicit}${hasQuery ? "&" : "?"}v=${encodeURIComponent(version)}`;
  }
  const base = String(PUBLIC_BASE_URL || "").trim();
  if (!base) return "";
  return `${base.replace(/\/+$/, "")}/webapp/app?lang=${lang === "en" ? "en" : "ar"}&v=${encodeURIComponent(version)}`;
}

async function setupBotCommands(bot) {
  await safeTelegramCall("setupBotCommands.default", () => bot.setMyCommands(getBotCommands("en")));
  await safeTelegramCall("setupBotCommands.en", () => bot.setMyCommands(getBotCommands("en"), { language_code: "en" }));
  await safeTelegramCall("setupBotCommands.ar", () => bot.setMyCommands(getBotCommands("ar"), { language_code: "ar" }));
}

async function handleMenuCommand(bot, msg, appStore) {
  if (await guardMaintenance(bot, msg, appStore)) return;
  const user = appStore.getOrCreateUser(msg.from);
  if (!(await ensureOnboardingComplete(bot, msg.chat.id, user))) return;
  await sendMainMenu(bot, msg.chat.id, user);
}

async function handleAccountCommand(bot, msg, appStore) {
  if (await guardMaintenance(bot, msg, appStore)) return;
  const user = appStore.getOrCreateUser(msg.from);
  if (!(await ensureOnboardingComplete(bot, msg.chat.id, user))) return;
  await sendAccountMenu(bot, msg.chat.id, user);
}

async function handleAddFundsCommand(bot, msg, appStore) {
  if (await guardMaintenance(bot, msg, appStore)) return;
  const user = appStore.getOrCreateUser(msg.from);
  if (!(await ensureOnboardingComplete(bot, msg.chat.id, user))) return;
  await sendTopupHome(bot, msg.chat.id, { lang: getUserLang(user), user, telegramUser: msg.from, appStore });
}

async function handleSettingsCommand(bot, msg, appStore) {
  if (await guardMaintenance(bot, msg, appStore)) return;
  const user = appStore.getOrCreateUser(msg.from);
  if (!(await ensureOnboardingComplete(bot, msg.chat.id, user))) return;
  await sendSettingsMenu(bot, msg.chat.id, { lang: getUserLang(user) });
}

async function handleSupportCommand(bot, msg, appStore) {
  if (await guardMaintenance(bot, msg, appStore)) return;
  const user = appStore.getOrCreateUser(msg.from);
  const lang = getUserLang(user);

  await safeTelegramCall("handleSupportCommand", () =>
    bot.sendMessage(msg.chat.id, t(lang, "support_text"), {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [[{ text: t(lang, "btn_support"), url: SUPPORT_URL }]],
      },
    })
  );
}

async function handleAppCommand(bot, msg, appStore) {
  if (await guardMaintenance(bot, msg, appStore)) return;
  const user = appStore.getOrCreateUser(msg.from);
  if (!(await ensureOnboardingComplete(bot, msg.chat.id, user))) return;
  const lang = getUserLang(user);
  const url = resolveWebAppUrl(lang);
  if (!url) {
    await safeTelegramCall("handleAppCommand.missingUrl", () =>
      bot.sendMessage(
        msg.chat.id,
        lang === "ar"
          ? "رابط تطبيق TopSIM غير مضبوط بعد. أضف PUBLIC_BASE_URL أو TELEGRAM_WEBAPP_URL."
          : "TopSIM URL is not configured yet. Set PUBLIC_BASE_URL or TELEGRAM_WEBAPP_URL."
      )
    );
    return;
  }

  await safeTelegramCall("handleAppCommand.send", () =>
    bot.sendMessage(
      msg.chat.id,
      lang === "ar" ? "🚀 افتح تطبيق TopSIM من الزر أدناه:" : "🚀 Open TopSIM from the button below:",
      {
        reply_markup: {
          inline_keyboard: [[{ text: "🚀 TopSIM App", web_app: { url } }]],
        },
      }
    )
  );
}

module.exports = {
  setupBotCommands,
  handleMenuCommand,
  handleAccountCommand,
  handleAddFundsCommand,
  handleSupportCommand,
  handleSettingsCommand,
  handleAppCommand,
};
