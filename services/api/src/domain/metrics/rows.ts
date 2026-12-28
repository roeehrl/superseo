/**
 * The rows that a number is made of: one for each day, source and set of dimensions. Those of a collector are
 * the current rows of `metric_snapshots`. `records.ts` makes the same rows of the platform's own records.
 */
import type { Days } from '@superseo/api-contract/ops/main/metric';
import type { Trx } from '@superseo/db';
import { type RawBuilder, sql } from 'kysely';
import { groupBy } from './groups.ts';

export interface DayRow {
  readonly metric: string;
  readonly product_id: string | null;
  readonly source: string;
  readonly day: string;
  readonly time_zone: string;
  readonly dimensions: Readonly<Record<string, string>>;
  readonly value: number | null;
  readonly text: string | null;
  readonly withheld: boolean;
  readonly provisional: boolean;
  readonly fetched_at: Date;
  /** What it was read from: a snapshot, or a record of the platform. */
  readonly record: { readonly kind: string; readonly id: string };
  readonly run_id: string | null;
  readonly raw_file_key: string | null;
  readonly raw_row: number | null;
  readonly entered_by: string | null;
  readonly entered_via_login_id: string | null;
  readonly note: string | null;
}

/** A product, or null for a value of the whole organization, with one of its metrics. */
export interface Subject {
  readonly metric: string;
  readonly product_id: string | null;
}

export const subjectKey = ({ metric, product_id }: Subject): string => `${metric} ${product_id ?? ''}`;

const asText = (value: unknown): string =>
  typeof value === 'string'
    ? value
    : value === null
      ? ''
      : typeof value === 'object'
        ? JSON.stringify(value)
        : String(value);

export const dimensionsOf = (value: unknown): Record<string, string> =>
  Object.fromEntries(
    Object.entries((value ?? {}) as Record<string, unknown>).map(([key, one]) => [key, asText(one)]),
  );

/**
 * No result of a listing test is shown before its date, to anybody (15 section 10): a row that names a test,
 * or a variant while a test of the product runs, is not there until `read_after`.
 */
export const isReadable = (today: string): RawBuilder<boolean> => sql<boolean>`not (
  s.dimensions ?| array['experiment', 'variant'] and exists (
    select from store_experiments e
    where e.org_id = s.org_id and e.product_id = s.product_id
      and (e.id::text = s.dimensions ->> 'experiment'
        or (not s.dimensions ? 'experiment' and e.state in ('in_review', 'running', 'ended')))
      and (e.read_after is null or e.read_after > ${today}::date)))`;

/** It is current while no later row names it as the one that it replaces. */
export const isCurrent = sql<boolean>`not exists (
  select from metric_snapshots n where n.org_id = s.org_id and n.supersedes = s.id)`;

const keysOf = sql<string>`array_to_string(array(select k from jsonb_object_keys(s.dimensions) k order by k), ',')`;

interface Wanted {
  readonly orgId: string;
  readonly today: string;
  readonly days: Days;
  readonly subjects: readonly Subject[];
  /** The dimensions that a row has to have. */
  readonly has: (metric: string) => readonly string[];
}

const wantedRows = (subjects: readonly object[]) =>
  sql`jsonb_to_recordset(${JSON.stringify(subjects)}::jsonb)`;

/**
 * The narrowest set of dimensions that has all of `wanted`, for each source of each subject. Total rows are read
 * for a total: a source that also gives a split leaves rows out of it, such as those under a store's floor.
 */
export function narrowest(sets: readonly string[], wanted: readonly string[]): string | undefined {
  const named = (set: string) => (set === '' ? [] : set.split(','));
  return sets
    .filter((set) => wanted.every((key) => named(set).includes(key)))
    .sort((a, b) => named(a).length - named(b).length || (a < b ? -1 : 1))[0];
}

/** The current snapshots of these subjects in these days, each source in its narrowest set of dimensions. */
export async function snapshotRows(trx: Trx, wanted: Wanted): Promise<DayRow[]> {
  const { orgId, today, days, subjects, has } = wanted;
  if (subjects.length === 0) return [];
  const inDays = sql`s.org_id = ${orgId} and s.day between ${days.from}::date and ${days.to}::date
    and ${isCurrent} and ${isReadable(today)}`;
  const { rows: sets } = await sql<Subject & { source: string; keys: string }>`
    select distinct s.metric_key as metric, s.product_id, s.source, ${keysOf} as keys
    from metric_snapshots s
    join ${wantedRows(subjects)} as w(metric text, product_id uuid)
      on s.metric_key = w.metric and s.product_id is not distinct from w.product_id
    where ${inDays}`.execute(trx);
  const bySource = groupBy(sets, (set) => `${subjectKey(set)} ${set.source}`);
  const chosen = [...bySource.values()].flatMap((found) => {
    const keys = narrowest(
      found.map((set) => set.keys),
      has(found[0]?.metric ?? ''),
    );
    const [first] = found;
    return keys === undefined || first === undefined ? [] : [{ ...first, keys }];
  });
  if (chosen.length === 0) return [];
  const { rows } = await sql<{
    id: string;
    metric: string;
    product_id: string | null;
    source: string;
    day: string;
    time_zone: string;
    dimensions: unknown;
    value: string | null;
    text_value: string | null;
    withheld: boolean;
    provisional: boolean;
    fetched_at: Date;
    collector_run_id: string | null;
    raw_file_key: string | null;
    raw_row: string | null;
    entered_by: string | null;
    entered_via_login_id: string | null;
    note: string | null;
  }>`
    select s.id, s.metric_key as metric, s.product_id, s.source, s.day, s.time_zone, s.dimensions, s.value,
      s.text_value, s.withheld, s.provisional, s.fetched_at, s.collector_run_id, s.raw_file_key, s.raw_row,
      s.entered_by, s.entered_via_login_id, s.note
    from metric_snapshots s
    join ${wantedRows(chosen)} as w(metric text, product_id uuid, source text, keys text)
      on s.metric_key = w.metric and s.product_id is not distinct from w.product_id and s.source = w.source
        and ${keysOf} = w.keys
    where ${inDays}
    order by s.day, s.fetched_at, s.id`.execute(trx);
  return rows.map(({ id, dimensions, value, text_value, collector_run_id, raw_row, ...row }) => ({
    ...row,
    dimensions: dimensionsOf(dimensions),
    value: value === null ? null : Number(value),
    text: text_value,
    record: { kind: 'metric_snapshot', id },
    run_id: collector_run_id,
    raw_row: raw_row === null ? null : Number(raw_row),
  }));
}
