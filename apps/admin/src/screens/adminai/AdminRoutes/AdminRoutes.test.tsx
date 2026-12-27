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
import { describe, expect, it, vi } from 'vitest';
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
    {
      place: 1,
      provider: 'gemini',
      model: 'gemini-2.5-pro',
      tier: 'most_capable',
      calls: 24,
      answered: 24,
      share: 0.35,
      cost_micros: 280_000,
      cost_per_answer_micros: 11_667,
      median_ms: 12_300,
      slowest_twentieth_ms: 25_000,
      failures: {},
      fallbacks: 1,
      evaluation: null,
      signals: [],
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

const historyV1: RouteHistoryItem = {
  ...makeVersion({
    id: routeV1Id,
    version: 1,
    state: 'earlier',
    kind: 'fixed',
    deadline_ms: 45_000,
    retries: 1,
    note: 'Starting route',
  }),
  compared_with: null,
  changes: [],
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
  it('renders task counts, active route details, decision model, and history with nav landmark', async () => {
    await draw({}, { params: { show: 'most_used', task: 'drafter.write' } });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      '2 tasks have a route. 1 still run on their starting guess.',
    );
    expect(page.getByRole('navigation', { name: 'AI views' })).not.toBeNull();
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
    expect(drawn.engine.holds.has('dirty')).toBe(true);
    await drawn.press('Save draft');
    expect(drawn.api.callsOf('model.route_draft_save')).toMatchObject([
      { input: { task: 'drafter.write', kind: 'decision', note: 'Try gemini second' } },
    ]);
    expect((page.getByTestId('draft-note') as HTMLInputElement).value).toBe('');
    expect(page.getByText('Saved draft version 3. It serves nothing until promoted.')).not.toBeNull();
    await drawn.user.type(page.getByTestId('draft-note'), 'Next edit');
    expect(page.queryByText('Saved draft version 3. It serves nothing until promoted.')).toBeNull();

    const dl = page.getByTestId('task-deadline') as HTMLInputElement;
    await drawn.user.clear(dl);
    await drawn.user.type(dl, '45000');
    expect(drawn.engine.holds.has('dirty')).toBe(true);
    await drawn.user.type(page.getByTestId('task-note'), 'Shorter deadline');
    await drawn.press('Save deadline and retries');
    expect(drawn.api.callsOf('model.task_update')).toMatchObject([
      { input: { task: 'drafter.write', deadline_ms: 45_000, retries: 2, note: 'Shorter deadline' } },
    ]);
  });

  it('navigates to AdminEvaluations on the created run when model.shadow_start finishes', async () => {
    const createdShadow = fixedId('shadow_run', 'new-shadow');
    const drawn = await draw(
      {
        'model.route_get': ok({
          ...routeDetail,
          route: draftVersion,
          shadow: null,
          promotion: { is_met: false, missing: [] },
        }),
        'model.shadow_start': ok({
          ...shadowDetail,
          id: createdShadow,
          task: 'drafter.write',
        }),
      },
      { params: { task: 'drafter.write', version: 3 } },
    );

    await drawn.press('Start shadow run');
    expect(drawn.api.callsOf('model.shadow_start').length).toBe(1);
    expect(drawn.address()).toBe(`/ai/evaluations?task=drafter.write&shadow=${createdShadow}`);
  });

  it('preserves pinned model pairs, blocks unknown providers, and rejects invalid max_output_tokens', async () => {
    const pinnedDetail: RouteDetail = {
      ...routeDetail,
      route: makeVersion({
        pairs: [
          {
            place: 0,
            provider: 'anthropic',
            provider_name: 'Anthropic',
            model: 'claude-pinned-2026',
            tier: null,
            settings: { effort: 'medium', max_output_tokens: 2048 },
            skipped: null,
            missing: [],
          },
        ],
      }),
    };
    const drawn = await draw(
      {
        'model.route_get': ok(pinnedDetail),
        'model.route_draft_save': ok({
          ...draftVersion,
          problems: [],
          promotion: { is_met: false, missing: [] },
        }),
      },
      { params: { task: 'drafter.write' } },
    );

    expect(page.getByTestId('pair-0').textContent).toContain('claude-pinned-2026');
    const maxOut = page.getByTestId('pair-max-out-0') as HTMLInputElement;
    await drawn.user.clear(maxOut);
    await drawn.user.type(maxOut, 'abc');
    await drawn.user.type(page.getByTestId('draft-note'), 'Bad max out');
    expect(page.getByTestId('save-draft').getAttribute('aria-disabled')).toBe('true');

    await drawn.user.clear(maxOut);
    await drawn.user.type(maxOut, '3000');
    await drawn.press('Save draft');
    expect(drawn.api.callsOf('model.route_draft_save')).toMatchObject([
      {
        input: {
          pairs: [
            {
              provider: 'anthropic',
              model: 'claude-pinned-2026',
              settings: { effort: 'medium', max_output_tokens: 3000 },
            },
          ],
        },
      },
    ]);
    drawn.unmount();

    const unknownDetail: RouteDetail = {
      ...routeDetail,
      route: makeVersion({
        pairs: [
          {
            place: 0,
            provider: 'acme_ai',
            provider_name: 'Acme AI',
            model: 'acme-1',
            tier: 'balanced',
            settings: { effort: null, max_output_tokens: null },
            skipped: null,
            missing: [],
          },
        ],
      }),
    };
    await draw({ 'model.route_get': ok(unknownDetail) }, { params: { task: 'drafter.write' } });
    expect(page.getByTestId('pair-0').textContent).toContain('Acme AI');
    expect(page.getByTestId('save-draft').getAttribute('aria-disabled')).toBe('true');
  });

  it('preserves all rule conditions and updates rule pair indices when reordering or removing pairs', async () => {
    const ruleDetail: RouteDetail = {
      ...routeDetail,
      route: makeVersion({
        kind: 'rule',
        rules: [
          {
            when: {
              input_tokens_from: 500,
              input_tokens_below: 4000,
              has_images: false,
              languages: ['en', 'fr'],
              plans: ['pro'],
              budget_left_below: 0.25,
              attempt_from: 2,
            },
            pair: 1,
          },
        ],
      }),
    };
    const drawn = await draw(
      {
        'model.route_get': ok(ruleDetail),
        'model.route_draft_save': ok({
          ...draftVersion,
          kind: 'rule',
          problems: [],
          promotion: { is_met: false, missing: [] },
        }),
      },
      { params: { task: 'drafter.write' } },
    );

    // Move pair 2 up to position 1: metrics follow original identity (12,300 ms moves to pair-0)
    await drawn.press('Move pair 2 up');
    expect(page.getByTestId('pair-0').textContent).toContain('12,300 ms');
    expect(page.getByTestId('pair-1').textContent).toContain('8,100 ms');

    // Rule originally targeted pair 1 (Gemini); after swap it should target pair 0
    await drawn.user.type(page.getByTestId('draft-note'), 'Swap pairs');
    await drawn.press('Save draft');
    expect(drawn.api.callsOf('model.route_draft_save')).toMatchObject([
      {
        input: {
          kind: 'rule',
          rules: [
            {
              pair: 0,
              when: {
                input_tokens_from: 500,
                input_tokens_below: 4000,
                has_images: false,
                languages: ['en', 'fr'],
                plans: ['pro'],
                budget_left_below: 0.25,
                attempt_from: 2,
              },
            },
          ],
        },
      },
    ]);

    // Removing pair 1 resets the rule referencing it back to pair 1 and shows a warning
    await drawn.press('Remove pair 1');
    expect(page.getByTestId('rule-pair-reset-warn')).not.toBeNull();
  });

  it('blocks save-draft when first pair is missing required capabilities and tracks earlier version in select', async () => {
    const missingDetail: RouteDetail = {
      ...routeDetail,
      route: makeVersion({
        version: 1,
        state: 'earlier',
        pairs: [
          {
            place: 0,
            provider: 'anthropic',
            provider_name: 'Anthropic',
            model: 'claude-fast',
            tier: 'fast',
            settings: { effort: null, max_output_tokens: null },
            skipped: null,
            missing: ['structured_output'],
          },
          ...(routeDetail.route.pairs[1] === undefined ? [] : [routeDetail.route.pairs[1]]),
        ],
      }),
    };
    const drawn = await draw(
      { 'model.route_get': ok(missingDetail) },
      { params: { task: 'drafter.write', version: 1 } },
    );
    expect(page.getByTestId('first-pair-missing')).not.toBeNull();
    await drawn.user.type(page.getByTestId('draft-note'), 'Try saving');
    expect(page.getByTestId('save-draft').getAttribute('aria-disabled')).toBe('true');

    // Moving valid pair 2 to position 1 clears the first-pair block
    await drawn.press('Move pair 2 up');
    expect(page.queryByTestId('first-pair-missing')).toBeNull();
    expect(page.getByTestId('save-draft').getAttribute('aria-disabled')).not.toBe('true');

    // Earlier v1 appears in version switcher
    const select = within(page.getByTestId('version-select')).getByRole('combobox') as HTMLSelectElement;
    expect([...select.options].some((o) => o.value === '1')).toBe(true);
    // Provider rule label should not collide with Fallback label
  });

  it('gates override_reason for non-owner admin and allows owner override', async () => {
    const blockedDetail: RouteDetail = {
      ...routeDetail,
      route: draftVersion,
      promotion: {
        is_met: false,
        missing: [
          {
            place: 0,
            provider: 'anthropic',
            model: 'claude-sonnet-4',
            needs: 'evaluation',
            why: 'Not run yet',
            can_be_overridden: true,
            eval_run_id: null,
          },
        ],
      },
    };
    const adminDrawn = await draw(
      { 'model.route_get': ok(blockedDetail) },
      { params: { task: 'drafter.write', version: 3 }, person: 'admin' },
    );
    expect((page.getByTestId('override-reason') as HTMLInputElement).readOnly).toBe(true);
    expect(page.getByTestId('promote-route').getAttribute('aria-disabled')).toBe('true');
    adminDrawn.unmount();

    const ownerDrawn = await draw(
      { 'model.route_get': ok(blockedDetail) },
      { params: { task: 'drafter.write', version: 3 }, person: 'owner' },
    );
    expect((page.getByTestId('override-reason') as HTMLInputElement).readOnly).toBe(false);
    await ownerDrawn.user.type(page.getByTestId('override-reason'), 'Urgent incident fix');
    expect(ownerDrawn.getByTestId('promote-route').getAttribute('aria-disabled')).not.toBe('true');
  });

  it('renders single history pagination button, unique anchors across tasks, and side-by-side compare modal', async () => {
    const otherTaskHistory: RouteHistoryItem = {
      ...makeVersion({
        id: fixedId('model_route', 'decide-v2'),
        task: 'decide.route',
        version: 2,
        rolled_back: {
          at: '2027-01-10T10:00:00.000Z',
          by: 'Ada Berg',
          reason: 'Back to platform default',
          to_version: null,
        },
      }),
      compared_with: 1,
      changes: [],
    };
    const drawn = await draw(
      {
        'model.route_history': [
          ok({ items: [historyItem, otherTaskHistory], next_cursor: 'page-2' }),
          ok({ items: [historyV1], next_cursor: null }),
        ],
      },
      { params: { task: 'drafter.write', version: 2 } },
    );

    // Only one Show more button (from ListReading)
    expect(page.getAllByRole('button', { name: 'Show more' })).toHaveLength(1);
    // Anchors are unique across tasks sharing version 2
    expect(page.getByTestId('version-2')).not.toBeNull();
    expect(page.getByTestId('version-decide.route-2')).not.toBeNull();
    // Null to_version does not render v0
    expect(page.getByTestId('history-card').textContent).toContain('Rolled back to platform route');
    expect(page.getByTestId('history-card').textContent).not.toContain('to v0');

    await drawn.press('Show more');
    expect(drawn.api.callsOf('model.route_history').at(-1)).toMatchObject({ input: { cursor: 'page-2' } });

    // Open Compare modal side-by-side and verify dialog hold
    const compareDrawn = await draw(
      {
        'model.route_history': ok({ items: [historyV1, historyItem], next_cursor: null }),
      },
      { params: { task: 'drafter.write', version: 2, compare: 1 } },
    );
    expect(compareDrawn.engine.holds.has('dialog')).toBe(true);
    const modal = within(page.getByTestId('compare-modal'));
    expect(modal.getByText('Version 1')).not.toBeNull();
    expect(modal.getByText('Version 2')).not.toBeNull();
    expect(modal.getByText('Recorded changes')).not.toBeNull();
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

  it('shows ChangedNote on concurrent deadline change and surfaces export failure', async () => {
    const drawn = await draw({}, { params: { task: 'drafter.write', version: 2 } });
    const dl = page.getByTestId('task-deadline') as HTMLInputElement;
    await drawn.user.clear(dl);
    await drawn.user.type(dl, '50000');

    // Simulate concurrent server update on task_update refresh
    drawn.api.answer({
      'model.route_get': ok({
        ...routeDetail,
        route: makeVersion({ deadline_ms: 90_000, changed_by: 'Grace' }),
      }),
    });
    await act(async () => {
      await drawn.engine.cache.queries.invalidateQueries();
    });
    await drawn.settle();
    expect(page.getByTestId('changed-while-editing').textContent).toContain('90000');

    // Export failure surfaces error note
    vi.spyOn(drawn.platform.files, 'save').mockRejectedValueOnce(new Error('disk full'));
    await drawn.press('Export shown routes');
    await drawn.settle();
    expect(page.getByTestId('export-error')).not.toBeNull();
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
    expect(page.getByTestId('route-editor').textContent).toContain('Provider rule');
  });

  it('disables compare at v1 and handles invalid task, filter changes, offline, notRefreshed, and part states', async () => {
    const v1Drawn = await draw(
      {
        'model.task_list': ok({
          tasks: [decideRouteTask],
          counts: { all: 1, starting_guess: 1, tuned: 0, in_shadow: 0 },
        }),
      },
      { params: { task: 'decide.route', version: 1 } },
    );
    expect(page.getByRole('button', { name: 'Compare two versions' }).getAttribute('aria-disabled')).toBe(
      'true',
    );
    v1Drawn.unmount();

    const badTask = await draw({}, { params: { task: 'not.a.task' } });
    expect(page.getByText('No model task has the name not.a.task.')).not.toBeNull();
    badTask.unmount();

    const partDrawn = await draw({
      'model.task_list': ok(
        { tasks: [drafterTask], counts: { all: 10, starting_guess: 1, tuned: 1, in_shadow: 1 } },
        { part: { n: 1, of: 10, narrow: 'Choose a filter.' } },
      ),
    });
    expect(page.getByTestId('part').textContent).toContain('10');
    await drawnFilterCheck(partDrawn);

    // Offline disables mutations and away keeps last reading with not-refreshed note
    partDrawn.api.answer({ 'model.route_get': away });
    await act(async () => {
      await partDrawn.engine.cache.queries.invalidateQueries();
    });
    await partDrawn.settle();
    expect(page.getAllByTestId('not-refreshed').length).toBeGreaterThan(0);

    await act(async () => partDrawn.platform.setOnline(false));
    await partDrawn.settle();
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

async function drawnFilterCheck(drawn: Awaited<ReturnType<typeof draw>>) {
  await drawn.user.click(page.getByTestId('filter-all'));
  await drawn.settle();
  expect(drawn.api.callsOf('model.task_list').at(-1)).toMatchObject({ input: { show: 'all' } });
}
