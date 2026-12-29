/** Small text and URL normalization helpers for Onboard3Profile. */

/** Trims stray leading punctuation (commas, semicolons, whitespace) from choice option text. */
export function sanitizeOptionText(raw: string): string {
  return raw.replace(/^[\s,;]+/, '').trim();
}

/**
 * Normalizes a URL for comparing submitted sources against read URLs/gaps:
 * lowercases scheme and host, drops optional `www.`, strips hash and trailing slashes.
 */
export function normalizeUrlKey(raw: string): string | null {
  const cleaned = raw.trim().replace(/[.,;:)>]+$/, '');
  if (cleaned === '' || /\s/.test(cleaned)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(cleaned)
    ? cleaned
    : /^[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:[/:?#]|$)/i.test(cleaned)
      ? `https://${cleaned}`
      : null;
  if (withScheme === null) return null;
  try {
    const parsed = new URL(withScheme);
    const protocol = parsed.protocol.toLowerCase();
    if (protocol !== 'http:' && protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const path = parsed.pathname.replace(/\/+$/, '');
    return `${protocol}//${host}${path}${parsed.search}`;
  } catch {
    return null;
  }
}

const urlInTextPattern =
  /(?:https?:\/\/[^\s<>"',;)]+|(?<![@\w/])(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s<>"',;)]*)?)/gi;
const notReadGapPattern = /\b(?:not\s+read(?:\s+yet)?|unread|could\s+not\s+read|pending)\b/i;

/** Returns URL keys found inside a free-text gap or step string. */
export function extractUrlKeys(text: string): string[] {
  const keys: string[] = [];
  for (const match of text.matchAll(urlInTextPattern)) {
    const key = normalizeUrlKey(match[0]);
    if (key !== null) keys.push(key);
  }
  return keys;
}

/** Returns true when a profile gap text only notes an already-read URL as unread. */
export function isGapCoveredByReadUrls(gap: string, readKeys: ReadonlySet<string>): boolean {
  if (readKeys.size === 0) return false;
  const direct = normalizeUrlKey(gap);
  if (direct !== null && readKeys.has(direct)) return true;
  if (!notReadGapPattern.test(gap)) return false;
  const urls = extractUrlKeys(gap);
  return urls.some((key) => readKeys.has(key));
}

/** Detects overly terse or numeric/abbreviated labels such as "UTM" or "1, 5, 15". */
export function isTerseFactText(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed === '') return false;
  if (/^[\d\s,./:%+-]+$/.test(trimmed)) return true;
  if (/^[A-Z0-9_-]{1,8}$/.test(trimmed)) return true;
  const words = trimmed.split(/\s+/).filter(Boolean);
  return trimmed.length <= 16 && words.length <= 2;
}
