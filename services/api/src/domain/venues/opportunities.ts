/** The conversations that were found or added: `opportunities`. Chapter 13 section 5.1, chapter 27 section 6. */
import type { TextTier } from '@superseo/api-contract/manifest/guardrails';
import type { AccountStandingState } from '@superseo/api-contract/manifest/machines/account_standing';
import type { OpportunityState } from '@superseo/api-contract/manifest/machines/opportunity';

import { refuse } from '@superseo/api-contract/ops';
import type { Opportunity, OpportunityRow } from '@superseo/api-contract/ops/main/venue';
import type { Opportunities } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import { z } from 'zod';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { mustBeThere } from '../../named.ts';
import { pageIn, readPlaceIn } from './cursor.ts';
import { type Entry, refOf } from './entry.ts';
import { reachOf } from './listening.ts';
import { placesOf, postsAsInForce, routeInForce, tierInForce } from './override.ts';
import { accountRef } from './pacing.ts';

export type Conversation = Selectable<Opportunities>;

/** Under this fit a conversation is stored and not shown (13 section 5.1). */
export const shownFrom = 0.5;

const evidenceShape = z.strictObject({
  quote: z.string(),
  from: z.string(),
  source: z.string(),
  read_at: z.iso.datetime({ offset: true }),
});
/**
 * `opportunities.reasons`: why it fits, each with the words it rests on. The words are text from outside, and
 * leave only as such.
 */
export const reasonsShape = z.array(
  z.strictObject({ reason: z.string(), evidence: evidenceShape.nullable().default(null) }),
);
/** `opportunities.risks`. */
export const risksShape = z.array(z.strictObject({ risk: z.string(), is_blocking: z.boolean() }));

/** Fresh for the first half of the reply window of its place, and stale after its end. */
export function freshnessOf(
  row: Pick<Conversation, 'posted_at' | 'seen_at' | 'stale_at' | 'freshness'>,
  now: Date,
): OpportunityRow['freshness'] {
  const { stale_at } = row;
  if (stale_at === null) return row.freshness as OpportunityRow['freshness'];
  if (stale_at <= now) return 'stale';
  const from = (row.posted_at ?? row.seen_at).getTime();
  return now.getTime() < from + (stale_at.getTime() - from) / 2 ? 'fresh' : 'aging';
}

const isOpen = sql<boolean>`o.state in ('new', 'queued')`;
/** The platform posts there as the account that the product uses. */
const postsAs = postsAsInForce(sql<string>`account.id::text`);
/** What was held to when it was answered stays on a conversation that is over. */
const route = sql<OpportunityRow['route']>`coalesce(case when not ${isOpen} then o.route end,
  case when ${postsAs} then 'browser' else ${routeInForce('reply_route')} end)`;
const tier = sql<TextTier>`coalesce(case when not ${isOpen} then o.text_tier end,
  case when ${postsAs} then 'draft_ok' else ${tierInForce()} end)`;

/** Each conversation with its place as it holds for the organization, and the account that would answer. */
const read = (ctx: ReadContext) =>
  ctx.trx
    .selectFrom('opportunities as o')
    .innerJoin('venues as venue', 'venue.id', 'o.venue_id')
    .innerJoin('products as product', (join) =>
      join.onRef('product.org_id', '=', 'o.org_id').onRef('product.id', '=', 'o.product_id'),
    )
    .leftJoin('org_venue_overrides as own', (join) =>
      join.onRef('own.org_id', '=', 'o.org_id').onRef('own.venue_id', '=', 'venue.id'),
    )
    .leftJoin('venues as network', (join) =>
      join
        .onRef('network.network', '=', 'venue.network')
        .on('network.community', 'is', null)
        .on('venue.community', 'is not', null),
    )
    .leftJoin('org_venue_overrides as net', (join) =>
      join.onRef('net.org_id', '=', 'o.org_id').onRef('net.venue_id', '=', 'network.id'),
    )
    .leftJoin('product_venues as tie', (join) =>
      join
        .onRef('tie.org_id', '=', 'o.org_id')
        .onRef('tie.product_id', '=', 'o.product_id')
        .onRef('tie.venue_id', '=', 'o.venue_id'),
    )
    .leftJoin('tasks as task', (join) =>
      join.onRef('task.org_id', '=', 'o.org_id').onRef('task.id', '=', 'o.task_id'),
    )
    .leftJoin('accounts as account', (join) =>
      join
        .onRef('account.org_id', '=', 'o.org_id')
        .on('account.id', '=', sql<string>`coalesce(task.account_id, tie.account_id)`)
        .on('account.removed_at', 'is', null),
    )
    .selectAll('o')
    .select([
      'product.name as product_name',
      'venue.name as venue_name',
      'venue.network',
      'venue.community',
      'account.id as account_id',
      'account.handle',
      'account.label',
      'account.standing',
      'account.standing_reason',
      'account.paused_at as account_paused_at',
      postsAs.as('posts_as_you'),
      route.as('route_now'),
      tier.as('tier_now'),
    ])
    .where('o.org_id', '=', ctx.orgId);

