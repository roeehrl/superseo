import { emailPacing } from '@superseo/api-contract/manifest/guardrails';
import { describe, expect, test } from 'vitest';
import {
  afterSelfPause,
  afterWeek,
  asksForAbuseLook,
  ceilingRefused,
  firstRamp,
  heldUntil,
  isOnDoNotContact,
  isSendingTime,
  mailboxLevel,
  maySend,
  nextSendingTime,
  perDay,
  planRefused,
  planSends,
  type Ramp,
  resumeRefused,
  sendingOrder,
  sequenceLevel,
  wallClock,
  withCeiling,
  zoneOf,
} from '../src/sending.ts';

const day = 86_400_000;
const now = new Date('2027-01-12T09:00:00Z');
/** Uneven and the same in every run. */
function numbers(): () => number {
  let state = 7;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}
const weeks = (from: Ramp, count: number): Ramp =>
  Array.from({ length: count }).reduce<Ramp>(
    (ramp) => afterWeek(ramp, { sent: 10, paused_itself: false }),
    from,
  );

describe('the ramp', () => {
  test('climbs a step a week and stays at its ceiling', () => {
    const caps = Array.from({ length: 9 }, (_, week) => weeks(firstRamp, week).cap_today);
    expect(caps).toEqual([5, 8, 10, 12, 14, 16, 18, 20, 20]);
  });
  test('a week without mail is no step, and a self-pause is one step back', () => {
    expect(afterWeek(firstRamp, { sent: 0, paused_itself: false })).toEqual(firstRamp);
    expect(afterSelfPause(weeks(firstRamp, 1)).cap_today).toBe(5);
    expect(afterSelfPause(firstRamp).cap_today).toBe(5);
  });
  test('a ceiling is raised after four clean weeks at it, by two a week, and to 50 at most', () => {
    const top = weeks(firstRamp, 7);
    expect(ceilingRefused(weeks(top, 3), 30)).toContain('4 clean weeks');
    expect(ceilingRefused(weeks(top, 4), 30)).toBeNull();
    expect(ceilingRefused(weeks(top, 4), 51)).toContain('50');
    const raised = withCeiling(weeks(top, 4), 30);
    expect(raised.cap_today).toBe(20);
    expect(weeks(raised, 1).cap_today).toBe(22);
    expect(weeks(raised, 9).cap_today).toBe(30);
    expect(withCeiling(raised, 10).cap_today).toBe(10);
  });
  test('weeks at a ceiling that was lowered open no raise', () => {
    const low = weeks(withCeiling(firstRamp, 5), 4);
    expect(low.cap_today).toBe(5);
    expect(ceilingRefused(low, 50)).toContain('20 a day');
    // Nor do they count once the ceiling is back.
    expect(ceilingRefused(withCeiling(low, 20), 50)).not.toBeNull();
  });
  test('a self-pause under a lowered ceiling really sends less', () => {
    const held = withCeiling(weeks(firstRamp, 7), 10);
    expect(held).toMatchObject({ cap_today: 10, ramp_step: 8 });
    expect(afterSelfPause(held)).toMatchObject({ cap_today: 8, ramp_step: 2 });
  });
});

describe('the hours', () => {
  test("are the recipient's, on weekdays, from 8 to 12", () => {
    expect(isSendingTime(now, 'Europe/Berlin')).toBe(true);
    expect(isSendingTime(now, 'America/New_York')).toBe(false);
    expect(isSendingTime(new Date('2027-01-16T09:00:00Z'), 'Europe/Berlin')).toBe(false);
    expect(nextSendingTime(now, 'America/New_York')).toEqual(new Date('2027-01-12T13:00:00Z'));
    expect(nextSendingTime(new Date('2027-01-15T12:00:00Z'), 'Europe/Berlin')).toEqual(
      new Date('2027-01-18T07:00:00Z'),
    );
  });
  test('hold over the night on which the clocks change', () => {
    const at = nextSendingTime(new Date('2027-03-26T15:00:00Z'), 'Europe/Berlin');
    expect(wallClock(at, 'Europe/Berlin')).toEqual({ day: '2027-03-29', weekday: 1, minutes: 480 });
  });
  test("a zone nobody has falls back to the organization's", () => {
    expect(zoneOf('Mars/Base', 'Europe/Berlin')).toBe('Europe/Berlin');
    expect(zoneOf(null, 'nowhere')).toBe('UTC');
  });
});

