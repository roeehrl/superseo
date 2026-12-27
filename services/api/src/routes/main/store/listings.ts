import contracts from '@superseo/api-contract/ops/main/store';
import type { StoreListings } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import { mainPart } from '../../../declare.ts';
import { findProduct, mustBeInUse } from '../../../domain/products/index.ts';
import {
  changedFields,
  lastReadings,
  listingSources,
  pickSource,
  showListing,
  showListingSource,
  storeName,
} from '../../../domain/stores/index.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

type Row = Selectable<StoreListings> & { before_id: string | null; before_fields: unknown };

export default mainPart(contracts, {
  'store.listing_get': {
    async run(ctx, { locale, ...of }) {
      await findProduct(ctx, of.product_id);
      ctx.show({ store: of.store });
      return showListing(ctx, of, locale);
    },
  },

  'store.listing_history': {
    async run(ctx, input) {
      const { product_id, store, limit } = input;
      const { source_id = null, locale = null } = input;
      await findProduct(ctx, product_id);
      ctx.show({ store });
      if (source_id !== null) pickSource(await listingSources(ctx, { product_id, store }), source_id);
      const { rows } = await sql<Row>`
        select l.*, b.id as before_id, b.fields as before_fields
        from store_listings l
        left join lateral (
          select o.id, o.fields from store_listings o
          where o.org_id = l.org_id and o.product_id = l.product_id and o.store = l.store and o.locale = l.locale
            and o.product_source_id is not distinct from l.product_source_id and o.read_at < l.read_at
          order by o.read_at desc limit 1) b on true
        where l.org_id = ${ctx.orgId} and l.product_id = ${product_id} and l.store = ${store}
          and (${source_id}::uuid is null or l.product_source_id = ${source_id})
          and (${locale}::text is null or l.locale = ${locale})
          and ${isAfter('l.read_at', 'l.id', readCursor(input.cursor))}
        order by l.read_at desc, l.id desc limit ${limit + 1}`.execute(ctx.trx);
      return toPage(
        rows,
        limit,
        (row) => [row.read_at, row.id],
        (row) => ({
          id: row.id,
          store: row.store,
          source_id: row.product_source_id,
          locale: row.locale,
          read_via: row.read_via as 'api' | 'public_page',
          read_at: row.read_at,
          last_checked_at: row.last_checked_at,
          is_first: row.before_id === null,
          changed: row.before_id === null ? [] : changedFields(row.before_fields, row.fields),
        }),
      );
    },
  },

  'store.listing_refresh': {
    async run(ctx, input) {
      mustBeInUse(await findProduct(ctx, input.product_id));
      ctx.show({ store: input.store });
      const source = pickSource(await listingSources(ctx, input), input.source_id);
      // The key of the schedule, so a reading that waits already is moved to now and not made twice.
      await ctx.enqueue({
        kind: 'collect.store_listing',
        payload: { product_source_id: source.id },
        key: `collect.store_listing:${source.id}`,
      });
      ctx.record({
        kind: 'product_source',
        id: source.id,
        name: `Listing in ${storeName(source.store)}`,
        product_id: source.product_id,
      });
      const checked = (await lastReadings(ctx, [source.id])).map((one) => one.last_checked_at.getTime());
      return {
        source: showListingSource(source),
        asked_at: ctx.now,
        last_checked_at: checked.length === 0 ? null : new Date(Math.max(...checked)),
      };
    },
  },
});
