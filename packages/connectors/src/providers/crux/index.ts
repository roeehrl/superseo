/**
 * Chrome UX Report API: the field Core Web Vitals of a page or of a whole site, now and over time. Chapter
 * 09 sections 4 and 5.1, chapter 15 section 7.2.
 *
 * A record is a rolling 28 days of real visitors. Where there is none the page has too little traffic,
 * which is an answer and no failure.
 *
 * https://developer.chrome.com/docs/crux/api and https://developer.chrome.com/docs/crux/history-api
 */
import { z } from 'zod';
import { type ConnectorContext, defineConnector, read } from '../../core/adapter.ts';
import { ConnectorError, isConnectorError } from '../../core/errors.ts';
import { googleApp, googleDay } from '../google/app.ts';
import { readKeyError } from '../google/errors.ts';
import { authorizeWithKey } from '../google/key.ts';

const provider = 'crux';
const endpoint = 'https://chromeuxreport.googleapis.com/v1/records';

const coreWebVitals = [
  'largest_contentful_paint',
  'interaction_to_next_paint',
  'cumulative_layout_shift',
] as const;

/** Layout shift comes as a decimal in a string, and a period with no data as null or "NaN". */
const measure = z
  .union([z.number(), z.string(), z.null()])
  .transform((given) => {
    if (given === null || given === 'NaN') return null;
    return Number(given);
  })
  .refine((value) => value === null || Number.isFinite(value));

const day = z.object({ year: z.int(), month: z.int(), day: z.int() });
const period = z.object({ firstDate: day, lastDate: day });
const dateOf = ({ year, month, day: of }: z.infer<typeof day>) =>
  `${year}-${String(month).padStart(2, '0')}-${String(of).padStart(2, '0')}`;
const spanOf = ({ firstDate, lastDate }: z.infer<typeof period>) => ({
  first_date: dateOf(firstDate),
  last_date: dateOf(lastDate),
});

const normalization = z.object({ normalizedUrl: z.string() }).optional();

const recordSchema = z.object({
  record: z.object({
    collectionPeriod: period,
    metrics: z.record(
      z.string(),
      z.object({
        /** Three bins: good, needs improvement, poor. */
        histogram: z.array(z.object({ density: measure.optional() })).length(3),
        percentiles: z.object({ p75: measure }),
      }),
    ),
  }),
  urlNormalizationDetails: normalization,
});

const historySchema = z.object({
  record: z.object({
    collectionPeriods: z.array(period),
    metrics: z.record(
      z.string(),
      z.object({
        histogramTimeseries: z.array(z.object({ densities: z.array(measure) })).length(3),
        percentilesTimeseries: z.object({ p75s: z.array(measure) }),
      }),
    ),
  }),
  urlNormalizationDetails: normalization,
});

const address = z.url({ protocol: /^https?$/ });
/** One page, or all pages of an origin such as `https://shop.example`. */
const target = z.union([z.strictObject({ url: address }), z.strictObject({ origin: address })]);
/** Left out: all devices together. */
const formFactor = z.enum(['PHONE', 'DESKTOP', 'TABLET']).optional();

const recordArgs = z.strictObject({ target, form_factor: formFactor });
const historyArgs = z.strictObject({
  target,
  form_factor: formFactor,
  /** How many weekly readings back. The API gives up to 40. */
  periods: z.int().min(1).max(40).default(25),
});

/** The 75th percentile, and the shares of page loads that were good, middling and poor. */
export interface Vital {
  readonly p75: number | null;
  readonly good: number | null;
  readonly needs_improvement: number | null;
  readonly poor: number | null;
}

export interface Vitals {
  /** Milliseconds. Null: the record has nothing of this measure. */
  readonly lcp: Vital | null;
  readonly inp: Vital | null;
  /** A score with no unit. */
  readonly cls: Vital | null;
}

export type FieldRecord =
  | { readonly found: false }
  | {
      readonly found: true;
      /** The address that the data is of, where Google read the one asked for as another. */
      readonly normalized_url: string | null;
      readonly first_date: string;
      readonly last_date: string;
      readonly metrics: Vitals;
    };

export type FieldHistory =
  | { readonly found: false }
  | {
      readonly found: true;
      readonly normalized_url: string | null;
      /** Oldest first. Each is 28 days, and begins a week after the one before. */
      readonly periods: readonly { first_date: string; last_date: string; metrics: Vitals }[];
    };

