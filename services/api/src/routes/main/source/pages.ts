/** The pages of a product's site and its page sets. Chapter 09 sections 3, 5.1 and 5.2. */
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/source';
import { z } from 'zod';
import type { ReadContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import {
  everFailedInSql,
  hasSourceInSql,
  historyOf,
  pagesByClicks,
  pageTotals,
  queriesOf,
  type SitePage,
  showFindings,
  showPageSets,
  showPages,
  showProduct,
  showWindow,
  sixWindows,
  windowOf,
  workOn,
} from '../../../domain/sources/index.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

/** The list goes by clicks, so its cursor holds a count where that of the others holds a moment. */
const placeSchema = z.tuple([z.int().nonnegative(), z.uuid()]);
function placeOf(cursor: string | undefined) {
  if (cursor === undefined) return undefined;
  try {
    const [clicks, id] = placeSchema.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
    return { clicks, id };
  } catch {
    throw refuse.invalid('cursor', 'Give next_cursor of the page before, as it came.');
  }
}

async function findPage(ctx: ReadContext, id: string, lock = false): Promise<SitePage> {
  let query = ctx.trx
    .selectFrom('site_pages')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id);
  if (lock) query = query.forUpdate();
  const page = await query.executeTakeFirst();
  if (page === undefined) throw refuse.notFound('page');
  ctx.inScope(page.product_id);
  return page;
}

async function findGroup(ctx: ReadContext, id: string) {
  const group = await ctx.trx
    .selectFrom('query_groups')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (group === undefined) throw refuse.notFound('query group');
  ctx.inScope(group.product_id);
  return group;
}

async function checkSet(ctx: ReadContext, id: string): Promise<void> {
  const set = await ctx.trx
    .selectFrom('page_sets')
    .select('product_id')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (set === undefined) throw refuse.notFound('page set');
  ctx.inScope(set.product_id);
}

async function showPage(ctx: ReadContext, page: SitePage, window: Parameters<typeof showPages>[2]) {
  const [shown] = await showPages(ctx, [page], window);
  if (shown === undefined) throw refuse.notFound('page');
  return shown;
}

/** The group of the page, with what it was searched for. The queries go into `outside`. */
async function groupOf(ctx: ReadContext, page: SitePage, window: Parameters<typeof showPages>[2]) {
  if (page.query_group_id === null) return null;
  const group = await findGroup(ctx, page.query_group_id);
  const { n } = await ctx.trx
    .selectFrom('search_queries')
    .select((eb) => eb.fn.countAll<number>().as('n'))
    .where('org_id', '=', ctx.orgId)
    .where('group_id', '=', group.id)
    .executeTakeFirstOrThrow();
  const others = await ctx.trx
    .selectFrom('site_pages')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('query_group_id', '=', group.id)
    .where('id', '<>', page.id)
    .where('state', '<>', 'retired')
    .orderBy('id')
    .execute();
  const queries = window === null ? [] : await queriesOf(ctx, page, window);
  const [newest] = queries.toSorted((a, b) => b.fetched_at.getTime() - a.fetched_at.getTime());
  if (newest !== undefined && window !== null) {
    ctx.outside({
      from: window.source === 'bing' ? 'Bing Webmaster Tools' : 'Google Search Console',
      source: `The queries that showed page ${page.id} from ${window.from} to ${window.to}`,
      read_at: newest.fetched_at,
      text: queries
        .map(({ query, clicks, impressions }) => `${query}\t${clicks} clicks\t${impressions} impressions`)
        .join('\n'),
    });
  }
  return {
    id: group.id,
    label: group.label,
    intent: group.intent,
    branded: group.branded,
    page_id: group.page_id,
    queries: Number(n),
    other_page_ids: others.map(({ id }) => id),
  };
}

