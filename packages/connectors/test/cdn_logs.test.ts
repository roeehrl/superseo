import { createTestClock, createTestIds } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import { createContext, createMintCache } from '../src/core/context.ts';
import { ConnectorError } from '../src/core/errors.ts';
import type { Exchange } from '../src/core/exchange.ts';
import { isAboutConnection } from '../src/core/health.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/cdn_logs/index.ts';

const credential = { api_token: 'made-up-cloudflare-token-7f2a' };
const api = 'https://api.cloudflare.com/client/v4';
const zone = '023e105f4ecef8ad9ca31a8372d0c353';

const exchange = (url: string, json: unknown, body?: unknown, status = 200): Exchange => ({
  request: { method: body === undefined ? 'GET' : 'POST', url, ...(body === undefined ? {} : { body }) },
  response: { status, headers: { 'content-type': 'application/json' }, json },
});
const recording = (name: string, ...exchanges: Exchange[]): Recording => ({
  provider: 'cdn_logs',
  name,
  origin: 'written',
  recorded_at: null,
  source:
    'https://developers.cloudflare.com/analytics/graphql-api/, https://developers.cloudflare.com/api/resources/zones/methods/list/, https://developers.cloudflare.com/ai-crawl-control/reference/graphql-api/',
  exchanges,
});

const zoneOf = (id: string, name: string) => ({
  id,
  name,
  status: 'active',
  account: { id: 'account-9', name: 'Acme' },
});
const zonePage = (page: number, pages: number, ...zones: unknown[]) =>
  exchange(`${api}/zones?page=${page}&per_page=50`, {
    success: true,
    errors: [],
    messages: [],
    result: zones,
    result_info: { page, per_page: 50, total_pages: pages, count: zones.length, total_count: zones.length },
  });
const zones = zonePage(1, 1, zoneOf(zone, 'shop.example'));

const settingsQuery = `query Settings($zoneTag: string) {
  viewer { zones(filter: { zoneTag: $zoneTag }) { settings {
    httpRequestsAdaptiveGroups { enabled maxDuration maxPageSize notOlderThan }
  } } }
}`;
const answered = (node: unknown) => ({ data: { viewer: { zones: [node] } }, errors: null });
const settings = (more: Record<string, unknown> = {}) =>
  exchange(
    `${api}/graphql`,
    answered({
      settings: {
        httpRequestsAdaptiveGroups: {
          enabled: true,
          maxDuration: 86_400,
          maxPageSize: 10_000,
          notOlderThan: 2_678_400,
          ...more,
        },
      },
    }),
    { query: settingsQuery, variables: { zoneTag: zone } },
  );

const words = [
  'GPTBot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'ClaudeBot',
  'Claude-SearchBot',
  'Claude-User',
  'PerplexityBot',
  'Perplexity-User',
  'Googlebot',
  'bingbot',
];
const logs = (
  from: string,
  to: string,
  rows: unknown[],
  { limit = 10_000, paths = false, host }: { limit?: number; paths?: boolean; host?: string } = {},
) =>
  exchange(`${api}/graphql`, answered({ httpRequestsAdaptiveGroups: rows }), {
    query: `query Hits($zoneTag: string, $filter: filter) {
  viewer { zones(filter: { zoneTag: $zoneTag }) {
    httpRequestsAdaptiveGroups(limit: ${limit}, filter: $filter) {
      count
      avg { sampleInterval }
      dimensions { userAgent clientIp edgeResponseStatus${paths ? ' clientRequestPath' : ''} }
    }
  } }
}`,
    variables: {
      zoneTag: zone,
      filter: {
        datetime_geq: from,
        datetime_lt: to,
        requestSource: 'eyeball',
        ...(host === undefined ? {} : { clientRequestHTTPHost: host }),
        OR: words.map((word) => ({ userAgent_like: `%${word}%` })),
      },
    },
  });

const list = (url: string, ...prefixes: unknown[]) =>
  exchange(url, { creationTime: '2027-01-05T00:00:00', prefixes });
const v4 = (ipv4Prefix: string) => ({ ipv4Prefix });
const listUrls = [
  'https://openai.com/gptbot.json',
  'https://openai.com/searchbot.json',
  'https://openai.com/chatgpt-user.json',
  'https://claude.com/crawling/bots.json',
  'https://www.perplexity.ai/perplexitybot.json',
  'https://www.perplexity.ai/perplexity-user.json',
  'https://developers.google.com/static/crawling/ipranges/common-crawlers.json',
  'https://www.bing.com/toolbox/bingbot.json',
];
/** Each engine's own net, from the addresses that are kept for documentation. */
const lists = [
  list(listUrls[0] as string, v4('192.0.2.0/28')),
  list(listUrls[1] as string, v4('192.0.2.16/28')),
  list(listUrls[2] as string, v4('192.0.2.32/28')),
  list(listUrls[3] as string, v4('198.51.100.0/24')),
  list(listUrls[4] as string, v4('192.0.2.64/28')),
  list(listUrls[5] as string, v4('192.0.2.80/28')),
  list(listUrls[6] as string, { ipv6Prefix: '2001:db8:4801::/48' }),
  list(listUrls[7] as string, v4('203.0.113.0/24')),
];
const listed = listUrls.map((url) => ({ url, published: '2027-01-05T00:00:00' }));

