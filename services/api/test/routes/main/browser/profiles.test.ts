import { people } from '@superseo/api/testing';
import { buildBrowserProfile, buildBrowserSession } from '@superseo/testing/builders/connections_browser';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { profilesToForget } from '../../../../src/domain/browser/profiles.ts';
import {
  type BrowserApp,
  buildCloudProfile,
  buildRunnerNow,
  buildSignedIn,
  change,
  createBrowserApp,
  failsAtTheEnd,
  forgetQueued,
  org_id,
  site,
  switchOff,
  switchOn,
} from './world.ts';

const day = 86_400_000;
let app: BrowserApp;
beforeAll(async () => {
  app = await createBrowserApp();
});
afterAll(() => app.close());

const at = (ms: number) => new Date(app.clock.now().getTime() + ms);

describe('browser.profile_list', () => {
  it('counts the challenges and codes of 28 days for each place, and suggests a runner', async () => {
    const { account } = await buildSignedIn(app);
    const runner = await buildRunnerNow(app);
    const cloud = await buildCloudProfile(app, account.id);
    const own = await buildBrowserProfile(app.build, {
      org_id,
      account_id: account.id,
      runner_id: runner.id,
      state: 'needs_sign_in',
      state_reason: 'The site signed it out',
      created_at: at(day),
    });
    const ran = (values: Record<string, unknown>) =>
      buildBrowserSession(app.build, {
        org_id,
        account_id: account.id,
        state: 'finished',
        starting_at: at(-day),
        ...values,
      });
    await ran({ challenge_count: 3, codes_from_authenticator: 1, codes_from_mailbox: 1 });
    await ran({});
    await ran({ starting_at: at(-29 * day), challenge_count: 1, codes_from_mailbox: 5 });
    await ran({ runner_id: runner.id });
    const live = await ran({ runner_id: runner.id, state: 'running' });

    const list = (input = {}) =>
      app.as.viewer.ok('browser.profile_list', { account_id: account.id, ...input });
    expect((await list()).items).toMatchObject([
      {
        id: own.id,
        place: 'runner',
        runner: { id: runner.id },
        state: 'needs_sign_in',
        state_reason: 'The site signed it out',
        session_id: live.id,
        last_28_days: { sessions: 2, challenged: 0, challenged_percent: 0, codes_entered: 0 },
        suggestion: null,
      },
      {
        id: cloud.id,
        account: { id: account.id, handle: account.handle },
        place: 'cloud',
        state: 'ready',
        runs_on: 'runner_first',
        signed_in_origins: [`https://${site}`],
        session_id: null,
        last_28_days: { sessions: 2, challenged: 1, challenged_percent: 50, codes_entered: 2 },
        suggestion: 'runner_only',
      },
    ]);
    const ids = async (input: object) => (await list(input)).items.map(({ id }) => id);
    expect(await ids({ place: 'cloud' })).toEqual([cloud.id]);
    expect(await ids({ state: 'needs_sign_in' })).toEqual([own.id]);
    expect(await ids({ runner_id: runner.id })).toEqual([own.id]);
    const first = await list({ limit: 1 });
    expect(await ids({ limit: 1, cursor: first.next_cursor })).toEqual([cloud.id]);

    await change(app, 'accounts', account.id, { runs_on: 'runner_only' });
    expect((await list({ place: 'cloud' })).items[0]?.suggestion).toBeNull();
  });

  it('suggests nothing at 30 percent, and has no share without a session', async () => {
    const { account } = await buildSignedIn(app);
    const profile = await buildCloudProfile(app, account.id);
    const shown = async () =>
      (await app.as.viewer.ok('browser.profile_list', { account_id: account.id })).items[0];
    expect(await shown()).toMatchObject({ id: profile.id, last_28_days: { challenged_percent: null } });
    for (let n = 0; n < 10; n += 1) {
      await buildBrowserSession(app.build, {
        org_id,
        account_id: account.id,
        state: 'finished',
        starting_at: at(-day),
        challenge_count: n < 3 ? 1 : 0,
      });
    }
    expect(await shown()).toMatchObject({ last_28_days: { challenged_percent: 30 }, suggestion: null });
  });
});

