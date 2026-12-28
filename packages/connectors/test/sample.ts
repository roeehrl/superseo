/**
 * Two connectors that use every part of the interface, for the tests of the core. They have the keys of
 * real providers, because an adapter is held to the manifest, and speak to a made-up API.
 */
import { z } from 'zod';
import { defineConnector, read, write } from '../src/core/adapter.ts';
import { createOAuth, readOAuthError } from '../src/core/oauth.ts';
import { readPages } from '../src/core/pages.ts';
import type { Recording } from '../src/core/recording.ts';

const api = 'https://api.sample.example';
const made = z.object({ id: z.string() });
const postSchema = z.object({ id: z.string(), text: z.string(), likes: z.int().nullable() });

/** With a key: paid reads in pages, and a write of each repeat. */
export const keyConnector = defineConnector({
  provider: 'x',
  hosts: ['api.sample.example'],
  downloads: ['files.sample.example'],
  capabilities: ['posts.read', 'posts.write'],
  limits: [{ name: 'calls', scope: 'connection', amount: 100, per_ms: 60_000 }],
  month_budget_micros: 10_000_000,
  public_fields: ['account_id'],
  connect: {
    kind: 'key',
    fields: [
      { name: 'account_id', label: 'Account', secret: false, required: true },
      { name: 'api_key', label: 'API key', secret: true, required: true },
    ],
    async accept(context, { values, can_write }) {
      const { body } = await context.http.send({ url: `${api}/me`, answer: z.object({ name: z.string() }) });
      return {
        credential: values,
        expires_at: null,
        ends_at: null,
        external_id: values.account_id ?? '',
        external_name: body.name,
        scopes: [],
        can_write,
        resources: [],
      };
    },
  },
  authorize(context, { headers }) {
    headers.set('authorization', `Bearer ${String(context.credential.api_key)}`);
  },
  async check(context) {
    const { body } = await context.http.send({
      url: `${api}/me`,
      answer: z.object({ name: z.string(), may_write: z.boolean().optional(), used: z.number().optional() }),
    });
    return {
      capabilities: {
        'posts.read': { state: 'works' },
        'posts.write':
          body.may_write === false
            ? { state: 'refused', reason: 'The key may only read' }
            : { state: 'works' },
      },
      quota_used: body.used ?? null,
    };
  },
  reads: {
    search: read({
      args: z.strictObject({ words: z.string().min(1) }),
      capability: 'posts.read',
      cost_micros: () => 1_000_000,
      async run(context, { words }) {
        const { items } = await readPages<z.infer<typeof postSchema>, string>({
          provider: 'x',
          most_pages: 10,
          async page(from) {
            const { body } = await context.http.send({
              url: `${api}/search`,
              query: { q: words, page: from },
              answer: z.object({ posts: z.array(postSchema), next: z.string().nullable() }),
            });
            return { items: body.posts, next: body.next };
          },
        });
        context.cost(items.length * 5_000);
        return items;
      },
    }),
  },
  writes: {
    post: write({
      args: z.strictObject({ text: z.string() }),
      answer: made,
      capability: 'posts.write',
      repeat: 'never',
      run: async (context, args) =>
        (await context.http.send({ method: 'POST', url: `${api}/posts`, json: args, answer: made })).body,
    }),
    reply: write({
      args: z.strictObject({ to: z.string(), text: z.string() }),
      answer: made,
      capability: 'posts.write',
      repeat: 'find',
      async find(context, { to, text }) {
        const { body } = await context.http.send({
          url: `${api}/posts/${to}/replies`,
          answer: z.object({ mine: z.array(z.object({ id: z.string(), text: z.string() })) }),
        });
        const found = body.mine.find((reply) => reply.text === text);
        return found === undefined ? null : { id: found.id };
      },
      run: async (context, args) =>
        (await context.http.send({ method: 'POST', url: `${api}/replies`, json: args, answer: made })).body,
    }),
    like: write({
      args: z.strictObject({ id: z.string() }),
      answer: made,
      capability: 'posts.write',
      repeat: 'safe',
      run: async (context, { id }, { key }) =>
        (
          await context.http.send({
            method: 'PUT',
            url: `${api}/likes/${id}`,
            headers: { 'idempotency-key': key },
            json: { id },
            answer: made,
            repeat: 'safe',
          })
        ).body,
    }),
  },
});

