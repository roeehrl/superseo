/** The run of a session and what its steps cost, and the experiments that go by a console. Chapter 18b section 6.3. */
import { json } from '@superseo/db';
import { buildRun, buildRunContent } from '@superseo/testing/builders/knowledge_agents';
import { buildAccount, buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildOpenWeb, change, switchOff, switchOn } from '../../../test/routes/main/browser/world.ts';
import { type StoreWorld, storeWorld } from '../../../test/routes/main/store/world.ts';
import { codonic } from '../../testing.ts';
import { cloudOf, createLiveApp, endAll, type LiveApp, signedInAt } from './world.ts';

const org_id = codonic.id;
const job = { kind: 'job', app: 'app' } as const;
let live: LiveApp;
beforeAll(async () => {
  live = await createLiveApp();
});
afterAll(() => live.close());
afterEach(async () => {
  await endAll(live);
  await live.stopBrokers();
});

const session = (id: string) => live.app.find('browser_sessions', id);
const inState = (id: string, state: string) =>
  live.until(async () => (await session(id))?.state === state, `The session is not ${state}`);

describe('the run of a session', () => {
  async function opened() {
    const cloud = await cloudOf(live);
    const { task, product } = await buildOpenWeb(live.app, { state: 'finished' });
    const { id } = await live.app.as.member.ok('browser.session_open', { task_id: task.id });
    await live.port.wake(org_id);
    await inState(id, 'running');
    /** An Operator that was given this session. */
    const operator = async (values: object = {}) => {
      const run = await buildRun(live.app.build, {
        org_id,
        product_id: product.id,
        agent_type: 'operator',
        state: 'running',
        created_at: live.app.clock.now(),
        ...values,
      });
      const content = json({ request: { agent: { type: 'operator' }, brief: { session_id: id } } });
      await buildRunContent(live.app.build, { org_id, run_id: run.id, content: content as never });
      return run;
    };
    return { cloud, id, operator };
  }

  it('is the newest that was given it, and no replay of one', async () => {
    const { id, operator } = await opened();
    expect(await session(id)).toMatchObject({ run_id: null });
    const first = await operator();
    await live.port.wake(org_id);
    await live.until(async () => (await session(id))?.run_id === first.id);
    await live.app.clock.advance(1_000);
    const second = await operator({ source_kind: 'retry', source_run_id: first.id });
    await live.app.clock.advance(1_000);
    await operator({ source_kind: 'replay', source_run_id: first.id });
    await live.port.wake(org_id);
    await live.until(async () => (await session(id))?.run_id === second.id);
    await live.pass(6_000);
    expect(await session(id)).toMatchObject({ run_id: second.id });
    expect(await live.app.as.member.ok('browser.session_get', { session_id: id })).toMatchObject({
      run_id: second.id,
    });
  });

  it('gives each step what was spent to ask for it, and the session what was spent so far', async () => {
    const { cloud, id, operator } = await opened();
    const run = await operator();
    const spends = (spent_micros: number) =>
      live.app.owner.transaction(job, (trx) =>
        trx.updateTable('runs').set({ spent_micros }).where('id', '=', run.id).execute(),
      );
    const costs = async () => {
      const { actions, cost_micros } = await live.app.as.member.ok('browser.session_get', { session_id: id });
      return { steps: actions.map((line) => line.cost_micros), session: cost_micros };
    };
    const isNow = (steps: number[], all: number) =>
      live.until(async () => JSON.stringify(await costs()) === JSON.stringify({ steps, session: all }));
    // What the broker does by itself costs nothing.
    await cloud.step(id, { n: 1, what: 'open', by: 'broker' });
    await spends(4_000);
    await cloud.step(id, { n: 2, what: 'open' });
    await isNow([0, 4_000], 4_000);
    // A write is one thought and several lines.
    await spends(9_000);
    await cloud.step(id, { n: 3, what: 'type' });
    await isNow([0, 4_000, 5_000], 9_000);
    await cloud.step(id, { n: 4, what: 'press', outcome: 'failed' });
    // The line is told once more, when its end is known.
    await cloud.step(id, { n: 3, what: 'type' });
    await cloud.step(id, { n: 4, what: 'press' });
    await isNow([0, 4_000, 5_000, 0], 9_000);
    // To close it was one more thought.
    await spends(10_500);
    await live.app.as.member.ok('browser.session_close', { session_id: id });
    await live.port.wake(org_id);
    await inState(id, 'stopped');
    expect(await costs()).toEqual({ steps: [0, 4_000, 5_000, 0], session: 10_500 });
  });
});

