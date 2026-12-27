/** The notice of a record, and until when a person left it. That is a mark on the notice: the record goes on as it was. */
import type { Actor } from '@superseo/api-contract/ops';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { endStates } from '../connected_events/notices.ts';

export interface LeftUntil {
  readonly until: Date;
  readonly by: Actor | null;
}

export async function leftUntil(
  ctx: ReadContext,
  recordKind: 'approval' | 'standing_approval',
  ids: readonly string[],
): Promise<ReadonlyMap<string, LeftUntil>> {
  if (ids.length === 0) return new Map();
  const rows = await ctx.trx
    .selectFrom('notifications')
    .select(['record_id', 'snoozed_until', 'snoozed_by', 'snoozed_via_login_id'])
    .where('org_id', '=', ctx.orgId)
    .where('record_kind', '=', recordKind)
    .where('record_id', 'in', [...ids])
    .where('state', '=', 'snoozed')
    .where('snoozed_until', '>', ctx.now)
    .orderBy('snoozed_until')
    .execute();
  const named = await actorsOf(
    ctx,
    rows.map((row) => ({ by: row.snoozed_by, via: row.snoozed_via_login_id })),
  );
  return new Map(
    rows.flatMap((row) =>
      row.snoozed_until === null
        ? []
        : [
            [
              row.record_id,
              { until: row.snoozed_until, by: named({ by: row.snoozed_by, via: row.snoozed_via_login_id }) },
            ] as const,
          ],
    ),
  );
}

export interface OpenNotice {
  readonly notification_id: string;
  readonly event: string;
  readonly urgency: 'stop' | 'needs_you';
}

/**
 * The open notice of each record that asks a person for something, which is one that `notification.snooze` takes. Of
 * two the one that a person left until a day comes first, as `leftUntil` shows it, then a stop, then the newest.
 */
export async function openNotices(
  ctx: ReadContext,
  recordKind: 'approval' | 'standing_approval',
  ids: readonly string[],
): Promise<ReadonlyMap<string, OpenNotice>> {
  if (ids.length === 0) return new Map();
  const rows = await ctx.trx
    .selectFrom('notifications')
    .select(['id', 'record_id', 'event', 'urgency', 'state', 'snoozed_until'])
    .where('org_id', '=', ctx.orgId)
    .where('record_kind', '=', recordKind)
    .where('record_id', 'in', [...ids])
    .where('state', 'not in', [...endStates])
    .where('urgency', 'in', ['stop', 'needs_you'])
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  const rank = ({ state, snoozed_until, urgency }: (typeof rows)[number]): number =>
    state === 'snoozed' && snoozed_until !== null && snoozed_until > ctx.now ? 2 : urgency === 'stop' ? 1 : 0;
  const first = rows.toSorted((a, b) => rank(a) - rank(b));
  // The last one that is written for a record stays.
  return new Map(
    first.map(({ id, record_id, event, urgency }) => [
      record_id,
      { notification_id: id, event, urgency: urgency as OpenNotice['urgency'] },
    ]),
  );
}
