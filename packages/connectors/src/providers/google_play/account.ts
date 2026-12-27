/**
 * The service account that a customer invites into Play Console, and how Google says what went wrong.
 * Chapter 11 section 4.1. What it may do is set in Play Console, by the permissions of the invitation, and
 * not by these scopes: each API has one, and `androidpublisher` is the same for reading and for writing.
 *
 * The account belongs to a Google Cloud project of the customer. So an API that is switched off there is
 * theirs to switch on, and Google's own words say where.
 *
 * https://developers.google.com/identity/protocols/oauth2/service-account
 * https://developers.google.com/android-publisher/getting_started
 */
import { z } from 'zod';
import {
  type ConnectorContext,
  type Credential,
  type Grant,
  type GrantedResource,
  type KeyConnect,
  type ReadOperation,
  read,
  type WriteOperation,
  write,
} from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import type { FailedAnswer, OutgoingRequest, ReadError } from '../../core/http.ts';
import { signJwt } from '../../core/jwt.ts';
import { readOAuthError } from '../../core/oauth.ts';
import { readGoogleError } from '../google_search_console/google.ts';

export const provider = 'google_play';
export const publisherHost = 'androidpublisher.googleapis.com';
export const reportingHost = 'playdeveloperreporting.googleapis.com';
export const storageHost = 'storage.googleapis.com';
export const tokenHost = 'oauth2.googleapis.com';

export const applications = `https://${publisherHost}/androidpublisher/v3/applications`;
const tokenUrl = `https://${tokenHost}/token`;

/** Listings and reviews, the vitals, and the monthly files. Each is the narrowest scope of its API. */
export const scopes = ['androidpublisher', 'playdeveloperreporting', 'devstorage.read_only'].map(
  (name) => `https://www.googleapis.com/auth/${name}`,
);

/** `com.example.app`. It is a part of every address, so nothing else is let through. */
export const packageName = z.string().regex(/^[A-Za-z]\w*(?:\.[A-Za-z]\w*)+$/, 'This is no package name');

const keyFileSchema = z.object({
  client_email: z.string().min(1),
  private_key: z.string().min(1),
  private_key_id: z.string().optional(),
});
const accountSchema = keyFileSchema.extend({ reports_bucket: z.string().nullable() });
type Account = z.infer<typeof keyFileSchema>;

export const publicFields = ['client_email', 'private_key_id', 'reports_bucket'] as const;

/** A token of an hour, for which the account signs that it asks. */
async function askForToken(context: ConnectorContext, account: Account) {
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
}

const tokenOf = (context: ConnectorContext, account: Account) =>
  context.mint('access_token', () => askForToken(context, account));

export async function authorize(context: ConnectorContext, { headers }: OutgoingRequest): Promise<void> {
  const token = await tokenOf(context, accountSchema.parse(context.credential));
  headers.set('authorization', `Bearer ${token}`);
}

/**
 * Signs in before the work begins. Inside a request that is sent again, a token that cannot be had would be
 * asked for three times at each of its tries.
 */
export async function signIn(context: ConnectorContext): Promise<void> {
  await tokenOf(context, accountSchema.parse(context.credential));
}
export const readSignedIn = <Args, Answer>(operation: ReadOperation<Args, Answer>) =>
  read({
    ...operation,
    async run(context, args) {
      await signIn(context);
      return operation.run(context, args);
    },
  });

/**
 * Runs the part of a write that changes nothing anybody sees. A call of it whose answer was lost leaves
 * nothing to look for, so the host may take the write as not done.
 */
export async function beforeItCounts<Result>(work: () => Promise<Result>): Promise<Result> {
  try {
    return await work();
  } catch (error) {
    if (!(error instanceof ConnectorError) || error.happened === 'no') throw error;
    const { kind, message, status, retry_at, code } = error;
    throw new ConnectorError(kind, message, {
      provider,
      happened: 'no',
      ...(status === null ? {} : { status }),
      ...(retry_at === null ? {} : { retry_at }),
      ...(code === null ? {} : { code }),
    });
  }
}

export const writeSignedIn = <Args, Answer>(operation: WriteOperation<Args, Answer>) =>
  write({
    ...operation,
    async run(context, args, at) {
      await beforeItCounts(() => signIn(context));
      return operation.run(context, args, at);
    },
  });

