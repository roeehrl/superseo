/** The collectors of numbers, with GitHub's traffic as their model. Chapter 12 section 4.2, chapter 15 section 4.1. */
import { generateKeyPairSync } from 'node:crypto';
import { codonic, createTestApp, type TestApp } from '@superseo/api/testing';
import { readRaw } from '@superseo/connectors';
import { json } from '@superseo/db';
import { buildMetricSource } from '@superseo/testing/builders/measurement';
import { buildProduct } from '@superseo/testing/builders/product';
import { type RawBuilder, sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import * as github from '../../../packages/connectors/test/github.recordings.ts';
import { annotate, collectNumbers, type Point, writePoints } from '../src/collecting/index.ts';
import { later } from '../src/define.ts';
import {
  connectProvider,
  createTestOutside,
  createTestWorker,
  type TestWorker,
  type TestWorkerOptions,
} from '../src/testing.ts';

const { at, call, got, pad, scopes } = github;
/** Of an installation, good for the whole of a test's day. */
const token = {
  ...github.token,
  response: {
    ...github.token.response,
    json: { ...(github.token.response.json as object), expires_at: '2027-01-13T09:00:00Z' },
  },
};
let installs = 0;
const day = 24 * 3_600_000;
const kind = 'collect.github_traffic';
const org_id = codonic.id;
const outside = createTestOutside();
let app: TestApp;
let worker: TestWorker;
const workers: TestWorker[] = [];
const startWorker = async (options?: TestWorkerOptions) => {
  const made = await createTestWorker(app, options);
  workers.push(made);
  return made;
};
beforeAll(async () => {
  app = await createTestApp({ outside: outside.fetch });
  worker = await startWorker();
});
/** Jobs of an earlier step, such as the check of a connection that was refused, reach the same outside. */
const emptyQueue = () => worker.pool.query('delete from graphile_worker._private_jobs');
beforeEach(() => emptyQueue());
afterAll(async () => {
  for (const one of workers) await one.close();
  await app.close();
});

const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
});

type Days = readonly (readonly [day: string, count: number, uniques: number])[];
const perDay = (name: 'views' | 'clones', uniques: number, days: Days) => ({
  count: days.reduce((sum, [, count]) => sum + count, 0),
  uniques,
  [name]: days.map(([date, count, one]) => ({ timestamp: `${date}T00:00:00Z`, count, uniques: one })),
});
interface Traffic {
  readonly views: Days;
  readonly unique?: number;
  readonly referrers?: readonly object[];
}
const traffic = ({ views, unique = 9, referrers = [] }: Traffic) => [
  token,
  got(`${at}/traffic/views`, perDay('views', unique, views)),
  got(`${at}/traffic/clones`, perDay('clones', 2, [['2027-01-11', 3, 2]])),
  got(`${at}/traffic/popular/referrers`, referrers),
  got(`${at}/traffic/popular/paths`, [{ path: '/codonic/pad', title: 'Pad', count: 18, uniques: 9 }]),
];

async function source(values: object = {}) {
  const product = await buildProduct(app.build, { org_id, type: 'open_source' });
  installs += 1;
  const connection_id = await connectProvider(app, {
    org_id,
    provider: 'github',
    credential: { installation_id: '4711' },
    app: {
      client_id: 'Iv23liExample',
      client_secret: 'the-secret-of-the-app',
      slug: 'superseo-example',
      private_key: privateKey,
    },
    values: {
      external_id: String(installs),
      external_name: 'codonic',
      scopes,
      granted_resources: json([{ ref: pad, name: pad, kind: 'repository' }]) as never,
      selected_resources: [pad],
    },
  });
  const made = await buildMetricSource(app.build, {
    org_id,
    product_id: product.id,
    source: 'github_traffic',
    target: pad,
    connection_id,
    expires_after_days: 14,
    ...values,
  });
  return { id: made.id, product_id: product.id, connection_id };
}

const inOrg = <Row>(query: RawBuilder<Row>) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => (await query.execute(trx)).rows);
const runs = (id: string) =>
  inOrg(
    sql<
      Record<string, unknown>
    >`select * from collector_runs where metric_source_id = ${id} order by created_at, attempt`,
  );
const values = (product: string, metric: string) =>
  inOrg(sql<{ day: string; value: string; provisional: boolean; is_current: boolean; dimensions: object }>`
    select s.day, s.value, s.provisional, s.dimensions, s.source, s.time_zone, s.raw_row, s.raw_file_key,
      s.collector_run_id, not exists (select from metric_snapshots n where n.supersedes = s.id) as is_current
    from metric_snapshots s where s.product_id = ${product} and s.metric_key = ${metric}
    order by s.fetched_at, s.dimensions, s.day`);
