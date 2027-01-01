/**
 * How GitHub is connected. A person installs the platform's App on an account and picks its repositories
 * (chapter 12 section 4.1), and a member who wants to answer under their own name authorizes the App too
 * (chapter 12 section 5.5).
 *
 * The App's registration at GitHub asks for a person's authorization during the installation. The installation
 * id in the address a person comes back with can be made up, so it counts only when GitHub says that this
 * person can reach that installation.
 *
 * With that setting GitHub sends nobody back who has nothing left to install. So where the App is installed
 * already, as it is at a reconnect, the person only authorizes it, and the installation is found among theirs.
 * https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/about-the-setup-url
 */
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import {
  type CheckResult,
  type ConnectorContext,
  type ConsentConnect,
  type Grant,
  type GrantedResource,
  oauthClientParts,
  type PlatformApp,
  type Renewal,
} from '../../core/adapter.ts';
import { isConnectorError } from '../../core/errors.ts';
import {
  api,
  appOf,
  asApp,
  bearer,
  get,
  holds,
  installationOf,
  installationToken,
  kindOfGrantError,
  ofInstallation,
  problem,
  provider,
  readError,
  readList,
  signIn,
  suspended,
  web,
} from './client.ts';

// ------------------------------------------------------------------------------------------ a person's token

const tokensSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().positive().optional(),
  refresh_token: z.string().min(1).optional(),
  refresh_token_expires_in: z.number().positive().optional(),
});
const refusedSchema = z.object({ error: z.string(), error_description: z.string().optional() });

/** GitHub refuses with the status 200, and says so in the body. */
async function askForTokens(context: ConnectorContext, form: Record<string, string>) {
  const { client_id, client_secret } = appOf(context);
  const { body } = await context.http.send({
    method: 'POST',
    url: `${web}/login/oauth/access_token`,
    form: { client_id, client_secret, ...form },
    authorize: false,
    answer: z.union([refusedSchema, tokensSchema]),
  });
  if ('error' in body) {
    const { error, error_description } = body;
    throw problem(kindOfGrantError(error), error_description ?? `GitHub answered ${error}`, { code: error });
  }
  const after = (seconds: number | undefined) =>
    seconds === undefined ? null : new Date(context.clock.now().getTime() + seconds * 1000);
  return {
    access_token: body.access_token,
    refresh_token: body.refresh_token ?? null,
    expires_at: after(body.expires_in),
    ends_at: after(body.refresh_token_expires_in),
  };
}

function codeOf(params: Readonly<Record<string, string>>): string {
  const { code, error, error_description } = params;
  if (error !== undefined) {
    throw problem('forbidden', error_description ?? `GitHub answered ${error}`, { code: error });
  }
  if (code !== undefined && code !== '') return code;
  throw problem('forbidden', 'GitHub sent no code that says who installed the App. Install it once more');
}

/** A token that only had to prove who is there is ended at once. It ends by itself too, so a failure is let go. */
async function endToken(context: ConnectorContext, access_token: string): Promise<void> {
  const { client_id, client_secret } = appOf(context);
  const basic = Buffer.from(`${client_id}:${client_secret}`).toString('base64');
  try {
    await context.http.send({
      method: 'DELETE',
      url: `${api}/applications/${client_id}/token`,
      headers: { ...bearer(''), authorization: `Basic ${basic}` },
      json: { access_token },
      authorize: false,
      also_ok: [404, 422],
      answer: 'nothing',
    });
  } catch (error) {
    if (!isConnectorError(error)) throw error;
  }
}

const verifierSchema = z.object({ verifier: z.string() });

/** GitHub's page where a person says yes to the App. It sends back who did so before, without a question. */
function toAuthorize(context: ConnectorContext, given: { redirect_uri: string; state: string }) {
  const verifier = randomBytes(48).toString('base64url');
  const url = new URL(`${web}/login/oauth/authorize`);
  const params = {
    client_id: appOf(context).client_id,
    redirect_uri: given.redirect_uri,
    state: given.state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
  };
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  return { url: url.href, verifier };
}

