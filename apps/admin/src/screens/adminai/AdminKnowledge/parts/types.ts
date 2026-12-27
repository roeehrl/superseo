/** Shared types and word maps for AdminKnowledge. Chapter 18b section 5.12. */
import type { DataOf } from '@superseo/screens/define';

export type ReviewList = DataOf<'admin', 'review.list'>;
export type ProposalRow = ReviewList['items'][number];
export type ProposalDetail = DataOf<'admin', 'review.get'>;
export type KnowledgeList = DataOf<'admin', 'knowledge.list'>;
export type KnowledgeRow = KnowledgeList['items'][number];
export type KnowledgeItem = DataOf<'admin', 'knowledge.get'>;
export type KnowledgeHistory = DataOf<'admin', 'knowledge.history'>;
export type ProductType = KnowledgeRow['product_types'][number];
export type KnowledgeSurface = KnowledgeRow['surface'];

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
} as const;

export const confidenceWords = {
  high: 'adminKnowledge.confidence.high',
  medium: 'adminKnowledge.confidence.medium',
  low: 'adminKnowledge.confidence.low',
} as const;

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

export function formatUnknown(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}
