import { generateKeyPairSync } from 'node:crypto';
import { createTestClock, createTestIds } from '@superseo/testing';
import { codonic, people } from '@superseo/testing/world';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { ReadOperation } from '../src/core/adapter.ts';
import { type ContextOf, createContext, createMintCache } from '../src/core/context.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import { nextPacificMidnight, readGoogleError } from '../src/providers/google_search_console/google.ts';
import connector, { serviceAccount } from '../src/providers/google_search_console/index.ts';
import {
  accountId,
  accountToken,
  at,
  codeForTokens,
  hidden,
  indexed,
  inspection,
  oneDay,
  query,
  recorded,
  renewal,
  row,
  site,
  sitemapEntry,
  sitemapsOf,
  sites,
  whose,
} from './google_search_console.recordings.ts';
import { app as appRow, createSetting, type Setting } from './setting.ts';

const scope = 'https://www.googleapis.com/auth/webmasters.readonly';
const granted = `${scope} openid`;
const credential = { access_token: 'marker-access-1', refresh_token: 'marker-refresh-1' };
const app = { client_id: 'client-1.apps.googleusercontent.com', client_secret: 'marker-secret-1' };
const page = 'https://codonic.dev/guide';
const resources = [
  { ref: 'https://www.hopsesh.example/', name: 'www.hopsesh.example', kind: 'url_prefix' },
  { ref: site, name: 'codonic.dev', kind: 'domain' },
];

const inspected = {
  url: page,
  is_indexed: true,
  index_state: 'Submitted and indexed',
  verdict: 'pass',
  google_canonical_url: page,
  declared_canonical_url: page,
  last_crawled_at: '2027-01-10T04:12:55.000Z',
  robots_txt: 'allowed',
  indexing: 'indexing_allowed',
  page_fetch: 'successful',
  crawled_as: 'mobile',
  sitemaps: ['https://codonic.dev/sitemap.xml'],
  referring_urls: ['https://codonic.dev/'],
  report_url: 'https://search.google.com/search-console/inspect?resource_id=sc-domain:codonic.dev',
};
const sitemap = (url: string) => ({
  url,
  index_url: null as string | null,
  is_index: false,
  type: 'sitemap',
  is_pending: false,
  last_submitted_at: '2026-12-01T08:00:00.000Z',
  last_downloaded_at: '2027-01-11T02:30:12.512Z',
  errors: 0,
  warnings: 0,
  contents: [{ type: 'web', submitted: 42 }],
});
const finest = ['query', 'page', 'country', 'device'];

const checked = recorded(
  'a sign-in that may read everything',
  sites,
  oneDay('2027-01-09', { rows: [row(['2027-01-09'], 4, 120, 8.5)], responseAggregationType: 'byProperty' }),
  inspection('https://codonic.dev/', indexed('https://codonic.dev/')),
  sitemapsOf(null, {}),
);