describe('browser.profile_reset', () => {
  it('deletes the cookies with their key, and asks a person to sign in again', async () => {
    const { account, product, venue } = await buildSignedIn(app);
    await app.build.row('product_venues', {
      org_id,
      product_id: product.id,
      venue_id: venue.id,
      account_id: account.id,
    });
    const { id: profile_id } = await buildCloudProfile(app, account.id);
    const input = { profile_id };
    expect(await app.as.admin.call('browser.profile_reset', input)).toMatchObject({
      status: 'needs_confirm',
      would: { what: expect.stringContaining(account.handle) },
    });
    const done = await app.as.admin.ok('browser.profile_reset', input);
    expect(done).toMatchObject({ state: 'needs_sign_in', signed_in_origins: [], on_runner: null });
    expect(await app.find('browser_profiles', profile_id)).toMatchObject({
      file_key: null,
      wrapped_key: null,
      state_reason: 'It was reset. The next session needs a fresh sign-in',
      state_at: app.clock.now(),
    });
    const task = await app.find('tasks', done.task_id ?? '');
    expect(task).toMatchObject({
      kind: 'communities.account_setup',
      state: 'needs_person',
      queue_group: 'unblock',
      record_kind: 'browser_profile',
      record_id: profile_id,
    });
    const { id: task_id } = task ?? { id: '' };
    const told = (await app.events()).filter(({ record_id }) => record_id === task_id);
    expect(told).toMatchObject([{ name: 'task.created', product_id: product.id }]);
    // The profile has an event of its own, whatever else was raised.
    const ofProfile = async () =>
      (await app.events()).filter(({ record_id }) => record_id === profile_id).map(({ name }) => name);
    expect(await ofProfile()).toEqual(['browser.profile_reset']);
    // The cloud broker is asked to delete the file once the reset is there.
    expect(app.machines.told).toEqual([]);
    expect(await forgetQueued(app)).toEqual(['removed']);
    expect(app.machines.told.at(-1)).toEqual({
      runner_id: null,
      message: { kind: 'profile_reset', profile_id },
    });
    expect((await app.audit('browser.profile_reset')).at(-1)).toMatchObject({
      outcome: 'ok',
      record_kind: 'browser_profile',
      record_id: profile_id,
    });
    expect(app.fakes.jobs.of('runway.compute').length).toBeGreaterThan(0);
    // Again: the same task asks, and there is still one.
    expect((await app.as.admin.ok('browser.profile_reset', input)).task_id).toBe(done.task_id);
    expect(await ofProfile()).toEqual(['browser.profile_reset', 'browser.profile_reset']);
  });

  it('leaves the next session nothing but a fresh sign-in', async () => {
    const { account, task } = await buildSignedIn(app);
    const { id: profile_id } = await buildCloudProfile(app, account.id);
    await switchOn(app, 'cloud_signed_in');
    await app.as.admin.ok('browser.profile_reset', { profile_id });
    expect(
      await app.as.member.refused('browser.session_open', { task_id: task.id, account_id: account.id }),
    ).toMatchObject({
      reason: 'state',
      next: { operation: 'browser.session_open' },
    });
    const input = { account_id: account.id, sign_in_at: { place: 'cloud' as const } };
    await change(app, 'accounts', account.id, { runs_on: 'runner_only' });
    expect(await app.as.member.refused('browser.session_open', input)).toMatchObject({
      reason: 'state',
      next: { operation: 'account.update' },
    });
    await change(app, 'accounts', account.id, { runs_on: 'cloud_only' });
    const session = await app.as.member.ok('browser.session_open', input);
    expect(session).toMatchObject({ kind: 'sign_in', opened: { by: { id: people.lin.membershipId } } });
    expect(await app.find('browser_profiles', profile_id)).toMatchObject({ state: 'signing_in' });
    // While the sign-in is open there is nothing to reset.
    expect(await app.as.admin.refused('browser.profile_reset', { profile_id })).toMatchObject({
      reason: 'state',
      next: { operation: 'browser.session_list' },
    });
    await switchOff(app, 'cloud_signed_in');
  });

  it('is told to the machine of a runner, and refused while a session uses it', async () => {
    const { account } = await buildSignedIn(app);
    const runner = await buildRunnerNow(app);
    const { id: profile_id } = await buildBrowserProfile(app.build, {
      org_id,
      account_id: account.id,
      runner_id: runner.id,
      state: 'ready',
    });
    const session = await buildBrowserSession(app.build, {
      org_id,
      account_id: account.id,
      runner_id: runner.id,
      state: 'running',
    });
    expect(await app.as.admin.refused('browser.profile_reset', { profile_id })).toMatchObject({
      reason: 'state',
      next: { operation: 'browser.session_close' },
    });
    await change(app, 'browser_sessions', session.id, {
      state: 'finished',
      end_reason: 'goal_met',
      ended_at: app.clock.now(),
    });
    expect(await app.as.admin.ok('browser.profile_reset', { profile_id })).toMatchObject({
      on_runner: 'being_removed',
    });
    expect(app.machines.told.filter(({ runner_id }) => runner_id !== null)).toEqual([]);
    expect(await forgetQueued(app)).toContain('removed');
    expect(app.machines.told.filter(({ runner_id }) => runner_id !== null)).toEqual([
      { runner_id: runner.id, message: { kind: 'profile_reset', profile_id } },
    ]);
  });

  it('leaves the sign-in where it is when the reset fails at its end', async () => {
    const { account } = await buildSignedIn(app);
    const { id: profile_id } = await buildCloudProfile(app, account.id);
    await forgetQueued(app);
    const told = app.machines.told.length;
    await failsAtTheEnd(app, 'browser.profile_reset', () =>
      app.as.admin.call('browser.profile_reset', { profile_id }, { confirm: true }),
    );
    expect(await forgetQueued(app)).toEqual(['stays']);
    expect(app.machines.told).toHaveLength(told);
    expect(await app.find('browser_profiles', profile_id)).toMatchObject({ state: 'ready' });
  });

  it('keeps a sign-in that a person makes anew before the machine was told', async () => {
    const { account } = await buildSignedIn(app);
    const runner = await buildRunnerNow(app);
    const { id: profile_id } = await buildBrowserProfile(app.build, {
      org_id,
      account_id: account.id,
      runner_id: runner.id,
      state: 'ready',
      revision: 1,
    });
    await forgetQueued(app);
    await app.as.admin.ok('browser.profile_reset', { profile_id });
    const { id } = await app.as.member.ok('browser.session_open', {
      account_id: account.id,
      sign_in_at: { place: 'runner', runner_id: runner.id },
    });
    await change(app, 'browser_sessions', id, { state: 'handoff' });
    expect(await forgetQueued(app)).toEqual(['stays']);
  });

  it('says that a revoked runner is out of reach', async () => {
    const { account } = await buildSignedIn(app);
    const runner = await buildRunnerNow(app, { state: 'revoked' });
    const { id: profile_id } = await buildBrowserProfile(app.build, {
      org_id,
      account_id: account.id,
      runner_id: runner.id,
      state: 'needs_sign_in',
    });
    expect(await app.as.admin.call('browser.profile_reset', { profile_id })).toMatchObject({
      would: { what: expect.stringContaining('by hand') },
    });
    expect(await app.as.admin.ok('browser.profile_reset', { profile_id })).toMatchObject({
      on_runner: 'out_of_reach',
    });
  });

  it('names what a machine has to delete, also when a sign-in was asked for before it came back', async () => {
    const { account } = await buildSignedIn(app);
    const runner = await buildRunnerNow(app);
    const profile = await buildBrowserProfile(app.build, {
      org_id,
      account_id: account.id,
      runner_id: runner.id,
      state: 'ready',
      revision: 1,
    });
    const machine = { orgId: org_id, runnerId: runner.id };
    const forget = (held: string[]) =>
      app.owner.transaction({ kind: 'job', app: 'app', orgId: org_id }, (trx) =>
        profilesToForget(trx, machine, held),
      );
    // One that the platform does not know goes too.
    expect(await forget([profile.id, account.id])).toEqual([account.id]);
    app.machines.isOn = false;
    expect(await app.as.admin.ok('browser.profile_reset', { profile_id: profile.id })).toMatchObject({
      on_runner: 'being_removed',
    });
    expect(await forgetQueued(app)).toContain('when_back');
    app.machines.isOn = true;
    const { id } = await app.as.member.ok('browser.session_open', {
      account_id: account.id,
      sign_in_at: { place: 'runner', runner_id: runner.id },
    });
    expect(await app.find('browser_profiles', profile.id)).toMatchObject({ state: 'signing_in' });
    expect(await forget([profile.id])).toEqual([profile.id]);
    // While the person signs in, the new cookies are not taken for the old ones.
    await change(app, 'browser_sessions', id, { state: 'handoff' });
    expect(await forget([profile.id])).toEqual([]);
  });

  it('names what the cloud broker has to delete, over all organizations', async () => {
    const { account } = await buildSignedIn(app);
    const { account: other } = await buildSignedIn(app);
    const reset = await buildCloudProfile(app, account.id);
    const kept = await buildCloudProfile(app, other.id);
    app.machines.isOn = false;
    await app.as.admin.ok('browser.profile_reset', { profile_id: reset.id });
    app.machines.isOn = true;
    const { api } = app.main;
    // The broker's socket asks in no organization.
    const gone = await api.database.transaction({ kind: 'job', app: 'app' }, (trx) =>
      profilesToForget(trx, null, [reset.id, kept.id, account.id]),
    );
    expect(gone.sort()).toEqual([reset.id, account.id].sort());
  });
});
