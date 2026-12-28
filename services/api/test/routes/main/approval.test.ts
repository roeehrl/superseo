import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { json } from '@superseo/db';
import {
  buildApproval,
  buildDraft,
  buildLink,
  buildPlacement,
  buildStandingApproval,
} from '@superseo/testing/builders/draft';
import { buildCampaign } from '@superseo/testing/builders/plans';
import { buildAudience, buildProduct } from '@superseo/testing/builders/product';
import { buildNotification } from '@superseo/testing/builders/tenancy';
import { buildOrgVenueOverride } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';
import { createPlaces, type Places, yes } from './approval/world.ts';

let app: TestApp;
let world: Places;
const org_id = codonic.id;
const missing = '00000000-0000-4000-8000-000000000001';
const day = 86_400_000;
const now = () => app.clock.now().getTime();

beforeAll(async () => {
  app = await createTestApp();
  world = await createPlaces(app);
});
afterAll(() => app.close());

const list = (input: object = {}) => app.as.member.ok('approval.list', input);
const get = (approval_id: string) => app.as.member.ok('approval.get', { approval_id });
const refused = async (set: object, more: object = {}, values: object = {}) => {
  const { version } = await world.text(set, values);
  return app.agent.operate.refused('approval.request', { draft_version_id: version.id, ...more });
};
/** A row in any state, for what another operation or a job sets. */
const row = (values: object = {}) =>
  buildApproval(app.build, { org_id, product_id: world.product.id, ...values });

