/**
 * The sign-in of a Bluesky account with an app password, and how Bluesky says what went wrong. Chapter 13
 * section 4.
 *
 * An app password is traded for a session: a token of about two hours for the calls, and one that renews it.
 * When the second has ended too, the app password begins a new session, so a person is asked again only
 * after they removed it. Sessions are renewed and not begun each time, because Bluesky allows 300 sign-ins
 * a day for an account.
 *
 * Everything of the account goes to `bsky.social`, which knows on which server the account lives and hands
 * the reading of public posts on to Bluesky's index. The same index answers without a sign-in at
 * `public.api.bsky.app`, and what it shows there is what a stranger sees.
 *
 * https://docs.bsky.app/docs/api/com-atproto-server-create-session
 * https://docs.bsky.app/docs/advanced-guides/rate-limits
 */
import { z } from 'zod';
import type { ConnectorContext, Grant, KeyConnect, Renewal } from '../../core/adapter.ts';
import { ConnectorError, type ConnectorErrorKind, isConnectorError } from '../../core/errors.ts';
import type { FailedAnswer, OutgoingRequest, ReadError } from '../../core/http.ts';

export const provider = 'bluesky';
export const serverHost = 'bsky.social';
export const publicHost = 'public.api.bsky.app';
export const server = `https://${serverHost}/xrpc`;
export const publicIndex = `https://${publicHost}/xrpc`;

export const problem = (kind: ConnectorErrorKind, message: string) =>
  new ConnectorError(kind, message, { provider });

// --------------------------------------------------------------------------------------------------- errors

const errorSchema = z.object({ error: z.string(), message: z.string().optional() });

/** With the status 400, whatever they are about. */
const kinds: Readonly<Record<string, ConnectorErrorKind>> = {
  ExpiredToken: 'credential_refused',
  InvalidToken: 'credential_refused',
  NotFound: 'not_found',
  RecordNotFound: 'not_found',
  HandleNotFound: 'not_found',
  BlockedActor: 'forbidden',
  BlockedByActor: 'forbidden',
  // Of the account that is looked at. When it is our own, the status is 401.
  AccountTakedown: 'forbidden',
  AccountDeactivated: 'forbidden',
};
/** These come as `InvalidRequest`, and only the words tell them from a request that was wrong. */
const saysNotFound = /^(?:profile not found|unable to resolve handle|could not (?:find|locate) )/i;

/** When the window ends, in seconds since 1970. */
function resetOf(headers: Headers): Date | null {
  const seconds = Number(headers.get('ratelimit-reset') ?? Number.NaN);
  return Number.isFinite(seconds) ? new Date(seconds * 1000) : null;
}

export function readError({ status, headers, body }: FailedAnswer): ReadError | null {
  const reset = status === 429 ? resetOf(headers) : null;
  const until = reset === null ? {} : { retry_at: reset };
  const parsed = errorSchema.safeParse(body);
  if (!parsed.success) return reset === null ? null : until;
  const { error, message = error } = parsed.data;
  const kind = status !== 400 ? undefined : saysNotFound.test(message) ? 'not_found' : kinds[error];
  return { code: error, message, ...(kind === undefined ? {} : { kind }), ...until };
}

/** How much of the five minutes is used, from 0 to 1. */
export function quotaUsed(headers: Headers): number | null {
  const limit = Number(headers.get('ratelimit-limit') ?? Number.NaN);
  const remaining = Number(headers.get('ratelimit-remaining') ?? Number.NaN);
  if (!(limit > 0) || !Number.isFinite(remaining)) return null;
  return Math.min(1, Math.max(0, 1 - remaining / limit));
}

// -------------------------------------------------------------------------------------------------- sign-in

const credentialSchema = z.object({
  handle: z.string().min(1),
  did: z.string().min(1),
  app_password: z.string().min(1),
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
});
type Held = z.infer<typeof credentialSchema>;
export const publicFields = ['handle', 'did'] as const;

/** Whose account it is. */
export const accountOf = ({ credential }: ConnectorContext): Pick<Held, 'handle' | 'did'> =>
  credentialSchema.parse(credential);

const sessionSchema = z.object({
  accessJwt: z.string().min(1),
  refreshJwt: z.string().min(1),
  handle: z.string().min(1),
  did: z.string().min(1),
});
type Session = z.infer<typeof sessionSchema>;

/** What an app password may do: everything but private messages and the account itself. */
export const appPasswordScope = 'com.atproto.appPass';
const tokenLasts = 2 * 60 * 60_000;

/** What the token says of itself. Bluesky does not promise its form, so nothing depends on it. */
function claimsOf(token: string): { scope?: string | undefined; exp?: number | undefined } {
  try {
    const text = Buffer.from(token.split('.')[1] ?? '', 'base64url').toString();
    return z.object({ scope: z.string().optional(), exp: z.number().optional() }).parse(JSON.parse(text));
  } catch {
    return {};
  }
}