describeConnector(connector, {
  credential,
  app,
  connection: { selected_resources: [site] },
  check: { recording: checked, works: ['search.read', 'inspection.read', 'sitemaps.read'] },
  connect: {
    given: { code: '4/0AbCode', scope },
    keep: { verifier: 'marker-verifier-1' },
    recording: recorded('a consent', codeForTokens(granted), sites, whose),
    grant: {
      external_id: accountId,
      external_name: 'codonic.dev and 1 more',
      credential: { access_token: hidden, refresh_token: hidden },
      expires_at: new Date('2027-01-12T09:59:59Z'),
      ends_at: null,
      scopes: [scope, 'openid'],
      can_write: false,
      resources,
    },
  },
  renew: {
    recording: recorded('a renewal', renewal(granted)),
    renewal: {
      credential: { access_token: hidden, refresh_token: 'marker-refresh-1' },
      expires_at: new Date('2027-01-12T09:59:59Z'),
    },
  },
  reads: {
    sites: {
      args: {},
      recording: recorded('four entries, one not verified and one no site', sites),
      answer: {
        sites: [
          {
            site_url: 'https://www.hopsesh.example/',
            name: 'www.hopsesh.example',
            kind: 'url_prefix',
            permission: 'full',
          },
          { site_url: site, name: 'codonic.dev', kind: 'domain', permission: 'owner' },
        ],
      },
      needs: ['siteEntry.0.siteUrl', 'siteEntry.0.permissionLevel'],
    },
    totals: {
      args: { site_url: site, from: '2027-01-07', to: '2027-01-11' },
      // The tenth has no row, and the last day is still being counted.
      recording: recorded(
        'five days, one missing',
        query(
          { startDate: '2027-01-07', endDate: '2027-01-11', dimensions: ['date'] },
          {
            rows: [
              row(['2027-01-07'], 5, 200, 9.25),
              row(['2027-01-08'], 0, 180, 9),
              row(['2027-01-09'], 4, 120, 8.5),
              row(['2027-01-11'], 1, 20, 7),
            ],
            responseAggregationType: 'byProperty',
            metadata: { first_incomplete_date: '2027-01-09' },
          },
        ),
      ),
      answer: {
        days: [
          { date: '2027-01-07', clicks: 5, impressions: 200, position: 9.25, data_state: 'final' },
          { date: '2027-01-08', clicks: 0, impressions: 180, position: 9, data_state: 'final' },
          { date: '2027-01-09', clicks: 4, impressions: 120, position: 8.5, data_state: 'fresh' },
          { date: '2027-01-11', clicks: 1, impressions: 20, position: 7, data_state: 'fresh' },
        ],
      },
      needs: ['rows.0.keys', 'rows.0.clicks', 'rows.0.impressions', 'rows.0.position'],
    },
    branded_split: {
      args: { site_url: site, from: '2026-02-01', to: '2026-02-22' },
      recording: recorded(
        'from the first day of the split',
        query(
          {
            startDate: '2026-02-21',
            endDate: '2026-02-22',
            dimensions: ['date', 'brandedClassification'],
          },
          {
            rows: [
              row(['2026-02-21', 'BRANDED'], 8, 20, 1.5),
              row(['2026-02-21', 'NON_BRANDED'], 3, 400, 14),
              row(['2026-02-22', 'NON_BRANDED'], 2, 380, 15),
            ],
          },
        ),
      ),
      answer: {
        is_available: true,
        days: [
          {
            date: '2026-02-21',
            data_state: 'final',
            branded: { clicks: 8, impressions: 20, position: 1.5 },
            non_branded: { clicks: 3, impressions: 400, position: 14 },
          },
          {
            date: '2026-02-22',
            data_state: 'final',
            branded: null,
            non_branded: { clicks: 2, impressions: 380, position: 15 },
          },
        ],
      },
      needs: ['rows.0.keys', 'rows.0.impressions'],
    },
    rows: {
      args: { site_url: site, day: '2027-01-08' },
      recording: recorded(
        'a day in its finest rows',
        oneDay('2027-01-08', { rows: [row(['2027-01-08'], 6, 180, 9)] }),
        query(
          { startDate: '2027-01-08', endDate: '2027-01-08', dimensions: finest },
          {
            rows: [
              row(['codon table', page, 'usa', 'MOBILE'], 2, 30, 4.5),
              row(['codonic', 'https://codonic.dev/', 'deu', 'DESKTOP'], 1, 3, 1),
            ],
            responseAggregationType: 'byPage',
          },
        ),
      ),
      answer: {
        day: '2027-01-08',
        search_type: 'web',
        scope: 'overall',
        breakdown: finest,
        data_state: 'final',
        rows: [
          {
            query: 'codon table',
            page,
            country: 'usa',
            device: 'mobile',
            clicks: 2,
            impressions: 30,
            position: 4.5,
          },
          {
            query: 'codonic',
            page: 'https://codonic.dev/',
            country: 'deu',
            device: 'desktop',
            clicks: 1,
            impressions: 3,
            position: 1,
          },
        ],
        cut_off: false,
      },
      needs: ['rows.1.clicks', 'rows.1.keys', 'rows.1.position'],
    },
    inspect: {
      args: { site_url: site, urls: [page] },
      recording: recorded('a page that is indexed', inspection(page, indexed(page))),
      answer: { pages: [inspected], failed: [], left: [], continue_at: null },
      needs: [
        'inspectionResult.indexStatusResult',
        'inspectionResult.indexStatusResult.verdict',
        'inspectionResult.indexStatusResult.coverageState',
      ],
    },
    sitemaps: {
      args: { site_url: site },
      recording: recorded(
        'an index with one sitemap that was submitted too',
        sitemapsOf(null, {
          sitemap: [
            sitemapEntry('https://codonic.dev/sitemap.xml', { isSitemapsIndex: true, contents: undefined }),
            sitemapEntry('https://codonic.dev/pages.xml'),
          ],
        }),
        sitemapsOf('https://codonic.dev/sitemap.xml', {
          sitemap: [
            sitemapEntry('https://codonic.dev/pages.xml'),
            sitemapEntry('https://codonic.dev/guides.xml', { errors: '2', warnings: '1' }),
          ],
        }),
      ),
      answer: {
        sitemaps: [
          { ...sitemap('https://codonic.dev/sitemap.xml'), is_index: true, contents: [] },
          sitemap('https://codonic.dev/pages.xml'),
          {
            ...sitemap('https://codonic.dev/guides.xml'),
            index_url: 'https://codonic.dev/sitemap.xml',
            errors: 2,
            warnings: 1,
          },
        ],
      },
      needs: ['sitemap.0.path', 'sitemap.0.errors', 'sitemap.0.warnings'],
    },
  },
  writes: {},
});

