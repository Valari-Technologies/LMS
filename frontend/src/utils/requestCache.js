import { subscribeSyncEvents } from './syncEvents';

const inFlight = new Map();
const responseCache = new Map();

export function cachedGet(key, fetcher, { ttlMs = 10000 } = {}) {
  const now = Date.now();
  const cached = responseCache.get(key);
  if (cached && cached.expiresAt > now) {
    return Promise.resolve(cached.data);
  }

  if (inFlight.has(key)) {
    return inFlight.get(key);
  }

  const promise = Promise.resolve()
    .then(fetcher)
    .then((data) => {
      responseCache.set(key, { data, expiresAt: Date.now() + ttlMs });
      inFlight.delete(key);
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
  for (const key of responseCache.keys()) {
    if (!prefix || key.startsWith(prefix)) {
      responseCache.delete(key);
    }
  }
}

if (typeof window !== 'undefined') {
  subscribeSyncEvents((event) => {
    if (event?.type === 'COURSES_CHANGED') {
      invalidateCache('courses:');
    } else if (event?.type === 'BANNERS_CHANGED') {
      invalidateCache('banners:');
    }
  });
}
