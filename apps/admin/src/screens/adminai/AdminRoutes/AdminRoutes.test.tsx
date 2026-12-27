import { type Answers, broken, fixedId, needsConfirm, ok, refused, stuck } from '@superseo/screens/testing';
import { screen as page } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';
import type {
  PriceUsage,
  RouteDetail,
  RouteHistoryItem,
  RouteVersion,
  ShadowRun,
  TaskEntry,
} from './parts/routes.ts';

const routeV1Id = fixedId('model_route', 'drafter-v1');
const routeV2Id = fixedId('model_route', 'drafter-v2');
const routeDraftId = fixedId('model_route', 'drafter-v3');
const shadowId = fixedId('shadow_run', 'drafter-shadow');
const evalRunId = fixedId('eval_run', 'drafter-eval');

const makeVersion = (more: Partial<RouteVersion> = {}): RouteVersion => ({
  id: routeV2Id,
  task: 'drafter.write',
  org_id: null,
  version: 2,
  state: 'active',
  kind: 'decision',
  pairs: [
    {
      place: 0,
      provider: 'anthropic',
      provider_name: 'Anthropic',
      model: 'claude-sonnet-4',
      tier: 'balanced',
      settings: { effort: 'low', max_output_tokens: 1200 },
      skipped: null,
      missing: [],
    },
    {
      place: 1,
      provider: 'gemini',
      provider_name: 'Gemini',
      model: 'gemini-2.5-pro',
      tier: 'most_capable',
      settings: { effort: 'high', max_output_tokens: 4000 },
      skipped: null,
      missing: [],
    },
  ],
  rules: [],
  deadline_ms: 60_000,
  retries: 2,
  is_starting_guess: false,
  has_one_provider: false,
  gate: {
    eval_run_id: evalRunId,
    passed: true,
    score: 0.85,
    baseline_score: 0.82,
    cases: 40,
    must_pass_failures: 0,
    finished_at: '2027-01-09T08:00:00.000Z',
  },
  override: null,
  shadow: null,
  changed_by: 'Ada Berg',
  note: 'Moved primary to balanced',
  created_at: '2027-01-09T08:00:00.000Z',
  activated_at: '2027-01-09T08:05:00.000Z',
  promoted_at: '2027-01-09T08:05:00.000Z',
  watched_until: '2027-02-06T08:05:00.000Z',
  rolls_back_to: 1,
  rolled_back: null,
  ...more,
});

const draftVersion = makeVersion({
  id: routeDraftId,
  version: 3,
  state: 'draft',
  activated_at: null,
  promoted_at: null,
  watched_until: null,
  rolls_back_to: null,
  gate: null,
});

const shadowRef = {
  id: shadowId,
  candidate_route_id: routeDraftId,
  candidate_version: 3,
  started_at: '2027-01-10T08:00:00.000Z',
  ends_at: '2027-01-17T08:00:00.000Z',
  ended_at: null,
  sampled: 42,
  graded: 30,
  verdict: 'too_few' as const,
};

const shadowDetail: ShadowRun = {
  id: shadowId,
  task: 'drafter.write',
  is_running: true,
  candidate: { kind: 'route', id: routeDraftId, route: draftVersion },
  live: makeVersion(),
  live_share: 0.2,
  cost_ceiling_micros: 5_000_000,
  spent_micros: 1_200_000,
  started_at: '2027-01-10T08:00:00.000Z',
  started_by: 'Ada Berg',
  ends_at: '2027-01-17T08:00:00.000Z',
  ended_at: null,
  how_ended: null,
  ended_by: null,
  comparison: {
    sampled: 42,
    graded: 30,
    wins: 12,
    ties: 10,
    losses: 8,
    win_share: { value: 0.6, low: 0.4, high: 0.78 },
    verdict: 'too_few',
    still_needed: 170,
    live: { cost_per_call_micros: 10_000, median_ms: 9_800, nine_in_ten_ms: 21_000, late: 0 },
    candidate: { cost_per_call_micros: 7_400, median_ms: 8_200, nine_in_ten_ms: 19_000, late: 1 },
    cost_difference_micros: -2_600,
    ms_difference: -1_600,
  },
  by_day: [{ day: '2027-01-11', sampled: 20 }],
  requests: [],
  differed_most: [],
  promotion: null,
};

