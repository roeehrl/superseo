/**
 * Clicks of queries that name the product, and of those that do not, where Search Console gives no split of its own.
 * Chapter 09 section 7, chapter 15 section 7.1. A query names the product when it has one of its names in it, or when
 * a person put it into a group that is branded. Queries that Google does not show are in neither of the two.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';

const between = '[^[:alnum:]]*';

/** One pattern of PostgreSQL for all the names, in lower case. Null: there is no name to look for. */
export function patternOf(names: readonly string[]): string | null {
  const found = names.flatMap((name) => {
    const words = name.toLowerCase().match(/[\p{L}\p{N}]+/gu);
    return words === null ? [] : [words.join(between)];
  });
  if (found.length === 0) return null;
  return `(^|[^[:alnum:]])(${[...new Set(found)].join('|')})([^[:alnum:]]|$)`;
}

export interface BrandedDay {
  readonly date: string;
  readonly data_state: 'fresh' | 'final';
  /** Null where no query of that kind was shown. That is not a zero. */
  readonly branded: number | null;
  readonly unbranded: number | null;
}

export async function brandedByNames(
  { trx, orgId }: PortCall<Trx>,
  productId: string,
  days: { readonly from: string; readonly to: string },
  /** Rows that were read earlier are of another property. */
  since: string,
): Promise<BrandedDay[]> {
  const product = await trx
    .selectFrom('products')
    .select(['name', 'key'])
    .where('org_id', '=', orgId)
    .where('id', '=', productId)
    .executeTakeFirst();
  const pattern = product === undefined ? null : patternOf([product.name, product.key]);
  if (pattern === null) return [];
  const { rows } = await sql<{
    date: string;
    fresh: boolean;
    branded: string | null;
    unbranded: string | null;
  }>`
    select date::text as date, bool_or(fresh) as fresh, sum(clicks) filter (where names_it) as branded,
      sum(clicks) filter (where not names_it) as unbranded
    from (
      select r.date, r.clicks, r.data_state = 'fresh' as fresh,
        lower(r.query) ~ ${pattern} or coalesce(g.branded, false) as names_it
      from search_rows r
      left join search_queries q on q.org_id = r.org_id and q.product_id = r.product_id and q.text = r.query
      left join query_groups g on g.org_id = q.org_id and g.id = q.group_id
      where r.org_id = ${orgId} and r.product_id = ${productId} and r.source = 'search_console'
        and r.day_starts_at >= ${`${days.from}T00:00:00Z`}::timestamptz
        and r.day_starts_at <= ${`${days.to}T00:00:00Z`}::timestamptz
        and r.fetched_at >= ${since}::timestamptz
        and r.search_type = 'web' and r.scope = 'overall'
        and r.query is not null and r.page is null and r.country is null and r.device is null) named
    group by date order by date`.execute(trx);
  return rows.map((row) => ({
    date: row.date,
    data_state: row.fresh ? 'fresh' : 'final',
    branded: row.branded === null ? null : Number(row.branded),
    unbranded: row.unbranded === null ? null : Number(row.unbranded),
  }));
}
