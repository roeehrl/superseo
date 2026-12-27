/** What the parts of the plan share: its records, their words, and the order they stand in. Chapter 21 section 3. */
import { routeWord, textTierWord } from '@superseo/i18n';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import type { Product } from '@superseo/screens/shell';
import type { ChipProps } from '@superseo/ui';
import { separator } from '../../ProductOverview/parts/shared.tsx';

const { useParams, useGo } = screenHooks('ProductPlan');

export type Plan = DataOf<'main', 'plan.get'>;
export type Item = Plan['items'][number];
export type ItemState = Item['state'];
export type FullItem = DataOf<'main', 'plan.item_get'>;
export type Decision = DataOf<'main', 'decision.list'>['items'][number];

/** What a decision on an item makes old. */
export const refresh = [
  'plan.get',
  'plan.item_get',
  'plan.version_list',
  'decision.list',
  'product.list',
  'product.get',
] as const;

export const states = ['proposed', 'accepted', 'running', 'done', 'disputed'] as const;

export const looks = {
  proposed: 'magenta',
  accepted: 'plain',
  running: 'sea',
  done: 'fair',
  disputed: 'watch',
  withdrawn: 'plain',
} as const satisfies Record<ItemState, ChipProps['state']>;

export const surfaceWords = {
  search: 'productPlan.surface.search',
  answers: 'productPlan.surface.answers',
  stores: 'productPlan.surface.stores',
  oss: 'productPlan.surface.oss',
  communities: 'productPlan.surface.communities',
  outreach: 'productPlan.surface.outreach',
  measure: 'productPlan.surface.measure',
  knowledge: 'productPlan.surface.knowledge',
} as const satisfies Record<Item['surface'], string>;
export const surfaces = [
  'search',
  'answers',
  'stores',
  'oss',
  'communities',
  'outreach',
  'measure',
  'knowledge',
] as const;

export const gateWords = {
  open: 'productPlan.gate.open',
  blocked_until: 'productPlan.gate.blocked_until',
  blocked_on: 'productPlan.gate.blocked_on',
  unknown: 'productPlan.gate.unknown',
} as const satisfies Record<Item['gate_state'], string>;
export const gateStates = ['blocked_on', 'blocked_until', 'unknown', 'open'] as const;

export const confidenceWords = {
  low: 'productPlan.confidence.low',
  medium: 'productPlan.confidence.medium',
  high: 'productPlan.confidence.high',
} as const satisfies Record<Item['confidence'], string>;

const runsWords = {
  alone: 'productPlan.runs.alone',
  yes_each: 'productPlan.runs.yes_each',
  by_hand: 'productPlan.runs.by_hand',
  nothing: 'productPlan.runs.nothing',
} as const satisfies Record<Item['runs']['how'], string>;

const waitsWords = {
  over_budget: 'productPlan.waits.over_budget',
  new_connection: 'productPlan.waits.new_connection',
  audience_waits: 'productPlan.waits.audience_waits',
  discards_campaign: 'productPlan.waits.other',
  not_ours: 'productPlan.waits.other',
  insight_disputed: 'productPlan.waits.other',
  in_discussion: 'productPlan.waits.in_discussion',
  answered: 'productPlan.waits.answered',
} as const satisfies Record<Item['waits_because'][number], string>;

export function useItemWords() {
  const { t, format, locale } = useWords();
  /** Its route, its tier, how it runs, and what it takes of a person's time. */
  const line = ({ route, text_tier, runs, effort_minutes, is_weekly }: Item): string =>
    [
      route === null ? t('productPlan.no_post') : routeWord(locale, route),
      ...(text_tier === null ? [] : [textTierWord(locale, text_tier)]),
      t(runsWords[runs.how]),
      effort_minutes === 0
        ? t('productPlan.nothing_for_you')
        : t(is_weekly ? 'productPlan.minutes_weekly' : 'productPlan.minutes', { count: effort_minutes }),
    ].join(separator);
  const lead = (days: number | null): string =>
    days === null
      ? t('productPlan.no_lead')
      : days >= 14 && days % 7 === 0
        ? t('productPlan.weeks', { count: days / 7 })
        : t('productPlan.days', { count: days });
  const gate = ({ gate_state, gates, blocked_on, blocked_until }: Item): string =>
    gates.length === 0
      ? t('productPlan.gate.none')
      : gate_state === 'open'
        ? t('productPlan.gate.met', { gate: gates[0]?.says ?? '' })
        : gate_state === 'blocked_until' && blocked_until !== null
          ? t('productPlan.gate.until', { gate: gates[0]?.says ?? '', day: format.day(blocked_until) })
          : (blocked_on ?? gates[0]?.needs ?? gates[0]?.says ?? t(gateWords[gate_state]));
  const waits = ({ waits_because }: Item): string =>
    [...new Set(waits_because.map((why) => t(waitsWords[why])))].join(' ');
  return { line, lead, gate, waits };
}

/** The address of an item, with the filter and the grouping that the list has now. */
export function useItemPage(product: Product): (item: string) => string {
  const go = useGo();
  const [{ state, group }] = useParams();
  return (item) => go.to('ProductPlan', { product: product.key, item, state, group });
}
