/** What of a product's site is measured for speed. Chapter 09 sections 4 and 5.1. */
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import type { CollectorRun } from '../collecting/index.ts';
import { GiveUpError } from '../define.ts';
import { type PageOfTemplate, templateOf } from './address.ts';

export interface KnownPage extends PageOfTemplate {
  readonly clicks: number;
}

export interface SpeedOf {
  /** `https://shop.example`, the one of the source's target first. */
  readonly origins: readonly string[];
  /** The pages that stand, the oldest first, so that a template keeps the page that stands for it. */
  readonly pages: readonly KnownPage[];
}

const originOf = (address: string): string | null => {
  const url = URL.parse(address);
  return url !== null && /^https?:$/.test(url.protocol) ? url.origin : null;
};

/** The sites that a source of numbers is about: the one that its target names, or every site of the product. */
export function readSites(run: CollectorRun): Promise<SpeedOf> {
  const { ctx, org_id, product_id, source } = run;
  return ctx.inOrg(org_id, async ({ trx }) => {
    const named = originOf(source.target);
    const own = named === null ? await sitesOf(trx, org_id, product_id) : [named];
    if (own.length === 0) throw new GiveUpError('The product has no site to measure');
    const { rows } = await sql<KnownPage>`
      select p.url, p.kind, p.page_set_id, coalesce(c.clicks, 0)::integer as clicks
      from site_pages p left join (
        select r.page, sum(r.clicks) as clicks from search_rows r
        where r.org_id = ${org_id} and r.product_id = ${product_id} and r.query is null and r.page is not null
          and r.country is null and r.device is null
          and r.date > ${run.days.to}::date - 28
        group by r.page
      ) c on c.page = p.url
      where p.org_id = ${org_id} and p.product_id = ${product_id} and p.state <> 'retired'
      order by p.created_at, p.url`.execute(trx);
    return { origins: own, pages: rows.filter(({ url }) => own.includes(originOf(url) ?? '')) };
  });
}

async function sitesOf(trx: Trx, orgId: string, productId: string): Promise<string[]> {
  const rows = await trx
    .selectFrom('product_sources')
    .select('url')
    .where('org_id', '=', orgId)
    .where('product_id', '=', productId)
    .where('kind', 'in', ['site', 'documents'])
    .where('removed_at', 'is', null)
    .orderBy('kind', 'desc')
    .orderBy('created_at')
    .execute();
  return [...new Set(rows.flatMap(({ url }) => originOf(url ?? '') ?? []))];
}

/**
 * The pages to ask the field data of, the ones that say most first: the home pages, one page of each template,
 * and then the ones that search brings the most visitors to. A page with few has no record at Google.
 */
export function pagesThatMatter(pages: readonly KnownPage[], most: number): string[] {
  const seen = new Set<string>();
  const rank = new Map(
    pages.map((page) => {
      const template = templateOf(page);
      const isFirst = !seen.has(template);
      seen.add(template);
      return [page, page.kind === 'home' ? 0 : isFirst ? 1 : 2] as const;
    }),
  );
  return pages
    .toSorted((a, b) => (rank.get(a) ?? 2) - (rank.get(b) ?? 2) || b.clicks - a.clicks)
    .slice(0, most)
    .map(({ url }) => url);
}
