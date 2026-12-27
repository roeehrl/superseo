/**
 * What Bing says of a site: the clicks and impressions of each day, the queries and pages of each week, the state of
 * its crawl, and the links it knows. Chapter 09 section 4, chapter 15 sections 4.2 and 7.1.
 *
 * The numbers come from the totals of the days alone. The rows by query and page are whole weeks and only the top
 * ones of each, so they never make a day. They stand in `search_rows` under the day that Bing gives the week.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import { isConnectorError } from '@superseo/connectors';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';
import { addDays } from '../api.ts';
import { type CollectorRun, collectNumbers } from '../collecting/index.ts';
import {
  type Dimension,
  openRunOf,
  putQueries,
  putRows,
  putSettings,
  type SearchRow,
  totalRow,
} from '../search_numbers_jobs/rows.ts';

/** Bing settles a day within three (chapter 15 section 7.1). */
const settlesAfter = 3;
/** One call for each: the pages whose queries are read, and the pages whose links are. Bing takes 60 a minute. */
const mostPages = 200;
const mostLinked = 50;
const mostPagesOfLinks = 5;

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
}

const isAddress = (text: string): boolean => /^https?:\/\//i.test(text) && URL.canParse(text);
const hostOf = (address: string): string => new URL(address).host.replace(/^www\./, '');

/**
 * Asks for one after the other until Bing wants to be left alone. What was read until then is kept: a run that began
 * again from its start would ask as often, and stop at the same place.
 */
async function untilSlowed<One>(run: CollectorRun, all: readonly One[], ask: (one: One) => Promise<void>) {
  for (const [n, one] of all.entries()) {
    try {
      await ask(one);
    } catch (error) {
      if (!isConnectorError(error, 'rate_limited')) throw error;
      run.ctx.log.warn({ asked: n, left: all.length - n }, 'Bing takes no more calls now');
      return false;
    }
  }
  return true;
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

/** Links on the sites of others, to the pages that have the most of them. */
async function linksOf(run: CollectorRun): Promise<EarnedLink[]> {
  const site = run.source.target;
  const linked: { url: string; links: number }[] = [];
  await untilSlowed(run, [site], async () => {
    const { items } = await run.ask('linked_pages', { site }, linkedShape);
    linked.push(...items.filter(({ url }) => isAddress(url)).sort((a, b) => b.links - a.links));
  });
  const found = new Map<string, EarnedLink>();
  await untilSlowed(run, linked.slice(0, mostLinked), async ({ url }) => {
    const { items } = await run.ask('links_to', { site, url, most_pages: mostPagesOfLinks }, linksShape);
    for (const { from_url } of items) {
      if (!isAddress(from_url) || hostOf(from_url) === hostOf(url)) continue;
      if (Buffer.byteLength(from_url + url) > 2_400) continue;
      found.set(`${from_url} ${url}`, { from_url, to_url: url });
    }
  });
  return [...found.values()];
}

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

export default collectNumbers<Answer>({
  kind: 'collect.bing_webmaster',
  zone: 'America/Los_Angeles',
  async read(run) {
    const { from, to } = run.days;
    const args = { site: run.source.target, ...(from === null ? {} : { from }), to };
    const totals = await run.ask('daily_totals', args, totalsShape);
    const queries = await run.ask('queries', args, weeksShape);
    const pages = await run.ask('pages', args, weeksShape);
    const crawl = await run.ask('crawl_stats', args, crawlShape);
    const issues = await run.ask('crawl_issues', { site: run.source.target }, issuesShape);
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
      links: await linksOf(run),
    };
  },
  points: ({ totals }, { days: { to } }) =>
    totals.flatMap(({ date: day, clicks, impressions }, raw_row) => {
      const about = { day, raw_row, provisional: day > addDays(to, -settlesAfter) };
      return [
        { metric: 'bing.clicks', value: clicks, ...about },
        { metric: 'bing.impressions', value: impressions, ...about },
      ];
    }),
  async also(call, { totals, parts, crawl, issues, links }, { product_id, source, days: { to } }) {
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
    if (newest === null && issues.length === 0) return;
    await putSettings(call, source.id, {
      crawl: { read_at: call.clock.now().toISOString(), newest, issues: issues.length },
    });
  },
});
