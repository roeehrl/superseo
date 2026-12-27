/** "Leave it until". Chapter 05 section 6.2, chapter 28 section 8.2, chapter 21 section 27. */
import { noticeTimes } from '@superseo/api-contract/manifest/notices';
import { type Actor, refuse } from '@superseo/api-contract/ops';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { addDays, localTime, momentOf } from '../release/zone.ts';
import { type NoticeReader, startingTimes } from './reader.ts';

const day = 86_400_000;

/**
 * The moment at which the nudges start again: the time of the person's digest on that day. A nudge of a stop
 * is never held by quiet hours, so the first minute of the day would wake them.
 */
export function leaveUntil(now: Date, date: string, { zone, schedule }: NoticeReader): Date {
  const most = noticeTimes.snooze_max_days;
  const [hours = 0, minutes = 0] = (schedule?.digest_at ?? startingTimes.digest_at).split(':').map(Number);
  const at = momentOf({ date, minutes: hours * 60 + minutes }, zone);
  if (at <= now || date > addDays(localTime(now, zone).date, most)) {
    throw refuse.invalid('until', `Give a day after today, ${most} days ahead at most.`);
  }
  // The last day may begin its digest later in the day than it is now.
  return new Date(Math.min(at.getTime(), now.getTime() + most * day));
}

export interface LeftUntil {
  readonly notification_id: string;
  readonly by: Actor | null;
  readonly until: Date;
}

/**
 * Who left the notices of these records, and until when, by the id of the record. Every screen that shows
 * such a thing says so (28 section 8.2), so the operations that answer the thing ask here.
 */
export async function leftUntilOf(
  ctx: ReadContext,
  recordKind: string,
  recordIds: readonly string[],
): Promise<ReadonlyMap<string, LeftUntil>> {
  if (recordIds.length === 0) return new Map();
  const rows = await ctx.trx
    .selectFrom('notifications')
    .select(['id', 'record_id', 'snoozed_until', 'snoozed_by', 'snoozed_via_login_id'])
    .where('org_id', '=', ctx.orgId)
    .where('record_kind', '=', recordKind)
    .where('record_id', 'in', [...new Set(recordIds)])
    .where('state', '=', 'snoozed')
    .where('snoozed_until', '>', ctx.now)
    .orderBy('snoozed_until')
    .execute();
  const ref = (row: (typeof rows)[number]) => ({ by: row.snoozed_by, via: row.snoozed_via_login_id });
  const named = await actorsOf(ctx, rows.map(ref));
  // Of two notices of one record, the one that is left longer.
  return new Map(
    rows.flatMap((row) =>
      row.snoozed_until === null
        ? []
        : [[row.record_id, { notification_id: row.id, by: named(ref(row)), until: row.snoozed_until }]],
    ),
  );
}
