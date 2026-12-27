import { createTestClock, createTestIds } from '@superseo/testing';
import { codonic, people } from '@superseo/testing/world';
import { describe, expect, test } from 'vitest';
import type { ConnectionFacts } from '../src/core/adapter.ts';
import { createContext, createMintCache } from '../src/core/context.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector, { readDashboardAddress } from '../src/providers/chrome_web_store/index.ts';
import {
  failure,
  host,
  item,
  metricRow,
  metricsOf,
  publisher,
  rating,
  recorded,
  review,
  reviewsOf,
  status,
} from './chrome_web_store.recordings.ts';
import { codeForTokens, hidden, renewal } from './google_search_console.recordings.ts';
import { createSetting, app as platformApp } from './setting.ts';

const scope = 'https://www.googleapis.com/auth/chromewebstore.readonly';
const credential = { access_token: 'marker-access-1', refresh_token: 'marker-refresh-1' };
const app = { client_id: 'client-1.apps.googleusercontent.com', client_secret: 'marker-secret-1' };
const five = ['impressions', 'page-views', 'installs', 'uninstalls', 'users-7d'];
const days = { from: '2027-01-07', to: '2027-01-11' };
const yesterday = { from: '2027-01-11', to: '2027-01-11', metrics: ['installs'] };
const row = (date: string, metric: string, value: number, dimension_value: string | null = null) => ({
  date,
  dimension_value,
  metric,
  value,
  unique_users: null,
});

describeConnector(connector, {
  credential,
  app,
  connection: { host, external_id: item, can_write: false },
  check: {
    recording: recorded(
      'an extension that can be read',
      status(),
      metricsOf(yesterday, { metricRows: [metricRow(11, { installs: '7' })] }),
      rating(),
    ),
    works: ['status.read', 'metrics.read', 'reviews.read'],
  },
  connect: {
    given: { code: '4/0AbCode', scope },
    keep: { verifier: 'marker-verifier-1' },
    recording: recorded('a consent', codeForTokens(scope), status()),
    grant: {
      external_id: item,
      external_name: `Extension ${item}`,
      credential: { access_token: hidden, refresh_token: hidden },
      expires_at: new Date('2027-01-12T09:59:59Z'),
      ends_at: null,
      scopes: [scope],
      can_write: false,
      resources: [{ ref: item, name: `Extension ${item}`, kind: 'extension' }],
    },
  },
  renew: {
    recording: recorded('a renewal', renewal(scope)),
    renewal: { credential: { access_token: hidden, refresh_token: 'marker-refresh-1' } },
  },
  reads: {
    status: {
      args: { item_id: item },
      recording: recorded('one version live and one in review', status()),
      answer: {
        item_id: item,
        published: { state: 'published', packages: [{ version: '1.2.0', deploy_percentage: 100 }] },
        submitted: { state: 'pending_review', packages: [{ version: '1.3.0', deploy_percentage: 25 }] },
        is_taken_down: false,
        is_warned: false,
      },
      needs: ['itemId', 'publishedItemRevisionStatus.state', 'submittedItemRevisionStatus.state'],
    },
    metrics: {
      args: { item_id: item, ...days, dimension: 'utm_source' },
      recording: recorded(
        'two pages of days by source',
        metricsOf(
          { metrics: five, ...days, dimension: 'utm-source' },
          {
            metricRows: [metricRow(10, { impressions: '120', installs: '4' }, 'reddit')],
            nextPageToken: 'p2',
          },
        ),
        metricsOf(
          { metrics: five, ...days, dimension: 'utm-source', page: 'p2' },
          {
            metricRows: [
              metricRow(11, { 'page-views': '31', uninstalls: null, 'users-7d': '19' }, 'newsletter'),
            ],
          },
        ),
      ),
      answer: {
        time_zone: 'America/Los_Angeles',
        time_zone_is_assumed: true,
        dimension: 'utm_source',
        rows: [
          row('2027-01-10', 'impressions', 120, 'reddit'),
          row('2027-01-10', 'installs', 4, 'reddit'),
          row('2027-01-11', 'page_views', 31, 'newsletter'),
          row('2027-01-11', 'uninstalls', 0, 'newsletter'),
          // The weekly users, which is what `cws.users` is.
          row('2027-01-11', 'users_7d', 19, 'newsletter'),
        ],
        cut_off: false,
        not_available: [],
      },
      needs: [
        'metricRows.0.date',
        'metricRows.0.date.day',
        'metricRows.0.dimensionValues',
        'metricRows.0.metricValues',
        'metricRows.0.metricValues.0.metric',
      ],
    },
    reviews: {
      args: { item_id: item },
      recording: recorded(
        'two pages of reviews',
        reviewsOf(
          {
            reviews: [review('r3', 5, '2027-01-11T10:00:00.123456789Z', 'Does what it says')],
            nextPageToken: 'p2',
          },
          undefined,
        ),
        reviewsOf({ reviews: [review('r2', 1, '2026-12-01T08:00:00Z')] }, 'p2'),
      ),
      answer: {
        reviews: [
          {
            external_review_id: 'r3',
            stars: 5,
            body: 'Does what it says',
            written_at: '2027-01-11T10:00:00.123Z',
          },
          { external_review_id: 'r2', stars: 1, body: '', written_at: '2026-12-01T08:00:00.000Z' },
        ],
        next_cursor: null,
      },
      needs: ['reviews.0.name', 'reviews.0.rating', 'reviews.0.createTime'],
    },
    rating_summary: {
      args: { item_id: item },
      recording: recorded('ratings, and none of two stars', rating()),
      answer: {
        rating: 4.4,
        ratings: 41,
        with_text: 18,
        by_stars: { '1': 3, '2': 0, '3': 4, '4': 5, '5': 29 },
      },
      needs: ['name'],
    },
  },
  writes: {},
});

