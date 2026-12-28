/**
 * What the first HTML of a page says, before any script runs: the facts that the checks of chapter 09 section 5.1 and
 * chapter 10 section 5.5 are made from. The markup is somebody's text, so it is walked once from its start to its
 * end, with no pattern that a page could make slow.
 */
import { createHash } from 'node:crypto';
import { textOfPage } from '@superseo/api/domain/browser/page-text';
import { z } from 'zod';
import { pageAddress } from './address.ts';

export const markupFactsSchema = z.object({
  title: z.string().nullable(),
  titles: z.int(),
  description: z.string().nullable(),
  headings: z.array(z.string()),
  /** Every canonical address that the page declares. A sound page has one. */
  canonicals: z.array(z.string()),
  /** Raw `href` values from `<link rel="canonical">` before resolution, so relative canonicals can be flagged. */
  raw_canonicals: z.array(z.string()).optional(),
  language: z.string().nullable(),
  hreflang: z.array(z.object({ language: z.string(), url: z.string() })),
  /** The words of the robots tags, by whom they are for. */
  robots: z.array(z.object({ crawler: z.string(), says: z.string() })),
  is_noindex: z.boolean(),
  structured_data: z.array(
    z.object({
      form: z.enum(['json_ld', 'microdata', 'rdfa']),
      types: z.array(z.string()),
      is_valid: z.boolean(),
      /** The JSON as it stands on the page, cut where it is long. */
      text: z.string().nullable(),
    }),
  ),
  /** Result of full-HTML rating honesty inspection (hidden styles, microdata/RDFa, external publisher). */
  rating_honest: z.object({ claimed: z.boolean(), reason: z.string().nullable() }).optional(),
  links: z.array(z.object({ url: z.string(), text: z.string(), nofollow: z.boolean() })),
  /** Characters of text that a reader sees without scripts. */
  characters: z.int(),
  /** It is made by scripts, and says nothing before they ran. */
  needs_scripts: z.boolean(),
  /** Of the main text and the title, without the parts around it and without dates. */
  content_hash: z.string(),
  /** Line-preserving visible main text (bounded) for self-ranking list and cross-page similarity checks. */
  list_text: z.string().optional(),
});
export type MarkupFacts = z.infer<typeof markupFactsSchema>;

interface Tag {
  readonly name: string;
  readonly closes: boolean;
  readonly attributes: ReadonlyMap<string, string>;
  /** Where it begins, and where what follows it begins. */
  readonly from: number;
  readonly to: number;
  /** What stands in an element that holds text alone, such as a script. */
  readonly inner: string | null;
}

/** Text with its signs written out. A sign that opens nothing is made harmless first, so it is read only once. */
export const plain = (text: string): string =>
  text.includes('&') || text.includes('<') ? textOfPage(text.replaceAll('<', '&lt;')) : text.trim();

const holdsText: ReadonlySet<string> = new Set(['script', 'style', 'title', 'textarea']);
const isSpace = (sign: string | undefined): boolean => sign !== undefined && /\s/.test(sign);
const nameEnd = /[\s/>]/g;
const attributeEnd = /[\s=/>]/g;
const valueEnd = /[\s>]/g;

/** The first place from `at` on where the pattern fits, or the end. */
function next(pattern: RegExp, text: string, at: number): number {
  pattern.lastIndex = at;
  return pattern.exec(text)?.index ?? text.length;
}

const none: ReadonlyMap<string, string> = new Map();

