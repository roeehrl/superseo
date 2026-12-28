/** The checks that need no judgement. Chapter 22 section 6, chapter 09 section 5.1, chapter 11 section 5. */
import type { z } from 'zod';
import type { OutsideBlock } from '../../define.ts';
import type { Row } from '../shared.ts';
import type { findingSchema } from './index.ts';

export type Finding = z.infer<typeof findingSchema>;
export interface Fetched {
  readonly url: string;
  readonly status: number;
  readonly block: OutsideBlock | null;
  readonly bytes?: number;
  readonly redirects?: number;
}

const maxHtmlBytes = 2 * 1024 * 1024;
const bareAnchors = new Set(['', 'here', 'click here', 'read more', 'more', 'link', 'this']);
const encoder = new TextEncoder();

export interface CrawledLink {
  readonly url: string;
  readonly text: string;
}

export interface HreflangLink {
  readonly lang: string;
  readonly url: string;
}

export interface CrawlPageInput {
  readonly url: string;
  readonly status?: number | null;
  readonly bytes?: number;
  readonly redirects?: number;
  readonly is_home?: boolean;
  readonly links?: readonly CrawledLink[];
  readonly raw_text_length?: number;
  readonly rendered_text_length?: number | null;
  readonly raw_visible_text?: string | null;
  readonly rendered_visible_text?: string | null;
  readonly raw_title?: string | null;
  readonly rendered_title?: string | null;
  readonly raw_canonical?: string | null;
  readonly rendered_canonical?: string | null;
  readonly raw_json_ld_count?: number | null;
  readonly rendered_json_ld_count?: number | null;
  readonly title?: string | null;
  readonly html_lang?: string | null;
  readonly canonical_url?: string | null;
  readonly google_canonical_url?: string | null;
  readonly index_state?: string | null;
  readonly bing_indexed?: boolean | null;
  readonly hreflangs?: readonly HreflangLink[];
  readonly content_hash?: string | null;
  readonly previous_content_hash?: string | null;
  readonly lastmod_declared?: string | null;
  readonly previous_lastmod_declared?: string | null;
  readonly is_tool?: boolean;
  readonly tool_result?: Finding['result'] | null;
  readonly self_ranked?: boolean;
  readonly content_text?: string | null;
}

const longestPassage = 300;
const quoted = (block: OutsideBlock | null, passage: string): Finding['evidence']['passage'] =>
  block === null || passage === ''
    ? null
    : {
        quote: passage.slice(0, longestPassage),
        from: block.from,
        source: block.source,
        read_at: block.read_at,
      };

function finding(
  check: string,
  what: string,
  at: { address: string; block?: OutsideBlock | null; passage?: string },
  more: Partial<Pick<Finding, 'result' | 'result_reason' | 'severity' | 'fix' | 'template'>> = {},
): Finding {
  return {
    check,
    result: 'fail',
    result_reason: null,
    severity: 'minor',
    template: null,
    fix: 'pull_request',
    ...more,
    what,
    evidence: {
      address: at.address,
      passage: quoted(at.block ?? null, at.passage ?? ''),
      screenshot_file_id: null,
    },
  };
}

/** A check that leaves nothing to do. An audit counts it too, and it closes the finding that an earlier one opened. */
const settled = (
  check: string,
  what: string,
  at: { address: string },
  result: 'pass' | 'not_applicable' | 'could_not_check' = 'pass',
  template: string | null = null,
): Finding =>
  finding(
    check,
    what,
    { address: at.address },
    {
      result,
      result_reason: result === 'pass' ? null : what,
      severity: 'note',
      fix: null,
      template,
    },
  );

/** What was found, and after it a pass for each check that found nothing. */
const withPasses = (
  found: readonly Finding[],
  at: { address: string },
  holds: Readonly<Record<string, string>>,
): Finding[] => [
  ...found,
  ...Object.entries(holds)
    .filter(([check]) => !found.some((one) => one.check === check))
    .map(([check, what]) => settled(check, what, at)),
];

const attribute = (tag: string, name: string): string =>
  new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i')
    .exec(tag)
    ?.slice(1)
    .find((value) => value !== undefined) ?? '';
const tagsOf = (html: string, name: string): string[] =>
  html.match(new RegExp(`<${name}\\b[^>]*>`, 'gi')) ?? [];

const supportedRichTypes = new Set([
  'softwareapplication',
  'organization',
  'article',
  'blogposting',
  'newsarticle',
  'techarticle',
  'breadcrumblist',
  'videoobject',
  'website',
  'product',
  'person',
]);
const retiredRichTypes = new Set(['faqpage', 'howto']);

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

/** Top-level schema types (plus `@graph` entries) for rich-result eligibility checks. */
function collectJsonLdTypes(node: unknown, out: Set<string>): void {
  if (Array.isArray(node)) {
    for (const item of node) collectJsonLdTypes(item, out);
    return;
  }
  if (typeof node !== 'object' || node === null) return;
  const record = node as Record<string, unknown>;
  for (const type of jsonLdTypesOf(record)) out.add(type.toLowerCase());
  if ('@graph' in record) collectJsonLdTypes(record['@graph'], out);
}

const jsonLdTypesOf = (item: Record<string, unknown>): string[] =>
  [item['@type']]
    .flat()
    .filter((type): type is string => typeof type === 'string')
    .map((type) => type.replace(/^.*[/:]/, ''));

