import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { json } from '@superseo/db';
import {
  buildApproval,
  buildLink,
  buildPlacement,
  buildStandingApproval,
} from '@superseo/testing/builders/draft';
import { buildModelCall, buildRun } from '@superseo/testing/builders/knowledge_agents';
import { buildEvent } from '@superseo/testing/builders/mcp_events_platform';
import { buildInsight, buildRevision } from '@superseo/testing/builders/measurement';
import { buildCampaign, buildPlan, buildPlanItem, buildTask } from '@superseo/testing/builders/plans';
import { buildAudience, buildProduct } from '@superseo/testing/builders/product';
import {
  buildAccount,
  buildOrgVenueOverride,
  buildProductVenue,
  buildVenue,
} from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';
import { mailbox, mailVenue, person, sequence, started } from './outreach/world.ts';

let app: TestApp;
const org_id = codonic.id;
const missing = '00000000-0000-4000-8000-000000000001';
const refusedAs = (state: string, operation?: string) => ({
  reason: 'state',
  next: {
    text: expect.stringContaining(`It is ${state}. `),
    ...(operation === undefined ? {} : { operation }),
  },
});
const noDiff = json({ added: [], removed: [], changed: [] }) as never;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const product = (values: Record<string, unknown> = {}) =>
  buildProduct(app.build, { org_id, state: 'planned', ...values });
const audienceOf = (product_id: string, state = 'confirmed') =>
  buildAudience(app.build, { org_id, product_id, state, default_action: 'accept' });
/** A campaign with a product and an audience of its own. */
async function campaign(values: Record<string, unknown> = {}, audienceState = 'confirmed') {
  const product_id = (values.product_id as string | undefined) ?? (await product()).id;
  const audience_id = (await audienceOf(product_id, audienceState)).id;
  return buildCampaign(app.build, { org_id, product_id, audience_id, ...values });
}
/** A place on a network of its own, and an account there. */
async function place(values: Record<string, unknown> = {}) {
  const network = `net-${app.build.next()}`;
  const home = await buildVenue(app.build, { network, community: null });
  const venue = await buildVenue(app.build, { network, community: `c-${app.build.next()}`, ...values });
  const account = await buildAccount(app.build, { org_id, venue_id: home.id });
  return { venue, account };
}
const eventsOf = async (id: string) =>
  (await app.events()).filter(({ record_id }) => record_id === id).map(({ name }) => name);

conforms('main', 'campaign', () => app, {
  'campaign.list': async () => ({ product_id: (await campaign()).product_id }),
  'campaign.get': async () => ({ campaign_id: (await campaign()).id }),
  'campaign.save': async () => ({ campaign_id: (await campaign()).id, brief: 'Speak of the notes' }),
  'campaign.confirm': async () => ({ campaign_id: (await campaign()).id }),
  'campaign.pause': async () => ({ campaign_id: (await campaign({ state: 'active' })).id }),
  'campaign.resume': async () => ({ campaign_id: (await campaign({ state: 'paused' })).id }),
  'campaign.finish': async () => ({ campaign_id: (await campaign({ state: 'active' })).id }),
  'campaign.discard': async () => ({ campaign_id: (await campaign()).id }),
});
/** A sequence of the campaign, with somebody in it. */
async function letters(of: { id: string; product_id: string }, values: Record<string, unknown> = {}) {
  const { id: mailbox_id } = await mailbox(app);
  const made = await sequence(app, of.product_id, { campaign_id: of.id, mailbox_id, ...values } as never);
  const one = await person(app, of.product_id, made);
  return { ...made, one };
}
const put = (work: Parameters<TestApp['owner']['transaction']>[1]) =>
  app.owner.transaction({ kind: 'job', app: 'admin' }, work as never);

