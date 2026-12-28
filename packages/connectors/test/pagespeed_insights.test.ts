import { createTestClock, createTestIds } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import { createContext, createMintCache } from '../src/core/context.ts';
import type { Recording } from '../src/core/recording.ts';
import { replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/pagespeed_insights/index.ts';

const app = { client_id: 'made-up-client', api_key: 'made-up-google-api-key-000111' };
const endpoint = 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed';
const asked = (url: string, strategy: string) =>
  `${endpoint}?url=${encodeURIComponent(url)}&strategy=${strategy}&category=performance`;

const audit = (id: string, numericValue: number | null) => ({
  id,
  title: id,
  score: numericValue === null ? null : 0.9,
  scoreDisplayMode: numericValue === null ? 'error' : 'numeric',
  ...(numericValue === null ? {} : { numericValue }),
});
const run = (url: string, lcp: number | null, more: Record<string, unknown> = {}) => ({
  captchaResult: 'CAPTCHA_NOT_NEEDED',
  kind: 'pagespeedonline#result',
  id: url,
  analysisUTCTimestamp: '2027-01-12T09:00:30.000Z',
  lighthouseResult: {
    requestedUrl: url,
    finalUrl: url,
    finalDisplayedUrl: url,
    fetchTime: '2027-01-12T09:00:05.000Z',
    lighthouseVersion: '13.0.0',
    runWarnings: [],
    categories: { performance: { id: 'performance', title: 'Performance', score: 0.87 } },
    audits: {
      'largest-contentful-paint': audit('largest-contentful-paint', lcp),
      'cumulative-layout-shift': audit('cumulative-layout-shift', 0.04249),
      'total-blocking-time': audit('total-blocking-time', 130.5),
      'first-contentful-paint': audit('first-contentful-paint', 1100.2),
      'speed-index': audit('speed-index', 2049.6),
    },
    ...more,
  },
});

const recording = (name: string, url: string, status: number, json: unknown): Recording => ({
  provider: 'pagespeed_insights',
  name,
  origin: 'written',
  recorded_at: null,
  source: 'https://developers.google.com/speed/docs/insights/v5/reference/pagespeedapi/runpagespeed',
  exchanges: [
    {
      request: { method: 'GET', url },
      response: { status, headers: { 'content-type': 'application/json' }, json },
    },
  ],
});

const page = 'https://shop.example/pricing';
const measured = recording('a lab run', asked(page, 'mobile'), 200, run(page, 2310.4));

describeConnector(connector, {
  credential: null,
  app,
  check: {
    recording: recording(
      'the check',
      asked('https://example.com/', 'mobile'),
      200,
      run('https://example.com/', 800),
    ),
    works: ['lab.read'],
  },
  reads: {
    lab_run: {
      args: { url: page },
      recording: measured,
      answer: {
        url: page,
        final_url: page,
        strategy: 'mobile',
        fetched_at: '2027-01-12T09:00:05.000Z',
        lighthouse_version: '13.0.0',
        performance_score: 0.87,
        lcp_ms: 2310,
        cls: 0.042,
        total_blocking_time_ms: 131,
        fcp_ms: 1100,
        speed_index_ms: 2050,
        warnings: [],
      },
      needs: [
        'lighthouseResult',
        'lighthouseResult.audits',
        'lighthouseResult.audits.largest-contentful-paint',
        'lighthouseResult.categories.performance.score',
      ],
    },
  },
  writes: {},
});

function call(
  answers: Recording | (() => Response | Promise<Response>),
  given: Record<string, unknown> | null = app,
) {
  const clock = createTestClock();
  const played = typeof answers === 'function' ? null : replay(answers);
  const sent: Headers[] = [];
  let count = 0;
  const fetch = (async (...request: Parameters<typeof globalThis.fetch>) => {
    count += 1;
    sent.push(new Headers(request[1]?.headers));
    return played === null ? (answers as () => Response)() : played.fetch(...request);
  }) as typeof globalThis.fetch;
  const { context } = createContext(
    {
      fetch,
      rates: { take: async () => ({ ok: true }) },
      clock,
      ids: createTestIds(),
      mints: createMintCache(),
    },
    connector,
    { orgId: 'a0000000-0000-4000-8000-000000000000', app: given },
  );
  const operation = connector.reads.lab_run;
  const work = () =>
    drive(clock, operation.run(context, operation.args.parse({ url: page, strategy: 'mobile' })));
  return { work, sent, count: () => count, url: () => played?.asked[0]?.request.url };
}

const googleError = (code: number, status: string, reason: string, message: string) => () =>
  Response.json(
    {
      error: {
        code,
        message,
        status,
        details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason }],
      },
    },
    { status: code, headers: { date: 'Tue, 12 Jan 2027 09:00:00 GMT' } },
  );

