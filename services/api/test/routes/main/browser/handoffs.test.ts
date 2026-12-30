import { people } from '@superseo/api/testing';
import { json } from '@superseo/db';
import {
  buildBrowserProfile,
  buildBrowserSession,
  buildHandoff,
  buildRecording,
} from '@superseo/testing/builders/connections_browser';
import { buildStandingApproval } from '@superseo/testing/builders/draft';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inOrg } from '../../../../src/browser/parts.ts';
import { failSession } from '../../../../src/domain/browser/session-ends.ts';
import {
  type BrowserApp,
  buildApprovedWrite,
  buildOpenWeb,
  buildRunning,
  buildSignedIn,
  change,
  createBrowserApp,
  org_id,
  page,
  type SignedIn,
  site,
  switchOff,
  switchOn,
  thePost,
} from './world.ts';

const minute = 60_000;
let app: BrowserApp;
beforeAll(async () => {
  app = await createBrowserApp();
});
afterAll(() => app.close());

const operator = ({ product }: SignedIn) => app.platformAgent('operator', { productId: product.id });

/** The session of an approved item, whose task is `sending`. */
async function sending() {
  const signedIn = await buildSignedIn(app, { state: 'sending' });
  const approval = await buildApprovedWrite(app, signedIn);
  return { signedIn, approval, session: await buildRunning(app, signedIn, { approval_id: approval.id }) };
}

const events = async (name: string, id: string) =>
  (await app.events()).filter((event) => event.name === name && event.record_id === id);

