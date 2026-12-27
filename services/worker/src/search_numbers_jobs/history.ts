/**
 * Of what the numbers of a source are, and whether all of them were read. Chapter 15 sections 4.1 and 18.
 *
 * A person can point a source at another property, and the sites of a product can change which visits are its own.
 * What is read then is another series: it is read from its beginning, as on the first connection. The days of the
 * former one that lie among it are taken back, those before it stay, and a mark stands between the two.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';
import { isCurrent } from '../api.ts';
import { annotate, type CollectorRun, type Point } from '../collecting/index.ts';
import { putSettings } from './rows.ts';

const historySchema = z.object({
  /** The property, and what else decides what is counted. */
  of: z.string(),
  /** When its first run began. What was read before is of something else. */
  since: z.iso.datetime(),
  is_whole: z.boolean(),
});
const settingsShape = z.object({ history: historySchema.optional().catch(undefined) });

export interface History {
  readonly of: string;
  readonly since: string;
  /** Everything that the source has is to be read, and what is remembered of the source is of another series. */
  readonly is_first: boolean;
}

/** Call it before anything is read. A first run that broke off is still the first when it comes again. */
export async function historyOf(run: CollectorRun, of: string): Promise<History> {
  const { ctx, org_id, source, days } = run;
  const { history } = settingsShape.parse(source.settings);
  if (history?.of === of) {
    return { of, since: history.since, is_first: !history.is_whole || days.from === null };
  }
  // What was read before anything was written down here was of this same series.
  const is_whole = history === undefined && days.from !== null;
  const since = (is_whole ? new Date(0) : ctx.clock.now()).toISOString();
  await ctx.inOrg(org_id, (call) => putSettings(call, source.id, { history: { of, since, is_whole } }));
  return { of, since, is_first: !is_whole };
}

/** Whether what is remembered in the settings is still of this property. */
export const isRememberedOf = (settings: unknown, target: string): boolean => {
  const { history } = settingsShape.parse(settings);
  return history === undefined || history.of.split(' ')[0] === target;
};

/** A value of another series that is still the current one. */
export interface Former {
  readonly metric: string;
  readonly day: string;
  readonly dimensions: Readonly<Record<string, string>>;
  readonly time_zone: string;
}

/** `word` is the source as the values name it. */
export async function formerValues(
  { trx, orgId }: PortCall<Trx>,
  productId: string,
  { since, is_first }: History,
  { word, metrics }: { readonly word: string; readonly metrics: readonly string[] },
): Promise<readonly Former[]> {
  if (!is_first) return [];
  const { rows } = await sql<Former>`
    select s.metric_key as metric, s.day::text as day, s.dimensions, s.time_zone
    from metric_snapshots s
    where s.org_id = ${orgId} and s.product_id = ${productId} and s.source = ${word}
      and s.metric_key = any(${[...metrics]}::text[]) and s.fetched_at < ${since}::timestamptz
      and not s.withheld and ${isCurrent}`.execute(trx);
  return rows;
}

const firstDayOf = (points: readonly Point[]): string | undefined => points.map(({ day }) => day).sort()[0];
const keyOf = ({ metric, day, dimensions = {} }: Pick<Point, 'metric' | 'day' | 'dimensions'>): string =>
  JSON.stringify([
    metric,
    day,
    ...Object.entries(dimensions)
      .map(([name, value]) => [name, String(value)])
      .sort(([a = ''], [b = '']) => (a < b ? -1 : 1)),
  ]);

/** The values, and from their first day on no number where only the former series has one. It is not a zero. */
export function withoutFormer(points: readonly Point[], former: readonly Former[]): Point[] {
  const first = firstDayOf(points);
  if (first === undefined || former.length === 0) return [...points];
  const given = new Set(points.map(keyOf));
  const gone = former.filter((value) => value.day >= first && !given.has(keyOf(value)));
  return [...points, ...gone.map((value) => ({ ...value, withheld: true }))];
}

/** In the transaction that ends the run: its series is whole from now on, and the change is marked. */
export async function endHistory(
  call: PortCall<Trx>,
  run: CollectorRun,
  history: History,
  of: {
    readonly kind: string;
    readonly word: string;
    readonly former: readonly Former[];
    readonly points: readonly Point[];
    /** Where the source keeps rows by query and page too: `search_rows.source`. */
    readonly rows?: 'search_console' | 'bing';
  },
): Promise<void> {
  if (!history.is_first) return;
  const { product_id, source, days } = run;
  const { since } = history;
  const first = firstDayOf(of.points);
  if (of.former.length > 0) {
    await annotate(call, {
      product_id,
      kind: 'source_break',
      subject: of.word,
      starts_on: first ?? days.to,
      source: of.kind,
      note: 'From here on the source is read for another property or site. The numbers before are of the former one',
    });
  }
  if (of.rows !== undefined && first !== undefined) {
    await sql`
      delete from search_rows where org_id = ${call.orgId} and product_id = ${product_id} and source = ${of.rows}
        and day_starts_at >= ${`${first}T00:00:00Z`}::timestamptz
        and fetched_at < ${since}::timestamptz`.execute(call.trx);
  }
  await putSettings(call, source.id, { history: { of: history.of, since, is_whole: true } });
}