const styleColour = (style: string, name: string): string | undefined =>
  new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;!]+)`, 'i').exec(style)?.[1]?.trim().toLowerCase();

function isHiddenStyle(style: string): boolean {
  if (/display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\.0+)?\s*(?:;|!|$)/i.test(style))
    return true;
  if (/font-size\s*:\s*0(?:\.0+)?(?:px|em|rem|%|pt)?\s*(?:;|!|$)/i.test(style)) return true;
  if (/(?:text-indent|left|top|margin-left)\s*:\s*-\d{3,}/i.test(style)) return true;
  const ink = styleColour(style, 'color');
  const paper = styleColour(style, 'background-color') ?? styleColour(style, 'background');
  return ink !== undefined && ink === paper;
}

/** Visible HTML prose excluding hidden containers, mirroring guardrails ratingMarkup checks. */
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

function checkRatingHonesty(
  html: string,
  scripts: readonly string[],
): {
  readonly claimed: boolean;
  readonly reason: string | null;
  readonly passage: string;
} {
  const nodes: Record<string, unknown>[] = [];
  let unreadableRating = false;
  let unreadablePassage = '';
  for (const script of scripts) {
    const body = script.replace(/^<[^>]*>/, '').replace(/<\/script>$/i, '');
    try {
      collectJsonLdNodes(JSON.parse(body), nodes);
    } catch {
      if (ratingNamePattern.test(body)) {
        unreadableRating = true;
        unreadablePassage = body.trim();
      }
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
    return { claimed: false, reason: null, passage: '' };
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
      passage: JSON.stringify(reviews.find((item) => item.publisher != null) ?? {}),
    };
  }
  if (!shown || !every || unreadableRating) {
    return {
      claimed: true,
      reason: 'The markup states a rating with no visible reviews from users on the page.',
      passage: unreadablePassage || JSON.stringify(ratings[0] ?? reviews[0] ?? {}),
    };
  }
  return { claimed: true, reason: null, passage: '' };
}

/** Extracts visible prose from plain HTML or a serialized accessibility-tree snapshot. */
export function extractVisibleText(input: string): string {
  const withoutBlocks = input
    .replace(/<(script|style|noscript|svg|template)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ');
  // Strip serialized accessibility-tree scaffolding (roles, refs, URLs) so only human-readable text is measured.
  const withoutA11y = withoutBlocks
    .replace(/\[(?:ref|url|level|cursor)=[^\]]*\]/gi, ' ')
    .replace(
      /^\s*-\s*(?:generic|document|region|navigation|banner|main|contentinfo|list|listitem|group|link|button|heading|text|paragraph|img|image|statictext|none|presentation)(?:\s+"([^"]*)")?.*$/gim,
      (_m, label: string | undefined) => label ?? ' ',
    )
    .replace(/https?:\/\/\S+/gi, ' ');
  return withoutA11y.replace(/\s+/g, ' ').trim();
}

export interface HtmlSeoSignals {
  readonly title: string | null;
  readonly canonical: string | null;
  readonly jsonLdCount: number;
  readonly visibleText: string;
  readonly htmlLang: string | null;
  readonly hreflangs: readonly HreflangLink[];
}

export function extractHtmlSeoSignals(html: string, baseUrl?: string): HtmlSeoSignals {
  const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title =
    titleMatch?.[1]
      ?.replace(/<[^>]*>/g, '')
      .replace(/\s+/g, ' ')
      .trim() || null;
  const canonicalTag = tagsOf(html, 'link').find(
    (tag) => attribute(tag, 'rel').toLowerCase() === 'canonical',
  );
  const rawCanonical = canonicalTag === undefined ? '' : attribute(canonicalTag, 'href').trim();
  const canonical =
    rawCanonical === ''
      ? null
      : baseUrl !== undefined && URL.canParse(rawCanonical, baseUrl)
        ? new URL(rawCanonical, baseUrl).href
        : rawCanonical;
  const scripts = html.match(/<script\b[^>]*application\/ld\+json[^>]*>[\s\S]*?<\/script>/gi) ?? [];
  let jsonLdCount = 0;
  for (const script of scripts) {
    const body = script.replace(/^<[^>]*>/, '').replace(/<\/script>$/i, '');
    try {
      JSON.parse(body);
      jsonLdCount += 1;
    } catch {
      // Malformed JSON-LD is reported by markup_valid.
    }
  }
  const htmlTag = /<html\b[^>]*>/i.exec(html)?.[0] ?? '';
  const htmlLang = attribute(htmlTag, 'lang').trim().toLowerCase() || null;
  const hreflangs: HreflangLink[] = [];
  for (const tag of tagsOf(html, 'link')) {
    if (attribute(tag, 'rel').toLowerCase() !== 'alternate') continue;
    const lang = attribute(tag, 'hreflang').trim().toLowerCase();
    const href = attribute(tag, 'href').trim();
    if (lang === '' || href === '') continue;
    const resolved =
      baseUrl !== undefined && URL.canParse(href, baseUrl) ? new URL(href, baseUrl).href : href;
    hreflangs.push({ lang, url: resolved });
  }
  return { title, canonical, jsonLdCount, visibleText: extractVisibleText(html), htmlLang, hreflangs };
}

/** The first HTML of a page, before any script ran. */
export function pageFindings({ url, status, block, bytes, redirects }: Fetched): Finding[] {
  const at = { address: url, block };
  if (status !== 200) {
    const why = `The page answers ${status}.`;
    const skipped = [
      'canonical',
      'titles',
      'markup_valid',
      'rating_honest',
      'size',
      ...(redirects === undefined ? [] : ['redirects']),
    ];
    // Nothing else can be said of it, and what failed here before is not put right by that.
    return [
      finding('indexable', why, at, { severity: 'serious' }),
      ...skipped.map((check) => settled(check, why, at, 'could_not_check')),
    ];
  }
  const html = block?.text ?? '';
  const found: Finding[] = [];
  const htmlBytes = bytes ?? encoder.encode(html).byteLength;
  if (htmlBytes > maxHtmlBytes) {
    found.push(
      finding('size', `The HTML is ${htmlBytes} bytes, over the 2 MB limit.`, at, { severity: 'minor' }),
    );
  }
  if (redirects !== undefined && redirects > 1) {
    found.push(
      finding('redirects', `The page took ${redirects} redirects; keep chains to one hop or fewer.`, at, {
        severity: 'minor',
      }),
    );
  }
  const noindex = tagsOf(html, 'meta').find(
    (tag) => /robots|googlebot/i.test(attribute(tag, 'name')) && /noindex/i.test(attribute(tag, 'content')),
  );
  if (noindex !== undefined) {
    found.push(
      finding(
        'indexable',
        'The page asks not to be indexed.',
        { ...at, passage: noindex },
        { severity: 'serious' },
      ),
    );
  }
  const canonicals = tagsOf(html, 'link').filter(
    (tag) => attribute(tag, 'rel').toLowerCase() === 'canonical',
  );
  const [canonical] = canonicals;
  if (canonical === undefined) found.push(finding('canonical', 'The page names no canonical address.', at));
  else if (canonicals.length > 1) {
    found.push(
      finding('canonical', 'The page names more than one canonical address.', {
        ...at,
        passage: canonicals.join(' '),
      }),
    );
  } else if (!URL.canParse(attribute(canonical, 'href'))) {
    found.push(finding('canonical', 'The canonical address is not absolute.', { ...at, passage: canonical }));
  }
  const titles = html.match(/<title\b[^>]*>[\s\S]*?<\/title>/gi) ?? [];
  if (titles.length !== 1 || titles[0]?.replace(/<[^>]*>/g, '').trim() === '') {
    found.push(
      finding('titles', 'The page does not have exactly one title.', { ...at, passage: titles.join(' ') }),
    );
  }
  if (tagsOf(html, 'h1').length !== 1) {
    found.push(
      finding('titles', 'The page does not have exactly one main heading.', {
        ...at,
        passage: tagsOf(html, 'h1').join(' '),
      }),
    );
  }
  const scripts = html.match(/<script\b[^>]*application\/ld\+json[^>]*>[\s\S]*?<\/script>/gi) ?? [];
  const retiredFound = new Set<string>();
  const unsupportedFound = new Set<string>();
  for (const script of scripts) {
    const body = script.replace(/^<[^>]*>/, '').replace(/<\/script>$/i, '');
    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch {
      found.push(
        finding('markup_valid', 'The structured data does not parse.', { ...at, passage: body.trim() }),
      );
      continue;
    }
    const types = new Set<string>();
    collectJsonLdTypes(parsed, types);
    for (const type of types) {
      if (retiredRichTypes.has(type)) retiredFound.add(type);
      else if (!supportedRichTypes.has(type)) unsupportedFound.add(type);
    }
  }
  const ratingCheck = checkRatingHonesty(html, scripts);
  if (ratingCheck.reason !== null) {
    found.push(
      finding(
        'rating_honest',
        ratingCheck.reason,
        { ...at, passage: ratingCheck.passage },
        { severity: 'serious' },
      ),
    );
  }
  // FAQ and HowTo markup are reported as a note, never as a failure (09 §5.1).
  if (retiredFound.size > 0 && !found.some((one) => one.check === 'markup_valid')) {
    found.push(
      settled(
        'markup_valid',
        `Structured data parses. Note: ${[...retiredFound].join(', ')} no longer gives a rich result.`,
        at,
        'pass',
      ),
    );
  } else if (unsupportedFound.size > 0 && !found.some((one) => one.check === 'markup_valid')) {
    found.push(
      finding(
        'markup_valid',
        `Structured data uses non-rich-result type(s): ${[...unsupportedFound].join(', ')}.`,
        at,
        { result: 'warn', severity: 'note', fix: 'pull_request' },
      ),
    );
  }
  const holds: Record<string, string> = {
    indexable: 'The page answers 200 and may be indexed.',
    canonical: 'The page names one canonical address.',
    titles: 'The page has one title and one main heading.',
    size: 'The HTML is under 2 MB.',
    ...(redirects === undefined ? {} : { redirects: 'The page takes at most one redirect.' }),
  };
  if (scripts.length > 0 || ratingCheck.claimed) {
    return withPasses(found, at, {
      ...holds,
      ...(scripts.length > 0 ? { markup_valid: 'The structured data parses.' } : {}),
      rating_honest: 'The markup states no rating without visible reviews on the page.',
    });
  }
  const none = 'The page has no structured data.';
  return [
    ...withPasses(found, at, holds),
    settled('markup_valid', none, at, 'not_applicable'),
    settled('rating_honest', none, at, 'not_applicable'),
  ];
}

const classicSearchCrawlers = ['googlebot', 'bingbot'] as const;
const answerCrawlerEntries: readonly {
  readonly agent: string;
  readonly label: string;
  readonly training: boolean;
  readonly note?: string;
}[] = [
  { agent: 'googlebot', label: 'Googlebot', training: false },
  { agent: 'bingbot', label: 'Bingbot', training: false },
  { agent: 'oai-searchbot', label: 'OAI-SearchBot', training: false },
  { agent: 'perplexitybot', label: 'PerplexityBot', training: false },
  { agent: 'claude-searchbot', label: 'Claude-SearchBot', training: false },
  { agent: 'chatgpt-user', label: 'ChatGPT-User', training: false },
  { agent: 'gptbot', label: 'GPTBot', training: true },
  { agent: 'claudebot', label: 'ClaudeBot', training: true },
  {
    agent: 'google-extended',
    label: 'Google-Extended',
    training: true,
    note: 'Disallowing Google-Extended also ends grounding in the Gemini app.',
  },
];

/** Whether a Search Console coverageState or normalized index state counts as indexed. */
export const isIndexedState = (state: string): boolean =>
  /^(?:submitted and )?indexed\b|^pass$|^submitted_and_indexed$/i.test(state.trim());

/**
 * Canonical page-address key shared across crawl checks, auditor deduplication, and finding persistence:
 * strips scheme, leading `www.`, query string, fragment, `/index.{htm,html,php}`, and trailing slashes,
 * keeping lowercased host and path.
 */
export function normalizePageKey(url: string): string {
  const trimmed = url.trim();
  if (!URL.canParse(trimmed)) return trimmed;
  const parsed = new URL(trimmed);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return trimmed;
  const host = parsed.host.toLowerCase().replace(/^www\./, '');
  const path = parsed.pathname
    .replace(/\/+$/, '')
    .replace(/\/index\.(?:html?|php)$/i, '')
    .replace(/\/+$/, '');
  return `${host}${path}`;
}

const isBareAnchor = (text: string): boolean =>
  bareAnchors.has(
    text
      .trim()
      .toLowerCase()
      .replace(/[.!?:]+$/, ''),
  );

const lastmodChanged = (before: string, after: string): boolean => {
  const [beforeMs, afterMs] = [Date.parse(before), Date.parse(after)];
  return Number.isFinite(beforeMs) && Number.isFinite(afterMs) ? beforeMs !== afterMs : before !== after;
};

/** Deterministic page and crawl-graph checks from chapter 09 section 5.1. */
export function crawlFindings(pages: readonly CrawlPageInput[]): Finding[] {
  const findings: Finding[] = [];
  const hasGraph = pages.some((page) => page.links !== undefined);
  const incoming = new Map<string, CrawledLink[]>();
  if (hasGraph) {
    for (const page of pages) {
      const from = normalizePageKey(page.url);
      for (const link of page.links ?? []) {
        const to = normalizePageKey(link.url);
        if (to === from) continue;
        const list = incoming.get(to) ?? [];
        list.push(link);
        incoming.set(to, list);
      }
    }
  }
  for (const page of pages) {
    const at = { address: page.url };
    if (page.bytes !== undefined) {
      findings.push(
        page.bytes > maxHtmlBytes
          ? finding('size', `The HTML is ${page.bytes} bytes, over the 2 MB limit.`, at, {
              severity: 'minor',
            })
          : settled('size', 'The HTML is under 2 MB.', at),
      );
    }
    if (page.redirects !== undefined) {
      findings.push(
        page.redirects > 1
          ? finding(
              'redirects',
              `The page took ${page.redirects} redirects; keep chains to one hop or fewer.`,
              at,
              { severity: 'minor' },
            )
          : settled('redirects', 'The page takes at most one redirect.', at),
      );
    }
    const rawTextLen =
      page.raw_visible_text != null ? extractVisibleText(page.raw_visible_text).length : page.raw_text_length;
    const renderedTextLen =
      page.rendered_visible_text != null
        ? extractVisibleText(page.rendered_visible_text).length
        : page.rendered_text_length;
    const hasSignalDiff =
      (page.raw_title !== undefined && page.rendered_title !== undefined) ||
      (page.raw_canonical !== undefined && page.rendered_canonical !== undefined) ||
      (page.raw_json_ld_count !== undefined && page.rendered_json_ld_count !== undefined);
    if ((rawTextLen !== undefined && renderedTextLen != null) || hasSignalDiff) {
      const missing: string[] = [];
      if (
        rawTextLen !== undefined &&
        renderedTextLen != null &&
        renderedTextLen >= 200 &&
        (rawTextLen < 200 || rawTextLen * 2 < renderedTextLen)
      ) {
        missing.push('main visible text');
      }
      if (
        page.rendered_title != null &&
        page.rendered_title.trim() !== '' &&
        (page.raw_title ?? '').trim() === ''
      ) {
        missing.push('title');
      }
      if (
        page.rendered_canonical != null &&
        page.rendered_canonical.trim() !== '' &&
        (page.raw_canonical ?? '').trim() === ''
      ) {
        missing.push('canonical');
      }
      if (
        page.rendered_json_ld_count != null &&
        page.rendered_json_ld_count > 0 &&
        (page.raw_json_ld_count ?? 0) === 0
      ) {
        missing.push('structured data');
      }
      findings.push(
        missing.length > 0
          ? finding(
              'server_rendered',
              `The rendered page carries ${missing.join(', ')} missing from the first HTML.`,
              at,
              { severity: 'serious' },
            )
          : settled(
              'server_rendered',
              'The title, main content, canonical and structured data are present in the first HTML.',
              at,
            ),
      );
    }
    if (page.google_canonical_url != null && page.canonical_url != null) {
      const matches = normalizePageKey(page.google_canonical_url) === normalizePageKey(page.canonical_url);
      findings.push(
        matches
          ? settled('canonical', 'The declared canonical matches the one Google chose.', at)
          : finding(
              'canonical',
              `Google chose ${page.google_canonical_url} instead of declared canonical ${page.canonical_url}.`,
              at,
              { severity: 'minor' },
            ),
      );
    }
    if (page.index_state != null) {
      const indexed = isIndexedState(page.index_state);
      findings.push(
        indexed
          ? settled('index_state', 'Google has the page indexed.', at)
          : finding('index_state', `Google has not indexed the page: ${page.index_state}.`, at, {
              severity: 'serious',
              fix: 'person',
            }),
      );
    }
    if (page.bing_indexed != null) {
      findings.push(
        page.bing_indexed
          ? settled('bing_index', 'Bing has the page indexed.', at)
          : finding('bing_index', 'Bing does not have the page indexed.', at, {
              result: 'warn',
              severity: 'minor',
              fix: 'person',
            }),
      );
    }
    if (page.self_ranked === true) {
      findings.push(
        finding('self_ranked', 'The page ranks the maker product first in a list.', at, {
          severity: 'serious',
          fix: 'pull_request',
        }),
      );
    }
    if (page.is_tool === true || page.tool_result != null) {
      if (page.tool_result === 'pass') {
        findings.push(settled('tool_works', 'The tool worked on a sample input.', at));
      } else if (page.tool_result === 'fail' || page.tool_result === 'warn') {
        findings.push(
          finding('tool_works', 'The tool failed its browser sample-input check.', at, {
            result: page.tool_result,
            severity: 'serious',
            fix: 'pull_request',
          }),
        );
      } else {
        findings.push(
          settled(
            'tool_works',
            'The tool has not been exercised with a sample input yet.',
            at,
            'could_not_check',
          ),
        );
      }
    }
    if (
      page.previous_lastmod_declared != null &&
      page.lastmod_declared != null &&
      page.previous_content_hash != null &&
      page.content_hash != null
    ) {
      const dishonest =
        lastmodChanged(page.previous_lastmod_declared, page.lastmod_declared) &&
        page.content_hash === page.previous_content_hash;
      findings.push(
        dishonest
          ? finding(
              'dates_honest',
              'The declared lastmod date moved without a change in the page content hash.',
              at,
              { severity: 'minor' },
            )
          : settled('dates_honest', 'The declared lastmod date matches changes to the content hash.', at),
      );
    }
    if (
      hasGraph &&
      !page.is_home &&
      (page.status === undefined || page.status === null || page.status === 200)
    ) {
      const links = incoming.get(normalizePageKey(page.url)) ?? [];
      if (links.length === 0) {
        findings.push(
          finding('internal_links', 'No other page links to this page.', at, { severity: 'minor' }),
        );
      } else if (links.every(({ text }) => isBareAnchor(text))) {
        findings.push(
          finding('internal_links', 'Only bare or generic anchor text links to this page.', at, {
            severity: 'minor',
          }),
        );
      } else {
        findings.push(settled('internal_links', 'The page has descriptive internal links.', at));
      }
    }
  }
  // Site-wide duplicate title check (09 §5.1 hygiene).
  const byTitle = new Map<string, string[]>();
  for (const page of pages) {
    const title = page.title?.trim().toLowerCase();
    if (!title) continue;
    byTitle.set(title, [...(byTitle.get(title) ?? []), page.url]);
  }
  for (const urls of byTitle.values()) {
    if (urls.length < 2) continue;
    for (const url of urls) {
      findings.push(
        finding('titles', `The title is shared with ${urls.length - 1} other page(s) on the site.`, {
          address: url,
        }),
      );
    }
  }
  // Reciprocal and self-referencing hreflang check (09 §5.1 languages).
  const crawledKeys = new Set(pages.map((page) => normalizePageKey(page.url)));
  const hreflangByKey = new Map<string, readonly HreflangLink[]>();
  for (const page of pages) {
    if (page.hreflangs && page.hreflangs.length > 0) {
      hreflangByKey.set(normalizePageKey(page.url), page.hreflangs);
    }
  }
  for (const [key, links] of hreflangByKey) {
    const pageUrl = pages.find((page) => normalizePageKey(page.url) === key)?.url ?? key;
    const namesSelf = links.some(({ url }) => normalizePageKey(url) === key);
    const missingReturn: HreflangLink[] = [];
    const uncheckedTargets: HreflangLink[] = [];
    for (const entry of links) {
      const targetKey = normalizePageKey(entry.url);
      if (targetKey === key) continue;
      if (!crawledKeys.has(targetKey)) {
        uncheckedTargets.push(entry);
        continue;
      }
      const back = hreflangByKey.get(targetKey) ?? [];
      if (!back.some((other) => normalizePageKey(other.url) === key)) {
        missingReturn.push(entry);
      }
    }
    if (!namesSelf || missingReturn.length > 0) {
      const why = !namesSelf
        ? 'The hreflang cluster does not name this page itself.'
        : `Missing return hreflang link(s) from ${missingReturn.map(({ url }) => url).join(', ')}.`;
      findings.push(finding('hreflang', why, { address: pageUrl }, { severity: 'minor' }));
    } else if (uncheckedTargets.length > 0) {
      findings.push(
        settled(
          'hreflang',
          `Could not verify return hreflang link(s) on uncrawled target(s): ${uncheckedTargets.map(({ url }) => url).join(', ')}.`,
          { address: pageUrl },
          'could_not_check',
        ),
      );
    } else {
      findings.push(
        settled('hreflang', 'All hreflang alternates reference themselves and return symmetrically.', {
          address: pageUrl,
        }),
      );
    }
  }
  // Near-identical variant pages check (09 §5.1 hygiene).
  const textPages = pages.filter((page) => (page.content_text ?? '').trim().length >= 80);
  const wordSets = textPages.map((page) => ({
    url: page.url,
    words: new Set((page.content_text ?? '').toLowerCase().match(/[a-z0-9]{3,}/g) ?? []),
  }));
  const flaggedVariant = new Set<string>();
  for (let i = 0; i < wordSets.length; i += 1) {
    const a = wordSets[i];
    if (a === undefined || a.words.size < 10) continue;
    for (let j = i + 1; j < wordSets.length; j += 1) {
      const b = wordSets[j];
      if (b === undefined || b.words.size < 10) continue;
      let shared = 0;
      for (const word of a.words) if (b.words.has(word)) shared += 1;
      const union = a.words.size + b.words.size - shared;
      if (union > 0 && shared / union >= 0.85) {
        flaggedVariant.add(a.url);
        flaggedVariant.add(b.url);
      }
    }
  }
  for (const url of flaggedVariant) {
    findings.push(
      finding('variant_pages', 'The page differs only slightly from another page on the site.', {
        address: url,
      }),
    );
  }
  return findings;
}

interface RobotsGroup {
  readonly agents: string[];
  readonly rules: { allow: boolean; path: string }[];
}

function parseRobotsGroups(text: string): RobotsGroup[] {
  const groups: RobotsGroup[] = [];
  let last: 'agent' | 'rule' = 'rule';
  for (const line of text.split(/\r?\n/)) {
    const [, field = '', value = ''] = /^\s*([a-z-]+)\s*:\s*([^#]*)/i.exec(line) ?? [];
    const name = field.toLowerCase();
    if (name === 'user-agent') {
      if (last === 'rule') groups.push({ agents: [], rules: [] });
      groups.at(-1)?.agents.push(value.trim().toLowerCase());
      last = 'agent';
    } else if (name === 'allow' || name === 'disallow') {
      groups.at(-1)?.rules.push({ allow: name === 'allow', path: value.trim() });
      last = 'rule';
    }
  }
  return groups;
}

function isCrawlerBlocked(groups: readonly RobotsGroup[], crawler: string): boolean {
  // A crawler reads the groups that name it, and only without one those for everybody.
  const own = groups.filter(({ agents }) => agents.includes(crawler));
  const rules = (own.length > 0 ? own : groups.filter(({ agents }) => agents.includes('*'))).flatMap(
    (group) => group.rules,
  );
  return (
    rules.some(({ allow, path }) => !allow && (path === '/' || path === '/*')) &&
    !rules.some(({ allow, path }) => allow && path === '/')
  );
}

/** The groups of a robots.txt that close the whole site to classic search crawlers (Googlebot, Bingbot). */
export function robotsFindings(robots: Fetched | null, origin: string): Finding[] {
  const address = `${origin}/robots.txt`;
  if (robots === null || robots.status !== 200) {
    return [finding('robots', 'There is no robots.txt that can be read.', { address }, { result: 'warn' })];
  }
  const text = robots.block?.text ?? '';
  const groups = parseRobotsGroups(text);
  const blocked = classicSearchCrawlers.filter((crawler) => isCrawlerBlocked(groups, crawler));
  const at = { address, block: robots.block };
  const found = [
    ...(blocked.length === 0
      ? []
      : [
          finding(
            'robots',
            `It closes the site to ${blocked.join(' and ')}.`,
            { ...at, passage: text.trim() },
            { severity: 'serious' },
          ),
        ]),
    ...(/^\s*sitemap\s*:/im.test(text)
      ? []
      : [finding('robots', 'It does not name the sitemap.', at, { result: 'warn' })]),
  ];
  return withPasses(found, at, { robots: 'It lets the search engines in and names the sitemap.' });
}

/**
 * Per-crawler robots.txt checks for `engine = 'answers'` (10 §5.5). Search crawlers and user-triggered
 * fetchers fail when blocked; training crawlers are informational notes representing owner choice.
 */
export function answerRobotsFindings(robots: Fetched | null, origin: string): Finding[] {
  const address = `${origin}/robots.txt`;
  if (robots === null || robots.status !== 200) {
    return [finding('robots', 'There is no robots.txt that can be read.', { address }, { result: 'warn' })];
  }
  const text = robots.block?.text ?? '';
  const groups = parseRobotsGroups(text);
  const at = { address, block: robots.block };
  return answerCrawlerEntries.map(({ agent, label, training, note }) => {
    const blocked = isCrawlerBlocked(groups, agent);
    const template = `robots:${agent}`;
    if (!blocked) {
      return settled('robots', `${label} is allowed in robots.txt.`, at, 'pass', template);
    }
    if (training) {
      const what = `${label} is blocked in robots.txt (training crawler; owner choice).${note === undefined ? '' : ` ${note}`}`;
      return settled('robots', what, at, 'not_applicable', template);
    }
    return finding(
      'robots',
      `${label} is blocked in robots.txt.`,
      { ...at, passage: text.trim() },
      { severity: 'serious', template },
    );
  });
}

export function sitemapFindings(sitemap: Fetched | null, origin: string): Finding[] {
  const address = `${origin}/sitemap.xml`;
  if (sitemap === null || sitemap.status !== 200) {
    return [finding('sitemap', 'There is no sitemap at its usual address.', { address }, { result: 'warn' })];
  }
  const text = sitemap.block?.text ?? '';
  const at = { address, block: sitemap.block };
  if (!/<(?:urlset|sitemapindex)\b/i.test(text))
    return [finding('sitemap', 'The sitemap is not valid.', { ...at, passage: text.trim() })];
  const listed = text.match(/<loc>/gi)?.length ?? 0;
  return listed <= 50_000
    ? [settled('sitemap', 'The sitemap is valid and not too long.', at)]
    : [finding('sitemap', `It lists ${listed} addresses, and 50,000 is the most.`, at)];
}

/** Deterministic checks for IndexNow key presence, Core Web Vitals, manual actions, and site identity (09 §5.1). */
export function indexNowFindings(
  fetched: Fetched | null,
  origin: string,
  keyValue?: string | null,
): Finding[] {
  const address = keyValue ? `${origin}/${keyValue}.txt` : `${origin}/indexnow-key.txt`;
  if (!keyValue) {
    return [
      settled('indexnow_key', 'No IndexNow key is configured for this site.', { address }, 'could_not_check'),
    ];
  }
  if (fetched === null || fetched.status !== 200 || (fetched.block?.text ?? '').trim() !== keyValue.trim()) {
    return [
      finding(
        'indexnow_key',
        'The IndexNow key file is missing or does not match the configured key.',
        { address },
        { result: 'warn', fix: 'pull_request' },
      ),
    ];
  }
  return [settled('indexnow_key', 'The IndexNow key file is reachable and matches.', { address })];
}

export interface ManualActionsInput {
  readonly manual_actions?: readonly string[];
  readonly security_issues?: readonly string[];
}

const numericValueOf = (raw: unknown): number | null => {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

export function vitalsFindings(signals: readonly Row[], origin: string): Finding[] {
  const limitsByKind: Readonly<Record<'field' | 'lab', Readonly<Record<string, number>>>> = {
    field: {
      lcp: 2500,
      largest_paint: 2500,
      inp: 200,
      interaction: 200,
      cls: 0.1,
      layout_shift: 0.1,
    },
    lab: {
      lcp: 2500,
      largest_paint: 2500,
      tbt: 200,
      total_blocking_time: 200,
      inp: 200,
      cls: 0.1,
      layout_shift: 0.1,
    },
  };
  const readKind = (kind: 'field' | 'lab', check: 'vitals_field' | 'vitals_lab'): Finding => {
    const expectedMetric = kind === 'field' ? 'site.speed_field' : 'site.speed_lab';
    const limits = limitsByKind[kind];
    const rows = signals.filter((row) => {
      const metric = String(row.metric ?? '').toLowerCase();
      return metric === expectedMetric || metric.includes(kind);
    });
    if (rows.length === 0) {
      return settled(
        check,
        kind === 'field'
          ? 'No Chrome UX Report record exists yet.'
          : 'No PageSpeed Insights lab run exists yet.',
        { address: origin },
        kind === 'field' ? 'not_applicable' : 'could_not_check',
      );
    }
    let checked = 0;
    const over = rows.filter((row) => {
      const value = numericValueOf(row.value);
      if (value === null) return false;
      const dims =
        typeof row.dimensions === 'object' && row.dimensions !== null && !Array.isArray(row.dimensions)
          ? (row.dimensions as Row)
          : null;
      const measure = typeof dims?.measure === 'string' ? dims.measure.toLowerCase().trim() : '';
      const metric = String(row.metric ?? '').toLowerCase();
      const limit =
        measure !== ''
          ? (limits[measure] ?? Object.entries(limits).find(([key]) => measure.includes(key))?.[1])
          : Object.entries(limits).find(([key]) => metric.includes(key))?.[1];
      if (limit === undefined) return false;
      checked += 1;
      return value > limit;
    });
    if (checked === 0) {
      return settled(
        check,
        `No recognized ${kind} Core Web Vital measure was found in the recorded metrics.`,
        { address: origin },
        'could_not_check',
      );
    }
    return over.length > 0
      ? finding(
          check,
          `${over.length} ${kind} Core Web Vital metric(s) exceed threshold.`,
          { address: origin },
          { severity: 'minor' },
        )
      : settled(check, `All ${kind} Core Web Vitals are within limits.`, { address: origin });
  };
  return [readKind('field', 'vitals_field'), readKind('lab', 'vitals_lab')];
}

export function manualActionFindings(
  signals: readonly Row[],
  origin: string,
  manualActions?: ManualActionsInput | null,
): Finding[] {
  if (manualActions != null) {
    const issues = [
      ...(Array.isArray(manualActions.manual_actions)
        ? manualActions.manual_actions.filter(
            (value): value is string => typeof value === 'string' && value.trim() !== '',
          )
        : []),
      ...(Array.isArray(manualActions.security_issues)
        ? manualActions.security_issues.filter(
            (value): value is string => typeof value === 'string' && value.trim() !== '',
          )
        : []),
    ];
    return issues.length > 0
      ? [
          finding(
            'manual_action',
            `Search Console reports active issue(s): ${issues.join(', ')}.`,
            { address: origin },
            { severity: 'serious', fix: 'person' },
          ),
        ]
      : [settled('manual_action', 'No manual action or security issue is shown.', { address: origin })];
  }
  const rows = signals.filter((row) => /manual_action|security_issue/i.test(String(row.metric ?? '')));
  if (rows.length === 0) return [];
  const active = rows.filter((row) => (numericValueOf(row.value) ?? 0) > 0);
  return active.length > 0
    ? [
        finding(
          'manual_action',
          'Search Console reports an active manual action or security issue.',
          { address: origin },
          { severity: 'serious', fix: 'person' },
        ),
      ]
    : [settled('manual_action', 'No manual action or security issue is shown.', { address: origin })];
}

export function siteIdentityFindings(homeHtml: string, aboutHtml: string | null, origin: string): Finding[] {
  const hasOrg = /"@type"\s*:\s*"(?:Organization|WebSite)"/i.test(homeHtml);
  const aboutHasPeople =
    aboutHtml !== null && /(?:author|founder|team|ceo|cto|people|@type"\s*:\s*"Person)/i.test(aboutHtml);
  if (hasOrg && (aboutHtml === null || aboutHasPeople)) {
    return [
      settled('site_identity', 'The site declares its organization and identity.', { address: origin }),
    ];
  }
  if (aboutHtml !== null && !aboutHasPeople) {
    return [
      finding(
        'site_identity',
        'The about page does not name real people behind the site.',
        { address: `${origin}/about` },
        { result: 'warn', fix: 'pull_request' },
      ),
    ];
  }
  return [];
}

const installLine =
  /(?:^|\n|`)\s*(?:\$\s*)?(?:npm (?:i|install|create)|npx|pnpm (?:add|dlx)|yarn add|pip3? install|pipx|uvx?|brew install|cargo install|go install|gem install|composer require|docker (?:run|pull|compose)|apt(?:-get)? install|curl [^\n]*\|\s*(?:sh|bash)|helm install|nix )/i;
