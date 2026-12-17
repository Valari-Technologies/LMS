import { api } from './client.js';
import { cachedGet, stableSerialize, DEFAULT_STALE_TIME_MS } from '../utils/requestCache.js';

export function getCategoriesCacheKey(params = {}) {
  return `categories:list:${stableSerialize(params)}`;
}

export async function listCategories(params = {}, options = {}) {
  const key = getCategoriesCacheKey(params);
  return cachedGet(key, async () => {
    const res = await api.get('/categories', { params });
    return res.data.data;
  }, { ttlMs: DEFAULT_STALE_TIME_MS, force: options.force });
}
