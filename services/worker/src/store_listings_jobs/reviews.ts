/**
 * The new and changed reviews of a listing, with the reply that the store shows. Chapter 11 sections 4.3, 5.4 and 12.
 *
 *   App Store          a week back on most runs, because a review and its reply change after they were written, and
 *                      every review once a week, so that `last_seen_at` stands still where the store took one away
 *   Google Play        the API, which forgets a review a week after its last change, and once a day the monthly files,
 *                      which know when a review was written and hold what the API has forgotten
 *   Chrome Web Store   the API, which shows no reply
 *
 * A review is somebody else's text. It is kept as data and is never put into a sentence of ours.
 */
import { actOf, follow } from '@superseo/api/domain/release/desk';
import { raiseTask } from '@superseo/api/machines';
import { storeName } from '@superseo/api/stores';
import { isConnectorError } from '@superseo/connectors';
import { sql } from 'kysely';
import { z } from 'zod';
import { addDays, localTime } from '../api.ts';
import type { JobContext } from '../context.ts';
import type { Later } from '../define.ts';
import { type Asks, orWait } from '../github_jobs/reading.ts';
import { contextFor } from '../operation-context.ts';
import { closeGaps, markUnread, openGap } from './gaps.ts';
import { sortReviews } from './sorting.ts';
import {
  askStore,
  type Listing,
  type ListingPayload,
  type OrgCall,
  orgOf,
  readListing,
  sameText,
} from './source.ts';

const kind = 'collect.store_reviews';
const day = 86_400_000;
/** What the API of Google Play remembers. */
const apiKeepsDays = 7;
const weekMs = 7 * day;
/** How long after a reply of ours its review is asked for by itself, where the lists do not hold it any more. */
const replyLooksMs = 30 * day;
/** The first reading takes the months of a year. An older review is not answered any more. */
const monthsAtFirst = 12;
const pagesMost = 200;

export interface ReadReview {
  readonly external_review_id: string;
  readonly territory: string | null;
  readonly language: string | null;
  readonly stars: number;
  readonly title: string | null;
  readonly body: string;
  readonly app_version: string | null;
  readonly written_at: Date;
  /** The last change, where the store says one. */
  readonly changed_at: Date | null;
  /** Null: the store shows none. Undefined: this source cannot say. */
  readonly reply?: { readonly text: string; readonly at: Date | null; readonly is_public: boolean } | null;
  /** The moment of `written_at` is that of the last change, because the source gives no other. */
  readonly is_last_change?: boolean;
  /** The review as its store has it now, with no date of a change: whatever differs was edited since the last look. */
  readonly is_as_it_is?: boolean;
}

const text = z.string().nullish();
const appleReview = z.object({
  id: z.string(),
  stars: z.int(),
  title: text,
  body: text,
  written_at: z.string(),
  territory: text,
  reply: z.object({ body: z.string(), changed_at: text, is_public: z.boolean() }).nullable(),
});
const applePage = z.object({ reviews: z.array(appleReview), next_cursor: z.string().nullish() });
const playReview = z.object({
  review_id: z.string(),
  stars: z.int(),
  title: text,
  text,
  language: text,
  app_version: text,
  modified_at: z.string(),
  reply: z.object({ text: z.string(), replied_at: text }).nullable(),
});
const playPage = z.object({ reviews: z.array(playReview), next_cursor: z.string().nullish() });
const playFile = z.object({
  reviews: z.array(
    z.object({
      review_id: z.string().nullable(),
      stars: z.int(),
      title: text,
      text,
      language: text,
      app_version: text,
      written_at: z.string(),
      changed_at: text,
      reply: z.object({ text: z.string(), replied_at: text }).nullable(),
    }),
  ),
});
const chromePage = z.object({
  reviews: z.array(
    z.object({ external_review_id: z.string(), stars: z.int(), body: text, written_at: z.string() }),
  ),
  next_cursor: z.string().nullish(),
});

const dateOf = (value: string | null | undefined): Date | null => (value == null ? null : new Date(value));
const orNull = (value: string | null | undefined): string | null => (value?.trim() ? value : null);

