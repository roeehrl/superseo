import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { json } from '@superseo/db';
import { buildBrowserSession, buildHandoff } from '@superseo/testing/builders/connections_browser';
import {
  buildApproval,
  buildDraft,
  buildPlacement,
  buildStandingApproval,
} from '@superseo/testing/builders/draft';
import { buildAgent, buildKnowledgeItem } from '@superseo/testing/builders/knowledge_agents';
import { buildReading } from '@superseo/testing/builders/measurement';
import { buildPlan, buildPlanItem, buildTask } from '@superseo/testing/builders/plans';
import { buildProduct, buildProductProfile } from '@superseo/testing/builders/product';
import { buildAccount, buildOpportunity, buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';

let app: TestApp;
/** A product of its own for each test, so that its queue holds what the test put there. */
let pad: string;
const org_id = codonic.id;
const missing = '00000000-0000-4000-8000-000000000001';
const day = 86_400_000;
const today = '2027-01-12';

beforeAll(async () => {
  app = await createTestApp();
});
beforeEach(async () => {
  pad = (await buildProduct(app.build, { org_id, type: 'store_app' })).id;
});
afterAll(() => app.close());

/** An array for a jsonb column. */
const listed = (value: readonly unknown[]) => json(value) as never;
const update = (table: 'drafts' | 'draft_versions', id: string, set: object) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.updateTable(table).set(set).where('id', '=', id).execute(),
  );
const waiting = (values: object = {}) =>
  buildTask(app.build, { org_id, product_id: pad, state: 'needs_person', ...values });
const queue = async (input: object = {}) => {
  const { groups, ...rest } = await app.as.member.ok('queue.get', { product_id: pad, ...input });
  const of = (key: string) => groups.find((group) => group.key === key);
  return { ...rest, groups, approve: of('approve'), by_hand: of('post_by_hand'), unblock: of('unblock') };
};
const gate = (values: object = {}) => ({
  id: missing,
  key: 'person',
  says: 'The account may post here.',
  state: 'unknown',
  needs: 'You look, and answer.',
  opens_on: null,
  value: null,
  record: null,
  evidence: null,
  checked_at: null,
  answered_by: null,
  ...values,
});

