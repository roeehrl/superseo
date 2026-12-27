/**
 * What an Analyst reads of a block beside its numbers: the mechanism checks that fell due in it, and the listing tests
 * whose day to be read came. Chapter 15 section 12.1, steps 2 and 5. Our own words alone: what the console said of a
 * test, and the evidence of a check, are text from outside and stay where they are.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';

export interface SeenRow {
  readonly id: string;
  readonly what: string;
  readonly result: string;
  readonly on: string;
}
/** So many the brief of an Analyst takes of each. */
const most = 50;
const cut = (row: SeenRow): SeenRow => ({ ...row, what: row.what.slice(0, 1_000) });

/** One that was looked at and could not be told is no fact, and is left out. What did not fire comes first (11.2). */
export async function checksOf(
  { trx, orgId }: PortCall<Trx>,
  product_id: string,
  { from, to }: { readonly from: string; readonly to: string },
): Promise<SeenRow[]> {
  const { rows } = await sql<SeenRow>`
    select id, concat_ws(': ', check_key, nullif(btrim(description), '')) as what,
      case result when 'fired' then 'It fired' else 'It did not fire' end as result,
      (checked_at at time zone 'UTC')::date::text as "on"
    from mechanism_checks
    where org_id = ${orgId} and product_id = ${product_id} and due_by between ${from}::date and ${to}::date
      and checked_at is not null and result in ('fired', 'did_not_fire')
    order by result = 'fired', due_by desc, id limit ${most}`.execute(trx);
  return rows.map(cut);
}

export async function testsOf(
  { trx, orgId }: PortCall<Trx>,
  product_id: string,
  { from, to }: { readonly from: string; readonly to: string },
): Promise<SeenRow[]> {
  const { rows } = await sql<{
    id: string;
    store: string;
    locale: string;
    element: string;
    verdict: string;
    low: number | null;
    high: number | null;
    on: string;
  }>`
    select id, store, locale, element, result ->> 'verdict' as verdict,
      (result -> 'difference_percent' ->> 'low')::float as low,
      (result -> 'difference_percent' ->> 'high')::float as high,
      (result_recorded_at at time zone 'UTC')::date::text as "on"
    from store_experiments
    where org_id = ${orgId} and product_id = ${product_id} and state in ('read', 'applied')
      and result ->> 'verdict' is not null and read_after between ${from}::date and ${to}::date
    order by read_after desc, id limit ${most}`.execute(trx);
  return rows.map(({ id, store, locale, element, verdict, low, high, on }) =>
    cut({
      id,
      what: `The test of the ${element} in ${store.replaceAll('_', ' ')}, ${locale}`,
      result:
        low === null || high === null
          ? `The store says: ${verdict}`
          : `The store says: ${verdict}, with a difference of ${low} to ${high} percent`,
      on,
    }),
  );
}
