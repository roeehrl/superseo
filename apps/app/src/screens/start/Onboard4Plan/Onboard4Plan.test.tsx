import type { DataOf } from '@superseo/screens/define';
import { type Answers, away, fixedId, ok, refused } from '@superseo/screens/testing';
import { screen as page } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

type ProductRow = DataOf<'main', 'product.list'>['items'][number];
type PlanData = DataOf<'main', 'plan.get'>;
type PlanItem = PlanData['items'][number];
type BudgetData = DataOf<'main', 'budget.get'>;
type DecisionsData = DataOf<'main', 'decision.list'>;

const productId = fixedId('product', 'hopsesh');
const itemId = fixedId('plan_item', 'readme');
const planId = fixedId('plan', 'one');
const at = '2027-01-12T09:00:00.000Z';

const hopsesh: ProductRow = {
  id: productId,
  key: 'hopsesh',
  name: 'hopsesh',
  type: 'open_source',
  one_line: 'Continue coding-agent sessions.',
  state: 'plan_proposed',
  state_reason: null,
  state_changed_at: at,
  onboarding: 'plan',
  paused: false,
  paused_by: null,
  paused_at: null,
  waits: { tasks: 0, approvals: 0, handoffs: 0, questions: 0, decisions: 1, total: 1 },
  created_at: at,
};

const planItem: PlanItem = {
  id: itemId,
  product_id: productId,
  title: 'Topics and preview image in README',
  detail: 'Add repository topics and social preview image.',
  reason: 'Topics feed GitHub topic pages and search results.',
  evidence_class: 'measured',
  surface: 'oss',
  state: 'proposed',
  confidence: 'high',
  answer_by: '2027-01-13T09:00:00.000Z',
  default_action: 'accept',
  waits_because: [],
  defaulted_at: null,
  can_undo: false,
  campaign: null,
  audience: null,
  venue: null,
  route: 'pull_request',
  text_tier: 'draft_ok',
  runs: { how: 'alone', standing_kind: null, standing_approval_id: null, standing_ends_at: null },
  gate_state: 'open',
  blocked_until: '2027-01-14',
  blocked_on: null,
  gates: [],
  lead_time_days: 2,
  effort_minutes: 10,
  is_weekly: true,
  cost_cents: 40,
  is_within_budget: true,
  needs_new_connection: false,
  after: [],
  facts_needed: [],
  knowledge_item_ids: [],
  lesson_ids: [],
  playbook_key: null,
  playbook_row_version: null,
  tasks: { total: 0, open: 0, done: 0 },
  proposed: { by: null, at, run_id: null, is_persons: false },
  accepted: null,
  dispute_reason: null,
  disputed: null,
  thread_id: null,
  withdrawn_reason: null,
  withdrawn: null,
  created_at: at,
  updated_at: at,
};

const fullItem: DataOf<'main', 'plan.item_get'> = {
  ...planItem,
  reasoning: 'High leverage discovery step.',
  evidence: [],
  rejected_alternatives: [],
  expected_effect: 'More search visitors.',
  risk: null,
  mechanism: 'GitHub search indexing',
  how_we_will_know: 'Check repo traffic.',
  knowledge: [],
  lessons: [],
  task_list: [],
  done_at: null,
  proof: null,
};

const planData: PlanData = {
  product_id: productId,
  product_state: 'plan_proposed',
  plan: {
    id: planId,
    version: 1,
    made: { by: null, at, run_id: null },
    change_summary: '1 item proposed',
    changes: [],
  },
  no_plan: null,
  is_paused: false,
  planner_run: null,
  items: [planItem],
  earlier_items: [],
  counts: {
    by_state: { proposed: 1, accepted: 0, running: 0, done: 0, disputed: 0, withdrawn: 0 },
    by_surface: [{ surface: 'oss', total: 1, done: 0 }],
  },
  totals: { weekly_minutes: 40, once_minutes: 25, by_hand_minutes: 12, cost_cents: 80 },
  left_out: [{ what: 'Scoop main bucket', why: 'Expects about 500 stars.' }],
  rests_on: [],
};

