/** The schedule, what a round costs, and the rounds. Chapter 10 sections 4.2 and 4.5, chapter 21 section 18. */
import { createTestApp, type TestApp } from '@superseo/api/testing';
import { buildBudget } from '@superseo/testing/builders/knowledge_agents';
import { buildPlatformSetting } from '@superseo/testing/builders/mcp_events_platform';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { callPricesKey, nextOpening } from '../../../../src/domain/samples/index.ts';
import {
  account,
  answer,
  aProduct,
  aSet,
  closedRound,
  dayMs,
  noAccounts,
  org_id,
  prompt,
  released,
  us,
} from './world.ts';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
const change = (work: Parameters<TestApp['owner']['transaction']>[1]) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, work);
beforeEach(() => noAccounts(app));
afterAll(() => app.close());

test('a round opens on the next day of its name', () => {
  const at = (day: string) => nextOpening(day, new Date('2027-01-12T09:00:00Z')).toISOString().slice(0, 10);
  expect([at('monday'), at('tuesday'), at('wednesday')]).toEqual(['2027-01-18', '2027-01-19', '2027-01-13']);
});

describe('sample.estimate', () => {
  test('counts the engines that can be read, at the planning figure', async () => {
    const { product, set } = await released(app, 3, { api_engines: [] });
    const first = await app.as.viewer.ok('sample.estimate', { product_id: product.id });
    // ChatGPT needs an account, and there is none.
    expect(first).toMatchObject({
      prompt_set_id: set.id,
      version: 1,
      prompts: 3,
      answers: 6,
      cost_micros: 42_000,
      window_cost_micros: 168_000,
      // The second runs begin six hours after the first, and three of them fit in one more.
      hours: 7,
      engines: [
        { engine: 'chatgpt', ready: false, why_not: 'no_account', answers: 0 },
        { engine: 'perplexity', ready: true, why_not: null, answers: 6, cost_from: 'planning_figure' },
      ],
      budgets: [],
      fits: true,
    });
    const chatgpt = async () =>
      (await app.as.viewer.ok('sample.estimate', { product_id: product.id })).engines[0];
    await account(app, 'chatgpt', { paused: true });
    expect((await chatgpt())?.why_not).toBe('account_paused');
    await account(app, 'chatgpt', { state: 'needs_sign_in' });
    expect((await chatgpt())?.why_not).toBe('needs_sign_in');
    await account(app, 'chatgpt');
    expect(await chatgpt()).toMatchObject({ ready: true, answers: 6 });
  });

  test('a second run of many prompts takes its own hours after the wait', async () => {
    const { product } = await released(app, 56, { engines: ['perplexity'] });
    // 112 conversations at 20 an hour are six hours, but the second 56 begin after six and take three.
    expect(await app.as.viewer.ok('sample.estimate', { product_id: product.id })).toMatchObject({
      answers: 112,
      hours: 9,
    });
  });

  test('an API reading needs no account, and what its call costs is data', async () => {
    const engines = ['chatgpt', 'claude'];
    const { product, set } = await released(app, 1, { api_engines: engines, engines });
    const read = () => app.as.viewer.ok('sample.estimate', { product_id: product.id, prompt_set_id: set.id });
    const price = await buildPlatformSetting(app.build, {
      key: callPricesKey,
      value: JSON.stringify({ chatgpt: 13_000 }),
    });
    // Two answers of ChatGPT at 1.3 cents a call and 0.7 to read, and two of Claude of which only the reading is known.
    expect(await read()).toMatchObject({
      answers: 4,
      cost_micros: 2 * 20_000 + 2 * 7_000,
      cost_is_whole: false,
      engines: [
        { engine: 'chatgpt', interface: 'api', ready: true, cost_micros: 40_000, cost_from: 'price_list' },
        { engine: 'claude', interface: 'api', ready: true, cost_micros: 14_000, cost_from: 'not_known' },
      ],
    });
    expect(
      (await app.as.viewer.ok('sample.schedule_get', { product_id: product.id })).next_round,
    ).toMatchObject({ cost_is_whole: false });
    const asked = await app.as.member.call('sample.run', { product_id: product.id });
    if (asked.status !== 'needs_confirm') throw new Error(JSON.stringify(asked));
    expect(asked.would.what).toContain('is not known, and comes on top');
    await change((trx) => trx.deleteFrom('platform_settings').where('id', '=', price.id).execute());
    expect((await read()).engines.map(({ cost_from }) => cost_from)).toEqual(['not_known', 'not_known']);
  });

  test('what it cannot count is refused', async () => {
    const { product, ids } = await released(app, 1);
    const other = await released(app, 1);
    const empty = await aProduct(app);
    const refusedFor = (input: Record<string, unknown>) =>
      app.as.viewer.refused('sample.estimate', { product_id: product.id, ...input } as never);
    expect(await refusedFor({ product_id: empty.id })).toMatchObject({ reason: 'state' });
    expect(await refusedFor({ prompt_set_id: other.set.id })).toMatchObject({ reason: 'not_found' });
    expect(await refusedFor({ prompt_id: other.ids[0] })).toMatchObject({
      reason: 'invalid',
      field: 'prompt_id',
    });
    expect(await refusedFor({ kind: 'fit' })).toMatchObject({ reason: 'invalid', field: 'kind' });
    expect(await refusedFor({ kind: 'best_of', prompt_id: ids[0] })).toMatchObject({ reason: 'invalid' });
  });
});

