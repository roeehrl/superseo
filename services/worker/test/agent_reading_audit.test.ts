/** `run.audit`, the record of what an Auditor returns, and `browser.keep_alive`. Chapters 09, 21, 22 and 28. */
import { createTestApp, type TestApp } from '@superseo/api/testing';
import { buildPlacement } from '@superseo/testing/builders/draft';
import { buildBudget, buildRun } from '@superseo/testing/builders/knowledge_agents';
import { buildTask } from '@superseo/testing/builders/plans';
import { buildVenue } from '@superseo/testing/builders/venue';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { asJob } from '../src/api.ts';
import { createTestWorker, scriptBrowser, type TestWorker } from '../src/testing.ts';
import {
  briefOf,
  day,
  emptyQueue,
  hour,
  org_id,
  product,
  query,
  type Row,
  runsOf,
  scriptModels,
  signedIn,
  source,
} from './agent_reading/world.ts';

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

vi.setConfig({ testTimeout: 60_000 });

const audits = (product_id: string) =>
  query(app, sql<Row>`select * from audits where product_id = ${product_id} order by started_at, id`);
const ask = async (product_id: string, engine: string) => {
  await worker.add('run.audit', { org_id, product_id, engine }, { key: `run.audit:${product_id}:${engine}` });
};
const emit = (name: string, record: { kind: string; id: string }, product_id: string) =>
  asJob(
    {
      database: app.main.api.database,
      clock: app.clock,
      ids: app.main.api.ids,
      jobs: app.main.api.ports.jobs,
    },
    { server: 'main', orgId: org_id, jobKind: 'event.dispatch' },
    (call) => call.emit({ name, record, product_id } as never),
  );
/** The dispatcher runs by itself in the worker, and by its job here. */
const handOn = async () => {
  await worker.add('event.dispatch');
  return worker.work();
};
const home = '<html><head><title>Swap</title></head><body><p>No heading</p></body></html>';