describe('browser.handoff_open', () => {
  it('holds the session and its task until a person comes, for an hour', async () => {
    const signedIn = await buildSignedIn(app);
    const session = await buildRunning(app, signedIn);
    await change(app, 'tasks', signedIn.task.id, { handoff_tries: 1 });
    const agent = app.platformAgent('operator', { productId: signedIn.product.id });
    const input = { session_id: session.id, reason: 'captcha' as const, detail: 'A puzzle', address: page };
    const handoff = await agent.ok('browser.handoff_open', input);
    const now = app.clock.now().getTime();
    expect(handoff).toMatchObject({
      session_id: session.id,
      state: 'open',
      reason: 'captcha',
      detail: 'A puzzle',
      origin: `https://${site}`,
      lapses_at: new Date(now + 60 * minute).toISOString(),
    });
    const row = await app.find('handoffs', handoff.id);
    expect(row).toMatchObject({ try_number: 2 });
    expect(row?.next_reminder_at).not.toBeNull();
    expect(await app.find('browser_sessions', session.id)).toMatchObject({
      state: 'handoff',
      challenge_count: 1,
    });
    expect(await app.find('tasks', signedIn.task.id)).toMatchObject({
      state: 'needs_person',
      queue_group: 'unblock',
    });
    expect(await events('handoff.opened', handoff.id)).toHaveLength(1);
    expect(await events('task.needs_person', signedIn.task.id)).toHaveLength(1);

    // The step is tried again, for example by a run that was taken up: the hand-off is there.
    expect((await agent.ok('browser.handoff_open', input)).id).toBe(handoff.id);
    expect(await events('handoff.opened', handoff.id)).toHaveLength(1);
  });

  it('takes the task of an approved item along, which is being sent', async () => {
    const { signedIn, approval, session } = await sending();
    await operator(signedIn).ok('browser.handoff_open', { session_id: session.id, reason: 'captcha' });
    expect(await app.find('tasks', signedIn.task.id)).toMatchObject({
      state: 'needs_person',
      queue_group: 'unblock',
    });
    expect(await events('task.needs_person', signedIn.task.id)).toHaveLength(1);
    expect(await app.find('approvals', approval.id)).toMatchObject({ state: 'approved' });
  });

  it('tries the task again when its session is lost while it is held, and sends the item once', async () => {
    const { signedIn, approval, session } = await sending();
    await operator(signedIn).ok('browser.handoff_open', { session_id: session.id, reason: 'captcha' });
    const { api } = app.main;
    await inOrg({ api }, org_id, (call) =>
      failSession({ call, machines: api.ports.machines }, session.id, {
        reason: 'place_lost',
        detail: 'The machine is gone',
        cookies_changed: false,
      }),
    );
    expect(await app.find('tasks', signedIn.task.id)).toMatchObject({ state: 'scheduled', handoff_tries: 1 });
    // The next session of the task finds the item, and posting it ends the task from where it stands.
    await switchOn(app, 'cloud_signed_in');
    const next = await app.as.member.ok('browser.session_open', { task_id: signedIn.task.id });
    await switchOff(app, 'cloud_signed_in');
    expect(next.approval_id).toBe(approval.id);
    await change(app, 'browser_sessions', next.id, {
      state: 'running',
      place: 'cloud',
      profile_id: session.profile_id,
      waits_for: null,
    });
    app.fakes.browser.answer(() => ({ outcome: 'done', url: `https://${site}/posts/after-retry`, step: 2 }));
    expect(await operator(signedIn).ok('browser.act', thePost(next.id))).toMatchObject({ state: 'done' });
    expect(await app.find('approvals', approval.id)).toMatchObject({ state: 'used' });
    expect(await app.find('tasks', signedIn.task.id)).toMatchObject({ state: 'done' });
    expect(await events('task.done', signedIn.task.id)).toHaveLength(1);
  });

  it('leaves a task alone that has gone on, and counts no challenge for a sign-in', async () => {
    const signedIn = await buildSignedIn(app, { state: 'held' });
    const session = await buildRunning(app, signedIn);
    await app.as.member.ok('browser.handoff_open', { session_id: session.id, reason: 'sign_in' });
    expect(await app.find('tasks', signedIn.task.id)).toMatchObject({ state: 'held' });
    expect(await app.find('browser_sessions', session.id)).toMatchObject({ challenge_count: 0 });
  });

  it('pauses what posts from the account at a challenge that is new to it, and not at the same one again', async () => {
    const signedIn = await buildSignedIn(app);
    const standing = await buildStandingApproval(app.build, {
      org_id,
      product_id: signedIn.product.id,
      venue_id: signedIn.venue.id,
      account_id: signedIn.account.id,
      state: 'active',
      given_by: people.dana.membershipId,
      given_at: app.clock.now(),
      starts_at: app.clock.now(),
      examples: json([{}, {}, {}]) as never,
    });
    const state = async () => (await app.find('standing_approvals', standing.id))?.state;
    const first = await buildRunning(app, signedIn);
    const hold = (session_id: string, reason: 'sign_in' | 'captcha') =>
      app.as.member.ok('browser.handoff_open', { session_id, reason });
    await hold(first.id, 'captcha');
    expect(await state()).toBe('paused');

    await change(app, 'standing_approvals', standing.id, {
      state: 'active',
      paused_at: null,
      pause_reason: null,
      trip: null,
      trip_record_kind: null,
      trip_record_id: null,
    });
    await app.as.member.ok('browser.session_close', { session_id: first.id });
    await change(app, 'browser_sessions', first.id, {
      state: 'stopped',
      ended_at: app.clock.now(),
    });
    const again = await buildBrowserSession(app.build, {
      org_id,
      account_id: signedIn.account.id,
      state: 'running',
    });
    await hold(again.id, 'captcha');
    expect(await state()).toBe('active');
  });

  it('refuses a session that does not run', async () => {
    const { session } = await buildOpenWeb(app, { state: 'queued', place: null });
    expect(
      await app.as.member.refused('browser.handoff_open', { session_id: session.id, reason: 'captcha' }),
    ).toMatchObject({ reason: 'state', next: { operation: 'browser.session_get' } });
  });
});

