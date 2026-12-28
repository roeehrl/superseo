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
import { describe, expect, it, vi } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';
import type {
  KnowledgeHistory,
  KnowledgeItem,
  KnowledgeList,
  ProposalDetail,
  ReviewList,
} from './parts/types.ts';

const proposalId = fixedId('proposal', 'llms_txt');
const approvedProposalId = fixedId('proposal', 'old_approved');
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

const approvedRow: ReviewList['items'][number] = {
  ...proposalRow,
  id: approvedProposalId,
  state: 'approved',
  source: 'admin',
  title: 'Earlier approved update',
  decided_at: '2027-01-02T10:00:00.000Z',
  decision_reason: 'Supported by measurements',
};

const reviewList: ReviewList = {
  items: [proposalRow],
  next_cursor: null,
  waiting: { all: 2, research: 1, results: 0, dated: 0, admin: 1 },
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
      sources: [
        {
          url: 'https://example.com/updated-study',
          publisher: 'Updated Study',
          source_kind: 'measured',
          source_date: '2027-01-01',
          read_on: '2027-01-08',
          opened: true,
          quoted_as: null,
        },
      ],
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
      capture_url: 'https://captures.example.com/c1',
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
  stale: true,
  change: { how: 'added', at: '2026-12-14T09:00:00.000Z', fields: [] },
  sources: [],
  versions: 1,
  support: { supports: 1, contradicts: 2 },
  say: { pinned: 3, vetoed: 1 },
  touches: { plan_items: 3, organizations: 1, campaigns: 1, lessons: 0, playbooks: 2 },
  waiting_proposal_ids: [proposalId],
};

const knowledgeList: KnowledgeList = {
  items: [knowledgeRow],
  next_cursor: 'page-2',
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
  gates: ['dns_verified'],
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
      changes: [{ field: 'confidence', before: 'medium', after: 'low' }],
      content: {},
      sources: [],
      proposal: {
        id: proposalId,
        kind: 'edit',
        target: 'knowledge',
        origin: 'scan',
        source: 'research',
        state: 'approved',
        title: 'Confidence update',
        proposed_at: '2026-12-14T08:00:00.000Z',
        decided_at: '2026-12-14T09:00:00.000Z',
        decided_by: 'Ada Berg',
        decision_reason: 'New study',
        rolled_back_at: null,
        rolled_back_by: null,
        rollback_reason: null,
      },
    },
  ],
  next_cursor: null,
};

