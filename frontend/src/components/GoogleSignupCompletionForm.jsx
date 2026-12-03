import { useState } from 'react';

const PHONE_REGEX = /^[+]?[0-9\s\-()]{7,20}$/;

export function getMaxDobDate() {
  return new Date(Date.now() - 86400000).toISOString().split('T')[0];
}

export function validateStudentDetails({ name, dateOfBirth, phoneNumber }) {
  if (!name || !name.trim() || name.trim().length < 2) {
    return 'Please enter your full name (at least 2 characters).';
  }
  if (!dateOfBirth) {
    return 'Please select your date of birth.';
  }
  const todayStr = new Date().toISOString().split('T')[0];
  if (dateOfBirth >= todayStr) {
    return 'Date of birth must be in the past.';
  }
  if (!phoneNumber || !PHONE_REGEX.test(phoneNumber.trim())) {
    return 'Please enter a valid phone number (7 to 20 digits).';
  }
  return null;
}

export default function GoogleSignupCompletionForm({
  pendingGoogle,
  onComplete,
  onBack,
  onError,
  submitting = false,
  variant = 'page',
}) {
  const [name, setName] = useState(pendingGoogle?.name || '');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');

  const isModal = variant === 'modal';
  const groupClass = isModal ? 'ot-auth-form-group' : 'form-group';
  const labelClass = isModal ? 'ot-auth-label' : 'form-label';
  const inputClass = isModal ? 'ot-auth-input' : 'form-control';
  const maxDob = getMaxDobDate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    const validationError = validateStudentDetails({ name, dateOfBirth, phoneNumber });
    if (validationError) {
      if (onError) onError(validationError);
      return;
    }
    if (onError) onError('');
    await onComplete({
      ...pendingGoogle,
      name: name.trim(),
      dateOfBirth,
      phoneNumber: phoneNumber.trim(),
    });
  };

  return (
    <form onSubmit={handleSubmit} className={isModal ? '' : 'auth-form'}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          padding: '12px 14px',
          borderRadius: '10px',
          background: isModal ? '#f8fafc' : 'var(--bg-subtle, #f8fafc)',
          border: '1px solid var(--border-default, #e2e8f0)',
          marginBottom: '16px',
        }}
      >
        {pendingGoogle?.picture ? (
          <img
            src={pendingGoogle.picture}
            alt={name || 'Google account'}
            referrerPolicy="no-referrer"
            style={{ width: '40px', height: '40px', borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }}
          />
        ) : (
          <div
            style={{
              width: '40px',
              height: '40px',
              borderRadius: '50%',
              background: 'linear-gradient(135deg, #4f46e5, #7c3aed)',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 700,
              flexShrink: 0,
            }}
          >
            {(name || pendingGoogle?.email || 'G').charAt(0).toUpperCase()}
          </div>
        )}
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--text-primary, #0f172a)' }}>
            Complete Student Details
          </div>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted, #64748b)' }}>
            Confirm your name and add date of birth &amp; phone number to finish signing up
          </div>
        </div>
      </div>

      <div className={groupClass}>
        <label className={labelClass}>
          Email Address (from Google)
        </label>
        <input
          type="email"
          className={inputClass}
          value={pendingGoogle?.email || ''}
          readOnly
          disabled
          aria-readonly="true"
          style={{
            backgroundColor: isModal ? '#f1f5f9' : 'var(--bg-subtle, #f1f5f9)',
            color: 'var(--text-muted, #64748b)',
            cursor: 'not-allowed',
          }}
        />
      </div>

      <div className={groupClass}>
        <label className={labelClass}>Full Name</label>
        <input
          type="text"
          className={inputClass}
          placeholder="Enter your full name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          minLength={2}
          maxLength={100}
          required
          autoFocus
        />
      </div>

      <div className={groupClass}>
        <label className={labelClass}>Date of Birth</label>
        <input
          type="date"
          className={inputClass}
          value={dateOfBirth}
          onChange={(e) => setDateOfBirth(e.target.value)}
          max={maxDob}
          required
        />
      </div>

      <div className={groupClass}>
        <label className={labelClass}>Phone Number</label>
        <input
          type="tel"
          className={inputClass}
          placeholder="+91 98765 43210"
          value={phoneNumber}
          onChange={(e) => setPhoneNumber(e.target.value)}
          required
        />
      </div>

      <button
        type="submit"
        className={isModal ? 'ot-auth-submit-btn' : 'btn btn-primary'}
        style={isModal ? {} : { width: '100%', justifyContent: 'center', padding: '12px', fontSize: '1rem', marginTop: '6px', display: 'inline-flex', alignItems: 'center', gap: '8px' }}
        disabled={submitting}
      >
        <span>{submitting ? 'Creating Account…' : 'Complete Google Sign Up'}</span>
        {submitting ? <i className="fa-solid fa-circle-notch fa-spin"></i> : <i className="fa-solid fa-check"></i>}
      </button>

      {onBack && (
        <button
          type="button"
          onClick={onBack}
          disabled={submitting}
          className={isModal ? 'ot-auth-link-btn' : 'btn btn-secondary'}
          style={isModal ? { display: 'block', width: '100%', textAlign: 'center', marginTop: '12px' } : { width: '100%', justifyContent: 'center', marginTop: '10px' }}
        >
          Use a different account
        </button>
      )}
    </form>
  );
}