const runLine =
  /(?:^|\n|`)\s*(?:\$\s*)?(?:npx\s+|uvx\s+|docker\s+run|python3?\s+-m|node\s+|cargo\s+run|go\s+run|[\w-]+(?:\s+--?(?:help|version)|\s+\w+))/i;
const demoMedia = /!\[[^\]]*\]\([^)]+\.(?:gif|png|jpe?g|webp|mp4|webm)\)|<video\b|<img\b/i;

export function readmeFindings(block: OutsideBlock): Finding[] {
  const first40 = block.text.split('\n').slice(0, 40).join('\n');
  const hasInstall = installLine.test(first40);
  const hasRun = runLine.test(first40);
  const hasPurpose = first40.trim().split(/\s+/).length >= 8;
  const missing = [
    ...(hasPurpose ? [] : ['what it is']),
    ...(hasInstall ? [] : ['how to install it']),
    ...(hasRun ? [] : ['how to run it']),
  ];
  if (missing.length === 0) {
    return [
      settled(
        'readme_first_screen',
        'The first screen says what it is, how to install it, and how to run it.',
        { address: block.source },
      ),
    ];
  }
  return [
    finding(
      'readme_first_screen',
      `The README first screen is missing: ${missing.join(', ')}.`,
      { address: block.source, block, passage: block.text.trim().split('\n')[0] ?? '' },
      { severity: 'serious' },
    ),
  ];
}

const structuredChangelogEntry =
  /^#{1,3}\s*\[?v?\d+\.\d+(?:\.\d+)?(?:[-+][0-9A-Za-z.-]+)?\]?\s*(?:[-–—:]\s*|\()\d{4}-\d{2}-\d{2}\)?/m;

/** Whether a changelog contains at least one structured versioned entry with an ISO date. */
export const hasStructuredChangelog = (text: string | null | undefined): boolean =>
  typeof text === 'string' && structuredChangelogEntry.test(text);

export interface GoodFirstIssueDetail {
  readonly updated_at?: string | null;
  readonly is_small?: boolean | null;
}

export interface RepositoryAuditInput {
  readonly address: string;
  readonly readme: OutsideBlock | null;
  readonly changelog: string | null;
  readonly licence: string | null;
  readonly manifestText: string | null;
  readonly communityFiles: readonly string[];
  readonly metadata?: {
    readonly description?: string | null;
    readonly homepage?: string | null;
    readonly topics?: readonly string[];
    readonly has_social_preview?: boolean | null;
    readonly social_preview_width?: number | null;
    readonly social_preview_height?: number | null;
    readonly social_preview_bytes?: number | null;
    readonly last_release_tag?: string | null;
    readonly last_release_notes?: string | null;
    readonly release_dates?: readonly string[];
    readonly good_first_issues?: number | null;
    readonly good_first_issue_details?: readonly GoodFirstIssueDetail[];
    readonly install_paths_count?: number | null;
    readonly supported_systems?: readonly string[];
    readonly tested_install_systems?: readonly string[];
    readonly today?: string | null;
  };
}

/** Deterministic open-source repository checks from chapter 12 section 5.1. */
export function repositoryFindings(input: RepositoryAuditInput): Finding[] {
  const at = { address: input.address };
  const found: Finding[] = [];
  if (input.readme !== null) {
    found.push(...readmeFindings(input.readme));
    found.push(
      demoMedia.test(input.readme.text)
        ? settled('readme_demo', 'The README includes a demo image or video.', at)
        : finding('readme_demo', 'The README has no demo image or recording.', at, {
            result: 'warn',
            severity: 'minor',
            fix: 'pull_request',
          }),
    );
  }
  const meta = input.metadata;
  if (meta?.topics !== undefined) {
    const valid = meta.topics.every((topic) => /^[a-z0-9-]{1,50}$/.test(topic));
    found.push(
      meta.topics.length >= 5 && meta.topics.length <= 20 && valid
        ? settled('topics', 'The repository has 5 to 20 valid topics.', at)
        : finding(
            'topics',
            `The repository has ${meta.topics.length} topics (expected 5 to 20 lowercase/hyphenated).`,
            at,
            {
              severity: 'minor',
              fix: 'person',
            },
          ),
    );
  } else {
    found.push(settled('topics', 'Repository topics metadata was not provided.', at, 'could_not_check'));
  }
  if (meta?.description !== undefined || meta?.homepage !== undefined) {
    const okDesc = Boolean(meta?.description?.trim()) && Boolean(meta?.homepage?.trim());
    found.push(
      okDesc
        ? settled('description', 'The repository description and homepage are set.', at)
        : finding('description', 'The repository is missing a description or homepage address.', at, {
            severity: 'minor',
            fix: 'person',
          }),
    );
  } else {
    found.push(
      settled('description', 'Repository description metadata was not provided.', at, 'could_not_check'),
    );
  }
  if (meta?.has_social_preview != null) {
    const previewProblems: string[] = [];
    if (!meta.has_social_preview) {
      previewProblems.push('missing social preview image');
    } else {
      if (
        meta.social_preview_width != null &&
        meta.social_preview_height != null &&
        (meta.social_preview_width !== 1280 || meta.social_preview_height !== 640)
      ) {
        previewProblems.push(
          `dimensions are ${meta.social_preview_width}×${meta.social_preview_height} (expected 1280×640)`,
        );
      }
      if (meta.social_preview_bytes != null && meta.social_preview_bytes >= 1_000_000) {
        previewProblems.push(`file size is ${meta.social_preview_bytes} bytes (must be under 1 MB)`);
      }
    }
    found.push(
      previewProblems.length === 0
        ? settled('social_preview', 'The repository has a social preview image.', at)
        : finding('social_preview', `Social preview image issue: ${previewProblems.join('; ')}.`, at, {
            result: 'warn',
            severity: 'minor',
            fix: 'person',
          }),
    );
  } else {
    found.push(settled('social_preview', 'Social preview metadata was not provided.', at, 'could_not_check'));
  }
  if (meta?.last_release_tag !== undefined) {
    const okRelease = Boolean(meta.last_release_tag?.trim()) && Boolean(meta.last_release_notes?.trim());
    const releaseTimes = (meta.release_dates ?? [])
      .map((date) => Date.parse(date))
      .filter((ms) => Number.isFinite(ms))
      .sort((a, b) => b - a);
    const cadenceNote =
      releaseTimes.length >= 2 && releaseTimes[0] !== undefined && releaseTimes[1] !== undefined
        ? ` (${Math.max(0, Math.round((releaseTimes[0] - releaseTimes[1]) / 86_400_000))} days between the last releases)`
        : '';
    found.push(
      okRelease
        ? settled(
            'release_cadence',
            `The latest stable release has a tag and release notes${cadenceNote}.`,
            at,
          )
        : finding(
            'release_cadence',
            'No stable release with a tag and notes was found. Prepare release notes as a draft release.',
            at,
            {
              result: 'warn',
              severity: 'minor',
              fix: 'person',
            },
          ),
    );
  } else {
    found.push(
      settled('release_cadence', 'Release history metadata was not provided.', at, 'could_not_check'),
    );
  }
  if (
    meta?.supported_systems !== undefined &&
    meta.supported_systems.length > 0 &&
    meta.tested_install_systems !== undefined
  ) {
    const tested = new Set(meta.tested_install_systems.map((system) => system.trim().toLowerCase()));
    const missingSystems = meta.supported_systems.filter(
      (system) => !tested.has(system.trim().toLowerCase()),
    );
    found.push(
      missingSystems.length === 0
        ? settled('install_paths', 'Every supported system has a tested install path.', at)
        : finding('install_paths', `Missing tested install path for: ${missingSystems.join(', ')}.`, at, {
            severity: 'serious',
          }),
    );
  } else if (meta?.install_paths_count != null) {
    found.push(
      meta.install_paths_count > 0
        ? settled('install_paths', 'At least one tested install path is recorded.', at)
        : finding('install_paths', 'No tested install path is recorded.', at, { severity: 'serious' }),
    );
  } else {
    found.push(
      settled('install_paths', 'Tested install path count was not provided.', at, 'could_not_check'),
    );
  }
  found.push(
    input.licence !== null && input.licence.trim() !== ''
      ? settled('licence', 'A licence file is present.', at)
      : finding('licence', 'No licence file was detected.', at, { severity: 'serious' }),
  );
  const expectedFiles = ['CONTRIBUTING.md', 'CODE_OF_CONDUCT.md', 'SECURITY.md'];
  const lowerFiles = new Set(input.communityFiles.map((file) => file.toLowerCase()));
  const hasIssueTemplate = input.communityFiles.some((file) => /issue[_-]?template/i.test(file));
  const missingCommunity = [
    ...expectedFiles.filter((file) => !lowerFiles.has(file.toLowerCase())),
    ...(hasIssueTemplate ? [] : ['issue template']),
  ];
  found.push(
    missingCommunity.length === 0
      ? settled('community_files', 'Community health files are present.', at)
      : finding('community_files', `Missing community file(s): ${missingCommunity.join(', ')}.`, at, {
          result: 'warn',
          severity: 'minor',
        }),
  );
  const hasDatedChangelog = hasStructuredChangelog(input.changelog);
  found.push(
    hasDatedChangelog
      ? settled('changelog', 'A dated changelog by version is present.', at)
      : finding('changelog', 'No structured dated version entries were found in the changelog.', at, {
          result: 'warn',
          severity: 'minor',
        }),
  );
  if (meta?.good_first_issue_details !== undefined) {
    const todayMs =
      typeof meta.today === 'string' && Number.isFinite(Date.parse(meta.today))
        ? Date.parse(`${meta.today.slice(0, 10)}T00:00:00.000Z`)
        : null;
    const qualifying = meta.good_first_issue_details.filter((issue) => {
      if (issue.is_small === false) return false;
      if (todayMs !== null && typeof issue.updated_at === 'string') {
        const updatedMs = Date.parse(issue.updated_at);
        if (Number.isFinite(updatedMs) && todayMs - updatedMs > 90 * 86_400_000) return false;
      }
      return true;
    });
    found.push(
      qualifying.length > 0
        ? settled('first_issues', 'Small, current open newcomer-labelled issues are present.', at)
        : finding('first_issues', 'No small, current open issues are labelled for newcomers.', at, {
            result: 'warn',
            severity: 'note',
            fix: 'person',
          }),
    );
  } else if (meta?.good_first_issues != null) {
    found.push(
      meta.good_first_issues > 0
        ? settled('first_issues', 'Open newcomer-labelled issues are present.', at)
        : finding('first_issues', 'No open issues are labelled for newcomers.', at, {
            result: 'warn',
            severity: 'note',
            fix: 'person',
          }),
    );
  } else {
    found.push(settled('first_issues', 'Open issues metadata was not provided.', at, 'could_not_check'));
  }
  return found;
}

export interface AnswersAuditInput {
  readonly address: string;
  readonly docsNoScriptOk?: boolean | null;
  readonly docsMarkdownOk?: boolean | null;
  readonly llmsTxtText?: string | null;
  readonly readme?: OutsideBlock | null;
  readonly manifestText?: string | null;
  readonly changelog?: string | null;
  readonly publicText?: string | null;
  readonly hasMcpServer?: boolean;
  readonly hasCli?: boolean;
  readonly registriesListed?: boolean | null;
  readonly curatedListed?: boolean | null;
  readonly mcpListed?: boolean | null;
  readonly mcpToolsValid?: { readonly ok: boolean; readonly reason: string } | null;
  readonly trialSignals?: readonly Row[];
}

const trialPassed = (row: Row): boolean => {
  if (typeof row.passed === 'boolean') return row.passed;
  if (row.result === 'pass') return true;
  if (row.result === 'fail' || row.result === 'warn') return false;
  const value = Number(row.value ?? Number.NaN);
  if (!Number.isFinite(value) || value <= 0) return false;
  const failed = Number(row.failed ?? 0);
  if (Number.isFinite(failed) && failed > 0) return false;
  const total = Number(row.total ?? row.denominator ?? Number.NaN);
  return Number.isFinite(total) && total > 0 ? value >= total : true;
};

/** Parses required manifest fields strictly from JSON or TOML key assignments. */
function missingManifestFields(manifestText: string): string[] {
  const required = ['description', 'keywords', 'homepage', 'repository', 'license'];
  try {
    const parsed = JSON.parse(manifestText) as Record<string, unknown>;
    return required.filter((field) => {
      const value = parsed[field];
      return value == null || value === '' || (Array.isArray(value) && value.length === 0);
    });
  } catch {
    const found = new Set<string>();
    let section = '';
    for (const rawLine of manifestText.split(/\r?\n/)) {
      const line = rawLine.replace(/#.*$/, '').trim();
      if (line === '') continue;
      const sectionMatch = /^\[([^\]]+)\]$/.exec(line);
      if (sectionMatch?.[1] !== undefined) {
        section = sectionMatch[1].trim().toLowerCase();
        continue;
      }
      const pair = /^([A-Za-z0-9_-]+)\s*=\s*(.+)$/.exec(line);
      if (pair === null) continue;
      const key = (pair[1] ?? '').toLowerCase();
      const rawValue = (pair[2] ?? '').trim();
      const isEmpty =
        rawValue === '' || rawValue === '""' || rawValue === "''" || rawValue === '[]' || rawValue === '{}';
      if (isEmpty) continue;
      if (required.includes(key) && (section === '' || section === 'package' || section === 'project')) {
        found.add(key);
      } else if (section === 'project.urls' && (key === 'homepage' || key === 'repository')) {
        found.add(key);
      }
    }
    return required.filter((field) => !found.has(field));
  }
}

/** All 13 deterministic agent-readiness checks (`engine = 'answers'`, chapter 10 section 5.6). */
export function answersFindings(input: AnswersAuditInput): Finding[] {
  const at = { address: input.address };
  const found: Finding[] = [];
  found.push(
    input.docsNoScriptOk === true
      ? settled('docs_no_script', 'Documentation text is present in the first HTML.', at)
      : input.docsNoScriptOk === false
        ? finding('docs_no_script', 'Documentation main text requires scripts to render.', at, {
            severity: 'serious',
          })
        : settled('docs_no_script', 'Documentation rendering was not compared yet.', at, 'could_not_check'),
  );
  found.push(
    input.docsMarkdownOk === true
      ? settled('docs_markdown', 'A Markdown copy of documentation is served.', at)
      : input.docsMarkdownOk === false
        ? finding('docs_markdown', 'No Markdown copy of documentation was served.', at, {
            result: 'warn',
            severity: 'minor',
          })
        : settled('docs_markdown', 'Markdown negotiation was not checked.', at, 'could_not_check'),
  );
  const hasLlms = input.llmsTxtText != null && input.llmsTxtText.trim() !== '';
  const linkChecks = [
    ...(input.readme != null ? [{ name: 'README', ok: input.readme.text.includes('llms.txt') }] : []),
    ...(input.manifestText != null
      ? [{ name: 'manifest', ok: input.manifestText.includes('llms.txt') }]
      : []),
    ...(input.publicText != null ? [{ name: 'docs', ok: input.publicText.includes('llms.txt') }] : []),
  ];
  const missingLlmsLinks = linkChecks.filter((one) => !one.ok).map((one) => one.name);
  const linkedLlms = hasLlms && linkChecks.length > 0 && missingLlmsLinks.length === 0;
  found.push(
    linkedLlms
      ? settled('llms_txt', 'llms.txt exists and is linked from docs, README and manifest.', at)
      : hasLlms
        ? finding(
            'llms_txt',
            `llms.txt exists but is not linked from: ${missingLlmsLinks.length > 0 ? missingLlmsLinks.join(', ') : 'README, docs or manifest'}.`,
            at,
            { result: 'warn', severity: 'note' },
          )
        : settled(
            'llms_txt',
            'No llms.txt index is present.',
            at,
            input.hasCli || input.hasMcpServer ? 'could_not_check' : 'not_applicable',
          ),
  );
  found.push(
    input.readme != null
      ? (readmeFindings(input.readme)[0] ?? settled('readme_first_screen', 'README checked.', at))
      : settled('readme_first_screen', 'No README was read.', at, 'could_not_check'),
  );
  const trials = input.trialSignals ?? [];
  const installTrial = trials.find((row) =>
    /(?:^|\.)(?:install_no_prompt|install_trial|agents\.completed)$/i.test(String(row.metric ?? '')),
  );
  found.push(
    installTrial === undefined
      ? settled(
          'install_no_prompt',
          'No clean-sandbox install trial result is recorded yet.',
          at,
          'could_not_check',
        )
      : trialPassed(installTrial)
        ? settled('install_no_prompt', 'Install succeeded without prompts in the sandbox trial.', at)
        : finding('install_no_prompt', 'The sandbox install trial did not succeed.', at, {
            severity: 'serious',
          }),
  );
  const cliTrial = trials.find((row) =>
    /(?:^|\.)cli(?:_for_agents|_check|_trial|_help_version)?$/i.test(String(row.metric ?? '')),
  );
  found.push(
    input.hasCli === false
      ? settled('cli_for_agents', 'No CLI is declared for this product.', at, 'not_applicable')
      : cliTrial === undefined
        ? settled(
            'cli_for_agents',
            'No CLI help/version sandbox check is recorded yet.',
            at,
            'could_not_check',
          )
        : trialPassed(cliTrial)
          ? settled('cli_for_agents', 'CLI supports help, version and non-interactive runs.', at)
          : finding('cli_for_agents', 'CLI failed non-interactive or help/version checks.', at, {
              severity: 'minor',
            }),
  );
  if (input.manifestText != null && input.manifestText.trim() !== '') {
    const missingFields = missingManifestFields(input.manifestText);
    found.push(
      missingFields.length === 0
        ? settled(
            'package_metadata',
            'Package manifest contains description, keywords, homepage, repository and licence.',
            at,
          )
        : finding('package_metadata', `Package manifest is missing: ${missingFields.join(', ')}.`, at, {
            severity: 'minor',
          }),
    );
  } else {
    found.push(settled('package_metadata', 'No package manifest was read.', at, 'could_not_check'));
  }
  const hasChangelog = hasStructuredChangelog(input.changelog);
  found.push(
    hasChangelog
      ? settled('changelog', 'A dated changelog by version is present.', at)
      : input.changelog != null
        ? finding('changelog', 'The changelog has no dated version entries.', at, { result: 'warn' })
        : settled('changelog', 'No changelog was read.', at, 'could_not_check'),
  );
  const combinedText = [input.publicText ?? '', input.readme?.text ?? ''].join('\n').toLowerCase();
  if (combinedText.trim() !== '') {
    const missingFacts = [
      ...(/\b(?:free|price|pricing|\$\d+|€\d+|paid|freemium)\b/.test(combinedText) ? [] : ['price/free']),
      ...(/\b(?:mit|apache|bsd|gpl|isc|mpl|licen[cs]e|closed)\b/.test(combinedText) ? [] : ['licence']),
      ...(/\b(?:macos|mac|linux|windows|ios|android|web|browser|node|python|docker)\b/.test(combinedText)
        ? []
        : ['supported systems']),
      ...(/\b(?:limits?|limitations?|does not|doesn't|cannot|can't|not supported|unsupported|only supports|requires?|maximum|max\b|quota|rate limit|up to \d)\b/.test(
        combinedText,
      )
        ? []
        : ['limits']),
    ];
    found.push(
      missingFacts.length === 0
        ? settled('facts_in_text', 'Price, licence, supported systems and limits are stated in text.', at)
        : finding('facts_in_text', `Public text omits: ${missingFacts.join(', ')}.`, at, {
            result: 'warn',
            severity: 'minor',
          }),
    );
  } else {
    found.push(settled('facts_in_text', 'No public text was available to inspect.', at, 'could_not_check'));
  }
  found.push(
    input.registriesListed === true
      ? settled('listed_registries', 'Product is listed in package registries.', at)
      : input.registriesListed === false
        ? finding('listed_registries', 'Product is missing from relevant package registries.', at, {
            result: 'warn',
            fix: 'person',
          })
        : settled('listed_registries', 'Registry listings were not supplied.', at, 'could_not_check'),
  );
  found.push(
    input.curatedListed === true
      ? settled('listed_curated', 'Product is listed in curated lists.', at)
      : input.curatedListed === false
        ? finding('listed_curated', 'Product is missing from relevant curated lists.', at, {
            result: 'warn',
            fix: 'person',
          })
        : settled('listed_curated', 'Curated list status was not supplied.', at, 'could_not_check'),
  );
  if (!input.hasMcpServer) {
    found.push(settled('mcp_listed', 'No MCP server is declared for this product.', at, 'not_applicable'));
    found.push(settled('mcp_tools', 'No MCP server is declared for this product.', at, 'not_applicable'));
  } else {
    found.push(
      input.mcpListed === true
        ? settled('mcp_listed', 'MCP server is listed in the official MCP Registry.', at)
        : input.mcpListed === false
          ? finding('mcp_listed', 'MCP server is not listed in the official MCP Registry.', at, {
              result: 'warn',
              fix: 'person',
            })
          : settled('mcp_listed', 'MCP registry listing status was not supplied.', at, 'could_not_check'),
    );
    found.push(
      input.mcpToolsValid == null
        ? settled('mcp_tools', 'MCP tool definitions were not read.', at, 'could_not_check')
        : input.mcpToolsValid.ok
          ? settled('mcp_tools', 'MCP tool definitions carry truthful titles and safety marks.', at)
          : finding('mcp_tools', input.mcpToolsValid.reason, at, { severity: 'serious' }),
    );
  }
  return found;
}

/** Words that carry no search, so that repeating them is ordinary writing. */
const ordinary = new Set(
  'about after also because been before does from have into more most only other over some than that their them then there these they this through using very what when where which while will with without your'.split(
    ' ',
  ),
);

/** The words of a listing, by its field: each field is a text of its own, whose source ends with its name. */
const fieldOf = ({ source }: OutsideBlock): string | null => /, the field (\S+)$/.exec(source)?.[1] ?? null;

/** `fields` are those without words. Where the listing was read from its page, its text is one block. */
export function listingFindings(fields: Row, address: string, blocks: readonly OutsideBlock[]): Finding[] {
  const edit = { fix: 'listing_edit' } as const;
  const found = Object.entries(fields)
    .filter(([, value]) => typeof value === 'string' && value.trim() === '')
    .map(([name]) => finding('listing_fields', `The field ${name} is empty.`, { address }, edit));
  const fromPage = blocks.find((block) => fieldOf(block) === null) ?? null;
  const description = blocks.find((block) => fieldOf(block) === 'description') ?? fromPage;
  const counts = new Map<string, number>();
  for (const word of description?.text.toLowerCase().match(/\p{L}{4,}/gu) ?? []) {
    if (!ordinary.has(word)) counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  const [word, times] = [...counts].toSorted((a, b) => b[1] - a[1])[0] ?? ['', 0];
  if (times > 5) {
    found.push(
      finding(
        'keyword_repeats',
        `The description says "${word}" ${times} times, and more than 5 reads as stuffing.`,
        { address, block: description, passage: description?.text.trim() ?? '' },
        edit,
      ),
    );
  }
  const passes = withPasses(
    found,
    { address },
    {
      ...(fromPage === null ? { listing_fields: 'No field of the listing is empty.' } : {}),
      ...(description === null ? {} : { keyword_repeats: 'No word is repeated more than 5 times.' }),
    },
  );
  return [
    ...passes,
    ...(fromPage === null
      ? []
      : [
          settled(
            'listing_fields',
            'The fields were not read yet, only the page.',
            { address },
            'could_not_check',
          ),
        ]),
    ...(description === null
      ? [settled('keyword_repeats', 'The listing has no description.', { address }, 'not_applicable')]
      : []),
  ];
}
