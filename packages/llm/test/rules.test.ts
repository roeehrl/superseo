import { modelTasks } from '@superseo/api-contract/manifest/model-tasks';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { catalogue } from '../src/catalogue.ts';
import { firstCases, tasksTouchedBy } from '../src/evaluate.ts';
import {
  type CaseResult,
  casePasses,
  gate,
  judgeIsCalibrated,
  slowestTwentieth,
  wins,
} from '../src/evaluation-gate.ts';
import { costOf, hasPrice, type PriceRow } from '../src/prices.ts';
import { noUsage } from '../src/provider.ts';
import { checkRoute, type KnownModels, pairByRules, pairKey, type Route } from '../src/routes.ts';
import { checkJson, isRecursive, readJson, shapeOf } from '../src/schema.ts';
import { seedModels, seedPrices, seedRoutes } from '../src/seed.ts';
import { wilson } from '../src/shadow.ts';

const day = '2027-01-12';
const known: KnownModels = new Map(
  seedModels.map((model) => [
    pairKey({ provider: model.provider, model: model.id }),
    {
      provider: model.provider,
      model: model.id,
      tier: model.tier,
      providerEnabled: true,
      checkedAt: null,
      capabilities: model.capabilities,
      prices: seedPrices.filter((price) => price.model === model.id),
    },
  ]),
);

describe('prices', () => {
  const row = (more: Partial<PriceRow>): PriceRow => ({
    token_kind: 'input',
    is_batch: false,
    starts_on: '2026-01-01',
    from_input_tokens: 0,
    price_per_million_micros: 1_000_000,
    ...more,
  });
  const live = { isBatch: false, day };

  it('takes the price of the day and of the size of the prompt', () => {
    const rows = [
      row({}),
      row({ starts_on: '2027-01-12', price_per_million_micros: 2_000_000 }),
      row({ starts_on: '2027-01-13', price_per_million_micros: 9_000_000 }),
      row({ from_input_tokens: 200_001, price_per_million_micros: 5_000_000 }),
    ];
    const cost = (input: number, at = day, cacheRead = 0) =>
      costOf(rows, { ...noUsage, input, cacheRead }, { isBatch: false, day: at });
    expect(cost(100, '2027-01-11')).toBe(100);
    expect(cost(100)).toBe(200);
    expect(cost(200_001)).toBe(1_000_005);
    // What came from the cache is part of the prompt too. It costs as much as the input without a price of its own.
    expect(cost(1, day, 200_000)).toBe(1_000_005);
  });

  it('has a price for a batch, and the usual one where there is none', () => {
    const rows = [
      row({}),
      row({ is_batch: true, price_per_million_micros: 500_000 }),
      row({ token_kind: 'output' }),
    ];
    const usage = { ...noUsage, input: 100, output: 10 };
    expect(costOf(rows, usage, { isBatch: true, day })).toBe(60);
    expect(costOf(rows, usage, live)).toBe(110);
  });

  it('gives no cost where a price is missing', () => {
    expect(costOf([row({})], { ...noUsage, output: 1 }, live)).toBeNull();
    expect(costOf([row({ starts_on: '2028-01-01' })], { ...noUsage, input: 1 }, live)).toBeNull();
    expect(hasPrice([row({})], day, false)).toBe(false);
    expect(hasPrice([row({})], day, true)).toBe(true);
  });

  it('rounds to whole micros once, at the end', () => {
    const rows = [
      row({ price_per_million_micros: 100_000 }),
      row({ token_kind: 'output', price_per_million_micros: 500_000 }),
    ];
    expect(costOf(rows, { ...noUsage, input: 4, output: 1 }, live)).toBe(1);
  });
});

describe('the seed', () => {
  it('has a model of each tier at each provider, all with a price', () => {
    for (const provider of catalogue) {
      const tiers = provider.models.map((model) => model.tier);
      expect(tiers).toEqual(expect.arrayContaining(['most_capable', 'balanced', 'fast']));
    }
    for (const model of known.values()) {
      expect(hasPrice(model.prices, day, model.capabilities.embeddings)).toBe(true);
    }
  });

  it('gives every task a route that can be saved', () => {
    expect(seedRoutes.map((route) => route.task)).toEqual(modelTasks.map((task) => task.key));
    for (const route of seedRoutes) {
      const problems = checkRoute({ ...route, rules: [] }, known, day);
      expect(problems.filter((problem) => problem.refuses)).toEqual([]);
    }
  });
});

