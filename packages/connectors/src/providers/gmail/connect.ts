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
import type { ConnectorContext, ConsentConnect, GrantedResource } from '../../core/adapter.ts';
import type { OutgoingRequest } from '../../core/http.ts';
import { createOAuth } from '../../core/oauth.ts';
import { withToken } from '../google_search_console/google.ts';
import { addressSchema, api, historyIdSchema, problem, provider } from './client.ts';

const base = 'https://www.googleapis.com/auth/';
export const scope = {
  read: `${base}gmail.readonly`,
  send: `${base}gmail.send`,
  change: `${base}gmail.modify`,
} as const;

const oauth = createOAuth({
  provider,
  authorize_url: 'https://accounts.google.com/o/oauth2/v2/auth',
  token_url: 'https://oauth2.googleapis.com/token',
  scopes: [scope.read, scope.send],
  // Without the consent page Google gives no second refresh token.
  authorize_params: { access_type: 'offline', prompt: 'consent' },
  client_auth: 'form',
});
export const renew = oauth.renew;

const profileSchema = z.object({ emailAddress: addressSchema, historyId: historyIdSchema });

export async function readProfile(context: ConnectorContext, token: string | null = null) {
  const { body } = await context.http.send({
    url: `${api}/profile`,
    ...(token === null ? {} : withToken(token)),
    answer: profileSchema,
  });
  return { address: body.emailAddress, history_id: body.historyId };
}

export const resourceOf = (address: string): GrantedResource => ({
  ref: address,
  name: address,
  kind: 'mailbox',
});

/** `labels`: the organization turned on labels in Gmail, the one reason to ask for changing mail. */
export type GmailStart = Parameters<ConsentConnect['start']>[1] & { readonly labels?: boolean };

export const connect = {
  kind: 'oauth',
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
    return {
      credential,
      expires_at,
      // An app in testing: Google says when the consent ends, 7 days after it.
      ends_at,
      external_id: address,
      external_name: address,
      scopes,
      can_write: scopes.includes(scope.send),
      resources: [resourceOf(address)],
    };
  },
} satisfies ConsentConnect;

export function authorize(context: ConnectorContext, { headers }: OutgoingRequest): void {
  const { access_token } = z.object({ access_token: z.string().min(1) }).parse(context.credential);
  headers.set('authorization', `Bearer ${access_token}`);
}
