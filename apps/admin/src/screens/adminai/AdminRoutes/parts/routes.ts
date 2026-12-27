/** Shared types, label tables, and helpers for AdminRoutes. Chapter 18b section 5.9. */
import { type ModelProviderKey, modelProviders } from '@superseo/api-contract/manifest/providers';
import type { DataOf } from '@superseo/screens/define';
import type { State } from '@superseo/ui';

export type TaskList = DataOf<'admin', 'model.task_list'>;
export type TaskEntry = TaskList['tasks'][number];
export type RouteDetail = DataOf<'admin', 'model.route_get'>;
export type RouteVersion = RouteDetail['route'];
export type RoutePair = RouteVersion['pairs'][number];
export type RouteRule = RouteVersion['rules'][number];
export type RouteHistory = DataOf<'admin', 'model.route_history'>;
export type RouteHistoryItem = RouteHistory['items'][number];
export type ShadowRun = DataOf<'admin', 'model.shadow_get'>;
export type PriceUsage = DataOf<'admin', 'price.usage'>;
export type RouteShow = 'most_used' | 'all' | 'starting_guess' | 'tuned' | 'in_shadow';
export type RouteKind = RouteVersion['kind'];
export type ModelTier = NonNullable<RoutePair['tier']>;
export type ModelNeed = RouteDetail['task']['needs'][number];
export type Effort = NonNullable<RoutePair['settings']['effort']>;

export const refreshRoutes = [
  'model.task_list',
  'model.route_get',
  'model.route_history',
  'model.shadow_get',
] as const;

export const routeKindWords = {
  fixed: 'adminRoutes.kind.fixed',
  rule: 'adminRoutes.kind.rule',
  decision: 'adminRoutes.kind.decision',
} as const satisfies Record<RouteKind, string>;

export const routeKindNoteWords = {
  fixed: 'adminRoutes.kind_note.fixed',
  rule: 'adminRoutes.kind_note.rule',
  decision: 'adminRoutes.kind_note.decision',
} as const satisfies Record<RouteKind, string>;

export const routeKindTone = {
  fixed: 'plain',
  rule: 'plain',
  decision: 'sea',
} as const satisfies Record<RouteKind, State>;

export const tierWords = {
  most_capable: 'adminRoutes.tier.most_capable',
  balanced: 'adminRoutes.tier.balanced',
  fast: 'adminRoutes.tier.fast',
  embedding: 'adminRoutes.tier.embedding',
} as const satisfies Record<ModelTier, string>;

export const needWords = {
  tools: 'adminRoutes.need.tools',
  structured_output: 'adminRoutes.need.structured_output',
  images: 'adminRoutes.need.images',
  context_tokens: 'adminRoutes.need.context_tokens',
  effort_levels: 'adminRoutes.need.effort_levels',
  embeddings: 'adminRoutes.need.embeddings',
} as const satisfies Record<ModelNeed, string>;

export const skipWords = {
  no_such_model: 'adminRoutes.skip.no_such_model',
  needs_not_covered: 'adminRoutes.skip.needs_not_covered',
  no_price: 'adminRoutes.skip.no_price',
  provider_off: 'adminRoutes.skip.provider_off',
  no_key: 'adminRoutes.skip.no_key',
  provider_down: 'adminRoutes.skip.provider_down',
  pair_down: 'adminRoutes.skip.pair_down',
} as const satisfies Record<NonNullable<RoutePair['skipped']>, string>;

export const fallbackWords = {
  next_pair: 'adminRoutes.fallback.next_pair',
  other_provider_only: 'adminRoutes.fallback.other_provider_only',
  none: 'adminRoutes.fallback.none',
} as const satisfies Record<RouteDetail['task']['fallback'], string>;

export const providerRuleWords = {
  other_than_the_writers_where_two_are_set_up:
    'adminRoutes.provider_rule.other_than_the_writers_where_two_are_set_up',
  always_other_than_the_writers: 'adminRoutes.provider_rule.always_other_than_the_writers',
} as const satisfies Record<NonNullable<RouteDetail['task']['provider_rule']>, string>;

export const verdictWords = {
  won: 'adminRoutes.verdict.won',
  tied: 'adminRoutes.verdict.tied',
  lost: 'adminRoutes.verdict.lost',
  too_few: 'adminRoutes.verdict.too_few',
} as const satisfies Record<ShadowRun['comparison']['verdict'], string>;

export const signalWords = {
  sent_back: 'adminRoutes.pairs.signal_sent_back',
  rewritten: 'adminRoutes.pairs.signal_rewritten',
  found_after: 'adminRoutes.pairs.signal_found_after',
  disagreed: 'adminRoutes.pairs.signal_disagreed',
  approved_anyway: 'adminRoutes.pairs.signal_approved_anyway',
  taken_down: 'adminRoutes.pairs.signal_taken_down',
  not_run: 'adminRoutes.pairs.signal_not_run',
  corrected: 'adminRoutes.pairs.signal_corrected',
  dismissed: 'adminRoutes.pairs.signal_dismissed',
  disputed: 'adminRoutes.pairs.signal_disputed',
  changed: 'adminRoutes.pairs.signal_changed',
  not_there: 'adminRoutes.pairs.signal_not_there',
} as const satisfies Record<RouteDetail['signals'][number]['signal'], string>;

export const changeWords = {
  kind: 'adminRoutes.history.change_kind',
  pair: 'adminRoutes.history.change_pair',
  rules: 'adminRoutes.history.change_rules',
  deadline_ms: 'adminRoutes.history.change_deadline_ms',
  retries: 'adminRoutes.history.change_retries',
} as const satisfies Record<RouteHistoryItem['changes'][number]['what'], string>;

export const errorKinds = [
  ['rate_limited', 'adminRoutes.error_label.rate_limited', 'adminRoutes.errors.rate_limited'],
  ['overloaded', 'adminRoutes.error_label.overloaded', 'adminRoutes.errors.overloaded'],
  ['timeout', 'adminRoutes.error_label.timeout', 'adminRoutes.errors.timeout'],
  ['refused', 'adminRoutes.error_label.refused', 'adminRoutes.errors.refused'],
  ['too_long', 'adminRoutes.error_label.too_long', 'adminRoutes.errors.too_long'],
  ['invalid_output', 'adminRoutes.error_label.invalid_output', 'adminRoutes.errors.invalid_output'],
  ['bad_request', 'adminRoutes.error_label.bad_request', 'adminRoutes.errors.bad_request'],
  ['auth', 'adminRoutes.error_label.auth', 'adminRoutes.errors.auth'],
] as const;

export const knownProviderKeys = new Set<string>(modelProviders.map((p) => p.key));
export const knownProviders = modelProviders;
export const isKnownProvider = (provider: string): provider is ModelProviderKey =>
  knownProviderKeys.has(provider);
export const providerDisplayName = (provider: string, serverName?: string): string => {
  if (serverName !== undefined && serverName !== '') return serverName;
  const entry = modelProviders.find((p) => p.key === provider);
  return entry?.name ?? provider;
};
export const knownTiers = ['most_capable', 'balanced', 'fast', 'embedding'] as const;

export function formatDeadline(ms: number): { value: number; unit: 's' | 'ms' } {
  return ms >= 1000 && ms % 1000 === 0 ? { value: ms / 1000, unit: 's' } : { value: ms, unit: 'ms' };
}

export function last24hBounds(now: Date): { from: string; until: string } {
  return {
    from: new Date(now.getTime() - 24 * 3_600_000).toISOString(),
    until: now.toISOString(),
  };
}
