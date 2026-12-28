import { codonic, people } from '@superseo/api/testing';
import type { MainInput } from '@superseo/api-contract/ops';
import { json } from '@superseo/db';
import {
  buildBrowserProfile,
  buildBrowserSession,
  buildConnection,
  buildHandoff,
  buildRunner,
  buildVaultEntry,
} from '@superseo/testing/builders/connections_browser';
import { buildApproval, buildPlacement, buildStandingApproval } from '@superseo/testing/builders/draft';
import { buildTask } from '@superseo/testing/builders/plans';
import { buildProduct } from '@superseo/testing/builders/product';
import {
  buildAccount,
  buildOrgVenueOverride,
  buildProductVenue,
  buildVenue,
} from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';
import { createBrowserApp, forgetQueued } from './browser/world.ts';

let app: Awaited<ReturnType<typeof createBrowserApp>>;
let pad: string;
let other: string;
const org_id = codonic.id;
const missing = '00000000-0000-4000-8000-000000000001';
/** What a jsonb column holds. */
const jsonb = (value: object) => json(value as never) as never;
const minute = 60_000;
const day = 86_400_000;
const ago = (ms: number) => new Date(app.clock.now().getTime() - ms);

beforeAll(async () => {
  app = await createBrowserApp();
  pad = (await buildProduct(app.build, { org_id, key: 'pad' })).id;
  other = (await buildProduct(app.build, { org_id, key: 'other' })).id;
});
afterAll(() => app.close());

const adding = async (values: object = {}): Promise<MainInput<'account.add'>> => ({
  venue_id: (await buildVenue(app.build)).id,
  handle: 'dana_builds',
  label: 'Dana',
  owner_id: null,
  runs_on: 'cloud_only',
  ...values,
});
/** An account that is old enough and was read an hour ago, at an entry that somebody verified. */
const account = async (values: object = {}, venue: object = {}) => {
  const place = await buildVenue(app.build, { verify_state: 'verified', ...venue });
  return buildAccount(app.build, {
    org_id,
    venue_id: place.id,
    created_on: '2020-01-01',
    standing: 'good',
    activity_read_at: ago(60 * minute),
    recent_activity: jsonb({ days: 30, posts: 20, promotional: 2 }),
    ...values,
  });
};
const get = (account_id: string) => app.as.viewer.ok('account.get', { account_id });
const posted = (row: { id: string; venue_id: string }, ms: number, values: object = {}) =>
  buildPlacement(app.build, {
    org_id,
    product_id: pad,
    venue_id: row.venue_id,
    account_id: row.id,
    posted_at: ago(ms),
    ...values,
  });

describe('account.add', () => {
  test('a member adds their own, on the network of the place they name', async () => {
    const network = await buildVenue(app.build, { network: 'reddit', name: 'Reddit' });
    const community = await buildVenue(app.build, { network: 'reddit', community: 'r/pads', name: 'r/pads' });
    const before = queuedRunway();
    const added = await app.as.member.ok('account.add', {
      venue_id: community.id,
      handle: 'u/Lin_K',
      label: 'Lin',
      note: 'Posts in the evening.',
      created_on: '2021-05-01',
      runs_on: 'runner_only',
    });
    expect(added).toMatchObject({
      venue_id: network.id,
      place: { id: network.id, name: 'Reddit', network: 'reddit', community: null },
      handle: 'u/Lin_K',
      label: 'Lin',
      note: 'Posts in the evening.',
      owner_id: people.lin.membershipId,
      owner: { id: people.lin.membershipId },
      created_on: '2021-05-01',
      runs_on: 'runner_only',
      activity_read_at: null,
      paused: null,
      removed: null,
      sign_ins: [],
      added: { by: { id: people.lin.membershipId } },
    });
    expect(queuedRunway()).toBe(before + 1);
    expect(app.fakes.jobs.of('collect.account_activity').at(-1)).toMatchObject({
      payload: { org_id, account_id: added.id },
    });
    // `Lin_K`, `@lin_k` and `u/Lin_K` are one account, and a member has one there.
    expect(
      await app.as.owner.refused('account.add', {
        venue_id: network.id,
        handle: '@lin_k',
        label: '',
        runs_on: 'cloud_only',
      }),
    ).toMatchObject({ reason: 'state' });
    expect(
      await app.as.member.refused('account.add', {
        venue_id: network.id,
        handle: 'lin_two',
        label: '',
        runs_on: 'cloud_only',
      }),
    ).toMatchObject({ reason: 'state' });
    // The organization's own are not counted.
    expect(
      await app.as.member.ok('account.add', {
        venue_id: network.id,
        handle: 'padapp',
        label: 'Pad',
        is_brand_account: true,
        runs_on: 'cloud_only',
      }),
    ).toMatchObject({ owner: null, owner_id: null, is_brand_account: true });
  });

  test('one that was removed is added again', async () => {
    const { venue_id } = await account({ handle: 'gone', removed_at: app.clock.now() });
    expect(await app.as.member.ok('account.add', await adding({ venue_id, handle: 'gone' }))).toMatchObject({
      removed: null,
    });
  });

  test('refuses a password, a place or an owner it does not know, and a day to come', async () => {
    const extra = { ...(await adding()), password: 'secret' } as MainInput<'account.add'>;
    expect(await app.as.member.refused('account.add', extra)).toMatchObject({ reason: 'invalid' });
    expect(await app.as.member.refused('account.add', await adding({ venue_id: missing }))).toMatchObject({
      reason: 'not_found',
    });
    const lone = await buildVenue(app.build, { community: 'r/alone' });
    expect(await app.as.member.refused('account.add', await adding({ venue_id: lone.id }))).toMatchObject({
      field: 'venue_id',
    });
    expect(
      await app.as.member.refused('account.add', await adding({ created_on: '2027-02-01' })),
    ).toMatchObject({ field: 'created_on' });
    expect(await app.as.member.call('account.add', await adding({ owner_id: missing }))).toMatchObject({
      status: 'refused',
    });
  });
});

