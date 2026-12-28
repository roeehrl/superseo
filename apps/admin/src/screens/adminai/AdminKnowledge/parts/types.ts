/** Shared types and word maps for AdminKnowledge. Chapter 18b section 5.12. */
import { type Locale, routeWord, textTierWord } from '@superseo/i18n';
import type { DataOf, PageWords } from '@superseo/screens/define';

export type ReviewList = DataOf<'admin', 'review.list'>;
export type ProposalRow = ReviewList['items'][number];
export type ProposalDetail = DataOf<'admin', 'review.get'>;
export type SharedLessonRecord = NonNullable<ProposalDetail['record']>;
export type KnowledgeList = DataOf<'admin', 'knowledge.list'>;
export type KnowledgeRow = KnowledgeList['items'][number];
export type KnowledgeItem = DataOf<'admin', 'knowledge.get'>;
export type KnowledgeHistory = DataOf<'admin', 'knowledge.history'>;
export type ProductType = KnowledgeRow['product_types'][number];
export type KnowledgeSurface = KnowledgeRow['surface'];
export type KnowledgeKind = KnowledgeRow['kind'];
export type EvidenceStrength = KnowledgeRow['evidence_strength'];
export type RetiredReason = NonNullable<NonNullable<KnowledgeItem['retired']>['reason']>;

export const sourceWords = {
  all: 'adminKnowledge.source.all',
  research: 'adminKnowledge.source.research',
  results: 'adminKnowledge.source.results',
  dated: 'adminKnowledge.source.dated',
  admin: 'adminKnowledge.source.admin',
} as const;

export const kindWords = {
  add: 'adminKnowledge.kind.add',
  edit: 'adminKnowledge.kind.edit',
  merge: 'adminKnowledge.kind.merge',
  retire: 'adminKnowledge.kind.retire',
  dated_change: 'adminKnowledge.kind.dated_change',
  lesson_record: 'adminKnowledge.kind.lesson_record',
} as const;

export const itemKindWords = {
  tactic: 'adminKnowledge.item_kind.tactic',
  fact: 'adminKnowledge.item_kind.fact',
  warning: 'adminKnowledge.item_kind.warning',
  dated_change: 'adminKnowledge.item_kind.dated_change',
} as const satisfies Record<KnowledgeKind, string>;

export const researchKindWords = {
  scan: 'adminKnowledge.research_kind.scan',
  verify: 'adminKnowledge.research_kind.verify',
  watch: 'adminKnowledge.research_kind.watch',
} as const;

export const retiredReasonWords = {
  contradicted: 'adminKnowledge.retired_reason.contradicted',
  rule_changed: 'adminKnowledge.retired_reason.rule_changed',
  dated_change_arrived: 'adminKnowledge.retired_reason.dated_change_arrived',
  results_contradict: 'adminKnowledge.retired_reason.results_contradict',
  merged: 'adminKnowledge.retired_reason.merged',
} as const satisfies Record<RetiredReason, string>;

export const proposalStateWords = {
  proposed: 'adminKnowledge.state.proposed',
  comparing: 'adminKnowledge.state.comparing',
  compared: 'adminKnowledge.state.compared',
  approved: 'adminKnowledge.state.approved',
  rejected: 'adminKnowledge.state.rejected',
  rolled_back: 'adminKnowledge.state.rolled_back',
  expired: 'adminKnowledge.state.expired',
} as const;

export const itemStateWords = {
  live: 'adminKnowledge.item_state.live',
  due: 'adminKnowledge.item_state.due',
  retired: 'adminKnowledge.item_state.retired',
} as const;

export const surfaceWords = {
  search: 'adminKnowledge.surface.search',
  answers: 'adminKnowledge.surface.answers',
  stores: 'adminKnowledge.surface.stores',
  oss: 'adminKnowledge.surface.oss',
  communities: 'adminKnowledge.surface.communities',
  outreach: 'adminKnowledge.surface.outreach',
  measure: 'adminKnowledge.surface.measure',
  knowledge: 'adminKnowledge.surface.knowledge',
} as const satisfies Record<KnowledgeSurface, string>;

