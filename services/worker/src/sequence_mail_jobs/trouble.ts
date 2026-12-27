/** What Gmail says to a send that it did not take, and how long each waits. Chapter 14 sections 4.4 and 17. */
import { ConnectorError, isConnectorError } from '@superseo/connectors';
import { isSendingLimit } from './health.ts';

export const minute = 60_000;
export const hour = 60 * minute;
export const day = 24 * hour;
/** How long something that is no fault of the mail holds it before it is looked at again. */
export const heldFor = 10 * minute;
/** After a refusal that passes, or a mail that came back for now, it is tried three times in 72 hours, each time later. */
export const triesAgain = [hour, 8 * hour, 24 * hour] as const;

/** What Gmail said to the send, for the records after the mark of the approval was taken off. */
export interface Trouble {
  readonly is: 'access' | 'limit' | 'policy' | 'passes' | 'spent';
  readonly error: ConnectorError;
}

const lostAccess = ['credential_refused', 'connection_lost', 'not_connected'];

export function troubleOf(error: unknown): Trouble | null {
  if (!isConnectorError(error)) return null;
  if (isSendingLimit(error)) return { is: 'limit', error };
  if (lostAccess.includes(error.kind)) return { is: 'access', error };
  if (error.kind === 'forbidden' || error.kind === 'read_only') return { is: 'policy', error };
  if (error.kind === 'unavailable' || error.kind === 'timeout') return { is: 'passes', error };
  return null;
}

export const spent = (): Trouble => ({
  is: 'spent',
  error: new ConnectorError('unavailable', 'Gmail did not take it in three more tries', {
    provider: 'gmail',
  }),
});
