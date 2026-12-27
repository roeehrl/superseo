import { createTestClock, createTestIds } from '@superseo/testing';
import { codonic } from '@superseo/testing/world';
import { describe, expect, test } from 'vitest';
import { createContext, createMintCache } from '../src/core/context.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/bing_webmaster/index.ts';
import { createSetting, status } from './setting.ts';

const credential = { api_key: 'made-up-bing-key-9f3c2b7a41d8' };
const api = 'https://ssl.bing.com/webmaster/api.svc/json';
const site = 'https://shop.example/';
const page = 'https://shop.example/guide';

type Asked = [method: string, params: Record<string, string>, json: unknown, status?: number];

const recording = (name: string, ...asked: Asked[]): Recording => ({
  provider: 'bing_webmaster',
  name,
  origin: 'written',
  recorded_at: null,
  source:
    'https://learn.microsoft.com/en-us/dotnet/api/microsoft.bing.webmaster.api.interfaces.iwebmasterapi',
  exchanges: asked.map(([method, params, json, status = 200]) => {
    const url = new URL(`${api}/${method}`);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    return {
      request: { method: 'GET', url: `${url.href}${url.search === '' ? '?' : '&'}apikey=[hidden]` },
      response: { status, headers: { 'content-type': 'application/json; charset=utf-8' }, json },
    };
  }),
});

const type = (name: string) => ({ __type: `${name}:#Microsoft.Bing.Webmaster.Api` });
const at = (moment: string) => `/Date(${Date.parse(moment)}-0800)/`;
const saturday = at('2027-01-09T08:00:00Z');
const weekBefore = at('2027-01-02T08:00:00Z');

const code = '258CAD36B9EEE22F1CFDEB4C239D26BB';
const siteRow = (Url: string, IsVerified: boolean) => ({
  ...type('Site'),
  AuthenticationCode: code,
  DnsVerificationCode: `${code.toLowerCase()}.${new URL(Url).host}`,
  IsVerified,
  Url,
});
const sites = {
  d: [
    siteRow('http://old.example/', false),
    siteRow(site, true),
    siteRow('https://docs.shop.example/', true),
  ],
};

const query = (
  Query: string,
  day: string,
  Clicks: number,
  Impressions: number,
  places: [number, number],
) => ({
  ...type('QueryStats'),
  AvgClickPosition: places[0],
  AvgImpressionPosition: places[1],
  Clicks,
  Date: day,
  Impressions,
  Query,
});
const week = (day: string, Impressions: number, BroadImpressions: number) => ({
  ...type('KeywordStats'),
  BroadImpressions,
  Date: day,
  Impressions,
  Query: 'crop image',
});
const row = {
  period: 'week',
  date: '2027-01-09',
  clicks: 3,
  impressions: 40,
  position: 7,
  click_position: 4,
};
const recent = { from: '2027-01-07', to: '2027-01-11' };
const statNeeds = ['d.0.Query', 'd.0.Date', 'd.0.Clicks', 'd.0.Impressions', 'd.0.AvgImpressionPosition'];
const market = { country: 'us', language: 'en-US' };
const trial: Asked = ['GetKeywordStats', { q: 'search', ...market }, { d: [] }];
const crawl = {
  ...type('CrawlStats'),
  AllOtherCodes: 0,
  BlockedByRobotsTxt: 2,
  Code2xx: 96,
  Code301: 1,
  Code302: 0,
  Code4xx: 3,
  Code5xx: 0,
  ContainsMalware: 0,
  CrawlErrors: 3,
  CrawledPages: 100,
  Date: saturday,
  InIndex: 39,
  InLinks: 210,
};
const info = {
  ...type('UrlInfo'),
  AnchorCount: 5,
  DiscoveryDate: at('2026-11-02T10:00:00Z'),
  DocumentSize: 20480,
  HttpStatus: 200,
  IsPage: true,
  LastCrawledDate: at('2027-01-10T04:30:00Z'),
  TotalChildUrlCount: 0,
  Url: page,
};
const linkCounts = (url: string, Count: number, TotalPages: number) => ({
  d: { ...type('LinkCounts'), Links: [{ ...type('LinkCount'), Count, Url: url }], TotalPages },
});

