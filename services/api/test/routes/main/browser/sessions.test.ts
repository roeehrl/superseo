import { codonic, people } from '@superseo/api/testing';
import { json } from '@superseo/db';
import {
  buildBrowserProfile,
  buildBrowserSession,
  buildHandoff,
  buildRecording,
  buildVaultEntry,
} from '@superseo/testing/builders/connections_browser';
import { buildTask } from '@superseo/testing/builders/plans';
import { buildProduct, buildProductSource } from '@superseo/testing/builders/product';
import { buildAccount, buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  type BrowserApp,
  buildApprovedText,
  buildApprovedWrite,
  buildCloudProfile,
  buildForum,
  buildOpenWeb,
  buildRunnerNow,
  buildRunning,
  buildSignedIn,
  change,
  createBrowserApp,
  org_id,
  site,
  switchOff,
  switchOn,
} from './world.ts';

const minute = 60_000;
let app: BrowserApp;
beforeAll(async () => {
  app = await createBrowserApp();
});
afterAll(() => app.close());
afterEach(async () => {
  await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    // Each test counts the places of the cloud for itself.
    trx
      .updateTable('browser_sessions')
      .set({ state: 'stopped', ended_at: app.clock.now(), end_reason: 'person_stopped', waits_for: null })
      .where('state', 'in', ['queued', 'starting', 'running', 'handoff', 'closing'])
      .execute(),
  );
  await switchOff(app, 'cloud_signed_in');
  await switchOff(app, 'kill.browser');
});

const events = async (name: string, id: string) =>
  (await app.events()).filter((event) => event.name === name && event.record_id === id);

describe('browser.session_list and session_get', () => {
  it('has a tab for each kind of state, and filters by what the session is about', async () => {
    const signedIn = await buildSignedIn(app);
    const { product, account, task } = signedIn;
    const running = await buildRunning(app, signedIn);
    const make = (state: string, values = {}) =>
      buildBrowserSession(app.build, {
        org_id,
        product_id: product.id,
        state,
        allow_list: [site],
        ...values,
      });
    const ended = { ended_at: app.clock.now(), end_reason: 'goal_met' };
    const queued = await make('queued', { place: null });
    const held = await make('handoff');
    const finished = await make('finished', ended);
    const stopped = await make('stopped', { ...ended, end_reason: 'deadline' });
    const failed = await make('failed', { ...ended, end_reason: 'crashed' });
    const ids = async (input: object) =>
      (await app.as.viewer.ok('browser.session_list', { product_id: product.id, ...input })).items
        .map(({ id }) => id)
        .sort();
    const set = (...rows: { id: string }[]) => rows.map(({ id }) => id).sort();
    expect(await ids({ sessions: 'needs_you' })).toEqual(set(held));
    expect(await ids({ sessions: 'running' })).toEqual(set(queued, running));
    expect(await ids({ sessions: 'finished' })).toEqual(set(finished));
    expect(await ids({ sessions: 'stopped' })).toEqual(set(stopped, failed));
    expect(await ids({ account_id: account.id })).toEqual(set(running));
    expect(await ids({ task_id: task.id })).toEqual(set(running));
    expect(await ids({})).toHaveLength(6);

    const first = await app.as.viewer.ok('browser.session_list', { product_id: product.id, limit: 4 });
    const second = await app.as.viewer.ok('browser.session_list', {
      product_id: product.id,
      limit: 4,
      cursor: first.next_cursor ?? '',
    });
    expect(first.items).toHaveLength(4);
    expect(second).toMatchObject({ items: { length: 2 }, next_cursor: null });
    expect(new Set([...first.items, ...second.items].map(({ id }) => id)).size).toBe(6);
  });

  it('filters by the runner', async () => {
    const runner = await buildRunnerNow(app);
    const session = await buildBrowserSession(app.build, {
      org_id,
      state: 'running',
      place: 'runner',
      runner_id: runner.id,
      allow_list: [site],
    });
    const { items } = await app.as.viewer.ok('browser.session_list', { runner_id: runner.id });
    expect(items).toMatchObject([{ id: session.id, runner: { id: runner.id }, place: 'runner' }]);
  });

  it('shows an agent of one product the sessions of that product alone', async () => {
    const { product, session } = await buildOpenWeb(app);
    const other = await buildOpenWeb(app);
    const agent = app.platformAgent('supervisor', { productId: product.id });
    const { items } = await agent.ok('browser.session_list', {});
    expect(items.map(({ id }) => id)).toEqual([session.id]);
    expect(await agent.refused('browser.session_get', { session_id: other.session.id })).toMatchObject({
      reason: 'scope',
    });
  });

  it('gives the goal, the place, the hand-off, the recording and the log', async () => {
    const signedIn = await buildSignedIn(app);
    const session = await buildRunning(app, signedIn, {
      state: 'handoff',
      running_at: new Date(app.clock.now().getTime() - 2 * minute),
      step_count: 1,
      challenge_count: 1,
      opened_by: people.lin.membershipId,
    });
    const handoff = await buildHandoff(app.build, { org_id, session_id: session.id });
    const at = app.clock.now().toISOString();
    const recording = await buildRecording(app.build, {
      org_id,
      session_id: session.id,
      action_log: json([
        {
          n: 1,
          at,
          by: 'agent',
          what: 'open',
          address: `https://${site}/new`,
          outcome: 'done',
          reason: null,
          cost_micros: 1200,
          frame: null,
          element: 'New post',
          once: null,
        },
      ]) as never,
    });
    const answer = await app.as.viewer.call('browser.session_get', { session_id: session.id });
    expect(answer).toMatchObject({
      status: 'ok',
      data: {
        id: session.id,
        state: 'handoff',
        hands: 'nobody',
        goal: session.goal,
        account: { id: signedIn.account.id },
        task: { id: signedIn.task.id },
        handoff: { id: handoff.id, state: 'open' },
        recording: { id: recording.id },
        duration_ms: 2 * minute,
        challenge_count: 1,
        opened: { by: { name: 'Lin Wei' } },
        closed: null,
      },
    });
    // What a page calls its elements is text from outside, and never a field of ours.
    const data = JSON.stringify((answer as { data: unknown }).data);
    expect(data).toContain(`https://${site}/new`);
    expect(data).not.toContain('New post');
    expect(JSON.stringify((answer as { outside?: unknown }).outside)).toContain('Step 1: New post');
  });
});