function* tagsOf(markup: string): Generator<Tag> {
  const lower = markup.toLowerCase();
  let at = 0;
  for (;;) {
    const from = markup.indexOf('<', at);
    if (from === -1) return;
    if (markup.startsWith('<!--', from)) {
      const end = markup.indexOf('-->', from + 4);
      if (end === -1) return;
      at = end + 3;
      yield { name: '!--', closes: false, attributes: none, from, to: at, inner: null };
      continue;
    }
    const closes = markup[from + 1] === '/';
    const start = from + (closes ? 2 : 1);
    if (!/[a-z]/.test(lower[start] ?? '')) {
      at = from + 1;
      continue;
    }
    let place = next(nameEnd, lower, start);
    const name = lower.slice(start, place);
    const attributes = new Map<string, string>();
    while (place < markup.length && markup[place] !== '>') {
      if (isSpace(markup[place]) || markup[place] === '/' || markup[place] === '=') {
        place += 1;
        continue;
      }
      const end = next(attributeEnd, lower, place);
      const key = lower.slice(place, end);
      place = end;
      while (isSpace(markup[place])) place += 1;
      let value = '';
      if (markup[place] === '=') {
        place += 1;
        while (isSpace(markup[place])) place += 1;
        const quote = markup[place];
        if (quote === '"' || quote === "'") {
          const close = markup.indexOf(quote, place + 1);
          if (close === -1) return;
          value = markup.slice(place + 1, close);
          place = close + 1;
        } else {
          const close = next(valueEnd, markup, place);
          value = markup.slice(place, close);
          place = close;
        }
      }
      if (!attributes.has(key)) attributes.set(key, plain(value));
    }
    if (place >= markup.length) return;
    let to = place + 1;
    let inner: string | null = null;
    if (!closes && holdsText.has(name)) {
      const end = lower.indexOf(`</${name}`, to);
      const until = end === -1 ? markup.length : end;
      inner = markup.slice(to, until);
      to = until;
    }
    yield { name, closes, attributes, from, to, inner };
    at = to;
  }
}

const most = { links: 3_000, headings: 20, structured: 20, tags: 200, text: 200, json: 20_000 } as const;
/** Below this many characters a page of scripts has said nothing yet. */
const littleText = 200;

const months =
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const dates = new RegExp(
  `\\b(?:\\d{4}-\\d{2}-\\d{2}|(?:${months})\\.? \\d{1,2}(?:st|nd|rd|th)?,? \\d{4}|\\d{1,2}\\.? (?:${months})\\.? \\d{4})\\b`,
  'gi',
);

/** The types of a piece of JSON-LD, those inside `@graph` with them. */
function typesIn(value: unknown, depth = 0): string[] {
  if (depth > 6 || typeof value !== 'object' || value === null) return [];
  if (Array.isArray(value)) return value.flatMap((one) => typesIn(one, depth + 1));
  const own = (value as Record<string, unknown>)['@type'];
  const types = (Array.isArray(own) ? own : [own]).filter((one) => typeof one === 'string');
  return [...types, ...Object.values(value).flatMap((one) => typesIn(one, depth + 1))];
}

const parsed = (text: string): { is_valid: boolean; types: string[] } => {
  try {
    return { is_valid: true, types: [...new Set(typesIn(JSON.parse(text)))].slice(0, 50) };
  } catch {
    return { is_valid: false, types: [] };
  }
};

const jsonLdTypesOf = (item: Record<string, unknown>): string[] =>
  [item['@type']]
    .flat()
    .filter((type): type is string => typeof type === 'string')
    .map((type) => type.replace(/^.*[/:]/, ''));

function collectJsonLdNodes(node: unknown, out: Record<string, unknown>[]): void {
  if (Array.isArray(node)) {
    for (const item of node) collectJsonLdNodes(item, out);
    return;
  }
  if (typeof node !== 'object' || node === null) return;
  const record = node as Record<string, unknown>;
  out.push(record);
  for (const value of Object.values(record)) collectJsonLdNodes(value, out);
}