describeConnector(connector, {
  credential,
  check: {
    recording: recording('the sites and one keyword', ['GetUserSites', {}, sites], trial),
    works: ['search.read', 'keywords.read'],
  },
  connect: {
    given: credential,
    recording: recording('two verified sites and one that is not', ['GetUserSites', {}, sites]),
    grant: {
      credential,
      expires_at: null,
      ends_at: null,
      external_id: code.toLowerCase(),
      external_name: 'shop.example and 1 more',
      scopes: [],
      can_write: false,
      resources: [
        { ref: site, name: 'shop.example', kind: 'site' },
        { ref: 'https://docs.shop.example/', name: 'docs.shop.example', kind: 'site' },
      ],
    },
  },
  reads: {
    sites: {
      args: {},
      recording: recording('the sites', ['GetUserSites', {}, sites]),
      answer: [
        { url: 'http://old.example/', is_verified: false },
        { url: site, is_verified: true },
        { url: 'https://docs.shop.example/', is_verified: true },
      ],
      needs: ['d', 'd.0.Url', 'd.0.IsVerified'],
    },
    daily_totals: {
      args: { site, ...recent },
      recording: recording('days before and inside the range', [
        'GetRankAndTrafficStats',
        { siteUrl: site },
        {
          d: [
            { ...type('RankAndTrafficStats'), Clicks: 2, Date: '/Date(1799481600000)/', Impressions: 25 },
            { ...type('RankAndTrafficStats'), Clicks: 1, Date: '/Date(1799222400000)/', Impressions: 20 },
          ],
        },
      ]),
      answer: [{ date: '2027-01-09', clicks: 2, impressions: 25 }],
      needs: ['d.0.Clicks', 'd.0.Date', 'd.0.Impressions'],
    },
    queries: {
      args: { site },
      recording: recording('two weeks of queries', [
        'GetQueryStats',
        { siteUrl: site },
        {
          d: [
            query('crop "png" image', saturday, 3, 40, [4, 7]),
            query('crop image', weekBefore, 0, 9, [-1, 12]),
          ],
        },
      ]),
      answer: [
        {
          period: 'week',
          date: '2027-01-02',
          query: 'crop image',
          page: null,
          clicks: 0,
          impressions: 9,
          position: 12,
          click_position: null,
        },
        { ...row, query: 'crop "png" image', page: null },
      ],
      needs: statNeeds,
    },
    pages: {
      args: { site, ...recent },
      recording: recording('a page', [
        'GetPageStats',
        { siteUrl: site },
        { d: [query(page, saturday, 3, 40, [4, 7])] },
      ]),
      answer: [{ ...row, query: null, page }],
      needs: statNeeds,
    },
    page_queries: {
      args: { site, page },
      recording: recording('the queries of a page', [
        'GetPageQueryStats',
        { siteUrl: site, page: `"${page}"` },
        { d: [query('crop image', saturday, 3, 40, [4, 7])] },
      ]),
      answer: [{ ...row, query: 'crop image', page }],
      needs: statNeeds,
    },
    query_pages: {
      args: { site, query: 'crop "png" image' },
      recording: recording('the pages of a query', [
        'GetQueryPageStats',
        { siteUrl: site, query: '"crop \\"png\\" image"' },
        { d: [query(page, saturday, 3, 40, [4, 7])] },
      ]),
      answer: [{ ...row, query: 'crop "png" image', page }],
      needs: statNeeds,
    },
    query_page_history: {
      args: { site, query: 'crop image', page },
      recording: recording('one query on one page', [
        'GetQueryPageDetailStats',
        { siteUrl: site, query: '"crop image"', page: `"${page}"` },
        { d: [{ ...type('DetailedQueryStats'), Clicks: 3, Date: saturday, Impressions: 40, Position: 5 }] },
      ]),
      answer: [{ period: 'week', date: '2027-01-09', clicks: 3, impressions: 40, position: 5 }],
      needs: ['d.0.Position', 'd.0.Date', 'd.0.Clicks', 'd.0.Impressions'],
    },
    query_daily: {
      args: { site, query: 'crop image' },
      recording: recording('one query by day', [
        'GetQueryTrafficStats',
        { siteUrl: site, query: '"crop image"' },
        { d: [{ ...type('RankAndTrafficStats'), Clicks: 3, Date: saturday, Impressions: 40 }] },
      ]),
      answer: [{ date: '2027-01-09', clicks: 3, impressions: 40 }],
      needs: ['d.0.Clicks', 'd.0.Date', 'd.0.Impressions'],
    },
    crawl_stats: {
      args: { site, ...recent },
      recording: recording('a day of the crawler', ['GetCrawlStats', { siteUrl: site }, { d: [crawl] }]),
      answer: [
        {
          date: '2027-01-09',
          crawled_pages: 100,
          crawl_errors: 3,
          in_index: 39,
          in_links: 210,
          code_2xx: 96,
          code_301: 1,
          code_302: 0,
          code_4xx: 3,
          code_5xx: 0,
          other_codes: 0,
          blocked_by_robots_txt: 2,
          contains_malware: 0,
          connection_timeouts: null,
          dns_failures: null,
        },
      ],
      needs: ['d.0.InIndex', 'd.0.InLinks', 'd.0.Date', 'd.0.Code4xx'],
    },
    crawl_issues: {
      args: { site },
      recording: recording('two things wrong with one page', [
        'GetCrawlIssues',
        { siteUrl: site },
        { d: [{ ...type('UrlWithCrawlIssues'), HttpCode: 404, InLinks: 10, Issues: 260, Url: page }] },
      ]),
      answer: [{ url: page, http_status: 404, issues: ['error_4xx', 'timeout'], in_links: 10 }],
      needs: ['d.0.Url', 'd.0.HttpCode', 'd.0.Issues'],
    },
    url_info: {
      args: { site, url: page },
      recording: recording('a page that Bing has', [
        'GetUrlInfo',
        { siteUrl: site, url: `"${page}"` },
        { d: info },
      ]),
      answer: {
        has_page: true,
        http_status: 200,
        discovered_at: '2026-11-02T10:00:00.000Z',
        last_crawled_at: '2027-01-10T04:30:00.000Z',
        document_bytes: 20480,
        anchor_count: 5,
      },
      needs: ['d', 'd.HttpStatus', 'd.IsPage', 'd.LastCrawledDate'],
    },
    linked_pages: {
      args: { site },
      recording: recording(
        'two pages of links',
        ['GetLinkCounts', { siteUrl: site, page: '0' }, linkCounts(site, 14, 2)],
        ['GetLinkCounts', { siteUrl: site, page: '1' }, linkCounts(page, 3, 2)],
      ),
      answer: {
        items: [
          { url: site, links: 14 },
          { url: page, links: 3 },
        ],
        next_cursor: null,
      },
      needs: ['d.TotalPages', 'd.Links', 'd.Links.0.Url', 'd.Links.0.Count'],
    },
    links_to: {
      args: { site, url: page, cursor: '1', most_pages: 1 },
      recording: recording('the middle one of three pages', [
        'GetUrlLinks',
        { siteUrl: site, link: `"${page}"`, page: '1' },
        {
          d: {
            ...type('LinkDetails'),
            Details: [{ ...type('LinkDetail'), AnchorText: 'a guide', Url: 'https://blog.example/post' }],
            TotalPages: 3,
          },
        },
      ]),
      answer: {
        items: [{ from_url: 'https://blog.example/post', anchor_text: 'a guide' }],
        next_cursor: '2',
      },
      needs: ['d.TotalPages', 'd.Details.0.Url', 'd.Details.0.AnchorText'],
    },
    keyword_volumes: {
      args: { keywords: ['rare term', 'crop image', 'crop image'], country: 'US', language: 'en-US' },
      recording: recording(
        'one keyword with too little, and one with two weeks',
        ['GetKeywordStats', { q: 'rare term', ...market }, { d: [] }],
        [
          'GetKeywordStats',
          { q: 'crop image', ...market },
          { d: [week(weekBefore, 597, 1397), week(saturday, 606, 1354)] },
        ],
      ),
      answer: [
        { keyword: 'rare term', weeks: [] },
        {
          keyword: 'crop image',
          weeks: [
            { date: '2027-01-02', impressions: 597, broad_impressions: 1397 },
            { date: '2027-01-09', impressions: 606, broad_impressions: 1354 },
          ],
        },
      ],
      needs: ['d.0.Date', 'd.0.Impressions', 'd.0.BroadImpressions'],
    },
    related_keywords: {
      args: { keyword: 'crop image', ...market, from: '2026-12-01', to: '2026-12-31' },
      recording: recording('a related keyword', [
        'GetRelatedKeywords',
        { q: 'crop image', ...market, startDate: '2026-12-01', endDate: '2026-12-31' },
        {
          d: [{ ...type('Keyword'), BroadImpressions: 900, Impressions: 310, Query: 'crop image online' }],
        },
      ]),
      answer: [{ keyword: 'crop image online', impressions: 310, broad_impressions: 900 }],
      needs: ['d.0.Query', 'd.0.Impressions', 'd.0.BroadImpressions'],
    },
  },
  writes: {},
});

