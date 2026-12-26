const CUSTOM_EMOJI_SLOTS = [
  // Card slots (القائمة الرئيسية)
  { key: "card_home", group: "card", labelAr: "🏠 أيقونة القائمة الرئيسية", fallback: "🏠" },
  { key: "card_greet", group: "card", labelAr: "💙 أيقونة الترحيب (أهلاً بك)", fallback: "💙" },
  { key: "card_id", group: "card", labelAr: "👤 أيقونة المعرف (الآيدي)", fallback: "👤" },
  { key: "card_balance", group: "card", labelAr: "💰 أيقونة الرصيد", fallback: "💰" },
  { key: "card_brand_left", group: "card", labelAr: "♠️ أيقونة يمين اسم البوت", fallback: "♠️" },
  { key: "card_brand_right", group: "card", labelAr: "🧡 أيقونة يسار اسم البوت", fallback: "♠️" },

  // Main Menu Button slots (أزرار القائمة الرئيسية)
  { key: "btn_telegram", group: "btn", labelAr: "✈️ زر جاهز Telegram", fallback: "✈️" },
  { key: "btn_whatsapp", group: "btn", labelAr: "🟢 زر جاهز WhatsApp", fallback: "🟢" },
  { key: "btn_transfer", group: "btn", labelAr: "🔄 زر تحويل الرصيد", fallback: "🔄" },
  { key: "btn_topup", group: "btn", labelAr: "💰 زر شحن الرصيد", fallback: "💰" },
  { key: "btn_smm", group: "btn", labelAr: "🚀 زر الرشق وشحن الألعاب", fallback: "🚀" },
  { key: "btn_account", group: "btn", labelAr: "🪪 زر حسابي", fallback: "🪪" },
  { key: "btn_api_key", group: "btn", labelAr: "🔑 زر API KEY", fallback: "🔑" },
  { key: "btn_support", group: "btn", labelAr: "🛡️ زر الدعم والمساعدة", fallback: "🛡️" },
  { key: "btn_policy", group: "btn", labelAr: "📜 زر سياسة الاستخدام", fallback: "📜" },
  { key: "btn_more", group: "btn", labelAr: "🎛️ زر المزيد ...", fallback: "🎛️" },
  { key: "btn_webapp", group: "btn", labelAr: "📱 زر التطبيق المصغر", fallback: "📱" },
  { key: "btn_admin", group: "btn", labelAr: "👑 زر لوحة الإدارة", fallback: "👑" },
];

const SLOT_BY_KEY = new Map(CUSTOM_EMOJI_SLOTS.map((s) => [s.key, s]));

let runtimeConfig = buildDefaultCustomEmojisConfig();
let runtimeFallbackBlocked = false;

function isValidCustomEmojiId(raw) {
  return /^\d{15,25}$/.test(String(raw || "").trim());
}

function sanitizeCustomEmojiId(raw) {
  const s = String(raw || "").trim();
  return isValidCustomEmojiId(s) ? s : "";
}

function buildDefaultCustomEmojisConfig() {
  const slots = {};
  for (const slot of CUSTOM_EMOJI_SLOTS) {
    const envName = `EMOJI_${slot.key.toUpperCase()}`;
    slots[slot.key] = sanitizeCustomEmojiId(process.env[envName] || "");
  }
  const hasAnyEnv = Object.values(slots).some(Boolean);
  const envEnabled = String(process.env.CUSTOM_EMOJIS_ENABLED || "").trim().toLowerCase();
  return {
    enabled: envEnabled === "false" ? false : (envEnabled === "true" || hasAnyEnv || true),
    botBrandLabel: String(process.env.BOT_BRAND_DISPLAY || "TᴏᴘSɪᴍ | API").trim() || "TᴏᴘSɪᴍ | API",
    slots,
  };
}

function normalizeCustomEmojisConfig(raw = null) {
  const defaults = buildDefaultCustomEmojisConfig();
  const src = raw && typeof raw === "object" ? raw : {};
  const srcSlots = src.slots && typeof src.slots === "object" ? src.slots : {};
  const mergedSlots = {};
  for (const slot of CUSTOM_EMOJI_SLOTS) {
    mergedSlots[slot.key] = sanitizeCustomEmojiId(srcSlots[slot.key] || defaults.slots[slot.key] || "");
  }
  return {
    enabled: src.enabled !== undefined ? Boolean(src.enabled) : defaults.enabled,
    botBrandLabel: String(src.botBrandLabel || defaults.botBrandLabel || "TᴏᴘSɪᴍ | API").trim() || "TᴏᴘSɪᴍ | API",
    slots: mergedSlots,
  };
}

