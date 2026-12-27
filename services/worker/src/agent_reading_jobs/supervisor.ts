/** What a job writes in the name of the supervisor, where chapter 21 lets no job do it. */
import type { PlatformAgentCaller, PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';

/** The same call, made by the supervisor of a product as the run `run_id` works for it. */
export function asSupervisor(
  call: PortCall<Trx>,
  operation: string,
  { product_id, run_id }: { readonly product_id: string; readonly run_id: string },
): PortCall<Trx> {
  const caller: PlatformAgentCaller = {
    kind: 'platform_agent',
    server: 'main',
    channel: null,
    orgId: call.orgId ?? '',
    agentType: 'supervisor',
    runId: run_id,
    productId: product_id,
    operations: new Set(),
  };
  return { ...call, caller, operation };
}
