/** `collect.console_screen`: the numbers that only a console's screen shows. Chapters 04, 09, 10, 11 and 15. */
import { createTestApp, type TestApp } from '@superseo/api/testing';
import { buildAgent } from '@superseo/testing/builders/knowledge_agents';
import { buildEvent } from '@superseo/testing/builders/mcp_events_platform';
import { buildTask } from '@superseo/testing/builders/plans';
import { buildStoreExperiment } from '@superseo/testing/builders/stores_oss';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import type { ScreenKey } from '../src/agent_reading_jobs/screens.ts';
import { pointsOf, understand } from '../src/agent_reading_jobs/screens.ts';
import { createTestWorker, type TestWorker } from '../src/testing.ts';
import {
  browserOf,
  day,
  emptyQueue,
  hour,
  letCloudSignIn,
  org_id,
  product,
  query,
  type Row,
  runsOf,
  signedIn,
  source,
  tasksOf,
  workThrough,
} from './agent_reading/world.ts';

const kind = 'collect.console_screen';
let app: TestApp;
let worker: TestWorker;
beforeAll(async () => {
  app = await createTestApp();
  worker = await createTestWorker(app);
});
afterAll(async () => {
  await worker?.close();
  await app?.close();
});
beforeEach(() => emptyQueue(worker));

/** A walk through the screens of a console is a hundred jobs, and the machine may be busy. */
vi.setConfig({ testTimeout: 60_000 });

/** What tells the goal of one screen from that of another. */
const saidOf: Record<ScreenKey, string> = {
  ai_groups: 'AI features of Google Search',
  manual_actions: 'Open Manual actions',
  links: 'Open the Links report',
  ai_citations: 'Open AI Performance',
  play_listing: 'Open the performance of the store listing',
  experiment: 'Open the experiment',
};
const dayOf = (offset: number) =>
  new Date(app.clock.now().getTime() + offset * day).toISOString().slice(0, 10);
type Said = Partial<Record<ScreenKey, unknown>>;

const addressOf: Record<ScreenKey, string> = {
  ai_groups: 'https://search.google.com/search-console/ai',
  manual_actions: 'https://search.google.com/search-console/manual-actions',
  links: 'https://search.google.com/search-console/links',
  ai_citations: 'https://www.bing.com/webmasters/ai',
  play_listing: 'https://play.google.com/console/listing',
  experiment: 'https://appstoreconnect.apple.com/apps/9/ppo',
};
/** What the Operator finds on each screen. A screen that is not given is not reached. */
function find(screens: Said, other: Row = {}) {
  for (const provider of [app.fakes.providers.anthropic, app.fakes.providers.gemini]) {
    provider.script('operator.act', (request) => {
      const asked = JSON.stringify([request.system, request.messages]);
      const key = (Object.keys(saidOf) as ScreenKey[]).find((one) => asked.includes(saidOf[one]));
      const value = key === undefined ? undefined : screens[key];
      return {
        output: {
          outcome: value === undefined ? 'goal_not_met' : 'goal_met',
          value: value === undefined ? null : typeof value === 'string' ? value : JSON.stringify(value),
          url: key === undefined || value === undefined ? null : addressOf[key],
          evidence: { passage: null, screenshot_file_id: null },
          why: value === undefined ? 'The page shows no such report' : 'It stands there',
          handoff_reason: null,
          ...other,
        },
      };
    });
  }
}
const noAction = () => ({ day: dayOf(0), manual_actions: [], security_issues: [] });
const search = (): Said => ({
  ai_groups: {
    day: dayOf(-2),
    groups: [
      { group: 'terminal', impressions: 340, share_percent: { from: 20, to: 40 } },
      { group: 'rare', impressions: 100, share_percent: { from: 0, to: 20 } },
    ],
  },
  manual_actions: noAction(),
  links: {
    day: dayOf(-2),
    links: [
      { from_url: 'https://blog.example/a', to_url: 'https://swap.example/' },
      { from_url: 'https://www.swap.example/b', to_url: 'https://swap.example/' },
    ],
  },
});

async function world(hosts: string[], sources: Row[]) {
  const { id } = await product(app);
  for (const one of sources) await source(app, id, one);
  return { product_id: id, ...(await signedIn(app, id, hosts)) };
}
const site = { kind: 'site', url: 'https://swap.example/' };
const play = { kind: 'store_listing', store: 'google_play', store_item_id: 'com.swap' };
const google = () => world(['search.google.com'], [site]);

