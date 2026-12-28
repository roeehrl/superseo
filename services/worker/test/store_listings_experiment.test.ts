/** `store.experiment_follow`: an experiment from Apple's review to its end, and what waits for it. Chapter 11 section 5.3. */
import { ConnectorError } from '@superseo/connectors';
import { buildFile } from '@superseo/testing/builders/mcp_events_platform';
import { buildTask } from '@superseo/testing/builders/plans';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { nameAtStore } from '../src/approved_sends_jobs/index.ts';
import { disturbedSubject } from '../src/store_listings_jobs/changes.ts';
import { hour, org_id } from './approved_sends/world.ts';
import { createWorld, type World } from './store_listings/world.ts';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
const kind = 'store.experiment_follow';
const day = 24 * hour;
let world: World;
let app: World['app'];
beforeAll(async () => {
  world = await createWorld();
  ({ app } = world);
});
afterAll(() => world.close());
beforeEach(() => world.reset());

/** A picture whose bytes are there. */
async function shot(of: Parameters<World['stores']['shot']>[0]) {
  const r2_key = `org/${org_id}/assets/${app.build.next()}`;
  await app.fakes.files.files.put({ key: r2_key, body: Buffer.from('a picture'), content_type: 'image/png' });
  const file = await buildFile(app.build, {
    org_id,
    kind: 'upload',
    name: 'shot.png',
    state: 'ready',
    ready_at: app.build.at(),
    size_bytes: 9,
    content_type: 'image/png',
    r2_key,
  });
  return (await world.stores.shot(of, { file_id: file.id, video_url: null, width_px: 1290, height_px: 2796 }))
    .id;
}
/** Asked for, approved and with Apple for its review. */
async function inReview() {
  const of = await world.stores.listed('app_store', { connected: true });
  await world.query(sql`update product_sources set store_item_id = ${String(app.build.next() + 9000)}
    where id = ${of.source_id}`);
  const made = await world.stores.planned(of, { variant: { asset_ids: [await shot(of), await shot(of)] } });
  const { approval_id } = await world.stores.released('store.experiment_start', made.id);
  await world.stores.patch('store_experiments', made.id, {
    state: 'in_review',
    start_approval_id: approval_id,
  });
  await world.stores.patch('approvals', approval_id, { state: 'used', used_at: app.clock.now() });
  const { payload } = (await world.approval(approval_id)) as { payload: Parameters<typeof nameAtStore>[0] };
  const said = (state: string, more: object = {}) => ({
    experiments: {
      experiments: [
        { id: 'exp-0', name: 'Another', state: 'COMPLETED', started_at: null },
        {
          id: 'exp-9',
          name: nameAtStore(payload),
          state,
          started_at: null,
          ended_at: null,
          treatments: [],
          ...more,
        },
      ],
    },
  });
  return { ...of, id: made.id, approval_id, said, payload: { org_id, experiment_id: made.id } };
}
const row = async (id: string) => (await app.find('store_experiments', id)) as Record<string, unknown>;
const change = (of: { product_id: string }, venue_id: string, more: object = {}) =>
  buildTask(app.build, {
    org_id,
    product_id: of.product_id,
    venue_id,
    kind: 'stores.listing_change',
    engine: 'stores',
    language: 'en-US',
    state: 'scheduled',
    ...more,
  });

