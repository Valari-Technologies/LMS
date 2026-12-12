// Cookie / local-storage consent — tracks which non-essential storage
// categories the visitor has allowed, so features can check before writing.
const STORAGE_KEY = 'onetutor_cookie_consent';

export const COOKIE_CATEGORIES = {
  NECESSARY: 'necessary',
  PREFERENCES: 'preferences',
  ANALYTICS: 'analytics'
};

export function getCookieConsent() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function hasConsentDecision() {
  return getCookieConsent() !== null;
}

export function hasConsent(category) {
  if (category === COOKIE_CATEGORIES.NECESSARY) return true;
  const consent = getCookieConsent();
  return Boolean(consent?.[category]);
}

export function setCookieConsent({ preferences = false, analytics = false } = {}) {
  const payload = {
    necessary: true,
    preferences: Boolean(preferences),
    analytics: Boolean(analytics),
    decidedAt: new Date().toISOString()
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  window.dispatchEvent(new CustomEvent('onetutor-cookie-consent-changed', { detail: payload }));
  return payload;
}

export function acceptAllCookies() {
  return setCookieConsent({ preferences: true, analytics: true });
}

export function rejectAllCookies() {
  return setCookieConsent({ preferences: false, analytics: false });
}

export function openCookiePreferences() {
  window.dispatchEvent(new CustomEvent('onetutor-open-cookie-preferences'));
}
