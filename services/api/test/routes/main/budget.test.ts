import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { modelSpendLimitKey } from '@superseo/api-contract/ops/main/budget';
import {
  buildBrowserSession,
  buildConnection,
  buildProviderApp,
} from '@superseo/testing/builders/connections_browser';
import { buildApproval } from '@superseo/testing/builders/draft';
import {
  buildAgent,
  buildBudget,
  buildModelCall,
  buildRun,
  buildRunStep,
} from '@superseo/testing/builders/knowledge_agents';
import { buildPlanLimit } from '@superseo/testing/builders/mcp_events_platform';
import { buildCollectorRun, buildMetricSource } from '@superseo/testing/builders/measurement';
import {
  buildLead,
  buildLeadPerson,
  buildMailbox,
  buildSequence,
  buildSequenceEnrollment,
  buildSequenceMessage,
  buildSequenceStep,
} from '@superseo/testing/builders/outreach';
import { buildCampaign } from '@superseo/testing/builders/plans';
import { buildAudience, buildProduct } from '@superseo/testing/builders/product';
import { buildPromptSet, buildSampleRound } from '@superseo/testing/builders/search_answers';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';
import { stored } from './run/world.ts';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const org_id = codonic.id;
const hour = 3_600_000;
const day = 24 * hour;
const product = async (name?: string) =>
  (await buildProduct(app.build, { org_id, ...(name === undefined ? {} : { name }) })).id;
/** What a model call cost, and when. The clock stands at 10:00 in Berlin. */
const spent = (cost_micros: number, values: object = {}, ago = hour) =>
  buildModelCall(app.build, { org_id, cost_micros, created_at: app.build.at(-ago), ...values });
const clearBudgets = () =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.deleteFrom('budgets').where('org_id', '=', org_id).execute(),
  );

conforms('main', 'budget', () => app, {
  'budget.get': () => ({}),
  'budget.ledger': () => ({}),
  'budget.quota_get': () => ({}),
  'budget.set': async () => ({
    subject: 'product',
    subject_id: await product(),
    period: 'month',
    amount_micros: 5_000_000,
  }),
});

