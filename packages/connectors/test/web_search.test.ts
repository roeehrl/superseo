import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { runSeeds } from '@superseo/db/seed';
import { createTestDatabase } from '@superseo/db/testing';
import { createTestClock, createTestIds } from '@superseo/testing';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createContext, createMintCache } from '../src/core/context.ts';
import type { ConnectorError } from '../src/core/errors.ts';
import type { Exchange } from '../src/core/exchange.ts';
import { createInstanceFetch, createOutsideFetch } from '../src/core/outside-fetch.ts';
import { refusalOf } from '../src/core/port.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/web_search/index.ts';
import { targetOf } from '../src/providers/web_search/targeting.ts';
import * as real from './web_search.recordings.ts';

const instance = 'http://searxng:8080';
const { search } = connector.reads;

const blocked = [
  { engine: 'qwant', why: 'Suspended: access denied' },
  { engine: 'yep', why: 'Suspended: HTTP error' },
];

describeConnector(connector, {
  credential: null,
  instance,
  check: { recording: real.check, works: ['web.search'] },
  reads: {
    search: {
      args: { query: ' collaborative code editor ', limit: 2 },
      recording: real.found,
      answer: {
        results: [
          {
            url: 'https://rustpad.io/',
            title: 'Rustpad: Collaborative Code Editor',
            extract:
              'An efficient and minimal open-source collaborative text editor based on the operational transformation algorithm.',
          },
          {
            url: 'https://codeshare.io/',
            title: 'Codeshare - Share code in real-time with developers in your browser',
            extract:
              'Share code in real-time with developers in your browser. An online code editor for interviews, troubleshooting, teaching.',
          },
        ],
        next_cursor: '1-2',
        language: 'en',
        language_known: true,
        country: null,
        unanswered: blocked,
      },
      needs: ['results', 'results.0.url', 'results.0.title', 'unresponsive_engines'],
    },
  },
  writes: {},
});

function set(fetch: typeof globalThis.fetch, address: string | null = instance) {
  const clock = createTestClock();
  const taken: string[] = [];
  const made = createContext(
    {
      fetch: () => Promise.reject(new Error('A search goes to the instance alone')),
      ...(address === null ? {} : { instances: { web_search: { address, fetch } } }),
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
    { orgId: 'a0000000-0000-4000-8000-000000000000' },
  );
  const run = <Result>(work: Promise<Result>) => drive(clock, work);
  return {
    ...made,
    clock,
    taken,
    run,
    ask: (args: object) => run(search.run(made.context, search.args.parse(args))),
    check: () => run(connector.check(made.context)),
  };
}
function on(recording: Recording) {
  const played = replay(recording);
  return { ...set(played.fetch), played };
}

/** What SearXNG writes, for what no engine could be made to answer when the recordings were taken. */
const written = (parameters: Record<string, string>, results: object[], more: object = {}): Recording => ({
  provider: 'web_search',
  name: 'written',
  origin: 'written',
  recorded_at: null,
  source: 'https://docs.searxng.org/dev/search_api.html and the recordings beside this file',
  exchanges: [
    {
      request: {
        method: 'GET',
        url: `${instance}/search?${new URLSearchParams({ q: 'pad', format: 'json', categories: 'general', language: 'en', pageno: '1', safesearch: '1', ...parameters })}`,
      },
      response: {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'server-timing': 'total;dur=9, total_0_duckduckgo;dur=8',
        },
        json: { query: 'pad', results, answers: [], unresponsive_engines: [], ...more },
      },
    } satisfies Exchange,
  ],
});
const result = (url: string, title = 'Title', content: string | null = null) => ({
  url,
  title,
  content,
  engines: ['duckduckgo'],
});
const failed = (work: Promise<unknown>): Promise<ConnectorError> =>
  work.then(
    () => Promise.reject(new Error('It did not fail')),
    (error: ConnectorError) => error,
  );

