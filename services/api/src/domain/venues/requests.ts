/** What an organization asks of the platform about the rulebook: `venue_requests`. Chapter 13 section 5.12. */
import { refuse } from '@superseo/api-contract/ops';
import type { VenueRequest } from '@superseo/api-contract/ops/main/venue';
import type { VenueRequests } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import { actorsOf } from '../../actors.ts';
import type { ReadContext, WriteContext } from '../../context.ts';
import { type Entry, refOf } from './entry.ts';

type Row = Selectable<VenueRequests>;

const asker = ({ asked_by, asked_via_login_id }: Row) => ({ by: asked_by, via: asked_via_login_id });

async function showRequests(
  ctx: ReadContext,
  rows: readonly Row[],
  entries: ReadonlyMap<string, Entry>,
): Promise<VenueRequest[]> {
  const named = await actorsOf(ctx, rows.map(asker));
  return rows.map((row) => {
    const entry = entries.get(row.venue_id ?? '');
    return {
      id: row.id,
      kind: row.kind as VenueRequest['kind'],
      venue: entry === undefined ? null : refOf(entry),
      name: row.name,
      url: row.url,
      detail: row.detail,
      state: row.state as VenueRequest['state'],
      answer: row.answer,
      answered_at: row.answered_at?.toISOString() ?? null,
      asked: { by: named(asker(row)), at: row.created_at.toISOString() },
    };
  });
}

export async function showRequest(ctx: ReadContext, row: Row, entry: Entry | null): Promise<VenueRequest> {
  const [shown] = await showRequests(ctx, [row], new Map(entry === null ? [] : [[entry.id, entry]]));
  if (shown === undefined) throw new Error('The request was read and is not there');
  return shown;
}

/** The most that `venue.list` tells of what was asked. */
const shownMost = 50;

/** What the organization asked, with the answers, the newest first. */
export async function requestsOf(ctx: ReadContext): Promise<VenueRequest[]> {
  const rows = await ctx.trx
    .selectFrom('venue_requests')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .limit(shownMost)
    .execute();
  const ids = [...new Set(rows.flatMap(({ venue_id }) => (venue_id === null ? [] : [venue_id])))];
  const entries: Entry[] =
    ids.length === 0 ? [] : await ctx.trx.selectFrom('venues').selectAll().where('id', 'in', ids).execute();
  return showRequests(ctx, rows, new Map(entries.map((entry) => [entry.id, entry])));
}

/** The rules that the organization reported for an entry and that wait for an answer, the oldest first. */
export async function reportsOf(ctx: ReadContext, entry: Entry): Promise<VenueRequest[]> {
  const rows = await ctx.trx
    .selectFrom('venue_requests')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('venue_id', '=', entry.id)
    .where('kind', '=', 'report')
    .where('state', '=', 'asked')
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  return showRequests(ctx, rows, new Map([[entry.id, entry]]));
}

const store = (
  ctx: WriteContext,
  values: Pick<Row, 'kind' | 'name' | 'url' | 'detail' | 'venue_id'>,
): Promise<Row> =>
  ctx.trx
    .insertInto('venue_requests')
    .values({
      org_id: ctx.orgId,
      ...values,
      asked_by: ctx.who.membership_id,
      asked_via_login_id: ctx.who.login_id,
    })
    .returningAll()
    .executeTakeFirstOrThrow();

/** Why an entry is read again, in the words of `venue_verifications.trigger`. */
type CheckTrigger = 'admin' | 'report' | 'removal' | 'account_warning' | 'launch';

/** Has an entry read again. A check that waits already is not asked for twice. */
export const queueCheckOf = (
  ctx: Pick<WriteContext, 'enqueue'>,
  venueId: string,
  trigger?: CheckTrigger,
): Promise<void> =>
  ctx.enqueue({
    kind: 'research.verify',
    payload: { venue_id: venueId, ...(trigger === undefined ? {} : { trigger }) },
    key: `research.verify:${venueId}`,
  });

/** Something happened at the place, so its rules may have changed (16 section 12): it is due, and is read again. */
export async function readAgainAfter(
  ctx: Pick<WriteContext, 'enqueue' | 'trx'>,
  venueId: string,
  trigger: 'report' | 'removal' | 'account_warning',
): Promise<void> {
  await sql`select app.venue_mark_due(${venueId})`.execute(ctx.trx);
  await queueCheckOf(ctx, venueId, trigger);
}

/** Keeps the rule as it was read, and has the entry read again. One that waits already is not asked for twice. */
export async function reportEntry(
  ctx: WriteContext,
  entry: Entry,
  { rule, url }: { readonly rule: string; readonly url: string | null },
): Promise<Row> {
  const row = await store(ctx, {
    kind: 'report',
    venue_id: entry.id,
    name: entry.name,
    url,
    detail: rule,
  });
  await readAgainAfter(ctx, entry.id, 'report');
  ctx.record({ kind: 'venue_request', id: row.id, name: entry.name });
  return row;
}

/** An address as two people would write the same one: no scheme, no `www`, no case of the host, no last slash. */
export const plainAddress = (column: string) =>
  sql<string>`regexp_replace(regexp_replace(lower(${sql.ref(column)}), '^https?://(www\\.)?', ''), '/+$', '')`;
export const plainUrl = (url: string): string =>
  url
    .toLowerCase()
    .replace(/^https?:\/\/(www\.)?/, '')
    .replace(/\/+$/, '');

/**
 * Whether a row with a `name` and a `url` is the place that is asked for. Many places have one name, so where both
 * sides have an address it alone decides. The name counts where one of them has none.
 */
export const isSamePlace = ({ name, url }: { readonly name: string; readonly url: string | null }) => {
  const byName = sql<boolean>`lower(name) = ${name.toLowerCase()}`;
  return url === null
    ? byName
    : sql<boolean>`case when url is null then ${byName} else ${plainAddress('url')} = ${plainUrl(url)} end`;
};

/** The request, or the one that the organization has open for the same place. */
export async function askForPlace(
  ctx: WriteContext,
  asked: { readonly name: string; readonly url: string | null; readonly detail: string },
): Promise<Row> {
  const known = await ctx.trx
    .selectFrom('venues')
    .select(['id', 'name'])
    .where(isSamePlace(asked))
    .orderBy('created_at')
    .limit(1)
    .executeTakeFirst();
  if (known !== undefined) {
    throw refuse.state('in the rulebook', `Look at the entry of ${known.name}: ${known.id}.`, 'venue.get');
  }
  const open = await ctx.trx
    .selectFrom('venue_requests')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('kind', '=', 'add')
    .where('state', '=', 'asked')
    .where(isSamePlace(asked))
    .orderBy('created_at')
    .limit(1)
    .executeTakeFirst();
  if (open !== undefined) {
    ctx.unchanged();
    return open;
  }
  const row = await store(ctx, { kind: 'add', venue_id: null, ...asked });
  ctx.record({ kind: 'venue_request', id: row.id, name: asked.name });
  return row;
}
