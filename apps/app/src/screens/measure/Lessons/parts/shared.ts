/** Shared labels and enums for Lessons. Chapter 18a §12.6, §14 rows 14, 21, and 39. */
import type { DataOf } from '@superseo/screens/define';

export type LessonRow = DataOf<'main', 'lesson.list'>['items'][number];
export type LessonScope = LessonRow['scope'];
export type LessonState = LessonRow['state'];

export const lessonScopes = ['product', 'organization', 'platform'] as const;
export const lessonStates = [
  'proposed',
  'applied',
  'waiting_review',
  'rejected',
  'rolled_back',
  'expired',
] as const;

export const scopeWords = {
  product: 'lessons.scope.product',
  organization: 'lessons.scope.organization',
  platform: 'lessons.scope.platform',
} as const satisfies Record<LessonScope, string>;

export const stateWords = {
  proposed: 'lessons.state.proposed',
  applied: 'lessons.state.applied',
  waiting_review: 'lessons.state.waiting_review',
  rejected: 'lessons.state.rejected',
  rolled_back: 'lessons.state.rolled_back',
  expired: 'lessons.state.expired',
} as const satisfies Record<LessonState, string>;

export const stateChip = {
  proposed: 'magenta',
  applied: 'fair',
  waiting_review: 'watch',
  rejected: 'plain',
  rolled_back: 'foul',
  expired: 'plain',
} as const satisfies Record<LessonState, 'magenta' | 'fair' | 'watch' | 'plain' | 'foul'>;

export const evidenceKindWords = {
  insight: 'lessons.evidence_kind.insight',
  check: 'lessons.evidence_kind.check',
  reading: 'lessons.evidence_kind.reading',
  revision: 'lessons.evidence_kind.revision',
  plan_item: 'lessons.evidence_kind.plan_item',
  draft: 'lessons.evidence_kind.draft',
  send_back: 'lessons.evidence_kind.send_back',
  veto: 'lessons.evidence_kind.veto',
  placement: 'lessons.evidence_kind.placement',
  opportunity: 'lessons.evidence_kind.opportunity',
  store_review: 'lessons.evidence_kind.store_review',
} as const;

export const evidenceKinds = [
  'insight',
  'check',
  'reading',
  'revision',
  'plan_item',
  'draft',
  'send_back',
  'veto',
  'placement',
  'opportunity',
  'store_review',
] as const;

export const agentTypeWords = {
  orchestrator: 'lessons.agent_type.orchestrator',
  supervisor: 'lessons.agent_type.supervisor',
  learner: 'lessons.agent_type.learner',
  researcher: 'lessons.agent_type.researcher',
  auditor: 'lessons.agent_type.auditor',
  planner: 'lessons.agent_type.planner',
  listener: 'lessons.agent_type.listener',
  drafter: 'lessons.agent_type.drafter',
  reviewer: 'lessons.agent_type.reviewer',
  outreach: 'lessons.agent_type.outreach',
  sorter: 'lessons.agent_type.sorter',
  analyst: 'lessons.agent_type.analyst',
  operator: 'lessons.agent_type.operator',
  custom: 'lessons.agent_type.custom',
} as const;

export const runStateWords = {
  queued: 'lessons.run_state.queued',
  running: 'lessons.run_state.running',
  waiting: 'lessons.run_state.waiting',
  done: 'lessons.run_state.done',
  failed: 'lessons.run_state.failed',
  stopped_budget: 'lessons.run_state.stopped_budget',
  stopped: 'lessons.run_state.stopped',
} as const;

export const ownLayers = ['organization', 'product', 'campaign', 'role'] as const;
export type OwnLayer = (typeof ownLayers)[number];

export const ownLayerWords = {
  organization: 'lessons.propose.layer.organization',
  product: 'lessons.propose.layer.product',
  campaign: 'lessons.propose.layer.campaign',
  role: 'lessons.propose.layer.role',
} as const satisfies Record<OwnLayer, string>;

export const changeActions = ['add', 'rewrite', 'retire'] as const;
export type ChangeAction = (typeof changeActions)[number];

export const changeActionWords = {
  add: 'lessons.propose.change_do.add',
  rewrite: 'lessons.propose.change_do.rewrite',
  retire: 'lessons.propose.change_do.retire',
} as const satisfies Record<ChangeAction, string>;

export const platformDecisionWords = {
  applied: 'lessons.shared.decision.applied',
  rejected: 'lessons.shared.decision.rejected',
  rolled_back: 'lessons.shared.decision.rolled_back',
} as const;

export const directionWords = {
  helped: 'lessons.shared.direction.helped',
  hurt: 'lessons.shared.direction.hurt',
  no_effect: 'lessons.shared.direction.no_effect',
} as const;

export const evidenceClassWords = {
  fact: 'lessons.shared.evidence_class.fact',
  measured: 'lessons.shared.evidence_class.measured',
  likely: 'lessons.shared.evidence_class.likely',
} as const;

export const sizeBandWords = {
  under_10: 'lessons.shared.size.under_10',
  '10_to_99': 'lessons.shared.size.10_to_99',
  '100_to_999': 'lessons.shared.size.100_to_999',
  '1000_or_more': 'lessons.shared.size.1000_or_more',
} as const;

export const heldForWords = {
  one: 'lessons.shared.held_for.one',
  two: 'lessons.shared.held_for.two',
  three_or_more: 'lessons.shared.held_for.three_or_more',
} as const;

export const relatesSaysWords = {
  supports: 'lessons.shared.relates_says.supports',
  contradicts: 'lessons.shared.relates_says.contradicts',
} as const;

export const sharedProductTypeWords = {
  store_app: 'lessons.shared.product_type.store_app',
  browser_extension: 'lessons.shared.product_type.browser_extension',
  desktop_plugin: 'lessons.shared.product_type.desktop_plugin',
  open_source: 'lessons.shared.product_type.open_source',
  appliance: 'lessons.shared.product_type.appliance',
  business_platform: 'lessons.shared.product_type.business_platform',
} as const;