function setRuntimeCustomEmojisConfig(cfg) {
  runtimeConfig = normalizeCustomEmojisConfig(cfg);
  runtimeFallbackBlocked = false;
  return runtimeConfig;
}

function getRuntimeCustomEmojisConfig() {
  return runtimeConfig;
}

function markCustomEmojisUnsupportedForRuntime() {
  runtimeFallbackBlocked = true;
}

function clearRuntimeCustomEmojisBlock() {
  runtimeFallbackBlocked = false;
}

function canUseAnimatedCustomEmojis(cfg = runtimeConfig) {
  if (runtimeFallbackBlocked) return false;
  return Boolean(cfg && cfg.enabled !== false);
}

function getSlotMeta(slotKey) {
  return SLOT_BY_KEY.get(slotKey) || { key: slotKey, fallback: "", labelAr: slotKey };
}

function renderCardEmoji(slotKey, overrideFallback = null, cfg = runtimeConfig) {
  const meta = getSlotMeta(slotKey);
  const fallback = overrideFallback || meta.fallback || "";
  const id = sanitizeCustomEmojiId(cfg?.slots?.[slotKey]);
  if (canUseAnimatedCustomEmojis(cfg) && id) {
    return `<tg-emoji emoji-id="${id}">${fallback}</tg-emoji>`;
  }
  return fallback;
}

function buildMenuButton(labelText, slotKey, buttonProps = {}, cfg = runtimeConfig) {
  const meta = getSlotMeta(slotKey);
  const fallback = meta.fallback || "";
  const id = sanitizeCustomEmojiId(cfg?.slots?.[slotKey]);
  if (canUseAnimatedCustomEmojis(cfg) && id) {
    return {
      text: String(labelText || "").trim(),
      ...buttonProps,
      icon_custom_emoji_id: id,
    };
  }
  const cleanLabel = String(labelText || "").trim();
  return {
    text: fallback ? `${fallback} ${cleanLabel}` : cleanLabel,
    ...buttonProps,
  };
}

function stripCustomEmojisFromHtml(htmlText) {
  return String(htmlText || "").replace(/<tg-emoji\s+emoji-id=["'][^"']*["']>([\s\S]*?)<\/tg-emoji>/gi, "$1");
}

function stripCustomEmojiIconsFromMarkup(replyMarkup) {
  if (!replyMarkup || !Array.isArray(replyMarkup.inline_keyboard)) {
    return replyMarkup;
  }
  return {
    ...replyMarkup,
    inline_keyboard: replyMarkup.inline_keyboard.map((row) =>
      Array.isArray(row)
        ? row.map((btn) => {
            if (!btn || typeof btn !== "object") return btn;
            if (!btn.icon_custom_emoji_id) return btn;
            const copy = { ...btn };
            delete copy.icon_custom_emoji_id;
            const slotKey = matchButtonSlotFromText(copy.text);
            const fallback = slotKey ? getSlotMeta(slotKey).fallback : "";
            if (fallback && copy.text && !String(copy.text).startsWith(fallback)) {
              copy.text = `${fallback} ${copy.text}`;
            }
            return copy;
          })
        : row
    ),
  };
}

function isCustomEmojiTelegramError(error) {
  if (!error) return false;
  const msg = String(error.message || error.response?.body?.description || error).toLowerCase();
  return (
    msg.includes("custom_emoji") ||
    msg.includes("document_invalid") ||
    msg.includes("emoji-id") ||
    msg.includes("emoji_id") ||
    msg.includes("icon_custom_emoji_id") ||
    msg.includes("button_user_invalid") ||
    msg.includes("collectible") ||
    msg.includes("premium") ||
    msg.includes("tg-emoji")
  );
}

