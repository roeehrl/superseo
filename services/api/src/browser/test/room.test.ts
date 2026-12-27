/**
 * Where a session finds no place, loses it, or outlives its row: the room of a broker, a runner that is there and
 * gets no work, the task of a session that failed, and the visits that keep a sign-in alive. Chapter 04 section 7.1
 * and chapter 21 sections 14 and 14.1.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  buildOpenWeb,
  buildSignedIn,
  change,
  type SignedIn,
  site,
  switchOff,
  switchOn,
} from '../../../test/routes/main/browser/world.ts';
import { queueKeepAlive } from '../../domain/browser/keep-alive.ts';
import { browserAlarms, browserSignalsOf, joinBrowserSignals } from '../../domain/browser/signals.ts';
import { codonic } from '../../testing.ts';
import { inOrg } from '../parts.ts';
import { cloudOf, createLiveApp, endAll, type LiveApp, runnerOf, signedInAt } from './world.ts';

const org_id = codonic.id;
const minute = 60_000;
const hour = 60 * minute;
let live: LiveApp;
beforeAll(async () => {
  live = await createLiveApp();
});
afterAll(() => live.close());
afterEach(async () => {
  await switchOff(live.app, 'cloud_signed_in');
  await endAll(live);
  await live.stopBrokers();
});

const session = (id: string) => live.app.find('browser_sessions', id);
const inState = (id: string, state: string) =>
  live.until(async () => (await session(id))?.state === state, `The session is not ${state}`);
const waitsFor = (id: string, what: string) =>
  live.until(async () => (await session(id))?.waits_for === what, `The session does not wait for ${what}`);
async function open(input: { task_id: string; account_id?: string }) {
  const { id } = await live.app.as.member.ok('browser.session_open', input);
  await live.port.wake(org_id);
  return id;
}
const openWeb = async () => open({ task_id: (await buildOpenWeb(live.app, { state: 'finished' })).task.id });
const openFor = ({ task, account }: SignedIn) => open({ task_id: task.id, account_id: account.id });
const ago = (ms: number) => new Date(live.app.clock.now().getTime() - ms);
const from = (ms: number) => ago(-ms);

describe('the room of a broker', () => {
  it('is asked for before a session starts, and without it the session stays in its queue', async () => {
    const cloud = await cloudOf(live);
    let has_room = false;
    cloud.on('session_room', () => ({ has_room, sessions_most: 2, is_draining: false }));
    const id = await openWeb();
    await waitsFor(id, 'cloud_slot');
    expect(await session(id)).toMatchObject({ state: 'queued', place: null, starting_at: null });
    expect(cloud.askedFor('session_open')).toEqual([]);
    has_room = true;
    await live.port.wake(org_id);
    await inState(id, 'running');
  });

  it('is the number that the broker itself says, in the cloud and on a runner', async () => {
    const cloud = await cloudOf(live);
    cloud.settings.sessions_most = 1;
    await live.passUntil(async () => (await live.port.brokers.find('cloud'))?.sessions_most === 1, minute);
    const first = await openWeb();
    await inState(first, 'running');
    const asked = cloud.askedFor('session_room').length;
    // The opening knows it as well.
    const { task } = await buildOpenWeb(live.app, { state: 'finished' });
    const second = await live.app.as.member.ok('browser.session_open', { task_id: task.id });
    expect(second).toMatchObject({ waits_for: 'cloud_slot' });
    await live.port.wake(org_id);
    await live.pass(6_000);
    expect(await session(second.id)).toMatchObject({ state: 'queued', waits_for: 'cloud_slot' });
    // It was counted here, so nobody had to be asked.
    expect(cloud.askedFor('session_room')).toHaveLength(asked);

    const { id: runner_id, machine } = await runnerOf(live, 'One place');
    machine.settings.sessions_most = 1;
    await live.passUntil(
      async () => (await live.port.brokers.find(`runner:${runner_id}`))?.sessions_most === 1,
      minute,
    );
    const [one, two] = [await buildSignedIn(live.app), await buildSignedIn(live.app)];
    await signedInAt(live, one.account.id, runner_id);
    await signedInAt(live, two.account.id, runner_id);
    await inState(await openFor(one), 'running');
    const late = await openFor(two);
    await waitsFor(late, 'runner');
    expect(machine.askedFor('session_open')).toHaveLength(1);
  });

  it('is none on a machine that is told to stop', async () => {
    const signedIn = await buildSignedIn(live.app);
    const { id: runner_id, machine } = await runnerOf(live, 'Stops soon');
    await signedInAt(live, signedIn.account.id, runner_id);
    machine.settings.is_draining = true;
    // Asked before a beat has said it, the machine says it itself.
    const id = await openFor(signedIn);
    await waitsFor(id, 'runner');
    expect(await session(id)).toMatchObject({ state: 'queued' });
    expect(machine.askedFor('session_open')).toEqual([]);
    machine.settings.is_draining = false;
    await live.passUntil(async () => (await session(id))?.state === 'running', minute);
  });
});

it('closes a browser that is still there though its session is over', async () => {
  const cloud = await cloudOf(live);
  const id = await openWeb();
  await inState(id, 'running');
  await endAll(live);
  await live.passUntil(() => cloud.askedFor('session_close').length > 0, minute);
  expect(cloud.askedFor('session_close')).toMatchObject([{ session_id: id, why: 'over' }]);
  await live.until(() => cloud.sessions.size === 0);
});

it('closes a browser that comes up after its session failed, as soon as it says so', async () => {
  const { id: runner_id, machine } = await runnerOf(live, 'Paused while it starts');
  const signedIn = await buildSignedIn(live.app);
  await signedInAt(live, signedIn.account.id, runner_id);
  machine.settings.comes_up = false;
  const id = await openFor(signedIn);
  await live.until(() => machine.sessions.has(id), 'The machine was not asked');
  expect(await session(id)).toMatchObject({ state: 'starting' });
  await live.app.as.member.ok('account.pause', { account_id: signedIn.account.id });
  await inState(id, 'failed');
  expect(machine.askedFor('session_close')).toEqual([]);
  // The clock stands still, so no beat names it: its own report is what closes it.
  await expect(machine.report('session_running', { session_id: id })).rejects.toThrow('it is over');
  await live.until(() => machine.sessions.size === 0, 'The browser stayed');
  expect(machine.askedFor('session_close')).toMatchObject([{ session_id: id, why: 'over' }]);
  expect(await session(id)).toMatchObject({ state: 'failed' });
});

it('takes a runner that is there and gets no work for one that is away, from the time it was refused', async () => {
  await switchOn(live.app, 'cloud_signed_in');
  await cloudOf(live);
  const signedIn = await buildSignedIn(live.app);
  await change(live.app, 'accounts', signedIn.account.id, { runs_on: 'runner_first' });
  const { id: runner_id, machine } = await runnerOf(live, 'Refused');
  await signedInAt(live, signedIn.account.id, runner_id);
  const second = await signedInAt(live, signedIn.account.id, null);
  const refused_at = live.app.clock.now();
  await change(live.app, 'runners', runner_id, { refused_at, refused_reason: 'Its release was withdrawn' });
  const id = await openFor(signedIn);
  await waitsFor(id, 'runner');
  expect(await session(id)).toMatchObject({ state: 'queued', runner_offline_since: refused_at });
  await live.passUntil(async () => (await session(id))?.state === 'running', 6 * minute);
  expect(await session(id)).toMatchObject({
    place: 'cloud',
    profile_id: second.id,
    runner_offline_since: refused_at,
  });
  expect(machine.isUp).toBe(true);
  expect(machine.askedFor('session_open')).toEqual([]);
  // The opening says the same as the placing does.
  await endAll(live);
  const next = await live.app.as.member.ok('browser.session_open', {
    task_id: signedIn.task.id,
    account_id: signedIn.account.id,
  });
  expect(next).toMatchObject({ runner_offline_since: refused_at.toISOString() });
  expect(next.waits_for).not.toBe('runner');
});

describe('the task of a session that failed', () => {
  const reasons = ['place_lost', 'crashed', 'browser_not_started'] as const;
  it.each(reasons)('is tried again on the same day: %s', async (reason) => {
    const cloud = await cloudOf(live);
    const { task } = await buildOpenWeb(live.app, { state: 'finished' });
    if (reason === 'browser_not_started') cloud.settings.comes_up = false;
    const id = await open({ task_id: task.id });
    await live.until(() => cloud.sessions.has(id));
    if (reason === 'crashed') {
      await inState(id, 'running');
      await cloud.crash(id);
    } else if (reason === 'place_lost') {
      await inState(id, 'running');
      cloud.drop({ stays_away: true });
      await live.passUntil(async () => (await session(id))?.state === 'failed', 2 * minute);
    } else await live.passUntil(async () => (await session(id))?.state === 'failed', 5 * minute);
    expect(await session(id)).toMatchObject({ state: 'failed', end_reason: reason });
    const after = await live.app.find('tasks', task.id);
    expect(after).toMatchObject({ state: 'scheduled', handoff_tries: 1 });
    expect(String(after?.due_date).slice(0, 10)).toBe(live.app.clock.now().toISOString().slice(0, 10));
    const told = (await live.app.events()).filter(({ record_id }) => record_id === task.id);
    expect(told.map(({ name }) => name)).toContain('task.retried');
    expect(told.map(({ name }) => name)).not.toContain('task.needs_person');
  });

  it('waits for a person after three tries, and a task that waits for a yes goes on waiting', async () => {
    const cloud = await cloudOf(live);
    const { task } = await buildOpenWeb(live.app, { state: 'finished' });
    await change(live.app, 'tasks', task.id, { handoff_tries: 3 });
    const id = await open({ task_id: task.id });
    await inState(id, 'running');
    await cloud.crash(id);
    expect(await live.app.find('tasks', task.id)).toMatchObject({
      state: 'needs_person',
      queue_group: 'unblock',
      handoff_tries: 3,
    });

    const { task: asked } = await buildOpenWeb(live.app, { state: 'finished' });
    const other = await open({ task_id: asked.id });
    await inState(other, 'running');
    await change(live.app, 'tasks', asked.id, { state: 'needs_person', queue_group: 'approve' });
    await cloud.crash(other);
    expect(await live.app.find('tasks', asked.id)).toMatchObject({
      state: 'needs_person',
      queue_group: 'approve',
      handoff_tries: 0,
    });
  });
});

describe('a visit that keeps a sign-in alive', () => {
  const visit = (account_id: string) =>
    inOrg({ api: live.app.main.api }, org_id, (call) =>
      queueKeepAlive(
        { call, machines: live.app.main.api.ports.machines, platform_hosts: live.port.platform_hosts },
        account_id,
      ),
    );
  /** Signed in on a runner and in the cloud, and the sign-in of the cloud ends in two days. */
  async function due() {
    await switchOn(live.app, 'cloud_signed_in');
    const cloud = await cloudOf(live);
    const { account } = await buildSignedIn(live.app);
    const { id: runner_id, machine } = await runnerOf(live, `Beside ${account.id.slice(0, 8)}`);
    await signedInAt(live, account.id, runner_id);
    const profile = await signedInAt(live, account.id, null);
    await change(live.app, 'browser_profiles', profile.id, {
      sign_in_ends_at: from(48 * hour),
      keep_alive_due_at: ago(minute),
    });
    return { cloud, machine, account, profile };
  }

  it('is queued once, runs in the place of that sign-in, and says when it was there', async () => {
    const { cloud, machine, account, profile } = await due();
    const [id = '', ...others] = await visit(account.id);
    expect(others).toEqual([]);
    expect(await visit(account.id)).toEqual([]);
    await change(live.app, 'browser_profiles', profile.id, { keep_alive_due_at: ago(minute) });
    // Its time has come once more, and the first one is not over.
    expect(await visit(account.id)).toEqual([]);
    expect(await session(id)).toMatchObject({
      kind: 'keep_alive',
      state: 'queued',
      profile_id: profile.id,
      allow_list: [site],
      opened_by: null,
    });
    expect((await live.app.events()).filter(({ record_id }) => record_id === id)).toHaveLength(1);
    await live.port.wake(org_id);
    await inState(id, 'running');
    expect(await session(id)).toMatchObject({ place: 'cloud', runner_id: null });
    expect(machine.askedFor('session_open')).toEqual([]);
    await cloud.report('ending', { session_id: id, why: 'goal_met', detail: '' });
    await inState(id, 'finished');
    expect(await live.app.find('browser_profiles', profile.id)).toMatchObject({
      state: 'ready',
      kept_alive_at: live.app.clock.now(),
    });
  });

  it('ends at a check of the site, which says nothing about the sign-in, and comes again later', async () => {
    const { cloud, account, profile } = await due();
    const [id = ''] = await visit(account.id);
    await live.port.wake(org_id);
    await inState(id, 'running');
    await change(live.app, 'browser_profiles', profile.id, { keep_alive_due_at: ago(minute) });
    await cloud.report('ending', { session_id: id, why: 'challenge', detail: 'The site shows a puzzle' });
    await inState(id, 'stopped');
    expect(await session(id)).toMatchObject({
      end_reason: 'no_progress',
      end_detail: 'The site shows a puzzle',
      challenge_count: 1,
    });
    const after = await live.app.find('browser_profiles', profile.id);
    expect(after).toMatchObject({ state: 'ready', kept_alive_at: null });
    // Before it ends, and not at the next sweep.
    expect(after?.keep_alive_due_at).toEqual(from(24 * hour));
  });

  it('is made for nobody who paused the account', async () => {
    const { account } = await due();
    await change(live.app, 'accounts', account.id, { paused_at: live.app.clock.now() });
    expect(await visit(account.id)).toEqual([]);
  });
});

