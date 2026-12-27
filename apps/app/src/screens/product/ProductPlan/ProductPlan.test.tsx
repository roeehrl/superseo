import { decisionSchema } from '@superseo/api-contract/ops/main/decision';
import { planItemSchema } from '@superseo/api-contract/ops/main/plan';
import { productRowSchema } from '@superseo/api-contract/ops/main/product';
import { type Answers, away, fixedId, ok, refused, stuck } from '@superseo/screens/testing';
import { screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { record, sample } from '../../daily/ApprovalDetail/sample.ts';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const mrfix = fixedId('product', 'mrfix');
const itemProposed = fixedId('plan_item', 'proposed');
const itemRunning = fixedId('plan_item', 'running');
const knowledgeId = fixedId('knowledge', 'guide');
const decisionId = fixedId('decision', 'item');

const mrfixRow = record(productRowSchema, {
  id: mrfix,
  key: 'mrfix',
  name: 'MrFix',
  type: 'business_platform',
  state: 'planned',
  paused: false,
  one_line: 'Second reader for plan sets.',
});

const proposedItem = record(planItemSchema, {
  id: itemProposed,
  product_id: mrfix,
  title: 'Publish QA checklist page',
  surface: 'search',
  state: 'proposed',
  gate_state: 'open',
  route: 'pull_request',
  text_tier: 'draft_ok',
  confidence: 'high',
  default_action: 'accept',
  answer_by: '2027-01-19T09:00:00.000Z',
  effort_minutes: 15,
  lead_time_days: 14,
});

const runningItem = record(planItemSchema, {
  id: itemRunning,
  product_id: mrfix,
  title: 'Refresh comparison guide',
  surface: 'answers',
  state: 'running',
  gate_state: 'blocked_until',
  blocked_until: '2027-01-20',
  gates: [
    {
      key: 'date',
      says: '28 days after last change',
      state: 'blocked_until',
      needs: 'Wait until 20 Jan',
      opens_on: '2027-01-20',
    },
  ],
  route: 'pull_request',
  effort_minutes: 10,
  lead_time_days: 28,
});

const answers: Answers<'main'> = {
  'product.list': ok(sample('product.list', { items: [mrfixRow], next_cursor: null })),
  'plan.get': ok(
    sample('plan.get', {
      product_id: mrfix,
      plan: {
        id: fixedId('plan', 'mrfix'),
        version: 2,
        change_summary: 'Added QA checklist page',
        changes: [{ item_id: itemProposed, title: proposedItem.title, change: 'proposed' }],
        made: { by: null, at: '2027-01-11T09:00:00.000Z', run_id: null },
      },
      items: [proposedItem, runningItem],
      earlier_items: [],
      left_out: [{ what: 'Paid ads', why: 'Out of scope for organic plan.' }],
      rests_on: [
        {
          id: knowledgeId,
          title: 'Answer-first structure',
          surface: 'search',
          items: 1,
          is_retired: false,
          is_vetoed: false,
        },
      ],
      counts: {
        by_state: { proposed: 1, accepted: 0, running: 1, done: 0, disputed: 0, withdrawn: 0 },
        by_surface: [
          { surface: 'search', total: 1, done: 0 },
          { surface: 'answers', total: 1, done: 0 },
        ],
      },
      totals: { weekly_minutes: 25, once_minutes: 10, by_hand_minutes: 0, cost_cents: 500 },
      no_plan: null,
      planner_run: null,
      is_paused: false,
    }),
  ),
  'plan.item_get': ok(
    sample('plan.item_get', {
      ...proposedItem,
      detail: 'Add a focused QA checklist page for small studios.',
      reasoning: 'High search impression count with few clicks.',
      evidence: [
        {
          what: '212 impressions in 28 days',
          class: 'Measured',
          date: '2027-01-11',
          url: null,
          record: null,
        },
      ],
      rejected_alternatives: [],
      facts_needed: [],
      after: [],
      knowledge: [
        {
          id: knowledgeId,
          title: 'Answer-first structure',
          surface: 'search',
          items: 1,
          is_retired: false,
          is_vetoed: false,
        },
      ],
      lessons: [],
      mechanism: 'Clear title improves click-through rate.',
      how_we_will_know: 'Search Console clicks after 28 days.',
      task_list: [],
      tasks: { total: 0, open: 0, done: 0 },
      expected_effect: 'More organic studio visits.',
      risk: 'Low.',
      is_within_budget: true,
      needs_new_connection: false,
    }),
  ),
  'knowledge.get': ok(
    sample('knowledge.get', {
      id: knowledgeId,
      title: 'Answer-first structure',
      last_verified_at: '2027-01-01T09:00:00.000Z',
      stale: false,
    }),
  ),
  'decision.list': ok(
    sample('decision.list', {
      items: [
        record(decisionSchema, {
          id: decisionId,
          record_kind: 'plan_item',
          record_id: itemProposed,
          state: 'waiting',
        }),
      ],
      next_cursor: null,
    }),
  ),
  'plan.version_list': ok(sample('plan.version_list', { items: [], next_cursor: null })),
};

const draw = (
  change: Answers<'main'> = {},
  person: 'viewer' | 'member' | 'admin' = 'member',
  params: {
    product: string;
    item?: string;
    state?: 'proposed' | 'accepted' | 'running' | 'done' | 'disputed' | 'withdrawn';
    group?: 'surface' | 'state' | 'gate';
    version?: string;
  } = {
    product: 'mrfix',
  },
) => renderScreen('ProductPlan', { params, answers: { ...answers, ...change }, person });

conformsToList('ProductPlan', { params: { product: 'mrfix' }, answers });

describe('ProductPlan', () => {
  it('renders plan items, gates, decision record, evidence and knowledge items', async () => {
    await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toContain('1 item is running');
    expect(page.getByTestId(`plan-item-${itemProposed}`).textContent).toContain('Publish QA checklist page');
    expect(page.getByTestId(`gate-${itemRunning}`)).not.toBeNull();
    expect(page.getByTestId('record').textContent).toContain('Add a focused QA checklist page');
    expect(page.getByTestId('evidence-1').textContent).toContain('212 impressions in 28 days');
    expect(page.getByTestId('rests-on').textContent).toContain('Answer-first structure');
    expect(page.getByTestId('left-out').textContent).toContain('Paid ads');
  });

  it('filters by state and switches grouping in the address', async () => {
    const drawn = await draw();
    await drawn.user.click(within(page.getByTestId('state-filter')).getByText(/Running/));
    await drawn.settle();
    expect(drawn.address()).toContain('state=running');
    expect(page.queryByTestId(`plan-item-${itemProposed}`)).toBeNull();
    expect(page.getByTestId(`plan-item-${itemRunning}`)).not.toBeNull();

    await drawn.user.click(within(page.getByTestId('grouping')).getByText('Gate'));
    await drawn.settle();
    expect(drawn.address()).toContain('group=gate');
  });

  it('accepts a proposed item with exact operation and input', async () => {
    const drawn = await draw({
      'plan.item_accept': ok(sample('plan.item_accept', { ...proposedItem, state: 'accepted' })),
    });
    await drawn.user.click(page.getByTestId('accept'));
    await drawn.settle();
    expect(drawn.api.callsOf('plan.item_accept').at(-1)?.input).toEqual({ item_id: itemProposed });
  });

  it('handles loading, empty, refused and offline states', async () => {
    await draw({ 'plan.get': stuck });
    expect(page.getByRole('heading', { level: 1 }).textContent).toContain('MrFix');

    await draw({
      'plan.get': ok(
        sample('plan.get', {
          product_id: mrfix,
          plan: null,
          items: [],
          earlier_items: [],
          counts: {
            by_state: { proposed: 0, accepted: 0, running: 0, done: 0, disputed: 0, withdrawn: 0 },
            by_surface: [],
          },
          no_plan: 'not_started',
          planner_run: null,
        }),
      ),
    });
    expect(page.getByTestId('no-plan')).not.toBeNull();

    await draw({ 'plan.get': refused('not_found', 'Not found.') });
    expect(document.body.textContent).toContain('Not found.');

    await draw({ 'plan.get': away });
    expect(document.body.textContent).toContain('Retry');
  });

  it('refetches on plan_item events', async () => {
    const drawn = await draw();
    const before = drawn.api.callsOf('plan.get').length;
    await drawn.event('plan_item.accepted');
    await drawn.settle();
    expect(drawn.api.callsOf('plan.get').length).toBeGreaterThan(before);
  });
});
