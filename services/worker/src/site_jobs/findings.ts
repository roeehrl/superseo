/**
 * Runs deterministic `crawlFindings` over the finished crawl inventory read with `readCrawl`, summarizes health
 * counts, and keeps the resulting findings in `audits` and `audit_findings` (chapter 09 section 5.1).
 */
import { type CrawlPageInput, crawlFindings, normalizePageKey } from '@superseo/agents/types/auditor';
import { actOf, follow } from '@superseo/api/domain/release/desk';
import { everFailed } from '@superseo/api/domain/sources/audits';
import type { PlatformAgentCaller, PortCall } from '@superseo/api-contract/ports';
import { json, type Trx } from '@superseo/db';
import { sql } from 'kysely';
import type { CheckInput } from '../../../../packages/guardrails/src/input.ts';
import { selfBestList } from '../../../../packages/guardrails/src/rules/text.ts';
import type { JobContext } from '../context.ts';
import { isLater } from '../reading/session.ts';
import { pageAddress } from './address.ts';
import type { SiteSource } from './crawl.ts';
import { fetchPlain } from './fetch.ts';
import { type Crawl, type CrawledPage, type CrawlSummary, readCrawl } from './store.ts';

const isFailed = (result: string): boolean => result === 'fail' || result === 'warn';
const resultOrder = ['fail', 'warn', 'could_not_check', 'pass', 'not_applicable'];
const crawlChecks = new Set(['size', 'redirects', 'server_rendered', 'internal_links', 'dates_honest']);
const siteLevelChecks = new Set(['site_identity', 'indexnow_key', 'manual_action']);
const searchCrawlers = ['googlebot', 'bingbot'] as const;
const answerCrawlers: readonly {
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

// Mirrors `supportedRichTypes` and `retiredRichTypes` in `packages/agents/src/types/auditor/checks.ts`
// plus standard supporting schema sub-types (`Offer`, `ListItem`, `ImageObject`, `ContactPoint`, `WebPage`, `SearchAction`).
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
  'offer',
  'listitem',
  'imageobject',
  'contactpoint',
  'webpage',
  'searchaction',
]);
const retiredRichTypes = new Set(['faqpage', 'howto']);

/** Collects only top-level and `@graph` entity `@type` values, stripping schema URI prefixes. */
function collectTopLevelJsonLdTypes(node: unknown, out: Set<string>): void {
  if (Array.isArray(node)) {
    for (const item of node) collectTopLevelJsonLdTypes(item, out);
    return;
  }
  if (typeof node !== 'object' || node === null) return;
  const record = node as Record<string, unknown>;
  const rawType = record['@type'];
  for (const type of Array.isArray(rawType) ? rawType : [rawType]) {
    if (typeof type === 'string') out.add(type.replace(/^.*[/:]/, '').toLowerCase());
  }
  if ('@graph' in record) collectTopLevelJsonLdTypes(record['@graph'], out);
}

const fallbackRatingPattern = /AggregateRating|aggregateRating|ratingValue|["'](?:[^"']*[:/])?Review["']/;

function checkFallbackRatingHonesty(
  structuredData: readonly NonNullable<CrawledPage['markup']>['structured_data'][number][],
  visibleText: string,
): { readonly claimed: boolean; readonly reason: string | null } {
  const nodes: Record<string, unknown>[] = [];
  let unreadableRating = false;
  let microdataClaim = false;
  const collect = (node: unknown) => {
    if (Array.isArray(node)) {
      for (const one of node) collect(one);
      return;
    }
    if (typeof node !== 'object' || node === null) return;
    const record = node as Record<string, unknown>;
    nodes.push(record);
    for (const value of Object.values(record)) collect(value);
  };
  const typesOf = (item: Record<string, unknown>) =>
    [item['@type']]
      .flat()
      .filter((t): t is string => typeof t === 'string')
      .map((t) => t.replace(/^.*[/:]/, ''));
  for (const item of structuredData) {
    if (item.form === 'json_ld' && item.text !== null) {
      try {
        collect(JSON.parse(item.text));
      } catch {
        if (fallbackRatingPattern.test(item.text)) unreadableRating = true;
      }
    } else if (
      item.types.some((t) => /^(?:AggregateRating|Rating|EmployerAggregateRating|Review)$/i.test(t))
    ) {
      microdataClaim = true;
    }
  }
  const ratings = nodes.filter(
    (item) =>
      'ratingValue' in item ||
      typesOf(item).some((type) => ['AggregateRating', 'Rating', 'EmployerAggregateRating'].includes(type)),
  );
  const reviews = nodes.filter((item) => typesOf(item).includes('Review'));
  if (ratings.length === 0 && reviews.length === 0 && !unreadableRating && !microdataClaim) {
    return { claimed: false, reason: null };
  }
  const isShown = (item: Record<string, unknown>) => {
    const body = item.reviewBody ?? item.description;
    return typeof body === 'string' && body.trim() !== '' && visibleText.includes(body.trim().slice(0, 120));
  };
  const elsewhere = reviews.some((item) => typeof item.publisher === 'object' && item.publisher !== null);
  if (elsewhere) {
    return {
      claimed: true,
      reason:
        'The markup carries reviews gathered from another site. Only reviews left on this page may be marked up.',
    };
  }
  if (!reviews.some(isShown) || !reviews.every(isShown) || unreadableRating) {
    return {
      claimed: true,
      reason: 'The markup states a rating with no visible reviews from users on the page.',
    };
  }
  return { claimed: true, reason: null };
}

