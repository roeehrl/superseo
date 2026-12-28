import { browserSessionFullSchema, handoffSchema } from '@superseo/api-contract/ops/main/browser';
import { memberSchema } from '@superseo/api-contract/ops/main/member';
import type { DataOf } from '@superseo/screens/define';
import { type Answers, away, broken, fixedId, ok, refused, stuck } from '@superseo/screens/testing';
import { act, screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { record } from '../../daily/ApprovalDetail/sample.ts';
import { conformsToList, renderScreen } from '../../testing.generated.ts';
import { pad as productId, products } from '../PhoneToday/sample.ts';

type Session = DataOf<'main', 'browser.session_get'>;
type Handoff = NonNullable<Session['handoff']>;

const sessionId = fixedId('session', 'console');
const handoffId = fixedId('handoff', 'sms');
const memberId = fixedId('membership', 'omar');
const otherMemberId = fixedId('membership', 'nina');

const memberOmar = record(memberSchema, {
  membership_id: memberId,
  name: 'Omar',
  email: 'omar@codonic.dev',
  state: 'active',
});
const memberNina = record(memberSchema, {
  membership_id: otherMemberId,
  name: 'Nina',
  email: 'nina@codonic.dev',
  state: 'active',
});

const makeHandoff = (more: Partial<Handoff> = {}): Handoff =>
  record(handoffSchema, {
    id: handoffId,
    session_id: sessionId,
    reason: 'sms_code',
    detail: 'Google sent a code by SMS to your phone.',
    origin: 'https://accounts.google.com/signin',
    state: 'open',
    try_number: 1,
    tries_most: 3,
    opened_at: '2027-01-12T08:48:00.000Z',
    lapses_at: '2027-01-12T09:48:00.000Z',
    ...more,
  });

const makeSession = (more: Partial<Session> = {}): Session =>
  record(browserSessionFullSchema, {
    id: sessionId,
    kind: 'signed_in',
    state: 'handoff',
    product_id: productId,
    goal: 'Read Play Console numbers',
    place: 'runner',
    runner: { id: fixedId('runner', 'office'), label: 'Mac mini, office', offline_since: null },
    hands: 'nobody',
    actions: [
      {
        n: 1,
        at: '2027-01-12T08:45:00.000Z',
        by: 'agent',
        what: 'open',
        address: 'https://play.google.com/console',
        outcome: 'done',
        reason: null,
        cost_micros: 0,
        frame: null,
        text: null,
      },
      {
        n: 2,
        at: '2027-01-12T08:48:00.000Z',
        by: 'broker',
        what: 'handoff',
        address: 'https://accounts.google.com/signin',
        outcome: 'blocked',
        reason: 'SMS code required',
        cost_micros: 0,
        frame: null,
        text: null,
      },
    ],
    handoff: makeHandoff(),
    ...more,
  });

const answers: Answers<'main'> = {
  'product.list': ok(products),
  'browser.session_get': ok(makeSession()),
  'member.list': ok({ items: [memberOmar, memberNina], next_cursor: null, invitations: [] }),
  'browser.handoff_take': ok({ ...makeHandoff({ state: 'taken' }), asks_whether_sent: false }),
  'browser.handoff_return': ok({ ...makeHandoff({ state: 'returned' }), asks_whether_sent: false }),
  'browser.handoff_assign': ok({
    ...makeHandoff({ assigned_to: { id: memberId, name: 'Omar', via: null } }),
    asks_whether_sent: false,
  }),
  'browser.session_close': ok(makeSession({ state: 'stopped', ends_as: 'stopped', handoff: null })),
};

const draw = (more: Answers<'main'> = {}, person: 'member' | 'viewer' = 'member') =>
  renderScreen('PhoneHandoff', {
    params: { session: sessionId },
    answers: { ...answers, ...more },
    person,
    onPhone: true,
  });

conformsToList('PhoneHandoff', { params: { session: sessionId }, answers });

describe('PhoneHandoff', () => {
  it('shows the hand-off reason, session steps, live view origin, and link to full view', async () => {
    await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      'accounts.google.com is asking for a sign-in code.',
    );
    expect(page.getByTestId('held-chip').textContent).toContain('12 min');
    expect(page.getByTestId('steps').textContent).toContain('Google sent a code by SMS');
    expect(page.getByTestId('live-view').textContent).toContain('accounts.google.com');
    expect(page.getByTestId('live-view').textContent).toContain('Origin checked');
    expect(page.queryByTestId('open-full-live')).toBeNull();
    expect(page.getByTestId('live-view').textContent).toContain('computer');
    // Code field stays hidden until taken.
    expect(page.queryByTestId('code-input')).toBeNull();
  });

  it('takes over the hand-off and shows the transient code field that clears on send', async () => {
    const drawn = await draw();
    await drawn.press('Take over');
    expect(drawn.api.callsOf('browser.handoff_take')).toMatchObject([{ input: { handoff_id: handoffId } }]);
    expect(page.getByTestId('action-done').textContent).toContain('You have the keyboard now.');

    // Re-draw in taken state so the code field appears.
    drawn.unmount();
    const taken = await draw({
      'browser.session_get': ok(makeSession({ hands: 'person', handoff: makeHandoff({ state: 'taken' }) })),
    });
    const input = page.getByTestId('code-input') as HTMLInputElement;
    expect(input.type).toBe('password');
    await taken.user.type(input, '482913');
    expect(input.value).toBe('482913');
    await taken.press('Send code');
    expect(input.value).toBe('');
    expect(page.getByTestId('code-cleared').textContent).toContain('Code cleared.');
    expect(taken.api.callsOf('browser.handoff_take')).toHaveLength(0);
  });

  it('hands back directly, or asks whether an action went out when asks_whether_sent is true', async () => {
    const drawn = await draw({
      'browser.session_get': ok(
        makeSession({
          hands: 'person',
          asks_whether_sent: false,
          handoff: makeHandoff({ state: 'taken' }),
        }),
      ),
    });
    await drawn.press('Hand back to the Operator');
    expect(drawn.api.callsOf('browser.handoff_return')).toMatchObject([{ input: { handoff_id: handoffId } }]);
    drawn.unmount();

    const asked = await draw({
      'browser.session_get': ok(
        makeSession({
          hands: 'person',
          asks_whether_sent: true,
          handoff: makeHandoff({ state: 'taken' }),
        }),
      ),
    });
    await asked.press('Hand back to the Operator');
    const dialog = within(page.getByTestId('return-dialog'));
    await asked.user.click(dialog.getByTestId('return-was-sent'));
    await asked.user.type(dialog.getByTestId('return-url'), 'https://example.com/post/1');
    await asked.user.click(dialog.getByTestId('return-confirm'));
    await asked.settle();
    expect(asked.api.callsOf('browser.handoff_return')).toMatchObject([
      {
        input: {
          handoff_id: handoffId,
          was_sent: true,
          url: 'https://example.com/post/1',
        },
      },
    ]);
    await act(async () => asked.platform.setOnline(false));
    await asked.settle();
    expect(page.getByTestId('hand-back').getAttribute('aria-disabled')).toBe('true');
    expect(page.getAllByText('No connection').length).toBeGreaterThan(0);
  });

  it('asks another member to take the hand-off via member.list and stops the session', async () => {
    const drawn = await draw();
    await drawn.press('Ask another member');
    expect(drawn.api.callsOf('member.list')).toMatchObject([
      { input: { include_removed: false, limit: 100 } },
    ]);
    const assignDialog = within(page.getByTestId('assign-dialog'));
    await drawn.user.selectOptions(assignDialog.getByLabelText('Member'), memberId);
    await drawn.user.click(assignDialog.getByTestId('assign-send'));
    await drawn.settle();
    expect(drawn.api.callsOf('browser.handoff_assign')).toMatchObject([
      { input: { handoff_id: handoffId, membership_id: memberId } },
    ]);

    await drawn.press('Stop the session');
    const stopDialog = within(page.getByTestId('stop-dialog'));
    await drawn.user.type(stopDialog.getByTestId('stop-note'), 'Will do it later');
    await drawn.user.click(stopDialog.getByTestId('stop-confirm'));
    await drawn.settle();
    expect(drawn.api.callsOf('browser.session_close')).toMatchObject([
      { input: { session_id: sessionId, note: 'Will do it later' } },
    ]);
  });

  it('handles empty and refused member.list inside AssignModal', async () => {
    const empty = await draw({
      'member.list': ok({ items: [], next_cursor: null, invitations: [] }),
    });
    await empty.press('Ask another member');
    expect(within(page.getByTestId('assign-dialog')).getByTestId('assign-empty')).not.toBeNull();
    expect(
      within(page.getByTestId('assign-dialog')).getByTestId('assign-send').getAttribute('aria-disabled'),
    ).toBe('true');
    empty.unmount();

    const denied = await draw({ 'member.list': refused('role', 'Cannot list members.') });
    await denied.press('Ask another member');
    expect(within(page.getByTestId('assign-dialog')).getByText('Cannot list members.')).not.toBeNull();
  });

  it('shows task title/goal, failed end state, cloud fallback, and clean timeline labels', async () => {
    const failed = await draw({
      'browser.session_get': ok(
        makeSession({
          state: 'failed',
          ends_as: 'stopped',
          end_reason: 'Site timed out',
          task: { id: fixedId('task', 'console'), title: 'Check Play Console vitals' },
          actions: [
            {
              n: 1,
              at: '2027-01-12T08:45:00.000Z',
              by: 'agent',
              what: 'open',
              address: 'https://play.google.com/console',
              outcome: 'failed',
              reason: null,
              cost_micros: 0,
              frame: null,
              text: null,
            },
          ],
          handoff: makeHandoff({ detail: '', state: 'returned' }),
        }),
      ),
    });
    expect(page.getByTestId('session-task').textContent).toContain('Task: Check Play Console vitals');
    expect(page.getByTestId('session-ended').textContent).toContain('ended as failed');
    expect(page.getByTestId('steps').textContent).toContain('Session held for a person');
    expect(page.getByTestId('steps').textContent).not.toContain('Failed: ');
    failed.unmount();

    const cloud = await draw({
      'browser.session_get': ok(
        makeSession({
          place: 'cloud',
          runner: null,
          runner_offline_since: '2027-01-12T08:00:00.000Z',
          goal: 'Read console numbers in cloud',
        }),
      ),
    });
    expect(page.getByTestId('session-task').textContent).toContain('Goal: Read console numbers in cloud');
    expect(page.getByTestId('runner-cloud-fallback').textContent).toContain('running in the cloud');
    expect(page.queryByTestId('runner-offline')).toBeNull();
    cloud.unmount();

    // Even if session.hands is transiently 'person', code-card stays hidden unless handoff.state === 'taken'.
    const transient = await draw({
      'browser.session_get': ok(
        makeSession({
          hands: 'person',
          handoff: makeHandoff({ state: 'returned' }),
        }),
      ),
    });
    expect(page.queryByTestId('code-card')).toBeNull();
    transient.unmount();

    // Code clears immediately if runner goes offline while taken.
    const taken = await draw({
      'browser.session_get': ok(makeSession({ hands: 'person', handoff: makeHandoff({ state: 'taken' }) })),
    });
    const input = page.getByTestId('code-input') as HTMLInputElement;
    await taken.user.type(input, '991122');
    expect(input.value).toBe('991122');
    taken.api.answer({
      'browser.session_get': ok(
        makeSession({
          hands: 'person',
          runner: {
            id: fixedId('runner', 'office'),
            label: 'Mac mini, office',
            offline_since: '2027-01-12T08:59:00.000Z',
          },
          handoff: makeHandoff({ state: 'taken' }),
        }),
      ),
    });
    await taken.event('session.updated');
    expect(page.queryByTestId('code-card')).toBeNull();
  });

  it('explains lapsed, returned, cancelled, ended, and offline runner states', async () => {
    const lapsed = await draw({
      'browser.session_get': ok(
        makeSession({ handoff: makeHandoff({ state: 'lapsed', try_number: 3, tries_most: 3 }) }),
      ),
    });
    expect(page.getByTestId('handoff-lapsed').textContent).toContain('Would move faster with you');
    lapsed.unmount();

    const offline = await draw({
      'browser.session_get': ok(
        makeSession({
          runner: {
            id: fixedId('runner', 'office'),
            label: 'Mac mini',
            offline_since: '2027-01-12T08:00:00.000Z',
          },
        }),
      ),
    });
    expect(page.getByTestId('runner-offline').textContent).toContain('has not answered');
    expect(page.getByTestId('live-frame').textContent).toContain('cannot be reached');
    offline.unmount();

    await draw({
      'browser.session_get': ok(
        makeSession({
          state: 'finished',
          ends_as: 'finished',
          end_reason: 'Goal met',
          handoff: makeHandoff({ state: 'returned' }),
        }),
      ),
    });
    expect(page.getByTestId('session-ended').textContent).toContain('Goal met');
    expect(page.queryByTestId('live-view')).toBeNull();
  });

  it('handles loading, refused, broken, refresh failure, offline, and live events', async () => {
    const loading = await draw({ 'browser.session_get': stuck });
    expect(page.queryByTestId('live-view')).toBeNull();
    loading.api.answer({ 'browser.session_get': ok(makeSession()) });
    await loading.settle();
    expect(page.getByTestId('live-view')).not.toBeNull();
    loading.unmount();

    const denied = await draw({ 'browser.session_get': refused('not_found', 'Session not found.') });
    expect(page.getByText('Session not found.')).not.toBeNull();
    denied.unmount();

    const failed = await draw({ 'browser.session_get': broken });
    expect(page.getByRole('button', { name: 'Retry' })).not.toBeNull();
    failed.unmount();

    const live = await draw();
    live.api.answer({ 'browser.session_get': away });
    await live.event('handoff.taken');
    expect(page.getByTestId('not-refreshed').textContent).toContain('09:00');
    expect(page.getByTestId('live-view')).not.toBeNull();

    await act(async () => live.platform.setOnline(false));
    await live.settle();
    expect(page.getByTestId('take-over').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('ask-member').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('stop-session').getAttribute('aria-disabled')).toBe('true');

    live.api.answer({
      'browser.session_get': ok(makeSession({ handoff: makeHandoff({ state: 'returned' }) })),
    });
    await act(async () => live.platform.setOnline(true));
    await live.event('handoff.returned');
    expect(page.getByTestId('handoff-returned')).not.toBeNull();
  });
});
