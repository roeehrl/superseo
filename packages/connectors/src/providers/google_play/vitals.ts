/**
 * Android vitals: how often the app fails for its users, by the reporting API. Chapter 11 sections 4.3 and
 * 4.5. A day is one of California, and a figure of 28 days belongs to its last day. Rates are parts of 1.
 *
 * https://developers.google.com/play/developer/reporting/reference/rest
 */
import { z } from 'zod';
import type { ConnectorContext } from '../../core/adapter.ts';
import { readPages } from '../../core/pages.ts';
import { packageName, readSignedIn, reportingHost } from './account.ts';

/** A rate of the day, and the averages of 7 and 28 days that Google weights by the users of each. */
const rate = (ours: string, theirs: string): Record<string, string> => ({
  [ours]: theirs,
  [`${ours}_7d`]: `${theirs}7dUserWeighted`,
  [`${ours}_28d`]: `${theirs}28dUserWeighted`,
});
const percentiles = (theirs: string): Record<string, string> =>
  Object.fromEntries([50, 75, 90, 95, 99].map((part) => [`p${part}`, `${theirs}P${part}`]));

interface MetricSet {
  readonly path: string;
  /** Our name of each metric, and Google's. */
  readonly metrics: Readonly<Record<string, string>>;
  /** What Google always wants the figures of the set divided by. */
  readonly always?: 'startType';
}

const sets = {
  crash: {
    path: 'crashRateMetricSet',
    metrics: {
      ...rate('crash_rate', 'crashRate'),
      ...rate('user_perceived_crash_rate', 'userPerceivedCrashRate'),
    },
  },
  anr: {
    path: 'anrRateMetricSet',
    metrics: { ...rate('anr_rate', 'anrRate'), ...rate('user_perceived_anr_rate', 'userPerceivedAnrRate') },
  },
  stuck_wakelock: {
    path: 'stuckBackgroundWakelockRateMetricSet',
    metrics: rate('stuck_wakelock_rate', 'stuckBgWakelockRate'),
  },
  excessive_wakeup: {
    path: 'excessiveWakeupRateMetricSet',
    metrics: rate('excessive_wakeup_rate', 'excessiveWakeupRate'),
  },
  slow_start: {
    path: 'slowStartRateMetricSet',
    metrics: rate('slow_start_rate', 'slowStartRate'),
    always: 'startType',
  },
  slow_rendering: {
    path: 'slowRenderingRateMetricSet',
    metrics: {
      ...rate('slow_rendering_rate_20fps', 'slowRenderingRate20Fps'),
      ...rate('slow_rendering_rate_30fps', 'slowRenderingRate30Fps'),
    },
  },
  low_memory_kill: {
    path: 'lmkRateMetricSet',
    metrics: rate('user_perceived_lmk_rate', 'userPerceivedLmkRate'),
  },
  // These two may count against the visibility of an app from 15 February 2027.
  memory: { path: 'anonRssAndSwapMemoryUsageMetricSet', metrics: percentiles('anonRssAndSwapMemoryUsage') },
  bitmap_memory: { path: 'bitmapMemoryUsageMetricSet', metrics: percentiles('bitmapMemoryUsage') },
} as const satisfies Readonly<Record<string, MetricSet>>;
export type VitalsSet = keyof typeof sets;
export const vitalsSets = Object.keys(sets) as [VitalsSet, ...VitalsSet[]];

const dimensions = {
  app_version: 'versionCode',
  device_model: 'deviceModel',
  device_type: 'deviceType',
  country: 'countryCode',
  api_level: 'apiLevel',
} as const;
type Dimension = keyof typeof dimensions;

const timeZone = { id: 'America/Los_Angeles' };
const dateSchema = z.object({ year: z.int(), month: z.int(), day: z.int() });

const dayOf = ({ year, month, day }: z.infer<typeof dateSchema>) =>
  new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
const moved = (date: string, days: number) =>
  new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);
const timeOf = (date: string) => {
  const [year, month, day] = date.split('-').map(Number);
  return { year, month, day, timeZone };
};

const freshnessSchema = z.object({
  freshnessInfo: z
    .object({
      freshnesses: z
        .array(z.object({ aggregationPeriod: z.string(), latestEndTime: dateSchema.optional() }))
        .default([]),
    })
    .optional(),
});