const ofApple = (one: z.infer<typeof appleReview>): ReadReview => ({
  external_review_id: one.id,
  territory: orNull(one.territory),
  language: null,
  stars: one.stars,
  title: orNull(one.title),
  body: one.body ?? '',
  app_version: null,
  written_at: new Date(one.written_at),
  changed_at: null,
  is_as_it_is: true,
  reply:
    one.reply === null
      ? null
      : { text: one.reply.body, at: dateOf(one.reply.changed_at), is_public: one.reply.is_public },
});
const ofPlay = (one: z.infer<typeof playReview>): ReadReview => ({
  external_review_id: one.review_id,
  territory: null,
  language: orNull(one.language),
  stars: one.stars,
  title: orNull(one.title),
  body: one.text ?? '',
  app_version: orNull(one.app_version),
  written_at: new Date(one.modified_at),
  changed_at: null,
  is_last_change: true,
  reply:
    one.reply === null ? null : { text: one.reply.text, at: dateOf(one.reply.replied_at), is_public: true },
});

/** Every page of a list. A provider that never ends its list is stopped, and the job fails with its reason. */
async function pages<Page extends { next_cursor?: string | null | undefined }>(
  asks: Asks,
  method: string,
  args: object,
  shape: z.ZodType<Page>,
): Promise<Page[]> {
  const read: Page[] = [];
  let cursor: string | null | undefined;
  do {
    const page = await asks.ask(method, { ...args, ...(cursor == null ? {} : { cursor }) }, shape);
    read.push(page);
    cursor = page.next_cursor;
    if (read.length >= pagesMost && cursor != null) throw new Error(`The list of ${method} has no end`);
  } while (cursor != null);
  return read;
}

/** What is stored of the reviews of a listing, as far as the next reading depends on it. */
async function standing({ trx, orgId, clock }: OrgCall, { id }: Listing) {
  const { rows } = await sql<{ newest: Date | null; whole_at: Date | null }>`
    select n.newest,
      -- Older than what any other run asks for, but for those that are asked for because of our reply. So only a
      -- whole reading sees them. Where there is none, the whole list is as short as its last week.
      max(r.last_seen_at) filter (where r.placement_id is null
        and r.written_at < n.newest - ${weekMs} * interval '1 millisecond') as whole_at
    from store_reviews r, (select max(written_at) as newest from store_reviews
      where org_id = ${orgId} and product_source_id = ${id}) n
    where r.org_id = ${orgId} and r.product_source_id = ${id} group by n.newest`.execute(trx);
  const { newest = null, whole_at = null } = rows[0] ?? {};
  const now = clock.now();
  return { newest, is_whole_due: whole_at === null || now.getTime() - whole_at.getTime() >= weekMs, now };
}

/** Reviews that carry a reply of ours which left in the last weeks. */
async function answered({ trx, orgId, clock }: OrgCall, { id }: Listing): Promise<string[]> {
  const rows = await trx
    .selectFrom('store_reviews as r')
    .innerJoin('placements as p', (join) =>
      join.onRef('p.org_id', '=', 'r.org_id').onRef('p.id', '=', 'r.placement_id'),
    )
    .select('r.external_review_id')
    .where('r.org_id', '=', orgOf({ orgId }))
    .where('r.product_source_id', '=', id)
    .where('p.state', '!=', 'removed')
    .where('p.posted_at', '>', new Date(clock.now().getTime() - replyLooksMs))
    .orderBy('p.posted_at', 'desc')
    .limit(50)
    .execute();
  return rows.map(({ external_review_id }) => external_review_id);
}

interface FromStore {
  readonly read: ReadReview[];
  /** The first day whose reviews this reading has for sure. Null: every day. */
  readonly from: string | null;
}

/**
 * The API's last week, and the files once a day and after days that nobody could read. A store account without its
 * bucket has the API alone.
 */
