/**
 * When a listening query is read, and where its last reading stopped: `listening_queries`. Chapter 13 section 4.1.
 *
 * Two jobs can read one query: the search, and on Reddit the monitor in a member's session. They share its one
 * `next_poll_at`, which wakes both, so each keeps a time of its own in `poll_cursor` and the row holds the earlier
 * one. A person who wants the query read now sets `next_poll_at`, and then neither time counts.
 */
import { placesOf } from '@superseo/api/domain/venues/override';
import type { ListensFor } from '@superseo/api/listening';
import { sql } from 'kysely';
import { z } from 'zod';
import type { JobContext } from '../context.ts';

export type Part = 'search' | 'monitor';
export const minute = 60_000;
export const hour = 60 * minute;

const partShape = z.object({
  /** When the last reading that went well began. */
  since: z.iso.datetime().nullable().default(null),
  next_at: z.iso.datetime().nullable().default(null),
  error: z.string().nullable().default(null),
  /** When the reading began that has not come to its end: an Operator works on it, or it waits for a person. */
  round: z.iso.datetime().nullable().default(null),
  /**
   * A batch that was larger than one reading: where each of its calls goes on, or null for one that came to its
   * end. `since` moves to `began` only when all of them did, so that nothing between the two is lost.
   */
  more: z
    .object({
      since: z.iso.datetime(),
      began: z.iso.datetime(),
      left: z.record(z.string(), z.record(z.string(), z.string()).nullable()),
    })
    .nullable()
    .default(null),
  /** When a batch of a network that is paid for, or that allows few searches, was cut at its limit. */
  cut_at: z.iso.datetime().nullable().default(null),
  /** The feed of a site without an API, and when it was looked for. Without an address: it has none. */
  feed: z.object({ url: z.string().nullable(), looked_at: z.iso.datetime() }).nullable().default(null),
});
export type PartOfCursor = z.output<typeof partShape>;
const cursorShape = z.object({ search: partShape.optional(), monitor: partShape.optional() });
type Cursor = z.output<typeof cursorShape>;
const nothing: PartOfCursor = partShape.parse({});

function cursorOf(value: string | null): Cursor {
  if (value === null) return {};
  try {
    return cursorShape.catch({}).parse(JSON.parse(value));
  } catch {
    // Not in our form: the query is read as one that was never read.
    return {};
  }
}
const isAt = (at: string | null, then: Date): boolean => at !== null && Date.parse(at) === then.getTime();

export interface Poll {
  readonly query: ListensFor & { readonly network: string; readonly text: string };
  readonly org_id: string;
  readonly route: string;
  /** The time for this part has come. */
  readonly is_due: boolean;
  /** The product or the organization closed or paused the place. */
  readonly is_shut: boolean;
  readonly part: PartOfCursor;
}

/** Null: nobody listens for it any more. */
export async function openPoll(
  ctx: JobContext,
  { org_id, listening_query_id }: { readonly org_id: string; readonly listening_query_id: string },
  part: Part,
): Promise<Poll | null> {
  return ctx.inOrg(org_id, async ({ trx }) => {
    const row = await trx
      .selectFrom('listening_queries as q')
      .innerJoin('products as p', (join) =>
        join.onRef('p.org_id', '=', 'q.org_id').onRef('p.id', '=', 'q.product_id'),
      )
      .selectAll('q')
      .where('q.org_id', '=', org_id)
      .where('q.id', '=', listening_query_id)
      .where('q.state', '=', 'active')
      .where('p.state', '!=', 'archived')
      .where('p.paused', '=', false)
      .forUpdate('q')
      .executeTakeFirst();
    if (row === undefined) return null;
    const entry = await trx
      .selectFrom('venues')
      .selectAll()
      .where('id', '=', row.venue_id)
      .executeTakeFirstOrThrow();
    const tie = await trx
      .selectFrom('product_venues')
      .select('state')
      .where('org_id', '=', org_id)
      .where('product_id', '=', row.product_id)
      .where('venue_id', '=', row.venue_id)
      .executeTakeFirst();
    const [held] = await placesOf({ trx, orgId: org_id }, [entry]);
    const now = ctx.clock.now();
    const cursor = cursorOf(row.poll_cursor);
    const own = cursor[part] ?? nothing;
    const { next_poll_at } = row;
    // None of the two set this time, so a person did.
    const isAsked =
      next_poll_at !== null &&
      next_poll_at <= now &&
      Object.values(cursor).every((one) => !isAt(one?.next_at ?? null, next_poll_at));
    const other = part === 'search' ? 'monitor' : 'search';
    const beside = cursor[other];
    if (isAsked && beside !== undefined && beside.next_at !== null) {
      // This reading moves `next_poll_at`, and the other job could not see any more that it was asked for.
      const told: Cursor = { ...cursor, [other]: { ...beside, next_at: null } };
      await trx
        .updateTable('listening_queries')
        .set({ poll_cursor: JSON.stringify(told) })
        .where('org_id', '=', org_id)
        .where('id', '=', row.id)
        .execute();
    }
    return {
      query: {
        id: row.id,
        product_id: row.product_id,
        language: row.language,
        network: row.network,
        text: row.query,
        entry,
      },
      org_id,
      route: held?.routes.listen_route ?? 'none',
      is_due: isAsked || own.next_at === null || Date.parse(own.next_at) <= now.getTime(),
      is_shut: held?.is_paused === true || tie?.state === 'closed' || tie?.state === 'paused',
      part: own,
    };
  });
}

