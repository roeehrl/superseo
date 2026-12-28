/**
 * Sessions over the wire: where one is placed, what a command brings back, and what happens when a machine
 * drops, crashes, is revoked or is switched off. Chapter 04 section 7, chapter 21 section 14, chapter 26
 * section 9.
 */
import { openBox } from '@superseo/browser-protocol';
import { buildTask } from '@superseo/testing/builders/plans';
import { buildAccount } from '@superseo/testing/builders/venue';
import { Redis } from 'ioredis';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  buildOpenWeb,
  buildSignedIn,
  change,
  type SignedIn,
  site,
  switchOff,
  switchOn,
} from '../../../test/routes/main/browser/world.ts';
import { createBrowserPort } from '../../domain/browser/port.ts';
import { codonic, tidewater } from '../../testing.ts';
import type { Parts } from '../../wiring/define.ts';
import { inOrg } from '../parts.ts';
import { cloudOf, createLiveApp, endAll, type LiveApp, runnerOf, signedInAt } from './world.ts';

const org_id = codonic.id;
let live: LiveApp;
beforeAll(async () => {
  live = await createLiveApp();
});
afterAll(() => live.close());
afterEach(async () => {
  await switchOff(live.app, 'cloud_signed_in');
  await switchOff(live.app, 'kill.browser');
  await switchOff(live.app, 'abuse.suspend');
  await endAll(live);
  await live.stopBrokers();
});

const session = (id: string) => live.app.find('browser_sessions', id);
const inState = (id: string, state: string) =>
  live.until(async () => (await session(id))?.state === state, `The session is not ${state}`);
const events = async (id: string) =>
  (await live.app.events()).filter(({ record_id }) => record_id === id).map(({ name }) => name);
const recordingOf = (id: string) =>
  live.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.selectFrom('recordings').selectAll().where('session_id', '=', id).executeTakeFirst(),
  );

async function open(input: { task_id: string; account_id?: string }) {
  const { id } = await live.app.as.member.ok('browser.session_open', input);
  await live.port.wake(org_id);
  return id;
}
const openFor = ({ task, account }: SignedIn) => open({ task_id: task.id, account_id: account.id });
/** A session of an account that runs on a runner. */
async function onRunner(label = 'Office') {
  const signedIn = await buildSignedIn(live.app);
  const { id: runner_id, machine } = await runnerOf(live, label);
  const profile = await signedInAt(live, signedIn.account.id, runner_id);
  const id = await openFor(signedIn);
  await inState(id, 'running');
  return { ...signedIn, runner_id, machine, profile, id };
}
const command = (id: string, name: string, args: Record<string, unknown>, orgId = org_id, port = live.port) =>
  inOrg({ api: live.app.main.api }, orgId, (call) =>
    port.command(call, { session_id: id, command: name, args }),
  );
const rules = { hosts: [site], platform_hosts: [], search_fields: [], reads_per_hour_most: null };
const read = (id: string) => command(id, 'read', { step: { kind: 'look' }, rules });
const write = (once: string) => ({
  once,
  address: `https://${site}/new`,
  fields: [{ name: 'Title', value: 'Pad 2 is out' }],
  control: 'Post',
  rules: { hosts: [site], platform_hosts: [], may_write: true },
});

