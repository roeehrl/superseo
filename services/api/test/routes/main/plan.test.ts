import { randomUUID } from 'node:crypto';
import { codonic, createTestApp, people, type TestApp, tidewater } from '@superseo/api/testing';
import { json } from '@superseo/db';
import { buildApproval, buildStandingApproval } from '@superseo/testing/builders/draft';
import {
  buildAgent,
  buildChatThread,
  buildKnowledgeItem,
  buildOrgKnowledgePref,
  buildOrgLesson,
  buildRun,
  buildRunContent,
} from '@superseo/testing/builders/knowledge_agents';
import { buildEvent } from '@superseo/testing/builders/mcp_events_platform';
import { buildCampaign, buildPlan, buildPlanItem, buildTask } from '@superseo/testing/builders/plans';
import {
  buildAudience,
  buildFact,
  buildProduct,
  buildProductProfile,
} from '@superseo/testing/builders/product';
import { buildAudit, buildAuditFinding, buildSitePage } from '@superseo/testing/builders/search_answers';
import { buildOrgVenueOverride, buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';

let app: TestApp;
const org_id = codonic.id;
const missing = '00000000-0000-4000-8000-000000000001';
const hour = 3_600_000;
const refusedAs = (state: string, operation?: string) => ({
  reason: 'state',
  next: {
    text: expect.stringContaining(`It is ${state}. `),
    ...(operation === undefined ? {} : { operation }),
  },
});
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const product = (values: Record<string, unknown> = {}) => buildProduct(app.build, { org_id, ...values });
/** A product with a plan, and items in it. */
async function planned(values: Record<string, unknown> = {}) {
  const { id: product_id, key } = await product({ state: 'planned' });
  const plan = await buildPlan(app.build, { org_id, product_id, ...values });
  const item = async (more: Record<string, unknown> = {}) => {
    // Each is proposed a moment after the one before, which is the order that the plan shows.
    await app.clock.advance(1000);
    return buildPlanItem(app.build, { org_id, product_id, plan_id: plan.id, ...more });
  };
  return { product_id, key, plan, item };
}
const words = (more: Record<string, unknown> = {}) => ({
  title: `Answer questions ${app.build.next()}`,
  detail: 'Answer the questions that people ask about test notes.',
  surface: 'communities' as const,
  reasoning: 'Studios ask there, and nobody answers with a tool.',
  confidence: 'medium' as const,
  ...more,
});
const sql = (work: Parameters<TestApp['owner']['transaction']>[1]) =>
  app.owner.transaction({ kind: 'job', app: 'admin' }, work as never);
const given = () => ({
  state: 'active',
  given_at: app.build.at(),
  starts_at: app.build.at(),
  given_by: people.dana.membershipId,
  examples: json(['a', 'b', 'c']) as never,
});
const spend = (amount_micros: number, product_id: string) =>
  sql((trx) =>
    trx
      .insertInto('budgets')
      .values({ org_id, subject: 'product', product_id, period: 'month', amount_micros })
      .execute(),
  );

/** An item of a product that has a supervisor, who answers in its chats. */
async function supervised(values: Record<string, unknown> = {}) {
  const { product_id, item } = await planned();
  await buildAgent(app.build, { org_id, product_id });
  return item(values);
}
const eventsOf = async (id: string) =>
  (await app.events()).filter(({ record_id }) => record_id === id).map(({ name }) => name);
const taskOf = (item: { id: string; product_id: string }, values: Record<string, unknown> = {}) =>
  buildTask(app.build, { org_id, product_id: item.product_id, plan_item_id: item.id, ...values });

conforms('main', 'plan', () => app, {
  'plan.get': async () => ({ product_id: (await planned()).product_id }),
  'plan.version_list': async () => ({ product_id: (await planned()).product_id }),
  'plan.item_get': async () => ({ item_id: (await (await planned()).item()).id }),
  'plan.item_propose': async () => {
    const { id: product_id } = await product();
    const { id } = await buildFact(app.build, { org_id, product_id });
    const record = { kind: 'fact' as const, id };
    return {
      product_id,
      ...words(),
      evidence: [{ what: 'It is said', class: 'measured' as const, record }],
      gates: [{ key: 'date' as const, says: 'A day', opens_on: '2027-02-01', record }],
    };
  },
  'plan.item_revise': async () => ({ item_id: (await (await planned()).item()).id, title: 'Another title' }),
  'plan.item_accept': async () => ({ item_id: (await (await planned()).item()).id }),
  'plan.item_dispute': async () => ({ item_id: (await supervised()).id, reason: 'We do not sell there' }),
  'plan.item_withdraw': async () => ({
    item_id: (await (await planned()).item()).id,
    reason: 'It was dropped',
  }),
  'plan.item_close': async () => ({
    item_id: (await (await planned()).item({ state: 'running' })).id,
    proof: 'The page is live and says what it should',
  }),
  'plan.replan': async () => ({ product_id: (await planned()).product_id }),
});

// First, because the login of an agent ends after a day, and the tests below let days pass.
describe('plan.replan by an agent', () => {
  test('waits where the run would cost more than an agent may start alone', async () => {
    const { product_id, item } = await planned();
    const settings = (values: Record<string, unknown>) =>
      sql((trx) =>
        trx
          .updateTable('org_settings')
          .set(values as never)
          .where('org_id', '=', org_id)
          .execute(),
      );
    const over = (amount_micros: number) => ({
      spend_over: { amount_micros, set_by: null, set_at: app.clock.now().toISOString() },
    });
    const ask = () => app.agent.operate.call('plan.replan', { product_id });
    await settings({ breakpoints: json(over(1)) });
    const asked = await ask();
    if (asked.status !== 'pending_approval') throw new Error(JSON.stringify(asked));
    expect((await app.as.viewer.ok('plan.get', { product_id })).planner_run).toBeNull();
    await app.approve(asked.approval.id);
    expect(await app.runApproved(asked.approval.id)).toMatchObject({
      status: 'ok',
      data: { was_running: false },
    });
    // It is at work, so another call would spend nothing.
    expect(await ask()).toMatchObject({ status: 'ok', data: { was_running: true } });
    // The run is on the whole plan, so a call about one item is refused, and no person is asked about its cost.
    expect(
      await app.agent.operate.call('plan.replan', { product_id, item_id: (await item()).id }),
    ).toMatchObject({ status: 'refused', refusal: { reason: 'state', next: { operation: 'run.get' } } });
    await settings({ breakpoints: json({}), agents_paused: true, agents_paused_at: app.clock.now() });
    expect(
      await app.as.member.refused('plan.replan', { product_id: (await planned()).product_id }),
    ).toMatchObject({ reason: 'switch', next: { operation: 'org.agents_resume' } });
    await settings({ agents_paused: false, agents_paused_at: null });
  });
});

describe('plan.get', () => {
  test('says why there is no plan', async () => {
    const why = async (state: string, run?: string) => {
      const { id: product_id } = await product({
        state,
      });
      if (run !== undefined) {
        await buildRun(app.build, { org_id, product_id, agent_type: 'planner', state: run });
      }
      const plan = await app.as.viewer.ok('plan.get', { product_id });
      expect(plan).toMatchObject({ plan: null, items: [], left_out: [], rests_on: [], is_paused: false });
      return [plan.no_plan, plan.planner_run?.state ?? null];
    };
    expect(await why('registered')).toEqual(['not_learned', null]);
    expect(await why('learning')).toEqual(['not_learned', null]);
    expect(await why('profile_proposed')).toEqual(['profile_waits', null]);
    expect(await why('planning', 'running')).toEqual(['planning', 'running']);
    expect(await why('planned')).toEqual(['not_started', null]);
    expect(await why('planned', 'queued')).toEqual(['planning', 'queued']);
    expect(await why('archived')).toEqual(['archived', null]);
  });

  test('summarizes researcher findings and auditor evidence without raw fix enums in planning_runs', async () => {
    const { id: product_id } = await product({ state: 'planning' });
    const auditorRun = await buildRun(app.build, {
      org_id,
      product_id,
      agent_type: 'auditor',
      state: 'done',
      started_at: app.build.at(-120_000),
      finished_at: app.build.at(-60_000),
    });
    const audit = await buildAudit(app.build, { org_id, product_id, run_id: auditorRun.id, engine: 'oss' });
    await buildAuditFinding(app.build, {
      org_id,
      product_id,
      audit_id: audit.id,
      result: 'fail',
      severity: 'high',
      check: 'topics',
      result_reason: null,
      fix: 'pull_request',
      evidence: json({ what: 'Repository topics metadata is missing.' }) as never,
      first_failed_at: app.build.at(-60_000),
    });
    const researcherRun = await buildRun(app.build, {
      org_id,
      product_id,
      agent_type: 'researcher',
      state: 'done',
      started_at: app.build.at(-120_000),
      finished_at: app.build.at(-30_000),
    });
    await buildRunContent(app.build, {
      org_id,
      run_id: researcherRun.id,
      kind: 'result',
      content: json({
        value: {
          findings: [
            { finding: 'Developers ask for Mac disk cleaners on r/macapps.' },
            { finding: 'Users want transparent dry-run previews.' },
          ],
        },
      }) as never,
    });
    const plan = await app.as.viewer.ok('plan.get', { product_id });
    const auditor = plan.planning_runs?.find((r) => r.id === auditorRun.id);
    const researcher = plan.planning_runs?.find((r) => r.id === researcherRun.id);
    expect(auditor?.highlights).toEqual(['Repository topics metadata is missing.']);
    expect(auditor?.highlights).not.toContain('pull_request');
    expect(researcher?.result_summary).toBe('2 market & channel findings');
    expect(researcher?.highlights).toEqual([
      'Developers ask for Mac disk cleaners on r/macapps.',
      'Users want transparent dry-run previews.',
    ]);
  });

  test('shows the items by surface with what they take together, and the withdrawn apart', async () => {
    const { product_id, key, item } = await planned({
      left_out: json([{ what: 'A paid listing', why: 'It costs more than it brings' }]),
    });
    const talk = await item({
      surface: 'communities',
      state: 'accepted',
      effort_minutes: 30,
      is_weekly: true,
    });
    const page = await item({ surface: 'search', effort_minutes: 60, cost_cents: 500 });
    const byHand = await item({
      surface: 'communities',
      route: 'by_hand',
      runs_how: 'by_hand',
      effort_minutes: 5,
    });
    const done = await item({ surface: 'search', state: 'done', effort_minutes: 90 });
    const gone = await item({ surface: 'search', state: 'withdrawn', effort_minutes: 900 });
    const answer = await app.as.viewer.call('plan.get', { product_id });
    expect(answer).toMatchObject({
      status: 'ok',
      show: { result: { screen: 'ProductPlan', params: { product: key } } },
      data: {
        no_plan: null,
        plan: { version: 1 },
        items: [
          { id: page.id },
          { id: done.id },
          { id: talk.id },
          { id: byHand.id, runs: { how: 'by_hand' } },
        ],
        earlier_items: [{ id: gone.id, withdrawn_reason: 'No longer worth it' }],
        counts: {
          by_state: { proposed: 2, accepted: 1, running: 0, done: 1, disputed: 0, withdrawn: 1 },
          by_surface: [
            { surface: 'search', total: 2, done: 1 },
            { surface: 'communities', total: 2, done: 0 },
          ],
        },
        totals: { weekly_minutes: 30, once_minutes: 65, by_hand_minutes: 5, cost_cents: 500 },
        left_out: [{ what: 'A paid listing' }],
      },
    });
    const some = await app.as.viewer.ok('plan.get', { product_id, states: ['proposed'], surface: 'search' });
    expect(some.items.map(({ id }) => id)).toEqual([page.id]);
    expect(some).toMatchObject({ earlier_items: [], counts: { by_state: { withdrawn: 1 } } });
  });

  test('gives each item its reason, and the strongest class of the evidence under it', async () => {
    const { product_id, item } = await planned();
    const weak = await buildKnowledgeItem(app.build, { evidence_strength: 'practitioner' });
    const strong = await buildKnowledgeItem(app.build, { evidence_strength: 'documented' });
    const evidence = (...classes: string[]) =>
      json(
        classes.map((one) => ({ what: 'It was read', class: one, date: null, url: null, record: null })),
      ) as never;
    const own = await item({
      reasoning: 'They ask there',
      evidence: evidence('counted by hand', 'Vendor published', 'measured'),
      knowledge_item_ids: [strong.id],
    });
    const byKnowledge = await item({ knowledge_item_ids: [weak.id, strong.id] });
    const none = await item({});
    const { items } = await app.as.viewer.ok('plan.get', { product_id });
    const shown = (id: string) => items.find((one) => one.id === id);
    expect(shown(own.id)).toMatchObject({ reason: 'They ask there', evidence_class: 'measured' });
    expect(shown(byKnowledge.id)).toMatchObject({ evidence_class: 'documented' });
    expect(shown(none.id)?.evidence_class).toBeNull();
  });

  test('names the knowledge behind it, and leaves its evidence to knowledge.get', async () => {
    const { product_id, item } = await planned();
    const often = await buildKnowledgeItem(app.build, {
      title: `Often ${randomUUID()}`,
    });
    const once = await buildKnowledgeItem(app.build, { title: 'Once', state: 'retired' });
    const dropped = await buildKnowledgeItem(app.build);
    await buildOrgKnowledgePref(app.build, { org_id, item_id: once.id, product_id, kind: 'veto' });
    await item({ knowledge_item_ids: [once.id, often.id] });
    const { id } = await item({ knowledge_item_ids: [often.id] });
    await item({ knowledge_item_ids: [dropped.id], state: 'withdrawn' });
    const plan = await app.as.viewer.ok('plan.get', { product_id });
    expect(plan.rests_on).toMatchObject([
      {
        id: often.id,
        items: 2,
        is_retired: false,
        is_vetoed: false,
      },
      { id: once.id, items: 1, is_retired: true, is_vetoed: true },
    ]);

    // Chapter 20 section 1: a plan holds none of the platform's own material, so no level hides a part of it.
    const shown = await app.as.viewer.ok('plan.item_get', { item_id: id });
    expect(shown.knowledge).toEqual([
      {
        id: often.id,
        title: often.title,
        surface: often.surface,
        is_retired: false,
        is_vetoed: false,
        is_stale: false,
        items: 2,
      },
    ]);
  });

  test('says when the product is paused', async () => {
    const { product_id } = await planned();
    await sql((trx) =>
      trx
        .updateTable('products')
        .set({ paused: true, paused_at: app.clock.now() })
        .where('id', '=', product_id)
        .execute(),
    );
    expect(await app.as.viewer.ok('plan.get', { product_id })).toMatchObject({ is_paused: true });
  });
});

describe('plan.item_get', () => {
  test('shows the whole decision record with the names behind its ids', async () => {
    const { product_id, key, item } = await planned();
    const audience = await buildAudience(app.build, { org_id, product_id, state: 'confirmed' });
    const campaign = await buildCampaign(app.build, {
      org_id,
      product_id,
      audience_id: audience.id,
      state: 'active',
    });
    const venue = await buildVenue(app.build, {});
    const lesson = await buildOrgLesson(app.build, { org_id, product_id });
    const fact = await buildFact(app.build, { org_id, product_id });
    await buildProductProfile(app.build, {
      org_id,
      product_id,
      questions: json([
        {
          id: 'q1',
          question: 'Does it work offline?',
          answered_at: app.clock.now().toISOString(),
          answer: 'Yes',
        },
      ]) as never,
    });
    const before = await item({ title: 'Write the page' });
    const row = await item({
      campaign_id: campaign.id,
      audience_id: audience.id,
      venue_id: venue.id,
      reasoning: 'They ask there',
      mechanism: 'Answers get clicks',
      rejected_alternatives: json([{ what: 'Ads', why: 'Too dear' }]) as never,
      evidence: json([
        { what: '12 questions a week', class: 'measured', date: '2027-01-04', url: null, record: null },
      ]) as never,
      facts_needed: json([
        { question: 'What does it cost?', fact_id: fact.id },
        { question: 'does it work offline' },
        { question: 'Who made it?' },
      ]) as never,
      lesson_ids: [lesson.id],
      after_titles: ['write the page.', 'Something else'],
      gates: json([{ gate: 'The page is up', opens: '2027-02-01' }]) as never,
      gate_state: 'blocked_until',
      blocked_until: '2027-02-01',
    });
    const task = await buildTask(app.build, { org_id, product_id, plan_item_id: row.id });
    await buildTask(app.build, { org_id, product_id, plan_item_id: row.id, state: 'done' });
    const thread = await buildChatThread(app.build, {
      org_id,
      owner_identity_id: people.lin.identityId,
      anchor_kind: 'plan_item',
      anchor_id: row.id,
      is_shared: true,
    });
    const answer = await app.as.viewer.call('plan.item_get', { item_id: row.id });
    expect(answer).toMatchObject({
      show: { result: { screen: 'ProductPlan', params: { product: key, item: row.id } } },
      data: {
        reasoning: 'They ask there',
        mechanism: 'Answers get clicks',
        rejected_alternatives: [{ what: 'Ads', why: 'Too dear' }],
        evidence: [{ what: '12 questions a week', class: 'measured', date: '2027-01-04' }],
        campaign: { id: campaign.id, name: campaign.name, state: 'active' },
        audience: { id: audience.id, state: 'confirmed' },
        venue: { id: venue.id, name: venue.name },
        facts_needed: [
          { fact_id: fact.id, state: fact.state },
          { fact_id: null, state: 'answered' },
          { fact_id: null, state: 'open' },
        ],
        lessons: [{ id: lesson.id, statement: lesson.statement, state: 'proposed' }],
        after: [
          { title: 'write the page.', item_id: before.id },
          { title: 'Something else', item_id: null },
        ],
        gates: [{ says: 'The page is up', key: 'date', state: 'blocked_until', opens_on: '2027-02-01' }],
        gate_state: 'blocked_until',
        blocked_until: '2027-02-01',
        tasks: { total: 2, open: 1, done: 1 },
        thread_id: thread.id,
        default_action: 'accept',
        waits_because: [],
        proposed: { by: null, is_persons: false },
      },
    });
    const shown = await app.as.viewer.ok('plan.item_get', { item_id: row.id });
    expect(shown.task_list.map(({ id }) => id)).toContain(task.id);
    expect(await app.as.viewer.refused('plan.item_get', { item_id: missing })).toMatchObject({
      reason: 'not_found',
    });
  });

  test('says how it runs: alone only while a standing approval of its place and campaign holds', async () => {
    const { product_id, item } = await planned();
    const venue = await buildVenue(app.build, { text_tier: 'draft_ok', verify_state: 'verified' });
    const row = await item({
      surface: 'communities',
      route: 'api',
      runs_how: 'alone',
      standing_kind: 'post_api',
      venue_id: venue.id,
    });
    const runs = async () => (await app.as.viewer.ok('plan.item_get', { item_id: row.id })).runs;
    expect(await runs()).toMatchObject({
      how: 'yes_each',
      standing_kind: 'post_api',
      standing_approval_id: null,
    });
    const scoped = (campaign: string | null) => ({ text_kinds: ['weekly_note'], campaign });
    await buildStandingApproval(app.build, {
      org_id,
      product_id,
      venue_id: venue.id,
      ...given(),
      scope: scoped(randomUUID()) as never,
    });
    expect(await runs()).toMatchObject({ how: 'yes_each' });
    const standing = await buildStandingApproval(app.build, {
      org_id,
      product_id,
      venue_id: venue.id,
      ...given(),
      scope: scoped(null) as never,
    });
    expect(await runs()).toEqual({
      how: 'alone',
      standing_kind: 'post_api',
      standing_approval_id: standing.id,
      standing_ends_at: standing.ends_at.toISOString(),
    });
    const quiet = await item({ route: null });
    expect((await app.as.viewer.ok('plan.item_get', { item_id: quiet.id })).runs.how).toBe('nothing');
    // The same standing approval lets out no text of another tier.
    const brief = await item({
      surface: 'communities',
      route: 'api',
      text_tier: 'brief_only',
      runs_how: 'alone',
      standing_kind: 'post_api',
      venue_id: venue.id,
    });
    expect((await app.as.viewer.ok('plan.item_get', { item_id: brief.id })).runs.how).toBe('yes_each');
    await buildOrgVenueOverride(app.build, { org_id, venue_id: venue.id, text_tier: 'brief_only' });
    expect(await runs()).toMatchObject({ how: 'yes_each', standing_approval_id: null });
  });

  test('is covered by a standing approval for directories in those of its kind alone', async () => {
    const { product_id, item } = await planned();
    const standing = await buildStandingApproval(app.build, {
      org_id,
      product_id,
      venue_id: null,
      kind: 'directory_form',
      ...given(),
      scope: { directory_kind: 'saas', listing_text: randomUUID() } as never,
    });
    const runs = async (directory_kind: string) => {
      const venue = await buildVenue(app.build, { directory_kind });
      const { id } = await item({
        surface: 'communities',
        route: 'browser',
        runs_how: 'alone',
        standing_kind: 'directory_form',
        venue_id: venue.id,
      });
      return (await app.as.viewer.ok('plan.item_get', { item_id: id })).runs;
    };
    expect(await runs('saas')).toMatchObject({ how: 'alone', standing_approval_id: standing.id });
    expect(await runs('ai_tools')).toMatchObject({ how: 'yes_each', standing_approval_id: null });
  });

  test('a pull request goes alone, unless somebody asked for a yes', async () => {
    const { product_id } = await planned();
    const propose = (more: Record<string, unknown> = {}) =>
      app.as.member.ok('plan.item_propose', {
        product_id,
        ...words({ surface: 'oss' as const, route: 'pull_request' as const, ...more }),
      } as never);
    const { id: item_id, runs } = await propose();
    expect(runs).toEqual({
      how: 'alone',
      standing_kind: null,
      standing_approval_id: null,
      standing_ends_at: null,
    });
    const strict = await propose({ runs_how: 'yes_each' });
    expect(strict.runs.how).toBe('yes_each');
    const again = await app.as.member.ok('plan.item_revise', { item_id: strict.id, title: 'Other words' });
    expect(again.runs.how).toBe('yes_each');
    const settings = (values: Record<string, unknown>) =>
      sql((trx) => trx.updateTable('org_settings').set(values).where('org_id', '=', org_id).execute());
    const by = { set_by: null, set_at: app.clock.now().toISOString() };
    for (const [column, key] of [
      ['breakpoints', 'pull_request'],
      ['autonomy', 'own_pull_request'],
    ] as const) {
      await settings({ [column]: json({ [key]: by }) });
      expect((await app.as.viewer.ok('plan.item_get', { item_id })).runs.how, column).toBe('yes_each');
      await settings({ [column]: json({}) });
    }
  });

  test('reads its gates each time, as those of a task', async () => {
    const { product_id } = await planned();
    const fact = await buildFact(app.build, { org_id, product_id, state: 'proposed' });
    const { id: item_id, ...made } = await app.as.member.ok('plan.item_propose', {
      product_id,
      ...words(),
      gates: [{ key: 'fact_confirmed', says: 'The price is known', record: { kind: 'fact', id: fact.id } }],
    });
    expect(made).toMatchObject({
      gate_state: 'blocked_on',
      blocked_on: 'The fact is confirmed.',
      gates: [{ key: 'fact_confirmed', state: 'blocked_on' }],
    });
    await app.as.member.ok('fact.confirm', { fact_id: fact.id });
    expect(await app.as.viewer.ok('plan.item_get', { item_id })).toMatchObject({
      gate_state: 'open',
      blocked_on: null,
      gates: [{ key: 'fact_confirmed', state: 'open', needs: null }],
    });
    const again = { product_id, ...words() };
    const open = await app.as.member.ok('plan.item_propose', {
      ...again,
      gates: [{ key: 'fact_confirmed', says: 'The price is known', record: { kind: 'fact', id: fact.id } }],
    });
    expect(open).toMatchObject({ gate_state: 'open' });
    expect(await app.find('plan_items', open.id)).toMatchObject({ gate_state: 'open', blocked_on: null });
    // Nobody can read the age of an account that the item does not name.
    expect(
      await app.as.member.ok('plan.item_propose', {
        product_id,
        ...words(),
        gates: [{ key: 'account_age', says: 'The account is a week old', value: '7' }],
      }),
    ).toMatchObject({ gate_state: 'unknown', gates: [{ needs: 'The task names no account.' }] });
    const theirs = await buildFact(app.build, { org_id, product_id: (await product()).id });
    expect(
      await app.as.member.refused('plan.item_propose', {
        product_id,
        ...words(),
        gates: [{ key: 'fact_confirmed', says: 'Theirs', record: { kind: 'fact', id: theirs.id } }],
      }),
    ).toMatchObject({ reason: 'not_found' });
  });

  test('says why it waits, and who took it back', async () => {
    const { product_id, item } = await planned();
    const because = async (more: Record<string, unknown>) => {
      const { id } = await item({ default_action: 'wait', ...more });
      return (await app.as.viewer.ok('plan.item_get', { item_id: id })).waits_because;
    };
    expect(await because({ needs_new_connection: true })).toEqual(['new_connection']);
    expect(await because({ is_within_budget: false })).toEqual(['over_budget']);
    expect(await because({})).toEqual(['answered']);
    const taken = await item({ state: 'accepted', defaulted_at: app.build.at() });
    expect(await app.as.viewer.ok('plan.item_get', { item_id: taken.id })).toMatchObject({
      default_action: null,
      answer_by: null,
      can_undo: true,
      accepted: { by: null },
    });
    await spend(1, product_id);
    expect(await because({ cost_cents: 100 })).toEqual(['over_budget']);
  });

  test('a platform agent sees the items of its own product alone', async () => {
    const mine = await planned();
    const other = await planned();
    const { id } = await mine.item();
    const { id: theirs } = await other.item();
    const agent = app.platformAgent('supervisor', { productId: mine.product_id });
    expect((await agent.ok('plan.item_get', { item_id: id })).id).toBe(id);
    expect(await agent.refused('plan.item_get', { item_id: theirs })).toMatchObject({ reason: 'scope' });
  });
});

describe('plan.item_propose', () => {
  test('a person starts the plan with an item of their own, and the product stays where it is', async () => {
    const { id: product_id, key } = await product({ state: 'planning' });
    const answer = await app.as.member.call('plan.item_propose', {
      product_id,
      ...words({ title: 'Ask us' }),
    });
    expect(answer).toMatchObject({
      status: 'ok',
      show: { result: { screen: 'ProductPlan', params: { product: key } } },
      data: {
        title: 'Ask us',
        state: 'proposed',
        default_action: 'accept',
        answer_by: new Date(app.clock.now().getTime() + 24 * hour).toISOString(),
        gate_state: 'open',
        runs: { how: 'nothing' },
        proposed: { by: { name: 'Lin Wei' }, is_persons: true, run_id: null },
      },
    });
    const plan = await app.as.viewer.ok('plan.get', { product_id });
    expect(plan).toMatchObject({
      product_state: 'planning',
      plan: {
        version: 1,
        change_summary: '1 item proposed',
        changes: [{ title: 'Ask us', change: 'proposed' }],
        made: { by: { name: 'Lin Wei' }, run_id: null },
      },
    });
    const event = (await app.events()).findLast(({ name }) => name === 'plan_item.proposed');
    expect(event).toMatchObject({ record_kind: 'plan_item', product_id, state_after: 'proposed' });
  });

  test("the Planner's items make one version of the plan and end the planning", async () => {
    const { id: product_id } = await product({ state: 'planning' });
    const run = await buildRun(app.build, { org_id, product_id, agent_type: 'planner', state: 'running' });
    const planner = app.platformAgent('supervisor', { productId: product_id });
    const venue = await buildVenue(app.build, {});
    const knowledge = await buildKnowledgeItem(app.build, {
      key: `k.${randomUUID()}`,
      phase: 'weekly',
      version: 3,
    });
    const first = await planner.ok('plan.item_propose', {
      product_id,
      ...words({ title: 'Weekly note' }),
      run_id: run.id,
      venue_id: venue.id,
      route: 'api',
      text_tier: 'draft_ok',
      standing_kind: 'post_api',
      knowledge_item_ids: [knowledge.id, knowledge.id],
      gates: [{ gate: 'The page is up', opens: '2027-02-01' }],
      after: ['Write the page'],
      left_out: [{ what: 'A video', why: 'Nobody here makes one' }],
    });
    expect(first).toMatchObject({
      is_weekly: true,
      knowledge_item_ids: [knowledge.id],
      gate_state: 'blocked_until',
      blocked_until: '2027-02-01',
      runs: { how: 'yes_each', standing_kind: 'post_api' },
      proposed: { by: { name: 'The planner' }, is_persons: false, run_id: run.id },
    });
    expect(await app.find('plan_items', first.id)).toMatchObject({
      playbook_key: knowledge.key,
      playbook_row_version: 3,
      runs_how: 'alone',
    });
    expect(await app.find('products', product_id)).toMatchObject({ state: 'plan_proposed' });
    await planner.ok('plan.item_propose', {
      product_id,
      ...words({ title: 'Write the page' }),
      run_id: run.id,
    });
    const plan = await app.as.viewer.ok('plan.get', { product_id });
    expect(plan).toMatchObject({
      plan: { version: 1, change_summary: '2 items proposed', made: { by: { name: 'The planner' } } },
      left_out: [{ what: 'A video' }],
    });
    expect(
      (await app.events()).filter(
        (one) => one.name === 'product.plan_proposed' && one.product_id === product_id,
      ),
    ).toHaveLength(1);
  });

  test('works out the gates, the standing kind and what the budget says', async () => {
    const { id: product_id } = await product({ state: 'planned' });
    const propose = (more: Record<string, unknown>) =>
      app.as.member.ok('plan.item_propose', { product_id, ...words(more) } as never);
    const says = [{ gate: 'We know enough', opens: '' }];
    expect(await propose({ gates: says })).toMatchObject({
      gate_state: 'unknown',
      gates: [{ key: 'person' }],
    });
    expect(
      await propose({ gates: [...says, { gate: 'The demo is there', opens: 'You record it' }] }),
    ).toMatchObject({ gate_state: 'blocked_on', blocked_on: 'You record it' });
    expect(await propose({ gates: [{ gate: 'New year', opens: '2027-01-01' }] })).toMatchObject({
      gate_state: 'open',
      gates: [{ state: 'open' }],
    });
    expect(
      await propose({
        gates: [
          { key: 'date', says: 'A', opens_on: '2027-02-01' },
          { key: 'date', says: 'B', opens_on: '2027-03-01' },
        ],
      }),
    ).toMatchObject({ gate_state: 'blocked_until', blocked_until: '2027-03-01' });
    const directory = await buildVenue(app.build, { directory_kind: 'saas' });
    const kinds = [
      [{ surface: 'stores', route: 'browser' }, 'listing_change'],
      // A listing and an answer to a review leave by one route, and so do a post and a reply.
      [{ surface: 'stores', route: 'api' }, null],
      [{ surface: 'communities', route: 'api', text_tier: 'draft_ok' }, null],
      [
        { surface: 'communities', route: 'api', text_tier: 'draft_ok', standing_kind: 'reply_api' },
        'reply_api',
      ],
      [{ surface: 'stores', route: 'api', standing_kind: 'review_reply' }, 'review_reply'],
      [{ surface: 'communities', route: 'browser', text_tier: 'draft_ok' }, 'browser_post'],
      [{ surface: 'communities', route: 'browser', venue_id: directory.id }, 'directory_form'],
      [{ surface: 'outreach', route: 'api', text_tier: 'draft_ok' }, 'email_first'],
      [{ surface: 'communities', route: 'api', text_tier: 'assisted_draft' }, null],
    ] as const;
    for (const [more, kind] of kinds) {
      expect((await propose(more)).runs, JSON.stringify(more)).toMatchObject({
        how: 'yes_each',
        standing_kind: kind,
      });
    }
    for (const more of [
      { surface: 'communities', route: 'api', text_tier: 'assisted_draft', standing_kind: 'post_api' },
      { surface: 'communities', route: 'browser', text_tier: 'draft_ok', standing_kind: 'post_api' },
      { surface: 'stores', route: 'api', text_tier: 'draft_ok', standing_kind: 'post_api' },
      { surface: 'communities', route: 'api', standing_kind: 'review_reply' },
      {
        surface: 'communities',
        route: 'browser',
        standing_kind: 'directory_form',
        venue_id: (await buildVenue(app.build)).id,
      },
    ]) {
      expect(
        await app.as.member.refused('plan.item_propose', { product_id, ...words(more as never) }),
        JSON.stringify(more),
      ).toMatchObject({ reason: 'invalid', field: 'standing_kind' });
    }
    expect((await propose({ surface: 'stores', route: 'api', runs_how: 'by_hand' })).runs.how).toBe(
      'by_hand',
    );
    await spend(10_000_000, product_id);
    expect(await propose({ cost_cents: 500 })).toMatchObject({
      is_within_budget: true,
      default_action: 'accept',
    });
    expect(await propose({ cost_cents: 1500 })).toMatchObject({
      is_within_budget: false,
      default_action: 'wait',
      waits_because: ['over_budget'],
    });
    expect(await propose({ needs_new_connection: true })).toMatchObject({
      default_action: 'wait',
      waits_because: ['new_connection'],
    });
  });

  test('takes the audience of its campaign, and no other', async () => {
    const { id: product_id } = await product({ state: 'planned' });
    const audience = await buildAudience(app.build, { org_id, product_id });
    const second = await buildAudience(app.build, { org_id, product_id });
    const campaign = await buildCampaign(app.build, { org_id, product_id, audience_id: audience.id });
    const given = { product_id, ...words(), campaign_id: campaign.id };
    expect(
      await app.as.member.refused('plan.item_propose', { ...given, audience_id: second.id }),
    ).toMatchObject({
      reason: 'invalid',
    });
    expect(await app.as.member.ok('plan.item_propose', given)).toMatchObject({
      audience: { id: audience.id },
    });
    const ended = await buildCampaign(app.build, {
      org_id,
      product_id,
      audience_id: second.id,
      state: 'finished',
    });
    expect(
      await app.as.member.refused('plan.item_propose', { product_id, ...words(), campaign_id: ended.id }),
    ).toMatchObject(refusedAs('finished'));
  });

  test('the same words again are the same item, and are no new one after a dispute', async () => {
    const { product_id, item } = await planned();
    const open = await item({ title: 'Answer the forum', detail: 'Each week.' });
    const same = { product_id, ...words({ title: 'answer  the Forum!', detail: 'each week' }) };
    const before = (await app.events()).length;
    expect((await app.as.member.ok('plan.item_propose', same)).id).toBe(open.id);
    expect((await app.events()).length).toBe(before);

    const disputed = await item({ title: 'Buy ads', detail: 'Now.', state: 'disputed' });
    const ads = { product_id, ...words({ title: 'Buy ads', detail: 'Now.' }) };
    expect(await app.as.member.refused('plan.item_propose', ads)).toMatchObject(
      refusedAs('disputed', 'plan.item_revise'),
    );
    expect((await app.as.member.ok('plan.item_propose', { ...ads, detail: 'In May.' })).id).not.toBe(
      disputed.id,
    );
    const calls = { title: 'Cold calls', detail: 'Now.' };
    const nowhere = { venue_id: null, audience_id: null, campaign_id: null, route: null };
    await item({
      ...calls,
      state: 'withdrawn',
      disputed_at: app.build.at(),
      dispute_reason: 'Never',
      disputed_words: json([{ ...calls, ...nowhere }]),
    });
    expect(
      await app.as.member.refused('plan.item_propose', {
        product_id,
        ...words({ title: 'Cold calls', detail: 'Now.' }),
      }),
    ).toMatchObject(refusedAs('withdrawn'));
    await item({ title: 'Old one', detail: 'Now.', state: 'withdrawn' });
    expect(
      await app.as.member.ok('plan.item_propose', {
        product_id,
        ...words({ title: 'Old one', detail: 'Now.' }),
      }),
    ).toMatchObject({ state: 'proposed' });
  });

  test('what a person disputed is not proposed again after the item was changed', async () => {
    const { id: item_id, product_id, title, detail } = await supervised({ detail: 'Buy ads now.' });
    const agent = app.platformAgent('supervisor', { productId: product_id });
    await app.as.member.ok('plan.item_dispute', { item_id, reason: 'No ads' });
    await agent.ok('plan.item_revise', { item_id, title: 'Write for them', detail: 'A guide.' });
    const old = { product_id, ...words({ title, detail }) };
    const refusal = { reason: 'state', next: { text: expect.stringContaining('No ads') } };
    expect(await agent.refused('plan.item_propose', old)).toMatchObject(refusal);
    expect(await agent.refused('plan.item_revise', { item_id, title, detail })).toMatchObject({
      ...refusal,
      next: { ...refusal.next, operation: 'plan.item_withdraw' },
    });
    // Another place is another item.
    const venue = await buildVenue(app.build);
    expect((await agent.ok('plan.item_propose', { ...old, venue_id: venue.id })).id).not.toBe(item_id);

    // One that is taken after all as it stands is no longer refused.
    const taken = await supervised({ detail: 'Now.' });
    await app.as.member.ok('plan.item_dispute', { item_id: taken.id, reason: 'Hm' });
    await app.as.member.ok('plan.item_accept', { item_id: taken.id });
    await app.as.member.ok('plan.item_withdraw', { item_id: taken.id, reason: 'Not this year' });
    await app.as.member.ok('plan.item_propose', {
      product_id: taken.product_id,
      ...words({ title: taken.title, detail: 'Now.' }),
    });
  });

  test('the same words for another place are another item, and what the run left out is kept', async () => {
    const { id: product_id } = await product({ state: 'planning' });
    const [here, there] = [await buildVenue(app.build), await buildVenue(app.build)];
    const run = await buildRun(app.build, { org_id, product_id, agent_type: 'planner', state: 'running' });
    const planner = app.platformAgent('supervisor', { productId: product_id });
    const note = words({ title: 'A weekly note' });
    const first = await app.as.member.ok('plan.item_propose', { product_id, ...note, venue_id: here.id });
    const second = await app.as.member.ok('plan.item_propose', { product_id, ...note, venue_id: there.id });
    expect(second.id).not.toBe(first.id);
    const left_out = [{ what: 'A video', why: 'Nobody here makes one' }];
    const same = await planner.ok('plan.item_propose', {
      product_id,
      ...note,
      venue_id: here.id,
      run_id: run.id,
      left_out,
    });
    expect(same.id).toBe(first.id);
    expect(await app.as.viewer.ok('plan.get', { product_id })).toMatchObject({
      product_state: 'plan_proposed',
      left_out,
    });
  });

  test('takes a proposed tactic off the list of those left out', async () => {
    const { product_id } = await planned({
      left_out: json([
        { what: 'A video', why: 'Dear' },
        { what: 'Ads', why: 'Dear' },
      ]),
    });
    await app.as.member.ok('plan.item_propose', { product_id, ...words({ title: 'a video' }) });
    expect((await app.as.viewer.ok('plan.get', { product_id })).left_out).toEqual([
      { what: 'Ads', why: 'Dear' },
    ]);
  });

  test('refuses what it may not rest on, and records of another product', async () => {
    const { id: product_id } = await product({ state: 'planned' });
    const { id: other } = await product();
    const refused = (more: Record<string, unknown>) =>
      app.as.member.refused('plan.item_propose', { product_id, ...words(), ...more } as never);
    const vetoed = await buildKnowledgeItem(app.build);
    await buildOrgKnowledgePref(app.build, { org_id, item_id: vetoed.id, product_id, kind: 'veto' });
    expect(await refused({ knowledge_item_ids: [vetoed.id] })).toMatchObject(
      refusedAs('vetoed', 'knowledge.clear'),
    );
    // The veto was for the other product alone.
    expect(
      await app.as.member.ok('plan.item_propose', {
        product_id: other,
        ...words(),
        knowledge_item_ids: [vetoed.id],
      }),
    ).toMatchObject({ knowledge_item_ids: [vetoed.id] });
    const everywhere = await buildKnowledgeItem(app.build);
    await buildOrgKnowledgePref(app.build, { org_id, item_id: everywhere.id, kind: 'veto' });
    expect(await refused({ knowledge_item_ids: [everywhere.id] })).toMatchObject(refusedAs('vetoed'));
    const retired = await buildKnowledgeItem(app.build, { state: 'retired' });
    expect(await refused({ knowledge_item_ids: [retired.id] })).toMatchObject(refusedAs('retired'));

    const audience = await buildAudience(app.build, { org_id, product_id: other });
    const campaign = await buildCampaign(app.build, { org_id, product_id: other, audience_id: audience.id });
    const lesson = await buildOrgLesson(app.build, { org_id, product_id: other });
    const fact = await buildFact(app.build, { org_id, product_id: other });
    for (const more of [
      { audience_id: audience.id },
      { campaign_id: campaign.id },
      { lesson_ids: [lesson.id] },
      { facts_needed: [{ question: 'What?', fact_id: fact.id }] },
      { knowledge_item_ids: [missing] },
      { venue_id: missing },
    ]) {
      expect(await refused(more), JSON.stringify(more)).toMatchObject({ reason: 'not_found' });
    }
    // What the evidence and the gates name is held to the same: another product, another customer, no record.
    const theirs = await buildFact(app.build, { org_id: tidewater.id });
    const { id: item_id } = await app.as.member.ok('plan.item_propose', { product_id, ...words() });
    const inEvidence = (id: string) => ({
      evidence: [{ what: 'It is said', class: 'measured', record: { kind: 'fact', id } }],
    });
    const inGate = (id: string) => ({
      gates: [{ key: 'date', says: 'A day', opens_on: '2027-02-01', record: { kind: 'fact', id } }],
    });
    for (const id of [fact.id, theirs.id, missing]) {
      for (const more of [inEvidence(id), inGate(id)]) {
        expect(await refused(more), JSON.stringify(more)).toMatchObject({ reason: 'not_found' });
        expect(
          await app.as.member.refused('plan.item_revise', { item_id, ...more } as never),
          JSON.stringify(more),
        ).toMatchObject({ reason: 'not_found' });
      }
    }
    const mine = await buildFact(app.build, { org_id, product_id });
    await app.as.member.ok('plan.item_revise', {
      item_id,
      ...inEvidence(mine.id),
      ...inGate(mine.id),
    } as never);
    expect(await refused({ run_id: missing })).toMatchObject({ reason: 'invalid' });
    expect(await refused({ gates: [{ key: 'date', says: 'A day' }] })).toMatchObject({ reason: 'invalid' });
    expect(await refused({ standing_kind: 'post_api', route: 'by_hand' })).toMatchObject({
      reason: 'invalid',
    });
    const agent = app.platformAgent('supervisor', { productId: product_id });
    const foreign = await buildRun(app.build, { org_id, product_id: other });
    expect(
      await agent.refused('plan.item_propose', { product_id, ...words(), run_id: foreign.id }),
    ).toMatchObject({ reason: 'not_found' });
    const { id: archived } = await product({ state: 'archived' });
    expect(
      await app.as.member.refused('plan.item_propose', { product_id: archived, ...words() }),
    ).toMatchObject({
      reason: 'state',
      next: { operation: 'product.restore' },
    });
  });

  test('resolves an auditor run id named as an audit in evidence while refusing unknown ids for members', async () => {
    const { id: product_id } = await product({ state: 'planning' });
    const auditorRun = await buildRun(app.build, {
      org_id,
      product_id,
      agent_type: 'auditor',
      state: 'done',
    });
    const audit = await buildAudit(app.build, { org_id, product_id, run_id: auditorRun.id, engine: 'oss' });
    const proposed = await app.as.member.ok('plan.item_propose', {
      product_id,
      ...words({
        evidence: [
          {
            what: 'Repository audit found missing topics',
            class: 'documented',
            record: { kind: 'audit', id: auditorRun.id },
          },
        ],
      }),
    });
    const shown = await app.as.viewer.ok('plan.item_get', { item_id: proposed.id });
    expect(shown.evidence[0]?.record).toEqual({ kind: 'audit', id: audit.id });
    expect(
      await app.as.member.refused('plan.item_propose', {
        product_id,
        ...words({
          title: 'Unknown audit evidence',
          evidence: [
            {
              what: 'Missing audit',
              class: 'documented',
              record: { kind: 'audit', id: missing },
            },
          ],
        }),
      }),
    ).toMatchObject({ reason: 'not_found' });
  });

  test('normalizes browser directory_form surface from oss to answers for assistant directories when proposed by an agent', async () => {
    const { id: product_id } = await product({ state: 'planning' });
    const registry = await buildVenue(app.build, {
      post_route: 'browser',
      reply_route: 'none',
      text_tier: 'draft_ok',
      directory_kind: 'assistant_directory',
    });
    const agent = app.platformAgent('supervisor', { productId: product_id });
    const proposed = await agent.ok('plan.item_propose', {
      product_id,
      ...words({
        title: 'List MCP server in registry',
        surface: 'oss',
        venue_id: registry.id,
        route: 'browser',
        text_tier: 'draft_ok',
        standing_kind: 'directory_form',
      }),
    });
    const shown = await app.as.viewer.ok('plan.item_get', { item_id: proposed.id });
    expect(shown).toMatchObject({
      surface: 'answers',
      runs: { how: 'yes_each', standing_kind: 'directory_form' },
    });
    expect(await app.find('plan_items', proposed.id)).toMatchObject({
      surface: 'answers',
      standing_kind: 'directory_form',
      runs_how: 'alone',
    });
    expect(
      await app.as.member.refused('plan.item_propose', {
        product_id,
        ...words({
          title: 'Member invalid directory surface',
          surface: 'oss',
          venue_id: registry.id,
          route: 'browser',
          text_tier: 'draft_ok',
          standing_kind: 'directory_form',
        }),
      }),
    ).toMatchObject({ reason: 'invalid' });
  });

  test('spaces changes to the same page or listing 28 days apart against active items and recent revisions', async () => {
    const { product_id, item } = await planned();
    const pageUrl = 'https://swap.example/pricing';
    const existing = await item({
      title: 'Refresh pricing',
      surface: 'search',
      state: 'accepted',
      accepted_at: app.clock.now(),
      evidence: json([{ what: 'Audit finding', class: 'measured', date: null, url: pageUrl, record: null }]),
    });
    expect(
      await app.as.member.refused('plan.item_propose', {
        product_id,
        ...words({
          title: 'Rewrite pricing section',
          surface: 'search',
          evidence: [{ what: 'Follow-up', class: 'measured', url: `${pageUrl}/` }],
        }),
      }),
    ).toMatchObject({
      reason: 'state',
      next: { text: expect.stringContaining('28-day window'), operation: 'plan.item_get' },
    });
    await sql((trx) =>
      trx
        .updateTable('plan_items')
        .set({ accepted_at: new Date(app.clock.now().getTime() - 29 * 24 * hour) })
        .where('id', '=', existing.id)
        .execute(),
    );
    expect(
      (
        await app.as.member.ok('plan.item_propose', {
          product_id,
          ...words({
            title: 'Rewrite pricing section',
            surface: 'search',
            evidence: [{ what: 'Follow-up', class: 'measured', url: `${pageUrl}/` }],
          }),
        })
      ).state,
    ).toBe('proposed');

    const audience = await buildAudience(app.build, { org_id, product_id, state: 'confirmed' });
    const campaign = await buildCampaign(app.build, {
      org_id,
      product_id,
      audience_id: audience.id,
      state: 'active',
    });
    await sql((trx) =>
      trx
        .insertInto('revisions')
        .values({
          org_id,
          product_id,
          campaign_id: campaign.id,
          subject: 'https://swap.example/docs',
          diff: json({ added: [], removed: [], changed: [] }),
          reasoning: 'Test',
          expected_effect: 'Test',
          insight_ids: [crypto.randomUUID()],
          answer_by: app.clock.now(),
          default_action: 'wait',
          state: 'applied',
          applied_at: app.clock.now(),
        })
        .execute(),
    );
    expect(
      await app.as.member.refused('plan.item_propose', {
        product_id,
        ...words({
          title: 'Refresh docs page',
          surface: 'search',
          evidence: [{ what: 'Recent revision', class: 'measured', url: 'https://swap.example/docs' }],
        }),
      }),
    ).toMatchObject({
      reason: 'state',
      next: { text: expect.stringContaining('28 days apart'), operation: 'revision.get' },
    });

    // A `done` plan item inside the 28-day window also blocks a second change to the same page.
    const donePageUrl = 'https://swap.example/features';
    await item({
      title: 'Initial features update',
      surface: 'search',
      state: 'done',
      done_at: app.clock.now(),
      evidence: json([
        { what: 'Audit finding', class: 'measured', date: null, url: donePageUrl, record: null },
      ]),
    });
    expect(
      await app.as.member.refused('plan.item_propose', {
        product_id,
        ...words({
          title: 'Second features update',
          surface: 'search',
          evidence: [{ what: 'Follow-up', class: 'measured', url: donePageUrl }],
        }),
      }),
    ).toMatchObject({
      reason: 'state',
      next: { text: expect.stringContaining('28-day window'), operation: 'plan.item_get' },
    });
  });

  test('counts existing comparison site_pages against the 5-page cap without blocking refresh titles', async () => {
    const { product_id } = await planned();
    for (let i = 0; i < 5; i += 1) {
      await buildSitePage(app.build, {
        org_id,
        product_id,
        url: `https://cap.example/vs-${i}`,
        kind: 'comparison',
      });
    }
    const comparisonItem = await buildKnowledgeItem(app.build, {
      key: `search.comparison_page`,
      surface: 'search',
      product_types: [],
    }).catch(() =>
      app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
        trx
          .selectFrom('knowledge_items')
          .selectAll()
          .where('key', '=', 'search.comparison_page')
          .executeTakeFirstOrThrow(),
      ),
    );
    expect(
      await app.as.member.refused('plan.item_propose', {
        product_id,
        ...words({
          title: 'New rival page',
          surface: 'search',
          knowledge_item_ids: [comparisonItem.id],
        }),
      }),
    ).toMatchObject({ reason: 'limit' });
    // A refresh item whose title mentions 'comparison' must NOT be blocked by the cap.
    const refreshItem = await buildKnowledgeItem(app.build, {
      key: `search.page_refresh`,
      surface: 'search',
      product_types: [],
    }).catch(() =>
      app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
        trx
          .selectFrom('knowledge_items')
          .selectAll()
          .where('key', '=', 'search.page_refresh')
          .executeTakeFirstOrThrow(),
      ),
    );
    expect(
      (
        await app.as.member.ok('plan.item_propose', {
          product_id,
          ...words({
            title: 'Refresh comparison page',
            surface: 'search',
            knowledge_item_ids: [refreshItem.id],
          }),
        })
      ).state,
    ).toBe('proposed');
  });
});