const facts: ConnectionFacts = {
  id: 'a0000000-0000-4000-8000-000000000001',
  host,
  external_id: item,
  external_name: null,
  scopes: [scope],
  can_write: false,
  granted_resources: [],
  selected_resources: [],
};
function on(recording: Recording, connection: ConnectionFacts | null = facts, at = host) {
  const clock = createTestClock();
  const played = replay(recording);
  const { context } = createContext(
    {
      fetch: played.fetch,
      rates: { take: async () => ({ ok: true }) },
      clock,
      ids: createTestIds(),
      mints: createMintCache(),
    },
    connector,
    { orgId: 'a0000000-0000-4000-8000-000000000000', host: at, connection, credential, app },
  );
  return { context, played, run: <Result>(work: Promise<Result>) => drive(clock, work) };
}
const { metrics, reviews, rating_summary, status: statusRead } = connector.reads;

describe('the address that a person gives', () => {
  test.each([
    `https://chrome.google.com/webstore/devconsole/${publisher}/${item}/edit`,
    ` https://chrome.google.com/webstore/devconsole/${publisher.toUpperCase()}/${item}?hl=en `,
    `publishers/${publisher}/items/${item}`,
    `${publisher}/${item}`,
  ])('%s says the publisher and the extension', (typed) => {
    expect(readDashboardAddress(typed)).toBe(host);
    // A reconnect gives what was kept.
    expect(connector.readHost(host)).toBe(host);
  });

  test.each([
    '',
    publisher,
    item,
    `https://chromewebstore.google.com/detail/pad/${item}`,
    `${publisher}/${item}x`,
  ])('%s does not', (typed) => {
    expect(readDashboardAddress(typed)).toBeNull();
  });
});

describe('a connection', () => {
  test('to one extension reads no other of the same publisher', async () => {
    const { context, run, played } = on(recorded('nothing'));
    const other = { item_id: 'a'.repeat(32) };
    const args = metrics.args.parse({ ...other, ...days });
    for (const ask of [
      () => statusRead.run(context, other),
      () => metrics.run(context, args),
      () => reviews.run(context, { ...other, cursor: null }),
      () => rating_summary.run(context, other),
    ]) {
      await expect(run<unknown>(ask())).rejects.toMatchObject({
        kind: 'invalid',
        message: expect.stringContaining(item),
      });
    }
    expect(played.asked).toEqual([]);
  });

  test.each(['', publisher])('that does not say its extension is not connected: "%s"', async (at) => {
    const { context, run, played } = on(recorded('nothing'), { ...facts, host: at }, at);
    await expect(run(statusRead.run(context, { item_id: item }))).rejects.toMatchObject({
      kind: 'not_connected',
    });
    await expect(run(connector.check(context))).rejects.toMatchObject({ kind: 'not_connected' });
    expect(played.asked).toEqual([]);
  });

  test('is one for each extension, also of one publisher', async () => {
    const setting = await createSetting([connector]);
    try {
      setting.apps.set('google@', platformApp(JSON.stringify(app)));
      const redirect_uri = 'https://app.superseo.example/connections/callback';
      setting.provider(({ url }) =>
        url.startsWith('https://oauth2.googleapis.com/')
          ? codeForTokens(scope)[3]
          : url.endsWith(':fetchStatus')
            ? { itemId: url.slice(-(32 + ':fetchStatus'.length)).slice(0, 32) }
            : url.endsWith('/ratingSummary')
              ? { name: 'x' }
              : {},
      );
      const connect = async (extension: string) => {
        const { host: made, asOmar, drive: running } = setting;
        const prepared = await running(
          made.connect.prepare(codonic.id, {
            provider: 'chrome_web_store',
            host: `${publisher}/${extension}`,
            redirect_uri,
            can_write: false,
          }),
        );
        await asOmar('connection.connect', (call) => made.connect.begin(call, prepared));
        const finished = await running(
          made.connect.finish(codonic.id, {
            state: prepared.state,
            params: { code: '4/0AbCode', scope },
            redirect_uri,
            membership_id: people.omar.membershipId,
          }),
        );
        const { connection_id } = await asOmar('connection.connect', (call) =>
          made.connect.complete(call, finished),
        );
        await running(made.check(codonic.id, connection_id));
        return setting.row(connection_id);
      };
      const second = 'b'.repeat(32);
      for (const extension of [item, second]) {
        expect(await connect(extension)).toMatchObject({
          external_id: extension,
          state: 'healthy',
          granted_resources: [{ ref: extension }],
        });
      }
      await expect(connect(item)).rejects.toMatchObject({ kind: 'already_connected' });
    } finally {
      await setting.database.drop();
    }
  });
});

