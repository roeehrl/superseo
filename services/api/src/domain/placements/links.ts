/** A tagged link as the operations of every group answer it. Chapter 15 section 9, chapter 27 section 13. */
import { type MainData, refuse, type Wire } from '@superseo/api-contract/ops';
import type { Trx } from '@superseo/db';
import { type ActorRef, actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { mustBeThere } from '../../named.ts';
import { isAfter, readCursor } from '../../page.ts';

export type ShownLink = Wire<MainData<'link.get'>>;

export const selectLinks = (trx: Trx, orgId: string) =>
  trx
    .selectFrom('links')
    .leftJoin('products', (join) =>
      join.onRef('products.id', '=', 'links.product_id').onRef('products.org_id', '=', 'links.org_id'),
    )
    .leftJoin('campaigns', (join) =>
      join.onRef('campaigns.id', '=', 'links.campaign_id').onRef('campaigns.org_id', '=', 'links.org_id'),
    )
    .leftJoin('tasks', (join) =>
      join.onRef('tasks.id', '=', 'links.task_id').onRef('tasks.org_id', '=', 'links.org_id'),
    )
    .leftJoin('placements', (join) =>
      join.onRef('placements.id', '=', 'links.placement_id').onRef('placements.org_id', '=', 'links.org_id'),
    )
    .leftJoin('venues', 'venues.id', 'placements.venue_id')
    .selectAll('links')
    .select([
      'products.name as product_name',
      'campaigns.name as campaign_name',
      'tasks.title as task_title',
      'placements.url as placement_url',
      'placements.state as placement_state',
      'venues.id as venue_id',
      'venues.name as venue_name',
      'venues.network as venue_network',
      'venues.community as venue_community',
    ])
    .where('links.org_id', '=', orgId);

export type LinkView = Awaited<ReturnType<ReturnType<typeof selectLinks>['executeTakeFirstOrThrow']>>;

/** The link by its id, held for the change when `lock` is set. */
export async function findLink(ctx: ReadContext, id: string, lock = false): Promise<LinkView> {
  const query = selectLinks(ctx.trx, ctx.orgId).where('links.id', '=', id);
  const link = await (lock ? query.forUpdate('links') : query).executeTakeFirst();
  if (link === undefined) throw refuse.notFound('link');
  ctx.inScope(link.product_id);
  return link;
}

export interface LinkFilter {
  readonly cursor?: string | undefined;
  readonly limit: number;
  readonly link_id?: string | undefined;
  readonly product_id?: string | undefined;
  readonly campaign_id?: string | undefined;
  readonly task_id?: string | undefined;
  readonly placement_id?: string | undefined;
  readonly form?: string | undefined;
  readonly is_retired?: boolean | undefined;
}

/** A page of the links of a filter and one more, in the product of the agent that asks. The newest first. */
export async function listLinks(ctx: ReadContext, filter: LinkFilter): Promise<LinkView[]> {
  await mustBeThere(ctx, filter);
  const { product_id = ctx.productId, link_id, is_retired } = filter;
  let query = selectLinks(ctx.trx, ctx.orgId).where(
    isAfter('links.created_at', 'links.id', readCursor(filter.cursor)),
  );
  if (link_id !== undefined) query = query.where('links.id', '=', link_id);
  if (product_id !== null) query = query.where('links.product_id', '=', product_id);
  for (const name of ['campaign_id', 'task_id', 'placement_id', 'form'] as const) {
    const value = filter[name];
    if (value !== undefined) query = query.where(`links.${name}`, '=', value);
  }
  if (is_retired !== undefined) query = query.where('links.retired_at', is_retired ? 'is not' : 'is', null);
  return query
    .orderBy('links.created_at', 'desc')
    .orderBy('links.id', 'desc')
    .limit(filter.limit + 1)
    .execute();
}

const refsOf = (row: LinkView): { minted: ActorRef; retired: ActorRef } => ({
  minted: { by: row.minted_by, via: row.minted_via_login_id, run: row.minted_run_id },
  retired: { by: row.retired_by, via: row.retired_via_login_id },
});

const named = (id: string | null, name: string | null) =>
  id === null || name === null ? null : { id, name };

export async function showLinks(
  ctx: ReadContext,
  rows: readonly LinkView[],
): Promise<(row: LinkView) => ShownLink> {
  const actor = await actorsOf(
    ctx,
    rows.flatMap((row) => Object.values(refsOf(row))),
  );
  return (row) => {
    const refs = refsOf(row);
    return {
      id: row.id,
      product: named(row.product_id, row.product_name),
      campaign: named(row.campaign_id, row.campaign_name),
      task:
        row.task_id === null || row.task_title === null ? null : { id: row.task_id, title: row.task_title },
      placement:
        row.placement_id === null ||
        row.placement_url === null ||
        row.venue_id === null ||
        row.venue_name === null ||
        row.venue_network === null
          ? null
          : {
              id: row.placement_id,
              url: row.placement_url,
              state: row.placement_state as NonNullable<ShownLink['placement']>['state'],
              place: {
                id: row.venue_id,
                name: row.venue_name,
                network: row.venue_network,
                community: row.venue_community,
              },
            },
      form: row.form as ShownLink['form'],
      tag: row.tag,
      destination: row.destination,
      parameters: row.parameters as Record<string, string>,
      url: row.url,
      short_host: row.short_host,
      store: row.store as ShownLink['store'],
      channel: row.channel,
      minted: { by: actor(refs.minted), at: row.created_at },
      retired: row.retired_at === null ? null : { by: actor(refs.retired), at: row.retired_at },
    };
  };
}

export const showLink = async (ctx: ReadContext, row: LinkView): Promise<ShownLink> =>
  (await showLinks(ctx, [row]))(row);