export default mainPart(contracts, {
  'source.page_list': {
    async run(ctx, input) {
      await showProduct(ctx, input.product_id);
      if (input.page_set_id !== undefined) await checkSet(ctx, input.page_set_id);
      if (input.query_group_id !== undefined) await findGroup(ctx, input.query_group_id);
      const of = { orgId: ctx.orgId, productId: input.product_id };
      const window = await windowOf(ctx.trx, of, input.window);
      const filter = {
        productId: input.product_id,
        kinds: input.kinds,
        states: input.states,
        pageSetId: input.page_set_id,
        queryGroupId: input.query_group_id,
        leftAlone: input.left_alone,
      };
      const rows = await pagesByClicks(ctx.trx, ctx.orgId, filter, window, {
        after: placeOf(input.cursor),
        limit: input.limit + 1,
      });
      const shown = rows.slice(0, input.limit);
      const last = rows.length > input.limit ? shown.at(-1) : undefined;
      ctx.show({ window: input.window });
      return {
        items: await showPages(ctx, shown, window),
        next_cursor:
          last === undefined
            ? null
            : Buffer.from(JSON.stringify([last.clicks, last.id])).toString('base64url'),
        window: showWindow(window),
        totals: await pageTotals(ctx.trx, ctx.orgId, filter, window),
      };
    },
  },

  'source.page_get': {
    async run(ctx, input) {
      const page = await findPage(ctx, input.page_id);
      await showProduct(ctx, page.product_id);
      const of = { orgId: ctx.orgId, productId: page.product_id };
      const window = await windowOf(ctx.trx, of, input.window);
      const findings = await ctx.trx
        .selectFrom('audit_findings')
        .selectAll()
        .where('org_id', '=', ctx.orgId)
        .where('page_id', '=', page.id)
        .where('state', 'in', ['open', 'task_queued'])
        .where(everFailedInSql('audit_findings'))
        .where(hasSourceInSql('audit_findings'))
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(100)
        .execute();
      ctx.show({ window: input.window });
      return {
        page: await showPage(ctx, page, window),
        window: showWindow(window),
        windows: await sixWindows(ctx, page, window),
        history: await historyOf(ctx, page),
        findings: await showFindings(ctx, findings),
        query_group: await groupOf(ctx, page, window),
      };
    },
  },

  'source.page_update': {
    async run(ctx, input) {
      const { kind, query_group_id: groupId, repo_path: path, left_alone: leftAlone } = input;
      if (kind === undefined && groupId === undefined && path === undefined && leftAlone === undefined) {
        throw refuse.invalid('kind', 'Give kind, query_group_id, repo_path or left_alone.');
      }
      const page = await findPage(ctx, input.page_id, true);
      await workOn(ctx, page.product_id);
      if (kind === 'set_member' && page.page_set_id === null) {
        throw refuse.invalid('kind', 'A page becomes a member of a set when the set makes it.');
      }
      if (groupId != null && (await findGroup(ctx, groupId)).product_id !== page.product_id) {
        throw refuse.invalid('query_group_id', 'A group of the same product.');
      }
      const values = {
        ...(kind === undefined ? {} : { kind }),
        ...(groupId === undefined ? {} : { query_group_id: groupId }),
        ...(path === undefined ? {} : { repo_path: path }),
        ...(leftAlone === undefined ? {} : { left_alone: leftAlone }),
      };
      const changed = Object.entries(values)
        .filter(([column, value]) => page[column as keyof SitePage] !== value)
        .map(([column]) => column);
      ctx.record({ kind: 'site_page', id: page.id, name: page.url, product_id: page.product_id });
      if (changed.length === 0) ctx.unchanged();
      else {
        await ctx.trx
          .updateTable('site_pages')
          .set(values)
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', page.id)
          .execute();
        if (changed.includes('query_group_id')) {
          // A page that left a group is not the one that is meant to answer it.
          await ctx.trx
            .updateTable('query_groups')
            .set({ page_id: null })
            .where('org_id', '=', ctx.orgId)
            .where('page_id', '=', page.id)
            .where('id', 'is distinct from', groupId ?? null)
            .execute();
        }
        ctx.audit({ details: { changed } });
      }
      const of = { orgId: ctx.orgId, productId: page.product_id };
      return showPage(ctx, await findPage(ctx, page.id), await windowOf(ctx.trx, of, '28d'));
    },
  },

  'source.page_set_list': {
    async run(ctx, input) {
      const { product_id: productId, states } = input;
      if (productId !== undefined) await showProduct(ctx, productId);
      const rows = await ctx.trx
        .selectFrom('page_sets')
        .selectAll()
        .where('org_id', '=', ctx.orgId)
        .where(isAfter('created_at', 'id', readCursor(input.cursor)))
        .$if(productId !== undefined, (query) => query.where('product_id', '=', productId ?? ''))
        .$if(states !== undefined, (query) => query.where('state', 'in', states ?? []))
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const page = toPage(
        rows,
        input.limit,
        (row) => [row.created_at, row.id],
        (row) => row,
      );
      return { ...page, items: await showPageSets(ctx, page.items) };
    },
  },
});
