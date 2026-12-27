/** Tests for Runs: `/runs`. Chapter 18b section 2.2. */
import type { DataOf } from '@superseo/screens/define';
import { type Answers, away, broken, fixedId, ok, refused, stuck } from '@superseo/screens/testing';
import { screen as page } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const runOneId = fixedId('run', 'one');
const runTwoId = fixedId('run', 'two');
const productId = fixedId('product', 'mrfix');
const dayStart = '2027-01-12T00:00:00.000Z';
const at = '2027-01-12T09:50:00.000Z';

type RunRow = DataOf<'main', 'run.list'>['items'][number];

const runningRun: RunRow = {
  id: runOneId,
  agent_type: 'supervisor',
  agent_name: 'MrFix supervisor',
  agent_id: fixedId('agent', 'mrfix'),
  product: { id: productId, name: 'MrFix' },
  what: 'Answer two studios that replied',
  is_private: false,
  state: 'running',
  state_reason: null,
  queued_for: null,
  paused_by: null,
  trigger: 'schedule',
  started: { from: 'supervisor', by: null },
  parent_run_id: null,
  source: null,
  subagents: [],
  wait: null,
  breakpoint_stop: null,
  now: { seq: 4, name: 'outreach.write', provider: 'anthropic', tier: 'most_capable', started_at: at },
  steps_used: 4,
  max_steps: 12,
  cost_micros: 90_000,
  cost_with_subagents_micros: 90_000,
  budget_micros: 400_000,
  partial: false,
  created_at: '2027-01-12T09:40:00.000Z',
  started_at: '2027-01-12T09:41:00.000Z',
  finished_at: null,
  active_ms: 540_000,
};

const queuedRun: RunRow = {
  ...runningRun,
  id: runTwoId,
  state: 'queued',
  queued_for: 'a_free_place',
  what: 'Queued sweep run',
  now: null,
  active_ms: 0,
};

const counts = { queued: 1, running: 1, waiting: 0, done: 0, failed: 0, stopped_budget: 0, stopped: 0 };

const answers: Answers<'main'> = {
  'product.list': ok({
    items: [
      {
        id: productId,
        key: 'mrfix',
        name: 'MrFix',
        type: 'business_platform',
        one_line: 'Reviews plan sets.',
        state: 'planned',
        state_reason: null,
        state_changed_at: dayStart,
        onboarding: null,
        paused: false,
        waits: { tasks: 0, approvals: 0, handoffs: 0, questions: 0, decisions: 0, total: 0 },
        created_at: dayStart,
      },
    ],
    next_cursor: null,
  }),
  'run.list': (input: { states?: readonly string[] }) =>
    ok({
      items: input.states?.includes('running') ? [runningRun] : [runningRun, queuedRun],
      next_cursor: null,
      counts,
      total: { runs: 2, cost_micros: 180_000 },
    }),
  'run.activity': ok({
    from: '2027-01-12T07:00:00.000Z',
    to: '2027-01-12T09:00:00.000Z',
    interval_minutes: 30,
    intervals: [
      { at: '2027-01-12T07:00:00.000Z', tool_calls: 4, model_calls: 2 },
      { at: '2027-01-12T07:30:00.000Z', tool_calls: 6, model_calls: 3 },
    ],
    marks: [{ at: '2027-01-12T07:30:00.000Z', run_id: runOneId, agent_type: 'supervisor', mark: 'approval' }],
    marks_cut: false,
    total: { runs: 2, steps: 15, model_calls: 5, cost_micros: 180_000 },
  }),
  'run.start': ok({
    run_id: fixedId('run', 'new'),
    state: 'queued',
    agent_type: 'analyst',
    product_id: productId,
    budget_micros: 200_000,
  }),
  'run.trace_export': ok({
    to: 'file',
    files: [{ run_id: runOneId, file_id: fixedId('file', 'trace'), expires_at: null }],
    destination: null,
  }),
};

describe('Runs', () => {
  conformsToList('Runs', { params: {}, answers });

  it('shows summary title, running card, activity chart and runs table', async () => {
    await renderScreen('Runs', { answers });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      '2 runs. 1 is running. None wait for you.',
    );
    expect(page.getByTestId('running')).not.toBeNull();
    expect(page.getByTestId(`running-${runOneId}`)).not.toBeNull();
    expect(page.getByTestId('chart')).not.toBeNull();
    expect(page.getByTestId(`run-${runOneId}`)).not.toBeNull();
    expect(page.getByText('Waiting for a free place')).not.toBeNull();
  });

  it('exports traces as admin and shows confirmation', async () => {
    const drawn = await renderScreen('Runs', { person: 'admin', answers });
    await drawn.user.click(page.getByTestId('export-traces'));
    await drawn.settle();
    expect(page.getByText(/Exported 1 trace/i)).not.toBeNull();
    expect(drawn.api.callsOf('run.trace_export')).toMatchObject([
      { input: { run_ids: [runOneId, runTwoId], to: 'file' } },
    ]);
  });

  it('starts a new run from the modal form', async () => {
    const drawn = await renderScreen('Runs', { person: 'member', answers });
    await drawn.user.click(page.getByTestId('open-start-run'));
    await drawn.settle();
    expect(page.getByTestId('start-run-modal')).not.toBeNull();
    await drawn.user.click(page.getByTestId('start-run-submit'));
    await drawn.settle();
    expect(drawn.api.callsOf('run.start').length).toBe(1);
  });

  it('shows loading, empty, refused, fault and not-refreshed states', async () => {
    const loading = await renderScreen('Runs', { answers: { ...answers, 'run.list': stuck } });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Runs');
    loading.unmount();

    const empty = await renderScreen('Runs', {
      answers: {
        ...answers,
        'run.list': ok({
          items: [],
          next_cursor: null,
          counts: { queued: 0, running: 0, waiting: 0, done: 0, failed: 0, stopped_budget: 0, stopped: 0 },
          total: { runs: 0, cost_micros: 0 },
        }),
      },
    });
    expect(page.getByText(/No runs have started yet/i)).not.toBeNull();
    empty.unmount();

    const denied = await renderScreen('Runs', {
      answers: { ...answers, 'run.list': refused('role', 'Cannot read runs.') },
    });
    expect(page.getAllByText('Cannot read runs.').length).toBeGreaterThan(0);
    denied.unmount();

    const failed = await renderScreen('Runs', {
      answers: { ...answers, 'run.list': broken },
    });
    expect(page.getAllByTestId('fault').length).toBeGreaterThan(0);
    failed.unmount();

    const stale = await renderScreen('Runs', { answers });
    expect(page.getByTestId(`run-${runOneId}`)).not.toBeNull();
    stale.api.answer({ 'run.list': away });
    await stale.event('run.started', { kind: 'run', id: runOneId });
    expect(page.getAllByTestId('not-refreshed').length).toBeGreaterThan(0);
  });
});