describe('budget.get', () => {
  test('shows each budget with what is spent of it, its state and its pace', async () => {
    await clearBudgets();
    const product_id = await product('Verbatune');
    const audience = await buildAudience(app.build, { org_id, product_id });
    const campaign = await buildCampaign(app.build, {
      org_id,
      product_id,
      audience_id: audience.id,
      name: 'Spring launch',
    });
    const agent = await buildAgent(app.build, { org_id, product_id });
    const run = await buildRun(app.build, {
      org_id,
      product_id,
      agent_id: agent.id,
      agent_type: 'supervisor',
    });
    const of = { product_id, campaign_id: campaign.id };
    await spent(1_700_000, { ...of, run_id: run.id });
    // Yesterday, a quarter of an hour before midnight in Berlin.
    await spent(900_000, of, 10.25 * hour);
    await buildBudget(app.build, { org_id, amount_micros: 100_000_000, set_by: people.dana.membershipId });
    await buildBudget(app.build, { org_id, product_id, amount_micros: 2_000_000 });
    await buildBudget(app.build, { org_id, product_id, period: 'month', amount_micros: 31_000_000 });
    await buildBudget(app.build, { org_id, campaign_id: campaign.id, amount_micros: 1_000_000 });
    await buildBudget(app.build, { org_id, agent_id: agent.id, amount_micros: 0 });
    const other = await product();
    await buildBudget(app.build, { org_id, product_id: other });
    const answer = await app.as.viewer.ok('budget.get', { product_id });
    expect(answer.budgets.map(({ subject, period, name }) => [subject, period, name])).toEqual([
      ['organization', 'day', 'Codonic'],
      ['product', 'day', 'Verbatune'],
      ['product', 'month', 'Verbatune'],
      ['campaign', 'day', 'Spring launch'],
      ['agent', 'day', 'Product supervisor, Verbatune'],
    ]);
    expect(answer.budgets[0]).toMatchObject({ set_by: { name: 'Dana Reyes' }, subject_id: null });
    expect(answer.budgets[1]).toMatchObject({
      subject_id: product_id,
      spent_micros: 1_700_000,
      left_micros: 300_000,
      percent: 85,
      state: 'warned',
      period_starts_at: '2027-01-11T23:00:00.000Z',
      period_ends_at: '2027-01-12T23:00:00.000Z',
      // Ten hours of the day have passed.
      pace_micros: 4_080_000,
    });
    expect(answer.budgets[2]).toMatchObject({
      spent_micros: 2_600_000,
      state: 'open',
      period_starts_at: '2026-12-31T23:00:00.000Z',
    });
    expect(answer.budgets[3]).toMatchObject({ state: 'spent', percent: 170, left_micros: 0 });
    expect(answer.budgets[4]).toMatchObject({ state: 'spent', percent: 100, spent_micros: 1_700_000 });
    expect(answer.spent).toEqual({ day_micros: 1_700_000, month_micros: 2_600_000 });
    expect(answer.by_product).toEqual([
      { product: { id: product_id, name: 'Verbatune' }, day_micros: 1_700_000, month_micros: 2_600_000 },
    ]);
    expect(answer.days).toHaveLength(14);
    expect(answer.days.slice(-2)).toEqual([
      { day: '2027-01-11', cost_micros: 900_000 },
      { day: '2027-01-12', cost_micros: 1_700_000 },
    ]);
    expect(answer.run_defaults.find(({ agent_type }) => agent_type === 'orchestrator')).toMatchObject({
      budget_micros: 2_000_000,
    });
    expect(answer).toMatchObject({ time_zone: 'Europe/Berlin', reserve_percent: 5 });
    const all = await app.as.viewer.ok('budget.get', {});
    expect(all.budgets).toHaveLength(6);
  });

  test("shows a connection's paid reads of this month alone", async () => {
    const paid = (month: string) => stored({ paid: { month, spent_micros: 1_000_000 } });
    const now = await buildConnection(app.build, { org_id, quota: paid('2027-01') });
    const old = await buildConnection(app.build, { org_id, quota: paid('2026-12') });
    for (const { id } of [now, old]) {
      await buildBudget(app.build, { org_id, connection_id: id, amount_micros: 4_000_000 });
    }
    const { budgets } = await app.as.viewer.ok('budget.get', {});
    const of = (id: string) => budgets.find(({ subject_id }) => subject_id === id);
    expect(of(now.id)).toMatchObject({ spent_micros: 1_000_000, percent: 25, period: 'month' });
    expect(of(old.id)).toMatchObject({ spent_micros: 0 });
  });

  test('a supervisor sees its own product, and nothing has a product that is not there', async () => {
    const product_id = await product();
    await buildBudget(app.build, { org_id, product_id });
    const answer = await app.platformAgent('supervisor', { productId: product_id }).ok('budget.get', {});
    expect(answer.budgets.filter(({ subject }) => subject !== 'organization')).toMatchObject([
      { product_id },
    ]);
    const nobody = '00000000-0000-4000-8000-0000000000ff';
    for (const name of ['budget.get', 'budget.ledger', 'budget.quota_get'] as const) {
      expect((await app.as.viewer.refused(name, { product_id: nobody })).reason).toBe('not_found');
    }
  });
});