export const productTypeWords = {
  store_app: 'adminKnowledge.product_type.store_app',
  browser_extension: 'adminKnowledge.product_type.browser_extension',
  desktop_plugin: 'adminKnowledge.product_type.desktop_plugin',
  open_source: 'adminKnowledge.product_type.open_source',
  appliance: 'adminKnowledge.product_type.appliance',
  business_platform: 'adminKnowledge.product_type.business_platform',
} as const satisfies Record<ProductType, string>;

export const strengthWords = {
  documented: 'adminKnowledge.strength.documented',
  measured: 'adminKnowledge.strength.measured',
  vendor_published: 'adminKnowledge.strength.vendor_published',
  practitioner: 'adminKnowledge.strength.practitioner',
  own_results: 'adminKnowledge.strength.own_results',
} as const satisfies Record<EvidenceStrength, string>;

export const confidenceWords = {
  high: 'adminKnowledge.confidence.high',
  medium: 'adminKnowledge.confidence.medium',
  low: 'adminKnowledge.confidence.low',
} as const;

export const phaseWords = {
  before_launch: 'adminKnowledge.phase.before_launch',
  launch: 'adminKnowledge.phase.launch',
  weekly: 'adminKnowledge.phase.weekly',
} as const;

export const directionWords = {
  helped: 'adminKnowledge.direction.helped',
  hurt: 'adminKnowledge.direction.hurt',
  no_effect: 'adminKnowledge.direction.no_effect',
} as const satisfies Record<SharedLessonRecord['direction'], string>;

export const evidenceClassWords = {
  fact: 'adminKnowledge.evidence_class.fact',
  measured: 'adminKnowledge.evidence_class.measured',
  likely: 'adminKnowledge.evidence_class.likely',
} as const satisfies Record<SharedLessonRecord['evidence_class'], string>;

export const sizeBandWords = {
  under_10: 'adminKnowledge.size_band.under_10',
  '10_to_99': 'adminKnowledge.size_band.10_to_99',
  '100_to_999': 'adminKnowledge.size_band.100_to_999',
  '1000_or_more': 'adminKnowledge.size_band.1000_or_more',
} as const satisfies Record<SharedLessonRecord['size'], string>;

export const heldForWords = {
  one_reading: 'adminKnowledge.held_for.one_reading',
  two_readings: 'adminKnowledge.held_for.two_readings',
  three_or_more_readings: 'adminKnowledge.held_for.three_or_more_readings',
} as const satisfies Record<SharedLessonRecord['held_for'], string>;

export const fieldWords: Readonly<Record<string, Parameters<PageWords['t']>[0]>> = {
  key: 'adminKnowledge.field.key',
  kind: 'adminKnowledge.field.kind',
  state: 'adminKnowledge.field.state',
  title: 'adminKnowledge.field.title',
  summary: 'adminKnowledge.field.summary',
  statement: 'adminKnowledge.field.statement',
  works_when: 'adminKnowledge.field.works_when',
  fails_when: 'adminKnowledge.field.fails_when',
  surface: 'adminKnowledge.field.surface',
  product_types: 'adminKnowledge.field.product_types',
  also_for: 'adminKnowledge.field.also_for',
  needs: 'adminKnowledge.field.needs',
  phase: 'adminKnowledge.field.phase',
  route: 'adminKnowledge.field.route',
  text_tier: 'adminKnowledge.field.text_tier',
  mechanism: 'adminKnowledge.field.mechanism',
  mechanism_check: 'adminKnowledge.field.mechanism_check',
  effort_minutes: 'adminKnowledge.field.effort_minutes',
  lead_time_days: 'adminKnowledge.field.lead_time_days',
  gates: 'adminKnowledge.field.gates',
  evidence_strength: 'adminKnowledge.field.evidence_strength',
  confidence: 'adminKnowledge.field.confidence',
  verify_every_days: 'adminKnowledge.field.verify_every_days',
  effective_on: 'adminKnowledge.field.effective_on',
};

