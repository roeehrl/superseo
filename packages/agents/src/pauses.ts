/** What holds the runs of an organization now. A pause is no state: it lies over the runs. Chapter 21 section 25.1. */
import { askSupport } from '@superseo/api-contract/ops';
import type { Trx } from '@superseo/db';

/** Each stops every step of an organization's agents. */
const switchKeys = ['kill.org_agents', 'read_only', 'abuse.suspend'];

export interface PausedBy {
  readonly by: 'platform' | 'organization' | 'product' | 'agent';
  readonly text: string;
  /** What lifts it, on the main server. */
  readonly operation?: 'org.agents_resume' | 'product.resume' | 'agent.resume';
}

export async function pausedBy(
  trx: Trx,
  of: { readonly orgId: string; readonly productId: string | null; readonly agentId: string | null },
  /** `AGENTS` of the configuration, the hard form of the switch. */
  agentsOn: boolean,
): Promise<PausedBy | null> {
  const { orgId, productId, agentId } = of;
  const stopped: PausedBy = {
    by: 'platform',
    text: `The agents of this organization are stopped by the platform. ${askSupport}`,
  };
  if (!agentsOn) return stopped;
  const on = await trx
    .selectFrom('feature_switches')
    .select('key')
    .where('is_on', '=', true)
    .where('mailbox_id', 'is', null)
    .where('key', 'in', switchKeys)
    .where((eb) => eb.or([eb('org_id', 'is', null), eb('org_id', '=', orgId)]))
    .executeTakeFirst();
  if (on !== undefined) return stopped;
  const settings = await trx
    .selectFrom('org_settings')
    .select('agents_paused')
    .where('org_id', '=', orgId)
    .executeTakeFirst();
  if (settings?.agents_paused === true) {
    return {
      by: 'organization',
      text: 'The agents of this organization are paused.',
      operation: 'org.agents_resume',
    };
  }
  if (productId !== null) {
    const product = await trx
      .selectFrom('products')
      .select(['name', 'paused'])
      .where('org_id', '=', orgId)
      .where('id', '=', productId)
      .executeTakeFirst();
    if (product?.paused === true)
      return { by: 'product', text: `${product.name} is paused.`, operation: 'product.resume' };
  }
  const agent =
    agentId === null
      ? undefined
      : await trx
          .selectFrom('agents')
          .select(['kind', 'paused'])
          .where('org_id', '=', orgId)
          .where('id', '=', agentId)
          .executeTakeFirst();
  if (agent?.paused === true) {
    return { by: 'agent', text: 'This agent is paused.', operation: 'agent.resume' };
  }
  // A subagent works for the supervisor of its product, and a pause of that one holds both.
  if (productId !== null && agent?.kind !== 'supervisor' && agent?.kind !== 'orchestrator') {
    const supervisor = await trx
      .selectFrom('agents')
      .select('paused')
      .where('org_id', '=', orgId)
      .where('product_id', '=', productId)
      .where('kind', '=', 'supervisor')
      .executeTakeFirst();
    if (supervisor?.paused === true) {
      return {
        by: 'agent',
        text: 'The supervisor of this product is paused, and its subagents with it.',
        operation: 'agent.resume',
      };
    }
  }
  return null;
}