/** An empty text is zero, by the definition of `google.type.Decimal`. */
const decimal = z
  .object({ value: z.string().default('') })
  .transform(({ value }) => Number(value))
  .pipe(z.number());
const answerSchema = z.object({
  rows: z
    .array(
      z.object({
        startTime: dateSchema,
        dimensions: z
          .array(
            z.object({
              dimension: z.string(),
              stringValue: z.string().optional(),
              int64Value: z.string().optional(),
            }),
          )
          .default([]),
        metrics: z.array(z.object({ metric: z.string(), decimalValue: decimal.optional() })),
      }),
    )
    .default([]),
  nextPageToken: z.string().optional(),
});
type VitalsRow = z.infer<typeof answerSchema>['rows'][number];

const argsSchema = z
  .strictObject({
    package_name: packageName,
    set: z.enum(vitalsSets),
    from: z.iso.date(),
    /** The last day. Google does not have the newest ones, and `available_to` says up to where it does. */
    to: z.iso.date(),
    by: z.enum(Object.keys(dimensions) as [Dimension, ...Dimension[]]).optional(),
  })
  .refine(({ from, to }) => from <= to, { error: 'It ends before it begins', path: ['to'] });

async function run(context: ConnectorContext, args: z.infer<typeof argsSchema>) {
  const { package_name, set, from, to, by } = args;
  const { path, metrics, always }: MetricSet = sets[set];
  const url = `https://${reportingHost}/v1beta1/apps/${package_name}/${path}`;
  const { body } = await context.http.send({ url, answer: freshnessSchema });
  const latest = body.freshnessInfo?.freshnesses.find(
    ({ aggregationPeriod }) => aggregationPeriod === 'DAILY',
  )?.latestEndTime;
  // The end is the first moment that is not there, as that of the question is.
  const end = latest === undefined ? null : dayOf(latest);
  const about = { set, by: by ?? null, available_to: end === null ? null : moved(end, -1) };
  if (end === null || from >= end) return { ...about, rows: [], is_complete: true };
  // Days that are not there yet are refused when they are asked for.
  const [until = end] = [end, moved(to, 1)].sort();
  const names = Object.entries(metrics);
  const dividedBy = [
    ...(always === undefined ? [] : [always]),
    ...(by === undefined ? [] : [dimensions[by]]),
  ];
  const { items, next } = await readPages<VitalsRow, string>({
    provider: 'google_play',
    most_pages: 10,
    async page(token) {
      const { body: found } = await context.http.send({
        method: 'POST',
        url: `${url}:query`,
        json: {
          timelineSpec: {
            aggregationPeriod: 'DAILY',
            startTime: timeOf(from),
            endTime: timeOf(until),
          },
          ...(dividedBy.length === 0 ? {} : { dimensions: dividedBy }),
          metrics: [...names.map(([, theirs]) => theirs), 'distinctUsers'],
          pageSize: 10_000,
          ...(token === null ? {} : { pageToken: token }),
        },
        // It only asks.
        repeat: 'safe',
        timeout_ms: 60_000,
        answer: answerSchema,
      });
      return { items: found.rows, next: found.nextPageToken || null };
    },
  });
  return {
    ...about,
    rows: items.map((row) => {
      const figureOf = (name: string) =>
        row.metrics.find(({ metric }) => metric === name)?.decimalValue ?? null;
      const partOf = (name: string | undefined) => {
        const found = row.dimensions.find(({ dimension }) => dimension === name);
        return found?.stringValue ?? found?.int64Value ?? null;
      };
      return {
        date: dayOf(row.startTime),
        value: by === undefined ? null : partOf(dimensions[by]),
        /** `COLD`, `WARM` or `HOT`, for `slow_start` alone. */
        start_type: partOf(always),
        /** Google rounds it. The users of two days are partly the same ones, so they are never added up. */
        users: figureOf('distinctUsers'),
        metrics: Object.fromEntries(names.map(([ours, theirs]) => [ours, figureOf(theirs)])),
      };
    }),
    is_complete: next === null,
  };
}

/** A day with too few users has no row, or a row with no figure: withheld, and never zero. */
export const vitals = readSignedIn({ args: argsSchema, capability: 'vitals.read', run });
