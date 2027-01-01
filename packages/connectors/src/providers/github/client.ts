/**
 * How GitHub is spoken to: as the App, as one installation of it, and as a member who authorized it. Chapter 12
 * section 4.1. https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app
 */
import { z } from 'zod';
import { type ConnectorContext, read } from '../../core/adapter.ts';
import { ConnectorError, type ConnectorErrorKind, isConnectorError } from '../../core/errors.ts';
import { cursorOf } from '../../core/fields.ts';
import type { FailedAnswer, HttpAnswer, OutgoingRequest, ReadError } from '../../core/http.ts';
import { signJwt } from '../../core/jwt.ts';
import { readPages } from '../../core/pages.ts';
import { redactText } from '../../core/redact.ts';

export const provider = 'github';
export const api = 'https://api.github.com';
export const web = 'https://github.com';

/** What the platform's row of `provider_apps` holds for the App. */
const appSchema = z.object({
  client_id: z.string().min(1),
  client_secret: z.string().min(1),
  /** The App's name in its address: github.com/apps/<slug>. */
  slug: z.string().regex(/^[\w-]+$/),
  /** The PEM file that GitHub gives once. */
  private_key: z.string().min(1),
});
export type App = z.infer<typeof appSchema>;

export const problem = (
  kind: ConnectorErrorKind,
  message: string,
  facts: { status?: number; retry_at?: Date; happened?: 'no' | 'unknown'; code?: string } = {},
) => new ConnectorError(kind, message, { provider, ...facts });

export function appOf(context: ConnectorContext): App {
  const parsed = appSchema.safeParse(context.app);
  if (parsed.success) return parsed.data;
  const missing = parsed.error.issues.map(({ path }) => path.join('.')).join(', ');
  throw problem('app_refused', `The credential of the platform's GitHub App is not whole: ${missing}`);
}

const headers = { accept: 'application/vnd.github+json', 'x-github-api-version': '2026-03-10' };
export const bearer = (token: string) => ({ ...headers, authorization: `Bearer ${token}` });

// ------------------------------------------------------------------------------------------- who is calling

/** The App itself. GitHub takes a token of at most 10 minutes, and wants its beginning in the past. */
export async function asApp(context: ConnectorContext): Promise<Record<string, string>> {
  const { client_id, private_key } = appOf(context);
  const token = await context.mint('app', async () => {
    const now = context.clock.now().getTime();
    const seconds = Math.floor(now / 1000);
    try {
      return {
        value: signJwt({
          algorithm: 'RS256',
          private_key,
          claims: { iss: client_id, iat: seconds - 60, exp: seconds + 540 },
        }),
        expires_at: new Date(now + 540_000),
      };
    } catch {
      throw problem('app_refused', "The private key of the platform's GitHub App cannot be read");
    }
  });
  return bearer(token);
}

const gone = 'The GitHub App is no longer installed there. Install it again';
export const suspended = 'The installation of the GitHub App is suspended. Its owner resumes it at GitHub';

/** An installation that was removed is a lost connection, and no missing record. Chapter 12 section 12. */
export async function ofInstallation<Result>(work: Promise<Result>): Promise<Result> {
  try {
    return await work;
  } catch (error) {
    if (isConnectorError(error, 'not_found')) {
      throw problem('credential_refused', gone, error.status === null ? {} : { status: error.status });
    }
    throw error;
  }
}

/** Good for an hour, for what the person who installed the App granted. */
export function installationToken(
  context: ConnectorContext,
  id: string,
  repeat: 'safe' | 'once' = 'safe',
): Promise<string> {
  return context.mint(`installation ${id}`, async () => {
    const { body } = await ofInstallation(
      context.http.send({
        method: 'POST',
        url: `${api}/app/installations/${encodeURIComponent(id)}/access_tokens`,
        headers: await asApp(context),
        authorize: false,
        repeat,
        answer: z.object({ token: z.string().min(1), expires_at: z.coerce.date() }),
      }),
    );
    return { value: body.token, expires_at: body.expires_at };
  });
}

export function installationOf({ credential }: ConnectorContext): string {
  const { installation_id } = credential;
  if (typeof installation_id === 'string') return installation_id;
  throw problem('not_connected', 'This connection names no installation of the GitHub App');
}

/**
 * Signs in before the work begins, so that a token which cannot be had is not asked for again inside every try
 * of a request. A write that must not be sent twice asks once.
 */
export const signIn = (context: ConnectorContext, repeat: 'safe' | 'once' = 'safe'): Promise<string> =>
  installationToken(context, installationOf(context), repeat);

/** A request that says itself who calls is left alone. */
export async function authorize(context: ConnectorContext, request: OutgoingRequest): Promise<void> {
  if (!request.headers.has('authorization')) {
    request.headers.set('authorization', `Bearer ${await signIn(context)}`);
  }
}

