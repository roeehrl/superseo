import type { DataOf } from '@superseo/screens/define';

export type Listed = DataOf<'main', 'approval.list'>['items'][number];
export type Summary = NonNullable<DataOf<'main', 'approval.list'>['summary']>;
export type State = 'pending' | 'approved' | 'sent_back' | 'expired';

/** The states of a request under each tab. What was withdrawn or not sent stands with what expired. */
export const statesOf = {
  pending: ['pending'],
  approved: ['approved', 'used'],
  sent_back: ['sent_back'],
  expired: ['expired', 'cancelled', 'void'],
} as const satisfies Record<State, readonly Listed['state'][]>;

/** The operations whose answers a decision changes. */
export const refresh = ['approval.list', 'approval.get', 'queue.calendar', 'draft.list'] as const;