describe('browser.handoff_list', () => {
  it('has those that nobody took, newest first, by product, account and person', async () => {
    const signedIn = await buildSignedIn(app);
    const { product, account, task } = signedIn;
    const first = await buildRunning(app, signedIn, { state: 'handoff' });
    const older = await buildHandoff(app.build, {
      org_id,
      session_id: first.id,
      assigned_to: people.sam.membershipId,
      assigned_at: app.clock.now(),
    });
    const second = await buildBrowserSession(app.build, {
      org_id,
      product_id: product.id,
      state: 'handoff',
      allow_list: [site],
    });
    const newer = await buildHandoff(app.build, {
      org_id,
      session_id: second.id,
      opened_at: new Date(app.clock.now().getTime() + minute),
      lapses_at: new Date(app.clock.now().getTime() + 61 * minute),
    });
    const third = await buildBrowserSession(app.build, {
      org_id,
      product_id: product.id,
      state: 'handoff',
      allow_list: [site],
    });
    await buildHandoff(app.build, {
      org_id,
      session_id: third.id,
      state: 'taken',
      taken_by: people.dana.membershipId,
      taken_at: app.clock.now(),
    });
    const { items } = await app.as.viewer.ok('browser.handoff_list', { product_id: product.id });
    expect(items).toMatchObject([
      { id: newer.id, product_id: product.id, account: null },
      { id: older.id, account: { id: account.id }, task: { id: task.id }, place: 'cloud' },
    ]);
    const ids = async (input: object) =>
      (await app.as.viewer.ok('browser.handoff_list', input)).items.map(({ id }) => id);
    expect(await ids({ account_id: account.id })).toEqual([older.id]);
    expect(await ids({ assigned_to_me: true })).toEqual([older.id]);

    const one = await app.as.viewer.ok('browser.handoff_list', { product_id: product.id, limit: 1 });
    const two = await app.as.viewer.ok('browser.handoff_list', {
      product_id: product.id,
      limit: 1,
      cursor: one.next_cursor ?? '',
    });
    expect([one.items[0]?.id, two.items[0]?.id, two.next_cursor]).toEqual([newer.id, older.id, null]);

    const other = await buildOpenWeb(app);
    const agent = app.platformAgent('supervisor', { productId: other.product.id });
    expect((await agent.ok('browser.handoff_list', {})).items).toEqual([]);
  });
});

describe('browser.handoff_assign', () => {
  const held = async (values = {}) => {
    const { session, product } = await buildOpenWeb(app, { state: 'handoff' });
    return { product, handoff: await buildHandoff(app.build, { org_id, session_id: session.id, ...values }) };
  };

  it('names who takes it, and the event tells that person', async () => {
    const { handoff } = await held();
    const input = { handoff_id: handoff.id, membership_id: people.omar.membershipId };
    const answer = await app.as.member.ok('browser.handoff_assign', input);
    expect(answer).toMatchObject({ state: 'open', assigned_to: { name: 'Omar Haddad' } });
    expect(await app.find('handoffs', handoff.id)).toMatchObject({
      assigned_to: people.omar.membershipId,
      assigned_by: people.lin.membershipId,
      assigned_at: app.clock.now(),
    });
    expect(await events('handoff.assigned', handoff.id)).toHaveLength(1);
    await app.as.member.ok('browser.handoff_assign', input);
    expect(await events('handoff.assigned', handoff.id)).toHaveLength(1);
  });

  it('refuses a Viewer, a stranger, and a hand-off that somebody took', async () => {
    const { handoff } = await held();
    const assign = (handoff_id: string, membership_id: string) =>
      app.as.member.refused('browser.handoff_assign', { handoff_id, membership_id });
    expect(await assign(handoff.id, people.sam.membershipId)).toMatchObject({
      reason: 'invalid',
      field: 'membership_id',
    });
    expect(await assign(handoff.id, people.ravi.membershipId)).toMatchObject({ reason: 'not_found' });
    const { handoff: taken } = await held({
      state: 'taken',
      taken_by: people.dana.membershipId,
      taken_at: app.clock.now(),
    });
    expect(await assign(taken.id, people.omar.membershipId)).toMatchObject({ reason: 'state' });
  });
});

