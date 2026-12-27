/**
 * How the rows of a search engine are kept. Chapter 09 sections 3, 4 and 7. A row of `search_rows` is one day, or for
 * Bing one week under the day that Bing gives it, in one breakdown. A dimension that the breakdown does not have is
 * empty, and the row with none is the total. The breakdowns of a day are never added to each other.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import { json, type Trx } from '@superseo/db';
import { sql } from 'kysely';

export type Dimension = 'query' | 'page' | 'country' | 'device';
const dimensions = ['query', 'page', 'country', 'device'] as const satisfies readonly Dimension[];

export interface SearchRow {
  readonly query: string | null;
  readonly page: string | null;
  readonly country: string | null;
  readonly device: string | null;
  /** Null: the engine counts no clicks there. That is not a click count of 0. */
  readonly clicks: number | null;
  readonly impressions: number;
  readonly position: number | null;
}
export const totalRow = (of: Pick<SearchRow, 'clicks' | 'impressions' | 'position'>): SearchRow => ({
  query: null,
  page: null,
  country: null,
  device: null,
  ...of,
});

export interface RowsOf {
  readonly product_id: string;
  readonly source: 'search_console' | 'bing';
  readonly date: string;
  readonly search_type: string;
  readonly scope: 'overall' | 'generative_ai';
  readonly data_state: 'fresh' | 'final';
  readonly run_id: string;
}

/** An entry of an index holds 2,704 bytes, and one address or query beyond it would undo the whole day. */
const mostBytes = 2_400;
const fits = (texts: readonly (string | null)[]): boolean =>
  texts.every((text) => text === null || !text.includes('\0')) &&
  texts.reduce((sum, text) => sum + Buffer.byteLength(text ?? ''), 0) <= mostBytes;

/** Two rows that say the same dimensions are one: their counts are added, and the place is weighed by them. */
function oneOfEach(rows: readonly SearchRow[]): (SearchRow & { raw_row: number })[] {
  const found = new Map<string, SearchRow & { raw_row: number }>();
  for (const [raw_row, row] of rows.entries()) {
    if (!fits([row.query, row.page])) continue;
    const key = JSON.stringify(dimensions.map((dimension) => row[dimension]));
    const held = found.get(key);
    if (held === undefined) {
      found.set(key, { ...row, raw_row });
      continue;
    }
    const impressions = held.impressions + row.impressions;
    const placed = [held, row].filter(({ position }) => position !== null);
    const weight = placed.reduce((sum, one) => sum + one.impressions, 0);
    const weighed = placed.reduce((sum, one) => sum + (one.position ?? 0) * one.impressions, 0);
    found.set(key, {
      ...held,
      clicks: held.clicks === null && row.clicks === null ? null : (held.clicks ?? 0) + (row.clicks ?? 0),
      impressions,
      position: weight === 0 ? (placed[0]?.position ?? null) : weighed / weight,
    });
  }
  return [...found.values()];
}

const batch = 5_000;

/**
 * Puts the rows of one day and one breakdown in the place of those that are there. A row that the engine no longer
 * gives is removed, unless `isPart` says that only some of them were asked for.
 */
