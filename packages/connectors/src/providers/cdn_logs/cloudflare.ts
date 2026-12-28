/**
 * Cloudflare's API: its envelope, its errors and its GraphQL analytics, which answer 200 and write what
 * went wrong into the answer.
 *
 * https://developers.cloudflare.com/api/ and https://developers.cloudflare.com/analytics/graphql-api/
 */
import { z } from 'zod';
import type { ConnectorContext } from '../../core/adapter.ts';
import { ConnectorError, type ConnectorErrorKind, isConnectorError } from '../../core/errors.ts';
import type { FailedAnswer, ReadError } from '../../core/http.ts';

export const provider = 'cdn_logs';
export const apiHost = 'api.cloudflare.com';
const api = `https://${apiHost}/client/v4`;

const failureSchema = z.object({
  errors: z.array(z.object({ code: z.number().optional(), message: z.string() })).min(1),
});

/** What the words of a GraphQL error mean. */
const meanings: readonly [RegExp, ConnectorErrorKind][] = [
  [/rate limiter|consumed excessive resources|too many nodes/i, 'rate_limited'],
  [/unable to execute|too many queries in progress|internal server error/i, 'unavailable'],
  [/authentication|^unauthorized|invalid (?:api |access )?token/i, 'credential_refused'],
  [/not authorized|not authorised|does not have access|authz/i, 'forbidden'],
  [
    /cannot request data older|time range is too large|number of fields|limit must be|unknown field|parsing|query contains error/i,
    'invalid',
  ],
];
const meaningOf = (message: string) => meanings.find(([words]) => words.test(message))?.[1];
/** The budget of queries, and that of all calls, comes back after 5 minutes. */
const spentPause = 5 * 60_000;

/** A token that is wrong or mistyped. Cloudflare answers these with 400 as well as with 401. */
const badToken = [1000, 6003, 6111];
/**
 * With this code Cloudflare says two things: "Invalid access token" of a token that was revoked or has
 * ended, and "Unauthorized to access requested resource" of a good one that may not see this.
 */
const notAllowed = 9109;
const badTokenWords = /invalid (?:api |access )?token/i;

type Failure = z.infer<typeof failureSchema>['errors'][number];

function kindOf({ code, message }: Failure): ConnectorErrorKind | undefined {
  // The errors of the analytics have words and no code.
  if (code === undefined) return meaningOf(message);
  if (badToken.includes(code) || badTokenWords.test(message)) return 'credential_refused';
  return code === notAllowed ? 'forbidden' : undefined;
}

export function readFailure({ status, headers, body }: FailedAnswer): ReadError | null {
  const failure = failureSchema.safeParse(body);
  const errors = failure.success ? failure.data.errors : [];
  const kinds = errors.map(kindOf);
  const kind = kinds.includes('credential_refused') ? 'credential_refused' : kinds[0];
  const [first] = errors;
  const isSpent = kind === 'rate_limited' || (kind === undefined && status === 429);
  // The answer says when it was sent, and from then the pause runs. A header with the pause is better.
  const sent = headers.has('retry-after') ? Number.NaN : Date.parse(headers.get('date') ?? '');
  const pause = isSpent && Number.isFinite(sent) ? { retry_at: new Date(sent + spentPause) } : {};
  if (first === undefined) return isSpent ? pause : null;
  return {
    message: first.message,
    ...(first.code === undefined ? {} : { code: String(first.code) }),
    ...(kind === undefined ? {} : { kind }),
    ...pause,
  };
}

/** Waits for a call to Cloudflare. A spent budget says when it is back, also where the answer has no date. */
async function answered<Answer>(context: ConnectorContext, call: Promise<Answer>): Promise<Answer> {
  try {
    return await call;
  } catch (error) {
    if (!isConnectorError(error, 'rate_limited')) throw error;
    const { message, status, code, retry_at } = error;
    // Without a status it is our own pace that ran out.
    if (status === null || retry_at !== null) throw error;
    throw new ConnectorError('rate_limited', message, {
      provider,
      status,
      ...(code === null ? {} : { code }),
      retry_at: new Date(context.clock.now().getTime() + spentPause),
    });
  }
}

const zoneSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  account: z.object({ id: z.string().min(1), name: z.string() }),
});
export type Zone = z.infer<typeof zoneSchema>;

const zonePage = z.object({
  result: z.array(zoneSchema),
  result_info: z.object({ total_pages: z.number() }),
});

const mostPages = 20;

/** Every zone that the token sees, 50 at a time. */
export async function listZones(context: ConnectorContext): Promise<Zone[]> {
  const zones: Zone[] = [];
  for (let page = 1; page <= mostPages; page += 1) {
    const { body } = await answered(
      context,
      context.http.send({ url: `${api}/zones`, query: { page, per_page: 50 }, answer: zonePage }),
    );
    zones.push(...body.result);
    if (page >= body.result_info.total_pages) break;
  }
  return zones;
}

const verified = z.object({
  result: z.object({ expires_on: z.iso.datetime({ offset: true }).nullish() }).nullish(),
});

/**
 * When the token ends. A person's token and an account's own are each verified at an address of their own,
 * and refused at the other. Null for one without an end, and for one that both refuse, which works all the
 * same: it has shown its zones by now.
 */
export async function tokenEnds(context: ConnectorContext, account: string): Promise<Date | null> {
  for (const owner of ['user', `accounts/${encodeURIComponent(account)}`]) {
    const { status, body } = await answered(
      context,
      context.http.send({
        url: `${api}/${owner}/tokens/verify`,
        also_ok: [400, 401, 403, 404],
        answer: verified,
      }),
    );
    if (status !== 200) continue;
    const ends = body.result?.expires_on ?? null;
    return ends === null ? null : new Date(ends);
  }
  return null;
}

const errorsSchema = z.array(z.object({ message: z.string() })).nullish();

/** A query of one zone. `zone` is what the answer has for it under `viewer.zones[0]`. */
export async function queryZone<Zone>(
  context: ConnectorContext,
  query: string,
  variables: Readonly<Record<string, unknown>>,
  zone: z.ZodType<Zone>,
): Promise<Zone> {
  const { body } = await answered(
    context,
    context.http.send({
      method: 'POST',
      url: `${api}/graphql`,
      json: { query, variables },
      // It only asks.
      repeat: 'safe',
      answer: z.object({ data: z.unknown(), errors: errorsSchema }),
    }),
  );
  const [error] = body.errors ?? [];
  if (error !== undefined) {
    const kind = meaningOf(error.message) ?? 'unexpected_answer';
    throw new ConnectorError(kind, `Cloudflare's analytics answered: ${error.message.slice(0, 300)}`, {
      provider,
      ...(kind === 'rate_limited' ? { retry_at: new Date(context.clock.now().getTime() + spentPause) } : {}),
    });
  }
  const data = z.object({ viewer: z.object({ zones: z.array(zone) }) }).safeParse(body.data);
  if (!data.success) {
    const places = data.error.issues.slice(0, 3).map(({ path, code }) => `${path.join('.')} (${code})`);
    throw new ConnectorError(
      'unexpected_answer',
      `The answer of Cloudflare's analytics is not as expected: data ${places.join(', ')}`,
      { provider },
    );
  }
  const [found] = data.data.viewer.zones;
  if (found === undefined) {
    throw new ConnectorError('not_found', 'The token sees no such zone', { provider });
  }
  return found;
}

const datasetSchema = z.object({
  settings: z.object({
    httpRequestsAdaptiveGroups: z.object({
      enabled: z.boolean(),
      /** Seconds that one query may span, and how far back it may reach. */
      maxDuration: z.number().positive(),
      maxPageSize: z.int().positive(),
      notOlderThan: z.number().positive(),
    }),
  }),
});

const settingsQuery = `query Settings($zoneTag: string) {
  viewer { zones(filter: { zoneTag: $zoneTag }) { settings {
    httpRequestsAdaptiveGroups { enabled maxDuration maxPageSize notOlderThan }
  } } }
}`;

/** What the zone's plan allows of the request logs. They differ by plan, so they are asked. */
export async function logLimits(context: ConnectorContext, zone: string) {
  const found = await queryZone(context, settingsQuery, { zoneTag: zone }, datasetSchema);
  return found.settings.httpRequestsAdaptiveGroups;
}