/** The host looks at a connection that failed before it is used again. That look is the host's own test. */
const mended = () =>
  inOrg(sql`update connections set state = 'healthy', last_error = null, state_reason = null`);
/** The runs of the collector. What else is queued by them, such as the check of a connection, is left out. */
const work = async (on = worker) => (await on.work()).filter((end) => end.kind === kind);
const collect = (id: string, on = worker) =>
  on.add(kind, { org_id, metric_source_id: id }, { key: `${kind}:${id}` });

describe('collect.github_traffic', () => {
  test('from the request to the numbers: every day, the trailing people, the referrers and the paths', async () => {
    const { id, product_id } = await source();
    outside.play(
      ...traffic({
        views: [
          ['2027-01-11', 20, 7],
          ['2027-01-12', 4, 2],
        ],
        referrers: [{ referrer: 'news.example', count: 9, uniques: 4 }],
      }),
    );
    const run = await app.as.admin.ok('metric.collect', { metric_source_id: id });
    // The operations of the app queue with the fake of the app: the row that waits is what the worker takes over.
    expect(app.fakes.jobs.of(kind).at(-1)).toMatchObject({ payload: { metric_source_id: id, org_id } });
    await collect(id);
    expect(await work()).toMatchObject([{ kind, outcome: 'done' }]);
    expect(outside.left()).toEqual([]);

    const [made, ...more] = await runs(id);
    expect(more).toEqual([]);
    expect(made).toMatchObject({
      id: run.id,
      state: 'ok',
      attempt: 1,
      covered_from: '2027-01-11',
      covered_to: '2027-01-12',
      rows_read: 10,
      cost_micros: 0,
      error: null,
    });
    const raw = await readRaw(app.main.api.ports.files, String(made?.raw_file_key));
    expect(raw?.map(({ request }) => request.url)).toContain(`${at}/traffic/views`);
    expect(JSON.stringify(raw)).not.toContain('access_token');
    expect(await values(product_id, 'github.views')).toMatchObject([
      {
        day: '2027-01-11',
        value: '20',
        provisional: false,
        source: 'github',
        time_zone: 'UTC',
        raw_row: 0,
        raw_file_key: made?.raw_file_key,
        collector_run_id: run.id,
      },
      { day: '2027-01-12', value: '4', provisional: true },
    ]);
    expect(await values(product_id, 'github.visitors')).toMatchObject([
      { day: '2027-01-12', value: '9', dimensions: {} },
      { day: '2027-01-11', value: '7', dimensions: { span: 'day' } },
      { day: '2027-01-12', value: '2', dimensions: { span: 'day' } },
    ]);
    expect(await values(product_id, 'github.referrers')).toMatchObject([
      { day: '2027-01-12', value: '9', dimensions: { referrer: 'news.example' } },
    ]);
    expect(await values(product_id, 'github.paths')).toMatchObject([
      { value: '18', dimensions: { path: '/codonic/pad' } },
    ]);
    // What a person reads is the trailing figure, and never the sum of the days.
    const { items: read } = await app.as.viewer.ok('metric.query', {
      product_id,
      metrics: ['github.views', 'github.visitors'],
    });
    expect(read).toMatchObject([{ value: 20 }, { value: 9 }]);

    expect(await app.find('metric_sources', id)).toMatchObject({
      state: 'ok',
      last_ok_at: app.clock.now(),
      next_run_at: expect.any(Date),
    });
    const next = (await app.find('metric_sources', id))?.next_run_at as Date;
    expect(next.getTime()).toBeGreaterThan(app.clock.now().getTime());
    expect(next.getTime()).toBeLessThanOrEqual(app.clock.now().getTime() + day);
  });

  test('a second run writes nothing, and a day that GitHub corrected takes the place of the old one', async () => {
    const { id, product_id } = await source();
    const views: Days = [
      ['2027-01-10', 5, 3],
      ['2027-01-11', 20, 7],
    ];
    for (const again of [views, views]) {
      outside.play(...traffic({ views: again }));
      await collect(id);
      expect(await work()).toMatchObject([{ outcome: 'done' }]);
    }
    expect(await values(product_id, 'github.views')).toHaveLength(2);
    outside.play(...traffic({ views: [views[0] ?? ['', 0, 0], ['2027-01-11', 26, 8]] }));
    await collect(id);
    await work();
    expect(await values(product_id, 'github.views')).toMatchObject([
      { day: '2027-01-10', value: '5', is_current: true },
      { day: '2027-01-11', value: '20', is_current: false },
      { day: '2027-01-11', value: '26', is_current: true },
    ]);
    expect(await runs(id)).toHaveLength(3);
  });

  test('a refusal ends the tries, keeps the raw answer and tells on the first missed day', async () => {
    const { id } = await source();
    outside.play(
      token,
      call('GET', `${at}/traffic/views`, null, { message: 'Resource not accessible by integration' }, 403),
    );
    const said: object[] = [];
    const silent = { debug() {}, info() {}, warn() {}, error: (fields: object) => said.push(fields) };
    const loud = await startWorker({ log: silent });
    await collect(id, loud);
    expect(await work(loud)).toMatchObject([{ outcome: 'failed' }]);
    expect(await runs(id)).toMatchObject([
      { state: 'failed', error: expect.stringContaining('GitHub'), raw_file_key: expect.any(String) },
    ]);
    expect(await app.find('metric_sources', id)).toMatchObject({
      state: 'at_risk',
      state_reason: expect.stringContaining('GitHub'),
      last_ok_at: null,
    });
    expect(said).toContainEqual(
      expect.objectContaining({
        alert: 'collector_missed_day',
        metric_source_id: id,
        expires_after_days: 14,
      }),
    );
    // A good run sets it right.
    await emptyQueue();
    await mended();
    outside.play(...traffic({ views: [['2027-01-11', 20, 7]] }));
    await collect(id);
    await work();
    expect(await app.find('metric_sources', id)).toMatchObject({ state: 'ok', state_reason: null });
  });

  test('an answer of another form keeps its raw file, and the next try is a run of its own', async () => {
    const { id } = await source();
    outside.play(token, got(`${at}/traffic/views`, { count: 'many' }));
    await collect(id);
    expect(await work()).toMatchObject([
      { outcome: 'tried_again', next: new Date(app.clock.now().getTime() + 10 * 60_000) },
    ]);
    expect(await runs(id)).toMatchObject([{ state: 'failed', attempt: 1, raw_file_key: expect.any(String) }]);
    outside.play(...traffic({ views: [['2027-01-11', 20, 7]] }));
    app.clock.advance(10 * 60_000);
    expect(await work()).toMatchObject([{ outcome: 'done' }]);
    expect(await runs(id)).toMatchObject([
      { state: 'failed', attempt: 1 },
      { state: 'ok', attempt: 2 },
    ]);
  });

  test('a rate limit waits, uses up no try and leaves the run waiting', async () => {
    const { id } = await source();
    outside.play(
      token,
      call('GET', `${at}/traffic/views`, null, { message: 'You have exceeded a secondary rate limit' }, 429, {
        'retry-after': '3600',
      }),
    );
    await collect(id);
    const until = new Date(app.clock.now().getTime() + 3_600_000);
    expect(await work()).toMatchObject([{ outcome: 'waits', next: until }]);
    expect(await runs(id)).toMatchObject([{ state: 'queued', error: null }]);
    expect(await app.find('metric_sources', id)).toMatchObject({ state: 'ok' });
    await mended();
    outside.play(...traffic({ views: [['2027-01-11', 20, 7]] }));
    app.clock.advance(3_600_000);
    expect(await work()).toMatchObject([{ outcome: 'done' }]);
    expect(await runs(id)).toMatchObject([{ state: 'ok', attempt: 1 }]);
  });

  test('days that GitHub forgot before anybody read them are marked as a gap', async () => {
    const { id, product_id } = await source({ last_ok_at: new Date('2026-12-20T05:00:00Z') });
    outside.play(...traffic({ views: [['2027-01-11', 20, 7]] }));
    await collect(id);
    await work();
    expect(await inOrg(sql`select * from annotations where product_id = ${product_id}`)).toMatchObject([
      {
        kind: 'gap',
        subject: 'github_traffic',
        starts_on: '2026-12-20',
        ends_on: '2026-12-29',
        source: kind,
      },
    ]);
  });

  test('a source that is off, whose product is archived or that is gone is left alone', async () => {
    outside.play();
    const off = await source({ is_on: false });
    const unconfirmed = await source({ is_paid: true });
    const lost = await source();
    await inOrg(
      sql`update connections set state = 'lost', state_reason = 'Refused' where id = ${lost.connection_id}`,
    );
    const archived = await source();
    await inOrg(sql`update products set state = 'archived' where id = ${archived.product_id}`);
    for (const { id } of [off, unconfirmed, lost, archived]) await collect(id);
    await collect('00000000-0000-4000-8000-000000000001');
    expect((await work()).map(({ outcome }) => outcome)).toEqual(Array(5).fill('done'));
    expect(outside.asked).toEqual([]);
    expect(await runs(lost.id)).toEqual([]);
    expect(await app.find('metric_sources', lost.id)).toMatchObject({ state: 'ok', last_ok_at: null });
  });
});

