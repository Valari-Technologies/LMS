// Plain JS (no JSX) so it can be imported directly by the Node test runner,
// which can't parse .jsx files.
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(value) {
  return EMAIL_REGEX.test((value || '').trim());
}

// Live inline message to render under an email field once the user has left it.
export function getEmailError(value) {
  const trimmed = (value || '').trim();
  if (!trimmed) return '';
  if (!EMAIL_REGEX.test(trimmed)) return 'Please enter a valid email address (e.g. name@example.com).';
  return '';
}