describe('approval.request', () => {
  test('asks for one version, exactly as it would leave', async () => {
    const link = await buildLink(app.build, { org_id, product_id: world.product.id });
    const { draft, version, answer } = await world.ask({ note: 'It is due today' }, { link_id: link.id });
    expect(answer).toMatchObject({ status: 'pending_approval' });
    if (answer.status !== 'pending_approval') throw new Error('It has to wait');
    const stored = await app.find('approvals', answer.approval.id);
    expect(stored).toMatchObject({
      operation: 'approval.request',
      state: 'pending',
      kind: 'item',
      waits_because: 'no_standing',
      product_id: world.product.id,
      draft_version_id: version.id,
      venue_id: world.place.id,
      account_id: world.account.id,
      route: 'api',
      standing_kind: 'post_api',
      text_kind: 'weekly_note',
      asked_note: 'It is due today',
      expires_at: new Date(now() + 7 * day),
    });
    expect(stored?.payload).toMatchObject({
      action: 'post',
      draft_version_id: version.id,
      venue: { id: world.place.id, community: world.place.community },
      account: { id: world.account.id, handle: world.account.handle },
      route: 'api',
      text: version.body,
      title: 'A note',
      link: { id: link.id, url: link.url },
      images: [],
      send_at: null,
    });
    expect((await app.find('drafts', draft.id))?.state).toBe('waiting_approval');
    expect(app.fakes.jobs.of('send.approved')).toEqual([]);
  });

  test('queues the release at its moment, once a person said yes', async () => {
    const send_at = new Date(now() + 2 * day).toISOString();
    const { id, draft } = await world.waiting({ send_at });
    await app.approve(id);
    const stored = await app.find('approvals', id);
    expect(stored).toMatchObject({ state: 'approved', leaves_at: new Date(send_at) });
    const answer = await app.runApproved(id);
    expect(answer).toMatchObject({
      status: 'ok',
      data: { approval_id: id, draft_id: draft.id, route: 'api', leaves_at: send_at },
    });
    const queued = app.fakes.jobs.of('send.approved').filter(({ key }) => key === `send.approved:${id}`);
    expect(queued).toMatchObject([
      { payload: { approval_id: id }, queue: `account:${world.account.id}`, run_at: new Date(send_at) },
    ]);
  });

  test('is refused after the yes when what would leave changed', async () => {
    const { id, draft } = await world.waiting();
    await app.approve(id);
    await world.change('drafts', draft.id, { title: 'Another title' });
    expect(await app.runApproved(id)).toMatchObject({
      status: 'refused',
      refusal: { reason: 'state', next: { operation: 'approval.request' } },
    });
  });

  test('leaves by itself under a standing approval, once a second reader agreed', async () => {
    const own = await createPlaces(app);
    const standing = await own.give();
    const { version, answer } = await own.ask();
    if (answer.status !== 'pending_approval') throw new Error(JSON.stringify(answer));
    // Nobody is told while the second reader is asked.
    expect((await list({ product_id: own.product.id })).items).toEqual([]);
    const { released } = await own.readAgain(version.id, standing.id, 'agreed', 'It is the same note');
    expect(released).toHaveLength(1);
    const [id = ''] = released;
    expect(await app.runApproved(id)).toMatchObject({ status: 'ok', data: { approval_id: id } });
    expect(await get(id)).toMatchObject({
      kind: 'standing',
      state: 'approved',
      waits: null,
      second_reader: { said: 'agreed' },
      standing_approval: { id: standing.id },
      answer: { status: 'released', released_under: standing.id },
    });
    expect(app.fakes.jobs.of('send.approved').map(({ key }) => key)).toContain(`send.approved:${id}`);
  });

  test('comes to a person when the second reader disagreed', async () => {
    const own = await createPlaces(app);
    const standing = await own.give();
    const { version } = await own.ask();
    await own.readAgain(version.id, standing.id, 'disagreed', 'It names a price');
    expect((await list({ product_id: own.product.id })).items).toMatchObject([
      {
        state: 'pending',
        second_reader: { said: 'disagreed', reason: 'It names a price' },
        waits: {
          because: 'second_reader',
          says: 'The second reader disagrees: It names a price',
          held_under: { id: standing.id },
        },
      },
    ]);
  });

  test('takes the hour of its task, and the first hour of the day without one', async () => {
    const at = await world.task({
      kind: 'communities.community_post',
      due_date: '2027-01-14',
      due_time: '15:30',
    });
    const timed = await world.waiting({}, { task_id: at.id });
    expect((await get(timed.id)).payload).toMatchObject({ send_at: '2027-01-14T14:30:00.000Z' });
    const whole = await world.task({ kind: 'communities.community_post', due_date: '2027-01-15' });
    const daily = await world.waiting({}, { task_id: whole.id });
    expect((await get(daily.id)).payload).toMatchObject({ send_at: '2027-01-15T07:00:00.000Z' });
    const late = await world.task({ kind: 'communities.community_post', due_date: '2027-01-11' });
    const passed = await world.waiting({}, { task_id: late.id });
    expect((await get(passed.id)).payload).toMatchObject({ send_at: null });
  });

  test('sends an answer as a reply, and a pull request to a repository', async () => {
    const reply = await world.waiting({}, { answers_url: 'https://place.example/t/1' });
    expect(await get(reply.id)).toMatchObject({
      standing_kind: 'reply_api',
      payload: { action: 'reply', answers_url: 'https://place.example/t/1' },
    });
    const repository = await world.placeWith({ post_route: 'pull_request' });
    const { version } = await world.text({}, { venue_id: repository.id });
    const answer = await app.agent.operate.call('approval.request', { draft_version_id: version.id });
    if (answer.status !== 'pending_approval') throw new Error(JSON.stringify(answer));
    expect(await get(answer.approval.id)).toMatchObject({
      standing_kind: null,
      payload: { action: 'pull_request', route: 'pull_request' },
    });
  });

  test('sends one listing text to another directory, in a browser and with no account', async () => {
    const [first, second] = [
      await world.placeWith({ directory_kind: 'general', post_route: 'browser' }),
      await world.placeWith({ directory_kind: 'general', post_route: 'browser' }),
    ];
    const work = await world.task({
      kind: 'communities.directory_submission',
      venue_id: first.id,
      due_date: '2027-01-12',
    });
    const { version } = await world.text({ account_id: null, task_id: work.id }, { venue_id: first.id });
    const answer = await app.agent.operate.call('approval.request', {
      draft_version_id: version.id,
      venue_id: second.id,
      account_id: null,
    });
    if (answer.status !== 'pending_approval') throw new Error(JSON.stringify(answer));
    expect(await get(answer.approval.id)).toMatchObject({
      venue_id: second.id,
      account: null,
      payload: { venue: { id: second.id }, account: null, route: 'browser' },
    });
  });

  test('refuses what an approval is not for', async () => {
    expect(await refused({ kind: 'brief' })).toMatchObject({
      reason: 'state',
      next: { operation: 'placement.record' },
    });
    const { draft, version } = await world.text();
    await app.build.row('draft_versions', {
      org_id,
      draft_id: draft.id,
      version: 2,
      author_kind: 'platform_agent',
      author_agent_type: 'drafter',
      body: 'A newer one',
    });
    expect(
      await app.agent.operate.refused('approval.request', { draft_version_id: version.id }),
    ).toMatchObject({ reason: 'state', next: { operation: 'draft.get' } });
    const other = await world.text();
    expect(
      await app.agent.operate.refused('approval.request', {
        draft_version_id: other.version.id,
        draft_id: draft.id,
      }),
    ).toMatchObject({ reason: 'invalid', field: 'draft_version_id' });
    expect(await refused({}, {}, { body: ' ' })).toMatchObject({ field: 'draft_version_id' });
    expect(await app.agent.operate.refused('approval.request', { draft_version_id: missing })).toMatchObject({
      reason: 'not_found',
    });
  });

  test('refuses a place, an account, a route and a moment that do not fit', async () => {
    const elsewhere = await world.placeWith();
    expect(await refused({}, { venue_id: elsewhere.id })).toMatchObject({ field: 'venue_id' });
    const another = await world.accountWith({ owner_id: people.lin.membershipId });
    expect(await refused({}, { account_id: another.id })).toMatchObject({ field: 'account_id' });
    expect(await refused({}, { route: 'pull_request' })).toMatchObject({ field: 'route' });
    expect(await refused({}, { send_at: '2027-01-12T08:59:00.000Z' })).toMatchObject({ field: 'send_at' });
    expect(await refused({ account_id: null })).toMatchObject({ field: 'account_id' });
    expect(await refused({ account_id: null }, { account_id: null })).toMatchObject({ reason: 'invalid' });
    const hands = await world.placeWith({ post_route: 'by_hand' });
    expect(await refused({}, {}, { venue_id: hands.id })).toMatchObject({
      reason: 'state',
      next: { operation: 'placement.record' },
    });
    const closed = await world.placeWith({ post_route: 'none' });
    expect(await refused({}, {}, { venue_id: closed.id })).toMatchObject({ reason: 'state' });
    expect(await refused({}, { route: 'api' }, { venue_id: hands.id })).toMatchObject({ field: 'route' });
    expect(await refused({}, { route: 'browser' }, { venue_id: closed.id })).toMatchObject({
      field: 'route',
    });
  });

  test('keeps to the tier of the place', async () => {
    const brief = await world.placeWith({ text_tier: 'brief_only' });
    expect(await refused({}, {}, { venue_id: brief.id })).toMatchObject({ reason: 'guardrail' });
    const assisted = await world.placeWith({ text_tier: 'assisted_draft' });
    expect(await refused({}, {}, { venue_id: assisted.id })).toMatchObject({
      reason: 'guardrail',
      next: { operation: 'draft.save' },
    });
  });

  test("asks for the platform's own text where the admin lets it post as the account, whatever the tier", async () => {
    for (const text_tier of ['brief_only', 'assisted_draft']) {
      const own = await createPlaces(app);
      const place = await own.placeWith({ text_tier, post_route: 'by_hand', reply_route: 'by_hand' });
      const switched = await own.accountWith({ owner_id: people.lin.membershipId });
      const { version } = await own.text({ account_id: switched.id }, { venue_id: place.id });
      const input = { draft_version_id: version.id, route: 'browser' as const };
      expect((await app.agent.operate.call('approval.request', input)).status, text_tier).toBe('refused');
      await buildOrgVenueOverride(app.build, {
        org_id,
        venue_id: place.id,
        autopost: json({ [switched.id]: { by: people.dana.membershipId, at: app.build.at() } }) as never,
      });
      const answer = await app.agent.operate.call('approval.request', input);
      if (answer.status !== 'pending_approval') throw new Error(JSON.stringify(answer));
      expect(await get(answer.approval.id)).toMatchObject({
        standing_kind: 'browser_post',
        account_id: switched.id,
        payload: { route: 'browser' },
      });
      // The switch is of one account. The text of another one is held to the tier.
      const other = await own.text({}, { venue_id: place.id });
      expect(
        (
          await app.agent.operate.call('approval.request', {
            draft_version_id: other.version.id,
            route: 'browser',
          })
        ).status,
      ).toBe('refused');
    }
  });

  test('refuses a link that leads nowhere, an image with no file, and a finding that nobody made', async () => {
    const link = await buildLink(app.build, {
      org_id,
      product_id: world.product.id,
      retired_at: app.build.at(),
    });
    expect(await refused({ link_id: link.id })).toMatchObject({
      reason: 'state',
      next: { operation: 'link.mint' },
    });
    const { version } = await world.text();
    await world.change('draft_versions', version.id, { asset_ids: [missing] });
    expect(
      await app.agent.operate.refused('approval.request', { draft_version_id: version.id }),
    ).toMatchObject({ reason: 'not_found' });
    expect(await refused({}, { waits_because: 'check' })).toMatchObject({ field: 'waits_because' });
  });

  test('says which check a person has to look at', async () => {
    const { version } = await world.text();
    await world.recheck(version.id, 'fact_sheet', 'warn');
    const answer = await app.agent.operate.call('approval.request', {
      draft_version_id: version.id,
      waits_because: 'check',
    });
    if (answer.status !== 'pending_approval') throw new Error(JSON.stringify(answer));
    const whole = await get(answer.approval.id);
    expect(whole.asked.note).toMatch(/^A check asks for your eye: /);
    expect(whole.checks).toEqual({ passed: 7, of: 8 });
    expect(whole.check_results).toHaveLength(8);
  });

  test('keeps an agent to its product', async () => {
    const other = await buildProduct(app.build, { org_id });
    const { version } = await world.text();
    const agent = app.platformAgent('supervisor', { productId: other.id });
    expect(await agent.refused('approval.request', { draft_version_id: version.id })).toMatchObject({
      reason: 'scope',
    });
  });
});