describe('budget.ledger', () => {
  test('groups the calls, by day and over the range', async () => {
    const product_id = await product('Lingolens');
    const run = await buildRun(app.build, { org_id, product_id, agent_type: 'supervisor' });
    const drafts = { product_id, agent_type: 'drafter', tier: 'balanced', run_id: run.id };
    await spent(100, {
      ...drafts,
      input_tokens: 10,
      output_tokens: 2,
      cache_read_tokens: 5,
      reasoning_tokens: 3,
    });
    await spent(200, { ...drafts, input_tokens: 10, output_tokens: 2 }, 2 * hour);
    await spent(400, drafts, day);
    await spent(50, { product_id, provider: 'gemini', tier: 'fast', agent_type: 'sorter' });
    await spent(9, drafts, 40 * day);
    const daily = await app.as.viewer.ok('budget.ledger', { product_id });
    expect(daily).toMatchObject({ from: '2026-12-16', to: '2027-01-12', cut: false });
    expect(
      daily.rows.map((row) => [row.day, row.agent_type, row.provider, row.calls, row.cost_micros]),
    ).toEqual([
      ['2027-01-12', 'drafter', 'anthropic', 2, 300],
      ['2027-01-12', 'sorter', 'gemini', 1, 50],
      ['2027-01-11', 'drafter', 'anthropic', 1, 400],
    ]);
    expect(daily.rows[0]).toMatchObject({
      agent_name: 'Drafter',
      input_tokens: 25,
      cached_tokens: 5,
      output_tokens: 7,
      product: null,
      run_id: null,
    });
    expect(daily.total).toMatchObject({ calls: 4, cost_micros: 750 });
    expect(daily.today).toEqual({ calls: 3, cost_micros: 350 });
    expect(daily.by_provider).toEqual([
      { provider: 'anthropic', calls: 3, cost_micros: 700 },
      { provider: 'gemini', calls: 1, cost_micros: 50 },
    ]);
    expect(daily.by_tier).toEqual([
      { tier: 'balanced', calls: 3, cost_micros: 700 },
      { tier: 'fast', calls: 1, cost_micros: 50 },
    ]);
    const rows = async (input: object) =>
      (await app.as.viewer.ok('budget.ledger', { product_id, by_day: false, ...input })).rows;
    expect(await rows({ group_by: 'product', provider: 'anthropic' })).toMatchObject([
      { day: null, agent_type: null, product: { id: product_id, name: 'Lingolens' }, calls: 3 },
    ]);
    expect(await rows({ group_by: 'run', agent_types: ['drafter'] })).toMatchObject([
      { run_id: run.id, agent_type: 'drafter', cost_micros: 700 },
    ]);
    expect(await rows({ from: '2027-01-11', to: '2027-01-11' })).toMatchObject([{ cost_micros: 400 }]);
    expect(await rows({ from: '2026-12-01' })).toMatchObject([{ calls: 4 }, { calls: 1 }]);
  });

  test('refuses a range that ends before it begins, or is too long', async () => {
    const refused = async (from: string) =>
      (await app.as.viewer.refused('budget.ledger', { from, to: '2027-01-12' })).field;
    expect(await refused('2027-01-13')).toBe('from');
    expect(await refused('2025-01-01')).toBe('from');
  });

  test('says that it was cut, and still counts everything', async () => {
    const product_id = await product();
    await app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
      const runs = await trx
        .insertInto('runs')
        .values(
          Array.from({ length: 2001 }, () => ({
            org_id,
            product_id,
            agent_type: 'supervisor',
            trigger: 'event',
            budget_micros: 1,
            max_steps: 1,
          })),
        )
        .returning('id')
        .execute();
      await trx
        .insertInto('model_calls')
        .values(
          runs.map(({ id }) => ({
            org_id,
            product_id,
            run_id: id,
            task: 'draft.write',
            provider: 'anthropic',
            model: 'sample-model',
            outcome: 'ok',
            cost_micros: 2,
            created_at: app.build.at(),
          })),
        )
        .execute();
    });
    const answer = await app.as.viewer.ok('budget.ledger', { product_id, group_by: 'run' });
    expect(answer).toMatchObject({ cut: true, total: { calls: 2001, cost_micros: 4002 } });
    expect(answer.rows).toHaveLength(2000);
  });
});

