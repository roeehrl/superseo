/**
 * What the two Google APIs that are read with the platform's key have in common: where the key is, and how
 * Google says what went wrong (https://google.aip.dev/193). PageSpeed Insights and the Chrome UX Report
 * both use it.
 *
 * The key is `api_key` in the credential of the platform's Google app (`connector.key_set` of `google`). It
 * goes in a header, so that it is in no address.
 */
import { z } from 'zod';
import type { ConnectorContext } from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import type { FailedAnswer, OutgoingRequest, ReadError } from '../../core/http.ts';

export function authorizeWithKey(provider: string, context: ConnectorContext, { headers }: OutgoingRequest) {
  const { api_key } = context.app;
  if (typeof api_key !== 'string' || api_key === '') {
    throw new ConnectorError('not_connected', 'The platform has no Google API key', { provider });
  }
  headers.set('x-goog-api-key', api_key);
}

const errorSchema = z.object({
  error: z.object({
    message: z.string().optional(),
    status: z.string().optional(),
    details: z
      .array(
        z.object({
          reason: z.string().optional(),
          metadata: z.record(z.string(), z.string()).optional(),
        }),
      )
      .optional(),
    errors: z.array(z.object({ reason: z.string().optional() })).optional(),
  }),
});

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

const californian = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' });
const hour = 3_600_000;

/** Google's daily quotas begin again at midnight in California, which is 7 or 8 hours behind UTC. */
function nextPacificMidnight(now: Date): Date {
  const tomorrow = Date.parse(`${californian.format(now)}T00:00:00Z`) + 24 * hour;
  const summer = new Date(tomorrow + 7 * hour);
  // In winter it is still the evening before at that moment.
  return californian.format(summer) === new Date(tomorrow).toISOString().slice(0, 10)
    ? summer
    : new Date(tomorrow + 8 * hour);
}

/** The moment of an answer is the one in its `Date`: an error is read with nothing but the answer. */
export function readGoogleError({ body, headers }: FailedAnswer): ReadError | null {
  const parsed = errorSchema.safeParse(body);
  if (!parsed.success) return null;
  const { message, status, details = [], errors = [] } = parsed.data.error;
  const reasons = [...details, ...errors].flatMap(({ reason }) => (reason === undefined ? [] : [reason]));
  const said = message === undefined ? {} : { message };
  const code = reasons.find((reason) => ourKey.has(reason)) ?? reasons[0] ?? status;
  const coded = code === undefined ? said : { ...said, code };
  if (reasons.some((reason) => ourKey.has(reason))) return { ...coded, kind: 'app_refused' };
  const daily =
    reasons.includes('dailyLimitExceeded') ||
    details.some(({ metadata }) => /PerDay/i.test(metadata?.quota_limit ?? ''));
  if (daily) {
    const at = Date.parse(headers.get('date') ?? '');
    const again = Number.isNaN(at) ? {} : { retry_at: nextPacificMidnight(new Date(at)) };
    return { ...coded, ...again, kind: 'quota_spent' };
  }
  if (status === 'RESOURCE_EXHAUSTED' || reasons.some((reason) => tooOften.has(reason))) {
    return { ...coded, kind: 'rate_limited' };
  }
  return coded;
}
