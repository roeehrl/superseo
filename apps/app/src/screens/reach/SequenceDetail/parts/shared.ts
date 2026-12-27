/** Shared types and word tables for SequenceDetail. Chapter 18a section 11.6. */
import type { DataOf } from '@superseo/screens/define';
import type { State } from '@superseo/ui/theme';

export type SequenceDetailData = DataOf<'main', 'outreach.sequence_get'>;
export type SequencePreviewData = DataOf<'main', 'outreach.sequence_preview'>;
export type SequenceApprovalData = DataOf<'main', 'approval.get'>;
export type SequenceStandingData = DataOf<'main', 'standing.get'>;
export type SequencePerson = SequenceDetailData['people_in_it'][number];
export type SequenceStep = SequenceDetailData['step_texts'][number];
export type SequenceThread = DataOf<'main', 'thread.list'>['items'][number];
export type HeldReason = NonNullable<SequencePerson['held']>['reason'];
export type StoppedReason = NonNullable<SequencePerson['stopped_reason']>;
export type OutcomeType = SequenceDetailData['results']['outcomes'][number]['type'];
export type LinesCheckState = NonNullable<SequencePreviewData['lines_check']>['state'];
export type LeadKind = SequenceDetailData['lead_kind'];

type Key = Parameters<ReturnType<typeof import('@superseo/screens/define').useWords>['t']>[0];

export const sequenceStateTone = {
  draft: 'plain',
  waiting_for_approval: 'magenta',
  running: 'fair',
  paused_itself: 'watch',
  paused: 'plain',
  finished: 'plain',
  stopped: 'plain',
} as const satisfies Record<SequenceDetailData['state'], State>;

export const enrollmentStateTone = {
  scheduled: 'sea',
  waiting: 'plain',
  held: 'watch',
  replied: 'fair',
  stopped: 'foul',
  done: 'plain',
} as const satisfies Record<SequencePerson['state'], State>;

export const heldReasonWords = {
  out_of_office: 'sequenceDetail.people.held_reason.out_of_office',
  mailbox_stopped: 'sequenceDetail.people.held_reason.mailbox_stopped',
  sequence_stopped_itself: 'sequenceDetail.people.held_reason.sequence_stopped_itself',
  fact_removed: 'sequenceDetail.people.held_reason.fact_removed',
  outbound_stopped: 'sequenceDetail.people.held_reason.outbound_stopped',
} as const satisfies Record<
  NonNullable<HeldReason>,
  Parameters<ReturnType<typeof import('@superseo/screens/define').useWords>['t']>[0]
>;

export const stoppedReasonWords = {
  bounce: 'sequenceDetail.people.stopped_reason.bounce',
  unsubscribe: 'sequenceDetail.people.stopped_reason.unsubscribe',
  colleague_replied: 'sequenceDetail.people.stopped_reason.colleague_replied',
  answered_by_hand: 'sequenceDetail.people.stopped_reason.answered_by_hand',
  removed: 'sequenceDetail.people.stopped_reason.removed',
  stage_set: 'sequenceDetail.people.stopped_reason.stage_set',
  suppressed: 'sequenceDetail.people.stopped_reason.suppressed',
  sequence_stopped: 'sequenceDetail.people.stopped_reason.sequence_stopped',
  not_after: 'sequenceDetail.people.stopped_reason.not_after',
} as const satisfies Record<
  StoppedReason,
  Parameters<ReturnType<typeof import('@superseo/screens/define').useWords>['t']>[0]
>;

export const outcomeWords = {
  demo_booked: 'sequenceDetail.results.outcome_demo_booked',
  trial_started: 'sequenceDetail.results.outcome_trial_started',
  customer: 'sequenceDetail.results.outcome_customer',
  coverage_published: 'sequenceDetail.results.outcome_coverage_published',
  review_published: 'sequenceDetail.results.outcome_review_published',
  video_published: 'sequenceDetail.results.outcome_video_published',
  listing_placed: 'sequenceDetail.results.outcome_listing_placed',
  sponsorship_booked: 'sequenceDetail.results.outcome_sponsorship_booked',
  partner_active: 'sequenceDetail.results.outcome_partner_active',
} as const satisfies Record<OutcomeType, Key>;

export const leadKindWords = {
  buyer: 'sequenceDetail.lead_kind.buyer',
  partner: 'sequenceDetail.lead_kind.partner',
  editor: 'sequenceDetail.lead_kind.editor',
  creator: 'sequenceDetail.lead_kind.creator',
  reviewer: 'sequenceDetail.lead_kind.reviewer',
  curator: 'sequenceDetail.lead_kind.curator',
} as const satisfies Record<LeadKind, Key>;

export const checkStateWords = {
  pass: 'sequenceDetail.guards.check_state.pass',
  warn: 'sequenceDetail.guards.check_state.warn',
  fail: 'sequenceDetail.guards.check_state.fail',
  not_run: 'sequenceDetail.guards.check_state.not_run',
} as const satisfies Record<LinesCheckState, Key>;

export const weekdayNumbers = [1, 2, 3, 4, 5, 6, 7] as const;

export const weekdayWords = {
  1: 'sequenceDetail.edit.day.1',
  2: 'sequenceDetail.edit.day.2',
  3: 'sequenceDetail.edit.day.3',
  4: 'sequenceDetail.edit.day.4',
  5: 'sequenceDetail.edit.day.5',
  6: 'sequenceDetail.edit.day.6',
  7: 'sequenceDetail.edit.day.7',
} as const satisfies Record<(typeof weekdayNumbers)[number], Key>;