describe('a search', () => {
  test('is free, and goes out at the pace of the organization and of the platform', async () => {
    const { ask, cost, taken } = on(real.found);
    expect((await ask({ query: 'collaborative code editor' })).results).toHaveLength(10);
    expect(cost()).toBeNull();
    expect(taken).toEqual([
      'web_search.organization connection:a0000000-0000-4000-8000-000000000000',
      'web_search.app app:web_search',
    ]);
    expect(connector.limits).toMatchObject([
      { amount: 60, per_ms: 60_000 },
      { amount: 1, per_ms: 2_500 },
    ]);
  });

  test('that finds nothing is an answer, also when only one engine gave it', async () => {
    expect(await on(real.nothing).ask({ query: '"qzxv kwjpt vrrt" "bbrrtt zzkkqq"' })).toEqual({
      results: [],
      next_cursor: null,
      language: 'en',
      language_known: true,
      country: null,
      unanswered: blocked,
    });
  });

  test('of one site is aimed at a country, and has that site alone', async () => {
    const answer = await on(real.site).ask({
      query: 'site:github.com offline notes',
      limit: 20,
      language: 'de',
      country: 'AT',
    });
    expect(answer).toMatchObject({ language: 'de', country: 'AT' });
    expect(answer.results).toHaveLength(10);
    for (const { url } of answer.results) expect(new URL(url).hostname).toMatch(/(?:^|\.)github\.com$/);
  });

  test('keeps to the sites that it names where an engine does not', async () => {
    const results = [
      result('https://news.ycombinator.com/item?id=1', 'A'),
      result('https://github.com/Codonic/pad', 'B'),
      result('https://github.com/other/pad', 'C'),
      result('https://notgithub.com/codonic/pad', 'D'),
      result('https://de.wikipedia.org/wiki/Pad', 'E'),
    ];
    const titles = async (query: string) =>
      (await on(written({ q: query }, results)).ask({ query })).results.map(({ title }) => title).join('');
    expect(await titles('(site:github.com/codonic OR site:wikipedia.org) pad')).toBe('BE');
    expect(await titles('pad -site:github.com')).toBe('ABCDE');
    expect(await titles('site:github.com/codonic OR site:wikipedia.org pad')).toBe('BE');
    expect(await titles('site:github.com (pad OR notes) -(site:github.com/other)')).toBe('BC');
    expect(await titles('site:"github.com/codonic" pad "site:wikipedia.org"')).toBe('B');
    expect(await titles('site:www.github.com pad')).toBe('BC');
  });

  test.each([
    ['tomato -(site:pinterest.com OR site:youtube.com)', 'ABCD'],
    ['tomato -(big (site:pinterest.com))', 'ABCD'],
    ['tomato NOT site:pinterest.com', 'ABCD'],
    ['tomato NOT (site:pinterest.com OR site:youtube.com)', 'ABCD'],
    ['"tomato site:pinterest.com soup"', 'ABCD'],
    ['site:pinterest.com OR tomato', 'ABCD'],
    ['(site:pinterest.com soup) OR (site:a.example tomato)', 'ABCD'],
    ['site:pinterest.* tomato', 'ABCD'],
    ['(site:b.example OR site:pinterest.*) tomato', 'ABCD'],
    ['site:a.example/*/x tomato', 'ABCD'],
    ['site:pinterest tomato', 'ABCD'],
    ['site: pinterest.com tomato', 'ABCD'],
    ['site:pinterest.com, tomato', 'C'],
    ['site:https://pinterest.com/ tomato', 'C'],
    ['site:*.pinterest.com tomato', 'C'],
    ['site:.example tomato', 'BD'],
    ['site:a.example/x* tomato', 'B'],
    ['site:a.example:8080 tomato', 'B'],
    ['site:a.example/x?page=2 tomato', ''],
    ['site:b.example/list?page=2 tomato', 'D'],
    ['site:m\u00fcller.de shampoo', 'A'],
    ['site:xn--mller-kva.de shampoo', 'A'],
  ])('leaves nothing out of %s that the words allow', async (query, titles) => {
    const results = [
      result('https://www.xn--mller-kva.de/p', 'A'),
      result('https://a.example/x', 'B'),
      result('https://www.pinterest.com/1', 'C'),
      result('https://b.example/list?page=2', 'D'),
    ];
    const answer = await on(written({ q: query }, results)).ask({ query });
    expect(answer.results.map(({ title }) => title).join('')).toBe(titles);
  });

  test('gives the rest of a page before it goes on with the next', async () => {
    const all = await on(real.found).ask({ query: 'collaborative code editor', limit: 20 });
    expect(all.next_cursor).toBe('2');
    const [first, rest] = await Promise.all([
      on(real.found).ask({ query: 'collaborative code editor', limit: 6 }),
      on(real.found).ask({ query: 'collaborative code editor', limit: 6, cursor: '1-6' }),
    ]);
    expect(first.next_cursor).toBe('1-6');
    expect([...first.results, ...rest.results]).toEqual(all.results);
    expect(rest.next_cursor).toBe('2');
    const second = await on(real.second).ask({ query: 'collaborative code editor', limit: 20, cursor: '2' });
    expect(second.results).toHaveLength(15);
    expect(second.next_cursor).toBe('3');
  });

  test('ends after the tenth page', async () => {
    const last = on(written({ pageno: '10' }, [result('https://a.example')]));
    expect((await last.ask({ query: 'pad', cursor: '10' })).next_cursor).toBeNull();
  });

  test('of a later page that no engine has is the end of the list', async () => {
    const recording = written({ pageno: '2' }, []);
    const [exchange] = recording.exchanges;
    if (exchange !== undefined) exchange.response.headers['server-timing'] = 'total;dur=1, render;dur=0';
    expect(await on(recording).ask({ query: 'pad', cursor: '2' })).toMatchObject({
      results: [],
      next_cursor: null,
    });
  });

  test('leaves out what cannot be opened, and makes the texts plain', async () => {
    const results = [
      result('javascript:alert(1)'),
      result('http:///url?q=CAES'),
      result('http://localhost/'),
      result('https://c.example/', ' Caf\u00e9\u00a0&amp; ', 'It\u00a0is'),
    ];
    // The engines write out the signs of HTML already. What still looks like one was on the page.
    expect((await on(written({}, results)).ask({ query: 'pad' })).results).toEqual([
      { url: 'https://c.example/', title: 'Caf\u00e9 &amp;', extract: 'It is' },
    ]);
  });

  test('gives no order to SearXNG, whatever its words are', async () => {
    const query = 'pad important g de 3 (!x "!y"';
    const { ask } = on(written({ q: query }, []));
    expect((await ask({ query: '<pad !important !!g :de <3 !! (!x "!y"' })).results).toEqual([]);
    // SearXNG ends a word at these too, so an order behind one of them would be one.
    const { ask: again } = on(written({ q: 'foo g bar de 3' }, []));
    expect((await again({ query: 'foo\u001f!!g\u0085bar\u001c:de\u001d<3' })).results).toEqual([]);
    expect(search.args.safeParse({ query: 'a\u0085'.repeat(76) }).success).toBe(false);
    expect(search.args.safeParse({ query: '\u001f!!' }).success).toBe(false);
  });

  test.each([
    ['no words', { query: ' ' }],
    ['no words but orders', { query: '!! :' }],
    ['too many words', { query: 'a '.repeat(76) }],
    ['too long a question', { query: 'a'.repeat(401) }],
    ['more than an answer holds', { query: 'pad', limit: 21 }],
    ['a page that does not exist', { query: 'pad', cursor: '11' }],
    ['a country that is none', { query: 'pad', country: 'Germany' }],
  ])('is refused before it is sent for %s', (_, args) => {
    expect(search.args.safeParse(args).success).toBe(false);
  });
});