describe('campaign.list', () => {
  test('filters by product, audience and state, in pages', async () => {
    const { id: product_id, key } = await product();
    const first = await campaign({ product_id, state: 'active' });
    await app.clock.advance(1000);
    const second = await campaign({ product_id });
    const page = await app.as.viewer.call('campaign.list', { product_id, limit: 1 });
    expect(page).toMatchObject({
      show: { result: { screen: 'ProductOverview', params: { product: key } } },
      data: { items: [{ id: second.id, state: 'proposed', default_action: 'accept' }] },
    });
    const cursor = (page as { data: { next_cursor: string } }).data.next_cursor;
    expect(await app.as.viewer.ok('campaign.list', { product_id, cursor })).toMatchObject({
      items: [{ id: first.id, state: 'active', answer_by: null, default_action: null }],
      next_cursor: null,
    });
    const ids = async (input: object) =>
      (await app.as.viewer.ok('campaign.list', { product_id, ...input } as never)).items.map(({ id }) => id);
    expect(await ids({ states: ['active'] })).toEqual([first.id]);
    expect(await ids({ audience_id: second.audience_id })).toEqual([second.id]);
    const all = await app.as.viewer.ok('campaign.list', { limit: 200 });
    expect(all.items.map(({ id }) => id)).toEqual(expect.arrayContaining([first.id, second.id]));
    const agent = app.platformAgent('supervisor', { productId: product_id });
    const seen = await agent.ok('campaign.list', { limit: 200 });
    expect(new Set(seen.items.map((one) => one.product_id))).toEqual(new Set([product_id]));
  });

  test('counts tasks, placements and revisions, and gives no zero for what nothing counts', async () => {
    const row = await campaign({ state: 'active' });
    const { product_id, id: campaign_id } = row;
    const shown = async () => {
      const { items } = await app.as.viewer.ok('campaign.list', { product_id });
      return items[0];
    };
    expect(await shown()).toMatchObject({
      tasks: { total: 0, open: 0 },
      next_step: null,
      results: { placements: 0, clicks: { value: null, why_none: 'no_placement' }, first_due_on: null },
      revisions_open: 0,
    });
    const of = { org_id, product_id, campaign_id };
    await buildTask(app.build, { ...of, due_date: '2027-02-05' });
    const next = await buildTask(app.build, {
      ...of,
      due_date: '2027-02-01',
      state: 'needs_person',
      route: 'by_hand',
    });
    await buildTask(app.build, { ...of, due_date: '2027-01-01', state: 'done' });
    const { venue } = await place();
    const linked = await buildPlacement(app.build, {
      ...of,
      venue_id: venue.id,
      state: 'live',
      live_verified_at: app.build.at(),
      verified_by: 'api',
    });
    await buildPlacement(app.build, { ...of, venue_id: venue.id });
    expect((await shown())?.results.clicks).toEqual({ value: null, why_none: 'no_link', not_counted: 2 });
    await buildLink(app.build, { ...of, placement_id: linked.id, form: 'short' });
    const insight = await buildInsight(app.build, { org_id, product_id });
    for (const state of ['proposed', 'rejected']) {
      await buildRevision(app.build, { ...of, insight_ids: [insight.id], state, diff: noDiff });
    }
    expect(await shown()).toMatchObject({
      tasks: { total: 3, open: 2, done: 1, needs_person: 1 },
      next_step: { task_id: next.id, due_date: '2027-02-01', state: 'needs_person', route: 'by_hand' },
      results: {
        placements: 2,
        placements_live: 1,
        clicks: { value: 0, why_none: null, not_counted: 1 },
        first_due_on: '2027-02-01',
      },
      revisions_open: 1,
    });
  });
});

