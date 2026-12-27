/** Shared types and lookup word tables for LeadDetail. Chapter 18a section 11.4. */
import type { DataOf } from '@superseo/screens/define';

export type LeadFull = DataOf<'main', 'lead.get'>;
export type LeadPerson = LeadFull['people'][number];
export type LeadFact = LeadFull['facts'][number];
export type LeadStage = LeadFull['stage'];
export type LeadEvent = LeadFull['events'][number];
export type LeadClosedReason = NonNullable<LeadFull['closed']>['reason'];
export type LeadOutcomeType = NonNullable<LeadEvent['outcome']>['type'];
export type ReferencePermission = LeadFull['reference_permission']['given'];
export type MailThreadFull = DataOf<'main', 'thread.get'>;
export type ReplyKind = NonNullable<MailThreadFull['messages'][number]['reply_kind']>;

export const stages = [
  'found',
  'qualified',
  'in_sequence',
  'replied',
  'in_conversation',
  'won',
  'closed',
] as const satisfies readonly LeadStage[];

export const wayStages = [
  'found',
  'qualified',
  'in_sequence',
  'replied',
  'in_conversation',
  'won',
] as const satisfies readonly Exclude<LeadStage, 'closed'>[];

export const stageWords = {
  found: 'leadDetail.stage.found',
  qualified: 'leadDetail.stage.qualified',
  in_sequence: 'leadDetail.stage.in_sequence',
  replied: 'leadDetail.stage.replied',
  in_conversation: 'leadDetail.stage.in_conversation',
  won: 'leadDetail.stage.won',
  closed: 'leadDetail.stage.closed',
} as const satisfies Record<LeadStage, string>;

export const stageTones = {
  found: 'plain',
  qualified: 'plain',
  in_sequence: 'sea',
  replied: 'watch',
  in_conversation: 'magenta',
  won: 'fair',
  closed: 'plain',
} as const satisfies Record<LeadStage, 'plain' | 'sea' | 'watch' | 'magenta' | 'fair'>;

export const kindWords = {
  buyer: 'leadDetail.kind.buyer',
  partner: 'leadDetail.kind.partner',
  editor: 'leadDetail.kind.editor',
  creator: 'leadDetail.kind.creator',
  reviewer: 'leadDetail.kind.reviewer',
  curator: 'leadDetail.kind.curator',
  maintainer: 'leadDetail.kind.maintainer',
  contributor: 'leadDetail.kind.contributor',
} as const satisfies Record<LeadFull['kind'], string>;

export const replyWords = {
  interested: 'leadDetail.reply.interested',
  not_now: 'leadDetail.reply.not_now',
  unsubscribe: 'leadDetail.reply.unsubscribe',
  bounce: 'leadDetail.reply.bounce',
  out_of_office: 'leadDetail.reply.out_of_office',
} as const satisfies Record<ReplyKind, string>;

export const factUseWords = {
  trait: 'leadDetail.facts.use.trait',
  disqualifier: 'leadDetail.facts.use.disqualifier',
  signal: 'leadDetail.facts.use.signal',
  observation: 'leadDetail.facts.use.observation',
} as const satisfies Record<LeadFact['used_for'], string>;

export const factResultWords = {
  met: 'leadDetail.facts.result.met',
  not_met: 'leadDetail.facts.result.not_met',
  unknown: 'leadDetail.facts.result.unknown',
} as const satisfies Record<NonNullable<LeadFact['result']>, string>;

export const emailCheckWords = {
  unchecked: 'leadDetail.people.email_check.unchecked',
  ok: 'leadDetail.people.email_check.ok',
  risky: 'leadDetail.people.email_check.risky',
  bad: 'leadDetail.people.email_check.bad',
} as const satisfies Record<LeadPerson['email_check'], string>;

export const outcomeTypes = [
  'demo_booked',
  'trial_started',
  'customer',
  'coverage_published',
  'review_published',
  'video_published',
  'listing_placed',
  'sponsorship_booked',
  'partner_active',
] as const satisfies readonly LeadOutcomeType[];

export const outcomeWords = {
  demo_booked: 'leadDetail.actions.outcome.demo_booked',
  trial_started: 'leadDetail.actions.outcome.trial_started',
  customer: 'leadDetail.actions.outcome.customer',
  coverage_published: 'leadDetail.actions.outcome.coverage_published',
  review_published: 'leadDetail.actions.outcome.review_published',
  video_published: 'leadDetail.actions.outcome.video_published',
  listing_placed: 'leadDetail.actions.outcome.listing_placed',
  sponsorship_booked: 'leadDetail.actions.outcome.sponsorship_booked',
  partner_active: 'leadDetail.actions.outcome.partner_active',
} as const satisfies Record<LeadOutcomeType, string>;

export const closedReasons = [
  'no_reply',
  'declined',
  'wrong_person',
  'no_decision',
  'does_not_fit',
  'lost',
] as const satisfies readonly LeadClosedReason[];

export const closedReasonWords = {
  no_reply: 'leadDetail.reason.no_reply',
  declined: 'leadDetail.reason.declined',
  wrong_person: 'leadDetail.reason.wrong_person',
  no_decision: 'leadDetail.reason.no_decision',
  does_not_fit: 'leadDetail.reason.does_not_fit',
  lost: 'leadDetail.reason.lost',
} as const satisfies Record<LeadClosedReason, string>;

export const referenceOptions = [
  'none',
  'named_in_mail',
  'logo',
  'case_study',
] as const satisfies readonly ReferencePermission[];

export const referenceWords = {
  none: 'leadDetail.org.ref.none',
  named_in_mail: 'leadDetail.org.ref.named_in_mail',
  logo: 'leadDetail.org.ref.logo',
  case_study: 'leadDetail.org.ref.case_study',
} as const satisfies Record<ReferencePermission, string>;

export const eventWords = {
  found: 'leadDetail.timeline.event.found',
  qualified: 'leadDetail.timeline.event.qualified',
  list_reviewed: 'leadDetail.timeline.event.list_reviewed',
  message_sent: 'leadDetail.timeline.event.message_sent',
  reply_received: 'leadDetail.timeline.event.reply_received',
  stage_changed: 'leadDetail.timeline.event.stage_changed',
  outcome_recorded: 'leadDetail.timeline.event.outcome_recorded',
  note: 'leadDetail.timeline.event.note',
  suppressed: 'leadDetail.timeline.event.suppressed',
  unsuppressed: 'leadDetail.timeline.event.unsuppressed',
  snoozed: 'leadDetail.timeline.event.snoozed',
  woke: 'leadDetail.timeline.event.woke',
  closed: 'leadDetail.timeline.event.closed',
  reopened: 'leadDetail.timeline.event.reopened',
  merged: 'leadDetail.timeline.event.merged',
} as const satisfies Record<LeadEvent['kind'], string>;
