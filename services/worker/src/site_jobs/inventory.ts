/** The rows of `site_pages`, as a crawl finds and keeps them. Chapter 09 sections 3 and 5.5, chapter 21 section 25. */
import { everFailedInSql } from '@superseo/api/domain/sources/audits';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import type { JobContext } from '../context.ts';
import { kindOf, pageAddress, type Site, samePage } from './address.ts';
import type { CrawledPage } from './store.ts';

export interface OwnSource {
  readonly org_id: string;
  readonly product_id: string;
  readonly source_id: string;
}
export interface KnownRow {
  readonly id: string;
  readonly url: string;
  readonly kind: string;
  readonly page_set_id: string | null;
  readonly state: string;
  readonly last_fetched_at: Date | null;
}

export const readKnown = (ctx: JobContext, { org_id, product_id }: OwnSource): Promise<KnownRow[]> =>
  ctx.inOrg(org_id, ({ trx }) =>
    trx
      .selectFrom('site_pages')
      .select(['id', 'url', 'kind', 'page_set_id', 'state', 'last_fetched_at'])
      .where('org_id', '=', org_id)
      .where('product_id', '=', product_id)
      .orderBy('created_at')
      .orderBy('url')
      .execute(),
  );

const ageReason = 'No real change for';

/** Whether the page says that it is another one's double, such as a list in another order. */
const isDouble = ({ final_url, markup }: CrawledPage): boolean => {
  const canonical = markup?.canonicals[0];
  return canonical !== undefined && samePage(canonical) !== samePage(final_url);
};

/** A page of its own: it answered, and it is HTML. */
export const isPage = (page: CrawledPage): boolean => page.status === 200 && page.markup !== null;

const hasOpenFinding = async ({ trx, orgId }: PortCall<Trx>, id: string): Promise<boolean> =>
  (await trx
    .selectFrom('audit_findings')
    .select('id')
    .where('org_id', '=', orgId)
    .where('page_id', '=', id)
    .where('state', 'in', ['open', 'task_queued'])
    .where(everFailedInSql('audit_findings'))
    .limit(1)
    .executeTakeFirst()) !== undefined;

/**
 * Keeps what one slice of a crawl read, and answers how many pages say something else than before. What a person set
 * on a page stands: its kind, its file, its group and that it is left alone.
 */
export function keepPages(
  ctx: JobContext,
  source: OwnSource,
  read: readonly CrawledPage[],
  of: { readonly site: Site; readonly started_at: Date; readonly is_first: boolean },
): Promise<number> {
  const { org_id, product_id, source_id } = source;
  const { machines } = ctx.ports;
  const pages = read.filter(isPage);
  if (pages.length === 0) return Promise.resolve(0);
  return ctx.inOrg(org_id, async (call) => {
    const { trx } = call;
    const rows = await trx
      .selectFrom('site_pages')
      .selectAll()
      .where('org_id', '=', org_id)
      .where('product_id', '=', product_id)
      .orderBy('id')
      .forUpdate()
      .execute();
    const byAddress = new Map(rows.map((row) => [safeKey(row.url), row]));
    const changed: string[] = [];
    for (const page of pages) {
      const { markup, final_url } = page;
      if (markup === null) continue;
      const fetched_at = new Date(page.fetched_at);
      const found = {
        title: (markup.title ?? '').slice(0, 1_000),
        canonical_url: markup.canonicals[0] ?? null,
        language: markup.language?.slice(0, 35) ?? null,
        content_hash: markup.content_hash,
        last_fetched_at: fetched_at,
      };
      const lastmod_declared = page.lastmod === null ? null : new Date(page.lastmod);
      const row = byAddress.get(samePage(final_url));
      if (row === undefined) {
        if (isDouble(page)) continue;
        const made = await trx
          .insertInto('site_pages')
          .values({
            id: call.ids.next(),
            org_id,
            product_id,
            source_id,
            url: final_url,
            kind: kindOf(final_url, of.site),
            ...found,
            lastmod_declared,
            // Nobody knows how old a page of the first inventory is. One that comes later is new.
            content_changed_at: of.is_first ? null : fetched_at,
          })
          .returningAll()
          .executeTakeFirstOrThrow();
        byAddress.set(samePage(final_url), made);
        await machines.created(call, { table: 'site_pages', id: made.id, state: 'new', product_id });
        continue;
      }
      // The machine has no way back from there.
      if (row.state === 'retired') continue;
      const isChanged = row.content_hash !== null && row.content_hash !== found.content_hash;
      if (isChanged) changed.push(row.url);
      await trx
        .updateTable('site_pages')
        .set({
          ...found,
          source_id: row.source_id ?? source_id,
          ...(page.in_sitemap ? { lastmod_declared } : {}),
          ...(isChanged ? { content_changed_at: fetched_at } : {}),
        })
        .where('org_id', '=', org_id)
        .where('id', '=', row.id)
        .execute();
      const isReadAgain = row.state === 'new' && row.created_at < of.started_at;
      const isRenewed = isChanged && row.state === 'needs_refresh' && row.state_reason.startsWith(ageReason);
      if ((isReadAgain && !(await hasOpenFinding(call, row.id))) || isRenewed) {
        await machines.transition(call, {
          table: 'site_pages',
          id: row.id,
          to: 'ok',
          set: { state_reason: '' },
        });
      }
    }
    await markFactsOf(call, source, changed);
    return changed.length;
  });
}