const answers: Answers<'admin'> = {
  'review.list': (input) =>
    ok(
      input.view === 'decided'
        ? { ...reviewList, items: [approvedRow], next_cursor: 'decided-2' }
        : reviewList,
    ),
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
  it('shows waiting proposal, admin KPI count, translated diff/reason, capture link, gate details and updated sources', async () => {
    await draw({}, { params: { proposal: proposalId } });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      '2 changes to shared knowledge wait for review.',
    );
    expect(page.getByText('1 research · 0 results · 0 dated · 1 admin')).not.toBeNull();
    expect(page.getByTestId(`proposal-${proposalId}`)).not.toBeNull();
    expect(page.getByTestId('diff-1')).not.toBeNull();
    expect(page.getByText('Reason: Contradicted by evidence')).not.toBeNull();
    expect(page.getByText('State')).not.toBeNull();
    expect(page.getByText('Updated Study')).not.toBeNull();
    expect(page.getByTestId('source-capture-1')).not.toBeNull();
    expect(page.getByText('0 must-pass failures')).not.toBeNull();
    expect(page.getByText('97% of files received no requests.')).not.toBeNull();
  });

  it('renders lesson record, open question, and short reason inline validation', async () => {
    const drawn = await draw({
      'review.get': ok({
        ...proposalDetail,
        kind: 'lesson_record',
        question: 'Check whether sitemap link changes crawls.',
        asked_at: '2027-01-10T09:00:00.000Z',
        record: {
          claim: 'Linking from README increases crawls.',
          surface: 'answers',
          product_type: 'open_source',
          place: 'github',
          mechanism: 'crawler_discovery',
          direction: 'helped',
          evidence_class: 'measured',
          size: '10_to_99',
          held_for: 'two_readings',
          relates_to: itemId,
        },
      }),
    });
    expect(page.getByTestId('lesson-record')).not.toBeNull();
    expect(page.getByText('Linking from README increases crawls.')).not.toBeNull();
    expect(page.getByText('Helped')).not.toBeNull();
    expect(page.getByText('10 to 99')).not.toBeNull();
    expect(page.getByTestId('proposal-question')).not.toBeNull();
    expect(page.getByText('Check whether sitemap link changes crawls.')).not.toBeNull();

    // Short 2-char approval reason shows inline validation and holds navigation
    await drawn.user.type(page.getByTestId('proposal-approve-reason'), 'ok');
    await drawn.settle();
    expect(drawn.engine.holds.has('dirty')).toBe(true);
    expect(page.getAllByText('Write at least 3 characters, or leave blank.').length).toBeGreaterThan(0);
    expect(page.getByTestId('proposal-approve').getAttribute('aria-disabled')).toBe('true');
  });

  it('opens BrowseCard without render-phase setState warnings and renders single Show more button', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const drawn = await draw();
      await drawn.user.click(page.getByTestId('browse-toggle'));
      await drawn.settle();
      const browse = page.getByTestId('browse-knowledge');
      expect(within(browse).getAllByRole('button', { name: 'Show more' })).toHaveLength(1);
      const setStateWarnings = errorSpy.mock.calls.filter((args) =>
        String(args[0]).includes('Cannot update a component'),
      );
      expect(setStateWarnings).toHaveLength(0);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('shows full ItemDrawer metadata, version history diffs, proposal link and retire_now DANGER confirm', async () => {
    const drawn = await draw(
      {
        'knowledge.retire_now': [
          needsConfirm('Retire item now.'),
          ok({ ...knowledgeItem, state: 'retired', playbook_drafts: [] }),
        ],
      },
      { params: { proposal: proposalId, item: itemId } },
    );
    const drawer = page.getByTestId('item-drawer');
    expect(within(drawer).getByText('Past verification date')).not.toBeNull();
    expect(within(drawer).getByText('15 min')).not.toBeNull();
    expect(within(drawer).getByText('7 days')).not.toBeNull();
    expect(within(drawer).getByText('3 pinned / 1 vetoed')).not.toBeNull();
    expect(within(drawer).getByText('Confidence: Medium → Low')).not.toBeNull();
    expect(within(drawer).getByText(/Proposal \(Edit · Approved\)/)).not.toBeNull();

    await drawn.user.type(page.getByTestId('retire-now-reason'), 'API endpoint removed');
    await drawn.settle();
    expect(drawn.engine.holds.has('dirty')).toBe(true);
    await drawn.user.click(page.getByTestId('retire-now-submit'));
    await drawn.settle();
    expect(drawn.api.callsOf('knowledge.retire_now').map((c) => c.confirm)).toEqual([false]);
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('knowledge.retire_now').map((c) => c.confirm)).toEqual([false, true]);
  });

  it('renders single Show more in DecidedCard and holds rollback modal', async () => {
    const drawn = await draw({
      'review.rollback': [
        needsConfirm('Roll back decision.'),
        ok({ ...approvedRow, state: 'rolled_back', playbook_drafts: [] }),
      ],
    });
    const decided = page.getByTestId('decided');
    expect(within(decided).getAllByRole('button', { name: 'Show more' })).toHaveLength(1);
    await drawn.user.click(within(decided).getByRole('button', { name: /Roll back/ }));
    await drawn.settle();
    expect(drawn.engine.holds.has('dialog')).toBe(true);
    await drawn.user.type(page.getByTestId('proposal-rollback-reason'), 'Reverted by audit');
    await drawn.user.click(page.getByTestId('proposal-rollback-submit'));
    await drawn.settle();
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('review.rollback').map((c) => c.confirm)).toEqual([false, true]);
  });

  it('opens ProposeModal with product types, evidence, validation and ResearchModal with useHold', async () => {
    const drawn = await draw({
      'knowledge.propose': ok(proposalRow),
      'research.run_start': [
        needsConfirm('Start research scan.'),
        ok({
          kind: 'scan',
          about: 'business_platform / answers',
          run_id: fixedId('run', 'scan_1'),
          knowledge_item_id: null,
          queued_at: '2027-01-11T12:00:00.000Z',
        }),
      ],
    });
    await drawn.user.click(page.getByTestId('propose-open'));
    await drawn.settle();
    expect(drawn.engine.holds.has('dialog')).toBe(true);

    await drawn.user.type(page.getByTestId('propose-title'), 'Cite docs clearly');
    await drawn.user.click(page.getByTestId('propose-pt-open_source'));
    await drawn.user.type(page.getByTestId('propose-note'), 'Measured lift on AI citations');
    await drawn.user.click(page.getByTestId('propose-evidence-add'));
    await drawn.user.type(page.getByTestId('propose-evidence-url-1'), 'https://example.com/doc');
    await drawn.settle();
    await drawn.user.click(page.getByTestId('propose-submit'));
    await drawn.settle();
    expect(drawn.api.callsOf('knowledge.propose')).toHaveLength(1);

    await drawn.user.click(page.getByTestId('research-open'));
    await drawn.settle();
    expect(drawn.engine.holds.has('dialog')).toBe(true);
    await drawn.user.click(page.getByTestId('research-submit'));
    await drawn.settle();
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('research.run_start').map((c) => c.confirm)).toEqual([false, true]);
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

  it('handles loading, empty, refused, broken, offline, summary error states and event refetch', async () => {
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
    expect(page.getByText(/Next scheduled research run: Scan at/)).not.toBeNull();
    empty.unmount();

    const ref = await draw(
      { 'review.get': refused('not_found', 'Missing proposal.') },
      { params: { proposal: proposalId } },
    );
    expect(page.getByText('No proposal has that id.')).not.toBeNull();
    ref.unmount();

    const queueRefused = await draw({ 'review.list': refused('scope', 'Queue access denied.') });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Knowledge review');
    expect(within(page.getByTestId('queue')).getByText('Queue access denied.')).not.toBeNull();
    queueRefused.unmount();

    const fail = await draw({ 'review.list': broken });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Knowledge review');
    expect(within(page.getByTestId('queue')).getByRole('button', { name: 'Retry' })).not.toBeNull();
    expect(within(page.getByTestId('decided')).getByRole('button', { name: 'Retry' })).not.toBeNull();
    fail.unmount();

    const offline = await draw({ 'review.list': away });
    expect(within(page.getByTestId('queue')).getByRole('button', { name: 'Retry' })).not.toBeNull();
    offline.unmount();

    const summaryFail = await draw({ 'knowledge.list': broken });
    expect(page.getByTestId('knowledge-summary-error')).not.toBeNull();
    summaryFail.unmount();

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