const memberSchema = z.object({ access_token: z.string().min(1), login: z.string().min(1) });
/** The member who authorized the App as themselves: what they send is theirs, and never signed by the App. */
export function asMember({ credential }: ConnectorContext): {
  login: string;
  headers: Record<string, string>;
} {
  const member = memberSchema.safeParse(credential);
  if (!member.success) throw problem('not_connected', 'This member has not authorized the GitHub App');
  return { login: member.data.login, headers: bearer(member.data.access_token) };
}

// --------------------------------------------------------------------------------------------------- errors

const failureSchema = z.object({
  message: z.string(),
  errors: z
    .array(z.union([z.string(), z.object({ message: z.string().optional(), code: z.string().optional() })]))
    .optional(),
});
const oauthFailureSchema = z.object({ error: z.string(), error_description: z.string().optional() });

/** The grant ended or was used: https://docs.github.com/en/apps/oauth-apps/maintaining-oauth-apps/troubleshooting-oauth-app-access-token-request-errors */
const endedGrant = new Set([
  'bad_refresh_token',
  'bad_verification_code',
  'invalid_grant',
  'unverified_user_email',
]);

export const kindOfGrantError = (code: string): ConnectorErrorKind =>
  endedGrant.has(code) ? 'credential_refused' : code === 'access_denied' ? 'forbidden' : 'app_refused';

const aboutTheApp = /JSON web token|claim \('(?:exp|iat|iss)'\)|Integration must/i;
/** Said with 403, though the credential may do it: nothing is wrong with the connection. */
const aboutTheRecord =
  /\b(?:locked|archived|read-only)\b|\bis disabled\b|\bare disabled\b|cannot be modified/i;

/** From when GitHub takes calls again. Without a word of it, a minute is its own advice. */
export function waitUntil(given: Headers): Date | undefined {
  if (given.has('retry-after')) return undefined;
  const reset = Number(given.get('x-ratelimit-reset'));
  if (given.get('x-ratelimit-remaining') === '0' && reset > 0) return new Date(reset * 1000);
  const date = Date.parse(given.get('date') ?? '');
  return Number.isFinite(date) ? new Date(date + 60_000) : undefined;
}

/** GitHub counts searches apart: 30 in a minute, while everything else goes on. */
export const searchLimit = 'search';

export function readError({ status, headers: given, body }: FailedAnswer): ReadError | null {
  const oauth = oauthFailureSchema.safeParse(body);
  if (oauth.success) {
    const { error, error_description } = oauth.data;
    return { kind: kindOfGrantError(error), code: error, message: error_description ?? error };
  }
  const parsed = failureSchema.safeParse(body);
  const said = parsed.success ? parsed.data : null;
  const more = (said?.errors ?? []).flatMap((error) =>
    typeof error === 'string' ? [error] : [error.message ?? error.code ?? []].flat(),
  );
  const message = said === null ? '' : [said.message, ...more].join('. ');
  const words = message === '' ? {} : { message };
  const isLimit = given.get('x-ratelimit-remaining') === '0' || /rate limit|abuse detection/i.test(message);
  if (status === 429 || (status === 403 && isLimit)) {
    const retry_at = waitUntil(given);
    const isSearch = given.get('x-ratelimit-resource') === searchLimit && !/secondary/i.test(message);
    return {
      kind: 'rate_limited',
      ...words,
      ...(isSearch ? { code: searchLimit } : {}),
      ...(retry_at === undefined ? {} : { retry_at }),
    };
  }
  if (said === null) return null;
  if (status === 401 && aboutTheApp.test(message)) return { kind: 'app_refused', ...words };
  if (status === 403 && /suspended/i.test(message)) return { kind: 'credential_refused', message: suspended };
  if ((status === 403 || status === 410) && aboutTheRecord.test(message))
    return { kind: 'invalid', ...words };
  return words;
}

// ------------------------------------------------------------------------------------------------- requests

export const orNull = async <Result>(work: Promise<Result>): Promise<Result | null> => {
  try {
    return await work;
  } catch (error) {
    if (isConnectorError(error, 'not_found')) return null;
    throw error;
  }
};

interface Ask<How> {
  readonly url: string;
  readonly answer: How;
  readonly method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  readonly query?: Readonly<Record<string, string | number | undefined>>;
  readonly json?: unknown;
  /** Whom it is sent as. The installation when it is left out. */
  readonly as?: Record<string, string>;
  readonly accept?: string;
  readonly repeat?: 'safe';
  readonly also_ok?: readonly number[];
  /** True: consumes GitHub's content-creation rate limits. */
  readonly writes_content?: true;
  /**
   * The answer has what no raw file may hold, so it is not kept: a person's mail address, or a credential that
   * GitHub makes for the reader, such as `temp_clone_token` of a repository and the address `download_url` of a
   * file. `as` says who asks.
   */
  readonly is_unkept?: true;
}

