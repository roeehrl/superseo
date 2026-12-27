import { isDeepStrictEqual } from 'node:util';
import { modelProviders } from '@superseo/api-contract/manifest/providers';
import { type AdminInput, refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/admin/provider';
import type { ReadContext } from '../../context.ts';
import { adminRoutes } from '../../declare.ts';
import { readModels } from '../../domain/models/entries.ts';
import { type ProviderTask, readProvider, readProviders } from '../../domain/models/providers.ts';

const unlisted = 'model provider';

/** The provider as it stands, with the routes that would be left without one that serves. */
async function readOne(ctx: ReadContext, key: AdminInput<'provider.get'>['provider']) {
  const read = await readProviders(ctx, key);
  const [provider] = read.providers;
  if (provider === undefined) throw refuse.notFound(unlisted);
  const names = (tasks: readonly ProviderTask[]) => [
    ...new Set(tasks.filter(({ is_alone }) => is_alone).map(({ task }) => task)),
  ];
  return { provider, alone: names(read.tasksOf(key)), ownAlone: names(read.ownTasksOf(key)) };
}

/** One change of a provider at a time. */
const lockProvider = (ctx: ReadContext, key: string) =>
  ctx.trx.selectFrom('ai_providers').select('id').where('key', '=', key).forUpdate().execute();

type BudgetInput = AdminInput<'provider.budget_set'>;

type ProviderAnswer = Awaited<ReturnType<typeof readOne>>['provider'];

const budgetNow = ({ budget, today }: ProviderAnswer) => ({
  day_budget_micros: budget.day.budget_micros,
  month_budget_micros: budget.month.budget_micros,
  allowance_micros: budget.allowance_micros,
  requests_per_minute: today.requests.allowed,
  input_tokens_per_minute: today.input_tokens.allowed,
  output_tokens_per_minute: today.output_tokens.allowed,
});

/** What the budgets and the limits would be. What the call leaves out stays. */
function budgetAfter(provider: ProviderAnswer, { provider: _, ...given }: BudgetInput) {
  if (Object.values(given).every((value) => value === undefined)) {
    throw refuse.invalid('day_budget_micros', 'Give a budget, an allowance or a limit.');
  }
  const after = { ...budgetNow(provider), ...withoutGaps(given) };
  const budget = after.month_budget_micros ?? after.day_budget_micros;
  if (budget !== null && after.allowance_micros !== null && after.allowance_micros > budget) {
    throw refuse.invalid('allowance_micros', 'The allowance is a part of the budget, so it is not above it.');
  }
  return after;
}
type Limits = ReturnType<typeof budgetNow>;
const withoutGaps = (given: { [Key in keyof Limits]?: Limits[Key] | undefined }) =>
  Object.fromEntries(Object.entries(given).filter(([, value]) => value !== undefined)) as Partial<Limits>;

/**
 * The one ceiling that `providerLeft` of packages/llm reads. It has room for a single period, so it holds the
 * budget of the day where there is one: that one stops a fault within hours.
 */
const enforcedOf = ({ day_budget_micros: day, month_budget_micros: month }: Limits) => ({
  budget_period: day === null ? 'month' : 'day',
  budget_micros: day ?? month,
});

const dollars = (micros: number) => `$${(micros / 1_000_000).toFixed(2)}`;
const routesOf = (n: number) => (n === 1 ? '1 route' : `${n} routes`);

const ownRoutesOf = (n: number) =>
  n === 1
    ? '1 route that an organization has of its own'
    : `${n} routes that organizations have of their own`;

export default adminRoutes(contracts, {
  'provider.list': {
    async run(ctx) {
      const { providers, second_reader_can_run } = await readProviders(ctx);
      return { providers, second_reader_can_run };
    },
  },

  'provider.get': {
    async run(ctx, input) {
      const { providers, setting, tasksOf } = await readProviders(ctx, input.provider);
      const [provider] = providers;
      if (provider === undefined) throw refuse.notFound(unlisted);
      const models = await readModels(ctx, { provider: input.provider });
      return {
        ...provider,
        models,
        tasks: tasksOf(input.provider),
        models_down:
          provider.state === 'marked_down'
            ? models.map(({ model }) => model)
            : models.map(({ model }) => model).filter((model) => setting.isDown({ ...input, model })),
      };
    },
  },

  'provider.add': {
    async run(ctx, input) {
      const name = input.name ?? modelProviders.find(({ key }) => key === input.provider)?.name;
      if (name === undefined) throw refuse.invalid('name', 'Give the provider a name.');
      const added = await ctx.trx
        .insertInto('ai_providers')
        .values({ id: ctx.ids.next(), key: input.provider, name, created_at: ctx.now })
        .onConflict((conflict) => conflict.column('key').doNothing())
        .returning('id')
        .executeTakeFirst();
      if (added === undefined) {
        throw refuse.state('added already', 'Set its key, or change what it has.', 'provider.key_set');
      }
      ctx.record({ kind: 'ai_provider', id: added.id, name });
      return readProvider(ctx, input.provider);
    },
  },

  'provider.key_set': {
    async run(ctx, input) {
      const provider = await ctx.trx
        .selectFrom('ai_providers')
        .select(['id', 'name'])
        .where('key', '=', input.provider)
        .forUpdate()
        .executeTakeFirst();
      if (provider === undefined) throw refuse.notFound(unlisted);
      await ctx.secrets.setPlatformSecret(
        ctx.port,
        { table: 'provider_keys', key: input.provider },
        input.key,
      );
      // What the last check said was about the key before.
      await ctx.trx
        .updateTable('ai_providers')
        .set({ checked_at: null, check_ok: null, check_detail: null, check_ms: null })
        .where('id', '=', provider.id)
        .execute();
      await ctx.enqueue({
        kind: 'provider.live_check',
        payload: { provider: input.provider },
        key: `provider.live_check:${input.provider}`,
      });
      ctx.record({ kind: 'ai_provider', id: provider.id, name: provider.name });
      return readProvider(ctx, input.provider);
    },
  },

  'provider.check': {
    async run(ctx, input) {
      const { provider } = await readOne(ctx, input.provider);
      if (provider.key === null) {
        throw refuse.state(
          'without a key',
          'There is nothing to check until one is set.',
          'provider.key_set',
        );
      }
      // One that is switched off is checked too: it says whether it can be switched on again.
      await ctx.enqueue({
        kind: 'provider.live_check',
        payload: { provider: input.provider },
        key: `provider.live_check:${input.provider}`,
      });
      ctx.record({ kind: 'ai_provider', id: provider.id, name: provider.name });
      return provider;
    },
  },

  'provider.budget_set': {
    async would(ctx, input) {
      const { provider } = await readOne(ctx, input.provider);
      const after = budgetAfter(provider, input);
      const periods = [
        { of: 'day', budget: after.day_budget_micros, spent: provider.budget.day.spent_micros },
        { of: 'month', budget: after.month_budget_micros, spent: provider.budget.month.spent_micros },
      ].flatMap(({ budget, ...period }) => (budget === null ? [] : [{ ...period, budget }]));
      if (periods.length === 0)
        return { what: `${provider.name} would have no budget of the platform's own.` };
      const { allowance_micros: allowance } = after;
      return {
        what: [
          `The platform's budget at ${provider.name} would be ${periods.map(({ of, budget }) => `${dollars(budget)} a ${of}`).join(' and ')}${allowance === null ? '' : `, ${dollars(allowance)} of it allowance`}.`,
          ...periods.map(({ of, spent }) => `${dollars(spent)} is spent in this ${of}.`),
          ...(periods.some(({ budget, spent }) => spent >= budget)
            ? ["The platform's own calls to it stop at once."]
            : []),
        ].join(' '),
      };
    },
    async run(ctx, input) {
      await lockProvider(ctx, input.provider);
      const { provider } = await readOne(ctx, input.provider);
      const after = budgetAfter(provider, input);
      const before = budgetNow(provider);
      ctx.record({ kind: 'ai_provider', id: provider.id, name: provider.name });
      if (isDeepStrictEqual(before, after)) {
        ctx.unchanged();
        return provider;
      }
      await ctx.trx
        .updateTable('ai_providers')
        .set({ ...after, ...enforcedOf(after) })
        .where('id', '=', provider.id)
        .execute();
      ctx.audit({ details: { before, after } });
      return readProvider(ctx, input.provider);
    },
  },

  'provider.disable': {
    async would(ctx, input) {
      const { provider, alone, ownAlone } = await readOne(ctx, input.provider);
      if (!provider.is_enabled) return { what: `${provider.name} is off already.` };
      const { first, later, own } = provider.routes;
      return {
        what: [
          `No call would go to ${provider.name}. ${routesOf(first + later)} would skip its pairs, ${first} of them where it is first.`,
          ...(alone.length === 0
            ? []
            : [`These name no other provider and would wait: ${alone.join(', ')}.`]),
          ...(own === 0 ? [] : [`${ownRoutesOf(own)} would skip its pairs too.`]),
          ...(ownAlone.length === 0
            ? []
            : [
                `Of those, ${provider.routes.own_alone} with no other provider would wait: ${ownAlone.join(', ')}.`,
              ]),
          'While only one provider answers, no second reader can agree, and nothing leaves under a standing approval.',
        ].join(' '),
      };
    },
    async run(ctx, input) {
      await lockProvider(ctx, input.provider);
      const { provider } = await readOne(ctx, input.provider);
      ctx.record({ kind: 'ai_provider', id: provider.id, name: provider.name });
      if (!provider.is_enabled) {
        ctx.unchanged();
        return provider;
      }
      await ctx.trx
        .updateTable('ai_providers')
        .set({
          is_enabled: false,
          disabled_at: ctx.now,
          disabled_by: ctx.who.identity_id,
          disabled_reason: input.reason,
        })
        .where('id', '=', provider.id)
        .execute();
      ctx.audit({ reason: input.reason });
      return readProvider(ctx, input.provider);
    },
  },

  'provider.enable': {
    async would(ctx, input) {
      const { provider } = await readOne(ctx, input.provider);
      if (provider.is_enabled) return { what: `${provider.name} is on already.` };
      const { first, later, own } = provider.routes;
      const key = provider.key === null ? ' It has no key yet, so it serves nothing until one is set.' : '';
      return {
        what: `Calls to ${provider.name} would go on, and ${routesOf(first + later)} would use its pairs again.${own === 0 ? '' : ` So would ${ownRoutesOf(own)}.`}${key}`,
      };
    },
    async run(ctx, input) {
      await lockProvider(ctx, input.provider);
      const { provider } = await readOne(ctx, input.provider);
      ctx.record({ kind: 'ai_provider', id: provider.id, name: provider.name });
      if (provider.is_enabled) {
        ctx.unchanged();
        return provider;
      }
      await ctx.trx
        .updateTable('ai_providers')
        .set({ is_enabled: true, disabled_at: null, disabled_by: null, disabled_reason: null })
        .where('id', '=', provider.id)
        .execute();
      if (input.reason !== undefined) ctx.audit({ reason: input.reason });
      return readProvider(ctx, input.provider);
    },
  },
});