describe('the schedule', () => {
  test('says when the next round opens, or why it does not', async () => {
    const { product } = await released(app, 1);
    const read = () => app.as.viewer.ok('sample.schedule_get', { product_id: product.id });
    expect(await read()).toMatchObject({
      day: 'monday',
      setting: us,
      released_version: 1,
      runs_per_round: 2,
      next_round: {
        opens_at: '2027-01-18T00:00:00.000Z',
        version: 1,
        answers: 2,
        cost_micros: 14_000,
        will_open: true,
        why_not: null,
      },
      waits_for_release: null,
    });
    expect((await read()).engines.map(({ engine, on, ready }) => [engine, on, ready])).toEqual([
      ['chatgpt', true, false],
      ['perplexity', true, true],
      ['gemini', false, false],
      ['claude', false, false],
      ['ai_overviews', false, true],
    ]);
    await buildBudget(app.build, { org_id, product_id: product.id, period: 'month', amount_micros: 10_000 });
    expect((await read()).next_round).toMatchObject({ will_open: false, why_not: 'budget' });

    const why = async (id: string) =>
      (await app.as.viewer.ok('sample.schedule_get', { product_id: id })).next_round.why_not;
    const none = await aProduct(app);
    expect(await why(none.id)).toBe('not_released');
    expect(await why((await released(app, 1, { ends_on: '2027-01-18' })).product.id)).toBe('set_ends');
    expect(await why((await released(app, 1, { engines: ['claude'] })).product.id)).toBe('no_account');
    const paused = await aProduct(app, { paused: true, paused_at: app.build.at() });
    expect(await why(paused.id)).toBe('product_paused');
    const archived = await released(app, 1);
    await change((trx) =>
      trx.updateTable('products').set({ state: 'archived' }).where('id', '=', archived.product.id).execute(),
    );
    expect(await why(archived.product.id)).toBe('product_archived');
    // Its last release ended, and it says what it would be like once it is released again.
    const ended = await released(app, 2, { state: 'retired', ends_on: '2027-01-11', runs_per_round: 3 });
    expect(await app.as.viewer.ok('sample.schedule_get', { product_id: ended.product.id })).toMatchObject({
      released_version: null,
      runs_per_round: 3,
      next_round: { answers: 6, will_open: false, why_not: 'set_ends' },
    });
  });

  test('the day counts at once, and the runs and the engines with the next release', async () => {
    const { product, set, ids } = await released(app, 2);
    const [id = ''] = ids;
    const input = {
      product_id: product.id,
      day: 'friday' as const,
      runs_per_round: 3,
      prompt_runs: [{ prompt_id: id, runs: 4 }],
      engines: ['perplexity', 'claude'] as ('perplexity' | 'claude')[],
      api_engines: ['claude'] as 'claude'[],
    };
    const first = await app.as.member.call('sample.schedule_set', input);
    // Seven runs on Perplexity and on the API of Claude at 0.7 cents to read, four times. Nobody gave Claude's price.
    expect(first).toMatchObject({ status: 'needs_confirm', would: { cost_micros: 4 * 7 * 14_000 } });
    if (first.status === 'needs_confirm')
      expect(first.would.what).toContain('is not known, and comes on top');
    expect(await app.find('products', product.id)).toMatchObject({ sample_day: 'monday' });
    const done = await app.as.member.ok('sample.schedule_set', input);
    expect(done).toMatchObject({
      day: 'friday',
      runs_per_round: 2,
      next_round: { opens_at: '2027-01-15T00:00:00.000Z' },
      waits_for_release: {
        version: 2,
        state: 'draft',
        runs_per_round: 3,
        prompt_runs: [{ prompt_id: id, runs: 4 }],
        engines: ['perplexity', 'claude'],
        api_engines: ['claude'],
        round_cost_micros: 98_000,
        cost_is_whole: false,
      },
    });
    expect(await app.find('prompt_sets', set.id)).toMatchObject({
      runs_per_round: 2,
      engines: ['chatgpt', 'perplexity'],
    });
    expect((await app.audit('sample.schedule_set')).at(-1)).toMatchObject({
      record_kind: 'product',
      record_id: product.id,
    });
    // Without the API reading of an engine that is off.
    await app.as.member.ok('sample.schedule_set', { product_id: product.id, engines: ['perplexity'] });
    const after = await app.as.viewer.ok('sample.schedule_get', { product_id: product.id });
    expect(after.waits_for_release).toMatchObject({ engines: ['perplexity'], api_engines: [] });
  });

  test('a changed day counts from now, so no opening of the past is made up for', async () => {
    const { product } = await released(app, 1);
    const since = async () => (await app.find('products', product.id))?.sample_day_set_at;
    expect(await since()).toBeNull();
    // Monday was yesterday. Today is a Tuesday, whose midnight has passed.
    await app.as.member.ok('sample.schedule_set', { product_id: product.id, day: 'monday' });
    expect(await since()).toBeNull();
    const done = await app.as.member.ok('sample.schedule_set', { product_id: product.id, day: 'tuesday' });
    expect(await since()).toEqual(app.clock.now());
    expect(done.next_round.opens_at).toBe('2027-01-19T00:00:00.000Z');
  });

  test('it is kept before there is any prompt', async () => {
    const { id } = await aProduct(app);
    expect(
      await app.as.member.refused('sample.schedule_set', { product_id: id, runs_per_round: 1 }),
    ).toMatchObject({ reason: 'invalid', field: 'setting' });
    await app.as.member.ok('sample.schedule_set', { product_id: id, setting: us, runs_per_round: 1 });
    const shown = await app.as.viewer.ok('sample.set_get', { product_id: id });
    expect(shown.next).toMatchObject({ version: 1, runs_per_round: 1, prompt_count: 0 });
  });

  test('what does not fit is refused', async () => {
    const { product } = await released(app, 2);
    const refusedFor = (input: Record<string, unknown>) =>
      app.as.member.refused('sample.schedule_set', { product_id: product.id, ...input } as never);
    expect(await refusedFor({})).toMatchObject({ reason: 'invalid', field: 'day' });
    expect(await refusedFor({ api_engines: ['gemini'] })).toMatchObject({
      reason: 'invalid',
      field: 'api_engines',
    });
    const other = await released(app, 1);
    expect(await refusedFor({ prompt_runs: [{ prompt_id: other.ids[0], runs: 3 }] })).toMatchObject({
      reason: 'not_found',
    });
    // Four rounds of 2 prompts, 4 runs and 2 engines are 448,000.
    await buildBudget(app.build, { org_id, product_id: product.id, period: 'month', amount_micros: 440_000 });
    expect(await refusedFor({ runs_per_round: 4 })).toMatchObject({ reason: 'budget' });
    await app.as.member.ok('sample.schedule_set', { product_id: product.id, runs_per_round: 3 });
    // One round of 2 prompts, 4 runs and 2 engines is 112,000, which no day would ever have room for.
    const daily = await released(app, 2);
    await buildBudget(app.build, {
      org_id,
      product_id: daily.product.id,
      period: 'day',
      amount_micros: 111_000,
    });
    const runs = (runs_per_round: number) => ({ product_id: daily.product.id, runs_per_round });
    expect(await app.as.member.refused('sample.schedule_set', runs(4))).toMatchObject({ reason: 'budget' });
    await app.as.member.ok('sample.schedule_set', runs(3));
  });
});

