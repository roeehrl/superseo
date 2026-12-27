/**
 * The Analyst's daily read of the rolling 28 days to yesterday, between two readings. Chapter 15 section 5. A day
 * of a product is read once, however often the job runs. A pause of the product holds it, and a budget that is
 * spent leaves the day out: the next one reads the same window but for a day.
 */
import { z } from 'zod';
import { startOnce } from '../agent_runs/index.ts';
import { addDays, localTime } from '../api.ts';
import { defineJob } from '../define.ts';

const windowDays = 28;

export default defineJob({
  kind: 'run.analyst_daily',
  payload: z.object({ org_id: z.uuid(), product_id: z.uuid() }),
  async run(ctx, { org_id, product_id }) {
    const product = await ctx.inOrg(org_id, ({ trx }) =>
      trx
        .selectFrom('products as p')
        .innerJoin('organizations as o', 'o.id', 'p.org_id')
        .select(['p.state', 'o.time_zone'])
        .where('p.org_id', '=', org_id)
        .where('p.id', '=', product_id)
        .executeTakeFirst(),
    );
    // It was archived or deleted since the schedule found it.
    if (product === undefined || ['registered', 'archived'].includes(product.state)) return undefined;
    const to = addDays(localTime(ctx.now, product.time_zone).date, -1);
    const started = await startOnce(ctx, {
      agent_type: 'analyst',
      brief: { window: { from: addDays(to, 1 - windowDays), to } },
      org_id,
      product_id,
      trigger: 'schedule',
      key: `${ctx.kind}:${product_id}:${to}`,
    });
    if ('waits' in started) return started.waits;
    if ('refused' in started) {
      ctx.log.info({ org_id, product_id, because: started.refused }, 'The day is not read');
    }
    return undefined;
  },
});
