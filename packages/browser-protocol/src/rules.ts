/** What the rule of a place says about addresses. The platform and the broker ask it with the same words. */

/**
 * Whether an address is one that no read may open. A pattern is a path with `*` for any run of characters, such as
 * `/logout*` or `/*?action=delete*`, or a whole address, `https://example.com/account/*`. The case of the letters
 * does not count, and what is written in another way is read first: `/%6Cogout` is `/logout`.
 */
export function isClosedAddress(address: string, patterns: readonly string[]): boolean {
  const url = URL.parse(address);
  if (url === null) return false;
  const read = (text: string) => {
    try {
      return decodeURIComponent(text);
    } catch {
      return text;
    }
  };
  const path = read(`${url.pathname}${url.search}`).replace(/\/{2,}/g, '/');
  // `/logout` closes `/logout/` and `/logout?next=/` too: a site answers all three alike.
  const forms = [path, read(url.pathname), read(url.pathname).replace(/(?<=.)\/+$/, '')];
  return patterns.some((pattern) => {
    const isWhole = /^https?:\/\//i.test(pattern);
    const fits = new RegExp(
      `^${pattern
        .replace(/^https?:/i, '')
        .split('*')
        .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('.*')}$`,
      'is',
    );
    return forms.some((form) => fits.test(isWhole ? `//${url.host}${form}` : form));
  });
}
