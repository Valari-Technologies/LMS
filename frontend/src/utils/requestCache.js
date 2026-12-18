import { subscribeSyncEvents, SYNC_EVENTS } from './syncEvents.js';

export const DEFAULT_STALE_TIME_MS = 5 * 60 * 1000; // 5 minutes

const inFlight = new Map();
const responseCache = new Map();
const keyListeners = new Map();

export function stableSerialize(obj = {}) {
  if (!obj || typeof obj !== 'object') return '{}';
  const entries = Object.entries(obj)
    .filter(([, v]) => v !== undefined && v !== null)
    .sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify(Object.fromEntries(entries));
}

function notifyKey(key) {
  const listeners = keyListeners.get(key);
  if (!listeners) return;
  for (const fn of listeners) {
    try {
      fn();
    } catch {}
  }
}

// A cache entry is a real hit even when its resolved value is `undefined` (e.g. an API
// response whose `data` field is omitted when null, per ApiResponse's NON_NULL inclusion).
// Callers must check hasCachedSnapshot() rather than `getCachedSnapshot(key) !== undefined` —
// that comparison can never be true for such a key, which previously made every call treat
// it as a permanent cache miss and refetch forever.
export function hasCachedSnapshot(key) {
  const cached = responseCache.get(key);
  if (!cached) return false;
  if (cached.expiresAt <= Date.now()) {
    responseCache.delete(key);
    return false;
  }
  return true;
}

export function getCachedSnapshot(key) {
  const cached = responseCache.get(key);
  if (!cached) return undefined;
  if (cached.expiresAt <= Date.now()) {
    responseCache.delete(key);
    return undefined;
  }
  return cached.data;
}

export function subscribeCacheKey(key, listener) {
  let set = keyListeners.get(key);
  if (!set) {
    set = new Set();
    keyListeners.set(key, set);
  }
  set.add(listener);
  return () => {
    set.delete(listener);
    if (set.size === 0) {
      keyListeners.delete(key);
    }
  };
}

export function cachedGet(key, fetcher, { ttlMs = DEFAULT_STALE_TIME_MS, force = false } = {}) {
  if (!force && hasCachedSnapshot(key)) {
    return Promise.resolve(getCachedSnapshot(key));
  }

  if (inFlight.has(key)) {
    return inFlight.get(key);
  }

  const promise = Promise.resolve()
    .then(fetcher)
    .then((data) => {
      responseCache.set(key, { data, expiresAt: Date.now() + ttlMs });
      inFlight.delete(key);
      notifyKey(key);
      return data;
    })
    .catch((err) => {
      inFlight.delete(key);
      throw err;
    });

  inFlight.set(key, promise);
  return promise;
}

export function invalidateCache(prefix) {
  const invalidatedKeys = [];
  for (const key of responseCache.keys()) {
    if (!prefix || key.startsWith(prefix)) {
      responseCache.delete(key);
      invalidatedKeys.push(key);
    }
  }
  for (const key of keyListeners.keys()) {
    if (!prefix || key.startsWith(prefix)) {
      notifyKey(key);
    }
  }
}

export function clearAllRequestCache() {
  responseCache.clear();
  inFlight.clear();
}

if (typeof window !== 'undefined') {
  subscribeSyncEvents((event) => {
    if (event?.type === SYNC_EVENTS.COURSES_CHANGED) {
      invalidateCache('courses:');
    } else if (event?.type === SYNC_EVENTS.BANNERS_CHANGED) {
      invalidateCache('banners:');
    }
  });
}