describe('placing', () => {
  it('starts an open-web session in the cloud, with a pass that the broker accepts', async () => {
    const cloud = await cloudOf(live);
    const { task } = await buildOpenWeb(live.app, { state: 'finished' });
    const id = await open({ task_id: task.id });
    await inState(id, 'running');
    const row = await session(id);
    expect(row).toMatchObject({ place: 'cloud', runner_id: null, waits_for: null, profile_id: null });
    expect(row?.pass_id).toEqual(expect.any(String));
    await live.until(async () => (await session(id))?.pass_used_at !== null);
    const asked = cloud.askedFor('session_open').at(-1);
    expect(asked).toMatchObject({ session_id: id, org_id, kind: 'open_web', profile: null });
    expect(asked?.platform_hosts).toEqual([...live.port.platform_hosts]);
    expect(await recordingOf(id)).toMatchObject({
      id: asked?.recording_id,
      state: 'recording',
      place: 'cloud',
    });
    expect(await events(id)).toEqual(expect.arrayContaining(['session.starting', 'session.running']));
  });

  it('prefers the runner, and never gives a signed-in session to a runner of another organization', async () => {
    const theirs = await runnerOf(live, 'Ravi', live.app.other);
    await switchOn(live.app, 'cloud_signed_in');
    const cloud = await cloudOf(live);
    const { id, runner_id, machine, profile, account } = await onRunner('Ours');
    await signedInAt(live, account.id, null);
    expect(await session(id)).toMatchObject({ place: 'runner', runner_id, profile_id: profile.id });
    expect(machine.askedFor('session_open')).toMatchObject([
      { session_id: id, profile: { id: profile.id, exists: true, file: null }, sign_in: { vault: [] } },
    ]);
    expect(theirs.machine.askedFor('session_open')).toEqual([]);
    expect(cloud.askedFor('session_open')).toEqual([]);
  });

  it('waits five minutes for the runner, and then takes the cloud profile where that is allowed', async () => {
    const { app } = live;
    const signedIn = await buildSignedIn(app);
    const cloud = await cloudOf(live);
    const { id: runner_id, machine } = await runnerOf(live, 'Away');
    await signedInAt(live, signedIn.account.id, runner_id);
    const second = await signedInAt(live, signedIn.account.id, null);
    await switchOn(app, 'cloud_signed_in');
    machine.drop({ stays_away: true });
    await live.passUntil(async () => (await app.find('runners', runner_id))?.online_since === null);

    const id = await openFor(signedIn);
    await live.until(async () => (await session(id))?.runner_offline_since != null);
    expect(await session(id)).toMatchObject({ state: 'queued', waits_for: 'runner' });
    await live.pass(4 * 60_000);
    expect(await session(id)).toMatchObject({ state: 'queued', waits_for: 'runner' });
    await live.passUntil(async () => (await session(id))?.state === 'running', 2 * 60_000);
    expect(await session(id)).toMatchObject({ place: 'cloud', profile_id: second.id });
    const { profile } = cloud.askedFor('session_open').at(-1) ?? {};
    const what = { purpose: 'profile_key', id: second.id } as const;
    const key = openBox([live.cloud.sealing.private_key], profile?.file?.sealed_key ?? '', what);
    expect(key).toEqual(Buffer.alloc(32, 3));
  });

  it('keeps a session of an account that runs on its runner alone waiting', async () => {
    const signedIn = await buildSignedIn(live.app);
    await change(live.app, 'accounts', signedIn.account.id, { runs_on: 'runner_only' });
    await cloudOf(live);
    await switchOn(live.app, 'cloud_signed_in');
    await signedInAt(live, signedIn.account.id, null);
    const { id: runner_id, machine } = await runnerOf(live, 'Alone');
    await signedInAt(live, signedIn.account.id, runner_id);
    machine.drop({ stays_away: true });
    await live.pass(45_000);
    const id = await openFor(signedIn);
    await live.pass(6 * 60_000);
    expect(await session(id)).toMatchObject({ state: 'queued', waits_for: 'runner' });
  });

  it('has two places in the cloud, and one session for an account', async () => {
    await cloudOf(live);
    const ids: string[] = [];
    for (let count = 0; count < 3; count += 1) {
      const { task } = await buildOpenWeb(live.app, { state: 'finished' });
      ids.push(await open({ task_id: task.id }));
    }
    const [first = '', second = '', third = ''] = ids;
    await inState(first, 'running');
    await inState(second, 'running');
    await live.until(async () => (await session(third))?.waits_for === 'cloud_slot');
    await live.app.as.member.ok('browser.session_close', { session_id: first });
    await live.port.wake(org_id);
    await inState(third, 'running');

    const { account, venue, product, id: now, runner_id } = await onRunner('One at a time');
    const task = await buildTask(live.app.build, {
      org_id,
      product_id: product.id,
      venue_id: venue.id,
      account_id: account.id,
      kind: 'communities.community_post',
      state: 'preparing',
      route: 'browser',
    });
    const next = await open({ task_id: task.id, account_id: account.id });
    await live.pass(6_000);
    expect(await session(next)).toMatchObject({ state: 'queued', waits_for: 'account' });
    await live.app.as.member.ok('browser.session_close', { session_id: now });
    await live.port.wake(org_id);
    await inState(next, 'running');
    expect(await session(next)).toMatchObject({ account_id: account.id, runner_id });
  });

  it('fails a session whose browser does not come up, and frees the place', async () => {
    const cloud = await cloudOf(live);
    const { task } = await buildOpenWeb(live.app, { state: 'finished' });
    cloud.on('session_open', ({ session_id }) => {
      void cloud.report('session_failed', {
        session_id,
        reason: 'browser_not_started',
        detail: 'No memory left',
        cookies_changed: false,
      });
      return {};
    });
    const id = await open({ task_id: task.id });
    await inState(id, 'failed');
    expect(await session(id)).toMatchObject({
      end_reason: 'browser_not_started',
      end_detail: 'No memory left',
    });
    expect(await recordingOf(id)).toMatchObject({ state: 'lost' });
  });
});

