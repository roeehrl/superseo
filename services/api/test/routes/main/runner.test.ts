import { codonic, createTestApp, people, type TestApp, tidewater } from '@superseo/api/testing';
import {
  buildBrowserProfile,
  buildBrowserSession,
  buildHandoff,
  buildRecording,
  buildRunner,
  buildVaultEntry,
} from '@superseo/testing/builders/connections_browser';
import {
  buildPlanLimit,
  buildPlatformSetting,
  buildRelease,
} from '@superseo/testing/builders/mcp_events_platform';
import { buildTask } from '@superseo/testing/builders/plans';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildAccount, buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { enrollCodeHash } from '../../../src/domain/fleet/enroll.ts';
import { conforms } from '../../conforms.ts';

const org_id = codonic.id;
const hour = 3_600_000;
const missing = '00000000-0000-4000-8000-000000000001';

let app: TestApp;
let venue_id: string;
beforeAll(async () => {
  app = await createTestApp();
  venue_id = (await buildVenue(app.build, {})).id;
});
afterAll(() => app.close());

const query = (text: string, values: unknown[] = []) =>
  app.database.pool('superseo_owner').query(text, values);
const at = (hours: number) => new Date(app.clock.now().getTime() + hours * hour);
const enrolled = (more: Partial<Parameters<typeof buildRunner>[1]> = {}) =>
  buildRunner(app.build, { org_id, state: 'enrolled', online_since: at(-1), last_seen_at: at(0), ...more });
const account = (handle: string) => buildAccount(app.build, { org_id, venue_id, handle, label: 'Main' });

describe('runner.enroll_start', () => {
  test('makes a code that lasts 10 minutes, and keeps its hash alone', async () => {
    const { runner, code, expires_at } = await app.as.admin.ok('runner.enroll_start', {
      label: '  Mac mini, office ',
    });
    expect(runner).toMatchObject({
      label: 'Mac mini, office',
      health: 'enrolling',
      gets_work: false,
      no_work: { reason: 'enrolling' },
      enrolled: null,
      code_expires_at: expires_at,
      key_fingerprint: null,
      online_percent_7d: null,
    });
    expect(Date.parse(expires_at) - app.clock.now().getTime()).toBe(10 * 60_000);
    expect(code).toMatch(/^([2-9A-HJKMNP-TV-Z]{4}-){2}[2-9A-HJKMNP-TV-Z]{4}$/);

    const row = await app.find('runners', runner.id);
    expect(row).toMatchObject({ state: 'enrolling', enroll_started_by: people.omar.membershipId });
    // As a person types it on the machine.
    const typed = ` ${code?.toLowerCase().replaceAll('-', ' ')}`;
    expect(row?.enroll_code_hash).toEqual(enrollCodeHash(typed));
    const [audited] = (await app.audit('runner.enroll_start')).slice(-1);
    expect(audited).toMatchObject({ record_id: runner.id, record_name: 'Mac mini, office' });
    expect(JSON.stringify([audited, await app.events()])).not.toContain(code);
  });

  test('clears away the codes that ran out, and leaves the others', async () => {
    const old = await buildRunner(app.build, { org_id, enroll_expires_at: at(-1) });
    const still = await buildRunner(app.build, { org_id, enroll_expires_at: at(0.1) });
    const elsewhere = await buildRunner(app.build, { org_id: tidewater.id, enroll_expires_at: at(-1) });
    await app.as.owner.ok('runner.enroll_start', { label: 'Another' });
    expect(await app.find('runners', old.id)).toBeUndefined();
    expect(await app.find('runners', still.id)).toBeDefined();
    expect(await app.find('runners', elsewhere.id)).toBeDefined();
  });

  test('needs a name', async () => {
    expect(await app.as.admin.refused('runner.enroll_start', { label: '  ' })).toMatchObject({
      reason: 'invalid',
      field: 'label',
    });
  });
});