const budgetData: BudgetData = {
  budgets: [],
  spent: { day_micros: 0, month_micros: 0 },
  by_product: [],
  days: [],
  run_defaults: [],
  plan_day_limit_micros: 6_000_000,
  reserve_percent: 20,
  time_zone: 'UTC',
  read_at: at,
};

const decisionsData: DecisionsData = {
  items: [],
  next_cursor: null,
  waiting: 1,
  decided_by_default: 0,
  default_wait_hours: 24,
};

const answers = (more: Answers<'main'> = {}): Answers<'main'> => ({
  'product.list': ok({ items: [hopsesh], next_cursor: null }),
  'product.get': ok({
    ...hopsesh,
    traits: [],
    surfaces: ['oss'],
    languages: ['en'],
    weekly_minutes: 40,
    sample_day: 'tuesday',
    pause: null,
    profile_reminder_at: null,
    profile_go_on_at: null,
    sources: 1,
    supervisor: null,
    learner_run: null,
    created_by: null,
    window: { from: '2026-12-15', to: '2027-01-11' },
    readings: [],
    first_reading_on: null,
  }),
  'plan.get': ok(planData),
  'budget.get': ok(budgetData),
  'decision.list': ok(decisionsData),
  'plan.item_accept': ok({ ...fullItem, state: 'accepted' }),
  'plan.item_dispute': ok({ ...fullItem, state: 'disputed', dispute_reason: 'Later' }),
  'plan.item_propose': ok(fullItem),
  'product.update': ok({
    ...hopsesh,
    traits: [],
    surfaces: ['oss'],
    languages: ['en'],
    weekly_minutes: 90,
    sample_day: 'tuesday',
    pause: null,
    profile_reminder_at: null,
    profile_go_on_at: null,
    sources: 1,
    supervisor: null,
    learner_run: null,
    created_by: null,
  }),
  'decision.undo': ok({
    id: 'dec-1',
    record_kind: 'plan_item',
    record_id: itemId,
    title: planItem.title,
    product_id: productId,
    record_state: 'proposed',
    decided_by: 'plan.item_accept',
    cancelled_tasks: [],
    used_by: { count: 0, runs: [] },
  }),
  'plan.replan': ok({
    product_id: productId,
    item_id: null,
    run_id: fixedId('run', 'replan'),
    state: 'queued',
    budget_micros: 1_000_000,
    was_running: false,
  }),
  ...more,
});

conformsToList('Onboard4Plan', {
  params: { product: 'hopsesh' },
  answers: answers(),
});

