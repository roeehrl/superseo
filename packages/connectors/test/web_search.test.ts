import { runSeeds } from '@superseo/db/seed';
import { createTestDatabase } from '@superseo/db/testing';
import { createTestClock, createTestIds } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import { createContext, createMintCache } from '../src/core/context.ts';
import type { ConnectorError } from '../src/core/errors.ts';
import type { Exchange } from '../src/core/exchange.ts';
import { refusalOf } from '../src/core/port.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/web_search/index.ts';

const app = { secret: 'made-up-search-key-4f1c' };
const values = { api_key: app.secret };
const fixed = '&result_filter=web&spellcheck=false&text_decorations=false&extra_snippets=false';

const address = 'https://api.search.brave.com/res/v1/web/search';

/** Brave's own form of the parameters, in the order that does not matter to a recording. */
const asked = (query: Record<string, string>) => `${address}?${new URLSearchParams(query)}${fixed}`;

/** Null: the search without words, which is the check of a key. */
type Pair = [
  query: Record<string, string> | null,
  json: unknown,
  status?: number,
  headers?: Record<string, string>,
];
const recording = (name: string, ...pairs: Pair[]): Recording => ({
  provider: 'web_search',
  name,
  origin: 'written',
  recorded_at: null,
  source: 'https://api-dashboard.search.brave.com/openapi.json and the guides on rate limits and keys',
  exchanges: pairs.map(
    ([query, json, status = 200, headers = {}]): Exchange => ({
      request: { method: 'GET', url: query === null ? address : asked(query) },
      response: { status, headers: { 'content-type': 'application/json', ...headers }, json },
    }),
  ),
});

const result = (url: string, title: string, description?: string | null) => ({
  title,
  url,
  is_source_local: false,
  is_source_both: false,
  ...(description === undefined ? {} : { description }),
  page_age: '2026-11-02T08:00:00',
  language: 'de',
  family_friendly: true,
  type: 'search_result',
  subtype: 'generic',
  is_live: false,
  meta_url: { scheme: 'https', netloc: 'forum.example', hostname: 'forum.example', path: '' },
  age: 'November 2, 2026',
});
const found = (results: unknown[] | null, more = false) => ({
  type: 'search',
  query: {
    original: 'schneller editor',
    is_navigational: false,
    spellcheck_off: true,
    country: 'de',
    more_results_available: more,
  },
  mixed: { type: 'mixed', main: [], top: [], side: [] },
  ...(results === null ? {} : { web: { type: 'search', results, family_friendly: true } }),
});
const failed = (status: number, code: string, detail = 'No.') => ({
  type: 'ErrorResponse',
  error: {
    id: '5d832250-9396-4f6e-b84a-2a1fe524cd7d',
    code,
    detail,
    status,
    meta: { component: 'authentication' },
  },
  time: 1799744400,
});

const smallest = { q: 'brave search', count: '1' };
/** What Brave says to a good key and no words. */
const noWords = failed(422, 'VALIDATION', 'Unable to validate request parameter(s)');
const one = found([result('https://search.example/', 'Search')]);
const limits = { 'x-ratelimit-limit': '50, 1000', 'x-ratelimit-remaining': '49, 250' };
const first = { q: 'schneller editor', count: '3', offset: '0', search_lang: 'de', country: 'DE' };

describeConnector(connector, {
  credential: null,
  app,
  check: { recording: recording('no words', [null, noWords, 422, limits]), works: ['web.search'] },
  connect: {
    given: values,
    recording: recording('one result', [smallest, one]),
    grant: { credential: null, external_name: 'Brave Search', can_write: false, resources: [] },
  },
  reads: {
    search: {
      args: { query: ' schneller editor ', limit: 3, language: 'de', country: 'DE' },
      recording: recording('three results', [
        first,
        found(
          [
            result('https://forum.example/1', 'Which &quot;editor&quot;?', 'It&#x27;s fast &amp; small.'),
            result('https://forum.example/2', 'Without an extract', null),
            result('https://forum.example/3', 'With no such field'),
          ],
          true,
        ),
      ]),
      answer: {
        results: [
          { url: 'https://forum.example/1', title: 'Which "editor"?', extract: "It's fast & small." },
          { url: 'https://forum.example/2', title: 'Without an extract', extract: '' },
          { url: 'https://forum.example/3', title: 'With no such field', extract: '' },
        ],
        next_cursor: '2',
        language: 'de',
        language_known: true,
        country: 'DE',
      },
      needs: ['query', 'web.results', 'web.results.0.url', 'web.results.0.title'],
    },
  },
  writes: {},
});

