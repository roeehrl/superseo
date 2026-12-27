import { type Answers, broken, fixedId, needsConfirm, ok, refused, stuck } from '@superseo/screens/testing';
import { screen as page } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';
import type { EvalRunDetail, EvalSuite, ShadowRun, SuiteEntry, WatchItem } from './parts/evals.ts';

const suiteId = fixedId('evaluation', 'drafter');
const runId = fixedId('eval_run', 'drafter-1');
const shadowId = fixedId('shadow_run', 'drafter-1');
const routeV2Id = fixedId('model_route', 'drafter-v2');
const routeV3Id = fixedId('model_route', 'drafter-v3');

const sampleRunRef = {
  id: runId,
  task: 'drafter.write' as const,
  state: 'done' as const,
  candidate: {
    provider: 'gemini',
    model: 'gemini-2.5-pro',
    settings: { effort: 'high' as const, max_output_tokens: 4000 },
    route_version: 3,
    instruction_version_id: null,
    playbook: null,
  },
  baseline: {
    provider: 'anthropic',
    model: 'claude-sonnet-4',
    settings: { effort: 'low' as const, max_output_tokens: 1200 },
    route_version: 2,
    instruction_version_id: null,
    playbook: null,
  },
  is_whole_suite: true,
  brought_case: null,
  cases: 3,
  wins: 1,
  losses: 1,
  ties: 1,
  must_pass_failures: 0,
  score: 0.9,
  baseline_score: 0.88,
  passed: true,
  won: true,
  cost_micros: 410_000,
  started_by: 'Ada Berg',
  started_at: '2027-01-09T08:14:00.000Z',
  finished_at: '2027-01-09T08:20:00.000Z',
  failed_reason: null,
};

const suiteEntry: SuiteEntry = {
  task: 'drafter.write',
  id: suiteId,
  measures: 'Reads as written for that thread.',
  must_pass: 'Every claim is on the fact sheet.',
  starts_with: 40,
  bars: { pass_bar: 0.85, max_drop: 0.05 },
  cases: [
    {
      key: 'plain-case',
      is_must_pass: true,
      tags: ['must_pass'],
      product_type: null,
      came_from: 'by_hand',
      graded_by: ['judge'],
    },
  ],
  live: {
    route_version: 2,
    is_starting_guess: false,
    score: 0.88,
    eval_run_id: runId,
    finished_at: '2027-01-09T08:20:00.000Z',
  },
  last_run: sampleRunRef,
  spent_today_micros: 410_000,
  calls_last_24_hours: 64,
};

const suiteDetail: EvalSuite = {
  ...suiteEntry,
  cases: [
    {
      key: 'plain-case',
      is_must_pass: true,
      tags: ['must_pass'],
      product_type: null,
      came_from: 'by_hand',
      graded_by: ['judge'],
      input: { job: 'Write a short release note.' },
      expected: {},
      graders: [{ kind: 'judge', rubric: 'No invented facts.' }],
    },
  ],
  rubric: 'No invented facts.',
  rubrics: [{ rubric: 'No invented facts.', cases: 1, is_calibrated: false }],
  changed_by: 'Ada Berg',
  changed_at: '2027-01-09T08:00:00.000Z',
  runs: [sampleRunRef],
};

const runDetail: EvalRunDetail = {
  ...sampleRunRef,
  evaluation_id: suiteId,
  bars: { pass_bar: 0.85, max_drop: 0.05 },
  fell_short: [],
  gate: { is_open: true, why: null, holds_until: '2027-01-16T08:20:00.000Z' },
  numbers: {
    candidate: {
      score: 0.9,
      passed: 3,
      cost_per_case_micros: 8_100,
      median_ms: 9_800,
      slowest_twentieth_ms: 19_000,
    },
    baseline: {
      score: 0.88,
      passed: 3,
      cost_per_case_micros: 11_200,
      median_ms: 10_400,
      slowest_twentieth_ms: 21_000,
    },
  },
  duration_ms: 312_000,
  results: [
    {
      key: 'plain-case',
      is_must_pass: true,
      is_brought: false,
      candidate: { passed: true, tries: [{ passed: true, notes: ['ok'], cost_micros: 8_100, ms: 9_800 }] },
      baseline: { passed: true, tries: [{ passed: true, notes: ['ok'], cost_micros: 11_200, ms: 10_400 }] },
      compared: 'win',
    },
  ],
  one_case: null,
  on_same_cases: [],
  proposal_ids: [],
};