describe('commands', () => {
  it('goes to the broker and back, also from a process that holds no socket', async () => {
    const { id, machine } = await onRunner('Commands');
    expect(await read(id)).toMatchObject({ title: 'An empty page', step: 1 });
    expect(machine.askedFor('read')).toMatchObject([{ session_id: id }]);

    const { redis } = live.app.main.api;
    const other = new Redis('redis://127.0.0.1:6379/0', { keyPrefix: redis.options.keyPrefix });
    const elsewhere = createBrowserPort({ ...live.app.main.api, redis: other } as unknown as Parts);
    try {
      const step = { step: { kind: 'look' }, rules };
      expect(await command(id, 'read', step, org_id, elsewhere)).toMatchObject({ step: 2 });
    } finally {
      other.disconnect();
    }
    await expect(command(id, 'read', { step: { kind: 'look' }, rules }, tidewater.id)).rejects.toMatchObject({
      refusal: { reason: 'not_found' },
    });
  });

  it('keeps the steps in the log, and never does a write twice', async () => {
    const { id, machine } = await onRunner('Writes');
    const first = await command(id, 'act', write('key-1'));
    expect(first).toEqual({ outcome: 'done', url: `https://${site}/new#written`, step: 1 });
    expect(await command(id, 'act', write('key-1'))).toEqual(first);
    // The second was answered from the log: the broker was asked once.
    expect(machine.askedFor('act')).toHaveLength(1);
    await live.until(async () => (await session(id))?.step_count === 1);
    const log = (await recordingOf(id))?.action_log;
    expect(log).toMatchObject([{ n: 1, what: 'press', once: 'key-1', outcome: 'done', by: 'agent' }]);

    // Its end was never learned: nobody presses again, and a person looks.
    await machine.step(id, { n: 2, what: 'press', once: 'key-2', outcome: 'failed', reason: 'unknown' });
    expect(await command(id, 'act', write('key-2'))).toMatchObject({
      outcome: 'hand_off',
      reason: 'outside_payload',
    });
    expect(machine.askedFor('act')).toHaveLength(1);
  });

  it('survives a drop of ten seconds, and does the step once', async () => {
    const { id, machine } = await onRunner('Drops');
    let let_go = () => {};
    const held = new Promise<void>((resolve) => {
      let_go = resolve;
    });
    let times = 0;
    machine.on('read', async () => {
      times += 1;
      await held;
      return {
        url: 'https://forum.example/',
        title: 'After the drop',
        tree: '',
        element_count: 0,
        is_cut: false,
        tabs: 1,
        wall: null,
        step: 1,
      };
    });
    const answer = read(id);
    await live.until(() => times === 1);
    machine.drop({ stays_away: true });
    await live.pass(5_000);
    machine.restore();
    await live.passUntil(() => machine.isUp, 20_000);
    let_go();
    expect(await answer).toMatchObject({ title: 'After the drop' });
    expect(times).toBe(1);
    expect(await session(id)).toMatchObject({ state: 'running' });
  });

  it('refuses in words when the broker refuses, does not answer, or is gone', async () => {
    const { id, machine } = await onRunner('Refusals');
    const { FaultError } = await import('@superseo/browser-protocol');
    machine.on('read', () => {
      throw new FaultError('blocked', 'https://elsewhere.example is not on the list');
    });
    await expect(read(id)).rejects.toMatchObject({ refusal: { reason: 'guardrail' } });
    const later = new Date(live.app.clock.now().getTime() + 60_000);
    machine.on('read', () => {
      throw new FaultError('limit', 'The place was read enough for this hour', later);
    });
    await expect(read(id)).rejects.toMatchObject({
      refusal: { reason: 'limit', next: { retry_at: later.toISOString() } },
    });
    machine.on('read', () => new Promise(() => {}));
    const slow = read(id).catch((error: unknown) => error);
    await live.until(() => machine.askedFor('read').length === 3);
    await live.pass(61_000);
    expect(await slow).toMatchObject({ refusal: { reason: 'state' } });
  });
});