describe('PageSpeed Insights', () => {
  test('sends the key in a header and never in the address', async () => {
    const { work, sent, url } = call(measured);
    await work();
    expect(sent[0]?.get('x-goog-api-key')).toBe(app.api_key);
    expect(url()).not.toContain(app.api_key);
  });

  test('says that the platform has no key, and sends nothing', async () => {
    const { work, count } = call(measured, { client_id: 'made-up-client' });
    await expect(work()).rejects.toMatchObject({ kind: 'not_connected' });
    expect(count()).toBe(0);
  });

  test('takes a wrong key as a fault of the platform, without repeating it', async () => {
    const { work, count } = call(
      googleError(
        400,
        'INVALID_ARGUMENT',
        'API_KEY_INVALID',
        `API key not valid: ${app.api_key}. Please pass a valid API key.`,
      ),
    );
    const error = await work().then(
      () => null,
      (reason: Error) => reason,
    );
    expect(error).toMatchObject({ kind: 'app_refused', code: 'API_KEY_INVALID' });
    expect(error?.message).not.toContain(app.api_key);
    expect(count()).toBe(1);
  });

  test.each([
    ['in winter', '2027-01-12T09:00:00Z', '2027-01-13T08:00:00Z'],
    ['in summer', '2027-07-13T06:59:59Z', '2027-07-13T07:00:00Z'],
    ['on the day that summer time ends', '2026-11-01T07:30:00Z', '2026-11-02T08:00:00Z'],
    ['on the day that summer time begins', '2026-03-08T09:00:00Z', '2026-03-09T07:00:00Z'],
    ['on the last day of the year', '2027-01-01T07:30:00Z', '2027-01-01T08:00:00Z'],
  ])('waits for the next day in California when the day’s quota is spent %s', async (_, now, again) => {
    const { work } = call(() =>
      Response.json(
        {
          error: {
            code: 429,
            status: 'RESOURCE_EXHAUSTED',
            details: [
              { reason: 'RATE_LIMIT_EXCEEDED', metadata: { quota_limit: 'defaultPerDayPerProject' } },
            ],
          },
        },
        { status: 429, headers: { date: new Date(now).toUTCString() } },
      ),
    );
    await expect(work()).rejects.toMatchObject({ kind: 'quota_spent', retry_at: new Date(again) });
  });

  const lighthouseError = (code: string) => () =>
    Response.json(
      { error: { code: 500, message: `Lighthouse returned error: ${code}. It did not work.` } },
      { status: 500 },
    );
  const runtimeError = (code: string) =>
    recording(
      `the runtime error ${code}`,
      asked(page, 'mobile'),
      200,
      run(page, null, { runtimeError: { code, message: 'It did not work' } }),
    );

  test.each([
    'CHROME_INTERSTITIAL_ERROR',
    'DNS_FAILURE',
    'ERRORED_DOCUMENT_REQUEST',
    'FAILED_DOCUMENT_REQUEST',
    'INSECURE_DOCUMENT_REQUEST',
    'INVALID_URL',
    'NOT_HTML',
    'NO_DOCUMENT_REQUEST',
    'NO_FCP',
    'PAGE_HUNG',
  ])('gives up at once on a page with the fault %s, in both forms of the answer', async (code) => {
    const refused = call(lighthouseError(code));
    await expect(refused.work()).rejects.toMatchObject({ kind: 'invalid', code, may_pass: false });
    expect(refused.count()).toBe(1);
    await expect(call(runtimeError(code)).work()).rejects.toMatchObject({ kind: 'invalid', code });
  });

  test.each([
    'TRACING_ALREADY_STARTED',
    'NO_NAVSTART',
    'PROTOCOL_TIMEOUT',
    'TARGET_CRASHED',
    'UNKNOWN_ERROR',
  ])('says that the run may work later after %s, a failure of the measuring', async (code) => {
    const failed = { kind: 'unavailable', code, may_pass: true };
    await expect(call(lighthouseError(code)).work()).rejects.toMatchObject(failed);
    await expect(call(runtimeError(code)).work()).rejects.toMatchObject(failed);
  });

  test('gives null for a measure that was not taken', async () => {
    const partly = recording('no paint', asked(page, 'mobile'), 200, run(page, null));
    await expect(call(partly).work()).resolves.toMatchObject({ lcp_ms: null, cls: 0.042 });
  });

  test('takes only addresses of the web', () => {
    expect(connector.reads.lab_run.args.safeParse({ url: 'file:///etc/passwd' }).success).toBe(false);
  });
});