const drafterTask: TaskEntry = {
  task: 'drafter.write',
  does: 'Writes a draft',
  used_by: ['drafter'],
  needs: ['structured_output'],
  needs_also: null,
  provider_rule: null,
  fallback: 'next_pair',
  when_none_answers: null,
  route: makeVersion(),
  is_served: true,
  drafts: [3],
  shadow: shadowRef,
  own_routes: 0,
  last_24_hours: { calls: 64, cost_micros: 680_000, fallbacks: 1 },
};

const decideRouteTask: TaskEntry = {
  task: 'decide.route',
  does: 'Picks a pair from a route',
  used_by: ['router'],
  needs: ['structured_output'],
  needs_also: null,
  provider_rule: null,
  fallback: 'next_pair',
  when_none_answers: null,
  route: makeVersion({
    id: fixedId('model_route', 'decide-route'),
    task: 'decide.route',
    kind: 'fixed',
    version: 1,
    is_starting_guess: true,
    deadline_ms: 3_000,
    retries: 0,
    gate: null,
    rolls_back_to: null,
  }),
  is_served: true,
  drafts: [],
  shadow: null,
  own_routes: 0,
  last_24_hours: { calls: 87, cost_micros: 20_000, fallbacks: 0 },
};

const routeDetail: RouteDetail = {
  task: {
    task: drafterTask.task,
    does: drafterTask.does,
    used_by: drafterTask.used_by,
    needs: drafterTask.needs,
    needs_also: drafterTask.needs_also,
    provider_rule: drafterTask.provider_rule,
    fallback: drafterTask.fallback,
    when_none_answers: drafterTask.when_none_answers,
  },
  route: makeVersion(),
  active_version: 2,
  drafts: [3],
  shadow: shadowRef,
  problems: [],
  numbers: [
    {
      place: 0,
      provider: 'anthropic',
      model: 'claude-sonnet-4',
      tier: 'balanced',
      calls: 40,
      answered: 39,
      share: 0.65,
      cost_micros: 400_000,
      cost_per_answer_micros: 10_256,
      median_ms: 8_100,
      slowest_twentieth_ms: 19_000,
      failures: {},
      fallbacks: 0,
      evaluation: null,
      signals: [{ signal: 'sent_back', count: 3, of: 25, mean_distance: null }],
    },
  ],
  signals: [],
  promotion: null,
};

const historyItem: RouteHistoryItem = {
  ...makeVersion(),
  compared_with: 1,
  changes: [{ what: 'pair', place: 0, before: 'anthropic · most_capable', after: 'anthropic · balanced' }],
};

const usage: PriceUsage = {
  from: '2027-01-11T09:00:00.000Z',
  until: '2027-01-12T09:00:00.000Z',
  step: 'hour',
  total: {
    calls: 151,
    cost_micros: 700_000,
    shadow: { calls: 0, cost_micros: 0 },
    batch: { calls: 0, cost_micros: 0 },
  },
  over_time: [],
  by_organization: [],
  by_task: [],
  by_provider: [],
  choices: [
    {
      task: 'decide.route',
      at: '2027-01-12T08:15:00.000Z',
      provider: 'anthropic',
      model: 'claude-sonnet-4',
      tier: 'balanced',
      chosen: 1,
    },
  ],
};

const answers: Answers<'admin'> = {
  'model.task_list': ok({
    tasks: [drafterTask, decideRouteTask],
    counts: { all: 2, starting_guess: 1, tuned: 1, in_shadow: 1 },
  }),
  'model.route_get': ok(routeDetail),
  'model.route_history': ok({ items: [historyItem], next_cursor: null }),
  'model.shadow_get': ok(shadowDetail),
  'price.usage': ok(usage),
};

const draw = (
  more: Answers<'admin'> = {},
  options: Omit<NonNullable<Parameters<typeof renderScreen<'AdminRoutes'>>[1]>, 'answers'> = {},
) => renderScreen('AdminRoutes', { ...options, answers: { ...answers, ...more } });

conformsToList('AdminRoutes', {
  params: { show: 'most_used', task: 'drafter.write', version: 2 },
  answers,
});

