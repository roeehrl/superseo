import { describe, expect, test } from 'vitest';
import { type Comment, judgeSides, overridesIn, table } from '../evaluate/gate.ts';
import { planKey } from '../evaluate/plan.ts';
import { chosenCases, type SuiteOutcome } from '../evaluate/side.ts';

const suite = (more: Partial<SuiteOutcome> = {}): SuiteOutcome => ({
  state: 'done',
  score: 0.9,
  bars: { pass_bar: 0.85, max_drop: 0.03 },
  must_pass_failures: 0,
  must_pass_cases: [],
  fell_short: [],
  cost_micros: 1000,
  why: null,
  ...more,
});
const side = (more?: Partial<SuiteOutcome>) => ({
  suites: { 'drafter.write': suite(more) },
  cost_micros: 1000,
});
const tasks = ['drafter.write'];

describe('the gate', () => {
  test('opens for a suite as good as the current version', () => {
    expect(judgeSides(tasks, side(), side())).toEqual([]);
    expect(judgeSides(tasks, side(), null)).toEqual([]);
  });
  test('allows a fall of three points and no more, and the owner may let more through', () => {
    expect(judgeSides(tasks, side(), side({ score: 0.93 }))).toEqual([]);
    expect(judgeSides(tasks, side(), side({ score: 0.94 }))).toMatchObject([{ canBeOverridden: true }]);
    expect(judgeSides(tasks, side({ fell_short: ['80% is under the bar of 85%'] }), null)).toMatchObject([
      { canBeOverridden: true },
    ]);
  });
  test.each([
    { must_pass_failures: 1, must_pass_cases: ['no-invented-fact'] },
    { state: 'unfinished', why: 'Its time ran out' },
    { state: 'failed', why: 'no money left' },
    { state: 'no_suite', score: null },
  ] as const)('has no override for %o', (more) => {
    expect(judgeSides(tasks, side(more as Partial<SuiteOutcome>), null)).toMatchObject([
      { canBeOverridden: false },
    ]);
  });
  test('asks for every suite that the change touches', () => {
    expect(judgeSides([...tasks, 'reviewer.check'], side(), null)).toMatchObject([
      { task: 'reviewer.check', why: 'it was not run', canBeOverridden: false },
    ]);
  });
  test('shows the money of both sides', () => {
    expect(table({ ...side(), cost_micros: 1_500_000 }, { ...side(), cost_micros: 1_000_000 })).toContain(
      'cost $2.50',
    );
  });
});

describe('an override', () => {
  const commit = '0123456789abcdef0123456789abcdef01234567';
  const comment = (body: string, more: Partial<Comment> = {}): Comment => ({
    body,
    created_at: 'then',
    updated_at: 'then',
    user: { login: 'someone' },
    ...more,
  });
  const good = `/override-evaluation ${commit.slice(0, 12)} The provider is gone until Monday`;

  test('is for one commit, with a reason, as it was first written', () => {
    expect(overridesIn([comment(good)], commit)).toEqual([
      { by: 'someone', reason: 'The provider is gone until Monday' },
    ]);
    expect(overridesIn([comment(good)], commit.replace('0', '9'))).toEqual([]);
    expect(overridesIn([comment(`/override-evaluation ${commit}`)], commit)).toEqual([]);
    expect(overridesIn([comment(good, { updated_at: 'later' })], commit)).toEqual([]);
    expect(overridesIn([comment(`> ${good}`)], commit)).toEqual([]);
  });
});

describe('the cases of a night', () => {
  const cases = Array.from({ length: 8 }, (_, at) => ({
    key: `${at}`,
    tags: at > 5 ? ['must_pass'] : at === 0 ? ['injection'] : [],
  }));

  test('are five, those that must pass first', () => {
    expect(chosenCases('drafter.write', cases, 'first')).toEqual([
      cases[6],
      cases[7],
      cases[0],
      cases[1],
      cases[2],
    ]);
  });
  test('or those with a planted text, or all', () => {
    expect(chosenCases('drafter.write', cases, 'injection')).toEqual([cases[0]]);
    expect(chosenCases('drafter.write', cases, null)).toHaveLength(8);
  });
  test('the judge is always held to all of its own', () => {
    expect(chosenCases('eval.grade', cases, 'first')).toHaveLength(8);
  });
});

test('the outcomes of a change hold as long as nothing under them has changed', () => {
  expect(planKey(['a'], tasks)).toBe(planKey(['a'], tasks));
  expect(planKey(['b'], tasks)).not.toBe(planKey(['a'], tasks));
});