describe('nine weeks of one mailbox', () => {
  const zones = ['Europe/Berlin', 'America/New_York', 'Asia/Tokyo'];
  const people = Array.from({ length: 50 }, (_, at) => ({ id: `p${at}`, zone: zones[at % 3] ?? 'UTC' }));
  const weekOf = (on: string) => Math.floor((Date.parse(on) - Date.parse('2027-01-11')) / (7 * day));
  const cap = (on: string) => weeks(firstRamp, Math.max(0, weekOf(on))).cap_today;
  const { sends, not_placed } = planSends({
    now,
    people,
    waits: [0, 4, 7],
    mailbox_zone: 'Europe/Berlin',
    cap,
    new_people_per_day: 5,
    random: numbers(),
  });

  test('places every message, under the cap of each day and inside the hours of each person', () => {
    expect(not_placed).toBe(0);
    expect(sends).toHaveLength(150);
    for (const { day: on, sends: count } of perDay(sends, 'Europe/Berlin'))
      expect(count).toBeLessThanOrEqual(cap(on));
    for (const { person, at } of sends)
      expect(isSendingTime(at, people.find(({ id }) => id === person)?.zone ?? '')).toBe(true);
  });
  test('keeps the days between two messages to one person, and the new people of a day', () => {
    for (const { id } of people) {
      const [first, second, third] = sends
        .filter(({ person }) => person === id)
        .sort((a, b) => a.position - b.position);
      expect((second?.at.getTime() ?? 0) - (first?.at.getTime() ?? 0)).toBeGreaterThanOrEqual(4 * day);
      expect((third?.at.getTime() ?? 0) - (second?.at.getTime() ?? 0)).toBeGreaterThanOrEqual(7 * day);
    }
    const firsts = perDay(
      sends.filter(({ position }) => position === 1),
      'Europe/Berlin',
    );
    for (const { sends: count } of firsts) expect(count).toBeLessThanOrEqual(5);
  });
  test('leaves uneven gaps, and never sends two together', () => {
    const times = sends.map(({ at }) => at.getTime()).sort((a, b) => a - b);
    const gaps = times.slice(1).map((at, index) => at - (times[index] ?? 0));
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(2 * 60_000);
    expect(new Set(gaps).size).toBeGreaterThan(gaps.length / 2);
  });
  test('sends nothing after the last date', () => {
    const until = new Date(now.getTime() + 5 * day);
    const short = planSends({
      now,
      people,
      waits: [0, 4, 7],
      mailbox_zone: 'Europe/Berlin',
      cap,
      new_people_per_day: 5,
      random: numbers(),
      not_after: until,
    });
    expect(short.sends.every(({ at }) => at <= until)).toBe(true);
    expect(short.not_placed).toBeGreaterThan(0);
  });
});

test('follow-ups leave before first messages', () => {
  const due = [
    { position: 1, due_at: new Date(1) },
    { position: 2, due_at: new Date(3) },
    { position: 3, due_at: new Date(2) },
  ];
  expect(sendingOrder(due).map(({ position }) => position)).toEqual([3, 2, 1]);
});

test('a plan over a limit is refused with each limit it breaks', () => {
  const plan = {
    people: 50,
    waits: [0, 4, 7],
    cap_per_day: 5,
    mailbox_cap: 5,
    people_by_lead: new Map([['Lab', 2]]),
    pace: { messages_most: 3, days_between: { least: 3, most: 7 } },
    known_to_other_mailbox: [],
  };
  expect(planRefused(plan)).toEqual([]);
  expect(
    planRefused({
      ...plan,
      people: 51,
      waits: [0, 4, 7, 7],
      cap_per_day: 6,
      people_by_lead: new Map([['Lab', 3]]),
      pace: { messages_most: 4, days_between: null },
    }),
  ).toHaveLength(4);
  const creator = { messages_most: 2, days_between: { least: 5, most: 7 } };
  expect(planRefused({ ...plan, waits: [0, 1, 7], pace: creator })).toEqual([
    '3 of 2 messages to this kind of lead.',
    'Message 2 waits 1 days, and 5 to 7 days stand between two messages to this kind of lead.',
  ]);
  expect(planRefused({ ...plan, known_to_other_mailbox: ['Maya Lind'] })).toEqual([
    'Maya Lind was written to from another mailbox, and one person hears from one mailbox only.',
  ]);
});