/** Extracts visible text length and title from an accessibility-tree snapshot (09 §5.1). */
export function extractRenderedSnapshot(tree: string): {
  readonly title: string | null;
  readonly visibleTextLength: number;
} {
  let title: string | null = null;
  const parts: string[] = [];
  for (const rawLine of tree.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('/url:')) continue;
    if (title === null) {
      const docMatch = /^(?:-\s*)?(?:document|RootWebArea)\s+"([^"]+)"/i.exec(line);
      if (docMatch?.[1] !== undefined) title = docMatch[1].trim();
    }
    const quoted = /"([^"]+)"/.exec(line)?.[1];
    if (quoted !== undefined) {
      parts.push(quoted);
      continue;
    }
    const textNode = /^(?:-\s*)?text:\s*(.+)$/i.exec(line)?.[1];
    if (textNode !== undefined) {
      parts.push(textNode.trim());
      continue;
    }
    const stripped = line
      .replace(/^-\s*/, '')
      .replace(
        /^(?:banner|button|checkbox|combobox|dialog|document|generic|grid|group|heading|img|link|list|listitem|main|menu|menuitem|navigation|option|paragraph|region|row|cell|search|separator|strong|tab|tabpanel|textbox|toolbar|tree|treeitem)\b(?:\s+\[[^\]]+\])*\s*:?\s*/i,
        '',
      )
      .replace(/\[ref=[^\]]+\]/gi, '')
      .trim();
    if (stripped !== '') parts.push(stripped);
  }
  const visible = parts.join(' ').replace(/\s+/g, ' ').trim();
  return { title, visibleTextLength: visible.length };
}

type AuditEngineKind = 'search' | 'answers';
type Finding = ReturnType<typeof crawlFindings>[number] & {
  readonly engine?: AuditEngineKind;
};

const localFinding = (
  check: string,
  address: string,
  what: string,
  options: Partial<
    Pick<Finding, 'result' | 'result_reason' | 'severity' | 'fix' | 'template' | 'engine'>
  > = {},
): Finding => ({
  check,
  result: options.result ?? 'fail',
  result_reason: options.result_reason ?? null,
  severity: options.severity ?? 'minor',
  template: options.template ?? null,
  fix: options.fix ?? (options.result === 'pass' ? null : 'pull_request'),
  what,
  evidence: { address, passage: null, screenshot_file_id: null },
  ...(options.engine === undefined ? {} : { engine: options.engine }),
});

const engineOf = (finding: Finding): AuditEngineKind => finding.engine ?? 'search';

const findingKey = (
  engine: AuditEngineKind,
  check: string,
  pageId: string | null,
  template: string | null,
): string =>
  JSON.stringify([
    engine,
    check,
    pageId,
    pageId === null && template !== null && !template.startsWith('robots:')
      ? normalizePageKey(template)
      : template,
  ]);

export interface RecordCrawlFindingsOptions {
  /** Only a completed whole crawl may close stale open findings for vanished or non-200 pages. */
  readonly isWhole?: boolean;
  /** Identifies this crawl's own `audits` row so historical audit snapshots are never mutated. */
  readonly auditStartedAt?: Date;
}

/** Converts a stored `Crawl` into `CrawlPageInput[]` for `crawlFindings`. */
export function toCrawlInputs(crawl: Crawl, homeUrl: string): CrawlPageInput[] {
  const home = pageAddress(homeUrl);
  const homeKey = home === null ? null : normalizePageKey(home);
  const inputs: CrawlPageInput[] = [];
  for (const page of crawl.pages.values()) {
    const key = normalizePageKey(page.url);
    const is_home = homeKey !== null && key === homeKey;
    const base: CrawlPageInput = {
      url: page.url,
      status: page.status,
      is_home,
      ...(page.status === null ? {} : { bytes: page.bytes, redirects: page.redirects }),
    };
    if (page.status === 200 && page.markup !== null) {
      inputs.push({
        ...base,
        links: page.markup.links.map(({ url, text }) => ({ url, text })),
        raw_text_length: page.markup.characters,
        // `server_rendered` is evaluated below using extracted visible text, title, canonical, and JSON-LD.
        rendered_text_length: null,
        title: page.markup.title,
        hreflangs: page.markup.hreflang.map(({ language, url }) => ({ lang: language, url })),
        content_hash: page.markup.content_hash,
        previous_content_hash: page.previous_content_hash ?? null,
        lastmod_declared: page.lastmod,
        previous_lastmod_declared: page.previous_lastmod ?? null,
        ...(page.markup.list_text === undefined ? {} : { content_text: page.markup.list_text }),
      });
    } else {
      inputs.push(base);
    }
  }
  return inputs;
}

/** Deterministic `server_rendered` evaluation comparing visible text, title, canonical, and structured data (09 §5.1). */
function serverRenderedFindings(crawl: Crawl): Finding[] {
  const renderedByUrl = new Map<string, Crawl['rendered'][number]>();
  for (const rendered of crawl.rendered) {
    renderedByUrl.set(normalizePageKey(rendered.url), rendered);
  }
  const findings: Finding[] = [];
  for (const page of crawl.pages.values()) {
    if (page.status !== 200 || page.markup === null) continue;
    const rendered = renderedByUrl.get(normalizePageKey(page.url));
    if (rendered === undefined) continue;
    const parsed = rendered.text === null ? null : extractRenderedSnapshot(rendered.text);
    const renderedLength = parsed?.visibleTextLength ?? rendered.characters;
    if (renderedLength === null) continue;
    const reasons: string[] = [];
    if (
      renderedLength >= 200 &&
      (page.markup.characters < 200 || page.markup.characters * 2 < renderedLength)
    ) {
      reasons.push('main visible text is missing from the first HTML');
    }
    if ((page.markup.title?.trim() ?? '') === '' && (parsed?.title ?? '') !== '') {
      reasons.push('title is missing from the first HTML');
    }
    if (page.markup.canonicals.length === 0 && (renderedLength >= 200 || page.markup.characters >= 200)) {
      reasons.push('canonical link is missing from the first HTML');
    }
    if (page.markup.structured_data.length === 0 && page.markup.needs_scripts) {
      reasons.push('structured data is absent before scripts run');
    }
    findings.push(
      reasons.length > 0
        ? localFinding('server_rendered', page.url, `Before scripts run: ${reasons.join('; ')}.`, {
            severity: 'serious',
          })
        : localFinding(
            'server_rendered',
            page.url,
            'Title, visible main text, canonical, and structured data check passed in the first HTML.',
            { result: 'pass', severity: 'note', fix: null },
          ),
    );
  }
  return findings;
}

