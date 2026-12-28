/** Links to the product on other sites, and mentions with no link. Chapter 09 sections 3, 5.4 and 7. */
import { refuse, type Wire } from '@superseo/api-contract/ops';
import type { Days, EarnedLink } from '@superseo/api-contract/ops/main/metric';
import type { EarnedLinks } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { readValues } from './values.ts';
import { timeZoneOf, type Window } from './window.ts';

export type LinkRow = Selectable<EarnedLinks>;

export async function findEarnedLink(ctx: ReadContext, id: string): Promise<LinkRow> {
  const row = await ctx.trx
    .selectFrom('earned_links')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst();
  if (row === undefined) throw refuse.notFound('link');
  ctx.inScope(row.product_id);
  return row;
}

export async function showLinks(ctx: ReadContext, rows: readonly LinkRow[]): Promise<Wire<EarnedLink>[]> {
  const refOf = (row: LinkRow) => ({ by: row.marked_by, via: row.marked_via_login_id });
  const named = await actorsOf(ctx, rows.map(refOf));
  return rows.map((row) => ({
    id: row.id,
    product_id: row.product_id,
    from_url: row.from_url,
    to_url: row.to_url,
    is_link: row.linked,
    rel: row.rel,
    first_seen_at: row.first_seen,
    last_seen_at: row.last_seen,
    found_by: row.found_by,
    task_id: row.task_id,
    about_product: row.about_product,
    marked_by: named(refOf(row)),
    to_follow_up: !row.linked && row.about_product !== false,
  }));
}

const siteInSql = sql`regexp_replace(lower(split_part(split_part(from_url, '://', 2), '/', 1)), '^www\\.', '')`;
export const siteOf = (url: string): string => {
  const [, rest = url] = url.split('://');
  return (rest.split('/')[0] ?? '').toLowerCase().replace(/^www\./, '');
};

/** What the product earned in all, and what of it is new in these days. */
export async function countLinks(ctx: ReadContext, productId: string | null, { from, to }: Days) {
  const timeZone = await timeZoneOf(ctx);
  const { rows } = await sql<Record<'links' | 'mentions' | 'not_ours', string>>`
    select count(*) filter (where linked) as links,
      count(*) filter (where not linked and about_product is distinct from false) as mentions,
      count(*) filter (where about_product = false) as not_ours
    from earned_links
    where org_id = ${ctx.orgId} and (${productId}::uuid is null or product_id = ${productId}::uuid)`.execute(
    ctx.trx,
  );
  const sites = await sql<{ sites: string; new_sites: string }>`
    select count(*) as sites, count(*) filter (where began between ${from}::date and ${to}::date) as new_sites
    from (select (min(first_seen) at time zone ${timeZone})::date as began from earned_links
      where org_id = ${ctx.orgId} and linked and (${productId}::uuid is null or product_id = ${productId}::uuid)
      group by product_id, ${siteInSql}) s`.execute(ctx.trx);
  const [all, of] = [rows[0], sites.rows[0]];
  return {
    sites: Number(of?.sites ?? 0),
    new_sites: Number(of?.new_sites ?? 0),
    links: Number(all?.links ?? 0),
    mentions: Number(all?.mentions ?? 0),
    not_ours: Number(all?.not_ours ?? 0),
  };
}

/** The visits from each site, as Analytics names them. A product that it says nothing of has no entry. */
export async function visitsBySite(
  ctx: ReadContext,
  productIds: readonly string[],
  window: Window,
): Promise<ReadonlyMap<string, ReadonlyMap<string, number>>> {
  const found = new Map<string, Map<string, number>>();
  if (productIds.length === 0) return found;
  const reads = await readValues(ctx, {
    window,
    compare: false,
    subjects: productIds.map((product_id) => ({ metric: 'site.sessions', product_id })),
    by: 'source',
  });
  for (const { value } of reads) {
    const { product_id: productId, dimensions, value: visits } = value;
    const { source } = dimensions;
    if (productId === null || source === undefined || visits === null) continue;
    const sites = found.get(productId) ?? new Map<string, number>();
    const site = siteOf(source);
    sites.set(site, (sites.get(site) ?? 0) + visits);
    found.set(productId, sites);
  }
  return found;
}