function set(fetch: typeof globalThis.fetch, held: Record<string, string> | null, signal?: AbortSignal) {
  const clock = createTestClock();
  const taken: string[] = [];
  const made = createContext(
    {
      fetch,
      rates: {
        take: async ({ name }, who) => {
          taken.push(`${name} ${who}`);
          return { ok: true };
        },
      },
      clock,
      ids: createTestIds(),
      mints: createMintCache(),
    },
    connector,
    { orgId: 'a0000000-0000-4000-8000-000000000000', app: held, ...(signal === undefined ? {} : { signal }) },
  );
  return { ...made, clock, taken, run: <Result>(work: Promise<Result>) => drive(clock, work) };
}
function on(recorded: Recording, held: Record<string, string> | null = app) {
  const played = replay(recorded);
  return { ...set(played.fetch, held), played };
}
/** A Brave that always answers the same. */
function answered(respond: () => Promise<Response>, signal?: AbortSignal) {
  let calls = 0;
  const fetch = (() => {
    calls += 1;
    return respond();
  }) as typeof globalThis.fetch;
  return { ...set(fetch, app, signal), calls: () => calls };
}
const { search } = connector.reads;
const searching = (args: Record<string, unknown>, ...pairs: Pair[]) => {
  const made = on(recording('a search', ...pairs));
  return { ...made, answer: made.run(search.run(made.context, search.args.parse(args))) };
};
const anywhere = { q: 'pad', count: '10', offset: '0', search_lang: 'en', country: 'ALL' };