describe('budget.set', () => {
  test('sets, changes and takes away a budget, and has the runway counted again', async () => {
    const subject_id = await product('Glossary');
    const asked = { subject: 'product', subject_id, period: 'day' } as const;
    const { budget } = await app.as.admin.ok('budget.set', { ...asked, amount_micros: 3_000_000 });
    expect(budget).toMatchObject({
      name: 'Glossary',
      amount_micros: 3_000_000,
      spent_micros: 0,
      state: 'open',
      set_by: { name: 'Omar Haddad' },
    });
    expect(app.fakes.jobs.of('runway.compute').length).toBeGreaterThan(0);
    const changed = await app.as.owner.ok('budget.set', { ...asked, amount_micros: 4_000_000 });
    expect(changed.budget).toMatchObject({ id: budget?.id, amount_micros: 4_000_000 });
    expect((await app.audit('budget.set')).at(-1)).toMatchObject({
      details: { before_micros: 3_000_000, after_micros: 4_000_000 },
    });
    const events = (await app.events()).length;
    await app.as.owner.ok('budget.set', { ...asked, amount_micros: 4_000_000 });
    expect((await app.events()).length).toBe(events);
    expect(await app.as.owner.ok('budget.set', { ...asked, amount_micros: null })).toEqual({ budget: null });
    expect(await app.find('budgets', budget?.id ?? '')).toBeUndefined();
    expect(await app.as.owner.ok('budget.set', { ...asked, amount_micros: null })).toEqual({ budget: null });
  });

  test('a higher budget can warn and stop again', async () => {
    const product_id = await product();
    await spent(1_000_000, { product_id });
    const { id } = await buildBudget(app.build, {
      org_id,
      product_id,
      amount_micros: 1_000_000,
      warned_period: '2027-01-12',
      spent_period: '2027-01-12',
    });
    const set = (amount_micros: number) =>
      app.as.admin.ok('budget.set', {
        subject: 'product',
        subject_id: product_id,
        period: 'day',
        amount_micros,
      });
    const marks = async () => {
      const row = await app.find('budgets', id);
      return [row?.warned_period !== null, row?.spent_period !== null];
    };
    await set(1_100_000);
    expect(await marks()).toEqual([true, false]);
    await set(5_000_000);
    expect(await marks()).toEqual([false, false]);
  });

  test('says first what it sets and what is already spent', async () => {
    const product_id = await product('Phrasebook');
    await spent(2_500_000, { product_id });
    const would = (amount_micros: number | null) =>
      app.as.admin.call('budget.set', {
        subject: 'product',
        subject_id: product_id,
        period: 'day',
        amount_micros,
      });
    expect(await would(2_000_000)).toMatchObject({
      status: 'needs_confirm',
      would: {
        what: 'Sets $2.00 a day for Phrasebook. $2.50 is already spent today. The runs under it stop at their next step.',
      },
    });
    expect(await would(null)).toMatchObject({ would: { what: expect.stringContaining('nothing changes') } });
    await buildBudget(app.build, { org_id, product_id, amount_micros: 6_000_000 });
    expect(await would(null)).toMatchObject({
      would: { what: 'Takes away the budget of $6.00 a day for Phrasebook. $2.50 is already spent today.' },
    });
  });

  test('takes each subject by its own record', async () => {
    const product_id = await product();
    const audience = await buildAudience(app.build, { org_id, product_id });
    const campaign = await buildCampaign(app.build, { org_id, product_id, audience_id: audience.id });
    const agent = await buildAgent(app.build, { org_id, product_id });
    const removed = await buildAgent(app.build, { org_id, removed_at: app.build.at() });
    const connection = await buildConnection(app.build, {
      org_id,
      quota: stored({ paid: { month: '2027-01', spent_micros: 700_000 } }),
    });
    for (const [subject, subject_id] of [
      ['campaign', campaign.id],
      ['agent', agent.id],
      ['connection', connection.id],
    ] as const) {
      const asked = { subject, subject_id, period: 'month', amount_micros: 9_000_000 } as const;
      if (subject === 'connection') {
        expect(await app.as.admin.call('budget.set', asked)).toMatchObject({
          would: { what: expect.stringContaining('$0.70 is already spent this month') },
        });
      }
      const { budget } = await app.as.admin.ok('budget.set', asked);
      expect(budget).toMatchObject({ subject, subject_id, period: 'month' });
    }
    const refused = (input: object) =>
      app.as.admin.refused('budget.set', { period: 'day', amount_micros: 1, ...input } as never);
    expect(await refused({ subject: 'organization', subject_id: product_id })).toMatchObject({
      field: 'subject_id',
    });
    expect(await refused({ subject: 'product' })).toMatchObject({ field: 'subject_id' });
    expect(await refused({ subject: 'connection', subject_id: connection.id })).toMatchObject({
      field: 'period',
    });
    const nobody = '00000000-0000-4000-8000-0000000000ff';
    for (const subject of ['product', 'campaign', 'agent'] as const) {
      expect((await refused({ subject, subject_id: nobody })).reason).toBe('not_found');
    }
    expect((await refused({ subject: 'connection', subject_id: nobody, period: 'month' })).reason).toBe(
      'not_found',
    );
    expect((await refused({ subject: 'agent', subject_id: removed.id })).reason).toBe('not_found');
  });

  test('stays inside what the plan gives for a day', async () => {
    const plan = (await app.find('organizations', org_id))?.plan ?? '';
    await buildPlanLimit(app.build, {
      org_id: null,
      source: 'plan',
      plan,
      key: modelSpendLimitKey,
      value: 8_000_000,
    });
    const set = { subject: 'organization', period: 'day' } as const;
    expect(await app.as.owner.refused('budget.set', { ...set, amount_micros: 8_000_001 })).toMatchObject({
      reason: 'limit',
      next: { text: expect.stringContaining('$8.00 a day') },
    });
    // January has 31 days of 8 dollars.
    expect(
      await app.as.owner.refused('budget.set', { ...set, period: 'month', amount_micros: 248_000_001 }),
    ).toMatchObject({ reason: 'limit', next: { text: expect.stringContaining('$248.00 this month') } });
    await app.as.owner.ok('budget.set', { ...set, period: 'month', amount_micros: 248_000_000 });
    // The organization's budget for a day is what holds its runs to the plan, so it stays.
    await app.as.owner.ok('budget.set', { ...set, amount_micros: 8_000_000 });
    expect(
      await app.as.owner.call('budget.set', { ...set, amount_micros: null }, { confirm: true }),
    ).toMatchObject({
      status: 'refused',
      refusal: { reason: 'limit', next: { text: expect.stringContaining('$8.00 or less') } },
    });
    expect(
      (await app.as.viewer.ok('budget.get', {})).budgets.filter(
        ({ subject, period }) => subject === 'organization' && period === 'day',
      ),
    ).toMatchObject([{ amount_micros: 8_000_000 }]);
    // Its budget for a month, and one below the organization, take nothing from that limit when they go.
    await app.as.owner.ok('budget.set', { ...set, period: 'month', amount_micros: null });
    const below = { subject: 'product', subject_id: await product(), period: 'day' } as const;
    await app.as.owner.ok('budget.set', { ...below, amount_micros: 1_000_000 });
    await app.as.owner.ok('budget.set', { ...below, amount_micros: null });
    expect((await app.as.viewer.ok('budget.get', {})).plan_day_limit_micros).toBe(8_000_000);
    // What was given to this organization alone goes before its plan.
    await buildPlanLimit(app.build, {
      source: 'own',
      org_id,
      key: modelSpendLimitKey,
      value: 20_000_000,
    });
    await app.as.owner.ok('budget.set', { ...set, amount_micros: 12_000_000 });
    expect((await app.as.viewer.ok('budget.get', {})).plan_day_limit_micros).toBe(20_000_000);
  });

  test('an agent moves money between products, inside the total and never to itself', async () => {
    await clearBudgets();
    const one = await product();
    const two = await product();
    const orchestrator = await buildAgent(app.build, {
      org_id,
      kind: 'orchestrator',
      agent_type: 'orchestrator',
    });
    const run = await buildRun(app.build, {
      org_id,
      agent_id: orchestrator.id,
      agent_type: 'orchestrator',
      state: 'running',
    });
    const agent = app.platformAgent('orchestrator', { runId: run.id });
    const asked = { subject: 'product', subject_id: one, period: 'day', amount_micros: 4_000_000 } as const;
    expect((await agent.refused('budget.set', asked)).reason).toBe('state');
    await buildBudget(app.build, { org_id, amount_micros: 10_000_000 });
    await buildBudget(app.build, { org_id, product_id: two, amount_micros: 6_000_000 });
    expect((await agent.ok('budget.set', asked)).budget).toMatchObject({ amount_micros: 4_000_000 });
    expect(await agent.refused('budget.set', { ...asked, amount_micros: 4_000_001 })).toMatchObject({
      reason: 'budget',
      next: { text: expect.stringContaining('$6.00 of it is given to other products') },
    });
    const refused = async (input: object) =>
      (await agent.refused('budget.set', { ...asked, ...input } as never)).reason;
    expect(await refused({ amount_micros: null })).toBe('never');
    expect(await refused({ subject: 'organization', subject_id: undefined })).toBe('never');
    // Its own budget: none stands, so any would do, and then only a lower one.
    await buildBudget(app.build, { org_id, agent_id: orchestrator.id, amount_micros: 1_000_000 });
    const own = { subject: 'agent', subject_id: orchestrator.id } as const;
    expect(await refused({ ...own, amount_micros: 1_000_001 })).toBe('never');
    expect((await agent.ok('budget.set', { ...asked, ...own, amount_micros: 500_000 })).budget).toMatchObject(
      {
        amount_micros: 500_000,
      },
    );
  });
});

