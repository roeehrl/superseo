import { codonic, createTestApp, people, staff, type TestApp, tidewater } from '@superseo/api/testing';
import { modelTasks } from '@superseo/api-contract/manifest/model-tasks';
import { checkRoute, loadModels, mayPromote } from '@superseo/llm';
import { buildBrowserSession, buildConnection } from '@superseo/testing/builders/connections_browser';
import {
  buildApproval,
  buildDraft,
  buildPlacement,
  buildStandingApproval,
} from '@superseo/testing/builders/draft';
import {
  buildEvalRun,
  buildEvaluation,
  buildInstructionVersion,
  buildModelCall,
  buildRun,
  buildRunContent,
  buildRunStep,
} from '@superseo/testing/builders/knowledge_agents';
import {
  buildModelRoute,
  buildShadowCall,
  buildShadowRun,
} from '@superseo/testing/builders/mcp_events_platform';
import {
  buildLead,
  buildMailbox,
  buildMailMessage,
  buildMailThread,
} from '@superseo/testing/builders/outreach';
import { buildPlan, buildPlanItem } from '@superseo/testing/builders/plans';
import { buildProduct, buildProductProfile } from '@superseo/testing/builders/product';
import { buildOpportunity, buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { missingFor } from '../../../src/domain/models/needs.ts';
import { canBeShadowed } from '../../../src/domain/models/promotion.ts';
import { conforms } from '../../conforms.ts';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
  for (const provider of ['anthropic', 'gemini'] as const) {
    await app.staff.owner.ok('provider.key_set', { provider, key: `key-of-${provider}` });
  }
});
afterAll(() => app.close());

const minute = 60_000;
const ago = (ms: number) => new Date(app.clock.now().getTime() - ms);
const task = 'drafter.write' as const;
const note = 'A test of the deadline';
const get = (input: Parameters<typeof app.staff.support.ok<'model.route_get'>>[1]) =>
  app.staff.support.ok('model.route_get', input);
const history = async (input: Parameters<typeof app.staff.support.ok<'model.route_history'>>[1]) =>
  (await app.staff.support.ok('model.route_history', input)).items;
/** The column of a route with these pairs, as they stand in an answer. */
const pairs = (...list: { provider: string; model: string }[]) =>
  JSON.stringify(list.map(({ provider, model }) => ({ provider, model, settings: { effort: 'high' } })));

const capabilities = {
  tools: true,
  strict_tools: true,
  structured_output: true,
  images: false,
  prompt_cache: true,
  context_tokens: 200_000,
  max_output_tokens: 32_000,
  effort_levels: ['low' as const, 'high' as const],
  embeddings: false,
  batch: true,
};

describe('model.save', () => {
  const entry = {
    provider: 'anthropic' as const,
    model: 'a-new-model',
    tier: 'balanced' as const,
    capabilities,
  };

  test('adds a model, which has no price yet and stands on no route', async () => {
    const added = await app.staff.admin.ok('model.save', entry);
    expect(added).toMatchObject({ ...entry, prices: [], has_price: false, used_by: [] });
    const { models } = await app.staff.support.ok('model.list', { provider: 'anthropic' });
    expect(models.filter(({ tier }) => tier === 'balanced').map(({ model }) => model)).toContain(entry.model);
    // The same again changes nothing.
    await app.clock.advance(1000);
    expect(await app.staff.admin.ok('model.save', entry)).toEqual(added);
  });

  test('changes one that is there, and says which routes now pass over it', async () => {
    const { route } = await get({ task });
    const first = route.pairs[0];
    if (first === undefined) throw new Error('The route has no pair');
    const { models } = await app.staff.support.ok('model.list', { provider: 'anthropic' });
    const before = models.find(({ model }) => model === first.model);
    if (before === undefined) throw new Error('The model is not listed');
    const input = { provider: 'anthropic' as const, model: first.model, tier: before.tier };
    const changed = await app.staff.admin.ok('model.save', {
      ...input,
      capabilities: { ...before.capabilities, structured_output: false },
    });
    expect(changed.id).toBe(before.id);
    expect(changed.used_by).toContainEqual({ task, place: 0, missing: ['structured_output'] });
    const after = await get({ task });
    expect(after.route.pairs[0]).toMatchObject({
      skipped: 'needs_not_covered',
      missing: ['structured_output'],
    });
    expect(after.problems).toContainEqual(expect.objectContaining({ place: 0, refuses: true }));
    await app.staff.admin.ok('model.save', { ...input, capabilities: before.capabilities });
    expect((await get({ task })).route.pairs[0]).toMatchObject({ skipped: null, missing: [] });
  });

  test('keeps the tier embedding for models that make vectors', async () => {
    expect(await app.staff.admin.refused('model.save', { ...entry, tier: 'embedding' })).toMatchObject({
      reason: 'invalid',
      field: 'tier',
    });
    expect(
      await app.staff.admin.refused('model.save', {
        ...entry,
        capabilities: { ...capabilities, max_output_tokens: 0 },
      }),
    ).toMatchObject({ field: 'capabilities' });
  });

  test('reads what a task needs as the router does', async () => {
    const known = await app.owner.transaction({ kind: 'job', app: 'admin' }, loadModels);
    for (const model of known.values()) {
      for (const { key } of modelTasks) {
        const route = { task: key, kind: 'fixed' as const, pairs: [{ ...model, settings: {} }], rules: [] };
        const isPassedOver = checkRoute(route, known, '2027-01-12').some(
          ({ pair, why }) => pair === 0 && why.includes('does not offer'),
        );
        expect([model.model, key, missingFor(key, model.capabilities).length > 0]).toEqual([
          model.model,
          key,
          isPassedOver,
        ]);
      }
    }
  });
});