const candidateRoute = {
  id: routeV3Id,
  task: 'drafter.write' as const,
  org_id: null,
  version: 3,
  state: 'draft' as const,
  kind: 'fixed' as const,
  pairs: [],
  rules: [],
  deadline_ms: 60_000,
  retries: 2,
  is_starting_guess: false,
  has_one_provider: false,
  gate: null,
  override: null,
  shadow: null,
  changed_by: 'Ada Berg',
  note: 'Candidate',
  created_at: '2027-01-09T07:50:00.000Z',
  activated_at: null,
  promoted_at: null,
  watched_until: null,
  rolls_back_to: null,
  rolled_back: null,
};

const shadowDetail: ShadowRun = {
  id: shadowId,
  task: 'drafter.write',
  is_running: true,
  candidate: { kind: 'route', id: routeV3Id, route: candidateRoute },
  live: { ...candidateRoute, id: routeV2Id, version: 2, state: 'active' },
  live_share: 0.2,
  cost_ceiling_micros: 5_000_000,
  spent_micros: 1_270_000,
  started_at: '2027-01-09T08:02:00.000Z',
  started_by: 'Ada Berg',
  ends_at: '2027-01-16T08:02:00.000Z',
  ended_at: null,
  how_ended: null,
  ended_by: null,
  comparison: {
    sampled: 163,
    graded: 163,
    wins: 58,
    ties: 61,
    losses: 44,
    win_share: { value: 0.57, low: 0.48, high: 0.66 },
    verdict: 'too_few',
    still_needed: 37,
    live: { cost_per_call_micros: 10_900, median_ms: 10_200, nine_in_ten_ms: 31_000, late: 0 },
    candidate: { cost_per_call_micros: 7_800, median_ms: 9_600, nine_in_ten_ms: 38_000, late: 2 },
    cost_difference_micros: -3_100,
    ms_difference: -600,
  },
  by_day: [{ day: '2027-01-11', sampled: 52 }],
  requests: [],
  differed_most: [],
  promotion: { is_met: false, missing: [] },
};

const watchItem: WatchItem = {
  ...candidateRoute,
  id: routeV2Id,
  version: 2,
  state: 'active',
  watched_until: '2027-02-06T08:05:00.000Z',
  rolls_back_to: 1,
  compared_with: 1,
  changes: [],
};

const answers: Answers<'admin'> = {
  'evaluation.list': ok({
    suites: [suiteEntry],
    counts: { suites: 1, with_cases: 1, cases: 1, running: 0 },
    spent_today_micros: 410_000,
  }),
  'evaluation.get': ok(suiteDetail),
  'evaluation.run_get': ok(runDetail),
  'model.shadow_get': ok(shadowDetail),
  'model.route_history': ok({ items: [watchItem], next_cursor: null }),
};

const draw = (
  more: Answers<'admin'> = {},
  options: Omit<NonNullable<Parameters<typeof renderScreen<'AdminEvaluations'>>[1]>, 'answers'> = {},
) => renderScreen('AdminEvaluations', { ...options, answers: { ...answers, ...more } });

conformsToList('AdminEvaluations', {
  params: { task: 'drafter.write', suite: suiteId, run: runId, shadow: shadowId },
  answers,
});

