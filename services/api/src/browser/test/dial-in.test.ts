/** A machine dials in: enrolment, the signed key afterwards, and who is refused. Chapter 24 section 11. */
import { closeCodes, newIdentityKey, newSealingKey } from '@superseo/browser-protocol';
import {
  buildBrowserProfile,
  buildBrowserSession,
  buildRecording,
  buildRunner,
} from '@superseo/testing/builders/connections_browser';
import { buildAccount, buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { change } from '../../../test/routes/main/browser/world.ts';
import { codonic, tidewater } from '../../testing.ts';
import { createLiveApp, type LiveApp, noted, takeAnyKind } from './world.ts';

let live: LiveApp;
beforeAll(async () => {
  live = await createLiveApp();
});
afterAll(() => live.close());

async function start(label: string, by = live.app.as.admin) {
  const { runner, code } = await by.ok('runner.enroll_start', { label });
  if (code === undefined) throw new Error('The code was shown before');
  return { runner, code };
}

test('a runner enrols with its one-time code, and dials in with its key afterwards', async () => {
  const { runner, code } = await start('The office machine');
  const first = live.broker({ dialer: 'runner', enroll_code: code.toLowerCase() });
  void first.run();
  await live.until(() => first.isUp);
  expect(first.welcome?.runner).toEqual({ id: runner.id, org_id: codonic.id, label: 'The office machine' });
  expect(first.welcome?.pass_keys.length).toBeGreaterThan(0);

  const row = await live.app.find('runners', runner.id);
  expect(row).toMatchObject({ state: 'enrolled', enroll_code_hash: null, last_address: expect.any(String) });
  expect(row?.public_key?.equals(Buffer.from(first.identity.public_key))).toBe(true);
  expect(row?.sealing_key?.equals(Buffer.from(first.sealing.public_key))).toBe(true);
  expect(row?.online_since).toEqual(live.app.clock.now());

  // The beats say how the machine is.
  await live.passUntil(async () => (await live.app.find('runners', runner.id))?.round_trip_ms !== null);
  expect((await live.app.find('runners', runner.id))?.health).toMatchObject({ sessions: 0 });
  await first.stop();

  const again = live.broker({ dialer: 'runner', identity: first.identity, sealing: first.sealing });
  void again.run();
  await live.until(() => again.isUp);
  expect(again.welcome?.runner?.id).toBe(runner.id);
  await again.stop();
});

test('a code works once and for ten minutes, and a wrong one never', async () => {
  const { code } = await start('Once');
  const first = live.broker({ dialer: 'runner', enroll_code: code });
  void first.run();
  await live.until(() => first.isUp);
  const second = live.broker({ dialer: 'runner', enroll_code: code });
  expect(await second.run()).toEqual({ is: 'ended', why: 'code_unknown' });
  expect(await live.broker({ dialer: 'runner', enroll_code: 'ABCD-EFGH-JKMN' }).run()).toEqual({
    is: 'ended',
    why: 'code_unknown',
  });

  const late = await start('Late');
  await live.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .updateTable('runners')
      .set({ enroll_expires_at: live.app.clock.now() })
      .where('id', '=', late.runner.id)
      .execute(),
  );
  expect(await live.broker({ dialer: 'runner', enroll_code: late.code }).run()).toEqual({
    is: 'ended',
    why: 'code_expired',
  });
  await first.stop();
});

test('a code enrols nothing when the plan has no room any more, and works again once it has', async () => {
  const { runner, code } = await start('One too many');
  const { id: limit } = await live.app.build.row('plan_limits', {
    org_id: codonic.id,
    key: 'runners',
    source: 'own',
    value: 0,
    reason: 'A smaller plan',
  } as never);
  expect(await live.broker({ dialer: 'runner', enroll_code: code }).run()).toEqual({
    is: 'ended',
    why: 'no_room',
  });
  expect(await live.app.find('runners', runner.id)).toMatchObject({ state: 'enrolling', public_key: null });
  await live.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.deleteFrom('plan_limits').where('id', '=', limit).execute(),
  );
  const machine = live.broker({ dialer: 'runner', enroll_code: code });
  void machine.run();
  await live.until(() => machine.isUp);
  await machine.stop();
});

test('a key that is unknown, that is enrolled already or that was revoked gets nothing', async () => {
  expect(await live.broker({ dialer: 'runner' }).run()).toEqual({ is: 'ended', why: 'unknown_key' });

  const { runner, code } = await start('To be revoked');
  const machine = live.broker({ dialer: 'runner', enroll_code: code });
  const ended = machine.run();
  await live.until(() => machine.isUp);

  const other = await start('The same machine');
  expect(
    await live.broker({ dialer: 'runner', identity: machine.identity, enroll_code: other.code }).run(),
  ).toEqual({ is: 'ended', why: 'key_taken' });

  await live.app.as.admin.ok('runner.revoke', { runner_id: runner.id });
  await live.port.wake(codonic.id);
  expect(await ended).toEqual({ is: 'ended', why: 'revoked' });
  expect(machine.askedFor('revoked')).toHaveLength(1);
  expect(await live.broker({ dialer: 'runner', identity: machine.identity }).run()).toMatchObject({
    is: 'ended',
  });
});

