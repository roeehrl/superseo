/** What a request that waits for a yes says of the call that made it. */
import { refuse, type Server } from '@superseo/api-contract/ops';
import type { Trx } from '@superseo/db';

/** The operation that an approval would run. Undefined: there is no such approval in this organization. */
export async function operationAsked(
  trx: Trx,
  server: Server,
  orgId: string | null,
  approvalId: string,
): Promise<string | undefined> {
  const row =
    server === 'admin'
      ? await trx
          .selectFrom('platform_approvals')
          .select('operation')
          .where('id', '=', approvalId)
          .executeTakeFirst()
      : await trx
          .selectFrom('approvals')
          .select('operation')
          .where('org_id', '=', orgId)
          .where('id', '=', approvalId)
          .executeTakeFirst();
  return row?.operation;
}

/**
 * The product of the platform agent that asked. A yes does not widen what the agent may reach, so its limit
 * holds when the request runs, whoever gave the yes. Null: a person asked, or an agent of no one product.
 */
export async function productAsked(
  trx: Trx,
  server: Server,
  orgId: string | null,
  approvalId: string,
): Promise<string | null> {
  if (server === 'admin') return null;
  const row = await trx
    .selectFrom('approvals as asked')
    .leftJoin('runs as run', (join) =>
      join.onRef('run.id', '=', 'asked.asked_run_id').onRef('run.org_id', '=', 'asked.org_id'),
    )
    .select(['asked.asked_by_kind', 'run.id as run_id', 'run.agent_type', 'run.product_id'])
    .where('asked.org_id', '=', orgId)
    .where('asked.id', '=', approvalId)
    .executeTakeFirst();
  if (row?.asked_by_kind !== 'platform_agent') return null;
  if (row.run_id === null) {
    throw refuse.state('approved', 'The run that asked for it is gone. Ask for it again.');
  }
  // The orchestrator works for every product, whatever its run was started about.
  return row.agent_type === 'orchestrator' ? null : row.product_id;
}
