/**
 * How a collected value becomes a row of `metric_snapshots`. Chapter 15 sections 3, 4.1 and 6. The table is only
 * added to: a value that changed is a new row that names the one it replaces, and one that did not is not
 * written again. So a job that runs twice writes nothing the second time.
 */
import type { JobKind } from '@superseo/api-contract/manifest/jobs';
import { metricOfKey } from '@superseo/api-contract/manifest/metrics';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';

export interface Point {
  readonly metric: string;
  /** The source's own day, `2027-01-11`. It is never converted. */
  readonly day: string;
  /** What the source said. Left out where it withheld the value, and where the value is words. */
  readonly value?: number | string | null;
  /** The words of a value that is no number. */
  readonly text?: string | null;
  /** The source has the value and does not show it, as under a store's floor. Never a zero. */
  readonly withheld?: boolean;
  /** The source may still revise this day. */
  readonly provisional?: boolean;
  readonly dimensions?: Readonly<Record<string, string | number | boolean>>;
  /** The number of the value's row in the raw answer, from 0. */
  readonly raw_row?: number;
  /** Where it is not the one of `WhereFrom`. */
  readonly time_zone?: string;
}

export interface WhereFrom {
  readonly product_id: string | null;
  /** The job. Its line of a metric's sources in the metrics manifest gives the word of `source`. */
  readonly kind: JobKind;
  /** The provider that answered, where a job reads a metric from more than one. */
  readonly provider?: string | undefined;
  /** The zone of the source's days. */
  readonly time_zone: string;
  /** Left out for a kind that has no `metric_sources` row, and so no run. */
  readonly run?: { readonly id: string; readonly raw_file_key: string | null } | undefined;
}

const batch = 2_000;

function sourceOf({ metric }: Point, { kind, provider }: WhereFrom): string {
  const sources = (metricOfKey(metric)?.sources ?? []).filter(({ collector }) => collector === kind);
  const found = sources.find((one) => one.provider === provider) ?? sources[0];
  if (found === undefined) throw new Error(`The metrics manifest does not say that ${kind} brings ${metric}`);
  return found.provider;
}

const inOrder = (dimensions: Point['dimensions'] = {}): Record<string, string> =>
  Object.fromEntries(
    Object.entries(dimensions)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, value]) => [key, String(value)]),
  );

/**
 * Writes the values that are new or that say something else than the newest row of the same metric, source, day
 * and dimensions. Answers how many it wrote. A day that the source left out is left out here too, and stays
 * missing. Call it in the transaction that ends the run.
 */
export async function writePoints(
  call: PortCall<Trx>,
  from: WhereFrom,
  points: readonly Point[],
): Promise<number> {
  const seen = new Set<string>();
  const rows = points.map((point) => {
    const { metric, day, value = null, text = null, withheld = false, provisional = false } = point;
    if ((value === null && text === null) !== withheld) {
      throw new Error(`${metric} of ${day} has ${withheld ? 'a value and is withheld' : 'no value'}`);
    }
    const row = {
      metric,
      day,
      value: value === null ? null : String(value),
      words: text,
      withheld,
      provisional,
      source: sourceOf(point, from),
      zone: point.time_zone ?? from.time_zone,
      dimensions: inOrder(point.dimensions),
      raw_row: point.raw_row ?? null,
    };
    const key = JSON.stringify([metric, day, row.source, row.dimensions]);
    if (seen.has(key)) throw new Error(`${metric} of ${day} was given twice with the same dimensions`);
    seen.add(key);
    return row;
  });

  let written = 0;
  const days = rows.map(({ day }) => day).sort();
  const metrics = [...new Set(rows.map(({ metric }) => metric))];
  for (let at = 0; at < rows.length; at += batch) {
    const { numAffectedRows } = await sql`
      insert into metric_snapshots (org_id, product_id, metric_key, source, day, time_zone, dimensions, value,
        text_value, withheld, provisional, fetched_at, collector_run_id, raw_file_key, raw_row, supersedes)
      select ${call.orgId}, ${from.product_id}::uuid, w.metric, w.source, w.day, w.zone, w.dimensions, w.value,
        w.words, w.withheld, w.provisional, ${call.clock.now()}, ${from.run?.id ?? null}::uuid,
        ${from.run?.raw_file_key ?? null}, w.raw_row, old.id
      from jsonb_to_recordset(${JSON.stringify(rows.slice(at, at + batch))}::jsonb) as w(
        metric text, day date, value numeric, words text, withheld boolean, provisional boolean, source text,
        zone text, dimensions jsonb, raw_row bigint)
      left join (
        select s.* from metric_snapshots s
        where s.org_id = ${call.orgId} and s.product_id is not distinct from ${from.product_id}::uuid
          and s.metric_key = any(${metrics}::text[])
          and s.day between ${days[0]}::date and ${days.at(-1)}::date
          and not exists (select from metric_snapshots n where n.org_id = s.org_id and n.supersedes = s.id)
      ) old on old.metric_key = w.metric and old.day = w.day and old.source = w.source
        and old.dimensions = w.dimensions
      where old.id is null or (old.value, old.text_value, old.withheld, old.provisional)
        is distinct from (w.value, w.words, w.withheld, w.provisional)`.execute(call.trx);
    written += Number(numAffectedRows ?? 0);
  }
  return written;
}
