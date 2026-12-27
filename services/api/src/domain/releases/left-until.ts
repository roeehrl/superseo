/** Until when a person left the notice of a record. It is a mark on the notice: the record goes on as it was. */
import type { Actor } from '@superseo/api-contract/ops';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';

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