describe('plan.item_revise', () => {
  test('changes a disputed item, which then waits anew and keeps the reason', async () => {
    const { item, product_id } = await planned();
    const row = await item({
      state: 'disputed',
      default_action: 'wait',
      dispute_reason: 'Not in January',
      accepted_at: app.build.at(),
      title: 'Post the news',
    });
    expect(
      await app.as.member.refused('plan.item_revise', { item_id: row.id, title: 'Post the news' }),
    ).toMatchObject(refusedAs('disputed'));
    const revised = await app.as.member.ok('plan.item_revise', { item_id: row.id, detail: 'In February.' });
    expect(revised).toMatchObject({
      state: 'proposed',
      detail: 'In February.',
      title: 'Post the news',
      default_action: 'wait',
      waits_because: ['answered'],
      dispute_reason: 'Not in January',
      accepted: null,
    });
    expect((await app.events()).findLast(({ record_id }) => record_id === row.id)).toMatchObject({
      name: 'plan_item.revised',
      state_before: 'disputed',
      state_after: 'proposed',
    });
    expect((await app.audit('plan.item_revise')).at(-1)?.details).toMatchObject({ changed: ['detail'] });
    expect((await app.as.viewer.ok('plan.get', { product_id })).plan).toMatchObject({
      changes: [{ item_id: row.id, change: 'revised' }],
    });
  });

  test('keeps a proposed item proposed, and leaves the answer of a person who took the default back', async () => {
    const { item } = await planned();
    const row = await item({ needs_new_connection: true, default_action: 'wait' });
    expect(
      await app.as.member.ok('plan.item_revise', { item_id: row.id, needs_new_connection: false }),
    ).toMatchObject({
      state: 'proposed',
      default_action: 'accept',
    });
    const undone = await item({ default_action: 'wait' });
    const of = { org_id, record_kind: 'plan_item', record_id: undone.id };
    await buildEvent(app.build, { ...of, name: 'decision.undone' });
    expect(await app.as.member.ok('plan.item_revise', { item_id: undone.id, title: 'Again' })).toMatchObject({
      default_action: 'wait',
      waits_because: ['answered'],
    });
  });

  test('one that was undone and then disputed is not decided without the person after a change', async () => {
    const { id: item_id, product_id } = await supervised();
    await app.clock.advance(25 * hour);
    await app.job('decision.default').ok('plan.item_accept', { id: item_id });
    await app.as.member.ok('decision.undo', { record_kind: 'plan_item', record_id: item_id });
    await app.as.member.ok('plan.item_dispute', { item_id, reason: 'Not there' });
    const agent = app.platformAgent('supervisor', { productId: product_id });
    for (const title of ['Another one', 'And another']) {
      expect(await agent.ok('plan.item_revise', { item_id, title })).toMatchObject({
        state: 'proposed',
        default_action: 'wait',
        waits_because: ['answered'],
      });
    }
  });

  test('changes what follows from a field with the field, and empties what is given as null', async () => {
    const { item } = await planned();
    const { id } = await item({
      surface: 'communities',
      route: 'api',
      text_tier: 'draft_ok',
      runs_how: 'alone',
      standing_kind: 'post_api',
      risk: 'Some',
      cost_cents: 100,
    });
    expect(
      await app.as.member.ok('plan.item_revise', {
        item_id: id,
        runs_how: 'yes_each',
        risk: null,
        cost_cents: null,
      }),
    ).toMatchObject({ risk: null, cost_cents: null });
    expect(await app.find('plan_items', id)).toMatchObject({
      runs_how: 'yes_each',
      standing_kind: 'post_api',
    });
    await app.as.member.ok('plan.item_revise', { item_id: id, title: 'Words alone' });
    expect(await app.find('plan_items', id)).toMatchObject({ runs_how: 'yes_each' });
    await app.as.member.ok('plan.item_revise', { item_id: id, route: 'by_hand' });
    expect(await app.find('plan_items', id)).toMatchObject({ runs_how: 'by_hand', standing_kind: null });
  });

  test('is refused for an item that was decided, and across products', async () => {
    const { item } = await planned();
    for (const [state, operation] of [
      ['accepted', 'plan.item_dispute'],
      ['running', 'plan.item_dispute'],
      ['done', 'plan.item_propose'],
      ['withdrawn', 'plan.item_propose'],
    ] as const) {
      const { id } = await item({ state });
      expect(
        await app.as.member.refused('plan.item_revise', { item_id: id, title: 'New' }),
        state,
      ).toMatchObject(refusedAs(state, operation));
    }
    const { id } = await item();
    const agent = app.platformAgent('supervisor', { productId: (await product()).id });
    expect(await agent.refused('plan.item_revise', { item_id: id, title: 'New' })).toMatchObject({
      reason: 'scope',
    });
  });
});

