/** The devices of the caller. Chapter 18b sections 3.6 and 6.8. They belong to the person, in every organization. */
import type { Devices } from '@superseo/db';
import type { Selectable } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { ownMembership } from './reader.ts';

export type Device = Selectable<Devices>;

/** The person of the caller. */
export function ownIdentity(ctx: ReadContext): string {
  ownMembership(ctx);
  const id = ctx.who.identity_id;
  if (id === null) throw new Error('A membership has no person');
  return id;
}

/** The first-party session of the call. An agent calls from no device of the person. */
export const ownSession = (ctx: ReadContext): string | null =>
  ctx.caller.kind === 'person' ? ctx.caller.sessionId : null;

/** Without the push address and the keys, which nobody reads again. */
export async function showDevices(ctx: ReadContext, rows: readonly Device[]) {
  const sessionId = ownSession(ctx);
  const session =
    sessionId === null
      ? undefined
      : await ctx.trx
          .selectFrom('sessions')
          .select('device_id')
          .where('identity_id', '=', ownIdentity(ctx))
          .where('id', '=', sessionId)
          .executeTakeFirst();
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind as 'ios' | 'android' | 'web',
    name: row.name,
    push_on: row.push_on,
    last_push_at: row.last_push_at,
    last_seen_at: row.last_seen_at,
    registered_at: row.created_at,
    is_this_one: session?.device_id === row.id,
  }));
}