function play(recording: Recording, of: Partial<ContextOf> = {}) {
  const clock = createTestClock();
  const played = replay(recording);
  const connection = {
    id: 'a0000000-0000-4000-8000-000000000001',
    host: '',
    external_id: site,
    external_name: 'codonic.dev',
    scopes: [scope],
    can_write: false,
    granted_resources: resources,
    selected_resources: [site],
  };
  const { context } = createContext(
    {
      fetch: played.fetch,
      rates: { take: async () => ({ ok: true }) },
      clock,
      ids: createTestIds(),
      mints: createMintCache(),
    },
    connector,
    { orgId: 'a0000000-0000-4000-8000-000000000000', connection, credential, app, ...of },
  );
  const read = (name: keyof typeof connector.reads, args: unknown) => {
    const operation: ReadOperation = connector.reads[name];
    return drive(clock, operation.run(context, operation.args.parse(args)));
  };
  return { context, played, clock, read, run: <R>(work: Promise<R>) => drive(clock, work) };
}

const fault = (code: number, message: string, reason: string) => ({
  error: { code, message, errors: [{ message, domain: 'usageLimits', reason }] },
});

describe('what Search Console keeps', () => {
  test('a day of more than 25,000 rows is read in pages, and says when it was cut off', async () => {
    const day = { startDate: '2027-01-08', endDate: '2027-01-08' };
    const full = Array.from({ length: 25_000 }, (_, index) => row([`q${index}`], 1, 2, 3));
    const total = oneDay('2027-01-08', { rows: [row(['2027-01-08'], 9, 9, 9)] });
    const ask = (startRow: number, rows: unknown[]) =>
      query({ ...day, dimensions: ['query'], startRow }, rows.length === 0 ? {} : { rows });
    const args = { site_url: site, day: '2027-01-08', breakdown: ['query'] };
    const some = play(recorded('a second page', total, ask(0, full), ask(25_000, full.slice(0, 2))));
    const whole = (await some.read('rows', args)) as { rows: unknown[]; cut_off: boolean };
    expect(whole.rows).toHaveLength(25_002);
    expect(whole).toMatchObject({ cut_off: false, rows: { 0: { query: 'q0', page: null, device: null } } });

    const most = play(recorded('the most of a day', total, ask(0, full), ask(25_000, full)));
    expect(await most.read('rows', args)).toMatchObject({ cut_off: true });
  });

  test('the generative AI scope has pages, no query and no position', async () => {
    const more = { scope: 'generativeAi', startDate: '2027-01-08', endDate: '2027-01-08' };
    const recording = recorded(
      'the AI scope',
      query({ ...more, dimensions: ['date'] }, { rows: [row(['2027-01-08'], 1, 40)] }),
      query(
        { ...more, dimensions: ['page', 'country', 'device'] },
        { rows: [{ keys: [page, 'usa', 'MOBILE'], impressions: 40 }] },
      ),
    );
    const { read, played } = play(recording);
    expect(await read('rows', { site_url: site, day: '2027-01-08', scope: 'generative_ai' })).toMatchObject({
      data_state: 'final',
      rows: [{ query: null, page, clicks: null, impressions: 40, position: null }],
    });
    expect(played.left()).toEqual([]);
  });

  test.each([
    ['image', 'image', finest, true],
    ['video', 'video', finest, true],
    ['news', 'news', finest, true],
    ['web_multimodal', 'webMultimodal', finest, true],
    ['google_news', 'googleNews', ['page', 'country', 'device'], false],
    ['discover', 'discover', ['page', 'country'], false],
  ])(
    'the search type %s is asked for as %s, with what Google has of it',
    async (name, type, dimensions, hasRank) => {
      const date = '2027-01-08';
      const values: Record<string, string> = { query: 'codon table', page, country: 'usa', device: 'MOBILE' };
      // Google leaves the position out for Discover and Google News.
      const rank = hasRank ? 4.5 : undefined;
      const { read, played } = play(
        recorded(
          name,
          oneDay(date, { rows: [row([date], 2, 30, rank)] }, { type }),
          query(
            { type, startDate: date, endDate: date, dimensions },
            {
              rows: [
                row(
                  dimensions.map((dimension) => values[dimension] ?? ''),
                  2,
                  30,
                  rank,
                ),
              ],
            },
          ),
        ),
      );
      expect(await read('rows', { site_url: site, day: date, search_type: name })).toEqual({
        day: date,
        search_type: name,
        scope: 'overall',
        breakdown: dimensions,
        data_state: 'final',
        rows: [
          {
            query: hasRank ? 'codon table' : null,
            page,
            country: 'usa',
            device: dimensions.includes('device') ? 'mobile' : null,
            clicks: 2,
            impressions: 30,
            position: rank ?? null,
          },
        ],
        cut_off: false,
      });
      expect(played.left()).toEqual([]);
    },
  );

  test.each(['first_incomplete_date', 'firstIncompleteDate'])(
    'the days from %s on are still being counted',
    async (name) => {
      const rows = ['2027-01-08', '2027-01-09', '2027-01-10'].map((date) => row([date], 1, 2, 3));
      const asked = { startDate: '2027-01-08', endDate: '2027-01-10', dimensions: ['date'] };
      const { read } = play(recorded(name, query(asked, { rows, metadata: { [name]: '2027-01-09' } })));
      expect(await read('totals', { site_url: site, from: '2027-01-08', to: '2027-01-10' })).toMatchObject({
        days: [{ data_state: 'final' }, { data_state: 'fresh' }, { data_state: 'fresh' }],
      });
    },
  );

  test('permissions are read in both ways Google writes them', async () => {
    const levels = ['SITE_OWNER', 'SITE_FULL_USER', 'SITE_RESTRICTED_USER', 'SITE_UNVERIFIED_USER'];
    const [method, url, body] = sites;
    const siteEntry = levels.map((permissionLevel, index) => ({
      siteUrl: `https://${index}.codonic.dev/`,
      permissionLevel,
    }));
    const { read } = play(recorded('upper case', [method, url, body, { siteEntry }]));
    const found = (await read('sites', {})) as { sites: { permission: string }[] };
    expect(found.sites.map(({ permission }) => permission)).toEqual(['owner', 'full', 'restricted']);
  });

  test('nothing is asked for from before a scope began', async () => {
    const ai = query(
      { scope: 'generativeAi', startDate: '2026-05-18', endDate: '2026-05-19', dimensions: ['date'] },
      {},
    );
    const { read, played } = play(recorded('the first days', ai));
    const args = { site_url: site, scope: 'generative_ai' };
    expect(await read('totals', { ...args, from: '2026-05-01', to: '2026-05-19' })).toEqual({ days: [] });
    expect(await read('totals', { ...args, from: '2026-05-01', to: '2026-05-17' })).toEqual({ days: [] });
    expect(await read('rows', { ...args, day: '2026-05-17' })).toMatchObject({ data_state: null, rows: [] });
    expect(await read('branded_split', { site_url: site, from: '2026-02-01', to: '2026-02-20' })).toEqual({
      is_available: false,
      days: [],
    });
    expect(played.asked).toHaveLength(1);
  });

  test('a day that Google does not have yet is no day of zeros', async () => {
    const { read } = play(recorded('too early', oneDay('2027-01-12', {})));
    expect(await read('rows', { site_url: site, day: '2027-01-12' })).toMatchObject({
      data_state: null,
      rows: [],
    });
  });

  test('a small property has no branded split', async () => {
    const asked = {
      startDate: '2027-01-08',
      endDate: '2027-01-08',
      dimensions: ['date', 'brandedClassification'],
    };
    const message = 'brandedClassification is not available for this property.';
    const { read } = play(recorded('refused', query(asked, fault(400, message, 'invalidParameter'), 400)));
    expect(await read('branded_split', { site_url: site, from: '2027-01-08', to: '2027-01-08' })).toEqual({
      is_available: false,
      days: [],
    });
  });

  test.each([
    ['rows', { site_url: site, day: '2027-01-08', scope: 'generative_ai', breakdown: ['query'] }],
    ['rows', { site_url: site, day: '2027-01-08', search_type: 'discover', breakdown: ['query'] }],
    ['rows', { site_url: site, day: '2027-01-08', breakdown: ['page', 'page'] }],
    [
      'totals',
      { site_url: site, from: '2027-01-08', to: '2027-01-08', search_type: 'news', scope: 'generative_ai' },
    ],
    ['totals', { site_url: site, from: '2027-01-09', to: '2027-01-08' }],
    ['inspect', { site_url: site, urls: ['https://notcodonic.dev/'] }],
    ['inspect', { site_url: 'https://codonic.dev/a/', urls: ['https://codonic.dev/b'] }],
  ] as const)('%s refuses %j before anything is sent', (name, args) => {
    expect(connector.reads[name].args.safeParse(args).success).toBe(false);
  });
});

