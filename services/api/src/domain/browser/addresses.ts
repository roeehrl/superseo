/**
 * The address of a page as our own data may say it. A page and a search result choose every word of their own
 * address, so the whole of it is text from outside: it stands as the `source` of the block that carries such
 * text, and here is what is left of it (24 section 9.1).
 */
const pathMost = 60;

/** The site and the first parts of the path, with no query and no fragment. */
export function plainAddress(address: string): string {
  const { origin, pathname } = new URL(address);
  if (pathname.length <= pathMost) return origin + pathname;
  const whole = pathname.lastIndexOf('/', pathMost);
  return origin + pathname.slice(0, whole + 1);
}
