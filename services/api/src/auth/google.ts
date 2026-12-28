/** The two calls of Google sign-in: the code for an ID token, and what the token says. */
import type { Clock } from '@superseo/api-contract/primitives';
import { z } from 'zod';

export const googleAddresses = {
  authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token',
} as const;

export interface GooglePerson {
  readonly sub: string;
  readonly email: string;
  readonly email_verified: boolean;
  readonly name: string;
  /** The Google Workspace domain that runs the account. Null for a personal account. */
  readonly hosted_domain: string | null;
}

export interface GoogleAccounts {
  /** Exchanges the code and answers who signed in. Throws for a code or a token that is not good. */
  person(grant: { code: string; codeVerifier: string; redirectUri: string }): Promise<GooglePerson>;
}

const claimsSchema = z.object({
  iss: z.enum(['https://accounts.google.com', 'accounts.google.com']),
  aud: z.string(),
  exp: z.number(),
  sub: z.string().min(1),
  email: z.email(),
  email_verified: z.boolean().default(false),
  name: z.string().default(''),
  hd: z.string().optional(),
});

/** Google's clock and ours may differ by this much. */
const skewSeconds = 60;

export function createGoogleAccounts(options: {
  clientId: string;
  clientSecret: string;
  fetch: typeof fetch;
  clock: Pick<Clock, 'now'>;
}): GoogleAccounts {
  const { clientId, clientSecret, clock } = options;
  return {
    async person({ code, codeVerifier, redirectUri }) {
      const response = await options.fetch(googleAddresses.token, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          code_verifier: codeVerifier,
          redirect_uri: redirectUri,
          client_id: clientId,
          client_secret: clientSecret,
        }).toString(),
      });
      if (!response.ok) throw new Error(`Google refused the code with ${response.status}`);
      const { id_token } = z.object({ id_token: z.string() }).parse(await response.json());
      // The token came straight from Google's token endpoint over TLS, with our client secret: that stands in
      // for its signature (OpenID Connect Core 3.1.3.7, point 6). Its claims are still checked.
      const claims = claimsSchema.parse(
        JSON.parse(Buffer.from(id_token.split('.')[1] ?? '', 'base64url').toString('utf8')),
      );
      if (claims.aud !== clientId) throw new Error('The ID token was issued for another client');
      if (claims.exp + skewSeconds <= clock.now().getTime() / 1000) throw new Error('The ID token is old');
      return {
        sub: claims.sub,
        email: claims.email.toLowerCase(),
        email_verified: claims.email_verified,
        name: claims.name,
        hosted_domain: claims.hd ?? null,
      };
    },
  };
}

/**
 * Whether Google runs the mailbox of the address. For any other address, a Google account only shows that
 * its owner once received a mail there, which may be another person by now.
 */
export const runsMailbox = (person: GooglePerson): boolean =>
  person.email_verified &&
  (person.hosted_domain !== null || /@(?:gmail|googlemail)\.com$/.test(person.email));
