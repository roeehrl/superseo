/** The plan of a product and its items. Chapter 08 section 2, chapter 20 section 3, chapter 21 section 3. */
import contracts from '@superseo/api-contract/ops/main/plan';
import { actorsOf } from '../../actors.ts';
import { mainRoutes } from '../../declare.ts';
import {
  acceptItem,
  closeItem,
  costOfPlanning,
  disputeItem,
  earlierVersions,
  findItem,
  findPlan,
  makerOf,
  proposeItem,
  replan,
  reviseItem,
  showItemFull,
  showPlan,
  showVersion,
  withdrawItem,
} from '../../domain/planning/index.ts';
import { findProduct } from '../../domain/products/index.ts';
import { readCursor, toPage } from '../../page.ts';

export default mainRoutes(contracts, {
  'plan.get': { run: showPlan },

  'plan.version_list': {
    async run(ctx, input) {
      const product = await findProduct(ctx, input.product_id);
      const after = readCursor(input.cursor);
      const plan = await findPlan(ctx, product.id);
      // The number of a version is its place: two of them can begin in one moment.
      const rows = (plan === undefined ? [] : earlierVersions(plan))
        .filter(({ version }) => after === undefined || version < Number(after[1]))
        .sort((a, b) => b.version - a.version);
      const page = toPage(
        rows,
        input.limit,
        (row) => [new Date(row.at), String(row.version)],
        (row) => row,
      );
      const named = await actorsOf(ctx, page.items.map(makerOf));
      return { ...page, items: page.items.map((row) => showVersion(row, named(makerOf(row)))) };
    },
  },

  'plan.item_get': {
    async run(ctx, input) {
      const { id, product_id } = await findItem(ctx, input.item_id);
      // Its screen is the plan of its product.
      await findProduct(ctx, product_id);
      return showItemFull(ctx, id);
    },
  },

  'plan.item_propose': {
    async run(ctx, input) {
      return showItemFull(ctx, await proposeItem(ctx, input));
    },
  },

  'plan.item_revise': {
    async run(ctx, input) {
      return showItemFull(ctx, await reviseItem(ctx, input));
    },
  },

  'plan.item_accept': {
    async run(ctx, input) {
      const id = input.item_id ?? input.id ?? '';
      await acceptItem(ctx, id);
      return showItemFull(ctx, id);
    },
  },

  'plan.item_dispute': {
    async run(ctx, { item_id, reason }) {
      await disputeItem(ctx, item_id, reason);
      return showItemFull(ctx, item_id);
    },
  },

  'plan.item_withdraw': {
    async run(ctx, { item_id, reason }) {
      await withdrawItem(ctx, item_id, reason);
      return showItemFull(ctx, item_id);
    },
  },

  'plan.item_close': {
    async run(ctx, { item_id, proof }) {
      await closeItem(ctx, item_id, proof);
      return showItemFull(ctx, item_id);
    },
  },

  'plan.replan': {
    async acts_on(ctx, input) {
      return {
        product_id: input.product_id,
        record: { kind: 'product', id: input.product_id },
        cost_micros: await costOfPlanning(ctx, input),
      };
    },
    run: replan,
  },
});