test('an enrolled key that brings another key for the secrets is refused, and that is noted', async () => {
  await takeAnyKind(live);
  const { runner, code } = await start('Copied key');
  const machine = live.broker({ dialer: 'runner', enroll_code: code });
  void machine.run();
  await live.until(() => machine.isUp);
  await machine.stop();
  const thief = live.broker({ dialer: 'runner', identity: machine.identity, sealing: newSealingKey() });
  expect(await thief.run()).toEqual({ is: 'ended', why: 'sealing_key_changed' });
  const row = await live.app.find('runners', runner.id);
  expect(row?.sealing_key?.equals(Buffer.from(machine.sealing.public_key))).toBe(true);
  expect(await noted(live, runner.id, 'runner_key_changed')).toMatchObject([
    { org_id: codonic.id, record_kind: 'runner' },
  ]);
});

test('two machines with one key at the same time are noted, and one that dialled again is not', async () => {
  await takeAnyKind(live);
  const { runner, code } = await start('Two of them');
  const machine = live.broker({ dialer: 'runner', enroll_code: code });
  void machine.run();
  await live.until(() => machine.isUp);
  const events = () => noted(live, runner.id, 'runner_two_connections');
  // Its line broke. It comes back by itself, and nobody answers on the old one.
  machine.drop();
  await live.until(() => !machine.isUp);
  await live.passUntil(() => machine.isUp);
  await live.pass(5_000);
  expect(await events()).toEqual([]);

  const { identity, sealing } = machine;
  const copy = live.broker({ dialer: 'runner', identity, sealing });
  void copy.run();
  await live.until(() => machine.states.at(-1)?.is === 'ended');
  expect(machine.states.at(-1)).toEqual({ is: 'ended', why: 'replaced' });
  await live.until(async () => (await events()).length === 1);
  await copy.stop();
});

test('the cloud broker is known by its configured keys, and has no code', async () => {
  const cloud = live.broker();
  void cloud.run();
  await live.until(() => cloud.isUp);
  expect(cloud.welcome?.runner).toBeNull();
  expect(live.port.sealing_keys).toEqual([live.cloud.sealing.public_key]);

  const stranger = { identity: newIdentityKey(), sealing: newSealingKey() };
  expect(await live.broker(stranger).run()).toEqual({ is: 'ended', why: 'unknown_key' });
  // The right identity with another key for its secrets is not the broker either.
  expect(await live.broker({ sealing: stranger.sealing }).run()).toEqual({ is: 'ended', why: 'unknown_key' });

  // The same broker once more: the newer connection counts, and the older one stays away.
  const newer = live.broker();
  void newer.run();
  await live.until(() => cloud.states.at(-1)?.is === 'ended');
  expect(cloud.states.at(-1)).toEqual({ is: 'ended', why: 'replaced' });
  await live.until(() => newer.isUp);
  await newer.stop();
});

test('a machine that says nothing is let go after ten seconds, and one that breaks the protocol at once', async () => {
  const { openWithWs } = await import('@superseo/testing/fakes/browser-broker');
  const { dialUrl, subprotocol } = await import('@superseo/browser-protocol');
  const dial = () => {
    const heard: string[] = [];
    const codes: number[] = [];
    const socket = openWithWs(dialUrl(live.origin, 'runner'), subprotocol, {
      message: (text) => heard.push(text),
      closed: (code) => codes.push(code),
    });
    return { heard, codes, socket };
  };
  const silent = dial();
  await live.until(() => silent.heard.length === 1);
  await live.passUntil(() => silent.codes.length === 1, 15_000);
  expect(silent.codes).toEqual([closeCodes.too_slow]);

  const wrong = dial();
  await live.until(() => wrong.heard.length === 1);
  wrong.socket.send('{"t":"hello"}');
  await live.until(() => wrong.codes.length === 1);
  expect(wrong.codes).toEqual([closeCodes.refused]);
  expect(JSON.parse(wrong.heard[1] ?? '')).toMatchObject({ t: 'refused', reason: 'malformed' });
});

