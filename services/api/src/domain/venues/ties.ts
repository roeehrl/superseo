/** A product's tie to a place: `product_venues`. Chapter 13 section 3, chapter 21 section 25. */
import type { ProductVenueState } from '@superseo/api-contract/manifest/machines/product_venue';
import { refuse } from '@superseo/api-contract/ops';
import type { ProductVenue } from '@superseo/api-contract/ops/main/venue';
import { sql } from 'kysely';
import { actorsOf } from '../../actors.ts';
import type { ReadContext, WriteContext } from '../../context.ts';
import { type Entry, refOf } from './entry.ts';
import { expectListing, listingKindOf } from './listing-row.ts';
import { accountRef, mondayOf } from './pacing.ts';

/** The ties of these places, for the product that is named or for every one that the caller may see. */
export async function tiesOf(
  ctx: ReadContext,
  where: { readonly venue_ids: readonly string[]; readonly product_id: string | null },
): Promise<ReadonlyMap<string, ProductVenue[]>> {
  const ties = new Map<string, ProductVenue[]>();
  if (where.venue_ids.length === 0) return ties;
  const product = where.product_id ?? ctx.productId;
  const monday = await mondayOf(ctx);
  const rows = await ctx.trx
    .selectFrom('product_venues as tie')
    .innerJoin('venues as venue', 'venue.id', 'tie.venue_id')
    .leftJoin('accounts as account', (join) =>
      join.onRef('account.org_id', '=', 'tie.org_id').onRef('account.id', '=', 'tie.account_id'),
    )
    .selectAll('tie')
    .select([
      'venue.name',
      'venue.network',
      'venue.community',
      'account.handle',
      'account.label',
      sql<number>`(select count(*)::int from placements p where p.org_id = tie.org_id
        and p.product_id = tie.product_id and p.venue_id = tie.venue_id and p.is_promotional
        and p.parent_placement_id is null and p.posted_at >= ${monday} and p.posted_at <= ${ctx.now})`.as(
        'posts_this_week',
      ),
      sql<Date | null>`(select min(q.next_poll_at) from listening_queries q where q.org_id = tie.org_id
        and q.product_id = tie.product_id and q.venue_id = tie.venue_id and q.state = 'active')`.as(
        'next_listen_at',
      ),
    ])
    .where('tie.org_id', '=', ctx.orgId)
    .where('tie.venue_id', 'in', where.venue_ids)
    .$if(product !== null, (query) => query.where('tie.product_id', '=', product ?? ''))
    .orderBy('tie.created_at')
    .orderBy('tie.id')
    .execute();
  const named = await actorsOf(
    ctx,
    rows.map((row) => ({ by: row.set_by, via: row.set_via_login_id })),
  );
  for (const row of rows) {
    const { id, product_id, venue_id, account_id, handle, label } = row;
    const shown: ProductVenue = {
      id,
      product_id,
      venue: refOf({ ...row, id: venue_id }),
      fit: row.fit === null ? null : Number(row.fit),
      fit_reason: row.fit_reason,
      state: row.state as ProductVenueState,
      state_reason: row.state_reason,
      account:
        account_id === null || handle === null || label === null
          ? null
          : accountRef({ id: account_id, handle, label }),
      posts_this_week: row.posts_this_week,
      last_activity_at: row.last_activity_at?.toISOString() ?? null,
      next_listen_at: row.next_listen_at?.toISOString() ?? null,
      set_by: named({ by: row.set_by, via: row.set_via_login_id }),
      updated_at: row.updated_at.toISOString(),
    };
    ties.set(venue_id, [...(ties.get(venue_id) ?? []), shown]);
  }
  return ties;
}

export const findTie = (ctx: ReadContext, productId: string, venueId: string, lock = false) =>
  ctx.trx
    .selectFrom('product_venues')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('venue_id', '=', venueId)
    .$if(lock, (query) => query.forUpdate())
    .executeTakeFirst();

export async function showTie(ctx: ReadContext, productId: string, venueId: string): Promise<ProductVenue> {
  const ties = await tiesOf(ctx, { venue_ids: [venueId], product_id: productId });
  const [tie] = ties.get(venueId) ?? [];
  if (tie === undefined) throw new Error('The tie was not kept');
  return tie;
}

