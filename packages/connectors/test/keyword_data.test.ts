import { createTestClock, createTestIds } from '@superseo/testing';
import { codonic, people } from '@superseo/testing/world';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createContext, createMintCache } from '../src/core/context.ts';
import type { Exchange } from '../src/core/exchange.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/keyword_data/index.ts';
import { createSetting, type Setting } from './setting.ts';

const credential = { login: 'keywords-account', password: 'made-up-password-51c7' };
const api = 'https://api.dataforseo.com/v3';
const ads = 'keywords_data/google_ads';
const task_id = '01121100-1535-0110-0000-0dd4cc9dba55';

type Asked = [path: string, json: unknown, request?: { body?: unknown; status?: number }];

const recording = (name: string, ...asked: Asked[]): Recording => ({
  provider: 'keyword_data',
  name,
  origin: 'written',
  recorded_at: null,
  source: 'https://docs.dataforseo.com/v3/keywords_data/google_ads/overview/ and the pages under it',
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
/** The envelope that stands around every answer. */
const answered = (
  result: unknown,
  {
    task = ok,
    whole = ok,
    cost = 0,
  }: { task?: readonly [number, string]; whole?: readonly [number, string]; cost?: number } = {},
) => ({
  version: '0.1.20250526',
  status_code: whole[0],
  status_message: whole[1],
  time: '0.0890 sec.',
  cost,
  tasks_count: 1,
  tasks_error: task[0] >= 40000 ? 1 : 0,
  tasks: [
    {
      id: task_id,
      status_code: task[0],
      status_message: task[1],
      time: '0.0028 sec.',
      cost,
      result_count: Array.isArray(result) ? result.length : 0,
      path: ['v3', 'keywords_data', 'google_ads'],
      data: { api: 'keywords_data', se: 'google_ads' },
      result,
    },
  ],
});
const created = answered(null, { task: [20100, 'Task Created.'], cost: 0.06 });
const user = (balance: number) =>
  answered([{ login: 'Keywords-Account', timezone: 'Europe/London', money: { total: 50, balance } }]);

const volumeRow = (keyword: string, more: Record<string, unknown> = {}) => ({
  keyword,
  spell: null,
  location_code: 2840,
  language_code: 'en',
  search_partners: false,
  competition: 'LOW',
  competition_index: 7,
  search_volume: 260,
  low_top_of_page_bid: 4.89,
  high_top_of_page_bid: 23.04,
  cpc: null,
  monthly_searches: [
    { year: 2026, month: 12, search_volume: 210 },
    { year: 2026, month: 11, search_volume: 320 },
  ],
  ...more,
});
const start = { location_code: 2840, language_code: 'en', reference: 'run-1' };
const posted = { location_code: 2840, language_code: 'en', tag: 'run-1' };
const months = [
  { month: '2026-11', volume: 320 },
  { month: '2026-12', volume: 210 },
];
const place = (location_code: number, location_name: string, location_type: string) => ({
  location_code,
  location_name,
  location_code_parent: location_type === 'Country' ? null : 2840,
  country_iso_code: 'US',
  location_type,
});

/** A task as the list of all of them has it. */
const listed = (id: string, metadata: Record<string, unknown>, status = '20000') => ({
  id,
  url: `v3/${ads}/${String(metadata.function)}/task_post`,
  datetime_posted: '2027-01-12 08:00:04 +00:00',
  datetime_done: null,
  status,
  cost: 0.06,
  metadata: { api: 'keywords_data', se: 'google_ads', keywords: ['crop image'], ...metadata },
});

describeConnector(connector, {
  credential,
  check: {
    recording: recording('the account', ['appendix/user_data', user(12.5)]),
    works: ['keywords.read'],
  },
  connect: {
    given: credential,
    recording: recording('the account', ['appendix/user_data', user(12.5)]),
    grant: {
      credential,
      expires_at: null,
      ends_at: null,
      external_id: 'keywords-account',
      external_name: 'Keywords-Account',
      scopes: [],
      can_write: false,
      resources: [],
    },
  },
  reads: {
    locations: {
      args: { country: 'US' },
      recording: recording('a country and a state', [
        `${ads}/locations/us`,
        answered([place(2840, 'United States', 'Country'), place(21132, 'Alaska,United States', 'State')]),
      ]),
      answer: [{ location_code: 2840, name: 'United States', country: 'us' }],
      needs: [
        'tasks',
        'tasks.0.status_code',
        'tasks.0.result.0.location_code',
        'tasks.0.result.0.location_code_parent',
      ],
    },
    start_volumes: {
      args: { keywords: ['crop image', ' png tools '], ...start },
      recording: recording('a task that was created', [
        `${ads}/search_volume/task_post`,
        created,
        { body: [{ keywords: ['crop image', 'png tools'], ...posted }] },
      ]),
      answer: { task_id, cost_micros: 60_000 },
      needs: ['status_code', 'tasks', 'tasks.0.id', 'tasks.0.cost'],
    },
    start_related: {
      args: { keywords: ['crop image'], reference: 'run-1' },
      recording: recording('a task for the whole world', [
        `${ads}/keywords_for_keywords/task_post`,
        created,
        { body: [{ keywords: ['crop image'], tag: 'run-1' }] },
      ]),
      answer: { task_id, cost_micros: 60_000 },
      needs: ['tasks.0.id', 'tasks.0.cost'],
    },
    find_task: {
      args: { reference: 'run-1', since: '2027-01-12T07:30:00.500Z' },
      recording: recording('ours in the queue, among others', [
        'keywords_data/id_list',
        answered([
          listed('live', { function: 'search_volume', se: 'bing' }, '20000'),
          listed(task_id, { function: 'search_volume', ...posted }, '40602'),
          listed('another', { function: 'keywords_for_keywords', tag: 'run-2' }, '20000'),
        ]),
        {
          body: [
            {
              datetime_from: '2027-01-12 07:30:00 +00:00',
              datetime_to: '2027-01-12 09:00:00 +00:00',
              limit: 1000,
              offset: 0,
              sort: 'asc',
              include_metadata: true,
            },
          ],
        },
      ]),
      answer: [{ task_id, kind: 'volumes', cost_micros: 60_000 }],
      needs: ['tasks.0.result.0.id', 'tasks.0.result.0.metadata'],
    },
    ready_tasks: {
      args: { kind: 'volumes' },
      recording: recording('two that are ready', [
        `${ads}/search_volume/tasks_ready`,
        answered([
          {
            id: task_id,
            se: 'google_ads',
            function: 'search_volume',
            date_posted: '2027-01-12 08:00:04 +00:00',
            tag: 'run-1',
            endpoint: `/v3/${ads}/search_volume/task_get/${task_id}`,
          },
          { id: 'another', se: 'google_ads', function: 'search_volume', tag: null },
        ]),
      ]),
      answer: [
        { task_id, reference: 'run-1' },
        { task_id: 'another', reference: null },
      ],
      needs: ['tasks.0.result.0.id'],
    },
    result: {
      args: { kind: 'volumes', task_id },
      recording: recording('a keyword, one that was misspelled and one with no numbers', [
        `${ads}/search_volume/task_get/${task_id}`,
        answered([
          volumeRow('crop image'),
          volumeRow('crpo image', { spell: 'crop image' }),
          volumeRow('rare term', {
            competition: null,
            competition_index: null,
            search_volume: null,
            monthly_searches: null,
          }),
        ]),
      ]),
      answer: {
        state: 'ready',
        keywords: [
          { keyword: 'crop image', read_as: null, volume: 260, competition_index: 7, months },
          { keyword: 'crpo image', read_as: 'crop image', volume: 260, competition_index: 7, months },
          { keyword: 'rare term', read_as: null, volume: null, competition_index: null, months: [] },
        ],
      },
      needs: [
        'tasks.0.result.0.keyword',
        'tasks.0.result.0.search_volume',
        'tasks.0.result.0.monthly_searches',
      ],
    },
    serp: {
      args: { query: 'crop image' },
      recording: recording('a live organic search', [
        'serp/google/organic/live/regular',
        answered(
          [
            {
              items: [
                {
                  type: 'organic',
                  url: 'https://codonic.dev/apps/sauber',
                  title: 'Sauber',
                  description: 'Clean Mac disk space.',
                },
              ],
            },
          ],
          { cost: 0.002 },
        ),
        { body: [{ keyword: 'crop image', language_code: 'en', location_code: 2840, depth: 10 }] },
      ]),
      answer: {
        results: [
          {
            url: 'https://codonic.dev/apps/sauber',
            title: 'Sauber',
            extract: 'Clean Mac disk space.',
          },
        ],
        next_cursor: null,
        language: 'en',
        language_known: true,
        country: null,
        unanswered: [],
      },
      needs: ['status_code', 'tasks'],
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
const { result, start_volumes } = connector.reads;
const task = { keywords: ['crop image'], reference: 'run-1' };
const startOn = (json: unknown, status?: number) => {
  const set = on(
    recording('a start', [
      `${ads}/search_volume/task_post`,
      json,
      { body: [{ keywords: ['crop image'], tag: 'run-1' }], ...(status === undefined ? {} : { status }) },
    ]),
  );
  return { ...set, answer: set.run(start_volumes.run(set.context, task)) };
};

describe('what stands in an answer of 200', () => {
  test.each([
    [40100, 'credential_refused'],
    [40104, 'forbidden'],
    [40202, 'rate_limited'],
    [40203, 'quota_spent'],
    [40206, 'quota_spent'],
    [40207, 'forbidden'],
    [40210, 'forbidden'],
    [40501, 'invalid'],
    [50301, 'unavailable'],
  ])('the code %i is %s, and costs nothing', async (code, kind) => {
    for (const json of [answered(null, { task: [code, 'No.'] }), answered(null, { whole: [code, 'No.'] })]) {
      const { answer, cost } = startOn(json);
      await expect(answer).rejects.toMatchObject({ kind, code: String(code), happened: 'no' });
      expect(cost()).toBe(0);
    }
  });

  test('a limit is waited for', async () => {
    const { answer } = startOn(answered(null, { task: [40202, 'Too many.'] }));
    await expect(answer).rejects.toMatchObject({
      status: 200,
      retry_at: new Date('2027-01-12T09:01:00Z'),
    });
  });

  test('no task at all is not an answer', async () => {
    const { answer } = startOn({ ...answered(null), tasks: null });
    await expect(answer).rejects.toMatchObject({ kind: 'unexpected_answer' });
  });
});

describe('what a start costs', () => {
  test('is what the source says', async () => {
    const { answer, cost } = startOn(created);
    await answer;
    expect(cost()).toBe(60_000);
    expect(start_volumes.cost_micros?.(task)).toBe(60_000);
  });

  test('stays counted when nobody knows whether the task was set, which is not sent again', async () => {
    const { answer, cost, played } = startOn({}, 500);
    await expect(answer).rejects.toMatchObject({ kind: 'unavailable', happened: 'unknown' });
    expect(cost()).toBeNull();
    expect(played.asked).toHaveLength(1);
  });

  test('nothing is spent before a person set a budget', () => {
    expect(connector.month_budget_micros).toBe(0);
  });
});

test('a wrong password, in the words of the service', async () => {
  const { context, run } = on(
    recording('no access', [
      'appendix/user_data',
      {
        status_code: 40100,
        status_message:
          'You are not Authorized to Access this Resource. Your Login Information Here: https://app.dataforseo.com/login .',
        time: '0 sec.',
        cost: 0,
        tasks_count: 0,
        tasks_error: 0,
        tasks: [],
      },
      { status: 401 },
    ]),
  );
  await expect(
    run(connector.connect.accept(context, { values: credential, can_write: false })),
  ).rejects.toMatchObject({ kind: 'credential_refused', code: '40100' });
});

test('an account with no money is told by the check, and by an answer of 402', async () => {
  const { context, run } = on(recording('no money', ['appendix/user_data', user(0.01)]));
  expect((await run(connector.check(context))).capabilities['keywords.read']).toMatchObject({
    state: 'refused',
  });
  const { answer, cost } = startOn({}, 402);
  await expect(answer).rejects.toMatchObject({ kind: 'forbidden' });
  expect(cost()).toBe(0);
});

test.each([
  ['in the queue', [40602, 'Task In Queue.'], { state: 'waiting' }],
  ['handed over', [40601, 'Task Handed.'], { state: 'waiting' }],
  ['created', [20100, 'Task Created.'], { state: 'waiting' }],
  ['without results', [40102, 'No Search Results.'], { state: 'ready', keywords: [] }],
  ['failed', [40103, 'Task execution failed.'], { state: 'failed', reason: 'Task execution failed.' }],
] as const)('a task that is %s', async (_, code, expected) => {
  const { context, run } = on(
    recording('a task', [`${ads}/keywords_for_keywords/task_get/${task_id}`, answered(null, { task: code })]),
  );
  expect(await run(result.run(context, { kind: 'related', task_id }))).toEqual(expected);
});

test('results that are over a month old are not there', async () => {
  const { context, run } = on(
    recording('an old task', [
      `${ads}/search_volume/task_get/${task_id}`,
      answered(null, { task: [40403, 'Results Expired.'] }),
    ]),
  );
  await expect(run(result.run(context, { kind: 'volumes', task_id }))).rejects.toMatchObject({
    kind: 'not_found',
  });
});

test.each([
  ['11 words', { keywords: ['a b c d e f g h i j k'] }],
  ['81 letters', { keywords: ['a'.repeat(81)] }],
  ['1,001 keywords', { keywords: Array.from({ length: 1_001 }, (_, at) => `word ${at}`) }],
])('refuses %s before anything is paid', (_, wrong) => {
  expect(start_volumes.args.safeParse({ ...task, ...wrong }).success).toBe(false);
});

test('a place that is a region and no country is found by its code', async () => {
  const region = (location_code: number, location_name: string, location_code_parent: number | null) => ({
    location_code,
    location_name,
    location_code_parent,
    country_iso_code: 'HK',
    location_type: 'Region',
  });
  const { context, run } = on(
    recording('Hong Kong', [
      `${ads}/locations/hk`,
      answered([
        region(2344, 'Hong Kong', null),
        region(9069535, 'New Territories,Hong Kong', 2344),
        region(9069536, 'Kowloon,Hong Kong', 2344),
      ]),
    ]),
  );
  expect(await run(connector.reads.locations.run(context, { country: 'hk' }))).toEqual([
    { location_code: 2344, name: 'Hong Kong', country: 'hk' },
  ]);
});

describe('a task whose answer was lost', () => {
  const { find_task } = connector.reads;
  const page = (offset: number, rows: unknown[] | null): Asked => [
    'keywords_data/id_list',
    answered(rows),
    {
      body: [
        {
          datetime_from: '2027-01-12 08:00:00 +00:00',
          datetime_to: '2027-01-12 09:00:00 +00:00',
          limit: 1000,
          offset,
          sort: 'asc',
          include_metadata: true,
        },
      ],
    },
  ];
  const since = '2027-01-12T08:00:00Z';
  const others = Array.from({ length: 1000 }, (_, at) =>
    listed(`other-${at}`, { function: 'search_volume' }),
  );

  test('is looked for on the next page, and no further than it is', async () => {
    const ours = [listed(task_id, { function: 'keywords_for_keywords', tag: 'run-1' }), ...others.slice(1)];
    const { context, run, played } = on(recording('two pages', page(0, others), page(1000, ours)));
    expect(await run(find_task.run(context, { reference: 'run-1', since }))).toEqual([
      { task_id, kind: 'related', cost_micros: 60_000 },
    ]);
    expect(played.asked).toHaveLength(2);
  });

  test('was never set when nothing has its reference', async () => {
    const { context, run } = on(recording('nothing', page(0, null)));
    expect(await run(find_task.run(context, { reference: 'run-1', since }))).toEqual([]);
  });

  test('is not called unset when the list was too long to read', async () => {
    const pages = Array.from({ length: 10 }, (_, at) => page(at * 1000, others));
    const { context, run } = on(recording('ten pages', ...pages));
    await expect(run(find_task.run(context, { reference: 'run-1', since }))).rejects.toMatchObject({
      kind: 'invalid',
    });
  });

  test.each(['2026-12-01T00:00:00Z', '2027-01-12T09:00:00Z'])('is not looked for since %s', async (wrong) => {
    const { context, run, played } = on(recording('nothing'));
    await expect(run(find_task.run(context, { reference: 'run-1', since: wrong }))).rejects.toMatchObject({
      kind: 'invalid',
    });
    expect(played.asked).toHaveLength(0);
  });
});

describe('through the host, on a connection with a budget', () => {
  let setting: Setting;
  let connection_id: string;
  beforeAll(async () => {
    setting = await createSetting([connector]);
    connection_id = setting.ids.next();
    await setting.inOrg(async (call) => {
      const by = people.omar.membershipId;
      const org_id = codonic.id;
      const now = setting.clock.now();
      await call.trx
        .insertInto('connections')
        .values({
          id: connection_id,
          org_id,
          provider: 'keyword_data',
          kind: 'numbers',
          owner_id: by,
          credential_kind: 'api_key',
          external_id: credential.login,
          state: 'healthy',
          connected_at: now,
          connected_by: by,
        })
        .execute();
      await setting.host.putCredential(
        call,
        { connection_id, slot: 'read' },
        { credential, expires_at: null, ends_at: null },
      );
      await call.trx
        .insertInto('budgets')
        .values({
          org_id,
          subject: 'connection',
          connection_id,
          period: 'month',
          amount_micros: 100_000,
          set_by: by,
        })
        .execute();
    });
  });
  afterAll(() => setting.database.drop());

  const read = (method: string, args: object) =>
    setting.drive(
      setting.host.read(codonic.id, {
        provider: 'keyword_data',
        connection_id,
        method,
        args,
        keep_raw: false,
      }),
    );

  test('a start is paid from the budget, and one too many is not sent', async () => {
    setting.provider(() => created);
    expect(await read('start_volumes', task)).toMatchObject({
      answer: { task_id, cost_micros: 60_000 },
      cost_micros: 60_000,
    });
    await expect(read('start_volumes', task)).rejects.toMatchObject({ kind: 'budget_spent' });
    expect(setting.asked).toHaveLength(1);
  });

  test.each([40202, 40209])('the limit %i is remembered, and the next read waits for it', async (code) => {
    setting.provider(() => answered(null, { task: [code, 'Too many.'] }));
    const wait = () => read('result', { kind: 'volumes', task_id });
    const until = new Date(setting.clock.now().getTime() + 60_000);
    await expect(wait()).rejects.toMatchObject({ kind: 'rate_limited', retry_at: until });
    expect(await setting.row(connection_id)).toMatchObject({ slowed_until: until });
    await expect(wait()).rejects.toMatchObject({ kind: 'rate_limited' });
    expect(setting.asked).toHaveLength(1);

    setting.provider(({ url }) =>
      url.endsWith('user_data') ? user(12.5) : answered(null, { task: [40602, 'Task In Queue.'] }),
    );
    await setting.clock.advance(60_000);
    expect(await wait()).toMatchObject({ answer: { state: 'waiting' } });
  });
});
