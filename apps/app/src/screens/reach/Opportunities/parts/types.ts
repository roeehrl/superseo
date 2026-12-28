/** Shared lookups and constants for Opportunities. Chapter 18a section 11.1. */
import type { DataOf } from '@superseo/screens/define';

export type OpportunityRow = DataOf<'main', 'venue.opportunity_list'>['items'][number];
export type OpportunityFull = DataOf<'main', 'venue.opportunity_get'>;
export type OpportunityKind = NonNullable<OpportunityRow['kind']>;
export type OpportunityState = OpportunityRow['state'];
export type Freshness = OpportunityRow['freshness'];
export type DismissalReason = NonNullable<OpportunityRow['dismissal']>['reason'];

/** Exact six dismissal reasons from chapter 13 section 5.1 (settled in 18a §14 row 9). */
export const dismissalReasons = [
  'not_a_fit',
  'wrong_audience',
  'place_would_not_welcome',
  'too_late',
  'already_answered',
  'not_now',
] as const satisfies readonly DismissalReason[];

export const kindWords = {
  question: 'opportunities.kind.question',
  comparison: 'opportunities.kind.comparison',
  complaint: 'opportunities.kind.complaint',
  launch_thread: 'opportunities.kind.launch_thread',
  issue: 'opportunities.kind.issue',
  reply: 'opportunities.kind.reply',
} as const satisfies Record<OpportunityKind, string>;

export const stateWords = {
  new: 'opportunities.state.new',
  queued: 'opportunities.state.queued',
  dismissed: 'opportunities.state.dismissed',
  expired: 'opportunities.state.expired',
  answered: 'opportunities.state.answered',
} as const satisfies Record<OpportunityState, string>;

export const freshnessWords = {
  fresh: 'opportunities.freshness.fresh',
  aging: 'opportunities.freshness.aging',
  stale: 'opportunities.freshness.stale',
} as const satisfies Record<Freshness, string>;

export const reasonWords = {
  not_a_fit: 'opportunities.reason.not_a_fit',
  wrong_audience: 'opportunities.reason.wrong_audience',
  place_would_not_welcome: 'opportunities.reason.place_would_not_welcome',
  too_late: 'opportunities.reason.too_late',
  already_answered: 'opportunities.reason.already_answered',
  not_now: 'opportunities.reason.not_now',
} as const satisfies Record<DismissalReason, string>;

export const healthWords = {
  healthy: 'opportunities.terms.health.healthy',
  failing: 'opportunities.terms.health.failing',
  waiting: 'opportunities.terms.health.waiting',
  paused: 'opportunities.terms.health.paused',
} as const;

export const lessonStateWords = {
  proposed: 'opportunities.lesson_state.proposed',
  applied: 'opportunities.lesson_state.applied',
  waiting_review: 'opportunities.lesson_state.waiting_review',
  rejected: 'opportunities.lesson_state.rejected',
  rolled_back: 'opportunities.lesson_state.rolled_back',
  expired: 'opportunities.lesson_state.expired',
} as const;

export const standingStateWords = {
  good: 'opportunities.standing_state.good',
  new: 'opportunities.standing_state.new',
  limited: 'opportunities.standing_state.limited',
  restricted: 'opportunities.standing_state.restricted',
  unknown: 'opportunities.standing_state.unknown',
} as const;

export const sourceStateWords = {
  healthy: 'opportunities.terms.source_state.healthy',
  degraded: 'opportunities.terms.source_state.degraded',
  lost: 'opportunities.terms.source_state.lost',
  paused: 'opportunities.terms.source_state.paused',
  needs_connection: 'opportunities.terms.source_state.needs_connection',
  needs_account: 'opportunities.terms.source_state.needs_account',
  needs_sign_in: 'opportunities.terms.source_state.needs_sign_in',
} as const;

export const resultKindWords = {
  post: 'opportunities.terms.result_kind.post',
  comment: 'opportunities.terms.result_kind.comment',
  page: 'opportunities.terms.result_kind.page',
} as const;

export function lookupOf<const MapType extends Record<string, string>>(
  map: MapType,
  key: string,
): MapType[keyof MapType] | undefined {
  return Object.hasOwn(map, key) ? map[key as keyof MapType] : undefined;
}

export const freshnessDot = {
  fresh: 'fair',
  aging: 'watch',
  stale: 'plain',
} as const satisfies Record<Freshness, 'fair' | 'watch' | 'plain'>;

const rawUuid = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const alreadyQueuedRe = /^It is queued\.\s*The task\s+[0-9a-f-]{36}\s+answers this conversation\.?$/i;

/** Removes internal task UUIDs from `cannot_queue` messages shown to people. */
export function cleanCannotQueueReason(raw: string): {
  readonly alreadyQueued: boolean;
  readonly text: string;
} {
  const trimmed = raw.trim();
  if (alreadyQueuedRe.test(trimmed)) return { alreadyQueued: true, text: '' };
  return {
    alreadyQueued: false,
    text: trimmed
      .replace(/The task\s+[0-9a-f-]{36}\s+/gi, 'A task on Today ')
      .replace(rawUuid, '')
      .replace(/\s{2,}/g, ' ')
      .trim(),
  };
}

export const stateTone = {
  new: 'plain',
  queued: 'sea',
  dismissed: 'plain',
  expired: 'watch',
  answered: 'fair',
} as const satisfies Record<OpportunityState, 'plain' | 'sea' | 'watch' | 'fair'>;
