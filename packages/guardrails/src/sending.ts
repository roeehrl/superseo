/**
 * Email: the ramp, the caps, the hours, the plan, the levels at which sending pauses, and what the send job
 * asks before each message. Chapter 23 sections 17, 18 and 21, chapter 14 sections 4 and 6. No agent takes
 * part in any of it.
 */
import { emailPacing, pauseCounts, sendJobChecks } from '@superseo/api-contract/manifest/guardrails';
import type { SendingHours } from './shapes.ts';

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

/* ------------------------------------------------------------------------------------- the ramp */

export interface Ramp {
  /** 1 to 8. */
  readonly ramp_step: number;
  readonly cap_today: number;
  readonly cap_ceiling: number;
  readonly clean_weeks_at_ceiling: number;
}

const { ramp, ceiling_default: defaultCeiling, ceiling_most: ceilingMost } = emailPacing;
const stepsMost = ramp.length;
const capOfStep = (step: number): number => ramp[Math.min(Math.max(step, 1), stepsMost) - 1] ?? ramp[0];

export const firstRamp: Ramp = {
  ramp_step: 1,
  cap_today: ramp[0],
  cap_ceiling: defaultCeiling,
  clean_weeks_at_ceiling: 0,
};

/**
 * After a week: one step up when the mailbox really sent mail and did not pause itself. Above the default
 * ceiling, which only an admin's raise opens, two more a day for each clean week.
 */
export function afterWeek(held: Ramp, week: { sent: number; paused_itself: boolean }): Ramp {
  if (week.sent <= 0) return held;
  // Four clean weeks at the ceiling are four in a row: a self-pause starts the count again.
  if (week.paused_itself) return { ...held, clean_weeks_at_ceiling: 0 };
  if (held.cap_today >= held.cap_ceiling) {
    // Weeks at a ceiling that somebody lowered say nothing about 20 a day, so they open no raise.
    return held.cap_today >= defaultCeiling
      ? { ...held, clean_weeks_at_ceiling: held.clean_weeks_at_ceiling + 1 }
      : held;
  }
  if (held.ramp_step < stepsMost) {
    const step = held.ramp_step + 1;
    return { ...held, ramp_step: step, cap_today: Math.min(capOfStep(step), held.cap_ceiling) };
  }
  const cap = held.cap_today + emailPacing.raised_ceiling_step_per_clean_week;
  return { ...held, cap_today: Math.min(cap, held.cap_ceiling, ceilingMost) };
}

/** After the mailbox paused itself: one step lower, 8 a day becoming 5, and never at half. */
export function afterSelfPause(held: Ramp): Ramp {
  if (held.cap_today > defaultCeiling)
    return {
      ...held,
      cap_today: Math.max(defaultCeiling, held.cap_today - emailPacing.raised_ceiling_step_per_clean_week),
      clean_weeks_at_ceiling: 0,
    };
  // Under a lowered ceiling several steps stand for one cap: the first that is really lower is meant.
  let step = Math.max(1, held.ramp_step - 1);
  while (step > 1 && capOfStep(step) >= held.cap_today) step -= 1;
  return {
    ...held,
    ramp_step: step,
    cap_today: Math.min(capOfStep(step), held.cap_ceiling),
    clean_weeks_at_ceiling: 0,
  };
}

/** Why a ceiling may not be set to this, or null when it may. Lowering it is always allowed. */
export function ceilingRefused(held: Ramp, to: number): string | null {
  if (!Number.isInteger(to) || to < 1)
    return 'A ceiling is a whole number of messages a day, and at least 1.';
  if (to > ceilingMost) return `A mailbox sends ${ceilingMost} messages a day at most.`;
  if (to <= Math.max(held.cap_ceiling, defaultCeiling)) return null;
  const { clean_weeks_before_raise: weeks } = emailPacing;
  const isAtCeiling = held.cap_ceiling >= defaultCeiling && held.cap_today >= defaultCeiling;
  if (!isAtCeiling)
    return `A ceiling goes above ${defaultCeiling} after ${weeks} clean weeks at ${defaultCeiling} a day, and this mailbox sends ${held.cap_today}.`;
  return held.clean_weeks_at_ceiling >= weeks
    ? null
    : `A ceiling is raised after ${weeks} clean weeks at it, and this mailbox has ${held.clean_weeks_at_ceiling}.`;
}

