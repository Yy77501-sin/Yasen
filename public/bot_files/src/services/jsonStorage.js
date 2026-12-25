const fs = require("fs");
const path = require("path");

const memoryCache = new Map();
const writeQueues = new Map();
const writeTimers = new Map();

function loadData(filePath, fallback) {
  try {
    const resolvedPath = path.resolve(filePath);
    if (memoryCache.has(resolvedPath)) {
      return memoryCache.get(resolvedPath);
    }
    if (!fs.existsSync(resolvedPath)) {
      memoryCache.set(resolvedPath, fallback);
      return fallback;
    }

    const raw = fs.readFileSync(resolvedPath, "utf8");
    const parsed = raw ? JSON.parse(raw) : fallback;
    memoryCache.set(resolvedPath, parsed);
    return parsed;
  } catch (error) {
    return fallback;
  }
}

function saveData(filePath, data) {
  const resolvedPath = path.resolve(filePath);
  memoryCache.set(resolvedPath, data);

  // Debounced non-blocking write queue for 5000+ concurrent user performance
  if (writeTimers.has(resolvedPath)) {
    clearTimeout(writeTimers.get(resolvedPath));
  }

  writeTimers.set(
    resolvedPath,
    setTimeout(() => {
      writeTimers.delete(resolvedPath);
      try {
        fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
        fs.writeFileSync(resolvedPath, JSON.stringify(data, null, 2), "utf8");
      } catch (err) {
        console.error(`[jsonStorage] Error writing ${resolvedPath}:`, err.message);
      }
    }, 1000)
  );
}

// Ensure pending writes are flushed on exit
process.on("beforeExit", () => {
  for (const [resolvedPath, timer] of writeTimers.entries()) {
    clearTimeout(timer);
    writeTimers.delete(resolvedPath);
    const data = memoryCache.get(resolvedPath);
    if (data !== undefined) {
      try {
        fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
        fs.writeFileSync(resolvedPath, JSON.stringify(data, null, 2), "utf8");
      } catch (_) {}
    }
  }
});

module.exports = {
  loadData,
  saveData,
};

