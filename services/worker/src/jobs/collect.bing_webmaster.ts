/**
 * What Bing says of a site: the clicks and impressions of each day, the queries and pages of each week, the state of
 * its crawl, and the links it knows. Chapter 09 section 4, chapter 15 sections 4.2 and 7.1.
 *
 * The numbers come from the totals of the days alone. The rows by query and page are whole weeks and only the top
 * ones of each, so they never make a day. They stand in `search_rows` under the day that Bing gives the week.
 *
 * Much is asked for one address at a time, and only after the totals. What Bing refuses of one address is left out, and
 * what it cannot answer now is left for the next run: neither may cost the day its numbers.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import { ConnectorError, isConnectorError } from '@superseo/connectors';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';
import { addDays, localTime } from '../api.ts';
import { type CollectorRun, collectNumbers, type Point, UnreadableError } from '../collecting/index.ts';
import {
  endHistory,
  type Former,
  formerValues,
  type History,
  historyOf,
  withoutFormer,
} from '../search_numbers_jobs/history.ts';
import { isAddress, isOfProperty, ownSites } from '../search_numbers_jobs/property.ts';
import {
  type Dimension,
  openRunOf,
  putQueries,
  putRows,
  putSettings,
  type SearchRow,
  totalRow,
} from '../search_numbers_jobs/rows.ts';

const kind = 'collect.bing_webmaster';
const zone = 'America/Los_Angeles';
const values = { word: 'bing_webmaster', metrics: ['bing.clicks', 'bing.impressions'] } as const;
/** Bing settles a day within three (chapter 15 section 7.1). */
const settlesAfter = 3;
/** One call for each: the pages whose queries are read, and the pages whose links are. Bing takes 60 a minute. */
const mostPages = 200;
const mostLinked = 50;
const mostPagesOfLinks = 5;
/** So many addresses are looked up in Bing's index in one run, and so many answers are kept. */
const mostInspected = 100;
const mostKept = 500;
const mostCrawlIssues = 100;
const mostIssueLabels = 32;
const maxIssueLabelLength = 64;
/** A page has so many days to be in the index after it was made or changed, and is looked up each day until it is. */
const daysToBeIndexed = 14;

const totalsShape = z.array(z.object({ date: z.iso.date(), clicks: z.number(), impressions: z.number() }));
const weeksShape = z.array(
  z.object({
    date: z.iso.date(),
    query: z.string().nullable(),
    page: z.string().nullable(),
    clicks: z.number(),
    impressions: z.number(),
    position: z.number().nullable(),
  }),
);
type Week = z.infer<typeof weeksShape>[number];
const crawlShape = z.array(
  z.object({
    date: z.iso.date(),
    crawled_pages: z.number(),
    crawl_errors: z.number(),
    in_index: z.number(),
    in_links: z.number(),
    blocked_by_robots_txt: z.number(),
  }),
);
const issuesShape = z.array(
  z.object({ url: z.string(), http_status: z.number(), issues: z.array(z.string()), in_links: z.number() }),
);
const linkedShape = z.object({ items: z.array(z.object({ url: z.string(), links: z.number() })) });
const linksShape = z.object({
  items: z.array(z.object({ from_url: z.string(), anchor_text: z.string().nullable() })),
});
const infoShape = z.object({
  has_page: z.boolean(),
  http_status: z.number().nullable(),
  last_crawled_at: z.string().nullable(),
});
const indexStateShape = infoShape.extend({
  url: z.string(),
  /** Null: Bing refuses this address. That is not a page that Bing does not have. */
  has_page: z.boolean().nullable(),
  read_at: z.iso.datetime(),
});
type IndexState = z.infer<typeof indexStateShape>;
const settingsShape = z.object({ index: z.array(indexStateShape).catch([]) });
const indexOf = (settings: unknown) => settingsShape.parse(settings).index;