/** Deterministic `robots` check over each origin's fetched `robots.txt` (09 §5.1). */
function robotsCrawlFindings(robotsByOrigin: Crawl['robots']): Finding[] {
  const findings: Finding[] = [];
  for (const [origin, text] of Object.entries(robotsByOrigin)) {
    const address = `${origin}/robots.txt`;
    if (text === null) {
      findings.push(
        localFinding('robots', address, 'There is no robots.txt that can be read.', { result: 'warn' }),
      );
      continue;
    }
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
    const isBlocked = (crawler: string) => {
      const own = groups.filter(({ agents }) => agents.includes(crawler));
      const rules = (own.length > 0 ? own : groups.filter(({ agents }) => agents.includes('*'))).flatMap(
        (group) => group.rules,
      );
      return (
        rules.some(({ allow, path }) => !allow && (path === '/' || path === '/*')) &&
        !rules.some(({ allow, path }) => allow && path === '/')
      );
    };
    const blocked = searchCrawlers.filter(isBlocked);
    const issues: Finding[] = [];
    if (blocked.length > 0) {
      issues.push(
        localFinding('robots', address, `It closes the site to ${blocked.join(' and ')}.`, {
          severity: 'serious',
        }),
      );
    }
    if (!/^\s*sitemap\s*:/im.test(text)) {
      issues.push(localFinding('robots', address, 'It does not name the sitemap.', { result: 'warn' }));
    }
    if (issues.length === 0) {
      findings.push(
        localFinding('robots', address, 'It lets the search engines in and names the sitemap.', {
          result: 'pass',
          severity: 'note',
          fix: null,
        }),
      );
    } else {
      findings.push(...issues);
    }
    // AI crawler directives belong under engine = 'answers' (09 §5.1, 10 §5.5).
    for (const { agent, label, training, note } of answerCrawlers) {
      const template = `robots:${agent}`;
      if (!isBlocked(agent)) {
        findings.push(
          localFinding('robots', address, `${label} is allowed in robots.txt.`, {
            engine: 'answers',
            template,
            result: 'pass',
            severity: 'note',
            fix: null,
          }),
        );
      } else if (training) {
        const what = `${label} is blocked in robots.txt (training crawler; owner choice).${note === undefined ? '' : ` ${note}`}`;
        findings.push(
          localFinding('robots', address, what, {
            engine: 'answers',
            template,
            result: 'not_applicable',
            result_reason: what,
            severity: 'note',
            fix: null,
          }),
        );
      } else {
        findings.push(
          localFinding('robots', address, `${label} is blocked in robots.txt.`, {
            engine: 'answers',
            template,
            severity: 'serious',
          }),
        );
      }
    }
  }
  return findings;
}

