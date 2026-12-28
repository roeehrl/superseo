/** `run.analyst_reading`: a block of 28 days, read seven days after it closed. Chapter 15 sections 5, 12 and 18. */
import { createTestApp, type TestApp } from '@superseo/api/testing';
import { buildBudget } from '@superseo/testing/builders/knowledge_agents';
import { buildMechanismCheck, buildMetricSource, buildReading } from '@superseo/testing/builders/measurement';
import { buildTask } from '@superseo/testing/builders/plans';
import { buildStoreExperiment } from '@superseo/testing/builders/stores_oss';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { createTestWorker, type TestWorker } from '../src/testing.ts';
import {
  briefOf,
  day,
  emptyQueue,
  org_id,
  product,
  query,
  type Row,
  runsOf,
  scriptModels,
  tasksOf,
} from './agent_reading/world.ts';

vi.setConfig({ testTimeout: 60_000 });

const kind = 'run.analyst_reading';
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

const dayOf = (offset: number) =>
  new Date(app.clock.now().getTime() + offset * day).toISOString().slice(0, 10);
const readings = (product_id: string) =>
  query(
    app,
    sql<Row>`select id, block_start::text, block_end::text, due_on::text, state, run_id, read_again_run_id,
      missing_metrics from readings where product_id = ${product_id} order by block_start`,
  );
/** A product whose first block closed eight days ago, so that its reading was due yesterday. */
async function closed(values: Row = {}) {
  const { id } = await product(app, { created_at: new Date(app.clock.now().getTime() - 36 * day) });
  const reading = await buildReading(app.build, {
    org_id,
    product_id: id,
    block_start: dayOf(-36),
    block_end: dayOf(-9),
    due_on: dayOf(-1),
    state: 'due',
    ...values,
  } as never);
  return { product_id: id, reading_id: reading.id };
}
const make = async (payload: { product_id: string; reading_id: string }) => {
  await worker.add(kind, { org_id, ...payload });
  return (await worker.work()).filter((end) => end.kind === kind);
};
/** The dispatcher runs by itself in the worker, and by its job here. */
const handOn = async () => {
  await worker.add('event.dispatch');
  return worker.work();
};
const endRun = (id: unknown, state: string, reason: string | null = null) =>
  query(
    app,
    sql`update runs set state = ${state}, state_reason = ${reason}, started_at = app.now(), finished_at = app.now()
      where id = ${id}`,
  );
const sayNothing = () => {
  scriptModels(app, 'analyst.read', { insights: [] });
  scriptModels(app, 'analyst.revise', { revisions: [], lessons: [] });
};

describe('the rows of the blocks', () => {
  test('a product that is registered has the block of today and the next one at once', async () => {
    const { product_id } = await app.as.member.ok('product.register', {
      name: 'Blocks',
      links: ['https://blocks.example'],
    });
    await handOn();
    const first = [
      { block_start: dayOf(0), block_end: dayOf(27), due_on: dayOf(34), state: 'due' },
      { block_start: dayOf(28), block_end: dayOf(55), due_on: dayOf(62), state: 'due' },
    ];
    expect(await readings(product_id)).toMatchObject(first);
    await query(app, sql`update events set published_at = null where record_id = ${product_id}`);
    await handOn();
    expect(await readings(product_id)).toHaveLength(2);
  });
});

