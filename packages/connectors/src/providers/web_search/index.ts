/**
 * Web search for `browser.search`: addresses with short extracts. Chapter 22 section 17 leaves the provider to the
 * build. It is SearXNG, which is free: a program that asks several search engines at once and puts their answers
 * together. Public instances answer no program, so the platform runs its own (infra/searxng), and nobody connects
 * anything or sets a key. Its address is WEB_SEARCH_ORIGIN.
 *
 * A search costs nothing. Its price is that an engine may block the address of the server, with a captcha or for a
 * while. So the pace is slow, an engine that does not answer is named, and what only the platform's team can mend is
 * `app_refused` or `unavailable`: no customer is told to connect something.
 *
 * What SearXNG does not have: a number of results to a page (each engine has its own), the count of all results, whether
 * there is another page, and a search of the whole world in one language. Without a country, each engine takes the one
 * that it has for the language.
 *
 * https://docs.searxng.org/dev/search_api.html and /user/search-syntax.html
 */
import { z } from 'zod';
import { type ConnectorContext, defineConnector, type PlatformApp, read } from '../../core/adapter.ts';
import { ConnectorError, type ConnectorErrorKind } from '../../core/errors.ts';
import { cursorOf } from '../../core/fields.ts';
import type { FailedAnswer, ReadError } from '../../core/http.ts';
import type { ProviderLimit } from '../../core/pace.ts';
import { defaultLanguage, targetOf } from './targeting.ts';

const provider = 'web_search';
const capability = 'web.search';
const mostPages = 10;
const mostWords = 75;
/** Longer than the longest that the instance waits for an engine: `outgoing` in infra/searxng/settings.yml. */
const timeoutMs = 15_000;
/** How long SearXNG leaves an engine alone after a captcha there (`suspended_times`). Before that, asking is no use. */
const blockedMs = 15 * 60_000;

const limits: readonly ProviderLimit[] = [
  // Chapter 24 section 14.
  { name: 'organization', scope: 'connection', amount: 60, per_ms: 60_000 },
  // Of all organizations together. An engine that is asked faster by one address shows it a captcha.
  { name: 'app', scope: 'app', amount: 1, per_ms: 2_000 },
];

// ---------------------------------------------------------------------------------------------- what is asked

/**
 * SearXNG takes a word that begins with one of these for an order: `!g` asks another engine, `!!g` leads away to it,
 * `:de` changes the language and `<3` the time. No engine looks at them, so the words lose nothing without them.
 */
const withoutOrders = (query: string): string =>
  query
    .split(/\s+/)
    .map((word) => word.replace(/^[!:<]+/, ''))
    .filter((word) => word !== '')
    .join(' ');

const placeOf = (place: string | null): { page: number; skip: number } => {
  const [page = 1, skip = 0] = (place ?? '1').split('-').map(Number);
  return { page, skip };
};

const searchSchema = z.strictObject({
  /** The operators of the engines work in it, such as `site:example.com` and `"these words"`. */
  query: z
    .string()
    .trim()
    .min(1)
    .max(400)
    .refine((query) => query.split(/\s+/).length <= mostWords, `At most ${mostWords} words`)
    .transform(withoutOrders)
    .refine((query) => query !== '', 'It has no words'),
  limit: z.int().min(1).max(20).default(10),
  /** Such as `de` or `pt-BR`. Null: English. */
  language: z.string().min(2).max(16).nullable().default(null),
  /** Such as `DE`. Null: that of the language's tag, or else the one that each engine has for the language. */
  country: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .nullable()
    .default(null),
  /** The page of the engines, and how many of its results were given already. */
  cursor: cursorOf(
    z.string().regex(/^(?:[1-9]|10)(?:-[1-9]\d{0,2})?$/, 'This is no place in a list'),
  ).transform(placeOf),
});

// ------------------------------------------------------------------------------------------ what is answered

const answerSchema = z.object({
  results: z.array(z.object({ url: z.string(), title: z.string(), content: z.string().nullish() })),
  /** The name of an engine and why it did not answer, in SearXNG's own words. */
  unresponsive_engines: z.array(z.tuple([z.string(), z.string()]).rest(z.unknown())),
});

export interface Unanswered {
  readonly engine: string;
  /** Such as `CAPTCHA`, `too many requests` or `timeout`. */
  readonly why: string;
}

export interface WebSearchAnswer {
  /** In SearXNG's order. Fewer than `limit` when the page of the engines had fewer. */
  readonly results: readonly {
    readonly url: string;
    readonly title: string;
    /** Text from outside, as the title is. Empty when no engine gave one. */
    readonly extract: string;
  }[];
  /** There may be nothing behind it: SearXNG does not say which page is the last. */
  readonly next_cursor: string | null;
  /** What was searched in: `en` when no language was asked for, or one that no engine has. */
  readonly language: string;
  /** False when a language was asked for that no engine has, and English took its place. */
  readonly language_known: boolean;
  /** Null when no country was asked for, or one that no engine can search from. */
  readonly country: string | null;
  /** The engines that did not answer this time. The results are those of the others. */
  readonly unanswered: readonly Unanswered[];
}

/** What only the platform's team can mend, whatever the status says of itself. */
const refusals: Readonly<Record<number, { kind: ConnectorErrorKind; code: string; message: string }>> = {
  401: { kind: 'app_refused', code: 'closed', message: 'The instance asks for a sign-in' },
  403: { kind: 'app_refused', code: 'no_json', message: 'The instance gives no JSON (search.formats)' },
  404: { kind: 'app_refused', code: 'no_search', message: 'There is no SearXNG at this address' },
  429: {
    kind: 'rate_limited',
    code: 'limiter',
    message: 'The limiter of the instance is on (server.limiter)',
  },
};

