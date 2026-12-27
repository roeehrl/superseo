import { createTestClock, createTestIds } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import { createContext, createMintCache } from '../src/core/context.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/crux/index.ts';

const app = { client_id: 'made-up-client', api_key: 'made-up-google-api-key-000222' };
const records = 'https://chromeuxreport.googleapis.com/v1/records';
const metrics = ['largest_contentful_paint', 'interaction_to_next_paint', 'cumulative_layout_shift'];
const origin = 'https://shop.example';

const recording = (
  name: string,
  method: 'queryRecord' | 'queryHistoryRecord',
  body: Record<string, unknown>,
  status: number,
  json: unknown,
): Recording => ({
  provider: 'crux',
  name,
  origin: 'written',
  recorded_at: null,
  source: 'https://developer.chrome.com/docs/crux/api and https://developer.chrome.com/docs/crux/history-api',
  exchanges: [
    {
      request: { method: 'POST', url: `${records}:${method}`, body: { ...body, metrics } },
      response: { status, headers: { 'content-type': 'application/json; charset=UTF-8' }, json },
    },
  ],
});

const noData = {
  error: { code: 404, message: 'chrome ux report data not found', status: 'NOT_FOUND' },
};
const bins = (bounds: [unknown, unknown, unknown], densities: [number, number, number]) => [
  { start: bounds[0], end: bounds[1], density: densities[0] },
  { start: bounds[1], end: bounds[2], density: densities[1] },
  { start: bounds[2], density: densities[2] },
];
const day = (year: number, month: number, of: number) => ({ year, month, day: of });

const current = recording(
  'a record of a page',
  'queryRecord',
  { url: `${origin}/a#b`, formFactor: 'PHONE' },
  200,
  {
    record: {
      key: { formFactor: 'PHONE', url: `${origin}/a` },
      metrics: {
        largest_contentful_paint: {
          histogram: bins([0, 2500, 4000], [0.91, 0.06, 0.03]),
          percentiles: { p75: 1800 },
        },
        cumulative_layout_shift: {
          histogram: bins(['0.00', '0.10', '0.25'], [0.8, 0.15, 0.05]),
          percentiles: { p75: '0.07' },
        },
      },
      collectionPeriod: { firstDate: day(2026, 12, 13), lastDate: day(2027, 1, 9) },
    },
    urlNormalizationDetails: { originalUrl: `${origin}/a#b`, normalizedUrl: `${origin}/a` },
  },
);

const series = (densities: [unknown[], unknown[], unknown[]], p75s: unknown[]) => ({
  histogramTimeseries: densities.map((given, at) => ({ start: at, densities: given })),
  percentilesTimeseries: { p75s },
});
const past = recording(
  'two readings of a site',
  'queryHistoryRecord',
  { origin, collectionPeriodCount: 2 },
  200,
  {
    record: {
      key: { origin },
      metrics: {
        largest_contentful_paint: series(
          [
            ['NaN', 0.9],
            ['NaN', 0.07],
            ['NaN', 0.03],
          ],
          [null, 1900],
        ),
        cumulative_layout_shift: series(
          [
            [0.7, 0.8],
            [0.2, 0.15],
            [0.1, 0.05],
          ],
          ['0.12', '0.05'],
        ),
      },
      collectionPeriods: [
        { firstDate: day(2026, 12, 6), lastDate: day(2027, 1, 2) },
        { firstDate: day(2026, 12, 13), lastDate: day(2027, 1, 9) },
      ],
    },
  },
);

