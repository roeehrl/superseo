/**
 * A member's consent at Threads. Chapter 13 section 4.1.
 *
 * It is OAuth with ways of its own: no PKCE and no refresh token. The code gives a token of an hour, that
 * one is exchanged for one of 60 days, and a token renews itself while it still counts.
 */
import { z } from 'zod';
import {
  type ConnectorContext,
  type ConsentConnect,
  oauthClientParts,
  type PlatformApp,
  type Renewal,
} from '../../core/adapter.ts';
import { ConnectorError, isConnectorError } from '../../core/errors.ts';
import { readThreadsError } from './errors.ts';

export const graph = 'https://graph.threads.com';
export const api = `${graph}/v1.0`;

export const scope = {
  basic: 'threads_basic',
  publish: 'threads_content_publish',
  reply: 'threads_manage_replies',
  /** For every list of answers: those under a post, and the member's own. */
  readReplies: 'threads_read_replies',
  /** For the search, and without it Threads lets nobody answer a post that is not under one of their own. */
  search: 'threads_keyword_search',
} as const;
const scopes = Object.values(scope);

const appSchema = z.object({ client_id: z.string().min(1), client_secret: z.string().min(1) });
export const credentialSchema = z.object({ access_token: z.string().min(1) });
const longSchema = z.object({ access_token: z.string().min(1), expires_in: z.number().positive() });

const day = 24 * 3_600_000;
/** A token that has ended cannot be renewed any more, so it is said to end a day before it does. */
const endOf = (context: ConnectorContext, seconds: number) =>
  new Date(context.clock.now().getTime() + seconds * 1000 - day);

/** The id is asked for as text: the answer to the code has it as a number that JavaScript cannot hold. */
export const memberSchema = z.object({ id: z.string().min(1), username: z.string().min(1) });

const tokenFacts = z.object({
  data: z.object({
    scopes: z.array(z.string()),
    /** 90 days after the consent, or after a renewal by a member whose profile is public. */
    data_access_expires_at: z.number().optional(),
  }),
});

/** What the member agreed to, and until when. They may have left out a part. */
async function inspect(context: ConnectorContext, access_token: string) {
  const { client_id, client_secret } = appSchema.parse(context.app);
  const { body } = await context.http.send({
    url: `${api}/debug_token`,
    query: { access_token: `TH|${client_id}|${client_secret}`, input_token: access_token },
    authorize: false,
    answer: tokenFacts,
  });
  const { scopes: granted, data_access_expires_at: until } = body.data;
  return { scopes: granted, ends_at: until === undefined || until <= 0 ? null : new Date(until * 1000) };
}

export const threadsConnect: ConsentConnect = {
  kind: 'oauth',

  async start(context, { redirect_uri, state }) {
    const url = new URL('https://threads.com/oauth/authorize');
    const params = {
      client_id: appSchema.parse(context.app).client_id,
      redirect_uri,
      scope: scopes.join(','),
      response_type: 'code',
      state,
    };
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
    return { url: url.href, keep: {} };
  },

  async finish(context, { params, redirect_uri }) {
    const { code, error, error_description } = params;
    if (error !== undefined || code === undefined) {
      throw new ConnectorError('forbidden', error_description ?? error ?? 'Threads sent no code', {
        provider: 'threads',
        ...(error === undefined ? {} : { code: error }),
      });
    }
    const { client_id, client_secret } = appSchema.parse(context.app);
    const short = await context.http.send({
      method: 'POST',
      url: `${graph}/oauth/access_token`,
      form: {
        client_id,
        client_secret,
        grant_type: 'authorization_code',
        redirect_uri,
        // Threads puts these two signs behind the code, and they are no part of it.
        code: code.replace(/#_$/, ''),
      },
      authorize: false,
      answer: credentialSchema,
    });
    const { body: long } = await context.http.send({
      url: `${graph}/access_token`,
      query: {
        grant_type: 'th_exchange_token',
        client_secret,
        access_token: short.body.access_token,
      },
      authorize: false,
      answer: longSchema,
    });
    const { access_token } = long;
    const { body: member } = await context.http.send({
      url: `${api}/me`,
      query: { fields: 'id,username', access_token },
      authorize: false,
      answer: memberSchema,
    });
    const granted = await inspect(context, access_token);
    return {
      credential: { access_token },
      expires_at: endOf(context, long.expires_in),
      ends_at: granted.ends_at,
      external_id: member.id,
      external_name: `@${member.username}`,
      scopes: granted.scopes,
      can_write: granted.scopes.includes(scope.publish),
      resources: [],
    };
  },
};

export async function renewThreads(
  context: ConnectorContext,
  held: { readonly ends_at: Date | null },
): Promise<Renewal> {
  const { access_token } = credentialSchema.parse(context.credential);
  const { body } = await context.http.send({
    url: `${graph}/refresh_access_token`,
    query: { grant_type: 'th_refresh_token', access_token },
    authorize: false,
    answer: longSchema,
  });
  let { ends_at } = held;
  try {
    ({ ends_at } = await inspect(context, body.access_token));
  } catch (error) {
    // The new token is good whatever became of this question, and it must not be lost.
    if (!isConnectorError(error) || error.kind === 'cancelled') throw error;
  }
  return {
    credential: { access_token: body.access_token },
    expires_at: endOf(context, body.expires_in),
    ends_at,
  };
}

/**
 * The token of the app itself is its id and its secret, and Threads looks at it before it says what the other token
 * is, which here is the same one. No member has a part in it.
 */
export const threadsApp: PlatformApp = {
  key: 'threads',
  hosts: ['graph.threads.com'],
  credential: { text: null, parts: oauthClientParts },
  readError: readThreadsError,
  async check(context) {
    const { client_id, client_secret } = appSchema.parse(context.app);
    const token = `TH|${client_id}|${client_secret}`;
    try {
      await context.http.send({
        url: `${api}/debug_token`,
        query: { access_token: token, input_token: token },
        authorize: false,
        answer: z.object({ data: z.object({}) }),
      });
    } catch (error) {
      if (!isConnectorError(error, 'credential_refused')) throw error;
      throw new ConnectorError('app_refused', error.message, { provider: 'threads' });
    }
    return { quotas: [] };
  },
};
