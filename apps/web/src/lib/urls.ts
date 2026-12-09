const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const EMAIL = /^[^\s@/:]+@[^\s@/:]+\.[^\s@/:]+$/;

function isValidUrl(value: string, protocols: readonly string[]): boolean {
  try {
    return protocols.includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

/**
 * Turns what someone typed into a link target, or null if it is not safe to link to.
 * Only http, https and mailto are allowed. Anything else with a scheme (javascript:, data:, ...)
 * is rejected, so a link can never run script when clicked.
 */
export function normalizeLinkUrl(input: string): string | null {
  const value = input.trim();
  if (!value || /\s/.test(value)) return null;

  if (SCHEME.test(value)) {
    return isValidUrl(value, ['http:', 'https:', 'mailto:']) ? value : null;
  }
  if (EMAIL.test(value)) return `mailto:${value}`;

  // A bare domain such as "example.com/page": assume https.
  const candidate = `https://${value}`;
  return value.includes('.') && isValidUrl(candidate, ['https:']) ? candidate : null;
}

/** Images by link must be https (http images are blocked as mixed content on secure sites). */
export function normalizeImageUrl(input: string): string | null {
  const value = input.trim();
  return /^https:\/\//i.test(value) && !/\s/.test(value) && isValidUrl(value, ['https:'])
    ? value
    : null;
}