async function collect(of: { metric_source_id: string; account_id: string }, mostMs?: number) {
  const browser = browserOf(app, () => ({ tree: 'a report' }));
  await worker.add(
    kind,
    { org_id, metric_source_id: of.metric_source_id, account_id: of.account_id },
    { key: `${kind}:${of.metric_source_id}`, queue: `account:${of.account_id}` },
  );
  const ends = (await workThrough(app, worker, browser, mostMs)).filter((end) => end.kind === kind);
  return { browser, last: ends.at(-1), ends };
}
const values = (product_id: string) =>
  query(
    app,
    sql<Row>`select metric_key as metric, day::text, value::float, text_value as value_text, dimensions from metric_snapshots
      where product_id = ${product_id} order by metric_key, day, dimensions::text`,
  );
const sourceOf = async (id: string) =>
  (await query(app, sql<Row>`select * from metric_sources where id = ${id}`))[0];
const runOf = async (id: string) =>
  (
    await query(
      app,
      sql<Row>`select * from collector_runs where metric_source_id = ${id} order by created_at desc, id desc limit 1`,
    )
  )[0];

describe('what a screen says', () => {
  const today = '2027-01-12';
  test('is taken only in its form, and never of a day to come', () => {
    expect(understand('links', 'no JSON', today)).toMatchObject({ wrong: expect.any(String) });
    expect(understand('links', null, today)).toMatchObject({ wrong: expect.any(String) });
    expect(understand('ai_citations', '{"day":"2027-01-10","citations":"many"}', today)).toMatchObject({
      wrong: expect.stringContaining('citations'),
    });
    const later = JSON.stringify({ day: '2027-01-13', manual_actions: [], security_issues: [] });
    expect(understand('manual_actions', later, today)).toMatchObject({
      wrong: expect.stringContaining('2027-01-13'),
    });
    const fenced = `\`\`\`json\n${JSON.stringify({ day: today, links: [] })}\n\`\`\``;
    expect(understand('links', fenced, today)).toEqual({ value: { day: today, links: [] } });
  });
  test('a share that is no band of 20 points is not taken', () => {
    const groups = [{ group: 'a', impressions: 500, share_percent: { from: 20, to: 60 } }];
    expect(understand('ai_groups', JSON.stringify({ day: today, groups }), today)).toMatchObject({
      wrong: expect.any(String),
    });
  });
  test('a row that is read twice is one number', () => {
    const page = 'https://swap.example/';
    const twice = { page, citations: 4 };
    expect(
      pointsOf('ai_citations', {
        day: today,
        citations: 9,
        pages: [twice, twice],
        grounding_queries: [],
        intents: [],
        topics: [],
      }),
    ).toHaveLength(2);
  });
});

