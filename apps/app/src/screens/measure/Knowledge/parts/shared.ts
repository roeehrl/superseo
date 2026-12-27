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
