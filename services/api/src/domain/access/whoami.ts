/** Who a call is made as: `mcp.whoami` of both servers. */
import type { showingLevelSchema } from '@superseo/api-contract/ops/main/gui';
import type { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { lasts } from '../../oauth/levels.ts';

type ShowingLevel = z.infer<typeof showingLevelSchema>;

/** A person who never chose has the level that the table gives a new row. */
const firstShowingLevel: ShowingLevel = 'checkpoints';

async function personOf(ctx: ReadContext) {
  const { caller, trx } = ctx;
  if (!('identityId' in caller)) return { person: null, showing_level: null };
  const { name, email } = await trx
    .selectFrom('identities')
    .select(['name', 'email'])
    .where('id', '=', caller.identityId)
    .executeTakeFirstOrThrow();
  const prefs = await trx
    .selectFrom('gui_prefs')
    .select('showing_level')
    .where('identity_id', '=', caller.identityId)
    .where('app', '=', ctx.server === 'admin' ? 'admin' : 'app')
    .executeTakeFirst();
  return {
    person: { identity_id: caller.identityId, name: name === '' ? email : name, email },
    showing_level: (prefs?.showing_level ?? firstShowingLevel) as ShowingLevel,
  };
}

async function clientOf(ctx: ReadContext) {
  const { caller, trx, server } = ctx;
  if (caller.kind !== 'person_agent') return null;
  if (caller.loginId === null) {
    if (caller.tokenId === null) {
      return {
        name: caller.clientName,
        is_verified: null,
        login_id: null,
        token_id: null,
        expires_at: ctx.now,
        renews: false,
      };
    }
    const { expires_at, label } = await trx
      .selectFrom('api_tokens')
      .select(['expires_at', 'label'])
      .where('id', '=', caller.tokenId)
      .executeTakeFirstOrThrow();
    return {
      name: label ?? caller.clientName,
      is_verified: null,
      login_id: null,
      token_id: caller.tokenId,
      expires_at,
      renews: false,
    };
  }
  const login = await trx
    .selectFrom('mcp_logins as login')
    .innerJoin('mcp_clients as client', 'client.id', 'login.client_id')
    .select(['client.is_verified', 'login.level', 'login.expires_at'])
    .where('login.id', '=', caller.loginId)
    .executeTakeFirstOrThrow();
  return {
    name: caller.clientName,
    is_verified: login.is_verified,
    login_id: caller.loginId,
    token_id: null,
    expires_at: login.expires_at,
    // How long it lives goes by the level that was approved, and not by the lower one of a lower role.
    renews: lasts(server, (login.level ?? caller.level) as typeof caller.level).renews,
  };
}

/** The part that both servers answer. */
export async function callerParts(ctx: ReadContext) {
  const { caller } = ctx;
  return {
    ...(await personOf(ctx)),
    level: caller.kind === 'person_agent' ? caller.level : null,
    client: await clientOf(ctx),
    job_kind: caller.kind === 'job' ? caller.jobKind : null,
  };
}
