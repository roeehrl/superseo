import {
  type Answers,
  away,
  broken,
  fixedId,
  needsConfirm,
  ok,
  refused,
  stuck,
} from '@superseo/screens/testing';
import { act, screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';
import type { EvalRunDetail, EvalSuite, ShadowRun, SuiteEntry, WatchItem } from './parts/evals.ts';

const suiteId = fixedId('evaluation', 'drafter');
const otherSuiteId = fixedId('evaluation', 'reviewer');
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

const failedGateRunRef = {
  ...sampleRunRef,
  id: fixedId('eval_run', 'drafter-failed'),
  passed: false,
  won: false,
  score: 0.5,
  must_pass_failures: 1,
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
  runs: [sampleRunRef, failedGateRunRef],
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
  it('shows shadow title when running, suites, nav landmark, run outcome chips, and watch window', async () => {
    await draw({}, { params: { task: 'drafter.write', suite: suiteId, run: runId, shadow: shadowId } });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      'Shadow run on drafter.write: 163 sampled, 37 more needed.',
    );
    expect(page.getByRole('navigation', { name: 'AI views' })).not.toBeNull();
    expect(page.getByTestId('shadow')).not.toBeNull();
    expect(page.getByTestId('suite-drafter.write')).not.toBeNull();
    expect(page.getByTestId('case-plain-case')).not.toBeNull();
    expect(page.getByTestId('result')).not.toBeNull();
    expect(page.getByTestId('on-watch-card')).not.toBeNull();
    expect(page.getByTestId('shadow-promote').getAttribute('aria-disabled')).toBe('true');
    // Passed vs Failed chips distinguished for state='done'
    expect(page.getByTestId('suite-detail').textContent).toContain('Passed');
    expect(page.getByTestId('suite-detail').textContent).toContain('Failed');
  });

  it('loads suite by ?suite=<id> when ?task= is absent and discloses invalid ?task=', async () => {
    const bySuite = await draw({}, { params: { suite: otherSuiteId } });
    expect(bySuite.api.callsOf('evaluation.get')).toMatchObject([{ input: { evaluation_id: otherSuiteId } }]);
    bySuite.unmount();

    await draw({}, { params: { task: 'bogus.task' } });
    expect(page.getByTestId('invalid-task-note').textContent).toContain('bogus.task');
    expect(page.queryByTestId('suite-detail')).toBeNull();
  });

  it('shows neutral empty state when no shadow run is active without ?shadow= param', async () => {
    await draw(
      { 'model.shadow_get': refused('not_found', 'There is no such shadow run in this organization.') },
      { params: {} },
    );
    expect(page.queryByText('There is no such shadow run in this organization.')).toBeNull();
    expect(page.getByTestId('shadow').textContent).toContain('Start a shadow run');
  });

  it('preserves reference, images, outside, extra fields, secondary graders, and non-named code checks on case save', async () => {
    const richCase: EvalSuite['cases'][number] = {
      key: 'rich-case',
      is_must_pass: false,
      tags: ['regression'],
      product_type: null,
      came_from: 'own_run',
      graded_by: ['code', 'judge'],
      input: {
        job: 'Check citations',
        reference: [{ name: 'fact.txt', text: 'Sky is blue' }],
        images: ['img-1'],
        outside: [{ source: 'https://example.com', characters: 42 }],
        extra_field: 'keep-me',
      },
      expected: { ok: true },
      graders: [
        { kind: 'code', check: 'includes', path: 'body', texts: ['blue'] },
        { kind: 'judge', rubric: 'Secondary judge rubric' },
      ],
    };

    const drawn = await draw(
      {
        'evaluation.get': ok({ ...suiteDetail, cases: [richCase] }),
        'evaluation.case_save': ok({
          task: 'drafter.write',
          evaluation_id: suiteId,
          case: richCase,
          is_new: false,
          cases: 1,
        }),
      },
      { params: { task: 'drafter.write' } },
    );

    await drawn.press('Edit rich-case');
    expect(drawn.engine.holds.has('dialog')).toBe(true);
    expect((page.getByTestId('case-key-input') as HTMLInputElement).readOnly).toBe(true);
    expect(page.getByTestId('case-unsupported-grader-note')).not.toBeNull();
    expect(page.getByTestId('case-extra-graders-note')).not.toBeNull();

    await drawn.user.type(page.getByTestId('case-job-input'), ' updated');
    expect(drawn.engine.holds.has('dirty')).toBe(true);

    // Suite rubric too short blocks save instead of silently dropping
    await drawn.user.type(page.getByTestId('case-suite-rubric-input'), 'short');
    expect(page.getByTestId('save-case').getAttribute('aria-disabled')).toBe('true');
    await drawn.user.clear(page.getByTestId('case-suite-rubric-input'));

    await drawn.press('Save case');
    expect(drawn.api.callsOf('evaluation.case_save')).toMatchObject([
      {
        input: {
          task: 'drafter.write',
          case: {
            key: 'rich-case',
            input: {
              job: 'Check citations updated',
              reference: [{ name: 'fact.txt', text: 'Sky is blue' }],
              images: ['img-1'],
              outside: [{ source: 'https://example.com' }],
              extra_field: 'keep-me',
            },
            graders: [
              { kind: 'code', check: 'includes', path: 'body', texts: ['blue'] },
              { kind: 'judge', rubric: 'Secondary judge rubric' },
            ],
            came_from: 'own_run',
          },
        },
      },
    ]);
  });

  it('enforces owner-only gates on must_pass cases, suite rubric, and shadow override', async () => {
    const blockedShadow: ShadowRun = {
      ...shadowDetail,
      comparison: { ...shadowDetail.comparison, still_needed: 0 },
      promotion: {
        is_met: false,
        missing: [
          {
            place: 0,
            provider: 'gemini',
            model: 'gemini-2.5-pro',
            needs: 'evaluation',
            why: 'Pending suite',
            can_be_overridden: true,
            eval_run_id: null,
          },
        ],
      },
    };
    const drawn = await draw(
      { 'model.shadow_get': ok(blockedShadow) },
      { params: { task: 'drafter.write', shadow: shadowId }, person: 'admin' },
    );

    // Non-owner admin cannot remove must_pass case
    expect(page.getByTestId('remove-case-plain-case').getAttribute('aria-disabled')).toBe('true');
    // Non-owner admin cannot override shadow promotion
    expect((page.getByTestId('shadow-override-reason') as HTMLInputElement).readOnly).toBe(true);
    expect(page.getByTestId('shadow-promote').getAttribute('aria-disabled')).toBe('true');

    // Non-owner admin cannot change existing suite rubric or remove must_pass tag
    await drawn.press('Edit plain-case');
    expect((page.getByTestId('case-suite-rubric-input') as HTMLInputElement).readOnly).toBe(true);
    await drawn.user.clear(page.getByTestId('case-tags-input'));
    expect(page.getByTestId('save-case').getAttribute('aria-disabled')).toBe('true');
  });

  it('hides promote on active candidate route, translates outcomes, and notes truncated requests', async () => {
    const requests = Array.from({ length: 25 }, (_, i) => ({
      id: fixedId('shadow_run', `req-${i}`),
      at: '2027-01-11T10:00:00.000Z',
      org_id: null,
      org_name: 'Sample Org',
      input_tokens: 100,
      output_tokens: 50,
      better: 'candidate' as const,
      candidate_outcome: 'rate_limited',
      cost_difference_micros: -100,
      ms_difference: -50,
    }));
    const activeCandidateShadow: ShadowRun = {
      ...shadowDetail,
      candidate: {
        kind: 'route',
        id: routeV3Id,
        route: { ...candidateRoute, state: 'active' },
      },
      requests,
    };
    await draw(
      { 'model.shadow_get': ok(activeCandidateShadow) },
      { params: { task: 'drafter.write', shadow: shadowId } },
    );
    expect(page.queryByTestId('shadow-promote')).toBeNull();
    expect(page.getByTestId('shadow').textContent).toContain('Candidate · Route');
    expect(page.getByTestId('shadow').textContent).toContain('Rate limited');
    expect(page.getByTestId('shadow-requests-truncated').textContent).toContain('20 of 25');
  });

  it('starts route and playbook shadow runs via StartShadowModal and renders one_case Outside with dialog hold', async () => {
    const newShadow = fixedId('shadow_run', 'started-pb');
    const drawn = await draw(
      {
        'model.shadow_start': ok({ ...shadowDetail, id: newShadow }),
        'playbook.shadow_start': ok({ ...shadowDetail, id: newShadow }),
      },
      { params: { task: 'drafter.write' } },
    );

    await drawn.press('New shadow run');
    expect(drawn.engine.holds.has('dialog')).toBe(true);
    await drawn.press('Start route shadow run');
    expect(drawn.api.callsOf('model.shadow_start').length).toBe(1);

    await drawn.press('New shadow run');
    await drawn.press('Playbook version');
    await drawn.press('Start playbook shadow run');
    expect(drawn.api.callsOf('playbook.shadow_start').length).toBe(1);

    // One-case Outside rendering + dialog hold
    const oneCaseDetail: EvalRunDetail = {
      ...runDetail,
      one_case: {
        key: 'plain-case',
        case: suiteDetail.cases[0] ?? null,
        candidate: { stands_in: 'cand-1', characters: 29 },
        baseline: null,
      },
    };
    const caseDrawn = await draw(
      {
        'evaluation.run_get': ok(oneCaseDetail, {
          outside: [
            {
              from: 'cand-1',
              source: 'candidate',
              read_at: '2027-01-09T08:20:00.000Z',
              text: 'Saved candidate response text',
            },
          ],
        }),
      },
      { params: { task: 'drafter.write', run: runId } },
    );
    expect(caseDrawn.engine.holds.has('dialog')).toBe(true);
    expect(page.getByTestId('one-case-candidate-answer').textContent).toContain(
      'Saved candidate response text',
    );
  });

  it('validates partial RunSuiteModal inputs, shows ChangedNote on pass bars, and uses dedicated missing-reason copy', async () => {
    const drawn = await draw({}, { params: { task: 'drafter.write', shadow: shadowId } });

    // Empty remove/watch reason shows dedicated copy (not bars.invalid)
    expect(page.getByTestId('remove-case-plain-case').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('watch-rollback-drafter.write').getAttribute('aria-disabled')).toBe('true');

    // RunSuiteModal blocks partial playbook (type selected without version)
    await drawn.press('Run a suite');
    await drawn.user.selectOptions(
      within(page.getByTestId('run-playbook-type')).getByRole('combobox'),
      'Store app',
    );
    expect(page.getByTestId('submit-run-eval').getAttribute('aria-disabled')).toBe('true');
    const closeBtn = page.getAllByRole('button', { name: 'Close case view' })[0];
    expect(closeBtn).toBeDefined();
    if (closeBtn !== undefined) await drawn.user.click(closeBtn);
    await drawn.settle();

    // ChangedNote appears when bars change underneath dirty form
    const bar = page.getByTestId('gate-pass-bar') as HTMLInputElement;
    await drawn.user.clear(bar);
    await drawn.user.type(bar, '0.9');
    drawn.api.answer({
      'evaluation.get': ok({ ...suiteDetail, bars: { pass_bar: 0.95, max_drop: 0.02 }, changed_by: 'Grace' }),
    });
    await act(async () => {
      await drawn.engine.cache.queries.invalidateQueries();
    });
    await drawn.settle();
    expect(page.getByTestId('changed-while-editing').textContent).toContain('0.95');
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

  it('handles loading, empty, refused, broken, offline, notRefreshed, and role guards', async () => {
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

    const live = await draw({}, { params: { task: 'drafter.write', shadow: shadowId }, person: 'support' });
    expect(page.getByTestId('save-gate-bars').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('add-case').getAttribute('aria-disabled')).toBe('true');

    live.api.answer({ 'evaluation.get': away });
    await act(async () => {
      await live.engine.cache.queries.invalidateQueries();
    });
    await live.settle();
    expect(page.getAllByTestId('not-refreshed').length).toBeGreaterThan(0);

    await act(async () => live.platform.setOnline(false));
    await live.settle();
    expect(page.getByTestId('save-gate-bars').getAttribute('aria-disabled')).toBe('true');
  });
});