describe('the end of a session', () => {
  it('writes the profile back before the account is free again', async () => {
    const { id, machine, profile } = await onRunner('Write-back');
    const held = machine.sessions.get(id);
    if (held === undefined) throw new Error('The machine has no session');
    held.cookies_changed = true;
    const ends = new Date(live.app.clock.now().getTime() + 14 * 86_400_000);
    await machine.report('signed_in', {
      session_id: id,
      origins: ['https://www.forum.example'],
      sign_in_ends_at: ends.toISOString(),
    });
    await live.app.as.member.ok('browser.session_close', { session_id: id, goal_met: true });
    await live.port.wake(org_id);
    await live.until(async () => ['finished', 'stopped'].includes((await session(id))?.state ?? ''));
    expect(await live.app.find('browser_profiles', profile.id)).toMatchObject({
      state: 'ready',
      revision: 2,
      signed_in_origins: ['https://forum.example', 'https://www.forum.example'],
      sign_in_ends_at: ends,
      keep_alive_due_at: new Date(ends.getTime() - 86_400_000),
      last_used_at: live.app.clock.now(),
    });
    expect(await recordingOf(id)).toMatchObject({ state: 'stored', size_bytes: 1000 });
    expect(machine.faults).toEqual([]);
  });

  it('is closed by the broker itself when nothing gets on', async () => {
    const { id, machine } = await onRunner('Stuck');
    await machine.report('ending', { session_id: id, why: 'no_progress', detail: 'The page did not change' });
    await inState(id, 'stopped');
    expect(await session(id)).toMatchObject({ end_reason: 'no_progress' });
  });

  it('needs a new sign-in after a crash that lost what the site changed', async () => {
    const { id, machine, profile } = await onRunner('Crash');
    const held = machine.sessions.get(id);
    if (held !== undefined) held.cookies_changed = true;
    await machine.crash(id);
    expect(await session(id)).toMatchObject({
      state: 'failed',
      end_reason: 'crashed',
      needs_fresh_sign_in: true,
    });
    expect(await live.app.find('browser_profiles', profile.id)).toMatchObject({ state: 'needs_sign_in' });
  });

  it('fails the sessions of a machine that stays away, and does not go on in the cloud', async () => {
    await switchOn(live.app, 'cloud_signed_in');
    const cloud = await cloudOf(live);
    const { id, machine, profile, account } = await onRunner('Lost');
    await signedInAt(live, account.id, null);
    machine.drop({ stays_away: true });
    await live.passUntil(async () => (await session(id))?.state === 'failed', 90_000);
    expect(await session(id)).toMatchObject({ end_reason: 'place_lost', place: 'runner' });
    expect(cloud.askedFor('session_open')).toEqual([]);

    // When it is back it closes the session, and its sign-in is kept.
    const held = machine.sessions.get(id);
    if (held !== undefined) held.cookies_changed = true;
    machine.restore();
    await live.passUntil(() => machine.sessions.size === 0, 60_000);
    expect(machine.welcome?.close_sessions).toEqual([id]);
    await live.until(async () => (await recordingOf(id))?.state === 'stored');
    expect(await live.app.find('browser_profiles', profile.id)).toMatchObject({
      state: 'ready',
      revision: 2,
    });
  });

  it('is told at the next dial-in when it crashed while the machine was away', async () => {
    const { id, machine } = await onRunner('Crashed away');
    machine.drop({ stays_away: true });
    machine.crashSilently(id);
    await live.until(() => !machine.isUp);
    machine.restore();
    await live.passUntil(() => machine.isUp, 20_000);
    await inState(id, 'failed');
    expect(await session(id)).toMatchObject({ end_reason: 'crashed' });
  });
});

