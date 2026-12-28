/** The records that more than one drawing shows. */
import type { DiagramNodeRow } from '@superseo/api-contract/ops/main/product';
import type { ReadContext } from '../../../context.ts';
import type { DiagramSource } from './drawing.ts';

/** The items that somebody accepted, by a person or by default. What is proposed is not the plan yet. */
export const acceptedStates = ['accepted', 'running', 'done'];

export const readPlanItems = (ctx: ReadContext, productId: string) =>
  ctx.trx
    .selectFrom('plan_items')
    .select(['id', 'title', 'state', 'surface', 'audience_id', 'venue_id'])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('state', 'in', acceptedStates)
    .orderBy('created_at')
    .orderBy('id')
    .execute();

export interface Place {
  readonly id: string;
  readonly name: string;
  readonly network: string;
  readonly community: string | null;
  readonly url: string | null;
  readonly hosts: readonly string[];
  readonly self_promotion: string | null;
  readonly route: DiagramNodeRow['route'];
  readonly text_tier: DiagramNodeRow['text_tier'];
}

/** The places of the platform's rulebook with these ids, by their names. */
export async function placesById(
  ctx: ReadContext,
  ids: readonly (string | null)[],
): Promise<ReadonlyMap<string, Place>> {
  const wanted = [...new Set(ids.filter((id): id is string => id !== null))];
  if (wanted.length === 0) return new Map();
  const rows = await ctx.trx
    .selectFrom('venues')
    .select([
      'id',
      'name',
      'network',
      'community',
      'url',
      'hosts',
      'self_promotion',
      'post_route',
      'text_tier',
    ])
    .where('id', 'in', wanted)
    .orderBy('name')
    .orderBy('id')
    .execute();
  return new Map(
    rows.map(({ post_route: route, text_tier, ...row }) => [
      row.id,
      {
        ...row,
        route: route === 'none' ? null : (route as Place['route']),
        text_tier: text_tier as Place['text_tier'],
      },
    ]),
  );
}

/** The pages at each place that AI answers cite, which is why the place is in the plan. */
export async function sourcesOfPlaces(
  ctx: ReadContext,
  productId: string,
  placeIds: readonly string[],
): Promise<ReadonlyMap<string, DiagramSource[]>> {
  if (placeIds.length === 0) return new Map();
  const rows = await ctx.trx
    .selectFrom('cited_sources')
    .select(['id', 'host', 'url', 'venue_id'])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('venue_id', 'in', [...placeIds])
    .orderBy('created_at', 'desc')
    .orderBy('id')
    .execute();
  const found = new Map<string, DiagramSource[]>();
  for (const { id, host, url, venue_id } of rows) {
    if (venue_id === null) continue;
    const list = found.get(venue_id) ?? [];
    if (list.length < 10) list.push({ kind: 'cited_source', id, name: host, url });
    found.set(venue_id, list);
  }
  return found;
}
