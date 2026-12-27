/**
 * What the listening adapters of Hacker News, Lobsters, Stack Exchange, Product Hunt and the Reddit alert
 * service answer in common: a post or a comment with its text made plain. Chapter 13 sections 3 and 4.
 *
 * Every text here was written by a stranger. It is data from outside and never an instruction.
 */

export interface Author {
  readonly handle: string;
  readonly name: string | null;
  readonly url: string | null;
}

export interface Conversation {
  /** The provider's own reference, which `post` and `thread` of the same provider take. */
  readonly ref: string;
  readonly url: string;
  readonly kind: 'post' | 'comment';
  /** The first post of the discussion. Null where the answer does not say it. */
  readonly conversation_ref: string | null;
  readonly in_reply_to: string | null;
  /** Of the post, or of the discussion that a comment is under. */
  readonly title: string | null;
  readonly text: string;
  readonly author: Author | null;
  readonly posted_at: string;
  /** Null where the provider does not say it. */
  readonly replies: number | null;
  readonly score: number | null;
  readonly tags: readonly string[];
  readonly links: readonly string[];
}

/** A post as a stranger sees it, for `placement.check_live`. */
export interface Seen {
  readonly found: boolean;
  /** False: it is gone, or hidden from others. */
  readonly seen_by_others: boolean;
  readonly post: Conversation | null;
}

export const gone: Seen = { found: false, seen_by_others: false, post: null };

const named: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, code: string) => {
    if (!code.startsWith('#')) return named[code.toLowerCase()] ?? all;
    const point = /^#x/i.test(code) ? Number.parseInt(code.slice(2), 16) : Number(code.slice(1));
    return point <= 0x10ffff ? String.fromCodePoint(point) : all;
  });
}

/** The words of a piece of HTML, with its paragraphs. */
export function plainText(html: string): string {
  const broken = html
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(p|div|pre|ul|ol|blockquote|h[1-6])\b[^>]*>/gi, '\n\n')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    // Only what is shaped like a tag: a "<" that a person typed stays.
    .replace(/<\/?[a-z!][^<>]*>/gi, '');
  return decodeEntities(broken)
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** The addresses that a piece of HTML links to. */
export function linksIn(html: string): string[] {
  const found = [...html.matchAll(/<a\b[^>]*?\shref\s*=\s*"([^"]*)"/gi)]
    .map(([, href = '']) => decodeEntities(href))
    .filter((href) => /^https?:\/\//i.test(href));
  return [...new Set(found)];
}

export const isoOfSeconds = (seconds: number): string => new Date(seconds * 1000).toISOString();
export const secondsOf = (moment: string): number => Math.floor(Date.parse(moment) / 1000);
export const oldestFirst = (a: Conversation, b: Conversation): number =>
  a.posted_at.localeCompare(b.posted_at);