describe('the frame of a collector', () => {
  const seen: { from: string | null; to: string }[] = [];
  const own = (read: Parameters<typeof collectNumbers<Point[]>>[0]['read']) =>
    collectNumbers<Point[]>({
      kind,
      zone: 'America/Los_Angeles',
      read,
      points: (points) => points,
      also: async ({ trx }, _, { product_id }) => {
        await trx.updateTable('products').set({ name: 'Read' }).where('id', '=', product_id).execute();
      },
    });

  test('gives the days: all at first, then what may be revised and what was missed', async () => {
    const mine = await startWorker({
      jobs: [
        own(async ({ days }) => {
          seen.push(days);
          return [{ metric: 'github.views', day: days.to, withheld: true }];
        }),
      ],
    });
    const { id, product_id } = await source();
    // 09:00 UTC is still the same day in Los Angeles, and 05:00 is the day before.
    await collect(id, mine);
    await work(mine);
    await inOrg(sql`update metric_sources set last_ok_at = '2027-01-10T05:00:00Z' where id = ${id}`);
    await collect(id, mine);
    await work(mine);
    await inOrg(sql`update metric_sources set last_ok_at = '2026-11-10T05:00:00Z' where id = ${id}`);
    await collect(id, mine);
    await work(mine);
    expect(seen).toEqual([
      { from: null, to: '2027-01-12' },
      { from: '2026-12-27', to: '2027-01-12' },
      { from: '2026-10-27', to: '2027-01-12' },
    ]);
    expect(await values(product_id, 'github.views')).toMatchObject([{ value: null, is_current: true }]);
    expect(await app.find('products', product_id)).toMatchObject({ name: 'Read' });
  });

  test('a collector may wait, and several answers are one raw file', async () => {
    let waits = true;
    const mine = await startWorker({
      jobs: [
        own(async (run) => {
          if (waits) return later(new Date(run.ctx.now.getTime() + 60_000), 'a session is open');
          const shape = z.object({ count: z.number() }).loose();
          const views = { repository: pad };
          await run.ask('repository_traffic', views, z.object({ views: shape }).loose());
          await run.ask('repository_traffic', views, z.object({ views: shape }).loose());
          return [];
        }),
      ],
    });
    const { id } = await source();
    await collect(id, mine);
    expect(await work(mine)).toMatchObject([{ outcome: 'waits' }]);
    waits = false;
    outside.play(...traffic({ views: [] }), ...traffic({ views: [] }).slice(1));
    app.clock.advance(60_000);
    expect(await work(mine)).toMatchObject([{ outcome: 'done' }]);
    const [run] = await runs(id);
    expect(run).toMatchObject({ state: 'ok', rows_read: 0, covered_from: null });
    expect(await readRaw(app.main.api.ports.files, String(run?.raw_file_key))).toHaveLength(8);
  });

  test('keeps raw files read before a wait on the queued run', async () => {
    let waits = true;
    const mine = await startWorker({
      jobs: [
        own(async (run) => {
          const shape = z.object({ count: z.number() }).loose();
          await run.ask('repository_traffic', { repository: pad }, z.object({ views: shape }).loose());
          if (waits) return later(new Date(run.ctx.now.getTime() + 60_000), 'quota');
          return [];
        }),
      ],
    });
    const { id } = await source();
    outside.play(...traffic({ views: [] }));
    await collect(id, mine);
    expect(await work(mine)).toMatchObject([{ outcome: 'waits' }]);
    const [waiting] = await runs(id);
    expect(waiting).toMatchObject({ state: 'queued', raw_file_key: expect.any(String) });
    const firstKey = String(waiting?.raw_file_key);
    expect(await readRaw(app.main.api.ports.files, firstKey)).toHaveLength(4);
    waits = false;
    outside.play(...traffic({ views: [] }).slice(1));
    app.clock.advance(60_000);
    expect(await work(mine)).toMatchObject([{ outcome: 'done' }]);
    const [done] = await runs(id);
    expect(done).toMatchObject({ state: 'ok', raw_file_key: expect.any(String) });
    expect(await readRaw(app.main.api.ports.files, String(done?.raw_file_key))).toHaveLength(8);
  });

  test('closes an open repair task when an at_risk source reads again', async () => {
    const mine = await startWorker({ jobs: [own(async () => [])] });
    const { id, product_id } = await source({ state: 'at_risk' });
    const taskId = app.main.api.ids.next();
    await inOrg(sql`
      insert into tasks (id, org_id, product_id, engine, kind, title, reason, state, queue_group, due_date, record_kind, record_id)
      values (${taskId}, ${org_id}, ${product_id}, 'measure', 'measure.repair', 'Reconnect', 'No good run', 'needs_person', 'unblock', '2027-01-12', 'metric_source', ${id})`);
    await collect(id, mine);
    expect(await work(mine)).toMatchObject([{ outcome: 'done' }]);
    expect(await app.find('metric_sources', id)).toMatchObject({ state: 'ok' });
    expect(await app.find('tasks', taskId)).toMatchObject({ state: 'done' });
  });

  test('an aborted run stays queued, leaves source ok, and keeps requested_by', async () => {
    const { ConnectorError } = await import('@superseo/connectors');
    let abortOnce = true;
    const mine = await startWorker({
      jobs: [
        own(async () => {
          if (abortOnce) {
            abortOnce = false;
            throw new ConnectorError('cancelled', 'Cancelled', { provider: 'github' });
          }
          return [];
        }),
      ],
    });
    const { id } = await source();
    const requested = await app.as.admin.ok('metric.collect', { metric_source_id: id });
    await collect(id, mine);
    await work(mine);
    const [afterAbort] = await runs(id);
    expect(afterAbort).toMatchObject({
      id: requested.id,
      state: 'queued',
      requested_by: requested.requested_by?.id,
    });
    expect(await app.find('metric_sources', id)).toMatchObject({ state: 'ok' });
  });

  test('metric.collect wakes a waiting failed job immediately', async () => {
    const { id } = await source();
    outside.play(token, got(`${at}/traffic/views`, { count: 'many' }));
    await collect(id);
    expect(await work()).toMatchObject([{ outcome: 'tried_again' }]);
    // Before metric.collect, the job is in the future so work() runs nothing.
    expect(await work()).toEqual([]);
    const requested = await app.as.admin.ok('metric.collect', { metric_source_id: id });
    outside.play(...traffic({ views: [['2027-01-11', 20, 7]] }));
    expect(await work()).toMatchObject([{ outcome: 'done' }]);
    const done = await runs(id);
    expect(done.at(-1)).toMatchObject({ id: requested.id, state: 'ok', attempt: 2 });
  });

  test('values without a run, and marks, are written once', async () => {
    const product = await buildProduct(app.build, { org_id });
    const mark = {
      product_id: product.id,
      kind: 'source_break',
      subject: 'github_traffic',
      starts_on: '2027-01-05',
      source: kind,
      note: 'It counts in another way',
    } as const;
    const point = { metric: 'github.views', day: '2027-01-11', value: 3 };
    const wrote: number[] = [];
    const write = (points: Point[]) =>
      worker.worker.services.app.transaction({ kind: 'job', app: 'app', orgId: org_id }, async (trx) => {
        const { jobCall } = await import('../src/api.ts');
        const { clock, ids, jobs } = worker.worker.services;
        const made = jobCall({ trx, jobKind: kind, orgId: org_id, clock, ids, jobs });
        await annotate(made, mark);
        await annotate(made, { ...mark, ends_on: '2027-01-06' });
        wrote.push(await writePoints(made, { product_id: product.id, kind, time_zone: 'UTC' }, points));
      });
    await write([point]);
    await write([{ ...point, value: '3.0' }]);
    await write([{ ...point, value: 0 }]);
    expect(wrote).toEqual([1, 0, 1]);
    await expect(write([point, point])).rejects.toThrow('given twice');
    await expect(write([{ metric: 'github.views', day: '2027-01-11' }])).rejects.toThrow('no value');
    await expect(write([{ ...point, metric: 'search.clicks' }])).rejects.toThrow('metrics manifest');
    expect(await inOrg(sql`select * from annotations where product_id = ${product.id}`)).toMatchObject([
      { kind: 'source_break', ends_on: '2027-01-06' },
    ]);
  });
});
