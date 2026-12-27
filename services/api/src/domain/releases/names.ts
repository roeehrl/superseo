/** The names of what approvals and standing approvals point at, read at once for a whole page. */
import type { TextTier } from '@superseo/api-contract/manifest/guardrails';
import type { ReadContext } from '../../context.ts';
import { tierOf } from '../release/place.ts';

/** The columns that a row of `approvals` and one of `standing_approvals` share. */
export interface Pointing {
  readonly product_id: string | null;
  readonly venue_id: string | null;
  readonly account_id: string | null;
  readonly mailbox_id: string | null;
  readonly campaign_id: string | null;
}

interface Named {
  readonly id: string;
  readonly name: string;
}

export interface Names {
  readonly product: Named | null;
  readonly campaign: Named | null;
  readonly place: {
    readonly id: string;
    readonly name: string;
    readonly network: string;
    readonly community: string | null;
  } | null;
  readonly text_tier: TextTier | null;
  readonly account: { readonly id: string; readonly handle: string; readonly label: string } | null;
  readonly mailbox: { readonly id: string; readonly address: string } | null;
}

export const idsIn = (values: readonly (string | null | undefined)[]): string[] => [
  ...new Set(values.filter((value): value is string => typeof value === 'string')),
];

const byId = <Row extends { readonly id: string }>(rows: readonly Row[]): ReadonlyMap<string, Row> =>
  new Map(rows.map((row) => [row.id, row]));
const none = <Row>(): Promise<Row[]> => Promise.resolve([]);

/** Reads the names behind `rows` at once, and answers how to name each of them. */
export async function namesOf(
  { trx, orgId }: ReadContext,
  rows: readonly Pointing[],
): Promise<(row: Pointing) => Names> {
  const ids = {
    products: idsIn(rows.map(({ product_id }) => product_id)),
    campaigns: idsIn(rows.map(({ campaign_id }) => campaign_id)),
    venues: idsIn(rows.map(({ venue_id }) => venue_id)),
    accounts: idsIn(rows.map(({ account_id }) => account_id)),
    mailboxes: idsIn(rows.map(({ mailbox_id }) => mailbox_id)),
  };
  const products = byId(
    ids.products.length === 0
      ? await none<Named>()
      : await trx
          .selectFrom('products')
          .select(['id', 'name'])
          .where('org_id', '=', orgId)
          .where('id', 'in', ids.products)
          .execute(),
  );
  const campaigns = byId(
    ids.campaigns.length === 0
      ? await none<Named>()
      : await trx
          .selectFrom('campaigns')
          .select(['id', 'name'])
          .where('org_id', '=', orgId)
          .where('id', 'in', ids.campaigns)
          .execute(),
  );
  const venues =
    ids.venues.length === 0
      ? []
      : await trx
          .selectFrom('venues')
          .leftJoin('org_venue_overrides as own', (join) =>
            join.onRef('own.venue_id', '=', 'venues.id').on('own.org_id', '=', orgId),
          )
          .select([
            'venues.id',
            'venues.name',
            'venues.network',
            'venues.community',
            'venues.text_tier',
            'venues.verify_state',
            'own.text_tier as own_tier',
          ])
          .where('venues.id', 'in', ids.venues)
          .execute();
  const places = byId(venues);
  const accounts = byId(
    ids.accounts.length === 0
      ? await none<{ id: string; handle: string; label: string }>()
      : await trx
          .selectFrom('accounts')
          .select(['id', 'handle', 'label'])
          .where('org_id', '=', orgId)
          .where('id', 'in', ids.accounts)
          .execute(),
  );
  const mailboxes = byId(
    ids.mailboxes.length === 0
      ? await none<{ id: string; address: string }>()
      : await trx
          .selectFrom('mailboxes')
          .select(['id', 'address'])
          .where('org_id', '=', orgId)
          .where('id', 'in', ids.mailboxes)
          .execute(),
  );
  return (row) => {
    const place = places.get(row.venue_id ?? '');
    return {
      product: products.get(row.product_id ?? '') ?? null,
      campaign: campaigns.get(row.campaign_id ?? '') ?? null,
      place:
        place === undefined
          ? null
          : { id: place.id, name: place.name, network: place.network, community: place.community },
      text_tier: place === undefined ? null : tierOf(place, place.own_tier),
      account: accounts.get(row.account_id ?? '') ?? null,
      mailbox: mailboxes.get(row.mailbox_id ?? '') ?? null,
    };
  };
}
