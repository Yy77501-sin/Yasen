const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { DATA_DIR, BACKUP_CHANNEL_ID, ADMIN_ID } = require("../config");
const { safeTelegramCall } = require("./telegramSafe");
const { logBotError } = require("./errorLogger");

const BACKUP_FILE_ALLOWLIST = [
  "users.json",
  "transactions.json",
  "config.json",
  "store.json",
  "states.json",
  "accounting_ledger.json",
  "payments_archive.json",
  "bot-errors.json",
];

const MAX_RESTORE_BYTES = 15 * 1024 * 1024;
const DEFAULT_INTERVAL_HOURS = Math.max(1, Math.min(24, Number(process.env.BACKUP_INTERVAL_HOURS || 6)));

let backupTimer = null;
let lastBackupState = {
  lastRunAt: null,
  lastOk: false,
  lastReason: "",
  lastError: "",
  lastFileName: "",
  lastChecksum: "",
  lastBytes: 0,
  lastEncrypted: false,
  lastTarget: "",
  usersCount: 0,
  transactionsCount: 0,
  intervalHours: DEFAULT_INTERVAL_HOURS,
};

function getEncryptionKey() {
  const raw = String(process.env.BACKUP_ENCRYPTION_KEY || "").trim();
  if (!raw) return null;
  return crypto.createHash("sha256").update(raw, "utf8").digest();
}

function getBackupTargetChatId() {
  return BACKUP_CHANNEL_ID || ADMIN_ID || null;
}

function getBackupStatus() {
  return {
    ...lastBackupState,
    configuredTarget: Boolean(getBackupTargetChatId()),
    usingDedicatedChannel: Boolean(BACKUP_CHANNEL_ID),
    encryptionEnabled: Boolean(getEncryptionKey()),
    schedulerActive: Boolean(backupTimer),
  };
}

function sha256Hex(input) {
  return crypto.createHash("sha256").update(input).digest("hex");
}

function collectDataSnapshot(appStore = null) {
  if (appStore && typeof appStore.flushAll === "function") {
    try {
      appStore.flushAll();
    } catch (_) {}
  }

  const files = {};
  let usersCount = Array.isArray(appStore?.users) ? appStore.users.length : 0;
  let transactionsCount = Array.isArray(appStore?.transactions) ? appStore.transactions.length : 0;

  for (const name of BACKUP_FILE_ALLOWLIST) {
    const filePath = path.join(DATA_DIR, name);
    try {
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, "utf8");
        const parsed = JSON.parse(raw);
        files[name] = parsed;
        if (name === "users.json" && Array.isArray(parsed)) usersCount = parsed.length;
        if (name === "transactions.json" && Array.isArray(parsed)) transactionsCount = parsed.length;
      }
    } catch (err) {
      logBotError("backup.readFile", err, { file: name });
    }
  }

  return { files, usersCount, transactionsCount };
}

function buildBackupArtifact({ appStore = null, reason = "manual" } = {}) {
  const { files, usersCount, transactionsCount } = collectDataSnapshot(appStore);
  const canonicalFiles = JSON.stringify(files);
  const checksum = sha256Hex(Buffer.from(canonicalFiles, "utf8"));

  const bundle = {
    schema: "topsim-backup-v3",
    createdAt: new Date().toISOString(),
    reason: String(reason || "manual"),
    checksumSha256: checksum,
    stats: {
      filesCount: Object.keys(files).length,
      usersCount,
      transactionsCount,
    },
    files,
  };

  const jsonBuffer = Buffer.from(JSON.stringify(bundle), "utf8");
  const gzipBuffer = zlib.gzipSync(jsonBuffer, { level: 6 });

  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const encKey = getEncryptionKey();

  if (encKey) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", encKey, iv);
    const encrypted = Buffer.concat([cipher.update(gzipBuffer), cipher.final()]);
    const authTag = cipher.getAuthTag();
    const envelope = {
      schema: "topsim-backup-enc-v3",
      alg: "AES-256-GCM+GZIP",
      iv: iv.toString("base64"),
      tag: authTag.toString("base64"),
      data: encrypted.toString("base64"),
      checksumSha256: checksum,
      createdAt: bundle.createdAt,
      stats: bundle.stats,
    };
    const outBuf = Buffer.from(JSON.stringify(envelope), "utf8");
    return {
      buffer: outBuf,
      fileName: `topsim-backup-${stamp}.enc.json`,
      contentType: "application/json",
      checksum,
      encrypted: true,
      bytes: outBuf.length,
      usersCount,
      transactionsCount,
      filesCount: bundle.stats.filesCount,
      createdAt: bundle.createdAt,
    };
  }

  return {
    buffer: gzipBuffer,
    fileName: `topsim-backup-${stamp}.json.gz`,
    contentType: "application/gzip",
    checksum,
    encrypted: false,
    bytes: gzipBuffer.length,
    usersCount,
    transactionsCount,
    filesCount: bundle.stats.filesCount,
    createdAt: bundle.createdAt,
  };
}