describe('queue.get', () => {
  test('puts each task in its group, the one that is due first at the top', async () => {
    const later = await waiting({ title: 'Later', minutes: 5 });
    const first = await waiting({ title: 'First', due_date: '2027-01-11', minutes: 12 });
    const closing = await waiting({ title: 'Closing', window_ends_at: app.build.at(day) });
    const hand = await waiting({ queue_group: 'post_by_hand', route: 'by_hand', text_tier: 'brief_only' });
    const help = await waiting({ queue_group: 'unblock' });
    const found = await queue();
    expect(found).toMatchObject({ day: today, member_id: people.lin.membershipId });
    expect(found.groups.map(({ key, name, optional }) => [key, name, optional])).toEqual([
      ['approve', 'Approve', false],
      ['post_by_hand', 'Post by hand (optional)', true],
      ['unblock', 'Would move faster with you', true],
    ]);
    expect(found.approve?.tasks.map(({ id }) => id)).toEqual([first.id, closing.id, later.id]);
    expect(found.approve?.tasks[0]).toMatchObject({ title: 'First', minutes: 12, group: 'approve' });
    expect(found.by_hand?.tasks).toMatchObject([{ id: hand.id, route: 'by_hand', text_tier: 'brief_only' }]);
    expect(found.unblock?.tasks.map(({ id }) => id)).toEqual([help.id]);
    expect((await queue({ group: 'unblock' })).groups).toHaveLength(1);
  });

  test('leaves out what is held, snoozed, closed or not there yet, and shows what is on its way', async () => {
    for (const state of ['scheduled', 'preparing', 'held', 'done', 'skipped', 'cancelled'])
      await buildTask(app.build, { org_id, product_id: pad, state });
    await waiting({ remind_at: app.build.at(day) });
    await buildTask(app.build, { org_id, product_id: pad, state: 'sending' });
    const woken = await waiting({ remind_at: app.build.at(-1) });
    const going = await buildTask(app.build, {
      org_id,
      product_id: pad,
      state: 'sending',
      queue_group: 'approve',
    });
    expect((await queue()).approve?.tasks.map(({ id }) => id).toSorted()).toEqual(
      [woken.id, going.id].toSorted(),
    );
  });

  test('is the queue of one person', async () => {
    const anyones = await waiting();
    const lins = await waiting({ owner_id: people.lin.membershipId });
    const danas = await waiting({ owner_id: people.dana.membershipId });
    const ids = async (input: object = {}) =>
      (await queue(input)).approve?.tasks.map(({ id }) => id).toSorted();
    expect(await ids()).toEqual([anyones.id, lins.id].toSorted());
    expect(await ids({ member_id: people.dana.membershipId })).toEqual([anyones.id, danas.id].toSorted());
    expect(await app.as.member.refused('queue.get', { member_id: people.ravi.membershipId })).toMatchObject({
      reason: 'not_found',
    });
    const all = await app.platformAgent('supervisor', { productId: pad }).ok('queue.get', {});
    expect(all.member_id).toBeNull();
    expect(all.groups[0]?.tasks).toHaveLength(3);
  });

  test('says why a request waits, and shows one that has no task', async () => {
    const task = await waiting();
    const { version } = await buildDraft(app.build, { org_id, product_id: pad });
    await buildApproval(app.build, {
      org_id,
      product_id: pad,
      task_id: task.id,
      waits_because: 'second_reader',
      second_reader: 'disagreed',
      second_reader_reason: 'It answers another question.',
    });
    const venue = await buildVenue(app.build, { name: 'The feed' });
    const alone = await buildApproval(app.build, {
      org_id,
      product_id: pad,
      draft_version_id: version.id,
      venue_id: venue.id,
      route: 'api',
      waits_because: 'check',
      waits_check: 'rulebook',
    });
    const bare = await buildApproval(app.build, { org_id, product_id: pad, operation: 'thread.reply_send' });
    const held = await buildTask(app.build, {
      org_id,
      product_id: pad,
      state: 'scheduled',
      owner_id: people.dana.membershipId,
    });
    await buildApproval(app.build, { org_id, product_id: pad, task_id: held.id });
    const known = await buildTask(app.build, {
      org_id,
      product_id: pad,
      state: 'scheduled',
      minutes: 3,
      text_tier: 'assisted_draft',
    });
    const timed = await buildApproval(app.build, { org_id, product_id: pad, task_id: known.id });
    const { approve } = await queue();
    expect(approve?.tasks).toMatchObject([
      {
        id: task.id,
        approval: {
          waits_because: 'second_reader',
          second_reader_reason: 'It answers another question.',
          expires_at: '2027-01-19T09:00:00.000Z',
        },
      },
    ]);
    expect(approve?.others).toHaveLength(3);
    expect(approve?.others.find(({ id }) => id === timed.id)).toMatchObject({
      minutes: 3,
      text_tier: 'assisted_draft',
    });
    expect(approve?.others.find(({ id }) => id === alone.id)).toMatchObject({
      what: 'approval',
      title: 'A note',
      venue: { name: 'The feed' },
      route: 'api',
      minutes: null,
      text_tier: null,
      approval: { waits_because: 'check', waits_check: 'rulebook' },
    });
    // With no draft it is named by what a yes would do.
    expect(approve?.others.find(({ id }) => id === bare.id)?.title).toMatch(/\w+ .*\./);
  });

  test('gives a post by hand its points, its conversation and the pace that is left', async () => {
    const network = await buildVenue(app.build, { network: 'forum-net' });
    const venue = await buildVenue(app.build, {
      network: 'forum-net',
      community: 'editors',
      pacing: { community: { posts: 2, days: 14 } },
      verify_state: 'verified',
      last_verified_at: app.build.at(),
    });
    const account = await buildAccount(app.build, { org_id, venue_id: network.id });
    const found = await buildOpportunity(app.build, {
      org_id,
      product_id: pad,
      venue_id: venue.id,
      title: 'Which editor?',
      author_handle: 'someone',
      state: 'queued',
    });
    const task = await waiting({
      queue_group: 'post_by_hand',
      venue_id: venue.id,
      account_id: account.id,
      opportunity_id: found.id,
    });
    const { draft, version } = await buildDraft(app.build, { org_id, product_id: pad, venue_id: venue.id });
    await update('drafts', draft.id, { task_id: task.id, kind: 'brief' });
    await update('draft_versions', version.id, {
      body: null,
      brief: { structure: ['Say what it does.', 'Say that you made it.'] },
    });
    const post = (values: object) =>
      buildPlacement(app.build, { org_id, product_id: pad, venue_id: venue.id, ...values });
    await post({ account_id: account.id, posted_at: app.build.at(-2 * day) });
    await post({ account_id: account.id, posted_at: app.build.at(-1), is_promotional: false });
    // An answer under one's own post is not counted, and neither is a post that is still to come.
    const own = await post({ account_id: account.id, posted_at: app.build.at(-20 * day) });
    await post({ account_id: account.id, posted_at: app.build.at(-1), parent_placement_id: own.id });
    await post({ account_id: account.id, posted_at: app.build.at(day) });
    const answer = await app.as.member.call('queue.get', { product_id: pad, group: 'post_by_hand' });
    if (answer.status !== 'ok') throw new Error(answer.status);
    expect(answer.data.groups[0]?.tasks).toMatchObject([
      {
        id: task.id,
        url: found.url,
        draft_kind: 'brief',
        points: ['Say what it does.', 'Say that you made it.'],
        pace_left: { account_today: 1, account_this_week: 2, place: { left: 1, of: 2, days: 14 } },
      },
    ]);
    expect(answer.outside).toMatchObject([{ from: 'someone', text: 'Which editor?' }]);
  });

  test('shows the hand-offs, with their task or alone', async () => {
    const task = await waiting({ queue_group: 'unblock' });
    const session = (values: object = {}) =>
      buildBrowserSession(app.build, { org_id, product_id: pad, state: 'handoff', ...values });
    const mine = await session({ task_id: task.id });
    const alone = await session();
    const danas = await session();
    const ask = (session_id: string, values: object = {}) =>
      buildHandoff(app.build, {
        org_id,
        session_id,
        reason: 'captcha',
        detail: 'Pick the boats.',
        ...values,
      });
    await ask(mine.id, { reason: 'sms_code' });
    const open = await ask(alone.id);
    const later = await buildTask(app.build, {
      org_id,
      product_id: pad,
      state: 'scheduled',
      minutes: 5,
      route: 'browser',
      text_tier: 'draft_ok',
    });
    const third = await ask((await session({ task_id: later.id })).id, { lapses_at: app.build.at(day) });
    await ask(danas.id, { assigned_to: people.dana.membershipId, assigned_at: app.build.at() });
    const { unblock } = await queue();
    expect(unblock?.tasks).toMatchObject([
      { id: task.id, handoff: { session_id: mine.id, reason: 'sms_code' } },
    ]);
    expect(unblock?.others).toMatchObject([
      {
        what: 'handoff',
        id: open.id,
        title: 'Pick the boats.',
        assigned_to: null,
        handoff: { state: 'open' },
        minutes: null,
        route: null,
        text_tier: null,
      },
      { id: third.id, minutes: 5, route: 'browser', text_tier: 'draft_ok' },
    ]);
    expect((await queue({ member_id: people.dana.membershipId })).unblock?.others).toHaveLength(3);
  });

  test('asks the gates that only a person can see, of tasks that are held', async () => {
    const task = await buildTask(app.build, {
      org_id,
      product_id: pad,
      state: 'held',
      title: 'The launch',
      gates: listed([
        gate(),
        gate({ id: '00000000-0000-4000-8000-000000000002', key: 'release_tagged' }),
        gate({ id: '00000000-0000-4000-8000-000000000003', state: 'not_met' }),
      ]),
    });
    const { approve, unblock } = await queue();
    expect(approve?.others).toEqual([]);
    expect(unblock?.others).toMatchObject([
      { what: 'gate', id: missing, title: 'The account may post here.', task_id: task.id },
    ]);
  });

  test('shows the open questions of the newest profile, with the drafts that went on without', async () => {
    const question = (id: string, values: object = {}) => ({
      id,
      question: `Question ${id}?`,
      claim: `Claim ${id}`,
      choices: ['Yes', 'No'],
      asked_at: app.build.at(-3 * day).toISOString(),
      answer_by: app.build.at(day).toISOString(),
      default_action: 'write_without',
      ...values,
    });
    await buildProductProfile(app.build, {
      org_id,
      product_id: pad,
      version: 1,
      questions: listed([question('old')]),
    });
    await buildProductProfile(app.build, {
      org_id,
      product_id: pad,
      version: 2,
      questions: listed([
        question('q1'),
        question('q2', { defaulted_at: app.build.at().toISOString() }),
        question('q3', { answered_at: app.build.at().toISOString(), answer: 'Yes' }),
      ]),
    });
    const { draft, version } = await buildDraft(app.build, { org_id, product_id: pad });
    await update('draft_versions', version.id, {
      claims_left_out: listed([{ claim: 'Claim q2', why: 'Its question is open.' }]),
    });
    expect((await queue()).unblock?.others).toMatchObject([
      {
        what: 'question',
        id: 'q1',
        title: 'Question q1?',
        choices: ['Yes', 'No'],
        went_on: false,
        drafts: [],
      },
      { what: 'question', id: 'q2', went_on: true, drafts: [{ id: draft.id, title: 'A note' }] },
    ]);
  });
});

