/**
 * Reads one cited page: whether it names the product, what it is and the way into it. Chapter 10 section 5.3. A page
 * that cannot be read is `unknown`, and never `no`.
 */
import { json } from '@superseo/db';
import { sql } from 'kysely';
import type { JobContext } from '../context.ts';
import type { Later } from '../define.ts';
import { settleAnswersSourceNames } from '../mechanism_checks.ts';
import { isLater, type ReadPage, readPage } from '../reading/index.ts';
import { matchOwn } from './names.ts';
import { productNames } from './read.ts';
import type { OrgCall } from './rounds.ts';
import { readSortingWorld, sortSource } from './sort.ts';

export interface SourceOf {
  readonly org_id: string;
  readonly cited_source_id: string;
}

async function findSource(call: OrgCall, { org_id, cited_source_id }: SourceOf) {
  return await call.trx
    .selectFrom('cited_sources as source')
    .innerJoin('products as product', (join) =>
      join.onRef('product.org_id', '=', 'source.org_id').onRef('product.id', '=', 'source.product_id'),
    )
    .select([
      'source.id',
      'source.url',
      'source.product_id',
      'source.venue_id',
      'source.checked_at',
      'source.names_us as previous_names_us',
    ])
    .select((eb) =>
      eb
        .selectFrom('answer_citations as cited')
        .select('cited.title')
        .whereRef('cited.org_id', '=', 'source.org_id')
        .whereRef('cited.cited_source_id', '=', 'source.id')
        .orderBy('cited.sampled_at', 'desc')
        .orderBy('cited.id')
        .limit(1)
        .as('title'),
    )
    .where('source.org_id', '=', org_id)
    .where('source.id', '=', cited_source_id)
    .where('product.state', '<>', 'archived')
    .executeTakeFirst();
}

/**
 * Whether the whole page was read, so that a name which is not in it is not on the page. A page of the browser comes in
 * parts, and one that does not say that it is whole may name the product further down.
 */
const isWhole = (page: ReadPage & { readonly is_cut?: boolean }): boolean =>
  page.is_cut === undefined ? page.by === 'fetch' : !page.is_cut;

export async function readSource(ctx: JobContext, of: SourceOf): Promise<Later | undefined> {
  const about = await ctx.inOrg(of.org_id, async (call) => {
    const source = await findSource(call, of);
    if (source === undefined) return null;
    const world = await readSortingWorld(call, source.product_id, [source.url]);
    const title = source.title ?? '';
    return { source, title, venue_id: sortSource({ url: source.url, title }, world).venue_id };
  });
  if (about === null) return undefined;
  const { source, title, venue_id } = about;
  const page = await readPage(ctx, {
    org_id: of.org_id,
    url: source.url,
    ...(venue_id === null
      ? {}
      : {
          browser: {
            product_id: source.product_id,
            venue_id,
            // Another key for each reading, and the same for the tries of one.
            key: `sample.read_source:${source.id}:${source.checked_at?.getTime() ?? 'first'}`,
          },
        }),
  });
  if (isLater(page)) return page;
  await ctx.inOrg(of.org_id, async (call) => {
    // A redirect tells which page it is: a short address is a page of nobody.
    const at = page.ok ? { url: page.url, title: page.title ?? title } : { url: source.url, title };
    const sorted = sortSource(at, await readSortingWorld(call, source.product_id, [at.url]));
    const says = page.ok
      ? matchOwn(`${page.title ?? ''}\n${page.text.text}`, await productNames(call, source.product_id))
      : 'unclear';
    const names_us = says === 'yes' ? 'yes' : says === 'no' && page.ok && isWhole(page) ? 'no' : 'unknown';
    await call.trx
      .updateTable('cited_sources')
      .set({
        ...sorted,
        names_us,
        checked_at: call.clock.now(),
      })
      .where('org_id', '=', of.org_id)
      .where('id', '=', source.id)
      .execute();
    await settleAnswersSourceNames(
      { ...call, orgId: of.org_id },
      { product_id: source.product_id, cited_source_id: source.id, url: at.url, names_us },
    );
    if (source.previous_names_us === 'yes' && names_us === 'no') {
      const marker = `cited_source:${source.id}`;
      const existing = await sql<{ id: string }>`
        select id from insights
        where org_id = ${of.org_id} and product_id = ${source.product_id}
          and surface = 'answers' and kind = 'source_lost' and state = 'new'
          and evidence ? ${marker} and evidence ? 'names_us:yes_to_no'
        limit 1
      `.execute(call.trx);
      if (existing.rows.length === 0) {
        const { rows: planItems } = await sql<{ id: string }>`
          select id from plan_items
          where org_id = ${of.org_id} and product_id = ${source.product_id}
            and state in ('proposed', 'accepted', 'running')
            and (evidence::text like ${`%${source.id}%`} or evidence::text like ${`%${at.url}%`})
          order by id
        `.execute(call.trx);
        await call.trx
          .insertInto('insights')
          .values({
            id: call.ids.next(),
            org_id: of.org_id,
            product_id: source.product_id,
            surface: 'answers',
            kind: 'source_lost',
            sentence: `A cited source (${at.url}) no longer names the product.`,
            confidence: 'fact',
            confidence_reason: 'The page named the product on a prior check and no longer names it.',
            evidence: json([
              marker,
              at.url,
              'names_us:yes_to_no',
              ...planItems.map(({ id }) => `plan_item:${id}`),
            ]),
            state: 'new',
          })
          .execute();
      }
    }
  });
  if (!page.ok) {
    ctx.log.info({ cited_source_id: source.id, reason: page.reason }, 'A cited page could not be read');
  }
  return undefined;
}

/** After the last try: nobody could read it, and nothing is said of what stands there. */
export async function giveUpSource(ctx: JobContext, of: SourceOf): Promise<void> {
  await ctx.inOrg(of.org_id, (call) =>
    call.trx
      .updateTable('cited_sources')
      .set({ names_us: 'unknown', checked_at: call.clock.now() })
      .where('org_id', '=', of.org_id)
      .where('id', '=', of.cited_source_id)
      .execute(),
  );
}
