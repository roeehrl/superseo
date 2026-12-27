import { type Answers, broken, fixedId, needsConfirm, ok, refused, stuck } from '@superseo/screens/testing';
import { screen as page } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';
import type {
  KnowledgeHistory,
  KnowledgeItem,
  KnowledgeList,
  ProposalDetail,
  ReviewList,
} from './parts/types.ts';

const proposalId = fixedId('proposal', 'llms_txt');
const itemId = fixedId('knowledge', 'llms_txt');
const evalRunId = fixedId('eval_run', 'llms_eval');

const proposalRow: ReviewList['items'][number] = {
  id: proposalId,
  kind: 'retire',
  target: 'knowledge',
  origin: 'scan',
  source: 'research',
  state: 'compared',
  title: 'A file at the site root is not what AI engines read',
  proposed_at: '2027-01-09T03:10:00.000Z',
  decided_at: null,
  decided_by: null,
  decision_reason: null,
  rolled_back_at: null,
  rolled_back_by: null,
  rollback_reason: null,
  item: { id: itemId, title: 'Publish llms.txt', version: 1 },
  surface: 'answers',
  product_types: ['open_source', 'business_platform'],
  waited_hours: 72,
  expires_at: '2027-04-09T03:10:00.000Z',
  evidence: { sources: 1, newest_on: '2027-01-08' },
  needs_comparison: true,
  comparison_won: true,
  question: null,
  asked_at: null,
  made_version: null,
};

const reviewList: ReviewList = {
  items: [proposalRow],
  next_cursor: null,
  waiting: { all: 1, research: 1, results: 0, dated: 0, admin: 0 },
  decided: { approved: 2, rejected: 1, rolled_back: 0 },
  next_research: {
    kind: 'scan',
    at: '2027-01-13T03:00:00.000Z',
    item: null,
    scans: [{ product_type: 'store_app', surface: 'stores' }],
  },
};

const proposalDetail: ProposalDetail = {
  ...proposalRow,
  note: 'Measured on server logs and vendor study.',
  weakened_by: 'Main figure is vendor-published.',
  changes: [
    {
      action: 'retire',
      item: { id: itemId, title: 'Publish llms.txt', version: 1 },
      is_outdated: false,
      fields: [{ field: 'state', before: 'live', after: 'retired' }],
      sources: null,
      retired_reason: 'contradicted',
      replaced_by: null,
    },
  ],
  record: null,
  read_sources: [
    {
      url: 'https://example.com/study',
      publisher: 'Vendor Study',
      source_kind: 'vendor_published',
      source_date: '2026-08-19',
      read_on: '2027-01-08',
      opened: true,
      quoted_as: 'src-1',
      capture_url: null,
    },
  ],
  touches: { plan_items: 3, organizations: 1, campaigns: 1, lessons: 0, playbooks: 2 },
  proposed_by: { by: 'research_run', name: null, run_id: fixedId('run', 'res_1') },
  graded_by: ['judge'],
  gate: {
    is_met: true,
    why: null,
    can_be_overridden: true,
    holds_until: '2027-01-16T03:00:00.000Z',
    comparison: {
      id: evalRunId,
      task: 'planner.plan',
      state: 'done',
      candidate: {
        provider: 'anthropic',
        model: 'claude-sonnet-4',
        settings: { effort: 'medium', max_output_tokens: 4096 },
        route_version: 2,
        instruction_version_id: null,
        playbook: null,
      },
      baseline: {
        provider: 'anthropic',
        model: 'claude-sonnet-4',
        settings: { effort: 'medium', max_output_tokens: 4096 },
        route_version: 2,
        instruction_version_id: null,
        playbook: null,
      },
      is_whole_suite: true,
      brought_case: 'llms-case',
      cases: 18,
      wins: 11,
      losses: 1,
      ties: 6,
      must_pass_failures: 0,
      score: 0.8,
      baseline_score: 0.76,
      passed: true,
      won: true,
      cost_micros: 420_000,
      started_by: 'Ada Berg',
      started_at: '2027-01-09T04:00:00.000Z',
      finished_at: '2027-01-09T04:30:00.000Z',
      failed_reason: null,
    },
  },
};

const knowledgeRow: KnowledgeList['items'][number] = {
  id: itemId,
  key: 'answers.llms_txt',
  version: 1,
  state: 'live',
  kind: 'tactic',
  title: 'Publish llms.txt at site root',
  summary: 'Add llms.txt to site root.',
  surface: 'answers',
  product_types: ['open_source', 'business_platform'],
  evidence_strength: 'vendor_published',
  confidence: 'low',
  effective_on: null,
  last_verified_at: '2026-12-14T09:00:00.000Z',
  verify_every_days: 60,
  verify_due_at: '2027-02-12T09:00:00.000Z',
  stale: false,
  change: { how: 'added', at: '2026-12-14T09:00:00.000Z', fields: [] },
  sources: [],
  versions: 1,
  support: { supports: 1, contradicts: 2 },
  say: { pinned: 0, vetoed: 1 },
  touches: { plan_items: 3, organizations: 1, campaigns: 1, lessons: 0, playbooks: 2 },
  waiting_proposal_ids: [proposalId],
};

