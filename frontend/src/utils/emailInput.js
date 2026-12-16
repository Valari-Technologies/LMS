/**
 * Appends the default domain to a bare username (letters, digits, underscores only,
 * no "@" or "." or hyphens/spaces), leaving any full address or clearly invalid
 * string (e.g. "not-an-email", "name.example.com") untouched so client validation
 * can reject malformed values cleanly.
 */
export function withDefaultEmailDomain(value, domain = 'gmail.com') {
  if (!value) return value;
  const trimmed = value.trim();
  if (!trimmed || trimmed.includes('@')) return trimmed;
  if (!/^[A-Za-z0-9_]+$/.test(trimmed)) return trimmed;
  return `${trimmed}@${domain}`;
}