/** Deterministic checks from crawled markup/sitemaps (09 §5.1). */
function markupAndSitemapFindings(crawl: Crawl, homeUrl: string): Finding[] {
  const findings: Finding[] = [...robotsCrawlFindings(crawl.robots)];
  const home = pageAddress(homeUrl);
  const homeKey = home === null ? null : normalizePageKey(home);
  const pathVariants = new Map<string, CrawledPage[]>();

  for (const page of crawl.pages.values()) {
    if (page.status !== null && page.status !== 200) {
      findings.push(
        localFinding('indexable', page.url, `The page answers ${page.status}.`, {
          severity: 'serious',
        }),
      );
      continue;
    }
    if (page.status !== 200 || page.markup === null) continue;
    const { markup } = page;
    const pageKey = normalizePageKey(page.url);
    findings.push(
      markup.is_noindex
        ? localFinding('indexable', page.url, 'The page asks not to be indexed.', { severity: 'serious' })
        : localFinding('indexable', page.url, 'The page answers 200 and may be indexed.', {
            result: 'pass',
            severity: 'note',
            fix: null,
          }),
    );
    if (URL.canParse(page.url)) {
      const parsed = new URL(page.url);
      if (parsed.search !== '') {
        const base = `${parsed.origin}${parsed.pathname}`;
        const list = pathVariants.get(base) ?? [];
        list.push(page);
        pathVariants.set(base, list);
      }
    }

    const rawCanonicals = markup.raw_canonicals ?? markup.canonicals;
    if (rawCanonicals.length === 0) {
      findings.push(localFinding('canonical', page.url, 'The page names no canonical address.'));
    } else if (rawCanonicals.length > 1) {
      findings.push(localFinding('canonical', page.url, 'The page names more than one canonical address.'));
    } else if (!URL.canParse(rawCanonicals[0] ?? '')) {
      findings.push(localFinding('canonical', page.url, 'The canonical address is not absolute.'));
    } else if (
      markup.canonicals[0] !== undefined &&
      normalizePageKey(markup.canonicals[0]) !== normalizePageKey(page.url)
    ) {
      findings.push(
        localFinding(
          'canonical',
          page.url,
          `The canonical address points to another page (${markup.canonicals[0]}).`,
        ),
      );
    } else {
      findings.push(
        localFinding('canonical', page.url, 'The page names one absolute self-referring canonical address.', {
          result: 'pass',
          severity: 'note',
          fix: null,
        }),
      );
    }

    if (markup.titles !== 1 || (markup.title?.trim() ?? '') === '' || markup.headings.length !== 1) {
      findings.push(
        localFinding(
          'titles',
          page.url,
          'The page should have exactly one non-empty title and one h1 heading.',
        ),
      );
    } else {
      findings.push(
        localFinding('titles', page.url, 'The page has one title and one main heading.', {
          result: 'pass',
          severity: 'note',
          fix: null,
        }),
      );
    }

    if (markup.structured_data.length === 0) {
      findings.push(
        localFinding('rating_honest', page.url, 'The page has no structured data.', {
          result: 'not_applicable',
          result_reason: 'The page has no structured data.',
          severity: 'note',
          fix: null,
        }),
      );
    } else {
      const invalid = markup.structured_data.filter((item) => !item.is_valid);
      const topLevelTypes = new Set<string>();
      for (const item of markup.structured_data) {
        if (!item.is_valid) continue;
        if (item.form === 'json_ld' && item.text !== null) {
          try {
            collectTopLevelJsonLdTypes(JSON.parse(item.text), topLevelTypes);
            continue;
          } catch {
            // Fall through to pre-extracted types if truncated JSON cannot be parsed.
          }
        }
        for (const t of item.types) topLevelTypes.add(t.replace(/^.*[/:]/, '').toLowerCase());
      }
      const retiredFound = [...topLevelTypes].filter((type) => retiredRichTypes.has(type));
      const unsupportedFound = [...topLevelTypes].filter(
        (type) => !retiredRichTypes.has(type) && !supportedRichTypes.has(type),
      );
      if (invalid.length > 0) {
        findings.push(localFinding('markup_valid', page.url, 'Structured data JSON-LD does not parse.'));
      } else if (unsupportedFound.length > 0) {
        findings.push(
          localFinding(
            'markup_valid',
            page.url,
            `Structured data uses non-rich-result type(s): ${unsupportedFound.slice(0, 5).join(', ')}.`,
            { result: 'warn' },
          ),
        );
      } else if (retiredFound.length > 0) {
        findings.push(
          localFinding(
            'markup_valid',
            page.url,
            `Structured data parses. Note: ${retiredFound.join(', ')} no longer gives a rich result.`,
            { result: 'pass', severity: 'note', fix: null },
          ),
        );
      } else {
        findings.push(
          localFinding('markup_valid', page.url, 'Structured data parses with supported types.', {
            result: 'pass',
            severity: 'note',
            fix: null,
          }),
        );
      }
      const ratingCheck =
        markup.rating_honest ??
        checkFallbackRatingHonesty(markup.structured_data, markup.list_text ?? markup.headings.join('\n'));
      if (!ratingCheck.claimed) {
        findings.push(
          localFinding('rating_honest', page.url, 'The markup claims no ratings or reviews.', {
            result: 'not_applicable',
            result_reason: 'The markup claims no ratings or reviews.',
            severity: 'note',
            fix: null,
          }),
        );
      } else if (ratingCheck.reason !== null) {
        findings.push(localFinding('rating_honest', page.url, ratingCheck.reason, { severity: 'serious' }));
      } else {
        findings.push(
          localFinding('rating_honest', page.url, 'Ratings match visible reviews on the page.', {
            result: 'pass',
            severity: 'note',
            fix: null,
          }),
        );
      }
    }

    if (homeKey !== null && pageKey === homeKey) {
      const identityTypes = markup.structured_data
        .filter((item) => item.is_valid)
        .flatMap((item) => item.types);
      const hasIdentity = identityTypes.some((type) =>
        ['Organization', 'WebSite', 'SoftwareApplication', 'WebApplication'].includes(type),
      );
      findings.push(
        hasIdentity && (markup.title?.trim() ?? '') !== '' && (markup.description?.trim() ?? '') !== ''
          ? localFinding(
              'site_identity',
              page.url,
              'Site identity schema, title, and description are present.',
              {
                result: 'pass',
                severity: 'note',
                fix: null,
              },
            )
          : localFinding(
              'site_identity',
              page.url,
              'Home page is missing Organization/WebSite structured data, title, or description.',
              { result: 'warn' },
            ),
      );
    }
  }

  for (const [base, pages] of pathVariants) {
    if (pages.length < 2) continue;
    const uncanonical = pages.filter((one) => (one.markup?.canonicals.length ?? 0) === 0);
    findings.push(
      uncanonical.length > 0
        ? localFinding(
            'variant_pages',
            base,
            `${uncanonical.length} query-parameter variants lack a canonical URL.`,
            { result: 'warn' },
          )
        : localFinding('variant_pages', base, 'Query-parameter variants declare canonical URLs.', {
            result: 'pass',
            severity: 'note',
            fix: null,
          }),
    );
  }

  for (const sitemap of crawl.sitemaps) {
    if (sitemap.error !== null) {
      findings.push(
        localFinding('sitemap', sitemap.url, `Sitemap error: ${sitemap.error}`, { result: 'warn' }),
      );
    } else if (sitemap.pages > 50_000) {
      findings.push(
        localFinding('sitemap', sitemap.url, `Sitemap lists ${sitemap.pages} URLs, over the 50,000 limit.`),
      );
    } else {
      findings.push(
        localFinding('sitemap', sitemap.url, 'Sitemap loaded within the 50,000 URL limit.', {
          result: 'pass',
          severity: 'note',
          fix: null,
        }),
      );
    }
  }
  return findings;
}

