/** The end of a standing approval and the word 3 days before it, for the job `standing.expire`. Chapter 21 section 28. */
import { standingLimits } from '@superseo/api-contract/manifest/standing-kinds';
import type { Desk } from './desk.ts';
import { endItself } from './standing-stop.ts';

const day = 86_400_000;
const back = (from: Date, days: number): Date => new Date(from.getTime() - days * day);

/** One standing approval that is due: `standing.ending_soon` 3 days before its end, and its end. */
export async function expireStanding(desk: Desk, id: string): Promise<'ended' | 'ending_soon' | null> {
  const row = await desk.trx
    .selectFrom('standing_approvals')
    .select(['id', 'state', 'ends_at', 'ending_soon_at', 'product_id'])
    .where('org_id', '=', desk.orgId)
    .where('id', '=', id)
    .where('state', 'in', ['active', 'paused'])
    .forUpdate()
    .executeTakeFirst();
  if (row === undefined) return null;
  if (row.ends_at <= desk.now) {
    await endItself(desk, id, { reason: 'Its date passed' });
    return 'ended';
  }
  if (row.ending_soon_at !== null || back(row.ends_at, standingLimits.ending_soon_days) > desk.now)
    return null;
  await desk.trx
    .updateTable('standing_approvals')
    .set({ ending_soon_at: desk.now })
    .where('org_id', '=', desk.orgId)
    .where('id', '=', id)
    .execute();
  await desk.call.emit({
    name: 'standing.ending_soon',
    record: { kind: 'standing_approval', id },
    product_id: row.product_id,
    state_before: row.state,
    state_after: row.state,
    params: { ends_at: row.ends_at.toISOString() },
  });
  return 'ending_soon';
}