describe('campaign.get', () => {
  test('shows each place as it holds for the campaign, its items, its revisions and what it cost', async () => {
    const { id: product_id } = await product();
    const { venue, account } = await place({
      post_route: 'api',
      text_tier: 'draft_ok',
      verify_state: 'verified',
    });
    const lone = await place({ post_route: 'api' });
    const row = await campaign({
      product_id,
      state: 'active',
      brief: 'For studios',
      language: 'en',
      goal: 'A trial',
      venues: json([
        { venue_id: venue.id, account_id: account.id },
        { venue_id: lone.venue.id, account_id: null },
      ]) as never,
    });
    const of = { org_id, product_id, campaign_id: row.id };
    await buildOrgVenueOverride(app.build, {
      org_id,
      venue_id: lone.venue.id,
      paused_at: app.build.at(),
      paused_by: people.lin.membershipId,
    });
    await buildPlacement(app.build, { ...of, venue_id: venue.id });
    const standing = await buildStandingApproval(app.build, {
      org_id,
      product_id,
      venue_id: venue.id,
      account_id: account.id,
      state: 'active',
      given_at: app.build.at(),
      starts_at: app.build.at(),
      given_by: people.dana.membershipId,
      examples: json(['a', 'b', 'c']) as never,
      scope: { text_kinds: ['weekly_note'], campaign: row.id } as never,
    });
    const plan = await buildPlan(app.build, { org_id, product_id });
    const item = await buildPlanItem(app.build, { ...of, plan_id: plan.id });
    const insight = await buildInsight(app.build, { org_id, product_id });
    const revision = await buildRevision(app.build, { ...of, insight_ids: [insight.id], diff: noDiff });
    await buildTask(app.build, { ...of });
    const run = await buildRun(app.build, { org_id, product_id });
    await buildModelCall(app.build, { ...of, run_id: run.id, cost_micros: 1200 });
    await buildModelCall(app.build, { ...of, run_id: run.id, cost_micros: 300 });
    expect(await app.as.viewer.call('campaign.get', { campaign_id: row.id })).toMatchObject({
      show: { result: { screen: 'Campaign', params: { campaign: row.id } } },
      data: {
        brief: 'For studios',
        language: 'en',
        goal: 'A trial',
        audience: { id: row.audience_id, state: 'confirmed' },
        venues: [
          {
            venue: { id: venue.id },
            account: { id: account.id, handle: account.handle, is_paused: false, is_removed: false },
            route: 'api',
            text_tier: 'draft_ok',
            is_paused: false,
            is_connected: true,
            rules_changed_at: null,
            placements: 1,
            standing_approvals: [{ id: standing.id, kind: 'post_api' }],
          },
          {
            venue: { id: lone.venue.id },
            account: null,
            is_paused: true,
            standing_approvals: [],
            placements: 0,
          },
        ],
        tasks_by_state: { scheduled: 1 },
        plan_items: [{ id: item.id, title: item.title, state: 'proposed' }],
        revisions: [{ id: revision.id, state: 'proposed' }],
        budget: { budgets: [], spent_micros: 1500, runs: 1 },
      },
    });
    expect(await app.as.viewer.refused('campaign.get', { campaign_id: missing })).toMatchObject({
      reason: 'not_found',
    });
    const agent = app.platformAgent('supervisor', { productId: (await product()).id });
    expect(await agent.refused('campaign.get', { campaign_id: row.id })).toMatchObject({ reason: 'scope' });
  });

  test('says why it waits', async () => {
    const waits = async (row: { id: string }) =>
      (await app.as.viewer.ok('campaign.get', { campaign_id: row.id })).waits_because;
    const held = { default_action: 'wait' };
    expect(await waits(await campaign(held))).toEqual(['answered']);
    const { venue } = await place({ post_route: 'api' });
    const venues = json([{ venue_id: venue.id, account_id: null }]) as never;
    expect(await waits(await campaign({ ...held, venues }))).toEqual(['new_connection']);
    const { id: product_id } = await product();
    const audience = await buildAudience(app.build, { org_id, product_id, default_action: 'wait' });
    const row = await buildCampaign(app.build, { org_id, product_id, audience_id: audience.id, ...held });
    expect(await waits(row)).toEqual(['audience_waits']);
    await app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
      trx
        .insertInto('budgets')
        .values({ org_id, subject: 'product', product_id, period: 'month', amount_micros: 0 })
        .execute(),
    );
    expect(await waits(row)).toEqual(['over_budget']);
  });
});

