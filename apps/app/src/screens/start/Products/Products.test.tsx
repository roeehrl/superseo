import type { DataOf } from '@superseo/screens/define';
import { type Answers, away, fixedId, needsConfirm, ok, refused } from '@superseo/screens/testing';
import { screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

type ProductRow = DataOf<'main', 'product.list'>['items'][number];
type Product = DataOf<'main', 'product.get'>;

const productId = fixedId('product', 'mrfix');
const agentId = fixedId('agent', 'mrfix');
const at = '2027-01-12T09:00:00.000Z';

const mrfixRow: ProductRow = {
  id: productId,
  key: 'mrfix',
  name: 'MrFix',
  type: 'business_platform',
  one_line: 'Plan reviews for studios',
  state: 'planned',
  state_reason: null,
  state_changed_at: at,
  onboarding: null,
  paused: false,
  paused_by: null,
  paused_at: null,
  waits: { tasks: 2, approvals: 1, handoffs: 0, questions: 0, decisions: 0, total: 3 },
  created_at: '2026-10-14T09:00:00.000Z',
};

const mrfixDetail: Product = {
  ...mrfixRow,
  traits: [],
  surfaces: ['search', 'answers'],
  languages: ['en'],
  weekly_minutes: 60,
  sample_day: 'tuesday',
  pause: null,
  profile_reminder_at: null,
  profile_go_on_at: null,
  sources: 2,
  supervisor: null,
  learner_run: null,
  created_by: null,
  window: { from: '2026-12-15', to: '2027-01-11' },
  readings: [],
  first_reading_on: null,
};

const { window: _pw, readings: _pr, first_reading_on: _pf, ...baseMrfixProduct } = mrfixDetail;

const answers = (more: Answers<'main'> = {}): Answers<'main'> => ({
  'product.list': ok({ items: [mrfixRow], next_cursor: null }),
  'product.get': ok(mrfixDetail),
  'metric.query': ok({
    window: { from: '2026-12-15', to: '2027-01-11' },
    previous_window: null,
    items: [],
    next_cursor: null,
  }),
  'sample.share': ok({
    items: [],
    method: { level: 0.9, draws: 2000, seed: 1 },
  }),
  'plan.get': ok({
    product_id: productId,
    product_state: 'planned',
    plan: null,
    no_plan: null,
    is_paused: false,
    planner_run: null,
    items: [],
    earlier_items: [],
    counts: {
      by_state: { proposed: 0, accepted: 0, running: 0, done: 0, disputed: 0, withdrawn: 0 },
      by_surface: [],
    },
    totals: { weekly_minutes: 0, once_minutes: 0, by_hand_minutes: 0, cost_cents: 0 },
    left_out: [],
    rests_on: [],
  }),
  'campaign.list': ok({ items: [], next_cursor: null }),
  'queue.runway_get': ok({
    time_zone: 'UTC',
    runs_alone_until: null,
    first_stop_at: null,
    first_stop: null,
    products: [],
  }),
  'queue.get': ok({
    day: '2027-01-12',
    member_id: null,
    groups: [],
    week: { from: '2027-01-12', to: '2027-01-18', tasks: 3, by_itself: 1, faster_with_you: 2, first: [] },
  }),
  'agent.list': ok({
    items: [
      {
        id: agentId,
        kind: 'supervisor',
        name: 'MrFix supervisor',
        product_id: productId,
        product: { id: productId, key: 'mrfix', name: 'MrFix' },
        state: 'working',
        since: at,
        paused_by: null,
        pause: null,
        runs: [],
        subagents: [],
        waits_for_person: [],
        last_run: null,
        today: { cost_micros: 920_000, runs: 2, model_calls: 4, budget_micros: null, subagents: [] },
        next_turn_at: null,
        directives: [],
        escalations: [],
      },
    ],
    day_started_at: at,
    read_at: at,
  }),
  'org.list': ok({
    items: [
      {
        org_id: fixedId('org', 'codonic'),
        name: 'Codonic',
        membership_id: fixedId('membership', 'owner'),
        role: 'owner',
        is_current: true,
      },
    ],
    next_cursor: null,
  }),
  'chat.thread_open': ok({
    thread_id: fixedId('chat_thread', 'mrfix'),
    title: 'MrFix supervisor',
    agent: { id: agentId, type: 'supervisor', name: 'MrFix supervisor' },
    product_id: productId,
    anchor: null,
    joined: false,
    message_id: null,
  }),
  'product.archive': (input, { confirm }) =>
    confirm
      ? ok({
          product: { ...baseMrfixProduct, state: 'archived', paused: true },
          runs_stopped: 0,
          tasks_cancelled: 0,
          requests_withdrawn: 0,
          standing_approvals_ended: 0,
        })
      : needsConfirm(`Archive ${input.product_id}?`),
  'product.restore': ok({ ...baseMrfixProduct, paused: true }),
  'product.delete': (input, { confirm }) =>
    confirm
      ? ok({ product_id: input.product_id, key: 'mrfix', name: 'MrFix', deleted: [], placements_kept: 0 })
      : needsConfirm('Delete MrFix?'),
  'org.create': ok({
    org_id: fixedId('org', 'new'),
    name: 'Acme',
    time_zone: 'UTC',
    default_language: 'en',
    membership_id: fixedId('membership', 'new'),
    role: 'owner',
    needs_new_login: false,
  }),
  ...more,
});

conformsToList('Products', {
  answers: answers(),
});

describe('Products', () => {
  it('renders product cards with marks, summary table, playbooks, and organizations', async () => {
    await renderScreen('Products', { answers: answers() });
    expect(page.getByRole('heading', { level: 1 }).textContent).toContain('One product');
    expect(page.getByTestId('product-mrfix').textContent).toContain('MrFix');
    expect(page.getByTestId('product-mrfix-number')).not.toBeNull();
    expect(page.getByTestId('product-mrfix-tasks').textContent).toContain('3 tasks');
    expect(page.getByText('Six product types, six playbooks')).not.toBeNull();
    expect(page.getByText('Codonic')).not.toBeNull();
  });

  it('asks for DANGER confirmation before archiving a product', async () => {
    const drawn = await renderScreen('Products', { person: 'admin', answers: answers() });
    await drawn.press('Archive MrFix');
    await drawn.settle();
    expect(drawn.api.callsOf('product.archive')[0]?.confirm).not.toBe(true);
    expect(within(page.getByTestId('confirm')).getAllByText(/Archive/).length).toBeGreaterThan(0);
  });

  it('shows empty state with Register button when no products exist', async () => {
    await renderScreen('Products', {
      answers: answers({ 'product.list': ok({ items: [], next_cursor: null }) }),
    });
    expect(page.getByText('No products yet.')).not.toBeNull();
    expect(page.getAllByRole('link', { name: 'Register a product' }).length).toBeGreaterThan(0);
  });

  it('renders clickable task links with RouteMark, real week label, by_itself count, and supervisor timestamp', async () => {
    const draftId = fixedId('draft', 'one');
    await renderScreen('Products', {
      answers: answers({
        'queue.get': ok({
          day: '2027-01-12',
          member_id: null,
          groups: [],
          week: {
            from: '2027-01-12',
            to: '2027-01-18',
            tasks: 3,
            by_itself: 1,
            faster_with_you: 2,
            first: [
              {
                id: fixedId('task', 't1'),
                product_id: productId,
                campaign_id: null,
                plan_item_id: null,
                opportunity_id: null,
                after_task_id: null,
                kind: 'oss.repo_fix',
                engine: 'oss',
                title: 'Review README PR',
                reason: 'Check topics',
                state: 'needs_person',
                group: 'approve',
                route: 'pull_request',
                text_tier: 'draft_ok',
                language: 'en',
                venue_id: null,
                venue: null,
                account_id: null,
                url: null,
                record: null,
                draft_id: draftId,
                minutes: 5,
                due_date: '2027-01-12',
                due_time: null,
                window_ends_at: null,
                moved: null,
                owner: null,
                owner_id: null,
                needs_person_at: at,
                remind_at: null,
                held_reason: null,
                gates_unmet: 0,
                completed_at: null,
                created_at: at,
                updated_at: at,
                leaves: null,
              },
            ],
          },
        }),
        'agent.list': ok({
          items: [
            {
              id: agentId,
              kind: 'supervisor',
              name: 'MrFix supervisor',
              product_id: productId,
              product: { id: productId, key: 'mrfix', name: 'MrFix' },
              state: 'working',
              since: at,
              paused_by: null,
              pause: null,
              runs: [],
              subagents: [],
              waits_for_person: [],
              last_run: {
                id: fixedId('run', 'sup'),
                agent_type: 'supervisor',
                agent_name: 'MrFix supervisor',
                what: 'Checked queue',
                state: 'done',
                finished_at: at,
              },
              today: { cost_micros: 920_000, runs: 2, model_calls: 4, budget_micros: null, subagents: [] },
              next_turn_at: null,
              directives: [],
              escalations: [],
            },
          ],
          day_started_at: at,
          read_at: at,
        }),
      }),
    });
    const tasksCol = page.getByTestId('product-mrfix-tasks');
    expect(tasksCol.textContent).toContain('3 tasks');
    expect(tasksCol.textContent).toContain('1 go out by themselves');
    expect(page.getByRole('link', { name: /Review README PR/ }).getAttribute('href')).toBe(
      `/drafts/${draftId}`,
    );
    expect(page.getByText(/Checked queue ·/)).not.toBeNull();
  });

  it('does not show "Not connected" or "0 campaigns" when secondary reads fail', async () => {
    await renderScreen('Products', {
      answers: answers({
        'product.get': away,
        'sample.share': refused('role', 'Share withheld'),
        'metric.query': away,
        'plan.get': refused('role', 'Plan withheld'),
        'campaign.list': away,
      }),
    });
    expect(page.queryByText('Not connected')).toBeNull();
    expect(page.queryByText(/Plan · 0 campaigns/)).toBeNull();
    expect(page.queryByText('No plan yet')).toBeNull();
    expect(page.getByText('Share withheld')).not.toBeNull();
    expect(page.getByText('Plan withheld')).not.toBeNull();
  });

  it('supports show=archived, product.restore, confirmed product.delete, confirmed product.archive, and org.create', async () => {
    const archivedRow: ProductRow = {
      ...mrfixRow,
      id: fixedId('product', 'old'),
      key: 'old',
      name: 'OldApp',
      state: 'archived',
      paused: true,
    };
    const activeDrawn = await renderScreen('Products', {
      person: 'admin',
      answers: answers({
        'product.list': ok({ items: [mrfixRow, archivedRow], next_cursor: null }),
      }),
    });
    await activeDrawn.press('Archive MrFix');
    await activeDrawn.settle();
    await within(page.getByTestId('confirm')).getByTestId('confirm-yes').click();
    await activeDrawn.settle();
    expect(activeDrawn.api.callsOf('product.archive').some((c) => c.confirm === true)).toBe(true);

    await activeDrawn.user.type(page.getByTestId('org-create-name'), 'Acme');
    await activeDrawn.press('Create organization');
    await activeDrawn.settle();
    expect(activeDrawn.api.callsOf('org.create')[0]?.input).toEqual({
      name: 'Acme',
      default_language: 'en',
    });
    expect(page.getByText('Owner')).not.toBeNull();

    activeDrawn.unmount();

    const archivedDrawn = await renderScreen('Products', {
      person: 'admin',
      params: { show: 'archived' },
      answers: answers({
        'product.list': ok({ items: [mrfixRow, archivedRow], next_cursor: null }),
      }),
    });
    expect(page.getByTestId('product-old')).not.toBeNull();
    expect(page.queryByTestId('product-mrfix')).toBeNull();

    await archivedDrawn.press('Restore OldApp');
    await archivedDrawn.settle();
    expect(archivedDrawn.api.callsOf('product.restore')[0]?.input).toEqual({ product_id: archivedRow.id });

    await archivedDrawn.press('Delete OldApp');
    await archivedDrawn.settle();
    expect(archivedDrawn.api.callsOf('product.delete')[0]?.confirm).not.toBe(true);
    await within(page.getByTestId('confirm')).getByTestId('confirm-yes').click();
    await archivedDrawn.settle();
    expect(archivedDrawn.api.callsOf('product.delete').some((c) => c.confirm === true)).toBe(true);
  });

  it('calls chat.thread_open from Ask button and disables admin/write controls for viewer', async () => {
    const drawn = await renderScreen('Products', { answers: answers() });
    await drawn.press('Ask');
    await drawn.settle();
    expect(drawn.api.callsOf('chat.thread_open')[0]?.input).toEqual({
      agent_id: agentId,
      product_id: productId,
    });
    drawn.unmount();

    await renderScreen('Products', { person: 'viewer', answers: answers() });
    expect(page.getByRole('button', { name: 'Archive MrFix' }).getAttribute('aria-disabled')).toBe('true');
  });

  it('replaces "Learns the product from 0 sources" subtitle with actual product source count', async () => {
    await renderScreen('Products', {
      answers: answers({
        'agent.list': ok({
          items: [
            {
              id: agentId,
              kind: 'supervisor',
              name: 'MrFix supervisor',
              product_id: productId,
              product: { id: productId, key: 'mrfix', name: 'MrFix' },
              state: 'idle',
              since: at,
              paused_by: null,
              pause: null,
              runs: [],
              subagents: [],
              waits_for_person: [],
              last_run: {
                id: fixedId('run', 'learn0'),
                agent_type: 'learner',
                agent_name: 'Learner',
                what: 'Learns the product from 0 sources',
                state: 'done',
                finished_at: at,
              },
              today: { cost_micros: 0, runs: 1, model_calls: 2, budget_micros: null, subagents: [] },
              next_turn_at: null,
              directives: [],
              escalations: [],
            },
          ],
          day_started_at: at,
          read_at: at,
        }),
      }),
    });
    expect(page.queryByText(/Learns the product from 0 sources/)).toBeNull();
    expect(page.getByText(/Learns the product from 2 sources/)).not.toBeNull();
  });
});