export interface PriorPage {
  readonly content_hash: string | null;
  readonly lastmod_declared: string | null;
}

/** Previous `content_hash` and `lastmod_declared` from `site_pages`, keyed by `samePage(url)`. */
export const readPrior = (
  ctx: JobContext,
  { org_id, product_id }: OwnSource,
): Promise<Map<string, PriorPage>> =>
  ctx.inOrg(org_id, async ({ trx }) => {
    const rows = await trx
      .selectFrom('site_pages')
      .select(['url', 'content_hash', 'lastmod_declared'])
      .where('org_id', '=', org_id)
      .where('product_id', '=', product_id)
      .execute();
    return new Map(
      rows.map((row) => [
        safeKey(row.url),
        {
          content_hash: row.content_hash,
          lastmod_declared: row.lastmod_declared?.toISOString() ?? null,
        },
      ]),
    );
  });

const safeKey = (url: string): string => (URL.canParse(url) ? samePage(url) : url);

/** The facts that were read from these pages and still stand are looked at again. Chapter 07 and 09 section 5.5. */
async function markFactsOf(call: PortCall<Trx>, { source_id }: OwnSource, urls: readonly string[]) {
  if (urls.length === 0) return;
  const { trx, orgId, clock } = call;
  const facts = await trx
    .selectFrom('facts')
    .select(['id', 'source_url'])
    .where('org_id', '=', orgId)
    .where('source_id', '=', source_id)
    .where('source_url', 'is not', null)
    .where('state', 'in', ['proposed', 'confirmed'])
    .where('source_changed_at', 'is', null)
    .execute();
  const pages = new Set(urls.map(safeKey));
  const ids = facts.flatMap(({ id, source_url }) => {
    const address = pageAddress(source_url ?? '');
    return address !== null && pages.has(samePage(address)) ? [id] : [];
  });
  if (ids.length === 0) return;
  await trx
    .updateTable('facts')
    .set({ source_changed_at: clock.now() })
    .where('org_id', '=', orgId)
    .where('id', 'in', ids)
    .execute();
}

/**
 * The end of a whole crawl: pages that were not there twice are retired, and pages that did not really change for a
 * year, or for half a year where staleness costs most, are marked.
 */
export async function closeInventory(
  ctx: JobContext,
  call: PortCall<Trx>,
  { org_id, product_id, source_id }: OwnSource,
  gone: readonly { readonly url: string; readonly why: string }[],
): Promise<void> {
  const { trx } = call;
  const { machines } = ctx.ports;
  for (const { url, why } of gone) {
    const row = await trx
      .selectFrom('site_pages')
      .select(['id', 'state'])
      .where('org_id', '=', org_id)
      .where('product_id', '=', product_id)
      .where('url', '=', url)
      .executeTakeFirst();
    if (row === undefined || row.state === 'retired') continue;
    await machines.transition(call, {
      table: 'site_pages',
      id: row.id,
      to: 'retired',
      set: { state_reason: why },
    });
  }
  const { rows: old } = await sql<{ id: string; months: number }>`
    select id, months from (
      select id, coalesce(content_changed_at, created_at) as since,
        case when kind in ('comparison', 'product') then 6 else 12 end as months
      from site_pages
      where org_id = ${org_id} and product_id = ${product_id} and source_id = ${source_id}
        and state in ('new', 'ok') and not left_alone
    ) p where since <= ${call.clock.now()}::timestamptz - make_interval(months => months) order by id`.execute(
    trx,
  );
  for (const { id, months } of old) {
    await machines.transition(call, {
      table: 'site_pages',
      id,
      to: 'needs_refresh',
      set: { state_reason: `${ageReason} ${months} months` },
    });
  }
}

export async function countPages({ trx, orgId }: PortCall<Trx>, { source_id }: OwnSource): Promise<number> {
  const { n } = await trx
    .selectFrom('site_pages')
    .select((eb) => eb.fn.countAll<string>().as('n'))
    .where('org_id', '=', orgId)
    .where('source_id', '=', source_id)
    .where('state', '!=', 'retired')
    .executeTakeFirstOrThrow();
  return Number(n);
}