/** Setting a ceiling. A lower one holds from today, and a higher one is reached by the ramp. */
export const withCeiling = (held: Ramp, to: number): Ramp => ({
  ...held,
  cap_ceiling: to,
  cap_today: Math.min(held.cap_today, to),
  clean_weeks_at_ceiling: to === held.cap_ceiling ? held.clean_weeks_at_ceiling : 0,
});

/* ------------------------------------------------------------------------------------ the hours */

export const defaultHours: SendingHours = {
  days: [1, 2, 3, 4, 5],
  from: emailPacing.sending_hours.from,
  to: emailPacing.sending_hours.to,
};

/** A zone that can be read, or the organization's own (14 section 4.3). */
export function zoneOf(recipient: string | null, organization: string): string {
  for (const zone of [recipient, organization]) {
    if (zone === null || zone === '') continue;
    try {
      return new Intl.DateTimeFormat('en', { timeZone: zone }).resolvedOptions().timeZone;
    } catch (error) {
      // A name that no zone has: the next one is tried.
      if (!(error instanceof RangeError)) throw error;
    }
  }
  return 'UTC';
}

interface WallClock {
  /** "2027-01-12" as the calendar there shows it. */
  day: string;
  /** 1 is Monday. */
  weekday: number;
  minutes: number;
}

const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function wallClock(at: Date, zone: string): WallClock {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(at);
  const part = (type: string) => parts.find((one) => one.type === type)?.value ?? '';
  return {
    day: `${part('year')}-${part('month')}-${part('day')}`,
    weekday: weekdays.indexOf(part('weekday')) + 1,
    minutes: Number(part('hour')) * 60 + Number(part('minute')),
  };
}

const minutesOf = (time: string): number => {
  const [hours = '0', minutes = '0'] = time.split(':');
  return Number(hours) * 60 + Number(minutes);
};

export function isSendingTime(at: Date, zone: string, hours: SendingHours = defaultHours): boolean {
  const { weekday, minutes } = wallClock(at, zone);
  return hours.days.includes(weekday) && minutes >= minutesOf(hours.from) && minutes < minutesOf(hours.to);
}

/** The first moment from `after` on that lies inside the hours. */
export function nextSendingTime(after: Date, zone: string, hours: SendingHours = defaultHours): Date {
  let at = after;
  // Each turn jumps to the opening of a day or to its end, so a week and the two changes of the clock fit.
  for (let turn = 0; turn < 20; turn += 1) {
    if (isSendingTime(at, zone, hours)) return at;
    const { weekday, minutes } = wallClock(at, zone);
    const opens = minutesOf(hours.from);
    const wait = hours.days.includes(weekday) && minutes < opens ? opens - minutes : 24 * 60 - minutes;
    at = new Date(Math.floor(at.getTime() / minute) * minute + wait * minute);
  }
  throw new Error(`No sending time within the hours ${hours.from} to ${hours.to}`);
}

/** The moment at which the window that holds `at` closes. */
const closesAt = (at: Date, zone: string, hours: SendingHours): Date =>
  new Date(
    Math.floor(at.getTime() / minute) * minute + (minutesOf(hours.to) - wallClock(at, zone).minutes) * minute,
  );

/* ------------------------------------------------------------------------------------- the plan */

/** Two messages of one mailbox never stand closer than this. */
const gapLeast = 2 * minute;

export interface PlannedPerson {
  readonly id: string;
  readonly zone: string;
}
export interface PlannedSend {
  readonly person: string;
  readonly position: number;
  readonly at: Date;
}