describe('the consent', () => {
  const finish = (recording: Recording) => {
    const { context, run } = on(recording, null);
    const made = { ...context, credential: { verifier: 'marker-verifier-1' } };
    return run(
      connector.connect.finish(made, {
        params: { code: '4/0AbCode' },
        redirect_uri: 'https://app.superseo.example/connections/callback',
      }),
    );
  };

  test('asks for reading alone, even when somebody wants to write', async () => {
    const { context } = on(recorded('nothing'), null);
    const given = { redirect_uri: 'https://app.superseo.example/x', state: 's', can_write: true };
    const { url } = await connector.connect.start(context, given);
    expect(new URL(url).searchParams.get('scope')).toBe(scope);
  });

  test.each([
    [403, 'PERMISSION_DENIED'],
    [404, 'NOT_FOUND'],
    [400, 'INVALID_ARGUMENT'],
  ])('an account that is not the publisher’s is told so (%i)', async (code, state) => {
    await expect(
      finish(recorded('no', codeForTokens(scope), status(failure(code, state, 'No.'), code))),
    ).rejects.toMatchObject({ kind: 'forbidden', message: expect.stringContaining('publisher') });
  });
});

describe('what Google refuses', () => {
  test.each([
    [401, failure(401, 'UNAUTHENTICATED', 'Expired.', 'ACCESS_TOKEN_EXPIRED'), 'credential_refused'],
    [403, failure(403, 'PERMISSION_DENIED', 'Not yours.'), 'forbidden'],
    [403, failure(403, 'PERMISSION_DENIED', 'Enable it.', 'SERVICE_DISABLED'), 'app_refused'],
    [404, failure(404, 'NOT_FOUND', 'No item.'), 'not_found'],
  ])('%i is told apart: %#', async (code, json, kind) => {
    const { context, run } = on(recorded('a refusal', status(json, code)));
    await expect(run(statusRead.run(context, { item_id: item }))).rejects.toMatchObject({ kind });
  });

  test('the check says which of the three does not work', async () => {
    const { context, run } = on(
      recorded(
        'no numbers',
        status(),
        metricsOf(yesterday, failure(403, 'PERMISSION_DENIED', 'The caller does not have permission'), 403),
        rating(),
      ),
    );
    expect((await run(connector.check(context))).capabilities).toMatchObject({
      'status.read': { state: 'works' },
      'metrics.read': { state: 'refused', reason: expect.stringContaining('permission') },
      'reviews.read': { state: 'works' },
    });
  });
});