describe('account.update', () => {
  test('changes what a person says about it, and nothing twice', async () => {
    const { id: account_id } = await account();
    const change = {
      account_id,
      label: 'Main',
      note: 'Weekdays only.',
      owner_id: people.dana.membershipId,
      runs_on: 'runner_only' as const,
    };
    expect(await app.as.member.ok('account.update', change)).toMatchObject({
      label: 'Main',
      note: 'Weekdays only.',
      owner: { id: people.dana.membershipId },
      runs_on: 'runner_only',
    });
    const before = (await app.events()).length;
    await app.as.member.ok('account.update', change);
    expect((await app.events()).length).toBe(before);
    expect(await app.as.member.ok('account.update', { account_id, owner_id: null })).toMatchObject({
      owner: null,
      label: 'Main',
    });
  });

  test('who may be asked and where it runs move "Runs alone until", and its label does not', async () => {
    const { id: account_id } = await account();
    const queues = async (values: object) => {
      const before = queuedRunway();
      await app.as.member.ok('account.update', { account_id, ...values });
      return queuedRunway() - before;
    };
    expect(await queues({ label: 'Another', note: 'A note' })).toBe(0);
    expect(await queues({ owner_id: people.lin.membershipId })).toBe(1);
    expect(await queues({ runs_on: 'runner_only' })).toBe(1);
    expect(await queues({ runs_on: 'runner_only' })).toBe(0);
  });

  test('refuses an owner who has another there, and an account that was removed', async () => {
    const first = await account({ owner_id: people.dana.membershipId });
    const second = await buildAccount(app.build, { org_id, venue_id: first.venue_id });
    expect(
      await app.as.member.refused('account.update', {
        account_id: second.id,
        owner_id: people.dana.membershipId,
      }),
    ).toMatchObject({ reason: 'state' });
    const gone = await account({ removed_at: app.clock.now() });
    for (const refusal of [
      await app.as.member.refused('account.update', { account_id: gone.id, label: 'x' }),
      await app.as.member.refused('account.standing_check', { account_id: gone.id }),
    ])
      expect(refusal).toMatchObject({ reason: 'state' });
    expect(await app.as.member.refused('account.update', { account_id: missing, label: 'x' })).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('account.standing_check', () => {
  test('asks for a reading, and changes nothing itself', async () => {
    const row = await account({ standing: 'restricted', standing_reason: 'Warned' });
    expect(await app.as.member.ok('account.standing_check', { account_id: row.id })).toMatchObject({
      account_id: row.id,
      standing: 'restricted',
      last_read_at: ago(60 * minute).toISOString(),
      asked_at: app.clock.now().toISOString(),
    });
    expect(app.fakes.jobs.of('collect.account_activity').at(-1)).toMatchObject({
      payload: { org_id, account_id: row.id },
    });
  });
});

describe('the pace of an account', () => {
  test('counts what promotes, and says when the next may go', async () => {
    const row = await account();
    expect((await get(row.id)).pacing).toMatchObject({
      day: { used: 0, most: 1, left: 1 },
      week: { used: 0, most: 3, left: 3 },
      gap_minutes: 30,
      last_post_at: null,
      is_halved: false,
      next_free_at: app.clock.now().toISOString(),
      held_by: [],
    });
    await posted(row, 2 * 60 * minute, { is_promotional: true });
    await posted(row, 10 * minute, { is_promotional: false });
    const parent = await posted(row, 3 * day, { is_promotional: true });
    await posted(row, minute, { is_promotional: true, parent_placement_id: parent.id });
    const shown = await get(row.id);
    expect(shown.pacing).toMatchObject({
      day: { used: 1, most: 1, left: 0 },
      week: { used: 2, most: 3, left: 1 },
      last_post_at: ago(10 * minute).toISOString(),
      next_free_at: new Date(app.clock.now().getTime() + 22 * 60 * minute).toISOString(),
    });
    // Of 20 posts 2 were promotional, and one post and one reply that promote came since the reading.
    expect(shown.promotional_share).toBeCloseTo(3 / 22, 3);
    expect(shown.promotional_limit).toEqual({ percent: 20, is_under: false, days: 30, is_over: false });
    expect(shown.placements).toHaveLength(4);
  });

  test('takes the numbers of the entry, and the stricter ones of the organization', async () => {
    const venue = { pacing: jsonb({ account_per_day: 4, account_per_week: 9, minutes_after_last_post: 60 }) };
    const row = await account({}, venue);
    expect((await get(row.id)).pacing).toMatchObject({
      day: { most: 4 },
      week: { most: 9 },
      gap_minutes: 60,
    });
    await buildOrgVenueOverride(app.build, {
      org_id,
      venue_id: row.venue_id,
      pacing: jsonb({ account_per_day: 2 }),
    });
    expect((await get(row.id)).pacing).toMatchObject({ day: { most: 2 }, week: { most: 9 } });
    // Nobody verified this one, so it gives no more room than the platform does.
    const loose = await account({}, { ...venue, verify_state: 'unverified' });
    expect((await get(loose.id)).pacing).toMatchObject({ day: { most: 1 }, week: { most: 3 } });
  });

  test('is halved where the platform posts as the person', async () => {
    const row = await account();
    const { id: venue_id } = await buildVenue(app.build, { name: 'Somewhere else' });
    await buildOrgVenueOverride(app.build, {
      org_id,
      venue_id,
      autopost: jsonb({
        [row.id]: { by: people.dana.membershipId, at: app.clock.now().toISOString() },
      }),
    });
    expect(await get(row.id)).toMatchObject({
      posts_as_you: [{ id: venue_id, name: 'Somewhere else' }],
      pacing: { is_halved: false },
    });
    // Where the switch is on for the whole network, its pace is halved.
    const near = await account({}, { pacing: jsonb({ account_per_day: 4, account_per_week: 1 }) });
    await buildOrgVenueOverride(app.build, {
      org_id,
      venue_id: near.venue_id,
      autopost: jsonb({
        [near.id]: { by: people.dana.membershipId, at: app.clock.now().toISOString() },
      }),
    });
    await posted(near, 10 * day, { is_promotional: true });
    // One in 7 days that is halved is one in 14.
    expect((await get(near.id)).pacing).toMatchObject({
      is_halved: true,
      day: { most: 1 },
      week: { used: 1, most: 1, left: 0 },
      next_free_at: new Date(app.clock.now().getTime() + 4 * day).toISOString(),
    });
    // An answer in a thread counts there too.
    const parent = await posted(near, 9 * day, { is_promotional: false });
    await posted(near, 60 * minute, { route: 'browser', parent_placement_id: parent.id });
    expect((await get(near.id)).pacing).toMatchObject({ day: { used: 1, left: 0 } });
  });

  test('the cap of the organization is not halved with that of the entry', async () => {
    const paceOf = async (entry: number, own: number) => {
      const row = await account({}, { pacing: jsonb({ account_per_week: entry }) });
      await buildOrgVenueOverride(app.build, {
        org_id,
        venue_id: row.venue_id,
        pacing: jsonb({ account_per_week: own }),
        autopost: jsonb({ [row.id]: { by: people.dana.membershipId, at: app.clock.now().toISOString() } }),
      });
      return (await get(row.id)).pacing.week.most;
    };
    expect(await paceOf(6, 3)).toBe(3);
    expect(await paceOf(6, 2)).toBe(2);
    expect(await paceOf(4, 3)).toBe(2);
    expect(await paceOf(1, 1)).toBe(1);
  });

  test('says what holds it', async () => {
    const held = async (values: object) => (await get((await account(values)).id)).pacing;
    expect(await held({ created_on: '2027-01-02' })).toMatchObject({
      held_by: ['too_young'],
      next_free_at: '2027-02-01T00:00:00.000Z',
    });
    expect(await held({ standing: 'restricted' })).toMatchObject({
      held_by: ['restricted'],
      next_free_at: null,
    });
    expect(await held({ removed_at: app.clock.now() })).toMatchObject({ held_by: ['removed'] });
    expect(await held({ recent_activity: jsonb({ days: 30, posts: 4, promotional: 2 }) })).toMatchObject({
      held_by: ['share'],
      next_free_at: null,
    });
    const paused = await account({ paused_at: app.clock.now(), paused_by: people.dana.membershipId });
    expect(await get(paused.id)).toMatchObject({
      paused: { by: { id: people.dana.membershipId } },
      pacing: { held_by: ['paused'] },
    });
  });

  test('stops at a removal or a warning, until a person looked', async () => {
    const row = await account();
    const removal = await posted(row, 2 * day, { state: 'removed', removed_at: ago(day) });
    expect(await get(row.id)).toMatchObject({
      stopped: { at: ago(day).toISOString(), why: 'removal', placement_id: removal.id },
      pacing: { held_by: ['stopped'], next_free_at: null },
    });
    const warned = { posts: 20, promotional: 0, warned_at: ago(day).toISOString() };
    expect(await get((await account({ recent_activity: jsonb(warned) })).id)).toMatchObject({
      stopped: { why: 'warning', placement_id: null },
    });
    const cleared = { ...warned, cleared_at: ago(minute).toISOString() };
    expect(await get((await account({ recent_activity: jsonb(cleared) })).id)).toMatchObject({
      stopped: null,
      pacing: { held_by: [] },
    });
  });
});

describe('account.get and account.list', () => {
  test('shows its sign-ins, sessions, codes and history', async () => {
    const row = await account();
    const profile = await buildBrowserProfile(app.build, {
      org_id,
      account_id: row.id,
    });
    const session = await buildBrowserSession(app.build, {
      org_id,
      product_id: pad,
      account_id: row.id,
      profile_id: profile.id,
      codes_from_authenticator: 2,
      codes_from_mailbox: 1,
    });
    // One for a code, and one for something that is not in the approved payload, which is no sign-in.
    for (const reason of ['sms_code', 'outside_payload'])
      await buildHandoff(app.build, { org_id, session_id: session.id, reason, state: 'returned' });
    await app.as.member.ok('account.update', { account_id: row.id, label: 'New' });
    const shown = await get(row.id);
    expect(shown).toMatchObject({
      sign_ins: [{ id: profile.id }],
      codes_28_days: { from_authenticator: 2, from_mailbox: 1, handoffs: [{ reason: 'sms_code', count: 1 }] },
      sessions: [{ account: { id: row.id } }],
      history: [{ what: 'account.update', by: { id: people.lin.membershipId } }],
    });
    // The page of one product does not show the sessions and the posts of another.
    await posted(row, day, { product_id: other });
    expect(
      await app.platformAgent('listener', { productId: other }).call('account.get', { account_id: row.id }),
    ).toMatchObject({ status: 'ok', data: { sessions: [], placements: [{ product: { id: other } }] } });
  });

  test('filters and pages', async () => {
    const venue = await buildVenue(app.build);
    const community = await buildVenue(app.build, { network: venue.network, community: 'inside' });
    const own = (values: object = {}) => buildAccount(app.build, { org_id, venue_id: venue.id, ...values });
    const a = await own({ owner_id: people.dana.membershipId, standing: 'good' });
    const b = await own({ standing: 'restricted' });
    const c = await own({ removed_at: app.clock.now() });
    const d = await own();
    const ids = async (values: object) =>
      (await app.as.viewer.ok('account.list', { venue_id: community.id, ...values })).items
        .map(({ id }) => id)
        .sort();
    expect(await ids({})).toEqual([a.id, b.id, d.id].sort());
    expect(await ids({ with_removed: true })).toEqual([a.id, b.id, c.id, d.id].sort());
    expect(await ids({ owner_id: people.dana.membershipId })).toEqual([a.id]);
    expect(await ids({ standing: 'restricted' })).toEqual([b.id]);
    // One that only another product posts with is left out.
    await buildProductVenue(app.build, { org_id, product_id: other, venue_id: venue.id, account_id: b.id });
    expect(await ids({ product_id: pad })).toEqual([a.id, d.id].sort());
    expect(await ids({ product_id: other })).toEqual([a.id, b.id, d.id].sort());
    const first = await app.as.viewer.ok('account.list', { venue_id: venue.id, limit: 2 });
    const second = await app.as.viewer.ok('account.list', {
      venue_id: venue.id,
      limit: 2,
      cursor: first.next_cursor ?? '',
    });
    expect([first.items.length, second.items.length, second.next_cursor]).toEqual([2, 1, null]);
    expect(await app.as.viewer.refused('account.list', { venue_id: missing })).toMatchObject({
      reason: 'not_found',
    });
  });
});

/* --------------------------------------------------------------------------------- the person decides */

const taskFor = (row: { id: string; venue_id: string }, values: object = {}) =>
  buildTask(app.build, {
    org_id,
    product_id: pad,
    venue_id: row.venue_id,
    account_id: row.id,
    kind: 'communities.community_post',
    state: 'scheduled',
    ...values,
  });
const standingFor = (row: { id: string; venue_id: string }, values: object = {}) =>
  buildStandingApproval(app.build, {
    org_id,
    product_id: pad,
    venue_id: row.venue_id,
    account_id: row.id,
    state: 'active',
    ...given(),
    ...values,
  });
const given = () => ({
  given_by: people.dana.membershipId,
  given_at: app.clock.now(),
  starts_at: app.clock.now(),
  examples: jsonb([{}, {}, {}]),
});
const eventsOf = async (id: string) =>
  (await app.events()).filter(({ record_id }) => record_id === id).map(({ name }) => name);
const looksFor = async (id: string) =>
  (
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('tasks').selectAll().where('record_id', '=', id).execute(),
    )
  ).filter(({ kind }) => kind === 'communities.standing_check');
const queuedRunway = () => app.fakes.jobs.of('runway.compute').length;

describe('account.standing_report', () => {
  test('a warning stops the account until a person decides', async () => {
    const row = await account();
    const planned = await taskFor(row);
    const asked = await taskFor(row, { state: 'needs_person', queue_group: 'post_by_hand' });
    const elsewhere = await taskFor(await account());
    const standing = await standingFor(row);
    const answer = await app.as.member.ok('account.standing_report', {
      account_id: row.id,
      saw: 'warning',
      note: 'A moderator wrote to us',
    });
    expect(answer).toMatchObject({
      standing: 'limited',
      standing_reason: 'A person saw a warning: A moderator wrote to us',
      standing_at: app.clock.now().toISOString(),
      stopped: { why: 'warning', at: app.clock.now().toISOString(), placement_id: null },
      pacing: { held_by: ['stopped'], next_free_at: null },
      standing_approvals_paused: [standing.id],
      tasks_held: 1,
    });
    expect(await app.find('tasks', planned.id)).toMatchObject({ state: 'held' });
    expect(await app.find('tasks', asked.id)).toMatchObject({ state: 'needs_person' });
    expect(await app.find('tasks', elsewhere.id)).toMatchObject({ state: 'scheduled' });
    expect(await app.find('standing_approvals', standing.id)).toMatchObject({
      state: 'paused',
      trip: 'account_warning',
    });
    // The rest of what was read stays.
    expect((await app.find('accounts', row.id))?.recent_activity).toEqual({
      days: 30,
      posts: 20,
      promotional: 2,
      warned_at: app.clock.now().toISOString(),
    });
    expect(await looksFor(row.id)).toMatchObject([{ state: 'needs_person', product_id: pad }]);
    expect(await eventsOf(row.id)).toEqual(['account.standing_changed']);
    expect(app.fakes.jobs.of('collect.account_activity').at(-1)).toMatchObject({
      payload: { org_id, account_id: row.id },
    });
    expect((await get(row.id)).history).toEqual([
      {
        at: app.clock.now().toISOString(),
        what: 'account.standing_changed',
        by: expect.objectContaining({ id: people.lin.membershipId }),
        reported: { saw: 'warning', note: 'A moderator wrote to us' },
      },
    ]);
  });

  test('each thing that is seen has its standing, and a second one asks nobody again', async () => {
    const row = await account();
    await taskFor(row);
    const report = async (saw: MainInput<'account.standing_report'>['saw']) =>
      (await app.as.member.ok('account.standing_report', { account_id: row.id, saw })).standing;
    expect(await report('hold')).toBe('limited');
    expect(await report('verification')).toBe('limited');
    expect(await report('restriction')).toBe('restricted');
    expect(await report('warning')).toBe('restricted');
    expect(await looksFor(row.id)).toHaveLength(1);
    // All is well with its standing, and it is still a person who lets it go on.
    expect(await report('all_well')).toBe('good');
    expect((await get(row.id)).stopped).toMatchObject({ why: 'warning' });
    expect(await report('all_well')).toBe('good');
  });

  test('refuses one that was removed or is not there', async () => {
    const row = await account({ removed_at: app.clock.now() });
    for (const [account_id, reason] of [
      [row.id, 'state'],
      [missing, 'not_found'],
    ] as const)
      for (const name of ['account.pause', 'account.resume', 'account.remove'] as const)
        expect(await app.as.admin.refused(name, { account_id }), name).toMatchObject({ reason });
    expect(
      await app.as.member.refused('account.standing_report', { account_id: row.id, saw: 'hold' }),
    ).toMatchObject({ reason: 'state' });
    expect(
      await app.as.admin.refused('account.code_source_set', { account_id: row.id, code_source: 'none' }),
    ).toMatchObject({ reason: 'state' });
  });
});

test('the breakpoint for a new account holds its first use, and not what is said about it', async () => {
  const { breakpoints } = (await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .updateTable('org_settings')
      .set({ breakpoints: jsonb({ new_account: { set_by: null, set_at: '2027-01-12T09:00:00.000Z' } }) })
      .where('org_id', '=', org_id)
      .returning('breakpoints')
      .executeTakeFirstOrThrow(),
  )) as { breakpoints: object };
  expect(Object.keys(breakpoints)).toEqual(['new_account']);
  try {
    const { id: account_id } = await account({ first_used_at: null });
    const { operate } = app.agent;
    await operate.ok('account.update', { account_id, label: 'New here' });
    await operate.ok('account.standing_report', { account_id, saw: 'all_well', note: 'It is there.' });
    // An agent that sees something wrong can stop at once.
    expect(await operate.ok('account.pause', { account_id })).toMatchObject({ paused: expect.any(Object) });
  } finally {
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('org_settings')
        .set({ breakpoints: jsonb({}) })
        .where('org_id', '=', org_id)
        .execute(),
    );
  }
});

describe('account.pause and account.resume', () => {
  test('all work for the account stops, and goes on', async () => {
    const row = await account();
    const planned = await taskFor(row);
    const other_reason = await taskFor(row, { state: 'held', held_reason: 'The product is paused' });
    const profile = await buildBrowserProfile(app.build, { org_id, account_id: row.id, state: 'ready' });
    const session = (values: object) =>
      buildBrowserSession(app.build, {
        org_id,
        product_id: pad,
        account_id: row.id,
        profile_id: profile.id,
        ...values,
      });
    const waiting = await session({ kind: 'signed_in', state: 'queued', waits_for: 'account' });
    const running = await session({ kind: 'signed_in', state: 'running' });
    const signing = await session({ kind: 'sign_in', state: 'queued', waits_for: 'account' });
    const before = queuedRunway();
    expect(await app.as.member.ok('account.pause', { account_id: row.id })).toMatchObject({
      paused: { by: { id: people.lin.membershipId }, at: app.clock.now().toISOString() },
      pacing: { held_by: ['paused'], next_free_at: null },
      tasks_held: 1,
      sessions_stopped: 2,
    });
    expect(queuedRunway()).toBeGreaterThan(before);
    expect(await app.find('tasks', planned.id)).toMatchObject({
      state: 'held',
      held_reason: 'Its account is paused.',
    });
    expect(await app.find('browser_sessions', waiting.id)).toMatchObject({
      state: 'stopped',
      end_reason: 'person_stopped',
    });
    expect(await app.find('browser_sessions', running.id)).toMatchObject({ state: 'closing' });
    expect(await app.find('browser_sessions', signing.id)).toMatchObject({ state: 'queued' });
    // A second pause keeps who did it and when.
    expect(await app.as.owner.ok('account.pause', { account_id: row.id })).toMatchObject({
      paused: { by: { id: people.lin.membershipId } },
      tasks_held: 0,
    });
    const question = await app.as.member.call('account.resume', { account_id: row.id });
    expect(question).toMatchObject({ status: 'needs_confirm' });
    expect(JSON.stringify(question)).toContain('1 task is planned again');
    expect(await app.as.member.ok('account.resume', { account_id: row.id })).toMatchObject({
      paused: null,
      pacing: { held_by: [] },
      tasks_released: 1,
    });
    expect(await app.find('tasks', planned.id)).toMatchObject({ state: 'scheduled' });
    expect(await app.find('tasks', other_reason.id)).toMatchObject({ state: 'held' });
    expect(await eventsOf(row.id)).toEqual(['account.pause', 'account.resume']);
    expect(await eventsOf(planned.id)).toEqual(['task.held', 'task.released']);
  });

  test('a pause ends a session that is starting, and one that is held for a person', async () => {
    const pausedWith = async (state: 'starting' | 'handoff', handoff?: object) => {
      const row = await account();
      const session = await buildBrowserSession(app.build, {
        org_id,
        product_id: pad,
        account_id: row.id,
        kind: 'signed_in',
        state,
        ...(state === 'starting' ? { place: 'cloud' } : {}),
      });
      const held =
        handoff === undefined
          ? undefined
          : await buildHandoff(app.build, { org_id, session_id: session.id, reason: 'captcha', ...handoff });
      expect(await app.as.member.ok('account.pause', { account_id: row.id })).toMatchObject({
        sessions_stopped: 1,
      });
      expect(await eventsOf(row.id)).toEqual(['account.pause']);
      return {
        session: await app.find('browser_sessions', session.id),
        events: await eventsOf(session.id),
        handoff: held === undefined ? undefined : await app.find('handoffs', held.id),
      };
    };
    const why = {
      end_reason: 'person_stopped',
      end_detail: 'Its account was paused',
      closed_by: people.lin.membershipId,
    };
    expect(await pausedWith('starting')).toMatchObject({
      session: { state: 'failed', ...why },
      events: ['session.failed'],
    });
    for (const handoff of [{}, { state: 'taken', taken_by: people.dana.membershipId }])
      expect(await pausedWith('handoff', handoff)).toMatchObject({
        session: { state: 'closing', ends_as: 'stopped', ...why },
        events: ['session.closing'],
        handoff: { state: 'cancelled' },
      });
  });

  test('a person lets it go on after a warning, a removal and a post over its pace', async () => {
    const row = await account({ over_pace_at: ago(day) });
    await buildProductVenue(app.build, {
      org_id,
      product_id: pad,
      venue_id: row.venue_id,
      account_id: row.id,
    });
    const standing = await standingFor(row);
    await app.as.member.ok('account.standing_report', { account_id: row.id, saw: 'restriction' });
    await posted(row, 2 * day, { state: 'removed', removed_at: ago(minute) });
    expect((await get(row.id)).stopped).toMatchObject({ why: 'removal' });
    const late = await taskFor(row, {
      state: 'held',
      held_reason: 'Its account went over the pace of this place with a post by hand.',
    });
    const question = JSON.stringify(await app.as.member.call('account.resume', { account_id: row.id }));
    for (const words of ['after its post was removed', 'still restricts it', '1 standing approval stays'])
      expect(question).toContain(words);
    expect(await app.as.member.ok('account.resume', { account_id: row.id })).toMatchObject({
      stopped: null,
      over_pace_at: null,
      standing: 'restricted',
      tasks_released: 1,
    });
    expect(await app.find('tasks', late.id)).toMatchObject({ state: 'scheduled' });
    expect(await app.find('standing_approvals', standing.id)).toMatchObject({ state: 'paused' });
    expect((await looksFor(row.id)).map(({ state }) => state)).toEqual(['done']);
    // What happens later stops it again.
    app.clock.advance(minute);
    await app.as.member.ok('account.standing_report', { account_id: row.id, saw: 'warning' });
    expect((await get(row.id)).stopped).toMatchObject({ why: 'warning' });
  });

  test('changes nothing where nothing holds it back', async () => {
    const row = await account();
    expect(JSON.stringify(await app.as.member.call('account.resume', { account_id: row.id }))).toContain(
      'nothing changes',
    );
    await app.as.member.ok('account.resume', { account_id: row.id });
    expect(await eventsOf(row.id)).toEqual([]);
  });
});

describe('account.remove', () => {
  test('ends its work, its sign-ins and its secrets, and keeps its placements', async () => {
    const row = await account({ code_source: 'authenticator' });
    const placement = await posted(row, day);
    const planned = await taskFor(row);
    const approvedTask = await taskFor(row, { state: 'sending' });
    const standing = await standingFor(row);
    const pending = await buildApproval(app.build, { org_id, product_id: pad, account_id: row.id });
    const approved = await buildApproval(app.build, {
      org_id,
      product_id: pad,
      account_id: row.id,
      task_id: approvedTask.id,
      state: 'approved',
      ...yes(),
    });
    const runner = await buildRunner(app.build, { org_id, state: 'enrolled', online_since: app.clock.now() });
    const revoked = await buildRunner(app.build, { org_id, state: 'revoked' });
    const cloud = await buildBrowserProfile(app.build, { org_id, account_id: row.id, state: 'ready' });
    const local = await buildBrowserProfile(app.build, {
      org_id,
      account_id: row.id,
      place: 'runner',
      runner_id: runner.id,
      state: 'ready',
    });
    const gone = await buildBrowserProfile(app.build, {
      org_id,
      account_id: row.id,
      place: 'runner',
      runner_id: revoked.id,
      state: 'needs_sign_in',
    });
    const secret = await buildVaultEntry(app.build, { org_id, account_id: row.id, runner_id: runner.id });
    const inCloud = await buildVaultEntry(app.build, { org_id, account_id: row.id, kind: 'totp_seed' });
    const signIn = await buildTask(app.build, {
      org_id,
      product_id: pad,
      kind: 'communities.account_setup',
      state: 'needs_person',
      queue_group: 'unblock',
      record_kind: 'browser_profile',
      record_id: gone.id,
    });
    const place = await buildVenue(app.build);
    await buildOrgVenueOverride(app.build, {
      org_id,
      venue_id: place.id,
      autopost: jsonb({ [row.id]: { by: people.dana.membershipId, at: app.clock.now().toISOString() } }),
    });
    const queued = await buildBrowserSession(app.build, {
      org_id,
      product_id: pad,
      account_id: row.id,
      profile_id: cloud.id,
      kind: 'signed_in',
      state: 'queued',
      waits_for: 'account',
    });
    app.machines.told.length = 0;
    const question = await app.as.admin.call('account.remove', { account_id: row.id });
    expect(question).toMatchObject({ status: 'needs_confirm' });
    for (const words of [
      '3 sign-ins',
      '2 secrets',
      '3 tasks',
      '2 requests',
      '1 standing approval',
      'placements stay',
    ])
      expect(JSON.stringify(question)).toContain(words);
    expect(app.machines.told).toEqual([]);
    const answer = await app.as.admin.ok('account.remove', { account_id: row.id });
    expect(answer).toMatchObject({
      removed: { by: { id: people.omar.membershipId }, at: app.clock.now().toISOString() },
      code_source: 'none',
      sign_ins: [],
      posts_as_you: [],
      ended: { tasks: 3, requests: 2, standing_approvals: 1, sign_ins: 3, vault_entries: 2 },
    });
    expect(answer.on_runners.toSorted((a, b) => b.result.localeCompare(a.result))).toEqual([
      { runner_id: revoked.id, result: 'out_of_reach' },
      { runner_id: runner.id, result: 'being_removed' },
    ]);
    // Nothing is told while the removal could still be undone.
    expect(app.machines.told).toEqual([]);
    await forgetQueued(app);
    expect(app.machines.told).toEqual(
      expect.arrayContaining([
        { runner_id: null, message: { kind: 'profile_reset', profile_id: cloud.id } },
        { runner_id: runner.id, message: { kind: 'profile_reset', profile_id: local.id } },
        { runner_id: runner.id, message: { kind: 'vault_remove', vault_entry_id: secret.id } },
      ]),
    );
    expect(app.machines.told).toHaveLength(3);
    for (const id of [planned.id, approvedTask.id, signIn.id])
      expect(await app.find('tasks', id)).toMatchObject({
        state: 'cancelled',
        cancel_reason: 'Its account was removed',
      });
    for (const id of [pending.id, approved.id])
      expect(await app.find('approvals', id)).toMatchObject({ state: 'cancelled' });
    expect(await app.find('standing_approvals', standing.id)).toMatchObject({ state: 'ended' });
    expect(await app.find('browser_sessions', queued.id)).toMatchObject({ state: 'stopped' });
    for (const id of [cloud.id, local.id, gone.id])
      expect(await app.find('browser_profiles', id)).toBeUndefined();
    for (const id of [secret.id, inCloud.id]) expect(await app.find('vault_entries', id)).toBeUndefined();
    expect(await app.find('placements', placement.id)).toMatchObject({
      account_id: row.id,
      state: 'recorded',
    });
    expect(await eventsOf(row.id)).toEqual(['account.remove']);
    expect(await app.as.admin.refused('account.remove', { account_id: row.id })).toMatchObject({
      reason: 'state',
    });
  });

  test('a runner that is off removes them when it is back', async () => {
    const row = await account();
    const runner = await buildRunner(app.build, { org_id, state: 'enrolled' });
    await buildVaultEntry(app.build, { org_id, account_id: row.id, runner_id: runner.id });
    app.machines.isOn = false;
    try {
      expect(await app.as.admin.ok('account.remove', { account_id: row.id })).toMatchObject({
        on_runners: [{ runner_id: runner.id, result: 'being_removed' }],
      });
      expect(await forgetQueued(app)).toEqual(['when_back']);
    } finally {
      app.machines.isOn = true;
    }
  });

  test('waits for a live session and for what is leaving', async () => {
    const row = await account();
    await buildBrowserSession(app.build, {
      org_id,
      product_id: pad,
      account_id: row.id,
      kind: 'signed_in',
      state: 'running',
    });
    expect(await app.as.admin.refused('account.remove', { account_id: row.id })).toMatchObject({
      reason: 'state',
      next: { operation: 'browser.session_close' },
    });
    const sending = await account();
    await buildApproval(app.build, {
      org_id,
      product_id: pad,
      account_id: sending.id,
      state: 'approved',
      ...yes(),
      sending_since: app.clock.now(),
    });
    expect(await app.as.admin.refused('account.remove', { account_id: sending.id })).toMatchObject({
      next: { operation: 'approval.get' },
    });
  });

  test('what follows its launch waits, whoever posts it', async () => {
    const row = await account();
    const launch = await taskFor(row, { kind: 'communities.launch_post' });
    const after = await taskFor(await account(), { after_task_id: launch.id });
    await app.as.admin.ok('account.remove', { account_id: row.id });
    expect(await app.find('tasks', after.id)).toMatchObject({
      state: 'held',
      held_reason: 'the launch post was not made',
    });
  });
});
const yes = () => ({
  decided_by: people.dana.membershipId,
  decided_channel: 'app',
  decided_session_id: missing,
  decided_at: app.clock.now(),
  leaves_at: app.clock.now(),
  use_by: new Date(app.clock.now().getTime() + day),
});

describe('account.code_source_set', () => {
  const set = (account_id: string, code_source: MainInput<'account.code_source_set'>['code_source']) => ({
    account_id,
    code_source,
  });

  test('takes a source only where the platform can take a code from it', async () => {
    const plain = await account();
    expect(
      await app.as.admin.refused('account.code_source_set', set(plain.id, 'authenticator')),
    ).toMatchObject({ field: 'code_source' });
    expect(
      await app.as.admin.refused('account.code_source_set', set(plain.id, 'mailbox_rule')),
    ).toMatchObject({ field: 'code_source', next: { text: expect.stringContaining('rulebook') } });
    const row = await account({}, { browser_rule: jsonb({ code_sender: 'codes@forum.example' }) });
    expect(await app.as.admin.refused('account.code_source_set', set(row.id, 'mailbox_rule'))).toMatchObject({
      next: { text: expect.stringContaining('Connect the mailbox') },
    });
    await buildConnection(app.build, { org_id, provider: 'gmail', state: 'healthy' });
    await buildVaultEntry(app.build, { org_id, account_id: row.id, kind: 'totp_seed' });
    const question = JSON.stringify(await app.as.admin.call('account.code_source_set', set(row.id, 'both')));
    for (const words of ['authenticator secret', 'codes@forum.example', 'No agent sees the code'])
      expect(question).toContain(words);
    expect(await app.as.admin.ok('account.code_source_set', set(row.id, 'both'))).toMatchObject({
      code_source: 'both',
    });
    expect(await get(row.id)).toMatchObject({
      code_source_set: { by: { id: people.omar.membershipId }, at: app.clock.now().toISOString() },
    });
    expect((await app.audit('account.code_source_set')).at(-1)).toMatchObject({
      details: { from: 'none', to: 'both' },
    });
    await app.as.admin.ok('account.code_source_set', set(row.id, 'both'));
    expect(await eventsOf(row.id)).toEqual(['account.code_source_set']);
    expect(JSON.stringify(await app.as.admin.call('account.code_source_set', set(row.id, 'none')))).toContain(
      'waits for a person',
    );
  });

  test('says when sign-in by the platform is off', async () => {
    const row = await account();
    await buildVaultEntry(app.build, { org_id, account_id: row.id, kind: 'totp_seed' });
    const signIn = (signin_from_vault: boolean) =>
      app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx.updateTable('org_settings').set({ signin_from_vault }).where('org_id', '=', org_id).execute(),
      );
    await signIn(false);
    try {
      expect(
        JSON.stringify(await app.as.admin.call('account.code_source_set', set(row.id, 'authenticator'))),
      ).toContain('switched off');
    } finally {
      await signIn(true);
    }
  });
});

