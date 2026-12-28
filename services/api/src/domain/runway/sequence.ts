/** When a sequence that a person released sends its last email. Chapter 14 section 6, chapter 21 section 12. */
import { addDays, localTime, momentOf, weekdayOf } from '../release/zone.ts';
import type { MailboxRow, SequenceRow } from './types.ts';

function later(at: Date, days: number, zone: string, sendsOn: readonly number[]): Date {
  const local = localTime(at, zone);
  let date = addDays(local.date, days);
  // A sending day comes within a week, or the mailbox names none.
  for (let tries = 0; tries < 7 && sendsOn.length > 0 && !sendsOn.includes(weekdayOf(date)); tries += 1) {
    date = addDays(date, 1);
  }
  return date === local.date ? at : momentOf({ date, minutes: local.minutes }, zone);
}

/** Null when nobody in it gets a further step. */
export function lastSend(
  sequence: SequenceRow,
  mailbox: MailboxRow | undefined,
  now: Date,
  zone: string,
): Date | null {
  const days = mailbox?.days ?? [];
  const perDay = Math.max(1, Math.min(sequence.cap_per_day, mailbox?.cap_today || sequence.cap_per_day));
  const start = sequence.not_before !== null && sequence.not_before > now ? sequence.not_before : now;
  let unscheduled = 0;
  let last: Date | null = null;
  for (const { step_sent, next_send_at, planned } of sequence.enrollments) {
    if (step_sent >= sequence.waits.length) continue;
    let at = planned.get(step_sent + 1) ?? next_send_at;
    if (at === null) {
      // It takes its turn behind those who have no time yet either, as many a day as the caps allow.
      at = later(start, Math.floor(unscheduled / perDay), zone, days);
      unscheduled += 1;
    }
    for (let position = step_sent + 2; position <= sequence.waits.length; position += 1) {
      at = planned.get(position) ?? later(at, sequence.waits[position - 1] ?? 0, zone, days);
    }
    if (last === null || at > last) last = at;
  }
  if (last === null) return null;
  const { not_after } = sequence;
  const bounded = not_after !== null && last > not_after ? not_after : last;
  return bounded < now ? now : bounded;
}