describe('an experiment in the console of a store', () => {
  const host = 'play.example';
  const address = `https://${host}/console/experiments`;
  let stores: StoreWorld;
  let play: string;
  beforeAll(async () => {
    stores = storeWorld(live.app);
    const rule = json({ may_write: true, search_fields: [] });
    const venue = { network: 'google_play', name: 'Google Play', hosts: [host], url: `https://${host}/` };
    play = (await buildVenue(live.app.build, { ...venue, browser_rule: rule as never })).id;
  });

  afterEach(() => switchOff(live.app, 'cloud_signed_in'));
  /** An account that is signed in to the console, in the cloud. */
  async function signedIn() {
    await switchOff(live.app, 'cloud_signed_in');
    await switchOn(live.app, 'cloud_signed_in');
    const account = await buildAccount(live.app.build, { org_id, venue_id: play, runs_on: 'cloud_only' });
    await signedInAt(live, account.id, null);
    accounts.push(account.id);
    return account;
  }
  /** The listing takes the first account that is signed in, so each test has one of its own. */
  const accounts: string[] = [];
  afterEach(async () => {
    const removed_at = live.app.clock.now();
    for (const id of accounts.splice(0)) await change(live.app, 'accounts', id, { removed_at });
  });

  async function carried(name: 'store.experiment_start' | 'store.experiment_stop', id: string) {
    const { approval_id, answer } = await stores.released(name, id);
    expect(answer).toMatchObject({ status: 'ok' });
    const opened = await live.app.as.member.ok('browser.session_open', { approval_id });
    expect(opened).toMatchObject({ kind: 'signed_in', approval_id, allow_list: [host] });
    await live.port.wake(org_id);
    await inState(opened.id, 'running');
    const act = (more: object) =>
      live.app.as.member.ok('browser.act', {
        session_id: opened.id,
        address,
        fields: [],
        control: null,
        ...more,
      });
    return { approval_id, act };
  }
  const placements = (approval_id: string) =>
    live.app.owner.transaction(job, (trx) =>
      trx.selectFrom('placements').select('id').where('approval_id', '=', approval_id).execute(),
    );

  it('is started with what was approved, once, and is no post', async () => {
    const cloud = await cloudOf(live);
    await signedIn();
    const made = await stores.withText(await stores.listed(), 'Draw with any pen');
    const { approval_id, act } = await carried('store.experiment_start', made.id);
    const fields = [
      { name: 'Short description', value: 'Draw with any pen' },
      { name: 'Audience', value: '50%' },
    ];
    const done = await act({ fields, control: 'Start experiment' });
    expect(done).toMatchObject({ state: 'done', approval_id, placement_id: null });
    expect(cloud.askedFor('act')).toMatchObject([{ once: approval_id, fields, control: 'Start experiment' }]);
    expect(await live.app.find('approvals', approval_id)).toMatchObject({ state: 'used' });
    expect(await placements(approval_id)).toEqual([]);
    // The same again is the same one.
    expect(await act({ fields, control: 'Start experiment' })).toMatchObject({ state: 'done' });
    expect(cloud.askedFor('act')).toHaveLength(1);
  });

  it.each([
    ['another share', [{ name: 'Audience', value: '90%' }]],
    ['no variant', [{ name: 'Audience', value: '50%' }]],
  ])('goes to a person with %s', async (_, fields) => {
    const cloud = await cloudOf(live);
    await signedIn();
    const made = await stores.withText(await stores.listed(), 'Draw with any pen');
    const { approval_id, act } = await carried('store.experiment_start', made.id);
    expect(await act({ fields, control: 'Start experiment' })).toMatchObject({ state: 'handoff' });
    expect(cloud.askedFor('act')).toEqual([]);
    expect(await live.app.find('approvals', approval_id)).toMatchObject({ state: 'approved' });
  });

  it('is stopped by the control that stops it, and by no other', async () => {
    const cloud = await cloudOf(live);
    await signedIn();
    const running = async () => (await stores.stored('running', { started_at: live.app.clock.now() })).id;
    const first = await carried('store.experiment_stop', await running());
    expect(await first.act({ control: 'Stop experiment' })).toMatchObject({
      state: 'done',
      placement_id: null,
    });
    expect(await live.app.find('approvals', first.approval_id)).toMatchObject({ state: 'used' });
    await endAll(live);
    const second = await carried('store.experiment_stop', await running());
    expect(await second.act({ control: 'Apply the variant' })).toMatchObject({ state: 'handoff' });
    expect(cloud.askedFor('act')).toHaveLength(1);
  });
});
