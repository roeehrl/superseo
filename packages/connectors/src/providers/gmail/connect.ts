/**
 * Connecting a mailbox: a person's consent through the platform's one Google app. Chapter 14 section 4.1:
 * reading and sending, and changing mail only where the organization turned on labels in Gmail.
 *
 * https://developers.google.com/identity/protocols/oauth2/web-server
 * https://developers.google.com/workspace/gmail/api/auth/scopes
 *
 * There is no `revoke`. Google ends all that a person gave to the platform's project when one token is revoked,
 * and that would silently end their Search Console and their Analytics. `users.stop` ends the notices of the
 * whole mailbox, which another organization may have connected too. So the credential is deleted here, the watch
 * is not renewed and ends by itself within 7 days, and the person can remove the app at Google.
 */
import { z } from 'zod';
import type {
  ConnectorContext,
  ConsentConnect,
  Credential,
  Grant,
  GrantedResource,
  KeyField,
  Renewal,
} from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import type { OutgoingRequest } from '../../core/http.ts';
import { createOAuth } from '../../core/oauth.ts';
import { readKeyFile, tokenOfServiceAccount, withToken } from '../google/sign-in.ts';
import {
  addressSchema,
  api,
  delegatedAccountSchema,
  fullMailScope,
  historyIdSchema,
  oauthTokenSchema,
  problem,
  provider,
  tokenOf,
  tokenUrl,
} from './client.ts';

const base = 'https://www.googleapis.com/auth/';
export const scope = {
  read: `${base}gmail.readonly`,
  send: `${base}gmail.send`,
  change: `${base}gmail.modify`,
} as const;

const oauth = createOAuth({
  provider,
  authorize_url: 'https://accounts.google.com/o/oauth2/v2/auth',
  token_url: tokenUrl,
  scopes: [scope.read, scope.send],
  // Without the consent page Google gives no second refresh token.
  authorize_params: { access_type: 'offline', prompt: 'consent' },
  client_auth: 'form',
});

const appClientSchema = z.object({ client_id: z.string().min(1), client_secret: z.string().min(1) });
const tokensSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  expires_in: z.coerce.number().positive().optional(),
  refresh_token_expires_in: z.coerce.number().positive().optional(),
  scope: z.string().optional(),
});

async function exchangeRefreshToken(
  context: ConnectorContext,
  params: {
    readonly refresh_token: string;
    readonly client_id: string;
    readonly client_secret: string;
    readonly is_custom_client: boolean;
  },
) {
  const { refresh_token, client_id, client_secret, is_custom_client } = params;
  try {
    const { body } = await context.http.send({
      method: 'POST',
      url: tokenUrl,
      authorize: false,
      form: { grant_type: 'refresh_token', refresh_token, client_id, client_secret },
      answer: tokensSchema,
    });
    const now = context.clock.now().getTime();
    const after = (seconds: number | undefined) =>
      seconds === undefined ? null : new Date(now + seconds * 1000);
    return {
      access_token: body.access_token,
      refresh_token: body.refresh_token ?? refresh_token,
      expires_at: after(body.expires_in),
      ends_at: after(body.refresh_token_expires_in),
      scopes: body.scope?.split(/[\s,]+/).filter((one) => one !== '') ?? [],
    };
  } catch (error) {
    if (
      is_custom_client &&
      error instanceof ConnectorError &&
      (error.kind === 'app_refused' ||
        error.code === 'invalid_client' ||
        error.code === 'unauthorized_client')
    ) {
      throw problem(
        'credential_refused',
        `The OAuth client credentials or refresh token were refused: ${error.message}`,
      );
    }
    throw error;
  }
}

export async function renew(
  context: ConnectorContext,
  held: { readonly ends_at: Date | null },
): Promise<Renewal> {
  if (delegatedAccountSchema.safeParse(context.credential).success) {
    return { credential: context.credential as Credential, expires_at: null, ends_at: held.ends_at };
  }
  const parsed = oauthTokenSchema.safeParse(context.credential);
  if (
    parsed.success &&
    parsed.data.client_id !== undefined &&
    parsed.data.client_secret !== undefined &&
    parsed.data.refresh_token != null
  ) {
    const { client_id, client_secret, refresh_token } = parsed.data;
    const tokens = await exchangeRefreshToken(context, {
      refresh_token,
      client_id,
      client_secret,
      is_custom_client: true,
    });
    return {
      credential: {
        ...context.credential,
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token,
        client_id,
        client_secret,
      },
      expires_at: tokens.expires_at,
      ends_at: tokens.ends_at ?? held.ends_at,
    };
  }
  return oauth.renew(context, held);
}

