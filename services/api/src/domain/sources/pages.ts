/**
 * The pages of a product's site with what search engines counted for them. Chapter 09 sections 3 and 7,
 * chapter 18a section 10.1.
 */
import type { SitePageState } from '@superseo/api-contract/manifest/machines/site_page';
import type { PageKind, SearchWindow } from '@superseo/api-contract/ops/main/source';
import type { SitePages, Trx } from '@superseo/db';
import { type RawBuilder, type Selectable, sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { everFailedInSql, hasSourceInSql } from './audits.ts';

export type SitePage = Selectable<SitePages>;

/** Whole weeks where a window is short, so that weekdays line up. A month is 30.4 days. */
const lengthInDays: Readonly<Record<SearchWindow, number>> = {
  '28d': 28,
  prev: 28,
  '6w': 42,
  '3m': 91,
  '16m': 487,
};

const dayMs = 86_400_000;
export const addDays = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * dayMs).toISOString().slice(0, 10);

export interface Days {
  readonly from: string;
  readonly to: string;
}
export interface PageWindow extends Days {
  readonly source: string;
  readonly previous_from: string;
  readonly previous_to: string;
}

/**
 * The days of the window, which end on the last final day of Google's count, or of Bing's for a product that
 * has only Bing. Null while neither has a final day.
 */
export async function windowOf(
  trx: Trx,
  { orgId, productId }: { orgId: string; productId: string },
  window: SearchWindow,
): Promise<PageWindow | null> {
  const newest = await trx
    .selectFrom('search_rows')
    .select((eb) => ['source', eb.fn.max('date').as('to')])
    .where('org_id', '=', orgId)
    .where('product_id', '=', productId)
    .where('data_state', '=', 'final')
    .where('search_type', '=', 'web')
    .where('scope', '=', 'overall')
    .groupBy('source')
    .execute();
  const last = newest.find(({ source }) => source === 'search_console') ?? newest[0];
  if (last === undefined) return null;
  const days = lengthInDays[window];
  const to = window === 'prev' ? addDays(last.to, -days) : last.to;
  return {
    source: last.source,
    from: addDays(to, 1 - days),
    to,
    previous_from: addDays(to, 1 - 2 * days),
    previous_to: addDays(to, -days),
  };
}

export const showWindow = (window: PageWindow | null) => {
  if (window === null) return null;
  const { source: _, ...days } = window;
  return days;
};

/** Below this many impressions a rate and a position say nothing (09 section 7). */
export const enoughImpressions = 100;

interface Counted {
  readonly clicks: string | number;
  readonly impressions: string | number;
  /** The positions, each times its impressions, and those impressions. */
  readonly weighted: string | number | null;
  readonly positioned: string | number;
}

export function showNumbers(counted: Counted | undefined) {
  if (counted === undefined) return null;
  const clicks = Number(counted.clicks);
  const impressions = Number(counted.impressions);
  const positioned = Number(counted.positioned);
  const isEnough = impressions >= enoughImpressions;
  return {
    clicks,
    impressions,
    click_rate: isEnough ? clicks / impressions : null,
    position:
      isEnough && positioned > 0 && counted.weighted !== null ? Number(counted.weighted) / positioned : null,
  };
}

/** The rows of whole pages. Rows that are grouped by query leave out what Google does not show. */
export const wholePages = (
  { orgId, productId }: { orgId: string; productId: string },
  source: string,
  { from, to }: Days,
  scope: 'overall' | 'generative_ai' = 'overall',
): RawBuilder<boolean> => sql<boolean>`
  org_id = ${orgId} and product_id = ${productId} and source = ${source}
  and day_starts_at >= ${`${from}T00:00:00Z`}::timestamptz and day_starts_at <= ${`${to}T00:00:00Z`}::timestamptz
  and search_type = 'web' and scope = ${scope} and page is not null and country is null and device is null`;