/**
 * Lays messages on the calendar: inside the recipient's hours, under the mailbox's cap for each day and the
 * sequence's own cap of new people, follow-ups first, with uneven gaps. It assumes that nobody replies, so it
 * is the most that can be sent. A slot that passed is never made up for: planning again starts from now.
 */
export function planSends(given: {
  now: Date;
  people: readonly PlannedPerson[];
  /** The days to wait before each step. The first is 0. */
  waits: readonly number[];
  /** The zone in which the mailbox counts its day: the organization's. */
  mailbox_zone: string;
  hours?: SendingHours;
  /** The cap of a day, less what other sequences planned for it. */
  cap: (day: string) => number;
  new_people_per_day: number;
  /** From 0 up to 1, uneven: `Math.random` in the worker. */
  random: () => number;
  /** What was sent already: the last step of each person, and when. */
  sent?: readonly PlannedSend[];
  not_after?: Date | null;
}): { sends: PlannedSend[]; not_placed: number } {
  const hours = given.hours ?? defaultHours;
  const sends: PlannedSend[] = [];
  const dayOf = (at: Date) => wallClock(at, given.mailbox_zone).day;
  const waiting = given.people.flatMap((person) => {
    const last = given.sent
      ?.filter((one) => one.person === person.id)
      .sort((a, b) => b.position - a.position)[0];
    const position = (last?.position ?? 0) + 1;
    if (position > given.waits.length) return [];
    const due =
      last === undefined ? given.now : new Date(last.at.getTime() + (given.waits[position - 1] ?? 0) * day);
    return [{ person, position, due }];
  });
  const dayStart = (at: Date) => at.getTime() - wallClock(at, given.mailbox_zone).minutes * minute;
  let clock = given.now;
  let last = 0;
  // Fifty people and three steps at one message a day fit in here many times over.
  for (let days = 0; days < 730 && waiting.length > 0; days += 1) {
    const today = dayOf(clock);
    const ends = dayStart(clock) + day;
    const capToday = Math.max(0, given.cap(today));
    const open = waiting
      .map((item) => {
        const from = nextSendingTime(
          new Date(Math.max(item.due.getTime(), clock.getTime())),
          item.person.zone,
          hours,
        );
        return { item, from, until: closesAt(from, item.person.zone, hours) };
      })
      .filter(({ from }) => dayOf(from) === today)
      .sort(
        (a, b) =>
          Number(a.item.position === 1) - Number(b.item.position === 1) ||
          a.item.due.getTime() - b.item.due.getTime(),
      );
    let firsts = 0;
    const chosen = open
      .filter(({ item }) => item.position > 1 || ++firsts <= given.new_people_per_day)
      .slice(0, capToday)
      .sort((a, b) => a.until.getTime() - b.until.getTime());
    const [first] = chosen;
    if (first !== undefined) {
      const until = Math.max(...chosen.map((one) => one.until.getTime()));
      const from = Math.min(...chosen.map((one) => one.from.getTime()));
      const even = (until - from) / (chosen.length + 1);
      for (const { item, from: opens, until: closes } of chosen) {
        const gap = Math.max(gapLeast, even * (0.5 + given.random()));
        const at = new Date(
          Math.max(opens.getTime() + given.random() * Math.min(even, 10 * minute), last + gap),
        );
        if (at >= closes || (given.not_after != null && at > given.not_after)) continue;
        last = at.getTime();
        sends.push({ person: item.person.id, position: item.position, at });
        const index = waiting.indexOf(item);
        const next = item.position + 1;
        if (next > given.waits.length) waiting.splice(index, 1);
        else
          waiting[index] = {
            person: item.person,
            position: next,
            due: new Date(at.getTime() + (given.waits[next - 1] ?? 0) * day),
          };
      }
    }
    if (given.not_after != null && clock > given.not_after) break;
    // An hour past midnight there, so that the night on which a clock changes is not counted twice.
    clock = new Date(ends + (dayOf(new Date(ends)) === today ? hour : 0));
  }
  return { sends, not_placed: waiting.length };
}

