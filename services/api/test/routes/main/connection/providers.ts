/**
 * Adapters of a made-up API in the place of the real ones, one for each way to connect. They have the keys of
 * real providers, because an adapter is held to the manifest. The host that runs them is the real one.
 */
import { type Connector, createOAuth, defineConnector, read } from '@superseo/connectors';
import { z } from 'zod';

const api = 'https://api.sample.example';

const check: Connector['check'] = async (context) => {
  const { body } = await context.http.send({
    url: `${api}/check`,
    answer: z.object({ refused: z.string().nullable(), used: z.number().nullable() }),
  });
  return {
    capabilities: {
      'posts.read': { state: 'works' },
      ...(body.refused === null
        ? { 'posts.write': { state: 'works' } }
        : { 'posts.write': { state: 'refused', reason: body.refused } }),
    },
    quota_used: body.used,
  };
};

/** An app password that the person types. Its reads are paid, so it has a budget. */
const typed = defineConnector({
  provider: 'bluesky',
  hosts: ['api.sample.example'],
  capabilities: ['posts.read', 'posts.write'],
  limits: [{ name: 'calls', scope: 'connection', amount: 100, per_ms: 60_000 }],
  month_budget_micros: 25_000_000,
  connect: {
    kind: 'key',
    fields: [
      { name: 'handle', label: 'Handle', secret: false, required: true },
      { name: 'app_password', label: 'App password', secret: true, required: true },
    ],
    async accept(context, { values, can_write }) {
      const { body } = await context.http.send({ url: `${api}/me`, answer: z.object({ id: z.string() }) });
      return {
        credential: values,
        expires_at: null,
        ends_at: null,
        external_id: body.id,
        external_name: `@${values.handle}`,
        scopes: can_write ? ['read', 'write'] : ['read'],
        can_write,
        resources: [],
      };
    },
  },
  authorize(context, { headers }) {
    headers.set('authorization', `Bearer ${String(context.credential.app_password)}`);
  },
  check,
  async revoke(context) {
    await context.http.send({
      method: 'POST',
      url: `${api}/revoke`,
      answer: z.object({ ended: z.boolean() }),
    });
  },
  reads: {
    posts: read({
      args: z.strictObject({}),
      capability: 'posts.read',
      cost_micros: () => 5_000,
      run: async () => [],
    }),
  },
  writes: {},
});

const consent = (provider: string, app: string, scopes: string[]) =>
  createOAuth({
    provider,
    authorize_url: `https://${app}.sample.example/authorize`,
    token_url: `${api}/token`,
    scopes,
    client_auth: 'form',
  });

/** A consent at the provider, through the platform's own app. */
const consenting = (provider: 'linkedin' | 'gmail', app: string) => {
  const oauth = consent(provider, app, ['read']);
  return defineConnector({
    provider,
    app,
    hosts: ['api.sample.example'],
    capabilities: ['posts.read', 'posts.write'],
    limits: [],
    connect: {
      kind: 'oauth',
      ...(provider === 'gmail'
        ? {
            fields: [
              { name: 'mailbox', label: 'Mailbox', secret: false, required: false },
              { name: 'key_file', label: 'Key file', secret: true, required: false },
            ],
            async accept(_context, { values, can_write }) {
              const address = values.mailbox?.trim() || 'andy@codonic.dev';
              return {
                credential_kind: 'service_account' as const,
                credential: values,
                expires_at: null,
                ends_at: null,
                external_id: address,
                external_name: address,
                scopes: ['read'],
                can_write,
                resources: [],
              };
            },
          }
        : {}),
      start: async (context, given) => oauth.start(context, given),
      async finish(context, given) {
        const { credential, expires_at, ends_at, scopes } = await oauth.finish(context, given);
        const { body } = await context.http.send({
          url: `${api}/whoami`,
          authorize: false,
          answer: z.object({ id: z.string() }),
        });
        return {
          credential,
          expires_at,
          ends_at,
          scopes,
          external_id: body.id,
          external_name: body.id,
          can_write: true,
          resources: [],
        };
      },
    },
    authorize(context, { headers }) {
      headers.set('authorization', `Bearer ${String(context.credential.access_token)}`);
    },
    check,
    // As at Google: it stops the notices, and the grant stays.
    async revoke(context) {
      await context.http.send({
        method: 'POST',
        url: `${api}/stop-notices`,
        answer: z.object({ ended: z.boolean() }),
      });
    },
    reads: {},
    writes: {},
  });
};