const sums = sql`sum(clicks) as clicks, sum(impressions) as impressions, sum(position * impressions) as weighted,
  coalesce(sum(impressions) filter (where position is not null), 0) as positioned`;

export async function numbersOf(
  trx: Trx,
  of: { orgId: string; productId: string },
  source: string,
  days: Days,
  urls: readonly string[],
): Promise<Map<string, Counted>> {
  const { rows } = await sql<Counted & { page: string }>`
    select page, ${sums} from search_rows
    where ${wholePages(of, source, days)} and query is null and page = any(${[...urls]}::text[])
    group by page`.execute(trx);
  return new Map(rows.map((row) => [row.page, row]));
}

/**
 * Whether a placement `p` with its draft version `v` changed the page `s`: a file of its change set is the page's
 * own or makes its address, it stands at the address, or its task fixes a finding on the page.
 */
export const changesPageInSql = sql<boolean>`(p.url = s.url
  or v.change_set @> jsonb_build_array(jsonb_build_object('path', s.repo_path))
  or v.change_set @> jsonb_build_array(jsonb_build_object('url', rtrim(s.url, '/')))
  or v.change_set @> jsonb_build_array(jsonb_build_object('url', rtrim(s.url, '/') || '/'))
  or p.task_id in (select f.task_id from audit_findings f
    where f.org_id = s.org_id and f.page_id = s.id and f.task_id is not null))`;

interface PagePull {
  readonly page_id: string;
  readonly placement_id: string;
  readonly number: number;
  readonly state: 'open' | 'merged' | 'closed';
  readonly url: string;
}

/** The newest pull request that changed each page. */
async function pullsOf(trx: Trx, orgId: string, pageIds: readonly string[]): Promise<Map<string, PagePull>> {
  const { rows } = await sql<PagePull>`
    select distinct on (s.id) s.id as page_id, p.id as placement_id, p.pr_number as number,
      coalesce(p.pr_state, 'open') as state, p.url
    from site_pages s
      join placements p on p.org_id = s.org_id and p.product_id = s.product_id and p.pr_number is not null
      left join draft_versions v on v.org_id = p.org_id and v.id = p.draft_version_id
    where s.org_id = ${orgId} and s.id = any(${[...pageIds]}::uuid[]) and ${changesPageInSql}
    order by s.id, p.posted_at desc, p.id desc`.execute(trx);
  return new Map(rows.map((row) => [row.page_id, row]));
}

/** What the list is asked for. */
export interface PageFilter {
  readonly productId: string;
  readonly kinds?: readonly string[] | undefined;
  readonly states?: readonly string[] | undefined;
  readonly pageSetId?: string | undefined;
  readonly queryGroupId?: string | undefined;
  readonly leftAlone?: boolean | undefined;
}
export interface PagePlace {
  readonly clicks: number;
  readonly id: string;
}

/** The clicks of each page in the window, as the table `n`. */
const clicksOf = (orgId: string, productId: string, window: PageWindow | null) =>
  window === null
    ? sql`select null::text as page, 0::bigint as clicks where false`
    : sql`select page, sum(clicks)::bigint as clicks from search_rows
        where ${wholePages({ orgId, productId }, window.source, window)} and query is null group by page`;

const pagesOf = (trx: Trx, orgId: string, filter: PageFilter, window: PageWindow | null) => {
  const { productId, kinds, states, pageSetId, queryGroupId, leftAlone } = filter;
  return trx
    .selectFrom('site_pages as p')
    .leftJoin(
      sql<{ page: string; clicks: number }>`(${clicksOf(orgId, productId, window)})`.as('n'),
      (join) => join.onRef('n.page', '=', 'p.url'),
    )
    .where('p.org_id', '=', orgId)
    .where('p.product_id', '=', productId)
    .$if(kinds !== undefined, (query) => query.where('p.kind', 'in', kinds ?? []))
    .$if(states !== undefined, (query) => query.where('p.state', 'in', states ?? []))
    .$if(pageSetId !== undefined, (query) => query.where('p.page_set_id', '=', pageSetId ?? null))
    .$if(queryGroupId !== undefined, (query) => query.where('p.query_group_id', '=', queryGroupId ?? null))
    .$if(leftAlone !== undefined, (query) => query.where('p.left_alone', '=', leftAlone ?? false));
};

