/** The records of the inbox, the order of their groups, and the words of this screen for them. */
import type { DataOf } from '@superseo/screens/define';
import type { OutsideText } from '@superseo/screens/records';
import type { State } from '@superseo/ui';

export type Thread = DataOf<'main', 'thread.list'>['items'][number];
export type FullThread = DataOf<'main', 'thread.get'>;
export type Message = FullThread['messages'][number];
export type Kind = keyof DataOf<'main', 'thread.list'>['counts']['by_kind'];
export type ThreadState = Thread['state'];
export type Lead = DataOf<'main', 'lead.get'>;
export type Standing = DataOf<'main', 'standing.list'>['items'][number];
type Detail = NonNullable<NonNullable<Thread['reply']>['reply_detail']>;

export const kinds = [
  'interested',
  'not_now',
  'unsubscribe',
  'bounce',
  'out_of_office',
] as const satisfies Kind[];

/** What needs a person comes first, as the server sorts it. */
export const states = [
  'needs_reading',
  'needs_answer',
  'answer_waiting',
  'handled',
  'closed',
  'awaiting_reply',
] as const satisfies ThreadState[];

/** It waits for a person: to name its kind, or to say yes to its answer. */
export const isWaiting = (state: ThreadState): boolean =>
  state === 'needs_reading' || state === 'needs_answer' || state === 'answer_waiting';

export const kindLooks = {
  interested: 'fair',
  not_now: 'watch',
  unsubscribe: 'foul',
  bounce: 'foul',
  out_of_office: 'plain',
} as const satisfies Record<Kind, State>;

export const details = {
  wants_to_go_on: 'inbox.kind.wants_to_go_on',
  asks_question: 'inbox.kind.asks_question',
  names_terms: 'inbox.kind.names_terms',
  refers_someone: 'inbox.kind.refers_someone',
  already_done: 'inbox.kind.already_done',
  later: 'inbox.kind.later',
  declines: 'inbox.kind.declines',
  wrong_person: 'inbox.kind.wrong_person',
  asks_to_stop: 'inbox.kind.asks_to_stop',
  complaint: 'inbox.kind.complaint',
  hard: 'inbox.kind.hard',
  soft: 'inbox.kind.soft',
  policy_block: 'inbox.kind.policy_block',
  away: 'inbox.kind.away',
  automatic_acknowledgement: 'inbox.kind.automatic_acknowledgement',
  left_or_new_address: 'inbox.kind.left_or_new_address',
  asks_for_proof: 'inbox.kind.asks_for_proof',
} as const satisfies Record<Detail, string>;

export const threadEvents = ['thread.*', 'draft.*', 'approval.*', 'lead.*', 'sequence.*'] as const;
/** What an act on a thread changes. */
export const threadReads = [
  'thread.list',
  'thread.get',
  'draft.get',
  'lead.get',
  'suppression.list',
] as const;

/** The words of a mail, which stand beside the records as text from outside. */
export const wordsOf = (outside: readonly OutsideText[], messageId: string): OutsideText | undefined =>
  outside.find(({ source }) => source === `mail ${messageId}`);

const most = 140;
/** The first words of it on one line, for a row of a list. */
export function beginning(text: OutsideText): OutsideText {
  const line = text.text.replace(/\s+/gu, ' ').trim();
  return { ...text, text: line.length <= most ? line : `${line.slice(0, most).replace(/\s+\S*$/u, '')}…` };
}

/** At noon a day is the same day in every zone that is shown. */
export const noonOf = (day: string): string => `${day}T12:00:00Z`;

export const countWords = (text: string): number => text.match(/\S+/gu)?.length ?? 0;

/** Its answer always waits for a person. */
export const isWarned = (reply: Thread['reply']): boolean =>
  reply !== null && (reply.is_complaint || reply.is_hostile);

/** A complaint in this thread, or a hostile reply, paused it (chapter 28 section 2.4). */
export const isStoppedBy = ({ paused }: Standing, { id, messages }: FullThread): boolean =>
  paused?.trip === 'complaint' &&
  paused.record !== null &&
  (paused.record.id === id || messages.some((message) => message.id === paused.record?.id));

/** Whether a standing approval of the kind `email_answer` names this kind of answer (chapter 28 section 2.2). */
export function covers(standing: Standing, thread: Thread): boolean {
  const { scope, campaign_id, mailbox_id, product_id } = standing;
  const detail = thread.reply?.reply_detail ?? null;
  return (
    detail !== null &&
    (scope.reply_details ?? []).includes(detail) &&
    (product_id === null || product_id === thread.product_id) &&
    (mailbox_id === null || mailbox_id === thread.mailbox.id) &&
    (campaign_id === null || campaign_id === thread.campaign_id)
  );
}
