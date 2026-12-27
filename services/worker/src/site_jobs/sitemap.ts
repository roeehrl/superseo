/** The sitemaps of a site, as sitemaps.org describes them: an index, a list with dates, or a plain list. */
import { textOfPage } from '@superseo/api/domain/browser/page-text';

export interface ReadSitemap {
  /** Other sitemaps that this one names. */
  readonly sitemaps: readonly string[];
  readonly pages: readonly { readonly url: string; readonly lastmod: string | null }[];
  /** Why it is no sitemap. */
  readonly error: string | null;
}

/** What stands in the first element of this name, with the marks of XML taken off. */
function inside(piece: string, name: string): string | null {
  const opens = piece.indexOf(`<${name}>`);
  if (opens === -1) return null;
  const closes = piece.indexOf(`</${name}>`, opens);
  if (closes === -1) return null;
  const text = piece.slice(opens + name.length + 2, closes).trim();
  const [, plain] = /^<!\[CDATA\[([\s\S]*)\]\]>$/.exec(text) ?? [];
  return (plain ?? textOfPage(text)).trim();
}

/** The moment that the site declares, or null where it is no date. */
const momentOf = (text: string | null): string | null => {
  if (text === null || !/^\d{4}-\d{2}(?:-\d{2})?/.test(text)) return null;
  const at = Date.parse(text);
  return Number.isNaN(at) ? null : new Date(at).toISOString();
};

export function readSitemap(text: string): ReadSitemap {
  const entries = (name: string) =>
    text
      .split(new RegExp(`<${name}(?=[\\s>])`))
      .slice(1)
      .flatMap((piece) => {
        const url = inside(piece, 'loc');
        return url === null || url === '' ? [] : [{ url, lastmod: momentOf(inside(piece, 'lastmod')) }];
      });
  if (/<sitemapindex[\s>]/.test(text)) {
    return { sitemaps: entries('sitemap').map(({ url }) => url), pages: [], error: null };
  }
  if (/<urlset[\s>]/.test(text)) return { sitemaps: [], pages: entries('url'), error: null };
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '');
  if (lines.length > 0 && lines.every((line) => URL.canParse(line.trim()))) {
    return { sitemaps: [], pages: lines.map((line) => ({ url: line.trim(), lastmod: null })), error: null };
  }
  const isPacked = text.startsWith('\u001f');
  return { sitemaps: [], pages: [], error: isPacked ? 'It is compressed' : 'It is no sitemap' };
}

/** The sitemaps that a robots.txt names. */
export const sitemapsIn = (robots: string): string[] =>
  robots.split(/\r?\n|\r/).flatMap((line) => {
    const [, address] = /^\s*sitemap\s*:\s*(\S+)/i.exec(line) ?? [];
    return address !== undefined && URL.canParse(address) ? [address] : [];
  });