/** A place where a standing approval lets posts out, until ten days from now. */
const alone = async () => {
  const venue = await buildVenue(app.build, {
    text_tier: 'draft_ok',
    verify_state: 'verified',
    post_route: 'api',
  });
  const account = await buildAccount(app.build, { org_id, venue_id: venue.id });
  const standing = await buildStandingApproval(app.build, {
    org_id,
    product_id: pad,
    venue_id: venue.id,
    account_id: account.id,
    state: 'active',
    starts_at: app.build.at(),
    given_at: app.build.at(),
    given_by: people.dana.membershipId,
    examples: listed([1, 2, 3]),
    ends_at: app.build.at(10 * day),
  });
  const make = (values: object) =>
    buildTask(app.build, {
      org_id,
      product_id: pad,
      kind: 'communities.community_post',
      route: 'api',
      venue_id: venue.id,
      account_id: account.id,
      ...values,
    });
  return { standing, make };
};

describe('the week of queue.get', () => {
  test('counts the tasks, those that go out alone and those that a person moves on, and names three', async () => {
    const { standing, make } = await alone();
    const itself = await make({ due_date: '2027-01-13' });
    const hand = await make({ due_date: '2027-01-14', route: 'by_hand' });
    const yes = await make({ due_date: '2027-01-15', account_id: null, venue_id: null });
    await make({ due_date: '2027-01-17', route: null });
    await make({ due_date: '2027-01-18' });
    await make({ due_date: '2027-01-13', state: 'done' });
    const { week } = await queue();
    expect(week).toMatchObject({
      from: '2027-01-11',
      to: '2027-01-17',
      tasks: 4,
      by_itself: 1,
      faster_with_you: 2,
    });
    expect(week.first).toMatchObject([
      { id: itself.id, route: 'api', leaves: { how: 'by_itself', standing_approval_id: standing.id } },
      { id: hand.id, route: 'by_hand', leaves: { how: 'by_hand' } },
      { id: yes.id, leaves: { how: 'needs_yes' } },
    ]);
  });
});

