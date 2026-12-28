/** What a listening job says of a reading that failed, and when the query is read again. Chapter 04 section 6. */
import { isConnectorError } from '@superseo/connectors';
import { UnreadableError } from '../collecting/index.ts';
import type { JobContext } from '../context.ts';
import { GiveUpError } from '../define.ts';
import { endPoll, openPoll, type Part, type Poll } from './polls.ts';

/** After these no other try can work before somebody acts: the connection says so by itself. */
const lost: ReadonlySet<string> = new Set([
  'credential_refused',
  'app_refused',
  'forbidden',
  'not_connected',
  'connection_lost',
  'paused',
  'read_only',
  'connector_off',
]);
export const isLost = (error: unknown): boolean => isConnectorError(error) && lost.has(error.kind);

/** The sentence that people read. What the platform itself broke is in the log alone. */
const plain = (error: unknown): string =>
  isConnectorError(error) || error instanceof UnreadableError || error instanceof GiveUpError
    ? error.message
    : 'The reading broke off';

/** The batch is left out, the health of the query says why, and its next reading is at the usual time. */
export async function skipBatch(
  ctx: JobContext,
  payload: { readonly org_id: string; readonly listening_query_id: string },
  part: Part,
  every: (poll: Poll) => number,
  error: unknown,
): Promise<void> {
  const poll = await openPoll(ctx, payload, part);
  if (poll === null) return;
  const next_at = new Date(ctx.clock.now().getTime() + every(poll));
  await ctx.inOrg(payload.org_id, (call) =>
    endPoll(call, poll.query.id, part, {
      next_at,
      error: plain(error),
      round: null,
      more: null,
      is_read: true,
    }),
  );
}
