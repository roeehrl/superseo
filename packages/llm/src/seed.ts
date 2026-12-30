/**
 * The models, their prices and a starting route for each task. Chapter 22 section 16.8, step 1.
 *
 * It adds what is missing and changes nothing that is there: from the first day on the rows belong to the
 * admin app. A new price of a release is a row with a new date in the catalogue.
 *
 * It loads nothing of @superseo/db when it runs, so that a file of services/db/seed can hand it on.
 */
import { modelTaskDefaults, modelTasks } from '@superseo/api-contract/manifest/model-tasks';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { catalogue } from './catalogue.ts';
import { capabilitiesTo, type Pair } from './routes.ts';

/** Before the first call of any installation. */
const pricesStart = '2026-01-01';

const stored = (value: unknown) => sql<string>`${JSON.stringify(value)}::jsonb`;

/** Each model of the catalogue with the provider it belongs to. */
export const seedModels = catalogue.flatMap((provider) =>
  provider.models.map((model) => ({ provider: provider.key, ...model })),
);

export const seedPrices = seedModels.flatMap((model) =>
  model.prices.flatMap((price) =>
    Object.entries(price.dollars).map(([token_kind, dollars]) => ({
      provider: model.provider,
      model: model.id,
      token_kind,
      is_batch: price.isBatch,
      from_input_tokens: price.fromInputTokens,
      starts_on: pricesStart,
      price_per_million_micros: Math.round(dollars * 1_000_000),
    })),
  ),
);

/** The starting routes: the manifest names a tier, and the catalogue the model of that tier. */
export const seedRoutes = modelTasks.map((task) => {
  const pairs: Pair[] = [];
  for (const { provider, tier } of task.route.pairs) {
    const model = seedModels.find((one) => one.provider === provider && one.tier === tier);
    if (model === undefined) throw new Error(`No ${tier} model of ${provider} for ${task.key}`);
    const effort =
      'effort' in task && task.effort !== null
        ? { effort: provider === 'gemini' ? ('low' as const) : task.effort }
        : {};
    pairs.push({ provider, model: model.id, settings: effort });
  }
  return { task: task.key, kind: task.route.kind, pairs, deadline_ms: task.deadline_ms };
});

const seed = async (trx: Trx): Promise<void> => {
  await trx
    .insertInto('ai_providers')
    .values(catalogue.map(({ key, name }) => ({ key, name })))
    .onConflict((conflict) => conflict.column('key').doNothing())
    .execute();
  const providers = new Map(
    (await trx.selectFrom('ai_providers').select(['id', 'key']).execute()).map((row) => [row.key, row.id]),
  );
  const providerId = (key: string) => providers.get(key) as string;
  await trx
    .insertInto('models')
    .values(
      seedModels.map((model) => ({
        provider_id: providerId(model.provider),
        key: model.id,
        tier: model.tier,
        capabilities: stored(capabilitiesTo(model.capabilities)),
      })),
    )
    .onConflict((conflict) => conflict.columns(['provider_id', 'key']).doNothing())
    .execute();
  const models = new Map(
    (await trx.selectFrom('models').select(['id', 'key', 'provider_id']).execute()).map((row) => [
      `${row.provider_id}/${row.key}`,
      row.id,
    ]),
  );
  // A price that a person replaced stays replaced: it is there already, whatever became of it.
  const known = new Set(
    (
      await trx
        .selectFrom('prices')
        .select(['model_id', 'token_kind', 'is_batch', 'from_input_tokens', 'starts_on'])
        .execute()
    ).map((row) => [row.model_id, row.token_kind, row.is_batch, row.from_input_tokens, row.starts_on].join()),
  );
  const prices = seedPrices
    .map(({ provider, model, ...price }) => ({
      model_id: models.get(`${providerId(provider)}/${model}`) as string,
      ...price,
    }))
    .filter(
      (row) =>
        !known.has([row.model_id, row.token_kind, row.is_batch, row.from_input_tokens, row.starts_on].join()),
    );
  if (prices.length > 0) await trx.insertInto('prices').values(prices).execute();

  const routed = new Set(
    (await trx.selectFrom('model_routes').select('task').where('org_id', 'is', null).execute()).map(
      (row) => row.task,
    ),
  );
  const routes = seedRoutes.filter((route) => !routed.has(route.task));
  if (routes.length === 0) return;
  await trx
    .insertInto('model_routes')
    .values(
      routes.map((route) => ({
        task: route.task,
        version: 1,
        kind: route.kind,
        pairs: stored(route.pairs),
        deadline_ms: route.deadline_ms,
        retries: modelTaskDefaults.retries,
        active: true,
        is_starting_guess: modelTaskDefaults.is_starting_guess,
        activated_at: sql<Date>`app.now()`,
        note: 'The starting route',
      })),
    )
    .execute();
};
export default seed;