describe('approval.list', () => {
  test('shows each request with what its page draws', async () => {
    const own = await createPlaces(app);
    const { id, draft, version } = await own.waiting();
    const { items, approver } = await list({ product_id: own.product.id });
    expect(items).toMatchObject([
      {
        id,
        kind: 'item',
        state: 'pending',
        title: 'A note',
        product: { id: own.product.id },
        place: { id: own.place.id },
        text_tier: 'draft_ok',
        account: { id: own.account.id },
        draft_id: draft.id,
        draft_version: 1,
        newer_version: null,
        author_kind: 'platform_agent',
        text: { start: version.body, length: version.body?.length },
        sends: { total: 1, done: 0 },
        asked: { kind: 'person_agent' },
        waits: { because: 'no_standing', held_under: null },
        checks: { passed: 8, of: 8 },
        may_approve: { allowed: true, why: null },
        decided: null,
        placement: null,
      },
    ]);
    const [{ fingerprint = '-', payload_hash = '' } = {}] = items;
    expect(payload_hash.startsWith(fingerprint.replaceAll(' ', ''))).toBe(true);
    expect(approver.members.map(({ id: member }) => member)).toContain(people.dana.membershipId);
    const seen = await app.as.viewer.ok('approval.list', { product_id: own.product.id });
    expect(seen.items[0]?.may_approve).toMatchObject({ allowed: false });
    const byAgent = await app.agent.operate.ok('approval.list', { product_id: own.product.id });
    expect(byAgent.items[0]?.may_approve).toMatchObject({ allowed: false });
  });

  test('names the proposal that would cover a request, and a newer version of its text', async () => {
    const own = await createPlaces(app);
    const proposed = await own.propose();
    const { id, draft } = await own.waiting();
    const newer = await app.build.row('draft_versions', {
      org_id,
      draft_id: draft.id,
      version: 2,
      author_kind: 'person',
      author_id: people.lin.membershipId,
      body: 'Another',
    });
    const [item] = (await list({ product_id: own.product.id })).items;
    expect(item).toMatchObject({
      id,
      proposed_standing: { id: proposed.id, kind: 'post_api' },
      newer_version: { id: newer.id, version: 2 },
    });
  });

  test('says of a sent item when it was seen live, and that it was taken down', async () => {
    const own = await createPlaces(app);
    const product_id = own.product.id;
    const sent = async (values: object) => {
      const approval = await row({
        product_id,
        state: 'used',
        ...yes(app),
        used_at: app.build.at(),
        waits_because: 'no_standing',
      });
      await buildPlacement(app.build, {
        org_id,
        product_id,
        venue_id: own.place.id,
        approval_id: approval.id,
        ...values,
      });
      return approval.id;
    };
    const seen = { live_verified_at: app.build.at(60_000), last_checked_at: app.build.at(60_000) };
    const live = await sent({ state: 'live', verified_by: 'api', ...seen });
    const gone = await sent({
      state: 'removed',
      ...seen,
      verified_by: 'api',
      removed_at: app.build.at(120_000),
      removed_by_whom: 'the moderators',
      removed_reason: 'Off topic',
    });
    const { items } = await list({ product_id, states: ['used'] });
    const placementOf = (id: string) => items.find((one) => one.id === id)?.placement;
    expect(placementOf(live)).toMatchObject({
      state: 'live',
      seen_live_at: app.build.at(60_000).toISOString(),
      last_checked_at: app.build.at(60_000).toISOString(),
      removed: null,
    });
    expect((await get(gone)).placement).toMatchObject({
      removed: { by_whom: 'the moderators', reason: 'Off topic' },
    });
  });

  test('bears a decision that stands before its request', async () => {
    const own = await createPlaces(app);
    const product_id = own.product.id;
    await row({
      product_id,
      state: 'approved',
      ...yes(app),
      created_at: app.build.at(),
      decided_at: app.build.at(-3_600_000),
      waits_because: 'no_standing',
    });
    expect((await list({ product_id })).summary?.minutes_to_decide).toBe(0);
  });

  test('filters by each of its fields', async () => {
    const own = await createPlaces(app);
    const product_id = own.product.id;
    const { id: audience_id } = await buildAudience(app.build, { org_id, product_id });
    const campaign = await buildCampaign(app.build, { org_id, product_id, audience_id });
    const task = await own.task();
    const standing = await own.give();
    const made = await own.waiting({}, { task_id: task.id, campaign_id: campaign.id });
    const sent = await row({
      product_id,
      state: 'sent_back',
      ...yes(app),
      leaves_at: null,
      use_by: null,
      decided_at: app.build.at(-day),
      created_at: app.build.at(-day),
      decided_channel: 'phone',
      decision_note: 'Shorter',
      waits_because: 'no_standing',
    });
    const released = await row({
      product_id,
      kind: 'standing',
      state: 'used',
      waits_because: null,
      expires_at: null,
      second_reader: 'agreed',
      standing_approval_id: standing.id,
      used_at: app.build.at(),
      use_by: app.build.at(day),
      leaves_at: app.build.at(),
    });
    const ids = async (input: object) =>
      (await list({ product_id, ...input })).items.map(({ id }) => id).sort();
    expect(await ids({ states: ['pending'] })).toEqual([made.id]);
    expect(await ids({ kinds: ['standing'] })).toEqual([released.id]);
    expect(await ids({ standing_approval_id: standing.id })).toEqual([released.id]);
    for (const input of [
      { campaign_id: campaign.id },
      { task_id: task.id },
      { draft_id: made.draft.id },
      { venue_id: own.place.id },
      { account_id: own.account.id },
    ]) {
      expect(await ids(input)).toEqual([made.id]);
    }
    expect(await ids({ decided_after: new Date(now() - 2 * day).toISOString() })).toEqual([sent.id]);
    // What names nothing is said, and is no empty page.
    for (const input of [{ mailbox_id: missing }, { run_id: missing }]) {
      expect(await app.as.viewer.refused('approval.list', { product_id, ...input })).toMatchObject({
        reason: 'not_found',
      });
    }
    expect((await list({ product_id, states: ['sent_back'] })).items[0]).toMatchObject({
      decided: { by: { id: people.dana.membershipId }, channel: 'phone', note: 'Shorter' },
      decision_note: 'Shorter',
    });
  });

  test('counts for the tabs, and hides what a second reader still has', async () => {
    const own = await createPlaces(app);
    const product_id = own.product.id;
    await row({ product_id });
    const hidden = await row({ product_id, waits_because: 'second_reader', second_reader: 'not_run' });
    await row({
      product_id,
      waits_because: 'second_reader',
      second_reader: 'not_run',
      second_reader_reason: 'No provider answered',
    });
    await row({
      product_id,
      state: 'approved',
      ...yes(app),
      created_at: app.build.at(-60 * 60_000),
    });
    await row({ product_id, state: 'expired', expired_at: app.build.at() });
    await row({ product_id, state: 'cancelled', cancelled_at: app.build.at(), cancel_reason: 'Too late' });
    const page = await list({ product_id });
    expect(page.items.map(({ id }) => id)).not.toContain(hidden.id);
    expect(page.items.map(({ waits }) => waits?.says)).toContain(
      'The second reader could not run: No provider answered',
    );
    expect(page.summary).toMatchObject({
      since: '2026-12-16',
      waiting: 2,
      approved: 1,
      sent_back: 0,
      expired: 2,
      standing: { active: 0, paused: 0, proposed: 0 },
      products: [{ product_id, waiting: 2 }],
      asked: 5,
      decided_by_channel: { app: 1, phone: 0, approval_page: 0 },
      minutes_to_decide: 60,
      left_under_standing: 0,
      first_expires_at: new Date(now() + 7 * day).toISOString(),
    });
  });

  test('says that a second reader reads it now, and leaves it out for good once it was released', async () => {
    const own = await createPlaces(app);
    const product_id = own.product.id;
    const standing = await own.give();
    const { version, answer } = await own.ask();
    if (answer.status !== 'pending_approval') throw new Error(JSON.stringify(answer));
    const asked = answer.approval.id;
    const waits = (await get(asked)).waits;
    expect(waits?.says).toContain(
      'A second reader is reading it now. It leaves by itself if the reader agrees',
    );
    expect(waits?.says).not.toContain('could not run');
    const [id = ''] = (await own.readAgain(version.id, standing.id, 'agreed', 'It fits')).released;
    expect(await app.find('approvals', asked)).toMatchObject({
      state: 'cancelled',
      second_reader: 'not_run',
    });
    expect((await get(asked)).waits?.says).toBe('It waited for a second reader, and for no person');
    const page = await list({ product_id });
    expect(page.items.map((item) => item.id)).toEqual([id]);
    expect(page.summary).toMatchObject({ waiting: 0, asked: 0, expired: 0, approved: 1 });
    expect((await app.as.member.ok('standing.get', { standing_approval_id: standing.id })).held).toBe(0);
  });

  test('pages without its numbers, and keeps an agent to its product', async () => {
    const own = await createPlaces(app);
    const product_id = own.product.id;
    const made = [];
    for (let index = 0; index < 3; index += 1) {
      made.push((await row({ product_id, created_at: app.build.at(-index * 1000) })).id);
    }
    const first = await list({ product_id, limit: 2 });
    expect(first.items.map(({ id }) => id)).toEqual(made.slice(0, 2));
    const second = await list({ product_id, limit: 2, cursor: first.next_cursor });
    expect(second.items.map(({ id }) => id)).toEqual(made.slice(2));
    expect(second).toMatchObject({ next_cursor: null, summary: null });
    const agent = app.platformAgent('supervisor', { productId: product_id });
    const seen = await agent.ok('approval.list', { limit: 100 });
    expect(seen.items.map(({ id }) => id)).toEqual(made);
    expect(seen.summary?.waiting).toBe(3);
  });
});