async function readPlay(
  ctx: JobContext,
  asks: Asks,
  package_name: string,
  at: { readonly now: Date; readonly today: string; readonly is_first: boolean; readonly gap: string | null },
): Promise<FromStore> {
  const read: ReadReview[] = [];
  let from = addDays(at.today, 1 - apiKeepsDays);
  if (at.is_first || at.gap !== null || at.now.getUTCHours() < 4) {
    const [year = 0, month = 1] = (at.gap ?? at.today).split('-').map(Number);
    const since = (at.now.getUTCFullYear() - year) * 12 + at.now.getUTCMonth() + 1 - month;
    const length = at.is_first ? monthsAtFirst : Math.min(monthsAtFirst, Math.max(2, since + 1));
    const months = Array.from({ length }, (_, back) =>
      new Date(Date.UTC(at.now.getUTCFullYear(), at.now.getUTCMonth() - back, 1)).toISOString().slice(0, 7),
    ).reverse();
    from = `${months[0]}-01`;
    for (const month of months) {
      try {
        const file = await asks.ask('review_file', { package_name, month }, playFile);
        for (const one of file.reviews) {
          // Stars alone have no page of their own, and so no id. They are in the rating.
          if (one.review_id === null) continue;
          read.push({
            external_review_id: one.review_id,
            territory: null,
            language: orNull(one.language),
            stars: one.stars,
            title: orNull(one.title),
            body: one.text ?? '',
            app_version: orNull(one.app_version),
            written_at: new Date(one.written_at),
            changed_at: dateOf(one.changed_at),
            // The file is days old: a reply that is not in it may have come since.
            ...(one.reply === null
              ? {}
              : { reply: { text: one.reply.text, at: dateOf(one.reply.replied_at), is_public: true } }),
          });
        }
      } catch (error) {
        // A month in which nobody wrote has no file.
        if (isConnectorError(error, 'not_found')) continue;
        if (!isConnectorError(error, 'forbidden')) throw error;
        ctx.log.info({ reason: error.message }, 'The files of reviews cannot be read, and the API is');
        from = addDays(at.today, 1 - apiKeepsDays);
        break;
      }
    }
  }
  const found = await pages(asks, 'reviews', { package_name }, playPage);
  return { read: [...read, ...found.flatMap(({ reviews }) => reviews.map(ofPlay))], from };
}

async function readStore(ctx: JobContext, orgId: string, listing: Listing): Promise<FromStore> {
  const asks = askStore(ctx, orgId, listing);
  const { item_id, store } = listing;
  const { newest, is_whole_due, now, replied, gap } = await ctx.inOrg(orgId, async (call) => ({
    ...(await standing(call, listing)),
    replied: await answered(call, listing),
    gap: await openGap(call, listing, kind),
  }));
  const since =
    newest === null || is_whole_due ? {} : { since: new Date(newest.getTime() - weekMs).toISOString() };
  let read: ReadReview[];
  let from: string | null = null;
  if (store === 'google_play') {
    const today = localTime(now, listing.time_zone).date;
    ({ read, from } = await readPlay(ctx, asks, item_id, { now, today, is_first: newest === null, gap }));
  } else if (store === 'app_store') {
    const found = await pages(asks, 'reviews', { app_id: item_id, ...since }, applePage);
    read = found.flatMap(({ reviews }) => reviews.map(ofApple));
  } else {
    const found = await pages(asks, 'reviews', { item_id, ...since }, chromePage);
    read = found.flatMap(({ reviews }) =>
      reviews.map((one) => ({
        external_review_id: one.external_review_id,
        territory: null,
        language: null,
        stars: one.stars,
        title: null,
        body: one.body ?? '',
        app_version: null,
        written_at: new Date(one.written_at),
        changed_at: null,
        is_as_it_is: true,
      })),
    );
    return { read, from };
  }
  const seen = new Set(
    read.flatMap(({ external_review_id, reply }) => (reply === undefined ? [] : external_review_id)),
  );
  for (const review_id of replied.filter((id) => !seen.has(id))) {
    try {
      read.push(
        store === 'app_store'
          ? ofApple(await asks.ask('review', { app_id: item_id, review_id }, appleReview))
          : ofPlay(await asks.ask('review', { package_name: item_id, review_id }, playReview)),
      );
    } catch (error) {
      // The reviewer or the store took it away, or Google has forgotten it: that says nothing about our reply.
      if (!isConnectorError(error, 'not_found') && !isConnectorError(error, 'invalid')) throw error;
    }
  }
  return { read, from };
}

