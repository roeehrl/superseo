/** One listing of a product in a store, and who reads it. Chapter 11 sections 3 and 4.3. */
import type { ProviderKey } from '@superseo/api-contract/manifest/providers';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';
import type { JobContext } from '../context.ts';
import { type Asks, asksOf } from '../github_jobs/reading.ts';

export type OrgCall = PortCall<Trx>;
export const orgOf = ({ orgId }: Pick<OrgCall, 'orgId'>): string => {
  if (orgId === null) throw new Error('A listing belongs to an organization');
  return orgId;
};

export const listingPayload = z.object({ org_id: z.uuid(), product_source_id: z.uuid() });
export type ListingPayload = z.infer<typeof listingPayload>;

const providers = {
  app_store: 'app_store_connect',
  google_play: 'google_play',
  chrome_web_store: 'chrome_web_store',
} as const satisfies Record<string, ProviderKey>;
export type Store = keyof typeof providers;
export const isStore = (name: string | null): name is Store =>
  name !== null && Object.hasOwn(providers, name);
export const stores = Object.keys(providers) as readonly Store[];

export interface Listing {
  readonly id: string;
  readonly product_id: string;
  readonly store: Store;
  /** Apple's number, the package on Google Play, or the id of the extension. */
  readonly item_id: string;
  /** Two small letters. Null: the store has one page for every country, or nobody chose one. */
  readonly storefront: string | null;
  readonly connection_id: string | null;
  /** Of the organization. A reading belongs to a day there. */
  readonly time_zone: string;
}

/** Null: it was removed, its product is archived, or nothing here reads its store. */
export async function readListing({ trx, orgId }: OrgCall, id: string): Promise<Listing | null> {
  const { rows } = await sql<Omit<Listing, 'store'> & { store: string }>`
    select s.id, s.product_id, s.store, s.store_item_id as item_id, lower(s.storefront) as storefront,
      -- A key of the Chrome Web Store is for one extension, and is known by its id.
      coalesce(s.connection_id, case when s.store = 'chrome_web_store' then (
        select c.id from connections c where c.org_id = s.org_id and c.provider = 'chrome_web_store'
          and c.external_id = s.store_item_id order by c.created_at desc limit 1) end) as connection_id,
      o.time_zone
    from product_sources s
      join products p on p.org_id = s.org_id and p.id = s.product_id
      join organizations o on o.id = s.org_id
    where s.org_id = ${orgId} and s.id = ${id} and s.kind = 'store_listing' and s.removed_at is null
      and s.store_item_id is not null and p.state <> 'archived'`.execute(trx);
  const [row] = rows;
  if (row === undefined || !isStore(row.store)) return null;
  return { ...row, store: row.store };
}

/** What the store answers over the connection of the listing. */
export const askStore = (
  ctx: JobContext,
  orgId: string,
  { store, connection_id }: Pick<Listing, 'store' | 'connection_id'>,
): Asks => asksOf(ctx, orgId, { provider: providers[store], connection_id });

/** The words of a store are compared without the breaks between its lines, which it sets as it likes. */
export const sameText = (one: string | null | undefined, other: string | null | undefined): boolean =>
  (one ?? '').replaceAll(/\s+/g, ' ').trim() === (other ?? '').replaceAll(/\s+/g, ' ').trim();
