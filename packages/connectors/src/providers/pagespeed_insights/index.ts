/**
 * PageSpeed Insights API v5: one Lighthouse lab run of one page. Chapter 09 sections 4 and 5.1.
 *
 * Only the lab run is read. The field data that the answer also carries is left alone, because Google plans
 * to remove it, and the Chrome UX Report is where field data comes from.
 *
 * https://developers.google.com/speed/docs/insights/v5/reference/pagespeedapi/runpagespeed
 */
import { z } from 'zod';
import { type ConnectorContext, defineConnector, read } from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import type { FailedAnswer, ReadError } from '../../core/http.ts';
import { googleApp, googleDay } from '../google/app.ts';
import { readKeyError } from '../google/errors.ts';
import { authorizeWithKey } from '../google/key.ts';

const provider = 'pagespeed_insights';
const endpoint = 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed';
/** A lab run loads the page and measures it, which often takes most of a minute. */
const runLastsMs = 120_000;

const audit = z.object({ numericValue: z.number().nonnegative().optional() });
const answerSchema = z.object({
  lighthouseResult: z.object({
    requestedUrl: z.string(),
    finalUrl: z.string().optional(),
    finalDisplayedUrl: z.string().optional(),
    fetchTime: z.string(),
    lighthouseVersion: z.string(),
    runWarnings: z.array(z.string()).optional(),
    runtimeError: z.object({ code: z.string().optional(), message: z.string().optional() }).optional(),
    categories: z
      .object({ performance: z.object({ score: z.number().min(0).max(1).nullable() }) })
      .optional(),
    audits: z
      .object({
        'largest-contentful-paint': audit,
        'cumulative-layout-shift': audit,
        'total-blocking-time': audit,
        'first-contentful-paint': audit,
        'speed-index': audit,
      })
      .optional(),
  }),
});

const argsSchema = z.strictObject({
  url: z.url({ protocol: /^https?$/ }),
  /** The design reads a simulated phone. */
  strategy: z.enum(['mobile', 'desktop']).default('mobile'),
});

export interface LabRun {
  readonly url: string;
  readonly final_url: string;
  readonly strategy: 'mobile' | 'desktop';
  readonly fetched_at: string;
  readonly lighthouse_version: string;
  /** From 0 to 1. Null when Lighthouse could not score the page. */
  readonly performance_score: number | null;
  /** Null for a measure that Lighthouse could not take. A lab run measures no interaction. */
  readonly lcp_ms: number | null;
  readonly cls: number | null;
  readonly total_blocking_time_ms: number | null;
  readonly fcp_ms: number | null;
  readonly speed_index_ms: number | null;
  readonly warnings: readonly string[];
}

/**
 * Lighthouse's codes for what is wrong with the page: asking again gives the same. Every other code is a
 * failure of the browser that measures, or of its recording, which Lighthouse itself says to try again.
 * https://github.com/GoogleChrome/lighthouse/blob/main/core/lib/lh-error.js
 */
const pageFaults: ReadonlySet<string> = new Set([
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
]);
const kindOf = (code: string) => (pageFaults.has(code) ? 'invalid' : 'unavailable');

/** A run that failed is an error answer, or an answer with a `runtimeError`. Both are read the same way. */
function readError(answer: FailedAnswer): ReadError | null {
  const read = readKeyError(answer);
  if (!read?.message?.startsWith('Lighthouse returned error')) return read;
  const codes: string[] = read.message.match(/\b[A-Z]+(?:_[A-Z]+)+\b/g) ?? [];
  const code = codes.find((one) => pageFaults.has(one)) ?? codes[0];
  return code === undefined ? read : { ...read, kind: kindOf(code), code };
}

async function labRun(context: ConnectorContext, { url, strategy }: z.infer<typeof argsSchema>) {
  const { body } = await context.http.send({
    url: endpoint,
    query: { url, strategy, category: 'performance' },
    timeout_ms: runLastsMs,
    answer: answerSchema,
  });
  const result = body.lighthouseResult;
  const { code, message } = result.runtimeError ?? {};
  if (code !== undefined && code !== 'NO_ERROR') {
    throw new ConnectorError(
      kindOf(code),
      `PageSpeed Insights could not measure the page: ${message ?? code}`.slice(0, 500),
      { provider, code },
    );
  }
  const { audits, categories } = result;
  if (audits === undefined || categories === undefined) {
    const gone = audits === undefined ? 'audits' : 'categories';
    throw new ConnectorError(
      'unexpected_answer',
      `The answer of PageSpeed Insights is not as expected: lighthouseResult.${gone} is missing`,
      { provider },
    );
  }
  const value = (name: keyof typeof audits) => audits[name].numericValue ?? null;
  const whole = (name: keyof typeof audits) => {
    const given = value(name);
    return given === null ? null : Math.round(given);
  };
  const shift = value('cumulative-layout-shift');
  return {
    url: result.requestedUrl,
    final_url: result.finalDisplayedUrl ?? result.finalUrl ?? result.requestedUrl,
    strategy,
    fetched_at: result.fetchTime,
    lighthouse_version: result.lighthouseVersion,
    performance_score: categories.performance.score,
    lcp_ms: whole('largest-contentful-paint'),
    cls: shift === null ? null : Math.round(shift * 1000) / 1000,
    total_blocking_time_ms: whole('total-blocking-time'),
    fcp_ms: whole('first-contentful-paint'),
    speed_index_ms: whole('speed-index'),
    warnings: result.runWarnings ?? [],
  } satisfies LabRun;
}

export default defineConnector({
  provider,
  app: 'google',
  platform_app: googleApp,
  app_quotas: [googleDay('PageSpeed Insights', { limit: 25_000 })],
  hosts: ['www.googleapis.com'],
  capabilities: ['lab.read'],
  // The default quota of a Google Cloud project for this API. All organizations share the platform's one.
  limits: [
    { name: 'minute', scope: 'app', amount: 240, per_ms: 60_000 },
    { name: 'day', scope: 'app', amount: 25_000, per_ms: 86_400_000 },
  ],
  credential_place: 'none',
  connect: { kind: 'none' },
  authorize: (context, request) => authorizeWithKey(provider, context, request),
  readError,
  /** There is no call that only tries the key, so a small page is measured. */
  async check(context) {
    await labRun(context, { url: 'https://example.com/', strategy: 'mobile' });
    return { capabilities: { 'lab.read': { state: 'works' } }, quota_used: null };
  },
  reads: {
    lab_run: read({ args: argsSchema, capability: 'lab.read', run: labRun }),
  },
  writes: {},
});
