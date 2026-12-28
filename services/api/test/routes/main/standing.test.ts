import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import type { MainInput } from '@superseo/api-contract/ops';
import { json } from '@superseo/db';
import { buildApproval, buildPlacement, buildStandingApproval } from '@superseo/testing/builders/draft';
import { buildLead, buildLeadPerson } from '@superseo/testing/builders/outreach';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildNotification } from '@superseo/testing/builders/tenancy';
import { buildOpportunity, buildVenue, buildVenueVerification } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { asJob } from '../../../src/domain/machines/call.ts';
import { conforms } from '../../conforms.ts';
import { createPlaces, type Places } from './approval/world.ts';

type ScopeFields = 'product_id' | 'kind' | 'scope';
let app: TestApp;
let world: Places;
const org_id = codonic.id;
const missing = '00000000-0000-4000-8000-000000000001';
const day = 86_400_000;
const now = () => app.clock.now().getTime();
const at = (ms: number) => new Date(now() + ms).toISOString();

beforeAll(async () => {
  app = await createTestApp();
  world = await createPlaces(app);
});
afterAll(() => app.close());

const get = (standing_approval_id: string) => app.as.member.ok('standing.get', { standing_approval_id });
const stored = (values: object = {}) =>
  buildStandingApproval(app.build, {
    org_id,
    product_id: world.product.id,
    venue_id: world.place.id,
    account_id: world.account.id,
    ...values,
  });
/** A proposal of a scope that no other has. */
const another = () => stored({ scope: { text_kinds: [`note_${app.build.next()}`], campaign: null } });
/** The versions that a stored one holds as its examples. */
const examplesOf = async (id: string) => {
  const row = await app.find('standing_approvals', id);
  return ((row?.examples ?? []) as unknown as { draft_version_id: string }[]).map(
    (one) => one.draft_version_id,
  );
};
const given = () => ({
  state: 'active',
  given_at: app.build.at(),
  given_by: people.dana.membershipId,
  starts_at: app.build.at(),
  examples: json([1, 2, 3].map(() => ({ draft_version_id: missing, checks: [] }))) as never,
});
const events = async (id: string) =>
  (await app.events()).filter(({ record_id }) => record_id === id).map(({ name }) => name);

describe('standing.propose', () => {
  test('proposes a scope, and says it in one sentence', async () => {
    const own = await createPlaces(app);
    const versions = [];
    for (let made = 0; made < 3; made += 1) versions.push((await own.text()).version.id);
    // One that a check flagged is no example.
    const flagged = await own.text();
    await own.recheck(flagged.version.id, 'reviewer', 'warn');
    const answer = await app.agent.operate.ok('standing.propose', own.proposal);
    expect(answer).toMatchObject({
      is_new: true,
      examples_missing: 0,
      standing_approval: {
        state: 'proposed',
        kind: 'post_api',
        product: { id: own.product.id },
        place: { id: own.place.id },
        account: { id: own.account.id },
        route: 'api',
        text_kind: 'weekly_note',
        scope: { text_kinds: ['weekly_note'], campaign_id: null },
        caps: { per_day: 1, per_week: null },
        budget_cents: 500,
        spent_cents: 0,
        ends_at: at(28 * day),
        ends_soon: false,
        hold_minutes: 0,
        used: { today: 0, this_week: 0 },
        proposed: { kind: 'person_agent', reason: 'It is the same note every week' },
        given_at: null,
        paused: null,
        ended: null,
        no_longer_possible: null,
        stopped_by: null,
        may_approve: { allowed: false },
      },
    });
    const { id, sentence, scope_hash, fingerprint } = answer.standing_approval;
    expect(sentence).not.toContain('It is the same note every week');
    expect(scope_hash.startsWith(fingerprint.replaceAll(' ', ''))).toBe(true);
    expect((await examplesOf(id)).sort()).toEqual(versions.sort());
    expect(await events(id)).toEqual(['standing.proposed']);
  });

  test('answers the proposal that waits for the same scope', async () => {
    const own = await createPlaces(app);
    const first = await app.as.member.ok('standing.propose', own.proposal);
    expect(first.examples_missing).toBe(3);
    const second = await app.as.member.ok('standing.propose', { ...own.proposal, reason: 'Once more' });
    expect(second).toMatchObject({ is_new: false, standing_approval: { id: first.standing_approval.id } });
    expect(await events(first.standing_approval.id)).toEqual(['standing.proposed']);
  });

  test('takes up the drafts that were made since, and can then be given', async () => {
    const own = await createPlaces(app);
    const first = await app.as.member.ok('standing.propose', own.proposal);
    expect(first).toMatchObject({ examples_missing: 3, examples_started: 0 });
    const { id, fingerprint } = first.standing_approval;
    const input = { standing_approval_id: id, fingerprint };
    expect(await app.as.owner.refused('standing.give', input)).toMatchObject({
      reason: 'state',
      next: { operation: 'standing.propose' },
    });
    const made = [];
    for (let index = 0; index < 3; index += 1) made.push((await own.text()).version.id);
    // The page shows what the proposal holds, and not what it could hold.
    const seen = await app.as.member.ok('standing.preview', { standing_approval_id: id });
    expect(seen).toMatchObject({ examples: [], examples_missing: 3 });
    const again = await app.as.member.ok('standing.propose', own.proposal);
    expect(again).toMatchObject({ is_new: false, examples_missing: 0, standing_approval: { id } });
    expect((await examplesOf(id)).sort()).toEqual(made.sort());
    expect((await app.audit('standing.propose')).at(-1)).toMatchObject({
      details: { examples_missing: 0 },
    });
    // The change is told by the name of its operation, and it is no second proposal.
    expect(await events(id)).toEqual(['standing.proposed', 'standing.propose']);
    expect((await app.as.owner.ok('standing.give', input)).state).toBe('active');
  });

  test('puts the drafts that are named first, and takes out one that no longer passes', async () => {
    const own = await createPlaces(app);
    const { id, fingerprint } = await own.propose();
    const [failing = '', ...kept] = await examplesOf(id);
    await own.recheck(failing, 'rulebook', 'fail');
    const { version } = await own.text();
    const again = await app.as.member.ok('standing.propose', { ...own.proposal, examples: [version.id] });
    expect(again).toMatchObject({ is_new: false, examples_missing: 0 });
    expect(await examplesOf(id)).toEqual([version.id, ...kept]);
    const input = { standing_approval_id: id, fingerprint };
    expect((await app.as.owner.ok('standing.give', input)).state).toBe('active');
    const other = await createPlaces(app);
    await other.propose();
    expect(
      await app.as.member.refused('standing.propose', { ...other.proposal, examples: [missing] }),
    ).toMatchObject({ reason: 'not_found' });
    expect(
      await app.as.member.refused('standing.propose', { ...other.proposal, examples: [version.id] }),
    ).toMatchObject({ reason: 'invalid', field: 'examples' });
  });

  test('starts a Drafter for the next planned tasks inside the scope, once for each', async () => {
    const own = await createPlaces(app);
    await own.text();
    const plan = (due_date: string, values: object = {}) =>
      own.task({
        kind: 'communities.community_post',
        account_id: own.account.id,
        route: 'api',
        due_date,
        ...values,
      });
    const near = await plan('2027-01-14');
    const far = await plan('2027-01-16');
    const last = await plan('2027-01-20');
    const elsewhere = await plan('2027-01-13', { venue_id: (await own.placeWith()).id });
    const first = await app.as.member.ok('standing.propose', own.proposal);
    expect(first).toMatchObject({ is_new: true, examples_missing: 2, examples_started: 2 });
    const states = async () =>
      Promise.all([near, far, last, elsewhere].map(async ({ id }) => (await app.find('tasks', id))?.state));
    expect(await states()).toEqual(['preparing', 'preparing', 'scheduled', 'scheduled']);
    const { items } = await app.as.member.ok('run.list', { product_id: own.product.id });
    expect(items.map(({ agent_type }) => agent_type)).toEqual(['drafter', 'drafter']);
    const details = await Promise.all(items.map(({ id }) => app.as.member.ok('run.get', { run_id: id })));
    for (const { id } of [near, far]) expect(JSON.stringify(details)).toContain(id);
    for (const { id } of [last, elsewhere]) expect(JSON.stringify(details)).not.toContain(id);
    // They are being written: proposing it again starts no second one.
    const again = await app.as.member.ok('standing.propose', own.proposal);
    expect(again).toMatchObject({ is_new: false, examples_missing: 2, examples_started: 0 });
  });

  test('is filled by each draft that passes its checks, and can then be given', async () => {
    const own = await createPlaces(app);
    const { standing_approval, examples_missing } = await app.as.member.ok('standing.propose', own.proposal);
    expect(examples_missing).toBe(3);
    const { id, fingerprint } = standing_approval;
    const { api } = app.main;
    /** What `draft.run_checks` does with a draft whose eight checks passed. */
    const pass = (draftId: string) =>
      asJob(
        { database: api.database, clock: app.clock, ids: api.ids, jobs: api.ports.jobs },
        { server: 'main', orgId: org_id, jobKind: 'draft.run_checks' },
        (call) => api.ports.machines.transition(call, { table: 'drafts', id: draftId, to: 'ready' }),
      );
    const made: string[] = [];
    for (let index = 0; index < 3; index += 1) {
      const { draft, version } = await own.text();
      await app.owner.transaction({ kind: 'job', app: 'app', orgId: org_id }, (trx) =>
        trx.updateTable('drafts').set({ state: 'drafting' }).where('id', '=', draft.id).execute(),
      );
      await pass(draft.id);
      made.push(version.id);
      const shown = await get(id);
      expect(shown.examples.map((one) => one.id).sort()).toEqual([...made].sort());
    }
    expect((await app.as.owner.ok('standing.give', { standing_approval_id: id, fingerprint })).state).toBe(
      'active',
    );
  });

  test('refuses what no scope may be', async () => {
    const propose = (more: object) =>
      app.as.member.refused('standing.propose', { ...world.proposal, ...more });
    expect(await propose({ caps: {} })).toMatchObject({ reason: 'invalid' });
    expect(await propose({ caps: { per_day: 500 } })).toMatchObject({ reason: 'guardrail' });
    expect(await propose({ ends_at: at(91 * day) })).toMatchObject({ field: 'ends_at' });
    expect(await propose({ ends_at: at(-1) })).toMatchObject({ field: 'ends_at' });
    expect(await propose({ scope: { lead_kind: 'journalist' } })).toMatchObject({ reason: 'invalid' });
    expect(await propose({ examples: [missing] })).toMatchObject({ reason: 'not_found' });
    // No hold is longer than a standing approval may last.
    expect(await propose({ hold_minutes: 90 * 24 * 60 + 1 })).toMatchObject({ field: 'hold_minutes' });
    const byHand = await world.placeWith({ post_route: 'by_hand' });
    expect(await propose({ venue_id: byHand.id })).toMatchObject({ reason: 'state' });
    const assisted = await world.placeWith({ text_tier: 'assisted_draft' });
    expect((await propose({ venue_id: assisted.id })).reason).not.toBe('invalid');
    expect(await propose({ product_id: missing })).toMatchObject({ reason: 'not_found' });
  });

  test('is not asked again by an agent for 28 days after a no', async () => {
    const own = await createPlaces(app);
    const { id } = await own.propose();
    await app.as.owner.ok('standing.decline', { standing_approval_id: id, reason: 'Not yet' });
    const agent = app.platformAgent('supervisor', { productId: own.product.id });
    expect(await agent.refused('standing.propose', own.proposal)).toMatchObject({ reason: 'limit' });
    expect((await app.as.member.ok('standing.propose', own.proposal)).is_new).toBe(true);
  });
});