describe('campaign.save', () => {
  test('makes one for the only audience that has none, with a short name of its own', async () => {
    const { id: product_id, key } = await product();
    expect(await app.as.member.refused('campaign.save', { product_id, name: 'Studios' })).toMatchObject({
      reason: 'invalid',
      field: 'audience_id',
    });
    const audience = await audienceOf(product_id, 'proposed');
    const answer = await app.as.member.call('campaign.save', { product_id, name: 'Studios' });
    expect(answer).toMatchObject({
      show: { result: { screen: 'Campaign', params: { product: key } } },
      data: {
        name: 'Studios',
        short_name: 'studios',
        kind: 'ongoing',
        state: 'proposed',
        default_action: 'accept',
        audience: { id: audience.id, state: 'proposed' },
        proposed: { by: { name: 'Lin Wei' }, is_persons: true },
      },
    });
    await audienceOf(product_id);
    const again = await app.as.member.ok('campaign.save', { product_id, name: 'studios' });
    expect(again.short_name).toBe('studios-2');
    expect(await eventsOf(again.id)).toEqual(['campaign.proposed']);
    await audienceOf(product_id);
    await audienceOf(product_id);
    expect(await app.as.member.refused('campaign.save', { product_id, name: 'More' })).toMatchObject({
      field: 'audience_id',
    });
    expect(
      await app.as.member.refused('campaign.save', { product_id, name: 'More', audience_id: audience.id }),
    ).toMatchObject(refusedAs('proposed', 'campaign.save'));
  });

  test('waits where a place needs an account that is not there', async () => {
    const { id: product_id } = await product();
    await audienceOf(product_id);
    const { venue, account } = await place({ post_route: 'api' });
    const other = await place();
    const save = { product_id, name: 'Forum' };
    const refused = (venues: { venue_id: string; account_id?: string }[]) =>
      app.as.member.refused('campaign.save', { ...save, venues });
    expect(await refused([{ venue_id: venue.id, account_id: other.account.id }])).toMatchObject({
      field: 'venues',
    });
    expect(await refused([{ venue_id: venue.id }, { venue_id: venue.id }])).toMatchObject({
      field: 'venues',
    });
    expect(await refused([{ venue_id: missing }])).toMatchObject({ reason: 'not_found' });
    expect(await refused([{ venue_id: venue.id, account_id: missing }])).toMatchObject({
      reason: 'not_found',
    });
    const made = await app.as.member.ok('campaign.save', { ...save, venues: [{ venue_id: venue.id }] });
    expect(made).toMatchObject({ default_action: 'wait', waits_because: ['new_connection'] });
    const changed = await app.as.member.ok('campaign.save', {
      campaign_id: made.id,
      venues: [{ venue_id: venue.id, account_id: account.id }],
    });
    expect(changed).toMatchObject({ state: 'proposed', default_action: 'accept', waits_because: [] });
  });

  test('takes items of the plan with their tasks, and none that belong elsewhere', async () => {
    const { id: product_id } = await product();
    const audience = await audienceOf(product_id);
    const plan = await buildPlan(app.build, { org_id, product_id });
    const item = (more: Record<string, unknown> = {}) =>
      buildPlanItem(app.build, { org_id, product_id, plan_id: plan.id, state: 'accepted', ...more });
    const free = await item();
    const task = await buildTask(app.build, { org_id, product_id, plan_item_id: free.id });
    const made = await app.as.member.ok('campaign.save', {
      product_id,
      name: 'With items',
      plan_item_ids: [free.id],
    });
    expect(made.plan_items).toMatchObject([{ id: free.id }]);
    expect(await app.find('plan_items', free.id)).toMatchObject({ audience_id: audience.id });
    expect(await app.find('tasks', task.id)).toMatchObject({ campaign_id: made.id });
    const second = await campaign({ product_id });
    const refused = async (id: string) =>
      app.as.member.refused('campaign.save', { campaign_id: second.id, plan_item_ids: [id] });
    expect(await refused(free.id)).toMatchObject({ field: 'plan_item_ids' });
    expect(await refused((await item({ audience_id: audience.id })).id)).toMatchObject({
      field: 'plan_item_ids',
    });
    expect(await refused((await item({ state: 'withdrawn' })).id)).toMatchObject(refusedAs('withdrawn'));
    expect(await refused(missing)).toMatchObject({ reason: 'not_found' });
  });

  test('a person changes one that is active, but not its audience, and nothing that has ended', async () => {
    const row = await campaign({ state: 'active', short_name: 'old' });
    const revised = await app.as.member.ok('campaign.save', {
      campaign_id: row.id,
      name: 'New name',
      goal: 'A call',
      language: 'pt-BR',
    });
    expect(revised).toMatchObject({ state: 'active', name: 'New name', short_name: 'old', goal: 'A call' });
    expect(await eventsOf(row.id)).toEqual(['campaign.revised']);
    expect((await app.audit('campaign.save')).at(-1)?.details).toMatchObject({
      changed: ['name', 'language', 'goal'],
    });
    await app.as.member.ok('campaign.save', { campaign_id: row.id, name: 'New name' });
    expect(await eventsOf(row.id), 'nothing changed').toEqual(['campaign.revised']);
    const other = await audienceOf(row.product_id);
    expect(
      await app.as.member.refused('campaign.save', { campaign_id: row.id, audience_id: other.id }),
    ).toMatchObject(refusedAs('active'));
    const second = await campaign({ product_id: row.product_id });
    expect(
      await app.as.member.refused('campaign.save', { campaign_id: second.id, short_name: 'old' }),
    ).toMatchObject({ field: 'short_name' });
    expect(
      await app.as.member.ok('campaign.save', { campaign_id: second.id, audience_id: other.id }),
    ).toMatchObject({ audience: { id: other.id } });
    expect(
      await app.as.member.refused('campaign.save', { campaign_id: row.id, product_id: (await product()).id }),
    ).toMatchObject({ field: 'product_id' });
    for (const state of ['finished', 'discarded']) {
      const { id } = await campaign({ state });
      expect(await app.as.member.refused('campaign.save', { campaign_id: id, name: 'X' })).toMatchObject(
        refusedAs(state),
      );
    }
    const theirs = await audienceOf((await product()).id);
    expect(
      await app.as.member.refused('campaign.save', {
        product_id: row.product_id,
        name: 'X',
        audience_id: theirs.id,
      }),
    ).toMatchObject({ reason: 'not_found' });
    const { id: archived } = await product({ state: 'archived' });
    expect(await app.as.member.refused('campaign.save', { product_id: archived, name: 'X' })).toMatchObject({
      next: { operation: 'product.restore' },
    });
  });

  test('leaves the answer of a person who took the default back', async () => {
    const row = await campaign({ default_action: 'wait' });
    await buildEvent(app.build, {
      org_id,
      name: 'decision.undone',
      record_kind: 'campaign',
      record_id: row.id,
    });
    expect(await app.as.member.ok('campaign.save', { campaign_id: row.id, name: 'Again' })).toMatchObject({
      default_action: 'wait',
      waits_because: ['answered'],
    });
  });

  test('the supervisor applies an accepted revision, and changes an active campaign in no other way', async () => {
    const row = await campaign({ state: 'active' });
    const { product_id, id: campaign_id } = row;
    const agent = app.platformAgent('supervisor', { productId: product_id });
    expect(await agent.refused('campaign.save', { campaign_id, brief: 'Mine' })).toMatchObject(
      refusedAs('active', 'revision.propose'),
    );
    const insight = await buildInsight(app.build, { org_id, product_id });
    const revision = (values: Record<string, unknown>) =>
      buildRevision(app.build, {
        org_id,
        product_id,
        campaign_id,
        insight_ids: [insight.id],
        diff: noDiff,
        ...values,
      });
    const open = await revision({});
    expect(await agent.refused('campaign.save', { campaign_id, revision_id: open.id })).toMatchObject(
      refusedAs('proposed', 'revision.accept'),
    );
    const ends = await revision({ state: 'accepted', discards_campaign: true });
    expect(await agent.refused('campaign.save', { campaign_id, revision_id: ends.id })).toMatchObject(
      refusedAs('accepted', 'campaign.discard'),
    );
    expect(await agent.refused('campaign.save', { campaign_id, revision_id: missing })).toMatchObject({
      reason: 'not_found',
    });
    const accepted = await revision({ state: 'accepted', not_applied_reason: 'The place was paused' });
    await agent.ok('campaign.save', { campaign_id, revision_id: accepted.id, brief: 'As the diff says' });
    expect(await app.find('revisions', accepted.id)).toMatchObject({
      state: 'applied',
      applied_at: app.clock.now(),
      not_applied_reason: null,
    });
    expect(await eventsOf(campaign_id)).toEqual(['campaign.revised']);
    expect(await eventsOf(accepted.id)).toEqual(['revision.applied']);
    expect(await agent.refused('campaign.save', { campaign_id, revision_id: accepted.id })).toMatchObject(
      refusedAs('applied'),
    );
    // One whose change was made of tasks alone changes nothing of the campaign's own.
    const tasksOnly = await revision({ state: 'accepted' });
    await agent.ok('campaign.save', { campaign_id, revision_id: tasksOnly.id });
    expect(await app.find('revisions', tasksOnly.id)).toMatchObject({ state: 'applied' });

    const paused = await campaign({ product_id, state: 'paused' });
    const late = await revision({ campaign_id: paused.id, state: 'accepted' });
    expect(
      await agent.refused('campaign.save', { campaign_id: paused.id, revision_id: late.id }),
    ).toMatchObject(refusedAs('paused', 'campaign.resume'));
    await audienceOf(product_id);
    expect(
      await agent.refused('campaign.save', { product_id, name: 'X', revision_id: late.id }),
    ).toMatchObject({ field: 'revision_id' });
  });

  test('a run proposes one, and is named as its author', async () => {
    const { id: product_id } = await product();
    await audienceOf(product_id);
    const agent = app.platformAgent('supervisor', { productId: product_id });
    expect(await agent.ok('campaign.save', { product_id, name: 'For studios' })).toMatchObject({
      proposed: { by: { name: 'The supervisor' }, is_persons: false },
    });
    expect(
      await app.as.member.refused('campaign.save', { product_id, name: 'X', run_id: missing }),
    ).toMatchObject({ field: 'run_id' });
  });
});

