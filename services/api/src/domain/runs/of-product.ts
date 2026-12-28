/** A run that a record names. An agent of one product reaches nothing of another: chapter 26 section 5. */
import { refuse } from '@superseo/api-contract/ops';
import type { ReadContext } from '../../context.ts';

/** The run of this product, or one that works for the whole organization. Any other is not there. */
export async function runOfProduct(
  ctx: Pick<ReadContext, 'trx' | 'orgId'>,
  id: string,
  productId: string | null,
) {
  const run = await ctx.trx
    .selectFrom('runs')
    .select(['id', 'agent_type', 'product_id', 'parent_run_id'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (run === undefined || (run.product_id !== null && run.product_id !== productId))
    throw refuse.notFound('run');
  return run;
}
