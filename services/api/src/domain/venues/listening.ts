/** What is listened for at a place for a product: `listening_queries`. Chapter 13 section 4, chapter 27 section 6. */
import type { ProductVenueState } from '@superseo/api-contract/manifest/machines/product_venue';
import { provider } from '@superseo/api-contract/manifest/providers';
import { refuse } from '@superseo/api-contract/ops';
import type { Listening } from '@superseo/api-contract/ops/main/venue';
import type { ListeningQueries } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import { z } from 'zod';
import { actorsOf } from '../../actors.ts';
import type { ReadContext, WriteContext } from '../../context.ts';
import { adapters } from '../connections/index.ts';
import { dataOf } from '../sources/reach.ts';
import { type Entry, type Routes, refOf } from './entry.ts';
import type { Held } from './override.ts';
import { accountRef } from './pacing.ts';
import { connectionFor, type SourceState, sourceOf, works } from './sources.ts';
import { findTie } from './ties.ts';

type Query = Selectable<ListeningQueries>;

const queriesOf = (ctx: ReadContext, productId: string, venueId: string): Promise<Query[]> =>
  ctx.trx
    .selectFrom('listening_queries')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('venue_id', '=', venueId)
    .orderBy('created_at')
    .orderBy('query')
    .orderBy('id')
    .execute();

const healthOf = (row: Query): Listening['queries'][number]['health'] => {
  if (row.state === 'paused') return 'paused';
  if (row.last_error !== null) return 'failing';
  return row.last_ok_at === null ? 'waiting' : 'healthy';
};

const paidSchema = z
  .object({ paid: z.object({ month: z.string(), spent_micros: z.number() }) })
  .catch({ paid: { month: '', spent_micros: 0 } });

type Source = NonNullable<ReturnType<typeof sourceOf>>;
type Connection = Awaited<ReturnType<typeof connectionFor>>;

/** What a connection spent on paid reads this month, and the most it may. The month is that of UTC (23 section 16). */
async function paidMoney(
  ctx: ReadContext,
  source: Source,
  connection: NonNullable<Connection>,
): Promise<{ readonly spent: number; readonly budget: number }> {
  const month = ctx.now.toISOString().slice(0, 7);
  const set = await ctx.trx
    .selectFrom('budgets')
    .select('amount_micros')
    .where('org_id', '=', ctx.orgId)
    .where('subject', '=', 'connection')
    .where('connection_id', '=', connection.id)
    .where('period', '=', 'month')
    .executeTakeFirst();
  const byDefault = (await adapters()).get(source.provider)?.month_budget_micros ?? 0;
  const { paid } = paidSchema.parse(connection.quota);
  return {
    spent: paid.month === month ? paid.spent_micros : 0,
    budget: set === undefined ? byDefault : Number(set.amount_micros),
  };
}

type Shown = Listening['sources'][number];
type Readable = { readonly entry: Entry; readonly routes: Routes };

interface Read {
  readonly shown: Shown;
  /** Of the provider that is asked. Null: it is a page, or the open web. */
  readonly source: Source | null;
  readonly connection: Connection;
}

/** The open web is searched for a site that the platform reads in a browser (13 section 4.1). */
const openWeb = 'web_search';

/**
 * The account in whose session the monitor of Reddit is read: the one that `listening_next_poll` takes, and what
 * its sign-in is worth now.
 */
async function monitorOf(ctx: ReadContext, { network }: Entry): Promise<Pick<Shown, 'state' | 'account'>> {
  const accounts = await ctx.trx
    .selectFrom('accounts as account')
    .innerJoin('venues as place', 'place.id', 'account.venue_id')
    .select(['account.id', 'account.handle', 'account.label', 'account.paused_at'])
    .where('account.org_id', '=', ctx.orgId)
    .where('place.network', '=', network)
    .where('account.removed_at', 'is', null)
    .orderBy(sql`account.paused_at is not null`)
    .orderBy('account.created_at')
    .limit(1)
    .execute();
  const [account] = accounts;
  if (account === undefined) return { state: 'needs_account', account: null };
  const ref = accountRef(account);
  if (account.paused_at !== null) return { state: 'paused', account: ref };
  const ready = await ctx.trx
    .selectFrom('browser_profiles')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('account_id', '=', account.id)
    .where('state', '=', 'ready')
    .limit(1)
    .executeTakeFirst();
  return { state: ready === undefined ? 'needs_sign_in' : 'healthy', account: ref };
}

