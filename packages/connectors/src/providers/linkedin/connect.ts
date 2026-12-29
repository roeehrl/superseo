/**
 * A member's consent for their personal profile. Chapter 04 section 4, chapter 13 section 4.1.
 *
 * LinkedIn's flow for a web application has no PKCE, so this is not `createOAuth` from beginning to end.
 */
import { z } from 'zod';
import {
  type ConnectorContext,
  type ConsentConnect,
  oauthClientParts,
  type PlatformApp,
} from '../../core/adapter.ts';
import { ConnectorError, isConnectorError } from '../../core/errors.ts';
import { createOAuth } from '../../core/oauth.ts';
import { readLinkedInError } from './errors.ts';

const tokenUrl = 'https://www.linkedin.com/oauth/v2/accessToken';
const authorizeUrl = 'https://www.linkedin.com/oauth/v2/authorization';

export const writeScope = 'w_member_social';
/**
 * The page of the comments names this one, and the page of the posts names the other. It belongs to a product
 * that LinkedIn gives to an application on request, and a consent page that asks for what the application does
 * not have fails as a whole. So it is asked for once the platform's app says that it has it (`more_scopes`).
 */
export const commentScope = 'w_member_social_feed';
/**
 * `openid` gives the member's id (required for post authorship), and LinkedIn requires `profile` / `email`
 * alongside `openid` for Sign In with LinkedIn using OpenID Connect.
 */
const scopes = ['openid', 'profile', 'email', writeScope];

/** It renews. The consent itself is made below. */
export const oauth = createOAuth({
  provider: 'linkedin',
  authorize_url: authorizeUrl,
  token_url: tokenUrl,
  scopes,
  client_auth: 'form',
});

const appSchema = z.object({
  client_id: z.string().min(1),
  client_secret: z.string().min(1),
  /** With a space between two. */
  more_scopes: z.string().optional(),
});
const scopesOf = (app: z.infer<typeof appSchema>): string[] => [
  ...new Set([...scopes, ...(app.more_scopes ?? '').split(/[\s,]+/).filter((scope) => scope !== '')]),
];
const tokensSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().positive(),
  /** Only for the applications that LinkedIn lets renew. */
  refresh_token: z.string().min(1).optional(),
  refresh_token_expires_in: z.number().positive().optional(),
  scope: z.string().optional(),
});

/** `name` and `email` come with the `profile` and `email` OpenID scopes. */
const memberSchema = z.object({ sub: z.string().min(1), name: z.string().optional() });

/** The one call that says whose token it is. */
export async function readMember(context: ConnectorContext, access_token?: string) {
  const { body } = await context.http.send({
    url: 'https://api.linkedin.com/v2/userinfo',
    ...(access_token === undefined
      ? {}
      : { headers: { authorization: `Bearer ${access_token}` }, authorize: false }),
    answer: memberSchema,
  });
  return body;
}

export const linkedInConnect: ConsentConnect = {
  kind: 'oauth',

  async start(context, { redirect_uri, state }) {
    const url = new URL(authorizeUrl);
    const app = appSchema.parse(context.app);
    const params = {
      response_type: 'code',
      client_id: app.client_id,
      redirect_uri,
      state,
      scope: scopesOf(app).join(' '),
    };
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
    return { url: url.href, keep: {} };
  },

  async finish(context, { params, redirect_uri }) {
    const { code, error, error_description } = params;
    if (error !== undefined || code === undefined) {
      throw new ConnectorError('forbidden', error_description ?? error ?? 'LinkedIn sent no code', {
        provider: 'linkedin',
        ...(error === undefined ? {} : { code: error }),
      });
    }
    const app = appSchema.parse(context.app);
    const { client_id, client_secret } = app;
    const { body } = await context.http.send({
      method: 'POST',
      url: tokenUrl,
      form: { grant_type: 'authorization_code', code, client_id, client_secret, redirect_uri },
      authorize: false,
      answer: tokensSchema,
    });
    // A list with commas here and with spaces there.
    const granted = body.scope?.split(/[\s,]+/).filter((scope) => scope !== '') ?? scopesOf(app);
    const member = await readMember(context, body.access_token);
    const after = (seconds: number) => new Date(context.clock.now().getTime() + seconds * 1000);
    const { refresh_token = null, refresh_token_expires_in } = body;
    return {
      credential: { access_token: body.access_token, refresh_token },
      // Without a refresh token the member has to agree again, so the end of the token is the end of all.
      ...(refresh_token === null
        ? { expires_at: null, ends_at: after(body.expires_in) }
        : {
            expires_at: after(body.expires_in),
            ends_at: refresh_token_expires_in === undefined ? null : after(refresh_token_expires_in),
          }),
      external_id: member.sub,
      external_name: member.name ?? `LinkedIn member ${member.sub}`,
      scopes: granted,
      can_write: granted.includes(writeScope),
      resources: [],
    };
  },
};

/**
 * Asks what a token is that LinkedIn never gave. It looks at the client first, and answers 401 to a wrong secret.
 * To an id that it does not know it answers 400, as it may to the token, and only the words tell.
 * https://learn.microsoft.com/en-us/linkedin/shared/authentication/token-introspection
 */
export const linkedInApp: PlatformApp = {
  key: 'linkedin',
  hosts: ['www.linkedin.com'],
  public_fields: ['more_scopes'],
  credential: { text: null, parts: [...oauthClientParts, { name: 'more_scopes', required: false }] },
  readError: readLinkedInError,
  async check(context) {
    const { client_id, client_secret } = appSchema.parse(context.app);
    const refused = (message: string) => new ConnectorError('app_refused', message, { provider: 'linkedin' });
    try {
      const { status, body } = await context.http.send({
        method: 'POST',
        url: 'https://www.linkedin.com/oauth/v2/introspectToken',
        form: { client_id, client_secret, token: 'a-check-of-the-client' },
        authorize: false,
        repeat: 'safe',
        also_ok: [400],
        answer: z.object({ error: z.string().optional(), error_description: z.string().optional() }),
      });
      const words = `${body.error ?? ''} ${body.error_description ?? ''}`;
      if (status === 400 && /client/i.test(words)) {
        throw refused(`LinkedIn does not take the client: ${words.trim()}`);
      }
    } catch (error) {
      if (isConnectorError(error, 'credential_refused')) throw refused(error.message);
      throw error;
    }
    return { quotas: [] };
  },
};