test.each([
  [null, null, 'en', { language: 'en', country: null }],
  ['de', 'AT', 'de-AT', { language: 'de', country: 'AT' }],
  ['de-AT', null, 'de-AT', { language: 'de', country: 'AT' }],
  ['pt-BR', 'PT', 'pt-PT', { language: 'pt', country: 'PT' }],
  [null, 'DE', 'en-DE', { language: 'en', country: 'DE' }],
  ['zh-Hant', null, 'zh-TW', { language: 'zh', country: 'TW' }],
  ['no', 'NO', 'nb-NO', { language: 'nb', country: 'NO' }],
  ['iw', null, 'he', { language: 'he', country: null }],
  // DuckDuckGo would search the whole world for `he-IL`, Germany for `de-US` and the United States for `en-AR`.
  ['he', 'IL', 'en-IL', { language: 'en', language_known: false, country: 'IL' }],
  ['iw-IL', null, 'en-IL', { language: 'en', language_known: false, country: 'IL' }],
  ['de', 'US', 'en-US', { language: 'en', language_known: false, country: 'US' }],
  ['fr', 'BE', 'fr-BE', { language: 'fr', country: 'BE' }],
  [null, 'AR', 'es-AR', { language: 'es', country: 'AR' }],
  ['sw', 'AR', 'es-AR', { language: 'es', language_known: false, country: 'AR' }],
  // Neither the language nor the country is one that an engine has.
  ['sw-KE', 'KE', 'en', { language: 'en', language_known: false, country: null }],
])('the language %s and the country %s are searched as %s', (language, country, tag, more) => {
  expect(targetOf(language, country)).toEqual({ tag, language_known: true, ...more });
});