describe('standing.give', () => {
  test('says what it does before it does it, and starts it', async () => {
    const own = await createPlaces(app);
    const { id, fingerprint, sentence } = await own.propose();
    const input = { standing_approval_id: id, fingerprint };
    const first = await app.as.owner.call('standing.give', input, { confirm: false });
    if (first.status !== 'needs_confirm') throw new Error(JSON.stringify(first));
    expect(first.would.what).toContain(sentence);
    expect(first.would.what).toContain('2027-02-09');
    expect(first.would.what).toContain('Dana Reyes');
    expect(first.would.what).toContain(fingerprint);
    expect(first.would.cost_micros).toBe(5_000_000);
    expect((await app.find('standing_approvals', id))?.state).toBe('proposed');
    const answer = await app.as.owner.ok('standing.give', { ...input, ends_at: at(14 * day) });
    expect(answer).toMatchObject({
      state: 'active',
      given_by: { id: people.dana.membershipId },
      given_at: at(0),
      starts_at: at(0),
      ends_at: at(14 * day),
    });
    expect(await events(id)).toContain('standing.given');
    const { history } = await get(id);
    expect(history.map(({ what }) => what)).toEqual(['proposed', 'given']);
  });

  test('refuses in both of its steps', async () => {
    const own = await createPlaces(app);
    const { id, fingerprint } = await own.propose();
    const input = { standing_approval_id: id, fingerprint };
    const both = async (values: object, as: keyof typeof app.as = 'owner') => {
      const said = await app.as[as].call('standing.give', { ...input, ...values }, { confirm: false });
      const done = await app.as[as].refused('standing.give', { ...input, ...values });
      expect(said).toMatchObject({ status: 'refused', refusal: { reason: done.reason } });
      return done;
    };
    expect(await both({ fingerprint: '0000 0000 0000' })).toMatchObject({ reason: 'state' });
    expect(await both({ ends_at: at(-day) })).toMatchObject({ field: 'ends_at' });
    expect(await both({ ends_at: at(91 * day) })).toMatchObject({ field: 'ends_at' });
    expect(await both({ standing_approval_id: missing })).toMatchObject({ reason: 'not_found' });
    await own.change('accounts', own.account.id, { paused_at: app.build.at() });
    expect(await both({})).toMatchObject({ reason: 'state' });
    await own.change('accounts', own.account.id, {
      paused_at: null,
      standing: 'limited',
      standing_at: app.build.at(),
    });
    expect(await both({})).toMatchObject({ reason: 'state' });
    await own.change('accounts', own.account.id, { standing: 'good' });
    const [example = ''] = await examplesOf(id);
    await own.recheck(example, 'rulebook', 'fail');
    expect(await both({})).toMatchObject({ reason: 'guardrail' });
    await own.recheck(example, 'rulebook', 'pass');
    // The place allows less than it did when the scope was proposed.
    await own.change('standing_approvals', id, { caps: { per_day: 500 } });
    expect(await both({})).toMatchObject({ reason: 'guardrail', field: 'pacing' });
    await own.change('standing_approvals', id, { caps: { per_day: 1, per_week: 2 } });
    await app.as.owner.ok('standing.give', input);
    expect(await both({})).toMatchObject({ reason: 'state' });
    const bare = await createPlaces(app);
    const { standing_approval } = await app.as.member.ok('standing.propose', bare.proposal);
    expect(
      await both({ standing_approval_id: standing_approval.id, fingerprint: standing_approval.fingerprint }),
    ).toMatchObject({ reason: 'state' });
  });

  test('names what changed where the scope is no longer possible, and is refused', async () => {
    const says = async (own: Places, id: string, fingerprint: string, words: string) => {
      const input = { standing_approval_id: id, fingerprint };
      expect((await get(id)).no_longer_possible).toContain(words);
      const { items } = await app.as.member.ok('standing.list', { product_id: own.product.id });
      expect(items.find((item) => item.id === id)?.no_longer_possible).toContain(words);
      for (const confirm of [false, true]) {
        const answer = await app.as.owner.call('standing.give', input, { confirm });
        expect(answer, words).toMatchObject({ status: 'refused', refusal: { reason: 'state' } });
      }
      expect((await app.find('standing_approvals', id))?.state).toBe('proposed');
    };
    const route = await createPlaces(app);
    const byRoute = await route.propose();
    await route.change('venues', route.place.id, { post_route: 'by_hand' });
    await says(route, byRoute.id, byRoute.fingerprint, `The route of ${route.place.name} changed`);

    const tier = await createPlaces(app);
    const byTier = await tier.propose();
    await tier.change('venues', tier.place.id, { text_tier: 'assisted_draft' });
    await says(tier, byTier.id, byTier.fingerprint, 'always needs a person now');

    const gone = await createPlaces(app);
    const byAccount = await gone.propose();
    await gone.change('accounts', gone.account.id, { removed_at: app.build.at() });
    await says(gone, byAccount.id, byAccount.fingerprint, 'was removed');

    const post = await createPlaces(app);
    const { mailbox, campaign } = await post.mail();
    const { standing_approval: mail } = await app.as.member.ok('standing.propose', {
      product_id: post.product.id,
      kind: 'email_answer',
      venue_id: post.place.id,
      mailbox_id: mailbox.id,
      scope: { campaign_id: campaign.id, reply_details: ['later'] },
      caps: { per_day: 1 },
      budget_cents: 100,
      reason: 'These answers are alike',
    });
    expect(mail).toMatchObject({ no_longer_possible: null, stopped_by: null });
    await post.change('mailboxes', mailbox.id, { state: 'reconnect_needed' });
    await says(post, mail.id, mail.fingerprint, 'is no longer connected');
  });

  test('is for the one whom the rule names', async () => {
    const own = await createPlaces(app);
    const { id, fingerprint } = await own.propose();
    const input = { standing_approval_id: id, fingerprint };
    expect((await app.agent.administer.call('standing.give', input)).status).toBe('refused');
    await own.change('org_settings', org_id, { approver_rule: 'admins' });
    expect((await app.as.member.refused('standing.give', input)).reason).toBe('role');
    const seen = await get(id);
    await own.change('org_settings', org_id, { approver_rule: 'any_member' });
    expect(seen.may_approve?.allowed).toBe(false);
    expect(seen.approver.members.map(({ id: member }) => member)).not.toContain(people.lin.membershipId);
  });
});

describe('standing.decline', () => {
  test('closes the proposal with the reason', async () => {
    const { id } = await world.propose();
    const answer = await app.as.owner.ok('standing.decline', {
      standing_approval_id: id,
      reason: 'I want to read these',
    });
    expect(answer).toMatchObject({
      state: 'declined',
      decline_reason: 'I want to read these',
      declined_by: { id: people.dana.membershipId },
      declined_at: at(0),
      may_approve: null,
    });
    expect(await events(id)).toContain('standing.declined');
    expect(
      await app.as.owner.refused('standing.decline', { standing_approval_id: id, reason: 'Again' }),
    ).toMatchObject({ reason: 'state' });
    expect(
      await app.as.owner.refused('standing.decline', { standing_approval_id: missing, reason: 'Not at all' }),
    ).toMatchObject({ reason: 'not_found' });
  });
});

