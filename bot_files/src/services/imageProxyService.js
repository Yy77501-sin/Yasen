const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const net = require("net");
const axios = require("axios");
const { DATA_DIR } = require("../config");
const { logBotError } = require("./errorLogger");

const CACHE_DIR = path.resolve(DATA_DIR || path.join(__dirname, "..", "..", "data"), "img-cache");
const MAX_MEM_ENTRIES = 160;
const MAX_MEM_BYTES = 14 * 1024 * 1024;
const MAX_IMG_BYTES = 1.5 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 4500;
const CACHE_MAX_AGE_SEC = 60 * 60 * 24 * 7;

const memCache = new Map();
let memBytes = 0;

function isPrivateOrBlockedHost(hostname) {
  const h = String(hostname || "").trim().toLowerCase();
  if (!h || h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) return true;
  if (h === "0.0.0.0" || h === "::1" || h.startsWith("127.")) return true;
  if (net.isIP(h) === 4) {
    const parts = h.split(".").map(Number);
    if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
  }
  if (net.isIP(h) === 6) {
    if (h === "::1" || h.startsWith("fe80:") || h.startsWith("fc") || h.startsWith("fd")) return true;
  }
  return false;
}

function getSafeCachePath(urlStr, ext = "bin") {
  const hash = crypto.createHash("sha256").update(urlStr).digest("hex").slice(0, 32);
  const safeExt = /^[a-z0-9]{2,5}$/i.test(ext) ? ext.toLowerCase() : "bin";
  const resolved = path.resolve(CACHE_DIR, `${hash}.${safeExt}`);
  if (!resolved.startsWith(CACHE_DIR + path.sep)) return null;
  return resolved;
}

function extFromMime(mime) {
  const m = String(mime || "").toLowerCase().split(";")[0].trim();
  if (m === "image/jpeg" || m === "image/jpg") return "jpg";
  if (m === "image/png") return "png";
  if (m === "image/webp") return "webp";
  if (m === "image/gif") return "gif";
  if (m === "image/avif") return "avif";
  return "";
}

function mimeFromExt(ext) {
  if (ext === "jpg") return "image/jpeg";
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  if (ext === "gif") return "image/gif";
  if (ext === "avif") return "image/avif";
  return "application/octet-stream";
}

function putMemCache(key, buf, contentType) {
  if (!buf || buf.length === 0 || buf.length > MAX_IMG_BYTES) return;
  if (memCache.has(key)) {
    const old = memCache.get(key);
    memBytes -= old.buf.length;
    memCache.delete(key);
  }
  while (memCache.size >= MAX_MEM_ENTRIES || memBytes + buf.length > MAX_MEM_BYTES) {
    const firstKey = memCache.keys().next().value;
    if (!firstKey) break;
    const removed = memCache.get(firstKey);
    memBytes -= removed.buf.length;
    memCache.delete(firstKey);
  }
  memCache.set(key, { buf, contentType, ts: Date.now() });
  memBytes += buf.length;
}

function tryReadDiskCache(urlStr) {
  for (const ext of ["webp", "jpg", "png", "gif", "avif"]) {
    const fp = getSafeCachePath(urlStr, ext);
    if (fp && fs.existsSync(fp)) {
      try {
        const buf = fs.readFileSync(fp);
        if (buf.length > 0 && buf.length <= MAX_IMG_BYTES) {
          const contentType = mimeFromExt(ext);
          putMemCache(urlStr, buf, contentType);
          return { buf, contentType };
        }
      } catch (_) {}
    }
  }
  return null;
}

function writeDiskCache(urlStr, buf, ext) {
  try {
    const fp = getSafeCachePath(urlStr, ext);
    if (!fp) return;
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(fp, buf);
  } catch (_) {}
}

function sendCachedImage(res, buf, contentType) {
  res.writeHead(200, {
    "Content-Type": contentType,
    "Content-Length": buf.length,
    "Cache-Control": `public, max-age=${CACHE_MAX_AGE_SEC}, immutable`,
    "X-Content-Type-Options": "nosniff",
  });
  res.end(buf);
}

/**
 * Safe image proxy strictly allowlisted to exact image URLs present in our synced catalog.
 * Eliminates external slow reloads and blocks SSRF/SVG XSS completely.
 */
async function handleImageProxyRequest(req, res, rawUrl, allowedUrlsSet) {
  const target = String(rawUrl || "").trim();
  if (!target || target.length > 600 || !allowedUrlsSet || !allowedUrlsSet.has(target)) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
    res.end("Image not found");
    return;
  }

  let parsed;
  try {
    parsed = new URL(target);
  } catch (_) {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Invalid URL");
    return;
  }

  if (parsed.protocol !== "https:" || isPrivateOrBlockedHost(parsed.hostname)) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Blocked");
    return;
  }

  const memHit = memCache.get(target);
  if (memHit) {
    // Refresh LRU position
    memCache.delete(target);
    memCache.set(target, memHit);
    sendCachedImage(res, memHit.buf, memHit.contentType);
    return;
  }

  const diskHit = tryReadDiskCache(target);
  if (diskHit) {
    sendCachedImage(res, diskHit.buf, diskHit.contentType);
    return;
  }

  try {
    const resp = await axios.get(target, {
      responseType: "arraybuffer",
      timeout: FETCH_TIMEOUT_MS,
      maxContentLength: MAX_IMG_BYTES,
      maxRedirects: 2,
      headers: {
        Accept: "image/avif,image/webp,image/png,image/jpeg,*/*;q=0.5",
        "User-Agent": "TopSIM-ImgCache/1.0",
      },
    });
    const rawType = String(resp.headers?.["content-type"] || "").toLowerCase();
    const ext = extFromMime(rawType);
    if (!ext) {
      // Reject non-raster types including SVG/HTML
      res.writeHead(415, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=300" });
      res.end("Unsupported image type");
      return;
    }
    const buf = Buffer.from(resp.data || []);
    if (!buf.length || buf.length > MAX_IMG_BYTES) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Empty image");
      return;
    }
    const contentType = mimeFromExt(ext);
    putMemCache(target, buf, contentType);
    writeDiskCache(target, buf, ext);
    sendCachedImage(res, buf, contentType);
  } catch (err) {
    logBotError("imgProxy.fetch", err, { host: parsed.hostname });
    res.writeHead(502, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=120" });
    res.end("Upstream error");
  }
}

module.exports = {
  handleImageProxyRequest,
  isPrivateOrBlockedHost,
};
