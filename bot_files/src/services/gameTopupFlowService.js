const { sendOrEditMessage } = require("./profileService");
const { getUserLang } = require("../locales");
const { escapeHtml, formatUsdInCurrency, getUserDisplayCurrency, RUB_PER_USD } = require("../utils/formatters");
const { getUserState, setUserState, clearUserState } = require("./stateStore");
const { logBotError } = require("./errorLogger");
const { safeTelegramCall } = require("./telegramSafe");
const { buildVaultxServiceCard } = require("../utils/serviceHeroCards");
const {
  getGameTopupCatalog,
  getCategoryByKey,
  getGamesByCategory,
  getGameByKey,
} = require("./gameTopupCatalogService");
const { executeGameTopupOrder, isProviderConfigured } = require("./gameTopupProviderService");
const {
  getGameTopupCategoriesKeyboard,
  getGameTopupGamesKeyboard,
  getGameTopupPackagesKeyboard,
  getGameTopupRequestInfoKeyboard,
} = require("../keyboards/serviceMenusKeyboard");

const FRAME = "━━━━━━━━━━━━━━━━━━━";

function topupCard(title, lines, footer) {
  return [
    "💠  𝐓 𝐨 𝐩 𝐒 𝐈 𝐌  💠",
    FRAME,
    title,
    ...lines,
    FRAME,
    footer,
  ].join("\n");
}

function tr(lang, ar, en) {
  return lang === "en" ? en : ar;
}

function gameName(lang, game) {
  return lang === "en" ? game.name_en : game.name_ar;
}

// Note: legacy catalog field `priceRub` stores USD face values (e.g. 60 UC = 1 USD).
function catalogPriceToUsd(val) {
  const usd = Number(val || 0);
  if (!Number.isFinite(usd) || usd <= 0) return 0;
  return Number(usd.toFixed(4));
}

function formatPriceForUser(usdAmount, user) {
  return formatUsdInCurrency(usdAmount, getUserDisplayCurrency(user));
}

function buildCategoriesText(lang, user) {
  if (lang === "ar") {
    return topupCard(
      "♦️ ❨ أنــــواع الـشـحـــن ❩ ♦️",
      [
        "💡 اختر نوع الخدمة أو فئة الألعاب التي تريدها.",
        "💡 لكل نوع قائمة ألعاب وخيارات شحن مختلفة.",
        "💡 جميع الخدمات داخل هذا القسم تنفيذها فوري.",
      ],
      "⬇️ يرجى اختيار نوع الشحن من القائمة ⬇️"
    );
  }
  return topupCard(
    "♦️ ❨ TOP-UP TYPES ❩ ♦️",
    [
      "💡 Choose the service type or game category.",
      "💡 Each type has different games and packages.",
      "💡 All services in this section are instant execution.",
    ],
    "⬇️ Please choose a top-up type from the list ⬇️"
  );
}

function buildGamesText(lang, category, balance) {
  if (lang === "ar") {
    return topupCard(
      "♦️ ❨ اخـتـيـــار الـلـعـبـــة ❩ ♦️",
      [
        `🧩 النوع: <b>${escapeHtml(category.name_ar)}</b>`,
        "💡 تم عرض الألعاب المتاحة ضمن هذا النوع.",
        "💡 اختر اللعبة المطلوبة للانتقال إلى الباقات.",
      ],
      "⬇️ يرجى اختيار اللعبة من القائمة ⬇️"
    );
  }
  return topupCard(
    "♦️ ❨ SELECT GAME ❩ ♦️",
    [
      `🧩 Type: <b>${escapeHtml(category.name_en)}</b>`,
      "💡 Available games for this type are listed below.",
      "💡 Choose your game to continue to packages.",
    ],
    "⬇️ Please select a game from the list ⬇️"
  );
}

