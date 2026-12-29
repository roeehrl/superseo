/** Tests for Agents: `/agents`. Chapter 18b section 2.1. */
import type { DataOf } from '@superseo/screens/define';
import {
  type Answers,
  away,
  broken,
  codonic,
  fixedId,
  needsConfirm,
  ok,
  refused,
  stuck,
} from '@superseo/screens/testing';
import { act, fireEvent, screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const orgAgentId = fixedId('agent', 'orchestrator');
const mrfixAgentId = fixedId('agent', 'mrfix');
const productId = fixedId('product', 'mrfix');
const runWaitId = fixedId('run', 'wait');
const runWorkId = fixedId('run', 'work');
const runSubId = fixedId('run', 'sub');
const approvalId = fixedId('approval', 'one');
const noteId = fixedId('note', 'one');
const customTypeId = fixedId('agent', 'custom');
const at = '2027-01-12T09:50:00.000Z';
const dayStart = '2027-01-12T00:00:00.000Z';

type AgentRow = DataOf<'main', 'agent.list'>['items'][number];
type RunRow = DataOf<'main', 'run.list'>['items'][number];
type AgentDetail = DataOf<'main', 'agent.get'>;
type ShownType = DataOf<'main', 'agent.type_list'>['items'][number];

const sampleRun = (id: string, more: Partial<RunRow> = {}): RunRow => ({
  id,
  agent_type: 'supervisor',
  agent_name: 'MrFix supervisor',
  agent_id: mrfixAgentId,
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
  now: { seq: 3, name: 'outreach.write', provider: 'anthropic', tier: 'most_capable', started_at: at },
  steps_used: 3,
  max_steps: 12,
  cost_micros: 120_000,
  cost_with_subagents_micros: 180_000,
  budget_micros: 500_000,
  partial: false,
  created_at: '2027-01-12T09:40:00.000Z',
  started_at: '2027-01-12T09:41:00.000Z',
  finished_at: null,
  active_ms: 540_000,
  ...more,
});

const waitRun = sampleRun(runWaitId, {
  what: 'LinkedIn post on clashes',
  state: 'waiting',
  now: null,
  finished_at: null,
  wait: {
    for: 'approval',
    record: { kind: 'approval', id: approvalId },
    since: '2027-01-12T05:10:00.000Z',
    until: '2027-01-19T05:10:00.000Z',
    ends: 'Waits for your approval.',
  },
});

const subWork = {
  id: runSubId,
  agent_type: 'outreach' as const,
  agent_name: 'Outreach',
  agent_id: null,
  parent_run_id: runWorkId,
  what: 'Write reply emails',
  is_private: false,
  state: 'running' as const,
  queued_for: null,
  paused_by: null,
  wait: null,
  now: { seq: 2, name: 'outreach.write', provider: 'anthropic', tier: 'most_capable', started_at: at },
  steps_used: 2,
  max_steps: 8,
  cost_micros: 60_000,
  cost_with_subagents_micros: 60_000,
  budget_micros: 200_000,
  created_at: '2027-01-12T09:45:00.000Z',
  started_at: '2027-01-12T09:45:00.000Z',
  active_ms: 300_000,
};

const sampleAgents: AgentRow[] = [
  {
    id: orgAgentId,
    kind: 'orchestrator',
    name: 'Orchestrator',
    product_id: null,
    product: null,
    state: 'working',
    since: '2027-01-12T09:45:00.000Z',
    paused_by: null,
    pause: null,
    runs: [
      {
        ...subWork,
        id: fixedId('run', 'orch'),
        agent_type: 'orchestrator',
        agent_name: 'Orchestrator',
        agent_id: orgAgentId,
        parent_run_id: null,
        what: 'Balancing budget across products',
      },
    ],
    subagents: [],
    waits_for_person: [],
    last_run: null,
    today: { cost_micros: 180_000, runs: 4, model_calls: 12, budget_micros: 600_000, subagents: [] },
    next_turn_at: '2027-01-13T05:00:00.000Z',
    directives: [],
    escalations: [],
  },
  {
    id: mrfixAgentId,
    kind: 'supervisor',
    name: 'MrFix supervisor',
    product_id: productId,
    product: { id: productId, key: 'mrfix', name: 'MrFix' },
    state: 'working',
    since: '2027-01-12T09:41:00.000Z',
    paused_by: null,
    pause: null,
    runs: [
      {
        ...subWork,
        id: runWorkId,
        agent_type: 'supervisor',
        agent_name: 'MrFix supervisor',
        agent_id: mrfixAgentId,
        parent_run_id: null,
        what: 'Answer two studios that replied',
      },
    ],
    subagents: [subWork],
    waits_for_person: [
      {
        run_id: runWaitId,
        for: 'approval',
        record: { kind: 'approval', id: approvalId },
        since: '2027-01-12T05:10:00.000Z',
      },
    ],
    last_run: null,
    today: {
      cost_micros: 810_000,
      runs: 10,
      model_calls: 42,
      budget_micros: 2_500_000,
      subagents: [],
    },
    next_turn_at: '2027-01-13T06:00:00.000Z',
    directives: [],
    escalations: [],
  },
];

const shownType: ShownType = {
  id: customTypeId,
  type: 'custom',
  name: 'Release watcher',
  is_own: true,
  purpose: 'Watches release feeds.',
  permission_set: 'researcher',
  modes: [],
  operations: [
    { name: 'knowledge.search', effect: 'READ', release: 'none', sentence: 'Search knowledge items.' },
  ],
  safety: {
    outside_text: 'yes',
    private_data: 'no',
    outward_reach: 'no',
    kept_to_two_by: 'Read-only operations only.',
  },
  budget: { budget_micros: 200_000, max_steps: 10, deadline_seconds: 300, unit: 'One run' },
  own: {
    instructions: [{ id: 'r1', text: 'Report only confirmed releases.' }],
    instructions_version: 1,
    draft: null,
    result_schema: { type: 'object', properties: {} },
    mcp_server_url: null,
    paused: false,
    created_by: null,
    created_at: dayStart,
    updated_at: dayStart,
    removed_at: null,
  },
  open_runs: 0,
  last_run_at: null,
};

const sampleDetail: AgentDetail = {
  id: mrfixAgentId,
  kind: 'supervisor',
  agent_type: 'supervisor',
  name: 'MrFix supervisor',
  product: { id: productId, key: 'mrfix', name: 'MrFix' },
  purpose: 'Owns the product plan and queue.',
  started_by: ['Daily turn'],
  reads: 'Everything about MrFix.',
  returns: [{ name: null, holds: 'Plan items and drafts' }],
  never: ['Give a standing approval'],
  limits: ['One product only'],
  may_start: ['outreach', 'reviewer'],
  live: sampleAgents[1] ?? null,
  open_runs: [],
  type: shownType,
  model_tasks: [
    {
      task: 'supervisor.step',
      does: 'Decides the next step.',
      calls_today: 18,
      cost_today_micros: 420_000,
      answered_by: [{ provider: 'anthropic', tier: 'balanced', calls: 18, cost_micros: 420_000 }],
      route: null,
    },
  ],
  instruction_layers: [
    {
      layer: 1,
      name: 'Platform safety',
      written_by: 'Platform',
      is_platform: true,
      locked: true,
      versions: [
        {
          id: fixedId('ver', '1'),
          instruction_id: fixedId('inst', '1'),
          version: 3,
          items: 5,
          current_since: dayStart,
        },
      ],
    },
  ],
  recent_runs: [sampleRun(runWorkId)],
};

const emptyCounts = { queued: 0, running: 1, waiting: 1, done: 8, failed: 0, stopped_budget: 0, stopped: 0 };

const answers: Answers<'main'> = {
  'org.get': ok({
    org_id: codonic,
    name: 'Codonic',
    plan: 'team',
    time_zone: 'UTC',
    default_language: 'en',
    other_languages: [],
    created_at: '2026-12-01T00:00:00.000Z',
    pauses: {
      agents: { is_on: false, changed_by: null, changed_at: null },
      outbound: { is_on: false, changed_by: null, changed_at: null },
    },
    platform_stops: [],
  }),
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
        paused_by: null,
        paused_at: null,
        waits: { tasks: 1, approvals: 1, handoffs: 0, questions: 0, decisions: 0, total: 2 },
        created_at: '2026-12-01T00:00:00.000Z',
      },
    ],
    next_cursor: null,
  }),
  'agent.list': ok({ items: sampleAgents, day_started_at: dayStart, read_at: at }),
  'agent.get': ok(sampleDetail),
  'agent.type_list': ok({ items: [shownType] }),
  'agent.note_list': ok({
    items: [
      {
        note_id: noteId,
        version: 1,
        is_current: true,
        agent: { id: mrfixAgentId, kind: 'supervisor', name: 'MrFix supervisor' },
        product: { id: productId, key: 'mrfix', name: 'MrFix' },
        body: 'Prefer Nordic studios in wave two.',
        source: 'person',
        thread: null,
        written_by: null,
        created_at: dayStart,
        removed_at: null,
      },
    ],
    next_cursor: null,
  }),
  'run.list': (input: { states?: readonly string[] }) =>
    ok({
      items: input.states?.includes('waiting') ? [waitRun] : [sampleRun(runWorkId), waitRun],
      next_cursor: null,
      counts: emptyCounts,
      total: { runs: 10, cost_micros: 990_000 },
    }),
  'decision.list': ok({
    items: [],
    next_cursor: null,
    waiting: 0,
    decided_by_default: 0,
    default_wait_hours: 24,
  }),
  'budget.get': ok({
    budgets: [
      {
        id: fixedId('budget', 'org'),
        subject: 'organization',
        subject_id: null,
        name: 'Organization',
        product_id: null,
        period: 'day',
        amount_micros: 6_000_000,
        spent_micros: 990_000,
        left_micros: 5_010_000,
        percent: 16.5,
        state: 'open',
        period_starts_at: dayStart,
        period_ends_at: '2027-01-13T00:00:00.000Z',
        pace_micros: 2_400_000,
        set_by: null,
        set_at: dayStart,
      },
    ],
    spent: { day_micros: 990_000, month_micros: 20_000_000 },
    by_product: [
      { product: { id: productId, name: 'MrFix' }, day_micros: 810_000, month_micros: 15_000_000 },
    ],
    days: [{ day: '2027-01-12', cost_micros: 990_000 }],
    run_defaults: [],
    plan_day_limit_micros: 10_000_000,
    reserve_percent: 10,
    time_zone: 'UTC',
    read_at: at,
  }),
  'budget.ledger': ok({
    from: '2026-12-16',
    to: '2027-01-12',
    time_zone: 'UTC',
    rows: [],
    cut: false,
    total: { calls: 242, cost_micros: 60_100_000, input_tokens: 100_000, output_tokens: 10_000 },
    today: { calls: 54, cost_micros: 990_000 },
    by_provider: [],
    by_tier: [],
    read_at: at,
  }),
  'org.agents_pause': () => needsConfirm('Stop 2 active runs across all products.'),
  'org.agents_resume': ok({
    agents: { is_on: false, changed_by: null, changed_at: at },
    runs_resumed: 2,
  }),
  'agent.pause': ok({
    agent_id: mrfixAgentId,
    name: 'MrFix supervisor',
    paused: true,
    paused_at: at,
    held_run_ids: [runWorkId],
  }),
  'agent.resume': ok({
    agent_id: mrfixAgentId,
    name: 'MrFix supervisor',
    paused: false,
    still_paused_by: null,
    resumed_run_ids: [runWorkId],
  }),
  'agent.note_remove': ok({ note_id: noteId, version: 2, removed_at: at }),
  'agent.type_save': ok(shownType),
  'agent.type_remove': () => needsConfirm('Remove Release watcher.'),
  'chat.thread_open': ok({
    thread_id: fixedId('thread', 'one'),
    title: 'MrFix supervisor',
    agent: { id: mrfixAgentId, type: 'supervisor', name: 'MrFix supervisor' },
    product_id: productId,
    anchor: null,
    joined: false,
    message_id: null,
  }),
};