function escapeSafe(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

async function sendAutomatedBackup(bot, appStore = null, { reason = "scheduled", targetChatId = null, silent = true } = {}) {
  const target = targetChatId || getBackupTargetChatId();
  if (!bot || !target) {
    lastBackupState = {
      ...lastBackupState,
      lastRunAt: new Date().toISOString(),
      lastOk: false,
      lastReason: reason,
      lastError: "لا توجد قناة نسخ احتياطي أو معرّف مالك مضبوط (BACKUP_CHANNEL_ID / ADMIN_ID).",
    };
    return { ok: false, error: lastBackupState.lastError };
  }

  try {
    const artifact = buildBackupArtifact({ appStore, reason });
    const sizeKb = (artifact.bytes / 1024).toFixed(1);
    const reasonLabel = reason === "scheduled"
      ? "تلقائي مجدول"
      : reason === "pre_reset"
        ? "أمان قبل التصفير"
        : reason === "pre_restore"
          ? "أمان قبل الاستعادة"
          : "يدوي فوري";

    const caption = [
      `🛡 <b>نسخة احتياطية كاملة | TopSIM</b>`,
      `━━━━━━━━━━━━━━━━━━━`,
      `📌 <b>النوع:</b> ${escapeSafe(reasonLabel)}`,
      `👥 <b>المستخدمون:</b> <code>${artifact.usersCount}</code>`,
      `🧾 <b>المعاملات:</b> <code>${artifact.transactionsCount}</code>`,
      `📂 <b>الملفات:</b> <code>${artifact.filesCount}</code> | <b>الحجم:</b> <code>${sizeKb} KB</code>`,
      `🔐 <b>التشفير:</b> ${artifact.encrypted ? "AES-256-GCM مفعّل ✅" : "مضغوط GZIP (أضف BACKUP_ENCRYPTION_KEY للتشفير)"}`,
      `🧬 <b>البصمة:</b> <code>${artifact.checksum.slice(0, 16)}…</code>`,
      `━━━━━━━━━━━━━━━━━━━`,
      `<i>للاستعادة: أجب (Reply) على هذا الملف بالأمر</i> <code>/restore</code>`,
    ].join("\n");

    await safeTelegramCall("backup.sendDocument", () =>
      bot.sendDocument(
        target,
        artifact.buffer,
        {
          parse_mode: "HTML",
          caption,
          disable_notification: Boolean(silent),
        },
        {
          filename: artifact.fileName,
          contentType: artifact.contentType,
        }
      )
    );

    lastBackupState = {
      ...lastBackupState,
      lastRunAt: artifact.createdAt,
      lastOk: true,
      lastReason: reason,
      lastError: "",
      lastFileName: artifact.fileName,
      lastChecksum: artifact.checksum,
      lastBytes: artifact.bytes,
      lastEncrypted: artifact.encrypted,
      lastTarget: BACKUP_CHANNEL_ID ? "BACKUP_CHANNEL_ID" : "ADMIN_ID",
      usersCount: artifact.usersCount,
      transactionsCount: artifact.transactionsCount,
    };

    return { ok: true, ...artifact };
  } catch (err) {
    const errMsg = String(err?.message || err);
    logBotError("backup.sendAutomatedBackup", err, { reason });
    lastBackupState = {
      ...lastBackupState,
      lastRunAt: new Date().toISOString(),
      lastOk: false,
      lastReason: reason,
      lastError: errMsg.slice(0, 180),
    };
    return { ok: false, error: errMsg };
  }
}

function decodeBackupBuffer(rawBuffer) {
  if (!Buffer.isBuffer(rawBuffer) || rawBuffer.length === 0) {
    throw new Error("ملف النسخة الاحتياطية فارغ.");
  }
  if (rawBuffer.length > MAX_RESTORE_BYTES) {
    throw new Error("حجم الملف يتجاوز الحد المسموح (15MB).");
  }

  // Handle GZIP directly (magic bytes 0x1f 0x8b)
  if (rawBuffer.length >= 2 && rawBuffer[0] === 0x1f && rawBuffer[1] === 0x8b) {
    const decompressed = zlib.gunzipSync(rawBuffer, { maxOutputLength: MAX_RESTORE_BYTES });
    return JSON.parse(decompressed.toString("utf8"));
  }

  const parsed = JSON.parse(rawBuffer.toString("utf8"));
  if (parsed && parsed.schema === "topsim-backup-enc-v3") {
    const encKey = getEncryptionKey();
    if (!encKey) {
      throw new Error("هذه النسخة مشفرة. أضف BACKUP_ENCRYPTION_KEY المطابق في متغيرات البيئة أولاً.");
    }
    const iv = Buffer.from(String(parsed.iv || ""), "base64");
    const tag = Buffer.from(String(parsed.tag || ""), "base64");
    const data = Buffer.from(String(parsed.data || ""), "base64");
    const decipher = crypto.createDecipheriv("aes-256-gcm", encKey, iv);
    decipher.setAuthTag(tag);
    const decryptedGz = Buffer.concat([decipher.update(data), decipher.final()]);
    const plainJson = zlib.gunzipSync(decryptedGz, { maxOutputLength: MAX_RESTORE_BYTES });
    return JSON.parse(plainJson.toString("utf8"));
  }

  return parsed;
}

function verifyAndRestoreBackupBuffer(rawBuffer, { appStore = null, bot = null } = {}) {
  const bundle = decodeBackupBuffer(rawBuffer);
  if (!bundle || typeof bundle !== "object") {
    throw new Error("صيغة ملف النسخة الاحتياطية غير صالحة.");
  }

  let filesMap = null;
  if (bundle.schema === "topsim-backup-v3" && bundle.files && typeof bundle.files === "object") {
    const expected = String(bundle.checksumSha256 || "").trim().toLowerCase();
    const actual = sha256Hex(Buffer.from(JSON.stringify(bundle.files), "utf8"));
    if (expected && expected !== actual) {
      throw new Error("فشل التحقق من سلامة الملف (Checksum mismatch).");
    }
    filesMap = bundle.files;
  } else if (Array.isArray(bundle.users) || bundle.config || Array.isArray(bundle.transactions)) {
    // Backwards-compatible support for legacy v2 JSON backups
    filesMap = {};
    if (Array.isArray(bundle.users)) filesMap["users.json"] = bundle.users;
    if (Array.isArray(bundle.transactions)) filesMap["transactions.json"] = bundle.transactions;
    if (bundle.config && typeof bundle.config === "object") filesMap["config.json"] = bundle.config;
  } else {
    throw new Error("الملف لا يحتوي على بيانات نسخة احتياطية صالحة.");
  }

  // Write only allowlisted filenames safely inside DATA_DIR
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const restoredFiles = [];
  for (const [name, content] of Object.entries(filesMap)) {
    if (!BACKUP_FILE_ALLOWLIST.includes(name)) continue;
    const dest = path.resolve(DATA_DIR, name);
    if (!dest.startsWith(path.resolve(DATA_DIR) + path.sep)) continue;
    const tmp = `${dest}.restore.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(content, null, 2), "utf8");
    fs.renameSync(tmp, dest);
    restoredFiles.push(name);
  }

  // Refresh in-memory appStore state when possible
  if (appStore) {
    if (Array.isArray(filesMap["users.json"])) appStore.users = filesMap["users.json"];
    if (Array.isArray(filesMap["transactions.json"])) appStore.transactions = filesMap["transactions.json"];
    if (filesMap["config.json"] && typeof filesMap["config.json"] === "object") appStore.config = filesMap["config.json"];
    if (typeof appStore.flushAll === "function") {
      try { appStore.flushAll(); } catch (_) {}
    }
  }

  return {
    ok: true,
    restoredFiles,
    usersCount: Array.isArray(filesMap["users.json"]) ? filesMap["users.json"].length : 0,
    transactionsCount: Array.isArray(filesMap["transactions.json"]) ? filesMap["transactions.json"].length : 0,
    schema: bundle.schema || "legacy-v2",
  };
}

function startAutomatedBackupScheduler(bot, appStore) {
  if (backupTimer) return backupTimer;
  const intervalMs = DEFAULT_INTERVAL_HOURS * 60 * 60 * 1000;
  backupTimer = setInterval(() => {
    sendAutomatedBackup(bot, appStore, { reason: "scheduled", silent: true }).catch(() => {});
  }, intervalMs);
  if (typeof backupTimer.unref === "function") {
    backupTimer.unref();
  }
  console.log(`[backup] Automated Telegram backup scheduler active (every ${DEFAULT_INTERVAL_HOURS}h -> ${BACKUP_CHANNEL_ID ? "BACKUP_CHANNEL_ID" : "ADMIN_ID"})`);
  return backupTimer;
}

module.exports = {
  BACKUP_FILE_ALLOWLIST,
  getBackupStatus,
  getBackupTargetChatId,
  buildBackupArtifact,
  sendAutomatedBackup,
  decodeBackupBuffer,
  verifyAndRestoreBackupBuffer,
  startAutomatedBackupScheduler,
};
