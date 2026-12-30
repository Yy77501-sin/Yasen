const { t } = require("../locales");
const { formatRubInCurrency, formatUsdPrice } = require("../utils/formatters");

function chunkButtons(items, mapFn, perRow = 2) {
  const rows = [];
  for (let index = 0; index < items.length; index += perRow) {
    rows.push(items.slice(index, index + perRow).map((item, innerIndex) => mapFn(item, index + innerIndex)));
  }
  return rows;
}

function getVirtualNumbersKeyboard(lang = "ar") {
  return {
    inline_keyboard: [
      [
        { text: t(lang, "virtualNumbers_offerWhatsapp"), callback_data: "service_menu:virtual_numbers:offers:wa" },
        { text: t(lang, "virtualNumbers_offerTelegram"), callback_data: "service_menu:virtual_numbers:offers:tg" },
      ],
      [{ text: "🟢 WhatsApp", callback_data: "service_menu:virtual_numbers:app:WhatsApp" }],
      [{ text: "🔵 Telegram", callback_data: "service_menu:virtual_numbers:app:Telegram" }],
      [{ text: "🟣 Instagram", callback_data: "service_menu:virtual_numbers:app:Instagram" }],
      [{ text: "🔷 Facebook", callback_data: "service_menu:virtual_numbers:app:Facebook" }],
      [{ text: "⚫ Twitter", callback_data: "service_menu:virtual_numbers:app:Twitter" }],
      [
        { text: "🎵 TikTok", callback_data: "service_menu:virtual_numbers:app:TikTok" },
        { text: "🟡 Google", callback_data: "service_menu:virtual_numbers:app:Google" },
      ],
      [
        { text: "👻 Snap", callback_data: "service_menu:virtual_numbers:app:Snapchat" },
        { text: "🏷 Haraj", callback_data: "service_menu:virtual_numbers:app:Haraj" },
      ],
      [{ text: "💬 IMO", callback_data: "service_menu:virtual_numbers:app:IMO" }],
      [
        { text: "🟡 PayPal", callback_data: "service_menu:virtual_numbers:app:PayPal" },
        { text: "📞 Viber", callback_data: "service_menu:virtual_numbers:app:Viber" },
      ],
      [{ text: t(lang, "common_back_main"), callback_data: "menu:main" }],
    ],
  };
}

function getVirtualNumbersServerSelectionKeyboard(appName, lang = "ar") {
  return {
    inline_keyboard: [
      [{ text: t(lang, "virtualNumbers_server1"), callback_data: `service_menu:virtual_numbers:server:server1:app:${encodeURIComponent(appName)}` }],
      [{ text: t(lang, "virtualNumbers_server2"), callback_data: `service_menu:virtual_numbers:server:server2:app:${encodeURIComponent(appName)}` }],
      [{ text: t(lang, "common_back"), callback_data: "service:virtual_numbers" }],
    ],
  };
}

function getVirtualNumbersProviderAppsKeyboard(apps, providerKey, pageIndex, totalPages, lang = "ar") {
  return {
    inline_keyboard: [
      ...apps.map((app) => ([{ text: app, callback_data: `service_menu:virtual_numbers:server:${providerKey}:app:${encodeURIComponent(app)}` }])),
      [{ text: t(lang, "common_back"), callback_data: "service:virtual_numbers" }],
    ],
  };
}

function getVirtualNumbersCountriesKeyboard(appName, countries, pageIndex, totalPages, lang = "ar") {
  const encodedAppName = encodeURIComponent(appName);
  const rows = [];

  for (let index = 0; index < countries.length; index += 2) {
    rows.push(countries.slice(index, index + 2).map((country) => ({
      text: `${country.flag} ${lang === "ar" ? country.name_ar : country.name_en || country.name_ar} — ${formatRubInCurrency(country.sellPrice, "USD")}`,
      callback_data: `service_menu:virtual_numbers:country:${encodedAppName}:${country.id}:${pageIndex}`,
    })));
  }

  const navigationRow = [];
  if (pageIndex > 0) navigationRow.push({ text: t(lang, "common_previous"), callback_data: `service_menu:virtual_numbers:prices:${encodedAppName}:${pageIndex - 1}` });
  if (pageIndex < totalPages - 1) navigationRow.push({ text: t(lang, "common_next"), callback_data: `service_menu:virtual_numbers:prices:${encodedAppName}:${pageIndex + 1}` });
  if (navigationRow.length) rows.push(navigationRow);

  rows.push([{ text: t(lang, "common_back"), callback_data: "service:virtual_numbers" }]);
  return { inline_keyboard: rows };
}

