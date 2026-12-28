/**
 * Reads a listing as the store shows it and keeps a row where it differs from the last one. Chapter 11 sections 3,
 * 4.3, 5.1 and 12. The API of a store that is connected gives every language and field, and any other listing is read
 * from its public page, which is one language.
 */
import { markRead } from '@superseo/api/sources';
import { changedFields, lastReadings } from '@superseo/api/stores';
import { isConnectorError } from '@superseo/connectors';
import { type JsonObject, json } from '@superseo/db';
import { z } from 'zod';
import { localTime } from '../api.ts';
import { UnreadableError } from '../collecting/index.ts';
import type { JobContext } from '../context.ts';
import { GiveUpError, type Later } from '../define.ts';
import { orWait } from '../github_jobs/reading.ts';
import { isLater, readPage } from '../reading/index.ts';
import {
  changedOutside,
  goLive,
  isIn,
  isShown,
  listOf,
  refusedByStore,
  type Sent,
  sentChanges,
  wordsOf,
} from './changes.ts';
import { type Fields, type Media, publicAddress, readPublicPage } from './public-page.ts';
import { isShownOnly, openShownPage } from './shown-page.ts';
import {
  type AnyListing,
  askStore,
  isStore,
  type Listing,
  type ListingPayload,
  type OrgCall,
  orgOf,
  readAnyListing,
  sameText,
} from './source.ts';

const kind = 'collect.store_listing';
const hour = 3_600_000;
/** After so long the daily reading looks for a change that is still not live. */
const hourlyForMs = 14 * 24 * hour;

interface InLanguage {
  readonly locale: string;
  readonly fields: Fields;
}
interface Read {
  readonly via: 'api' | 'public_page';
  readonly languages: readonly InLanguage[];
  /** The version that Apple refused, with the words that it has. */
  readonly refused: { readonly says: string; readonly languages: readonly InLanguage[] } | null;
}

const text = z.string().nullish();
const appleMedia = z.object({
  type: z.string(),
  file_name: text,
  url: text,
  width: z.number().nullish(),
  height: z.number().nullish(),
});
const appleTexts = [
  'name',
  'subtitle',
  'keywords',
  'promotional_text',
  'description',
  'whats_new',
  'marketing_url',
  'support_url',
  'privacy_policy_url',
] as const;
const appleLocale = z.object({
  locale: z.string(),
  ...(Object.fromEntries(appleTexts.map((field) => [field, text])) as Record<
    (typeof appleTexts)[number],
    typeof text
  >),
  media: z.array(appleMedia).nullish(),
});
const appleVersion = z.object({ state: z.string(), locales: z.array(appleLocale) });
const appleSchema = z.object({ live: appleVersion.nullable(), next: appleVersion.nullable() });

const playSchema = z.object({
  listings: z.array(
    z.object({
      locale: z.string(),
      fields: z.record(z.string(), z.string().nullable()),
      images: z.record(z.string(), z.array(z.object({ sha256: z.string(), url: z.string() })).optional()),
    }),
  ),
});

const filled = (fields: Readonly<Record<string, string | readonly object[] | null | undefined>>): Fields =>
  Object.fromEntries(
    Object.entries(fields).flatMap(([field, value]) =>
      value == null || value.length === 0 ? [] : [[field, value as string | readonly Media[]] as const],
    ),
  );

function ofApple({ locale, media, ...texts }: z.infer<typeof appleLocale>): InLanguage {
  const of = (type: string) =>
    (media ?? [])
      .filter((one) => one.type === type)
      .map(({ file_name, url, width, height }) => ({
        ...(file_name == null ? {} : { name: file_name }),
        ...(url == null ? {} : { url }),
        ...(width == null ? {} : { width }),
        ...(height == null ? {} : { height }),
      }));
  const held = texts as Readonly<Record<string, string | null | undefined>>;
  return {
    locale,
    fields: filled({
      ...Object.fromEntries(appleTexts.map((field) => [field, held[field]])),
      screenshots: of('APP_SCREENSHOT'),
      previews: of('APP_PREVIEW'),
    }),
  };
}

const refusals: Readonly<Record<string, string>> = {
  REJECTED: 'Apple rejected the version that carries this change',
  METADATA_REJECTED: 'Apple rejected the text or the pictures of the version that carries this change',
};

