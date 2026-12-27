/**
 * The monthly files of Google Play as values. Chapter 11 sections 4.3 and 7, chapter 15 section 7.4. A file is written
 * anew while its month changes, and its days take the place of those that were read before. Small terms and campaigns
 * are one row that Google names "Other", and it stays "Other". One that a file no longer names went into that row, so its
 * number is withheld and is no zero.
 */
import { z } from 'zod';
import { addDays } from '../api.ts';
import type { Point } from '../collecting/index.ts';
import { createTally, type Kept, type Split, type Subject } from './splits.ts';

export const playMetrics = ['play.listing_visitors', 'play.installs'] as const;

const breakdowns = ['country', 'traffic_source'] as const;
export type Breakdown = (typeof breakdowns)[number];
export const isBreakdown = (name: string | null): name is Breakdown =>
  (breakdowns as readonly (string | null)[]).includes(name);

/** What each file divides its days by. */
const splitsOf = {
  country: ['country'],
  traffic_source: ['traffic_source', 'search_term', 'utm_source', 'utm_campaign'],
} as const satisfies Record<Breakdown, readonly string[]>;

export const filesShape = z.object({
  files: z.array(z.object({ breakdown: z.string().nullable(), month: z.string(), generation: z.string() })),
});
export const performanceShape = z.object({
  generation: z.string(),
  rows: z.array(
    z.object({
      date: z.iso.date(),
      country: z.string().nullable(),
      traffic_source: z.string().nullable(),
      search_term: z.string().nullable(),
      utm_source: z.string().nullable(),
      utm_campaign: z.string().nullable(),
      visitors: z.number(),
      acquisitions: z.number(),
    }),
  ),
});
export interface ReadMonth {
  readonly breakdown: Breakdown;
  readonly month: string;
  /** Where a month has one file alone, the day's total comes from that one. */
  readonly has_totals: boolean;
  readonly generation: string;
  readonly rows: z.infer<typeof performanceShape>['rows'];
}

/** A file is 3 to 7 days late, so a day that is older than this is final. */
export const settlesAfterDays = 7;

/** What was read of a file last: which writing of it, and the day from which its last days are final. */
export const readBefore = z.record(
  z.string(),
  z.object({ generation: z.string(), final_on: z.iso.date().nullable() }),
);
export type ReadBefore = z.infer<typeof readBefore>;
export const fileKey = ({ month, breakdown }: Pick<ReadMonth, 'month' | 'breakdown'>) =>
  `${month} ${breakdown}`;

/** Read again: a file that was written anew, and one whose last days were not final and are by now. */
export const isDue = (
  before: ReadBefore,
  file: Pick<ReadMonth, 'month' | 'breakdown' | 'generation'>,
  today: string,
): boolean => {
  const read = before[fileKey(file)];
  if (read === undefined || read.generation !== file.generation) return true;
  return read.final_on !== null && read.final_on <= today;
};

export function finalOn({ rows }: ReadMonth, today: string): string | null {
  const last = rows
    .map(({ date }) => date)
    .sort()
    .at(-1);
  if (last === undefined) return null;
  const day = addDays(last, settlesAfterDays);
  return day <= today ? null : day;
}

export function playPoints(
  subject: Subject,
  months: readonly ReadMonth[],
  kept: readonly Kept[],
  today: string,
): Point[] {
  const tally = createTally(subject);
  const read = new Set<string>();
  for (const { breakdown, has_totals, rows } of months) {
    for (const row of rows) {
      const counts = [
        ['play.listing_visitors', row.visitors],
        ['play.installs', row.acquisitions],
      ] as const;
      const splits: Split[] = [...(has_totals ? [null] : []), ...splitsOf[breakdown]];
      for (const split of splits) {
        read.add(`${row.date} ${split}`);
        const name = split === null ? null : row[split as keyof typeof row];
        for (const [metric, value] of counts)
          tally.add(metric, row.date, split, name as string | null, value);
      }
    }
  }
  return tally.points({
    kept,
    gone: 'withheld',
    isRead: (_metric, day, split) => read.has(`${day} ${split}`),
    isOpen: (_metric, day) => day > addDays(today, -settlesAfterDays),
  });
}
