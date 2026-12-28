/** What the plan waits for before a product goes to a place. Chapter 18a section 10.7, chapter 21 section 3. */
import type { GateStanding } from '@superseo/api-contract/ops';
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { gateDeskOf } from '../tasks_drafts/tasks.ts';
import { gateStateOf, gatesOf, showGates } from './gates.ts';

interface InPlace {
  readonly product_id: string;
  readonly venue_id: string;
}
export const placeKey = ({ product_id, venue_id }: InPlace): string => `${product_id} ${venue_id}`;

/**
 * The gate that holds the open plan item of each product and place, by `placeKey`, as it stands now. Of several the one
 * that holds longest: one that waits for a thing before one that waits for a day. None is in the answer that is open.
 */
export async function gatesInPlaces(
  ctx: ReadContext,
  places: readonly InPlace[],
): Promise<ReadonlyMap<string, GateStanding>> {
  if (places.length === 0) return new Map();
  const { rows } = await sql<InPlace & { campaign_id: string | null; gates: unknown }>`
    select i.product_id, i.venue_id, i.campaign_id, i.gates
    from unnest(${places.map(({ product_id }) => product_id)}::uuid[],
        ${places.map(({ venue_id }) => venue_id)}::uuid[]) as p(product_id, venue_id)
      join plan_items i on i.org_id = ${ctx.orgId} and i.product_id = p.product_id and i.venue_id = p.venue_id
    where i.state in ('proposed', 'accepted', 'running')
    order by i.created_at desc, i.id`.execute(ctx.trx);
  const desk = await gateDeskOf(ctx);
  const found = new Map<string, GateStanding>();
  for (const row of rows) {
    if (found.has(placeKey(row))) continue;
    const gates = await showGates(desk, row, gatesOf(row.gates));
    const { gate_state, blocked_until } = gateStateOf(gates);
    const holds = gates.find(
      ({ state, opens_on }) => state === gate_state && (blocked_until === null || opens_on === blocked_until),
    );
    if (gate_state === 'open' || holds === undefined) continue;
    const { says, state, opens_on, needs } = holds;
    found.set(placeKey(row), { says, state, opens_on, needs });
  }
  return found;
}
