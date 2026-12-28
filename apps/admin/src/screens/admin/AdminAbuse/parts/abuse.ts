/** What the parts of this screen share about an organization's sending. */
import type { DataOf } from '@superseo/screens/define';
import { toCsv } from '@superseo/screens/records';
import type { State } from '@superseo/ui';

export type HealthList = DataOf<'admin', 'abuse.list'>;
/** What the list answers beside its rows. */
export type Everyone = Omit<HealthList, 'items' | 'next_cursor'>;
export type Health = HealthList['items'][number];
export type Detail = DataOf<'admin', 'abuse.get'>;
export type Mailbox = Detail['mailbox_list'][number];
export type Flag = Health['flags'][number];
export type Levels = HealthList['levels'];
export type LineState = Mailbox['against'][number];
export type NoticeList = DataOf<'admin', 'abuse.notice_list'>;

export type RangeKey = '7d' | '28d' | '90d';
export const daysOf = { '7d': 7, '28d': 28, '90d': 90 } as const satisfies Record<RangeKey, number>;

export const flagWords = {
  bounces: 'adminAbuse.kind.bounces',
  complaints: 'adminAbuse.kind.complaints',
  outbound_volume: 'adminAbuse.kind.outbound_volume',
  mailboxes_paused: 'adminAbuse.kind.mailboxes_paused',
} as const satisfies Record<Flag['kind'], string>;

export const lineWords = {
  hard_bounces_day: 'adminAbuse.against.hard_bounces_day',
  hard_bounces_days: 'adminAbuse.against.hard_bounces_days',
  hard_bounce_rate: 'adminAbuse.against.hard_bounce_rate',
  policy_blocks_day: 'adminAbuse.against.policy_blocks_day',
  complaints_days: 'adminAbuse.against.complaints_days',
  google_spam_rate: 'adminAbuse.against.google_spam_rate',
} as const satisfies Record<LineState['key'], string>;

export const lineStateWords = {
  under: 'adminAbuse.line_state.under',
  warning: 'adminAbuse.line_state.warning',
  passed: 'adminAbuse.line_state.passed',
} as const satisfies Record<LineState['state'], string>;
export const lineColours = { under: 'plain', warning: 'watch', passed: 'foul' } as const satisfies Record<
  LineState['state'],
  State
>;

/** What an act on an organization's sending makes old. The platform has no event for a flag or for its lines. */
export const healthReadings = ['abuse.list', 'abuse.get'] as const;
/** A mailbox that stops or goes on, and a pause of sending, are told by the stream. */
export const healthEvents = ['mailbox.*', 'pause.*'] as const;

/** Between two things of a line. */
export const dot = ' · ';

export const isBlank = (text: string | undefined): boolean => (text ?? '').trim() === '';

/** What was counted each day, for a spreadsheet: numbers by day, and never a label of a mailbox or an address. */
export function csvOf({ by_day }: Pick<Detail, 'by_day'>): string {
  const ways = ['email', 'api', 'pull_request', 'browser', 'by_hand'] as const;
  return toCsv(
    [
      ['day', 'sent', 'hard_bounces', 'complaints', ...ways],
      ...by_day.map(({ day, sent, hard_bounces, complaints, outbound }) => [
        day,
        sent,
        hard_bounces,
        complaints,
        ...ways.map((way) => outbound[way]),
      ]),
    ],
    { lineEnding: '\r\n' },
  );
}