describe('Search Console', () => {
  test('keeps the bands, the links and the pictures, each with the day of the screen', async () => {
    const of = await google();
    find(search());
    const { last } = await collect(of);
    expect(last).toMatchObject({ outcome: 'done' });
    expect(await values(of.product_id)).toEqual([
      {
        metric: 'search.ai_groups',
        day: dayOf(-2),
        value: null,
        value_text: '20-40%',
        dimensions: { query_group: 'terminal' },
      },
    ]);
    expect(
      await query(
        app,
        sql`select from_url, linked, found_by from earned_links where product_id = ${of.product_id}`,
      ),
    ).toEqual([{ from_url: 'https://blog.example/a', linked: true, found_by: 'search_console' }]);
    expect(await sourceOf(of.metric_source_id)).toMatchObject({
      state: 'ok',
      settings: { account_id: of.account_id, manual_actions: { manual_actions: [], security_issues: [] } },
    });
    const files = await query(
      app,
      sql<Row>`select state, name, r2_key, content_type, size_bytes::int, run_id from files
        where product_id = ${of.product_id} and kind = 'capture'`,
    );
    expect(files).toHaveLength(3);
    const operators = (await runsOf(app, of.product_id, 'operator')).map(({ id }) => id);
    for (const file of files) {
      expect(file).toMatchObject({ state: 'ready', content_type: 'image/jpeg', size_bytes: 6 });
      expect(file.name).toMatch(/\.jpg$/);
      const stored = await app.main.api.ports.files.get(file.r2_key as string);
      expect(stored?.content_type).toBe(file.content_type);
      expect(operators).toContain(file.run_id);
    }
    expect(await runOf(of.metric_source_id)).toMatchObject({ state: 'ok', error: null });
    expect(await tasksOf(app, of.product_id)).toEqual([]);
  });

  test('a second read adds nothing that is known', async () => {
    const of = await google();
    find(search());
    await collect(of);
    const before = await values(of.product_id);
    app.clock.advance(hour);
    await emptyQueue(worker);
    await collect(of);
    expect(await values(of.product_id)).toEqual(before);
    expect(
      await query(app, sql`select id from earned_links where product_id = ${of.product_id}`),
    ).toHaveLength(1);
  });

  test('a screen that is not reached holds up no other, and a person is asked once', async () => {
    const of = await google();
    const { links: _, ...some } = search();
    find(some);
    const { last } = await collect(of);
    expect(last).toMatchObject({ outcome: 'done' });
    expect(await values(of.product_id)).toHaveLength(1);
    const asked = await tasksOf(app, of.product_id);
    expect(asked).toMatchObject([
      {
        kind: 'measure.repair',
        state: 'needs_person',
        record_id: of.metric_source_id,
        reason: expect.stringContaining('The page shows no such report'),
      },
    ]);
    await emptyQueue(worker);
    await collect(of);
    expect(await tasksOf(app, of.product_id)).toHaveLength(1);
    // When all of it is read again, the task is over.
    await emptyQueue(worker);
    find(search());
    await collect(of);
    expect(await tasksOf(app, of.product_id)).toMatchObject([{ state: 'done' }]);
  });

  test('nonsense is kept with its picture, and is no number', async () => {
    const of = await google();
    find({ ai_groups: 'I think it is high', manual_actions: '{}', links: '[]' });
    const { last } = await collect(of);
    expect(last?.outcome).not.toBe('done');
    expect(await values(of.product_id)).toEqual([]);
    const run = await runOf(of.metric_source_id);
    expect(run?.error).toContain('What was read');
    expect(run?.raw_file_key).toEqual(expect.any(String));
  });

  test('a manual action holds the tasks of search until it is gone, and somebody is told', async () => {
    const of = await google();
    await buildAgent(app.build, { org_id, product_id: of.product_id, kind: 'supervisor' });
    const task = async (engine: string, kind: string) =>
      (
        await buildTask(app.build, {
          org_id,
          product_id: of.product_id,
          engine,
          kind,
          state: 'scheduled',
        } as never)
      ).id;
    const held = await task('search', 'search.page_new');
    const begun = await task('search', 'search.guide_new');
    await query(app, sql`update tasks set state = 'preparing' where id = ${begun}`);
    const other = await task('communities', 'communities.community_post');
    find({
      ...search(),
      manual_actions: { ...noAction(), manual_actions: ['Unnatural links to your site'] },
    });
    await collect(of);
    expect(await app.find('tasks', held)).toMatchObject({
      state: 'held',
      held_reason: expect.stringContaining('manual action'),
    });
    expect(await app.find('tasks', begun)).toMatchObject({ state: 'held' });
    expect(await app.find('tasks', other)).toMatchObject({ state: 'scheduled' });
    const told = async () =>
      (await app.events()).filter(
        ({ name, product_id }) => name === 'search.manual_action' && product_id === of.product_id,
      );
    expect(await told()).toHaveLength(1);
    // A task that comes up while the action stands, and one that the end of another hold lets go.
    const heldNow = async (id: string, name: string) => {
      await buildEvent(app.build, { org_id, product_id: of.product_id, name, record_id: id } as never);
      await emptyQueue(worker);
      await worker.add('event.dispatch');
      await worker.work();
      return app.find('tasks', id);
    };
    const late = await task('search', 'search.page_refresh');
    expect(await heldNow(late, 'task.created')).toMatchObject({ state: 'held' });
    await query(app, sql`update tasks set state = 'scheduled', held_reason = null where id = ${late}`);
    expect(await heldNow(late, 'task.released')).toMatchObject({ state: 'held' });
    expect(await heldNow(other, 'task.created')).toMatchObject({ state: 'scheduled' });
    const threads = () =>
      query(app, sql<Row>`select id from chat_threads where product_id = ${of.product_id}`);
    expect(await threads()).toHaveLength(1);
    await emptyQueue(worker);
    app.clock.advance(day);
    await collect(of);
    expect(await threads()).toHaveLength(1);
    expect(await told(), 'an action that is known is not told again').toHaveLength(1);
    await emptyQueue(worker);
    find(search());
    await collect(of);
    expect(await app.find('tasks', held)).toMatchObject({ state: 'scheduled', held_reason: null });
    const after = await task('search', 'search.page_merge');
    expect(await heldNow(after, 'task.created')).toMatchObject({ state: 'scheduled' });
  });

  test('a manual action that no supervisor can tell of is a task for a person until it is gone', async () => {
    const of = await google();
    find({ ...search(), manual_actions: { ...noAction(), security_issues: ['Hacked content'] } });
    await collect(of);
    expect(await tasksOf(app, of.product_id)).toMatchObject([
      { kind: 'search.site_fix', state: 'needs_person', record_id: of.product_id },
    ]);
    await emptyQueue(worker);
    find(search());
    await collect(of);
    expect(await tasksOf(app, of.product_id)).toMatchObject([{ state: 'done' }]);
  });

  test('of a product with a site and a listing, a failing console is one task of its own kind', async () => {
    const of = await world(['search.google.com'], [site, play]);
    const { links: _, ...some } = search();
    find(some);
    await collect(of);
    await emptyQueue(worker);
    const signOut = (account_id: string) =>
      query(app, sql`update browser_profiles set state = 'needs_sign_in' where account_id = ${account_id}`);
    await signOut(of.account_id);
    expect((await collect(of)).last).toMatchObject({ outcome: 'failed' });
    expect(await tasksOf(app, of.product_id)).toMatchObject([{ kind: 'measure.repair' }]);
    const store = await world(['play.google.com'], [site, play]);
    await signOut(store.account_id);
    await emptyQueue(worker);
    expect((await collect(store)).last).toMatchObject({ outcome: 'failed' });
    expect(await tasksOf(app, store.product_id)).toMatchObject([{ kind: 'stores.console_read' }]);
  });
});

