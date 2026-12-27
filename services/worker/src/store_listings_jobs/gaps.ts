/**
 * The days on which the reviews or the ratings of a listing could not be read, as a mark of the kind `gap` on their
 * numbers. Chapter 11 section 4.3, chapter 15 sections 3 and 18. These two kinds have no row of `metric_sources`, so
 * the mark is where ProductNumbers sees that nothing came and why.
 *
 * It grows with each day that fails. A good reading takes back the days that the store could still tell, and leaves
 * those that are lost.
 */
import { storeName } from '@superseo/api/stores';
import { isConnectorError } from '@superseo/connectors';
import { addDays, localTime } from '../api.ts';
import { UnreadableError } from '../collecting/index.ts';
import type { JobContext } from '../context.ts';
import { GiveUpError } from '../define.ts';
import { type Listing, type ListingPayload, type OrgCall, orgOf, readListing } from './source.ts';

type Kind = 'collect.store_reviews' | 'collect.store_ratings';

/** So many days back an open gap is looked for. A reading ends one before that, at the latest. */
const looksBackDays = 7;

/** A product may have a listing in more than one store, and each has gaps of its own. */
const sourceOf = ({ id }: Pick<Listing, 'id'>, kind: Kind): string => `${kind}:${id}`;
const todayOf = ({ clock }: OrgCall, { time_zone }: Listing): string =>
  localTime(clock.now(), time_zone).date;

const gapsOf = (call: OrgCall, listing: Listing, kind: Kind) =>
  call.trx
    .selectFrom('annotations')
    .select(['id', 'starts_on', 'ends_on'])
    .where('org_id', '=', orgOf(call))
    .where('product_id', '=', listing.product_id)
    .where('kind', '=', 'gap')
    .where('source', '=', sourceOf(listing, kind))
    .orderBy('starts_on', 'desc')
    .forUpdate();

/** The first day of the gap that no reading has ended yet. */
export async function openGap(call: OrgCall, listing: Listing, kind: Kind): Promise<string | null> {
  const gap = await gapsOf(call, listing, kind)
    .where('ends_on', '>', addDays(todayOf(call, listing), -looksBackDays))
    .executeTakeFirst();
  return gap?.starts_on ?? null;
}

const reasonOf = (error: unknown): string =>
  error instanceof GiveUpError || error instanceof UnreadableError || isConnectorError(error)
    ? error.message
    : 'The store could not be read';

/** After the last try of a run. Answers the listing, or null where there is none to be read any more. */
export async function markUnread(
  ctx: JobContext,
  { org_id, product_source_id }: ListingPayload,
  kind: Kind,
  error: unknown,
): Promise<Listing | null> {
  return ctx.inOrg(org_id, async (call) => {
    const listing = await readListing(call, product_source_id);
    if (listing === null) return null;
    const today = todayOf(call, listing);
    const note = `Not read from ${storeName(listing.store)}: ${reasonOf(error)}`;
    const last = await gapsOf(call, listing, kind)
      .where('ends_on', '>=', addDays(today, -1))
      .executeTakeFirst();
    if (last === undefined) {
      await call.trx
        .insertInto('annotations')
        .values({
          org_id,
          product_id: listing.product_id,
          kind: 'gap',
          subject: kind.slice('collect.'.length),
          starts_on: today,
          ends_on: today,
          source: sourceOf(listing, kind),
          note,
        })
        .execute();
    } else {
      await call.trx
        .updateTable('annotations')
        .set({ ends_on: today, note })
        .where('org_id', '=', org_id)
        .where('id', '=', last.id)
        .execute();
    }
    return listing;
  });
}

/** What was read has every day from this one on. Null: every day that there is. */
export async function closeGaps(
  call: OrgCall,
  listing: Listing,
  kind: Kind,
  from: string | null,
): Promise<void> {
  for (const { id, starts_on, ends_on } of await gapsOf(call, listing, kind).execute()) {
    if (from === null || starts_on >= from) {
      await call.trx
        .deleteFrom('annotations')
        .where('org_id', '=', orgOf(call))
        .where('id', '=', id)
        .execute();
    } else if (ends_on === null || ends_on >= from) {
      await call.trx
        .updateTable('annotations')
        .set({ ends_on: addDays(from, -1) })
        .where('org_id', '=', orgOf(call))
        .where('id', '=', id)
        .execute();
    }
  }
}
