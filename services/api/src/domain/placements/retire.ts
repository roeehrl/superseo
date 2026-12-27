/** A link that is not used any more. Chapter 15 section 9.2. */
import type { ReadContext, WriteContext } from '../../context.ts';
import { findLink } from './links.ts';

export async function wouldRetire(ctx: ReadContext, id: string): Promise<{ what: string }> {
  const link = await findLink(ctx, id);
  if (link.retired_at !== null) return { what: `${link.url} is retired already, so nothing changes.` };
  const carried = link.placement_url === null ? '' : ` The post at ${link.placement_url} carries it.`;
  if (link.form === 'short')
    return {
      what: `${link.url} stops leading to ${link.destination}, for everybody who follows it.${carried} It does not come back, and its tag is never used again.`,
    };
  if (link.form === 'store_token')
    return {
      what: `The token ${link.tag} is not given out any more, and its channel can have a new one. Links that are out with it still open the listing, because the platform does not stand between.`,
    };
  return {
    what: `${link.tag} is not given out any more. The address itself still opens, because it is that of the page and the platform does not stand between.${carried}`,
  };
}

export async function retireLink(ctx: WriteContext, id: string): Promise<void> {
  const link = await findLink(ctx, id, true);
  if (link.retired_at !== null) {
    ctx.unchanged();
    return;
  }
  await ctx.trx
    .updateTable('links')
    .set({
      retired_at: ctx.now,
      retired_by: ctx.who.membership_id,
      retired_via_login_id: ctx.who.login_id,
    })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', link.id)
    .execute();
  ctx.record({ kind: 'link', id: link.id, name: link.tag, product_id: link.product_id });
}
