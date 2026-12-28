/** Groups of queries that want the same thing, with their page, their numbers and their queries. Chapter 09 section 3. */
import { refuse } from '@superseo/api-contract/ops';
import type { QueryIntent, SearchNumbers } from '@superseo/api-contract/ops/main/metric';
import type { QueryGroups } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { citesOwnPage } from '../samples/own-pages.ts';
import { groupBy } from './groups.ts';
import { keyed, numbersOfKeys, type Reading, summed, tellQueries, totalOf } from './search.ts';

export type QueryGroup = Selectable<QueryGroups>;

export async function findQueryGroup(ctx: ReadContext, id: string, lock = false): Promise<QueryGroup> {
  let query = ctx.trx
    .selectFrom('query_groups')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id);
  if (lock) query = query.forUpdate();
  const group = await query.executeTakeFirst();
  if (group === undefined) throw refuse.notFound('query group');
  ctx.inScope(group.product_id);
  return group;
}

export interface GroupFilter {
  readonly group_id?: string | undefined;
  readonly intents?: readonly string[] | undefined;
  readonly branded?: boolean | undefined;
  readonly has_page?: boolean | undefined;
}
/** The clicks and the id of the last group of a page. */
export type GroupPlace = readonly [clicks: number, id: string];

/** The groups with the most clicks in the window first, with one more than `limit`. */
export async function groupsByClicks(
  ctx: ReadContext,
  reading: Reading,
  filter: GroupFilter,
  { after, limit }: { after: GroupPlace | undefined; limit: number },
): Promise<(QueryGroup & { clicks: number })[]> {
  const { group_id, intents, branded, has_page } = filter;
  const numbers =
    reading.window === null
      ? sql`select null::text as key, 0::bigint as clicks where false`
      : summed(keyed(ctx, reading, reading.window, 'group', {}));
  const clicks = sql<string>`coalesce(n.clicks, 0)`;
  const rows = await ctx.trx
    .selectFrom('query_groups as g')
    .leftJoin(sql<{ key: string; clicks: string }>`(${numbers})`.as('n'), (join) =>
      join.on(sql<boolean>`n.key = g.id::text`),
    )
    .selectAll('g')
    .select(clicks.as('clicks'))
    .where('g.org_id', '=', ctx.orgId)
    .where('g.product_id', '=', reading.product_id)
    .$if(group_id !== undefined, (query) => query.where('g.id', '=', group_id ?? ''))
    .$if(intents !== undefined, (query) => query.where('g.intent', 'in', [...(intents ?? [])]))
    .$if(branded !== undefined, (query) => query.where('g.branded', '=', branded ?? false))
    .$if(has_page !== undefined, (query) => query.where('g.page_id', has_page ? 'is not' : 'is', null))
    .$if(after !== undefined, (query) =>
      query.where(sql<boolean>`(${clicks}, g.id) < (${after?.[0]}::bigint, ${after?.[1]}::uuid)`),
    )
    .orderBy(clicks, 'desc')
    .orderBy('g.id', 'desc')
    .limit(limit + 1)
    .execute();
  return rows.map((row) => ({ ...row, clicks: Number(row.clicks) }));
}

interface TopQuery {
  readonly id: string | null;
  readonly text: string;
  readonly group_id: string | null;
  /** How many queries the group has. */
  readonly all_of_group: string;
  readonly rank: string;
}

/** The queries of some groups and of none, those with the most clicks first in each. */
async function topQueries(
  ctx: ReadContext,
  reading: Reading,
  groupIds: readonly string[],
  top: number,
): Promise<TopQuery[]> {
  const numbers =
    reading.window === null
      ? sql`select null::text as key, 0::bigint as clicks, 0::bigint as impressions where false`
      : summed(keyed(ctx, reading, reading.window, 'query', {}));
  const { rows } = await sql<TopQuery>`
    select id, text, group_id, all_of_group, rank from (
      select q.id, coalesce(q.text, n.key) as text, q.group_id, count(*) over (partition by q.group_id) as all_of_group,
        row_number() over (partition by q.group_id order by coalesce(n.clicks, 0) desc,
          coalesce(n.impressions, 0) desc, coalesce(q.text, n.key)) as rank
      from (select id, text, group_id from search_queries
          where org_id = ${ctx.orgId} and product_id = ${reading.product_id}) q
        full join (${numbers}) n on n.key = q.text) a
    where (group_id is null or group_id = any(${[...groupIds]}::uuid[])) and rank <= greatest(${top}::integer, 1)
    order by group_id, rank`.execute(ctx.trx);
  return rows;
}