describe('queue.calendar', () => {
  const calendar = (input: object = {}) => app.as.viewer.ok('queue.calendar', { product_id: pad, ...input });
  const dayOf = async (date: string, input: object = {}) => {
    const found = (await calendar(input)).days.find((one) => one.date === date);
    if (found === undefined) throw new Error(`${date} is not in the calendar`);
    return found;
  };

  test('answers five weeks from Monday, or the days that are asked for', async () => {
    const plain = await calendar();
    expect(plain).toMatchObject({ from: '2027-01-11', to: '2027-02-14', today, time_zone: 'Europe/Berlin' });
    expect(plain.days).toHaveLength(35);
    expect((await calendar({ from: '2027-03-01', to: '2027-03-01' })).days).toMatchObject([
      { date: '2027-03-01' },
    ]);
    for (const input of [
      { from: '2027-03-02', to: '2027-03-01' },
      { from: '2027-01-01', to: '2027-04-03' },
    ])
      expect(await app.as.viewer.refused('queue.calendar', input)).toMatchObject({
        reason: 'invalid',
        field: 'to',
      });
  });

  test('puts tasks, moves and gates on their days', async () => {
    const task = await buildTask(app.build, {
      org_id,
      product_id: pad,
      title: 'The launch',
      state: 'held',
      due_date: '2027-01-20',
      due_time: '15:00',
      moved_from: '2027-01-15',
      moved_at: app.build.at(),
      moved_reason: 'The release comes first.',
      gates: listed([
        gate(),
        gate({ id: '00000000-0000-4000-8000-000000000002', state: 'met' }),
        gate({
          id: '00000000-0000-4000-8000-000000000003',
          key: 'date',
          state: 'not_met',
          opens_on: '2027-01-18',
        }),
      ]),
    });
    const dropped = [];
    for (const state of ['skipped', 'cancelled'])
      dropped.push(
        await buildTask(app.build, {
          org_id,
          product_id: pad,
          state,
          route: 'api',
          due_date: '2027-01-20',
          moved_from: '2027-01-14',
          moved_at: app.build.at(),
          gates: listed([gate()]),
        }),
      );
    const done = await buildTask(app.build, {
      org_id,
      product_id: pad,
      state: 'done',
      due_date: '2027-01-21',
      gates: listed([gate()]),
    });
    const due = await dayOf('2027-01-20');
    expect(due.tasks[0]).toMatchObject({ id: task.id, due_time: '15:00', gates_unmet: 2 });
    // What was dropped stays in sight, and nothing of it leaves, waits or moves.
    expect(due.tasks.slice(1).map(({ id, state, leaves }) => [id, state, leaves])).toEqual(
      dropped.map(({ id, state }) => [id, state, null]).toSorted(),
    );
    expect(due.gates).toMatchObject([{ id: missing, task_id: task.id, holds: 'The launch' }]);
    expect((await dayOf('2027-01-18')).gates).toMatchObject([{ key: 'date', task_id: task.id }]);
    expect((await dayOf('2027-01-18', { to: '2027-01-19' })).gates).toHaveLength(1);
    expect(await dayOf('2027-01-21')).toMatchObject({ tasks: [{ id: done.id }], gates: [] });
    expect((await dayOf(today)).moves).toEqual([
      {
        task_id: task.id,
        product_id: pad,
        title: 'The launch',
        from: '2027-01-15',
        to: '2027-01-20',
        at: '2027-01-12T09:00:00.000Z',
        reason: 'The release comes first.',
      },
    ]);
  });

  test('names the standing approval of what was released or has left under it', async () => {
    const { standing, make } = await alone();
    const due_date = '2027-01-13';
    const release = (task_id: string, values: object) =>
      buildApproval(app.build, {
        org_id,
        product_id: pad,
        task_id,
        kind: 'standing',
        standing_approval_id: standing.id,
        leaves_at: app.build.at(3_600_000),
        use_by: app.build.at(day),
        waits_because: null,
        expires_at: null,
        second_reader: 'agreed',
        ...values,
      });
    const leaving = await make({ due_date, state: 'sending' });
    await release(leaving.id, { state: 'approved' });
    const left = await make({ due_date, state: 'done' });
    await release(left.id, { state: 'used', used_at: app.build.at() });
    const { tasks } = await dayOf(due_date);
    for (const { id } of [leaving, left])
      expect(tasks.find((task) => task.id === id)?.leaves).toEqual({
        how: 'by_itself',
        standing_approval_id: standing.id,
      });
  });

  test('draws what goes out by itself apart from what waits for a yes', async () => {
    const venue = await buildVenue(app.build, {
      text_tier: 'draft_ok',
      verify_state: 'verified',
      post_route: 'api',
    });
    const account = await buildAccount(app.build, { org_id, venue_id: venue.id });
    const standing = await buildStandingApproval(app.build, {
      org_id,
      product_id: pad,
      venue_id: venue.id,
      account_id: account.id,
      state: 'active',
      starts_at: app.build.at(),
      given_at: app.build.at(),
      given_by: people.dana.membershipId,
      examples: listed([1, 2, 3]),
      ends_at: app.build.at(10 * day),
    });
    const make = (values: object) =>
      buildTask(app.build, {
        org_id,
        product_id: pad,
        kind: 'communities.community_post',
        route: 'api',
        venue_id: venue.id,
        account_id: account.id,
        ...values,
      });
    const itself = await make({ due_date: '2027-01-13' });
    const after = await make({ due_date: '2027-01-25' });
    const elsewhere = await make({ due_date: '2027-01-13', venue_id: (await buildVenue(app.build)).id });
    const hand = await make({ due_date: '2027-01-13', route: 'by_hand' });
    const inside = await buildTask(app.build, { org_id, product_id: pad, due_date: '2027-01-13' });
    const given = await make({ due_date: '2027-01-13' });
    const { version } = await buildDraft(app.build, { org_id, product_id: pad, venue_id: venue.id });
    await buildApproval(app.build, {
      org_id,
      product_id: pad,
      venue_id: venue.id,
      task_id: given.id,
      draft_version_id: version.id,
      state: 'approved',
      decided_by: people.dana.membershipId,
      decided_at: app.build.at(),
      decided_channel: 'app',
      decided_session_id: missing,
      use_by: app.build.at(3 * day),
      leaves_at: app.build.at(2 * day),
    });
    const { days } = await calendar();
    const leaves = new Map(days.flatMap(({ tasks }) => tasks.map(({ id, leaves: how }) => [id, how])));
    expect(leaves.get(itself.id)).toEqual({ how: 'by_itself', standing_approval_id: standing.id });
    expect(leaves.get(after.id)).toEqual({ how: 'needs_yes', standing_approval_id: null });
    expect(leaves.get(elsewhere.id)?.how).toBe('needs_yes');
    expect(leaves.get(hand.id)?.how).toBe('by_hand');
    expect(leaves.get(inside.id)?.how).toBe('nothing');
    expect(leaves.get(given.id)?.how).toBe('approved');
    expect(days.find(({ date }) => date === '2027-01-14')?.leaving).toMatchObject([
      { title: 'A note', task_id: given.id, venue: { id: venue.id }, standing_approval_id: null },
    ]);
  });

  test('shows the readings that are due', async () => {
    const reading = await buildReading(app.build, { org_id, product_id: pad, due_on: '2027-01-19' });
    expect((await dayOf('2027-01-19')).readings).toMatchObject([
      { id: reading.id, product_id: pad, state: 'due' },
    ]);
  });

  test('shows the dated changes for the types of the products, with the words of those that a plan rests on', async () => {
    const change = (values: object) =>
      buildKnowledgeItem(app.build, {
        kind: 'dated_change',
        state: 'live',
        effective_on: '2027-01-28',
        summary: 'The old interface ends.',
        ...values,
      } as never);
    const ours = await change({ title: 'A', product_types: ['store_app'] });
    const planned = await change({ title: 'B' });
    await change({ title: 'C', product_types: ['open_source'] });
    await change({ title: 'D', effective_on: '2028-01-28' });
    const plan = await buildPlan(app.build, { org_id, product_id: pad });
    await buildPlanItem(app.build, {
      org_id,
      product_id: pad,
      plan_id: plan.id,
      knowledge_item_ids: [planned.id],
    });
    expect((await dayOf('2027-01-28')).dated_changes).toMatchObject([
      { id: ours.id, in_plans: false, what: null },
      { id: planned.id, in_plans: true, what: { title: 'B', summary: 'The old interface ends.' } },
    ]);
  });

  test('an agent of one product sees the days of that product', async () => {
    const mine = await buildTask(app.build, { org_id, product_id: pad });
    const other = (await buildProduct(app.build, { org_id })).id;
    const theirs = await buildTask(app.build, { org_id, product_id: other });
    const { days } = await app.platformAgent('supervisor', { productId: pad }).ok('queue.calendar', {});
    const ids = days.flatMap(({ tasks }) => tasks.map(({ id }) => id));
    expect(ids).toContain(mine.id);
    expect(ids).not.toContain(theirs.id);
  });
});

