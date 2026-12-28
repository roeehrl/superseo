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
} from '@superseo/screens/testing';
import { act, screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';
import type { CustomerList, StaffList, ViewAsList, ViewAsSession } from './parts/support.ts';

const codonic = fixedId('organization', 'codonic');
const sessionOpen = fixedId('support', 'open');
const sessionPast = fixedId('support', 'past');
const ada = fixedId('identity', 'ada');
const sam = fixedId('identity', 'sam');

const makeSession = (id: string, more: Partial<ViewAsSession> = {}): ViewAsSession => ({
  id,
  by: { identity_id: ada, name: 'Ada Berg' },
  organization: { id: codonic, name: 'Codonic' },
  reads_as: { role: 'member', member: { membership_id: sam, name: 'Lin Wei' } },
  reason: 'Checking what a Member sees on Approvals after policy update.',
  is_open: false,
  started_at: '2027-01-12T08:30:00.000Z',
  ends_at: '2027-01-12T09:00:00.000Z',
  how_ended: 'by_hand',
  duration_seconds: 695,
  writing: null,
  writes: { made: 0, refused: 0 },
  screens: [{ screen: 'Approvals', at: '2027-01-12T08:31:00.000Z' }],
  customer_sees: {
    id: fixedId('access', 'one'),
    at: '2027-01-12T08:30:00.000Z',
    name: 'Ada Berg',
    reason: 'Checking what a Member sees on Approvals after policy update.',
  },
  ...more,
});

const openRow = makeSession(sessionOpen, {
  is_open: true,
  how_ended: null,
  ends_at: '2027-01-12T09:30:00.000Z',
});
const pastRow = makeSession(sessionPast, {
  writing: { enabled_at: '2027-01-11T10:05:00.000Z', reason: 'Fixing a stuck switch after confirmation.' },
  writes: { made: 1, refused: 0 },
});

const listOf = (items: ViewAsSession[], open: ViewAsSession[] = []) =>
  ok({
    items,
    next_cursor: null,
    open,
    counts: {
      all: items.length,
      read_only: items.filter((s) => s.writing === null).length,
      with_writes: items.filter((s) => s.writing !== null).length,
    },
  } satisfies ViewAsList);

const customers: CustomerList = {
  items: [
    {
      id: codonic,
      name: 'Codonic',
      state: 'active',
      plan: { key: 'internal', name: 'Internal' },
      created_at: '2026-10-01T00:00:00.000Z',
      people: { count: 4, first: [] },
      products: { count: 3, limit: null },
      model_spend_today: { spent_micros: 120_000, budget_micros: null, limit_micros: null },
      ceiling: 'full',
      runners: { enrolled: 1, online: 1 },
      health: { state: 'ok', signs: [] },
      runs_alone_until: null,
      requests_waiting: 0,
    },
  ],
  next_cursor: null,
  totals: { organizations: 1, suspended: 0, owner_invitations: 0 },
  read_at: '2027-01-12T09:00:00.000Z',
};

const staff: StaffList = {
  items: [
    {
      id: fixedId('staff', 'ada'),
      identity_id: ada,
      name: 'Ada Berg',
      email: 'ada@codonic.dev',
      role: 'owner',
      scope: null,
      state: 'active',
      is_you: true,
      last_sign_in_at: '2027-01-12T08:00:00.000Z',
      invited_by: null,
      invited_at: '2026-09-01T00:00:00.000Z',
      joined_at: '2026-09-01T00:00:00.000Z',
      removed_at: null,
    },
  ],
  next_cursor: null,
  roles: [{ role: 'owner', may: 'Everything', active: 1, invited: 0 }],
};

const answers: Answers<'admin'> = {
  'support.view_as_list': listOf([openRow, pastRow], [openRow]),
  'customer.list': ok(customers),
  'staff.list': ok(staff),
};

const draw = (
  more: Answers<'admin'> = {},
  options: Omit<NonNullable<Parameters<typeof renderScreen<'AdminSupport'>>[1]>, 'answers'> = {},
) => renderScreen('AdminSupport', { ...options, answers: { ...answers, ...more } });

conformsToList('AdminSupport', { params: { filter: 'all' }, answers });

describe('AdminSupport', () => {
  it('shows open session banner, history, team, and rules', async () => {
    await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('One support session is open.');
    expect(page.getByTestId('rules')).not.toBeNull();
    expect(page.getByTestId(`session-${sessionOpen}`)).not.toBeNull();
    expect(page.getAllByText('Ada Berg').length).toBeGreaterThan(0);
  });

  it('handles loading, empty, refused, broken, and offline states', async () => {
    const loading = await draw({ 'support.view_as_list': stuck });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Support');
    loading.unmount();

    const empty = await draw({ 'support.view_as_list': listOf([], []) });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('No support session is open.');
    expect(page.getByText('No support session has been recorded yet.')).not.toBeNull();
    empty.unmount();

    const ref = await draw({ 'support.view_as_list': refused('scope', 'Not in your scope.') });
    expect(page.getByText('Not in your scope.')).not.toBeNull();
    ref.unmount();

    const fail = await draw({ 'support.view_as_list': broken });
    expect(page.getByRole('button', { name: 'Retry' })).not.toBeNull();
    fail.unmount();

    const offline = await draw({
      'support.view_as_list': listOf([pastRow], []),
      'support.view_as_start': [needsConfirm('Start session for Codonic'), ok(openRow)],
    });
    await act(async () => offline.platform.setOnline(false));
    await offline.settle();
    expect(page.getByTestId('start-submit').getAttribute('aria-disabled')).toBe('true');
  });

  it('keeps last reading on refresh failure', async () => {
    const drawn = await draw({
      'support.view_as_list': listOf([openRow], [openRow]),
      'support.view_as_end': ok({ ...openRow, is_open: false, how_ended: 'by_hand' }),
    });
    drawn.api.answer({ 'support.view_as_list': away });
    await drawn.press('End now');
    expect(page.getByTestId('not-refreshed')).not.toBeNull();
    expect(page.getByTestId(`session-${sessionOpen}`)).not.toBeNull();
  });

  it('requires DANGER confirm before starting a support session', async () => {
    const drawn = await draw(
      {
        'support.view_as_list': listOf([pastRow], []),
        'support.view_as_start': [needsConfirm('Start read-only session for Codonic.'), ok(openRow)],
      },
      { person: personOf('admin', 'owner', signedInJustNow) },
    );
    const reason = 'Verifying viewer permissions after the latest policy update.';
    const select = page.getByTestId('start-org').querySelector('select');
    if (select === null) throw new Error('Missing start-org select');
    await drawn.user.selectOptions(select, codonic);
    await drawn.user.type(page.getByTestId('start-reason'), reason);
    expect(drawn.engine.holds.has('dirty')).toBe(true);
    await drawn.press('Sign in again and start');
    expect(drawn.api.callsOf('support.view_as_start').map((c) => c.confirm)).toEqual([false]);
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('support.view_as_start')).toMatchObject([
      { confirm: false },
      { confirm: true, input: { org_id: codonic, reason } },
    ]);
  });

  it('enables writes with a separate reason and ends the session', async () => {
    const drawn = await draw({
      'support.view_as_write_enable': ok({
        ...openRow,
        writing: {
          enabled_at: '2027-01-12T09:00:00.000Z',
          reason: 'Need to toggle one switch per customer ticket.',
        },
      }),
      'support.view_as_end': ok({ ...openRow, is_open: false, how_ended: 'by_hand' }),
    });
    await drawn.user.type(page.getByTestId('write-reason'), 'Need to toggle one switch per customer ticket.');
    await drawn.press('Allow writing');
    expect(drawn.api.callsOf('support.view_as_write_enable')).toMatchObject([
      {
        input: {
          org_id: codonic,
          session_id: sessionOpen,
          reason: 'Need to toggle one switch per customer ticket.',
        },
      },
    ]);
    await drawn.press('End now');
    expect(drawn.api.callsOf('support.view_as_end')).toMatchObject([
      { input: { org_id: codonic, session_id: sessionOpen } },
    ]);
  });

  it('blocks admin from owner-only controls', async () => {
    await draw({}, { person: 'admin' });
    expect(page.getByTestId('end-session').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('start-submit').getAttribute('aria-disabled')).toBe('true');
    expect(page.getAllByText(/^Needs /).length).toBeGreaterThan(0);
  });

  it('accepts 3-char reasons and rejects 2-char reasons', async () => {
    const drawn = await draw(
      {
        'support.view_as_list': listOf([openRow], [openRow]),
        'support.view_as_write_enable': ok({
          ...openRow,
          writing: { enabled_at: '2027-01-12T09:00:00.000Z', reason: 'Fix' },
        }),
      },
      { person: personOf('admin', 'owner', signedInJustNow) },
    );
    await drawn.user.type(page.getByTestId('write-reason'), 'No');
    expect(page.getByTestId('allow-writing').getAttribute('aria-disabled')).toBe('true');
    await drawn.user.type(page.getByTestId('write-reason'), 'x');
    expect(page.getByTestId('allow-writing').getAttribute('aria-disabled')).toBeNull();
    await drawn.press('Allow writing');
    expect(drawn.api.callsOf('support.view_as_write_enable')).toMatchObject([
      { input: { org_id: codonic, session_id: sessionOpen, reason: 'Nox' } },
    ]);
    drawn.unmount();

    const startDrawn = await draw(
      { 'support.view_as_list': listOf([pastRow], []) },
      { person: personOf('admin', 'owner', signedInJustNow) },
    );
    const select = page.getByTestId('start-org').querySelector('select');
    if (select === null) throw new Error('Missing start-org select');
    await startDrawn.user.selectOptions(select, codonic);
    await startDrawn.user.type(page.getByTestId('start-reason'), 'Hi');
    expect(page.getByTestId('start-submit').getAttribute('aria-disabled')).toBe('true');
    await startDrawn.user.type(page.getByTestId('start-reason'), '!');
    expect(page.getByTestId('start-submit').getAttribute('aria-disabled')).toBeNull();
  });

  it('shows customer.list loading, refused, and failed states in StartSessionCard', async () => {
    const loading = await draw({
      'support.view_as_list': listOf([pastRow], []),
      'customer.list': stuck,
    });
    expect(page.getByTestId('start-org').textContent).toContain('Loading organizations');
    loading.unmount();

    const ref = await draw({
      'support.view_as_list': listOf([pastRow], []),
      'customer.list': refused('scope', 'Orgs forbidden.'),
    });
    expect(page.getByTestId('start-orgs-refused').textContent).toContain('Orgs forbidden.');
    ref.unmount();

    const failed = await draw({
      'support.view_as_list': listOf([pastRow], []),
      'customer.list': broken,
    });
    expect(page.getByTestId('start-orgs-failed')).not.toBeNull();
    expect(page.getByTestId('start-orgs-retry')).not.toBeNull();
    failed.unmount();
  });

  it('avoids duplicate open-session anchors in SessionDrawer and handles past drawer', async () => {
    const drawn = await draw({}, { params: { session: sessionOpen } });
    expect(page.getByTestId('session-drawer')).not.toBeNull();
    expect(page.getAllByTestId(`open-session-${sessionOpen}`)).toHaveLength(1);
    expect(page.getAllByTestId('end-session')).toHaveLength(1);
    expect(page.getByTestId('drawer-open-note')).not.toBeNull();
    drawn.unmount();

    await draw({}, { params: { session: sessionPast } });
    expect(page.getByTestId('session-drawer')).not.toBeNull();
    expect(within(page.getByTestId('session-drawer')).getByText('Approvals')).not.toBeNull();
  });

  it('shows remaining time or expired state on OpenSessionCard and switches filters', async () => {
    const live = await draw();
    expect(page.getByTestId(`open-session-${sessionOpen}`).textContent).toMatch(/Ends in|Time ran out/);
    await live.user.click(page.getByTestId('filter-with_writes'));
    await live.settle();
    expect(
      live.api
        .callsOf('support.view_as_list')
        .some((c) => (c.input as { filter?: string }).filter === 'with_writes'),
    ).toBe(true);
    live.unmount();

    const expired = makeSession(sessionOpen, {
      is_open: true,
      how_ended: null,
      ends_at: '2020-01-01T00:00:00.000Z',
    });
    await draw({ 'support.view_as_list': listOf([expired], [expired]) });
    expect(page.getByTestId(`open-session-${sessionOpen}`).textContent).toContain('Time ran out');
  });
});