describe('approval.get', () => {
  test('says what a yes sets off, and what happens without one', async () => {
    const own = await createPlaces(app);
    const second = await own.waiting();
    const whole = await get(second.id);
    expect(whole).toMatchObject({
      after_yes: { paused: null },
      if_nobody: { at: new Date(now() + 7 * day).toISOString() },
      answer: { status: 'pending_approval', released_under: null },
      payload: { text: second.version.body },
    });
    expect(whole.approver.members.map(({ id }) => id)).toContain(people.dana.membershipId);
  });

  test('has its place among those that wait', async () => {
    const own = await createPlaces(app);
    const agent = app.platformAgent('supervisor', { productId: own.product.id });
    const first = await row({ product_id: own.product.id, created_at: app.build.at(-1000) });
    const second = await row({ product_id: own.product.id });
    // In the order of the list: whoever opens the first of it reads "1 of 2".
    const { items } = await agent.ok('approval.list', { states: ['pending'] });
    expect(items.map(({ id }) => id)).toEqual([second.id, first.id]);
    expect((await agent.ok('approval.get', { approval_id: second.id })).position).toEqual({
      number: 1,
      of: 2,
    });
    expect((await agent.ok('approval.get', { approval_id: first.id })).position).toEqual({
      number: 2,
      of: 2,
    });
  });

  test('names a pause that would hold it', async () => {
    const { id } = await world.waiting();
    await world.change('org_settings', org_id, { outbound_paused: true, outbound_paused_at: app.build.at() });
    const whole = await get(id);
    await world.change('org_settings', org_id, { outbound_paused: false, outbound_paused_at: null });
    expect(whole.after_yes).toMatchObject({
      paused: 'All outbound work of the organization is paused.',
      says: expect.stringContaining('waits while this is on'),
    });
  });

  test('names an account or a mailbox that would hold it', async () => {
    const own = await createPlaces(app);
    const { id } = await own.waiting();
    await own.change('accounts', own.account.id, { paused_at: app.build.at() });
    expect((await get(id)).after_yes).toMatchObject({
      paused: `The account ${own.account.handle} is paused.`,
      says: expect.stringContaining('waits while this is on'),
    });
    const { mailbox } = await own.mail();
    const mail = await row({
      product_id: own.product.id,
      operation: 'outreach.note_send',
      mailbox_id: mailbox.id,
      route: 'api',
      payload: json({ to: 'ada@maker.example', text: 'Hello' }) as never,
    });
    expect((await get(mail.id)).after_yes?.paused).toBeNull();
    await own.change('mailboxes', mailbox.id, { state: 'paused' });
    expect((await get(mail.id)).after_yes?.paused).toBe(`The mailbox ${mailbox.address} is not sending.`);
    await own.change('mailboxes', mailbox.id, { state: 'reconnect_needed' });
    expect((await get(mail.id)).after_yes?.paused).toContain('needs to be connected again');
  });

  test('shows what became of one that is over', async () => {
    const { version } = await buildDraft(app.build, {
      org_id,
      product_id: world.product.id,
      venue_id: world.place.id,
    });
    const standing = await buildStandingApproval(app.build, {
      org_id,
      product_id: world.product.id,
      venue_id: world.place.id,
      state: 'ended',
      ended_at: app.build.at(),
      end_reason: 'date',
      given_at: app.build.at(-day),
      given_by: people.dana.membershipId,
      starts_at: app.build.at(-day),
    });
    const used = await row({
      kind: 'standing',
      state: 'used',
      waits_because: null,
      expires_at: null,
      draft_version_id: version.id,
      venue_id: world.place.id,
      standing_approval_id: standing.id,
      second_reader: 'agreed',
      leaves_at: app.build.at(),
      used_at: app.build.at(),
      use_by: app.build.at(day),
    });
    const placement = await buildPlacement(app.build, {
      org_id,
      product_id: world.product.id,
      venue_id: world.place.id,
      approval_id: used.id,
    });
    expect(await get(used.id)).toMatchObject({
      state: 'used',
      standing_approval: { id: standing.id, kind: 'post_api' },
      second_reader: { said: 'agreed' },
      placement: { id: placement.id, url: placement.url },
      position: null,
      after_yes: null,
      if_nobody: null,
      may_approve: null,
      answer: { status: 'released', released_under: standing.id },
    });
    const voided = await row({
      state: 'void',
      ...yes(app),
      voided_at: app.build.at(),
      void_detail: json({ was: 'a' }) as never,
    });
    expect((await get(voided.id)).voided).toMatchObject({ detail: { was: 'a' } });
    const refusedRow = await row({
      state: 'approved',
      ...yes(app),
      refused_at: app.build.at(),
      refused_reason: 'The place answered no',
    });
    expect((await get(refusedRow.id)).refused).toMatchObject({ reason: 'The place answered no' });
  });

  test('finds none of another product or organization', async () => {
    const { id } = await world.waiting();
    expect(await app.other.refused('approval.get', { approval_id: id })).toMatchObject({
      reason: 'not_found',
    });
    const other = await buildProduct(app.build, { org_id });
    const agent = app.platformAgent('supervisor', { productId: other.id });
    expect(await agent.refused('approval.get', { approval_id: id })).toMatchObject({ reason: 'scope' });
  });
});

