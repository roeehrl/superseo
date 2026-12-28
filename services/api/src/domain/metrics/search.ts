/**
 * What a search engine counted, by date, query, group, page, country or device. Chapter 09 sections 3 and 7.
 *
 *   readingOf(ctx, productId, asked)   which engine counted, its days, and whether its source works
 *   totalOf(ctx, reading, days, ...)   the numbers of those days in one
 *   numbersBy(ctx, reading, asked)     the numbers of each key, a page at a time
 *
 * The totals of a day are `metric_snapshots`, read without a breakdown, so that they are those of the Numbers
 * screen. Every breakdown is `search_rows`. A day can be stored in several breakdowns there, and its rows are
 * taken from the narrowest one that has the dimensions that are asked for: added together they would count twice.
 */
import { refuse } from '@superseo/api-contract/ops';
import {
  type Days,
  daysSchema,
  type SearchDimension,
  type SearchEngine,
  type SearchNumbers,
} from '@superseo/api-contract/ops/main/metric';
import type { SearchWindow } from '@superseo/api-contract/ops/main/source';
import { type RawBuilder, sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { addDays, localTime } from '../release/zone.ts';
import { sourceName } from './catalog.ts';
import { breakBetween, marksIn } from './marks.ts';
import { isCurrent } from './rows.ts';
import { daysBefore, lastDays, lengthOf, timeZoneOf } from './window.ts';
import { sourcesOfProducts } from './world.ts';

/** As `source.page_list` counts them. A month is 30.4 days. */
const lengths: Readonly<Record<SearchWindow, number>> = {
  '28d': 28,
  prev: 28,
  '6w': 42,
  '3m': 91,
  '16m': 487,
};
/** Search Console keeps 16 months. */
const mostDays = 487;
/** Below this many impressions a rate and a position say nothing. 09 section 7. */
const enoughImpressions = 100;

interface EngineWords {
  /** `search_rows.source`. */
  readonly rows: string;
  /** `metric_sources.source`, which is also `metric_snapshots.source`. */
  readonly word: string;
  /** The keys of the totals of a day. */
  readonly overall: readonly [clicks: string, impressions: string, position: string | null];
  readonly generative_ai: readonly [clicks: string, impressions: string, position: string | null] | null;
}
const engines: Readonly<Record<SearchEngine, EngineWords>> = {
  google: {
    rows: 'search_console',
    word: 'search_console',
    overall: ['search.clicks', 'search.impressions', 'search.position'],
    generative_ai: ['search.ai_clicks', 'search.ai_impressions', null],
  },
  bing: {
    rows: 'bing',
    word: 'bing_webmaster',
    overall: ['bing.clicks', 'bing.impressions', null],
    generative_ai: null,
  },
};
const engineKeys = ['google', 'bing'] as const satisfies readonly SearchEngine[];

export interface SearchAsked {
  readonly window: string;
  readonly engine?: SearchEngine | undefined;
  readonly search_type?: string | undefined;
  readonly scope?: 'overall' | 'generative_ai' | undefined;
}

export interface Reading {
  readonly product_id: string;
  readonly engine: SearchEngine;
  readonly search_type: string;
  readonly scope: 'overall' | 'generative_ai';
  readonly state: 'ok' | 'late' | 'no_data' | 'turned_off' | 'not_connected';
  readonly window: Days | null;
  readonly previous_window: Days | null;
  /** `previous_window`, or null where its numbers may not stand beside those of the window. 15 section 5. */
  readonly compared_window: Days | null;
  /** The kind of the mark between them, or `no_earlier_data`. */
  readonly not_compared_because: string | null;
  readonly not_final: Days | null;
  readonly fetched_at: Date | null;
}

function twoDays(text: string): Days {
  const [from, to] = text.split('_');
  const days = daysSchema.safeParse({ from, to });
  if (!days.success) throw refuse.invalid('window', 'Give two days as 2026-12-15_2027-01-11.');
  if (days.data.from > days.data.to) throw refuse.invalid('window', 'The window ends before it begins.');
  if (lengthOf(days.data) > mostDays) throw refuse.invalid('window', `A window has up to ${mostDays} days.`);
  return days.data;
}

interface Newest {
  readonly source: string;
  readonly first_day: string;
  readonly last_final: string | null;
  readonly fetched_at: Date;
}

/** The words that a mark names these numbers by: those of this engine and of this scope, and no others. */
export function markedOf({ engine, scope, product_id }: Pick<Reading, 'engine' | 'scope' | 'product_id'>) {
  const { word } = engines[engine];
  const keys = (engines[engine][scope] ?? []).flatMap((key) => key ?? []);
  const isGoogle = engine === 'google' && scope === 'overall';
  return {
    metric: keys[0] ?? '',
    surface: scope === 'generative_ai' ? 'answers' : 'search',
    product_id,
    words: [...keys, ...(isGoogle ? ['search.ctr'] : []), word],
  };
}

/**
 * Why the window before may not stand beside this one: a break or a gap lies between them, or the source has not
 * covered it whole. Two days of a source that has just begun are no 28 days.
 */
async function whyNotCompared(
  ctx: ReadContext,
  reading: Pick<Reading, 'engine' | 'scope' | 'product_id'>,
  window: Days,
  before: Days,
  firstDays: readonly string[],
): Promise<string | null> {
  const between = { from: before.from, to: window.to };
  const broken = breakBetween(await marksIn(ctx, between, reading.product_id), markedOf(reading), between);
  if (broken !== null) return broken;
  const first = [...firstDays].sort()[0];
  return first === undefined || first > before.from ? 'no_earlier_data' : null;
}

export async function readingOf(ctx: ReadContext, productId: string, asked: SearchAsked): Promise<Reading> {
  const { search_type = 'web', scope = 'overall' } = asked;
  const { rows: newest } = await sql<Newest>`
    select source, min(date)::text as first_day, (max(date) filter (where data_state = 'final'))::text as last_final,
      max(fetched_at) as fetched_at
    from search_rows where org_id = ${ctx.orgId} and product_id = ${productId}
      and search_type = ${search_type} and scope = ${scope} group by source`.execute(ctx.trx);
  const sources = await sourcesOfProducts(ctx, [productId]);
  const rowsOfEngine = (engine: SearchEngine) => newest.find(({ source }) => source === engines[engine].rows);
  const engine =
    asked.engine ??
    engineKeys.find((key) => rowsOfEngine(key)?.last_final != null) ??
    engineKeys.find((key) => sources.some(({ source }) => source === engines[key].word)) ??
    'google';
  const found = rowsOfEngine(engine);
  const states = sources.filter(({ source }) => source === engines[engine].word);
  const last = found?.last_final ?? null;
  const yesterday = addDays(localTime(ctx.now, await timeZoneOf(ctx)).date, -1);
  const length = lengths[asked.window as SearchWindow];
  const window =
    length === undefined
      ? twoDays(asked.window)
      : last === null
        ? null
        : lastDays(asked.window === 'prev' ? addDays(last, -length) : last, length);
  const previous_window = window === null ? null : daysBefore(window);
  const not_compared_because =
    window === null || previous_window === null
      ? null
      : await whyNotCompared(ctx, { engine, scope, product_id: productId }, window, previous_window, [
          ...(found === undefined ? [] : [found.first_day]),
          ...states.flatMap(({ covered_from }) => covered_from ?? []),
        ]);
  return {
    product_id: productId,
    engine,
    search_type,
    scope,
    state:
      states.length > 0 && states.every(({ is_on }) => !is_on)
        ? 'turned_off'
        : states.some(({ is_on, state }) => is_on && state !== 'ok')
          ? 'late'
          : found !== undefined
            ? 'ok'
            : states.length === 0
              ? 'not_connected'
              : 'no_data',
    window,
    previous_window,
    compared_window: not_compared_because === null ? previous_window : null,
    not_compared_because,
    not_final: last !== null && last < yesterday ? { from: addDays(last, 1), to: yesterday } : null,
    fetched_at: found?.fetched_at ?? null,
  };
}

/** A reading as every answer about search has it. */
export const showReading = (reading: Reading) => ({
  engine: reading.engine,
  source: sourceName(engines[reading.engine].word),
  state: reading.state,
  window: reading.window,
  previous_window: reading.previous_window,
  not_compared_because: reading.not_compared_because,
  not_final: reading.not_final,
  fetched_at: reading.fetched_at,
});

export interface SearchFilter {
  readonly query?: string | undefined;
  readonly group_id?: string | undefined;
  /** The address of a page. */
  readonly page?: string | undefined;
  readonly country?: string | undefined;
  readonly device?: string | undefined;
}
type Column = 'query' | 'page' | 'country' | 'device';

const isPlain = (filter: SearchFilter): boolean => Object.values(filter).every((one) => one === undefined);

/** The rows of the days, of one breakdown for each day, and of the filter. */
function rowsIn(
  ctx: ReadContext,
  { product_id, engine, search_type, scope }: Reading,
  { from, to }: Days,
  filter: SearchFilter,
  columns: readonly Column[],
): RawBuilder<unknown> {
  const { query, group_id, page, country, device } = filter;
  const needed = new Set<Column>(columns);
  if (query !== undefined || group_id !== undefined) needed.add('query');
  if (page !== undefined) needed.add('page');
  if (country !== undefined) needed.add('country');
  if (device !== undefined) needed.add('device');
  const has = [...needed].map((column) => sql` and s.${sql.ref(column)} is not null`);
  return sql`select r.* from (
      select s.*, dense_rank() over (partition by s.date
        order by num_nonnulls(s.query, s.page, s.country, s.device), s.query is not null, s.page is not null,
          s.country is not null) as breadth
      from search_rows s
      where s.org_id = ${ctx.orgId} and s.product_id = ${product_id} and s.source = ${engines[engine].rows}
        and s.day_starts_at >= ${`${from}T00:00:00Z`}::timestamptz
        and s.day_starts_at <= ${`${to}T00:00:00Z`}::timestamptz
        and s.search_type = ${search_type} and s.scope = ${scope}${sql.join(has, sql``)}) r
    where r.breadth = 1
      and (${query ?? null}::text is null or r.query = ${query ?? null})
      and (${page ?? null}::text is null or r.page = ${page ?? null})
      and (${country ?? null}::text is null or r.country = ${country ?? null})
      and (${device ?? null}::text is null or r.device = ${device ?? null})
      and (${group_id ?? null}::uuid is null or exists (select from search_queries q
        where q.org_id = r.org_id and q.product_id = r.product_id and q.text = r.query
          and q.group_id = ${group_id ?? null}::uuid))`;
}

/** The days in all: the stored totals, and for a day or a filter without one, the rows. */
function daysIn(ctx: ReadContext, reading: Reading, { from, to }: Days, filter: SearchFilter) {
  const rows = sql`select date, clicks, impressions, position, data_state = 'fresh' as fresh
    from (${rowsIn(ctx, reading, { from, to }, filter, [])}) o`;
  const { engine, scope, search_type, product_id } = reading;
  const keys = search_type === 'web' && isPlain(filter) ? engines[engine][scope] : null;
  if (keys === null) return rows;
  const [clicks, impressions, position] = keys;
  return sql`with t as materialized (
      select s.day as date, sum(s.value) filter (where s.metric_key = ${clicks}) as clicks,
        sum(s.value) filter (where s.metric_key = ${impressions}) as impressions,
        max(s.value) filter (where s.metric_key = ${position}) as position, bool_or(s.provisional) as fresh
      from metric_snapshots s
      where s.org_id = ${ctx.orgId} and s.product_id = ${product_id} and s.source = ${engines[engine].word}
        and s.metric_key in (${clicks}, ${impressions}, ${position}) and s.dimensions = '{}'::jsonb
        and s.day between ${from}::date and ${to}::date and ${isCurrent}
      group by s.day)
    select * from t where clicks is not null and impressions is not null
    union all
    select * from (${rows}) w where not exists (
      select from t where t.date = w.date and t.clicks is not null and t.impressions is not null)`;
}

interface Sums {
  readonly clicks: string | null;
  readonly impressions: string;
  /** The positions, each times its impressions, and those impressions. */
  readonly weighted: string | null;
  readonly positioned: string;
  readonly fresh: boolean;
}
const sums = sql`sum(clicks)::bigint as clicks, sum(impressions)::bigint as impressions,
  sum(position * impressions) as weighted,
  coalesce(sum(impressions) filter (where position is not null), 0)::bigint as positioned,
  bool_or(fresh) as fresh`;

export interface Counted {
  readonly numbers: SearchNumbers;
  readonly is_provisional: boolean;
}

function counted({ fresh, weighted, ...row }: Sums): Counted {
  const rawClicks = row.clicks === null ? null : Number(row.clicks);
  const clicks = rawClicks ?? 0;
  const impressions = Number(row.impressions);
  const positioned = Number(row.positioned);
  const isEnough = impressions >= enoughImpressions;
  return {
    numbers: {
      // `searchNumbersSchema.clicks` in api-contract is still non-nullable; preserve null click_rate until contract updates.
      clicks,
      impressions,
      click_rate: isEnough && rawClicks !== null ? rawClicks / impressions : null,
      position: isEnough && positioned > 0 && weighted !== null ? Number(weighted) / positioned : null,
    },
    is_provisional: fresh,
  };
}

/** The numbers of these days in one. Null: there is nothing for them. */
export async function totalOf(
  ctx: ReadContext,
  reading: Reading,
  days: Days | null,
  filter: SearchFilter = {},
): Promise<SearchNumbers | null> {
  if (days === null) return null;
  const { rows } = await sql<Sums>`
    select ${sums} from (${daysIn(ctx, reading, days, filter)}) d having count(*) > 0`.execute(ctx.trx);
  const [row] = rows;
  return row === undefined ? null : counted(row).numbers;
}

const columnOf: Readonly<Record<Exclude<SearchDimension, 'date'>, Column>> = {
  query: 'query',
  group: 'query',
  page: 'page',
  country: 'country',
  device: 'device',
};

/** One row for each day and key of a dimension, as `key`. That of a query in no group is null. */
export function keyed(
  ctx: ReadContext,
  reading: Reading,
  days: Days,
  by: SearchDimension,
  filter: SearchFilter,
): RawBuilder<unknown> {
  if (by === 'date') {
    return sql`select d.date::text as key, d.* from (${daysIn(ctx, reading, days, filter)}) d`;
  }
  const rows = rowsIn(ctx, reading, days, filter, [columnOf[by]]);
  if (by === 'group') {
    return sql`select q.group_id::text as key, k.clicks, k.impressions, k.position, k.data_state = 'fresh' as fresh
      from (${rows}) k left join search_queries q
        on q.org_id = k.org_id and q.product_id = k.product_id and q.text = k.query`;
  }
  return sql`select k.${sql.ref(columnOf[by])} as key, k.clicks, k.impressions, k.position,
    k.data_state = 'fresh' as fresh from (${rows}) k`;
}

/** The numbers of each key, as a table with the columns of `Sums` and `key`. */
export const summed = (rows: RawBuilder<unknown>): RawBuilder<unknown> =>
  sql`select key, ${sums} from (${rows}) c group by key`;

/** Where the page before ended: its clicks, its impressions and its key. */
export type SearchPlace = readonly [clicks: number, impressions: number, key: string];

export interface KeyRow extends Counted {
  readonly key: string | null;
}
export const placeOfKey = ({ key, numbers }: KeyRow): SearchPlace => [
  numbers.clicks,
  numbers.impressions,
  key ?? '',
];

/** The keys of a dimension with one more than `limit`: dates in their order, and others by their clicks. */
export async function numbersBy(
  ctx: ReadContext,
  reading: Reading,
  asked: {
    readonly days: Days;
    readonly by: SearchDimension;
    readonly filter: SearchFilter;
    readonly after?: SearchPlace | undefined;
    readonly limit: number;
  },
): Promise<KeyRow[]> {
  const { days, by, filter, after, limit } = asked;
  const isDate = by === 'date';
  const key = sql`coalesce(key, '') collate "C"`;
  const [clicks, impressions, last] = after ?? [0, 0, ''];
  const isNext =
    after === undefined
      ? sql`true`
      : isDate
        ? sql`${key} > ${last}`
        : sql`((clicks, impressions) < (${clicks}::bigint, ${impressions}::bigint)
            or (clicks = ${clicks} and impressions = ${impressions} and ${key} > ${last}))`;
  const { rows } = await sql<Sums & { key: string | null }>`
    select * from (${summed(keyed(ctx, reading, days, by, filter))}) n where ${isNext}
    order by ${isDate ? sql`${key}` : sql`clicks desc, impressions desc, ${key}`}
    limit ${limit + 1}`.execute(ctx.trx);
  return rows.map(({ key: one, ...row }) => ({ key: one, ...counted(row) }));
}

/** The numbers of some keys. The queries in no group have the key ''. */
export async function numbersOfKeys(
  ctx: ReadContext,
  reading: Reading,
  days: Days | null,
  by: SearchDimension,
  keys: readonly (string | null)[],
  filter: SearchFilter = {},
): Promise<ReadonlyMap<string, SearchNumbers>> {
  if (days === null || keys.length === 0) return new Map();
  const { rows } = await sql<Sums & { key: string | null }>`
    select * from (${summed(keyed(ctx, reading, days, by, filter))}) n
    where coalesce(key, '') = any(${keys.map((key) => key ?? '')}::text[])`.execute(ctx.trx);
  return new Map(rows.map(({ key, ...row }) => [key ?? '', counted(row).numbers]));
}

/** The second page of results ends here: 09 section 7 counts the queries whose place is above it. */
const topPlaces = 20;

/**
 * How many queries the engine named in the whole window, and how many of them stood in the top 20 on average,
 * whatever page of the report is read. Null where no query is ever named, as in the AI features.
 */
export async function countQueries(ctx: ReadContext, reading: Reading, filter: SearchFilter = {}) {
  const { window, scope } = reading;
  if (window === null || scope === 'generative_ai') return null;
  const { rows } = await sql<{ shown: number; placed: number; in_top20: number }>`
    select count(*)::integer as shown, count(*) filter (where positioned > 0)::integer as placed,
      count(*) filter (where positioned > 0 and weighted / positioned <= ${topPlaces})::integer as in_top20
    from (${summed(keyed(ctx, reading, window, 'query', filter))}) q where impressions > 0`.execute(ctx.trx);
  const { shown = 0, placed = 0, in_top20 = 0 } = rows[0] ?? {};
  return { shown, in_top20: shown > 0 && placed === 0 ? null : in_top20 };
}

/** What the engine counted and gives no query for: the difference between the total and the queries. */
export async function notReported(ctx: ReadContext, reading: Reading, filter: SearchFilter = {}) {
  const { window } = reading;
  if (window === null) return null;
  const total = await totalOf(ctx, reading, window, filter);
  if (total === null) return null;
  const { rows } = await sql<{ clicks: string; impressions: string }>`
    select coalesce(sum(clicks), 0)::bigint as clicks, coalesce(sum(impressions), 0)::bigint as impressions
    from (${keyed(ctx, reading, window, 'query', filter)}) k`.execute(ctx.trx);
  const clicks = Math.max(0, total.clicks - Number(rows[0]?.clicks ?? 0));
  return {
    clicks,
    impressions: Math.max(0, total.impressions - Number(rows[0]?.impressions ?? 0)),
    share_of_clicks: total.clicks === 0 ? null : clicks / total.clicks,
  };
}

/** Queries are typed by strangers. They stand in one block, each in a line with its number. */
export function tellQueries(ctx: ReadContext, reading: Reading, queries: readonly string[]): void {
  const { window, fetched_at } = reading;
  if (queries.length === 0) return;
  ctx.outside({
    from: sourceName(engines[reading.engine].word),
    source: `What people typed${window === null ? '' : `, from ${window.from} to ${window.to}`}`,
    read_at: fetched_at ?? ctx.now,
    text: queries.map((query, n) => `${n + 1}. ${query.replaceAll(/\s+/g, ' ')}`).join('\n'),
  });
}