describe('a search', () => {
  test('with nothing but words is an English one of the whole world, holds the form of the answer, and costs half a cent', async () => {
    const { answer, played, cost, taken } = searching({ query: 'pad' }, [anywhere, one]);
    expect(await answer).toMatchObject({
      language: 'en',
      language_known: true,
      country: null,
      next_cursor: null,
    });
    const headers = played.asked[0]?.headers;
    expect(headers?.get('x-subscription-token')).toBe(app.secret);
    expect(headers?.get('api-version')).toBe('2023-10-11');
    expect(cost()).toBe(5_000);
    expect(taken).toEqual([
      'web_search.organization connection:a0000000-0000-4000-8000-000000000000',
      'web_search.app app:web_search',
    ]);
  });

  test('that finds nothing is an answer', async () => {
    const { answer } = searching({ query: 'pad' }, [anywhere, found(null)]);
    expect(await answer).toEqual({
      results: [],
      next_cursor: null,
      language: 'en',
      language_known: true,
      country: null,
    });
  });

  test('leaves out what is no address of the web', async () => {
    const results = [
      result('javascript:alert(1)', 'A'),
      result('nothing', 'B'),
      result('http://c.example', 'C'),
    ];
    const { answer } = searching({ query: 'pad' }, [anywhere, found(results)]);
    expect((await answer).results.map(({ title }) => title)).toEqual(['C']);
  });

  test('goes on with the next page, up to the last that there is', async () => {
    const second = searching({ query: 'pad', cursor: '2' }, [{ ...anywhere, offset: '1' }, found([], true)]);
    expect((await second.answer).next_cursor).toBe('3');
    const last = searching({ query: 'pad', cursor: '10' }, [{ ...anywhere, offset: '9' }, found([], true)]);
    expect((await last.answer).next_cursor).toBeNull();
  });

  test.each([
    ['de-AT', 'de'],
    ['en-GB', 'en-gb'],
    ['en-US', 'en'],
    ['pt-BR', 'pt-br'],
    ['pt', 'pt-pt'],
    ['zh-TW', 'zh-hant'],
    ['zh', 'zh-hans'],
    ['nn', 'nb'],
  ])('in %s asks for %s', async (language, search_lang) => {
    const { answer } = searching({ query: 'pad', language }, [{ ...anywhere, search_lang }, one]);
    expect(await answer).toMatchObject({ language: search_lang, language_known: true });
  });

  test('says when Brave has neither the language nor the country', async () => {
    const { answer } = searching({ query: 'pad', language: 'sw', country: 'KE' }, [anywhere, one]);
    expect(await answer).toMatchObject({ language: 'en', language_known: false, country: null });
  });

  test('reads the signs that a page has written as names and numbers', async () => {
    const title =
      'Caf&eacute; &mdash; &Eacute;t&eacute;&hellip; &rsquo;24&nbsp;&#8364; &#150; &alpha;&diams;';
    const broken = '&#xD83D;a&#0;b&#x110000;c&#99999999999; &unknown; &amp;lt; AT&T ?a=1&copy=2';
    const { answer } = searching({ query: 'pad' }, [
      anywhere,
      found([result('https://a.example', title, broken)]),
    ]);
    expect((await answer).results[0]).toMatchObject({
      title: 'Café — Été… ’24 € – α♦',
      extract: '\ufffda\ufffdb\ufffdc\ufffd &unknown; &lt; AT&T ?a=1&copy=2',
    });
  });

  test.each([
    ['no words', { query: ' ' }],
    ['too many words', { query: 'a '.repeat(76) }],
    ['too long a question', { query: 'a'.repeat(401) }],
    ['more than a page holds', { query: 'pad', limit: 21 }],
    ['a page that does not exist', { query: 'pad', cursor: '11' }],
    ['a country that is none', { query: 'pad', country: 'Germany' }],
  ])('is refused before it is paid for %s', (_, args) => {
    expect(search.args.safeParse(args).success).toBe(false);
  });
});