/** The bucket of the monthly files, which no API names: a person copies its address in Play Console. */
export function bucketOf({ credential }: ConnectorContext): string | null {
  return accountSchema.parse(credential).reports_bucket;
}

/** `gs://pubsite_prod_rev_0123/stats/`, the same as an address of the web, or the name alone. */
const readBucket = (typed: string): string | null =>
  /(?:^|\/)(pubsite_prod_(?:rev_)?\d+)(?:\/|$)/.exec(typed.trim())?.[1] ?? null;

/** Reads the apps that the account sees, with this token, before the credential is the connection's. */
type ReadApps = (context: ConnectorContext, token: string) => Promise<readonly GrantedResource[]>;

export const createConnect = (readApps: ReadApps): KeyConnect => ({
  kind: 'key',
  fields: [
    { name: 'key_file', label: 'Key file of the service account', secret: true, required: true },
    {
      name: 'reports_bucket',
      label: 'Cloud Storage URI of the monthly reports',
      secret: false,
      // Without it everything works but the monthly files, and the check says so.
      required: false,
    },
  ],
  async accept(context, { values, can_write }): Promise<Grant> {
    const invalid = (message: string) => new ConnectorError('invalid', message, { provider });
    let file: unknown;
    try {
      file = JSON.parse(values.key_file ?? '');
    } catch {
      file = null;
    }
    const parsed = keyFileSchema.safeParse(file);
    if (!parsed.success) throw invalid('This is not the key file of a Google service account');
    const typed = values.reports_bucket?.trim() ?? '';
    const reports_bucket = typed === '' ? null : readBucket(typed);
    if (typed !== '' && reports_bucket === null) {
      throw invalid('The Cloud Storage URI begins with gs://pubsite_prod_ and is copied in Play Console');
    }
    const account = parsed.data;
    const resources = await readApps(context, await tokenOf(context, account));
    const [first] = resources;
    if (first === undefined) {
      throw new ConnectorError(
        'forbidden',
        `${account.client_email} sees no app. Invite it in Users and permissions of Play Console`,
        { provider },
      );
    }
    const others = resources.length - 1;
    const credential: Credential = { ...account, reports_bucket };
    return {
      credential,
      // The key of a service account does not end by itself, and a token is made from it when one is needed.
      expires_at: null,
      ends_at: null,
      external_id: account.client_email,
      external_name: others === 0 ? first.name : `${first.name} and ${others} more`,
      scopes,
      can_write,
      resources,
    };
  },
});

// --------------------------------------------------------------------------------------------------- errors

const messageSchema = z.object({ error: z.object({ message: z.string() }) });

/** What Play Console, another program or a newer edit of the same account did to the edit in the meantime. */
const editIsGone = /\bedit\b.*(?:deleted|expired|already been committed|new edit)|outside of this edit/i;

export function readError(answer: FailedAnswer): ReadError | null {
  const ofToken = readOAuthError(answer);
  if (ofToken !== null) {
    // The account is the customer's and no app of the platform.
    return ofToken.kind === 'app_refused' ? { ...ofToken, kind: 'credential_refused' } : ofToken;
  }
  const read = readGoogleError(answer);
  const message = messageSchema.safeParse(answer.body).data?.error.message ?? '';
  if (read === null) return null;
  if (read.kind === 'app_refused') return { ...read, kind: 'forbidden', message };
  if (read.kind !== undefined) return read;
  // The Developer API answers 401 to an account that is good and lacks the permission.
  if (read.code === 'permissionDenied' || /insufficient permissions/i.test(message)) {
    return { ...read, kind: 'forbidden' };
  }
  if (read.code === 'CHANGES_ALREADY_IN_REVIEW') {
    return {
      kind: 'in_progress',
      code: read.code,
      message:
        'Google is reviewing changes of this app already, and took nothing now. Ask again when that is over',
    };
  }
  if (/changesNotSentForReview/.test(message)) {
    return {
      kind: 'invalid',
      code: 'review_in_console',
      message: 'Google takes changes of this app only through Play Console at the moment',
    };
  }
  if (answer.status < 500 && editIsGone.test(message)) {
    return {
      kind: 'in_progress',
      code: 'edit_gone',
      message: 'The app was changed elsewhere at the same time, and nothing of this was kept',
    };
  }
  return read;
}