interface EarnedLink {
  readonly from_url: string;
  readonly to_url: string;
}
interface Answer {
  readonly totals: z.infer<typeof totalsShape>;
  readonly parts: readonly {
    readonly breakdown: readonly Dimension[];
    readonly weeks: readonly Week[];
    readonly isPart: boolean;
  }[];
  readonly crawl: z.infer<typeof crawlShape>;
  readonly issues: z.infer<typeof issuesShape>;
  readonly links: readonly EarnedLink[];
  readonly index: readonly IndexState[];
  readonly history: History;
  readonly former: readonly Former[];
}

/** The key, the account or the connection is at fault, and no address is. */
const endsRun = (error: unknown): boolean =>
  !(error instanceof UnreadableError) &&
  !(error instanceof ConnectorError && (isAboutOne(error) || error.may_pass));
const isAboutOne = (error: unknown): boolean =>
  error instanceof UnreadableError ||
  (['invalid', 'not_found', 'unexpected_answer'] as const).some((one) => isConnectorError(error, one));

/**
 * Asks for one after the other until Bing wants to be left alone or does not answer. What was read until then is kept:
 * a run that began again from its start would ask as often, and stop at the same place. One that Bing refuses is
 * passed over. Answers whether all of them were read.
 */
async function untilSlowed<One>(
  run: CollectorRun,
  all: readonly One[],
  ask: (one: One) => Promise<void>,
  refused?: (one: One) => void,
): Promise<boolean> {
  let isWhole = true;
  for (const [n, one] of all.entries()) {
    try {
      await ask(one);
    } catch (error) {
      if (endsRun(error)) throw error;
      const reason = error instanceof Error ? error.message : '';
      if (!isAboutOne(error)) {
        run.ctx.log.warn({ asked: n, left: all.length - n, reason }, 'Bing takes no more calls now');
        return false;
      }
      run.ctx.log.warn({ one, reason }, 'Bing does not answer for this address');
      refused?.(one);
      isWhole = false;
    }
  }
  return isWhole;
}

/** The queries of each page, those with the most clicks first. Bing gives them for one page at a time. */
async function queriesOfPages(run: CollectorRun, args: object, pages: readonly Week[]) {
  const clicks = new Map<string, number>();
  for (const { page, ...week } of pages) {
    if (page !== null && isAddress(page)) clicks.set(page, (clicks.get(page) ?? 0) + week.clicks);
  }
  const wanted = [...clicks].sort(([a, one], [b, other]) => other - one || (a < b ? -1 : 1));
  const weeks: Week[] = [];
  const isWhole = await untilSlowed(run, wanted.slice(0, mostPages), async ([page]) => {
    weeks.push(...(await run.ask('page_queries', { ...args, page }, weeksShape)));
  });
  return { weeks, isPart: !isWhole || wanted.length > mostPages };
}

/**
 * Whether Bing has the pages that are new or changed, those that it did not have, and those with an open finding, in
 * this order. One that Bing refused comes last.
 */
async function inspect(run: CollectorRun): Promise<IndexState[]> {
  const { ctx, org_id, product_id, source, days } = run;
  const site = source.target;
  const pages = await ctx.inOrg(org_id, async ({ trx }) => {
    const { rows } = await sql<{ url: string; changed_at: Date; has_finding: boolean }>`
      select p.url, greatest(p.created_at, p.content_changed_at) as changed_at,
        exists (select from audit_findings f where f.org_id = p.org_id and f.page_id = p.id
          and f.state in ('open', 'task_queued')) as has_finding
      from site_pages p where p.org_id = ${org_id} and p.product_id = ${product_id} and p.state <> 'retired'
      order by p.created_at desc, p.id`.execute(trx);
    return rows.filter(({ url }) => isOfProperty(site, url));
  });
  const known = new Map(indexOf(source.settings).map((state) => [state.url, state]));
  const now = ctx.clock.now().getTime();
  const turnOf = ({ url, changed_at, has_finding }: (typeof pages)[number]): number | null => {
    const state = known.get(url);
    if (state === undefined) return 1;
    const isChanged = changed_at > new Date(state.read_at);
    const isWaiting = !state.has_page && now - changed_at.getTime() < daysToBeIndexed * dayMs;
    const isOfToday = localTime(new Date(state.read_at), zone).date === days.to;
    if (!isChanged && (isOfToday || (!isWaiting && !has_finding))) return null;
    if (state.has_page === null) return 5;
    return isChanged ? 2 : isWaiting ? 3 : 4;
  };
  const due = pages
    .flatMap((page) => {
      const turn = turnOf(page);
      return turn === null ? [] : [{ url: page.url, turn }];
    })
    .sort((a, b) => a.turn - b.turn);
  const found: IndexState[] = [];
  const read_at = () => ctx.clock.now().toISOString();
  await untilSlowed(
    run,
    due.slice(0, mostInspected).map(({ url }) => url),
    async (url) => {
      const { has_page, http_status, last_crawled_at } = await run.ask('url_info', { site, url }, infoShape);
      found.push({ url, has_page, http_status, last_crawled_at, read_at: read_at() });
    },
    (url) => {
      found.push({ url, has_page: null, http_status: null, last_crawled_at: null, read_at: read_at() });
    },
  );
  return found;
}