describe('the other consoles', () => {
  test('Bing: the citations as a total, by page and by query', async () => {
    const of = await world(['www.bing.com'], [site]);
    find({
      ai_citations: {
        day: dayOf(-3),
        citations: 120,
        pages: [{ page: 'https://swap.example/', citations: 40 }],
        grounding_queries: [
          {
            query: 'swap tool',
            citations: 12,
            intent: 'Commercial',
            topic: 'Swapping',
            share_percent: 18.5,
          },
          { query: 'swap', citations: 3, intent: null, topic: null, share_percent: null },
        ],
        intents: [{ intent: 'Commercial', citations: 60 }],
        topics: [{ topic: 'Swapping', citations: 25 }],
      },
    });
    expect((await collect(of)).last).toMatchObject({ outcome: 'done' });
    const rows = await values(of.product_id);
    expect(
      rows.map(({ value, value_text, dimensions }) => ({ value: value ?? value_text, dimensions })),
    ).toEqual(
      expect.arrayContaining([
        { value: 120, dimensions: {} },
        { value: 40, dimensions: { page: 'https://swap.example/' } },
        { value: 12, dimensions: { grounding_query: 'swap tool' } },
        { value: 3, dimensions: { grounding_query: 'swap' } },
        { value: 60, dimensions: { intent: 'Commercial' } },
        { value: 25, dimensions: { topic: 'Swapping' } },
        { value: 'Commercial', dimensions: { grounding_query: 'swap tool', says: 'intent' } },
        { value: 'Swapping', dimensions: { grounding_query: 'swap tool', says: 'topic' } },
        { value: '18.5%', dimensions: { grounding_query: 'swap tool', says: 'share' } },
      ]),
    );
    expect(rows).toHaveLength(9);
  });

  test('Google Play: its clicks, the rate as a fraction, the peers as words, and the break of 2026', async () => {
    const of = await world(['play.google.com'], [play]);
    find({
      play_listing: {
        days: [
          { day: dayOf(-3), install_clicks: 31 },
          { day: dayOf(-4), install_clicks: 0 },
        ],
        listing_click_rate: { day: dayOf(-3), percent: 27.4 },
        peer_benchmarks: [{ day: dayOf(-3), measure: 'Conversion', band: '20 to 30 percent' }],
      },
    });
    expect((await collect(of)).last).toMatchObject({ outcome: 'done' });
    expect(await values(of.product_id)).toMatchObject([
      { metric: 'play.benchmarks', value: null, value_text: '20 to 30 percent' },
      { metric: 'play.install_clicks', day: dayOf(-4), value: 0 },
      { metric: 'play.install_clicks', day: dayOf(-3), value: 31 },
      { metric: 'play.listing_ctr', value: 0.274 },
    ]);
    const notes = await query(
      app,
      sql<Row>`select kind, starts_on::text, ends_on::text from annotations where product_id = ${of.product_id}`,
    );
    expect(notes).toContainEqual({ kind: 'source_break', starts_on: '2026-06-01', ends_on: '2026-07-31' });
  });

  test('App Store Connect without an experiment to read has nothing to open', async () => {
    const of = await world(
      ['appstoreconnect.apple.com'],
      [{ ...play, store: 'app_store', store_item_id: '123' }],
    );
    find({});
    expect((await collect(of)).last).toMatchObject({ outcome: 'done' });
    expect(await runsOf(app, of.product_id, 'operator')).toEqual([]);
  });
});