const styleColour = (style: string, name: string): string | undefined =>
  new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;!]+)`, 'i').exec(style)?.[1]?.trim().toLowerCase();

function isHiddenStyle(style: string): boolean {
  if (/display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\.0+)?\s*(?:;|!|$)/i.test(style))
    return true;
  if (/font-size\s*:\s*0(?:\.0+)?(?:px|em|rem|%|pt)?\s*(?:;|!|$)/i.test(style)) return true;
  if (/(?:text-indent|margin-inline-start|top)\s*:\s*-\d{3,}/i.test(style)) return true;
  if (/\b(?:left|margin-left)\s*:\s*-\d{3,}/i.test(style)) return true;
  const ink = styleColour(style, 'color');
  const paper = styleColour(style, 'background-color') ?? styleColour(style, 'background');
  return ink !== undefined && ink === paper;
}

function visibleProseForReviews(html: string): string {
  const withoutHidden = html
    .replace(/<!--[\s\S]*?(?:-->|$)/g, ' ')
    .replace(/<(script|style|template|noscript|head)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<([a-z][a-z0-9-]*)\b([^>]*)>[\s\S]*?<\/\1\s*>/gi, (whole, _tag: string, attrs: string) => {
      const style = /\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
      const hidden = /(?:^|\s)hidden(?:\s|=|$)/i.test(attrs) || isHiddenStyle(style?.[1] ?? style?.[2] ?? '');
      return hidden ? ' ' : whole;
    });
  return withoutHidden
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const ratingNamePattern = /AggregateRating|aggregateRating|ratingValue|["'](?:[^"']*[:/])?Review["']/;
const microdataRatingPattern =
  /\b(?:itemtype|typeof|vocab)\s*=\s*["']?[^"'>]*?(?:AggregateRating|Review)\b|\b(?:itemprop|property)\s*=\s*["']?[^"'>]*?(?:aggregateRating|ratingValue|review)\b/i;

/** Checks structured-data ratings against visible page reviews, external publishers, microdata/RDFa, and invalid JSON-LD. */
function checkRatingHonesty(
  html: string,
  jsonLdBodies: readonly string[],
): { readonly claimed: boolean; readonly reason: string | null } {
  const nodes: Record<string, unknown>[] = [];
  let unreadableRating = false;
  for (const body of jsonLdBodies) {
    try {
      collectJsonLdNodes(JSON.parse(body), nodes);
    } catch {
      if (ratingNamePattern.test(body)) unreadableRating = true;
    }
  }
  const ratings = nodes.filter(
    (item) =>
      'ratingValue' in item ||
      jsonLdTypesOf(item).some((type) =>
        ['AggregateRating', 'Rating', 'EmployerAggregateRating'].includes(type),
      ),
  );
  const reviews = nodes.filter((item) => jsonLdTypesOf(item).includes('Review'));
  const htmlWithoutJsonLd = html.replace(
    /<script\b[^>]*application\/ld\+json[^>]*>[\s\S]*?<\/script>/gi,
    ' ',
  );
  const microdataClaim = microdataRatingPattern.test(htmlWithoutJsonLd);
  if (ratings.length === 0 && reviews.length === 0 && !unreadableRating && !microdataClaim) {
    return { claimed: false, reason: null };
  }
  const seen = visibleProseForReviews(htmlWithoutJsonLd);
  const isReviewShown = (item: Record<string, unknown>): boolean => {
    const body = item.reviewBody ?? item.description;
    return typeof body === 'string' && body.trim() !== '' && seen.includes(body.trim().slice(0, 120));
  };
  const inlineReviewsShown = [
    ...htmlWithoutJsonLd.matchAll(
      /\b(?:itemprop|property)\s*=\s*["']?(?:schema:)?reviewBody\b["']?[^>]*>([^<]{12,})/gi,
    ),
  ].some(([, words = '']) => words.trim() !== '' && seen.includes(words.trim().slice(0, 120)));
  const shown = reviews.some(isReviewShown) || inlineReviewsShown;
  const every = reviews.every(isReviewShown);
  const elsewhere = reviews.some((item) => typeof item.publisher === 'object' && item.publisher !== null);
  if (elsewhere) {
    return {
      claimed: true,
      reason:
        'The markup carries reviews gathered from another site. Only reviews left on this page may be marked up.',
    };
  }
  if (!shown || !every || unreadableRating) {
    return {
      claimed: true,
      reason: 'The markup states a rating with no visible reviews from users on the page.',
    };
  }
  return { claimed: true, reason: null };
}

/** Parts that stand around the text of a page, so that a new link in the footer changes no page. */
const around: ReadonlySet<string> = new Set(['nav', 'footer', 'aside', 'time', 'header']);
/** What no reader sees as text. */
const unseen: ReadonlySet<string> = new Set(['noscript', 'template', 'svg']);
const inLine: ReadonlySet<string> = new Set(
  '!-- a abbr b bdi bdo cite code data del em font i ins kbd label mark q s samp small span strong sub sup time u var wbr'.split(
    ' ',
  ),
);

/** The text of a part of the page, without the elements that `leavesOut` names. One walk over its tags. */
function textOf(
  markup: string,
  tags: readonly Tag[],
  { from = 0, to = markup.length }: { from?: number; to?: number },
  leavesOut: (tag: Tag) => boolean = () => false,
): string {
  const pieces: string[] = [];
  let at = from;
  let cut: { readonly name: string; depth: number } | null = null;
  for (const tag of tags) {
    if (tag.from < from) continue;
    if (tag.from >= to) break;
    if (cut === null) pieces.push(markup.slice(at, tag.from), inLine.has(tag.name) ? '' : '\n');
    // What a script holds is behind the tag, and no text.
    at = tag.to + (tag.inner !== null && tag.name !== 'textarea' ? tag.inner.length : 0);
    if (cut !== null) {
      if (tag.name !== cut.name) continue;
      cut.depth += tag.closes ? -1 : 1;
      if (cut.depth === 0) cut = null;
    } else if (!tag.closes && (unseen.has(tag.name) || leavesOut(tag))) cut = { name: tag.name, depth: 1 };
  }
  if (cut === null) pieces.push(markup.slice(Math.min(at, to), to));
  return plain(pieces.join(''));
}

/** The main text of the page, which a changed date, a menu and a footer leave as it was. */
function mainText(markup: string, tags: readonly Tag[]): string {
  const opens = tags.find(({ name, closes }) => name === 'main' && !closes);
  const ends = tags.findLast(({ name, closes }) => name === 'main' && closes);
  const hasMain = opens !== undefined && ends !== undefined && ends.from > opens.to;
  let articles = 0;
  return textOf(markup, tags, hasMain ? { from: opens.to, to: ends.from } : {}, (tag) => {
    if (tag.name === 'article') articles += 1;
    // A header inside the text holds its heading.
    return around.has(tag.name) && !(tag.name === 'header' && (hasMain || articles > 0));
  });
}

/** Reads the page. `url` is where it stands: its links are relative to that, or to its own base. */
export function readMarkup(markup: string, url: string): MarkupFacts {
  const tags = [...tagsOf(markup)];
  const base = tags.find(({ name, attributes }) => name === 'base' && attributes.has('href'));
  const from = pageAddress(base?.attributes.get('href') ?? '', url) ?? url;
  const titles: string[] = [];
  const headings: string[] = [];
  const canonicals: string[] = [];
  const raw_canonicals: string[] = [];
  const hreflang: MarkupFacts['hreflang'] = [];
  const robots: MarkupFacts['robots'] = [];
  const structured: MarkupFacts['structured_data'] = [];
  const jsonLdBodies: string[] = [];
  const links = new Map<string, MarkupFacts['links'][number]>();
  const marked = { microdata: new Set<string>(), rdfa: new Set<string>() };
  let description: string | null = null;
  let language: string | null = null;
  let hasScripts = false;
  let isInDrawing = 0;
  let anchors = 0;

  tags.forEach((tag, index) => {
    const { name, closes, attributes, inner } = tag;
    if (name === 'svg') isInDrawing += closes ? -1 : 1;
    if (closes) return;
    const value = (key: string) => attributes.get(key) ?? '';
    const textUntil = (name: string): string => {
      const inside = tags.slice(index + 1, index + most.tags);
      const end = inside.find((one) => one.name === name);
      const to = Math.min(end?.from ?? markup.length, tag.to + 5_000);
      return textOf(markup, inside, { from: tag.to, to }).replace(/\s+/g, ' ').slice(0, most.text);
    };
    if (value('itemtype') !== '') marked.microdata.add(value('itemtype').split('/').at(-1) ?? '');
    if (value('typeof') !== '') marked.rdfa.add(value('typeof'));
    if (name === 'html') language = value('lang') || value('xml:lang') || null;
    // A drawing has titles of its own.
    else if (name === 'title' && isInDrawing <= 0) titles.push(plain(inner ?? '').slice(0, 1_000));
    else if (name === 'h1' && headings.length < most.headings) headings.push(textUntil('h1'));
    else if (name === 'script') {
      if (/^application\/ld\+json/i.test(value('type'))) {
        if (structured.length >= most.structured) return;
        const text = (inner ?? '').trim();
        jsonLdBodies.push(text);
        structured.push({ form: 'json_ld', ...parsed(text), text: text.slice(0, most.json) });
      } else hasScripts = true;
    } else if (name === 'meta') {
      const whose = value('name').toLowerCase();
      if (whose === 'description') description ??= value('content').slice(0, 1_000);
      if (['robots', 'googlebot', 'bingbot'].includes(whose)) {
        robots.push({ crawler: whose, says: value('content').toLowerCase().slice(0, most.text) });
      }
    } else if (name === 'link') {
      const rel = value('rel').toLowerCase().split(/\s+/);
      const rawHref = attributes.has('href') ? value('href').trim() : '';
      if (rel.includes('canonical') && rawHref !== '') raw_canonicals.push(rawHref);
      const address = attributes.has('href') ? pageAddress(value('href'), from) : null;
      if (address === null) return;
      if (rel.includes('canonical')) canonicals.push(address);
      if (rel.includes('alternate') && value('hreflang') !== '' && hreflang.length < most.tags) {
        hreflang.push({ language: value('hreflang'), url: address });
      }
    } else if (name === 'a' && attributes.has('href') && anchors < most.links) {
      anchors += 1;
      const address = pageAddress(value('href'), from);
      if (address === null) return;
      const picture = tags
        .slice(index + 1, index + 6)
        .find((one) => one.name === 'img' || (one.name === 'a' && one.closes));
      const text = textUntil('a') || (picture?.attributes.get('alt') ?? '').slice(0, most.text);
      const key = `${address} ${text}`;
      const nofollow = value('rel').toLowerCase().split(/\s+/).includes('nofollow');
      if (!links.has(key)) links.set(key, { url: address, text, nofollow });
    }
  });

  for (const form of ['microdata', 'rdfa'] as const) {
    const types = [...marked[form]].filter((type) => type !== '').slice(0, 50);
    if (types.length > 0) structured.push({ form, types, is_valid: true, text: null });
  }
  const [title = null] = titles;
  const characters = textOf(markup, tags, {}).length;
  const rawMain = mainText(markup, tags);
  const main = rawMain.replace(dates, '').replace(/\s+/g, ' ').trim();
  const list_text = rawMain
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line !== '')
    .join('\n')
    .slice(0, 12_000);
  return {
    title,
    titles: titles.length,
    description,
    headings,
    canonicals,
    raw_canonicals,
    language,
    hreflang,
    robots,
    is_noindex: robots.some(({ says }) => /\b(?:noindex|none)\b/.test(says)),
    structured_data: structured,
    rating_honest: checkRatingHonesty(markup, jsonLdBodies),
    links: [...links.values()],
    characters,
    needs_scripts: characters < littleText && hasScripts,
    content_hash: createHash('sha256')
      .update(`${title ?? ''}\n${main}`)
      .digest('hex'),
    list_text,
  };
}