export function send<How extends z.ZodType | 'nothing' | 'text' | 'bytes'>(
  context: ConnectorContext,
  { url, answer, as = headers, accept, is_unkept, writes_content, ...more }: Ask<How>,
) {
  const isRestWrite =
    writes_content === true || (more.method !== undefined && more.method !== 'GET' && url !== '/graphql');
  return context.http.send({
    ...more,
    url: url.startsWith('https:') ? url : `${api}${url}`,
    headers: accept === undefined ? as : { ...as, accept },
    answer,
    ...(isRestWrite ? { writes_content: true } : {}),
    ...(is_unkept === undefined ? {} : { authorize: false }),
  });
}

export const get = async <Answer>(
  context: ConnectorContext,
  url: string,
  answer: z.ZodType<Answer>,
  more: Pick<Ask<unknown>, 'query' | 'as' | 'accept' | 'is_unkept'> = {},
): Promise<Answer> => (await send(context, { url, answer, ...more })).body as Answer;

/** GitHub names the next page in a header, and asks to be followed there. */
const nextOf = ({ headers: given }: Pick<HttpAnswer<unknown>, 'headers'>): string | null =>
  /<(https:\/\/api\.github\.com\/[^>]+)>;\s*rel="next"/.exec(given.get('link') ?? '')?.[1] ?? null;

