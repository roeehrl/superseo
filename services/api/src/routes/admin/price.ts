import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/admin/price';
import { dayOf } from '@superseo/llm';
import { adminRoutes } from '../../declare.ts';
import { readPrices } from '../../domain/models/prices.ts';
import { readUsage } from '../../domain/models/usage.ts';
import { readCursor, toPage } from '../../page.ts';

const day = 86_400_000;
const longest = 400 * day;

export default adminRoutes(contracts, {
  'price.list': {
    async run(ctx, input) {
      const after = readCursor(input.cursor);
      const prices = await readPrices(ctx);
      // The place is found in the whole list, so a price that was replaced since the page before still marks it.
      const start = after === undefined ? 0 : prices.findIndex(({ id }) => id === after[1]) + 1;
      if (after !== undefined && start === 0) {
        throw refuse.invalid('cursor', 'Give next_cursor of the page before, as it came.');
      }
      const shown = prices
        .slice(start)
        .filter(
          (price) =>
            (input.provider === undefined || price.provider === input.provider) &&
            (input.model === undefined || price.model === input.model) &&
            (input.token_kind === undefined || price.token_kind === input.token_kind) &&
            (input.state === undefined ? price.state !== 'replaced' : price.state === input.state),
        );
      return toPage(
        shown,
        input.limit,
        (price) => [new Date(price.set_at), price.id],
        (price) => price,
      );
    },
  },

  'price.set': {
    async run(ctx, input) {
      const { token_kind, is_batch, from_input_tokens, price_per_million_micros, starts_on } = input;
      // The lock on the model gives a day one price when two people set it at once.
      const model = await ctx.trx
        .selectFrom('models')
        .innerJoin('ai_providers', 'ai_providers.id', 'models.provider_id')
        .select('models.id')
        .where('ai_providers.key', '=', input.provider)
        .where('models.key', '=', input.model)
        .forUpdate('models')
        .executeTakeFirst();
      if (model === undefined) {
        throw refuse.invalid('model', `${input.provider} has no model ${input.model} here. Add it first.`);
      }
      const old = await ctx.trx
        .selectFrom('prices')
        .select(['id', 'price_per_million_micros'])
        .where('model_id', '=', model.id)
        .where('token_kind', '=', token_kind)
        .where('is_batch', '=', is_batch)
        .where('from_input_tokens', '=', from_input_tokens)
        .where('starts_on', '=', starts_on)
        .where('replaced_at', 'is', null)
        .executeTakeFirst();
      const answer = async (id: string) => {
        const price = (await readPrices(ctx)).find((one) => one.id === id);
        if (price === undefined) throw new Error(`The price ${id} was not kept`);
        return price;
      };
      if (old?.price_per_million_micros === price_per_million_micros) {
        ctx.unchanged();
        return { price: await answer(old.id), replaced_id: null, recomputes: null };
      }
      if (old !== undefined) {
        await ctx.trx.updateTable('prices').set({ replaced_at: ctx.now }).where('id', '=', old.id).execute();
      }
      const id = ctx.ids.next();
      await ctx.trx
        .insertInto('prices')
        .values({
          id,
          model_id: model.id,
          token_kind,
          is_batch,
          from_input_tokens,
          price_per_million_micros,
          starts_on,
          set_by: ctx.who.identity_id,
          created_at: ctx.now,
        })
        .execute();
      ctx.record({ kind: 'price', id, name: `${input.provider} / ${input.model}, ${token_kind}` });
      ctx.audit({
        details: {
          is_batch,
          from_input_tokens,
          starts_on,
          before_micros: old?.price_per_million_micros ?? null,
          after_micros: price_per_million_micros,
        },
      });
      const price = await answer(id);
      if (starts_on > dayOf(ctx.now)) return { price, replaced_id: old?.id ?? null, recomputes: null };
      // The rows of the ledger belong to the organizations, and a call of the admin app writes those of one.
      await ctx.enqueue({
        kind: 'price.recompute',
        payload: { model_id: model.id, starts_on },
        key: `price.recompute:${model.id}:${starts_on}`,
      });
      const { calls } = await ctx.trx
        .selectFrom('model_calls')
        .select((eb) => eb.fn.countAll<number>().as('calls'))
        .where('provider', '=', input.provider)
        .where('model', '=', input.model)
        .where('created_at', '>=', new Date(`${starts_on}T00:00:00Z`))
        .executeTakeFirstOrThrow();
      return { price, replaced_id: old?.id ?? null, recomputes: { from: starts_on, calls: Number(calls) } };
    },
  },

  'price.usage': {
    async run(ctx, input) {
      // The end is left out of the time, and a call that was made at this moment is in it.
      const until = input.until === undefined ? new Date(ctx.now.getTime() + 1) : new Date(input.until);
      const from =
        input.from === undefined
          ? new Date((input.until === undefined ? ctx.now : until).getTime() - 28 * day)
          : new Date(input.from);
      if (from >= until) throw refuse.invalid('from', 'It is before the end of the time.');
      if (until.getTime() - from.getTime() > longest) {
        throw refuse.invalid('from', 'At most 400 days are read at once.');
      }
      return readUsage(ctx, { ...input, from, until });
    },
  },
});