describe('browser.session_open', () => {
  it('queues a session on the open web for a task, with the hosts of its place', async () => {
    const { task, product, session: running } = await buildOpenWeb(app);
    const session = await app.as.member.ok('browser.session_open', { task_id: task.id });
    expect(session).toMatchObject({
      kind: 'open_web',
      state: 'queued',
      product_id: product.id,
      task: { id: task.id },
      goal: task.title,
      place: null,
      waits_for: null,
      start_after: null,
      allow_list: [site],
      opened: { by: { name: 'Lin Wei' } },
    });
    expect(session.id).not.toBe(running.id);
    expect(await events('session.queued', session.id)).toHaveLength(1);
  });

  it('waits when both places of the cloud are taken', async () => {
    const { task } = await buildOpenWeb(app);
    await buildOpenWeb(app);
    expect(await app.as.member.ok('browser.session_open', { task_id: task.id })).toMatchObject({
      waits_for: 'cloud_slot',
    });
  });

  it('takes a place without a task, and the product of the agent that calls', async () => {
    const venue = await buildForum(app, { hosts: ['help.forum.example'] });
    const product = await buildProduct(app.build, { org_id });
    const session = await app
      .platformAgent('supervisor', { productId: product.id })
      .ok('browser.session_open', { venue_id: venue.id, goal: 'Read the rules' });
    expect(session).toMatchObject({ product_id: product.id, goal: 'Read the rules' });
    expect([...session.allow_list].sort()).toEqual([site, 'help.forum.example']);
  });

  it('opens what the task or the approved item names, and no place beside it', async () => {
    await switchOn(app, 'cloud_signed_in');
    const { task, product } = await buildOpenWeb(app, { state: 'finished' });
    const other = await buildVenue(app.build, { hosts: ['evil.example'], url: 'https://evil.example/' });
    const agent = app.platformAgent('supervisor', { productId: product.id });
    expect(
      await agent.refused('browser.session_open', { task_id: task.id, venue_id: other.id }),
    ).toMatchObject({ reason: 'invalid', field: 'venue_id' });
    expect(
      await agent.ok('browser.session_open', { task_id: task.id, venue_id: task.venue_id }),
    ).toMatchObject({ allow_list: [site] });
    // Nor by an account that belongs somewhere else.
    const stranger = await buildAccount(app.build, { org_id, venue_id: other.id });
    await buildCloudProfile(app, stranger.id);
    expect(
      await agent.refused('browser.session_open', { task_id: task.id, account_id: stranger.id }),
    ).toMatchObject({ reason: 'invalid', field: 'account_id' });

    const signedIn = await buildSignedIn(app);
    await buildCloudProfile(app, signedIn.account.id);
    const approval = await buildApprovedWrite(app, signedIn);
    expect(
      await app.as.member.refused('browser.session_open', { approval_id: approval.id, venue_id: other.id }),
    ).toMatchObject({ reason: 'invalid', field: 'venue_id' });
    expect(
      await app.as.member.refused('browser.session_open', { approval_id: approval.id, task_id: task.id }),
    ).toMatchObject({ reason: 'invalid', field: 'approval_id' });
  });

  it('opens the pages of the product when a task has no place', async () => {
    const product = await buildProduct(app.build, { org_id });
    await buildProductSource(app.build, {
      org_id,
      product_id: product.id,
      kind: 'site',
      url: 'https://pad.example/',
    });
    const task = await buildTask(app.build, { org_id, product_id: product.id });
    expect(await app.as.member.ok('browser.session_open', { task_id: task.id })).toMatchObject({
      allow_list: ['pad.example'],
    });
  });

  it('refuses a session that could open nothing, or that could open the platform', async () => {
    const product = await buildProduct(app.build, { org_id });
    const task = await buildTask(app.build, { org_id, product_id: product.id });
    expect(await app.as.member.refused('browser.session_open', { task_id: task.id })).toMatchObject({
      reason: 'guardrail',
      next: { operation: 'venue.get' },
    });
    const own = await buildVenue(app.build, { hosts: ['superseo.example'], url: null });
    expect(await app.as.member.refused('browser.session_open', { venue_id: own.id })).toMatchObject({
      reason: 'guardrail',
    });
  });

  it('refuses while the browser is stopped, for a task that ended and for another product', async () => {
    const { task, session } = await buildOpenWeb(app);
    const other = await buildProduct(app.build, { org_id });
    expect(
      await app.as.member.refused('browser.session_open', { task_id: task.id, product_id: other.id }),
    ).toMatchObject({ reason: 'invalid', field: 'product_id' });
    expect(await app.as.member.refused('browser.session_open', { venue_id: session.id })).toMatchObject({
      reason: 'not_found',
    });
    expect(
      await app
        .platformAgent('supervisor', { productId: other.id })
        .refused('browser.session_open', { task_id: task.id, product_id: other.id }),
    ).toMatchObject({ reason: 'scope' });
    await change(app, 'tasks', task.id, { state: 'done' });
    expect(await app.as.member.refused('browser.session_open', { task_id: task.id })).toMatchObject({
      reason: 'state',
    });
    await switchOn(app, 'kill.browser', false);
    expect(await app.as.member.refused('browser.session_open', { task_id: task.id })).toMatchObject({
      reason: 'switch',
    });
  });

  describe('for an account', () => {
    it('needs a sign-in in a place where the account may run', async () => {
      const { task, account } = await buildSignedIn(app);
      const input = { task_id: task.id, account_id: account.id };
      expect(await app.as.member.refused('browser.session_open', input)).toMatchObject({
        reason: 'state',
        next: { operation: 'browser.session_open' },
      });
      await buildCloudProfile(app, account.id);
      // While the switch is off every account behaves as "Runner only", and this one is on no runner.
      expect(await app.as.member.refused('browser.session_open', input)).toMatchObject({
        reason: 'switch',
        next: { operation: 'runner.list' },
      });
      await switchOn(app, 'cloud_signed_in');
      expect(await app.as.member.ok('browser.session_open', input)).toMatchObject({
        kind: 'signed_in',
        waits_for: null,
        account: { id: account.id },
      });
    });

    it('goes to the runner while the cloud is switched off, wherever the account runs', async () => {
      for (const runs_on of ['cloud_only', 'runner_first', 'runner_only']) {
        const { task, account } = await buildSignedIn(app);
        await change(app, 'accounts', account.id, { runs_on });
        const runner = await buildRunnerNow(app);
        await buildBrowserProfile(app.build, {
          org_id,
          account_id: account.id,
          runner_id: runner.id,
          state: 'ready',
        });
        await buildCloudProfile(app, account.id);
        const open = () =>
          app.as.member.ok('browser.session_open', { task_id: task.id, account_id: account.id });
        expect(await open(), runs_on).toMatchObject({ kind: 'signed_in', waits_for: null });
        const offline_since = new Date(app.clock.now().getTime() - 60 * minute);
        await change(app, 'runners', runner.id, { online_since: null, offline_since });
        expect(await open(), runs_on).toMatchObject({
          waits_for: 'runner',
          runner_offline_since: offline_since.toISOString(),
        });
      }
    });

    it('takes the account that the task names, and no other', async () => {
      await switchOn(app, 'cloud_signed_in');
      const { task, account } = await buildSignedIn(app);
      await buildCloudProfile(app, account.id);
      const second = await buildSignedIn(app);
      expect(
        await app.as.member.refused('browser.session_open', {
          task_id: task.id,
          account_id: second.account.id,
        }),
      ).toMatchObject({ reason: 'invalid', field: 'account_id' });
      expect(await app.as.member.ok('browser.session_open', { task_id: task.id })).toMatchObject({
        kind: 'signed_in',
        account: { id: account.id },
      });
      // Null asks for the open web, as the supervisor does to watch a post.
      expect(
        await app.as.member.ok('browser.session_open', { task_id: task.id, account_id: null }),
      ).toMatchObject({ kind: 'open_web', account: null });
    });

    it('waits for its runner for five minutes, and then goes to the cloud', async () => {
      await switchOn(app, 'cloud_signed_in');
      const { task, account } = await buildSignedIn(app);
      await change(app, 'accounts', account.id, { runs_on: 'runner_first' });
      const runner = await buildRunnerNow(app);
      await app.build.row('browser_profiles', {
        org_id,
        account_id: account.id,
        place: 'runner',
        runner_id: runner.id,
        state: 'ready',
        signed_in_at: app.clock.now(),
      });
      await buildCloudProfile(app, account.id);
      const open = () =>
        app.as.member.ok('browser.session_open', { task_id: task.id, account_id: account.id });
      expect(await open()).toMatchObject({ waits_for: null });
      const now = app.clock.now().getTime();
      await change(app, 'runners', runner.id, { online_since: null, offline_since: new Date(now - minute) });
      expect(await open()).toMatchObject({ waits_for: 'runner' });
      await change(app, 'runners', runner.id, { offline_since: new Date(now - 5 * minute) });
      // Why it goes to the cloud: since then the runner is off (18b section 3.3).
      const inCloud = await open();
      const since = new Date(now - 5 * minute).toISOString();
      expect(inCloud).toMatchObject({ waits_for: null, runner_offline_since: since });
      expect(
        (await app.as.viewer.ok('browser.session_list', { task_id: task.id })).items.find(
          ({ id }) => id === inCloud.id,
        ),
      ).toMatchObject({ runner_offline_since: since });
      await change(app, 'accounts', account.id, { runs_on: 'runner_only' });
      expect(await open()).toMatchObject({ waits_for: 'runner' });
    });

    it('waits while another session of the account is live, and refuses a paused account', async () => {
      const signedIn = await buildSignedIn(app);
      await buildRunning(app, signedIn);
      await switchOn(app, 'cloud_signed_in');
      const input = { task_id: signedIn.task.id, account_id: signedIn.account.id };
      expect(await app.as.member.ok('browser.session_open', input)).toMatchObject({ waits_for: 'account' });
      await change(app, 'accounts', signedIn.account.id, { paused_at: app.clock.now() });
      expect(await app.as.member.refused('browser.session_open', input)).toMatchObject({
        reason: 'switch',
        next: { operation: 'account.resume' },
      });
      await change(app, 'accounts', signedIn.account.id, { paused_at: null, removed_at: app.clock.now() });
      expect(await app.as.member.refused('browser.session_open', input)).toMatchObject({
        reason: 'not_found',
      });
    });
  });

  describe('for an approved item', () => {
    it('waits until the item may leave, and is opened once', async () => {
      await switchOn(app, 'cloud_signed_in');
      const signedIn = await buildSignedIn(app);
      await buildCloudProfile(app, signedIn.account.id);
      const leaves_at = new Date(app.clock.now().getTime() + 30 * minute);
      const approval = await buildApprovedWrite(app, signedIn, { leaves_at });
      const session = await app.as.member.ok('browser.session_open', { approval_id: approval.id });
      expect(session).toMatchObject({
        kind: 'signed_in',
        approval_id: approval.id,
        account: { id: signedIn.account.id },
        task: { id: signedIn.task.id },
        waits_for: 'start_after',
        start_after: leaves_at.toISOString(),
        allow_list: [site],
      });
      const again = await app
        .platformAgent('supervisor', { productId: signedIn.product.id })
        .ok('browser.session_open', { task_id: signedIn.task.id, account_id: signedIn.account.id });
      expect(again.id).toBe(session.id);
      expect(await events('session.queued', session.id)).toHaveLength(1);
    });

    it('is found by the task alone', async () => {
      await switchOn(app, 'cloud_signed_in');
      const signedIn = await buildSignedIn(app, { state: 'sending' });
      await buildCloudProfile(app, signedIn.account.id);
      const approval = await buildApprovedWrite(app, signedIn);
      expect(await app.as.member.ok('browser.session_open', { task_id: signedIn.task.id })).toMatchObject({
        kind: 'signed_in',
        approval_id: approval.id,
        account: { id: signedIn.account.id },
      });
    });

    it('is found when its text was released by approval.request', async () => {
      await switchOn(app, 'cloud_signed_in');
      const signedIn = await buildSignedIn(app, { state: 'sending' });
      await buildCloudProfile(app, signedIn.account.id);
      const { approval } = await buildApprovedText(app, signedIn);
      // As the supervisor asks for it: the task, the account and the place of the item.
      const session = await app
        .platformAgent('supervisor', { productId: signedIn.product.id })
        .ok('browser.session_open', {
          product_id: signedIn.product.id,
          task_id: signedIn.task.id,
          account_id: signedIn.account.id,
          venue_id: signedIn.venue.id,
        });
      expect(session).toMatchObject({ kind: 'signed_in', approval_id: approval.id });
      expect((await app.as.member.ok('browser.session_open', { approval_id: approval.id })).id).toBe(
        session.id,
      );
    });

    it('waits for a person where reading as the account does, also when only the item is named', async () => {
      await switchOn(app, 'cloud_signed_in');
      const signedIn = await buildSignedIn(app);
      await buildCloudProfile(app, signedIn.account.id);
      const approval = await buildApprovedWrite(app, signedIn);
      const agent = app.platformAgent('supervisor', { productId: signedIn.product.id });
      await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx
          .insertInto('org_settings')
          .values({ org_id })
          .onConflict((oc) => oc.doNothing())
          .execute(),
      );
      const row = { signed_in_read: { account_ids: [signedIn.account.id] } };
      await change(app, 'org_settings', org_id, { autonomy: json(row) });
      try {
        for (const input of [{ approval_id: approval.id }, { task_id: signedIn.task.id }]) {
          expect(await agent.call('browser.session_open', input)).toMatchObject({
            status: 'pending_approval',
          });
        }
        expect(
          await agent.call('browser.session_open', { task_id: signedIn.task.id, account_id: null }),
        ).toMatchObject({ status: 'ok' });
      } finally {
        await change(app, 'org_settings', org_id, { autonomy: json({}) });
      }
    });

    it('refuses one that was not approved, or that is no write of the browser', async () => {
      const signedIn = await buildSignedIn(app);
      const cancelled = await buildApprovedWrite(app, signedIn, {
        state: 'cancelled',
        cancelled_at: app.clock.now(),
        cancel_reason: 'It is old',
      });
      expect(
        await app.as.member.refused('browser.session_open', { approval_id: cancelled.id }),
      ).toMatchObject({ reason: 'state', next: { operation: 'approval.get' } });
      const mail = await buildApprovedWrite(app, signedIn, {
        operation: 'outreach.release',
        payload: { text: 'A mail' },
      });
      expect(await app.as.member.refused('browser.session_open', { approval_id: mail.id })).toMatchObject({
        reason: 'not_found',
      });
    });
  });

  describe('to sign in', () => {
    const cloud = { place: 'cloud' as const };

    it('makes the profile that the sign-in will fill', async () => {
      await switchOn(app, 'cloud_signed_in');
      const { account } = await buildSignedIn(app);
      const input = { account_id: account.id, sign_in_at: cloud };
      const session = await app.as.member.ok('browser.session_open', input);
      expect(session).toMatchObject({
        kind: 'sign_in',
        place: 'cloud',
        allow_list: [site, 'accounts.google.com', 'accounts.youtube.com', 'apis.google.com'],
        waits_for: null,
      });
      const row = await app.find('browser_sessions', session.id);
      expect(await app.find('browser_profiles', row?.profile_id ?? '')).toMatchObject({
        account_id: account.id,
        state: 'signing_in',
        place: 'cloud',
      });
      expect(await app.as.member.refused('browser.session_open', input)).toMatchObject({
        reason: 'state',
        next: { operation: 'browser.session_list' },
      });
      // The first try ended without a sign-in: the next one goes on with the same profile.
      await change(app, 'browser_sessions', session.id, {
        state: 'stopped',
        ended_at: app.clock.now(),
        end_reason: 'person_stopped',
      });
      const next = await app.as.member.ok('browser.session_open', input);
      expect((await app.find('browser_sessions', next.id))?.profile_id).toBe(row?.profile_id);
    });

    it('adds Google SSO hosts to signed_in sessions when the account has a Google SSO vault entry', async () => {
      await switchOn(app, 'cloud_signed_in');
      const signedIn = await buildSignedIn(app);
      await buildCloudProfile(app, signedIn.account.id);
      await buildVaultEntry(app.build, {
        org_id,
        account_id: signedIn.account.id,
        place: 'cloud',
        runner_id: null,
        kind: 'password',
        label: 'Google SSO',
        origin: 'https://accounts.google.com',
      });
      const session = await app.as.member.ok('browser.session_open', {
        task_id: signedIn.task.id,
        account_id: signedIn.account.id,
      });
      expect(session).toMatchObject({
        kind: 'signed_in',
        allow_list: [site, 'accounts.google.com', 'accounts.youtube.com', 'apis.google.com'],
      });
    });

    it('signs in again where the site signed the account out, and not where it is signed in', async () => {
      await switchOn(app, 'cloud_signed_in');
      const { account } = await buildSignedIn(app);
      const profile = await buildCloudProfile(app, account.id);
      const input = { account_id: account.id, sign_in_at: cloud };
      expect(await app.as.member.refused('browser.session_open', input)).toMatchObject({
        reason: 'state',
        next: { operation: 'browser.profile_reset' },
      });
      await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx
          .updateTable('browser_profiles')
          .set({ state: 'needs_sign_in', state_reason: 'signed_out' })
          .where('id', '=', profile.id)
          .execute(),
      );
      await app.as.member.ok('browser.session_open', input);
      expect(await app.find('browser_profiles', profile.id)).toMatchObject({
        state: 'signing_in',
        state_reason: null,
      });
    });

    it('goes to a runner that is enrolled, whatever the switch of the cloud says', async () => {
      const { account } = await buildSignedIn(app);
      const at = (runner_id: string) => ({
        account_id: account.id,
        sign_in_at: { place: 'runner' as const, runner_id },
      });
      const removed = await buildRunnerNow(app, { state: 'revoked' });
      expect(await app.as.member.refused('browser.session_open', at(removed.id))).toMatchObject({
        reason: 'state',
        next: { operation: 'runner.enroll_start' },
      });
      const old = await buildRunnerNow(app, { refused_at: app.clock.now() });
      expect(await app.as.member.refused('browser.session_open', at(old.id))).toMatchObject({
        reason: 'state',
      });
      expect(await app.as.member.refused('browser.session_open', at(account.id))).toMatchObject({
        reason: 'not_found',
      });
      const runner = await buildRunnerNow(app);
      expect(await app.as.member.ok('browser.session_open', at(runner.id))).toMatchObject({
        place: 'runner',
        runner: { id: runner.id },
      });
    });

    it('is started by a member, for a named account, where the cloud is allowed', async () => {
      const { account, product } = await buildSignedIn(app);
      expect(
        await app
          .platformAgent('supervisor', { productId: product.id })
          .refused('browser.session_open', { account_id: account.id, sign_in_at: cloud }),
      ).toMatchObject({ reason: 'role' });
      expect(
        await app.as.member.refused('browser.session_open', { account_id: account.id, sign_in_at: cloud }),
      ).toMatchObject({ reason: 'switch' });
      expect(await app.as.member.refused('browser.session_open', { sign_in_at: cloud })).toMatchObject({
        reason: 'invalid',
        field: 'account_id',
      });
    });
  });

  it('knows no account of another organization', async () => {
    const venue = await buildForum(app);
    const account = await buildAccount(app.build, { org_id, venue_id: venue.id });
    expect(await app.other.refused('browser.session_open', { account_id: account.id })).toMatchObject({
      reason: 'not_found',
    });
    expect(codonic.id).toBe(org_id);
  });
});