function summarize(pages: number, findings: ReturnType<typeof crawlFindings>): CrawlSummary {
  const count = (check: string) =>
    findings.filter((finding) => finding.check === check && isFailed(finding.result)).length;
  return {
    pages,
    size: count('size'),
    redirects: count('redirects'),
    server_rendered: count('server_rendered'),
    internal_links: count('internal_links'),
    dates_honest: count('dates_honest'),
  };
}

/** Finds or creates the crawl's own `audits` row (`run_id is null`, matching `engine` and `started_at`). */
async function auditFor(
  { trx, ids, clock }: PortCall<Trx>,
  { org_id, product_id, source_id }: SiteSource,
  engine: AuditEngineKind,
  auditStartedAt: Date,
): Promise<string> {
  const own = await trx
    .selectFrom('audits')
    .select('id')
    .where('org_id', '=', org_id)
    .where('product_id', '=', product_id)
    .where('source_id', '=', source_id)
    .where('engine', '=', engine)
    .where('run_id', 'is', null)
    .where('started_at', '=', auditStartedAt)
    .orderBy('id')
    .limit(1)
    .executeTakeFirst();
  if (own !== undefined) return own.id;
  const id = ids.next();
  const now = clock.now();
  await trx
    .insertInto('audits')
    .values({
      id,
      org_id,
      product_id,
      source_id,
      engine,
      run_id: null,
      started_at: auditStartedAt,
      finished_at: now,
    })
    .execute();
  return id;
}

async function upsertAuditResults(
  trx: Trx,
  orgId: string,
  auditId: string,
  updates: ReadonlyMap<string, string>,
): Promise<void> {
  if (updates.size === 0) return;
  const row = await trx
    .selectFrom('audits')
    .select('results')
    .where('org_id', '=', orgId)
    .where('id', '=', auditId)
    .forUpdate()
    .executeTakeFirstOrThrow();
  const kept = (Array.isArray(row.results) ? row.results : []).filter((entry) => {
    const id = (entry as { finding_id?: unknown } | null)?.finding_id;
    return typeof id !== 'string' || !updates.has(id);
  });
  const next = [...kept, ...[...updates].map(([finding_id, result]) => ({ finding_id, result }))];
  await trx
    .updateTable('audits')
    .set({ results: json(next) })
    .where('org_id', '=', orgId)
    .where('id', '=', auditId)
    .execute();
}

/** Keeps the worst result when two crawled variants normalize to the same canonical page key. */
function worseFinding(a: Finding, b: Finding): Finding {
  const [first, second] = resultOrder.indexOf(b.result) < resultOrder.indexOf(a.result) ? [b, a] : [a, b];
  const same =
    first.what.includes(second.what) || second.result === 'pass' || second.result === 'not_applicable';
  return {
    ...first,
    severity: [first.severity, second.severity].includes('serious') ? 'serious' : first.severity,
    what: same ? first.what : `${first.what} ${second.what}`,
  };
}

/**
 * Reads the finished crawl from storage, evaluates `crawlFindings`, persists defect/fix state into
 * `audit_findings`, and returns the crawl health summary.
 */