describe('AdminEvaluations', () => {
  it('shows shadow run, suites, cases, comparison result, and watch window', async () => {
    await draw({}, { params: { task: 'drafter.write', suite: suiteId, run: runId, shadow: shadowId } });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      '1 of 1 suites have saved cases. 1 cases stored.',
    );
    expect(page.getByTestId('shadow')).not.toBeNull();
    expect(page.getByTestId('suite-drafter.write')).not.toBeNull();
    expect(page.getByTestId('case-plain-case')).not.toBeNull();
    expect(page.getByTestId('result')).not.toBeNull();
    expect(page.getByTestId('on-watch-card')).not.toBeNull();
    expect(page.getByTestId('shadow-promote').getAttribute('aria-disabled')).toBe('true');
  });

  it('requires DANGER confirm for running a suite, removing a case, and updating pass bars', async () => {
    const drawn = await draw(
      {
        'evaluation.run': [needsConfirm('Run drafter.write suite ($0.40).'), ok(sampleRunRef)],
        'evaluation.case_remove': [
          needsConfirm('Remove plain-case.'),
          ok({ task: 'drafter.write', evaluation_id: suiteId, key: 'plain-case', cases: 0 }),
        ],
        'evaluation.gate_set': [
          needsConfirm('Update pass bars for drafter.write.'),
          ok({
            task: 'drafter.write',
            evaluation_id: suiteId,
            bars: { pass_bar: 0.9, max_drop: 0.03 },
            before: { pass_bar: 0.85, max_drop: 0.05 },
          }),
        ],
      },
      { params: { task: 'drafter.write', run: runId, shadow: shadowId } },
    );

    await drawn.press('Run a suite');
    await drawn.press('Run evaluation');
    expect(drawn.api.callsOf('evaluation.run').map((c) => c.confirm)).toEqual([false]);
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('evaluation.run').map((c) => c.confirm)).toEqual([false, true]);

    await drawn.user.type(page.getByTestId('remove-reason-plain-case'), 'Duplicate');
    await drawn.press('Remove plain-case');
    expect(drawn.api.callsOf('evaluation.case_remove').map((c) => c.confirm)).toEqual([false]);
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('evaluation.case_remove').map((c) => c.confirm)).toEqual([false, true]);

    await drawn.user.type(page.getByTestId('gate-reason'), 'Stricter bar');
    await drawn.press('Update pass bars');
    expect(drawn.api.callsOf('evaluation.gate_set').map((c) => c.confirm)).toEqual([false]);
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('evaluation.gate_set').map((c) => c.confirm)).toEqual([false, true]);
  });

  it('stops a shadow run and rolls back a watched route', async () => {
    const drawn = await draw(
      {
        'model.shadow_stop': ok({
          ...shadowDetail,
          is_running: false,
          ended_at: '2027-01-12T09:00:00.000Z',
          how_ended: 'by_hand',
        }),
        'model.route_rollback': [
          needsConfirm('Roll back drafter.write.'),
          ok({
            route: null,
            replaced: { id: routeV2Id, task: 'drafter.write', org_id: null, version: 2 },
            ended_shadow_run_id: null,
          }),
        ],
      },
      { params: { task: 'drafter.write', shadow: shadowId } },
    );

    await drawn.press('Stop shadow run');
    expect(drawn.api.callsOf('model.shadow_stop')).toMatchObject([{ input: { shadow_run_id: shadowId } }]);

    await drawn.user.type(page.getByTestId('watch-reason-drafter.write'), 'Fallback spike');
    await drawn.press('Roll back drafter.write');
    expect(drawn.api.callsOf('model.route_rollback').map((c) => c.confirm)).toEqual([false]);
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('model.route_rollback').map((c) => c.confirm)).toEqual([false, true]);
  });

  it('handles loading, empty, refused, broken, and role guards', async () => {
    const loading = await draw({ 'evaluation.list': stuck });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Evaluations and shadow runs');
    loading.unmount();

    const empty = await draw({
      'evaluation.list': ok({
        suites: [],
        counts: { suites: 0, with_cases: 0, cases: 0, running: 0 },
        spent_today_micros: 0,
      }),
    });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      'No evaluation suite is configured yet.',
    );
    empty.unmount();

    const ref = await draw({ 'evaluation.list': refused('scope', 'Not allowed.') });
    expect(page.getByText('Not allowed.')).not.toBeNull();
    ref.unmount();

    const fail = await draw({ 'evaluation.list': broken });
    expect(page.getByRole('button', { name: 'Retry' })).not.toBeNull();
    fail.unmount();

    await draw({}, { params: { task: 'drafter.write', shadow: shadowId }, person: 'support' });
    expect(page.getByTestId('save-gate-bars').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('add-case').getAttribute('aria-disabled')).toBe('true');
  });
});