/** How many messages stand on each day, for the plan that a person reads. */
export function perDay(sends: readonly PlannedSend[], zone: string): { day: string; sends: number }[] {
  const counts = new Map<string, number>();
  for (const { at } of sends) {
    const { day: on } = wallClock(at, zone);
    counts.set(on, (counts.get(on) ?? 0) + 1);
  }
  return [...counts]
    .map(([on, count]) => ({ day: on, sends: count }))
    .sort((a, b) => a.day.localeCompare(b.day));
}

/** The order in which due messages leave: follow-ups first, then the oldest. */
export const sendingOrder = <Due extends { position: number; due_at: Date }>(due: readonly Due[]): Due[] =>
  [...due].sort(
    (a, b) => Number(a.position === 1) - Number(b.position === 1) || a.due_at.getTime() - b.due_at.getTime(),
  );

/** How many messages one kind of lead gets, and how far apart. Chapter 14 section 6.2. */
export interface MessagePace {
  readonly messages_most: number;
  readonly days_between: { readonly least: number; readonly most: number } | null;
}

export interface SequencePlan {
  readonly people: number;
  /** The days each step waits after the one before it, in their order. The first waits for nothing. */
  readonly waits: readonly number[];
  readonly cap_per_day: number;
  readonly mailbox_cap: number;
  readonly people_by_lead: ReadonlyMap<string, number>;
  /** What the entry for the kind of lead allows. */
  readonly pace: MessagePace;
  /** People whom another mailbox of the organization has written to. */
  readonly known_to_other_mailbox: readonly string[];
}

/** Why the wait before a step is not one that the entry allows, or null. */
export function waitRefused(position: number, days: number, { days_between }: MessagePace): string | null {
  if (position <= 1 || days_between === null) return null;
  const { least, most } = days_between;
  if (days >= least && days <= most) return null;
  const allowed = least === most ? `${least}` : `${least} to ${most}`;
  return `Message ${position} waits ${days} days, and ${allowed} days stand between two messages to this kind of lead.`;
}

/** What a plan breaks: a preview and a start refuse a sequence that has one of these. */
export function planRefused(sequence: SequencePlan): string[] {
  const { sequence_people_most, sequence_steps_most, people_per_lead_most } = emailPacing;
  const broken: string[] = [];
  if (sequence.people > sequence_people_most)
    broken.push(`${sequence.people} of ${sequence_people_most} people in one sequence.`);
  const steps = sequence.waits.length;
  if (steps > sequence_steps_most) broken.push(`${steps} of ${sequence_steps_most} steps in one sequence.`);
  if (steps > sequence.pace.messages_most)
    broken.push(`${steps} of ${sequence.pace.messages_most} messages to this kind of lead.`);
  sequence.waits.forEach((days, at) => {
    const refused = waitRefused(at + 1, days, sequence.pace);
    if (refused !== null) broken.push(refused);
  });
  if (sequence.cap_per_day > sequence.mailbox_cap)
    broken.push(
      `${sequence.cap_per_day} new people a day is more than the ${sequence.mailbox_cap} messages of the mailbox.`,
    );
  for (const [lead, people] of sequence.people_by_lead)
    if (people > people_per_lead_most) broken.push(`${people} of ${people_per_lead_most} people at ${lead}.`);
  for (const person of sequence.known_to_other_mailbox)
    broken.push(`${person} was written to from another mailbox, and one person hears from one mailbox only.`);
  return broken;
}

/** Until when an automatic reply holds a person: the date it names, or seven days. It never stops them. */
export const heldUntil = (returnDate: string | null, now: Date): Date => {
  const named = returnDate === null ? Number.NaN : Date.parse(`${returnDate}T00:00:00Z`);
  return named > now.getTime()
    ? new Date(named)
    : new Date(now.getTime() + emailPacing.auto_reply_hold_days * day);
};

/* ------------------------------------------------------------------------------- the pause levels */