describe('the metrics', () => {
  const invalid = failure(400, 'INVALID_ARGUMENT', 'Unsupported combination of metric and dimension.');
  const ask = (more: Record<string, unknown>) => metrics.args.parse({ item_id: item, ...days, ...more });

  test('one that cannot be split does not take the others with it', async () => {
    const asked = { ...days, dimension: 'utm-campaign' };
    const { context, run, played } = on(
      recorded(
        'installs by campaign, and users not',
        metricsOf({ ...asked, metrics: ['installs', 'users'] }, invalid, 400),
        metricsOf(
          { ...asked, metrics: ['installs'] },
          { metricRows: [metricRow(9, { installs: '3' }, 'launch')] },
        ),
        metricsOf({ ...asked, metrics: ['users'] }, invalid, 400),
      ),
    );
    const args = ask({ metrics: ['installs', 'users'], dimension: 'utm_campaign' });
    expect(await run(metrics.run(context, args))).toMatchObject({
      rows: [row('2027-01-09', 'installs', 3, 'launch')],
      not_available: ['users'],
    });
    expect(played.left()).toEqual([]);
  });

  test('when none can be read, the refusal is the answer', async () => {
    const { context, run } = on(
      recorded(
        'nothing goes',
        metricsOf({ ...days, metrics: ['installs', 'users'] }, invalid, 400),
        metricsOf({ ...days, metrics: ['installs'] }, invalid, 400),
        metricsOf({ ...days, metrics: ['users'] }, invalid, 400),
      ),
    );
    await expect(run(metrics.run(context, ask({ metrics: ['installs', 'users'] })))).rejects.toMatchObject({
      kind: 'invalid',
    });
  });

  test('totals have no dimension, may count people, and no rows are no failure', async () => {
    const total = metricRow(11, { installs: '9' }, undefined, '8');
    const { context, run } = on(
      recorded(
        'a total and an empty answer',
        metricsOf({ ...days, metrics: ['installs'] }, { metricRows: [total] }),
        metricsOf({ ...days, metrics: ['installs'] }, {}),
      ),
    );
    const args = ask({ metrics: ['installs'] });
    expect((await run(metrics.run(context, args))).rows).toEqual([
      { ...row('2027-01-11', 'installs', 9), unique_users: 8 },
    ]);
    expect((await run(metrics.run(context, args))).rows).toEqual([]);
  });

  test('that do not end within 100 pages are said to be cut off', async () => {
    const pages = Array.from({ length: 100 }, (_, at) =>
      metricsOf(
        { ...days, metrics: ['installs'], ...(at === 0 ? {} : { page: `p${at}` }) },
        { metricRows: [metricRow(9, { installs: '1' })], nextPageToken: `p${at + 1}` },
      ),
    );
    const { context, run, played } = on(recorded('no end', ...pages));
    const found = await run(metrics.run(context, ask({ metrics: ['installs'] })));
    expect(found.cut_off).toBe(true);
    expect(found.rows).toHaveLength(100);
    expect(played.left()).toEqual([]);
  });

  test.each([
    ['a day before the first', { from: '2027-01-12', to: '2027-01-11' }],
    ['the same metric twice', { metrics: ['installs', 'installs'] }],
    ['an unknown dimension', { dimension: 'gender' }],
    ['an id that is none', { item_id: 'extension' }],
  ])('refuses %s', (_, wrong) => {
    expect(metrics.args.safeParse({ item_id: item, ...days, ...wrong }).success).toBe(false);
  });
});

describe('the reviews', () => {
  test('stop at the time that is asked for', async () => {
    const { context, run, played } = on(
      recorded(
        'a new one and an old one',
        reviewsOf({
          reviews: [review('r3', 5, '2027-01-11T10:00:00Z', 'New'), review('r2', 2, '2027-01-01T10:00:00Z')],
          nextPageToken: 'p2',
        }),
      ),
    );
    const args = reviews.args.parse({ item_id: item, since: '2027-01-11T00:00:00Z' });
    expect(await run(reviews.run(context, args))).toMatchObject({
      reviews: [{ external_review_id: 'r3' }],
      next_cursor: null,
    });
    expect(played.asked).toHaveLength(1);
  });

  test('after 25 pages say where to go on, and go on from there', async () => {
    const pages = Array.from({ length: 25 }, (_, at) =>
      reviewsOf(
        { reviews: [review(`r${at}`, 4, '2026-12-01T08:00:00Z')], nextPageToken: `p${at + 1}` },
        at === 0 ? undefined : `p${at}`,
      ),
    );
    const { context, run } = on(recorded('many', ...pages, reviewsOf({ reviews: [] }, 'p25')));
    const first = await run(reviews.run(context, { item_id: item, cursor: null }));
    expect(first).toMatchObject({ next_cursor: 'p25' });
    expect(first.reviews).toHaveLength(25);
    expect(await run(reviews.run(context, { item_id: item, cursor: 'p25' }))).toEqual({
      reviews: [],
      next_cursor: null,
    });
  });
});

test('an extension that nobody rated has no rating, and not one of 0', async () => {
  const { context, run } = on(recorded('no ratings', rating({ name: 'publishers/p/items/i/ratingSummary' })));
  expect(await run(rating_summary.run(context, { item_id: item }))).toEqual({
    rating: null,
    ratings: 0,
    with_text: 0,
    by_stars: { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 },
  });
});

test('an extension that was never published has a status', async () => {
  const { context, run } = on(recorded('a draft', status({ name: 'x', itemId: item, takenDown: true })));
  expect(await run(statusRead.run(context, { item_id: item }))).toEqual({
    item_id: item,
    published: null,
    submitted: null,
    is_taken_down: true,
    is_warned: false,
  });
});