describe('sample.run', () => {
  test('says what it costs, then plans a round that stays out of the headline', async () => {
    const { product, set, ids } = await released(app, 2);
    const input = { product_id: product.id, prompt_id: ids[0] ?? '' };
    const first = await app.as.member.call('sample.run', input);
    expect(first).toMatchObject({ status: 'needs_confirm', would: { cost_micros: 14_000 } });
    if (first.status === 'needs_confirm') {
      expect(first.would.what).toContain('ChatGPT cannot be read now and is left out');
      expect(first.would.what).toContain('out of the headline');
    }
    const done = await app.as.member.ok('sample.run', input);
    expect(done.round).toMatchObject({
      prompt_set_id: set.id,
      trigger: 'person',
      only_prompt: { id: ids[0] },
      only_kind: null,
      state: 'planned',
      planned: 2,
      estimated_cost_micros: 14_000,
      in_headline: false,
      opens_at: app.clock.now().toISOString(),
    });
    expect(done.round.asked_by?.name).not.toBe('');
    expect(app.fakes.jobs.of('sample.round_plan').at(-1)).toMatchObject({
      payload: { org_id, product_id: product.id, prompt_set_id: set.id },
      key: `sample.round_plan:${set.id}:${done.round.id}`,
    });
    const events = (await app.events()).filter(({ record_id }) => record_id === done.round.id);
    expect(events.map(({ name }) => name)).toEqual(['round.planned']);
    expect(await app.as.member.refused('sample.run', input)).toMatchObject({ reason: 'state' });
    // Another part of the set may be asked beside it.
    const kind = await app.as.member.ok('sample.run', { product_id: product.id, kind: 'best_of' });
    expect(kind.round).toMatchObject({ only_kind: 'best_of', planned: 4 });
  });

  test('nothing is asked that nobody released, paid for or can be read', async () => {
    const run = (id: string) => app.as.member.refused('sample.run', { product_id: id });
    const draft = await aProduct(app);
    await aSet(app, draft.id, [(await prompt(app, draft.id)).id]);
    expect(await run(draft.id)).toMatchObject({ reason: 'state', next: { operation: 'sample.set_release' } });
    expect(await run((await released(app, 1, { ends_on: '2027-01-12' })).product.id)).toMatchObject({
      reason: 'state',
    });
    const ended = await released(app, 1, { state: 'retired', ends_on: '2027-01-11' });
    expect(await run(ended.product.id)).toMatchObject({
      reason: 'state',
      next: { text: expect.stringContaining('2027-01-11'), operation: 'sample.set_release' },
    });
    expect(await run((await released(app, 1, { engines: ['claude'] })).product.id)).toMatchObject({
      reason: 'state',
      next: { operation: 'account.list' },
    });
    const { product } = await released(app, 1);
    await buildBudget(app.build, { org_id, product_id: product.id, period: 'month', amount_micros: 13_999 });
    expect(await run(product.id)).toMatchObject({ reason: 'budget' });
    const paused = await released(app, 1);
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('products')
        .set({ paused: true, paused_at: app.build.at() })
        .where('id', '=', paused.product.id)
        .execute(),
    );
    expect(await run(paused.product.id)).toMatchObject({ reason: 'switch' });
  });
});