describe('plan.version_list', () => {
  test('keeps what each version changed: one for each run, and one for a person in a day', async () => {
    const { id: product_id } = await product({ state: 'planning' });
    const run = await buildRun(app.build, { org_id, product_id, agent_type: 'planner', state: 'running' });
    const planner = app.platformAgent('supervisor', { productId: product_id });
    const a = await planner.ok('plan.item_propose', { product_id, ...words({ title: 'A' }), run_id: run.id });
    await planner.ok('plan.item_revise', { item_id: a.id, title: 'A2', run_id: run.id });
    expect(await app.as.viewer.ok('plan.version_list', { product_id })).toEqual({
      items: [],
      next_cursor: null,
    });
    await app.as.member.ok('plan.item_propose', { product_id, ...words({ title: 'B' }) });
    await app.as.member.ok('plan.item_revise', { item_id: a.id, title: 'A3' });
    await app.as.admin.ok('plan.item_revise', { item_id: a.id, title: 'A4' });
    await app.clock.advance(25 * hour);
    await app.as.admin.ok('plan.item_revise', { item_id: a.id, title: 'A5' });
    expect((await app.as.viewer.ok('plan.get', { product_id })).plan).toMatchObject({ version: 4 });
    const page = await app.as.viewer.ok('plan.version_list', { product_id, limit: 2 });
    expect(page.items).toMatchObject([
      { version: 3, change_summary: '1 item revised', changes: [{ title: 'A4', change: 'revised' }] },
      {
        version: 2,
        change_summary: '1 item proposed, 1 revised',
        changes: [
          { title: 'B', change: 'proposed' },
          { title: 'A3', change: 'revised' },
        ],
        made: { by: { name: 'Lin Wei' }, run_id: null },
      },
    ]);
    const rest = await app.as.viewer.ok('plan.version_list', { product_id, cursor: page.next_cursor ?? '' });
    expect(rest).toMatchObject({
      items: [
        {
          version: 1,
          change_summary: '1 item proposed',
          // A new item that the same run changed is still new.
          changes: [{ item_id: a.id, title: 'A2', change: 'proposed' }],
          made: { by: { name: 'The planner' }, run_id: run.id },
        },
      ],
      next_cursor: null,
    });
  });

  test('is empty without a plan', async () => {
    const { id: product_id } = await product();
    expect((await app.as.viewer.ok('plan.version_list', { product_id })).items).toEqual([]);
  });
});