const errorSchema = z.object({ error: z.string() });

function readFailure({ status, body }: FailedAnswer): ReadError | null {
  const refusal = refusals[status];
  if (refusal !== undefined) return refusal;
  const said = errorSchema.safeParse(body);
  return said.success ? { message: said.data.error } : null;
}

const short = (text: string): string => text.replace(/\s+/g, ' ').trim().slice(0, 60);

/** The engines that answered. SearXNG names each with its time in this header. Null: something took the header away. */
function answeredBy(headers: Headers): string[] | null {
  const timing = headers.get('server-timing');
  return timing === null ? null : [...timing.matchAll(/\btotal_\d+_([^;,]+)/g)].map(([, name = '']) => name);
}

const listOf = (unanswered: readonly Unanswered[]): string =>
  unanswered.map(({ engine, why }) => `${engine} (${why})`).join(', ');

/** An engine that hides an address behind one of its own gives `http:///url?...`, which leads nowhere. */
const isWeb = (url: string): boolean =>
  /^https?:\/\/[^/]/i.test(url) && URL.canParse(url) && new URL(url).hostname.includes('.');

/** The sites that the query names with `site:`. Not every engine keeps to them. */
function sitesOf(query: string): (url: string) => boolean {
  const sites = [...query.matchAll(/(?:^|[\s(])site:"?([^\s")]+)/gi)].map(([, site = '']) => {
    const [host = '', ...path] = site
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .split('/');
    return { host: host.replace(/^\*?\./, ''), path: `/${path.join('/')}` };
  });
  return (url) => {
    if (sites.length === 0) return true;
    const { hostname, pathname } = new URL(url);
    return sites.some(
      ({ host, path }) =>
        (hostname === host || hostname.endsWith(`.${host}`)) && pathname.toLowerCase().startsWith(path),
    );
  };
}

/** One question to the instance: what can be opened of its answer, or why there is nothing to say. */
async function ask(context: ConnectorContext, query: string, tag: string, page: number) {
  const { headers, body } = await context.http.send({
    url: `${context.instance}/search`,
    query: { q: query, format: 'json', categories: 'general', language: tag, pageno: page, safesearch: 1 },
    timeout_ms: timeoutMs,
    answer: answerSchema,
  });
  const unanswered = body.unresponsive_engines
    .map(([engine, why]) => ({ engine: short(engine), why: short(why) }))
    .slice(0, 20);
  const found = body.results.filter(({ url }) => isWeb(url));
  const problem = (kind: ConnectorErrorKind, code: string, message: string, retry_at?: Date) =>
    new ConnectorError(kind, message, { provider, code, ...(retry_at === undefined ? {} : { retry_at }) });
  const later = () => new Date(context.clock.now().getTime() + blockedMs);
  if (found.length === 0) {
    const answered = answeredBy(headers);
    if (body.results.length > 0) {
      const message = 'The search engines behind web search gave no address that can be opened';
      throw problem('unavailable', 'no_addresses', message, later());
    }
    if (unanswered.length > 0 && (answered ?? []).length === 0) {
      const message = `No search engine behind web search answered: ${listOf(unanswered)}`;
      throw problem('unavailable', 'engines_blocked', message, later());
    }
    // A later page is asked of those engines alone that have pages.
    if (unanswered.length === 0 && answered?.length === 0 && page === 1) {
      throw problem('app_refused', 'no_engines', 'No search engine is switched on behind web search');
    }
  }
  return { found, unanswered };
}

const plain = (text: string): string => text.replaceAll('\u00a0', ' ').trim();

async function search(
  context: ConnectorContext,
  { query, limit, cursor, ...aimed }: z.infer<typeof searchSchema>,
): Promise<WebSearchAnswer> {
  const { page, skip } = cursor;
  const { tag, language, language_known, country } = targetOf(aimed.language, aimed.country);
  const { found, unanswered } = await ask(context, query, tag, page);
  const onSite = found.filter(({ url }) => sitesOf(query)(url));
  const end = skip + limit;
  // What the page has beyond the limit comes first. Its number says nothing of the pages after it.
  const further = found.length > 0 && page < mostPages ? String(page + 1) : null;
  return {
    results: onSite.slice(skip, end).map(({ url, title, content }) => ({
      url,
      title: plain(title),
      extract: plain(content ?? ''),
    })),
    next_cursor: onSite.length > end ? `${page}-${end}` : further,
    language,
    language_known,
    country,
    unanswered,
  };
}

// --------------------------------------------------------------------------------------------------- its health

/**
 * One real search. That the instance is up says little: only an answer of an engine shows that a search would work.
 * An engine that blocks the server is left alone by SearXNG for a while, so the check does not make it worse.
 */
const tryOut = (context: ConnectorContext) => ask(context, 'wikipedia', defaultLanguage, 1);

const ownSearch: PlatformApp = {
  key: provider,
  hosts: [],
  own_instance: true,
  limits,
  credential: null,
  readError: readFailure,
  async check(context) {
    const { unanswered } = await tryOut(context);
    if (unanswered.length === 0) return { quotas: [] };
    return { quotas: [], note: `It answers. These engines behind it did not: ${listOf(unanswered)}` };
  },
};

export default defineConnector({
  provider,
  app: provider,
  platform_app: ownSearch,
  own_instance: true,
  hosts: [],
  capabilities: [capability],
  limits,
  credential_place: 'none',
  connect: { kind: 'none' },
  readError: readFailure,
  async check(context) {
    await tryOut(context);
    return { capabilities: { [capability]: { state: 'works' } }, quota_used: null };
  },
  reads: { search: read({ args: searchSchema, capability, run: search }) },
  writes: {},
});
