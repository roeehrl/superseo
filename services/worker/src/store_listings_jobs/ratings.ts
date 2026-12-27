/**
 * The rating of an app in each territory, as the store shows it. Chapter 11 section 4.3, chapter 15 section 7.4.
 *
 *   App Store          the public listing of the storefront and of each country whose terms are tracked, over the
 *                      connection, or from the public page where there is none
 *   Google Play        the file of ratings, a row for each country and day. It is some days late
 *   Chrome Web Store   the API, which has one rating for the whole world
 *
 * A place where nobody has rated the app has no value. That is no zero.
 */
import { listingAddress } from '@superseo/api/sources';
import { isConnectorError } from '@superseo/connectors';
import { sql } from 'kysely';
import { z } from 'zod';
import { localTime } from '../api.ts';
import { type Point, UnreadableError, writePoints } from '../collecting/index.ts';
import type { JobContext } from '../context.ts';
import { GiveUpError, type Later } from '../define.ts';
import { orWait } from '../github_jobs/reading.ts';
import { isLater, readPage } from '../reading/index.ts';
import { readRating } from './public-page.ts';
import { askStore, type Listing, type ListingPayload, readListing } from './source.ts';

const kind = 'collect.store_ratings';
const metric = 'store.rating';
/** What the adapter of App Store Connect reads in one call. */
const territoriesMost = 20;

const appleSchema = z.object({
  ratings: z.array(z.object({ territory: z.string(), rating: z.number().nullable() })),
});
const playSchema = z.object({
  rows: z.array(
    z.object({ date: z.string(), value: z.string().nullable(), total_average: z.number().nullable() }),
  ),
});
const chromeSchema = z.object({ rating: z.number().nullable() });

/** The country of the listing first, and then those whose terms are tracked for it. */
const countriesOf = (ctx: JobContext, orgId: string, { id, storefront }: Listing): Promise<string[]> =>
  ctx.inOrg(orgId, async ({ trx }) => {
    const { rows } = await sql<{ country: string }>`
      select distinct lower(setting ->> 'country') as country from tracked_queries
      where org_id = ${orgId} and source_id = ${id} and state = 'active' and setting ->> 'country' ~ '^[A-Za-z]{2}$'
      order by country`.execute(trx);
    const all = [storefront ?? 'us', ...rows.map(({ country }) => country)];
    return [...new Set(all)].slice(0, territoriesMost);
  });

const pointOf = (listing: Listing, day: string, value: number, territory: string | null): Point => ({
  metric,
  day,
  value,
  dimensions: { store: listing.store, ...(territory === null ? {} : { territory: territory.toUpperCase() }) },
});

const write = (
  ctx: JobContext,
  orgId: string,
  { product_id, time_zone }: Listing,
  points: readonly Point[],
) => ctx.inOrg(orgId, (call) => writePoints(call, { product_id, kind, time_zone }, points));

async function readPublic(
  ctx: JobContext,
  orgId: string,
  listing: Listing,
  { day, countries }: { readonly day: string; readonly countries: readonly string[] },
): Promise<Later | undefined> {
  const isListed: boolean[] = [];
  for (const country of countries) {
    const url = listingAddress(listing.store, listing.item_id, country);
    if (url === null) throw new Error(`${listing.store} has no public page`);
    const page = await readPage(ctx, { org_id: orgId, url });
    if (isLater(page)) return page;
    if (!page.ok) {
      // The app is not offered in that country.
      if (page.reason === 'not_found') {
        isListed.push(false);
        continue;
      }
      if (page.reason === 'timeout' || page.reason === 'unreachable') throw new Error(page.detail);
      throw new GiveUpError(page.detail);
    }
    if (page.markup === null) throw new UnreadableError('The page of the store came without its markup');
    isListed.push(true);
    const rating = readRating(page.markup);
    // Each is written at once: a run that is stopped in the middle keeps what it has.
    if (rating !== null) await write(ctx, orgId, listing, [pointOf(listing, day, rating, country)]);
  }
  if (isListed.length > 0 && !isListed.includes(true))
    throw new GiveUpError('The App Store shows this app in none of its countries');
  return undefined;
}

export async function readRatings(ctx: JobContext, of: ListingPayload): Promise<Later | undefined> {
  const { org_id, product_source_id } = of;
  const listing = await ctx.inOrg(org_id, (call) => readListing(call, product_source_id));
  if (listing === null) return undefined;
  const { store, item_id, connection_id, time_zone } = listing;
  const now = ctx.clock.now();
  const day = localTime(now, time_zone).date;
  if (connection_id === null) {
    if (store === 'app_store') {
      return readPublic(ctx, org_id, listing, { day, countries: await countriesOf(ctx, org_id, listing) });
    }
    ctx.log.info({ product_source_id }, 'No connection reads the ratings of this listing');
    return undefined;
  }
  return orWait(ctx, async () => {
    const { ask } = askStore(ctx, org_id, listing);
    if (store === 'app_store') {
      const territories = (await countriesOf(ctx, org_id, listing)).map((one) => one.toUpperCase());
      const { ratings } = await ask('ratings', { app_id: item_id, territories }, appleSchema);
      const points = ratings.flatMap(({ territory, rating }) =>
        rating === null ? [] : [pointOf(listing, day, rating, territory)],
      );
      await write(ctx, org_id, listing, points);
      return undefined;
    }
    if (store === 'chrome_web_store') {
      const { rating } = await ask('rating_summary', { item_id }, chromeSchema);
      if (rating !== null) await write(ctx, org_id, listing, [pointOf(listing, day, rating, null)]);
      return undefined;
    }
    // The file of a month is written again until its last days are in it, which is early in the next month.
    for (const back of [1, 0]) {
      const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1))
        .toISOString()
        .slice(0, 7);
      try {
        const args = { package_name: item_id, month, breakdown: 'country' };
        const { rows } = await ask('ratings', args, playSchema);
        const points = rows.flatMap(({ date, value, total_average }) =>
          total_average === null || total_average <= 0 || value === null
            ? []
            : [{ ...pointOf(listing, date, total_average, value), time_zone: 'America/Los_Angeles' }],
        );
        await write(ctx, org_id, listing, points);
      } catch (error) {
        // Google has not written the file of that month yet, or nobody rated the app in it.
        if (!isConnectorError(error, 'not_found')) throw error;
      }
    }
    return undefined;
  });
}
