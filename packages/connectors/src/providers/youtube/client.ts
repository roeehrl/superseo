/**
 * How YouTube is spoken to and connected: a person's consent through the platform's one Google app. Chapter
 * 04 section 4, chapter 13 section 4.1.
 *
 * https://developers.google.com/youtube/v3/docs
 * https://developers.google.com/youtube/v3/docs/errors
 * https://developers.google.com/identity/protocols/oauth2/web-server
 *
 * There is no `revoke`, as for every connection through the Google app: Google ends all that a person gave to
 * the platform's project when one token is revoked, and that would silently end their Search Console, their
 * Analytics and their mailbox. The credential is deleted here, and the person can remove the app at Google.
 */
import { z } from 'zod';
import type { ConnectorContext, ConsentConnect } from '../../core/adapter.ts';
import { ConnectorError, type ConnectorErrorKind, isConnectorError } from '../../core/errors.ts';
import { moment } from '../../core/fields.ts';
import type { FailedAnswer, OutgoingRequest, ReadError } from '../../core/http.ts';
import { createOAuth } from '../../core/oauth.ts';
import { nextPacificMidnight, readGoogleError } from '../google/errors.ts';
import { withToken } from '../google/sign-in.ts';

export const provider = 'youtube';
export const api = 'https://youtube.googleapis.com/youtube/v3';
export const uploadUrl = 'https://www.googleapis.com/upload/youtube/v3/videos';
export const hosts = ['youtube.googleapis.com', 'www.googleapis.com', 'oauth2.googleapis.com'] as const;
export const site = 'https://www.youtube.com';

/** `comments` opens the reads that need a sign-in as well. A narrower one for them alone is not in the design. */
export const scope = {
  upload: 'https://www.googleapis.com/auth/youtube.upload',
  comments: 'https://www.googleapis.com/auth/youtube.force-ssl',
} as const;

export const problem = (kind: ConnectorErrorKind, message: string) =>
  new ConnectorError(kind, message, { provider });

const oauth = createOAuth({
  provider,
  authorize_url: 'https://accounts.google.com/o/oauth2/v2/auth',
  token_url: 'https://oauth2.googleapis.com/token',
  scopes: [scope.comments, scope.upload],
  // Without the consent page Google gives no second refresh token.
  authorize_params: { access_type: 'offline', prompt: 'consent' },
  client_auth: 'form',
});
export const renew = oauth.renew;

// ------------------------------------------------------------------------------------------------- channel

/** YouTube writes its numbers as text. */
export const numberText = z
  .string()
  .regex(/^\d+$/)
  .transform((given) => Number(given));

const channelSchema = z.object({
  id: z.string().min(1),
  snippet: z.object({
    title: z.string(),
    description: z.string().optional(),
    /** The handle, with its @, or an older name of its own. */
    customUrl: z.string().optional(),
    publishedAt: moment,
  }),
  contentDetails: z.object({ relatedPlaylists: z.object({ uploads: z.string().min(1) }) }),
  statistics: z.object({
    viewCount: numberText.optional(),
    subscriberCount: numberText.optional(),
    hiddenSubscriberCount: z.boolean().optional(),
    videoCount: numberText.optional(),
  }),
});
export type Channel = z.infer<typeof channelSchema>;

/** The channel of whoever signed in. A Google account may have none. */
export async function readChannel(context: ConnectorContext, token: string | null = null): Promise<Channel> {
  const { body } = await context.http.send({
    url: `${api}/channels`,
    query: { part: 'snippet,contentDetails,statistics', mine: true },
    answer: z.object({
      // The list is left out when there is none.
      pageInfo: z.object({ totalResults: z.number() }).optional(),
      items: z.array(channelSchema).optional(),
    }),
    ...withToken(token),
  });
  const [channel] = body.items ?? [];
  if (channel === undefined) throw problem('forbidden', 'This Google account has no YouTube channel');
  return channel;
}

export const channelName = ({ snippet }: Channel) =>
  snippet.customUrl?.startsWith('@') === true ? snippet.customUrl : snippet.title;

export const channelId = (context: ConnectorContext): string => {
  const id = context.connection?.external_id;
  if (id == null) throw problem('not_connected', 'YouTube is not connected');
  return id;
};

// ---------------------------------------------------------------------------------------------- connecting

