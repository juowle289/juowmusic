/** Tiny in-memory helpers for the third-party proxies. A Vercel function
 * instance keeps module state between warm invocations, so this saves real
 * upstream calls (and YouTube quota) - but it is per instance, not global, so
 * treat it as a best-effort cache and budget, never as a guarantee. */

export function createCache(ttlMs, max = 500) {
  const store = new Map();
  return {
    get(key) {
      const hit = store.get(key);
      if (!hit) return undefined;
      if (hit.exp < Date.now()) {
        store.delete(key);
        return undefined;
      }
      return hit.value;
    },
    set(key, value, ttl = ttlMs) {
      if (store.size >= max) store.delete(store.keys().next().value); // oldest first
      store.set(key, { value, exp: Date.now() + ttl });
    },
  };
}

/** Fixed-window counter: hit(key) -> true while under `limit` per `windowMs`. */
export function createLimiter(limit, windowMs) {
  const windows = new Map();
  return {
    hit(key = 'global') {
      const now = Date.now();
      const w = windows.get(key);
      if (!w || w.reset < now) {
        windows.set(key, { n: 1, reset: now + windowMs });
        if (windows.size > 2000) windows.delete(windows.keys().next().value);
        return true;
      }
      if (w.n >= limit) return false;
      w.n += 1;
      return true;
    },
  };
}
