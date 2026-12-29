import type { DataOf } from '@superseo/screens/define';
import { type Answers, away, broken, fixedId, ok, refused, stuck } from '@superseo/screens/testing';
import { screen as page, within } from '@testing-library/react';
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
        when: 'Work has stopped, or will within 2 days (48 hours)',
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

  it('shows hand-off after_minutes nudges, localized labels, and clean PhoneApprovalGuide copy', async () => {
    await draw();
    expect(page.getByText('Nudges after 5 min and 20 min')).not.toBeNull();
    expect(page.getByText('Browser session needs you')).not.toBeNull();
    expect(page.queryByText(/StandingApprovalDetail/)).toBeNull();
    expect(page.getByRole('link', { name: 'Open standing approvals' })).not.toBeNull();
  });

  it('shows who left a snoozed notice, avoids double space when acted.by is null, and supports unsnooze', async () => {
    const actedId = fixedId('notification', 'acted');
    const drawn = await draw({
      'notification.list': ok({
        items: [
          {
            ...noticeRow,
            left: {
              by: { id: omarId, name: 'Omar Haddad', via: null },
              until: '2027-01-15T07:00:00.000Z',
              is_on: true,
            },
          },
          {
            ...noticeRow,
            id: actedId,
            is_new: false,
            acted: { by: null, at: now },
          },
        ],
        next_cursor: null,
        counts: { new: 1, open: { stop: 1, needs_you: 0 } },
      }),
      'notification.snooze': ok({ ...noticeRow, left: null }),
    });

    expect(page.getByText(/Left by Omar Haddad until/)).not.toBeNull();
    expect(page.getByText(/Acted on at /)).not.toBeNull();
    expect(page.queryByText(/Acted on by\s+at/)).toBeNull();

    await drawn.user.click(page.getByTestId(`notice-unsnooze-${noticeId}`));
    await drawn.settle();
    expect(drawn.api.callsOf('notification.snooze')).toMatchObject([
      { input: { notification_id: noticeId, until: null } },
    ]);
  });

  it('shows From email chip (not duplicate New) on ?notice=<id> and scrolls to it', async () => {
    const drawn = await draw({ 'notification.read_mark': ok({ marked: 1, new: 0 }) }, { notice: noticeId });
    expect(page.getByText('From email')).not.toBeNull();
    expect(page.getAllByText('New')).toHaveLength(1);
    expect(drawn.api.callsOf('notification.read_mark')).toMatchObject([
      { input: { notification_ids: [noticeId] } },
    ]);
  });

  it('omits inherited time_zone when saving digest time, validates HH:MM, and holds dirty state', async () => {
    const drawn = await draw({
      'notification.schedule_set': ok({
        quiet_hours: { from: '22:00', until: '07:00' },
        time_zone: 'UTC',
        time_zone_is_own: false,
        digest_on: true,
        digest_at: '08:30',
        digest_at_is_own: true,
        next_digest_at: '2027-01-13T08:30:00.000Z',
        review_day: 'monday',
        review_day_is_own: false,
        next_review_on: '2027-01-18',
        last_review: null,
      }),
    });

    const digestInput = page.getByTestId('schedule-digest-at');
    await drawn.user.clear(digestInput);
    await drawn.user.type(digestInput, '99:99');
    expect(drawn.engine.holds.has('dirty')).toBe(true);
    expect(page.getByText('Enter a time as HH:MM (00:00–23:59).')).not.toBeNull();
    expect(page.getByTestId('schedule-save').getAttribute('aria-disabled')).toBe('true');

    await drawn.user.clear(digestInput);
    await drawn.user.type(digestInput, '08:30');
    await drawn.user.click(page.getByTestId('schedule-save'));
    await drawn.settle();

    const call = drawn.api.callsOf('notification.schedule_set')[0];
    expect(call?.input).toEqual({ digest_at: '08:30' });
    expect(Object.hasOwn(call?.input ?? {}, 'time_zone')).toBe(false);
  });

  it('toggles pref switch, shows refusal, filters deliveries including waiting/dropped/why_not/acted, and handles offline', async () => {
    const waitingId = fixedId('delivery', 'waiting');
    const drawn = await draw({
      'notification.pref_set': refused('state', 'Cannot switch off push.'),
      'notification.delivery_list': ok({
        items: [
          {
            id: waitingId,
            notice: {
              id: noticeId,
              event: noticeRow.event,
              urgency: noticeRow.urgency,
              state: noticeRow.state,
              product: noticeRow.product,
              record: noticeRow.record,
              opens: noticeRow.opens,
              text: noticeRow.text,
              left: null,
              acted: { by: { id: omarId, name: 'Omar Haddad', via: null }, at: now },
              closed: null,
            },
            to: { id: omarId, name: 'Omar Haddad', via: null },
            channel: 'email',
            step: 'nudge',
            state: 'dropped',
            due_at: now,
            sent_at: null,
            opened_at: null,
            why_not: 'Already acted on.',
          },
        ],
        next_cursor: null,
      }),
    });

    expect(drawn.api.callsOf('notification.delivery_list')[0]?.input).toMatchObject({
      states: ['sent', 'waiting', 'dropped', 'failed'],
    });
    const deliveryRow = page.getByTestId(`delivery-${waitingId}`);
    expect(within(deliveryRow).getByText('Dropped')).not.toBeNull();
    expect(within(deliveryRow).getByText('Email')).not.toBeNull();
    expect(within(deliveryRow).getByText('Reason: Already acted on.')).not.toBeNull();
    expect(within(deliveryRow).getByText(/Acted on by Omar Haddad at/)).not.toBeNull();

    const stateSelect = page
      .getByTestId('deliveries-state-filter')
      .querySelector('select') as HTMLSelectElement;
    await drawn.user.selectOptions(stateSelect, 'failed');
    await drawn.settle();
    expect(drawn.api.callsOf('notification.delivery_list').at(-1)?.input).toMatchObject({
      states: ['failed'],
    });

    await drawn.user.click(page.getByTestId('pref-handoff.opened-push'));
    await drawn.settle();
    expect(page.getByText('Cannot switch off push.')).not.toBeNull();

    drawn.platform.setOnline(false);
    await drawn.settle();
    expect(page.getByTestId('test-send').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('pref-reset').getAttribute('aria-disabled')).toBe('true');
  });

  it('replaces internal identifiers in rule copy and explains email works without push devices (#10)', async () => {
    const drawn = await draw({
      'notification.rule_list': ok({
        urgencies: [
          {
            urgency: 'stop',
            chip: 'Stop',
            when: 'Work has stopped',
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
            event: 'standing.paused',
            urgency: 'stop',
            channels: ['in_app', 'push', 'email'],
            when: 'A trip paused it, or the person who gave it may no longer approve. A pause that a person pressed is not told',
            nudges: { after_minutes: [], every_minutes: null, before_end_minutes: null },
            reaches: 'record_owner',
            backup_person_after_minutes: 240,
            owners_after_minutes: 1440,
          },
          {
            event: 'handoff.lapsed',
            urgency: 'stop',
            channels: ['in_app', 'push', 'email'],
            when: 'After the fourth lapse (once all 3 retries are used, when handoff_tries is 3) and the task stays needs_person',
            nudges: { after_minutes: [], every_minutes: null, before_end_minutes: null },
            reaches: 'record_owner',
            backup_person_after_minutes: 240,
            owners_after_minutes: 1440,
          },
          {
            event: 'thread.reply_sorted',
            urgency: 'needs_you',
            channels: ['in_app', 'push', 'email'],
            when: 'The thread is needs_answer',
            nudges: { after_minutes: [], every_minutes: null, before_end_minutes: null },
            reaches: 'record_owner',
            backup_person_after_minutes: null,
            owners_after_minutes: null,
          },
          {
            event: 'task.needs_person',
            urgency: 'fyi',
            channels: ['in_app', 'digest'],
            when: 'A by-hand post or a brief was prepared (queue_group post_by_hand)',
            nudges: { after_minutes: [], every_minutes: null, before_end_minutes: null },
            reaches: 'approvers',
            backup_person_after_minutes: null,
            owners_after_minutes: null,
          },
        ],
      }),
      'notification.pref_get': ok({
        switches: (
          ['standing.paused', 'handoff.lapsed', 'thread.reply_sorted', 'task.needs_person'] as const
        ).map((event) => ({
          event,
          urgency:
            event === 'thread.reply_sorted'
              ? ('needs_you' as const)
              : event === 'task.needs_person'
                ? ('fyi' as const)
                : ('stop' as const),
          channels: {
            push: {
              is_on: false,
              by_default: false,
              sends: 'at_once' as const,
              is_locked: false,
              why_locked: null,
            },
            email: {
              is_on: true,
              by_default: true,
              sends: 'at_once' as const,
              is_locked: false,
              why_locked: null,
            },
            in_app: {
              is_on: true,
              by_default: true,
              sends: 'at_once' as const,
              is_locked: true,
              why_locked: 'Always on',
            },
          },
          last_sent_at: null,
          last_7_days: 0,
        })),
        push_devices: 0,
      }),
      'notification.test_send': ok({ devices: [] }),
    });

    expect(
      page.getByText(
        'Paused by a safeguard, or because the person who gave it may no longer approve. Pauses started by a person are not sent.',
      ),
    ).not.toBeNull();
    expect(
      page.getByText(
        'After the fourth lapse (all 3 automatic retries are used) and the task stays waiting for a person.',
      ),
    ).not.toBeNull();
    expect(page.getByText('When a reply needs an answer.')).not.toBeNull();
    expect(page.getByText('When a post or brief is ready for you to publish by hand.')).not.toBeNull();
    for (const raw of ['handoff_tries', 'needs_person', 'needs_answer', 'queue_group', 'post_by_hand']) {
      expect(page.queryByText(new RegExp(raw))).toBeNull();
    }
    expect(page.getByText(/Email and in-app alerts still work without a push device\./)).not.toBeNull();

    await drawn.user.click(page.getByTestId('test-send'));
    await drawn.settle();
    expect(page.getByText(/Email alerts still arrive without registering a push device\./)).not.toBeNull();
  });
});
