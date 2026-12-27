/**
 * Web search for `browser.search`: addresses with short extracts. Chapter 22 section 17 leaves the provider
 * to the build. It is Brave Search: it has an index of its own, its API is open to everybody, and it costs
 * the $5 for a thousand searches that chapter 25 section 10 counts with.
 *
 * The key is the platform's own, in `provider_apps` under `web_search`, and all organizations share it. So
 * what Brave refuses is ours to mend, and so is a key that is missing: no customer is asked to. There is no
 * connection either, and no budget of one. What a search cost is in `cost_micros` of what `host.read`
 * answers, and stays only where the caller writes it down.
 *
 * Brave's terms allow no store of its results beyond what the running of the application needs. A caller of
 * the host passes `keep_raw: false`, as the port for handlers does.
 *
 * https://api-dashboard.search.brave.com/api-reference/web/search/get
 * https://api-dashboard.search.brave.com/documentation/guides/rate-limiting and /guides/authentication
 */
import { z } from 'zod';
import {
  type AppQuota,
  type ConnectorContext,
  type Credential,
  defineConnector,
  oneKey,
  type PlatformApp,
  read,
} from '../../core/adapter.ts';
import { decodeEntities } from '../../core/entities.ts';
import { ConnectorError, type ConnectorErrorKind } from '../../core/errors.ts';
import { nextPageCursor, pageCursor } from '../../core/fields.ts';
import type { FailedAnswer, OutgoingRequest, ReadError } from '../../core/http.ts';
import { nextMonth } from '../../core/paid-reads.ts';
import { countryOf, defaultLanguage, languageOf } from './targeting.ts';

const provider = 'web_search';
const address = 'https://api.search.brave.com/res/v1/web/search';
/** The newest form of the answer, held fast: without it, a new one would come unasked. */
const version = '2023-10-11';
const capability = 'web.search';
const searchMicros = 5_000;
/** Brave gives ten pages of a search and no more. */
const mostPages = 10;
const mostWords = 75;

const noKey = () => new ConnectorError('app_refused', 'The platform has no key for web search', { provider });

/** The key as the one line that was pasted, or as a named part. */
function keyOf({ secret, api_key }: Credential): string {
  const key = typeof api_key === 'string' ? api_key : secret;
  if (typeof key !== 'string' || key.trim() === '') throw noKey();
  return key.trim();
}

/** `not_connected` would send the caller to connect it, which no customer can. */
function platformKey(context: ConnectorContext): string {
  let app: Credential;
  try {
    app = context.app;
  } catch (error) {
    throw error instanceof ConnectorError && error.kind === 'not_connected' ? noKey() : error;
  }
  return keyOf(app);
}

const refusals: Readonly<Record<string, ConnectorErrorKind>> = {
  SUBSCRIPTION_TOKEN_INVALID: 'app_refused',
  SUBSCRIPTION_TOKEN_INACTIVE: 'app_refused',
  SUBSCRIPTION_TOKEN_DEACTIVATED: 'app_refused',
  SUBSCRIPTION_NOT_FOUND: 'app_refused',
  API_KEY_EXPIRED: 'app_refused',
  API_KEY_NOT_GRANTED: 'app_refused',
  API_KEY_PLAN_INACTIVE: 'app_refused',
  RESOURCE_NOT_ALLOWED: 'app_refused',
  OPTION_NOT_IN_PLAN: 'app_refused',
  CREDIT_EXHAUSTED: 'app_refused',
  // The month's limits: the one of the plan, and the one that the account's owner set.
  QUOTA_LIMITED: 'quota_spent',
  USAGE_LIMIT_EXCEEDED: 'quota_spent',
  RATE_LIMITED: 'rate_limited',
  API_VERSION_NOT_FOUND: 'unexpected_answer',
};

const refusalOf = (code: string) => (Object.hasOwn(refusals, code) ? refusals[code] : undefined);

const errorSchema = z.object({
  error: z.object({ code: z.string(), detail: z.string().nullish() }),
});

/** A wrong key is a 422 and a spent month a 429: the code says which, and the status does not. */
function readFailure({ body }: FailedAnswer): ReadError | null {
  const parsed = errorSchema.safeParse(body);
  if (!parsed.success) return null;
  const { code, detail } = parsed.data.error;
  const kind = refusalOf(code);
  return { code, message: detail ?? code, ...(kind === undefined ? {} : { kind }) };
}

const answerSchema = z.object({
  query: z.object({ more_results_available: z.boolean().nullish() }),
  /** Not there when nothing was found. */
  web: z
    .object({
      results: z.array(z.object({ url: z.string(), title: z.string(), description: z.string().nullish() })),
    })
    .nullish(),
});