/** Where the next read of a long list goes on: an address of GitHub. */
export const addressCursor = cursorOf(z.string().regex(/^https:\/\/api\.github\.com\//));

export interface ReadList<Body, Item> {
  readonly url: string;
  readonly query?: Readonly<Record<string, string | number | undefined>>;
  readonly answer: z.ZodType<Body>;
  readonly items: (body: Body) => readonly Item[];
  readonly from?: string | null;
  readonly most_pages?: number;
  readonly enough?: (items: readonly Item[]) => boolean;
  readonly as?: Record<string, string>;
  readonly is_unkept?: true;
}

/** A list with 100 in each page, where the query names no other number. `next` is null when all of it was read. */
export function readList<Body, Item>(
  context: ConnectorContext,
  list: ReadList<Body, Item>,
): Promise<{ items: Item[]; next: string | null }> {
  const { answer, items, from = null, most_pages = 10, enough, as, is_unkept } = list;
  return readPages<Item, string>({
    provider: 'github',
    from,
    most_pages,
    ...(enough === undefined ? {} : { enough }),
    async page(at) {
      const got = await send(context, {
        ...(at === null ? { url: list.url, query: { per_page: 100, ...list.query } } : { url: at }),
        answer,
        ...(as === undefined ? {} : { as }),
        ...(is_unkept === undefined ? {} : { is_unkept }),
      });
      return { items: items(got.body as Body), next: nextOf(got) };
    },
  });
}

const kindOfGraphql: Readonly<Record<string, ConnectorErrorKind>> = {
  NOT_FOUND: 'not_found',
  FORBIDDEN: 'forbidden',
  INSUFFICIENT_SCOPES: 'forbidden',
  RATE_LIMITED: 'rate_limited',
  RATE_LIMIT: 'rate_limited',
  SERVICE_UNAVAILABLE: 'unavailable',
  MAX_NODE_LIMIT_EXCEEDED: 'invalid',
};
const graphqlSchema = z.object({
  data: z.unknown().optional(),
  errors: z.array(z.object({ type: z.string().optional(), message: z.string() })).optional(),
});

/** Discussions, and what else REST does not have. GraphQL says with 200 what went wrong. */
export async function graphql<Data>(
  context: ConnectorContext,
  request: {
    readonly query: string;
    readonly variables: Readonly<Record<string, unknown>>;
    readonly data: z.ZodType<Data>;
    readonly as?: Record<string, string>;
    /** Left out: it may be sent again. `once` for a change, and for a question inside of one. */
    readonly repeat?: 'once';
    /** True: consumes GitHub's content-creation rate limits. */
    readonly writes_content?: true;
  },
): Promise<Data> {
  const { query, variables, as, repeat, writes_content } = request;
  const { body, headers: given } = await send(context, {
    method: 'POST',
    url: '/graphql',
    json: { query, variables },
    ...(as === undefined ? {} : { as }),
    ...(repeat === undefined ? { repeat: 'safe' } : {}),
    ...(writes_content === undefined ? {} : { writes_content }),
    answer: graphqlSchema,
  });
  const [error] = body.errors ?? [];
  if (error !== undefined) {
    const message = redactText(error.message).slice(0, 300);
    const isLimit = /rate limit/i.test(message);
    const kind = aboutTheRecord.test(message)
      ? 'invalid'
      : isLimit
        ? 'rate_limited'
        : (kindOfGraphql[error.type ?? ''] ?? 'invalid');
    const retry_at = kind === 'rate_limited' ? waitUntil(given) : undefined;
    throw problem(kind, `GitHub answered: ${message}`, {
      status: 200,
      ...(retry_at === undefined ? {} : { retry_at }),
      ...(error.type === undefined ? {} : { code: error.type }),
    });
  }
  const parsed = request.data.safeParse(body.data);
  if (parsed.success) return parsed.data;
  const places = parsed.error.issues.slice(0, 3).map(({ path, code }) => `${path.join('.')} (${code})`);
  throw problem('unexpected_answer', `The answer of GitHub is not as expected: ${places.join(', ')}`, {
    status: 200,
    happened: repeat === 'once' ? 'unknown' : 'no',
  });
}

// ------------------------------------------------------------------------------------------ what is shared

/** `owner/name`. */
export const repositoryName = z
  .string()
  .max(140)
  .regex(/^[\w-]+\/(?!\.{1,2}$)[\w.-]+$/, 'A repository as owner/name');
export const moment = z.iso.datetime();
export const issueNumber = z.int().positive();

export const repos = (repository: string): string => `/repos/${repository}`;
export function ownerAndName(repository: string): { owner: string; name: string } {
  const [owner = '', name = ''] = repository.split('/');
  return { owner, name };
}
/** A path or a branch in an address: its slashes stay. */
export const inAddress = (path: string): string => path.split('/').map(encodeURIComponent).join('/');

export const userSchema = z.object({ login: z.string(), type: z.string().optional() }).nullable();
const inside = new Set(['owner', 'member', 'collaborator']);

/**
 * Who wrote something. `is_outside` is GitHub's own word for how the author stands to the repository, and is as
 * of the reading: who had a first pull request merged is a contributor from then on.
 */
export function writer(user: z.infer<typeof userSchema>, association: string) {
  const word = association.toLowerCase();
  return {
    author: user?.login ?? null,
    author_is_bot: user?.type === 'Bot' || (user?.login.endsWith('[bot]') ?? false),
    association: word,
    is_outside: !inside.has(word),
  };
}

/** GitHub keeps a text with its line ends, and a form of the web may have changed them. */
export const sameText = (one: string | null, other: string): boolean => {
  const plain = (text: string) => text.replaceAll('\r\n', '\n').trim();
  return plain(one ?? '') === plain(other);
};

/** What the App may do, as `connections.scopes` holds it: `contents:write` covers reading. */
export const holds = (scopes: readonly string[], permission: string, level: 'read' | 'write'): boolean =>
  scopes.includes(`${permission}:write`) || (level === 'read' && scopes.includes(`${permission}:read`));

const isGranted = ({ connection }: ConnectorContext, repository: string): boolean =>
  (connection?.granted_resources ?? []).some(({ ref }) => ref.toLowerCase() === repository.toLowerCase());

/**
 * The platform changes nothing on a repository that is not the organization's (12 section 10), and says which
 * permission is missing before it asks GitHub. A permission that nobody granted yet is no fault of the
 * connection, so it is told as `read_only`.
 */
export function ownRepository(context: ConnectorContext, repository: string, ...permissions: string[]): void {
  if (!isGranted(context, repository)) {
    throw problem('invalid', `The GitHub App was not given the repository ${repository}`);
  }
  const missing = permissions.filter((name) => !holds(context.connection?.scopes ?? [], name, 'write'));
  if (missing.length > 0) {
    const names = missing.map((name) => name.replaceAll('_', ' ')).join(' and ');
    throw problem('read_only', `The GitHub App has no write permission for ${names}. Grant it at GitHub`);
  }
}

/**
 * A read of one repository, which signs in first. Where the App was not given that repository, a permission it
 * lacks there is the owner's choice and no fault of the connection.
 */
export function onRepository<Args extends { readonly repository: string }, Answer>(
  capability: string,
  args: z.ZodType<Args>,
  run: (context: ConnectorContext, args: Args) => Promise<Answer>,
) {
  return read({
    args,
    capability,
    async run(context, given: Args) {
      await signIn(context);
      try {
        return await run(context, given);
      } catch (error) {
        if (!isConnectorError(error, 'forbidden') || isGranted(context, given.repository)) throw error;
        throw problem('invalid', `GitHub does not show this of ${given.repository} to the App`, {
          ...(error.status === null ? {} : { status: error.status }),
        });
      }
    },
  });
}
