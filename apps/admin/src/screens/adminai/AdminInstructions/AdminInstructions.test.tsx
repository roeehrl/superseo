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
import { screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';
import type {
  EvalRunDetail,
  InstructionList,
  InstructionVersion,
  PlaybookList,
  PlaybookVersion,
} from './parts/types.ts';

const evalRunId = fixedId('eval_run', 'open_source_v5');
const layerVersionId = fixedId('instruction_version', 'safety_all_1');
const baseV1Id = fixedId('instruction_version', 'base_drafter_1');
const baseV2Id = fixedId('instruction_version', 'base_drafter_2');
const playbookVersionId = fixedId('playbook_version', 'open_source_5');
const proposalId = fixedId('proposal', 'k0412');

const evalRef = {
  id: evalRunId,
  task: 'planner.plan' as const,
  state: 'done' as const,
  candidate: {
    provider: 'anthropic',
    model: 'claude-sonnet-4',
    settings: { effort: 'medium' as const, max_output_tokens: 4096 },
    route_version: 2,
    instruction_version_id: null,
    playbook: { product_type: 'open_source' as const, version: 5 },
  },
  baseline: {
    provider: 'anthropic',
    model: 'claude-sonnet-4',
    settings: { effort: 'medium' as const, max_output_tokens: 4096 },
    route_version: 2,
    instruction_version_id: null,
    playbook: { product_type: 'open_source' as const, version: 4 },
  },
  is_whole_suite: true,
  brought_case: 'r-opensource-age',
  cases: 36,
  wins: 14,
  losses: 3,
  ties: 19,
  must_pass_failures: 0,
  score: 0.82,
  baseline_score: 0.78,
  passed: true,
  won: true,
  cost_micros: 1_120_000,
  started_by: 'Ada Berg',
  started_at: '2027-01-11T09:14:00.000Z',
  finished_at: '2027-01-11T11:40:00.000Z',
  failed_reason: null,
};

const gate = {
  is_met: true,
  why: null,
  can_be_overridden: true,
  holds_until: '2027-01-18T11:40:00.000Z',
  comparison: evalRef,
};

const baseV2 = {
  id: baseV2Id,
  layer: 'base.drafter' as const,
  version: 2,
  state: 'current' as const,
  note: 'Tighten draft tone',
  summary: 'Clearer tone',
  items: 1,
  tokens: 180,
  compared_with: 1,
  changes: { added: 1, rewritten: 0, retired: 0, same: 0 },
  saved_by: 'Ada Berg',
  created_at: '2027-01-09T09:00:00.000Z',
  live_at: '2027-01-09T10:00:00.000Z',
  watched_until: null,
  proposal_id: null,
  gate: { ...gate, suites: [], lacks_shadow_run: false },
  override_reason: null,
};

const baseV1 = {
  ...baseV2,
  id: baseV1Id,
  version: 1,
  state: 'superseded' as const,
  note: 'Initial base',
  live_at: '2026-12-14T09:05:00.000Z',
  saved_by: null,
};

const instructionList: InstructionList = {
  order: [
    {
      number: 1,
      name: 'Safety rules',
      holds: 'Locked rules nobody can loosen',
      written_by: 'Platform',
      locked: true,
      is_platform: true,
    },
    {
      number: 2,
      name: 'Platform base',
      holds: 'How agents work and ask',
      written_by: 'Platform',
      locked: false,
      is_platform: true,
    },
    {
      number: 3,
      name: 'Organization',
      holds: 'Voice and terms',
      written_by: 'Organization',
      locked: false,
      is_platform: false,
    },
  ],
  layers: [
    {
      layer: 'safety.all',
      number: 1,
      name: 'All safety rules',
      holds: 'Locked safety rules',
      locked: true,
      agent_type: null,
      changed_by_role: 'owner',
      live_version: 1,
      versions: [
        {
          id: layerVersionId,
          layer: 'safety.all',
          version: 1,
          state: 'current',
          note: 'Seeded safety rules',
          summary: 'Fact sheet and release rule',
          items: 4,
          tokens: 420,
          compared_with: null,
          changes: { added: 0, rewritten: 0, retired: 0, same: 4 },
          saved_by: null,
          created_at: '2026-12-14T09:00:00.000Z',
          live_at: '2026-12-14T09:05:00.000Z',
          watched_until: null,
          proposal_id: null,
          gate: { ...gate, suites: [], lacks_shadow_run: false },
          override_reason: null,
        },
      ],
    },
    {
      layer: 'base.drafter',
      number: 2,
      name: 'Drafter base',
      holds: 'How drafts are written',
      locked: false,
      agent_type: 'drafter',
      changed_by_role: 'admin',
      live_version: 2,
      versions: [baseV2, baseV1],
    },
  ],
};

const instructionDetail: InstructionVersion = {
  id: layerVersionId,
  layer: 'safety.all',
  version: 1,
  state: 'current',
  note: 'Seeded safety rules',
  summary: 'Fact sheet and release rule',
  items: 1,
  tokens: 420,
  compared_with: null,
  changes: { added: 0, rewritten: 0, retired: 0, same: 1 },
  saved_by: null,
  created_at: '2026-12-14T09:00:00.000Z',
  live_at: '2026-12-14T09:05:00.000Z',
  watched_until: null,
  proposal_id: null,
  gate: {
    ...gate,
    suites: [
      {
        task: 'planner.plan',
        is_met: true,
        why: null,
        can_be_overridden: true,
        holds_until: '2027-01-18T11:40:00.000Z',
        eval_run_id: evalRunId,
        is_won: true,
      },
    ],
    lacks_shadow_run: false,
  },
  override_reason: null,
  read_against: null,
  rules: [
    {
      id: 'safe-1',
      version: 1,
      text: 'Every claim comes from confirmed facts.',
      source: 'platform',
      change: 'same',
      before: null,
    },
  ],
  retired: [],
  comparisons: [evalRef],
  watch: null,
};

const baseDrafterDetail: InstructionVersion = {
  ...baseV2,
  gate: { ...gate, suites: [], lacks_shadow_run: false },
  read_against: 1,
  rules: [
    {
      id: 'draft-1',
      version: 2,
      text: 'Keep opening sentences concise.',
      source: 'internal',
      change: 'added',
      before: null,
    },
  ],
  retired: [],
  comparisons: [evalRef],
  watch: {
    before: {
      from: '2026-12-12',
      until: '2027-01-09',
      sent_back: { count: 1, of: 10 },
      rewritten: { count: 2, of: 10 },
      checks_flagged: { count: 1, of: 10 },
    },
    since: {
      from: '2027-01-09',
      until: '2027-01-12',
      sent_back: { count: 3, of: 10 },
      rewritten: { count: 4, of: 10 },
      checks_flagged: { count: 1, of: 10 },
    },
    risen: ['sent_back'],
    has_worsened: true,
  },
};

const playbookV5 = {
  id: playbookVersionId,
  product_type: 'open_source' as const,
  version: 5,
  state: 'in_evaluation' as const,
  note: 'Hold r/opensource until 1 year old',
  summary: 'Updated community timing',
  items: 2,
  rows: 1,
  compared_with: 4,
  changes: {
    items: { added: 1, rewritten: 1, retired: 0, same: 0 },
    rows: { added: 0, rewritten: 0, retired: 0, same: 1 },
  },
  saved_by: 'Ada Berg',
  created_at: '2027-01-11T09:00:00.000Z',
  promoted_at: null,
  promoted_by: null,
  retired_at: null,
  gate,
  override: null,
  shadow_run_id: null,
  shadow_ends_at: null,
  watched_until: null,
  rolls_back_to: null,
};

const playbookList: PlaybookList = {
  playbooks: [
    {
      product_type: 'open_source',
      products: 1,
      is_untried: false,
      live_version: 4,
      waiting: [5],
      versions: [
        playbookV5,
        {
          ...playbookV5,
          id: fixedId('playbook_version', 'open_source_4'),
          version: 4,
          state: 'live',
          promoted_at: '2027-01-06T09:00:00.000Z',
          rolls_back_to: 3,
        },
      ],
    },
  ],
};

const playbookDetail: PlaybookVersion = {
  ...playbookV5,
  layer: [
    {
      id: 'G3',
      version: 2,
      text: 'Hold r/opensource until one year old.',
      source: 'K-0412',
      change: 'rewritten',
      before: 'Post in r/opensource in week 1.',
    },
    {
      id: 'L6',
      version: 1,
      text: 'Sequence curated list submissions by project age.',
      source: 'K-0413',
      change: 'added',
      before: null,
    },
  ],
  layer_retired: [],
  catalog: [
    {
      knowledge_item_id: fixedId('knowledge', 'maker_first'),
      key: 'oss.show_hn',
      title: 'Show HN in the maker words',
      version: 1,
      current_version: 1,
      phase: 'launch',
      route: 'by_hand',
      text_tier: 'brief_only',
      state: 'live',
      proposal_id: proposalId,
      change: 'added',
      before_version: null,
    },
  ],
  catalog_retired: [],
  comparisons: [evalRef],
  watch: null,
};

const manyResults = Array.from({ length: 14 }, (_, idx) => ({
  key: idx === 0 ? 'r-opensource-age' : `case-${idx + 1}`,
  is_must_pass: idx === 0,
  is_brought: idx === 0,
  candidate: {
    passed: true,
    tries: [
      { passed: true, notes: [idx === 0 ? 'Met age rule' : `ok-${idx}`], cost_micros: 30_000, ms: 900 },
    ],
  },
  baseline: {
    passed: idx !== 0,
    tries: [
      { passed: idx !== 0, notes: [idx === 0 ? 'Too early' : `base-${idx}`], cost_micros: 30_000, ms: 950 },
    ],
  },
  compared: idx === 0 ? ('win' as const) : ('tie' as const),
}));

const evalRun: EvalRunDetail = {
  ...evalRef,
  evaluation_id: fixedId('evaluation', 'planner'),
  bars: { pass_bar: 0.7, max_drop: 0.05 },
  fell_short: [],
  gate: { is_open: true, why: null, holds_until: '2027-01-18T11:40:00.000Z' },
  numbers: {
    candidate: {
      score: 0.82,
      passed: 30,
      cost_per_case_micros: 31_000,
      median_ms: 900,
      slowest_twentieth_ms: 2100,
    },
    baseline: {
      score: 0.78,
      passed: 28,
      cost_per_case_micros: 30_000,
      median_ms: 950,
      slowest_twentieth_ms: 2200,
    },
  },
  duration_ms: 120_000,
  results: manyResults,
  one_case: {
    key: 'r-opensource-age',
    case: null,
    baseline: { stands_in: 'base-ans-1', characters: 120 },
    candidate: { stands_in: 'cand-ans-1', characters: 140 },
  },
  on_same_cases: [
    {
      eval_run_id: fixedId('eval_run', 'other_model'),
      candidate: {
        provider: 'openai',
        model: 'gpt-4.1',
        settings: { effort: 'medium', max_output_tokens: 4096 },
        route_version: 1,
        instruction_version_id: null,
        playbook: null,
      },
      is_live: true,
      wins: 10,
      losses: 4,
      ties: 2,
      must_pass_failures: 0,
      numbers: {
        score: 0.75,
        passed: 27,
        cost_per_case_micros: 25_000,
        median_ms: 800,
        slowest_twentieth_ms: 1800,
      },
      finished_at: '2027-01-10T11:40:00.000Z',
    },
  ],
  proposal_ids: [proposalId],
};

const answers: Answers<'admin'> = {
  'instruction.list': ok(instructionList),
  'instruction.get': (input) => ok(input.layer === 'base.drafter' ? baseDrafterDetail : instructionDetail),
  'playbook.list': ok(playbookList),
  'playbook.get': ok(playbookDetail),
  'evaluation.run_get': ok(evalRun, {
    outside: [
      {
        from: 'base-ans-1',
        source: 'eval:base',
        read_at: '2027-01-11T11:40:00.000Z',
        text: 'Baseline suggested posting on day one.',
      },
      {
        from: 'cand-ans-1',
        source: 'eval:cand',
        read_at: '2027-01-11T11:40:00.000Z',
        text: 'Candidate held r/opensource until 12 months.',
      },
    ],
  }),
};

const draw = (
  more: Answers<'admin'> = {},
  options: Omit<NonNullable<Parameters<typeof renderScreen<'AdminInstructions'>>[1]>, 'answers'> = {},
) => renderScreen('AdminInstructions', { ...options, answers: { ...answers, ...more } });

conformsToList('AdminInstructions', {
  params: { playbook: 'open_source', version: 5, view: 'changes' },
  answers,
});

describe('AdminInstructions', () => {
  it('shows waiting playbook headline, layers, diff marks, gate facts and translated catalog headers', async () => {
    await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      'Version 5 of the Open source and developer tools playbook passed its evaluation and waits for you.',
    );
    expect(page.getByTestId('layer-safety.all')).not.toBeNull();
    expect(page.getByTestId('playbook-open_source')).not.toBeNull();
    expect(page.getByTestId('diff-1')).not.toBeNull();

    const gateCard = page.getByTestId('gate');
    expect(within(gateCard).getByText('Must-pass failures')).not.toBeNull();
    expect(within(gateCard).getByText('0 failures')).not.toBeNull();
    expect(within(gateCard).getByText('Cost')).not.toBeNull();
    expect(within(gateCard).queryByText(/Cost \$/)).toBeNull();

    // Proper catalog headers instead of Rules / Version / How to read
    expect(page.getByText('Item')).not.toBeNull();
    expect(page.getByText('Change')).not.toBeNull();
  });

  it('shows evaluation run one_case side-by-side, on_same_cases, must-pass tag, notes, and expand toggle', async () => {
    const drawn = await draw();
    expect(page.getByTestId('one-case-comparison')).not.toBeNull();
    expect(page.getByText('Baseline suggested posting on day one.')).not.toBeNull();
    expect(page.getByText('Candidate held r/opensource until 12 months.')).not.toBeNull();
    expect(page.getByText('Must pass')).not.toBeNull();
    expect(page.getByText('Met age rule · Too early')).not.toBeNull();
    expect(page.getByText('Showing 12 of 14 cases.')).not.toBeNull();
    expect(page.getByText('gpt-4.1')).not.toBeNull();

    await drawn.user.click(page.getByTestId('eval-results-toggle'));
    await drawn.settle();
    expect(page.getByText('case-14')).not.toBeNull();
  });

  it('shows override note, not evaluated chip, and gate.why in body when blocked', async () => {
    await draw({
      'playbook.get': ok({
        ...playbookDetail,
        gate: {
          ...gate,
          is_met: false,
          why: 'Waiting for a winning comparison run.',
          comparison: null,
        },
        override: { reason: 'Urgent launch window', is_not_evaluated: true },
      }),
    });
    expect(page.getByTestId('gate-not-evaluated')).not.toBeNull();
    expect(page.getByTestId('gate-override-note')).not.toBeNull();
    expect(page.getByText('Urgent launch window')).not.toBeNull();
    expect(page.getByTestId('gate-why').textContent).toContain('Waiting for a winning comparison run.');
  });

  it('shows notice when an explicit layer or playbook query param is missing', async () => {
    await draw({}, { params: { layer: 'does.not.exist' } });
    expect(page.getByTestId('missing-target-note')).not.toBeNull();
  });

  it('holds navigation while AssembledOrderModal is open', async () => {
    const drawn = await draw();
    expect(drawn.engine.holds.get()).toEqual([]);
    await drawn.user.click(page.getByTestId('see-assembled'));
    await drawn.settle();
    expect(page.getByTestId('assembled-order')).not.toBeNull();
    expect(drawn.engine.holds.has('dialog')).toBe(true);
  });

  it('wires PlaybookDraftModal via useForm with catalog row, proposal_id, discard confirm, and NEW version banner', async () => {
    const drawn = await draw({
      'playbook.draft_save': ok({ ...playbookV5, version: 6, state: 'draft' }),
    });
    await drawn.user.click(page.getByTestId('edit-draft'));
    await drawn.settle();
    expect(drawn.engine.holds.has('dialog')).toBe(true);

    // Empty submit is blocked
    expect(page.getByTestId('draft-save').getAttribute('aria-disabled')).toBe('true');

    await drawn.user.type(page.getByTestId('draft-rule-text'), 'Always verify age before posting.');
    await drawn.user.type(page.getByTestId('draft-rule-source'), 'K-0999');
    await drawn.user.type(page.getByTestId('draft-note'), 'New age verification rule');
    await drawn.user.type(page.getByTestId('draft-proposal-id'), proposalId);
    await drawn.settle();

    // Closing a dirty modal asks to confirm discard
    await drawn.user.click(within(page.getByTestId('draft-editor')).getByRole('button', { name: 'Close' }));
    await drawn.settle();
    expect(page.getByTestId('draft-discard-note')).not.toBeNull();
    await drawn.press('Keep editing');
    expect(page.queryByTestId('draft-discard-note')).toBeNull();

    // Save draft and confirm NEW version 6 banner (not old version 5!)
    await drawn.user.click(page.getByTestId('draft-save'));
    await drawn.settle();
    expect(drawn.api.callsOf('playbook.draft_save')).toHaveLength(1);
    const sent = drawn.api.callsOf('playbook.draft_save')[0]?.input as { proposal_id?: string };
    expect(sent.proposal_id).toBe(proposalId);
    expect(page.getByTestId('draft-saved-banner').textContent).toContain('Draft version 6 saved.');
  });

  it('shows WatchCard and rollback banner with returned version (not old live version)', async () => {
    const drawn = await draw(
      {
        'instruction.rollback': [
          needsConfirm('Roll back base.drafter to v1.'),
          ok({
            version: baseV1,
            replaced: 2,
            ended_shadow_run_ids: [],
            rolled_back_proposal_ids: [],
            approved_proposal_ids: [],
          }),
        ],
      },
      { params: { layer: 'base.drafter', version: 2 } },
    );
    expect(page.getByTestId('watch')).not.toBeNull();
    expect(
      page.getByText('One or more rates rose significantly since this version went live.'),
    ).not.toBeNull();

    await drawn.user.click(page.getByTestId('rollback-open'));
    await drawn.settle();
    expect(drawn.engine.holds.has('dialog')).toBe(true);
    await drawn.user.type(page.getByTestId('rollback-reason'), 'Regression detected');
    await drawn.user.click(page.getByTestId('rollback-submit'));
    await drawn.settle();
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(page.getByTestId('rollback-done-banner').textContent).toContain('Rolled back to version 1.');
  });

  it('requires DANGER confirm before promoting a playbook version', async () => {
    const drawn = await draw({
      'playbook.promote': [
        needsConfirm('Publish version 5 of open_source.'),
        ok({
          version: { ...playbookV5, state: 'live', promoted_at: '2027-01-12T09:00:00.000Z' },
          replaced: { product_type: 'open_source', version: 4 },
          ended_shadow_run_ids: [],
          rolled_back_proposal_ids: [],
        }),
      ],
    });
    await drawn.press('Publish version 5');
    expect(drawn.api.callsOf('playbook.promote').map((c) => c.confirm)).toEqual([false]);
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('playbook.promote').map((c) => c.confirm)).toEqual([false, true]);
  });

  it('shows loading, empty, refused, broken, offline states and refetches on proposal.approved', async () => {
    const loading = await draw({ 'instruction.list': stuck });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Instructions and playbooks');
    loading.unmount();

    const ref = await draw({ 'instruction.list': refused('scope', 'Denied.') });
    expect(page.getByText('Denied.')).not.toBeNull();
    ref.unmount();

    const fail = await draw({ 'instruction.list': broken });
    expect(page.getByRole('button', { name: 'Retry' })).not.toBeNull();
    fail.unmount();

    const offline = await draw({ 'instruction.list': away });
    expect(page.getByRole('button', { name: 'Retry' })).not.toBeNull();
    offline.unmount();

    const empty = await draw({
      'instruction.list': ok({ order: [], layers: [] }),
      'playbook.list': ok({ playbooks: [] }),
    });
    expect(page.getAllByText('No platform instruction layers found.').length).toBeGreaterThan(0);
    empty.unmount();

    const drawn = await draw();
    const before = drawn.api.callsOf('playbook.list').length;
    await drawn.event('proposal.approved', { kind: 'proposal', id: proposalId });
    expect(drawn.api.callsOf('playbook.list').length).toBeGreaterThan(before);
  });

  it('guards locked layers for non-owner staff', async () => {
    await draw({}, { params: { layer: 'safety.all', version: 1 }, person: 'admin' });
    expect(page.getByTestId('edit-draft').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('promote-version').getAttribute('aria-disabled')).toBe('true');
  });
});
