/**
 * Opens the weekly round of a prompt set, and the extra rounds that a person asked for. Chapter 10 section 4.2,
 * chapter 21 section 18. The work is in src/sampling_round_jobs/plan.ts.
 */
import { z } from 'zod';
import { type AnyJob, defineJob } from '../define.ts';
import { planRounds } from '../sampling_round_jobs/plan.ts';

const job: AnyJob = defineJob({
  kind: 'sample.round_plan',
  payload: z.object({ org_id: z.uuid(), product_id: z.uuid(), prompt_set_id: z.uuid() }),
  async run(ctx, { org_id, product_id, prompt_set_id }) {
    const rounds = await ctx.inOrg(org_id, (call) => planRounds(ctx, call, { product_id, prompt_set_id }));
    ctx.log.info({ prompt_set_id, rounds }, 'The rounds of a set');
    return undefined;
  },
});
export default job;