describe('model.task_list', () => {
  test('has every task of the manifest with the route that serves it', async () => {
    const { tasks, counts } = await app.staff.support.ok('model.task_list', {});
    expect(tasks.map((entry) => entry.task).sort()).toEqual(modelTasks.map(({ key }) => key).sort());
    expect(counts).toEqual({
      all: modelTasks.length,
      starting_guess: modelTasks.length,
      tuned: 0,
      in_shadow: 0,
    });
    expect(tasks.find((entry) => entry.task === task)).toMatchObject({
      used_by: ['drafter'],
      is_served: true,
      drafts: [],
      shadow: null,
      own_routes: 0,
      route: { version: 1, state: 'active', is_starting_guess: true, changed_by: null, watched_until: null },
    });
  });

  test('puts the most used first, and counts what a second pair answered', async () => {
    const { route } = await get({ task });
    const [first, second] = route.pairs;
    if (first === undefined || second === undefined) throw new Error('The route has one pair');
    const of = ({ provider, model }: typeof first) => ({ task, provider, model, cost_micros: 1000 });
    await buildModelCall(app.build, {
      ...of(first),
      org_id: codonic.id,
      outcome: 'overloaded',
      cost_micros: 0,
      created_at: ago(5 * minute),
    });
    await buildModelCall(app.build, {
      ...of(second),
      org_id: codonic.id,
      attempt: 2,
      duration_ms: 3000,
      created_at: ago(4 * minute),
    });
    // A second try on the same pair is no fallback.
    await buildModelCall(app.build, {
      ...of(first),
      org_id: tidewater.id,
      outcome: 'rate_limited',
      cost_micros: 0,
      created_at: ago(3 * minute),
    });
    await buildModelCall(app.build, {
      ...of(first),
      org_id: tidewater.id,
      attempt: 2,
      duration_ms: 1000,
      created_at: ago(2 * minute),
    });
    // Before the last 24 hours, and within 7 days.
    await buildModelCall(app.build, {
      ...of(first),
      org_id: codonic.id,
      duration_ms: 1000,
      created_at: ago(48 * 60 * minute),
    });
    const { tasks } = await app.staff.support.ok('model.task_list', { show: 'most_used' });
    expect(tasks).toHaveLength(9);
    expect(tasks[0]).toMatchObject({
      task,
      last_24_hours: { calls: 4, cost_micros: 2000, fallbacks: 1 },
    });
    expect((await app.staff.support.ok('model.task_list', { limit: 2 })).tasks).toHaveLength(2);

    const { numbers } = await get({ task });
    expect(numbers).toMatchObject([
      {
        place: 0,
        model: first.model,
        calls: 4,
        answered: 2,
        cost_per_answer_micros: 1000,
        median_ms: 1000,
        failures: { overloaded: 1, rate_limited: 1 },
        fallbacks: 0,
      },
      { place: 1, model: second.model, calls: 1, answered: 1, slowest_twentieth_ms: 3000, fallbacks: 1 },
    ]);
    expect(numbers[0]?.share).toBeCloseTo(2 / 3);
  });

  test('counts what a second pair answered while the first was marked down', async () => {
    const of = 'chat.reply' as const;
    const { route } = await get({ task: of });
    const [first, second] = route.pairs;
    if (first === undefined || second === undefined) throw new Error('The route has one pair');
    const call = { org_id: codonic.id, task: of, route_version: route.version, route_kind: 'fixed' };
    const by = ({ provider, model }: typeof first) => ({ ...call, provider, model });
    // Before the outage, and long after one, it is only another pair that a call was given.
    await buildModelCall(app.build, { ...by(second), created_at: ago(10 * minute) });
    for (let n = 0; n < 5; n += 1) {
      await buildModelCall(app.build, {
        ...by(first),
        outcome: 'overloaded',
        cost_micros: 0,
        duration_ms: 0,
        created_at: ago(30_000 + n * 1000),
      });
    }
    // The router passes over the first pair without a try, so each of these is attempt 1.
    for (let n = 1; n <= 4; n += 1) {
      await buildModelCall(app.build, { ...by(second), created_at: ago(n * 1000) });
    }
    expect((await get({ task: of })).numbers).toMatchObject([
      { place: 0, fallbacks: 0 },
      { place: 1, answered: 5, fallbacks: 4 },
    ]);
    const { tasks } = await app.staff.support.ok('model.task_list', {});
    expect(tasks.find((entry) => entry.task === of)?.last_24_hours.fallbacks).toBe(4);
    await app.clock.advance(minute);
  });

  test('answers a scoped admin whose scope is empty', async () => {
    const scope = (ids: string[]) =>
      asPlatform((trx) =>
        trx
          .updateTable('platform_staff')
          .set({ scope_org_ids: ids })
          .where('identity_id', '=', staff.scoped.identityId)
          .execute(),
      );
    const shadow = await buildShadowRun(app.build, {
      task: 'learner.profile',
      candidate_route_id: (await get({ task: 'learner.profile' })).route.id,
      ended_at: app.clock.now(),
      how_ended: 'end_date',
    });
    await buildShadowCall(app.build, { shadow_run_id: shadow.id, org_id: codonic.id });
    await scope([]);
    const { tasks } = await app.staff.scoped.ok('model.task_list', {});
    expect(tasks.every((entry) => entry.own_routes === 0)).toBe(true);
    expect(await app.staff.scoped.ok('model.shadow_get', { shadow_run_id: shadow.id })).toMatchObject({
      comparison: { sampled: 1 },
      requests: [],
    });
    await scope([codonic.id]);
    expect(
      (await app.staff.scoped.ok('model.shadow_get', { shadow_run_id: shadow.id })).requests,
    ).toHaveLength(1);
    await asPlatform((trx) =>
      trx.deleteFrom('shadow_calls').where('shadow_run_id', '=', shadow.id).execute(),
    );
    await asPlatform((trx) => trx.deleteFrom('shadow_runs').where('id', '=', shadow.id).execute());
  });

  test('counts the organizations with a route of their own, and a scoped admin those of the scope', async () => {
    const { route } = await get({ task: 'planner.plan' });
    const own = { task: 'planner.plan', pairs: pairs(...route.pairs), active: true };
    await buildModelRoute(app.build, { ...own, org_id: codonic.id, version: 1 });
    await buildModelRoute(app.build, { ...own, org_id: tidewater.id, version: 1 });
    const count = async (as: typeof app.staff.support) =>
      (await as.ok('model.task_list', {})).tasks.find((entry) => entry.task === 'planner.plan')?.own_routes;
    expect(await count(app.staff.support)).toBe(2);
    expect(await count(app.staff.scoped)).toBeLessThan(2);
  });

  test('a task with no pair that serves is not served', async () => {
    const off = (is_enabled: boolean) =>
      app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
        trx
          .updateTable('ai_providers')
          .set(
            is_enabled
              ? { is_enabled, disabled_at: null, disabled_reason: null, disabled_by: null }
              : {
                  is_enabled,
                  disabled_at: app.clock.now(),
                  disabled_reason: 'A test',
                  disabled_by: staff.owner.identityId,
                },
          )
          .where('key', '=', 'gemini')
          .execute(),
      );
    await off(false);
    const { tasks } = await app.staff.support.ok('model.task_list', {});
    const embed = tasks.find((entry) => entry.task === 'embed.text');
    expect(embed).toMatchObject({ is_served: false, route: { pairs: [{ skipped: 'provider_off' }] } });
    expect(tasks.find((entry) => entry.task === task)?.is_served).toBe(true);
    await off(true);
  });
});

describe('model.task_update', () => {
  test('makes a new version with the same pairs, and keeps the old one', async () => {
    const { route: before } = await get({ task });
    const live = await app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
      trx.selectFrom('model_routes').select('id').where('id', '=', before.id).executeTakeFirstOrThrow(),
    );
    const candidate = await buildModelRoute(app.build, {
      task,
      version: 2,
      draft: true,
      pairs: pairs(...before.pairs),
      note: 'The other way round',
    });
    const shadow = await buildShadowRun(app.build, {
      task,
      candidate_route_id: candidate.id,
      live_route_id: live.id,
    });
    await buildShadowCall(app.build, { shadow_run_id: shadow.id, org_id: codonic.id });

    const after = await app.staff.admin.ok('model.task_update', { task, deadline_ms: 45_000, note });
    expect(after).toMatchObject({
      task,
      version: 3,
      state: 'active',
      deadline_ms: 45_000,
      retries: before.retries,
      pairs: before.pairs,
      is_starting_guess: true,
      changed_by: staff.admin.email,
      note,
      activated_at: app.clock.now().toISOString(),
      // It is still the guess that nobody promoted.
      promoted_at: null,
      watched_until: null,
    });
    expect((await get({ task, version: 1 })).route).toMatchObject({ state: 'earlier', watched_until: null });
    // The shadow run goes on beside the new version.
    expect(await app.find('shadow_runs', shadow.id)).toMatchObject({ live_route_id: after.id });
    const now = await get({ task });
    expect(now).toMatchObject({
      active_version: 3,
      drafts: [2],
      shadow: { id: shadow.id, candidate_version: 2, sampled: 1, graded: 0, verdict: 'too_few' },
    });
    expect((await get({ task, version: 2 })).route).toMatchObject({
      state: 'draft',
      shadow: { id: shadow.id },
    });
    const { tasks, counts } = await app.staff.support.ok('model.task_list', { show: 'in_shadow' });
    expect(tasks).toMatchObject([{ task, drafts: [2] }]);
    expect(counts.in_shadow).toBe(1);
    const audit = (await app.audit('model.task_update')).at(-1);
    expect(audit).toMatchObject({ reason: note, details: { before_version: 1, after_deadline_ms: 45_000 } });
  });

  test('the same again changes nothing, and nothing at all is refused', async () => {
    const same = await app.staff.admin.ok('model.task_update', { task, deadline_ms: 45_000, note });
    expect(same.version).toBe(3);
    expect(await app.staff.admin.refused('model.task_update', { task, note })).toMatchObject({
      reason: 'invalid',
      field: 'deadline_ms',
    });
  });

  test('changes the route of one organization, which it has to have', async () => {
    const own = await app.staff.admin.ok('model.task_update', {
      task: 'planner.plan',
      org_id: codonic.id,
      retries: 1,
      note,
    });
    expect(own).toMatchObject({ org_id: codonic.id, version: 2, retries: 1, state: 'active' });
    const other = await get({ task: 'planner.plan', org_id: tidewater.id });
    expect(other).toMatchObject({ active_version: 1, route: { org_id: tidewater.id } });
    expect((await get({ task: 'planner.plan' })).route).toMatchObject({ org_id: null, version: 1 });
    expect(
      await app.staff.admin.refused('model.task_update', { task, org_id: codonic.id, retries: 1, note }),
    ).toMatchObject({ reason: 'not_found' });
    expect(await app.staff.support.refused('model.route_get', { task, org_id: codonic.id })).toMatchObject({
      reason: 'not_found',
    });
  });

  test('a task without an active route has nothing to change', async () => {
    const active = (is: boolean) =>
      app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
        trx
          .updateTable('model_routes')
          .set({ active: is })
          .where('task', '=', 'embed.text')
          .where('org_id', 'is', null)
          .execute(),
      );
    await active(false);
    expect(
      await app.staff.admin.refused('model.task_update', { task: 'embed.text', retries: 1, note }),
    ).toMatchObject({ reason: 'state' });
    expect(await app.staff.support.refused('model.route_get', { task: 'embed.text' })).toMatchObject({
      reason: 'not_found',
    });
    const { tasks } = await app.staff.support.ok('model.task_list', {});
    expect(tasks.find((entry) => entry.task === 'embed.text')).toMatchObject({
      route: null,
      is_served: false,
    });
    await active(true);
  });
});

