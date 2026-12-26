// يتحقق أن السعر القادم من زر تيليجرام ليس أقل من سعر الخادم (يمنع تزوير callback_data).
const { getServicePrices, extractPrice, calculateVirtualNumberPrice } = require("./grizzlyService");
const { getCachedCountries } = require("./grizzlyCacheService");

async function verifyNumberPrice(serviceCode, countryId, providerKey, price) {
  const candidates = [];
  const cached = getCachedCountries(serviceCode).find((c) => String(c.countryId) === String(countryId));
  if (cached && Number(cached.priceRub) > 0) candidates.push(Number(cached.priceRub));
  try {
    const cost = extractPrice(await getServicePrices(serviceCode, providerKey), countryId, serviceCode);
    if (Number.isFinite(cost) && cost > 0) candidates.push(calculateVirtualNumberPrice(cost));
  } catch (_) {}
  return candidates.length > 0 && Number(price) + 0.01 >= Math.min(...candidates);
}

module.exports = { verifyNumberPrice };