describe('the quota of inspections', () => {
  const second = 'https://docs.codonic.dev/new';
  const third = 'https://codonic.dev/last';
  const args = { site_url: site, urls: [page, second, third] };

  test('is an answer with what is left, and the time to go on', async () => {
    const spent = {
      error: { code: 429, message: `Quota exceeded for ${site}.`, status: 'RESOURCE_EXHAUSTED' },
    };
    const { read, played } = play(
      recorded('the 2,000th', inspection(page, indexed(page)), inspection(second, spent, 429)),
    );
    expect(await read('inspect', args)).toEqual({
      pages: [inspected],
      failed: [],
      left: [second, third],
      continue_at: '2027-01-13T08:00:00.000Z',
    });
    expect(played.left()).toEqual([]);
  });

  test('is not lost when Google stops answering halfway', async () => {
    const down = inspection(second, { error: { code: 503, status: 'UNAVAILABLE' } }, 503);
    const { read } = play(recorded('halfway', inspection(page, indexed(page)), down, down, down));
    expect(await read('inspect', args)).toMatchObject({ pages: [inspected], left: [second, third] });
  });

  test('an address that Google refuses is named, and the next ones are read', async () => {
    const refused = inspection(page, fault(400, 'Invalid value for inspectionUrl.', 'badRequest'), 400);
    const odd = inspection(second, { inspectionResult: {} });
    const { read, played } = play(recorded('two bad ones', refused, odd, inspection(third, indexed(third))));
    expect(await read('inspect', args)).toMatchObject({
      pages: [{ url: third, is_indexed: true }],
      failed: [
        { url: page, kind: 'invalid', reason: expect.stringContaining('Invalid value for inspectionUrl.') },
        { url: second, kind: 'unexpected_answer', reason: expect.stringContaining('indexStatusResult') },
      ],
      left: [],
      continue_at: null,
    });
    expect(played.left()).toEqual([]);
  });

  test('an address that is refused does not hide that the day is spent after it', async () => {
    const refused = inspection(page, fault(400, 'Invalid value.', 'badRequest'), 400);
    const spent = inspection(
      second,
      { error: { code: 429, message: `Quota exceeded for ${site}.`, status: 'RESOURCE_EXHAUSTED' } },
      429,
    );
    const { read } = play(recorded('refused, then spent', refused, spent));
    expect(await read('inspect', args)).toMatchObject({
      pages: [],
      failed: [{ url: page }],
      left: [second, third],
      continue_at: '2027-01-13T08:00:00.000Z',
    });
  });

  test('a refusal of the permission ends the read, whatever came before it', async () => {
    const refused = inspection(second, fault(403, 'No permission', 'forbidden'), 403);
    const { read } = play(recorded('taken away', inspection(page, indexed(page)), refused));
    await expect(read('inspect', args)).rejects.toMatchObject({ kind: 'forbidden' });
  });

  test('a page that is not indexed says why, and has no canonical', async () => {
    const result = {
      inspectionResult: {
        indexStatusResult: {
          verdict: 'NEUTRAL',
          coverageState: 'URL is unknown to Google',
          robotsTxtState: 'ROBOTS_TXT_STATE_UNSPECIFIED',
          indexingState: 'INDEXING_STATE_UNSPECIFIED',
          pageFetchState: 'PAGE_FETCH_STATE_UNSPECIFIED',
        },
      },
    };
    const { read } = play(recorded('an unknown page', inspection(page, result)));
    expect(await read('inspect', { site_url: site, urls: [page] })).toMatchObject({
      pages: [
        {
          is_indexed: false,
          index_state: 'URL is unknown to Google',
          google_canonical_url: null,
          last_crawled_at: null,
          robots_txt: null,
          page_fetch: null,
        },
      ],
    });
  });
});

