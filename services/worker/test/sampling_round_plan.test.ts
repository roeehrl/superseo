/** `sample.round_plan`: which rounds open, what they ask and when. Chapter 10 section 4.2, chapter 21 section 18. */
import { createTestApp, type TestApp } from '@superseo/api/testing';
import { buildBudget } from '@superseo/testing/builders/knowledge_agents';
import { buildPromptSet } from '@superseo/testing/builders/search_answers';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { timesOf } from '../src/sampling_round_jobs/plan.ts';
import { createTestWorker, type TestWorker } from '../src/testing.ts';
import {
  buildPlaces,
  carry,
  dayMs,
  type Engine,
  hourMs,
  org_id,
  query,
  released,
  roundsOf,
  runsOf,
  setting,
} from './sampling_round/world.ts';

let app: TestApp;
let worker: TestWorker;
let venues: Readonly<Record<Engine, string>>;
beforeAll(async () => {
  app = await createTestApp();
  worker = await createTestWorker(app);
  venues = await buildPlaces(app);
});
afterAll(async () => {
  await worker.close();
  await app.close();
});
beforeEach(async () => {
  await worker.pool.query('delete from graphile_worker._private_jobs');
  await query(app, sql`delete from budgets`);
  await query(app, sql`update accounts set removed_at = ${app.clock.now()} where org_id = ${org_id}`);
});

const plan = async ({ product, set }: { product: { id: string }; set: { id: string } }) => {
  await worker.add('sample.round_plan', { org_id, product_id: product.id, prompt_set_id: set.id });
  return (await worker.work()).filter(({ kind }) => kind === 'sample.round_plan');
};
const names = async (product_id: string) =>
  (await app.events()).filter((event) => event.product_id === product_id).map(({ name }) => name);