/** An item that a standing approval let out, and that has not left. */
async function released(own: Places) {
  const standing = await own.give();
  const task = await own.task({
    kind: 'communities.community_post',
    state: 'preparing',
    account_id: own.account.id,
  });
  const { draft, version } = await own.ask({}, { task_id: task.id });
  const [id = ''] = (await own.readAgain(version.id, standing.id, 'agreed', 'It fits')).released;
  return { standing, task, draft, version, id };
}

describe('approval.give', () => {
  const both = async (approval_id: string, fingerprint: string, as: keyof typeof app.as = 'owner') => {
    const input = { approval_id, fingerprint };
    const said = await app.as[as].call('approval.give', input, { confirm: false });
    const done = await app.as[as].refused('approval.give', input);
    expect(said).toMatchObject({ status: 'refused', refusal: { reason: done.reason } });
    return done;
  };

  test('says what leaves before it does, and then lets out exactly that', async () => {
    const own = await createPlaces(app);
    const { id, draft, version } = await own.waiting();
    const { fingerprint } = await get(id);
    const input = { approval_id: id, fingerprint };
    const first = await app.as.member.call('approval.give', input, { confirm: false });
    if (first.status !== 'needs_confirm') throw new Error(JSON.stringify(first));
    expect(first.would.what).toContain(fingerprint);
    expect(first.would.what).toContain(own.account.handle);
    expect(first.would.what).toContain('It leaves at once, and nothing else does.');
    expect((await app.find('approvals', id))?.state).toBe('pending');

    const answer = await app.as.member.ok('approval.give', input);
    expect(answer).toMatchObject({
      approval: {
        id,
        state: 'approved',
        draft_version_id: version.id,
        decided: { by: { id: people.lin.membershipId }, channel: 'app', note: null },
      },
      starts: {
        operation: 'approval.request',
        leaves_at: new Date(now()).toISOString(),
        paused: null,
        says: 'It leaves now, and nothing else does.',
      },
    });
    expect((await app.find('drafts', draft.id))?.state).toBe('approved');
    const jobs = app.fakes.jobs.of('send.approved').filter(({ payload }) => payload.approval_id === id);
    expect(jobs).toMatchObject([
      { payload: { approval_id: id }, key: `send.approved:${id}`, queue: `account:${own.account.id}` },
    ]);
    expect(await both(id, fingerprint)).toMatchObject({ reason: 'state' });
  });

  test('takes the whole hash as well, and refuses another in both of its steps', async () => {
    const own = await createPlaces(app);
    const { id } = await own.waiting();
    const { payload_hash } = await get(id);
    expect(await both(id, '0000 0000 0000')).toMatchObject({
      reason: 'state',
      next: { operation: 'approval.get' },
    });
    expect(await both(missing, payload_hash)).toMatchObject({ reason: 'not_found' });
    const { approval } = await app.as.owner.ok('approval.give', {
      approval_id: id,
      fingerprint: payload_hash,
    });
    expect(approval.state).toBe('approved');
  });

  test('refuses what no yes can let out, and the request goes on waiting', async () => {
    const own = await createPlaces(app);
    const { id, version } = await own.waiting();
    const { fingerprint } = await get(id);
    await own.recheck(version.id, 'rulebook', 'fail');
    expect(await both(id, fingerprint)).toMatchObject({ reason: 'guardrail' });
    await own.recheck(version.id, 'rulebook', 'pass');
    await own.change('approvals', id, { expires_at: app.build.at(-1000), created_at: app.build.at(-day) });
    expect(await both(id, fingerprint)).toMatchObject({ reason: 'expired' });
    expect((await app.find('approvals', id))?.state).toBe('pending');
  });

  test('closes a request whose stored text was changed behind it', async () => {
    const own = await createPlaces(app);
    const { id } = await own.waiting();
    const { fingerprint, payload } = await get(id);
    await own.change('approvals', id, { payload: json({ ...payload, text: 'Another text' } as never) });
    const input = { approval_id: id, fingerprint };
    expect(await app.as.owner.refused('approval.give', input)).toMatchObject({ reason: 'state' });
    expect((await app.find('approvals', id))?.state).toBe('cancelled');
    const alarms = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('security_events').select('kind').where('record_id', '=', id).execute(),
    );
    expect(alarms).toEqual([{ kind: 'approval_hash_mismatch' }]);
  });

  test('is for the one whom the rule names, and never for an agent', async () => {
    const own = await createPlaces(app);
    const { id } = await own.waiting();
    const { fingerprint } = await get(id);
    await own.change('org_settings', org_id, { approver_rule: 'admins' });
    const no = await both(id, fingerprint, 'member');
    await own.change('org_settings', org_id, { approver_rule: 'any_member' });
    expect(no).toMatchObject({ reason: 'role' });
    for (const agent of [app.agent.administer, app.platformAgent('supervisor')]) {
      expect(await agent.refused('approval.give', { approval_id: id, fingerprint })).toMatchObject({
        reason: 'never',
      });
    }
  });

  test('says which pause holds what was approved', async () => {
    const own = await createPlaces(app);
    const { id } = await own.waiting();
    const { fingerprint } = await get(id);
    await own.change('org_settings', org_id, { outbound_paused: true, outbound_paused_at: app.build.at() });
    const { approval, starts } = await app.as.owner.ok('approval.give', { approval_id: id, fingerprint });
    await own.change('org_settings', org_id, { outbound_paused: false, outbound_paused_at: null });
    expect(approval.state).toBe('approved');
    expect(starts).toMatchObject({
      paused: 'All outbound work of the organization is paused.',
      says: expect.stringContaining('It waits while this is on'),
    });
  });

  test('is no yes for what a standing approval let out', async () => {
    const own = await createPlaces(app);
    const { id } = await released(own);
    const { fingerprint } = await get(id);
    expect(await both(id, fingerprint)).toMatchObject({
      reason: 'state',
      next: { operation: 'approval.cancel' },
    });
    expect(
      await app.as.owner.refused('approval.send_back', { approval_id: id, note: 'Not this one' }),
    ).toMatchObject({ reason: 'state', next: { operation: 'approval.cancel' } });
  });
});