describe('standing.list and standing.get', () => {
  test('shows what one let out, what it holds and what still leaves', async () => {
    const own = await createPlaces(app);
    const standing = await own.give();
    const released = (values: object) =>
      app.build.row('approvals', {
        org_id,
        product_id: own.product.id,
        kind: 'standing',
        operation: 'approval.request',
        asked_by_kind: 'platform_agent',
        payload: { text: 'A note' },
        payload_hash: 'a'.repeat(64),
        standing_approval_id: standing.id,
        second_reader: 'agreed',
        use_by: app.build.at(7 * day),
        ...values,
      });
    await released({ state: 'used', used_at: app.build.at(-day), leaves_at: app.build.at(-day) });
    await released({ state: 'approved', leaves_at: app.build.at(60_000) });
    const { version } = await own.ask();
    await own.readAgain(version.id, standing.id, 'disagreed', 'It is not like the others');
    const { items, counts } = await app.as.member.ok('standing.list', { product_id: own.product.id });
    expect(items).toMatchObject([
      {
        id: standing.id,
        used: { today: 1, this_week: 2 },
        went_out: { count: 1, last_at: at(-day) },
        leaves_later: 1,
        held: 1,
      },
    ]);
    expect(counts).toEqual({ proposed: 0, active: 1, paused: 0, ended: 0, declined: 0 });
  });

  test('says why it stopped, what ends it and what stands beside it', async () => {
    const own = await createPlaces(app);
    const values = { product_id: own.product.id, venue_id: own.place.id, account_id: own.account.id };
    const paused = await stored({
      ...values,
      ...given(),
      state: 'paused',
      paused_at: app.build.at(),
      trip: 'removed',
      trip_record_kind: 'placement',
      trip_record_id: missing,
    });
    const ending = await stored({
      ...values,
      ...given(),
      ends_at: app.build.at(2 * day),
      scope: { text_kinds: ['changelog'], campaign: null },
    });
    const over = await stored({
      ...values,
      ...given(),
      state: 'ended',
      ended_at: app.build.at(),
      ended_by: people.dana.membershipId,
      end_reason: 'person',
      scope: { text_kinds: ['question'], campaign: null },
    });
    const whole = await get(paused.id);
    expect(whole.paused).toMatchObject({
      by: null,
      trip: 'removed',
      record: { kind: 'placement', id: missing },
      rule_read_at: null,
    });
    expect(whole.paused?.says).toBeTruthy();
    expect(whole.trips.map(({ key }) => key)).toContain('removed');
    expect(whole.history.map(({ what }) => what).sort()).toEqual(['given', 'paused', 'proposed']);
    expect(await get(ending.id)).toMatchObject({ ends_soon: true, ended: null });
    expect(await get(over.id)).toMatchObject({
      ended: { by: { id: people.dana.membershipId }, reason: 'person' },
      no_longer_possible: null,
    });
    await own.change('org_settings', org_id, { outbound_paused: true, outbound_paused_at: app.build.at() });
    const stopped = await get(ending.id);
    await own.change('org_settings', org_id, { outbound_paused: false, outbound_paused_at: null });
    expect(stopped.stopped_by).toBe('All outbound work of the organization is paused.');
    await own.change('accounts', own.account.id, { paused_at: app.build.at() });
    expect((await get(ending.id)).stopped_by).toBe(`The account ${own.account.handle} is paused.`);
    await own.change('accounts', own.account.id, { paused_at: null });
    expect((await get(ending.id)).stopped_by).toBeNull();
    await own.change('accounts', own.account.id, { removed_at: app.build.at() });
    expect((await get(ending.id)).no_longer_possible).toBeTruthy();
  });

  test('shows the examples, and what a person approved like it', async () => {
    const own = await createPlaces(app);
    const like = await own.waiting();
    await app.approve(like.id);
    const { id } = await own.propose();
    const whole = await get(id);
    expect(whole.examples).toHaveLength(3);
    expect(whole.examples[0]).toMatchObject({ title: 'A note', version: 1, second_reader: null });
    expect(whole.examples[0]?.checks).toHaveLength(8);
    expect(whole.examples[0]?.checks.every(({ stands }) => stands === 'pass')).toBe(true);
    expect(whole.approved_like_it.map((one) => one.id)).toEqual([like.id]);
    expect(whole.never_covers.length).toBeGreaterThan(0);
    expect(whole.cap_ceiling).not.toBeNull();
  });

  test('filters, pages and keeps an agent to its product', async () => {
    const own = await createPlaces(app);
    const values = { product_id: own.product.id, venue_id: own.place.id, account_id: own.account.id };
    const made = [];
    for (const [index, kind] of ['a', 'b', 'c'].entries()) {
      made.push(
        await stored({
          ...values,
          scope: { text_kinds: [kind], campaign: null },
          created_at: app.build.at(-index * 1000),
          ...(index === 0 ? given() : {}),
        }),
      );
    }
    const { mailbox } = await own.mail();
    const list = (input: object) =>
      app.as.member.ok('standing.list', { product_id: own.product.id, ...input });
    const ids = async (input: object) => (await list(input)).items.map(({ id }) => id);
    const [first, second, third] = made.map(({ id }) => id);
    expect(await ids({ states: ['active'] })).toEqual([first]);
    expect(await ids({ kinds: ['email_first'] })).toEqual([]);
    expect(await ids({ venue_id: own.place.id, account_id: own.account.id })).toEqual([first, second, third]);
    expect(await ids({ mailbox_id: mailbox.id })).toEqual([]);
    const page = await list({ limit: 2 });
    expect(page.items.map(({ id }) => id)).toEqual([first, second]);
    expect(await ids({ limit: 2, cursor: page.next_cursor })).toEqual([third]);
    const agent = app.platformAgent('supervisor', { productId: own.product.id });
    const seen = await agent.ok('standing.list', {});
    expect(seen.items.map(({ id }) => id)).toEqual([first, second, third]);
    expect(seen.counts).toMatchObject({ proposed: 2, active: 1 });
    const other = await another();
    expect(await agent.refused('standing.get', { standing_approval_id: other.id })).toMatchObject({
      reason: 'scope',
    });
    expect(await app.other.refused('standing.get', { standing_approval_id: other.id })).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('what stands beside one', () => {
  const notice = (record_id: string, values: object) =>
    app.build.row('notifications', {
      org_id,
      event: 'standing.paused',
      record_kind: 'standing_approval',
      record_id,
      urgency: 'stop',
      ...values,
    });

  test('is the open notice about it, which can be left until a day', async () => {
    const own = await createPlaces(app);
    const { id } = await own.give();
    expect((await get(id)).notice).toBeNull();
    await notice(id, { event: 'standing.released', urgency: 'fyi' });
    await notice(id, { state: 'closed', closed_at: app.build.at(), closed_event: 'standing.resumed' });
    expect((await get(id)).notice).toBeNull();
    const ends = await notice(id, { event: 'standing.ending_soon', urgency: 'needs_you' });
    expect((await get(id)).notice).toEqual({
      notification_id: ends.id,
      event: 'standing.ending_soon',
      urgency: 'needs_you',
    });
    const stop = await notice(id, {});
    const { items } = await app.as.viewer.ok('standing.list', { product_id: own.product.id });
    expect(items[0]?.notice).toMatchObject({ notification_id: stop.id, urgency: 'stop' });
    // The one that a person left is the one that the page shows as left.
    await app.as.owner.ok('notification.snooze', { notification_id: ends.id, until: '2027-01-15' });
    const left = await get(id);
    expect(left.notice?.notification_id).toBe(ends.id);
    expect(left.left_until?.by).toMatchObject({ name: 'Dana Reyes' });
  });

  test('is until when its work runs alone if it is given, and if it is declined', async () => {
    const own = await createPlaces(app);
    const first = await own.give({ ends_at: at(5 * day) });
    expect((await get(first.id)).runs_alone).toBeNull();
    const { id } = await own.propose({
      scope: { text_kinds: ['release_note'], campaign_id: null },
      ends_at: at(20 * day),
    });
    expect((await get(id)).runs_alone).toEqual({
      if_given: { until: at(5 * day), stopped: false, product_until: at(5 * day) },
      if_declined: { until: at(5 * day), stopped: false, product_until: at(5 * day) },
    });
    // With no other left, the work goes on by this one alone.
    await app.as.member.ok('standing.end', { standing_approval_id: first.id });
    expect((await get(id)).runs_alone).toEqual({
      if_given: { until: at(20 * day), stopped: false, product_until: at(20 * day) },
      if_declined: { until: null, stopped: true, product_until: null },
    });
  });

  test('is what the place says of automated posts, for a post in the browser alone', async () => {
    const own = await createPlaces(app);
    const place = await own.placeWith({
      post_route: 'by_hand',
      reply_route: 'by_hand',
      automation_rule: 'No bots',
      automation_rule_read_on: '2027-01-02',
      account_risk: 'The account can be banned',
    });
    const posts = await stored({
      product_id: own.product.id,
      venue_id: place.id,
      account_id: own.account.id,
      kind: 'browser_post',
    });
    expect((await get(posts.id)).place_rule).toEqual({
      automation_rule: 'No bots',
      automation_rule_read_on: '2027-01-02',
      account_risk: 'The account can be banned',
    });
    expect((await get((await another()).id)).place_rule).toBeNull();
  });

  test('is whom an example is written to, and what one answers', async () => {
    const own = await createPlaces(app);
    const lead = await buildLead(app.build, { org_id, product_id: own.product.id, name: 'Studio One' });
    const person = await buildLeadPerson(app.build, {
      org_id,
      lead_id: lead.id,
      name: 'Ada Berg',
      email: 'ada@studio-one.example',
    });
    const mail = await own.text({ title: 'A question about your sets', lead_person_id: person.id });
    const url = `https://posts.example/${app.build.next()}`;
    const post = await buildOpportunity(app.build, {
      org_id,
      product_id: own.product.id,
      venue_id: own.place.id,
      url,
      title: '',
      extract: 'Does it move the folder too?',
      author_handle: '@noor',
    });
    const reply = await own.text({ answers_url: url });
    const unknown = await own.text({ answers_url: `${url}/gone` });
    const row = await stored({
      product_id: own.product.id,
      venue_id: own.place.id,
      account_id: own.account.id,
      examples: json(
        [mail, reply, unknown].map(({ version }) => ({ draft_version_id: version.id })),
      ) as never,
    });
    const answer = await app.as.viewer.call('standing.get', { standing_approval_id: row.id });
    if (answer.status !== 'ok') throw new Error(JSON.stringify(answer));
    expect(answer.data.examples).toMatchObject([
      {
        to: {
          lead_person_id: person.id,
          name: 'Ada Berg',
          address: 'ada@studio-one.example',
          lead: { id: lead.id, name: 'Studio One' },
        },
        subject: 'A question about your sets',
        answers: null,
      },
      {
        to: null,
        subject: null,
        answers: { what: 'post', source: url, url, record: { kind: 'opportunity', id: post.id } },
      },
      { answers: { what: 'post', source: null, url: `${url}/gone`, record: null } },
    ]);
    expect(answer.outside).toMatchObject([
      { from: '@noor', source: url, text: 'Does it move the folder too?' },
    ]);
    expect(JSON.stringify(answer.data)).not.toContain('Does it move the folder');
  });
});

describe('what a new one may name', () => {
  test('is every place and account that a kind can cover, and what its scope may say', async () => {
    const own = await createPlaces(app);
    const { mailbox, audience, campaign } = await own.mail();
    const buyers = await buildVenue(app.build, {
      network: 'email',
      community: `buyer-${app.build.next()}`,
      text_tier: 'draft_ok',
      verify_state: 'verified',
    });
    const strict = await own.placeWith({ text_tier: 'assisted_draft' });
    const byHand = await own.placeWith({ post_route: 'by_hand', reply_route: 'by_hand' });
    await own.text({ text_kind: 'weekly_note' });
    await own.text({ text_kind: 'reply', answers_url: 'https://posts.example/one' });
    const list = (more: object) =>
      app.as.viewer.ok('standing.list', { product_id: own.product.id, limit: 1, ...more });
    expect((await list({})).choices).toBeNull();
    const { choices } = await list({ with_choices: true });
    const ways = (account_id: string) =>
      choices?.from
        .filter(({ account }) => account?.id === account_id)
        .map(({ kind, route, place }) => [kind, route, place?.id]);
    expect(ways(own.account.id)).toEqual([
      ['post_api', 'api', own.place.id],
      ['reply_api', 'api', own.place.id],
    ]);
    expect(choices?.from.filter((one) => one.mailbox?.id === mailbox.id)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'email_first',
          place: expect.objectContaining({ id: buyers.id }),
          lead_kind: buyers.community,
          account: null,
        }),
      ]),
    );
    expect(choices?.from.some(({ place }) => place?.id === strict.id || place?.id === byHand.id)).toBe(false);
    expect(choices?.products).toEqual([
      {
        product_id: own.product.id,
        name: own.product.name,
        text_kinds: {
          posts: ['community_post', 'weekly_note'],
          replies: ['community_reply', 'reply', 'thread_reply'],
        },
        campaigns: [{ id: campaign.id, name: 'Spring', audience_id: audience.id }],
        audiences: [
          {
            id: audience.id,
            name: 'Tool makers',
            traits: ['makes tools'],
            roles: ['Founder'],
            disqualifiers: [],
          },
        ],
        listings: [],
        listing_texts: [],
      },
    ]);
    // What it offers can be proposed as it stands.
    const [first] = choices?.from.filter(({ account }) => account?.id === own.account.id) ?? [];
    expect(
      await app.as.member.ok('standing.preview', {
        product_id: own.product.id,
        kind: first?.kind,
        venue_id: first?.place?.id,
        account_id: first?.account?.id,
        route: first?.route,
        scope: { text_kinds: ['weekly_note'], campaign_id: null },
      }),
    ).toMatchObject({ cap_ceiling: first?.cap_ceiling, same_scope: null });
  });

  test('has the switch "Let the platform post here as me", the stores and the directories', async () => {
    const own = await createPlaces(app);
    const site = await own.placeWith({ post_route: 'by_hand', reply_route: 'by_hand' });
    await app.build.row('org_venue_overrides', {
      org_id,
      venue_id: site.id,
      autopost: json({
        [own.account.id]: { by: people.dana.membershipId, at: app.build.at().toISOString() },
      }) as never,
    });
    const directory = await buildVenue(app.build, {
      network: `directory-${app.build.next()}`,
      directory_kind: 'software_directory',
      post_route: 'browser',
      verify_state: 'verified',
    });
    const listed = await own.accountWith({ venue_id: directory.id });
    const { choices } = await app.as.viewer.ok('standing.list', {
      product_id: own.product.id,
      with_choices: true,
    });
    const of = (id: string) =>
      choices?.from
        .filter(({ account }) => account?.id === id)
        .map(({ kind, route, place, directory_kind }) => [kind, route, place?.id ?? null, directory_kind]);
    expect(of(own.account.id)).toContainEqual(['browser_post', 'browser', site.id, null]);
    expect(of(listed.id)).toEqual([
      ['listing_change', 'browser', directory.id, null],
      ['directory_form', 'browser', null, 'software_directory'],
    ]);
  });
});

