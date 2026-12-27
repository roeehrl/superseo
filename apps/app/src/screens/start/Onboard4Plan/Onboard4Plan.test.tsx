import type { DataOf } from '@superseo/screens/define';
import { type Answers, fixedId, ok, refused } from '@superseo/screens/testing';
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
  'plan.get': ok(planData),
  'budget.get': ok(budgetData),
  'decision.list': ok(decisionsData),
  'plan.item_accept': ok({ ...fullItem, state: 'accepted' }),
  'plan.item_dispute': ok({ ...fullItem, state: 'disputed', dispute_reason: 'Later' }),
  'plan.item_propose': ok(fullItem),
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
    expect(row.textContent).toContain('Evidence: measured');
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
    expect(page.getByText('The Planner is running. You will be told when the plan is ready.')).not.toBeNull();
  });

  it('shows refusal note when plan.get is refused', async () => {
    await renderScreen('Onboard4Plan', {
      params: { product: 'hopsesh' },
      answers: answers({ 'plan.get': refused('not_found', 'Plan not found') }),
    });
    expect(page.getByTestId('refusal').textContent).toContain('Plan not found');
  });
});
