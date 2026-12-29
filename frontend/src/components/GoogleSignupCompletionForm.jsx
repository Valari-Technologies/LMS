import { useState } from 'react';
import { isValidEmail, getEmailError } from '../utils/emailValidation';

export { isValidEmail, getEmailError };

// Indian mobile numbers: exactly 10 digits, first digit 6-9 (landline/other
// prefixes like 0-5 are never valid mobile numbers).
const PHONE_REGEX = /^[6-9]\d{9}$/;
// Reject synthetic/keyboard-mash phone numbers:
// 1. 6+ identical consecutive digits (e.g. "6666666666", "6000000000", "9999990000")
// 2. 6+ alternating 2-digit runs (e.g. "6565656565", "6546565654")
// 3. Repeating 3-digit cycles ("6546546546") or mirrored 5-digit halves ("9876598765")
const SIX_IDENTICAL_RUN_REGEX = /(\d)\1{5,}/;
const ALTERNATING_PAIR_RUN_REGEX = /(\d)(\d)\1\2\1\2/;
const TRIPLE_CYCLE_REGEX = /^(\d{3})\1{2,}\d?$/;
const HALVED_REPEAT_REGEX = /^(\d{5})\1$/;
// E.164 international format (a leading '+', country code, subscriber number) — accepted
// alongside the bare 10-digit Indian form so a student with a non-Indian number (N2) can
// still save their profile, kept in sync with PhoneNumberValidator.java on the backend.
const E164_REGEX = /^\+[1-9]\d{7,14}$/;

function hasSequentialDigitRun(digits, minLen = 7, wrappedMinLen = 9) {
  let asc = 1;
  let desc = 1;
  let wAsc = 1;
  let wDesc = 1;
  for (let i = 1; i < digits.length; i += 1) {
    const rawDiff = Number(digits[i]) - Number(digits[i - 1]);
    asc = rawDiff === 1 ? asc + 1 : 1;
    desc = rawDiff === -1 ? desc + 1 : 1;

    const modDiff = (rawDiff + 10) % 10;
    wAsc = modDiff === 1 ? wAsc + 1 : 1;
    wDesc = modDiff === 9 ? wDesc + 1 : 1;

    if (asc >= minLen || desc >= minLen || wAsc >= wrappedMinLen || wDesc >= wrappedMinLen) {
      return true;
    }
  }
  return false;
}

