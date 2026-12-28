/** The placement of an item that left through an API: from now on it is watched as one. Chapter 21 section 9. */

import { readFacts } from '@superseo/api/domain/release/facts';
import { aboutRow } from '@superseo/api/domain/release/rows';
import { type ApprovalRow, promotes } from '@superseo/api/release';
import type { WriteContext } from '../api.ts';

export interface Placed {
  readonly url: string;
  /** The provider's own id of the post, the reply or the change. */
  readonly provider_ref?: string | null;
  /** True where the address is shared with others, as that of a store listing is. */
  readonly is_shared_url?: boolean;
  /** The placement in whose thread this one is a reply. */
  readonly parent_placement_id?: string | null;
}

/** Records it once. An address that is a placement already answers with that one. */
export async function recordSent(ctx: WriteContext, row: ApprovalRow, placed: Placed): Promise<string> {
  const { trx, orgId, now } = ctx;
  const { product_id, venue_id, route } = row;
  if (venue_id === null || route === null)
    throw new Error(`${row.id} names no place, so it has no placement`);
  const { url, provider_ref = null, is_shared_url = false, parent_placement_id = null } = placed;
  const facts = await readFacts(trx, orgId, aboutRow(row));
  const link_id = facts.version?.link_id ?? null;
  const made = await trx
    .insertInto('placements')
    .values({
      id: ctx.ids.next(),
      org_id: orgId,
      product_id,
      campaign_id: row.campaign_id,
      task_id: row.task_id,
      draft_version_id: row.draft_version_id,
      approval_id: row.id,
      venue_id,
      account_id: row.account_id,
      parent_placement_id,
      route,
      url,
      is_shared_url,
      provider_ref,
      is_promotional: await promotes(trx, orgId, facts),
      posted_by_kind: 'platform',
      posted_at: now,
    })
    .onConflict((oc) => oc.columns(['org_id', 'url']).where('is_shared_url', '=', false).doNothing())
    .returning('id')
    .executeTakeFirst();
  if (made === undefined) {
    const known = await trx
      .selectFrom('placements')
      .select('id')
      .where('org_id', '=', orgId)
      .where('url', '=', url)
      .where('is_shared_url', '=', false)
      .executeTakeFirstOrThrow();
    return known.id;
  }
  await ctx.created({ table: 'placements', id: made.id, state: 'recorded', product_id });
  if (link_id !== null) {
    await trx
      .updateTable('links')
      .set({ placement_id: made.id })
      .where('org_id', '=', orgId)
      .where('id', '=', link_id)
      .where('placement_id', 'is', null)
      .execute();
  }
  return made.id;
}