describe('approval.give under a full pace', () => {
  test('refuses it while the next free slot is past the end of the yes', async () => {
    const own = await createPlaces(app);
    // Only a text with the link of its product counts against the pace of a place.
    const link = await buildLink(app.build, { org_id, product_id: own.product.id });
    const { id } = await own.waiting({}, { link_id: link.id });
    const { fingerprint } = await get(id);
    // Every slot of the place is taken for weeks ahead.
    for (let index = 0; index < 60; index += 1) {
      await row({
        product_id: own.product.id,
        state: 'approved',
        ...yes(app),
        standing_kind: 'post_api',
        account_id: own.account.id,
        venue_id: own.place.id,
        route: 'api',
        payload_hash: index.toString(16).padStart(64, '0'),
        leaves_at: app.build.at(index * day),
        use_by: app.build.at((index + 1) * day),
      });
    }
    const input = { approval_id: id, fingerprint };
    const said = await app.as.owner.call('approval.give', input, { confirm: false });
    expect(said).toMatchObject({ status: 'refused', refusal: { reason: 'guardrail' } });
    expect(await app.as.owner.refused('approval.give', input)).toMatchObject({ reason: 'guardrail' });
    expect((await app.find('approvals', id))?.state).toBe('pending');
  });
});

describe('approval.send_back', () => {
  test('returns it to the one who asked, with the note', async () => {
    const own = await createPlaces(app);
    const { id, draft } = await own.waiting();
    const answer = await app.as.member.ok('approval.send_back', {
      approval_id: id,
      note: ' Say it shorter ',
    });
    expect(answer).toMatchObject({
      state: 'sent_back',
      decision_note: 'Say it shorter',
      decided: { by: { id: people.lin.membershipId }, note: 'Say it shorter' },
      may_approve: null,
    });
    expect((await app.find('drafts', draft.id))?.state).toBe('sent_back');
    expect((await app.agent.operate.ok('approval.get', { approval_id: id })).decision_note).toBe(
      'Say it shorter',
    );
    const again = { approval_id: id, note: 'Once more' };
    expect(await app.as.member.refused('approval.send_back', again)).toMatchObject({ reason: 'state' });
  });

  test('needs a note, and somebody who may approve', async () => {
    const own = await createPlaces(app);
    const { id } = await own.waiting();
    expect(await app.as.member.refused('approval.send_back', { approval_id: id, note: '  ' })).toMatchObject({
      field: 'note',
    });
    await own.change('org_settings', org_id, { approver_rule: 'admins' });
    const no = await app.as.member.refused('approval.send_back', { approval_id: id, note: 'Not like this' });
    await own.change('org_settings', org_id, { approver_rule: 'any_member' });
    expect(no).toMatchObject({ reason: 'role' });
    expect((await app.find('approvals', id))?.state).toBe('pending');
  });
});