type Read = Awaited<ReturnType<ReturnType<typeof read>['execute']>>[number];

/** The places whose paid reads are spent, by the id of the entry. */
async function spentPlaces(ctx: ReadContext, ids: readonly string[]): Promise<ReadonlySet<string>> {
  if (ids.length === 0) return new Set();
  const entries = await ctx.trx
    .selectFrom('venues')
    .selectAll()
    .where('id', 'in', [...new Set(ids)])
    .execute();
  const spent = new Set<string>();
  for (const held of await placesOf(ctx, entries))
    if ((await reachOf(ctx, held)).is_spent) spent.add(held.entry.id);
  return spent;
}

const percent = (fit: string | null): number | null => (fit === null ? null : Math.round(Number(fit) * 100));

/** `tells`: the title goes into the answer's `outside`. The whole post does, where one is opened. */
async function show(ctx: ReadContext, rows: readonly Read[], tells: boolean): Promise<OpportunityRow[]> {
  const spent = await spentPlaces(
    ctx,
    rows.map(({ venue_id }) => venue_id),
  );
  const named = await actorsOf(
    ctx,
    rows.map((row) => ({ by: row.dismissed_by, via: row.dismissed_via_login_id })),
  );
  return rows.map((row) => {
    if (tells && row.title !== '')
      ctx.outside({
        from: row.author_handle ?? 'unknown',
        source: `opportunity:${row.id}`,
        read_at: row.seen_at,
        text: row.title,
      });
    const { account_id, handle, label } = row;
    return {
      id: row.id,
      product: { id: row.product_id, name: row.product_name },
      venue: refOf({
        id: row.venue_id,
        name: row.venue_name,
        network: row.network,
        community: row.community,
      }),
      url: row.url,
      origin: row.origin as OpportunityRow['origin'],
      kind: row.kind as OpportunityRow['kind'],
      state: row.state as OpportunityState,
      fit: percent(row.fit),
      scored_at: row.scored_at?.toISOString() ?? null,
      reason: reasonsShape.parse(row.reasons)[0]?.reason ?? null,
      risks: risksShape.parse(row.risks),
      missing_fact: row.missing_fact,
      freshness: freshnessOf(row, ctx.now),
      stale_at: row.stale_at?.toISOString() ?? null,
      posted_at: row.posted_at?.toISOString() ?? null,
      seen_at: row.seen_at.toISOString(),
      language: row.language,
      route: row.route_now,
      text_tier: row.tier_now,
      account:
        account_id === null || handle === null || label === null
          ? null
          : accountRef({ id: account_id, handle, label }),
      posts_as_you: row.posts_as_you,
      paid_reads_spent: spent.has(row.venue_id),
      task_id: row.task_id,
      dismissal:
        row.dismissal_reason === null || row.dismissed_at === null
          ? null
          : {
              reason: row.dismissal_reason as NonNullable<OpportunityRow['dismissal']>['reason'],
              note: row.dismissal_note,
              by: named({ by: row.dismissed_by, via: row.dismissed_via_login_id }),
              at: row.dismissed_at.toISOString(),
            },
    };
  });
}

/** One that the caller may see. */
export async function findOpportunity(ctx: ReadContext, id: string, lock = false): Promise<Conversation> {
  const row = await ctx.trx
    .selectFrom('opportunities')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .$if(lock, (query) => query.forUpdate())
    .executeTakeFirst();
  if (row === undefined) throw refuse.notFound('conversation');
  ctx.inScope(row.product_id);
  return row;
}

async function readOne(ctx: ReadContext, id: string): Promise<Read> {
  const row = await read(ctx).where('o.id', '=', id).executeTakeFirst();
  if (row === undefined) throw new Error('The conversation was read and is not there');
  return row;
}

export async function showOpportunity(ctx: ReadContext, id: string): Promise<OpportunityRow> {
  const [row] = await show(ctx, [await readOne(ctx, id)], true);
  if (row === undefined) throw new Error('The conversation was read and is not there');
  return row;
}