export function proposalStateTone(
  state: ProposalRow['state'],
): 'fair' | 'foul' | 'watch' | 'magenta' | 'plain' {
  switch (state) {
    case 'approved':
      return 'fair';
    case 'rejected':
    case 'rolled_back':
      return 'foul';
    case 'comparing':
      return 'watch';
    case 'proposed':
    case 'compared':
      return 'magenta';
    default:
      return 'plain';
  }
}

export const allProductTypes: readonly ProductType[] = [
  'business_platform',
  'open_source',
  'store_app',
  'browser_extension',
  'desktop_plugin',
  'appliance',
];

export const allSurfaces: readonly KnowledgeSurface[] = [
  'search',
  'answers',
  'stores',
  'oss',
  'communities',
  'outreach',
  'measure',
  'knowledge',
];

export const allItemKinds: readonly KnowledgeKind[] = ['tactic', 'fact', 'warning', 'dated_change'];

export const allStrengths: readonly EvidenceStrength[] = [
  'documented',
  'measured',
  'vendor_published',
  'practitioner',
  'own_results',
];

export const allRetiredReasons: readonly RetiredReason[] = [
  'contradicted',
  'rule_changed',
  'dated_change_arrived',
  'results_contradict',
  'merged',
];

export function fieldLabel(field: string, t: PageWords['t']): string {
  const key = fieldWords[field];
  return key === undefined ? field.replaceAll('_', ' ') : t(key as 'adminKnowledge.field.key');
}

function formatSingleValue(field: string, value: unknown, t: PageWords['t'], locale: Locale): string {
  if (typeof value === 'boolean') {
    return value ? t('adminKnowledge.value.yes') : t('adminKnowledge.value.no');
  }
  if (typeof value === 'string') {
    if (field === 'surface' && value in surfaceWords) {
      return t(surfaceWords[value as KnowledgeSurface]);
    }
    if (field === 'product_types' && value in productTypeWords) {
      return t(productTypeWords[value as ProductType]);
    }
    if (field === 'evidence_strength' && value in strengthWords) {
      return t(strengthWords[value as EvidenceStrength]);
    }
    if (field === 'confidence' && value in confidenceWords) {
      return t(confidenceWords[value as keyof typeof confidenceWords]);
    }
    if (field === 'state' && value in itemStateWords) {
      return t(itemStateWords[value as keyof typeof itemStateWords]);
    }
    if (field === 'kind' && value in itemKindWords) {
      return t(itemKindWords[value as KnowledgeKind]);
    }
    if (field === 'phase' && value in phaseWords) {
      return t(phaseWords[value as keyof typeof phaseWords]);
    }
    if (
      field === 'route' &&
      (value === 'api' || value === 'browser' || value === 'by_hand' || value === 'pull_request')
    ) {
      return routeWord(locale, value);
    }
    if (
      field === 'text_tier' &&
      (value === 'brief_only' || value === 'assisted_draft' || value === 'draft_ok')
    ) {
      return textTierWord(locale, value);
    }
    return value;
  }
  if (typeof value === 'number') return String(value);
  return JSON.stringify(value);
}

export function formatFieldValue(field: string, value: unknown, t: PageWords['t'], locale: Locale): string {
  if (value === null || value === undefined) return '—';
  if (Array.isArray(value)) {
    if (value.length === 0) return '—';
    return value.map((entry) => formatSingleValue(field, entry, t, locale)).join(', ');
  }
  return formatSingleValue(field, value, t, locale);
}

export function isSafeHttpUrl(url: string | null): url is string {
  if (url === null || !URL.canParse(url)) return false;
  const parsed = new URL(url);
  return parsed.protocol === 'https:' || parsed.protocol === 'http:';
}