describe('browser.handoff_take', () => {
  it('gives the keyboard to one person, and stops the reminders', async () => {
    const { session } = await buildOpenWeb(app, { state: 'handoff' });
    const { id: handoff_id } = await buildHandoff(app.build, { org_id, session_id: session.id });
    expect(await app.as.member.ok('browser.handoff_take', { handoff_id })).toMatchObject({
      state: 'taken',
      taken_by: { name: 'Lin Wei' },
      taken_at: app.clock.now().toISOString(),
    });
    expect(await app.find('handoffs', handoff_id)).toMatchObject({
      last_input_at: app.clock.now(),
      next_reminder_at: null,
    });
    expect(await app.as.viewer.ok('browser.session_get', { session_id: session.id })).toMatchObject({
      state: 'handoff',
      hands: 'person',
    });
    // A second window of the same person has it too.
    await app.as.member.ok('browser.handoff_take', { handoff_id });
    expect(await events('handoff.taken', handoff_id)).toHaveLength(1);
    expect(await app.as.owner.refused('browser.handoff_take', { handoff_id })).toMatchObject({
      reason: 'state',
      next: { text: expect.stringContaining('Another person holds it') },
    });
  });

  it('is over with its hour, also before the timer came, and after it ended', async () => {
    const now = app.clock.now().getTime();
    for (const values of [
      { opened_at: new Date(now - 60 * minute), lapses_at: new Date(now) },
      { state: 'lapsed' },
    ]) {
      const { session } = await buildOpenWeb(app, { state: 'handoff' });
      const { id } = await buildHandoff(app.build, { org_id, session_id: session.id, ...values });
      expect(await app.as.member.refused('browser.handoff_take', { handoff_id: id })).toMatchObject({
        reason: 'state',
        next: { operation: 'browser.handoff_list' },
      });
    }
  });
});