describe('what Brave refuses', () => {
  test.each([
    [422, 'SUBSCRIPTION_TOKEN_INVALID', 'app_refused'],
    [403, 'SUBSCRIPTION_TOKEN_INACTIVE', 'app_refused'],
    [403, 'SUBSCRIPTION_TOKEN_DEACTIVATED', 'app_refused'],
    [403, 'API_KEY_EXPIRED', 'app_refused'],
    [403, 'API_KEY_NOT_GRANTED', 'app_refused'],
    [403, 'API_KEY_PLAN_INACTIVE', 'app_refused'],
    [403, 'RESOURCE_NOT_ALLOWED', 'app_refused'],
    [404, 'SUBSCRIPTION_NOT_FOUND', 'app_refused'],
    [400, 'OPTION_NOT_IN_PLAN', 'app_refused'],
    [402, 'CREDIT_EXHAUSTED', 'app_refused'],
    [422, 'VALIDATION', 'invalid'],
    [404, 'API_VERSION_NOT_FOUND', 'unexpected_answer'],
  ])('%i with %s is %s', async (status, code, kind) => {
    const { answer, played, cost } = searching({ query: 'pad' }, [
      anywhere,
      failed(status, code, 'Why.'),
      status,
    ]);
    const error = await answer.catch((reason: unknown) => reason);
    expect(error).toMatchObject({ kind, code, status, message: expect.stringContaining('Why.') });
    expect(played.asked).toHaveLength(1);
    expect(cost()).toBeNull();
  });

  test.each([
    [429, 'QUOTA_LIMITED'],
    [402, 'USAGE_LIMIT_EXCEEDED'],
  ])('%i with %s lasts until the month ends, and is not tried again', async (status, code) => {
    const { answer, played, cost } = searching({ query: 'pad' }, [anywhere, failed(status, code), status]);
    await expect(answer).rejects.toMatchObject({
      kind: 'quota_spent',
      code,
      retry_at: new Date('2027-02-01T00:00:00Z'),
    });
    expect(played.asked).toHaveLength(1);
    expect(cost()).toBeNull();
  });

  test('too many in one second are tried again after it', async () => {
    const slow: Pair = [anywhere, failed(429, 'RATE_LIMITED'), 429];
    const { answer, clock, cost } = searching({ query: 'pad' }, slow, [anywhere, one]);
    const before = clock.now().getTime();
    expect((await answer).results).toHaveLength(1);
    expect(clock.now().getTime() - before).toBeGreaterThanOrEqual(1_000);
    expect(cost()).toBe(5_000);

    await expect(searching({ query: 'pad' }, slow, slow, slow).answer).rejects.toMatchObject({
      kind: 'rate_limited',
      code: 'RATE_LIMITED',
    });
  });

  test('an answer that cannot be read is counted as paid, and not sent again', async () => {
    const { answer, cost, played } = searching({ query: 'pad' }, [anywhere, {}]);
    await expect(answer).rejects.toMatchObject({ kind: 'unexpected_answer' });
    expect(cost()).toBe(5_000);
    expect(played.asked).toHaveLength(1);
  });

  test.each([
    ['that never comes', () => new Promise<Response>(() => {}), 'timeout'],
    [
      'that breaks off',
      () => Promise.reject(Object.assign(new TypeError('failed'), { code: 'ECONNRESET' })),
      'unavailable',
    ],
  ])('an answer %s may be paid: it is counted, and not sent again', async (_, respond, kind) => {
    const { context, run, cost, calls } = answered(respond);
    const work = search.run(context, search.args.parse({ query: 'pad' }));
    await expect(run(work)).rejects.toMatchObject({ kind });
    expect(calls()).toBe(1);
    expect(cost()).toBe(5_000);
  });

  test.each([
    ['breaks', () => Promise.resolve(new Response('', { status: 502 })), 'unavailable'],
    ['gives up', () => Promise.resolve(new Response('', { status: 408 })), 'timeout'],
    [
      'cannot be reached',
      () => Promise.reject(Object.assign(new TypeError('failed'), { code: 'ECONNREFUSED' })),
      'unavailable',
    ],
  ])('a Brave that %s is asked three times, and takes nothing', async (_, respond, kind) => {
    const { context, run, cost, calls } = answered(respond);
    const work = search.run(context, search.args.parse({ query: 'pad' }));
    await expect(run(work)).rejects.toMatchObject({ kind });
    expect(calls()).toBe(3);
    expect(cost()).toBeNull();
  });

  test('a Brave that breaks once is asked again, and paid once', async () => {
    const { answer, cost } = searching({ query: 'pad' }, [anywhere, {}, 503], [anywhere, one]);
    expect((await answer).results).toHaveLength(1);
    expect(cost()).toBe(5_000);
  });

  test('a search that is cancelled while it waits to be sent again says so', async () => {
    const stop = new AbortController();
    const { context, cost, clock } = answered(() => {
      queueMicrotask(() => setImmediate(() => stop.abort()));
      return Promise.resolve(new Response('', { status: 503 }));
    }, stop.signal);
    const before = clock.now();
    const work = search.run(context, search.args.parse({ query: 'pad' }));
    await expect(work).rejects.toMatchObject({ kind: 'cancelled' });
    expect(clock.now()).toEqual(before);
    expect(cost()).toBeNull();
  });
});

