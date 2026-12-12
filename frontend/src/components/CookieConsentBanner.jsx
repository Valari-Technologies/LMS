import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  hasConsentDecision,
  getCookieConsent,
  setCookieConsent,
  acceptAllCookies,
  rejectAllCookies
} from '../utils/cookieConsent';

const TOGGLE_ITEMS = [
  {
    key: 'necessary',
    title: 'Strictly Necessary',
    locked: true,
    description: 'Keeps you signed in, remembers items in progress (like cart/coupon state), and protects the site from abuse. The site cannot function without these and they are always on.'
  },
  {
    key: 'preferences',
    title: 'Preferences',
    locked: false,
    description: 'Remembers your choices — light/dark theme, recently viewed courses, and other on-site display settings — so you don\'t have to reset them on every visit.'
  },
  {
    key: 'analytics',
    title: 'Analytics',
    locked: false,
    description: 'Helps us understand how the platform is used (pages visited, search terms, feature usage) so we can improve OneTutor. No data is sold or shared with advertisers.'
  }
];

export default function CookieConsentBanner() {
  const [visible, setVisible] = useState(false);
  const [showManage, setShowManage] = useState(false);
  const [draft, setDraft] = useState({ preferences: true, analytics: true });

  useEffect(() => {
    if (!hasConsentDecision()) {
      setVisible(true);
    }

    function handleOpenPreferences() {
      const existing = getCookieConsent();
      setDraft({
        preferences: existing ? existing.preferences : true,
        analytics: existing ? existing.analytics : true
      });
      setVisible(true);
      setShowManage(true);
    }

    window.addEventListener('onetutor-open-cookie-preferences', handleOpenPreferences);
    return () => window.removeEventListener('onetutor-open-cookie-preferences', handleOpenPreferences);
  }, []);

  function handleAcceptAll() {
    acceptAllCookies();
    setVisible(false);
  }

  function handleRejectAll() {
    rejectAllCookies();
    setVisible(false);
  }

  function handleOpenManage() {
    const existing = getCookieConsent();
    setDraft({
      preferences: existing ? existing.preferences : true,
      analytics: existing ? existing.analytics : true
    });
    setShowManage(true);
  }

  function handleSavePreferences() {
    setCookieConsent(draft);
    setShowManage(false);
    setVisible(false);
  }

  if (!visible) return null;

  function handleCloseManage() {
    setShowManage(false);
    if (hasConsentDecision()) {
      setVisible(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-label="Cookie consent"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10000,
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
        pointerEvents: showManage ? 'auto' : 'none'
      }}
    >
      {showManage && (
        <div
          onClick={handleCloseManage}
          style={{ position: 'absolute', inset: 0, background: 'rgba(11, 31, 58, 0.55)', backdropFilter: 'blur(3px)' }}
        />
      )}

      {!showManage ? (
        <div
          style={{
            pointerEvents: 'auto',
            width: '100%',
            maxWidth: '960px',
            margin: '0 16px 16px 16px',
            background: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: '16px',
            boxShadow: '0 -8px 32px rgba(11, 31, 58, 0.18)',
            padding: '22px 24px',
            display: 'flex',
            alignItems: 'center',
            gap: '20px',
            flexWrap: 'wrap'
          }}
        >
          <div style={{
            width: '46px',
            height: '46px',
            borderRadius: '12px',
            background: 'linear-gradient(135deg, rgba(90, 112, 211, 0.15), rgba(75, 97, 196, 0.25))',
            color: '#5A70D3',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '1.3rem',
            flexShrink: 0
          }}>
            <i className="fa-solid fa-cookie-bite"></i>
          </div>

          <div style={{ flex: 1, minWidth: '260px' }}>
            <h3 style={{ margin: '0 0 6px 0', fontSize: '1.05rem', fontWeight: 800, color: '#0b1f3a' }}>
              We value your privacy
            </h3>
            <p style={{ margin: 0, fontSize: '0.88rem', color: '#475569', lineHeight: 1.55 }}>
              OneTutor uses essential cookies/storage to keep you signed in and the site running, plus optional
              preference and analytics storage to improve your experience. Choose what you're comfortable with — see our{' '}
              <Link to="/privacy-policy" style={{ color: '#5A70D3', fontWeight: 700, textDecoration: 'none' }}>Privacy Policy</Link> for details.
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={handleOpenManage}
              style={{
                padding: '10px 16px',
                borderRadius: '8px',
                fontSize: '0.86rem',
                fontWeight: 700,
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                color: '#475569',
                cursor: 'pointer'
              }}
            >
              Manage Preferences
            </button>
            <button
              type="button"
              onClick={handleRejectAll}
              style={{
                padding: '10px 16px',
                borderRadius: '8px',
                fontSize: '0.86rem',
                fontWeight: 700,
                border: '1px solid #cbd5e1',
                background: '#f8fafc',
                color: '#334155',
                cursor: 'pointer'
              }}
            >
              Reject All
            </button>
            <button
              type="button"
              onClick={handleAcceptAll}
              style={{
                padding: '10px 20px',
                borderRadius: '8px',
                fontSize: '0.86rem',
                fontWeight: 800,
                border: 'none',
                background: '#5A70D3',
                color: '#ffffff',
                cursor: 'pointer',
                boxShadow: '0 4px 14px rgba(90, 112, 211, 0.35)'
              }}
            >
              Accept All
            </button>
          </div>
        </div>
      ) : (
        <div
          style={{
            pointerEvents: 'auto',
            position: 'relative',
            width: '100%',
            maxWidth: '560px',
            margin: 'auto',
            background: '#ffffff',
            borderRadius: '18px',
            boxShadow: '0 20px 50px rgba(11, 31, 58, 0.3)',
            border: '1px solid #cbd5e1',
            padding: '26px',
            maxHeight: '90vh',
            overflowY: 'auto'
          }}
        >
          <h3 style={{ margin: '0 0 6px 0', fontSize: '1.2rem', fontWeight: 800, color: '#0b1f3a' }}>
            Cookie Preferences
          </h3>
          <p style={{ margin: '0 0 18px 0', fontSize: '0.86rem', color: '#64748b' }}>
            Choose which categories of storage OneTutor may use on this device. You can change this anytime from the footer.
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {TOGGLE_ITEMS.map(item => {
              const checked = item.locked ? true : Boolean(draft[item.key]);
              return (
                <div
                  key={item.key}
                  style={{
                    border: '1px solid #e2e8f0',
                    borderRadius: '12px',
                    padding: '14px 16px',
                    background: '#f8fafc'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                    <span style={{ fontWeight: 700, fontSize: '0.92rem', color: '#0b1f3a' }}>{item.title}</span>
                    <label style={{
                      position: 'relative',
                      display: 'inline-block',
                      width: '42px',
                      height: '24px',
                      opacity: item.locked ? 0.6 : 1,
                      cursor: item.locked ? 'not-allowed' : 'pointer'
                    }}>
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={item.locked}
                        onChange={e => setDraft(d => ({ ...d, [item.key]: e.target.checked }))}
                        style={{ opacity: 0, width: 0, height: 0 }}
                      />
                      <span style={{
                        position: 'absolute',
                        inset: 0,
                        borderRadius: '999px',
                        background: checked ? '#5A70D3' : '#cbd5e1',
                        transition: 'background 0.15s ease'
                      }}>
                        <span style={{
                          position: 'absolute',
                          top: '3px',
                          left: checked ? '21px' : '3px',
                          width: '18px',
                          height: '18px',
                          borderRadius: '50%',
                          background: '#ffffff',
                          transition: 'left 0.15s ease',
                          boxShadow: '0 1px 3px rgba(0,0,0,0.3)'
                        }} />
                      </span>
                    </label>
                  </div>
                  <p style={{ margin: '8px 0 0 0', fontSize: '0.8rem', color: '#64748b', lineHeight: 1.5 }}>
                    {item.description}
                  </p>
                </div>
              );
            })}
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '22px' }}>
            <button
              type="button"
              onClick={handleCloseManage}
              style={{
                padding: '10px 16px',
                borderRadius: '8px',
                fontSize: '0.86rem',
                fontWeight: 700,
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                color: '#475569',
                cursor: 'pointer'
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSavePreferences}
              style={{
                padding: '10px 20px',
                borderRadius: '8px',
                fontSize: '0.86rem',
                fontWeight: 800,
                border: 'none',
                background: '#5A70D3',
                color: '#ffffff',
                cursor: 'pointer'
              }}
            >
              Save Preferences
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
