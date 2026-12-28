/** Pausing, archiving and restoring a product. Chapter 21 sections 2, 4, 6, 15 and 28. */
import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { buildBrowserSession, buildConnection } from '@superseo/testing/builders/connections_browser';
import { buildApproval, buildDraft, buildStandingApproval } from '@superseo/testing/builders/draft';
import { buildRun } from '@superseo/testing/builders/knowledge_agents';
import { buildMailbox, buildSequence } from '@superseo/testing/builders/outreach';
import { buildTask } from '@superseo/testing/builders/plans';
import { buildAudience, buildProduct } from '@superseo/testing/builders/product';
import { buildVenue } from '@superseo/testing/builders/venue';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createSweep } from '../../../../src/domain/machines/sweep.ts';
import { createDefaults } from '../../../../src/domain/machines/take-default.ts';

let app: TestApp;
const org_id = codonic.id;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const newProduct = async (values: object = {}) =>
  (await buildProduct(app.build, { org_id, state: 'planned', ...values })).id;
/** What a person said yes to. */
const said = () => ({
  state: 'approved',
  use_by: app.build.at(259_200_000),
  decided_at: app.build.at(),
  decided_by: people.dana.membershipId,
  decided_channel: 'app',
  decided_session_id: people.dana.identityId,
});
const stateOf = async (table: 'products' | 'runs' | 'tasks' | 'approvals' | 'drafts', id: string) =>
  (await app.find(table, id))?.state;
const eventsOf = async (id: string) =>
  (await app.events()).filter(({ record_id }) => record_id === id).map(({ name }) => name);

describe('product.pause and product.resume', () => {
  test('hold the runs, the planned tasks and the approved items, and let them go on', async () => {
    const product_id = await newProduct();
    const of = { org_id, product_id };
    const run = await buildRun(app.build, { ...of, state: 'running' });
    await buildRun(app.build, { ...of, state: 'done' });
    const planned = await buildTask(app.build, of);
    const asked = await buildTask(app.build, { ...of, state: 'needs_person' });
    const held = await buildTask(app.build, { ...of, state: 'held', held_reason: 'A check failed' });
    await buildApproval(app.build, { ...of, ...said(), leaves_at: app.build.at() });
    const elsewhere = await buildTask(app.build, { org_id, product_id: await newProduct() });

    const asks = await app.as.admin.call('product.pause', { product_id });
    expect(asks).toMatchObject({ status: 'needs_confirm' });
    expect(asks.status === 'needs_confirm' ? asks.would.what : '').toMatch(
      /1 run and 1 task would wait.*1 approved item would be kept/,
    );
    const paused = await app.as.admin.ok('product.pause', { product_id, reason: 'A new version ships' });
    expect(paused).toMatchObject({ runs_held: 1, tasks_held: 1, items_waiting: 1 });
    expect(await app.find('products', product_id)).toMatchObject({
      paused: true,
      paused_by: people.omar.membershipId,
      paused_at: app.clock.now(),
      state: 'planned',
    });
    expect(await app.find('tasks', planned.id)).toMatchObject({
      state: 'held',
      held_reason: 'The product is paused',
    });
    expect(await stateOf('runs', run.id)).toBe('running');
    expect(await stateOf('tasks', asked.id)).toBe('needs_person');
    expect(await stateOf('tasks', elsewhere.id)).toBe('scheduled');
    expect(await eventsOf(product_id)).toEqual(['pause.started']);
    expect((await app.audit('product.pause')).at(-1)).toMatchObject({ reason: 'A new version ships' });
    // Again: nothing more happens.
    expect(await app.as.admin.ok('product.pause', { product_id })).toMatchObject({ tasks_held: 1 });
    expect(await eventsOf(product_id)).toEqual(['pause.started']);

    const before = app.fakes.jobs.of('run.step').length;
    expect(await app.as.admin.ok('product.resume', { product_id })).toMatchObject({
      runs_resumed: 1,
      tasks_released: 1,
      items_waiting: 1,
      still_stopped: null,
      product: { id: product_id },
    });
    expect(await app.find('products', product_id)).toMatchObject({ paused: false, paused_at: null });
    expect(await app.find('tasks', planned.id)).toMatchObject({ state: 'scheduled', held_reason: null });
    expect(await app.find('tasks', held.id)).toMatchObject({ state: 'held', held_reason: 'A check failed' });
    expect(app.fakes.jobs.of('run.step').length).toBe(before + 1);
    expect(await eventsOf(product_id)).toEqual(['pause.started', 'pause.ended']);
    expect(await app.as.admin.ok('product.resume', { product_id })).toMatchObject({
      runs_resumed: 0,
      tasks_released: 0,
    });
    expect(await eventsOf(product_id)).toHaveLength(2);
  });

  test('say what still stops the work', async () => {
    const product_id = await newProduct({ paused: true, paused_at: app.build.at() });
    await app.as.admin.ok('org.agents_pause', {});
    await app.as.admin.ok('org.outbound_pause', {});
    const asks = await app.as.admin.call('product.resume', { product_id });
    expect(asks.status === 'needs_confirm' ? asks.would.what : '').toContain(
      'The agents of the organization are paused.',
    );
    expect((await app.as.admin.ok('product.resume', { product_id })).still_stopped).toBe(
      'The agents of the organization are paused. Outbound work of the organization is paused.',
    );
    await app.as.admin.ok('org.agents_resume', {});
    await app.as.admin.ok('org.outbound_resume', {});
  });

  test('refuse an archived product', async () => {
    const product_id = await newProduct({ state: 'archived' });
    for (const name of ['product.pause', 'product.resume'] as const) {
      expect(await app.as.admin.refused(name, { product_id })).toMatchObject({
        reason: 'state',
        next: { operation: 'product.restore' },
      });
    }
  });
});