describe('a reading on its day', () => {
  test('starts one run, has the rows of today and of the next block, and is read when the run ends', async () => {
    sayNothing();
    const of = await closed();
    const ends = await make(of);
    expect(ends[0]).toMatchObject({ outcome: 'done' });
    await handOn();
    const [run, ...more] = await runsOf(app, of.product_id, 'analyst');
    expect(more).toEqual([]);
    expect(run).toMatchObject({ state: 'done', trigger: 'schedule' });
    expect(await briefOf(app, run?.id)).toEqual({
      reading_id: of.reading_id,
      window: { from: dayOf(-36), to: dayOf(-9) },
      checks: [],
      tests: [],
    });
    expect(await readings(of.product_id)).toMatchObject([
      { id: of.reading_id, state: 'read', run_id: run?.id, missing_metrics: [] },
      { block_start: dayOf(-8), block_end: dayOf(19), due_on: dayOf(26), state: 'due', run_id: null },
      { block_start: dayOf(20), block_end: dayOf(47), due_on: dayOf(54), state: 'due', run_id: null },
    ]);
    await make(of);
    expect(await runsOf(app, of.product_id, 'analyst')).toHaveLength(1);
    expect(await readings(of.product_id)).toHaveLength(3);
  });

  test('is given the mechanism checks and the listing tests of the block', async () => {
    const of = await closed();
    const { product_id } = of;
    const check = async (due: number, result: string, description = 'The page is indexed') => {
      const task = await buildTask(app.build, { org_id, product_id } as never);
      return buildMechanismCheck(app.build, {
        org_id,
        product_id,
        task_id: task.id,
        check_key: 'search.indexed',
        description,
        due_by: dayOf(due),
        result,
        checked_at: result === 'unknown' ? null : app.clock.now(),
      } as never);
    };
    const fired = await check(-20, 'fired');
    const not = await check(-30, 'did_not_fire', '');
    await check(-20, 'unknown');
    await check(-8, 'fired');
    const tested = await buildStoreExperiment(app.build, {
      org_id,
      product_id,
      store: 'google_play',
      locale: 'en-US',
      element: 'icon',
      state: 'read',
      started_at: new Date(app.clock.now().getTime() - 30 * day),
      read_after: dayOf(-16),
      last_day: dayOf(-16),
      result: JSON.stringify({
        verdict: 'better',
        words: 'Text of the console',
        difference_percent: { low: 2.1, high: 9.3 },
      }),
      result_recorded_at: new Date(app.clock.now().getTime() - 15 * day),
    } as never);
    await make(of);
    const [run] = await runsOf(app, product_id, 'analyst');
    expect(await briefOf(app, run?.id)).toMatchObject({
      checks: [
        { id: not.id, what: 'search.indexed', result: 'It did not fire', on: dayOf(0) },
        { id: fired.id, what: 'search.indexed: The page is indexed', result: 'It fired', on: dayOf(0) },
      ],
      tests: [
        {
          id: tested.id,
          what: 'The test of the icon in google play, en-US',
          result: 'The store says: better, with a difference of 2.1 to 9.3 percent',
          on: dayOf(-15),
        },
      ],
    });
  });

  test('the sweep queues it on its day', async () => {
    const of = await closed({ due_on: dayOf(1) });
    await make(of);
    expect(await runsOf(app, of.product_id, 'analyst')).toEqual([]);
    app.clock.advance(day);
    await worker.add('sweep.timers');
    expect((await worker.work()).some((end) => end.kind === kind)).toBe(true);
    expect(await runsOf(app, of.product_id, 'analyst')).toHaveLength(1);
  });

  test('reads the block before once more, once', async () => {
    sayNothing();
    const of = await closed();
    const before = await buildReading(app.build, {
      org_id,
      product_id: of.product_id,
      block_start: dayOf(-64),
      block_end: dayOf(-37),
      due_on: dayOf(-30),
      state: 'read',
    } as never);
    await make(of);
    await handOn();
    await handOn();
    const runs = await runsOf(app, of.product_id, 'analyst');
    expect(runs).toHaveLength(2);
    const rows = await readings(of.product_id);
    expect(rows.slice(0, 2)).toMatchObject([
      { id: before.id, state: 'read_again', read_again_run_id: expect.any(String) },
      { id: of.reading_id, state: 'read' },
    ]);
    expect(await briefOf(app, rows[0]?.read_again_run_id)).toMatchObject({
      reading_id: before.id,
      window: { from: dayOf(-64), to: dayOf(-37) },
      question: expect.any(String),
    });
    await make({ product_id: of.product_id, reading_id: before.id });
    expect(await runsOf(app, of.product_id, 'analyst')).toHaveLength(2);
  });

  test('waits for a late source a day at a time, and then says what is missing', async () => {
    const of = await closed();
    await buildMetricSource(app.build, {
      org_id,
      product_id: of.product_id,
      source: 'search_console',
      state: 'late',
      last_ok_at: new Date(app.clock.now().getTime() - 20 * day),
    } as never);
    await make(of);
    expect(await runsOf(app, of.product_id, 'analyst')).toEqual([]);
    expect(await readings(of.product_id)).toMatchObject([{ due_on: dayOf(1), run_id: null }, {}, {}]);
    app.clock.advance(6 * day);
    await emptyQueue(worker);
    await make(of);
    const [reading] = await readings(of.product_id);
    expect(reading).toMatchObject({ run_id: expect.any(String) });
    expect(reading?.missing_metrics).toContain('search.clicks');
  });

  test('has no run for a product that is archived, and none where the budget is spent', async () => {
    const old = await closed();
    await query(app, sql`update products set state = 'archived' where id = ${old.product_id}`);
    await make(old);
    const poor = await closed();
    await buildBudget(app.build, { org_id, product_id: poor.product_id, amount_micros: 0 });
    await make(poor);
    for (const { product_id } of [old, poor]) {
      expect(await runsOf(app, product_id, 'analyst')).toEqual([]);
      expect((await readings(product_id))[0]).toMatchObject({ due_on: dayOf(1), state: 'due', run_id: null });
    }
  });

  test('waits while the agents are paused', async () => {
    const of = await closed();
    await app.as.admin.ok('org.agents_pause', {});
    const [end] = await make(of);
    await app.as.admin.ok('org.agents_resume', {});
    expect(end?.outcome).toBe('waits');
    expect((await readings(of.product_id))[0]).toMatchObject({ run_id: null, state: 'due' });
  });
});

