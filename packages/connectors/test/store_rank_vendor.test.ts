import { createTestClock, createTestIds } from '@superseo/testing';
import { codonic } from '@superseo/testing/world';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { readRaw } from '../src/core/capture.ts';
import { createContext, createMintCache } from '../src/core/context.ts';
import type { Exchange } from '../src/core/exchange.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/store_rank_vendor/index.ts';
import { createSetting, app as platformApp, type Setting } from './setting.ts';

const app = { login: 'platform-account', password: 'made-up-password-9d20' };
const api = 'https://api.dataforseo.com/v3';
const searches = 'app_data/apple/app_searches';
const task_id = '01121100-1535-0428-0000-6099c37f7d21';
const reference = 'c0000000-0000-4000-8000-000000000007';

type Asked = [path: string, json: unknown, request?: { body?: unknown; status?: number }];

const recording = (name: string, ...asked: Asked[]): Recording => ({
  provider: 'store_rank_vendor',
  name,
  origin: 'written',
  recorded_at: null,
  source: 'https://docs.dataforseo.com/v3/app_data/apple/overview/ and the pages under it',
  exchanges: asked.map(
    ([path, json, { body, status = 200 } = {}]): Exchange => ({
      request: {
        method: body === undefined ? 'GET' : 'POST',
        url: `${api}/${path}`,
        ...(body === undefined ? {} : { body }),
      },
      response: { status, headers: { 'content-type': 'application/json' }, json },
    }),
  ),
});

const ok = [20000, 'Ok.'] as const;
/** The envelope that stands around every answer. `tag` is given back where a task was ordered with one. */
const answered = (
  result: unknown,
  { task = ok, cost = 0, tag }: { task?: readonly [number, string]; cost?: number; tag?: string } = {},
) => ({
  version: '0.1.20220422',
  status_code: 20000,
  status_message: 'Ok.',
  time: '0.1347 sec.',
  cost,
  tasks_count: 1,
  tasks_error: task[0] >= 40000 ? 1 : 0,
  tasks: [
    {
      id: task_id,
      status_code: task[0],
      status_message: task[1],
      time: '0.0369 sec.',
      cost,
      result_count: Array.isArray(result) ? result.length : 0,
      path: ['v3', 'app_data', 'apple'],
      data: { api: 'app_data', se: 'apple', ...(tag === undefined ? {} : { tag }) },
      result,
    },
  ],
});
const created = (cost: number) => answered(null, { task: [20100, 'Task Created.'], cost });
const user = (balance: number) =>
  answered([{ login: 'Platform-Account', timezone: 'Europe/London', money: { total: 50, balance } }]);
const notAuthorized = {
  status_code: 40100,
  status_message: 'You are not authorized to access this resource.',
  time: '0 sec.',
  cost: 0,
  tasks_count: 0,
  tasks_error: 0,
  tasks: [],
};

const listed = (rank: number, app_id: string, title: string, type = 'app_store_search_organic') => ({
  type,
  rank_group: rank,
  rank_absolute: rank,
  position: 'left',
  app_id,
  title,
  url: `https://apps.apple.com/us/app/made-up/id${app_id}`,
  icon: 'https://is2-ssl.mzstatic.com/image/thumb/made-up/512x512bb.jpg',
  reviews_count: 12,
  rating: { rating_type: 'Max5', value: 4.6, votes_count: 12, rating_max: 5 },
  is_free: true,
  price: { current: 0, regular: null, max_value: null, currency: 'USD', is_price_range: false },
});
const found = (items: unknown) => [
  {
    keyword: 'crop image',
    se_domain: 'itunes.apple.com',
    location_code: 2840,
    language_code: 'en',
    check_url: null,
    datetime: '2027-01-12 08:41:22 +00:00',
    se_results_count: 274,
    items_count: Array.isArray(items) ? items.length : 0,
    items,
  },
];
const words = { keyword: 'crop image', location_code: 2840, language_code: 'en' };
const order = { ...words, reference, most_micros: 10_000 };
const posted = { ...words, depth: 100, tag: reference };

const since = '2027-01-12T08:30:00.500Z';
/** A row of the vendor's list of all tasks. */
const set = (id: string, tag: string | null, status = '20100', cost = 0.0012) => ({
  id,
  url: `v3/${searches}/task_post`,
  datetime_posted: '2027-01-12 08:30:01 +00:00',
  datetime_done: null,
  status,
  cost,
  metadata: {
    api: 'app_data',
    function: 'app_searches',
    se: 'apple',
    ...words,
    ...(tag === null ? {} : { tag }),
  },
});
const list = (rows: unknown, offset = 0, from = '2027-01-12 08:25:00 +00:00'): Asked => [
  'app_data/id_list',
  answered(rows),
  {
    body: [
      {
        datetime_from: from,
        datetime_to: '2027-01-12 09:00:00 +00:00',
        limit: 1000,
        offset,
        sort: 'asc',
        include_metadata: true,
      },
    ],
  },
];
const ourTask = `${searches}/task_get/advanced/${task_id}`;
const inQueue = answered(null, { task: [40602, 'Task In Queue.'] });