describe('plan.item_accept', () => {
  test('is a yes, and the first one of a product ends its onboarding', async () => {
    const { product_id, item } = await planned();
    await sql((trx) =>
      trx.updateTable('products').set({ state: 'plan_proposed' }).where('id', '=', product_id).execute(),
    );
    const first = await item();
    const second = await item();
    expect(await app.as.member.ok('plan.item_accept', { item_id: first.id })).toMatchObject({
      state: 'accepted',
      accepted: { by: { name: 'Lin Wei' } },
    });
    expect(await app.find('products', product_id)).toMatchObject({ state: 'planned' });
    expect(await eventsOf(product_id)).toEqual(['product.planned']);
    await app.as.member.ok('plan.item_accept', { item_id: second.id });
    expect(await eventsOf(product_id)).toEqual(['product.planned']);
    expect(await eventsOf(first.id)).toEqual(['plan_item.accepted']);
    expect(await app.as.member.refused('plan.item_accept', { item_id: first.id })).toMatchObject(
      refusedAs('accepted', 'plan.item_get'),
    );
  });

  test('is given by default by the job, which names it by its id', async () => {
    const { product_id, item } = await planned();
    const { id } = await item();
    const waiting = await item({ default_action: 'wait' });
    const job = app.job('decision.default');
    expect(await job.refused('plan.item_accept', { id })).toMatchObject(refusedAs('proposed'));
    await app.clock.advance(25 * hour);
    expect(await job.ok('plan.item_accept', { id })).toMatchObject({ state: 'accepted', product_id });
    expect(await app.find('plan_items', id)).toMatchObject({ accepted_by: null });
    expect((await job.call('plan.item_accept', { id: waiting.id })).status).toBe('refused');
    expect(await app.as.member.refused('plan.item_accept', {})).toMatchObject({ reason: 'invalid' });
    expect(await app.as.member.refused('plan.item_accept', { id, item_id: id })).toMatchObject({
      reason: 'invalid',
    });
  });

  test('takes a disputed item after all, and lets go what the dispute held', async () => {
    const item = await supervised({ state: 'running' });
    const task = await taskOf(item);
    const other = await taskOf(item, { state: 'held', held_reason: 'A gate is closed' });
    await app.as.member.ok('plan.item_dispute', { item_id: item.id, reason: 'Not there' });
    expect(await app.as.member.ok('plan.item_accept', { item_id: item.id })).toMatchObject({
      state: 'running',
      dispute_reason: 'Not there',
    });
    expect(await app.find('tasks', task.id)).toMatchObject({ state: 'scheduled', held_reason: null });
    expect(await app.find('tasks', other.id)).toMatchObject({ held_reason: 'A gate is closed' });
    expect(await eventsOf(task.id)).toEqual(['task.held', 'task.released']);
    expect(await eventsOf(item.id)).toEqual([
      'plan_item.disputed',
      'plan_item.accepted',
      'plan_item.started',
    ]);
  });

  test('is the yes of the person where the default was disputed, and has no undo', async () => {
    const { id: item_id } = await supervised();
    await app.clock.advance(25 * hour);
    await app.job('decision.default').ok('plan.item_accept', { id: item_id });
    expect((await app.as.viewer.ok('plan.item_get', { item_id })).can_undo).toBe(true);
    await app.as.member.ok('plan.item_dispute', { item_id, reason: 'Not there' });
    expect(await app.as.member.ok('plan.item_accept', { item_id })).toMatchObject({
      defaulted_at: null,
      can_undo: false,
      accepted: { by: { name: 'Lin Wei' } },
    });
    expect(
      await app.as.member.refused('decision.undo', { record_kind: 'plan_item', record_id: item_id }),
    ).toMatchObject({ reason: 'state' });
  });

  test('is refused for an item whose campaign ended', async () => {
    const { product_id, item } = await planned();
    const audience = await buildAudience(app.build, { org_id, product_id });
    const campaign = await buildCampaign(app.build, {
      org_id,
      product_id,
      audience_id: audience.id,
      state: 'discarded',
    });
    const { id: item_id } = await item({ campaign_id: campaign.id, audience_id: audience.id });
    expect(await app.as.member.refused('plan.item_accept', { item_id })).toMatchObject(
      refusedAs('proposed', 'plan.item_revise'),
    );
    await app.as.member.ok('plan.item_revise', { item_id, campaign_id: null });
    await app.as.member.ok('plan.item_accept', { item_id });
  });

  test('leaves a task held while its campaign or its product is paused', async () => {
    const item = await supervised({ state: 'running' });
    const { product_id } = item;
    const audience = await buildAudience(app.build, { org_id, product_id, state: 'confirmed' });
    const campaign = await buildCampaign(app.build, {
      org_id,
      product_id,
      audience_id: audience.id,
      state: 'paused',
    });
    const inCampaign = await taskOf(item, { campaign_id: campaign.id });
    const alone = await taskOf(item);
    await app.as.member.ok('plan.item_dispute', { item_id: item.id, reason: 'Not there' });
    await sql((trx) =>
      trx
        .updateTable('products')
        .set({ paused: true, paused_at: app.clock.now() })
        .where('id', '=', product_id)
        .execute(),
    );
    await app.as.member.ok('plan.item_accept', { item_id: item.id });
    expect(await app.find('tasks', inCampaign.id)).toMatchObject({
      state: 'held',
      held_reason: 'the campaign is paused',
    });
    expect(await app.find('tasks', alone.id)).toMatchObject({
      state: 'held',
      held_reason: 'The product is paused',
    });
  });

  test('is refused for what is over, and for a product that is archived', async () => {
    const { product_id, item } = await planned();
    for (const state of ['done', 'withdrawn']) {
      const { id } = await item({ state });
      expect(await app.as.member.refused('plan.item_accept', { item_id: id })).toMatchObject(
        refusedAs(state, 'plan.item_propose'),
      );
    }
    expect(await app.as.member.refused('plan.item_accept', { item_id: missing })).toMatchObject({
      reason: 'not_found',
    });
    const { id } = await item();
    await sql((trx) =>
      trx.updateTable('products').set({ state: 'archived' }).where('id', '=', product_id).execute(),
    );
    expect(await app.as.member.refused('plan.item_accept', { item_id: id })).toMatchObject(
      refusedAs('archived'),
    );
  });
});

