/**
 * Trims a typed email address. This used to silently append "@gmail.com" to a
 * bare username (e.g. "abc" -> "abc@gmail.com") so a mistyped address would
 * still "work" — but that meant a verification code could be silently sent to
 * an address the user never actually typed. A malformed address should be
 * refused by validation instead, not guessed at (BUG-S14).
 */
export function withDefaultEmailDomain(value) {
  if (!value) return value;
  return value.trim();
}