/** The account that is used in a place has to be one of its network, and in use. */
async function checkAccount(ctx: ReadContext, entry: Entry, accountId: string): Promise<void> {
  const account = await ctx.trx
    .selectFrom('accounts as account')
    .innerJoin('venues as venue', 'venue.id', 'account.venue_id')
    .select(['account.handle', 'account.removed_at', 'venue.network', 'venue.name'])
    .where('account.org_id', '=', ctx.orgId)
    .where('account.id', '=', accountId)
    .executeTakeFirst();
  if (account === undefined) throw refuse.notFound('account');
  if (account.removed_at !== null) {
    throw refuse.state('removed', `${account.handle} was removed. Name another account.`, 'account.list');
  }
  if (account.network !== entry.network) {
    throw refuse.invalid(
      'account_id',
      `${account.handle} is an account on ${account.name}, and ${entry.name} is not there.`,
    );
  }
}

export interface TieChange {
  readonly state?: ProductVenueState | undefined;
  readonly state_reason?: string | undefined;
  readonly account_id?: string | null | undefined;
  readonly fit?: number | undefined;
  readonly fit_reason?: string | undefined;
}

/**
 * Makes the tie or changes it. Answers false when everything stood as it was asked. A place that is closed for a
 * product is listened to no more: nothing that is found there could be used.
 */
export async function setTie(
  ctx: WriteContext,
  product: { readonly id: string },
  entry: Entry,
  change: TieChange,
): Promise<boolean> {
  const held = await findTie(ctx, product.id, entry.id, true);
  const { account_id } = change;
  if (account_id != null && account_id !== held?.account_id) await checkAccount(ctx, entry, account_id);
  const to = change.state ?? (held?.state as ProductVenueState | undefined) ?? 'watching';
  const isNewState = to !== held?.state;
  if (isNewState && to === 'closed' && change.state_reason === undefined) {
    throw refuse.invalid('state_reason', 'Say why the place is closed for this product.');
  }
  if (change.state_reason !== undefined && (to === 'watching' || to === 'active')) {
    throw refuse.invalid('state_reason', 'A reason goes with a place that is paused or closed.');
  }
  const wanted = {
    state_reason: isNewState
      ? (change.state_reason ?? null)
      : (change.state_reason ?? held?.state_reason ?? null),
    account_id: account_id === undefined ? (held?.account_id ?? null) : account_id,
    fit: change.fit === undefined ? (held?.fit ?? null) : change.fit.toFixed(2),
    fit_reason: change.fit_reason ?? held?.fit_reason ?? '',
  };
  const isSame =
    held !== undefined &&
    !isNewState &&
    (Object.keys(wanted) as (keyof typeof wanted)[]).every((field) => wanted[field] === held[field]);
  if (isSame) return false;
  const who = { set_by: ctx.who.membership_id, set_via_login_id: ctx.who.login_id };
  let id = held?.id;
  if (id === undefined) {
    // A tie begins as one that is watched or used. One that is paused or closed at once becomes so from there.
    const first = to === 'active' ? 'active' : 'watching';
    const made = await ctx.trx
      .insertInto('product_venues')
      .values({
        org_id: ctx.orgId,
        product_id: product.id,
        venue_id: entry.id,
        state: first,
        ...wanted,
        ...who,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    id = made.id;
    await ctx.created({ table: 'product_venues', id, state: first, product_id: product.id });
    if (first !== to) await ctx.transition({ table: 'product_venues', id, to, set: wanted });
  } else if (isNewState) {
    await ctx.transition({ table: 'product_venues', id, to, set: { ...wanted, ...who } });
  } else {
    await ctx.trx
      .updateTable('product_venues')
      .set({ ...wanted, ...who })
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', id)
      .execute();
  }
  // A directory, a registry or a list that fits the product has a row of what it shows of it.
  const listing = listingKindOf(entry);
  if (listing !== null && (to === 'watching' || to === 'active')) {
    await expectListing(ctx, { product_id: product.id, venue_id: entry.id, kind: listing });
  }
  if (to === 'closed') {
    await ctx.trx
      .updateTable('listening_queries')
      .set({ state: 'paused', next_poll_at: null })
      .where('org_id', '=', ctx.orgId)
      .where('product_id', '=', product.id)
      .where('venue_id', '=', entry.id)
      .where('state', '=', 'active')
      .execute();
  }
  ctx.record({ kind: 'product_venue', id, name: entry.name, product_id: product.id });
  return true;
}
