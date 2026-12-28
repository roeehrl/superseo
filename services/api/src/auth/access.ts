/**
 * When access ends: chapter 24 section 4. A person who left has no session and no agent login from the same
 * moment, in the transaction that removes them.
 */
import { sql } from 'kysely';
import type { WriteContext } from '../context.ts';

type Ending = Pick<WriteContext, 'trx' | 'orgId' | 'caller' | 'now' | 'transition' | 'server'>;

/** The person's active logins and tokens in the organization of the call, or on the admin server. */
async function endAgents(ctx: Ending, identityId: string): Promise<{ logins: number; tokens: number }> {
  const { trx, server, now } = ctx;
  const by = 'identityId' in ctx.caller ? ctx.caller.identityId : null;
  const inside = (table: 'mcp_logins' | 'api_tokens') =>
    trx
      .selectFrom(table)
      .select('id')
      .where('identity_id', '=', identityId)
      .where('server', '=', server)
      .where('state', '=', 'active')
      .orderBy('id')
      .execute();
  const logins = await inside('mcp_logins');
  const as = server === 'main' ? 'member.remove' : 'staff.remove';
  for (const { id } of logins) {
    await ctx.transition({
      table: 'mcp_logins',
      id,
      to: 'ended',
      as,
      set: { ended_at: now, ended_by: by, ended_reason: 'access_removed' },
    });
  }
  const tokens = await inside('api_tokens');
  for (const { id } of tokens) {
    await ctx.transition({
      table: 'api_tokens',
      id,
      to: 'revoked',
      as,
      set: { revoked_at: now, revoked_by: by },
    });
  }
  return { logins: logins.length, tokens: tokens.length };
}

/**
 * For member.remove, after the membership has the state `removed`. Ends the person's main-app sessions on
 * every device, and their agent logins and API tokens in this organization.
 */
export async function endAccessOfMember(
  ctx: Ending,
  membershipId: string,
): Promise<{ logins: number; tokens: number }> {
  const { trx } = ctx;
  const member = await trx
    .selectFrom('memberships')
    .select(['identity_id', 'state'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', membershipId)
    .executeTakeFirstOrThrow();
  if (member.state !== 'removed') throw new Error('Remove the membership first: its sessions end after that');
  const ended = await endAgents(ctx, member.identity_id);
  await sql`select app.end_sessions_of_member(${membershipId})`.execute(trx);
  return ended;
}

/** For staff.remove, after the row of platform_staff has the state `removed`. */
export async function endAccessOfStaff(
  ctx: Ending,
  staffId: string,
): Promise<{ logins: number; tokens: number }> {
  const { trx } = ctx;
  const row = await trx
    .selectFrom('platform_staff')
    .select(['identity_id', 'state'])
    .where('id', '=', staffId)
    .executeTakeFirstOrThrow();
  if (row.state !== 'removed') throw new Error('Remove the person first: their sessions end after that');
  // Someone who was invited and never came has nothing to end.
  if (row.identity_id === null) return { logins: 0, tokens: 0 };
  const ended = await endAgents(ctx, row.identity_id);
  await sql`select app.end_sessions_of_staff(${staffId})`.execute(trx);
  return ended;
}
