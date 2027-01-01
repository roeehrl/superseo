/** The queue turn of a product, which makes the tasks of the day. Chapter 22 section 3. */
import { scheduledTurn } from '@superseo/agents';
import { z } from 'zod';
import { defineJob } from '../define.ts';
import { prepareProduct } from '../preparation/tasks.ts';

export default defineJob({
  kind: 'run.supervisor_turn',
  payload: z.object({ org_id: z.uuid(), product_id: z.uuid(), prepare_only: z.boolean().optional() }),
  async run(ctx, { org_id, product_id, prepare_only }) {
    // A preparation pass reads held work without starting a model turn or sending it.
    if (prepare_only) {
      await prepareProduct(ctx, org_id, product_id);
      return undefined;
    }
    const { agents } = ctx;
    await scheduledTurn(agents, { orgId: org_id, productId: product_id });
  },
});