/** Chapter 13 section 5.3: what an account named after the product posts on its own feed, with the replies there. */
describe('the own channel on a network whose place is Assisted draft', () => {
  let network: Promise<{ id: string }> | null = null;
  async function channel() {
    const own = await createPlaces(app);
    // An account is on the entry of its whole network, which there is once.
    network ??= buildVenue(app.build, { network: 'bluesky', text_tier: 'assisted_draft' });
    const { id: venue_id } = await network;
    const bluesky = await buildVenue(app.build, {
      network: 'bluesky',
      community: `feed-${app.build.next()}`,
      text_tier: 'assisted_draft',
      verify_state: 'verified',
      post_route: 'api',
      reply_route: 'api',
    });
    const brand = await own.accountWith({ venue_id, is_brand_account: true, owner_id: null });
    const person = await own.accountWith({ venue_id, owner_id: null });
    const ask = (account_id: string, more: object = {}) =>
      app.as.member.call('standing.preview', {
        product_id: own.product.id,
        kind: 'reply_api',
        venue_id: bluesky.id,
        account_id,
        scope: { text_kinds: ['reply'], campaign_id: null },
        ...more,
      });
    return { ...own, bluesky, brand, person, ask };
  }

  test('can be covered from the account named after the product, and from no other', async () => {
    const own = await channel();
    expect(await own.ask(own.brand.id)).toMatchObject({ status: 'ok' });
    expect(await own.ask(own.brand.id, { kind: 'post_api' })).toMatchObject({ status: 'ok' });
    expect(await own.ask(own.person.id)).toMatchObject({
      status: 'refused',
      refusal: { reason: 'guardrail', field: 'text_tier' },
    });
    // The organization can only tighten, and that holds in its own channel too.
    await app.build.row('org_venue_overrides', {
      org_id,
      venue_id: own.bluesky.id,
      text_tier: 'assisted_draft',
      tightened_at: app.build.at(),
      tightened_by: people.dana.membershipId,
    });
    expect(await own.ask(own.brand.id)).toMatchObject({ status: 'refused' });
  });

  test('is not covered while nobody verified the rules of the place', async () => {
    const own = await channel();
    await own.change('venues', own.bluesky.id, { verify_state: 'unverified' });
    expect(await own.ask(own.brand.id)).toMatchObject({ status: 'refused' });
  });

  test('has the replies under its own posts, and none in the thread of somebody else', async () => {
    const own = await channel();
    const written = async (values: object) => {
      const made = await own.text(
        { account_id: own.brand.id, ...values },
        { venue_id: own.bluesky.id, text_kind: 'reply' },
      );
      return made.version.id;
    };
    const placed = (draft_version_id: string, values: object = {}) =>
      buildPlacement(app.build, {
        org_id,
        product_id: own.product.id,
        venue_id: own.bluesky.id,
        account_id: own.brand.id,
        draft_version_id,
        url: `https://bsky.example/post/${app.build.next()}`,
        ...values,
      });
    const note = await placed(await written({ answers_url: null }));
    const asked = `https://bsky.example/post/${app.build.next()}`;
    await buildOpportunity(app.build, {
      org_id,
      product_id: own.product.id,
      venue_id: own.bluesky.id,
      origin: 'reply',
      placement_id: note.id,
      url: asked,
      reply_kind: 'question',
    });
    const elsewhere = `https://bsky.example/post/${app.build.next()}`;
    const guest = await placed(await written({ answers_url: elsewhere }));
    const request = async (answers_url: string) => {
      const row = await buildApproval(app.build, {
        org_id,
        product_id: own.product.id,
        venue_id: own.bluesky.id,
        account_id: own.brand.id,
        route: 'api',
        standing_kind: 'reply_api',
        text_kind: 'reply',
        draft_version_id: await written({ answers_url }),
      });
      return row.id;
    };
    const inside = [
      await request(note.url),
      await request(asked),
      await request(
        (await placed(await written({ answers_url: note.url }), { parent_placement_id: note.id })).url,
      ),
    ];
    const outside = [await request(elsewhere), await request(guest.url)];
    const answer = await own.ask(own.brand.id);
    if (answer.status !== 'ok') throw new Error(JSON.stringify(answer));
    expect(answer.data.past.items.map(({ approval_id }) => approval_id).sort()).toEqual(inside.sort());
    const tier = async (approval_id: string) =>
      (await app.as.viewer.ok('approval.get', { approval_id })).text_tier;
    expect(await tier(inside[1] ?? '')).toBe('draft_ok');
    expect(await tier(outside[0] ?? '')).toBe('assisted_draft');
  });
});