const row = (
  userAgent: string,
  clientIp: string,
  count: number,
  {
    status = 200,
    sampleInterval = 1,
    path,
  }: { status?: number; sampleInterval?: number; path?: string } = {},
) => ({
  count,
  avg: { sampleInterval },
  dimensions: {
    userAgent,
    clientIp,
    edgeResponseStatus: status,
    ...(path === undefined ? {} : { clientRequestPath: path }),
  },
});
const chatgpt = 'Mozilla/5.0 AppleWebKit/537.36 (compatible; ChatGPT-User/1.0; +https://openai.com/bot)';
const google = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';
const claude = 'Mozilla/5.0 (compatible; ClaudeBot/1.0; +https://www.anthropic.com/claudebot)';

const hit = (
  engine: string,
  agent: string,
  kind: string,
  verified: boolean,
  requests: number,
  more = {},
) => ({
  date: '2027-01-11',
  engine,
  agent,
  kind,
  verified,
  requests,
  stopped: 0,
  path: null,
  ...more,
});

const verify = exchange(`${api}/user/tokens/verify`, {
  success: true,
  errors: [],
  messages: [],
  result: { id: 'token-id', status: 'active', expires_on: '2027-06-30T00:00:00Z' },
});

describeConnector(connector, {
  credential,
  check: { recording: recording('a zone with logs', zones, settings()), works: ['hits.read'] },
  connect: {
    given: credential,
    recording: recording('a token for one zone', zones, settings(), verify),
    grant: {
      credential,
      expires_at: new Date('2027-06-30T00:00:00Z'),
      ends_at: new Date('2027-06-30T00:00:00Z'),
      external_id: 'account-9',
      external_name: 'Acme',
      scopes: [],
      can_write: false,
      resources: [{ ref: zone, name: 'shop.example', kind: 'zone' }],
    },
  },
  reads: {
    hits: {
      args: { zone, since: '2027-01-11', until: '2027-01-11' },
      recording: recording(
        'a day of crawlers, fetchers and a faked one',
        settings(),
        ...lists,
        logs('2027-01-11T00:00:00.000Z', '2027-01-12T00:00:00.000Z', [
          row(chatgpt, '192.0.2.33', 3),
          row(chatgpt, '192.0.2.34', 2, { status: 403 }),
          row(chatgpt, '100.64.0.1', 7),
          row(google, '2001:db8:4801:10::5', 40, { sampleInterval: 10 }),
          row(claude, '198.51.100.7', 5),
          row('curl/8.0', '100.64.0.2', 1),
        ]),
      ),
      answer: {
        zone,
        hits: [
          hit('openai', 'ChatGPT-User', 'user_fetch', true, 5, { stopped: 2 }),
          hit('openai', 'ChatGPT-User', 'user_fetch', false, 7),
          hit('anthropic', 'ClaudeBot', 'training', true, 5),
          hit('google', 'Googlebot', 'search_index', true, 400),
        ],
        days: ['2027-01-11'],
        days_missing: [],
        sampled: true,
        truncated: false,
        address_lists: listed,
      },
      needs: [
        'data',
        'data.viewer.zones.0.httpRequestsAdaptiveGroups',
        'data.viewer.zones.0.httpRequestsAdaptiveGroups.0.count',
        'data.viewer.zones.0.httpRequestsAdaptiveGroups.0.dimensions.clientIp',
        'data.viewer.zones.0.httpRequestsAdaptiveGroups.0.dimensions.userAgent',
      ],
    },
  },
  writes: {},
});

function on(recorded: Recording) {
  const clock = createTestClock();
  const played = replay(recorded);
  const made = createContext(
    {
      fetch: played.fetch,
      rates: { take: async () => ({ ok: true }) },
      clock,
      ids: createTestIds(),
      mints: createMintCache(),
    },
    connector,
    { orgId: 'a0000000-0000-4000-8000-000000000000', credential },
  );
  return { ...made, played, run: <Result>(work: Promise<Result>) => drive(clock, work) };
}
const read = connector.reads.hits;
const caught = (work: Promise<unknown>) =>
  work.then(
    () => {
      throw new Error('It did not fail');
    },
    (error: unknown) => error as ConnectorError,
  );

