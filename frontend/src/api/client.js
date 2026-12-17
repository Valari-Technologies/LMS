import axios from 'axios';

const BASE_URL = import.meta.env?.VITE_API_BASE_URL || 'http://localhost:8080/api/v1';

// Access/refresh tokens live in httpOnly cookies set by the backend (AuthCookieService) —
// never in localStorage, never readable by JS. withCredentials makes the browser send
// and accept those cookies on every cross-origin request to the API.
export const api = axios.create({ baseURL: BASE_URL, timeout: 30000, withCredentials: true });

export function clearTokens(reason) {
  try {
    localStorage.removeItem('ot_has_session');
  } catch {}
  if (reason === 'another_device') {
    sessionStorage.setItem(
      'logoutNotice',
      'Your account was signed in on another device. You have been logged out from this device.'
    );
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('auth:session-expired', { detail: { reason } }));
  }
}

api.interceptors.request.use((config) => {
  if (config.data instanceof FormData) {
    config.timeout = 0;
  }
  return config;
});

let refreshingPromise = null;

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    if (!originalRequest) return Promise.reject(error);

    const status = error.response?.status;
    const errCode = error.response?.data?.code || error.response?.data?.error?.code;
    const isAnotherDevice = errCode === 'SESSION_EXPIRED_ANOTHER_DEVICE' || 
                            error.response?.data?.message?.includes('another device');

    if (isAnotherDevice) {
      clearTokens('another_device');
      return Promise.reject(error);
    }

    // Single brief silent retry for idempotent GET requests during a VPS nginx/systemd reload blip.
    const isGatewayBlip = [502, 503, 504].includes(status);
    const retryCount = originalRequest._retryCount || 0;
    const isGetMethod = (originalRequest.method || 'get').toLowerCase() === 'get';

    if (isGatewayBlip && isGetMethod && retryCount < 1) {
      originalRequest._retryCount = retryCount + 1;
      await new Promise(resolve => setTimeout(resolve, 800));
      return api(originalRequest);
    }

    // Don't attempt refresh on the auth endpoints themselves
    const isAuthCall = originalRequest.url?.includes('/auth/');

    // Refresh on 401 (standard unauthorized) or 403 with UNAUTHORIZED code
    const isUnauthorized = status === 401 || (status === 403 && errCode === 'UNAUTHORIZED');

    if (isUnauthorized && !originalRequest._retry && !isAuthCall) {
      originalRequest._retry = true;

      try {
        if (!refreshingPromise) {
          // No body needed — the refresh token rides in on its own httpOnly cookie.
          // A successful response sets fresh cookies itself; there's nothing to store.
          refreshingPromise = axios
            .post(`${BASE_URL}/auth/refresh`, {}, { withCredentials: true })
            .then(() => {
              refreshingPromise = null;
            })
            .catch((err) => {
              refreshingPromise = null;
              throw err;
            });
        }
        await refreshingPromise;
        return api(originalRequest);
      } catch (refreshError) {
        clearTokens();
        return Promise.reject(refreshError);
      }
    }

    return Promise.reject(error);
  }
);
