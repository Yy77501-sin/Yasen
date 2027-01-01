// طابور لكل مستخدم: يمنع تنفيذ طلبين ماليين متزامنين على نفس الرصيد (الإنفاق المزدوج).
const { AsyncLocalStorage } = require("async_hooks");
const lockContext = new AsyncLocalStorage();
const tails = new Map();
const depths = new Map();
const MAX_QUEUE = 20;

function withUserLock(key, fn, maxHoldMs = 45000) {
  const id = String(key || "");
  if (!id || id === "0") return Promise.resolve().then(fn);

  const held = lockContext.getStore();
  if (held && held.has(id)) {
    return Promise.resolve().then(fn);
  }

  const depth = depths.get(id) || 0;
  if (depth >= MAX_QUEUE) return Promise.resolve(false); // ضغط مفرط: يتم تجاهل الطلب
  depths.set(id, depth + 1);

  const previous = tails.get(id) || Promise.resolve();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const tail = previous.then(() => gate);
  tails.set(id, tail);
  tail.then(() => { if (tails.get(id) === tail) tails.delete(id); });

  return previous.then(async () => {
    const timer = setTimeout(release, maxHoldMs); // لا يُترك المستخدم معلقاً إن تعطل طلب
    const nextHeld = new Set(held || []);
    nextHeld.add(id);
    try {
      return await lockContext.run(nextHeld, fn);
    } finally {
      clearTimeout(timer);
      release();
      const left = (depths.get(id) || 1) - 1;
      if (left > 0) depths.set(id, left);
      else depths.delete(id);
    }
  });
}

module.exports = { withUserLock };
