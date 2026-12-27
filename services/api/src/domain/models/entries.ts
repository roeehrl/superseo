/** The model entries: what each can do, what it costs today and which routes name it. 22 section 16.1. */
import type { ModelTaskKey, ModelTier } from '@superseo/api-contract/manifest/model-tasks';
import { dayOf, hasPrice, type KnownModels, loadModels } from '@superseo/llm';
import type { ReadContext } from '../../context.ts';
import { capabilitiesOf, type ModelAnswer, type ModelEntry, missingFor, tierPlace } from './needs.ts';
import { activeRoutes } from './rows.ts';

type StoredPrice = NonNullable<ReturnType<KnownModels['get']>>['prices'][number];
export type TokenKind = ModelEntry['prices'][number]['token_kind'];
const kindOrder: readonly TokenKind[] = ['input', 'output', 'cache_read', 'cache_write', 'reasoning'];
export const kindPlace = (kind: string): number => kindOrder.indexOf(kind as TokenKind);

/** Of each kind of token, each size step and each way to pay, the newest price that has begun. */
function pricesOn(prices: readonly StoredPrice[], day: string): ModelEntry['prices'] {
  const held = new Map<string, StoredPrice>();
  for (const price of prices) {
    if (price.starts_on > day) continue;
    const place = [price.token_kind, price.is_batch, price.from_input_tokens].join();
    const other = held.get(place);
    if (other === undefined || other.starts_on < price.starts_on) held.set(place, price);
  }
  return [...held.values()]
    .map(({ token_kind, is_batch, from_input_tokens, price_per_million_micros, starts_on }) => ({
      token_kind: token_kind as TokenKind,
      is_batch,
      from_input_tokens,
      price_per_million_micros,
      starts_on,
    }))
    .sort(
      (a, b) =>
        Number(a.is_batch) - Number(b.is_batch) ||
        a.from_input_tokens - b.from_input_tokens ||
        kindPlace(a.token_kind) - kindPlace(b.token_kind),
    );
}

export async function readModels(
  ctx: ReadContext,
  only: { provider?: string | undefined; tier?: string | undefined; model?: string | undefined } = {},
): Promise<ModelAnswer[]> {
  const known = await loadModels(ctx.trx);
  const routes = await activeRoutes(ctx);
  const day = dayOf(ctx.now);
  const rows = await ctx.trx
    .selectFrom('models')
    .innerJoin('ai_providers', 'ai_providers.id', 'models.provider_id')
    .select([
      'models.id',
      'models.key',
      'models.tier',
      'models.created_at',
      'models.updated_at',
      'ai_providers.key as provider',
      'ai_providers.name as provider_name',
    ])
    .$if(only.provider !== undefined, (query) => query.where('ai_providers.key', '=', only.provider ?? ''))
    .$if(only.tier !== undefined, (query) => query.where('models.tier', '=', only.tier ?? ''))
    .$if(only.model !== undefined, (query) => query.where('models.key', '=', only.model ?? ''))
    .orderBy('ai_providers.created_at')
    .orderBy('ai_providers.key')
    .orderBy('models.key')
    .execute();
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) =>
      a.row.provider === b.row.provider
        ? tierPlace(a.row.tier) - tierPlace(b.row.tier) || a.index - b.index
        : a.index - b.index,
    )
    .map(({ row }) => {
      const model = known.get(`${row.provider}/${row.key}`);
      if (model === undefined) throw new Error(`${row.key} is not among the models`);
      return {
        id: row.id,
        provider: row.provider,
        provider_name: row.provider_name,
        model: row.key,
        tier: row.tier as ModelTier,
        capabilities: capabilitiesOf(model.capabilities),
        prices: pricesOn(model.prices, day),
        has_price: hasPrice(model.prices, day, model.capabilities.embeddings),
        used_by: routes.flatMap(
          ({ task, pairs }: { task: ModelTaskKey; pairs: { provider: string; model: string }[] }) => {
            const place = pairs.findIndex((pair) => pair.provider === row.provider && pair.model === row.key);
            return place < 0 ? [] : [{ task, place, missing: missingFor(task, model.capabilities) }];
          },
        ),
        added_at: row.created_at,
        changed_at: row.updated_at,
      };
    });
}
