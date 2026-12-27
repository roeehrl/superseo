/** The run whose result a proposal is. Chapter 16 section 14: only a platform agent brings one. */
import { refuse } from '@superseo/api-contract/ops';
import type { ReadContext } from '../../context.ts';

export async function runOf(
  ctx: ReadContext,
  asked: string | null | undefined,
  productId: string,
): Promise<string | null> {
  if (asked !== null && asked !== undefined && ctx.caller.kind !== 'platform_agent') {
    throw refuse.invalid('run_id', "Only the platform's own agents save the result of a run.");
  }
  const id = asked ?? ctx.who.run_id;
  if (id === null) return null;
  const run = await ctx.trx
    .selectFrom('runs')
    .select(['id', 'product_id'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (run === undefined || (run.product_id !== null && run.product_id !== productId)) {
    throw refuse.notFound('run');
  }
  return run.id;
}

/** Who proposed a record: the person who asked, or the agent of the run. */
export const proposerOf = (row: {
  readonly proposed_by: string | null;
  readonly proposed_via_login_id: string | null;
  readonly proposed_run_id: string | null;
}) => ({ by: row.proposed_by, via: row.proposed_via_login_id, run: row.proposed_run_id });
