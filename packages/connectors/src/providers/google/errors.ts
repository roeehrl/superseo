/**
 * How the APIs of Google say what went wrong: https://google.aip.dev/193, and the older form with `errors`. Those that
 * a customer's sign-in opens are read by `readGoogleError`, and those that the platform's key opens by `readKeyError`.
 */
import { z } from 'zod';
import type { FailedAnswer, ReadError } from '../../core/http.ts';
import { readOAuthError } from '../../core/oauth.ts';

const hourMs = 3_600_000;

const errorSchema = z.object({
  error: z.object({
    message: z.string().optional(),
    status: z.string().optional(),
    errors: z.array(z.object({ reason: z.string().optional() })).optional(),
    details: z
      .array(
        z.object({
          reason: z.string().optional(),
          metadata: z.record(z.string(), z.string()).optional(),
        }),
      )
      .optional(),
  }),
});

/** What it says, or null for an answer in another form. */
function saidBy({ body }: FailedAnswer) {
  const parsed = errorSchema.safeParse(body);
  if (!parsed.success) return null;
  const { message, status, errors = [], details = [] } = parsed.data.error;
  const reasons = [...details, ...errors].flatMap(({ reason }) => (reason === undefined ? [] : [reason]));
  return { message, status, details, reasons };
}

/** The next midnight in California, when Google's quotas of a day begin again. */
export function nextPacificMidnight(now: Date): Date {
  const clock = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    hourCycle: 'h23',
    hour: 'numeric',
  });
  // It is 7 or 8 hours behind UTC, and always by whole hours.
  let at = Math.floor(now.getTime() / hourMs) * hourMs + hourMs;
  while (Number(clock.format(at)) !== 0) at += hourMs;
  return new Date(at);
}

/** An API that is switched off in the platform's own project, or a project that may not call. */
const appReasons = new Set([
  'accessNotConfigured',
  'SERVICE_DISABLED',
  'CONSUMER_INVALID',
  'CONSUMER_SUSPENDED',
  'BILLING_DISABLED',
]);

type Period = 'minute' | 'load' | 'hour' | 'day';

/** Which quota is used up, or null for a failure that is about no quota. */
function spent(status: number, reasons: readonly string[], message: string, units: string): Period | null {
  const isQuota =
    status === 429 ||
    reasons.some((reason) =>
      /quotaExceeded|limitExceeded|RATE_LIMIT_EXCEEDED|RESOURCE_EXHAUSTED/i.test(reason),
    );
  if (!isQuota) return null;
  if (reasons.some((reason) => /^dailyLimit/.test(reason)) || /\bper day\b/i.test(message)) return 'day';
  if (/\b1\/d\b/.test(units)) return 'day';
  if (/\bper hour\b|\ban hour\b/i.test(message)) return 'hour';
  if (/\bper minute\b|\bconcurrent\b/i.test(message) || /\b1\/min\b/.test(units)) return 'minute';
  // The day's inspections of a site end with "Quota exceeded for sc-domain:example.com" and no period.
  const isRate = reasons.some((reason) => /rateLimitExceeded|RATE_LIMIT_EXCEEDED/i.test(reason));
  if (isRate && !/\bquota exceeded\b/i.test(message)) return 'minute';
  return reasons.length === 0 ? null : 'load';
}

/** The errors of the token address and of the APIs. https://developers.google.com/webmaster-tools/v1/errors */
export function readGoogleError(answer: FailedAnswer): ReadError | null {
  const ofToken = readOAuthError(answer);
  if (ofToken !== null) return ofToken;
  const said = saidBy(answer);
  if (said === null) return null;
  const { message = '', status, details, reasons } = said;
  const code = reasons[0] ?? status;
  const about = { message, ...(code === undefined ? {} : { code }) };
  if (reasons.some((reason) => appReasons.has(reason))) {
    // Google's own words name the platform's project, and tell the customer to switch something on there.
    return { ...about, kind: 'app_refused', message: 'The platform’s Google app may not use this API' };
  }
  const units = details.map(({ metadata }) => metadata?.quota_unit ?? '').join(' ');
  const all = status === undefined ? reasons : [...reasons, status];
  const period = spent(answer.status, all, message, units);
  if (period === null) return about;
  if (period === 'minute') return { ...about, kind: 'rate_limited' };
  const now = Date.parse(answer.headers.get('date') ?? '');
  // Where Google says itself how long to wait, that is read by the host.
  if (Number.isNaN(now) || answer.headers.has('retry-after')) return { ...about, kind: 'quota_spent' };
  const retry_at =
    period === 'day'
      ? nextPacificMidnight(new Date(now))
      : // "Wait 15 minutes and try again" is what Search Console says of its load quota.
        new Date(now + (period === 'hour' ? hourMs : hourMs / 4));
  return { ...about, kind: 'quota_spent', retry_at };
}

/** The key or the project behind it is refused. That is ours to mend, and no customer's connection. */
const ourKey = new Set([
  'API_KEY_INVALID',
  'API_KEY_EXPIRED',
  'API_KEY_SERVICE_BLOCKED',
  'API_KEY_IP_ADDRESS_BLOCKED',
  'API_KEY_HTTP_REFERRER_BLOCKED',
  'SERVICE_DISABLED',
  'CONSUMER_SUSPENDED',
  'BILLING_DISABLED',
  'keyInvalid',
  'keyExpired',
  'accessNotConfigured',
]);
const tooOften = new Set(['RATE_LIMIT_EXCEEDED', 'rateLimitExceeded', 'userRateLimitExceeded']);

/** The moment of an answer is the one in its `Date`: an error is read with nothing but the answer. */
export function readKeyError(answer: FailedAnswer): ReadError | null {
  const read = saidBy(answer);
  if (read === null) return null;
  const { message, status, details, reasons } = read;
  const said = message === undefined ? {} : { message };
  const code = reasons.find((reason) => ourKey.has(reason)) ?? reasons[0] ?? status;
  const coded = code === undefined ? said : { ...said, code };
  if (reasons.some((reason) => ourKey.has(reason))) return { ...coded, kind: 'app_refused' };
  const daily =
    reasons.includes('dailyLimitExceeded') ||
    details.some(({ metadata }) => /PerDay/i.test(metadata?.quota_limit ?? ''));
  if (daily) {
    const at = Date.parse(answer.headers.get('date') ?? '');
    const again = Number.isNaN(at) ? {} : { retry_at: nextPacificMidnight(new Date(at)) };
    return { ...coded, ...again, kind: 'quota_spent' };
  }
  if (status === 'RESOURCE_EXHAUSTED' || reasons.some((reason) => tooOften.has(reason))) {
    return { ...coded, kind: 'rate_limited' };
  }
  return coded;
}
