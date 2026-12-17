import { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { login as apiLogin, logout as apiLogout, googleLogin as apiGoogleLogin, verifyLoginOtp as apiVerifyLoginOtp, getCurrentUser } from '../api/auth';
import { api } from '../api/client';
import FloatingAuthModal from '../components/FloatingAuthModal';

// Persist AuthContext instance across Vite Hot Module Replacement to prevent context splitting
const AuthContext = (typeof window !== 'undefined' && window.__OneTutorAuthContext)
  ? window.__OneTutorAuthContext
  : ((typeof window !== 'undefined') ? (window.__OneTutorAuthContext = createContext(null)) : createContext(null));

function sanitizeUser(u) {
  if (!u) return null;
  const name = u.name;
  if (!name || name.toLowerCase().includes('super admin')) {
    return { ...u, name: 'One Tutor' };
  }
  return u;
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      const raw = localStorage.getItem('onetutor_auth_user');
      return raw ? sanitizeUser(JSON.parse(raw)) : null;
    } catch {
      return null;
    }
  });
  const userRef = useRef(user);
  userRef.current = user;
  const [loading, setLoading] = useState(true);

  // Helper to persist or clear onetutor_auth_user and session hint in sync with state
  const updateStoredUser = (userData) => {
    try {
      const clean = sanitizeUser(userData);
      if (clean) {
        localStorage.setItem('onetutor_auth_user', JSON.stringify(clean));
        localStorage.setItem('ot_has_session', '1');
      } else {
        localStorage.removeItem('onetutor_auth_user');
        localStorage.removeItem('ot_has_session');
      }
    } catch (e) {}
  };

  // Floating Auth Modal state
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalTab, setAuthModalTab] = useState('login'); // 'login' | 'register' | 'forgot'
  const [authRedirectUrl, setAuthRedirectUrl] = useState(null);

  const openAuthModal = useCallback((tab = 'login', redirectUrl = null) => {
    setAuthModalTab(tab);
    setAuthRedirectUrl(redirectUrl);
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
  }, []);

  const loadUser = useCallback(async (force = false) => {
    // Skip cold session probing for confirmed anonymous visitors (avoids 401 console
    // noise on /users/me + /auth/refresh) unless a prior session hint exists or a
    // caller explicitly forces verification.
    let hasSessionHint = false;
    try {
      hasSessionHint =
        localStorage.getItem('ot_has_session') === '1' ||
        localStorage.getItem('onetutor_auth_user') !== null;
    } catch {}

    if (!force && !hasSessionHint) {
      setUser(null);
      setLoading(false);
      return;
    }

    try {
      const me = await getCurrentUser();
      const cleanMe = sanitizeUser(me);
      const prev = userRef.current;
      const unchanged = prev && cleanMe &&
        prev.id === cleanMe.id &&
        prev.name === cleanMe.name &&
        prev.email === cleanMe.email &&
        prev.role === cleanMe.role &&
        prev.profileImage === cleanMe.profileImage &&
        prev.permissions === cleanMe.permissions &&
        prev.phoneNumber === cleanMe.phoneNumber &&
        prev.dateOfBirth === cleanMe.dateOfBirth &&
        prev.emailVerified === cleanMe.emailVerified;
      if (!unchanged) {
        setUser(cleanMe);
      }
      updateStoredUser(cleanMe);
    } catch {
      setUser(null);
      updateStoredUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUser();

    const handleSessionExpired = (event) => {
      const wasLoggedIn = Boolean(userRef.current);
      userRef.current = null;
      setUser(null);
      updateStoredUser(null);
      if (wasLoggedIn && event?.detail?.reason === 'another_device') {
        setAuthModalTab('login');
        setAuthModalOpen(true);
      }
    };
    window.addEventListener('auth:session-expired', handleSessionExpired);
    return () => window.removeEventListener('auth:session-expired', handleSessionExpired);
  }, [loadUser]);

  // Periodic heartbeat while logged in (keeps lastActiveAt fresh, and detects session invalidation)
  useEffect(() => {
    if (!user) return;

    let consecutiveFailures = 0;

    function sendHeartbeat() {
      // Don't send if tab is hidden in background
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
        return;
      }
      // If server is unreachable/offline, back off to avoid spamming errors
      if (consecutiveFailures > 2 && Math.random() > 0.25) {
        return;
      }

      api.post('/users/heartbeat')
        .then((res) => {
          consecutiveFailures = 0;
          const freshUser = res.data?.data;
          if (freshUser) {
            setUser((prev) => {
              if (!prev) return prev;
              const hasDiff =
                prev.permissions !== freshUser.permissions ||
                prev.role !== freshUser.role ||
                prev.name !== freshUser.name ||
                prev.profileImage !== freshUser.profileImage;
              if (hasDiff) {
                const updated = sanitizeUser({ ...prev, ...freshUser });
                updateStoredUser(updated);
                return updated;
              }
              return prev;
            });
          }
        })
        .catch(() => {
          consecutiveFailures++;
        });
    }

    sendHeartbeat();
    const interval = setInterval(sendHeartbeat, 30_000);

    function handleVisibility() {
      if (document.visibilityState === 'visible') {
        sendHeartbeat();
      }
    }

    function handleWindowFocus() {
      sendHeartbeat();
    }

    function handleCustomPermissionsUpdated(e) {
      if (e.detail?.userId === user?.id || !e.detail?.userId) {
        sendHeartbeat();
      }
    }

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleWindowFocus);
    window.addEventListener('auth:permissions-updated', handleCustomPermissionsUpdated);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleWindowFocus);
      window.removeEventListener('auth:permissions-updated', handleCustomPermissionsUpdated);
    };
  }, [user]);

  const login = async (credentials) => {
    const data = await apiLogin(credentials);
    sessionStorage.removeItem('logoutNotice');
    setUser(data.user);
    updateStoredUser(data.user);
    return data.user;
  };

  const loginWithGoogle = async (googlePayload) => {
    const data = await apiGoogleLogin(googlePayload);
    sessionStorage.removeItem('logoutNotice');
    setUser(data.user);
    updateStoredUser(data.user);
    return data.user;
  };

  const loginWithOtp = async ({ email, otp }) => {
    const data = await apiVerifyLoginOtp({ email, otp });
    sessionStorage.removeItem('logoutNotice');
    setUser(data.user);
    updateStoredUser(data.user);
    return data.user;
  };

  const setSessionUser = (userData) => {
    sessionStorage.removeItem('logoutNotice');
    setUser(userData);
    updateStoredUser(userData);
  };

  const logout = async () => {
    await apiLogout();
    setUser(null);
    updateStoredUser(null);
  };

  return (
    <AuthContext.Provider value={{
      user,
      loading,
      login,
      loginWithOtp,
      loginWithGoogle,
      setSessionUser,
      logout,
      refreshUser: () => loadUser(true),
      authModalOpen,
      authModalTab,
      setAuthModalTab,
      authRedirectUrl,
      setAuthRedirectUrl,
      openAuthModal,
      closeAuthModal
    }}>
      {children}
      <FloatingAuthModal />
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    return {
      user: null,
      loading: false,
      authModalOpen: false,
      authModalTab: 'login',
      authRedirectUrl: null,
      setAuthModalTab: () => {},
      setAuthRedirectUrl: () => {},
      openAuthModal: () => {},
      closeAuthModal: () => {},
      login: async () => {},
      logout: async () => {},
      loginWithGoogle: async () => {},
      loginWithOtp: async () => {},
      setSessionUser: () => {},
      refreshUser: async () => {},
    };
  }
  return ctx;
}
