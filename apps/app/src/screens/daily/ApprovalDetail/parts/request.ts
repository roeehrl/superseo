import type { DataOf } from '@superseo/screens/define';

export type Request = DataOf<'main', 'approval.get'>;

/** The operations whose answers a decision about a request changes. */
export const refresh = ['approval.get', 'approval.list', 'queue.get'] as const;

/** The colour of each state: magenta waits for the person, red was refused by the sender. */
export const stateColour = {
  pending: 'magenta',
  approved: 'fair',
  used: 'fair',
  sent_back: 'watch',
  expired: 'plain',
  cancelled: 'plain',
  void: 'foul',
} as const satisfies Record<Request['state'], 'plain' | 'fair' | 'watch' | 'foul' | 'magenta'>;

/** The middle of a day, so that it is the same day in every time zone of the reader. */
export const noonOf = (day: string): string => `${day}T12:00:00.000Z`;

/** The products in the order in which they were made, which is that of their colours. */
export const byPlace = <One extends { readonly place: number }>(products: readonly One[]): readonly One[] =>
  products.toSorted((one, other) => one.place - other.place);