function buildPackagesText(lang, category, game, balance) {
  if (lang === "ar") {
    return topupCard(
      "♦️ ❨ بـاقـــات الـشـحـــن والأسـعـــار ❩ ♦️",
      [
        `🎮 اللعبة: <b>${game.emoji} ${escapeHtml(gameName(lang, game))}</b>`,
        "💡 تتوفر باقات ثابتة بأسعار مخفضة ومنافسة جداً.",
        "💡 يمكنك اختيار (شحن مخصص) لتحديد كمية معينة.",
        "💡 جميع الأسعار شاملة رسوم التحويل والتنفيذ.",
      ],
      "⬇️ يرجى تحديد الباقة أو كمية الشحن المطلوبة ⬇️"
    );
  }

  return topupCard(
    "♦️ ❨ TOP-UP PACKAGES & PRICES ❩ ♦️",
    [
      `🎮 Game: <b>${game.emoji} ${escapeHtml(gameName(lang, game))}</b>`,
      "💡 Fixed discounted packages are available.",
      "💡 You can pick Custom Top-up for a specific quantity.",
      "💡 All prices include transfer and execution fees.",
    ],
    "⬇️ Please select a package or custom top-up amount ⬇️"
  );
}

function buildRequestInfoRows(lang, payload) {
  const categoryLabel = payload.categoryLabel;
  const gameLabel = payload.gameLabel;
  if (payload.isCustom) {
    return [
      { left: categoryLabel, right: lang === "ar" ? "🧩 النوع" : "🧩 Type" },
      { left: gameLabel, right: lang === "ar" ? "🎮 اللعبة" : "🎮 Game" },
      { left: payload.unitLabel, right: lang === "ar" ? "🧪 الوحدة" : "🧪 Unit" },
      { left: payload.unitPrice, right: lang === "ar" ? "💰 سعر الوحدة" : "💰 Unit Price" },
    ];
  }

  return [
    { left: categoryLabel, right: lang === "ar" ? "🧩 النوع" : "🧩 Type" },
    { left: gameLabel, right: lang === "ar" ? "🎮 اللعبة" : "🎮 Game" },
    { left: payload.packageLabel, right: lang === "ar" ? "📦 الباقة" : "📦 Package" },
    { left: payload.packagePrice, right: lang === "ar" ? "💰 السعر" : "💰 Price" },
  ];
}

function buildInfoText(lang, game, packageItemRub) {
  const isCustom = !packageItemRub;
  if (lang === "ar") {
    return topupCard(
      "♦️ ❨ مـعـــرف الـلاعـــب ( I D ) ❩ ♦️",
      [
        isCustom
          ? "💡 تم تجهيز طلب الشحن المخصص بناءً على اختياراتك."
          : "💡 تم تجهيز بيانات الطلب بناءً على اختياراتك السابقة.",
        "💡 الجدول بالأسفل للعرض فقط وليس للاختيار.",
        "💡 تأكد من صحة الآيدي قبل الإرسال لتجنب الشحن الخاطئ.",
      ],
      "⬇️ يرجى إرسال الآيدي (ID) الخاص بك في رسالة ⬇️"
    );
  }

  return topupCard(
    "♦️ ❨ PLAYER I D ❩ ♦️",
    [
      isCustom
        ? "💡 Custom top-up request details are prepared."
        : "💡 Order details are prepared based on your previous selections.",
      "💡 The table below is display-only (not selectable).",
      "💡 Verify your ID carefully to avoid wrong top-up.",
    ],
    "⬇️ Please send your player ID in one message ⬇️"
  );
}

function buildCustomAmountPrompt(lang, game, user) {
  const unitLabel = formatPriceForUser(catalogPriceToUsd(game.custom.unitPriceRub), user);
  if (lang === "ar") {
    return topupCard(
      "♦️ ❨ الـشـحـــن الـمـخـصـــص ❩ ♦️",
      [
        "💡 لقد اخترت إدخال كمية الشحن يدوياً حسب رغبتك.",
        `💡 سعر الوحدة: <b>${escapeHtml(unitLabel)}</b> | الحد الأدنى: <b>${game.custom.min}</b>.`,
        "💡 الرجاء إدخال أرقام صحيحة فقط (مثال: 500).",
      ],
      "⬇️ يرجى كتابة الكمية التي تريد شحنها وإرسالها الآن ⬇️"
    );
  }

  return topupCard(
    "♦️ ❨ CUSTOM TOP-UP ❩ ♦️",
    [
      "💡 You selected custom amount input.",
      `💡 Unit price: <b>${escapeHtml(unitLabel)}</b> | Minimum: <b>${game.custom.min}</b>.`,
      "💡 Please send numbers only (example: 500).",
    ],
    "⬇️ Please type your desired amount and send it now ⬇️"
  );
}