describe('campaign.confirm', () => {
  test('confirms the audience with it and begins to use its places', async () => {
    const { id: product_id } = await product();
    const { venue, account } = await place();
    const watched = await place();
    const closed = await place();
    const audience = await audienceOf(product_id, 'proposed');
    const tie = (one: { venue: { id: string } }, state: string) =>
      buildProductVenue(app.build, { org_id, product_id, venue_id: one.venue.id, state });
    const watching = await tie(watched, 'watching');
    const shut = await tie(closed, 'closed');
    const row = await buildCampaign(app.build, {
      org_id,
      product_id,
      audience_id: audience.id,
      venues: json([
        { venue_id: venue.id, account_id: account.id },
        { venue_id: watched.venue.id, account_id: null },
        { venue_id: closed.venue.id, account_id: null },
      ]) as never,
    });
    const confirmed = await app.as.member.ok('campaign.confirm', { campaign_id: row.id });
    expect(confirmed).toMatchObject({
      state: 'active',
      confirmed: { by: { name: 'Lin Wei' } },
      audience: { state: 'confirmed' },
      answer_by: null,
    });
    expect(await eventsOf(row.id)).toEqual(['campaign.confirmed']);
    expect(await app.find('product_venues', watching.id)).toMatchObject({ state: 'active' });
    expect(await app.find('product_venues', shut.id)).toMatchObject({ state: 'closed' });
    const made = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('product_venues').selectAll().where('venue_id', '=', venue.id).execute(),
    );
    expect(made).toMatchObject([{ product_id, state: 'active', account_id: account.id }]);
    expect(await app.as.member.refused('campaign.confirm', { campaign_id: row.id })).toMatchObject(
      refusedAs('active'),
    );
  });

  test('is confirmed by default by the job, which names it by its id', async () => {
    const { venue } = await place({ post_route: 'by_hand' });
    const row = await campaign({ venues: json([{ venue_id: venue.id, account_id: null }]) as never });
    const job = app.job('decision.default');
    expect(await job.refused('campaign.confirm', { id: row.id })).toMatchObject(refusedAs('proposed'));
    await app.clock.advance(25 * 3_600_000);
    expect(await job.ok('campaign.confirm', { id: row.id })).toMatchObject({
      state: 'active',
      confirmed: { by: null },
      can_undo: true,
    });
    const ties = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('product_venues').select(['state', 'set_by']).where('venue_id', '=', venue.id).execute(),
    );
    expect(ties).toEqual([{ state: 'active', set_by: null }]);
    expect(await app.as.member.refused('campaign.confirm', {} as never)).toMatchObject({ reason: 'invalid' });
    expect(
      await app.as.member.refused('campaign.confirm', { id: row.id, campaign_id: row.id }),
    ).toMatchObject({ reason: 'invalid' });
  });
});

