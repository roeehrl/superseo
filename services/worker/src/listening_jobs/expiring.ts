/**
 * A conversation that nobody answered in the reply window of its place is over: `expired`. Chapter 13 section 5.10,
 * chapter 21 section 25.1. One with a task that somebody works on stays until the task ends.
 */
import { openStates } from '@superseo/api/domain/tasks_drafts/tasks';
import type { JobContext } from '../context.ts';

const most = 200;

export async function expireOld(ctx: JobContext, org_id: string, product_id: string): Promise<void> {
  await ctx.inOrg(org_id, async (call) => {
    const rows = await call.trx
      .selectFrom('opportunities as o')
      .select('o.id')
      .where('o.org_id', '=', org_id)
      .where('o.product_id', '=', product_id)
      .where('o.state', 'in', ['new', 'queued'])
      .where('o.stale_at', '<=', call.clock.now())
      .where((eb) =>
        eb.not(
          eb.exists(
            eb
              .selectFrom('tasks as t')
              .select('t.id')
              .whereRef('t.org_id', '=', 'o.org_id')
              .whereRef('t.opportunity_id', '=', 'o.id')
              .where('t.state', 'in', [...openStates]),
          ),
        ),
      )
      .orderBy('o.stale_at')
      .limit(most)
      .forUpdate('o')
      .skipLocked()
      .execute();
    for (const { id } of rows) {
      await ctx.ports.machines.transition(call, { table: 'opportunities', id, to: 'expired' });
      await call.trx
        .updateTable('opportunities')
        .set({ freshness: 'stale' })
        .where('org_id', '=', org_id)
        .where('id', '=', id)
        .execute();
    }
  });
}
