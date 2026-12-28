/**
 * Reads the entry of a product in one directory, registry or list, and holds what it shows against the fact sheet.
 * Chapter 10 section 5.4, chapter 21 section 25: an entry that differs is `out_of_date`. Nothing is submitted.
 */
import { listingFactsShape } from '@superseo/api/domain/venues/listings';
import type { VenueListingState } from '@superseo/api-contract/manifest/machines/venue_listing';
import { json } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';
import { type AnyJob, defineJob, GiveUpError } from '../define.ts';
import {
  entryIn,
  isShown,
  type ProductToFind,
  readEntry,
  type ShownPage,
  stillDiffering,
} from '../listening_jobs/listing.ts';
import { settleDirectoryListed } from '../mechanism_checks.ts';
import { isLater, readPage } from '../reading/index.ts';

const kind = 'collect.venue_listing';
const payload = z.object({ org_id: z.uuid(), venue_listing_id: z.uuid() });
/** Another try may find the site well again. After the others only a person can do something. */
const mayPass = new Set(['timeout', 'unreachable']);
const labels: Readonly<Record<string, string>> = {
  one_line: 'the one line',
  site: 'the address of the site',
  price: 'the price',
  version: 'the version',
};

export default defineJob({
  kind,
  payload,
  async run(ctx, { org_id, venue_listing_id }) {
    const found = await ctx.inOrg(org_id, async ({ trx }) => {
      const listing = await trx
        .selectFrom('venue_listings as l')
        .innerJoin('venues as v', 'v.id', 'l.venue_id')
        .innerJoin('products as p', (join) =>
          join.onRef('p.org_id', '=', 'l.org_id').onRef('p.id', '=', 'l.product_id'),
        )
        .select(['l.product_id', 'l.venue_id', 'l.kind', 'l.url', 'v.url as venue_url', 'p.name'])
        .where('l.org_id', '=', org_id)
        .where('l.id', '=', venue_listing_id)
        .where('p.state', '!=', 'archived')
        .executeTakeFirst();
      if (listing === undefined) return null;
      const { product_id } = listing;
      const profile = await trx
        .selectFrom('product_profile')
        .select(['one_line', 'name_is_ambiguous'])
        .where('org_id', '=', org_id)
        .where('product_id', '=', product_id)
        .where('state', '=', 'confirmed')
        .orderBy('version', 'desc')
        .limit(1)
        .executeTakeFirst();
      const sources = await trx
        .selectFrom('product_sources')
        .select(['kind', 'url'])
        .where('org_id', '=', org_id)
        .where('product_id', '=', product_id)
        .where('removed_at', 'is', null)
        .where('url', 'is not', null)
        .execute();
      const facts = await trx
        .selectFrom('facts')
        .select(['id', 'statement'])
        .where('org_id', '=', org_id)
        .where((eb) => eb.or([eb('product_id', '=', product_id), eb('product_id', 'is', null)]))
        .where('state', '=', 'confirmed')
        .where(sql<boolean>`(valid_until is null or valid_until >= ${ctx.clock.now()}::date)`)
        // What is said of the product itself comes before what holds for the whole organization.
        .orderBy(sql`product_id is null`)
        .orderBy('created_at')
        .orderBy('id')
        .execute();
      const product: ProductToFind = {
        name: listing.name,
        is_ambiguous: profile?.name_is_ambiguous === true,
        one_line: profile === undefined || profile.one_line === '' ? null : profile.one_line,
        addresses: sources.flatMap(({ url }) => url ?? []),
        facts,
      };
      return { listing, product };
    });
    if (found === null) return undefined;
    const { listing, product } = found;

    const read = async (url: string) => {
      const page = await readPage(ctx, {
        org_id,
        url,
        browser: {
          product_id: listing.product_id,
          venue_id: listing.venue_id,
          key: `${kind}:${venue_listing_id}:${ctx.clock.now().toISOString().slice(0, 10)}:${url}`,
        },
      });
      if (isLater(page) || page.ok) return page;
      if (page.reason === 'not_found') return null;
      const sentence = `${new URL(url).hostname} could not be read. ${page.detail}`;
      if (mayPass.has(page.reason)) throw new Error(sentence);
      throw new GiveUpError(sentence);
    };
    const shownBy = (page: { url: string; text: { text: string }; markup: string | null }): ShownPage => ({
      url: page.url,
      text: page.text.text,
      markup: page.markup,
    });

    const start = listing.url ?? listing.venue_url;
    if (start === null) throw new GiveUpError('Neither the entry nor its place has an address');
    const first = await read(start);
    if (isLater(first)) return first;
    let page = first === null ? null : shownBy(first);
    let url = listing.url;
    if (page !== null && listing.url === null) {
      // A directory has a page of its own for each entry. A list names all of them on one page.
      const entry = entryIn(page, product);
      if (entry !== null) {
        const own = await read(entry);
        if (isLater(own)) return own;
        if (own !== null) {
          page = shownBy(own);
          url = entry;
        }
      }
    }
    const isThere = page !== null && isShown(page, product);
    const is_entry = url !== null && listing.kind !== 'curated_list';
    const shown = isThere && page !== null ? readEntry({ ...page, is_entry }, product) : {};
    // The first page of a directory does not show every entry. An entry's own page and a list say it plainly.
    const isPlain = listing.url !== null || listing.kind === 'curated_list';

    await ctx.inOrg(org_id, async (call) => {
      const { trx } = call;
      const row = await trx
        .selectFrom('venue_listings')
        .select(['state', 'state_reason', 'url', 'facts_shown'])
        .where('org_id', '=', org_id)
        .where('id', '=', venue_listing_id)
        .forUpdate()
        .executeTakeFirst();
      // Somebody gave it another address while the page was read.
      if (row === undefined || row.url !== listing.url) return;
      let state = row.state as VenueListingState;
      // It is listed again only when each thing that differed was read again and agrees.
      const held =
        isThere && state === 'out_of_date'
          ? stillDiffering(listingFactsShape.parse(row.facts_shown), shown, product.facts)
          : {};
      const all = { ...shown, ...held };
      const differing = Object.entries(all).filter(([, { against }]) => against === 'differs');
      const named = (fields: readonly string[]) =>
        fields.map((field) => labels[field] ?? field.replaceAll('_', ' ')).join(' and ');
      const uncompared = named(Object.keys(held));
      const go = async (to: VenueListingState) => {
        if (state === to) return;
        await ctx.ports.machines.transition(call, { table: 'venue_listings', id: venue_listing_id, to });
        state = to;
      };
      if (isThere) {
        if (state !== 'out_of_date') await go('listed');
        await go(differing.length > 0 ? 'out_of_date' : 'listed');
        if (state === 'listed')
          await settleDirectoryListed({ ...call, orgId: org_id }, { venue_listing_id, url });
      } else if (isPlain && (state === 'listed' || state === 'out_of_date')) await go('absent');
      const state_reason = isThere
        ? differing.length === 0
          ? null
          : `It differs from the fact sheet in ${named(differing.map(([field]) => field))}.${
              uncompared === '' ? '' : ` This time ${uncompared} could not be compared.`
            }`
        : state === 'rejected'
          ? row.state_reason
          : null;
      await trx
        .updateTable('venue_listings')
        .set({
          checked_at: call.clock.now(),
          facts_shown: json(listingFactsShape.parse(all)),
          state_reason,
          ...(isThere ? { url } : {}),
        })
        .where('org_id', '=', org_id)
        .where('id', '=', venue_listing_id)
        .execute();
    });
    return undefined;
  },
  /** What was read before stays with its day, and the row says why it is no newer. */
  async gaveUp(ctx, { org_id, venue_listing_id }, error) {
    const reason =
      error instanceof Error && (error instanceof GiveUpError || error.message.includes('could not be read'))
        ? error.message
        : 'The entry could not be read.';
    await ctx.inOrg(org_id, ({ trx }) =>
      trx
        .updateTable('venue_listings')
        .set({ state_reason: reason })
        .where('org_id', '=', org_id)
        .where('id', '=', venue_listing_id)
        // There it is the reason of the maintainer.
        .where('state', '!=', 'rejected')
        .execute(),
    );
  },
}) satisfies AnyJob;
