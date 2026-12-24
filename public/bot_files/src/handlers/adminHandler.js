const { isAdminUser } = require("../config");
const { sendAdminPanel } = require("../services/profileService");
const { logBotError } = require("../services/errorLogger");
const { getUserLang } = require("../locales");

async function handleAdminCommand(bot, msg, appStore) {
  try {
    if (String(msg.text || "").trim().split(/\s+/)[0] !== "/admin") {
      return false;
    }

    if (!isAdminUser(msg.from?.id)) {
      return true;
    }

    const user = appStore.findUserById(msg.from.id) || { language: "ar" };
    await sendAdminPanel(bot, msg.chat.id, { lang: getUserLang(user), appStore });
    return true;
  } catch (error) {
    logBotError("handleAdminCommand", error, { userId: msg.from?.id });
    return false;
  }
}

module.exports = {
  handleAdminCommand,
};
