/**
 * How Gmail is spoken to: its addresses, its errors, and which answers are kept. Chapter 04 section 6,
 * chapter 14 section 4, chapter 24 sections 2 and 10.1.
 *
 * https://developers.google.com/workspace/gmail/api/reference/rest
 * https://developers.google.com/workspace/gmail/api/guides/handle-errors
 * https://developers.google.com/workspace/gmail/api/reference/quota
 */
import { z } from 'zod';
import type { ConnectorContext } from '../../core/adapter.ts';
import { ConnectorError, type ConnectorErrorKind } from '../../core/errors.ts';
import type { FailedAnswer, ReadError } from '../../core/http.ts';
import { readGoogleError } from '../google/errors.ts';
import { serviceAccountSchema, tokenOfServiceAccount, withToken } from '../google/sign-in.ts';

export const provider = 'gmail';
export const hosts = ['gmail.googleapis.com', 'oauth2.googleapis.com'] as const;
export const api = 'https://gmail.googleapis.com/gmail/v1/users/me';
export const tokenUrl = 'https://oauth2.googleapis.com/token';
export const fullMailScope = 'https://mail.google.com/';

export const problem = (kind: ConnectorErrorKind, message: string) =>
  new ConnectorError(kind, message, { provider });

/** Gmail's own ids are short words of hexadecimal digits. This keeps them inside one part of an address. */
export const idSchema = z.string().regex(/^[\w-]{1,64}$/);
/** The number of a change, which has more digits than a JavaScript number keeps. */
export const historyIdSchema = z.string().regex(/^\d{1,20}$/);
/** Written with its angle brackets, as the header `Message-ID` has it. */
export const mailIdSchema = z.string().regex(/^<[^<>\s]{1,900}>$/);
export const addressSchema = z.email().max(254).toLowerCase();

/** The mailbox of this connection: its `external_id`. */
export function mailboxOf({ connection }: ConnectorContext): string {
  const address = connection?.external_id;
  if (address == null) throw problem('not_connected', 'No mailbox is connected');
  return address;
}

export const delegatedAccountSchema = serviceAccountSchema.extend({
  subject: addressSchema,
  scopes: z.array(z.string()).min(1),
});
export const oauthTokenSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().nullable().optional(),
  client_id: z.string().min(1).optional(),
  client_secret: z.string().min(1).optional(),
});

/** Resolves the bearer token for either a delegated Workspace service account or an OAuth mailbox credential. */
export async function tokenOf(context: ConnectorContext): Promise<string> {
  const delegated = delegatedAccountSchema.safeParse(context.credential);
  if (delegated.success) {
    return tokenOfServiceAccount(context, delegated.data, {
      provider,
      scopes: delegated.data.scopes,
      subject: delegated.data.subject,
    });
  }
  return oauthTokenSchema.parse(context.credential).access_token;
}

/**
 * For an answer with the text of a mail in it. The host keeps no raw copy of such an answer, so other
 * people's mail is only where the job puts it, and a sign-in code is nowhere (chapter 24 section 10.1).
 */
export const unkept = async (context: ConnectorContext) => withToken(await tokenOf(context));

/** The code of the error when the day's own sending limit of the account is reached. */
export const sendingLimit = 'mail_sending_limit';

/** "User-rate limit exceeded.  Retry after 2027-01-13T09:00:00.000Z". Gmail says it in words alone. */
function retryAfter(message: string): Date | null {
  const [, at] = /retry after (\d{4}-\d\d-\d\dT[\d:.]+Z)/i.exec(message) ?? [];
  const time = Date.parse(at ?? '');
  return Number.isNaN(time) ? null : new Date(time);
}

export function readGmailError(answer: FailedAnswer): ReadError | null {
  const read = readGoogleError(answer);
  if (read === null) return null;
  const { message = '', code } = read;
  const at = retryAfter(message);
  const about = { ...read, ...(at === null ? {} : { retry_at: at }) };
  if (/mail sending|sending (?:limit|quota)/i.test(message)) {
    // `invalid`, for the connection is well: replies are read on while nothing more may be sent.
    return { ...about, kind: 'invalid', code: sendingLimit };
  }
  if (/mail service not enabled/i.test(message)) {
    return { ...about, kind: 'forbidden', message: 'This Google account has no Gmail' };
  }
  if (/pub\/?sub|topicname/i.test(message)) {
    // The address of our own notices is wrong, which says nothing about the mailbox.
    return { ...about, kind: 'invalid', code: 'push_topic' };
  }
  if (code === 'domainPolicy') {
    return {
      ...about,
      kind: 'forbidden',
      message: 'The administrator of this domain does not allow the app',
    };
  }
  return about;
}