describe('what stops everything at once', () => {
  it('kill.browser closes what runs with its write-back, and starts nothing', async () => {
    const { id, machine, profile } = await onRunner('Killed');
    const held = machine.sessions.get(id);
    if (held !== undefined) held.cookies_changed = true;
    const { task } = await buildOpenWeb(live.app, { state: 'finished' });
    const { id: waiting } = await live.app.as.member.ok('browser.session_open', { task_id: task.id });
    await switchOn(live.app, 'kill.browser', false);
    await live.port.wake('*');
    await inState(id, 'stopped');
    expect(await session(id)).toMatchObject({ end_reason: 'switch' });
    expect(await live.app.find('browser_profiles', profile.id)).toMatchObject({ revision: 2 });
    await cloudOf(live);
    await live.port.wake('*');
    await live.until(async () => (await session(waiting))?.waits_for === 'switch');

    await switchOff(live.app, 'kill.browser');
    await live.port.wake('*');
    await inState(waiting, 'running');
  });

  it('the suspension of an organization does the same, whoever waits for a place', async () => {
    const { id, machine, profile } = await onRunner('Suspended');
    const held = machine.sessions.get(id);
    if (held !== undefined) held.cookies_changed = true;
    const { task } = await buildOpenWeb(live.app, { state: 'finished' });
    const { id: waiting } = await live.app.as.member.ok('browser.session_open', { task_id: task.id });
    await live.app.staff.owner.ok('abuse.suspend', { org_id, reason: 'It sends spam' });
    // Nobody wakes the browser side: the event of the suspension does, or the clock.
    await live.passUntil(async () => (await session(id))?.state === 'stopped', 30_000);
    expect(await session(id)).toMatchObject({ end_reason: 'switch' });
    expect(await live.app.find('browser_profiles', profile.id)).toMatchObject({ revision: 2 });
    await cloudOf(live);
    await live.port.wake(org_id);
    await live.until(async () => (await session(waiting))?.waits_for === 'switch');
    await live.pass(6_000);
    expect(await session(waiting)).toMatchObject({ state: 'queued' });
    await switchOff(live.app, 'abuse.suspend');
    await live.port.wake(org_id);
    await inState(waiting, 'running');
  });

  it('kill.browser finds every session, though Redis has lost whose they are', async () => {
    const { id } = await onRunner('Forgotten');
    const { redis } = live.app.main.api;
    await redis.del('browser:orgs');
    await switchOn(live.app, 'kill.browser', false);
    await live.passUntil(async () => (await session(id))?.state === 'stopped', 30_000);
    expect(await session(id)).toMatchObject({ end_reason: 'switch' });
  });

  it('a revoked runner loses its socket at the next beat, though nobody told its server', async () => {
    const { runner_id, machine } = await onRunner('Revoked in silence');
    await endAll(live);
    await change(live.app, 'runners', runner_id, { state: 'revoked', revoked_at: live.app.clock.now() });
    // Whatever says that its socket has to go is lost on the way.
    const { redis } = live.app.main.api;
    const publish = redis.publish.bind(redis);
    const lost = vi
      .spyOn(redis, 'publish')
      .mockImplementation(async (channel, message) =>
        String(message).startsWith('{"is":"close"') ? 0 : publish(channel, message),
      );
    await live.passUntil(() => machine.states.at(-1)?.is === 'ended', 25_000);
    lost.mockRestore();
    expect(machine.states.at(-1)).toEqual({ is: 'ended', why: 'revoked' });
    expect(machine.askedFor('revoked')).toHaveLength(1);
  });

  it('a revoked runner loses its sessions, its connection and its place', async () => {
    const { id, machine, runner_id } = await onRunner('Revoked');
    await live.app.as.admin.ok('runner.revoke', { runner_id });
    await live.port.wake(org_id);
    await live.until(() => machine.states.at(-1)?.is === 'ended');
    expect(machine.states.at(-1)).toEqual({ is: 'ended', why: 'revoked' });
    await live.until(async () => ['failed', 'stopped'].includes((await session(id))?.state ?? ''));
    expect(await live.port.brokers.find(`runner:${runner_id}`)).toBeNull();
  });
});

