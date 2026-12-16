import { api } from './client';
import { cachedGet } from '../utils/requestCache';

export async function listCategories(params = {}) {
  const key = `categories:list:${JSON.stringify(params)}`;
  return cachedGet(key, async () => {
    const res = await api.get('/categories', { params });
    return res.data.data;
  }, { ttlMs: 15000 });
}
