/** Tests for RunDetail: `/runs/[run]`. Chapter 18b section 2.3. */
import type { DataOf } from '@superseo/screens/define';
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
import { act, fireEvent, screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const runId = fixedId('run', 'detail');
const draftId = fixedId('draft', 'one');
const versionId = fixedId('version', 'one');
const approvalId = fixedId('approval', 'one');
const standingId = fixedId('standing', 'one');
const productId = fixedId('product', 'mrfix');
const venueId = fixedId('venue', 'linkedin');
const at = '2027-01-12T09:50:00.000Z';
const started = '2027-01-11T22:03:59.000Z';

type RunData = DataOf<'main', 'run.get'>;
type StepFull = DataOf<'main', 'run.step_get'>;

const firstStep: RunData['steps'][number] = {
  seq: 1,
  attempt: 1,
  kind: 'model_call',
  state: 'done',
  name: 'supervisor.step',
  operation: null,
  task: 'supervisor.step',
  provider: 'anthropic',
  tier: 'balanced',
  input_tokens: 1200,
  output_tokens: 300,
  cost_micros: 24_000,
  duration_ms: 6100,
  started_at: started,
  finished_at: '2027-01-11T22:04:05.000Z',
  summary: 'Planned the second wave run.',
  failed_reason: null,
  waits_for: null,
  child_run_id: null,
  possible_injection: false,
  steps: [],
};

const sampleRun: RunData = {
  id: runId,
  agent_type: 'supervisor',
  agent_name: 'MrFix supervisor',
  agent_id: fixedId('agent', 'mrfix'),
  product: { id: productId, name: 'MrFix' },
  what: 'Sequence: Nordic studios, second wave',
  is_private: false,
  state: 'waiting',
  state_reason: null,
  queued_for: null,
  paused_by: null,
  trigger: 'schedule',
  started: { from: 'supervisor', by: null },
  parent_run_id: null,
  source: null,
  subagents: [],
  wait: {
    for: 'approval',
    record: { kind: 'approval', id: approvalId },
    since: '2027-01-11T22:14:08.000Z',
    until: '2027-01-18T22:14:08.000Z',
    ends: 'Waits for your approval.',
  },
  breakpoint_stop: null,
  now: null,
  steps_used: 2,
  max_steps: 12,
  cost_micros: 120_000,
  cost_with_subagents_micros: 120_000,
  budget_micros: 1_000_000,
  partial: false,
  created_at: started,
  started_at: started,
  finished_at: null,
  active_ms: 609_000,
  content: 'kept',
  request: { kind: 'job', brief: { goal: 'second wave' }, mode: null, becomes: null, campaign_id: null },
  result: null,
  recorded: [],
  steps: [
    firstStep,
    {
      seq: 2,
      attempt: 1,
      kind: 'wait',
      state: 'waiting',
      name: 'Wait for approval',
      operation: 'approval.request',
      task: null,
      provider: null,
      tier: null,
      input_tokens: 0,
      output_tokens: 0,
      cost_micros: 0,
      duration_ms: null,
      started_at: '2027-01-11T22:14:08.000Z',
      finished_at: null,
      summary: null,
      failed_reason: null,
      waits_for: {
        for: 'approval',
        record: { kind: 'approval', id: approvalId },
        since: '2027-01-11T22:14:08.000Z',
        until: '2027-01-18T22:14:08.000Z',
        ends: 'Waits for your approval.',
      },
      child_run_id: null,
      possible_injection: false,
      steps: [],
    },
  ],
  steps_by_state: { running: 0, done: 1, failed: 0, waiting: 1 },
  usage: {
    model_calls: 1,
    input_tokens: 1200,
    cached_tokens: 400,
    output_tokens: 300,
    by_provider: [{ provider: 'anthropic', tier: 'balanced', model_calls: 1, cost_micros: 24_000 }],
  },
  deadline_at: null,
  waited_ms: 42_000_000,
  stopped_by: null,
  instruction_versions: [
    { id: fixedId('inst', 'v1'), layer: 'organization', version: 7, is_platform: false },
  ],
  knowledge_items: [],
  serves: [{ kind: 'draft', id: draftId, name: 'Second wave email' }],
  parent: null,
  copies: [],
  approvals: [
    {
      id: approvalId,
      operation: 'outreach.sequence_start',
      state: 'pending',
      standing_approval_id: standingId,
      created_at: '2027-01-11T22:14:08.000Z',
      expires_at: '2027-01-18T22:14:08.000Z',
    },
  ],
  audit_rows: 4,
  trace_id: '7f3a91c2e04b4d17',
};

const sampleStep: StepFull = {
  ...firstStep,
  run_id: runId,
  content: 'kept',
  input: { goal: 'second wave' },
  output: { plan: 'prepare sequence' },
  knowledge: null,
  withheld: null,
  handed_back: null,
  prompt: [
    {
      kind: 'instructions',
      layer: 1,
      subject: 'safety_layers',
      title: 'Safety layer',
      summary: null,
      text: 'Always check facts.',
    },
  ],
  facts: [{ id: fixedId('fact', 'f1'), statement: 'Reviews a plan set.', state: 'confirmed' }],
  usage: { input_tokens: 1200, cached_tokens: 400, output_tokens: 300, cost_micros: 24_000 },
  tries: [],
  route: null,
};

const sampleDraft: DataOf<'main', 'draft.get'> = {
  id: draftId,
  product_id: productId,
  campaign_id: null,
  task_id: null,
  venue_id: venueId,
  venue: { id: venueId, network: 'linkedin', community: null, name: 'LinkedIn' },
  account_id: null,
  mailbox_id: null,
  route: 'api',
  kind: 'text',
  text_kind: 'post',
  title: 'Second wave email',
  language: 'en',
  state: 'waiting_approval',
  stale_reason: null,
  version: 1,
  version_id: versionId,
  check_state: 'passed',
  author: null,
  waiting_approval_id: approvalId,
  created_at: started,
  updated_at: started,
  answers_url: null,
  mail_thread_id: null,
  lead_id: null,
  lead_person_id: null,
  link_id: null,
  review_rounds: 0,
  sent_back_note: null,
  current_version: 1,
  versions: [
    {
      id: versionId,
      version: 1,
      is_current: true,
      author_kind: 'platform_agent',
      author: null,
      author_agent_type: 'outreach',
      author_provider: 'anthropic',
      run_id: runId,
      cost_micros: 24_000,
      language: 'en',
      knowledge_item_id: null,
      body: 'Hello world',
      fields: null,
      change_set: null,
      brief: null,
      note: null,
      facts_used: [],
      open_slots: [],
      claims_left_out: [],
      has_disclosure: true,
      asset_ids: [],
      check_state: 'passed',
      checked_at: started,
      checks: [
        {
          key: 'text_tier',
          number: 1,
          name: 'Text tier',
          state: 'pass',
          problems: [],
          ran_at: started,
          why: null,
          retry_at: null,
        },
      ],
      created_at: started,
    },
  ],
  requests: [],
  sent_at: null,
  discarded: null,
};

const sampleApproval: DataOf<'main', 'approval.get'> = {
  id: approvalId,
  kind: 'item',
  state: 'pending',
  operation: 'outreach.sequence_start',
  title: 'Second wave email',
  product_id: productId,
  product: { id: productId, name: 'MrFix' },
  campaign_id: null,
  campaign: null,
  task_id: null,
  draft_id: draftId,
  draft_version_id: versionId,
  draft_version: 1,
  newer_version: null,
  record: null,
  standing_kind: 'email_first',
  text_kind: 'email',
  language: 'en',
  route: 'api',
  venue_id: venueId,
  place: { id: venueId, network: 'linkedin', community: null, name: 'LinkedIn' },
  text_tier: 'draft_ok',
  account_id: null,
  account: null,
  mailbox_id: null,
  mailbox: null,
  author_kind: 'platform_agent',
  author: null,
  payload_hash: '4c1e8f2a901234567890abcdef',
  fingerprint: '4c1e 8f2a 9012',
  text: { start: 'Hello world', length: 11 },
  sends: { total: 1, done: 0 },
  asked: { kind: 'platform_agent', by: null, run_id: runId, at: started, note: null },
  waits: {
    because: 'no_standing',
    says: 'No standing approval covers it.',
    check: null,
    breakpoint: null,
    held_under: null,
  },
  second_reader: { said: 'agreed', reason: 'Matches confirmed facts.', words: [] },
  standing_approval: { id: standingId, kind: 'email_first', sentence: 'First emails to Nordic studios' },
  proposed_standing: null,
  checks: { passed: 1, of: 1 },
  may_approve: { allowed: true, why: null },
  expires_at: '2027-01-18T22:14:08.000Z',
  leaves_at: null,
  use_by: null,
  decided: null,
  decision_note: null,
  used_at: null,
  refused: null,
  cancelled: null,
  voided: null,
  expired_at: null,
  placement: null,
  left_until: null,
  notice: null,
  created_at: started,
  payload: {},
  check_results: [],
  position: { number: 1, of: 1 },
  after_yes: null,
  if_nobody: null,
  answer: { status: 'pending_approval', released_under: null },
  approver: { rule: 'any_member', members: [] },
};

const sampleStanding: DataOf<'main', 'standing.get'> = {
  id: standingId,
  state: 'active',
  kind: 'email_first',
  product_id: productId,
  product: { id: productId, name: 'MrFix' },
  venue_id: venueId,
  place: { id: venueId, network: 'linkedin', community: null, name: 'LinkedIn' },
  text_tier: 'draft_ok',
  account_id: null,
  account: null,
  mailbox_id: null,
  mailbox: null,
  route: 'api',
  campaign_id: null,
  campaign: null,
  text_kind: 'email',
  scope: {},
  sentence: 'First emails to Nordic studios',
  scope_hash: 'abc123def456',
  fingerprint: 'abc1 23de f456',
  caps: { per_day: 12, per_week: 50 },
  caps_count: 'people',
  used: { today: 2, this_week: 8 },
  budget_cents: 500,
  spent_cents: 20,
  starts_at: started,
  ends_at: '2027-02-08T00:00:00.000Z',
  ends_soon: false,
  hold_minutes: 0,
  proposed: { kind: 'platform_agent', by: null, run_id: runId, at: started, reason: 'Standard wave' },
  given_at: started,
  given_by: null,
  declined_at: null,
  declined_by: null,
  decline_reason: null,
  tightened_at: null,
  tightened_by: null,
  renewed_at: null,
  renewed_by: null,
  resumed_at: null,
  resumed_by: null,
  paused: null,
  ended: null,
  went_out: { count: 4, last_at: at },
  leaves_later: 0,
  held: 0,
  stopped_by: null,
  no_longer_possible: null,
  left_until: null,
  notice: null,
  may_approve: { allowed: true, why: null },
  created_at: started,
  covers: 'First emails',
  never_covers: [],
  cap_ceiling: null,
  examples: [],
  place_rule: null,
  runs_alone: null,
  trips: [],
  approved_like_it: [],
  history: [],
  approver: { rule: 'any_member', members: [] },
};

const answers: Answers<'main'> = {
  'run.get': ok(sampleRun),
  'run.step_get': ok(sampleStep),
  'draft.get': ok(sampleDraft),
  'approval.get': ok(sampleApproval),
  'standing.get': ok(sampleStanding),
  'run.stop': () => needsConfirm('Stop this run and keep recorded steps.'),
  'run.retry': ok({
    run_id: fixedId('run', 'retry'),
    state: 'queued',
    agent_type: 'supervisor',
    product_id: productId,
    budget_micros: 1_000_000,
  }),
  'run.replay': ok({
    run_id: fixedId('run', 'replay'),
    state: 'queued',
    agent_type: 'supervisor',
    product_id: productId,
    budget_micros: 1_000_000,
  }),
  'run.fork': ok({
    run_id: fixedId('run', 'fork'),
    state: 'queued',
    agent_type: 'supervisor',
    product_id: productId,
    budget_micros: 1_000_000,
  }),
  'run.trace_export': ok({
    to: 'file',
    files: [{ run_id: runId, file_id: fixedId('file', 't1'), expires_at: null }],
    destination: null,
  }),
  'browser.search': ok(
    { query: 'mrfix', results: [{ position: 1, url: 'https://mrfix.example' }] },
    { outside: [{ from: 'web', source: 'https://mrfix.example', read_at: at, text: 'MrFix plan QA' }] },
  ),
  'browser.fetch': ok(
    {
      url: 'https://mrfix.example',
      asked_url: 'https://mrfix.example',
      status: 200,
      content_type: 'text/html',
      bytes: 1200,
      redirects: 0,
    },
    { outside: [{ from: 'web', source: 'https://mrfix.example', read_at: at, text: 'Page contents' }] },
  ),
};

describe('RunDetail', () => {
  conformsToList('RunDetail', { params: { run: runId, step: '1' }, answers });

  it('shows title, wait reason, steps, checks with second reader and around card', async () => {
    await renderScreen('RunDetail', { params: { run: runId, step: '1' }, answers });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Sequence: Nordic studios, second wave');
    expect(page.getByTestId('stop-reason')).not.toBeNull();
    expect(page.getByTestId('step-1')).not.toBeNull();
    expect(page.getByTestId('check-1')).not.toBeNull();
    expect(page.getByTestId('cost')).not.toBeNull();
    expect(page.getByTestId('around')).not.toBeNull();
    expect(page.getByText(/second reader agreed/i)).not.toBeNull();
  });

  it('confirms run.stop before sending confirm: true', async () => {
    const drawn = await renderScreen('RunDetail', {
      params: { run: runId },
      person: 'member',
      answers: {
        ...answers,
        'run.stop': (_input: unknown, { confirm }: { confirm: boolean }) =>
          confirm
            ? ok({ run_id: runId, state: 'stopped', stopped_run_ids: [runId] })
            : needsConfirm('Stop this run.'),
      },
    });
    await drawn.user.click(page.getByTestId('stop-run'));
    await drawn.settle();
    const dialog = page.getByRole('alertdialog');
    expect(drawn.api.callsOf('run.stop').every((c) => c.confirm === false)).toBe(true);
    await drawn.user.click(within(dialog).getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('run.stop').some((c) => c.confirm === true)).toBe(true);
  });

  it('replays with JSON input on first click, forks with note, and invokes browser.search and browser.fetch', async () => {
    const drawn = await renderScreen('RunDetail', {
      params: { run: runId, step: '1' },
      person: 'member',
      answers,
    });
    const replayInput = page.getByTestId('replay-input');
    fireEvent.change(replayInput, { target: { value: '{"goal":"shorter"}' } });
    await drawn.settle();
    await drawn.user.type(page.getByTestId('replay-note'), 'Try shorter text');
    await drawn.user.click(page.getByTestId('replay-submit'));
    await drawn.settle();
    expect(drawn.api.callsOf('run.replay')).toMatchObject([
      {
        input: {
          run_id: runId,
          seq: 1,
          input: { goal: 'shorter' },
          note: 'Try shorter text',
        },
      },
    ]);

    await drawn.user.type(page.getByTestId('fork-note'), 'Branch from step 1');
    await drawn.user.click(page.getByTestId('fork-submit'));
    await drawn.settle();
    expect(drawn.api.callsOf('run.fork')).toMatchObject([
      {
        input: {
          run_id: runId,
          seq: 1,
          note: 'Branch from step 1',
        },
      },
    ]);

    await drawn.user.type(page.getByTestId('source-search-input'), 'mrfix');
    await drawn.user.click(page.getByTestId('source-search-submit'));
    await drawn.settle();
    expect(page.getByText('MrFix plan QA')).not.toBeNull();

    await drawn.user.type(page.getByTestId('source-fetch-input'), 'https://mrfix.example');
    await drawn.user.click(page.getByTestId('source-fetch-submit'));
    await drawn.settle();
    expect(page.getByText('Page contents')).not.toBeNull();
  });

  it('shows breakpoint_stop, failed retry, stopped_budget, stopped without blaming agent, queued, and trace export', async () => {
    const failedRun: RunData = {
      ...sampleRun,
      state: 'failed',
      state_reason: 'Provider timed out.',
      wait: null,
      breakpoint_stop: {
        caught_by: 'new_person',
        approval_id: approvalId,
        operation: 'outreach.sequence_start',
        at,
        state: 'pending',
        decided: null,
      },
    };
    const failed = await renderScreen('RunDetail', {
      params: { run: runId, view: 'flat', step: '1' },
      person: 'admin',
      answers: { ...answers, 'run.get': ok(failedRun) },
    });
    expect(page.getByTestId('breakpoint-stop')).not.toBeNull();
    expect(page.getByText(/new person breakpoint/i)).not.toBeNull();
    await failed.user.click(page.getByTestId('retry-run'));
    await failed.settle();
    expect(failed.api.callsOf('run.retry')).toMatchObject([{ input: { run_id: runId } }]);
    await failed.user.click(page.getByTestId('export-trace'));
    await failed.settle();
    expect(failed.api.callsOf('run.trace_export')).toMatchObject([
      { input: { run_ids: [runId], to: 'file' } },
    ]);
    failed.unmount();

    const stopped = await renderScreen('RunDetail', {
      params: { run: runId },
      answers: {
        ...answers,
        'run.get': ok({ ...sampleRun, state: 'stopped', wait: null, stopped_by: null, paused_by: null }),
      },
    });
    expect(page.getByText(/Stopped by the system/i)).not.toBeNull();
    stopped.unmount();

    const budget = await renderScreen('RunDetail', {
      params: { run: runId },
      answers: {
        ...answers,
        'run.get': ok({ ...sampleRun, state: 'stopped_budget', wait: null, state_reason: 'Day budget hit' }),
      },
    });
    expect(page.getAllByText('Stopped at its budget', { exact: false }).length).toBeGreaterThan(0);
    budget.unmount();

    const queued = await renderScreen('RunDetail', {
      params: { run: runId },
      answers: {
        ...answers,
        'run.get': ok({ ...sampleRun, state: 'queued', wait: null, queued_for: 'a_worker' }),
      },
    });
    expect(page.getByText(/Waiting for a worker/i)).not.toBeNull();
    queued.unmount();
  });

  it('handles no_longer_kept, private content, hidden step fields, version fallback and offline state', async () => {
    const gone = await renderScreen('RunDetail', {
      params: { run: runId, step: '1' },
      answers: {
        ...answers,
        'run.get': ok({ ...sampleRun, content: 'no_longer_kept' }),
        'run.step_get': ok({ ...sampleStep, content: 'no_longer_kept' }),
      },
    });
    expect(page.getByText('No longer kept')).not.toBeNull();
    gone.unmount();

    const hiddenStep = await renderScreen('RunDetail', {
      params: { run: runId, step: '1' },
      answers: {
        ...answers,
        'run.get': ok({ ...sampleRun, is_private: true }),
        'run.step_get': ok({
          ...sampleStep,
          content: 'kept',
          input: { subject: 'run_trace', level_needed: 'summaries' },
          route: { subject: 'model_routes', level_needed: 'full' },
        }),
        'draft.get': ok({
          ...sampleDraft,
          versions: [
            {
              ...(sampleDraft.versions[0] as DataOf<'main', 'draft.get'>['versions'][number]),
              run_id: fixedId('run', 'other'),
              version: 2,
            },
          ],
        }),
      },
    });
    expect(page.getByText('Private chat run')).not.toBeNull();
    expect(page.getByTestId('hidden-run_trace')).not.toBeNull();
    expect(page.getByTestId('hidden-model_routes')).not.toBeNull();
    expect(page.getByText(/No draft version matched this run/i)).not.toBeNull();
    hiddenStep.unmount();

    const hiddenSummaryRun: RunData = {
      ...sampleRun,
      steps: [{ ...firstStep, summary: { subject: 'run_trace', level_needed: 'full' } }],
    };
    const hiddenTree = await renderScreen('RunDetail', {
      params: { run: runId, view: 'tree' },
      answers: { ...answers, 'run.get': ok(hiddenSummaryRun) },
    });
    expect(page.getByTestId('step-1').textContent).toContain('Hidden at your level. Shown from Full.');
    hiddenTree.unmount();

    const hiddenFlat = await renderScreen('RunDetail', {
      params: { run: runId, view: 'flat' },
      answers: { ...answers, 'run.get': ok(hiddenSummaryRun) },
    });
    expect(within(page.getByTestId('step-1')).getByTestId('hidden-run_trace')).not.toBeNull();
    hiddenFlat.unmount();

    const offline = await renderScreen('RunDetail', {
      params: { run: runId },
      person: 'member',
      answers,
    });
    await act(async () => {
      offline.platform.setOnline(false);
    });
    await offline.settle();
    expect(page.getByTestId('stop-run').getAttribute('aria-disabled')).toBe('true');
  });

  it('shows loading, not found, fault and not-refreshed states', async () => {
    const loading = await renderScreen('RunDetail', {
      params: { run: runId },
      answers: { ...answers, 'run.get': stuck },
    });
    expect(page.getAllByRole('status').length).toBeGreaterThan(0);
    loading.unmount();

    const missing = await renderScreen('RunDetail', {
      params: { run: runId },
      answers: { ...answers, 'run.get': refused('not_found', 'This run could not be found.') },
    });
    expect(page.getByText('This run could not be found.')).not.toBeNull();
    missing.unmount();

    const failed = await renderScreen('RunDetail', {
      params: { run: runId },
      answers: { ...answers, 'run.get': broken },
    });
    expect(page.getByTestId('fault')).not.toBeNull();
    failed.unmount();

    const stale = await renderScreen('RunDetail', {
      params: { run: runId },
      answers,
    });
    expect(page.getByTestId('steps-card')).not.toBeNull();
    stale.api.answer({ 'run.get': away });
    await stale.event('run.started', { kind: 'run', id: runId });
    expect(page.getByTestId('not-refreshed')).not.toBeNull();
  });
});
