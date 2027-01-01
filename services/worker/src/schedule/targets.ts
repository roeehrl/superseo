/**
 * What a scheduled job is queued for: the records of one organization that its kind reads. Each answers the
 * rest of the payload, and `id` for the key that keeps the same work from being queued twice.
 */
import { rankSampling } from '@superseo/api-contract/manifest/metrics';
import { ownInstances } from '@superseo/api-contract/manifest/providers';
import type { Trx } from '@superseo/db';
import { loadRoute } from '@superseo/llm';
import { type RawBuilder, sql } from 'kysely';
import { scanPairsOf } from '../api.ts';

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
/** For the platform's own work. The transaction is one of the admin app. */
export type FindPlatformTargets = (trx: Trx, now: Date) => Promise<Target[]>;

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

/** Organizations that are or were customers at the payment provider, for the daily reconciliation reading. */
export const payers = list(
  () => sql<{ id: string }>`select id from organizations where billing_ref is not null order by id`,
  ({ id }) => ({ id, payload: {} }),
);

export const preparationTargets = list(
  ({ orgId, now }) => sql<{ id: string }>`select p.id from products p
    where p.org_id = ${orgId} and not p.paused and ${activeProduct}
    and not exists (select 1 from agents a where a.org_id=p.org_id and a.product_id=p.id and a.kind='supervisor' and a.paused and a.removed_at is null)
    and exists (select 1 from tasks t where t.org_id = p.org_id and t.product_id = p.id
      and t.state in ('held','scheduled','preparing','needs_person')
      and (t.prepared_at is null or t.prepared_at < ${new Date(now.getTime() - 86400000)}))
    order by p.id`,
  ({ id }) => ({ id, payload: { product_id: id } }),
);

export const products = list(
  () => sql<{ id: string }>`select p.id from products p where ${activeProduct} order by p.id`,
  ({ id }) => ({ id, payload: { product_id: id } }),
);

/** The four surfaces that an audit reads, of the products that have the surface. */
export const auditSurfaces = list(
  ({ now }) => sql<{ id: string; product_id: string; engine: string }>`
    select * from (
      select distinct p.id || ':' || e.engine as id, p.id as product_id, e.engine
      from products p cross join (values ('search', 'site'), ('answers', 'site'), ('answers', 'repository'),
        ('stores', 'store_listing'), ('oss', 'repository')) e (engine, needs)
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
    ({ id }) => ({ id, payload: { tracked_query_id: id }, queue: `query:${id}` }),
  );
const everyWebQuery = queries(false);
/** Queries whose own page changed in the last days, the last changed first, and so many of one product (09 section 4). */
const changedWebQueries = list(
  ({ now }) => sql<{ id: string }>`
    select id from (
      select t.id, row_number() over (partition by t.product_id order by max(s.content_changed_at) desc, t.id) as n
      from tracked_queries t join products p on p.org_id = t.org_id and p.id = t.product_id
        join query_groups g on g.org_id = t.org_id and g.id = t.group_id
        join site_pages s on s.org_id = g.org_id and (s.id = g.page_id or s.query_group_id = g.id)
      where t.state = 'active' and t.source_id is null and p.state <> 'archived'
        and s.content_changed_at > ${now}::timestamptz - make_interval(days => ${rankSampling.daily_days_around_a_change})
      group by t.id, t.product_id) q
    where n <= ${rankSampling.daily_queries_max} order by id`,
  ({ id }) => ({ id, payload: { tracked_query_id: id }, queue: `query:${id}` }),
);
/** All of them on a Monday, and on the other days those around a change. */
export const webQueries: FindTargets = (trx, when) =>
  (when.now.getUTCDay() === 1 ? everyWebQuery : changedWebQueries)(trx, when);
export const storeTerms = queries(true);

export const accounts = list(
  () => sql<{ id: string }>`
    select a.id from accounts a where a.removed_at is null order by a.id`,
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

/** An entry on a curated list, while its pull request is open. The platform's own are followed with their repository. */
export const openPullRequests = list(
  () => sql<{ id: string }>`
    select p.id from placements p where p.pr_state = 'open' and p.route = 'by_hand' order by p.id`,
  placement,
);

/** What each place shows of a product: weekly where an entry is there or was sent, and every 28 days elsewhere. */
export const venueListings = list(
  ({ now }) => sql<{ id: string }>`
    select l.id from venue_listings l join venues v on v.id = l.venue_id
      join products p on p.org_id = l.org_id and p.id = l.product_id
    where p.state <> 'archived' and coalesce(l.url, v.url) is not null
      and case when l.state in ('submitted', 'listed', 'out_of_date')
        then ${itsDay('l.id', 7, now)} else ${itsDay('l.id', 28, now)} end
    order by l.id`,
  ({ id }) => ({ id, payload: { venue_listing_id: id } }),
);

/** A listing experiment that its store has to say something about. */
export const openExperiments = list(
  () => sql<{ id: string }>`
    select e.id from store_experiments e where e.state in ('in_review', 'running') order by e.id`,
  ({ id }) => ({ id, payload: { experiment_id: id } }),
);

/** Each pair of product type and surface once in 28 days, so about nine a week (16 section 5.4). */
export const scanPairs = (now: Date): Target[] =>
  scanPairsOf(now).map((pair) => ({ id: `${pair.product_type}:${pair.surface}`, payload: pair }));

/** The platform's own applications that are in use, and hold a credential or need none (18b section 5.7). */
export const connectors: FindPlatformTargets = async (trx) => {
  const { rows } = await sql<{ id: string }>`
    select a.id from app.provider_app_facts() a
    where a.is_enabled and (a.has_credential or a.provider = any (${ownInstances}::text[]))
    order by a.id`.execute(trx);
  return rows.map(({ id }) => ({ id, payload: { connector_id: id } }));
};

/** Queues a single full `knowledge.embed` pass when non-retired items lack a vector from the current model. */
export const unembeddedKnowledge: FindPlatformTargets = async (trx) => {
  const model = (await loadRoute(trx, 'embed.text', null))?.pairs[0]?.model;
  if (model === undefined) return [];
  const missing = await trx
    .selectFrom('knowledge_items')
    .select('id')
    .where('state', '!=', 'retired')
    .where((eb) => eb.or([eb('embedding', 'is', null), eb('embedding_model', 'is distinct from', model)]))
    .limit(1)
    .executeTakeFirst();
  return missing === undefined ? [] : [{ id: 'all', payload: {} }];
};