async function readApi(ctx: JobContext, orgId: string, listing: Listing): Promise<Read> {
  const { ask } = askStore(ctx, orgId, listing);
  if (listing.store === 'app_store') {
    const { live, next } = await ask('listing', { app_id: listing.item_id }, appleSchema);
    if (live === null) throw new GiveUpError('The App Store shows no version of this app yet');
    const says = refusals[next?.state ?? ''];
    return {
      via: 'api',
      languages: live.locales.map(ofApple),
      refused: says === undefined || next === null ? null : { says, languages: next.locales.map(ofApple) },
    };
  }
  const { listings } = await ask('listing', { package_name: listing.item_id }, playSchema);
  return {
    via: 'api',
    languages: listings.map(({ locale, fields, images }) => ({
      locale,
      fields: filled({ ...fields, ...images }),
    })),
    refused: null,
  };
}

const passes: ReadonlySet<string> = new Set(['timeout', 'unreachable']);

async function readPublic(ctx: JobContext, orgId: string, listing: AnyListing): Promise<Read | Later> {
  const { store } = listing;
  if (isShownOnly(store)) {
    const day = localTime(ctx.clock.now(), listing.time_zone).date;
    const shown = await openShownPage(ctx, orgId, { ...listing, store }, day);
    return isLater(shown) ? shown : { via: 'public_page', languages: [shown], refused: null };
  }
  const page = await readPage(ctx, {
    org_id: orgId,
    url: publicAddress(listing, listing.storefront ?? 'us'),
  });
  if (isLater(page)) return page;
  if (!page.ok) {
    if (passes.has(page.reason)) throw new Error(page.detail);
    throw new GiveUpError(page.detail);
  }
  if (page.markup === null) throw new UnreadableError('The page of the store came without its markup');
  return { via: 'public_page', languages: [readPublicPage(store, page.markup)], refused: null };
}

/** The keys in one order, as PostgreSQL gives them in its own, and a picture by its content where that is known. */
function comparable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(comparable);
  if (typeof value !== 'object' || value === null) return value;
  const { sha256 } = value as { sha256?: unknown };
  if (typeof sha256 === 'string' && sha256 !== '') return sha256;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, one]) => [key, comparable(one)]),
  );
}
const differences = (before: unknown, after: unknown): string[] =>
  changedFields(comparable(before), comparable(after)).map(({ field }) => field);

/** Which of the fields that differ were not changed by what the organization sent. */
function notOurs(
  listing: AnyListing,
  fields: readonly string[],
  now: Fields,
  sent: readonly Sent[],
  since: Date,
): string[] {
  // A change whose placement is live already may still be coming in, field by field.
  const words = sent.map((one) => wordsOf(listing, one));
  const isPictures = sent.some(
    ({ has_pictures, state, posted_at }) => has_pictures && (state !== 'live' || posted_at >= since),
  );
  return fields.filter((field) => {
    const value = now[field];
    if (Array.isArray(value) || value === undefined) return !(isPictures && Array.isArray(value));
    return !words.some((one) => one.has(field) && sameText(one.get(field), value as string));
  });
}

async function keep(ctx: JobContext, call: OrgCall, listing: AnyListing, read: Read): Promise<void> {
  const { trx, clock } = call;
  const org_id = orgOf(call);
  const now = clock.now();
  const day = localTime(now, listing.time_zone).date;
  // Two readings at once would both see the row before.
  const source = await trx
    .selectFrom('product_sources')
    .select('last_read_at')
    .where('org_id', '=', org_id)
    .where('id', '=', listing.id)
    .where('removed_at', 'is', null)
    .forUpdate()
    .executeTakeFirst();
  if (source === undefined) return;
  const before = await lastReadings({ trx, orgId: org_id }, [listing.id]);
  const sent = await sentChanges(call, listing);
  const wasRead = before.some(({ read_via }) => read_via === read.via);
  let isChanged = false;
  for (const { locale, fields } of read.languages) {
    const last = before.find((one) => one.locale === locale);
    const changed = differences(last?.fields ?? {}, fields);
    if (last !== undefined && changed.length === 0) {
      await trx
        .updateTable('store_listings')
        .set({ last_checked_at: now })
        .where('org_id', '=', org_id)
        .where('id', '=', last.id)
        .execute();
      continue;
    }
    isChanged = true;
    await trx
      .insertInto('store_listings')
      .values({
        org_id,
        product_id: listing.product_id,
        product_source_id: listing.id,
        store: listing.store,
        locale,
        fields: json(fields as unknown as JsonObject),
        read_via: read.via,
        read_at: now,
        last_checked_at: now,
      })
      .execute();
    // The first reading, and the first one by another way, show more or less without anybody having changed it.
    if (!wasRead || (last !== undefined && last.read_via !== read.via)) continue;
    const here = sent.filter((one) => isIn(one, locale));
    const outside = notOurs(listing, changed, fields, here, last?.last_checked_at ?? new Date(0));
    if (outside.length > 0) {
      const note =
        last === undefined
          ? `The language ${locale} was added to the listing outside the platform`
          : `The ${listOf(outside)} changed outside the platform`;
      await changedOutside(call, listing, { locale, day, note });
    }
  }
  for (const gone of before) {
    // One that was there at the last reading. The row of a language stays, with the day it was last seen.
    const wasThere =
      gone.read_via === read.via &&
      source.last_read_at !== null &&
      gone.last_checked_at.getTime() >= source.last_read_at.getTime();
    if (!wasThere || read.languages.some(({ locale }) => locale === gone.locale)) continue;
    isChanged = true;
    const note = `The language ${gone.locale} is no longer in the listing`;
    await changedOutside(call, listing, { locale: gone.locale, day, note });
  }

  const waiting = sent.filter(({ state }) => state !== 'live');
  let isLeft = false;
  for (const one of waiting) {
    const shown = await shownIn(call, listing, one, read.languages);
    if (shown !== undefined) {
      await goLive(call, listing, one, { locale: shown.locale, day });
      continue;
    }
    if (now.getTime() - one.posted_at.getTime() < hourlyForMs) isLeft = true;
    if (read.refused === null || one.state !== 'recorded') continue;
    const carried = read.refused.languages.find(
      ({ locale, fields }) =>
        isIn(one, locale) && isShown(listing, { ...one, has_pictures: false }, fields, null),
    );
    if (carried === undefined) continue;
    await refusedByStore(
      ctx,
      call,
      listing,
      one,
      `${read.refused.says}. Its reasons are in App Store Connect, under App Review. A corrected text needs a new yes.`,
    );
  }
  if (isLeft) await lookAgain(call, listing.id, new Date(now.getTime() + hour));
  await markRead({ trx, orgId: org_id, now }, listing.id, {
    state: 'read',
    learned: { languages: read.languages.length },
    changed: isChanged,
  });
}