describe('Agents', () => {
  conformsToList('Agents', { params: { agent: mrfixAgentId }, answers });

  it('shows figures, hierarchy, waiting runs and cost card', async () => {
    await renderScreen('Agents', { params: { agent: mrfixAgentId }, answers });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      '2 agents are working alone. 1 run waits for you, and holds nothing else.',
    );
    expect(page.getByTestId(`agent-${orgAgentId}`)).not.toBeNull();
    expect(page.getByTestId(`agent-${mrfixAgentId}`)).not.toBeNull();
    expect(page.getByTestId(`run-${runWaitId}`)).not.toBeNull();
    expect(page.getByTestId('cost')).not.toBeNull();
    expect(page.getByTestId('pause')).not.toBeNull();
  });

  it('confirms org.agents_pause before sending confirm: true', async () => {
    const drawn = await renderScreen('Agents', {
      person: 'admin',
      answers: {
        ...answers,
        'org.agents_pause': (_input: unknown, { confirm }: { confirm: boolean }) =>
          confirm
            ? ok({ agents: { is_on: true, changed_by: null, changed_at: at }, runs_stopped: 2 })
            : needsConfirm('Stop 2 active runs.'),
      },
    });
    await drawn.user.click(page.getByTestId('pause-all-agents'));
    await drawn.settle();

    const dialog = page.getByRole('alertdialog');
    expect(within(dialog).getByText('Stop 2 active runs.')).not.toBeNull();
    expect(drawn.api.callsOf('org.agents_pause').every((c) => c.confirm === false)).toBe(true);

    await drawn.user.click(within(dialog).getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('org.agents_pause').some((c) => c.confirm === true)).toBe(true);
  });

  it('removes a note and pauses an agent', async () => {
    const drawn = await renderScreen('Agents', {
      params: { agent: mrfixAgentId },
      person: 'admin',
      answers,
    });
    await drawn.user.click(page.getByTestId(`remove-note-${noteId}`));
    await drawn.settle();
    expect(page.getByText('Note removed.')).not.toBeNull();
    expect(drawn.api.callsOf('agent.note_remove')).toMatchObject([{ input: { note_id: noteId } }]);

    await drawn.user.click(page.getByTestId('panel-pause'));
    await drawn.settle();
    expect(drawn.api.callsOf('agent.pause')).toMatchObject([{ input: { agent_id: mrfixAgentId } }]);
  });

  it('shows loading, empty, refused, fault and offline states', async () => {
    const loading = await renderScreen('Agents', { answers: { ...answers, 'agent.list': stuck } });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Agents at work');
    loading.unmount();

    const empty = await renderScreen('Agents', {
      answers: {
        ...answers,
        'agent.list': ok({
          items: [sampleAgents[0] as AgentRow],
          day_started_at: dayStart,
          read_at: at,
        }),
      },
    });
    expect(page.getByText(/Register a product to add its supervisor/i)).not.toBeNull();
    empty.unmount();

    const denied = await renderScreen('Agents', {
      answers: { ...answers, 'agent.list': refused('role', 'Access denied.') },
    });
    expect(page.getAllByText('Access denied.').length).toBeGreaterThan(0);
    denied.unmount();

    const failed = await renderScreen('Agents', {
      answers: { ...answers, 'agent.list': broken },
    });
    expect(page.getAllByTestId('fault').length).toBeGreaterThan(0);
    failed.unmount();

    const offline = await renderScreen('Agents', { answers });
    await act(async () => {
      offline.platform.setOnline(false);
    });
    await offline.settle();
    expect(page.getByTestId('pause-all-agents').getAttribute('aria-disabled')).toBe('true');
  });

  it('resumes all agents and refreshes agent.get', async () => {
    const drawn = await renderScreen('Agents', {
      params: { agent: mrfixAgentId },
      person: 'admin',
      answers: {
        ...answers,
        'org.get': ok({
          org_id: codonic,
          name: 'Codonic',
          plan: 'team',
          time_zone: 'UTC',
          default_language: 'en',
          other_languages: [],
          created_at: '2026-12-01T00:00:00.000Z',
          pauses: {
            agents: { is_on: true, changed_by: null, changed_at: at },
            outbound: { is_on: false, changed_by: null, changed_at: null },
          },
          platform_stops: [],
        }),
      },
    });
    const detailBefore = drawn.api.callsOf('agent.get').length;
    await drawn.user.click(page.getByTestId('resume-all-agents'));
    await drawn.settle();
    expect(drawn.api.callsOf('org.agents_resume').length).toBe(1);
    expect(drawn.api.callsOf('agent.get').length).toBeGreaterThan(detailBefore);
  });

  it('saves custom subagent type with updated result_schema on first click and validates JSON', async () => {
    const drawn = await renderScreen('Agents', {
      person: 'admin',
      answers,
    });
    await drawn.user.click(page.getByTestId('new-agent-type'));
    await drawn.settle();
    await drawn.user.type(page.getByTestId('type-name'), 'Schema checker');
    await drawn.user.type(page.getByTestId('type-instructions'), 'Return ok when valid.');
    const schemaInput = page.getByTestId('type-result-schema');
    fireEvent.change(schemaInput, { target: { value: 'not json' } });
    await drawn.settle();
    await drawn.user.click(page.getByTestId('type-form-save'));
    await drawn.settle();
    expect(page.getByText('Enter a valid JSON object for the result schema.')).not.toBeNull();
    expect(drawn.api.callsOf('agent.type_save').length).toBe(0);

    fireEvent.change(schemaInput, { target: { value: '{"type":"object","required":["ok"]}' } });
    await drawn.settle();
    await drawn.user.click(page.getByTestId('type-form-save'));
    await drawn.settle();
    expect(drawn.api.callsOf('agent.type_save')).toMatchObject([
      {
        input: {
          name: 'Schema checker',
          instructions: ['Return ok when valid.'],
          result_schema: { type: 'object', required: ['ok'] },
        },
      },
    ]);
  });

  it('confirms agent.type_remove and disables edit on removed custom types', async () => {
    const removedType: ShownType = {
      ...shownType,
      id: fixedId('agent', 'removed'),
      name: 'Old watcher',
      own: { ...(shownType.own as NonNullable<ShownType['own']>), removed_at: at },
    };
    const drawn = await renderScreen('Agents', {
      person: 'admin',
      answers: {
        ...answers,
        'agent.type_list': ok({ items: [shownType, removedType] }),
        'agent.type_remove': (_input: unknown, { confirm }: { confirm: boolean }) =>
          confirm
            ? ok({ agent_id: customTypeId, name: 'Release watcher', removed_at: at })
            : needsConfirm('Remove Release watcher.'),
      },
    });
    expect(page.getByTestId(`edit-type-${removedType.id}`).getAttribute('aria-disabled')).toBe('true');
    await drawn.user.click(page.getByTestId(`remove-type-${customTypeId}`));
    await drawn.settle();
    const dialog = page.getByRole('alertdialog');
    await drawn.user.click(within(dialog).getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('agent.type_remove').some((c) => c.confirm === true)).toBe(true);
  });

  it('resumes own pause, disables resume for wider scope pause, opens chat, and renders hidden model_routes', async () => {
    const widerPausedAgent: AgentRow = {
      ...(sampleAgents[0] as AgentRow),
      state: 'paused',
      paused_by: 'organization',
      pause: null,
    };
    const ownPausedAgent: AgentRow = {
      ...(sampleAgents[1] as AgentRow),
      state: 'paused',
      paused_by: 'agent',
      pause: { at, by: null },
    };
    const drawn = await renderScreen('Agents', {
      params: { agent: mrfixAgentId },
      person: 'admin',
      answers: {
        ...answers,
        'agent.list': ok({
          items: [widerPausedAgent, ownPausedAgent],
          day_started_at: dayStart,
          read_at: at,
        }),
        'agent.get': ok({
          ...sampleDetail,
          live: ownPausedAgent,
          model_tasks: [
            {
              task: 'supervisor.step',
              does: 'Decides the next step.',
              calls_today: 18,
              cost_today_micros: 420_000,
              answered_by: [{ provider: 'anthropic', tier: 'balanced', calls: 18, cost_micros: 420_000 }],
              route: { subject: 'model_routes', level_needed: 'full' },
            },
          ],
        }),
      },
    });
    expect(page.getByTestId(`resume-${orgAgentId}`).getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('hidden-model_routes')).not.toBeNull();
    expect(page.getByText('Reads outside text', { exact: false })).not.toBeNull();
    await drawn.user.click(page.getByTestId('panel-resume'));
    await drawn.settle();
    expect(drawn.api.callsOf('agent.resume')).toMatchObject([{ input: { agent_id: mrfixAgentId } }]);
    await drawn.user.click(page.getByTestId('panel-chat'));
    await drawn.settle();
    expect(drawn.api.callsOf('chat.thread_open').length).toBe(1);
  });

  it('re-reads on stream event and shows not-refreshed notice on refresh failure', async () => {
    const drawn = await renderScreen('Agents', {
      params: { agent: mrfixAgentId },
      answers,
    });
    expect(page.getByTestId('agent-panel')).not.toBeNull();
    const before = drawn.api.callsOf('agent.list').length;
    drawn.api.answer({ 'agent.list': away });
    await drawn.event('run.started', { kind: 'run', id: runWorkId });
    expect(drawn.api.callsOf('agent.list').length).toBeGreaterThan(before);
    expect(page.getAllByTestId('not-refreshed').length).toBeGreaterThan(0);
  });

  it('hides raw operation IDs in Simple mode and shows them in Power mode (#15)', async () => {
    const simpleDraw = await renderScreen('Agents', {
      params: { agent: mrfixAgentId },
      answers: {
        ...answers,
        'gui.prefs_get': ok({ showing_level: 'checkpoints', mode: 'simple', theme: 'day' }),
      },
    });
    for (const opId of ['agent.list', 'run.list', 'budget.get', 'budget.ledger']) {
      expect(page.queryByText(new RegExp(opId))).toBeNull();
    }
    simpleDraw.unmount();

    await renderScreen('Agents', {
      params: { agent: mrfixAgentId },
      answers: {
        ...answers,
        'gui.prefs_get': ok({ showing_level: 'checkpoints', mode: 'power', theme: 'day' }),
      },
    });
    expect(page.getByText(/agent\.list/)).not.toBeNull();
    expect(page.getAllByText(/run\.list/).length).toBeGreaterThan(0);
    expect(page.getByText(/budget\.get/)).not.toBeNull();
    expect(page.getByText(/budget\.ledger/)).not.toBeNull();
  });
});
