/** Values with their sources, as the rows of a file. Chapter 15 sections 6 and 15. */
import type { Days } from '@superseo/api-contract/ops/main/metric';
import type { ReadContext } from '../../context.ts';
import { addDays } from '../release/zone.ts';
import { inDays } from './figures.ts';
import { isInOwnWords } from './recorded.ts';
import { subjectsOf } from './subjects.ts';
import type { Read, Value } from './types.ts';
import { readValues } from './values.ts';
import type { Window } from './window.ts';

export interface ExportRow {
  readonly product: string | null;
  readonly value: Value;
  /** Whether the row is the whole window, or one day or week of it. */
  readonly isWindow: boolean;
  readonly from: string;
  readonly to: string;
  readonly number: number | null;
  readonly text: string | null;
  readonly state: string;
  readonly is_provisional: boolean;
  /** What people wrote beside the values that they entered. 15 section 7.8. */
  readonly note: string | null;
}

interface Asked {
  readonly productId: string | null;
  readonly metrics?: readonly string[] | undefined;
  readonly surface?: string | undefined;
  readonly by?: string | undefined;
  readonly dimensions?: Readonly<Record<string, string>> | undefined;
  readonly series?: 'day' | 'week' | undefined;
  readonly window: Window;
}

/** The subjects that are read at once. */
const atOnce = 40;

function rowsOf({ value, series, rows }: Read, asked: Asked, product: string | null): ExportRow[] {
  const { from, to } = value.window;
  const shared = { product, value, text: value.text };
  const noteOf = (days: Days): string | null =>
    [
      ...new Set(
        rows.flatMap(({ day, note }) => ((note ?? '') !== '' && inDays(day, days) ? [note ?? ''] : [])),
      ),
    ].join(' | ') || null;
  if (isInOwnWords(value.metric)) {
    // Each answer is a row: there is no number to give in its place.
    return rows.map(({ day, text, note }) => ({
      ...shared,
      isWindow: false,
      from: day,
      to: day,
      number: null,
      text,
      state: value.state,
      is_provisional: false,
      note: note === '' ? null : note,
    }));
  }
  if (series !== null) {
    return series.map((point) => {
      const week = asked.series === 'week' ? addDays(point.day, 6) : point.day;
      const days = { from: point.day, to: [week, to].sort()[0] ?? to };
      return {
        ...shared,
        text: null,
        isWindow: false,
        ...days,
        number: point.value,
        state: point.value !== null ? 'ok' : point.withheld ? 'withheld' : 'under_floor',
        is_provisional: point.is_provisional,
        note: noteOf(days),
      };
    });
  }
  const { state, is_provisional } = value;
  const note = noteOf({ from, to });
  return [{ ...shared, isWindow: true, from, to, number: value.value, state, is_provisional, note }];
}

/**
 * The rows, `most` at the most. A number that cannot name its source and its last day is not shown in an export
 * either, so a metric with nothing behind it has no row.
 */
export async function exportRows(ctx: ReadContext, asked: Asked, most: number): Promise<ExportRow[]> {
  const { window, by, dimensions, series } = asked;
  const subjects = await subjectsOf(ctx, asked, window);
  const products = await ctx.trx
    .selectFrom('products')
    .select(['id', 'name'])
    .where('org_id', '=', ctx.orgId)
    .execute();
  const nameOf = new Map(products.map(({ id, name }) => [id, name]));
  const found: ExportRow[] = [];
  for (let at = 0; at < subjects.length && found.length < most; at += atOnce) {
    const reads = await readValues(ctx, {
      window,
      compare: series === undefined,
      subjects: subjects.slice(at, at + atOnce),
      by,
      dimensions,
      series,
    });
    for (const read of reads) {
      const { last_day, source, product_id } = read.value;
      if (last_day === null || source === '') continue;
      found.push(...rowsOf(read, asked, product_id === null ? null : (nameOf.get(product_id) ?? null)));
    }
  }
  return found.slice(0, most);
}