describe('every kind of scope', () => {
  test('is previewed, proposed and read back in the words of the call', async () => {
    const own = await createPlaces(app);
    const { mailbox, audience, campaign } = await own.mail();
    const listing = await own.waiting();
    const { product_id } = own.proposal;
    const here = { product_id, venue_id: own.place.id, account_id: own.account.id };
    const store = { store: 'app_store', product_source_id: null };
    const scopes: (MainInput<'standing.preview'> & Pick<MainInput<'standing.propose'>, ScopeFields>)[] = [
      { ...here, kind: 'reply_api', scope: { text_kinds: ['reply'], campaign_id: campaign.id } },
      {
        ...here,
        kind: 'review_reply',
        scope: { listing: store, star_range: { from: 4, to: 5 }, review_kinds: ['praise'] },
      },
      {
        ...here,
        kind: 'listing_change',
        route: 'api',
        scope: { listing: store, locale: 'en-US', fields: ['keywords', 'subtitle'] },
      },
      {
        product_id,
        venue_id: own.place.id,
        mailbox_id: mailbox.id,
        kind: 'email_first',
        scope: {
          campaign_id: campaign.id,
          lead_kind: 'buyer',
          audience_rule: {
            audience_id: audience.id,
            traits: ['makes tools'],
            roles: ['Founder'],
            disqualifiers: [],
          },
        },
      },
    ];
    for (const scope of scopes) {
      const seen = await app.as.member.ok('standing.preview', { ...scope, caps: { per_day: 1 } });
      const { standing_approval: made } = await app.as.member.ok('standing.propose', {
        ...scope,
        caps: { per_day: 1 },
        budget_cents: seen.budget_cents,
        reason: 'These are alike',
      });
      expect(made.sentence, scope.kind).toBe(seen.sentence);
      expect(made.scope_hash).toBe(seen.scope_hash);
      expect(made.scope, scope.kind).toMatchObject(scope.scope);
      expect(made.no_longer_possible).toBeNull();
      const again = await app.as.member.ok('standing.preview', { standing_approval_id: made.id });
      expect(again).toMatchObject({ scope_hash: made.scope_hash, same_scope: { id: made.id } });
      expect(again.examples_missing).toBe(3);
    }
    // A listing text goes to directories once a person approved it as an item.
    const form = {
      product_id,
      account_id: own.account.id,
      kind: 'directory_form' as const,
      scope: { directory_kind: 'startup_directory', listing_text: listing.version.id },
    };
    await app.approve(listing.id);
    const shown = await app.as.member.ok('standing.preview', form);
    expect(shown).toMatchObject({ route: 'browser', scope: form.scope });
  });

  test('counts the people of a sequence, and not its emails', async () => {
    const own = await createPlaces(app);
    const { mailbox, audience, campaign } = await own.mail();
    const people_of = [];
    for (let made = 0; made < 3; made += 1) {
      const n = app.build.next();
      const lead = await app.build.row('leads', {
        org_id,
        product_id: own.product.id,
        campaign_id: campaign.id,
        audience_id: audience.id,
        kind: 'buyer',
        name: `Company ${n}`,
        source: 'run',
        // They were written to since.
        stage: 'in_sequence',
      });
      people_of.push(
        await app.build.row('lead_people', {
          org_id,
          lead_id: lead.id,
          name: `Person ${n}`,
          role: 'founder',
          email: `person-${n}@company-${n}.example`,
          email_check: 'ok',
          last_written_at: app.build.at(),
        }),
      );
    }
    const sequence = await app.build.row('sequences', {
      org_id,
      name: 'Spring makers',
      product_id: own.product.id,
      campaign_id: campaign.id,
      mailbox_id: mailbox.id,
      lead_kind: 'buyer',
      cap_per_day: 2,
      not_after: app.build.at(20 * day),
    });
    for (const person of people_of) {
      await app.build.row('sequence_enrollments', {
        org_id,
        sequence_id: sequence.id,
        lead_id: person.lead_id,
        lead_person_id: person.id,
        address_hash: Buffer.alloc(32, app.build.next()),
      });
    }
    const { version } = await own.text({ account_id: null }, { text_kind: 'first_email' });
    const { id } = await buildApproval(app.build, {
      org_id,
      product_id: own.product.id,
      operation: 'outreach.sequence_start',
      campaign_id: campaign.id,
      draft_version_id: version.id,
      record_kind: 'sequence',
      record_id: sequence.id,
      sends_total: 3,
      standing_kind: 'email_first',
      text_kind: 'first_email',
      venue_id: own.place.id,
      mailbox_id: mailbox.id,
      route: 'api',
      created_at: app.build.at(-5 * day),
      payload: {
        messages: people_of.map(({ email }) => ({ to: email, step: 1, text: version.body })),
        people: people_of.map((person) => person.id),
        cap_per_day: 2,
        not_after: app.build.at(20 * day).toISOString(),
      },
    });
    const { past } = await app.as.member.ok('standing.preview', {
      product_id: own.product.id,
      kind: 'email_first',
      venue_id: own.place.id,
      mailbox_id: mailbox.id,
      caps: { per_day: 2 },
      scope: {
        campaign_id: campaign.id,
        lead_kind: 'buyer',
        audience_rule: {
          audience_id: audience.id,
          traits: ['makes tools'],
          roles: ['Founder'],
          disqualifiers: [],
        },
      },
    });
    expect(past).toMatchObject({ would_have_left: 1, units_left: 3, items: [{ approval_id: id, units: 3 }] });
  });
});

describe('standing.preview', () => {
  test('says what the last 28 days and the next 14 would have been', async () => {
    const own = await createPlaces(app);
    const two = [await own.waiting(), await own.waiting()];
    const { version } = await own.text();
    await own.recheck(version.id, 'reviewer', 'warn');
    const flagged = await app.agent.operate.call('approval.request', { draft_version_id: version.id });
    if (flagged.status !== 'pending_approval') throw new Error(JSON.stringify(flagged));
    const old = await own.waiting();
    await own.change('approvals', old.id, { created_at: app.build.at(-40 * day) });
    const task = {
      kind: 'communities.community_post',
      account_id: own.account.id,
      route: 'api',
    };
    await own.task({ ...task, due_date: '2027-01-14' });
    const { caps: _caps, budget_cents: _budget, reason: _reason, ...scope } = own.proposal;
    const answer = await app.as.member.ok('standing.preview', { ...scope, caps: { per_day: 1 } });
    expect(answer).toMatchObject({
      standing_approval_id: null,
      kind: 'post_api',
      route: 'api',
      caps: { per_day: 1, per_week: null },
      same_scope: null,
      past: {
        from: '2026-12-16',
        to: '2027-01-12',
        would_have_left: 2,
        would_have_waited: 1,
        units_left: 2,
      },
      next: { from: '2027-01-12', to: '2027-01-25', later: 0 },
      examples_missing: 0,
      budget_is_known: false,
    });
    const items = new Map(answer.past.items.map((item) => [item.approval_id, item]));
    expect([...items.keys()].sort()).toEqual([...two.map(({ id }) => id), flagged.approval.id].sort());
    expect(items.get(flagged.approval.id)).toMatchObject({ leaves_at: null, waits_because: 'check' });
    // One a day: the second leaves on the day after.
    const left = two.map(({ id }) => items.get(id)?.leaves_at?.slice(0, 10)).sort();
    expect(left).toEqual(['2027-01-12', '2027-01-13']);
    expect(answer.past.days).toHaveLength(28);
    expect(answer.past.days.reduce((sum, { waited }) => sum + waited, 0)).toBe(1);
    expect(answer.next.days).toHaveLength(14);
    expect(answer.next.would_leave).toBe(1);
    expect(answer.next.items).toMatchObject([{ due_date: '2027-01-14', leaves_on: '2027-01-14' }]);
    expect(answer.budget_cents).toBeGreaterThan(0);
    expect(answer.examples).toHaveLength(3);
    expect(answer.sentence.length).toBeGreaterThan(10);
  });

  test('reads one that is stored, and what its readings cost', async () => {
    const own = await createPlaces(app);
    const { id, scope_hash } = await own.propose();
    await app.build.row('model_calls', {
      org_id,
      product_id: own.product.id,
      task: 'reviewer.second',
      provider: 'anthropic',
      model: 'one',
      outcome: 'ok',
      cost_micros: 20_000,
      created_at: app.build.at(),
    });
    const answer = await app.as.member.ok('standing.preview', { standing_approval_id: id });
    expect(answer).toMatchObject({
      standing_approval_id: id,
      scope_hash,
      same_scope: { id, state: 'proposed' },
      caps: { per_day: 1 },
      // 28 days of one item a day, at two cents.
      budget_cents: 57,
      budget_is_known: true,
      examples_missing: 0,
    });
  });

  test('has what it released already on the day it leaves, once, and counts it in its caps', async () => {
    const own = await createPlaces(app);
    const { id } = await own.give();
    const plan = (due_date: string) =>
      own.task({
        kind: 'communities.community_post',
        state: 'preparing',
        account_id: own.account.id,
        route: 'api',
        due_date,
      });
    const task = await plan('2027-01-14');
    const next = async () => (await app.as.member.ok('standing.preview', { standing_approval_id: id })).next;
    expect((await next()).items).toMatchObject([
      { task_id: task.id, approval_id: null, leaves_on: '2027-01-14' },
    ]);
    const { version } = await own.ask({}, { task_id: task.id });
    const [approval_id = ''] = (await own.readAgain(version.id, id, 'agreed', 'It fits')).released;
    const row = await app.find('approvals', approval_id);
    expect(row?.leaves_at?.toISOString().slice(0, 10)).toBe('2027-01-14');
    const second = await plan('2027-01-14');
    const answer = await next();
    // One a day: the other of the same day leaves on the day after.
    expect(answer).toMatchObject({
      would_leave: 2,
      items: [
        { task_id: task.id, approval_id, due_date: '2027-01-14', leaves_on: '2027-01-14' },
        { task_id: second.id, approval_id: null, leaves_on: '2027-01-15' },
      ],
    });
    expect(answer.days.filter(({ leave }) => leave > 0)).toEqual([
      { date: '2027-01-14', leave: 1 },
      { date: '2027-01-15', leave: 1 },
    ]);
    await own.change('approvals', approval_id, { state: 'used', used_at: app.build.at(), sends_done: 1 });
    expect((await next()).items.map((item) => item.approval_id)).not.toContain(approval_id);
  });

  test('takes the scope as the Supervisor gives it, with a null for what it does not name', async () => {
    const own = await createPlaces(app);
    const agent = app.platformAgent('supervisor', { productId: own.product.id });
    const answer = await agent.ok('standing.preview', {
      product_id: own.product.id,
      kind: 'post_api',
      venue_id: own.place.id,
      account_id: own.account.id,
      mailbox_id: null,
      route: 'api',
      scope: { text_kinds: ['weekly_note'], campaign_id: null },
    });
    expect(answer).toMatchObject({ kind: 'post_api', caps: { per_day: null, per_week: null } });
  });

  test('refuses half a scope, both at once, and one of another product', async () => {
    const preview = (input: object) => app.as.member.refused('standing.preview', input);
    expect(await preview({})).toMatchObject({ field: 'scope' });
    const { id } = await world.propose();
    expect(await preview({ standing_approval_id: id, kind: 'post_api' })).toMatchObject({
      field: 'standing_approval_id',
    });
    expect(await preview({ standing_approval_id: missing })).toMatchObject({ reason: 'not_found' });
    const other = await buildProduct(app.build, { org_id });
    const agent = app.platformAgent('supervisor', { productId: other.id });
    expect(await agent.refused('standing.preview', { standing_approval_id: id })).toMatchObject({
      reason: 'scope',
    });
  });
});

