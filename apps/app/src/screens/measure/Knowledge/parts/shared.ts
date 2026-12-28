/** Shared labels, enums, and helpers for Knowledge. Chapter 18a §12.5. */
import type { DataOf } from '@superseo/screens/define';

export type KnowledgeRow = DataOf<'main', 'knowledge.list'>['items'][number];
export type KnowledgeItem = DataOf<'main', 'knowledge.get'>;
export type KnowledgeSurface = KnowledgeRow['surface'];
export type KnowledgeProductType = KnowledgeRow['product_types'][number];
export type EvidenceStrength =
  'documented' | 'measured' | 'vendor_published' | 'practitioner' | 'own_results';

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

export const productTypes = [
  'store_app',
  'browser_extension',
  'desktop_plugin',
  'open_source',
  'appliance',
  'business_platform',
] as const;

export const surfaceWords = {
  search: 'knowledge.surface.search',
  answers: 'knowledge.surface.answers',
  stores: 'knowledge.surface.stores',
  oss: 'knowledge.surface.oss',
  communities: 'knowledge.surface.communities',
  outreach: 'knowledge.surface.outreach',
  measure: 'knowledge.surface.measure',
  knowledge: 'knowledge.surface.knowledge',
} as const satisfies Record<KnowledgeSurface, string>;

export const productTypeWords = {
  store_app: 'knowledge.type.store_app',
  browser_extension: 'knowledge.type.browser_extension',
  desktop_plugin: 'knowledge.type.desktop_plugin',
  open_source: 'knowledge.type.open_source',
  appliance: 'knowledge.type.appliance',
  business_platform: 'knowledge.type.business_platform',
} as const satisfies Record<KnowledgeProductType, string>;

export const evidenceWords = {
  documented: 'knowledge.evidence.documented',
  measured: 'knowledge.evidence.measured',
  vendor_published: 'knowledge.evidence.vendor_published',
  practitioner: 'knowledge.evidence.practitioner',
  own_results: 'knowledge.evidence.own_results',
} as const satisfies Record<EvidenceStrength, string>;

export const changeHowWords = {
  added: 'knowledge.changed.how.added',
  changed: 'knowledge.changed.how.changed',
  verified: 'knowledge.changed.how.verified',
  retired: 'knowledge.changed.how.retired',
} as const;

export const changeHowChip = {
  added: 'fair',
  changed: 'watch',
  verified: 'plain',
  retired: 'foul',
} as const;

export const originWords = {
  start: 'knowledge.origin.start',
  research: 'knowledge.origin.research',
  results: 'knowledge.origin.results',
  dated: 'knowledge.origin.dated',
  admin: 'knowledge.origin.admin',
  rollback: 'knowledge.origin.rollback',
} as const;

export const stateWords = {
  live: 'knowledge.state.live',
  due: 'knowledge.state.due',
  retired: 'knowledge.state.retired',
} as const;

export const fieldWords = {
  key: 'knowledge.field.key',
  kind: 'knowledge.field.kind',
  title: 'knowledge.field.title',
  summary: 'knowledge.field.summary',
  statement: 'knowledge.field.statement',
  works_when: 'knowledge.field.works_when',
  fails_when: 'knowledge.field.fails_when',
  surface: 'knowledge.field.surface',
  product_types: 'knowledge.field.product_types',
  also_for: 'knowledge.field.also_for',
  needs: 'knowledge.field.needs',
  phase: 'knowledge.field.phase',
  route: 'knowledge.field.route',
  text_tier: 'knowledge.field.text_tier',
  mechanism: 'knowledge.field.mechanism',
  mechanism_check: 'knowledge.field.mechanism_check',
  effort_minutes: 'knowledge.field.effort_minutes',
  lead_time_days: 'knowledge.field.lead_time_days',
  gates: 'knowledge.field.gates',
  evidence_strength: 'knowledge.field.evidence_strength',
  confidence: 'knowledge.field.confidence',
  verify_every_days: 'knowledge.field.verify_every_days',
  effective_on: 'knowledge.field.effective_on',
  sources: 'knowledge.field.sources',
} as const;

export function fieldWordKey(field: string) {
  switch (field) {
    case 'key':
      return fieldWords.key;
    case 'kind':
      return fieldWords.kind;
    case 'title':
      return fieldWords.title;
    case 'summary':
      return fieldWords.summary;
    case 'statement':
      return fieldWords.statement;
    case 'works_when':
      return fieldWords.works_when;
    case 'fails_when':
      return fieldWords.fails_when;
    case 'surface':
      return fieldWords.surface;
    case 'product_types':
      return fieldWords.product_types;
    case 'also_for':
      return fieldWords.also_for;
    case 'needs':
      return fieldWords.needs;
    case 'phase':
      return fieldWords.phase;
    case 'route':
      return fieldWords.route;
    case 'text_tier':
      return fieldWords.text_tier;
    case 'mechanism':
      return fieldWords.mechanism;
    case 'mechanism_check':
      return fieldWords.mechanism_check;
    case 'effort_minutes':
      return fieldWords.effort_minutes;
    case 'lead_time_days':
      return fieldWords.lead_time_days;
    case 'gates':
      return fieldWords.gates;
    case 'evidence_strength':
      return fieldWords.evidence_strength;
    case 'confidence':
      return fieldWords.confidence;
    case 'verify_every_days':
      return fieldWords.verify_every_days;
    case 'effective_on':
      return fieldWords.effective_on;
    case 'sources':
      return fieldWords.sources;
    default:
      return null;
  }
}

export const useStateWords = {
  proposed: 'knowledge.use_state.proposed',
  accepted: 'knowledge.use_state.accepted',
  running: 'knowledge.use_state.running',
  done: 'knowledge.use_state.done',
  disputed: 'knowledge.use_state.disputed',
  withdrawn: 'knowledge.use_state.withdrawn',
  applied: 'knowledge.use_state.applied',
  waiting_review: 'knowledge.use_state.waiting_review',
  rejected: 'knowledge.use_state.rejected',
  rolled_back: 'knowledge.use_state.rolled_back',
  expired: 'knowledge.use_state.expired',
} as const;