function getVirtualNumberCountryDetailsKeyboard(appName, countryId, pageIndex, lang = "ar") {
  const encodedAppName = encodeURIComponent(appName);
  return {
    inline_keyboard: [
      [{ text: t(lang, "virtualNumbers_refresh_prices"), callback_data: `service_menu:virtual_numbers:country:${encodedAppName}:${countryId}:${pageIndex}` }],
      [{ text: t(lang, "common_back"), callback_data: `service_menu:virtual_numbers:prices:${encodedAppName}:${pageIndex}` }],
    ],
  };
}

function getSocialBoostServersKeyboard(servers, lang = "ar") {
  const list = Array.isArray(servers) && servers.length
    ? servers
    : [
        { key: "s1", icon: "1️⃣", label_ar: "سيرفر 1", label_en: "Server 1", count: 0 },
        { key: "s2", icon: "2️⃣", label_ar: "سيرفر 2", label_en: "Server 2", count: 0 },
      ];

  const rows = list.map((srv) => {
    const label = lang === "en" ? (srv.label_en || srv.name) : (srv.label_ar || srv.name);
    const countTag = Number(srv.count || 0) > 0 ? ` (${srv.count})` : "";
    return [
      {
        text: `${srv.icon || "🖥️"} ${label}${countTag}`,
        callback_data: `sb:v:${srv.key}`,
      },
    ];
  });

  rows.push([
    { text: lang === "ar" ? "🔙 رجوع إلى الرشق والخدمات" : "🔙 Back to Digital Hub", callback_data: "menu:digital_hub" },
  ]);

  return { inline_keyboard: rows };
}

function getSocialBoostPlatformsKeyboard(platforms, lang = "ar", serverKey = "s2") {
  const srv = serverKey === "s1" ? "s1" : "s2";
  const rows = [];
  rows.push([
    {
      text: lang === "ar" ? "🔍 بحث سريع عن خدمة رشق..." : "🔍 Quick Search Services...",
      callback_data: `sb:sq:${srv}`,
    },
  ]);

  for (let i = 0; i < platforms.length; i += 2) {
    const chunk = platforms.slice(i, i + 2);
    rows.push(
      chunk.map((platform) => {
        const label = lang === "ar" ? (platform.label_ar || platform.name) : (platform.label_en || platform.name);
        const countTag = Number(platform.count || 0) > 0 ? ` (${platform.count})` : "";
        return {
          text: `${platform.icon || "🚀"} ${label}${countTag}`,
          callback_data: `sb:p:${srv}:${platform.key}`,
        };
      })
    );
  }

  rows.push([
    { text: lang === "ar" ? "🔙 السيرفرات" : "🔙 Servers", callback_data: "service:social_boost" },
    { text: lang === "ar" ? "🏠 الرئيسية" : "🏠 Main", callback_data: "menu:main" },
  ]);

  return { inline_keyboard: rows };
}

function getSocialBoostCategoriesKeyboard(platform, lang = "ar", serverKey = "s2") {
  const srv = serverKey === "s1" ? "s1" : "s2";
  const cats = Array.isArray(platform?.categories) ? platform.categories : [];
  const mainCats = cats.filter((c) => c.key !== "all");
  const allCat = cats.find((c) => c.key === "all");

  const rows = [];
  for (let i = 0; i < mainCats.length; i += 2) {
    const chunk = mainCats.slice(i, i + 2);
    rows.push(
      chunk.map((category) => {
        const label = lang === "ar" ? (category.label_ar || category.name) : (category.label_en || category.name);
        const countTag = Number(category.count || 0) > 0 ? ` (${category.count})` : "";
        return {
          text: `${category.icon || "📌"} ${label}${countTag}`,
          callback_data: `sb:c:${srv}:${platform.key}:${category.key}`,
        };
      })
    );
  }

  if (allCat) {
    rows.push([
      {
        text: `${allCat.icon || "🚀"} ${lang === "ar" ? allCat.label_ar : allCat.label_en}${Number(allCat.count || 0) > 0 ? ` (${allCat.count})` : ""}`,
        callback_data: `sb:c:${srv}:${platform.key}:all`,
      },
    ]);
  }

  rows.push([
    { text: lang === "ar" ? "🔍 بحث" : "🔍 Search", callback_data: `sb:sq:${srv}` },
    { text: lang === "ar" ? "🔙 المنصات" : "🔙 Platforms", callback_data: `sb:v:${srv}` },
    { text: lang === "ar" ? "🏠 الرئيسية" : "🏠 Main", callback_data: "menu:main" },
  ]);

  return { inline_keyboard: rows };
}