describe('the token', () => {
  test('goes to Cloudflare and to no list of addresses', async () => {
    const { context, run, played } = on(
      recording(
        'a day',
        settings(),
        ...lists,
        logs('2027-01-11T00:00:00.000Z', '2027-01-12T00:00:00.000Z', []),
      ),
    );
    await run(read.run(context, read.args.parse({ zone, since: '2027-01-11', until: '2027-01-11' })));
    for (const { request, headers } of played.asked) {
      expect(headers.has('authorization')).toBe(request.url.startsWith(api));
    }
  });

  const refusal = (url: string, status: number, code: number, message: string) =>
    exchange(
      url,
      { success: false, errors: [{ code, message }], messages: [], result: null },
      undefined,
      status,
    );
  const firstPage = `${api}/zones?page=1&per_page=50`;

  test.each([
    [400, 6003, 'Invalid request headers', 'credential_refused'],
    [401, 1000, 'Invalid API Token', 'credential_refused'],
    // What the zones answer to a token that was revoked or has ended.
    [403, 9109, 'Invalid access token', 'credential_refused'],
    [403, 9109, 'Unauthorized to access requested resource', 'forbidden'],
    [403, 10000, 'Authentication error', 'forbidden'],
  ])('a %i with the code %i and "%s" is %s', async (status, code, message, kind) => {
    const refused = () => on(recording('refused', refusal(firstPage, status, code, message)));
    const taking = refused();
    const error = await caught(
      taking.run(connector.connect.accept(taking.context, { values: credential, can_write: false })),
    );
    expect(error).toMatchObject({ kind, code: String(code) });
    expect(`${error.message} ${error.stack}`).not.toContain(credential.api_token);
    const checking = refused();
    expect(await caught(checking.run(connector.check(checking.context)))).toMatchObject({ kind });
  });

  describe('of an account', () => {
    const noPerson = refusal(`${api}/user/tokens/verify`, 401, 1000, 'Invalid API Token');
    const own = `${api}/accounts/account-9/tokens/verify`;
    const active = (more: object) =>
      exchange(own, {
        success: true,
        errors: [],
        messages: [],
        result: { id: 'token-id', status: 'active', ...more },
      });

    test.each([
      ['says when it ends', active({ expires_on: '2027-03-01T00:00:00Z' }), new Date('2027-03-01T00:00:00Z')],
      ['may have no end', active({}), null],
      ['is taken when nobody tells its end', refusal(own, 403, 9109, 'Unauthorized'), null],
    ])('%s', async (_, answer, ends) => {
      const { context, run, played } = on(recording('an account', zones, settings(), noPerson, answer));
      const grant = await run(connector.connect.accept(context, { values: credential, can_write: false }));
      expect(grant).toMatchObject({ expires_at: ends, ends_at: ends });
      expect(played.left()).toEqual([]);
    });
  });

  test('that sees no zone is refused', async () => {
    const { context, run } = on(recording('empty', zonePage(1, 0)));
    await expect(
      run(connector.connect.accept(context, { values: credential, can_write: false })),
    ).rejects.toMatchObject({ kind: 'invalid' });
  });
});

test('all pages of zones are read, and a zone without analytics is told by the check', async () => {
  const { context, run } = on(
    recording(
      'two pages',
      zonePage(1, 2, zoneOf(zone, 'shop.example')),
      zonePage(2, 2, zoneOf('b'.repeat(32), 'docs.example')),
      exchange(
        `${api}/graphql`,
        {
          data: null,
          errors: [{ message: 'zone does not have access to the path', path: ['viewer', 'zones', '0'] }],
        },
        { query: settingsQuery, variables: { zoneTag: zone } },
      ),
    ),
  );
  const result = await run(connector.check(context));
  expect(result.resources?.map(({ name }) => name)).toEqual(['shop.example', 'docs.example']);
  expect(result.capabilities['hits.read']).toMatchObject({ state: 'refused' });
});

const readDay = { zone, since: '2027-01-11', until: '2027-01-11' };
const spent = 'rate limiter budget depleted, try again after 5 minutes';