function buildConfirmationInvoiceText(lang, details) {
  if (lang === "ar") {
    return topupCard(
      "♦️ ❨ فـاتـــورة تـأكـيـــد الـشـحـــن ❩ ♦️",
      [
        `🎮 اللعبة: <b>${details.gameName}</b> | 🆔 الآيدي: <code>${escapeHtml(details.playerId)}</code>`,
        `📦 الباقة: <b>${escapeHtml(details.packageLabel)}</b> | 💰 السعر: <b>${escapeHtml(details.totalPriceLabel)}</b>`,
        "💡 سيتم خصم الرصيد وتنفيذ الشحن فور التأكيد.",
      ],
      "⬇️ يرجى مراجعة بياناتك والضغط على تأكيد لإتمام الطلب ⬇️"
    );
  }

  return topupCard(
    "♦️ ❨ TOP-UP CONFIRMATION INVOICE ❩ ♦️",
    [
      `🎮 Game: <b>${details.gameName}</b> | 🆔 ID: <code>${escapeHtml(details.playerId)}</code>`,
      `📦 Package: <b>${escapeHtml(details.packageLabel)}</b> | 💰 Price: <b>${escapeHtml(details.totalPriceLabel)}</b>`,
      "💡 Balance will be deducted and order starts after confirmation.",
    ],
    "⬇️ Please review and press Confirm to place your order ⬇️"
  );
}

function buildExecutionInvoiceText(lang, details) {
  const done = tr(lang, "✅ تم التنفيذ", "✅ Completed");
  return [
    tr(lang, "🧾 فاتورة تنفيذ العملية", "🧾 Execution Invoice"),
    "",
    `➖ ${tr(lang, "رقم الطلب", "Order ID")} : <code>${escapeHtml(details.orderId)}</code>`,
    `➖ ${tr(lang, "اللعبة", "Game")} : ${details.gameName}`,
    `➖ ${tr(lang, "الآيدي", "ID")} : <code>${escapeHtml(details.playerId)}</code>`,
    `➖ ${tr(lang, "الباقة", "Package")} : ${escapeHtml(details.packageLabel)}`,
    `➖ ${tr(lang, "السعر", "Price")} : <b>${escapeHtml(details.totalPriceLabel)}</b>`,
    "",
    `➖ ${tr(lang, "حالة التنفيذ", "Execution")} : <b>${done}</b>`,
    `➖ ${tr(lang, "حالة المزود", "Provider")} : <b>${details.providerStatus}</b>`,
  ].join("\n");
}

async function sendTopupConfirmationInvoice(bot, chatId, user, payload, options = {}) {
  const lang = getUserLang(user);
  setUserState(user.userId, "GAME_TOPUP_READY_CONFIRM", payload);

  const amountUsd = Number(payload.totalPriceUsd || (Number(payload.totalPrice || 0) / RUB_PER_USD));
  return sendOrEditMessage(
    bot,
    chatId,
    buildConfirmationInvoiceText(lang, {
      gameName: `${payload.gameEmoji || "🎮"} ${payload.gameName}`,
      playerId: payload.playerId,
      packageLabel: payload.packageLabel,
      totalPriceLabel: formatPriceForUser(amountUsd, user),
    }),
    {
      inline_keyboard: [
        [{ text: tr(lang, "✅ تأكيد الطلب", "✅ Confirm Order"), callback_data: "gt:confirm" }],
        [{ text: tr(lang, "❌ إلغاء", "❌ Cancel"), callback_data: "gt:cancel" }],
      ],
    },
    options.messageId,
    "sendTopupConfirmationInvoice"
  );
}

async function sendGameTopupCategoriesMenu(bot, chatId, user, options = {}) {
  const lang = getUserLang(user);
  const catalog = await getGameTopupCatalog();
  return sendOrEditMessage(
    bot,
    chatId,
    buildCategoriesText(lang, user),
    getGameTopupCategoriesKeyboard(catalog.categories, lang),
    options.messageId,
    "sendGameTopupCategoriesMenu"
  );
}

async function sendGameTopupGamesMenu(bot, chatId, user, categoryKey, options = {}) {
  const lang = getUserLang(user);
  const catalog = await getGameTopupCatalog();
  const category = getCategoryByKey(catalog, categoryKey);
  if (!category) {
    return sendGameTopupCategoriesMenu(bot, chatId, user, options);
  }

  const games = getGamesByCategory(catalog, categoryKey);
  return sendOrEditMessage(
    bot,
    chatId,
    buildGamesText(lang, category, user.balance),
    getGameTopupGamesKeyboard(games, category.key, 0, 1, lang),
    options.messageId,
    "sendGameTopupGamesMenu"
  );
}

