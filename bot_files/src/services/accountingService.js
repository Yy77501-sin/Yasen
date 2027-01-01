const crypto = require("crypto");
const {
  PAYMENTS_ARCHIVE_PATH,
  ACCOUNTING_LEDGER_PATH,
} = require("../config");
const { loadData, saveData } = require("./jsonStorage");

const LINE = "━━━━━━━━━━━━━━━━━━━";

const WALLET_DEFS = [
  { key: "jeeb", labelAr: "محفظة جيب", icon: "📲", currency: "YER" },
  { key: "kuraimi_bank", labelAr: "حساب بنك الكريمي", icon: "🏦", currency: "YER" },
  { key: "kuraimi_pos", labelAr: "نقطة مشتريات كريمي", icon: "🏪", currency: "YER" },
  { key: "binance", labelAr: "باينانس باي (ID)", icon: "💸", currency: "USD" },
  { key: "stars", labelAr: "نجوم تيليجرام", icon: "⭐", currency: "XTR" },
  { key: "crypto", labelAr: "العملات الرقمية (Crypto)", icon: "🪙", currency: "USD" },
  { key: "manual_admin", labelAr: "إضافات/تحصيل يدوي", icon: "👤", currency: "USD" },
  { key: "cash_other", labelAr: "صندوق / أخرى", icon: "💼", currency: "USD" },
];

const DEPT_DEFS = [
  { key: "tg", labelAr: "قسم تيليجرام (TG)", icon: "✈️", serviceKey: "telegram_ready" },
  { key: "wa", labelAr: "قسم واتساب (WA)", icon: "🟢", serviceKey: "whatsapp_ready" },
  { key: "smm", labelAr: "قسم الرشق (SMM)", icon: "🚀", serviceKey: "social_boost" },
];

function round2(n) {
  const num = Number(n || 0);
  if (!Number.isFinite(num)) return 0;
  return Number(num.toFixed(2));
}

function round4(n) {
  const num = Number(n || 0);
  if (!Number.isFinite(num)) return 0;
  return Number(num.toFixed(4));
}

function getRubPerUsd() {
  return Math.max(1, Number(process.env.RUB_PER_USD || 85));
}

function getYerPerUsd(appStore = null) {
  const jeebSettings = appStore && typeof appStore.getJeebSettings === "function"
    ? appStore.getJeebSettings()
    : {};
  return Math.max(1, Number(jeebSettings.yerPerUsd || process.env.JEEB_YER_PER_USD || process.env.YER_PER_USD || 550));
}

function normalizeWalletKey(raw) {
  const s = String(raw || "").toLowerCase().trim();
  if (!s) return "cash_other";
  if (s.includes("jeeb") || s.includes("jaib") || s.includes("جيب")) return "jeeb";
  if (s.includes("kuraimi_bank") || s.includes("حساب بنك الكريمي") || s.includes("حساب الكريمي")) return "kuraimi_bank";
  if (s.includes("kuraimi") || s.includes("كريمي")) return "kuraimi_pos";
  if (s.includes("binance") || s.includes("باينانس")) return "binance";
  if (s.includes("star") || s.includes("xtr") || s.includes("نجوم")) return "stars";
  if (s.includes("crypto") || s.includes("cryptomus") || s.includes("usdt") || s.includes("ton") || s.includes("btc") || s.includes("trx")) return "crypto";
  if (s.includes("admin") || s.includes("manual") || s.includes("يدوي")) return "manual_admin";
  return "cash_other";
}

function classifyDepartment(tx) {
  if (!tx || typeof tx !== "object") return "other";
  const type = String(tx.type || "").toLowerCase();
  const svc = String(tx.serviceKey || tx.details?.service || "").toLowerCase();
  const code = String(tx.serviceCode || "").toLowerCase();

  if (type.includes("wa_ready") || svc === "whatsapp_ready" || svc === "wa" || code === "wa") {
    return "wa";
  }
  if (type.includes("tg_ready") || svc === "telegram_ready" || svc === "tg" || code === "tg") {
    return "tg";
  }
  if (type.includes("smm") || type.includes("social_boost") || svc === "social_boost") {
    return "smm";
  }
  if (type.startsWith("topup_") || svc === "balance_topup") {
    return "topup";
  }
  return "other";
}

function getRangeStartMs(range = "all") {
  const now = new Date();
  const r = String(range || "all").toLowerCase();
  if (r === "today") {
    return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  }
  if (r === "7d") {
    return Date.now() - 7 * 24 * 60 * 60 * 1000;
  }
  if (r === "30d") {
    return Date.now() - 30 * 24 * 60 * 60 * 1000;
  }
  return 0;
}

function isWithinRange(isoOrDate, range = "all") {
  const startMs = getRangeStartMs(range);
  if (!startMs) return true;
  const ms = Date.parse(isoOrDate || "");
  return Number.isFinite(ms) && ms >= startMs;
}