/** `cannot_queue` is worked out by what queues it. */
export async function showWhole(
  ctx: ReadContext,
  id: string,
  cannot_queue: string | null,
): Promise<Opportunity> {
  const row = await readOne(ctx, id);
  const [listed] = await show(ctx, [row], false);
  if (listed === undefined) throw new Error('The conversation was read and is not there');
  const post = [row.title, row.extract].filter((words) => words !== '').join('\n\n');
  if (post !== '')
    ctx.outside({
      from: row.author_handle ?? 'unknown',
      source: `opportunity:${row.id}`,
      read_at: row.seen_at,
      text: post,
    });
  const query =
    row.listening_query_id === null
      ? undefined
      : await ctx.trx
          .selectFrom('listening_queries')
          .select(['id', 'query'])
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', row.listening_query_id)
          .executeTakeFirst();
  const added = { by: row.added_by, via: row.added_via_login_id };
  const named = await actorsOf(ctx, [added]);
  return {
    ...listed,
    reasons: reasonsShape.parse(row.reasons).map(({ reason, evidence }) => {
      if (evidence === null) return { reason, evidence };
      const { quote, ...where } = evidence;
      ctx.outside({ ...where, text: quote });
      return { reason, evidence: { ...where, read_at: new Date(where.read_at).toISOString() } };
    }),
    author: row.author_handle,
    account_standing:
      listed.account === null
        ? null
        : {
            standing: row.standing as AccountStandingState,
            reason: row.standing_reason,
            is_paused: row.account_paused_at !== null,
          },
    cannot_queue,
    found_by: {
      run_id: row.scored_run_id,
      query: query ?? null,
      added_by: named(added),
      placement_id: row.placement_id,
    },
  };
}

export interface Wanted {
  readonly product_id?: string | undefined;
  readonly venue_id?: string | undefined;
  readonly kinds?: readonly string[] | undefined;
  readonly routes?: readonly string[] | undefined;
  readonly text_tiers?: readonly string[] | undefined;
  readonly states: readonly string[];
  readonly fit?: number | undefined;
  readonly order: 'fit' | 'newest';
  readonly limit: number;
  readonly cursor?: string | undefined;
}

/** The fit from 0 to 1, or -1 for one that is not scored, when it was seen, and which one it is. */
const placeShape = z.tuple([z.number(), z.iso.datetime(), z.uuid()]);

export async function listOpportunities(ctx: ReadContext, wanted: Wanted) {
  await mustBeThere(ctx, wanted);
  const { venue_id, kinds, routes, text_tiers, states, fit, order, limit } = wanted;
  const productId = wanted.product_id ?? ctx.productId;
  const after = readPlaceIn(placeShape, wanted.cursor);
  const rank = order === 'fit' ? sql<number>`coalesce(o.fit, -1)::float8` : sql<number>`0::float8`;
  const rows = await read(ctx)
    .select(rank.as('rank'))
    .where('o.state', 'in', [...states])
    .$if(productId !== null, (query) => query.where('o.product_id', '=', productId ?? ''))
    .$if(venue_id !== undefined, (query) => query.where('o.venue_id', '=', venue_id ?? ''))
    .$if(kinds !== undefined, (query) => query.where('o.kind', 'in', [...(kinds ?? [])]))
    .$if(routes !== undefined, (query) =>
      query.where(sql<boolean>`${route} = any (${[...(routes ?? [])]}::text[])`),
    )
    .$if(text_tiers !== undefined, (query) =>
      query.where(sql<boolean>`${tier} = any (${[...(text_tiers ?? [])]}::text[])`),
    )
    .$if(fit === undefined, (query) => query.where(sql<boolean>`(o.fit is null or o.fit >= ${shownFrom})`))
    .$if(fit !== undefined && fit > 0, (query) =>
      query.where(sql<boolean>`o.fit >= ${(fit ?? 0) / 100}::numeric`),
    )
    .$if(after !== undefined, (query) =>
      query.where(
        sql<boolean>`(${rank}, o.seen_at, o.id)
          < (${after?.[0] ?? 0}::float8, ${after?.[1] ?? null}::timestamptz, ${after?.[2] ?? null}::uuid)`,
      ),
    )
    // By its place in the select: PostgreSQL sorts by no constant.
    .orderBy('rank', 'desc')
    .orderBy('o.seen_at', 'desc')
    .orderBy('o.id', 'desc')
    .limit(limit + 1)
    .execute();
  const { shown, next_cursor } = pageIn(rows, limit, (row) => [row.rank, row.seen_at.toISOString(), row.id]);
  return {
    items: await show(ctx, shown, true),
    next_cursor,
    has_source: await hasSource(ctx, productId),
  };
}

/** Whether anything that is listened to for the product, or for any, can be read now. */
async function hasSource(ctx: ReadContext, productId: string | null): Promise<boolean> {
  const entries: Entry[] = await ctx.trx
    .selectFrom('venues')
    .selectAll('venues')
    .where((eb) =>
      eb.exists(
        eb
          .selectFrom('listening_queries as q')
          .select('q.id')
          .whereRef('q.venue_id', '=', 'venues.id')
          .where('q.org_id', '=', ctx.orgId)
          .where('q.state', '=', 'active')
          .$if(productId !== null, (query) => query.where('q.product_id', '=', productId ?? '')),
      ),
    )
    .execute();
  // Communities of one network that are listened to by one route are read one way.
  const ways = new Map(
    (await placesOf(ctx, entries)).map((held) => [`${held.entry.network} ${held.routes.listen_route}`, held]),
  );
  for (const held of ways.values()) if ((await reachOf(ctx, held)).is_read) return true;
  return false;
}