describe('campaign.pause and campaign.resume', () => {
  test('holds what is planned, keeps what was approved, and lets go what it held', async () => {
    const row = await campaign({ state: 'active' });
    const { id: campaign_id, product_id } = row;
    const of = { org_id, product_id, campaign_id };
    const planned = await buildTask(app.build, of);
    const preparing = await buildTask(app.build, { ...of, state: 'preparing' });
    const queued = await buildTask(app.build, { ...of, state: 'needs_person' });
    const gate = await buildTask(app.build, { ...of, state: 'held', held_reason: 'A gate is closed' });
    const request = await buildApproval(app.build, { ...of, task_id: queued.id });
    expect(await app.as.member.ok('campaign.pause', { campaign_id })).toMatchObject({
      state: 'paused',
      held: { tasks: 2, sequences: 0 },
    });
    for (const { id } of [planned, preparing]) {
      expect(await app.find('tasks', id)).toMatchObject({
        state: 'held',
        held_reason: 'the campaign is paused',
      });
    }
    expect(await app.find('tasks', queued.id)).toMatchObject({ state: 'needs_person' });
    expect(await app.find('approvals', request.id)).toMatchObject({ state: 'pending' });
    expect(await app.as.member.call('campaign.pause', { campaign_id })).toMatchObject({
      status: 'ok',
      data: { state: 'paused', held: { tasks: 0, sequences: 0 } },
    });
    expect(await eventsOf(campaign_id)).toEqual(['campaign.paused']);

    expect(await app.as.member.ok('campaign.resume', { campaign_id })).toMatchObject({
      state: 'active',
      released: { tasks: 2, sequences: 0, still_paused: [] },
    });
    expect(await app.find('tasks', planned.id)).toMatchObject({ state: 'scheduled', held_reason: null });
    expect(await app.find('tasks', gate.id)).toMatchObject({
      state: 'held',
      held_reason: 'A gate is closed',
    });
    expect(await app.as.member.ok('campaign.resume', { campaign_id })).toMatchObject({
      released: { tasks: 0, sequences: 0, still_paused: [] },
    });
    expect(await eventsOf(campaign_id)).toEqual(['campaign.paused', 'campaign.resumed']);
  });

  test('takes over what the pause of the product holds, and gives it back', async () => {
    const row = await campaign({ state: 'active' });
    const { id: campaign_id, product_id } = row;
    const task = await buildTask(app.build, {
      org_id,
      product_id,
      campaign_id,
      state: 'held',
      held_reason: 'The product is paused',
    });
    await put((trx) =>
      trx
        .updateTable('products')
        .set({ paused: true, paused_at: app.clock.now() })
        .where('id', '=', product_id)
        .execute(),
    );
    await app.as.member.ok('campaign.pause', { campaign_id });
    expect(await app.find('tasks', task.id)).toMatchObject({ held_reason: 'the campaign is paused' });
    expect(await app.as.member.ok('campaign.resume', { campaign_id })).toMatchObject({
      released: { tasks: 0 },
    });
    expect(await app.find('tasks', task.id)).toMatchObject({
      state: 'held',
      held_reason: 'The product is paused',
    });
  });

  test('pauses the sequences that run and wakes those alone, inside their own release', async () => {
    await mailVenue(app);
    const row = await campaign({ state: 'active' });
    const { id: campaign_id, product_id } = row;
    const released = await started(app, product_id);
    await put((trx) =>
      trx.updateTable('sequences').set({ campaign_id }).where('id', '=', released.id).execute(),
    );
    // Its last day passes while it waits, so it cannot go on.
    const broken = await letters(row, { state: 'running' });
    const byPerson = await letters(row, { state: 'paused', state_reason: 'Holidays' });
    expect(await app.as.member.ok('campaign.pause', { campaign_id })).toMatchObject({
      held: { sequences: 2 },
    });
    expect(await app.find('sequences', released.id)).toMatchObject({
      state: 'paused',
      state_reason: 'the campaign is paused',
    });
    expect(await eventsOf(released.id)).toContain('sequence.paused');
    const answer = await app.as.member.ok('campaign.resume', { campaign_id });
    expect(answer.released).toMatchObject({
      sequences: 1,
      still_paused: [{ id: broken.id, name: broken.name, why: expect.any(String) }],
    });
    expect(await app.find('sequences', released.id)).toMatchObject({ state: 'running' });
    expect(await app.find('sequences', broken.id)).toMatchObject({
      state: 'paused',
      state_reason: answer.released.still_paused[0]?.why,
    });
    expect(await app.find('sequences', byPerson.id)).toMatchObject({
      state: 'paused',
      state_reason: 'Holidays',
    });
  });

  test('is refused before it began and after it ended', async () => {
    for (const operation of ['campaign.pause', 'campaign.resume', 'campaign.finish'] as const) {
      const proposed = await campaign();
      expect(await app.as.member.refused(operation, { campaign_id: proposed.id })).toMatchObject(
        refusedAs('proposed', 'campaign.confirm'),
      );
      for (const state of ['finished', 'discarded']) {
        const { id: campaign_id } = await campaign({ state });
        expect(await app.as.member.refused(operation, { campaign_id })).toMatchObject(refusedAs(state));
      }
      expect(await app.as.member.refused(operation, { campaign_id: missing })).toMatchObject({
        reason: 'not_found',
      });
    }
  });
});