function on(recorded: Recording) {
  const clock = createTestClock();
  const played = replay(recorded);
  const { context } = createContext(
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
  return { context, played, run: <Result>(work: Promise<Result>) => drive(clock, work) };
}
const failure = (code: number, message: string): Asked => [
  'GetUserSites',
  {},
  { ErrorCode: code, Message: message },
  400,
];
const accept = (context: Parameters<typeof connector.check>[0]) =>
  connector.connect.accept(context, { values: credential, can_write: true });

describe('what Bing answers with 400', () => {
  test('a wrong key, in the words of the service', async () => {
    const { context, run } = on(recording('a wrong key', failure(3, 'ERROR!!! InvalidApiKey')));
    await expect(run(accept(context))).rejects.toMatchObject({
      kind: 'credential_refused',
      code: '3',
      message: 'Bing Webmaster Tools answered 400: The API key is not valid',
    });
  });

  test.each([
    [1, 'unavailable', 3],
    [4, 'rate_limited', 3],
    [5, 'rate_limited', 3],
    [6, 'forbidden', 1],
    [8, 'invalid', 1],
    [10, 'credential_refused', 1],
    [11, 'not_found', 1],
    [14, 'forbidden', 1],
    [16, 'invalid', 1],
  ])('the code %i is %s', async (code, kind, tries) => {
    const answer = failure(code, 'ERROR!!!');
    const { context, run, played } = on(recording('an error', answer, answer, answer));
    await expect(run(connector.reads.sites.run(context, {}))).rejects.toMatchObject({
      kind,
      code: String(code),
    });
    expect(played.asked).toHaveLength(tries);
  });
});

describe('connecting', () => {
  test('refuses a key whose account has no verified site', async () => {
    const none = { d: [siteRow(site, false)] };
    const { context, run } = on(recording('no verified site', ['GetUserSites', {}, none]));
    await expect(run(accept(context))).rejects.toMatchObject({
      kind: 'invalid',
      message: expect.stringContaining('no verified site'),
    });
  });

  test('says in the check what does not work any more', async () => {
    const { context, run } = on(
      recording(
        'no site and no keywords',
        ['GetUserSites', {}, { d: [] }],
        [trial[0], trial[1], { ErrorCode: 13, Message: 'NotAllowed' }, 400],
      ),
    );
    expect(await run(connector.check(context))).toMatchObject({
      capabilities: { 'search.read': { state: 'refused' }, 'keywords.read': { state: 'refused' } },
      resources: [],
    });
  });
});

describe('the state of a page in the index', () => {
  const state = async (json: unknown, status?: number) => {
    const { context, run } = on(
      recording('a page', ['GetUrlInfo', { siteUrl: site, url: `"${page}"` }, json, status]),
    );
    return run(connector.reads.url_info.run(context, { site, url: page }));
  };

  test.each([
    ['is not known', { ErrorCode: 11, Message: 'NotFound' }, 400],
    ['has no answer', { d: null }, 200],
  ])('an address that %s', async (_, json, status) => {
    expect(await state(json, status)).toMatchObject({ has_page: false, last_crawled_at: null });
  });

  test('one that was found and never fetched, or that answered with an error', async () => {
    const never = { ...info, HttpStatus: 0, LastCrawledDate: '/Date(-62135568000000-0800)/' };
    expect(await state({ d: never })).toMatchObject({
      has_page: false,
      http_status: null,
      last_crawled_at: null,
      discovered_at: '2026-11-02T10:00:00.000Z',
    });
    expect(await state({ d: { ...info, HttpStatus: 404 } })).toMatchObject({
      has_page: false,
      http_status: 404,
    });
  });
});

test.each([
  ['Redmond, with its offset in summer', '/Date(1316156400000-0700)/', '2011-09-16'],
  ['Redmond, with its offset in winter', '/Date(1799481600000-0800)/', '2027-01-09'],
  ['Redmond, with no offset', '/Date(1316156400000)/', '2011-09-16'],
  ['UTC, with no offset', '/Date(1795305600000)/', '2026-11-22'],
  ['UTC, with an offset of nothing', '/Date(1795305600000+0000)/', '2026-11-22'],
])('a day that begins at midnight in %s', async (_, midnight, date) => {
  const { context, run } = on(
    recording('a day', [
      'GetRankAndTrafficStats',
      { siteUrl: site },
      { d: [{ Clicks: 15, Date: midnight, Impressions: 100 }] },
    ]),
  );
  expect(await run(connector.reads.daily_totals.run(context, { site, from: date, to: date }))).toEqual([
    { date, clicks: 15, impressions: 100 },
  ]);
});

test('a place that Bing does not have is none, whether it writes -1 or 0', async () => {
  const { context, run } = on(
    recording('weeks without a place', [
      'GetPageStats',
      { siteUrl: site },
      { d: [query(page, weekBefore, 0, 9, [-1, -1]), query(page, saturday, 0, 9, [0, 1])] },
    ]),
  );
  expect(await run(connector.reads.pages.run(context, { site }))).toMatchObject([
    { click_position: null, position: null },
    { click_position: null, position: 1 },
  ]);
});

describe('a week', () => {
  const dates = async (range: { from?: string; to?: string }) => {
    const weeks = ['2026-12-26', '2027-01-02', '2027-01-09', '2027-01-16'];
    const rows = weeks.map((day) => query('crop image', at(`${day}T08:00:00Z`), 1, 9, [4, 7]));
    const { context, run } = on(recording('four weeks', ['GetQueryStats', { siteUrl: site }, { d: rows }]));
    return (await run(connector.reads.queries.run(context, { site, ...range }))).map(({ date }) => date);
  };

  test('is there when a part of it may be in the range, also of five days', async () => {
    expect(await dates({ from: '2027-01-04', to: '2027-01-08' })).toEqual(['2027-01-02', '2027-01-09']);
    expect(await dates({ from: '2027-01-08' })).toEqual(['2027-01-02', '2027-01-09', '2027-01-16']);
    expect(await dates({ to: '2026-12-20' })).toEqual(['2026-12-26']);
  });

  test('is not there when all of it is outside', async () => {
    expect(await dates({ from: '2027-01-09', to: '2027-01-09' })).toEqual(['2027-01-09', '2027-01-16']);
    expect(await dates({ from: '2027-01-23' })).toEqual([]);
  });
});

describe('null in the place of a list', () => {
  const words = 'crop image';
  const { reads } = connector;
  const asPage = { siteUrl: site, page: `"${page}"` };
  const asQuery = { siteUrl: site, query: `"${words}"` };
  type Context = Parameters<typeof connector.check>[0];
  const lists: [
    method: string,
    params: Record<string, string>,
    run: (context: Context) => Promise<unknown>,
  ][] = [
    ['GetUserSites', {}, (context) => reads.sites.run(context, {})],
    ['GetRankAndTrafficStats', { siteUrl: site }, (context) => reads.daily_totals.run(context, { site })],
    ['GetQueryStats', { siteUrl: site }, (context) => reads.queries.run(context, { site })],
    ['GetPageStats', { siteUrl: site }, (context) => reads.pages.run(context, { site })],
    ['GetPageQueryStats', asPage, (context) => reads.page_queries.run(context, { site, page })],
    ['GetQueryPageStats', asQuery, (context) => reads.query_pages.run(context, { site, query: words })],
    [
      'GetQueryPageDetailStats',
      { ...asQuery, page: `"${page}"` },
      (context) => reads.query_page_history.run(context, { site, query: words, page }),
    ],
    ['GetQueryTrafficStats', asQuery, (context) => reads.query_daily.run(context, { site, query: words })],
    ['GetCrawlStats', { siteUrl: site }, (context) => reads.crawl_stats.run(context, { site })],
    ['GetCrawlIssues', { siteUrl: site }, (context) => reads.crawl_issues.run(context, { site })],
    [
      'GetRelatedKeywords',
      { q: words, ...market, startDate: '2026-12-01', endDate: '2026-12-31' },
      (context) =>
        reads.related_keywords.run(context, {
          keyword: words,
          ...market,
          from: '2026-12-01',
          to: '2026-12-31',
        }),
    ],
  ];
  test.each(lists)('is an empty one: %s', async (method, params, read) => {
    const { context, run } = on(recording('nothing', [method, params, { d: null }]));
    expect(await run(read(context))).toEqual([]);
  });

  test('is a keyword with no weeks, and a site with no links', async () => {
    const { context, run } = on(
      recording(
        'nothing',
        ['GetKeywordStats', { q: words, ...market }, { d: null }],
        ['GetLinkCounts', { siteUrl: site, page: '0' }, { d: null }],
        [
          'GetUrlLinks',
          { siteUrl: site, link: `"${page}"`, page: '0' },
          { d: { Details: null, TotalPages: 0 } },
        ],
      ),
    );
    const some = { cursor: null, most_pages: 1 };
    expect(await run(reads.keyword_volumes.run(context, { keywords: [words], ...market }))).toEqual([
      { keyword: words, weeks: [] },
    ]);
    expect(await run(reads.linked_pages.run(context, { site, ...some }))).toEqual({
      items: [],
      next_cursor: null,
    });
    expect(await run(reads.links_to.run(context, { site, url: page, ...some }))).toEqual({
      items: [],
      next_cursor: null,
    });
  });
});

describe('when Bing says that we ask too often', () => {
  const body = { ErrorCode: 4, Message: 'ERROR!!! ThrottleUser' };

  test('the connection rests for five minutes, and then goes on', async () => {
    const setting = await createSetting([connector]);
    try {
      const { host, asOmar, asked, clock, row: connection } = setting;
      setting.provider(({ url }) => (url.includes('GetUserSites') ? sites : { d: [] }));
      const orgId = codonic.id;
      const connected = await setting.drive(
        host.connect.accept(orgId, { provider: 'bing_webmaster', values: credential, can_write: false }),
      );
      const { connection_id } = await asOmar('connection.connect', (call) =>
        host.connect.complete(call, connected),
      );
      expect(await setting.drive(host.check(orgId, connection_id))).toBe('healthy');

      const read = () =>
        setting.drive(
          host.read(orgId, { provider: 'bing_webmaster', connection_id, method: 'queries', args: { site } }),
        );
      const now = clock.now();
      const until = new Date(Math.floor(now.getTime() / 1000) * 1000 + 5 * 60_000);
      setting.provider(() => status(400, body, { date: now.toUTCString() }));
      await expect(read()).rejects.toMatchObject({ kind: 'rate_limited', code: '4', retry_at: until });
      expect(asked).toHaveLength(1);
      expect(await connection(connection_id)).toMatchObject({ slowed_until: until, state: 'degraded' });

      await expect(read()).rejects.toMatchObject({ kind: 'rate_limited' });
      expect(asked).toHaveLength(1);

      setting.provider(({ url }) => (url.includes('GetUserSites') ? sites : { d: null }));
      await clock.advance(5 * 60_000);
      expect(await read()).toMatchObject({ answer: [] });
      expect(await connection(connection_id)).toMatchObject({ slowed_until: null });
    } finally {
      await setting.database.drop();
    }
  });

  test('an answer with no time of its own is waited for all the same', async () => {
    const answer: Asked = ['GetUserSites', {}, body, 400];
    const { context, run } = on(recording('no date', answer, answer, answer));
    await expect(run(connector.reads.sites.run(context, {}))).rejects.toMatchObject({
      status: 400,
      // Three tries, 1 and 4 seconds apart, and then five minutes.
      retry_at: new Date('2027-01-12T09:05:05Z'),
    });
  });
});
