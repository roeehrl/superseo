import contracts from '@superseo/api-contract/ops/main/asset';
import { sql } from 'kysely';
import { mainRoutes } from '../../declare.ts';
import { findProduct, mustBeInUse } from '../../domain/products/index.ts';
import { showProduct } from '../../domain/sources/index.ts';
import {
  findAsset,
  removeAsset,
  saveAsset,
  savePlan,
  sayRemoval,
  showAssets,
  showPlan,
  startCapture,
} from '../../domain/stores/index.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';

export default mainRoutes(contracts, {
  'asset.list': {
    async run(ctx, input) {
      const { product_id, state, kind, store, locale, limit } = input;
      await findProduct(ctx, product_id);
      const all = ctx.trx
        .selectFrom('assets')
        .where('org_id', '=', ctx.orgId)
        .where('product_id', '=', product_id)
        .$if(kind !== undefined, (query) => query.where('kind', '=', kind ?? ''))
        .$if(store === 'none', (query) => query.where('store', 'is', null))
        .$if(store !== undefined && store !== 'none', (query) => query.where('store', '=', store ?? ''))
        .$if(locale !== undefined, (query) => query.where('locale', '=', locale ?? ''));
      const rows = await all
        .selectAll()
        .$if(state !== undefined, (query) => query.where('state', '=', state ?? ''))
        .where(isAfter('created_at', 'id', readCursor(input.cursor)))
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(limit + 1)
        .execute();
      const counts = await all
        .select([
          sql<number>`count(*) filter (where state = 'current')::integer`.as('current'),
          sql<number>`count(*) filter (where state = 'needs_update')::integer`.as('needs_update'),
          sql<number>`count(*) filter (where state = 'missing')::integer`.as('missing'),
        ])
        .executeTakeFirstOrThrow();
      const shown = await showAssets(ctx, rows.slice(0, limit));
      const page = toPage(
        rows,
        limit,
        (row) => [row.created_at, row.id],
        ({ id }) => id,
      );
      return { items: shown, next_cursor: page.next_cursor, counts };
    },
  },

  'asset.get': {
    async run(ctx, { asset_id }) {
      const asset = await findAsset(ctx, asset_id);
      await showProduct(ctx, asset.product_id);
      const [shown] = await showAssets(ctx, [asset]);
      if (shown === undefined) throw new Error('One asset is shown for one asset');
      return shown;
    },
  },

  'asset.save': {
    async run(ctx, input) {
      mustBeInUse(await findProduct(ctx, input.product_id));
      const saved = await findAsset(ctx, await saveAsset(ctx, input));
      const [shown] = await showAssets(ctx, [saved]);
      if (shown === undefined) throw new Error('One asset is shown for one asset');
      return shown;
    },
  },

  'asset.capture_plan_get': {
    async run(ctx, { product_id }) {
      await findProduct(ctx, product_id);
      return showPlan(ctx, product_id);
    },
  },

  'asset.capture_plan_save': {
    async run(ctx, input) {
      const product = await findProduct(ctx, input.product_id, true);
      mustBeInUse(product);
      await savePlan(ctx, product, input.scenes);
      return showPlan(ctx, product.id);
    },
  },

  'asset.capture_start': { run: startCapture },

  'asset.remove': {
    async would(ctx, { asset_id }) {
      return { what: await sayRemoval(ctx, asset_id) };
    },
    async run(ctx, { asset_id }) {
      const file_deleted = await removeAsset(ctx, asset_id);
      const left = await ctx.trx
        .selectFrom('assets')
        .selectAll()
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', asset_id)
        .execute();
      const [asset = null] = await showAssets(ctx, left);
      return { asset_id, asset, file_deleted };
    },
  },
});