function escapeHtml(text) {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function csvCell(val) {
  const s = String(val === undefined || val === null ? "" : val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function normalizeStatusCategory(rawStatus) {
  const st = String(rawStatus || "completed").toLowerCase();
  if (st.includes("cancel") || st.includes("refund")) return "cancelled";
  if (st.includes("fail") || st.includes("err")) return "failed";
  if (st.includes("pend") || st.includes("wait") || st.includes("review")) return "pending";
  return "completed";
}

function buildDefaultLedger() {
  const accounts = {};
  for (const w of WALLET_DEFS) {
    accounts[w.key] = {
      key: w.key,
      labelAr: w.labelAr,
      icon: w.icon,
      currency: w.currency,
      openingBalanceUsd: 0,
      openingBalanceLocal: 0,
      updatedAt: null,
    };
  }
  return {
    version: 1,
    accounts,
    suppliers: {},
    journal: [],
    meta: {
      createdAt: new Date().toISOString(),
      lastSyncedAt: null,
      lastBackupAt: null,
    },
  };
}

function buildDefaultArchive() {
  return {
    version: 1,
    records: [],
    updatedAt: new Date().toISOString(),
  };
}

class AccountingService {
  constructor() {
    this.archive = buildDefaultArchive();
    this.ledger = buildDefaultLedger();
    this.paymentDedupSet = new Set();
    this.journalDedupSet = new Set();
    this.load();
  }

  load() {
    const rawArchive = loadData(PAYMENTS_ARCHIVE_PATH, null);
    if (rawArchive && Array.isArray(rawArchive.records)) {
      this.archive = {
        version: 1,
        records: rawArchive.records,
        updatedAt: rawArchive.updatedAt || new Date().toISOString(),
      };
    } else {
      this.archive = buildDefaultArchive();
    }

    const rawLedger = loadData(ACCOUNTING_LEDGER_PATH, null);
    const defLedger = buildDefaultLedger();
    if (rawLedger && typeof rawLedger === "object") {
      const mergedAccounts = { ...defLedger.accounts };
      for (const [k, v] of Object.entries(rawLedger.accounts || {})) {
        if (!v || typeof v !== "object") continue;
        mergedAccounts[k] = {
          ...(mergedAccounts[k] || { key: k, labelAr: k, icon: "💼", currency: "USD" }),
          ...v,
          key: k,
          openingBalanceUsd: round2(v.openingBalanceUsd),
          openingBalanceLocal: round2(v.openingBalanceLocal),
        };
      }
      this.ledger = {
        version: 1,
        accounts: mergedAccounts,
        suppliers: rawLedger.suppliers && typeof rawLedger.suppliers === "object" ? { ...rawLedger.suppliers } : {},
        journal: Array.isArray(rawLedger.journal) ? rawLedger.journal : [],
        meta: {
          ...defLedger.meta,
          ...(rawLedger.meta || {}),
        },
      };
    } else {
      this.ledger = defLedger;
    }

    this.rebuildIndexes();
  }

  rebuildIndexes() {
    this.paymentDedupSet = new Set();
    for (const r of this.archive.records) {
      if (!r) continue;
      if (r.dedupKey) this.paymentDedupSet.add(String(r.dedupKey).toLowerCase());
      if (r.method && r.refId) {
        this.paymentDedupSet.add(`${String(r.method).toLowerCase()}:${String(r.refId).toLowerCase()}`);
      }
      if (r.method && r.claimedTxId) {
        this.paymentDedupSet.add(`${String(r.method).toLowerCase()}:${String(r.claimedTxId).toLowerCase()}`);
      }
      if (r.method && Array.isArray(r.altRefIds)) {
        for (const alt of r.altRefIds) {
          const cleanAlt = String(alt || "").trim().toLowerCase();
          if (cleanAlt) this.paymentDedupSet.add(`${String(r.method).toLowerCase()}:${cleanAlt}`);
        }
      }
    }

    this.journalDedupSet = new Set();
    for (const e of this.ledger.journal) {
      if (e && e.dedupKey) this.journalDedupSet.add(String(e.dedupKey).toLowerCase());
    }
  }

  persistArchive(options = {}) {
    this.archive.updatedAt = new Date().toISOString();
    saveData(PAYMENTS_ARCHIVE_PATH, this.archive, options);
  }

  persistLedger(options = {}) {
    saveData(ACCOUNTING_LEDGER_PATH, this.ledger, options);
  }

  flushAll() {
    this.persistArchive({ immediate: true });
    this.persistLedger({ immediate: true });
  }

  resetAll({ preserveSuppliers = true } = {}) {
    this.archive = buildDefaultArchive();
    const def = buildDefaultLedger();
    const nextSuppliers = {};
    if (preserveSuppliers) {
      for (const [k, s] of Object.entries(this.ledger.suppliers || {})) {
        if (!s || typeof s !== "object") continue;
        nextSuppliers[k] = {
          ...s,
          openingBalanceUsd: 0,
          totalFundedUsd: 0,
          lastLiveBalanceUsd: null,
          lastLiveBalanceRaw: null,
          lastLiveBalanceAt: null,
          updatedAt: null,
        };
      }
    }
    this.ledger = {
      ...def,
      suppliers: nextSuppliers,
    };
    this.rebuildIndexes();
    this.flushAll();
    return { ok: true };
  }

  // --- Unlimited Anti-Duplicate Payment Archive (ALL wallets forever) ---
  makePaymentDedupKey(method, refId) {
    const m = normalizeWalletKey(method);
    const ref = String(refId || "").trim().toLowerCase();
    if (!ref) return "";
    return `${m}:${ref}`;
  }

  isPaymentArchived(method, refId) {
    const key = this.makePaymentDedupKey(method, refId);
    if (!key) return false;
    return this.paymentDedupSet.has(key);
  }

  findArchivedPayment(method, refId) {
    const key = this.makePaymentDedupKey(method, refId);
    if (!key) return null;
    for (let i = this.archive.records.length - 1; i >= 0; i -= 1) {
      const r = this.archive.records[i];
      if (!r) continue;
      if (
        String(r.dedupKey || "").toLowerCase() === key ||
        `${String(r.method || "").toLowerCase()}:${String(r.refId || "").toLowerCase()}` === key ||
        (r.claimedTxId && `${String(r.method || "").toLowerCase()}:${String(r.claimedTxId).toLowerCase()}` === key) ||
        (Array.isArray(r.altRefIds) && r.altRefIds.some((alt) => `${String(r.method || "").toLowerCase()}:${String(alt || "").trim().toLowerCase()}` === key))
      ) {
        return r;
      }
    }
    return null;
  }

  archivePayment(entry = {}, options = {}) {
    const method = normalizeWalletKey(entry.method || entry.gatewayMethod || "cash_other");
    const rawRef = String(
      entry.refId || entry.chargeId || entry.txId || entry.normalizedTxId || entry.invoiceId || entry.orderId || ""
    ).trim();
    const dedupKey = entry.dedupKey
      ? String(entry.dedupKey).trim().toLowerCase()
      : (rawRef ? this.makePaymentDedupKey(method, rawRef) : "");

    if (dedupKey && this.paymentDedupSet.has(dedupKey)) {
      return { record: this.findArchivedPayment(method, rawRef) || null, isDuplicate: true };
    }

    const altRefIds = Array.isArray(entry.altRefIds)
      ? [...new Set(entry.altRefIds.map((x) => String(x || "").trim().toLowerCase()).filter(Boolean))]
      : [];
    const altDupRef = altRefIds.find((alt) => this.isPaymentArchived(method, alt));
    if (altDupRef) {
      return { record: this.findArchivedPayment(method, altDupRef) || null, isDuplicate: true };
    }

    const record = {
      id: entry.id ? String(entry.id) : `pay_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`,
      dedupKey: dedupKey || `pay_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`,
      method,
      refId: rawRef,
      ...(altRefIds.length ? { altRefIds } : {}),
      claimedTxId: entry.claimedTxId ? String(entry.claimedTxId).trim().toLowerCase() : "",
      userId: entry.userId ? Number(entry.userId) : null,
      senderPhone: String(entry.senderPhone || "").trim(),
      amountLocal: round2(entry.amountLocal),
      currency: String(entry.currency || (method === "jeeb" || method === "kuraimi_pos" ? "YER" : "USD")).toUpperCase(),
      amountUsd: round2(entry.amountUsd),
      amountRub: round2(entry.amountRub),
      status: String(entry.status || (entry.userId ? "claimed" : "received")).toLowerCase(),
      source: String(entry.source || "bot"),
      rawPreview: String(entry.rawPreview || "").slice(0, 260),
      receivedAt: entry.receivedAt || new Date().toISOString(),
      claimedAt: entry.claimedAt || (entry.userId ? new Date().toISOString() : null),
    };

    // NEVER truncate/slice — stored permanently to guarantee zero replay across all wallets
    this.archive.records.push(record);
    if (record.dedupKey) this.paymentDedupSet.add(record.dedupKey);
    if (record.refId) this.paymentDedupSet.add(`${record.method}:${record.refId.toLowerCase()}`);
    if (record.claimedTxId) this.paymentDedupSet.add(`${record.method}:${record.claimedTxId.toLowerCase()}`);
    for (const alt of altRefIds) {
      this.paymentDedupSet.add(`${record.method}:${alt}`);
    }

    if (!options.skipPersist) {
      this.persistArchive({ immediate: Boolean(options.immediate) });
    }
    return { record, isDuplicate: false };
  }

  markArchivedPaymentClaimed(method, refId, userId, extras = {}) {
    const rec = this.findArchivedPayment(method, refId);
    if (!rec) return null;
    rec.status = "claimed";
    rec.userId = Number(userId || rec.userId || 0) || null;
    rec.claimedAt = new Date().toISOString();
    if (extras.claimedTxId) {
      rec.claimedTxId = String(extras.claimedTxId).trim().toLowerCase();
      this.paymentDedupSet.add(`${rec.method}:${rec.claimedTxId}`);
    }
    if (Array.isArray(extras.altRefIds) && extras.altRefIds.length) {
      const merged = new Set([...(Array.isArray(rec.altRefIds) ? rec.altRefIds : [])]);
      for (const alt of extras.altRefIds) {
        const cleanAlt = String(alt || "").trim().toLowerCase();
        if (cleanAlt) {
          merged.add(cleanAlt);
          this.paymentDedupSet.add(`${rec.method}:${cleanAlt}`);
        }
      }
      rec.altRefIds = [...merged];
    }
    if (extras.amountUsd) rec.amountUsd = round2(extras.amountUsd);
    if (extras.amountRub) rec.amountRub = round2(extras.amountRub);
    this.persistArchive({ immediate: true });
    return rec;
  }

  getArchivedPayments(options = {}) {
    const method = options.method && options.method !== "all" ? normalizeWalletKey(options.method) : "";
    const query = String(options.query || "").trim().toLowerCase();
    const status = String(options.status || "").trim().toLowerCase();
    const limit = Math.min(200, Math.max(1, Number(options.limit || 50)));
    const page = Math.max(0, Number(options.page || 0));

    let list = this.archive.records;
    if (method || query || status) {
      list = list.filter((r) => {
        if (!r) return false;
        if (method && normalizeWalletKey(r.method) !== method) return false;
        if (status && String(r.status || "").toLowerCase() !== status) return false;
        if (query) {
          const hay = `${r.refId || ""} ${r.claimedTxId || ""} ${r.senderPhone || ""} ${r.userId || ""} ${r.rawPreview || ""} ${r.amountLocal || ""}`.toLowerCase();
          if (!hay.includes(query)) return false;
        }
        return true;
      });
    }

    const total = list.length;
    const reversed = [...list].reverse();
    const slice = reversed.slice(page * limit, (page + 1) * limit);
    return { total, page, limit, records: slice };
  }

  // --- Suppliers Registry Sync ---
  syncSuppliersFromAppStore(appStore) {
    if (!appStore) return;
    let changed = false;

    const upsert = (key, meta) => {
      if (!key) return;
      const existing = this.ledger.suppliers[key];
      if (!existing) {
        this.ledger.suppliers[key] = {
          key,
          name: meta.name || key,
          department: meta.department || "other",
          baseUrl: meta.baseUrl || "",
          enabled: meta.enabled !== false,
          custom: Boolean(meta.custom),
          openingBalanceUsd: 0,
          totalFundedUsd: 0,
          lastLiveBalanceUsd: null,
          lastLiveBalanceRaw: null,
          lastLiveCurrency: "USD",
          lastLiveBalanceAt: null,
          notes: "",
          createdAt: new Date().toISOString(),
        };
        changed = true;
      } else {
        if (meta.name && existing.name !== meta.name && !existing.custom) {
          existing.name = meta.name;
          changed = true;
        }
        if (meta.baseUrl && existing.baseUrl !== meta.baseUrl) {
          existing.baseUrl = meta.baseUrl;
          changed = true;
        }
        if (meta.department && existing.department !== meta.department) {
          existing.department = meta.department;
          changed = true;
        }
        if (meta.enabled !== undefined && existing.enabled !== (meta.enabled !== false)) {
          existing.enabled = meta.enabled !== false;
          changed = true;
        }
      }
    };

    const tg = appStore.getTgReadyProviders ? appStore.getTgReadyProviders() : {};
    for (const [k, p] of Object.entries(tg || {})) {
      if (!p) continue;
      upsert(k, { name: p.name || k, department: "tg", baseUrl: p.baseUrl || "", enabled: p.enabled });
    }
    const wa = appStore.getWaReadyProviders ? appStore.getWaReadyProviders() : {};
    for (const [k, p] of Object.entries(wa || {})) {
      if (!p) continue;
      upsert(k, { name: p.name || k, department: "wa", baseUrl: p.baseUrl || "", enabled: p.enabled });
    }
    const smm = appStore.getSmmProviders ? appStore.getSmmProviders() : [];
    for (const p of smm || []) {
      if (!p) continue;
      const sk = String(p.id || p.name || "").trim();
      if (sk) {
        upsert(sk, { name: p.name || sk, department: "smm", baseUrl: p.url || "", enabled: p.enabled });
      }
    }

    if (changed) {
      this.persistLedger();
    }
  }

  addCustomSupplier({ name, department = "other", openingBalanceUsd = 0, notes = "" }) {
    const cleanName = String(name || "").trim();
    if (!cleanName) throw new Error("اسم المورد مطلوب.");
    const key = `sup_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    this.ledger.suppliers[key] = {
      key,
      name: cleanName,
      department: ["tg", "wa", "smm", "other"].includes(department) ? department : "other",
      baseUrl: "",
      enabled: true,
      custom: true,
      openingBalanceUsd: round2(openingBalanceUsd),
      totalFundedUsd: 0,
      lastLiveBalanceUsd: null,
      lastLiveBalanceRaw: null,
      lastLiveCurrency: "USD",
      lastLiveBalanceAt: null,
      notes: String(notes || "").slice(0, 240),
      createdAt: new Date().toISOString(),
    };
    this.persistLedger({ immediate: true });
    return this.ledger.suppliers[key];
  }

  updateSupplierLiveBalance(supplierKey, { balanceRaw, currency = "USD", usdApprox = null }) {
    const sup = this.ledger.suppliers[supplierKey];
    if (!sup) return null;
    const rubRate = getRubPerUsd();
    const numVal = Number(String(balanceRaw ?? 0).replace(/[^0-9.\-]/g, "")) || 0;
    const cur = String(currency || "USD").toUpperCase();
    const computedUsd = usdApprox !== null && Number.isFinite(Number(usdApprox))
      ? round2(usdApprox)
      : (cur.includes("USD") || cur.includes("$") ? round2(numVal) : round2(numVal / rubRate));

    sup.lastLiveBalanceRaw = round2(numVal);
    sup.lastLiveCurrency = cur;
    sup.lastLiveBalanceUsd = computedUsd;
    sup.lastLiveBalanceAt = new Date().toISOString();
    this.persistLedger();
    return sup;
  }

  // --- Journal Entry Conversion & Hook ---
  txToJournalEntry(tx, appStore = null) {
    if (!tx || typeof tx !== "object") return null;
    const type = String(tx.type || "").toLowerCase();
    const statusCat = normalizeStatusCategory(tx.status);
    const rubRate = getRubPerUsd();
    const yerRate = getYerPerUsd(appStore);
    const amountRub = Number(tx.amount || 0);
    const explicitUsd = Number(tx.amountUsd || tx.usdAmount || tx.details?.priceUsd || 0);
    const amountUsd = explicitUsd > 0 ? round2(explicitUsd) : round2(amountRub / rubRate);
    const dedupKey = tx.id ? `tx:${tx.id}` : "";
    const at = tx.createdAt || new Date().toISOString();

    // Ignore pending/placeholder crypto invoices & internal transfers in P&L
    if (
      type === "topup_crypto_pending" ||
      type === "topup_cryptomus_pending" ||
      type === "topup_gateway_pending" ||
      type === "wallet_convert" ||
      type === "balance_transfer" ||
      type === "transfer_in" ||
      type === "transfer_out" ||
      // سجل الاسترجاع لا يُقيَّد وحده: سجل الشراء نفسه يتحول إلى "refund" (منع العد المزدوج)
      type.endsWith("_refund")
    ) {
      return null;
    }

    // 0. Promotional credits / gift codes / referral rewards (increase customer liabilities without cash inflow)
    if (type === "gift_code_redeem" || type === "referral_reward" || type === "admin_self_charge") {
      if (statusCat === "failed" || statusCat === "cancelled" || statusCat === "pending") {
        return null;
      }
      return {
        id: `j_${tx.id || Date.now()}`,
        dedupKey,
        at,
        kind: "promo",
        direction: "internal",
        accountKey: null,
        supplierKey: null,
        department: "other",
        userId: Number(tx.targetUserId || tx.userId || 0) || null,
        amountUsd,
        amountRub: round2(amountRub),
        costUsd: 0,
        profitUsd: 0,
        amountLocal: round2(amountUsd),
        currency: "USD",
        status: "completed",
        refId: String(tx.code || tx.id || ""),
        note: type === "referral_reward" ? "مكافأة إحالة للعميل" : type === "admin_self_charge" ? "شحن رصيد المالك (داخلي)" : `استرداد كود هدية (${tx.code || ""})`,
        source: "auto_tx",
      };
    }

    // 1. Real Deposits / Top-ups across ALL wallets
    if (type.startsWith("topup_") || type === "admin_add_balance") {
      if (statusCat === "failed" || statusCat === "cancelled" || statusCat === "pending") {
        return null;
      }
      const walletKey = normalizeWalletKey(
        tx.gatewayMethod || tx.method || (type.includes("stars") ? "stars" : type.includes("crypto") ? "crypto" : type.includes("admin") ? "manual_admin" : "cash_other")
      );
      const amountLocal = Number(tx.amountLocal || tx.starsAmount || tx.cryptoPaidAmount || amountUsd);
      const currency = String(
        tx.currency ||
        (walletKey === "jeeb" || walletKey === "kuraimi_pos" ? "YER" : walletKey === "stars" ? "XTR" : "USD")
      ).toUpperCase();
      const usdFinal = currency === "YER" && explicitUsd <= 0 && Number(tx.amountLocal || 0) > 0
        ? round2(Number(tx.amountLocal) / yerRate)
        : amountUsd;

      return {
        id: `j_${tx.id || Date.now()}`,
        dedupKey,
        at,
        kind: "deposit",
        direction: "in",
        accountKey: walletKey,
        supplierKey: null,
        department: "topup",
        userId: Number(tx.targetUserId || tx.userId || 0) || null,
        amountUsd: usdFinal,
        amountRub: round2(amountRub),
        costUsd: 0,
        profitUsd: 0,
        amountLocal: round2(amountLocal),
        currency,
        status: statusCat,
        refId: String(tx.chargeId || tx.txId || tx.cryptoInvoiceId || tx.cryptomusOrderId || tx.id || ""),
        note: `شحن رصيد (${tx.method || walletKey})`,
        source: "auto_tx",
      };
    }

    // 2. Admin balance deduction (correction/outflow from customer liability)
    if (type === "admin_deduct_balance") {
      return {
        id: `j_${tx.id || Date.now()}`,
        dedupKey,
        at,
        kind: "adjustment",
        direction: "out",
        accountKey: "manual_admin",
        supplierKey: null,
        department: "other",
        userId: Number(tx.targetUserId || tx.userId || 0) || null,
        amountUsd,
        amountRub: round2(amountRub),
        costUsd: 0,
        profitUsd: 0,
        amountLocal: round2(amountUsd),
        currency: "USD",
        status: "completed",
        refId: String(tx.id || ""),
        note: "خصم رصيد إداري من عميل",
        source: "auto_tx",
      };
    }

    // 3. Service Sales (TG Ready, WA Ready, SMM, and other services)
    const dept = classifyDepartment(tx);
    const isSale =
      dept === "tg" ||
      dept === "wa" ||
      dept === "smm" ||
      type.includes("purchase") ||
      type.includes("order") ||
      type.includes("buy") ||
      type.includes("game_topup") ||
      type.includes("temp_email") ||
      type.includes("virtual_number") ||
      type.includes("cloud") ||
      type.includes("pro_account");

    if (!isSale) return null;

    const svcKey = dept === "tg" ? "telegram_ready" : dept === "wa" ? "whatsapp_ready" : dept === "smm" ? "social_boost" : "";
    const svcCfg = appStore && svcKey && typeof appStore.getServiceSetting === "function"
      ? appStore.getServiceSetting(svcKey)
      : null;
    const marginPct = Math.max(0, Number(svcCfg?.profitMarginPercent ?? 30));

    const explicitSupplierUsd = Number(tx.supplierCostUsd || tx.details?.supplierUsd || 0);
    const explicitProfitRub = Number(tx.profitRub || tx.details?.profitRub || 0);
    let costUsd = 0;
    let profitUsd = 0;

    if (explicitSupplierUsd > 0) {
      costUsd = round4(explicitSupplierUsd);
      profitUsd = round2(Math.max(0, amountUsd - costUsd));
    } else if (explicitProfitRub > 0) {
      profitUsd = round2(explicitProfitRub / rubRate);
      costUsd = round4(Math.max(0, amountUsd - profitUsd));
    } else if (amountUsd > 0 && marginPct > 0) {
      costUsd = round4(amountUsd / (1 + marginPct / 100));
      profitUsd = round2(Math.max(0, amountUsd - costUsd));
    } else {
      costUsd = amountUsd;
      profitUsd = 0;
    }

    const supplierKey = String(
      tx.providerKey || tx.details?.providerKey || tx.supplierKey || (dept === "smm" ? "default_smm" : "")
    ).trim() || null;

    const isRefunded = statusCat === "cancelled" || statusCat === "failed";
    return {
      id: `j_${tx.id || Date.now()}`,
      dedupKey,
      at,
      kind: isRefunded ? "refund" : "sale",
      direction: isRefunded ? "out" : "internal",
      accountKey: null,
      supplierKey,
      department: dept,
      userId: Number(tx.userId || 0) || null,
      amountUsd,
      amountRub: round2(amountRub),
      costUsd: isRefunded ? 0 : round2(costUsd),
      profitUsd: isRefunded ? 0 : round2(profitUsd),
      amountLocal: amountUsd,
      currency: "USD",
      status: statusCat,
      refId: String(tx.activationId || tx.providerOrderId || tx.details?.activationId || tx.id || ""),
      note: tx.details?.countryName
        ? `${dept.toUpperCase()} — ${tx.details.countryName}`
        : `${dept.toUpperCase()} — ${tx.serviceKey || tx.type || "order"}`,
      source: "auto_tx",
    };
  }

  hookTransaction(tx, appStore = null) {
    if (!tx) return;
    // 1. Archive ALL completed deposits in unlimited anti-duplicate archive
    const type = String(tx.type || "").toLowerCase();
    if (
      type === "topup_stars" ||
      type === "topup_crypto_paid" ||
      type === "topup_cryptomus_paid" ||
      type === "topup_gateway_paid" ||
      type === "admin_add_balance"
    ) {
      const refId = String(
        tx.chargeId || tx.txId || tx.cryptoInvoiceId || tx.cryptomusOrderId || tx.cryptomusInvoiceId || tx.id || ""
      ).trim();
      const wallet = normalizeWalletKey(
        tx.gatewayMethod || tx.method || (type.includes("stars") ? "stars" : type.includes("crypto") ? "crypto" : "manual_admin")
      );
      const rubRate = getRubPerUsd();
      const amountUsd = Number(tx.amountUsd || 0) > 0 ? round2(tx.amountUsd) : round2(Number(tx.amount || 0) / rubRate);
      this.archivePayment({
        method: wallet,
        refId,
        claimedTxId: tx.txId || "",
        userId: Number(tx.targetUserId || tx.userId || 0) || null,
        senderPhone: tx.senderPhone || "",
        amountLocal: tx.amountLocal || tx.starsAmount || tx.cryptoPaidAmount || amountUsd,
        currency: tx.currency || (wallet === "jeeb" || wallet === "kuraimi_pos" ? "YER" : wallet === "stars" ? "XTR" : "USD"),
        amountUsd,
        amountRub: tx.amount || 0,
        status: "claimed",
        source: type,
        receivedAt: tx.createdAt || new Date().toISOString(),
        claimedAt: tx.createdAt || new Date().toISOString(),
      });
    }

    // 2. Record/Update accounting journal entry
    const entry = this.txToJournalEntry(tx, appStore);
    if (!entry) return;
    if (entry.dedupKey && this.journalDedupSet.has(entry.dedupKey.toLowerCase())) {
      const idx = this.ledger.journal.findIndex((j) => String(j.dedupKey || "").toLowerCase() === entry.dedupKey.toLowerCase());
      if (idx >= 0) {
        this.ledger.journal[idx] = { ...this.ledger.journal[idx], ...entry, id: this.ledger.journal[idx].id };
        this.persistLedger();
      }
      return;
    }
    this.ledger.journal.push(entry);
    if (entry.dedupKey) this.journalDedupSet.add(entry.dedupKey.toLowerCase());
    this.persistLedger();
  }

  // --- Idempotent Full Backfill from AppStore ---
  syncFromAppStore(appStore) {
    if (!appStore) return { archivedAdded: 0, journalAdded: 0 };
    this.syncSuppliersFromAppStore(appStore);

    let archivedAdded = 0;
    let journalAdded = 0;
    const rubRate = getRubPerUsd();

    // 1. Archive all existing receivedGatewayPayments (so nothing is ever lost after 1000 cap)
    const gwList = Array.isArray(appStore.config?.receivedGatewayPayments)
      ? appStore.config.receivedGatewayPayments
      : [];
    for (const r of gwList) {
      if (!r) continue;
      const refId = r.hasTxId && r.txId ? r.txId : (r.normalizedTxId || r.id);
      const res = this.archivePayment({
        id: r.id,
        method: r.method,
        refId,
        claimedTxId: r.claimedTxId || "",
        userId: r.claimedByUserId || null,
        senderPhone: r.senderPhone || r.senderPhoneNormalized || "",
        amountLocal: r.amountLocal || 0,
        currency: r.currency || "YER",
        amountUsd: String(r.currency || "").toUpperCase() === "YER"
          ? round2(Number(r.amountLocal || 0) / getYerPerUsd(appStore))
          : round2(Number(r.amountLocal || 0)),
        status: r.claimed ? "claimed" : "received",
        source: r.source || "macrodroid",
        rawPreview: r.rawPreview || "",
        receivedAt: r.receivedAt,
        claimedAt: r.claimedAt,
      }, { skipPersist: true });
      if (!res.isDuplicate) archivedAdded += 1;
    }

    // 2. Sync all existing transactions into archive + journal
    const txs = Array.isArray(appStore.transactions) ? appStore.transactions : [];
    // تصحيح السجلات القديمة: قيود استرجاع سُجلت كمبيعات، ومشتريات استُرجعت ولم تُعلَّم
    const refundTxs = txs.filter((t) => String(t?.type || "").toLowerCase().endsWith("_refund"));
    const staleKeys = new Set(refundTxs.map((t) => `tx:${t.id}`.toLowerCase()));
    const refundedActivations = new Set(refundTxs.map((t) => String(t.activationId || "")).filter(Boolean));
    const before = this.ledger.journal.length;
    this.ledger.journal = this.ledger.journal.filter((j) => !staleKeys.has(String(j?.dedupKey || "").toLowerCase()));
    if (this.ledger.journal.length !== before) {
      staleKeys.forEach((k) => this.journalDedupSet.delete(k));
      journalAdded += before - this.ledger.journal.length;
    }
    // فهرس سريع بدلاً من البحث الخطي لكل معاملة (كان O(n²))
    const journalIndex = new Map(this.ledger.journal.map((j, i) => [String(j?.dedupKey || "").toLowerCase(), i]));
    for (const rawTx of txs) {
      const tx = rawTx && !rawTx.status && refundedActivations.has(String(rawTx.activationId || "")) && !String(rawTx.type || "").endsWith("_refund")
        ? { ...rawTx, status: "refunded" }
        : rawTx;
      if (!tx) continue;
      const type = String(tx.type || "").toLowerCase();
      if (
        type === "topup_stars" ||
        type === "topup_crypto_paid" ||
        type === "topup_cryptomus_paid" ||
        type === "topup_gateway_paid"
      ) {
        const refId = String(tx.chargeId || tx.txId || tx.cryptoInvoiceId || tx.cryptomusOrderId || tx.cryptomusInvoiceId || tx.id || "").trim();
        const wallet = normalizeWalletKey(
          tx.gatewayMethod || tx.method || (type.includes("stars") ? "stars" : type.includes("crypto") ? "crypto" : "cash_other")
        );
        const amountUsd = Number(tx.amountUsd || 0) > 0 ? round2(tx.amountUsd) : round2(Number(tx.amount || 0) / rubRate);
        const ar = this.archivePayment({
          method: wallet,
          refId,
          claimedTxId: tx.txId || "",
          userId: Number(tx.userId || 0) || null,
          senderPhone: tx.senderPhone || "",
          amountLocal: tx.amountLocal || tx.starsAmount || tx.cryptoPaidAmount || amountUsd,
          currency: tx.currency || (wallet === "jeeb" || wallet === "kuraimi_pos" ? "YER" : wallet === "stars" ? "XTR" : "USD"),
          amountUsd,
          amountRub: tx.amount || 0,
          status: "claimed",
          source: type,
          receivedAt: tx.createdAt,
          claimedAt: tx.createdAt,
        }, { skipPersist: true });
        if (!ar.isDuplicate) archivedAdded += 1;
      }

      const entry = this.txToJournalEntry(tx, appStore);
      if (!entry) continue;
      const dk = String(entry.dedupKey || "").toLowerCase();
      if (dk && this.journalDedupSet.has(dk)) {
        const existingIdx = journalIndex.has(dk) ? journalIndex.get(dk) : -1;
        if (existingIdx >= 0 && this.ledger.journal[existingIdx].status !== entry.status) {
          this.ledger.journal[existingIdx] = { ...this.ledger.journal[existingIdx], ...entry, id: this.ledger.journal[existingIdx].id };
          journalAdded += 1;
        }
        continue;
      }
      this.ledger.journal.push(entry);
      if (dk) journalIndex.set(dk, this.ledger.journal.length - 1);
      if (dk) this.journalDedupSet.add(dk);
      journalAdded += 1;
    }

    this.ledger.meta.lastSyncedAt = new Date().toISOString();
    if (archivedAdded > 0) this.persistArchive({ immediate: true });
    if (journalAdded > 0 || !this.ledger.meta.lastSyncedAt) this.persistLedger({ immediate: true });
    return { archivedAdded, journalAdded };
  }

  // --- Owner Manual Accounting Entries ---
  addManualEntry({
    kind,
    accountKey = "cash_other",
    toAccountKey = null,
    supplierKey = null,
    department = "other",
    amountUsd,
    amountLocal = null,
    currency = "USD",
    note = "",
    createdBy = null,
  }) {
    const safeKind = ["income", "expense", "supplier_fund", "wallet_transfer", "opening"].includes(kind)
      ? kind
      : "";
    if (!safeKind) throw new Error("نوع القيد غير صالح.");

    const usd = round2(amountUsd);
    if (!Number.isFinite(usd) || usd < 0 || (safeKind !== "opening" && usd <= 0)) {
      throw new Error("المبلغ غير صالح.");
    }

    const fromKey = normalizeWalletKey(accountKey);

    if (safeKind === "opening") {
      if (supplierKey) {
        const sup = this.ledger.suppliers[supplierKey];
        if (!sup) throw new Error("المورد غير موجود.");
        sup.openingBalanceUsd = usd;
        sup.updatedAt = new Date().toISOString();
      } else {
        if (!this.ledger.accounts[fromKey]) {
          this.ledger.accounts[fromKey] = { key: fromKey, labelAr: fromKey, icon: "💼", currency: "USD", openingBalanceUsd: 0, openingBalanceLocal: 0 };
        }
        this.ledger.accounts[fromKey].openingBalanceUsd = usd;
        if (amountLocal !== null && Number.isFinite(Number(amountLocal))) {
          this.ledger.accounts[fromKey].openingBalanceLocal = round2(amountLocal);
        }
        this.ledger.accounts[fromKey].updatedAt = new Date().toISOString();
      }
      this.persistLedger({ immediate: true });
      return { ok: true, kind: "opening", accountKey: supplierKey || fromKey, amountUsd: usd };
    }

    const direction = safeKind === "income" ? "in" : (safeKind === "wallet_transfer" ? "internal" : "out");
    const entry = {
      id: `jm_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
      dedupKey: `manual:${Date.now()}:${crypto.randomBytes(4).toString("hex")}`,
      at: new Date().toISOString(),
      kind: safeKind,
      direction,
      accountKey: fromKey,
      toAccountKey: toAccountKey ? normalizeWalletKey(toAccountKey) : null,
      supplierKey: supplierKey ? String(supplierKey) : null,
      department: ["tg", "wa", "smm", "topup", "other"].includes(department) ? department : "other",
      userId: null,
      amountUsd: usd,
      amountRub: round2(usd * getRubPerUsd()),
      costUsd: 0,
      profitUsd: safeKind === "income" ? usd : (safeKind === "expense" ? -usd : 0),
      amountLocal: amountLocal !== null ? round2(amountLocal) : usd,
      currency: String(currency || "USD").toUpperCase(),
      status: "completed",
      refId: "",
      note: String(note || "").trim().slice(0, 240),
      createdBy: createdBy ? Number(createdBy) : null,
      source: "manual_owner",
    };

    if (safeKind === "supplier_fund" && supplierKey && this.ledger.suppliers[supplierKey]) {
      this.ledger.suppliers[supplierKey].totalFundedUsd = round2(
        Number(this.ledger.suppliers[supplierKey].totalFundedUsd || 0) + usd
      );
    }

    this.ledger.journal.push(entry);
    this.journalDedupSet.add(entry.dedupKey);
    this.persistLedger({ immediate: true });
    return { ok: true, entry };
  }

  deleteManualEntry(entryId) {
    const idx = this.ledger.journal.findIndex((e) => String(e.id) === String(entryId) && e.source === "manual_owner");
    if (idx === -1) return false;
    const [removed] = this.ledger.journal.splice(idx, 1);
    if (removed.kind === "supplier_fund" && removed.supplierKey && this.ledger.suppliers[removed.supplierKey]) {
      this.ledger.suppliers[removed.supplierKey].totalFundedUsd = round2(
        Math.max(0, Number(this.ledger.suppliers[removed.supplierKey].totalFundedUsd || 0) - Number(removed.amountUsd || 0))
      );
    }
    this.rebuildIndexes();
    this.persistLedger({ immediate: true });
    return true;
  }

  // --- Core Accounting Report (P&L + Wallets + Suppliers + Liabilities) ---
  getFullAccountingReport(appStore, range = "all") {
    this.syncFromAppStore(appStore);
    const safeRange = ["today", "7d", "30d", "all"].includes(range) ? range : "all";
    const rubRate = getRubPerUsd();

    // Wallets book balance (ALWAYS calculated across ALL time for accurate balance sheet)
    const walletsMap = {};
    for (const w of WALLET_DEFS) {
      const saved = this.ledger.accounts[w.key] || {};
      walletsMap[w.key] = {
        key: w.key,
        labelAr: saved.labelAr || w.labelAr,
        icon: saved.icon || w.icon,
        currency: saved.currency || w.currency,
        openingUsd: round2(saved.openingBalanceUsd),
        inflowsUsd: 0,
        manualIncomeUsd: 0,
        expensesUsd: 0,
        supplierFundedUsd: 0,
        transfersInUsd: 0,
        transfersOutUsd: 0,
        bookBalanceUsd: round2(saved.openingBalanceUsd),
        periodInUsd: 0,
        periodOutUsd: 0,
        txCount: 0,
      };
    }

    // Suppliers map
    const suppliersMap = {};
    for (const [sk, s] of Object.entries(this.ledger.suppliers || {})) {
      suppliersMap[sk] = {
        key: sk,
        name: s.name || sk,
        department: s.department || "other",
        enabled: s.enabled !== false,
        custom: Boolean(s.custom),
        openingUsd: round2(s.openingBalanceUsd),
        fundedUsd: 0,
        costConsumedUsd: 0,
        salesRevenueUsd: 0,
        profitUsd: 0,
        ordersCount: 0,
        bookBalanceUsd: round2(s.openingBalanceUsd),
        lastLiveBalanceUsd: s.lastLiveBalanceUsd,
        lastLiveBalanceRaw: s.lastLiveBalanceRaw,
        lastLiveCurrency: s.lastLiveCurrency || "USD",
        lastLiveBalanceAt: s.lastLiveBalanceAt || null,
      };
    }

    // Period P&L totals (Realized vs Pending In-Flight vs Cancelled/Refunded)
    let customerDepositsUsd = 0;
    let manualIncomeUsd = 0;
    let promoCreditsUsd = 0;
    let salesRevenueUsd = 0;
    let salesCostUsd = 0;
    let salesProfitUsd = 0;
    let pendingRevenueUsd = 0;
    let pendingCostUsd = 0;
    let pendingProfitUsd = 0;
    let pendingOrdersCount = 0;
    let expensesUsd = 0;
    let refundsUsd = 0;
    let supplierFundedPeriodUsd = 0;
    const depositsByWallet = {};
    const deptBreakdown = {
      tg: { orders: 0, completed: 0, pending: 0, cancelled: 0, failed: 0, revenueUsd: 0, costUsd: 0, profitUsd: 0, pendingRevenueUsd: 0, pendingProfitUsd: 0 },
      wa: { orders: 0, completed: 0, pending: 0, cancelled: 0, failed: 0, revenueUsd: 0, costUsd: 0, profitUsd: 0, pendingRevenueUsd: 0, pendingProfitUsd: 0 },
      smm: { orders: 0, completed: 0, pending: 0, cancelled: 0, failed: 0, revenueUsd: 0, costUsd: 0, profitUsd: 0, pendingRevenueUsd: 0, pendingProfitUsd: 0 },
      other: { orders: 0, completed: 0, pending: 0, cancelled: 0, failed: 0, revenueUsd: 0, costUsd: 0, profitUsd: 0, pendingRevenueUsd: 0, pendingProfitUsd: 0 },
    };

    // ALL-TIME double-entry liability reconciliation accumulators
    let allTimeDepositsUsd = 0;
    let allTimePromoUsd = 0;
    let allTimeActiveSalesUsd = 0;
    let allTimeAdminDeductUsd = 0;

    for (const e of this.ledger.journal) {
      if (!e) continue;
      const inPeriod = isWithinRange(e.at, safeRange);
      const amt = Number(e.amountUsd || 0);
      const wk = e.accountKey && walletsMap[e.accountKey] ? e.accountKey : null;
      const sk = e.supplierKey && suppliersMap[e.supplierKey] ? e.supplierKey : null;

      // ALL-TIME balances & reconciliation update
      if (e.kind === "deposit") {
        allTimeDepositsUsd += amt;
        if (wk) {
          walletsMap[wk].inflowsUsd += amt;
          walletsMap[wk].txCount += 1;
        }
      } else if (e.kind === "promo") {
        allTimePromoUsd += amt;
      } else if (e.kind === "adjustment" && e.direction === "out") {
        allTimeAdminDeductUsd += amt;
      } else if (e.kind === "income" && wk) {
        walletsMap[wk].manualIncomeUsd += amt;
        walletsMap[wk].txCount += 1;
      } else if (e.kind === "expense" && wk) {
        walletsMap[wk].expensesUsd += amt;
        walletsMap[wk].txCount += 1;
      } else if (e.kind === "supplier_fund") {
        if (wk) {
          walletsMap[wk].supplierFundedUsd += amt;
          walletsMap[wk].txCount += 1;
        }
        if (sk) suppliersMap[sk].fundedUsd += amt;
      } else if (e.kind === "wallet_transfer") {
        if (wk) walletsMap[wk].transfersOutUsd += amt;
        if (e.toAccountKey && walletsMap[e.toAccountKey]) walletsMap[e.toAccountKey].transfersInUsd += amt;
      } else if (e.kind === "sale") {
        allTimeActiveSalesUsd += amt;
        if (sk && e.status !== "pending") {
          suppliersMap[sk].costConsumedUsd += Number(e.costUsd || 0);
          suppliersMap[sk].salesRevenueUsd += amt;
          suppliersMap[sk].profitUsd += Number(e.profitUsd || 0);
          suppliersMap[sk].ordersCount += 1;
        } else if (sk && e.status === "pending") {
          // Pending order reserves supplier balance until delivered or refunded
          suppliersMap[sk].costConsumedUsd += Number(e.costUsd || 0);
        }
      }

      // Period P&L update
      if (!inPeriod) continue;

      if (e.kind === "deposit") {
        customerDepositsUsd += amt;
        const dw = wk || "cash_other";
        depositsByWallet[dw] = round2((depositsByWallet[dw] || 0) + amt);
        if (wk) walletsMap[wk].periodInUsd += amt;
      } else if (e.kind === "promo") {
        promoCreditsUsd += amt;
      } else if (e.kind === "income") {
        manualIncomeUsd += amt;
        if (wk) walletsMap[wk].periodInUsd += amt;
      } else if (e.kind === "expense") {
        expensesUsd += amt;
        if (wk) walletsMap[wk].periodOutUsd += amt;
      } else if (e.kind === "supplier_fund") {
        supplierFundedPeriodUsd += amt;
        if (wk) walletsMap[wk].periodOutUsd += amt;
      } else if (e.kind === "sale") {
        const dk = deptBreakdown[e.department] ? e.department : "other";
        deptBreakdown[dk].orders += 1;
        if (e.status === "pending") {
          deptBreakdown[dk].pending += 1;
          deptBreakdown[dk].pendingRevenueUsd += amt;
          deptBreakdown[dk].pendingProfitUsd += Number(e.profitUsd || 0);
          pendingRevenueUsd += amt;
          pendingCostUsd += Number(e.costUsd || 0);
          pendingProfitUsd += Number(e.profitUsd || 0);
          pendingOrdersCount += 1;
        } else {
          deptBreakdown[dk].completed += 1;
          deptBreakdown[dk].revenueUsd += amt;
          deptBreakdown[dk].costUsd += Number(e.costUsd || 0);
          deptBreakdown[dk].profitUsd += Number(e.profitUsd || 0);
          salesRevenueUsd += amt;
          salesCostUsd += Number(e.costUsd || 0);
          salesProfitUsd += Number(e.profitUsd || 0);
        }
      } else if (e.kind === "refund") {
        const dk = deptBreakdown[e.department] ? e.department : "other";
        deptBreakdown[dk].orders += 1;
        if (e.status === "failed") deptBreakdown[dk].failed += 1;
        else deptBreakdown[dk].cancelled += 1;
        refundsUsd += amt;
      }
    }

    // Finalize wallet book balances
    let totalWalletsBookUsd = 0;
    const wallets = Object.values(walletsMap).map((w) => {
      w.openingUsd = round2(w.openingUsd);
      w.inflowsUsd = round2(w.inflowsUsd);
      w.manualIncomeUsd = round2(w.manualIncomeUsd);
      w.expensesUsd = round2(w.expensesUsd);
      w.supplierFundedUsd = round2(w.supplierFundedUsd);
      w.transfersInUsd = round2(w.transfersInUsd);
      w.transfersOutUsd = round2(w.transfersOutUsd);
      w.periodInUsd = round2(w.periodInUsd);
      w.periodOutUsd = round2(w.periodOutUsd);
      w.bookBalanceUsd = round2(
        w.openingUsd + w.inflowsUsd + w.manualIncomeUsd + w.transfersInUsd - w.expensesUsd - w.supplierFundedUsd - w.transfersOutUsd
      );
      totalWalletsBookUsd += w.bookBalanceUsd;
      return w;
    });

    // Finalize supplier balances
    let totalSuppliersBookUsd = 0;
    let totalSuppliersLiveUsd = 0;
    let liveSuppliersCount = 0;
    const suppliers = Object.values(suppliersMap).map((s) => {
      s.fundedUsd = round2(s.fundedUsd);
      s.costConsumedUsd = round2(s.costConsumedUsd);
      s.salesRevenueUsd = round2(s.salesRevenueUsd);
      s.profitUsd = round2(s.profitUsd);
      s.bookBalanceUsd = round2(s.openingUsd + s.fundedUsd - s.costConsumedUsd);
      totalSuppliersBookUsd += s.bookBalanceUsd;
      if (s.lastLiveBalanceUsd !== null && Number.isFinite(Number(s.lastLiveBalanceUsd))) {
        totalSuppliersLiveUsd += Number(s.lastLiveBalanceUsd);
        liveSuppliersCount += 1;
      }
      return s;
    });

    // Round dept breakdown
    for (const k of Object.keys(deptBreakdown)) {
      const d = deptBreakdown[k];
      d.revenueUsd = round2(d.revenueUsd);
      d.costUsd = round2(d.costUsd);
      d.profitUsd = round2(d.profitUsd);
      d.pendingRevenueUsd = round2(d.pendingRevenueUsd);
      d.pendingProfitUsd = round2(d.pendingProfitUsd);
      const resolved = d.completed + d.cancelled + d.failed;
      d.completionRate = resolved > 0 ? round2((d.completed / resolved) * 100) : 0;
      d.marginPercent = d.revenueUsd > 0 ? round2((d.profitUsd / d.revenueUsd) * 100) : 0;
    }

    // Customer liabilities & double-entry reconciliation audit
    const fin = appStore.getCustomerFinancialSummary ? appStore.getCustomerFinancialSummary() : {
      totalUsers: 0,
      activeUsersCount: 0,
      usersWithBalanceCount: 0,
      totalRub: 0,
      totalUsdDirect: 0,
      totalLiabilityUsd: 0,
      totalDepositsRub: 0,
    };

    const actualLiabilityUsd = round2(fin.totalLiabilityUsd || 0);
    const expectedLiabilityUsd = round2(
      Math.max(0, allTimeDepositsUsd + allTimePromoUsd - allTimeActiveSalesUsd - allTimeAdminDeductUsd)
    );
    const discrepancyUsd = round2(actualLiabilityUsd - expectedLiabilityUsd);
    const reconciliation = {
      allTimeDepositsUsd: round2(allTimeDepositsUsd),
      allTimePromoUsd: round2(allTimePromoUsd),
      allTimeActiveSalesUsd: round2(allTimeActiveSalesUsd),
      allTimeAdminDeductUsd: round2(allTimeAdminDeductUsd),
      expectedLiabilityUsd,
      actualLiabilityUsd,
      discrepancyUsd,
      isBalanced: Math.abs(discrepancyUsd) <= 0.1,
    };

    const totalIncomeUsd = round2(customerDepositsUsd + manualIncomeUsd);
    const cashOutflowUsd = round2(expensesUsd + supplierFundedPeriodUsd);
    const totalOutflowUsd = cashOutflowUsd;
    // Pure Realized Net Profit = Realized Sales Profit + Manual Income - Operating Expenses
    const netProfitLossUsd = round2(salesProfitUsd + manualIncomeUsd - expensesUsd);
    const projectedProfitUsd = round2(salesProfitUsd + pendingProfitUsd + manualIncomeUsd - expensesUsd);
    const cashFlowNetUsd = round2(totalIncomeUsd - cashOutflowUsd);
    const effectiveSuppliersAssetUsd = liveSuppliersCount > 0 ? round2(totalSuppliersLiveUsd) : round2(totalSuppliersBookUsd);
    const totalAssetsUsd = round2(totalWalletsBookUsd + effectiveSuppliersAssetUsd);
    const netEquityUsd = round2(totalAssetsUsd - actualLiabilityUsd);

    return {
      range: safeRange,
      generatedAt: new Date().toISOString(),
      rubPerUsd: rubRate,
      yerPerUsd: getYerPerUsd(appStore),
      pnl: {
        customerDepositsUsd: round2(customerDepositsUsd),
        manualIncomeUsd: round2(manualIncomeUsd),
        promoCreditsUsd: round2(promoCreditsUsd),
        totalIncomeUsd,
        salesRevenueUsd: round2(salesRevenueUsd),
        salesCostUsd: round2(salesCostUsd),
        salesProfitUsd: round2(salesProfitUsd),
        pendingRevenueUsd: round2(pendingRevenueUsd),
        pendingCostUsd: round2(pendingCostUsd),
        pendingProfitUsd: round2(pendingProfitUsd),
        pendingOrdersCount,
        expensesUsd: round2(expensesUsd),
        supplierFundedPeriodUsd: round2(supplierFundedPeriodUsd),
        cashOutflowUsd,
        refundsUsd: round2(refundsUsd),
        totalOutflowUsd,
        netProfitLossUsd,
        projectedProfitUsd,
        cashFlowNetUsd,
        profitMarginPercent: salesRevenueUsd > 0 ? round2((salesProfitUsd / salesRevenueUsd) * 100) : 0,
        depositsByWallet,
      },
      balanceSheet: {
        totalWalletsBookUsd: round2(totalWalletsBookUsd),
        totalSuppliersBookUsd: round2(totalSuppliersBookUsd),
        totalSuppliersLiveUsd: round2(totalSuppliersLiveUsd),
        liveSuppliersCount,
        totalAssetsUsd,
        customerLiabilitiesUsd: actualLiabilityUsd,
        customerRubLiabilities: round2(fin.totalRub || 0),
        customerUsdDirect: round2(fin.totalUsdDirect || 0),
        netEquityUsd,
      },
      reconciliation,
      customers: {
        totalUsers: fin.totalUsers || 0,
        activeUsersCount: fin.activeUsersCount || 0,
        usersWithBalanceCount: fin.usersWithBalanceCount || 0,
        bannedCount: (appStore.getUsers ? appStore.getUsers() : []).filter((u) => u.isBanned).length,
        newInPeriod: (appStore.getUsers ? appStore.getUsers() : []).filter((u) => isWithinRange(u.createdAt, safeRange)).length,
      },
      archiveStats: {
        totalPaymentsArchived: this.archive.records.length,
        claimedCount: this.archive.records.filter((r) => r.status === "claimed").length,
        unclaimedCount: this.archive.records.filter((r) => r.status !== "claimed").length,
        totalJournalEntries: this.ledger.journal.length,
      },
      departments: deptBreakdown,
      wallets,
      suppliers,
      recentJournal: [...this.ledger.journal].slice(-25).reverse(),
    };
  }

  // --- Dedicated Per-Department Stats (Telegram / WhatsApp / SMM) ---
  getDepartmentStats(appStore, dept = "tg", range = "all") {
    this.syncFromAppStore(appStore);
    const safeDept = ["tg", "wa", "smm"].includes(dept) ? dept : "tg";
    const safeRange = ["today", "7d", "30d", "all"].includes(range) ? range : "all";
    const meta = DEPT_DEFS.find((d) => d.key === safeDept) || DEPT_DEFS[0];
    const rubRate = getRubPerUsd();

    const allDeptTxs = (appStore.transactions || []).filter((tx) => classifyDepartment(tx) === safeDept && !String(tx.type || "").endsWith("_refund"));
    const txs = allDeptTxs.filter((tx) => isWithinRange(tx.createdAt, safeRange));

    let completed = 0;
    let pending = 0;
    let cancelled = 0;
    let failed = 0;
    let revenueUsd = 0;
    let revenueRub = 0;
    let costUsd = 0;
    let profitUsd = 0;
    let pendingRevenueUsd = 0;
    let pendingProfitUsd = 0;
    let refundedUsd = 0;
    let refundedRub = 0;
    let minOrderUsd = Infinity;
    let maxOrderUsd = 0;
    const bySupplier = {};
    const byCustomer = {};
    const byTarget = {};
    const dailyMap = {};

    const todayKey = new Date().toISOString().slice(0, 10);
    const yesterdayKey = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const todayStats = { orders: 0, completed: 0, revenueUsd: 0, profitUsd: 0 };
    const yesterdayStats = { orders: 0, completed: 0, revenueUsd: 0, profitUsd: 0 };

    // Prepare last 7 days buckets
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
      dailyMap[d] = { date: d, orders: 0, revenueUsd: 0, profitUsd: 0 };
    }

    const svcCfg = appStore.getServiceSetting ? appStore.getServiceSetting(meta.serviceKey) : null;
    const defaultMargin = Math.max(0, Number(svcCfg?.profitMarginPercent ?? 30));

    const computeOrderMetrics = (tx) => {
      const st = normalizeStatusCategory(tx.status);
      const amtRub = Number(tx.amount || 0);
      const expUsd = Number(tx.amountUsd || tx.details?.priceUsd || 0);
      const amtUsd = expUsd > 0 ? expUsd : amtRub / rubRate;
      const supUsd = Number(tx.supplierCostUsd || tx.details?.supplierUsd || 0);
      const profRub = Number(tx.profitRub || tx.details?.profitRub || 0);
      let cUsd = 0;
      let pUsd = 0;
      if (supUsd > 0) {
        cUsd = supUsd;
        pUsd = Math.max(0, amtUsd - cUsd);
      } else if (profRub > 0) {
        pUsd = profRub / rubRate;
        cUsd = Math.max(0, amtUsd - pUsd);
      } else if (amtUsd > 0 && defaultMargin > 0) {
        cUsd = amtUsd / (1 + defaultMargin / 100);
        pUsd = Math.max(0, amtUsd - cUsd);
      }
      return { st, amtRub, amtUsd, cUsd, pUsd };
    };

    // Today vs Yesterday across ALL dept transactions regardless of selected filter
    for (const tx of allDeptTxs) {
      const day = String(tx.createdAt || "").slice(0, 10);
      if (day !== todayKey && day !== yesterdayKey) continue;
      const { st, amtUsd, pUsd } = computeOrderMetrics(tx);
      const bucket = day === todayKey ? todayStats : yesterdayStats;
      bucket.orders += 1;
      if (st === "completed") {
        bucket.completed += 1;
        bucket.revenueUsd = round2(bucket.revenueUsd + amtUsd);
        bucket.profitUsd = round2(bucket.profitUsd + pUsd);
      }
    }

    for (const tx of txs) {
      const { st, amtRub, amtUsd, cUsd, pUsd } = computeOrderMetrics(tx);
      const dayKey = String(tx.createdAt || "").slice(0, 10);
      if (dailyMap[dayKey]) {
        dailyMap[dayKey].orders += 1;
        if (st === "completed") {
          dailyMap[dayKey].revenueUsd = round2(dailyMap[dayKey].revenueUsd + amtUsd);
          dailyMap[dayKey].profitUsd = round2(dailyMap[dayKey].profitUsd + pUsd);
        }
      }

      if (st === "pending") {
        pending += 1;
        pendingRevenueUsd += amtUsd;
        pendingProfitUsd += pUsd;
      } else if (st === "cancelled") {
        cancelled += 1;
        refundedUsd += amtUsd;
        refundedRub += amtRub;
      } else if (st === "failed") {
        failed += 1;
        refundedUsd += amtUsd;
        refundedRub += amtRub;
      } else {
        completed += 1;
        revenueUsd += amtUsd;
        revenueRub += amtRub;
        costUsd += cUsd;
        profitUsd += pUsd;
        if (amtUsd < minOrderUsd) minOrderUsd = amtUsd;
        if (amtUsd > maxOrderUsd) maxOrderUsd = amtUsd;

        const sk = String(tx.providerKey || tx.details?.providerKey || (safeDept === "smm" ? "default_smm" : "default")).trim();
        if (!bySupplier[sk]) bySupplier[sk] = { key: sk, orders: 0, revenueUsd: 0, profitUsd: 0 };
        bySupplier[sk].orders += 1;
        bySupplier[sk].revenueUsd = round2(bySupplier[sk].revenueUsd + amtUsd);
        bySupplier[sk].profitUsd = round2(bySupplier[sk].profitUsd + pUsd);

        const uid = Number(tx.userId || 0);
        if (uid) {
          if (!byCustomer[uid]) {
            const uObj = appStore.findUserById ? appStore.findUserById(uid) : null;
            const uName = uObj ? (uObj.firstName || (uObj.username ? `@${uObj.username}` : String(uid))) : String(uid);
            byCustomer[uid] = { userId: uid, name: uName, orders: 0, spentUsd: 0 };
          }
          byCustomer[uid].orders += 1;
          byCustomer[uid].spentUsd = round2(byCustomer[uid].spentUsd + amtUsd);
        }

        const targetKey = safeDept === "smm"
          ? String(tx.platformKey || tx.categoryKey || tx.serviceId || "SMM").trim()
          : String(tx.details?.countryName || tx.countryId || "غير محدد").trim();
        if (targetKey) {
          if (!byTarget[targetKey]) byTarget[targetKey] = { key: targetKey, orders: 0, revenueUsd: 0, profitUsd: 0 };
          byTarget[targetKey].orders += 1;
          byTarget[targetKey].revenueUsd = round2(byTarget[targetKey].revenueUsd + amtUsd);
          byTarget[targetKey].profitUsd = round2(byTarget[targetKey].profitUsd + pUsd);
        }
      }
    }

    const total = txs.length;
    const resolved = completed + cancelled + failed;
    const completionRate = resolved > 0 ? round2((completed / resolved) * 100) : 0;
    const cancellationRate = total > 0 ? round2(((cancelled + failed) / total) * 100) : 0;
    const successRate = completionRate;
    const avgOrderUsd = completed > 0 ? round2(revenueUsd / completed) : 0;
    const marginPercent = revenueUsd > 0 ? round2((profitUsd / revenueUsd) * 100) : 0;
    const customerList = Object.values(byCustomer);
    const uniqueCustomers = customerList.length;
    const repeatCustomers = customerList.filter((c) => c.orders >= 2).length;
    const revenueDeltaPercent = yesterdayStats.revenueUsd > 0
      ? round2(((todayStats.revenueUsd - yesterdayStats.revenueUsd) / yesterdayStats.revenueUsd) * 100)
      : (todayStats.revenueUsd > 0 ? 100 : 0);

    return {
      department: safeDept,
      labelAr: meta.labelAr,
      icon: meta.icon,
      range: safeRange,
      total,
      completed,
      pending,
      cancelled,
      failed,
      completionRate,
      cancellationRate,
      successRate,
      revenueUsd: round2(revenueUsd),
      revenueRub: round2(revenueRub),
      costUsd: round2(costUsd),
      profitUsd: round2(profitUsd),
      pendingRevenueUsd: round2(pendingRevenueUsd),
      pendingProfitUsd: round2(pendingProfitUsd),
      refundedUsd: round2(refundedUsd),
      refundedRub: round2(refundedRub),
      marginPercent,
      avgOrderUsd,
      minOrderUsd: Number.isFinite(minOrderUsd) ? round2(minOrderUsd) : 0,
      maxOrderUsd: round2(maxOrderUsd),
      uniqueCustomers,
      repeatCustomers,
      todayVsYesterday: {
        today: todayStats,
        yesterday: yesterdayStats,
        revenueDeltaPercent,
      },
      topCountries: Object.values(byTarget).sort((a, b) => b.orders - a.orders || b.revenueUsd - a.revenueUsd).slice(0, 5),
      topSuppliers: Object.values(bySupplier).sort((a, b) => b.revenueUsd - a.revenueUsd).slice(0, 5),
      topCustomers: customerList.sort((a, b) => b.spentUsd - a.spentUsd).slice(0, 5),
      dailySeries: Object.values(dailyMap),
      recentOrders: txs.slice(-10).reverse().map((tx) => ({
        id: tx.id,
        userId: tx.userId,
        amountRub: round2(tx.amount || 0),
        amountUsd: round2(Number(tx.amountUsd || tx.details?.priceUsd || Number(tx.amount || 0) / rubRate)),
        status: normalizeStatusCategory(tx.status),
        target: tx.number || tx.details?.countryName || tx.link || tx.serviceId || tx.type || "-",
        at: tx.createdAt,
      })),
    };
  }

  // --- Full Backup & CSV Exports ---
  buildFullBackupBundle(appStore) {
    this.syncFromAppStore(appStore);
    this.ledger.meta.lastBackupAt = new Date().toISOString();
    this.persistLedger();

    return {
      exportedAt: new Date().toISOString(),
      app: "TopSIM Accounting & Full Backup",
      summary: this.getFullAccountingReport(appStore, "all").pnl,
      users: appStore.getUsers ? appStore.getUsers() : [],
      transactions: appStore.transactions || [],
      paymentsArchive: this.archive.records,
      accountingLedger: {
        accounts: this.ledger.accounts,
        suppliers: this.ledger.suppliers,
        journal: this.ledger.journal,
      },
      departmentsStats: {
        tg: this.getDepartmentStats(appStore, "tg", "all"),
        wa: this.getDepartmentStats(appStore, "wa", "all"),
        smm: this.getDepartmentStats(appStore, "smm", "all"),
      },
    };
  }

  buildAccountingCsv(appStore) {
    this.syncFromAppStore(appStore);
    const header = [
      "ID",
      "Date",
      "Kind",
      "Direction",
      "Department",
      "Wallet",
      "Supplier",
      "UserID",
      "AmountUSD",
      "CostUSD",
      "ProfitUSD",
      "AmountLocal",
      "Currency",
      "Status",
      "RefID",
      "Note",
      "Source",
    ];
    const rows = [header.map(csvCell).join(",")];
    for (const e of this.ledger.journal) {
      rows.push([
        e.id,
        e.at,
        e.kind,
        e.direction,
        e.department,
        e.accountKey || "",
        e.supplierKey || "",
        e.userId || "",
        e.amountUsd ?? 0,
        e.costUsd ?? 0,
        e.profitUsd ?? 0,
        e.amountLocal ?? 0,
        e.currency || "USD",
        e.status || "",
        e.refId || "",
        e.note || "",
        e.source || "",
      ].map(csvCell).join(","));
    }
    // Prepend UTF-8 BOM so Microsoft Excel displays Arabic properly
    return "\uFEFF" + rows.join("\r\n");
  }

  // --- Telegram Owner Panel Formatted Views ---
  buildRangeLabel(range) {
    if (range === "today") return "اليوم";
    if (range === "7d") return "آخر 7 أيام";
    if (range === "30d") return "آخر 30 يوماً";
    return "الكل (تراكمي)";
  }

  buildAccountingHubMessage(appStore, range = "all", webDashboardUrl = "") {
    const rep = this.getFullAccountingReport(appStore, range);
    const pnl = rep.pnl;
    const bs = rep.balanceSheet;
    const rec = rep.reconciliation || {};
    const isProfit = pnl.netProfitLossUsd >= 0;

    const lines = [
      `📒 <b>النظام المحاسبي الكلي للمالك</b>`,
      `🗓 <b>الفترة:</b> ${this.buildRangeLabel(rep.range)}`,
      LINE,
      `📥 <b>إجمالي الدخل الفعلي:</b> <code>$${pnl.totalIncomeUsd.toFixed(2)}</code>`,
      `├ إيداعات العملاء (المحافظ): <code>$${pnl.customerDepositsUsd.toFixed(2)}</code>`,
      `└ دخل يدوي إضافي: <code>$${pnl.manualIncomeUsd.toFixed(2)}</code>`,
      "",
      `🛒 <b>المبيعات المحققة والتكاليف:</b>`,
      `├ مبيعات مكتملة: <code>$${pnl.salesRevenueUsd.toFixed(2)}</code>`,
      `├ تكلفة الموردين (COGS): <code>$${pnl.salesCostUsd.toFixed(2)}</code>`,
      `├ ربح محقق: <code>$${pnl.salesProfitUsd.toFixed(2)}</code> (هامش <code>${pnl.profitMarginPercent}%</code>)`,
      `└ ⏳ طلبات قيد التنفيذ (${pnl.pendingOrdersCount}): <code>$${pnl.pendingRevenueUsd.toFixed(2)}</code> (ربح منتظر: <code>$${pnl.pendingProfitUsd.toFixed(2)}</code>)`,
      "",
      `📤 <b>التدفقات الخارجة والمستردات:</b>`,
      `├ مصروفات وسحوبات: <code>$${pnl.expensesUsd.toFixed(2)}</code>`,
      `├ إيداعات للموردين: <code>$${pnl.supplierFundedPeriodUsd.toFixed(2)}</code>`,
      `└ ↩️ ملغيات معادة لمحفظة العميل: <code>$${pnl.refundsUsd.toFixed(2)}</code>`,
      LINE,
      `${isProfit ? "🟢 <b>صافي الربح المحقق:</b>" : "🔴 <b>صافي الخسارة:</b>"} <code>${isProfit ? "+" : ""}$${pnl.netProfitLossUsd.toFixed(2)}</code>`,
      LINE,
      `🏦 <b>المركز المالي والتدقيق:</b>`,
      `├ أرصدة محافظك الدفترية: <code>$${bs.totalWalletsBookUsd.toFixed(2)}</code>`,
      `├ أرصدة الموردين ${bs.liveSuppliersCount > 0 ? "(مباشر API)" : "(دفتري)"}: <code>$${(bs.liveSuppliersCount > 0 ? bs.totalSuppliersLiveUsd : bs.totalSuppliersBookUsd).toFixed(2)}</code>`,
      `├ التزامات العملاء الفعلية: <code>$${bs.customerLiabilitiesUsd.toFixed(2)}</code>`,
      `├ ${rec.isBalanced ? "✅" : "⚠️"} مطابقة أرصدة العملاء: متوقع <code>$${Number(rec.expectedLiabilityUsd || 0).toFixed(2)}</code> | فرق <code>$${Number(rec.discrepancyUsd || 0).toFixed(2)}</code>`,
      `└ <b>صافي المركز المالي:</b> <code>${bs.netEquityUsd >= 0 ? "+" : ""}$${bs.netEquityUsd.toFixed(2)}</code>`,
      LINE,
      `🛡 <b>الأرشيف الدائم (منع التكرار):</b> <code>${rep.archiveStats.totalPaymentsArchived}</code> دفعة | <code>${rep.archiveStats.totalJournalEntries}</code> قيد`,
    ];

    const rows = [
      [
        { text: rep.range === "today" ? "• اليوم •" : "اليوم", callback_data: "admin:acc_hub:today" },
        { text: rep.range === "7d" ? "• 7 أيام •" : "7 أيام", callback_data: "admin:acc_hub:7d" },
        { text: rep.range === "30d" ? "• 30 يوم •" : "30 يوم", callback_data: "admin:acc_hub:30d" },
        { text: rep.range === "all" ? "• الكل •" : "الكل", callback_data: "admin:acc_hub:all" },
      ],
    ];

    if (webDashboardUrl) {
      rows.push([
        {
          text: "🌐 فتح لوحة المحاسبة الرسومية (Mini App)",
          web_app: { url: webDashboardUrl },
        },
      ]);
    }

    rows.push(
      [
        { text: "📊 إحصائيات الأقسام", callback_data: "admin:stats_hub:tg:all" },
        { text: "🏦 حساباتي والموردين", callback_data: "admin:acc_wallets" },
      ],
      [
        { text: "➕ تسجيل قيد (دخل/خرج)", callback_data: "admin:acc_new_entry" },
        { text: "🛡 أرشيف المدفوعات", callback_data: "admin:acc_archive:all:0" },
      ],
      [
        { text: "💾 تحميل نسخة محاسبية كاملة", callback_data: "admin:acc_export_json" },
        { text: "📄 تصدير Excel (CSV)", callback_data: "admin:acc_export_csv" },
      ],
      [{ text: "🔙 العودة للوحة المالك", callback_data: "admin:panel" }]
    );

    return { text: lines.join("\n"), keyboard: { inline_keyboard: rows } };
  }

  buildWalletsAndSuppliersMessage(appStore) {
    const rep = this.getFullAccountingReport(appStore, "all");
    const lines = [
      "🏦 <b>حساباتك (المحافظ) والمواقع المزودة (الموردين)</b>",
      LINE,
      "💳 <b>أرصدة محافظك الدفترية:</b>",
    ];

    for (const w of rep.wallets) {
      if (w.bookBalanceUsd === 0 && w.inflowsUsd === 0 && w.expensesUsd === 0 && w.manualIncomeUsd === 0) {
        lines.push(`• ${w.icon} ${escapeHtml(w.labelAr)}: <code>$0.00</code>`);
      } else {
        lines.push(
          `• ${w.icon} <b>${escapeHtml(w.labelAr)}:</b> <code>$${w.bookBalanceUsd.toFixed(2)}</code> (داخل: $${(w.inflowsUsd + w.manualIncomeUsd).toFixed(2)} | خارج: $${(w.expensesUsd + w.supplierFundedUsd).toFixed(2)})`
        );
      }
    }

    lines.push("", LINE, "🔌 <b>المواقع المزودة / الموردين:</b>");
    if (!rep.suppliers.length) {
      lines.push("لا توجد مواقع مزودة مسجلة بعد.");
    } else {
      for (const s of rep.suppliers) {
        const liveStr = s.lastLiveBalanceUsd !== null
          ? `<code>$${Number(s.lastLiveBalanceUsd).toFixed(2)}</code> (مباشر)`
          : `<code>$${s.bookBalanceUsd.toFixed(2)}</code> (دفتري)`;
        lines.push(
          `• <b>${escapeHtml(s.name)}</b> [${s.department.toUpperCase()}]: ${liveStr}\n   مبيعات: $${s.salesRevenueUsd.toFixed(2)} | ربح: <b>$${s.profitUsd.toFixed(2)}</b> | طلبات: ${s.ordersCount}`
        );
      }
    }

    return {
      text: lines.join("\n"),
      keyboard: {
        inline_keyboard: [
          [{ text: "🔄 تحديث الأرصدة المباشرة من API", callback_data: "admin:acc_refresh_live" }],
          [
            { text: "➕ إيداع لمورد", callback_data: "admin:acc_entry:supplier_fund" },
            { text: "💼 ضبط رصيد افتتاحي", callback_data: "admin:acc_entry:opening" },
          ],
          [{ text: "🔙 العودة للنظام المحاسبي", callback_data: "admin:acc_hub:all" }],
        ],
      },
    };
  }

  buildDepartmentStatsMessage(appStore, dept = "tg", range = "all") {
    const st = this.getDepartmentStats(appStore, dept, range);
    const tvy = st.todayVsYesterday || { today: { orders: 0, revenueUsd: 0 }, yesterday: { orders: 0, revenueUsd: 0 }, revenueDeltaPercent: 0 };
    const lines = [
      `📊 <b>إحصائيات ${st.icon} ${st.labelAr}</b>`,
      `🗓 <b>الفترة:</b> ${this.buildRangeLabel(st.range)}`,
      LINE,
      `📦 <b>الطلبات:</b> <code>${st.total}</code> (✅ <code>${st.completed}</code> | ⏳ <code>${st.pending}</code> | ↩️ <code>${st.cancelled}</code> | ❌ <code>${st.failed}</code>)`,
      `├ 🎯 معدل الإتمام الفعلي: <code>${st.completionRate}%</code> (إلغاء: <code>${st.cancellationRate}%</code>)`,
      `├ 👥 مشترون فريدون: <code>${st.uniqueCustomers}</code> (متكرر: <code>${st.repeatCustomers}</code>)`,
      `└ 📅 اليوم مقابل أمس: اليوم <code>${tvy.today.orders}</code> ($${tvy.today.revenueUsd.toFixed(2)}) | أمس <code>${tvy.yesterday.orders}</code> ($${tvy.yesterday.revenueUsd.toFixed(2)})`,
      "",
      `💰 <b>الأداء المالي الدقيق:</b>`,
      `├ مبيعات محققة: <code>$${st.revenueUsd.toFixed(2)}</code> (<code>${st.revenueRub.toFixed(0)} ₽</code>)`,
      `├ تكلفة الموردين: <code>$${st.costUsd.toFixed(2)}</code>`,
      `├ <b>صافي الربح:</b> <code>$${st.profitUsd.toFixed(2)}</code> (هامش <code>${st.marginPercent}%</code>)`,
      `├ ⏳ قيد التنفيذ: <code>$${st.pendingRevenueUsd.toFixed(2)}</code> | ↩️ مسترد: <code>$${st.refundedUsd.toFixed(2)}</code>`,
      `└ متوسط: <code>$${st.avgOrderUsd.toFixed(2)}</code> (أدنى $${st.minOrderUsd.toFixed(2)} / أعلى $${st.maxOrderUsd.toFixed(2)})`,
    ];

    if (st.topCountries && st.topCountries.length) {
      lines.push("", st.department === "smm" ? "🚀 <b>أكثر الخدمات طلباً:</b>" : "🌍 <b>أكثر الدول طلباً:</b>");
      st.topCountries.slice(0, 3).forEach((c, i) => {
        lines.push(`${i + 1}. <b>${escapeHtml(c.key)}</b>: ${c.orders} طلب | $${c.revenueUsd.toFixed(2)} (ربح $${c.profitUsd.toFixed(2)})`);
      });
    }

    if (st.topSuppliers.length) {
      lines.push("", "🔌 <b>أفضل الموردين بالقسم:</b>");
      st.topSuppliers.slice(0, 3).forEach((s, i) => {
        lines.push(`${i + 1}. <b>${escapeHtml(s.key)}</b>: ${s.orders} طلب | مبيعات $${s.revenueUsd.toFixed(2)} | ربح $${s.profitUsd.toFixed(2)}`);
      });
    }

    if (st.topCustomers.length) {
      lines.push("", "🏆 <b>أكثر العملاء شراءً بالقسم:</b>");
      st.topCustomers.slice(0, 3).forEach((c, i) => {
        lines.push(`${i + 1}. <b>${escapeHtml(c.name || String(c.userId))}</b> (<code>${c.userId}</code>): ${c.orders} طلب | $${c.spentUsd.toFixed(2)}`);
      });
    }

    return {
      text: lines.join("\n"),
      keyboard: {
        inline_keyboard: [
          [
            { text: st.department === "tg" ? "• ✈️ تيليجرام •" : "✈️ تيليجرام", callback_data: `admin:stats_hub:tg:${st.range}` },
            { text: st.department === "wa" ? "• 🟢 واتساب •" : "🟢 واتساب", callback_data: `admin:stats_hub:wa:${st.range}` },
            { text: st.department === "smm" ? "• 🚀 رشق •" : "🚀 رشق", callback_data: `admin:stats_hub:smm:${st.range}` },
          ],
          [
            { text: st.range === "today" ? "• اليوم •" : "اليوم", callback_data: `admin:stats_hub:${st.department}:today` },
            { text: st.range === "7d" ? "• 7 أيام •" : "7 أيام", callback_data: `admin:stats_hub:${st.department}:7d` },
            { text: st.range === "30d" ? "• 30 يوم •" : "30 يوم", callback_data: `admin:stats_hub:${st.department}:30d` },
            { text: st.range === "all" ? "• الكل •" : "الكل", callback_data: `admin:stats_hub:${st.department}:all` },
          ],
          [{ text: "🔙 العودة للنظام المحاسبي", callback_data: "admin:acc_hub:all" }],
        ],
      },
    };
  }

  buildPaymentsArchiveMessage(appStore, method = "all", page = 0) {
    this.syncFromAppStore(appStore);
    const res = this.getArchivedPayments({ method, page, limit: 8 });
    const lines = [
      `🛡 <b>الأرشيف الدائم لعمليات الدفع (مانع للتكرار للأبد)</b>`,
      `• إجمالي المحفوظ: <code>${res.total}</code> عملية (بدون حذف تلقائي)`,
      LINE,
    ];
    if (!res.records.length) {
      lines.push("لا توجد عمليات دفع محفوظة في هذا الفلتر حتى الآن.");
    } else {
      res.records.forEach((r, idx) => {
        const icon = r.status === "claimed" ? "✅" : "🟡";
        const ref = r.senderPhone || r.refId || "-";
        const dt = String(r.receivedAt || "").replace("T", " ").slice(0, 16);
        lines.push(
          `${idx + 1}. ${icon} <b>${escapeHtml(r.method)}</b> | <code>${r.amountLocal} ${escapeHtml(r.currency)}</code> (≈$${Number(r.amountUsd || 0).toFixed(2)})\n    مرجع: <code>${escapeHtml(String(ref).slice(0, 26))}</code>${r.userId ? ` | عميل: <code>${r.userId}</code>` : ""} • ${dt}`
        );
      });
    }

    const totalPages = Math.max(1, Math.ceil(res.total / res.limit));
    const rows = [
      [
        { text: method === "all" ? "• الكل •" : "الكل", callback_data: "admin:acc_archive:all:0" },
        { text: method === "jeeb" ? "• جيب •" : "جيب", callback_data: "admin:acc_archive:jeeb:0" },
        { text: method === "kuraimi_pos" ? "• كريمي •" : "كريمي", callback_data: "admin:acc_archive:kuraimi_pos:0" },
      ],
      [
        { text: method === "binance" ? "• باينانس •" : "باينانس", callback_data: "admin:acc_archive:binance:0" },
        { text: method === "stars" ? "• نجوم •" : "نجوم", callback_data: "admin:acc_archive:stars:0" },
        { text: method === "crypto" ? "• كريبتو •" : "كريبتو", callback_data: "admin:acc_archive:crypto:0" },
      ],
    ];
    if (totalPages > 1) {
      const nav = [];
      if (res.page > 0) nav.push({ text: "◀️ السابق", callback_data: `admin:acc_archive:${method}:${res.page - 1}` });
      nav.push({ text: `📄 ${res.page + 1}/${totalPages}`, callback_data: "noop" });
      if (res.page < totalPages - 1) nav.push({ text: "التالي ▶️", callback_data: `admin:acc_archive:${method}:${res.page + 1}` });
      rows.push(nav);
    }
    rows.push([{ text: "🔙 العودة للنظام المحاسبي", callback_data: "admin:acc_hub:all" }]);
    return { text: lines.join("\n"), keyboard: { inline_keyboard: rows } };
  }
}

let singleton = null;
function getAccountingService() {
  if (!singleton) {
    singleton = new AccountingService();
  }
  return singleton;
}

module.exports = {
  AccountingService,
  getAccountingService,
  WALLET_DEFS,
  DEPT_DEFS,
  normalizeWalletKey,
  classifyDepartment,
};
