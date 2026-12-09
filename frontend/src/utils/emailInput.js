/**
 * Appends the default domain to a bare username (no "@" at all), leaving any value that already
 * has a domain untouched. Lets users type just "admin" and have it resolved to "admin@gmail.com"
 * without affecting anyone who already typed a full address.
 */
export function withDefaultEmailDomain(value, domain = 'gmail.com') {
  if (!value) return value;
  const trimmed = value.trim();
  if (!trimmed || trimmed.includes('@')) return trimmed;
  return `${trimmed}@${domain}`;
}
