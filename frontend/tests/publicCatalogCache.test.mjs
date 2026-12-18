import test from 'node:test';
import assert from 'node:assert/strict';

// Minimal browser-like shims so frontend ESM modules can run directly under Node test runner
if (typeof globalThis.window === 'undefined') {
  const listeners = new Map();
  globalThis.window = {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(evt) {
      for (const fn of listeners.get(evt?.type) || []) fn(evt);
    },
  };
}
if (typeof globalThis.CustomEvent === 'undefined') {
  globalThis.CustomEvent = class CustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  };
}

const { api } = await import('../src/api/client.js');
const { browseCourses } = await import('../src/api/courses.js');
const { listCategories } = await import('../src/api/categories.js');
const { getActiveBanners, getPromoBanner, PROMO_BANNER_CACHE_KEY } = await import('../src/api/banners.js');
const { clearAllRequestCache, invalidateCache, hasCachedSnapshot, subscribeCacheKey } = await import('../src/utils/requestCache.js');

test('home page public endpoints deduplicate concurrent and repeat calls within 5m stale window', async () => {
  clearAllRequestCache();
  const counts = {
    '/courses': 0,
    '/categories': 0,
    '/banners/active': 0,
    '/banners/promo': 0,
  };

  const originalGet = api.get;
  api.get = async (url) => {
    if (url in counts) {
      counts[url] += 1;
    }
    await new Promise((r) => setTimeout(r, 15));
    if (url === '/courses') return { data: { data: { content: [{ id: 1, name: 'MERN' }] } } };
    if (url === '/categories') return { data: { data: { content: [{ id: 3, name: 'Web Development' }] } } };
    if (url === '/banners/active') return { data: { data: [{ id: 1, title: 'Hero' }] } };
    if (url === '/banners/promo') return { data: { data: { id: 1, title: 'Promo' } } };
    throw new Error(`Unexpected URL: ${url}`);
  };

  try {
    // 1. Simulate StudentLayout + SearchBox (desktop) + StudentDashboard concurrent mount
    await Promise.all([
      browseCourses({ size: 100 }),
      browseCourses({ size: 100 }),
      browseCourses({ size: 100 }),
      listCategories({ size: 100 }),
      listCategories({ size: 100 }),
      listCategories({ size: 100 }),
      getActiveBanners(),
      getActiveBanners(),
      getPromoBanner(),
      getPromoBanner(),
    ]);

    assert.equal(counts['/courses'], 1, 'GET /courses must fire once on concurrent home mount');
    assert.equal(counts['/categories'], 1, 'GET /categories must fire once on concurrent home mount');
    assert.equal(counts['/banners/active'], 1, 'GET /banners/active must fire once on concurrent home mount');
    assert.equal(counts['/banners/promo'], 1, 'GET /banners/promo must fire once on concurrent home mount');

    // 2. Simulate navigating away and back to Home within the 5-minute stale window
    await Promise.all([
      browseCourses({ size: 100 }),
      listCategories({ size: 100 }),
      getActiveBanners(),
      getPromoBanner(),
    ]);

    assert.equal(counts['/courses'], 1, 'Navigating back within cache window triggers 0 new /courses calls');
    assert.equal(counts['/categories'], 1, 'Navigating back within cache window triggers 0 new /categories calls');
    assert.equal(counts['/banners/active'], 1, 'Navigating back within cache window triggers 0 new /banners/active calls');
    assert.equal(counts['/banners/promo'], 1, 'Navigating back within cache window triggers 0 new /banners/promo calls');

    // 3. Explicit invalidation allows one fresh fetch
    invalidateCache('banners:');
    await getActiveBanners();
    assert.equal(counts['/banners/active'], 2, 'Invalidated cache refetches once');
  } finally {
    api.get = originalGet;
  }
});

test('a promo banner response with no `data` field (undefined) does not loop forever', async () => {
  // Regression test for: GET /banners/promo firing dozens of times per second.
  // ApiResponse uses @JsonInclude(NON_NULL), so when there is no active promo
  // banner the JSON body has no `data` key at all -> res.data.data is `undefined`,
  // a perfectly legitimate resolved value, not "nothing cached yet".
  clearAllRequestCache();
  let promoCalls = 0;
  const originalGet = api.get;
  api.get = async (url) => {
    if (url === '/banners/promo') {
      promoCalls += 1;
      await new Promise((r) => setTimeout(r, 5));
      return { data: {} }; // no `data` key -> res.data.data is undefined
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  try {
    const first = await getPromoBanner();
    assert.equal(first, undefined);
    assert.equal(promoCalls, 1);

    // useCachedQuery's mount effect subscribes to the cache key right after kicking
    // off the fetch. That subscriber must see a cache HIT (even though the cached
    // value is undefined) and must not treat it as a miss and refetch — that refetch
    // re-triggering the same subscriber on every resolution is exactly the infinite
    // loop this bug caused.
    let listenerRefetches = 0;
    const unsub = subscribeCacheKey(PROMO_BANNER_CACHE_KEY, () => {
      if (!hasCachedSnapshot(PROMO_BANNER_CACHE_KEY)) {
        listenerRefetches += 1;
        getPromoBanner();
      }
    });

    // A second, independent caller within the stale window (e.g. another component
    // mounting) must be served from cache, not hit the network again.
    const second = await getPromoBanner();
    assert.equal(second, undefined);
    assert.equal(promoCalls, 1, 'a cached-but-undefined value must not trigger a refetch');
    assert.equal(listenerRefetches, 0, 'the cache-key subscriber must see a hit, not a miss, for a legitimately undefined value');

    unsub();
  } finally {
    api.get = originalGet;
  }
});