describe('an experiment', () => {
  const result = (figures_until: string) => ({
    verdict: 'better',
    words: 'Variant A performed better',
    figures_until,
    current: { visitors: 900, installs: 210 },
    variant: { visitors: 880, installs: 260 },
    difference_percent: { low: 2.1, high: 9.3 },
  });
  const begun = async () => {
    const of = await world(
      ['appstoreconnect.apple.com'],
      [{ ...play, store: 'app_store', store_item_id: '9' }],
    );
    const experiment = await buildStoreExperiment(app.build, {
      org_id,
      product_id: of.product_id,
      store: 'app_store',
      state: 'running',
      started_at: new Date(app.clock.now().getTime() - 15 * day),
    } as never);
    return { ...of, experiment };
  };

  test('is recorded in the words of the console, with the picture, once its figures reach the date', async () => {
    const of = await begun();
    find({ experiment: result(dayOf(-1)) });
    expect((await collect(of)).last).toMatchObject({ outcome: 'done' });
    const row = (await app.find('store_experiments', of.experiment.id)) as Row;
    expect(row).toMatchObject({
      state: 'read',
      result: { verdict: 'better', words: 'Variant A performed better' },
      result_file_id: expect.any(String),
      result_recorded_by: null,
      result_recorded_by_run_id: expect.any(String),
    });
    const operators = await runsOf(app, of.product_id, 'operator');
    await emptyQueue(worker);
    await collect(of);
    expect(await runsOf(app, of.product_id, 'operator'), 'what is recorded is not read again').toHaveLength(
      operators.length,
    );
  });

  test('goes on for a week where the console shows no difference yet', async () => {
    const of = await begun();
    find({ experiment: { ...result(dayOf(-1)), verdict: 'none', difference_percent: null } });
    expect((await collect(of)).last).toMatchObject({ outcome: 'done' });
    const [row] = await query(
      app,
      sql<Row>`select state, result, read_after::text from store_experiments where id = ${of.experiment.id}`,
    );
    expect(row).toMatchObject({ state: 'running', result: null, read_after: dayOf(6) });
  });

  test('has no difference shown when its 42 days are over', async () => {
    const of = await begun();
    await query(
      app,
      sql`update store_experiments set started_at = started_at - interval '27 days', read_after = read_after - 27,
        last_day = last_day - 27 where id = ${of.experiment.id}`,
    );
    find({ experiment: { ...result(dayOf(-1)), verdict: 'none', difference_percent: null } });
    expect((await collect(of)).last).toMatchObject({ outcome: 'done' });
    expect(await app.find('store_experiments', of.experiment.id)).toMatchObject({ state: 'read' });
  });

  test('is looked at again tomorrow while its figures are older than its date', async () => {
    const of = await begun();
    find({ experiment: result(dayOf(-5)) });
    await collect(of);
    expect(await app.find('store_experiments', of.experiment.id)).toMatchObject({
      state: 'running',
      result: null,
    });
    const from = await sourceOf(of.metric_source_id);
    expect(Number(from?.next_run_at)).toBeLessThanOrEqual(app.clock.now().getTime() + day);
  });
});