describe('what goes wrong is the platform’s to mend', () => {
  const editor = { query: 'collaborative code editor' };

  test('engines that block the server are named, with the time to come back', async () => {
    const { check, clock, played, cost } = on(real.blocked);
    const now = clock.now().getTime();
    const error = await failed(check());
    expect(error).toMatchObject({
      kind: 'unavailable',
      code: 'engines_blocked',
      message: 'No search engine behind web search answered: qwant (access denied), yep (access denied)',
    });
    expect((error.retry_at?.getTime() ?? 0) - now).toBe(15 * 60_000);
    // Asked again at once, they would block for longer.
    expect(played.asked).toHaveLength(1);
    expect(cost()).toBeNull();
    expect((await failed(on(real.suspended).ask(editor))).message).toContain(
      'qwant (Suspended: access denied)',
    );
  });

  test('a captcha is answered with one more question, and no third', async () => {
    const captcha = written({}, [], { unresponsive_engines: [['duckduckgo', 'CAPTCHA']] }).exchanges.map(
      ({ request, response }) => ({
        request,
        response: {
          ...response,
          headers: { 'content-type': 'application/json', 'server-timing': 'total;dur=1' },
        },
      }),
    );
    const good = written({}, [result('https://a.example/')]);
    const passed = on({ ...good, exchanges: [...captcha, ...good.exchanges] });
    const now = passed.clock.now().getTime();
    expect((await passed.ask({ query: 'pad' })).results).toHaveLength(1);
    expect(passed.clock.now().getTime() - now).toBeGreaterThanOrEqual(4_000);
    const stays = on({ ...good, exchanges: [...captcha, ...captcha] });
    expect(await failed(stays.ask({ query: 'pad' }))).toMatchObject({ code: 'engines_blocked' });
    expect(stays.played.asked).toHaveLength(2);
    // Left alone by SearXNG already: asking again would say the same.
    expect(await failed(on(real.suspended).ask(editor))).toMatchObject({ code: 'engines_blocked' });
  });

  /** An answer of nobody, that took so long. SearXNG says "CAPTCHA" also when it lacks the token of DuckDuckGo. */
  const unasked = (pageno: string, took: number) => {
    const recording = written({ pageno }, [], { unresponsive_engines: [['duckduckgo', 'CAPTCHA']] });
    return recording.exchanges.map(({ request, response }) => ({
      request,
      response: {
        ...response,
        headers: { 'content-type': 'application/json', 'server-timing': `total;dur=${took}, render;dur=0` },
      },
    }));
  };
  const page = (pageno: string, results: object[]) => written({ pageno }, results).exchanges;
  const inTurn = (...exchanges: Exchange[][]) => on({ ...written({}, []), exchanges: exchanges.flat() });

  test('a later page whose token is gone is asked for again after the first one', async () => {
    const renewed = inTurn(
      unasked('3', 1.5),
      page('1', [result('https://a.example/1')]),
      page('3', [result('https://a.example/3')]),
    );
    const now = renewed.clock.now().getTime();
    expect(await renewed.ask({ query: 'pad', cursor: '3' })).toMatchObject({
      results: [{ url: 'https://a.example/3' }],
      next_cursor: '4',
    });
    expect(renewed.played.left()).toEqual([]);
    expect(renewed.clock.now().getTime() - now).toBeLessThan(4_000);
  });

  test('a first page that comes with no token is the only one, and no engine is said to block', async () => {
    const only = inTurn(unasked('2', 1.5), page('1', [result('https://a.example/1')]), unasked('2', 2));
    expect(await only.ask({ query: 'pad', cursor: '2' })).toMatchObject({ results: [], next_cursor: null });
    const empty = inTurn(unasked('2', 1.5), page('1', []));
    expect(await empty.ask({ query: 'pad', cursor: '2' })).toMatchObject({ results: [], next_cursor: null });
  });

  test('a real captcha at a later page is no end of the list', async () => {
    const stays = inTurn(unasked('2', 210), page('1', [result('https://a.example/1')]), unasked('2', 160));
    expect(await failed(stays.ask({ query: 'pad', cursor: '2' }))).toMatchObject({ code: 'engines_blocked' });
    const first = inTurn(unasked('2', 1.5), unasked('1', 160), unasked('1', 160));
    expect(await failed(first.ask({ query: 'pad', cursor: '2' }))).toMatchObject({ code: 'engines_blocked' });
  });

  test('a slow engine is waited for as long as the instance waits for it', async () => {
    const settings = readFileSync(new URL('../../../infra/searxng/settings.yml', import.meta.url), 'utf8');
    const longest = Number(/^ {2}max_request_timeout: ([\d.]+)$/m.exec(settings)?.[1]) * 1000;
    expect(longest).toBeGreaterThan(0);
    let asked = 0;
    const slow = (after: number) =>
      set((async () => {
        asked += 1;
        await slowly.clock.wait(after);
        return Response.json({ results: [result('https://a.example/')], unresponsive_engines: [] });
      }) as typeof fetch);
    let slowly = slow(longest + 1_000);
    expect((await slowly.ask({ query: 'pad' })).results).toHaveLength(1);
    expect(asked).toBe(1);
    slowly = slow(60_000);
    expect(await failed(slowly.ask({ query: 'pad' }))).toMatchObject({ kind: 'timeout' });
  });

  test('what a captcha makes it ask again is counted, and the count says so', async () => {
    const { ask, played } = inTurn(unasked('1', 160), page('1', [result('https://a.example/')]));
    await ask({ query: 'pad' });
    expect(played.asked).toHaveLength(2);
    expect(connector.app_quotas).toMatchObject([{ unit: 'requests today across all organizations' }]);
  });

  test('engines that block it are told apart from words that nobody wrote without the header too', async () => {
    const recording = structuredClone(real.blocked);
    delete recording.exchanges[0]?.response.headers['server-timing'];
    expect(await failed(on(recording).check())).toMatchObject({ code: 'engines_blocked' });
  });

  test('an engine that hides every address did not find anything of use', async () => {
    expect(await failed(on(real.withoutAddresses).ask(editor))).toMatchObject({
      kind: 'unavailable',
      code: 'no_addresses',
    });
  });

  test.each([
    ['the JSON format switched off', real.withoutJson, 'app_refused', 'no_json', 'search.formats'],
    ['no engine switched on', real.withoutEngines, 'app_refused', 'no_engines', 'No search engine'],
    ['its limiter switched on', real.limiter, 'rate_limited', 'limiter', 'server.limiter'],
  ])('%s is said in words', async (_, recording, kind, code, says) => {
    const { check, played } = on(recording);
    expect(await failed(check())).toMatchObject({ kind, code, message: expect.stringContaining(says) });
    expect(played.left()).toEqual([]);
  });

  test.each([
    [400, { error: 'Invalid value "x" for parameter language' }, 'invalid'],
    [401, {}, 'app_refused'],
    [404, {}, 'app_refused'],
    [500, { error: 'search error' }, 'unavailable'],
  ])('%i is %s, and never a credential of somebody', async (status, body, kind) => {
    const { ask } = set((async () => Response.json(body, { status })) as typeof fetch);
    expect(await failed(ask({ query: 'pad' }))).toMatchObject({ kind, status });
  });

  test('without an address there is nothing to ask', async () => {
    const error = await failed(set(fetch, null).ask({ query: 'pad' }));
    expect(error).toMatchObject({
      kind: 'app_refused',
      message: 'The platform has no address for Web search',
    });
  });

  test('sends nobody to connect anything, and shows the address of the instance to nobody', async () => {
    const down = (code: string) => () =>
      Promise.reject(Object.assign(new TypeError(`getaddrinfo ${code} searxng:8080`), { code }));
    const elsewhere = async () =>
      new Response('', { status: 302, headers: { location: 'http://searxng:8080/sign-in' } });
    const errors = [
      await failed(set(down('ECONNREFUSED')).ask({ query: 'pad' })),
      await failed(set(down('ENOTFOUND')).ask({ query: 'pad' })),
      await failed(set(elsewhere as typeof fetch).ask({ query: 'pad' })),
      ...(await Promise.all(
        [real.blocked, real.withoutJson, real.withoutEngines, real.limiter].map((one) =>
          failed(on(one).check()),
        ),
      )),
    ];
    expect(errors.map(({ kind }) => kind)).toEqual([
      'unavailable',
      'unavailable',
      'unexpected_answer',
      'unavailable',
      'app_refused',
      'app_refused',
      'rate_limited',
    ]);
    for (const error of errors) {
      expect(`${error.stack}${JSON.stringify(error)}`).not.toMatch(/searxng:8080/);
      const refusal = refusalOf(error);
      expect(`${refusal.message}${JSON.stringify(refusal)}`).not.toMatch(/connection\.|searxng:8080/);
    }
  });
});