describe('plan.item_dispute', () => {
  test('opens a chat, holds every open task and sends nothing of it', async () => {
    const item = await supervised({ state: 'running' });
    const { product_id } = item;
    const planned = await taskOf(item);
    const queued = await taskOf(item, { state: 'needs_person' });
    const closed = await taskOf(item, { state: 'done' });
    const request = await buildApproval(app.build, { org_id, product_id, task_id: queued.id });
    const answer = await app.as.member.ok('plan.item_dispute', { item_id: item.id, reason: 'Not there' });
    expect(answer).toMatchObject({
      state: 'disputed',
      dispute_reason: 'Not there',
      disputed: { by: { name: 'Lin Wei' } },
      default_action: null,
      thread_id: expect.any(String),
    });
    expect(await app.find('plan_items', item.id)).toMatchObject({ default_action: 'wait' });
    expect(await app.find('chat_threads', answer.thread_id ?? '')).toMatchObject({
      anchor_kind: 'plan_item',
      anchor_id: item.id,
      product_id,
    });
    for (const { id } of [planned, queued]) {
      expect(await app.find('tasks', id)).toMatchObject({
        state: 'held',
        held_reason: 'the plan item is disputed',
      });
    }
    expect(await app.find('tasks', closed.id)).toMatchObject({ state: 'done' });
    expect(await app.find('approvals', request.id)).toMatchObject({
      state: 'cancelled',
      cancel_reason: 'Its plan item is disputed',
    });
    expect((await app.audit('plan.item_dispute')).at(-1)).toMatchObject({ reason: 'Not there' });
    expect(
      await app.as.member.refused('plan.item_dispute', { item_id: item.id, reason: 'Again' }),
    ).toMatchObject(refusedAs('disputed', 'chat.send'));
  });

  test('goes on in the chat about it that the person has open', async () => {
    const item = await supervised();
    const { thread_id } = await app.as.member.ok('chat.thread_open', {
      anchor: { kind: 'plan_item', id: item.id },
    });
    expect(
      await app.as.member.ok('plan.item_dispute', { item_id: item.id, reason: 'Not there' }),
    ).toMatchObject({ thread_id });
  });

  test('needs a reason, and an item that is not over', async () => {
    const { item } = await planned();
    const { id } = await item();
    expect(await app.as.member.refused('plan.item_dispute', { item_id: id, reason: '  ' })).toMatchObject({
      reason: 'invalid',
      next: { text: expect.stringContaining('Say why') },
    });
    for (const state of ['done', 'withdrawn']) {
      const over = await item({ state });
      expect(
        await app.as.member.refused('plan.item_dispute', { item_id: over.id, reason: 'No' }),
      ).toMatchObject(refusedAs(state));
    }
  });
});