describeConnector(connector, {
  credential: null,
  app,
  check: {
    recording: recording('the account', ['appendix/user_data', user(12.5)]),
    works: ['rankings.read'],
  },
  connect: {
    given: app,
    recording: recording('the account', ['appendix/user_data', user(12.5)]),
    grant: {
      credential: null,
      external_id: 'platform-account',
      external_name: 'Platform-Account',
      can_write: false,
      resources: [],
    },
  },
  reads: {
    locations: {
      args: {},
      recording: recording('two countries', [
        'app_data/apple/locations',
        answered([
          {
            location_code: 2036,
            location_name: 'Australia',
            location_name_parent: null,
            country_iso_code: 'AU',
            location_type: 'Country',
          },
          {
            location_code: 2840,
            location_name: 'United States',
            location_name_parent: null,
            country_iso_code: 'US',
            location_type: 'Country',
          },
        ]),
      ]),
      answer: [
        { location_code: 2036, name: 'Australia', country: 'au' },
        { location_code: 2840, name: 'United States', country: 'us' },
      ],
      needs: ['tasks', 'tasks.0.result.0.location_code', 'tasks.0.result.0.country_iso_code'],
    },
    languages: {
      args: {},
      recording: recording('two languages', [
        'app_data/apple/languages',
        answered([
          { language_name: 'English', language_code: 'en' },
          { language_name: 'German', language_code: 'de' },
        ]),
      ]),
      answer: [
        { language_code: 'en', name: 'English' },
        { language_code: 'de', name: 'German' },
      ],
      needs: ['tasks.0.result.0.language_code'],
    },
    start_reading: {
      args: order,
      recording: recording('an order', [`${searches}/task_post`, created(0.0012), { body: [posted] }]),
      answer: { task_id, cost_micros: 1_200 },
      needs: ['status_code', 'tasks', 'tasks.0.id', 'tasks.0.cost'],
    },
    find_reading: {
      args: { reference, since },
      recording: recording(
        'ours in the queue, among others',
        list([set('another', 'somebody-else'), set('live', null), set(task_id, reference, '40602')]),
        [ourTask, inQueue],
      ),
      answer: { state: 'found', task_id, cost_micros: 1_200 },
      needs: ['tasks', 'tasks.0.status_code'],
    },
    reading: {
      args: { task_id, reference },
      recording: recording('two apps', [
        `${searches}/task_get/advanced/${task_id}`,
        answered(found([listed(2, '443369807', 'Crop'), listed(1, '1370293473', 'Pad')]), { tag: reference }),
      ]),
      answer: {
        state: 'ready',
        read_at: '2027-01-12T08:41:22.000Z',
        apps: [
          {
            position: 1,
            app_id: '1370293473',
            name: 'Pad',
            url: 'https://apps.apple.com/us/app/made-up/id1370293473',
          },
          {
            position: 2,
            app_id: '443369807',
            name: 'Crop',
            url: 'https://apps.apple.com/us/app/made-up/id443369807',
          },
        ],
      },
      needs: [
        'tasks.0.status_code',
        'tasks.0.data.tag',
        'tasks.0.result.0.datetime',
        'tasks.0.result.0.items',
        'tasks.0.result.0.items.0.rank_absolute',
        'tasks.0.result.0.items.0.app_id',
      ],
    },
  },
  writes: {},
});

function on(recorded: Recording, held: Record<string, string> | null = app) {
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
    { orgId: 'a0000000-0000-4000-8000-000000000000', app: held },
  );
  return { ...made, played, run: <Result>(work: Promise<Result>) => drive(clock, work) };
}
const { reading, start_reading, find_reading, languages } = connector.reads;
const orderOn = (json: unknown, status?: number, given: Record<string, unknown> = {}) => {
  const { most_micros: _, ...sent } = { ...posted, most_micros: 0, ...given };
  const set = on(
    recording('an order', [
      `${searches}/task_post`,
      json,
      { body: [sent], ...(status === undefined ? {} : { status }) },
    ]),
  );
  const args = start_reading.args.parse({ ...order, ...given });
  return { ...set, answer: set.run(start_reading.run(set.context, args)) };
};