describe('what stops it', () => {
  test('a screen whose picture cannot be taken gives no number, and is opened once', async () => {
    const of = await google();
    find(search());
    const browser = browserOf(app, ({ args }) =>
      JSON.stringify(args).includes('search-console/ai') ? { wall: 'captcha' } : { tree: 'a report' },
    );
    await worker.add(kind, {
      org_id,
      metric_source_id: of.metric_source_id,
      account_id: of.account_id,
    });
    const ends = await workThrough(app, worker, browser);
    expect(ends.filter((end) => end.kind === kind).at(-1)).toMatchObject({ outcome: 'done' });
    expect(await values(of.product_id)).toEqual([]);
    expect(browser.opened.filter((url) => url === addressOf.ai_groups)).toHaveLength(1);
    expect(await tasksOf(app, of.product_id)).toMatchObject([
      { reason: expect.stringContaining('There is no picture of the screen') },
    ]);
  });

  test('nobody takes the hand-off: three tries hours apart, and then it waits for a person', async () => {
    const of = await google();
    find(
      { ai_groups: '', manual_actions: '', links: '' },
      {
        outcome: 'needs_person',
        value: null,
        url: null,
        why: 'It asks for a code',
        handoff_reason: 'sms_code',
      },
    );
    const { last, ends } = await collect(of, 5 * hour);
    expect(last).toMatchObject({ outcome: 'failed' });
    const lapses = ends.filter(({ outcome, next }) => outcome === 'waits' && next !== null);
    expect(lapses.length).toBeGreaterThan(2);
    const runs = await runsOf(app, of.product_id, 'operator');
    expect(runs).toHaveLength(3);
    const [first, second] = runs.map(({ created_at }) => (created_at as Date).getTime());
    expect((second ?? 0) - (first ?? 0)).toBeGreaterThanOrEqual(4 * hour);
    expect((await runOf(of.metric_source_id))?.error).toContain('waits for a person');
    expect(await tasksOf(app, of.product_id)).toMatchObject([
      { kind: 'measure.repair', state: 'needs_person' },
    ]);
    expect(await values(of.product_id)).toEqual([]);
  });

  test('an account that is not signed in opens nothing', async () => {
    const of = await google();
    await query(
      app,
      sql`update browser_profiles set state = 'needs_sign_in' where account_id = ${of.account_id}`,
    );
    find(search());
    expect((await collect(of)).last).toMatchObject({ outcome: 'failed' });
    expect(await runsOf(app, of.product_id, 'operator')).toEqual([]);
    expect(await sourceOf(of.metric_source_id)).not.toMatchObject({ state: 'ok' });
  });

  test('an account that may open no browser waits two days, and then a person is told why', async () => {
    const of = await google();
    await letCloudSignIn(app, false);
    find(search());
    expect((await collect(of, 1)).last).toMatchObject({ outcome: 'waits' });
    app.clock.advance(2 * day);
    expect((await worker.work()).find((end) => end.kind === kind)).toMatchObject({ outcome: 'failed' });
    expect(await tasksOf(app, of.product_id)).toMatchObject([
      { state: 'needs_person', reason: expect.stringContaining('off for this organization') },
    ]);
  });

  test('a source with no account, and an account of no console, are for a person', async () => {
    const of = await google();
    await query(
      app,
      sql`update metric_sources set settings = settings - 'account_id' where id = ${of.metric_source_id}`,
    );
    await worker.add(kind, { org_id, metric_source_id: of.metric_source_id });
    expect(await worker.work()).toContainEqual(expect.objectContaining({ kind, outcome: 'failed' }));
    await emptyQueue(worker);
    const wrong = await world(['forum.example'], [site]);
    expect((await collect(wrong)).last).toMatchObject({ outcome: 'failed' });
    expect((await runOf(wrong.metric_source_id))?.error).toContain('none of the consoles');
  });
});

describe('from the operation', () => {
  test('metric.collect queues it on the account, and it is read', async () => {
    const of = await google();
    find(search());
    const browser = browserOf(app, () => ({ tree: 'a report' }));
    await app.as.member.ok('metric.collect', { metric_source_id: of.metric_source_id });
    // The operations of the app queue with the fake of the app: what it was given is what the worker takes over.
    const asked = app.fakes.jobs.of(kind).at(-1);
    expect(asked).toMatchObject({
      queue: `account:${of.account_id}`,
      payload: { org_id, metric_source_id: of.metric_source_id, account_id: of.account_id },
    });
    await worker.add(kind, asked?.payload);
    await workThrough(app, worker, browser);
    expect(await values(of.product_id)).toHaveLength(1);
  });

  test('the task to read an experiment asks for the screens of the product', async () => {
    const of = await google();
    const task = await buildTask(app.build, {
      org_id,
      product_id: of.product_id,
      engine: 'stores',
      kind: 'stores.experiment_read',
      state: 'scheduled',
    } as never);
    await buildEvent(app.build, {
      org_id,
      product_id: of.product_id,
      name: 'task.created',
      record_id: task.id,
    } as never);
    await worker.add('event.dispatch');
    expect((await worker.work()).filter((end) => end.kind === kind)).toHaveLength(1);
  });
});