function matchButtonSlotFromText(btnText) {
  const txt = String(btnText || "").toLowerCase();
  if (!txt) return null;
  if (txt.includes("whatsapp") || txt.includes("واتس")) return "btn_whatsapp";
  if (txt.includes("telegram") || txt.includes("تيلي") || txt.includes("تلي")) return "btn_telegram";
  if (txt.includes("شحن الرصيد") || txt.includes("add funds") || txt.includes("deposit") || txt.includes("topup")) return "btn_topup";
  if (txt.includes("تحويل") || txt.includes("transfer")) return "btn_transfer";
  if (txt.includes("رشق") || txt.includes("boost") || txt.includes("ألعاب") || txt.includes("العاب")) return "btn_smm";
  if (txt.includes("حساب") || txt.includes("account") || txt.includes("profile")) return "btn_account";
  if (txt.includes("api")) return "btn_api_key";
  if (txt.includes("دعم") || txt.includes("support") || txt.includes("مساعدة")) return "btn_support";
  if (txt.includes("سياسة") || txt.includes("policy") || txt.includes("استخدام")) return "btn_policy";
  if (txt.includes("المزيد") || txt.includes("more")) return "btn_more";
  if (txt.includes("مصغر") || txt.includes("app") || txt.includes("تطبيق")) return "btn_webapp";
  if (txt.includes("إدارة") || txt.includes("ادارة") || txt.includes("admin")) return "btn_admin";
  return null;
}

function extractCustomEmojisFromTelegramMessage(msg) {
  const buttonAssignments = {};
  const entityIds = [];
  const rawEntities = []
    .concat(Array.isArray(msg?.entities) ? msg.entities : [])
    .concat(Array.isArray(msg?.caption_entities) ? msg.caption_entities : []);

  const textBody = String(msg?.text || msg?.caption || "");
  for (const ent of rawEntities) {
    if (ent && ent.type === "custom_emoji" && isValidCustomEmojiId(ent.custom_emoji_id)) {
      const id = String(ent.custom_emoji_id).trim();
      const around = textBody.slice(Math.max(0, Number(ent.offset || 0) - 25), Number(ent.offset || 0) + 25);
      entityIds.push({ id, around });
    }
  }

  const rows = msg?.reply_markup?.inline_keyboard;
  if (Array.isArray(rows)) {
    for (const row of rows) {
      if (!Array.isArray(row)) continue;
      for (const btn of row) {
        if (btn && isValidCustomEmojiId(btn.icon_custom_emoji_id)) {
          const slotKey = matchButtonSlotFromText(btn.text);
          if (slotKey && !buttonAssignments[slotKey]) {
            buttonAssignments[slotKey] = String(btn.icon_custom_emoji_id).trim();
          }
        }
      }
    }
  }

  // Also try smart contextual mapping for card entities
  const cardAssignments = {};
  const unmatchedEntityIds = [];
  for (const item of entityIds) {
    const line = item.around;
    if (!cardAssignments.card_home && (line.includes("الرئيسية") || line.toLowerCase().includes("main"))) {
      cardAssignments.card_home = item.id;
    } else if (!cardAssignments.card_greet && (line.includes("أهلاً") || line.includes("اهلا") || line.toLowerCase().includes("welcome"))) {
      cardAssignments.card_greet = item.id;
    } else if (!cardAssignments.card_id && (/:\s*\d{5,}/.test(line) || line.includes("المعرف") || line.includes("ID"))) {
      cardAssignments.card_id = item.id;
    } else if (!cardAssignments.card_balance && (/\$|₽|YER|SAR|الرصيد|Balance/i.test(line))) {
      cardAssignments.card_balance = item.id;
    } else if (!cardAssignments.card_brand_left && /(?:TECH|TopSIM|API|♠|ᴛᴏᴘ|ᴛᴇᴄʜ)/i.test(line)) {
      cardAssignments.card_brand_left = item.id;
    } else if (!cardAssignments.card_brand_right && /(?:TECH|TopSIM|API|♠|ᴛᴏᴘ|ᴛᴇᴄʜ)/i.test(line)) {
      cardAssignments.card_brand_right = item.id;
    } else {
      unmatchedEntityIds.push(item.id);
    }
  }

  return {
    buttonAssignments,
    cardAssignments,
    entityIds: entityIds.map((e) => e.id),
    unmatchedEntityIds,
  };
}