/** Null for a page with no record, which Google answers with 404. */
async function ask<Answer>(
  context: ConnectorContext,
  method: 'queryRecord' | 'queryHistoryRecord',
  json: Record<string, unknown>,
  answer: z.ZodType<Answer>,
): Promise<Answer | null> {
  try {
    const { body } = await context.http.send({
      method: 'POST',
      url: `${endpoint}:${method}`,
      json: { ...json, metrics: coreWebVitals },
      // It only asks.
      repeat: 'safe',
      answer,
    });
    return body;
  } catch (error) {
    if (isConnectorError(error, 'not_found') && error.code === 'NOT_FOUND') return null;
    throw error;
  }
}

const asked = ({ target: of, form_factor }: z.infer<typeof recordArgs>) => ({
  ...of,
  ...(form_factor === undefined ? {} : { formFactor: form_factor }),
});

const vitals = (of: (metric: (typeof coreWebVitals)[number]) => Vital | null): Vitals => ({
  lcp: of('largest_contentful_paint'),
  inp: of('interaction_to_next_paint'),
  cls: of('cumulative_layout_shift'),
});

async function record(context: ConnectorContext, args: z.infer<typeof recordArgs>): Promise<FieldRecord> {
  const body = await ask(context, 'queryRecord', asked(args), recordSchema);
  if (body === null) return { found: false };
  const { metrics, collectionPeriod } = body.record;
  return {
    found: true,
    normalized_url: body.urlNormalizationDetails?.normalizedUrl ?? null,
    ...spanOf(collectionPeriod),
    metrics: vitals((name) => {
      const metric = metrics[name];
      if (metric === undefined) return null;
      const [good, middle, poor] = metric.histogram.map(({ density }) => density ?? 0);
      return {
        p75: metric.percentiles.p75,
        good: good ?? null,
        needs_improvement: middle ?? null,
        poor: poor ?? null,
      };
    }),
  };
}

async function history(context: ConnectorContext, args: z.infer<typeof historyArgs>): Promise<FieldHistory> {
  const { periods: count, ...of } = args;
  const body = await ask(
    context,
    'queryHistoryRecord',
    { ...asked(of), collectionPeriodCount: count },
    historySchema,
  );
  if (body === null) return { found: false };
  const { metrics, collectionPeriods } = body.record;
  const lengths = Object.values(metrics).flatMap((metric) => [
    metric.percentilesTimeseries.p75s.length,
    ...metric.histogramTimeseries.map(({ densities }) => densities.length),
  ]);
  if (lengths.some((length) => length !== collectionPeriods.length)) {
    throw new ConnectorError(
      'unexpected_answer',
      'The answer of Chrome UX Report is not as expected: a series does not fit its collectionPeriods',
      { provider },
    );
  }
  return {
    found: true,
    normalized_url: body.urlNormalizationDetails?.normalizedUrl ?? null,
    periods: collectionPeriods.map((span, at) => ({
      ...spanOf(span),
      metrics: vitals((name) => {
        const metric = metrics[name];
        if (metric === undefined) return null;
        const [good, middle, poor] = metric.histogramTimeseries.map(({ densities }) => densities[at] ?? null);
        return {
          p75: metric.percentilesTimeseries.p75s[at] ?? null,
          good: good ?? null,
          needs_improvement: middle ?? null,
          poor: poor ?? null,
        };
      }),
    })),
  };
}

export default defineConnector({
  provider,
  app: 'google',
  platform_app: googleApp,
  app_quotas: [googleDay('Chrome UX Report')],
  hosts: ['chromeuxreport.googleapis.com'],
  capabilities: ['field.read'],
  // One project, one quota for both methods, and all organizations share the platform's one.
  limits: [{ name: 'queries', scope: 'app', amount: 150, per_ms: 60_000 }],
  credential_place: 'none',
  connect: { kind: 'none' },
  authorize: (context, request) => authorizeWithKey(provider, context, request),
  readError: readKeyError,
  /** An origin with no record answers 404, which shows as well that the key is taken. */
  async check(context) {
    await record(context, { target: { origin: 'https://example.com' } });
    return { capabilities: { 'field.read': { state: 'works' } }, quota_used: null };
  },
  reads: {
    record: read({ args: recordArgs, capability: 'field.read', run: record }),
    history: read({ args: historyArgs, capability: 'field.read', run: history }),
  },
  writes: {},
});
