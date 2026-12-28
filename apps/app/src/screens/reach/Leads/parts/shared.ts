/** Shared types and lookup word tables for Leads. Chapter 18a section 11.3, chapter 21 section 10. */
import type { DataOf } from '@superseo/screens/define';

export type Lead = DataOf<'main', 'lead.list'>['items'][number];
export type LeadCounts = DataOf<'main', 'lead.list'>['counts'];
export type LeadStage = Lead['stage'];
export type LeadKind = Lead['kind'];
export type LeadSource = Lead['source']['kind'];
export type LeadClosedReason = NonNullable<Lead['closed']>['reason'];
export type Audience = DataOf<'main', 'audience.get'>;
export type StandingItem = DataOf<'main', 'standing.list'>['items'][number];
export type SuppressionCounts = DataOf<'main', 'suppression.list'>['counts'];
export type SuppressionSource = keyof SuppressionCounts['by_source'];
export type RunRow = DataOf<'main', 'run.list'>['items'][number];

/** Exact order from chapter 21 section 10 (18a §14 row 5). */
export const stages = [
  'found',
  'qualified',
  'in_sequence',
  'replied',
  'in_conversation',
  'won',
  'closed',
] as const satisfies readonly LeadStage[];

export const stageWords = {
  found: 'leads.stages.found',
  qualified: 'leads.stages.qualified',
  in_sequence: 'leads.stages.in_sequence',
  replied: 'leads.stages.replied',
  in_conversation: 'leads.stages.in_conversation',
  won: 'leads.stages.won',
  closed: 'leads.stages.closed',
} as const satisfies Record<LeadStage, string>;

export const stageSubWords = {
  found: 'leads.stages.found_sub',
  qualified: 'leads.stages.qualified_sub',
  in_sequence: 'leads.stages.in_sequence_sub',
  replied: 'leads.stages.replied_sub',
  in_conversation: 'leads.stages.in_conversation_sub',
  won: 'leads.stages.won_sub',
  closed: 'leads.stages.closed_sub',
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

export const kinds = [
  'buyer',
  'partner',
  'editor',
  'creator',
  'reviewer',
  'curator',
  'maintainer',
  'contributor',
] as const satisfies readonly LeadKind[];

export const kindWords = {
  buyer: 'leads.kind.buyer',
  partner: 'leads.kind.partner',
  editor: 'leads.kind.editor',
  creator: 'leads.kind.creator',
  reviewer: 'leads.kind.reviewer',
  curator: 'leads.kind.curator',
  maintainer: 'leads.kind.maintainer',
  contributor: 'leads.kind.contributor',
} as const satisfies Record<LeadKind, string>;

export const closedReasons = [
  'no_reply',
  'declined',
  'wrong_person',
  'no_decision',
  'does_not_fit',
  'lost',
] as const satisfies readonly LeadClosedReason[];

export const closedReasonWords = {
  no_reply: 'leads.close.reason.no_reply',
  declined: 'leads.close.reason.declined',
  wrong_person: 'leads.close.reason.wrong_person',
  no_decision: 'leads.close.reason.no_decision',
  does_not_fit: 'leads.close.reason.does_not_fit',
  lost: 'leads.close.reason.lost',
} as const satisfies Record<LeadClosedReason, string>;

export const emailCheckWords = {
  unchecked: 'leads.table.email.unchecked',
  ok: 'leads.table.email.ok',
  risky: 'leads.table.email.risky',
  bad: 'leads.table.email.bad',
} as const satisfies Record<'unchecked' | 'ok' | 'risky' | 'bad', string>;

export const sourceWords = {
  found: 'leads.how.source.found',
  person: 'leads.how.source.person',
  import: 'leads.how.source.import',
  conversation: 'leads.how.source.conversation',
  referred: 'leads.how.source.referred',
} as const satisfies Record<LeadSource, string>;

export const suppressionSourceWords = {
  person: 'leads.dnc.source.person',
  hard_bounce: 'leads.dnc.source.hard_bounce',
  opt_out_link: 'leads.dnc.source.opt_out_link',
  reply: 'leads.dnc.source.reply',
  complaint: 'leads.dnc.source.complaint',
  address_changed: 'leads.dnc.source.address_changed',
} as const satisfies Record<SuppressionSource, string>;

export const runStateWords = {
  queued: 'leads.outreach.state.queued',
  running: 'leads.outreach.state.running',
  waiting: 'leads.outreach.state.waiting',
  done: 'leads.outreach.state.done',
  failed: 'leads.outreach.state.failed',
  stopped: 'leads.outreach.state.stopped',
  stopped_budget: 'leads.outreach.state.stopped_budget',
} as const satisfies Record<RunRow['state'], string>;