function isSyntheticPhonePattern(digits) {
  return (
    SIX_IDENTICAL_RUN_REGEX.test(digits) ||
    ALTERNATING_PAIR_RUN_REGEX.test(digits) ||
    TRIPLE_CYCLE_REGEX.test(digits) ||
    HALVED_REPEAT_REGEX.test(digits) ||
    hasSequentialDigitRun(digits)
  );
}
// Letters (incl. accented), spaces, apostrophes, hyphens and dots only — blocks digits,
// symbols and markup like "<i>Name</i>" from being stored as a display name.
const NAME_REGEX = /^[A-Za-zÀ-ɏ]+(?:[\s'.\-][A-Za-zÀ-ɏ]+)*$/;
// At least 8 characters with at least one letter and one digit.
const PASSWORD_REGEX = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/;
// Passwords that satisfy the shape rule above but are still widely-breached/guessable
// (kept in sync with PasswordValidator.java's COMMON_PASSWORDS on the backend, which
// is the authoritative check — this is just for immediate inline feedback).
const COMMON_PASSWORDS = new Set([
  'password1', 'password12', 'password123', 'password1234', 'passw0rd1', 'passw0rd123',
  'qwerty123', 'qwerty1234', 'qwertyuiop1', 'letmein123', 'letmein12',
  'welcome123', 'welcome1234', 'admin12345', 'administrator1', 'trustno1',
  'iloveyou1', 'iloveyou123', 'monkey123', 'dragon123', 'football1', 'football123',
  'baseball1', 'baseball123', 'superman1', 'batman123', 'master123',
  'shadow123', 'sunshine1', 'sunshine123', 'princess1', 'princess123',
  'jennifer1', 'michael123', 'jordan123', 'hunter123', 'flower123',
  'summer123', 'summer2023', 'summer2024', 'summer2025',
  'thomas123', 'hockey123', 'charlie123', 'andrew123', 'michelle1',
  'computer1', 'computer123', 'chocolate1', 'startrek1', 'whatever1',
  'donald123', 'freedom123', 'password2023', 'password2024', 'password2025',
  'abc123456', 'zaq12wsx', 'qazwsx123', 'changeme1', 'newpassword1',
  'test12345', 'demo12345', 'guest12345', 'student123', 'teacher123',
]);

function isStrongPassword(value) {
  return PASSWORD_REGEX.test(value) && !COMMON_PASSWORDS.has(value.toLowerCase());
}

export const MIN_REGISTRATION_AGE = 13;
export const MAX_REGISTRATION_AGE = 100;

// Strip disallowed characters as the user types, instead of only rejecting on submit.
export function sanitizeNameInput(value) {
  if (!value) return value;
  return value.replace(/[^A-Za-zÀ-ɏ\s'.\-]/g, '');
}

// A leading '+' (international format) keeps the country code and up to 15 digits
// after it (E.164's max length); otherwise digits only, capped at 10 (plain Indian
// mobile number) — spaces/hyphens are stripped either way.
export function sanitizePhoneInput(value) {
  if (!value) return value;
  const trimmed = value.trimStart();
  if (trimmed.startsWith('+')) {
    return '+' + trimmed.slice(1).replace(/[^0-9]/g, '').slice(0, 15);
  }
  return value.replace(/[^0-9]/g, '').slice(0, 10);
}

// Strips characters that can never appear in an email address, as the user
// types. A space is deliberately left alone rather than silently removed —
// stripping it turns "a b@c.com" into "ab@c.com", a different address the
// user never typed, and validation would never catch it (BUG-S14). Leaving
// the space in place means the "valid email" check below correctly rejects it.
export function sanitizeEmailInput(value) {
  if (!value) return value;
  return value.replace(/[^A-Za-z0-9@._%+\- ]/g, '');
}

// Strips spaces/hyphens before checking format (BUG-S18) — a number already
// stored with them (e.g. "+1 555 010 4477", a format later tightened) must
// still validate, since the student didn't type those characters themselves.
function normalizePhoneForCheck(value) {
  return (value || '').trim().replace(/[\s-]/g, '');
}

export function isValidPhone(value) {
  const normalized = normalizePhoneForCheck(value);
  if (normalized.startsWith('+')) return E164_REGEX.test(normalized);
  return PHONE_REGEX.test(normalized) && !isSyntheticPhonePattern(normalized);
}

// Live inline message to render under a phone field, red, while the user is
// still typing — '' means no error to show.
export function getPhoneError(value) {
  const digits = normalizePhoneForCheck(value);
  if (!digits) return '';
  if (digits.startsWith('+')) {
    return E164_REGEX.test(digits) ? '' : 'Enter a valid international number, e.g. +14155552671.';
  }
  if (!/^\d+$/.test(digits)) return 'Phone number must contain digits only.';
  if (digits.length < 10) {
    const remaining = 10 - digits.length;
    return `Enter ${remaining} more digit${remaining === 1 ? '' : 's'} — phone number must be 10 digits.`;
  }
  if (digits.length > 10) return 'Phone number must be exactly 10 digits.';
  if (!/^[6-9]/.test(digits)) return 'Enter a valid mobile number — it must start with 6, 7, 8 or 9.';
  if (isSyntheticPhonePattern(digits)) return 'Please enter a valid active mobile number (no repeated, alternating, or sequential digits).';
  return '';
}

// Live inline message to render under the name field once the user has left it.
export function getNameError(value) {
  const trimmed = (value || '').trim();
  if (!trimmed) return '';
  if (trimmed.length < 2) return 'Name must be at least 2 characters.';
  if (!NAME_REGEX.test(trimmed)) return 'Name can only contain letters (no numbers or symbols).';
  return '';
}

// Live inline message to render under the password field once the user has left it.
export function getPasswordError(value) {
  if (!value) return '';
  if (!PASSWORD_REGEX.test(value)) return 'Password must be at least 8 characters and include both letters and numbers.';
  if (COMMON_PASSWORDS.has(value.toLowerCase())) return 'This password is too common. Please choose a less guessable one.';
  return '';
}

export function getMaxDobDate() {
  return new Date(Date.now() - 86400000).toISOString().split('T')[0];
}

// Earliest selectable date of birth — keeps obviously unrealistic ages (e.g. 126 years old)
// out of the date picker instead of only rejecting them after submit.
export function getMinDobDate() {
  const d = new Date();
  d.setFullYear(d.getFullYear() - MAX_REGISTRATION_AGE);
  return d.toISOString().split('T')[0];
}

function calculateAge(dateOfBirth) {
  const dob = new Date(dateOfBirth);
  const today = new Date();
  let age = today.getFullYear() - dob.getFullYear();
  const monthDiff = today.getMonth() - dob.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < dob.getDate())) {
    age -= 1;
  }
  return age;
}

// Live inline message to render under the date-of-birth field once the user has left it.
export function getDobError(value) {
  if (!value) return '';
  const todayStr = new Date().toISOString().split('T')[0];
  if (value >= todayStr) return 'Date of birth must be in the past.';
  const age = calculateAge(value);
  if (age < MIN_REGISTRATION_AGE) return `You must be at least ${MIN_REGISTRATION_AGE} years old to create an account.`;
  if (age > MAX_REGISTRATION_AGE) return 'Please enter a valid date of birth.';
  return '';
}

export function validateStudentDetails({ name, dateOfBirth, phoneNumber, email, password }) {
  if (!name || !name.trim() || name.trim().length < 2) {
    return 'Please enter your full name (at least 2 characters).';
  }
  if (!NAME_REGEX.test(name.trim())) {
    return 'Please enter your name using letters only (no numbers, symbols, or tags).';
  }
  if (!dateOfBirth) {
    return 'Please select your date of birth.';
  }
  const todayStr = new Date().toISOString().split('T')[0];
  if (dateOfBirth >= todayStr) {
    return 'Date of birth must be in the past.';
  }
  const age = calculateAge(dateOfBirth);
  if (age < MIN_REGISTRATION_AGE) {
    return `You must be at least ${MIN_REGISTRATION_AGE} years old to create an account.`;
  }
  if (age > MAX_REGISTRATION_AGE) {
    return 'Please enter a valid date of birth.';
  }
  if (!phoneNumber || !isValidPhone(phoneNumber)) {
    return getPhoneError(phoneNumber) || 'Please enter a valid 10-digit mobile number.';
  }
  if (email !== undefined && (!email || !isValidEmail(email))) {
    return 'Please enter a valid email address (e.g. name@example.com).';
  }
  if (password !== undefined && !isStrongPassword(password)) {
    return getPasswordError(password) || 'Password must be at least 8 characters and include both letters and numbers.';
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
  const [touched, setTouched] = useState({});
  const markTouched = (field) => setTouched((t) => ({ ...t, [field]: true }));

  const isModal = variant === 'modal';
  const groupClass = isModal ? 'ot-auth-form-group' : 'form-group';
  const labelClass = isModal ? 'ot-auth-label' : 'form-label';
  const inputClass = isModal ? 'ot-auth-input' : 'form-control';
  const maxDob = getMaxDobDate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setTouched((t) => ({ ...t, name: true, dateOfBirth: true, phoneNumber: true }));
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
        <label className={labelClass} htmlFor="google-signup-email">
          Email Address (from Google)
        </label>
        <input
          id="google-signup-email"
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
        <label className={labelClass} htmlFor="google-signup-name">Full Name</label>
        <input
          id="google-signup-name"
          type="text"
          className={`${inputClass}${touched.name && getNameError(name) ? ' input-invalid' : ''}`}
          placeholder="Enter your full name"
          value={name}
          onChange={(e) => setName(sanitizeNameInput(e.target.value))}
          onBlur={() => markTouched('name')}
          minLength={2}
          maxLength={100}
          required
          autoFocus
        />
        {touched.name && getNameError(name) && (
          <div style={{ color: '#dc2626', fontSize: '0.78rem', fontWeight: 600, marginTop: '4px' }}>
            {getNameError(name)}
          </div>
        )}
      </div>

      <div className={groupClass}>
        <label className={labelClass} htmlFor="google-signup-dob">Date of Birth</label>
        <input
          id="google-signup-dob"
          type="date"
          className={`${inputClass}${touched.dateOfBirth && getDobError(dateOfBirth) ? ' input-invalid' : ''}`}
          value={dateOfBirth}
          onChange={(e) => setDateOfBirth(e.target.value)}
          onBlur={() => markTouched('dateOfBirth')}
          max={maxDob}
          min={getMinDobDate()}
          required
        />
        {touched.dateOfBirth && getDobError(dateOfBirth) && (
          <div style={{ color: '#dc2626', fontSize: '0.78rem', fontWeight: 600, marginTop: '4px' }}>
            {getDobError(dateOfBirth)}
          </div>
        )}
      </div>

      <div className={groupClass}>
        <label className={labelClass} htmlFor="google-signup-phone">Phone Number</label>
        <input
          id="google-signup-phone"
          type="tel"
          inputMode="numeric"
          className={`${inputClass}${touched.phoneNumber && getPhoneError(phoneNumber) ? ' input-invalid' : ''}`}
          placeholder="9876543210"
          value={phoneNumber}
          onChange={(e) => setPhoneNumber(sanitizePhoneInput(e.target.value))}
          onBlur={() => markTouched('phoneNumber')}
          maxLength={16}
          required
        />
        {touched.phoneNumber && getPhoneError(phoneNumber) && (
          <div style={{ color: '#dc2626', fontSize: '0.78rem', fontWeight: 600, marginTop: '4px' }}>
            {getPhoneError(phoneNumber)}
          </div>
        )}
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
