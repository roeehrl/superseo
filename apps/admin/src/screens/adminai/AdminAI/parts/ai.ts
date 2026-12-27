/** Shared types and label tables for AdminAI. */
import { type ModelProviderKey, modelProviders } from '@superseo/api-contract/manifest/providers';
import type { DataOf } from '@superseo/screens/define';
import type { State } from '@superseo/ui';

export type { ModelProviderKey };
export const providerKeys = modelProviders.map((p) => p.key) as readonly ModelProviderKey[];
export const providerOptions = modelProviders.map((p) => ({ value: p.key, label: p.name }));

export type ProviderList = DataOf<'admin', 'provider.list'>;
export type AiProvider = ProviderList['providers'][number];
export type ProviderDetail = DataOf<'admin', 'provider.get'>;
export type ModelList = DataOf<'admin', 'model.list'>;
export type ModelEntry = ModelList['models'][number];
export type PriceList = DataOf<'admin', 'price.list'>;
export type PriceRow = PriceList['items'][number];
export type PriceUsage = DataOf<'admin', 'price.usage'>;
export type AiRange = '24h' | '7d' | '28d';

export const refreshProviders = ['provider.list', 'provider.get', 'model.list'] as const;
export const refreshPrices = ['price.list', 'price.usage', 'model.list'] as const;

export const rangeWords = {
  '24h': 'adminAI.range.24h',
  '7d': 'adminAI.range.7d',
  '28d': 'adminAI.range.28d',
} as const satisfies Record<AiRange, string>;

export const providerStateWords = {
  answering: 'adminAI.state.answering',
  marked_down: 'adminAI.state.marked_down',
  check_failed: 'adminAI.state.check_failed',
  not_checked: 'adminAI.state.not_checked',
  no_key: 'adminAI.state.no_key',
  off: 'adminAI.state.off',
} as const satisfies Record<AiProvider['state'], string>;

export const providerStateTone = {
  answering: 'fair',
  marked_down: 'watch',
  check_failed: 'foul',
  not_checked: 'plain',
  no_key: 'watch',
  off: 'plain',
} as const satisfies Record<AiProvider['state'], State>;

export const tierWords = {
  most_capable: 'adminAI.tier.most_capable',
  balanced: 'adminAI.tier.balanced',
  fast: 'adminAI.tier.fast',
  embedding: 'adminAI.tier.embedding',
} as const satisfies Record<ModelEntry['tier'], string>;

export const tokenKindWords = {
  input: 'adminAI.token.input',
  output: 'adminAI.token.output',
  cache_read: 'adminAI.token.cache_read',
  cache_write: 'adminAI.token.cache_write',
  reasoning: 'adminAI.token.reasoning',
} as const satisfies Record<PriceRow['token_kind'], string>;

export const priceStateWords = {
  current: 'adminAI.price_state.current',
  coming: 'adminAI.price_state.coming',
  past: 'adminAI.price_state.past',
  replaced: 'adminAI.price_state.replaced',
} as const satisfies Record<PriceRow['state'], string>;

export function usageBounds(range: AiRange, now: Date): { from: string; until: string } {
  const hours = range === '24h' ? 24 : range === '7d' ? 24 * 7 : 24 * 28;
  return {
    from: new Date(now.getTime() - hours * 3_600_000).toISOString(),
    until: now.toISOString(),
  };
}