/** The platform's app, installed on an account there: one installation, whoever connected it. */
const installed = defineConnector({
  provider: 'github',
  app: 'github',
  hosts: ['api.sample.example'],
  capabilities: ['posts.read', 'posts.write'],
  limits: [],
  connect: {
    kind: 'app_install',
    start: async (_, { state }) => ({
      url: `https://github.sample.example/install?state=${state}`,
      keep: {},
    }),
    async finish(context) {
      const { body } = await context.http.send({
        url: `${api}/installation`,
        authorize: false,
        answer: z.object({ id: z.string() }),
      });
      return {
        credential: { installation_id: body.id },
        expires_at: null,
        ends_at: null,
        external_id: body.id,
        external_name: `installation ${body.id}`,
        scopes: ['contents'],
        can_write: true,
        resources: [],
      };
    },
  },
  check,
  async revoke(context) {
    await context.http.send({
      method: 'POST',
      url: `${api}/uninstall`,
      answer: z.object({ ended: z.boolean() }),
    });
  },
  reads: {},
  writes: {},
});

/** A consent on the person's own server, where the platform registers its app at the first connection. */
const social = createOAuth({
  provider: 'mastodon',
  authorize_url: (host) => `https://${host}/oauth/authorize`,
  token_url: (host) => `https://${host}/oauth/token`,
  scopes: ['read', 'write:statuses'],
  client_auth: 'form',
});
const onServers = defineConnector({
  provider: 'mastodon',
  app: 'mastodon',
  hosts: (host) => [host],
  capabilities: ['posts.read'],
  limits: [{ name: 'calls', scope: 'host', amount: 300, per_ms: 300_000 }],
  readHost: (text) => (/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(text) ? text : null),
  registerApp: async (context, { redirect_uri }) => ({
    name: `SuperSEO on ${context.host}`,
    credential: (
      await context.http.send({
        method: 'POST',
        url: `https://${context.host}/api/v1/apps`,
        form: { redirect_uris: redirect_uri },
        authorize: false,
        answer: z.object({ client_id: z.string(), client_secret: z.string() }),
      })
    ).body,
  }),
  connect: {
    kind: 'oauth',
    start: async (context, given) => social.start(context, given),
    finish: async () => {
      throw new Error('Nobody comes back in these tests');
    },
  },
  check,
  reads: {},
  writes: {},
});

/** A public page, with no credential. */
const open = defineConnector({
  provider: 'customer_site',
  hosts: ['api.sample.example'],
  capabilities: ['posts.read'],
  limits: [],
  credential_place: 'none',
  connect: { kind: 'none' },
  check,
  reads: {},
  writes: {},
});

export const sampleConnectors: Connector[] = [
  typed,
  consenting('linkedin', 'linkedin'),
  consenting('gmail', 'google'),
  installed,
  onServers,
  open,
];

/** The outside of these tests. `next` answers one path another way until it is taken away. */
export function sampleOutside() {
  const next = new Map<string, { status: number; json: unknown; headers?: Record<string, string> }>();
  /** Something that happens while the provider answers this path. */
  const during = new Map<string, () => Promise<void>>();
  const asked: { url: string; authorization: string | null }[] = [];
  const usual: Readonly<Record<string, unknown>> = {
    '/me': { id: 'did:plc:codonic' },
    '/check': { refused: null, used: 0.24 },
    '/revoke': { ended: true },
    '/stop-notices': { ended: true },
    '/uninstall': { ended: true },
    '/installation': { id: '42' },
    '/whoami': { id: 'outreach@codonic.dev' },
    '/api/v1/apps': { client_id: 'registered', client_secret: 'registered-secret' },
    '/token': { access_token: 'token-1', token_type: 'bearer', scope: 'read', expires_in: 3600 },
  };
  const outside: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const { pathname } = new URL(request.url);
    asked.push({ url: request.url, authorization: request.headers.get('authorization') });
    await during.get(pathname)?.();
    const { status, json, headers = {} } = next.get(pathname) ?? { status: 200, json: usual[pathname] };
    if (json === undefined) throw new Error(`Nothing answers at ${request.url}`);
    return Response.json(json, { status, headers });
  };
  return { outside, next, during, asked };
}