/** The language in which the store shows a change, if it does. */
async function shownIn(call: OrgCall, listing: AnyListing, sent: Sent, languages: readonly InLanguage[]) {
  for (const read of languages.filter(({ locale }) => isIn(sent, locale))) {
    const before = await call.trx
      .selectFrom('store_listings')
      .select('fields')
      .where('org_id', '=', orgOf(call))
      .where('product_source_id', '=', listing.id)
      .where('locale', '=', read.locale)
      .where('read_at', '<=', sent.posted_at)
      .orderBy('read_at', 'desc')
      .limit(1)
      .executeTakeFirst();
    const held = (before?.fields ?? null) as Readonly<Record<string, unknown>> | null;
    const now = comparable(read.fields) as Fields;
    if (isShown(listing, sent, now, held === null ? null : (comparable(held) as Record<string, unknown>)))
      return read;
  }
  return undefined;
}

/** The hourly look of a listing whose change is not live yet. The daily one has its own key. */
export const lookAgain = (call: OrgCall, sourceId: string, run_at: Date): Promise<unknown> =>
  call.enqueue({
    kind,
    payload: { product_source_id: sourceId },
    key: `${kind}:${sourceId}:until_live`,
    run_at,
  });

export async function readStoreListing(ctx: JobContext, of: ListingPayload): Promise<Later | undefined> {
  const listing = await ctx.inOrg(of.org_id, (call) => readAnyListing(call, of.product_source_id));
  if (listing === null) {
    ctx.log.info(
      { product_source_id: of.product_source_id },
      'No listing of a store is read for this source',
    );
    return undefined;
  }
  // The key of the Chrome Web Store gives numbers and reviews. What the listing says is on its page alone.
  const { store, connection_id } = listing;
  const isApi = connection_id !== null && isStore(store) && store !== 'chrome_web_store';
  return orWait(ctx, async () => {
    const read = isApi
      ? await readApi(ctx, of.org_id, { ...listing, store })
      : await readPublic(ctx, of.org_id, listing);
    if ('later' in read) return read;
    if (read.languages.length === 0) throw new GiveUpError('The store shows this listing in no language');
    await ctx.inOrg(of.org_id, (call) => keep(ctx, call, listing, read));
    return undefined;
  });
}

/** After the last try: the last reading stays with its date, and the source says why there is no newer one. */
export async function listingUnread(ctx: JobContext, of: ListingPayload, error: unknown): Promise<void> {
  const isPlain = error instanceof GiveUpError || error instanceof UnreadableError || isConnectorError(error);
  await ctx.inOrg(of.org_id, async (call) => {
    await markRead({ trx: call.trx, orgId: of.org_id, now: call.clock.now() }, of.product_source_id, {
      state: 'failed',
      error: isPlain ? error.message : 'The store could not be read',
    });
  });
}
