/**
 * What the operations of the group `mcp` do to an agent login and to an API token, on both servers.
 * Chapter 24 section 5 and chapter 21 section 17. The handlers of src/routes/<main|admin>/mcp.ts call
 * these. What ends everything of a person whose access is taken away is in src/auth/access.ts.
 */
import type { LoginLevel } from '@superseo/api-contract/manifest/access';
import { refuse, type Server } from '@superseo/api-contract/ops';
import type { ApiCaller, PersonCaller } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import type { WriteContext } from '../context.ts';
import { checkRoom } from '../domain/controls/limits.ts';
import { moveRow } from '../domain/machines/move.ts';
import { checkLevel as checkCallerLevel } from '../pipeline/access.ts';
import { hashToken } from '../pipeline/identify.ts';
import { lasts, levelsFor, longestTokenDays, roleFor } from './levels.ts';
import { newValue } from './values.ts';

const day = 24 * 60 * 60_000;
/** Sensitive acts need a sign-in of the last 10 minutes. Chapter 24 section 4. */
const freshFor = 10 * 60_000;

export const isFresh = (caller: PersonCaller, now: Date): boolean =>
  now.getTime() - caller.signedInAt.getTime() <= freshFor;

const requestGone = () =>
  refuse.expired('This request was answered, or it is out of date. Start again from the agent.');

/** Only a person on a first-party session gives a login or a token (chapter 24 section 6). */
function personOf(caller: ApiCaller): PersonCaller {
  if (caller.kind !== 'person') throw refuse.never({ text: 'Only a person does this.' });
  return caller;
}

function checkLevel(server: Server, caller: PersonCaller, level: LoginLevel): void {
  if (levelsFor(server, caller.role).includes(level)) return;
  if (server === 'admin' && level === 'operate') {
    throw refuse.invalid('level', 'The admin server has the levels read_only and administer.');
  }
  throw refuse.role(roleFor(server, level), 'This level is above your own role.');
}

/** A step of the platform's own: a token ends with its login, and a refresh token with its use (21 section 17). */
export async function revokeToken(
  trx: Trx,
  id: string,
  now: Date,
  set: {
    readonly revoked_by?: string | null;
    readonly exchanged_at?: Date;
    readonly last_used_at?: Date;
  } = {},
): Promise<void> {
  await moveRow(trx, {
    table: 'api_tokens',
    id,
    from: ['active'],
    to: 'revoked',
    set: { revoked_at: now, ...set },
    now,
    operation: 'mcp.token_revoke',
  });
}

/** The tokens of logins end with them. A script's token has no login. */
export async function revokeTokensOf(trx: Trx, loginIds: readonly string[], now: Date, by: string | null) {
  if (loginIds.length === 0) return;
  const tokens = await trx
    .selectFrom('api_tokens')
    .select('id')
    .where('login_id', 'in', loginIds)
    .where('state', '=', 'active')
    .execute();
  for (const { id } of tokens) await revokeToken(trx, id, now, { revoked_by: by });
}

/**
 * `mcp.login_approve`. The login is bound here to the organization of the call, and on the admin server to
 * none. The client gets its code from the approval page, which makes one after this has succeeded.
 */
export async function approveLogin(
  ctx: WriteContext,
  input: { readonly login_id: string; readonly level: LoginLevel },
): Promise<{ login_id: string; level: LoginLevel; expires_at: Date }> {
  const caller = personOf(ctx.caller);
  const { login_id, level } = input;
  checkLevel(ctx.server, caller, level);
  if (level === 'administer' && caller.channel !== 'ops' && !isFresh(caller, ctx.now)) {
    throw refuse.expired(
      'Administer needs a sign-in of the last 10 minutes. Sign in again, then repeat it.',
      {
        screen: 'SignIn',
      },
    );
  }
  if (ctx.server === 'main') {
    await checkRoom(ctx, 'agent_logins');
    const taken = await sql<{ taken: boolean }>`
      select app.take_login_request(${login_id}) as taken`.execute(ctx.trx);
    if (taken.rows[0]?.taken !== true) throw requestGone();
  } else {
    const request = await ctx.trx
      .selectFrom('mcp_logins')
      .select('id')
      .where('id', '=', login_id)
      .where('server', '=', 'admin')
      .where('state', '=', 'pending')
      .where('expires_at', '>', ctx.now)
      .executeTakeFirst();
    if (request === undefined) throw requestGone();
  }
  const expires_at = new Date(ctx.now.getTime() + lasts(ctx.server, level).ms);
  await ctx.transition({
    table: 'mcp_logins',
    id: login_id,
    from: ['pending'],
    to: 'active',
    set: {
      identity_id: caller.identityId,
      level,
      approved_at: ctx.now,
      approved_session_id: caller.sessionId,
      expires_at,
    },
  });
  ctx.audit({ details: { level } });
  return { login_id, level, expires_at };
}