/** The provider that is asked, with its connection where it needs one. */
async function searched(ctx: ReadContext, source: Source): Promise<Read> {
  const connection = source.needs_connection ? await connectionFor(ctx, source) : undefined;
  return {
    source,
    connection,
    shown: {
      provider: source.provider,
      name: provider(source.provider).name,
      kind: 'search',
      state: source.needs_connection
        ? ((connection?.state as SourceState | undefined) ?? 'needs_connection')
        : 'healthy',
      connection_id: connection?.id ?? null,
      account: null,
      last_ok_at: connection?.last_ok_at?.toISOString() ?? null,
    },
  };
}

/**
 * What a place is read from by the route that holds there, the one that its queries are read through first. Reddit
 * is read in a member's own session, and an alert service adds to it where one is connected. Every other place that
 * is read in a browser is found on the open web.
 */
async function readsOf(ctx: ReadContext, { entry, routes }: Readable): Promise<Read[]> {
  const { listen_route: route } = routes;
  if (route !== 'api' && route !== 'browser') return [];
  const source = sourceOf(entry);
  if (route === 'api') return source === undefined ? [] : [await searched(ctx, source)];
  const plain = { source: null, connection: undefined };
  if (entry.network !== 'reddit') {
    const { name } = provider(openWeb);
    const shown = { provider: openWeb, name, kind: 'search', state: 'healthy', connection_id: null } as const;
    return [{ ...plain, shown: { ...shown, account: null, last_ok_at: null } }];
  }
  const monitor: Read = {
    ...plain,
    shown: {
      provider: 'reddit',
      name: provider('reddit').name,
      kind: 'signed_in_page',
      ...(await monitorOf(ctx, entry)),
      connection_id: null,
      last_ok_at: null,
    },
  };
  const alerts = source === undefined ? undefined : await searched(ctx, source);
  return alerts?.connection === undefined ? [monitor] : [monitor, alerts];
}

/** Whether a place can be read now, and whether its paid reads are spent. */
export async function reachOf(
  ctx: ReadContext,
  held: Readable,
): Promise<{ readonly is_read: boolean; readonly is_spent: boolean }> {
  const reads = await readsOf(ctx, held);
  let is_spent = false;
  for (const { source, connection } of reads) {
    if (source?.is_paid !== true || connection === undefined) continue;
    const money = await paidMoney(ctx, source, connection);
    is_spent ||= money.spent >= money.budget;
  }
  return { is_read: reads.some(({ shown }) => works(shown.state)), is_spent };
}

async function paidReads(
  ctx: ReadContext,
  source: Source,
  connection: Connection,
  queries: Listening['queries'],
): Promise<NonNullable<Listening['paid_reads']>> {
  const month = ctx.now.toISOString().slice(0, 7);
  const money = connection === undefined ? null : await paidMoney(ctx, source, connection);
  return {
    month,
    reads: queries.reduce((all, { reads_this_month }) => all + reads_this_month, 0),
    cost_micros: queries.reduce((all, { cost_this_month_micros }) => all + cost_this_month_micros, 0),
    connection_spent_micros: money?.spent ?? null,
    budget_micros: money?.budget ?? null,
    left_micros: money === null ? null : Math.max(0, money.budget - money.spent),
    is_spent: money !== null && money.spent >= money.budget,
    starts_again_at: new Date(Date.UTC(ctx.now.getUTCFullYear(), ctx.now.getUTCMonth() + 1, 1)).toISOString(),
  };
}

/** What a source said is text from outside, whoever the source is. */
function tell(ctx: ReadContext, from: string, source: string, at: Date | null, text: string | null): void {
  if (text !== null && text.trim() !== '') ctx.outside({ from, source, read_at: at ?? ctx.now, text });
}