/** Links on the sites of others, to the pages that have the most of them. */
async function linksOf(run: CollectorRun): Promise<EarnedLink[]> {
  const site = run.source.target;
  const linked: { url: string; links: number }[] = [];
  await untilSlowed(run, [site], async () => {
    const { items } = await run.ask('linked_pages', { site }, linkedShape);
    linked.push(...items.filter(({ url }) => isAddress(url)).sort((a, b) => b.links - a.links));
  });
  const { ctx, org_id, product_id } = run;
  const isOwn = await ctx.inOrg(org_id, (call) => ownSites(call, product_id, site));
  const found = new Map<string, EarnedLink>();
  await untilSlowed(run, linked.slice(0, mostLinked), async ({ url }) => {
    const { items } = await run.ask('links_to', { site, url, most_pages: mostPagesOfLinks }, linksShape);
    for (const { from_url } of items) {
      if (!isAddress(from_url) || isOwn(from_url)) continue;
      if (Buffer.byteLength(from_url + url) > 2_400) continue;
      found.set(`${from_url} ${url}`, { from_url, to_url: url });
    }
  });
  return [...found.values()];
}

const dayMs = 24 * 3_600_000;

/** A link that is known stays as it is, with the task that earned it, and was seen once more. */
async function keepLinks(
  { trx, orgId, clock }: PortCall<Trx>,
  productId: string,
  links: readonly EarnedLink[],
): Promise<void> {
  if (links.length === 0) return;
  const now = clock.now();
  await sql`
    insert into earned_links (org_id, product_id, from_url, to_url, linked, first_seen, last_seen, found_by)
    select ${orgId}, ${productId}, l.from_url, l.to_url, true, ${now}, ${now}, 'bing_webmaster'
    from jsonb_to_recordset(${JSON.stringify(links)}::jsonb) as l(from_url text, to_url text)
    on conflict (org_id, product_id, from_url, to_url)
    do update set linked = true, last_seen = excluded.last_seen`.execute(trx);
}

const byDate = <Row extends { readonly date: string }>(rows: readonly Row[]): Map<string, Row[]> => {
  const found = new Map<string, Row[]>();
  for (const row of rows) found.set(row.date, [...(found.get(row.date) ?? []), row]);
  return found;
};

type CrawlIssue = z.infer<typeof issuesShape>[number];

/** Bounded, deterministic summary of Bing `GetCrawlIssues` sorted by `in_links` descending. */
function summarizeCrawlIssues(issues: readonly CrawlIssue[]): CrawlIssue[] {
  const cleaned: CrawlIssue[] = [];
  for (const item of issues) {
    if (!isAddress(item.url) || !Number.isFinite(item.http_status) || !Number.isFinite(item.in_links)) {
      continue;
    }
    const parsed = new URL(item.url);
    parsed.username = '';
    parsed.password = '';
    parsed.search = '';
    parsed.hash = '';
    const labels = [
      ...new Set(
        item.issues
          .map((label) => label.trim().slice(0, maxIssueLabelLength))
          .filter((label) => label.length > 0),
      ),
    ].slice(0, mostIssueLabels);
    cleaned.push({
      url: parsed.href,
      http_status: Math.trunc(item.http_status),
      issues: labels,
      in_links: Math.max(0, Math.trunc(item.in_links)),
    });
  }
  return cleaned
    .sort((a, b) => b.in_links - a.in_links || a.url.localeCompare(b.url))
    .slice(0, mostCrawlIssues);
}