describe('the plan’s limit on runners', () => {
  const start = (label: string) => app.other.call('runner.enroll_start', { label });

  test('counts the codes that can still be used, also of calls at the same moment', async () => {
    await buildPlanLimit(app.build, { source: 'own', org_id: tidewater.id, key: 'runners', value: 1 });
    const answers = await Promise.all(['First', 'Second', 'Third'].map(start));
    expect(answers.map(({ status }) => status).sort()).toEqual(['ok', 'refused', 'refused']);
    expect(await app.other.refused('runner.enroll_start', { label: 'Fourth' })).toMatchObject({
      reason: 'limit',
      next: {
        text: expect.stringContaining('1 code that nobody has used yet'),
        retry_at: at(1 / 6).toISOString(),
      },
    });
    // A code that was revoked or that ran out gives its place back.
    const { items } = await app.other.ok('runner.list', { states: ['enrolling'] });
    await app.other.ok('runner.revoke', { runner_id: items[0]?.id ?? '' });
    const again = await app.other.ok('runner.enroll_start', { label: 'Fifth' });
    await query('update runners set enroll_expires_at = $1 where id = $2', [at(0), again.runner.id]);
    expect(await start('Sixth')).toMatchObject({ status: 'ok' });
    await query("delete from runners where org_id = $1 and state = 'enrolling'", [tidewater.id]);
  });

  test('counts the runners that are enrolled', async () => {
    await enrolled({ org_id: tidewater.id });
    expect(await app.other.refused('runner.enroll_start', { label: 'One more' })).toMatchObject({
      reason: 'limit',
      next: { text: expect.stringContaining('1 of 1 are used') },
    });
  });
});

describe('runner.list', () => {
  test('leaves out the revoked ones and the codes that ran out, unless they are asked for', async () => {
    const works = await enrolled({ label: 'Works' });
    const gone = await buildRunner(app.build, {
      org_id,
      state: 'revoked',
      revoked_by: people.dana.membershipId,
    });
    const lapsed = await buildRunner(app.build, { org_id, enroll_expires_at: at(-1) });
    const ids = (page: { items: { id: string }[] }) => page.items.map(({ id }) => id);
    const usual = ids(await app.as.viewer.ok('runner.list', {}));
    expect(usual).toContain(works.id);
    expect(usual).not.toContain(gone.id);
    expect(usual).not.toContain(lapsed.id);
    const { items } = await app.as.viewer.ok('runner.list', { states: ['revoked'] });
    expect(items).toMatchObject([
      {
        id: gone.id,
        health: 'revoked',
        no_work: { reason: 'revoked' },
        revoked: { by: { name: 'Dana Reyes' } },
      },
    ]);
    expect(ids(await app.as.viewer.ok('runner.list', { states: ['enrolling'] }))).not.toContain(lapsed.id);
  });

  test('comes in pages, the newest first', async () => {
    const all = await app.as.viewer.ok('runner.list', {});
    const first = await app.as.viewer.ok('runner.list', { limit: 1 });
    expect(first.items).toEqual(all.items.slice(0, 1));
    const second = await app.as.viewer.ok('runner.list', { cursor: first.next_cursor ?? '', limit: 200 });
    expect(second.items).toEqual(all.items.slice(1));
    expect(second.next_cursor).toBeNull();
  });
});