function getSocialBoostServicesKeyboard(services, platformKey, categoryKey, lang = "ar", pagination = null, serverKey = "s2") {
  const srv = serverKey === "s1" ? "s1" : "s2";
  const rows = services.map((service) => ([{ text: service.text, callback_data: service.callback_data }]));

  if (pagination && pagination.totalPages > 1) {
    const pageNav = [];
    if (pagination.currentPage > 1) {
      pageNav.push({
        text: lang === "ar" ? "⬅️ السابق" : "⬅️ Prev",
        callback_data: `sb:sp:${srv}:${platformKey}:${categoryKey}:${pagination.currentPage - 1}`,
      });
    }
    pageNav.push({
      text: `📄 ${pagination.currentPage} / ${pagination.totalPages}`,
      callback_data: "noop",
    });
    if (pagination.currentPage < pagination.totalPages) {
      pageNav.push({
        text: lang === "ar" ? "التالي ➡️" : "Next ➡️",
        callback_data: `sb:sp:${srv}:${platformKey}:${categoryKey}:${pagination.currentPage + 1}`,
      });
    }
    rows.push(pageNav);
  }

  rows.push([
    { text: lang === "ar" ? "🔍 بحث" : "🔍 Search", callback_data: `sb:sq:${srv}` },
    { text: lang === "ar" ? "🔙 الأقسام" : "🔙 Categories", callback_data: `sb:p:${srv}:${platformKey}` },
    { text: lang === "ar" ? "🏠 الرئيسية" : "🏠 Main", callback_data: "menu:main" },
  ]);

  return { inline_keyboard: rows };
}

function getSocialBoostServiceDetailsKeyboard(detailRows, backCallback, lang = "ar") {
  return {
    inline_keyboard: [
      [
        { text: lang === "ar" ? "🔙 رجوع للخدمات" : "🔙 Back to Services", callback_data: backCallback },
        { text: lang === "ar" ? "🏠 الرئيسية" : "🏠 Main", callback_data: "menu:main" },
      ],
    ],
  };
}

function getProMainKeyboard(categories, lang = "ar") {
  return {
    inline_keyboard: [
      ...categories.map((category, index) => [{ text: category, callback_data: `service_menu:pro_accounts:category:${index}` }]),
      [{ text: t(lang, "common_back"), callback_data: "menu:main" }],
    ],
  };
}

function getProSubcategoryKeyboard(items, subcategoryKey, lang = "ar") {
  return {
    inline_keyboard: [
      ...chunkButtons(items, (item, index) => ({ text: item, callback_data: `service_menu:pro_accounts:item:${subcategoryKey}:${index}` })),
      [{ text: t(lang, "common_back"), callback_data: "service:pro_accounts" }],
    ],
  };
}

function getSocialAccountsCategoriesKeyboard(categories, lang = "ar") {
  return {
    inline_keyboard: [
      ...chunkButtons(categories, (category) => ({ text: category.label, callback_data: `service_menu:social_accounts:category:${category.key}` })),
      [{ text: t(lang, "common_back"), callback_data: "menu:main" }],
    ],
  };
}

function getSocialAccountsPlatformsKeyboard(platforms, categoryKey, lang = "ar") {
  return {
    inline_keyboard: [
      ...chunkButtons(platforms, (platform) => ({ text: platform, callback_data: `service_menu:social_accounts:platform:${categoryKey}:${encodeURIComponent(platform)}` })),
      [{ text: t(lang, "common_back"), callback_data: "service:social_accounts" }],
    ],
  };
}

function getCloudServicesKeyboard(items, lang = "ar") {
  return {
    inline_keyboard: [
      ...chunkButtons(items, (item, index) => ({ text: item, callback_data: `service_menu:cloud_services:item:${index}` })),
      [{ text: t(lang, "common_back"), callback_data: "menu:digital_hub" }],
    ],
  };
}

function getTemporaryEmailsKeyboard(items, lang = "ar") {
  return {
    inline_keyboard: [
      ...chunkButtons(items, (item, index) => ({ text: item, callback_data: `service_menu:temporary_emails:item:${index}` })),
      [{ text: t(lang, "common_back"), callback_data: "menu:digital_hub" }],
    ],
  };
}

function getTempEmailActionsKeyboard(lang = "ar") {
  return {
    inline_keyboard: [
      [
        { text: t(lang, "temporaryEmails_btn_refresh"), callback_data: "service_menu:temporary_emails:refresh" },
        { text: t(lang, "temporaryEmails_btn_switch"), callback_data: "service_menu:temporary_emails:switch" },
      ],
      [{ text: t(lang, "common_back"), callback_data: "service:temporary_emails" }],
    ],
  };
}

function getVirtualVisaKeyboard(items, lang = "ar") {
  return {
    inline_keyboard: [
      ...chunkButtons(items, (item, index) => ({ text: item, callback_data: `service_menu:virtual_visa:item:${index}` })),
      [{ text: t(lang, "common_back"), callback_data: "menu:digital_hub" }],
    ],
  };
}

