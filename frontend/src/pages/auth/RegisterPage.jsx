import { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { sendRegisterOtp, verifyRegisterOtp, prepareGoogleAuth } from '../../api/auth';
import { useAuth } from '../../auth/AuthContext';
import GoogleAuthButton from '../../components/GoogleAuthButton';
import GoogleSignupCompletionForm, { getMaxDobDate, getMinDobDate, validateStudentDetails, sanitizeNameInput, sanitizePhoneInput, sanitizeEmailInput, getPhoneError, getNameError, getEmailError, getDobError, getPasswordError } from '../../components/GoogleSignupCompletionForm';
import oneTutorBrandImg from '../../assets/images/oneTutorBrand.png';
import { withDefaultEmailDomain } from '../../utils/emailInput';

export default function RegisterPage() {
  const [form, setForm] = useState({ name: '', email: '', dateOfBirth: '', phoneNumber: '', password: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [pendingGoogle, setPendingGoogle] = useState(null);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [step, setStep] = useState(1); // 1: Info, 2: OTP Verification
  const [otp, setOtp] = useState('');
  const [countdown, setCountdown] = useState(60);
  const [canResend, setCanResend] = useState(false);
  const [otpDelivery, setOtpDelivery] = useState(null); // { message, devOtp } from the server
  // Per-field "has the user left this input yet" flags, so inline errors below
  // each box appear once they move to the next field, not while still typing.
  const [touched, setTouched] = useState({});
  const markTouched = (field) => setTouched((t) => ({ ...t, [field]: true }));

  const { loginWithGoogle, setSessionUser } = useAuth();
  const navigate = useNavigate();
  const otpInputRef = useRef(null);
  const maxDob = getMaxDobDate();

  // Countdown timer for resend OTP
  useEffect(() => {
    let timer;
    if (step === 2 && countdown > 0) {
      timer = setInterval(() => {
        setCountdown((prev) => {
          if (prev <= 1) {
            setCanResend(true);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [step, countdown]);

  useEffect(() => {
    if (step === 2 && otpInputRef.current) {
      otpInputRef.current.focus();
    }
  }, [step]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    let next = value;
    if (name === 'name') next = sanitizeNameInput(value);
    else if (name === 'phoneNumber') next = sanitizePhoneInput(value);
    else if (name === 'email') next = sanitizeEmailInput(value);
    setForm({ ...form, [name]: next });
  };

  // Step 1: Send OTP
  const handleSendOtp = async (e) => {
    e.preventDefault();
    const normalizedEmail = withDefaultEmailDomain(form.email);
    setForm((f) => ({ ...f, email: normalizedEmail }));
    setTouched((t) => ({ ...t, name: true, email: true, dateOfBirth: true, phoneNumber: true, password: true }));
    const validationError = validateStudentDetails({
      name: form.name,
      dateOfBirth: form.dateOfBirth,
      phoneNumber: form.phoneNumber,
      email: normalizedEmail,
      password: form.password
    });
    if (validationError) {
      setError(validationError);
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      const result = await sendRegisterOtp(normalizedEmail);
      setOtpDelivery(result || null);
      setStep(2);
      setCountdown(60);
      setCanResend(false);
    } catch (err) {
      const details = err.response?.data?.details;
      const message = details ? Object.values(details)[0] : err.response?.data?.message;
      setError(message || 'Failed to send verification code. Please check your email and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  // Resend OTP
  const handleResendOtp = async () => {
    if (!canResend) return;
    setError('');
    setSubmitting(true);
    const resolvedEmail = withDefaultEmailDomain(form.email);
    setForm((f) => ({ ...f, email: resolvedEmail }));
    try {
      const result = await sendRegisterOtp(resolvedEmail);
      setOtpDelivery(result || null);
      setCountdown(60);
      setCanResend(false);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to resend code. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  // Step 2: Verify OTP and create user
  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    if (otp.trim().length !== 6) {
      setError('Please enter the complete 6-digit verification code.');
      return;
    }
    setError('');
    setSubmitting(true);
    const resolvedEmail = withDefaultEmailDomain(form.email);
    setForm((f) => ({ ...f, email: resolvedEmail }));
    try {
      const authData = await verifyRegisterOtp({
        name: form.name.trim(),
        email: resolvedEmail,
        dateOfBirth: form.dateOfBirth,
        phoneNumber: form.phoneNumber.trim(),
        password: form.password,
        otp: otp.trim()
      });
      setSessionUser(authData.user);
      navigate('/student');
    } catch (err) {
      const details = err.response?.data?.details;
      const message = details ? Object.values(details)[0] : err.response?.data?.message;
      setError(message || 'Invalid or expired verification code. Please check and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  // Google Sign-up handler
  const handleGoogleSuccess = async (googlePayload) => {
    setSubmitting(true);
    setError('');
    try {
      const prep = await prepareGoogleAuth(googlePayload);
      if (prep?.exists) {
        const loggedUser = await loginWithGoogle(googlePayload);
        const isStaff = ['admin', 'super_admin', 'superadmin', 'content_creator', 'creator', 'readonly_admin', 'read_only_admin', 'trainer'].includes(loggedUser?.role?.toLowerCase());
        navigate(isStaff ? '/admin' : '/student');
      } else {
        setPendingGoogle({
          idToken: googlePayload.idToken,
          email: prep?.email || googlePayload.email,
          name: prep?.name || googlePayload.name || '',
          picture: prep?.picture || googlePayload.picture || '',
        });
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Google sign-up failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompleteGoogleSignup = async (completePayload) => {
    setSubmitting(true);
    setError('');
    try {
      const loggedUser = await loginWithGoogle(completePayload);
      const isStaff = ['admin', 'super_admin', 'superadmin', 'content_creator', 'creator', 'readonly_admin', 'read_only_admin', 'trainer'].includes(loggedUser?.role?.toLowerCase());
      navigate(isStaff ? '/admin' : '/student');
    } catch (err) {
      const details = err.response?.data?.details;
      const msg = details ? Object.values(details)[0] : err.response?.data?.message;
      setError(msg || 'Failed to complete Google sign-up. Please check your details.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        {step === 1 ? (
          <>
            <div className="auth-header">
              <div className="auth-icon-wrap" style={{ background: 'transparent', border: 'none', boxShadow: 'none' }}>
                <img src={oneTutorBrandImg} alt="OneTutor Logo" style={{ height: '48px', width: 'auto', objectFit: 'contain' }} />
              </div>
              <h1 className="auth-title">Create Account</h1>
              <p className="auth-subtitle">Sign up and start your interactive learning journey today</p>
            </div>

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
                {/* Google Signup */}
                <GoogleAuthButton
                  mode="signup"
                  onAuthSuccess={handleGoogleSuccess}
                  onError={(msg) => setError(msg)}
                  disabled={submitting}
                />

                {/* Divider */}
                <div className="auth-divider">
                  <span>or sign up with email</span>
                </div>

                <form onSubmit={handleSendOtp} className="auth-form">
                  <div className="form-group">
                    <label className="form-label" htmlFor="register-page-name">Full Name</label>
                    <input
                      id="register-page-name"
                      name="name"
                      className={`form-control${touched.name && getNameError(form.name) ? ' input-invalid' : ''}`}
                      placeholder="Jane Doe"
                      value={form.name}
                      onChange={handleChange}
                      onBlur={() => markTouched('name')}
                      required
                    />
                    {touched.name && getNameError(form.name) && (
                      <div style={{ color: '#dc2626', fontSize: '0.78rem', fontWeight: 600, marginTop: '4px' }}>
                        {getNameError(form.name)}
                      </div>
                    )}
                  </div>

                  <div className="form-group">
                    <label className="form-label" htmlFor="register-page-email">Email Address</label>
                    <input
                      id="register-page-email"
                      type="text"
                      inputMode="email"
                      autoComplete="email"
                      name="email"
                      className={`form-control${touched.email && getEmailError(form.email) ? ' input-invalid' : ''}`}
                      placeholder="name@gmail.com"
                      value={form.email}
                      onChange={handleChange}
                      onBlur={(e) => { setForm((f) => ({ ...f, email: withDefaultEmailDomain(e.target.value) })); markTouched('email'); }}
                      required
                    />
                    {touched.email && getEmailError(form.email) && (
                      <div style={{ color: '#dc2626', fontSize: '0.78rem', fontWeight: 600, marginTop: '4px' }}>
                        {getEmailError(form.email)}
                      </div>
                    )}
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '12px' }}>
                    <div className="form-group">
                      <label className="form-label" htmlFor="register-page-dob">Date of Birth</label>
                      <input
                        id="register-page-dob"
                        type="date"
                        name="dateOfBirth"
                        className={`form-control${touched.dateOfBirth && getDobError(form.dateOfBirth) ? ' input-invalid' : ''}`}
                        value={form.dateOfBirth}
                        onChange={handleChange}
                        onBlur={() => markTouched('dateOfBirth')}
                        max={maxDob}
                        min={getMinDobDate()}
                        required
                      />
                      {touched.dateOfBirth && getDobError(form.dateOfBirth) && (
                        <div style={{ color: '#dc2626', fontSize: '0.78rem', fontWeight: 600, marginTop: '4px' }}>
                          {getDobError(form.dateOfBirth)}
                        </div>
                      )}
                    </div>

                    <div className="form-group">
                      <label className="form-label" htmlFor="register-page-phone">Phone Number</label>
                      <input
                        id="register-page-phone"
                        type="tel"
                        inputMode="numeric"
                        name="phoneNumber"
                        className={`form-control${touched.phoneNumber && getPhoneError(form.phoneNumber) ? ' input-invalid' : ''}`}
                        placeholder="9876543210"
                        value={form.phoneNumber}
                        onChange={handleChange}
                        onBlur={() => markTouched('phoneNumber')}
                        maxLength={10}
                        required
                      />
                      {touched.phoneNumber && getPhoneError(form.phoneNumber) && (
                        <div style={{ color: '#dc2626', fontSize: '0.78rem', fontWeight: 600, marginTop: '4px' }}>
                          {getPhoneError(form.phoneNumber)}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="form-group">
                    <label className="form-label" htmlFor="register-page-password">Password (min 8 characters, with a letter and a number)</label>
                    <div className="password-input-wrap">
                      <input
                        id="register-page-password"
                        type={showPassword ? 'text' : 'password'}
                        name="password"
                        className={`form-control${touched.password && getPasswordError(form.password) ? ' input-invalid' : ''}`}
                        placeholder="••••••••"
                        value={form.password}
                        onChange={handleChange}
                        onBlur={() => markTouched('password')}
                        minLength={8}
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
                    {touched.password && getPasswordError(form.password) && (
                      <div style={{ color: '#dc2626', fontSize: '0.78rem', fontWeight: 600, marginTop: '4px' }}>
                        {getPasswordError(form.password)}
                      </div>
                    )}
                  </div>

                  <button
                    type="submit"
                    className="btn btn-primary"
                    style={{ width: '100%', justifyContent: 'center', padding: '12px', fontSize: '1rem', marginTop: '6px', display: 'inline-flex', alignItems: 'center', gap: '8px' }}
                    disabled={submitting}
                  >
                    <span>{submitting ? 'Sending verification code…' : 'Continue & Verify Email'}</span>
                    <i className="fa-solid fa-arrow-right"></i>
                  </button>
                </form>
              </>
            )}

            <div className="auth-links">
              <span style={{ color: 'var(--text-secondary)' }}>Already have an account?</span>
              <Link to="/login">Sign In</Link>
            </div>
          </>
        ) : (
          /* Step 2: OTP Verification */
          <>
            <div className="auth-header">
              <div className="auth-icon-wrap" style={{ background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)' }}>
                <i className="fa-solid fa-envelope"></i>
              </div>
              <h1 className="auth-title">Verify Your Email</h1>
              {otpDelivery?.devOtp ? (
                <>
                  <p className="auth-subtitle">{otpDelivery.message}</p>
                  <p
                    style={{
                      fontSize: '1.6rem',
                      fontWeight: 800,
                      letterSpacing: '0.3em',
                      color: 'var(--text-primary)',
                      margin: '6px 0 0'
                    }}
                  >
                    {otpDelivery.devOtp}
                  </p>
                </>
              ) : (
                <p className="auth-subtitle">
                  We sent a 6-digit code to <br /><strong style={{ color: 'var(--text-primary)' }}>{form.email}</strong>
                </p>
              )}
            </div>

            {error && (
              <div className="form-error" style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px' }}>
                <i className="fa-solid fa-triangle-exclamation"></i>
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleVerifyOtp} className="auth-form">
              <div className="form-group" style={{ textAlign: 'center' }}>
                <label className="form-label" style={{ marginBottom: '8px' }}>Enter 6-Digit Code</label>
                <input
                  ref={otpInputRef}
                  type="text"
                  maxLength={6}
                  placeholder="123456"
                  className="form-control"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                  style={{
                    fontSize: '1.75rem',
                    fontWeight: 800,
                    letterSpacing: '0.35em',
                    textAlign: 'center',
                    padding: '12px'
                  }}
                  required
                />
              </div>

              <div className="otp-resend-row">
                <span>Didn't get the code?</span>
                <button
                  type="button"
                  className="otp-resend-btn"
                  onClick={handleResendOtp}
                  disabled={!canResend || submitting}
                >
                  {canResend ? 'Resend Code' : `Resend in ${countdown}s`}
                </button>
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                style={{ width: '100%', justifyContent: 'center', padding: '12px', fontSize: '1rem', marginTop: '10px', display: 'inline-flex', alignItems: 'center', gap: '8px' }}
                disabled={submitting || otp.length !== 6}
              >
                <span>{submitting ? 'Verifying…' : 'Verify & Complete Signup'}</span>
                <i className="fa-solid fa-circle-check"></i>
              </button>

              <button
                type="button"
                onClick={() => { setStep(1); setError(''); }}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-muted)',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  marginTop: '6px'
                }}
              >
                ← Change email or name
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