type Numbers<T> = {
  readonly [Key in keyof T]: T[Key] extends number
    ? number
    : T[Key] extends string
      ? string
      : Numbers<T[Key]>;
};
/** The counts of 23 section 18. The platform owner changes them for every organization with `abuse.limit_set`. */
export type PauseCounts = Numbers<typeof pauseCounts>;

export type MailSignal = 'hard_bounce' | 'policy_block' | 'complaint';

/** `mail_health` of one day. */
export interface HealthDay {
  readonly day: string;
  readonly sent: number;
  readonly hard_bounces: number;
  readonly policy_blocks: number;
  readonly complaints: number;
  readonly google_spam_rate: number | null;
}

export interface PauseCause {
  readonly signal: string;
  readonly level: 1 | 3;
  readonly words: string;
  /** What ends it. Every pause but the last two is ended by a person. */
  readonly ends: 'person' | 'check_passes' | 'reconnect';
  readonly not_before?: Date;
}

const dayBefore = (now: Date, days: number): string =>
  new Date(now.getTime() - days * day).toISOString().slice(0, 10);

/**
 * The level of a mailbox. A count is judged when its signal arrives, so that a mailbox a person started again
 * is not paused once more by what they already looked at. A check that fails, lost access, a provider's own
 * limit and silence are states, and hold for as long as they last.
 */
export function mailboxLevel(given: {
  now: Date;
  /** The day of `mail_health` that is today. */
  today: string;
  arrived: MailSignal | null;
  health: readonly HealthDay[];
  failing_checks: readonly string[];
  has_access: boolean;
  provider_limit_at: Date | null;
  last_synced_at: Date | null;
  counts?: PauseCounts;
}): { level: 0 | 1 | 3; causes: PauseCause[] } {
  const counts = given.counts ?? pauseCounts;
  const { now, today, health, arrived } = given;
  const causes: PauseCause[] = [];
  const add = (signal: string, level: 1 | 3, words: string, more: Partial<PauseCause> = {}) =>
    causes.push({ signal, level, words, ends: 'person', ...more });
  const from = (days: number) => {
    const first = dayBefore(new Date(`${today}T00:00:00Z`), days - 1);
    return health.filter((one) => one.day >= first && one.day <= today);
  };
  const sum = (rows: readonly HealthDay[], key: 'sent' | 'hard_bounces' | 'policy_blocks' | 'complaints') =>
    rows.reduce((total, row) => total + row[key], 0);

  if (arrived === 'hard_bounce') {
    const { hard_bounce: limit } = counts;
    const inDay = sum(from(1), 'hard_bounces');
    const inDays = sum(from(limit.pause_in_days.days), 'hard_bounces');
    const window = from(limit.rate_days);
    const sent = sum(window, 'sent');
    const rate = sent === 0 ? 0 : (sum(window, 'hard_bounces') / sent) * 100;
    if (inDay >= limit.pause_in_day)
      add('hard_bounce', 3, `${inDay} addresses that do not exist in one day.`);
    else if (inDays >= limit.pause_in_days.count)
      add('hard_bounce', 3, `${inDays} addresses that do not exist in ${limit.pause_in_days.days} days.`);
    else if (sent >= limit.rate_sent_least && rate > limit.pause_rate_percent_over)
      add(
        'hard_bounce',
        3,
        `${rate.toFixed(1)}% of the last ${sent} messages went to addresses that do not exist.`,
      );
    else if (inDay >= limit.warn_in_day) add('hard_bounce', 1, 'An address that does not exist.');
  }
  if (arrived === 'policy_block' && sum(from(1), 'policy_blocks') >= counts.policy_block.pause_count)
    add('policy_block', 3, 'A receiving server refused a message as unwanted or unsigned.');
  if (arrived === 'complaint') {
    const { count, days } = counts.complaint.mailbox_in_days;
    const complaints = sum(from(days), 'complaints');
    if (complaints >= count) add('complaint', 3, `${complaints} complaints in ${days} days.`);
  }
  const rate = from(2)
    .filter(({ google_spam_rate }) => google_spam_rate !== null)
    .sort((a, b) => b.day.localeCompare(a.day))[0]?.google_spam_rate;
  if (rate != null && rate >= counts.google_spam_rate_percent.pause)
    add('google_spam_rate', 3, `Google reports a spam rate of ${rate}%.`);
  else if (rate != null && rate >= counts.google_spam_rate_percent.warn)
    add('google_spam_rate', 1, `Google reports a spam rate of ${rate}%.`);
  if (given.failing_checks.length > 0)
    add('sending_check_fails', 3, `Failing: ${given.failing_checks.join(', ')}.`, { ends: 'check_passes' });
  if (given.provider_limit_at !== null) {
    const until = new Date(
      given.provider_limit_at.getTime() + counts.provider_limit_resume_after_hours * hour,
    );
    if (until > now)
      add('provider_limit', 3, 'The mail provider refused a message as over its own limit.', {
        not_before: until,
      });
  }
  const silent =
    given.last_synced_at === null ||
    now.getTime() - given.last_synced_at.getTime() > counts.no_sync_unhealthy_after_hours * hour;
  if (!given.has_access) add('access_lost', 3, 'The access to this mailbox is lost.', { ends: 'reconnect' });
  else if (silent)
    add(
      'no_sync',
      3,
      given.last_synced_at === null
        ? 'This mailbox was never read, so its health is not known.'
        : `No news from the mail provider since ${given.last_synced_at.toISOString().slice(0, 16)}Z.`,
      { ends: 'reconnect' },
    );
  const level = causes.some((cause) => cause.level === 3) ? 3 : causes.length > 0 ? 1 : 0;
  return { level, causes };
}

