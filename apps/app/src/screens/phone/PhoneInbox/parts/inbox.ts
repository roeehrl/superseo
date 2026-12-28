/** Shared types and helpers for PhoneInbox. Chapter 18b section 6.5. */
import type { DataOf } from '@superseo/screens/define';
import type { OutsideText } from '@superseo/screens/records';
import type { State } from '@superseo/ui';

export type Thread = DataOf<'main', 'thread.list'>['items'][number];
export type FullThread = DataOf<'main', 'thread.get'>;
export type Mailbox = DataOf<'main', 'outreach.mailbox_list'>['items'][number];
export type Kind = keyof DataOf<'main', 'thread.list'>['counts']['by_kind'];
export type PlacementReply = DataOf<'main', 'placement.reply_list'>['items'][number];

export const kinds = [
  'interested',
  'not_now',
  'out_of_office',
  'unsubscribe',
  'bounce',
] as const satisfies readonly Kind[];

export const kindLooks = {
  interested: 'fair',
  not_now: 'watch',
  unsubscribe: 'foul',
  bounce: 'foul',
  out_of_office: 'plain',
} as const satisfies Record<Kind, State>;

export const groupNotes = {
  interested: 'phoneInbox.group.interested_note',
  not_now: 'phoneInbox.group.not_now_note',
  out_of_office: 'phoneInbox.group.out_of_office_note',
  unsubscribe: 'phoneInbox.group.unsubscribe_note',
  bounce: 'phoneInbox.group.bounce_note',
} as const satisfies Record<Kind, string>;

export const threadEvents = [
  'thread.*',
  'draft.*',
  'approval.*',
  'lead.*',
  'sequence.*',
  'mailbox.*',
] as const;
export const threadReads = ['thread.list', 'thread.get'] as const;

export const isWaiting = (state: Thread['state']): boolean =>
  state === 'needs_reading' || state === 'needs_answer' || state === 'answer_waiting';

export const wordsOf = (outside: readonly OutsideText[], messageId: string): OutsideText | undefined =>
  outside.find(({ source }) => source === `mail ${messageId}`);

const most = 140;
export function beginning(text: OutsideText): OutsideText {
  const line = text.text.replace(/\s+/gu, ' ').trim();
  return { ...text, text: line.length <= most ? line : `${line.slice(0, most).replace(/\s+\S*$/u, '')}…` };
}