describe('a run that did not end well', () => {
  const begun = async () => {
    const of = await closed();
    await make(of).catch(() => undefined);
    const [reading] = await readings(of.product_id);
    return { of, run_id: reading?.run_id };
  };
  test.each(['failed', 'stopped', 'stopped_budget'])(
    '%s: the reading is made again the next day',
    async (state) => {
      const { of, run_id } = await begun();
      await emptyQueue(worker);
      await endRun(run_id, state, 'It could not');
      // The end of the run is what queues the job: the state it is in decides.
      await query(
        app,
        sql`update readings set state = 'due', read_at = null, run_id = ${run_id} where id = ${of.reading_id}`,
      );
      await make(of);
      expect((await readings(of.product_id))[0]).toMatchObject({
        state: 'due',
        run_id: null,
        due_on: dayOf(1),
      });
      app.clock.advance(day);
      await make(of);
      const [reading] = await readings(of.product_id);
      expect(reading?.run_id).not.toBeNull();
      expect(reading?.run_id).not.toBe(run_id);
    },
  );
  test('after two weeks a person is told, once, and it is tried once a week until it is read', async () => {
    const { of, run_id } = await begun();
    await emptyQueue(worker);
    await endRun(run_id, 'failed', 'It could not');
    await query(
      app,
      sql`update readings set state = 'due', read_at = null, run_id = ${run_id} where id = ${of.reading_id}`,
    );
    app.clock.advance(14 * day);
    await make(of);
    expect((await readings(of.product_id))[0]).toMatchObject({
      state: 'due',
      run_id: null,
      due_on: dayOf(7),
    });
    const asked = () => tasksOf(app, of.product_id);
    expect(await asked()).toMatchObject([
      { kind: 'measure.repair', state: 'needs_person', record_kind: 'reading', record_id: of.reading_id },
    ]);
    app.clock.advance(7 * day);
    sayNothing();
    await make(of);
    await handOn();
    expect((await readings(of.product_id))[0]).toMatchObject({ state: 'read' });
    expect(await asked()).toMatchObject([{ state: 'done' }]);
  });

  test.each(['failed', 'stopped', 'stopped_budget'])(
    'a second reading that ended as %s is made again the next day, and not for ever',
    async (state) => {
      const of = await closed({ state: 'read' });
      const before = await buildReading(app.build, {
        org_id,
        product_id: of.product_id,
        block_start: dayOf(-64),
        block_end: dayOf(-37),
        due_on: dayOf(-30),
        state: 'read',
      } as never);
      const again = { product_id: of.product_id, reading_id: before.id };
      const second = async () => (await readings(of.product_id))[0]?.read_again_run_id;
      await make(of);
      const first = await second();
      expect(first).toEqual(expect.any(String));
      await emptyQueue(worker);
      await endRun(first, state, 'It could not');
      await query(
        app,
        sql`update readings set state = 'read', read_again_at = null, read_again_run_id = ${first} where id = ${before.id}`,
      );
      const [end] = await make(again);
      expect(end).toMatchObject({ outcome: 'waits', next: new Date(app.clock.now().getTime() + day) });
      expect(await second()).toBeNull();
      app.clock.advance(day);
      await worker.work();
      const next = await second();
      expect(next).toEqual(expect.any(String));
      expect(next).not.toBe(first);
      await emptyQueue(worker);
      await query(
        app,
        sql`update readings set read_again_at = null, state = 'read', read_again_run_id = null where id = ${before.id}`,
      );
      app.clock.advance(20 * day);
      expect(await make(again)).toMatchObject([{ outcome: 'done' }]);
      expect(await second()).toBeNull();
    },
  );
});