describe('budget.quota_get', () => {
  test('counts what waits, in every queue', async () => {
    const product_id = await product();
    const get = async () => (await app.as.viewer.ok('budget.quota_get', { product_id })).queues;
    expect(await get()).toMatchObject({
      runs: { running: 0, queued: 0, places: 20, oldest_queued_at: null },
      waits: { for_a_person: 0, for_a_timer: 0 },
      browser_sessions: { held: 0, queued: 0 },
      outbound_mail: { queued: 0, sent_today: 0 },
      releases: { queued: 0, next_at: null },
      collectors: { queued: 0, today: 0, failed_today: 0 },
      answer_samples: {
        open: 0,
        next_round_at: null,
        next_round_answers: null,
        next_round_cost_micros: null,
      },
    });
    const of = { org_id, product_id };
    const other = { org_id, product_id: await product() };

    await buildRun(app.build, { ...of, state: 'running' });
    await buildRun(app.build, { ...of, created_at: app.build.at(-2 * hour) });
    await buildRun(app.build, { ...of, created_at: app.build.at(-hour) });
    await buildRun(app.build, other);
    const waiting = await buildRun(app.build, { ...of, state: 'waiting' });
    const record = { kind: 'approval', id: waiting.id };
    for (const waits_for of [
      { what: 'approval', record, key: 'a' },
      { what: 'timer', key: 'b' },
      { what: 'run', record: { kind: 'run', id: waiting.id }, key: 'c' },
    ]) {
      await buildRunStep(app.build, {
        org_id,
        run_id: waiting.id,
        state: 'waiting',
        waits_for: stored(waits_for),
      });
    }

    await buildBrowserSession(app.build, of);
    await buildBrowserSession(app.build, { ...of, state: 'running' });

    const approved = {
      state: 'approved',
      use_by: app.build.at(day),
      decided_at: app.build.at(),
      decided_by: people.lin.membershipId,
      decided_channel: 'app',
      decided_session_id: people.lin.membershipId,
    };
    await buildApproval(app.build, { ...of, ...approved, leaves_at: app.build.at(3 * hour) });
    await buildApproval(app.build, { ...of, ...approved, leaves_at: app.build.at(hour) });
    await buildApproval(app.build, of);

    const source = await buildMetricSource(app.build, of);
    const collected = { ...of, metric_source_id: source.id };
    await buildCollectorRun(app.build, { ...collected, created_at: app.build.at() });
    await buildCollectorRun(app.build, { ...collected, state: 'failed', created_at: app.build.at() });
    await buildCollectorRun(app.build, { ...collected, state: 'ok', created_at: app.build.at(-2 * day) });

    const set = await buildPromptSet(app.build, of);
    const round = { ...of, prompt_set_id: set.id };
    await buildSampleRound(app.build, { ...round, state: 'open' });
    const opens_at = app.build.at(2 * day);
    await buildSampleRound(app.build, {
      ...round,
      state: 'planned',
      opens_at,
      planned: 40,
      estimated_cost_micros: 900_000,
    });

    expect(await get()).toMatchObject({
      runs: { running: 1, queued: 2, oldest_queued_at: app.build.at(-2 * hour).toISOString() },
      waits: { for_a_person: 1, for_a_timer: 2 },
      browser_sessions: { held: 1, queued: 1 },
      releases: { queued: 2, next_at: app.build.at(hour).toISOString() },
      collectors: { queued: 1, today: 2, failed_today: 1 },
      answer_samples: {
        open: 1,
        next_round_at: opens_at.toISOString(),
        next_round_answers: 40,
        next_round_cost_micros: 900_000,
      },
    });
  });

  test('counts the mail of today against the caps of the mailboxes', async () => {
    const product_id = await product();
    const connection = await buildConnection(app.build, {
      org_id,
      provider: 'gmail',
      kind: 'mail',
      state: 'healthy',
    });
    const mailbox = await buildMailbox(app.build, {
      org_id,
      owner_member_id: people.lin.membershipId,
      connection_id: connection.id,
      state: 'sending',
      cap_today: 30,
      cap_ceiling: 40,
      address: 'lin@outreach.example',
    });
    const sequence = await buildSequence(app.build, {
      org_id,
      product_id,
      mailbox_id: mailbox.id,
      approval_id: (await buildApproval(app.build, { org_id, product_id })).id,
      state: 'running',
    });
    const step = await buildSequenceStep(app.build, { org_id, sequence_id: sequence.id });
    const message = async (values: object) => {
      const lead = await buildLead(app.build, { org_id, product_id });
      const person = await buildLeadPerson(app.build, { org_id, lead_id: lead.id });
      const enrollment = await buildSequenceEnrollment(app.build, {
        org_id,
        sequence_id: sequence.id,
        lead_id: lead.id,
        lead_person_id: person.id,
      });
      await buildSequenceMessage(app.build, {
        org_id,
        sequence_id: sequence.id,
        step_id: step.id,
        enrollment_id: enrollment.id,
        ...values,
      });
    };
    await message({ scheduled_at: app.build.at(2 * hour) });
    await message({ scheduled_at: app.build.at(2 * day) });
    await message({ state: 'sent', scheduled_at: app.build.at(-hour) });
    const answer = await app.as.viewer.ok('budget.quota_get', { product_id });
    expect(answer.queues.outbound_mail).toEqual({ queued: 1, sent_today: 1, cap_today: 30 });
    expect(answer.quotas.filter(({ connection_id }) => connection_id === connection.id)).toEqual([
      {
        provider: 'gmail',
        name: 'Gmail, lin@outreach.example',
        what: "sends today, of today's cap",
        unit: 'count',
        used: 1,
        limit: 30,
        resets_at: '2027-01-12T23:00:00.000Z',
        read_at: app.build.at().toISOString(),
        connection_id: connection.id,
      },
    ]);
  });

  test('leaves out the connections that only another product uses', async () => {
    const mine = await product();
    const theirs = await product();
    const connected = async (label: string, product_id?: string) => {
      const { id } = await buildConnection(app.build, {
        org_id,
        state: 'healthy',
        label,
        quota: stored({ used: 0.5, paid: { month: '2027-01', spent_micros: 5 } }),
      });
      if (product_id !== undefined) {
        await buildMetricSource(app.build, { org_id, product_id, connection_id: id });
      }
      return id;
    };
    const own = await connected('MINE', mine);
    const shared = await connected('SHARED');
    const other = await connected('OTHER PRODUCT ONLY', theirs);
    const supervisor = app.platformAgent('supervisor', { productId: mine });
    for (const answer of [
      await supervisor.ok('budget.quota_get', {}),
      await app.as.viewer.ok('budget.quota_get', { product_id: mine }),
    ]) {
      const ids = new Set(answer.quotas.map(({ connection_id }) => connection_id));
      expect([own, shared, other].map((id) => ids.has(id))).toEqual([true, true, false]);
      expect(JSON.stringify(answer)).not.toContain('OTHER PRODUCT ONLY');
    }
    const all = await app.as.viewer.ok('budget.quota_get', {});
    expect(all.quotas.some(({ connection_id }) => connection_id === other)).toBe(true);
  });

  test("shows each provider's quota, what is not reported, and no other organization", async () => {
    const connected = (values: object) =>
      buildConnection(app.build, { org_id, state: 'healthy', quota_read_at: app.build.at(-hour), ...values });
    const paid = await connected({
      provider: 'keyword_data',
      quota: stored({ paid: { month: '2027-01', spent_micros: 250_000 } }),
    });
    await buildBudget(app.build, { org_id, connection_id: paid.id, amount_micros: 2_000_000 });
    const measured = await connected({ quota: stored({ used: 0.4 }) });
    const silent = await connected({ provider: 'umami' });
    for (let n = 0; n < 3; n += 1) await spent(1, { provider: 'gemini' }, 2 * hour);
    await app.owner.transaction({ kind: 'job', app: 'admin' }, async (trx) => {
      const use = [
        {
          name: 'Video search',
          unit: 'units today',
          limit: 10_000,
          used: 4200,
          resets_at: '2027-01-13T08:00:00Z',
          top: [{ org_id: '00000000-0000-4000-8000-0000000000ee', used: 4000 }],
        },
        { unreadable: true },
      ];
      await trx
        .updateTable('provider_apps')
        .set({ quota_use: stored(use), quota_read_at: app.build.at() })
        .where('id', '=', (await buildProviderApp(app.build, { host: 'video.example', is_enabled: true })).id)
        .execute();
    });
    const answer = await app.as.viewer.ok('budget.quota_get', {});
    const of = (id: string) => answer.quotas.filter(({ connection_id }) => connection_id === id);
    expect(of(paid.id)).toMatchObject([
      {
        what: 'paid reads this month',
        unit: 'micros',
        used: 250_000,
        limit: 2_000_000,
        resets_at: '2027-02-01T00:00:00.000Z',
      },
    ]);
    expect(of(measured.id)).toMatchObject([
      { unit: 'of_whole', used: 0.4, limit: 1, read_at: app.build.at(-hour).toISOString() },
    ]);
    expect(of(silent.id)).toMatchObject([{ unit: 'of_whole', used: null, limit: null }]);
    expect(answer.quotas).toContainEqual(
      expect.objectContaining({ provider: 'gemini', what: 'calls a minute, the most today', used: 3 }),
    );
    expect(answer.quotas).toContainEqual(
      expect.objectContaining({ name: 'Video search', what: 'units today', used: 4200, limit: 10_000 }),
    );
    expect(JSON.stringify(answer)).not.toContain('0000000000ee');
  });
});
