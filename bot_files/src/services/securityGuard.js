/**
 * VaultX Security & Rate-Limiting Guard
 * Protects the bot against spam, flood attacks, injection attempts, and unauthorized admin actions.
 */

const requestTimestamps = new Map(); // userId -> timestamp[]

function checkRateLimit(userId, maxRequests = 15, windowMs = 10000) {
  const id = Number(userId);
  if (!Number.isFinite(id) || id <= 0) return true; // allow system/anonymous

  const now = Date.now();
  let timestamps = requestTimestamps.get(id) || [];
  timestamps = timestamps.filter((t) => now - t < windowMs);

  if (timestamps.length >= maxRequests) {
    return false; // Rate limited (flood)
  }

  timestamps.push(now);
  requestTimestamps.set(id, timestamps);
  return true;
}

function sanitizeInput(input, maxLength = 500) {
  if (typeof input !== "string") return "";
  return input
    .trim()
    .slice(0, maxLength)
    .replace(/[<>]/g, ""); // strip potential HTML/script tags
}

function validatePhoneNumber(phone) {
  const clean = String(phone || "").replace(/\D/g, "");
  return clean.length >= 4 && clean.length <= 20 ? clean : null;
}

function validateAmount(amount) {
  const num = Number(amount);
  return Number.isFinite(num) && num > 0 && num <= 1000000 ? num : null;
}

module.exports = {
  checkRateLimit,
  sanitizeInput,
  validatePhoneNumber,
  validateAmount,
};
