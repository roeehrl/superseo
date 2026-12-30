/** What a reader of a page sees, out of its markup: for `browser.fetch`, which has no browser. */

/** Elements whose content no reader sees as text. */
const unseen = /<(script|style|noscript|template|svg|head)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const blocks =
  /<\/?(?:address|article|aside|blockquote|br|dd|div|dl|dt|figcaption|figure|footer|form|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|table|tbody|td|th|thead|tr|ul)\b[^>]*>/gi;

const named: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  copy: '\u00a9',
  reg: '\u00ae',
  hellip: '\u2026',
  mdash: '\u2014',
  ndash: '\u2013',
  lsquo: '\u2018',
  rsquo: '\u2019',
  ldquo: '\u201c',
  rdquo: '\u201d',
};

function character(code: number): string {
  return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
    ? String.fromCodePoint(code)
    : '';
}

/** One pass, so that `&amp;lt;` is the text "&lt;" and not a sign. */
const decode = (text: string): string =>
  text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]+));/gi, (whole, hex, decimal, name) => {
    if (hex !== undefined) return character(Number.parseInt(hex, 16));
    if (decimal !== undefined) return character(Number(decimal));
    return named[String(name).toLowerCase()] ?? whole;
  });

export function textOfPage(html: string): string {
  const title = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(html)?.[1] ?? '';
  const body = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(unseen, ' ')
    .replace(blocks, '\n')
    .replace(/<[^>]*>/g, '');
  return decode(`${title}\n${body}`)
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line, index, all) => line !== '' || (all[index - 1] ?? '') !== '')
    .join('\n')
    .trim();
}

export const isMarkup = (contentType: string): boolean =>
  /^(?:text\/html|application\/xhtml\+xml)(?:;|$)/i.test(contentType.trim());

export interface PageLink {
  readonly url: string;
  readonly path: string;
  readonly label: string;
}

const staticAssetPattern =
  /\.(?:css|js|mjs|map|png|jpe?g|gif|webp|svg|ico|woff2?|ttf|otf|eot|mp4|webm|mp3|wav|zip|dmg|pkg|exe|tar|gz|pdf)$/i;
const anchorPattern = /<a\b[^>]*?\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>"']+))[^>]*>([\s\S]*?)<\/a\s*>/gi;

const linkPriority = (path: string): number => {
  const lower = path.toLowerCase();
  if (/^\/(?:guides?|docs?|documentation|manual|help)(?:\/|$)/.test(lower)) return 0;
  if (/^\/(?:privacy|security|trust|legal|terms)(?:\/|$)/.test(lower)) return 1;
  if (/^\/(?:pricing|plans|faq|features|changelog|releases?)(?:\/|$)/.test(lower)) return 2;
  if (/^\/(?:apps?|products?)(?:\/|$)/.test(lower)) return 3;
  return 4;
};

/**
 * Extracts deduplicated same-host `<a href>` links from HTML markup, skipping fragments, scripts,
 * off-host links, and static asset files. Product-relevant paths are ordered first.
 */
export function linksOfPage(html: string, pageUrl: string, limit = 80): PageLink[] {
  let base: URL;
  try {
    base = new URL(pageUrl);
  } catch {
    return [];
  }
  base.hash = '';
  const body = html.replace(/<!--[\s\S]*?-->/g, ' ').replace(unseen, ' ');
  const byUrl = new Map<string, PageLink>();

  for (const match of body.matchAll(anchorPattern)) {
    const rawHref = match[1] ?? match[2] ?? match[3] ?? '';
    const href = decode(rawHref).trim();
    if (href === '' || href.startsWith('#') || /^(?:mailto|tel|javascript|data):/i.test(href)) continue;

    let target: URL;
    try {
      target = new URL(href, base);
    } catch {
      continue;
    }
    if ((target.protocol !== 'http:' && target.protocol !== 'https:') || target.origin !== base.origin) {
      continue;
    }
    target.hash = '';
    if (target.href === base.href) continue;
    if (staticAssetPattern.test(target.pathname) || /^\/_astro\//i.test(target.pathname)) continue;

    const inner = match[4] ?? '';
    const label = decode(inner.replace(/<[^>]*>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 140);
    const existing = byUrl.get(target.href);
    if (existing !== undefined) {
      if (existing.label === '' && label !== '') {
        byUrl.set(target.href, { ...existing, label });
      }
      continue;
    }
    byUrl.set(target.href, {
      url: target.href,
      path: `${target.pathname}${target.search}`,
      label,
    });
  }

  return [...byUrl.values()]
    .sort((a, b) => linkPriority(a.path) - linkPriority(b.path) || a.path.localeCompare(b.path))
    .slice(0, limit);
}
