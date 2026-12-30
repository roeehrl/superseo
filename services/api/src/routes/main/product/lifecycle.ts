/** Pausing a product, archiving it, bringing it back, deleting it. Chapter 21 section 2, chapter 19 section 23. */
import contracts from '@superseo/api-contract/ops/main/product';
import type { ReadContext, WriteContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import { checkRoom } from '../../../domain/controls/limits.ts';
import { platformStops, readPauses } from '../../../domain/org_data/organization.ts';
import {
  about,
  countWords,
  deleteProduct,
  deleteWords,
  endWork,
  findProduct,
  goOn,
  heldByPause,
  holdTasks,
  mayArchive,
  mustBeArchived,
  mustBeInUse,
  type Product,
  showProduct,
  whatEnds,
  whatGoes,
} from '../../../domain/products/index.ts';
import { runwayJob } from '../../../domain/runway/index.ts';

const shown = async (ctx: ReadContext, id: string) => showProduct(ctx, await findProduct(ctx, id));

/** Turns the pause of one product, with its event. False: it was so already. */
async function turn(
  ctx: WriteContext,
  product: Product,
  paused: boolean,
  reason: string | undefined,
): Promise<boolean> {
  ctx.record(about(product));
  ctx.audit({
    ...(reason === undefined ? {} : { reason }),
    details: { before: product.paused, after: paused },
  });
  if (product.paused === paused) {
    ctx.unchanged();
    return false;
  }
  await ctx.trx
    .updateTable('products')
    .set({
      paused,
      paused_at: paused ? ctx.now : null,
      paused_by: paused ? ctx.who.membership_id : null,
      paused_via_login_id: paused ? ctx.who.login_id : null,
    })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', product.id)
    .execute();
  await ctx.emit({
    name: paused ? 'pause.started' : 'pause.ended',
    record: { kind: 'product', id: product.id },
    product_id: product.id,
    params: { paused: 'product' },
  });
  return true;
}

/** What goes on holding the work after the product's own pause is lifted. */
async function stillStopped(ctx: ReadContext): Promise<string | null> {
  const own = await readPauses(ctx);
  const stops = [
    ...(own.agents_paused ? ['The agents of the organization are paused.'] : []),
    ...(own.outbound_paused ? ['Outbound work of the organization is paused.'] : []),
    ...(await platformStops(ctx))
      .filter(
        ({ mailbox_id, stops: what }) =>
          mailbox_id === null && ['agents', 'outbound', 'everything', 'changes'].includes(what),
      )
      .map(({ what }) => what),
  ];
  return stops.length === 0 ? null : stops.join(' ');
}

const already = (isSo: boolean): string => (isSo ? ' It is so already.' : '');

export const lifecycle = mainPart(contracts, {
  'product.pause': {
    async would(ctx, input) {
      const product = await findProduct(ctx, input.product_id);
      mustBeInUse(product);
      const held = await heldByPause(ctx, product.id);
      return {
        what: `All agents of ${product.name} would stand still: ${countWords.runs(held.runs)} and ${countWords.tasks(held.planned)} would wait, and nothing new starts. ${countWords.items(held.items)} would be kept, and nothing goes out.${already(product.paused)}`,
      };
    },
    async run(ctx, input) {
      const product = await findProduct(ctx, input.product_id, true);
      mustBeInUse(product);
      const tasks = (await turn(ctx, product, true, input.reason)) ? await holdTasks(ctx, product.id) : 0;
      const now = await heldByPause(ctx, product.id);
      ctx.audit({ details: { runs_held: now.runs, tasks_held: tasks } });
      return {
        product: await shown(ctx, product.id),
        runs_held: now.runs,
        tasks_held: now.held,
        items_waiting: now.items,
      };
    },
  },

  'product.resume': {
    async would(ctx, input) {
      const product = await findProduct(ctx, input.product_id);
      mustBeInUse(product);
      const held = await heldByPause(ctx, product.id);
      const stopped = await stillStopped(ctx);
      return {
        what: `The agents of ${product.name} would go on: ${countWords.runs(held.runs)} from the last step, and ${countWords.tasks(held.held)} planned again. ${countWords.items(held.items)} could go out, each checked again as it leaves.${already(!product.paused)}${stopped === null ? '' : ` ${stopped}`}`,
      };
    },
    async run(ctx, input) {
      const product = await findProduct(ctx, input.product_id, true);
      mustBeInUse(product);
      const lifted = await turn(ctx, product, false, input.reason);
      const { runs, tasks } = lifted ? await goOn(ctx, product.id) : { runs: 0, tasks: 0 };
      ctx.audit({ details: { runs_resumed: runs, tasks_released: tasks } });
      return {
        product: await shown(ctx, product.id),
        runs_resumed: runs,
        tasks_released: tasks,
        items_waiting: (await heldByPause(ctx, product.id)).items,
        still_stopped: await stillStopped(ctx),
      };
    },
  },

  'product.archive': {
    async would(ctx, input) {
      const product = await findProduct(ctx, input.product_id);
      await mayArchive(ctx, product);
      const { runs, tasks, requests, standing } = await whatEnds(ctx, product.id);
      return {
        what: `Archives ${product.name} and stops active work: ${countWords.runs(runs)}, ${countWords.tasks(tasks)}, ${countWords.requests(requests)} pending approval or in flight, and ${countWords.standing(standing)}. Its records stay readable, and it can be restored.`,
      };
    },
    async run(ctx, input) {
      const product = await findProduct(ctx, input.product_id, true);
      await mayArchive(ctx, product);
      ctx.record(about(product));
      await ctx.transition({
        table: 'products',
        id: product.id,
        to: 'archived',
        // Whatever decides by itself when a time runs out asks whether the product is paused. An archived one
        // decides nothing, and it comes back paused (21 section 2).
        set: product.paused
          ? {}
          : {
              paused: true,
              paused_at: ctx.now,
              paused_by: ctx.who.membership_id,
              paused_via_login_id: ctx.who.login_id,
            },
      });
      const ended = await endWork(ctx, product.id);
      ctx.audit({
        ...(input.reason === undefined ? {} : { reason: input.reason }),
        details: { before: product.state, ended },
      });
      return {
        product: await shown(ctx, product.id),
        runs_stopped: ended.runs,
        tasks_cancelled: ended.tasks,
        requests_withdrawn: ended.requests,
        standing_approvals_ended: ended.standing,
      };
    },
  },

  'product.restore': {
    async run(ctx, input) {
      const product = await findProduct(ctx, input.product_id, true);
      // An archived product does not count against the plan's limit, so it needs room to come back.
      if (product.state === 'archived') await checkRoom(ctx, 'products');
      ctx.record(about(product));
      await ctx.transition({
        table: 'products',
        id: product.id,
        from: ['archived'],
        to: 'planned',
        set: {
          paused: true,
          paused_at: ctx.now,
          paused_by: ctx.who.membership_id,
          paused_via_login_id: ctx.who.login_id,
        },
      });
      return shown(ctx, product.id);
    },
  },

  'product.delete': {
    async would(ctx, input) {
      const product = await findProduct(ctx, input.product_id);
      mustBeArchived(product);
      return { what: deleteWords(product, await whatGoes(ctx, product.id)) };
    },
    async run(ctx, input) {
      const product = await findProduct(ctx, input.product_id, true);
      mustBeArchived(product);
      const { deleted, placements_kept } = await whatGoes(ctx, product.id);
      await deleteProduct(ctx, product);
      await ctx.emit({
        name: 'product.deleted',
        record: { kind: 'product', id: product.id },
        product_id: product.id,
        state_before: 'archived',
        params: { name: product.name },
      });
      ctx.record(about(product));
      ctx.audit({
        ...(input.reason === undefined ? {} : { reason: input.reason }),
        details: {
          key: product.key,
          deleted: Object.fromEntries(deleted.map(({ kind, count }) => [kind, count])),
          placements_kept,
        },
      });
      await ctx.enqueue(runwayJob(ctx.orgId));
      return {
        product_id: product.id,
        key: product.key,
        name: product.name,
        deleted: deleted.map(({ kind, count }) => ({ kind, count })),
        placements_kept,
      };
    },
  },
});