describe('campaign.finish', () => {
  test('ends what is open, once no sequence runs', async () => {
    const row = await campaign({ state: 'active' });
    const { id: campaign_id, product_id } = row;
    const of = { org_id, product_id, campaign_id };
    const open = await buildTask(app.build, { ...of, state: 'needs_person' });
    const done = await buildTask(app.build, { ...of, state: 'done' });
    const request = await buildApproval(app.build, { ...of, task_id: open.id });
    const running = await letters(row, { state: 'running' });
    expect(await app.as.member.refused('campaign.finish', { campaign_id })).toMatchObject({
      reason: 'state',
      next: { operation: 'outreach.sequence_pause' },
    });
    // A refusal undoes all of it.
    expect(await app.find('tasks', open.id)).toMatchObject({ state: 'needs_person' });
    await app.as.member.ok('outreach.sequence_stop', { sequence_id: running.id });
    expect(await app.as.member.ok('campaign.finish', { campaign_id })).toMatchObject({ state: 'finished' });
    expect(await app.find('tasks', open.id)).toMatchObject({
      state: 'cancelled',
      cancel_reason: 'Its campaign was finished',
    });
    expect(await app.find('tasks', done.id)).toMatchObject({ state: 'done' });
    expect(await app.find('approvals', request.id)).toMatchObject({ state: 'cancelled' });
    expect(await eventsOf(campaign_id)).toEqual(['campaign.finished']);
  });

  test('the supervisor ends one only when every item of it is done', async () => {
    const row = await campaign({ state: 'active' });
    const { id: campaign_id, product_id } = row;
    const plan = await buildPlan(app.build, { org_id, product_id });
    const of = { org_id, product_id, campaign_id };
    const item = await buildPlanItem(app.build, { ...of, plan_id: plan.id, state: 'running' });
    await buildPlanItem(app.build, { ...of, plan_id: plan.id, state: 'withdrawn' });
    const agent = app.platformAgent('supervisor', { productId: product_id });
    expect(await agent.refused('campaign.finish', { campaign_id })).toMatchObject(
      refusedAs('active', 'plan.item_close'),
    );
    await agent.ok('plan.item_close', { item_id: item.id, proof: 'All of it is live' });
    const task = await buildTask(app.build, of);
    expect(await agent.refused('campaign.finish', { campaign_id })).toMatchObject(
      refusedAs('active', 'task.get'),
    );
    await app.as.member.ok('task.cancel', { task_id: task.id, reason: 'Not needed' });
    expect(await agent.ok('campaign.finish', { campaign_id })).toMatchObject({ state: 'finished' });
  });
});