test('a machine that was off learns what it has to delete, and a new address is on the security list', async () => {
  const { app } = live;
  const keys = { identity: newIdentityKey(), sealing: newSealingKey() };
  const runner = await buildRunner(app.build, {
    org_id: codonic.id,
    state: 'enrolled',
    public_key: Buffer.from(keys.identity.public_key),
    sealing_key: Buffer.from(keys.sealing.public_key),
    last_address: '203.0.113.7',
  });
  const venue = await buildVenue(app.build, {});
  const profileOf = async (state: string) => {
    const account = await buildAccount(app.build, { org_id: codonic.id, venue_id: venue.id });
    return buildBrowserProfile(app.build, {
      org_id: codonic.id,
      account_id: account.id,
      place: 'runner',
      runner_id: runner.id,
      state,
    });
  };
  const kept = await profileOf('ready');
  const reset = await profileOf('needs_sign_in');
  const gone = crypto.randomUUID();
  const machine = live.broker({
    dialer: 'runner',
    ...keys,
    holds: { profile_ids: [kept.id, reset.id, gone], vault_entry_ids: [gone], recording_ids: [gone] },
  });
  void machine.run();
  await live.until(() => machine.isUp);
  expect(machine.welcome?.forget).toEqual({
    profile_ids: [reset.id, gone],
    vault_entry_ids: [gone],
    recording_ids: [gone],
  });
  const listed = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.selectFrom('security_events').selectAll().where('record_id', '=', runner.id).execute(),
  );
  expect(listed).toMatchObject([{ org_id: codonic.id, kind: 'runner_new_address', record_kind: 'runner' }]);
  await machine.stop();
});

test('a machine deletes the cookies of before a reset, although a new sign-in was asked for since', async () => {
  const { app } = live;
  const keys = { identity: newIdentityKey(), sealing: newSealingKey() };
  const runner = await buildRunner(app.build, {
    org_id: codonic.id,
    state: 'enrolled',
    public_key: Buffer.from(keys.identity.public_key),
    sealing_key: Buffer.from(keys.sealing.public_key),
  });
  const venue = await buildVenue(app.build, {});
  const profileAt = async (runner_id: string | null, values: Record<string, unknown>) => {
    const account = await buildAccount(app.build, { org_id: codonic.id, venue_id: venue.id });
    return buildBrowserProfile(app.build, {
      org_id: codonic.id,
      account_id: account.id,
      ...(runner_id === null ? {} : { place: 'runner', runner_id }),
      state: 'ready',
      ...values,
    });
  };
  const resetThen = { state: 'signing_in', revision: 3, reset_revision: 3 };
  const [before, kept] = [await profileAt(runner.id, resetThen), await profileAt(runner.id, {})];
  const session = await buildBrowserSession(app.build, { org_id: codonic.id, state: 'stopped' });
  const day = 86_400_000;
  const ended_at = new Date(app.clock.now().getTime() - 10 * day);
  const film = await buildRecording(app.build, {
    org_id: codonic.id,
    session_id: session.id,
    runner_id: runner.id,
    state: 'stored',
    ended_at,
    kept_until: new Date(ended_at.getTime() + 30 * day),
  });
  const holds = { profile_ids: [before.id, kept.id], vault_entry_ids: [], recording_ids: [film.id] };
  const forgets = async () => {
    const machine = live.broker({ dialer: 'runner', ...keys, holds });
    void machine.run();
    await live.until(() => machine.isUp);
    await machine.stop();
    return machine.welcome?.forget;
  };
  expect(await forgets()).toEqual({ profile_ids: [before.id], vault_entry_ids: [], recording_ids: [] });
  // The organization keeps its recordings for a shorter time now, and that counts for the ones it has.
  await change(app, 'org_settings', codonic.id, { recordings_kept_days: 7 });
  expect(await forgets()).toMatchObject({ recording_ids: [film.id] });
  await change(app, 'org_settings', codonic.id, { recordings_kept_days: 30 });

  // The cloud broker learns the same of the files on its volume, of every organization.
  const [cloudReset, cloudKept] = [await profileAt(null, resetThen), await profileAt(null, {})];
  const gone = crypto.randomUUID();
  const cloud = live.broker({
    holds: {
      profile_ids: [cloudReset.id, cloudKept.id, gone],
      vault_entry_ids: [],
      recording_ids: [],
    },
  });
  void cloud.run();
  await live.until(() => cloud.isUp);
  expect(cloud.welcome?.forget.profile_ids).toEqual([cloudReset.id, gone]);
  await cloud.stop();
});

test('a runner that falls silent is off, and its row says since when', async () => {
  const { app } = live;
  const { runner, code } = await start('Ravi', app.other);
  const machine = live.broker({ dialer: 'runner', enroll_code: code });
  void machine.run();
  await live.until(() => machine.isUp);
  expect(machine.welcome?.runner?.org_id).toBe(tidewater.id);

  const droppedAt = app.clock.now().getTime();
  machine.drop({ stays_away: true });
  const place = `runner:${runner.id}` as const;
  await live.until(async () => (await live.port.brokers.find(place))?.dropped_at !== null);
  // Ten seconds are a drop. Nothing changes.
  await live.pass(10_000);
  expect(await app.find('runners', runner.id)).toMatchObject({ offline_since: null });
  await live.passUntil(async () => (await app.find('runners', runner.id))?.online_since === null);
  const row = await app.find('runners', runner.id);
  expect(row?.offline_since?.getTime()).toBeLessThanOrEqual(droppedAt + 1_000);

  machine.restore();
  await live.passUntil(() => machine.isUp);
  expect(await app.find('runners', runner.id)).toMatchObject({
    offline_since: null,
    offline_periods: [{ from: row?.offline_since?.toISOString(), until: expect.any(String) }],
  });
  await machine.stop();
});