/**
 * A member's own authorization. Its credential goes into the slot `member` of the organization's connection,
 * with `host.putCredential`. It reaches what both the member and the App can reach, and nothing more.
 */
export const memberConnect: ConsentConnect = {
  kind: 'oauth',
  async start(context, given) {
    const { url, verifier } = toAuthorize(context, given);
    return { url, keep: { verifier } };
  },
  async finish(context, { params, redirect_uri }) {
    const { expires_at, ends_at, ...tokens } = await askForTokens(context, {
      code: codeOf(params),
      redirect_uri,
      code_verifier: verifierSchema.parse(context.credential).verifier,
    });
    const as = bearer(tokens.access_token);
    const { login } = await get(context, '/user', z.object({ login: z.string().min(1) }), {
      as,
      is_unkept: true,
    });
    return {
      credential: { ...tokens, login },
      expires_at,
      ends_at,
      external_id: login,
      external_name: login,
      // An App has no scopes for a person: its permissions, and what the person may do, are the limit.
      scopes: [],
      can_write: true,
      resources: [],
    };
  },
};

/**
 * A member's token is renewed with its refresh token, which works once. An installation has nothing that
 * ends: a new token is made of it, which shows that the installation is still there.
 */
export async function renew(
  context: ConnectorContext,
  held: { readonly ends_at: Date | null },
): Promise<Renewal> {
  const { credential } = context;
  const { refresh_token } = z.object({ refresh_token: z.string().nullish() }).parse(credential);
  if (typeof refresh_token === 'string') {
    const { expires_at, ends_at, ...tokens } = await askForTokens(context, {
      grant_type: 'refresh_token',
      refresh_token,
    });
    return {
      credential: { ...credential, ...tokens, refresh_token: tokens.refresh_token ?? refresh_token },
      expires_at,
      ends_at: ends_at ?? held.ends_at,
    };
  }
  if ('access_token' in credential) {
    throw problem('credential_refused', 'This member has to authorize the GitHub App again');
  }
  await signIn(context);
  return { credential, expires_at: null, ends_at: null };
}

// ------------------------------------------------------------------------------------------ the installation

const installationSchema = z.object({
  id: z.int(),
  account: z.object({ login: z.string().optional(), slug: z.string().optional() }).nullable(),
  permissions: z.record(z.string(), z.string()),
  suspended_at: z.string().nullish(),
});
type Installation = z.infer<typeof installationSchema>;

const scopesOf = ({ permissions }: Installation): string[] =>
  Object.entries(permissions)
    .map(([name, level]) => `${name}:${level}`)
    .sort();
const accountOf = ({ id, account }: Installation): string =>
  account?.login ?? account?.slug ?? `Installation ${id}`;

export const grantedRepository = z.object({
  node_id: z.string().min(1),
  full_name: z.string().min(1),
});

/**
 * What the person picked, or all of the account. 100 in a page, and 20 pages in one read. GitHub may give a
 * `temp_clone_token` with each of them, so no answer is kept.
 */
export const repositoriesOf = (context: ConnectorContext, token: string, from: string | null = null) =>
  readList(context, {
    url: '/installation/repositories',
    answer: z.object({ repositories: z.array(grantedRepository) }),
    items: ({ repositories }) => repositories,
    from,
    most_pages: 20,
    as: bearer(token),
    is_unkept: true,
  });

const resourcesOf = (repositories: readonly z.infer<typeof grantedRepository>[]): GrantedResource[] =>
  repositories.map(({ full_name }) => ({ ref: full_name, name: full_name, kind: 'repository' }));

/** That the App is installed there already, so that the person is not sent to install it. */
export interface Installed {
  /** The installation of the connection that is repaired: its `external_id`. Null when none is known here. */
  readonly external_id: string | null;
  /** The account at GitHub, for a person who can reach the App on several. */
  readonly account?: string;
}
type Start = Parameters<ConsentConnect['start']>[1] & { readonly installed?: Installed };

