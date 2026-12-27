/**
 * How an account of X is connected. Chapter 04 section 4: the customer's own API keys, with their credit.
 *
 * X makes no new tokens of OAuth 1.0a, and takes the old ones until 31 March 2027. So the person enters the
 * client of their app at X with a refresh token of OAuth 2.0, or with the two tokens of OAuth 1.0a that an
 * older app shows, which are exchanged once and not kept. The account's own token does everything, the search
 * and the look at the credit included, so no bearer token of the app is asked for.
 */
import { z } from 'zod';
import type { ConnectorContext, KeyConnect, Renewal } from '../../core/adapter.ts';
import { ConnectorError, isConnectorError } from '../../core/errors.ts';
import { userSchema } from './post.ts';

export const api = 'https://api.x.com/2';
const tokenUrl = `${api}/oauth2/token`;

export const credentialSchema = z.object({
  client_id: z.string().min(1),
  client_secret: z.string().min(1),
  access_token: z.string().min(1),
  /** Good for one renewal, and for about six months. */
  refresh_token: z.string().min(1),
  /** The app at X belongs to this account, whose own posts X then gives for a fifth of the price. */
  owns_app: z.boolean().default(false),
});

const tokensSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  expires_in: z.number().positive(),
  scope: z.string(),
});

export const writeScope = 'tweet.write';
/** `offline.access` is what gives a refresh token. */
const neededScopes = ['tweet.read', 'users.read', 'offline.access'];

type Client = Pick<z.infer<typeof credentialSchema>, 'client_id' | 'client_secret'>;
const basic = ({ client_id, client_secret }: Client) => ({
  authorization: `Basic ${Buffer.from(`${client_id}:${client_secret}`).toString('base64')}`,
});

async function askTokens(context: ConnectorContext, client: Client, form: Record<string, string>) {
  const { body } = await context.http.send({
    method: 'POST',
    url: tokenUrl,
    headers: basic(client),
    form,
    authorize: false,
    answer: tokensSchema,
  });
  return {
    ...body,
    scopes: body.scope.split(/\s+/).filter((scope) => scope !== ''),
    expires_at: new Date(context.clock.now().getTime() + body.expires_in * 1000),
  };
}

const creditsSchema = z.object({ data: z.object({ total_balance: z.number() }) });

/**
 * The dollars that are left at X. It takes the account's own token and is on no list of priced reads. Null when
 * X has no credit to speak of, as for a developer account that does not pay by use.
 * https://docs.x.com/x-api/usage/introduction
 */
export async function readCredit(context: ConnectorContext): Promise<number | null> {
  try {
    const { body } = await context.http.send({ url: `${api}/usage/credits`, answer: creditsSchema });
    return body.data.total_balance;
  } catch (error) {
    if (!isConnectorError(error) || error.code === 'user-suspended') throw error;
    if (error.kind === 'quota_spent') return 0;
    // X knew the token, or it would have answered 401.
    if (['forbidden', 'not_found', 'invalid'].includes(error.kind)) return null;
    throw error;
  }
}

/** An account as a person writes it: with the sign before it or without. */
const nameOf = (typed: string): string => typed.replace(/^@/, '').toLowerCase();

export const xConnect: KeyConnect = {
  kind: 'key',
  fields: [
    { name: 'client_id', label: 'Client ID (OAuth 2.0)', secret: false, required: true },
    { name: 'client_secret', label: 'Client Secret (OAuth 2.0)', secret: true, required: true },
    { name: 'refresh_token', label: 'Refresh token (OAuth 2.0)', secret: true, required: false },
    {
      name: 'access_token',
      label: 'Access token (OAuth 1.0a), when there is no refresh token',
      secret: true,
      required: false,
    },
    { name: 'access_token_secret', label: 'Access token secret (OAuth 1.0a)', secret: true, required: false },
    {
      name: 'app_owner',
      label: 'Account that owns the app at X, such as @name. Its own posts cost less to read',
      secret: false,
      required: false,
    },
  ],

  async accept(context, { values, can_write }) {
    const given = (name: string) => values[name]?.trim() || null;
    const need = (name: string, words: string) => {
      const value = given(name);
      if (value === null) throw new ConnectorError('invalid', words, { provider: 'x' });
      return value;
    };
    const client = {
      client_id: need('client_id', 'The Client ID of the app at X is missing'),
      client_secret: need('client_secret', 'The Client Secret of the app at X is missing'),
    };
    const refresh_token = given('refresh_token');
    const either = 'Enter a refresh token, or the access token and its secret';
    const tokens = await askTokens(
      context,
      client,
      refresh_token !== null
        ? { grant_type: 'refresh_token', refresh_token }
        : {
            grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
            subject_token: need('access_token', either),
            subject_token_type: 'urn:x:params:oauth:token-type:oauth1_token',
            oauth_token_secret: need('access_token_secret', either),
            scope: [...neededScopes.slice(0, 2), ...(can_write ? [writeScope] : []), 'offline.access'].join(
              ' ',
            ),
          },
    );
    const missing = neededScopes.filter((scope) => !tokens.scopes.includes(scope));
    if (missing.length > 0) {
      throw new ConnectorError('forbidden', `The token of X lacks ${missing.join(', ')}`, { provider: 'x' });
    }
    const { body } = await context.http.send({
      url: `${api}/users/me`,
      headers: { authorization: `Bearer ${tokens.access_token}` },
      authorize: false,
      answer: z.object({ data: userSchema }),
    });
    return {
      credential: {
        ...client,
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token,
        owns_app: nameOf(given('app_owner') ?? '') === nameOf(body.data.username),
      },
      expires_at: tokens.expires_at,
      // X names no day for the end of a refresh token, and each renewal gives a new one.
      ends_at: null,
      external_id: body.data.id,
      external_name: `@${body.data.username}`,
      scopes: tokens.scopes,
      can_write: can_write && tokens.scopes.includes(writeScope),
      resources: [],
    };
  },
};

export async function renewX(
  context: ConnectorContext,
  { ends_at }: { readonly ends_at: Date | null },
): Promise<Renewal> {
  const held = credentialSchema.parse(context.credential);
  const tokens = await askTokens(context, held, {
    grant_type: 'refresh_token',
    refresh_token: held.refresh_token,
  });
  return {
    credential: { ...held, access_token: tokens.access_token, refresh_token: tokens.refresh_token },
    expires_at: tokens.expires_at,
    ends_at,
  };
}

/** True: neither token opens anything any more. The app at X is the customer's own, and stays theirs. */
export async function revokeX(context: ConnectorContext): Promise<boolean> {
  const held = credentialSchema.parse(context.credential);
  for (const token of [held.refresh_token, held.access_token]) {
    await context.http.send({
      method: 'POST',
      url: `${api}/oauth2/revoke`,
      headers: basic(held),
      form: { token },
      authorize: false,
      repeat: 'safe',
      answer: 'nothing',
    });
  }
  return true;
}
