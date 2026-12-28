/**
 * How often an app fails for its users, against the two gates of Google Play. Chapter 11 sections 2 row 4 and 7,
 * chapter 08 `store.vitals`. Above a gate over 28 days Play may show the app less, and no work on the listing helps
 * until that is mended. A 7-day rate above the gate is told before the 28 days are.
 */
import { z } from 'zod';
import type { StoreFinding } from './store_findings.ts';

export const vitalsSets = [
  'crash',
  'anr',
  'stuck_wakelock',
  'excessive_wakeup',
  'slow_start',
  'slow_rendering',
  'low_memory_kill',
  'memory',
  'bitmap_memory',
] as const;
export type VitalsSet = (typeof vitalsSets)[number];

export const vitalsShape = z.object({
  available_to: z.iso.date().nullable(),
  rows: z.array(
    z.object({
      date: z.iso.date(),
      start_type: z.string().nullable(),
      users: z.number().nullable(),
      metrics: z.record(z.string(), z.number().nullable()),
    }),
  ),
});
export type Vitals = z.infer<typeof vitalsShape>;

/** The newest day of a set with its users. A rate that Google withheld is null. */
export interface LatestVitals {
  readonly available_to: string | null;
  readonly rows: Vitals['rows'];
}
export function latestOf({ available_to, rows }: Vitals): LatestVitals {
  const last = rows
    .map(({ date }) => date)
    .sort()
    .at(-1);
  return { available_to, rows: rows.filter(({ date }) => date === last) };
}

export const gates = [
  {
    check: 'vitals_crash',
    set: 'crash',
    metric: 'user_perceived_crash_rate',
    name: 'crash rate',
    gate: 0.0109,
  },
  {
    check: 'vitals_not_responding',
    set: 'anr',
    metric: 'user_perceived_anr_rate',
    name: 'not-responding rate',
    gate: 0.0047,
  },
] as const;

const percent = (rate: number): string => `${(rate * 100).toFixed(2)}%`;

export function findingOf(
  { check, metric, name, gate }: (typeof gates)[number],
  { rows }: LatestVitals,
): StoreFinding {
  const [row] = rows;
  const over28 = row?.metrics[`${metric}_28d`] ?? null;
  const over7 = row?.metrics[`${metric}_7d`] ?? null;
  if (row === undefined || over28 === null) {
    return {
      check,
      result: 'could_not_check',
      result_reason: 'Too few people used the app for Google to give the rate',
      severity: 'note',
      what: `Google Play gives no ${name} of 28 days for this app.`,
    };
  }
  const read = `The user-perceived ${name} was ${percent(over28)} over the 28 days to ${row.date}`;
  if (over28 > gate) {
    return {
      check,
      result: 'fail',
      severity: 'serious',
      what: `${read}, above the ${percent(gate)} from which Google Play may show the app less. No work on the listing will help until it is fixed.`,
    };
  }
  if (over7 !== null && over7 > gate) {
    return {
      check,
      result: 'warn',
      severity: 'minor',
      what: `${read}, and ${percent(over7)} over the last 7. If that goes on it passes the ${percent(gate)} from which Google Play may show the app less.`,
    };
  }
  return {
    check,
    result: 'pass',
    severity: 'note',
    what: `${read}, under the ${percent(gate)} of Google Play.`,
  };
}
