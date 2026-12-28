/** The product's entry in a directory, a registry or a list: `venue_listings`. Chapter 10 sections 3 and 5.4. */
import type { VenueListingState } from '@superseo/api-contract/manifest/machines/venue_listing';
import { refuse } from '@superseo/api-contract/ops';
import type { Listing } from '@superseo/api-contract/ops/main/venue';
import type { VenueListings } from '@superseo/db';
import type { Selectable } from 'kysely';
import { z } from 'zod';
import type { ReadContext, WriteContext } from '../../context.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';
import { findProduct, mustBeInUse } from '../products/index.ts';
import { findEntry, refOf } from './entry.ts';

type Row = Selectable<VenueListings>;

/**
 * `venue_listings.facts_shown`: what the entry there says about the product, by what it is about ("price"). The
 * words are text from outside. The check that read them compared each with the fact sheet, and names the fact.
 */
export const listingFactsShape = z.record(
  z.string().min(1),
  z.strictObject({
    text: z.string(),
    against: z.enum(['agrees', 'differs', 'unknown']),
    fact_id: z.uuid().nullable(),
  }),
);

async function show(ctx: ReadContext, rows: readonly Row[]): Promise<Listing[]> {
  if (rows.length === 0) return [];
  const read = rows.map((row) => ({ row, facts: Object.entries(listingFactsShape.parse(row.facts_shown)) }));
  const entries = new Map(
    (
      await ctx.trx
        .selectFrom('venues')
        .select(['id', 'name', 'network', 'community'])
        .where('id', 'in', [...new Set(rows.map(({ venue_id }) => venue_id))])
        .execute()
    ).map((entry) => [entry.id, entry] as const),
  );
  const ids = read.flatMap(({ facts }) =>
    facts.flatMap(([, { fact_id }]) => (fact_id === null ? [] : [fact_id])),
  );
  const facts = new Map(
    ids.length === 0
      ? []
      : (
          await ctx.trx
            .selectFrom('facts')
            .select(['id', 'statement', 'state', 'updated_at'])
            .where('org_id', '=', ctx.orgId)
            .where('id', 'in', [...new Set(ids)])
            .execute()
        ).map((fact) => [fact.id, fact] as const),
  );
  return read.map(({ row, facts: shown }) => {
    const entry = entries.get(row.venue_id);
    if (entry === undefined) throw new Error('A listing is in a place that is not there');
    const at = row.checked_at ?? row.updated_at;
    const tell = (part: string, text: string) =>
      ctx.outside({ from: entry.name, source: `venue_listing:${row.id}#${part}`, read_at: at, text });
    if (row.state_reason !== null) tell('reason', row.state_reason);
    for (const [field, { text }] of shown) if (text !== '') tell(field, text);
    return {
      id: row.id,
      product_id: row.product_id,
      venue: refOf(entry),
      kind: row.kind as Listing['kind'],
      state: row.state as VenueListingState,
      has_reason: row.state_reason !== null,
      url: row.url,
      facts: shown.map(([field, { against, fact_id }]) => {
        const fact = fact_id === null ? undefined : facts.get(fact_id);
        return {
          field,
          against,
          fact: fact?.state === 'confirmed' ? { id: fact.id, statement: fact.statement } : null,
        };
      }),
      checked_at: row.checked_at?.toISOString() ?? null,
      is_outdated: shown.some(([, { fact_id }]) => {
        if (fact_id === null) return false;
        const fact = facts.get(fact_id);
        return fact === undefined || fact.state !== 'confirmed' || fact.updated_at > at;
      }),
    };
  });
}

export async function showListing(ctx: ReadContext, row: Row): Promise<Listing> {
  const [shown] = await show(ctx, [row]);
  if (shown === undefined) throw new Error('The listing was read and is not there');
  return shown;
}

export async function findListing(ctx: ReadContext, id: string): Promise<Row> {
  const row = await ctx.trx
    .selectFrom('venue_listings')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (row === undefined) throw refuse.notFound('listing');
  ctx.inScope(row.product_id);
  return row;
}

export async function listListings(
  ctx: ReadContext,
  wanted: {
    readonly product_id?: string | undefined;
    readonly kinds?: readonly string[] | undefined;
    readonly states?: readonly string[] | undefined;
    readonly limit: number;
    readonly cursor?: string | undefined;
  },
) {
  const { kinds, states, limit } = wanted;
  const productId = wanted.product_id ?? ctx.productId;
  const rows = await ctx.trx
    .selectFrom('venue_listings as listing')
    .selectAll()
    .where('listing.org_id', '=', ctx.orgId)
    .where(isAfter('listing.created_at', 'listing.id', readCursor(wanted.cursor)))
    .$if(productId !== null, (query) => query.where('listing.product_id', '=', productId ?? ''))
    .$if(kinds !== undefined, (query) => query.where('listing.kind', 'in', [...(kinds ?? [])]))
    .$if(states !== undefined, (query) => query.where('listing.state', 'in', [...(states ?? [])]))
    .orderBy('listing.created_at', 'desc')
    .orderBy('listing.id', 'desc')
    .limit(limit + 1)
    .execute();
  const { items, next_cursor } = toPage(
    rows,
    limit,
    (row) => [row.created_at, row.id],
    (row) => row,
  );
  return { items: await show(ctx, items), next_cursor };
}

const rulesShape = z.array(z.object({ text: z.string() }));

/** What each place asks of an entry: its own rules as they were read, or without any what works there. */
export async function rulesOf(
  ctx: ReadContext,
  places: readonly { readonly venue_id: string }[],
): Promise<ReadonlyMap<string, string>> {
  if (places.length === 0) return new Map();
  const rows = await ctx.trx
    .selectFrom('venues')
    .select(['id', 'rules', 'works_there'])
    .where('id', 'in', [...new Set(places.map(({ venue_id }) => venue_id))])
    .execute();
  return new Map(
    rows.flatMap(({ id, rules, works_there }) => {
      const said = rulesShape.parse(rules).map(({ text }) => text.trim());
      const text = said.filter((one) => one !== '').join(' ') || works_there.trim();
      return text === '' ? [] : [[id, text]];
    }),
  );
}

/** Has the entry read. Without an address of its own it is looked for on the page of the place. */
export async function askToCheck(ctx: WriteContext, id: string): Promise<Row> {
  const row = await findListing(ctx, id);
  mustBeInUse(await findProduct(ctx, row.product_id));
  const entry = await findEntry(ctx, row.venue_id);
  if (row.url === null && entry.url === null)
    throw refuse.state(
      'without an address',
      `Nobody recorded where the product stands on ${entry.name}. Record the submission with its address first.`,
      'placement.record',
    );
  await ctx.enqueue({
    kind: 'collect.venue_listing',
    payload: { venue_listing_id: row.id },
    key: `collect.venue_listing:${row.id}`,
  });
  ctx.record({ kind: 'venue_listing', id: row.id, name: entry.name, product_id: row.product_id });
  return row;
}