test('a new owner pauses the standing approval that the old one gave for their own account', async () => {
  const change = (approver_rule: string) =>
    app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.updateTable('org_settings').set({ approver_rule }).where('org_id', '=', org_id).execute(),
    );
  const row = await account({ owner_id: people.lin.membershipId });
  const standing = await standingFor(row, { given_by: people.lin.membershipId });
  await change('account_owner');
  try {
    await app.as.owner.ok('account.update', { account_id: row.id, owner_id: people.dana.membershipId });
    expect(await app.find('standing_approvals', standing.id)).toMatchObject({ state: 'paused', trip: null });
    expect(await eventsOf(row.id)).toEqual(['account.update']);
  } finally {
    await change('any_member');
  }
});

conforms(
  'main',
  'account',
  () => app,
  {
    'account.list': async () => {
      await account();
      return {};
    },
    'account.get': async () => ({ account_id: (await account()).id }),
    'account.add': () => adding(),
    'account.update': async () => ({ account_id: (await account()).id, label: 'Another' }),
    'account.standing_check': async () => ({ account_id: (await account()).id }),
    'account.standing_report': async () => ({ account_id: (await account()).id, saw: 'warning' }),
    'account.pause': async () => ({ account_id: (await account()).id }),
    'account.resume': async () => ({
      account_id: (await account({ paused_at: app.clock.now(), paused_by: people.lin.membershipId })).id,
    }),
    'account.remove': async () => ({ account_id: (await account()).id }),
    'account.code_source_set': async () => {
      const row = await account();
      await buildVaultEntry(app.build, { org_id, account_id: row.id, kind: 'totp_seed' });
      return { account_id: row.id, code_source: 'authenticator' };
    },
  },
  { shared: ['account.add'] },
);