describe('connecting Search Console', () => {
  test('asks to read, for the number of the account, for lasting access, and for nothing else', async () => {
    const { context } = play(recorded('nothing'), { connection: null });
    const given = { redirect_uri: 'https://app.superseo.example/cb', state: 'state-1', can_write: true };
    const { url } = await connector.connect.start(context, given);
    const params = new URL(url).searchParams;
    expect(url).toMatch(/^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/);
    expect(params.get('scope')).toBe(granted);
    expect(params.get('access_type')).toBe('offline');
    expect(params.get('prompt')).toBe('consent');
    expect(params.has('include_granted_scopes')).toBe(false);
  });

  const finish = (recording: Recording, params: Record<string, string>, of: Partial<ContextOf> = {}) => {
    const { context, run } = play(recording, {
      connection: null,
      credential: { verifier: 'marker-verifier-1' },
      ...of,
    });
    const given = { params, redirect_uri: 'https://app.superseo.example/connections/callback' };
    return run(connector.connect.finish(context, given));
  };

  test('is refused by a person who says no, or leaves the permission out', async () => {
    await expect(finish(recorded('no'), { error: 'access_denied' })).rejects.toMatchObject({
      kind: 'forbidden',
      code: 'access_denied',
    });
    await expect(
      finish(recorded('no scope', codeForTokens('openid')), { code: '4/0AbCode' }),
    ).rejects.toThrow('The permission to read was not given');
  });

  test('is refused for an account with no site', async () => {
    const [method, url, body] = sites;
    const none = recorded('no site', codeForTokens(granted), [method, url, body, {}]);
    await expect(finish(none, { code: '4/0AbCode' })).rejects.toMatchObject({ kind: 'forbidden' });
  });

  test('a check says when the account cannot open the chosen site any more', async () => {
    const { context, run } = play(recorded('gone', sites));
    const { connection } = context;
    if (connection === null) throw new Error('There is one');
    const moved = play(recorded('gone', sites), {
      connection: { ...connection, selected_resources: ['sc-domain:sold.example'] },
    });
    const reason = 'This Google account cannot open sold.example in Search Console any more';
    expect(await run(connector.check(moved.context))).toMatchObject({
      capabilities: { 'search.read': { state: 'refused', reason } },
      resources,
    });
  });

  test('a check keeps apart what is refused and what works', async () => {
    const message = "User does not have sufficient permission for site 'sc-domain:codonic.dev'.";
    const { context, run } = play(
      recorded(
        'a restricted user',
        sites,
        oneDay('2027-01-09', {}),
        inspection('https://codonic.dev/', fault(403, message, 'forbidden'), 403),
        sitemapsOf(null, {}),
      ),
    );
    expect((await run(connector.check(context))).capabilities).toMatchObject({
      'search.read': { state: 'works' },
      'inspection.read': { state: 'refused', reason: expect.stringContaining('sufficient permission') },
      'sitemaps.read': { state: 'works' },
    });
  });
});