describe('browser.handoff_return', () => {
  const taken = (session_id: string, values = {}) => {
    const opened = app.clock.now().getTime() - 20 * minute;
    return buildHandoff(app.build, {
      org_id,
      session_id,
      reason: 'captcha',
      state: 'taken',
      opened_at: new Date(opened),
      lapses_at: new Date(opened + 60 * minute),
      taken_by: people.lin.membershipId,
      taken_at: app.clock.now(),
      ...values,
    });
  };

  it('lets the session and its task go on, with the time that it was held given back', async () => {
    const signedIn = await buildSignedIn(app);
    await change(app, 'tasks', signedIn.task.id, { state: 'needs_person', queue_group: 'unblock' });
    const session = await buildRunning(app, signedIn, { state: 'handoff' });
    const { id: handoff_id } = await taken(session.id);
    expect(await app.as.owner.refused('browser.handoff_return', { handoff_id })).toMatchObject({
      reason: 'state',
    });
    expect(await app.as.member.ok('browser.handoff_return', { handoff_id })).toMatchObject({
      state: 'returned',
      ended_at: app.clock.now().toISOString(),
    });
    expect(await app.find('browser_sessions', session.id)).toMatchObject({
      state: 'running',
      deadline_at: new Date((session.deadline_at?.getTime() ?? 0) + 20 * minute),
      last_progress_at: app.clock.now(),
    });
    expect(await app.find('tasks', signedIn.task.id)).toMatchObject({
      state: 'preparing',
      queue_group: null,
    });
    expect(await events('handoff.returned', handoff_id)).toHaveLength(1);
    expect(await app.as.member.refused('browser.handoff_return', { handoff_id })).toMatchObject({
      reason: 'state',
      next: { operation: 'browser.session_get' },
    });
  });

  it('puts the task of an approved item back to be sent, and the item leaves once', async () => {
    const { signedIn, approval, session } = await sending();
    const { id } = await operator(signedIn).ok('browser.handoff_open', {
      session_id: session.id,
      reason: 'captcha',
    });
    await app.as.member.ok('browser.handoff_take', { handoff_id: id });
    await app.as.member.ok('browser.handoff_return', { handoff_id: id });
    expect(await app.find('tasks', signedIn.task.id)).toMatchObject({ state: 'sending', queue_group: null });
    expect(await events('task.sending', signedIn.task.id)).toHaveLength(1);
    app.fakes.browser.answer(() => ({ outcome: 'done', url: `https://${site}/posts/after-return`, step: 2 }));
    const before = app.fakes.browser.asked.length;
    const post = () => operator(signedIn).ok('browser.act', thePost(session.id));
    expect(await post()).toMatchObject({ state: 'done', approval_id: approval.id });
    expect(await post()).toMatchObject({ state: 'done', approval_id: approval.id });
    expect(app.fakes.browser.asked).toHaveLength(before + 1);
    expect(await app.find('tasks', signedIn.task.id)).toMatchObject({ state: 'done' });
  });

  /** The button of an approved post was pressed, and the page said nothing. A person took the hand-off. */
  async function unclear() {
    const { signedIn, approval, session } = await sending();
    await buildRecording(app.build, {
      org_id,
      session_id: session.id,
      action_log: JSON.stringify([
        {
          n: 1,
          at: app.clock.now().toISOString(),
          by: 'agent',
          what: 'press',
          address: page,
          outcome: 'failed',
          reason: 'The page did not say whether it was sent',
          cost_micros: 0,
          frame: null,
          once: approval.id,
          write: { approval_id: approval.id, draft_version_id: null, submits: true },
        },
      ]),
    });
    const { id } = await operator(signedIn).ok('browser.handoff_open', {
      session_id: session.id,
      reason: 'outside_payload',
    });
    const asks = { asks_whether_sent: true };
    expect(await app.as.member.ok('browser.handoff_take', { handoff_id: id })).toMatchObject(asks);
    expect(await app.as.member.ok('browser.session_get', { session_id: session.id })).toMatchObject(asks);
    const { items } = await app.as.member.ok('browser.handoff_list', {});
    expect(items.filter((one) => one.asks_whether_sent && one.id !== id)).toEqual([]);
    return { signedIn, approval, session, handoff_id: id };
  }

  it('asks whether a write was sent whose end the page did not say, and makes its records', async () => {
    const { signedIn, approval, session, handoff_id } = await unclear();
    expect(await app.as.member.refused('browser.handoff_return', { handoff_id })).toMatchObject({
      reason: 'invalid',
      field: 'was_sent',
    });
    const url = `https://${site}/posts/found`;
    for (const input of [{ url }, { url, was_sent: false }])
      expect(await app.as.member.refused('browser.handoff_return', { handoff_id, ...input })).toMatchObject({
        reason: 'invalid',
        field: 'url',
      });
    expect(await app.find('handoffs', handoff_id)).toMatchObject({ state: 'taken' });

    const given = await app.as.member.ok('browser.handoff_return', { handoff_id, was_sent: true, url });
    expect(given).toMatchObject({ state: 'returned', asks_whether_sent: false });
    expect(await app.find('approvals', approval.id)).toMatchObject({ state: 'used' });
    expect(await app.find('tasks', signedIn.task.id)).toMatchObject({ state: 'done' });
    const { items } = await app.as.member.ok('placement.list', { task_id: signedIn.task.id });
    expect(items).toMatchObject([{ url, state: 'recorded' }]);
    const looked = await app.as.member.ok('browser.session_get', { session_id: session.id });
    expect(looked).toMatchObject({ state: 'running', asks_whether_sent: false });
  });

  it('lets what was not sent be done once more', async () => {
    const { signedIn, approval, session, handoff_id } = await unclear();
    await app.as.member.ok('browser.handoff_return', { handoff_id, was_sent: false });
    expect(await app.find('approvals', approval.id)).toMatchObject({ state: 'approved' });
    expect(await app.find('tasks', signedIn.task.id)).toMatchObject({ state: 'sending' });
    expect(await app.as.member.ok('browser.session_get', { session_id: session.id })).toMatchObject({
      asks_whether_sent: false,
    });
  });

  it('leaves a task alone that waits for an approval', async () => {
    const signedIn = await buildSignedIn(app);
    await change(app, 'tasks', signedIn.task.id, { state: 'needs_person', queue_group: 'approve' });
    const session = await buildRunning(app, signedIn, { state: 'handoff' });
    await app.as.member.ok('browser.handoff_return', { handoff_id: (await taken(session.id)).id });
    expect(await app.find('tasks', signedIn.task.id)).toMatchObject({ state: 'needs_person' });
  });

  it('refuses one that nobody took', async () => {
    const { session } = await buildOpenWeb(app, { state: 'handoff' });
    const { id } = await buildHandoff(app.build, { org_id, session_id: session.id });
    expect(await app.as.member.refused('browser.handoff_return', { handoff_id: id })).toMatchObject({
      reason: 'state',
      next: { operation: 'browser.handoff_take' },
    });
  });

  it('makes the sign-in ready: a file and a key of its own in the cloud, and its sites', async () => {
    const { account } = await buildSignedIn(app);
    const profile = await buildBrowserProfile(app.build, { org_id, account_id: account.id });
    const session = await buildBrowserSession(app.build, {
      org_id,
      account_id: account.id,
      profile_id: profile.id,
      kind: 'sign_in',
      state: 'handoff',
      allow_list: [site, `*.${site}`],
    });
    const { id: handoff_id } = await taken(session.id, {
      reason: 'sign_in',
      origin: 'https://login.forum.example',
    });
    await app.as.member.ok('browser.handoff_return', { handoff_id });
    const ready = await app.find('browser_profiles', profile.id);
    expect(ready).toMatchObject({
      state: 'ready',
      signed_in_by: people.lin.membershipId,
      signed_in_at: app.clock.now(),
      file_key: `${org_id}/${profile.id}`,
      signed_in_origins: [`https://${site}`, `https://*.${site}`, 'https://login.forum.example'],
    });
    expect(ready?.wrapped_key?.length).toBeGreaterThan(32);
  });

  it('omits auxiliary Google SSO hosts from signed_in_origins for non-Google venues', async () => {
    const { account } = await buildSignedIn(app);
    const profile = await buildBrowserProfile(app.build, { org_id, account_id: account.id });
    const session = await buildBrowserSession(app.build, {
      org_id,
      account_id: account.id,
      profile_id: profile.id,
      kind: 'sign_in',
      state: 'handoff',
      allow_list: [site, 'accounts.google.com', 'accounts.youtube.com', 'apis.google.com'],
    });
    const { id: handoff_id } = await taken(session.id, {
      reason: 'sign_in',
      origin: `https://${site}`,
    });
    await app.as.member.ok('browser.handoff_return', { handoff_id });
    const ready = await app.find('browser_profiles', profile.id);
    expect(ready?.signed_in_origins).toEqual([`https://${site}`]);
  });

  it('ends the task that asked for the sign-in', async () => {
    const signedIn = await buildSignedIn(app);
    const session = await buildRunning(app, signedIn, { state: 'finished' });
    const profile_id = session.profile_id ?? '';
    const { task_id } = await app.as.admin.ok('browser.profile_reset', { profile_id });
    await change(app, 'browser_profiles', profile_id, { state: 'signing_in' });
    const signIn = await buildBrowserSession(app.build, {
      org_id,
      account_id: signedIn.account.id,
      profile_id,
      kind: 'sign_in',
      state: 'handoff',
    });
    await app.as.member.ok('browser.handoff_return', { handoff_id: (await taken(signIn.id)).id });
    expect(await app.find('tasks', task_id ?? '')).toMatchObject({ state: 'done' });
    expect(await events('task.done', task_id ?? '')).toHaveLength(1);
  });
});