const programmaticFields: readonly KeyField[] = [
  { name: 'mailbox', label: 'Mailbox email address', secret: false, required: false },
  { name: 'key_file', label: 'Key file of the service account', secret: true, required: false },
  { name: 'refresh_token', label: 'OAuth refresh token', secret: true, required: false },
  { name: 'client_id', label: 'OAuth client ID (optional)', secret: false, required: false },
  { name: 'client_secret', label: 'OAuth client secret (optional)', secret: true, required: false },
];

const profileSchema = z.object({ emailAddress: addressSchema, historyId: historyIdSchema });

export async function readProfile(context: ConnectorContext, token: string | null = null) {
  const { body } = await context.http.send({
    url: `${api}/profile`,
    ...(token === null ? {} : withToken(token)),
    answer: profileSchema,
  });
  return { address: body.emailAddress, history_id: body.historyId };
}

export const resourceOf = (address: string, displayName = ''): GrantedResource => ({
  ref: address,
  name: displayName.trim() !== '' ? `${displayName.trim()} <${address}>` : address,
  kind: 'mailbox',
});

async function readSendAs(
  context: ConnectorContext,
  primaryAddress: string,
  token: string | null = null,
): Promise<GrantedResource[]> {
  try {
    const { body } = await context.http.send({
      url: `${api}/settings/sendAs`,
      query: { fields: 'sendAs(sendAsEmail,displayName,isPrimary,verificationStatus)' },
      ...(token === null ? {} : withToken(token)),
      answer: z.object({
        sendAs: z
          .array(
            z.object({
              sendAsEmail: z.string(),
              displayName: z.string().default(''),
              isPrimary: z.boolean().default(false),
              verificationStatus: z.string().optional(),
            }),
          )
          .default([]),
      }),
    });
    const verified = body.sendAs
      .filter(
        (one) =>
          one.isPrimary || one.verificationStatus === undefined || one.verificationStatus === 'accepted',
      )
      .map((one) => resourceOf(one.sendAsEmail.toLowerCase(), one.displayName));
    return verified.length > 0 ? verified : [resourceOf(primaryAddress)];
  } catch {
    return [resourceOf(primaryAddress)];
  }
}

/** `labels`: the organization turned on labels in Gmail, the one reason to ask for changing mail. */
export type GmailStart = Parameters<ConsentConnect['start']>[1] & { readonly labels?: boolean };

