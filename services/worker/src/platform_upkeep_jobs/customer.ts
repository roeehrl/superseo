/**
 * Queues the deletion of the organization's customer record at NimerPay when the organization is deleted (D47,
 * plan §4.4). Always queued regardless of `billing_ref`: an open checkout page may have created a customer that
 * no event reported yet. The job belongs to the platform (`organization_id`, not `org_id`) and outlives the rows.
 */
import type { JobContext } from '../context.ts';

export function forgetCustomer(ctx: Pick<JobContext, 'asPlatform'>, orgId: string): Promise<void> {
  return ctx.asPlatform((call) =>
    call.enqueue({
      kind: 'billing.forget',
      payload: { organization_id: orgId },
      key: `billing.forget:${orgId}`,
    }),
  );
}