async function sendGameTopupPackagesMenu(bot, chatId, user, gameKey, categoryKey, options = {}) {
  const lang = getUserLang(user);
  const catalog = await getGameTopupCatalog();
  const game = getGameByKey(catalog, gameKey);
  const category = getCategoryByKey(catalog, categoryKey || game?.categoryKey);
  if (!game || !category) {
    return sendGameTopupCategoriesMenu(bot, chatId, user, options);
  }

  const uiGame = {
    ...game,
    packages: game.packages.map((pkg) => {
      const usd = catalogPriceToUsd(pkg.priceRub);
      return {
        ...pkg,
        priceUsd: usd,
        priceLabel: formatPriceForUser(usd, user),
      };
    }),
  };

  return sendOrEditMessage(
    bot,
    chatId,
    buildPackagesText(lang, category, uiGame, user.balance),
    getGameTopupPackagesKeyboard(uiGame, category.key, 0, lang),
    options.messageId,
    "sendGameTopupPackagesMenu"
  );
}

async function startGameTopupIdInput(bot, chatId, user, selection, options = {}) {
  const lang = getUserLang(user);
  const catalog = await getGameTopupCatalog();
  const game = getGameByKey(catalog, selection.gameKey);
  if (!game) {
    return sendGameTopupCategoriesMenu(bot, chatId, user, options);
  }

  const rawPackage = selection.isCustom ? null : game.packages[Number(selection.packageIndex)];
  if (!selection.isCustom && !rawPackage) {
    return sendGameTopupPackagesMenu(bot, chatId, user, game.key, selection.categoryKey, options);
  }

  setUserState(user.userId, "GAME_TOPUP_WAIT_ID", {
    gameKey: game.key,
    categoryKey: selection.categoryKey,
    isCustom: Boolean(selection.isCustom),
    packageIndex: selection.isCustom ? null : Number(selection.packageIndex),
  });

  const packageItemUsd = rawPackage ? catalogPriceToUsd(rawPackage.priceRub) : null;
  const packageItemRub = rawPackage ? { ...rawPackage, priceUsd: packageItemUsd } : null;

  const category = getCategoryByKey(catalog, selection.categoryKey || game.categoryKey);
  const rowsData = packageItemRub
    ? buildRequestInfoRows(lang, {
      isCustom: false,
      categoryLabel: lang === "ar" ? (category?.name_ar || "-") : (category?.name_en || "-"),
      gameLabel: `${game.emoji} ${gameName(lang, game)}`,
      packageLabel: lang === "ar" ? packageItemRub.units_ar : packageItemRub.units_en,
      packagePrice: formatPriceForUser(packageItemUsd, user),
    })
    : buildRequestInfoRows(lang, {
      isCustom: true,
      categoryLabel: lang === "ar" ? (category?.name_ar || "-") : (category?.name_en || "-"),
      gameLabel: `${game.emoji} ${gameName(lang, game)}`,
      unitLabel: lang === "ar" ? game.custom.unitLabelAr : game.custom.unitLabelEn,
      unitPrice: formatPriceForUser(catalogPriceToUsd(game.custom.unitPriceRub), user),
    });

  return sendOrEditMessage(
    bot,
    chatId,
    buildInfoText(lang, game, packageItemRub),
    getGameTopupRequestInfoKeyboard(rowsData, `gt:g:${game.key}:${selection.categoryKey}`, lang),
    options.messageId,
    "startGameTopupIdInput"
  );
}