const oauth = createOAuth({
  provider: 'mastodon',
  authorize_url: (host) => `https://${host}/oauth/authorize`,
  token_url: (host) => `https://${host}/oauth/token`,
  scopes: ['read', 'write:statuses'],
  client_auth: 'form',
});

/** With a consent, on servers that people name, with a token that ends every two hours. */
export const consentConnector = defineConnector({
  provider: 'mastodon',
  app: 'mastodon',
  hosts: (host) => [host],
  capabilities: ['posts.read'],
  limits: [
    { name: 'calls', scope: 'host', amount: 300, per_ms: 300_000 },
    { name: 'app', scope: 'app', amount: 1_000, per_ms: 60_000 },
  ],
  readHost: (typed) =>
    /^(?:https:\/\/)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)\/?$/.exec(typed.trim().toLowerCase())?.[1] ?? null,
  async registerApp(context, { redirect_uri }) {
    const { body } = await context.http.send({
      method: 'POST',
      url: `https://${context.host}/api/v1/apps`,
      form: { client_name: 'SuperSEO', redirect_uris: redirect_uri },
      authorize: false,
      answer: z.object({ client_id: z.string(), client_secret: z.string() }),
    });
    return { name: `SuperSEO on ${context.host}`, credential: body };
  },
  connect: {
    kind: 'oauth',
    start: async (context, given) => oauth.start(context, given),
    async finish(context, given) {
      const { credential, expires_at, ends_at, scopes } = await oauth.finish(context, given);
      const { body } = await context.http.send({
        url: `https://${context.host}/api/v1/accounts/verify_credentials`,
        headers: { authorization: `Bearer ${credential.access_token}` },
        authorize: false,
        answer: z.object({ id: z.string(), acct: z.string() }),
      });
      return {
        credential,
        expires_at,
        ends_at,
        scopes,
        external_id: body.id,
        external_name: `@${body.acct}@${context.host}`,
        can_write: scopes.includes('write:statuses'),
        resources: [],
      };
    },
  },
  authorize(context, { headers }) {
    headers.set('authorization', `Bearer ${String(context.credential.access_token)}`);
  },
  readError: readOAuthError,
  renew: (context, held) => oauth.renew(context, held),
  async revoke(context) {
    const { access_token } = context.credential;
    await context.http.send({
      method: 'POST',
      url: `https://${context.host}/oauth/revoke`,
      form: { token: String(access_token) },
      authorize: false,
      answer: 'nothing',
      repeat: 'safe',
    });
  },
  async check(context) {
    await context.http.send({
      url: `https://${context.host}/api/v1/accounts/verify_credentials`,
      answer: 'nothing',
    });
    return { capabilities: { 'posts.read': { state: 'works' } }, quota_used: null };
  },
  reads: {
    timeline: read({
      args: z.strictObject({ tag: z.string() }),
      capability: 'posts.read',
      run: async (context, { tag }) =>
        (
          await context.http.send({
            url: `https://${context.host}/api/v1/timelines/tag/${encodeURIComponent(tag)}`,
            answer: z.array(z.object({ id: z.string() })),
          })
        ).body,
    }),
  },
  writes: {},
});

/** A recording from pairs of a request and an answer. */
export function recorded(
  provider: string,
  name: string,
  ...pairs: [method: string, url: string, body: unknown, status: number, json: unknown][]
): Recording {
  return {
    provider,
    name,
    origin: 'written',
    recorded_at: null,
    source: 'The made-up API of this test',
    exchanges: pairs.map(([method, url, body, status, json]) => ({
      request: { method, url, ...(body === null ? {} : { body }) },
      response: { status, headers: { 'content-type': 'application/json' }, json },
    })),
  };
}

export const post = (id: string, text = 'About SEO', likes: number | null = 3) => ({ id, text, likes });