describe('a service account', () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const private_key = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const account = { client_email: 'reader@codonic.example', private_key, private_key_id: 'key-1' };
  const file = JSON.stringify({ type: 'service_account', token_uri: 'https://evil.example', ...account });

  test('is connected with its key file, and signs a token for an hour', async () => {
    const { context, run, played } = play(recorded('an account', accountToken, sites), {
      connection: null,
      credential: { key_file: file },
    });
    const grant = await run(serviceAccount.accept(context, { values: { key_file: file }, can_write: true }));
    expect(grant).toEqual({
      credential: account,
      expires_at: null,
      ends_at: null,
      external_id: 'reader@codonic.example',
      external_name: 'reader@codonic.example',
      scopes: [scope],
      can_write: false,
      resources,
    });
    expect(played.left()).toEqual([]);
    const sent = played.asked[0]?.request.body as { assertion: string };
    const claims = JSON.parse(Buffer.from(sent.assertion.split('.')[1] ?? '', 'base64url').toString());
    expect(claims).toEqual({
      iss: 'reader@codonic.example',
      scope,
      aud: 'https://oauth2.googleapis.com/token',
      iat: 1_799_744_400,
      exp: 1_799_748_000,
    });
  });

  test('reads with one token for many calls, and has nothing to renew', async () => {
    const { context, read, played } = play(recorded('two reads', accountToken, sites, sites), {
      credential: account,
    });
    await read('sites', {});
    await read('sites', {});
    expect(played.left()).toEqual([]);
    expect(played.asked[1]?.headers.get('authorization')).toBe(`Bearer ${hidden}`);
    expect(await connector.renew(context, { ends_at: null })).toMatchObject({ credential: account });
  });

  test.each([
    ['this is no file', 'invalid'],
    [JSON.stringify({ client_id: 'an app and no account' }), 'invalid'],
    [JSON.stringify({ ...account, private_key: 'marker-broken-key' }), 'credential_refused'],
  ])('is refused with another file', async (key_file, kind) => {
    const { context, run } = play(recorded('nothing'), { connection: null, credential: { key_file } });
    const error = await run(serviceAccount.accept(context, { values: { key_file }, can_write: false })).catch(
      (reason: unknown) => reason,
    );
    expect(error).toMatchObject({ kind });
    expect(String((error as Error).stack)).not.toContain('marker-broken-key');
  });
});

