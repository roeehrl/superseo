/** What `queue.runway_get` answers, and the values of `ops.runway_days`: as the job last wrote them. */
import type { Trx } from '@superseo/db';
import { daysUntil } from './dates.ts';
import type { StoredFirstStop, StoredStream } from './types.ts';

interface Dates {
  readonly runs_alone_until: Date | null;
  readonly first_stop_at: Date | null;
  readonly first_stop: StoredFirstStop | null;
}

export interface ProductRunway extends Dates {
  readonly product_id: string;
  readonly key: string;
  readonly name: string;
  readonly streams: readonly StoredStream[];
}

export interface Runway extends Dates {
  /** The organization's. The dates are days of this time zone. */
  readonly time_zone: string;
  readonly products: readonly ProductRunway[];
}

/**
 * The organization's dates, always both of them, and each product with its streams. `product_id` leaves out
 * the other products.
 */
export async function readRunway(
  trx: Trx,
  orgId: string,
  { product_id }: { readonly product_id?: string | undefined } = {},
): Promise<Runway> {
  const organization = await trx
    .selectFrom('organizations')
    .select(['time_zone', 'runs_alone_until', 'first_stop_at', 'first_stop'])
    .where('id', '=', orgId)
    .executeTakeFirstOrThrow();
  const products = await trx
    .selectFrom('products')
    .select(['id as product_id', 'key', 'name', 'runs_alone_until', 'first_stop_at', 'first_stop', 'streams'])
    .where('org_id', '=', orgId)
    .where('state', '!=', 'archived')
    .$if(product_id !== undefined, (query) => query.where('id', '=', product_id ?? ''))
    .orderBy('name')
    .orderBy('id')
    .execute();
  return {
    ...organization,
    first_stop: organization.first_stop as StoredFirstStop | null,
    products: products.map(({ first_stop, streams, ...product }) => ({
      ...product,
      first_stop: first_stop as StoredFirstStop | null,
      streams: streams as unknown as StoredStream[],
    })),
  };
}

/** One value of `ops.runway_days`. `product_id` is null for the organization. */
export interface RunwayDays {
  readonly product_id: string | null;
  readonly days: number;
}

/** For the snapshot at the end of a day. Whoever has no date has no value: that is not zero days. */
export async function runwayDays(trx: Trx, orgId: string, now: Date): Promise<RunwayDays[]> {
  const { time_zone, runs_alone_until, products } = await readRunway(trx, orgId);
  return [{ product_id: null, runs_alone_until }, ...products].flatMap((row) =>
    row.runs_alone_until === null
      ? []
      : [{ product_id: row.product_id, days: daysUntil(row.runs_alone_until, now, time_zone) }],
  );
}