describe('sample.round_plan', () => {
  test('opens the round of the last sampling day once, with a paced run for each answer', async () => {
    const world = await released(app, venues, {
      engines: ['chatgpt', 'perplexity'],
      prompts: 3,
      runs: 2,
      kinds: ['best_of', 'brand', 'fit'],
    });
    expect(await plan(world)).toMatchObject([{ outcome: 'done' }]);
    const [round, ...more] = await roundsOf(app, world.product.id);
    expect(more).toEqual([]);
    // The clock stands on a Tuesday, and the round is that of the Monday before.
    expect(round).toMatchObject({
      state: 'open',
      trigger: 'schedule',
      opens_at: new Date('2027-01-11T00:00:00Z'),
      planned: 12,
      set_version: 1,
      skipped_engines: {},
    });
    expect(Number(round?.estimated_cost_micros)).toBe(12 * 7_000);
    expect(await names(world.product.id)).toEqual(['round.planned', 'round.opened']);

    const runs = await runsOf(app, world.product.id);
    expect(runs).toHaveLength(12);
    const jobs = await worker.queued('sample.answer');
    for (const run of runs) {
      const { in_headline, state, interface: by } = run;
      expect({ in_headline, state, by }).toEqual({
        in_headline: run.prompt_id !== world.prompt_ids[1],
        state: 'planned',
        by: 'consumer',
      });
      expect(jobs.find(({ key }) => key === `sample.answer:${run.id}`)).toMatchObject({
        payload: { org_id, round_id: round?.id, prompt_id: run.prompt_id, sample_id: run.id },
        queue: run.engine === 'chatgpt' ? `account:${world.account_ids[0]}` : `engine:perplexity:${org_id}`,
      });
    }
    // The first ones are due at once and have begun.
    const later = runs.filter(({ sampled_at }) => sampled_at > app.clock.now());
    expect(later).toHaveLength(10);
    for (const run of later) {
      expect(jobs.find(({ key }) => key === `sample.answer:${run.id}`)?.run_at).toEqual(run.sampled_at);
    }
    for (const engine of ['chatgpt', 'perplexity']) {
      const own = runs.filter((run) => run.engine === engine);
      const at = own.map(({ sampled_at }) => sampled_at.getTime());
      expect(Math.min(...at.slice(1).map((one, n) => one - (at[n] ?? 0)))).toBeGreaterThanOrEqual(3 * 60_000);
      for (const id of world.prompt_ids) {
        const [first, second] = own.filter(({ prompt_id }) => prompt_id === id);
        expect(
          (second?.sampled_at.getTime() ?? 0) - (first?.sampled_at.getTime() ?? 0),
        ).toBeGreaterThanOrEqual(6 * hourMs);
      }
    }

    // A second run finds it opened.
    await plan(world);
    expect(await roundsOf(app, world.product.id)).toHaveLength(1);
    expect(await runsOf(app, world.product.id)).toHaveLength(12);
  });

  test('the round that a person asked for is opened by itself, and stays out of the headline', async () => {
    const world = await released(app, venues, {
      engines: ['perplexity'],
      prompts: 2,
      more: { released_at: app.build.at(-hourMs) },
    });
    const { round } = await app.as.member.ok('sample.run', {
      product_id: world.product.id,
      prompt_id: world.prompt_ids[1] ?? '',
    });
    await carry(app, worker, 'sample.round_plan');
    await worker.work();
    expect(await roundsOf(app, world.product.id)).toMatchObject([
      { id: round.id, state: 'open', trigger: 'person', planned: 1 },
    ]);
    expect(await runsOf(app, world.product.id)).toMatchObject([
      { prompt_id: world.prompt_ids[1], in_headline: false, round_id: round.id },
    ]);
  });

  test('an engine that cannot be read is left out with its reason, and the rest is asked', async () => {
    const world = await released(app, venues, { engines: ['chatgpt', 'perplexity'], accounts: false });
    await plan(world);
    expect(await roundsOf(app, world.product.id)).toMatchObject([
      { state: 'open', planned: 1, skipped_engines: { chatgpt: 'no_account' } },
    ]);
    expect((await runsOf(app, world.product.id)).map(({ engine }) => engine)).toEqual(['perplexity']);
  });

  test('an account that the release does not name is not typed under', async () => {
    const world = await released(app, venues, { engines: ['chatgpt', 'perplexity'] });
    await query(
      app,
      sql`update approvals set payload = '{"engines": []}'::jsonb where id = ${world.approval.id}`,
    );
    await plan(world);
    expect(await roundsOf(app, world.product.id)).toMatchObject([
      { skipped_engines: { chatgpt: 'account_not_released' } },
    ]);
  });

  test('an engine by its API needs its connection', async () => {
    const world = await released(app, venues, {
      engines: ['chatgpt', 'perplexity'],
      api_engines: ['chatgpt'],
    });
    await plan(world);
    expect(await roundsOf(app, world.product.id)).toMatchObject([
      { state: 'open', skipped_engines: { chatgpt: 'not_connected' } },
    ]);
  });

  test.each([
    ['no_account', async () => released(app, venues, { accounts: false })],
    [
      'product_paused',
      async () => {
        const world = await released(app, venues);
        await query(
          app,
          sql`update products set paused = true, paused_at = ${app.clock.now()} where id = ${world.product.id}`,
        );
        return world;
      },
    ],
    ['set_ends', async () => released(app, venues, { more: { ends_on: '2027-01-12' } })],
    [
      'budget',
      async () => {
        const world = await released(app, venues);
        await buildBudget(app.build, { org_id, product_id: world.product.id, amount_micros: 1_000 });
        return world;
      },
    ],
  ] as const)('is skipped with the reason %s, and asks nothing', async (reason, make) => {
    const world = await make();
    await plan(world);
    expect(await roundsOf(app, world.product.id)).toMatchObject([{ state: 'skipped', state_reason: reason }]);
    expect(await runsOf(app, world.product.id)).toEqual([]);
    expect(await names(world.product.id)).toEqual(['round.planned', 'round.skipped']);
    await plan(world);
    expect(await roundsOf(app, world.product.id)).toHaveLength(1);
  });

  test('a new version takes over: the one before is retired, its yes is used, and the break is marked', async () => {
    const world = await released(app, venues, { engines: ['perplexity'], prompts: 4 });
    await plan(world);
    app.clock.advance(7 * dayMs);
    const next = await released(app, venues, { engines: ['perplexity'], prompts: 1 });
    const added = next.prompt_ids[0] ?? '';
    await query(app, sql`update prompts set product_id = ${world.product.id} where id = ${added}`);
    const set = await buildPromptSet(app.build, {
      org_id,
      product_id: world.product.id,
      setting: JSON.stringify(setting),
      version: 2,
      engines: ['perplexity'],
      prompt_ids: [...world.prompt_ids.slice(1), added],
      state: 'released',
      approval_id: next.approval.id,
      released_at: app.build.at(-3 * dayMs),
      ends_on: '2028-06-01',
    });
    // The old version has nothing to open any more.
    await plan(world);
    expect(await roundsOf(app, world.product.id)).toHaveLength(1);
    await plan({ product: world.product, set });
    expect(await roundsOf(app, world.product.id)).toMatchObject([
      { prompt_set_id: world.set.id },
      { prompt_set_id: set.id, state: 'open', set_version: 2 },
    ]);
    expect(await app.find('prompt_sets', world.set.id)).toMatchObject({ state: 'retired' });
    expect(await app.find('approvals', world.approval.id)).toMatchObject({ state: 'used' });
    expect(await app.find('approvals', next.approval.id)).toMatchObject({ state: 'approved' });
    expect(
      await query(
        app,
        sql`select kind, subject, source from annotations where product_id = ${world.product.id}`,
      ),
    ).toEqual([{ kind: 'source_break', subject: 'sampled_answers', source: 'sample.round_plan' }]);
  });
});

test('the times keep the pace and the hours between two runs of a prompt', () => {
  const from = new Date('2027-01-12T09:00:00Z');
  const times = timesOf(
    [
      { id: 'a', runs: 3 },
      { id: 'b', runs: 1 },
    ],
    { from, everyMs: 180_000, gapMs: 6 * hourMs },
  );
  expect(times).toHaveLength(4);
  const ofA = times.filter(({ prompt_id }) => prompt_id === 'a').map(({ at }) => at.getTime());
  expect(ofA.slice(1).map((at, n) => at - (ofA[n] ?? 0) >= 6 * hourMs)).toEqual([true, true]);
  // The canary has the place after the first.
  expect((times[1]?.at.getTime() ?? 0) - from.getTime()).toBe(360_000);
});