describe('AdminRoutes', () => {
  it('renders task counts, active route details, decision model, and history', async () => {
    await draw({}, { params: { show: 'most_used', task: 'drafter.write' } });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      '2 tasks have a route. 1 still run on their starting guess.',
    );
    expect(page.getByTestId('task-drafter.write')).not.toBeNull();
    expect(page.getByTestId('pair-0')).not.toBeNull();
    expect(page.getByTestId('version-2')).not.toBeNull();
    expect(page.getByTestId('decision-model')).not.toBeNull();
  });

  it('saves a route draft and updates deadline/retries', async () => {
    const drawn = await draw(
      {
        'model.route_draft_save': ok({
          ...draftVersion,
          problems: [],
          promotion: { is_met: false, missing: [] },
        }),
        'model.task_update': ok(makeVersion({ version: 4, deadline_ms: 45_000, retries: 1 })),
      },
      { params: { task: 'drafter.write' } },
    );

    await drawn.user.type(page.getByTestId('draft-note'), 'Try gemini second');
    await drawn.press('Save draft');
    expect(drawn.api.callsOf('model.route_draft_save')).toMatchObject([
      { input: { task: 'drafter.write', kind: 'decision', note: 'Try gemini second' } },
    ]);

    const dl = page.getByTestId('task-deadline') as HTMLInputElement;
    await drawn.user.clear(dl);
    await drawn.user.type(dl, '45000');
    await drawn.user.type(page.getByTestId('task-note'), 'Shorter deadline');
    await drawn.press('Save deadline and retries');
    expect(drawn.api.callsOf('model.task_update')).toMatchObject([
      { input: { task: 'drafter.write', deadline_ms: 45_000, retries: 2, note: 'Shorter deadline' } },
    ]);
  });

  it('requires DANGER confirm before promoting or rolling back a route', async () => {
    const drawn = await draw(
      {
        'model.route_get': ok({
          ...routeDetail,
          route: draftVersion,
          promotion: { is_met: true, missing: [] },
        }),
        'model.route_set': [
          needsConfirm('Promote version 3 for drafter.write.'),
          ok({ route: makeVersion({ version: 3 }), replaced: null, ended_shadow_run_id: null }),
        ],
      },
      { params: { task: 'drafter.write', version: 3 } },
    );

    await drawn.press('Promote version 3');
    expect(drawn.api.callsOf('model.route_set').map((c) => c.confirm)).toEqual([false]);
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('model.route_set').map((c) => c.confirm)).toEqual([false, true]);
    drawn.unmount();

    const rbDrawn = await draw(
      {
        'model.route_rollback': [
          needsConfirm('Roll back drafter.write to version 1.'),
          ok({
            route: makeVersion({ id: routeV1Id, version: 1 }),
            replaced: { id: routeV2Id, task: 'drafter.write', org_id: null, version: 2 },
            ended_shadow_run_id: null,
          }),
        ],
      },
      { params: { task: 'drafter.write', version: 2 } },
    );

    await rbDrawn.user.type(page.getByTestId('rollback-reason'), 'Latency regression');
    await rbDrawn.press('Roll back to v1');
    expect(rbDrawn.api.callsOf('model.route_rollback').map((c) => c.confirm)).toEqual([false]);
    await rbDrawn.user.click(page.getByTestId('confirm-yes'));
    await rbDrawn.settle();
    expect(rbDrawn.api.callsOf('model.route_rollback').map((c) => c.confirm)).toEqual([false, true]);
  });

  it('warns when reviewer.second has only one provider and blocks save', async () => {
    await draw(
      {
        'model.route_get': ok({
          ...routeDetail,
          task: {
            ...routeDetail.task,
            task: 'reviewer.second',
            provider_rule: 'always_other_than_the_writers',
            fallback: 'other_provider_only',
          },
          route: makeVersion({
            task: 'reviewer.second',
            has_one_provider: true,
            pairs: routeDetail.route.pairs.slice(0, 1),
          }),
        }),
      },
      { params: { task: 'reviewer.second' } },
    );
    expect(page.getByTestId('second-reader-warn')).not.toBeNull();
    expect(page.getByTestId('save-draft').getAttribute('aria-disabled')).toBe('true');
  });

  it('handles loading, empty, refused, broken, and support role guards', async () => {
    const loading = await draw({ 'model.task_list': stuck });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Tasks and routes');
    loading.unmount();

    const empty = await draw({
      'model.task_list': ok({
        tasks: [],
        counts: { all: 0, starting_guess: 0, tuned: 0, in_shadow: 0 },
      }),
    });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('No model task is registered yet.');
    empty.unmount();

    const ref = await draw({ 'model.task_list': refused('scope', 'Not allowed.') });
    expect(page.getByText('Not allowed.')).not.toBeNull();
    ref.unmount();

    const fail = await draw({ 'model.task_list': broken });
    expect(page.getByRole('button', { name: 'Retry' })).not.toBeNull();
    fail.unmount();

    await draw({}, { params: { task: 'drafter.write' }, person: 'support' });
    expect(page.getByTestId('save-draft').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('save-task-settings').getAttribute('aria-disabled')).toBe('true');
  });
});