/** What the filter holds in all, whatever part of it one answer shows. */
export async function pageTotals(
  trx: Trx,
  orgId: string,
  filter: PageFilter,
  window: PageWindow | null,
): Promise<{ pages: number; indexed: number; clicks: number | null }> {
  const all = await pagesOf(trx, orgId, filter, window)
    .select((eb) => [
      eb.fn.countAll<string>().as('pages'),
      eb.fn.countAll<string>().filterWhere(indexedInSql).as('indexed'),
      sql<string>`coalesce(sum(n.clicks), 0)`.as('clicks'),
    ])
    .executeTakeFirstOrThrow();
  return {
    pages: Number(all.pages),
    indexed: Number(all.indexed),
    clicks: window === null ? null : Number(all.clicks),
  };
}

/** The pages by their clicks in the window, and then by their ids. */
export async function pagesByClicks(
  trx: Trx,
  orgId: string,
  filter: PageFilter,
  window: PageWindow | null,
  { after, limit }: { after: PagePlace | undefined; limit: number },
): Promise<(SitePage & { clicks: number })[]> {
  const rows = await pagesOf(trx, orgId, filter, window)
    .selectAll('p')
    .select(sql<string>`coalesce(n.clicks, 0)`.as('clicks'))
    .$if(after !== undefined, (query) =>
      query.where(
        sql<boolean>`(coalesce(n.clicks, 0), p.id) < (${after?.clicks ?? 0}::bigint, ${after?.id}::uuid)`,
      ),
    )
    .orderBy(sql`coalesce(n.clicks, 0)`, 'desc')
    .orderBy('p.id', 'desc')
    .limit(limit)
    .execute();
  return rows.map((row) => ({ ...row, clicks: Number(row.clicks) }));
}

/** Google says "Submitted and indexed" or "Indexed, not submitted in sitemap", and else why not. */
const saysIndexed = /^(?:submitted and )?indexed\b/i;
export const isIndexed = (state: string): boolean => saysIndexed.test(state);
/** The same in the database. */
export const indexedInSql = sql<boolean>`index_state ~* '^(submitted and )?indexed'`;