describe('campaign.discard', () => {
  test('says what it ends, and ends it', async () => {
    const row = await campaign({ state: 'active', name: 'Studios' });
    const { id: campaign_id, product_id } = row;
    const of = { org_id, product_id, campaign_id };
    const task = await buildTask(app.build, { ...of, state: 'needs_person' });
    const request = await buildApproval(app.build, { ...of, task_id: task.id });
    const { venue } = await place();
    const placement = await buildPlacement(app.build, { ...of, venue_id: venue.id });
    const running = await letters(row, { state: 'running' });
    const asked = await app.as.member.call('campaign.discard', { campaign_id }, { confirm: false });
    expect(asked).toMatchObject({ status: 'needs_confirm' });
    expect(JSON.stringify(asked)).toContain('1 open task cancelled, 1 request withdrawn, 1 sequence stopped');
    expect(await app.find('campaigns', campaign_id)).toMatchObject({ state: 'active' });

    expect(await app.as.member.ok('campaign.discard', { campaign_id })).toMatchObject({
      state: 'discarded',
      results: { placements: 1 },
    });
    expect(await app.find('tasks', task.id)).toMatchObject({
      state: 'cancelled',
      cancel_reason: 'Its campaign was discarded',
    });
    expect(await app.find('approvals', request.id)).toMatchObject({ state: 'cancelled' });
    expect(await app.find('sequences', running.id)).toMatchObject({
      state: 'stopped',
      state_reason: 'Its campaign was discarded',
    });
    const people = await put((trx) =>
      trx.selectFrom('sequence_enrollments').select('state').where('sequence_id', '=', running.id).execute(),
    );
    expect(people).toEqual([{ state: 'stopped' }]);
    expect(await app.find('placements', placement.id)).toBeDefined();
    expect(await eventsOf(campaign_id)).toEqual(['campaign.discarded']);
    expect(await app.as.member.refused('campaign.discard', { campaign_id })).toMatchObject(
      refusedAs('discarded'),
    );
  });

  test('accepts the revision that asks for it, and no other', async () => {
    const row = await campaign({ state: 'paused' });
    const { id: campaign_id, product_id } = row;
    const insight = await buildInsight(app.build, { org_id, product_id });
    const revision = (more: Record<string, unknown> = {}) =>
      buildRevision(app.build, {
        org_id,
        product_id,
        campaign_id,
        insight_ids: [insight.id],
        diff: noDiff,
        ...more,
      });
    const changes = await revision({ subject: 'The brief' });
    const discard = (revision_id: string) =>
      app.as.member.refused('campaign.discard', { campaign_id, revision_id });
    expect(await discard(changes.id)).toMatchObject(refusedAs('proposed', 'revision.accept'));
    const rejected = await revision({ discards_campaign: true, state: 'rejected' });
    expect(await discard(rejected.id)).toMatchObject(refusedAs('rejected', 'revision.get'));
    const foreign = await revision({ campaign_id: (await campaign({ product_id })).id });
    expect(await discard(foreign.id)).toMatchObject({ reason: 'not_found' });

    const { id: revision_id } = await revision({ discards_campaign: true, state: 'in_discussion' });
    const asked = await app.as.member.call(
      'campaign.discard',
      { campaign_id, revision_id },
      { confirm: false },
    );
    expect(JSON.stringify(asked)).toContain('Nothing of it is open.');
    await app.as.member.ok('campaign.discard', { campaign_id, revision_id });
    expect(await app.find('revisions', revision_id)).toMatchObject({
      state: 'accepted',
      decided_by: people.lin.membershipId,
    });
    expect(await app.find('insights', insight.id)).toMatchObject({ state: 'acted' });
    expect(await eventsOf(revision_id)).toEqual(['revision.accepted']);
  });
});