async function processTopupOrder(bot, msg, appStore, payload) {
  const user = appStore.findUserById(msg.from.id);
  if (!user) return true;
  const lang = getUserLang(user);
  const catalog = await getGameTopupCatalog();
  const game = getGameByKey(catalog, payload.gameKey);
  if (!game) {
    clearUserState(msg.from.id);
    return true;
  }

  const totalPrice = Number(payload.totalPrice || 0);
  if (!Number.isFinite(totalPrice) || totalPrice <= 0) {
    clearUserState(msg.from.id);
    await safeTelegramCall("gameTopup.invalidPrice", () =>
      bot.sendMessage(msg.chat.id, tr(lang, "❌ سعر الطلب غير صالح.", "❌ Invalid order price."))
    );
    return true;
  }

  const idemKey = String(payload.idempotencyKey || `gt_${user.userId}_${Date.now()}`);
  if (appStore.hasIdempotencyKey && appStore.hasIdempotencyKey(idemKey)) {
    clearUserState(user.userId);
    await safeTelegramCall("gameTopup.dup", () =>
      bot.sendMessage(msg.chat.id, tr(lang, "⚠️ تم إرسال هذا الطلب مسبقاً.", "⚠️ This order was already submitted."))
    );
    return true;
  }

  const freshUser = appStore.findUserById(user.userId) || user;
  if (Number(freshUser.balance || 0) < totalPrice) {
    await safeTelegramCall("gameTopup.insufficientBalance", () =>
      bot.sendMessage(msg.chat.id, tr(lang, "❌ رصيدك غير كافٍ لإتمام الطلب.", "❌ Insufficient balance."))
    );
    return true;
  }

  const cfg = appStore.getServiceSetting ? appStore.getServiceSetting("game_topup") : null;
  const rubRate = Math.max(1, Number(cfg?.exchangeRateRubPerUsd || RUB_PER_USD || 85));

  appStore.deductBalance(user.userId, totalPrice);
  if (appStore.recordIdempotencyKey) appStore.recordIdempotencyKey(idemKey, { userId: user.userId, type: "game_topup" });

  // Persist intermediate "reserved" ledger entry BEFORE calling external provider so funds are never lost on crash
  const reservedTx = appStore.addTransaction({
    type: "game_topup_order",
    serviceKey: "game_topup",
    userId: user.userId,
    amount: totalPrice,
    amountUsd: Number((totalPrice / rubRate).toFixed(2)),
    gameKey: game.key,
    gameNameAr: game.name_ar,
    gameNameEn: game.name_en,
    playerId: payload.playerId,
    packageLabel: payload.packageLabel,
    quantity: payload.quantity || null,
    idempotencyKey: idemKey,
    status: "reserved",
  });

  const orderResult = await executeGameTopupOrder({
    game,
    playerId: payload.playerId,
    packageItem: payload.packageItem || null,
    quantity: payload.quantity || null,
    idempotencyKey: idemKey,
  });

  if (!orderResult.success) {
    // Auto-refund full amount immediately on provider failure and mark reserved tx as refunded
    appStore.addBalance(user.userId, totalPrice);
    if (reservedTx?.id && typeof appStore.updateTransactionById === "function") {
      appStore.updateTransactionById(reservedTx.id, {
        status: "refunded",
        refundedAt: new Date().toISOString(),
        refundReason: String(orderResult.error || "provider_failed").slice(0, 200),
      });
    }
    clearUserState(user.userId);
    await safeTelegramCall("gameTopup.orderFailed", () =>
      bot.sendMessage(
        msg.chat.id,
        tr(
          lang,
          `❌ تعذر تنفيذ الطلب حالياً.\n${orderResult.error ? escapeHtml(orderResult.error) + "\n" : ""}♻️ تم إعادة كامل المبلغ إلى رصيدك تلقائياً.`,
          "❌ Order could not be processed right now. Your full balance was refunded automatically."
        ),
        {
          parse_mode: "HTML",
          reply_markup: {
            inline_keyboard: [[{ text: tr(lang, "🔙 رجوع", "🔙 Back"), callback_data: "menu:digital_hub" }]],
          },
        }
      )
    );
    return true;
  }

  const marginPct = Math.max(0, Number(cfg?.profitMarginPercent ?? 25));
  const supplierCostUsd = Number(orderResult.costUsd || 0);
  const profitRub = supplierCostUsd > 0
    ? Math.max(0, Number((totalPrice - supplierCostUsd * rubRate).toFixed(2)))
    : Math.max(0, Number((totalPrice - totalPrice / (1 + marginPct / 100)).toFixed(2)));

  appStore.incrementTransactions(user.userId);
  appStore.addProfit(profitRub);
  const completionFields = {
    profitRub,
    supplierCostUsd,
    providerOrderId: orderResult.orderId,
    provider: orderResult.provider,
    providerStatus: orderResult.status,
    completedAt: new Date().toISOString(),
    status: "completed",
  };
  const tx = (reservedTx?.id && typeof appStore.updateTransactionById === "function")
    ? appStore.updateTransactionById(reservedTx.id, completionFields)
    : appStore.addTransaction({
      type: "game_topup_order",
      serviceKey: "game_topup",
      userId: user.userId,
      amount: totalPrice,
      amountUsd: Number((totalPrice / rubRate).toFixed(2)),
      gameKey: game.key,
      gameNameAr: game.name_ar,
      gameNameEn: game.name_en,
      playerId: payload.playerId,
      packageLabel: payload.packageLabel,
      quantity: payload.quantity || null,
      idempotencyKey: idemKey,
      ...completionFields,
    });

  clearUserState(user.userId);

  try {
    const { publishDigitalOrderSuccess } = require("./channelService");
    publishDigitalOrderSuccess(bot, {
      orderId: tx?.id || orderResult.orderId,
      title: "طلب شحن ألعاب وتطبيقات ناجح",
      sectionLabel: "شحن الألعاب والتطبيقات",
      serviceName: game.name_ar || game.name_en || game.key,
      quantityLabel: payload.packageLabel || String(payload.quantity || 1),
      amountRub: totalPrice,
      amountUsd: Number((totalPrice / rubRate).toFixed(2)),
      userId: user.userId,
      target: String(payload.playerId || ""),
      statusText: "تم التنفيذ بنجاح",
      createdAt: tx?.createdAt || new Date(),
    }).catch(() => {});
  } catch (_) {}

  const providerStatus = tr(lang, "تم التنفيذ وجارٍ الشحن", "Submitted for fulfillment");

  await safeTelegramCall("gameTopup.orderSuccess", () =>
    bot.sendMessage(
      msg.chat.id,
      buildExecutionInvoiceText(lang, {
        orderId: orderResult.orderId,
        gameName: `${game.emoji} ${gameName(lang, game)}`,
        playerId: payload.playerId,
        packageLabel: payload.packageLabel,
        totalPriceLabel: formatPriceForUser(Number(payload.totalPriceUsd || (totalPrice / rubRate)), user),
        providerStatus,
      }),
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [{ text: tr(lang, "🔙 رجوع إلى شحن الألعاب", "🔙 Back to Games"), callback_data: "service:game_topup" }],
            [{ text: tr(lang, "🔙 رجوع إلى الرشق والخدمات", "🔙 Back to Digital Hub"), callback_data: "menu:digital_hub" }],
          ],
        },
      }
    )
  );

  return true;
}

