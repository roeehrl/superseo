/**
 * The metrics and the standing of an extension in the Chrome Web Store. Chapter 11 sections 4.3 and 7, chapter 15
 * section 7.4. The API divides a day by one dimension for each call, so each split is a report of its own.
 */
import { z } from 'zod';
import type { Point } from '../collecting/index.ts';
import { createTally, type Kept, type Subject } from './splits.ts';
import type { StoreFinding } from './store_findings.ts';

const metricOf = {
  impressions: 'cws.impressions',
  page_views: 'cws.page_views',
  installs: 'cws.installs',
  uninstalls: 'cws.uninstalls',
  users_7d: 'cws.users',
} as const;
type Asked = keyof typeof metricOf;
const asked = Object.keys(metricOf) as [Asked, ...Asked[]];
export const chromeMetrics: readonly string[] = Object.values(metricOf);
/** People are not divided: one who came by two ways would be counted twice. */
export const divided = [
  'impressions',
  'page_views',
  'installs',
  'uninstalls',
] as const satisfies readonly Asked[];
export const dimensions = ['install_source', 'utm_source', 'utm_campaign'] as const;

export const metricsShape = z.object({
  rows: z.array(
    z.object({
      date: z.iso.date(),
      dimension_value: z.string().nullable(),
      metric: z.enum(asked),
      value: z.number(),
    }),
  ),
  cut_off: z.boolean(),
  not_available: z.array(z.string()),
});
export interface ReadSplit {
  readonly dimension: (typeof dimensions)[number] | null;
  readonly found: z.infer<typeof metricsShape>;
}

export function chromePoints(
  subject: Subject,
  splits: readonly ReadSplit[],
  kept: readonly Kept[],
  isOpen: (day: string) => boolean,
): Point[] {
  const tally = createTally(subject);
  for (const { dimension, found } of splits) {
    for (const { metric, date, dimension_value, value } of found.rows) {
      tally.add(metricOf[metric], date, dimension, dimension_value, value);
    }
  }
  const days = new Set(
    splits.find(({ dimension }) => dimension === null)?.found.rows.map(({ date }) => date),
  );
  return tally.points({
    kept,
    gone: 'zero',
    // Only a day that the store gives now, and a split that it gives whole.
    isRead(metric, day, split) {
      const found = splits.find(({ dimension }) => dimension === split)?.found;
      const isGiven = found?.not_available.every((name) => metricOf[name as Asked] !== metric) ?? false;
      return split !== null && days.has(day) && isGiven && found?.cut_off === false;
    },
    isOpen: (_metric, day) => isOpen(day),
  });
}

export const statusShape = z.object({
  published: z.object({ state: z.string() }).nullable(),
  submitted: z.object({ state: z.string() }).nullable(),
  is_taken_down: z.boolean(),
  is_warned: z.boolean(),
});
export type Status = z.infer<typeof statusShape>;

export function standingOf({ published, submitted, is_taken_down, is_warned }: Status): StoreFinding {
  const check = 'store_standing' as const;
  const look = 'The Developer Dashboard says why.';
  if (is_taken_down) {
    return {
      check,
      result: 'fail',
      severity: 'serious',
      what: `The Chrome Web Store took the extension down: nobody can install it. ${look}`,
    };
  }
  if (is_warned) {
    return {
      check,
      result: 'warn',
      severity: 'serious',
      what: `The Chrome Web Store warned the extension, and takes it down if nothing is changed. ${look}`,
    };
  }
  if (submitted?.state === 'rejected') {
    return {
      check,
      result: 'warn',
      severity: 'minor',
      what: `The Chrome Web Store refused the version that was sent in last. ${look}`,
    };
  }
  const isShown = published?.state === 'published';
  return {
    check,
    result: isShown ? 'pass' : 'could_not_check',
    ...(isShown ? {} : { result_reason: 'The extension is not published to everybody' }),
    severity: 'note',
    what: isShown
      ? 'The extension is published, with no warning of the store.'
      : 'The Chrome Web Store shows no published version to everybody.',
  };
}
