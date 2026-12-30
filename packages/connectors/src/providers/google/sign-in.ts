/**
 * How a customer's Google data is opened: with the consent of a person, or with a service account. Chapter 09 section 4: an account is connected with a person's consent, and in the
 * internal phase a service account that was added as a viewer works too.
 *
 * https://developers.google.com/identity/protocols/oauth2/web-server
 * https://developers.google.com/identity/protocols/oauth2/service-account
 *
 * There is no `revoke`. Google ends every scope that the person gave to the platform's project when one
 * token is revoked, and one app serves all of them: disconnecting Search Console would silently end
 * Analytics, Gmail and YouTube. The credential is deleted here, and the person can remove the app at Google.
 */
import { z } from 'zod';
import type {
  Connector,
  ConnectorContext,
  Credential,
  Grant,
  KeyConnect,
  Renewal,
} from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import type { OutgoingRequest } from '../../core/http.ts';
import { signJwt } from '../../core/jwt.ts';
import { createOAuth } from '../../core/oauth.ts';

const tokenUrl = 'https://oauth2.googleapis.com/token';
export const tokenHost = 'oauth2.googleapis.com';
/** Says whose Google account a consent is of. */
export const accountHost = 'openidconnect.googleapis.com';

/** What a sign-in opens, and what a person calls it. */
export interface Opened {
  /** Null, with `by_account`: the connection is that of the Google account, whatever it opens. */
  readonly external_id: string | null;
  readonly external_name: string;
  readonly resources: Grant['resources'];
}

/** Reads it with this token, before the credential is the connection's. */
export type Open = (context: ConnectorContext, token: string) => Promise<Opened>;

/** The file that Google gives with a new key of a service account. */
export const serviceAccountSchema = z.object({
  client_email: z.string().min(1),
  client_id: z.string().optional(),
  private_key: z.string().min(1),
  private_key_id: z.string().optional(),
});

const consentSchema = z.object({ access_token: z.string().min(1) });

/**
 * The number that Google never changes for an account. What the account opens would be no name for it: two
 * people of one organization often open the same site, and what one person opens changes from month to month.
 */
async function accountOf(context: ConnectorContext, token: string): Promise<string> {
  const { body } = await context.http.send({
    url: `https://${accountHost}/v1/userinfo`,
    ...withToken(token),
    answer: z.object({ sub: z.string().min(1) }),
  });
  return body.sub;
}

/** A token of an hour, for which the account signs that it asks. */
export const tokenOfServiceAccount = (
  context: ConnectorContext,
  account: z.infer<typeof serviceAccountSchema>,
  {
    provider,
    scopes,
    subject,
  }: { readonly provider: string; readonly scopes: readonly string[]; readonly subject?: string },
): Promise<string> =>
  context.mint(subject === undefined ? 'access_token' : `access_token:${subject}`, async () => {
    const now = context.clock.now().getTime();
    const issued = Math.floor(now / 1000);
    let assertion: string;
    try {
      assertion = signJwt({
        algorithm: 'RS256',
        private_key: account.private_key,
        ...(account.private_key_id === undefined ? {} : { key_id: account.private_key_id }),
        claims: {
          iss: account.client_email,
          scope: scopes.join(' '),
          aud: tokenUrl,
          ...(subject === undefined ? {} : { sub: subject }),
          iat: issued,
          exp: issued + 3600,
        },
      });
    } catch {
      throw new ConnectorError('credential_refused', 'The private key in the file cannot be read', {
        provider,
      });
    }
    const { body } = await context.http.send({
      method: 'POST',
      url: tokenUrl,
      form: { grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion },
      authorize: false,
      // It only asks: a second token takes nothing from the first.
      repeat: 'safe',
      answer: z.object({ access_token: z.string().min(1), expires_in: z.coerce.number().positive() }),
    });
    return { value: body.access_token, expires_at: new Date(now + body.expires_in * 1000) };
  });

/** The content of a key file that a person chose. */
export function readKeyFile(provider: string, given: string | undefined) {
  let file: unknown;
  try {
    file = JSON.parse(given ?? '');
  } catch {
    file = null;
  }
  const parsed = serviceAccountSchema.safeParse(file);
  if (parsed.success) return parsed.data;
  throw new ConnectorError('invalid', 'This is not the key file of a Google service account', { provider });
}

