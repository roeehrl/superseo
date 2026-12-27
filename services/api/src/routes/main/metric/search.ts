/** The search report, the groups of queries, and the links that a product earned. Chapter 09 sections 3, 5.4, 7 and 9. */
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/metric';
import { sql } from 'kysely';
import { z } from 'zod';
import type { ReadContext, WriteContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import { pageOf, readPlace } from '../../../domain/metrics/cursor.ts';
import { groupBy } from '../../../domain/metrics/groups.ts';
import { marksIn, showMarks, windowOf } from '../../../domain/metrics/index.ts';
import {
  countLinks,
  findEarnedLink,
  type LinkRow,
  showLinks,
  siteOf,
  visitsBySite,
} from '../../../domain/metrics/links.ts';
import { isOn } from '../../../domain/metrics/marks.ts';
import {
  findQueryGroup,
  groupsByClicks,
  type QueryGroup,
  showQueryGroups,
} from '../../../domain/metrics/queries.ts';
import {
  countQueries,
  markedOf,
  notReported,
  numbersBy,
  numbersOfKeys,
  placeOfKey,
  readingOf,
  showReading,
  tellQueries,
  totalOf,
} from '../../../domain/metrics/search.ts';
import { findProduct, mustBeInUse } from '../../../domain/products/find.ts';
import { mustBeThere } from '../../../named.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

const placeSchema = z.tuple([z.int(), z.int(), z.string()]);
const groupPlaceSchema = z.tuple([z.int(), z.uuid()]);

const inAddress = (window: string): string => window.replace('_', '..');

async function findPage(ctx: ReadContext, id: string, productId: string) {
  const page = await ctx.trx
    .selectFrom('site_pages')
    .select(['id', 'url', 'state', 'query_group_id'])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (page === undefined) throw refuse.notFound('page');
  return page;
}

/** The label or the title, and the record, of the keys of a report. */
async function namesOf(ctx: ReadContext, by: string, keys: readonly string[], productId: string) {
  if (keys.length === 0) return new Map<string, { id: string; label: string | null }>();
  if (by === 'group') {
    const rows = await ctx.trx
      .selectFrom('query_groups')
      .select(['id', 'label'])
      .where('org_id', '=', ctx.orgId)
      .where('id', 'in', [...keys])
      .execute();
    return new Map(rows.map((row) => [row.id, row]));
  }
  if (by === 'page') {
    const rows = await ctx.trx
      .selectFrom('site_pages')
      .select(['id', 'url', 'title'])
      .where('org_id', '=', ctx.orgId)
      .where('product_id', '=', productId)
      .where('url', 'in', [...keys])
      .execute();
    return new Map(rows.map(({ id, url, title }) => [url, { id, label: title }]));
  }
  if (by === 'query') {
    const rows = await ctx.trx
      .selectFrom('search_queries')
      .select(['id', 'text'])
      .where('org_id', '=', ctx.orgId)
      .where('product_id', '=', productId)
      .where('text', 'in', [...keys])
      .execute();
    return new Map(rows.map(({ id, text }) => [text, { id, label: null }]));
  }
  return new Map<string, { id: string; label: string | null }>();
}

/** The page of the site that is meant to answer the group. It stands in the group itself, and in no other. */
async function setPage(ctx: WriteContext, group: QueryGroup, pageId: string | null): Promise<void> {
  if (pageId !== null) {
    const page = await findPage(ctx, pageId, group.product_id);
    if (page.state === 'retired') {
      throw refuse.invalid('page_id', 'This page is retired. Name one that is on the site.');
    }
    await ctx.trx
      .updateTable('query_groups')
      .set({ page_id: null })
      .where('org_id', '=', ctx.orgId)
      .where('page_id', '=', pageId)
      .where('id', '<>', group.id)
      .execute();
    if (page.query_group_id !== group.id) {
      await ctx.trx
        .updateTable('site_pages')
        .set({ query_group_id: group.id })
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', pageId)
        .execute();
    }
  }
  await ctx.trx
    .updateTable('query_groups')
    .set({ page_id: pageId })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', group.id)
    .execute();
}

/** Moves queries into the group, or out of it. The number of those that changed. */
async function moveQueries(
  ctx: WriteContext,
  group: QueryGroup,
  field: 'add_query_ids' | 'remove_query_ids',
  asked: readonly string[] | undefined,
): Promise<number> {
  if (asked === undefined) return 0;
  const ids = [...new Set(asked)];
  const found = await ctx.trx
    .selectFrom('search_queries')
    .select(['id', 'group_id'])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', group.product_id)
    .where('id', 'in', ids)
    .orderBy('id')
    .forUpdate()
    .execute();
  if (found.length < ids.length) throw refuse.notFound('query');
  const isRemoval = field === 'remove_query_ids';
  if (isRemoval && found.some(({ group_id }) => group_id !== group.id)) {
    throw refuse.invalid(field, 'One of these queries is not in this group.');
  }
  const moved = found.filter(({ group_id }) => isRemoval || group_id !== group.id).map(({ id }) => id);
  if (moved.length === 0) return 0;
  await ctx.trx
    .updateTable('search_queries')
    .set({ group_id: isRemoval ? null : group.id })
    .where('org_id', '=', ctx.orgId)
    .where('id', 'in', moved)
    .execute();
  return moved.length;
}

export default mainPart(contracts, {
  'metric.search_report': {
    async run(ctx, input) {
      const { by, group_id, page_id, query, country, device, limit } = input;
      const after = readPlace(placeSchema, input.cursor);
      await findProduct(ctx, input.product_id);
      ctx.show({ window: inAddress(input.window), ...(group_id === undefined ? {} : { group: group_id }) });
      if (group_id !== undefined) {
        const group = await findQueryGroup(ctx, group_id);
        if (group.product_id !== input.product_id) throw refuse.notFound('query group');
      }
      const page = page_id === undefined ? undefined : (await findPage(ctx, page_id, input.product_id)).url;
      const filter = { query, group_id, page, country, device };
      const reading = await readingOf(ctx, input.product_id, input);
      const { window, compared_window, not_final } = reading;
      // The chart goes on into the days that are not final yet, and marks them. The totals do not.
      const isOpen = by === 'date' && input.window !== 'prev' && !input.window.includes('_');
      const days =
        window === null ? null : { from: window.from, to: isOpen ? (not_final?.to ?? window.to) : window.to };
      const rows = days === null ? [] : await numbersBy(ctx, reading, { days, by, filter, after, limit });
      const { shown, next_cursor } = pageOf(rows, limit, placeOfKey);
      const keys = shown.map(({ key }) => key);
      const before =
        by === 'date' ? new Map() : await numbersOfKeys(ctx, reading, compared_window, by, keys, filter);
      const names = await namesOf(
        ctx,
        by,
        keys.flatMap((key) => key ?? []),
        input.product_id,
      );
      const isQuery = by === 'query';
      if (isQuery) {
        tellQueries(
          ctx,
          reading,
          keys.flatMap((key) => key ?? []),
        );
      }
      const isWhole = query === undefined && group_id === undefined;
      const marked = markedOf(reading);
      const marks =
        days === null
          ? []
          : (await marksIn(ctx, days, input.product_id)).filter((mark) =>
              isOn(mark, {
                ...marked,
                words: [
                  ...marked.words,
                  ...(page === undefined ? [] : [page]),
                  ...(by === 'page' ? keys.flatMap((key) => key ?? []) : []),
                ],
              }),
            );
      return {
        items: shown.map(({ key, numbers, is_provisional }, n) => ({
          key: isQuery ? null : key,
          label: names.get(key ?? '')?.label ?? null,
          id: names.get(key ?? '')?.id ?? null,
          outside_line: isQuery ? n + 1 : null,
          numbers,
          previous: before.get(key ?? '') ?? null,
          is_provisional,
        })),
        next_cursor,
        ...showReading(reading),
        totals: await totalOf(ctx, reading, window, filter),
        previous_totals: await totalOf(ctx, reading, compared_window, filter),
        not_reported:
          (by === 'query' || by === 'group') && isWhole ? await notReported(ctx, reading, filter) : null,
        queries: await countQueries(ctx, reading, filter),
        marks: await showMarks(ctx, marks),
      };
    },
  },

  'metric.query_group_list': {
    async run(ctx, input) {
      const { group_id, limit, top } = input;
      const after = readPlace(groupPlaceSchema, input.cursor);
      await findProduct(ctx, input.product_id);
      ctx.show({ window: inAddress(input.window), ...(group_id === undefined ? {} : { group: group_id }) });
      if (group_id !== undefined) {
        const group = await findQueryGroup(ctx, group_id);
        if (group.product_id !== input.product_id) throw refuse.notFound('query group');
      }
      const reading = await readingOf(ctx, input.product_id, input);
      const rows = await groupsByClicks(ctx, reading, input, { after, limit });
      const { shown, next_cursor } = pageOf(rows, limit, ({ clicks, id }) => [clicks, id]);
      return {
        ...(await showQueryGroups(ctx, reading, shown, { top, with_ungrouped: true })),
        next_cursor,
        ...showReading(reading),
        not_reported: await notReported(ctx, reading),
      };
    },
  },

  'metric.query_group_update': {
    async run(ctx, input) {
      const { label, page_id, add_query_ids, remove_query_ids } = input;
      if ([label, page_id, add_query_ids, remove_query_ids].every((one) => one === undefined)) {
        throw refuse.invalid('label', 'Give label, page_id, add_query_ids or remove_query_ids.');
      }
      if (add_query_ids?.some((id) => remove_query_ids?.includes(id))) {
        throw refuse.invalid('remove_query_ids', 'A query is moved in or out, not both.');
      }
      const group = await findQueryGroup(ctx, input.group_id, true);
      mustBeInUse(await findProduct(ctx, group.product_id));
      const changed: string[] = [];
      if (label !== undefined && label !== group.label) {
        await ctx.trx
          .updateTable('query_groups')
          .set({ label })
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', group.id)
          .execute();
        changed.push('label');
      }
      if (page_id !== undefined && page_id !== group.page_id) {
        await setPage(ctx, group, page_id);
        changed.push('page_id');
      }
      const added = await moveQueries(ctx, group, 'add_query_ids', add_query_ids);
      const removed = await moveQueries(ctx, group, 'remove_query_ids', remove_query_ids);
      if (added + removed > 0) changed.push('queries');
      const now = await findQueryGroup(ctx, group.id);
      ctx.record({ kind: 'query_group', id: now.id, name: now.label, product_id: now.product_id });
      if (changed.length === 0) ctx.unchanged();
      else ctx.audit({ details: { changed, added, removed } });
      ctx.show({ group: now.id });
      const reading = await readingOf(ctx, now.product_id, { window: '28d' });
      const { items } = await showQueryGroups(ctx, reading, [now], { top: 5, with_ungrouped: false });
      return items[0] as (typeof items)[number];
    },
  },

  'metric.earned_link_list': {
    async run(ctx, input) {
      await mustBeThere(ctx, input);
      const productId = input.product_id ?? ctx.productId;
      if (productId !== null) await findProduct(ctx, productId);
      const { is_link, task_id, with_not_ours, limit } = input;
      const window = await windowOf(ctx, input.window);
      ctx.show({ window: inAddress(input.window) });
      let query = ctx.trx
        .selectFrom('earned_links')
        .selectAll()
        .where('org_id', '=', ctx.orgId)
        .where(isAfter('first_seen', 'id', readCursor(input.cursor)));
      if (productId !== null) query = query.where('product_id', '=', productId);
      if (is_link !== undefined) query = query.where('linked', '=', is_link);
      if (task_id !== undefined) query = query.where('task_id', '=', task_id);
      if (!with_not_ours) query = query.where(sql<boolean>`about_product is distinct from false`);
      const rows: LinkRow[] = await query
        .orderBy('first_seen', 'desc')
        .orderBy('id', 'desc')
        .limit(limit + 1)
        .execute();
      const page = toPage(
        rows,
        limit,
        (row) => [row.first_seen, row.id],
        (row) => row,
      );
      const products = [...groupBy(page.items, ({ product_id }) => product_id).keys()];
      const visits = await visitsBySite(ctx, products, window);
      const shown = await showLinks(ctx, page.items);
      return {
        items: shown.map((link, n) => {
          const { product_id = '', from_url = '' } = page.items[n] ?? {};
          const sites = visits.get(product_id);
          return { ...link, visits: sites === undefined ? null : (sites.get(siteOf(from_url)) ?? 0) };
        }),
        next_cursor: page.next_cursor,
        window: window.days,
        counts: await countLinks(ctx, productId, window.days),
      };
    },
  },

  'metric.earned_link_update': {
    async run(ctx, input) {
      const link = await findEarnedLink(ctx, input.earned_link_id);
      mustBeInUse(await findProduct(ctx, link.product_id));
      if (link.linked) {
        throw refuse.state('a link', 'It leads to the product, so it is about it. Only a mention is marked.');
      }
      ctx.record({
        kind: 'earned_link',
        id: link.id,
        name: `A mention on ${siteOf(link.from_url)}`,
        product_id: link.product_id,
      });
      let now = link;
      if (link.about_product === input.about_product) ctx.unchanged();
      else {
        now = await ctx.trx
          .updateTable('earned_links')
          .set({
            about_product: input.about_product,
            marked_by: ctx.who.membership_id,
            marked_via_login_id: ctx.who.login_id,
          })
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', link.id)
          .returningAll()
          .executeTakeFirstOrThrow();
        ctx.audit({ details: { about_product: input.about_product } });
      }
      const [shown] = await showLinks(ctx, [now]);
      return shown as NonNullable<typeof shown>;
    },
  },
});
