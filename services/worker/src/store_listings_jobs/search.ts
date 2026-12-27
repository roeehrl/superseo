/**
 * Where an app shows for a term in one storefront. Chapter 11 section 4.3, chapter 15 section 8.2. Google Play and the
 * Chrome Web Store are read on their public search page, and the App Store through the rank-tracking vendor
 * (./vendor-reading.ts). A reading is a sample and never a fact.
 */
import { sql } from 'kysely';
import { z } from 'zod';
import type { JobContext } from '../context.ts';
import { GiveUpError, type Later } from '../define.ts';
import { HeldError, heldBy } from '../gate.ts';
import { isLater, readWhole, type SessionEnd, withSession } from '../reading/index.ts';
import {
  type FailedReason,
  keepFailure,
  keepReading,
  type Reading,
  standingOf,
  type TrackedQuery,
  trackedQuery,
} from '../sampling/index.ts';
import {
  isSearchAsAsked,
  isSearched,
  readSearch,
  type SearchedStore,
  searchAddress,
  searchPageVersion,
} from './search-page.ts';
import { type Listing, type OrgCall, readListing } from './source.ts';
import { atDepth, type Term, tryAgain } from './term.ts';
import { readAtVendor } from './vendor-reading.ts';

const kind = 'sample.store_search';

export const searchPayload = z.object({ org_id: z.uuid(), tracked_query_id: z.uuid() });

type Seen =
  | {
      readonly reading: Reading;
      readonly depth: number;
      readonly raw: string;
      readonly screenshot_key: string;
      readonly session_id: string;
    }
  | { readonly failed: FailedReason; readonly session_id: string | null };

function failedBecause({ reason, session_id, detail }: SessionEnd): Seen {
  // The rulebook closes the page, and no later try changes that.
  if (reason === 'not_allowed') throw new GiveUpError(detail);
  return { failed: reason === 'nobody_came' ? 'challenged' : 'timeout', session_id };
}

/** The place of the rulebook whose pages these are. The most general one, where it has more of the store. */
const placeOf = (ctx: JobContext, orgId: string, store: SearchedStore): Promise<string | null> =>
  ctx.inOrg(orgId, async ({ trx }) => {
    const { rows } = await sql<{ id: string }>`
      select id from venues where network = ${store} order by created_at, id limit 1`.execute(trx);
    return rows[0]?.id ?? null;
  });

async function readOnPage(
  ctx: JobContext,
  org_id: string,
  { query, listing, last_try_id, failed_tries }: Term,
  store: SearchedStore,
): Promise<Later | undefined> {
  const held = await ctx.inOrg(org_id, ({ trx }) => heldBy(trx, org_id, ctx.hard, { browser: true }));
  if (held !== null) throw new HeldError(held);
  const venue_id = await placeOf(ctx, org_id, store);
  if (venue_id === null) throw new GiveUpError(`The rulebook has no place ${store}`);
  const asked = { text: query.text, language: query.setting.language, country: query.setting.country };
  const opened = await withSession(
    ctx,
    {
      org_id,
      product_id: query.product_id,
      account_id: null,
      venue_id,
      goal: `Read the search of the store for "${query.text}"`,
      key: `${kind}:${query.id}:${last_try_id ?? 'first'}`,
    },
    async (session): Promise<Seen> => {
      const session_id = session.id;
      const first = await session.read({ kind: 'open', address: searchAddress(store, asked) });
      if (first.wall !== null) return { failed: 'challenged', session_id };
      if (!isSearchAsAsked(store, first.url, asked)) return { failed: 'setting_mismatch', session_id };
      const page = await readWhole(session, first);
      const found = readSearch(store, page.text);
      if (found === null) return { failed: 'interface_changed', session_id };
      const at = found.findIndex(({ item_id }) => item_id === listing.item_id);
      return {
        reading: {
          position: at === -1 ? null : at + 1,
          result_url: found[at]?.url ?? null,
          ai_overview_shown: null,
          // The browser of the platform is that of a desk, and the store may order another way on a phone.
          approximate: query.setting.device !== 'desktop',
        },
        depth: found.length,
        raw: page.text,
        screenshot_key: await session.capture('results'),
        session_id,
      };
    },
  );
  if (isLater(opened)) return opened;
  const seen = 'ended' in opened ? failedBecause(opened.ended) : opened.done;
  const how = {
    read_at: ctx.clock.now(),
    adapter_version: searchPageVersion,
    session_id: seen.session_id,
  };
  if ('failed' in seen) {
    await ctx.inOrg(org_id, (call) => keepFailure(call, ctx, query, how, seen.failed));
    ctx.log.warn(
      { org_id, tracked_query_id: query.id, reason: seen.failed },
      'A store search gave no reading',
    );
    // Another country than the one asked for is not there in four hours either.
    if (seen.failed === 'setting_mismatch') return undefined;
    return tryAgain(ctx, failed_tries, 'The search of the store gave no reading');
  }
  const { reading, depth, raw, screenshot_key } = seen;
  const tree_key = `${screenshot_key.slice(0, screenshot_key.lastIndexOf('/'))}/results.txt`;
  await ctx.ports.files.put({
    key: tree_key,
    body: Buffer.from(raw),
    content_type: 'text/plain; charset=utf-8',
  });
  await ctx.inOrg(org_id, (call) =>
    keepReading(call, ctx, kind, {
      query: atDepth(query, depth),
      reading,
      how: { ...how, tree_key, screenshot_key },
    }),
  );
  return undefined;
}

/** A term may leave its country and its language open. It is asked as the listing is shown then, and says so. */
async function asAsked(call: OrgCall, query: TrackedQuery, listing: Listing): Promise<TrackedQuery> {
  const { country, language } = query.setting;
  if (country !== '' && language !== '') return query;
  const { rows } = await sql<{ locale: string }>`
    select locale from store_listings where org_id = ${call.orgId} and product_source_id = ${listing.id}
    order by last_checked_at desc, locale like 'en%' desc, locale limit 1`.execute(call.trx);
  return {
    ...query,
    setting: {
      ...query.setting,
      country: country || (listing.storefront ?? 'us'),
      language: language || (rows[0]?.locale ?? 'en'),
    },
  };
}

export async function readStoreSearch(
  ctx: JobContext,
  { org_id, tracked_query_id }: z.infer<typeof searchPayload>,
): Promise<Later | undefined> {
  const term = await ctx.inOrg(org_id, async (call): Promise<Term | null> => {
    const query = await trackedQuery(call, tracked_query_id);
    if (query === null || query.source_id === null) return null;
    const listing = await readListing(call, query.source_id);
    if (listing === null) return null;
    const asked = await asAsked(call, query, listing);
    return { query: asked, listing, ...(await standingOf(call, query)) };
  });
  if (term === null || term.is_read) return undefined;
  const { store } = term.listing;
  return isSearched(store) ? readOnPage(ctx, org_id, term, store) : readAtVendor(ctx, org_id, term);
}
