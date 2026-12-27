/** Everything that the values of one question are made of, read at once. */
import type { Days } from '@superseo/api-contract/ops/main/metric';
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { addDays } from '../release/zone.ts';
import { type AnswerRow, answerRows, isOfAnswers } from './answers.ts';
import { type Definition, definitionKey, definitionsOf } from './catalog.ts';
import { componentsOf, seriesKey } from './figures.ts';
import { groupBy } from './groups.ts';
import { type Mark, marksIn } from './marks.ts';
import { isOfOrganization, recordRows } from './records.ts';
import { type DayRow, snapshotRows, subjectKey } from './rows.ts';
import type { Asked } from './types.ts';
import { daysBefore, timeZoneOf } from './window.ts';

/** Numbers of days that a running total is followed back, to find what it stood at. */
const lookBack = 35;
export interface SourceState {
  readonly product_id: string;
  readonly source: string;
  readonly is_on: boolean;
  readonly state: string;
  readonly covered_from: string | null;
  readonly covered_to: string | null;
}

export interface World {
  readonly ctx: ReadContext;
  readonly asked: Asked;
  readonly timeZone: string;
  readonly definitions: ReadonlyMap<string, Definition>;
  readonly rows: ReadonlyMap<string, readonly DayRow[]>;
  readonly answers: readonly AnswerRow[];
  readonly marks: readonly Mark[];
  readonly sources: readonly SourceState[];
  /** The first day that a source ever gave of a metric. */
  readonly firstDays: ReadonlyMap<string, string>;
  /** The day that each product, and the organization, was made. */
  readonly made: ReadonlyMap<string, string>;
}

export async function sourcesOfProducts(
  ctx: ReadContext,
  productIds: readonly string[],
): Promise<SourceState[]> {
  if (productIds.length === 0) return [];
  const { rows } = await sql<SourceState>`
    select s.product_id, s.source, s.is_on, s.state, r.covered_from, r.covered_to
    from metric_sources s left join lateral (
      select min(c.covered_from) as covered_from, max(c.covered_to) as covered_to from collector_runs c
      where c.org_id = s.org_id and c.metric_source_id = s.id and c.state = 'ok') r on true
    where s.org_id = ${ctx.orgId} and s.product_id = any(${[...productIds]}::uuid[])`.execute(ctx.trx);
  return rows;
}

/** Rows of a running total become what it grew by each day. A new release or file counts from nothing. */
function growth(rows: readonly DayRow[]): DayRow[] {
  const firstOfSource = new Map<string, string>();
  for (const { source, day } of rows) {
    const first = firstOfSource.get(source);
    if (first === undefined || day < first) firstOfSource.set(source, day);
  }
  return [...groupBy(rows, seriesKey).values()].flatMap((series) => {
    const grown: DayRow[] = [];
    let before: number | null = null;
    for (const row of series.toSorted((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))) {
      if (row.value === null) {
        grown.push(row);
        continue;
      }
      if (before !== null || row.day !== firstOfSource.get(row.source)) {
        grown.push({ ...row, value: Math.max(0, row.value - (before ?? 0)) });
      }
      before = row.value;
    }
    return grown;
  });
}