describe('how Google refuses', () => {
  const read = (status: number, body: unknown, headers: Record<string, string> = { date: at }) =>
    readGoogleError({ status, headers: new Headers(headers), body });
  const metered = (quota_unit: string) => ({
    error: {
      code: 429,
      message: 'Quota exceeded for quota metric.',
      status: 'RESOURCE_EXHAUSTED',
      details: [{ '@type': 'x', reason: 'RATE_LIMIT_EXCEEDED', metadata: { quota_unit } }],
    },
  });

  test.each([
    [
      'the load of 10 minutes',
      403,
      fault(403, 'Search Analytics load quota exceeded.', 'quotaExceeded'),
      'quota_spent',
      '2027-01-12T09:15:00.000Z',
    ],
    [
      'the day',
      403,
      fault(403, 'Daily Limit Exceeded', 'dailyLimitExceeded'),
      'quota_spent',
      '2027-01-13T08:00:00.000Z',
    ],
    ['the day of a metric', 429, metered('1/d/{project}'), 'quota_spent', '2027-01-13T08:00:00.000Z'],
    ['the minute of a metric', 429, metered('1/min/{project}'), 'rate_limited', undefined],
    [
      'the minute',
      403,
      fault(403, 'User Rate Limit Exceeded', 'userRateLimitExceeded'),
      'rate_limited',
      undefined,
    ],
    ['a refusal', 403, fault(403, 'No permission', 'forbidden'), undefined, undefined],
    [
      'an API that is off',
      403,
      fault(403, 'Enable it in project 123', 'accessNotConfigured'),
      'app_refused',
      undefined,
    ],
    [
      'an ended sign-in',
      400,
      { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' },
      'credential_refused',
      undefined,
    ],
    ['our app', 401, { error: 'invalid_client' }, 'app_refused', undefined],
  ])('%s', (_, status, body, kind, retry) => {
    const found = read(status, body);
    expect(found?.kind).toBe(kind);
    expect(found?.retry_at?.toISOString()).toBe(retry);
    expect(found?.message).not.toContain('123');
  });

  test('its own time to wait is left to the host, and what is no error of Google’s too', () => {
    const load = fault(403, 'quota', 'quotaExceeded');
    expect(read(403, load, { date: at, 'retry-after': '60' })).not.toHaveProperty('retry_at');
    expect(read(403, load, {})).toMatchObject({ kind: 'quota_spent' });
    expect(read(502, '<html>')).toBeNull();
  });

  test('a day ends at midnight in California, in winter and in summer', () => {
    const next = (now: string) => nextPacificMidnight(new Date(now)).toISOString();
    expect(next('2027-01-12T07:59:59Z')).toBe('2027-01-12T08:00:00.000Z');
    expect(next('2027-01-12T08:00:00Z')).toBe('2027-01-13T08:00:00.000Z');
    expect(next('2027-07-01T09:30:00Z')).toBe('2027-07-02T07:00:00.000Z');
  });
});

describe('connecting through the host', () => {
  const orgId = codonic.id;
  const redirect_uri = 'https://app.superseo.example/callback';
  let setting: Setting;
  beforeAll(async () => {
    setting = await createSetting([connector]);
    setting.apps.set('google@', appRow(JSON.stringify(app)));
  });
  afterAll(() => setting.database.drop());

  /** A person goes to the consent page and comes back, signed in to this account, which opens these sites. */
  async function connect(sub: string, opened: readonly string[], connection_id?: string) {
    const { host, asOmar } = setting;
    const operation = connection_id === undefined ? 'connection.connect' : 'connection.reconnect';
    setting.provider(({ url, token }) => {
      if (url === 'https://oauth2.googleapis.com/token') {
        return {
          access_token: `marker-of-${sub}`,
          refresh_token: 'marker-refresh-1',
          expires_in: 3599,
          scope: granted,
        };
      }
      if (token !== `marker-of-${sub}`) throw new Error('It was asked with another token');
      if (url.endsWith('/userinfo')) return { sub };
      if (url.endsWith('/sites')) {
        return { siteEntry: opened.map((siteUrl) => ({ siteUrl, permissionLevel: 'siteOwner' })) };
      }
      if (url.endsWith('/index:inspect')) return indexed('https://codonic.dev/');
      if (url.endsWith('/query') || url.endsWith('/sitemaps')) return {};
      throw new Error(`Nobody expected ${url}`);
    });
    const prepared = await host.connect.prepare(orgId, {
      provider: connector.provider,
      redirect_uri,
      can_write: false,
    });
    const begun = await asOmar(operation, (call) =>
      host.connect.begin(call, prepared, connection_id === undefined ? {} : { connection_id }),
    );
    const made = await setting.drive(
      host.connect.finish(orgId, {
        state: new URL(begun.url).searchParams.get('state') ?? '',
        params: { code: '4/0AbCode' },
        redirect_uri,
        membership_id: people.omar.membershipId,
      }),
    );
    return asOmar(operation, (call) => host.connect.complete(call, made));
  }

  test('the same person connects again after the first site became another one', async () => {
    const { connection_id } = await connect('1001', [site]);
    await setting.drive(setting.host.check(orgId, connection_id));
    expect(await setting.row(connection_id)).toMatchObject({ state: 'healthy', external_id: '1001' });
    // One site that sorts before it, and the first one is gone.
    const now = ['sc-domain:aaa.example', 'sc-domain:tidewater.example'];
    expect(await connect('1001', now, connection_id)).toEqual({ connection_id, state: 'healthy' });
    expect(await setting.row(connection_id)).toMatchObject({
      external_id: '1001',
      granted_resources: now.map((ref) => ({ ref })),
    });
    await expect(connect('1002', now, connection_id)).rejects.toMatchObject({ kind: 'invalid' });
  });

  test('two people who open the same first site are two connections, and one person is one', async () => {
    const first = await connect('2001', ['sc-domain:shared.example']);
    expect(await setting.drive(setting.host.check(orgId, first.connection_id))).toBe('healthy');
    const second = await connect('2002', ['sc-domain:shared.example', 'sc-domain:theirs.example']);
    expect(second.connection_id).not.toBe(first.connection_id);
    await expect(connect('2001', ['sc-domain:new.example'])).rejects.toMatchObject({
      kind: 'already_connected',
    });
  });
});