function getGameTopupKeyboard(items, pageIndex, totalPages, lang = "ar") {
  const rows = [...chunkButtons(items, (item, index) => ({ text: item, callback_data: `service_menu:game_topup:item:${pageIndex}:${index}` }))];
  const navigationRow = [];
  if (pageIndex < totalPages - 1) navigationRow.push({ text: t(lang, "common_next"), callback_data: `service_menu:game_topup:page:${pageIndex + 1}` });
  if (pageIndex > 0) navigationRow.push({ text: t(lang, "common_previous"), callback_data: `service_menu:game_topup:page:${pageIndex - 1}` });
  if (navigationRow.length) rows.push(navigationRow);
  rows.push([{ text: t(lang, "common_back"), callback_data: "menu:digital_hub" }]);
  return { inline_keyboard: rows };
}

function getGameTopupCategoriesKeyboard(categories, lang = "ar") {
  const rows = categories.map((category) => ([
    {
      text: `${category.emoji} ${lang === "ar" ? category.name_ar : category.name_en}`,
      callback_data: `gt:cat:${category.key}`,
    },
  ]));

  rows.push([{ text: lang === "ar" ? "🔙 رجوع" : "🔙 Back", callback_data: "menu:digital_hub" }]);
  return { inline_keyboard: rows };
}

function getGameTopupGamesKeyboard(games, categoryKey, pageIndex, totalPages, lang = "ar") {
  const rows = chunkButtons(games, (game) => ({
    text: `${game.emoji} ${lang === "ar" ? game.name_ar : game.name_en}`,
    callback_data: `gt:g:${game.key}:${categoryKey}`,
  }));

  rows.push([{ text: lang === "ar" ? "🔙 رجوع" : "🔙 Back", callback_data: "service:game_topup" }]);
  return { inline_keyboard: rows };
}

function getGameTopupPackagesKeyboard(game, categoryKey, pageIndex, lang = "ar") {
  const rows = [
    [
      { text: lang === "ar" ? "🧩 الفئة" : "🧩 Package", callback_data: "noop" },
      { text: lang === "ar" ? "💰 السعر" : "💰 Price", callback_data: "noop" },
    ],
  ];

  game.packages.forEach((item, index) => {
    const callback = `gt:p:${game.key}:${index}:${categoryKey}`;
    const usdPrice = Number(item.priceUsd ?? 0) > 0
      ? formatUsdPrice(item.priceUsd)
      : formatRubInCurrency(item.priceRub ?? 0, "USD");
    rows.push([
      { text: lang === "ar" ? item.units_ar : item.units_en, callback_data: callback },
      { text: item.priceLabel || usdPrice, callback_data: callback },
    ]);
  });

  rows.push([{ text: lang === "ar" ? "🛠️ شحن مخصص" : "🛠️ Custom Top-up", callback_data: `gt:c:${game.key}:${categoryKey}` }]);
  rows.push([{ text: lang === "ar" ? "🔙 رجوع" : "🔙 Back", callback_data: `gt:cat:${categoryKey}` }]);

  return { inline_keyboard: rows };
}

function getGameTopupRequestInfoKeyboard(rowsData, backCallback, lang = "ar") {
  return {
    inline_keyboard: [
      ...rowsData.map((row) => ([
        { text: row.left, callback_data: "noop" },
        { text: row.right, callback_data: "noop" },
      ])),
      [{ text: lang === "ar" ? "🔙 رجوع" : "🔙 Back", callback_data: backCallback }],
    ],
  };
}

function getOtherServicesKeyboard(items, lang = "ar") {
  return {
    inline_keyboard: [
      ...chunkButtons(items, (item, index) => ({ text: item, callback_data: `service_menu:other_services:item:${index}` })),
      [{ text: t(lang, "otherServices_custom"), callback_data: "service_menu:other_services:custom_request" }],
      [{ text: t(lang, "common_back"), callback_data: "menu:main" }],
    ],
  };
}

module.exports = {
  getVirtualNumbersKeyboard,
  getVirtualNumbersServerSelectionKeyboard,
  getVirtualNumbersProviderAppsKeyboard,
  getVirtualNumbersCountriesKeyboard,
  getVirtualNumberCountryDetailsKeyboard,
  getSocialBoostServersKeyboard,
  getSocialBoostPlatformsKeyboard,
  getSocialBoostCategoriesKeyboard,
  getSocialBoostServicesKeyboard,
  getSocialBoostServiceDetailsKeyboard,
  getProMainKeyboard,
  getProSubcategoryKeyboard,
  getSocialAccountsCategoriesKeyboard,
  getSocialAccountsPlatformsKeyboard,
  getCloudServicesKeyboard,
  getTemporaryEmailsKeyboard,
  getTempEmailActionsKeyboard,
  getVirtualVisaKeyboard,
  getGameTopupKeyboard,
  getGameTopupCategoriesKeyboard,
  getGameTopupGamesKeyboard,
  getGameTopupPackagesKeyboard,
  getGameTopupRequestInfoKeyboard,
  getOtherServicesKeyboard,
};