export const connect = {
  kind: 'oauth',
  fields: programmaticFields,
  async start(context: ConnectorContext, given: GmailStart) {
    const { redirect_uri, state, can_write, labels = false } = given;
    const scopes = [scope.read, ...(can_write ? [scope.send] : []), ...(labels ? [scope.change] : [])];
    const { url, keep } = oauth.start(context, { redirect_uri, state, scopes });
    return { url, keep: { ...keep, asked: scopes } };
  },
  async finish(context: ConnectorContext, given: Parameters<ConsentConnect['finish']>[1]) {
    const { credential, expires_at, ends_at, scopes } = await oauth.finish(context, given);
    const { asked } = z.object({ asked: z.array(z.string()).default([]) }).parse(context.credential);
    const missing = [scope.read, ...asked].find((wanted) => !scopes.includes(wanted));
    if (missing !== undefined) {
      // A person can untick one line of Google's page.
      const what = { [scope.read]: 'read', [scope.send]: 'send', [scope.change]: 'label' }[missing];
      throw problem('forbidden', `The permission to ${what ?? 'use'} mail was not given on the consent page`);
    }
    if (credential.refresh_token === null) {
      throw problem('forbidden', 'Google gave access for one hour only. Connect again');
    }
    const { address } = await readProfile(context, credential.access_token);
    const resources = await readSendAs(context, address, credential.access_token);
    return {
      credential_kind: 'oauth',
      credential,
      expires_at,
      // An app in testing: Google says when the consent ends, 7 days after it.
      ends_at,
      external_id: address,
      external_name: address,
      scopes,
      can_write: scopes.includes(scope.send),
      resources,
    };
  },
  async accept(
    context: ConnectorContext,
    { values, can_write }: { readonly values: Readonly<Record<string, string>>; readonly can_write: boolean },
  ): Promise<Grant> {
    const keyFile = values.key_file?.trim() ?? '';
    const refreshToken = values.refresh_token?.trim() ?? '';
    const hasKeyFile = keyFile !== '';
    const hasRefreshToken = refreshToken !== '';
    if (hasKeyFile === hasRefreshToken) {
      throw problem(
        'invalid',
        hasKeyFile
          ? 'Provide either a service account key file or an OAuth refresh token, not both'
          : 'Provide either a service account key file (with mailbox address) or an OAuth refresh token',
      );
    }

    if (hasKeyFile) {
      const mailboxParsed = addressSchema.safeParse(values.mailbox?.trim() ?? '');
      if (!mailboxParsed.success) {
        throw problem(
          'invalid',
          'Enter the Google Workspace mailbox email address to delegate, such as outreach@example.com',
        );
      }
      const account = readKeyFile(provider, keyFile);
      const wantedScopes = [scope.read, ...(can_write ? [scope.send] : [])];
      let token: string;
      try {
        token = await tokenOfServiceAccount(context, account, {
          provider,
          scopes: wantedScopes,
          subject: mailboxParsed.data,
        });
      } catch (error) {
        if (
          error instanceof ConnectorError &&
          (error.code === 'unauthorized_client' || error.kind === 'app_refused')
        ) {
          throw problem(
            'forbidden',
            `Authorize service account ${account.client_id ?? account.client_email} in Google Workspace Admin → Security → API controls → Domain-wide delegation for scopes: ${wantedScopes.join(', ')}`,
          );
        }
        throw error;
      }
      const { address } = await readProfile(context, token);
      if (address.toLowerCase() !== mailboxParsed.data) {
        throw problem('invalid', `The delegated token opened ${address}, not ${mailboxParsed.data}`);
      }
      const resources = await readSendAs(context, address, token);
      return {
        credential_kind: 'service_account',
        credential: { ...account, subject: address, scopes: wantedScopes },
        expires_at: null,
        ends_at: null,
        external_id: address,
        external_name: address,
        scopes: wantedScopes,
        can_write,
        resources,
      };
    }

    const customId = values.client_id?.trim() ?? '';
    const customSecret = values.client_secret?.trim() ?? '';
    if ((customId === '') !== (customSecret === '')) {
      throw problem(
        'invalid',
        'Provide both client_id and client_secret, or leave both empty to use the platform Google OAuth app',
      );
    }
    const is_custom_client = customId !== '' && customSecret !== '';
    const client = is_custom_client
      ? { client_id: customId, client_secret: customSecret }
      : appClientSchema.parse(context.app);
    const tokens = await exchangeRefreshToken(context, {
      refresh_token: refreshToken,
      client_id: client.client_id,
      client_secret: client.client_secret,
      is_custom_client,
    });
    const grantedScopes =
      tokens.scopes.length > 0 ? tokens.scopes : [scope.read, ...(can_write ? [scope.send] : [])];
    const hasRead = grantedScopes.includes(scope.read) || grantedScopes.includes(fullMailScope);
    const hasSend = grantedScopes.includes(scope.send) || grantedScopes.includes(fullMailScope);
    if (!hasRead) {
      throw problem('forbidden', 'The refresh token does not include permission to read Gmail');
    }
    if (can_write && !hasSend) {
      throw problem('forbidden', 'The refresh token does not include permission to send Gmail');
    }
    const { address } = await readProfile(context, tokens.access_token);
    const resources = await readSendAs(context, address, tokens.access_token);
    const expectedMailbox = values.mailbox?.trim().toLowerCase() ?? '';
    const matchedAlias =
      expectedMailbox !== '' && resources.some((one) => one.ref.toLowerCase() === expectedMailbox);
    if (expectedMailbox !== '' && address.toLowerCase() !== expectedMailbox && !matchedAlias) {
      throw problem('invalid', `The refresh token opened ${address}, not ${expectedMailbox}`);
    }
    const chosenAddress = matchedAlias ? expectedMailbox : address;
    return {
      credential_kind: 'oauth',
      credential: {
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token,
        ...(is_custom_client ? { client_id: client.client_id, client_secret: client.client_secret } : {}),
      },
      expires_at: tokens.expires_at,
      ends_at: tokens.ends_at,
      external_id: address,
      external_name: chosenAddress,
      scopes: grantedScopes,
      can_write: can_write && hasSend,
      resources,
    };
  },
} satisfies ConsentConnect;

export async function authorize(context: ConnectorContext, { headers }: OutgoingRequest): Promise<void> {
  headers.set('authorization', `Bearer ${await tokenOf(context)}`);
}
