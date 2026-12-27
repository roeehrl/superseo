/** Who wrote a version: the caller that the pipeline knows, never a field of the call. Chapter 24 section 7.1. */
import { refuse } from '@superseo/api-contract/ops';
import { sql } from 'kysely';
import type { WriteContext } from '../../context.ts';

/** The tasks of the model that write a text. The provider of the writer is not the Reviewer's (23 section 10). */
const writing = ['drafter.write', 'drafter.brief', 'outreach.write'];

export async function authorOf(ctx: WriteContext, runId: string | undefined, productId: string) {
  const { caller } = ctx;
  if (caller.kind !== 'platform_agent') {
    if (runId !== undefined)
      throw refuse.invalid('run_id', 'Only an agent of the platform names the run that wrote the text.');
    return {
      author_kind: caller.kind === 'person_agent' ? ('person_agent' as const) : ('person' as const),
      author_id: ctx.who.membership_id,
      author_via_login_id: ctx.who.login_id,
    };
  }
  const run_id = runId ?? caller.runId;
  const run = await ctx.trx
    .selectFrom('runs')
    .select(['agent_type', 'product_id'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', run_id)
    .executeTakeFirst();
  // Its own run is known to the pipeline. Another one is a run for this product.
  if (runId !== undefined && (run === undefined || (run.product_id ?? productId) !== productId))
    throw refuse.notFound('run');
  const step = await ctx.trx
    .selectFrom('run_steps')
    .select('provider')
    .where('org_id', '=', ctx.orgId)
    .where('run_id', '=', run_id)
    .where('provider', 'is not', null)
    .orderBy(sql`task = any(${writing}) desc nulls last`)
    .orderBy('seq', 'desc')
    .limit(1)
    .executeTakeFirst();
  return {
    author_kind: 'platform_agent' as const,
    author_agent_type: run?.agent_type ?? caller.agentType,
    author_provider: step?.provider ?? null,
    run_id: run === undefined ? null : run_id,
  };
}