it('counts what waits, what got stuck and where sites ask for a person', async () => {
  const count = () =>
    inOrg({ api: live.app.main.api }, org_id, async (call) =>
      joinBrowserSignals([await browserSignalsOf(call)]),
    );
  // What the tests before this one left is out of the day.
  await live.app.clock.advance(25 * hour);
  expect(await count()).toEqual({ cloud_waits_since: null, no_progress_in_hour: 0, challenges: [] });
  const now = live.app.clock.now();
  const ended = {
    state: 'stopped',
    place: 'cloud',
    end_reason: 'no_progress',
    ends_as: 'stopped',
    starting_at: ago(20 * minute),
    closing_at: ago(10 * minute),
    ended_at: ago(9 * minute),
  };
  for (const more of [{}, { challenge_count: 2 }, {}]) await buildOpenWeb(live.app, { ...ended, ...more });
  // One of before this hour.
  await buildOpenWeb(live.app, { ...ended, closing_at: ago(2 * hour), ended_at: ago(2 * hour) });
  await buildOpenWeb(live.app, {
    state: 'queued',
    place: null,
    waits_for: 'cloud_slot',
    queued_at: ago(3 * hour),
  });
  const signals = await count();
  expect(signals).toEqual({
    cloud_waits_since: ago(3 * hour),
    no_progress_in_hour: 3,
    challenges: [{ site, place: 'cloud', sessions: 4, challenged: 1 }],
  });
  expect(browserAlarms(signals, now)).toEqual([
    { signal: 'cloud_slots', level: 'pages', site: null, place: null },
    { signal: 'no_progress', level: 'warns', site: null, place: null },
  ]);
  const other = { ...signals, cloud_waits_since: ago(40 * minute), no_progress_in_hour: 0 };
  const both = joinBrowserSignals([
    signals,
    { ...other, challenges: [{ site, place: 'cloud', sessions: 2, challenged: 2 }] },
  ]);
  expect(both.challenges).toEqual([{ site, place: 'cloud', sessions: 6, challenged: 3 }]);
  expect(browserAlarms({ ...other, challenges: both.challenges }, now)).toEqual([
    { signal: 'cloud_slots', level: 'warns', site: null, place: null },
    { signal: 'challenges', level: 'warns', site, place: 'cloud' },
  ]);
});