describe('an experiment in review', () => {
  test('is started once Apple has approved it, and once alone', async () => {
    const one = await inReview();
    const started_at = app.clock.now().toISOString();
    const calls = world.script('app_store_connect', {
      ...one.said('ACCEPTED'),
      start_experiment: { experiment_id: 'exp-9', state: 'APPROVED', started_at, ended_at: null },
    });
    // Its event has it looked at once more, and it runs by then.
    expect(await world.run(kind, one.payload)).toMatchObject([{ outcome: 'done' }, { outcome: 'done' }]);
    expect(calls).toMatchObject([
      { method: 'experiments' },
      { method: 'start_experiment', args: { experiment_id: 'exp-9' } },
      { method: 'experiments' },
    ]);
    expect(await row(one.id)).toMatchObject({
      state: 'running',
      started_at: new Date(started_at),
      read_after: '2027-01-26',
      result: null,
    });
    expect(await world.eventsOf(one.id)).toContain('experiment.started');
    world.script('app_store_connect', one.said('APPROVED', { started_at }));
    await world.run(kind, one.payload);
    expect((await world.eventsOf(one.id)).filter((name) => name === 'experiment.started')).toHaveLength(1);
  });

  test('runs from the moment that Apple gives, where it runs already', async () => {
    const one = await inReview();
    const started_at = new Date(app.clock.now().getTime() - 2 * day).toISOString();
    const calls = world.script('app_store_connect', one.said('APPROVED', { started_at }));
    await world.run(kind, one.payload);
    expect(calls.map(({ method }) => method)).not.toContain('start_experiment');
    expect(await row(one.id)).toMatchObject({ state: 'running', started_at: new Date(started_at) });
  });

  test('that Apple still reads stays as it is', async () => {
    const one = await inReview();
    world.script('app_store_connect', one.said('IN_REVIEW'));
    expect(await world.run(kind, one.payload)).toMatchObject([{ outcome: 'done' }]);
    expect(await row(one.id)).toMatchObject({ state: 'in_review' });
  });

  test('that Apple refused is planned again, with a task that says so', async () => {
    const one = await inReview();
    world.script('app_store_connect', one.said('REJECTED'));
    await world.run(kind, one.payload);
    await world.run(kind, one.payload);
    expect(await row(one.id)).toMatchObject({ state: 'planned', started_at: null });
    const tasks = (await world.stores.tasksOf(one.id)).filter(
      ({ kind: of }) => of === 'stores.listing_experiment',
    );
    expect(tasks).toMatchObject([{ state: 'needs_person', queue_group: 'unblock' }]);
    expect(tasks[0]?.reason).toContain('App Store Connect, under App Review');
  });

  test('is not started while the organization holds what leaves', async () => {
    const one = await inReview();
    const calls = world.script('app_store_connect', one.said('ACCEPTED'));
    await world.query(sql`update org_settings set outbound_paused = true, outbound_paused_at = ${app.clock.now()}
      where org_id = ${org_id}`);
    expect(await world.run(kind, one.payload)).toMatchObject([{ outcome: 'waits' }]);
    await world.query(sql`update org_settings set outbound_paused = false, outbound_paused_at = null
      where org_id = ${org_id}`);
    expect(calls.map(({ method }) => method)).toEqual(['experiments']);
    expect(await row(one.id)).toMatchObject({ state: 'in_review' });
  });

  test('whose start Apple refuses goes to a person', async () => {
    const one = await inReview();
    world.script('app_store_connect', {
      ...one.said('ACCEPTED'),
      start_experiment: new ConnectorError('invalid', 'The version is not live', {
        provider: 'app_store_connect',
      }),
    });
    await world.run(kind, one.payload);
    expect(await row(one.id)).toMatchObject({ state: 'in_review' });
    expect((await world.stores.tasksOf(one.id)).map(({ reason }) => reason).join()).toContain(
      'The version is not live',
    );
  });

  test.each([
    ['unavailable', 'tried_again'],
    ['connection_lost', 'failed'],
  ] as const)('of a store that says %s ends the run as %s', async (error, outcome) => {
    const one = await inReview();
    world.script('app_store_connect', {
      experiments: new ConnectorError(error, 'No', { provider: 'app_store_connect' }),
    });
    expect(await world.run(kind, one.payload)).toMatchObject([{ outcome }]);
    expect(await row(one.id)).toMatchObject({ state: 'in_review' });
  });
});

