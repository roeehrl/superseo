/**
 * Who calls the MCP endpoint, from the token of the request. Chapter 24 section 5, "Every call".
 *
 *   const agent = await authenticateAgent(api, request);
 *   if (!agent.ok) return sendChallenge(reply, agent);
 *   ... api.pipeline.call({ operation, input, caller: agent.caller, tool })
 *
 * The token, the login, the person and their role are read from the database for every request. Nothing is
 * cached, so an ended login and a lowered role hold for the next call.
 */
import { type LoginLevel, loginLevel } from '@superseo/api-contract/manifest/access';
import { askSupport, RefusedError } from '@superseo/api-contract/ops';
import type { PersonAgentCaller } from '@superseo/api-contract/ports';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { databaseCaller } from '../pipeline/who.ts';
import { bearerOf } from '../server/security.ts';
import type { Api } from '../wiring/define.ts';
import { directoryPath } from './addresses.ts';
import { directoryMetadataPath, resourceMetadataPath } from './metadata.ts';

export interface Challenge {
  readonly ok: false;
  readonly code: 401 | 403 | 503;
  readonly error: 'invalid_token' | 'insufficient_scope' | 'invalid_request' | 'temporarily_unavailable';
  readonly text: string;
  /** The value of `WWW-Authenticate`. It is how a client with no token finds the way to sign in. */
  readonly authenticate: string | null;
}

export type Authenticated = { readonly ok: true; readonly caller: PersonAgentCaller } | Challenge;

/** `last_used_at` is written when it is older than this. */
const touchAfter = 60_000;

const challenge = (
  api: Api,
  scope: string,
  error?: { code: string; text: string },
  metadataPath = resourceMetadataPath,
): string =>
  [
    `Bearer resource_metadata="${api.config.apiOrigin}${metadataPath}"`,
    `scope="${scope}"`,
    ...(error === undefined ? [] : [`error="${error.code}"`, `error_description="${error.text}"`]),
  ].join(', ');

export async function authenticateAgent(api: Api, request: FastifyRequest): Promise<Authenticated> {
  const { origin } = request.headers;
  // A coding agent sends no Origin. A web page always does, and only the app's own may call.
  if (origin !== undefined && origin !== api.config.appOrigin) {
    return {
      ok: false,
      code: 403,
      error: 'invalid_request',
      text: 'A web page of another site cannot call this server.',
      authenticate: null,
    };
  }
  if (!api.config.hard.mcp) {
    return {
      ok: false,
      code: 503,
      error: 'temporarily_unavailable',
      text: `Calls through a connector are stopped for now. No login has ended.${api.server === 'main' ? ` ${askSupport}` : ''}`,
      authenticate: null,
    };
  }
  const lowest = loginLevel('read_only').scope;
  const metadataPath =
    request.routeOptions.url === directoryPath ? directoryMetadataPath : resourceMetadataPath;
  const refused = (text: string, sent: boolean): Challenge => ({
    ok: false,
    code: 401,
    error: 'invalid_token',
    text,
    // RFC 6750 section 3.1: a request with no token is told no error, only where to go.
    authenticate: challenge(api, lowest, sent ? { code: 'invalid_token', text } : undefined, metadataPath),
  });
  const value = bearerOf(request);
  if (value === undefined) return refused('Sign in first.', request.headers.authorization !== undefined);
  try {
    const caller = await api.identify({ kind: 'token', value });
    if (caller.kind !== 'person_agent') throw new Error('A token that belongs to no agent');
    await touch(api, caller);
    return { ok: true, caller };
  } catch (error) {
    if (!(error instanceof RefusedError) || error.refusal.reason !== 'expired') throw error;
    return refused('This token is unknown here, has ended or is past its time.', true);
  }
}

/** The answer to a call that needs a higher level: the client asks the person for a login at that scope. */
export const needsLevel = (api: Api, level: LoginLevel): Challenge => {
  const text = `This needs a login at the level ${level}.`;
  return {
    ok: false,
    code: 403,
    error: 'insufficient_scope',
    text,
    authenticate: challenge(api, loginLevel(level).scope, { code: 'insufficient_scope', text }),
  };
};

export function sendChallenge(reply: FastifyReply, refused: Challenge): FastifyReply {
  if (refused.authenticate !== null) reply.header('www-authenticate', refused.authenticate);
  return reply.code(refused.code).send({ error: refused.error, error_description: refused.text });
}

/** Keeps when a token and its login were last used, which the person reads on AgentLogins. */
export async function touch(api: Api, caller: PersonAgentCaller): Promise<void> {
  const now = api.clock.now();
  const before = new Date(now.getTime() - touchAfter);
  await api.database.transaction(databaseCaller(caller, caller.orgId), async (trx) => {
    const touched = await trx
      .updateTable('api_tokens')
      .set({ last_used_at: now })
      .where('id', '=', caller.tokenId)
      .where((eb) => eb.or([eb('last_used_at', 'is', null), eb('last_used_at', '<', before)]))
      .returning('id')
      .executeTakeFirst();
    if (touched === undefined || caller.loginId === null) return;
    await trx.updateTable('mcp_logins').set({ last_used_at: now }).where('id', '=', caller.loginId).execute();
  });
}