/** `mcp.login_refuse`. The client is told by the approval page. */
export async function refuseLogin(
  ctx: WriteContext,
  input: { readonly login_id: string },
): Promise<{ login_id: string }> {
  personOf(ctx.caller);
  const { login_id } = input;
  if (ctx.server === 'admin') {
    await ctx.transition({
      table: 'mcp_logins',
      id: login_id,
      from: ['pending'],
      to: 'refused',
      set: { identity_id: ctx.who.identity_id },
    });
    return { login_id };
  }
  // The request belongs to no organization, so only this function of the database reaches it.
  const refused = await sql<{ refused: boolean }>`
    select app.refuse_login_request(${login_id}) as refused`.execute(ctx.trx);
  if (refused.rows[0]?.refused !== true) throw requestGone();
  await ctx.emit({
    name: 'login.refused',
    record: { kind: 'mcp_login', id: login_id },
    state_before: 'pending',
    state_after: 'refused',
  });
  return { login_id };
}

/**
 * Whether the caller may end what another person holds: an admin here, the owner on the admin server. That
 * is an admin's act, so their agent needs Administer for it, although the line itself is open to Operate.
 * Throws a refusal when the level alone is missing.
 */
function endsForOthers(server: Server, caller: ApiCaller): boolean {
  if (caller.kind === 'job') return true;
  if (!('role' in caller)) return false;
  const may = caller.role === 'owner' || (server === 'main' && caller.role === 'admin');
  if (may && caller.kind === 'person_agent') checkCallerLevel(caller.level, 'administer');
  return may;
}

/** `mcp.login_end`. A person ends their own. It holds for the next call, because no login is cached. */
export async function endLogin(
  ctx: WriteContext,
  input: { readonly login_id: string },
): Promise<{ login_id: string; ended_at: Date }> {
  const { login_id } = input;
  const own = ctx.who.identity_id;
  const login = await ctx.trx
    .selectFrom('mcp_logins')
    .select(['id', 'identity_id'])
    .where('id', '=', login_id)
    .where('server', '=', ctx.server)
    .where('state', '!=', 'pending')
    .executeTakeFirst();
  // The login of another person is not there for whoever may not end it.
  if (login === undefined || (login.identity_id !== own && !endsForOthers(ctx.server, ctx.caller))) {
    throw refuse.notFound('agent login');
  }
  await ctx.transition({
    table: 'mcp_logins',
    id: login_id,
    from: ['active'],
    to: 'ended',
    set: {
      ended_at: ctx.now,
      ended_by: own,
      ended_reason: login.identity_id === own ? 'by_person' : 'by_admin',
    },
  });
  await revokeTokensOf(ctx.trx, [login_id], ctx.now, own);
  return { login_id, ended_at: ctx.now };
}

/**
 * `mcp.token_create`: a token for a script, bound to the organization of the call. `token` is its value,
 * which is nowhere else and is shown once: the contract marks the field with `shownOnce`.
 */
export async function createScriptToken(
  ctx: WriteContext,
  input: { readonly label: string; readonly level: LoginLevel; readonly expires_in_days: number },
): Promise<{ id: string; label: string; level: LoginLevel; expires_at: Date; token: string }> {
  const caller = personOf(ctx.caller);
  const { label, level, expires_in_days } = input;
  checkLevel(ctx.server, caller, level);
  if (!isFresh(caller, ctx.now)) {
    throw refuse.expired('An API token needs a sign-in of the last 10 minutes. Sign in again.', {
      screen: 'SignIn',
    });
  }
  if (label.trim() === '') throw refuse.invalid('label', 'Say what the token is for.');
  if (!Number.isInteger(expires_in_days) || expires_in_days < 1 || expires_in_days > longestTokenDays) {
    throw refuse.invalid('expires_in_days', `1 to ${longestTokenDays} days.`);
  }
  const id = ctx.ids.next();
  const token = newValue(ctx.server, 'pat');
  const expires_at = new Date(ctx.now.getTime() + expires_in_days * day);
  await ctx.trx
    .insertInto('api_tokens')
    .values({
      id,
      org_id: ctx.orgId,
      identity_id: caller.identityId,
      kind: 'script',
      token_hash: hashToken(token),
      server: ctx.server,
      level,
      label: label.trim(),
      // The table holds the 90 days against it, so both times are of one moment.
      created_at: ctx.now,
      expires_at,
    })
    .execute();
  await ctx.created({ table: 'api_tokens', id, state: 'active' });
  ctx.record({ kind: 'api_token', id, name: label.trim() });
  ctx.audit({ details: { level, expires_at: expires_at.toISOString() } });
  return { id, label: label.trim(), level, expires_at, token };
}

/** `mcp.token_revoke`. A person revokes their own, and an admin a member's. */
export async function revokeScriptToken(
  ctx: WriteContext,
  input: { readonly token_id: string },
): Promise<{ id: string; revoked_at: Date }> {
  const { token_id } = input;
  const token = await ctx.trx
    .selectFrom('api_tokens')
    .select(['id', 'identity_id', 'label'])
    .where('id', '=', token_id)
    .where('kind', '=', 'script')
    .executeTakeFirst();
  if (
    token === undefined ||
    (token.identity_id !== ctx.who.identity_id && !endsForOthers(ctx.server, ctx.caller))
  ) {
    throw refuse.notFound('API token');
  }
  ctx.record({ kind: 'api_token', id: token_id, name: token.label ?? '' });
  await ctx.transition({
    table: 'api_tokens',
    id: token_id,
    from: ['active'],
    to: 'revoked',
    set: { revoked_at: ctx.now, revoked_by: ctx.who.identity_id },
  });
  return { id: token_id, revoked_at: ctx.now };
}
