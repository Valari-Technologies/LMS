import { useState, useEffect } from 'react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import { prepareGoogleAuth } from '../../api/auth';
import { useAuth } from '../../auth/AuthContext';
import { withDefaultEmailDomain } from '../../utils/emailInput';
import GoogleAuthButton from '../../components/GoogleAuthButton';
import GoogleSignupCompletionForm, { sanitizeEmailInput, isValidEmail, getEmailError } from '../../components/GoogleSignupCompletionForm';
import oneTutorBrandImg from '../../assets/images/oneTutorBrand.png';

export default function LoginPage() {
  const [searchParams] = useSearchParams();
  const redirect = searchParams.get('redirect');

  const [logoutNotice, setLogoutNotice] = useState(() => {
    const notice = sessionStorage.getItem('logoutNotice');
    if (notice) {
      sessionStorage.removeItem('logoutNotice');
      return notice;
    }
    return '';
  });

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [pendingGoogle, setPendingGoogle] = useState(null);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittingSeconds, setSubmittingSeconds] = useState(0);
  // Per-field "has the user left this input yet" flag, so the inline error
  // below the email box appears once they move to the next field, not while
  // still typing.
  const [emailTouched, setEmailTouched] = useState(false);

  useEffect(() => {
    let timer = null;
    if (submitting) {
      setSubmittingSeconds(0);
      timer = setInterval(() => {
        setSubmittingSeconds(s => s + 1);
      }, 1000);
    } else {
      setSubmittingSeconds(0);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [submitting]);
  const { login, loginWithGoogle } = useAuth();
  const navigate = useNavigate();

  function resolveAuthErrorMessage(err, fallback = 'Operation failed. Please try again.') {
    if (!err?.response) {
      return 'Unable to reach the server. Please check your connection and try again.';
    }
    const status = err.response.status;
    if ([502, 503, 504].includes(status)) {
      return 'Server is temporarily unavailable (502 Bad Gateway). Please wait a few seconds and try again.';
    }
    return err.response.data?.message || fallback;
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    const resolvedEmail = withDefaultEmailDomain(email);
    setEmailTouched(true);
    if (!isValidEmail(resolvedEmail)) {
      setError('Please enter a valid email address (e.g. name@example.com).');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }
    setError('');
    setLogoutNotice('');
    setSubmitting(true);
    setEmail(resolvedEmail);
    try {
      const user = await login({ email: resolvedEmail, password });
      const isStaff = ['admin', 'super_admin', 'superadmin', 'content_creator', 'creator', 'readonly_admin', 'read_only_admin', 'trainer'].includes(user?.role?.toLowerCase());
      navigate(redirect || (isStaff ? '/admin' : '/student'));
    } catch (err) {
      setError(resolveAuthErrorMessage(err, 'Login failed. Please verify credentials.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSuccess = async (googlePayload) => {
    setSubmitting(true);
    setError('');
    setLogoutNotice('');
    try {
      const prep = await prepareGoogleAuth(googlePayload);
      if (prep?.exists) {
        const user = await loginWithGoogle(googlePayload);
        const isStaff = ['admin', 'super_admin', 'superadmin', 'content_creator', 'creator', 'readonly_admin', 'read_only_admin', 'trainer'].includes(user?.role?.toLowerCase());
        navigate(redirect || (isStaff ? '/admin' : '/student'));
      } else {
        setPendingGoogle({
          idToken: googlePayload.idToken,
          email: prep?.email || googlePayload.email,
          name: prep?.name || googlePayload.name || '',
          picture: prep?.picture || googlePayload.picture || '',
        });
      }
    } catch (err) {
      setError(resolveAuthErrorMessage(err, 'Google sign-in failed. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompleteGoogleSignup = async (completePayload) => {
    setSubmitting(true);
    setError('');
    try {
      const user = await loginWithGoogle(completePayload);
      const isStaff = ['admin', 'super_admin', 'superadmin', 'content_creator', 'creator', 'readonly_admin', 'read_only_admin', 'trainer'].includes(user?.role?.toLowerCase());
      navigate(redirect || (isStaff ? '/admin' : '/student'));
    } catch (err) {
      const details = err.response?.data?.details;
      const msg = details ? Object.values(details)[0] : err.response?.data?.message;
      setError(msg || resolveAuthErrorMessage(err, 'Failed to complete Google sign-up. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-header">
          <div className="auth-icon-wrap" style={{ background: 'transparent', border: 'none', boxShadow: 'none' }}>
            <img src={oneTutorBrandImg} alt="OneTutor Logo" style={{ height: '48px', width: 'auto', objectFit: 'contain' }} />
          </div>
          <h1 className="auth-title">Log In to OneTutor</h1>
          <p className="auth-subtitle">Welcome back! Access your courses and learning progress</p>
        </div>

        {logoutNotice && (
          <div style={{
            background: 'rgba(239, 68, 68, 0.1)',
            border: '1px solid rgba(239, 68, 68, 0.4)',
            color: '#ef4444',
            padding: '12px 16px',
            borderRadius: 'var(--radius-md, 8px)',
            marginBottom: '20px',
            fontSize: '0.88rem',
            fontWeight: '600',
            display: 'flex',
            alignItems: 'center',
            gap: '10px'
          }}>
            <i className="fa-solid fa-circle-exclamation" style={{ fontSize: '1.2rem', flexShrink: 0 }}></i>
            <div>{logoutNotice}</div>
          </div>
        )}

        {error && (
          <div className="form-error" style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px' }}>
            <i className="fa-solid fa-triangle-exclamation"></i>
            <span>{error}</span>
          </div>
        )}

        {pendingGoogle ? (
          <GoogleSignupCompletionForm
            pendingGoogle={pendingGoogle}
            onComplete={handleCompleteGoogleSignup}
            onBack={() => { setPendingGoogle(null); setError(''); }}
            onError={(msg) => setError(msg)}
            submitting={submitting}
            variant="page"
          />
        ) : (
          <>
            {/* Google Sign In Button */}
            <GoogleAuthButton
              mode="signin"
              onAuthSuccess={handleGoogleSuccess}
              onError={(msg) => setError(msg)}
              disabled={submitting}
            />


            {/* Divider */}
            <div className="auth-divider">
              <span>or log in with email</span>
            </div>

            <form onSubmit={handleSubmit} className="auth-form">
              <div className="form-group">
                <label className="form-label">Email Address</label>
                <input
                  type="text"
                  inputMode="email"
                  autoComplete="email"
                  className={`form-control${emailTouched && getEmailError(email) ? ' input-invalid' : ''}`}
                  placeholder="name@gmail.com"
                  value={email}
                  onChange={(e) => setEmail(sanitizeEmailInput(e.target.value))}
                  onBlur={(e) => { setEmail(withDefaultEmailDomain(e.target.value)); setEmailTouched(true); }}
                  required
                />
                {emailTouched && getEmailError(email) && (
                  <div style={{ color: '#dc2626', fontSize: '0.78rem', fontWeight: 600, marginTop: '4px' }}>
                    {getEmailError(email)}
                  </div>
                )}
              </div>

              <div className="form-group">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label className="form-label">Password</label>
                  <Link to="/forgot-password" style={{ fontSize: '0.8rem', color: 'var(--accent-primary)', fontWeight: 600 }}>
                    Forgot password?
                  </Link>
                </div>
                <div className="password-input-wrap">
                  <input 
                    type={showPassword ? 'text' : 'password'} 
                    className="form-control" 
                    placeholder="••••••••"
                    value={password} 
                    onChange={(e) => setPassword(e.target.value)} 
                    required 
                  />
                  <button
                    type="button"
                    className="password-toggle-btn"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    <i className={`fa-solid ${showPassword ? 'fa-eye-slash' : 'fa-eye'}`}></i>
                  </button>
                </div>
              </div>

              <button 
                type="submit" 
                className="btn btn-primary" 
                style={{ width: '100%', justifyContent: 'center', padding: '12px', fontSize: '1rem', marginTop: '6px', display: 'inline-flex', alignItems: 'center', gap: '8px' }}
                disabled={submitting}
              >
                <span>{submitting ? 'Authenticating…' : 'Sign In'}</span>
                {submitting ? (
                  <i className="fa-solid fa-circle-notch fa-spin"></i>
                ) : (
                  <i className="fa-solid fa-arrow-right"></i>
                )}
              </button>

              {submitting && submittingSeconds >= 3 && (
                <div style={{
                  marginTop: '10px',
                  padding: '9px 12px',
                  borderRadius: '8px',
                  background: 'rgba(90, 112, 211, 0.08)',
                  border: '1px solid rgba(90, 112, 211, 0.22)',
                  color: '#5A70D3',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  textAlign: 'left'
                }}>
                  <i className="fa-solid fa-circle-notch fa-spin" style={{ flexShrink: 0 }} />
                  <span>
                    {submittingSeconds >= 7
                      ? 'Still connecting… this is taking longer than usual, please wait'
                      : 'Connecting to server…'}
                  </span>
                </div>
              )}
            </form>
          </>
        )}

        <div className="auth-links">
          <span style={{ color: 'var(--text-secondary)' }}>Don't have an account?</span>
          <Link to={redirect ? `/register?redirect=${encodeURIComponent(redirect)}` : '/register'}>Sign up</Link>
        </div>

        <Link to="/" className="auth-back-home">
          <i className="fa-solid fa-arrow-left"></i>
          <span>Back to Home</span>
        </Link>
      </div>
    </div>
  );
}
