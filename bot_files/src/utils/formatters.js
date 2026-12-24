function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatRuble(amount) {
  return Number(amount || 0).toFixed(2).replace(/\.00$/, "");
}

const RUB_PER_USD = Number(process.env.RUB_PER_USD || 85);

function formatUsd(amount) {
  const num = Number(amount || 0);
  if (!Number.isFinite(num)) return "0.00";
  return num.toFixed(2);
}

function getUserUsdBalance(user) {
  if (!user) return 0;
  const rub = Number(user.balance || 0);
  const directUsd = Number(user.usdBalance || 0);
  return Number((directUsd + rub / RUB_PER_USD).toFixed(2));
}

function getDisplayName(user) {
  if (user.firstName) {
    return user.firstName;
  }

  if (user.username) {
    return `@${user.username}`;
  }

  return "غير محدد";
}

function getDisplayUsername(user) {
  if (user.username) {
    return `@${user.username}`;
  }

  return "غير محدد";
}

module.exports = {
  RUB_PER_USD,
  escapeHtml,
  formatRuble,
  formatUsd,
  getUserUsdBalance,
  getDisplayName,
  getDisplayUsername,
};