describe('a hand-off and a sign-in', () => {
  it('holds the session, opens the gate for the person and gives it back', async () => {
    const { id, machine } = await onRunner('Hand-off');
    const { handoff_id } = await machine.report('hand_off', {
      session_id: id,
      reason: 'captcha',
      detail: 'The page shows a puzzle',
      origin: `https://${site}`,
    });
    expect(await session(id)).toMatchObject({ state: 'handoff' });
    await expect(read(id)).rejects.toMatchObject({ refusal: { reason: 'state' } });
    await live.until(() => machine.sessions.get(id)?.hands === 'nobody');
    await live.app.as.member.ok('browser.handoff_take', { handoff_id });
    await live.port.wake(org_id);
    await live.until(() => machine.sessions.get(id)?.hands === 'person');
    await live.app.as.member.ok('browser.handoff_return', { handoff_id });
    await live.port.wake(org_id);
    await live.until(() => machine.sessions.get(id)?.hands === 'agent');
    expect(await read(id)).toMatchObject({ step: 1 });
  });

  it('says once that a code was entered, and who may give one', async () => {
    const { id, machine, account, runner_id } = await onRunner('Codes');
    const origin = `https://${site}`;
    const asked = {
      session_id: id,
      origin,
      asks_for: 'authenticator_code' as const,
      asked_at: live.app.clock.now().toISOString(),
      tries: 0,
    };
    expect(await machine.report('code_source', asked)).toEqual({
      from: 'nobody',
      reason: 'code_without_source',
    });
    expect(await machine.report('code_source', { ...asked, asks_for: 'sms_code' })).toEqual({
      from: 'nobody',
      reason: 'sms_code',
    });
    const entry = await buildEntry(account.id, runner_id, origin, 'totp_seed');
    await change(live.app, 'accounts', account.id, { code_source: 'authenticator' });
    expect(await machine.report('code_source', asked)).toEqual({
      from: 'authenticator',
      vault_entry_id: entry,
    });
    expect(await machine.report('code_source', { ...asked, tries: 2 })).toEqual({
      from: 'nobody',
      reason: 'code_refused',
    });
    const use = { session_id: id, vault_entry_id: entry, origin };
    expect(await machine.report('secret_use', use)).toEqual({ may: true });
    expect(await machine.report('secret_use', { ...use, origin: 'https://evil.example' })).toMatchObject({
      may: false,
    });

    const entered = { session_id: id, origin, source: 'authenticator' as const, at: asked.asked_at };
    await machine.report('code_entered', entered);
    await machine.report('code_entered', entered);
    expect((await events(id)).filter((name) => name === 'browser.code_entered')).toHaveLength(1);
    expect(await session(id)).toMatchObject({ codes_from_authenticator: 1, state: 'running' });
  });

  it('answers nothing about a session of another organization', async () => {
    const { id, machine } = await onRunner('Ours alone');
    const theirs = await runnerOf(live, 'Theirs', live.app.other);
    const line = { n: 1, what: 'open' as const };
    await expect(theirs.machine.step(id, line)).rejects.toMatchObject({ fault: { code: 'no_session' } });
    await expect(theirs.machine.show(id)).rejects.toMatchObject({ fault: { code: 'no_session' } });
    await expect(
      theirs.machine.report('session_failed', {
        session_id: id,
        reason: 'crashed',
        detail: '',
        cookies_changed: true,
      }),
    ).rejects.toMatchObject({ fault: { code: 'no_session' } });
    expect(await session(id)).toMatchObject({ state: 'running' });
    // Another machine of the same organization has no part in it either.
    const second = await runnerOf(live, 'Second');
    await expect(second.machine.step(id, line)).rejects.toMatchObject({ fault: { code: 'no_session' } });
    await machine.step(id, line);
  });

  it('is saved in its place when the person who signed in hands it back', async () => {
    const { app } = live;
    const { venue } = await buildSignedIn(app);
    const account = await buildAccount(app.build, { org_id, venue_id: venue.id });
    const { id: runner_id, machine } = await runnerOf(live, 'Sign-in');
    machine.settings.comes_up = false;
    const { id } = await app.as.member.ok('browser.session_open', {
      account_id: account.id,
      sign_in_at: { place: 'runner', runner_id },
    });
    await live.port.wake(org_id);
    await live.until(() => machine.sessions.has(id));
    expect(machine.askedFor('session_open')).toMatchObject([
      { kind: 'sign_in', profile: { exists: false, revision: 0, file: null } },
    ]);
    await machine.report('session_running', { session_id: id });
    const { handoff_id } = await machine.report('hand_off', {
      session_id: id,
      reason: 'sign_in',
      detail: 'Sign in, then hand it back',
      origin: `https://${site}`,
    });
    await app.as.member.ok('browser.handoff_take', { handoff_id });
    const held = machine.sessions.get(id);
    if (held !== undefined) held.signed_in_here = true;
    await app.as.member.ok('browser.handoff_return', { handoff_id });
    await live.port.wake(org_id);
    await inState(id, 'finished');
    const row = await session(id);
    expect(await app.find('browser_profiles', row?.profile_id ?? '')).toMatchObject({
      state: 'ready',
      place: 'runner',
      runner_id,
      revision: 1,
    });
  });
});

const buildEntry = async (account_id: string, runner_id: string, origin: string, kind: string) => {
  const { buildVaultEntry } = await import('@superseo/testing/builders/connections_browser');
  const row = await buildVaultEntry(live.app.build, {
    org_id,
    account_id,
    runner_id,
    place: 'runner',
    origin,
    kind,
  });
  return row.id;
};