const keptSchema = z.object({
  can_write: z.boolean().optional(),
  verifier: z.string().optional(),
  external_id: z.string().nullish(),
  account: z.string().optional(),
});

export const connect = {
  kind: 'app_install',
  /** Which permissions are asked for is set at the App, and is the same for everyone. */
  async start(context: ConnectorContext, given: Start) {
    const { state, can_write, installed } = given;
    if (installed !== undefined) {
      const { url, verifier } = toAuthorize(context, given);
      return { url, keep: { can_write, verifier, ...installed } };
    }
    const url = new URL(`${web}/apps/${appOf(context).slug}/installations/new`);
    url.searchParams.set('state', state);
    return { url: url.href, keep: { can_write } };
  },

  async finish(context, { params, redirect_uri }): Promise<Grant> {
    const { setup_action } = params;
    const kept = keptSchema.parse(context.credential);
    const { verifier: code_verifier, account } = kept;
    const installation_id = kept.external_id ?? params.installation_id;
    if (setup_action === 'request') {
      throw problem(
        'forbidden',
        'An owner of the GitHub organization has to approve the App. Connect again when they have',
      );
    }
    const { access_token } = await askForTokens(context, {
      code: codeOf(params),
      ...(code_verifier === undefined ? {} : { redirect_uri, code_verifier }),
    });
    const { items: theirs } = await readList(context, {
      url: '/user/installations',
      answer: z.object({ installations: z.array(installationSchema) }),
      items: ({ installations }) => installations,
      as: bearer(access_token),
    });
    await endToken(context, access_token);
    const [first, ...others] = theirs.filter(
      (one) =>
        (installation_id === undefined || String(one.id) === installation_id) &&
        (account === undefined || accountOf(one).toLowerCase() === account.toLowerCase()),
    );
    if (first === undefined) {
      throw problem(
        'forbidden',
        kept.external_id != null
          ? 'The GitHub App is not installed there any more, or you cannot reach it at GitHub. If it was taken off, disconnect it here and connect again'
          : installation_id === undefined
            ? `The GitHub App is not installed on ${account ?? 'an account of yours'} yet. Install it first`
            : 'GitHub does not say that this installation of the App is yours',
      );
    }
    if (others.length > 0) {
      throw problem(
        'invalid',
        `The GitHub App is installed on ${theirs.map(accountOf).join(', ')}. Say which of them it is`,
      );
    }
    if (first.suspended_at != null) throw problem('forbidden', suspended);
    const id = String(first.id);
    const { items } = await repositoriesOf(context, await installationToken(context, id));
    const scopes = scopesOf(first);
    return {
      credential: { installation_id: id },
      expires_at: null,
      ends_at: null,
      external_id: id,
      external_name: accountOf(first),
      scopes,
      can_write: kept.can_write === true && holds(scopes, 'contents', 'write'),
      resources: resourcesOf(items),
    };
  },
} satisfies ConsentConnect;

/** `connection.disconnect`: the App is taken off the account. GitHub keeps nothing that lets it back in. */
export async function revoke(context: ConnectorContext): Promise<boolean> {
  await context.http.send({
    method: 'DELETE',
    url: `${api}/app/installations/${encodeURIComponent(installationOf(context))}`,
    headers: await asApp(context),
    authorize: false,
    also_ok: [404],
    answer: 'nothing',
  });
  return true;
}

// -------------------------------------------------------------------------------------------- the platform's App

/**
 * Whether GitHub knows the App by its key, and its client by the secret. GitHub answers 404 to the check of a token
 * that was never given, once it has taken the client.
 * https://docs.github.com/en/rest/apps/apps#get-the-authenticated-app
 * https://docs.github.com/en/rest/apps/oauth-applications#check-a-token
 */