describeConnector(connector, {
  credential: null,
  app,
  check: {
    recording: recording('the check', 'queryRecord', { origin: 'https://example.com' }, 404, noData),
    works: ['field.read'],
  },
  reads: {
    record: {
      args: { target: { url: `${origin}/a#b` }, form_factor: 'PHONE' },
      recording: current,
      answer: {
        found: true,
        normalized_url: `${origin}/a`,
        first_date: '2026-12-13',
        last_date: '2027-01-09',
        metrics: {
          lcp: { p75: 1800, good: 0.91, needs_improvement: 0.06, poor: 0.03 },
          inp: null,
          cls: { p75: 0.07, good: 0.8, needs_improvement: 0.15, poor: 0.05 },
        },
      },
      needs: ['record', 'record.collectionPeriod', 'record.metrics'],
    },
    history: {
      args: { target: { origin }, periods: 2 },
      recording: past,
      answer: {
        found: true,
        normalized_url: null,
        periods: [
          {
            first_date: '2026-12-06',
            last_date: '2027-01-02',
            metrics: {
              lcp: { p75: null, good: null, needs_improvement: null, poor: null },
              inp: null,
              cls: { p75: 0.12, good: 0.7, needs_improvement: 0.2, poor: 0.1 },
            },
          },
          {
            first_date: '2026-12-13',
            last_date: '2027-01-09',
            metrics: {
              lcp: { p75: 1900, good: 0.9, needs_improvement: 0.07, poor: 0.03 },
              inp: null,
              cls: { p75: 0.05, good: 0.8, needs_improvement: 0.15, poor: 0.05 },
            },
          },
        ],
      },
      needs: ['record', 'record.collectionPeriods', 'record.metrics'],
    },
  },
  writes: {},
});

function setUp(fetch: typeof globalThis.fetch) {
  const clock = createTestClock();
  const { context } = createContext(
    {
      fetch,
      rates: { take: async () => ({ ok: true }) },
      clock,
      ids: createTestIds(),
      mints: createMintCache(),
    },
    connector,
    { orgId: 'a0000000-0000-4000-8000-000000000000', app },
  );
  const { record, history } = connector.reads;
  return {
    record: () => drive(clock, record.run(context, record.args.parse({ target: { origin } }))),
    history: () => drive(clock, history.run(context, history.args.parse({ target: { origin } }))),
  };
}

describe('the Chrome UX Report', () => {
  test('answers that there is no record, which is too little traffic and no failure', async () => {
    const none = () => replay(recording('no data', 'queryRecord', { origin }, 404, noData)).fetch;
    await expect(setUp(none()).record()).resolves.toEqual({ found: false });
    const noPast = replay(
      recording('no past', 'queryHistoryRecord', { origin, collectionPeriodCount: 25 }, 404, noData),
    );
    await expect(setUp(noPast.fetch).history()).resolves.toEqual({ found: false });
  });

  test('does not take any other 404 for a page without a record', async () => {
    const wrong = (async () => new Response('Not here', { status: 404 })) as typeof globalThis.fetch;
    await expect(setUp(wrong).record()).rejects.toMatchObject({ kind: 'not_found' });
  });

  test('takes a wrong key as a fault of the platform and keeps it out of the error', async () => {
    const refused = (async () =>
      Response.json(
        {
          error: {
            code: 400,
            message: `API key not valid: ${app.api_key}`,
            status: 'INVALID_ARGUMENT',
            details: [{ reason: 'API_KEY_INVALID' }],
          },
        },
        { status: 400 },
      )) as typeof globalThis.fetch;
    const error = await setUp(refused)
      .record()
      .then(
        () => null,
        (reason: Error) => reason,
      );
    expect(error).toMatchObject({ kind: 'app_refused' });
    expect(error?.message).not.toContain(app.api_key);
  });

  test('refuses a series that does not fit its periods', async () => {
    const short = structuredClone(past);
    const answered = short.exchanges[0]?.response.json as { record: { collectionPeriods: unknown[] } };
    answered.record.collectionPeriods.pop();
    const played = replay({
      ...short,
      exchanges: short.exchanges.map((exchange) => ({
        ...exchange,
        request: { ...exchange.request, body: { origin, collectionPeriodCount: 25, metrics } },
      })),
    });
    await expect(setUp(played.fetch).history()).rejects.toMatchObject({ kind: 'unexpected_answer' });
  });

  test('asks for one address or one origin, and for at most 40 readings', () => {
    const { args } = connector.reads.history;
    expect(args.safeParse({ target: { origin, url: origin } }).success).toBe(false);
    expect(args.safeParse({ target: { origin }, periods: 41 }).success).toBe(false);
  });
});