/** An answer to a search without words would be a search after all. */
const checkSchema = z.union([errorSchema, answerSchema]);

interface Asked {
  readonly q: string;
  readonly count: number;
  readonly offset?: number;
  readonly search_lang?: string;
  readonly country?: string;
}

type Request = Parameters<ConnectorContext['http']['send']>[0];
type Sending = Pick<Request, 'query' | 'also_ok' | 'repeat'>;

async function send<How extends z.ZodType>(
  context: ConnectorContext,
  answer: How,
  request: Sending,
  key?: string,
) {
  try {
    return await context.http.send({
      ...request,
      url: address,
      headers: { 'api-version': version, ...(key === undefined ? {} : { 'x-subscription-token': key }) },
      ...(key === undefined ? {} : { authorize: false }),
      answer,
    });
  } catch (error) {
    if (!(error instanceof ConnectorError) || error.kind !== 'quota_spent' || error.retry_at !== null) {
      throw error;
    }
    // A quota lasts until the end of the calendar month in UTC.
    throw new ConnectorError(error.kind, error.message, {
      provider,
      retry_at: nextMonth(context.clock.now()),
      happened: error.happened,
      ...(error.status === null ? {} : { status: error.status }),
      ...(error.code === null ? {} : { code: error.code }),
    });
  }
}

/** The waits before a search is sent again that Brave surely takes nothing for. */
const waits = [1_000, 4_000] as const;

/**
 * Brave takes nothing for a search that it answers with an error. One that was answered, or whose answer
 * never came, may be paid: it is counted, and not sent again.
 */
const mayBePaid = ({ status, happened }: ConnectorError): boolean =>
  status === null ? happened === 'unknown' : status < 300;

/** One paid search. The client of the core would send one that ran out of time three times. */
async function ask(context: ConnectorContext, query: Asked, key?: string) {
  const request: Sending = {
    query: {
      ...query,
      result_filter: 'web',
      // Names of products are no words of a dictionary, and Brave would search for its correction.
      spellcheck: false,
      text_decorations: false,
      extra_snippets: false,
    },
    repeat: 'once',
  };
  for (let tried = 0; ; tried += 1) {
    try {
      const answer = await send(context, answerSchema, request, key);
      context.cost(searchMicros);
      return answer;
    } catch (error) {
      if (!(error instanceof ConnectorError)) throw error;
      if (mayBePaid(error)) context.cost(searchMicros);
      const wait = waits[tried];
      // The client repeats what never arrived. What is left is an error of Brave's own.
      const broke = error.status !== null && ['unavailable', 'timeout'].includes(error.kind);
      if (!broke || error.retry_at !== null || wait === undefined) throw error;
      try {
        await context.clock.wait(wait, context.signal);
      } catch {
        throw new ConnectorError('cancelled', 'The search was cancelled', { provider });
      }
    }
  }
}

/** `X-RateLimit-Limit: 50, 15000` is a second's limit and the month's. A month of 0 has no limit. */
function monthOf(headers: Headers): { limit: number; remaining: number } | null {
  const month = (name: string) => Number(headers.get(name)?.split(',')[1]?.trim() || Number.NaN);
  const limit = month('x-ratelimit-limit');
  const remaining = month('x-ratelimit-remaining');
  return !(limit > 0) || Number.isNaN(remaining) ? null : { limit, remaining };
}

function quotaUsed(headers: Headers): number | null {
  const month = monthOf(headers);
  return month === null ? null : Math.min(1, Math.max(0, 1 - month.remaining / month.limit));
}

const plain = (text: string): string => decodeEntities(text).replaceAll('\u00a0', ' ').trim();

const isWeb = (url: string) => URL.canParse(url) && /^https?:$/.test(new URL(url).protocol);

const searchSchema = z.strictObject({
  /** Brave's operators work in it, such as `site:example.com` and `"these words"`. */
  query: z
    .string()
    .trim()
    .min(1)
    .max(400)
    .refine((query) => query.split(/\s+/).length <= mostWords, `At most ${mostWords} words`),
  limit: z.int().min(1).max(20).default(10),
  /** Such as `de` or `pt-BR`. Null: English, because Brave has no search of all languages. */
  language: z.string().min(2).max(16).nullable().default(null),
  /** Such as `DE`. Null: the whole world. */
  country: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .nullable()
    .default(null),
  /** Every page is a search that is paid. */
  cursor: pageCursor.refine((page) => page === null || page <= mostPages, 'Brave has no such page'),
});