describe('the release of a runner', () => {
  const release = (version: string, channel: string, days: number, more = {}) =>
    buildRelease(app.build, {
      kind: 'runner',
      version,
      channel,
      signature: 'signed',
      state: 'offered',
      released_at: at(-24 * days),
      ...more,
    });
  const get = async (more: Parameters<typeof enrolled>[0]) =>
    app.as.viewer.ok('runner.get', { runner_id: (await enrolled(more)).id });

  beforeAll(async () => {
    await release('0.9.1', 'stable', 60);
    await release('0.9.2', 'stable', 20);
    await release('0.9.3', 'stable', 10);
    await release('0.9.10', 'stable', 5);
    await release('0.9.11', 'early', 1);
    await release('0.9.12', 'stable', 1, { state: 'withdrawn', withdrawn_at: at(0) });
  });

  test('is measured by the newest that its channel offers', async () => {
    expect(await get({ version: '0.9.10', release_digest: 'sha256:aa', signature_ok: true })).toMatchObject({
      newest_version: '0.9.10',
      is_current: true,
      gets_work: true,
      no_work: null,
      release: { digest: 'sha256:aa', signature_ok: true, released_at: at(-120).toISOString() },
    });
    expect(await get({ version: '0.9.10', update_channel: 'early' })).toMatchObject({
      newest_version: '0.9.11',
      is_current: false,
      gets_work: true,
    });
    expect(await get({ version: null })).toMatchObject({ is_current: null, gets_work: true });
  });

  test('gets no work when it is more than two releases or 30 days behind', async () => {
    expect(await get({ version: '0.9.2' })).toMatchObject({ is_current: false, gets_work: true });
    const old = await get({ version: '0.9.1' });
    expect(old).toMatchObject({ health: 'online', gets_work: false, no_work: { reason: 'behind' } });
    expect(old.no_work?.text).toContain('3 releases and 20 days behind. Update it to 0.9.10');
    await buildPlatformSetting(app.build, {
      key: 'runner.policy',
      value: JSON.stringify({ most_releases_behind: 50, most_days_behind: 19 }),
    });
    expect(await get({ version: '0.9.1' })).toMatchObject({ no_work: { reason: 'behind' } });
    await query('update platform_settings set value = $1 where key = $2', [
      { most_releases_behind: 50, oldest_release: '0.9.2' },
      'runner.policy',
    ]);
    const tooOld = await get({ version: '0.9.1' });
    expect(tooOld.no_work).toMatchObject({
      reason: 'too_old',
      text: 'It runs 0.9.1, and work goes to 0.9.2 and newer. Update it to 0.9.10.',
    });
    await query("delete from platform_settings where key = 'runner.policy'");
  });

  test('says why the platform gives it no work', async () => {
    expect(await get({ refused_at: at(0), refused_reason: 'It leaks memory' })).toMatchObject({
      health: 'refused',
      no_work: { reason: 'refused', text: 'The platform gives it no work: It leaks memory' },
    });
  });
});