/** Refused alike by the first step, which says what would happen, and by the second. */
async function both(
  name: 'standing.renew' | 'standing.resume',
  input: MainInput<'standing.renew'>,
  as: keyof typeof app.as = 'owner',
) {
  const said = await app.as[as].call(name, input, { confirm: false });
  const done = await app.as[as].refused(name, input);
  expect(said).toMatchObject({ status: 'refused', refusal: { reason: done.reason } });
  return done;
}
/** One that was given, with an item that it let out and that has not left. */
async function working() {
  const own = await createPlaces(app);
  const { id } = await own.give();
  const { version } = await own.ask();
  const [approval_id = ''] = (await own.readAgain(version.id, id, 'agreed', 'It fits')).released;
  const item = async () => (await app.find('approvals', approval_id))?.state;
  return { own, id, version, approval_id, item, input: { standing_approval_id: id } };
}

describe('standing.renew', () => {
  test('gives it a new end and a new budget, with the same scope', async () => {
    const own = await createPlaces(app);
    const { id, scope_hash, sentence } = await own.give();
    await own.change('standing_approvals', id, { spent_cents: 200, ends_at: app.build.at(2 * day) });
    const input = { standing_approval_id: id };
    const first = await app.as.owner.call('standing.renew', input, { confirm: false });
    if (first.status !== 'needs_confirm') throw new Error(JSON.stringify(first));
    expect(first.would.what).toContain(sentence);
    expect(first.would.what).toContain('2027-02-09');
    expect(first.would.what).toContain('Dana Reyes');
    expect(first.would.cost_micros).toBe(5_000_000);
    expect(await app.as.member.ok('standing.renew', input)).toMatchObject({
      state: 'active',
      scope_hash,
      ends_at: at(28 * day),
      spent_cents: 0,
      renewed_at: at(0),
      renewed_by: { id: people.lin.membershipId },
    });
    expect(await events(id)).toContain('standing.renewed');
    const longest = await app.as.owner.ok('standing.renew', { ...input, ends_at: at(90 * day) });
    expect(longest.ends_at).toBe(at(90 * day));
  });

  test('leaves a paused one paused, and refuses in both of its steps', async () => {
    const own = await createPlaces(app);
    const { id } = await own.give();
    const input = { standing_approval_id: id };
    expect(await both('standing.renew', { ...input, ends_at: at(91 * day) })).toMatchObject({
      field: 'ends_at',
    });
    expect(await both('standing.renew', { ...input, ends_at: at(-1) })).toMatchObject({ field: 'ends_at' });
    await own.change('org_settings', org_id, { approver_rule: 'admins' });
    const no = await both('standing.renew', input, 'member');
    await own.change('org_settings', org_id, { approver_rule: 'any_member' });
    expect(no).toMatchObject({ reason: 'role' });
    await app.as.member.ok('standing.pause', input);
    expect((await app.as.owner.ok('standing.renew', input)).state).toBe('paused');
    await app.as.member.ok('standing.end', input);
    expect(await both('standing.renew', input)).toMatchObject({
      reason: 'state',
      next: { operation: 'standing.propose' },
    });
    expect(await both('standing.renew', { standing_approval_id: missing })).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('standing.tighten', () => {
  test('takes each stricter value, from an agent too, and keeps the fingerprint', async () => {
    const own = await createPlaces(app);
    const { id, scope_hash } = await own.give({ caps: { per_day: 1, per_week: 3 } });
    const agent = app.platformAgent('supervisor', { productId: own.product.id });
    const answer = await agent.ok('standing.tighten', {
      standing_approval_id: id,
      caps: { per_week: 2 },
      budget_cents: 400,
      ends_at: at(7 * day),
      hold_minutes: 30,
      reason: "The product's share of the budget was lowered.",
    });
    expect(answer).toMatchObject({
      state: 'active',
      scope_hash,
      caps: { per_week: 2 },
      budget_cents: 400,
      ends_at: at(7 * day),
      hold_minutes: 30,
      tightened_at: at(0),
    });
    expect(await events(id)).toContain('standing.tightened');
    expect((await app.audit('standing.tighten')).at(-1)).toMatchObject({
      reason: "The product's share of the budget was lowered.",
      details: { before: { budget_cents: 500 }, after: { budget_cents: 400 } },
    });
  });

  test('refuses anything looser, and nothing at all', async () => {
    const own = await createPlaces(app);
    const { id } = await own.give();
    const refused = (values: object) =>
      app.as.owner.refused('standing.tighten', { standing_approval_id: id, ...values });
    expect(await refused({})).toMatchObject({ field: 'caps' });
    // No cap at all is looser than any, alone and beside a stricter value.
    expect(await refused({ caps: { per_day: null } })).toMatchObject({ field: 'caps.per_day' });
    expect(await refused({ caps: { per_day: null }, budget_cents: 400 })).toMatchObject({
      reason: 'invalid',
      field: 'caps.per_day',
    });
    expect(await refused({ caps: { per_week: null } })).toMatchObject({ field: 'caps' });
    expect(await refused({ hold_minutes: 3_000_000_000 })).toMatchObject({
      reason: 'invalid',
      field: 'hold_minutes',
    });
    expect(await refused({ caps: { per_day: 2 } })).toMatchObject({ field: 'caps.per_day' });
    expect(await refused({ budget_cents: 501 })).toMatchObject({ field: 'budget_cents' });
    expect(await refused({ ends_at: at(29 * day) })).toMatchObject({ field: 'ends_at' });
    // One looser value refuses the stricter ones beside it.
    expect(await refused({ budget_cents: 1, ends_at: at(29 * day) })).toMatchObject({ field: 'ends_at' });
    expect(await app.find('standing_approvals', id)).toMatchObject({ tightened_at: null, hold_minutes: 0 });
  });

  test('writes nothing where every value is the one that holds', async () => {
    const own = await createPlaces(app);
    const { id } = await own.give();
    const input = { standing_approval_id: id, budget_cents: 400 };
    await app.as.member.ok('standing.tighten', input);
    const tightened = async () => (await events(id)).filter((name) => name === 'standing.tightened').length;
    expect(await tightened()).toBe(1);
    const { tightened_at } = await get(id);
    app.clock.advance(60_000);
    const same = await app.as.member.ok('standing.tighten', {
      ...input,
      caps: { per_day: 1 },
      hold_minutes: 0,
    });
    expect(same).toMatchObject({ budget_cents: 400, tightened_at });
    expect(await tightened()).toBe(1);
  });

  test('stops it when its budget is below what it spent', async () => {
    const own = await createPlaces(app);
    const { id } = await own.give();
    await own.change('standing_approvals', id, { spent_cents: 100 });
    const answer = await app.as.member.ok('standing.tighten', { standing_approval_id: id, budget_cents: 50 });
    expect(answer).toMatchObject({ state: 'paused', paused: { trip: 'budget' } });
  });
});

describe('standing.pause, standing.resume and standing.end', () => {
  test('a pause cancels what has not left, and a person lets it go on', async () => {
    const { id, item, input } = await working();
    expect(await item()).toBe('approved');
    const paused = await app.agent.operate.ok('standing.pause', { ...input, reason: 'The tone is off' });
    expect(paused).toMatchObject({
      state: 'paused',
      paused: { at: at(0), trip: null, reason: 'The tone is off', by: { id: people.dana.membershipId } },
    });
    expect(await item()).toBe('cancelled');
    expect(await app.as.member.refused('standing.pause', input)).toMatchObject({ reason: 'state' });

    const first = await app.as.owner.call('standing.resume', input, { confirm: false });
    if (first.status !== 'needs_confirm') throw new Error(JSON.stringify(first));
    expect(first.would.what).toContain('It was paused on 2027-01-12: The tone is off.');
    expect(first.would.what).toContain(paused.sentence);
    expect((await app.find('standing_approvals', id))?.state).toBe('paused');
    expect(await app.as.member.ok('standing.resume', input)).toMatchObject({
      state: 'active',
      paused: null,
      resumed_at: at(0),
      resumed_by: { id: people.lin.membershipId },
    });
    expect(await events(id)).toEqual(expect.arrayContaining(['standing.paused', 'standing.resumed']));
    const rechecks = app.fakes.jobs.of('release.recheck');
    expect(rechecks.some(({ payload }) => payload.standing_approval_id === id)).toBe(true);
    // What it cancelled stays cancelled: it is asked for again.
    expect(await item()).toBe('cancelled');
  });

  test('says the trip and its cause before it resumes', async () => {
    const own = await createPlaces(app);
    const { id } = await own.give();
    await own.change('standing_approvals', id, {
      state: 'paused',
      paused_at: app.build.at(),
      trip: 'rule_changed',
      trip_record_kind: 'venue',
      trip_record_id: own.place.id,
    });
    const input = { standing_approval_id: id };
    await buildVenueVerification(app.build, {
      venue_id: own.place.id,
      result: 'tightened',
      applied_at: app.build.at(),
      diff: json({ before: { links_max: 2 }, after: { links_max: 0 } }) as never,
    });
    const said = await app.as.owner.call('standing.resume', input, { confirm: false });
    if (said.status !== 'needs_confirm') throw new Error(JSON.stringify(said));
    expect(said.would.what).toContain('It paused itself on 2027-01-12');
    expect(said.would.what).toContain(own.place.id);
    // Who resumes it has read the change: the first step shows it, and the yes keeps who read it and when.
    expect(said.would.what).toContain('links max from 2 to 0');
    expect(said.would.what).toContain('you say that you have read this');
    expect(await app.find('standing_approvals', id)).toMatchObject({ state: 'paused', rule_read_at: null });
    expect((await app.as.owner.ok('standing.resume', input)).state).toBe('active');
    expect(await app.find('standing_approvals', id)).toMatchObject({
      rule_read_at: app.clock.now(),
      rule_read_by: people.dana.membershipId,
    });
    expect((await get(id)).history.map(({ what }) => what)).toContain('rule_read');
  });

  test('is not resumed while what stopped it still holds', async () => {
    const own = await createPlaces(app);
    const { id } = await own.give();
    const input = { standing_approval_id: id };
    expect(await both('standing.resume', input)).toMatchObject({ reason: 'state' });
    await app.as.member.ok('standing.pause', input);
    await own.change('accounts', own.account.id, { paused_at: app.build.at() });
    expect(await both('standing.resume', input)).toMatchObject({ reason: 'state' });
    await own.change('accounts', own.account.id, { paused_at: null });
    await own.change('standing_approvals', id, { spent_cents: 500 });
    expect(await both('standing.resume', input)).toMatchObject({
      reason: 'budget',
      next: { operation: 'standing.renew' },
    });
    await own.change('standing_approvals', id, { spent_cents: 0, caps: { per_day: 500 } });
    expect(await both('standing.resume', input)).toMatchObject({ reason: 'guardrail' });
    await own.change('standing_approvals', id, {
      caps: { per_day: 1 },
      starts_at: app.build.at(-2 * day),
      ends_at: app.build.at(-1000),
    });
    expect(await both('standing.resume', input)).toMatchObject({ reason: 'expired' });
    await own.change('standing_approvals', id, { ends_at: app.build.at(day) });
    await own.change('org_settings', org_id, { approver_rule: 'admins' });
    const no = await both('standing.resume', input, 'member');
    await own.change('org_settings', org_id, { approver_rule: 'any_member' });
    expect(no).toMatchObject({ reason: 'role' });
    for (const agent of [app.agent.administer, app.platformAgent('supervisor')]) {
      expect(await agent.refused('standing.resume', input)).toMatchObject({ reason: 'never' });
    }
  });

  test('an end is for good, and cancels what has not left', async () => {
    const { own, id, item, input } = await working();
    const other = await buildProduct(app.build, { org_id });
    const stranger = app.platformAgent('supervisor', { productId: other.id });
    expect(await stranger.refused('standing.end', input)).toMatchObject({ reason: 'scope' });
    const agent = app.platformAgent('supervisor', { productId: own.product.id });
    const ended = await agent.ok('standing.end', { ...input, reason: 'Its campaign ended.' });
    expect(ended).toMatchObject({ state: 'ended', ended: { at: at(0), reason: 'Its campaign ended.' } });
    expect(await item()).toBe('cancelled');
    expect(await events(id)).toContain('standing.ended');
    expect(await app.as.member.refused('standing.end', input)).toMatchObject({ reason: 'state' });
    expect(await both('standing.resume', input)).toMatchObject({ reason: 'state' });
  });
});

describe('standing.release_list', () => {
  const list = (standing_approval_id: string, more: object = {}) =>
    app.as.viewer.ok('standing.release_list', { standing_approval_id, ...more });

  test('has each item with its row, its checks, its second reader and its placement', async () => {
    const { own, id, version, approval_id } = await working();
    const later = await list(id, { state: 'leaves_later' });
    expect(later.items).toMatchObject([
      { id: approval_id, release_state: 'leaves_later', left_at: null, leaves_at: at(0) },
    ]);
    expect((await list(id)).items).toEqual([]);
    await own.change('approvals', approval_id, { state: 'used', used_at: app.build.at(), sends_done: 1 });
    const placement = await buildPlacement(app.build, {
      org_id,
      product_id: own.product.id,
      venue_id: own.place.id,
      approval_id,
      live_verified_at: app.build.at(60_000),
      removed_at: app.build.at(120_000),
      removed_by_whom: 'moderators',
      removed_reason: 'It read as an advert',
    });
    const answer = await list(id);
    expect(answer).toMatchObject({
      items: [
        {
          id: approval_id,
          kind: 'standing',
          state: 'used',
          release_state: 'left',
          left_at: at(0),
          draft_version_id: version.id,
          account_id: own.account.id,
          route: 'api',
          checks: { passed: 8, of: 8 },
          second_reader: { said: 'agreed', reason: 'It fits' },
          standing_approval: { id },
          placement: {
            id: placement.id,
            seen_live_at: at(60_000),
            removed: { by_whom: 'moderators', reason: 'It read as an advert' },
          },
          written_to: [],
        },
      ],
      next_cursor: null,
      standing_approval: { id, kind: 'post_api' },
      counts: { left: 1, leaves_later: 0, cancelled: 0, held: 0 },
    });
    expect(answer.items[0]?.fingerprint).toMatch(/^[0-9a-f]{4} [0-9a-f]{4} [0-9a-f]{4}$/);
    expect(answer.items[0]?.check_results).toHaveLength(8);
  });

  test('has what was stopped, for whoever asks for it again, and what was held, with why', async () => {
    const { own, id, version, approval_id, input } = await working();
    const { version: other } = await own.ask();
    await own.readAgain(other.id, id, 'disagreed', 'It is not like the others');
    await app.as.member.ok('standing.pause', input);
    const agent = app.platformAgent('supervisor', { productId: own.product.id });
    const stopped = await agent.ok('standing.release_list', { ...input, state: 'cancelled' });
    expect(stopped.items).toMatchObject([
      { id: approval_id, draft_version_id: version.id, account_id: own.account.id, route: 'api' },
    ]);
    const held = await list(id, { state: 'held' });
    expect(held.items).toMatchObject([
      {
        kind: 'item',
        release_state: 'held',
        left_at: null,
        waits: { because: 'second_reader', says: expect.stringContaining('It is not like the others') },
      },
    ]);
    expect(held.counts).toEqual({ left: 0, leaves_later: 0, cancelled: 1, held: 1 });
  });

  test('says who was written to, keeps to a time, and pages with the newest first', async () => {
    const own = await createPlaces(app);
    const { id } = await own.give();
    const { mailbox } = await own.mail();
    const made: string[] = [];
    for (let index = 0; index < 3; index += 1) {
      const row = await app.build.row('approvals', {
        org_id,
        product_id: own.product.id,
        kind: 'standing',
        state: 'used',
        operation: 'outreach.sequence_start',
        asked_by_kind: 'platform_agent',
        payload: { messages: [{ to: `Ada <ada${index}@example.org>`, step: 1, text: 'Hello' }] },
        payload_hash: 'a'.repeat(64),
        standing_approval_id: id,
        mailbox_id: mailbox.id,
        second_reader: 'agreed',
        leaves_at: app.build.at(-index * day),
        used_at: app.build.at(-index * day),
        use_by: app.build.at(day),
      });
      made.push(row.id);
    }
    const first = await list(id, { limit: 2 });
    expect(first.items.map((item) => item.id)).toEqual(made.slice(0, 2));
    expect(first.items[0]?.written_to).toEqual(['ada0@example.org']);
    const second = await list(id, { limit: 2, cursor: first.next_cursor });
    expect(second.items.map((item) => item.id)).toEqual(made.slice(2));
    expect(second.next_cursor).toBeNull();
    const lately = await list(id, { since: at(-day) });
    expect(lately.items.map((item) => item.id)).toEqual(made.slice(0, 2));
    expect(lately.counts.left).toBe(3);
  });

  test('has the whole text of an item, and one item alone', async () => {
    const own = await createPlaces(app);
    const { id } = await own.give();
    const body = 'A long note. '.repeat(60).trim();
    const url = `https://posts.example/${app.build.next()}`;
    const released = async (values: object = {}) => {
      const { version } = await own.text({ answers_url: url });
      return app.build.row('approvals', {
        org_id,
        product_id: own.product.id,
        kind: 'standing',
        state: 'used',
        operation: 'approval.request',
        asked_by_kind: 'platform_agent',
        payload: { text: body, fields: null },
        payload_hash: 'a'.repeat(64),
        standing_approval_id: id,
        draft_version_id: version.id,
        second_reader: 'agreed',
        leaves_at: app.build.at(),
        used_at: app.build.at(),
        use_by: app.build.at(day),
        ...values,
      });
    };
    const first = await released();
    const email = await released({ payload: { subject: 'Your plan sets', body: 'Hello' } });
    await released();
    const answer = await list(id, { approval_id: first.id });
    expect(answer.items).toMatchObject([
      {
        id: first.id,
        body,
        fields: null,
        subject: null,
        answers: { what: 'post', url },
        removal_source: null,
      },
    ]);
    expect(answer.items[0]?.text).toMatchObject({ length: body.length });
    expect(answer.counts.left).toBe(3);
    expect((await list(id, { approval_id: email.id })).items).toMatchObject([
      { subject: 'Your plan sets', body: 'Hello' },
    ]);
    expect((await list(id, { approval_id: first.id, state: 'held' })).items).toEqual([]);
  });

  test('has what went out across all of them, and says what the place said of a removal', async () => {
    const { own, id, approval_id } = await working();
    const two = await own.give({ scope: { text_kinds: ['release_note'], campaign_id: null } });
    await own.change('approvals', approval_id, { state: 'used', used_at: app.build.at(), sends_done: 1 });
    const placement = await buildPlacement(app.build, {
      org_id,
      product_id: own.product.id,
      venue_id: own.place.id,
      approval_id,
      state: 'removed',
      removed_at: app.build.at(120_000),
      removed_by_whom: 'moderators',
      removed_reason: 'It read as an advert',
    });
    const held = await buildApproval(app.build, {
      org_id,
      product_id: own.product.id,
      held_under_id: two.id,
      waits_because: 'check',
      waits_check: 'reviewer',
    });
    await buildApproval(app.build, { org_id, product_id: own.product.id });
    const all = (more: object = {}) =>
      app.as.viewer.call('standing.release_list', { product_id: own.product.id, ...more });
    const left = await all();
    if (left.status !== 'ok') throw new Error(JSON.stringify(left));
    const source = `placement:${placement.id}:removal`;
    expect(left.data).toMatchObject({
      standing_approval: null,
      counts: { left: 1, leaves_later: 0, cancelled: 0, held: 1 },
      items: [{ id: approval_id, standing_approval: { id }, removal_source: source }],
    });
    expect(left.outside).toMatchObject([{ from: 'moderators', source, text: 'It read as an advert' }]);
    const waits = await all({ state: 'held' });
    if (waits.status !== 'ok') throw new Error(JSON.stringify(waits));
    expect(waits.data.items).toMatchObject([{ id: held.id, waits: { held_under: { id: two.id } } }]);
    // An agent of one product gets its own without naming it, and is refused another.
    const agent = app.platformAgent('supervisor', { productId: own.product.id });
    expect((await agent.ok('standing.release_list', {})).counts).toMatchObject({ left: 1, held: 1 });
    const other = await buildProduct(app.build, { org_id });
    expect(await agent.refused('standing.release_list', { product_id: other.id })).toMatchObject({
      reason: 'scope',
    });
  });

  test('includes org-wide standings (product_id null) when filtering by product_id', async () => {
    const scopedProduct = await buildProduct(app.build, { org_id });
    const orgWide = await stored({
      product_id: null,
      state: 'active',
      given_at: app.build.at(),
      given_by: people.dana.membershipId,
      starts_at: app.build.at(),
      examples: json([1, 2, 3].map(() => ({ draft_version_id: missing, checks: [] }))) as never,
    });
    const listed = await app.as.member.ok('standing.list', {
      product_id: scopedProduct.id,
      states: ['active'],
    });
    expect(listed.items.map(({ id }) => id)).toContain(orgWide.id);
    expect(listed.counts.active).toBeGreaterThanOrEqual(1);
  });

  test('records a left entry in standing.get history when its notice is snoozed', async () => {
    const row = await stored({
      state: 'active',
      given_at: app.build.at(),
      given_by: people.dana.membershipId,
      starts_at: app.build.at(),
      examples: json([1, 2, 3].map(() => ({ draft_version_id: missing, checks: [] }))) as never,
    });
    const until = app.build.at(2 * day);
    await buildNotification(app.build, {
      org_id,
      event: 'standing.ending_soon',
      record_kind: 'standing_approval',
      record_id: row.id,
      urgency: 'needs_you',
      state: 'snoozed',
      snoozed_until: until,
      snoozed_by: people.dana.membershipId,
    });
    const detail = await get(row.id);
    expect(detail.history).toContainEqual(
      expect.objectContaining({
        what: 'left',
        by: expect.objectContaining({ id: people.dana.membershipId }),
        reason: until.toISOString(),
      }),
    );
  });

  test('keeps an agent to its product', async () => {
    const { id } = await world.propose();
    const other = await buildProduct(app.build, { org_id });
    const agent = app.platformAgent('supervisor', { productId: other.id });
    expect(await agent.refused('standing.release_list', { standing_approval_id: id })).toMatchObject({
      reason: 'scope',
    });
  });
});

/** One that works, of a scope that no other has. */
const fresh = async () => {
  const scope = { text_kinds: [`note_${app.build.next()}`], campaign_id: null };
  return (await world.give({ scope })).id;
};
const stopped = async () => {
  const standing_approval_id = await fresh();
  await app.as.owner.ok('standing.pause', { standing_approval_id });
  return { standing_approval_id };
};

test('pickExamples includes real sequence first-email text drafts for email_first scopes', async () => {
  const { pickExamples } = await import('../../../src/domain/releases/examples.ts');
  const { readScope } = await import('../../../src/domain/release/scope.ts');
  const { guardrailChecks } = await import('@superseo/api-contract/manifest/guardrails');
  const own = await createPlaces(app);
  const { mailbox, audience, campaign } = await own.mail();
  const { draft, version } = await own.text({ account_id: null }, { text_kind: 'first_email' });
  await app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
    await trx
      .updateTable('drafts')
      .set({ mailbox_id: mailbox.id, campaign_id: campaign.id, task_id: null, lead_person_id: null })
      .where('id', '=', draft.id)
      .execute();
    for (const check_key of guardrailChecks.map(({ key }) => key)) {
      await trx
        .insertInto('guardrail_checks')
        .values({
          org_id,
          product_id: own.product.id,
          draft_version_id: version.id,
          check_key,
          result: 'pass',
        })
        .onConflict((oc) => oc.doNothing())
        .execute();
    }
  });
  await app.build.row('sequences', {
    org_id,
    name: 'First-email sequence',
    product_id: own.product.id,
    campaign_id: campaign.id,
    mailbox_id: mailbox.id,
    lead_kind: 'buyer',
    cap_per_day: 2,
    not_after: app.build.at(20 * day),
    text_draft_id: draft.id,
  });
  const picked = await app.owner.transaction({ kind: 'job', app: 'app', orgId: org_id }, (trx) =>
    pickExamples(
      { trx, orgId: org_id },
      {
        product_id: own.product.id,
        venue_id: own.place.id,
        account_id: null,
        mailbox_id: mailbox.id,
        read: readScope('email_first', {
          campaign: campaign.id,
          lead_kind: 'buyer',
          audience_rule: { audience_id: audience.id, traits: [], roles: [], disqualifiers: [] },
        }),
      },
    ),
  );
  expect(picked).toContain(version.id);
});

conforms('main', 'standing', () => app, {
  'standing.list': () => ({}),
  'standing.get': async () => ({ standing_approval_id: (await another()).id }),
  'standing.preview': async () => ({ standing_approval_id: (await another()).id }),
  'standing.propose': async () => ({
    ...world.proposal,
    scope: { text_kinds: [`note_${app.build.next()}`], campaign_id: null },
  }),
  'standing.give': async () => {
    const { id, fingerprint } = await world.propose({
      scope: { text_kinds: [`note_${app.build.next()}`], campaign_id: null },
    });
    return { standing_approval_id: id, fingerprint };
  },
  'standing.decline': async () => ({
    standing_approval_id: (
      await world.propose({ scope: { text_kinds: [`note_${app.build.next()}`], campaign_id: null } })
    ).id,
    reason: 'Not this one',
  }),
  'standing.renew': async () => ({ standing_approval_id: await fresh() }),
  'standing.tighten': async () => ({ standing_approval_id: await fresh(), hold_minutes: 30 }),
  'standing.pause': async () => ({ standing_approval_id: await fresh() }),
  'standing.resume': stopped,
  'standing.end': async () => ({ standing_approval_id: await fresh() }),
  'standing.release_list': async () => ({ standing_approval_id: (await another()).id }),
});
