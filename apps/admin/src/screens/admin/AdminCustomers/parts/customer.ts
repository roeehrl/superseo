/** What the parts of this screen share about an organization. */
import type { DataOf } from '@superseo/screens/define';
import type { State } from '@superseo/ui';

export type CustomerList = DataOf<'admin', 'customer.list'>;
export type Customer = CustomerList['items'][number];
export type Detail = DataOf<'admin', 'customer.get'>;
export type Ceiling = DataOf<'admin', 'level.get'>;
export type Subject = Ceiling['subjects'][number];
export type Level = Ceiling['level'];
export type Plan = DataOf<'admin', 'plan.list'>['plans'][number];
export type Limit = Detail['limits']['limits'][number];
export type SwitchState = DataOf<'admin', 'switch.list'>['switches'][number];
export type Change = DataOf<'admin', 'audit.list'>['items'][number];
export type Request = DataOf<'admin', 'approval.list'>['items'][number];
export type RequestDetail = DataOf<'admin', 'approval.get'>;

export const levels = ['outcomes', 'summaries', 'read', 'full'] as const satisfies readonly Level[];

export const stateWords = {
  active: 'adminCustomers.state.active',
  suspended: 'adminCustomers.state.suspended',
} as const satisfies Record<Customer['state'], string>;
export const stateColours = { active: 'fair', suspended: 'foul' } as const satisfies Record<
  Customer['state'],
  State
>;

export const signWords = {
  suspended: 'adminCustomers.sign.suspended',
  sending_stopped: 'adminCustomers.sign.sending_stopped',
  abuse_flags: 'adminCustomers.sign.abuse_flags',
  mailboxes_paused_themselves: 'adminCustomers.sign.mailboxes_paused_themselves',
  connections_failing: 'adminCustomers.sign.connections_failing',
  runners_offline: 'adminCustomers.sign.runners_offline',
  standing_approvals_paused: 'adminCustomers.sign.standing_approvals_paused',
} as const satisfies Record<Customer['health']['signs'][number]['sign'], string>;

/** The readings of one organization that an act on it makes old. The platform has no event for any of them. */
export const orgReadings = ['customer.get', 'customer.list', 'audit.list'] as const;

/** Between two things of a line. */
export const dot = ' · ';

export const isBlank = (text: string | undefined): boolean => (text ?? '').trim() === '';