describe('a reply that the maintainer wrote over', () => {
  test('waits for their yes once that is asked for', async () => {
    const own = await createPlaces(app);
    const task = await own.task({
      kind: 'oss.issue_reply',
      state: 'needs_person',
      queue_group: 'unblock',
    });
    const { version } = await own.text({ task_id: task.id });
    const asked = await app.as.member.call('approval.request', { draft_version_id: version.id });
    expect(asked).toMatchObject({ status: 'pending_approval' });
    expect(await app.find('tasks', task.id)).toMatchObject({ state: 'needs_person', queue_group: 'approve' });
  });
});

describe('approval.cancel', () => {
  test('withdraws a request, and its draft is ready again', async () => {
    const own = await createPlaces(app);
    const { id, draft } = await own.waiting();
    const answer = await app.agent.operate.ok('approval.cancel', { approval_id: id });
    expect(answer).toMatchObject({ state: 'cancelled', cancelled: { reason: 'Withdrawn' } });
    expect((await app.find('drafts', draft.id))?.state).toBe('ready');
    expect(await app.as.member.refused('approval.cancel', { approval_id: id })).toMatchObject({
      reason: 'state',
    });
  });

  test('stops what a standing approval let out, and its task waits for a yes', async () => {
    const own = await createPlaces(app);
    const { id, task, draft, standing } = await released(own);
    expect(await get(id)).toMatchObject({ kind: 'standing', state: 'approved' });
    const answer = await app.as.member.ok('approval.cancel', {
      approval_id: id,
      reason: 'I want to read it',
    });
    expect(answer).toMatchObject({
      state: 'cancelled',
      standing_approval: { id: standing.id },
      cancelled: { by: { id: people.lin.membershipId }, reason: 'I want to read it' },
    });
    expect(await app.find('tasks', task.id)).toMatchObject({ state: 'needs_person', queue_group: 'approve' });
    expect((await app.find('drafts', draft.id))?.state).toBe('ready');
    expect((await app.find('standing_approvals', standing.id))?.state).toBe('active');
  });

  test('returns the open notice for notification.snooze on approval.list and approval.get', async () => {
    const row = await world.waiting();
    expect((await get(row.id)).notice).toBeNull();
    const notice = await buildNotification(app.build, {
      org_id,
      event: 'approval.needed',
      record_kind: 'approval',
      record_id: row.id,
      urgency: 'needs_you',
      state: 'sent',
    });
    expect((await get(row.id)).notice).toEqual({
      notification_id: notice.id,
      event: 'approval.needed',
      urgency: 'needs_you',
    });
    const found = (await list({ states: ['pending'] })).items.find(({ id }) => id === row.id);
    expect(found?.notice).toEqual({
      notification_id: notice.id,
      event: 'approval.needed',
      urgency: 'needs_you',
    });
  });

  test('is too late once it leaves, and keeps an agent to its product', async () => {
    const own = await createPlaces(app);
    const { id } = await released(own);
    const other = await buildProduct(app.build, { org_id });
    const agent = app.platformAgent('supervisor', { productId: other.id });
    expect(await agent.refused('approval.cancel', { approval_id: id })).toMatchObject({ reason: 'scope' });
    await own.change('approvals', id, { sending_since: app.build.at() });
    expect(await app.as.member.refused('approval.cancel', { approval_id: id })).toMatchObject({
      reason: 'state',
    });
  });
});

conforms('main', 'approval', () => app, {
  'approval.list': () => ({}),
  'approval.get': async () => ({ approval_id: (await world.waiting()).id }),
  'approval.request': async () => ({ draft_version_id: (await world.text()).version.id }),
  'approval.cancel': async () => ({ approval_id: (await released(await createPlaces(app))).id }),
  'approval.give': async () => {
    // A place and an account of its own: the pace of another would hold it back.
    const { id } = await (await createPlaces(app)).waiting();
    return { approval_id: id, fingerprint: (await get(id)).fingerprint };
  },
  'approval.send_back': async () => {
    const task = await world.task({ state: 'needs_person', queue_group: 'approve' });
    const { id } = await world.waiting({}, { task_id: task.id });
    return { approval_id: id, note: 'Say it shorter' };
  },
});