async function handleGameTopupTextInput(bot, msg, appStore) {
  try {
    const state = getUserState(msg.from.id);
    if (!state || (state.name !== "GAME_TOPUP_WAIT_ID" && state.name !== "GAME_TOPUP_WAIT_AMOUNT")) {
      return false;
    }

    const user = appStore.findUserById(msg.from.id) || appStore.getOrCreateUser(msg.from);
    const lang = getUserLang(user);
    const text = String(msg.text || "").trim();
    if (!text) return true;

    if (["cancel", "إلغاء", "الغاء"].includes(text.toLowerCase())) {
      clearUserState(user.userId);
      await safeTelegramCall("gameTopup.cancel", () =>
        bot.sendMessage(msg.chat.id, tr(lang, "تم إلغاء العملية.", "Operation cancelled."))
      );
      return true;
    }

    const catalog = await getGameTopupCatalog();
    const game = getGameByKey(catalog, state.gameKey);
    if (!game) {
      clearUserState(user.userId);
      return true;
    }

    if (state.name === "GAME_TOPUP_WAIT_ID") {
      if (state.isCustom) {
        setUserState(user.userId, "GAME_TOPUP_WAIT_AMOUNT", {
          gameKey: state.gameKey,
          categoryKey: state.categoryKey,
          playerId: text,
        });
        await safeTelegramCall("gameTopup.customAmountPrompt", () =>
          bot.sendMessage(msg.chat.id, buildCustomAmountPrompt(lang, game, user), { parse_mode: "HTML" })
        );
        return true;
      }

      const packageItem = game.packages[Number(state.packageIndex)];
      if (!packageItem) {
        clearUserState(user.userId);
        return true;
      }

      const priceUsd = catalogPriceToUsd(packageItem.priceRub);
      const rubRate = Math.max(1, Number(appStore.getServiceSetting?.("game_topup")?.exchangeRateRubPerUsd || RUB_PER_USD || 85));
      await sendTopupConfirmationInvoice(bot, msg.chat.id, user, {
        gameKey: game.key,
        gameName: gameName(lang, game),
        gameEmoji: game.emoji,
        playerId: text,
        packageItem,
        quantity: 1,
        packageLabel: lang === "ar" ? packageItem.units_ar : packageItem.units_en,
        totalPriceUsd: priceUsd,
        totalPrice: Number((priceUsd * rubRate).toFixed(2)),
        idempotencyKey: `gt_${user.userId}_${Date.now()}`,
      });
      return true;
    }

    if (!/^\d+$/.test(text)) {
      await safeTelegramCall("gameTopup.invalidAmountFormat", () =>
        bot.sendMessage(msg.chat.id, tr(lang, "❌ الرجاء إرسال الكمية أرقام فقط.", "❌ Please send quantity as numbers only."))
      );
      return true;
    }

    const quantity = Number(text);
    if (!Number.isFinite(quantity) || quantity < game.custom.min || quantity > game.custom.max) {
      await safeTelegramCall("gameTopup.invalidAmountRange", () =>
        bot.sendMessage(
          msg.chat.id,
          tr(
            lang,
            `❌ الكمية خارج النطاق المسموح (${game.custom.min} - ${game.custom.max}).`,
            `❌ Quantity out of allowed range (${game.custom.min} - ${game.custom.max}).`
          )
        )
      );
      return true;
    }

    const totalPriceUsd = Number((quantity * catalogPriceToUsd(game.custom.unitPriceRub)).toFixed(2));
    const rubRate = Math.max(1, Number(appStore.getServiceSetting?.("game_topup")?.exchangeRateRubPerUsd || RUB_PER_USD || 85));
    const totalPrice = Number((totalPriceUsd * rubRate).toFixed(2));
    const unitLabel = lang === "ar" ? game.custom.unitLabelAr : game.custom.unitLabelEn;
    await sendTopupConfirmationInvoice(bot, msg.chat.id, user, {
      gameKey: game.key,
      gameName: gameName(lang, game),
      gameEmoji: game.emoji,
      playerId: state.playerId,
      quantity,
      packageLabel: `${quantity} ${unitLabel}`,
      totalPriceUsd,
      totalPrice,
      idempotencyKey: `gt_${user.userId}_${Date.now()}`,
    });
    return true;
  } catch (error) {
    logBotError("handleGameTopupTextInput", error, { userId: msg.from?.id });
    return false;
  }
}

