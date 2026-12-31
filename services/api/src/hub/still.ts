/**
 * Whether a caller who holds a call or a stream open may still read. A call is checked once when it comes in
 * (src/pipeline/identify.ts). What stays open is checked again at every read, by the same rules: the session,
 * the login or the token, the role of today and the switches. It answers the caller of today, and it does
 * not count as a use: a page that only stands open does not keep its session alive (24 section 4).
 */
import type { AdminRole, MainRole } from '@superseo/api-contract/manifest/access';
import { refuse } from '@superseo/api-contract/ops';
import type { ApiCaller } from '@superseo/api-contract/ports';
import { mainOperation } from '@superseo/api-contract/registry';
import type { Trx } from '@superseo/db';
import { checkRole } from '../pipeline/access.ts';
import { checkSwitches, type HardSwitches, readSwitches } from '../pipeline/switches.ts';

const hour = 3_600_000;
/** How long a session may stand unused. Chapter 24 section 4. */
const idle = { main: 14 * 24 * hour, admin: hour } as const;

const over = () => refuse.expired('Sign in first.', { screen: 'SignIn' });
const loginOver = () =>
  refuse.expired('This login has ended or is past its time. The person approves a new one.', {
    screen: 'OAuthApprove',
  });

/**
 * The caller of today, or the refusal that ends the stream. For staff, `trx` works for the platform and not
 * for the organization they look at: their logins, tokens and places are rows of the platform.
 */
export async function callerToday(trx: Trx, caller: ApiCaller, now: Date): Promise<ApiCaller> {
  return 'identityId' in caller ? personToday(trx, caller, now) : caller;
}

/** `trx` has the settings of `today` and of the organization it reads. */
export async function switchesLetRead(trx: Trx, today: ApiCaller, hard: HardSwitches): Promise<void> {
  // The one READ line about events stands for the stream on both servers: only its effect is looked at.
  checkSwitches(mainOperation('event.list'), today, today.server, await readSwitches(trx, today.orgId), hard);
}

async function personToday(
  trx: Trx,
  caller: Extract<ApiCaller, { identityId: string }>,
  now: Date,
): Promise<ApiCaller> {
  if (caller.kind === 'person_agent') {
    if (caller.tokenId === null && caller.loginId === null) return caller;
    const token =
      caller.tokenId === null
        ? undefined
        : await trx
            .selectFrom('api_tokens')
            .select(['kind', 'login_id', 'state', 'expires_at'])
            .where('id', '=', caller.tokenId)
            .executeTakeFirst();
    // An access token is exchanged every 15 minutes, while the login it belongs to goes on.
    const isScript = caller.loginId === null;
    if (token !== undefined && token.state === 'revoked') throw loginOver();
    if (isScript && (token === undefined || token.state !== 'active' || token.expires_at <= now)) {
      throw loginOver();
    }
    if (!isScript) {
      const login = await trx
        .selectFrom('mcp_logins')
        .select(['state', 'expires_at'])
        .where('id', '=', caller.loginId)
        .executeTakeFirst();
      if (login === undefined || login.state !== 'active' || login.expires_at <= now) throw loginOver();
    }
  } else if (caller.sessionId !== null) {
    const session = await trx
      .selectFrom('sessions')
      .select(['last_used_at', 'expires_at', 'current_org_id'])
      .where('id', '=', caller.sessionId)
      .executeTakeFirst();
    if (
      session === undefined ||
      session.expires_at <= now ||
      now.getTime() - session.last_used_at.getTime() > idle[caller.server] ||
      // The person went over to another organization. The page opens a stream of that one.
      (caller.server === 'main' && session.current_org_id !== caller.orgId)
    ) {
      throw over();
    }
  }
  if (caller.server === 'admin') return staffToday(trx, caller, now);
  const member = await trx
    .selectFrom('memberships')
    .select('role')
    .where('org_id', '=', caller.orgId)
    .where('identity_id', '=', caller.identityId)
    .where('state', '=', 'active')
    .executeTakeFirst();
  const role = (member?.role ?? null) as MainRole | null;
  checkRole(role, 'viewer', 'main');
  return { ...caller, role } as ApiCaller;
}

async function staffToday(
  trx: Trx,
  caller: Extract<ApiCaller, { identityId: string }>,
  now: Date,
): Promise<ApiCaller> {
  const found = await trx
    .selectFrom('platform_staff')
    .select(['role', 'scope_org_ids'])
    .where('identity_id', '=', caller.identityId)
    .where('state', '=', 'active')
    .executeTakeFirst();
  if (found === undefined) throw over();
  const role = found.role as AdminRole;
  if (caller.kind === 'support') {
    const open = await trx
      .selectFrom('support_sessions')
      .select('id')
      .where('id', '=', caller.supportSessionId)
      .where('ended_at', 'is', null)
      .where('ends_at', '>', now)
      .executeTakeFirst();
    if (open === undefined || role !== 'owner') {
      throw refuse.expired('This "View as" session is over. Start a new one.', { screen: 'AdminSupport' });
    }
  }
  return {
    ...caller,
    role,
    scopeOrgIds: caller.kind === 'support' ? [caller.orgId] : role === 'scoped' ? found.scope_org_ids : null,
  } as ApiCaller;
}