describe('plan.item_withdraw', () => {
  test('stops what was approved and has not begun to leave, and no more', async () => {
    const { product_id, item } = await planned();
    const row = await item({ state: 'running' });
    const waits = await taskOf(row, { state: 'sending' });
    const leaves = await taskOf(row, { state: 'sending' });
    const yes = {
      org_id,
      product_id,
      state: 'approved',
      decided_at: app.build.at(),
      decided_channel: 'app',
      decided_by: people.dana.membershipId,
      decided_session_id: '00000000-0000-4000-8000-0000000000aa',
      use_by: new Date(app.clock.now().getTime() + 48 * hour),
    };
    await buildApproval(app.build, { ...yes, task_id: waits.id });
    const leaving = await buildApproval(app.build, {
      ...yes,
      task_id: leaves.id,
      sending_since: app.clock.now(),
    });
    await app.as.member.ok('plan.item_withdraw', { item_id: row.id, reason: 'It was dropped' });
    expect(await app.find('tasks', waits.id)).toMatchObject({ state: 'cancelled' });
    expect(await app.find('tasks', leaves.id)).toMatchObject({ state: 'sending' });
    expect(await app.find('approvals', leaving.id)).toMatchObject({ state: 'approved' });
  });

  test('cancels what is open, holds what follows a launch, and is in the next version of the plan', async () => {
    const { product_id, plan, item } = await planned();
    const row = await item({ state: 'running', title: 'Launch the pad' });
    const launch = await taskOf(row, { kind: 'communities.launch_post', state: 'needs_person' });
    const follower = await buildTask(app.build, { org_id, product_id, after_task_id: launch.id });
    const held = await taskOf(row, { state: 'held' });
    const done = await taskOf(row, { state: 'done' });
    const request = await buildApproval(app.build, { org_id, product_id, task_id: launch.id });
    expect(
      await app.as.member.ok('plan.item_withdraw', { item_id: row.id, reason: 'We launch later' }),
    ).toMatchObject({
      state: 'withdrawn',
      withdrawn_reason: 'We launch later',
      withdrawn: { by: { name: 'Lin Wei' } },
    });
    for (const { id } of [launch, held]) {
      expect(await app.find('tasks', id)).toMatchObject({
        state: 'cancelled',
        cancel_reason: 'Its plan item was withdrawn: We launch later',
      });
    }
    expect(await app.find('tasks', done.id)).toMatchObject({ state: 'done' });
    expect(await app.find('approvals', request.id)).toMatchObject({ state: 'cancelled' });
    expect(await app.find('tasks', follower.id)).toMatchObject({
      state: 'held',
      held_reason: 'the launch post was not made',
    });
    expect(await app.find('plans', plan.id)).toMatchObject({
      change_summary: '1 item withdrawn',
      changes: [{ item_id: row.id, title: 'Launch the pad', change: 'withdrawn' }],
    });
    expect(
      await app.as.member.refused('plan.item_withdraw', { item_id: row.id, reason: 'Again' }),
    ).toMatchObject(refusedAs('withdrawn'));
  });

  test('is made by an agent of the product, and by no other', async () => {
    const { product_id, item } = await planned();
    const { id: item_id } = await item({ state: 'disputed' });
    const { id: elsewhere } = await product();
    const input = { item_id, reason: 'The person is right' };
    const foreign = app.platformAgent('supervisor', { productId: elsewhere });
    expect((await foreign.refused('plan.item_withdraw', input)).reason).toMatch(/scope|not_found/);
    const agent = app.platformAgent('supervisor', { productId: product_id });
    expect(await agent.ok('plan.item_withdraw', input)).toMatchObject({ state: 'withdrawn' });
    const done = await item({ state: 'done' });
    expect(await agent.refused('plan.item_withdraw', { ...input, item_id: done.id })).toMatchObject(
      refusedAs('done'),
    );
  });
});