export function createGoogle(of: {
  readonly provider: string;
  readonly scope: string;
  readonly open: Open;
  /** Asks at the consent for the number of the account. The adapter then has `accountHost` in its hosts. */
  readonly by_account?: boolean;
}) {
  const { provider, open, by_account = false } = of;
  const scope = `https://www.googleapis.com/auth/${of.scope}`;
  const oauth = createOAuth({
    provider,
    authorize_url: 'https://accounts.google.com/o/oauth2/v2/auth',
    token_url: tokenUrl,
    // `openid` gives the number of the account, and neither its address nor its name.
    scopes: by_account ? [scope, 'openid'] : [scope],
    // Without the consent page Google gives no second refresh token. What was granted to another connection
    // is not asked for along with it (`include_granted_scopes`): each credential opens one thing.
    authorize_params: { access_type: 'offline', prompt: 'consent' },
    client_auth: 'form',
  });

  const tokenOfAccount = (context: ConnectorContext, account: z.infer<typeof serviceAccountSchema>) =>
    tokenOfServiceAccount(context, account, { provider, scopes: [scope] });

  /** Nothing of the key ends by itself. */
  const serviceAccount: KeyConnect = {
    kind: 'key',
    fields: [{ name: 'key_file', label: 'Key file of the service account', secret: true, required: true }],
    async accept(context, { values }) {
      const account = readKeyFile(provider, values.key_file);
      const { resources } = await open(context, await tokenOfAccount(context, account));
      return {
        credential: account,
        expires_at: null,
        ends_at: null,
        external_id: account.client_email,
        external_name: account.client_email,
        scopes: [scope],
        can_write: false,
        resources,
      };
    },
  };

  const connect: Extract<Connector['connect'], { kind: 'oauth' | 'app_install' }> = {
    kind: 'oauth',
    start: async (context, given) =>
      oauth.start(context, { redirect_uri: given.redirect_uri, state: given.state }),
    async finish(context, given) {
      const { credential, expires_at, ends_at, scopes } = await oauth.finish(context, given);
      if (!scopes.includes(scope)) {
        throw new ConnectorError('forbidden', 'The permission to read was not given on the consent page', {
          provider,
        });
      }
      if (credential.refresh_token === null) {
        throw new ConnectorError('forbidden', 'Google gave access for one hour only. Connect again', {
          provider,
        });
      }
      const opened = await open(context, credential.access_token);
      const external_id = opened.external_id ?? (await accountOf(context, credential.access_token));
      return { ...opened, external_id, credential, expires_at, ends_at, scopes, can_write: false };
    },
  };

  return {
    connect,
    serviceAccount,
    async authorize(context: ConnectorContext, { headers }: OutgoingRequest): Promise<void> {
      const account = serviceAccountSchema.safeParse(context.credential);
      const token = account.success
        ? await tokenOfAccount(context, account.data)
        : consentSchema.parse(context.credential).access_token;
      headers.set('authorization', `Bearer ${token}`);
    },
    renew: (context: ConnectorContext, held: { readonly ends_at: Date | null }): Promise<Renewal> => {
      // A service account signs a new token by itself, and its key stays what it is.
      const isAccount = serviceAccountSchema.safeParse(context.credential).success;
      const same = { credential: context.credential as Credential, expires_at: null, ends_at: held.ends_at };
      return isAccount ? Promise.resolve(same) : oauth.renew(context, held);
    },
  };
}

/** For a request that is made while connecting, with a token that is no connection's yet. */
export const withToken = (token: string | null) =>
  token === null ? {} : { headers: { authorization: `Bearer ${token}` }, authorize: false };

/** What a check says of a capability: Google's refusal of it, and any other failure as it is. */
export async function tried(work: () => Promise<unknown>) {
  try {
    await work();
    return { state: 'works' } as const;
  } catch (error) {
    if (error instanceof ConnectorError && ['forbidden', 'not_found'].includes(error.kind)) {
      return { state: 'refused', reason: error.message } as const;
    }
    throw error;
  }
}