export async function recordCrawlFindings(
  ctx: JobContext,
  source: SiteSource,
  options: RecordCrawlFindingsOptions = {},
): Promise<CrawlSummary | null> {
  const crawl = await readCrawl(ctx.ports.files, source.org_id, source.source_id);
  if (crawl === null) return null;
  const inputs = toCrawlInputs(crawl, source.url);
  const findings = [
    ...crawlFindings(inputs),
    ...serverRenderedFindings(crawl),
    ...markupAndSitemapFindings(crawl, source.url),
  ];
  const summary = summarize(inputs.length, findings);

  const crawledByKey = new Map<string, CrawledPage>();
  for (const page of crawl.pages.values()) {
    const key = normalizePageKey(page.url);
    const prev = crawledByKey.get(key);
    if (prev === undefined || (prev.status !== 200 && page.status === 200)) {
      crawledByKey.set(key, page);
    }
  }
  const home = pageAddress(source.url);
  const homePage = home === null ? undefined : crawledByKey.get(normalizePageKey(home));
  const homeReached =
    homePage === undefined || (homePage.fault === null && homePage.status !== null && homePage.status < 500);
  const anyReached = [...crawledByKey.values()].some((page) => page.status !== null && page.fault === null);
  const canCloseStale =
    (options.isWhole ?? false) && !crawl.is_cut && inputs.length > 0 && homeReached && anyReached;

  const auditStartedAt = options.auditStartedAt ?? new Date(crawl.started_at);
  const hasCrawledMarkup = [...crawl.pages.values()].some((p) => p.status === 200 && p.markup !== null);

  // Check IndexNow key file live outside the DB transaction when configured.
  const configuredIndexNowKey = hasCrawledMarkup
    ? await ctx.inOrg(source.org_id, async ({ trx }) => {
        const row = await trx
          .selectFrom('product_sources')
          .select('indexnow_key')
          .where('org_id', '=', source.org_id)
          .where('id', '=', source.source_id)
          .executeTakeFirst();
        return row?.indexnow_key?.trim() || null;
      })
    : null;
  let indexNowFinding: Finding | null = null;
  if (hasCrawledMarkup) {
    if (configuredIndexNowKey === null) {
      indexNowFinding = localFinding(
        'indexnow_key',
        source.url,
        'No IndexNow key is configured for this site.',
        {
          result: 'warn',
          fix: 'person',
        },
      );
    } else if (URL.canParse(source.url) && 'fetch' in ctx.ports.browser) {
      const origin = new URL(source.url).origin;
      const keyUrl = `${origin}/${configuredIndexNowKey}.txt`;
      const fetchedKey = await fetchPlain(ctx, source.org_id, keyUrl);
      if (isLater(fetchedKey) || 'fault' in fetchedKey) {
        indexNowFinding = localFinding(
          'indexnow_key',
          keyUrl,
          'Could not fetch the IndexNow key file to verify it.',
          {
            result: 'could_not_check',
            result_reason: isLater(fetchedKey) ? fetchedKey.because : fetchedKey.detail,
            severity: 'note',
            fix: null,
          },
        );
      } else if (fetchedKey.status === 200 && fetchedKey.text.trim() === configuredIndexNowKey) {
        indexNowFinding = localFinding(
          'indexnow_key',
          keyUrl,
          'The IndexNow key file is reachable and matches.',
          { result: 'pass', severity: 'note', fix: null },
        );
      } else {
        indexNowFinding = localFinding(
          'indexnow_key',
          keyUrl,
          'The IndexNow key file is missing or does not match the configured key.',
          { result: 'warn', fix: 'pull_request' },
        );
      }
    }
  }

  await ctx.inOrg(source.org_id, async (call) => {
    const { trx } = call;
    const { org_id, product_id, source_id } = source;
    const now = call.clock.now();
    await trx
      .selectFrom('product_sources')
      .select('id')
      .where('org_id', '=', org_id)
      .where('id', '=', source_id)
      .forUpdate()
      .execute();

    const sitePages = await trx
      .selectFrom('site_pages')
      .select(['id', 'url', 'kind', 'state', 'index_state', 'google_canonical_url', 'canonical_url'])
      .where('org_id', '=', org_id)
      .where('product_id', '=', product_id)
      .execute();
    const pageByUrl = new Map<string, string>();
    for (const row of sitePages) {
      const key = normalizePageKey(row.url);
      if (!pageByUrl.has(key) || row.state !== 'retired') pageByUrl.set(key, row.id);
    }
    const pageUrlById = new Map(sitePages.map((row) => [row.id, row.url]));

    const collectedFindings: Finding[] = [...findings];
    if (indexNowFinding !== null) collectedFindings.push(indexNowFinding);
    for (const page of sitePages) {
      if (page.state === 'retired') continue;
      if (page.index_state !== null && page.index_state.trim() !== '') {
        const indexed = /^(?:submitted and )?indexed/i.test(page.index_state);
        collectedFindings.push(
          indexed
            ? localFinding('index_state', page.url, `Index state: ${page.index_state}.`, {
                result: 'pass',
                severity: 'note',
                fix: null,
              })
            : localFinding('index_state', page.url, `Page is not indexed: ${page.index_state}.`, {
                result: 'warn',
              }),
        );
      }
      if (
        page.google_canonical_url !== null &&
        page.canonical_url !== null &&
        normalizePageKey(page.google_canonical_url) !== normalizePageKey(page.canonical_url)
      ) {
        collectedFindings.push(
          localFinding(
            'canonical',
            page.url,
            `Google chose canonical ${page.google_canonical_url} instead of declared ${page.canonical_url}.`,
            { result: 'warn' },
          ),
        );
      }
      if (page.kind === 'tool') {
        collectedFindings.push(
          localFinding(
            'tool_works',
            page.url,
            'Interactive sample-input check has not been executed for this tool page.',
            {
              result: 'could_not_check',
              result_reason: 'No browser sample-input run recorded.',
              severity: 'note',
              fix: null,
            },
          ),
        );
      }
    }
    const metricSources = await trx
      .selectFrom('metric_sources')
      .select(['source', 'settings'])
      .where('org_id', '=', org_id)
      .where('product_id', '=', product_id)
      .where('source', 'in', ['bing_webmaster', 'console_screen'])
      .execute();
    for (const ms of metricSources) {
      const settings = (ms.settings ?? {}) as Record<string, unknown>;
      if (ms.source === 'bing_webmaster' && Array.isArray(settings.index)) {
        for (const entry of settings.index) {
          const item = entry as { url?: unknown; has_page?: unknown };
          if (typeof item.url !== 'string' || typeof item.has_page !== 'boolean') continue;
          collectedFindings.push(
            item.has_page
              ? localFinding('bing_index', item.url, 'Bing reports this page in its index.', {
                  result: 'pass',
                  severity: 'note',
                  fix: null,
                })
              : localFinding('bing_index', item.url, 'Bing reports this page is missing from its index.', {
                  result: 'warn',
                }),
          );
        }
      }
      if (
        ms.source === 'console_screen' &&
        settings.manual_actions !== null &&
        typeof settings.manual_actions === 'object'
      ) {
        const ma = settings.manual_actions as { manual_actions?: unknown; security_issues?: unknown };
        const issues = [
          ...(Array.isArray(ma.manual_actions)
            ? ma.manual_actions.filter((v): v is string => typeof v === 'string')
            : []),
          ...(Array.isArray(ma.security_issues)
            ? ma.security_issues.filter((v): v is string => typeof v === 'string')
            : []),
        ];
        collectedFindings.push(
          issues.length > 0
            ? localFinding('manual_action', source.url, `Search Console reports: ${issues.join(', ')}.`, {
                severity: 'serious',
                fix: 'person',
              })
            : localFinding('manual_action', source.url, 'No manual actions or security issues reported.', {
                result: 'pass',
                severity: 'note',
                fix: null,
              }),
        );
      }
    }
    const vitalsResult = await sql<{
      metric_key: string;
      dimensions: Record<string, unknown> | null;
      value: string | number;
    }>`
      select distinct on (
        metric_key,
        coalesce(dimensions->>'page', dimensions->>'site', ''),
        coalesce(dimensions->>'device', ''),
        coalesce(dimensions->>'measure', '')
      ) metric_key, dimensions, value
      from metric_snapshots
      where org_id = ${org_id} and product_id = ${product_id}
        and metric_key in ('site.speed_field', 'site.speed_lab')
      order by
        metric_key,
        coalesce(dimensions->>'page', dimensions->>'site', ''),
        coalesce(dimensions->>'device', ''),
        coalesce(dimensions->>'measure', ''),
        day desc,
        fetched_at desc
    `.execute(trx);
    const fieldSeen = new Set<string>();
    const labSeen = new Set<string>();
    for (const snap of vitalsResult.rows) {
      const dims = (snap.dimensions ?? {}) as Record<string, unknown>;
      const measure = typeof dims.measure === 'string' ? dims.measure : '';
      const device = typeof dims.device === 'string' ? dims.device : '';
      const deviceLabel = device === '' ? '' : `${device} `;
      const target =
        typeof dims.page === 'string' ? dims.page : typeof dims.site === 'string' ? dims.site : source.url;
      const numeric = Number(snap.value);
      if (!Number.isFinite(numeric)) continue;
      const key = `${target}:${device}:${measure}`;
      if (snap.metric_key === 'site.speed_field' && !fieldSeen.has(key)) {
        fieldSeen.add(key);
        const poor =
          (measure === 'lcp' && numeric > 2500) ||
          (measure === 'inp' && numeric > 200) ||
          (measure === 'cls' && numeric > 0.1);
        if (measure === 'lcp' || measure === 'inp' || measure === 'cls') {
          collectedFindings.push(
            poor
              ? localFinding(
                  'vitals_field',
                  target,
                  `Field ${deviceLabel}${measure.toUpperCase()} is ${numeric}, above the good threshold.`,
                  { result: 'warn' },
                )
              : localFinding(
                  'vitals_field',
                  target,
                  `Field ${deviceLabel}${measure.toUpperCase()} (${numeric}) is within target.`,
                  { result: 'pass', severity: 'note', fix: null },
                ),
          );
        }
      }
      if (snap.metric_key === 'site.speed_lab' && !labSeen.has(key)) {
        labSeen.add(key);
        const poor =
          (measure === 'lcp' && numeric > 2500) ||
          (measure === 'tbt' && numeric > 200) ||
          (measure === 'cls' && numeric > 0.1);
        if (measure === 'lcp' || measure === 'tbt' || measure === 'cls') {
          collectedFindings.push(
            poor
              ? localFinding(
                  'vitals_lab',
                  target,
                  `Lab ${deviceLabel}${measure} is ${numeric}, above the good threshold.`,
                  { result: 'warn' },
                )
              : localFinding(
                  'vitals_lab',
                  target,
                  `Lab ${deviceLabel}${measure} (${numeric}) is within target.`,
                  { result: 'pass', severity: 'note', fix: null },
                ),
          );
        }
      }
    }
    const product = await trx
      .selectFrom('products')
      .select('name')
      .where('org_id', '=', org_id)
      .where('id', '=', product_id)
      .executeTakeFirst();
    if (product !== undefined && product.name.trim() !== '') {
      const knownRows = await trx
        .selectFrom('named_products')
        .select(['name', 'aliases', 'is_ours', 'is_competitor'])
        .where('org_id', '=', org_id)
        .execute();
      const nameInput = {
        product: { name: product.name },
        names: {
          own: [product.name],
          known: knownRows.map((row) => ({
            name: row.name,
            aliases: Array.isArray(row.aliases) ? row.aliases : [],
            is_ours: row.is_ours,
            is_competitor: row.is_competitor,
          })),
        },
      } as unknown as CheckInput;
      for (const page of crawl.pages.values()) {
        if (page.status !== 200 || page.markup === null) continue;
        const parts = [
          ...(page.markup.title ? [{ field: 'title', text: page.markup.title }] : []),
          { field: 'body', text: page.markup.list_text ?? page.markup.headings.join('\n') },
        ];
        const flags = selfBestList(nameInput, parts);
        if (flags.length > 0) {
          collectedFindings.push(
            localFinding('self_ranked', page.url, 'The page ranks the maker product first in a list.', {
              severity: 'serious',
              fix: 'pull_request',
            }),
          );
        }
      }
    }

    const existingRows = await trx
      .selectFrom('audit_findings as f')
      .innerJoin('audits as a', (join) =>
        join.onRef('a.org_id', '=', 'f.org_id').onRef('a.id', '=', 'f.audit_id'),
      )
      .selectAll('f')
      .where('f.org_id', '=', org_id)
      .where('f.product_id', '=', product_id)
      .where('a.source_id', '=', source_id)
      .where('f.engine', 'in', ['search', 'answers'])
      .orderBy('a.started_at', 'desc')
      .orderBy('f.id')
      .execute();
    const byKey = new Map<string, (typeof existingRows)[number]>();
    for (const row of existingRows) {
      const engine = row.engine === 'answers' ? 'answers' : 'search';
      const key = findingKey(engine, row.check, row.page_id, row.template);
      if (!byKey.has(key)) byKey.set(key, row);
    }

    const deduped = new Map<string, Finding>();
    for (const found of collectedFindings) {
      const engine = engineOf(found);
      const address = found.evidence.address;
      const page_id = siteLevelChecks.has(found.check)
        ? null
        : (pageByUrl.get(normalizePageKey(address)) ?? null);
      const template = found.template ?? (page_id === null ? address : null);
      const key = findingKey(engine, found.check, page_id, template);
      const prev = deduped.get(key);
      deduped.set(key, prev === undefined ? found : worseFinding(prev, found));
    }

    const act = actOf(call);
    const ownResultUpdates = new Map<AuditEngineKind, Map<string, string>>();
    const ownAuditIds = new Map<AuditEngineKind, string>();
    const getAuditId = async (engine: AuditEngineKind) => {
      const kept = ownAuditIds.get(engine);
      if (kept !== undefined) return kept;
      const id = await auditFor(call, source, engine, auditStartedAt);
      ownAuditIds.set(engine, id);
      return id;
    };
    const recordResult = (engine: AuditEngineKind, id: string, result: string) => {
      const map = ownResultUpdates.get(engine) ?? new Map<string, string>();
      map.set(id, result);
      ownResultUpdates.set(engine, map);
    };
    const supervisorCall = (auditId: string): PortCall<Trx> => {
      const caller: PlatformAgentCaller = {
        kind: 'platform_agent',
        server: 'main',
        channel: null,
        orgId: org_id,
        agentType: 'supervisor',
        runId: auditId,
        productId: product_id,
        operations: new Set(),
      };
      return { ...call, caller, operation: 'source.audit_start' };
    };
    const handledIds = new Set<string>();

    for (const found of deduped.values()) {
      const engine = engineOf(found);
      const address = found.evidence.address;
      const page_id = siteLevelChecks.has(found.check)
        ? null
        : (pageByUrl.get(normalizePageKey(address)) ?? null);
      const template = found.template ?? (page_id === null ? address : null);
      const primaryKey = findingKey(engine, found.check, page_id, template);
      const fallbackKey = findingKey(engine, found.check, null, address);
      const before =
        byKey.get(primaryKey) ?? (crawlChecks.has(found.check) ? byKey.get(fallbackKey) : undefined);
      const values = {
        page_id,
        template,
        result: found.result,
        result_reason: found.result_reason,
        severity: found.severity,
        evidence: json({
          address,
          what: found.what,
          passage: found.evidence.passage,
          screenshot_file_id: found.evidence.screenshot_file_id,
        }),
        fix: found.fix,
      };
      if (before === undefined) {
        const failed = isFailed(found.result);
        const id = call.ids.next();
        const audit_id = await getAuditId(engine);
        await trx
          .insertInto('audit_findings')
          .values({
            id,
            org_id,
            product_id,
            audit_id,
            engine,
            check: found.check,
            first_failed_at: failed ? now : null,
            ...values,
          })
          .execute();
        if (failed) {
          await ctx.ports.machines.created(supervisorCall(audit_id), {
            table: 'audit_findings',
            id,
            state: 'open',
            product_id,
          });
        }
        recordResult(engine, id, found.result);
        handledIds.add(id);
        continue;
      }

      handledIds.add(before.id);
      const audit_id = await getAuditId(engine);
      await trx
        .updateTable('audit_findings')
        .set({
          audit_id,
          ...values,
          ...(isFailed(found.result) ? { first_failed_at: before.first_failed_at ?? now } : {}),
        })
        .where('org_id', '=', org_id)
        .where('id', '=', before.id)
        .execute();
      recordResult(engine, before.id, found.result);
      if (isFailed(found.result)) {
        await follow(act, 'audit_findings', before.id, { from: ['fixed'], to: 'open' });
      } else if (found.result === 'pass' && everFailed(before)) {
        await follow(act, 'audit_findings', before.id, { from: ['open', 'task_queued'], to: 'fixed' });
      }
    }

    if (canCloseStale) {
      for (const row of existingRows) {
        if (row.engine !== 'search') continue;
        if (handledIds.has(row.id) || !crawlChecks.has(row.check) || !everFailed(row)) continue;
        if (row.state !== 'open' && row.state !== 'task_queued') continue;
        const rawAddress = row.page_id !== null ? pageUrlById.get(row.page_id) : row.template;
        if (rawAddress == null || !URL.canParse(rawAddress)) continue;
        const crawled = crawledByKey.get(normalizePageKey(rawAddress));
        const reason =
          crawled === undefined
            ? 'The page is no longer in the crawl.'
            : crawled.status !== null && crawled.status !== 200
              ? `The page answers ${crawled.status}.`
              : null;
        if (reason === null) continue;
        const closedReason = crawled === undefined ? 'page_vanished' : 'page_non_200';
        const prevEvidence =
          row.evidence !== null && typeof row.evidence === 'object'
            ? (row.evidence as Record<string, unknown>)
            : {};
        const audit_id = await getAuditId('search');
        await trx
          .updateTable('audit_findings')
          .set({
            audit_id,
            result: 'not_applicable',
            result_reason: reason,
            evidence: json({ ...prevEvidence, closed_reason: closedReason }),
          })
          .where('org_id', '=', org_id)
          .where('id', '=', row.id)
          .execute();
        recordResult('search', row.id, 'not_applicable');
        await follow(act, 'audit_findings', row.id, { from: ['open', 'task_queued'], to: 'fixed' });
      }
    }

    for (const [engine, auditId] of ownAuditIds) {
      const updates = ownResultUpdates.get(engine);
      if (updates !== undefined) await upsertAuditResults(trx, org_id, auditId, updates);
    }
  });

  return summary;
}