/** Pages of one product, each with its numbers in the window and in the one before. */
export async function showPages(ctx: ReadContext, pages: readonly SitePage[], window: PageWindow | null) {
  const [first] = pages;
  if (first === undefined) return [];
  const of = { orgId: ctx.orgId, productId: first.product_id };
  const ids = pages.map(({ id }) => id);
  const urls = pages.map(({ url }) => url);
  const now = window === null ? new Map() : await numbersOf(ctx.trx, of, window.source, window, urls);
  const before =
    window === null
      ? new Map()
      : await numbersOf(
          ctx.trx,
          of,
          window.source,
          { from: window.previous_from, to: window.previous_to },
          urls,
        );
  const queries =
    window === null
      ? []
      : (
          await sql<{ page: string; queries: string }>`
            select page, count(distinct query) as queries from search_rows
            where ${wholePages(of, window.source, window)} and query is not null and impressions > 0
              and page = any(${urls}::text[])
            group by page`.execute(ctx.trx)
        ).rows;
  const findings = await ctx.trx
    .selectFrom('audit_findings')
    .select((eb) => ['page_id', eb.fn.countAll<number>().as('n')])
    .where('org_id', '=', ctx.orgId)
    .where('page_id', 'in', ids)
    .where('state', 'in', ['open', 'task_queued'])
    .where(everFailedInSql('audit_findings'))
    .where(hasSourceInSql('audit_findings'))
    .groupBy('page_id')
    .execute();
  const groupIds = [...new Set(pages.flatMap(({ query_group_id: id }) => (id === null ? [] : [id])))];
  const groups =
    groupIds.length === 0
      ? []
      : await ctx.trx
          .selectFrom('query_groups')
          .select(['id', 'label', 'page_id'])
          .where('org_id', '=', ctx.orgId)
          .where('id', 'in', groupIds)
          .execute();
  const groupOf = new Map(groups.map((group) => [group.id, group]));
  const findingsOn = new Map(findings.map((row) => [row.page_id, Number(row.n)]));
  const pullOn = await pullsOf(ctx.trx, ctx.orgId, ids);
  const queriesOn = new Map(queries.map((row) => [row.page, Number(row.queries)]));
  return pages.map((page) => {
    const group = page.query_group_id === null ? undefined : groupOf.get(page.query_group_id);
    const pull = pullOn.get(page.id);
    return {
      id: page.id,
      product_id: page.product_id,
      source_id: page.source_id,
      url: page.url,
      title: page.title,
      kind: page.kind as PageKind,
      state: page.state as SitePageState,
      state_reason: page.state_reason,
      left_alone: page.left_alone,
      language: page.language,
      repo_path: page.repo_path,
      page_set_id: page.page_set_id,
      query_group:
        group === undefined
          ? null
          : { id: group.id, label: group.label, is_the_answer: group.page_id === page.id },
      index: {
        state: page.index_state,
        is_indexed: page.index_state === null ? null : isIndexed(page.index_state),
        checked_at: page.index_checked_at,
        last_crawled_at: page.last_crawled_at,
        chosen_canonical_url: page.google_canonical_url,
      },
      canonical_url: page.canonical_url,
      content_changed_at: page.content_changed_at,
      last_fetched_at: page.last_fetched_at,
      open_findings: findingsOn.get(page.id) ?? 0,
      pull_request:
        pull === undefined
          ? null
          : { placement_id: pull.placement_id, number: pull.number, state: pull.state, url: pull.url },
      numbers: showNumbers(now.get(page.url)),
      previous_numbers: showNumbers(before.get(page.url)),
      queries: queriesOn.get(page.url) ?? 0,
    };
  });
}

/** The last six times 28 days of one page, the newest first. */
export async function sixWindows(ctx: ReadContext, page: SitePage, window: PageWindow | null) {
  if (window === null) return [];
  const last = await windowOf(ctx.trx, { orgId: ctx.orgId, productId: page.product_id }, '28d');
  if (last === null) return [];
  const days = { from: addDays(last.to, 1 - 6 * 28), to: last.to };
  const { rows } = await sql<Counted & { back: number }>`
    select (${last.to}::date - date) / 28 as back, ${sums} from search_rows
    where ${wholePages({ orgId: ctx.orgId, productId: page.product_id }, last.source, days)}
      and query is null and page = ${page.url}
    group by 1 order by 1`.execute(ctx.trx);
  return rows.flatMap((row) => {
    const numbers = showNumbers(row);
    const to = addDays(last.to, -28 * row.back);
    return numbers === null ? [] : [{ from: addDays(to, -27), to, numbers }];
  });
}

/** The queries of a group that this page was shown for, most clicks first. They are text from outside. */
export async function queriesOf(ctx: ReadContext, page: SitePage, window: PageWindow) {
  if (page.query_group_id === null) return [];
  const { rows } = await sql<{ query: string; clicks: string; impressions: string; fetched_at: Date }>`
    select r.query, sum(r.clicks) as clicks, sum(r.impressions) as impressions, max(r.fetched_at) as fetched_at
    from (select * from search_rows
      where ${wholePages({ orgId: ctx.orgId, productId: page.product_id }, window.source, window)}
        and query is not null and page = ${page.url}) r
    join search_queries q on q.org_id = r.org_id and q.product_id = r.product_id and q.text = r.query
    where q.group_id = ${page.query_group_id}
    group by r.query order by sum(r.clicks) desc, sum(r.impressions) desc, r.query limit 50`.execute(ctx.trx);
  return rows;
}