describe('what stands in an answer of 200', () => {
  test.each([
    [40100, 'app_refused'],
    [40104, 'app_refused'],
    [40210, 'app_refused'],
    [40202, 'rate_limited'],
    [40203, 'quota_spent'],
    [40501, 'invalid'],
  ])('the code %i is %s, and nothing was spent', async (code, kind) => {
    const { answer, cost } = orderOn(answered(null, { task: [code, 'No.'] }));
    await expect(answer).rejects.toMatchObject({ kind, code: String(code), happened: 'no' });
    expect(cost()).toBeNull();
  });

  test.each([[50000], [50301], [50401]])(
    'after the code %i nobody knows whether the order was taken',
    async (code) => {
      const { answer, cost, played } = orderOn(answered(null, { task: [code, 'It broke.'] }));
      await expect(answer).rejects.toMatchObject({
        kind: 'unavailable',
        code: String(code),
        happened: 'unknown',
        cost_micros: 1_200,
      });
      expect(cost()).toBe(1_200);
      expect(played.asked).toHaveLength(1);
    },
  );

  test('the same code for the whole request says no more', async () => {
    const whole = { ...answered(null), status_code: 50000, status_message: 'Internal Error.', tasks: null };
    await expect(orderOn(whole).answer).rejects.toMatchObject({ happened: 'unknown', cost_micros: 1_200 });
  });

  test('a question that broke did nothing', async () => {
    const { context, run } = on(
      recording('broken', ['app_data/apple/languages', answered(null, { task: [50000, 'It broke.'] })]),
    );
    await expect(run(languages.run(context, {}))).rejects.toMatchObject({ happened: 'no' });
  });

  test('a limit is waited for', async () => {
    const { answer } = orderOn(answered(null, { task: [40202, 'Too many.'] }));
    await expect(answer).rejects.toMatchObject({ retry_at: new Date('2027-01-12T09:01:00Z') });
  });
});

describe('what an order costs', () => {
  test('is what the vendor says', async () => {
    const { answer, cost } = orderOn(created(0.0024), undefined, { depth: 200 });
    expect(await answer).toEqual({ task_id, cost_micros: 2_400 });
    expect(cost()).toBe(2_400);
  });

  test('stays counted when nobody knows whether it was taken, and it is not sent again', async () => {
    const { answer, cost, played } = orderOn({}, 500, { depth: 300 });
    await expect(answer).rejects.toMatchObject({
      kind: 'unavailable',
      happened: 'unknown',
      cost_micros: 3_600,
    });
    expect(cost()).toBe(3_600);
    expect(played.asked).toHaveLength(1);
  });

  test.each([
    ['is of another form', { hello: 'there' }],
    ['names no task', { ...answered(null), tasks: [] }],
  ])('stays counted when the answer %s', async (_, json) => {
    const { answer, cost, played } = orderOn(json);
    await expect(answer).rejects.toMatchObject({
      kind: 'unexpected_answer',
      happened: 'unknown',
      cost_micros: 1_200,
    });
    expect(cost()).toBe(1_200);
    expect(played.asked).toHaveLength(1);
  });

  test('is never more than what was set aside for it', async () => {
    const { context, run, played, cost } = on(recording('nothing'));
    const args = start_reading.args.parse({ ...order, depth: 700, most_micros: 8_399 });
    await expect(run(start_reading.run(context, args))).rejects.toMatchObject({
      kind: 'budget_spent',
      happened: 'no',
    });
    expect(played.asked).toEqual([]);
    expect(cost()).toBeNull();
    const enough = orderOn(created(0.0084), undefined, { depth: 700, most_micros: 8_400 });
    expect(await enough.answer).toMatchObject({ cost_micros: 8_400 });
  });
});

test('the signs that the vendor would read as something else are kept', async () => {
  const { context, run } = on(
    recording('signs', [
      `${searches}/task_post`,
      created(0.0012),
      { body: [{ ...posted, keyword: '100%25 c%2B%2B' }] },
    ]),
  );
  const args = start_reading.args.parse({ ...order, keyword: '100% c++' });
  expect(await run(start_reading.run(context, args))).toMatchObject({ task_id });
});

test.each([
  ['a depth that is paid for and not used', { depth: 150 }],
  ['more than the vendor reads', { depth: 800 }],
  ['no words', { keyword: ' ' }],
  ['no reference', { reference: undefined }],
  ['no money set aside', { most_micros: undefined }],
])('refuses %s before anything is paid', (_, wrong) => {
  expect(start_reading.args.safeParse({ ...order, ...wrong }).success).toBe(false);
});