describe('the address of the instance', () => {
  const asked: string[] = [];
  const server = createServer((request, response) => {
    asked.push(request.url ?? '');
    if (request.url?.includes('q=away') === true) {
      response.writeHead(302, { location: 'http://127.0.0.1:1/' }).end();
      return;
    }
    response
      .writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify({ results: [result('https://a.example/')], unresponsive_engines: [] }));
  });
  let address = '';
  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => void server.close());
  const real = (work: Promise<unknown>) =>
    work.then(
      () => null,
      (error: Error & { cause?: unknown }) => String(error.cause ?? error),
    );

  test('is the one private address that is called, and by this adapter alone', async () => {
    const { context } = set(createInstanceFetch(address), address);
    const found = await search.run(context, search.args.parse({ query: 'pad' }));
    expect(found.results).toMatchObject([{ url: 'https://a.example/' }]);
    expect(asked).toHaveLength(1);
    // Every other connector goes through this one, which knows no exception.
    expect(await real(createOutsideFetch()(`${address}/search`))).toContain('is not on the public internet');
    expect(asked).toHaveLength(1);
  });

  test('opens no other private address, no other port and no way on', async () => {
    const mine = createInstanceFetch(address);
    for (const other of [
      'http://127.0.0.1:5432/',
      'http://10.0.0.5/',
      'http://169.254.169.254/',
      'http://redis:6379/',
    ]) {
      expect(await real(mine(other))).toContain('is not on the public internet');
    }
    const { context } = set(mine, address);
    const send = (url: string) => failed(context.http.send({ url, answer: 'text' }));
    expect(await send('http://127.0.0.1:5432/')).toMatchObject({ kind: 'invalid' });
    expect(await send('https://10.0.0.5/')).toMatchObject({ kind: 'invalid' });
    expect(await send(`${address.replace('http://', 'http://a:b@')}/`)).toMatchObject({ kind: 'invalid' });
    const away = await failed(search.run(context, search.args.parse({ query: 'away' })));
    expect(away.kind).toBe('unexpected_answer');
  });
});

describe('its health', () => {
  test('is one search, and names the engines that did not answer', async () => {
    const { context, run } = on(real.check);
    expect(await run(connector.platform_app.check(context))).toEqual({
      quotas: [],
      note: 'It answers. These engines behind it did not: qwant (access denied), yep (HTTP error)',
    });
  });

  test('has nothing to add when all of them answer', async () => {
    const { context, run } = on(written({ q: 'wikipedia' }, [result('https://a.example/')]));
    expect(await run(connector.platform_app.check(context))).toEqual({ quotas: [] });
  });

  // It makes a whole database, which takes its time while others make theirs.
  test('has a row of the seed to be written into', { timeout: 60_000 }, async () => {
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
});