function endOf(context: ConnectorContext, token: string): Date {
  const { exp } = claimsOf(token);
  return new Date(exp === undefined ? context.clock.now().getTime() + tokenLasts : exp * 1000);
}

const credentialOf = (session: Session, app_password: string): Held => ({
  handle: session.handle,
  did: session.did,
  app_password,
  access_token: session.accessJwt,
  refresh_token: session.refreshJwt,
});

async function begin(context: ConnectorContext, identifier: string, password: string): Promise<Session> {
  const { body } = await context.http.send({
    method: 'POST',
    url: `${server}/com.atproto.server.createSession`,
    json: { identifier, password },
    authorize: false,
    // A second session takes nothing from the first.
    repeat: 'safe',
    answer: sessionSchema,
  });
  return body;
}

async function end(context: ConnectorContext, refresh_token: string): Promise<void> {
  try {
    await context.http.send({
      method: 'POST',
      url: `${server}/com.atproto.server.deleteSession`,
      headers: { authorization: `Bearer ${refresh_token}` },
      authorize: false,
      repeat: 'safe',
      answer: 'nothing',
    });
  } catch (error) {
    // It has ended already, which is what was asked for.
    if (!isConnectorError(error, 'credential_refused')) throw error;
  }
}

/** `@Name.bsky.social`, or the address of the profile, as a person copies it. */
function readHandle(typed: string): string {
  const name = typed.trim().replace(/^(?:https:\/\/bsky\.app\/profile\/)?@?/i, '');
  return name.replace(/\/$/, '').toLowerCase();
}
const appPassword = /^[a-z0-9]{4}(?:-[a-z0-9]{4}){3}$/;

export const connect: KeyConnect = {
  kind: 'key',
  fields: [
    { name: 'handle', label: 'Handle', secret: false, required: true },
    { name: 'app_password', label: 'App password', secret: true, required: true },
  ],
  async accept(context, { values, can_write }): Promise<Grant> {
    const handle = readHandle(values.handle ?? '');
    const password = values.app_password?.trim() ?? '';
    if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(handle)) {
      throw problem('invalid', 'A handle looks like name.bsky.social, or is a domain of your own');
    }
    // The password of the account itself opens everything, so it is not even sent.
    if (!appPassword.test(password)) {
      throw problem(
        'invalid',
        'This is no app password. Make one in Bluesky under Settings, Privacy and security, App passwords',
      );
    }
    const session = await begin(context, handle, password);
    const { scope = appPasswordScope } = claimsOf(session.accessJwt);
    if (scope !== appPasswordScope) {
      await end(context, session.refreshJwt);
      throw problem(
        'invalid',
        'This app password may read direct messages. Make one without that permission: it is not needed',
      );
    }
    return {
      credential: credentialOf(session, password),
      expires_at: endOf(context, session.accessJwt),
      ends_at: null,
      external_id: session.did,
      external_name: `@${session.handle}`,
      scopes: [appPasswordScope],
      can_write,
      resources: [],
    };
  },
};

export async function renew(context: ConnectorContext): Promise<Renewal> {
  const { app_password, did, refresh_token } = credentialSchema.parse(context.credential);
  const ask = async () => {
    try {
      const { body } = await context.http.send({
        method: 'POST',
        url: `${server}/com.atproto.server.refreshSession`,
        headers: { authorization: `Bearer ${refresh_token}` },
        authorize: false,
        // The old token answers the same new ones for a while, so that a lost answer costs nothing.
        repeat: 'safe',
        answer: sessionSchema,
      });
      return body;
    } catch (error) {
      if (!isConnectorError(error, 'credential_refused') && !isConnectorError(error, 'invalid')) throw error;
      // By the account's id: the handle may have changed since.
      return begin(context, did, app_password);
    }
  };
  try {
    const session = await ask();
    return {
      credential: credentialOf(session, app_password),
      expires_at: endOf(context, session.accessJwt),
      ends_at: null,
    };
  } catch (error) {
    // It worked when it was stored. Whatever Bluesky finds wrong with it now, it is no good any more.
    if (!isConnectorError(error, 'invalid')) throw error;
    throw problem('credential_refused', error.message);
  }
}

/** The index for strangers is asked as a stranger. */
export function authorize({ credential }: ConnectorContext, { url, headers }: OutgoingRequest): void {
  if (url.host !== serverHost) return;
  headers.set('authorization', `Bearer ${credentialSchema.parse(credential).access_token}`);
}

/** The app password itself stays at Bluesky until the person removes it there: no call can do that. */
export async function revoke(context: ConnectorContext): Promise<boolean> {
  await end(context, credentialSchema.parse(context.credential).refresh_token);
  return false;
}
