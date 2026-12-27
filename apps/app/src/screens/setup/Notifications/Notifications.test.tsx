import type { DataOf } from '@superseo/screens/define';
import { type Answers, away, broken, fixedId, ok, refused, stuck } from '@superseo/screens/testing';
import { screen as page } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const now = '2027-01-12T09:00:00.000Z';
const deviceId = fixedId('device', 'iphone');
const noticeId = fixedId('notification', 'handoff');
const deliveryId = fixedId('delivery', 'one');
const omarId = fixedId('membership', 'omar');

const noticeRow: DataOf<'main', 'notification.list'>['items'][number] = {
  id: noticeId,
  event: 'handoff.opened',
  urgency: 'stop',
  state: 'sent',
  product: null,
  record: { kind: 'handoffs', id: fixedId('handoff', 'one'), state: 'open', is_gone: false },
  opens: { screen: 'BrowserSession', params: {}, path: '/browser/1' },
  text: {
    subject: 'Play Console waits for a code',
    line: 'A browser session met an SMS code.',
    why: 'A person must read the code.',
    if_nobody_acts: 'The session closes after 60 minutes.',
    action: 'Open session',
  },
  at: now,
  ends_at: '2027-01-12T10:00:00.000Z',
  is_new: true,
  opened_at: null,
  belongs_to: null,
  nudged: { count: 1, next_at: '2027-01-12T09:20:00.000Z' },
  also_told: { backup_person_at: null, owners_at: null },
  left: null,
  acted: null,
  closed: null,
  can_leave: true,
  why_not_leave: null,
};

const answers: Answers<'main'> = {
  'notification.rule_list': ok({
    urgencies: [
      {
        urgency: 'stop',
        chip: 'Stop',
        when: 'Work has stopped, or will within 24 hours',
        sends: { in_app: 'at_once', push: 'at_once', email: 'at_once' },
        held_by_quiet_hours: false,
        can_be_left: true,
      },
      {
        urgency: 'needs_you',
        chip: 'Needs you',
        when: 'Your yes is asked',
        sends: {
          in_app: 'at_once',
          push: 'at_once_outside_quiet_hours',
          email: 'at_once_if_ends_within_window',
        },
        held_by_quiet_hours: true,
        can_be_left: true,
      },
      {
        urgency: 'fyi',
        chip: 'For your information',
        when: 'Nothing waits on you',
        sends: { in_app: 'at_once', push: 'never', email: 'in_digest' },
        held_by_quiet_hours: false,
        can_be_left: false,
      },
    ],
    rules: [
      {
        event: 'handoff.opened',
        urgency: 'stop',
        channels: ['in_app', 'push', 'email'],
        when: 'SMS code, CAPTCHA or passkey',
        nudges: { after_minutes: [5, 20], every_minutes: null, before_end_minutes: null },
        reaches: 'record_owner',
        backup_person_after_minutes: 240,
        owners_after_minutes: 1440,
      },
    ],
  }),
  'notification.pref_get': ok({
    switches: [
      {
        event: 'handoff.opened',
        urgency: 'stop',
        channels: {
          push: { is_on: true, by_default: true, sends: 'at_once', is_locked: false, why_locked: null },
          email: {
            is_on: true,
            by_default: true,
            sends: 'at_once',
            is_locked: true,
            why_locked: 'Last active channel for Stop',
          },
          in_app: {
            is_on: true,
            by_default: true,
            sends: 'at_once',
            is_locked: true,
            why_locked: 'Always on',
          },
        },
        last_sent_at: now,
        last_7_days: 2,
      },
    ],
    push_devices: 1,
  }),
  'notification.schedule_get': ok({
    quiet_hours: { from: '22:00', until: '07:00' },
    time_zone: 'UTC',
    time_zone_is_own: false,
    digest_on: true,
    digest_at: '07:00',
    digest_at_is_own: false,
    next_digest_at: '2027-01-13T07:00:00.000Z',
    review_day: 'monday',
    review_day_is_own: false,
    next_review_on: '2027-01-18',
    last_review: { opened_at: '2027-01-11T08:00:00.000Z', closed_at: '2027-01-11T08:14:00.000Z' },
  }),
  'settings.get': ok({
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
    backup_person: { membership_id: omarId, name: 'Omar Haddad' },
    signin_from_vault: true,
    kept: [],
    level: { ceiling: 'full', own: 'read', subjects: [] },
    autonomy: [],
    breakpoints: [],
    route_overrides: [],
  }),
  'member.list': ok({
    items: [
      {
        membership_id: omarId,
        name: 'Omar Haddad',
        email: 'omar@codonic.dev',
        role: 'admin',
        state: 'active',
        is_disabled: false,
        is_you: false,
        approves: 'everything',
        signs_in_with: 'google',
        last_sign_in_at: now,
        last_active_at: now,
        joined_at: now,
      },
    ],
    invitations: [],
    next_cursor: null,
  }),
  'notification.list': ok({
    items: [noticeRow],
    next_cursor: null,
    counts: { new: 1, open: { stop: 1, needs_you: 0 } },
  }),
  'notification.delivery_list': ok({
    items: [
      {
        id: deliveryId,
        notice: {
          id: noticeId,
          event: noticeRow.event,
          urgency: noticeRow.urgency,
          state: noticeRow.state,
          product: noticeRow.product,
          record: noticeRow.record,
          opens: noticeRow.opens,
          text: noticeRow.text,
          left: noticeRow.left,
          acted: noticeRow.acted,
          closed: noticeRow.closed,
        },
        to: { id: omarId, name: 'Omar Haddad', via: null },
        channel: 'push',
        step: 'first',
        state: 'sent',
        due_at: now,
        sent_at: now,
        opened_at: null,
        why_not: null,
      },
    ],
    next_cursor: null,
  }),
  'notification.device_list': ok({
    items: [
      {
        id: deviceId,
        kind: 'ios',
        name: "Dana's iPhone",
        push_on: true,
        last_push_at: now,
        last_seen_at: now,
        registered_at: now,
        is_this_one: true,
      },
    ],
    next_cursor: null,
  }),
};

