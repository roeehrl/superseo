/** The prices of the models: one row for each kind of token, from a day on. Chapter 22 section 16.7. */
import type { ModelTier } from '@superseo/api-contract/manifest/model-tasks';
import type { OutputOf, Wire } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/admin/price';
import { dayOf } from '@superseo/llm';
import type { ReadContext } from '../../context.ts';
import { kindPlace, type TokenKind } from './entries.ts';
import { tierPlace } from './needs.ts';

export type Price = Wire<OutputOf<(typeof contracts.operations)['price.list']>['items'][number]> & {
  readonly id: string;
};

const dayBefore = (day: string) => dayOf(new Date(Date.parse(day) - 86_400_000));

/** Every price there is, in the order of the list. There are a few for each model. */
export async function readPrices(ctx: ReadContext): Promise<Price[]> {
  const today = dayOf(ctx.now);
  const rows = await ctx.trx
    .selectFrom('prices')
    .innerJoin('models', 'models.id', 'prices.model_id')
    .innerJoin('ai_providers', 'ai_providers.id', 'models.provider_id')
    .leftJoin('platform_staff as staff', 'staff.identity_id', 'prices.set_by')
    .selectAll('prices')
    .select(['models.key as model', 'models.tier', 'ai_providers.key as provider', 'staff.email as setter'])
    .execute();
  const place = (row: (typeof rows)[number]) =>
    [row.model_id, row.token_kind, row.is_batch, row.from_input_tokens].join();
  const held = new Map<string, string[]>();
  for (const row of rows) {
    if (row.replaced_at === null) held.set(place(row), [...(held.get(place(row)) ?? []), row.starts_on]);
  }
  return rows
    .sort(
      (a, b) =>
        a.provider.localeCompare(b.provider) ||
        tierPlace(a.tier) - tierPlace(b.tier) ||
        a.model.localeCompare(b.model) ||
        Number(a.is_batch) - Number(b.is_batch) ||
        kindPlace(a.token_kind) - kindPlace(b.token_kind) ||
        a.from_input_tokens - b.from_input_tokens ||
        b.starts_on.localeCompare(a.starts_on) ||
        // Of one day the row that holds comes first, and then the last one that was replaced.
        Number(a.replaced_at !== null) - Number(b.replaced_at !== null) ||
        (b.replaced_at?.getTime() ?? 0) - (a.replaced_at?.getTime() ?? 0) ||
        a.id.localeCompare(b.id),
    )
    .map((row) => {
      const next =
        row.replaced_at !== null
          ? undefined
          : held
              .get(place(row))
              ?.filter((day) => day > row.starts_on)
              .sort()[0];
      const state =
        row.replaced_at !== null
          ? 'replaced'
          : row.starts_on > today
            ? 'coming'
            : next !== undefined && next <= today
              ? 'past'
              : 'current';
      return {
        id: row.id,
        provider: row.provider,
        model: row.model,
        tier: row.tier as ModelTier,
        token_kind: row.token_kind as TokenKind,
        is_batch: row.is_batch,
        from_input_tokens: row.from_input_tokens,
        price_per_million_micros: row.price_per_million_micros,
        starts_on: row.starts_on,
        state,
        ends_on: next === undefined ? null : dayBefore(next),
        set_by: row.setter,
        set_at: row.created_at,
        replaced_at: row.replaced_at,
      };
    });
}