describe('Onboard4Plan', () => {
  it('renders plan item reason, evidence_class, running mode, and left-out tactics', async () => {
    await renderScreen('Onboard4Plan', {
      params: { product: 'hopsesh' },
      answers: answers(),
    });
    expect(page.getByRole('heading', { level: 1 }).textContent).toContain('40 minutes a week');
    const row = page.getByTestId(`plan-item-${itemId}`);
    expect(row.textContent).toContain('Topics feed GitHub topic pages and search results.');
    expect(row.textContent).toContain('Evidence: Measured');
    expect(row.textContent).toContain('Runs alone');
    expect(page.getByTestId('alone').textContent).toContain('1 of 1 items run alone');
    expect(page.getByTestId('effort').textContent).toContain('40');
    expect(page.getByTestId('left-out-1').textContent).toContain('Scoop main bucket');
  });

  it('calls plan.item_accept and plan.item_propose accurately', async () => {
    const drawn = await renderScreen('Onboard4Plan', {
      params: { product: 'hopsesh' },
      answers: answers(),
    });
    await drawn.press(`Accept ${planItem.title}`);
    await drawn.settle();
    expect(drawn.api.callsOf('plan.item_accept')[0]?.input).toEqual({ item_id: itemId });

    await drawn.press('Add Scoop main bucket anyway');
    await drawn.settle();
    expect(drawn.api.callsOf('plan.item_propose')[0]?.input).toMatchObject({
      product_id: productId,
      title: 'Scoop main bucket',
    });
  });

  it('shows planning state when no plan exists yet', async () => {
    await renderScreen('Onboard4Plan', {
      params: { product: 'hopsesh' },
      answers: answers({
        'plan.get': ok({
          ...planData,
          plan: null,
          no_plan: 'planning',
          items: [],
          left_out: [],
        }),
      }),
    });
    expect(page.getByText('Building the first plan')).not.toBeNull();
    expect(
      page.getByText(
        'Starting specialist agents (Website Auditor, Repository Auditor, and Market Researcher)…',
      ),
    ).not.toBeNull();
  });

  it('shows refusal note when plan.get is refused', async () => {
    await renderScreen('Onboard4Plan', {
      params: { product: 'hopsesh' },
      answers: answers({ 'plan.get': refused('not_found', 'Plan not found') }),
    });
    expect(page.getByTestId('refusal').textContent).toContain('Plan not found');
  });

  it('disables "Accept N open" for a viewer and offline, and allows member to accept all', async () => {
    const item2: PlanItem = { ...planItem, id: fixedId('plan_item', 'brew'), title: 'Homebrew tap' };
    const twoItems = {
      ...planData,
      items: [planItem, item2],
      counts: {
        ...planData.counts,
        by_state: { ...planData.counts.by_state, proposed: 2 },
      },
    };
    const viewerDrawn = await renderScreen('Onboard4Plan', {
      params: { product: 'hopsesh' },
      person: 'viewer',
      answers: answers({ 'plan.get': ok(twoItems) }),
    });
    const acceptAllViewer = page.getByTestId('accept-all-open');
    expect(acceptAllViewer.getAttribute('aria-disabled')).toBe('true');
    expect(viewerDrawn.api.callsOf('plan.item_accept').length).toBe(0);
    viewerDrawn.unmount();

    const memberDrawn = await renderScreen('Onboard4Plan', {
      params: { product: 'hopsesh' },
      answers: answers({ 'plan.get': ok(twoItems) }),
    });
    memberDrawn.platform.setOnline(false);
    await memberDrawn.settle();
    expect(page.getByTestId('accept-all-open').getAttribute('aria-disabled')).toBe('true');
    memberDrawn.platform.setOnline(true);
    await memberDrawn.settle();
    await memberDrawn.press('Accept 2 open');
    await memberDrawn.settle();
    expect(memberDrawn.api.callsOf('plan.item_accept').length).toBe(2);
  });

  it('renders waits_because reasons, ISO-sorted dates, and links Knowledge with surface', async () => {
    const earlierItem: PlanItem = {
      ...planItem,
      id: fixedId('plan_item', 'early'),
      title: 'Earlier December gate',
      blocked_until: '2026-12-28',
      default_action: 'wait',
      waits_because: ['over_budget', 'new_connection'],
    };
    const laterItem: PlanItem = {
      ...planItem,
      id: fixedId('plan_item', 'late'),
      title: 'Later January gate',
      blocked_until: '2027-01-14',
    };
    await renderScreen('Onboard4Plan', {
      params: { product: 'hopsesh' },
      answers: answers({ 'plan.get': ok({ ...planData, items: [laterItem, earlierItem] }) }),
    });
    const row = page.getByTestId(`plan-item-${earlierItem.id}`);
    expect(row.textContent).toContain('Waits: over budget.');
    expect(row.textContent).toContain('Waits: needs a new connection.');

    const decEl = page.getAllByText('Earlier December gate')[0];
    const janEl = page.getAllByText('Later January gate')[0];
    expect(decEl).toBeDefined();
    expect(janEl).toBeDefined();
    // Both appear in the aside Timeline (rendered before the table) in chronological order.
    if (decEl !== undefined && janEl !== undefined) {
      expect(decEl.compareDocumentPosition(janEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }

    const knowledgeLink = page.getAllByRole('link', { name: /Evidence: Measured/ })[0];
    expect(knowledgeLink?.getAttribute('href')).toContain('surface=oss');
  });

  it('shows the automatic yes separately from blocked work even without decision history', async () => {
    const running = {
      ...planItem,
      state: 'running' as const,
      defaulted_at: at,
      gate_state: 'blocked_on' as const,
    };
    const counts = { ...planData.counts, by_state: { ...planData.counts.by_state, proposed: 0, running: 1 } };
    await renderScreen('Onboard4Plan', {
      params: { product: 'hopsesh' },
      answers: answers({ 'plan.get': ok({ ...planData, items: [running], counts }) }),
    });
    const row = page.getByTestId(`plan-item-${itemId}`).textContent;
    expect(row).toContain('Accepted automatically');
    expect(row).toContain('No one answered by the deadline');
    expect(row).toContain('Waiting for a requirement');
    expect(row).not.toContain('Running');
    expect(page.getByText('1 accepted · 0 disputed · 0 open')).toBeTruthy();
  });

  it('disputes an item, undoes a defaulted decision, saves weekly minutes, and handles products refusal', async () => {
    const defaultedItem: PlanItem = {
      ...planItem,
      state: 'accepted',
      defaulted_at: at,
      can_undo: true,
    };
    const drawn = await renderScreen('Onboard4Plan', {
      params: { product: 'hopsesh' },
      answers: answers({
        'plan.get': ok({ ...planData, items: [defaultedItem] }),
        'decision.list': ok({
          ...decisionsData,
          items: [
            {
              id: 'dec-1',
              state: 'decided_by_default',
              record_kind: 'plan_item',
              record_id: itemId,
              question_id: null,
              title: planItem.title,
              product_id: productId,
              product: { id: productId, name: 'hopsesh' },
              record_state: 'accepted',
              asked_at: at,
              answer_by: '2027-01-13T09:00:00.000Z',
              default_action: null,
              says: 'Accepted without answer.',
              decided_by: null,
              defaulted_at: at,
              can_undo: true,
              operation: 'decision.undo',
            },
          ],
        }),
      }),
    });
    await drawn.press(`Dispute ${planItem.title}`);
    await drawn.user.type(page.getByTestId(`dispute-reason-${itemId}`), 'Wait for release');
    await drawn.press('Send dispute');
    await drawn.settle();
    expect(drawn.api.callsOf('plan.item_dispute')[0]?.input).toEqual({
      item_id: itemId,
      reason: 'Wait for release',
    });

    expect(page.getByText('Accepted automatically')).toBeTruthy();
    await drawn.press(`Undo ${planItem.title}`);
    await drawn.settle();
    expect(drawn.api.callsOf('decision.undo')[0]?.input).toEqual({ decision_id: 'dec-1' });

    await drawn.user.clear(page.getByTestId('weekly-minutes-input'));
    await drawn.user.type(page.getByTestId('weekly-minutes-input'), '90');
    await drawn.press('Save minutes');
    await drawn.settle();
    expect(drawn.api.callsOf('product.update')[0]?.input).toEqual({
      product_id: productId,
      weekly_minutes: 90,
    });
    expect(drawn.api.callsOf('plan.replan')[0]?.input).toEqual({ product_id: productId });
    expect(page.getByRole('link', { name: 'Open full plan to replan' })).not.toBeNull();

    await renderScreen('Onboard4Plan', {
      params: { product: 'hopsesh' },
      answers: answers({
        'plan.get': ok({ ...planData, is_paused: true }),
        'budget.get': away,
      }),
    });
    expect(page.getByText(/Agents are paused/)).not.toBeNull();

    await renderScreen('Onboard4Plan', {
      params: { product: 'hopsesh' },
      answers: answers({ 'product.list': refused('role', 'No access to products') }),
    });
    expect(page.getByText('No access to products')).not.toBeNull();
    expect(page.queryByText('This product could not be found.')).toBeNull();
  });

  it('sorts extracted English dates chronologically without duplicating labels and ignores past prose dates', async () => {
    const baseItem = (id: string, title: string, detail: string): PlanItem => ({
      ...planItem,
      id,
      title,
      detail,
      blocked_until: null,
      blocked_on: null,
      gates: [],
    });
    await renderScreen('Onboard4Plan', {
      params: { product: 'hopsesh' },
      answers: answers({
        'plan.get': ok({
          ...planData,
          plan: {
            id: planId,
            version: 1,
            made: { by: null, at: '2026-12-31T09:00:00.000Z', run_id: null },
            change_summary: '5 items proposed',
            changes: [],
          },
          items: [
            baseItem(
              fixedId('plan_item', 'd0'),
              'Build repo docs',
              'The repository was created on 25 December 2026.',
            ),
            baseItem(
              fixedId('plan_item', 'd1'),
              'Introduce Sauber once on r/macapps',
              'From 28 January 2027 post once.',
            ),
            baseItem(
              fixedId('plan_item', 'd2'),
              'Propose Sauber to the Open source macOS apps list',
              'In the week of 14 January 2027 open a PR.',
            ),
            baseItem(
              fixedId('plan_item', 'd3'),
              'Connect analytics',
              'In the week of 31 December 2026 finish setup.',
            ),
            baseItem(
              fixedId('plan_item', 'd4'),
              'Suggest Sauber on AlternativeTo',
              'In the week of 7 January 2027 submit.',
            ),
            baseItem(fixedId('plan_item', 'd5'), 'Keep accounts active', '8 January 2027 check standing.'),
          ],
        }),
      }),
    });
    const timeline = page.getByRole('list', { name: 'Dates the plan is built around' });
    const rows = timeline.textContent ?? '';
    expect(rows).not.toContain('Build repo docs');
    expect(rows).not.toContain('25 December');
    const idxDec = rows.indexOf('Connect analytics');
    const idxJan7 = rows.indexOf('Suggest Sauber on AlternativeTo');
    const idxJan8 = rows.indexOf('Keep accounts active');
    const idxJan14 = rows.indexOf('Propose Sauber to the Open source macOS apps list');
    const idxJan28 = rows.indexOf('Introduce Sauber once on r/macapps');
    expect(idxDec).toBeGreaterThan(-1);
    expect(idxDec).toBeLessThan(idxJan7);
    expect(idxJan7).toBeLessThan(idxJan8);
    expect(idxJan8).toBeLessThan(idxJan14);
    expect(idxJan14).toBeLessThan(idxJan28);
    expect(rows.match(/Week of 7 January 2027/g)?.length).toBe(1);
    expect(rows.match(/From 28 January 2027/g)?.length).toBe(1);
    expect(rows).toContain('Fri 8 Jan');
    expect(rows).not.toMatch(/(?<!\d)8 January 2027/);
  });

  it('counts standing-eligible Step 5 items toward runs alone and shows human-friendly labels', async () => {
    const dirItem: PlanItem = {
      ...planItem,
      id: fixedId('plan_item', 'dir'),
      title: 'Suggest Sauber on AlternativeTo',
      surface: 'communities',
      route: 'browser',
      text_tier: 'draft_ok',
      blocked_until: null,
      runs: {
        how: 'yes_each',
        standing_kind: 'directory_form',
        standing_approval_id: null,
        standing_ends_at: null,
      },
      gates: [
        {
          says: 'A person releases the prompts and confirms the budget',
          key: 'person',
          state: 'blocked_on',
          opens_on: null,
          needs: 'When ready',
        },
      ],
    };
    await renderScreen('Onboard4Plan', {
      params: { product: 'hopsesh' },
      answers: answers({ 'plan.get': ok({ ...planData, items: [dirItem] }) }),
    });
    expect(page.getByTestId('alone').textContent).toContain('1 of 1 items run alone once step 5 is done.');
    const row = page.getByTestId(`plan-item-${dirItem.id}`);
    expect(row.textContent).toContain('Runs alone (step 5)');
    expect(row.textContent).toContain('Approve the drafted AI test questions');
    expect(row.textContent).not.toContain('releases the prompts');
  });

  it('opens Companion in-place from Discuss the plan and row Ask button without leaving step 4', async () => {
    const { companionStore, resetCompanionStore } = await import('@superseo/screens/companion');
    resetCompanionStore();
    const drawn = await renderScreen('Onboard4Plan', {
      params: { product: 'hopsesh' },
      answers: answers(),
    });
    await drawn.press('Discuss the plan');
    expect(companionStore.get().open).not.toBe('closed');
    expect(companionStore.get().focusedAnchor).toMatchObject({ kind: 'product', id: productId });

    await drawn.press(`Ask about ${planItem.title}`);
    expect(companionStore.get().open).not.toBe('closed');
    expect(companionStore.get().focusedAnchor).toMatchObject({
      kind: 'plan_item',
      id: itemId,
      name: planItem.title,
    });
    resetCompanionStore();
  });

  it('excludes idle gaps before a retry from Time so far on the live planning card', async () => {
    await renderScreen('Onboard4Plan', {
      params: { product: 'hopsesh' },
      answers: answers({
        'plan.get': ok({
          ...planData,
          plan: null,
          no_plan: 'planning',
          items: [],
          left_out: [],
          planning_runs: [
            {
              id: fixedId('run', 'auditor'),
              agent_type: 'auditor',
              agent_name: 'Auditor · Website',
              target_label: 'codonic.dev/apps/sauber',
              result_summary: null,
              highlights: [],
              state: 'done',
              state_reason: null,
              steps_used: 12,
              max_steps: 60,
              cost_micros: 200_000,
              budget_micros: 2_500_000,
              active_ms: 300_000,
              created_at: '2027-01-12T08:05:00.000Z',
              started_at: '2027-01-12T08:05:00.000Z',
              ended_at: '2027-01-12T08:10:00.000Z',
              steps: [],
            },
            {
              id: fixedId('run', 'planner'),
              agent_type: 'planner',
              agent_name: 'Planner · First plan',
              target_label: null,
              result_summary: null,
              highlights: [],
              state: 'running',
              state_reason: null,
              steps_used: 1,
              max_steps: 45,
              cost_micros: 0,
              budget_micros: 3_000_000,
              active_ms: 300_000,
              created_at: '2027-01-12T08:55:00.000Z',
              started_at: '2027-01-12T08:55:00.000Z',
              ended_at: null,
              steps: [],
            },
          ],
        }),
      }),
    });
    expect(page.getByText('10:00')).not.toBeNull();
    expect(page.queryByText('55:00')).toBeNull();
  });

  it('shows compact 1-click approval pill and humanizes left-out tactics with inferred surfaces', async () => {
    const drawn = await renderScreen('Onboard4Plan', {
      params: { product: 'hopsesh' },
      answers: answers({
        'plan.get': ok({
          ...planData,
          items: [
            {
              ...planItem,
              runs: {
                ...planItem.runs,
                how: 'yes_each',
                standing_kind: null,
              },
            },
          ],
          left_out: [
            {
              what: 'Post release updates on X and LinkedIn (oss.social)',
              why: 'Accounts are held_by too_young (question 7ca20e3d-6fdb-470a-b37b-fb77ef323e55).',
            },
            {
              what: 'Link existing Google Search Console and Google Analytics connections',
              why: 'base.collect is already marked Done (claims 22 and 23).',
            },
          ],
        }),
      }),
    });
    expect(page.getByTestId(`plan-item-${itemId}`).textContent).toContain('1-click approval');
    const first = page.getByTestId('left-out-1').textContent ?? '';
    expect(first).toContain('Post release updates on X and LinkedIn');
    expect(first).toContain('on a new-account age hold');
    expect(first).not.toContain('oss.social');
    expect(first).not.toContain('held_by');
    expect(first).not.toContain('too_young');
    expect(first).not.toContain('7ca20e3d-6fdb-470a-b37b-fb77ef323e55');

    const second = page.getByTestId('left-out-2').textContent ?? '';
    expect(second).toContain('Measurement setup is already marked Done.');
    expect(second).not.toContain('base.collect');
    expect(second).not.toContain('claims 22 and 23');

    await drawn.press('Add Link existing Google Search Console and Google Analytics connections anyway');
    await drawn.settle();
    expect(drawn.api.callsOf('plan.item_propose')[0]?.input).toMatchObject({
      surface: 'measure',
    });
  });
});
