/**
 * VaultX Security & Rate-Limiting Guard
 * Protects the bot against spam, flood attacks, injection attempts, and unauthorized admin actions.
 */

const requestTimestamps = new Map(); // userId -> timestamp[]

function checkRateLimit(keyOrUserId, maxRequests = 15, windowMs = 10000) {
  let key;
  if (typeof keyOrUserId === "string") {
    const trimmed = keyOrUserId.trim();
    if (!trimmed) return true;
    key = trimmed;
  } else {
    const id = Number(keyOrUserId);
    if (!Number.isFinite(id) || id <= 0) return true; // allow system/anonymous
    key = String(id);
  }

  const now = Date.now();
  if (requestTimestamps.size > 10000) {
    for (const [k, arr] of requestTimestamps.entries()) {
      const fresh = arr.filter((t) => now - t < 60000);
      if (fresh.length === 0) requestTimestamps.delete(k);
      else requestTimestamps.set(k, fresh);
    }
  }

  let timestamps = requestTimestamps.get(key) || [];
  timestamps = timestamps.filter((t) => now - t < windowMs);

  if (timestamps.length >= maxRequests) {
    return false; // Rate limited (flood)
  }

  timestamps.push(now);
  requestTimestamps.set(key, timestamps);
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