describe('the rounds', () => {
  test('are listed the newest first, with what changed and what was left out', async () => {
    const { product, set, ids } = await released(app, 1);
    const second = await aSet(app, product.id, [...ids, (await prompt(app, product.id)).id], {
      version: 2,
      state: 'released',
      released_at: app.build.at(-2 * dayMs),
    });
    const old = await closedRound(app, set, 15, { planned: 4, read: 3, failed: 1, cost_micros: 21_000 });
    const same = await closedRound(app, set, 8, {
      skipped_engines: JSON.stringify({ chatgpt: 'interface_changed' }),
    });
    const newest = await closedRound(app, second, 1, { state: 'stopped', state_reason: 'budget' });
    const extra = await closedRound(app, second, 0, { trigger: 'person', only_prompt_id: ids[0] ?? null });
    const list = async (input: Record<string, unknown> = {}) =>
      app.as.viewer.ok('sample.round_list', { product_id: product.id, ...input });
    const all = (await list()).items;
    expect(all.map(({ id }) => id)).toEqual([extra.id, newest.id, same.id, old.id]);
    expect(all.map(({ set_changed }) => set_changed)).toEqual([false, true, false, false]);
    expect(all[1]).toMatchObject({ is_partial: true, state_reason: 'budget', set_version: 2 });
    expect(all[2]?.skipped_engines).toEqual([
      { engine: 'chatgpt', name: 'ChatGPT', reason: 'interface_changed' },
    ]);
    expect(all[3]).toMatchObject({
      planned: 4,
      read: 3,
      failed: 1,
      cost_micros: 21_000,
      setting: us,
      in_headline: true,
    });
    const idsOf = async (input: Record<string, unknown>) => (await list(input)).items.map(({ id }) => id);
    expect(await idsOf({ trigger: 'person' })).toEqual([extra.id]);
    expect(await idsOf({ state: 'stopped' })).toEqual([newest.id]);
    expect(await idsOf({ prompt_id: ids[0] })).toEqual([extra.id]);
    expect(await idsOf({ from: '2027-01-04', to: '2027-01-11' })).toEqual([newest.id, same.id]);
    expect(
      await app.as.viewer.refused('sample.round_list', { from: '2027-01-11', to: '2027-01-04' }),
    ).toMatchObject({ reason: 'invalid', field: 'from' });
    const first = await list({ limit: 3 });
    expect(first.items).toHaveLength(3);
    expect(await idsOf({ limit: 3, cursor: first.next_cursor })).toEqual([old.id]);

    const shown = await app.as.viewer.ok('sample.round_get', { round_id: newest.id });
    expect(shown.changes).toMatchObject({ added: [{}], retired: [], cost_change_micros: 28_000 });
    expect((await app.as.viewer.ok('sample.round_get', { round_id: same.id })).changes).toBeNull();
  });

  test('one round has the counts of each engine', async () => {
    const { product, set, ids } = await released(app, 1);
    const [prompt_id = ''] = ids;
    const round = await closedRound(app, set, 1);
    const one = { prompt_id, round_id: round.id, cost_micros: 5_000 };
    await answer(app, product.id, { ...one, names: [] });
    await answer(app, product.id, { ...one, read: false });
    await answer(app, product.id, { ...one, state: 'failed' });
    await answer(app, product.id, { ...one, state: 'planned', engine: 'perplexity' });
    const shown = await app.as.viewer.ok('sample.round_get', { round_id: round.id });
    expect(shown.engines).toEqual([
      {
        engine: 'chatgpt',
        name: 'ChatGPT',
        interface: 'consumer',
        planned: 3,
        answered: 2,
        not_read: 1,
        failed: 1,
        named: 0,
        cost_micros: 15_000,
        failed_reasons: [{ reason: 'timeout', runs: 1 }],
      },
      expect.objectContaining({ engine: 'perplexity', planned: 1, answered: 0 }),
    ]);
    const other = await aProduct(app);
    const agent = app.platformAgent('supervisor', { productId: other.id });
    expect(await agent.refused('sample.round_get', { round_id: round.id })).toMatchObject({
      reason: 'scope',
    });
    expect((await agent.ok('sample.round_list', {})).items).toEqual([]);
  });
});

// The last test: what an engine cost counts for every product of the organization.
test('an engine that answered often enough costs what it did cost', async () => {
  const { product, set, ids } = await released(app, 3);
  await account(app, 'chatgpt');
  const round = await closedRound(app, set, 3);
  for (let at = 0; at < 8; at += 1) {
    await answer(app, product.id, {
      prompt_id: ids[0] ?? '',
      round_id: round.id,
      engine: 'perplexity',
      cost_micros: 9_000,
    });
  }
  const measured = await app.as.viewer.ok('sample.estimate', {
    product_id: product.id,
    prompt_id: ids[0] ?? '',
  });
  expect(measured).toMatchObject({ prompts: 1, answers: 4, cost_micros: 2 * 7_000 + 2 * 9_000 });
  expect(measured.engines[1]).toMatchObject({ cost_from: 'measured', cost_micros: 18_000 });
});