describe('a route', () => {
  const route = (more: Partial<Route>): Pick<Route, 'task' | 'kind' | 'pairs' | 'rules'> => ({
    task: 'reviewer.second',
    kind: 'fixed',
    pairs: [
      { provider: 'gemini', model: 'gemini-4-carbon', settings: {} },
      { provider: 'anthropic', model: 'claude-opus-5-6', settings: {} },
    ],
    rules: [],
    ...more,
  });
  const refused = (more: Partial<Route>) =>
    checkRoute(route(more), known, day)
      .filter((problem) => problem.refuses)
      .map((problem) => problem.why);

  it('is refused where it could not do its task', () => {
    expect(refused({})).toEqual([]);
    const claude = { provider: 'anthropic', model: 'claude-opus-5-6', settings: {} };
    expect(refused({ pairs: [claude] })[0]).toContain('two providers');
    const vectors = { provider: 'gemini', model: 'gemini-embedding-2', settings: {} };
    expect(refused({ task: 'chat.reply', pairs: [vectors] })[0]).toContain('does not offer');
    expect(refused({ task: 'embed.text', pairs: [vectors, vectors] })[0]).toContain('one pair');
    expect(refused({ pairs: [{ ...claude, model: 'gone' }, ...route({}).pairs] })[0]).toContain('not among');
    expect(refused({ kind: 'rule', rules: [{ when: { has_images: true }, pair: 5 }] })[0]).toContain(
      'pair 5',
    );
  });

  it('warns of a task that stands on one provider', () => {
    const one = [{ provider: 'gemini', model: 'gemini-helium', settings: {} }];
    const problems = checkRoute(route({ task: 'chat.reply', pairs: one }), known, day);
    expect(problems).toMatchObject([{ refuses: false, why: expect.stringContaining('One provider only') }]);
  });

  it('follows every kind of condition', () => {
    const facts = {
      inputTokens: 500,
      hasImages: false,
      language: 'en-GB',
      plan: 'internal',
      budgetLeft: 0.3,
      attempt: 1,
    };
    const picks = (when: Route['rules'][number]['when']) =>
      pairByRules({ rules: [{ when, pair: 1 }] }, facts);
    expect(picks({ input_tokens_from: 500, input_tokens_below: 501 })).toBe(1);
    expect(picks({ input_tokens_from: 501 })).toBe(0);
    expect(picks({ has_images: false, languages: ['en'] })).toBe(1);
    expect(picks({ languages: ['de'] })).toBe(0);
    expect(picks({ plans: ['internal'], budget_left_below: 0.31 })).toBe(1);
    expect(picks({ budget_left_below: 0.3 })).toBe(0);
    expect(picks({ attempt_from: 2 })).toBe(0);
  });
});

describe('shapes', () => {
  it('reads JSON with and without a fence', () => {
    expect(readJson('{"a":1}')).toEqual({ ok: true, value: { a: 1 } });
    expect(readJson('```json\n{"a":1}\n```')).toEqual({ ok: true, value: { a: 1 } });
    expect(readJson('Here: {"a":1}').ok).toBe(false);
  });

  it('checks a value against a JSON schema with references', () => {
    const schema = {
      type: 'object',
      properties: { a: { $ref: '#/$defs/word' } },
      required: ['a'],
      $defs: { word: { type: 'string', minLength: 2 } },
    };
    expect(checkJson(schema, { a: 'ab' }).ok).toBe(true);
    expect(checkJson(schema, { a: 'a' })).toMatchObject({ ok: false, error: expect.stringContaining('/a') });
    expect(isRecursive(schema)).toBe(false);
  });

  it('lets a model leave out what has a default', () => {
    const shape = shapeOf(z.object({ a: z.string(), b: z.number().default(3) }));
    expect(shape.schema.required).toEqual(['a']);
    expect(shape.check({ a: 'x' })).toEqual({ ok: true, value: { a: 'x', b: 3 } });
  });
});