test.each([
  ['in the queue', [40602, 'Task In Queue.'], { state: 'waiting' }],
  ['handed over', [40601, 'Task Handed.'], { state: 'waiting' }],
  ['created', [20100, 'Task Created.'], { state: 'waiting' }],
  ['without results', [40102, 'No Search Results.'], { state: 'ready', read_at: null, apps: [] }],
  ['failed', [40103, 'Task execution failed.'], { state: 'failed', reason: 'Task execution failed.' }],
  ['read in part', [40106, 'Partial results.'], { state: 'failed', reason: 'Partial results.' }],
] as const)('a reading that is %s', async (_, code, expected) => {
  const { context, run } = on(
    recording('a task', [
      `${searches}/task_get/advanced/${task_id}`,
      answered(null, { task: code, tag: reference }),
    ]),
  );
  expect(await run(reading.run(context, { task_id, reference }))).toEqual(expected);
});

test('a reading that is ready and holds nothing is not an answer', async () => {
  const { context, run } = on(
    recording('nothing', [`${searches}/task_get/advanced/${task_id}`, answered(null, { tag: reference })]),
  );
  await expect(run(reading.run(context, { task_id, reference }))).rejects.toMatchObject({
    kind: 'unexpected_answer',
  });
});

test('a place that is no search result is left out, should the vendor ever add a type', async () => {
  const items = [listed(1, '1', 'An advertisement', 'a_type_that_is_not_documented'), listed(2, '2', 'Pad')];
  const { context, run } = on(recording('a new type', [ourTask, answered(found(items), { tag: reference })]));
  expect(await run(reading.run(context, { task_id, reference }))).toMatchObject({ apps: [{ app_id: '2' }] });
});

test.each([
  ['ready', answered(found([listed(1, '1', 'Pad')]), { tag: 'somebody-else' })],
  ['waiting', answered(null, { task: [40602, 'Task In Queue.'], tag: 'somebody-else' })],
])('a reading that somebody else ordered and that is %s is not there', async (_, json) => {
  const { context, run } = on(recording('of another', [ourTask, json]));
  await expect(run(reading.run(context, { task_id, reference }))).rejects.toMatchObject({
    kind: 'not_found',
  });
});

describe('an order whose answer was lost', () => {
  const find = (recorded: Recording, asked: Record<string, unknown> = {}) => {
    const made = on(recorded);
    const args = find_reading.args.parse({ reference, since, ...asked });
    return { ...made, answer: made.run(find_reading.run(made.context, args)) };
  };
  const others = (count: number, from = 0) =>
    Array.from({ length: count }, (_, at) => set(`other-${from + at}`, `of-another-${from + at}`));

  test('was never taken when it is in no list, a while after it was sent', async () => {
    expect(await find(recording('others', list(others(2)))).answer).toEqual({ state: 'not_ordered' });
    const nothing = recording('nothing', [
      'app_data/id_list',
      answered(null, { task: [40102, 'No Search Results.'] }),
      list([])[2],
    ]);
    expect(await find(nothing).answer).toEqual({ state: 'not_ordered' });
  });

  test('may still come when it was sent just now', async () => {
    const recorded = recording('too early', list([], 0, '2027-01-12 08:45:01 +00:00'));
    expect(await find(recorded, { since: '2027-01-12T08:50:01Z' }).answer).toEqual({
      state: 'too_early',
      ask_again_at: '2027-01-12T09:00:01.000Z',
    });
  });

  test('is found behind the first thousand, and also when it was read or failed', async () => {
    const { answer, played } = find(
      recording('the second page', list(others(1_000)), list([set(task_id, reference, '40103', 0)], 1_000), [
        ourTask,
        answered(null, { task: [40103, 'Task execution failed.'], tag: reference }),
      ]),
    );
    expect(await answer).toEqual({ state: 'found', task_id, cost_micros: 0 });
    expect(played.left()).toEqual([]);
  });

  test('is not said to be missing when the list is too long to look through', async () => {
    const pages = Array.from({ length: 10 }, (_, at) => list(others(1_000, at * 1_000), at * 1_000));
    const { answer, played } = find(recording('ten thousand', ...pages));
    await expect(answer).rejects.toMatchObject({ kind: 'invalid', message: expect.stringContaining('more') });
    expect(played.asked).toHaveLength(10);
  });

  test.each([
    ['id', { id: undefined }],
    ['metadata', { metadata: undefined }],
    ['metadata', { metadata: null }],
  ])('is not said to be missing when the list has no %s', async (field, wrong) => {
    const { answer } = find(recording('another form', list([{ ...set('a', null), ...wrong }])));
    await expect(answer).rejects.toMatchObject({
      kind: 'unexpected_answer',
      message: expect.stringContaining(field),
    });
  });

  test.each([['2027-01-12T09:00:01Z'], ['2026-12-01T00:00:00Z']])(
    'cannot be looked for since %s',
    async (from) => {
      const { answer, played } = find(recording('nothing'), { since: from });
      await expect(answer).rejects.toMatchObject({ kind: 'invalid' });
      expect(played.asked).toEqual([]);
    },
  );
});

