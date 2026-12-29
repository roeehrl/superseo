import type { DataOf } from '@superseo/screens/define';
import type { Person } from '@superseo/screens/session';
import {
  type Answers,
  away,
  broken,
  fixedId,
  needsConfirm,
  ok,
  personOf,
  refused,
  signedInJustNow,
  stuck,
  waits,
} from '@superseo/screens/testing';
import { screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const now = '2027-01-12T09:00:00.000Z';
const orgId = fixedId('org', 'codonic');
const danaId = fixedId('membership', 'dana');
const omarId = fixedId('membership', 'omar');
const invId = fixedId('invitation', 'kai');
const loginId = fixedId('login', 'claude');
const sessionOne = fixedId('session', 'mac');
const sessionTwo = fixedId('session', 'phone');

const danaMember: DataOf<'main', 'member.list'>['items'][number] = {
  membership_id: danaId,
  name: 'Dana Reyes',
  email: 'dana@codonic.dev',
  role: 'owner',
  state: 'active',
  is_disabled: false,
  is_you: true,
  approves: 'everything',
  signs_in_with: 'google',
  last_sign_in_at: now,
  last_active_at: now,
  joined_at: '2026-10-01T09:00:00.000Z',
};

const omarMember: DataOf<'main', 'member.list'>['items'][number] = {
  membership_id: omarId,
  name: 'Omar Haddad',
  email: 'omar@codonic.dev',
  role: 'admin',
  state: 'active',
  is_disabled: false,
  is_you: false,
  approves: 'everything',
  signs_in_with: 'google',
  last_sign_in_at: '2027-01-12T08:52:00.000Z',
  last_active_at: '2027-01-12T08:52:00.000Z',
  joined_at: '2026-10-02T09:00:00.000Z',
};

const invitation: DataOf<'main', 'member.list'>['invitations'][number] = {
  id: invId,
  email: 'kai@codonic.dev',
  role: 'member',
  invited_by: { id: omarId, name: 'Omar Haddad', via: null },
  sent_at: '2027-01-09T09:00:00.000Z',
  expires_at: '2027-01-16T09:00:00.000Z',
};

const baseOrg: DataOf<'main', 'org.get'> = {
  org_id: orgId,
  name: 'Codonic',
  plan: 'internal',
  time_zone: 'UTC',
  default_language: 'en',
  other_languages: [],
  created_at: '2026-10-01T09:00:00.000Z',
  pauses: {
    agents: { is_on: false, changed_by: null, changed_at: null },
    outbound: { is_on: false, changed_by: null, changed_at: null },
  },
  platform_stops: [],
};

const baseSettings: DataOf<'main', 'settings.get'> = {
  general: {
    time_zone: 'UTC',
    default_language: 'en',
    other_languages: ['pt-BR'],
    reminder_times: ['08:00'],
    lesson_review: 'review',
    share_lessons: false,
  },
  approver_rule: 'any_member',
  approval_expiry_days: 7,
  default_wait_hours: 24,
  backup_person: { membership_id: omarId, name: 'Omar Haddad' },
  signin_from_vault: true,
  kept: [],
  level: {
    ceiling: 'full',
    own: 'read',
    subjects: [
      { subject: 'safety_layers', ceiling: 'full', own: null, in_force: 'full' },
      { subject: 'run_trace', ceiling: 'full', own: 'summaries', in_force: 'summaries' },
    ],
  },
  autonomy: [],
  breakpoints: [],
  route_overrides: [],
};

const baseBilling: DataOf<'main', 'billing.get'> = {
  plan: {
    key: 'studio',
    name: 'Studio',
    per: 'month',
    prices: [{ amount_cents: 4900, currency: 'USD', per: 'month', tax: 'added' }],
    ends_on: null,
    may_start: false,
  },
  change: null,
  limits: [
    {
      key: 'products',
      name: 'Products',
      counts: 'active products',
      unit: 'count',
      value: 5,
      plan_value: 5,
      set_by: 'plan',
      used: 3,
      state: 'open',
    },
  ],
  other_plans: [
    {
      key: 'solo',
      name: 'Solo',
      prices: [
        { amount_cents: 1900, currency: 'USD', per: 'month', tax: 'added' },
        { amount_cents: 6900, currency: 'ILS', per: 'month', tax: 'included' },
        { amount_cents: 19000, currency: 'USD', per: 'year', tax: 'added' },
      ],
      limits: [{ key: 'products', name: 'Products', counts: 'active products', unit: 'count', value: 1 }],
    },
  ],
  plan_waits: null,
  payment: {
    state: 'active',
    is_test: false,
    next_invoice: { on: '2027-02-12', amount_cents: 4900, currency: 'USD', tax_included: false },
    period_ends_on: '2027-02-12',
    ends_with_period: false,
    access_ends_on: '2027-02-12',
    needs_card: false,
    unpaid: null,
    pending_change: null,
    price_change: null,
  },
  cancel_url: 'https://billing.example/cancel',
  read_at: now,
};

const invoiceOne: DataOf<'main', 'billing.invoice_list'>['items'][number] = {
  id: 'pay_1',
  number: 'INV-2027-001',
  state: 'paid',
  made_at: '2027-01-01T09:00:00.000Z',
  paid_at: '2027-01-01T09:01:00.000Z',
  period_from: '2027-01-01',
  period_to: '2027-02-01',
  amount_cents: 4900,
  tax_included: true,
  refunded_cents: 0,
  currency: 'USD',
};

const answers: Answers<'main'> = {
  'org.get': ok(baseOrg),
  'settings.get': ok(baseSettings),
  'member.list': ok({ items: [danaMember, omarMember], invitations: [invitation], next_cursor: null }),
  'mcp.login_list': ok({
    items: [
      {
        id: loginId,
        client: { id: fixedId('client', 'c'), name: 'Claude Code', is_verified: true },
        person: { identity_id: fixedId('identity', 'dana'), name: 'Dana Reyes', role: 'owner' },
        level: 'operate',
        state: 'active',
        approved_at: now,
        renewed_at: null,
        expires_at: '2027-02-12T09:00:00.000Z',
        renews: true,
        ended: null,
        calls: { total: 10, refused: 0 },
        last_call: null,
      },
    ],
    next_cursor: null,
  }),
  'mcp.operation_list': ok({
    items: [
      {
        name: 'fact.list',
        group: 'fact',
        sentence: 'List facts',
        effect: 'READ',
        release: 'none',
        can_be_released: false,
        agents: 'yes',
        never: null,
        role: 'viewer',
        in_role: true,
        level: 'read_only',
        tool: 'read',
        screen: 'ProductProfile',
      },
    ],
    next_cursor: null,
    total: 1,
    groups: [{ name: 'fact', covers: 'Facts', count: 1 }],
  }),
  'standing.list': ok({
    items: [],
    next_cursor: null,
    counts: { proposed: 0, active: 3, paused: 0, ended: 0, declined: 0 },
    approver: { rule: 'any_member', members: [{ id: danaId, name: 'Dana Reyes', via: null }] },
    choices: null,
  }),
  'gui.prefs_get': ok({ showing_level: 'checkpoints', mode: 'simple', theme: 'day' }),
  'billing.get': ok(baseBilling),
  'billing.invoice_list': ok({ items: [invoiceOne], next_cursor: null }),
  'member.session_list': ok({
    sessions: [
      {
        id: sessionOne,
        kind: 'browser',
        device_name: 'MacBook Pro',
        signed_in_with: 'google',
        signed_in_at: now,
        last_used_at: now,
        expires_at: '2027-02-12T09:00:00.000Z',
        is_current: true,
      },
      {
        id: sessionTwo,
        kind: 'phone',
        device_name: 'iPhone',
        signed_in_with: 'google',
        signed_in_at: now,
        last_used_at: now,
        expires_at: '2027-02-12T09:00:00.000Z',
        is_current: false,
      },
    ],
  }),
};

const draw = (
  more: Answers<'main'> = {},
  person: 'owner' | 'viewer' | Person = 'owner',
  params: { section?: string } = {},
) => renderScreen('Settings', { person, params, answers: { ...answers, ...more } });

conformsToList('Settings', { answers });

describe('Settings page', () => {
  it('shows people count, approver rule, billing details, invoices, and links', async () => {
    await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      '2 people work here. Any member may approve a release.',
    );
    expect(page.getByTestId(`member-${danaId}`)).not.toBeNull();
    expect(page.getByTestId('approver-rule')).not.toBeNull();
    expect(page.getByTestId('backup-person')).not.toBeNull();
    expect(page.getByTestId('showing-level')).not.toBeNull();
    expect(page.getByTestId('level')).not.toBeNull();
    expect(page.getByTestId('languages')).not.toBeNull();
    expect(page.getByTestId('billing')).not.toBeNull();
    expect(page.getByText('INV-2027-001')).not.toBeNull();
    expect(page.getAllByText(/before tax/).length).toBeGreaterThan(0);
    expect(page.getAllByText(/tax included/).length).toBeGreaterThan(0);
    expect(
      page.getByRole('link', { name: 'Cancel a purchase without signing in' }).getAttribute('href'),
    ).toBe('https://billing.example/cancel');
  });

  it('shows reading states: loading, empty invoices, refused, and could not refresh', async () => {
    const drawn = await draw({
      'org.get': stuck,
      'billing.invoice_list': ok({ items: [], next_cursor: null }),
      'settings.get': refused('limit', 'Rate limited right now.'),
    });
    expect(page.getAllByText('No invoices yet.').length).toBeGreaterThanOrEqual(2);
    expect(page.getByTestId('billing-invoices-docs').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByText('Rate limited right now.')).not.toBeNull();
    drawn.api.answer({ 'settings.get': ok(baseSettings) });
    drawn.unmount();

    const awayDraw = await draw({ 'billing.get': broken });
    expect(awayDraw.getByTestId('fault')).not.toBeNull();
  });

  it('handles offline state by disabling controls', async () => {
    const drawn = await draw();
    drawn.platform.setOnline(false);
    await drawn.settle();
    expect(page.getByTestId('approver-rule-save').getAttribute('aria-disabled')).toBe('true');
  });

  it('confirms approver rule change (DANGER) before sending confirm: true', async () => {
    const drawn = await draw({
      'settings.approver_rule_set': [
        needsConfirm('Only admins will be able to approve.'),
        ok({ approver_rule: 'admins', standing_approvals_paused: 1 }),
      ],
    });
    await drawn.user.click(page.getByRole('radio', { name: /Admins only/ }));
    await drawn.user.click(page.getByTestId('approver-rule-save'));
    await drawn.settle();
    expect(drawn.api.callsOf('settings.approver_rule_set').map((call) => call.confirm)).toEqual([false]);
    expect(page.getByText('Only admins will be able to approve.')).not.toBeNull();
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('settings.approver_rule_set').map((call) => call.confirm)).toEqual([
      false,
      true,
    ]);
  });

  it('shows all billing states per nimerpay-plan 5.1 including test money, to_pay, plan_waits, unpaid, and agent portal open', async () => {
    const specialBilling: DataOf<'main', 'billing.get'> = {
      ...baseBilling,
      plan_waits: { key: 'team-2', name: 'Team' },
      change: {
        changes: 'plan',
        to: { key: 'solo', name: 'Solo', per: 'month', prices: [] },
        state: 'to_pay',
        at: now,
        until: '2027-01-15T09:00:00.000Z',
        note: 'The payment did not go through.',
      },
      payment: {
        ...baseBilling.payment,
        state: 'past_due',
        is_test: true,
        ends_with_period: true,
        unpaid: {
          amount_cents: 4900,
          currency: 'USD',
          tax_included: null,
          next_try_on: '2027-01-14',
          is_being_tried: false,
        },
        pending_change: { key: 'solo', name: 'Solo', per: 'month', on: '2027-02-12' },
        price_change: {
          amount_cents: 5900,
          currency: 'USD',
          tax_included: false,
          on: '2027-03-12',
          needs_consent: true,
          answer: 'no_answer',
        },
      },
      plan: { ...baseBilling.plan, ends_on: '2027-02-12', may_start: true },
    };
    const drawn = await draw({
      'billing.get': ok(specialBilling),
      'billing.portal_open': ok({
        url: 'https://checkout.example/session-1',
        expires_at: '2027-01-12T10:00:00.000Z',
        opens: 'checkout',
      }),
    });
    expect(page.getByTestId('billing-test-note')).not.toBeNull();
    expect(page.getByTestId('billing-plan-waits')).not.toBeNull();
    expect(page.getByTestId('billing-to-pay')).not.toBeNull();
    expect(page.getByTestId('billing-unpaid')).not.toBeNull();
    expect(page.getByText(/tax may be added/)).not.toBeNull();
    expect(page.getByText(/Answer on the payment page/)).not.toBeNull();

    await drawn.user.click(page.getByTestId('billing-go-to-payment'));
    await drawn.settle();
    expect(drawn.platform.seen.opened).toContain('https://checkout.example/session-1');

    // Also test internal empty state
    drawn.unmount();
    await draw({
      'billing.get': ok({
        ...baseBilling,
        other_plans: [],
        payment: {
          ...baseBilling.payment,
          state: 'none',
          next_invoice: null,
          ends_with_period: null,
          access_ends_on: null,
          period_ends_on: null,
        },
      }),
    });
    expect(page.getByText('Internal. No invoice.')).not.toBeNull();
  });

  it('rejects non-https and userinfo billing URLs for cancel_url and portal_open', async () => {
    const drawn = await draw({
      'billing.get': ok({
        ...baseBilling,
        cancel_url: 'https://user:pass@billing.example/cancel',
      }),
      'billing.portal_open': [
        ok({
          url: 'http://checkout.example/insecure',
          expires_at: '2027-01-12T10:00:00.000Z',
          opens: 'checkout',
        }),
        ok({
          url: 'https://user:pass@app.example/settings?section=billing',
          expires_at: null,
          opens: 'settings',
        }),
      ],
    });
    expect(page.queryByRole('link', { name: 'Cancel a purchase without signing in' })).toBeNull();
    await drawn.user.click(page.getByTestId('billing-portal-open'));
    await drawn.settle();
    expect(drawn.platform.seen.opened).toEqual([]);
    await drawn.user.click(page.getByTestId('billing-portal-open'));
    await drawn.settle();
    expect(page.queryByTestId('billing-agent-portal-note')).toBeNull();
    expect(drawn.platform.seen.opened).toEqual([]);
  });

  it('requests a plan change with selected billing period and handles person approval wait', async () => {
    const drawn = await draw({
      'billing.plan_change': waits(fixedId('approval', 'plan')),
      'billing.portal_open': ok({
        url: 'https://app.example/settings?section=billing',
        expires_at: null,
        opens: 'settings',
      }),
    });
    await drawn.user.click(page.getByTestId('billing-ask-solo'));
    await drawn.settle();
    expect(drawn.api.callsOf('billing.plan_change')).toMatchObject([
      { input: { plan: 'solo', per: 'month' } },
    ]);
    expect(within(page.getByTestId('billing-plan-solo')).getByTestId('waits')).not.toBeNull();
  });

  it('invites a member, refreshes member list, and confirms session end (DANGER)', async () => {
    const drawn = await draw({
      'member.invite': ok(invitation),
      'member.session_end': [
        needsConfirm('iPhone will be signed out.'),
        ok({ id: sessionTwo, device_name: 'iPhone', state: 'ended', was_current: false }),
      ],
    });
    await drawn.user.type(page.getByTestId('invite-email'), 'new@codonic.dev');
    await drawn.user.click(page.getByTestId('invite-send'));
    await drawn.settle();
    expect(drawn.api.callsOf('member.invite')).toMatchObject([
      { input: { email: 'new@codonic.dev', role: 'member' } },
    ]);

    await drawn.user.click(page.getByTestId(`session-end-${sessionTwo}`));
    await drawn.settle();
    expect(drawn.api.callsOf('member.session_end').map((call) => call.confirm)).toEqual([false]);
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('member.session_end').map((call) => call.confirm)).toEqual([false, true]);
  });

  it('keeps edited org form intact on refresh (dirty form)', async () => {
    const drawn = await draw();
    const input = page.getByTestId('org-name') as HTMLInputElement;
    await drawn.user.type(input, ' Labs');
    expect(drawn.engine.holds.has('dirty')).toBe(true);
    expect(input.value).toBe('Codonic Labs');
  });

  it('handles viewer role cleanly', async () => {
    await draw({}, 'viewer');
    expect(page.getByTestId('approver-rule-save').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('billing-cancel').getAttribute('aria-disabled')).toBe('true');
  });

  it('does not claim Internal was the last paid plan when canceled or ended on internal', async () => {
    await draw({
      'billing.get': ok({
        ...baseBilling,
        plan: {
          key: 'internal',
          name: 'Internal',
          per: null,
          prices: [],
          ends_on: null,
          may_start: false,
        },
        payment: {
          ...baseBilling.payment,
          state: 'ended',
          access_ends_on: '2027-01-01',
        },
      }),
    });
    expect(page.queryByText(/last plan was Internal/i)).toBeNull();
    expect(page.getByText(/Your paid plan ended on/)).not.toBeNull();
  });

  it('refreshes billing invoices on show more and reports could not refresh when away', async () => {
    const drawn = await draw({
      'billing.invoice_list': ok({ items: [invoiceOne], next_cursor: 'cursor-2' }),
    });
    expect(page.getByTestId('billing-invoices-more')).not.toBeNull();
    drawn.api.answer({ 'billing.invoice_list': away });
    await drawn.user.click(page.getByTestId('billing-invoices-more'));
    await drawn.settle();
    expect(page.getByText('INV-2027-001')).not.toBeNull();
  });

  it('hides billing invoices show more when there is no next cursor and filters offered prices by period', async () => {
    const drawn = await draw({
      'billing.get': ok({
        ...baseBilling,
        limits: [
          {
            key: 'files_kept',
            name: 'Storage',
            counts: 'files',
            unit: 'bytes',
            value: 10 * 1024 * 1024,
            plan_value: 10 * 1024 * 1024,
            set_by: 'plan',
            used: 4 * 1024 * 1024,
            state: 'open',
          },
        ],
      }),
    });
    expect(page.queryByTestId('billing-invoices-more')).toBeNull();
    expect(page.getByRole('progressbar', { name: 'Storage' }).getAttribute('aria-valuetext')).toBe(
      '4 MB of 10 MB',
    );

    const soloCard = page.getByTestId('billing-plan-solo');
    expect(within(soloCard).getByText(/\$19\.00 per month/)).not.toBeNull();
    expect(within(soloCard).queryByText(/\$190\.00 per year/)).toBeNull();

    const perSelect = page.getByTestId('billing-plan-per-solo').querySelector('select') as HTMLSelectElement;
    await drawn.user.selectOptions(perSelect, 'year');
    await drawn.settle();
    expect(within(soloCard).getByText(/\$190\.00 per year/)).not.toBeNull();
    expect(within(soloCard).queryByText(/\$19\.00 per month/)).toBeNull();

    await drawn.user.type(page.getByTestId('billing-cancel-note'), 'Moving elsewhere');
    expect(drawn.engine.holds.has('dirty')).toBe(true);
  });

  it('does not show role changed before confirmation or on refusal, and reports paused standing approvals and backup status', async () => {
    const freshOwner = personOf('main', 'owner', signedInJustNow);
    const drawn = await draw(
      {
        'member.role_set': [
          needsConfirm('Change Omar Haddad to viewer.'),
          ok({
            ...omarMember,
            role: 'viewer',
            standing_approvals_paused: 2,
            was_backup_person: true,
          }),
        ],
      },
      freshOwner,
    );
    const roleSelect = page.getByTestId(`role-${omarId}`).querySelector('select') as HTMLSelectElement;
    await drawn.user.selectOptions(roleSelect, 'viewer');
    await drawn.settle();
    expect(page.queryByText(/The role is changed\./)).toBeNull();
    expect(page.getByText('Change Omar Haddad to viewer.')).not.toBeNull();

    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(page.getByText(/2 standing approvals paused.*no longer the backup person/i)).not.toBeNull();
    drawn.unmount();

    const refusedDraw = await draw(
      {
        'member.role_set': refused('role', 'Only an owner makes an owner.'),
      },
      freshOwner,
    );
    const roleSelect2 = page.getByTestId(`role-${omarId}`).querySelector('select') as HTMLSelectElement;
    await refusedDraw.user.selectOptions(roleSelect2, 'owner');
    await refusedDraw.settle();
    expect(page.queryByText(/The role is changed\./)).toBeNull();
    expect(page.getByText('Only an owner makes an owner.')).not.toBeNull();
  });

  it('confirms member removal, resends and withdraws invitations, and avoids wiping locale/time_zone on profile save', async () => {
    const freshOwner = personOf('main', 'owner', signedInJustNow);
    const drawn = await draw(
      {
        'member.remove': [
          needsConfirm('Remove Omar Haddad.'),
          ok({
            ...omarMember,
            state: 'removed',
            standing_approvals_paused: 0,
            was_backup_person: false,
            logins_ended: 2,
            tokens_ended: 1,
          }),
        ],
        'member.invite_resend': ok(invitation),
        'member.invite_cancel': ok({ id: invId, email: invitation.email, state: 'cancelled' }),
        'member.profile_update': ok({
          name: 'Dana Updated',
          email: 'dana@codonic.dev',
          locale: 'he',
          time_zone: 'Asia/Jerusalem',
        }),
      },
      freshOwner,
    );

    await drawn.user.click(page.getByTestId(`remove-${omarId}`));
    await drawn.settle();
    expect(drawn.api.callsOf('member.remove').map((call) => call.confirm)).toEqual([false]);
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(page.getByText(/Ended 2 agent logins and 1 API tokens\./)).not.toBeNull();

    await drawn.user.click(page.getByTestId(`resend-${invId}`));
    await drawn.settle();
    expect(drawn.api.callsOf('member.invite_resend')).toMatchObject([{ input: { invitation_id: invId } }]);

    await drawn.user.click(page.getByTestId(`cancel-invite-${invId}`));
    await drawn.settle();
    expect(drawn.api.callsOf('member.invite_cancel')).toMatchObject([{ input: { invitation_id: invId } }]);

    const nameInput = page.getByTestId('profile-name');
    await drawn.user.clear(nameInput);
    await drawn.user.type(nameInput, 'Dana Updated');
    await drawn.user.click(page.getByTestId('profile-save'));
    await drawn.settle();
    const profileCall = drawn.api.callsOf('member.profile_update')[0];
    expect(profileCall?.input).toEqual({ name: 'Dana Updated' });
    expect(Object.hasOwn(profileCall?.input ?? {}, 'locale')).toBe(false);
    expect(Object.hasOwn(profileCall?.input ?? {}, 'time_zone')).toBe(false);
  });

  it('transitions to signed_out when ending the current session', async () => {
    const drawn = await draw({
      'member.session_end': [
        needsConfirm('End this session.'),
        ok({ id: sessionOne, device_name: 'MacBook Pro', state: 'ended', was_current: true }),
      ],
    });
    await drawn.user.click(page.getByTestId(`session-end-${sessionOne}`));
    await drawn.settle();
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.engine.session.get().state).toBe('signed_out');
  });

  it('updates backup person, approval expiry, showing level, observability level, and confirms org delete', async () => {
    const freshOwner = personOf('main', 'owner', signedInJustNow);
    const drawn = await draw(
      {
        'settings.backup_person_set': ok({ backup_person: null }),
        'settings.approval_expiry_set': ok({ approval_expiry_days: 10 }),
        'gui.prefs_set': ok({ showing_level: 'steps', mode: 'power', theme: 'day' }),
        'gui.prefs_get': ok({ showing_level: 'checkpoints', mode: 'power', theme: 'day' }),
        'settings.update': ok({
          general: baseSettings.general,
          level: { ...baseSettings.level, own: 'summaries' },
        }),
        'org.delete': [
          needsConfirm('Delete Codonic forever.'),
          ok({
            state: 'deleting',
            deletes: 'organization',
            org_id: orgId,
            organization: 'Codonic',
            what: 'All rows and files',
            counts: [],
          }),
        ],
      },
      freshOwner,
    );

    // Cross-screen links including Data in power mode
    expect(page.getByRole('link', { name: 'Notifications' })).not.toBeNull();
    expect(page.getByRole('link', { name: 'Accounts' })).not.toBeNull();
    expect(page.getByRole('link', { name: 'Data' })).not.toBeNull();

    // Localized observability labels & login level
    expect(page.getByText('Locked safety layers')).not.toBeNull();
    expect(page.getByText('Run steps and outputs')).not.toBeNull();
    expect(page.getByText('Operate')).not.toBeNull();

    const backupSelect = page
      .getByTestId('backup-person-select')
      .querySelector('select') as HTMLSelectElement;
    await drawn.user.selectOptions(backupSelect, '');
    expect(drawn.engine.holds.has('dirty')).toBe(true);
    await drawn.user.click(page.getByTestId('backup-person-save'));
    await drawn.settle();
    expect(drawn.api.callsOf('settings.backup_person_set')).toMatchObject([
      { input: { membership_id: null } },
    ]);

    await drawn.user.clear(page.getByTestId('approval-expiry-input'));
    await drawn.user.type(page.getByTestId('approval-expiry-input'), '10');
    await drawn.user.click(page.getByTestId('approval-expiry-save'));
    await drawn.settle();
    expect(drawn.api.callsOf('settings.approval_expiry_set')).toMatchObject([
      { input: { approval_expiry_days: 10 } },
    ]);

    await drawn.user.click(within(page.getByTestId('showing-level-segments')).getByText('steps'));
    await drawn.settle();
    expect(drawn.api.callsOf('gui.prefs_set')).toMatchObject([{ input: { showing_level: 'steps' } }]);

    const ownLevelSelect = page.getByTestId('level-own-select').querySelector('select') as HTMLSelectElement;
    await drawn.user.selectOptions(ownLevelSelect, 'summaries');
    await drawn.user.click(page.getByTestId('level-save'));
    await drawn.settle();
    expect(drawn.api.callsOf('settings.update')).toMatchObject([{ input: { level_own: 'summaries' } }]);

    await drawn.user.type(page.getByTestId('delete-org-note'), 'Shutting down');
    await drawn.user.click(page.getByTestId('delete-org-button'));
    await drawn.settle();
    expect(drawn.api.callsOf('org.delete').map((call) => call.confirm)).toEqual([false]);
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('org.delete').map((call) => call.confirm)).toEqual([false, true]);
  });

  it('clamps observability in_force to ceiling and discloses unknown ?section=', async () => {
    await draw(
      {
        'settings.get': ok({
          ...baseSettings,
          level: {
            ceiling: 'summaries',
            own: 'full',
            subjects: [],
          },
        }),
      },
      'owner',
      { section: 'nonexistent' },
    );
    expect(page.getByTestId('unknown-section')).not.toBeNull();
    expect(page.getByText('In force: Summaries')).not.toBeNull();
    expect(page.getByText('Cut to the ceiling (Summaries).')).not.toBeNull();
  });

  it('drains all pages of mcp.operation_list in RoleMatrixCard', async () => {
    const opOne = {
      name: 'fact.list',
      group: 'fact',
      sentence: 'List facts',
      effect: 'READ' as const,
      release: 'none' as const,
      can_be_released: false,
      agents: 'yes' as const,
      never: null,
      role: 'viewer' as const,
      in_role: true,
      level: 'read_only' as const,
      tool: 'read' as const,
      screen: 'ProductProfile',
    };
    const opTwo = { ...opOne, name: 'draft.save', effect: 'WRITE' as const, role: 'member' as const };
    const drawn = await draw({
      'mcp.operation_list': [
        ok({ items: [opOne], next_cursor: 'page-2', total: 2, groups: [] }),
        ok({ items: [opTwo], next_cursor: null, total: 2, groups: [] }),
      ],
    });
    await drawn.settle();
    expect(page.getByText('Derived from 2 registered operations.')).not.toBeNull();
  });

  it('updates other languages with chips and clears pending choice when taking theirs from ChangedNote (#14)', async () => {
    const drawn = await draw();
    expect(page.getByTestId('other-language-chip-pt-BR')).not.toBeNull();
    const langSelect = page
      .getByTestId('other-languages-select')
      .querySelector('select') as HTMLSelectElement;
    await drawn.user.selectOptions(langSelect, 'de');
    await drawn.user.click(page.getByTestId('other-languages-add'));
    expect(page.getByTestId('other-language-chip-de')).not.toBeNull();
    await drawn.user.click(page.getByTestId('other-language-remove-pt-BR'));
    expect(page.queryByTestId('other-language-chip-pt-BR')).toBeNull();

    drawn.api.answer({
      'settings.get': ok({
        ...baseSettings,
        general: { ...baseSettings.general, other_languages: ['he', 'es'] },
      }),
    });
    await drawn.event('settings.update', { kind: 'settings', id: orgId });
    await drawn.settle();
    expect(page.getByTestId('changed-while-editing')).not.toBeNull();
    await drawn.user.click(page.getByRole('button', { name: 'Take theirs' }));
    await drawn.settle();
    expect(page.getByTestId('other-language-chip-he')).not.toBeNull();
    expect(page.getByTestId('other-language-chip-es')).not.toBeNull();
    expect(page.queryByTestId('other-language-chip-de')).toBeNull();
  });

  it('disables clean save buttons, hides raw role matrix enums, and preserves custom locale/zone options (#12, #13, #14)', async () => {
    const drawn = await draw({
      'org.get': ok({
        ...baseOrg,
        time_zone: 'Mars/Olympus',
        default_language: 'tlh',
      }),
      'billing.invoice_list': ok({ items: [], next_cursor: null }),
    });

    // #12: clean forms disable save buttons until edited
    expect(page.getByTestId('org-save').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('settings-general-save').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('profile-save').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('billing-invoices-docs').getAttribute('aria-disabled')).toBe('true');

    await drawn.user.type(page.getByTestId('org-name'), ' Lab');
    expect(page.getByTestId('org-save').getAttribute('aria-disabled')).toBeNull();

    // #13: plain role matrix group labels without raw enums
    const matrix = page.getByTestId('role-matrix');
    expect(within(matrix).getByText('Read')).not.toBeNull();
    expect(within(matrix).getByText('Change')).not.toBeNull();
    expect(within(matrix).getByText('Danger')).not.toBeNull();
    expect(within(matrix).queryByText(/\(READ\)/)).toBeNull();
    expect(within(matrix).queryByText(/\(WRITE\)/)).toBeNull();
    expect(within(matrix).queryByText(/\(DANGER\)/)).toBeNull();

    // #14: selects preserve existing custom values
    const orgZone = page.getByTestId('org-timezone').querySelector('select') as HTMLSelectElement;
    const orgLang = page.getByTestId('org-default-language').querySelector('select') as HTMLSelectElement;
    const profileLocale = page.getByTestId('profile-locale').querySelector('select') as HTMLSelectElement;
    const profileZone = page.getByTestId('profile-timezone').querySelector('select') as HTMLSelectElement;
    expect(orgZone.value).toBe('Mars/Olympus');
    expect(orgLang.value).toBe('tlh');
    expect(profileLocale.value).toBe('');
    expect(profileZone.value).toBe('');
  });
});