/** The supervisor of a product, which prepares its queue. */
const supervisor = (product_id: string, values: object = {}) =>
  buildAgent(app.build, { org_id, product_id, kind: 'supervisor', ...values });
const change = (
  table: 'products' | 'organizations' | 'org_settings' | 'agents',
  column: 'id' | 'org_id' | 'product_id',
  id: string,
  set: object,
) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .updateTable(table)
      .set(set)
      .where(column as never, '=', id as never)
      .execute(),
  );

describe('queue.refresh', () => {
  test('asks the supervisor of the product, under the key of its turn of the morning', async () => {
    await supervisor(pad);
    expect(await app.as.member.ok('queue.refresh', { product_id: pad })).toMatchObject({
      products: [{ id: pad }],
      left_out: [],
      asked_at: app.build.at().toISOString(),
    });
    expect(
      app.fakes.jobs.of('run.supervisor_turn').filter(({ payload }) => payload.product_id === pad),
    ).toEqual([
      expect.objectContaining({
        payload: { org_id, product_id: pad },
        key: `run.supervisor_turn:${pad}`,
        queue: `supervisor:${pad}`,
      }),
    ]);
  });

  test('without a product asks them all, and says whom it left out and why', async () => {
    await supervisor(pad);
    const paused = (await buildProduct(app.build, { org_id })).id;
    await supervisor(paused);
    await change('products', 'id', paused, { paused: true, paused_at: app.build.at() });
    const quiet = (await buildProduct(app.build, { org_id })).id;
    await supervisor(quiet, { paused: true, paused_at: app.build.at() });
    const empty = (await buildProduct(app.build, { org_id })).id;
    const archived = (await buildProduct(app.build, { org_id, state: 'archived' })).id;
    const { products, left_out } = await app.as.member.ok('queue.refresh', {});
    expect(products.map(({ id }) => id)).toContain(pad);
    const why = new Map(left_out.map((one) => [one.id, one.why]));
    expect(why.get(paused)).toBe('It is paused');
    expect(why.get(quiet)).toBe('Its supervisor is paused');
    expect(why.get(empty)).toBe('It has no supervisor yet');
    expect([...why.keys(), ...products.map(({ id }) => id)]).not.toContain(archived);
  });

  test('refuses a product whose supervisor does nothing', async () => {
    const refused = (product_id = pad) => app.as.member.refused('queue.refresh', { product_id });
    expect(await refused(missing)).toMatchObject({ reason: 'not_found' });
    expect(await refused()).toMatchObject({ reason: 'state' });
    await supervisor(pad, { paused: true, paused_at: app.build.at() });
    expect(await refused()).toMatchObject({ reason: 'switch', next: { operation: 'agent.resume' } });
    await change('products', 'id', pad, { paused: true, paused_at: app.build.at() });
    expect(await refused()).toMatchObject({ reason: 'switch', next: { operation: 'product.resume' } });
    const archived = await buildProduct(app.build, { org_id, state: 'archived' });
    expect(await refused(archived.id)).toMatchObject({ reason: 'state' });
  });

  test('refuses while all agents are paused, and when no product has one that works', async () => {
    await supervisor(pad);
    await change('org_settings', 'org_id', org_id, { agents_paused: true, agents_paused_at: app.build.at() });
    expect(await app.as.member.refused('queue.refresh', {})).toMatchObject({
      reason: 'switch',
      next: { operation: 'org.agents_resume' },
    });
    await change('org_settings', 'org_id', org_id, { agents_paused: false, agents_paused_at: null });
    const live = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .selectFrom('agents')
        .select('id')
        .where('kind', '=', 'supervisor')
        .where('paused', '=', false)
        .execute(),
    );
    for (const { id } of live) await change('agents', 'id', id, { paused: true, paused_at: app.build.at() });
    expect(await app.as.member.refused('queue.refresh', {})).toMatchObject({
      reason: 'state',
      next: { operation: 'agent.list' },
    });
    for (const { id } of live) await change('agents', 'id', id, { paused: false, paused_at: null });
  });
});

