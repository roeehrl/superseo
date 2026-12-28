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
import { closeGaps, markUnread } from './gaps.ts';
import { patientIn } from './patience.ts';
import { readRating } from './public-page.ts';
import { askStore, type Listing, type ListingPayload, readListing } from './source.ts';

const kind = 'collect.store_ratings';
const metric = 'store.rating';
/** What the adapter of App Store Connect reads in one call, and the pace at which it asks Apple for them. */
const territoriesMost = 20;
const territoryEveryMs = 3_000;

const appleSchema = z.object({
  ratings: z.array(z.object({ territory: z.string(), rating: z.number().nullable() })),
});
const playSchema = z.object({
  rows: z.array(
    z.object({ date: z.string(), value: z.string().nullable(), total_average: z.number().nullable() }),
  ),
});
const chromeSchema = z.object({ rating: z.number().nullable() });

/** The country of the listing first, and then each one whose terms are tracked for it (15 section 7.4). */
const countriesOf = (ctx: JobContext, orgId: string, { id, storefront }: Listing): Promise<string[]> =>
  ctx.inOrg(orgId, async ({ trx }) => {
    const { rows } = await sql<{ country: string }>`
      select distinct lower(setting ->> 'country') as country from tracked_queries
      where org_id = ${orgId} and source_id = ${id} and state = 'active' and setting ->> 'country' ~ '^[A-Za-z]{2}$'
      order by country`.execute(trx);
    const all = [storefront ?? 'us', ...rows.map(({ country }) => country)];
    return [...new Set(all)];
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
  const patiently = patientIn(ctx);
  const isListed: boolean[] = [];
  for (const country of countries) {
    const url = listingAddress(listing.store, listing.item_id, country);
    if (url === null) throw new Error(`${listing.store} has no public page`);
    const page = await patiently(() => readPage(ctx, { org_id: orgId, url }));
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

/** Over the connection, a part of the countries at a time. Each part is written at once, as each page is. */
async function readApple(
  ctx: JobContext,
  orgId: string,
  listing: Listing,
  { day, countries }: { readonly day: string; readonly countries: readonly string[] },
): Promise<Later | undefined> {
  const { ask } = askStore(ctx, orgId, listing);
  const patiently = patientIn(ctx);
  for (let at = 0; at < countries.length; at += territoriesMost) {
    if (at > 0) await ctx.clock.wait(territoryEveryMs, ctx.signal);
    const territories = countries.slice(at, at + territoriesMost).map((one) => one.toUpperCase());
    const read = await patiently(() => ask('ratings', { app_id: listing.item_id, territories }, appleSchema));
    if (isLater(read)) return read;
    const points = read.ratings.flatMap(({ territory, rating }) =>
      rating === null ? [] : [pointOf(listing, day, rating, territory)],
    );
    await write(ctx, orgId, listing, points);
  }
  return undefined;
}

export async function readRatings(ctx: JobContext, of: ListingPayload): Promise<Later | undefined> {
  const listing = await ctx.inOrg(of.org_id, (call) => readListing(call, of.product_source_id));
  if (listing === null) return undefined;
  const now = ctx.clock.now();
  const today = localTime(now, listing.time_zone).date;
  const waits = await readOf(ctx, of, listing, now);
  if (waits !== undefined) return waits;
  // The files of Google Play have every day of two months. The other stores tell the rating of the moment alone.
  const from = listing.store === 'google_play' ? `${monthOf(now, 1)}-01` : today;
  await ctx.inOrg(of.org_id, (call) => closeGaps(call, listing, kind, from));
  return undefined;
}

/** After the last try: the days without a rating are a gap on the numbers, with its reason. */
export async function ratingsUnread(ctx: JobContext, of: ListingPayload, error: unknown): Promise<void> {
  await markUnread(ctx, of, kind, error);
}

const monthOf = (now: Date, back: number): string =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1)).toISOString().slice(0, 7);

async function readOf(
  ctx: JobContext,
  { org_id, product_source_id }: ListingPayload,
  listing: Listing,
  now: Date,
): Promise<Later | undefined> {
  const { store, item_id, connection_id, time_zone } = listing;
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
      return readApple(ctx, org_id, listing, { day, countries: await countriesOf(ctx, org_id, listing) });
    }
    if (store === 'chrome_web_store') {
      const { rating } = await ask('rating_summary', { item_id }, chromeSchema);
      if (rating !== null) await write(ctx, org_id, listing, [pointOf(listing, day, rating, null)]);
      return undefined;
    }
    // The file of a month is written again until its last days are in it, which is early in the next month.
    for (const back of [1, 0]) {
      const month = monthOf(now, back);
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
