import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { browseCourses, getBrowseCoursesCacheKey } from '../api/courses';
import { listCategories, getCategoriesCacheKey } from '../api/categories';
import {
  getActiveBanners,
  getPromoBanner,
  ACTIVE_BANNERS_CACHE_KEY,
  PROMO_BANNER_CACHE_KEY,
} from '../api/banners';
import {
  getCachedSnapshot,
  hasCachedSnapshot,
  subscribeCacheKey,
  stableSerialize,
} from '../utils/requestCache';

function useCachedQuery(cacheKey, fetcher, { enabled = true } = {}) {
  const [state, setState] = useState(() => {
    if (!enabled) {
      return { data: undefined, loading: false, error: null };
    }
    const isCached = hasCachedSnapshot(cacheKey);
    return {
      data: isCached ? getCachedSnapshot(cacheKey) : undefined,
      loading: !isCached,
      error: null,
    };
  });

  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const runFetch = useCallback(async ({ force = false, isActive = () => true } = {}) => {
    if (!enabled) return undefined;
    if (!force && hasCachedSnapshot(cacheKey)) {
      const cached = getCachedSnapshot(cacheKey);
      if (isActive()) {
        setState({ data: cached, loading: false, error: null });
      }
      return cached;
    }

    if (isActive()) {
      setState((prev) => (prev.loading ? prev : { ...prev, loading: prev.data === undefined, error: null }));
    }

    try {
      const result = await fetcherRef.current({ force });
      if (isActive()) {
        setState({ data: result, loading: false, error: null });
      }
      return result;
    } catch (err) {
      if (isActive()) {
        setState((prev) => ({ data: prev.data, loading: false, error: err }));
      }
      return undefined;
    }
  }, [cacheKey, enabled]);

  useEffect(() => {
    if (!enabled) {
      setState((prev) => (prev.loading ? { ...prev, loading: false } : prev));
      return undefined;
    }

    let mounted = true;
    const isActive = () => mounted;

    runFetch({ force: false, isActive });

    // Re-sync cleanly if another component or sync event refreshes/invalidates this cache key.
    const unsub = subscribeCacheKey(cacheKey, () => {
      if (!mounted) return;
      if (hasCachedSnapshot(cacheKey)) {
        setState({ data: getCachedSnapshot(cacheKey), loading: false, error: null });
      } else {
        runFetch({ force: false, isActive });
      }
    });

    return () => {
      mounted = false;
      unsub();
    };
  }, [cacheKey, enabled, runFetch]);

  const refetch = useCallback(() => runFetch({ force: true }), [runFetch]);

  return {
    data: state.data,
    loading: state.loading,
    error: state.error,
    refetch,
  };
}

export function useCourses(params = { size: 100 }, options = {}) {
  const paramsJson = stableSerialize(params);
  const stableParams = useMemo(() => JSON.parse(paramsJson), [paramsJson]);
  const cacheKey = useMemo(() => getBrowseCoursesCacheKey(stableParams), [stableParams]);
  const fetcher = useCallback((opts) => browseCourses(stableParams, opts), [stableParams]);
  const query = useCachedQuery(cacheKey, fetcher, options);

  return useMemo(() => ({
    ...query,
    courses: query.data?.content || [],
  }), [query]);
}

export function useCategories(params = { size: 100 }, options = {}) {
  const paramsJson = stableSerialize(params);
  const stableParams = useMemo(() => JSON.parse(paramsJson), [paramsJson]);
  const cacheKey = useMemo(() => getCategoriesCacheKey(stableParams), [stableParams]);
  const fetcher = useCallback((opts) => listCategories(stableParams, opts), [stableParams]);
  const query = useCachedQuery(cacheKey, fetcher, options);

  return useMemo(() => ({
    ...query,
    categories: query.data?.content || [],
  }), [query]);
}

export function useActiveBanners(options = {}) {
  const fetcher = useCallback((opts) => getActiveBanners(opts), []);
  const query = useCachedQuery(ACTIVE_BANNERS_CACHE_KEY, fetcher, options);

  return useMemo(() => ({
    ...query,
    banners: Array.isArray(query.data) ? query.data : [],
  }), [query]);
}

export function usePromoBanner(options = {}) {
  const fetcher = useCallback((opts) => getPromoBanner(opts), []);
  const query = useCachedQuery(PROMO_BANNER_CACHE_KEY, fetcher, options);

  return useMemo(() => ({
    ...query,
    promoBanner: query.data || null,
  }), [query]);
}