export async function putRows(
  { trx, orgId, clock }: PortCall<Trx>,
  of: RowsOf,
  breakdown: readonly Dimension[],
  rows: readonly SearchRow[],
  { isPart = false }: { readonly isPart?: boolean } = {},
): Promise<number> {
  const now = clock.now();
  // `search_rows.clicks` takes no null. Where it does, the clicks are to be written as they are.
  const clicks = sql`coalesce(r.clicks, 0)`;
  const startsAt = `${of.date}T00:00:00Z`;
  const kept = oneOfEach(rows);
  for (let at = 0; at < kept.length; at += batch) {
    await sql`
      insert into search_rows (org_id, product_id, source, date, day_starts_at, search_type, scope, query, page,
        country, device, clicks, impressions, position, data_state, collector_run_id, raw_row, fetched_at)
      select ${orgId}, ${of.product_id}, ${of.source}, ${of.date}::date, ${startsAt}::timestamptz,
        ${of.search_type}, ${of.scope}, r.query, r.page, r.country, r.device, ${clicks}, r.impressions, r.position,
        ${of.data_state}, ${of.run_id}::uuid, r.raw_row, ${now}
      from jsonb_to_recordset(${JSON.stringify(kept.slice(at, at + batch))}::jsonb) as r(query text, page text,
        country text, device text, clicks bigint, impressions bigint, position numeric, raw_row integer)
      on conflict (org_id, product_id, source, day_starts_at, search_type, scope, query, page, country, device)
      do update set clicks = excluded.clicks, impressions = excluded.impressions, position = excluded.position,
        data_state = excluded.data_state, collector_run_id = excluded.collector_run_id,
        raw_row = excluded.raw_row, fetched_at = excluded.fetched_at`.execute(trx);
  }
  if (!isPart) {
    const shape = dimensions.map((dimension) =>
      breakdown.includes(dimension)
        ? sql`${sql.ref(dimension)} is not null`
        : sql`${sql.ref(dimension)} is null`,
    );
    await sql`
      delete from search_rows where org_id = ${orgId} and product_id = ${of.product_id}
        and source = ${of.source} and day_starts_at = ${startsAt}::timestamptz
        and search_type = ${of.search_type} and scope = ${of.scope} and ${sql.join(shape, sql` and `)}
        and (collector_run_id, fetched_at) is distinct from (${of.run_id}::uuid, ${now}::timestamptz)`.execute(
      trx,
    );
  }
  return kept.length;
}

/** The queries that were not known yet. One that is known keeps its group and where it came from. */
export async function putQueries(
  { trx, orgId }: PortCall<Trx>,
  productId: string,
  origin: 'search_console' | 'bing' | 'keyword_data',
  texts: Iterable<string>,
): Promise<void> {
  const fresh = [...new Set(texts)].filter((text) => text !== '' && fits([text]));
  for (let at = 0; at < fresh.length; at += batch) {
    await sql`
      insert into search_queries (org_id, product_id, text, origin)
      select ${orgId}, ${productId}, t.text, ${origin}
      from jsonb_array_elements_text(${JSON.stringify(fresh.slice(at, at + batch))}::jsonb) as t(text)
      on conflict (org_id, product_id, text) do nothing`.execute(trx);
  }
}

/** The run that reads now. Null when the source was removed meanwhile, and its runs with it. */
export async function openRunOf({ trx, orgId }: PortCall<Trx>, sourceId: string): Promise<string | null> {
  const row = await trx
    .selectFrom('collector_runs')
    .select('id')
    .where('org_id', '=', orgId)
    .where('metric_source_id', '=', sourceId)
    .where('state', '=', 'running')
    .orderBy('created_at', 'desc')
    .limit(1)
    .executeTakeFirst();
  return row?.id ?? null;
}

/** Puts fields beside those that `metric_sources.settings` has. */
export async function putSettings(
  { trx, orgId }: PortCall<Trx>,
  sourceId: string,
  fields: Readonly<Record<string, unknown>>,
): Promise<void> {
  await trx
    .updateTable('metric_sources')
    .set({ settings: sql`settings || ${json(fields)}` as never })
    .where('org_id', '=', orgId)
    .where('id', '=', sourceId)
    .execute();
}

/** What is left goes on at this moment, where the schedule of the source would come later. */
export async function goOnAt({ trx, orgId }: PortCall<Trx>, sourceId: string, at: Date): Promise<void> {
  await trx
    .updateTable('metric_sources')
    .set({ next_run_at: sql`least(next_run_at, ${at}::timestamptz)` as never })
    .where('org_id', '=', orgId)
    .where('id', '=', sourceId)
    .where('is_on', '=', true)
    .execute();
}
