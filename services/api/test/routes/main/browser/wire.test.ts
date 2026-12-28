/**
 * What the brokers are told about a profile that was reset, over the real port and its sockets. Chapter 24 section
 * 10 and chapter 21 section 14.1.
 */

import { codonic } from '@superseo/api/testing';
import { FaultError } from '@superseo/browser-protocol';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  cloudOf,
  createLiveApp,
  endAll,
  type LiveApp,
  runnerOf,
  signedInAt,
  signInAgain,
} from '../../../../src/browser/test/world.ts';
import { buildSignedIn, change, forgetQueued, switchOff, switchOn } from './world.ts';

const org_id = codonic.id;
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

const reset = async (profile_id: string) => {
  await signInAgain(live);
  const answer = await live.app.as.admin.ok('browser.profile_reset', { profile_id });
  await forgetQueued(live.app);
  return answer;
};

async function signIn(account_id: string, runner_id: string | null) {
  const sign_in_at =
    runner_id === null ? { place: 'cloud' as const } : { place: 'runner' as const, runner_id };
  const { id } = await live.app.as.member.ok('browser.session_open', { account_id, sign_in_at });
  await live.port.wake(org_id);
  return id;
}

describe('a profile that was reset', () => {
  it('is deleted by the cloud broker at once, and made anew by the next sign-in', async () => {
    await switchOn(live.app, 'cloud_signed_in');
    const cloud = await cloudOf(live);
    const { account } = await buildSignedIn(live.app);
    const profile = await signedInAt(live, account.id, null);
    expect(await reset(profile.id)).toMatchObject({ state: 'needs_sign_in', on_runner: null });
    expect(cloud.askedFor('profile_reset')).toEqual([{ profile_id: profile.id }]);
    const id = await signIn(account.id, null);
    await live.until(() => cloud.askedFor('session_open').length > 0);
    const { profile: told } = cloud.askedFor('session_open').at(-1) ?? {};
    expect(told).toMatchObject({ id: profile.id, exists: false, signed_in_origins: [] });
    expect(await live.app.find('browser_sessions', id)).toMatchObject({ profile_id: profile.id });
  });

  it('is reset although the machine cannot delete its file, and the next dial-in names it again', async () => {
    await switchOn(live.app, 'cloud_signed_in');
    const cloud = await cloudOf(live);
    cloud.on('profile_reset', () => {
      throw new FaultError('failed', 'The disk is read only');
    });
    const { account } = await buildSignedIn(live.app);
    const profile = await signedInAt(live, account.id, null);
    await reset(profile.id);
    expect(await live.app.find('browser_profiles', profile.id)).toMatchObject({
      state: 'needs_sign_in',
      wrapped_key: null,
    });
    await cloud.stop();
    const holds = { profile_ids: [profile.id], vault_entry_ids: [], recording_ids: [] };
    const again = live.broker({ holds });
    void again.run();
    await live.until(() => again.isUp);
    expect(again.welcome?.forget.profile_ids).toEqual([profile.id]);
  });

  it('is made anew on a runner too, and takes no cookies from a session of before', async () => {
    const { account } = await buildSignedIn(live.app);
    const { id: runner_id, machine } = await runnerOf(live, 'Office');
    const profile = await signedInAt(live, account.id, runner_id);
    const { id: before } = await live.app.as.member.ok('browser.session_open', { account_id: account.id });
    await live.port.wake(org_id);
    const isIn = async (id: string, state: string) =>
      (await live.app.find('browser_sessions', id))?.state === state;
    await live.until(() => isIn(before, 'running'));
    expect(machine.askedFor('session_open').at(-1)?.profile).toMatchObject({ exists: true });
    // It was given up while the machine still held its browser.
    await change(live.app, 'browser_sessions', before, {
      state: 'failed',
      ended_at: live.app.clock.now(),
      end_reason: 'place_lost',
    });
    expect(await reset(profile.id)).toMatchObject({ on_runner: 'being_removed' });
    const id = await signIn(account.id, runner_id);
    await live.until(() => machine.askedFor('session_open').some((asked) => asked.session_id === id));
    const { profile: told } = machine.askedFor('session_open').at(-1) ?? {};
    expect(told).toMatchObject({ id: profile.id, exists: false, file: null });

    await change(live.app, 'browser_profiles', profile.id, {
      state: 'ready',
      signed_in_at: live.app.clock.now(),
    });
    const save = (session_id: string) =>
      machine.report('profile_save', { session_id, profile_id: profile.id, signed_in_here: false });
    expect(await save(before)).toMatchObject({ may: false });
    expect(await save(id)).toMatchObject({ may: true });
    // Now there are cookies again.
    const row = await live.app.find('browser_profiles', profile.id);
    expect(Number(row?.revision)).toBeGreaterThan(Number(row?.reset_revision));
  });
});
