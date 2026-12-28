/** Shared types and labels for PhoneReply. Chapter 18b section 6.6. */
import type { DataOf } from '@superseo/screens/define';
import type { OutsideText } from '@superseo/screens/records';
import type { State } from '@superseo/ui';

export type FullThread = DataOf<'main', 'thread.get'>;
export type Message = FullThread['messages'][number];
export type Lead = DataOf<'main', 'lead.get'>;
export type Approval = DataOf<'main', 'approval.get'>;
export type Kind = keyof DataOf<'main', 'thread.list'>['counts']['by_kind'];
type Detail = NonNullable<NonNullable<FullThread['reply']>['reply_detail']>;

export const kinds = [
  'interested',
  'not_now',
  'unsubscribe',
  'bounce',
  'out_of_office',
] as const satisfies readonly Kind[];

export const kindLooks = {
  interested: 'fair',
  not_now: 'watch',
  unsubscribe: 'foul',
  bounce: 'foul',
  out_of_office: 'plain',
} as const satisfies Record<Kind, State>;

export const details = {
  wants_to_go_on: 'phoneReply.detail.wants_to_go_on',
  asks_question: 'phoneReply.detail.asks_question',
  names_terms: 'phoneReply.detail.names_terms',
  refers_someone: 'phoneReply.detail.refers_someone',
  already_done: 'phoneReply.detail.already_done',
  later: 'phoneReply.detail.later',
  declines: 'phoneReply.detail.declines',
  wrong_person: 'phoneReply.detail.wrong_person',
  asks_to_stop: 'phoneReply.detail.asks_to_stop',
  complaint: 'phoneReply.detail.complaint',
  hard: 'phoneReply.detail.hard',
  soft: 'phoneReply.detail.soft',
  policy_block: 'phoneReply.detail.policy_block',
  away: 'phoneReply.detail.away',
  automatic_acknowledgement: 'phoneReply.detail.automatic_acknowledgement',
  left_or_new_address: 'phoneReply.detail.left_or_new_address',
  asks_for_proof: 'phoneReply.detail.asks_for_proof',
} as const satisfies Record<Detail, string>;

export const stageOptions = [
  'found',
  'qualified',
  'in_sequence',
  'replied',
  'in_conversation',
  'won',
  'closed',
] as const satisfies readonly Lead['stage'][];

export const closedReasons = [
  'no_reply',
  'declined',
  'wrong_person',
  'no_decision',
  'does_not_fit',
  'lost',
] as const;

export const closedReasonLabels = {
  no_reply: 'phoneReply.closed.no_reply',
  declined: 'phoneReply.closed.declined',
  wrong_person: 'phoneReply.closed.wrong_person',
  no_decision: 'phoneReply.closed.no_decision',
  does_not_fit: 'phoneReply.closed.does_not_fit',
  lost: 'phoneReply.closed.lost',
} as const satisfies Record<(typeof closedReasons)[number], string>;

export const replyEvents = ['thread.*', 'draft.*', 'approval.*', 'lead.*'] as const;
export const replyReads = ['thread.get', 'lead.get', 'approval.get'] as const;

export const wordsOf = (outside: readonly OutsideText[], messageId: string): OutsideText | undefined =>
  outside.find(({ source }) => source === `mail ${messageId}`);

export const countWords = (text: string): number => text.match(/\S+/gu)?.length ?? 0;

export const isWarned = (reply: FullThread['reply']): boolean =>
  reply !== null && (reply.is_complaint || reply.is_hostile);