/** The level of one sequence: 2 pauses it by itself. */
export function sequenceLevel(
  signals: { complaints: number; unsubscribes: number },
  counts: PauseCounts = pauseCounts,
): { level: 0 | 1 | 2; words: string | null } {
  if (signals.complaints >= counts.complaint.sequence_count)
    return { level: 2, words: `${signals.complaints} complaint from this sequence.` };
  if (signals.unsubscribes >= counts.unsubscribes.pause_sequence)
    return { level: 2, words: `${signals.unsubscribes} people unsubscribed: the text is wearing on them.` };
  if (signals.unsubscribes >= counts.unsubscribes.warn)
    return { level: 1, words: `${signals.unsubscribes} people unsubscribed.` };
  return { level: 0, words: null };
}

/** Two mailboxes of one organization at level 3 at once ask for a look by the platform (`abuse_flags`). */
export const asksForAbuseLook = (mailboxes: readonly { level: 0 | 1 | 3; is_removed?: boolean }[]): boolean =>
  mailboxes.filter(({ level, is_removed }) => level === 3 && is_removed !== true).length >= 2;

/** Why this caller may not start the mailbox again, or null when they may. */
export function resumeRefused(given: {
  now: Date;
  caller: { is_person_in_app: boolean; member_id: string | null; role: 'owner' | 'admin' | 'member' | null };
  mailbox: {
    owner_member_id: string;
    paused_itself: boolean;
    resume_not_before: Date | null;
    held_by_platform: boolean;
    causes: readonly PauseCause[];
  };
}): string | null {
  const { caller, mailbox, now } = given;
  if (!caller.is_person_in_app) return 'Only a person starts a mailbox again, and never an agent.';
  if (mailbox.held_by_platform)
    return 'SuperSEO stopped this mailbox, and only SuperSEO support starts it again.';
  const waits = mailbox.causes.find(({ level, ends }) => level === 3 && ends !== 'person');
  if (waits !== undefined)
    return waits.ends === 'reconnect'
      ? 'This mailbox starts again when it is reconnected.'
      : 'This mailbox starts again when its sending checks pass.';
  const notBefore = [
    mailbox.resume_not_before,
    ...mailbox.causes.filter(({ level }) => level === 3).map((cause) => cause.not_before ?? null),
  ]
    .filter((at): at is Date => at !== null && at > now)
    .sort((a, b) => b.getTime() - a.getTime())[0];
  if (notBefore !== undefined)
    return `This mailbox can start again from ${notBefore.toISOString().slice(0, 16)}Z.`;
  // One that a person paused by hand is started again by any member.
  if (!mailbox.paused_itself) return null;
  return caller.member_id === mailbox.owner_member_id || caller.role === 'owner'
    ? null
    : 'After it paused itself, only the person whose mailbox it is or an organization owner starts it again.';
}