export const githubApp: PlatformApp = {
  key: provider,
  hosts: ['api.github.com'],
  public_fields: ['slug'],
  credential: {
    text: null,
    parts: [
      ...oauthClientParts,
      { name: 'slug', required: true },
      { name: 'private_key', required: true },
      // Signs the notices of the App: ./notices.ts.
      { name: 'webhook_secret', required: false },
    ],
  },
  readError,
  async check(context) {
    const { client_id, client_secret, slug } = appOf(context);
    const { body } = await context.http.send({
      url: `${api}/app`,
      headers: await asApp(context),
      authorize: false,
      answer: z.object({ slug: z.string() }),
    });
    if (body.slug.toLowerCase() !== slug.toLowerCase()) {
      throw problem(
        'app_refused',
        `This key is that of the App ${body.slug}, and the credential names ${slug}`,
      );
    }
    const basic = Buffer.from(`${client_id}:${client_secret}`).toString('base64');
    await context.http.send({
      method: 'POST',
      url: `${api}/applications/${client_id}/token`,
      headers: { ...bearer(''), authorization: `Basic ${basic}` },
      json: { access_token: 'a-check-of-the-client' },
      authorize: false,
      repeat: 'safe',
      also_ok: [404, 422],
      answer: 'nothing',
    });
    // GitHub counts each installation, so the busiest of them is what the host shows.
    return { quotas: [] };
  },
};

// ------------------------------------------------------------------------------------------------ the check

type Level = 'read' | 'write';
/** What each capability needs. The first group is asked for at the start, and the second when it is first used. */
const always: Readonly<Record<string, readonly (readonly [string, Level])[]>> = {
  'repositories.read': [['contents', 'read']],
  'traffic.read': [['administration', 'read']],
  'issues.read': [['issues', 'read']],
  'pull_requests.read': [['pull_requests', 'read']],
  'discussions.read': [['discussions', 'read']],
  'pull_requests.write': [
    ['contents', 'write'],
    ['pull_requests', 'write'],
  ],
  'releases.write': [['contents', 'write']],
  // What is public is read with any installation.
  'public.read': [],
};
const whenUsed: typeof always = {
  'metadata.write': [['administration', 'write']],
  'labels.write': [['issues', 'write']],
  'issues.post': [['issues', 'write']],
  'discussions.post': [['discussions', 'write']],
  'workflows.read': [['actions', 'read']],
};
export const capabilities = [...Object.keys(always), ...Object.keys(whenUsed)];

const limitsSchema = z.object({
  resources: z.object({ core: z.object({ limit: z.number().positive(), used: z.number() }) }),
});

/** Chapter 04 section 1: what was granted, which repositories, and how much of the hour's calls is used. */
export async function check(context: ConnectorContext): Promise<CheckResult> {
  const installation = await ofInstallation(
    context.http
      .send({
        url: `${api}/app/installations/${encodeURIComponent(installationOf(context))}`,
        headers: await asApp(context),
        authorize: false,
        answer: installationSchema,
      })
      .then(({ body }) => body),
  );
  if (installation.suspended_at != null) throw problem('credential_refused', suspended);
  const scopes = scopesOf(installation);
  const { items } = await repositoriesOf(context, await signIn(context));
  const { resources } = await get(context, '/rate_limit', limitsSchema);
  const states: Record<string, CheckResult['capabilities'][string]> = {};
  for (const [group, isAsked] of [
    [always, true],
    [whenUsed, false],
  ] as const) {
    for (const [key, needs] of Object.entries(group)) {
      const missing = needs.filter(([name, level]) => !holds(scopes, name, level));
      if (missing.length === 0) states[key] = { state: 'works' };
      else if (isAsked) {
        const names = missing.map(([name, level]) => `${name.replaceAll('_', ' ')} (${level})`).join(' and ');
        states[key] = { state: 'refused', reason: `The GitHub App was not given the permission ${names}` };
      }
    }
  }
  return {
    capabilities: states,
    quota_used: Math.min(1, resources.core.used / resources.core.limit),
    resources: resourcesOf(items),
    scopes,
  };
}