describe('an experiment that runs', () => {
  test('ends here when it ended at Apple, and is read on its day and not before', async () => {
    const one = await inReview();
    const started_at = app.clock.now().toISOString();
    world.script('app_store_connect', one.said('APPROVED', { started_at }));
    await world.run(kind, one.payload);
    app.clock.advance(3 * day);
    world.script('app_store_connect', one.said('STOPPED', { started_at }));
    await world.run(kind, one.payload);
    expect(await row(one.id)).toMatchObject({ state: 'ended', result: null });
    expect(await world.eventsOf(one.id)).toContain('experiment.ended');
    const reads = async () =>
      (await world.stores.tasksOf(one.id)).filter(({ kind: of }) => of === 'stores.experiment_read');
    expect(await reads()).toEqual([]);
    app.clock.advance(12 * day);
    await world.worker.work();
    expect(await reads()).toMatchObject([{ state: 'scheduled' }]);
    await world.run(kind, one.payload);
    expect(await reads()).toHaveLength(1);
  });

  test('that was disturbed asks for no winner when its result is read', async () => {
    const of = await world.listing('google_play');
    const { id } = await world.stores.stored('ended', { read_after: '2027-01-12', result: null }, of);
    await app.build.row('annotations', {
      org_id,
      product_id: of.product_id,
      kind: 'experiment_disturbed',
      subject: disturbedSubject(id),
      starts_on: '2027-01-08',
      source: 'collect.store_listing',
      note: 'The name changed outside the platform',
    });
    await world.run(kind, { org_id, experiment_id: id });
    const read = (await world.stores.tasksOf(id)).find((task) => task.kind === 'stores.experiment_read');
    expect(read?.reason).toContain('changed outside the platform on 2027-01-08');
    expect(read?.reason).toContain('its result is not used');
  });

  test('holds the other changes of its listing, and lets them go when it is over and judged', async () => {
    const of = await world.listing('google_play');
    const play = await world.venueOf('google_play');
    const experiment = await world.stores.stored('running', {}, of);
    const task = await change(of, play);
    const german = await change(of, play, { language: 'de-DE' });
    const elsewhere = await change(of, await world.venueOf('app_store'));
    const payload = { org_id, experiment_id: experiment.id };
    await world.emitted('task.created', { kind: 'task', id: task.id }, of.product_id);
    expect(await app.find('tasks', task.id)).toMatchObject({ state: 'held' });
    expect((await app.find('tasks', task.id))?.held_reason).toContain('No experiment runs');
    expect(await world.eventsOf(task.id)).toContain('task.held');
    for (const { id } of [german, elsewhere])
      expect(await app.find('tasks', id)).toMatchObject({ state: 'scheduled', gates: [] });

    await world.run(kind, payload);
    expect((await app.find('tasks', task.id))?.gates).toHaveLength(1);

    // It is over, and a change that was made since is still judged: 28 days.
    await world.stores.patch('store_experiments', experiment.id, {
      state: 'stopped',
      stopped_at: app.clock.now(),
    });
    const done = await change(of, play, { state: 'done', completed_at: app.clock.now() });
    await world.emitted('experiment.stopped', { kind: 'store_experiment', id: experiment.id }, of.product_id);
    expect(await app.find('tasks', task.id)).toMatchObject({ state: 'held' });
    expect(await world.worker.queued(kind)).toMatchObject([
      { run_at: new Date(app.clock.now().getTime() + day) },
    ]);
    await world.query(sql`update tasks set completed_at = ${new Date(app.clock.now().getTime() - 28 * day)}
      where id = ${done.id}`);
    app.clock.advance(day);
    await world.worker.work();
    expect(await app.find('tasks', task.id)).toMatchObject({ state: 'scheduled' });
    expect(await world.eventsOf(task.id)).toContain('task.released');
    expect(await world.worker.queued(kind)).toEqual([]);
  });

  test('that a person started by hand asks no store', async () => {
    const of = await world.listing('google_play');
    const { id } = await world.stores.stored('running', {}, of);
    const calls = world.script('google_play', {});
    expect(await world.run(kind, { org_id, experiment_id: id })).toMatchObject([{ outcome: 'done' }]);
    expect(calls).toEqual([]);
    expect(await row(id)).toMatchObject({ state: 'running' });
  });
});