export interface WebSearchAnswer {
  /** In Brave's order. Fewer than `limit` when it found fewer. */
  readonly results: readonly {
    readonly url: string;
    readonly title: string;
    /** Text from outside, as the title is. Empty when Brave gave none. */
    readonly extract: string;
  }[];
  readonly next_cursor: string | null;
  /** What was searched in: `en` when no language was asked for, or one that Brave does not have. */
  readonly language: string;
  /** False when a language was asked for that Brave does not have, and English took its place. */
  readonly language_known: boolean;
  /** Null for the whole world: no country was asked for, or one that Brave cannot search from. */
  readonly country: string | null;
}

async function search(
  context: ConnectorContext,
  args: z.infer<typeof searchSchema>,
): Promise<WebSearchAnswer> {
  const { query, limit } = args;
  const page = args.cursor ?? 1;
  const language = languageOf(args.language);
  const country = countryOf(args.country);
  const answer = await ask(context, {
    q: query,
    count: limit,
    offset: page - 1,
    // Left out, these two would be English and the United States, and nobody would be told.
    search_lang: language ?? defaultLanguage,
    country: country ?? 'ALL',
  });
  const { query: about, web } = answer.body;
  return {
    results: (web?.results ?? [])
      .filter(({ url }) => isWeb(url))
      .slice(0, limit)
      .map(({ url, title, description }) => ({
        url,
        title: plain(title),
        extract: plain(description ?? ''),
      })),
    next_cursor: nextPageCursor(about.more_results_available === true && page < mostPages ? page + 1 : null),
    language: language ?? defaultLanguage,
    language_known: args.language === null || language !== null,
    country,
  };
}

/**
 * A search without its words, which is free. Brave looks at the key first, so only a good one gets as far
 * as being told that `q` is missing. Whether there is credit left, the next real search says.
 */
async function tryKey(context: ConnectorContext): Promise<Headers> {
  const { status, headers, body } = await send(context, checkSchema, { also_ok: [422] });
  if ('error' in body) {
    const { code } = body.error;
    if (code !== 'VALIDATION') {
      // Without Brave's own words: they may repeat the key.
      throw new ConnectorError(refusalOf(code) ?? 'invalid', `Brave answered ${status}: ${code}`, {
        provider,
        status,
        code,
      });
    }
  } else {
    context.cost(searchMicros);
  }
  return headers;
}

const authorize = (context: ConnectorContext, { headers }: OutgoingRequest) =>
  headers.set('x-subscription-token', platformKey(context));

const searches: AppQuota = {
  name: 'Brave Search',
  unit: 'searches this month',
  of: 'app',
  limit: null,
  ends: nextMonth,
};
const braveApp: PlatformApp = {
  key: provider,
  hosts: ['api.search.brave.com'],
  credential: { text: oneKey, parts: [{ name: 'api_key', required: true }] },
  authorize,
  readError: readFailure,
  async check(context) {
    const month = monthOf(await tryKey(context));
    if (month === null) return { quotas: [] };
    const { name, unit } = searches;
    const used = Math.max(0, month.limit - month.remaining);
    return {
      quotas: [{ name, unit, used, limit: month.limit, resets_at: nextMonth(context.clock.now()) }],
    };
  },
};

export default defineConnector({
  provider,
  app: provider,
  platform_app: braveApp,
  app_quotas: [searches],
  hosts: ['api.search.brave.com'],
  capabilities: [capability],
  limits: [
    // Chapter 24 section 14.
    { name: 'organization', scope: 'connection', amount: 60, per_ms: 60_000 },
    // The plan takes 50 in any second.
    { name: 'app', scope: 'app', amount: 40, per_ms: 1_000 },
  ],
  credential_place: 'provider_apps',
  connect: {
    kind: 'key',
    fields: [{ name: 'api_key', label: 'Brave Search API key', secret: true, required: true }],
    /**
     * Tries a key with one paid search: it proves the plan and the credit too. The key is kept as the
     * platform's own (`connector.key_set`), and in no connection.
     */
    async accept(context, { values }) {
      try {
        await ask(context, { q: 'brave search', count: 1 }, keyOf(values));
      } catch (error) {
        if (error instanceof ConnectorError && error.kind === 'app_refused') {
          throw new ConnectorError('credential_refused', error.message, {
            provider,
            ...(error.status === null ? {} : { status: error.status }),
            ...(error.code === null ? {} : { code: error.code }),
          });
        }
        throw error;
      }
      return {
        credential: null,
        expires_at: null,
        ends_at: null,
        // Brave does not say whose key it is.
        external_id: 'brave-search',
        external_name: 'Brave Search',
        scopes: [],
        can_write: false,
        resources: [],
      };
    },
  },
  authorize,
  readError: readFailure,
  async check(context) {
    const quota_used = quotaUsed(await tryKey(context));
    return { capabilities: { [capability]: { state: 'works' } }, quota_used };
  },
  reads: { search: read({ args: searchSchema, capability, run: search }) },
  writes: {},
});
