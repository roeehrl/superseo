/** The queue turn of a product, which makes the tasks of the day. Chapter 22 section 3. */
import { scheduledTurn } from '@superseo/agents';
import { z } from 'zod';
import { defineJob } from '../define.ts';

export default defineJob({
  kind: 'run.supervisor_turn',
  payload: z.object({ org_id: z.uuid(), product_id: z.uuid() }),
  async run({ agents }, { org_id, product_id }) {
    await scheduledTurn(agents, { orgId: org_id, productId: product_id });
  },
});