const points = ({ totals }: Answer, { days: { to } }: CollectorRun): Point[] =>
  totals.flatMap(({ date: day, clicks, impressions }, raw_row) => {
    const about = { day, raw_row, provisional: day > addDays(to, -settlesAfter) };
    return [
      { metric: 'bing.clicks', value: clicks, ...about },
      { metric: 'bing.impressions', value: impressions, ...about },
    ];
  });

export default collectNumbers<Answer>({
  kind,
  zone,
  async read(run) {
    const { from, to } = run.days;
    const { target: site } = run.source;
    const history = await historyOf(run, site);
    const args = { site, ...(from === null || history.is_first ? {} : { from }), to };
    const totals = await run.ask('daily_totals', args, totalsShape);
    const queries = await run.ask('queries', args, weeksShape);
    const pages = await run.ask('pages', args, weeksShape);
    const crawl = await run.ask('crawl_stats', args, crawlShape);
    const issues = await run.ask('crawl_issues', { site }, issuesShape);
    const both = await queriesOfPages(run, args, pages);
    return {
      totals,
      parts: [
        { breakdown: ['query'], weeks: queries, isPart: false },
        { breakdown: ['page'], weeks: pages, isPart: false },
        { breakdown: ['query', 'page'], ...both },
      ],
      crawl,
      issues,
      index: await inspect(run),
      links: await linksOf(run),
      history,
      former: await run.ctx.inOrg(run.org_id, (call) => formerValues(call, run.product_id, history, values)),
    };
  },
  points: (answer, run) => withoutFormer(points(answer, run), answer.former),
  async also(call, answer, run) {
    const { totals, parts, crawl, issues, links, index, history, former } = answer;
    const { product_id, source, days } = run;
    const { to } = days;
    const run_id = await openRunOf(call, source.id);
    if (run_id === null) return;
    const of = (date: string) =>
      ({
        product_id,
        source: 'bing',
        date,
        search_type: 'web',
        scope: 'overall',
        data_state: date > addDays(to, -settlesAfter) ? 'fresh' : 'final',
        run_id,
      }) as const;
    for (const { date, clicks, impressions } of totals) {
      await putRows(call, of(date), [], [totalRow({ clicks, impressions, position: null })]);
    }
    for (const { breakdown, weeks, isPart } of parts) {
      for (const [date, rows] of byDate(weeks)) {
        const kept: SearchRow[] = rows.map((row) => ({ ...row, country: null, device: null }));
        await putRows(call, of(date), breakdown, kept, { isPart });
      }
      await putQueries(
        call,
        product_id,
        'bing',
        weeks.flatMap(({ query }) => query ?? []),
      );
    }
    await keepLinks(call, product_id, links);
    const newest = [...crawl].sort((a, b) => (a.date < b.date ? 1 : -1))[0] ?? null;
    const isCrawled = newest !== null || issues.length > 0 || history.is_first;
    const read = new Set(index.map(({ url }) => url));
    const before = indexOf(source.settings).filter(
      ({ url }) => !read.has(url) && isOfProperty(source.target, url),
    );
    await putSettings(call, source.id, {
      ...(isCrawled
        ? {
            crawl: {
              read_at: call.clock.now().toISOString(),
              newest,
              issues: issues.length,
              issue_items: summarizeCrawlIssues(issues),
            },
          }
        : {}),
      // Chapter 27 has no field for the state of a page in Bing's index. The newest answers are kept.
      index: [...index, ...before].sort((a, b) => (a.read_at < b.read_at ? 1 : -1)).slice(0, mostKept),
    });
    await endHistory(call, run, history, {
      kind,
      ...values,
      former,
      points: points(answer, run),
      rows: 'bing',
    });
  },
});
