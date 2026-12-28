/**
 * Every number that a screen, an agent or an insight shows is worked out here, from its rows. Chapter 15
 * sections 5, 6, 7 and 11.
 *
 *   readValues(ctx, asked)        the values of some metrics of some products, in one window
 *   valuesOf(ctx, references)     the values behind lineage references, read together
 *
 * How the days of a metric become one value is its `aggregation`:
 *   sum                the days added up
 *   daily_difference   the source gives a running total: what it grew by
 *   latest             the last reading. Never added up over days
 *   ratio, weighted_average   from the metrics it is made of, from a base of 100
 *   median             of the records
 *   share_of_answers   by `answers.ts`
 */
import { refuse } from '@superseo/api-contract/ops';
import type { ReadContext } from '../../context.ts';
import { answerReads } from './answered.ts';
import { isOfAnswers } from './answers.ts';
import { definitionKey } from './catalog.ts';
import { inDays, madeOf, matches, ruleOf } from './figures.ts';
import { groupBy } from './groups.ts';
import { type About, recordedValue, unsplit, whyEmpty } from './recorded.ts';
import { isAlwaysCounted, unknownSplits } from './records.ts';
import type { Reference } from './reference.ts';
import { type DayRow, type Subject, subjectKey } from './rows.ts';
import type { Asked, Dimensions, Read, Value } from './types.ts';
import { windowOfReference } from './window.ts';
import { readWorld, type World } from './world.ts';

export type { Asked, Read, Value } from './types.ts';

/** The dimensions of each value of a subject. A last reading that cannot be added up has one for each series. */
function combinationsOf(
  world: World,
  { definition }: Omit<About, 'dimensions'>,
  rows: readonly DayRow[],
): Dimensions[] {
  const { by, dimensions = {}, window } = world.asked;
  const rule = ruleOf(definition);
  const current = rows.filter(({ day }) => inDays(day, { from: window.days.from, to: window.read_to }));
  const isApart = rule === 'latest';
  const keys = [...new Set([...Object.keys(dimensions), ...(by === undefined ? [] : [by])])];
  const found = new Map<string, Dimensions>();
  for (const row of current) {
    const all = isApart ? [...new Set([...keys, ...Object.keys(row.dimensions)])] : keys;
    const one = Object.fromEntries(all.sort().map((key) => [key, row.dimensions[key] ?? '']));
    found.set(JSON.stringify(one), one);
  }
  return found.size === 0 && by === undefined
    ? [dimensions]
    : [...found.values()].toSorted((a, b) => (dimensionKey(a) < dimensionKey(b) ? -1 : 1));
}

export const dimensionKey = (dimensions: Dimensions): string =>
  JSON.stringify(Object.entries(dimensions).sort(([a], [b]) => (a < b ? -1 : 1)));

/** The rows of a rate are those of its two parts, with the store that each pair stands for. */
function rowsOf(world: World, { metric, product_id }: Subject): readonly DayRow[] {
  const pairs = madeOf[metric];
  if (pairs === undefined) return world.rows.get(subjectKey({ metric, product_id })) ?? [];
  return pairs.flatMap(({ counted, base, is }) =>
    [counted, base].flatMap((one) =>
      (world.rows.get(subjectKey({ metric: one, product_id })) ?? []).map((row) => ({
        ...row,
        dimensions: { ...row.dimensions, ...is },
      })),
    ),
  );
}

/**
 * One value for each subject and each value of `by`, in the order of the subjects. A subject always has at least
 * one, which says why when there is no number.
 */
export async function readValues(ctx: ReadContext, asked: Asked): Promise<Read[]> {
  const world = await readWorld(ctx, asked);
  const reads: Read[] = [];
  for (const subject of asked.subjects) {
    const definition = world.definitions.get(definitionKey(subject.metric));
    if (definition === undefined) throw refuse.notFound('metric');
    const about = { subject, definition, dimensions: asked.dimensions ?? {} };
    const splits = [...Object.keys(about.dimensions), ...(asked.by === undefined ? [] : [asked.by])];
    const unknown = unknownSplits(subject.metric, splits);
    if (unknown.length > 0) {
      reads.push(unsplit(world, about, unknown));
      continue;
    }
    if (isOfAnswers(subject.metric)) {
      reads.push(
        ...answerReads(world, about).toSorted((a, b) =>
          dimensionKey(a.value.dimensions) < dimensionKey(b.value.dimensions) ? -1 : 1,
        ),
      );
      continue;
    }
    const rows = rowsOf(world, subject).filter(
      (row) => matches(row, asked.dimensions ?? {}) && (asked.by === undefined || asked.by in row.dimensions),
    );
    const combinations = combinationsOf(world, about, rows);
    if (combinations.length === 0) {
      const isNotSplit = asked.by !== undefined && rows.length === 0 && !isAlwaysCounted(subject.metric);
      reads.push(
        isNotSplit && whyEmpty(world, subject, false) === 'no_data'
          ? unsplit(world, about, [asked.by ?? ''])
          : await recordedValue(world, about, []),
      );
      continue;
    }
    for (const dimensions of combinations) {
      reads.push(
        await recordedValue(
          world,
          { ...about, dimensions },
          rows.filter((row) => matches(row, dimensions)),
        ),
      );
    }
  }
  return reads;
}

/** The value of one reference. A number with several values that cannot be added up asks for its dimensions. */
export async function readOne(ctx: ReadContext, reference: Reference): Promise<Read> {
  const window = await windowOfReference(ctx, reference);
  const reads = await readValues(ctx, {
    window,
    compare: true,
    subjects: [{ metric: reference.metric, product_id: reference.product_id }],
    dimensions: reference.dimensions,
    series: 'day',
  });
  const wanted = dimensionKey(reference.dimensions);
  const exact = reads.find((read) => dimensionKey(read.value.dimensions) === wanted);
  const [first] = reads;
  const found = exact ?? (reads.length === 1 ? first : undefined);
  if (found === undefined) {
    const keys = new Set(reads.flatMap((read) => Object.keys(read.value.dimensions)));
    throw refuse.invalid(
      'dimensions',
      `This number has ${reads.length} values that are not added up. Name one by its ${[...keys].join(', ')}.`,
    );
  }
  return found;
}

/** The values behind some references. Those of one window and the same dimensions are read together. */
export async function valuesOf(
  ctx: ReadContext,
  references: readonly Reference[],
): Promise<ReadonlyMap<string, Value>> {
  const found = new Map<string, Value>();
  const groups = groupBy(
    references,
    ({ window, read_to, dimensions }) =>
      `${window.from} ${window.to} ${read_to ?? ''} ${dimensionKey(dimensions)}`,
  );
  for (const group of groups.values()) {
    const [first] = group;
    if (first === undefined) continue;
    const subjects = [...new Map(group.map((one) => [subjectKey(one), one])).values()].map(
      ({ metric, product_id }) => ({ metric, product_id }),
    );
    const reads = await readValues(ctx, {
      window: await windowOfReference(ctx, first),
      compare: true,
      subjects,
      dimensions: first.dimensions,
    });
    const wanted = dimensionKey(first.dimensions);
    for (const { value } of reads) {
      if (dimensionKey(value.dimensions) !== wanted) continue;
      found.set(value.lineage, value);
    }
  }
  return found;
}