test('queue.refresh is refused while the platform stops the agents of the organization', async () => {
  await supervisor(pad);
  const held = await app.build.row('feature_switches', {
    key: 'kill.org_agents',
    org_id,
    is_on: true,
    reason: 'A test',
  });
  const refusal = await app.as.member.refused('queue.refresh', { product_id: pad });
  expect(refusal.reason).toBe('switch');
  expect(refusal.next?.operation).toBeUndefined();
  await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.deleteFrom('feature_switches').where('id', '=', held.id).execute(),
  );
});

describe('queue.runway_get', () => {
  const at = '2027-01-20T09:00:00.000Z';
  const move = {
    words: 'Renew it.',
    operation: 'standing.renew',
    record: { kind: 'standing_approval', id: missing },
  };
  const stop = (product_id: string) => ({
    stream: 'replies',
    name: 'Replies in the forum',
    why: 'standing_approval_ends',
    move: move.words,
    at,
    product_id,
    operation: move.operation,
    record: move.record,
  });
  const stream = (values: object = {}) => ({
    key: 'replies',
    name: 'Replies in the forum',
    until: at,
    stopped: false,
    why: 'standing_approval_ends',
    waits_for: null,
    work: 'replies',
    venue_id: null,
    account_id: null,
    mailbox_id: null,
    move,
    ends: [{ why: 'standing_approval_ends', at }],
    held: [],
    low_since: null,
    ...values,
  });
  const written = async (product_id: string) => {
    const dates = {
      runs_alone_until: new Date(at),
      first_stop_at: new Date(at),
      first_stop: json(stop(product_id)),
    };
    await change('organizations', 'id', org_id, dates);
    await change('products', 'id', product_id, {
      ...dates,
      streams: json([
        stream(),
        stream({
          key: 'mail',
          name: 'Emails',
          until: null,
          stopped: true,
          why: 'mailbox_paused',
          waits_for: 'Dana Reyes',
          ends: [],
          held: [{ why: 'mailbox_paused', waits_for: 'Dana Reyes', move }],
        }),
      ]),
    });
  };

  test('gives both dates, what stops first, and each stream with what moves it', async () => {
    await written(pad);
    const found = await app.as.viewer.ok('queue.runway_get', { product_id: pad });
    const first_stop = {
      product_id: pad,
      stream: 'replies',
      name: 'Replies in the forum',
      why: 'standing_approval_ends',
      at,
      move,
    };
    const { low_since: _, ...shown } = stream();
    expect(found).toMatchObject({ runs_alone_until: at, first_stop_at: at, first_stop });
    expect(found.products).toMatchObject([
      {
        product_id: pad,
        runs_alone_until: at,
        first_stop,
        streams: [shown, { stopped: true, until: null, waits_for: 'Dana Reyes', why: 'mailbox_paused' }],
      },
    ]);
    expect(found.products[0]?.streams[0]).not.toHaveProperty('low_since');
    const all = await app.as.viewer.ok('queue.runway_get', {});
    expect(all.products.length).toBeGreaterThan(1);
    expect(await app.as.viewer.refused('queue.runway_get', { product_id: missing })).toMatchObject({
      reason: 'not_found',
    });
  });

  test('has no date for a product that nothing runs for', async () => {
    const { products } = await app.as.viewer.ok('queue.runway_get', { product_id: pad });
    expect(products).toMatchObject([
      { runs_alone_until: null, first_stop_at: null, first_stop: null, streams: [] },
    ]);
  });

  test('tells an agent of one product nothing of what stops first at another', async () => {
    const mine = (await buildProduct(app.build, { org_id })).id;
    await written(pad);
    const agent = app.platformAgent('supervisor', { productId: mine });
    const found = await agent.ok('queue.runway_get', {});
    expect(found).toMatchObject({ first_stop_at: at, first_stop: null });
    expect(found.products.map(({ product_id }) => product_id)).toEqual([mine]);
    const theirs = app.platformAgent('supervisor', { productId: pad });
    expect((await theirs.ok('queue.runway_get', {})).first_stop?.product_id).toBe(pad);
  });
});

conforms('main', 'queue', () => app, {
  'queue.get': () => ({}),
  'queue.calendar': () => ({}),
  'queue.refresh': async () => {
    await supervisor(pad).catch(() => undefined);
    return { product_id: pad };
  },
  'queue.runway_get': () => ({}),
});