export async function showListening(ctx: ReadContext, productId: string, held: Held): Promise<Listening> {
  const { entry, routes } = held;
  const month = ctx.now.toISOString().slice(0, 7);
  const rows = await queriesOf(ctx, productId, entry.id);
  const tie = await findTie(ctx, productId, entry.id);
  const named = await actorsOf(
    ctx,
    rows.map((row) => ({ by: row.set_by, via: row.set_via_login_id })),
  );
  const queries = rows.map((row): Listening['queries'][number] => {
    const isThisMonth = row.reads_month !== null && row.reads_month.slice(0, 7) === month;
    if (row.state === 'active') {
      tell(ctx, entry.name, `listening_query:${row.id}`, row.last_polled_at, row.last_error);
    }
    return {
      id: row.id,
      query: row.query,
      language: row.language,
      state: row.state as 'active' | 'paused',
      health: healthOf(row),
      next_poll_at: row.next_poll_at?.toISOString() ?? null,
      last_polled_at: row.last_polled_at?.toISOString() ?? null,
      last_ok_at: row.last_ok_at?.toISOString() ?? null,
      reads_this_month: isThisMonth ? row.reads_used : 0,
      cost_this_month_micros: isThisMonth ? Number(row.cost_micros) : 0,
      set_by: named({ by: row.set_by, via: row.set_via_login_id }),
      updated_at: row.updated_at.toISOString(),
    };
  });
  const last = rows.reduce<Date | null>(
    (newest, { last_ok_at: at }) => (at !== null && (newest === null || at > newest) ? at : newest),
    null,
  );
  const polled = rows.filter((row) => row.state === 'active' && row.last_polled_at !== null);
  const isFailing = polled.length > 0 && polled.every(({ last_error }) => last_error !== null);
  const reads = await readsOf(ctx, held);
  const sources = reads.map(({ shown, connection }, index): Shown => {
    if (connection !== undefined && connection.state !== 'healthy') {
      const from = `connection:${connection.id}`;
      tell(ctx, shown.name, from, connection.last_checked_at, connection.state_reason);
    }
    // The queries are read through the first. A source that is there and answers none of them is not well.
    if (index > 0) return shown;
    return {
      ...shown,
      state: shown.state === 'healthy' && isFailing ? 'degraded' : shown.state,
      last_ok_at: last?.toISOString() ?? null,
    };
  });
  const paid = reads.find(({ source }) => source?.is_paid === true);
  return {
    product_id: productId,
    venue: refOf(entry),
    listen_route: routes.listen_route,
    tie: tie === undefined ? null : { id: tie.id, state: tie.state as ProductVenueState },
    queries,
    sources,
    paid_reads: paid?.source == null ? null : await paidReads(ctx, paid.source, paid.connection, queries),
  };
}

export interface Wanted {
  readonly query: string;
  readonly language: string;
  readonly state: 'active' | 'paused';
}

const keyOf = ({ query, language }: Pick<Wanted, 'query' | 'language'>) => `${language}\n${query}`;

/**
 * Makes what is listened for what was asked. A query that stays keeps its health and its place in the source.
 * Answers false when it was so already.
 */
export async function setListening(
  ctx: WriteContext,
  product: { readonly id: string },
  held: Held,
  wanted: readonly Wanted[],
): Promise<boolean> {
  const { entry, routes } = held;
  const keys = new Set(wanted.map(keyOf));
  if (keys.size !== wanted.length) throw refuse.invalid('queries', 'The same words are there twice.');
  if (wanted.length > 0 && (routes.listen_route === 'none' || routes.listen_route === 'by_hand')) {
    throw refuse.state(
      routes.listen_route === 'none' ? 'not listened to' : 'read by hand',
      `The platform does not listen at ${entry.name}. Add a conversation by its address.`,
      'venue.opportunity_add',
    );
  }
  const tie = await findTie(ctx, product.id, entry.id, true);
  if (wanted.length > 0 && tie?.state === 'closed') {
    throw refuse.state('closed', 'This place is closed for the product. Open it first.', 'venue.product_set');
  }
  if (wanted.length > 0 && tie === undefined) {
    dataOf(await ctx.call('venue.product_set', { product_id: product.id, venue_id: entry.id }));
  }
  const rows = await queriesOf(ctx, product.id, entry.id);
  const known = new Map(rows.map((row) => [keyOf(row), row]));
  const gone = rows.filter((row) => !keys.has(keyOf(row)));
  const who = { set_by: ctx.who.membership_id, set_via_login_id: ctx.who.login_id };
  let isChanged = gone.length > 0;
  if (gone.length > 0) {
    await ctx.trx
      .deleteFrom('listening_queries')
      .where('org_id', '=', ctx.orgId)
      .where(
        'id',
        'in',
        gone.map(({ id }) => id),
      )
      .execute();
  }
  for (const one of wanted) {
    const row = known.get(keyOf(one));
    if (row?.state === one.state) continue;
    isChanged = true;
    // The sweep finds it by this moment, and the Listener reads it for the first time.
    const next_poll_at = one.state === 'active' ? ctx.now : null;
    if (row === undefined) {
      await ctx.trx
        .insertInto('listening_queries')
        .values({
          org_id: ctx.orgId,
          product_id: product.id,
          venue_id: entry.id,
          network: entry.network,
          ...one,
          next_poll_at,
          ...who,
        })
        .execute();
    } else {
      await ctx.trx
        .updateTable('listening_queries')
        .set({ state: one.state, next_poll_at, ...who })
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', row.id)
        .execute();
    }
  }
  return isChanged;
}