describe('an error of the analytics', () => {
  /** With its documented status, or inside an answer of 200. */
  const failing = (status: number, message: string, headers: Record<string, string> = {}): Exchange => {
    const { request, response } = exchange(
      `${api}/graphql`,
      { data: null, errors: [{ message }] },
      { query: settingsQuery, variables: { zoneTag: zone } },
      status,
    );
    return { request, response: { ...response, headers: { ...response.headers, ...headers } } };
  };
  const ask = async (...exchanges: Exchange[]) => {
    const { context, run, played } = on(recording('an error', ...exchanges));
    const error = await caught(run(read.run(context, read.args.parse(readDay))));
    expect(error).toBeInstanceOf(ConnectorError);
    return { error, asked: played.asked.length };
  };
  const inFive = new Date('2027-01-12T09:05:00Z');
  const date = 'Tue, 12 Jan 2027 09:00:00 GMT';

  test.each([
    [429, spent, 'rate_limited'],
    [429, 'query consumed excessive resources, please try running smaller queries', 'rate_limited'],
    [429, 'in combination, your request queries too many nodes, zones and accounts', 'rate_limited'],
    [401, 'Unauthorized', 'credential_refused'],
    [403, 'not authorized for that account', 'forbidden'],
    [403, 'zones [023e] are not authorized', 'forbidden'],
    [403, 'zone does not have access to the path', 'forbidden'],
    [400, 'cannot request data older than 2678400s', 'invalid'],
    [400, 'unknown field "x"', 'invalid'],
  ])('%i "%s" is %s, with that status and with 200', async (status, message, kind) => {
    for (const as of [status, 200]) {
      const { error, asked } = await ask(failing(as, message, { date }));
      expect(error.kind).toBe(kind);
      expect(error.retry_at).toEqual(kind === 'rate_limited' ? inFive : null);
      // Nothing is asked of a budget that is spent.
      expect(asked).toBe(1);
    }
  });

  test('a server that cannot answer is asked again', async () => {
    const down = failing(503, 'unable to execute query, please try again later');
    const { error, asked } = await ask(down, down, down);
    expect(error).toMatchObject({ kind: 'unavailable', retry_at: null });
    expect(asked).toBe(3);
    expect((await ask(failing(200, 'something else'))).error.kind).toBe('unexpected_answer');
  });

  test('a spent budget says when it is back, by its header or without any date', async () => {
    const { error, asked } = await ask(failing(429, spent, { date, 'retry-after': '120' }));
    expect(error.retry_at).toEqual(new Date('2027-01-12T09:02:00Z'));
    expect(asked).toBe(1);
    const undated = failing(429, spent);
    // The two short waits come first: 1 and 4 seconds.
    expect((await ask(undated, undated, undated)).error).toMatchObject({
      kind: 'rate_limited',
      status: 429,
      retry_at: new Date('2027-01-12T09:05:05Z'),
    });
  });
});

describe('the pages of the logs', () => {
  test('a full answer is asked for again in halves, and days out of reach are named', async () => {
    const small = { limit: 2, paths: true, host: 'www.shop.example' };
    const { context, run, played } = on(
      recording(
        'a plan of 12 hours and 2 rows',
        settings({ maxDuration: 43_200, maxPageSize: 2, notOlderThan: 172_800 }),
        ...lists,
        logs(
          '2027-01-11T00:00:00.000Z',
          '2027-01-11T12:00:00.000Z',
          [
            row(google, '2001:db8:4801::1', 1, { path: '/a' }),
            row(google, '2001:db8:4801::2', 1, { path: '/b' }),
          ],
          small,
        ),
        logs(
          '2027-01-11T00:00:00.000Z',
          '2027-01-11T06:00:00.000Z',
          [row(google, '2001:db8:4801::1', 4, { path: '/a' })],
          small,
        ),
        logs('2027-01-11T06:00:00.000Z', '2027-01-11T12:00:00.000Z', [], small),
        logs(
          '2027-01-11T12:00:00.000Z',
          '2027-01-12T00:00:00.000Z',
          [row(google, '2001:db8:4801::3', 6, { path: '/a' })],
          small,
        ),
        // Today, up to now.
        logs('2027-01-12T00:00:00.000Z', '2027-01-12T09:00:00.000Z', [], small),
      ),
    );
    const answer = await run(
      read.run(
        context,
        read.args.parse({
          zone,
          since: '2027-01-09',
          until: '2027-01-13',
          host: 'www.shop.example',
          paths: true,
        }),
      ),
    );
    expect(played.left()).toEqual([]);
    expect(answer).toMatchObject({
      days: ['2027-01-11', '2027-01-12'],
      days_missing: ['2027-01-09', '2027-01-10'],
      truncated: false,
      hits: [{ date: '2027-01-11', agent: 'Googlebot', requests: 10, path: '/a' }],
    });
  });

  test.each([401, 403, 404, 429, 503])(
    'a list of addresses that answers %i ends the read, and is not held against the connection',
    async (status) => {
      const url = listUrls[4] as string;
      const refused = exchange(url, {}, undefined, status);
      const { context, run } = on(
        recording('a list is refused', settings(), ...lists.slice(0, 4), refused, refused, refused),
      );
      const error = await caught(run(read.run(context, read.args.parse(readDay))));
      expect(error).toMatchObject({ kind: 'unexpected_answer', status });
      expect(error.message).toContain('www.perplexity.ai');
      expect(error.message).not.toContain('Cloudflare');
      expect(isAboutConnection(error)).toBe(false);
    },
  );

  test('more than 31 days at once are refused', () => {
    expect(read.args.safeParse({ zone, since: '2027-01-01', until: '2027-02-01' }).success).toBe(false);
  });
});