describe('runner.get', () => {
  test('has the accounts it holds, what stays on it and its queue', async () => {
    const runner = await enrolled({
      enrolled_at: at(-24 * 30),
      enroll_started_by: people.omar.membershipId,
    });
    const other = await enrolled();
    const [b, a] = [await account('b-account'), await account('a-account')];
    const on = { org_id, runner_id: runner.id };
    const profile = await buildBrowserProfile(app.build, { ...on, account_id: a.id, state: 'ready' });
    await buildBrowserProfile(app.build, { ...on, account_id: b.id, state: 'needs_sign_in' });
    await buildBrowserProfile(app.build, { org_id, account_id: a.id, runner_id: other.id });
    await buildVaultEntry(app.build, { ...on, account_id: a.id });
    const product = await buildProduct(app.build, { org_id });
    const task = await buildTask(app.build, { org_id, product_id: product.id });
    const session = { ...on, account_id: a.id, profile_id: profile.id };
    const done = await buildBrowserSession(app.build, {
      ...session,
      state: 'finished',
      starting_at: at(-5),
      challenge_count: 2,
    });
    await buildRecording(app.build, { ...on, session_id: done.id });
    const live = await buildBrowserSession(app.build, {
      ...session,
      state: 'running',
      product_id: product.id,
      task_id: task.id,
    });
    const waits = (queued_at: Date, more = {}) =>
      buildBrowserSession(app.build, {
        org_id,
        account_id: a.id,
        waits_for: 'runner',
        queued_at,
        product_id: product.id,
        ...more,
      });
    const later = await waits(at(-1));
    const first = await waits(at(-2));
    await waits(at(-3), { waits_for: 'account' });

    const got = await app.as.viewer.ok('runner.get', { runner_id: runner.id });
    expect(got).toMatchObject({
      enrolled: { by: { name: people.omar.name }, at: at(-24 * 30).toISOString() },
      code_expires_at: null,
      holds: { profiles: 2, vault_entries: 1, recordings: 1 },
      sessions_live: 1,
      sessions_waiting: 2,
      accounts: [
        { handle: 'a-account', state: 'ready', sessions_28d: 2, challenged_28d: 1 },
        { handle: 'b-account', state: 'needs_sign_in', sessions_28d: 0, challenged_28d: 0 },
      ],
    });
    expect(got.queue.map(({ session_id }) => session_id)).toEqual([live.id, first.id, later.id]);
    expect(got.queue[0]).toMatchObject({
      state: 'running',
      account: { handle: 'a-account' },
      task: { id: task.id, title: task.title },
    });
    expect(got.key_fingerprint).toMatch(/^sha256:[0-9a-f]{64}$/);

    // The agent of one product sees that product's sessions alone.
    const agentOf = (productId: string) =>
      app.platformAgent('orchestrator', { productId }).ok('runner.get', { runner_id: runner.id });
    const second = await buildProduct(app.build, { org_id });
    expect(await agentOf(second.id)).toMatchObject({
      queue: [],
      sessions_live: 0,
      sessions_waiting: 0,
      accounts: [{ sessions_28d: 0 }, { sessions_28d: 0 }],
    });
    expect((await agentOf(product.id)).queue).toHaveLength(3);
  });

  test('has a sign-in that waits in the queue of the one runner it names', async () => {
    const [named, also] = [await enrolled(), await enrolled()];
    const { id: account_id } = await account('on-two-machines');
    const on = { org_id, account_id, place: 'runner' } as const;
    const profile = await buildBrowserProfile(app.build, { ...on, runner_id: named.id, state: 'signing_in' });
    await buildBrowserProfile(app.build, { ...on, runner_id: also.id, state: 'ready' });
    const signIn = await buildBrowserSession(app.build, {
      ...on,
      kind: 'sign_in',
      runner_id: named.id,
      profile_id: profile.id,
      state: 'queued',
      waits_for: 'runner',
      queued_at: at(-1),
    });
    const either = await buildBrowserSession(app.build, { org_id, account_id, waits_for: 'runner' });
    for (const [runner_id, ids] of [
      [named.id, [signIn.id, either.id]],
      [also.id, [either.id]],
    ] as const) {
      const got = await app.as.viewer.ok('runner.get', { runner_id });
      expect(got.queue.map(({ session_id }) => session_id)).toEqual(ids);
      expect(got.sessions_waiting).toBe(ids.length);
      // The platform counts the same.
      expect(await app.staff.support.ok('runner.get', { org_id, runner_id })).toMatchObject({
        sessions_waiting: ids.length,
      });
    }
  });

  test('says when it was off in the last 7 days, and what share of them it was online', async () => {
    const runner = await enrolled({
      enrolled_at: at(-24 * 60),
      online_since: null,
      offline_since: at(-2.4),
      offline_periods: JSON.stringify([
        { from: at(-24 * 20).toISOString(), until: at(-24 * 19).toISOString() },
        { from: at(-24 * 8).toISOString(), until: at(-24 * 7 + 14.4).toISOString() },
      ]),
    });
    expect(await app.as.viewer.ok('runner.get', { runner_id: runner.id })).toMatchObject({
      health: 'off',
      gets_work: true,
      online_percent_7d: 90,
      off_7d: [
        { from: at(-24 * 7).toISOString(), until: at(-24 * 7 + 14.4).toISOString() },
        { from: at(-2.4).toISOString(), until: null },
      ],
    });
    const never = await enrolled({ enrolled_at: at(-2), online_since: null });
    expect(await app.as.viewer.ok('runner.get', { runner_id: never.id })).toMatchObject({
      online_percent_7d: 0,
      off_7d: [{ from: at(-2).toISOString(), until: null }],
    });
  });

  test('shows health as numbers and short words, and nothing else a runner may write', async () => {
    const runner = await enrolled({
      health: JSON.stringify({ disk_free_percent: 41, browser: 'ready', tabs: ['https://private.example'] }),
      last_update: JSON.stringify({
        version: '0.9.2',
        at: at(-3).toISOString(),
        stayed: false,
        took_seconds: 48,
        back_to: '0.9.1',
      }),
    });
    expect(await app.as.viewer.ok('runner.get', { runner_id: runner.id })).toMatchObject({
      reported: { disk_free_percent: 41, browser: 'ready' },
      last_update: { stayed: false, back_to: '0.9.1' },
    });
    expect(JSON.stringify(await app.as.viewer.ok('runner.get', { runner_id: runner.id }))).not.toContain(
      'private.example',
    );
  });

  test('does not find one of another organization', async () => {
    const theirs = await buildRunner(app.build, { org_id: tidewater.id });
    for (const runner_id of [theirs.id, missing]) {
      expect(await app.as.owner.refused('runner.get', { runner_id })).toMatchObject({ reason: 'not_found' });
    }
  });
});