test('an automatic reply holds until its date, or seven days', () => {
  expect(heldUntil('2027-02-01', now)).toEqual(new Date('2027-02-01T00:00:00Z'));
  expect(heldUntil('2026-02-01', now)).toEqual(
    new Date(now.getTime() + emailPacing.auto_reply_hold_days * day),
  );
});

describe('the levels at which sending pauses', () => {
  const health = (on: string, more: object = {}) => ({
    day: on,
    sent: 20,
    hard_bounces: 0,
    policy_blocks: 0,
    complaints: 0,
    google_spam_rate: null,
    ...more,
  });
  const given = {
    now,
    today: '2027-01-12',
    arrived: null,
    health: [],
    failing_checks: [],
    has_access: true,
    provider_limit_at: null,
    last_synced_at: now,
  };
  const level = (more: object) => mailboxLevel({ ...given, ...more }).level;
  test('one address that does not exist is a warning, and the second of the day pauses', () => {
    expect(level({ arrived: 'hard_bounce', health: [health('2027-01-12', { hard_bounces: 1 })] })).toBe(1);
    expect(level({ arrived: 'hard_bounce', health: [health('2027-01-12', { hard_bounces: 2 })] })).toBe(3);
  });
  test('three in seven days pause, and what is older is not counted', () => {
    const three = [
      health('2027-01-06', { hard_bounces: 1 }),
      health('2027-01-09', { hard_bounces: 1 }),
      health('2027-01-12', { hard_bounces: 1 }),
    ];
    expect(level({ arrived: 'hard_bounce', health: three })).toBe(3);
    expect(
      level({
        arrived: 'hard_bounce',
        health: [health('2027-01-05', { hard_bounces: 1 }), ...three.slice(1)],
      }),
    ).toBe(1);
  });
  test('a block, a second complaint and a spam rate of 0.3% pause', () => {
    expect(level({ arrived: 'policy_block', health: [health('2027-01-12', { policy_blocks: 1 })] })).toBe(3);
    expect(level({ arrived: 'complaint', health: [health('2027-01-12', { complaints: 1 })] })).toBe(0);
    expect(
      level({
        arrived: 'complaint',
        health: [health('2026-12-20', { complaints: 1 }), health('2027-01-12', { complaints: 1 })],
      }),
    ).toBe(3);
    expect(level({ health: [health('2027-01-11', { google_spam_rate: 0.1 })] })).toBe(1);
    expect(level({ health: [health('2027-01-11', { google_spam_rate: 0.3 })] })).toBe(3);
  });
  test('failing checks, lost access, a provider limit and silence hold as long as they last', () => {
    expect(level({ failing_checks: ['dkim'] })).toBe(3);
    expect(level({ has_access: false })).toBe(3);
    expect(level({ provider_limit_at: new Date(now.getTime() - 23 * 3_600_000) })).toBe(3);
    expect(level({ provider_limit_at: new Date(now.getTime() - 25 * 3_600_000) })).toBe(0);
    expect(level({ last_synced_at: new Date(now.getTime() - 25 * 3_600_000) })).toBe(3);
    expect(level({ last_synced_at: null })).toBe(3);
    expect(level({})).toBe(0);
  });
  test('a sequence pauses at its first complaint or its third unsubscribe', () => {
    expect(sequenceLevel({ complaints: 1, unsubscribes: 0 }).level).toBe(2);
    expect(sequenceLevel({ complaints: 0, unsubscribes: 2 }).level).toBe(1);
    expect(sequenceLevel({ complaints: 0, unsubscribes: 3 }).level).toBe(2);
  });
  test('two mailboxes stopped at once ask for a look', () => {
    expect(asksForAbuseLook([{ level: 3 }, { level: 1 }])).toBe(false);
    expect(asksForAbuseLook([{ level: 3 }, { level: 3 }])).toBe(true);
  });
  test('only the person whose mailbox it is, or an owner, starts it again after it paused itself', () => {
    const mailbox = {
      owner_member_id: 'm1',
      paused_itself: true,
      resume_not_before: null,
      held_by_platform: false,
      causes: [],
    };
    const caller = (member_id: string, role: 'owner' | 'admin' | 'member', is_person_in_app = true) => ({
      member_id,
      role,
      is_person_in_app,
    });
    const refused = (who: ReturnType<typeof caller>, more: object = {}) =>
      resumeRefused({ now, caller: who, mailbox: { ...mailbox, ...more } });
    expect(refused(caller('m1', 'member'))).toBeNull();
    expect(refused(caller('m2', 'owner'))).toBeNull();
    expect(refused(caller('m2', 'admin'))).not.toBeNull();
    expect(refused(caller('m1', 'member', false))).not.toBeNull();
    expect(refused(caller('m2', 'member'), { paused_itself: false })).toBeNull();
    expect(refused(caller('m1', 'owner'), { held_by_platform: true })).toContain('support');
    const tomorrow = new Date(now.getTime() + 24 * 3_600_000);
    expect(refused(caller('m1', 'member'), { resume_not_before: tomorrow })).toContain(
      tomorrow.toISOString().slice(0, 16),
    );
    expect(
      refused(caller('m1', 'member'), {
        causes: [
          { signal: 'provider_limit', level: 3, words: 'Limit.', ends: 'person', not_before: tomorrow },
        ],
      }),
    ).toContain(tomorrow.toISOString().slice(0, 16));
    expect(
      refused(caller('m1', 'member'), {
        causes: [
          {
            signal: 'provider_limit',
            level: 3,
            words: 'Limit.',
            ends: 'person',
            not_before: new Date(now.getTime() - 1000),
          },
        ],
      }),
    ).toBeNull();
  });
});