interface PageRead {
  readonly text: string;
  readonly read_at: Date;
  readonly in_top10: boolean | null;
  readonly position: number | null;
  readonly ai_overview_shown: boolean | null;
  readonly ai_overview_cites_us: boolean | null;
}

/** The newest reading of the results page of each query that is tracked. */
async function resultsPages(
  ctx: ReadContext,
  { product_id, engine }: Reading,
  queries: readonly string[],
): Promise<ReadonlyMap<string, Omit<PageRead, 'text'>>> {
  if (queries.length === 0) return new Map();
  const { rows } = await sql<PageRead>`
    select distinct on (t.text) t.text, coalesce(s.asked_at, s.sampled_at) as read_at, s.in_top10,
      s.position, s.ai_overview_shown,
      case when s.ai_overview_shown and exists (select from answer_citations a
          where a.org_id = s.org_id and a.sample_id = s.id and a.sampled_at = s.sampled_at)
        then ${citesOwnPage} end as ai_overview_cites_us
    from tracked_queries t join samples s on s.org_id = t.org_id and s.tracked_query_id = t.id
    where t.org_id = ${ctx.orgId} and t.product_id = ${product_id} and t.engine = ${engine}
      and t.state = 'active' and t.text = any(${[...queries]}::text[])
      and s.kind = 'web_rank' and s.state = 'ok'
    order by t.text, s.sampled_at desc, s.id desc`.execute(ctx.trx);
  return new Map(rows.map(({ text, ...row }) => [text, row]));
}

/**
 * Groups of one product as the lists show them, and the queries that are in none. The words of the queries go to
 * `outside`, in one block whose lines are numbered through all of them.
 */
export async function showQueryGroups(
  ctx: ReadContext,
  reading: Reading,
  groups: readonly QueryGroup[],
  { top, with_ungrouped }: { readonly top: number; readonly with_ungrouped: boolean },
) {
  const ids = groups.map(({ id }) => id);
  const keys = with_ungrouped ? [...ids, null] : ids;
  const now = await numbersOfKeys(ctx, reading, reading.window, 'group', keys);
  const before = await numbersOfKeys(ctx, reading, reading.compared_window, 'group', ids);
  const totals = await totalOf(ctx, reading, reading.window);
  const byGroup = groupBy(await topQueries(ctx, reading, ids, top), ({ group_id }) => group_id ?? '');
  const pageIds = groups.flatMap(({ page_id }) => page_id ?? []);
  const pages =
    pageIds.length === 0
      ? []
      : await ctx.trx
          .selectFrom('site_pages')
          .select(['id', 'url', 'title'])
          .where('org_id', '=', ctx.orgId)
          .where('id', 'in', pageIds)
          .execute();
  const listed = keys.flatMap((key) =>
    (byGroup.get(key ?? '') ?? []).filter(({ rank }) => Number(rank) <= top).map((query) => query),
  );
  const texts = listed.map(({ text }) => text);
  const ofQuery = await numbersOfKeys(ctx, reading, reading.window, 'query', texts);
  const read = await resultsPages(ctx, reading, texts);
  tellQueries(ctx, reading, texts);

  const queriesOf = (key: string | null) =>
    listed.flatMap((query, n) =>
      query.group_id === key
        ? {
            id: query.id,
            outside_line: n + 1,
            numbers: ofQuery.get(query.text) ?? null,
            results_page: read.get(query.text) ?? null,
          }
        : [],
    );
  const countOf = (key: string | null) => Number(byGroup.get(key ?? '')?.[0]?.all_of_group ?? 0);
  const shareOf = (numbers: SearchNumbers | undefined) =>
    totals === null || totals.clicks === 0 ? null : (numbers?.clicks ?? 0) / totals.clicks;
  return {
    totals,
    items: groups.map((group) => ({
      id: group.id,
      product_id: group.product_id,
      label: group.label,
      intent: group.intent as QueryIntent,
      branded: group.branded,
      page: pages.find(({ id }) => id === group.page_id) ?? null,
      queries: countOf(group.id),
      numbers: now.get(group.id) ?? null,
      previous: before.get(group.id) ?? null,
      share_of_clicks: shareOf(now.get(group.id)),
      top_queries: queriesOf(group.id),
    })),
    ungrouped: { queries: countOf(null), numbers: now.get('') ?? null, top_queries: queriesOf(null) },
  };
}
