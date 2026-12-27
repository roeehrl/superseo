/** One person's quiet hours, digest and review day, with what comes next. Chapter 05 section 6.4. */

import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { addDays, localTime, momentOf, weekdayOf } from '../release/zone.ts';
import { type NoticeReader, startingTimes } from './reader.ts';

export const weekdays = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;
export type Weekday = (typeof weekdays)[number];

interface Times {
  readonly zone: string;
  readonly digestAt: string;
  readonly reviewDay: Weekday;
  readonly isSent: boolean;
}

/** `07:30:00`, as a column of the type `time` gives it, is shown as `07:30`. */
const short = (time: string): string => time.slice(0, 5);

/** The next days on which the digest goes out and the review is due. `isSent`: today's has gone out already. */
export function nextTimes(
  now: Date,
  { zone, digestAt, reviewDay, isSent }: Times,
): { digest_at: Date; review_on: string } {
  const [hours, minutes] = digestAt.split(':').map(Number);
  const at = (hours ?? 0) * 60 + (minutes ?? 0);
  const today = localTime(now, zone).date;
  const isOver = isSent || momentOf({ date: today, minutes: at }, zone) <= now;
  const first = isOver ? addDays(today, 1) : today;
  const days = (weekdays.indexOf(reviewDay) + 1 - weekdayOf(first) + 7) % 7;
  return { digest_at: momentOf({ date: first, minutes: at }, zone), review_on: addDays(first, days) };
}

/**
 * Whether the person had their digest today: there is one a day, also when its time is moved to later on that
 * day (05 section 6.4). A digest leaves a row for each notice in it, whose `due_at` is the time it was for.
 */
async function hadDigest(ctx: ReadContext, { membership_id, zone }: NoticeReader): Promise<boolean> {
  const midnight = momentOf({ date: localTime(ctx.now, zone).date, minutes: 0 }, zone);
  const row = await ctx.trx
    .selectFrom('notification_deliveries')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('membership_id', '=', membership_id)
    .where('channel', '=', 'digest')
    .where('due_at', '>=', midnight)
    .whereRef('due_at', '<=', 'sent_at')
    .limit(1)
    .executeTakeFirst();
  return row !== undefined;
}

/** What waits for the person's next digest goes to its new time, after they changed their times. */
export async function moveDigest(ctx: ReadContext, reader: NoticeReader): Promise<void> {
  const { next_digest_at } = await showSchedule(ctx, reader);
  if (next_digest_at === null) return;
  await sql`select app.move_digest(${reader.membership_id}::uuid, ${next_digest_at}::timestamptz)`.execute(
    ctx.trx,
  );
}

export async function showSchedule(ctx: ReadContext, reader: NoticeReader) {
  const { schedule, zone } = reader;
  const digestAt = short(schedule?.digest_at ?? startingTimes.digest_at);
  const reviewDay = (schedule?.review_day ?? startingTimes.review_day) as Weekday;
  const next = nextTimes(ctx.now, {
    zone,
    digestAt,
    reviewDay,
    isSent: await hadDigest(ctx, reader),
  });
  const digestOn = schedule?.digest_on ?? true;
  const review = await ctx.trx
    .selectFrom('weekly_reviews')
    .select(['opened_at', 'closed_at'])
    .where('org_id', '=', ctx.orgId)
    .where('membership_id', '=', reader.membership_id)
    .where('closed_at', 'is not', null)
    .orderBy('closed_at', 'desc')
    .limit(1)
    .executeTakeFirst();
  const from = schedule?.quiet_from ?? null;
  const until = schedule?.quiet_until ?? null;
  return {
    quiet_hours: from === null || until === null ? null : { from: short(from), until: short(until) },
    time_zone: zone,
    time_zone_is_own: schedule?.time_zone === zone,
    digest_on: digestOn,
    digest_at: digestAt,
    digest_at_is_own: schedule?.digest_at != null,
    next_digest_at: digestOn ? next.digest_at : null,
    review_day: reviewDay,
    review_day_is_own: schedule?.review_day != null,
    next_review_on: next.review_on,
    last_review:
      review?.closed_at == null ? null : { opened_at: review.opened_at, closed_at: review.closed_at },
  };
}
