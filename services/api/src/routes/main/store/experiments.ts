/** Listing experiments. Chapter 11 section 5.3, chapter 21 section 25.1. */
import { refuse } from '@superseo/api-contract/ops';
import contracts, {
  experimentStartPayloadSchema,
  experimentStopPayloadSchema,
} from '@superseo/api-contract/ops/main/store';
import type { ReadContext } from '../../../context.ts';
import { mainPart, person } from '../../../declare.ts';
import { findProduct, mustBeInUse } from '../../../domain/products/index.ts';
import {
  askStart,
  askStop,
  findExperiment,
  recordResult,
  saveExperiment,
  showExperiment,
  showExperiments,
  startIt,
  stopIt,
  wayTo,
} from '../../../domain/stores/index.ts';
import { mustBeThere } from '../../../named.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

/** What a start or a stop is about, for the autonomy rows of 23 section 15. */
async function actsOn(ctx: ReadContext, input: { experiment_id: string }) {
  const row = await findExperiment(ctx, input.experiment_id);
  const { venue_id, account } = await wayTo(ctx, row);
  return { product_id: row.product_id, venue_id, account_id: account?.id ?? null };
}

export default mainPart(contracts, {
  'store.experiment_list': {
    async run(ctx, input) {
      const { product_id, store, source_id, locale, state, limit } = input;
      await findProduct(ctx, product_id);
      await mustBeThere(ctx, { product_source_id: source_id });
      if (store !== undefined) ctx.show({ store });
      const rows = await ctx.trx
        .selectFrom('store_experiments')
        .selectAll()
        .where('org_id', '=', ctx.orgId)
        .where('product_id', '=', product_id)
        .$if(store !== undefined, (query) => query.where('store', '=', store ?? ''))
        .$if(source_id !== undefined, (query) => query.where('product_source_id', '=', source_id ?? null))
        .$if(locale !== undefined, (query) => query.where('locale', '=', locale ?? ''))
        .$if(state !== undefined, (query) => query.where('state', 'in', state ?? []))
        .where(isAfter('created_at', 'id', readCursor(input.cursor)))
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(limit + 1)
        .execute();
      const items = await showExperiments(ctx, rows.slice(0, limit));
      const { next_cursor } = toPage(
        rows,
        limit,
        (row) => [row.created_at, row.id],
        ({ id }) => id,
      );
      return { items, next_cursor };
    },
  },

  'store.experiment_get': {
    async run(ctx, { experiment_id }) {
      const { store } = await findExperiment(ctx, experiment_id);
      ctx.show({ store });
      return showExperiment(ctx, experiment_id);
    },
  },

  'store.experiment_save': {
    async acts_on(ctx, { experiment_id, product_id }) {
      const held = experiment_id === undefined ? null : await findExperiment(ctx, experiment_id);
      return { product_id: held?.product_id ?? product_id ?? null };
    },
    async run(ctx, input) {
      const productId =
        input.experiment_id === undefined
          ? (input.product_id ?? ctx.productId)
          : (await findExperiment(ctx, input.experiment_id)).product_id;
      if (productId === null) throw refuse.invalid('product_id', 'Say which product it is for.');
      mustBeInUse(await findProduct(ctx, productId));
      return showExperiment(ctx, await saveExperiment(ctx, input));
    },
  },

  'store.experiment_start': person({
    payload: experimentStartPayloadSchema,
    acts_on: actsOn,
    request: askStart,
    run: startIt,
  }),

  'store.experiment_stop': person({
    payload: experimentStopPayloadSchema,
    acts_on: actsOn,
    request: askStop,
    run: stopIt,
  }),

  'store.experiment_record': {
    async acts_on(ctx, { experiment_id }) {
      return { product_id: (await findExperiment(ctx, experiment_id)).product_id };
    },
    async run(ctx, input) {
      const outcome = await recordResult(ctx, input);
      return { outcome, experiment: await showExperiment(ctx, input.experiment_id) };
    },
  },
});