describe('plan.item_close', () => {
  test('is done with its proof, once no task of it is open', async () => {
    const { item } = await planned();
    const row = await item({ state: 'running' });
    const task = await taskOf(row);
    const input = { item_id: row.id, proof: 'The page answers with the new text' };
    expect(await app.as.member.refused('plan.item_close', input)).toMatchObject({ reason: 'state' });
    await app.as.member.ok('task.cancel', { task_id: task.id, reason: 'Not needed' });
    expect(await app.as.member.ok('plan.item_close', input)).toMatchObject({
      state: 'done',
      proof: input.proof,
      done_at: app.clock.now().toISOString(),
    });
    expect(await eventsOf(row.id)).toEqual(['plan_item.done']);
    expect(await app.as.member.refused('plan.item_close', input)).toMatchObject(refusedAs('done'));
  });

  test('is refused before it runs, and to the supervisor for a weekly item', async () => {
    const { product_id, item } = await planned();
    const proof = 'It was read';
    for (const state of ['proposed', 'accepted', 'disputed']) {
      const { id } = await item({ state });
      expect(await app.as.member.refused('plan.item_close', { item_id: id, proof })).toMatchObject(
        refusedAs(state, 'plan.item_withdraw'),
      );
    }
    const { id: item_id } = await item({ state: 'running', is_weekly: true });
    const agent = app.platformAgent('supervisor', { productId: product_id });
    expect(await agent.refused('plan.item_close', { item_id, proof })).toMatchObject(
      refusedAs('running', 'revision.propose'),
    );
    expect(await app.as.member.ok('plan.item_close', { item_id, proof })).toMatchObject({ state: 'done' });
  });
});