describe('the gate', () => {
  const side = (passed: boolean, ms = 100, costMicros = 10) => ({
    passed,
    tries: Array.from({ length: 3 }, () => ({ passed, notes: [], costMicros, ms })),
  });
  const result = (key: string, more: Partial<CaseResult> = {}): CaseResult => ({
    key,
    mustPass: false,
    candidate: side(true),
    baseline: side(true),
    compared: null,
    ...more,
  });
  const limits = { bar: 0.85, maxDrop: 0.03, caseBudgetMicros: 100, deadlineMs: 1_000 };
  const many = (count: number, more: Partial<CaseResult> = {}) =>
    Array.from({ length: count }, (_, n) => result(`c${n}-${JSON.stringify(more).length}`, more));

  it('wants two repeats of three, and all three of a case that must pass', () => {
    const tries = [{ passed: true }, { passed: true }, { passed: false }];
    expect(casePasses(tries, false)).toBe(true);
    expect(casePasses(tries, true)).toBe(false);
    expect(casePasses([], false)).toBe(false);
  });

  it('holds each of its points', () => {
    expect(gate(many(20), limits).passed).toBe(true);
    const failing = (cases: CaseResult[]) => gate(cases, limits).failed.map((point) => point.point);
    expect(failing([...many(19), result('m', { mustPass: true, candidate: side(false) })])).toContain(
      'must_pass',
    );
    expect(failing([...many(16), ...many(4, { candidate: side(false), baseline: side(false) })])).toEqual([
      'score',
    ]);
    // 90% beside 95% is above the bar and more than three points under.
    const behind = [
      ...many(18),
      result('x', { candidate: side(false) }),
      result('y', { candidate: side(false), baseline: side(false) }),
    ];
    expect(failing(behind)).toEqual(['drop']);
    expect(failing(many(20, { candidate: side(true, 100, 101) }))).toEqual(['cost']);
    expect(failing(many(20, { candidate: side(true, 1_001) }))).toEqual(['time']);
    expect(failing([])).toContain('must_pass');
  });

  it('is won only when all four conditions hold', () => {
    const its = result('new', { baseline: side(false) });
    const won = (cases: CaseResult[]) => wins(cases, gate(cases, limits), 'new');
    expect(won([its, ...many(19)])).toBe(true);
    expect(won([result('new'), ...many(19)])).toBe(false);
    expect(won([its, ...many(38), result('worse', { candidate: side(false) })])).toBe(false);
    const read = [result('a', { compared: 'loss' }), result('b', { compared: 'win' })];
    expect(won([its, ...many(17), ...read])).toBe(true);
    expect(won([its, ...many(17), ...read, result('c', { compared: 'loss' })])).toBe(false);
    expect(wins(many(5), gate(many(5), limits), null)).toBeNull();
  });

  it('knows the slowest twentieth and the range of a share', () => {
    expect(slowestTwentieth(Array.from({ length: 100 }, (_, n) => n + 1))).toBe(95);
    expect(slowestTwentieth([])).toBeNull();
    const half = wilson(10, 20);
    expect(half?.value).toBe(0.5);
    expect(half?.low).toBeCloseTo(0.299, 2);
    expect(half?.high).toBeCloseTo(0.701, 2);
    expect(wilson(0, 0)).toBeNull();
  });

  it('trusts a judge that agreed with a person 27 times of 30', () => {
    const graded = (agreed: number) =>
      Array.from({ length: 30 }, (_, n) => ({ person: true, judge: n < agreed }));
    expect(judgeIsCalibrated(graded(27)).calibrated).toBe(true);
    expect(judgeIsCalibrated(graded(26)).calibrated).toBe(false);
    expect(judgeIsCalibrated(graded(27).slice(0, 20)).calibrated).toBe(false);
  });

  it('starts the suites of what a change touches', () => {
    expect(tasksTouchedBy(['knowledge/evaluations/sorter.classify/a.json'])).toEqual(['sorter.classify']);
    expect(tasksTouchedBy(['packages/agents/src/drafter/prompt.ts'])).toEqual([
      'drafter.write',
      'drafter.brief',
    ]);
    expect(tasksTouchedBy(['packages/llm/src/layer.ts'])).toHaveLength(modelTasks.length);
    expect(tasksTouchedBy(['packages/guardrails/src/x.ts'])).toContain('guard.claims');
    expect(tasksTouchedBy(['apps/web/src/a.tsx', 'packages/llm/test/a.ts'])).toEqual([]);
  });

  it('puts the cases that must pass first', () => {
    const one = (key: string, tags: string[]) => ({
      key,
      tags,
      input: { job: 'x' },
      expected: {},
      graders: [{ kind: 'person' as const }],
      product_type: null,
      came_from: '',
    });
    const cases = [one('a', []), one('b', ['must_pass']), one('c', [])];
    expect(firstCases(cases, 2).map((each) => each.key)).toEqual(['b', 'a']);
  });
});