export async function readWorld(ctx: ReadContext, asked: Asked): Promise<World> {
  const { window, subjects } = asked;
  const timeZone = await timeZoneOf(ctx);
  const components = subjects.flatMap(({ metric, product_id }) =>
    componentsOf(metric).map((one) => ({ metric: one, product_id })),
  );
  const metrics = [
    ...new Set([...subjects.map(({ metric }) => metric), ...components.map(({ metric }) => metric)]),
  ];
  const definitions = await definitionsOf(ctx.trx, metrics);
  const isTotal = metrics.some((metric) => definitions.get(metric)?.aggregation === 'daily_difference');
  const before = daysBefore(window.days);
  const from = asked.compare ? before.from : window.days.from;
  const days: Days = { from: isTotal ? addDays(from, -lookBack) : from, to: window.read_to };
  const has = [
    ...new Set([...Object.keys(asked.dimensions ?? {}), ...(asked.by === undefined ? [] : [asked.by])]),
  ];
  const ofStores = asked.subjects.some(({ metric }) => metric === 'store.page_to_install');
  const unique = [...new Map(components.map((one) => [subjectKey(one), one])).values()].filter(
    ({ metric }) => !isOfAnswers(metric),
  );
  // The numbers of one store carry no store of their own: that is what `store.page_to_install` adds.
  const wanted = { orgId: ctx.orgId, today: window.today, days, subjects: unique };
  const snapshots = await snapshotRows(ctx.trx, {
    ...wanted,
    has: (metric) =>
      ofStores && componentsOf('store.page_to_install').includes(metric)
        ? has.filter((key) => key !== 'store')
        : has,
  });
  const kept = await recordRows(
    ctx.trx,
    { orgId: ctx.orgId, now: ctx.now, today: window.today, timeZone, days },
    metrics.filter((metric) => !isOfAnswers(metric)),
  );

  const rows = new Map<string, DayRow[]>();
  const put = (key: string, row: DayRow) => rows.set(key, [...(rows.get(key) ?? []), row]);
  const grouped = groupBy(snapshots, subjectKey);
  for (const [key, found] of grouped) rows.set(key, found);
  const own = groupBy(kept, (row) => row.metric);
  for (const subject of unique) {
    const key = subjectKey(subject);
    const given = new Set(
      (grouped.get(key) ?? []).map(({ source, day }) =>
        subject.metric === 'ops.runway_days' ? day : source,
      ),
    );
    for (const row of own.get(subject.metric) ?? []) {
      const isWhole = subject.product_id === null && isOfOrganization(subject.metric);
      const isOf = isWhole
        ? subject.metric !== 'ops.runway_days' || row.product_id === null
        : row.product_id === subject.product_id;
      if (!isOf || !has.every((one) => one in row.dimensions)) continue;
      const isGiven = subject.metric === 'ops.runway_days' ? given.has(row.day) : given.has(row.source);
      if (subject.metric.startsWith('outcome.') || !isGiven) put(key, row);
    }
    if (definitions.get(definitionKey(subject.metric))?.aggregation === 'daily_difference') {
      rows.set(key, growth(rows.get(key) ?? []));
    }
  }

  const productIds = [
    ...new Set(subjects.flatMap(({ product_id }) => (product_id === null ? [] : [product_id]))),
  ];
  const ofAnswers = [
    ...new Set(
      subjects.flatMap(({ metric, product_id }) =>
        isOfAnswers(metric) && product_id !== null ? [product_id] : [],
      ),
    ),
  ];
  const firsts =
    unique.length === 0
      ? []
      : await ctx.trx
          .selectFrom('metric_snapshots')
          .select(['metric_key', 'product_id', 'source'])
          .select((eb) => eb.fn.min('day').as('day'))
          .where('org_id', '=', ctx.orgId)
          .where('metric_key', 'in', [...new Set(unique.map(({ metric }) => metric))])
          .groupBy(['metric_key', 'product_id', 'source'])
          .execute();
  const { rows: made } = await sql<{ id: string; day: string }>`
    select id, (created_at at time zone ${timeZone})::date as day from products where org_id = ${ctx.orgId}
    union all select id, (created_at at time zone ${timeZone})::date from organizations where id = ${ctx.orgId}`.execute(
    ctx.trx,
  );
  return {
    ctx,
    asked,
    timeZone,
    definitions,
    rows,
    answers: await answerRows(ctx.trx, {
      orgId: ctx.orgId,
      timeZone,
      days: { from, to: window.days.to },
      productIds: ofAnswers,
    }),
    marks: await marksIn(ctx, { from: before.from, to: window.read_to }),
    sources: await sourcesOfProducts(ctx, productIds),
    firstDays: new Map(
      firsts.map(({ metric_key, product_id, source, day }) => [
        `${subjectKey({ metric: metric_key, product_id })} ${source}`,
        day,
      ]),
    ),
    made: new Map(made.map(({ id, day }) => [id, day])),
  };
}
