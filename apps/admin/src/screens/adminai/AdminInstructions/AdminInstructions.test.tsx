import { type Answers, broken, fixedId, needsConfirm, ok, refused, stuck } from '@superseo/screens/testing';
import { screen as page } from '@testing-library/react';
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
      versions: [],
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
      change: 'same',
      before_version: null,
    },
  ],
  catalog_retired: [],
  comparisons: [evalRef],
  watch: null,
};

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
  results: [
    {
      key: 'r-opensource-age',
      is_must_pass: true,
      is_brought: true,
      candidate: {
        passed: true,
        tries: [{ passed: true, notes: ['Met age rule'], cost_micros: 30_000, ms: 900 }],
      },
      baseline: {
        passed: false,
        tries: [{ passed: false, notes: ['Too early'], cost_micros: 30_000, ms: 950 }],
      },
      compared: 'win',
    },
  ],
  one_case: null,
  on_same_cases: [],
  proposal_ids: [proposalId],
};

const answers: Answers<'admin'> = {
  'instruction.list': ok(instructionList),
  'instruction.get': ok(instructionDetail),
  'playbook.list': ok(playbookList),
  'playbook.get': ok(playbookDetail),
  'evaluation.run_get': ok(evalRun),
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
  it('shows waiting playbook headline, layers, diff marks and gate', async () => {
    await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      'Version 5 of the Open source and developer tools playbook passed its evaluation and waits for you.',
    );
    expect(page.getByTestId('layer-safety.all')).not.toBeNull();
    expect(page.getByTestId('playbook-open_source')).not.toBeNull();
    expect(page.getByTestId('diff-1')).not.toBeNull();
    expect(page.getByTestId('gate')).not.toBeNull();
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

  it('shows loading, empty, refused, broken states and refetches on proposal.approved', async () => {
    const loading = await draw({ 'instruction.list': stuck });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Instructions and playbooks');
    loading.unmount();

    const ref = await draw({ 'instruction.list': refused('scope', 'Denied.') });
    expect(page.getByText('Denied.')).not.toBeNull();
    ref.unmount();

    const fail = await draw({ 'instruction.list': broken });
    expect(page.getByRole('button', { name: 'Retry' })).not.toBeNull();
    fail.unmount();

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
