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

export interface CrawlPageInput {
  readonly url: string;
  readonly status?: number | null;
  readonly bytes?: number;
  readonly redirects?: number;
  readonly is_home?: boolean;
  readonly links?: readonly CrawledLink[];
  readonly raw_text_length?: number;
  readonly rendered_text_length?: number | null;
  readonly content_hash?: string | null;
  readonly previous_content_hash?: string | null;
  readonly lastmod_declared?: string | null;
  readonly previous_lastmod_declared?: string | null;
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
  more: Partial<Pick<Finding, 'result' | 'result_reason' | 'severity' | 'fix'>> = {},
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
  for (const script of scripts) {
    const body = script.replace(/^<[^>]*>/, '').replace(/<\/script>$/i, '');
    try {
      JSON.parse(body);
    } catch {
      found.push(
        finding('markup_valid', 'The structured data does not parse.', { ...at, passage: body.trim() }),
      );
      continue;
    }
    if (/"(?:aggregateRating|AggregateRating)"/.test(body) && !/"reviews?"\s*:/.test(body)) {
      found.push(
        finding(
          'rating_honest',
          'The markup states a rating with no reviews on the page.',
          { ...at, passage: body.trim() },
          { severity: 'serious' },
        ),
      );
    }
  }
  const holds: Record<string, string> = {
    indexable: 'The page answers 200 and may be indexed.',
    canonical: 'The page names one canonical address.',
    titles: 'The page has one title and one main heading.',
    size: 'The HTML is under 2 MB.',
    ...(redirects === undefined ? {} : { redirects: 'The page takes at most one redirect.' }),
  };
  if (scripts.length > 0) {
    return withPasses(found, at, {
      ...holds,
      markup_valid: 'The structured data parses.',
      rating_honest: 'The markup states no rating without reviews.',
    });
  }
  const none = 'The page has no structured data.';
  return [
    ...withPasses(found, at, holds),
    settled('markup_valid', none, at, 'not_applicable'),
    settled('rating_honest', none, at, 'not_applicable'),
  ];
}

const searchCrawlers = ['googlebot', 'bingbot', 'oai-searchbot', 'perplexitybot', 'claude-searchbot'];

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
    if (
      page.raw_text_length !== undefined &&
      page.rendered_text_length !== undefined &&
      page.rendered_text_length !== null
    ) {
      const lacksMain =
        page.rendered_text_length >= 200 &&
        (page.raw_text_length < 200 || page.raw_text_length * 2 < page.rendered_text_length);
      findings.push(
        lacksMain
          ? finding(
              'server_rendered',
              'The rendered page carries main content that is missing from the first HTML.',
              at,
              { severity: 'serious' },
            )
          : settled('server_rendered', 'The main content is present in the first HTML.', at),
      );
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
  return findings;
}

/** The groups of a robots.txt that close the whole site to a crawler that search needs. */
export function robotsFindings(robots: Fetched | null, origin: string): Finding[] {
  const address = `${origin}/robots.txt`;
  if (robots === null || robots.status !== 200) {
    return [finding('robots', 'There is no robots.txt that can be read.', { address }, { result: 'warn' })];
  }
  const text = robots.block?.text ?? '';
  const groups: { agents: string[]; rules: { allow: boolean; path: string }[] }[] = [];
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
  const blocked = searchCrawlers.filter((crawler) => {
    // A crawler reads the groups that name it, and only without one those for everybody.
    const own = groups.filter(({ agents }) => agents.includes(crawler));
    const rules = (own.length > 0 ? own : groups.filter(({ agents }) => agents.includes('*'))).flatMap(
      (group) => group.rules,
    );
    return (
      rules.some(({ allow, path }) => !allow && (path === '/' || path === '/*')) &&
      !rules.some(({ allow, path }) => allow && path === '/')
    );
  });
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

const installLine =
  /(?:^|\n|`)\s*(?:\$\s*)?(?:npm (?:i|install|create)|npx|pnpm (?:add|dlx)|yarn add|pip3? install|pipx|uvx?|brew install|cargo install|go install|gem install|composer require|docker (?:run|pull|compose)|apt(?:-get)? install|curl [^\n]*\|\s*(?:sh|bash)|helm install|nix )/i;

export function readmeFindings(block: OutsideBlock): Finding[] {
  if (installLine.test(block.text)) {
    return [settled('readme_install', 'The README says how to install it.', { address: block.source })];
  }
  return [
    finding(
      'readme_install',
      'The README has no line that installs the product.',
      { address: block.source, block, passage: block.text.trim().split('\n')[0] ?? '' },
      { severity: 'serious' },
    ),
  ];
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