describe('the key of the platform', () => {
  const refusal = (asking: Pair[0]) =>
    recording('a wrong key', [
      asking,
      failed(422, 'SUBSCRIPTION_TOKEN_INVALID', `The key ${app.secret} is wrong.`),
      422,
    ]);

  test('refused, it is ours to mend, and while it is entered it is the wrong key', async () => {
    const held = on(refusal(null));
    const error = await held.run(connector.check(held.context)).catch((reason: unknown) => reason);
    expect(error).toMatchObject({ kind: 'app_refused', code: 'SUBSCRIPTION_TOKEN_INVALID', status: 422 });
    expect((error as Error).message).not.toContain(app.secret);
    const entered = on(refusal(smallest), null);
    const work = connector.connect.accept(entered.context, { values, can_write: false });
    await expect(entered.run(work)).rejects.toMatchObject({
      kind: 'credential_refused',
      code: 'SUBSCRIPTION_TOKEN_INVALID',
    });
    expect(entered.played.asked[0]?.headers.get('x-subscription-token')).toBe(app.secret);
  });

  test('may be held under its name', async () => {
    const { context, run, played } = on(recording('no words', [null, noWords, 422]), values);
    await run(connector.check(context));
    expect(played.asked[0]?.headers.get('x-subscription-token')).toBe(app.secret);
  });

  test('is tried again and again for nothing, and once with a paid search when it is entered', async () => {
    const checked = on(recording('no words', [null, noWords, 422]));
    await checked.run(connector.check(checked.context));
    expect(checked.cost()).toBeNull();
    const entered = on(recording('one result', [smallest, one]), null);
    await entered.run(connector.connect.accept(entered.context, { values, can_write: false }));
    expect(entered.cost()).toBe(5_000);
  });

  test('is counted, should Brave ever answer a search without words', async () => {
    const { context, run, cost } = on(recording('an answer', [null, one]));
    expect((await run(connector.check(context))).capabilities).toEqual({ 'web.search': { state: 'works' } });
    expect(cost()).toBe(5_000);
  });

  test('does not pass its check on any other refusal', async () => {
    const { context, run } = on(recording('another', [null, failed(422, 'INVALID_URL'), 422]));
    await expect(run(connector.check(context))).rejects.toMatchObject({ kind: 'invalid' });
  });

  test.each([[null], [{ secret: ' ' }], [{ other: 'x' }]])(
    'that was not set is ours to set, and no customer is sent to connect it: %j',
    async (held) => {
      const { context, run, played } = on(recording('nothing'), held as Record<string, string> | null);
      const error = await run(search.run(context, search.args.parse({ query: 'pad' }))).catch(
        (reason: unknown) => reason,
      );
      expect(error).toMatchObject({ kind: 'app_refused', message: 'The platform has no key for web search' });
      expect(JSON.stringify(refusalOf(error as ConnectorError))).not.toContain('connection.connect');
      expect(played.asked).toEqual([]);
    },
  );

  // It makes a whole database, which takes its time while others make theirs.
  test('has a row of the seed to be entered into', { timeout: 60_000 }, async () => {
    const clock = createTestClock();
    const database = await createTestDatabase({ clock });
    try {
      await runSeeds({ connectionString: database.url, clock });
      const row = await database.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
        trx.selectFrom('provider_apps').select('name').where('provider', '=', connector.app).execute(),
      );
      expect(row).toEqual([{ name: 'Web search' }]);
    } finally {
      await database.drop();
    }
  });

  test('that Brave repeats in an error is not repeated by us', async () => {
    const { answer } = searching({ query: 'pad' }, [
      anywhere,
      failed(422, 'SUBSCRIPTION_TOKEN_INVALID', `The key ${app.secret} is invalid.`),
      422,
    ]);
    const error = (await answer.catch((reason: unknown) => reason)) as Error;
    expect(error.message).toContain('is invalid');
    expect(`${error.stack}${JSON.stringify(error)}`).not.toContain(app.secret);
  });

  test.each([
    [limits, 0.75],
    [{ 'x-ratelimit-limit': '50, 0', 'x-ratelimit-remaining': '49, 0' }, null],
    [{}, null],
  ])('says how much of its month is used: %j', async (headers, used) => {
    const { context, run } = on(
      recording('no words', [null, noWords, 422, headers as Record<string, string>]),
    );
    expect((await run(connector.check(context))).quota_used).toBe(used);
  });
});