const knowledgeList: KnowledgeList = {
  items: [knowledgeRow],
  next_cursor: null,
  numbers: {
    total: 7,
    stale: 1,
    by_surface: {
      answers: 3,
      search: 1,
      stores: 0,
      oss: 0,
      communities: 2,
      outreach: 1,
      measure: 0,
      knowledge: 0,
    },
    by_product_type: {
      business_platform: 4,
      open_source: 3,
      store_app: 2,
      browser_extension: 0,
      desktop_plugin: 0,
      appliance: 0,
    },
  },
};

const knowledgeItem: KnowledgeItem = {
  ...knowledgeRow,
  statement: 'Publish llms.txt at the root.',
  works_when: 'When linked from README.',
  fails_when: 'When unlinked.',
  also_for: [],
  needs: [],
  phase: null,
  route: null,
  text_tier: null,
  mechanism: 'Coding agents discover it.',
  mechanism_check: 'Check server logs.',
  effort_minutes: 15,
  lead_time_days: 7,
  gates: [],
  sources: [],
  created_at: '2026-12-14T09:00:00.000Z',
  retired: null,
  playbooks: [],
};

const knowledgeHistory: KnowledgeHistory = {
  items: [
    {
      id: fixedId('knowledge_version', 'v1'),
      version: 1,
      at: '2026-12-14T09:00:00.000Z',
      is_current: true,
      changes: [],
      content: {},
      sources: [],
      proposal: null,
    },
  ],
  next_cursor: null,
};

const answers: Answers<'admin'> = {
  'review.list': ok(reviewList),
  'review.get': ok(proposalDetail, {
    outside: [
      {
        from: 'src-1',
        source: 'src-1',
        read_at: '2027-01-08T10:00:00.000Z',
        text: '97% of files received no requests.',
      },
    ],
  }),
  'knowledge.list': ok(knowledgeList),
  'knowledge.get': ok(knowledgeItem),
  'knowledge.history': ok(knowledgeHistory),
};

const draw = (
  more: Answers<'admin'> = {},
  options: Omit<NonNullable<Parameters<typeof renderScreen<'AdminKnowledge'>>[1]>, 'answers'> = {},
) => renderScreen('AdminKnowledge', { ...options, answers: { ...answers, ...more } });

conformsToList('AdminKnowledge', {
  params: { source: 'all', proposal: proposalId, item: itemId },
  answers,
});

describe('AdminKnowledge', () => {
  it('shows waiting proposal, outside quote, diff and touches counts', async () => {
    await draw({}, { params: { proposal: proposalId } });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      'One change to shared knowledge waits for review.',
    );
    expect(page.getByTestId(`proposal-${proposalId}`)).not.toBeNull();
    expect(page.getByTestId('diff-1')).not.toBeNull();
    expect(page.getByTestId('source-1')).not.toBeNull();
    expect(page.getByText('97% of files received no requests.')).not.toBeNull();
  });

  it('requires DANGER confirm before approving a proposal', async () => {
    const drawn = await draw(
      {
        'review.approve': [
          needsConfirm('Approve proposal.'),
          ok({ ...proposalRow, state: 'approved', playbook_drafts: [] }),
        ],
      },
      { params: { proposal: proposalId } },
    );
    await drawn.press('Approve');
    expect(drawn.api.callsOf('review.approve').map((c) => c.confirm)).toEqual([false]);
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('review.approve').map((c) => c.confirm)).toEqual([false, true]);
  });

  it('handles loading, empty, refused, broken states and event refetch', async () => {
    const loading = await draw({ 'review.list': stuck });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Knowledge review');
    loading.unmount();

    const empty = await draw({
      'review.list': ok({
        ...reviewList,
        items: [],
        waiting: { all: 0, research: 0, results: 0, dated: 0, admin: 0 },
      }),
    });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      'No knowledge proposals wait for review.',
    );
    empty.unmount();

    const ref = await draw(
      { 'review.get': refused('not_found', 'Missing proposal.') },
      { params: { proposal: proposalId } },
    );
    expect(page.getByText('No proposal has that id.')).not.toBeNull();
    ref.unmount();

    const fail = await draw({ 'review.list': broken });
    expect(page.getByRole('button', { name: 'Retry' })).not.toBeNull();
    fail.unmount();

    const drawn = await draw();
    const before = drawn.api.callsOf('review.list').length;
    await drawn.event('proposal.proposed', { kind: 'proposal', id: proposalId });
    expect(drawn.api.callsOf('review.list').length).toBeGreaterThan(before);
  });

  it('disables admin decisions for support role', async () => {
    await draw({}, { params: { proposal: proposalId }, person: 'support' });
    expect(page.getByTestId('proposal-approve').getAttribute('aria-disabled')).toBe('true');
  });
});