describe('run.audit', () => {
  test('starts one Auditor for each source, records what it found, and does nothing twice', async () => {
    const { id } = await product(app);
    const site = await source(app, id, { kind: 'site', url: 'https://swap.example/' });
    await source(app, id, { kind: 'site', url: 'https://gone.example/', removed_at: app.clock.now() });
    const browser = scriptBrowser(app, () => ({}));
    browser.serve('https://swap.example/', home);
    scriptModels(app, 'auditor.check', { findings: [] });
    await ask(id, 'search');
    const ends = await browser.workThrough(worker);
    expect(ends.filter(({ kind }) => kind === 'run.audit')).toMatchObject([{ outcome: 'done' }]);
    const [run, ...more] = await runsOf(app, id, 'auditor');
    expect(more).toEqual([]);
    expect(run).toMatchObject({ state: 'done', trigger: 'schedule' });
    expect(await briefOf(app, run?.id)).toEqual({ source_id: site.id, engine: 'search' });
    await handOn();
    const [audit, ...others] = await audits(id);
    expect(others).toEqual([]);
    expect(audit).toMatchObject({
      source_id: site.id,
      engine: 'search',
      run_id: run?.id,
      stopped_reason: null,
      finished_at: expect.any(Date),
    });
    const findings = await query(app, sql<Row>`select * from audit_findings where audit_id = ${audit?.id}`);
    expect(findings.map(({ check }) => check)).toContain('titles');
    // The end of the run comes twice.
    await query(app, sql`update events set published_at = null where record_id = ${run?.id as string}`);
    await handOn();
    expect(await query(app, sql`select * from audit_findings where audit_id = ${audit?.id}`)).toEqual(
      findings,
    );
  });

  test('keeps the findings of code where the model gives nothing, and says that it stopped', async () => {
    const { id } = await product(app);
    await source(app, id, { kind: 'site', url: 'https://plain.example/' });
    const browser = scriptBrowser(app, () => ({}));
    browser.serve('https://plain.example/', home);
    scriptModels(app, 'auditor.check', { nothing: true });
    await ask(id, 'search');
    await browser.workThrough(worker);
    await handOn();
    const [audit] = await audits(id);
    expect(audit).toMatchObject({ finished_at: expect.any(Date), stopped_reason: expect.any(String) });
    const findings = await query(app, sql<Row>`select * from audit_findings where audit_id = ${audit?.id}`);
    expect(findings.map(({ check }) => check)).toContain('titles');
  });

  test('records an audit whose run ended and whose result was never recorded', async () => {
    const { id } = await product(app);
    const site = await source(app, id, { kind: 'site', url: 'https://left.example/' });
    const run = await buildRun(app.build, {
      org_id,
      product_id: id,
      agent_type: 'auditor',
      state: 'failed',
      state_reason: 'The model gave nothing',
    } as never);
    await app.build.row('run_content', {
      org_id,
      run_id: run.id,
      direction: 'input',
      kind: 'job',
      content: JSON.stringify({ request: { brief: { source_id: site.id, engine: 'search' } } }),
    });
    await app.build.row('audits', {
      org_id,
      product_id: id,
      source_id: site.id,
      engine: 'search',
      run_id: run.id,
      started_at: app.clock.now(),
    });
    await ask(id, 'search');
    expect(await worker.work()).toMatchObject([{ kind: 'run.audit', outcome: 'waits' }]);
    expect(await audits(id)).toMatchObject([
      { finished_at: app.clock.now(), stopped_reason: 'The model gave nothing' },
    ]);
  });

  test('waits a day after the last audit, because that one has not seen what asks for this one', async () => {
    const { id } = await product(app);
    const repository = await source(app, id, { kind: 'repository', repository: 'codonic/swap', url: null });
    const answer = await app.as.member.ok('source.audit_start', { source_id: repository.id, engine: 'oss' });
    await emptyQueue(worker);
    await app.as.member.ok('run.stop', { run_id: answer.run_id });
    await handOn();
    expect(await audits(id)).toMatchObject([
      { id: answer.audit_id, finished_at: app.clock.now(), stopped_reason: expect.any(String) },
    ]);
    await ask(id, 'oss');
    const [end] = await worker.work();
    expect(end).toMatchObject({ kind: 'run.audit', outcome: 'waits' });
    expect(end?.next?.getTime()).toBe(app.clock.now().getTime() + day);
    expect(await audits(id)).toHaveLength(1);
    app.clock.advance(day);
    await worker.work();
    expect(await audits(id)).toHaveLength(2);
  });

  test('looks again while one runs that has no row yet, and says no to an archived product', async () => {
    const { id } = await product(app);
    const one = await source(app, id, {
      kind: 'store_listing',
      store: 'google_play',
      store_item_id: 'app.a',
    });
    await app.as.member.ok('run.start', {
      agent_type: 'auditor',
      product_id: id,
      brief: { source_id: one.id, engine: 'stores' },
    });
    await emptyQueue(worker);
    await ask(id, 'stores');
    expect(await worker.work()).toMatchObject([
      { outcome: 'waits', next: new Date(app.clock.now().getTime() + hour / 2) },
    ]);
    const old = await product(app, { state: 'archived' });
    await source(app, old.id, { kind: 'site', url: 'https://old.example/' });
    await emptyQueue(worker);
    await ask(old.id, 'search');
    expect(await worker.work()).toMatchObject([{ outcome: 'done' }]);
    expect(await audits(old.id)).toEqual([]);
  });

  test('waits for a pause and for a budget, and starts nothing half', async () => {
    const { id } = await product(app);
    await source(app, id, { kind: 'site', url: 'https://poor.example/' });
    await buildBudget(app.build, { org_id, product_id: id, amount_micros: 0 });
    await ask(id, 'search');
    expect(await worker.work()).toMatchObject([
      { outcome: 'waits', next: new Date(app.clock.now().getTime() + day) },
    ]);
    expect(await audits(id)).toEqual([]);
    expect(await runsOf(app, id, 'auditor')).toEqual([]);
    const held = await product(app);
    await source(app, held.id, { kind: 'site', url: 'https://held.example/' });
    await app.as.admin.ok('product.pause', { product_id: held.id });
    await emptyQueue(worker);
    await ask(held.id, 'search');
    expect(await worker.work()).toMatchObject([
      { outcome: 'waits', next: new Date(app.clock.now().getTime() + hour / 6) },
    ]);
  });

  test('refuses an engine that nothing is audited for', async () => {
    const { id } = await product(app);
    await ask(id, 'communities');
    expect(await worker.work()).toMatchObject([{ outcome: 'failed' }]);
  });
});