describe('browser.session_close', () => {
  it('is stopped by a person, and finished by the Operator', async () => {
    const one = await buildOpenWeb(app);
    const stopped = await app.as.member.ok('browser.session_close', {
      session_id: one.session.id,
      note: 'Not needed',
    });
    expect(stopped).toMatchObject({
      state: 'closing',
      ends_as: 'stopped',
      end_reason: 'person_stopped',
      closed: { by: { name: 'Lin Wei' } },
    });
    expect(await app.find('browser_sessions', one.session.id)).toMatchObject({ end_detail: 'Not needed' });

    const two = await buildOpenWeb(app);
    const agent = app.platformAgent('operator', { productId: two.product.id });
    expect(
      await agent.ok('browser.session_close', { session_id: two.session.id, goal_met: true }),
    ).toMatchObject({ ends_as: 'finished', end_reason: 'goal_met' });
    const three = await buildOpenWeb(app, {});
    expect(
      await app
        .platformAgent('operator', { productId: three.product.id })
        .ok('browser.session_close', { session_id: three.session.id }),
    ).toMatchObject({ ends_as: 'finished', end_reason: 'operator_closed' });
  });

  it('changes nothing for one that is closing or over', async () => {
    const { session } = await buildOpenWeb(app);
    await app.as.member.ok('browser.session_close', { session_id: session.id });
    const before = (await app.events()).length;
    expect(
      await app.as.member.ok('browser.session_close', { session_id: session.id, goal_met: true }),
    ).toMatchObject({ end_reason: 'person_stopped' });
    expect((await app.events()).length).toBe(before);
  });

  it('stops one that is held, and its task stays in the queue', async () => {
    const signedIn = await buildSignedIn(app, { state: 'needs_person' });
    const session = await buildRunning(app, signedIn, { state: 'handoff' });
    const handoff = await buildHandoff(app.build, { org_id, session_id: session.id });
    expect(await app.as.member.ok('browser.session_close', { session_id: session.id })).toMatchObject({
      state: 'closing',
      ends_as: 'stopped',
      end_reason: 'person_stopped',
      handoff: { id: handoff.id, state: 'cancelled' },
      closed: { by: { name: 'Lin Wei' } },
    });
    expect(await app.find('tasks', signedIn.task.id)).toMatchObject({ state: 'needs_person' });
    const names = (await app.events())
      .filter((event) => event.record_id === session.id)
      .map(({ name }) => name);
    expect(names).toEqual(['session.closing']);
    expect(await app.find('browser_profiles', session.profile_id ?? '')).toMatchObject({ state: 'ready' });
  });

  it('leaves no profile behind when the first sign-in is stopped, and keeps one that was signed in', async () => {
    for (const signed_in_at of [null, app.clock.now()]) {
      const { account } = await buildSignedIn(app);
      const profile = await buildBrowserProfile(app.build, { org_id, account_id: account.id, signed_in_at });
      const session = await buildBrowserSession(app.build, {
        org_id,
        account_id: account.id,
        profile_id: profile.id,
        kind: 'sign_in',
        state: 'handoff',
      });
      await app.as.member.ok('browser.session_close', { session_id: session.id });
      const left = await app.find('browser_profiles', profile.id);
      if (signed_in_at === null) expect(left).toBeUndefined();
      else expect(left).toMatchObject({ state: 'needs_sign_in', state_reason: 'The sign-in was stopped' });
    }
  });

  it('lets nobody stop what another person has in hand, and no agent what waits for a person', async () => {
    const { session, product } = await buildOpenWeb(app, { state: 'handoff' });
    const handoff = await buildHandoff(app.build, { org_id, session_id: session.id });
    const input = { session_id: session.id };
    const agent = app.platformAgent('operator', { productId: product.id });
    expect(await agent.refused('browser.session_close', input)).toMatchObject({ reason: 'state' });
    await change(app, 'handoffs', handoff.id, {
      state: 'taken',
      taken_by: people.dana.membershipId,
      taken_at: app.clock.now(),
      next_reminder_at: null,
    });
    expect(await app.as.member.refused('browser.session_close', input)).toMatchObject({ reason: 'state' });
    // The owner's coding agent is not the person at the keyboard.
    expect(await app.agent.operate.call('browser.session_close', input)).toMatchObject({ status: 'refused' });
    expect(await app.as.owner.ok('browser.session_close', input)).toMatchObject({ state: 'closing' });
  });

  it('ends one that waits at once, and refuses one that is starting', async () => {
    const queued = await buildOpenWeb(app, { state: 'queued', place: null, waits_for: 'cloud_slot' });
    const input = { session_id: queued.session.id };
    expect(await app.as.member.ok('browser.session_close', { ...input, note: 'Not needed' })).toMatchObject({
      state: 'stopped',
      ends_as: 'stopped',
      end_reason: 'person_stopped',
      waits_for: null,
      ended_at: app.clock.now().toISOString(),
      closed: { by: { name: 'Lin Wei' } },
    });
    expect(await events('session.stopped', queued.session.id)).toHaveLength(1);
    const two = await buildOpenWeb(app, { state: 'queued', place: null });
    expect(
      await app
        .platformAgent('operator', { productId: two.product.id })
        .ok('browser.session_close', { session_id: two.session.id }),
    ).toMatchObject({ state: 'stopped', end_reason: 'operator_closed' });
    const starting = await buildOpenWeb(app, { state: 'starting' });
    expect(
      await app.as.member.refused('browser.session_close', { session_id: starting.session.id }),
    ).toMatchObject({ reason: 'state' });
  });

  it('frees the account of a sign-in that waits for a runner that is off', async () => {
    const { account } = await buildSignedIn(app);
    const off = await buildRunnerNow(app, { offline_since: app.clock.now() });
    const runner = await buildRunnerNow(app);
    const at = (runner_id: string) => ({
      account_id: account.id,
      sign_in_at: { place: 'runner' as const, runner_id },
    });
    const first = await app.as.member.ok('browser.session_open', at(off.id));
    const row = await app.find('browser_sessions', first.id);
    expect(await app.as.member.refused('browser.session_open', at(runner.id))).toMatchObject({
      reason: 'state',
      next: { operation: 'browser.session_list' },
    });
    await app.as.member.ok('browser.session_close', { session_id: first.id });
    // Nobody ever signed in there, so nothing is left of it.
    expect(await app.find('browser_profiles', row?.profile_id ?? '')).toBeUndefined();
    expect(await app.as.member.ok('browser.session_open', at(runner.id))).toMatchObject({
      kind: 'sign_in',
      runner: { id: runner.id },
    });
  });
});