export const connect: ConsentConnect = {
  kind: 'oauth',
  async start(context, { redirect_uri, state, can_write }) {
    const scopes = can_write ? [scope.comments, scope.upload] : [scope.comments];
    const { url, keep } = oauth.start(context, { redirect_uri, state, scopes });
    return { url, keep: { ...keep, can_write } };
  },
  async finish(context, given) {
    const { credential, expires_at, ends_at, scopes } = await oauth.finish(context, given);
    // Each permission has a box of its own on Google's page. Without the upload the rest still works.
    if (!scopes.includes(scope.comments)) {
      throw problem('forbidden', 'The permission for YouTube was not given on the consent page');
    }
    if (credential.refresh_token === null) {
      throw problem('forbidden', 'Google gave access for one hour only. Connect again');
    }
    const channel = await readChannel(context, credential.access_token);
    return {
      credential,
      expires_at,
      ends_at,
      external_id: channel.id,
      external_name: channelName(channel),
      scopes,
      can_write: z.object({ can_write: z.boolean() }).safeParse(context.credential).data?.can_write ?? false,
      resources: [],
    };
  },
};

// ------------------------------------------------------------------------------------------------- requests

const keyHeader = 'x-goog-api-key';

/**
 * The key of the platform's Google project, for a look at YouTube as nobody in particular. Null when the
 * platform's owner has set none (`api_key` beside the client, by `connector.key_set` of `google`).
 */
export function asStranger(context: ConnectorContext): Readonly<Record<string, string>> | null {
  const { api_key } = context.app;
  return typeof api_key === 'string' && api_key !== '' ? { [keyHeader]: api_key } : null;
}

export function authorize({ credential }: ConnectorContext, { headers }: OutgoingRequest): void {
  if (headers.has(keyHeader)) return;
  const { access_token } = z.object({ access_token: z.string().min(1) }).parse(credential);
  headers.set('authorization', `Bearer ${access_token}`);
}

/**
 * The searches and the uploads of a day have a quota of their own each, which all organizations share, and
 * the 10,000 units of everything else are not touched when one is used up. `quota_spent` would hold back the
 * whole connection until midnight. So this is told as our own pace is: with its moment, and as no news about
 * the connection. https://developers.google.com/youtube/v3/determine_quota_cost
 */
export async function withQuotaOfItsOwn<Result>(what: string, work: () => Promise<Result>): Promise<Result> {
  try {
    return await work();
  } catch (error) {
    // The channel's own limit of uploads is no quota of the platform.
    if (!isConnectorError(error, 'quota_spent') || error.code === 'uploadLimitExceeded') throw error;
    throw new ConnectorError('rate_limited', `YouTube takes no more ${what} of the platform today`, {
      provider,
      happened: error.happened,
      ...(error.retry_at === null ? {} : { retry_at: error.retry_at }),
      ...(error.code === null ? {} : { code: error.code }),
    });
  }
}

/**
 * The bare reason `forbidden` of a comment or a thread is about that one: its video is private or for
 * members, or it cannot be found. A permission that is missing, and an account that may not comment, have
 * reasons of their own. https://developers.google.com/youtube/v3/docs/errors
 */
export async function aboutComment<Result>(
  kind: 'not_found' | 'invalid',
  work: () => Promise<Result>,
): Promise<Result> {
  try {
    return await work();
  } catch (error) {
    if (!isConnectorError(error, 'forbidden') || error.code !== 'forbidden') throw error;
    const { message, code, happened, status } = error;
    throw new ConnectorError(kind, message, {
      provider,
      code,
      happened,
      ...(status === null ? {} : { status }),
    });
  }
}

/** What YouTube refuses about one video or one comment. The credential and the permission are good. */
const kinds: Readonly<Record<string, ConnectorErrorKind>> = {
  commentsDisabled: 'invalid',
  operationNotSupported: 'invalid',
  // A Google account with no channel, which YouTube answers with 401.
  youtubeSignupRequired: 'forbidden',
  API_KEY_INVALID: 'app_refused',
  API_KEY_EXPIRED: 'app_refused',
  API_KEY_SERVICE_BLOCKED: 'app_refused',
  API_KEY_IP_ADDRESS_BLOCKED: 'app_refused',
  API_KEY_HTTP_REFERRER_BLOCKED: 'app_refused',
  keyInvalid: 'app_refused',
  keyExpired: 'app_refused',
};

export function readError(answer: FailedAnswer): ReadError | null {
  const read = readGoogleError(answer);
  if (read === null) return null;
  // Some of the messages have links and other HTML in them.
  const about =
    read.message === undefined ? read : { ...read, message: read.message.replace(/<[^>]*>/g, '') };
  const { code = '' } = read;
  if (code === 'quotaExceeded') {
    // The units of the project, which are given anew at midnight in California.
    const now = Date.parse(answer.headers.get('date') ?? '');
    return {
      ...about,
      kind: 'quota_spent',
      ...(Number.isNaN(now) ? {} : { retry_at: nextPacificMidnight(new Date(now)) }),
    };
  }
  // The channel's own limit of uploads in a day. YouTube does not say when the next one may come.
  if (code === 'uploadLimitExceeded') {
    const { retry_at: _, ...rest } = about;
    return { ...rest, kind: 'quota_spent' };
  }
  const kind = kinds[code];
  return kind === undefined ? about : { ...about, kind };
}
