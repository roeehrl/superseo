/**
 * What a scheduled job is queued for: the records of one organization that its kind reads. Each answers the
 * rest of the payload, and `id` for the key that keeps the same work from being queued twice.
 */
import type { Trx } from '@superseo/db';
import { type RawBuilder, sql } from 'kysely';

export interface Target {
  readonly id: string;
  readonly payload: Readonly<Record<string, unknown>>;
  /** The name of a queue in which one job runs at a time. */
  readonly queue?: string;
}

interface When {
  readonly orgId: string;
  readonly now: Date;
}
export type FindTargets = (trx: Trx, when: When) => Promise<Target[]>;

const list =
  <Row extends { id: string }>(
    query: (when: When) => RawBuilder<Row>,
    target: (row: Row) => Target,
  ): FindTargets =>
  async (trx, when) =>
    (await query(when).execute(trx)).rows.map(target);

/** Records that are read every so many days, each on a day of its own, so that the work is spread. */
const itsDay = (id: string, days: number, now: Date) => sql`
  (${Math.floor(now.getTime() / 86_400_000)}::integer + abs(hashtext(${sql.raw(id)}::text)::bigint)) % ${days}::integer = 0`;

/** A product that was read once and is not archived. Its own pause stops outward work, and not reading. */
const activeProduct = sql`p.state not in ('registered', 'archived')`;

export const organization: FindTargets = async (_trx, { orgId }) => [{ id: orgId, payload: {} }];

export const products = list(
  () => sql<{ id: string }>`select p.id from products p where ${activeProduct} order by p.id`,
  ({ id }) => ({ id, payload: { product_id: id } }),
);

/** The four surfaces that an audit reads, of the products that have the surface. */
export const auditSurfaces = list(
  ({ now }) => sql<{ id: string; product_id: string; engine: string }>`
    select * from (
      select p.id || ':' || e.engine as id, p.id as product_id, e.engine
      from products p cross join (values ('search', 'site'), ('answers', 'site'), ('stores', 'store_listing'),
        ('oss', 'repository')) e (engine, needs)
      where ${activeProduct} and exists (select from product_sources s where s.org_id = p.org_id
        and s.product_id = p.id and s.kind = e.needs and s.removed_at is null)
    ) a where ${itsDay('a.id', 28, now)} order by id`,
  ({ id, product_id, engine }) => ({ id, payload: { product_id, engine } }),
);

const sources = (kind: 'site' | 'store_listing' | 'repository') => () =>
  sql<{ id: string; product_id: string }>`
  select s.id, s.product_id from product_sources s join products p on p.org_id = s.org_id and p.id = s.product_id
  where s.kind = ${kind} and s.removed_at is null and p.state <> 'archived' order by s.id`;

export const sites = list(sources('site'), ({ id, product_id }) => ({
  id,
  payload: { product_id, source_id: id },
}));
const productSource = ({ id }: { id: string }): Target => ({ id, payload: { product_source_id: id } });
export const storeListings = list(sources('store_listing'), productSource);
export const repositories = list(sources('repository'), productSource);

export const mailboxes = list(
  () => sql<{ id: string }>`
    select m.id from mailboxes m where m.state not in ('removed', 'reconnect_needed') order by m.id`,
  ({ id }) => ({ id, payload: { mailbox_id: id }, queue: `mailbox:${id}` }),
);

/** The terms of a store listing name it as their source (27 section 22, line 12). The others are of the web. */
const queries = (store: boolean): FindTargets =>
  list(
    () => sql<{ id: string }>`
      select t.id from tracked_queries t join products p on p.org_id = t.org_id and p.id = t.product_id
      where t.state = 'active' and (t.source_id is not null) = ${store} and p.state <> 'archived' order by t.id`,
    ({ id }) => ({ id, payload: { tracked_query_id: id } }),
  );
export const webQueries = queries(false);
export const storeTerms = queries(true);

export const accounts = list(
  () => sql<{ id: string }>`
    select a.id from accounts a where a.removed_at is null and a.connection_id is not null order by a.id`,
  ({ id }) => ({ id, payload: { account_id: id } }),
);

const placement = ({ id }: { id: string }): Target => ({ id, payload: { placement_id: id } });

/** Every 5 minutes for two hours after it went out, hourly for a day, then daily for 14 days (13 section 4.3). */
export const repliesDue = list(
  ({ now }) => sql<{ id: string }>`
    select p.id from placements p
    where p.state in ('recorded', 'live') and p.pr_number is null and p.posted_at <= ${now}
      and p.posted_at > ${now}::timestamptz - interval '14 days'
      and coalesce(p.replies_until > ${now}, true)
      and (p.replies_checked_at is null or p.replies_checked_at <= ${now}::timestamptz - case
        when p.posted_at > ${now}::timestamptz - interval '2 hours' then interval '4 minutes'
        when p.posted_at > ${now}::timestamptz - interval '1 day' then interval '59 minutes'
        else interval '23 hours 55 minutes' end)
    order by p.id`,
  placement,
);

/** A post of the organization on X, for 30 days. */
export const ownPosts = list(
  ({ now }) => sql<{ id: string }>`
    select p.id from placements p join venues v on v.id = p.venue_id
    where v.network = 'x' and p.state in ('recorded', 'live')
      and p.posted_at > ${now}::timestamptz - interval '30 days' order by p.id`,
  placement,
);

/** An entry on a curated list, while its pull request is open. */
export const openPullRequests = list(
  () => sql<{ id: string }>`select p.id from placements p where p.pr_state = 'open' order by p.id`,
  placement,
);

const productTypes = [
  'store_app',
  'browser_extension',
  'desktop_plugin',
  'open_source',
  'appliance',
  'business_platform',
] as const;
/** The surfaces a tactic can be for. `measure` and `knowledge` hold the platform's own rules (08 section 1). */
const surfaces = ['search', 'answers', 'stores', 'oss', 'communities', 'outreach'] as const;

/** Each pair of product type and surface once in 28 days, so about nine a week (16 section 5.4). */
export function scanPairs(now: Date): Target[] {
  const day = Math.floor(now.getTime() / 86_400_000);
  return productTypes
    .flatMap((product_type) => surfaces.map((surface) => ({ product_type, surface })))
    .filter((_pair, n) => (day + n) % 28 === 0)
    .map((pair) => ({ id: `${pair.product_type}:${pair.surface}`, payload: pair }));
}
