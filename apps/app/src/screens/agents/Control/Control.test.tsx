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
import { screen as page, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const mrfixId = fixedId('product', 'mrfix');
const orgId = fixedId('org', 'codonic');
const now = '2027-01-12T09:00:00.000Z';
const dana = { id: fixedId('membership', 'dana'), name: 'Dana Reyes', via: null };

const baseAnswers = (extra: Answers<'main'> = {}): Answers<'main'> => ({
  'queue.runway_get': () =>
    ok({
      time_zone: 'UTC',
      runs_alone_until: '2027-01-20T09:00:00.000Z',
      first_stop_at: '2027-01-16T09:00:00.000Z',
      first_stop: {
        product_id: mrfixId,
        stream: 'bluesky',
        name: 'MrFix Bluesky',
        at: '2027-01-16T09:00:00.000Z',
        why: 'standing_approval_ends',
        move: { words: 'Renew standing approval', operation: 'standing.renew', record: null },
      },
      products: [
        {
          product_id: mrfixId,
          key: 'mrfix',
          name: 'MrFix',
          runs_alone_until: '2027-01-20T09:00:00.000Z',
          first_stop_at: '2027-01-16T09:00:00.000Z',
          first_stop: null,
          streams: [],
        },
      ],
    }),
  'standing.list': () =>
    ok({
      items: [],
      next_cursor: null,
      counts: { proposed: 1, active: 2, paused: 0, ended: 0, declined: 0 },
      approver: { rule: 'any_member', members: [dana] },
      choices: null,
    }),
  'org.get': () =>
    ok({
      org_id: orgId,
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
  'product.list': () =>
    ok({
      items: [
        {
          id: mrfixId,
          key: 'mrfix',
          name: 'MrFix',
          type: 'business_platform',
          one_line: 'Reviews plan sets',
          state: 'planned',
          state_reason: null,
          state_changed_at: now,
          onboarding: null,
          paused: false,
          waits: { tasks: 0, approvals: 0, handoffs: 0, questions: 0, decisions: 0, total: 0 },
          created_at: '2026-12-01T00:00:00.000Z',
        },
      ],
      next_cursor: null,
    }),
  'settings.get': () =>
    ok({
      general: {
        time_zone: 'UTC',
        default_language: 'en',
        other_languages: [],
        reminder_times: [],
        lesson_review: 'review',
        share_lessons: false,
      },
      approver_rule: 'any_member',
      approval_expiry_days: 7,
      default_wait_hours: 24,
      backup_person: null,
      signin_from_vault: false,
      kept: [],
      level: { ceiling: 'read', own: null, subjects: [] },
      autonomy: [
        {
          row: 'research_and_drafts',
          what: 'Research, audits, plans, drafts',
          by_default: 'The platform does it',
          may_set: 'A person starts each run',
          is_floor: false,
          value: 'default',
          over_micros: null,
          account_ids: null,
          set_by: null,
          set_at: null,
        },
        {
          row: 'outbound_release',
          what: 'A public post, reply, or email',
          by_default: 'Waits for a person or standing approval',
          may_set: 'Cannot loosen',
          is_floor: true,
          value: 'default',
          over_micros: null,
          account_ids: null,
          set_by: null,
          set_at: null,
        },
      ],
      breakpoints: [
        {
          breakpoint: 'spend_over',
          does: 'Before a run whose budget exceeds the amount',
          takes_amount: true,
          is_on: false,
          amount_micros: null,
          set_by: null,
          set_at: null,
        },
      ],
      route_overrides: [],
    }),
  'decision.list': () =>
    ok({ items: [], next_cursor: null, waiting: 0, decided_by_default: 0, default_wait_hours: 24 }),
  'run.list': () =>
    ok({
      items: [],
      next_cursor: null,
      counts: {
        queued: 0,
        running: 0,
        waiting: 0,
        done: 0,
        failed: 0,
        stopped_budget: 0,
        stopped: 0,
      },
      total: { runs: 0, cost_micros: 0 },
    }),
  'agent.get': () =>
    ok({
      id: null,
      kind: 'supervisor',
      agent_type: 'supervisor',
      name: 'MrFix Supervisor',
      product: { id: mrfixId, key: 'mrfix', name: 'MrFix' },
      purpose: 'Plans work for MrFix.',
      started_by: [],
      reads: null,
      returns: [],
      never: [],
      limits: [],
      may_start: [],
      live: null,
      open_runs: [],
      type: {
        id: null,
        type: 'supervisor',
        name: 'Supervisor',
        is_own: false,
        purpose: null,
        permission_set: null,
        modes: [],
        operations: [],
        safety: {
          outside_text: 'no',
          private_data: 'no',
          outward_reach: 'no',
          kept_to_two_by: 'code',
        },
        budget: { budget_micros: 1_000_000, max_steps: 10, deadline_seconds: 120, unit: 'turn' },
        own: null,
        open_runs: 0,
        last_run_at: now,
      },
      model_tasks: [],
      instruction_layers: [],
      recent_runs: [],
    }),
  'budget.get': () =>
    ok({
      budgets: [
        {
          id: fixedId('budget', 'org_day'),
          subject: 'organization',
          subject_id: null,
          name: 'Organization daily',
          product_id: null,
          period: 'day',
          amount_micros: 20_000_000,
          spent_micros: 17_000_000,
          left_micros: 3_000_000,
          percent: 85,
          state: 'warned',
          period_starts_at: now,
          period_ends_at: now,
          pace_micros: 19_000_000,
          set_by: dana,
          set_at: now,
        },
      ],
      spent: { day_micros: 17_000_000, month_micros: 120_000_000 },
      by_product: [],
      days: [],
      run_defaults: [],
      plan_day_limit_micros: 50_000_000,
      reserve_percent: 10,
      time_zone: 'UTC',
      read_at: now,
    }),
  'budget.ledger': () =>
    ok({
      from: '2026-12-15',
      to: '2027-01-12',
      time_zone: 'UTC',
      rows: [
        {
          day: '2027-01-12',
          agent_type: 'drafter',
          agent_name: 'Drafter',
          product: { id: mrfixId, name: 'MrFix' },
          run_id: null,
          provider: 'anthropic',
          tier: 'balanced',
          calls: 12,
          input_tokens: 1000,
          cached_tokens: 0,
          output_tokens: 500,
          cost_micros: 4_500_000,
        },
      ],
      cut: false,
      total: { calls: 12, cost_micros: 4_500_000, input_tokens: 1000, output_tokens: 500 },
      today: { calls: 12, cost_micros: 4_500_000 },
      by_provider: [{ provider: 'anthropic', calls: 12, cost_micros: 4_500_000 }],
      by_tier: [{ tier: 'balanced', calls: 12, cost_micros: 4_500_000 }],
      read_at: now,
    }),
  'budget.quota_get': () =>
    ok({
      queues: {
        runs: { running: 1, queued: 0, places: 5, oldest_queued_at: null },
        waits: { for_a_person: 1, for_a_timer: 0 },
        browser_sessions: { held: 0, queued: 0 },
        outbound_mail: { queued: 0, sent_today: 0, cap_today: 20 },
        releases: { queued: 0, next_at: null },
        collectors: { queued: 0, today: 2, failed_today: 0 },
        answer_samples: {
          open: 0,
          next_round_at: null,
          next_round_answers: null,
          next_round_cost_micros: null,
        },
      },
      quotas: [
        {
          provider: 'anthropic',
          name: 'Anthropic',
          what: 'Calls per minute',
          unit: 'count',
          used: null,
          limit: null,
          resets_at: null,
          read_at: now,
          connection_id: null,
        },
      ],
      read_at: now,
    }),
  'gui.prefs_get': () => ok({ showing_level: 'checkpoints', mode: 'power', theme: 'day' }),
  ...extra,
});

conformsToList('Control', {
  params: {},
  answers: baseAnswers(),
});

describe('Control', () => {
  it('shows switches, autonomy floor, 80% budget warning, provider/tier ledger, and "Not reported" quota', async () => {
    await renderScreen('Control', { answers: baseAnswers() });
    expect((await page.findByRole('heading', { level: 1 })).textContent).toBe('Control');
    expect(await page.findByText('Floor (cannot loosen)')).not.toBeNull();
    expect(await page.findByText('Over 80%')).not.toBeNull();
    expect(await page.findByText('Not reported')).not.toBeNull();
    expect(await page.findByText('anthropic')).not.toBeNull();
    expect(await page.findByText('balanced')).not.toBeNull();
  });

  it('confirms org.outbound_pause DANGER before sending confirm: true', async () => {
    let calls = 0;
    const drawn = await renderScreen('Control', {
      answers: baseAnswers({
        'org.outbound_pause': (_input, meta) => {
          calls += 1;
          if (!meta.confirm) return needsConfirm('Holds all approved and standing-approval sends.');
          return ok({
            outbound: { is_on: true, changed_by: dana, changed_at: now },
            items_waiting: 3,
          });
        },
      }),
    });

    await drawn.user.click(await page.findByTestId('outbound-pause'));
    await waitFor(() => expect(calls).toBe(1));
    expect(drawn.api.callsOf('org.outbound_pause')[0]?.confirm).toBe(false);
    expect((await page.findByRole('alertdialog')).textContent).toContain('standing-approval');

    await drawn.user.click(page.getByTestId('confirm-yes'));
    await waitFor(() => expect(calls).toBe(2));
    expect(drawn.api.callsOf('org.outbound_pause')[1]?.confirm).toBe(true);
  });

  it('handles loading, refused, broken, and away states', async () => {
    const s = await renderScreen('Control', { answers: baseAnswers({ 'org.get': stuck }) });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Control');
    s.unmount();

    const r = await renderScreen('Control', {
      answers: baseAnswers({ 'org.get': () => refused('role', 'Needs an admin.') }),
    });
    expect((await page.findAllByText('Needs an admin.')).length).toBeGreaterThan(0);
    r.unmount();

    const b = await renderScreen('Control', { answers: baseAnswers({ 'org.get': broken }) });
    expect((await page.findAllByText(/Could not reach/i)).length).toBeGreaterThan(0);
    b.unmount();

    await renderScreen('Control', { answers: baseAnswers({ 'org.get': away }) });
    expect((await page.findAllByText(/Could not reach/i)).length).toBeGreaterThan(0);
  });
});