function buildCustomEmojiHub(appStore) {
  const cfg = typeof appStore?.getCustomEmojisConfig === "function"
    ? appStore.getCustomEmojisConfig()
    : getRuntimeCustomEmojisConfig();
  const slots = cfg.slots || {};
  const configuredCount = CUSTOM_EMOJI_SLOTS.filter((s) => isValidCustomEmojiId(slots[s.key])).length;

  const lines = [
    "✨ <b>إدارة الرموز المتحركة وأيقونات الأزرار</b>",
    "━━━━━━━━━━━━━━━━━━━",
    `🚦 <b>الحالة:</b> ${cfg.enabled ? "🟢 <b>مفعّل</b>" : "🔴 <b>متوقف (يستخدم الإيموجي العادي)</b>"}`,
    `🏷 <b>اسم البوت بالبطاقة:</b> <code>${String(cfg.botBrandLabel || "TᴏᴘSɪᴍ | API")}</code>`,
    `🧩 <b>الخانات المضبوطة:</b> <code>${configuredCount}</code> / <code>${CUSTOM_EMOJI_SLOTS.length}</code>`,
    "━━━━━━━━━━━━━━━━━━━",
    "💡 <i>ملاحظة تيليجرام:</i> لإظهار الأيقونات المتحركة في الأزرار والرسائل يجب أن يكون حساب المالك مشتركاً في <b>Telegram Premium</b> أو يمتلك البوت معرف <b>Fragment</b>. إذا لم يتوفر ذلك سيعرض البوت الإيموجي العادي تلقائياً بدون أي تعطل.",
    "",
    ...CUSTOM_EMOJI_SLOTS.slice(0, 12).map((s) => {
      const has = isValidCustomEmojiId(slots[s.key]);
      return `${has ? "✅" : "⬜"} ${s.labelAr}${has ? ` (<code>${slots[s.key]}</code>)` : ""}`;
    }),
  ];

  const slotButtons = [
    ["card_home", "🏠 القائمة الرئيسية"],
    ["card_greet", "💙 أهلاً بك"],
    ["card_id", "👤 أيقونة الآيدي"],
    ["card_balance", "💰 أيقونة الرصيد"],
    ["card_brand_left", "♠️ يمين الاسم"],
    ["card_brand_right", "🧡 يسار الاسم"],
    ["btn_telegram", "✈️ جاهز Telegram"],
    ["btn_whatsapp", "🟢 جاهز WhatsApp"],
    ["btn_topup", "💰 شحن الرصيد"],
    ["btn_transfer", "🔄 تحويل الرصيد"],
    ["btn_smm", "🚀 الرشق والألعاب"],
    ["btn_account", "🪪 حسابي"],
    ["btn_api_key", "🔑 API KEY"],
    ["btn_support", "🛡️ الدعم"],
    ["btn_policy", "📜 السياسة"],
    ["btn_more", "🎛️ المزيد"],
    ["btn_webapp", "📱 التطبيق المصغر"],
    ["btn_admin", "👑 لوحة الإدارة"],
  ];

  const slotRows = [];
  for (let i = 0; i < slotButtons.length; i += 2) {
    const row = [slotButtons[i], slotButtons[i + 1]]
      .filter(Boolean)
      .map(([key, label]) => ({
        text: `${isValidCustomEmojiId(slots[key]) ? "✅ " : ""}${label}`,
        callback_data: `admin:emoji_slot:${key}`,
      }));
    slotRows.push(row);
  }

  return {
    text: lines.join("\n"),
    keyboard: {
      inline_keyboard: [
        [
          { text: "📥 استيراد تلقائي (حوّل رسالة هنا)", callback_data: "admin:emoji_import", style: "success" },
        ],
        [
          { text: cfg.enabled ? "🔴 إيقاف المتحركة" : "🟢 تفعيل المتحركة", callback_data: "admin:emoji_toggle" },
          { text: "✏️ تعديل اسم البطاقة", callback_data: "admin:emoji_brand" },
        ],
        ...slotRows,
        [
          { text: "👁 معاينة القائمة", callback_data: "admin:emoji_preview", style: "primary" },
          { text: "🗑 تصفير الكل", callback_data: "admin:emoji_reset", style: "danger" },
        ],
        [
          { text: "🔙 العودة للوحة الإدارة", callback_data: "admin:panel" },
        ],
      ],
    },
  };
}

module.exports = {
  CUSTOM_EMOJI_SLOTS,
  isValidCustomEmojiId,
  sanitizeCustomEmojiId,
  buildDefaultCustomEmojisConfig,
  normalizeCustomEmojisConfig,
  setRuntimeCustomEmojisConfig,
  getRuntimeCustomEmojisConfig,
  markCustomEmojisUnsupportedForRuntime,
  clearRuntimeCustomEmojisBlock,
  canUseAnimatedCustomEmojis,
  renderCardEmoji,
  buildMenuButton,
  stripCustomEmojisFromHtml,
  stripCustomEmojiIconsFromMarkup,
  isCustomEmojiTelegramError,
  extractCustomEmojisFromTelegramMessage,
  buildCustomEmojiHub,
};