describe('what the events queue', () => {
  test('a change of a listing that is live is audited once, and no reply to a review is', async () => {
    const { id } = await product(app);
    await source(app, id, { kind: 'store_listing', store: 'google_play', store_item_id: 'app.b' });
    const venue = await buildVenue(app.build, { network: 'google_play', name: 'Google Play' });
    const placed = async (kind: string) => {
      const task = await buildTask(app.build, {
        org_id,
        product_id: id,
        kind,
        engine: 'stores',
        state: 'done',
      } as never);
      return buildPlacement(app.build, {
        org_id,
        product_id: id,
        task_id: task.id,
        venue_id: venue.id,
        state: 'live',
        live_verified_at: app.clock.now(),
        verified_by: 'api',
      } as never);
    };
    const reply = await placed('stores.review_reply');
    await emit('placement.live', { kind: 'placement', id: reply.id }, id);
    await handOn();
    expect(await audits(id)).toEqual([]);
    const change = await placed('stores.listing_change');
    await emit('placement.live', { kind: 'placement', id: change.id }, id);
    expect((await handOn()).filter(({ kind }) => kind === 'run.audit')).toHaveLength(1);
    expect(await audits(id)).toMatchObject([{ engine: 'stores' }]);
    await emptyQueue(worker);
    await query(app, sql`update events set published_at = null where record_id = ${change.id}`);
    expect((await handOn()).filter(({ kind }) => kind === 'run.audit')).toEqual([]);
  });

  test('the end of a run of another type leaves no audit', async () => {
    const { id } = await product(app);
    const run = await buildRun(app.build, {
      org_id,
      product_id: id,
      agent_type: 'analyst',
      state: 'done',
    } as never);
    await emit('run.done', { kind: 'run', id: run.id }, id);
    await handOn();
    expect(await audits(id)).toEqual([]);
  });
});

describe('browser.keep_alive', () => {
  const profileOf = async (account_id: string) =>
    (await query(app, sql<Row>`select * from browser_profiles where account_id = ${account_id}`))[0];
  const visits = (account_id: string) =>
    query(app, sql<Row>`select * from browser_sessions where account_id = ${account_id} order by created_at`);

  test('queues one visit to the site of the account, moves the next one, and writes nothing there', async () => {
    const { id } = await product(app);
    scriptBrowser(app, () => ({}));
    const { account_id } = await signedIn(app, id, ['play.google.com']);
    const now = app.clock.now();
    await query(
      app,
      sql`update browser_profiles set keep_alive_due_at = ${now}, sign_in_ends_at = ${new Date(now.getTime() + 20 * hour)}
        where account_id = ${account_id}`,
    );
    for (let n = 0; n < 2; n += 1) {
      await worker.add('browser.keep_alive', { org_id, account_id });
      expect((await worker.work()).find(({ kind }) => kind === 'browser.keep_alive')).toMatchObject({
        outcome: 'done',
      });
    }
    expect(await visits(account_id)).toMatchObject([
      {
        kind: 'keep_alive',
        state: 'queued',
        allow_list: ['play.google.com'],
        approval_id: null,
        task_id: null,
      },
    ]);
    expect(await profileOf(account_id)).toMatchObject({
      state: 'ready',
      keep_alive_due_at: new Date(now.getTime() + 10 * hour),
    });
  });

  test('visits nothing for an account that is paused, and is not held with the agents', async () => {
    const { id } = await product(app);
    scriptBrowser(app, () => ({}));
    const paused = await signedIn(app, id, ['play.google.com']);
    const open = await signedIn(app, id, ['play.google.com']);
    await query(app, sql`update browser_profiles set keep_alive_due_at = app.now()`);
    await query(app, sql`update accounts set paused_at = app.now() where id = ${paused.account_id}`);
    await app.as.admin.ok('org.agents_pause', {});
    for (const { account_id } of [paused, open])
      await worker.add('browser.keep_alive', { org_id, account_id });
    await worker.work();
    await app.as.admin.ok('org.agents_resume', {});
    expect(await visits(paused.account_id)).toEqual([]);
    expect(await visits(open.account_id)).toHaveLength(1);
  });
});
