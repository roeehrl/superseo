/** What the parts of a request on the phone share. The reading of its payload is that of `ApprovalDetail`. */
import type { DataOf } from '@superseo/screens/define';

export { noonOf, stateColour } from '../../../daily/ApprovalDetail/parts/request.ts';

export type Request = DataOf<'main', 'approval.get'>;

/** The operations whose answers a decision about a request changes. */
export const refresh = ['approval.get', 'approval.list', 'queue.get'] as const;

export const separator = ' · ';