const draw = (more: Answers<'main'> = {}, params: { notice?: string } = {}) =>
  renderScreen('Notifications', { params, answers: { ...answers, ...more } });

conformsToList('Notifications', { answers });

describe('Notifications screen', () => {
  it('renders urgencies, switches, schedule, backup person, devices, notices, and deliveries', async () => {
    await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      'Only a stop may wake you. The rest waits for morning.',
    );
    expect(page.getByTestId('urgency-stop')).not.toBeNull();
    expect(page.getByTestId('urgency-needs_you')).not.toBeNull();
    expect(page.getByTestId('urgency-fyi')).not.toBeNull();
    expect(page.getByTestId('pref-handoff.opened-push')).not.toBeNull();
    expect(page.getByTestId('pref-handoff.opened-email')).not.toBeNull();
    expect(page.getByTestId('schedule')).not.toBeNull();
    expect(page.getByTestId('backup-person')).not.toBeNull();
    expect(page.getByTestId(`device-${deviceId}`)).not.toBeNull();
    expect(page.getByTestId(`notice-${noticeId}`)).not.toBeNull();
    expect(page.getByTestId(`delivery-${deliveryId}`)).not.toBeNull();
  });

  it('shows warning when there are no push devices and locks last stop channel', async () => {
    const drawn = await draw({
      'notification.pref_get': ok({
        switches: [
          {
            event: 'handoff.opened',
            urgency: 'stop',
            channels: {
              push: { is_on: false, by_default: true, sends: 'at_once', is_locked: false, why_locked: null },
              email: {
                is_on: true,
                by_default: true,
                sends: 'at_once',
                is_locked: true,
                why_locked: 'Last active channel for Stop',
              },
              in_app: {
                is_on: true,
                by_default: true,
                sends: 'at_once',
                is_locked: true,
                why_locked: 'Always on',
              },
            },
            last_sent_at: null,
            last_7_days: 0,
          },
        ],
        push_devices: 0,
      }),
      'notification.pref_set': refused('state', 'Cannot switch off the last channel of a Stop.'),
    });
    expect(page.getByTestId('no-push-devices')).not.toBeNull();
    expect(page.getByTestId('pref-handoff.opened-email').getAttribute('aria-disabled')).toBe('true');
    drawn.unmount();
  });

  it('handles ?notice=<id> by marking it read and shows missing notice when absent', async () => {
    const drawn = await draw({ 'notification.read_mark': ok({ marked: 1, new: 0 }) }, { notice: noticeId });
    expect(drawn.api.callsOf('notification.read_mark')).toMatchObject([
      { input: { notification_ids: [noticeId] } },
    ]);
    drawn.unmount();

    await draw(
      {
        'notification.list': ok({
          items: [],
          next_cursor: null,
          counts: { new: 0, open: { stop: 0, needs_you: 0 } },
        }),
      },
      { notice: fixedId('notification', 'missing') },
    );
    expect(page.getByTestId('linked-notice-missing')).not.toBeNull();
  });

  it('sends a test push, resets preferences, updates schedule, and removes a device', async () => {
    const drawn = await draw({
      'notification.test_send': ok({ devices: [{ id: deviceId, name: "Dana's iPhone" }] }),
      'notification.pref_reset': ok({ switches: [], push_devices: 1 }),
      'notification.schedule_set': ok({
        quiet_hours: null,
        time_zone: 'UTC',
        time_zone_is_own: false,
        digest_on: true,
        digest_at: '08:00',
        digest_at_is_own: true,
        next_digest_at: '2027-01-13T08:00:00.000Z',
        review_day: 'monday',
        review_day_is_own: false,
        next_review_on: '2027-01-18',
        last_review: null,
      }),
      'notification.device_remove': ok({ device_id: deviceId, removed: true }),
    });
    await drawn.user.click(page.getByTestId('test-send'));
    await drawn.settle();
    expect(page.getByText('Test notice sent to 1 device.')).not.toBeNull();

    await drawn.user.click(page.getByTestId('pref-reset'));
    await drawn.settle();
    expect(page.getByText('Every switch returned to the platform default.')).not.toBeNull();

    await drawn.user.clear(page.getByTestId('schedule-digest-at'));
    await drawn.user.type(page.getByTestId('schedule-digest-at'), '08:00');
    await drawn.user.click(page.getByTestId('schedule-save'));
    await drawn.settle();
    expect(drawn.api.callsOf('notification.schedule_set')).toMatchObject([{ input: { digest_at: '08:00' } }]);

    await drawn.user.click(page.getByTestId(`device-remove-${deviceId}`));
    await drawn.settle();
    expect(drawn.api.callsOf('notification.device_remove')).toMatchObject([
      { input: { device_id: deviceId } },
    ]);
  });

  it('handles loading, empty, refused, broken, and away states', async () => {
    const drawn = await draw({
      'notification.device_list': ok({ items: [], next_cursor: null }),
      'notification.delivery_list': refused('limit', 'Too many requests.'),
      'notification.schedule_get': broken,
      'notification.list': stuck,
    });
    expect(page.getByText(/No devices registered/)).not.toBeNull();
    expect(page.getByText('Too many requests.')).not.toBeNull();
    expect(page.getByTestId('fault')).not.toBeNull();
    drawn.api.answer({ 'notification.delivery_list': away });
    await drawn.event('notice.sent', { kind: 'notifications', id: noticeId });
  });
});