describe('product.archive and product.restore', () => {
  test('ends all of its work, and brings it back paused', async () => {
    const product_id = await newProduct();
    const of = { org_id, product_id };
    const venue_id = (await buildVenue(app.build)).id;
    const run = await buildRun(app.build, { ...of, state: 'running' });
    const child = await buildRun(app.build, { ...of, state: 'queued', parent_run_id: run.id });
    const finished = await buildRun(app.build, { ...of, state: 'done' });
    const tasks = [
      await buildTask(app.build, of),
      await buildTask(app.build, { ...of, state: 'needs_person' }),
      await buildTask(app.build, { ...of, state: 'held' }),
      await buildTask(app.build, { ...of, state: 'preparing' }),
      await buildTask(app.build, { ...of, state: 'sending' }),
    ];
    const done = await buildTask(app.build, { ...of, state: 'done' });
    const { draft, version } = await buildDraft(app.build, { ...of, venue_id });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.updateTable('drafts').set({ state: 'approved' }).where('id', '=', draft.id).execute(),
    );
    const pending = await buildApproval(app.build, of);
    const unsent = await buildApproval(app.build, {
      ...of,
      ...said(),
      task_id: tasks[4]?.id ?? null,
      draft_version_id: version.id,
      leaves_at: app.build.at(3_600_000),
    });
    const leaving = await buildApproval(app.build, {
      ...of,
      ...said(),
      leaves_at: app.build.at(),
      sending_since: app.build.at(),
    });
    const standing = await buildStandingApproval(app.build, { ...of, venue_id });
    // It ends with the standing approval that covers it, and is counted with the others.
    await buildApproval(app.build, {
      ...of,
      ...said(),
      kind: 'standing',
      decided_at: null,
      decided_by: null,
      decided_channel: null,
      decided_session_id: null,
      waits_because: null,
      second_reader: 'agreed',
      standing_approval_id: standing.id,
      leaves_at: app.build.at(3_600_000),
    });
    const session = await buildBrowserSession(app.build, { ...of, state: 'queued' });

    const asks = await app.as.admin.call('product.archive', { product_id });
    expect(asks.status === 'needs_confirm' ? asks.would.what : '').toMatch(
      /2 runs, 5 tasks, 3 requests .* and 1 standing approval\./,
    );
    expect(await app.as.admin.ok('product.archive', { product_id, reason: 'It is sold' })).toMatchObject({
      product: { state: 'archived' },
      runs_stopped: 2,
      tasks_cancelled: 5,
      requests_withdrawn: 3,
      standing_approvals_ended: 1,
    });
    for (const { id } of [run, child]) {
      expect(await app.find('runs', id)).toMatchObject({
        state: 'stopped',
        state_reason: 'The product was archived',
        stopped_by: people.omar.membershipId,
      });
      expect(await eventsOf(id)).toEqual(['run.stopped']);
    }
    expect(await stateOf('runs', finished.id)).toBe('done');
    for (const { id } of tasks) {
      expect(await app.find('tasks', id)).toMatchObject({
        state: 'cancelled',
        cancel_reason: 'The product was archived',
      });
    }
    expect(await stateOf('tasks', done.id)).toBe('done');
    expect(await stateOf('approvals', pending.id)).toBe('cancelled');
    expect(await stateOf('approvals', unsent.id)).toBe('cancelled');
    expect(await stateOf('approvals', leaving.id)).toBe('approved');
    expect(await stateOf('drafts', draft.id)).toBe('ready');
    expect(await app.find('standing_approvals', standing.id)).toMatchObject({
      state: 'ended',
      end_reason: 'The product was archived',
    });
    expect(await app.find('browser_sessions', session.id)).toMatchObject({
      state: 'stopped',
      end_reason: 'task_cancelled',
    });
    expect(await eventsOf(product_id)).toEqual(['product.archived']);
    expect(await app.as.admin.refused('product.archive', { product_id })).toMatchObject({ reason: 'state' });

    const back = await app.as.admin.ok('product.restore', { product_id });
    expect(back).toMatchObject({ id: product_id, state: 'planned' });
    expect(await app.find('products', product_id)).toMatchObject({
      paused: true,
      paused_by: people.omar.membershipId,
    });
    expect(await eventsOf(product_id)).toEqual(['product.archived', 'product.restored']);
    expect(await app.as.admin.refused('product.restore', { product_id })).toMatchObject({ reason: 'state' });
  });

  test('decides nothing by default any more', async () => {
    const product_id = await newProduct();
    const paused = await newProduct({
      paused: true,
      paused_at: app.build.at(-3_600_000),
      paused_by: people.dana.membershipId,
    });
    const passed = { answer_by: app.build.at(-1000), default_action: 'accept' };
    const audience = await buildAudience(app.build, { org_id, product_id, ...passed });
    const { api, system, admin } = app.database;
    const { jobs, machines } = app.fakes.ports;
    const parts = { clock: app.clock, ids: app.main.api.ids, jobs, machines };
    const sweep = createSweep({ ...parts, app: api, system, admin });
    const isDue = async () =>
      JSON.stringify((await sweep.organization(org_id, app.clock.now())).due).includes(audience.id);
    expect(await isDue()).toBe(true);
    for (const id of [product_id, paused]) await app.as.admin.ok('product.archive', { product_id: id });
    expect(await isDue()).toBe(false);
    const defaults = createDefaults({
      ...parts,
      database: api,
      pipeline: app.main.api.pipeline,
      hard: { agents: true },
    });
    const take = { org_id, record_kind: 'audience', record_id: audience.id };
    expect(await defaults.take(take)).toBe('paused');
    expect(await app.find('audiences', audience.id)).toMatchObject({ state: 'proposed' });
    // Its own pause from before stays the one that is told.
    expect(await app.find('products', paused)).toMatchObject({
      state: 'archived',
      paused_by: people.dana.membershipId,
    });
  });

  test('is refused while a sequence runs or a browser session is live, and names it', async () => {
    const product_id = await newProduct();
    const mailbox = await buildMailbox(app.build, {
      org_id,
      owner_member_id: people.omar.membershipId,
      connection_id: (await buildConnection(app.build, { org_id })).id,
    });
    await buildSequence(app.build, {
      org_id,
      product_id,
      mailbox_id: mailbox.id,
      approval_id: (await buildApproval(app.build, { org_id, ...said() })).id,
      name: 'Studios in Berlin',
      state: 'running',
    });
    const refusal = {
      reason: 'state',
      next: {
        text: expect.stringContaining('Studios in Berlin'),
        operation: 'outreach.sequence_pause',
      },
    };
    expect(await app.as.admin.call('product.archive', { product_id })).toMatchObject({ refusal });
    expect(await app.as.admin.refused('product.archive', { product_id })).toMatchObject(refusal);
    const live = await newProduct();
    const session = await buildBrowserSession(app.build, { org_id, product_id: live, state: 'running' });
    expect(await app.as.admin.refused('product.archive', { product_id: live })).toMatchObject({
      reason: 'state',
      next: { text: expect.stringContaining(session.id), operation: 'browser.session_close' },
    });
    expect(await stateOf('products', live)).toBe('planned');
  });

  test('is refused at the limit of the plan, which an archived product does not count against', async () => {
    const product_id = await newProduct({ state: 'archived' });
    const { rows } = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      sql<{ n: string }>`select count(*) as n from products where org_id = ${org_id}
        and state <> 'archived'`.execute(trx),
    );
    const limit = await app.build.row('plan_limits', {
      org_id,
      source: 'own',
      key: 'products',
      value: rows[0]?.n ?? '0',
    } as never);
    expect(await app.as.admin.refused('product.restore', { product_id })).toMatchObject({ reason: 'limit' });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .deleteFrom('plan_limits')
        .where('id', '=', (limit as { id: string }).id)
        .execute(),
    );
    expect(await app.as.admin.ok('product.restore', { product_id })).toMatchObject({ state: 'planned' });
  });
});