async function handleGameTopupCallback(bot, query, appStore) {
  try {
    const data = String(query.data || "");
    if (data !== "gt:confirm" && data !== "gt:cancel") {
      return false;
    }

    if (!query.__answered) {
      query.__answered = true;
      safeTelegramCall("gameTopup.callback.answer", () => bot.answerCallbackQuery(query.id)).catch(() => {});
    }

    const user = appStore.getOrCreateUser(query.from);
    const lang = getUserLang(user);
    const state = getUserState(user.userId);
    const chatId = query.message.chat.id;
    const messageId = query.message.message_id;

    if (data === "gt:cancel") {
      clearUserState(user.userId);
      await sendOrEditMessage(
        bot,
        chatId,
        tr(lang, "❌ تم إلغاء الطلب.", "❌ Order canceled."),
        { inline_keyboard: [[{ text: tr(lang, "🔙 رجوع", "🔙 Back"), callback_data: "service:game_topup" }]] },
        messageId,
        "gameTopup.cancelByCallback"
      );
      return true;
    }

    if (!state || state.name !== "GAME_TOPUP_READY_CONFIRM") {
      await safeTelegramCall("gameTopup.confirm.missingState", () =>
        bot.answerCallbackQuery(query.id, {
          text: tr(lang, "انتهت الجلسة، ابدأ من جديد.", "Session expired, start again."),
          show_alert: true,
        })
      );
      return true;
    }

    const msg = { ...query.message, from: query.from, text: "" };
    return processTopupOrder(bot, msg, appStore, state);
  } catch (error) {
    logBotError("handleGameTopupCallback", error, { userId: query.from?.id, data: query.data });
    return true;
  }
}

module.exports = {
  sendGameTopupCategoriesMenu,
  sendGameTopupGamesMenu,
  sendGameTopupPackagesMenu,
  startGameTopupIdInput,
  handleGameTopupTextInput,
  handleGameTopupCallback,
  isGameTopupProviderConfigured: isProviderConfigured,
};



