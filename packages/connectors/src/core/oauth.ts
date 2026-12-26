/** OAuth 2 with a code and PKCE (RFC 6749, 7636), for the adapters whose provider speaks it as written. */
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { ConnectorContext, Credential, Renewal } from './adapter.ts';
import { ConnectorError } from './errors.ts';
import type { FailedAnswer, ReadError } from './http.ts';

export interface OAuthServer {
  readonly provider: string;
  readonly authorize_url: string | ((host: string) => string);
  readonly token_url: string | ((host: string) => string);
  readonly scopes: readonly string[];
  /** Parameters of this provider alone, such as `access_type=offline` at Google. */
  readonly authorize_params?: Readonly<Record<string, string>>;
  /** How the app says who it is. `basic`: in the header. `form`: in the body. */
  readonly client_auth: 'basic' | 'form';
  /** Between the scopes. A space, where the provider follows the standard. */
  readonly scope_separator?: string;
}

/** What `provider_apps` holds for an app of this kind. */
const appSchema = z.object({ client_id: z.string().min(1), client_secret: z.string().min(1) });

const tokensSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  expires_in: z.coerce.number().positive().optional(),
  /** Google and LinkedIn give it under this and the next name. */
  refresh_token_expires_in: z.coerce.number().positive().optional(),
  scope: z.string().optional(),
});

export interface Tokens {
  readonly credential: { readonly access_token: string; readonly refresh_token: string | null };
  readonly expires_at: Date | null;
  readonly ends_at: Date | null;
  readonly scopes: readonly string[];
}

const at = (address: string | ((host: string) => string), context: ConnectorContext): string =>
  typeof address === 'string' ? address : address(context.host);

/** The errors of RFC 6749, section 5.2: a grant that ended is a refused credential, whatever its status. */
export function readOAuthError({ body }: FailedAnswer): ReadError | null {
  const parsed = z.object({ error: z.string(), error_description: z.string().optional() }).safeParse(body);
  if (!parsed.success) return null;
  const { error, error_description } = parsed.data;
  const kind = ['invalid_grant', 'invalid_token'].includes(error)
    ? ('credential_refused' as const)
    : ['invalid_client', 'unauthorized_client'].includes(error)
      ? ('app_refused' as const)
      : null;
  return {
    code: error,
    message: error_description ?? error,
    ...(kind === null ? {} : { kind }),
  };
}

export function createOAuth(server: OAuthServer) {
  const separator = server.scope_separator ?? ' ';

  async function ask(context: ConnectorContext, form: Record<string, string>): Promise<Tokens> {
    const { client_id, client_secret } = appSchema.parse(context.app);
    const basic = Buffer.from(`${encodeURIComponent(client_id)}:${encodeURIComponent(client_secret)}`);
    const { body } = await context.http.send({
      method: 'POST',
      url: at(server.token_url, context),
      authorize: false,
      ...(server.client_auth === 'basic'
        ? { headers: { authorization: `Basic ${basic.toString('base64')}` }, form }
        : { form: { ...form, client_id, client_secret } }),
      answer: tokensSchema,
    });
    const now = context.clock.now().getTime();
    const after = (seconds: number | undefined) =>
      seconds === undefined ? null : new Date(now + seconds * 1000);
    return {
      credential: { access_token: body.access_token, refresh_token: body.refresh_token ?? null },
      expires_at: after(body.expires_in),
      ends_at: after(body.refresh_token_expires_in),
      scopes: body.scope?.split(/[\s,]+/).filter((scope) => scope !== '') ?? [],
    };
  }

  return {
    start(
      context: ConnectorContext,
      given: { redirect_uri: string; state: string; scopes?: readonly string[] },
    ): { url: string; keep: Credential } {
      const { client_id } = appSchema.parse(context.app);
      const verifier = randomBytes(32).toString('base64url');
      const url = new URL(at(server.authorize_url, context));
      const params = {
        ...server.authorize_params,
        response_type: 'code',
        client_id,
        redirect_uri: given.redirect_uri,
        scope: (given.scopes ?? server.scopes).join(separator),
        state: given.state,
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        code_challenge_method: 'S256',
      };
      for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
      return { url: url.href, keep: { verifier } };
    },

    /** The context's credential is what `start` kept. */
    async finish(
      context: ConnectorContext,
      given: { params: Readonly<Record<string, string>>; redirect_uri: string },
    ): Promise<Tokens> {
      const { code, error, error_description } = given.params;
      if (error !== undefined || code === undefined) {
        // The person said no, or the provider did.
        throw new ConnectorError('forbidden', error_description ?? error ?? 'The provider sent no code', {
          provider: server.provider,
          ...(error === undefined ? {} : { code: error }),
        });
      }
      return ask(context, {
        grant_type: 'authorization_code',
        code,
        redirect_uri: given.redirect_uri,
        code_verifier: z.object({ verifier: z.string() }).parse(context.credential).verifier,
      });
    },

    /** Keeps the refresh token and its end when the provider gives no new one. */
    async renew(context: ConnectorContext, held: { ends_at: Date | null }): Promise<Renewal> {
      const { refresh_token } = z.object({ refresh_token: z.string().nullish() }).parse(context.credential);
      if (refresh_token == null) {
        throw new ConnectorError('credential_refused', 'The sign-in has ended and cannot be renewed', {
          provider: server.provider,
        });
      }
      const tokens = await ask(context, { grant_type: 'refresh_token', refresh_token });
      return {
        credential: {
          ...context.credential,
          ...tokens.credential,
          refresh_token: tokens.credential.refresh_token ?? refresh_token,
        },
        expires_at: tokens.expires_at,
        ends_at: tokens.ends_at ?? held.ends_at,
      };
    },
  };
}
export type OAuth = ReturnType<typeof createOAuth>;