describe('runner.update', () => {
  test('changes the name, and does nothing when it is the same', async () => {
    const { id } = await enrolled({ label: 'Mac mini' });
    const update = (label: string) => app.as.admin.call('runner.update', { runner_id: id, label });
    expect(await update('  Rack 4 ')).toMatchObject({ status: 'ok', data: { id, label: 'Rack 4' } });
    expect(await app.find('runners', id)).toMatchObject({ label: 'Rack 4', state: 'enrolled' });
    const [audited] = (await app.audit('runner.update')).slice(-1);
    expect(audited).toMatchObject({
      record_id: id,
      details: { label_before: 'Mac mini', label: 'Rack 4' },
    });
    const events = (await app.events()).length;
    expect(await update('Rack 4')).toMatchObject({ status: 'ok' });
    expect((await app.events()).length).toBe(events);
    expect(await app.as.admin.refused('runner.update', { runner_id: id, label: ' ' })).toMatchObject({
      field: 'label',
    });
    expect(
      await app.as.admin.refused('runner.update', { runner_id: missing, label: 'Rack 5' }),
    ).toMatchObject({ reason: 'not_found' });
  });
});

describe('runner.revoke', () => {
  const signInTasks = async (accountId: string) =>
    (
      await query("select * from tasks where record_kind = 'account' and record_id = $1 and kind = $2", [
        accountId,
        'communities.account_setup',
      ])
    ).rows;
  const would = async (runner_id: string) => {
    const answer = await app.as.admin.call('runner.revoke', { runner_id });
    if (answer.status !== 'needs_confirm') throw new Error(JSON.stringify(answer));
    return answer.would.what;
  };

  test('refuses its key, ends its sessions and removes the sign-ins that it kept', async () => {
    const runner = await enrolled({ label: 'Lost laptop', offline_since: null });
    const other = await enrolled({ label: 'Stays' });
    const on = { org_id, runner_id: runner.id, place: 'runner' } as const;
    const [only, both, third, fourth] = [
      await account('only-here'),
      await account('two-places'),
      await account('waits'),
      await account('closes'),
    ];
    const signedIn = { ...on, state: 'ready', signed_in_at: at(-48) } as const;
    const profile = await buildBrowserProfile(app.build, { ...signedIn, account_id: only.id });
    await buildBrowserProfile(app.build, { ...signedIn, account_id: both.id });
    const kept = await buildBrowserProfile(app.build, {
      ...signedIn,
      runner_id: other.id,
      account_id: both.id,
    });
    await buildVaultEntry(app.build, { ...on, account_id: only.id });
    const keptEntry = await buildVaultEntry(app.build, {
      ...on,
      runner_id: other.id,
      account_id: both.id,
    });
    const product = await buildProduct(app.build, { org_id });
    const task = await buildTask(app.build, {
      org_id,
      product_id: product.id,
      state: 'needs_person',
      queue_group: 'unblock',
    });
    const renew = await buildTask(app.build, {
      org_id,
      product_id: product.id,
      state: 'needs_person',
      queue_group: 'unblock',
      kind: 'communities.account_setup',
      record_kind: 'browser_profile',
      record_id: profile.id,
    });
    const held = await buildBrowserSession(app.build, {
      ...on,
      account_id: only.id,
      profile_id: profile.id,
      state: 'handoff',
      product_id: product.id,
      task_id: task.id,
    });
    const handoff = await buildHandoff(app.build, { org_id, session_id: held.id, state: 'open' });
    const film = await buildRecording(app.build, { ...on, session_id: held.id, state: 'recording' });
    const closing = await buildBrowserSession(app.build, {
      ...on,
      account_id: fourth.id,
      state: 'closing',
      ends_as: 'finished',
      end_reason: 'goal_met',
    });
    const newProfile = await buildBrowserProfile(app.build, {
      ...on,
      account_id: third.id,
      state: 'signing_in',
    });
    const queued = await buildBrowserSession(app.build, {
      ...on,
      kind: 'sign_in',
      account_id: third.id,
      profile_id: newProfile.id,
      state: 'queued',
      waits_for: 'runner',
    });
    const waits = await buildBrowserSession(app.build, {
      org_id,
      account_id: only.id,
      state: 'queued',
      waits_for: 'runner',
    });
    const done = await buildBrowserSession(app.build, { ...on, account_id: only.id, state: 'finished' });
    const old = await buildRecording(app.build, {
      ...on,
      session_id: done.id,
      state: 'stored',
      ended_at: at(-1),
    });
    const elsewhere = await buildBrowserSession(app.build, {
      ...on,
      runner_id: other.id,
      account_id: both.id,
      state: 'running',
    });

    const said = await would(runner.id);
    expect(said).toContain('ends 3 sessions and removes 2 sign-ins and 1 vault entry');
    expect(said).toContain('Of the sessions, 1 sign-in that waits for this machine.');
    expect(said).toContain('1 recording on the machine can no longer be played.');
    expect(said).toContain('Signed in nowhere else: only-here. Their sessions wait until a person signs in');
    expect(await app.find('runners', runner.id)).toMatchObject({ state: 'enrolled' });

    const answer = await app.as.admin.ok('runner.revoke', { runner_id: runner.id });
    expect(answer).toMatchObject({
      runner: {
        health: 'revoked',
        no_work: { reason: 'revoked' },
        online_since: null,
        revoked: { by: { name: people.omar.name }, at: at(0).toISOString() },
        holds: { profiles: 0, vault_entries: 0, recordings: 0 },
        sessions_live: 0,
      },
      signed_out: [
        { account_id: only.id, handle: 'only-here', signed_in_elsewhere: false },
        { account_id: both.id, handle: 'two-places', signed_in_elsewhere: true },
      ],
      sessions_ended: 3,
      recordings_lost: 1,
    });
    expect(await app.find('runners', runner.id)).toMatchObject({
      state: 'revoked',
      revoked_by: people.omar.membershipId,
      offline_since: at(0),
    });
    const events = await app.events();
    for (const [id, state, name, state_before] of [
      [held.id, 'failed', 'session.failed', 'handoff'],
      [queued.id, 'stopped', 'session.stopped', 'queued'],
    ] as const) {
      expect(events.filter(({ record_id }) => record_id === id)).toMatchObject([
        { name, state_before, state_after: state },
      ]);
      expect(await app.find('browser_sessions', id)).toMatchObject({
        state,
        end_reason: 'place_lost',
        end_detail: 'The runner Lost laptop was revoked',
        ended_at: at(0),
        profile_id: null,
      });
    }
    expect(await app.find('browser_sessions', closing.id)).toMatchObject({ state: 'finished' });
    expect(await app.find('browser_sessions', elsewhere.id)).toMatchObject({ state: 'running' });
    expect(await app.find('handoffs', handoff.id)).toMatchObject({ state: 'cancelled' });
    for (const { id } of [film, old]) {
      expect(await app.find('recordings', id)).toMatchObject({ state: 'lost' });
    }
    expect(await app.as.member.ok('browser.recording_get', { recording_id: old.id })).toMatchObject({
      state: 'lost',
      is_kept: false,
    });
    expect(await app.find('tasks', task.id)).toMatchObject({ state: 'scheduled' });
    // The task to renew the sign-in that is gone is now about the account, in any place.
    expect(await signInTasks(only.id)).toMatchObject([{ id: renew.id, state: 'needs_person' }]);
    for (const { id } of [both, third, fourth]) expect(await signInTasks(id)).toEqual([]);
    // Its session waits for that, as one does while no sign-in of its account is ready (21 section 14.1).
    expect(await app.find('browser_sessions', waits.id)).toMatchObject({ state: 'queued' });
    expect(await app.find('browser_profiles', kept.id)).toBeDefined();
    expect(await app.find('vault_entries', keptEntry.id)).toBeDefined();
    const names = (await app.events()).slice(-14).map(({ name }) => name);
    expect(names).toEqual(expect.arrayContaining(['session.failed', 'session.finished', 'session.stopped']));
    const [audited] = (await app.audit('runner.revoke')).slice(-1);
    expect(audited).toMatchObject({
      record_id: runner.id,
      record_name: 'Lost laptop',
      details: { state_before: 'enrolled', sign_ins_removed: 2, sessions_ended: 3, recordings_lost: 1 },
    });
    expect(app.fakes.jobs.of('runway.compute')).not.toHaveLength(0);

    expect(await app.as.admin.refused('runner.revoke', { runner_id: runner.id })).toMatchObject({
      reason: 'state',
      next: { operation: 'runner.enroll_start' },
    });
  });

  test('asks for a new sign-in where no other place helps the account, and asks once', async () => {
    const product = await buildProduct(app.build, { org_id });
    const cloud = { org_id, place: 'cloud' } as const;
    const signed_in_at = at(-48);
    const renewals: string[] = [];
    const moves = await account('may-move');
    const revoke = async (account_ids: string[]) => {
      const { id: runner_id } = await enrolled({ label: 'Old laptop' });
      for (const account_id of account_ids) {
        const on = { org_id, runner_id, account_id, signed_in_at };
        const { id: record_id } = await buildBrowserProfile(app.build, { ...on, state: 'ready' });
        if (account_id !== moves.id) continue;
        const renew = await buildTask(app.build, {
          org_id,
          product_id: product.id,
          state: 'needs_person',
          queue_group: 'unblock',
          kind: 'communities.account_setup',
          record_kind: 'browser_profile',
          record_id,
        });
        renewals.push(renew.id);
      }
      return (await app.as.admin.ok('runner.revoke', { runner_id })).signed_out;
    };
    await buildBrowserProfile(app.build, { ...cloud, account_id: moves.id, state: 'ready', signed_in_at });
    const stays = await buildAccount(app.build, {
      org_id,
      venue_id,
      handle: 'may-not-move',
      runs_on: 'runner_only',
    });
    await buildBrowserProfile(app.build, { ...cloud, account_id: stays.id, state: 'ready', signed_in_at });
    expect(await revoke([moves.id, stays.id])).toMatchObject([
      { handle: 'may-move', signed_in_elsewhere: true },
      { handle: 'may-not-move', signed_in_elsewhere: false },
    ]);
    // Nothing is left to renew for the one that works on in the cloud.
    expect(await signInTasks(moves.id)).toEqual([]);
    expect(await app.find('tasks', renewals[0] ?? '')).toMatchObject({ state: 'cancelled' });
    expect(await signInTasks(stays.id)).toMatchObject([
      {
        state: 'needs_person',
        queue_group: 'unblock',
        title: 'Sign in again as may-not-move',
        reason: 'The runner Old laptop, which held its sign-in, was revoked',
      },
    ]);
    await revoke([stays.id]);
    expect(await signInTasks(stays.id)).toHaveLength(1);
  });

  test('cancels a code that nobody has used', async () => {
    const { runner } = await app.as.admin.ok('runner.enroll_start', { label: 'Never mind' });
    expect(await would(runner.id)).toContain('Cancels the one-time code of Never mind');
    expect(await app.as.admin.ok('runner.revoke', { runner_id: runner.id })).toMatchObject({
      runner: { health: 'revoked', enrolled: null },
      signed_out: [],
      sessions_ended: 0,
    });
    expect(await app.find('runners', runner.id)).toMatchObject({ enroll_code_hash: null });
  });

  test('does not find one that is not there', async () => {
    expect(await app.as.admin.refused('runner.revoke', { runner_id: missing })).toMatchObject({
      reason: 'not_found',
    });
  });
});

conforms('main', 'runner', () => app, {
  'runner.list': () => ({}),
  'runner.get': async () => ({ runner_id: (await enrolled()).id }),
  'runner.enroll_start': () => ({ label: 'Mac mini' }),
  'runner.update': async () => ({ runner_id: (await enrolled()).id, label: 'Renamed' }),
  'runner.revoke': async () => ({ runner_id: (await enrolled()).id }),
});