describe('before each message', () => {
  const fine = {
    switch_on: false,
    sequence_running: true,
    mailbox_sending: true,
    date_inside_release: true,
    thread_no_new_message: true,
    not_on_do_not_contact: true,
    hash_matches: true,
    standing_active: null,
    cap_left: 1,
    is_answer: false,
  } as const;
  test('everything must be known to hold', () => {
    expect(maySend(fine)).toEqual({ send: true });
    expect(maySend({ ...fine, switch_on: 'unknown' })).toMatchObject({ because: 'switch_on', next: 'wait' });
    expect(maySend({ ...fine, not_on_do_not_contact: 'unknown' })).toMatchObject({ next: 'retry' });
    expect(maySend({ ...fine, not_on_do_not_contact: false })).toMatchObject({ next: 'stop_person' });
    expect(maySend({ ...fine, hash_matches: 'unknown' })).toMatchObject({ next: 'security_event' });
    expect(maySend({ ...fine, cap_left: 0 })).toMatchObject({ because: 'cap', next: 'wait' });
    expect(maySend({ ...fine, cap_left: 0, is_answer: true })).toEqual({ send: true });
  });
  test('one released by a standing approval needs that approval to be active', () => {
    expect(maySend({ ...fine, standing_active: true })).toEqual({ send: true });
    expect(maySend({ ...fine, standing_active: false })).toEqual({
      send: false,
      because: 'standing_active',
      next: 'wait',
    });
    expect(maySend({ ...fine, standing_active: 'unknown', is_answer: true })).toMatchObject({
      because: 'standing_active',
      next: 'retry',
    });
  });
  test('an address or its domain on the list', () => {
    const list = [
      { kind: 'address', value: 'maya@lumen.example' },
      { kind: 'domain', value: 'quiet.example' },
    ] as const;
    expect(isOnDoNotContact('Maya@Lumen.example', list)).toBe(true);
    expect(isOnDoNotContact('a@mail.quiet.example', list)).toBe(true);
    expect(isOnDoNotContact('a@notquiet.example', list)).toBe(false);
  });
});
