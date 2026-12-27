/** The schedule and the rounds. Chapter 10 section 4.2, chapter 21 section 18. */
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/sample';
import { sql } from 'kysely';
import { mainPart } from '../../../declare.ts';
import {
  changesOf,
  estimate,
  findProduct,
  findPrompt,
  findSet,
  planRun,
  planSchedule,
  readPrices,
  roundEngines,
  setBefore,
  setSchedule,
  showRounds,
  showSchedule,
  startRound,
} from '../../../domain/samples/index.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

export const rounds = mainPart(contracts, {
  'sample.schedule_get': {
    run: async (ctx, input) => showSchedule(ctx, await findProduct(ctx, input.product_id), input.setting),
  },

  'sample.schedule_set': {
    async would(ctx, input) {
      const { what, cost } = await planSchedule(ctx, input);
      return { what, cost_micros: cost };
    },
    run: setSchedule,
  },

  'sample.estimate': { run: estimate },

  'sample.run': {
    async acts_on(ctx, input) {
      const plan = await planRun(ctx, input);
      return { product_id: plan.product.id, cost_micros: plan.estimate.cost_micros };
    },
    async would(ctx, input) {
      const plan = await planRun(ctx, input);
      return { what: plan.what, cost_micros: plan.estimate.cost_micros };
    },
    run: startRound,
  },

  'sample.round_list': {
    async run(ctx, input) {
      if (input.product_id !== undefined) await findProduct(ctx, input.product_id);
      if (input.prompt_id !== undefined) await findPrompt(ctx, input.prompt_id);
      if (input.from !== undefined && input.to !== undefined && input.from > input.to) {
        throw refuse.invalid('from', 'The first day comes after the last.');
      }
      const productId = input.product_id ?? ctx.productId;
      let query = ctx.trx
        .selectFrom('sample_rounds')
        .selectAll()
        .where('org_id', '=', ctx.orgId)
        .where(isAfter('opens_at', 'id', readCursor(input.cursor)));
      if (productId !== null) query = query.where('product_id', '=', productId);
      if (input.state !== undefined) query = query.where('state', '=', input.state);
      if (input.trigger !== undefined) query = query.where('trigger', '=', input.trigger);
      if (input.prompt_id !== undefined) query = query.where('only_prompt_id', '=', input.prompt_id);
      if (input.from !== undefined) {
        query = query.where(sql<boolean>`opens_at >= ${input.from}::date::timestamp at time zone 'UTC'`);
      }
      if (input.to !== undefined) {
        query = query.where(sql<boolean>`opens_at < (${input.to}::date + 1)::timestamp at time zone 'UTC'`);
      }
      const rows = await query
        .orderBy('opens_at', 'desc')
        .orderBy('id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const shown = new Map((await showRounds(ctx, rows.slice(0, input.limit))).map((one) => [one.id, one]));
      const page = toPage(
        rows,
        input.limit,
        (row) => [row.opens_at, row.id],
        (row) => shown.get(row.id),
      );
      return { ...page, items: page.items.filter((one) => one !== undefined) };
    },
  },

  'sample.round_get': {
    async run(ctx, input) {
      const row = await ctx.trx
        .selectFrom('sample_rounds')
        .selectAll()
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', input.round_id)
        .executeTakeFirst();
      if (row === undefined) throw refuse.notFound('round');
      await findProduct(ctx, row.product_id);
      const [round] = await showRounds(ctx, [row]);
      if (round === undefined) throw refuse.notFound('round');
      const before = await setBefore(ctx, row);
      return {
        round,
        engines: await roundEngines(ctx, row.id),
        changes:
          before === null
            ? null
            : await changesOf(
                ctx,
                await findSet(ctx, row.prompt_set_id),
                await findSet(ctx, before),
                await readPrices(ctx),
              ),
      };
    },
  },
});