/* --------------------------------------------------------------------------- before each message */

/** Whether something holds, or `unknown` when it could not be read. */
export type Known = boolean | 'unknown';

export interface SendFacts {
  /** Any switch that stops this: the platform's, the organization's, the product's. */
  readonly switch_on: Known;
  readonly sequence_running: Known;
  readonly mailbox_sending: Known;
  readonly date_inside_release: Known;
  readonly thread_no_new_message: Known;
  readonly not_on_do_not_contact: Known;
  readonly hash_matches: Known;
  /**
   * Whether the standing approval that released it is active. Null: a person released this very item. One that
   * is paused, for the health of its mailbox or by a person, lets nothing out until a person resumes it.
   */
  readonly standing_active: Known | null;
  /** An answer to someone who wrote to us is counted by the cap and is not held back by it. */
  readonly cap_left: number | 'unknown';
  readonly is_answer: boolean;
}

export type SendAnswer =
  | { readonly send: true }
  | {
      readonly send: false;
      readonly because: 'switch_on' | 'standing_active' | (typeof sendJobChecks)[number] | 'cap';
      /**
       * `wait`: later, by itself. `retry`: what it asks could not be read. `stop_person`: this person gets no
       * more. `stop`: the sequence ended. `security_event`: the text is not the released one.
       */
      readonly next: 'wait' | 'retry' | 'stop_person' | 'stop' | 'security_event';
    };

const whenFalse: Record<(typeof sendJobChecks)[number], 'wait' | 'stop_person' | 'stop' | 'security_event'> =
  {
    sequence_running: 'wait',
    mailbox_sending: 'wait',
    date_inside_release: 'stop',
    thread_no_new_message: 'stop_person',
    not_on_do_not_contact: 'stop_person',
    hash_matches: 'security_event',
  };

/** The checks of the send job in their order. Anything that cannot be read stops the message (23 section 21). */
export function maySend(facts: SendFacts): SendAnswer {
  // A switch that cannot be read counts as on.
  if (facts.switch_on !== false) return { send: false, because: 'switch_on', next: 'wait' };
  if (facts.standing_active !== null && facts.standing_active !== true)
    return {
      send: false,
      because: 'standing_active',
      next: facts.standing_active === 'unknown' ? 'retry' : 'wait',
    };
  for (const check of sendJobChecks) {
    const holds = facts[check];
    if (holds === true) continue;
    // A hash that cannot be computed or compared sends nothing and is a security event, like one that differs.
    const next = holds === 'unknown' && check !== 'hash_matches' ? 'retry' : whenFalse[check];
    return { send: false, because: check, next };
  }
  if (!facts.is_answer) {
    if (facts.cap_left === 'unknown') return { send: false, because: 'cap', next: 'retry' };
    if (facts.cap_left <= 0) return { send: false, because: 'cap', next: 'wait' };
  }
  return { send: true };
}

/** An address or its whole domain stands on the list. */
export function isOnDoNotContact(
  address: string,
  list: readonly { kind: 'address' | 'domain'; value: string }[],
): boolean {
  const plain = address.trim().toLowerCase();
  const domain = plain.split('@').at(-1) ?? '';
  return list.some(({ kind, value }) => {
    const entry = value.trim().toLowerCase().replace(/^@/, '');
    return kind === 'address' ? entry === plain : domain === entry || domain.endsWith(`.${entry}`);
  });
}
