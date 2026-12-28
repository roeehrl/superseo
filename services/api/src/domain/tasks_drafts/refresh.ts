/** Prepares the queue again before the next morning's turn. Chapter 20 section 3, chapter 22 section 3. */
import { askSupport, type InputOf, refuse } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/queue';
import type { WriteContext } from '../../context.ts';
import { readSwitches } from '../../pipeline/switches.ts';

type RefreshInput = InputOf<(typeof contracts)['operations']['queue.refresh']>;

export async function refreshQueue(ctx: WriteContext, input: RefreshInput) {
  const { on, agentsPaused } = await readSwitches(ctx.trx, ctx.orgId);
  if (!ctx.hard.agents || on.has('kill.org_agents'))
    throw refuse.paused(`Agents are stopped for now. ${askSupport}`);
  if (agentsPaused)
    throw refuse.paused('All agents are paused, so nobody prepares the queue.', {
      operation: 'org.agents_resume',
      screen: 'Control',
    });

  const wanted = input.product_id ?? ctx.productId;
  const rows = await ctx.trx
    .selectFrom('products')
    .leftJoin('agents', (join) =>
      join
        .onRef('agents.org_id', '=', 'products.org_id')
        .onRef('agents.product_id', '=', 'products.id')
        .on('agents.kind', '=', 'supervisor')
        .on('agents.removed_at', 'is', null),
    )
    .select([
      'products.id',
      'products.name',
      'products.state',
      'products.paused',
      'agents.id as agent_id',
      'agents.paused as agent_paused',
    ])
    .where('products.org_id', '=', ctx.orgId)
    .$if(wanted !== null, (query) => query.where('products.id', '=', wanted))
    .$if(wanted === null, (query) => query.where('products.state', '!=', 'archived'))
    .orderBy('products.name')
    .orderBy('products.id')
    .execute();
  const only = wanted === null ? undefined : rows[0];
  if (wanted !== null && only === undefined) throw refuse.notFound('product');
  if (only?.state === 'archived') throw refuse.state('archived', 'It has no queue.');
  if (only?.paused === true) throw refuse.paused(`${only.name} is paused.`, { operation: 'product.resume' });
  if (only !== undefined && only.agent_id === null)
    throw refuse.state('no supervisor', `${only.name} has no supervisor yet.`, 'agent.list');
  if (only?.agent_paused === true)
    throw refuse.paused(`The supervisor of ${only.name} is paused.`, { operation: 'agent.resume' });

  const seen = rows.map(({ id, name, paused, agent_id, agent_paused }) => ({
    id,
    name,
    why: paused
      ? 'It is paused'
      : agent_id === null
        ? 'It has no supervisor yet'
        : agent_paused
          ? 'Its supervisor is paused'
          : null,
  }));
  const asked = seen.flatMap(({ id, name, why }) => (why === null ? [{ id, name }] : []));
  for (const { id } of asked) {
    // The same key as that of the morning: a turn that waits already is moved to now, and is not doubled.
    await ctx.enqueue({
      kind: 'run.supervisor_turn',
      payload: { product_id: id },
      key: `run.supervisor_turn:${id}`,
      queue: `supervisor:${id}`,
    });
  }
  const [first] = asked;
  if (first === undefined)
    throw refuse.state('no product', 'No product has a supervisor that works.', 'agent.list');
  if (wanted === null) ctx.record({ kind: 'organization', id: ctx.orgId, name: 'The queue' });
  else ctx.record({ kind: 'product', id: first.id, name: first.name, product_id: first.id });
  ctx.audit({ details: { products: asked.length } });
  return {
    products: asked,
    left_out: seen.flatMap(({ id, name, why }) => (why === null ? [] : [{ id, name, why }])),
    asked_at: ctx.now,
  };
}