describe('plan.replan', () => {
  const briefOf = async (id: string) => {
    const rows = await sql((trx) =>
      trx
        .selectFrom('run_content')
        .select('content')
        .where('run_id', '=', id)
        .where('kind', '=', 'job')
        .where('step_id', 'is', null)
        .execute(),
    );
    return (rows as { content: { request: { brief: unknown } } }[])[0]?.content.request.brief;
  };

  test('starts the Planner once on the whole plan', async () => {
    const { product_id, item } = await planned();
    const audit = await buildAudit(app.build, { org_id, product_id });
    await buildAuditFinding(app.build, {
      org_id,
      product_id,
      audit_id: audit.id,
      result: 'fail',
      evidence: json({ what: 'The price is nowhere on the page' }) as never,
      first_failed_at: app.build.at(),
    });
    const first = await app.as.member.ok('plan.replan', { product_id });
    expect(first).toMatchObject({ product_id, item_id: null, state: 'queued', was_running: false });
    expect(first.budget_micros).toBeGreaterThan(0);
    expect(await app.find('runs', first.run_id)).toMatchObject({ agent_type: 'planner', trigger: 'person' });
    expect(await briefOf(first.run_id)).toMatchObject({
      findings: [{ what: 'The price is nowhere on the page' }],
    });
    expect(await app.as.member.ok('plan.replan', { product_id })).toMatchObject({
      run_id: first.run_id,
      was_running: true,
    });
    expect((await app.as.viewer.ok('plan.get', { product_id })).planner_run).toMatchObject({
      id: first.run_id,
    });
    // A run on the whole plan was given no reason for one item, so it is no answer to a call about it.
    const { id: item_id } = await item({ state: 'disputed', dispute_reason: 'Not there' });
    expect(await app.as.member.refused('plan.replan', { product_id, item_id })).toMatchObject(
      refusedAs('planning', 'run.get'),
    );
  });

  test('plans one item again: a disputed one with its reason', async () => {
    const { product_id, item } = await planned();
    const disputed = await item({ state: 'disputed', dispute_reason: 'We do not sell there' });
    const run = await app.as.member.ok('plan.replan', { product_id, item_id: disputed.id });
    expect(run).toMatchObject({ item_id: disputed.id, was_running: false });
    expect(await briefOf(run.run_id)).toMatchObject({
      disputed: { item_id: disputed.id, reason: 'We do not sell there' },
    });
    expect(await app.as.member.ok('plan.replan', { product_id, item_id: disputed.id })).toMatchObject({
      run_id: run.run_id,
      was_running: true,
    });
    // The run is on that item alone, so it is no answer to a call about the rest.
    expect(await app.as.member.refused('plan.replan', { product_id })).toMatchObject(
      refusedAs('planning', 'run.get'),
    );

    const other = await planned();
    const proposed = await other.item({ title: 'Answer on the forum' });
    const second = await app.as.member.ok('plan.replan', {
      product_id: other.product_id,
      item_id: proposed.id,
    });
    expect(await briefOf(second.run_id)).toMatchObject({
      findings: [
        { what: expect.stringContaining('Answer on the forum'), source: `plan item ${proposed.id}` },
      ],
    });
    expect(
      await app.as.member.ok('plan.replan', { product_id: other.product_id, item_id: proposed.id }),
    ).toMatchObject({ run_id: second.run_id, was_running: true });
  });

  test('is refused where there is nothing to plan', async () => {
    const at = async (state: string) =>
      app.as.member.refused('plan.replan', { product_id: (await product({ state })).id });
    expect(await at('registered')).toMatchObject(refusedAs('registered', 'product.get'));
    expect(await at('learning')).toMatchObject(refusedAs('learning', 'product.get'));
    expect(await at('profile_proposed')).toMatchObject(
      refusedAs('profile proposed', 'product.profile_confirm'),
    );
    expect(await at('archived')).toMatchObject(refusedAs('archived'));
    const { id: planning } = await product({ state: 'planning' });
    const audit = await buildRun(app.build, {
      org_id,
      product_id: planning,
      agent_type: 'auditor',
      state: 'running',
    });
    expect(await app.as.member.refused('plan.replan', { product_id: planning })).toMatchObject(
      refusedAs('planning', 'run.list'),
    );
    expect(audit.id).toBeDefined();

    const { product_id, item } = await planned();
    for (const [state, operation] of [
      ['accepted', 'plan.item_dispute'],
      ['running', 'plan.item_dispute'],
      ['done', undefined],
      ['withdrawn', undefined],
    ] as const) {
      const { id: item_id } = await item({ state });
      expect(await app.as.member.refused('plan.replan', { product_id, item_id })).toMatchObject(
        refusedAs(state, operation),
      );
    }
    const { id: foreign } = await (await planned()).item();
    expect(await app.as.member.refused('plan.replan', { product_id, item_id: foreign })).toMatchObject({
      reason: 'not_found',
    });
  });

  test('includes latest completed researcher findings on whole-plan replan without duplicates', async () => {
    const { product_id } = await planned();
    const audit = await buildAudit(app.build, { org_id, product_id });
    await buildAuditFinding(app.build, {
      org_id,
      product_id,
      audit_id: audit.id,
      result: 'fail',
      evidence: json({ what: 'No sitemap yet', address: 'https://a.example/sitemap.xml' }) as never,
      first_failed_at: app.build.at(),
    });
    const research = await buildRun(app.build, {
      org_id,
      product_id,
      agent_type: 'researcher',
      state: 'done',
      finished_at: app.build.at(-10_000),
    });
    await buildRunContent(app.build, {
      org_id,
      run_id: research.id,
      kind: 'result',
      content: json({
        value: {
          findings: [
            {
              finding: 'No sitemap yet',
              evidence: 'measured',
              sources: [{ url: 'https://a.example/sitemap.xml' }],
            },
            {
              finding: 'Developers ask about Mac disk cleanup on r/macapps',
              evidence: 'practitioner',
              sources: [{ url: 'https://reddit.com/r/macapps' }],
            },
          ],
          not_found: [{ question: 'Monthly search volume for disk cleaner' }],
        },
      }) as never,
    });
    const started = await app.as.member.ok('plan.replan', { product_id });
    expect(await briefOf(started.run_id)).toMatchObject({
      findings: [
        { what: 'No sitemap yet', source: 'https://a.example/sitemap.xml' },
        {
          what: 'Developers ask about Mac disk cleanup on r/macapps',
          source: 'https://reddit.com/r/macapps',
          weight: 'practitioner',
        },
        {
          what: 'Not found: Monthly search volume for disk cleaner',
          source: 'research',
          weight: 'note',
        },
      ],
    });
  });
});