export interface PollEnd {
  readonly next_at: Date;
  /** Left out: as it was. */
  readonly since?: Date;
  readonly error?: string | null;
  readonly round?: Date | null;
  /** Left out: as it was. A reading that failed for good begins its batch again. */
  readonly more?: PartOfCursor['more'];
  readonly cut_at?: Date;
  readonly feed?: PartOfCursor['feed'];
  /** The reading came to an end, well or not. */
  readonly is_read: boolean;
  /** Of a network that is paid by the read. */
  readonly reads?: number;
  readonly cost_micros?: number;
}

/** Writes what a reading came to, and when the query is read next. In the transaction that stores what was found. */
export async function endPoll(
  call: Parameters<Parameters<JobContext['inOrg']>[1]>[0],
  id: string,
  part: Part,
  end: PollEnd,
): Promise<void> {
  const { trx, orgId, clock } = call;
  const row = await trx
    .selectFrom('listening_queries')
    .select('poll_cursor')
    .where('org_id', '=', orgId)
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst();
  if (row === undefined) return;
  const now = clock.now();
  const cursor = cursorOf(row.poll_cursor);
  const before = cursor[part] ?? nothing;
  const iso = (at: Date | null) => at?.toISOString() ?? null;
  const next: Cursor = {
    ...cursor,
    [part]: {
      since: end.since === undefined ? before.since : iso(end.since),
      next_at: iso(end.next_at),
      error: end.error === undefined ? before.error : end.error,
      round: end.round === undefined ? before.round : iso(end.round),
      more: end.more === undefined ? before.more : end.more,
      cut_at: end.cut_at === undefined ? before.cut_at : iso(end.cut_at),
      feed: end.feed === undefined ? before.feed : end.feed,
    },
  };
  // One whose time has come is queued already, by the same minute that woke this one.
  const times = [next.search, next.monitor].flatMap((one) =>
    one?.next_at == null || Date.parse(one.next_at) <= now.getTime() ? [] : [Date.parse(one.next_at)],
  );
  // Reddit is read through its monitor first, and the alerts add to it (13 section 4.1).
  const last_error = next.monitor?.error ?? next.search?.error ?? null;
  const month = `${now.toISOString().slice(0, 7)}-01`;
  const { reads = 0, cost_micros = 0 } = end;
  await trx
    .updateTable('listening_queries')
    .set({
      poll_cursor: JSON.stringify(next),
      next_poll_at: new Date(times.length === 0 ? end.next_at.getTime() : Math.min(...times)),
      last_error,
      ...(end.is_read ? { last_polled_at: now } : {}),
      ...(end.is_read && end.error === null ? { last_ok_at: now } : {}),
      ...(reads === 0 && cost_micros === 0
        ? {}
        : {
            reads_month: month,
            reads_used: sql<number>`case when reads_month = ${month}::date then reads_used else 0 end + ${reads}`,
            cost_micros: sql<number>`case when reads_month = ${month}::date then cost_micros else 0 end + ${cost_micros}`,
          }),
    })
    .where('org_id', '=', orgId)
    .where('id', '=', id)
    .execute();
}
