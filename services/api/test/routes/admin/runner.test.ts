import { codonic, createTestApp, staff, type TestApp, tidewater } from '@superseo/api/testing';
import type { AdminInput } from '@superseo/api-contract/ops';
import {
  buildBrowserProfile,
  buildBrowserSession,
  buildRunner,
} from '@superseo/testing/builders/connections_browser';
import { buildPlatformSetting, buildRelease } from '@superseo/testing/builders/mcp_events_platform';
import { buildAccount, buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';

const hour = 3_600_000;
const missing = '00000000-0000-4000-8000-000000000001';
let app: TestApp;
let ours: { id: string };
let theirs: { id: string };
const at = (hours: number) => new Date(app.clock.now().getTime() + hours * hour);

beforeAll(async () => {
  app = await createTestApp();
  await buildRelease(app.build, {
    kind: 'runner',
    version: '0.9.4',
    channel: 'stable',
    signature: 'signed',
    state: 'offered',
    released_at: at(-24 * 40),
  });
  const enrolled = { state: 'enrolled', enrolled_at: at(-24 * 50) } as const;
  ours = await buildRunner(app.build, {
    ...enrolled,
    org_id: codonic.id,
    label: 'Mac mini, office',
    version: '0.9.4',
    online_since: at(-3),
    offline_periods: JSON.stringify([{ from: at(-9).toISOString(), until: at(-3).toISOString() }]),
  });
  theirs = await buildRunner(app.build, {
    ...enrolled,
    org_id: tidewater.id,
    label: 'Rack 2',
    version: '0.9.3',
    offline_since: at(-1),
  });
  await buildRunner(app.build, {
    ...enrolled,
    org_id: codonic.id,
    label: 'Old laptop',
    version: '0.9.4',
    refused_at: at(-1),
    refused_by: staff.owner.identityId,
    refused_reason: 'It leaks memory',
  });
  await buildRunner(app.build, { org_id: codonic.id, state: 'revoked', label: 'Gone' });
  await buildRunner(app.build, { org_id: codonic.id, label: 'Lapsed', enroll_expires_at: at(-1) });
});
afterAll(() => app.close());

/** One of Codonic's, as an operation on one organization names it. */
const runner = async (more: Partial<Parameters<typeof buildRunner>[1]> = {}) => {
  const { id } = await buildRunner(app.build, {
    org_id: codonic.id,
    state: 'enrolled',
    version: '0.9.4',
    ...more,
  });
  return { org_id: codonic.id, runner_id: id };
};
const labels = (page: { items: { label: string }[] }) => page.items.map(({ label }) => label).sort();

describe('runner.list', () => {
  test('has each runner with its organization, and counts them all', async () => {
    const page = await app.staff.support.ok('runner.list', {});
    expect(labels(page)).toEqual(['Gone', 'Mac mini, office', 'Old laptop', 'Rack 2']);
    expect(page.counts).toEqual({
      enrolled: 3,
      online: 1,
      off: 1,
      refused: 1,
      revoked: 1,
      current: 2,
      refused_for_age: 1,
    });
    expect(page.items.find(({ id }) => id === theirs.id)).toMatchObject({
      org_name: 'Tidewater',
      health: 'off',
      no_work: { reason: 'behind', text: expect.stringContaining('1 release and 40 days behind') },
    });
    expect(page.items.find(({ label }) => label === 'Old laptop')).toMatchObject({
      health: 'refused',
      refused: { by: staff.owner.email, reason: 'It leaks memory' },
    });
  });

  test('filters by health, by organization and by words', async () => {
    const list = async (input: object) => labels(await app.staff.support.ok('runner.list', input));
    expect(await list({ health: 'online' })).toEqual(['Mac mini, office']);
    expect(await list({ health: 'off' })).toEqual(['Rack 2']);
    expect(await list({ health: 'refused' })).toEqual(['Old laptop']);
    expect(await list({ health: 'revoked' })).toEqual(['Gone']);
    expect(await list({ org_id: tidewater.id })).toEqual(['Rack 2']);
    expect(await list({ q: 'TIDE' })).toEqual(['Rack 2']);
    expect(await list({ q: 'mini' })).toEqual(['Mac mini, office']);
    expect(await list({ q: '%' })).toEqual([]);
  });

  test('comes in pages', async () => {
    const all = await app.staff.support.ok('runner.list', {});
    const first = await app.staff.support.ok('runner.list', { limit: 3 });
    const rest = await app.staff.support.ok('runner.list', { cursor: first.next_cursor ?? '' });
    expect([...first.items, ...rest.items]).toEqual(all.items);
    expect(rest).toMatchObject({ next_cursor: null, counts: all.counts });
  });

  test('gives a scoped admin the organizations of the scope alone', async () => {
    const page = await app.staff.scoped.ok('runner.list', {});
    expect(labels(page)).not.toContain('Rack 2');
    expect(page.counts).toMatchObject({ enrolled: 2, off: 0, refused_for_age: 0 });
    expect(
      await app.staff.scoped.refused('runner.get', { org_id: tidewater.id, runner_id: theirs.id }),
    ).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('runner.get', () => {
  test('has the sessions as counts and times, and no site or account', async () => {
    const venue = await buildVenue(app.build, {});
    const account = await buildAccount(app.build, {
      org_id: codonic.id,
      venue_id: venue.id,
      handle: 'a-private-handle',
    });
    const on = { org_id: codonic.id, account_id: account.id, runner_id: ours.id };
    const profile = await buildBrowserProfile(app.build, on);
    const session = (state: string, starting_at: Date, more = {}) =>
      buildBrowserSession(app.build, {
        ...on,
        profile_id: profile.id,
        goal: 'A private goal',
        state: state as 'running',
        starting_at,
        ...more,
      });
    const today = await session('finished', at(-2), { ended_at: at(-1.9), challenge_count: 1 });
    await session('stopped', at(-1), { ended_at: at(-1) });
    await session('finished', at(-48), { ended_at: at(-47) });
    await session('failed', at(-24 * 10), { ended_at: at(-24 * 10) });
    const held = await session('handoff', at(-26));
    await buildBrowserSession(app.build, { org_id: codonic.id, account_id: account.id, waits_for: 'runner' });
    await buildBrowserSession(app.build, {
      org_id: codonic.id,
      account_id: account.id,
      waits_for: 'account',
    });

    const got = await app.staff.support.ok('runner.get', { org_id: codonic.id, runner_id: ours.id });
    expect(got).toMatchObject({
      range: '7d',
      sessions_today: { total: 3, running: 0, held: 1, finished: 1, stopped: 1, failed: 0 },
      sessions_waiting: 1,
      sessions_in_range: { total: 4, held: 1, finished: 2, stopped: 1, failed: 0, challenged: 1 },
      heartbeats: {
        from: at(-24 * 7).toISOString(),
        online_percent: 96.4,
        off: [{ from: at(-9).toISOString(), until: at(-3).toISOString() }],
      },
    });
    expect(got.sessions[1]).toEqual({
      session_id: today.id,
      kind: 'signed_in',
      state: 'finished',
      started_at: at(-2).toISOString(),
      ended_at: at(-1.9).toISOString(),
      length_seconds: 360,
      bot_checks: 1,
    });
    expect(got.sessions.find(({ session_id }) => session_id === held.id)).toMatchObject({
      ended_at: null,
      length_seconds: 26 * 3600,
    });
    const text = JSON.stringify(got);
    for (const secret of ['a-private-handle', account.id, venue.id, 'A private goal', 'site.example']) {
      expect(text).not.toContain(secret);
    }
    const wide = await app.staff.support.ok('runner.get', {
      org_id: codonic.id,
      runner_id: ours.id,
      range: '28d',
    });
    expect(wide.sessions_in_range).toMatchObject({ total: 5, failed: 1 });
    const day = await app.staff.support.ok('runner.get', {
      org_id: codonic.id,
      runner_id: ours.id,
      range: '24h',
    });
    expect(day).toMatchObject({ sessions_in_range: { total: 3 }, heartbeats: { online_percent: 75 } });
  });

  test('is told whose runner it is, and says so in the access log of that organization', async () => {
    const rows = () =>
      app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx.selectFrom('access_log').select('org_id').where('operation', '=', 'runner.get').execute(),
      );
    const before = await rows();
    expect(await app.staff.support.refused('runner.get', { runner_id: ours.id })).toMatchObject({
      reason: 'invalid',
      field: 'org_id',
      next: { text: expect.stringContaining(codonic.id) },
    });
    const wrong = { org_id: tidewater.id, runner_id: ours.id };
    expect(await app.staff.support.refused('runner.get', wrong)).toMatchObject({ reason: 'not_found' });
    expect(await rows()).toEqual(before);
    await app.staff.support.ok('runner.get', { org_id: codonic.id, runner_id: ours.id });
    expect((await rows()).slice(before.length)).toEqual([{ org_id: codonic.id }]);
  });

  test('does not find one that is not there', async () => {
    expect(await app.staff.owner.refused('runner.get', { runner_id: missing })).toMatchObject({
      reason: 'not_found',
    });
  });

  test('is a function of the admin server alone', async () => {
    const read = `select * from app.runner_sessions(array['${ours.id}']::uuid[], '-infinity', 'infinity')`;
    await expect(app.database.pool('superseo_api').query(read)).rejects.toThrow('permission denied');
    // The role alone is not enough: the transaction has to be the admin server's.
    expect((await app.database.pool('superseo_admin').query(read)).rows).toEqual([]);
  });
});

describe('runner.policy_get', () => {
  test('answers the rules as the platform began with them, and what was changed since', async () => {
    const first = {
      oldest_release: null,
      most_releases_behind: 2,
      most_days_behind: 30,
      early_days: 7,
      offline_after_seconds: 30,
      cloud_after_minutes: 5,
      pass_seconds: 60,
      changed: null,
    };
    expect(await app.staff.support.ok('runner.policy_get', {})).toEqual(first);
    await buildPlatformSetting(app.build, {
      key: 'runner.policy',
      value: JSON.stringify({ oldest_release: '0.9.0', pass_seconds: 30 }),
      changed_by: staff.admin.identityId,
      changed_at: at(-1),
    });
    expect(await app.staff.support.ok('runner.policy_get', {})).toEqual({
      ...first,
      oldest_release: '0.9.0',
      pass_seconds: 30,
      changed: { by: staff.admin.email, at: at(-1).toISOString() },
    });
  });
});

describe('runner.policy_set', () => {
  const set = (input: AdminInput<'runner.policy_set'>) => app.staff.owner.ok('runner.policy_set', input);

  test('changes the rules that are named, and says whose work it stops', async () => {
    await set({ oldest_release: null, pass_seconds: 60 });
    const old = await buildRunner(app.build, {
      org_id: codonic.id,
      state: 'enrolled',
      version: '0.9.2',
      label: 'Behind',
    });
    // The other release that `stable` offers is 40 days old, and only the one that is behind is.
    await set({ most_days_behind: 60 });
    const input = { oldest_release: '0.9.3' };
    expect(await app.staff.owner.call('runner.policy_set', input)).toMatchObject({
      status: 'needs_confirm',
      would: {
        what: 'Changes oldest_release from none to 0.9.3, for every runner. 1 runner would get no work until updated, and 0 runners would get work again.',
      },
    });
    const policy = await app.staff.owner.ok('runner.policy_set', { ...input, reason: 'A hole in 0.9.2' });
    expect(policy).toMatchObject({
      oldest_release: '0.9.3',
      most_days_behind: 60,
      pass_seconds: 60,
      changed: { by: staff.owner.email, at: at(0).toISOString() },
    });
    expect(await app.staff.support.ok('runner.policy_get', {})).toEqual(policy);
    expect(await app.staff.support.ok('runner.get', { org_id: codonic.id, runner_id: old.id })).toMatchObject(
      {
        no_work: { reason: 'too_old' },
      },
    );
    const [audited] = (await app.audit('runner.policy_set')).slice(-1);
    expect(audited).toMatchObject({
      record_name: 'runner.policy',
      reason: 'A hole in 0.9.2',
      details: { changed: [{ key: 'oldest_release', from: null, to: '0.9.3' }], lose_work: 1 },
    });
    expect(await app.staff.owner.call('runner.policy_set', { oldest_release: null })).toMatchObject({
      would: {
        what: expect.stringContaining('0 runners would get no work until updated, and 1 runner would'),
      },
    });
  });

  test('does nothing when the rules stand like that already', async () => {
    const input = { pass_seconds: 45 };
    await set(input);
    const events = (await app.events(null)).length;
    expect(await app.staff.owner.call('runner.policy_set', input)).toMatchObject({
      would: { what: expect.stringContaining('Changes nothing') },
    });
    expect(await app.staff.owner.ok('runner.policy_set', input)).toMatchObject(input);
    expect((await app.events(null)).length).toBe(events);
  });

  test('refuses rules that no runner could meet, or that do not hold together', async () => {
    const refused = (input: Parameters<typeof set>[0]) => app.staff.owner.refused('runner.policy_set', input);
    expect(await refused({ oldest_release: '2.0.0' })).toMatchObject({ field: 'oldest_release' });
    expect(await refused({ oldest_release: 'newest' })).toMatchObject({ field: 'oldest_release' });
    expect(await refused({ offline_after_seconds: 301, cloud_after_minutes: 5 })).toMatchObject({
      field: 'offline_after_seconds',
    });
    await set({ offline_after_seconds: 120 });
    expect(await refused({ cloud_after_minutes: 1 })).toMatchObject({ field: 'cloud_after_minutes' });
    await set({ offline_after_seconds: 30 });
    expect(await refused({ reason: 'Nothing named' })).toMatchObject({ reason: 'invalid' });
  });
});

describe('runner.channel_set', () => {
  test('sets the channel, which decides what the runner is offered', async () => {
    const release = { kind: 'runner', signature: 'signed', state: 'offered' } as const;
    await buildRelease(app.build, { ...release, version: '0.9.5', channel: 'early', released_at: at(-24) });
    const one = await runner();
    const set = (update_channel: 'early' | 'stable' | 'pinned') =>
      app.staff.admin.ok('runner.channel_set', { ...one, update_channel });
    expect(await set('early')).toMatchObject({
      id: one.runner_id,
      update_channel: 'early',
      newest_version: '0.9.5',
      is_current: false,
    });
    const [audited] = (await app.audit('runner.channel_set')).slice(-1);
    expect(audited).toMatchObject({ details: { channel_before: 'stable', channel: 'early' } });
    const events = (await app.events()).length;
    expect(await set('early')).toMatchObject({ update_channel: 'early' });
    expect((await app.events()).length).toBe(events);
    expect(await set('pinned')).toMatchObject({ update_channel: 'pinned', newest_version: '0.9.4' });
  });

  test('refuses a runner that is gone, waits for its code or belongs to somebody else', async () => {
    const refused = (input: { org_id: string; runner_id: string }) =>
      app.staff.admin.refused('runner.channel_set', { ...input, update_channel: 'early' });
    expect(await refused(await runner({ state: 'revoked' }))).toMatchObject({ reason: 'state' });
    expect(await refused(await runner({ state: 'enrolling' }))).toMatchObject({ reason: 'state' });
    expect(await refused({ org_id: codonic.id, runner_id: theirs.id })).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('runner.refuse', () => {
  test('gives one runner no work until that is lifted, and tells its organization why', async () => {
    const one = await runner({ label: 'Leaky', online_since: at(-1) });
    const venue = await buildVenue(app.build, {});
    const account = await buildAccount(app.build, { org_id: codonic.id, venue_id: venue.id });
    const on = { org_id: codonic.id, account_id: account.id, runner_id: one.runner_id } as const;
    await buildBrowserProfile(app.build, { ...on, place: 'runner', state: 'ready' });
    const live = await buildBrowserSession(app.build, {
      ...on,
      place: 'runner',
      state: 'running',
      starting_at: at(0),
    });
    await buildBrowserSession(app.build, {
      org_id: codonic.id,
      account_id: account.id,
      state: 'queued',
      waits_for: 'runner',
    });
    const refuse = { ...one, refused: true, reason: 'It leaks memory' };
    const asked = await app.staff.admin.call('runner.refuse', refuse);
    expect(asked).toMatchObject({ status: 'needs_confirm' });
    expect(JSON.stringify(asked)).toContain(
      'Leaky of Codonic, which reads why. 1 session there may finish. 1 session waiting',
    );
    expect(await app.staff.admin.ok('runner.refuse', refuse)).toMatchObject({
      health: 'refused',
      no_work: { reason: 'refused' },
      refused: { by: staff.admin.email, at: at(0).toISOString(), reason: 'It leaks memory' },
    });
    // What runs there goes on.
    expect(await app.find('browser_sessions', live.id)).toMatchObject({ state: 'running' });
    expect(await app.as.viewer.ok('runner.get', { runner_id: one.runner_id })).toMatchObject({
      health: 'refused',
      no_work: { text: 'The platform gives it no work: It leaks memory' },
    });

    const events = (await app.events()).length;
    expect(await app.staff.admin.call('runner.refuse', refuse)).toMatchObject({
      would: { what: expect.stringContaining('Changes nothing') },
    });
    await app.staff.admin.ok('runner.refuse', refuse);
    expect((await app.events()).length).toBe(events);

    const lift = { ...one, refused: false, reason: 'It was updated' };
    expect(await app.staff.admin.call('runner.refuse', lift)).toMatchObject({
      would: { what: expect.stringContaining('Gives Leaky of Codonic work again. 1 session waiting') },
    });
    expect(await app.staff.admin.ok('runner.refuse', lift)).toMatchObject({
      health: 'online',
      gets_work: true,
      refused: null,
    });
    const [audited] = (await app.audit('runner.refuse')).slice(-1);
    expect(audited).toMatchObject({
      reason: 'It was updated',
      details: { refused: false, was_refused: true },
    });
  });

  test('refuses a runner that is gone', async () => {
    const gone = await runner({ state: 'revoked' });
    expect(
      await app.staff.admin.refused('runner.refuse', { ...gone, refused: true, reason: 'Too late' }),
    ).toMatchObject({ reason: 'state' });
  });
});

conforms('admin', 'runner', () => app, {
  'runner.list': () => ({}),
  'runner.get': () => ({ org_id: codonic.id, runner_id: ours.id }),
  'runner.policy_get': () => ({}),
  'runner.policy_set': () => ({ early_days: 9 }),
  'runner.channel_set': async () => ({ ...(await runner()), update_channel: 'early' as const }),
  'runner.refuse': async () => ({ ...(await runner()), refused: true, reason: 'It leaks memory' }),
});
