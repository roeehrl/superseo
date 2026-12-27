/**
 * How the rows of a report become values. Chapter 15 sections 3 and 7. Every value says which app, item, site or
 * package it is of, since a product may have several and the numbers of two are added up and never replaced. Each day
 * has a total and beside it splits by one dimension each: the splits of a day are never added to each other.
 *
 * A later report replaces an earlier one. A split that it no longer has is zero where the source counts everything,
 * and withheld where the source leaves small numbers out, or it would stay beside those that took its place.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { isCurrent } from '../api.ts';
import type { CollectorRun, Point } from '../collecting/index.ts';

type Dimensions = Readonly<Record<string, string>>;

/** The dimension that names the thing, such as `app`, and its name. */
export interface Subject {
  readonly dimension: string;
  readonly name: string;
}

/** A value that is kept already. */
export interface Kept {
  readonly metric: string;
  readonly day: string;
  readonly dimensions: Dimensions;
  readonly value: number | null;
  readonly provisional: boolean;
}

/** The split of a value: the total, or one dimension beside that of the subject. */
export type Split = string | null;

const keyOf = (metric: string, day: string, dimensions: Dimensions): string =>
  JSON.stringify([metric, day, Object.entries(dimensions).sort(([a], [b]) => (a < b ? -1 : 1))]);

/** Text from outside as a dimension: PostgreSQL takes no NUL, and a term may be a whole page. */
const longest = 300;
const plain = (name: string): string => [...name.replaceAll('\0', '')].slice(0, longest).join('');

export interface Tally {
  /** Adds to a value. A split whose name the source left empty is in the total alone. */
  add(metric: string, day: string, split: Split, name: string | null, value: number): void;
  /** Every value, and what became of those that were kept and are not there now. */
  points(options: {
    readonly kept: readonly Kept[];
    /** What a split is that the source no longer names. */
    readonly gone: 'zero' | 'withheld';
    /** Whether this very split of the day was read now. What was not read stays as it is. */
    isRead(metric: string, day: string, split: Split): boolean;
    /** Whether the source may still revise it. */
    isOpen(metric: string, day: string, split: Split): boolean;
  }): Point[];
}

export function createTally(subject: Subject): Tally {
  const own = { [subject.dimension]: subject.name };
  const found = new Map<string, { metric: string; day: string; dimensions: Dimensions; value: number }>();
  return {
    add(metric, day, split, name, value) {
      if (split !== null && (name === null || name === '')) return;
      const dimensions = split === null ? own : { ...own, [split]: plain(name ?? '') };
      const key = keyOf(metric, day, dimensions);
      found.set(key, { metric, day, dimensions, value: (found.get(key)?.value ?? 0) + value });
    },
    points({ kept, gone, isRead, isOpen }) {
      const splitOf = (dimensions: Dimensions): Split =>
        Object.keys(dimensions).find((name) => name !== subject.dimension) ?? null;
      const points: Point[] = [...found.values()].map((one) => ({
        ...one,
        provisional: isOpen(one.metric, one.day, splitOf(one.dimensions)),
      }));
      for (const { metric, day, dimensions } of kept) {
        const split = splitOf(dimensions);
        if (found.has(keyOf(metric, day, dimensions)) || !isRead(metric, day, split)) continue;
        points.push({
          metric,
          day,
          dimensions,
          provisional: isOpen(metric, day, split),
          ...(gone === 'zero' ? { value: 0 } : { withheld: true }),
        });
      }
      return points;
    },
  };
}

interface Which {
  readonly metrics: readonly string[];
  /** The word of the source in `metric_snapshots`. */
  readonly source: string;
  readonly subject: Subject;
}

/** What is kept of some days, both included. */
export async function keptOf(
  { trx, orgId }: PortCall<Trx>,
  { product_id }: Pick<CollectorRun, 'product_id'>,
  { metrics, source, subject }: Which,
  days: { readonly from: string; readonly to: string },
): Promise<Kept[]> {
  const { rows } = await sql<Omit<Kept, 'value'> & { value: string | null }>`
    select s.metric_key as metric, s.day::text as day, s.dimensions, s.value, s.provisional
    from metric_snapshots s
    where s.org_id = ${orgId} and s.product_id = ${product_id} and s.source = ${source}
      and s.metric_key = any(${[...metrics]}::text[])
      and s.dimensions ->> ${subject.dimension} = ${subject.name}
      and s.day between ${days.from}::date and ${days.to}::date and ${isCurrent}`.execute(trx);
  return rows.map((row) => ({ ...row, value: row.value === null ? null : Number(row.value) }));
}

/** The first and the last day of some, or null when there is none. */
export function spanOf(days: Iterable<string>): { from: string; to: string } | null {
  const sorted = [...days].sort();
  const [from] = sorted;
  const to = sorted.at(-1);
  return from === undefined || to === undefined ? null : { from, to };
}
