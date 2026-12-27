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
