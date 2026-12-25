const fs = require("fs");
const path = require("path");

const memoryCache = new Map();
const writeTimers = new Map();
const lastKnownCount = new Map();

function readJsonSafe(filePath) {
  if (!fs.existsSync(filePath)) return { ok: false, missing: true };
  const raw = fs.readFileSync(filePath, "utf8");
  if (!raw || !raw.trim()) return { ok: false, empty: true };
  const parsed = JSON.parse(raw);
  return { ok: true, data: parsed, raw };
}

function recordCount(resolvedPath, data) {
  if (Array.isArray(data)) {
    lastKnownCount.set(resolvedPath, Math.max(lastKnownCount.get(resolvedPath) || 0, data.length));
  }
}

function shouldWriteBackup(resolvedPath) {
  try {
    const stat = fs.statSync(resolvedPath);
    // Avoid overwriting .bak with empty array "[]" or empty object "{}"
    return stat.size > 4;
  } catch (_) {
    return false;
  }
}

function writeAtomicSync(resolvedPath, data, options = {}) {
  const dir = path.dirname(resolvedPath);
  const bakPath = `${resolvedPath}.bak`;
  const tmpPath = `${resolvedPath}.tmp.${process.pid}.${Date.now()}`;

  // Anti-wipe guard: never overwrite an existing non-empty array file with an empty array unless explicitly allowed
  if (!options.allowEmpty && Array.isArray(data) && data.length === 0) {
    const known = lastKnownCount.get(resolvedPath) || 0;
    if (known > 0) {
      console.warn(`[jsonStorage] Blocked accidental empty overwrite of ${resolvedPath} (had ${known} records).`);
      return false;
    }
    try {
      const existing = readJsonSafe(resolvedPath);
      if (existing.ok && Array.isArray(existing.data) && existing.data.length > 0) {
        recordCount(resolvedPath, existing.data);
        console.warn(`[jsonStorage] Blocked accidental empty overwrite of ${resolvedPath} (disk has ${existing.data.length} records).`);
        return false;
      }
    } catch (_) {}
  }

  fs.mkdirSync(dir, { recursive: true });

  // Maintain rolling .bak backup of the previous valid non-empty file (O(1) stat check, no redundant JSON.parse)
  if (shouldWriteBackup(resolvedPath)) {
    try {
      fs.copyFileSync(resolvedPath, bakPath);
    } catch (_) {}
  }

  const serialized = JSON.stringify(data);
  fs.writeFileSync(tmpPath, serialized, "utf8");
  fs.renameSync(tmpPath, resolvedPath);
  recordCount(resolvedPath, data);
  return true;
}

const inFlightWrites = new Set();
async function writeAtomicAsync(resolvedPath, data, options = {}) {
  if (inFlightWrites.has(resolvedPath)) {
    // Re-queue so the latest snapshot still gets flushed after current write completes
    saveData(resolvedPath, memoryCache.has(resolvedPath) ? memoryCache.get(resolvedPath) : data, options);
    return false;
  }
  const dir = path.dirname(resolvedPath);
  const bakPath = `${resolvedPath}.bak`;
  const tmpPath = `${resolvedPath}.tmp.${process.pid}.${Date.now()}`;

  if (!options.allowEmpty && Array.isArray(data) && data.length === 0) {
    const known = lastKnownCount.get(resolvedPath) || 0;
    if (known > 0) return false;
  }

  inFlightWrites.add(resolvedPath);
  try {
    await fs.promises.mkdir(dir, { recursive: true });
    if (shouldWriteBackup(resolvedPath)) {
      try {
        await fs.promises.copyFile(resolvedPath, bakPath);
      } catch (_) {}
    }
    const serialized = JSON.stringify(data);
    await fs.promises.writeFile(tmpPath, serialized, "utf8");
    await fs.promises.rename(tmpPath, resolvedPath);
    recordCount(resolvedPath, data);
    return true;
  } catch (err) {
    console.error(`[jsonStorage] Async write error for ${resolvedPath}:`, err.message);
    return false;
  } finally {
    inFlightWrites.delete(resolvedPath);
  }
}

function loadData(filePath, fallback) {
  const resolvedPath = path.resolve(filePath);
  const bakPath = `${resolvedPath}.bak`;

  if (memoryCache.has(resolvedPath)) {
    return memoryCache.get(resolvedPath);
  }

  // 1. Try primary file
  try {
    const primary = readJsonSafe(resolvedPath);
    if (primary.ok) {
      recordCount(resolvedPath, primary.data);
      memoryCache.set(resolvedPath, primary.data);
      return primary.data;
    }
  } catch (error) {
    console.warn(`[jsonStorage] Primary file corrupted (${resolvedPath}), attempting .bak recovery:`, error.message);
  }

  // 2. Fallback to rolling .bak recovery file if primary was missing, empty, or corrupted
  try {
    const backup = readJsonSafe(bakPath);
    if (backup.ok) {
      console.warn(`[jsonStorage] Recovered ${resolvedPath} from backup ${bakPath}`);
      recordCount(resolvedPath, backup.data);
      memoryCache.set(resolvedPath, backup.data);
      try {
        writeAtomicSync(resolvedPath, backup.data, { allowEmpty: true });
      } catch (_) {}
      return backup.data;
    }
  } catch (bakErr) {
    console.error(`[jsonStorage] Backup recovery failed (${bakPath}):`, bakErr.message);
  }

  memoryCache.set(resolvedPath, fallback);
  return fallback;
}

function saveData(filePath, data, options = {}) {
  const resolvedPath = path.resolve(filePath);
  memoryCache.set(resolvedPath, data);

  if (options.immediate) {
    if (writeTimers.has(resolvedPath)) {
      clearTimeout(writeTimers.get(resolvedPath));
      writeTimers.delete(resolvedPath);
    }
    try {
      writeAtomicSync(resolvedPath, data, options);
    } catch (err) {
      console.error(`[jsonStorage] Error writing ${resolvedPath}:`, err.message);
    }
    return;
  }

  // Non-blocking debounced async atomic write queue so button clicks never wait on disk I/O
  if (writeTimers.has(resolvedPath)) {
    return;
  }

  const delayMs = Number.isFinite(options.debounceMs) ? options.debounceMs : 800;
  writeTimers.set(
    resolvedPath,
    setTimeout(() => {
      writeTimers.delete(resolvedPath);
      const latest = memoryCache.has(resolvedPath) ? memoryCache.get(resolvedPath) : data;
      writeAtomicAsync(resolvedPath, latest, options).catch(() => {});
    }, delayMs)
  );
}

function flushAllPendingWrites() {
  for (const [resolvedPath, timer] of writeTimers.entries()) {
    clearTimeout(timer);
    writeTimers.delete(resolvedPath);
    const latest = memoryCache.get(resolvedPath);
    if (latest !== undefined) {
      try {
        writeAtomicSync(resolvedPath, latest);
      } catch (err) {
        console.error(`[jsonStorage] Flush error for ${resolvedPath}:`, err.message);
      }
    }
  }
}

let shutdownHooksRegistered = false;
function registerShutdownFlushHooks() {
  if (shutdownHooksRegistered) return;
  shutdownHooksRegistered = true;

  process.on("beforeExit", flushAllPendingWrites);
  process.on("exit", flushAllPendingWrites);
}

registerShutdownFlushHooks();

module.exports = {
  loadData,
  saveData,
  flushAllPendingWrites,
};