type Stored = Awaited<ReturnType<typeof storedOf>>[number];
const storedOf = ({ trx, orgId }: OrgCall, { product_id, store }: Listing, ids: readonly string[]) =>
  trx
    .selectFrom('store_reviews')
    .selectAll()
    .where('org_id', '=', orgOf({ orgId }))
    .where('product_id', '=', product_id)
    .where('store', '=', store)
    .where('external_review_id', 'in', [...ids])
    .forUpdate()
    .execute();

const lastChange = ({ changed_at, written_at }: Pick<Stored, 'changed_at' | 'written_at'>): number =>
  (changed_at ?? written_at).getTime();

/**
 * What a reading changes in a row that is there. Its kind is empty again where the words are others. Only a source
 * that dates its changes, as a file of Google Play, can be older than the row.
 */
export function updateOf(row: Stored, read: ReadReview, now: Date) {
  const isNewer = read.is_as_it_is === true || lastChange(read) >= lastChange(row);
  const isEdited =
    isNewer &&
    (row.stars !== read.stars || !sameText(row.title, read.title) || !sameText(row.body, read.body));
  const changed_at = isEdited
    ? lastChange(read) > (read.is_as_it_is === true ? lastChange(row) : row.written_at.getTime())
      ? new Date(lastChange(read))
      : now
    : (row.changed_at ?? read.changed_at);
  const written_at =
    read.is_last_change !== true && read.written_at < row.written_at ? read.written_at : row.written_at;
  // One that waits for Apple is not shown yet, and leaves the one before it standing.
  const reply =
    read.reply === undefined || read.reply?.is_public === false
      ? {}
      : {
          store_reply_text: read.reply?.text ?? null,
          store_replied_at: read.reply === null ? null : (read.reply.at ?? row.store_replied_at ?? now),
        };
  return {
    last_seen_at: now,
    written_at,
    changed_at,
    ...(row.territory === null && read.territory !== null ? { territory: read.territory } : {}),
    ...(row.language === null && read.language !== null ? { language: read.language } : {}),
    ...(isNewer && read.app_version !== null ? { app_version: read.app_version } : {}),
    ...(isEdited
      ? { stars: read.stars, title: read.title, body: read.body, kind: null, hostile: null, sorted_at: null }
      : {}),
    ...reply,
  };
}

/** Our reply is live once the store shows it, and it is removed once the store shows it no more. */
async function followReply(ctx: JobContext, call: OrgCall, row: Stored, read: ReadReview): Promise<void> {
  if (row.placement_id === null || read.reply === undefined) return;
  const now = call.clock.now();
  const org_id = orgOf(call);
  if (read.reply?.is_public === true) {
    const sent = await call.trx
      .selectFrom('placements as p')
      .leftJoin('draft_versions as v', (join) =>
        join.onRef('v.org_id', '=', 'p.org_id').onRef('v.id', '=', 'p.draft_version_id'),
      )
      .select('v.body')
      .where('p.org_id', '=', org_id)
      .where('p.id', '=', row.placement_id)
      .executeTakeFirst();
    await follow(actOf(call), 'placements', row.placement_id, {
      from: ['recorded', 'not_found', 'removed'],
      to: 'live',
      set: {
        verified_by: 'api',
        live_verified_at: now,
        last_checked_at: now,
        live_text: read.reply.text,
        differs_from_approved: sent?.body == null ? null : !sameText(sent.body, read.reply.text),
      },
      event: 'placement.live',
    });
    return;
  }
  // Apple shows a reply that was edited again after up to a day, and it is no less there.
  if (read.reply !== null) return;
  const gone = await follow(actOf(call), 'placements', row.placement_id, {
    from: ['live'],
    to: 'removed',
    set: {
      removed_by_whom: storeName(row.store),
      removed_reason: 'The store does not show the reply any more',
    },
    event: 'placement.removed',
  });
  // A standing approval under which it left releases nothing more until a person has looked (11 section 12).
  if (gone !== null) await contextFor(call, ctx).trip('removed', { kind: 'placement', id: row.placement_id });
}

