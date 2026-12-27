/**
 * The sign-in at a member's own Mastodon server, and how Mastodon says what went wrong. Chapter 04 section 3,
 * chapter 13 section 4.
 *
 * Every server is a provider of its own: it has its own app of ours, which is registered at the first
 * connection, its own limits and its own health. It gets the scope `read`, and `write:statuses` where the
 * person lets us post: no follows, no favourites, no files, no direct messages.
 *
 * A token of Mastodon does not end by itself and cannot be renewed. When the person or the server takes it
 * back, a person connects again.
 *
 * https://docs.joinmastodon.org/methods/oauth/
 * https://docs.joinmastodon.org/methods/apps/
 */
import { z } from 'zod';
import {
  type ConnectorContext,
  type ConsentConnect,
  type Credential,
  oauthClientParts,
  type PlatformApp,
} from '../../core/adapter.ts';
import { ConnectorError, type ConnectorErrorKind } from '../../core/errors.ts';
import type { FailedAnswer, OutgoingRequest, ReadError } from '../../core/http.ts';
import { createOAuth, readOAuthError } from '../../core/oauth.ts';

export const provider = 'mastodon';
const readScope = 'read';
const writeScope = 'write:statuses';

export const problem = (kind: ConnectorErrorKind, message: string) =>
  new ConnectorError(kind, message, { provider });

export const at = ({ host }: ConnectorContext, path: string): string => `https://${host}${path}`;

/** Of `social.example`, its address, or a whole `@name@social.example`. */
export function readHost(typed: string): string | null {
  const name = typed.trim().replace(/^https:\/\//i, '');
  const given = name.slice(name.lastIndexOf('@') + 1).replace(/\/$/, '');
  if (given === '' || /[/?#:\s\\%]/.test(given) || !URL.canParse(`https://${given}`)) return null;
  // The way a name with other letters than ours is asked for.
  const { hostname } = new URL(`https://${given}`);
  return /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(hostname) ? hostname : null;
}

// --------------------------------------------------------------------------------------------------- errors

/** Mastodon gives the end of the window as a moment, and no `Retry-After`. */
function resetOf(headers: Headers): Date | null {
  const moment = Date.parse(headers.get('x-ratelimit-reset') ?? '');
  return Number.isFinite(moment) ? new Date(moment) : null;
}

export function readError(answer: FailedAnswer): ReadError | null {
  const reset = answer.status === 429 ? resetOf(answer.headers) : null;
  const until = reset === null ? {} : { retry_at: reset };
  const read = readOAuthError(answer);
  if (read === null) return reset === null ? null : until;
  const { code, ...more } = read;
  // Outside of OAuth the field `error` holds a sentence.
  return { ...more, ...(code !== undefined && /^[a-z_]+$/.test(code) ? { code } : {}), ...until };
}

/** How much of the five minutes is used, from 0 to 1. */
export function quotaUsed(headers: Headers): number | null {
  const limit = Number(headers.get('x-ratelimit-limit') ?? Number.NaN);
  const remaining = Number(headers.get('x-ratelimit-remaining') ?? Number.NaN);
  if (!(limit > 0) || !Number.isFinite(remaining)) return null;
  return Math.min(1, Math.max(0, 1 - remaining / limit));
}

// -------------------------------------------------------------------------------------------------- sign-in

const oauth = createOAuth({
  provider,
  authorize_url: (host) => `https://${host}/oauth/authorize`,
  token_url: (host) => `https://${host}/oauth/token`,
  scopes: [readScope, writeScope],
  client_auth: 'form',
});

const appSchema = z.object({ client_id: z.string().min(1), client_secret: z.string().min(1) });
const tokenSchema = z.object({ access_token: z.string().min(1) });
const bearer = (credential: Credential) => `Bearer ${tokenSchema.parse(credential).access_token}`;

export async function registerApp(
  context: ConnectorContext,
  { redirect_uri }: { readonly redirect_uri: string },
): Promise<{ name: string; credential: Credential }> {
  const { body } = await context.http.send({
    method: 'POST',
    url: at(context, '/api/v1/apps'),
    form: { client_name: 'SuperSEO', redirect_uris: redirect_uri, scopes: `${readScope} ${writeScope}` },
    authorize: false,
    // A second app would be one that nobody uses.
    repeat: 'safe',
    answer: appSchema,
  });
  try {
    // Servers before 4.3 delete an app that has no token, and the person may take a day to agree.
    await context.http.send({
      method: 'POST',
      url: at(context, '/oauth/token'),
      form: { ...body, grant_type: 'client_credentials', redirect_uri, scope: readScope },
      authorize: false,
      repeat: 'safe',
      answer: 'nothing',
    });
  } catch (error) {
    // The app is there all the same, and newer servers keep it.
    if (!(error instanceof ConnectorError) || error.kind === 'cancelled') throw error;
  }
  return { name: `SuperSEO on ${context.host}`, credential: body };
}

export const mayWrite = (scopes: readonly string[]): boolean =>
  scopes.includes(writeScope) || scopes.includes('write');

export const connect: ConsentConnect = {
  kind: 'oauth',
  start: async (context, { redirect_uri, state, can_write }) =>
    oauth.start(context, {
      redirect_uri,
      state,
      scopes: can_write ? [readScope, writeScope] : [readScope],
    }),
  async finish(context, given) {
    const { credential, expires_at, ends_at, scopes } = await oauth.finish(context, given);
    const { access_token } = credential;
    const { body } = await context.http.send({
      url: at(context, '/api/v1/accounts/verify_credentials'),
      headers: { authorization: bearer(credential) },
      authorize: false,
      answer: z.object({ id: z.string().min(1), username: z.string().min(1) }),
    });
    return {
      credential: { access_token },
      expires_at,
      ends_at,
      external_id: body.id,
      external_name: `@${body.username}@${context.host}`,
      scopes,
      can_write: mayWrite(scopes),
      resources: [],
    };
  },
};

export function authorize({ credential }: ConnectorContext, { headers }: OutgoingRequest): void {
  headers.set('authorization', bearer(credential));
}

/** True: the token is ended. One that is gone already is answered the same way. */
export async function revoke(context: ConnectorContext): Promise<boolean> {
  const { access_token } = tokenSchema.parse(context.credential);
  await context.http.send({
    method: 'POST',
    url: at(context, '/oauth/revoke'),
    form: { ...appSchema.parse(context.app), token: access_token },
    authorize: false,
    repeat: 'safe',
    answer: 'nothing',
  });
  return true;
}

const longestMs = 24 * 3_600_000;

/**
 * The app that was registered at this server. A token of the app itself, which its secret gives, is made once a
 * day, because a server keeps each one, and asking whose it is shows each time that the app is still there.
 */
export const mastodonApp: PlatformApp = {
  key: provider,
  hosts: (host) => [host],
  credential: { text: null, parts: oauthClientParts },
  readError,
  async check(context) {
    const token = await context.mint('app', async () => {
      const { body } = await context.http.send({
        method: 'POST',
        url: at(context, '/oauth/token'),
        form: { ...appSchema.parse(context.app), grant_type: 'client_credentials', scope: readScope },
        authorize: false,
        repeat: 'safe',
        answer: tokenSchema,
      });
      return {
        value: body.access_token,
        expires_at: new Date(context.clock.now().getTime() + longestMs),
      };
    });
    await context.http.send({
      url: at(context, '/api/v1/apps/verify_credentials'),
      headers: { authorization: `Bearer ${token}` },
      authorize: false,
      answer: z.object({ name: z.string() }),
    });
    // Each server counts an account, so the busiest of them is what the host shows.
    return { quotas: [] };
  },
};
