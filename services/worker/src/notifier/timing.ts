/** The times of chapter 28 section 8.1 and 8.2, as pure functions of a rule and the moments of a notice. */
import { noticeTimes } from '@superseo/api-contract/manifest/notices';
import { addDays, localTime, minutesOf, momentOf } from './zone.ts';

export const minute = 60_000;
export const hour = 60 * minute;

export interface NudgeTimes {
  readonly urgency: string;
  readonly nudge_after_minutes: readonly number[];
  readonly nudge_every_minutes: number | null;
  readonly nudge_before_end_minutes: number | null;
}

export interface NoticeTimes {
  readonly created_at: Date;
  readonly snoozed_until: Date | null;
}

/**
 * What the times of a notice are counted from: when it was made, or when "Leave it until" ended, because on
 * that date the nudges start again.
 */
export function startOf(notice: NoticeTimes, now: Date): Date {
  const { created_at, snoozed_until } = notice;
  return snoozed_until !== null && snoozed_until > created_at && snoozed_until <= now
    ? snoozed_until
    : created_at;
}

/** The next nudge after `after`, or null when there is none. */
export function nextNudge(rule: NudgeTimes, start: Date, endsAt: Date | null, after: Date): Date | null {
  if (rule.urgency === 'fyi') return null;
  const found: number[] = [];
  const from = start.getTime();
  const later = after.getTime();
  for (const minutes of rule.nudge_after_minutes) found.push(from + minutes * minute);
  if (rule.nudge_every_minutes !== null) {
    const every = rule.nudge_every_minutes * minute;
    const last = Math.max(from, ...found);
    // Once a day is counted from the notice itself, so that the step after 24 hours falls on a nudge.
    let turn = Math.floor((Math.max(last, later) - from) / every) + 1;
    while (from + turn * every <= Math.max(last, later)) turn += 1;
    found.push(from + turn * every);
  }
  if (rule.nudge_before_end_minutes !== null && endsAt !== null) {
    found.push(endsAt.getTime() - rule.nudge_before_end_minutes * minute);
  }
  const next = found.filter((at) => at > later).sort((a, b) => a - b)[0];
  return next === undefined ? null : new Date(next);
}

/**
 * The next nudge of a notice whose thing may end at another time by now, or no longer by itself. The one nudge
 * of a `needs_you` hangs on that end: one that was planned for an end that is gone is dropped, and one that is
 * due stays due. The times of a `stop` are counted from the notice alone, and stay as they are.
 */
export function nudgeNow(
  rule: NudgeTimes,
  start: Date,
  endsAt: Date | null,
  planned: Date | null,
  now: Date,
): Date | null {
  if (rule.nudge_before_end_minutes === null) return planned;
  const next = nextNudge(rule, start, endsAt, now);
  if (next !== null || planned === null || endsAt === null) return next;
  // Its end is less than a nudge's distance away, and the nudge was not sent yet.
  return planned <= now ? planned : now;
}

export interface QuietHours {
  readonly quiet_from: string | null;
  readonly quiet_until: string | null;
  readonly zone: string;
}

/** The moment at which something of the urgency `needs_you` may reach the person: now, or when quiet hours end. */
export function afterQuiet(at: Date, { quiet_from, quiet_until, zone }: QuietHours): Date {
  if (quiet_from === null || quiet_until === null) return at;
  const from = minutesOf(quiet_from);
  const until = minutesOf(quiet_until);
  if (from === until) return at;
  const { date, minutes } = localTime(at, zone);
  if (from < until) {
    return minutes >= from && minutes < until ? momentOf({ date, minutes: until }, zone) : at;
  }
  if (minutes >= from) return momentOf({ date: addDays(date, 1), minutes: until }, zone);
  return minutes < until ? momentOf({ date, minutes: until }, zone) : at;
}

/** When a needs_you gets an email of its own: 48 hours before it ends, or at once inside them. Null: never. */
export function emailTime(at: Date, endsAt: Date | null): Date | null {
  if (endsAt === null || endsAt <= at) return null;
  const opens = endsAt.getTime() - noticeTimes.email_at_once_within_hours * hour;
  return new Date(Math.max(opens, at.getTime()));
}

/** How long a mail or a push that the service did not take is tried, and the pause before the next try. */
export const triedFor = { email: 24 * hour, push: hour } as const;
export function nextTry(channel: keyof typeof triedFor, dueAt: Date, now: Date): Date | null {
  const age = Math.max(0, now.getTime() - dueAt.getTime());
  if (age >= triedFor[channel]) return null;
  return new Date(now.getTime() + Math.min(hour, Math.max(minute, age / 2)));
}