async function keep(
  ctx: JobContext,
  call: OrgCall,
  listing: Listing,
  read: readonly ReadReview[],
): Promise<void> {
  const now = call.clock.now();
  const org_id = orgOf(call);
  const rows = new Map(
    (
      await storedOf(
        call,
        listing,
        read.map(({ external_review_id }) => external_review_id),
      )
    ).map((row) => [row.external_review_id, row] as const),
  );
  for (const one of read) {
    if (one.stars < 1 || one.stars > 5) continue;
    let row = rows.get(one.external_review_id);
    if (row === undefined) {
      const { reply, is_last_change: _, is_as_it_is: __, ...values } = one;
      const isShown = reply?.is_public === true;
      row = await call.trx
        .insertInto('store_reviews')
        .values({
          ...values,
          org_id,
          product_id: listing.product_id,
          product_source_id: listing.id,
          store: listing.store,
          store_reply_text: isShown ? reply.text : null,
          store_replied_at: isShown ? (reply.at ?? now) : null,
          last_seen_at: now,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
    } else {
      row = await call.trx
        .updateTable('store_reviews')
        .set({ ...updateOf(row, one, now), product_source_id: listing.id })
        .where('org_id', '=', org_id)
        .where('id', '=', row.id)
        .returningAll()
        .executeTakeFirstOrThrow();
    }
    rows.set(one.external_review_id, row);
    await followReply(ctx, call, row, one);
  }
}

/** One transaction for so many, so that a first reading of thousands holds no rows for long. */
const atOnce = 500;

export async function readReviews(ctx: JobContext, of: ListingPayload): Promise<Later | undefined> {
  const listing = await ctx.inOrg(of.org_id, (call) => readListing(call, of.product_source_id));
  if (listing === null || listing.connection_id === null) {
    // Nothing is estimated: the reviews of a store with no connection read "not connected".
    ctx.log.info(
      { product_source_id: of.product_source_id },
      'No connection reads the reviews of this listing',
    );
    return undefined;
  }
  return orWait(ctx, async () => {
    const { read, from } = await readStore(ctx, of.org_id, listing);
    // From the oldest, so that a first reading that breaks off is not taken for a whole one.
    const inOrder = read
      .map((one, at) => ({ one, at }))
      .sort((a, b) => a.one.written_at.getTime() - b.one.written_at.getTime() || a.at - b.at)
      .map(({ one }) => one);
    for (let at = 0; at < inOrder.length; at += atOnce) {
      await ctx.inOrg(of.org_id, (call) => keep(ctx, call, listing, inOrder.slice(at, at + atOnce)));
    }
    await ctx.inOrg(of.org_id, async (call) => {
      await closeGaps(call, listing, kind, from);
      if (listing.store !== 'google_play') return;
      const openTasks = await call.trx
        .selectFrom('tasks')
        .select('id')
        .where('org_id', '=', of.org_id)
        .where('kind', '=', 'measure.repair')
        .where('record_kind', '=', 'product_source')
        .where('record_id', '=', listing.id)
        .where('state', 'in', ['scheduled', 'preparing', 'needs_person', 'held'])
        .execute();
      for (const task of openTasks) {
        await follow(actOf(call), 'tasks', task.id, {
          from: ['scheduled', 'preparing', 'needs_person', 'held'],
          to: 'done',
          event: 'task.done',
        });
      }
    });
    await sortReviews(ctx, of.org_id, listing);
    return undefined;
  });
}

/**
 * After the last try. Google Play forgets a review a week after its last change, and with it the only days on which
 * it takes a reply through its API, so the first missed day is told (11 section 4.3).
 */
export async function reviewsUnread(ctx: JobContext, of: ListingPayload, error: unknown): Promise<void> {
  const listing = await markUnread(ctx, of, kind, error);
  if (listing?.store !== 'google_play') return;
  ctx.log.error(
    {
      alert: 'collector_missed_day',
      level_of_alert: 'warn',
      ...of,
      store: listing.store,
      expires_after_days: apiKeepsDays,
    },
    'The reviews of Google Play were not read, and it forgets them after a week',
  );
  await ctx.inOrg(of.org_id, (call) =>
    raiseTask(call, {
      product_id: listing.product_id,
      kind: 'measure.repair',
      title: 'Restore Google Play review collection',
      reason:
        'Google Play reviews could not be read today. Google Play forgets reviews 7 days after their last change, and the reply window closes with them. Check the Google Play connection.',
      record: { kind: 'product_source', id: listing.id },
    }),
  );
}