describe('model.route_get', () => {
  test('has the evaluation that a version stands on, and the last one of each pair', async () => {
    const { route } = await get({ task: 'listener.score' });
    const [pair] = route.pairs;
    if (pair === undefined) throw new Error('The route has no pair');
    const suite = await buildEvaluation(app.build, {});
    const run = await buildEvalRun(app.build, {
      evaluation_id: suite.id,
      task: 'listener.score',
      candidate: JSON.stringify({ provider: pair.provider, model: pair.model }),
      case_results: JSON.stringify([{}, {}]),
      score: '0.9500',
      baseline_score: '0.9000',
      passed: true,
      finished_at: ago(minute),
    });
    // The nightly pass over a part of the suite says nothing about the whole.
    await buildEvalRun(app.build, {
      evaluation_id: suite.id,
      task: 'listener.score',
      candidate: JSON.stringify({ provider: pair.provider, model: pair.model, whole_suite: false }),
      score: '0.1000',
      finished_at: app.clock.now(),
    });
    await app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
      trx
        .updateTable('model_routes')
        .set({
          eval_run_id: run.id,
          gate_override_reason: 'The judge was away',
          gate_overridden_by: staff.owner.identityId,
        })
        .where('id', '=', route.id)
        .execute(),
    );
    const gate = { eval_run_id: run.id, passed: true, score: 0.95, baseline_score: 0.9, cases: 2 };
    const after = await get({ task: 'listener.score' });
    expect(after.route).toMatchObject({
      gate,
      override: { reason: 'The judge was away', by: staff.owner.email },
    });
    expect(after.numbers[0]).toMatchObject({ evaluation: gate, calls: 0, share: null });
  });

  test('counts what became of the work, of everyone or of one organization', async () => {
    const written = async (org_id: string, review_rounds: number) => {
      const product = await buildProduct(app.build, { org_id });
      const { draft, version } = await buildDraft(app.build, { org_id, product_id: product.id });
      await app.owner.transaction({ kind: 'job', app: 'admin' }, async (trx) => {
        await trx.updateTable('drafts').set({ review_rounds }).where('id', '=', draft.id).execute();
        await trx
          .updateTable('draft_versions')
          .set({ author_kind: 'platform_agent', author_agent_type: 'drafter', author_id: null })
          .where('id', '=', version.id)
          .execute();
      });
    };
    const count = async () =>
      (await get({ task })).signals.find(({ signal }) => signal === 'sent_back') ?? { count: 0, of: 0 };
    const before = await count();
    await written(codonic.id, 1);
    await written(tidewater.id, 0);
    const after = await count();
    expect([after.count - before.count, after.of - before.of]).toEqual([1, 2]);
    expect((await get({ task })).signals.map(({ signal }) => signal)).toEqual(['sent_back', 'rewritten']);
    expect((await get({ task: 'embed.text' })).signals).toEqual([]);
  });

  test('the other tasks have signals of their own', async () => {
    const org_id = codonic.id;
    const { id: product_id } = await buildProduct(app.build, { org_id });
    const by = people.omar.membershipId;
    const second = { org_id, second_reader_reason: 'It claims too much' };
    const decided = {
      state: 'approved',
      decided_by: by,
      decided_at: app.clock.now(),
      decided_channel: 'app',
      decided_session_id: product_id,
      use_by: app.clock.now(),
    };
    await buildApproval(app.build, { ...second, second_reader: 'disagreed' });
    await buildApproval(app.build, { ...second, ...decided, second_reader: 'disagreed' });
    await buildApproval(app.build, { org_id, ...decided, second_reader: 'agreed' });
    await buildApproval(app.build, { org_id, second_reader: 'not_run' });

    const { id: venue_id } = await buildVenue(app.build);
    const found = { org_id, product_id, venue_id, scored_at: app.clock.now() };
    await buildOpportunity(app.build, { ...found, state: 'dismissed', dismissed_by: by });
    await buildOpportunity(app.build, found);

    const { id: plan_id } = await buildPlan(app.build, { org_id, product_id });
    await buildPlanItem(app.build, { org_id, product_id, plan_id, state: 'disputed', disputed_by: by });
    await buildPlanItem(app.build, { org_id, product_id, plan_id });
    await buildPlanItem(app.build, { org_id, product_id, plan_id, proposed_by: by });

    const { id: run_id } = await buildRun(app.build, { org_id });
    await buildProductProfile(app.build, { org_id, product_id, version: 1, run_id });
    await buildProductProfile(app.build, { org_id, product_id, version: 2, saved_by: by });

    const { id: mailbox_id } = await buildMailbox(app.build, {
      org_id,
      owner_member_id: by,
      connection_id: (await buildConnection(app.build, { org_id, provider: 'gmail' })).id,
    });
    const { id: lead_id } = await buildLead(app.build, { org_id, product_id });
    const { id: thread_id } = await buildMailThread(app.build, { org_id, mailbox_id, lead_id });
    for (const sorted_by of ['model', 'model', 'person', 'header_rule']) {
      await buildMailMessage(app.build, { org_id, thread_id, sorted_by, sorted_at: app.clock.now() });
    }

    const signals = async (of: (typeof modelTasks)[number]['key']) => (await get({ task: of })).signals;
    expect(await signals('reviewer.second')).toEqual([
      { signal: 'disagreed', count: 2, of: 3, mean_distance: null },
      { signal: 'approved_anyway', count: 1, of: 2, mean_distance: null },
      { signal: 'taken_down', count: 0, of: 0, mean_distance: null },
      { signal: 'not_run', count: 1, of: 4, mean_distance: null },
    ]);
    expect(await signals('listener.score')).toEqual([
      { signal: 'dismissed', count: 1, of: 2, mean_distance: null },
    ]);
    expect(await signals('planner.plan')).toEqual([
      { signal: 'disputed', count: 1, of: 2, mean_distance: null },
    ]);
    expect(await signals('learner.profile')).toEqual([
      { signal: 'changed', count: 1, of: 1, mean_distance: null },
    ]);
    expect(await signals('sorter.classify')).toEqual([
      { signal: 'corrected', count: 1, of: 3, mean_distance: null },
    ]);
    // Tidewater has a route of its own for this task, and none of these.
    expect((await get({ task: 'planner.plan', org_id: tidewater.id })).signals).toEqual([
      { signal: 'disputed', count: 0, of: 0, mean_distance: null },
    ]);
  });

  test('says of each pair what became of its own work', async () => {
    const org_id = codonic.id;
    const now = app.clock.now();
    const by = people.omar.membershipId;
    const { id: product_id } = await buildProduct(app.build, { org_id });
    const { id: venue_id } = await buildVenue(app.build);
    /** A run whose last answer for the task came of one pair, after a first answer of another. */
    const workOf = async (of: Task, provider: 'anthropic' | 'gemini') => {
      const { id: run_id } = await buildRun(app.build, { org_id });
      const call = { org_id, run_id, task: of };
      await buildModelCall(app.build, {
        ...call,
        provider: 'other',
        model: 'first',
        created_at: ago(minute),
      });
      const last = await buildModelCall(app.build, {
        ...call,
        provider,
        model: `${provider}-writes`,
        created_at: ago(1000),
      });
      return { run_id, call_id: last.id };
    };
    const signal = async (of: Task, name: string, provider: string) =>
      (await get({ task: of })).numbers
        .find((row) => row.provider === provider && row.model === `${provider}-writes`)
        ?.signals.find((one) => one.signal === name);

    // A draft that a person wrote anew in part, and one that was left as it was.
    const draftBy = async (provider: 'anthropic' | 'gemini', body: string, mine: string | null) => {
      const { run_id } = await workOf('drafter.write', provider);
      const { draft, version } = await buildDraft(app.build, { org_id, product_id, venue_id, body });
      await asPlatform((trx) =>
        trx.updateTable('draft_versions').set({ run_id }).where('id', '=', version.id).execute(),
      );
      if (mine !== null) {
        await app.build.row('draft_versions', {
          org_id,
          draft_id: draft.id,
          version: 2,
          author_kind: 'person',
          author_id: by,
          body: mine,
          check_state: 'not_run',
        });
      }
      return version;
    };
    const text = 'We built a small tool that reads a sequence and names its parts';
    const edited = await draftBy('anthropic', text, `${text} in a second`);
    await draftBy('gemini', text, null);
    const distance = await signal('drafter.write', 'rewritten', 'anthropic');
    expect(distance).toMatchObject({ count: 1, of: 1 });
    expect(distance?.mean_distance).toBeGreaterThan(0);
    expect(distance?.mean_distance).toBeLessThan(0.5);
    expect(await signal('drafter.write', 'rewritten', 'gemini')).toEqual({
      signal: 'rewritten',
      count: 0,
      of: 1,
      mean_distance: 0,
    });

    // The Reviewer passed both. A person sent one of them back.
    for (const provider of ['anthropic', 'gemini'] as const) {
      const { run_id } = await workOf('reviewer.check', provider);
      const { version } = await buildDraft(app.build, { org_id, product_id, venue_id });
      await asPlatform((trx) =>
        trx
          .updateTable('guardrail_checks')
          .set({ run_id, ran_at: now })
          .where('draft_version_id', '=', version.id)
          .where('check_key', '=', 'reviewer')
          .execute(),
      );
      if (provider === 'gemini') continue;
      await buildApproval(app.build, {
        org_id,
        product_id,
        draft_version_id: version.id,
        state: 'sent_back',
        decided_by: by,
        decided_at: now,
        decided_channel: 'app',
        decided_session_id: product_id,
        decision_note: 'It names a wrong number',
      });
    }
    expect(await signal('reviewer.check', 'found_after', 'anthropic')).toMatchObject({ count: 1, of: 1 });
    expect(await signal('reviewer.check', 'found_after', 'gemini')).toMatchObject({ count: 0, of: 1 });

    // A text that left under a standing approval, which its place took down.
    const second = await workOf('reviewer.second', 'gemini');
    const standing = await buildStandingApproval(app.build, { org_id, product_id, venue_id });
    const out = await buildApproval(app.build, {
      org_id,
      product_id,
      state: 'approved',
      kind: 'standing',
      waits_because: null,
      standing_approval_id: standing.id,
      leaves_at: now,
      use_by: now,
      second_reader: 'agreed',
      second_reader_call_id: second.call_id,
      draft_version_id: edited.id,
    });
    await buildPlacement(app.build, {
      org_id,
      product_id,
      venue_id,
      approval_id: out.id,
      state: 'removed',
      removed_at: now,
    });
    expect(await signal('reviewer.second', 'taken_down', 'gemini')).toMatchObject({ count: 1, of: 1 });

    // Two posts that the Operator said it made. One was not there.
    for (const [provider, state] of [
      ['anthropic', 'live'],
      ['gemini', 'not_found'],
    ] as const) {
      const { run_id } = await workOf('operator.act', provider);
      const { id: approval_id } = await buildApproval(app.build, { org_id, product_id });
      await buildBrowserSession(app.build, { org_id, run_id, approval_id, state: 'finished' });
      await buildPlacement(app.build, {
        org_id,
        product_id,
        venue_id,
        approval_id,
        route: 'browser',
        state,
        ...(state === 'live' ? { live_verified_at: now, verified_by: 'listener' } : {}),
      });
    }
    expect(await signal('operator.act', 'not_there', 'anthropic')).toMatchObject({ count: 0, of: 1 });
    expect(await signal('operator.act', 'not_there', 'gemini')).toMatchObject({ count: 1, of: 1 });

    const scored = await workOf('listener.score', 'gemini');
    await buildOpportunity(app.build, {
      org_id,
      product_id,
      venue_id: (await buildVenue(app.build)).id,
      scored_at: now,
      scored_run_id: scored.run_id,
      state: 'dismissed',
      dismissed_by: by,
    });
    expect(await signal('listener.score', 'dismissed', 'gemini')).toMatchObject({ count: 1, of: 1 });
    expect(await signal('listener.score', 'dismissed', 'anthropic')).toBeUndefined();
  });

  test('refuses a version that is not there', async () => {
    expect(await app.staff.support.refused('model.route_get', { task, version: 99 })).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('model.route_history', () => {
  test('says what each version changed, and who changed it and why', async () => {
    const [newest, oldest] = (await history({ task })).filter(({ state }) => state !== 'draft');
    expect(newest).toMatchObject({
      version: 3,
      changed_by: staff.admin.email,
      note,
      compared_with: 1,
      changes: [{ what: 'deadline_ms', place: null, before: expect.any(String), after: '45000' }],
    });
    expect(oldest).toMatchObject({ version: 1, changed_by: null, compared_with: null, changes: [] });
  });

  test('puts two versions side by side', async () => {
    const { route } = await get({ task });
    const turned = [...route.pairs].reverse().map(({ provider, model }) => ({ provider, model }));
    await buildModelRoute(app.build, { task, version: 4, draft: true, pairs: pairs(...turned) });
    const [newer, older] = await history({ task, versions: [3, 4] });
    expect([newer?.version, older?.version].sort()).toEqual([3, 4]);
    const compared = [newer, older].find((one) => one?.version === 4);
    expect(compared).toMatchObject({ compared_with: 3 });
    expect(compared?.changes.filter(({ what }) => what === 'pair').map(({ place }) => place)).toEqual([0, 1]);
    for (const input of [{ versions: [3, 4] }, { task, versions: [3, 3] }]) {
      expect(await app.staff.support.refused('model.route_history', input)).toMatchObject({
        field: 'versions',
      });
    }
    expect(await app.staff.support.refused('model.route_history', { task, versions: [3, 99] })).toMatchObject(
      { reason: 'not_found' },
    );
  });

  test('has what is on watch, for 28 days', async () => {
    // A changed deadline is no promotion, of the platform's route or of an organization's.
    expect(await history({ on_watch: true })).toEqual([]);
    expect(await history({ on_watch: true, org_id: codonic.id })).toEqual([]);
    const of = 'sorter.classify' as const;
    const draft = await app.staff.admin.ok('model.route_draft_save', {
      task: of,
      pairs: [{ provider: 'gemini', tier: 'most_capable' }],
      note,
    });
    await evaluated(of, draft.pairs);
    const until = new Date(app.clock.now().getTime() + 28 * 24 * 60 * minute).toISOString();
    const { route } = await app.staff.admin.ok('model.route_set', { task: of, version: draft.version });
    expect(route).toMatchObject({ promoted_at: app.clock.now().toISOString(), watched_until: until });
    // A deadline that changes on the way does not begin the 28 days again.
    await app.clock.advance(minute);
    const later = await app.staff.admin.ok('model.task_update', { task: of, deadline_ms: 31_000, note });
    expect(later).toMatchObject({ promoted_at: route.promoted_at, watched_until: until });
    expect((await history({ on_watch: true })).map((one) => [one.task, one.version])).toEqual([
      [of, later.version],
    ]);
  });

  test('goes through the versions of every task in pages', async () => {
    const all = await history({ limit: 100 });
    expect(all.length).toBeGreaterThan(modelTasks.length);
    const first = await app.staff.support.ok('model.route_history', { limit: 5 });
    const second = await app.staff.support.ok('model.route_history', {
      limit: 5,
      cursor: first.next_cursor ?? '',
    });
    expect([...first.items, ...second.items].map(({ id }) => id)).toEqual(
      all.slice(0, 10).map(({ id }) => id),
    );
  });
});

const asPlatform = <T>(work: Parameters<typeof app.owner.transaction<T>>[1]) =>
  app.owner.transaction({ kind: 'job', app: 'admin' }, work);
type Task = (typeof modelTasks)[number]['key'];
interface WrittenPair {
  provider: string;
  model: string;
  settings?: { effort: string | null; max_output_tokens: number | null };
}
const settingsOf = ({ settings }: WrittenPair) =>
  Object.fromEntries(Object.entries(settings ?? {}).filter(([, value]) => value !== null));

/** A whole run of the suite for each of the pairs, which passed unless it says otherwise. */
async function evaluated(
  of: Task,
  list: readonly WrittenPair[],
  result: { passed?: boolean; must_pass_failures?: number; finished_at?: Date; whole_suite?: boolean } = {},
): Promise<string[]> {
  const suite = await asPlatform((trx) =>
    trx.selectFrom('evaluations').select('id').where('task', '=', of).executeTakeFirst(),
  );
  const { id: evaluation_id } = suite ?? (await buildEvaluation(app.build, { task: of }));
  const ids: string[] = [];
  const { whole_suite = true, ...rest } = result;
  for (const pair of list) {
    const { id } = await buildEvalRun(app.build, {
      evaluation_id,
      task: of,
      candidate: JSON.stringify({
        provider: pair.provider,
        model: pair.model,
        settings: settingsOf(pair),
        whole_suite,
      }),
      passed: true,
      must_pass_failures: 0,
      finished_at: app.clock.now(),
      ...rest,
    });
    ids.push(id);
  }
  return ids;
}

/** Requests of a shadow run with both answers, graded as asked. The candidate was always the first. */
async function graded(
  shadow_run_id: string,
  grades: readonly ('first' | 'second' | 'same')[],
  difference = { cost_difference_micros: -1000, ms_difference: 500 },
  /** The pair of the candidate that answered. */
  by: { provider: string; model: string } | null = null,
): Promise<string[]> {
  const ids: string[] = [];
  for (const [n, grade] of grades.entries()) {
    const at = new Date(app.clock.now().getTime() + n);
    const org_id = n % 2 === 0 ? codonic.id : tidewater.id;
    const live = await buildModelCall(app.build, { org_id, created_at: at, duration_ms: 1000 });
    const tried = await buildModelCall(app.build, {
      ...(by === null ? {} : { provider: by.provider, model: by.model }),
      org_id: null,
      is_shadow: true,
      created_at: at,
      duration_ms: 1000 + difference.ms_difference,
      cost_micros: 5000 + difference.cost_difference_micros,
    });
    const call = await buildShadowCall(app.build, {
      shadow_run_id,
      org_id,
      live_call_id: live.id,
      live_call_at: at,
      candidate_call_id: tried.id,
      candidate_call_at: at,
      candidate_was_first: true,
      grade,
      graded_at: at,
      ...difference,
    });
    ids.push(call.id);
  }
  return ids;
}

describe('model.route_draft_save', () => {
  const of = 'learner.profile' as const;
  const strong = { provider: 'anthropic' as const, tier: 'most_capable' as const };
  const other = { provider: 'gemini' as const, tier: 'balanced' as const };
  const save = (
    input: Omit<Parameters<typeof app.staff.admin.ok<'model.route_draft_save'>>[1], 'task' | 'note'>,
  ) => app.staff.admin.ok('model.route_draft_save', { task: of, note, ...input });
  const refused = (input: Partial<Parameters<typeof app.staff.admin.ok<'model.route_draft_save'>>[1]>) =>
    app.staff.admin.refused('model.route_draft_save', { task: of, note, pairs: [strong], ...input });

  test('keeps a new version that serves nothing, with the models of the tiers', async () => {
    const { route: active } = await get({ task: of });
    const { models } = await app.staff.support.ok('model.list', {
      provider: 'anthropic',
      tier: 'most_capable',
    });
    const draft = await save({
      pairs: [{ ...strong, settings: { effort: 'high', max_output_tokens: 4000 } }, other],
    });
    expect(draft).toMatchObject({
      task: of,
      version: active.version + 1,
      state: 'draft',
      kind: 'fixed',
      deadline_ms: active.deadline_ms,
      retries: active.retries,
      is_starting_guess: false,
      changed_by: staff.admin.email,
      note,
      activated_at: null,
      rolls_back_to: null,
      pairs: [
        {
          provider: 'anthropic',
          tier: 'most_capable',
          model: models[0]?.model,
          settings: { effort: 'high' },
        },
        { provider: 'gemini', tier: 'balanced' },
      ],
      promotion: { is_met: false, missing: [{ place: 0, can_be_overridden: false }, { place: 1 }] },
    });
    expect((await get({ task: of })).active_version).toBe(active.version);
    expect(await get({ task: of, version: draft.version })).toMatchObject({
      route: { state: 'draft' },
      promotion: { is_met: false },
    });
    expect((await get({ task: of })).promotion).toBeNull();
  });

  test('a first own route starts from the deadline and the tries that serve the organization now', async () => {
    const task = 'drafter.brief' as const;
    await app.staff.admin.ok('model.task_update', { task, deadline_ms: 77_000, retries: 4, note });
    const draft = await app.staff.admin.ok('model.route_draft_save', {
      task,
      org_id: tidewater.id,
      pairs: [strong],
      note,
    });
    expect(draft).toMatchObject({ org_id: tidewater.id, deadline_ms: 77_000, retries: 4 });
  });

  test('changes a draft in its place, and the same again changes nothing', async () => {
    const draft = await save({ pairs: [strong] });
    const rule = { when: { input_tokens_from: 50_000 }, pair: 1 };
    const change = {
      version: draft.version,
      kind: 'rule' as const,
      pairs: [strong, other],
      rules: [rule],
      deadline_ms: 9000,
      retries: 0,
    };
    const changed = await save(change);
    expect(changed).toMatchObject({
      id: draft.id,
      version: draft.version,
      kind: 'rule',
      rules: [rule],
      deadline_ms: 9000,
      retries: 0,
    });
    expect(await save(change)).toEqual(changed);
  });

  test('refuses what would not serve', async () => {
    expect(await refused({ kind: 'rule' })).toMatchObject({ field: 'rules' });
    expect(await refused({ kind: 'decision' })).toMatchObject({ field: 'pairs' });
    expect(await refused({ kind: 'rule', rules: [{ when: { attempt_from: 2 }, pair: 4 }] })).toMatchObject({
      reason: 'invalid',
      field: 'rules',
    });
    expect(await refused({ kind: 'rule', rules: [{ when: {}, pair: 0 }] })).toMatchObject({
      reason: 'invalid',
    });
    expect(
      await refused({ kind: 'rule', rules: [{ when: { plans: ['no-such-plan'] }, pair: 0 }] }),
    ).toMatchObject({ field: 'rules', next: { text: expect.stringContaining('no-such-plan') } });
    expect(await refused({ pairs: [strong, strong] })).toMatchObject({ field: 'pairs' });
    expect(await refused({ pairs: [{ provider: 'anthropic', model: 'nothing' }] })).toMatchObject({
      field: 'pairs',
    });
    expect(await refused({ pairs: [{ provider: 'anthropic', tier: 'embedding' }] })).toMatchObject({
      field: 'pairs',
    });
    expect(
      await refused({ pairs: [{ ...strong, settings: { max_output_tokens: 90_000_000 } }] }),
    ).toMatchObject({
      field: 'pairs',
    });
    expect(await refused({ pairs: [{ provider: 'anthropic' }] })).toMatchObject({ reason: 'invalid' });
    expect(await refused({ pairs: [{ ...strong, model: 'one-and-the-other' }] })).toMatchObject({
      reason: 'invalid',
    });
    expect(await refused({ task: 'decide.route', kind: 'decision', pairs: [strong, other] })).toMatchObject({
      field: 'kind',
    });
    expect(await refused({ task: 'embed.text', org_id: codonic.id })).toMatchObject({ field: 'org_id' });
    expect(await refused({ version: 99 })).toMatchObject({ reason: 'not_found' });
    expect(await refused({ version: 1 })).toMatchObject({
      reason: 'state',
      next: { text: expect.stringContaining('active') },
    });
  });

  test('a draft that a shadow run tried stays as it was tried', async () => {
    const draft = await save({ pairs: [other, strong] });
    const shadow = await app.staff.admin.ok('model.shadow_start', {
      task: of,
      version: draft.version,
      cost_ceiling_micros: 1_000_000,
    });
    await app.staff.admin.ok('model.shadow_stop', { shadow_run_id: shadow.id });
    expect(await refused({ version: draft.version })).toMatchObject({
      reason: 'state',
      next: { operation: 'model.route_draft_save' },
    });
  });
});

describe('model.route_set and model.route_rollback', () => {
  const of = 'orchestrator.generalize' as const;
  const reason = 'It wrote worse than before';
  const other = { provider: 'gemini' as const, tier: 'most_capable' as const };
  const second = {
    provider: 'anthropic' as const,
    tier: 'balanced' as const,
    settings: { effort: 'low' as const },
  };
  const draftOf = (org_id?: string, task: Task = of) =>
    app.staff.admin.ok('model.route_draft_save', {
      task,
      pairs: [other, second],
      note,
      ...(org_id === undefined ? {} : { org_id }),
    });

  test('every pair has to have passed the whole suite in the last seven days', async () => {
    const draft = await draftOf();
    const set = { task: of, version: draft.version };
    const refused = () => app.staff.admin.refused('model.route_set', set);
    const missing = async () => (await get({ task: of, version: draft.version })).promotion?.missing ?? [];
    expect(await refused()).toMatchObject({ reason: 'state', next: { operation: 'evaluation.run' } });
    // One pair alone is not enough, nor is a part of the suite.
    await evaluated(of, draft.pairs.slice(0, 1));
    await evaluated(of, draft.pairs.slice(1), { whole_suite: false });
    expect(await missing()).toMatchObject([{ place: 1, can_be_overridden: false, eval_run_id: null }]);
    expect(await refused()).toMatchObject({ reason: 'state' });
    await evaluated(of, draft.pairs.slice(1), { finished_at: ago(8 * 24 * 60 * minute) });
    expect(await missing()).toMatchObject([
      { place: 1, can_be_overridden: true, why: expect.stringContaining('7 days') },
    ]);

    await app.clock.advance(1000);
    const [first] = await evaluated(of, draft.pairs);
    expect(await missing()).toEqual([]);
    expect(
      await app.staff.admin.refused('model.route_set', { ...set, eval_run_id: codonic.id }),
    ).toMatchObject({ field: 'eval_run_id' });
    const asked = JSON.stringify(await app.staff.admin.call('model.route_set', set, { confirm: false }));
    expect(asked).toContain(`Version ${draft.version} would serve ${of} for every organization`);
    const { route: before } = await get({ task: of });
    const answer = await app.staff.admin.ok('model.route_set', set);
    expect(answer).toMatchObject({
      route: {
        id: draft.id,
        state: 'active',
        gate: { eval_run_id: first, passed: true },
        override: null,
        is_starting_guess: false,
        activated_at: app.clock.now().toISOString(),
        rolls_back_to: before.version,
      },
      replaced: { id: before.id, version: before.version },
      ended_shadow_run_id: null,
    });
    expect((await get({ task: of, version: before.version })).route.state).toBe('earlier');
    expect((await app.audit('model.route_set')).at(-1)?.details).toMatchObject({
      before_version: before.version,
      after_version: draft.version,
      eval_run_id: first,
      is_overridden: false,
    });
    // The same again changes nothing.
    expect(await app.staff.admin.ok('model.route_set', set)).toMatchObject({ replaced: null });
  });

  test('a rollback returns to the version before without the gate, and no further than the first', async () => {
    const { route: now } = await get({ task: of });
    const asked = JSON.stringify(
      await app.staff.admin.call('model.route_rollback', { task: of, reason }, { confirm: false }),
    );
    expect(asked).toContain(`Version ${now.rolls_back_to} would serve ${of} again`);
    const back = await app.staff.admin.ok('model.route_rollback', { task: of, reason });
    expect(back).toMatchObject({
      route: { version: now.rolls_back_to, state: 'active', is_starting_guess: true, rolls_back_to: null },
      replaced: { version: now.version },
    });
    expect((await app.audit('model.route_rollback')).at(-1)).toMatchObject({
      reason,
      details: { before_version: now.version, after_version: now.rolls_back_to },
    });
    expect(await app.staff.admin.refused('model.route_rollback', { task: of, reason })).toMatchObject({
      reason: 'state',
    });
    // The version that was left says so, wherever it is read.
    const rolled_back = {
      at: app.clock.now().toISOString(),
      by: staff.admin.email,
      reason,
      to_version: now.rolls_back_to,
    };
    const versions = await history({ task: of });
    expect(versions.find(({ version }) => version === now.version)).toMatchObject({
      state: 'earlier',
      rolled_back,
    });
    expect(versions.find(({ state }) => state === 'active')).toMatchObject({ rolled_back: null });
    expect((await get({ task: of, version: now.version })).route).toMatchObject({ rolled_back });
    // Served again, it is no longer rolled back.
    expect(
      (await app.staff.admin.ok('model.route_set', { task: of, version: now.version })).route,
    ).toMatchObject({ state: 'active', rolled_back: null });
    await app.staff.admin.ok('model.route_rollback', { task: of, reason });
  });

  test('a draft is compared with the version that serves, also after a rollback', async () => {
    const { route: live } = await get({ task: of });
    const draft = await app.staff.admin.ok('model.route_draft_save', {
      task: of,
      pairs: live.pairs.map(({ provider, model, settings }) => ({
        provider: provider as 'anthropic' | 'gemini',
        model,
        settings: settingsOf({ settings } as WrittenPair),
      })),
      deadline_ms: live.deadline_ms + 1000,
      note,
    });
    const row = (await history({ task: of })).find(({ version }) => version === draft.version);
    expect(row).toMatchObject({ compared_with: live.version, changes: [{ what: 'deadline_ms' }] });
    expect(row?.changes).toHaveLength(1);
  });

  test('the version before is the one that served, whatever its number', async () => {
    const older = await draftOf();
    const newer = await draftOf();
    await evaluated(of, older.pairs);
    await app.staff.admin.ok('model.route_set', { task: of, version: newer.version });
    const { route } = await app.staff.admin.ok('model.route_set', { task: of, version: older.version });
    expect(route.rolls_back_to).toBe(newer.version);
    const [row] = (await history({ task: of })).filter(({ version }) => version === older.version);
    expect(row).toMatchObject({ compared_with: newer.version });
    const back = await app.staff.admin.ok('model.route_rollback', { task: of, reason });
    expect(back.route?.version).toBe(newer.version);
  });

  test("only the owner's reason stands in for the gate, and never for a case that must pass", async () => {
    const task = 'chat.summarize' as const;
    const draft = await draftOf(undefined, task);
    const set = { task, version: draft.version, override_reason: 'The provider retires the old model' };
    await evaluated(task, draft.pairs, { passed: false, must_pass_failures: 1 });
    expect(await app.staff.owner.refused('model.route_set', set)).toMatchObject({ reason: 'state' });
    await app.clock.advance(1000);
    await evaluated(task, draft.pairs, { passed: false });
    expect(await app.staff.admin.refused('model.route_set', set)).toMatchObject({ reason: 'role' });
    const asked = JSON.stringify(await app.staff.owner.call('model.route_set', set, { confirm: false }));
    expect(asked).toContain('not evaluated');
    const override = { reason: set.override_reason, by: staff.owner.email, is_evaluated_since: false };
    const counts = async () => (await app.staff.support.ok('model.task_list', {})).counts;
    const before = await counts();
    // Nothing was proven, so it stays the guess that it replaces.
    expect((await app.staff.owner.ok('model.route_set', set)).route).toMatchObject({
      override,
      is_starting_guess: true,
    });
    expect(await counts()).toMatchObject({ tuned: before.tuned, starting_guess: before.starting_guess });
    // The mark goes when each pair passed after all.
    await app.clock.advance(1000);
    await evaluated(task, draft.pairs.slice(0, 1));
    expect((await get({ task })).route.override).toMatchObject({ is_evaluated_since: false });
    await evaluated(task, draft.pairs.slice(1));
    expect((await get({ task })).route).toMatchObject({
      override: { is_evaluated_since: true },
      is_starting_guess: false,
    });
    expect(await counts()).toMatchObject({
      tuned: before.tuned + 1,
      starting_guess: before.starting_guess - 1,
    });
    // Another deadline keeps the pairs, and so what is known of them.
    await app.clock.advance(1000);
    expect(await app.staff.admin.ok('model.task_update', { task, deadline_ms: 33_000, note })).toMatchObject({
      override: { ...override, is_evaluated_since: true },
      is_starting_guess: false,
    });
  });

  test('an organization gets a route of its own, and its first one goes back to the platform', async () => {
    const task = 'drafter.brief' as const;
    const draft = await draftOf(codonic.id, task);
    expect(draft).toMatchObject({ org_id: codonic.id, version: 1 });
    const set = { task, org_id: codonic.id, version: 1 };
    expect(await app.staff.admin.refused('model.route_set', set)).toMatchObject({ reason: 'state' });
    // No shadow run is asked, as one is always held against the platform's route.
    await evaluated(task, draft.pairs);
    expect(await app.staff.admin.ok('model.route_set', set)).toMatchObject({
      route: { org_id: codonic.id, state: 'active', rolls_back_to: null },
      replaced: null,
    });
    expect((await get({ task })).route.org_id).toBeNull();
    const back = { task, org_id: codonic.id, reason };
    expect(
      JSON.stringify(await app.staff.admin.call('model.route_rollback', back, { confirm: false })),
    ).toContain("the platform's route serves it again");
    expect(await app.staff.admin.ok('model.route_rollback', back)).toMatchObject({
      route: null,
      replaced: { org_id: codonic.id, version: 1 },
    });
    // Nothing of its own served before, so it went back to no version.
    expect(await history({ task, org_id: codonic.id })).toMatchObject([
      { version: 1, rolled_back: { reason, by: staff.admin.email, to_version: null } },
    ]);
    expect(await app.staff.admin.refused('model.route_rollback', back)).toMatchObject({
      reason: 'not_found',
    });
  });

  test('a version whose models are gone is neither set nor returned to', async () => {
    const pairsOf = pairs({ provider: 'anthropic', model: 'retired-model' });
    const gone = await buildModelRoute(app.build, { task: of, version: 90, pairs: pairsOf });
    expect(await app.staff.admin.refused('model.route_set', { task: of, version: 90 })).toMatchObject({
      reason: 'state',
      next: { operation: 'model.route_draft_save' },
    });
    await asPlatform((trx) =>
      trx
        .updateTable('model_routes')
        .set({ previous_id: gone.id })
        .where('task', '=', of)
        .where('active', '=', true)
        .execute(),
    );
    expect(await app.staff.admin.refused('model.route_rollback', { task: of, reason })).toMatchObject({
      reason: 'state',
    });
  });

  test('another model of vectors has all of the knowledge embedded again', async () => {
    const { route } = await get({ task: 'embed.text' });
    const { models } = await app.staff.support.ok('model.list', { provider: 'gemini', tier: 'embedding' });
    const entry = models[0];
    if (entry === undefined) throw new Error('No model makes vectors');
    await app.staff.admin.ok('model.save', {
      provider: 'gemini',
      model: 'other-vectors',
      tier: 'embedding',
      capabilities: entry.capabilities,
    });
    for (const { token_kind, is_batch, price_per_million_micros } of entry.prices) {
      const price = { token_kind, is_batch, price_per_million_micros, starts_on: '2027-01-01' };
      await app.staff.admin.ok('price.set', { provider: 'gemini', model: 'other-vectors', ...price });
    }
    const draft = await app.staff.admin.ok('model.route_draft_save', {
      task: 'embed.text',
      pairs: [{ provider: 'gemini', model: 'other-vectors' }],
      note,
    });
    await evaluated('embed.text', draft.pairs);
    const before = app.fakes.jobs.of('knowledge.embed').length;
    await app.staff.admin.ok('model.route_set', { task: 'embed.text', version: draft.version });
    expect(app.fakes.jobs.of('knowledge.embed').slice(before)).toMatchObject([{ payload: {} }]);
    const back = await app.staff.admin.ok('model.route_rollback', { task: 'embed.text', reason });
    expect(back.route?.id).toBe(route.id);
    expect(app.fakes.jobs.of('knowledge.embed').length).toBeGreaterThan(before);
  });
});

describe('a shadow run', () => {
  const of = 'researcher.report' as const;
  const candidate = { provider: 'gemini' as const, tier: 'most_capable' as const };
  const draftOf = () => app.staff.admin.ok('model.route_draft_save', { task: of, pairs: [candidate], note });
  const start = (version: number, task: Task = of) =>
    app.staff.admin.ok('model.shadow_start', { task, version, cost_ceiling_micros: 5_000_000 });
  const shown = (shadow_run_id: string, requests?: number) =>
    app.staff.support.ok('model.shadow_get', {
      shadow_run_id,
      ...(requests === undefined ? {} : { requests }),
    });

  test('is asked of the tasks that the promotion asks one of', async () => {
    const at = app.clock.now();
    for (const { key } of modelTasks) {
      const pair = { provider: 'anthropic', model: 'only-for-this-test' };
      await evaluated(key, [pair]);
      const { allowed } = await asPlatform((trx) =>
        mayPromote(trx, { task: key, ...pair, settings: {}, instructionVersionId: null, now: at }),
      );
      expect([key, canBeShadowed(key)]).toEqual([key, !allowed]);
    }
  });

  test('starts on a draft beside what serves, for a week', async () => {
    const draft = await draftOf();
    const { route: live } = await get({ task: of });
    const answer = await app.staff.admin.call('model.shadow_start', {
      task: of,
      version: draft.version,
      cost_ceiling_micros: 5_000_000,
    });
    expect(answer).toMatchObject({
      status: 'ok',
      data: {
        task: of,
        is_running: true,
        candidate: { kind: 'route', id: draft.id, route: { version: draft.version } },
        live: { id: live.id },
        live_share: 0.2,
        cost_ceiling_micros: 5_000_000,
        spent_micros: 0,
        started_at: app.clock.now().toISOString(),
        started_by: staff.admin.email,
        ends_at: new Date(app.clock.now().getTime() + 7 * 24 * 60 * minute).toISOString(),
        ended_at: null,
        how_ended: null,
        comparison: {
          sampled: 0,
          verdict: 'too_few',
          still_needed: 20,
          win_share: null,
          live: { cost_per_call_micros: null, late: 0 },
        },
        by_day: [],
        requests: [],
        promotion: { is_met: false },
      },
      show: { result: { screen: 'AdminEvaluations', params: { task: of } } },
    });
    const again = { task: of, version: draft.version, cost_ceiling_micros: 1 };
    expect(await app.staff.admin.refused('model.shadow_start', again)).toMatchObject({
      reason: 'state',
      next: { operation: 'model.shadow_stop' },
    });
    expect(await app.staff.support.ok('model.shadow_get', { task: of })).toMatchObject({ is_running: true });
  });

  test('refuses what is no draft, a task that is never sampled, and more than a week', async () => {
    const refused = (input: Partial<Parameters<typeof app.staff.admin.ok<'model.shadow_start'>>[1]>) =>
      app.staff.admin.refused('model.shadow_start', {
        task: 'planner.plan',
        version: 1,
        cost_ceiling_micros: 1,
        ...input,
      });
    expect(await refused({})).toMatchObject({
      reason: 'state',
      next: { text: expect.stringContaining('active') },
    });
    expect(await refused({ version: 99 })).toMatchObject({ reason: 'not_found' });
    expect(await refused({ days: 8 })).toMatchObject({ reason: 'invalid' });
    const mail = await app.staff.admin.ok('model.route_draft_save', {
      task: 'sorter.classify',
      pairs: [candidate],
      note,
    });
    expect(await refused({ task: 'sorter.classify', version: mail.version })).toMatchObject({
      reason: 'invalid',
      field: 'task',
    });
  });

  test('tries a version of a base that does not serve yet, and no other layer', async () => {
    const layer = await asPlatform((trx) =>
      trx
        .selectFrom('instructions')
        .select(['id', 'current_version_id'])
        .where('org_id', 'is', null)
        .where('layer', '=', 'platform')
        .where('agent_type', '=', 'planner')
        .where('locked', '=', false)
        .executeTakeFirstOrThrow(),
    );
    const base = await buildInstructionVersion(app.build, { org_id: null, instruction_id: layer.id });
    const cost_ceiling_micros = 5_000_000;
    const refused = (input: { task: 'planner.plan' | 'drafter.write'; version?: number }, id?: string) =>
      app.staff.admin.refused('model.shadow_start', {
        ...input,
        ...(id === undefined ? {} : { instruction_version_id: id }),
        cost_ceiling_micros,
      });
    expect(await refused({ task: 'planner.plan' })).toMatchObject({ field: 'version' });
    expect(await refused({ task: 'planner.plan', version: 1 }, base.id)).toMatchObject({ field: 'version' });
    expect(await refused({ task: 'drafter.write' }, base.id)).toMatchObject({ field: 'task' });
    expect(await refused({ task: 'planner.plan' }, layer.current_version_id ?? '')).toMatchObject({
      reason: 'state',
    });
    const run = await app.staff.admin.ok('model.shadow_start', {
      task: 'planner.plan',
      instruction_version_id: base.id,
      cost_ceiling_micros,
    });
    expect(run).toMatchObject({ is_running: true, candidate: { kind: 'instruction', id: base.id } });
    await app.staff.admin.ok('model.shadow_stop', { shadow_run_id: run.id });
  });

  test('has the comparison, what each side cost, and no text', async () => {
    const { id } = await app.staff.support.ok('model.shadow_get', { task: of });
    const [won] = await graded(id, ['first'], { cost_difference_micros: 9000, ms_difference: 200_000_000 });
    await graded(id, ['first', 'second', 'same']);
    await buildShadowCall(app.build, { shadow_run_id: id, org_id: codonic.id });
    const run = await shown(id);
    expect(run.comparison).toMatchObject({
      sampled: 5,
      graded: 4,
      wins: 2,
      ties: 1,
      losses: 1,
      verdict: 'too_few',
      still_needed: 16,
      live: { cost_per_call_micros: 5000, median_ms: 1000, late: 0 },
      candidate: { cost_per_call_micros: 6500, median_ms: 1500, nine_in_ten_ms: 200_001_000, late: 1 },
      cost_difference_micros: 1500,
    });
    expect(run.by_day).toEqual([{ day: app.clock.now().toISOString().slice(0, 10), sampled: 5 }]);
    expect(run.requests).toHaveLength(5);
    expect(run.requests.map(({ better }) => better).sort()).toEqual(
      ['candidate', 'candidate', 'live', 'same', null].sort(),
    );
    expect(run.requests.find(({ better }) => better === null)).toMatchObject({
      input_tokens: null,
      candidate_outcome: null,
    });
    expect(run.differed_most[0]).toMatchObject({
      id: won,
      better: 'candidate',
      org_id: codonic.id,
      input_tokens: 1000,
      output_tokens: 200,
      candidate_outcome: 'ok',
      cost_difference_micros: 9000,
    });
    expect(run.differed_most.every(({ better }) => better === 'candidate' || better === 'live')).toBe(true);
    expect((await shown(id, 2)).requests).toHaveLength(2);
    const scoped = await app.staff.scoped.ok('model.shadow_get', { shadow_run_id: id });
    expect(scoped.comparison.sampled).toBe(5);
    expect(new Set(scoped.requests.map(({ org_id }) => org_id)).size).toBe(1);
  });

  test('stops by hand, and the answers it kept go', async () => {
    const { id, candidate: tried } = await app.staff.support.ok('model.shadow_get', { task: of });
    const { id: run_id } = await buildRun(app.build, { org_id: codonic.id });
    const { id: shadow_call_id } = await buildShadowCall(app.build, {
      shadow_run_id: id,
      org_id: codonic.id,
    });
    const kept = await buildRunContent(app.build, {
      org_id: codonic.id,
      run_id,
      is_shadow: true,
      shadow_call_id,
    });
    const own = await buildRunContent(app.build, { org_id: codonic.id, run_id });
    const stopped = await app.staff.admin.ok('model.shadow_stop', { shadow_run_id: id });
    expect(stopped).toMatchObject({
      is_running: false,
      how_ended: 'by_hand',
      ended_by: staff.admin.email,
      ended_at: app.clock.now().toISOString(),
      comparison: { graded: 4 },
    });
    expect(await app.find('run_content', kept.id)).toBeUndefined();
    expect(await app.find('run_content', own.id)).toBeDefined();
    expect(await app.staff.admin.ok('model.shadow_stop', { shadow_run_id: id })).toEqual(stopped);

    // A run with too few graded requests carries no candidate, and one that lost does not either.
    const version = tried.route?.version ?? 0;
    await evaluated(of, tried.route?.pairs ?? []);
    const missing = async () => (await get({ task: of, version })).promotion?.missing ?? [];
    expect(await missing()).toMatchObject([
      { place: 0, why: expect.stringContaining('16 more graded'), can_be_overridden: true },
    ]);
    expect(await app.staff.admin.refused('model.route_set', { task: of, version })).toMatchObject({
      reason: 'state',
      next: { operation: 'model.shadow_start' },
    });
    await graded(
      id,
      Array.from({ length: 30 }, () => 'second' as const),
    );
    expect(await missing()).toMatchObject([{ why: expect.stringContaining('lost') }]);
    await graded(
      id,
      Array.from({ length: 90 }, () => 'first' as const),
    );
    expect(await missing()).toEqual([]);
  });

  test('carries to another route only the pairs that answered in it', async () => {
    const task = 'planner.plan' as const;
    const spare = { provider: 'gemini' as const, tier: 'balanced' as const };
    const save = (list: (typeof candidate | typeof spare)[]) =>
      app.staff.admin.ok('model.route_draft_save', { task, pairs: list, note });
    const both = await save([candidate, spare]);
    const run = await start(both.version, task);
    const [first, second] = both.pairs;
    if (first === undefined || second === undefined) throw new Error('The draft has one pair');
    const wins = Array.from({ length: 25 }, () => 'first' as const);
    await graded(run.id, wins, undefined, first);
    await app.staff.admin.ok('model.shadow_stop', { shadow_run_id: run.id });
    await evaluated(task, both.pairs);
    // The candidate itself was tried as it is: its second pair answers when the first is down.
    expect((await get({ task, version: both.version })).promotion).toMatchObject({ is_met: true });
    expect((await save([candidate])).promotion).toMatchObject({ is_met: true });

    const alone = await save([spare]);
    expect(alone.promotion).toMatchObject({
      is_met: false,
      missing: [
        {
          place: 0,
          needs: 'shadow_run',
          can_be_overridden: true,
          why: expect.stringContaining('answered 0 graded requests'),
        },
      ],
    });
    const set = { task, version: alone.version };
    expect(await app.staff.admin.refused('model.route_set', set)).toMatchObject({ reason: 'state' });
    await graded(run.id, wins, undefined, second);
    expect((await get(set)).promotion).toMatchObject({ is_met: true });
    // And it is held against its own answers, not against those of the first pair.
    await graded(
      run.id,
      Array.from({ length: 80 }, () => 'second' as const),
      undefined,
      second,
    );
    expect((await get(set)).promotion?.missing).toMatchObject([{ why: expect.stringContaining('lost') }]);
  });

  test('ends when its candidate or another version is made active', async () => {
    const { candidate: tried } = await app.staff.support.ok('model.shadow_get', { task: of });
    const running = await start((await draftOf()).version);
    const version = tried.route?.version ?? 0;
    const answer = await app.staff.owner.ok('model.route_set', {
      task: of,
      version,
      // The last run of the same pair is the one that runs still.
      override_reason: 'The first run was won already',
    });
    expect(answer).toMatchObject({ ended_shadow_run_id: running.id, route: { version } });
    expect(await shown(running.id)).toMatchObject({ is_running: false, how_ended: 'by_hand' });
  });

  test('of an instruction goes on beside the new route', async () => {
    const instruction = await asPlatform((trx) =>
      trx.selectFrom('instruction_versions').select('id').limit(1).executeTakeFirstOrThrow(),
    );
    const { route } = await get({ task: of });
    const run = await buildShadowRun(app.build, {
      task: of,
      candidate_route_id: null,
      candidate_instruction_version_id: instruction.id,
      live_route_id: route.id,
    });
    const back = await app.staff.admin.ok('model.route_rollback', { task: of, reason: note });
    expect(back.ended_shadow_run_id).toBeNull();
    expect(await shown(run.id)).toMatchObject({
      is_running: true,
      candidate: { kind: 'instruction', id: instruction.id, route: null },
      live: { id: back.route?.id },
      promotion: null,
    });
    await app.staff.admin.ok('model.shadow_stop', { shadow_run_id: run.id });
  });

  test('is named by its id or its task, and has to be there', async () => {
    for (const input of [{}, { shadow_run_id: codonic.id, task: of }]) {
      expect(await app.staff.support.refused('model.shadow_get', input)).toMatchObject({
        field: 'shadow_run_id',
      });
    }
    const absent = { reason: 'not_found' };
    expect(await app.staff.support.refused('model.shadow_get', { task: 'embed.text' })).toMatchObject(absent);
    const shadow_run_id = codonic.id;
    expect(await app.staff.support.refused('model.shadow_get', { shadow_run_id })).toMatchObject(absent);
    expect(await app.staff.admin.refused('model.shadow_stop', { shadow_run_id })).toMatchObject(absent);
  });
});

test('a route that a model decides says when the choosing costs too much', async () => {
  const of = 'auditor.check' as const;
  const { id: run_id } = await buildRun(app.build, { org_id: codonic.id });
  const { id: run_step_id } = await buildRunStep(app.build, { org_id: codonic.id, run_id });
  await asPlatform((trx) =>
    trx
      .updateTable('model_routes')
      .set({ kind: 'decision' })
      .where('task', '=', of)
      .where('active', '=', true)
      .execute(),
  );
  const at = { org_id: codonic.id, run_step_id, created_at: app.clock.now() };
  const costs = async () => (await get({ task: of })).problems.filter(({ why }) => why.includes('Choosing'));
  await buildModelCall(app.build, { ...at, task: of, route_kind: 'decision', cost_micros: 10_000 });
  await buildModelCall(app.build, { ...at, task: 'decide.route', cost_micros: 900 });
  expect(await costs()).toEqual([]);
  await buildModelCall(app.build, { ...at, task: 'decide.route', cost_micros: 1300 });
  expect(await costs()).toMatchObject([{ place: null, refuses: false }]);
});

/** A draft of a task that is never sampled, whose pairs passed. */
async function readyDraft() {
  const task = 'orchestrator.generalize' as const;
  const draft = await app.staff.admin.ok('model.route_draft_save', {
    task,
    pairs: [{ provider: 'gemini', tier: 'balanced' }],
    note,
  });
  await evaluated(task, draft.pairs);
  return { task, version: draft.version };
}
async function shadowed() {
  const task = 'learner.profile' as const;
  await asPlatform((trx) =>
    trx
      .updateTable('shadow_runs')
      .set({ ended_at: app.clock.now(), how_ended: 'end_date' })
      .where('task', '=', task)
      .where('ended_at', 'is', null)
      .execute(),
  );
  const draft = await app.staff.admin.ok('model.route_draft_save', {
    task,
    pairs: [{ provider: 'gemini', tier: 'balanced' }],
    note,
  });
  return { task, version: draft.version, cost_ceiling_micros: 1_000_000 };
}

let next = 50_000;
conforms('admin', 'model', () => app, {
  'model.list': () => ({}),
  'model.save': () => {
    next += 1;
    return {
      provider: 'anthropic',
      model: `model-${next}`,
      tier: 'fast',
      capabilities,
    };
  },
  'model.task_list': () => ({}),
  'model.task_update': () => {
    next += 1;
    return { task, deadline_ms: next, note };
  },
  'model.route_get': () => ({ task }),
  'model.route_history': () => ({ task }),
  'model.route_draft_save': () => {
    next += 1;
    return { task, pairs: [{ provider: 'anthropic', tier: 'balanced' }], deadline_ms: next, note };
  },
  'model.route_set': readyDraft,
  'model.route_rollback': async () => {
    const ready = await readyDraft();
    await app.staff.admin.ok('model.route_set', ready);
    return { task: ready.task, reason: note };
  },
  'model.shadow_start': shadowed,
  'model.shadow_stop': async () => {
    const { id } = await app.staff.admin.ok('model.shadow_start', await shadowed());
    return { shadow_run_id: id };
  },
  'model.shadow_get': async () => {
    const { id } = await app.staff.admin.ok('model.shadow_start', await shadowed());
    return { shadow_run_id: id };
  },
});