describe('through the host', () => {
  let setting: Setting;
  beforeAll(async () => {
    setting = await createSetting([connector]);
    setting.apps.set('store_rank_vendor@', platformApp(JSON.stringify(app)));
  });
  afterAll(() => setting.database.drop());
  const ask = (method: string, args: unknown) =>
    setting.drive(
      setting.host.read(codonic.id, {
        provider: 'store_rank_vendor',
        connection_id: null,
        method,
        args,
        onRaw: () => {},
      }),
    );

  test('nothing of what others ordered is kept in the files of the one who asks', async () => {
    setting.provider(({ url }) =>
      url.endsWith('/id_list')
        ? answered([set('another', 'somebody-else'), set(task_id, reference, '40602')])
        : inQueue,
    );
    const { answer, raw } = await ask('find_reading', { reference, since });
    expect(answer).toMatchObject({ state: 'found', task_id });
    const kept = await readRaw(setting.files, raw?.key ?? '');
    expect(kept?.map(({ request }) => request.url)).toEqual([`${api}/${ourTask}`]);
    // The list was asked for with the account all the same.
    const basic = `Basic ${Buffer.from(`${app.login}:${app.password}`).toString('base64')}`;
    expect(setting.asked.map(({ token }) => token)).toEqual([basic, basic]);
  });

  test('nor when ours is not among them', async () => {
    setting.provider(() => answered([set('another', 'somebody-else')]));
    expect(await ask('find_reading', { reference, since })).toMatchObject({
      answer: { state: 'not_ordered' },
      raw: null,
    });
  });

  test('a lost order tells what it may have cost, and is sent once', async () => {
    setting.provider(() => new Response('', { status: 502 }));
    await expect(ask('start_reading', { ...order, depth: 200 })).rejects.toMatchObject({
      happened: 'unknown',
      cost_micros: 2_400,
    });
    expect(setting.asked).toHaveLength(1);
  });

  test('an order tells what it cost', async () => {
    setting.provider(() => created(0.0012));
    expect(await ask('start_reading', order)).toMatchObject({ answer: { task_id }, cost_micros: 1_200 });
  });
});

describe('the account of the platform', () => {
  const refusal = recording('no access', ['appendix/user_data', notAuthorized, { status: 401 }]);

  test('refused, it is ours to mend and no customer’s', async () => {
    const { context, run } = on(refusal);
    await expect(run(connector.check(context))).rejects.toMatchObject({ kind: 'app_refused', code: '40100' });
  });

  test('refused while somebody enters it, it is the wrong password', async () => {
    const { context, run } = on(refusal, null);
    await expect(
      run(connector.connect.accept(context, { values: app, can_write: false })),
    ).rejects.toMatchObject({ kind: 'credential_refused' });
  });

  test('may be held as one line, and is sent the same', async () => {
    const asked = recording('languages', ['app_data/apple/languages', answered([])]);
    const sent = async (held: Record<string, string>) => {
      const { context, run, played } = on(asked, held);
      await run(languages.run(context, {}));
      return played.asked[0]?.headers.get('authorization');
    };
    const basic = `Basic ${Buffer.from(`${app.login}:${app.password}`).toString('base64')}`;
    expect(await sent(app)).toBe(basic);
    expect(await sent({ secret: `${app.login}:${app.password}` })).toBe(basic);
  });

  test.each([[null], [{ secret: 'no-colon' }], [{ login: 'only' }]])(
    'that was not set is told: %j',
    async (held) => {
      const { context, run } = on(recording('nothing'), held as Record<string, string> | null);
      await expect(run(languages.run(context, {}))).rejects.toMatchObject({ kind: 'not_connected' });
    },
  );

  test('with no money is told by the check, and by an answer of 402', async () => {
    const { context, run } = on(recording('no money', ['appendix/user_data', user(0.001)]));
    expect((await run(connector.check(context))).capabilities['rankings.read']).toMatchObject({
      state: 'refused',
    });
    const { answer } = orderOn({}, 402);
    await expect(answer).rejects.toMatchObject({ kind: 'app_refused' });
  });
});
